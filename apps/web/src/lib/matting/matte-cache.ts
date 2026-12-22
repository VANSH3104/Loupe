import {
  EXPORT_INFERENCE_EDGE,
  MATTING_MODEL_ID,
  MATTING_PIPELINE_VERSION,
  MAX_INFERENCE_EDGE,
  PREVIEW_RESOLUTION_KEY,
} from "./types";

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

export type MatteQuality = "preview" | "export";

/** Export mattes live under their own keys, so they never mix with preview ones. */
export function matteResolutionKey(quality: MatteQuality, width: number, height: number): string {
  return quality === "export" ? `export:${width}x${height}` : PREVIEW_RESOLUTION_KEY;
}

/** Longest inference edge for masks stored under `resolutionKey`. */
export function inferenceEdgeForResolutionKey(resolutionKey: string): number {
  return resolutionKey === PREVIEW_RESOLUTION_KEY ? MAX_INFERENCE_EDGE : EXPORT_INFERENCE_EDGE;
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
   * Exact frame lookup across several resolution keys and resolved engine ids
   * (in priority order). Entries are keyed by the engine that produced them, so
   * an "auto" request must probe every engine it can resolve to.
   */
  findFrame(
    clipKey: string,
    frameIndex: number,
    resolutionKeys: readonly string[],
    engineIds: readonly string[],
    promptHash = "auto"
  ): CachedMatteEntry | undefined {
    for (const res of resolutionKeys) {
      for (const engine of engineIds) {
        const hit = this.getByFrameIndex(clipKey, frameIndex, res, engine, promptHash);
        if (hit) return hit;
      }
    }
    return undefined;
  }

  /**
   * Finds the entry whose `sourceTimeSec` is closest to `timeSec` (within
   * `maxDeltaSec`) among the given resolution keys / engines, preferring earlier
   * resolution keys.
   */
  findBySourceTime(
    clipKey: string,
    timeSec: number,
    resolutionKeys: readonly string[],
    engineIds: readonly string[],
    promptHash: string,
    maxDeltaSec: number
  ): CachedMatteEntry | undefined {
    const prefix = `${clipKey}|`;
    for (const res of resolutionKeys) {
      let best: CachedMatteEntry | undefined;
      let bestDelta = maxDeltaSec;
      for (const [key, entry] of this.map) {
        if (
          !key.startsWith(prefix) ||
          entry.resolutionKey !== res ||
          entry.sourceTimeSec === undefined ||
          (entry.promptHash ?? "auto") !== promptHash ||
          !engineIds.includes(entry.modelId) ||
          entry.pipelineVersion !== MATTING_PIPELINE_VERSION
        ) {
          continue;
        }
        const delta = Math.abs(entry.sourceTimeSec - timeSec);
        if (delta <= bestDelta) {
          bestDelta = delta;
          best = entry;
        }
      }
      if (best) return best;
    }
    return undefined;
  }

  /**
   * The cached matte a render may use. Export accepts only an export-quality
   * matte of the same source time: frame indices depend on the fps they were
   * cached at, so they cannot identify a frame across renders.
   */
  findForRender(request: {
    clipKey: string;
    quality: MatteQuality;
    resolutionKey: string;
    frameIndex: number;
    timeSec: number;
    engineIds: readonly string[];
    promptHash: string;
  }): CachedMatteEntry | undefined {
    const { clipKey, quality, resolutionKey, frameIndex, timeSec, engineIds, promptHash } = request;
    return quality === "export"
      ? this.findBySourceTime(clipKey, timeSec, [resolutionKey], engineIds, promptHash, 0.001)
      : this.findFrame(clipKey, frameIndex, [resolutionKey], engineIds, promptHash);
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
