import type { UserSettings } from "@/types/models";

export type CapabilityVerification = "advertised" | "verified" | "unverified";

export interface ModelCapabilities {
  provider: string;
  modelId: string;
  isLocal: boolean;
  available: boolean;
  contextWindow: number | null;
  structuredJson: CapabilityVerification;
  toolCalling: CapabilityVerification;
  vision: CapabilityVerification;
  reason?: string;
}

/**
 * Inspects provider settings and runtime configuration without assuming
 * vision or structured output solely from a model's name.
 */
export function resolveModelCapabilities(
  settings: Partial<UserSettings>,
  verifiedOverrides?: Partial<Pick<ModelCapabilities, "structuredJson" | "toolCalling" | "vision" | "contextWindow">>
): ModelCapabilities {
  const provider = settings.aiProvider || "openai";
  const modelId = settings.modelName || (provider === "gemini" ? "gemini-2.5-flash" : "gpt-4o");

  if (provider === "ollama") {
    const endpoint = settings.ollamaEndpoint || "http://localhost:11434";
    return {
      provider,
      modelId,
      isLocal: true,
      available: Boolean(endpoint),
      contextWindow: verifiedOverrides?.contextWindow ?? null,
      structuredJson: verifiedOverrides?.structuredJson ?? "advertised", // Ollama format: "json"
      toolCalling: verifiedOverrides?.toolCalling ?? "unverified",
      vision: verifiedOverrides?.vision ?? "unverified",
      reason: "Local Ollama runtime; capabilities depend on loaded weights",
    };
  }

  const hasKey = Boolean(settings.apiKey && settings.apiKey.trim().length > 0);
  const isCustom = provider === "custom";
  const available = isCustom ? Boolean(settings.customEndpoint) : hasKey;

  if (provider === "openai") {
    return {
      provider,
      modelId,
      isLocal: false,
      available,
      contextWindow: verifiedOverrides?.contextWindow ?? 128000,
      structuredJson: verifiedOverrides?.structuredJson ?? "advertised",
      toolCalling: verifiedOverrides?.toolCalling ?? "advertised",
      vision: verifiedOverrides?.vision ?? "unverified",
      reason: available ? undefined : "OpenAI API key not configured",
    };
  }

  if (provider === "anthropic") {
    return {
      provider,
      modelId,
      isLocal: false,
      available,
      contextWindow: verifiedOverrides?.contextWindow ?? 200000,
      structuredJson: verifiedOverrides?.structuredJson ?? "unverified",
      toolCalling: verifiedOverrides?.toolCalling ?? "advertised",
      vision: verifiedOverrides?.vision ?? "unverified",
      reason: available ? undefined : "Anthropic API key not configured",
    };
  }

  if (provider === "gemini") {
    return {
      provider,
      modelId,
      isLocal: false,
      available,
      contextWindow: verifiedOverrides?.contextWindow ?? 1000000,
      structuredJson: verifiedOverrides?.structuredJson ?? "advertised",
      toolCalling: verifiedOverrides?.toolCalling ?? "advertised",
      vision: verifiedOverrides?.vision ?? "unverified",
      reason: available ? undefined : "Gemini API key not configured",
    };
  }

  return {
    provider,
    modelId,
    isLocal: false,
    available,
    contextWindow: verifiedOverrides?.contextWindow ?? null,
    structuredJson: verifiedOverrides?.structuredJson ?? "unverified",
    toolCalling: verifiedOverrides?.toolCalling ?? "unverified",
    vision: verifiedOverrides?.vision ?? "unverified",
    reason: available ? undefined : "Custom endpoint not configured",
  };
}
