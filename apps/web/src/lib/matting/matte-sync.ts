import type { SpeedRampKeyframe, TimelineClip } from "@/types/editor";

export type PreviewSyncMode = "playback" | "scrub" | "hover";

export type ClipTimeRemapInput = Pick<
  TimelineClip,
  "start" | "duration" | "offset" | "sourceIn" | "speed" | "reverse" | "speedRamps"
>;

/**
 * Canonical source-in point (seconds) for a clip. `sourceIn` wins over the
 * legacy `offset` field; both preview and export must use this.
 */
export function resolveClipSourceIn(clip: Pick<TimelineClip, "offset" | "sourceIn">): number {
  const raw = clip.sourceIn ?? clip.offset ?? 0;
  return Number.isFinite(raw) && raw > 0 ? raw : 0;
}

function sanitizeSpeed(speed?: number): number {
  return typeof speed === "number" && Number.isFinite(speed) && speed > 0 ? speed : 1.0;
}

function normalizeRamps(ramps?: SpeedRampKeyframe[], fallbackSpeed = 1.0): SpeedRampKeyframe[] {
  if (!ramps || ramps.length === 0) return [];
  const sorted = ramps
    .filter((k) => Number.isFinite(k.time) && Number.isFinite(k.speed) && k.speed > 0)
    .map((k) => ({ time: Math.max(0, k.time), speed: Math.max(0.05, k.speed) }))
    .sort((a, b) => a.time - b.time);
  if (sorted.length === 0) {
    return [{ time: 0, speed: fallbackSpeed }];
  }
  return sorted;
}

function integrateSpeedRamps(
  ramps: SpeedRampKeyframe[],
  fromSec: number,
  toSec: number,
  fallbackSpeed: number
): number {
  if (toSec <= fromSec) return 0;
  if (ramps.length === 0) return (toSec - fromSec) * fallbackSpeed;

  let total = 0;
  let cursor = fromSec;

  if (cursor < ramps[0].time) {
    const end = Math.min(toSec, ramps[0].time);
    total += (end - cursor) * ramps[0].speed;
    cursor = end;
  }

  for (let i = 0; i < ramps.length - 1 && cursor < toSec; i++) {
    const k0 = ramps[i];
    const k1 = ramps[i + 1];
    if (toSec <= k0.time || cursor >= k1.time) continue;

    const segStart = Math.max(cursor, k0.time);
    const segEnd = Math.min(toSec, k1.time);
    const segDur = k1.time - k0.time;
    if (segDur <= 1e-9) continue;

    const sAtStart = k0.speed + ((k1.speed - k0.speed) * (segStart - k0.time)) / segDur;
    const sAtEnd = k0.speed + ((k1.speed - k0.speed) * (segEnd - k0.time)) / segDur;
    total += (segEnd - segStart) * 0.5 * (sAtStart + sAtEnd);
    cursor = segEnd;
  }

  if (cursor < toSec) {
    const lastSpeed = ramps[ramps.length - 1].speed;
    total += (toSec - cursor) * lastSpeed;
  }

  return total;
}

function invertSpeedRamps(
  ramps: SpeedRampKeyframe[],
  targetIntegral: number,
  duration: number,
  fallbackSpeed: number
): number {
  if (targetIntegral <= 0) return 0;
  if (ramps.length === 0) {
    return Math.min(duration, targetIntegral / fallbackSpeed);
  }

  let remaining = targetIntegral;
  let cursor = 0;

  if (ramps[0].time > 0) {
    const preDur = Math.min(duration, ramps[0].time);
    const preArea = preDur * ramps[0].speed;
    if (remaining <= preArea) {
      return cursor + remaining / ramps[0].speed;
    }
    remaining -= preArea;
    cursor = preDur;
  }

  for (let i = 0; i < ramps.length - 1 && cursor < duration; i++) {
    const k0 = ramps[i];
    const k1 = ramps[i + 1];
    const segStart = Math.max(cursor, k0.time);
    const segEnd = Math.min(duration, k1.time);
    if (segEnd <= segStart) continue;

    const fullDur = k1.time - k0.time;
    const s0 = k0.speed + ((k1.speed - k0.speed) * (segStart - k0.time)) / fullDur;
    const s1 = k0.speed + ((k1.speed - k0.speed) * (segEnd - k0.time)) / fullDur;
    const dt = segEnd - segStart;
    const segArea = dt * 0.5 * (s0 + s1);

    if (remaining <= segArea) {
      const slope = (s1 - s0) / dt;
      if (Math.abs(slope) < 1e-7) {
        return segStart + remaining / s0;
      }
      // Solve 0.5 * slope * x^2 + s0 * x - remaining = 0 for x in [0, dt]
      const disc = Math.max(0, s0 * s0 + 2 * slope * remaining);
      const x = (-s0 + Math.sqrt(disc)) / slope;
      return segStart + Math.max(0, Math.min(dt, x));
    }
    remaining -= segArea;
    cursor = segEnd;
  }

  if (cursor < duration) {
    const lastSpeed = ramps[ramps.length - 1].speed;
    return Math.min(duration, cursor + remaining / lastSpeed);
  }

  return duration;
}

/**
 * Computes the exact source-media timestamp (seconds) for a timeline clip at
 * `timelineTimeSec`, accounting for clip start, duration, sourceIn (falling
 * back to the legacy `offset`),
 * playback speed, speed ramps, and reverse playback.
 */
