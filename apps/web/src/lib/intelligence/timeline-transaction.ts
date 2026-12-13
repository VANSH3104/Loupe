import type { EngineCommand, TimelineClip } from "@/types/editor";
import { executeEngineCommand } from "@/lib/engine-bus";
import type { ResourceRegistry } from "./resource-registry";
import { validateCommands, type ValidationIssue } from "./command-validator";

export type OperationReversibility = "reversible_timeline" | "irreversible_external";

export interface OperationBatch {
  batchId: string;
  timelineVersion: number;
  commands: EngineCommand[];
  explanation: string;
  reversibility: OperationReversibility;
}

export interface BatchExecutionResult {
  committed: boolean;
  updatedClips: TimelineClip[];
  previousVersion: number;
  newVersion: number;
  executedCommands: string[];
  issues: ValidationIssue[];
  error?: string;
}

/**
 * Executes an entire OperationBatch atomically against a cloned clips array.
 * Rejects stale timeline versions and aborts with zero partial mutations if any
 * validation or execution step fails.
 */
export function executeValidatedBatch(
  batch: OperationBatch,
  clips: TimelineClip[],
  currentTime: number,
  selectedClipId: string | null | undefined,
  currentVersion: number,
  registry: ResourceRegistry
): BatchExecutionResult {
  if (batch.timelineVersion !== currentVersion) {
    return {
      committed: false,
      updatedClips: clips,
      previousVersion: currentVersion,
      newVersion: currentVersion,
      executedCommands: [],
      issues: [
        {
          code: "STALE_TIMELINE",
          message: `Stale plan: generated for timeline v${batch.timelineVersion}, but current timeline is v${currentVersion}.`,
          field: "timelineVersion",
        },
      ],
      error: `Timeline changed during inference (plan v${batch.timelineVersion} vs current v${currentVersion}).`,
    };
  }

  const rejectWith = (issues: ValidationIssue[]): BatchExecutionResult => ({
    committed: false,
    updatedClips: clips,
    previousVersion: currentVersion,
    newVersion: currentVersion,
    executedCommands: [],
    issues,
    error: issues.map((i) => i.message).join("; "),
  });

  if (!Array.isArray(batch.commands) || batch.commands.length === 0) {
    return rejectWith(validateCommands([], clips, currentTime, selectedClipId, registry).issues);
  }

  // Execute sequentially on an isolated copy so partial failures never leak.
  // Each command is validated against the timeline as the earlier commands left
  // it, so a later command may target a clip an earlier command created.
  let workingClips = [...clips];
  const executedCommands: string[] = [];

  for (let i = 0; i < batch.commands.length; i++) {
    const cmd = batch.commands[i];
    const validation = validateCommands([cmd], workingClips, currentTime, selectedClipId, registry);
    if (!validation.valid) {
      return rejectWith(validation.issues.map((issue) => ({ ...issue, commandIndex: i })));
    }
    const res = executeEngineCommand(cmd, workingClips, currentTime, selectedClipId);
    if (!res.success) {
      return {
        committed: false,
        updatedClips: clips,
        previousVersion: currentVersion,
        newVersion: currentVersion,
        executedCommands: [],
        issues: [
          {
            code: "EXECUTION_FAILED",
            message: res.message || `Command ${cmd.type} failed during batch execution`,
            commandIndex: i,
          },
        ],
        error: res.message,
      };
    }
    workingClips = res.updatedClips;
    executedCommands.push(...res.executedCommands);
  }

  return {
    committed: true,
    updatedClips: workingClips,
    previousVersion: currentVersion,
    newVersion: currentVersion + 1,
    executedCommands,
    issues: [],
  };
}
