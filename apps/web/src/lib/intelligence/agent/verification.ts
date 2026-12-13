import { verifyTimelineQuality } from "../quality-verifier";
import { reviewTimeline } from "../auto-director";
import { executeValidatedBatch } from "../timeline-transaction";
import type { AgentContextState, AgentToolDefinition } from "./types";

export interface VerificationOutcome {
  passed: boolean;
  rolledBack: boolean;
  roundsUsed: number;
  qcSummary: string;
  inspectedTimestamps: number[];
  issues: string[];
}

/**
 * Runs deterministic post-edit verification:
 * 1) qc_report + auto-director review
 * 2) preview range preparation + frame inspection at start/middle/end
 * 3) up to 3 auto-fix rounds using review suggestedFixes
 * 4) automatic rollback to initialClips if edits introduced worse structural/playback issues
 */
export async function runPostEditVerification(args: {
  state: AgentContextState;
  tools: AgentToolDefinition[];
  maxRounds?: number;
}): Promise<VerificationOutcome> {
  const { state, tools, maxRounds = 3 } = args;
  const byName = new Map(tools.map((t) => [t.name, t]));
  const baselineQc = verifyTimelineQuality({
    clips: state.initialClips,
    aspectRatio: state.aspectRatio,
  });

  let roundsUsed = 0;
  let inspectedTimestamps: number[] = [];
  let lastIssues: string[] = [];
  let qcSummary = "";

  for (let round = 1; round <= maxRounds; round++) {
    roundsUsed = round;
    const qc = verifyTimelineQuality({ clips: state.clips, aspectRatio: state.aspectRatio });
    const review = reviewTimeline(state.clips, state.aspectRatio);
    lastIssues = [
      ...qc.issues.map((i) => `[${i.code}] ${i.message}`),
      ...review.issues.filter((i) => i.severity === "error").map((i) => `[${i.code}] ${i.message}`),
    ];
    qcSummary = `QC=${qc.passed ? "PASS" : "FAIL"}, Review=${review.score}/100`;

    // Sample start/middle/end frames
    const dur = state.clips.reduce((m, c) => Math.max(m, c.start + c.duration), 0);
    if (dur > 0) {
      const times = [
        Number((Math.min(0.2, dur * 0.1)).toFixed(2)),
        Number((dur * 0.5).toFixed(2)),
        Number((Math.max(0, dur - 0.2)).toFixed(2)),
      ];
      inspectedTimestamps = times;
      await byName.get("render_preview")?.execute({ startTime: 0, endTime: dur }, state);
      await byName.get("inspect_preview")?.execute({ times }, state);
    }

    if (qc.passed && lastIssues.length === 0) {
      return {
        passed: true,
        rolledBack: false,
        roundsUsed,
        qcSummary,
        inspectedTimestamps,
        issues: [],
      };
    }

    // Attempt deterministic fix if suggestedFixes exist
    if (review.suggestedFixes.length > 0 && round < maxRounds) {
      const fixBatch = executeValidatedBatch(
        {
          batchId: `verify_fix_${round}`,
          timelineVersion: state.timelineVersion,
          commands: review.suggestedFixes,
          explanation: `Verification auto-fix round ${round}`,
          reversibility: "reversible_timeline",
        },
        state.clips,
        state.currentTime,
        state.selectedClipId,
        state.timelineVersion,
        state.registry
      );
      if (fixBatch.committed) {
        state.clips = fixBatch.updatedClips;
        state.timelineVersion = fixBatch.newVersion;
        state.appliedCommands.push(...review.suggestedFixes);
        continue;
      }
    }
    break;
  }

  // Roll back if edits made timeline strictly worse structurally
  const finalQc = verifyTimelineQuality({ clips: state.clips, aspectRatio: state.aspectRatio });
  const gotWorse =
    (baselineQc.structural.passed && !finalQc.structural.passed) ||
    finalQc.structural.issues.length > baselineQc.structural.issues.length;

  if (gotWorse && state.appliedCommands.length > 0) {
    state.clips = state.initialClips.map((c) => ({ ...c }));
    state.appliedCommands = [];
    state.timelineVersion += 1;
    return {
      passed: false,
      rolledBack: true,
      roundsUsed,
      qcSummary: `${qcSummary} (rolled back due to structural regression)`,
      inspectedTimestamps,
      issues: lastIssues,
    };
  }

  return {
    passed: finalQc.passed,
    rolledBack: false,
    roundsUsed,
    qcSummary,
    inspectedTimestamps,
    issues: lastIssues,
  };
}
