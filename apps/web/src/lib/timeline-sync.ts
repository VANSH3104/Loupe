import type { TimelineClip } from "@/types/editor";
import {
  resolveClipSourceTime,
  resolveClipSpeedAtTime,
  resolveMediaIdentity,
  type PreviewSyncMode,
} from "./matting/matte-sync";

export interface TimelineSyncState {
  timelineTimeSec: number;
  mode: PreviewSyncMode;
  isPlaying: boolean;
  activeClipId: string | null;
  activeClip: TimelineClip | null;
  mediaKey: string | null;
  sourceTimeSec: number;
  sourceFrameTimestampSec: number;
  sourceFrameIndex: number;
  fps: number;
  frameDurationSec: number;
  playbackSpeed: number;
  isReversed: boolean;
  videoElement: HTMLVideoElement | null;
  generation: number;
}

export type TimelineSyncListener = (state: TimelineSyncState) => void;

type VideoFrameCallbackHandle = number;
type RVFCCallback = (
  now: number,
  metadata: { mediaTime: number; presentedFrames?: number }
) => void;
type VideoWithRVFC = HTMLVideoElement & {
  requestVideoFrameCallback?: (callback: RVFCCallback) => VideoFrameCallbackHandle;
  cancelVideoFrameCallback?: (handle: VideoFrameCallbackHandle) => void;
};

function getTrackLayer(c: TimelineClip): number {
  const trackNum = parseInt(c.trackId?.replace(/\D/g, "") || "1", 10);
  return c.type === "text" ? 100 + trackNum : trackNum;
}

export function findActiveVisualClip(clips: TimelineClip[], timeSec: number): TimelineClip | null {
  let best: TimelineClip | null = null;
  let bestLayer = -Infinity;
  let fallback: TimelineClip | null = null;
  let fallbackLayer = -Infinity;

  for (let i = 0; i < clips.length; i++) {
    const c = clips[i];
    if (c.disabled || c.trackId === "ai1") continue;
    if (c.type !== "video" && c.type !== "image") continue;
    const layer = getTrackLayer(c);
    if (timeSec >= c.start && timeSec < c.start + c.duration) {
      if (layer >= bestLayer) {
        best = c;
        bestLayer = layer;
      }
    } else if (timeSec >= c.start && timeSec <= c.start + c.duration) {
      if (layer >= fallbackLayer) {
        fallback = c;
        fallbackLayer = layer;
      }
    }
  }
  return best ?? fallback;
}

export function findPrimaryVideoClip(clips: TimelineClip[], timeSec: number): TimelineClip | null {
  let best: TimelineClip | null = null;
  let bestLayer = -Infinity;
  for (let i = 0; i < clips.length; i++) {
    const c = clips[i];
    if (c.disabled || c.trackId === "ai1" || c.type !== "video") continue;
    if (timeSec >= c.start && timeSec < c.start + c.duration) {
      const layer = getTrackLayer(c);
      if (layer >= bestLayer) {
        best = c;
        bestLayer = layer;
      }
    }
  }
  return best;
}

function sanitizeFps(fps?: number): number {
  return typeof fps === "number" && Number.isFinite(fps) && fps >= 5 && fps <= 240 ? fps : 30;
}

/**
 * Centralized Timeline Synchronization Engine.
 *
 * Acts as the single source of truth for timeline time, clip-to-source time
 * transformation, playback speed, and presented video frame timestamps
 * (via `requestVideoFrameCallback` where supported).
 *
 * Subscribers (such as the AI mask renderer) receive immediate frame-accurate
 * notifications without waiting for React state commits.
 */
export class TimelineSyncEngine {
  private clips: TimelineClip[] = [];
  private listeners = new Set<TimelineSyncListener>();
  private videoEl: VideoWithRVFC | null = null;
  private rvfcHandle: VideoFrameCallbackHandle | null = null;
  private lastRvfcMediaTime: number | null = null;
  private detectedFps: number | null = null;
  private detectedFrameDurationSec: number | null = null;
  private onSeekedBound: (() => void) | null = null;
  private onLoadedMetadataBound: (() => void) | null = null;
  private hasRvfc = false;

