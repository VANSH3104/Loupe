export type ToolEffect = "read" | "mutate";

export interface AcceptanceLoopState {
  readonly enabled: boolean;
  readonly maxIterations: number;
  readonly phase: "working" | "checking";
  readonly iteration: number;
  readonly mutated: boolean;
  readonly verifiedAfterMutation: boolean;
}

export type AcceptanceDecision =
  | { readonly action: "finish"; readonly state: AcceptanceLoopState; readonly status?: "passed" }
  | { readonly action: "continue"; readonly state: AcceptanceLoopState; readonly prompt: string }
  | { readonly action: "fail"; readonly state: AcceptanceLoopState; readonly reason: string };

export function normalizeAcceptanceIterations(value?: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 3;
  return Math.max(1, Math.min(8, Math.floor(value)));
}

export function createAcceptanceLoop(
  enabled: boolean,
  maxIterations = 3
): AcceptanceLoopState {
  return {
    enabled,
    maxIterations: normalizeAcceptanceIterations(maxIterations),
    phase: "working",
    iteration: 0,
    mutated: false,
    verifiedAfterMutation: false,
  };
}

export function recordAcceptedTool(
  state: AcceptanceLoopState,
  effect: ToolEffect
): AcceptanceLoopState {
  if (!state.enabled) return state;
  if (effect === "read") {
    return state.phase === "checking" && state.mutated
      ? { ...state, verifiedAfterMutation: true }
      : state;
  }
  return { ...state, mutated: true, verifiedAfterMutation: false };
}

function buildAcceptancePrompt(iteration: number, maxIterations: number): string {
  return [
    `<autonomous_acceptance iteration="${iteration}" max="${maxIterations}">`,
    "Inspect the latest editor state against the original user request before finishing.",
    "Use inspect_bundle, source_print, verify_timeline, or inspect_frame to verify actual results after the last edit.",
    "Fix any issue you find, then verify again. Ask the user only when a required fact cannot be inferred.",
    "When the result passes, give one concise final summary with the checks performed.",
    "</autonomous_acceptance>",
  ].join("\n");
}

export function decideAcceptanceAfterTurn(
  state: AcceptanceLoopState
): AcceptanceDecision {
  if (!state.enabled || !state.mutated) return { action: "finish", state };
  if (state.phase === "checking" && state.verifiedAfterMutation) {
    return { action: "finish", state, status: "passed" };
  }
  if (state.iteration >= state.maxIterations) {
    return {
      action: "fail",
      state,
      reason: `Autonomous acceptance did not verify the latest edit within ${state.maxIterations} iterations.`,
    };
  }
  const next: AcceptanceLoopState = {
    ...state,
    phase: "checking",
    iteration: state.iteration + 1,
  };
  return {
    action: "continue",
    state: next,
    prompt: buildAcceptancePrompt(next.iteration, next.maxIterations),
  };
}

export function acceptanceInstructions(enabled: boolean): string {
  return enabled
    ? "\n\n# Autonomous acceptance\n- The runtime will request a settled verification pass after edits. Treat it as the same task.\n- Do not ask for confirmation unless a required fact is missing. Verify the latest state with tools after the final edit before reporting completion."
    : "";
}
