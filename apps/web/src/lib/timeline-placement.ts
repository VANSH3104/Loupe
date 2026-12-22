import type { TimelineClip, TimelineTrack } from "../types/editor";

export type TimelineTrackKind = TimelineTrack["type"];

const OVERLAP_EPSILON = 1e-4;
const MIN_CLIP_DURATION = 0.05;

/**
 * Maps any timeline node type to its designated timeline layer kind.
 */
export function getTrackKindForClipType(
  clipType?: TimelineClip["type"] | string
): TimelineTrackKind {
  switch (clipType) {
    case "caption":
      return "caption";
    case "text":
      return "text";
    case "effect":
      return "effect";
    case "audio":
      return "audio";
    default:
      return "video";
  }
}

/**
 * Infers a track's layer kind from its explicit type or canonical ID prefix.
 */
export function inferTrackKind(
  track: Pick<TimelineTrack, "id"> & { type?: TimelineTrackKind | string }
): TimelineTrackKind {
  if (
    track.type === "caption" ||
    track.type === "text" ||
    track.type === "effect" ||
    track.type === "audio" ||
    track.type === "video"
  ) {
    return track.type;
  }
  const id = track.id || "";
  if (id.startsWith("caption")) return "caption";
  if (id.startsWith("fx")) return "effect";
  if (id.startsWith("text")) return "text";
  if (/^a\d+$/.test(id) || id === "new-audio") return "audio";
  return "video";
}

export function isTrackCompatibleWithNodeType(
  track: Pick<TimelineTrack, "id"> & { type?: TimelineTrackKind | string },
  nodeType?: TimelineClip["type"] | string
): boolean {
  return inferTrackKind(track) === getTrackKindForClipType(nodeType);
}

export function getDefaultTrackIdForKind(kind: TimelineTrackKind): string {
  switch (kind) {
    case "caption":
      return "captions1";
    case "text":
      return "text1";
    case "effect":
      return "fx1";
    case "audio":
      return "a1";
    case "video":
    default:
      return "v1";
  }
}

function getTrackPrefixForKind(kind: TimelineTrackKind): string {
  switch (kind) {
    case "caption":
      return "captions";
    case "text":
      return "text";
    case "effect":
      return "fx";
    case "audio":
      return "a";
    case "video":
    default:
      return "v";
  }
}

function getTrackNumber(trackId: string): number {
  const match = trackId.match(/\d+/);
  return match ? parseInt(match[0], 10) : 1;
}

/**
 * Allocates the next numbered track ID for a given layer kind (e.g. fx1 -> fx2, text1 -> text2).
 */
export function getNextTrackIdForKind(
  kind: TimelineTrackKind,
  existingTrackIds: Iterable<string>
): string {
  const prefix = getTrackPrefixForKind(kind);
  let maxNum = 0;
  for (const id of existingTrackIds) {
    if (inferTrackKind({ id }) === kind) {
      const n = getTrackNumber(id);
      if (Number.isFinite(n) && n > maxNum) {
        maxNum = n;
      }
    }
  }
  return `${prefix}${Math.max(1, maxNum + 1)}`;
}

/**
 * Resolves a valid track ID for a node, guaranteeing the node stays in its
 * designated layer and is never placed into an unrelated track type.
 */
export function resolveCompatibleTrackId(options: {
  nodeType?: TimelineClip["type"] | string;
  preferredTrackId?: string;
  fallbackTrackId?: string;
  tracks: Array<Pick<TimelineTrack, "id"> & { type?: TimelineTrackKind | string }>;
}): string {
  const { nodeType, preferredTrackId, fallbackTrackId, tracks } = options;
  const requiredKind = getTrackKindForClipType(nodeType);

  const isCompatibleId = (candidateId?: string): candidateId is string => {
    if (!candidateId) return false;
    const existing = tracks.find((t) => t.id === candidateId);
    if (existing) {
      return inferTrackKind(existing) === requiredKind;
    }
    return inferTrackKind({ id: candidateId }) === requiredKind;
  };

  if (isCompatibleId(preferredTrackId)) {
    return preferredTrackId;
  }
  if (isCompatibleId(fallbackTrackId)) {
    return fallbackTrackId;
  }

  const firstMatching = tracks.find((t) => inferTrackKind(t) === requiredKind);
  if (firstMatching) {
    return firstMatching.id;
  }

  return getDefaultTrackIdForKind(requiredKind);
}

