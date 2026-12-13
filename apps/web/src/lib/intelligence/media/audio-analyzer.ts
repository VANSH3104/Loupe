import type { TimelineClip } from "@/types/editor";
import { detectSilenceRanges } from "@/lib/engine-bus";
import type { ResourceRegistry } from "../resource-registry";
import type { AudioAnalysisDetailStatus, BeatEvent, TimeRange } from "./media-types";

/**
 * Deterministic onset-flux beat detector over extracted waveform peaks.
 * Returns an empty array when waveform data is unavailable — never fabricates beats.
 */
export function analyzeBeatsFromWaveform(
  waveform: number[] | undefined,
  totalDuration: number,
  minBeatIntervalSec = 0.3
): BeatEvent[] {
  if (!Array.isArray(waveform) || waveform.length < 4 || totalDuration <= 0) {
    return [];
  }

  const samplesPerSec = waveform.length / totalDuration;
  const minSamplesBetween = Math.max(1, Math.floor(minBeatIntervalSec * samplesPerSec));

  // Compute local energy flux (positive upward jumps above local mean)
  const mean = waveform.reduce((acc, v) => acc + v, 0) / waveform.length;
  const fluxThreshold = Math.max(0.12, mean * 0.65);

  const beats: BeatEvent[] = [];
  let lastBeatIdx = -minSamplesBetween;

  for (let i = 1; i < waveform.length - 1; i++) {
    const flux = waveform[i] - waveform[i - 1];
    const isLocalPeak = waveform[i] >= waveform[i - 1] && waveform[i] >= waveform[i + 1];

    if (isLocalPeak && flux >= fluxThreshold && i - lastBeatIdx >= minSamplesBetween) {
      lastBeatIdx = i;
      beats.push({
        timestamp: Number((i / samplesPerSec).toFixed(3)),
        strength: Number(Math.min(1, waveform[i]).toFixed(3)),
        source: "waveform_flux",
      });
    }
  }

  return beats;
}

export interface ClipAudioAnalysis {
  hasAudio: boolean;
  waveformAvailable: boolean;
  speechAvailable: boolean;
  transcriptAvailable: boolean;
  detailStatus: AudioAnalysisDetailStatus;
  silenceRanges: TimeRange[];
  beats: BeatEvent[];
  status: "complete" | "partial" | "unavailable";
}

export function analyzeAudioForClip(
  clip: TimelineClip,
  registry: ResourceRegistry
): ClipAudioAnalysis {
  if (clip.type === "image" || clip.type === "text") {
    return {
      hasAudio: false,
      waveformAvailable: false,
      speechAvailable: false,
      transcriptAvailable: false,
      detailStatus: "no_audio",
      silenceRanges: [],
      beats: [],
      status: "unavailable",
    };
  }

  const hasWaveform = Array.isArray(clip.waveform) && clip.waveform.length > 0;
  if (!hasWaveform) {
    return {
      hasAudio: true,
      waveformAvailable: false,
      speechAvailable: false,
      transcriptAvailable: false,
      detailStatus: "not_analyzed",
      silenceRanges: [],
      beats: [],
      status: "unavailable",
    };
  }

  const silenceRanges = registry.hasCapability("audio.silence_detect")
    ? detectSilenceRanges(clip.waveform, clip.duration, 0.08, 0.35)
    : [];

  const beats = analyzeBeatsFromWaveform(clip.waveform, clip.duration);
  const whisperReady = registry.isAvailable("native.whisper_subtitles");

  return {
    hasAudio: true,
    waveformAvailable: true,
    speechAvailable: whisperReady,
    transcriptAvailable: false,
    detailStatus: whisperReady ? "analyzed" : "speech_transcription_unavailable",
    silenceRanges,
    beats,
    status: whisperReady ? "complete" : "partial",
  };
}