  private state: TimelineSyncState = {
    timelineTimeSec: 0,
    mode: "scrub",
    isPlaying: false,
    activeClipId: null,
    activeClip: null,
    mediaKey: null,
    sourceTimeSec: 0,
    sourceFrameTimestampSec: 0,
    sourceFrameIndex: 0,
    fps: 30,
    frameDurationSec: 1 / 30,
    playbackSpeed: 1,
    isReversed: false,
    videoElement: null,
    generation: 0,
  };

  getSnapshot(): TimelineSyncState {
    return this.state;
  }

  subscribe(listener: TimelineSyncListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    const snap = this.state;
    this.listeners.forEach((listener) => listener(snap));
  }

  private recomputeDerived(
    timelineTimeSec: number,
    mode: PreviewSyncMode,
    isPlaying: boolean,
    presentedMediaTimeSec?: number
  ): void {
    const safeTime = Number.isFinite(timelineTimeSec) ? Math.max(0, timelineTimeSec) : 0;
    const activeClip = findActiveVisualClip(this.clips, safeTime);
    const activeClipId = activeClip?.id ?? null;
    const mediaKey = activeClip ? resolveMediaIdentity(activeClip) : null;

    const sourceTimeSec = activeClip ? resolveClipSourceTime(activeClip, safeTime) : 0;
    const playbackSpeed = activeClip ? resolveClipSpeedAtTime(activeClip, safeTime) : 1;
    const isReversed = Boolean(activeClip?.reverse);

    const fps = this.detectedFps ?? sanitizeFps(activeClip?.fps);
    const frameDurationSec = this.detectedFrameDurationSec ?? 1 / fps;

    // Prefer exact presented mediaTime from requestVideoFrameCallback when available
    // during playback; when paused/scrubbing/hovering, use the video's settled currentTime
    // if it matches the active video clip, otherwise the computed sourceTimeSec.
    let sourceFrameTimestampSec = sourceTimeSec;
    if (presentedMediaTimeSec !== undefined && Number.isFinite(presentedMediaTimeSec)) {
      sourceFrameTimestampSec = Math.max(0, presentedMediaTimeSec);
    } else if (
      activeClip?.type === "video" &&
      this.videoEl &&
      this.videoEl.readyState >= 2 &&
      !this.videoEl.seeking
    ) {
      sourceFrameTimestampSec = Math.max(0, this.videoEl.currentTime);
    }

    const sourceFrameIndex = Math.max(0, Math.round(sourceFrameTimestampSec * fps));

    this.state = {
      timelineTimeSec: safeTime,
      mode,
      isPlaying,
      activeClipId,
      activeClip,
      mediaKey,
      sourceTimeSec,
      sourceFrameTimestampSec,
      sourceFrameIndex,
      fps,
      frameDurationSec,
      playbackSpeed,
      isReversed,
      videoElement: this.videoEl,
      generation: this.state.generation + 1,
    };
  }

  setClips(clips: TimelineClip[]): void {
    if (this.clips === clips) return;
    this.clips = clips;
    this.recomputeDerived(
      this.state.timelineTimeSec,
      this.state.mode,
      this.state.isPlaying
    );
    this.emit();
  }

  updateTimelineState(
    timelineTimeSec: number,
    mode: PreviewSyncMode,
    isPlaying: boolean
  ): void {
    const safeTime = Number.isFinite(timelineTimeSec) ? Math.max(0, timelineTimeSec) : 0;
    if (
      safeTime === this.state.timelineTimeSec &&
      mode === this.state.mode &&
      isPlaying === this.state.isPlaying
    ) {
      return;
    }
    const prevClipId = this.state.activeClipId;
    const prevMode = this.state.mode;
    const prevPlaying = this.state.isPlaying;
    this.recomputeDerived(safeTime, mode, isPlaying);

    // During playback on a video with rVFC active, rVFC emits on actual decoded
    // frame presentation so 60/120fps rAF ticks don't spam duplicate mask requests.
    const rvfcDrivesFrames =
      isPlaying &&
      prevPlaying &&
      mode === "playback" &&
      prevMode === "playback" &&
      this.hasRvfc &&
      this.state.activeClip?.type === "video" &&
      this.state.activeClipId === prevClipId;

    if (!rvfcDrivesFrames) {
      this.emit();
    }
  }

