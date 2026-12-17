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
import { resolveModelCapabilities } from "./intelligence/model-capabilities";
import { defaultSkillRegistry, type SkillRegistry } from "./intelligence/skills/skill-registry";
import type { EditingPlan } from "./intelligence/editing-planner";
import { verifyTimelineQuality, type QualityVerificationResult } from "./intelligence/quality-verifier";
import { runAgentV2, getRecentAgentRunLogs } from "./intelligence/agent/index";
import type { AgentRunLog, ModelTurnCaller } from "./intelligence/agent/types";
import type { CaptionCue } from "./captions-engine";
import { executeUnifiedAgentRun } from "./ai/executor";
import { defaultRunRecoveryStore } from "./ai/run-recovery";
import { defaultEditSessionStore } from "./ai/edit-session";

export { getRecentAgentRunLogs, defaultRunRecoveryStore, defaultEditSessionStore };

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
  /** Present only when the agent replaced the editor's caption cues. */
  captionCues?: CaptionCue[];
  /** Present only when the agent changed the editor's caption style. */
  captionStyleId?: string;
}

/**
 * Determines whether a generated plan requires explicit user confirmation
 * under the selected execution mode ("auto" | "manual" | "mixed").
 */
export function requiresConfirmationForPlan(
  mode: AgentExecutionMode,
  commands: readonly EngineCommand[],
  aspectRatio?: AspectRatio | null,
  hasCaptionChanges = false
): boolean {
  const hasMutations = commands.length > 0 || Boolean(aspectRatio) || hasCaptionChanges;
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
    commercialOnlyDefault: true,
    stockMediaKeys: {},
  };
}

export function saveUserSettings(patch: Partial<UserSettings>): UserSettings {
  const next = { ...getStoredUserSettings(), ...patch };
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next));
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("loupe-user-settings-updated", { detail: next }));
    }
  } catch (e) {
    console.warn("Failed to save settings to storage", e);
  }
  return next;
}

/**
 * True when an LLM can be called: an API key, an OpenAI-compatible endpoint
 * (LM Studio, vLLM, gateways; a key is optional there), or a local Ollama runtime.
 */
export function isLlmProviderConfigured(settings: UserSettings): boolean {
  if (settings.apiKey?.trim()) return true;
  return resolveModelCapabilities(settings).available;
}

/**
 * Main AI execution service.
 * With a configured provider every prompt goes to the tool-calling agent, which
 * decides what to inspect and edit. The regex intent engine is only the offline
 * fallback for when no provider is configured.
 */
