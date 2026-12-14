/**
 * Video Matting & Subject Segmentation Pipeline
 *
 * Orchestrates:
 *  - MediaPipe ImageSegmenter (MattingEngine) with GPU -> CPU fallback
 *  - MatteEdgeRefiner (spatial bilateral denoise + editable alpha curves)
 *  - MatteTemporalProcessor (motion-aware stabilization)
 *  - MatteCache (versioned 24fps in-memory LRU + `.loupe/cache/mattes/` persistence)
 *  - MatteEditor (nondestructive brush layer + undo/redo)
 *  - MatteRenderer (WebGL2 guided upsampling & spill decontamination + 2D fallback)
 */

import { FilesetResolver, ImageSegmenter } from "@mediapipe/tasks-vision";
import type { ClipMatteState, MatteParams } from "@/types/editor";
import {
  clearPersistedSubjectMaskKeys,
  persistSubjectMaskToLoupe,
} from "./loupe-bundle-fs";
import {
  AIMatteAssistant,
  DEFAULT_MATTE_PARAMS,
  MatteCache,
  MatteEdgeRefiner,
  MatteEditor,
  MatteRenderer,
  MatteRequestTracker,
  MatteTemporalProcessor,
  MATTING_MODEL_ID,
  MATTING_PIPELINE_VERSION,
  normalizeMatteParams,
  type PreviewSyncMode,
} from "./matting";

const MEDIAPIPE_WASM_ROOT =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm";
const SELFIE_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite";

export type SegmentableSource = HTMLImageElement | HTMLVideoElement;

export const matteTemporalProcessor = new MatteTemporalProcessor();
export const matteEdgeRefiner = new MatteEdgeRefiner();
export const matteCache = new MatteCache(360);
export const matteEditor = new MatteEditor();
export const matteRenderer = new MatteRenderer();
export const aiMatteAssistant = new AIMatteAssistant();
export const matteRequestTracker = new MatteRequestTracker();

interface PendingScrubRequest {
  source: SegmentableSource;
  targetCanvas: HTMLCanvasElement;
  cacheKey?: string;
  nativeFallback?: NativeFrameFallback;
}
let pendingScrubTask: PendingScrubRequest | null = null;

let segmenterPromise: Promise<{
  segmenter: ImageSegmenter;
  maskIndex: number;
  invert: boolean;
}> | null = null;
let lastSegmenterError: string | null = null;
let maskBufferCanvas: HTMLCanvasElement | null = null;
let frameSnapshotCanvas: HTMLCanvasElement | null = null;
let lastVideoTimestampMs = 0;
let lastSegmentedImageSrc: string | null = null;
let inFlight = false;
let segmenterReady = false;

export interface MatteSyncTelemetry {
  framesRendered: number;
  cacheHits: number;
  cacheMisses: number;
  droppedInFlight: number;
  staleRejected: number;
  lastVideoPtsSec: number;
  lastMaskTimeSec: number;
  lastPtsDeltaMs: number;
  lastInferenceMs: number;
  lastCompositeMs: number;
  lastFrameLatencyMs: number;
  maxInferenceMs: number;
  maxCompositeMs: number;
  lastError: string | null;
}

const telemetry: MatteSyncTelemetry = {
  framesRendered: 0,
  cacheHits: 0,
  cacheMisses: 0,
  droppedInFlight: 0,
  staleRejected: 0,
  lastVideoPtsSec: 0,
  lastMaskTimeSec: 0,
  lastPtsDeltaMs: 0,
  lastInferenceMs: 0,
  lastCompositeMs: 0,
  lastFrameLatencyMs: 0,
  maxInferenceMs: 0,
  maxCompositeMs: 0,
  lastError: null,
};

export function getMatteSyncTelemetry(): MatteSyncTelemetry {
  return { ...telemetry };
}

export function resetMatteSyncTelemetry(): void {
  Object.assign(telemetry, {
    framesRendered: 0,
    cacheHits: 0,
    cacheMisses: 0,
    droppedInFlight: 0,
    staleRejected: 0,
    lastVideoPtsSec: 0,
    lastMaskTimeSec: 0,
    lastPtsDeltaMs: 0,
    lastInferenceMs: 0,
    lastCompositeMs: 0,
    lastFrameLatencyMs: 0,
    maxInferenceMs: 0,
    maxCompositeMs: 0,
    lastError: null,
  });
}