  attachVideoElement(videoEl: HTMLVideoElement | null): void {
    if (this.videoEl === videoEl) return;
    this.detachVideoElement();
    if (!videoEl) return;

    this.videoEl = videoEl as VideoWithRVFC;
    this.lastRvfcMediaTime = null;
    this.detectedFps = null;
    this.detectedFrameDurationSec = null;

    this.onSeekedBound = () => {
      if (!this.videoEl) return;
      this.recomputeDerived(
        this.state.timelineTimeSec,
        this.state.mode,
        this.state.isPlaying,
        this.videoEl.currentTime
      );
      this.emit();
    };
    this.onLoadedMetadataBound = () => {
      if (!this.videoEl) return;
      this.recomputeDerived(
        this.state.timelineTimeSec,
        this.state.mode,
        this.state.isPlaying,
        this.videoEl.currentTime
      );
      this.emit();
    };

    this.videoEl.addEventListener("seeked", this.onSeekedBound);
    this.videoEl.addEventListener("loadedmetadata", this.onLoadedMetadataBound);

    if (typeof this.videoEl.requestVideoFrameCallback === "function") {
      this.hasRvfc = true;
      const onFrame = (
        _now: number,
        metadata: { mediaTime: number; presentedFrames?: number }
      ) => {
        if (!this.videoEl) return;
        const mediaTime = metadata.mediaTime;
        if (this.lastRvfcMediaTime !== null) {
          const delta = Math.abs(mediaTime - this.lastRvfcMediaTime);
          if (delta > 0.002 && delta < 0.25) {
            const instFps = Math.max(10, Math.min(240, 1 / delta));
            this.detectedFps =
              this.detectedFps === null ? instFps : this.detectedFps * 0.7 + instFps * 0.3;
            this.detectedFrameDurationSec = delta;
          }
        }
        this.lastRvfcMediaTime = mediaTime;

        this.recomputeDerived(
          this.state.timelineTimeSec,
          this.state.mode,
          this.state.isPlaying,
          mediaTime
        );
        this.emit();

        if (this.videoEl && typeof this.videoEl.requestVideoFrameCallback === "function") {
          this.rvfcHandle = this.videoEl.requestVideoFrameCallback(onFrame);
        }
      };
      this.rvfcHandle = this.videoEl.requestVideoFrameCallback(onFrame);
    }

    this.recomputeDerived(
      this.state.timelineTimeSec,
      this.state.mode,
      this.state.isPlaying
    );
    this.emit();
  }

  private detachVideoElement(): void {
    if (!this.videoEl) return;
    if (
      this.rvfcHandle !== null &&
      typeof this.videoEl.cancelVideoFrameCallback === "function"
    ) {
      this.videoEl.cancelVideoFrameCallback(this.rvfcHandle);
    }
    this.rvfcHandle = null;
    if (this.onSeekedBound) {
      this.videoEl.removeEventListener("seeked", this.onSeekedBound);
      this.onSeekedBound = null;
    }
    if (this.onLoadedMetadataBound) {
      this.videoEl.removeEventListener("loadedmetadata", this.onLoadedMetadataBound);
      this.onLoadedMetadataBound = null;
    }
    this.videoEl = null;
    this.hasRvfc = false;
    this.lastRvfcMediaTime = null;
    this.detectedFps = null;
    this.detectedFrameDurationSec = null;
  }

  dispose(): void {
    this.detachVideoElement();
    this.listeners.clear();
  }
}

export const timelineSync = new TimelineSyncEngine();

if (typeof window !== "undefined") {
  (window as any).__TIMELINE_SYNC__ = timelineSync;
}
