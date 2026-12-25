import { getStoredUserSettings } from "./ai-service";
import type { CaptionCue } from "./captions-engine";

export type TtsProviderMode = "auto" | "openai" | "elevenlabs" | "custom";

export interface CustomTtsVoice {
  id: string;
  label: string;
  voiceId: string;
  provider: "elevenlabs" | "openai" | "custom";
}

export interface CustomTtsConfig {
  provider: TtsProviderMode;
  elevenLabsApiKey: string;
  elevenLabsVoiceId: string;
  openAiTtsKey: string;
  openAiModel: "tts-1" | "tts-1-hd";
  customEndpoint: string;
  customApiKey: string;
  customModel: string;
  customVoice: string;
  customVoices: CustomTtsVoice[];
}

const CUSTOM_TTS_STORAGE_KEY = "loupe_custom_tts_v1";

export const DEFAULT_CUSTOM_TTS_CONFIG: CustomTtsConfig = {
  provider: "auto",
  elevenLabsApiKey: "",
  elevenLabsVoiceId: "21m00Tcm4TlvDq8ikWAM",
  openAiTtsKey: "",
  openAiModel: "tts-1",
  customEndpoint: "http://127.0.0.1:8880/v1",
  customApiKey: "",
  customModel: "kokoro",
  customVoice: "af_heart",
  customVoices: [],
};

export function getCustomTtsConfig(): CustomTtsConfig {
  if (typeof window === "undefined") return DEFAULT_CUSTOM_TTS_CONFIG;
  try {
    const raw = window.localStorage.getItem(CUSTOM_TTS_STORAGE_KEY);
    if (!raw) return DEFAULT_CUSTOM_TTS_CONFIG;
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_CUSTOM_TTS_CONFIG,
      ...parsed,
      customVoices: Array.isArray(parsed?.customVoices) ? parsed.customVoices : [],
    };
  } catch {
    return DEFAULT_CUSTOM_TTS_CONFIG;
  }
}

export function saveCustomTtsConfig(config: CustomTtsConfig): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(CUSTOM_TTS_STORAGE_KEY, JSON.stringify(config));
    window.dispatchEvent(new CustomEvent("loupe-tts-config-updated"));
  } catch {}
}

export const OPENAI_TTS_VOICES = [
  { id: "alloy", label: "Alloy (Balanced)" },
  { id: "nova", label: "Nova (Warm)" },
  { id: "echo", label: "Echo (Crisp)" },
  { id: "fable", label: "Fable (Expressive)" },
  { id: "onyx", label: "Onyx (Deep)" },
  { id: "shimmer", label: "Shimmer (Soft)" },
] as const;

export interface TtsSynthesisOptions {
  text: string;
  voice?: string;
  openAiVoice?: string;
  customVoiceId?: string;
  rate?: number;
}

export interface TtsSynthesisResult {
  blob: Blob;
  durationSec: number;
  provider: "openai" | "elevenlabs" | "custom" | "native";
}

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function measureAudioBlobDuration(blob: Blob): Promise<number> {
  if (typeof window === "undefined") return 2.5;
  const arrayBuffer = await blob.arrayBuffer();
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (AudioCtx) {
    const ctx = new AudioCtx();
    try {
      const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
      if (Number.isFinite(decoded.duration) && decoded.duration > 0.05) {
        return Number(decoded.duration.toFixed(3));
      }
    } finally {
      await ctx.close().catch(() => {});
    }
  }
  return 2.5;
}

export function previewTtsInBrowser(
  text: string,
  voiceName?: string,
  rate = 1.0,
  onEnd?: () => void
): boolean {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    return false;
  }
  const trimmed = text.trim();
  if (!trimmed) return false;
  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(trimmed);
  utter.rate = Math.max(0.5, Math.min(2.0, rate));
  if (voiceName) {
    const match = window.speechSynthesis.getVoices().find((v) => v.name === voiceName);
    if (match) utter.voice = match;
  }
  if (onEnd) {
    utter.onend = onEnd;
    utter.onerror = onEnd;
  }
  window.speechSynthesis.speak(utter);
  return true;
}

export function stopTtsPreview(): void {
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }
}