if (typeof window !== "undefined") {
  (window as any).__MATTE_SYNC_TELEMETRY__ = {
    get: getMatteSyncTelemetry,
    reset: resetMatteSyncTelemetry,
  };
}

export function getSubjectSegmenterError(): string | null {
  return lastSegmenterError;
}

export function resetSubjectMaskCache(): void {
  lastSegmentedImageSrc = null;
  matteTemporalProcessor.clear();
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
      segmenterReady = true;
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

export interface ComposeMaskOptions {
  cacheKey?: string;
  timeSec?: number;
  alreadyStabilized?: boolean;
  params?: MatteParams;
  brushCanvas?: HTMLCanvasElement | null;
}

/**
 * Pure compositing helper: refines, stabilizes (if needed), and composites the
 * foreground matte onto `targetCanvas` via GPU WebGL2 (or 2D fallback).
 */
export function composeForegroundCutout(
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  maskData: Float32Array | Uint8Array,
  mw: number,
  mh: number,
  maskCanvas: HTMLCanvasElement,
  targetCanvas: HTMLCanvasElement,
  invertMask = false,
  options?: ComposeMaskOptions
): boolean {
  if (srcW <= 0 || srcH <= 0 || mw <= 0 || mh <= 0) return false;

  const params = options?.params ?? DEFAULT_MATTE_PARAMS;
  let confidence: Float32Array | Uint8Array = maskData;

  if (!(maskData instanceof Uint8Array) && !options?.alreadyStabilized) {
    const cleaned = matteEdgeRefiner.spatialDenoise(
      maskData,
      mw,
      mh,
      false,
      params.hairDetail
    );
    confidence = matteTemporalProcessor.stabilize(
      cleaned,
      mw,
      mh,
      options?.cacheKey ?? "__default__",
      options?.timeSec ?? 0,
      params.temporalSmoothing
    );
  }

  return matteRenderer.render(
    source,
    srcW,
    srcH,
    confidence,
    mw,
    mh,
    maskCanvas,
    targetCanvas,
    params,
    options?.brushCanvas ?? null,
    invertMask
  );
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
  sourceFrameTimestampSec?: number;
  fps?: number;
  mediaKey?: string;
  isPlaying?: boolean;
  previewMode?: PreviewSyncMode;
  quality?: "preview" | "export";
  matteState?: ClipMatteState;
}

const shadowBlobUrls = new Map<string, string>();
const shadowBlobInFlight = new Map<string, Promise<string | null>>();
let shadowVideoEl: HTMLVideoElement | null = null;

export function getFastPlayableUrl(assetUrl?: string): string | undefined {
  if (!assetUrl) return assetUrl;
  const isTauriAsset =
    assetUrl.startsWith("asset://") || assetUrl.startsWith("http://asset.localhost");
  if (!isTauriAsset) return assetUrl;
  return shadowBlobUrls.get(assetUrl) ?? assetUrl;
}

export function warmFastPlayableUrl(
  assetUrl: string | undefined,
  onReady?: (blobUrl: string) => void
): void {
  if (!assetUrl) return;
  const isTauriAsset =
    assetUrl.startsWith("asset://") || assetUrl.startsWith("http://asset.localhost");
  if (!isTauriAsset) return;
  const existing = shadowBlobUrls.get(assetUrl);
  if (existing) {
    onReady?.(existing);
    return;
  }
  void ensureShadowBlobUrl(assetUrl).then((blobUrl) => {
    if (blobUrl) onReady?.(blobUrl);
  });
}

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
  matteCache.clear(cacheKey);
  matteTemporalProcessor.clear(cacheKey);
  clearPersistedSubjectMaskKeys(cacheKey);
  if (!cacheKey) {
    for (const blobUrl of shadowBlobUrls.values()) {
      URL.revokeObjectURL(blobUrl);
    }
    shadowBlobUrls.clear();
  }
}

