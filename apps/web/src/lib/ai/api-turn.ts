import { streamText, stepCountIs, jsonSchema, type ModelMessage, type ToolSet } from "ai";
import { z } from "zod";
import type {
  AgentClarification,
  AgentStep,
  AspectRatio,
  EngineCommand,
  TimelineClip,
  TimelineTrack,
} from "@/types/editor";
import type { UserSettings } from "@/types/models";
import { createAiSdkLanguageModel } from "./model-factory";
import {
  CORE_TOOL_NAMES,
  chooseToolExposure,
  createAgentToolCatalog,
  oneLineDescription,
  searchToolsByQuery,
} from "./tool-activation";
import { AGENT_CORE_SYSTEM_PROMPT, AGENT_STEP_BUDGET } from "../intelligence/agent/prompts";
import {
  computeTimelineDiff,
  createInitialAgentState,
  formatWorkspaceSummary,
  type LibraryKindCount,
} from "../intelligence/agent/context-manager";
import type { AgentContextState, AgentToolResult } from "../intelligence/agent/types";
import { resolveModelCapabilities } from "../intelligence/model-capabilities";
import type { ResourceRegistry } from "../intelligence/resource-registry";
import type { SkillRegistry } from "../intelligence/skills/skill-registry";
import { LIBRARY_KINDS, listLibrary } from "../library/library-registry";
import type { CaptionCue } from "../captions-engine";

/** Model steps per run. Each step is one model call plus the tools it called. */
export const MAX_AGENT_STEPS = AGENT_STEP_BUDGET;
/** From this many remaining steps on, the model is told to verify and finish. */
export const FINAL_STEPS_WARNING = 3;

/** Control tools that end the run after the step that called them. */
const RUN_ENDING_TOOLS = new Set(["ask_user", "finish"]);

export interface ApiTurnInput {
  prompt: string;
  chatHistory?: Array<{ role: "user" | "assistant"; text: string }>;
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
  /** Editor caption track state, so caption tools can read and replace it. */
  captionCues?: CaptionCue[];
  captionStyleId?: string;
}

function formatToolStepLabel(toolName: string, phase: "running" | "done" | "error"): string {
  const shortLabels: Record<string, [string, string]> = {
    inspect_timeline: ["Scanning timeline", "Scanned timeline"],
    get_timeline: ["Scanning timeline", "Scanned timeline"],
    get_timeline_state: ["Scanning timeline", "Scanned timeline"],
    get_clip: ["Scanning clip", "Scanned clip"],
    get_project_summary: ["Scanning project", "Scanned project"],
    list_media: ["Scanning media", "Scanned media"],
    get_audio_stats: ["Scanning audio", "Scanned audio"],
    transcribe: ["Transcribing audio", "Transcribed audio"],
    sample_frames: ["Scanning frames", "Scanned frames"],
    inspect_frame: ["Scanning frame", "Scanned frame"],
    inspect_bundle: ["Scanning .loupe bundle", "Scanned .loupe bundle"],
    source_print: ["Reading timeline.tsx", "Read timeline.tsx (.loupe)"],
    source_apply: ["Editing timeline.tsx", "Edited timeline.tsx (.loupe)"],
    verify_timeline: ["Verifying timeline", "Verified timeline"],
    qc_report: ["Verifying timeline", "Verified timeline"],
    search_resources: ["Searching library", "Searched library"],
    list_resources: ["Scanning library", "Scanned library"],
    apply_color_grade: ["Applying color grade", "Applied color grade"],
    apply_color_grade_batch: ["Applying color grade", "Applied color grade"],
    add_text_or_caption: ["Adding text", "Added text"],
    add_captions: ["Adding captions", "Added captions"],
    auto_captions: ["Adding captions", "Added captions"],
    apply_motion_overlays: ["Adding motion", "Added motion"],
    vlog_pacing_pass: ["Pacing timeline", "Paced timeline"],
    cut_silence: ["Trimming silences", "Trimmed silences"],
    split: ["Splitting clip", "Split clip"],
    split_clip: ["Splitting clip", "Split clip"],
    ripple_delete_range: ["Trimming range", "Trimmed range"],
    ask_user: ["Preparing question", "Asked follow-up"],
    find_tools: ["Scanning tools", "Loaded tools"],
  };
  const pair = shortLabels[toolName];
  if (pair) {
    return phase === "error" ? `Failed ${toolName}` : phase === "running" ? pair[0] : pair[1];
  }
  const clean = toolName.replace(/_/g, " ");
  return phase === "error"
    ? `Failed ${clean}`
    : phase === "running"
      ? `Running ${clean}`
      : `Applied ${clean}`;
}

