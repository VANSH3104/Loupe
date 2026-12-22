import type { TimelineClip } from "@/types/editor";
import type { CaptionCue, CaptionStyleId } from "@/lib/captions-engine";
import type { CreativeElement } from "@/lib/elements";
import { resolveClipSourceTime } from "@/lib/matting";
import { resolveStageComposition } from "@/lib/stage-presets";
import { getFastPlayableUrl } from "@/lib/subject-segmentation";
import { renderExportMasks } from "@/lib/export-masks";
import { ensureSceneFonts } from "@/lib/scene/scene-draw";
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
  const liveAudioIds = new Set(clips.filter((c) => c.type === "audio" && !c.disabled).map((c) => c.id));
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

const HAVE_CURRENT_DATA = 2;

type VideoWithFrameCallback = HTMLVideoElement & {
  requestVideoFrameCallback?: (cb: (now: number, metadata: { mediaTime: number }) => void) => number;
  cancelVideoFrameCallback?: (handle: number) => void;
};

/** A presented frame may start this much after the requested time (timestamp rounding). */
const MEDIA_TIME_EPSILON = 0.005;
/** Before `seeked` fires, only a frame this close behind the target can be the new one. */
const EARLY_FRAME_LAG = 0.05;
/** A seek this close after the last verified frame may stay on it or skip rVFC in WebKit. */
const SAME_FRAME_WINDOW = 0.5;
const SAME_FRAME_GRACE_MS = 60;
const NEW_FRAME_GRACE_MS = 1500;
const SEEK_TIMEOUT_MS = 12000;

const lastPresented = new WeakMap<HTMLVideoElement, number>();

/**
 * Makes `video` show the decoded frame at `targetTime` (paused), or throws.
 *
 * With `requestVideoFrameCallback` the presented frame's `mediaTime` must belong to the
 * target: a frame from the future, or an old one, is never accepted. A seek that stays on
 * the previously verified frame may not present again, so only then is silence accepted.
 *
 * Without the callback, or in a hidden document (where it never fires), the HTML seek
 * contract is the guarantee: at `seeked` with `readyState >= HAVE_CURRENT_DATA` the
 * element draws the frame at `currentTime`.
 */
export async function seekVideoDeterministically(
  video: HTMLVideoElement,
  targetTime: number,
  fps: number
): Promise<void> {
  try {
    await seekVideoDeterministicallyOnce(video, targetTime, fps, true);
  } catch (err) {
    // Do not retry wrong-frame mismatches or invalid times; retry transient WebKit seek/rVFC stalls once.
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("got mediaTime") || msg.includes("Invalid video frame time") || msg.includes("decode failed")) {
      throw err;
    }
    await seekVideoDeterministicallyOnce(video, targetTime, fps, false);
  }
}

