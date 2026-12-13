import type { TimelineClip } from "@/types/editor";
import type { SceneSummary } from "./media-types";
import type { VisualObservation } from "../visual-analyzer";

export interface EnhancedSceneSummary extends SceneSummary {
  sceneKind: "clip_boundary" | "visual_scene_change" | "shot_change" | "semantic_scene";
  semanticDescription?: string;
}

/**
 * Deterministic scene boundary detection.
 * Explicitly distinguishes structural clip boundaries from visual scene changes
 * and vision-model semantic descriptions.
 */
export function detectScenesFromClip(
  clip: TimelineClip,
  options: {
    visualObservations?: VisualObservation[];
    ffmpegSceneTimestamps?: number[];
  } = {}
): EnhancedSceneSummary[] {
  if (clip.type === "audio" || clip.type === "text" || clip.duration <= 0) {
    return [];
  }

  const completedObs = (options.visualObservations || []).filter(
    (o) => o.analysisStatus === "complete" && o.description.length > 0
  );

  // If deterministic FFmpeg scdet timestamps are available, split into actual visual scene changes
  const cutPoints = (options.ffmpegSceneTimestamps || [])
    .filter((t) => t > clip.start + 0.1 && t < clip.start + clip.duration - 0.1)
    .sort((a, b) => a - b);

  if (cutPoints.length > 0) {
    const boundaries = [clip.start, ...cutPoints, clip.start + clip.duration];
    const scenes: EnhancedSceneSummary[] = [];
    for (let i = 0; i < boundaries.length - 1; i++) {
      const start = Number(boundaries[i].toFixed(3));
      const end = Number(boundaries[i + 1].toFixed(3));
      const repTs = Number(((start + end) * 0.5).toFixed(3));
      const matchingObs = completedObs.find(
        (o) => o.timestamp >= start - clip.start && o.timestamp <= end - clip.start
      );
      scenes.push({
        assetId: clip.id,
        start,
        end,
        duration: Number((end - start).toFixed(3)),
        representativeTimestamp: repTs,
        detectionMethod: "ffmpeg_scdet",
        sceneKind: matchingObs ? "semantic_scene" : "visual_scene_change",
        semanticDescription: matchingObs?.description,
        confidence: 0.9,
      });
    }
    return scenes;
  }

  const firstObs = completedObs[0];
  return [
    {
      assetId: clip.id,
      start: Number(clip.start.toFixed(3)),
      end: Number((clip.start + clip.duration).toFixed(3)),
      duration: Number(clip.duration.toFixed(3)),
      representativeTimestamp: Number((clip.start + clip.duration * 0.5).toFixed(3)),
      detectionMethod: "clip_boundary",
      sceneKind: firstObs ? "semantic_scene" : "clip_boundary",
      semanticDescription: firstObs?.description,
      confidence: 1.0,
    },
  ];
}
