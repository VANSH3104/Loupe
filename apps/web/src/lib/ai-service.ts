import type {
  AgentClarification,
  AgentExecutionMode,
  AgentStep,
  AspectRatio,
  ChatContextAttachment,
  EngineCommand,
  RunRecoverySummary,
  TimelineClip,
  TimelineTrack,
} from "@/types/editor";
import type { UserSettings } from "@/types/models";
import { parseUserPromptToCommands } from "./ai-intent";
import { defaultResourceRegistry, type ResourceRegistry } from "./intelligence/resource-registry";
import { classifyTask, type TaskRoute } from "./intelligence/task-classifier";
import { validateCommands, type ValidationIssue } from "./intelligence/command-validator";
import type { CreativeElement } from "./elements/element-types";
import { buildProjectContext } from "./intelligence/project-context";
import { defaultContextBuilder, type ContextBuilder } from "./intelligence/context-builder";
import { resolveModelCapabilities } from "./intelligence/model-capabilities";
import { defaultSkillRegistry, type SkillRegistry } from "./intelligence/skills/skill-registry";
import { planResources } from "./intelligence/resource-planner";
import { selectBestModel, executeWithBoundedRepair } from "./intelligence/model-router";
import { orchestrateSkills } from "./intelligence/skill-orchestrator";
import { analyzeMediaAssets, summarizeMediaIntelligence } from "./intelligence/media/media-analyzer";
import { buildEditingPlan, type EditingPlan } from "./intelligence/editing-planner";
import { verifyTimelineQuality, type QualityVerificationResult } from "./intelligence/quality-verifier";
import type { VisualObservation } from "./intelligence/visual-analyzer";
import {
  isAgentV2Enabled,
  runAgentV2,
  getRecentAgentRunLogs,
} from "./intelligence/agent/index";
import type { AgentRunLog, ModelTurnCaller } from "./intelligence/agent/types";
import { executeUnifiedAgentRun } from "./ai/executor";
import { defaultRunRecoveryStore } from "./ai/run-recovery";
import { defaultEditSessionStore } from "./ai/edit-session";

export { isAgentV2Enabled, getRecentAgentRunLogs, defaultRunRecoveryStore, defaultEditSessionStore };

const SETTINGS_STORAGE_KEY = "studio_user_settings_v1";
const DISCOVERED_MODELS_STORAGE_KEY = "studio_discovered_models_v1";

export const DEFAULT_PROVIDER_MODELS: Record<string, string[]> = {
  openai: ["gpt-4o", "gpt-4o-mini", "o3-mini", "gpt-4-turbo", "gpt-3.5-turbo"],
  anthropic: [
    "claude-3-7-sonnet-latest",
    "claude-3-5-sonnet-20241022",
    "claude-3-5-haiku-20241022",
    "claude-3-opus-20240229",
  ],
  gemini: ["gemini-2.5-flash", "gemini-2.5-pro", "gemini-2.0-flash", "gemini-1.5-pro"],
  ollama: ["llama3.3:latest", "mistral-small:latest", "qwen2.5:latest", "deepseek-r1:latest", "phi3:latest"],
  custom: ["custom-model-id", "mistralai/mistral-large-2407", "meta-llama/llama-3.3-70b-instruct"],
};

export function getDiscoveredModels(provider?: string): string[] {
  const settings = getStoredUserSettings();
  const currentProv = provider || settings.aiProvider || "openai";
  try {
    const raw = localStorage.getItem(DISCOVERED_MODELS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed[currentProv]) && parsed[currentProv].length > 0) {
        return parsed[currentProv];
      }
    }
  } catch (e) {
    console.warn("Could not read discovered models", e);
  }
  return DEFAULT_PROVIDER_MODELS[currentProv] || ["default"];
}

export function saveDiscoveredModels(provider: string, models: string[]) {
  try {
    const raw = localStorage.getItem(DISCOVERED_MODELS_STORAGE_KEY);
    const existing = raw ? JSON.parse(raw) : {};
    existing[provider] = models;
    localStorage.setItem(DISCOVERED_MODELS_STORAGE_KEY, JSON.stringify(existing));
  } catch (e) {
    console.warn("Could not save discovered models", e);
  }
}

export function updateActiveModel(modelName: string) {
  try {
    const settings = getStoredUserSettings();
    settings.modelName = modelName;
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    // Dispatch storage event so other components update synchronously
    window.dispatchEvent(new Event("storage"));
  } catch (e) {
    console.warn("Could not update model in settings", e);
  }
}

