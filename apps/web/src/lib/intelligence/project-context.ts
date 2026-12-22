import type { AspectRatio, ChatContextAttachment, TimelineClip, TimelineTrack } from "@/types/editor";
import type { CreativeElement } from "../elements/element-types";
import { defaultElementRegistry } from "../elements/element-registry";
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
  type: TimelineTrack["type"];
  muted: boolean;
  locked: boolean;
  hidden: boolean;
}

export interface ElementsSummary {
  readonly totalElements: number;
  readonly countsByType: Record<string, number>;
  readonly containerCount: number;
  readonly exportUnsupportedTypes: readonly string[];
}

export interface SelectedClipContext {
  id: string;
  name: string;
  type: NonNullable<TimelineClip["type"]> | "unknown";
  trackId: string;
  trackIndex: number;
  startTime: number;
  duration: number;
  metadata: {
    url?: string;
    filePath?: string;
    offline?: boolean;
    colorGrade?: TimelineClip["colorGrade"];
    transform?: TimelineClip["transform"];
    textOverlay?: TimelineClip["textOverlay"];
  };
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
  readonly selectedClips: readonly SelectedClipContext[];
  readonly attachedContexts?: readonly ChatContextAttachment[];
  readonly tracks: readonly TrackSummary[];
  readonly clips: readonly ClipSummary[];
  readonly totalClipCount: number;
  readonly availableCapabilities: readonly string[];
  readonly unavailableCapabilities: readonly string[];
  readonly mediaIntelligence?: MediaAnalysisSummary;
  readonly elementsSummary?: ElementsSummary;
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
  selectedClipIds?: readonly string[];
  attachments?: readonly ChatContextAttachment[];
  tracks?: TimelineTrack[];
  clips: TimelineClip[];
  registry: ResourceRegistry;
  /** Optional time window [start, end] to include only relevant clips */
  timeWindow?: { start: number; end: number };
  mediaIntelligence?: MediaAnalysisSummary;
  elements?: readonly CreativeElement[];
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
  const selectedIds = input.selectedClipIds
    ? Array.from(new Set(input.selectedClipIds.filter(Boolean)))
    : input.selectedClipId
    ? [input.selectedClipId]
    : [];
  const selectedIdSet = new Set(selectedIds);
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

  let elementsSummary: ElementsSummary | undefined;
  if (input.elements && input.elements.length > 0) {
    const countsByType: Record<string, number> = {};
    let containerCount = 0;
    const unsupportedSet = new Set<string>();
    for (const el of input.elements) {
      countsByType[el.type] = (countsByType[el.type] ?? 0) + 1;
      const caps = defaultElementRegistry.getCapabilities(el.type);
      if (caps.canHaveChildren) containerCount += 1;
      if (!caps.exportSupported) unsupportedSet.add(el.type);
    }
    elementsSummary = {
      totalElements: input.elements.length,
      countsByType,
      containerCount,
      exportUnsupportedTypes: Array.from(unsupportedSet),
    };
  }

  const trackIndexById = new Map<string, number>();
  (input.tracks || []).forEach((t, idx) => {
    trackIndexById.set(t.id, t.index ?? idx);
  });

  const selectedClips: SelectedClipContext[] = input.clips
    .filter((c) => selectedIdSet.has(c.id))
    .map((c) => {
      const parsedNum = Number.parseInt(c.trackId.replace(/\D+/g, ""), 10);
      const fallbackIdx = Number.isFinite(parsedNum) ? Math.max(0, parsedNum - 1) : 0;
      return {
        id: c.id,
        name: c.name,
        type: c.type ?? "unknown",
        trackId: c.trackId,
        trackIndex: trackIndexById.get(c.trackId) ?? fallbackIdx,
        startTime: Number(c.start.toFixed(3)),
        duration: Number(c.duration.toFixed(3)),
        metadata: {
          url: c.url,
          filePath: c.filePath,
          offline: c.offline,
          colorGrade: c.colorGrade,
          transform: c.transform,
          textOverlay: c.textOverlay,
        },
      };
    });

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
    selectedClips,
    attachedContexts: input.attachments && input.attachments.length > 0 ? input.attachments : undefined,
    tracks: trackSummaries,
    clips: clipSummaries,
    totalClipCount: input.clips.length,
    availableCapabilities,
    unavailableCapabilities,
    mediaIntelligence: input.mediaIntelligence,
    elementsSummary,
  };
}
