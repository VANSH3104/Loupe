import type { AspectRatio, EngineCommand, TimelineClip } from "@/types/editor";
import type { ProjectContext } from "./project-context";
import type { MediaAnalysis } from "./media/media-types";
import type { VisualObservation } from "./visual-analyzer";
import type { SkillDefinition } from "./skills/skill-types";
import type { ResourcePlan } from "./resource-planner";

export interface SelectedMoment {
  assetId: string;
  start: number;
  end: number;
  reason: string;
  provenance: "scene_boundary" | "vision_observation" | "beat_aligned" | "silence_trimmed";
}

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
  selectedMoments: SelectedMoment[];
  decisions: EditingDecision[];
  operations: EngineCommand[];
  requiresUserApproval: boolean;
  approvalReason?: string;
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
  if (
    lower.includes("9:16") ||
    lower.includes("instagram reel") ||
    lower.includes("reel") ||
    lower.includes("shorts") ||
    lower.includes("tiktok") ||
    lower.includes("vertical")
  ) {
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
 * Builds a structured, evidence-grounded EditingPlan from ProjectContext,
 * MediaAnalysis, VisualObservations, and selected skills.
 * Never fabricates scenes, transcripts, or beat timestamps, and never exceeds
 * source clip boundaries.
 */
export function buildEditingPlan(args: {
  prompt: string;
  projectContext: ProjectContext;
  mediaAnalyses: MediaAnalysis[];
  visualObservations?: VisualObservation[];
  skills: SkillDefinition[];
  resourcePlan: ResourcePlan;
  clips?: TimelineClip[];
  operations?: EngineCommand[];
}): EditingPlan {
  const {
    prompt,
    projectContext,
    mediaAnalyses,
    visualObservations = [],
    skills,
    resourcePlan,
    clips = [],
    operations = [],
  } = args;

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

  const selectedMoments: SelectedMoment[] = [];
  const plannedOps: EngineCommand[] = [...operations];

  // Ground moment selection in real MediaAnalysis and VisualObservations
  for (const ma of mediaAnalyses) {
    const clipInfo = projectContext.clips.find((c) => c.id === ma.assetId);
    if (!clipInfo || clipInfo.metadataStatus !== "available") continue;

    const obs = visualObservations.find(
      (o) => o.assetId === ma.assetId && o.analysisStatus === "complete"
    );

    if (obs) {
      selectedMoments.push({
        assetId: ma.assetId,
        start: clipInfo.start,
        end: clipInfo.end,
        reason: `Visual evidence: ${obs.description}`,
        provenance: "vision_observation",
      });
    } else if (ma.video?.scenes && ma.video.scenes.length > 0) {
      const firstScene = ma.video.scenes[0];
      selectedMoments.push({
        assetId: ma.assetId,
        start: firstScene.start,
        end: firstScene.end,
        reason: `Scene boundary (${firstScene.detectionMethod})`,
        provenance: "scene_boundary",
      });
    }

    // Add beat-aligned cut suggestion only if real beats exist (never force every beat)
    if (
      skills.some((s) => s.id === "music-sync") &&
      ma.audio?.beats &&
      ma.audio.beats.length > 0
    ) {
      const midBeat = ma.audio.beats.find(
        (b) => b.timestamp > 0.5 && b.timestamp < ma.duration - 0.5
      );
      if (midBeat) {
        selectedMoments.push({
          assetId: ma.assetId,
          start: clipInfo.start,
          end: Number((clipInfo.start + midBeat.timestamp).toFixed(3)),
          reason: `Beat onset at ${midBeat.timestamp}s (strength ${midBeat.strength})`,
          provenance: "beat_aligned",
        });
      }
    }
  }

  // Check if user already has custom color grading or multiple clips that would be overwritten
  const hasExistingGrade = projectContext.clips.some((c) => c.effects.hasColorGrade);
  const destructivePrompt = /\b(delete all|remove all|replace everything|overwrite)\b/i.test(prompt);
  const requiresUserApproval =
    destructivePrompt ||
    (hasExistingGrade && skills.some((s) => s.id === "professional-colorist") && clips.length > 0);

  const decisions: EditingDecision[] = skills.map((skill) => {
    const evidence: string[] = [];
    for (const ma of mediaAnalyses) {
      if (ma.video?.scenes.length) evidence.push(`${ma.assetId}: ${ma.video.scenes.length} scene(s)`);
      if (ma.audio?.silenceRanges.length) evidence.push(`${ma.assetId}: ${ma.audio.silenceRanges.length} silence range(s)`);
      if (ma.audio?.beats.length) evidence.push(`${ma.assetId}: ${ma.audio.beats.length} beat(s)`);
    }
    for (const vo of visualObservations) {
      if (vo.analysisStatus === "complete") {
        evidence.push(`${vo.assetId}@${vo.timestamp}s: "${vo.description.slice(0, 60)}"`);
      }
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
    "Export compatibility verified against crates/media/src/export.rs",
  ];
  if (targetDuration !== undefined) {
    verificationRequirements.push(`Final timeline duration near ${targetDuration}s target`);
  }

  return {
    objective: prompt,
    targetDuration,
    targetAspectRatio,
    selectedAssets,
    selectedMoments,
    decisions,
    operations: plannedOps,
    requiresUserApproval,
    approvalReason: requiresUserApproval
      ? "Edit modifies existing user color grading or performs destructive timeline changes."
      : undefined,
    verificationRequirements,
    missingRequirements,
  };
}
