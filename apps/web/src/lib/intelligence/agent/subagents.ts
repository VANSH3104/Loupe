import { selectBestModel, type ModelCandidate } from "../model-router";
import type { AgentContextState, AgentLoopConfig, AgentToolDefinition } from "./types";
import { resolveAgentTier } from "./types";
import { createInitialAgentState } from "./context-manager";
import { createAgentToolRegistry } from "./tools";
import { createMacroTools } from "./macro-tools";
import { runAgentLoop } from "./loop";

export type SubagentRole =
  | "perception"
  | "planner"
  | "critic"
  | "fixer"
  | `specialist:${string}`;

function selectToolsForRole(
  role: string,
  allTools: AgentToolDefinition[]
): AgentToolDefinition[] {
  const byCategory = (cats: string[]) => allTools.filter((t) => cats.includes(t.category));
  if (role === "perception") {
    return byCategory(["read", "see", "hear", "detect"]);
  }
  if (role === "planner") {
    return allTools.filter((t) => t.category === "read" || t.category === "knowledge" || t.name === "plan");
  }
  if (role === "critic") {
    return byCategory(["read", "see", "check"]);
  }
  if (role === "fixer") {
    return byCategory(["read", "edit", "macro", "check"]);
  }
  if (role.startsWith("specialist:")) {
    return byCategory(["read", "see", "hear", "edit", "macro", "knowledge", "check"]);
  }
  return byCategory(["read", "check"]);
}

export async function runSubagent(args: {
  role: SubagentRole;
  task: string;
  context?: string;
  parentState: AgentContextState;
  baseConfig: Pick<
    AgentLoopConfig,
    "provider" | "model" | "apiKey" | "ollamaEndpoint" | "customEndpoint" | "signal" | "customTurnCaller"
  >;
  candidates?: ModelCandidate[];
}): Promise<{ ok: boolean; report: string }> {
  const { role, task, context, parentState, baseConfig, candidates } = args;
  if (parentState.depth >= 1) {
    return { ok: false, report: "Subagent depth limit (1) reached." };
  }

  const allTools = [
    ...createAgentToolRegistry({ includeControlTools: false }),
    ...createMacroTools(),
  ];
  const subset = selectToolsForRole(role, allTools);

  // Pick model via model-router: strong for planner/critic, smallest adequate for perception/specialist
  let chosenProvider = baseConfig.provider;
  let chosenModel = baseConfig.model;
  let chosenTier = parentState.modelCapabilities
    ? resolveAgentTier(parentState.modelCapabilities)
    : "medium" as const;

  if (candidates && candidates.length > 0) {
    const decision = selectBestModel({
      candidates,
      needsVision: role === "perception" || role === "critic",
      needsStructuredJson: true,
      minContextChars: 4000,
      localOnly: false,
    });
    if (decision.selected) {
      chosenProvider = decision.selected.capabilities.provider;
      chosenModel = decision.selected.capabilities.modelId;
      chosenTier =
        role === "planner" || role === "critic"
          ? resolveAgentTier(decision.selected.capabilities, "strong")
          : resolveAgentTier(decision.selected.capabilities, decision.selected.tier);
    }
  }

  // Isolated child state (shares timeline snapshot; edits propagate back on completion)
  const childState = createInitialAgentState({
    projectId: parentState.projectId,
    projectName: parentState.projectName,
    aspectRatio: parentState.aspectRatio,
    currentTime: parentState.currentTime,
    selectedClipId: parentState.selectedClipId,
    tracks: parentState.tracks,
    clips: parentState.clips,
    timelineVersion: parentState.timelineVersion,
    registry: parentState.registry,
    skillRegistry: parentState.skillRegistry,
    modelCapabilities: parentState.modelCapabilities,
    captureFrame: parentState.captureFrame,
    depth: parentState.depth + 1,
  });

  const skillPrefix = role.startsWith("specialist:")
    ? `You are a ${role.slice("specialist:".length)} specialist. First call load_skill("${role.slice("specialist:".length)}") and follow its playbook.\n`
    : `You are the ${role} subagent.\n`;

  const subPrompt = `${skillPrefix}Task: ${task}${context ? `\nContext: ${context}` : ""}\nReturn a concise structured report of what you observed/changed.`;

  try {
    const res = await runAgentLoop(
      {
        prompt: subPrompt,
        state: childState,
        tier: chosenTier,
        provider: chosenProvider,
        model: chosenModel,
        apiKey: baseConfig.apiKey,
        ollamaEndpoint: baseConfig.ollamaEndpoint,
        customEndpoint: baseConfig.customEndpoint,
        maxSteps: 10,
        maxWallMs: 45_000,
        signal: baseConfig.signal,
        customTurnCaller: baseConfig.customTurnCaller,
      },
      subset
    );

    // Merge child mutations back into parent state
    if (childState.appliedCommands.length > 0) {
      parentState.clips = childState.clips;
      parentState.timelineVersion = childState.timelineVersion;
      parentState.appliedCommands.push(...childState.appliedCommands);
    }

    return { ok: true, report: `[${role}] ${res.explanation}` };
  } catch (err: unknown) {
    return {
      ok: false,
      report: `[${role}] failed: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

/**
 * Runs independent specialist tasks in parallel when their clip targets are disjoint,
 * or sequentially when they may touch the same clips.
 */
export async function runSpecialists(args: {
  tasks: Array<{ role: SubagentRole; task: string; targetClipIds?: string[] }>;
  parentState: AgentContextState;
  baseConfig: Pick<
    AgentLoopConfig,
    "provider" | "model" | "apiKey" | "ollamaEndpoint" | "customEndpoint" | "signal" | "customTurnCaller"
  >;
}): Promise<Array<{ role: string; ok: boolean; report: string }>> {
  const { tasks, parentState, baseConfig } = args;
  const seen = new Set<string>();
  let allDisjoint = true;
  for (const t of tasks) {
    if (!t.targetClipIds || t.targetClipIds.length === 0) {
      allDisjoint = false;
      break;
    }
    for (const id of t.targetClipIds) {
      if (seen.has(id)) {
        allDisjoint = false;
        break;
      }
      seen.add(id);
    }
  }

  if (allDisjoint && tasks.length > 1) {
    return Promise.all(
      tasks.map(async (t) => ({
        role: t.role,
        ...(await runSubagent({ role: t.role, task: t.task, parentState, baseConfig })),
      }))
    );
  }

  const results: Array<{ role: string; ok: boolean; report: string }> = [];
  for (const t of tasks) {
    const res = await runSubagent({ role: t.role, task: t.task, parentState, baseConfig });
    results.push({ role: t.role, ...res });
  }
  return results;
}
