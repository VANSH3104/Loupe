import type { MatteBrushStroke, SceneLayoutMode } from "@/types/editor";
import { z } from "zod";
import type { AspectRatio, EngineCommand, SceneNodeConfig, TimelineClip } from "@/types/editor";
import { skillPackRegistry } from "@/lib/skills/skill-pack-registry";
import { migrateSceneConfig } from "@/lib/scene/scene-migrations";
import { getActiveProject } from "@/lib/project-store";
import { BUILTIN_TEMPLATES } from "@/lib/template-engine";
import { CAMERA_MOTION_PRESETS } from "@/lib/stage-presets";
import { listCustomMotionPresets, registerCustomMotionPreset } from "@/lib/motion-engine";
import { registerCustomGlTransition } from "@/lib/gl-transitions";
import { EDITOR_FONT_FAMILIES, TEXT_ANIMATION_PRESETS } from "@/lib/text-animations";
import { listCustomTextEffects, registerCustomTextEffect } from "@/lib/text-effect-runner";
import { BUILTIN_TEXT_EFFECT_TEMPLATES } from "@/lib/text-effects-catalog";
import { listTextMotions, registerCustomTextMotion } from "@/lib/text-motion-registry";
import {
  listVideoEffects,
  registerCustomVideoEffect,
  type VideoEffectParamSchema,
} from "@/lib/video-effects-registry";
import { listLibrary, searchLibrary } from "@/lib/library/library-registry";
import type { LibraryEntry } from "@/lib/library/library-types";
import {
  getCaptionPresetById,
  listCaptionPresets,
  registerCustomCaptionPreset,
} from "@/lib/caption-presets-registry";
import { transcribeMediaInBrowser } from "@/lib/browser-whisper";
import {
  CAPTION_STYLE_PRESETS,
  TITLE_CARD_PRESETS,
  groupWordsIntoCues,
  type TranscriptWord,
} from "@/lib/captions-engine";
import { analyzeAudioForClip, analyzeBeatsFromWaveform } from "../media/audio-analyzer";
import { detectScenesFromClip } from "../media/scene-detector";
import { sampleRepresentativeFrames } from "../media/frame-sampler";
import { validateCommands } from "../command-validator";
import { executeValidatedBatch } from "../timeline-transaction";
import { reviewTimeline } from "../auto-director";
import { verifyTimeline, verifyTimelineQuality } from "../quality-verifier";
import {
  searchStockMedia,
  downloadStockAssetFile,
  type StockMediaCategory,
  type StockMediaAsset,
} from "@/lib/stock-media";
import { parseTimelineTsx, serializeTimelineToTsx } from "@/lib/timeline-jsx";
import { generateAgentsMd, generateTimelineDts, getBundleDirectories } from "@/lib/loupe-bundle";
import {
  copyFileToLoupe,
  loadTranscriptFromLoupe,
  persistLookFrameToLoupe,
  ensureMediaFilenameExtension,
  persistMediaToLoupeBundle,
  persistTranscriptToLoupe,
  readLoupeBundleFromDisk,
  readLoupeImageDataUrl,
  sanitizeBundleFilename,
} from "@/lib/loupe-bundle-fs";
import { extractBrowserWaveformPeaks } from "../resource-planner";
import type {
  AgentContextState,
  AgentToolDefinition,
  AgentToolImage,
  AgentToolResult,
} from "./types";
import {
  computeTimelineDiff,
  formatCompactProjectSummary,
  isClipOrTrackLocked,
  refreshShortIdMaps,
  resolveClipId,
} from "./context-manager";

// Compact rows keep tool output small enough for local models.
function toCompactLibraryRow(e: LibraryEntry) {
  return { key: e.key, kind: e.kind, id: e.id, name: e.name, category: e.category, source: e.source };
}

function makeParser<T>(schema: z.ZodType<T>) {
  return (raw: unknown): { ok: true; data: T } | { ok: false; error: string } => {
    const parsed = schema.safeParse(raw ?? {});
    if (parsed.success) return { ok: true, data: parsed.data };
    const issues = parsed.error.issues
      .map((i) => `${i.path.join(".") || "args"}: ${i.message}`)
      .join("; ");
    return { ok: false, error: `Invalid arguments: ${issues}` };
  };
}

function runBatchWithDiff(
  commands: EngineCommand[],
  explanation: string,
  dryRun: boolean | undefined,
  state: AgentContextState
): AgentToolResult {
  const validation = validateCommands(
    commands,
    state.clips,
    state.currentTime,
    state.selectedClipId,
    state.registry
  );
  if (!validation.valid) {
    return {
      ok: false,
      text: `Validation failed: ${validation.issues.map((i) => `[${i.code}] ${i.message}`).join("; ")}`,
    };
  }

  if (dryRun) {
    return {
      ok: true,
      text: `Dry-run valid (${commands.length} command${commands.length === 1 ? "" : "s"}): ${explanation}`,
      data: { dryRun: true, commands },
    };
  }

  const beforeClips = state.clips.map((c) => ({ ...c }));
  const timelineCmds = commands.filter(
    (c) =>
      c.type !== "APPLY_STAGE_GRID" &&
      c.type !== "ADD_TEXT" &&
      c.type !== "UPDATE_TEXT" &&
      c.type !== "APPLY_CAMERA_MOTION"
  );

  if (timelineCmds.length > 0) {
    const batch = executeValidatedBatch(
      {
        batchId: `agent_${Date.now()}`,
        timelineVersion: state.timelineVersion,
        commands: timelineCmds,
        explanation,
        reversibility: "reversible_timeline",
      },
      state.clips,
      state.currentTime,
      state.selectedClipId,
      state.timelineVersion,
      state.registry
    );

    if (!batch.committed) {
      return {
        ok: false,
        text: `Transaction aborted: ${batch.error || "Unknown execution error"}`,
      };
    }

    state.clips = batch.updatedClips;
    state.timelineVersion = batch.newVersion;
  }

  state.appliedCommands.push(...commands);
  const editorOnly = commands.filter((c) => !timelineCmds.includes(c)).map((c) => c.type);
  const diff = [
    computeTimelineDiff(beforeClips, state.clips, state),
    ...(editorOnly.length > 0
      ? [`Editor-applied on accept (not visible to verify_timeline): ${editorOnly.join(", ")}`]
      : []),
  ].join("\n");
  return {
    ok: true,
    text: `${explanation}\n${diff}`,
    mutated: true,
    commandsApplied: commands,
    data: { timelineVersion: state.timelineVersion, diff },
  };
}

const FILLER_WORDS = new Set([
  "um",
  "uh",
  "erm",
  "er",
  "ah",
  "like",
  "basically",
  "actually",
  "literally",
  "you know",
]);

