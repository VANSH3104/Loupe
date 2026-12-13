import {
  clearPersistedVideoFrameKeys,
  persistVideoFrameToLoupe,
} from "./loupe-bundle-fs";

export interface CachedVideoFrame {
  bitmap: ImageBitmap;
  mediaKey: string;
  sourceTimeSec: number;
  width: number;
  height: number;
}

interface SeekState {
  pendingTime: number | null;
  seekStartedAt: number;
  onSettled?: (video: HTMLVideoElement, settledTimeSec: number) => void;
  listening: boolean;
}

const seekStates = new WeakMap<HTMLVideoElement, SeekState>();

/**
 * Coalesced latest-wins video seek controller.
 *
 * Assigning `video.currentTime` while `video.seeking === true` aborts the
 * browser's in-progress decode and leaves the `<video>` element visually frozen
 * during continuous mouse hover or rapid scrubbing. This helper lets the active
 * seek finish (`seeked` event), notifies `onSettled`, and immediately dispatches
 * the latest pending timestamp (with an 80ms safety fallback so it never stalls).
 */
export function coalescedSeekVideo(
  video: HTMLVideoElement,
  targetTimeSec: number,
  onSettled?: (video: HTMLVideoElement, settledTimeSec: number) => void
): void {
  const safeTime = Number.isFinite(targetTimeSec) ? Math.max(0, targetTimeSec) : 0;
  let state = seekStates.get(video);
  if (!state) {
    state = { pendingTime: null, seekStartedAt: 0, listening: false };
    seekStates.set(video, state);
  }
  if (onSettled) {
    state.onSettled = onSettled;
  }

  if (!state.listening) {
    state.listening = true;
    const flushPending = () => {
      const st = seekStates.get(video);
      if (!st) return;
      const next = st.pendingTime;
      st.pendingTime = null;
      if (next !== null && video.readyState >= 1 && Math.abs(video.currentTime - next) > 0.004) {
        st.seekStartedAt = performance.now();
        video.currentTime = next;
      }
    };
    const handleSeeked = () => {
      const st = seekStates.get(video);
      if (!st) return;
      st.onSettled?.(video, video.currentTime);
      flushPending();
    };
    video.addEventListener("seeked", handleSeeked);
    video.addEventListener("loadedmetadata", flushPending);
  }

  if (video.readyState < 1) {
    state.pendingTime = safeTime;
    return;
  }

  if (Math.abs(video.currentTime - safeTime) <= 0.004 && !video.seeking) {
    return;
  }

  const now = performance.now();
  if (video.seeking && now - state.seekStartedAt < 80) {
    state.pendingTime = safeTime;
    return;
  }

  state.pendingTime = null;
  state.seekStartedAt = now;
  video.currentTime = safeTime;
}

/**
 * Bounded LRU cache of decoded `ImageBitmap` video frames indexed by
 * `mediaKey` and exact source presentation timestamp.
 */
export class VideoFrameCache {
  private readonly maxEntries: number;
  private readonly map = new Map<string, CachedVideoFrame>();

  constructor(maxEntries = 180) {
    this.maxEntries = maxEntries;
  }

  makeKey(mediaKey: string, sourceTimeSec: number, fps = 30): string {
    const safeFps = Number.isFinite(fps) && fps >= 5 && fps <= 240 ? fps : 30;
    const bucket = Math.round(Math.max(0, sourceTimeSec) * safeFps);
    return `${mediaKey}@${bucket}`;
  }

  get(key: string): CachedVideoFrame | undefined {
    const hit = this.map.get(key);
    if (!hit) return undefined;
    this.map.delete(key);
    this.map.set(key, hit);
    return hit;
  }

  getNearest(
    mediaKey: string,
    sourceTimeSec: number,
    maxDeltaSec = 1 / 60
  ): CachedVideoFrame | undefined {
    const prefix = `${mediaKey}@`;
    let bestKey: string | undefined;
    let bestEntry: CachedVideoFrame | undefined;
    let bestDelta = maxDeltaSec;

    for (const [k, entry] of this.map) {
      if (!k.startsWith(prefix)) continue;
      const delta = Math.abs(entry.sourceTimeSec - sourceTimeSec);
      if (delta <= bestDelta) {
        bestDelta = delta;
        bestKey = k;
        bestEntry = entry;
      }
    }

    if (bestKey && bestEntry) {
      this.map.delete(bestKey);
      this.map.set(bestKey, bestEntry);
      return bestEntry;
    }
    return undefined;
  }

