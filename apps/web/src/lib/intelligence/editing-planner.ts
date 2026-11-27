import type { AspectRatio, EngineCommand } from "@/types/editor";
import type { ProjectContext } from "./project-context";
import type { MediaAnalysis } from "./media/media-types";
import type { SkillDefinition } from "./skills/skill-types";
import type { ResourcePlan } from "./resource-planner";

export interface EditingDecision {
  skillId: string;
  rationale: string;
  evidenceUsed: string[];
}

export interface EditingPlan {
  objective: string;
  targetDuration?: number;
  targetAspectRatio?: AspectRatio;
  selectedAssets: string[];
  decisions: EditingDecision[];
  operations: EngineCommand[];
  verificationRequirements: string[];
  missingRequirements: string[];
}

export function extractTargetDurationSec(prompt: string): number | undefined {
  const secMatch = prompt.match(/(\d+(?:\.\d+)?)\s*(?:-|\s)?(?:sec|second|seconds|s)\b/i);
  if (secMatch) {
    const val = Number(secMatch[1]);
    return Number.isFinite(val) && val > 0 ? val : undefined;
  }
  const minMatch = prompt.match(/(\d+(?:\.\d+)?)\s*(?:-|\s)?(?:min|minute|minutes)\b/i);
  if (minMatch) {
    const val = Number(minMatch[1]) * 60;
    return Number.isFinite(val) && val > 0 ? val : undefined;
  }
  return undefined;
}

export function extractTargetAspectRatio(prompt: string): AspectRatio | undefined {
  const lower = prompt.toLowerCase();
  if (lower.includes("9:16") || lower.includes("instagram reel") || lower.includes("reel") || lower.includes("shorts") || lower.includes("tiktok") || lower.includes("vertical")) {
    return "9:16";
  }
  if (lower.includes("1:1") || lower.includes("square")) {
    return "1:1";
  }
  if (lower.includes("16:9") || lower.includes("youtube") || lower.includes("landscape")) {
    return "16:9";
  }
  return undefined;
}

/**
 * Builds a structured EditingPlan from user intent, ProjectContext, MediaAnalysis,
 * and selected skills without performing raw media decoding.
 */
export function buildEditingPlan(args: {
  prompt: string;
  projectContext: ProjectContext;
  mediaAnalyses: MediaAnalysis[];
  skills: SkillDefinition[];
  resourcePlan: ResourcePlan;
  operations?: EngineCommand[];
}): EditingPlan {
  const { prompt, projectContext, mediaAnalyses, skills, resourcePlan, operations = [] } = args;
  const targetDuration = extractTargetDurationSec(prompt);
  const targetAspectRatio = extractTargetAspectRatio(prompt);

  const selectedAssets = projectContext.clips
    .filter((c) => c.metadataStatus === "available")
    .map((c) => c.id);

  const missingRequirements: string[] = [];
  if (selectedAssets.length === 0 && projectContext.totalClipCount > 0) {
    missingRequirements.push("No available online media assets on timeline.");
  }
  if (resourcePlan.blockedReason) {
    missingRequirements.push(resourcePlan.blockedReason);
  }

  const decisions: EditingDecision[] = skills.map((skill) => {
    const evidence: string[] = [];
    for (const ma of mediaAnalyses) {
      if (ma.video?.scenes.length) evidence.push(`${ma.assetId}: ${ma.video.scenes.length} scene(s)`);
      if (ma.audio?.silenceRanges.length) evidence.push(`${ma.assetId}: ${ma.audio.silenceRanges.length} silence range(s)`);
      if (ma.audio?.beats.length) evidence.push(`${ma.assetId}: ${ma.audio.beats.length} beat(s)`);
    }
    return {
      skillId: skill.id,
      rationale: skill.description,
      evidenceUsed: evidence,
    };
  });

  const verificationRequirements = [
    "No missing or offline media references",
    "All clip durations > 0.05s and non-negative start times",
    "No prohibited same-track clip overlaps",
  ];
  if (targetDuration !== undefined) {
    verificationRequirements.push(`Final timeline duration near ${targetDuration}s target`);
  }

  return {
    objective: prompt,
    targetDuration,
    targetAspectRatio,
    selectedAssets,
    decisions,
    operations,
    verificationRequirements,
    missingRequirements,
  };
}