export async function synthesizeTtsToBlob(
  options: TtsSynthesisOptions
): Promise<TtsSynthesisResult> {
  const trimmed = options.text.trim();
  if (!trimmed) {
    throw new Error("Enter script text before generating audio.");
  }
  const rate = Math.max(0.5, Math.min(2.0, options.rate ?? 1.0));
  const settings = getStoredUserSettings();
  const customCfg = getCustomTtsConfig();
  const openAiKey =
    customCfg.openAiTtsKey.trim() ||
    (settings.aiProvider === "openai" ? settings.apiKey : "") ||
    settings.whisperApiKey ||
    "";

  const activeProvider =
    customCfg.provider !== "auto"
      ? customCfg.provider
      : customCfg.elevenLabsApiKey.trim()
      ? "elevenlabs"
      : openAiKey.trim()
      ? "openai"
      : "auto";

  if (activeProvider === "elevenlabs") {
    const apiKey = customCfg.elevenLabsApiKey.trim();
    if (!apiKey) throw new Error("ElevenLabs API key is required in Settings → Speech.");
    const voiceId = (options.customVoiceId || customCfg.elevenLabsVoiceId || "21m00Tcm4TlvDq8ikWAM").trim();
    const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`, {
      method: "POST",
      headers: {
        "xi-api-key": apiKey,
        "Content-Type": "application/json",
        Accept: "audio/mpeg",
      },
      body: JSON.stringify({
        text: trimmed,
        model_id: "eleven_multilingual_v2",
      }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => res.statusText);
      throw new Error(`ElevenLabs TTS failed (${res.status}): ${errText}`);
    }
    const blob = await res.blob();
    const durationSec = await measureAudioBlobDuration(blob);
    return { blob, durationSec, provider: "elevenlabs" };
  }

  if (activeProvider === "custom") {
    const base = customCfg.customEndpoint.trim().replace(/\/$/, "");
    if (!base) throw new Error("Custom TTS endpoint URL is required in Settings → Speech.");
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (customCfg.customApiKey.trim()) {
      headers["Authorization"] = `Bearer ${customCfg.customApiKey.trim()}`;
    }
    const res = await fetch(`${base}/audio/speech`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: customCfg.customModel.trim() || "kokoro",
        voice: (options.customVoiceId || customCfg.customVoice || "af_heart").trim(),
        input: trimmed,
        speed: rate,
      }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => res.statusText);
      throw new Error(`Custom TTS failed (${res.status}): ${errText}`);
    }
    const blob = await res.blob();
    const durationSec = await measureAudioBlobDuration(blob);
    return { blob, durationSec, provider: "custom" };
  }

  if (activeProvider === "openai" || (activeProvider === "auto" && openAiKey.trim())) {
    if (!openAiKey.trim()) throw new Error("OpenAI API key is required in Settings → Speech or AI.");
    const res = await fetch("https://api.openai.com/v1/audio/speech", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${openAiKey.trim()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: customCfg.openAiModel || "tts-1",
        voice: options.openAiVoice || "alloy",
        input: trimmed,
        speed: rate,
      }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => res.statusText);
      throw new Error(`OpenAI TTS failed (${res.status}): ${errText}`);
    }
    const blob = await res.blob();
    const durationSec = await measureAudioBlobDuration(blob);
    return { blob, durationSec, provider: "openai" };
  }

  if (isTauriRuntime()) {
    const { invoke } = await import("@tauri-apps/api/core");
    const bytes = await invoke<number[]>("synthesize_tts_wav", {
      text: trimmed,
      voice: options.voice || null,
      rate,
    });
    const blob = new Blob([new Uint8Array(bytes)], { type: "audio/wav" });
    const durationSec = await measureAudioBlobDuration(blob);
    return { blob, durationSec, provider: "native" };
  }

  throw new Error(
    "Configure a TTS provider in Settings → Speech (ElevenLabs, OpenAI, or Custom Endpoint), or use Loupe Desktop."
  );
}

/**
 * Splits a script into timed CaptionCues proportionally by word count across
 * [startSec, startSec + durationSec] so generated TTS clips get instant synced captions.
 */
export function buildSyncedCaptionsFromScript(
  text: string,
  startSec: number,
  durationSec: number,
  maxWordsPerCue = 6
): CaptionCue[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0 || durationSec <= 0) return [];

  const chunks: string[][] = [];
  for (let i = 0; i < words.length; i += maxWordsPerCue) {
    chunks.push(words.slice(i, i + maxWordsPerCue));
  }

  const totalWords = words.length;
  const cues: CaptionCue[] = [];
  let cursor = Math.max(0, startSec);

  for (let i = 0; i < chunks.length; i++) {
    const chunkWords = chunks[i];
    const isLast = i === chunks.length - 1;
    const chunkDur = isLast
      ? Math.max(0.2, startSec + durationSec - cursor)
      : (chunkWords.length / totalWords) * durationSec;
    const end = Number((cursor + chunkDur).toFixed(3));
    cues.push({
      id: `tts_cue_${Date.now()}_${i}`,
      start: Number(cursor.toFixed(3)),
      end,
      text: chunkWords.join(" "),
    });
    cursor = end;
  }

  return cues;
}
