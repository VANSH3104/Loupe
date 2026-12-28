import type { TimelineClip } from "@/types/editor";
import type { CaptionCue, CaptionStyleId } from "@/lib/captions-engine";
import type { CreativeElement } from "@/lib/elements";
import { resolveClipSourceTime } from "@/lib/matting";
import { resolveStageComposition } from "@/lib/stage-presets";
import { getFastPlayableUrl } from "@/lib/subject-segmentation";
import { renderExportMasks } from "@/lib/export-masks";
import { ensureSceneFonts } from "@/lib/scene/scene-draw";
import { MediabunnyClipDecoder } from "@/lib/mediabunny-video-decoder";
import {
  buildFramePlan,
  UnifiedWebGLCompositor,
  type UnifiedFramePlan,
} from "@/lib/unified-webgl-compositor";
import {
  elementMediaKey,
  planExportElementLayers,
  selectActiveElementLayers,
  type ExportElementLayer,
} from "@/lib/export-element-layers";

/** One audio span sent to the Rust mixer (`StreamAudioClip` in crates/media/src/stream_export.rs). */
export interface StreamAudioClipPayload {
  file_path: string;
  /** Timeline start (seconds). */
  start: number;
  /** Timeline duration (seconds); the source span is `duration * speed` long. */
  duration: number;
  source_in: number;
  volume: number;
  speed: number;
  fade_in?: number | null;
  fade_out?: number | null;
  /** Play the source span backwards. */
  reverse?: boolean;
  /** Offset of this segment inside its parent clip (speed-ramp segmentation), for fades. */
  envelope_offset?: number;
  /** Parent clip timeline duration, for fades. */
  envelope_duration?: number | null;
}

export interface OfflineStreamExportOptions {
  clips: TimelineClip[];
  audioClips?: StreamAudioClipPayload[];
  trackOrderIds?: string[];
  captionCues?: CaptionCue[];
  captionStyleId?: CaptionStyleId;
  elements?: readonly CreativeElement[];
  outputPath: string;
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  videoBitrateKbps: number;
  audioBitrateKbps?: number;
  codec?: string;
  tenBit?: boolean;
  hardwareAccel?: boolean;
  onProgress: (percent: number, frameIndex: number, totalFrames: number) => void;
  onFrame?: (canvas: HTMLCanvasElement, t: number) => void;
  isCancelled?: () => boolean;
  /** FFmpeg has every frame and is finishing the file. */
  onFinalizing?: () => void;
}

// ---------------------------------------------------------------------------------------------
// Pure helpers (unit tested)
// ---------------------------------------------------------------------------------------------

/** Exact CFR frame count for a timeline: round(duration * fps), at least one frame. */
export function computeExportFrameCount(durationSec: number, fps: number): number {
  if (!Number.isFinite(durationSec) || !Number.isFinite(fps) || fps <= 0) {
    throw new Error(`Invalid export timing: duration=${durationSec}s fps=${fps}`);
  }
  return Math.max(1, Math.round(Math.max(0, durationSec) * fps));
}

export type ReadbackRowOrder = "top-down" | "bottom-up";

function rowMatches(
  bytes: Uint8Array,
  rowIndex: number,
  rowBytes: number,
  ref: Uint8ClampedArray | Uint8Array,
  tolerance: number
): boolean {
  const base = rowIndex * rowBytes;
  for (let i = 0; i < rowBytes; i++) {
    if (Math.abs(bytes[base + i] - ref[i]) > tolerance) return false;
  }
  return true;
}

/**
 * Decides the row order of a GPU readback by comparing its first and last rows with the
 * canvas's own top and bottom rows (from getImageData). Returns null when the frame cannot
 * tell the orders apart (top and bottom rows identical, or neither order matches).
 */
