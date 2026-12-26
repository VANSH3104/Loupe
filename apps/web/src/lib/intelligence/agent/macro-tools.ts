import { z } from "zod";
import type { AspectRatio, EngineCommand } from "@/types/editor";
import { CAMERA_MOTION_PRESETS } from "@/lib/stage-presets";
import { analyzeAudioForClip, analyzeBeatsFromWaveform } from "../media/audio-analyzer";
import { detectScenesFromClip } from "../media/scene-detector";
import { validateCommands } from "../command-validator";
import { executeValidatedBatch } from "../timeline-transaction";
import { planAutoEdit } from "../auto-director";
import { extractBrowserWaveformPeaks } from "../resource-planner";
import type { AgentContextState, AgentToolDefinition, AgentToolResult } from "./types";
import { computeTimelineDiff, isClipOrTrackLocked, resolveClipId } from "./context-manager";
import { createAgentToolRegistry } from "./tools";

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

function executeMacroTransaction(
  commands: EngineCommand[],
  summary: string,
  verifyHint: string,
  state: AgentContextState
): AgentToolResult {
  if (commands.length === 0) {
    return { ok: true, text: `${summary} (no timeline mutations needed).` };
  }
  const dry = validateCommands(
    commands,
    state.clips,
    state.currentTime,
    state.selectedClipId,
    state.registry
  );
  if (!dry.valid) {
    return {
      ok: false,
      text: `Macro dry-run failed: ${dry.issues.map((i) => i.message).join("; ")}`,
    };
  }
  const before = state.clips.map((c) => ({ ...c }));
  const timelineCmds = commands.filter(
    (c) => c.type !== "APPLY_STAGE_GRID" && c.type !== "ADD_TEXT" && c.type !== "APPLY_CAMERA_MOTION"
  );
  if (timelineCmds.length > 0) {
    const batch = executeValidatedBatch(
      {
        batchId: `macro_${Date.now()}`,
        timelineVersion: state.timelineVersion,
        commands: timelineCmds,
        explanation: summary,
        reversibility: "reversible_timeline",
      },
      state.clips,
      state.currentTime,
      state.selectedClipId,
      state.timelineVersion,
      state.registry
    );
    if (!batch.committed) {
      return { ok: false, text: `Macro transaction failed: ${batch.error || "unknown error"}` };
    }
    state.clips = batch.updatedClips;
    state.timelineVersion = batch.newVersion;
  }
  state.appliedCommands.push(...commands);
  const diff = computeTimelineDiff(before, state.clips, state);
  return {
    ok: true,
    mutated: true,
    commandsApplied: commands,
    text: `${summary}\n${diff}\nVerify: ${verifyHint}`,
  };
}

