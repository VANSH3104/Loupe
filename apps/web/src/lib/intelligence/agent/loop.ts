import type { AgentStep } from "@/types/editor";
import { parseUserPromptToCommands } from "@/lib/ai-intent";
import type {
  AgentLoopConfig,
  AgentRunLog,
  AgentToolDefinition,
  AgentToolImage,
  ModelMessage,
  ModelTurnCaller,
  ModelTurnResponse,
  ToolTraceEntry,
} from "./types";
import { compressMessages, formatCompactProjectSummary, formatWorkspaceSummary } from "./context-manager";
import { buildSystemPromptForTier, WEAK_GUIDED_PROMPTS } from "./prompts";
import { runPostEditVerification } from "./verification";

/**
 * Tolerantly parses `<tool>{"name":"...","args":{...}}</tool>` from text-protocol models.
 */
export function parseTextToolCall(
  rawText: string
): { name: string; args: Record<string, unknown> } | null {
  const tagMatch = rawText.match(/<tool>([\s\S]*?)<\/tool>/i);
  const candidate = tagMatch ? tagMatch[1] : null;
  if (!candidate) return null;

  const cleaned = candidate
    .replace(/```json/gi, "")
    .replace(/```/g, "")
    .replace(/,\s*([}\]])/g, "$1")
    .trim();

  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");
  if (firstBrace < 0 || lastBrace <= firstBrace) return null;

  try {
    const parsed = JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
    if (parsed && typeof parsed.name === "string") {
      return {
        name: parsed.name,
        args:
          parsed.args && typeof parsed.args === "object" && !Array.isArray(parsed.args)
            ? parsed.args
            : {},
      };
    }
  } catch {
    return null;
  }
  return null;
}

function mapStepKind(toolName: string): AgentStep["kind"] {
  if (toolName.includes("frame") || toolName.includes("storyboard") || toolName.includes("preview")) {
    return "inspect_frames";
  }
  if (toolName.includes("timeline") || toolName.includes("project") || toolName.includes("clip")) {
    return "read_timeline";
  }
  if (toolName.includes("skill")) return "skill";
  if (toolName.includes("validate") || toolName.includes("verify") || toolName.includes("qc")) return "validate";
  if (toolName === "plan" || toolName === "update_plan") return "plan";
  return "apply";
}

function describeToolExecution(
  toolName: string,
  args: Record<string, unknown> | undefined,
  status: "running" | "done" | "error",
  resultText?: string
): string {
  const clipHint = typeof args?.clipId === "string" ? ` (${args.clipId})` : "";
  const firstLine = resultText ? resultText.split("\n")[0].slice(0, 72) : "";
  if (status === "done") {
    if (toolName === "inspect_bundle") return "Read .loupe bundle (timeline.tsx, project.json, assets)";
    if (toolName === "source_print") return "Read timeline.tsx";
    if (toolName === "source_apply") return "Updated timeline.tsx";
    if (toolName === "verify_timeline") return firstLine ? `Verified timeline.tsx: ${firstLine}` : "Verified timeline.tsx";
    if (firstLine) return firstLine;
  }
  if (status === "error") {
    return `${toolName} failed${firstLine ? `: ${firstLine}` : ""}`;
  }
  switch (toolName) {
    case "inspect_bundle":
      return "Accessing .loupe bundle (timeline.tsx, project.json, assets)";
    case "source_print":
      return "Reading timeline.tsx";
    case "source_apply":
      return "Updating timeline.tsx";
    case "timeline_snapshot":
    case "get_clip_details":
      return `Inspecting timeline${clipHint}`;
    case "get_frames":
    case "get_storyboard":
    case "inspect_preview":
    case "inspect_frame":
      return `Looking at video frames${clipHint}`;
    case "transcribe":
      return `Transcribing speech${clipHint}`;
    case "split":
      return `Splitting clip on timeline${clipHint}`;
    case "trim":
      return `Trimming clip${clipHint}`;
    case "delete_range":
      return `Cutting range from timeline${clipHint}`;
    case "move":
      return `Moving clip on timeline${clipHint}`;
    case "add_text":
    case "update_text":
      return `${toolName === "add_text" ? "Adding" : "Updating"} text on Text track`;
    case "add_captions":
    case "set_caption_style":
    case "create_custom_caption_preset":
      return "Updating Captions track & preset";
    case "add_effect_clip":
    case "update_effect_clip":
    case "create_custom_video_effect":
      return `Updating Effects track${clipHint}`;
    case "set_color_grade":
      return `Applying color grade${clipHint}`;
    case "set_motion_preset":
    case "create_custom_text_motion":
      return `Updating motion on timeline${clipHint}`;
    case "set_clip_matte":
      return `Updating background matte${clipHint}`;
    case "qc_report":
    case "validate":
    case "verify_timeline":
      return "Verifying timeline & QC checks";
    default:
      return `Running ${toolName}${clipHint}`;
  }
}

