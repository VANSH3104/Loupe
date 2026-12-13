import type { TimelineClip } from "@/types/editor";
import { getVideoThumbnail } from "@/lib/video-thumbnails";
import { isDesktopApp } from "@/lib/platform";
import type { FrameSummary } from "./media-types";

const frameSampleCache = new Map<string, FrameSummary[]>();

export function clearFrameSampleCache() {
  frameSampleCache.clear();
}

/**
 * Computes evenly spaced representative timestamps inside clip bounds without
 * decoding the entire video into memory.
 */
export function computeSampleTimestamps(duration: number, count = 3): number[] {
  if (!Number.isFinite(duration) || duration <= 0 || count <= 0) return [];
  if (count === 1 || duration < 0.4) return [Number((duration * 0.5).toFixed(2))];

  const step = duration / (count + 1);
  const timestamps: number[] = [];
  for (let i = 1; i <= count; i++) {
    timestamps.push(Number(Math.min(duration - 0.05, step * i).toFixed(2)));
  }
  return timestamps;
}

export async function sampleRepresentativeFrames(
  clip: TimelineClip,
  options: { count?: number; signal?: AbortSignal; useNative?: boolean } = {}
): Promise<FrameSummary[]> {
  if (clip.type === "audio" || clip.type === "text" || clip.offline) {
    return [];
  }

  const count = options.count ?? 3;
  const cacheKey = `${clip.id}:${clip.duration.toFixed(2)}:${count}:${clip.url || "nourl"}`;
  if (frameSampleCache.has(cacheKey)) {
    return frameSampleCache.get(cacheKey)!;
  }

  const timestamps = computeSampleTimestamps(clip.duration, count);
  if (timestamps.length === 0) return [];

  if (options.signal?.aborted) {
    return [];
  }

  // Reuse existing clip thumbnail if available and only 1 frame needed
  if (clip.thumbnailUrl && count === 1) {
    const res: FrameSummary[] = [
      {
        assetId: clip.id,
        timestamp: timestamps[0],
        thumbnailUrl: clip.thumbnailUrl,
        source: "cache",
        provenance: "deterministic_sample",
      },
    ];
    frameSampleCache.set(cacheKey, res);
    return res;
  }

  // Tauri native filmstrip if requested & desktop
  if (options.useNative && isDesktopApp() && clip.filePath) {
    try {
      const { getFilmstripThumbnails } = await import("@/lib/media-engine");
      const urls = await getFilmstripThumbnails(clip.filePath, timestamps.length, 240, 135);
      if (urls.length > 0) {
        const res: FrameSummary[] = timestamps.map((ts, idx) => ({
          assetId: clip.id,
          timestamp: ts,
          thumbnailUrl: urls[idx] || clip.thumbnailUrl,
          source: urls[idx] ? "tauri_ffmpeg" : "unavailable",
          provenance: "deterministic_sample",
        }));
        frameSampleCache.set(cacheKey, res);
        return res;
      }
    } catch {
      // Fall through to browser canvas sampler
    }
  }

  // Browser canvas sampler (reuses video-thumbnails.ts with in-memory cache)
  const frames: FrameSummary[] = [];
  for (const ts of timestamps) {
    if (options.signal?.aborted) break;
    let url = "";
    if (typeof document !== "undefined" && clip.url) {
      url = await getVideoThumbnail(clip.url, (clip.offset || 0) + ts);
    }
    frames.push({
      assetId: clip.id,
      timestamp: ts,
      thumbnailUrl: url || clip.thumbnailUrl || undefined,
      source: url ? "browser_canvas" : clip.thumbnailUrl ? "cache" : "unavailable",
      provenance: "deterministic_sample",
    });
  }

  frameSampleCache.set(cacheKey, frames);
  return frames;
}
