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

  const validation = validateCommands(
    batch.commands,
    clips,
    currentTime,
    selectedClipId,
    registry
  );

  if (!validation.valid) {
    return {
      committed: false,
      updatedClips: clips,
      previousVersion: currentVersion,
      newVersion: currentVersion,
      executedCommands: [],
      issues: validation.issues,
      error: validation.issues.map((i) => i.message).join("; "),
    };
  }

  // Execute sequentially on an isolated copy so partial failures never leak
  let workingClips = [...clips];
  const executedCommands: string[] = [];

  for (let i = 0; i < batch.commands.length; i++) {
    const cmd = batch.commands[i];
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
