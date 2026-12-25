import type { TimelineClip } from "@/types/editor";

const GAP_EPSILON_SEC = 0.01;

function isMediaTrackId(trackId: string): boolean {
  return trackId.startsWith("v") || trackId.startsWith("a");
}

function resolveTargetTracks(clips: TimelineClip[], targetTrackId?: string): Set<string> {
  if (targetTrackId) return new Set([targetTrackId]);
  const tracks = new Set<string>();
  for (const clip of clips) {
    if (isMediaTrackId(clip.trackId)) tracks.add(clip.trackId);
  }
  return tracks;
}

/**
 * Returns true if any target track has a leading gap before its first clip
 * or a gap between consecutive clips larger than GAP_EPSILON_SEC.
 */
export function hasTimelineGaps(clips: TimelineClip[], targetTrackId?: string): boolean {
  const targetTracks = resolveTargetTracks(clips, targetTrackId);
  for (const trackId of targetTracks) {
    const trackClips = clips
      .filter((c) => c.trackId === trackId)
      .sort((a, b) => a.start - b.start);
    let cursor = 0;
    for (const clip of trackClips) {
      if (clip.start - cursor > GAP_EPSILON_SEC) return true;
      cursor = Math.max(cursor, clip.start + clip.duration);
    }
  }
  return false;
}

/**
 * Packs clips on the target track(s) tightly from t = 0 so leading and
 * inter-clip gaps are closed, keeping linked audio/video clips aligned.
 */
export function closeTimelineGaps(
  clips: TimelineClip[],
  targetTrackId?: string
): { clips: TimelineClip[]; movedCount: number } {
  const targetTracks = resolveTargetTracks(clips, targetTrackId);
  const nextStarts = new Map<string, number>();
  const deltaByClipId = new Map<string, number>();

  for (const trackId of targetTracks) {
    const trackClips = clips
      .filter((c) => c.trackId === trackId)
      .sort((a, b) => a.start - b.start);
    let cursor = 0;
    for (const clip of trackClips) {
      const packedStart = Number(cursor.toFixed(3));
      const delta = packedStart - clip.start;
      if (Math.abs(delta) > GAP_EPSILON_SEC) {
        nextStarts.set(clip.id, packedStart);
        deltaByClipId.set(clip.id, delta);
      }
      cursor = packedStart + clip.duration;
    }
  }

  if (nextStarts.size === 0) {
    return { clips, movedCount: 0 };
  }

  // Keep linked clips on non-target tracks aligned by applying the same delta.
  for (const clip of clips) {
    if (nextStarts.has(clip.id)) continue;
    const linkedDelta =
      (clip.linkedClipId ? deltaByClipId.get(clip.linkedClipId) : undefined) ??
      clips.find((other) => other.linkedClipId === clip.id && deltaByClipId.has(other.id))
        ?.id;
    if (typeof linkedDelta === "number") {
      nextStarts.set(clip.id, Math.max(0, Number((clip.start + linkedDelta).toFixed(3))));
    } else if (typeof linkedDelta === "string") {
      const d = deltaByClipId.get(linkedDelta) ?? 0;
      nextStarts.set(clip.id, Math.max(0, Number((clip.start + d).toFixed(3))));
    }
  }

  const updated = clips.map((clip) => {
    const nextStart = nextStarts.get(clip.id);
    if (nextStart === undefined) return clip;
    return { ...clip, start: nextStart };
  });

  return { clips: updated, movedCount: nextStarts.size };
}
