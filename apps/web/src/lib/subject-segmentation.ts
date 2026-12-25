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
  MatteBrushStroke,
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
  inferenceEdgeForResolutionKey,
  matteResolutionKey,
  MatteEdgeRefiner,
  MatteEditor,
  MatteRenderer,
  MatteRequestTracker,
  MatteTemporalProcessor,
  computeStrokeSignature,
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

export type SegmentableSource = HTMLImageElement | HTMLVideoElement | HTMLCanvasElement | VideoFrame;

export const matteTemporalProcessor = new MatteTemporalProcessor();
export const matteEdgeRefiner = new MatteEdgeRefiner();
export const matteCache = new MatteCache(4096, DEFAULT_MATTE_CACHE_MAX_BYTES);
export const matteEditor = new MatteEditor();
export const matteRenderer = new MatteRenderer();
export const aiMatteAssistant = new AIMatteAssistant();
export const matteRequestTracker = new MatteRequestTracker();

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

let inferenceWorkCanvas: HTMLCanvasElement | null = null;
let brushScratchCanvas: HTMLCanvasElement | null = null;
const maskImageDataCache = new WeakMap<HTMLCanvasElement, ImageData>();
let lastSegmenterError: string | null = null;
let segmenterReady = false;

/**
 * Full-resolution refined matte for one clip: the MatteRenderer output at
 * outW x outH (guided upsampling, edge shift, feather, spill removal, brush).
 * RGB is the premultiplied, decontaminated foreground; alpha is the refined
 * matte with the clip's output-mode inversion already applied
 * (`alphaInverted` is true for "erase-subject"), so consumers multiply by
 * alpha and must not invert again.
 */
export interface RefinedMatteFrame {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  sourceTimeSec: number;
  alphaInverted: boolean;
}

/**
 * Per-clip matte buffers. Every matted clip owns its own canvases so
 * overlapping clips, scoped effects and behind-subject text never share or
 * overwrite each other's masks.
 *  - subjectMask: 2D alpha (white RGB) of the clip matte (scope "matte" strokes)
 *  - effectMask: uninverted AI subject alpha + scope "effect" strokes only
 *  - textMask: inverted AI subject alpha + scope "text" strokes only
 *  - cutout: module-owned render target, usable as `targetCanvas`
 *  - snapshot: per-clip frozen source frame used across async inference
 */
export interface ClipMatteBuffers {
  readonly clipId: string;
  readonly subjectMask: HTMLCanvasElement;
  readonly effectMask: HTMLCanvasElement;
  readonly textMask: HTMLCanvasElement;
  readonly cutout: HTMLCanvasElement;
  readonly snapshot: HTMLCanvasElement;
  hasSubjectMask: boolean;
  hasEffectMask: boolean;
  hasTextMask: boolean;
  refined: RefinedMatteFrame | null;
  textMaskVersion: number;
  textMaskDataUrl: { version: number; url: string } | null;
}

const clipMatteBuffers = new Map<string, ClipMatteBuffers>();
let lastRenderedClipId: string | null = null;

function createWorkCanvas(): HTMLCanvasElement {
  return document.createElement("canvas");
}

/** Returns (creating on first use) the buffers owned by `clipId`. */
export function getClipMatteBuffers(clipId: string): ClipMatteBuffers {
  let buffers = clipMatteBuffers.get(clipId);
  if (!buffers) {
    buffers = {
      clipId,
      subjectMask: createWorkCanvas(),
      effectMask: createWorkCanvas(),
      textMask: createWorkCanvas(),
      cutout: createWorkCanvas(),
      snapshot: createWorkCanvas(),
      hasSubjectMask: false,
      hasEffectMask: false,
      hasTextMask: false,
      refined: null,
      textMaskVersion: 0,
      textMaskDataUrl: null,
    };
    clipMatteBuffers.set(clipId, buffers);
  }
  return buffers;
}

/** Returns the buffers of `clipId` without creating them. */
export function peekClipMatteBuffers(clipId: string): ClipMatteBuffers | undefined {
  return clipMatteBuffers.get(clipId);
}

/** Releases canvases for one clip (or all clips) so they can be garbage collected. */
export function releaseClipMatteBuffers(clipId?: string): void {
  const release = (b: ClipMatteBuffers) => {
    for (const c of [b.subjectMask, b.effectMask, b.textMask, b.cutout, b.snapshot]) {
      c.width = 0;
      c.height = 0;
    }
  };
  if (clipId === undefined) {
    for (const b of clipMatteBuffers.values()) release(b);
    clipMatteBuffers.clear();
    lastRenderedClipId = null;
    return;
  }
  const b = clipMatteBuffers.get(clipId);
  if (!b) return;
  release(b);
  clipMatteBuffers.delete(clipId);
  if (lastRenderedClipId === clipId) lastRenderedClipId = null;
}

