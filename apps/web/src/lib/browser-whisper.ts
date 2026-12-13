/**
 * Zero-Config In-Browser Local Whisper Transcription
 *
 * Uses @huggingface/transformers (Xenova/whisper-tiny.en) with WebAudio
 * 16 kHz mono decoding so any audio/video clip (including `blob:` and `asset://`
 * URLs) can be transcribed locally without installing whisper-cli or needing an
 * API key.
 */

import { isFillerWord, type TranscriptWord } from "./captions-engine";

type AsrPipeline = (
  audio: Float32Array,
  options?: Record<string, unknown>
) => Promise<{
  text?: string;
  chunks?: Array<{ text: string; timestamp: [number | null, number | null] }>;
}>;

let cachedPipelinePromise: Promise<AsrPipeline> | null = null;

async function getWhisperPipeline(
  onStatus?: (msg: string) => void
): Promise<AsrPipeline> {
  if (cachedPipelinePromise) return cachedPipelinePromise;

  cachedPipelinePromise = (async () => {
    onStatus?.("Loading local Whisper model...");
    const { pipeline, env } = await import("@huggingface/transformers");
    env.allowLocalModels = false;
    const asr = await pipeline(
      "automatic-speech-recognition",
      "Xenova/whisper-tiny.en",
      {
        dtype: "q8",
        progress_callback: (info: { status?: string; progress?: number }) => {
          if (info?.status === "progress" && typeof info.progress === "number") {
            onStatus?.(`Downloading Whisper model (${Math.round(info.progress)}%)...`);
          }
        },
      }
    );
    return asr as unknown as AsrPipeline;
  })();

  try {
    return await cachedPipelinePromise;
  } catch (err) {
    cachedPipelinePromise = null;
    throw err;
  }
}

/**
 * Decodes an audio/video URL (or ArrayBuffer) into a 16 kHz mono Float32Array.
 */
export async function decodeMediaToMono16k(mediaUrl: string): Promise<Float32Array> {
  console.info("[browser-whisper] fetching mediaUrl:", mediaUrl);
  const res = await fetch(mediaUrl);
  const contentType = res.headers.get("content-type") || "unknown";
  if (!res.ok) {
    console.warn("[browser-whisper] fetch failed:", { mediaUrl, status: res.status, contentType });
    throw new Error(`Could not read media audio (HTTP ${res.status}, url=${mediaUrl.slice(0, 80)})`);
  }
  const arrayBuf = await res.arrayBuffer();
  console.info("[browser-whisper] fetched bytes:", {
    mediaUrl: mediaUrl.slice(0, 80),
    byteLength: arrayBuf.byteLength,
    contentType,
  });
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const decodeCtx = new AudioCtx();

  try {
    const decoded = await decodeCtx.decodeAudioData(arrayBuf.slice(0));
    console.info("[browser-whisper] decoded audio:", {
      duration: decoded.duration,
      sampleRate: decoded.sampleRate,
      channels: decoded.numberOfChannels,
    });
    const targetRate = 16000;
    const targetLength = Math.max(1, Math.ceil(decoded.duration * targetRate));
    const offline = new OfflineAudioContext(1, targetLength, targetRate);
    const src = offline.createBufferSource();
    src.buffer = decoded;
    src.connect(offline.destination);
    src.start(0);
    const rendered = await offline.startRendering();
    return rendered.getChannelData(0);
  } catch (err) {
    console.error("[browser-whisper] decodeAudioData failed:", {
      mediaUrl: mediaUrl.slice(0, 80),
      byteLength: arrayBuf.byteLength,
      contentType,
      err,
    });
    throw err;
  } finally {
    await decodeCtx.close().catch(() => {});
  }
}

/**
 * Pure helper converting Whisper `chunks` (word-level or phrase-level) into
 * timeline-aligned `TranscriptWord[]`.
 */
export function normalizeAsrChunksToWords(
  output: {
    text?: string;
    chunks?: Array<{ text: string; timestamp: [number | null, number | null] }>;
  },
  timelineOffsetSec = 0
): TranscriptWord[] {
  const chunks = output.chunks ?? [];
  const words: TranscriptWord[] = [];

  for (const chunk of chunks) {
    const rawText = (chunk.text || "").trim();
    if (!rawText) continue;

    const start = Math.max(0, Number(chunk.timestamp?.[0] ?? 0) + timelineOffsetSec);
    const rawEnd = chunk.timestamp?.[1];
    const tokens = rawText.split(/\s+/).filter(Boolean);

    if (tokens.length <= 1) {
      const end =
        rawEnd != null && Number.isFinite(rawEnd)
          ? Math.max(start + 0.08, rawEnd + timelineOffsetSec)
          : start + Math.max(0.24, rawText.length * 0.06);
      words.push({
        text: rawText,
        start: Number(start.toFixed(3)),
        end: Number(end.toFixed(3)),
        isFiller: isFillerWord(rawText),
      });
    } else {
      const totalDur =
        rawEnd != null && Number.isFinite(rawEnd)
          ? Math.max(0.2 * tokens.length, rawEnd + timelineOffsetSec - start)
          : tokens.length * 0.32;
      const step = totalDur / tokens.length;
      tokens.forEach((tok, i) => {
        const wStart = start + i * step;
        const wEnd = wStart + step * 0.92;
        words.push({
          text: tok,
          start: Number(wStart.toFixed(3)),
          end: Number(Math.max(wStart + 0.08, wEnd).toFixed(3)),
          isFiller: isFillerWord(tok),
        });
      });
    }
  }

  return words;
}

/**
 * Transcribes a media URL locally in the browser using Whisper and returns
 * word-level timestamps aligned to `timelineOffsetSec`.
 */
export async function transcribeMediaInBrowser(
  mediaUrl: string,
  timelineOffsetSec = 0,
  onStatus?: (msg: string) => void
): Promise<TranscriptWord[]> {
  onStatus?.("Decoding audio track...");
  const pcm16k = await decodeMediaToMono16k(mediaUrl);
  const asr = await getWhisperPipeline(onStatus);
  onStatus?.("Transcribing speech...");
  const result = await asr(pcm16k, {
    chunk_length_s: 30,
    stride_length_s: 5,
    return_timestamps: "word",
  });
  return normalizeAsrChunksToWords(result, timelineOffsetSec);
}
