import { useState, useEffect } from "react";

// Global in-memory cache for extracted video frame data URLs
const thumbnailCache = new Map<string, string>();
const activeRequests = new Map<string, Promise<string>>();

const MAX_THUMB_CONCURRENCY = 2;
let activeThumbJobs = 0;
const thumbWaitQueue: Array<() => void> = [];

function enqueueThumbJob<T>(fn: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const run = () => {
      activeThumbJobs++;
      fn()
        .then(resolve, reject)
        .finally(() => {
          activeThumbJobs--;
          const next = thumbWaitQueue.shift();
          if (next) next();
        });
    };
    if (activeThumbJobs < MAX_THUMB_CONCURRENCY) {
      run();
    } else {
      thumbWaitQueue.push(run);
    }
  });
}

/**
 * Extracts a frame from a video URL using an offscreen video element and HTML5 canvas.
 * Caches results in memory so repetitive renders are instantaneous.
 */
export async function getVideoThumbnail(url?: string, time = 0.5): Promise<string> {
  if (!url || typeof document === "undefined") return "";

  // If already in cache, return immediately
  const cacheKey = `${url}_${time.toFixed(1)}`;
  if (thumbnailCache.has(cacheKey)) {
    return thumbnailCache.get(cacheKey)!;
  }

  // De-duplicate in-flight requests for the exact same URL + time
  if (activeRequests.has(cacheKey)) {
    return activeRequests.get(cacheKey)!;
  }

  const promise = enqueueThumbJob(() => new Promise<string>((resolve) => {
    const video = document.createElement("video");
    if (url.startsWith("http://") || url.startsWith("https://")) {
      if (!url.startsWith("http://asset.localhost")) {
        video.crossOrigin = "anonymous";
      }
    }
    video.preload = "auto";
    video.muted = true;
    video.playsInline = true;

    let finished = false;

    const cleanup = () => {
      video.removeAttribute("src");
      video.load();
      activeRequests.delete(cacheKey);
    };

    const finish = (dataUrl: string) => {
      if (finished) return;
      finished = true;
      if (dataUrl) {
        thumbnailCache.set(cacheKey, dataUrl);
      }
      cleanup();
      resolve(dataUrl);
    };

    // Safety timeout: resolve empty if video doesn't load within 2.5s
    const timer = setTimeout(() => {
      finish("");
    }, 2500);

    video.onloadeddata = () => {
      try {
        const targetTime = Math.min(
          time,
          Number.isFinite(video.duration) && video.duration > 0.2 ? video.duration - 0.1 : 0.1
        );
        video.currentTime = Math.max(0.05, targetTime);
      } catch {
        finish("");
      }
    };

    video.onseeked = () => {
      clearTimeout(timer);
      try {
        const canvas = document.createElement("canvas");
        const vw = video.videoWidth || 320;
        const vh = video.videoHeight || 180;
        // Keep thumbnail lightweight (max 240px width)
        const scale = Math.min(1, 240 / vw);
        canvas.width = Math.max(80, Math.round(vw * scale));
        canvas.height = Math.max(45, Math.round(vh * scale));

        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const dataUrl = canvas.toDataURL("image/jpeg", 0.7);
          finish(dataUrl);
          return;
        }
      } catch (err) {
        console.warn("Canvas capture failed for video thumbnail:", err);
      }
      finish("");
    };

    video.onerror = () => {
      clearTimeout(timer);
      finish("");
    };

    video.src = url;
  }));

  activeRequests.set(cacheKey, promise);
  return promise;
}

/**
 * React hook that returns a video thumbnail.
 * If existingThumbnail is valid, it uses it immediately.
 * Otherwise, it triggers non-blocking background frame extraction.
 */
export function useVideoThumbnail(
  url?: string,
  existingThumbnail?: string,
  time = 0.5
): string | undefined {
  const [thumb, setThumb] = useState<string | undefined>(() => {
    if (existingThumbnail && !existingThumbnail.endsWith(".mov") && !existingThumbnail.endsWith(".mp4")) {
      return existingThumbnail;
    }
    if (url) {
      const cacheKey = `${url}_${time.toFixed(1)}`;
      return thumbnailCache.get(cacheKey);
    }
    return undefined;
  });

  useEffect(() => {
    if (existingThumbnail && !existingThumbnail.endsWith(".mov") && !existingThumbnail.endsWith(".mp4")) {
      setThumb(existingThumbnail);
      return;
    }
    if (!url) return;

    let isMounted = true;
    getVideoThumbnail(url, time).then((extracted) => {
      if (isMounted && extracted) {
        setThumb(extracted);
      }
    });

    return () => {
      isMounted = false;
    };
  }, [url, existingThumbnail, time]);

  return thumb;
}