async function seekVideoDeterministicallyOnce(
  video: HTMLVideoElement,
  targetTime: number,
  fps: number,
  allowEarlyReturn: boolean
): Promise<void> {
  if (!video.paused) video.pause();
  const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : Infinity;
  const clamped = Math.max(0, Math.min(targetTime, duration === Infinity ? targetTime : Math.max(0, duration - 0.001)));
  if (!Number.isFinite(clamped)) {
    throw new Error(`Invalid video frame time ${targetTime}`);
  }
  const halfFrame = 0.5 / Math.max(1, fps);
  if (
    allowEarlyReturn &&
    !video.seeking &&
    video.readyState >= HAVE_CURRENT_DATA &&
    Math.abs(video.currentTime - clamped) <= halfFrame * 0.5
  ) {
    if (lastPresented.get(video) === undefined) {
      lastPresented.set(video, video.currentTime);
    }
    return;
  }

  const v = video as VideoWithFrameCallback;
  const canVerify = () =>
    typeof v.requestVideoFrameCallback === "function" &&
    (typeof document === "undefined" || document.visibilityState !== "hidden");
  const previous = lastPresented.get(video);
  const atVideoEnd =
    duration !== Infinity &&
    previous !== undefined &&
    duration - clamped <= 0.25 &&
    clamped >= previous - MEDIA_TIME_EPSILON;
  const mayStayOnFrame =
    atVideoEnd ||
    (previous !== undefined &&
      clamped >= previous - MEDIA_TIME_EPSILON &&
      clamped - previous <= SAME_FRAME_WINDOW);

  await new Promise<void>((resolve, reject) => {
    let settled = false;
    let seeked = false;
    let presented: number | null = null;
    let rejectedFrame: number | null = null;
    let rvfcHandle: number | null = null;
    let grace: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      clearTimeout(timer);
      if (grace !== null) clearTimeout(grace);
      video.removeEventListener("seeked", onSeeked);
      video.removeEventListener("error", onError);
      video.removeEventListener("loadeddata", settleSeek);
      video.removeEventListener("canplay", settleSeek);
      if (rvfcHandle !== null) v.cancelVideoFrameCallback?.call(video, rvfcHandle);
    };
    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (err) reject(err);
      else resolve();
    };
    const accept = () => {
      lastPresented.set(video, presented ?? clamped);
      finish();
    };
    function settleSeek() {
      if (settled || !seeked || video.readyState < HAVE_CURRENT_DATA) return;
      if (presented !== null || !canVerify()) {
        accept();
        return;
      }
      if (grace !== null) return;
      grace = setTimeout(
        () => {
          if (mayStayOnFrame || !canVerify()) accept();
          else {
            finish(
              new Error(
                `Video frame at ${clamped.toFixed(3)}s was never presented` +
                  (rejectedFrame === null ? "" : ` (got mediaTime ${rejectedFrame.toFixed(3)}s)`)
              )
            );
          }
        },
        mayStayOnFrame ? SAME_FRAME_GRACE_MS : NEW_FRAME_GRACE_MS
      );
    }
    const onSeeked = () => {
      seeked = true;
      video.addEventListener("loadeddata", settleSeek);
      video.addEventListener("canplay", settleSeek);
      settleSeek();
    };
    const onFrame = (_now: number, metadata: { mediaTime: number }) => {
      rvfcHandle = null;
      if (settled) return;
      const lag = clamped - metadata.mediaTime;
      // Media whose first frame starts after 0 shows that frame for an earlier target.
      const atStart = clamped < SAME_FRAME_WINDOW && metadata.mediaTime < SAME_FRAME_WINDOW;
      if (atStart || (lag >= -MEDIA_TIME_EPSILON && (seeked || lag <= EARLY_FRAME_LAG))) {
        presented = metadata.mediaTime;
        settleSeek();
        return;
      }
      rejectedFrame = metadata.mediaTime;
      rvfcHandle = v.requestVideoFrameCallback!.call(video, onFrame);
    };
    const onError = () => finish(new Error(`Video decode failed while seeking to ${clamped.toFixed(3)}s`));
    const timer = setTimeout(
      () => finish(new Error(`Video seek timed out at ${clamped.toFixed(3)}s (readyState ${video.readyState})`)),
      SEEK_TIMEOUT_MS
    );
    video.addEventListener("seeked", onSeeked);
    video.addEventListener("error", onError);
    if (typeof v.requestVideoFrameCallback === "function") {
      rvfcHandle = v.requestVideoFrameCallback.call(video, onFrame);
    }
    try {
      video.currentTime = clamped;
    } catch (err) {
      finish(err instanceof Error ? err : new Error(String(err)));
    }
  });

  if (Math.abs(video.currentTime - clamped) > Math.max(halfFrame * 2, 0.05)) {
    throw new Error(`Video seek landed at ${video.currentTime.toFixed(3)}s instead of ${clamped.toFixed(3)}s`);
  }
}

type ExportMedia = HTMLVideoElement | HTMLImageElement;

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

function loadVideo(url: string, fallbackUrl: string | undefined, host: HTMLElement | null): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const attempts: Array<[string, boolean]> = [[url, needsCorsAttr(url)]];
    if (needsCorsAttr(url)) attempts.push([url, false]);
    if (fallbackUrl && fallbackUrl !== url) attempts.push([fallbackUrl, needsCorsAttr(fallbackUrl)]);
    const tryNext = (lastError?: string) => {
      const next = attempts.shift();
      if (!next) {
        reject(new Error(`Video failed to load: ${url}${lastError ? ` (${lastError})` : ""}`));
        return;
      }
      const vid = document.createElement("video");
      if (next[1]) vid.crossOrigin = "anonymous";
      vid.muted = true;
      vid.playsInline = true;
      vid.preload = "auto";
      if (host) {
        vid.style.width = "2px";
        vid.style.height = "2px";
        host.appendChild(vid);
      }
      const timer = setTimeout(() => {
        vid.remove();
        tryNext("timed out after 15s");
      }, 15000);
      vid.onloadeddata = () => {
        clearTimeout(timer);
        resolve(vid);
      };
      vid.onerror = () => {
        clearTimeout(timer);
        vid.remove();
        tryNext(vid.error?.message || `media error ${vid.error?.code ?? "unknown"}`);
      };
      vid.src = next[0];
      vid.load();
    };
    tryNext();
  });
}