export function resolveClipSourceTime(
  clip: ClipTimeRemapInput,
  timelineTimeSec: number
): number {
  const duration = Math.max(0, clip.duration || 0);
  const rawElapsed = timelineTimeSec - clip.start;
  const elapsed = rawElapsed < 0 ? 0 : rawElapsed > duration ? duration : rawElapsed;
  const baseSpeed = sanitizeSpeed(clip.speed);
  const sourceIn = resolveClipSourceIn(clip);
  const ramps = normalizeRamps(clip.speedRamps, baseSpeed);

  if (ramps.length === 0) {
    if (clip.reverse) {
      return Math.max(0, sourceIn + (duration - elapsed) * baseSpeed);
    }
    return Math.max(0, sourceIn + elapsed * baseSpeed);
  }

  const elapsedSpan = integrateSpeedRamps(ramps, 0, elapsed, baseSpeed);
  if (clip.reverse) {
    const totalSpan = integrateSpeedRamps(ramps, 0, duration, baseSpeed);
    return Math.max(0, sourceIn + (totalSpan - elapsedSpan));
  }
  return Math.max(0, sourceIn + elapsedSpan);
}

/**
 * Inverse of `resolveClipSourceTime`: maps a source-media timestamp back to
 * timeline time (seconds), accounting for offset, speed, speed ramps, and reverse.
 */
export function resolveTimelineTimeFromSourceTime(
  clip: ClipTimeRemapInput,
  sourceTimeSec: number
): number {
  const duration = Math.max(0, clip.duration || 0);
  const baseSpeed = sanitizeSpeed(clip.speed);
  const sourceIn = resolveClipSourceIn(clip);
  const ramps = normalizeRamps(clip.speedRamps, baseSpeed);

  if (ramps.length === 0) {
    const relSource = Math.max(0, sourceTimeSec - sourceIn);
    if (clip.reverse) {
      const elapsed = Math.max(0, Math.min(duration, duration - relSource / baseSpeed));
      return clip.start + elapsed;
    }
    const elapsed = Math.max(0, Math.min(duration, relSource / baseSpeed));
    return clip.start + elapsed;
  }

  const totalSpan = integrateSpeedRamps(ramps, 0, duration, baseSpeed);
  const relSource = Math.max(0, sourceTimeSec - sourceIn);
  const targetIntegral = clip.reverse
    ? Math.max(0, Math.min(totalSpan, totalSpan - relSource))
    : Math.max(0, Math.min(totalSpan, relSource));

  const elapsed = invertSpeedRamps(ramps, targetIntegral, duration, baseSpeed);
  return clip.start + elapsed;
}

/**
 * Returns the instantaneous playback speed multiplier at `timelineTimeSec`.
 */
export function resolveClipSpeedAtTime(
  clip: ClipTimeRemapInput,
  timelineTimeSec: number
): number {
  const duration = Math.max(0, clip.duration || 0);
  const elapsed = Math.max(0, Math.min(duration, timelineTimeSec - clip.start));
  const baseSpeed = sanitizeSpeed(clip.speed);
  const ramps = normalizeRamps(clip.speedRamps, baseSpeed);
  if (ramps.length === 0) return baseSpeed;

  if (elapsed <= ramps[0].time) return ramps[0].speed;
  for (let i = 0; i < ramps.length - 1; i++) {
    const k0 = ramps[i];
    const k1 = ramps[i + 1];
    if (elapsed <= k1.time) {
      const segDur = k1.time - k0.time;
      if (segDur <= 1e-9) return k1.speed;
      return k0.speed + ((k1.speed - k0.speed) * (elapsed - k0.time)) / segDur;
    }
  }
  return ramps[ramps.length - 1].speed;
}

/**
 * Canonical media identity for source-frame matte caching.
 * Splitting, moving, duplicating, trimming, reversing, or speed-changing a clip
 * preserves this identity so cached source-frame masks are reused immediately.
 */
export function resolveMediaIdentity(
  clip: Pick<TimelineClip, "id" | "name" | "filePath" | "url">
): string {
  return clip.filePath || clip.url || clip.id || clip.name || "subject";
}

/**
 * Tracks monotonically increasing request generation tokens per target canvas
 * so stale asynchronous segmentation/seek results are always rejected before
 * mutating the displayed preview canvas.
 */
export class MatteRequestTracker {
  private seq = 0;
  private readonly latestByCanvas = new WeakMap<
    HTMLCanvasElement,
    { requestId: number; clipKey: string; sourceTimeSec: number }
  >();

  beginRequest(
    canvas: HTMLCanvasElement,
    clipKey: string,
    sourceTimeSec = 0
  ): {
    requestId: number;
    clipChanged: boolean;
  } {
    const requestId = ++this.seq;
    const prev = this.latestByCanvas.get(canvas);
    const clipChanged = prev !== undefined && prev.clipKey !== clipKey;
    this.latestByCanvas.set(canvas, { requestId, clipKey, sourceTimeSec });
    return { requestId, clipChanged };
  }

  isCurrent(canvas: HTMLCanvasElement, requestId: number): boolean {
    return this.latestByCanvas.get(canvas)?.requestId === requestId;
  }

  getLatestRequest(
    canvas: HTMLCanvasElement
  ): { requestId: number; clipKey: string; sourceTimeSec: number } | undefined {
    return this.latestByCanvas.get(canvas);
  }
}

export function clearCanvasTransparent(canvas: HTMLCanvasElement): void {
  const gl = canvas.getContext("webgl2") as WebGL2RenderingContext | null;
  if (gl && typeof gl.clear === "function") {
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return;
  }
  const ctx = canvas.getContext("2d");
  if (ctx && typeof ctx.clearRect === "function") {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }
}
