import type { TimelineClip, TimelineTrack } from "@/types/editor";

export type DuckRole = "off" | "anchor" | "follower";

/**
 * Computes the linear volume multiplier (0..1) for a track at `time`
 * based on OpenChatCut-style track auto-ducking roles:
 * - `anchor` tracks represent primary speech/dialogue.
 * - `follower` tracks smoothly duck by `duckDb` whenever any non-muted `anchor`
 *   track has an active clip at `time` (with 0.18s smooth attack/release ramp).
 */
export function computeTrackDuckMultiplier(params: {
  trackId: string;
  time: number;
  clips: readonly TimelineClip[];
  tracks: readonly TimelineTrack[];
  duckDb?: number;
}): number {
  const { trackId, time, clips, tracks, duckDb = 12 } = params;
  const targetTrack = tracks.find((t) => t.id === trackId);
  if (!targetTrack || targetTrack.duckRole !== "follower") return 1.0;

  const anchorTrackIds = new Set(
    tracks
      .filter((t) => t.duckRole === "anchor" && !t.muted)
      .map((t) => t.id)
  );
  if (anchorTrackIds.size === 0) return 1.0;

  const rampSec = 0.18;
  let maxOverlap = 0;

  for (const clip of clips) {
    if (!anchorTrackIds.has(clip.trackId) || clip.disabled || clip.muted) continue;
    const start = clip.start;
    const end = clip.start + clip.duration;
    if (time < start - rampSec || time > end + rampSec) continue;

    if (time >= start && time <= end) {
      maxOverlap = 1;
      break;
    }
    const dist = time < start ? start - time : time - end;
    const rampWeight = Math.max(0, 1 - dist / rampSec);
    if (rampWeight > maxOverlap) maxOverlap = rampWeight;
  }

  if (maxOverlap <= 0) return 1.0;
  const targetGain = Math.pow(10, -Math.abs(duckDb) / 20);
  return 1 - maxOverlap * (1 - targetGain);
}

/**
 * Estimates a clean volume multiplier (0.1..2.0) to normalize a clip's peak
 * toward a target dBFS ceiling (e.g. -3 dBFS / -14 LUFS broadcast headroom).
 */
export function computeNormalizedVolume(
  peaks: readonly number[],
  targetPeakLinear = 0.72
): number {
  if (!peaks || peaks.length === 0) return 1.0;
  let maxPeak = 0;
  for (const p of peaks) {
    if (p > maxPeak) maxPeak = p;
  }
  if (maxPeak <= 0.01) return 1.0;
  const ratio = targetPeakLinear / maxPeak;
  return Number(Math.max(0.15, Math.min(2.0, ratio)).toFixed(2));
}

/**
 * Computes the linear fade-in / fade-out envelope multiplier (0..1) for a clip at `time`.
 */
export function computeClipFadeMultiplier(
  clip: Pick<TimelineClip, "start" | "duration" | "audioFadeIn" | "audioFadeOut">,
  time: number
): number {
  const duration = Math.max(0.01, clip.duration);
  const rel = time - clip.start;
  if (rel <= 0 || rel >= duration) return 1.0;

  let mult = 1.0;
  const fadeIn = Math.max(0, Math.min(duration, clip.audioFadeIn ?? 0));
  if (fadeIn > 0 && rel < fadeIn) {
    mult = Math.min(mult, rel / fadeIn);
  }

  const fadeOut = Math.max(0, Math.min(duration, clip.audioFadeOut ?? 0));
  if (fadeOut > 0 && rel > duration - fadeOut) {
    mult = Math.min(mult, (duration - rel) / fadeOut);
  }

  return Math.max(0, Math.min(1, mult));
}