export function classifyReadbackRowOrder(
  bytes: Uint8Array,
  width: number,
  height: number,
  refTopRow: Uint8ClampedArray | Uint8Array,
  refBottomRow: Uint8ClampedArray | Uint8Array,
  tolerance = 3
): ReadbackRowOrder | null {
  const rowBytes = width * 4;
  if (height < 2 || bytes.length < rowBytes * height) return null;
  if (refTopRow.length < rowBytes || refBottomRow.length < rowBytes) return null;
  let distinct = false;
  for (let i = 0; i < rowBytes; i++) {
    if (Math.abs(refTopRow[i] - refBottomRow[i]) > tolerance) {
      distinct = true;
      break;
    }
  }
  if (!distinct) return null;
  const last = height - 1;
  if (rowMatches(bytes, 0, rowBytes, refTopRow, tolerance) && rowMatches(bytes, last, rowBytes, refBottomRow, tolerance)) {
    return "top-down";
  }
  if (rowMatches(bytes, 0, rowBytes, refBottomRow, tolerance) && rowMatches(bytes, last, rowBytes, refTopRow, tolerance)) {
    return "bottom-up";
  }
  return null;
}

/** Reverses row order in place (bottom-up <-> top-down). */
export function flipRowsInPlace(bytes: Uint8Array, width: number, height: number, scratch?: Uint8Array): void {
  const rowBytes = width * 4;
  const tmp = scratch && scratch.length >= rowBytes ? scratch : new Uint8Array(rowBytes);
  for (let top = 0, bottom = height - 1; top < bottom; top++, bottom--) {
    const a = top * rowBytes;
    const b = bottom * rowBytes;
    tmp.set(bytes.subarray(a, a + rowBytes));
    bytes.copyWithin(a, b, b + rowBytes);
    bytes.set(tmp.subarray(0, rowBytes), b);
  }
}

/**
 * Fixed set of pre-allocated frame buffers reused round-robin. With at most one frame being
 * filled and one in flight to the encoder, three buffers never alias a live frame.
 */
export class FrameBufferRing {
  private readonly buffers: Uint8Array[];
  private next = 0;

  constructor(byteLength: number, count = 3) {
    if (!Number.isInteger(byteLength) || byteLength <= 0) {
      throw new Error(`FrameBufferRing needs a positive byte length (got ${byteLength})`);
    }
    this.buffers = Array.from({ length: Math.max(2, count) }, () => new Uint8Array(byteLength));
  }

  acquire(): Uint8Array {
    const buf = this.buffers[this.next];
    this.next = (this.next + 1) % this.buffers.length;
    return buf;
  }

  get size(): number {
    return this.buffers.length;
  }
}

export interface ExportAudioTrackState {
  id: string;
  muted?: boolean;
  solo?: boolean;
  hidden?: boolean;
  volume?: number;
}

type TimeWindow = { start: number; end: number };

function clipEnd(c: TimelineClip): number {
  return c.start + Math.max(0, c.duration);
}

/**
 * Windows during which a clip on a hidden track is still heard because a visible stage slot on
 * an active stage clip shows it (stage layouts place track media inside slots).
 */
function stageSlotAudioWindows(
  clip: TimelineClip,
  clips: readonly TimelineClip[],
  isTrackHidden: (trackId: string) => boolean
): TimeWindow[] {
  const windows: TimeWindow[] = [];
  for (const stage of clips) {
    if (stage.disabled || stage.type !== "stage" || !stage.stageSlots?.length) continue;
    if (isTrackHidden(stage.trackId)) continue;
    const showsClip = stage.stageSlots.some((slot) => slot.visible !== false && slot.trackId === clip.trackId);
    if (!showsClip) continue;
    const start = Math.max(stage.start, clip.start);
    const end = Math.min(clipEnd(stage), clipEnd(clip));
    if (end - start > 1e-3) windows.push({ start, end });
  }
  windows.sort((a, b) => a.start - b.start);
  const merged: TimeWindow[] = [];
  for (const w of windows) {
    const last = merged[merged.length - 1];
    if (last && w.start <= last.end) last.end = Math.max(last.end, w.end);
    else merged.push({ ...w });
  }
  return merged;
}

/**
 * Builds the Rust audio mix payload for a timeline.
 *
 * - Source times come from the shared `resolveClipSourceTime` (sourceIn, speed, ramps, reverse).
 * - Muted/disabled clips, muted tracks and hidden tracks are silent (matches preview playback);
 *   when any track is soloed only soloed tracks are heard. Clips on hidden tracks that a visible
 *   stage slot displays are heard while the stage clip is on screen.
 * - A video clip whose linked audio clip is on the timeline is represented by that audio clip.
 * - Speed ramps are cut into `segmentSec` pieces, each with the average tempo of its span.
 */