function markClipMatteStale(buffers: ClipMatteBuffers): void {
  buffers.hasSubjectMask = false;
  buffers.hasEffectMask = false;
  buffers.hasTextMask = false;
  buffers.refined = null;
}

/**
 * Resolves the buffers for an explicit clip, or for the most recently
 * rendered clip when `clipId` is omitted (single-clip callers).
 */
function resolveBuffers(clipId?: string): ClipMatteBuffers | undefined {
  const id = clipId ?? lastRenderedClipId;
  return id ? clipMatteBuffers.get(id) : undefined;
}

function nonEmpty(canvas: HTMLCanvasElement): HTMLCanvasElement | null {
  return canvas.width > 0 && canvas.height > 0 ? canvas : null;
}

/** 2D alpha of the clip matte (subject scope). Never substitutes another mask. */
export function getSubjectAlphaMaskCanvas(clipId?: string): HTMLCanvasElement | null {
  const b = resolveBuffers(clipId);
  return b?.hasSubjectMask ? nonEmpty(b.subjectMask) : null;
}

/**
 * Mask for effects with `applyTo` "subject"/"background" (subject = 255).
 * Returns null when the effect mask was not computed for this clip; it never
 * falls back to the subject matte, so matte brush edits cannot leak into effects.
 */
export function getEffectAlphaMaskCanvas(clipId?: string): HTMLCanvasElement | null {
  const b = resolveBuffers(clipId);
  return b?.hasEffectMask ? nonEmpty(b.effectMask) : null;
}

/** Inverted subject alpha for behind-subject text. Never falls back to another mask. */
export function getTextAlphaMaskCanvas(clipId?: string): HTMLCanvasElement | null {
  const b = resolveBuffers(clipId);
  return b?.hasTextMask ? nonEmpty(b.textMask) : null;
}

/** Full-resolution refined matte (+ decontaminated foreground) for export. */
export function getRefinedMatteFrame(clipId?: string): RefinedMatteFrame | null {
  const b = resolveBuffers(clipId);
  return b?.hasSubjectMask ? b.refined : null;
}

/**
 * PNG data URL of the text mask, encoded lazily and only once per mask
 * update (not on every rendered frame).
 */
export function getInvertedTextMaskDataUrl(clipId?: string): string | null {
  const b = resolveBuffers(clipId);
  if (!b?.hasTextMask || !nonEmpty(b.textMask)) return null;
  if (b.textMaskDataUrl?.version === b.textMaskVersion) return b.textMaskDataUrl.url;
  try {
    const url = b.textMask.toDataURL("image/png");
    b.textMaskDataUrl = { version: b.textMaskVersion, url };
    return url;
  } catch (err) {
    telemetry.lastError = `Text mask encode failed: ${err instanceof Error ? err.message : String(err)}`;
    return null;
  }
}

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

export function invalidateMatteTemporalState(clipId: string): void {
  matteTemporalProcessor.clear(clipId);
  matteTemporalProcessor.clear(`export:${clipId}`);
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
  /** Per-clip buffers that receive the effect / text masks. */
  buffers?: ClipMatteBuffers;
  effectBrushCanvas?: HTMLCanvasElement | null;
  textBrushCanvas?: HTMLCanvasElement | null;
  computeEffectMask?: boolean;
  computeTextMask?: boolean;
  /** Pixel size of the effect / text masks; defaults to the matte size. */
  scopedMaskSize?: { width: number; height: number };
}

/** Same transfer curve as MatteRenderer's GPU `evalAlpha`, so 2D and GPU masks agree. */
export function matteConfidenceToAlpha(conf: number, params: MatteParams): number {
  const center = 0.54 - (params.edgeShift ?? 0) * 0.16;
  const halfW = 0.065 + (params.edgeFeather ?? 0.25) * 0.24;
  const lo = Math.max(0, Math.min(0.98, center - halfW));
  const hi = Math.max(lo + 0.02, Math.min(1, center + halfW));
  const t = Math.max(0, Math.min(1, (conf - lo) / (hi - lo)));
  const smooth = t * t * (3 - 2 * t);
  const strength = params.matteStrength ?? 1;
  const opacity = params.maskOpacity ?? 1;
  const shaped = Math.pow(smooth, 1 / (0.65 + Math.max(0, Math.min(1, strength)) * 0.7));
  return shaped * Math.max(0, Math.min(1, opacity));
}

