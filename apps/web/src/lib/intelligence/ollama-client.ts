import type { ModelCapabilities } from "./model-capabilities";

export interface OllamaModelDetails {
  name: string;
  sizeBytes?: number;
  parameterSize?: string;
  quantizationLevel?: string;
  contextWindow: number | null;
  supportsVision: "verified" | "unverified";
  supportsTools: "verified" | "unverified";
}

export interface OllamaServerStatus {
  reachable: boolean;
  endpoint: string;
  models: OllamaModelDetails[];
  error?: string;
}

/**
 * Probes a local Ollama server (/api/tags and optional /api/show) without
 * inferring capabilities solely from model names.
 */
export async function inspectOllamaServer(
  endpoint = "http://localhost:11434",
  options: { timeoutMs?: number; inspectModelName?: string } = {}
): Promise<OllamaServerStatus> {
  const clean = endpoint.replace(/\/$/, "");
  const timeoutMs = options.timeoutMs ?? 4000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(`${clean}/api/tags`, { signal: controller.signal });
    if (!res.ok) {
      return {
        reachable: false,
        endpoint: clean,
        models: [],
        error: `Ollama returned HTTP ${res.status}`,
      };
    }

    const data = await res.json();
    const rawModels: any[] = Array.isArray(data.models) ? data.models : [];
    const models: OllamaModelDetails[] = rawModels.map((m) => ({
      name: String(m.name || "unknown"),
      sizeBytes: typeof m.size === "number" ? m.size : undefined,
      parameterSize: m.details?.parameter_size,
      quantizationLevel: m.details?.quantization_level,
      contextWindow: null,
      supportsVision: "unverified",
      supportsTools: "unverified",
    }));

    if (options.inspectModelName) {
      const target = models.find((m) => m.name === options.inspectModelName);
      if (target) {
        try {
          const showRes = await fetch(`${clean}/api/show`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: target.name }),
            signal: controller.signal,
          });
          if (showRes.ok) {
            const showData = await showRes.json();
            const caps: string[] = Array.isArray(showData.capabilities) ? showData.capabilities : [];
            if (caps.includes("vision")) target.supportsVision = "verified";
            if (caps.includes("tools")) target.supportsTools = "verified";

            const modelInfo = showData.model_info || {};
            for (const [k, v] of Object.entries(modelInfo)) {
              if (k.endsWith("context_length") && typeof v === "number" && v > 0) {
                target.contextWindow = v;
                break;
              }
            }
          }
        } catch {
          // Keep conservative unverified defaults if /api/show fails
        }
      }
    }

    return {
      reachable: true,
      endpoint: clean,
      models,
    };
  } catch (err: unknown) {
    return {
      reachable: false,
      endpoint: clean,
      models: [],
      error: err instanceof Error ? err.message : "Failed to reach Ollama server",
    };
  } finally {
    clearTimeout(timer);
  }
}

export function ollamaDetailsToCapabilities(details: OllamaModelDetails): ModelCapabilities {
  return {
    provider: "ollama",
    modelId: details.name,
    isLocal: true,
    available: true,
    contextWindow: details.contextWindow,
    structuredJson: "advertised",
    toolCalling: details.supportsTools,
    vision: details.supportsVision,
    reason: "Verified via Ollama /api/tags & /api/show",
  };
}
