/**
 * Browser-Based Subject Segmentation (Text Behind Person)
 *
 * Uses @mediapipe/tasks-vision ImageSegmenter in stateless IMAGE mode so it
 * works identically for still images, paused/scrubbed video frames, and live
 * playback without monotonic-timestamp lockups.
 */

import { FilesetResolver, ImageSegmenter } from "@mediapipe/tasks-vision";
import { persistSubjectMaskToLoupe } from "./loupe-bundle-fs";

const MEDIAPIPE_WASM_ROOT =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm";
const SELFIE_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite";

export type SegmentableSource = HTMLImageElement | HTMLVideoElement;

let segmenterPromise: Promise<{
  segmenter: ImageSegmenter;
  maskIndex: number;
  invert: boolean;
}> | null = null;
let lastSegmenterError: string | null = null;
let maskBufferCanvas: HTMLCanvasElement | null = null;
let frameSnapshotCanvas: HTMLCanvasElement | null = null;
let prevMaskAlpha: Float32Array | null = null;
let lastVideoTimestampMs = 0;
let lastSegmentedImageSrc: string | null = null;
let inFlight = false;

export function getSubjectSegmenterError(): string | null {
  return lastSegmenterError;
}

export function resetSubjectMaskCache(): void {
  lastSegmentedImageSrc = null;
}

function resolveForegroundChannel(labels: string[]): {
  maskIndex: number;
  invert: boolean;
} {
  const lower = labels.map((l) => l.toLowerCase());
  const fgIdx = lower.findIndex(
    (l) => l.includes("person") || l.includes("selfie") || l.includes("foreground")
  );
  if (fgIdx >= 0) {
    return { maskIndex: fgIdx, invert: false };
  }
  if (lower.length === 1 && lower[0].includes("background")) {
    return { maskIndex: 0, invert: true };
  }
  // Default 2-class models often place background at 0 and person at 1
  if (lower.length >= 2 && lower[0].includes("background")) {
    return { maskIndex: 1, invert: false };
  }
  return { maskIndex: 0, invert: false };
}

export async function getSubjectSegmenter(): Promise<{
  segmenter: ImageSegmenter;
  maskIndex: number;
  invert: boolean;
} | null> {
  if (typeof window === "undefined") return null;
  if (segmenterPromise) {
    try {
      return await segmenterPromise;
    } catch {
      return null;
    }
  }

  segmenterPromise = (async () => {
    try {
      const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_ROOT);
      let segmenter: ImageSegmenter;
      try {
        segmenter = await ImageSegmenter.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: SELFIE_MODEL_URL,
            delegate: "GPU",
          },
          runningMode: "VIDEO",
          outputCategoryMask: false,
          outputConfidenceMasks: true,
        });
      } catch {
        segmenter = await ImageSegmenter.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: SELFIE_MODEL_URL,
            delegate: "CPU",
          },
          runningMode: "VIDEO",
          outputCategoryMask: false,
          outputConfidenceMasks: true,
        });
      }
      const labels = typeof segmenter.getLabels === "function" ? segmenter.getLabels() : [];
      const { maskIndex, invert } = resolveForegroundChannel(labels);
      console.info("[subject-segmentation] initialized", { labels, maskIndex, invert });
      lastSegmenterError = null;
      return { segmenter, maskIndex, invert };
    } catch (err) {
      lastSegmenterError =
        err instanceof Error ? err.message : "Could not initialize subject segmentation";
      segmenterPromise = null;
      throw err;
    }
  })();

  try {
    return await segmenterPromise;
  } catch {
    return null;
  }
}

/**
 * Pure compositing helper: writes the `(mw, mh)` confidence mask into
 * `maskCanvas` sized strictly to `(mw, mh)`, then draws the source media at
 * `(srcW, srcH)` onto `targetCanvas` and applies `destination-in` so the mask
 * upscales cleanly across the entire frame.
 */
