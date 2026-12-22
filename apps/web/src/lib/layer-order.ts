/**
 * Shared compositing order for live preview (VideoPlayer CSS z-index) and
 * export (UnifiedWebGLCompositor draw order).
 *
 * Contract, bottom to top:
 *   1. background band: background scenes (`sceneConfig.mode === "background"`) and
 *      background-category effects that are not themselves scoped to the background
 *   2. main band: visual media, stage grids, cutouts, foreground scenes, effects and
 *      elements, interleaved by track order (`trackOrderIds[0]` is the top track)
 *   3. text band: text overlays, ordered by track
 *   4. caption band: caption clips and caption cues, ordered by track
 *
 * Preview turns `resolveLayerZIndex` into CSS z-index; export sorts with
 * `sortLayersForComposite`, which orders by the same number.
 */

export type CompositeLayerKind =
  | "visual"
  | "stage"
  | "scene"
  | "effect"
  | "element"
  | "text"
  | "caption";

export type CompositeBand = "background" | "main" | "text" | "caption";

export interface LayerOrderInput {
  kind: CompositeLayerKind;
  trackId: string;
  start: number;
  /** True for background scenes / background-category effects. Only read for scene and effect kinds. */
  isBackground?: boolean;
  /** Extra z inside the band, e.g. +1 for the incoming clip of a dual-clip transition. */
  boost?: number;
}

/** Fallback track z when a track is missing from `trackOrderIds` (matches getTrackZIndex). */
const MAIN_BASE = 10;
const TRACK_STEP = 3;
const BACKGROUND_BASE = 2;
const BACKGROUND_MAX = 9;

const KIND_TIEBREAK: Record<CompositeLayerKind, number> = {
  visual: 0,
  stage: 1,
  scene: 2,
  element: 3,
  effect: 4,
  text: 5,
  caption: 6,
};

export function classifyLayerBand(input: Pick<LayerOrderInput, "kind" | "isBackground">): CompositeBand {
  switch (input.kind) {
    case "text":
      return "text";
    case "caption":
      return "caption";
    case "scene":
    case "effect":
      return input.isBackground ? "background" : "main";
    case "visual":
    case "stage":
    case "element":
      return "main";
    default: {
      const exhaustive: never = input.kind;
      return exhaustive;
    }
  }
}

/** Track z inside the main band: top track (index 0) gets the highest value. */
export function trackZ(trackId: string, trackOrderIds: readonly string[] | undefined, fallback: number): number {
  if (!trackOrderIds || trackOrderIds.length === 0) return fallback;
  const idx = trackOrderIds.indexOf(trackId);
  if (idx < 0) return fallback;
  return MAIN_BASE + Math.max(0, trackOrderIds.length - 1 - idx) * TRACK_STEP;
}

/** Lowest z of the text band: above every main-band value for this track count. */
export function textBandBase(trackOrderIds: readonly string[] | undefined): number {
  const n = Math.max(1, trackOrderIds?.length ?? 1);
  return MAIN_BASE + n * TRACK_STEP + 3;
}

export function captionBandBase(trackOrderIds: readonly string[] | undefined): number {
  const n = Math.max(1, trackOrderIds?.length ?? 1);
  return textBandBase(trackOrderIds) + n * TRACK_STEP + 3;
}

/**
 * Single z-index for one layer. `fallbackIndex` keeps a deterministic order
 * for layers whose track is not in `trackOrderIds`.
 */
export function resolveLayerZIndex(
  input: LayerOrderInput,
  trackOrderIds: readonly string[] | undefined,
  fallbackIndex = 0
): number {
  const band = classifyLayerBand(input);
  const boost = input.boost ?? 0;
  const tz = trackZ(input.trackId, trackOrderIds, MAIN_BASE + fallbackIndex);
  switch (band) {
    case "background": {
      const rank = Math.floor((tz - MAIN_BASE) / TRACK_STEP);
      return Math.min(BACKGROUND_MAX, BACKGROUND_BASE + Math.max(0, rank));
    }
    case "main":
      return tz + boost;
    case "text":
      return textBandBase(trackOrderIds) + (tz - MAIN_BASE) + boost;
    case "caption":
      return captionBandBase(trackOrderIds) + (tz - MAIN_BASE) + boost;
    default: {
      const exhaustive: never = band;
      return exhaustive;
    }
  }
}

/**
 * Stable bottom-to-top sort. Ties on z break by kind (media below the
 * effects that process it), then start time, then input order.
 */
export function sortLayersForComposite<T>(
  items: readonly T[],
  getInput: (item: T) => LayerOrderInput,
  trackOrderIds: readonly string[] | undefined
): T[] {
  const decorated = items.map((item, index) => {
    const input = getInput(item);
    return { item, index, input, z: resolveLayerZIndex(input, trackOrderIds, index) };
  });
  decorated.sort((a, b) => {
    if (a.z !== b.z) return a.z - b.z;
    const ka = KIND_TIEBREAK[a.input.kind];
    const kb = KIND_TIEBREAK[b.input.kind];
    if (ka !== kb) return ka - kb;
    if (a.input.start !== b.input.start) return a.input.start - b.input.start;
    return a.index - b.index;
  });
  return decorated.map((d) => d.item);
}

/** Shape of a clip as far as background classification needs it. */
export interface BackgroundClassifiable {
  type?: string;
  sceneConfig?: { mode?: string } | null;
  effectConfig?: { category?: string; applyTo?: string } | null;
}

/**
 * Background scenes and background-category effects render behind media.
 * A background effect scoped with `applyTo: "background"` instead sits at its
 * track position and is masked to the background region of the layers below.
 */
export function isBackgroundLayerClip(clip: BackgroundClassifiable): boolean {
  if (clip.type === "scene") return clip.sceneConfig?.mode === "background";
  if (clip.effectConfig?.category === "backgrounds") {
    return clip.effectConfig.applyTo !== "background";
  }
  return false;
}

/**
 * Track ids that hold Scene nodes. They must be part of the editor's track order:
 * a track missing from `trackOrderIds` composites below every video track.
 */
export function sceneTrackIds(clips: readonly { type?: string; trackId: string }[]): string[] {
  const ownedElsewhere = /^(v|a|fx|text|caption)|^(grid|layout|stage)$/;
  const ids = clips
    .filter((c) => c.type === "scene" && !ownedElsewhere.test(c.trackId))
    .map((c) => c.trackId);
  return Array.from(new Set(ids)).sort();
}