async function loadExportMedia(
  requests: MediaLoadRequest[],
  host: HTMLElement | null,
  rawUrlFor: (key: string) => string | undefined
): Promise<{ media: Map<string, ExportMedia>; failures: string[] }> {
  const media = new Map<string, ExportMedia>();
  const failures: string[] = [];
  await Promise.all(
    requests.map(async (req) => {
      try {
        const el =
          req.kind === "image"
            ? await loadImage(req.url, rawUrlFor(req.key))
            : await loadVideo(req.url, rawUrlFor(req.key), host);
        media.set(req.key, el);
      } catch (err) {
        failures.push(`${req.label}: ${err instanceof Error ? err.message : String(err)}`);
      }
    })
  );
  return { media, failures };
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
  renderAt(timeSec: number): Promise<UnifiedFramePlan>;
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

  // Offscreen 2x2px host keeps WKWebView/Safari hardware decoding alive across seeks.
  const videoHost = document.createElement("div");
  videoHost.setAttribute("aria-hidden", "true");
  videoHost.style.cssText =
    "position:fixed;left:0;top:0;width:2px;height:2px;opacity:0.001;pointer-events:none;overflow:hidden;z-index:1;";
  document.body.appendChild(videoHost);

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

  const { media: mediaMap, failures } = await loadExportMedia(initialRequests, videoHost, (k) => rawUrls.get(k));
  const disposeSingleVideo = (key: string) => {
    const el = mediaMap.get(key);
    if (el instanceof HTMLVideoElement) {
      el.pause();
      el.removeAttribute("src");
      el.load();
      el.remove();
      mediaMap.delete(key);
    }
  };
  const disposeMedia = () => {
    for (const el of mediaMap.values()) {
      if (el instanceof HTMLVideoElement) {
        el.pause();
        el.removeAttribute("src");
        el.load();
        el.remove();
      }
    }
    videoHost.remove();
  };
  if (failures.length > 0) {
    disposeMedia();
    throw new Error(`Export could not load media: ${failures.join("; ")}`);
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx2d = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx2d) {
    disposeMedia();
    throw new Error("Could not acquire 2D canvas context for export");
  }
  const compositor = new UnifiedWebGLCompositor(width, height);
  const { computeGrading } = await import("@/lib/color-grading");
  const { resolveClipGrades } = await import("@/components/player/CompositorStage");

  // No matte pre-analysis here: it would cache preview-resolution inference under the export
  // resolution key. `renderExportMasks` segments every frame, in order, at export quality.
  const maskFailures = new Set<string>();
  let slotSources = new Map<string, string | null>();
  const resolveMedia = (key: string): ExportMedia | null => {
    const source = slotSources.get(key);
    if (source === undefined) return mediaMap.get(key) ?? null;
    return source ? (mediaMap.get(source) ?? null) : null;
  };

  const renderAt = async (t: number): Promise<UnifiedFramePlan> => {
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
            if (!mediaMap.has(source) && requestByKey.get(source)?.kind === "video") {
              neededKeys.push(source);
            }
          }
          continue;
        }
        if (!mediaMap.has(layer.clip.id) && requestByKey.get(layer.clip.id)?.kind === "video") {
          neededKeys.push(layer.clip.id);
        }
      }
      if (neededKeys.length > 0) {
        const toLoad = neededKeys.map((k) => requestByKey.get(k)!).filter(Boolean);
        const { media: loaded, failures: loadErrs } = await loadExportMedia(toLoad, videoHost, (k) => rawUrls.get(k));
        if (loadErrs.length > 0) throw new Error(`Export could not load media: ${loadErrs.join("; ")}`);
        for (const [k, v] of loaded) mediaMap.set(k, v);
      }
      let activeVideoCount = 0;
      for (const el of mediaMap.values()) {
        if (el instanceof HTMLVideoElement) activeVideoCount++;
      }
      if (activeVideoCount > 10) {
        for (const [k, el] of [...mediaMap.entries()]) {
          if (!(el instanceof HTMLVideoElement)) continue;
          const win = clipWindowByKey.get(k);
          if (win && win.end < t - 5) {
            disposeSingleVideo(k);
          }
        }
      }
    }

    // One seek per element, even if several layers or slots share it.
    const seekTargets = new Map<HTMLVideoElement, number>();
    for (const layer of plan.visualLayers) {
      if (layer.clip.type === "stage" && layer.clip.stageSlots?.length) {
        for (const slot of layer.clip.stageSlots) {
          const key = slotMediaKey(slot as { slotId: string; clipId?: string });
          const source = slotSources.get(slot.slotId) ?? key;
          const el = mediaMap.get(source);
          if (el instanceof HTMLVideoElement) {
            const timing = clips.find((c) => c.id === source) ?? slotTimingClips.get(source) ?? layer.clip;
            seekTargets.set(el, resolveClipSourceTime(timing, t));
          }
        }
        continue;
      }
      const el = mediaMap.get(layer.clip.id);
      if (el instanceof HTMLVideoElement) seekTargets.set(el, resolveClipSourceTime(layer.clip, t));
    }
    await Promise.all([...seekTargets].map(([el, time]) => seekVideoDeterministically(el, time, fps)));

    const frameMasks = await renderExportMasks({ plan, timeSec: t, fps, quality: "export", resolveMedia });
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
      resolveMedia,
      frameMasks.resolveMask,
      frameMasks.masks,
      captionCues?.length ? { cues: captionCues, styleId: captionStyleId } : undefined,
      (clipId) => grade(clipId).filterCss,
      { resolveCurveTables: (clipId) => grade(clipId).curveTables }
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
      compositor.disposeReadback();
      disposeMedia();
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Native stream export (Tauri)
// ---------------------------------------------------------------------------------------------

