import type { AspectRatio, TimelineClip, TimelineTrack } from "@/types/editor";
import type { ResourceRegistry } from "./resource-registry";
import type { MediaAnalysisSummary } from "./media/media-types";

export interface ClipSummary {
  id: string;
  name: string;
  trackId: string;
  mediaType: NonNullable<TimelineClip["type"]> | "unknown";
  start: number;
  duration: number;
  end: number;
  isSelected: boolean;
  metadataStatus: "available" | "unavailable";
  hasAudioWaveform: boolean;
  hasThumbnail: boolean;
  effects: {
    hasColorGrade: boolean;
    colorPreset?: string;
    hasTransform: boolean;
    hasKeyframes: boolean;
    hasTextOverlay: boolean;
    isStageComposition: boolean;
  };
}

export interface TrackSummary {
  id: string;
  name: string;
  type: "video" | "audio";
  muted: boolean;
  locked: boolean;
  hidden: boolean;
}

export interface ProjectContext {
  readonly projectId: string;
  readonly projectName: string;
  readonly timelineVersion: number;
  readonly fps: number | null;
  readonly resolution: { width: number; height: number } | null;
  readonly aspectRatio: AspectRatio;
  readonly totalDuration: number;
  readonly currentTime: number;
  readonly selectedClipIds: readonly string[];
  readonly tracks: readonly TrackSummary[];
  readonly clips: readonly ClipSummary[];
  readonly totalClipCount: number;
  readonly availableCapabilities: readonly string[];
  readonly unavailableCapabilities: readonly string[];
  readonly mediaIntelligence?: MediaAnalysisSummary;
}

export interface BuildProjectContextInput {
  projectId?: string;
  projectName?: string;
  timelineVersion: number;
  fps?: number | null;
  aspectRatio: AspectRatio;
  totalDuration: number;
  currentTime: number;
  selectedClipId?: string | null;
  tracks?: TimelineTrack[];
  clips: TimelineClip[];
  registry: ResourceRegistry;
  /** Optional time window [start, end] to include only relevant clips */
  timeWindow?: { start: number; end: number };
  mediaIntelligence?: MediaAnalysisSummary;
}

function resolveResolution(aspectRatio: AspectRatio): { width: number; height: number } {
  switch (aspectRatio) {
    case "9:16":
      return { width: 1080, height: 1920 };
    case "1:1":
      return { width: 1080, height: 1080 };
    case "16:9":
    default:
      return { width: 1920, height: 1080 };
  }
}

/**
 * Builds a compact, read-only ProjectContext snapshot directly from authoritative
 * editor state without copying raw media binaries, full waveforms, or undo history.
 */
export function buildProjectContext(input: BuildProjectContextInput): ProjectContext {
  const selectedIds = input.selectedClipId ? [input.selectedClipId] : [];
  const allResources = input.registry.getAll();

  const availableCapabilities: string[] = [];
  const unavailableCapabilities: string[] = [];
  for (const res of allResources) {
    if (res.status === "available" || res.status === "degraded") {
      availableCapabilities.push(...res.capabilities);
    } else {
      unavailableCapabilities.push(res.id);
    }
  }

  const filteredClips = input.timeWindow
    ? input.clips.filter((c) => {
        const end = c.start + c.duration;
        const inWindow = end >= input.timeWindow!.start && c.start <= input.timeWindow!.end;
        return inWindow || selectedIds.includes(c.id);
      })
    : input.clips;

  const clipSummaries: ClipSummary[] = filteredClips.map((c) => ({
    id: c.id,
    name: c.name,
    trackId: c.trackId,
    mediaType: c.type ?? "unknown",
    start: Number(c.start.toFixed(3)),
    duration: Number(c.duration.toFixed(3)),
    end: Number((c.start + c.duration).toFixed(3)),
    isSelected: selectedIds.includes(c.id),
    metadataStatus: c.url || c.filePath ? "available" : "unavailable",
    hasAudioWaveform: Array.isArray(c.waveform) && c.waveform.length > 0,
    hasThumbnail: Boolean(c.thumbnailUrl),
    effects: {
      hasColorGrade: Boolean(c.colorGrade && c.colorGrade.enabled !== false),
      colorPreset: c.colorGrade?.presetName,
      hasTransform: Boolean(c.transform),
      hasKeyframes: Boolean(c.transform?.keyframes && Object.keys(c.transform.keyframes).length > 0),
      hasTextOverlay: Boolean(c.textOverlay?.text),
      isStageComposition: c.type === "stage" || Boolean(c.stageSlots?.length),
    },
  }));

  const trackSummaries: TrackSummary[] = (input.tracks || []).map((t) => ({
    id: t.id,
    name: t.name,
    type: t.type,
    muted: Boolean(t.muted),
    locked: Boolean(t.locked),
    hidden: Boolean(t.hidden),
  }));

  return {
    projectId: input.projectId || "active-project",
    projectName: input.projectName || "Untitled Project",
    timelineVersion: input.timelineVersion,
    fps: input.fps ?? null,
    resolution: resolveResolution(input.aspectRatio),
    aspectRatio: input.aspectRatio,
    totalDuration: Number(input.totalDuration.toFixed(3)),
    currentTime: Number(input.currentTime.toFixed(3)),
    selectedClipIds: selectedIds,
    tracks: trackSummaries,
    clips: clipSummaries,
    totalClipCount: input.clips.length,
    availableCapabilities,
    unavailableCapabilities,
    mediaIntelligence: input.mediaIntelligence,
  };
}