function sampleConfidence(
  confidence: Float32Array | Uint8Array,
  mw: number,
  mh: number,
  u: number,
  v: number
): number {
  const fx = Math.max(0, Math.min(mw - 1, u * mw - 0.5));
  const fy = Math.max(0, Math.min(mh - 1, v * mh - 0.5));
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const x1 = Math.min(mw - 1, x0 + 1);
  const y1 = Math.min(mh - 1, y0 + 1);
  const tx = fx - x0;
  const ty = fy - y0;
  const scale = confidence instanceof Uint8Array ? 1 / 255 : 1;
  const a = confidence[y0 * mw + x0] * scale;
  const b = confidence[y0 * mw + x1] * scale;
  const c = confidence[y1 * mw + x0] * scale;
  const d = confidence[y1 * mw + x1] * scale;
  return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
}

/**
 * Writes a 2D alpha mask (RGB white, A = matte) of size tw x th from a
 * mw x mh confidence map, bilinearly upsampling when tw/th exceed the matte
 * size, then applies the brush layer at that same resolution. `invertMask`
 * inverts before the brush (matte output mode, same order as the GPU shader);
 * `invertAfterBrush` inverts the final result (text occlusion mask, where an
 * "add" stroke grows the subject and therefore hides more text).
 */
function write2DAlphaMaskCanvas(
  maskCanvas: HTMLCanvasElement,
  confidence: Float32Array | Uint8Array,
  mw: number,
  mh: number,
  params: MatteParams,
  invertMask: boolean,
  brushCanvas?: HTMLCanvasElement | null,
  tw = mw,
  th = mh,
  invertAfterBrush = false
): void {
  if (maskCanvas.width !== tw || maskCanvas.height !== th) {
    maskCanvas.width = tw;
    maskCanvas.height = th;
  }
  const mCtx = maskCanvas.getContext("2d");
  if (!mCtx) return;
  let imgData = maskImageDataCache.get(maskCanvas);
  if (!imgData || imgData.width !== tw || imgData.height !== th) {
    imgData = mCtx.createImageData(tw, th);
    maskImageDataCache.set(maskCanvas, imgData);
  }
  const dst = imgData.data;
  const sameSize = tw === mw && th === mh;
  const scale = confidence instanceof Uint8Array ? 1 / 255 : 1;
  for (let y = 0; y < th; y++) {
    const v = (y + 0.5) / th;
    for (let x = 0; x < tw; x++) {
      const i = y * tw + x;
      const raw = sameSize
        ? confidence[i] * scale
        : sampleConfidence(confidence, mw, mh, (x + 0.5) / tw, v);
      const a = Math.round(matteConfidenceToAlpha(raw, params) * 255);
      const p = i * 4;
      dst[p] = 255;
      dst[p + 1] = 255;
      dst[p + 2] = 255;
      dst[p + 3] = invertMask ? 255 - a : a;
    }
  }
  if (brushCanvas && brushCanvas.width > 0 && brushCanvas.height > 0) {
    const bData = readBrushPixels(brushCanvas, tw, th);
    if (bData) {
      const total = tw * th;
      for (let i = 0; i < total; i++) {
        const p = i * 4;
        const b = bData[p] / 255;
        if (b > 0.505) {
          const t = Math.min(1, (b - 0.5) * 2);
          dst[p + 3] = Math.round(dst[p + 3] + (255 - dst[p + 3]) * t);
        } else if (b < 0.495) {
          const t = Math.min(1, (0.5 - b) * 2);
          dst[p + 3] = Math.round(dst[p + 3] * (1 - t));
        }
      }
    }
  }
  if (invertAfterBrush) {
    const total = tw * th;
    for (let i = 0; i < total; i++) {
      const p = i * 4 + 3;
      dst[p] = 255 - dst[p];
    }
  }
  mCtx.putImageData(imgData, 0, 0);
}