/** Frames whose readback row order is still verified against getImageData. */
const ORIENTATION_PROBE_FRAMES = 120;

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

  const ring = new FrameBufferRing(frameBytes, 3);
  const rowScratch = new Uint8Array(width * 4);
  let rowOrder: ReadbackRowOrder | null = null;
  const probeRows = new Map<number, { top: Uint8ClampedArray; bottom: Uint8ClampedArray }>();

  // Frames are pushed strictly in order with at most one IPC call in flight, so rendering the
  // next frame overlaps encoding of the previous one.
  let inFlight: Promise<void> | null = null;
  let framesPushed = 0;
  const pushFrame = async (bytes: Uint8Array, frameIndex: number) => {
    if (inFlight) await inFlight;
    inFlight = invoke<void>("export_push_frame", bytes, { headers: { "x-session-id": sessionId } }).then(() => {
      framesPushed += 1;
      onProgress(Math.min(98, Math.round(((frameIndex + 1) / totalFrames) * 98)), frameIndex + 1, totalFrames);
    });
  };

  const drainOne = async () => {
    const target = ring.acquire();
    const drained = await compositor.drainOldestPboReadback(target);
    if (!drained) return;
    const probe = probeRows.get(drained.frameIndex);
    if (probe) {
      probeRows.delete(drained.frameIndex);
      rowOrder = rowOrder ?? classifyReadbackRowOrder(drained.bytes, width, height, probe.top, probe.bottom);
      if (rowOrder !== null) probeRows.clear();
    }
    if (rowOrder === "bottom-up") flipRowsInPlace(drained.bytes, width, height, rowScratch);
    await pushFrame(drained.bytes, drained.frameIndex);
  };

  try {
    for (let i = 0; i < totalFrames; i++) {
      if (isCancelled?.()) throw new Error("Export cancelled by user");
      const t = i / fps;
      await renderer.renderAt(t);
      if (onFrame && (i % 4 === 0 || i === totalFrames - 1)) onFrame(canvas, t);

      if (compositor.enqueuePboReadback(canvas, i)) {
        if (rowOrder === null && i < ORIENTATION_PROBE_FRAMES) {
          probeRows.set(i, {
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
