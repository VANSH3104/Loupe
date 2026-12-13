import type { EngineCommand } from "@/types/editor";
import type { ModelCapabilities } from "./model-capabilities";
import type { ValidationIssue } from "./command-validator";

export type ModelTier = "small" | "medium" | "strong";

export interface ModelCandidate {
  capabilities: ModelCapabilities;
  tier: ModelTier;
  latencyMs?: number;
  benchmarkScore?: number;
}

export interface ModelRoutingRequest {
  candidates: ModelCandidate[];
  needsVision: boolean;
  needsStructuredJson: boolean;
  minContextChars: number;
  localOnly: boolean;
}

export interface ModelRouteDecision {
  selected: ModelCandidate | null;
  candidatesEvaluated: number;
  provisional: boolean;
  blockedByPolicy: boolean;
  reason: string;
}

const TIER_ORDER: Record<ModelTier, number> = {
  small: 1,
  medium: 2,
  strong: 3,
};

/**
 * Selects the smallest eligible model that satisfies verified capabilities,
 * privacy constraints, and context window limits.
 */
export function selectBestModel(req: ModelRoutingRequest): ModelRouteDecision {
  const evaluated = req.candidates.length;
  const available = req.candidates.filter((c) => c.capabilities.available);

  if (available.length === 0) {
    return {
      selected: null,
      candidatesEvaluated: evaluated,
      provisional: true,
      blockedByPolicy: false,
      reason: "No configured/available model provider found.",
    };
  }

  // Enforce local-only privacy policy
  const privacyFiltered = req.localOnly
    ? available.filter((c) => c.capabilities.isLocal)
    : available;

  if (privacyFiltered.length === 0) {
    return {
      selected: null,
      candidatesEvaluated: evaluated,
      provisional: true,
      blockedByPolicy: true,
      reason: "Local-only privacy mode is enabled, and no local model is available.",
    };
  }

  // Enforce verified vision requirement (never assume from model name)
  const visionFiltered = req.needsVision
    ? privacyFiltered.filter((c) => c.capabilities.vision === "verified")
    : privacyFiltered;

  if (visionFiltered.length === 0) {
    return {
      selected: null,
      candidatesEvaluated: evaluated,
      provisional: true,
      blockedByPolicy: true,
      reason: "Task requires verified vision support, but no eligible model has verified vision.",
    };
  }

  // Filter by context window if known
  const contextFiltered = visionFiltered.filter((c) => {
    if (c.capabilities.contextWindow === null) return true; // unknown window -> provisional
    return c.capabilities.contextWindow * 4 >= req.minContextChars;
  });

  if (contextFiltered.length === 0) {
    return {
      selected: null,
      candidatesEvaluated: evaluated,
      provisional: true,
      blockedByPolicy: false,
      reason: "No eligible model has sufficient context window for this prompt.",
    };
  }

  // Prefer verified structuredJson, then smallest eligible tier, then local
  const sorted = [...contextFiltered].sort((a, b) => {
    if (req.needsStructuredJson) {
      const aJson = a.capabilities.structuredJson === "verified" ? 2 : a.capabilities.structuredJson === "advertised" ? 1 : 0;
      const bJson = b.capabilities.structuredJson === "verified" ? 2 : b.capabilities.structuredJson === "advertised" ? 1 : 0;
      if (aJson !== bJson) return bJson - aJson;
    }

    const tierDiff = TIER_ORDER[a.tier] - TIER_ORDER[b.tier];
    if (tierDiff !== 0) return tierDiff;

    if (a.capabilities.isLocal !== b.capabilities.isLocal) {
      return a.capabilities.isLocal ? -1 : 1;
    }
    return 0;
  });

  const winner = sorted[0];
  const hasBenchmark = typeof winner.benchmarkScore === "number";

  return {
    selected: winner,
    candidatesEvaluated: evaluated,
    provisional: !hasBenchmark,
    blockedByPolicy: false,
    reason: `Selected ${winner.capabilities.provider}/${winner.capabilities.modelId} (tier: ${winner.tier}${!hasBenchmark ? ", provisional: no benchmark data" : ""}).`,
  };
}

export interface BoundedRepairResult {
  success: boolean;
  commands: EngineCommand[];
  explanation: string;
  attempts: number;
  repaired: boolean;
  issues: ValidationIssue[];
}

/**
 * Executes a model generator with at most ONE bounded repair attempt when
 * structural validation fails. Never retries indefinitely.
 */
export async function executeWithBoundedRepair(args: {
  generate: (repairIssues?: ValidationIssue[]) => Promise<{
    commands: EngineCommand[];
    explanation: string;
  }>;
  validate: (commands: EngineCommand[]) => { valid: boolean; issues: ValidationIssue[] };
  maxRepairs?: 0 | 1;
  signal?: AbortSignal;
}): Promise<BoundedRepairResult> {
  const maxRepairs = args.maxRepairs ?? 1;
  let attempts = 0;
  let lastIssues: ValidationIssue[] = [];

  for (let i = 0; i <= maxRepairs; i++) {
    if (args.signal?.aborted) {
      return {
        success: false,
        commands: [],
        explanation: "Operation cancelled.",
        attempts,
        repaired: false,
        issues: [{ code: "CANCELLED", message: "Cancelled via AbortSignal" }],
      };
    }

    attempts += 1;
    const output = await args.generate(i === 0 ? undefined : lastIssues);
    const check = args.validate(output.commands);

    if (check.valid) {
      return {
        success: true,
        commands: output.commands,
        explanation: output.explanation,
        attempts,
        repaired: i > 0,
        issues: [],
      };
    }

    lastIssues = check.issues;
  }

  return {
    success: false,
    commands: [],
    explanation: `Validation failed after ${attempts} attempt(s): ${lastIssues.map((x) => x.message).join("; ")}`,
    attempts,
    repaired: false,
    issues: lastIssues,
  };
}
