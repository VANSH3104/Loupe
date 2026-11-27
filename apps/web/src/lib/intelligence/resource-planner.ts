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
 * Selects the minimum sufficient set of Filmcraft resources for a task and runs
 * safe, independent read-only analyses (such as waveform silence detection)
 * before deciding whether an LLM is needed.
 */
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
      readOnlyAnalyses.push({
        resourceId: "deterministic.silence_detector",
        status: "skipped_unavailable",
        summary: "No extracted waveform peaks available on timeline clips; cannot detect silence.",
      });
      if (!blockedReason && skills.some((s) => s.id === "speech-cleanup")) {
        blockedReason = "Speech Cleanup requires extracted audio waveform data (none present on clips).";
        reasons.push(blockedReason);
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