/** Reads the brush layer at tw x th (no resample when sizes already match). */
function readBrushPixels(
  brushCanvas: HTMLCanvasElement,
  tw: number,
  th: number
): Uint8ClampedArray | null {
  if (brushCanvas.width <= 0 || brushCanvas.height <= 0 || tw <= 0 || th <= 0) {
    return null;
  }
  if (brushCanvas.width === tw && brushCanvas.height === th) {
    const ctx = brushCanvas.getContext("2d");
    return ctx ? ctx.getImageData(0, 0, tw, th).data : null;
  }
  if (!brushScratchCanvas) brushScratchCanvas = createWorkCanvas();
  if (brushScratchCanvas.width !== tw || brushScratchCanvas.height !== th) {
    brushScratchCanvas.width = tw;
    brushScratchCanvas.height = th;
  }
  const sbCtx = brushScratchCanvas.getContext("2d", { willReadFrequently: true });
  if (!sbCtx) return null;
  sbCtx.clearRect(0, 0, tw, th);
  sbCtx.drawImage(brushCanvas, 0, 0, tw, th);
  return sbCtx.getImageData(0, 0, tw, th).data;
}

/**
 * Writes the effect and text masks of one clip from the (already refined) AI
 * confidence. Each uses only its own brush scope; neither reads the matte
 * brush, the clip output mode, or the other mask.
 */
export function writeScopedMasks(
  buffers: ClipMatteBuffers,
  confidence: Float32Array | Uint8Array,
  mw: number,
  mh: number,
  params: MatteParams,
  opts: {
    computeEffectMask: boolean;
    computeTextMask: boolean;
    effectBrushCanvas?: HTMLCanvasElement | null;
    textBrushCanvas?: HTMLCanvasElement | null;
    size?: { width: number; height: number };
  }
): void {
  const tw = Math.max(1, Math.round(opts.size?.width ?? mw));
  const th = Math.max(1, Math.round(opts.size?.height ?? mh));
  if (opts.computeEffectMask) {
    // Effect mask is uninverted (subject = 255); callers pick destination-in/out.
    write2DAlphaMaskCanvas(
      buffers.effectMask,
      confidence,
      mw,
      mh,
      params,
      false,
      opts.effectBrushCanvas,
      tw,
      th
    );
  }
  buffers.hasEffectMask = opts.computeEffectMask;
  if (opts.computeTextMask) {
    // Text occlusion mask: background = 255, subject = 0 (text shows only behind the subject).
    write2DAlphaMaskCanvas(
      buffers.textMask,
      confidence,
      mw,
      mh,
      params,
      false,
      opts.textBrushCanvas,
      tw,
      th,
      true
    );
    buffers.textMaskVersion++;
  }
  buffers.hasTextMask = opts.computeTextMask;
}

/** Converts provider output (Uint8 0..255 or Float32 0..1) into Float32 confidence. */
export function toFloatConfidence(maskData: Float32Array | Uint8Array, len: number): Float32Array {
  const n = Math.min(maskData.length, len);
  const out = new Float32Array(n);
  if (maskData instanceof Uint8Array) {
    for (let i = 0; i < n; i++) out[i] = maskData[i] / 255;
  } else {
    out.set(maskData.subarray(0, n));
  }
  return out;
}

/**
 * Spatial denoise + temporal stabilization of a raw matte, for every provider
 * output type. Skipped only when the caller has already stabilized this exact
 * buffer (`alreadyStabilized`). Temporal smoothing runs whenever
 * `params.temporalSmoothing > 0` and keys its history by `options.cacheKey`.
 */
export function refineMaskConfidence(
  maskData: Float32Array | Uint8Array,
  mw: number,
  mh: number,
  params: MatteParams,
  options?: Pick<ComposeMaskOptions, "alreadyStabilized" | "cacheKey" | "timeSec">
): Float32Array | Uint8Array {
  if (options?.alreadyStabilized) return maskData;
  const floatMask = toFloatConfidence(maskData, mw * mh);
  const cleaned = matteEdgeRefiner.spatialDenoise(floatMask, mw, mh, false, params.hairDetail);
  if (!(params.temporalSmoothing > 0)) {
    return new Float32Array(cleaned);
  }
  return matteTemporalProcessor.stabilize(
    cleaned,
    mw,
    mh,
    options?.cacheKey ?? "__default__",
    options?.timeSec ?? 0,
    params.temporalSmoothing
  );
}