async function syncShadowVideo(
  shadow: HTMLVideoElement,
  source: HTMLVideoElement,
  targetTime: number,
  isPlaying: boolean
): Promise<HTMLVideoElement | null> {
  if (shadow.readyState < 2) {
    return null;
  }

  if (isPlaying) {
    const rate = source.playbackRate > 0 ? source.playbackRate : 1;
    if (shadow.playbackRate !== rate) {
      shadow.playbackRate = rate;
    }
    if (shadow.paused) {
      void shadow.play().catch(() => {});
    }
    if (Math.abs(shadow.currentTime - targetTime) > 0.12 && !shadow.seeking) {
      shadow.currentTime = targetTime;
    }
    return shadow;
  }

  if (!shadow.paused) {
    shadow.pause();
  }
  if (Math.abs(shadow.currentTime - targetTime) > 0.02) {
    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        shadow.removeEventListener("seeked", done);
        resolve();
      };
      shadow.addEventListener("seeked", done, { once: true });
      shadow.currentTime = targetTime;
      setTimeout(done, 90);
    });
  }
  return shadow;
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
    const synced = await syncShadowVideo(
      shadowVideoEl,
      source as HTMLVideoElement,
      targetTime,
      Boolean(nativeFallback?.isPlaying)
    );
    if (synced) return synced;
  } else {
    void ensureShadowBlobUrl(srcUrl);
  }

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

export function prewarmSubjectSegmenter(): void {
  if (typeof window === "undefined" || segmenterReady || segmenterPromise) return;
  const run = () => {
    void getSubjectSegmenter();
  };
  if (typeof (window as any).requestIdleCallback === "function") {
    (window as any).requestIdleCallback(run, { timeout: 500 });
  } else {
    setTimeout(run, 100);
  }
}

/**
 * Segments and refines the foreground subject from an `HTMLImageElement` or
 * `HTMLVideoElement` and composites the decontaminated cutout onto `targetCanvas`.
 */
