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
import { selectActiveToolNames, searchToolsByQuery } from "./tool-activation";
import { createAgentToolRegistry } from "../intelligence/agent/tools";
import { createMacroTools } from "../intelligence/agent/macro-tools";
import { AGENT_CORE_SYSTEM_PROMPT } from "../intelligence/agent/prompts";
import { createInitialAgentState } from "../intelligence/agent/context-manager";
import type { ResourceRegistry } from "../intelligence/resource-registry";
import type { SkillRegistry } from "../intelligence/skills/skill-registry";
import { getBundleDirectories } from "../loupe-bundle";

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
    ask_followup_questions: ["Preparing question", "Asked follow-up"],
    ToolSearch: ["Scanning tools", "Loaded tools"],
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
}

export async function runAiSdkTurn(input: ApiTurnInput): Promise<ApiTurnOutput> {
  const { model, providerId, modelId } = createAiSdkLanguageModel(input.settings);

  const allInternalTools = [...createAgentToolRegistry(), ...createMacroTools()];
  const activatedTools = new Set<string>(
    selectActiveToolNames(
      input.prompt,
      allInternalTools.map((t) => t.name)
    )
  );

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
    captureFrame: input.captureFrame,
  });

  const collectedCommands: EngineCommand[] = [];
  let updatedAspectRatio: AspectRatio | null = null;
  let sourceApplied = false;
  let pendingClarification: AgentClarification | undefined;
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
    ask_followup_questions: {
      description:
        "Pause mid-chat to ask the user a clarifying question with 2-4 recommended options grounded in the current timeline (e.g., referencing existing clips, text overlays, or styles) before mutating.",
      inputSchema: z.object({
        question: z.string().describe("Concise question referencing what is already on the timeline."),
        options: z
          .array(z.string())
          .min(1)
          .max(6)
          .optional()
          .describe("Recommended choices tailored to the timeline."),
        allowFreeText: z.boolean().optional().describe("Allow custom text reply (default true)."),
      }),
      execute: async ({
        question,
        options,
        allowFreeText,
      }: {
        question: string;
        options?: string[];
        allowFreeText?: boolean;
      }) => {
        pendingClarification = {
          id: `clarify_${Date.now()}`,
          question,
          options: options && options.length > 0 ? options : undefined,
          allowFreeText: allowFreeText ?? true,
        };
        return { status: "awaiting_user_reply", question, options };
      },
    },
    ToolSearch: {
      description: "Search and activate additional Loupe editor tools by keyword.",
      inputSchema: z.object({
        query: z.string().describe("Search query for matching tools"),
        limit: z.number().optional().describe("Max tools to return"),
      }),
      execute: async ({ query, limit }: { query: string; limit?: number }) => {
        const matches = searchToolsByQuery(query, allInternalTools, limit ?? 8);
        for (const m of matches) activatedTools.add(m.name);
        return {
          activatedTools: matches.map((m) => m.name),
          tools: matches.map((m) => ({
            name: m.name,
            description: m.description,
          })),
        };
      },
    },
  };

  for (const t of allInternalTools) {
    tools[t.name] = {
      description: t.description,
      inputSchema: jsonSchema((t.jsonSchema as any) || { type: "object", properties: {} }),
      execute: async (args: Record<string, unknown>) => {
        const res = await t.execute(args as any, agentCtx);
        if (t.name === "source_apply" && res?.ok) {
          sourceApplied = true;
          updatedAspectRatio = agentCtx.aspectRatio;
        }
        if (Array.isArray(res?.commands) && res.commands.length > 0) {
          for (const cmd of res.commands) {
            collectedCommands.push(cmd);
            if (cmd.type === "set_aspect_ratio") {
              updatedAspectRatio = cmd.aspectRatio;
            }
          }
        }
        return res;
      },
    };
  }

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

  const matchedSkills = input.skillRegistry.matchSkills(input.prompt);
  const skillHints =
    matchedSkills.length > 0
      ? `\n\n# Matched Skills\n${matchedSkills
          .map((s) => `## ${s.name}\n${s.description}\n${s.instructions}`)
          .join("\n\n")}`
      : "";

  const clipSummary =
    input.clips.length > 0
      ? input.clips
          .slice(0, 40)
          .map(
            (c) =>
              `- ${c.id} (${c.type || "video"}): "${c.name}" start=${c.start.toFixed(2)}s dur=${c.duration.toFixed(2)}s track=${c.trackId}${c.textOverlay?.text ? ` text="${c.textOverlay.text}"` : ""}`
          )
          .join("\n")
      : "(no clips on timeline)";

  const bundleDirs = getBundleDirectories()
    .map((d) => `${d.path}/`)
    .join(", ");
  const availableSkillNames = input.skillRegistry
    .getAll()
    .map((s) => s.id)
    .join(", ");

  const liveContextBlock = [
    "\n\n# Live Editor & .loupe Bundle Context",
    `- Project: ${input.projectName || input.projectId || "Untitled"} (v${input.timelineVersion})`,
    `- .loupe Bundle Directories: ${bundleDirs}`,
    `- Editor Capabilities: WebGL2 GLSL \`shader\` clips, Sucrase TypeScript \`code\` clips, color grading, keyframes/transforms, camera motion, captions/text overlays, audio mastering, and ${allInternalTools.length} internal tools.`,
    `- Registered Editor Skills: ${availableSkillNames}`,
    `- Aspect Ratio: ${input.aspectRatio}`,
    `- Playhead: ${input.currentTime.toFixed(2)}s`,
    `- Selected Clip: ${input.selectedClipId || "none"}`,
    `- Clips (${input.clips.length} total):\n${clipSummary}`,
    "- Deliver the highest quality editing possible. Reference existing clips, text overlays, and timeline details directly.",
    "- All timeline edits (zoom, transform, motion/animation, cuts, text, color grade, shaders, and `timeline.tsx` via `source_apply`) work directly on local and `blob:` clips. Never refuse an edit just because a clip uses a `blob:` URL.",
    "- You have full read/write access to the `.loupe` project bundle and `timeline.tsx` via `inspect_bundle`, `source_print`, and `source_apply`, as well as direct timeline/effect/caption tools.",
    "- If the request is ambiguous (e.g. 'add a text' without copy or style), call `ask_followup_questions` mid-chat with 2-4 concrete recommended options based on the timeline; otherwise execute the edits directly.",
  ].join("\n");

  const systemPrompt = `${AGENT_CORE_SYSTEM_PROMPT}${liveContextBlock}${skillHints}`;

  const timeoutSignal = AbortSignal.timeout(120000);
  const combinedSignal = input.signal
    ? AbortSignal.any([input.signal, timeoutSignal])
    : timeoutSignal;

  const result = streamText({
    model,
    system: systemPrompt,
    messages,
    tools,
    stopWhen: [
      stepCountIs(6),
      ({ steps: sdkSteps }) =>
        sdkSteps.some((s) =>
          s.toolCalls?.some((tc) => tc.toolName === "ask_followup_questions")
        ),
    ],
    temperature: input.settings.temperature ?? 0.2,
    abortSignal: combinedSignal,
  });

  let reasoningBuffer = "";
  let stepSeq = 0;
  let fullText = "";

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
          startedAt: Date.now(),
        });
      }
    } else if (part.type === "tool-call") {
      stepSeq += 1;
      emit({
        id: `tool_${part.toolCallId || stepSeq}`,
        kind: "mcp",
        label: formatToolStepLabel(part.toolName, "running"),
        status: "running",
        startedAt: Date.now(),
      });
    } else if (part.type === "tool-result") {
      emit({
        id: `tool_${part.toolCallId || stepSeq}`,
        kind: "mcp",
        label: formatToolStepLabel(part.toolName, "done"),
        status: "done",
        endedAt: Date.now(),
      });
    } else if (part.type === "tool-error") {
      emit({
        id: `tool_${part.toolCallId || stepSeq}`,
        kind: "mcp",
        label: formatToolStepLabel(part.toolName, "error"),
        detail: String((part as any).error || "Tool execution failed"),
        status: "error",
        endedAt: Date.now(),
      });
    } else if (part.type === "text-delta") {
      fullText += part.text;
    } else if (part.type === "error") {
      const msg =
        (part.error as any)?.message ||
        (typeof part.error === "string" ? part.error : "AI SDK stream error");
      throw new Error(msg);
    }
  }

  if (reasoningBuffer.trim()) {
    emit({
      id: "ai_sdk_reasoning",
      kind: "plan",
      label: `Thinking: ${reasoningBuffer.trim().slice(0, 140)}`,
      detail: reasoningBuffer.trim(),
      status: "done",
      endedAt: Date.now(),
    });
  }

  const finalText = (fullText || (await result.text) || "").trim();

  if (pendingClarification) {
    return {
      explanation: finalText || pendingClarification.question,
      aspectRatio: updatedAspectRatio,
      commands: collectedCommands,
      providerUsed: providerId,
      modelUsed: modelId,
      steps,
      requiresClarification: true,
      clarification: pendingClarification,
    };
  }

  return {
    explanation: finalText || "Completed.",
    aspectRatio: updatedAspectRatio,
    commands: collectedCommands,
    ...(sourceApplied ? { updatedClips: agentCtx.clips } : {}),
    providerUsed: providerId,
    modelUsed: modelId,
    steps,
  };
}