export function composeForegroundCutout(
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  maskData: Float32Array,
  mw: number,
  mh: number,
  maskCanvas: HTMLCanvasElement,
  targetCanvas: HTMLCanvasElement,
  invertMask = false
): boolean {
  if (srcW <= 0 || srcH <= 0 || mw <= 0 || mh <= 0) return false;

  if (targetCanvas.width !== srcW || targetCanvas.height !== srcH) {
    targetCanvas.width = srcW;
    targetCanvas.height = srcH;
  }
  // Crucial: maskCanvas MUST match the mask's (mw, mh) dimensions so drawImage
  // bilinearly upscales it to (srcW, srcH) instead of clipping to top-left!
  if (maskCanvas.width !== mw || maskCanvas.height !== mh) {
    maskCanvas.width = mw;
    maskCanvas.height = mh;
  }

  const ctx = targetCanvas.getContext("2d");
  const maskCtx = maskCanvas.getContext("2d");
  if (!ctx || !maskCtx) return false;

  const imgData = maskCtx.createImageData(mw, mh);
  const px = imgData.data;
  const len = Math.min(maskData.length, mw * mh);
  if (!prevMaskAlpha || prevMaskAlpha.length !== len) {
    prevMaskAlpha = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      prevMaskAlpha[i] = invertMask ? 1 - maskData[i] : maskData[i];
    }
  }
  for (let i = 0; i < len; i++) {
    const rawCur = invertMask ? 1 - maskData[i] : maskData[i];
    // Temporal EMA smoothing eliminates frame-to-frame edge jitter/flicker
    const smoothedRaw = prevMaskAlpha[i] * 0.35 + rawCur * 0.65;
    prevMaskAlpha[i] = smoothedRaw;
    // Smoothstep feathering across 0.30..0.75 for crisp person edges without halo
    const t = smoothedRaw <= 0.3 ? 0 : smoothedRaw >= 0.75 ? 1 : (smoothedRaw - 0.3) / 0.45;
    const smooth = t * t * (3 - 2 * t);
    const alpha = Math.round(smooth * 255);
    const o = i * 4;
    px[o] = 255;
    px[o + 1] = 255;
    px[o + 2] = 255;
    px[o + 3] = alpha;
  }

  maskCtx.putImageData(imgData, 0, 0);
  ctx.clearRect(0, 0, srcW, srcH);
  ctx.globalCompositeOperation = "source-over";
  ctx.drawImage(source, 0, 0, srcW, srcH);
  ctx.globalCompositeOperation = "destination-in";
  ctx.drawImage(maskCanvas, 0, 0, srcW, srcH);
  ctx.globalCompositeOperation = "source-over";
  return true;
}

function getSourceDimensions(source: SegmentableSource): { w: number; h: number; ready: boolean } {
  if (source instanceof HTMLVideoElement) {
    return {
      w: source.videoWidth,
      h: source.videoHeight,
      ready: source.readyState >= 2 && source.videoWidth > 0 && source.videoHeight > 0,
    };
  }
  return {
    w: source.naturalWidth,
    h: source.naturalHeight,
    ready: source.complete && source.naturalWidth > 0 && source.naturalHeight > 0,
  };
}

export interface NativeFrameFallback {
  filePath: string;
  timeSec: number;
  isPlaying?: boolean;
  quality?: "preview" | "export";
}

interface CachedMaskFrame {
  maskData: Float32Array;
  mw: number;
  mh: number;
}

class MaskFrameCache {
  private readonly maxEntries: number;
  private readonly map = new Map<string, CachedMaskFrame>();

  constructor(maxEntries = 180) {
    this.maxEntries = maxEntries;
  }

  makeKey(cacheKey: string, timeSec: number): string {
    return `${cacheKey}@${Math.round(Math.max(0, timeSec) * 12)}`;
  }

  get(key: string): CachedMaskFrame | undefined {
    const hit = this.map.get(key);
    if (!hit) return undefined;
    this.map.delete(key);
    this.map.set(key, hit);
    return hit;
  }

  set(key: string, entry: CachedMaskFrame): void {
    if (this.map.has(key)) this.map.delete(key);
    this.map.set(key, entry);
    while (this.map.size > this.maxEntries) {
      const oldest = this.map.keys().next().value;
      if (oldest === undefined) break;
      this.map.delete(oldest);
    }
  }

