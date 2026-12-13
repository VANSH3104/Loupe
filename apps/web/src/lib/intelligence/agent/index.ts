import type { AspectRatio, EngineCommand, TimelineClip, TimelineTrack, AgentStep } from "@/types/editor";
import type { UserSettings } from "@/types/models";
import { resolveModelCapabilities } from "../model-capabilities";
import type { ResourceRegistry } from "../resource-registry";
import type { SkillRegistry } from "../skills/skill-registry";
import { createInitialAgentState } from "./context-manager";
import { createAgentToolRegistry } from "./tools";
import { createMacroTools } from "./macro-tools";
import { runAgentLoop, getRecentAgentRunLogs } from "./loop";
import { runSubagent, type SubagentRole } from "./subagents";
import { resolveAgentTier, type AgentRunLog, type AgentToolImage, type ModelTurnCaller } from "./types";

/**
 * Feature flag for Agent V2 (default ON; set localStorage "loupe_ai_agent_v2" = "false" to disable).
 */
export function isAgentV2Enabled(): boolean {
  try {
    if (typeof localStorage !== "undefined") {
      const val = localStorage.getItem("loupe_ai_agent_v2");
      if (val === "false" || val === "0") return false;
    }
  } catch {
    // ignore storage errors
  }
  return true;
}

export interface RunAgentV2Input {
  prompt: string;
  clips: TimelineClip[];
  tracks: TimelineTrack[];
  currentTime: number;
  selectedClipId?: string | null;
  selectedClipIds?: string[];
  aspectRatio: AspectRatio;
  timelineVersion: number;
  projectId?: string;
  projectName?: string;
  settings: Partial<UserSettings>;
  registry: ResourceRegistry;
  skillRegistry: SkillRegistry;
  signal?: AbortSignal;
  onStep?: (step: AgentStep) => void;
  captureFrame?: (time?: number) => Promise<{ dataUrl?: string }>;
  images?: AgentToolImage[];
  customTurnCaller?: ModelTurnCaller;
}

export interface RunAgentV2Result {
  explanation: string;
  commands: EngineCommand[];
  aspectRatio: AspectRatio | null;
  steps: AgentStep[];
  runLog: AgentRunLog;
  requiresClarification?: boolean;
  clarificationOptions?: Array<{ id: string; label: string; value: string }>;
  providerUsed: string;
  modelUsed: string;
  usedFallback: boolean;
}

export async function runAgentV2(input: RunAgentV2Input): Promise<RunAgentV2Result> {
  const caps = resolveModelCapabilities(input.settings);
  const tier = resolveAgentTier(caps);
  const provider = caps.provider;
  const model = caps.modelId;

  const state = createInitialAgentState({
    projectId: input.projectId,
    projectName: input.projectName,
    aspectRatio: input.aspectRatio,
    currentTime: input.currentTime,
    selectedClipId: input.selectedClipId,
    selectedClipIds: input.selectedClipIds,
    tracks: input.tracks,
    clips: input.clips,
    timelineVersion: input.timelineVersion,
    registry: input.registry,
    skillRegistry: input.skillRegistry,
    modelCapabilities: caps,
    captureFrame: input.captureFrame,
    spawnSubagent: async ({ role, task, context }) =>
      runSubagent({
        role: role as SubagentRole,
        task,
        context,
        parentState: state,
        baseConfig: {
          provider,
          model,
          apiKey: input.settings.apiKey,
          ollamaEndpoint: input.settings.ollamaEndpoint,
          customEndpoint: input.settings.customEndpoint,
          signal: input.signal,
          customTurnCaller: input.customTurnCaller,
        },
      }),
  });

  const tools = [...createAgentToolRegistry(), ...createMacroTools()];
  const result = await runAgentLoop(
    {
      prompt: input.prompt,
      state,
      tier,
      provider,
      model,
      apiKey: input.settings.apiKey,
      ollamaEndpoint: input.settings.ollamaEndpoint,
      customEndpoint: input.settings.customEndpoint,
      signal: input.signal,
      onStep: input.onStep,
      images: input.images,
      customTurnCaller: input.customTurnCaller,
    },
    tools
  );

  return {
    explanation: result.explanation,
    commands: state.appliedCommands,
    aspectRatio: state.aspectRatio !== input.aspectRatio ? state.aspectRatio : null,
    steps: result.steps,
    runLog: result.runLog,
    requiresClarification: Boolean(state.pendingQuestion),
    clarificationOptions: state.pendingQuestion?.options,
    providerUsed: provider,
    modelUsed: model,
    usedFallback: result.usedFallback,
  };
}

export { getRecentAgentRunLogs };
