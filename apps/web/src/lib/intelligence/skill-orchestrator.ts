import type { AspectRatio, EngineCommand, TimelineClip, TimelineTrack } from "@/types/editor";
import type { ResourceRegistry } from "./resource-registry";
import type { SkillRegistry } from "./skills/skill-registry";
import type { SkillDefinition } from "./skills/skill-types";
import { buildProjectContext } from "./project-context";
import type { ContextBuilder, BuiltModelContext } from "./context-builder";
import { planResources, type ResourcePlan } from "./resource-planner";
import { executeValidatedBatch } from "./timeline-transaction";
import { validateCommands, type ValidationIssue } from "./command-validator";
import { executeWithBoundedRepair } from "./model-router";

export interface OrchestratorPhaseResult {
  skillId: string;
  status: "completed" | "failed" | "blocked" | "cancelled";
  commands?: EngineCommand[];
  executedCommands: string[];
  explanation: string;
  issues?: ValidationIssue[];
}

export interface OrchestrationResult {
  success: boolean;
  partialSuccess: boolean;
  updatedClips: TimelineClip[];
  initialTimelineVersion: number;
  finalTimelineVersion: number;
  phases: OrchestratorPhaseResult[];
  resourcePlan: ResourcePlan;
  explanation: string;
}

export type SkillModelRunner = (args: {
  skill: SkillDefinition;
  context: BuiltModelContext;
  repairIssues?: ValidationIssue[];
  signal?: AbortSignal;
}) => Promise<{ commands: EngineCommand[]; explanation: string }>;

export interface OrchestrateSkillsInput {
  prompt: string;
  skillIds: string[];
  clips: TimelineClip[];
  currentTime: number;
  selectedClipId?: string | null;
  timelineVersion: number;
  aspectRatio: AspectRatio;
  tracks?: TimelineTrack[];
  projectId?: string;
  projectName?: string;
  registry: ResourceRegistry;
  skillRegistry: SkillRegistry;
  contextBuilder: ContextBuilder;
  modelRunner: SkillModelRunner;
  signal?: AbortSignal;
  strictSkillOperations?: boolean;
}

/**
 * Coordinates multi-skill execution in topological dependency order:
 * - Rejects dependency cycles and missing skills
 * - Runs read-only resource planning before mutations
 * - Serializes timeline mutations with fresh ProjectContext between phases
 * - Enforces skill-specific allowedOperations and Engine Bus transaction safety
 */