/**
 * Pure compositing helper: refines, stabilizes (if needed), and composites the
 * foreground matte onto `targetCanvas` via GPU WebGL2 (or 2D fallback).
 * `maskCanvas` receives the 2D subject alpha; when `options.buffers` is given,
 * the requested effect / text masks are written into that clip's buffers.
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
  const confidence = refineMaskConfidence(maskData, mw, mh, params, options);

  // Keep `maskCanvas` (2D backing canvas) populated with exact RGBA alpha (255,255,255,a)
  // so 2D consumers (`destination-in` / `destination-out`) always have a valid mask
  // even when `matteRenderer` uses WebGL2 on `targetCanvas`.
  write2DAlphaMaskCanvas(
    maskCanvas,
    confidence,
    mw,
    mh,
    params,
    invertMask,
    options?.brushCanvas
  );
  if (options?.buffers) {
    writeScopedMasks(options.buffers, confidence, mw, mh, params, {
      computeEffectMask: Boolean(options.computeEffectMask),
      computeTextMask: Boolean(options.computeTextMask),
      effectBrushCanvas: options.effectBrushCanvas,
      textBrushCanvas: options.textBrushCanvas,
      size: options.scopedMaskSize,
    });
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
  if (source instanceof HTMLImageElement) {
    return {
      w: source.naturalWidth,
      h: source.naturalHeight,
      ready: source.complete && source.naturalWidth > 0 && source.naturalHeight > 0,
    };
  }
  if (typeof VideoFrame !== "undefined" && source instanceof VideoFrame) {
    const w = source.displayWidth || source.codedWidth;
    const h = source.displayHeight || source.codedHeight;
    return { w, h, ready: w > 0 && h > 0 };
  }
  const canvas = source as HTMLCanvasElement;
  return {
    w: canvas.width,
    h: canvas.height,
    ready: canvas.width > 0 && canvas.height > 0,
  };
}

export interface NativeFrameFallback {
  filePath: string;
  timeSec: number;
  sourceFrameTimestampSec?: number;
  fps?: number;
  mediaKey?: string;
  clipId?: string;
  clipName?: string;
  isPlaying?: boolean;
  previewMode?: PreviewSyncMode;
  quality?: "preview" | "export";
  matteState?: ClipMatteState;
  effectStrokes?: MatteBrushStroke[];
  textStrokes?: MatteBrushStroke[];
  computeEffectMask?: boolean;
  computeTextMask?: boolean;
}

const shadowBlobUrls = new Map<string, string>();
const shadowBlobInFlight = new Map<string, Promise<string | null>>();
/** One shadow decoder per clip so overlapping matted clips never seek each other. */
const shadowVideoByClip = new Map<string, HTMLVideoElement>();

function getShadowVideo(clipKey: string): HTMLVideoElement {
  let el = shadowVideoByClip.get(clipKey);
  if (!el) {
    el = document.createElement("video");
    el.muted = true;
    el.playsInline = true;
    el.preload = "auto";
    shadowVideoByClip.set(clipKey, el);
  }
  return el;
}