export function createMacroTools(): AgentToolDefinition<any>[] {
  const baseTools = new Map(createAgentToolRegistry({ includeControlTools: false }).map((t) => [t.name, t]));

  const removeDeadAirAndFillers: AgentToolDefinition<{
    clipId?: string;
    aggressiveness?: "gentle" | "balanced" | "tight";
  }> = {
    name: "remove_dead_air_and_fillers",
    description: "Detects silent gaps on a clip and ripple-deletes dead air in a single validated transaction.",
    category: "macro",
    jsonSchema: {
      type: "object",
      properties: {
        clipId: { type: "string" },
        aggressiveness: { type: "string", enum: ["gentle", "balanced", "tight"] },
      },
    },
    parseArgs: makeParser(
      z.object({
        clipId: z.string().optional(),
        aggressiveness: z.enum(["gentle", "balanced", "tight"]).optional(),
      })
    ),
    execute: async (args, state) => {
      const resolved = resolveClipId(args.clipId, state);
      if ("error" in resolved) return { ok: false, text: resolved.error };
      const { clip, shortId } = resolved;
      if (isClipOrTrackLocked(clip, state)) {
        return { ok: false, text: `Clip ${shortId} or its track is locked.` };
      }
      if ((!clip.waveform || clip.waveform.length === 0) && clip.url) {
        const peaks = await extractBrowserWaveformPeaks(clip.url);
        if (peaks) clip.waveform = peaks;
      }
      const analysis = analyzeAudioForClip(clip, state.registry);
      const minGap = args.aggressiveness === "tight" ? 0.35 : args.aggressiveness === "gentle" ? 0.9 : 0.55;
      const silences = analysis.silenceRanges
        .filter((r) => r.end - r.start >= minGap)
        .sort((a, b) => b.start - a.start);
      if (silences.length === 0) {
        return { ok: true, text: `No dead air >=${minGap}s found on ${shortId}.` };
      }
      const cmds: EngineCommand[] = silences.map((s) => ({
        type: "RIPPLE_DELETE",
        ranges: [{ start: Number((s.start + 0.08).toFixed(2)), end: Number((s.end - 0.05).toFixed(2)) }],
      }));
      return executeMacroTransaction(
        cmds,
        `Removed ${cmds.length} silent gap(s) from ${shortId} (${args.aggressiveness ?? "balanced"}).`,
        "Call qc_report and inspect_preview at cut boundaries.",
        state
      );
    },
  };

  const autoCaptions: AgentToolDefinition<{
    clipId?: string;
    style?: "clean" | "bold-pop" | "karaoke" | "boxed" | "lower-third";
  }> = {
    name: "auto_captions",
    description: "Transcribes speech and adds styled captions to the timeline in one step.",
    category: "macro",
    jsonSchema: {
      type: "object",
      properties: {
        clipId: { type: "string" },
        style: { type: "string", enum: ["clean", "bold-pop", "karaoke", "boxed", "lower-third"] },
      },
    },
    parseArgs: makeParser(
      z.object({
        clipId: z.string().optional(),
        style: z.enum(["clean", "bold-pop", "karaoke", "boxed", "lower-third"]).optional(),
      })
    ),
    execute: async (args, state) => {
      const resolved = resolveClipId(args.clipId, state);
      if ("error" in resolved) return { ok: false, text: resolved.error };
      const addCap = baseTools.get("add_captions")!;
      return addCap.execute({ clipId: resolved.shortId, style: args.style ?? "clean" }, state);
    },
  };

  const cinematicGrade: AgentToolDefinition<{
    clipId?: string;
    look?: "cinematic" | "moody" | "warm" | "vibrant" | "clean";
  }> = {
    name: "cinematic_grade",
    description: "Applies a cohesive cinematic color grade and subtle push-in motion to a clip (or all visual clips if omitted).",
    category: "macro",
    jsonSchema: {
      type: "object",
      properties: {
        clipId: { type: "string" },
        look: { type: "string", enum: ["cinematic", "moody", "warm", "vibrant", "clean"] },
      },
    },
    parseArgs: makeParser(
      z.object({
        clipId: z.string().optional(),
        look: z.enum(["cinematic", "moody", "warm", "vibrant", "clean"]).optional(),
      })
    ),
    execute: async (args, state) => {
      const targets = args.clipId
        ? (() => {
            const r = resolveClipId(args.clipId, state);
            return "error" in r ? [] : [r.clip];
          })()
        : state.clips.filter((c) => c.type !== "audio" && c.type !== "text" && !isClipOrTrackLocked(c, state));

      if (targets.length === 0) {
        return { ok: false, text: "No editable visual clips found for cinematic_grade." };
      }

      const lookMap: Record<string, { contrast: number; saturation: number; brightness: number; temperature: number }> = {
        cinematic: { contrast: 18, saturation: -6, brightness: -2, temperature: -4 },
        moody: { contrast: 24, saturation: -14, brightness: -8, temperature: -8 },
        warm: { contrast: 12, saturation: 8, brightness: 2, temperature: 14 },
        vibrant: { contrast: 14, saturation: 18, brightness: 4, temperature: 2 },
        clean: { contrast: 8, saturation: 4, brightness: 2, temperature: 0 },
      };
      const lookName = args.look ?? "cinematic";
      const grade = lookMap[lookName];
      const pushPreset =
        CAMERA_MOTION_PRESETS.find((m) => m.id === "motion-cinematic-push")?.id ??
        CAMERA_MOTION_PRESETS[0]?.id ??
        "motion-cinematic-push";
      const cmds: EngineCommand[] = targets.flatMap((c) => [
        { type: "SET_COLOR_GRADE", clipId: c.id, colorGrade: { presetName: `AI ${lookName}`, ...grade } },
        { type: "APPLY_CAMERA_MOTION", presetId: pushPreset, startTime: c.start, duration: Math.min(c.duration, 4), trackId: c.trackId },
      ]);
      return executeMacroTransaction(
        cmds,
        `Applied ${args.look ?? "cinematic"} color grade and subtle push-in motion to ${targets.length} clip(s).`,
        "Call inspect_preview on start/middle/end to verify exposure and skin tones.",
        state
      );
    },
  };

  const cleanSpeech: AgentToolDefinition<{ clipId?: string }> = {
    name: "clean_speech",
    description: "Trims dead air >=0.5s and normalizes speech pacing on a talking-head clip.",
    category: "macro",
    jsonSchema: { type: "object", properties: { clipId: { type: "string" } } },
    parseArgs: makeParser(z.object({ clipId: z.string().optional() })),
    execute: async (args, state) =>
      removeDeadAirAndFillers.execute({ clipId: args.clipId, aggressiveness: "balanced" }, state),
  };

  const masterAudio: AgentToolDefinition<{ startTime?: number; endTime?: number }> = {
    name: "master_audio",
    description: "Balances audio gain across timeline clips in range.",
    category: "macro",
    jsonSchema: {
      type: "object",
      properties: { startTime: { type: "number" }, endTime: { type: "number" } },
    },
    parseArgs: makeParser(
      z.object({ startTime: z.number().min(0).optional(), endTime: z.number().min(0).optional() })
    ),
    execute: async (args, state) => {
      const targets = state.clips.filter((c) => {
        const end = c.start + c.duration;
        if (args.startTime !== undefined && end < args.startTime) return false;
        if (args.endTime !== undefined && c.start > args.endTime) return false;
        return c.type === "video" || c.type === "audio";
      });
      if (targets.length === 0) return { ok: false, text: "No audio/video clips in range to master." };
      const cmds: EngineCommand[] = targets.map((c) => ({
        type: "UPDATE_CLIP",
        clipId: c.id,
        patch: { volume: c.type === "audio" ? 0.25 : 1.0 },
      }));
      return executeMacroTransaction(
        cmds,
        `Mastered audio levels on ${targets.length} clip(s) (dialogue=1.0, music/audio=0.25).`,
        "Call qc_report.",
        state
      );
    },
  };

  const beatSyncCuts: AgentToolDefinition<{ musicClipId?: string }> = {
    name: "beat_sync_cuts",
    description: "Aligns visual clip motion/cuts with detected beats on the music track.",
    category: "macro",
    jsonSchema: { type: "object", properties: { musicClipId: { type: "string" } } },
    parseArgs: makeParser(z.object({ musicClipId: z.string().optional() })),
    execute: async (args, state) => {
      const music = args.musicClipId
        ? (() => {
            const r = resolveClipId(args.musicClipId, state);
            return "error" in r ? undefined : r.clip;
          })()
        : state.clips.find((c) => c.type === "audio");
      if (!music) return { ok: false, text: "No audio/music clip found on timeline for beat sync." };
      if ((!music.waveform || music.waveform.length === 0) && music.url) {
        const peaks = await extractBrowserWaveformPeaks(music.url);
        if (peaks) music.waveform = peaks;
      }
      if (!music.waveform?.length) {
        return { ok: false, text: "Music clip has no waveform peaks for beat detection." };
      }
      const beats = analyzeBeatsFromWaveform(music.waveform, music.duration, music.start);
      const visuals = state.clips.filter((c) => c.type === "video" || c.type === "image");
      if (visuals.length === 0 || beats.length === 0) {
        return { ok: false, text: "Insufficient beats or visual clips for beat sync." };
      }
      const strongBeats = beats.filter((b) => (b.strength ?? 0.5) >= 0.45);
      const targetBeats = strongBeats.length > 0 ? strongBeats : beats;
      const cmds: EngineCommand[] = [];

      // Split long visual clips at strong beat boundaries so cuts land on rhythm
      for (const c of visuals) {
        if (c.duration >= 3.0) {
          const splitBeat = targetBeats.find(
            (b) => b.time > c.start + 0.9 && b.time < c.start + c.duration - 0.9
          );
          if (splitBeat) {
            cmds.push({
              type: "SPLIT_CLIP",
              clipId: c.id,
              splitTime: Number(splitBeat.time.toFixed(3)),
            });
          }
        }
      }

      const motionIds = CAMERA_MOTION_PRESETS.filter((m) => m.category !== "transition").map((m) => m.id);
      visuals.forEach((c, idx) => {
        const beatAnchor = targetBeats[idx % targetBeats.length];
        const startTime =
          beatAnchor && beatAnchor.time >= c.start && beatAnchor.time < c.start + c.duration - 0.5
            ? Number(beatAnchor.time.toFixed(3))
            : c.start;
        cmds.push({
          type: "APPLY_CAMERA_MOTION",
          presetId: motionIds[idx % Math.max(1, motionIds.length)] ?? "motion-zoom-in",
          startTime,
          duration: Math.min(c.duration, 2.2),
          trackId: c.trackId,
        });
      });
      return executeMacroTransaction(
        cmds,
        `Synced ${visuals.length} visual clip(s) against ${beats.length} detected music beat(s).`,
        "Call inspect_preview around beat transitions.",
        state
      );
    },
  };

  const socialReframe: AgentToolDefinition<{ aspect: AspectRatio }> = {
    name: "social_reframe",
    description: "Reframes the project to a target social aspect ratio (9:16, 1:1, 16:9, 21:9).",
    category: "macro",
    jsonSchema: {
      type: "object",
      properties: { aspect: { type: "string", enum: ["16:9", "9:16", "1:1", "21:9"] } },
      required: ["aspect"],
    },
    parseArgs: makeParser(z.object({ aspect: z.enum(["16:9", "9:16", "1:1", "21:9"]) })),
    execute: async (args, state) => {
      state.aspectRatio = args.aspect;
      return {
        ok: true,
        mutated: true,
        text: `Reframed project to ${args.aspect}. Verify caption and subject framing with inspect_preview.`,
      };
    },
  };

  const vlogPacingPass: AgentToolDefinition<{ aspect?: AspectRatio }> = {
    name: "vlog_pacing_pass",
    description: "Runs an automated pacing pass (tightens gaps and alternates subtle cut motion) using auto-director.",
    category: "macro",
    jsonSchema: {
      type: "object",
      properties: { aspect: { type: "string", enum: ["16:9", "9:16", "1:1", "21:9"] } },
    },
    parseArgs: makeParser(z.object({ aspect: z.enum(["16:9", "9:16", "1:1", "21:9"]).optional() })),
    execute: async (args, state) => {
      const aspect = args.aspect ?? state.aspectRatio;
      const platform = aspect === "9:16" ? "shorts" : aspect === "1:1" ? "reels" : "youtube";
      const plan = planAutoEdit(state.clips, { platform });
      return executeMacroTransaction(
        plan.commands,
        `Vlog pacing pass: ${plan.summary}`,
        "Call qc_report and inspect_preview to verify pacing.",
        state
      );
    },
  };

  const applyMotionOverlays: AgentToolDefinition<{ title?: string; startTime?: number }> = {
    name: "apply_motion_overlays",
    description: "Finds breaking points (scenes/beats/pacing intervals) and applies platform CAMERA_MOTION_PRESETS + cut transitions across the timeline.",
    category: "macro",
    jsonSchema: {
      type: "object",
      properties: { title: { type: "string" }, startTime: { type: "number" } },
    },
    parseArgs: makeParser(z.object({ title: z.string().optional(), startTime: z.number().min(0).optional() })),
    execute: async (args, state) => {
      const visuals = state.clips.filter((c) => (c.type === "video" || c.type === "image") && !isClipOrTrackLocked(c, state));
      if (visuals.length === 0) {
        return { ok: false, text: "No editable visual clips found for apply_motion_overlays." };
      }

      const motionPresets = CAMERA_MOTION_PRESETS.filter((m) => m.category !== "transition");
      const transitionPresets = CAMERA_MOTION_PRESETS.filter((m) => m.category === "transition");
      const cmds: EngineCommand[] = [];
      const appliedLabels: string[] = [];

      for (let i = 0; i < visuals.length; i++) {
        const c = visuals[i];
        const scenes = detectScenesFromClip(c);
        // Pick intentional scene boundaries (up to 3 cohesive segments, no spamming)
        const breakPoints: number[] = [];
        if (scenes.length > 1) {
          scenes.slice(0, 3).forEach((s) => breakPoints.push(s.start));
        } else {
          breakPoints.push(c.start);
        }

        const primaryPreset = motionPresets[i % Math.max(1, motionPresets.length)] ?? CAMERA_MOTION_PRESETS[0];
        breakPoints.forEach((bp, idx) => {
          const nextEnd = idx + 1 < breakPoints.length ? breakPoints[idx + 1] : c.start + c.duration;
          const dur = Math.max(1.0, Math.min(3.5, Number((nextEnd - bp).toFixed(2))));
          if (primaryPreset) {
            cmds.push({
              type: "APPLY_CAMERA_MOTION",
              presetId: primaryPreset.id,
              startTime: bp,
              duration: dur,
              trackId: c.trackId,
            });
            appliedLabels.push(`${primaryPreset.name}@${bp.toFixed(1)}s`);
          }
          // Only add a transition at actual multi-clip/scene cuts, not arbitrary timestamps
          if (idx > 0 && scenes.length > 1 && transitionPresets.length > 0) {
            const tr = transitionPresets[0];
            cmds.push({
              type: "APPLY_CAMERA_MOTION",
              presetId: tr.id,
              startTime: Math.max(c.start, Number((bp - 0.25).toFixed(2))),
              duration: 0.5,
              trackId: c.trackId,
            });
            appliedLabels.push(`${tr.name}@${bp.toFixed(1)}s`);
          }
        });
      }

      if (args.title) {
        cmds.push({
          type: "ADD_TEXT",
          text: args.title,
          startTime: args.startTime ?? 0,
          duration: 3,
          fontSize: 52,
          color: "#FFFFFF",
        });
      }
      return executeMacroTransaction(
        cmds,
        `Applied platform motion & transitions at breaking points (${appliedLabels.slice(0, 6).join(", ")}${appliedLabels.length > 6 ? " ..." : ""})${args.title ? ` + title "${args.title}"` : ""}.`,
        "Call inspect_preview at breaking points to verify framing and transitions.",
        state
      );
    },
  };

  return [
    removeDeadAirAndFillers,
    autoCaptions,
    cinematicGrade,
    cleanSpeech,
    masterAudio,
    beatSyncCuts,
    socialReframe,
    vlogPacingPass,
    applyMotionOverlays,
  ];
}
