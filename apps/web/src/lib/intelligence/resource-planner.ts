import type { TimelineClip } from "@/types/editor";
import { detectSilenceRanges } from "@/lib/engine-bus";
import type { ResourceRegistry } from "./resource-registry";
import type { TaskClassification } from "./task-classifier";
import type { SkillDefinition } from "./skills/skill-types";

export interface ReadOnlyAnalysisResult {
  resourceId: string;
  clipId?: string;
  status: "executed" | "skipped_unavailable";
  summary: string;
  data?: unknown;
}

export interface ResourcePlan {
  requiredResources: string[];
  optionalResources: string[];
  unavailableResources: string[];
  deterministicSteps: string[];
  readOnlyAnalyses: ReadOnlyAnalysisResult[];
  modelRequired: boolean;
  blockedReason?: string;
  reasons: string[];
}

export interface PlanResourcesInput {
  prompt: string;
  classification: TaskClassification;
  skills: SkillDefinition[];
  clips: TimelineClip[];
  registry: ResourceRegistry;
}

/**
 * Selects the minimum sufficient set of Loupe resources for a task and runs
 * safe, independent read-only analyses (such as waveform silence detection)
 * before deciding whether an LLM is needed.
 */
export async function extractBrowserWaveformPeaks(url: string, bins = 200): Promise<number[] | null> {
  if (typeof window === "undefined" || !url) return null;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    const ctx = new AudioCtx();
    try {
      const decoded = await ctx.decodeAudioData(buf.slice(0));
      const ch = decoded.getChannelData(0);
      const step = Math.max(1, Math.floor(ch.length / bins));
      const peaks: number[] = [];
      for (let i = 0; i < bins; i++) {
        let sum = 0;
        const start = i * step;
        const end = Math.min(ch.length, start + step);
        for (let j = start; j < end; j++) {
          sum += ch[j] * ch[j];
        }
        peaks.push(Math.sqrt(sum / Math.max(1, end - start)));
      }
      return peaks;
    } finally {
      await ctx.close().catch(() => {});
    }
  } catch {
    return null;
  }
}

export async function planResources(input: PlanResourcesInput): Promise<ResourcePlan> {
  const { classification, skills, clips, registry } = input;

  const requiredSet = new Set<string>(["deterministic.engine_bus"]);
  const optionalSet = new Set<string>();
  const unavailableSet = new Set<string>();
  const deterministicSteps: string[] = [];
  const readOnlyAnalyses: ReadOnlyAnalysisResult[] = [];
  const reasons: string[] = [];

  if (classification.route === "deterministic") {
    requiredSet.add("deterministic.intent_parser");
    deterministicSteps.push("execute_deterministic_intent");
    reasons.push("Resolved directly via deterministic intent parser (0 LLM tokens).");
    return {
      requiredResources: Array.from(requiredSet),
      optionalResources: [],
      unavailableResources: [],
      deterministicSteps,
      readOnlyAnalyses,
      modelRequired: false,
      reasons,
    };
  }

  for (const skill of skills) {
    for (const reqId of skill.requirements.resources) {
      requiredSet.add(reqId);
    }
    for (const optId of skill.requirements.optionalResources || []) {
      optionalSet.add(optId);
    }
  }

  // Verify availability of required and optional resources
  let blockedReason: string | undefined;
  for (const reqId of requiredSet) {
    if (!registry.isAvailable(reqId)) {
      unavailableSet.add(reqId);
      const def = registry.get(reqId);
      blockedReason = def?.reason || `Required resource "${reqId}" is unavailable.`;
      reasons.push(blockedReason);
    }
  }

  for (const optId of optionalSet) {
    if (!registry.isAvailable(optId)) {
      unavailableSet.add(optId);
    }
  }

  // Run independent read-only analyses concurrently where applicable
  const needsAudio = skills.some((s) => s.requirements.needsAudioAnalysis);
  if (needsAudio) {
    const clipsWithWaveforms = clips.filter(
      (c) => Array.isArray(c.waveform) && c.waveform.length > 0
    );

    if (clipsWithWaveforms.length > 0 && registry.hasCapability("audio.silence_detect")) {
      const results = await Promise.all(
        clipsWithWaveforms.map(async (clip) => {
          const ranges = detectSilenceRanges(clip.waveform, clip.duration, 0.08, 0.35);
          return {
            resourceId: "deterministic.silence_detector",
            clipId: clip.id,
            status: "executed" as const,
            summary: `Detected ${ranges.length} silent interval(s) in "${clip.name}"`,
            data: ranges,
          };
        })
      );
      readOnlyAnalyses.push(...results);
      deterministicSteps.push("detect_silence_ranges");
      reasons.push("Ran deterministic waveform silence analysis.");
    } else {
      const targetMediaClip = clips.find((c) => Boolean(c.url) && (c.type === "video" || c.type === "audio"));
      const browserPeaks = targetMediaClip?.url
        ? await extractBrowserWaveformPeaks(targetMediaClip.url)
        : null;

      if (targetMediaClip && browserPeaks && browserPeaks.length > 0) {
        const ranges = detectSilenceRanges(browserPeaks, targetMediaClip.duration, 0.08, 0.35);
        readOnlyAnalyses.push({
          resourceId: "deterministic.silence_detector",
          clipId: targetMediaClip.id,
          status: "executed" as const,
          summary: `Detected ${ranges.length} silent interval(s) in "${targetMediaClip.name}" via WebAudio`,
          data: ranges,
        });
        deterministicSteps.push("detect_silence_ranges");
        reasons.push("Ran WebAudio waveform silence analysis.");
      } else {
        readOnlyAnalyses.push({
          resourceId: "deterministic.silence_detector",
          status: "skipped_unavailable",
          summary: "Audio waveform not pre-extracted; proceeding with visual, caption, and pacing edits.",
        });
      }
    }
  }

  return {
    requiredResources: Array.from(requiredSet),
    optionalResources: Array.from(optionalSet),
    unavailableResources: Array.from(unavailableSet),
    deterministicSteps,
    readOnlyAnalyses,
    modelRequired: !blockedReason && classification.route === "model_required",
    blockedReason,
    reasons,
  };
}
