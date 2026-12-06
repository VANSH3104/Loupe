import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { wrapLanguageModel, type LanguageModel, type LanguageModelMiddleware } from "ai";
import type { UserSettings } from "@/types/models";

/**
 * OpenChatCut-style finishReason normalization middleware:
 * OpenAI-compatible gateways that end a tool-calling turn with a non-standard
 * finish_reason ("other") would otherwise skip tool execution.
 */
export const toolCallFinishReasonMiddleware: LanguageModelMiddleware = {
  specificationVersion: "v3",
  wrapGenerate: async ({ doGenerate }) => {
    const result = await doGenerate();
    const calledTools = result.content.some(
      (part) => part.type === "tool-call" && !part.providerExecuted
    );
    if (calledTools && result.finishReason.unified === "other") {
      return {
        ...result,
        finishReason: { ...result.finishReason, unified: "tool-calls" },
      };
    }
    return result;
  },
  wrapStream: async ({ doStream }) => {
    const { stream, ...rest } = await doStream();
    let calledTools = false;
    return {
      ...rest,
      stream: stream.pipeThrough(
        new TransformStream({
          transform(part: any, controller) {
            if (part.type === "tool-call" && !part.providerExecuted) {
              calledTools = true;
            }
            if (
              part.type === "finish" &&
              calledTools &&
              part.finishReason?.unified === "other"
            ) {
              controller.enqueue({
                ...part,
                finishReason: { ...part.finishReason, unified: "tool-calls" },
              });
              return;
            }
            controller.enqueue(part);
          },
        })
      ),
    };
  },
};

function normalizeBaseUrl(url: string | undefined, fallback: string): string {
  const raw = (url || fallback).trim().replace(/\/+$/, "");
  return raw || fallback;
}

export function createAiSdkLanguageModel(settings: UserSettings): {
  model: LanguageModel;
  providerId: string;
  modelId: string;
} {
  const providerId = settings.aiProvider || "openai";
  const apiKey = (settings.apiKey || "").trim();

  if (providerId === "anthropic") {
    const modelId = settings.modelName || "claude-3-7-sonnet-latest";
    const anthropic = createAnthropic({
      apiKey,
      ...(settings.customEndpoint?.trim()
        ? { baseURL: normalizeBaseUrl(settings.customEndpoint, "https://api.anthropic.com/v1") }
        : {}),
      headers: {
        "anthropic-dangerous-direct-browser-access": "true",
      },
    });
    return {
      model: wrapLanguageModel({
        model: anthropic(modelId),
        middleware: toolCallFinishReasonMiddleware,
      }),
      providerId,
      modelId,
    };
  }

  if (providerId === "gemini") {
    const modelId = settings.modelName || "gemini-2.5-flash";
    const google = createGoogleGenerativeAI({
      apiKey,
      ...(settings.customEndpoint?.trim()
        ? { baseURL: normalizeBaseUrl(settings.customEndpoint, "https://generativelanguage.googleapis.com/v1beta") }
        : {}),
    });
    return {
      model: wrapLanguageModel({
        model: google(modelId),
        middleware: toolCallFinishReasonMiddleware,
      }),
      providerId,
      modelId,
    };
  }

  if (providerId === "ollama") {
    const modelId = settings.modelName || "llama3.3:latest";
    const ollamaBase = `${normalizeBaseUrl(settings.ollamaEndpoint, "http://localhost:11434")}/v1`;
    const compatible = createOpenAICompatible({
      name: "ollama",
      baseURL: ollamaBase,
      apiKey: apiKey || "ollama",
    });
    return {
      model: wrapLanguageModel({
        model: compatible(modelId),
        middleware: toolCallFinishReasonMiddleware,
      }),
      providerId,
      modelId,
    };
  }

  if (providerId === "custom") {
    const modelId = settings.modelName || "custom-model-id";
    const customBase = normalizeBaseUrl(settings.customEndpoint, "https://api.openai.com/v1");
    const compatible = createOpenAICompatible({
      name: "custom",
      baseURL: customBase,
      apiKey: apiKey || "custom-key",
    });
    return {
      model: wrapLanguageModel({
        model: compatible(modelId),
        middleware: toolCallFinishReasonMiddleware,
      }),
      providerId,
      modelId,
    };
  }

  const modelId = settings.modelName || "gpt-4o";
  const openai = createOpenAI({
    apiKey,
    ...(settings.customEndpoint?.trim()
      ? { baseURL: normalizeBaseUrl(settings.customEndpoint, "https://api.openai.com/v1") }
      : {}),
  });
  return {
    model: wrapLanguageModel({
      model: openai(modelId),
      middleware: toolCallFinishReasonMiddleware,
    }),
    providerId,
    modelId,
  };
}
