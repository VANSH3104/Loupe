import { isDesktopApp } from "@/lib/platform";
import type { UserSettings } from "@/types/models";

export type ResourceStatus =
  | "available"
  | "unavailable"
  | "degraded"
  | "unknown";

export type ResourceCategory =
  | "deterministic"
  | "media"
  | "native"
  | "model"
  | "external";

export interface ResourceDefinition {
  id: string;
  name: string;
  category: ResourceCategory;
  status: ResourceStatus;
  description?: string;
  reason?: string;
  capabilities: string[];
  checkedAt?: number;
}

export interface ResourceRegistry {
  get(id: string): ResourceDefinition | undefined;
  getAll(): ResourceDefinition[];
  isAvailable(id: string): boolean;
  hasCapability(capability: string): boolean;
  refreshModelResource(settings?: Partial<UserSettings>): ResourceDefinition;
}

function safeCheck(probe: () => { status: ResourceStatus; reason?: string }): {
  status: ResourceStatus;
  reason?: string;
} {
  try {
    return probe();
  } catch (err: unknown) {
    return {
      status: "unknown",
      reason: err instanceof Error ? err.message : "Resource probe failed",
    };
  }
}

export interface ResourceRegistryOptions {
  isDesktop?: () => boolean;
  hasDom?: () => boolean;
  getSettings?: () => Partial<UserSettings>;
}

export function createResourceRegistry(
  options: ResourceRegistryOptions = {}
): ResourceRegistry {
  const checkDesktop = options.isDesktop ?? isDesktopApp;
  const checkDom = options.hasDom ?? (() => typeof document !== "undefined");
  const getSettings =
    options.getSettings ??
    (() => {
      if (typeof window === "undefined") return {};
      try {
        const raw = localStorage.getItem("studio_user_settings_v1");
        return raw ? (JSON.parse(raw) as Partial<UserSettings>) : {};
      } catch {
        return {};
      }
    });

  const resources = new Map<string, ResourceDefinition>();
  const now = () => Date.now();

  const register = (def: ResourceDefinition) => {
    resources.set(def.id, { ...def, checkedAt: def.checkedAt ?? now() });
  };

  // 1. Verified deterministic TypeScript resources (always available)
  register({
    id: "deterministic.intent_parser",
    name: "Deterministic Intent Parser",
    category: "deterministic",
    status: "available",
    description: "Zero-token English/Hinglish intent parser (ai-intent.ts)",
    capabilities: [
      "intent.parse",
      "intent.color",
      "intent.transform",
      "intent.cut",
      "intent.template",
    ],
  });

  register({
    id: "deterministic.engine_bus",
    name: "Engine Bus",
    category: "deterministic",
    status: "available",
    description: "Authoritative timeline command execution bus (engine-bus.ts)",
    capabilities: [
      "timeline.mutate",
      "timeline.split",
      "timeline.ripple_delete",
      "color.grade",
      "transform.apply",
    ],
  });

  register({
    id: "deterministic.silence_detector",
    name: "Waveform Silence Detector",
    category: "deterministic",
    status: "available",
    description: "Detects dead-air intervals from extracted waveform peaks",
    capabilities: ["audio.silence_detect"],
  });

  register({
    id: "deterministic.template_engine",
    name: "Shareable Template Engine",
    category: "deterministic",
    status: "available",
    description: "Applies built-in pacing, color, and caption templates",
    capabilities: ["template.apply"],
  });

  register({
    id: "deterministic.color_math",
    name: "OpenRV Color & LUT Math",
    category: "deterministic",
    status: "available",
    description: "ASC CDL matrices, spline curves, and LUT presets",
    capabilities: ["color.cdl", "color.curves", "color.lut"],
  });

  // 2. Environment-dependent media resources
  const desktopProbe = safeCheck(() => {
    const desktop = checkDesktop();
    return desktop
      ? { status: "available" }
      : {
          status: "unavailable",
          reason: "Native FFmpeg waveform extraction requires Tauri desktop runtime",
        };
  });

  register({
    id: "media.waveform_extractor",
    name: "Native Waveform Extractor",
    category: "media",
    status: desktopProbe.status,
    reason: desktopProbe.reason,
    description: "FFmpeg PCM downsampling via Tauri IPC",
    capabilities: desktopProbe.status === "available" ? ["media.waveform"] : [],
  });

  const thumbProbe = safeCheck(() => {
    const hasDom = checkDom();
    const desktop = checkDesktop();
    if (desktop || hasDom) return { status: "available" };
    return {
      status: "unavailable",
      reason: "Thumbnail extraction requires browser DOM or Tauri desktop",
    };
  });

  register({
    id: "media.video_thumbnails",
    name: "Video Thumbnail Generator",
    category: "media",
    status: thumbProbe.status,
    reason: thumbProbe.reason,
    capabilities: thumbProbe.status === "available" ? ["media.thumbnails"] : [],
  });

  // 3. Mock/unlinked features — explicitly unavailable so AI never hallucinates them
  register({
    id: "native.whisper_subtitles",
    name: "Local Whisper Transcription",
    category: "native",
    status: "unavailable",
    reason: "SubtitlesPanel is currently a UI stub; native Whisper is not wired",
    capabilities: [],
  });

  register({
    id: "native.audio_dsp",
    name: "Native Audio DSP",
    category: "native",
    status: "unavailable",
    reason: "AudioPanel controls are UI-only; native EBU R128 DSP is not linked",
    capabilities: [],
  });

  // 4. Configured AI provider (lazy check on settings, no network call at startup)
  const evaluateProvider = (overrideSettings?: Partial<UserSettings>): ResourceDefinition => {
    const probe = safeCheck(() => {
      const settings = overrideSettings ?? getSettings();
      const provider = settings.aiProvider || "openai";
      if (provider === "ollama") {
        return settings.ollamaEndpoint
          ? { status: "available" }
          : { status: "degraded", reason: "Using default Ollama localhost endpoint" };
      }
      if (provider === "custom") {
        return settings.customEndpoint
          ? { status: "available" }
          : { status: "unavailable", reason: "Custom AI endpoint URL is not configured" };
      }
      return settings.apiKey && settings.apiKey.trim().length > 0
        ? { status: "available" }
        : { status: "unavailable", reason: `API key for provider "${provider}" is not configured` };
    });

    const def: ResourceDefinition = {
      id: "model.configured_provider",
      name: "Configured LLM Provider",
      category: "model",
      status: probe.status,
      reason: probe.reason,
      capabilities:
        probe.status === "available" || probe.status === "degraded"
          ? ["llm.reasoning"]
          : [],
      checkedAt: now(),
    };
    resources.set(def.id, def);
    return def;
  };

  evaluateProvider();

  return {
    get(id: string) {
      return resources.get(id);
    },
    getAll() {
      return Array.from(resources.values());
    },
    isAvailable(id: string) {
      const r = resources.get(id);
      return r?.status === "available" || r?.status === "degraded";
    },
    hasCapability(capability: string) {
      for (const r of resources.values()) {
        if (
          (r.status === "available" || r.status === "degraded") &&
          r.capabilities.includes(capability)
        ) {
          return true;
        }
      }
      return false;
    },
    refreshModelResource(settings?: Partial<UserSettings>) {
      return evaluateProvider(settings);
    },
  };
}

export const defaultResourceRegistry = createResourceRegistry();