  clear(prefix?: string): void {
    if (!prefix) {
      this.map.clear();
      return;
    }
    for (const k of this.map.keys()) {
      if (k.startsWith(`${prefix}@`)) this.map.delete(k);
    }
  }
}

const maskFrameCache = new MaskFrameCache(180);
const shadowBlobUrls = new Map<string, string>();
const shadowBlobInFlight = new Map<string, Promise<string | null>>();
let shadowVideoEl: HTMLVideoElement | null = null;

function ensureShadowBlobUrl(assetUrl: string): Promise<string | null> {
  const existing = shadowBlobUrls.get(assetUrl);
  if (existing) return Promise.resolve(existing);
  const inflight = shadowBlobInFlight.get(assetUrl);
  if (inflight) return inflight;

  const p = fetch(assetUrl)
    .then((res) => (res.ok ? res.blob() : null))
    .then((blob) => {
      if (!blob) return null;
      const blobUrl = URL.createObjectURL(blob);
      shadowBlobUrls.set(assetUrl, blobUrl);
      return blobUrl;
    })
    .catch(() => null)
    .finally(() => {
      shadowBlobInFlight.delete(assetUrl);
    });
  shadowBlobInFlight.set(assetUrl, p);
  return p;
}

export function clearSubjectMaskCache(cacheKey?: string): void {
  maskFrameCache.clear(cacheKey);
}