function formatTranscriptAnnotated(words: TranscriptWord[]): {
  lines: string[];
  fillers: Array<{ index: number; word: string; start: number; end: number }>;
  pauses: Array<{ afterIndex: number; start: number; end: number; duration: number }>;
  flubs: Array<{ index: number; phrase: string; start: number }>;
} {
  const fillers: Array<{ index: number; word: string; start: number; end: number }> = [];
  const pauses: Array<{ afterIndex: number; start: number; end: number; duration: number }> = [];
  const flubs: Array<{ index: number; phrase: string; start: number }> = [];
  const tokens: string[] = [];

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const clean = w.text.toLowerCase().replace(/[^a-z']/g, "");
    if (FILLER_WORDS.has(clean) || w.isFiller) {
      fillers.push({ index: i, word: w.text, start: w.start, end: w.end });
      tokens.push(`#${i}{${w.text}}`);
    } else {
      tokens.push(`#${i}:${w.text}`);
    }

    if (i < words.length - 1) {
      const gap = words[i + 1].start - w.end;
      if (gap >= 0.8) {
        pauses.push({
          afterIndex: i,
          start: w.end,
          end: words[i + 1].start,
          duration: Number(gap.toFixed(2)),
        });
        tokens.push(`[PAUSE ${gap.toFixed(1)}s]`);
      }
    }

    // Simple repeated-bigram flub check within next 6 words
    if (i + 3 < words.length) {
      const biA = `${clean} ${words[i + 1].text.toLowerCase().replace(/[^a-z']/g, "")}`;
      for (let j = i + 2; j <= Math.min(i + 5, words.length - 2); j++) {
        const biB = `${words[j].text.toLowerCase().replace(/[^a-z']/g, "")} ${words[j + 1].text.toLowerCase().replace(/[^a-z']/g, "")}`;
        if (biA.trim().length > 3 && biA === biB) {
          flubs.push({ index: i, phrase: biA, start: w.start });
          break;
        }
      }
    }
  }

  const lines: string[] = [];
  for (let i = 0; i < tokens.length; i += 14) {
    lines.push(tokens.slice(i, i + 14).join(" "));
  }
  return { lines, fillers, pauses, flubs };
}

export function createAgentToolRegistry(options: { includeControlTools?: boolean } = {}): AgentToolDefinition<any>[] {
  const includeControl = options.includeControlTools ?? true;

  // --- READ TOOLS ---
  const getProjectSummaryTool: AgentToolDefinition<Record<string, never>> = {
    name: "get_project_summary",
    description: "Returns a compact summary of the project, track count, clip count, playhead, and total duration.",
    category: "read",
    jsonSchema: { type: "object", properties: {} },
    parseArgs: makeParser(z.object({})),
    execute: async (_args, state) => ({
      ok: true,
      text: formatCompactProjectSummary(state),
    }),
  };

  const getTimelineTool: AgentToolDefinition<{ startTime?: number; endTime?: number }> = {
    name: "get_timeline",
    description: "Lists clips on the timeline with short IDs (c1, c2...), tracks, start/duration, and applied effects.",
    category: "read",
    jsonSchema: {
      type: "object",
      properties: {
        startTime: { type: "number", description: "Optional range start in seconds" },
        endTime: { type: "number", description: "Optional range end in seconds" },
      },
    },
    parseArgs: makeParser(
      z.object({
        startTime: z.number().min(0).optional(),
        endTime: z.number().min(0).optional(),
      })
    ),
    execute: async (args, state) => {
      refreshShortIdMaps(state);
      const filtered = state.clips.filter((c) => {
        const end = c.start + c.duration;
        if (args.startTime !== undefined && end < args.startTime) return false;
        if (args.endTime !== undefined && c.start > args.endTime) return false;
        return true;
      });
      if (filtered.length === 0) {
        return { ok: true, text: "No clips in the requested timeline range." };
      }
      const lines = filtered.map((c) => {
        const sid = state.idToShort.get(c.id) || c.id;
        const extras: string[] = [];
        if (c.motionTransition) extras.push(`motion=${c.motionTransition.presetId}`);
        if (c.colorGrade) extras.push(`grade=set`);
        if (c.speed && c.speed !== 1) extras.push(`speed=${c.speed}x`);
        if (c.type === "text") extras.push(`text="${c.name.slice(0, 24)}"`);
        if (isClipOrTrackLocked(c, state)) extras.push("LOCKED");
        return `${sid} | ${c.type} | track=${c.trackId} | ${c.start.toFixed(2)}s-${(c.start + c.duration).toFixed(2)}s (${c.duration.toFixed(2)}s) | "${c.name}"${extras.length ? " | " + extras.join(", ") : ""}`;
      });
      return { ok: true, text: lines.join("\n") };
    },
  };

  const getClipTool: AgentToolDefinition<{ clipId: string }> = {
    name: "get_clip",
    description: "Returns detailed metadata for one clip by short ID (c1), real ID, or name.",
    category: "read",
    jsonSchema: {
      type: "object",
      properties: { clipId: { type: "string" } },
      required: ["clipId"],
    },
    parseArgs: makeParser(z.object({ clipId: z.string().min(1) })),
    execute: async (args, state) => {
      const resolved = resolveClipId(args.clipId, state);
      if ("error" in resolved) return { ok: false, text: resolved.error };
      const { clip, shortId } = resolved;
      const locked = isClipOrTrackLocked(clip, state);
      return {
        ok: true,
        text: `${shortId} ("${clip.name}"): type=${clip.type}, track=${clip.trackId}, start=${clip.start.toFixed(2)}s, duration=${clip.duration.toFixed(2)}s, offset=${(clip.offset ?? 0).toFixed(2)}s, speed=${clip.speed ?? 1}x, hasWaveform=${Boolean(clip.waveform?.length)}, locked=${locked}`,
        data: { clipId: shortId, realId: clip.id, locked },
      };
    },
  };

  const listMediaTool: AgentToolDefinition<Record<string, never>> = {
    name: "list_media",
    description: "Lists unique source media assets referenced on the timeline.",
    category: "read",
    jsonSchema: { type: "object", properties: {} },
    parseArgs: makeParser(z.object({})),
    execute: async (_args, state) => {
      const seen = new Map<string, TimelineClip>();
      for (const c of state.clips) {
        const key = c.url || c.name;
        if (!seen.has(key)) seen.set(key, c);
      }
      if (seen.size === 0) return { ok: true, text: "No media assets on the timeline." };
      const lines = Array.from(seen.values()).map(
        (c) => `- ${state.idToShort.get(c.id) || c.id}: "${c.name}" (${c.type}, ${c.duration.toFixed(2)}s, url=${c.url ? "present" : "missing"})`
      );
      return { ok: true, text: lines.join("\n") };
    },
  };

  // --- SEE TOOLS ---
  const getFramesTool: AgentToolDefinition<{ clipId: string; times?: number[]; count?: number }> = {
    name: "get_frames",
    description: "Extracts up to 8 real JPEG frames from a video/image clip at specific timestamps (or evenly spaced).",
    category: "see",
    jsonSchema: {
      type: "object",
      properties: {
        clipId: { type: "string" },
        times: { type: "array", items: { type: "number" } },
        count: { type: "number", description: "Number of evenly spaced frames (max 8)" },
      },
      required: ["clipId"],
    },
    parseArgs: makeParser(
      z.object({
        clipId: z.string().min(1),
        times: z.array(z.number().min(0)).max(8).optional(),
        count: z.number().int().min(1).max(8).optional(),
      })
    ),
    execute: async (args, state) => {
      const resolved = resolveClipId(args.clipId, state);
      if ("error" in resolved) return { ok: false, text: resolved.error };
      const { clip, shortId } = resolved;
      if (clip.type === "audio" || clip.type === "text") {
        return { ok: false, text: `Clip ${shortId} is ${clip.type} and has no visual frames.` };
      }

      const desiredCount = Math.min(8, args.times?.length || args.count || 4);
      const sampled = await sampleRepresentativeFrames(clip, { count: desiredCount });
      const images: AgentToolImage[] = sampled
        .filter((f): f is typeof f & { thumbnailUrl: string } => typeof f.thumbnailUrl === "string" && f.thumbnailUrl.startsWith("data:image/"))
        .slice(0, 8)
        .map((f) => ({
          dataUrl: f.thumbnailUrl,
          mimeType: f.thumbnailUrl.includes("image/png") ? "image/png" : "image/jpeg",
          label: `${shortId}@${f.timestamp.toFixed(1)}s`,
        }));

      if (images.length === 0 && state.captureFrame) {
        const cap = await state.captureFrame(clip.start + clip.duration * 0.5);
        if (cap.dataUrl?.startsWith("data:image/")) {
          images.push({ dataUrl: cap.dataUrl, mimeType: "image/jpeg", label: `${shortId}@mid` });
        }
      }

      return {
        ok: true,
        text:
          images.length > 0
            ? `Extracted ${images.length} frame(s) from ${shortId} at ${sampled.map((s) => `${s.timestamp.toFixed(1)}s`).join(", ")}.`
            : `Sampled ${sampled.length} timestamp(s) on ${shortId}, but frame decoding is unavailable in this environment.`,
        images,
      };
    },
  };

  const getStoryboardTool: AgentToolDefinition<{ startTime?: number; endTime?: number; count?: number }> = {
    name: "get_storyboard",
    description: "Samples representative storyboard frames across a timeline range.",
    category: "see",
    jsonSchema: {
      type: "object",
      properties: {
        startTime: { type: "number" },
        endTime: { type: "number" },
        count: { type: "number" },
      },
    },
    parseArgs: makeParser(
      z.object({
        startTime: z.number().min(0).optional(),
        endTime: z.number().min(0).optional(),
        count: z.number().int().min(1).max(8).optional(),
      })
    ),
    execute: async (args, state) => {
      const visualClips = state.clips.filter((c) => {
        if (c.type === "audio" || c.type === "text") return false;
        const end = c.start + c.duration;
        if (args.startTime !== undefined && end < args.startTime) return false;
        if (args.endTime !== undefined && c.start > args.endTime) return false;
        return true;
      });
      if (visualClips.length === 0) {
        return { ok: false, text: "No visual clips found in the requested storyboard range." };
      }
      const perClip = Math.max(1, Math.floor((args.count ?? 6) / visualClips.length));
      const images: AgentToolImage[] = [];
      const labels: string[] = [];
      for (const clip of visualClips.slice(0, 4)) {
        const frames = await sampleRepresentativeFrames(clip, { count: perClip });
        const sid = state.idToShort.get(clip.id) || clip.id;
        for (const f of frames) {
          labels.push(`${sid}@${(clip.start + f.timestamp).toFixed(1)}s`);
          if (typeof f.thumbnailUrl === "string" && f.thumbnailUrl.startsWith("data:image/") && images.length < 8) {
            images.push({ dataUrl: f.thumbnailUrl, mimeType: "image/jpeg", label: labels[labels.length - 1] });
          }
        }
      }
      return {
        ok: true,
        text: `Storyboard (${images.length} image(s)): ${labels.join(", ")}.`,
        images,
      };
    },
  };

  // Reuses the transcript cached this run or saved in the .loupe bundle for the clip;
  // otherwise transcribes and saves it. Saved words carry clipStart so a moved clip
  // gets its words shifted to the clip's current position.
  const transcribeClipWithFallbacks = async (
    clip: TimelineClip,
    state: AgentContextState
  ): Promise<TranscriptWord[]> => {
    state.transcripts ??= new Map();
    const cached = state.transcripts.get(clip.id);
    if (cached && cached.length > 0) return cached;
    const saved = (await loadTranscriptFromLoupe(clip.id)) as
      | { words?: TranscriptWord[]; clipStart?: number }
      | null;
    if (saved && Array.isArray(saved.words) && saved.words.length > 0) {
      const shift = typeof saved.clipStart === "number" ? clip.start - saved.clipStart : 0;
      const words = shift === 0
        ? saved.words
        : saved.words.map((w) => ({ ...w, start: w.start + shift, end: w.end + shift }));
      state.transcripts.set(clip.id, words);
      return words;
    }
    const words = await transcribeClipUncached(clip, state);
    if (words.length > 0) {
      state.transcripts.set(clip.id, words);
      void persistTranscriptToLoupe(clip.id, { words, clipStart: clip.start });
    }
    return words;
  };

  const transcribeClipUncached = async (
    clip: TimelineClip,
    state: AgentContextState
  ): Promise<TranscriptWord[]> => {
    // 1. Prefer native Tauri FFmpeg+Whisper pipeline when filePath is available (handles .mov/.hevc cleanly)
    if (
      clip.filePath &&
      typeof window !== "undefined" &&
      Boolean((window as any).__TAURI_INTERNALS__)
    ) {
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        const result = await invoke<{
          words?: Array<{ text: string; start: number; end: number; isFiller?: boolean; is_filler?: boolean }>;
          warning?: string | null;
        }>("transcribe_media_file", { filePath: clip.filePath });
        const isPlaceholderOnly = Boolean(
          result.warning &&
            (result.warning.includes("silencedetect") || result.warning.includes("not found"))
        );
        if (!isPlaceholderOnly && (result.words?.length ?? 0) > 0) {
          return (result.words ?? []).map((w) => ({
            text: w.text,
            start: w.start,
            end: w.end,
            isFiller: Boolean(w.isFiller ?? w.is_filler),
          }));
        }
      } catch {
        // Fall through to browser Whisper on linked audio or clip URL
      }
    }

    // 2. If in Tauri, ensure we have a disk filePath (persisting blob on-demand if needed) and extract MP3
    let extractedMp3Url: string | undefined;
    if (typeof window !== "undefined" && Boolean((window as any).__TAURI_INTERNALS__)) {
      try {
        let resolvedPath = clip.filePath || "";
        if (!resolvedPath && clip.url?.startsWith("blob:")) {
          const blobRes = await fetch(clip.url);
          if (blobRes.ok) {
            const blob = await blobRes.blob();
            const fileName = ensureMediaFilenameExtension(
              clip.name || "source",
              blob.type,
              clip.type === "audio" ? "audio" : "video"
            );
            resolvedPath =
              (await persistMediaToLoupeBundle(clip.id, fileName, { blob })) || "";
          }
        }
        if (resolvedPath) {
          const { convertFileSrc, invoke } = await import("@tauri-apps/api/core");
          const mp3Path = await invoke<string>("extract_audio_to_mp3", { filePath: resolvedPath });
          console.info("[agent-transcribe] extract_audio_to_mp3:", { clipId: clip.id, filePath: resolvedPath, mp3Path });
          if (mp3Path) {
            const audioKey = sanitizeBundleFilename(clip.id || "audio", "audio").replace(/#/g, "_");
            const copiedPath = await copyFileToLoupe(mp3Path, `cache/audio/${audioKey}/extract.mp3`);
            const safeMp3Path = copiedPath || mp3Path;
            extractedMp3Url = convertFileSrc(safeMp3Path).replace(/#/g, "%23");
            console.info("[agent-transcribe] extractedMp3Url:", { copiedPath, safeMp3Path, extractedMp3Url });
          }
        }
      } catch (extractErr) {
        console.warn("[agent-transcribe] extract_audio_to_mp3 failed:", extractErr);
      }
    }

    // 3. Prefer extracted/linked MP3 audio clip (WebAudio decodes MP3 reliably even when .mov fails)
    const linkedAudio = state.clips.find(
      (c) =>
        c.type === "audio" &&
        c.url &&
        (c.id === clip.linkedClipId ||
          clip.id === c.linkedClipId ||
          (Math.abs(c.start - clip.start) < 0.25 && Math.abs(c.duration - clip.duration) < 0.5))
    );
    const candidateUrls = [extractedMp3Url, linkedAudio?.url, clip.url].filter(
      (u, idx, arr): u is string => Boolean(u) && arr.indexOf(u) === idx
    );

    let lastErr: unknown = null;
    for (const url of candidateUrls) {
      try {
        const words = await transcribeMediaInBrowser(url, clip.start);
        if (words.length > 0) return words;
      } catch (err) {
        lastErr = err;
      }
    }
    if (lastErr) throw lastErr;
    return [];
  };

  // --- HEAR TOOLS ---
  const transcribeTool: AgentToolDefinition<{ clipId: string }> = {
    name: "transcribe",
    description: "Transcribes speech in a clip using local Whisper, returning word-indexed text with filler words, pauses >=0.8s, and repeated takes.",
    category: "hear",
    jsonSchema: {
      type: "object",
      properties: { clipId: { type: "string" } },
      required: ["clipId"],
    },
    parseArgs: makeParser(z.object({ clipId: z.string().min(1) })),
    execute: async (args, state) => {
      const resolved = resolveClipId(args.clipId, state);
      if ("error" in resolved) return { ok: false, text: resolved.error };
      const { clip, shortId } = resolved;
      if (clip.type === "image" || clip.type === "text") {
        return { ok: false, text: `Clip ${shortId} (${clip.type}) has no audio track to transcribe.` };
      }
      if (!clip.url) {
        return { ok: false, text: `Clip ${shortId} has no media URL available for transcription.` };
      }
      try {
        void persistTranscriptToLoupe(clip.id, { words: [] }, { status: "running", origin: "agent" });
        const words = await transcribeClipWithFallbacks(clip, state);
        if (words.length === 0) {
          void persistTranscriptToLoupe(clip.id, { words: [] }, { status: "failed", origin: "agent" });
          return { ok: true, text: `No speech detected in ${shortId}.` };
        }
        const annotated = formatTranscriptAnnotated(words);
        void persistTranscriptToLoupe(
          clip.id,
          { words, clipStart: clip.start, ...annotated },
          { status: "done", origin: "agent" }
        );
        return {
          ok: true,
          text: `Transcript for ${shortId} (${words.length} words, ${annotated.fillers.length} fillers, ${annotated.pauses.length} pauses >=0.8s, ${annotated.flubs.length} possible flubs):\n${annotated.lines.slice(0, 20).join("\n")}`,
          data: { words, ...annotated },
        };
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        void persistTranscriptToLoupe(clip.id, { error: msg }, { status: "failed", origin: "agent" });
        return {
          ok: false,
          text: `Transcription unavailable for ${shortId}: ${msg}`,
        };
      }
    },
  };

  const getAudioStatsTool: AgentToolDefinition<{ clipId: string }> = {
    name: "get_audio_stats",
    description: "Analyzes clip audio energy (0-100), silence regions, and waveform availability.",
    category: "hear",
    jsonSchema: {
      type: "object",
      properties: { clipId: { type: "string" } },
      required: ["clipId"],
    },
    parseArgs: makeParser(z.object({ clipId: z.string().min(1) })),
    execute: async (args, state) => {
      const resolved = resolveClipId(args.clipId, state);
      if ("error" in resolved) return { ok: false, text: resolved.error };
      const { clip, shortId } = resolved;
      if ((!clip.waveform || clip.waveform.length === 0) && clip.url) {
        const extracted = await extractBrowserWaveformPeaks(clip.url);
        if (extracted) clip.waveform = extracted;
      }
      const analysis = analyzeAudioForClip(clip, state.registry);
      const peaks = clip.waveform ?? [];
      const avgEnergy = peaks.length
        ? Math.round((peaks.reduce((s, p) => s + Math.abs(p), 0) / peaks.length) * 100)
        : 0;
      return {
        ok: true,
        text: `${shortId} audio: status=${analysis.status}, avgEnergy=${avgEnergy}/100, silences=${analysis.silenceRanges.length}, beats=${analysis.beats.length}.`,
        data: { ...analysis, avgEnergy },
      };
    },
  };

  const getBeatsTool: AgentToolDefinition<{ clipId: string }> = {
    name: "get_beats",
    description: "Detects beat timestamps and estimated BPM from a clip's audio waveform.",
    category: "hear",
    jsonSchema: {
      type: "object",
      properties: { clipId: { type: "string" } },
      required: ["clipId"],
    },
    parseArgs: makeParser(z.object({ clipId: z.string().min(1) })),
    execute: async (args, state) => {
      const resolved = resolveClipId(args.clipId, state);
      if ("error" in resolved) return { ok: false, text: resolved.error };
      const { clip, shortId } = resolved;
      if ((!clip.waveform || clip.waveform.length === 0) && clip.url) {
        const extracted = await extractBrowserWaveformPeaks(clip.url);
        if (extracted) clip.waveform = extracted;
      }
      if (!clip.waveform?.length) {
        return { ok: false, text: `No waveform data available on ${shortId} to detect beats.` };
      }
      const beats = analyzeBeatsFromWaveform(clip.waveform, clip.duration, clip.start);
      return {
        ok: true,
        text: `Detected ${beats.length} beat(s) on ${shortId}: ${beats
          .slice(0, 12)
          .map((b) => `${b.timestamp.toFixed(2)}s`)
          .join(", ")}${beats.length > 12 ? " ..." : ""}`,
        data: { beats },
      };
    },
  };

  // --- DETECT TOOLS ---
  const detectScenesTool: AgentToolDefinition<{ clipId: string }> = {
    name: "detect_scenes",
    description: "Detects visual scenes in a clip.",
    category: "detect",
    jsonSchema: {
      type: "object",
      properties: { clipId: { type: "string" } },
      required: ["clipId"],
    },
    parseArgs: makeParser(z.object({ clipId: z.string().min(1) })),
    execute: async (args, state) => {
      const resolved = resolveClipId(args.clipId, state);
      if ("error" in resolved) return { ok: false, text: resolved.error };
      const { clip, shortId } = resolved;
      const scenes = detectScenesFromClip(clip);
      return {
        ok: true,
        text: `${shortId} has ${scenes.length} scene(s): ${scenes.map((s) => `${s.start.toFixed(1)}-${s.end.toFixed(1)}s`).join("; ")}`,
        data: { scenes },
      };
    },
  };

  const findDeadAirTool: AgentToolDefinition<{ clipId: string }> = {
    name: "find_dead_air",
    description: "Finds silent/dead-air segments on a clip from waveform peaks.",
    category: "detect",
    jsonSchema: {
      type: "object",
      properties: { clipId: { type: "string" } },
      required: ["clipId"],
    },
    parseArgs: makeParser(z.object({ clipId: z.string().min(1) })),
    execute: async (args, state) => {
      const resolved = resolveClipId(args.clipId, state);
      if ("error" in resolved) return { ok: false, text: resolved.error };
      const { clip, shortId } = resolved;
      if ((!clip.waveform || clip.waveform.length === 0) && clip.url) {
        const extracted = await extractBrowserWaveformPeaks(clip.url);
        if (extracted) clip.waveform = extracted;
      }
      const analysis = analyzeAudioForClip(clip, state.registry);
      return {
        ok: true,
        text:
          analysis.silenceRanges.length > 0
            ? `Dead air in ${shortId}: ${analysis.silenceRanges.map((r) => `${r.start.toFixed(2)}-${r.end.toFixed(2)}s`).join(", ")}`
            : `No dead air >=0.4s detected in ${shortId}.`,
        data: { silenceRanges: analysis.silenceRanges },
      };
    },
  };

  const findFillerAndFlubsTool: AgentToolDefinition<{ clipId: string }> = {
    name: "find_filler_and_flubs",
    description: "Finds filler words (um, uh, like) and repeated/flubbed takes via transcription.",
    category: "detect",
    jsonSchema: {
      type: "object",
      properties: { clipId: { type: "string" } },
      required: ["clipId"],
    },
    parseArgs: makeParser(z.object({ clipId: z.string().min(1) })),
    execute: async (args, state) => {
      const res = await transcribeTool.execute(args, state);
      if (!res.ok) return res;
      const fillers = (res.data?.fillers as Array<{ word: string; start: number; end: number }>) || [];
      const flubs = (res.data?.flubs as Array<{ phrase: string; start: number }>) || [];
      return {
        ok: true,
        text: `Fillers (${fillers.length}): ${fillers.map((f) => `"${f.word}"@${f.start.toFixed(2)}s`).join(", ") || "none"}. Possible flubs (${flubs.length}): ${flubs.map((f) => `"${f.phrase}"@${f.start.toFixed(2)}s`).join(", ") || "none"}.`,
        data: { fillers, flubs },
      };
    },
  };

  // --- EDIT TOOLS ---
  const splitTool: AgentToolDefinition<{ clipId: string; time: number; dryRun?: boolean }> = {
    name: "split",
    description: "Splits a clip at a timeline timestamp (in seconds).",
    category: "edit",
    jsonSchema: {
      type: "object",
      properties: {
        clipId: { type: "string" },
        time: { type: "number" },
        dryRun: { type: "boolean" },
      },
      required: ["clipId", "time"],
    },
    parseArgs: makeParser(
      z.object({ clipId: z.string().min(1), time: z.number().min(0), dryRun: z.boolean().optional() })
    ),
    execute: async (args, state) => {
      const resolved = resolveClipId(args.clipId, state);
      if ("error" in resolved) return { ok: false, text: resolved.error };
      const { clip, shortId } = resolved;
      if (isClipOrTrackLocked(clip, state)) {
        return { ok: false, text: `Clip ${shortId} or its track is locked and cannot be edited.` };
      }
      if (args.time <= clip.start + 0.05 || args.time >= clip.start + clip.duration - 0.05) {
        return {
          ok: false,
          text: `Split time ${args.time.toFixed(2)}s is outside ${shortId} bounds (${clip.start.toFixed(2)}s - ${(clip.start + clip.duration).toFixed(2)}s).`,
        };
      }
      return runBatchWithDiff(
        [{ type: "CLIP_SPLIT", clipId: clip.id, splitTime: args.time }],
        `Split ${shortId} at ${args.time.toFixed(2)}s.`,
        args.dryRun,
        state
      );
    },
  };

  const trimTool: AgentToolDefinition<{ clipId: string; start?: number; duration?: number; dryRun?: boolean }> = {
    name: "trim",
    description: "Adjusts a clip's start time or duration on the timeline.",
    category: "edit",
    jsonSchema: {
      type: "object",
      properties: {
        clipId: { type: "string" },
        start: { type: "number" },
        duration: { type: "number" },
        dryRun: { type: "boolean" },
      },
      required: ["clipId"],
    },
    parseArgs: makeParser(
      z.object({
        clipId: z.string().min(1),
        start: z.number().min(0).optional(),
        duration: z.number().positive().optional(),
        dryRun: z.boolean().optional(),
      })
    ),
    execute: async (args, state) => {
      const resolved = resolveClipId(args.clipId, state);
      if ("error" in resolved) return { ok: false, text: resolved.error };
      const { clip, shortId } = resolved;
      if (isClipOrTrackLocked(clip, state)) {
        return { ok: false, text: `Clip ${shortId} or its track is locked.` };
      }
      const nextStart = args.start ?? clip.start;
      const nextDuration = args.duration ?? clip.duration;
      return runBatchWithDiff(
        [{ type: "MOVE_CLIP", clipId: clip.id, newStart: nextStart, duration: nextDuration }],
        `Trimmed ${shortId} to ${nextStart.toFixed(2)}s (${nextDuration.toFixed(2)}s duration).`,
        args.dryRun,
        state
      );
    },
  };

  const deleteRangeTool: AgentToolDefinition<{ startTime: number; endTime: number; dryRun?: boolean }> = {
    name: "delete_range",
    description: "Ripple-deletes a timeline time range [startTime, endTime]. Destructive edits should use dryRun: true first.",
    category: "edit",
    jsonSchema: {
      type: "object",
      properties: {
        startTime: { type: "number" },
        endTime: { type: "number" },
        dryRun: { type: "boolean" },
      },
      required: ["startTime", "endTime"],
    },
    parseArgs: makeParser(
      z.object({
        startTime: z.number().min(0),
        endTime: z.number().positive(),
        dryRun: z.boolean().optional(),
      })
    ),
    execute: async (args, state) => {
      if (args.endTime <= args.startTime) {
        return { ok: false, text: `Invalid range: endTime (${args.endTime}) must be > startTime (${args.startTime}).` };
      }
      return runBatchWithDiff(
        [{ type: "RIPPLE_DELETE", ranges: [{ start: args.startTime, end: args.endTime }] }],
        `Ripple-deleted ${args.startTime.toFixed(2)}s-${args.endTime.toFixed(2)}s.`,
        args.dryRun,
        state
      );
    },
  };

  const moveTool: AgentToolDefinition<{ clipId: string; start: number; trackId?: string; dryRun?: boolean }> = {
    name: "move",
    description: "Moves a clip to a new start time (and optionally trackId).",
    category: "edit",
    jsonSchema: {
      type: "object",
      properties: {
        clipId: { type: "string" },
        start: { type: "number" },
        trackId: { type: "string" },
        dryRun: { type: "boolean" },
      },
      required: ["clipId", "start"],
    },
    parseArgs: makeParser(
      z.object({
        clipId: z.string().min(1),
        start: z.number().min(0),
        trackId: z.string().optional(),
        dryRun: z.boolean().optional(),
      })
    ),
    execute: async (args, state) => {
      const resolved = resolveClipId(args.clipId, state);
      if ("error" in resolved) return { ok: false, text: resolved.error };
      const { clip, shortId } = resolved;
      if (isClipOrTrackLocked(clip, state)) {
        return { ok: false, text: `Clip ${shortId} or its track is locked.` };
      }
      return runBatchWithDiff(
        [{ type: "MOVE_CLIP", clipId: clip.id, newStart: args.start, trackId: args.trackId }],
        `Moved ${shortId} to ${args.start.toFixed(2)}s.`,
        args.dryRun,
        state
      );
    },
  };

  const addTextTool: AgentToolDefinition<{
    text: string;
    startTime: number;
    duration?: number;
    presetId?: string;
    fontFamily?: string;
    fontSize?: number;
    fontWeight?: number;
    italic?: boolean;
    color?: string;
    backgroundColor?: string;
    outlineColor?: string;
    position?: "top" | "center" | "bottom";
    textAlign?: "left" | "center" | "right";
    animationIn?: string;
    animationOut?: string;
    behindSubject?: boolean;
    dryRun?: boolean;
  }> = {
    name: "add_text",
    description: "Adds a styled text clip to the Text track (supports any Title/Caption presetId, font, color, layout position/textAlign, animationIn/Out, and behind-person AI mask).",
    category: "edit",
    jsonSchema: {
      type: "object",
      properties: {
        text: { type: "string" },
        startTime: { type: "number" },
        duration: { type: "number" },
        presetId: { type: "string", description: "Optional TitleCardPreset or CaptionStylePreset ID" },
        fontFamily: { type: "string" },
        fontSize: { type: "number" },
        fontWeight: { type: "number" },
        italic: { type: "boolean" },
        color: { type: "string" },
        backgroundColor: { type: "string" },
        outlineColor: { type: "string" },
        position: { type: "string", enum: ["top", "center", "bottom"] },
        textAlign: { type: "string", enum: ["left", "center", "right"] },
        animationIn: { type: "string" },
        animationOut: { type: "string" },
        behindSubject: { type: "boolean" },
        dryRun: { type: "boolean" },
      },
      required: ["text", "startTime"],
    },
    parseArgs: makeParser(
      z.object({
        text: z.string().min(1),
        startTime: z.number().min(0),
        duration: z.number().positive().optional(),
        presetId: z.string().optional(),
        fontFamily: z.string().optional(),
        fontSize: z.number().positive().optional(),
        fontWeight: z.number().positive().optional(),
        italic: z.boolean().optional(),
        color: z.string().optional(),
        backgroundColor: z.string().optional(),
        outlineColor: z.string().optional(),
        position: z.enum(["top", "center", "bottom"]).optional(),
        textAlign: z.enum(["left", "center", "right"]).optional(),
        animationIn: z.string().optional(),
        animationOut: z.string().optional(),
        behindSubject: z.boolean().optional(),
        dryRun: z.boolean().optional(),
      })
    ),
    execute: async (args, state) => {
      const titlePreset = args.presetId
        ? TITLE_CARD_PRESETS.find((p) => p.id === args.presetId)
        : undefined;
      const capPreset = args.presetId && !titlePreset
        ? CAPTION_STYLE_PRESETS.find((p) => p.id === args.presetId)
        : undefined;
      const finalText =
        titlePreset?.uppercase || capPreset?.uppercase ? args.text.toUpperCase() : args.text;
      return runBatchWithDiff(
        [
          {
            type: "ADD_TEXT",
            text: finalText,
            startTime: args.startTime,
            duration: args.duration ?? titlePreset?.defaultDuration ?? 3,
            fontFamily: args.fontFamily ?? titlePreset?.fontFamily ?? capPreset?.fontFamily,
            fontSize: args.fontSize ?? titlePreset?.fontSize ?? capPreset?.fontSize ?? 48,
            fontWeight:
              args.fontWeight ??
              (typeof titlePreset?.fontWeight === "number" ? titlePreset.fontWeight : capPreset?.fontWeight ?? 700),
            italic: args.italic ?? titlePreset?.italic,
            color: args.color ?? titlePreset?.color ?? capPreset?.color ?? "#FFFFFF",
            backgroundColor: args.backgroundColor ?? titlePreset?.backgroundColor ?? capPreset?.backgroundColor,
            outlineColor: args.outlineColor ?? capPreset?.outlineColor,
            position: args.position ?? titlePreset?.position ?? capPreset?.position ?? "center",
            textAlign: args.textAlign ?? "center",
            animationIn: args.animationIn ?? titlePreset?.defaultAnimation ?? "none",
            animationOut: args.animationOut ?? "none",
            behindSubject: args.behindSubject,
          } as EngineCommand,
        ],
        `Added text clip "${finalText}" at ${args.startTime.toFixed(2)}s${args.presetId ? ` (preset=${args.presetId})` : ""}.`,
        args.dryRun,
        state
      );
    },
  };

  const updateTextTool: AgentToolDefinition<{
    clipId?: string;
    text?: string;
    fontFamily?: string;
    fontSize?: number;
    color?: string;
    backgroundColor?: string;
    outlineColor?: string;
    position?: "top" | "center" | "bottom";
    textAlign?: "left" | "center" | "right";
    animationIn?: string;
    behindSubject?: boolean;
    applyToAll?: boolean;
  }> = {
    name: "update_text",
    description: "Updates an existing text clip's content, layout (position, textAlign), font, colors, animation, or behindSubject, optionally applying style to all text clips.",
    category: "edit",
    jsonSchema: {
      type: "object",
      properties: {
        clipId: { type: "string" },
        text: { type: "string" },
        fontFamily: { type: "string" },
        fontSize: { type: "number" },
        color: { type: "string" },
        backgroundColor: { type: "string" },
        outlineColor: { type: "string" },
        position: { type: "string", enum: ["top", "center", "bottom"] },
        textAlign: { type: "string", enum: ["left", "center", "right"] },
        animationIn: { type: "string" },
        behindSubject: { type: "boolean" },
        applyToAll: { type: "boolean" },
      },
    },
    parseArgs: makeParser(
      z.object({
        clipId: z.string().optional(),
        text: z.string().optional(),
        fontFamily: z.string().optional(),
        fontSize: z.number().positive().optional(),
        color: z.string().optional(),
        backgroundColor: z.string().optional(),
        outlineColor: z.string().optional(),
        position: z.enum(["top", "center", "bottom"]).optional(),
        textAlign: z.enum(["left", "center", "right"]).optional(),
        animationIn: z.string().optional(),
        behindSubject: z.boolean().optional(),
        applyToAll: z.boolean().optional(),
      })
    ),
    execute: async (args, state) => {
      const textClips = state.clips.filter((c) => c.type === "text" && c.textOverlay);
      if (textClips.length === 0) {
        return { ok: false, text: "No text clips found on the timeline." };
      }
      const targets = args.applyToAll
        ? textClips
        : args.clipId
        ? (() => {
            const r = resolveClipId(args.clipId, state);
            return "error" in r ? [] : [r.clip];
          })()
        : [textClips[0]];
      if (targets.length === 0) {
        return { ok: false, text: `Text clip "${args.clipId}" not found.` };
      }
      // The agent's clips share nested objects with the editor's live state, so
      // build new clip/textOverlay objects; the editor applies UPDATE_TEXT itself.
      const overlayPatch: Record<string, unknown> = {
        ...(args.text !== undefined && !args.applyToAll ? { text: args.text } : {}),
        ...(args.fontFamily !== undefined ? { fontFamily: args.fontFamily } : {}),
        ...(args.fontSize !== undefined ? { fontSize: args.fontSize } : {}),
        ...(args.color !== undefined ? { color: args.color } : {}),
        ...(args.backgroundColor !== undefined ? { backgroundColor: args.backgroundColor } : {}),
        ...(args.outlineColor !== undefined ? { outlineColor: args.outlineColor } : {}),
        ...(args.position !== undefined ? { position: args.position } : {}),
        ...(args.textAlign !== undefined ? { textAlign: args.textAlign } : {}),
        ...(args.animationIn !== undefined ? { animationIn: args.animationIn } : {}),
        ...(args.behindSubject !== undefined ? { behindSubject: args.behindSubject } : {}),
      };
      const targetIds = new Set(targets.map((c) => c.id));
      state.clips = state.clips.map((c) =>
        targetIds.has(c.id) && c.textOverlay
          ? { ...c, textOverlay: { ...c.textOverlay, ...overlayPatch } as NonNullable<TimelineClip["textOverlay"]> }
          : c
      );
      const cmd = {
        type: "UPDATE_TEXT",
        clipId: args.applyToAll ? undefined : targets[0].id,
        text: args.text,
        fontFamily: args.fontFamily,
        fontSize: args.fontSize,
        color: args.color,
        backgroundColor: args.backgroundColor,
        outlineColor: args.outlineColor,
        position: args.position,
        textAlign: args.textAlign,
        animationIn: args.animationIn,
        behindSubject: args.behindSubject,
        applyToAll: args.applyToAll,
      } as unknown as EngineCommand;
      state.appliedCommands.push(cmd);
      state.timelineVersion += 1;
      return {
        ok: true,
        mutated: true,
        commandsApplied: [cmd],
        text: `Updated text styling/layout on ${targets.length} text clip(s).`,
      };
    },
  };

  const addCaptionsTool: AgentToolDefinition<{
    clipId: string;
    style?: string;
    fontFamily?: string;
    fontSize?: number;
    color?: string;
    backgroundColor?: string;
    outlineColor?: string;
    position?: "top" | "center" | "bottom";
    animationIn?: string;
    behindSubject?: boolean;
    dryRun?: boolean;
  }> = {
    name: "add_captions",
    description: "Transcribes a clip and adds styled caption Text clips onto the Text track (supports any CaptionStylePreset or TitleCardPreset style + full style overrides).",
    category: "edit",
    jsonSchema: {
      type: "object",
      properties: {
        clipId: { type: "string" },
        style: { type: "string", description: "CaptionStylePreset or TitleCardPreset ID (e.g. clean, bold-pop, karaoke, boxed, lower-third, or any title preset)" },
        fontFamily: { type: "string" },
        fontSize: { type: "number" },
        color: { type: "string" },
        backgroundColor: { type: "string" },
        outlineColor: { type: "string" },
        position: { type: "string", enum: ["top", "center", "bottom"] },
        animationIn: { type: "string" },
        behindSubject: { type: "boolean" },
        dryRun: { type: "boolean" },
      },
      required: ["clipId"],
    },
    parseArgs: makeParser(
      z.object({
        clipId: z.string().min(1),
        style: z.string().optional(),
        fontFamily: z.string().optional(),
        fontSize: z.number().positive().optional(),
        color: z.string().optional(),
        backgroundColor: z.string().optional(),
        outlineColor: z.string().optional(),
        position: z.enum(["top", "center", "bottom"]).optional(),
        animationIn: z.string().optional(),
        behindSubject: z.boolean().optional(),
        dryRun: z.boolean().optional(),
      })
    ),
    execute: async (args, state) => {
      const resolved = resolveClipId(args.clipId, state);
      if ("error" in resolved) return { ok: false, text: resolved.error };
      const { clip, shortId } = resolved;
      if (!clip.url) return { ok: false, text: `Clip ${shortId} has no media URL to transcribe.` };
      try {
        const words = await transcribeClipWithFallbacks(clip, state);
        if (words.length === 0) {
          return { ok: false, text: `No speech detected in ${shortId}; no captions generated.` };
        }
        const cues = groupWordsIntoCues(words, 5);
        const capPreset = getCaptionPresetById(args.style ?? "clean");
        const titlePreset = args.style
          ? TITLE_CARD_PRESETS.find((p) => p.id === args.style)
          : undefined;
        if (!args.dryRun && typeof window !== "undefined" && (window as any).__LOUPE_CAPTIONS_API__) {
          state.captionCues = cues;
          state.captionStyleId = capPreset.id;
        }
        const useUpper = Boolean(titlePreset?.uppercase ?? capPreset.uppercase);
        const resolvedAnim =
          args.animationIn ??
          titlePreset?.defaultAnimation ??
          (capPreset.animation === "pop"
            ? "pop-in"
            : capPreset.animation === "fade"
            ? "fade"
            : capPreset.animation === "slide-up"
            ? "rise-up"
            : "none");
        const bg =
          args.backgroundColor ??
          titlePreset?.backgroundColor ??
          (capPreset.backgroundColor !== "rgba(0, 0, 0, 0)" ? capPreset.backgroundColor : undefined);

        const commands: EngineCommand[] = cues.slice(0, 40).map((cue) => ({
          type: "ADD_TEXT",
          text: useUpper ? cue.text.toUpperCase() : cue.text,
          startTime: cue.start,
          duration: Math.max(0.4, cue.end - cue.start),
          fontFamily: args.fontFamily ?? titlePreset?.fontFamily ?? capPreset.fontFamily,
          fontSize: args.fontSize ?? titlePreset?.fontSize ?? capPreset.fontSize,
          fontWeight:
            typeof titlePreset?.fontWeight === "number"
              ? titlePreset.fontWeight
              : capPreset.fontWeight,
          italic: Boolean(titlePreset?.italic),
          color: args.color ?? titlePreset?.color ?? capPreset.color,
          backgroundColor: bg,
          outlineColor: args.outlineColor ?? capPreset.outlineColor,
          position: args.position ?? titlePreset?.position ?? capPreset.position,
          textAlign: "center",
          animationIn: resolvedAnim,
          behindSubject: args.behindSubject,
        } as EngineCommand));
        return runBatchWithDiff(
          commands,
          `Added ${commands.length} styled Text caption clip(s) (${args.style ?? capPreset.id}) on Text track for ${shortId}.`,
          args.dryRun,
          state
        );
      } catch (err: unknown) {
        return {
          ok: false,
          text: `Failed to generate captions for ${shortId}: ${err instanceof Error ? err.message : String(err)}`,
        };
      }
    },
  };

  const setColorGradeTool: AgentToolDefinition<{
    clipId: string;
    contrast?: number;
    saturation?: number;
    brightness?: number;
    temperature?: number;
    exposure?: number;
    tint?: number;
    vibrance?: number;
    highlights?: number;
    shadows?: number;
    vignette?: number;
    filmGrain?: number;
    lutPreset?: string;
    lutIntensity?: number;
    dryRun?: boolean;
  }> = {
    name: "set_color_grade",
    description:
      "Applies color grading (contrast, saturation, brightness, temperature, exposure, tint, vibrance, highlights, shadows, vignette, filmGrain) or a LUT preset to a clip.",
    category: "edit",
    jsonSchema: {
      type: "object",
      properties: {
        clipId: { type: "string" },
        contrast: { type: "number" },
        saturation: { type: "number" },
        brightness: { type: "number" },
        temperature: { type: "number" },
        exposure: { type: "number" },
        tint: { type: "number" },
        vibrance: { type: "number" },
        highlights: { type: "number" },
        shadows: { type: "number" },
        vignette: { type: "number" },
        filmGrain: { type: "number" },
        lutPreset: { type: "string" },
        lutIntensity: { type: "number" },
        dryRun: { type: "boolean" },
      },
      required: ["clipId"],
    },
    parseArgs: makeParser(
      z.object({
        clipId: z.string().min(1),
        contrast: z.number().min(-100).max(100).optional(),
        saturation: z.number().min(-100).max(100).optional(),
        brightness: z.number().min(-100).max(100).optional(),
        temperature: z.number().min(-100).max(100).optional(),
        exposure: z.number().min(-100).max(100).optional(),
        tint: z.number().min(-100).max(100).optional(),
        vibrance: z.number().min(-100).max(100).optional(),
        highlights: z.number().min(-100).max(100).optional(),
        shadows: z.number().min(-100).max(100).optional(),
        vignette: z.number().min(0).max(100).optional(),
        filmGrain: z.number().min(0).max(100).optional(),
        lutPreset: z.string().optional(),
        lutIntensity: z.number().min(0).max(1).optional(),
        dryRun: { type: "boolean" } as any,
      })
    ),
    execute: async (args, state) => {
      const resolved = resolveClipId(args.clipId, state);
      if ("error" in resolved) return { ok: false, text: resolved.error };
      const { clip, shortId } = resolved;
      if (isClipOrTrackLocked(clip, state)) {
        return { ok: false, text: `Clip ${shortId} or its track is locked.` };
      }
      const cmds: EngineCommand[] = [];
      if (args.lutPreset) {
        cmds.push({
          type: "APPLY_LUT",
          clipId: clip.id,
          lutId: args.lutPreset,
          intensity: args.lutIntensity ?? 0.8,
        });
      }
      const hasGradeField =
        args.contrast !== undefined ||
        args.saturation !== undefined ||
        args.brightness !== undefined ||
        args.temperature !== undefined ||
        args.exposure !== undefined ||
        args.tint !== undefined ||
        args.vibrance !== undefined ||
        args.highlights !== undefined ||
        args.shadows !== undefined ||
        args.vignette !== undefined ||
        args.filmGrain !== undefined;
      if (hasGradeField) {
        cmds.push({
          type: "SET_COLOR_GRADE",
          clipId: clip.id,
          colorGrade: {
            presetName: "AI Custom Grade",
            contrast: args.contrast ?? 0,
            saturation: args.saturation ?? 0,
            brightness: args.brightness ?? 0,
            temperature: args.temperature ?? 0,
            ...(args.exposure !== undefined ? { exposure: args.exposure } : {}),
            ...(args.tint !== undefined ? { tint: args.tint } : {}),
            ...(args.vibrance !== undefined ? { vibrance: args.vibrance } : {}),
            ...(args.highlights !== undefined ? { highlights: args.highlights } : {}),
            ...(args.shadows !== undefined ? { shadows: args.shadows } : {}),
            ...(args.vignette !== undefined ? { vignette: args.vignette } : {}),
            ...(args.filmGrain !== undefined ? { filmGrain: args.filmGrain } : {}),
          },
        });
      }
      if (cmds.length === 0) {
        return { ok: false, text: "Specify at least one color grade parameter or lutPreset." };
      }
      return runBatchWithDiff(cmds, `Updated color grade on ${shortId}.`, args.dryRun, state);
    },
  };

  const setClipTransformTool: AgentToolDefinition<{
    clipId: string;
    x?: number;
    y?: number;
    scale?: number;
    rotation?: number;
    opacity?: number;
    cornerRadius?: number;
    mirror?: boolean;
  }> = {
    name: "set_clip_transform",
    description:
      "Sets spatial transform and compositing parameters on a clip (x, y offset in canvas px, scale, rotation deg, opacity 0-1, cornerRadius, mirror).",
    category: "edit",
    jsonSchema: {
      type: "object",
      properties: {
        clipId: { type: "string" },
        x: { type: "number" },
        y: { type: "number" },
        scale: { type: "number" },
        rotation: { type: "number" },
        opacity: { type: "number" },
        cornerRadius: { type: "number" },
        mirror: { type: "boolean" },
      },
      required: ["clipId"],
    },
    parseArgs: makeParser(
      z.object({
        clipId: z.string().min(1),
        x: z.number().optional(),
        y: z.number().optional(),
        scale: z.number().min(0.05).max(10).optional(),
        rotation: z.number().min(-360).max(360).optional(),
        opacity: z.number().min(0).max(1).optional(),
        cornerRadius: z.number().min(0).max(400).optional(),
        mirror: z.boolean().optional(),
      })
    ),
    execute: async (args, state) => {
      const resolved = resolveClipId(args.clipId, state);
      if ("error" in resolved) return { ok: false, text: resolved.error };
      const { clip, shortId } = resolved;
      if (isClipOrTrackLocked(clip, state)) {
        return { ok: false, text: `Clip ${shortId} or its track is locked.` };
      }
      const patch: Partial<TimelineClip> = {
        ...(args.x !== undefined ? { x: args.x } : {}),
        ...(args.y !== undefined ? { y: args.y } : {}),
        ...(args.scale !== undefined ? { scale: args.scale } : {}),
        ...(args.rotation !== undefined ? { rotation: args.rotation } : {}),
        ...(args.opacity !== undefined ? { opacity: args.opacity } : {}),
        ...(args.cornerRadius !== undefined ? { cornerRadius: args.cornerRadius } : {}),
        ...(args.mirror !== undefined ? { mirror: args.mirror } : {}),
      };
      if (Object.keys(patch).length === 0) {
        return { ok: false, text: "Specify at least one transform property to update." };
      }
      return runBatchWithDiff(
        [{ type: "UPDATE_CLIP", clipId: clip.id, patch }],
        `Updated transform on ${shortId}.`,
        false,
        state
      );
    },
  };

  const setClipAudioTool: AgentToolDefinition<{
    clipId: string;
    volume?: number;
    muted?: boolean;
    pan?: number;
    disabled?: boolean;
  }> = {
    name: "set_clip_audio",
    description:
      "Controls audio and playback state on a clip (volume 0-2, muted boolean, stereo pan -1..1, disabled boolean).",
    category: "edit",
    jsonSchema: {
      type: "object",
      properties: {
        clipId: { type: "string" },
        volume: { type: "number" },
        muted: { type: "boolean" },
        pan: { type: "number" },
        disabled: { type: "boolean" },
      },
      required: ["clipId"],
    },
    parseArgs: makeParser(
      z.object({
        clipId: z.string().min(1),
        volume: z.number().min(0).max(2).optional(),
        muted: z.boolean().optional(),
        pan: z.number().min(-1).max(1).optional(),
        disabled: z.boolean().optional(),
      })
    ),
    execute: async (args, state) => {
      const resolved = resolveClipId(args.clipId, state);
      if ("error" in resolved) return { ok: false, text: resolved.error };
      const { clip, shortId } = resolved;
      if (isClipOrTrackLocked(clip, state)) {
        return { ok: false, text: `Clip ${shortId} or its track is locked.` };
      }
      const patch: Partial<TimelineClip> = {
        ...(args.volume !== undefined ? { volume: args.volume } : {}),
        ...(args.muted !== undefined ? { muted: args.muted } : {}),
        ...(args.pan !== undefined ? { pan: args.pan } : {}),
        ...(args.disabled !== undefined ? { disabled: args.disabled } : {}),
      };
      if (Object.keys(patch).length === 0) {
        return { ok: false, text: "Specify at least one audio/state property." };
      }
      return runBatchWithDiff(
        [{ type: "UPDATE_CLIP", clipId: clip.id, patch }],
        `Updated audio state on ${shortId}.`,
        false,
        state
      );
    },
  };

  const setMotionPresetTool: AgentToolDefinition<{
    clipId: string;
    presetId: string;
    startTime?: number;
    duration?: number;
    dryRun?: boolean;
  }> = {
    name: "set_motion_preset",
    description: "Applies a platform camera motion or transition preset (from CAMERA_MOTION_PRESETS) to a clip or time range.",
    category: "edit",
    jsonSchema: {
      type: "object",
      properties: {
        clipId: { type: "string" },
        presetId: { type: "string" },
        startTime: { type: "number" },
        duration: { type: "number" },
        dryRun: { type: "boolean" },
      },
      required: ["clipId", "presetId"],
    },
    parseArgs: makeParser(
      z.object({
        clipId: z.string().min(1),
        presetId: z.string().min(1),
        startTime: z.number().min(0).optional(),
        duration: z.number().positive().optional(),
        dryRun: z.boolean().optional(),
      })
    ),
    execute: async (args, state) => {
      const resolved = resolveClipId(args.clipId, state);
      if ("error" in resolved) return { ok: false, text: resolved.error };
      const { clip, shortId } = resolved;
      if (isClipOrTrackLocked(clip, state)) {
        return { ok: false, text: `Clip ${shortId} or its track is locked.` };
      }
      const customMotions = listCustomMotionPresets();
      const matchedPreset =
        CAMERA_MOTION_PRESETS.find((m) => m.id === args.presetId) ||
        CAMERA_MOTION_PRESETS.find((m) => m.name.toLowerCase().includes(args.presetId.toLowerCase()));
      const matchedCustom = !matchedPreset
        ? customMotions.find((m) => m.id === args.presetId) ||
          customMotions.find((m) => m.name.toLowerCase().includes(args.presetId.toLowerCase()))
        : undefined;
      if (!matchedPreset && !matchedCustom) {
        return {
          ok: false,
          text: `Unknown motion preset "${args.presetId}". Valid presets: ${[
            ...CAMERA_MOTION_PRESETS.slice(0, 10).map((m) => m.id),
            ...customMotions.map((m) => m.id),
          ].join(", ")}.`,
        };
      }
      const chosenId = matchedPreset?.id ?? matchedCustom!.id;
      const chosenName = matchedPreset?.name ?? matchedCustom!.name;
      return runBatchWithDiff(
        [
          {
            type: "APPLY_CAMERA_MOTION",
            presetId: chosenId,
            startTime: args.startTime ?? clip.start,
            duration: args.duration ?? Math.min(clip.duration, 3.0),
            trackId: clip.trackId,
          },
        ],
        `Applied platform motion "${chosenName}" (${chosenId}) to ${shortId}.`,
        args.dryRun,
        state
      );
    },
  };

  const setClipMatteTool: AgentToolDefinition<{
    clipId: string;
    enabled: boolean;
    outputMode?: "cutout" | "erase-subject" | "foreground-behind" | "manual";
    edgeRefinement?: number;
    edgeFeather?: number;
    edgeShift?: number;
    hairDetail?: number;
    spillRemoval?: number;
    clearScope?: "matte" | "text" | "effect" | "all";
    strokes?: Array<Omit<MatteBrushStroke, "id" | "radius" | "softness"> & { radius?: number; softness?: number }>;
    dryRun?: boolean;
  }> = {
    name: "set_clip_matte",
    description:
      "Enables or updates AI background removal / subject matte on a video or image clip. Use outputMode='cutout' to isolate the person with a transparent background so layers below show through and the character can be moved/resized, 'erase-subject' to invert the mask, 'manual' for manual brush cutouts, or 'foreground-behind' for text/effects behind the person.",
    category: "edit",
    jsonSchema: {
      type: "object",
      properties: {
        clipId: { type: "string" },
        enabled: { type: "boolean" },
        outputMode: {
          type: "string",
          enum: ["cutout", "erase-subject", "foreground-behind", "manual"],
        },
        edgeRefinement: { type: "number", minimum: 0, maximum: 1 },
        edgeFeather: { type: "number", minimum: 0, maximum: 1 },
        edgeShift: { type: "number", minimum: -1, maximum: 1 },
        hairDetail: { type: "number", minimum: 0, maximum: 1 },
        spillRemoval: { type: "number", minimum: 0, maximum: 1 },
        clearScope: {
          type: "string",
          enum: ["matte", "text", "effect", "all"],
        },
        strokes: {
          type: "array",
          items: {
            type: "object",
            properties: {
              mode: { type: "string", enum: ["add", "remove", "restore"] },
              scope: { type: "string", enum: ["matte", "text", "effect"] },
              points: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    x: { type: "number", minimum: 0, maximum: 1 },
                    y: { type: "number", minimum: 0, maximum: 1 },
                  },
                  required: ["x", "y"],
                },
              },
              radius: { type: "number", minimum: 0.005, maximum: 0.15 },
              softness: { type: "number", minimum: 0, maximum: 1 },
              timeRange: {
                type: "array",
                items: { type: "number" },
                minItems: 2,
                maxItems: 2,
              },
            },
            required: ["mode", "points"],
          },
        },
        dryRun: { type: "boolean" },
      },
      required: ["clipId", "enabled"],
    },
    parseArgs: makeParser(
      z.object({
        clipId: z.string().min(1),
        enabled: z.boolean(),
        outputMode: z.enum(["cutout", "erase-subject", "foreground-behind", "manual"]).optional(),
        edgeRefinement: z.number().min(0).max(1).optional(),
        edgeFeather: z.number().min(0).max(1).optional(),
        edgeShift: z.number().min(-1).max(1).optional(),
        hairDetail: z.number().min(0).max(1).optional(),
        spillRemoval: z.number().min(0).max(1).optional(),
        clearScope: z.enum(["matte", "text", "effect", "all"]).optional(),
        strokes: z
          .array(
            z.object({
              mode: z.enum(["add", "remove", "restore"]),
              scope: z.enum(["matte", "text", "effect"]).optional(),
              points: z.array(z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) })).min(1),
              radius: z.number().min(0.005).max(0.15).optional(),
              softness: z.number().min(0).max(1).optional(),
              timeRange: z.tuple([z.number().min(0), z.number().min(0)]).optional(),
            })
          )
          .optional(),
        dryRun: z.boolean().optional(),
      })
    ),
    execute: async (args, state) => {
      const resolved = resolveClipId(args.clipId, state);
      if ("error" in resolved) return { ok: false, text: resolved.error };
      const { clip, shortId } = resolved;
      if (isClipOrTrackLocked(clip, state)) {
        return { ok: false, text: `Clip ${shortId} or its track is locked.` };
      }
      if (clip.type !== "video" && clip.type !== "image") {
        return { ok: false, text: `Clip ${shortId} is "${clip.type}"; matte only applies to video or image clips.` };
      }
      const prev = clip.matte;
      const nextMode = args.outputMode ?? (args.enabled ? prev?.outputMode ?? "cutout" : "foreground-behind");
      let baseStrokes = prev?.strokes ?? [];
      if (args.clearScope === "all") {
        baseStrokes = [];
      } else if (args.clearScope) {
        baseStrokes = baseStrokes.filter((s) => (s.scope ?? "matte") !== args.clearScope);
      }
      const addedStrokes = (args.strokes ?? []).map((s, idx) => ({
        id: `ai_stroke_${Date.now()}_${idx}`,
        mode: s.mode,
        scope: s.scope ?? "matte",
        points: s.points,
        radius: s.radius ?? 0.04,
        softness: s.softness ?? (s.mode === "restore" ? 0 : 0.35),
        ...(s.timeRange ? { timeRange: s.timeRange } : {}),
      }));
      const nextMatte = {
        enabled: args.enabled,
        outputMode: nextMode,
        modelId: prev?.modelId ?? "mediapipe-selfie-segmenter-v1",
        version: prev?.version ?? 3,
        strokes: [...baseStrokes, ...addedStrokes],
        params: {
          edgeRefinement: args.edgeRefinement ?? prev?.params?.edgeRefinement ?? 0.65,
          edgeFeather: args.edgeFeather ?? prev?.params?.edgeFeather ?? 0.25,
          edgeShift: args.edgeShift ?? prev?.params?.edgeShift ?? 0,
          hairDetail: args.hairDetail ?? prev?.params?.hairDetail ?? 0.75,
          spillRemoval: args.spillRemoval ?? prev?.params?.spillRemoval ?? 0.75,
          temporalSmoothing: prev?.params?.temporalSmoothing ?? 0.65,
          matteStrength: prev?.params?.matteStrength ?? 1.0,
          maskOpacity: prev?.params?.maskOpacity ?? 1.0,
        },
      };
      return runBatchWithDiff(
        [{ type: "UPDATE_CLIP", clipId: clip.id, patch: { matte: nextMatte } }],
        `Updated background matte on ${shortId} (enabled=${args.enabled}, mode=${nextMode}, strokes=${nextMatte.strokes.length}).`,
        args.dryRun,
        state
      );
    },
  };

  const reframeTool: AgentToolDefinition<{ aspect: AspectRatio; dryRun?: boolean }> = {
    name: "reframe",
    description: "Reframes the project aspect ratio (e.g. 9:16, 16:9, 1:1, 4:5).",
    category: "edit",
    jsonSchema: {
      type: "object",
      properties: {
        aspect: { type: "string", enum: ["16:9", "9:16", "1:1", "21:9"] },
        dryRun: { type: "boolean" },
      },
      required: ["aspect"],
    },
    parseArgs: makeParser(
      z.object({
        aspect: z.enum(["16:9", "9:16", "1:1", "21:9"]),
        dryRun: z.boolean().optional(),
      })
    ),
    execute: async (args, state) => {
      if (args.dryRun) {
        return { ok: true, text: `Dry-run: would reframe timeline to ${args.aspect}.` };
      }
      state.aspectRatio = args.aspect;
      return {
        ok: true,
        text: `Reframed timeline aspect ratio to ${args.aspect}.`,
        mutated: true,
        data: { aspectRatio: args.aspect },
      };
    },
  };

  const setSpeedTool: AgentToolDefinition<{ clipId: string; speed: number; dryRun?: boolean }> = {
    name: "set_speed",
    description: "Sets the playback speed multiplier (0.25 to 4.0) of a video or audio clip; the clip's duration scales to match. Other clip types have no playback speed.",
    category: "edit",
    jsonSchema: {
      type: "object",
      properties: {
        clipId: { type: "string" },
        speed: { type: "number" },
        dryRun: { type: "boolean" },
      },
      required: ["clipId", "speed"],
    },
    parseArgs: makeParser(
      z.object({
        clipId: z.string().min(1),
        speed: z.number().min(0.25).max(4),
        dryRun: z.boolean().optional(),
      })
    ),
    execute: async (args, state) => {
      const resolved = resolveClipId(args.clipId, state);
      if ("error" in resolved) return { ok: false, text: resolved.error };
      const { clip, shortId } = resolved;
      if (isClipOrTrackLocked(clip, state)) {
        return { ok: false, text: `Clip ${shortId} or its track is locked.` };
      }
      // Speed is stored as the media playback rate, so only video and audio play it.
      const clipType = clip.type ?? "video";
      if (clipType !== "video" && clipType !== "audio") {
        return {
          ok: false,
          text: `Cannot set speed on ${shortId}: it is a ${clipType} clip, and speed applies only to video and audio clips. To change how long it shows, use trim; to change how it animates, use its motion or animation settings.`,
        };
      }
      if (args.dryRun) {
        return { ok: true, text: `Dry-run: would set ${shortId} speed to ${args.speed}x.` };
      }
      const nextDuration = Math.max(0.2, Number((clip.duration / args.speed).toFixed(2)));
      return runBatchWithDiff(
        [{ type: "UPDATE_CLIP", clipId: clip.id, patch: { speed: args.speed, duration: nextDuration } }],
        `Set ${shortId} speed to ${args.speed}x (new duration ${nextDuration.toFixed(2)}s).`,
        false,
        state
      );
    },
  };

  const readStoredList = <T = Record<string, any>>(key: string): T[] => {
    try {
      if (typeof localStorage === "undefined") return [];
      const raw = localStorage.getItem(key);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  };

  // --- KNOWLEDGE TOOLS ---
  const loadSkillTool: AgentToolDefinition<{ name: string; reference?: string }> = {
    name: "load_skill",
    description:
      "Loads a built-in or user-created SKILL.md playbook on demand, or reads a specific reference doc inside its references/ folder.",
    category: "knowledge",
    jsonSchema: {
      type: "object",
      properties: {
        name: { type: "string" },
        reference: {
          type: "string",
          description: "Optional reference filename inside references/ (e.g. 'shot-fitness.md').",
        },
      },
      required: ["name"],
    },
    parseArgs: makeParser(
      z.object({ name: z.string().min(1), reference: z.string().optional() })
    ),
    execute: async (args, state) => {
      const q = args.name
        .trim()
        .replace(/^\/+/, "")
        .replace(/^sub-skills\//i, "")
        .replace(/\/SKILL\.md$/i, "")
        .replace(/\.md$/i, "")
        .toLowerCase();
      const all = state.skillRegistry.getAll();
      const found =
        state.skillRegistry.get(args.name) ||
        state.skillRegistry.get(q) ||
        all.find((s) => s.id.toLowerCase() === q || s.id.toLowerCase().includes(q) || s.name.toLowerCase().includes(q));
      if (found) {
        if (args.reference) {
          const refText = state.skillRegistry.readSkillReference(found.id, args.reference);
          if (!refText) {
            const avail = state.skillRegistry.getSkillReferences(found.id);
            return {
              ok: false,
              text: `Reference "${args.reference}" not found in "${found.id}". Available references: ${avail.join(", ") || "none"}.`,
            };
          }
          return {
            ok: true,
            text: `[Skill Reference: ${found.id}/references/${args.reference}]\n${refText.slice(0, 3200)}`,
          };
        }
        const refs = state.skillRegistry.getSkillReferences(found.id);
        const refsLine =
          refs.length > 0
            ? `\nReferences (load on-demand via load_skill({ name: "${found.id}", reference: "<file>" })): ${refs.join(", ")}`
            : "";
        return {
          ok: true,
          text: `[Skill: ${found.name} (${found.id})]\nAllowed ops: ${found.allowedOperations.join(", ")}${refsLine}\n${found.instructions.slice(0, 12000)}`,
        };
      }
      const customSkills = readStoredList<{ id: string; name: string; description: string; instructions: string }>("ai_editor_custom_skills");
      const customFound = customSkills.find(
        (s) => s.id.toLowerCase() === q || s.id.toLowerCase().includes(q) || s.name.toLowerCase().includes(q)
      );
      if (customFound) {
        return {
          ok: true,
          text: `[Custom Skill: ${customFound.name} (${customFound.id})]\n${customFound.instructions.slice(0, 1800)}`,
        };
      }
      return {
        ok: false,
        text: `Skill "${args.name}" not found. Available skills: ${[...all.map((s) => s.id), ...customSkills.map((s) => s.id)].join(", ")}.`,
      };
    },
  };

  const createCustomMotionTool: AgentToolDefinition<{
    id?: string;
    name: string;
    description?: string;
    duration?: number;
    glsl?: string;
    glslBody?: string;
    keyframes?: Array<{ t: number; scale?: number; x?: number; y?: number; rotate?: number }>;
  }> = {
    name: "create_custom_motion",
    description:
      "Creates and registers a reusable custom camera motion preset or GLSL transition in the motion engine (persisted to localStorage) for the user/AI Playground. Call search_resources first; create only when no existing template matches the request.",
    category: "knowledge",
    jsonSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        name: { type: "string" },
        description: { type: "string" },
        duration: { type: "number" },
        glsl: { type: "string" },
        glslBody: { type: "string" },
        keyframes: { type: "array" },
      },
      required: ["name"],
    },
    parseArgs: makeParser(
      z.object({
        id: z.string().optional(),
        name: z.string().min(1),
        description: z.string().optional(),
        duration: z.number().positive().optional(),
        glsl: z.string().optional(),
        glslBody: z.string().optional(),
        keyframes: z
          .array(
            z.object({
              t: z.number().min(0).max(1),
              scale: z.number().positive().optional(),
              x: z.number().optional(),
              y: z.number().optional(),
              rotate: z.number().optional(),
            })
          )
          .min(2)
          .optional(),
      })
    ),
    execute: async (args) => {
      const id = args.id || `custom_motion_${Date.now()}`;
      const hasGlsl = Boolean(args.glslBody?.trim() || args.glsl?.trim());
      if (!hasGlsl && (!args.keyframes || args.keyframes.length < 2)) {
        return {
          ok: false,
          text: "Provide either `glslBody` (or `glsl`) for a GLSL transition, or at least 2 `keyframes` for a camera motion preset.",
        };
      }
      const glslId = args.glslBody?.trim() ? args.glsl?.trim() || id : args.glsl?.trim();
      if (args.glslBody?.trim() && glslId) {
        try {
          registerCustomGlTransition({
            id: glslId,
            name: args.name,
            body: args.glslBody.trim(),
          });
        } catch (err) {
          return {
            ok: false,
            text: `Invalid GLSL transition shader: ${err instanceof Error ? err.message : String(err)}`,
          };
        }
      }
      const keyframes = (args.keyframes && args.keyframes.length >= 2
        ? args.keyframes
        : [
            { t: 0, scale: 1, x: 0, y: 0, rotate: 0 },
            { t: 1, scale: 1, x: 0, y: 0, rotate: 0 },
          ]
      ).map((k) => ({
        t: k.t,
        scale: k.scale ?? 1,
        offsetX: k.x ?? 0,
        offsetY: k.y ?? 0,
        rotation: k.rotate ?? 0,
      }));
      const preset = registerCustomMotionPreset({
        id,
        name: args.name,
        shortLabel: args.name.slice(0, 12),
        description: args.description || `AI-created motion: ${args.name}`,
        ...(glslId ? { glsl: glslId } : {}),
        ...(args.glslBody?.trim() ? { glslBody: args.glslBody.trim() } : {}),
        keyframes,
      });
      return {
        ok: true,
        text: `Registered custom ${hasGlsl ? "GL transition" : "motion"} "${preset.name}" (${preset.id}) in localStorage. Use set_motion_preset or APPLY_CAMERA_MOTION to apply it.`,
        data: { preset },
      };
    },
  };

  const createCustomSkillTool: AgentToolDefinition<{
    id?: string;
    name: string;
    description: string;
    instructions: string;
  }> = {
    name: "create_custom_skill",
    description: "Creates and saves a reusable AI editing skill playbook (for AI Playground & future runs). Call search_resources first; create only when no existing template matches the request.",
    category: "knowledge",
    jsonSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        name: { type: "string" },
        description: { type: "string" },
        instructions: { type: "string" },
      },
      required: ["name", "description", "instructions"],
    },
    parseArgs: makeParser(
      z.object({
        id: z.string().optional(),
        name: z.string().min(1),
        description: z.string().min(1),
        instructions: z.string().min(10),
      })
    ),
    execute: async (args) => {
      const id = args.id || args.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      const entry = {
        id,
        name: args.name,
        description: args.description,
        instructions: args.instructions,
        createdAt: new Date().toISOString(),
      };
      try {
        if (typeof localStorage !== "undefined") {
          const existing = JSON.parse(localStorage.getItem("ai_editor_custom_skills") || "[]");
          const next = [entry, ...existing.filter((s: any) => s.id !== id)].slice(0, 30);
          localStorage.setItem("ai_editor_custom_skills", JSON.stringify(next));
        }
      } catch {
        // ignore storage errors
      }
      return {
        ok: true,
        text: `Saved custom skill "${entry.name}" (${entry.id}).`,
        data: { skill: entry },
      };
    },
  };

  const createCustomCaptionPresetTool: AgentToolDefinition<{
    id?: string;
    name: string;
    category?: string;
    behindSubject?: boolean;
    fontFamily?: string;
    fontSize?: number;
    fontWeight?: number;
    color?: string;
    highlightColor?: string;
    backgroundColor?: string;
    outlineColor?: string;
    position?: "top" | "center" | "bottom";
    animation?: "pop" | "fade" | "slide-up" | "none";
    uppercase?: boolean;
  }> = {
    name: "create_custom_caption_preset",
    description:
      "Creates or updates a reusable Caption Preset (Behind Subject AI, Dynamic, Creator, Editorial, Custom) for SubtitlesPanel & AI Playground. Call search_resources first; create only when no existing template matches the request.",
    category: "knowledge",
    jsonSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        name: { type: "string" },
        category: { type: "string", enum: ["behind-subject", "dynamic", "creator", "editorial", "custom"] },
        behindSubject: { type: "boolean" },
        fontFamily: { type: "string" },
        fontSize: { type: "number" },
        fontWeight: { type: "number" },
        color: { type: "string" },
        highlightColor: { type: "string" },
        backgroundColor: { type: "string" },
        outlineColor: { type: "string" },
        position: { type: "string", enum: ["top", "center", "bottom"] },
        animation: { type: "string", enum: ["pop", "fade", "slide-up", "none"] },
        uppercase: { type: "boolean" },
      },
      required: ["name"],
    },
    parseArgs: makeParser(
      z.object({
        id: z.string().optional(),
        name: z.string().min(1),
        category: z.enum(["behind-subject", "dynamic", "creator", "editorial", "custom"]).optional(),
        behindSubject: z.boolean().optional(),
        fontFamily: z.string().optional(),
        fontSize: z.number().optional(),
        fontWeight: z.number().optional(),
        color: z.string().optional(),
        highlightColor: z.string().optional(),
        backgroundColor: z.string().optional(),
        outlineColor: z.string().optional(),
        position: z.enum(["top", "center", "bottom"]).optional(),
        animation: z.enum(["pop", "fade", "slide-up", "none"]).optional(),
        uppercase: z.boolean().optional(),
      })
    ),
    execute: async (args, state) => {
      const saved = registerCustomCaptionPreset({
        ...(args as any),
        category: (args.category as any) ?? "custom",
        source: "ai",
      });
      // Activation is delivered as captionStyleId in the run output.
      state.captionStyleId = saved.id;
      return {
        ok: true,
        mutated: true,
        text: `Registered custom caption preset "${saved.name}" (${saved.id}) and activated it.`,
        data: { preset: saved },
      };
    },
  };

  const setCaptionStyleTool: AgentToolDefinition<{ styleId: string }> = {
    name: "set_caption_style",
    description: "Applies an existing or custom Caption Preset by ID (e.g. billboard, sideline, rapid, hormozi, butter) to all caption nodes.",
    category: "edit",
    jsonSchema: {
      type: "object",
      properties: { styleId: { type: "string" } },
      required: ["styleId"],
    },
    parseArgs: makeParser(z.object({ styleId: z.string().min(1) })),
    execute: async (args, state) => {
      const presets = listCaptionPresets();
      const preset =
        presets.find((p) => p.id === args.styleId) ??
        CAPTION_STYLE_PRESETS.find((p) => p.id === args.styleId);
      if (!preset) {
        return {
          ok: false,
          text: `Unknown caption preset "${args.styleId}". Valid presets: ${presets.map((p) => p.id).join(", ")}.`,
        };
      }
      // Delivered as captionStyleId in the run output; the editor applies it.
      state.captionStyleId = preset.id;
      return {
        ok: true,
        mutated: true,
        text: `Applied caption preset "${preset.name}" (${preset.id}).`,
        data: { preset },
      };
    },
  };

  const createCustomTextMotionTool: AgentToolDefinition<{
    id?: string;
    name: string;
    phase?: "in" | "loop" | "out";
    category?: string;
    defaultDuration?: number;
    code: string;
  }> = {
    name: "create_custom_text_motion",
    description:
      "Creates or updates a reusable custom Text Motion (In/Loop/Out) with Sucrase code for TextPanel & AI Playground. Call search_resources first; create only when no existing template matches the request.",
    category: "knowledge",
    jsonSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        name: { type: "string" },
        phase: { type: "string", enum: ["in", "loop", "out"] },
        category: { type: "string" },
        defaultDuration: { type: "number" },
        code: { type: "string" },
      },
      required: ["name", "code"],
    },
    parseArgs: makeParser(
      z.object({
        id: z.string().optional(),
        name: z.string().min(1),
        phase: z.enum(["in", "loop", "out"]).optional(),
        category: z.string().optional(),
        defaultDuration: z.number().optional(),
        code: z.string().min(10),
      })
    ),
    execute: async (args) => {
      try {
        const saved = registerCustomTextMotion({
          id: args.id,
          name: args.name,
          phase: args.phase,
          category: (args.category as any) ?? "custom",
          defaultDuration: args.defaultDuration,
          code: args.code,
          source: "ai",
        });
        return {
          ok: true,
          text: `Registered custom text motion "${saved.name}" (${saved.id}).`,
          data: { motion: saved },
        };
      } catch (err: unknown) {
        return {
          ok: false,
          text: `Invalid text motion code: ${err instanceof Error ? err.message : String(err)}`,
        };
      }
    },
  };

  const addEffectClipTool: AgentToolDefinition<{
    effectId: string;
    start?: number;
    duration?: number;
    amount?: number;
    fadeIn?: number;
    fadeOut?: number;
    applyTo?: "all" | "subject" | "background";
    params?: Record<string, number | boolean>;
  }> = {
    name: "add_effect_clip",
    description:
      "Adds a Video Effect node onto the Effects track (fx1) at the given start time and duration.",
    category: "edit",
    jsonSchema: {
      type: "object",
      properties: {
        effectId: { type: "string" },
        start: { type: "number" },
        duration: { type: "number" },
        amount: { type: "number" },
        fadeIn: { type: "number" },
        fadeOut: { type: "number" },
        applyTo: { type: "string", enum: ["all", "subject", "background"] },
        params: { type: "object" },
      },
      required: ["effectId"],
    },
    parseArgs: makeParser(
      z.object({
        effectId: z.string().min(1),
        start: z.number().optional(),
        duration: z.number().optional(),
        amount: z.number().optional(),
        fadeIn: z.number().optional(),
        fadeOut: z.number().optional(),
        applyTo: z.enum(["all", "subject", "background"]).optional(),
        params: z.record(z.string(), z.union([z.number(), z.boolean()])).optional(),
      })
    ),
    execute: async (args, state) => {
      const effects = listVideoEffects();
      const preset = effects.find((v) => v.id === args.effectId);
      if (!preset) {
        const near = searchLibrary(args.effectId, { kinds: ["video-effect"], limit: 6 }).map((e) => e.id);
        return {
          ok: false,
          text: `Unknown video effect "${args.effectId}". ${
            near.length > 0 ? `Closest ids: ${near.join(", ")}.` : `Examples: ${effects.slice(0, 6).map((v) => v.id).join(", ")}.`
          } Use search_resources to find one.`,
        };
      }
      const defaultParams: Record<string, number | boolean> = {};
      for (const p of preset.params) defaultParams[p.key] = p.defaultValue;
      // The id travels inside the ADD_CLIP command, so the editor's replay
      // inserts this same id; it only has to be unique on the agent timeline.
      const idStem = `fx_${preset.id}_${Math.round((args.start ?? state.currentTime ?? 0) * 1000)}`;
      let fxId = idStem;
      for (let n = 2; state.clips.some((c) => c.id === fxId); n++) fxId = `${idStem}_${n}`;
      const newClip: TimelineClip = {
        id: fxId,
        name: preset.name,
        type: "effect",
        trackId: "fx1",
        start: args.start ?? state.currentTime ?? 0,
        duration: args.duration ?? preset.defaultDuration ?? 2.0,
        color: "bg-violet-950/70 border-violet-400/50",
        effectConfig: {
          effectId: preset.id,
          name: preset.name,
          amount: args.amount ?? 100,
          fadeIn: args.fadeIn ?? 0,
          fadeOut: args.fadeOut ?? 0,
          category: preset.category,
          applyTo: args.applyTo ?? "all",
          params: { ...defaultParams, ...(args.params ?? {}) },
          animateInOut: false,
          entryDuration: 0.8,
          exitDuration: 0.6,
          code: preset.code,
        },
      };
      const res = runBatchWithDiff(
        [{ type: "ADD_CLIP", clip: newClip }],
        `Added "${preset.name}" effect node on Effects track at ${newClip.start.toFixed(1)}s (${newClip.duration.toFixed(1)}s).`,
        false,
        state
      );
      return res.ok ? { ...res, data: { ...res.data, clip: newClip } } : res;
    },
  };

  const updateEffectClipTool: AgentToolDefinition<{
    clipId: string;
    amount?: number;
    fadeIn?: number;
    fadeOut?: number;
    applyTo?: "all" | "subject" | "background";
    params?: Record<string, number | boolean>;
    animateInOut?: boolean;
    entryDuration?: number;
    exitDuration?: number;
    code?: string;
  }> = {
    name: "update_effect_clip",
    description:
      "Updates any parameter, timing envelope, target, or code on an Effect node in the Effects track.",
    category: "edit",
    jsonSchema: {
      type: "object",
      properties: {
        clipId: { type: "string" },
        amount: { type: "number" },
        fadeIn: { type: "number" },
        fadeOut: { type: "number" },
        applyTo: { type: "string", enum: ["all", "subject", "background"] },
        params: { type: "object" },
        animateInOut: { type: "boolean" },
        entryDuration: { type: "number" },
        exitDuration: { type: "number" },
        code: { type: "string" },
      },
      required: ["clipId"],
    },
    parseArgs: makeParser(
      z.object({
        clipId: z.string().min(1),
        amount: z.number().optional(),
        fadeIn: z.number().optional(),
        fadeOut: z.number().optional(),
        applyTo: z.enum(["all", "subject", "background"]).optional(),
        params: z.record(z.string(), z.union([z.number(), z.boolean()])).optional(),
        animateInOut: z.boolean().optional(),
        entryDuration: z.number().optional(),
        exitDuration: z.number().optional(),
        code: z.string().optional(),
      })
    ),
    execute: async (args, state) => {
      const resolved = resolveClipId(args.clipId, state);
      if ("error" in resolved) return { ok: false, text: resolved.error };
      const { clip, shortId } = resolved;
      if (!clip.effectConfig) {
        return { ok: false, text: `Clip ${shortId} ("${clip.name}") is not an Effect node.` };
      }
      const effectPatch = {
        ...(args.amount !== undefined ? { amount: args.amount } : {}),
        ...(args.fadeIn !== undefined ? { fadeIn: args.fadeIn } : {}),
        ...(args.fadeOut !== undefined ? { fadeOut: args.fadeOut } : {}),
        ...(args.applyTo !== undefined ? { applyTo: args.applyTo } : {}),
        ...(args.animateInOut !== undefined ? { animateInOut: args.animateInOut } : {}),
        ...(args.entryDuration !== undefined ? { entryDuration: args.entryDuration } : {}),
        ...(args.exitDuration !== undefined ? { exitDuration: args.exitDuration } : {}),
        ...(args.code !== undefined ? { code: args.code } : {}),
        ...(args.params !== undefined ? { params: args.params } : {}),
      };
      return runBatchWithDiff(
        [{ type: "UPDATE_CLIP", clipId: clip.id, patch: { effectConfig: effectPatch } }],
        `Updated effect node "${clip.name}" (${clip.id}).`,
        false,
        state
      );
    },
  };

  const createCustomVideoEffectTool: AgentToolDefinition<{
    id?: string;
    name: string;
    category?: string;
    description?: string;
    grade: Record<string, number>;
    code?: string;
    params?: VideoEffectParamSchema[];
    previewFilter?: string;
  }> = {
    name: "create_custom_video_effect",
    description:
      "Creates or updates a reusable custom Video Effect preset for EffectsPanel -> Video & AI Playground. The rendered look comes from `grade` and `previewFilter` (CSS filter); `code` (GLSL) is stored for reference only. Call search_resources first; create only when no existing template matches the request.",
    category: "knowledge",
    jsonSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        name: { type: "string" },
        category: { type: "string" },
        description: { type: "string" },
        grade: { type: "object" },
        code: { type: "string", description: "GLSL shader source (stored, not executed)" },
        params: {
          type: "array",
          items: {
            type: "object",
            properties: {
              key: { type: "string" },
              label: { type: "string" },
              min: { type: "number" },
              max: { type: "number" },
              step: { type: "number" },
              defaultValue: { type: "number" },
            },
            required: ["key", "label", "min", "max", "defaultValue"],
          },
        },
        previewFilter: { type: "string", description: "CSS filter, e.g. \"contrast(1.1) saturate(1.3)\"" },
      },
      required: ["name", "grade"],
    },
    parseArgs: makeParser(
      z.object({
        id: z.string().optional(),
        name: z.string().min(1),
        category: z.string().optional(),
        description: z.string().optional(),
        grade: z.record(z.string(), z.number()),
        code: z.string().optional(),
        params: z
          .array(
            z.object({
              key: z.string().min(1),
              label: z.string().min(1),
              min: z.number(),
              max: z.number(),
              step: z.number().positive().optional(),
              defaultValue: z.number(),
            })
          )
          .optional(),
        previewFilter: z.string().optional(),
      })
    ),
    execute: async (args) => {
      const saved = registerCustomVideoEffect({
        id: args.id,
        name: args.name,
        category: (args.category as any) ?? "custom",
        description: args.description,
        grade: args.grade,
        code: args.code,
        params: args.params,
        previewFilter: args.previewFilter,
        source: "ai",
      });
      return {
        ok: true,
        text: `Registered custom video effect "${saved.name}" (${saved.id}).`,
        data: { effect: saved },
      };
    },
  };

  const createCustomTextEffectTool: AgentToolDefinition<{
    name: string;
    category?: string;
    code: string;
    prompt?: string;
  }> = {
    name: "create_custom_text_effect",
    description: "Creates, validates (Sucrase), and persists a reusable custom per-character text effect for TextPanel & AI Playground. Call search_resources first; create only when no existing template matches the request.",
    category: "knowledge",
    jsonSchema: {
      type: "object",
      properties: {
        name: { type: "string" },
        category: { type: "string" },
        code: { type: "string" },
        prompt: { type: "string" },
      },
      required: ["name", "code"],
    },
    parseArgs: makeParser(
      z.object({
        name: z.string().min(1),
        category: z.string().optional(),
        code: z.string().min(10),
        prompt: z.string().optional(),
      })
    ),
    execute: async (args) => {
      try {
        const saved = registerCustomTextEffect(args);
        return {
          ok: true,
          text: `Registered custom text effect "${saved.name}" (${saved.id}).`,
          data: { effect: saved },
        };
      } catch (err: unknown) {
        return {
          ok: false,
          text: `Invalid text effect code: ${err instanceof Error ? err.message : String(err)}`,
        };
      }
    },
  };

  const listResourcesTool: AgentToolDefinition<{ type?: string }> = {
    name: "list_resources",
    description: "Lists all real editor resources including templates, fonts, text animations, built-in & custom motions, skills, custom text effects, the effect/motion template library, and capabilities.",
    category: "knowledge",
    jsonSchema: {
      type: "object",
      properties: {
        type: { type: "string", enum: ["templates", "fonts", "text_animations", "motions", "skills", "library", "capabilities", "all"] },
      },
    },
    parseArgs: makeParser(
      z.object({
        type: z.enum(["templates", "fonts", "text_animations", "motions", "skills", "library", "capabilities", "all"]).optional(),
      })
    ),
    execute: async (args, state) => {
      const kind = args.type ?? "all";
      const out: string[] = [];
      if (kind === "templates" || kind === "all") {
        out.push(`Templates: ${BUILTIN_TEMPLATES.map((t) => t.id).join(", ")}`);
      }
      if (kind === "fonts" || kind === "all") {
        out.push(`Fonts: ${EDITOR_FONT_FAMILIES.map((f) => f.id).join(", ")}`);
      }
      if (kind === "text_animations" || kind === "all") {
        const textMotions = listTextMotions().map((m) => `${m.id}(${m.name},${m.phase})`);
        const textEffects = [
          ...BUILTIN_TEXT_EFFECT_TEMPLATES.map((e) => `${e.id}(${e.name})`),
          ...listCustomTextEffects().map((e) => `${e.id}(${e.name},custom)`),
        ];
        const videoEffects = listVideoEffects().map((v) => `${v.id}(${v.name})`);
        const captionPresets = listCaptionPresets().map((c) => `${c.id}(${c.name},${c.category})`);
        out.push(`TextAnimations: ${TEXT_ANIMATION_PRESETS.map((a) => a.id).join(", ")}`);
        out.push(`TextMotions: ${textMotions.join(", ")}`);
        out.push(`TextEffects: ${textEffects.join(", ")}`);
        out.push(`VideoEffects: ${videoEffects.join(", ")}`);
        out.push(`CaptionPresets: ${captionPresets.join(", ")}`);
      }
      if (kind === "motions" || kind === "all") {
        const custom = listCustomMotionPresets().map((m) => `${m.id}(${m.name},custom)`);
        out.push(
          `Motions: ${[...CAMERA_MOTION_PRESETS.map((m) => `${m.id}(${m.name})`), ...custom].join(", ")}`
        );
      }
      if (kind === "skills" || kind === "all") {
        const customSkills = readStoredList<{ id: string; name: string }>("ai_editor_custom_skills").map((s) => `${s.id}(custom)`);
        out.push(`Skills: ${[...state.skillRegistry.getAll().map((s) => s.id), ...customSkills].join(", ")}`);
      }
      if (kind === "library" || kind === "all") {
        out.push(`Library: ${JSON.stringify(listLibrary().map(toCompactLibraryRow))}`);
      }
      if (kind === "capabilities" || kind === "all") {
        out.push(
          `Capabilities: ${state.registry
            .getAll()
            .filter((r) => r.status === "available")
            .map((r) => r.id)
            .join(", ")}`
        );
      }
      return { ok: true, text: out.join("\n") };
    },
  };

  const searchResourcesTool: AgentToolDefinition<{ query: string }> = {
    name: "search_resources",
    description:
      "Searches templates, fonts, text animations, skills, and the effect/motion template library (video effects, text effects, text motions, camera motions) matching a query.",
    category: "knowledge",
    jsonSchema: {
      type: "object",
      properties: { query: { type: "string" } },
      required: ["query"],
    },
    parseArgs: makeParser(z.object({ query: z.string().min(1) })),
    execute: async (args, state) => {
      const q = args.query.toLowerCase();
      const matches: string[] = [];
      BUILTIN_TEMPLATES.filter((t) => t.id.toLowerCase().includes(q) || t.name.toLowerCase().includes(q)).forEach((t) =>
        matches.push(`template:${t.id}`)
      );
      EDITOR_FONT_FAMILIES.filter((f) => f.id.toLowerCase().includes(q) || f.name.toLowerCase().includes(q)).forEach((f) =>
        matches.push(`font:${f.id}`)
      );
      TEXT_ANIMATION_PRESETS.filter((a) => a.id.toLowerCase().includes(q) || a.name.toLowerCase().includes(q)).forEach((a) =>
        matches.push(`animation:${a.id}`)
      );
      state.skillRegistry
        .getAll()
        .filter((s) => s.id.toLowerCase().includes(q) || s.name.toLowerCase().includes(q))
        .forEach((s) => matches.push(`skill:${s.id}`));
      const library = searchLibrary(args.query, { limit: 20 }).map(toCompactLibraryRow);
      const lines: string[] = [];
      if (matches.length > 0) lines.push(`Matches: ${matches.slice(0, 20).join(", ")}`);
      if (library.length > 0) lines.push(`Library: ${JSON.stringify(library)}`);
      return {
        ok: true,
        text: lines.length > 0 ? lines.join("\n") : `No resources matched "${args.query}".`,
        data: { library },
      };
    },
  };

  // --- CHECK TOOLS ---
  const validateTool: AgentToolDefinition<{ commands: EngineCommand[] }> = {
    name: "validate",
    description: "Validates raw EngineCommands against current timeline bounds and schemas without mutating state.",
    category: "check",
    jsonSchema: {
      type: "object",
      properties: { commands: { type: "array" } },
      required: ["commands"],
    },
    parseArgs: makeParser(z.object({ commands: z.array(z.any()).min(1) })),
    execute: async (args, state) => {
      const res = validateCommands(args.commands, state.clips, state.currentTime, state.selectedClipId, state.registry);
      return {
        ok: res.valid,
        text: res.valid ? "Commands are valid." : `Invalid: ${res.issues.map((i) => i.message).join("; ")}`,
      };
    },
  };

  const qcReportTool: AgentToolDefinition<Record<string, never>> = {
    name: "qc_report",
    description: "Runs deterministic structural, playback, director-review, and export-compatibility QC on the current timeline.",
    category: "check",
    jsonSchema: { type: "object", properties: {} },
    parseArgs: makeParser(z.object({})),
    execute: async (_args, state) => {
      const qc = verifyTimelineQuality({ clips: state.clips, aspectRatio: state.aspectRatio });
      const review = reviewTimeline(state.clips, state.aspectRatio);
      const issueLines = [
        ...qc.issues.map((i) => `[${i.code}] ${i.message}`),
        ...review.issues.map((i) => `[${i.severity.toUpperCase()}:${i.code}] ${i.message}`),
      ];
      return {
        ok: qc.passed && review.passed,
        text: `QC passed=${qc.passed}, Review score=${review.score}/100 (passed=${review.passed}). Issues (${issueLines.length}): ${issueLines.slice(0, 8).join("; ") || "none"}.`,
        data: { qc, review },
      };
    },
  };

  const renderPreviewTool: AgentToolDefinition<{ startTime?: number; endTime?: number }> = {
    name: "render_preview",
    description: "Prepares/renders a lightweight frame preview over the specified timeline range.",
    category: "check",
    jsonSchema: {
      type: "object",
      properties: { startTime: { type: "number" }, endTime: { type: "number" } },
    },
    parseArgs: makeParser(
      z.object({ startTime: z.number().min(0).optional(), endTime: z.number().min(0).optional() })
    ),
    execute: async (args, state) => {
      const dur = state.clips.reduce((m, c) => Math.max(m, c.start + c.duration), 0);
      const s = args.startTime ?? 0;
      const e = Math.min(dur, args.endTime ?? dur);
      return {
        ok: true,
        text: `Preview ready for ${s.toFixed(2)}s-${e.toFixed(2)}s (${state.clips.length} clips, ${state.aspectRatio}). Call inspect_preview to view frames.`,
        data: { startTime: s, endTime: e },
      };
    },
  };

  const verifyTimelineTool: AgentToolDefinition<{ targetDuration?: number }> = {
    name: "verify_timeline",
    description: "Lints the current timeline for overlaps, primary-track gaps, missing media, off-screen text/captions, and export compatibility.",
    category: "check",
    jsonSchema: {
      type: "object",
      properties: { targetDuration: { type: "number" } },
    },
    parseArgs: makeParser(z.object({ targetDuration: z.number().min(0).optional() })),
    execute: async (args, state) => {
      const res = verifyTimeline({
        clips: state.clips,
        aspectRatio: state.aspectRatio,
        targetDuration: args.targetDuration,
      });
      const allIssues = [
        ...res.structural.issues,
        ...res.playback.issues,
        ...res.exportCompatibility.issues,
      ];
      const unique = allIssues.filter(
        (item, idx, arr) => arr.findIndex((x) => x.code === item.code && x.clipId === item.clipId && x.message === item.message) === idx
      );
      return {
        ok: res.passed && res.playback.passed,
        text: `Checked the current timeline (rev ${state.timelineVersion}, ${state.appliedCommands.length} edit command(s) this run). ${res.summary} Playback issues: ${res.playback.issues.length}. Export issues: ${res.exportCompatibility.issues.length}. ${
          unique.length > 0 ? unique.slice(0, 6).map((i) => `[${i.code}] ${i.message}`).join("; ") : "No issues found."
        }`,
        data: { ...res },
      };
    },
  };

  const inspectFrameTool: AgentToolDefinition<{
    time?: number;
    times?: number[];
    range?: { start: number; end: number; count?: number };
  }> = {
    name: "inspect_frame",
    description:
      "Renders and attaches composited preview frames (single `time`, `times[]`, or `range` contact sheet, max 6) plus active clip/overlay context for multimodal visual verification.",
    category: "check",
    jsonSchema: {
      type: "object",
      properties: {
        time: { type: "number" },
        times: { type: "array", items: { type: "number" } },
        range: {
          type: "object",
          properties: {
            start: { type: "number" },
            end: { type: "number" },
            count: { type: "number" },
          },
          required: ["start", "end"],
        },
      },
    },
    parseArgs: makeParser(
      z.object({
        time: z.number().min(0).optional(),
        times: z.array(z.number().min(0)).min(1).max(6).optional(),
        range: z
          .object({
            start: z.number().min(0),
            end: z.number().min(0),
            count: z.number().int().min(1).max(6).optional(),
          })
          .optional(),
      })
    ),
    execute: async (args, state) => {
      const timestamps: number[] = [];
      if (typeof args.time === "number") timestamps.push(args.time);
      if (args.times?.length) timestamps.push(...args.times);
      if (args.range) {
        const count = Math.min(6, Math.max(1, args.range.count ?? 4));
        const span = Math.max(0, args.range.end - args.range.start);
        for (let i = 0; i < count; i++) {
          const t = count === 1 ? args.range.start : args.range.start + (span * i) / (count - 1);
          timestamps.push(Number(t.toFixed(2)));
        }
      }
      if (timestamps.length === 0) timestamps.push(Math.max(0, state.currentTime));

      const uniqueTimes = Array.from(new Set(timestamps.map((t) => Number(t.toFixed(2))))).slice(0, 6);
      const images: AgentToolImage[] = [];
      const frameMetadata: Array<{ time: number; activeClips: Array<{ id: string; name: string; type: string; text?: string }> }> = [];

      for (const t of uniqueTimes) {
        const activeClips = state.clips
          .filter((c) => t >= c.start && t <= c.start + c.duration)
          .map((c) => ({
            id: c.id,
            name: c.name,
            type: c.type || "video",
            ...(c.textOverlay?.text ? { text: c.textOverlay.text } : {}),
          }));
        frameMetadata.push({ time: t, activeClips });

        if (state.captureFrame) {
          const cap = await state.captureFrame(t);
          if (cap.dataUrl?.startsWith("data:image/")) {
            void persistLookFrameToLoupe(t, cap.dataUrl);
            images.push({ dataUrl: cap.dataUrl, mimeType: "image/jpeg", label: `frame@${t.toFixed(2)}s` });
            continue;
          }
        }
        const clip = state.clips.find((c) => c.type !== "audio" && c.type !== "text" && c.type !== "caption" && t >= c.start && t <= c.start + c.duration);
        if (clip) {
          const sampled = await sampleRepresentativeFrames(clip, { count: 1 });
          const firstUrl = sampled[0]?.thumbnailUrl;
          if (typeof firstUrl === "string" && firstUrl.startsWith("data:image/")) {
            void persistLookFrameToLoupe(t, firstUrl);
            images.push({ dataUrl: firstUrl, mimeType: "image/jpeg", label: `frame@${t.toFixed(2)}s` });
          }
        }
      }

      return {
        ok: true,
        text: `Inspected ${uniqueTimes.length} frame(s) (${images.length} image(s) attached).`,
        images,
        data: { aspectRatio: state.aspectRatio, frames: frameMetadata },
      };
    },
  };

  const inspectBundleImageTool: AgentToolDefinition<{ relPath: string }> = {
    name: "inspect_bundle_image",
    description:
      "Loads an image or attachment from the .loupe/ bundle (e.g. cache/attachments/<file>, look/<file>, media/<file>) and attaches it visually for inspection.",
    category: "read",
    jsonSchema: {
      type: "object",
      properties: {
        relPath: {
          type: "string",
          description: "Relative path inside .loupe/ (e.g. 'cache/attachments/ref.jpg' or 'look/frame.png').",
        },
      },
      required: ["relPath"],
    },
    parseArgs: makeParser(z.object({ relPath: z.string().min(1) })),
    execute: async (args) => {
      try {
        const img = await readLoupeImageDataUrl(args.relPath);
        if (!img) {
          return {
            ok: false,
            text: `Image not found in .loupe/ at "${args.relPath}". Call inspect_bundle first to list available files.`,
          };
        }
        return {
          ok: true,
          text: `Loaded .loupe/${args.relPath} (${img.mimeType}) for visual inspection.`,
          images: [{ dataUrl: img.dataUrl, mimeType: img.mimeType, label: args.relPath }],
        };
      } catch (err: any) {
        return {
          ok: false,
          text: `inspect_bundle_image failed: ${err?.message || String(err)}`,
        };
      }
    },
  };

  const inspectBundleTool: AgentToolDefinition<{ includeDts?: boolean }> = {
    name: "inspect_bundle",
    description: "Returns the full `.loupe` project bundle contents (`timeline.tsx`, `project.json` summary, `AGENTS.md`, media/proxy inventory, and optional `timeline.d.ts`) so the AI has complete internal access to the project.",
    category: "read",
    jsonSchema: {
      type: "object",
      properties: { includeDts: { type: "boolean" } },
    },
    parseArgs: makeParser(z.object({ includeDts: z.boolean().optional() })),
    execute: async (args, state) => {
      const timelineTsx = serializeTimelineToTsx({
        aspectRatio: state.aspectRatio,
        revision: state.timelineVersion,
        tracks: state.tracks.map((t) => ({
          id: t.id,
          name: t.name,
          type: t.type,
          muted: t.muted,
          hidden: t.hidden,
        })),
        clips: state.clips,
      });
      const media = Array.from(
        new Set(state.clips.map((c) => c.filePath || c.url).filter((v): v is string => Boolean(v)))
      );
      const diskBundle = await readLoupeBundleFromDisk();
      return {
        ok: true,
        text: `Bundle snapshot (rev=${state.timelineVersion}, ${state.clips.length} clips, ${media.length} media refs${diskBundle ? `, disk=${diskBundle.bundlePath}` : ""}):\n\n${timelineTsx}`,
        data: {
          format: "loupe-project",
          revision: state.timelineVersion,
          aspectRatio: state.aspectRatio,
          directories: getBundleDirectories(),
          timelineTsx,
          agentsMd: generateAgentsMd(),
          ...(args.includeDts ? { timelineDts: generateTimelineDts() } : {}),
          media,
          clips: state.clips,
          ...(diskBundle ? { disk: diskBundle } : {}),
        },
      };
    },
  };

  const sourcePrintTool: AgentToolDefinition<Record<string, never>> = {
    name: "source_print",
    description: "Serializes the current timeline into declarative `timeline.tsx` JSX source.",
    category: "read",
    jsonSchema: { type: "object", properties: {} },
    parseArgs: makeParser(z.object({})),
    execute: async (_args, state) => {
      const tsx = serializeTimelineToTsx({
        aspectRatio: state.aspectRatio,
        revision: state.timelineVersion,
        tracks: state.tracks.map((t) => ({
          id: t.id,
          name: t.name,
          type: t.type,
          muted: t.muted,
          hidden: t.hidden,
        })),
        clips: state.clips,
      });
      return {
        ok: true,
        text: tsx,
        data: { tsx, revision: state.timelineVersion },
      };
    },
  };

  const sourceApplyTool: AgentToolDefinition<{ tsx: string }> = {
    name: "source_apply",
    description: "Parses declarative `timeline.tsx` JSX source and updates the timeline clips (including `<code>` and `<shader>` clips).",
    category: "edit",
    jsonSchema: {
      type: "object",
      properties: { tsx: { type: "string" } },
      required: ["tsx"],
    },
    parseArgs: makeParser(z.object({ tsx: z.string().min(1) })),
    execute: async (args, state) => {
      const parsed = parseTimelineTsx(args.tsx, state.clips);
      if (parsed.revision !== undefined && parsed.revision !== state.timelineVersion) {
        return {
          ok: false,
          text: `Revision mismatch: expected rev=${state.timelineVersion}, got rev=${parsed.revision}`,
        };
      }
      state.clips = parsed.clips;
      state.aspectRatio = parsed.aspectRatio;
      state.timelineVersion += 1;
      return {
        ok: true,
        text: `Applied timeline.tsx (${parsed.clips.length} clip(s), rev=${state.timelineVersion}).`,
        data: { clipCount: parsed.clips.length, revision: state.timelineVersion },
      };
    },
  };

  const inspectPreviewTool: AgentToolDefinition<{ times: number[] }> = {
    name: "inspect_preview",
    description: "Captures/samples preview frames at specific timeline timestamps (max 6) for visual inspection.",
    category: "check",
    jsonSchema: {
      type: "object",
      properties: { times: { type: "array", items: { type: "number" } } },
      required: ["times"],
    },
    parseArgs: makeParser(z.object({ times: z.array(z.number().min(0)).min(1).max(6) })),
    execute: async (args, state) => {
      const images: AgentToolImage[] = [];
      for (const t of args.times.slice(0, 6)) {
        if (state.captureFrame) {
          const cap = await state.captureFrame(t);
          if (cap.dataUrl?.startsWith("data:image/")) {
            void persistLookFrameToLoupe(t, cap.dataUrl);
            images.push({ dataUrl: cap.dataUrl, mimeType: "image/jpeg", label: `preview@${t.toFixed(1)}s` });
            continue;
          }
        }
        const clip = state.clips.find((c) => c.type !== "audio" && c.type !== "text" && t >= c.start && t <= c.start + c.duration);
        if (clip) {
          const sampled = await sampleRepresentativeFrames(clip, { count: 1 });
          const firstUrl = sampled[0]?.thumbnailUrl;
          if (typeof firstUrl === "string" && firstUrl.startsWith("data:image/")) {
            void persistLookFrameToLoupe(t, firstUrl);
            images.push({ dataUrl: firstUrl, mimeType: "image/jpeg", label: `preview@${t.toFixed(1)}s` });
          }
        }
      }
      return {
        ok: true,
        text: `Inspected ${args.times.length} preview timestamp(s) (${images.length} image(s) attached).`,
        images,
      };
    },
  };

  // --- CONTROL TOOLS ---
  const planTool: AgentToolDefinition<{ steps: Array<{ id?: string; title: string }> }> = {
    name: "plan",
    description: "Records an ordered 3-8 step editing plan before making non-trivial edits.",
    category: "control",
    jsonSchema: {
      type: "object",
      properties: {
        steps: {
          type: "array",
          items: {
            type: "object",
            properties: { id: { type: "string" }, title: { type: "string" } },
            required: ["title"],
          },
        },
      },
      required: ["steps"],
    },
    parseArgs: makeParser(
      z.object({
        steps: z.array(z.object({ id: z.string().optional(), title: z.string().min(1) })).min(1).max(10),
      })
    ),
    execute: async (args, state) => {
      state.planSteps = args.steps.map((s, idx) => ({
        id: s.id || `step_${idx + 1}`,
        title: s.title,
        status: idx === 0 ? "in_progress" : "pending",
      }));
      return {
        ok: true,
        text: `Plan recorded (${state.planSteps.length} steps): ${state.planSteps.map((s) => `${s.id}: ${s.title}`).join(" | ")}`,
      };
    },
  };

  const updatePlanTool: AgentToolDefinition<{ stepId: string; status: "pending" | "in_progress" | "done" | "failed" }> = {
    name: "update_plan",
    description: "Updates the status of a recorded plan step.",
    category: "control",
    jsonSchema: {
      type: "object",
      properties: {
        stepId: { type: "string" },
        status: { type: "string", enum: ["pending", "in_progress", "done", "failed"] },
      },
      required: ["stepId", "status"],
    },
    parseArgs: makeParser(
      z.object({
        stepId: z.string().min(1),
        status: z.enum(["pending", "in_progress", "done", "failed"]),
      })
    ),
    execute: async (args, state) => {
      const target = state.planSteps.find((s) => s.id === args.stepId);
      if (!target) {
        return {
          ok: false,
          text: `Plan step "${args.stepId}" not found. Valid IDs: ${state.planSteps.map((s) => s.id).join(", ") || "none"}.`,
        };
      }
      target.status = args.status;
      return { ok: true, text: `Updated ${target.id} -> ${args.status}.` };
    },
  };

  const askUserTool: AgentToolDefinition<{ question: string; options?: string[] }> = {
    name: "ask_user",
    description: "Asks the user a clarifying question with 2-4 concrete options when ambiguity would change the edit.",
    category: "control",
    jsonSchema: {
      type: "object",
      properties: {
        question: { type: "string" },
        options: { type: "array", items: { type: "string" } },
      },
      required: ["question"],
    },
    parseArgs: makeParser(
      z.object({
        question: z.string().min(1),
        options: z.array(z.string()).max(4).optional(),
      })
    ),
    execute: async (args, state) => {
      state.pendingQuestion = {
        question: args.question,
        options: args.options?.map((o, idx) => ({ id: `opt_${idx + 1}`, label: o, value: o })),
      };
      return { ok: true, text: `Asked user: ${args.question}` };
    },
  };

  const spawnAgentTool: AgentToolDefinition<{ role: string; task: string; context?: string }> = {
    name: "spawn_agent",
    description: "Delegates a focused sub-task to a specialist subagent (perception, planner, specialist:<skill>, critic, fixer).",
    category: "control",
    jsonSchema: {
      type: "object",
      properties: {
        role: { type: "string" },
        task: { type: "string" },
        context: { type: "string" },
      },
      required: ["role", "task"],
    },
    parseArgs: makeParser(
      z.object({
        role: z.string().min(1),
        task: z.string().min(1),
        context: z.string().optional(),
      })
    ),
    execute: async (args, state) => {
      if (state.depth >= 1) {
        return { ok: false, text: "Subagents cannot spawn nested subagents (max depth 1)." };
      }
      if (state.subagentsSpawned >= 6) {
        return { ok: false, text: "Subagent limit reached (max 6 per request)." };
      }
      if (!state.spawnSubagent) {
        return { ok: false, text: "Subagent runner is not wired in this context." };
      }
      state.subagentsSpawned += 1;
      const res = await state.spawnSubagent(args);
      return { ok: res.ok, text: res.report };
    },
  };

  const listSkillPacksTool: AgentToolDefinition<{ skillId?: string }> = {
    name: "list_skill_packs",
    description:
      "Lists available Skill Packs (palettes, rules, beat structures, and scene templates) and syncs them into the active agent skill registry.",
    category: "read",
    jsonSchema: {
      type: "object",
      properties: { skillId: { type: "string" } },
    },
    parseArgs: makeParser(z.object({ skillId: z.string().optional() })),
    execute: async (args, state) => {
      skillPackRegistry.syncToAgentSkillRegistry(state.skillRegistry as any);
      const packs = args.skillId
        ? skillPackRegistry.listPacks().filter((p) => p.id === args.skillId)
        : skillPackRegistry.listPacks();
      const summary = packs.map((p) => ({
        id: p.id,
        name: p.name,
        version: p.version,
        beatStructure: p.beatStructure ?? [],
        palettes: p.palettes.map((pal) => pal.id),
        templates: p.templates.map((t) => ({
          id: t.id,
          name: t.name,
          renderer: t.config.renderer,
          mode: t.config.mode,
        })),
      }));
      return {
        ok: true,
        text: `Skill Packs (${summary.length}): ${JSON.stringify(summary)}`,
        data: { packs: summary },
      };
    },
  };

  const addSceneNodeTool: AgentToolDefinition<{
    templateId?: string;
    name?: string;
    trackId?: string;
    start?: number;
    duration?: number;
    mode?: SceneLayoutMode;
    renderer?: "svg-canvas" | "canvas-2d" | "three-3d" | "glsl";
    props?: Record<string, unknown>;
    theme?: Record<string, string>;
    codeOverride?: string;
  }> = {
    name: "add_scene_node",
    description:
      "Adds a universal Scene node (2D canvas, SVG, 3D, or GLSL) instantiated from a Skill Pack template or custom props onto the timeline.",
    category: "edit",
    jsonSchema: {
      type: "object",
      properties: {
        templateId: { type: "string" },
        name: { type: "string" },
        trackId: { type: "string" },
        start: { type: "number" },
        duration: { type: "number" },
        mode: { type: "string", enum: ["overlay", "slide", "panel", "background"] },
        renderer: { type: "string", enum: ["svg-canvas", "canvas-2d", "three-3d", "glsl"] },
        props: { type: "object" },
        theme: { type: "object" },
        codeOverride: { type: "string" },
      },
    },
    parseArgs: makeParser(
      z.object({
        templateId: z.string().optional(),
        name: z.string().optional(),
        trackId: z.string().optional(),
        start: z.number().optional(),
        duration: z.number().optional(),
        mode: z.enum(["overlay", "slide", "panel", "background"]).optional(),
        renderer: z.enum(["svg-canvas", "canvas-2d", "three-3d", "glsl"]).optional(),
        props: z.record(z.string(), z.unknown()).optional(),
        theme: z.record(z.string(), z.string()).optional(),
        codeOverride: z.string().optional(),
      })
    ),
    execute: async (args, state) => {
      const baseConfig = args.templateId
        ? skillPackRegistry.instantiateSceneConfig(args.templateId, {
            ...(args.mode ? { mode: args.mode } : {}),
            ...(args.renderer ? { renderer: args.renderer } : {}),
            ...(args.props ? { props: args.props } : {}),
            ...(args.theme ? { theme: args.theme as any } : {}),
            ...(args.codeOverride ? { codeOverride: args.codeOverride } : {}),
          })
        : migrateSceneConfig({
            renderer: args.renderer ?? "canvas-2d",
            mode: args.mode ?? "overlay",
            props: args.props ?? {},
            theme: args.theme ?? {},
            ...(args.codeOverride ? { codeOverride: args.codeOverride } : {}),
          });

      if (!baseConfig) {
        return { ok: false, text: `Unknown scene template "${args.templateId}". Call list_skill_packs first.` };
      }

      const start = args.start ?? state.currentTime ?? 0;
      const idStem = `scene_${baseConfig.templateRef.templateId}_${Math.round(start * 1000)}`;
      let sceneId = idStem;
      for (let n = 2; state.clips.some((c) => c.id === sceneId); n++) sceneId = `${idStem}_${n}`;

      const newClip: TimelineClip = {
        id: sceneId,
        name: args.name ?? baseConfig.templateRef.templateId,
        type: "scene",
        trackId: args.trackId ?? "scene",
        start,
        duration: args.duration ?? 4.0,
        color: "bg-pink-950/80 border-pink-400/50",
        sceneConfig: baseConfig,
      };
      const res = runBatchWithDiff(
        [{ type: "ADD_CLIP", clip: newClip }],
        `Add scene node ${newClip.name}`,
        false,
        state
      );
      return {
        ok: res.ok,
        text: res.ok
          ? `Added scene node "${newClip.name}" (${sceneId}) at ${start}s on ${newClip.trackId}.`
          : `Failed to add scene node: ${res.text}`,
        data: { clipId: sceneId },
      };
    },
  };

  const updateSceneNodeTool: AgentToolDefinition<{
    clipId: string;
    mode?: SceneLayoutMode;
    props?: Record<string, unknown>;
    theme?: Record<string, string>;
    codeOverride?: string;
  }> = {
    name: "update_scene_node",
    description: "Patches props, theme, mode, or codeOverride on an existing Scene clip.",
    category: "edit",
    jsonSchema: {
      type: "object",
      properties: {
        clipId: { type: "string" },
        mode: { type: "string", enum: ["overlay", "slide", "panel", "background"] },
        props: { type: "object" },
        theme: { type: "object" },
        codeOverride: { type: "string" },
      },
      required: ["clipId"],
    },
    parseArgs: makeParser(
      z.object({
        clipId: z.string().min(1),
        mode: z.enum(["overlay", "slide", "panel", "background"]).optional(),
        props: z.record(z.string(), z.unknown()).optional(),
        theme: z.record(z.string(), z.string()).optional(),
        codeOverride: z.string().optional(),
      })
    ),
    execute: async (args, state) => {
      const target = state.clips.find((c) => c.id === args.clipId && c.type === "scene");
      if (!target || !target.sceneConfig) {
        return { ok: false, text: `Scene clip "${args.clipId}" not found.` };
      }
      const nextConfig: SceneNodeConfig = {
        ...target.sceneConfig,
        ...(args.mode ? { mode: args.mode } : {}),
        ...(args.codeOverride !== undefined ? { codeOverride: args.codeOverride } : {}),
        theme: { ...target.sceneConfig.theme, ...(args.theme ?? {}) },
        props: { ...target.sceneConfig.props, ...(args.props ?? {}) },
      };
      const res = runBatchWithDiff(
        [{ type: "UPDATE_CLIP", clipId: target.id, patch: { sceneConfig: nextConfig } }],
        `Update scene node ${target.id}`,
        false,
        state
      );
      return {
        ok: res.ok,
        text: res.ok ? `Updated scene node "${target.id}".` : `Failed: ${res.text}`,
      };
    },
  };

  const upgradeSceneNodeTool: AgentToolDefinition<{ clipId: string }> = {
    name: "upgrade_scene_node",
    description:
      "Upgrades a Scene node's schemaVersion and template defaults non-destructively while preserving instance props and codeOverride.",
    category: "edit",
    jsonSchema: {
      type: "object",
      properties: { clipId: { type: "string" } },
      required: ["clipId"],
    },
    parseArgs: makeParser(z.object({ clipId: z.string().min(1) })),
    execute: async (args, state) => {
      const target = state.clips.find((c) => c.id === args.clipId && c.type === "scene");
      if (!target || !target.sceneConfig) {
        return { ok: false, text: `Scene clip "${args.clipId}" not found.` };
      }
      const migrated = migrateSceneConfig(target.sceneConfig);
      const latestTpl = skillPackRegistry.getTemplate(migrated.templateRef.templateId);
      const upgraded: SceneNodeConfig = latestTpl
        ? migrateSceneConfig({
            ...latestTpl.config,
            ...migrated,
            templateRef: {
              ...migrated.templateRef,
              templateVersion: latestTpl.version,
            },
            props: { ...latestTpl.config.props, ...migrated.props },
            theme: { ...latestTpl.config.theme, ...migrated.theme },
            paramsSchema: latestTpl.config.paramsSchema,
          })
        : migrated;

      const res = runBatchWithDiff(
        [{ type: "UPDATE_CLIP", clipId: target.id, patch: { sceneConfig: upgraded } }],
        `Upgrade scene node ${target.id}`,
        false,
        state
      );
      return {
        ok: res.ok,
        text: res.ok
          ? `Upgraded scene "${target.id}" to schema v${upgraded.schemaVersion} (template v${upgraded.templateRef.templateVersion}).`
          : `Failed: ${res.text}`,
      };
    },
  };

  const saveSceneTemplateTool: AgentToolDefinition<{
    clipId: string;
    templateId?: string;
    name?: string;
    category?: string;
  }> = {
    name: "save_scene_template",
    description: "Saves an existing Scene clip into the reusable Scene Template library.",
    category: "edit",
    jsonSchema: {
      type: "object",
      properties: {
        clipId: { type: "string" },
        templateId: { type: "string" },
        name: { type: "string" },
        category: { type: "string" },
      },
      required: ["clipId"],
    },
    parseArgs: makeParser(
      z.object({
        clipId: z.string().min(1),
        templateId: z.string().optional(),
        name: z.string().optional(),
        category: z.string().optional(),
      })
    ),
    execute: async (args, state) => {
      const target = state.clips.find((c) => c.id === args.clipId && c.type === "scene");
      if (!target || !target.sceneConfig) {
        return { ok: false, text: `Scene clip "${args.clipId}" not found.` };
      }
      const id = args.templateId ?? `ai-tpl-${target.id}-${Date.now().toString(36)}`;
      const saved = skillPackRegistry.saveUserTemplate({
        id,
        skillId: target.sceneConfig.templateRef.skillId || "custom",
        version: target.sceneConfig.templateRef.templateVersion || 1,
        name: args.name ?? `${target.name} Template`,
        category: args.category ?? "custom",
        description: `Saved from scene clip "${target.name}"`,
        tags: ["ai", target.sceneConfig.renderer, target.sceneConfig.mode],
        config: target.sceneConfig,
        source: "ai",
      });
      return {
        ok: true,
        text: `Saved scene template "${saved.name}" (${saved.id}) to library.`,
        data: { templateId: saved.id },
      };
    },
  };

  const importVideoUrlTool: AgentToolDefinition<{
    url: string;
    outputDir?: string;
    filename?: string;
    cookiesFromBrowser?: string;
  }> = {
    name: "import_video_url",
    description:
      "Downloads a video or Instagram/YouTube/TikTok Reel URL to a local MP4 (auto-installing yt-dlp into ~/.loupe/bin on first run) so REA can analyze and recreate it.",
    category: "media",
    jsonSchema: {
      type: "object",
      properties: {
        url: { type: "string" },
        outputDir: { type: "string" },
        filename: { type: "string" },
        cookiesFromBrowser: { type: "string" },
      },
      required: ["url"],
    },
    parseArgs: makeParser(
      z.object({
        url: z.string().min(1),
        outputDir: z.string().optional(),
        filename: z.string().optional(),
        cookiesFromBrowser: z.string().optional(),
      })
    ),
    execute: async (args) => {
      if (typeof window !== "undefined" && (window as any).__TAURI_INTERNALS__) {
        try {
          const { invoke } = await import("@tauri-apps/api/core");
          const activeLoc = getActiveProject()?.location;
          const resolvedOutDir =
            args.outputDir ?? (activeLoc ? `${activeLoc.replace(/\/+$/, "")}/media` : null);
          const res = await invoke<{ ok: boolean; filePath?: string; url?: string }>(
            "import_video_url",
            {
              url: args.url,
              outputDir: resolvedOutDir,
              filename: args.filename ?? null,
              cookiesFromBrowser: args.cookiesFromBrowser ?? null,
            }
          );
          return {
            ok: Boolean(res?.ok),
            text: `Downloaded URL to ${res?.filePath ?? "local mp4"}.`,
            data: res,
          };
        } catch (err: any) {
          return {
            ok: false,
            text: `import_video_url failed: ${err?.message || String(err)}`,
          };
        }
      }
      return {
        ok: false,
        text: "import_video_url requires the Tauri desktop app or the Loupe MCP server.",
      };
    },
  };

  const stockAssetCache = new Map<string, StockMediaAsset>();

  const searchStockMediaTool: AgentToolDefinition<{
    query: string;
    categories?: StockMediaCategory[];
    limit?: number;
  }> = {
    name: "search_stock_media",
    description:
      "Searches configured stock media providers (Pexels, Pixabay, Coverr, Unsplash, custom providers) for B-roll video, images, music, or SFX.",
    category: "media",
    jsonSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
        categories: {
          type: "array",
          items: {
            type: "string",
            enum: ["video", "images", "music", "sound_effects", "textures", "3d_models"],
          },
        },
        limit: { type: "number" },
      },
      required: ["query"],
    },
    parseArgs: makeParser(
      z.object({
        query: z.string().min(1),
        categories: z
          .array(z.enum(["video", "images", "music", "sound_effects", "textures", "3d_models"]))
          .optional(),
        limit: z.number().min(1).max(20).optional(),
      })
    ),
    execute: async (args) => {
      try {
        const categories: StockMediaCategory[] = args.categories?.length
          ? args.categories
          : ["video", "images"];
        const limit = args.limit ?? 6;
        const { assets, fromCache } = await searchStockMedia({
          query: args.query,
          categories,
          limit,
        });
        const top = assets.slice(0, limit);
        for (const a of top) stockAssetCache.set(a.id, a);
        if (top.length === 0) {
          return {
            ok: true,
            text: `No stock media found for "${args.query}" across ${categories.join(", ")}. You can also use import_video_url or add_scene_node (svg-canvas) to create custom visual B-roll.`,
            data: { assets: [], fromCache },
          };
        }
        const summary = top
          .map(
            (a) =>
              `- id=${a.id} | ${a.category} | "${a.title}" (${a.source}${a.duration ? `, ${a.duration.toFixed(1)}s` : ""}${a.resolution ? `, ${a.resolution}` : ""}) | url=${a.downloadUrl || a.previewUrl || ""}`
          )
          .join("\n");
        return {
          ok: true,
          text: `Found ${top.length} stock asset(s) for "${args.query}"${fromCache ? " (cached)" : ""}:\n${summary}`,
          data: { assets: top, fromCache },
        };
      } catch (err: any) {
        return {
          ok: false,
          text: `search_stock_media failed: ${err?.message || String(err)}`,
        };
      }
    },
  };

  const placeBrollTool: AgentToolDefinition<{
    assetId?: string;
    url?: string;
    name?: string;
    type?: "video" | "image" | "audio";
    trackId?: string;
    start?: number;
    duration?: number;
    muted?: boolean;
    motionPreset?: string;
    autoCutout?: boolean;
    x?: number;
    y?: number;
    scale?: number;
    rotation?: number;
  }> = {
    name: "place_broll",
    description:
      "Places a stock asset (by assetId from search_stock_media), downloaded URL, or local media path onto the timeline (defaults to v2 overlay track, muted for video B-roll, 1.5s-3.5s). Use sparingly only when a visual cutaway is genuinely needed; prefer discrete cuts, parametric motion transitions, and effects on primary footage so the timeline stays editable.",
    category: "edit",
    jsonSchema: {
      type: "object",
      properties: {
        assetId: { type: "string" },
        url: { type: "string" },
        name: { type: "string" },
        type: { type: "string", enum: ["video", "image", "audio"] },
        trackId: { type: "string" },
        start: { type: "number" },
        duration: { type: "number" },
        muted: { type: "boolean" },
        motionPreset: { type: "string" },
        autoCutout: { type: "boolean" },
        x: { type: "number" },
        y: { type: "number" },
        scale: { type: "number" },
        rotation: { type: "number" },
      },
    },
    parseArgs: makeParser(
      z.object({
        assetId: z.string().optional(),
        url: z.string().optional(),
        name: z.string().optional(),
        type: z.enum(["video", "image", "audio"]).optional(),
        trackId: z.string().optional(),
        start: z.number().min(0).optional(),
        duration: z.number().min(0.4).max(30).optional(),
        muted: z.boolean().optional(),
        motionPreset: z.string().optional(),
        autoCutout: z.boolean().optional(),
        x: z.number().optional(),
        y: z.number().optional(),
        scale: z.number().min(0.05).max(10).optional(),
        rotation: z.number().min(-360).max(360).optional(),
      })
    ),
    execute: async (args, state) => {
      const cachedAsset = args.assetId ? stockAssetCache.get(args.assetId) : undefined;
      let resolvedUrl = args.url || cachedAsset?.downloadUrl || cachedAsset?.previewUrl || "";
      const inferredType: "video" | "image" | "audio" =
        args.type ??
        (cachedAsset?.category === "images" || cachedAsset?.category === "textures"
          ? "image"
          : cachedAsset?.category === "music" || cachedAsset?.category === "sound_effects"
            ? "audio"
            : /\.(png|jpe?g|webp|gif)(\?|$)/i.test(resolvedUrl)
              ? "image"
              : /\.(mp3|wav|m4a|aac|ogg)(\?|$)/i.test(resolvedUrl)
                ? "audio"
                : "video");

      let persistedFilePath: string | undefined;
      if (cachedAsset && cachedAsset.downloadUrl && typeof URL !== "undefined") {
        try {
          const file = await downloadStockAssetFile(cachedAsset);
          resolvedUrl = URL.createObjectURL(file);
          persistedFilePath =
            (await persistMediaToLoupeBundle(
              `broll_${Date.now()}`,
              file.name,
              { blob: file }
            )) || undefined;
        } catch {
          // Fall back to direct URL if blob download fails
        }
      }

      if (!resolvedUrl) {
        return {
          ok: false,
          text: "place_broll requires either a valid assetId from search_stock_media or a media url/path.",
        };
      }

      const start = args.start ?? state.currentTime ?? 0;
      const duration = args.duration ?? Math.min(3.0, cachedAsset?.duration ?? 2.5);
      const trackId =
        args.trackId ?? (inferredType === "audio" ? "a2" : "v2");
      const name = args.name || cachedAsset?.title || "B-Roll";
      const idStem = `broll_${Math.round(start * 1000)}`;
      let clipId = idStem;
      for (let n = 2; state.clips.some((c) => c.id === clipId); n++) clipId = `${idStem}_${n}`;

      const newClip: TimelineClip = {
        id: clipId,
        name,
        type: inferredType,
        trackId,
        start,
        duration,
        color:
          inferredType === "audio"
            ? "bg-emerald-950/70 border-emerald-400/50"
            : "bg-sky-950/70 border-sky-400/50",
        url: resolvedUrl,
        ...(persistedFilePath ? { filePath: persistedFilePath } : {}),
        thumbnailUrl: cachedAsset?.thumbnailUrl,
        muted: args.muted ?? inferredType === "video",
        volume: inferredType === "audio" ? 0.35 : 1,
        ...(args.x !== undefined ? { x: args.x } : {}),
        ...(args.y !== undefined ? { y: args.y } : {}),
        ...(args.scale !== undefined ? { scale: args.scale } : {}),
        ...(args.rotation !== undefined ? { rotation: args.rotation } : {}),
      };

      const commands: EngineCommand[] = [{ type: "ADD_CLIP", clip: newClip }];
      if (args.autoCutout && inferredType !== "audio") {
        commands.push({
          type: "SET_CLIP_MATTE",
          clipId,
          matte: {
            kind: "auto_subject",
            mode: "isolate_subject",
            inverted: false,
            softness: 0.12,
          },
        });
      }
      if (args.motionPreset && inferredType !== "audio") {
        commands.push({
          type: "APPLY_CAMERA_MOTION",
          clipId,
          presetId: args.motionPreset,
        });
      }

      const res = runBatchWithDiff(
        commands,
        `Place B-roll "${name}" at ${start.toFixed(2)}s on ${trackId}`,
        false,
        state
      );
      return {
        ok: res.ok,
        text: res.ok
          ? `Placed ${inferredType} B-roll "${name}" (${clipId}) at ${start.toFixed(2)}s–${(start + duration).toFixed(2)}s on ${trackId}.`
          : `Failed to place B-roll: ${res.text}`,
        data: { clipId, trackId, start, duration },
      };
    },
  };

  const replaceClipMediaTool: AgentToolDefinition<{
    clipId?: string;
    oldUrlOrPath?: string;
    newUrl?: string;
    newFilePath?: string;
    newName?: string;
    newDuration?: number;
    newWidth?: number;
    newHeight?: number;
    newFps?: number;
  }> = {
    name: "replace_clip_media",
    description:
      "Replaces the source media (url/filePath/name) on one clip or all clips sharing the same reference media while preserving clip IDs, start/duration, speed, transform, colorGrade, motionTransition, effectConfig, and scene overlays. Warns if replacement media has incompatible duration, aspect ratio, or frame rate.",
    category: "edit",
    jsonSchema: {
      type: "object",
      properties: {
        clipId: { type: "string" },
        oldUrlOrPath: { type: "string" },
        newUrl: { type: "string" },
        newFilePath: { type: "string" },
        newName: { type: "string" },
        newDuration: { type: "number" },
        newWidth: { type: "number" },
        newHeight: { type: "number" },
        newFps: { type: "number" },
      },
    },
    parseArgs: makeParser(
      z.object({
        clipId: z.string().optional(),
        oldUrlOrPath: z.string().optional(),
        newUrl: z.string().optional(),
        newFilePath: z.string().optional(),
        newName: z.string().optional(),
        newDuration: z.number().positive().optional(),
        newWidth: z.number().positive().optional(),
        newHeight: z.number().positive().optional(),
        newFps: z.number().positive().optional(),
      })
    ),
    execute: async (args, state) => {
      const nextUrl = args.newUrl?.trim();
      const nextPath = args.newFilePath?.trim();
      if (!nextUrl && !nextPath) {
        return { ok: false, text: "Provide newUrl or newFilePath for the replacement media." };
      }
      if (nextPath && (nextPath.includes("..") || nextPath.includes("\0"))) {
        return {
          ok: false,
          text: `Invalid replacement path "${nextPath}": path traversal ("..") is rejected.`,
        };
      }
      const targets = state.clips.filter((c) => {
        if (args.clipId) return c.id === args.clipId;
        if (args.oldUrlOrPath) {
          return c.url === args.oldUrlOrPath || c.filePath === args.oldUrlOrPath;
        }
        return c.type === "video" || c.type === "image";
      });
      if (targets.length === 0) {
        return { ok: false, text: "No matching clips found to replace media on." };
      }

      const warnings: string[] = [];
      if (typeof args.newWidth === "number" && typeof args.newHeight === "number") {
        const [aw, ah] = (state.aspectRatio || "16:9").split(":").map(Number);
        const projectRatio = aw > 0 && ah > 0 ? aw / ah : 16 / 9;
        const mediaRatio = args.newWidth / args.newHeight;
        if (Math.abs(projectRatio - mediaRatio) > 0.2) {
          warnings.push(
            `Replacement dimensions ${args.newWidth}x${args.newHeight} differ from project aspect ${state.aspectRatio}; consider adjusting transform/reframe.`
          );
        }
      }
      if (typeof args.newFps === "number" && args.newFps !== 30 && args.newFps !== 60) {
        warnings.push(`Replacement frame rate is ${args.newFps}fps.`);
      }

      const cmds: EngineCommand[] = targets.map((c) => {
        if (typeof args.newDuration === "number" && args.newDuration < c.duration) {
          warnings.push(
            `Clip "${c.name}" (${c.id}) needs ${c.duration.toFixed(2)}s but replacement media is ${args.newDuration.toFixed(2)}s.`
          );
        }
        return {
          type: "REPLACE_CLIP_MEDIA",
          clipId: c.id,
          url: nextUrl ?? nextPath,
          ...(nextPath ? { filePath: nextPath } : {}),
          ...(args.newName ? { name: args.newName } : {}),
        };
      });

      const res = runBatchWithDiff(
        cmds,
        `Replace source media on ${targets.length} clip(s)`,
        false,
        state
      );
      if (!res.ok) {
        return { ok: false, text: `Failed to replace media: ${res.text}` };
      }
      const warnText = warnings.length > 0 ? ` Warnings: ${warnings.join(" ")}` : "";
      return {
        ok: true,
        text: `Replaced source media on ${targets.length} clip(s) while preserving timeline structure, effects, grades, and overlays.${warnText}`,
        data: { updatedClipIds: targets.map((t) => t.id), warnings },
      };
    },
  };

  const finishTool: AgentToolDefinition<{ summary: string }> = {
    name: "finish",
    description: "Completes the editing session and returns the final honest summary to the user.",
    category: "control",
    jsonSchema: {
      type: "object",
      properties: { summary: { type: "string" } },
      required: ["summary"],
    },
    parseArgs: makeParser(z.object({ summary: z.string().min(1) })),
    execute: async (args, state) => {
      state.finishedSummary = args.summary;
      return { ok: true, text: args.summary };
    },
  };

  const base: AgentToolDefinition<any>[] = [
    getProjectSummaryTool,
    getTimelineTool,
    getClipTool,
    listMediaTool,
    getFramesTool,
    getStoryboardTool,
    transcribeTool,
    getAudioStatsTool,
    getBeatsTool,
    detectScenesTool,
    findDeadAirTool,
    findFillerAndFlubsTool,
    splitTool,
    trimTool,
    deleteRangeTool,
    moveTool,
    addTextTool,
    updateTextTool,
    addCaptionsTool,
    setColorGradeTool,
    setClipTransformTool,
    setClipAudioTool,
    setMotionPresetTool,
    setClipMatteTool,
    reframeTool,
    setSpeedTool,
    loadSkillTool,
    createCustomMotionTool,
    createCustomSkillTool,
    createCustomTextEffectTool,
    createCustomTextMotionTool,
    createCustomVideoEffectTool,
    addEffectClipTool,
    updateEffectClipTool,
    listSkillPacksTool,
    addSceneNodeTool,
    updateSceneNodeTool,
    upgradeSceneNodeTool,
    saveSceneTemplateTool,
    importVideoUrlTool,
    searchStockMediaTool,
    placeBrollTool,
    replaceClipMediaTool,
    createCustomCaptionPresetTool,
    setCaptionStyleTool,
    listResourcesTool,
    searchResourcesTool,
    validateTool,
    verifyTimelineTool,
    inspectBundleTool,
    inspectBundleImageTool,
    sourcePrintTool,
    sourceApplyTool,
    qcReportTool,
    renderPreviewTool,
    inspectPreviewTool,
    inspectFrameTool,
  ];

  if (includeControl) {
    base.push(planTool, updatePlanTool, askUserTool, spawnAgentTool, finishTool);
  }

  return base;
}