export function rangesOverlap(
  aStart: number,
  aDuration: number,
  bStart: number,
  bDuration: number,
  epsilon: number = OVERLAP_EPSILON
): boolean {
  const aEnd = aStart + Math.max(0, aDuration);
  const bEnd = bStart + Math.max(0, bDuration);
  return aStart < bEnd - epsilon && aEnd > bStart + epsilon;
}

function roundTime(value: number): number {
  return Number(Math.max(0, value).toFixed(3));
}

function findForwardFreeStart(
  trackClips: ReadonlyArray<Pick<TimelineClip, "start" | "duration">>,
  desiredStart: number,
  duration: number
): number {
  let candidate = Math.max(0, desiredStart);
  for (const clip of trackClips) {
    if (rangesOverlap(candidate, duration, clip.start, clip.duration)) {
      candidate = Math.max(candidate, clip.start + clip.duration);
    }
  }
  return roundTime(candidate);
}

function findBackwardFreeStart(
  trackClips: ReadonlyArray<Pick<TimelineClip, "start" | "duration">>,
  desiredStart: number,
  duration: number
): number | null {
  let candidate = Math.max(0, desiredStart);
  for (let i = trackClips.length - 1; i >= 0; i--) {
    const clip = trackClips[i];
    if (rangesOverlap(candidate, duration, clip.start, clip.duration)) {
      candidate = clip.start - duration;
      if (candidate < -OVERLAP_EPSILON) {
        return null;
      }
      candidate = Math.max(0, candidate);
    }
  }
  return roundTime(candidate);
}

/**
 * Finds a non-overlapping start time on `trackId` for a clip of `duration`.
 * - `"next"` (default for new drops/creations): returns `desiredStart` if free,
 *   otherwise the next available position at or after `desiredStart`.
 * - `"nearest"` (for interactive dragging): returns the closest free slot to
 *   `desiredStart`, preferring forward on ties.
 */
export function findNonOverlappingStart(options: {
  clips: ReadonlyArray<Pick<TimelineClip, "id" | "trackId" | "start" | "duration">>;
  trackId: string;
  desiredStart: number;
  duration: number;
  excludeIds?: ReadonlySet<string> | ReadonlyArray<string>;
  direction?: "next" | "nearest";
}): number {
  const {
    clips,
    trackId,
    desiredStart,
    duration,
    excludeIds,
    direction = "next",
  } = options;

  const excluded =
    excludeIds instanceof Set
      ? excludeIds
      : new Set(excludeIds ?? []);

  const safeDesired = Number.isFinite(desiredStart) ? Math.max(0, desiredStart) : 0;
  const safeDuration = Number.isFinite(duration)
    ? Math.max(MIN_CLIP_DURATION, duration)
    : MIN_CLIP_DURATION;

  const trackClips = clips
    .filter((c) => c.trackId === trackId && !excluded.has(c.id))
    .slice()
    .sort((a, b) => a.start - b.start);

  const hasInitialConflict = trackClips.some((c) =>
    rangesOverlap(safeDesired, safeDuration, c.start, c.duration)
  );
  if (!hasInitialConflict) {
    return roundTime(safeDesired);
  }

  const forward = findForwardFreeStart(trackClips, safeDesired, safeDuration);
  if (direction === "next") {
    return forward;
  }

  const backward = findBackwardFreeStart(trackClips, safeDesired, safeDuration);
  if (backward === null) {
    return forward;
  }

  const forwardDist = Math.abs(forward - safeDesired);
  const backwardDist = Math.abs(safeDesired - backward);
  return backwardDist < forwardDist ? backward : forward;
}

/**
 * Resolves a non-overlapping `(trackId, start)` placement by keeping the exact
 * `desiredStart` and stacking onto another track of the SAME layer kind (or
 * allocating a new same-kind track like `fx2`, `text2`, `v2`) when the target
 * track is occupied at `[desiredStart, desiredStart + duration]`.
 */