async function loadBlobAsImage(blob: Blob): Promise<HTMLImageElement> {
  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = objectUrl;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function resolveUntaintedSource(
  source: SegmentableSource,
  outW: number,
  outH: number,
  nativeFallback?: NativeFrameFallback
): Promise<CanvasImageSource | null> {
  const srcUrl = source.currentSrc || source.src || "";
  const isTauriAsset =
    srcUrl.startsWith("asset://") || srcUrl.startsWith("http://asset.localhost");
  if (!isTauriAsset) return source;

  if (source instanceof HTMLImageElement) {
    const res = await fetch(srcUrl);
    if (!res.ok) return null;
    const blob = await res.blob();
    return await loadBlobAsImage(blob);
  }

  // Fast path: reuse a one-time same-origin blob: shadow <video> (zero FFmpeg IPC per frame)
  const cachedBlobUrl = shadowBlobUrls.get(srcUrl);
  if (cachedBlobUrl) {
    if (!shadowVideoEl) {
      shadowVideoEl = document.createElement("video");
      shadowVideoEl.muted = true;
      shadowVideoEl.playsInline = true;
      shadowVideoEl.preload = "auto";
    }
    if (shadowVideoEl.src !== cachedBlobUrl) {
      shadowVideoEl.src = cachedBlobUrl;
    }
    const targetTime = Math.max(0, nativeFallback?.timeSec ?? (source as HTMLVideoElement).currentTime ?? 0);
    if (shadowVideoEl.readyState >= 2) {
      if (Math.abs(shadowVideoEl.currentTime - targetTime) > 0.05 && !shadowVideoEl.seeking) {
        shadowVideoEl.currentTime = targetTime;
      }
      return shadowVideoEl;
    }
  } else {
    void ensureShadowBlobUrl(srcUrl);
  }

  // During active playback, never spawn blocking FFmpeg subprocesses while shadow blob warms up
  if (nativeFallback?.isPlaying) {
    return null;
  }

  if (nativeFallback?.filePath && typeof window !== "undefined" && (window as any).__TAURI_INTERNALS__) {
    const { invoke } = await import("@tauri-apps/api/core");
    const bytes = await invoke<number[]>("extract_video_thumbnail", {
      filePath: nativeFallback.filePath,
      timestamp: Math.max(0, nativeFallback.timeSec),
      width: outW,
      height: outH,
    });
    if (!bytes || bytes.length === 0) return null;
    const blob = new Blob([new Uint8Array(bytes)], { type: "image/jpeg" });
    return await loadBlobAsImage(blob);
  }

  return null;
}

/**
 * Segments the foreground person from an `HTMLImageElement` or `HTMLVideoElement`
 * and composites ONLY the foreground person pixels onto `targetCanvas`.
 */
export async function renderForegroundPersonMask(
  source: SegmentableSource,
  targetCanvas: HTMLCanvasElement,
  cacheKey?: string,
  nativeFallback?: NativeFrameFallback
): Promise<boolean> {
  const { w: srcW, h: srcH, ready } = getSourceDimensions(source);
  if (!ready) return false;

  const isPreview = (nativeFallback?.quality ?? "preview") === "preview";
  const scale = isPreview ? Math.min(1, 720 / Math.max(srcW, srcH)) : 1;
  const outW = Math.max(160, Math.round(srcW * scale));
  const outH = Math.max(90, Math.round(srcH * scale));

  // Still images only need segmentation once per image URL
  if (
    source instanceof HTMLImageElement &&
    lastSegmentedImageSrc === source.src &&
    targetCanvas.width === outW &&
    targetCanvas.height === outH
  ) {
    return true;
  }

  if (inFlight) return false;
  inFlight = true;

  try {
    if (!maskBufferCanvas) {
      maskBufferCanvas = document.createElement("canvas");
    }
    if (!frameSnapshotCanvas) {
      frameSnapshotCanvas = document.createElement("canvas");
    }
    if (frameSnapshotCanvas.width !== outW || frameSnapshotCanvas.height !== outH) {
      frameSnapshotCanvas.width = outW;
      frameSnapshotCanvas.height = outH;
    }
    const snapCtx = frameSnapshotCanvas.getContext("2d");
    if (!snapCtx) return false;

    const untaintedSource = await resolveUntaintedSource(source, outW, outH, nativeFallback);
    if (!untaintedSource) return false;

    snapCtx.clearRect(0, 0, outW, outH);
    snapCtx.drawImage(untaintedSource, 0, 0, outW, outH);

    // Check LRU MaskFrameCache before running MediaPipe inference
    const timeSec = nativeFallback?.timeSec ?? (source instanceof HTMLVideoElement ? source.currentTime : 0);
    const frameKey = cacheKey ? maskFrameCache.makeKey(cacheKey, timeSec) : "";
    const cachedMask = frameKey ? maskFrameCache.get(frameKey) : undefined;
    if (cachedMask) {
      const loaded = await getSubjectSegmenter();
      return composeForegroundCutout(
        frameSnapshotCanvas,
        outW,
        outH,
        cachedMask.maskData,
        cachedMask.mw,
        cachedMask.mh,
        maskBufferCanvas,
        targetCanvas,
        loaded?.invert ?? false
      );
    }

    const loaded = await getSubjectSegmenter();
    if (!loaded) return false;

    const nextTimestampMs = Math.max(lastVideoTimestampMs + 1, Math.round(performance.now()));
    lastVideoTimestampMs = nextTimestampMs;

    let drewMask = false;
    loaded.segmenter.segmentForVideo(frameSnapshotCanvas, nextTimestampMs, (result) => {
      const masks = result.confidenceMasks;
      if (!masks || masks.length === 0) return;
      const idx = Math.min(loaded.maskIndex, masks.length - 1);
      const confidenceMask = masks[idx];
      if (!confidenceMask) return;

      const maskData = confidenceMask.getAsFloat32Array();
      if (frameKey) {
        maskFrameCache.set(frameKey, {
          maskData: new Float32Array(maskData),
          mw: confidenceMask.width,
          mh: confidenceMask.height,
        });
      }
      drewMask = composeForegroundCutout(
        frameSnapshotCanvas!,
        outW,
        outH,
        maskData,
        confidenceMask.width,
        confidenceMask.height,
        maskBufferCanvas!,
        targetCanvas,
        loaded.invert
      );
      if (drewMask && source instanceof HTMLImageElement) {
        lastSegmentedImageSrc = source.src;
      }
      if (drewMask && cacheKey && maskBufferCanvas) {
        void persistSubjectMaskToLoupe(cacheKey, maskBufferCanvas, timeSec);
      }
    });

    return drewMask;
  } catch (err) {
    lastSegmenterError = err instanceof Error ? err.message : String(err);
    return false;
  } finally {
    inFlight = false;
  }
}