export async function renderForegroundPersonMask(
  source: SegmentableSource,
  targetCanvas: HTMLCanvasElement,
  cacheKey?: string,
  nativeFallback?: NativeFrameFallback
): Promise<boolean> {
  const frameStartMs = typeof performance !== "undefined" ? performance.now() : 0;
  const effectiveClipKey = nativeFallback?.mediaKey || cacheKey || "__default__";
  const fps =
    nativeFallback?.fps && Number.isFinite(nativeFallback.fps) && nativeFallback.fps >= 5
      ? nativeFallback.fps
      : 30;
  const frameDurationSec = 1 / fps;

  const prevReq = matteRequestTracker.getLatestRequest(targetCanvas);
  const clipChanged = prevReq !== undefined && prevReq.clipKey !== effectiveClipKey;
  if (clipChanged) {
    matteRenderer.clear(targetCanvas);
  }

  const { w: srcW, h: srcH, ready } = getSourceDimensions(source);
  if (!ready) {
    if (!nativeFallback?.isPlaying) matteRenderer.clear(targetCanvas);
    return false;
  }

  const previewMode: PreviewSyncMode =
    nativeFallback?.previewMode ?? (nativeFallback?.isPlaying ? "playback" : "scrub");
  const isPreview = (nativeFallback?.quality ?? "preview") === "preview";
  const scale = isPreview ? Math.min(1, 720 / Math.max(srcW, srcH)) : 1;
  const outW = Math.max(160, Math.round(srcW * scale));
  const outH = Math.max(90, Math.round(srcH * scale));
  const resolutionKey = isPreview ? "720p" : `${outW}x${outH}`;

  const matteState = nativeFallback?.matteState;
  const params = normalizeMatteParams(matteState?.params);
  const strokes = matteState?.strokes ?? [];

  if (
    source instanceof HTMLImageElement &&
    lastSegmentedImageSrc === source.src &&
    targetCanvas.width === outW &&
    targetCanvas.height === outH &&
    strokes.length === 0
  ) {
    return true;
  }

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

  // If MediaPipe inference is already running, queue latest-wins without
  // invalidating the in-flight requestId, unless a cached mask can paint immediately.
  if (inFlight) {
    const quickTimeSec =
      previewMode !== "playback" && source instanceof HTMLVideoElement
        ? source.currentTime
        : nativeFallback?.sourceFrameTimestampSec ??
          (source instanceof HTMLVideoElement && source.readyState >= 2
            ? source.currentTime
            : nativeFallback?.timeSec ?? 0);
    const quickTol =
      previewMode === "playback" ? frameDurationSec * 2.5 : frameDurationSec * 0.55;
    const quickKey = effectiveClipKey
      ? matteCache.makeKey(effectiveClipKey, quickTimeSec, resolutionKey, fps)
      : "";
    const quickHit = quickKey
      ? matteCache.get(quickKey) ??
        matteCache.getNearest(effectiveClipKey, quickTimeSec, resolutionKey, quickTol)
      : undefined;
    if (quickHit) {
      const quickInvert = nativeFallback?.matteState?.outputMode === "erase-subject";
      const quickBrush =
        strokes.length > 0 ? matteEditor.rasterizeBrushLayer(strokes, outW, outH, quickTimeSec) : null;
      snapCtx.clearRect(0, 0, outW, outH);
      snapCtx.drawImage(source, 0, 0, outW, outH);
      const ok = composeForegroundCutout(
        frameSnapshotCanvas,
        outW,
        outH,
        quickHit.maskData,
        quickHit.mw,
        quickHit.mh,
        maskBufferCanvas,
        targetCanvas,
        quickInvert,
        { cacheKey: effectiveClipKey, timeSec: quickTimeSec, alreadyStabilized: true, params, brushCanvas: quickBrush }
      );
      pendingScrubTask = { source, targetCanvas, cacheKey: effectiveClipKey, nativeFallback };
      return ok;
    }
    telemetry.droppedInFlight++;
    pendingScrubTask = { source, targetCanvas, cacheKey: effectiveClipKey, nativeFallback };
    return false;
  }

  const { requestId } = matteRequestTracker.beginRequest(
    targetCanvas,
    effectiveClipKey,
    nativeFallback?.timeSec ?? 0
  );

  // When paused/scrubbing/hovering while the <video> is still seeking, clear any
  // previous mask and let TimelineSyncEngine's `seeked` listener trigger the mask
  // as soon as the new video frame is actually decoded and presented.
  if (previewMode !== "playback" && source instanceof HTMLVideoElement && source.seeking) {
    matteRenderer.clear(targetCanvas);
    return false;
  }

  // Use the actual presented video frame timestamp as the single source of truth
  const timeSec =
    previewMode !== "playback" && source instanceof HTMLVideoElement
      ? source.currentTime
      : nativeFallback?.sourceFrameTimestampSec ??
        (source instanceof HTMLVideoElement && source.readyState >= 2
          ? source.currentTime
          : nativeFallback?.timeSec ?? 0);
  const alignedFallback = nativeFallback ? { ...nativeFallback, timeSec } : undefined;

  const invertMask = nativeFallback?.matteState?.outputMode === "erase-subject";
  const cacheToleranceSec = previewMode === "playback" ? frameDurationSec * 1.15 : frameDurationSec * 0.55;
  const frameKey = effectiveClipKey
    ? matteCache.makeKey(effectiveClipKey, timeSec, resolutionKey, fps)
    : "";
  const cachedMask = frameKey
    ? matteCache.get(frameKey) ??
      matteCache.getNearest(effectiveClipKey, timeSec, resolutionKey, cacheToleranceSec)
    : undefined;

  // Never leave a stale matte visible while seeking/scrubbing to an uncached frame
  if (!cachedMask && previewMode !== "playback") {
    matteRenderer.clear(targetCanvas);
  }

  const srcUrl = source.currentSrc || source.src || "";
  const isTauriAsset =
    srcUrl.startsWith("asset://") || srcUrl.startsWith("http://asset.localhost");
  const untaintedSource = isTauriAsset
    ? await resolveUntaintedSource(source, outW, outH, alignedFallback)
    : source;
  if (!untaintedSource || !matteRequestTracker.isCurrent(targetCanvas, requestId)) {
    return false;
  }

  snapCtx.clearRect(0, 0, outW, outH);
  snapCtx.drawImage(untaintedSource, 0, 0, outW, outH);

  const brushCanvas =
    strokes.length > 0 ? matteEditor.rasterizeBrushLayer(strokes, outW, outH, timeSec) : null;

  if (nativeFallback?.matteState?.outputMode === "manual") {
    const solidMw = 64;
    const solidMh = 64;
    const solidMask = new Uint8Array(solidMw * solidMh);
    solidMask.fill(255);
    const ok = composeForegroundCutout(
      frameSnapshotCanvas,
      outW,
      outH,
      solidMask,
      solidMw,
      solidMh,
      maskBufferCanvas,
      targetCanvas,
      false,
      { cacheKey: effectiveClipKey, timeSec, alreadyStabilized: true, params, brushCanvas }
    );
    return ok;
  }

  if (cachedMask) {
    telemetry.cacheHits++;
    const compStart = performance.now();
    const ok = composeForegroundCutout(
      frameSnapshotCanvas,
      outW,
      outH,
      cachedMask.maskData,
      cachedMask.mw,
      cachedMask.mh,
      maskBufferCanvas,
      targetCanvas,
      invertMask,
      { cacheKey: effectiveClipKey, timeSec, alreadyStabilized: true, params, brushCanvas }
    );
    const compMs = performance.now() - compStart;
    if (ok) {
      const videoPts = source instanceof HTMLVideoElement ? source.currentTime : timeSec;
      telemetry.framesRendered++;
      telemetry.lastVideoPtsSec = videoPts;
      telemetry.lastMaskTimeSec = cachedMask.sourceTimeSec ?? timeSec;
      telemetry.lastPtsDeltaMs = Math.abs(videoPts - telemetry.lastMaskTimeSec) * 1000;
      telemetry.lastCompositeMs = compMs;
      telemetry.maxCompositeMs = Math.max(telemetry.maxCompositeMs, compMs);
      telemetry.lastFrameLatencyMs = performance.now() - frameStartMs;
    }
    return ok;
  }

  telemetry.cacheMisses++;

  if (inFlight) {
    telemetry.droppedInFlight++;
    pendingScrubTask = { source, targetCanvas, cacheKey: effectiveClipKey, nativeFallback };
    return false;
  }

  inFlight = true;
  try {
    const wasReady = segmenterReady;
    const loaded = await getSubjectSegmenter();
    if (!loaded || !matteRequestTracker.isCurrent(targetCanvas, requestId)) {
      return false;
    }

    // If WASM just finished initializing, re-sample the live video frame so
    // we never segment a stale pre-init snapshot over a newer video frame.
    if (!wasReady && untaintedSource instanceof HTMLVideoElement) {
      if (untaintedSource.readyState < 2 || untaintedSource.seeking) {
        return false;
      }
      snapCtx.clearRect(0, 0, outW, outH);
      snapCtx.drawImage(untaintedSource, 0, 0, outW, outH);
    }

    // Re-validate that the video element hasn't moved to a different frame while loading
    if (
      previewMode !== "playback" &&
      source instanceof HTMLVideoElement &&
      Math.abs(source.currentTime - timeSec) > Math.max(0.05, frameDurationSec * 1.5)
    ) {
      return false;
    }

    const nextTimestampMs = Math.max(lastVideoTimestampMs + 1, Math.round(performance.now()));
    lastVideoTimestampMs = nextTimestampMs;

    let drewMask = false;
    const inferStart = performance.now();
    loaded.segmenter.segmentForVideo(frameSnapshotCanvas, nextTimestampMs, (result) => {
      const inferMs = performance.now() - inferStart;
      if (!matteRequestTracker.isCurrent(targetCanvas, requestId)) {
        telemetry.staleRejected++;
        return;
      }
      if (
        previewMode !== "playback" &&
        source instanceof HTMLVideoElement &&
        Math.abs(source.currentTime - timeSec) > Math.max(0.05, frameDurationSec * 1.5)
      ) {
        telemetry.staleRejected++;
        return;
      }
      const masks = result.confidenceMasks;
      if (!masks || masks.length === 0) return;
      const idx = Math.min(loaded.maskIndex, masks.length - 1);
      const confidenceMask = masks[idx];
      if (!confidenceMask) return;

      const rawMaskData = confidenceMask.getAsFloat32Array();
      const mw = confidenceMask.width;
      const mh = confidenceMask.height;

      const cleaned = matteEdgeRefiner.spatialDenoise(
        rawMaskData,
        mw,
        mh,
        loaded.invert,
        params.hairDetail
      );
      // Only apply temporal blending during sequential playback; scrub/hover jumps use clean spatial matte
      const effectiveTemporal = previewMode === "playback" ? params.temporalSmoothing : 0;
      const stabilized = matteTemporalProcessor.stabilize(
        cleaned,
        mw,
        mh,
        effectiveClipKey,
        timeSec,
        effectiveTemporal
      );

      if (effectiveClipKey && frameKey) {
        const quantized = new Uint8Array(stabilized.length);
        for (let i = 0; i < stabilized.length; i++) {
          quantized[i] = Math.max(0, Math.min(255, Math.round(stabilized[i] * 255)));
        }
        matteCache.set(effectiveClipKey, frameKey, {
          maskData: quantized,
          mw,
          mh,
          sourceTimeSec: timeSec,
          fps,
          modelId: MATTING_MODEL_ID,
          pipelineVersion: MATTING_PIPELINE_VERSION,
          resolutionKey,
        });
      }

      // Re-sample the live video frame after async inference so composited pixels
      // stay 1:1 in sync with the presented <video> frame during playback.
      if (
        previewMode === "playback" &&
        untaintedSource instanceof HTMLVideoElement &&
        untaintedSource.readyState >= 2
      ) {
        snapCtx.clearRect(0, 0, outW, outH);
        snapCtx.drawImage(untaintedSource, 0, 0, outW, outH);
      }

      const compStart = performance.now();
      drewMask = composeForegroundCutout(
        frameSnapshotCanvas!,
        outW,
        outH,
        stabilized,
        mw,
        mh,
        maskBufferCanvas!,
        targetCanvas,
        invertMask,
        { cacheKey: effectiveClipKey, timeSec, alreadyStabilized: true, params, brushCanvas }
      );
      const compMs = performance.now() - compStart;
      if (drewMask) {
        const videoPts = source instanceof HTMLVideoElement ? source.currentTime : timeSec;
        telemetry.framesRendered++;
        telemetry.lastVideoPtsSec = videoPts;
        telemetry.lastMaskTimeSec = timeSec;
        telemetry.lastPtsDeltaMs = Math.abs(videoPts - timeSec) * 1000;
        telemetry.lastInferenceMs = inferMs;
        telemetry.maxInferenceMs = Math.max(telemetry.maxInferenceMs, inferMs);
        telemetry.lastCompositeMs = compMs;
        telemetry.maxCompositeMs = Math.max(telemetry.maxCompositeMs, compMs);
        telemetry.lastFrameLatencyMs = performance.now() - frameStartMs;
      }
      if (drewMask && source instanceof HTMLImageElement) {
        lastSegmentedImageSrc = source.src;
      }
      if (drewMask && effectiveClipKey && maskBufferCanvas) {
        void persistSubjectMaskToLoupe(effectiveClipKey, maskBufferCanvas, timeSec);
      }
    });

    return drewMask;
  } catch (err) {
    lastSegmenterError = err instanceof Error ? err.message : String(err);
    telemetry.lastError = lastSegmenterError;
    return false;
  } finally {
    inFlight = false;
    const queued = pendingScrubTask;
    if (queued) {
      pendingScrubTask = null;
      const liveTimeSec =
        queued.source instanceof HTMLVideoElement && queued.source.readyState >= 2
          ? queued.source.currentTime
          : queued.nativeFallback?.timeSec;
      const refreshedFallback =
        queued.nativeFallback && liveTimeSec !== undefined
          ? {
              ...queued.nativeFallback,
              timeSec: liveTimeSec,
              sourceFrameTimestampSec: liveTimeSec,
            }
          : queued.nativeFallback;
      void renderForegroundPersonMask(
        queued.source,
        queued.targetCanvas,
        queued.cacheKey,
        refreshedFallback
      );
    }
  }
}
