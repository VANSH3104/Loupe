import type {
  AgentClarification,
  AgentStep,
  AspectRatio,
  EngineCommand,
  RunRecoverySummary,
  TimelineClip,
  TimelineTrack,
} from "@/types/editor";
import type { UserSettings } from "@/types/models";
import {
  acceptanceInstructions,
  createAcceptanceLoop,
  decideAcceptanceAfterTurn,
  recordAcceptedTool,
  type ToolEffect,
} from "./acceptance-loop";
import { runAiSdkTurn } from "./api-turn";
import { defaultRunRecoveryStore } from "./run-recovery";
import type { CaptionCue } from "../captions-engine";
import { executeValidatedBatch } from "../intelligence/timeline-transaction";
import type { SkillRegistry } from "../intelligence/skills/skill-registry";
import type { ResourceRegistry } from "../intelligence/resource-registry";

export interface UnifiedExecutorInput {
  prompt: string;
  chatHistory?: Array<{ role: "user" | "assistant"; text: string }>;
  continueRunId?: string;
  clips: TimelineClip[];
  tracks: TimelineTrack[];
  currentTime: number;
  selectedClipId?: string | null;
  selectedClipIds?: readonly string[];
  aspectRatio: AspectRatio;
  timelineVersion: number;
  projectId?: string;
  projectName?: string;
  settings: UserSettings;
  registry: ResourceRegistry;
  skillRegistry: SkillRegistry;
  signal?: AbortSignal;
  onStep?: (step: AgentStep) => void;
  captureFrame?: (time?: number) => Promise<{ dataUrl?: string }>;
  images?: Array<{ label: string; dataUrl: string }>;
  captionCues?: CaptionCue[];
  captionStyleId?: string;
}

export interface UnifiedExecutorResult {
  explanation: string;
  aspectRatio?: AspectRatio | null;
  commands: EngineCommand[];
  updatedClips?: TimelineClip[];
  providerUsed: string;
  modelUsed: string;
  isFallback: boolean;
  steps: AgentStep[];
  runRecovery?: RunRecoverySummary;
  requiresClarification?: boolean;
  clarification?: AgentClarification;
  /** Present only when the agent replaced the editor's caption cues. */
  captionCues?: CaptionCue[];
  /** Present only when the agent changed the editor's caption style. */
  captionStyleId?: string;
}

const READ_ONLY_TOOLS = new Set([
  "find_tools",
  "load_skill",
  "inspect_bundle",
  "source_print",
  "verify_timeline",
  "inspect_frame",
  "get_timeline_state",
  "review_timeline",
  "get_edit_session",
  "list_agent_tools",
  "inspect_timeline",
  "sample_frames",
]);

function classifyToolEffect(toolLabel: string): ToolEffect {
  if (
    toolLabel.startsWith("Scanned ") ||
    toolLabel.startsWith("Scanning ") ||
    toolLabel.startsWith("Verified ") ||
    toolLabel.startsWith("Verifying ") ||
    toolLabel.startsWith("Loaded ")
  ) {
    return "read";
  }
  return READ_ONLY_TOOLS.has(toolLabel) ? "read" : "mutate";
}