/**
 * Mutating tools that do not report a timeline diff themselves get one here,
 * so every edit result tells the model what actually changed.
 */
export function withPostEditDiff(
  res: AgentToolResult,
  before: Pick<AgentContextState, "clips" | "aspectRatio" | "captionCues" | "captionStyleId">,
  state: AgentContextState
): AgentToolResult {
  const aspectChanged = before.aspectRatio !== state.aspectRatio;
  const captionsChanged =
    before.captionCues !== state.captionCues || before.captionStyleId !== state.captionStyleId;
  const changed =
    res.mutated || (res.commandsApplied?.length ?? 0) > 0 || before.clips !== state.clips || aspectChanged || captionsChanged;
  if (!res.ok || !changed || res.text.includes("Timeline diff")) return res;
  const lines = [computeTimelineDiff(before.clips, state.clips, state)];
  if (aspectChanged) lines.push(`Project aspect ${before.aspectRatio} -> ${state.aspectRatio}`);
  if (captionsChanged) {
    lines.push(`Captions now: ${state.captionCues?.length ?? 0} cues, style ${state.captionStyleId || "default"}`);
  }
  return { ...res, text: `${res.text}\n${lines.join("\n")}` };
}

function countLibraryByKind(): LibraryKindCount[] {
  try {
    return LIBRARY_KINDS.map((kind) => {
      const entries = listLibrary(kind);
      return { kind, total: entries.length, custom: entries.filter((e) => e.source !== "builtin").length };
    });
  } catch {
    return [];
  }
}

function stepBudgetNotice(stepsLeft: number): string {
  const plural = stepsLeft === 1 ? "step" : "steps";
  return `STEP BUDGET: ${stepsLeft} ${plural} left (including this one). Make no new edits unless one is needed to fix a problem. Verify the result now (verify_timeline) and then give your final report.`;
}

export interface ApiTurnOutput {
  explanation: string;
  aspectRatio?: AspectRatio | null;
  commands: EngineCommand[];
  updatedClips?: TimelineClip[];
  providerUsed: string;
  modelUsed: string;
  steps: AgentStep[];
  requiresClarification?: boolean;
  clarification?: AgentClarification;
  /** Present only when a caption tool replaced the input cues. */
  captionCues?: CaptionCue[];
  /** Present only when a caption tool changed the input style. */
  captionStyleId?: string;
}

function formatStreamError(err: unknown): string {
  if (typeof err === "string" && err.trim()) return err.trim();
  const e = err as Record<string, any> | null | undefined;
  if (!e || typeof e !== "object") return "AI SDK stream error";

  const parts: string[] = [];
  const msg = typeof e.message === "string" ? e.message.trim() : "";
  const status = typeof e.statusCode === "number" ? `HTTP ${e.statusCode}` : "";
  const causeMsg =
    e.cause instanceof Error
      ? e.cause.message.trim()
      : typeof e.cause === "string"
        ? e.cause.trim()
        : "";
  const body = typeof e.responseBody === "string" ? e.responseBody.trim() : "";

  if (msg) parts.push(msg);
  else if (typeof e.name === "string" && e.name.trim()) parts.push(e.name.trim());

  if (status && !msg.includes(String(e.statusCode))) parts.push(status);
  if (causeMsg && !msg.includes(causeMsg)) parts.push(causeMsg);
  if (body) parts.push(body.slice(0, 300));

  return parts.join(" — ") || "AI SDK stream error";
}

function safeLogPreview(val: unknown, max = 300): string {
  try {
    if (typeof val === "string") {
      return val.length > max ? `${val.slice(0, max)}… (${val.length} chars)` : val;
    }
    const str = JSON.stringify(val, (_k, v) => {
      if (typeof v === "string" && v.startsWith("data:image/")) {
        return `<dataUrl:${v.length} chars>`;
      }
      return v;
    });
    if (!str) return String(val);
    return str.length > max ? `${str.slice(0, max)}… (${str.length} chars)` : str;
  } catch {
    return String(val);
  }
}