function releaseShadowVideo(clipKey?: string): void {
  const drop = (el: HTMLVideoElement) => {
    el.pause();
    el.removeAttribute("src");
    el.load();
  };
  if (clipKey === undefined) {
    for (const el of shadowVideoByClip.values()) drop(el);
    shadowVideoByClip.clear();
    return;
  }
  const el = shadowVideoByClip.get(clipKey);
  if (el) {
    drop(el);
    shadowVideoByClip.delete(clipKey);
  }
}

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
  if (cacheKey) matteTemporalProcessor.clear(`export:${cacheKey}`);
  clearPersistedSubjectMaskKeys(cacheKey);
  clipMatteAnalyzer.cancel(cacheKey);
  if (cacheKey) {
    analysisProgressByClip.delete(cacheKey);
  } else {
    analysisProgressByClip.clear();
    releaseShadowVideo();
    releaseClipMatteBuffers();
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
  if (!(source instanceof HTMLVideoElement) && !(source instanceof HTMLImageElement)) {
    return source;
  }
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

  const cachedBlobUrl = shadowBlobUrls.get(srcUrl) ?? (await ensureShadowBlobUrl(srcUrl));
  if (cachedBlobUrl) {
    const shadowVideoEl = getShadowVideo(nativeFallback?.clipId || srcUrl);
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
  canvas: HTMLCanvasElement,
  drawable: CanvasImageSource,
  outW: number,
  outH: number
): HTMLCanvasElement | null {
  if (canvas.width !== outW || canvas.height !== outH) {
    canvas.width = outW;
    canvas.height = outH;
  }
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.clearRect(0, 0, outW, outH);
  ctx.drawImage(drawable, 0, 0, outW, outH);
  return canvas;
}

/** Clears the visible cutout; scoped effect / text masks keep their last valid frame. */
function clearSubjectOutput(targetCanvas: HTMLCanvasElement, buffers: ClipMatteBuffers): void {
  matteRenderer.clear(targetCanvas);
  buffers.hasSubjectMask = false;
  buffers.refined = null;
}

function strokesActiveAt(strokes: MatteBrushStroke[], timeSec: number): MatteBrushStroke[] {
  return strokes.filter(
    (s) => !s.timeRange || (timeSec >= s.timeRange[0] && timeSec <= s.timeRange[1])
  );
}

interface ResolvedAiMatte {
  mask: Uint8Array;
  mw: number;
  mh: number;
  sourceTimeSec: number;
  fromCache: boolean;
}

/**
 * Renders the matte of one clip at `timeSec`.
 *  - `targetCanvas` receives the full-resolution refined cutout (see RefinedMatteFrame).
 *  - The clip's buffers (`getClipMatteBuffers(clipId)`) receive the 2D subject mask and,
 *    when requested, the effect / text masks. Each mask uses only its own brush scope.
 * Quality "export" renders at full source resolution, writes effect / text masks at
 * that resolution (no brush downsampling), uses EXPORT_INFERENCE_EDGE for new
 * inference, and never reads a preview matte (see MatteCache.findForRender).
 */
export async function renderForegroundPersonMask(
  source: SegmentableSource,
  targetCanvas: HTMLCanvasElement,
  cacheKey?: string,
  nativeFallback?: NativeFrameFallback
): Promise<boolean> {
  if (typeof window === "undefined") return false;
  const isVideo = source instanceof HTMLVideoElement;
  const isVideoSource = isVideo || (typeof VideoFrame !== "undefined" && source instanceof VideoFrame);
  const sourceSrc = isVideo
    ? source.currentSrc || source.src
    : source instanceof HTMLImageElement
      ? source.src
      : "";
  const effectiveClipKey =
    nativeFallback?.mediaKey ||
    cacheKey ||
    sourceSrc ||
    "subject";
  const bufferId = nativeFallback?.clipId || cacheKey || effectiveClipKey;
  const buffers = getClipMatteBuffers(bufferId);

  const dims = getSourceDimensions(source);
  if (!dims.ready || (isVideo && source.seeking && !nativeFallback?.isPlaying)) {
    clearSubjectOutput(targetCanvas, buffers);
    return false;
  }

  const quality = nativeFallback?.quality ?? "preview";
  const maxDim = quality === "export" ? Math.max(dims.w, dims.h) : 720;
  const scale = Math.min(1, maxDim / Math.max(dims.w, dims.h));
  const outW = Math.max(1, Math.round(dims.w * scale));
  const outH = Math.max(1, Math.round(dims.h * scale));
  const resolutionKey = matteResolutionKey(quality, outW, outH);

  const rawVideoPts = isVideo
    ? nativeFallback?.sourceFrameTimestampSec ?? source.currentTime ?? 0
    : isVideoSource
      ? nativeFallback?.sourceFrameTimestampSec ??
        (typeof (source as VideoFrame).timestamp === "number" ? (source as VideoFrame).timestamp / 1_000_000 : 0)
      : 0;
  const timeSec = isVideoSource ? Math.max(0, nativeFallback?.timeSec ?? rawVideoPts) : 0;
  const fps = sanitizeMatteFps(nativeFallback?.fps);
  const frameIndex = isVideoSource ? timeSecToFrameIndex(timeSec, fps) : 0;
  const previewMode: PreviewSyncMode =
    nativeFallback?.previewMode ?? (nativeFallback?.isPlaying ? "playback" : "scrub");

  const matteState = nativeFallback?.matteState;
  const params = normalizeMatteParams(matteState?.params);
  const strokes = matteState?.strokes ?? [];
  const effectStrokes = nativeFallback?.effectStrokes ?? [];
  const textStrokes = nativeFallback?.textStrokes ?? [];
  const computeEffectMask = Boolean(nativeFallback?.computeEffectMask);
  const computeTextMask = Boolean(nativeFallback?.computeTextMask);
  const invertMask = matteState?.outputMode === "erase-subject";
  const isManualOnly = matteState?.outputMode === "manual";
  const requestedEngine: MatteEngineId = matteState?.engine ?? "auto";
  const prompts = matteState?.prompts;
  const promptHash = hashSelectionPrompts(prompts);
  const hasPointOrBox = Boolean(prompts?.some((p) => p.type === "point" || p.type === "box"));
  const candidateEngines = segmentationRegistry.resolveEngineOrder(requestedEngine, hasPointOrBox);
  const needAi = !isManualOnly || computeEffectMask || computeTextMask;

  const { requestId } = matteRequestTracker.beginRequest(targetCanvas, effectiveClipKey, timeSec);

  // 1. Resolve the AI matte: a cached one of this exact frame, from any engine
  //    the request may resolve to.
  let ai: ResolvedAiMatte | null = null;
  if (needAi) {
    const cached = matteCache.findForRender({
      clipKey: effectiveClipKey,
      quality,
      resolutionKey,
      frameIndex,
      timeSec,
      engineIds: candidateEngines,
      promptHash,
    });
    if (cached) {
      ai = {
        mask: cached.maskData,
        mw: cached.mw,
        mh: cached.mh,
        sourceTimeSec: cached.sourceTimeSec ?? timeSec,
        fromCache: true,
      };
    }
  }

  // Playback rule: NEVER run live inference during playback; hide cutout atomically on miss.
  const canInfer = !(previewMode === "playback" && isVideo);
  if (needAi && !ai && !canInfer && !isManualOnly) {
    telemetry.cacheMisses++;
    clearSubjectOutput(targetCanvas, buffers);
    return false;
  }

  const drawable = await resolveUntaintedSource(source, outW, outH, nativeFallback);
  if (!drawable || !matteRequestTracker.isCurrent(targetCanvas, requestId)) {
    if (drawable) telemetry.staleRejected++;
    return false;
  }
  // Freeze the exact frame in this clip's own snapshot so async inference and
  // compositing read the same pixels, and other clips cannot overwrite it.
  const frame = captureSnapshot(buffers.snapshot, drawable, outW, outH);
  if (!frame) {
    telemetry.lastError = "Could not capture source frame for matting";
    clearSubjectOutput(targetCanvas, buffers);
    return false;
  }

  // 2. Run inference on a cache miss (paused / scrub / hover / image / export).
  let infMs = 0;
  if (needAi && !ai && canInfer) {
    const maxEdge = inferenceEdgeForResolutionKey(resolutionKey);
    if (!inferenceWorkCanvas) inferenceWorkCanvas = createWorkCanvas();
    const infScale = Math.min(1, maxEdge / Math.max(outW, outH));
    const infW = Math.max(64, Math.round(outW * infScale));
    const infH = Math.max(64, Math.round(outH * infScale));
    if (inferenceWorkCanvas.width !== infW || inferenceWorkCanvas.height !== infH) {
      inferenceWorkCanvas.width = infW;
      inferenceWorkCanvas.height = infH;
    }
    const infCtx = inferenceWorkCanvas.getContext("2d", { willReadFrequently: true });
    if (!infCtx) {
      telemetry.lastError = "2D context unavailable for matte inference";
      return false;
    }
    infCtx.drawImage(frame, 0, 0, infW, infH);
    const imgData = infCtx.getImageData(0, 0, infW, infH);

    telemetry.cacheMisses++;
    const tInf0 = performance.now();
    const result = await segmentationRegistry.segmentWithFallback(
      {
        clipId: nativeFallback?.clipId || effectiveClipKey,
        mediaKey: effectiveClipKey,
        frameIndex,
        sourcePtsSec: timeSec,
        width: infW,
        height: infH,
        rgbaData: imgData.data,
        prompts,
      },
      requestedEngine
    );
    infMs = performance.now() - tInf0;

    if (!matteRequestTracker.isCurrent(targetCanvas, requestId)) {
      telemetry.staleRejected++;
      return false;
    }
    if (!result) {
      telemetry.lastError =
        segmentationRegistry.getLastError() ?? "Segmentation returned no mask";
      lastSegmenterError = telemetry.lastError;
      if (!isManualOnly) {
        matteRenderer.clear(targetCanvas);
        markClipMatteStale(buffers);
        return false;
      }
    } else {
      segmenterReady = true;
      lastSegmenterError = null;
      // Key by the engine that actually produced the mask, not the requested alias.
      const entryKey = matteCache.makeFrameKey(
        effectiveClipKey,
        frameIndex,
        resolutionKey,
        result.engineId,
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
      ai = { mask: result.mask, mw: result.width, mh: result.height, sourceTimeSec: timeSec, fromCache: false };
    }
  }

  // 3. Composite. Brushes are rasterized per clip and per scope at full output size.
  const activeMatteStrokes = strokesActiveAt(strokes, timeSec);
  const brushCanvas =
    activeMatteStrokes.length > 0
      ? matteEditor.rasterizeBrushLayer(strokes, outW, outH, timeSec, "matte", bufferId)
      : null;
  const effectBrushCanvas =
    computeEffectMask && effectStrokes.length > 0
      ? matteEditor.rasterizeBrushLayer(effectStrokes, outW, outH, timeSec, "effect", bufferId)
      : null;
  const textBrushCanvas =
    computeTextMask && textStrokes.length > 0
      ? matteEditor.rasterizeBrushLayer(textStrokes, outW, outH, timeSec, "text", bufferId)
      : null;
  const scopedMaskScale = quality === "export" ? Math.min(1, 1920 / Math.max(outW, outH)) : 1;
  const scopedMaskSize =
    quality === "export"
      ? {
          width: Math.max(1, Math.round(outW * scopedMaskScale)),
          height: Math.max(1, Math.round(outH * scopedMaskScale)),
        }
      : undefined;
  const historyKey = nativeFallback?.clipId || effectiveClipKey;
  // Export keeps its own temporal history, so it never blends with preview masks.
  const stabilizeKey = quality === "export" ? `export:${historyKey}` : historyKey;

  const tComp0 = performance.now();
  let ok: boolean;
  if (isManualOnly) {
    // Manual matte: brush strokes alone define the subject.
    if (!brushCanvas) {
      clearSubjectOutput(targetCanvas, buffers);
      ok = false;
    } else {
      ok = composeForegroundCutout(
        frame,
        outW,
        outH,
        new Uint8Array(4),
        2,
        2,
        buffers.subjectMask,
        targetCanvas,
        false,
        { params, brushCanvas, alreadyStabilized: true }
      );
    }
    if (ai) {
      const confidence = refineMaskConfidence(ai.mask, ai.mw, ai.mh, params, {
        cacheKey: stabilizeKey,
        timeSec,
      });
      writeScopedMasks(buffers, confidence, ai.mw, ai.mh, params, {
        computeEffectMask,
        computeTextMask,
        effectBrushCanvas,
        textBrushCanvas,
        size: scopedMaskSize,
      });
    } else {
      buffers.hasEffectMask = false;
      buffers.hasTextMask = false;
    }
  } else if (ai) {
    ok = composeForegroundCutout(
      frame,
      outW,
      outH,
      ai.mask,
      ai.mw,
      ai.mh,
      buffers.subjectMask,
      targetCanvas,
      invertMask,
      {
        cacheKey: stabilizeKey,
        timeSec,
        params,
        brushCanvas,
        buffers,
        effectBrushCanvas,
        textBrushCanvas,
        computeEffectMask,
        computeTextMask,
        scopedMaskSize,
      }
    );
  } else {
    ok = false;
  }
  const compMs = performance.now() - tComp0;

  buffers.hasSubjectMask = ok;
  buffers.refined = ok
    ? { canvas: targetCanvas, width: outW, height: outH, sourceTimeSec: timeSec, alphaInverted: invertMask }
    : null;
  if (!ok) return false;

  lastRenderedClipId = bufferId;
  telemetry.framesRendered++;
  telemetry.lastVideoPtsSec = rawVideoPts;
  const maskTime = ai?.sourceTimeSec ?? timeSec;
  telemetry.lastMaskTimeSec = maskTime;
  telemetry.lastPtsDeltaMs = Math.abs(rawVideoPts - maskTime) * 1000;
  telemetry.lastCompositeMs = compMs;
  telemetry.maxCompositeMs = Math.max(telemetry.maxCompositeMs, compMs);
  if (ai?.fromCache) {
    telemetry.cacheHits++;
  } else if (ai) {
    telemetry.lastInferenceMs = infMs;
    telemetry.lastFrameLatencyMs = infMs + compMs;
    telemetry.maxInferenceMs = Math.max(telemetry.maxInferenceMs, infMs);
  }

  if (quality !== "export") {
    const editSig =
      activeMatteStrokes.length > 0 ? computeStrokeSignature(activeMatteStrokes) : undefined;
    const diskFolderKey = nativeFallback?.clipName
      ? `${nativeFallback.clipName}-${nativeFallback.clipId || "clip"}`
      : nativeFallback?.clipId || effectiveClipKey;
    persistSubjectMaskToLoupe(diskFolderKey, buffers.subjectMask, timeSec, frameIndex, editSig).catch(
      (err: unknown) => {
        telemetry.lastError = `Matte cache write failed: ${err instanceof Error ? err.message : String(err)}`;
        console.warn("[matting]", telemetry.lastError);
      }
    );
  }
  return true;
}