export async function executeUnifiedAgentRun(
  input: UnifiedExecutorInput
): Promise<UnifiedExecutorResult> {
  const projectKey = input.projectId || "default_project";
  const backendLabel = input.settings.aiProvider || "openai";

  const recoveryRun = defaultRunRecoveryStore.startOrContinueRun({
    projectId: projectKey,
    backend: backendLabel,
    prompt: input.prompt,
    continueRunId: input.continueRunId,
  });

  const acceptanceEnabled = Boolean(input.settings.autonomousAcceptance);
  console.info("[AI Executor] start:", {
    runId: recoveryRun.runId,
    backend: backendLabel,
    model: input.settings.modelName || "default",
    customEndpoint: input.settings.customEndpoint || null,
    acceptanceEnabled,
    clipsCount: input.clips.length,
    historyCount: input.chatHistory?.length ?? 0,
    prompt: input.prompt.slice(0, 200),
  });
  let acceptance = createAcceptanceLoop(
    acceptanceEnabled,
    input.settings.maxAcceptanceIterations ?? 1
  );

  const steps: AgentStep[] = [];
  const pushStep = (step: AgentStep) => {
    const idx = steps.findIndex((s) => s.id === step.id);
    if (idx >= 0) steps[idx] = step;
    else steps.push(step);

    if (step.kind === "mcp" && step.status === "done") {
      const toolName = step.label.replace(/^(Running|Completed)\s+/, "");
      defaultRunRecoveryStore.recordConfirmedTool(recoveryRun.runId, toolName);
      acceptance = recordAcceptedTool(acceptance, classifyToolEffect(toolName));
    }
    input.onStep?.(step);
  };

  try {
    let currentPrompt = `${input.prompt}${acceptanceInstructions(acceptanceEnabled)}`;
    let latestExplanation = "";
    let latestAspectRatio: AspectRatio | null | undefined = null;
    let latestUpdatedClips: TimelineClip[] | undefined;
    let latestCaptionCues: CaptionCue[] | undefined;
    let latestCaptionStyleId: string | undefined;
    const captionChanges = () => ({
      ...(latestCaptionCues ? { captionCues: latestCaptionCues } : {}),
      ...(latestCaptionStyleId !== undefined ? { captionStyleId: latestCaptionStyleId } : {}),
    });
    const allCommands: EngineCommand[] = [];
    let providerUsed = backendLabel;
    let modelUsed = input.settings.modelName || "gpt-4o";
    let currentClips = input.clips;
    let currentAspectRatio: AspectRatio = input.aspectRatio;
    let currentTimelineVersion = input.timelineVersion;
    let currentCaptionCues = input.captionCues;
    let currentCaptionStyleId = input.captionStyleId;

    while (true) {
      const turn = await runAiSdkTurn({
        prompt: currentPrompt,
        chatHistory: input.chatHistory,
        clips: currentClips,
        tracks: input.tracks,
        currentTime: input.currentTime,
        selectedClipId: input.selectedClipId,
        selectedClipIds: input.selectedClipIds,
        aspectRatio: currentAspectRatio,
        timelineVersion: currentTimelineVersion,
        projectId: projectKey,
        projectName: input.projectName,
        settings: input.settings,
        registry: input.registry,
        skillRegistry: input.skillRegistry,
        signal: input.signal,
        onStep: pushStep,
        captureFrame: input.captureFrame,
        images: input.images,
        captionCues: currentCaptionCues,
        captionStyleId: currentCaptionStyleId,
      });

      latestExplanation = turn.explanation;
      providerUsed = turn.providerUsed;
      modelUsed = turn.modelUsed;
      if (turn.aspectRatio) {
        latestAspectRatio = turn.aspectRatio;
        currentAspectRatio = turn.aspectRatio;
      }
      if (turn.updatedClips) {
        latestUpdatedClips = turn.updatedClips;
        currentClips = turn.updatedClips;
        currentTimelineVersion += 1;
      } else if (turn.commands.length > 0) {
        const batch = executeValidatedBatch(
          {
            batchId: `exec_${Date.now()}`,
            timelineVersion: currentTimelineVersion,
            commands: turn.commands,
            explanation: turn.explanation,
            reversibility: "reversible_timeline",
          },
          currentClips,
          input.currentTime,
          input.selectedClipId,
          currentTimelineVersion,
          input.registry
        );
        if (batch.committed) {
          currentClips = batch.updatedClips;
          currentTimelineVersion += 1;
        }
      }
      if (turn.commands.length > 0) allCommands.push(...turn.commands);
      if (turn.captionCues) {
        latestCaptionCues = turn.captionCues;
        currentCaptionCues = turn.captionCues;
      }
      if (turn.captionStyleId !== undefined) {
        latestCaptionStyleId = turn.captionStyleId;
        currentCaptionStyleId = turn.captionStyleId;
      }

      if (turn.requiresClarification && turn.clarification) {
        defaultRunRecoveryStore.completeRun(recoveryRun.runId);
        return {
          explanation: latestExplanation,
          aspectRatio: latestAspectRatio,
          commands: allCommands,
          providerUsed,
          modelUsed,
          isFallback: false,
          steps,
          requiresClarification: true,
          clarification: turn.clarification,
          ...captionChanges(),
        };
      }

      const decision = decideAcceptanceAfterTurn(acceptance);
      acceptance = decision.state;
      console.info("[AI Executor] turn complete:", {
        runId: recoveryRun.runId,
        providerUsed,
        modelUsed,
        commandsCount: turn.commands.length,
        stepsCount: turn.steps.length,
        decision: decision.action,
        explanation: turn.explanation.slice(0, 200),
      });

      if (decision.action === "finish") {
        defaultRunRecoveryStore.completeRun(recoveryRun.runId);
        return {
          explanation: latestExplanation,
          aspectRatio: latestAspectRatio,
          commands: allCommands,
          ...(latestUpdatedClips ? { updatedClips: latestUpdatedClips } : {}),
          ...captionChanges(),
          providerUsed,
          modelUsed,
          isFallback: false,
          steps,
        };
      }

      if (decision.action === "fail") {
        defaultRunRecoveryStore.completeRun(recoveryRun.runId);
        return {
          explanation: latestExplanation,
          aspectRatio: latestAspectRatio,
          commands: allCommands,
          ...(latestUpdatedClips ? { updatedClips: latestUpdatedClips } : {}),
          ...captionChanges(),
          providerUsed,
          modelUsed,
          isFallback: false,
          steps,
        };
      }

      currentPrompt = decision.prompt;
    }
  } catch (err: any) {
    const errMsg = err?.message || "Vercel AI SDK execution failed.";
    console.error("[AI Executor] error:", {
      runId: recoveryRun.runId,
      backend: backendLabel,
      model: input.settings.modelName || "default",
      errMsg,
      err,
    });
    const paused = defaultRunRecoveryStore.pauseRun(recoveryRun.runId, errMsg);
    pushStep({
      id: `ai_err_${Date.now()}`,
      kind: "verify",
      label: `AI SDK error: ${errMsg}`,
      status: "error",
      startedAt: Date.now(),
      endedAt: Date.now(),
    });
    return {
      explanation: errMsg,
      commands: [],
      providerUsed: backendLabel,
      modelUsed: input.settings.modelName || "default",
      isFallback: true,
      steps,
      runRecovery: paused ? defaultRunRecoveryStore.toSummary(paused) : undefined,
    };
  }
}
