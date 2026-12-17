/**
 * Video Matting & Universal Subject Segmentation Pipeline
 *
 * Orchestrates:
 *  - SegmentationProviderRegistry (ONNX RMBG / SlimSAM Point+Box / MediaPipe IMAGE-mode)
 *  - ClipMatteAnalyzer (non-blocking directional window pre-analysis)
 *  - MatteCache (128 MB byte-budgeted exact-frame LRU)
 *  - MatteEdgeRefiner & MatteTemporalProcessor
 *  - MatteEditor (nondestructive brush layer + undo/redo)
 *  - MatteRenderer (WebGL2 guided upsampling & spill decontamination + 2D fallback)
 */

import type {
  ClipMatteState,
  MatteEngineId,
  MatteParams,
  MatteSelectionPrompt,
} from "@/types/editor";
import {
  clearPersistedSubjectMaskKeys,
  persistSubjectMaskToLoupe,
} from "./loupe-bundle-fs";
import {
  AIMatteAssistant,
  DEFAULT_MATTE_CACHE_MAX_BYTES,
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
  sanitizeMatteFps,
  timeSecToFrameIndex,
  type PreviewSyncMode,
} from "./matting";
import {
  clipMatteAnalyzer,
  hashSelectionPrompts,
  segmentationRegistry,
  type MatteAnalysisProgress,
} from "./segmentation";

export type SegmentableSource = HTMLImageElement | HTMLVideoElement;

export const matteTemporalProcessor = new MatteTemporalProcessor();
export const matteEdgeRefiner = new MatteEdgeRefiner();
export const matteCache = new MatteCache(4096, DEFAULT_MATTE_CACHE_MAX_BYTES);
export const matteEditor = new MatteEditor();
export const matteRenderer = new MatteRenderer();
export const aiMatteAssistant = new AIMatteAssistant();
export const matteRequestTracker = new MatteRequestTracker();

const MAX_INFERENCE_EDGE = 384;

let maskBufferCanvas: HTMLCanvasElement | null = null;
let frameSnapshotCanvas: HTMLCanvasElement | null = null;
let inferenceWorkCanvas: HTMLCanvasElement | null = null;
let lastSegmenterError: string | null = null;
let segmenterReady = false;

const analysisProgressByClip = new Map<string, MatteAnalysisProgress>();
const analysisListeners = new Set<(progress: MatteAnalysisProgress) => void>();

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
  telemetry.framesRendered = 0;
  telemetry.cacheHits = 0;
  telemetry.cacheMisses = 0;
  telemetry.droppedInFlight = 0;
  telemetry.staleRejected = 0;
  telemetry.lastVideoPtsSec = 0;
  telemetry.lastMaskTimeSec = 0;
  telemetry.lastPtsDeltaMs = 0;
  telemetry.lastInferenceMs = 0;
  telemetry.lastCompositeMs = 0;
  telemetry.lastFrameLatencyMs = 0;
  telemetry.maxInferenceMs = 0;
  telemetry.maxCompositeMs = 0;
  telemetry.lastError = null;
}

export function isSubjectSegmenterReady(): boolean {
  return segmenterReady;
}

export function getSubjectSegmenterError(): string | null {
  return lastSegmenterError;
}

export function resetSubjectMaskCache(): void {
  matteTemporalProcessor.clear();
}

export function subscribeMatteAnalysisProgress(
  listener: (progress: MatteAnalysisProgress) => void
): () => void {
  analysisListeners.add(listener);
  return () => {
    analysisListeners.delete(listener);
  };
}

export function getMatteAnalysisProgress(clipKey: string): MatteAnalysisProgress | undefined {
  return analysisProgressByClip.get(clipKey);
}

function emitAnalysisProgress(progress: MatteAnalysisProgress): void {
  analysisProgressByClip.set(progress.clipKey, progress);
  for (const listener of analysisListeners) {
    listener(progress);
  }
}