  async captureFromVideo(
    video: HTMLVideoElement,
    mediaKey: string,
    sourceTimeSec: number,
    fps = 30
  ): Promise<CachedVideoFrame | null> {
    if (
      typeof createImageBitmap !== "function" ||
      video.readyState < 2 ||
      video.videoWidth <= 0 ||
      video.videoHeight <= 0
    ) {
      return null;
    }
    const key = this.makeKey(mediaKey, sourceTimeSec, fps);
    if (this.map.has(key)) {
      return this.get(key)!;
    }
    try {
      const bitmap = await createImageBitmap(video);
      const entry: CachedVideoFrame = {
        bitmap,
        mediaKey,
        sourceTimeSec,
        width: video.videoWidth,
        height: video.videoHeight,
      };
      this.set(key, entry);
      void persistVideoFrameToLoupe(mediaKey, bitmap, sourceTimeSec);
      return entry;
    } catch {
      return null;
    }
  }

  set(key: string, entry: CachedVideoFrame): void {
    const existing = this.map.get(key);
    if (existing && existing.bitmap !== entry.bitmap) {
      existing.bitmap.close?.();
      this.map.delete(key);
    }
    this.map.set(key, entry);
    while (this.map.size > this.maxEntries) {
      const oldestKey = this.map.keys().next().value;
      if (oldestKey === undefined) break;
      const oldest = this.map.get(oldestKey);
      oldest?.bitmap.close?.();
      this.map.delete(oldestKey);
    }
  }

  clear(mediaKey?: string): void {
    clearPersistedVideoFrameKeys(mediaKey);
    if (!mediaKey) {
      for (const entry of this.map.values()) {
        entry.bitmap.close?.();
      }
      this.map.clear();
      return;
    }
    const prefix = `${mediaKey}@`;
    for (const [k, entry] of this.map) {
      if (k.startsWith(prefix)) {
        entry.bitmap.close?.();
        this.map.delete(k);
      }
    }
  }

  get size(): number {
    return this.map.size;
  }
}

export const videoFrameCache = new VideoFrameCache(180);

const prewarmedUrls = new Set<string>();

/**
 * Background non-blocking pre-extractor for instant hover/scrubbing previews.
 * Decodes lightweight frames every `stepSec` into `videoFrameCache` on an
 * offscreen `<video>` element without blocking playback or UI interactions.
 */
export function prewarmVideoFrames(
  url: string,
  mediaKey: string,
  durationSec: number,
  fps = 30
): void {
  if (typeof document === "undefined" || !url || !mediaKey) return;
  if (prewarmedUrls.has(mediaKey)) return;
  prewarmedUrls.add(mediaKey);

  const safeDur = Number.isFinite(durationSec) && durationSec > 0 ? Math.min(durationSec, 60) : 10;
  const maxFrames = 80;
  const stepSec = Math.max(0.2, safeDur / maxFrames);

  const vid = document.createElement("video");
  vid.muted = true;
  vid.playsInline = true;
  vid.preload = "auto";
  vid.crossOrigin = url.startsWith("http") ? "anonymous" : null;

  let cursor = 0;
  let disposed = false;

  const cleanup = () => {
    disposed = true;
    vid.removeEventListener("seeked", onSeeked);
    vid.removeEventListener("loadeddata", onLoaded);
    vid.removeEventListener("error", cleanup);
    vid.src = "";
  };

  const scheduleNext = () => {
    if (disposed) return;
    if (cursor > safeDur) {
      cleanup();
      return;
    }
    const t = cursor;
    cursor += stepSec;
    const runSeek = () => {
      if (disposed) return;
      try {
        vid.currentTime = t;
      } catch {
        cleanup();
      }
    };
    if (typeof (window as any).requestIdleCallback === "function") {
      (window as any).requestIdleCallback(runSeek, { timeout: 150 });
    } else {
      setTimeout(runSeek, 16);
    }
  };

  const onSeeked = () => {
    if (disposed) return;
    void videoFrameCache.captureFromVideo(vid, mediaKey, vid.currentTime, fps).finally(() => {
      scheduleNext();
    });
  };

  const onLoaded = () => {
    if (disposed) return;
    scheduleNext();
  };

  vid.addEventListener("loadeddata", onLoaded, { once: true });
  vid.addEventListener("seeked", onSeeked);
  vid.addEventListener("error", cleanup, { once: true });
  vid.src = url;
}
