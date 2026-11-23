import type { EngineCommand, TimelineClip } from "@/types/editor";
import type { UserSettings } from "@/types/models";
import { parseUserPromptToCommands } from "./ai-intent";

const SETTINGS_STORAGE_KEY = "studio_user_settings_v1";

export interface AiEditorResponse {
  explanation: string;
  aspectRatio?: "16:9" | "9:16" | "1:1" | null;
  commands: EngineCommand[];
  providerUsed: string;
  modelUsed: string;
  isFallback?: boolean;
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

/**
 * Builds the compact structured prompt for real LLM reasoning.
 */
function buildEditorSystemPrompt(): string {
  return `You are a precision video editing AI engine integrated into a professional desktop NLE (like DaVinci Resolve / Premiere Pro).
Your job is to translate user instructions (in English, Hindi, or Hinglish) into structured timeline commands.

You MUST respond ONLY with a valid JSON object matching this schema:
{
  "explanation": "Concise 1-sentence description of the edit performed",
  "aspectRatio": "16:9" | "9:16" | "1:1" | null,
  "commands": [
    {
      "type": "CLIP_TRANSFORM" | "CLIP_MIRROR" | "CLIP_SPLIT" | "RIPPLE_DELETE" | "APPLY_PIP" | "APPLY_KEN_BURNS" | "CLIP_SPEED" | "SET_ASPECT_RATIO" | "DYNAMIC_OPERATION",
      "clipId": "clip_id_string (optional, defaults to selected or first relevant clip)",
      "transform": { "scale": { "x": 1.25, "y": 1.25 }, "position": { "x": 0, "y": 0 } },
      "splitTime": 4.5,
      "ranges": [{ "start": 1.2, "end": 3.4 }],
      "horizontal": true,
      "vertical": false,
      "corner": "top-right" | "bottom-right" | "top-left" | "bottom-left",
      "scale": 0.28,
      "speed": 1.5,
      "aspectRatio": "9:16"
    }
  ]
}

Available Operations:
1. "CLIP_TRANSFORM": Scales, zooms, or repositions visual clips. E.g. Zoom in: scale {x: 1.35, y: 1.35}. Zoom out: scale {x: 0.8, y: 0.8}.
2. "CLIP_MIRROR": Flips clip horizontally or vertically.
3. "CLIP_SPLIT": Cuts clip at splitTime (in seconds).
4. "RIPPLE_DELETE": Deletes specified time ranges across the timeline and shifts subsequent clips left. E.g. silence or pause cutting.
5. "APPLY_PIP": Shrinks clip and docks it into a corner (e.g. "top-right", scale: 0.28).
6. "APPLY_KEN_BURNS": Applies slow cinematic zoom/pan across clip duration.
7. "CLIP_SPEED": Changes playback speed (e.g. 0.5 for slow-mo, 1.5 or 2.0 for fast).
8. "SET_ASPECT_RATIO": Sets frame aspect ratio ("9:16" for Reels/Shorts/TikTok, "16:9" for YouTube/Cinema, "1:1" for Square).

Guidelines:
- Match the user's intent precisely.
- If the user specifies or asks to cut pauses/silences or delete ranges, emit RIPPLE_DELETE with start & end.
- If the user asks for vertical video, Reels, Shorts, set aspectRatio to "9:16".
- If the user refers to "selected clip" or "this clip", use the selectedClipId provided in context.
- Keep the explanation professional and concise.`;
}

function buildTimelineContext(
  clips: TimelineClip[],
  currentTime: number,
  selectedClipId?: string | null
): string {
  const selectedClip = clips.find((c) => c.id === selectedClipId);
  const clipsSummary = clips.map((c) => {
    return `- [${c.id}] Track: ${c.trackId.toUpperCase()}, Name: "${c.name}", Type: ${c.type || "video"}, In: ${c.start.toFixed(2)}s, Dur: ${c.duration.toFixed(2)}s${c.id === selectedClipId ? " (SELECTED)" : ""}`;
  }).join("\n");

  return `Current Timeline State:
- Playhead Time: ${currentTime.toFixed(2)}s
- Selected Clip ID: ${selectedClipId || "None"} ${selectedClip ? `("${selectedClip.name}")` : ""}
- Clips on Timeline (${clips.length} total):
${clipsSummary || "No clips currently on timeline"}`;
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
  clips,
  currentTime,
  selectedClipId,
}: {
  prompt: string;
  clips: TimelineClip[];
  currentTime: number;
  selectedClipId?: string | null;
}): Promise<AiEditorResponse> {
  const settings = getStoredUserSettings();
  const provider = settings.aiProvider || "openai";
  const apiKey = settings.apiKey?.trim() || "";
  const model = settings.modelName || "gpt-4o";

  const systemPrompt = buildEditorSystemPrompt();
  const timelineContext = buildTimelineContext(clips, currentTime, selectedClipId);
  const userMessage = `${timelineContext}\n\nUser Request: "${prompt}"`;

  // 1. Try real AI provider if credentials / endpoint are set
  try {
    let resultJson: any = null;

    if (provider === "gemini" && apiKey) {
      resultJson = await callGemini(apiKey, model, systemPrompt, userMessage);
    } else if (provider === "ollama") {
      resultJson = await callOllama(settings.ollamaEndpoint || "http://localhost:11434", model, systemPrompt, userMessage);
    } else if ((provider === "openai" || provider === "custom") && (apiKey || provider === "custom")) {
      const endpoint = provider === "custom" ? (settings.customEndpoint || "https://api.openai.com/v1") : "https://api.openai.com/v1";
      resultJson = await callOpenAiCompatible(endpoint, apiKey, model, systemPrompt, userMessage);
    } else if (provider === "anthropic" && apiKey) {
      resultJson = await callAnthropic(apiKey, model, systemPrompt, userMessage);
    }

    if (resultJson && typeof resultJson === "object") {
      const commands: EngineCommand[] = Array.isArray(resultJson.commands) ? resultJson.commands : [];
      return {
        explanation: resultJson.explanation || `Executed prompt: "${prompt}"`,
        aspectRatio: resultJson.aspectRatio || null,
        commands,
        providerUsed: provider,
        modelUsed: model,
        isFallback: false,
      };
    }
  } catch (err: any) {
    console.warn("Real AI execution failed, falling back to local intent parser:", err);
    // Don't swallow error silently; pass it along in explanation so user knows why
    const localResult = parseUserPromptToCommands(prompt, clips, currentTime, selectedClipId);
    return {
      explanation: `${localResult.summary} (Note: Cloud AI ping failed: ${err.message || "check API key/network"}; executed via local engine)`,
      commands: localResult.commands,
      providerUsed: "local-engine",
      modelUsed: "built-in",
      isFallback: true,
    };
  }

  // 2. Graceful fallback when no cloud API key is configured
  const localResult = parseUserPromptToCommands(prompt, clips, currentTime, selectedClipId);
  return {
    explanation: localResult.summary,
    commands: localResult.commands,
    providerUsed: "local-engine",
    modelUsed: "built-in",
    isFallback: true,
  };
}