export function cancelClipMatteAnalysis(clipKey?: string): void {
  clipMatteAnalyzer.cancel(clipKey);
}

export function preAnalyzeClipMattes(options: {
  clipKey: string;
  sourceUrl: string;
  durationSec: number;
  fps?: number;
  centerTimeSec?: number;
  direction?: "forward" | "reverse";
  resolutionKey?: string;
  engineId?: MatteEngineId;
  prompts?: MatteSelectionPrompt[];
}): Promise<void> {
  return clipMatteAnalyzer.analyzeClip({
    ...options,
    cache: matteCache,
    onProgress: emitAnalysisProgress,
  });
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
  clipId?: string;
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
  clipMatteAnalyzer.cancel(cacheKey);
  if (cacheKey) {
    analysisProgressByClip.delete(cacheKey);
  } else {
    analysisProgressByClip.clear();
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
    const targetTime = Math.max(
      0,
      nativeFallback?.timeSec ?? (source as HTMLVideoElement).currentTime ?? 0
    );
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

export function prewarmSubjectSegmenter(engineId: MatteEngineId = "auto"): void {
  if (typeof window === "undefined") return;
  void segmentationRegistry.prewarm(engineId).then((ok) => {
    segmenterReady = ok;
    if (!ok) {
      lastSegmenterError = "Could not initialize subject segmentation";
    } else {
      lastSegmenterError = null;
    }
  });
}

function captureSnapshot(
  drawable: CanvasImageSource,
  outW: number,
  outH: number
): HTMLCanvasElement | null {
  if (!frameSnapshotCanvas && typeof document !== "undefined") {
    frameSnapshotCanvas = document.createElement("canvas");
  }
  if (!frameSnapshotCanvas) return null;
  if (frameSnapshotCanvas.width !== outW || frameSnapshotCanvas.height !== outH) {
    frameSnapshotCanvas.width = outW;
    frameSnapshotCanvas.height = outH;
  }
  const ctx = frameSnapshotCanvas.getContext("2d");
  if (!ctx) return null;
  ctx.clearRect(0, 0, outW, outH);
  ctx.drawImage(drawable, 0, 0, outW, outH);
  return frameSnapshotCanvas;
}

export async function renderForegroundPersonMask(
  source: SegmentableSource,
  targetCanvas: HTMLCanvasElement,
  cacheKey?: string,
  nativeFallback?: NativeFrameFallback
): Promise<boolean> {
  if (typeof window === "undefined") return false;
  const dims = getSourceDimensions(source);
  if (!dims.ready) {
    matteRenderer.clear(targetCanvas);
    return false;
  }

  if (source instanceof HTMLVideoElement && source.seeking && !nativeFallback?.isPlaying) {
    matteRenderer.clear(targetCanvas);
    return false;
  }

  const quality = nativeFallback?.quality ?? "preview";
  const maxDim = quality === "export" ? Math.max(dims.w, dims.h) : 720;
  const scale = Math.min(1, maxDim / Math.max(dims.w, dims.h));
  const outW = Math.max(1, Math.round(dims.w * scale));
  const outH = Math.max(1, Math.round(dims.h * scale));
  const resolutionKey = quality === "export" ? `${outW}x${outH}` : "720p";

  if (!maskBufferCanvas) {
    maskBufferCanvas = document.createElement("canvas");
  }

  const isVideo = source instanceof HTMLVideoElement;
  const effectiveClipKey =
    nativeFallback?.mediaKey || cacheKey || (isVideo ? source.currentSrc || source.src : source.src) || "subject";
  const rawVideoPts = isVideo
    ? nativeFallback?.sourceFrameTimestampSec ?? source.currentTime ?? 0
    : 0;
  const timeSec = isVideo ? Math.max(0, nativeFallback?.timeSec ?? rawVideoPts) : 0;
  const fps = sanitizeMatteFps(nativeFallback?.fps);
  const frameIndex = isVideo ? timeSecToFrameIndex(timeSec, fps) : 0;
  const previewMode: PreviewSyncMode =
    nativeFallback?.previewMode ?? (nativeFallback?.isPlaying ? "playback" : "scrub");

  const matteState = nativeFallback?.matteState;
  const params = normalizeMatteParams(matteState?.params);
  const strokes = matteState?.strokes ?? [];
  const invertMask = matteState?.outputMode === "erase-subject";
  const isManualOnly = matteState?.outputMode === "manual";
  const requestedEngine: MatteEngineId = matteState?.engine ?? "auto";
  const prompts = matteState?.prompts;
  const promptHash = hashSelectionPrompts(prompts);
  const engineCacheId =
    prompts?.some((p) => p.type === "point" || p.type === "box")
      ? "onnx-sam"
      : requestedEngine === "auto"
      ? MATTING_MODEL_ID
      : requestedEngine;

  const { requestId } = matteRequestTracker.beginRequest(targetCanvas, effectiveClipKey, timeSec);

  if (isManualOnly) {
    const brushCanvas =
      strokes.length > 0 ? matteEditor.rasterizeBrushLayer(strokes, outW, outH, timeSec) : null;
    if (!brushCanvas) {
      matteRenderer.clear(targetCanvas);
      return false;
    }
    const drawable = await resolveUntaintedSource(source, outW, outH, nativeFallback);
    if (!drawable || !matteRequestTracker.isCurrent(targetCanvas, requestId)) return false;
    const solidMask = new Uint8Array(4);
    const ok = composeForegroundCutout(
      drawable,
      outW,
      outH,
      solidMask,
      2,
      2,
      maskBufferCanvas,
      targetCanvas,
      false,
      { params, brushCanvas, alreadyStabilized: true }
    );
    return ok;
  }

  // Exact frameIndex cache lookup (zero tolerance mismatch)
  const cached =
    matteCache.getByFrameIndex(
      effectiveClipKey,
      frameIndex,
      resolutionKey,
      engineCacheId,
      promptHash
    ) ??
    matteCache.get(matteCache.makeKey(effectiveClipKey, timeSec, resolutionKey, fps));

  if (cached) {
    const drawable = await resolveUntaintedSource(source, outW, outH, nativeFallback);
    if (!drawable || !matteRequestTracker.isCurrent(targetCanvas, requestId)) {
      telemetry.staleRejected++;
      return false;
    }
    const brushCanvas =
      strokes.length > 0 ? matteEditor.rasterizeBrushLayer(strokes, outW, outH, timeSec) : null;
    const tComp0 = performance.now();
    const ok = composeForegroundCutout(
      drawable,
      outW,
      outH,
      cached.maskData,
      cached.mw,
      cached.mh,
      maskBufferCanvas,
      targetCanvas,
      invertMask,
      {
        cacheKey: nativeFallback?.clipId || effectiveClipKey,
        timeSec,
        alreadyStabilized: true,
        params,
        brushCanvas,
      }
    );
    const compMs = performance.now() - tComp0;
    if (ok) {
      telemetry.framesRendered++;
      telemetry.cacheHits++;
      telemetry.lastVideoPtsSec = rawVideoPts;
      telemetry.lastMaskTimeSec = cached.sourceTimeSec ?? timeSec;
      telemetry.lastPtsDeltaMs = Math.abs(rawVideoPts - (cached.sourceTimeSec ?? timeSec)) * 1000;
      telemetry.lastCompositeMs = compMs;
      telemetry.maxCompositeMs = Math.max(telemetry.maxCompositeMs, compMs);
    }
    return ok;
  }

  // Playback rule: NEVER run live inference during playback; hide cutout atomically on miss.
  if (previewMode === "playback" && isVideo) {
    telemetry.cacheMisses++;
    matteRenderer.clear(targetCanvas);
    return false;
  }

  // Paused / scrub / hover / image: capture exact snapshot BEFORE async inference
  const drawable = await resolveUntaintedSource(source, outW, outH, nativeFallback);
  if (!drawable || !matteRequestTracker.isCurrent(targetCanvas, requestId)) {
    matteRenderer.clear(targetCanvas);
    return false;
  }

  const snapshot = captureSnapshot(drawable, outW, outH);
  if (!snapshot) {
    matteRenderer.clear(targetCanvas);
    return false;
  }

  if (!inferenceWorkCanvas) {
    inferenceWorkCanvas = document.createElement("canvas");
  }
  const infScale = Math.min(1, MAX_INFERENCE_EDGE / Math.max(outW, outH));
  const infW = Math.max(64, Math.round(outW * infScale));
  const infH = Math.max(64, Math.round(outH * infScale));
  if (inferenceWorkCanvas.width !== infW || inferenceWorkCanvas.height !== infH) {
    inferenceWorkCanvas.width = infW;
    inferenceWorkCanvas.height = infH;
  }
  const infCtx = inferenceWorkCanvas.getContext("2d", { willReadFrequently: true });
  if (!infCtx) return false;
  infCtx.drawImage(snapshot, 0, 0, infW, infH);
  const imgData = infCtx.getImageData(0, 0, infW, infH);

  telemetry.cacheMisses++;
  const tInf0 = performance.now();
  const result = await segmentationRegistry.segmentWithFallback(
    {
      clipId: nativeFallback?.clipId || effectiveClipKey,
      frameIndex,
      sourcePtsSec: timeSec,
      width: infW,
      height: infH,
      rgbaData: imgData.data,
      prompts,
    },
    requestedEngine
  );
  const infMs = performance.now() - tInf0;

  if (!result || !matteRequestTracker.isCurrent(targetCanvas, requestId)) {
    if (!result) {
      telemetry.lastError = "Segmentation returned no mask";
      matteRenderer.clear(targetCanvas);
    } else {
      telemetry.staleRejected++;
    }
    return false;
  }

  segmenterReady = true;
  lastSegmenterError = null;

  const entryKey = matteCache.makeFrameKey(
    effectiveClipKey,
    frameIndex,
    resolutionKey,
    engineCacheId,
    promptHash
  );
  matteCache.set(effectiveClipKey, entryKey, {
    maskData: result.mask,
    mw: result.width,
    mh: result.height,
    frameIndex,
    sourceTimeSec: timeSec,
    fps,
    modelId: result.engineId,
    pipelineVersion: MATTING_PIPELINE_VERSION,
    resolutionKey,
    promptHash,
  });

  const brushCanvas =
    strokes.length > 0 ? matteEditor.rasterizeBrushLayer(strokes, outW, outH, timeSec) : null;
  const tComp0 = performance.now();
  const ok = composeForegroundCutout(
    snapshot,
    outW,
    outH,
    result.mask,
    result.width,
    result.height,
    maskBufferCanvas,
    targetCanvas,
    invertMask,
    {
      cacheKey: nativeFallback?.clipId || effectiveClipKey,
      timeSec,
      alreadyStabilized: true,
      params,
      brushCanvas,
    }
  );
  const compMs = performance.now() - tComp0;

  if (ok) {
    telemetry.framesRendered++;
    telemetry.lastVideoPtsSec = rawVideoPts;
    telemetry.lastMaskTimeSec = timeSec;
    telemetry.lastPtsDeltaMs = Math.abs(rawVideoPts - timeSec) * 1000;
    telemetry.lastInferenceMs = infMs;
    telemetry.lastCompositeMs = compMs;
    telemetry.lastFrameLatencyMs = infMs + compMs;
    telemetry.maxInferenceMs = Math.max(telemetry.maxInferenceMs, infMs);
    telemetry.maxCompositeMs = Math.max(telemetry.maxCompositeMs, compMs);
    void persistSubjectMaskToLoupe(effectiveClipKey, maskBufferCanvas, timeSec, frameIndex);
  }
  return ok;
}
