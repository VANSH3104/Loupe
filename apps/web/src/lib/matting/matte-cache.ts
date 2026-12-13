import { MATTING_MODEL_ID, MATTING_PIPELINE_VERSION } from "./types";

export interface CachedMatteEntry {
  /** Stabilized raw confidence quantized 0..255 (model output, independent of UI params) */
  maskData: Uint8Array;
  mw: number;
  mh: number;
  sourceTimeSec?: number;
  fps?: number;
  modelId: string;
  pipelineVersion: number;
  resolutionKey: string;
}

function sanitizeFps(fps?: number): number {
  return typeof fps === "number" && Number.isFinite(fps) && fps >= 5 && fps <= 240 ? fps : 30;
}

/**
 * Versioned in-memory LRU cache for stabilized AI mattes.
 * Indexed by media identity, resolution, and frame-accurate source timestamp
 * (using the video's actual frame rate rather than a hardcoded 24fps).
 * Stores model-level stabilized confidence separately from editable MatteParams
 * and brush strokes so tweaking edge feather, spill removal, or brushes never
 * invalidates or re-runs MediaPipe inference.
 */
export class MatteCache {
  private readonly maxEntries: number;
  private readonly map = new Map<string, CachedMatteEntry>();
  private readonly latestByClip = new Map<string, CachedMatteEntry>();

  constructor(maxEntries = 360) {
    this.maxEntries = maxEntries;
  }

  makeKey(clipKey: string, timeSec: number, resolutionKey = "720p", fps = 30): string {
    const safeFps = sanitizeFps(fps);
    const bucket = Math.round(Math.max(0, timeSec) * safeFps);
    return `${clipKey}|${MATTING_MODEL_ID}|v${MATTING_PIPELINE_VERSION}|${resolutionKey}@${bucket}`;
  }

  get(key: string): CachedMatteEntry | undefined {
    const hit = this.map.get(key);
    if (!hit) return undefined;
    this.map.delete(key);
    this.map.set(key, hit);
    return hit;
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
    if (this.map.has(key)) this.map.delete(key);
    this.map.set(key, entry);
    while (this.map.size > this.maxEntries) {
      const oldest = this.map.keys().next().value;
      if (oldest === undefined) break;
      this.map.delete(oldest);
    }
  }

  clear(clipKey?: string): void {
    if (!clipKey) {
      this.map.clear();
      this.latestByClip.clear();
      return;
    }
    this.latestByClip.delete(clipKey);
    const prefix = `${clipKey}|`;
    for (const k of this.map.keys()) {
      if (k.startsWith(prefix)) this.map.delete(k);
    }
  }

  get size(): number {
    return this.map.size;
  }
}