export function resolveNonOverlappingTrackAndStart(options: {
  clips: ReadonlyArray<Pick<TimelineClip, "id" | "trackId" | "start" | "duration">>;
  tracks: Array<Pick<TimelineTrack, "id"> & { type?: TimelineTrackKind | string }>;
  nodeType?: TimelineClip["type"] | string;
  preferredTrackId?: string;
  fallbackTrackId?: string;
  desiredStart: number;
  duration: number;
  excludeIds?: ReadonlySet<string> | ReadonlyArray<string>;
}): { trackId: string; start: number } {
  const {
    clips,
    tracks,
    nodeType,
    preferredTrackId,
    fallbackTrackId,
    desiredStart,
    duration,
    excludeIds,
  } = options;

  const excluded =
    excludeIds instanceof Set ? excludeIds : new Set(excludeIds ?? []);
  const safeStart = roundTime(Number.isFinite(desiredStart) ? desiredStart : 0);
  const safeDuration = Number.isFinite(duration)
    ? Math.max(MIN_CLIP_DURATION, duration)
    : MIN_CLIP_DURATION;

  const requiredKind = getTrackKindForClipType(nodeType);
  const primaryTrackId = resolveCompatibleTrackId({
    nodeType,
    preferredTrackId,
    fallbackTrackId,
    tracks,
  });

  const isTrackFree = (candidateTrackId: string): boolean => {
    return !clips.some(
      (c) =>
        c.trackId === candidateTrackId &&
        !excluded.has(c.id) &&
        rangesOverlap(safeStart, safeDuration, c.start, c.duration)
    );
  };

  if (isTrackFree(primaryTrackId)) {
    return { trackId: primaryTrackId, start: safeStart };
  }

  // Collect all known tracks of the same layer kind (from `tracks` and `clips`)
  const sameKindTrackIds = new Set<string>([primaryTrackId]);
  for (const t of tracks) {
    if (inferTrackKind(t) === requiredKind) {
      sameKindTrackIds.add(t.id);
    }
  }
  for (const c of clips) {
    if (c.trackId && inferTrackKind({ id: c.trackId }) === requiredKind) {
      sameKindTrackIds.add(c.trackId);
    }
  }

  const orderedCandidates = Array.from(sameKindTrackIds)
    .filter((id) => id !== primaryTrackId)
    .sort((a, b) => getTrackNumber(a) - getTrackNumber(b));

  for (const candidateId of orderedCandidates) {
    if (isTrackFree(candidateId)) {
      return { trackId: candidateId, start: safeStart };
    }
  }

  const nextTrackId = getNextTrackIdForKind(requiredKind, sameKindTrackIds);
  return { trackId: nextTrackId, start: safeStart };
}

/**
 * Resolves a drag-move for one or more selected clips, preserving every clip's
 * node type and designated layer while stacking onto a same-type track if
 * the target time range is already occupied.
 */
export function resolveClipGroupMove(options: {
  clips: ReadonlyArray<TimelineClip>;
  tracks: Array<Pick<TimelineTrack, "id"> & { type?: TimelineTrackKind | string }>;
  movingClips: ReadonlyArray<TimelineClip>;
  initialStarts: ReadonlyMap<string, number>;
  primaryClipId: string;
  deltaSec: number;
  hoveredTrackId?: string;
}): Array<{ id: string; updates: Partial<TimelineClip> }> {
  const {
    clips,
    tracks,
    movingClips,
    initialStarts,
    primaryClipId,
    deltaSec,
    hoveredTrackId,
  } = options;

  const dragIds = new Set(movingClips.map((c) => c.id));
  const stationaryClips = clips.filter((c) => !dragIds.has(c.id));
  const placedClips: Array<Pick<TimelineClip, "id" | "trackId" | "start" | "duration">> = [
    ...stationaryClips,
  ];

  // Resolve primary clip first so secondary clips in a multi-select group avoid it too.
  const orderedMoving = [
    ...movingClips.filter((c) => c.id === primaryClipId),
    ...movingClips.filter((c) => c.id !== primaryClipId),
  ];

  const updatesById = new Map<string, Partial<TimelineClip>>();

  for (const clip of orderedMoving) {
    const origStart = initialStarts.get(clip.id) ?? clip.start;
    const desiredStart = Math.max(0, origStart + deltaSec);
    const preferredTrack =
      clip.id === primaryClipId ? hoveredTrackId : clip.trackId;

    const resolved = resolveNonOverlappingTrackAndStart({
      clips: placedClips,
      tracks,
      nodeType: clip.type === "adjustment" && clip.effectConfig ? "effect" : clip.type,
      preferredTrackId: preferredTrack,
      fallbackTrackId: clip.trackId,
      desiredStart,
      duration: clip.duration,
    });

    placedClips.push({
      id: clip.id,
      trackId: resolved.trackId,
      start: resolved.start,
      duration: clip.duration,
    });

    updatesById.set(clip.id, {
      start: resolved.start,
      trackId: resolved.trackId,
    });
  }

  return movingClips.map((c) => ({
    id: c.id,
    updates: updatesById.get(c.id) ?? { start: c.start },
  }));
}
