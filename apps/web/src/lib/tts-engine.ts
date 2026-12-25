import { getStoredUserSettings } from "./ai-service";
import type { CaptionCue } from "./captions-engine";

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
  rate?: number;
}

export interface TtsSynthesisResult {
  blob: Blob;
  durationSec: number;
  provider: "openai" | "native";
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
  const openAiKey =
    (settings.aiProvider === "openai" ? settings.apiKey : "") ||
    settings.whisperApiKey ||
    "";

  if (openAiKey.trim()) {
    const res = await fetch("https://api.openai.com/v1/audio/speech", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${openAiKey.trim()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "tts-1",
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
    "Add an OpenAI API key in Settings or use Loupe Desktop to render TTS audio to the timeline. Preview still works in browser."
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
