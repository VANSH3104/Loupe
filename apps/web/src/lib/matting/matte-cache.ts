import { MATTING_MODEL_ID, MATTING_PIPELINE_VERSION } from "./types";

export const DEFAULT_MATTE_CACHE_MAX_BYTES = 128 * 1024 * 1024; // 128 MB

export interface CachedMatteEntry {
  /** Stabilized raw confidence quantized 0..255 (model output, independent of UI params) */
  maskData: Uint8Array;
  mw: number;
  mh: number;
  frameIndex?: number;
  sourceTimeSec?: number;
  fps?: number;
  modelId: string;
  pipelineVersion: number;
  resolutionKey: string;
  promptHash?: string;
}

export interface MatteWindowRange {
  startFrame: number;
  endFrame: number;
}

export function sanitizeMatteFps(fps?: number): number {
  return typeof fps === "number" && Number.isFinite(fps) && fps >= 5 && fps <= 240 ? fps : 30;
}

export function timeSecToFrameIndex(timeSec: number, fps = 30): number {
  const safeFps = sanitizeMatteFps(fps);
  return Math.max(0, Math.round(Math.max(0, timeSec) * safeFps));
}

export function computeMatteWindowRange(
  centerFrame: number,
  totalFrames: number,
  maxWindowFrames: number,
  direction: "forward" | "reverse" = "forward"
): MatteWindowRange {
  if (totalFrames <= 0 || maxWindowFrames <= 0) {
    return { startFrame: 0, endFrame: 0 };
  }
  const clampedCenter = Math.max(0, Math.min(totalFrames - 1, Math.round(centerFrame)));
  const windowSize = Math.min(totalFrames, Math.max(1, Math.floor(maxWindowFrames)));
  const ahead = Math.floor(windowSize * 0.8);
  const behind = windowSize - ahead - 1;

  let startFrame = direction === "reverse" ? clampedCenter - ahead : clampedCenter - behind;
  let endFrame = direction === "reverse" ? clampedCenter + behind : clampedCenter + ahead;

  if (startFrame < 0) {
    endFrame = Math.min(totalFrames - 1, endFrame + -startFrame);
    startFrame = 0;
  }
  if (endFrame >= totalFrames) {
    startFrame = Math.max(0, startFrame - (endFrame - (totalFrames - 1)));
    endFrame = totalFrames - 1;
  }
  return { startFrame, endFrame };
}

/**
 * Byte-budgeted versioned LRU cache for AI segmentation mattes.
 * Supports both legacy time-bucketed lookup and exact integer frameIndex + promptHash lookup.
 */
export class MatteCache {
  private readonly maxEntries: number;
  private readonly maxBytes: number;
  private readonly map = new Map<string, CachedMatteEntry>();
  private readonly latestByClip = new Map<string, CachedMatteEntry>();
  private totalBytes = 0;

  constructor(maxEntries = 4096, maxBytes = DEFAULT_MATTE_CACHE_MAX_BYTES) {
    this.maxEntries = maxEntries;
    this.maxBytes = maxBytes;
  }

  makeKey(clipKey: string, timeSec: number, resolutionKey = "720p", fps = 30): string {
    const bucket = timeSecToFrameIndex(timeSec, fps);
    return `${clipKey}|${MATTING_MODEL_ID}|v${MATTING_PIPELINE_VERSION}|${resolutionKey}@${bucket}`;
  }

  makeFrameKey(
    clipKey: string,
    frameIndex: number,
    resolutionKey = "720p",
    engineId = MATTING_MODEL_ID,
    promptHash = "auto"
  ): string {
    const idx = Math.max(0, Math.round(frameIndex));
    return `${clipKey}|${engineId}|v${MATTING_PIPELINE_VERSION}|${resolutionKey}|${promptHash}#${idx}`;
  }

  get(key: string): CachedMatteEntry | undefined {
    const hit = this.map.get(key);
    if (!hit) return undefined;
    this.map.delete(key);
    this.map.set(key, hit);
    return hit;
  }

  getByFrameIndex(
    clipKey: string,
    frameIndex: number,
    resolutionKey = "720p",
    engineId = MATTING_MODEL_ID,
    promptHash = "auto"
  ): CachedMatteEntry | undefined {
    return this.get(this.makeFrameKey(clipKey, frameIndex, resolutionKey, engineId, promptHash));
  }

  /**
   * Finds a cached matte for `clipKey` and `resolutionKey` whose `sourceTimeSec`
   * is within `maxDeltaSec` (typically <= 0.55 * frameDurationSec) of `timeSec`.
   * Prevents returning a stale mask from an unrelated frame.
   */
  getNearest(
    clipKey: string,
    timeSec: number,
    resolutionKey = "720p",
    maxDeltaSec = 1 / 60
  ): CachedMatteEntry | undefined {
    const prefix = `${clipKey}|${MATTING_MODEL_ID}|v${MATTING_PIPELINE_VERSION}|${resolutionKey}@`;
    let bestKey: string | undefined;
    let bestEntry: CachedMatteEntry | undefined;
    let bestDelta = maxDeltaSec;

    for (const [k, entry] of this.map) {
      if (!k.startsWith(prefix) || entry.sourceTimeSec === undefined) continue;
      const delta = Math.abs(entry.sourceTimeSec - timeSec);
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

  getLatest(clipKey: string): CachedMatteEntry | undefined {
    return this.latestByClip.get(clipKey);
  }

  set(clipKey: string, key: string, entry: CachedMatteEntry): void {
    this.latestByClip.set(clipKey, entry);
    const prev = this.map.get(key);
    if (prev) {
      this.totalBytes -= prev.maskData.byteLength;
      this.map.delete(key);
    }
    this.map.set(key, entry);
    this.totalBytes += entry.maskData.byteLength;

    while (this.map.size > this.maxEntries || this.totalBytes > this.maxBytes) {
      const oldest = this.map.entries().next().value;
      if (!oldest) break;
      this.totalBytes -= oldest[1].maskData.byteLength;
      this.map.delete(oldest[0]);
    }
  }

  evictOutsideWindow(clipKey: string, minFrame: number, maxFrame: number): number {
    const prefix = `${clipKey}|`;
    let evicted = 0;
    for (const [k, entry] of this.map.entries()) {
      if (!k.startsWith(prefix)) continue;
      if (
        typeof entry.frameIndex === "number" &&
        (entry.frameIndex < minFrame || entry.frameIndex > maxFrame)
      ) {
        this.totalBytes -= entry.maskData.byteLength;
        this.map.delete(k);
        evicted++;
      }
    }
    return evicted;
  }

  clear(clipKey?: string): void {
    if (!clipKey) {
      this.map.clear();
      this.latestByClip.clear();
      this.totalBytes = 0;
      return;
    }
    this.latestByClip.delete(clipKey);
    const prefix = `${clipKey}|`;
    for (const [k, entry] of this.map.entries()) {
      if (k.startsWith(prefix)) {
        this.totalBytes -= entry.maskData.byteLength;
        this.map.delete(k);
      }
    }
  }

  get size(): number {
    return this.map.size;
  }

  get currentBytes(): number {
    return this.totalBytes;
  }

  get byteBudget(): number {
    return this.maxBytes;
  }
}