export async function runAiSdkTurn(input: ApiTurnInput): Promise<ApiTurnOutput> {
  const turnStartMs = Date.now();
  const { model, providerId, modelId } = createAiSdkLanguageModel(input.settings);

  const catalog = createAgentToolCatalog();
  const exposure = chooseToolExposure(resolveModelCapabilities(input.settings));
  const discoveredTools = new Set<string>();

  const agentCtx = createInitialAgentState({
    clips: input.clips,
    tracks: input.tracks,
    currentTime: input.currentTime,
    selectedClipId: input.selectedClipId,
    selectedClipIds: input.selectedClipIds ? [...input.selectedClipIds] : undefined,
    aspectRatio: input.aspectRatio,
    timelineVersion: input.timelineVersion,
    projectId: input.projectId,
    projectName: input.projectName,
    registry: input.registry,
    skillRegistry: input.skillRegistry,
    captureFrame: input.captureFrame,
    captionCues: input.captionCues,
    captionStyleId: input.captionStyleId,
  });

  const collectedCommands: EngineCommand[] = [];
  let updatedAspectRatio: AspectRatio | null = null;
  let sourceApplied = false;
  const steps: AgentStep[] = [];
  const emit = (step: AgentStep) => {
    const idx = steps.findIndex((s) => s.id === step.id);
    if (idx >= 0) {
      steps[idx] = step;
    } else if (
      step.label.startsWith("Scanned ") &&
      steps.some((s) => s.label === step.label)
    ) {
      return;
    } else {
      steps.push(step);
    }
    input.onStep?.(step);
  };

  const tools: ToolSet = {
    find_tools: {
      description:
        "Search the full editor tool catalog by what you want to do (e.g. 'glow effect', 'slow motion', 'beat sync cuts', 'captions style'). Returns matching tool names with one-line descriptions. Matching tools become callable from your next step.",
      inputSchema: z.object({
        query: z.string().describe("What you want to do, in a few words"),
        limit: z.number().int().min(1).max(12).optional().describe("Max tools to return (default 8)"),
      }),
      execute: async ({ query, limit }: { query: string; limit?: number }) => {
        const matches = searchToolsByQuery(query, catalog, limit ?? 8);
        for (const m of matches) discoveredTools.add(m.name);
        console.info("[AI Turn] find_tools:", {
          query,
          limit: limit ?? 8,
          matches: matches.map((m) => m.name),
        });
        return {
          tools: matches.map((m) => ({ name: m.name, description: oneLineDescription(m.description) })),
          note:
            matches.length > 0
              ? "These tools are callable from your next step."
              : "No tools matched. Try other words: an effect, an action, or a media type.",
        };
      },
    },
  };

  for (const t of catalog) {
    tools[t.name] = {
      description: t.description,
      inputSchema: jsonSchema((t.jsonSchema as any) || { type: "object", properties: {} }),
      execute: async (rawArgs: Record<string, unknown>) => {
        const t0 = Date.now();
        console.info("[AI Turn] tool execute start:", {
          tool: t.name,
          args: safeLogPreview(rawArgs, 400),
        });
        const parsed = t.parseArgs(rawArgs);
        if (!parsed.ok) {
          console.warn("[AI Turn] tool parseArgs failed:", {
            tool: t.name,
            error: parsed.error,
            rawArgs: safeLogPreview(rawArgs, 300),
          });
          return { ok: false, text: parsed.error };
        }
        const before = {
          clips: agentCtx.clips,
          aspectRatio: agentCtx.aspectRatio,
          captionCues: agentCtx.captionCues,
          captionStyleId: agentCtx.captionStyleId,
        };
        const res = withPostEditDiff(await t.execute(parsed.data, agentCtx), before, agentCtx);
        if (t.name === "source_apply" && res?.ok) {
          sourceApplied = true;
        }
        if (Array.isArray(res?.commandsApplied)) {
          collectedCommands.push(...res.commandsApplied);
        }
        if (agentCtx.aspectRatio !== input.aspectRatio) {
          updatedAspectRatio = agentCtx.aspectRatio;
        }
        const rawText = res.text || "";
        const cappedText =
          rawText.length > 24000
            ? `${rawText.slice(0, 24000)}\n...[truncated ${rawText.length - 24000} chars]`
            : rawText;
        const modelImages = (res.images || []).slice(0, 4).map((img) => ({
          dataUrl: img.dataUrl,
          mimeType: img.mimeType,
        }));
        let droppedDataChars = 0;
        if (res.data) {
          try {
            droppedDataChars = JSON.stringify(res.data).length;
          } catch {
            droppedDataChars = -1;
          }
        }
        console.info("[AI Turn] tool execute done:", {
          tool: t.name,
          ok: res.ok,
          durationMs: Date.now() - t0,
          commandsApplied: res.commandsApplied?.length ?? 0,
          rawTextChars: rawText.length,
          sentTextChars: cappedText.length,
          droppedDataChars,
          imageCount: res.images?.length ?? 0,
          text: safeLogPreview(cappedText, 400),
        });
        return {
          ok: res.ok,
          text: cappedText,
          ...(modelImages.length > 0 ? { _images: modelImages } : {}),
        };
      },
      toModelOutput: ({ output }: { output: any }) => {
        const imgs = Array.isArray(output?._images) ? output._images : [];
        if (imgs.length > 0) {
          return {
            type: "content" as const,
            value: [
              { type: "text" as const, text: String(output?.text ?? "") },
              ...imgs.map((img: { dataUrl: string; mimeType: string }) => ({
                type: "file" as const,
                data: { type: "data" as const, data: img.dataUrl.split(",")[1] || "" },
                mediaType: img.mimeType || "image/jpeg",
              })),
            ],
          };
        }
        return {
          type: "text" as const,
          value: String(output?.text ?? ""),
        };
      },
    };
  }

  const activeToolNames = (): string[] | undefined =>
    exposure === "all" ? undefined : ["find_tools", ...CORE_TOOL_NAMES, ...discoveredTools];

  const userContent: Array<
    | { type: "text"; text: string }
    | { type: "image"; image: string }
  > = [{ type: "text", text: input.prompt }];

  if (input.images && input.images.length > 0) {
    for (const img of input.images) {
      userContent.push({ type: "image", image: img.dataUrl });
    }
  }

  const historyMessages: ModelMessage[] = (input.chatHistory ?? [])
    .filter((m) => m.text && m.text.trim().length > 0)
    .slice(-6)
    .map((m) => ({
      role: m.role,
      content: m.text,
    }));

  const messages: ModelMessage[] = [
    ...historyMessages,
    {
      role: "user",
      content: userContent as any,
    },
  ];

  // Playbooks stay out of the prompt; the model loads relevant ones with load_skill.
  const matchedSkills = input.skillRegistry.matchSkills(input.prompt).slice(0, 3);
  const matchedLine =
    matchedSkills.length > 0
      ? `Suggested skills for this request (call load_skill first): ${matchedSkills
          .map((s) => `${s.id} — ${s.description}`)
          .join(" | ")}`
      : "";
  const skillNames = input.skillRegistry.getAll().map((s) => s.id);
  const workspace = formatWorkspaceSummary(agentCtx, countLibraryByKind());
  const systemPrompt = [
    AGENT_CORE_SYSTEM_PROMPT,
    `# Workspace\n${workspace}`,
    matchedLine,
    `Skills (load_skill <id> for a playbook): ${skillNames.join(", ") || "none"}`,
    exposure === "core"
      ? `Tools: you see a core set. Call find_tools to reach the other ${catalog.length - CORE_TOOL_NAMES.length} (effects, motion, color, audio, captions, speed, reframe, macros).`
      : `Tools: all ${catalog.length} editor tools are available.`,
  ]
    .filter(Boolean)
    .join("\n\n");

  const initialActive = activeToolNames();
  const initialToolNames = initialActive ?? Object.keys(tools);
  const initialToolSchemasChars = initialToolNames.reduce((sum, name) => {
    const def = tools[name] as any;
    try {
      return sum + JSON.stringify(def?.inputSchema?.jsonSchema ?? def?.inputSchema ?? {}).length + (def?.description?.length ?? 0);
    } catch {
      return sum;
    }
  }, 0);
  const messagesChars = messages.reduce((sum, m) => {
    try {
      return sum + JSON.stringify(m.content).length;
    } catch {
      return sum;
    }
  }, 0);
  const estimatedInputTokens = Math.ceil((systemPrompt.length + messagesChars + initialToolSchemasChars) / 4);

  console.info("[AI Turn] start:", {
    providerId,
    modelId,
    exposure,
    prompt: safeLogPreview(input.prompt, 250),
    historyCount: historyMessages.length,
    historyPreview: historyMessages.map((m) => `${m.role}: ${safeLogPreview(m.content, 60)}`),
    clipsCount: input.clips.length,
    selectedClipId: input.selectedClipId ?? null,
    payloadSizes: {
      systemPromptChars: systemPrompt.length,
      messagesCount: messages.length,
      messagesChars,
      activeToolsCount: initialToolNames.length,
      toolSchemasChars: initialToolSchemasChars,
      estimatedInputTokens,
    },
  });

  const timeoutSignal = AbortSignal.timeout(300000);
  const combinedSignal = input.signal
    ? AbortSignal.any([input.signal, timeoutSignal])
    : timeoutSignal;

  const result = streamText({
    model,
    system: systemPrompt,
    messages,
    tools,
    activeTools: initialActive,
    prepareStep: ({ stepNumber, messages: stepMessages }) => {
      const stepsLeft = MAX_AGENT_STEPS - stepNumber;
      const active = activeToolNames();
      let stepMsgsChars = 0;
      const perRoleChars: Record<string, number> = {};
      for (const m of stepMessages ?? []) {
        let len = 0;
        try {
          len = JSON.stringify(m.content).length;
        } catch {
          len = 0;
        }
        stepMsgsChars += len;
        perRoleChars[m.role] = (perRoleChars[m.role] ?? 0) + len;
      }
      console.info("[AI Turn] prepareStep (sending to model):", {
        stepNumber,
        stepsLeft,
        activeToolsCount: active ? active.length : Object.keys(tools).length,
        stepMessagesCount: stepMessages?.length ?? 0,
        stepMessagesChars: stepMsgsChars,
        perRoleChars,
        estimatedStepTokens: Math.ceil((systemPrompt.length + stepMsgsChars) / 4),
      });
      return {
        activeTools: active,
        ...(stepsLeft <= FINAL_STEPS_WARNING
          ? { instructions: `${systemPrompt}\n\n${stepBudgetNotice(stepsLeft)}` }
          : {}),
      };
    },
    stopWhen: [
      stepCountIs(MAX_AGENT_STEPS),
      ({ steps: sdkSteps }) =>
        sdkSteps.some((s) => s.toolCalls?.some((tc) => RUN_ENDING_TOOLS.has(tc.toolName))),
    ],
    temperature: input.settings.temperature ?? 0.2,
    abortSignal: combinedSignal,
  });

  let reasoningBuffer = "";
  let stepSeq = 0;
  let fullText = "";

  const toolArgsByCallId = new Map<string, string>();

  for await (const part of result.fullStream) {
    if (part.type === "reasoning-delta") {
      reasoningBuffer += part.text;
      if (reasoningBuffer.trim()) {
        emit({
          id: "ai_sdk_reasoning",
          kind: "plan",
          label: `Thinking: ${reasoningBuffer.trim().slice(0, 140)}`,
          detail: reasoningBuffer.trim(),
          status: "running",
        });
      }
    } else if (part.type === "tool-call") {
      stepSeq += 1;
      const callId = part.toolCallId || String(stepSeq);
      const argsPreview = safeLogPreview((part as any).input ?? (part as any).args, 400);
      toolArgsByCallId.set(callId, argsPreview);
      console.info("[AI Turn] stream tool-call:", {
        stepSeq,
        toolName: part.toolName,
        toolCallId: callId,
        args: argsPreview,
      });
      emit({
        id: `tool_${callId}`,
        kind: "mcp",
        label: formatToolStepLabel(part.toolName, "running"),
        detail: `args: ${argsPreview}`,
        mcpTool: part.toolName,
        status: "running",
      });
    } else if (part.type === "tool-result") {
      const callId = part.toolCallId || String(stepSeq);
      const outPreview = safeLogPreview((part as any).output ?? (part as any).result, 500);
      const prevArgs = toolArgsByCallId.get(callId);
      console.info("[AI Turn] stream tool-result:", {
        toolName: part.toolName,
        toolCallId: callId,
        output: outPreview,
      });
      emit({
        id: `tool_${callId}`,
        kind: "mcp",
        label: formatToolStepLabel(part.toolName, "done"),
        detail: prevArgs ? `args: ${prevArgs}\nresult: ${outPreview}` : `result: ${outPreview}`,
        mcpTool: part.toolName,
        status: "done",
      });
    } else if (part.type === "tool-error") {
      const callId = part.toolCallId || String(stepSeq);
      const errText = String((part as any).error || "Tool execution failed");
      console.error("[AI Turn] stream tool-error:", {
        toolName: part.toolName,
        toolCallId: callId,
        error: errText,
      });
      emit({
        id: `tool_${callId}`,
        kind: "mcp",
        label: formatToolStepLabel(part.toolName, "error"),
        detail: errText,
        mcpTool: part.toolName,
        status: "error",
      });
    } else if (part.type === "text-delta") {
      fullText += part.text;
    } else if (part.type === "error") {
      console.error("[AI Turn] stream error:", {
        error: part.error,
        formatted: formatStreamError(part.error),
      });
      throw new Error(formatStreamError(part.error));
    }
  }

  if (reasoningBuffer.trim()) {
    emit({
      id: "ai_sdk_reasoning",
      kind: "plan",
      label: `Thinking: ${reasoningBuffer.trim().slice(0, 140)}`,
      detail: reasoningBuffer.trim(),
      status: "done",
    });
  }

  // The final report is the last step's text; earlier steps hold narration.
  const sdkSteps = await result.steps;
  const lastStep = sdkSteps[sdkSteps.length - 1];
  const lastStepText = (lastStep?.text ?? "").trim();
  const stoppedAtLimit =
    sdkSteps.length >= MAX_AGENT_STEPS &&
    (lastStep?.toolCalls?.length ?? 0) > 0 &&
    !lastStep.toolCalls.some((tc) => RUN_ENDING_TOOLS.has(tc.toolName));
  const report = agentCtx.finishedSummary?.trim() || lastStepText || fullText.trim();
  const finalText = stoppedAtLimit
    ? `${report ? `${report}\n\n` : ""}Stopped at the ${MAX_AGENT_STEPS}-step limit before finishing; the edits made so far are included. Ask me to continue if anything is missing.`
    : report;

  console.info("[AI Turn] finished:", {
    providerId,
    modelId,
    durationMs: Date.now() - turnStartMs,
    totalSdkSteps: sdkSteps.length,
    stoppedAtLimit,
    finishReason: lastStep?.finishReason,
    collectedCommands: collectedCommands.length,
    pendingQuestion: Boolean(agentCtx.pendingQuestion),
    finalText: safeLogPreview(finalText, 300),
  });

  const captionChanges = {
    ...(agentCtx.captionCues !== input.captionCues ? { captionCues: agentCtx.captionCues } : {}),
    ...(agentCtx.captionStyleId !== input.captionStyleId ? { captionStyleId: agentCtx.captionStyleId } : {}),
  };

  if (agentCtx.pendingQuestion) {
    const clarification: AgentClarification = {
      question: agentCtx.pendingQuestion.question,
      options: agentCtx.pendingQuestion.options,
      allowCustomInput: true,
      pendingPrompt: input.prompt,
    };
    return {
      explanation: lastStepText || clarification.question,
      aspectRatio: updatedAspectRatio,
      commands: collectedCommands,
      ...(sourceApplied ? { updatedClips: agentCtx.clips } : {}),
      providerUsed: providerId,
      modelUsed: modelId,
      steps,
      requiresClarification: true,
      clarification,
      ...captionChanges,
    };
  }

  return {
    explanation: finalText || "Completed.",
    aspectRatio: updatedAspectRatio,
    commands: collectedCommands,
    ...(sourceApplied ? { updatedClips: agentCtx.clips } : {}),
    ...captionChanges,
    providerUsed: providerId,
    modelUsed: modelId,
    steps,
  };
}