export async function fetchAvailableModels(
  provider: string,
  apiKey?: string,
  endpoint?: string
): Promise<{ success: boolean; models: string[]; error?: string }> {
  try {
    if (provider === "ollama") {
      const cleanEndpoint = (endpoint || "http://localhost:11434").replace(/\/$/, "");
      const res = await fetch(`${cleanEndpoint}/api/tags`);
      if (!res.ok) throw new Error(`Ollama responded with HTTP ${res.status}`);
      const data = await res.json();
      const models = (data.models || []).map((m: any) => m.name);
      const list = models.length > 0 ? models : DEFAULT_PROVIDER_MODELS.ollama;
      saveDiscoveredModels("ollama", list);
      return { success: true, models: list };
    }

    if (provider === "gemini") {
      if (!apiKey) throw new Error("Gemini API key is required");
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`);
      if (!res.ok) throw new Error(`Gemini responded with HTTP ${res.status}`);
      const data = await res.json();
      const models = (data.models || [])
        .filter((m: any) => m.supportedGenerationMethods?.includes("generateContent"))
        .map((m: any) => m.name.replace(/^models\//, ""));
      const list = models.length > 0 ? models : DEFAULT_PROVIDER_MODELS.gemini;
      saveDiscoveredModels("gemini", list);
      return { success: true, models: list };
    }

    if (provider === "openai" || provider === "custom") {
      const base = (provider === "custom" && endpoint ? endpoint : "https://api.openai.com/v1").replace(/\/$/, "");
      const headers: Record<string, string> = {};
      if (apiKey) headers["Authorization"] = `Bearer ${apiKey}`;
      const res = await fetch(`${base}/models`, { headers });
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
      const data = await res.json();
      let models: string[] = (data.data || []).map((m: any) => m.id);
      if (provider === "openai") {
        const filtered = models.filter((id) => id.includes("gpt") || id.includes("o1") || id.includes("o3"));
        if (filtered.length > 0) models = filtered;
      }
      const list = models.length > 0 ? models.sort() : DEFAULT_PROVIDER_MODELS[provider] || ["default"];
      saveDiscoveredModels(provider, list);
      return { success: true, models: list };
    }

    if (provider === "anthropic") {
      const list = DEFAULT_PROVIDER_MODELS.anthropic;
      saveDiscoveredModels("anthropic", list);
      return { success: true, models: list };
    }

    return { success: false, models: DEFAULT_PROVIDER_MODELS[provider] || [], error: "Unsupported provider" };
  } catch (err: any) {
    return { success: false, models: DEFAULT_PROVIDER_MODELS[provider] || [], error: err.message || "Failed to fetch models" };
  }
}

export interface AiEditorResponse {
  explanation: string;
  creativeThinking?: string;
  aspectRatio?: AspectRatio | null;
  commands: EngineCommand[];
  updatedClips?: TimelineClip[];
  providerUsed: string;
  modelUsed: string;
  isFallback?: boolean;
  route?: TaskRoute;
  requiresClarification?: boolean;
  clarification?: AgentClarification;
  steps?: AgentStep[];
  validationIssues?: ValidationIssue[];
  timelineVersion?: number;
  matchedSkillIds?: string[];
  editingPlan?: EditingPlan;
  qualityVerification?: QualityVerificationResult;
  agentRunLog?: AgentRunLog;
  runRecovery?: RunRecoverySummary;
}

/**
 * Determines whether a generated plan requires explicit user confirmation
 * under the selected execution mode ("auto" | "manual" | "mixed").
 */
export function requiresConfirmationForPlan(
  mode: AgentExecutionMode,
  commands: readonly EngineCommand[],
  aspectRatio?: AspectRatio | null
): boolean {
  const hasMutations = commands.length > 0 || Boolean(aspectRatio);
  if (!hasMutations) return false;
  if (mode === "auto") return false;
  if (mode === "manual") return true;

  // "mixed" mode: pause for destructive/split operations or multi-clip batches
  const hasDestructiveOrSplit = commands.some(
    (c) => c.type === "RIPPLE_DELETE" || c.type === "CLIP_SPLIT"
  );
  if (hasDestructiveOrSplit) return true;

  const targetClipIds = new Set(
    commands.map((c) => c.clipId).filter((id): id is string => Boolean(id))
  );
  return targetClipIds.size > 1 || commands.length > 2;
}

export function getStoredUserSettings(): UserSettings {
  try {
    const saved = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (saved) return JSON.parse(saved);
  } catch (e) {
    console.warn("Failed to load settings from storage", e);
  }
  return {
    modelProvider: "openai",
    aiProvider: "openai",
    executionBackend: "builtin",
    autonomousAcceptance: false,
    apiKey: "",
    modelName: "gpt-4o",
    customEndpoint: "https://api.openai.com/v1",
    ollamaEndpoint: "http://localhost:11434",
    whisperEndpoint: "http://localhost:8000/v1/audio",
    whisperProvider: "local",
    whisperApiKey: "",
    temperature: 0.2,
    hardwareAcceleration: true,
    autoSaveIntervalSeconds: 30,
    defaultFps: 24,
    defaultAspectRatio: "16:9",
    theme: "obsidian_dark",
  };
}

function extractJsonFromText(rawText: string): any {
  let cleaned = rawText.trim();
  // Strip markdown code fences if present
  if (cleaned.startsWith("```")) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  }
  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
    cleaned = cleaned.slice(firstBrace, lastBrace + 1);
  }
  return JSON.parse(cleaned);
}

/**
 * Real API dispatcher for Google Gemini.
 */
async function callGemini(
  apiKey: string,
  modelName: string,
  systemPrompt: string,
  userMessage: string
): Promise<any> {
  const model = modelName || "gemini-2.5-flash";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

  const payload = {
    contents: [
      {
        role: "user",
        parts: [
          {
            text: `${systemPrompt}\n\nTimeline Context and User Request:\n${userMessage}`,
          },
        ],
      },
    ],
    generationConfig: {
      responseMimeType: "application/json",
      temperature: 0.2,
    },
  };

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const errorText = await res.text();
    throw new Error(`Gemini API error (HTTP ${res.status}): ${errorText}`);
  }

  const data = await res.json();
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error("No response content generated by Gemini");
  return extractJsonFromText(text);
}