export function buildStreamAudioClips(
  clips: readonly TimelineClip[],
  tracks: readonly ExportAudioTrackState[],
  resolvePath: (filePath?: string | null) => string | null,
  segmentSec = 0.25
): StreamAudioClipPayload[] {
  const trackById = new Map(tracks.map((t) => [t.id, t]));
  const anySolo = tracks.some((t) => t.solo);
  const isTrackHidden = (trackId: string) => Boolean(trackById.get(trackId)?.hidden);
  const liveAudioIds = new Set(
    clips.filter((c) => c.type === "audio" && !c.disabled && Boolean(resolvePath(c.filePath))).map((c) => c.id)
  );
  const out: StreamAudioClipPayload[] = [];

  for (const clip of clips) {
    if (clip.disabled || clip.muted) continue;
    if (clip.type !== "audio" && clip.type !== "video") continue;
    if (!(clip.duration > 0)) continue;
    if (clip.type === "video" && clip.linkedClipId && liveAudioIds.has(clip.linkedClipId)) continue;
    const track = trackById.get(clip.trackId);
    if (track?.muted) continue;
    if (anySolo && !track?.solo) continue;
    const filePath = resolvePath(clip.filePath);
    if (!filePath) continue;
    const volume = (clip.volume ?? 1) * (track?.volume ?? 1);
    if (!Number.isFinite(volume) || volume <= 0.0001) continue;

    const windows: TimeWindow[] = track?.hidden
      ? stageSlotAudioWindows(clip, clips, isTrackHidden)
      : [{ start: clip.start, end: clipEnd(clip) }];
    const hasRamps = Boolean(clip.speedRamps && clip.speedRamps.length > 0);
    const legacy = clip as { fadeIn?: number; fadeOut?: number };
    const fadeIn = clip.audioFadeIn ?? legacy.fadeIn ?? null;
    const fadeOut = clip.audioFadeOut ?? legacy.fadeOut ?? null;

    for (const win of windows) {
      const span = win.end - win.start;
      if (span <= 1e-3) continue;
      const pieces = hasRamps ? Math.max(1, Math.ceil(span / Math.max(0.02, segmentSec))) : 1;
      for (let k = 0; k < pieces; k++) {
        const segStart = win.start + (span * k) / pieces;
        const segEnd = k === pieces - 1 ? win.end : win.start + (span * (k + 1)) / pieces;
        const segDur = segEnd - segStart;
        const srcA = resolveClipSourceTime(clip, segStart);
        const srcB = resolveClipSourceTime(clip, segEnd);
        const srcSpan = Math.abs(srcB - srcA);
        if (srcSpan <= 1e-4) continue;
        const isWholeClip = Math.abs(segStart - clip.start) < 1e-6 && Math.abs(segEnd - clipEnd(clip)) < 1e-6;
        out.push({
          file_path: filePath,
          start: Math.max(0, segStart),
          duration: segDur,
          source_in: Math.max(0, Math.min(srcA, srcB)),
          volume,
          speed: srcSpan / segDur,
          fade_in: fadeIn,
          fade_out: fadeOut,
          reverse: srcB < srcA,
          ...(isWholeClip
            ? {}
            : { envelope_offset: segStart - clip.start, envelope_duration: clip.duration }),
        });
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Media loading and frame presentation
// ---------------------------------------------------------------------------------------------

function needsCorsAttr(url: string): boolean {
  if (!url) return false;
  if (
    url.startsWith("blob:") ||
    url.startsWith("data:") ||
    url.startsWith("asset:") ||
    url.startsWith("tauri:") ||
    url.startsWith("/")
  ) {
    return false;
  }
  try {
    const parsed = new URL(url, window.location.href);
    return !(
      parsed.hostname === "asset.localhost" ||
      parsed.hostname === "tauri.localhost" ||
      parsed.origin === window.location.origin
    );
  } catch {
    // Unparseable URLs are relative paths: same-origin, no CORS attribute.
    return false;
  }
}

type ExportMedia = HTMLImageElement;

interface MediaLoadRequest {
  key: string;
  url: string;
  kind: "video" | "image";
  label: string;
}

function loadImage(url: string, fallbackUrl: string | undefined): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const attempts: Array<[string, boolean]> = [[url, needsCorsAttr(url)]];
    if (needsCorsAttr(url)) attempts.push([url, false]);
    if (fallbackUrl && fallbackUrl !== url) attempts.push([fallbackUrl, needsCorsAttr(fallbackUrl)]);
    const tryNext = () => {
      const next = attempts.shift();
      if (!next) {
        reject(new Error(`Image failed to load: ${url}`));
        return;
      }
      const img = new Image();
      if (next[1]) img.crossOrigin = "anonymous";
      img.onload = () => resolve(img);
      img.onerror = tryNext;
      img.src = next[0];
    };
    tryNext();
  });
}

async function loadExportMedia(
  requests: MediaLoadRequest[],
  rawUrlFor: (key: string) => string | undefined
): Promise<{
  media: Map<string, ExportMedia>;
  decoders: Map<string, MediabunnyClipDecoder>;
  failures: string[];
}> {
  const media = new Map<string, ExportMedia>();
  const decoders = new Map<string, MediabunnyClipDecoder>();
  const failures: string[] = [];
  await Promise.all(
    requests.map(async (req) => {
      try {
        if (req.kind === "image") {
          media.set(req.key, await loadImage(req.url, rawUrlFor(req.key)));
          return;
        }
        if (typeof VideoDecoder === "undefined") {
          throw new Error("WebCodecs VideoDecoder is unavailable in this environment");
        }
        const fallbackUrl = rawUrlFor(req.key);
        const decoder =
          (await MediabunnyClipDecoder.open(req.url)) ??
          (fallbackUrl && fallbackUrl !== req.url ? await MediabunnyClipDecoder.open(fallbackUrl) : null);
        if (!decoder) {
          throw new Error(`Video could not be decoded with WebCodecs: ${req.url}`);
        }
        decoders.set(req.key, decoder);
      } catch (err) {
        failures.push(`${req.label}: ${err instanceof Error ? err.message : String(err)}`);
      }
    })
  );
  return { media, decoders, failures };
}

// ---------------------------------------------------------------------------------------------
// Shared deterministic frame renderer (stream export and browser fallback)
// ---------------------------------------------------------------------------------------------

export interface ExportFrameRendererOptions {
  clips: TimelineClip[];
  trackOrderIds?: string[];
  captionCues?: CaptionCue[];
  captionStyleId?: CaptionStyleId;
  elements?: readonly CreativeElement[];
  width: number;
  height: number;
  fps: number;
}

export interface ExportFrameRenderer {
  readonly canvas: HTMLCanvasElement;
  readonly ctx2d: CanvasRenderingContext2D;
  readonly compositor: UnifiedWebGLCompositor;
  readonly width: number;
  readonly height: number;
  /** Renders the timeline at `timeSec` into `canvas`. */
  renderAt(timeSec: number, opts?: { skip2dFlushIfGlOnly?: boolean }): Promise<UnifiedFramePlan>;
  dispose(): void;
}

function slotMediaKey(slot: { slotId: string; clipId?: string }): string {
  return slot.clipId || slot.slotId;
}

/**
 * Track-bound stage slots show whichever clip is on their track at `t` (the preview's rule).
 * Maps slot id to that clip id, or null when the track is empty there.
 */
export function resolveStageSlotSources(
  stageClips: readonly TimelineClip[],
  clips: TimelineClip[],
  t: number
): Map<string, string | null> {
  const sources = new Map<string, string | null>();
  for (const stage of stageClips) {
    for (const object of resolveStageComposition(stage.stageSlots ?? [], clips, 100, 100, t)) {
      if (object.trackId) sources.set(object.slotId, object.sourceClipId ?? null);
    }
  }
  return sources;
}

export async function createExportFrameRenderer(options: ExportFrameRendererOptions): Promise<ExportFrameRenderer> {
  const { clips, trackOrderIds, captionCues, captionStyleId, elements, fps } = options;
  const width = Math.max(2, Math.floor(options.width / 2) * 2);
  const height = Math.max(2, Math.floor(options.height / 2) * 2);
  if (typeof document === "undefined") {
    throw new Error("Canvas export requires a DOM");
  }

  const elementPlan = planExportElementLayers(elements, { width, height, fps });
  if (elementPlan.problems.length > 0) {
    throw new Error(`Export preflight failed: ${elementPlan.problems.join("; ")}`);
  }
  await ensureSceneFonts(clips);

  const requests: MediaLoadRequest[] = [];
  const rawUrls = new Map<string, string>();
  const slotTimingClips = new Map<string, TimelineClip>();
  for (const clip of clips) {
    if (clip.disabled || !clip.url) continue;
    if (clip.type !== "image" && clip.type !== "video" && clip.type) continue;
    const url = getFastPlayableUrl(clip.url) || clip.url;
    rawUrls.set(clip.id, clip.url);
    requests.push({ key: clip.id, url, kind: clip.type === "image" ? "image" : "video", label: `clip "${clip.name}"` });
  }
  const requested = new Set(requests.map((r) => r.key));
  for (const clip of clips) {
    if (clip.disabled || clip.type !== "stage" || !clip.stageSlots?.length) continue;
    for (const slot of clip.stageSlots) {
      const key = slotMediaKey(slot as { slotId: string; clipId?: string });
      if (!slot.mediaUrl || requested.has(key)) continue;
      requested.add(key);
      rawUrls.set(key, slot.mediaUrl);
      slotTimingClips.set(key, { ...clip, id: key, offset: 0, sourceIn: 0 });
      requests.push({
        key,
        url: getFastPlayableUrl(slot.mediaUrl) || slot.mediaUrl,
        kind: /\.(png|jpe?g|webp|gif|avif)(\?|$)/i.test(slot.mediaUrl) ? "image" : "video",
        label: `stage slot "${slot.label || key}"`,
      });
    }
  }
  for (const layer of elementPlan.layers) {
    if (layer.elementType !== "image" || !layer.src) continue;
    const key = elementMediaKey(layer.src);
    if (requested.has(key)) continue;
    requested.add(key);
    requests.push({ key, url: getFastPlayableUrl(layer.src) || layer.src, kind: "image", label: `element "${layer.name}"` });
  }

  const videoRequests = requests.filter((r) => r.kind === "video");
  const useWindowedDecoders = videoRequests.length > 12;
  const requestByKey = new Map(requests.map((r) => [r.key, r]));
  const clipWindowByKey = new Map<string, { start: number; end: number }>();
  for (const clip of clips) {
    if (clip.disabled || !clip.url) continue;
    clipWindowByKey.set(clip.id, { start: clip.start, end: clipEnd(clip) });
  }
  for (const clip of clips) {
    if (clip.disabled || clip.type !== "stage" || !clip.stageSlots?.length) continue;
    for (const slot of clip.stageSlots) {
      const key = slotMediaKey(slot as { slotId: string; clipId?: string });
      if (!clipWindowByKey.has(key)) clipWindowByKey.set(key, { start: clip.start, end: clipEnd(clip) });
    }
  }

  const initialRequests = useWindowedDecoders
    ? requests.filter((r) => {
        if (r.kind !== "video") return true;
        const win = clipWindowByKey.get(r.key);
        return !win || win.start <= 30;
      })
    : requests;

  const {
    media: mediaMap,
    decoders: mediabunnyDecoders,
    failures,
  } = await loadExportMedia(initialRequests, (k) => rawUrls.get(k));
  const disposeMedia = () => {
    for (const dec of mediabunnyDecoders.values()) {
      dec.dispose();
    }
    mediabunnyDecoders.clear();
  };
  if (failures.length > 0) {
    disposeMedia();
    throw new Error(`Export could not load media: ${failures.join("; ")}`);
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx2d = canvas.getContext("2d");
  if (!ctx2d) {
    disposeMedia();
    throw new Error("Could not acquire 2D canvas context for export");
  }
  const compositor = new UnifiedWebGLCompositor(width, height);
  const { computeGrading } = await import("@/lib/color-grading");
  const { resolveClipGrades } = await import("@/components/player/CompositorStage");

  // No matte pre-analysis here: it would cache preview-resolution inference under the export
  // resolution key. `renderExportMasks` segments every frame, in order, at export quality.
  const clipById = new Map(clips.map((c) => [c.id, c]));
  const maskFailures = new Set<string>();
  let slotSources = new Map<string, string | null>();
  const currentVideoFrames = new Map<string, VideoFrame>();
  const resolveMedia = (key: string): ExportMedia | VideoFrame | null => {
    const source = slotSources.get(key);
    const resolvedKey = source === undefined ? key : source;
    if (!resolvedKey) return null;
    return currentVideoFrames.get(resolvedKey) ?? mediaMap.get(resolvedKey) ?? null;
  };

  const renderAt = async (t: number, opts?: { skip2dFlushIfGlOnly?: boolean }): Promise<UnifiedFramePlan> => {
    const plan = buildFramePlan(clips, t, trackOrderIds);
    const elementLayers: ExportElementLayer[] = selectActiveElementLayers(elementPlan.layers, t);
    if (elementLayers.length > 0) plan.elementLayers = elementLayers;

    slotSources = resolveStageSlotSources(
      plan.visualLayers.map((l) => l.clip).filter((c) => c.type === "stage"),
      clips,
      t
    );

    if (useWindowedDecoders) {
      const neededKeys: string[] = [];
      for (const layer of plan.visualLayers) {
        if (layer.clip.type === "stage" && layer.clip.stageSlots?.length) {
          for (const slot of layer.clip.stageSlots) {
            const key = slotMediaKey(slot as { slotId: string; clipId?: string });
            const source = slotSources.get(slot.slotId) ?? key;
            if (!mediabunnyDecoders.has(source) && requestByKey.get(source)?.kind === "video") {
              neededKeys.push(source);
            }
          }
          continue;
        }
        if (!mediabunnyDecoders.has(layer.clip.id) && requestByKey.get(layer.clip.id)?.kind === "video") {
          neededKeys.push(layer.clip.id);
        }
      }
      if (neededKeys.length > 0) {
        const toLoad = neededKeys.map((k) => requestByKey.get(k)!).filter(Boolean);
        const { decoders: loadedDecoders, failures: loadErrs } = await loadExportMedia(toLoad, (k) => rawUrls.get(k));
        for (const [k, d] of loadedDecoders) mediabunnyDecoders.set(k, d);
        if (loadErrs.length > 0) throw new Error(`Export could not load media: ${loadErrs.join("; ")}`);
      }
      if (mediabunnyDecoders.size > 10) {
        for (const [k, dec] of [...mediabunnyDecoders.entries()]) {
          const win = clipWindowByKey.get(k);
          if (win && win.end < t - 5) {
            dec.dispose();
            mediabunnyDecoders.delete(k);
          }
        }
      }
    }

    // One decode per clip, even if several layers or slots share it.
    currentVideoFrames.clear();
    const decodeTargets = new Map<string, { decoder: MediabunnyClipDecoder; time: number }>();
    const scheduleClipSource = (sourceKey: string, timingClip: TimelineClip) => {
      const dec = mediabunnyDecoders.get(sourceKey);
      if (dec) {
        decodeTargets.set(sourceKey, { decoder: dec, time: resolveClipSourceTime(timingClip, t) });
      }
    };
    for (const layer of plan.visualLayers) {
      if (layer.clip.type === "stage" && layer.clip.stageSlots?.length) {
        for (const slot of layer.clip.stageSlots) {
          const key = slotMediaKey(slot as { slotId: string; clipId?: string });
          const source = slotSources.get(slot.slotId) ?? key;
          const timing = clipById.get(source) ?? slotTimingClips.get(source) ?? layer.clip;
          scheduleClipSource(source, timing);
        }
        continue;
      }
      scheduleClipSource(layer.clip.id, layer.clip);
    }
    await Promise.all(
      [...decodeTargets].map(async ([key, { decoder, time }]) => {
        const frame = await decoder.decodeAt(time);
        if (frame) currentVideoFrames.set(key, frame);
      })
    );

    const resolveCompositorMedia = resolveMedia as unknown as (clipId: string) => ExportMedia | null;
    const frameMasks = await renderExportMasks({
      plan,
      timeSec: t,
      fps,
      quality: "export",
      resolveMedia: resolveCompositorMedia,
    });
    for (const name of frameMasks.failedClips) {
      if (maskFailures.has(name)) continue;
      maskFailures.add(name);
      console.warn(`[export] no subject mask for "${name}" at ${t.toFixed(3)}s; that layer renders unmasked`);
    }

    // Same grade selection as the preview, for both the CSS filter and the curve tables.
    const grade = resolveClipGrades(clips, plan, computeGrading);
    compositor.renderFrame(
      canvas,
      plan,
      resolveCompositorMedia,
      frameMasks.resolveMask,
      frameMasks.masks,
      captionCues?.length ? { cues: captionCues, styleId: captionStyleId } : undefined,
      (clipId) => grade(clipId).filterCss,
      {
        resolveCurveTables: (clipId) => grade(clipId).curveTables,
        skip2dFlushIfGlOnly: opts?.skip2dFlushIfGlOnly,
      }
    );
    return plan;
  };

  return {
    canvas,
    ctx2d,
    compositor,
    width,
    height,
    renderAt,
    dispose: () => {
      compositor.dispose();
      disposeMedia();
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Native stream export (Tauri)
// ---------------------------------------------------------------------------------------------

/** Frames whose readback row order is still verified against getImageData. */
const ORIENTATION_PROBE_FRAMES = 8;

export async function runOfflineStreamExport(options: OfflineStreamExportOptions): Promise<string> {
  const {
    clips,
    audioClips = [],
    outputPath,
    videoBitrateKbps,
    audioBitrateKbps = 192,
    codec = "h264",
    tenBit = false,
    hardwareAccel = true,
    onProgress,
    onFrame,
    isCancelled,
  } = options;
  const fps = Math.max(1, Math.min(120, Number.isFinite(options.fps) && options.fps > 0 ? options.fps : 30));
  const totalFrames = computeExportFrameCount(options.durationSec, fps);

  const { invoke } = await import("@tauri-apps/api/core");
  const renderer = await createExportFrameRenderer({
    clips,
    trackOrderIds: options.trackOrderIds,
    captionCues: options.captionCues,
    captionStyleId: options.captionStyleId,
    elements: options.elements,
    width: options.width,
    height: options.height,
    fps,
  });
  const { canvas, ctx2d, compositor, width, height } = renderer;
  const frameBytes = width * height * 4;

  let sessionId: string;
  try {
    // Both readback paths produce top-down rows (PBO_READBACK_ROW_ORDER), so no vflip.
    sessionId = await invoke<string>("export_start", {
      config: {
        output_path: outputPath,
        width,
        height,
        fps,
        codec,
        video_bitrate_kbps: Math.max(0, Math.round(videoBitrateKbps)),
        audio_bitrate_kbps: Math.max(64, Math.min(512, Math.round(audioBitrateKbps))),
        ten_bit: tenBit,
        vflip: false,
        hardware_accel: hardwareAccel,
        total_frames: totalFrames,
        duration_sec: totalFrames / fps,
        audio_clips: audioClips,
      },
    });
  } catch (err) {
    renderer.dispose();
    throw err;
  }

  const ring = new FrameBufferRing(frameBytes, 4);
  const slotInFlight: Array<Promise<void> | null> = Array.from({ length: ring.size }, () => null);
  let nextSlot = 0;
  const rowScratch = new Uint8Array(width * 4);
  let rowOrder2d: ReadbackRowOrder | null = null;
  let rowOrderGl: ReadbackRowOrder | null = null;
  let probe2dAttempts = 0;
  let probeGlAttempts = 0;
  const probeRows = new Map<
    number,
    { path: "2d" | "gl"; top: Uint8ClampedArray; bottom: Uint8ClampedArray }
  >();
  const framePathByIndex = new Map<number, "2d" | "gl">();

  // Frames are pushed strictly in order with at most one IPC call in flight, while drainOne
  // only waits when all ring buffers are occupied so renderAt(i+1) overlaps the previous IPC.
  let inFlight: Promise<void> = Promise.resolve();
  let framesPushed = 0;
  const pushFrame = (bytes: Uint8Array, frameIndex: number): Promise<void> => {
    const next = inFlight.then(async () => {
      await invoke<void>("export_push_frame", bytes, { headers: { "x-session-id": sessionId } });
      framesPushed += 1;
      onProgress(Math.min(98, Math.round(((frameIndex + 1) / totalFrames) * 98)), frameIndex + 1, totalFrames);
    });
    inFlight = next;
    void next.catch(() => undefined);
    return next;
  };

  const drainOne = async () => {
    const slotIndex = nextSlot;
    nextSlot = (nextSlot + 1) % ring.size;
    if (slotInFlight[slotIndex]) await slotInFlight[slotIndex];
    const target = ring.acquire();
    const drained = await compositor.drainOldestPboReadback(target);
    if (!drained) return;
    const framePath = framePathByIndex.get(drained.frameIndex) ?? "2d";
    framePathByIndex.delete(drained.frameIndex);
    const probe = probeRows.get(drained.frameIndex);
    if (probe) {
      probeRows.delete(drained.frameIndex);
      const detected = classifyReadbackRowOrder(drained.bytes, width, height, probe.top, probe.bottom);
      if (probe.path === "gl") {
        rowOrderGl = rowOrderGl ?? detected;
        if (rowOrderGl === "bottom-up") flipRowsInPlace(drained.bytes, width, height, rowScratch);
      } else {
        rowOrder2d = rowOrder2d ?? detected;
        if (rowOrder2d === "bottom-up") flipRowsInPlace(drained.bytes, width, height, rowScratch);
      }
    } else {
      const activeOrder = framePath === "gl" ? rowOrderGl : rowOrder2d;
      if (activeOrder === "bottom-up") flipRowsInPlace(drained.bytes, width, height, rowScratch);
    }
    const pushPromise = pushFrame(drained.bytes, drained.frameIndex);
    slotInFlight[slotIndex] = pushPromise;
    void pushPromise.finally(() => {
      if (slotInFlight[slotIndex] === pushPromise) slotInFlight[slotIndex] = null;
    });
  };

  try {
    for (let i = 0; i < totalFrames; i++) {
      if (isCancelled?.()) throw new Error("Export cancelled by user");
      const t = i / fps;
      const want2dProbe = rowOrder2d === null && probe2dAttempts < ORIENTATION_PROBE_FRAMES;
      const wantGlProbe =
        !want2dProbe && rowOrderGl === null && probeGlAttempts < ORIENTATION_PROBE_FRAMES;
      const need2dCanvas =
        want2dProbe || Boolean(onFrame && (i % 4 === 0 || i === totalFrames - 1));
      await renderer.renderAt(t, { skip2dFlushIfGlOnly: !need2dCanvas });
      const usedGlOnly = Boolean(compositor.isLastFrameGlOnly);
      if (onFrame && (i % 4 === 0 || i === totalFrames - 1)) onFrame(canvas, t);

      if (compositor.enqueuePboReadback(canvas, i)) {
        framePathByIndex.set(i, usedGlOnly ? "gl" : "2d");
        if (usedGlOnly && wantGlProbe) {
          probeGlAttempts += 1;
          if (compositor.copyGlCanvasTo2d(canvas)) {
            probeRows.set(i, {
              path: "gl",
              top: ctx2d.getImageData(0, 0, width, 1).data,
              bottom: ctx2d.getImageData(0, height - 1, width, 1).data,
            });
          }
        } else if (!usedGlOnly && want2dProbe) {
          probe2dAttempts += 1;
          probeRows.set(i, {
            path: "2d",
            top: ctx2d.getImageData(0, 0, width, 1).data,
            bottom: ctx2d.getImageData(0, height - 1, width, 1).data,
          });
        }
        if (compositor.pendingReadbackCount >= 2) await drainOne();
      } else {
        // getImageData is top-down by definition.
        const data = ctx2d.getImageData(0, 0, width, height).data;
        await pushFrame(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), i);
      }
    }
    while (compositor.pendingReadbackCount > 0) {
      if (isCancelled?.()) throw new Error("Export cancelled by user");
      await drainOne();
    }
    if (inFlight) await inFlight;
    if (framesPushed !== totalFrames) {
      throw new Error(`Export pushed ${framesPushed} of ${totalFrames} frames`);
    }
    options.onFinalizing?.();
    onProgress(99, totalFrames, totalFrames);
    // Muxing can take seconds on long files: keep cancel responsive while waiting.
    const cancelPoll = setInterval(() => {
      if (isCancelled?.()) void invoke("export_cancel", { sessionId }).catch(() => undefined);
    }, 200);
    let finalPath: string;
    try {
      finalPath = await invoke<string>("export_finish", { sessionId });
    } finally {
      clearInterval(cancelPoll);
    }
    onProgress(100, totalFrames, totalFrames);
    return finalPath;
  } catch (err) {
    // Let any in-flight push settle so the session is not torn down under it.
    if (inFlight) await (inFlight as Promise<void>).catch(() => undefined);
    try {
      await invoke("export_cancel", { sessionId });
    } catch (cancelErr) {
      console.warn("[export] export_cancel failed after error", cancelErr);
    }
    throw err;
  } finally {
    renderer.dispose();
  }
}