export async function executeAiEditorPrompt({
  prompt,
  chatHistory,
  clips,
  currentTime,
  selectedClipId,
  selectedClipIds,
  attachments,
  timelineVersion = 1,
  aspectRatio = "16:9",
  tracks,
  projectId,
  projectName,
  registry,
  skillRegistry,
  signal,
  customTurnCaller,
  captureFrame,
  onProgress,
  onStep,
  captionCues,
  captionStyleId,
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
  /** Not read: the agent derives the duration from the clips. */
  totalDuration?: number;
  tracks?: TimelineTrack[];
  projectId?: string;
  projectName?: string;
  /** Not read: the agent works from clips and tracks. */
  elements?: readonly CreativeElement[];
  registry?: ResourceRegistry;
  skillRegistry?: SkillRegistry;
  signal?: AbortSignal;
  onProgress?: (stage: string, detail: string) => void;
  onStep?: (step: AgentStep) => void;
  /** Test hook: drives the Agent V2 loop with a scripted model instead of a provider. */
  customTurnCaller?: ModelTurnCaller;
  captureFrame?: (time?: number) => Promise<{ dataUrl?: string }>;
  captionCues?: CaptionCue[];
  captionStyleId?: string;
}): Promise<AiEditorResponse> {
  const activeRegistry = registry ?? defaultResourceRegistry;
  const activeSkillRegistry = skillRegistry ?? defaultSkillRegistry;
  const steps: AgentStep[] = [];
  const emitStep = (step: AgentStep) => {
    const idx = steps.findIndex((s) => s.id === step.id);
    if (idx >= 0) steps[idx] = step;
    else steps.push(step);
    onStep?.(step);
  };

  const settingsSnapshot = getStoredUserSettings();

  const attachmentImages = (attachments ?? [])
    .filter((a) => Boolean(a.frameImageDataUrl))
    .map((a) => ({ label: a.label, dataUrl: a.frameImageDataUrl! }));

  const attachmentContextLines = (attachments ?? []).map((a) => {
    const clipDesc =
      a.clips.length > 0
        ? `clips: ${a.clips.map((c) => `${c.id} "${c.name}" (${c.type}, track=${c.trackId}, ${c.startTime}s+${c.duration}s)`).join(", ")}`
        : "no clips";
    const regionDesc = a.region
      ? ` | selectedRegion: x=${a.region.xPct}%, y=${a.region.yPct}%, w=${a.region.wPct}%, h=${a.region.hPct}%, center=(${a.region.centerXPct}%, ${a.region.centerYPct}%), quadrant=${a.region.quadrant}, frameTime=${a.region.timeSec}s`
      : "";
    return `- ${a.label} (${clipDesc}${regionDesc})`;
  });

  const enrichedPrompt =
    attachmentContextLines.length > 0
      ? `${prompt}\n\n[Attached frame/timeline context${attachmentImages.length > 0 ? " — annotated frame image(s) with amber drawing attached" : ""}:\n${attachmentContextLines.join("\n")}]`
      : prompt;

  if (customTurnCaller) {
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
        images:
          attachmentImages.length > 0
            ? attachmentImages.map((img) => ({
                label: img.label,
                dataUrl: img.dataUrl,
                mimeType: img.dataUrl.startsWith("data:image/png") ? ("image/png" as const) : ("image/jpeg" as const),
              }))
            : undefined,
        customTurnCaller,
      });
      return {
        explanation: v2.explanation,
        aspectRatio: v2.aspectRatio,
        commands: v2.commands,
        providerUsed: v2.providerUsed,
        modelUsed: v2.modelUsed,
        isFallback: v2.usedFallback,
        route: "model_required",
        requiresClarification: v2.requiresClarification,
        clarification: v2.requiresClarification
          ? { question: v2.explanation, options: v2.clarificationOptions }
          : undefined,
        steps: v2.steps,
        timelineVersion,
        agentRunLog: v2.runLog,
      };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        explanation: `The agent run failed: ${message}`,
        commands: [],
        providerUsed: "agent-v2",
        modelUsed: "custom",
        isFallback: true,
        route: "model_required",
        steps,
        timelineVersion,
      };
    }
  }

  if (isLlmProviderConfigured(settingsSnapshot)) {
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
      captionCues,
      captionStyleId,
    });

    return {
      explanation: unified.explanation,
      aspectRatio: unified.aspectRatio,
      commands: unified.commands,
      ...(unified.updatedClips ? { updatedClips: unified.updatedClips } : {}),
      ...(unified.captionCues ? { captionCues: unified.captionCues } : {}),
      ...(unified.captionStyleId !== undefined ? { captionStyleId: unified.captionStyleId } : {}),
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

  onProgress?.("classifying", "No AI provider configured; using the offline intent engine...");
  return runOfflineIntentFallback({
    prompt,
    clips,
    currentTime,
    selectedClipId,
    timelineVersion,
    registry: activeRegistry,
    emitStep,
    steps,
  });
}

/**
 * Offline fallback: keyword/regex intent parsing for when no LLM is configured.
 * It never calls a provider.
 */
function runOfflineIntentFallback({
  prompt,
  clips,
  currentTime,
  selectedClipId,
  timelineVersion,
  registry,
  emitStep,
  steps,
}: {
  prompt: string;
  clips: TimelineClip[];
  currentTime: number;
  selectedClipId?: string | null;
  timelineVersion: number;
  registry: ResourceRegistry;
  emitStep: (step: AgentStep) => void;
  steps: AgentStep[];
}): AiEditorResponse {
  const classification = classifyTask(prompt, clips, currentTime, selectedClipId, registry);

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

  const localResult = parseUserPromptToCommands(prompt, clips, currentTime, selectedClipId);
  const validation =
    localResult.commands.length > 0
      ? validateCommands(localResult.commands, clips, currentTime, selectedClipId, registry)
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
        : `No AI provider is configured for this request ("${prompt}"). Add an API key, a custom endpoint, or an Ollama endpoint in Settings.`,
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
