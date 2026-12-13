import type { TimelineClip } from "@/types/editor";
import type { ResourceRegistry } from "../resource-registry";
import type { MediaAnalysis, MediaAnalysisSummary } from "./media-types";
import { sampleRepresentativeFrames } from "./frame-sampler";
import { detectScenesFromClip } from "./scene-detector";
import { analyzeAudioForClip } from "./audio-analyzer";

const analysisCache = new Map<string, MediaAnalysis>();

export function clearMediaAnalysisCache() {
  analysisCache.clear();
}

export interface AnalyzeMediaOptions {
  sampleFrames?: boolean;
  framesPerClip?: number;
  concurrency?: number;
  signal?: AbortSignal;
}

export async function analyzeSingleClip(
  clip: TimelineClip,
  registry: ResourceRegistry,
  options: AnalyzeMediaOptions = {}
): Promise<MediaAnalysis> {
  const waveLen = clip.waveform?.length ?? 0;
  const cacheKey = `${clip.id}:${clip.duration.toFixed(2)}:${waveLen}:${Boolean(options.sampleFrames)}:${clip.offline ? "off" : "on"}`;

  if (analysisCache.has(cacheKey)) {
    return analysisCache.get(cacheKey)!;
  }

  if (clip.offline || (clip.type !== "text" && clip.type !== "image" && !clip.url && !clip.filePath && waveLen === 0)) {
    const unavailableResult: MediaAnalysis = {
      assetId: clip.id,
      clipName: clip.name,
      duration: clip.duration,
      analysisStatus: {
        video: "unavailable",
        audio: "unavailable",
      },
    };
    return unavailableResult;
  }

  const isVisual = clip.type !== "audio";
  const scenes = isVisual ? detectScenesFromClip(clip) : [];
  const frames =
    isVisual && options.sampleFrames
      ? await sampleRepresentativeFrames(clip, {
          count: options.framesPerClip ?? 2,
          signal: options.signal,
          useNative: registry.isAvailable("media.ffmpeg"),
        })
      : [];

  const audioResult = analyzeAudioForClip(clip, registry);

  const result: MediaAnalysis = {
    assetId: clip.id,
    clipName: clip.name,
    duration: Number(clip.duration.toFixed(3)),
    video: isVisual
      ? {
          scenes,
          representativeFrames: frames,
        }
      : undefined,
    audio: {
      hasAudio: audioResult.hasAudio,
      waveformAvailable: audioResult.waveformAvailable,
      speechAvailable: audioResult.speechAvailable,
      transcriptAvailable: audioResult.transcriptAvailable,
      detailStatus: audioResult.detailStatus,
      silenceRanges: audioResult.silenceRanges,
      beats: audioResult.beats,
    },
    analysisStatus: {
      video: isVisual ? (scenes.length > 0 ? "partial" : "unavailable") : "unavailable",
      audio: audioResult.status,
    },
  };

  analysisCache.set(cacheKey, result);
  return result;
}

/**
 * Runs bounded-concurrency media analysis across timeline clips without
 * exposing raw filesystem paths.
 */
export async function analyzeMediaAssets(
  clips: TimelineClip[],
  registry: ResourceRegistry,
  options: AnalyzeMediaOptions = {}
): Promise<MediaAnalysis[]> {
  const concurrency = Math.max(1, Math.min(6, options.concurrency ?? 3));
  const results: MediaAnalysis[] = new Array(clips.length);
  let cursor = 0;

  const worker = async () => {
    while (cursor < clips.length) {
      if (options.signal?.aborted) return;
      const idx = cursor++;
      results[idx] = await analyzeSingleClip(clips[idx], registry, options);
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(concurrency, Math.max(1, clips.length)) }, () => worker())
  );

  return results.filter(Boolean);
}

export function summarizeMediaIntelligence(
  analyses: MediaAnalysis[],
  registry: ResourceRegistry
): MediaAnalysisSummary {
  let totalScenes = 0;
  let totalSilenceRanges = 0;
  let totalBeats = 0;
  let sampledFrameCount = 0;

  const assets = analyses.map((a) => {
    const sceneCount = a.video?.scenes.length ?? 0;
    const silenceRanges = a.audio?.silenceRanges ?? [];
    const beatCount = a.audio?.beats.length ?? 0;
    const sampleTimestamps = (a.video?.representativeFrames ?? []).map((f) => f.timestamp);

    totalScenes += sceneCount;
    totalSilenceRanges += silenceRanges.length;
    totalBeats += beatCount;
    sampledFrameCount += sampleTimestamps.length;

    return {
      assetId: a.assetId,
      duration: a.duration,
      sceneCount,
      silenceRanges,
      beatCount,
      sampleTimestamps,
      audioStatus: a.audio?.detailStatus ?? "not_analyzed",
    };
  });

  return {
    analyzedAssetCount: analyses.length,
    totalScenes,
    totalSilenceRanges,
    totalBeats,
    sampledFrameCount,
    transcriptionAvailable: registry.isAvailable("native.whisper_subtitles"),
    assets,
  };
}