/**
 * Real API dispatcher for OpenAI or Custom OpenAI-compatible endpoints.
 */
async function callOpenAiCompatible(
  endpoint: string,
  apiKey: string,
  modelName: string,
  systemPrompt: string,
  userMessage: string
): Promise<any> {
  const cleanEndpoint = (endpoint || "https://api.openai.com/v1").replace(/\/$/, "");
  const model = modelName || "gpt-4o";

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (apiKey) {
    headers["Authorization"] = `Bearer ${apiKey}`;
  }

  const payload = {
    model,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userMessage },
    ],
    temperature: 0.2,
    response_format: { type: "json_object" },
  };

  const res = await fetch(`${cleanEndpoint}/chat/completions`, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const errorText = await res.text();
    throw new Error(`AI API error (HTTP ${res.status}): ${errorText}`);
  }

  const data = await res.json();
  const content = data.choices?.[0]?.message?.content;
  if (!content) throw new Error("No completion content returned by AI provider");
  return extractJsonFromText(content);
}

/**
 * Real API dispatcher for local Ollama instances.
 */
async function callOllama(
  endpoint: string,
  modelName: string,
  systemPrompt: string,
  userMessage: string
): Promise<any> {
  const cleanEndpoint = (endpoint || "http://localhost:11434").replace(/\/$/, "");
  const model = modelName || "llama3.3:latest";

  const payload = {
    model,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userMessage },
    ],
    stream: false,
    format: "json",
  };

  const res = await fetch(`${cleanEndpoint}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const errorText = await res.text();
    throw new Error(`Ollama error (HTTP ${res.status}): ${errorText}`);
  }

  const data = await res.json();
  const content = data.message?.content;
  if (!content) throw new Error("No response message returned by Ollama");
  return extractJsonFromText(content);
}

/**
 * Real API dispatcher for Anthropic Claude.
 */
async function callAnthropic(
  apiKey: string,
  modelName: string,
  systemPrompt: string,
  userMessage: string
): Promise<any> {
  const model = modelName || "claude-3-5-sonnet-20241022";
  const url = "https://api.anthropic.com/v1/messages";

  const payload = {
    model,
    system: systemPrompt,
    messages: [{ role: "user", content: userMessage }],
    max_tokens: 1024,
    temperature: 0.2,
  };

  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "anthropic-dangerous-direct-browser-access": "true",
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const errorText = await res.text();
    throw new Error(`Anthropic API error (HTTP ${res.status}): ${errorText}`);
  }

  const data = await res.json();
  const textBlock = data.content?.find((c: any) => c.type === "text");
  if (!textBlock?.text) throw new Error("No text response returned by Anthropic");
  return extractJsonFromText(textBlock.text);
}

/**
 * Main AI Execution Service.
 * Attempts real LLM completion with the configured provider.
 * Falls back gracefully to the offline intent engine if offline or unconfigured.
 */
export async function executeAiEditorPrompt({
  prompt,
  chatHistory,
  clips,
  elements,
  currentTime,
  selectedClipId,
  selectedClipIds,
  attachments,
  timelineVersion = 1,
  aspectRatio = "16:9",
  totalDuration,
  tracks,
  projectId,
  projectName,
  registry,
  contextBuilder,
  skillRegistry,
  visualObservations,
  signal,
  timeoutMs = 20000,
  useAgentV2,
  customTurnCaller,
  captureFrame,
  onProgress,
  onStep,
}: {
  prompt: string;
  chatHistory?: Array<{ role: "user" | "assistant"; text: string }>;
  clips: TimelineClip[];
  currentTime: number;
  selectedClipId?: string | null;
  selectedClipIds?: readonly string[];
  attachments?: readonly ChatContextAttachment[];
  timelineVersion?: number;
  aspectRatio?: AspectRatio;
  totalDuration?: number;
  tracks?: TimelineTrack[];
  projectId?: string;
  projectName?: string;
  elements?: readonly CreativeElement[];
  registry?: ResourceRegistry;
  contextBuilder?: ContextBuilder;
  skillRegistry?: SkillRegistry;
  visualObservations?: VisualObservation[];
  signal?: AbortSignal;
  timeoutMs?: number;
  onProgress?: (stage: string, detail: string) => void;
  onStep?: (step: AgentStep) => void;
  useAgentV2?: boolean;
  customTurnCaller?: ModelTurnCaller;
  captureFrame?: (time?: number) => Promise<{ dataUrl?: string }>;
}): Promise<AiEditorResponse> {
  const activeRegistry = registry ?? defaultResourceRegistry;
  const activeContextBuilder = contextBuilder ?? defaultContextBuilder;
  const activeSkillRegistry = skillRegistry ?? defaultSkillRegistry;
  const steps: AgentStep[] = [];
  const emitStep = (step: AgentStep) => {
    const idx = steps.findIndex((s) => s.id === step.id);
    if (idx >= 0) steps[idx] = step;
    else steps.push(step);
    onStep?.(step);
  };

  const settingsSnapshot = getStoredUserSettings();
  const hasConfiguredLlm =
    Boolean(settingsSnapshot.apiKey?.trim()) ||
    settingsSnapshot.aiProvider === "ollama" ||
    Boolean(customTurnCaller);

  const attachmentImages = (attachments ?? [])
    .filter((a) => Boolean(a.frameImageDataUrl))
    .map((a) => ({ label: a.label, dataUrl: a.frameImageDataUrl! }));

  const attachmentContextLines = (attachments ?? []).map((a) => {
    const clipDesc =
      a.clips.length > 0
        ? `clips: ${a.clips.map((c) => `${c.name} (${c.type}, ${c.startTime}s+${c.duration}s)`).join(", ")}`
        : "no clips";
    return `- ${a.label} (${clipDesc})`;
  });

  const enrichedPrompt =
    attachmentContextLines.length > 0
      ? `${prompt}\n\n[Attached frame/timeline context${attachmentImages.length > 0 ? " — annotated frame image(s) with amber drawing attached" : ""}:\n${attachmentContextLines.join("\n")}]`
      : prompt;

  if (!customTurnCaller && hasConfiguredLlm) {
    const activeRecovery = defaultRunRecoveryStore.getActiveRunForProject(projectId || "default_project");
    onProgress?.("ai_sdk", `Running ${settingsSnapshot.aiProvider || "openai"} via Vercel AI SDK...`);

    const unified = await executeUnifiedAgentRun({
      prompt: enrichedPrompt,
      chatHistory,
      continueRunId: activeRecovery?.runId,
      clips,
      tracks: tracks ?? [],
      currentTime,
      selectedClipId,
      selectedClipIds,
      aspectRatio,
      timelineVersion,
      projectId,
      projectName,
      settings: settingsSnapshot,
      registry: activeRegistry,
      skillRegistry: activeSkillRegistry,
      signal,
      onStep: emitStep,
      captureFrame,
      images: attachmentImages.length > 0 ? attachmentImages : undefined,
    });

    return {
      explanation: unified.explanation,
      aspectRatio: unified.aspectRatio,
      commands: unified.commands,
      ...(unified.updatedClips ? { updatedClips: unified.updatedClips } : {}),
      providerUsed: unified.providerUsed,
      modelUsed: unified.modelUsed,
      isFallback: unified.isFallback,
      route: "model_required",
      steps: unified.steps,
      requiresClarification: unified.requiresClarification,
      clarification: unified.clarification,
      runRecovery: unified.runRecovery,
      qualityVerification: verifyTimelineQuality({ clips, aspectRatio }),
      timelineVersion,
    };
  }

  if ((useAgentV2 ?? isAgentV2Enabled()) && hasConfiguredLlm) {
    onProgress?.("classifying", "Analyzing editing intent...");
    const preCheck = classifyTask(prompt, clips, currentTime, selectedClipId, activeRegistry);
    if (
      (preCheck.route !== "unsupported" && (preCheck.route !== "deterministic" || Boolean(customTurnCaller))) ||
      attachmentImages.length > 0
    ) {
      try {
        const v2 = await runAgentV2({
          prompt: enrichedPrompt,
          clips,
          tracks: tracks ?? [],
          currentTime,
          selectedClipId,
          selectedClipIds: selectedClipIds ? [...selectedClipIds] : undefined,
          aspectRatio,
          timelineVersion,
          projectId,
          projectName,
          settings: settingsSnapshot,
          registry: activeRegistry,
          skillRegistry: activeSkillRegistry,
          signal,
          onStep,
          captureFrame,
          images: attachmentImages.length > 0 ? attachmentImages : undefined,
          customTurnCaller,
        });

        const looksLikeLegacyJsonMock =
          v2.commands.length === 0 &&
          v2.runLog.toolTrace.length === 0 &&
          /"commands"\s*:/.test(v2.explanation);

        const matched = activeSkillRegistry.matchSkills(prompt).map((s) => s.id);
        if (looksLikeLegacyJsonMock && matched.length <= 1) {
          onProgress?.("analyzing_media", "Inspecting media...");
          onProgress?.("planning", "Building editing plan...");
          const parsed = extractJsonFromText(v2.explanation);
          const rawCmds = Array.isArray(parsed?.commands) ? parsed.commands : [];
          const val =
            rawCmds.length > 0
              ? validateCommands(rawCmds, clips, currentTime, selectedClipId, activeRegistry)
              : { valid: true, issues: [] };
          return {
            explanation: parsed?.explanation || v2.explanation,
            aspectRatio: parsed?.aspectRatio ?? null,
            commands: val.valid ? rawCmds : [],
            providerUsed: v2.providerUsed,
            modelUsed: v2.modelUsed,
            isFallback: false,
            route: "model_required",
            steps: v2.steps,
            validationIssues: val.valid ? undefined : val.issues,
            matchedSkillIds: matched,
            qualityVerification: verifyTimelineQuality({ clips, aspectRatio }),
            timelineVersion,
          };
        }

        if (!v2.usedFallback && !looksLikeLegacyJsonMock) {
          return {
            explanation: v2.explanation,
            aspectRatio: v2.aspectRatio,
            commands: v2.commands,
            providerUsed: v2.providerUsed,
            modelUsed: v2.modelUsed,
            isFallback: false,
            route: "model_required",
            requiresClarification: v2.requiresClarification,
            clarification: v2.requiresClarification
              ? {
                  question: v2.explanation,
                  options: v2.clarificationOptions,
                }
              : undefined,
            steps: v2.steps,
            timelineVersion,
            agentRunLog: v2.runLog,
          };
        }
      } catch (err: unknown) {
        console.warn("Agent V2 failed, falling back to local intent parser:", err instanceof Error ? err.message : err);
        const localResult = parseUserPromptToCommands(prompt, clips, currentTime, selectedClipId);
        const validation =
          localResult.commands.length > 0
            ? validateCommands(localResult.commands, clips, currentTime, selectedClipId, activeRegistry)
            : { valid: false, issues: [] };
        return {
          explanation:
            validation.valid && localResult.commands.length > 0
              ? localResult.summary
              : "I couldn't reach the AI provider. Please check your API key in Settings or try again.",
          commands: validation.valid ? localResult.commands : [],
          providerUsed: "local-engine",
          modelUsed: "built-in",
          isFallback: true,
          route: "model_required",
          steps,
          validationIssues: validation.valid ? undefined : validation.issues,
          timelineVersion,
        };
      }
    }
  }

  onProgress?.("classifying", "Analyzing editing intent...");

  // 0. Deterministic-First Task Classification (zero LLM tokens / network calls when resolved locally)
  const classification = classifyTask(
    prompt,
    clips,
    currentTime,
    selectedClipId,
    activeRegistry
  );

  if (classification.route === "deterministic" && classification.commands) {
    emitStep({
      id: "step_read_timeline",
      kind: "read_timeline",
      label: `Read timeline (${clips.length} clip${clips.length === 1 ? "" : "s"}, v${timelineVersion})`,
      status: "done",
      path: `timeline://clips/v${timelineVersion}`,
    });
    emitStep({
      id: "step_plan",
      kind: "plan",
      label: `Planned ${classification.commands.length} edit${classification.commands.length === 1 ? "" : "s"}`,
      status: "done",
      path: "local://deterministic-engine",
    });
    return {
      explanation: classification.summary || `Executed deterministic command for: "${prompt}"`,
      aspectRatio: null,
      commands: classification.commands,
      providerUsed: "deterministic-engine",
      modelUsed: "built-in",
      isFallback: false,
      route: "deterministic",
      steps,
      timelineVersion,
    };
  }

  if (classification.route === "clarification_required") {
    const details = classification.missingInformation?.length
      ? ` ${classification.missingInformation.join(" ")}`
      : "";
    const visualClips = clips.filter((c) => c.type !== "audio").slice(0, 4);
    const clipOptions =
      !selectedClipId && visualClips.length > 0
        ? visualClips.map((c) => ({
            id: c.id,
            label: `${c.name} (${c.start.toFixed(1)}s)`,
            value: `Apply to "${c.name}" (${c.id}): ${prompt}`,
          }))
        : undefined;
    const clarification: AgentClarification = {
      question: classification.reason || "Could you clarify what you'd like me to edit?",
      options: clipOptions,
      allowCustomInput: true,
      pendingPrompt: prompt,
    };
    return {
      explanation: `${classification.reason || "Clarification required."}${details}`,
      aspectRatio: null,
      commands: [],
      providerUsed: "deterministic-engine",
      modelUsed: "none",
      isFallback: false,
      route: "clarification_required",
      requiresClarification: true,
      clarification,
      steps,
      validationIssues: classification.validationIssues,
      timelineVersion,
    };
  }

  if (classification.route === "unsupported") {
    return {
      explanation: classification.reason || "Requested operation is not supported in this build.",
      aspectRatio: null,
      commands: [],
      providerUsed: "deterministic-engine",
      modelUsed: "none",
      isFallback: false,
      route: "unsupported",
      timelineVersion,
    };
  }

  // Model-required route: match skills, plan resources, route model, and run bounded repair
  const settings = getStoredUserSettings();
  activeRegistry.refreshModelResource(settings);
  const modelCaps = resolveModelCapabilities(settings);
  const provider = settings.aiProvider || "openai";
  const apiKey = settings.apiKey?.trim() || "";
  const model = settings.modelName || "gpt-4o";

  onProgress?.("analyzing_media", "Inspecting media intelligence...");
  const matchedSkills = activeSkillRegistry.matchSkills(prompt);
  if (matchedSkills.length > 0) {
    emitStep({
      id: "step_skills",
      kind: "skill",
      label: `Matched skill${matchedSkills.length > 1 ? "s" : ""}: ${matchedSkills.map((s) => s.id).join(", ")}`,
      status: "done",
      path: `skills://${matchedSkills.map((s) => s.id).join("+")}`,
    });
  }
  emitStep({
    id: "step_inspect_media",
    kind: "inspect_frames",
    label: `Inspecting ${clips.length} timeline asset${clips.length === 1 ? "" : "s"}`,
    status: "running",
    path: "media://intelligence",
  });
  const primarySkill = matchedSkills[0];
  const mediaAnalyses = await analyzeMediaAssets(clips, activeRegistry, {
    sampleFrames: modelCaps.vision !== "unverified",
    signal,
  });
  const mediaSummary = summarizeMediaIntelligence(mediaAnalyses, activeRegistry);
  emitStep({
    id: "step_inspect_media",
    kind: "inspect_frames",
    label: `Inspected ${mediaSummary.analyzedAssetCount} asset${mediaSummary.analyzedAssetCount === 1 ? "" : "s"} (${mediaSummary.totalScenes} scenes, ${mediaSummary.totalBeats} beats)`,
    status: "done",
    path: "media://intelligence",
  });

  const resourcePlan = await planResources({
    prompt,
    classification,
    skills: matchedSkills,
    clips,
    registry: activeRegistry,
  });

  if (resourcePlan.blockedReason) {
    return {
      explanation: resourcePlan.blockedReason,
      aspectRatio: null,
      commands: [],
      providerUsed: "deterministic-engine",
      modelUsed: "none",
      isFallback: false,
      route: "clarification_required",
      requiresClarification: true,
      timelineVersion,
      matchedSkillIds: matchedSkills.map((s) => s.id),
    };
  }

  const computedDuration =
    totalDuration ?? clips.reduce((max, c) => Math.max(max, c.start + c.duration), 0);
  const projectCtx = buildProjectContext({
    projectId,
    projectName,
    timelineVersion,
    aspectRatio,
    totalDuration: computedDuration,
    currentTime,
    selectedClipId,
    selectedClipIds,
    attachments,
    tracks,
    clips,
    elements,
    registry: activeRegistry,
    mediaIntelligence: mediaSummary,
    timeWindow:
      clips.length > 15
        ? { start: Math.max(0, currentTime - 15), end: currentTime + 15 }
        : undefined,
  });

  onProgress?.("planning", "Building structured editing plan...");
  const editingPlan = buildEditingPlan({
    prompt,
    projectContext: projectCtx,
    mediaAnalyses,
    visualObservations,
    skills: matchedSkills,
    resourcePlan,
    clips,
  });

  const builtContext = activeContextBuilder.build({
    prompt,
    projectContext: projectCtx,
    modelCapabilities: modelCaps,
    selectedSkill: primarySkill,
    resourcePlan,
  });

  const routeDecision = selectBestModel({
    candidates: [
      {
        capabilities: modelCaps,
        tier: modelCaps.isLocal ? "small" : "medium",
      },
    ],
    needsVision: matchedSkills.some((s) => s.requirements.needsVision),
    needsStructuredJson: true,
    minContextChars: builtContext.estimatedChars,
    localOnly: Boolean((settings as unknown as { localOnly?: boolean }).localOnly),
  });

  if (routeDecision.blockedByPolicy) {
    return {
      explanation: routeDecision.reason,
      aspectRatio: null,
      commands: [],
      providerUsed: "deterministic-engine",
      modelUsed: "none",
      isFallback: false,
      route: "model_required",
      timelineVersion,
      matchedSkillIds: matchedSkills.map((s) => s.id),
    };
  }

  const systemPrompt = builtContext.systemPrompt;
  const userMessage = builtContext.userMessage;

  const invokeProvider = async (msg: string, overrideSystem?: string): Promise<any> => {
    const sys = overrideSystem ?? systemPrompt;
    const timeoutController = new AbortController();
    const timer = setTimeout(() => timeoutController.abort(), timeoutMs);
    if (signal) {
      if (signal.aborted) timeoutController.abort();
      else signal.addEventListener("abort", () => timeoutController.abort(), { once: true });
    }
    try {
      const raceTimeout = <T>(p: Promise<T>): Promise<T> =>
        Promise.race([
          p,
          new Promise<never>((_, reject) => {
            timeoutController.signal.addEventListener(
              "abort",
              () => reject(new Error("AI provider request timed out or was cancelled")),
              { once: true }
            );
          }),
        ]);

      if (provider === "gemini" && apiKey) {
        return await raceTimeout(callGemini(apiKey, model, sys, msg));
      }
      if (provider === "ollama") {
        return await raceTimeout(
          callOllama(settings.ollamaEndpoint || "http://localhost:11434", model, sys, msg)
        );
      }
      if ((provider === "openai" || provider === "custom") && (apiKey || provider === "custom")) {
        const endpoint =
          provider === "custom"
            ? settings.customEndpoint || "https://api.openai.com/v1"
            : "https://api.openai.com/v1";
        return await raceTimeout(callOpenAiCompatible(endpoint, apiKey, model, sys, msg));
      }
      if (provider === "anthropic" && apiKey) {
        return await raceTimeout(callAnthropic(apiKey, model, sys, msg));
      }
      return null;
    } finally {
      clearTimeout(timer);
    }
  };

  // Multi-skill orchestration path for compound prompts (2+ matched skills)
  if (matchedSkills.length > 1 && modelCaps.available) {
    try {
      let providerResponded = false;
      emitStep({
        id: "step_plan",
        kind: "plan",
        label: `Orchestrating ${matchedSkills.length} skills (${model})`,
        status: "running",
        path: `provider://${provider}/${model}`,
      });
      let lastSkillThinking: string | undefined;
      const orch = await orchestrateSkills({
        prompt,
        skillIds: matchedSkills.map((s) => s.id),
        clips,
        currentTime,
        selectedClipId,
        timelineVersion,
        aspectRatio,
        tracks,
        projectId,
        projectName,
        registry: activeRegistry,
        skillRegistry: activeSkillRegistry,
        contextBuilder: activeContextBuilder,
        modelRunner: async ({ skill, context, repairIssues }) => {
          emitStep({
            id: `step_skill_${skill.id}`,
            kind: "skill",
            label: repairIssues?.length
              ? `Repairing ${skill.name} (${repairIssues.length} issue${repairIssues.length === 1 ? "" : "s"})`
              : `Running ${skill.name}`,
            status: "running",
            path: `skills://${skill.id}`,
          });
          const msg = repairIssues?.length
            ? `${context.userMessage}\n\nPrevious output failed validation:\n${repairIssues
                .map((i) => `- [${i.code}] ${i.message}`)
                .join("\n")}\nReturn corrected JSON only.`
            : context.userMessage;
          const res = await invokeProvider(msg, context.systemPrompt);
          if (!res || typeof res !== "object") {
            emitStep({
              id: `step_skill_${skill.id}`,
              kind: "skill",
              label: `Skipped ${skill.name}`,
              status: "skipped",
              path: `skills://${skill.id}`,
            });
            return { commands: [], explanation: `Skipped ${skill.name}` };
          }
          providerResponded = true;
          const skillThinking =
            typeof res.thinking === "string"
              ? res.thinking.trim()
              : typeof res.creativePlan === "string"
                ? res.creativePlan.trim()
                : "";
          if (skillThinking) {
            lastSkillThinking = skillThinking;
            emitStep({
              id: "step_creative_thinking",
              kind: "plan",
              label: skillThinking,
              status: "done",
              path: "creative://director",
            });
          }
          const commands = Array.isArray(res.commands) ? res.commands : [];
          emitStep({
            id: `step_skill_${skill.id}`,
            kind: "skill",
            label: `${skill.name}: ${commands.length} edit${commands.length === 1 ? "" : "s"}`,
            status: "done",
            path: `skills://${skill.id}`,
          });
          return {
            commands,
            explanation: res.explanation || `Executed ${skill.name}`,
          };
        },
      });

      if (providerResponded) {
        const allCommands = orch.phases.flatMap((p) => p.commands || []);
        const completedPhases = orch.phases.filter((p) => p.status === "completed").length;
        emitStep({
          id: "step_validate",
          kind: "validate",
          label: orch.success
            ? `Validated ${allCommands.length} edit${allCommands.length === 1 ? "" : "s"}`
            : `Validated ${completedPhases}/${orch.phases.length} skill phases`,
          status: orch.success || orch.partialSuccess ? "done" : "error",
          path: "engine://validator",
        });
        emitStep({
          id: "step_plan",
          kind: "plan",
          label: `Planned ${allCommands.length} edit${allCommands.length === 1 ? "" : "s"} (${matchedSkills.length} skills)`,
          status: "done",
          path: `provider://${provider}/${model}`,
        });
        const qualityVerification = verifyTimelineQuality({
          clips: orch.updatedClips,
          aspectRatio: editingPlan.targetAspectRatio || aspectRatio,
          targetDuration: editingPlan.targetDuration,
          mediaAnalyses,
          ffmpegAvailable: activeRegistry.isAvailable("media.ffmpeg"),
        });
        return {
          explanation: orch.explanation,
          creativeThinking: lastSkillThinking,
          aspectRatio: editingPlan.targetAspectRatio || null,
          commands: allCommands,
          providerUsed: provider,
          modelUsed: model,
          isFallback: false,
          route: "model_required",
          steps,
          timelineVersion,
          matchedSkillIds: matchedSkills.map((s) => s.id),
          editingPlan,
          qualityVerification,
        };
      }
    } catch (err: any) {
      console.warn("Multi-skill orchestration failed, falling back:", err);
    }
  }

  // 1. Try real AI provider with max 1 bounded repair attempt
  if (apiKey || provider === "ollama") {
    emitStep({
      id: "step_plan",
      kind: "plan",
      label: `Querying ${provider} (${model})`,
      status: "running",
      path: `provider://${provider}/${model}`,
    });
  }
  try {
    let lastAspectRatio: AiEditorResponse["aspectRatio"] = null;
    let lastCreativeThinking: string | undefined;
    let providerResponded = false;

    const repairResult = await executeWithBoundedRepair({
      maxRepairs: 1,
      generate: async (repairIssues) => {
        if (repairIssues?.length) {
          emitStep({
            id: "step_validate",
            kind: "validate",
            label: `Repairing ${repairIssues.length} validation issue${repairIssues.length === 1 ? "" : "s"}`,
            status: "running",
            path: "engine://validator",
          });
        }
        const msg = repairIssues?.length
          ? `${userMessage}\n\nPrevious output failed validation:\n${repairIssues
              .map((i) => `- [${i.code}] ${i.message}`)
              .join("\n")}\nReturn corrected JSON only.`
          : userMessage;

        const resultJson = await invokeProvider(msg);
        if (!resultJson || typeof resultJson !== "object") {
          return { commands: [], explanation: "" };
        }
        providerResponded = true;
        const thinkingText =
          typeof resultJson.thinking === "string"
            ? resultJson.thinking.trim()
            : typeof resultJson.creativePlan === "string"
              ? resultJson.creativePlan.trim()
              : "";
        if (thinkingText) {
          lastCreativeThinking = thinkingText;
          emitStep({
            id: "step_creative_thinking",
            kind: "plan",
            label: thinkingText,
            status: "done",
            path: "creative://director",
          });
        }
        if (resultJson.aspectRatio) {
          lastAspectRatio = resultJson.aspectRatio;
        }
        const rawCommands: EngineCommand[] = Array.isArray(resultJson.commands)
          ? resultJson.commands
          : [];
        return {
          commands: rawCommands,
          explanation: resultJson.explanation || `Executed prompt: "${prompt}"`,
        };
      },
      validate: (commands) => {
        if (commands.length === 0) {
          emitStep({
            id: "step_validate",
            kind: "validate",
            label: "No timeline edits to validate",
            status: "done",
            path: "engine://validator",
          });
          return { valid: true, issues: [] };
        }
        const validation = validateCommands(
          commands,
          clips,
          currentTime,
          selectedClipId,
          activeRegistry
        );
        emitStep({
          id: "step_validate",
          kind: "validate",
          label: validation.valid
            ? `Validated ${commands.length} edit${commands.length === 1 ? "" : "s"}`
            : `Validation found ${validation.issues.length} issue${validation.issues.length === 1 ? "" : "s"}`,
          status: validation.valid ? "done" : "error",
          path: "engine://validator",
        });
        return validation;
      },
    });

    if (providerResponded) {
      emitStep({
        id: "step_plan",
        kind: "plan",
        label: repairResult.success
          ? `Planned ${repairResult.commands.length} edit${repairResult.commands.length === 1 ? "" : "s"} (${model})`
          : "Plan rejected by validator",
        status: repairResult.success ? "done" : "error",
        path: `provider://${provider}/${model}`,
      });
      return {
        explanation: repairResult.success
          ? repairResult.explanation
          : `AI generated invalid operation(s): ${repairResult.issues.map((i) => i.message).join("; ")}`,
        creativeThinking: lastCreativeThinking,
        aspectRatio: repairResult.success ? lastAspectRatio : null,
        commands: repairResult.success ? repairResult.commands : [],
        providerUsed: provider,
        modelUsed: model,
        isFallback: false,
        route: "model_required",
        steps,
        validationIssues: repairResult.success ? undefined : repairResult.issues,
        timelineVersion,
      };
    }
  } catch (err: any) {
    console.warn("Real AI execution failed, falling back to local intent parser:", err.message);
    const localResult = parseUserPromptToCommands(prompt, clips, currentTime, selectedClipId);
    const validation =
      localResult.commands.length > 0
        ? validateCommands(localResult.commands, clips, currentTime, selectedClipId, activeRegistry)
        : { valid: false, issues: [] };
    emitStep({
      id: "step_plan",
      kind: "plan",
      label:
        validation.valid && localResult.commands.length > 0
          ? `Fallback: ${localResult.commands.length} local edit${localResult.commands.length === 1 ? "" : "s"}`
          : "Provider unreachable — fell back to local engine",
      status: validation.valid && localResult.commands.length > 0 ? "done" : "error",
      path: "local://intent-parser",
    });
    // Surface a clean user-facing message; raw error details stay in console only
    const userFacingExplanation = validation.valid && localResult.commands.length > 0
      ? localResult.summary
      : "I couldn't reach the AI provider. Please check your API key in Settings or try again.";
    return {
      explanation: userFacingExplanation,
      commands: validation.valid ? localResult.commands : [],
      providerUsed: "local-engine",
      modelUsed: "built-in",
      isFallback: true,
      route: "model_required",
      steps,
      validationIssues: validation.valid ? undefined : validation.issues,
      timelineVersion,
    };
  }

  // 2. Graceful fallback when no cloud API key is configured
  const localResult = parseUserPromptToCommands(prompt, clips, currentTime, selectedClipId);
  const validation =
    localResult.commands.length > 0
      ? validateCommands(localResult.commands, clips, currentTime, selectedClipId, activeRegistry)
      : { valid: false, issues: [] };
  emitStep({
    id: "step_plan",
    kind: "plan",
    label:
      localResult.commands.length > 0
        ? `Local engine planned ${localResult.commands.length} edit${localResult.commands.length === 1 ? "" : "s"}`
        : "Local engine: no matching deterministic command",
    status: localResult.commands.length > 0 ? "done" : "skipped",
    path: "local://intent-parser",
  });
  return {
    explanation:
      localResult.commands.length > 0
        ? localResult.summary
        : `No AI provider is configured for this creative request ("${prompt}"). Add an API key or Ollama endpoint in Settings.`,
    commands: validation.valid ? localResult.commands : [],
    providerUsed: "local-engine",
    modelUsed: "built-in",
    isFallback: true,
    route: "model_required",
    steps,
    validationIssues: validation.valid ? undefined : validation.issues,
    timelineVersion,
  };
}