function createProviderTurnCaller(config: AgentLoopConfig): {
  caller: ModelTurnCaller;
  usesTextProtocol: boolean;
} {
  if (config.customTurnCaller) {
    return { caller: config.customTurnCaller, usesTextProtocol: false };
  }

  const { provider, model, apiKey, ollamaEndpoint, customEndpoint } = config;

  // OpenAI & Custom OpenAI-compatible native tool calling
  if (provider === "openai" || provider === "custom") {
    const base =
      provider === "custom"
        ? (customEndpoint || "https://api.openai.com/v1").replace(/\/$/, "")
        : "https://api.openai.com/v1";
    const caller: ModelTurnCaller = async ({ messages, tools, signal }) => {
      const openAiMsgs = messages.flatMap<Record<string, unknown>>((m) => {
        if (m.role === "tool") {
          const toolMsg = {
            role: "tool",
            tool_call_id: m.toolCallId || "call_0",
            content: m.content,
          };
          if (m.images?.length) {
            return [
              toolMsg,
              {
                role: "user",
                content: [
                  { type: "text", text: `Visual frames returned by ${m.toolName || "tool"}:` },
                  ...m.images.map((img) => ({ type: "image_url", image_url: { url: img.dataUrl } })),
                ],
              },
            ];
          }
          return [toolMsg];
        }
        if (m.role === "assistant" && m.toolCalls?.length) {
          return [{
            role: "assistant",
            content: m.content || null,
            tool_calls: m.toolCalls.map((tc) => ({
              id: tc.id,
              type: "function",
              function: { name: tc.name, arguments: JSON.stringify(tc.args) },
            })),
          }];
        }
        if (m.role === "user" && m.images?.length) {
          return [{
            role: "user",
            content: [
              { type: "text", text: m.content },
              ...m.images.map((img) => ({ type: "image_url", image_url: { url: img.dataUrl } })),
            ],
          }];
        }
        return [{ role: m.role, content: m.content }];
      });

      const res = await fetch(`${base}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
        },
        signal,
        body: JSON.stringify({
          model,
          messages: openAiMsgs,
          tools: tools.map((t) => ({
            type: "function",
            function: { name: t.name, description: t.description, parameters: t.jsonSchema },
          })),
          temperature: 0.2,
        }),
      });
      if (!res.ok) throw new Error(`Provider HTTP ${res.status}: ${await res.text()}`);
      const json = await res.json();
      const choice = json?.choices?.[0]?.message;
      const toolCalls = (choice?.tool_calls || []).map((tc: any, idx: number) => {
        let parsedArgs: Record<string, unknown> = {};
        try {
          parsedArgs = JSON.parse(tc?.function?.arguments || "{}");
        } catch {
          parsedArgs = {};
        }
        return {
          id: tc.id || `call_${idx}`,
          name: tc?.function?.name || "",
          args: parsedArgs,
        };
      });
      return {
        text: choice?.content || "",
        toolCalls,
        estimatedTokens: json?.usage?.total_tokens,
      };
    };
    return { caller, usesTextProtocol: false };
  }

  // Anthropic native tool calling
  if (provider === "anthropic") {
    const caller: ModelTurnCaller = async ({ messages, tools, signal }) => {
      const sys = messages.find((m) => m.role === "system")?.content || "";
      const anthMsgs = messages
        .filter((m) => m.role !== "system")
        .map((m) => {
          if (m.role === "tool") {
            const toolContent: any = m.images?.length
              ? [
                  { type: "text", text: m.content },
                  ...m.images.map((img) => ({
                    type: "image",
                    source: {
                      type: "base64",
                      media_type: img.mimeType,
                      data: img.dataUrl.replace(/^data:image\/\w+;base64,/, ""),
                    },
                  })),
                ]
              : m.content;
            return {
              role: "user",
              content: [{ type: "tool_result", tool_use_id: m.toolCallId || "call_0", content: toolContent }],
            };
          }
          if (m.role === "assistant" && m.toolCalls?.length) {
            return {
              role: "assistant",
              content: [
                ...(m.content ? [{ type: "text", text: m.content }] : []),
                ...m.toolCalls.map((tc) => ({
                  type: "tool_use",
                  id: tc.id,
                  name: tc.name,
                  input: tc.args,
                })),
              ],
            };
          }
          if (m.role === "user" && m.images?.length) {
            return {
              role: "user",
              content: [
                { type: "text", text: m.content },
                ...m.images.map((img) => ({
                  type: "image",
                  source: {
                    type: "base64",
                    media_type: img.mimeType,
                    data: img.dataUrl.replace(/^data:image\/\w+;base64,/, ""),
                  },
                })),
              ],
            };
          }
          return { role: m.role, content: m.content };
        });

      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey || "",
          "anthropic-version": "2023-06-01",
          "anthropic-dangerous-direct-browser-access": "true",
        },
        signal,
        body: JSON.stringify({
          model,
          max_tokens: 4096,
          system: sys,
          messages: anthMsgs,
          tools: tools.map((t) => ({
            name: t.name,
            description: t.description,
            input_schema: t.jsonSchema,
          })),
        }),
      });
      if (!res.ok) throw new Error(`Anthropic HTTP ${res.status}: ${await res.text()}`);
      const json = await res.json();
      const blocks = Array.isArray(json?.content) ? json.content : [];
      const text = blocks
        .filter((b: any) => b.type === "text")
        .map((b: any) => b.text)
        .join("\n");
      const toolCalls = blocks
        .filter((b: any) => b.type === "tool_use")
        .map((b: any) => ({ id: b.id, name: b.name, args: b.input || {} }));
      return {
        text,
        toolCalls,
        estimatedTokens: (json?.usage?.input_tokens || 0) + (json?.usage?.output_tokens || 0),
      };
    };
    return { caller, usesTextProtocol: false };
  }

  // Gemini native functionDeclarations
  if (provider === "gemini") {
    const caller: ModelTurnCaller = async ({ messages, tools, signal }) => {
      const sys = messages.find((m) => m.role === "system")?.content || "";
      const contents = messages
        .filter((m) => m.role !== "system")
        .map((m) => ({
          role: m.role === "assistant" ? "model" : "user",
          parts: [
            { text: m.role === "tool" ? `[Tool ${m.toolName} result]\n${m.content}` : m.content },
            ...(m.images || []).map((img) => ({
              inlineData: {
                mimeType: img.mimeType,
                data: img.dataUrl.split(",")[1] || "",
              },
            })),
          ],
        }));

      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey || ""}`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: sys }] },
          contents,
          tools: [
            {
              functionDeclarations: tools.map((t) => ({
                name: t.name,
                description: t.description,
                parameters: t.jsonSchema,
              })),
            },
          ],
        }),
      });
      if (!res.ok) throw new Error(`Gemini HTTP ${res.status}: ${await res.text()}`);
      const json = await res.json();
      const parts = json?.candidates?.[0]?.content?.parts || [];
      const text = parts
        .filter((p: any) => typeof p.text === "string")
        .map((p: any) => p.text)
        .join("\n");
      const toolCalls = parts
        .filter((p: any) => p.functionCall)
        .map((p: any, idx: number) => ({
          id: `gem_${idx}`,
          name: p.functionCall.name,
          args: p.functionCall.args || {},
        }));
      return {
        text,
        toolCalls,
        estimatedTokens: json?.usageMetadata?.totalTokenCount,
      };
    };
    return { caller, usesTextProtocol: false };
  }

  // Ollama / text-protocol fallback
  const endpoint = (ollamaEndpoint || "http://localhost:11434").replace(/\/$/, "");
  const caller: ModelTurnCaller = async ({ messages, signal }) => {
    const res = await fetch(`${endpoint}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal,
      body: JSON.stringify({
        model,
        stream: false,
        messages: messages.map((m) => ({
          role: m.role === "tool" ? "user" : m.role,
          content: m.role === "tool" ? `[Tool ${m.toolName} result]\n${m.content}` : m.content,
        })),
      }),
    });
    if (!res.ok) throw new Error(`Ollama HTTP ${res.status}: ${await res.text()}`);
    const json = await res.json();
    const text = json?.message?.content || "";
    const parsed = parseTextToolCall(text);
    return {
      text,
      toolCalls: parsed ? [{ id: `txt_${Date.now()}`, name: parsed.name, args: parsed.args }] : [],
    };
  };
  return { caller, usesTextProtocol: true };
}

export interface AgentLoopResult {
  explanation: string;
  steps: AgentStep[];
  runLog: AgentRunLog;
  usedFallback: boolean;
}

const MAX_OBS_LOGS = 50;
const recentRunLogs: AgentRunLog[] = [];

export function getRecentAgentRunLogs(): AgentRunLog[] {
  return [...recentRunLogs];
}

function recordRunLog(log: AgentRunLog): void {
  recentRunLogs.push(log);
  if (recentRunLogs.length > MAX_OBS_LOGS) recentRunLogs.shift();
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem("loupe_agent_v2_logs", JSON.stringify(recentRunLogs.slice(-20)));
    }
  } catch {
    // ignore storage errors
  }
}

async function runWeakGuidedStateMachine(args: {
  config: AgentLoopConfig;
  tools: AgentToolDefinition[];
  caller: ModelTurnCaller;
  emitStep: (step: AgentStep) => void;
  toolTrace: ToolTraceEntry[];
}): Promise<{ explanation: string; outcome: AgentRunLog["outcome"] }> {
  const { config, tools, caller, emitStep, toolTrace } = args;
  const { state, prompt, signal } = config;
  const byName = new Map(tools.map((t) => [t.name, t]));
  const summary = formatCompactProjectSummary(state);

  // 1. UNDERSTAND
  const uRes = await caller({
    messages: [{ role: "user", content: WEAK_GUIDED_PROMPTS.understand(prompt, summary) }],
    tools: [],
    tier: "weak",
    signal,
  });
  const intent = uRes.text.trim().toLowerCase();
  if (intent.startsWith("chat")) {
    const reply = await caller({
      messages: [
        { role: "system", content: "Reply briefly and helpfully to the user." },
        { role: "user", content: prompt },
      ],
      tools: [],
      tier: "weak",
      signal,
    });
    return { explanation: reply.text.trim(), outcome: "finished" };
  }
  if (intent.startsWith("unclear")) {
    await byName.get("ask_user")?.execute(
      { question: "Could you clarify what edit you want and which clip to target?" },
      state
    );
    return {
      explanation: state.pendingQuestion?.question || "Could you clarify your edit request?",
      outcome: "clarification",
    };
  }

  // 2. GATHER (deterministic: .loupe bundle + timeline.tsx + scenes + audio + frames)
  const bundleTool = byName.get("inspect_bundle") ?? byName.get("get_timeline")!;
  const tlRes = await bundleTool.execute({}, state);
  emitStep({ id: "guided_gather", kind: "read_timeline", label: bundleTool.name === "inspect_bundle" ? "Read .loupe bundle & timeline.tsx" : "Read timeline", status: "done" });
  toolTrace.push({
    stepIndex: 0,
    toolName: bundleTool.name,
    args: {},
    ok: tlRes.ok,
    summary: tlRes.text.slice(0, 120),
    durationMs: 1,
  });

  const extraContext: string[] = [];
  const firstVisual = state.clips.find((c) => c.type === "video" || c.type === "image");
  if (firstVisual) {
    const sid = state.idToShort.get(firstVisual.id) || firstVisual.id;
    const scenesRes = await byName.get("detect_scenes")?.execute({ clipId: sid }, state);
    if (scenesRes?.ok) extraContext.push(scenesRes.text);
    const framesRes = await byName.get("get_frames")?.execute({ clipId: sid, count: 4 }, state);
    if (framesRes?.ok) {
      emitStep({ id: "guided_frames", kind: "inspect_frames", label: `Sampled frames (${sid})`, status: "done" });
      extraContext.push(framesRes.text);
    }
    const audioRes = await byName.get("get_audio_stats")?.execute({ clipId: sid }, state);
    if (audioRes?.ok) extraContext.push(audioRes.text);
  }
  const resList = await byName.get("list_resources")?.execute({ type: "motions" }, state);
  if (resList?.ok) extraContext.push(resList.text.slice(0, 320));

  // 3. PLAN (pick macro-tools JSON with max 2 retries)
  const macroNames = tools
    .filter((t) => t.category === "macro")
    .map((t) => t.name)
    .slice(0, 8);
  let plannedSteps: Array<{ tool: string; args: Record<string, unknown> }> = [];
  const gatheredText = `${summary}\n${tlRes.text}${extraContext.length ? "\n" + extraContext.join("\n") : ""}`;
  let planPrompt = WEAK_GUIDED_PROMPTS.plan(prompt, gatheredText, macroNames);

  for (let attempt = 0; attempt < 3; attempt++) {
    const pRes = await caller({
      messages: [{ role: "user", content: planPrompt }],
      tools: [],
      tier: "weak",
      signal,
    });
    const cleaned = pRes.text.replace(/```json/gi, "").replace(/```/g, "").trim();
    try {
      const f = cleaned.indexOf("{");
      const l = cleaned.lastIndexOf("}");
      const json = JSON.parse(cleaned.slice(f, l + 1));
      if (Array.isArray(json.steps) && json.steps.length > 0) {
        plannedSteps = json.steps;
        break;
      }
    } catch (err: unknown) {
      planPrompt = `${WEAK_GUIDED_PROMPTS.plan(prompt, gatheredText, macroNames)}\nPrevious output failed JSON parse (${err instanceof Error ? err.message : "invalid"}). Output valid JSON only.`;
    }
  }

  if (plannedSteps.length === 0) {
    const local = parseUserPromptToCommands(prompt, state.clips, state.currentTime, state.selectedClipId);
    return {
      explanation: local.commands.length > 0 ? local.summary : "Could not build a valid edit plan with this local model.",
      outcome: "fallback",
    };
  }

  emitStep({
    id: "guided_think",
    kind: "plan",
    label: `Thinking: ${plannedSteps.map((s) => s.tool).join(" -> ")}`,
    status: "done",
  });

  // 4. EXECUTE one step at a time
  const execLogs: string[] = [];
  for (let i = 0; i < plannedSteps.length; i++) {
    const step = plannedSteps[i];
    const tool = byName.get(step.tool);
    if (!tool) continue;
    const parsed = tool.parseArgs(step.args || {});
    if (!parsed.ok) continue;
    emitStep({
      id: `guided_exec_${i}`,
      kind: mapStepKind(tool.name),
      label: `Running ${tool.name}`,
      status: "running",
    });
    const res = await tool.execute(parsed.data, state);
    emitStep({
      id: `guided_exec_${i}`,
      kind: mapStepKind(tool.name),
      label: res.ok ? `Completed ${tool.name}` : `Failed ${tool.name}`,
      status: res.ok ? "done" : "error",
    });
    toolTrace.push({
      stepIndex: toolTrace.length,
      toolName: tool.name,
      args: step.args || {},
      ok: res.ok,
      summary: res.text.slice(0, 140),
      durationMs: 1,
    });
    execLogs.push(`${tool.name}: ${res.text.split("\n")[0]}`);
  }

  // 5. VERIFY
  const verification = await runPostEditVerification({ state, tools });
  emitStep({
    id: "guided_verify",
    kind: "validate",
    label: `Verified (${verification.qcSummary})`,
    status: verification.passed ? "done" : "error",
  });

  // 6. REPORT
  return {
    explanation: `Completed:\n- ${execLogs.join("\n- ")}\nVerification: ${verification.qcSummary}`,
    outcome: "finished",
  };
}

export async function runAgentLoop(
  config: AgentLoopConfig,
  tools: AgentToolDefinition[]
): Promise<AgentLoopResult> {
  const startMs = Date.now();
  const maxSteps = config.maxSteps ?? 25;
  const maxWallMs = config.maxWallMs ?? 120_000;
  const maxTokens = config.maxTokens ?? 160_000;
  const maxImagesPerTurn = config.maxImagesPerTurn ?? 6;
  const steps: AgentStep[] = [];
  const toolTrace: ToolTraceEntry[] = [];
  let totalTokens = 0;

  const emitStep = (step: AgentStep) => {
    const idx = steps.findIndex((s) => s.id === step.id);
    if (idx >= 0) steps[idx] = step;
    else steps.push(step);
    config.onStep?.(step);
  };

  const { caller, usesTextProtocol } = createProviderTurnCaller(config);
  const byName = new Map(tools.map((t) => [t.name, t]));
  const visibleTools: AgentToolDefinition[] =
    config.tier === "medium"
      ? tools.filter(
          (t) =>
            t.category !== "edit" ||
            [
              "split",
              "trim",
              "move",
              "delete_range",
              "add_text",
              "update_text",
              "add_captions",
              "set_caption_style",
              "set_color_grade",
              "set_motion_preset",
              "add_scene_node",
              "place_broll",
              "reframe",
              "set_speed",
            ].includes(t.name)
        )
      : tools;

  // WEAK tier uses the deterministic code-driven guided state machine
  if (config.tier === "weak") {
    try {
      const guided = await runWeakGuidedStateMachine({
        config,
        tools,
        caller,
        emitStep,
        toolTrace,
      });
      const runLog: AgentRunLog = {
        runId: `run_${startMs}`,
        timestamp: new Date().toISOString(),
        prompt: config.prompt,
        provider: config.provider,
        model: config.model,
        tier: config.tier,
        toolTrace,
        totalDurationMs: Date.now() - startMs,
        estimatedTokens: totalTokens,
        outcome: guided.outcome,
      };
      recordRunLog(runLog);
      return {
        explanation: guided.explanation,
        steps,
        runLog,
        usedFallback: guided.outcome === "fallback",
      };
    } catch (err: unknown) {
      const runLog: AgentRunLog = {
        runId: `run_${startMs}`,
        timestamp: new Date().toISOString(),
        prompt: config.prompt,
        provider: config.provider,
        model: config.model,
        tier: config.tier,
        toolTrace,
        totalDurationMs: Date.now() - startMs,
        estimatedTokens: totalTokens,
        outcome: "error",
        error: err instanceof Error ? err.message : String(err),
      };
      recordRunLog(runLog);
      throw err;
    }
  }

  const matchedSkills = config.state.skillRegistry.matchSkills(config.prompt).slice(0, 3);
  const skillHints =
    matchedSkills.length > 0
      ? `SUGGESTED SKILLS (call load_skill first): ${matchedSkills.map((s) => `${s.id} — ${s.description}`).join(" | ")}`
      : undefined;

  const systemPrompt = buildSystemPromptForTier({
    tier: config.tier,
    projectSummary: formatWorkspaceSummary(config.state),
    tools: visibleTools,
    useTextToolProtocol: usesTextProtocol,
    skillHints,
  });

  const messages: ModelMessage[] = [
    { role: "system", content: systemPrompt },
    {
      role: "user",
      content: config.prompt,
      ...(config.images && config.images.length > 0 ? { images: config.images } : {}),
    },
  ];

  let lastCallSignature = "";
  let repeatCount = 0;
  let consecutiveErrors = 0;

  for (let stepIdx = 0; stepIdx < maxSteps; stepIdx++) {
    if (config.signal?.aborted) {
      const runLog: AgentRunLog = {
        runId: `run_${startMs}`,
        timestamp: new Date().toISOString(),
        prompt: config.prompt,
        provider: config.provider,
        model: config.model,
        tier: config.tier,
        toolTrace,
        totalDurationMs: Date.now() - startMs,
        estimatedTokens: totalTokens,
        outcome: "limit_hit",
        error: "Cancelled by user",
      };
      recordRunLog(runLog);
      return { explanation: "Cancelled.", steps, runLog, usedFallback: false };
    }

    if (Date.now() - startMs > maxWallMs || totalTokens > maxTokens) {
      const runLog: AgentRunLog = {
        runId: `run_${startMs}`,
        timestamp: new Date().toISOString(),
        prompt: config.prompt,
        provider: config.provider,
        model: config.model,
        tier: config.tier,
        toolTrace,
        totalDurationMs: Date.now() - startMs,
        estimatedTokens: totalTokens,
        outcome: "limit_hit",
      };
      recordRunLog(runLog);
      return {
        explanation: `Stopped at safety budget (${toolTrace.length} tool call(s) completed, ${config.state.appliedCommands.length} edit(s) applied).`,
        steps,
        runLog,
        usedFallback: false,
      };
    }

    const compressed = compressMessages(messages);
    const turn: ModelTurnResponse = await caller({
      messages: compressed,
      tools: visibleTools,
      tier: config.tier,
      signal: config.signal,
    });
    if (turn.estimatedTokens) totalTokens += turn.estimatedTokens;

    if (turn.toolCalls.length === 0) {
      // If edits were made but model didn't verify yet, run deterministic verification automatically
      let rolledBackMsg: string | undefined;
      if (
        config.state.appliedCommands.length > 0 &&
        !toolTrace.some((t) => t.toolName === "qc_report" || t.toolName === "verify_timeline")
      ) {
        const verification = await runPostEditVerification({ state: config.state, tools });
        emitStep({
          id: "auto_verify",
          kind: "validate",
          label: `Verified (${verification.qcSummary})`,
          status: verification.passed ? "done" : "error",
        });
        if (verification.rolledBack) {
          rolledBackMsg = `Edits were rolled back during verification (${verification.qcSummary}).`;
        }
      }

      const finalMsg =
        rolledBackMsg ||
        config.state.finishedSummary ||
        turn.text.trim() ||
        "Done.";
      const runLog: AgentRunLog = {
        runId: `run_${startMs}`,
        timestamp: new Date().toISOString(),
        prompt: config.prompt,
        provider: config.provider,
        model: config.model,
        tier: config.tier,
        toolTrace,
        totalDurationMs: Date.now() - startMs,
        estimatedTokens: totalTokens,
        outcome: config.state.pendingQuestion ? "clarification" : "finished",
      };
      recordRunLog(runLog);
      return { explanation: finalMsg, steps, runLog, usedFallback: false };
    }

    messages.push({
      role: "assistant",
      content: turn.text,
      toolCalls: turn.toolCalls,
    });

    const thoughtText = turn.text.replace(/<tool>[\s\S]*?<\/tool>/gi, "").trim();
    if (thoughtText) {
      const thoughtLine = thoughtText.split("\n")[0].slice(0, 120);
      emitStep({
        id: `think_${stepIdx}`,
        kind: "plan",
        label: `Thinking: ${thoughtLine}`,
        status: "done",
      });
    }

    for (const tc of turn.toolCalls) {
      const sig = `${tc.name}:${JSON.stringify(tc.args)}`;
      if (sig === lastCallSignature) {
        repeatCount += 1;
      } else {
        lastCallSignature = sig;
        repeatCount = 1;
      }

      if (repeatCount >= 2 || consecutiveErrors >= 3) {
        messages.push({
          role: "tool",
          toolCallId: tc.id,
          toolName: tc.name,
          content: `Stuck detection: you already ran ${tc.name} with the same args or hit 3 consecutive errors. Try a different tool/argument or call ask_user/finish.`,
        });
        consecutiveErrors = 0;
        continue;
      }

      const tool = byName.get(tc.name);
      const stepId = `tool_${stepIdx}_${tc.name}`;
      emitStep({
        id: stepId,
        kind: mapStepKind(tc.name),
        label: describeToolExecution(tc.name, tc.args as Record<string, unknown>, "running"),
        status: "running",
        path: `tool://${tc.name}`,
      });

      const t0 = Date.now();
      let resultText = "";
      let ok = false;
      let images: AgentToolImage[] | undefined;

      if (!tool) {
        resultText = `Unknown tool "${tc.name}". Valid tools: ${visibleTools.map((t) => t.name).join(", ")}.`;
      } else {
        const parsed = tool.parseArgs(tc.args);
        if (!parsed.ok) {
          resultText = parsed.error;
        } else {
          const execRes = await tool.execute(parsed.data, config.state);
          ok = execRes.ok;
          resultText = execRes.text;
          images = execRes.images?.slice(0, maxImagesPerTurn);
        }
      }

      if (ok) consecutiveErrors = 0;
      else consecutiveErrors += 1;

      emitStep({
        id: stepId,
        kind: mapStepKind(tc.name),
        label: describeToolExecution(
          tc.name,
          tc.args as Record<string, unknown>,
          ok ? "done" : "error",
          resultText
        ),
        status: ok ? "done" : "error",
        path: `tool://${tc.name}`,
      });

      toolTrace.push({
        stepIndex: toolTrace.length,
        toolName: tc.name,
        args: tc.args,
        ok,
        summary: resultText.split("\n")[0].slice(0, 140),
        durationMs: Date.now() - t0,
        imageCount: images?.length,
      });

      messages.push({
        role: "tool",
        toolCallId: tc.id,
        toolName: tc.name,
        content: resultText,
        images,
      });

      if (config.state.finishedSummary || config.state.pendingQuestion) {
        let rolledBackMsg: string | undefined;
        if (
          config.state.appliedCommands.length > 0 &&
          !toolTrace.some((t) => t.toolName === "qc_report" || t.toolName === "verify_timeline")
        ) {
          const verification = await runPostEditVerification({ state: config.state, tools });
          if (verification.rolledBack) {
            rolledBackMsg = `Edits were rolled back during verification (${verification.qcSummary}).`;
          }
        }
        const runLog: AgentRunLog = {
          runId: `run_${startMs}`,
          timestamp: new Date().toISOString(),
          prompt: config.prompt,
          provider: config.provider,
          model: config.model,
          tier: config.tier,
          toolTrace,
          totalDurationMs: Date.now() - startMs,
          estimatedTokens: totalTokens,
          outcome: config.state.pendingQuestion ? "clarification" : "finished",
        };
        recordRunLog(runLog);
        return {
          explanation:
            rolledBackMsg ||
            config.state.finishedSummary ||
            config.state.pendingQuestion?.question ||
            "Done.",
          steps,
          runLog,
          usedFallback: false,
        };
      }
    }
  }

  const runLog: AgentRunLog = {
    runId: `run_${startMs}`,
    timestamp: new Date().toISOString(),
    prompt: config.prompt,
    provider: config.provider,
    model: config.model,
    tier: config.tier,
    toolTrace,
    totalDurationMs: Date.now() - startMs,
    estimatedTokens: totalTokens,
    outcome: "limit_hit",
  };
  recordRunLog(runLog);
  return {
    explanation: `Reached max step limit (${maxSteps}). Completed ${toolTrace.length} tool call(s) and applied ${config.state.appliedCommands.length} edit(s).`,
    steps,
    runLog,
    usedFallback: false,
  };
}