export async function orchestrateSkills(
  input: OrchestrateSkillsInput
): Promise<OrchestrationResult> {
  const {
    prompt,
    skillIds,
    clips,
    currentTime,
    selectedClipId,
    timelineVersion,
    aspectRatio,
    tracks,
    projectId,
    projectName,
    registry,
    skillRegistry,
    contextBuilder,
    modelRunner,
    signal,
    strictSkillOperations = false,
  } = input;

  // 1. Resolve dependencies & detect cycles / missing skills
  const depResolution = skillRegistry.resolveDependencies(skillIds);
  if (!depResolution.ok) {
    const emptyPlan = await planResources({
      prompt,
      classification: { route: "model_required", confidence: 0.5 },
      skills: [],
      clips,
      registry,
    });
    return {
      success: false,
      partialSuccess: false,
      updatedClips: clips,
      initialTimelineVersion: timelineVersion,
      finalTimelineVersion: timelineVersion,
      phases: [],
      resourcePlan: emptyPlan,
      explanation: depResolution.error || "Skill dependency resolution failed.",
    };
  }

  const orderedSkills = depResolution.orderedIds
    .map((id) => skillRegistry.get(id))
    .filter((s): s is SkillDefinition => Boolean(s));

  // 2. Plan resources & run read-only analyses once before mutation phases
  const resourcePlan = await planResources({
    prompt,
    classification: { route: "model_required", confidence: 0.6 },
    skills: orderedSkills,
    clips,
    registry,
  });

  if (resourcePlan.blockedReason) {
    return {
      success: false,
      partialSuccess: false,
      updatedClips: clips,
      initialTimelineVersion: timelineVersion,
      finalTimelineVersion: timelineVersion,
      phases: orderedSkills.map((s) => ({
        skillId: s.id,
        status: "blocked",
        executedCommands: [],
        explanation: resourcePlan.blockedReason!,
      })),
      resourcePlan,
      explanation: resourcePlan.blockedReason,
    };
  }

  // 3. Execute skills sequentially, refreshing ProjectContext between phases
  let workingClips = [...clips];
  let workingVersion = timelineVersion;
  const phases: OrchestratorPhaseResult[] = [];
  let completedCount = 0;

  for (const skill of orderedSkills) {
    if (signal?.aborted) {
      phases.push({
        skillId: skill.id,
        status: "cancelled",
        executedCommands: [],
        explanation: "Cancelled by user or AbortSignal.",
      });
      return {
        success: false,
        partialSuccess: completedCount > 0,
        updatedClips: workingClips,
        initialTimelineVersion: timelineVersion,
        finalTimelineVersion: workingVersion,
        phases,
        resourcePlan,
        explanation: "Orchestration cancelled.",
      };
    }

    const totalDuration = workingClips.reduce(
      (max, c) => Math.max(max, c.start + c.duration),
      0
    );

    const freshContext = buildProjectContext({
      projectId,
      projectName,
      timelineVersion: workingVersion,
      aspectRatio,
      totalDuration,
      currentTime,
      selectedClipId,
      tracks,
      clips: workingClips,
      registry,
    });

    const builtCtx = contextBuilder.build({
      prompt,
      projectContext: freshContext,
      selectedSkill: skill,
      resourcePlan,
    });

    const repairResult = await executeWithBoundedRepair({
      maxRepairs: 1,
      signal,
      generate: (repairIssues) =>
        modelRunner({ skill, context: builtCtx, repairIssues, signal }),
      validate: (commands) => {
        if (strictSkillOperations) {
          const unauthorized = commands.filter(
            (c) => !skill.allowedOperations.includes(c.type)
          );
          if (unauthorized.length > 0) {
            return {
              valid: false,
              issues: unauthorized.map((c) => ({
                code: "UNAUTHORIZED_SKILL_OPERATION",
                message: `Operation "${c.type}" is not allowed by skill "${skill.id}"`,
                field: "type",
              })),
            };
          }
        }
        return validateCommands(
          commands,
          workingClips,
          currentTime,
          selectedClipId,
          registry
        );
      },
    });

    if (!repairResult.success) {
      phases.push({
        skillId: skill.id,
        status: "failed",
        executedCommands: [],
        explanation: repairResult.explanation,
        issues: repairResult.issues,
      });
      return {
        success: false,
        partialSuccess: completedCount > 0,
        updatedClips: workingClips,
        initialTimelineVersion: timelineVersion,
        finalTimelineVersion: workingVersion,
        phases,
        resourcePlan,
        explanation: `Skill "${skill.id}" failed: ${repairResult.explanation}`,
      };
    }

    const tx = executeValidatedBatch(
      {
        batchId: `skill_${skill.id}_${Date.now()}`,
        timelineVersion: workingVersion,
        commands: repairResult.commands,
        explanation: repairResult.explanation,
        reversibility: skill.executionPolicy.reversible
          ? "reversible_timeline"
          : "irreversible_external",
      },
      workingClips,
      currentTime,
      selectedClipId,
      workingVersion,
      registry
    );

    if (!tx.committed) {
      phases.push({
        skillId: skill.id,
        status: "failed",
        executedCommands: [],
        explanation: tx.error || "Transaction commit failed",
        issues: tx.issues,
      });
      return {
        success: false,
        partialSuccess: completedCount > 0,
        updatedClips: workingClips,
        initialTimelineVersion: timelineVersion,
        finalTimelineVersion: workingVersion,
        phases,
        resourcePlan,
        explanation: `Skill "${skill.id}" transaction failed: ${tx.error}`,
      };
    }

    workingClips = tx.updatedClips;
    workingVersion = tx.newVersion;
    completedCount += 1;
    phases.push({
      skillId: skill.id,
      status: "completed",
      commands: repairResult.commands,
      executedCommands: tx.executedCommands,
      explanation: repairResult.explanation,
    });
  }

  return {
    success: true,
    partialSuccess: false,
    updatedClips: workingClips,
    initialTimelineVersion: timelineVersion,
    finalTimelineVersion: workingVersion,
    phases,
    resourcePlan,
    explanation: phases.map((p) => p.explanation).join(" "),
  };
}
