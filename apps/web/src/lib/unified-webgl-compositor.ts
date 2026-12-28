/**
 * Unified WebGL2 FramePlan & Compositor
 *
 * Single source of truth for timeline frame planning and GPU compositing
 * shared between live preview and export so what you see is what you render.
 */

import type {
  ClipColorGrade as ColorGrade,
  GlTransitionId,
  StageSlot,
  TimelineClip,
} from "@/types/editor";
import {
  disposeGlTransitionCanvas,
  disposeGlTransitionContext,
  getGlTransition,
  registerCustomGlTransition,
  renderGlTransitionInContext,
  renderGlTransitionToCanvas,
} from "@/lib/gl-transitions";
import {
  drawExportElementLayers,
  elementMediaKey,
  type ExportElementLayer,
} from "@/lib/export-element-layers";
import { defaultClipTransform } from "@/types/editor";
import {
  evaluateEasing,
  evaluateMotionAtTime,
  evaluateTransformKeyframes,
  getCustomMotionPreset,
  getCutMotionForClip,
  isAdjacentCut,
  isDualClipTransition,
  isDualTransition,
  type EasingType,
  type MotionEvaluation,
} from "@/lib/motion-engine";
import {
  compileCodeClip,
  DEFAULT_FRAGMENT_SHADER,
  disposeShaderCanvas,
  isGlslShaderCode,
  isTexImageReady,
  renderShaderToCanvas,
} from "@/lib/webgl-shader-pass";
import { computeEffectClipCssFilter } from "@/lib/video-effects-registry";
import {
  isBackgroundLayerClip,
  sortLayersForComposite,
  type CompositeLayerKind,
  type LayerOrderInput,
} from "@/lib/layer-order";
import { evaluateTextAnimation } from "@/lib/text-animations";
import { evaluateCustomTextEffect } from "@/lib/text-effect-runner";
import {
  buildCaptionWordRuns,
  drawCaptionLayout,
  layoutCaptionWords,
  resolveCaptionStyle,
  resolveTextStyle,
} from "@/lib/text-style-resolver";
import { getCaptionPresetById } from "@/lib/caption-presets-registry";
import { getRefinedMatteFrame } from "@/lib/subject-segmentation";
import { compute_slot_draw_rect, readSlotContent } from "@/lib/stage-presets";
import {
  CAPTION_STYLE_PRESETS,
  getActiveCaptionAtTime,
  type CaptionCue,
  type CaptionStyleId,
} from "@/lib/captions-engine";
import {
  compositeSceneLayer,
  drawSceneFrame,
  sceneBlendMode,
  SCENE_REFERENCE_SHORT_SIDE,
} from "@/lib/scene/scene-draw";

export function mergeColorGrades(baseCg?: any, adjCg?: any) {
  if (!adjCg || adjCg.enabled === false) return baseCg;
  if (!baseCg || baseCg.enabled === false) return adjCg;

  return {
    ...baseCg,
    ...adjCg,
    presetName: adjCg.presetName !== undefined ? adjCg.presetName : baseCg.presetName,
    exposure: (baseCg.exposure || 0) + (adjCg.exposure || 0),
    brightness: (baseCg.brightness || 0) + (adjCg.brightness || 0),
    contrast: (baseCg.contrast || 0) + (adjCg.contrast || 0),
    highlights: (baseCg.highlights || 0) + (adjCg.highlights || 0),
    shadows: (baseCg.shadows || 0) + (adjCg.shadows || 0),
    temperature: (baseCg.temperature || 0) + (adjCg.temperature || 0),
    tint: (baseCg.tint || 0) + (adjCg.tint || 0),
    saturation: (baseCg.saturation || 0) + (adjCg.saturation || 0),
    vibrance: (baseCg.vibrance || 0) + (adjCg.vibrance || 0),
    gamma: (baseCg.gamma || 1.0) * (adjCg.gamma || 1.0),
    lift: {
      x: (baseCg.lift?.x || 0) + (adjCg.lift?.x || 0),
      y: (baseCg.lift?.y || 0) + (adjCg.lift?.y || 0),
      luma: (baseCg.lift?.luma || 0) + (adjCg.lift?.luma || 0),
    },
    gammaWheel: {
      x: (baseCg.gammaWheel?.x || 0) + (adjCg.gammaWheel?.x || 0),
      y: (baseCg.gammaWheel?.y || 0) + (adjCg.gammaWheel?.y || 0),
      luma: (baseCg.gammaWheel?.luma || 0) + (adjCg.gammaWheel?.luma || 0),
    },
    gain: {
      x: (baseCg.gain?.x || 0) + (adjCg.gain?.x || 0),
      y: (baseCg.gain?.y || 0) + (adjCg.gain?.y || 0),
      luma: (baseCg.gain?.luma || 0) + (adjCg.gain?.luma || 0),
    },
    offset: {
      x: (baseCg.offset?.x || 0) + (adjCg.offset?.x || 0),
      y: (baseCg.offset?.y || 0) + (adjCg.offset?.y || 0),
      luma: (baseCg.offset?.luma || 0) + (adjCg.offset?.luma || 0),
    },
    curves: adjCg.curves !== undefined ? adjCg.curves : baseCg.curves,
    lutName: adjCg.lutName !== undefined ? adjCg.lutName : baseCg.lutName,
    lutIntensity: adjCg.lutIntensity ?? baseCg.lutIntensity,
    enabled: true,
  };
}

export interface UnifiedGradeUniforms {
  brightness: number; // 1.0 = neutral
  contrast: number; // 1.0 = neutral
  saturation: number; // 1.0 = neutral
  exposure: number; // 0.0 = neutral
  temperature: number; // -1..1
  tint: number; // -1..1
  gamma: number; // 1.0 = neutral
}

export interface PlannedClipLayer {
  clip: TimelineClip;
  zIndex: number;
  posX: number;
  posY: number;
  scaleX: number;
  scaleY: number;
  rotationDeg: number;
  opacity: number;
  crop: { top: number; right: number; bottom: number; left: number };
  flipH: boolean;
  flipV: boolean;
  clipPath?: string;
  grade: UnifiedGradeUniforms;
  motion: MotionEvaluation | null;
  /** CSS mix-blend-mode of the clip transform; "normal" when unset. */
  blendMode?: string;
  /** Corner radius in percent of the (stage-sized) media box, like CSS `border-radius: N%`. */
  cornerRadius?: number;
  /** Stage layers only: scene clips drawn inside a slot cell, keyed by slot id. */
  slotScenes?: Record<string, TimelineClip>;
  /** +1 for the incoming clip of a dual-clip transition so it draws above the outgoing one. */
  zBoost: number;
}

export interface PlannedEffectLayer {
  clip: TimelineClip;
  localTime: number;
  amountNorm: number;
  zIndex: number;
}

/**
 * One entry of the bottom-to-top draw list. Preview and export share the
 * ordering through `sortLayersForComposite` (see layer-order.ts).
 */
export type PlannedRenderItem =
  | { kind: "visual"; layer: PlannedClipLayer }
  | { kind: "stage"; layer: PlannedClipLayer }
  | { kind: "scene"; layer: PlannedClipLayer; background: boolean }
  | {
      kind: "effect";
      fx: PlannedEffectLayer;
      background: boolean;
      /** Visual layers drawn before this effect, bottom to top. Scoped masks come from these. */
      targets: PlannedClipLayer[];
    }
  | {
      /** GLSL cut: both layers are drawn offscreen and blended by `glsl`. */
      kind: "transition";
      from: PlannedClipLayer;
      to: PlannedClipLayer;
      glsl: GlTransitionId;
      progress: number;
      intensity?: number;
      mode?: number;
      outlineColor?: string;
      outlineWidth?: number;
    }
  | { kind: "text"; clip: TimelineClip }
  | { kind: "caption"; clip: TimelineClip };

export interface UnifiedFramePlan {
  timeSec: number;
  visualLayers: PlannedClipLayer[];
  effectLayers: PlannedEffectLayer[];
  textLayers: TimelineClip[];
  /** CreativeElement overlays active at `timeSec` (export-owned, additive; z-ordered). */
  elementLayers?: ExportElementLayer[];
  /** Every layer above, in draw order (background, main by track, text, captions). */
  renderList: PlannedRenderItem[];
}

function visualKind(clip: TimelineClip): "visual" | "stage" | "scene" {
  if (clip.type === "stage" && (clip.stageSlots?.length ?? 0) > 0) return "stage";
  if (clip.type === "scene" && clip.sceneConfig) return "scene";
  return "visual";
}

function renderItemOrderInput(item: PlannedRenderItem): LayerOrderInput {
  switch (item.kind) {
    case "visual":
    case "stage":
      return {
        kind: item.kind,
        trackId: item.layer.clip.trackId,
        start: item.layer.clip.start,
        boost: item.layer.zBoost,
      };
    case "scene":
      return {
        kind: "scene",
        trackId: item.layer.clip.trackId,
        start: item.layer.clip.start,
        isBackground: item.background,
      };
    case "effect":
      return {
        kind: "effect",
        trackId: item.fx.clip.trackId,
        start: item.fx.clip.start,
        isBackground: item.background,
      };
    case "transition":
      return { kind: "visual", trackId: item.to.clip.trackId, start: item.to.clip.start };
    case "text":
    case "caption":
      return { kind: item.kind, trackId: item.clip.trackId, start: item.clip.start };
    default: {
      const exhaustive: never = item;
      return exhaustive;
    }
  }
}

/** Sorts render items bottom to top and attaches effect targets. */
export function buildRenderList(
  visualLayers: readonly PlannedClipLayer[],
  effectLayers: readonly PlannedEffectLayer[],
  textLayers: readonly TimelineClip[],
  trackOrderIds?: readonly string[],
  timeSec?: number
): PlannedRenderItem[] {
  const items: PlannedRenderItem[] = [];
  const blended = new Set<PlannedClipLayer>();
  if (timeSec !== undefined) {
    for (const to of visualLayers) {
      const cut = glslCutAt(to, visualLayers, timeSec);
      if (!cut) continue;
      blended.add(cut.from).add(to);
      items.push({ kind: "transition", to, ...cut });
    }
  }
  for (const layer of visualLayers) {
    if (blended.has(layer)) continue;
    const kind = visualKind(layer.clip);
    if (kind === "scene") {
      items.push({ kind, layer, background: isBackgroundLayerClip(layer.clip) });
    } else {
      items.push({ kind, layer });
    }
  }
  for (const fx of effectLayers) {
    items.push({ kind: "effect", fx, background: isBackgroundLayerClip(fx.clip), targets: [] });
  }
  for (const clip of textLayers) {
    items.push({ kind: clip.type === "caption" ? "caption" : "text", clip });
  }
  const sorted = sortLayersForComposite(items, renderItemOrderInput, trackOrderIds);
  const below: PlannedClipLayer[] = [];
  for (const item of sorted) {
    if (item.kind === "visual") below.push(item.layer);
    else if (item.kind === "transition") below.push(item.from, item.to);
    else if (item.kind === "effect" && !item.background) item.targets = [...below];
  }
  return sorted;
}

export type { CompositeLayerKind };

function isGlslMotionTransition(mt: TimelineClip["motionTransition"] | undefined): boolean {
  if (!mt) return false;
  if (mt.glsl) return true;
  if (!mt.presetId) return false;
  const custom = getCustomMotionPreset(mt.presetId);
  return Boolean(custom?.glsl || custom?.glslBody);
}

/** Half-length of a cut transition: never past the middle of either clip. */
function cutSpan(from: TimelineClip, to: TimelineClip): number {
  const half = Math.max(0.2, to.motionTransition?.duration || 1.5) / 2;
  return Math.min(half, from.duration / 2, to.duration / 2);
}

const VALID_GLSL_EASINGS: ReadonlySet<string> = new Set([
  "linear",
  "ease-in",
  "ease-out",
  "ease-in-out",
  "snappy",
  "expo-out",
  "spring",
  "cubic-bezier",
]);

/** The outgoing layer and progress when `to` opens with a GLSL cut that covers `timeSec`. */
function glslCutAt(
  to: PlannedClipLayer,
  layers: readonly PlannedClipLayer[],
  timeSec: number
): {
  from: PlannedClipLayer;
  glsl: GlTransitionId;
  progress: number;
  intensity: number;
  mode: number;
  outlineColor?: string;
  outlineWidth?: number;
} | null {
  const mt = to.clip.motionTransition;
  if (!mt || visualKind(to.clip) !== "visual") return null;
  let glsl: GlTransitionId | undefined = mt.glsl;
  if (!glsl && mt.presetId) {
    const custom = getCustomMotionPreset(mt.presetId);
    if (custom?.glslBody) {
      const targetId = custom.glsl || custom.id;
      if (!getGlTransition(targetId)) {
        try {
          registerCustomGlTransition({ id: targetId, name: custom.name, body: custom.glslBody });
        } catch {
          return null;
        }
      }
      glsl = targetId;
    } else if (custom?.glsl) {
      glsl = custom.glsl;
    }
  }
  if (!glsl) return null;
  const from = layers.find((l) => visualKind(l.clip) === "visual" && isAdjacentCut(l.clip, to.clip));
  if (!from) return null;
  const span = cutSpan(from.clip, to.clip);
  const rawProgress = (timeSec - (to.clip.start - span)) / (2 * span);
  if (rawProgress < 0 || rawProgress >= 1) return null;
  const easing: EasingType =
    mt.easing && VALID_GLSL_EASINGS.has(mt.easing)
      ? (mt.easing as EasingType)
      : "ease-in-out";
  const progress = evaluateEasing(rawProgress, easing, mt.bezier);
  const intensity = typeof mt.intensity === "number" && Number.isFinite(mt.intensity) ? mt.intensity : 1;
  const mode =
    mt.gridMode === "vertical"
      ? 1
      : mt.gridMode === "random"
      ? 2
      : mt.gridMode === "radial"
      ? 3
      : 0;
  return {
    from,
    glsl,
    progress,
    intensity,
    mode,
    ...(mt.outlineColor ? { outlineColor: mt.outlineColor } : {}),
    ...(typeof mt.outlineWidth === "number" ? { outlineWidth: mt.outlineWidth } : {}),
  };
}

/**
 * While a Grid is on screen, media at or below its track (or bound to one of its
 * slots) is seen only through the slots. `trackOrderIds[0]` is the top track.
 */
function isHiddenByStage(
  clip: TimelineClip,
  active: readonly TimelineClip[],
  trackOrderIds: readonly string[] | undefined
): boolean {
  if (clip.type !== "video" && clip.type !== "image") return false;
  const stage = active.find((c) => c.type === "stage" && (c.stageSlots?.length ?? 0) > 0);
  if (!stage) return false;
  if (stage.stageSlots?.some((slot) => slot.trackId === clip.trackId)) return true;
  const stageIdx = trackOrderIds?.indexOf(stage.trackId) ?? -1;
  return stageIdx >= 0 && (trackOrderIds?.indexOf(clip.trackId) ?? -1) >= stageIdx;
}

export function getTrackZIndex(
  trackId: string,
  trackOrderIds?: string[],
  fallback = 10
): number {
  if (!trackOrderIds || trackOrderIds.length === 0) return fallback;
  const idx = trackOrderIds.indexOf(trackId);
  if (idx < 0) return fallback;
  return 10 + Math.max(0, trackOrderIds.length - 1 - idx) * 3;
}

export function computeEnvelope(
  ec: {
    fadeIn?: number;
    fadeOut?: number;
    animateInOut?: boolean;
    entryDuration?: number;
    exitDuration?: number;
  },
  localTime: number,
  duration: number
): number {
  let env = 1;
  const fadeIn = Math.max(0, ec.fadeIn ?? 0);
  const fadeOut = Math.max(0, ec.fadeOut ?? 0);
  if (fadeIn > 0 && localTime < fadeIn) env = Math.min(env, localTime / fadeIn);
  if (fadeOut > 0 && duration - localTime < fadeOut) {
    env = Math.min(env, (duration - localTime) / fadeOut);
  }
  if (ec.animateInOut) {
    const entryDur = Math.max(0.05, ec.entryDuration ?? 0.8);
    const exitDur = Math.max(0.05, ec.exitDuration ?? 0.6);
    if (localTime < entryDur) {
      const t = Math.max(0, Math.min(1, localTime / entryDur));
      env = Math.min(env, 1 - Math.pow(1 - t, 3));
    }
    if (duration - localTime < exitDur) {
      const t = Math.max(0, Math.min(1, (duration - localTime) / exitDur));
      env = Math.min(env, t * t * (3 - 2 * t));
    }
  }
  return Math.max(0, Math.min(1, env));
}

/**
 * Grade as stored on clips. Older projects carry a numeric `gamma` and a
 * `brightness` slider that the current ClipColorGrade schema does not declare.
 */
export type GradeInput = Omit<ColorGrade, "gamma"> & {
  brightness?: number;
  lutIntensity?: number;
  gamma?: number | ColorGrade["gamma"];
};

export function extractGradeUniforms(cg?: GradeInput | null): UnifiedGradeUniforms {
  if (!cg || cg.enabled === false) {
    return {
      brightness: 1,
      contrast: 1,
      saturation: 1,
      exposure: 0,
      temperature: 0,
      tint: 0,
      gamma: 1,
    };
  }
  const intensity =
    typeof cg.lutIntensity === "number" ? Math.max(0, Math.min(100, cg.lutIntensity)) / 100 : 1;
  const exposure = (cg.exposure ?? 0) * intensity;
  const brightness = Math.max(0.1, 1 + ((cg.brightness ?? 0) / 100) * intensity);
  const contrast = Math.max(0.1, 1 + ((cg.contrast ?? 0) / 100) * intensity);
  const saturation = Math.max(0, 1 + ((cg.saturation ?? 0) / 100) * intensity);
  const temperature = Math.max(-1, Math.min(1, ((cg.temperature ?? 0) / 100) * intensity));
  const tint = Math.max(-1, Math.min(1, ((cg.tint ?? 0) / 100) * intensity));
  const gamma =
    typeof cg.gamma === "number" && cg.gamma > 0 ? Math.max(0.2, Math.min(3, cg.gamma)) : 1;
  return { brightness, contrast, saturation, exposure, temperature, tint, gamma };
}

/**
 * Row order of the bytes produced by `enqueuePboReadback` + `drainOldestPboReadback`.
 * "top-down" matches `CanvasRenderingContext2D.getImageData`, so FFmpeg needs no vflip.
 */
export const PBO_READBACK_ROW_ORDER: "top-down" | "bottom-up" = "top-down";

let macrotaskChannel: MessageChannel | null = null;
const macrotaskWaiters: Array<() => void> = [];

/** Yields to the event loop for one task without setTimeout's nested-timer clamp. */
export function yieldMacrotask(): Promise<void> {
  if (typeof MessageChannel === "undefined") {
    return new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
  if (!macrotaskChannel) {
    macrotaskChannel = new MessageChannel();
    macrotaskChannel.port1.onmessage = () => {
      macrotaskWaiters.shift()?.();
    };
  }
  const channel = macrotaskChannel;
  return new Promise<void>((resolve) => {
    macrotaskWaiters.push(resolve);
    channel.port2.postMessage(0);
  });
}

/**
 * Pure frame planner: determines every active visual layer, transition state,
 * color grade, effect, and text overlay at `timeSec`.
 */
/**
 * Camera-motion clips (a url-less `motion_*` node) move the media under them:
 * their `targetClipId` when set, otherwise clips on the same track (or every
 * clip for motion-lane nodes).
 */
function globalMotionFor(
  clips: readonly TimelineClip[],
  target: TimelineClip,
  timeSec: number
): MotionEvaluation | null {
  const node = clips.find(
    (c) =>
      (c.id.startsWith("motion_") ||
        (c.type as string) === "motion" ||
        Boolean((c as any).motionPresetId)) &&
      !c.url &&
      !c.disabled &&
      timeSec >= c.start - 0.005 &&
      timeSec < c.start + c.duration
  ) as any;
  if (!node) return null;
  const applies = node.targetClipId
    ? node.targetClipId === target.id
    : !node.trackId ||
      ["layout", "grid", "stage", "motion", target.trackId].includes(node.trackId);
  if (!applies) return null;
  return evaluateMotionAtTime(
    node.motionPresetId || node.stagePresetId || node.id,
    Math.max(0, timeSec - node.start),
    Math.max(0.05, node.duration || 1),
    node.motionOptions
  );
}

/**
 * A scene on a track bound to a visible stage slot renders inside that cell,
 * never full-frame: move it off the draw list onto its stage layer.
 */
function bindSlotScenes(layers: PlannedClipLayer[]) {
  for (const stage of layers) {
    for (const slot of stage.clip.stageSlots ?? []) {
      if (slot.visible === false || !slot.trackId) continue;
      const i = layers.findIndex((l) => l.clip.type === "scene" && l.clip.trackId === slot.trackId);
      if (i < 0) continue;
      (stage.slotScenes ??= {})[slot.slotId] = layers[i].clip;
      layers.splice(i, 1);
    }
  }
}

/** Canvas px per unit of clip `positionX/Y`: the unit is 1/720 of the frame's short side. */
export function positionUnitPx(width: number, height: number): number {
  return Math.max(1, Math.min(width, height)) / SCENE_REFERENCE_SHORT_SIDE;
}

export function buildFramePlan(
  clips: readonly TimelineClip[],
  timeSec: number,
  trackOrderIds?: string[]
): UnifiedFramePlan {
  const visualPool = clips.filter(
    (c) =>
      !c.disabled &&
      c.trackId !== "ai1" &&
      c.type !== "audio" &&
      c.type !== "effect" &&
      c.type !== "adjustment" &&
      c.type !== "code" &&
      c.type !== "shader" &&
      c.type !== "text" &&
      c.type !== "caption" &&
      !(
        !c.url &&
        (c.id.startsWith("motion_") ||
          (c.type as string) === "motion" ||
          Boolean((c as any).motionPresetId))
      )
  );

  const activeVisual = visualPool
    .filter((c) => {
      if (timeSec >= c.start && timeSec < c.start + c.duration) return true;
      const mt = c.motionTransition;
      if (mt && isDualTransition(mt)) {
        let span = Math.min(c.duration / 2, Math.max(0.2, mt.duration || 1.5) / 2);
        if (isGlslMotionTransition(mt)) {
          // A shader cut needs an outgoing clip; without one nothing starts early.
          const prev = visualPool.find((n) => isAdjacentCut(n, c));
          span = prev ? cutSpan(prev, c) : 0;
        }
        if (timeSec >= c.start - span && timeSec < c.start) return true;
      }
      const clipEnd = c.start + c.duration;
      const nextDual = visualPool.find(
        (n) => n.motionTransition && isDualTransition(n.motionTransition) && isAdjacentCut(c, n)
      );
      if (nextDual?.motionTransition) {
        const span = isGlslMotionTransition(nextDual.motionTransition)
          ? cutSpan(c, nextDual)
          : Math.min(nextDual.duration / 2, Math.max(0.2, nextDual.motionTransition.duration || 1.5) / 2);
        const transitionEnd = Math.max(clipEnd, nextDual.start) + span;
        if (timeSec >= clipEnd && timeSec < transitionEnd) return true;
      }
      return false;
    })
    .sort((a, b) => {
      const za = getTrackZIndex(a.trackId, trackOrderIds, 10);
      const zb = getTrackZIndex(b.trackId, trackOrderIds, 10);
      if (za !== zb) return za - zb;
      return a.start - b.start;
    });

  const shownVisual = activeVisual.filter((c) => !isHiddenByStage(c, activeVisual, trackOrderIds));

  // Merge every active adjustment grade bottom-to-top, as the preview does.
  const adjustmentGrade = clips
    .filter(
      (c) =>
        !c.disabled &&
        Boolean(c.colorGrade) &&
        (c.type === "adjustment" || c.name.toLowerCase().includes("color grade")) &&
        timeSec >= c.start - 0.005 &&
        timeSec < c.start + c.duration
    )
    .sort((a, b) => {
      if (!trackOrderIds || trackOrderIds.length === 0) return 0;
      return trackOrderIds.indexOf(b.trackId) - trackOrderIds.indexOf(a.trackId);
    })
    .reduce<ColorGrade | undefined>(
      (acc, c) => (acc ? mergeColorGrades(acc, c.colorGrade) : c.colorGrade),
      undefined
    );

  const visualLayers: PlannedClipLayer[] = shownVisual.map((clip, idx) => {
    const clipT = (clip.transform || defaultClipTransform()) as any;
    let posX =
      clipT.positionX ?? (typeof clipT.position === "object" ? clipT.position?.x : 0) ?? 0;
    let posY =
      clipT.positionY ?? (typeof clipT.position === "object" ? clipT.position?.y : 0) ?? 0;
    let scaleX =
      clipT.scaleX ?? (typeof clipT.scale === "object" ? clipT.scale?.x : clipT.scale) ?? 1;
    let scaleY =
      clipT.scaleY ?? (typeof clipT.scale === "object" ? clipT.scale?.y : clipT.scale) ?? 1;
    let rotationDeg = clipT.rotation ?? 0;
    let opacity =
      clipT.opacity !== undefined
        ? clipT.opacity > 1
          ? clipT.opacity / 100
          : clipT.opacity
        : 1;

    if (clipT.keyframes) {
      const elapsed = Math.max(0, timeSec - clip.start);
      const kf = evaluateTransformKeyframes(clipT, elapsed, Math.max(0.01, clip.duration || 1));
      if (kf.position) {
        posX = kf.position.x;
        posY = kf.position.y;
      }
      if (kf.scale) {
        scaleX = kf.scale.x;
        scaleY = kf.scale.y;
      }
      if (kf.rotation !== undefined) rotationDeg = kf.rotation;
      if (kf.opacity !== undefined) opacity = kf.opacity;
    }

    const mtEval = getCutMotionForClip(clip, clips, timeSec);
    const ownMotionPresetId = (clip as any).motionPresetId as string | undefined;
    const motion = mtEval
      ? mtEval
      : ownMotionPresetId
        ? evaluateMotionAtTime(
            ownMotionPresetId,
            Math.max(0, timeSec - clip.start),
            Math.max(0.05, clip.duration || 1),
            (clip as any).motionOptions
          )
        : globalMotionFor(clips, clip, timeSec);

    const motionScale = motion?.scale ?? 1;
    const motionRot = motion?.rotation ?? 0;
    const motionOpacity = motion?.opacity ?? 1;

    const baseZ = getTrackZIndex(clip.trackId, trackOrderIds, 10 + idx);
    const isIncomingDual = Boolean(
      mtEval &&
        clip.motionTransition &&
        isDualClipTransition(clip.motionTransition.presetId) &&
        timeSec <
          clip.start +
            Math.min(clip.duration / 2, Math.max(0.2, clip.motionTransition.duration || 1.5) / 2)
    );

    const crop = clipT.crop || { top: 0, right: 0, bottom: 0, left: 0 };
    const effectiveGrade = adjustmentGrade
      ? mergeColorGrades(clip.colorGrade, adjustmentGrade)
      : clip.colorGrade;

    return {
      clip,
      zIndex: isIncomingDual ? baseZ + 1 : baseZ,
      zBoost: isIncomingDual ? 1 : 0,
      posX,
      posY,
      scaleX: scaleX * motionScale,
      scaleY: scaleY * motionScale,
      rotationDeg: rotationDeg + motionRot,
      opacity: Math.max(0, Math.min(1, opacity * motionOpacity)),
      crop: {
        top: crop.top || 0,
        right: crop.right || 0,
        bottom: crop.bottom || 0,
        left: crop.left || 0,
      },
      flipH: Boolean(clipT.mirror?.horizontal),
      flipV: Boolean(clipT.mirror?.vertical),
      clipPath: motion?.clipPath,
      blendMode: clipT.blendMode || "normal",
      cornerRadius: clip.cornerRadius ?? 0,
      grade: extractGradeUniforms(effectiveGrade),
      motion,
    };
  });

  visualLayers.sort((a, b) => a.zIndex - b.zIndex);
  bindSlotScenes(visualLayers);

  const effectLayers: PlannedEffectLayer[] = clips
    .filter(
      (c) =>
        !c.disabled &&
        (c.type === "code" ||
          c.type === "shader" ||
          ((c.type === "effect" || c.type === "adjustment") && Boolean(c.effectConfig))) &&
        timeSec >= c.start &&
        timeSec < c.start + c.duration
    )
    .map((c) => {
      const localTime = Math.max(0, timeSec - c.start);
      const env = c.effectConfig ? computeEnvelope(c.effectConfig, localTime, c.duration) : 1;
      const amountNorm = c.effectConfig
        ? (Math.max(0, Math.min(100, c.effectConfig.amount ?? 100)) / 100) * env
        : 1;
      return {
        clip: c,
        localTime,
        amountNorm,
        zIndex: getTrackZIndex(c.trackId, trackOrderIds, 20),
      };
    });

  const textLayers = clips.filter(
    (c) =>
      !c.disabled &&
      (c.type === "text" || c.type === "caption" || Boolean(c.textOverlay?.text)) &&
      timeSec >= c.start &&
      timeSec < c.start + c.duration
  );

  const renderList = buildRenderList(visualLayers, effectLayers, textLayers, trackOrderIds, timeSec);
  return { timeSec, visualLayers, effectLayers, textLayers, renderList };
}

/** Max CSS filter functions evaluated per layer in the shader. */
export const MAX_COLOR_MATRICES = 8;

/** Row-major 3x3 matrix plus offset applied to straight (non-premultiplied) sRGB. */
export interface ColorMatrixStep {
  m: [number, number, number, number, number, number, number, number, number];
  offset: [number, number, number];
}

export interface ParsedCssGrade {
  steps: ColorMatrixStep[];
  /** Product of opacity() functions. */
  alpha: number;
  /** Filter functions with no color-matrix equivalent (e.g. blur, drop-shadow, url()). */
  unsupported: string[];
}

function parseAmount(raw: string): number | null {
  const t = raw.trim();
  if (t === "") return null;
  if (t.endsWith("%")) {
    const v = parseFloat(t.slice(0, -1));
    return Number.isFinite(v) ? v / 100 : null;
  }
  const v = parseFloat(t);
  return Number.isFinite(v) ? v : null;
}

function parseAngleDeg(raw: string): number | null {
  const t = raw.trim();
  const v = parseFloat(t);
  if (!Number.isFinite(v)) return null;
  if (t.endsWith("grad")) return v * 0.9;
  if (t.endsWith("rad")) return (v * 180) / Math.PI;
  if (t.endsWith("turn")) return v * 360;
  return v;
}

const diag = (r: number, g: number, b: number): ColorMatrixStep["m"] => [r, 0, 0, 0, g, 0, 0, 0, b];

/**
 * Converts a CSS filter string into the matrices the Filter Effects spec
 * defines for each function, so the shader reproduces preview CSS grading
 * without `CanvasRenderingContext2D.filter` (absent in WKWebView/Safari).
 */
export function cssFilterToColorMatrices(css: string | undefined | null): ParsedCssGrade {
  const out: ParsedCssGrade = { steps: [], alpha: 1, unsupported: [] };
  if (!css) return out;
  const re = /([a-z-]+)\(([^()]*(?:\([^()]*\)[^()]*)*)\)/gi;
  for (const match of css.matchAll(re)) {
    const fn = match[1].toLowerCase();
    const arg = match[2];
    const amount = parseAmount(arg);
    switch (fn) {
      case "brightness": {
        const b = Math.max(0, amount ?? 1);
        out.steps.push({ m: diag(b, b, b), offset: [0, 0, 0] });
        break;
      }
      case "contrast": {
        const c = Math.max(0, amount ?? 1);
        const o = 0.5 - 0.5 * c;
        out.steps.push({ m: diag(c, c, c), offset: [o, o, o] });
        break;
      }
      case "saturate": {
        const s = Math.max(0, amount ?? 1);
        out.steps.push({
          m: [
            0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s,
            0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s,
            0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s,
          ],
          offset: [0, 0, 0],
        });
        break;
      }
      case "hue-rotate": {
        const deg = parseAngleDeg(arg) ?? 0;
        const rad = (deg * Math.PI) / 180;
        const c = Math.cos(rad);
        const s = Math.sin(rad);
        out.steps.push({
          m: [
            0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928,
            0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.14, 0.072 - c * 0.072 - s * 0.283,
            0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072,
          ],
          offset: [0, 0, 0],
        });
        break;
      }
      case "sepia": {
        const g = 1 - Math.min(1, Math.max(0, amount ?? 1));
        out.steps.push({
          m: [
            0.393 + 0.607 * g, 0.769 - 0.769 * g, 0.189 - 0.189 * g,
            0.349 - 0.349 * g, 0.686 + 0.314 * g, 0.168 - 0.168 * g,
            0.272 - 0.272 * g, 0.534 - 0.534 * g, 0.131 + 0.869 * g,
          ],
          offset: [0, 0, 0],
        });
        break;
      }
      case "grayscale": {
        const g = 1 - Math.min(1, Math.max(0, amount ?? 1));
        out.steps.push({
          m: [
            0.2126 + 0.7874 * g, 0.7152 - 0.7152 * g, 0.0722 - 0.0722 * g,
            0.2126 - 0.2126 * g, 0.7152 + 0.2848 * g, 0.0722 - 0.0722 * g,
            0.2126 - 0.2126 * g, 0.7152 - 0.7152 * g, 0.0722 + 0.9278 * g,
          ],
          offset: [0, 0, 0],
        });
        break;
      }
      case "invert": {
        const a = Math.min(1, Math.max(0, amount ?? 1));
        const k = 1 - 2 * a;
        out.steps.push({ m: diag(k, k, k), offset: [a, a, a] });
        break;
      }
      case "opacity":
        out.alpha *= Math.min(1, Math.max(0, amount ?? 1));
        break;
      default:
        out.unsupported.push(match[0]);
    }
  }
  if (out.steps.length > MAX_COLOR_MATRICES) {
    // Fold the tail into the last slot. Matrices compose exactly; only the
    // intermediate clamps of the folded functions are lost.
    const head = out.steps.slice(0, MAX_COLOR_MATRICES - 1);
    const tail = out.steps.slice(MAX_COLOR_MATRICES - 1).reduce(composeColorSteps);
    out.steps = [...head, tail];
  }
  return out;
}

/** Returns the step equivalent to applying `a` then `b`. */
export function composeColorSteps(a: ColorMatrixStep, b: ColorMatrixStep): ColorMatrixStep {
  const m: number[] = [];
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      m.push(b.m[r * 3] * a.m[c] + b.m[r * 3 + 1] * a.m[3 + c] + b.m[r * 3 + 2] * a.m[6 + c]);
    }
  }
  const offset: [number, number, number] = [0, 0, 0];
  for (let r = 0; r < 3; r++) {
    offset[r] =
      b.m[r * 3] * a.offset[0] + b.m[r * 3 + 1] * a.offset[1] + b.m[r * 3 + 2] * a.offset[2] + b.offset[r];
  }
  return { m: m as ColorMatrixStep["m"], offset };
}

/** CPU reference of the shader grade chain, for tests and color pickers. */
export function applyColorSteps(rgb: [number, number, number], steps: readonly ColorMatrixStep[]): [number, number, number] {
  let [r, g, b] = rgb;
  const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
  for (const s of steps) {
    const nr = s.m[0] * r + s.m[1] * g + s.m[2] * b + s.offset[0];
    const ng = s.m[3] * r + s.m[4] * g + s.m[5] * b + s.offset[1];
    const nb = s.m[6] * r + s.m[7] * g + s.m[8] * b + s.offset[2];
    r = clamp01(nr);
    g = clamp01(ng);
    b = clamp01(nb);
  }
  return [r, g, b];
}

/**
 * Affine placement of a layer's media in stage pixels (canvas 2D order:
 * translate, rotate, scale), the exact inverse of the UNIFIED_FRAG mapping.
 * Local coordinates span [-drawW/2, drawW/2] x [-drawH/2, drawH/2], and local
 * point (x, y) samples texture uv (x / drawW + 0.5, y / drawH + 0.5).
 */
export interface LayerStagePlacement {
  translateX: number;
  translateY: number;
  rotationRad: number;
  scaleX: number;
  scaleY: number;
  drawW: number;
  drawH: number;
  /** Visible (uncropped) media rect in local coordinates. */
  crop: { x: number; y: number; w: number; h: number };
}

export function computeLayerStagePlacement(
  layer: Pick<
    PlannedClipLayer,
    "posX" | "posY" | "scaleX" | "scaleY" | "rotationDeg" | "flipH" | "flipV" | "crop" | "motion"
  >,
  stageW: number,
  stageH: number,
  mediaW: number,
  mediaH: number
): LayerStagePlacement {
  const stageAspect = stageW / Math.max(1, stageH);
  const mediaAspect = mediaW / Math.max(1, mediaH);
  const drawW = mediaAspect > stageAspect ? stageW : stageH * mediaAspect;
  const drawH = mediaAspect > stageAspect ? stageW / Math.max(0.0001, mediaAspect) : stageH;
  const left = layer.crop.left / 100;
  const top = layer.crop.top / 100;
  const right = layer.crop.right / 100;
  const bottom = layer.crop.bottom / 100;
  return {
    translateX: stageW / 2 + layer.posX + (layer.motion?.offsetX ?? 0) * stageW,
    translateY: stageH / 2 + layer.posY + (layer.motion?.offsetY ?? 0) * stageH,
    rotationRad: (layer.rotationDeg * Math.PI) / 180,
    scaleX: layer.scaleX * (layer.flipH ? -1 : 1),
    scaleY: layer.scaleY * (layer.flipV ? -1 : 1),
    drawW,
    drawH,
    crop: {
      x: (left - 0.5) * drawW,
      y: (top - 0.5) * drawH,
      w: Math.max(0, 1 - left - right) * drawW,
      h: Math.max(0, 1 - top - bottom) * drawH,
    },
  };
}

/**
 * CPU mirror of UNIFIED_FRAG's stage-pixel to texture-uv mapping. Returns
 * null where the shader discards (outside media or cropped).
 */
export function stagePointToMediaUv(
  layer: Pick<
    PlannedClipLayer,
    "posX" | "posY" | "scaleX" | "scaleY" | "rotationDeg" | "flipH" | "flipV" | "crop" | "motion"
  >,
  stageW: number,
  stageH: number,
  mediaW: number,
  mediaH: number,
  px: number,
  py: number
): { u: number; v: number } | null {
  const tx = layer.posX + (layer.motion?.offsetX ?? 0) * stageW;
  const ty = layer.posY + (layer.motion?.offsetY ?? 0) * stageH;
  const cx = px - stageW * 0.5 - tx;
  const cy = py - stageH * 0.5 - ty;
  const rad = (layer.rotationDeg * Math.PI) / 180;
  const c = Math.cos(-rad);
  const s = Math.sin(-rad);
  const rx = cx * c - cy * s;
  const ry = cx * s + cy * c;
  const sx = Math.max(Math.abs(layer.scaleX), 0.0001) * Math.sign(layer.scaleX || 1);
  const sy = Math.max(Math.abs(layer.scaleY), 0.0001) * Math.sign(layer.scaleY || 1);
  const ux = rx / sx;
  const uy = ry / sy;
  const p = computeLayerStagePlacement(layer, stageW, stageH, mediaW, mediaH);
  let u = ux / Math.max(p.drawW, 1) + 0.5;
  let v = uy / Math.max(p.drawH, 1) + 0.5;
  if (layer.flipH) u = 1 - u;
  if (layer.flipV) v = 1 - v;
  const cr = layer.crop;
  if (u < cr.left / 100 || u > 1 - cr.right / 100 || v < cr.top / 100 || v > 1 - cr.bottom / 100) return null;
  if (u < 0 || u > 1 || v < 0 || v > 1) return null;
  return { u, v };
}

const UNIFIED_VERT = `#version 300 es
precision highp float;
in vec2 a_position;
out vec2 v_uv;
void main() {
  v_uv = vec2(a_position.x * 0.5 + 0.5, 1.0 - (a_position.y * 0.5 + 0.5));
  gl_Position = vec4(a_position, 0.0, 1.0);
}
`;

const UNIFIED_FRAG = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_tex;
uniform sampler2D u_mask;
uniform int u_hasMask;
uniform int u_maskMode; // 0=none, 1=multiply by mask alpha, 2=also take the matte's cleaned edge colour
uniform sampler2D u_curve; // 256x1 RGB transfer table (colour curves)
uniform int u_hasCurve;
uniform vec2 u_stageSize;
uniform vec2 u_mediaSize;
uniform vec2 u_translate; // px
uniform vec2 u_scale;
uniform float u_rotationRad;
uniform vec4 u_crop; // left, top, right, bottom in 0..1
uniform vec2 u_flip; // 1 or -1
uniform float u_opacity;
uniform int u_clipMode; // 0=none, 1=circle, 2=inset
uniform vec4 u_clipParams; // circle: (cx, cy, r, 0) | inset: (top, right, bottom, left) in 0..1
uniform float u_brightness;
uniform float u_contrast;
uniform float u_saturation;
uniform float u_exposure;
uniform float u_temperature;
uniform float u_tint;
uniform float u_gamma;
// CSS-filter-equivalent grade chain (brightness/contrast/saturate/hue-rotate/sepia/grayscale/invert),
// applied in order with a clamp after each step exactly like CSS filter functions.
uniform int u_cmCount;
uniform mat3 u_cm[${MAX_COLOR_MATRICES}];
uniform vec3 u_co[${MAX_COLOR_MATRICES}];
uniform float u_cmAlpha;
out vec4 fragColor;

void main() {
  // Clip path evaluation in stage UV space (0..1)
  if (u_clipMode == 1) {
    vec2 aspect = vec2(u_stageSize.x / max(1.0, u_stageSize.y), 1.0);
    vec2 d = (v_uv - u_clipParams.xy) * aspect;
    float dist = length(d);
    if (dist > u_clipParams.z) discard;
  } else if (u_clipMode == 2) {
    if (v_uv.y < u_clipParams.x || v_uv.x > (1.0 - u_clipParams.y) ||
        v_uv.y > (1.0 - u_clipParams.z) || v_uv.x < u_clipParams.w) {
      discard;
    }
  }

  // Inverse transform from stage pixel to centered UV
  vec2 stagePx = v_uv * u_stageSize;
  vec2 centered = stagePx - (u_stageSize * 0.5) - u_translate;
  float c = cos(-u_rotationRad);
  float s = sin(-u_rotationRad);
  vec2 rot = vec2(centered.x * c - centered.y * s, centered.x * s + centered.y * c);
  vec2 unscaled = rot / max(abs(u_scale), vec2(0.0001)) * sign(u_scale);

  // Contain fit inside stage
  float stageAspect = u_stageSize.x / max(1.0, u_stageSize.y);
  float mediaAspect = u_mediaSize.x / max(1.0, u_mediaSize.y);
  vec2 drawSize = mediaAspect > stageAspect
    ? vec2(u_stageSize.x, u_stageSize.x / max(0.0001, mediaAspect))
    : vec2(u_stageSize.y * mediaAspect, u_stageSize.y);

  vec2 uv = (unscaled / max(drawSize, vec2(1.0))) + 0.5;
  if (u_flip.x < 0.0) uv.x = 1.0 - uv.x;
  if (u_flip.y < 0.0) uv.y = 1.0 - uv.y;

  if (uv.x < u_crop.x || uv.x > (1.0 - u_crop.z) || uv.y < u_crop.y || uv.y > (1.0 - u_crop.w)) {
    discard;
  }
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
    discard;
  }

  vec4 col = texture(u_tex, uv);

  vec4 maskSample = vec4(1.0);
  if (u_hasMask == 1) {
    maskSample = texture(u_mask, uv);
    // Refined mattes carry decontaminated foreground RGB (un-premultiplied by
    // the upload). Use it on the edge band only so the interior keeps the
    // full-resolution source.
    if (u_maskMode == 2 && maskSample.a > 0.0) {
      col.rgb = mix(maskSample.rgb, col.rgb, smoothstep(0.9, 1.0, maskSample.a));
    }
  }

  for (int i = 0; i < ${MAX_COLOR_MATRICES}; i++) {
    if (i >= u_cmCount) break;
    col.rgb = clamp(u_cm[i] * col.rgb + u_co[i], 0.0, 1.0);
  }
  col.a *= u_cmAlpha;

  // Color grading in linear-ish working pass
  col.rgb *= exp2(u_exposure);
  col.rgb *= u_brightness;
  col.rgb = (col.rgb - 0.5) * u_contrast + 0.5;
  float luma = dot(col.rgb, vec3(0.2126, 0.7152, 0.0722));
  col.rgb = mix(vec3(luma), col.rgb, u_saturation);
  col.r += u_temperature * 0.12;
  col.b -= u_temperature * 0.12;
  col.g += u_tint * 0.1;
  col.rgb = pow(max(col.rgb, vec3(0.0)), vec3(1.0 / max(0.1, u_gamma)));
  col.rgb = clamp(col.rgb, 0.0, 1.0);

  if (u_hasCurve == 1) {
    vec3 t = col.rgb * (255.0 / 256.0) + (0.5 / 256.0);
    col.rgb = vec3(
      texture(u_curve, vec2(t.r, 0.5)).r,
      texture(u_curve, vec2(t.g, 0.5)).g,
      texture(u_curve, vec2(t.b, 0.5)).b
    );
  }

  if (u_hasMask == 1 && u_maskMode >= 1) col.a *= maskSample.a;

  col.a *= u_opacity;
  fragColor = col;
}
`;

export function parseClipPathForShader(clipPath?: string): {
  mode: number;
  params: [number, number, number, number];
} {
  if (!clipPath) return { mode: 0, params: [0, 0, 0, 0] };
  const circleMatch = clipPath.match(
    /circle\(\s*([\d.]+)%\s+at\s+([\d.]+)%\s+([\d.]+)%\s*\)/i
  );
  if (circleMatch) {
    return {
      mode: 1,
      params: [
        parseFloat(circleMatch[2]) / 100,
        parseFloat(circleMatch[3]) / 100,
        parseFloat(circleMatch[1]) / 100,
        0,
      ],
    };
  }
  const insetMatch = clipPath.match(
    /inset\(\s*([\d.]+)%\s+([\d.]+)%\s+([\d.]+)%\s+([\d.]+)%\s*\)/i
  );
  if (insetMatch) {
    return {
      mode: 2,
      params: [
        parseFloat(insetMatch[1]) / 100,
        parseFloat(insetMatch[2]) / 100,
        parseFloat(insetMatch[3]) / 100,
        parseFloat(insetMatch[4]) / 100,
      ],
    };
  }
  return { mode: 0, params: [0, 0, 0, 0] };
}

type MediaSource = HTMLVideoElement | HTMLImageElement | HTMLCanvasElement | VideoFrame | ImageBitmap;

/** Per-clip mask resolvers. Each subsystem resolves its own mask; none falls back to another. */
export interface CompositorMaskResolvers {
  /** Subject alpha for effects scoped `applyTo: "subject" | "background"` over `clipId`. */
  effectMask?: (clipId: string) => HTMLCanvasElement | null;
  /** Inverted subject alpha (1 = text visible) for `behindSubject` text over `clipId`. */
  textInvertedMask?: (clipId: string) => HTMLCanvasElement | null;
}

/**
 * Legacy single-mask shape: both canvases belong to the bottom visual layer
 * (`plan.visualLayers[0]`), which is the clip offline-stream-export segments.
 */
export interface LegacyCompositorMasks {
  effectMask?: HTMLCanvasElement | null;
  textInvertedMask?: HTMLCanvasElement | null;
}

const UNIFORM_NAMES = [
  "u_tex",
  "u_mask",
  "u_hasMask",
  "u_maskMode",
  "u_curve",
  "u_hasCurve",
  "u_stageSize",
  "u_mediaSize",
  "u_translate",
  "u_scale",
  "u_rotationRad",
  "u_crop",
  "u_flip",
  "u_opacity",
  "u_clipMode",
  "u_clipParams",
  "u_brightness",
  "u_contrast",
  "u_saturation",
  "u_exposure",
  "u_temperature",
  "u_tint",
  "u_gamma",
  "u_cmCount",
  "u_cm",
  "u_co",
  "u_cmAlpha",
] as const;
type UniformName = (typeof UNIFORM_NAMES)[number];
type UniformLocations = Record<UniformName, WebGLUniformLocation | null>;

/** Reads pre-schema stage slot fields (clipId, fit_mode, offset_x, ...) still found in older projects. */
function legacySlotString(slot: StageSlot, key: string): string | undefined {
  const v: unknown = Reflect.get(slot, key);
  return typeof v === "string" && v.length > 0 ? v : undefined;
}

function hasPixels(c: HTMLCanvasElement | null | undefined): c is HTMLCanvasElement {
  return Boolean(c && c.width > 0 && c.height > 0);
}

function mediaDims(media: MediaSource): { w: number; h: number } {
  if (typeof HTMLVideoElement !== "undefined" && media instanceof HTMLVideoElement) {
    return { w: media.videoWidth, h: media.videoHeight };
  }
  if (typeof HTMLImageElement !== "undefined" && media instanceof HTMLImageElement) {
    return { w: media.naturalWidth, h: media.naturalHeight };
  }
  if (typeof VideoFrame !== "undefined" && media instanceof VideoFrame) {
    return { w: media.displayWidth || media.codedWidth, h: media.displayHeight || media.codedHeight };
  }
  if (
    (typeof HTMLCanvasElement !== "undefined" && media instanceof HTMLCanvasElement) ||
    (typeof ImageBitmap !== "undefined" && media instanceof ImageBitmap)
  ) {
    return { w: media.width, h: media.height };
  }
  const anyMedia = media as {
    videoWidth?: number;
    videoHeight?: number;
    naturalWidth?: number;
    naturalHeight?: number;
    displayWidth?: number;
    displayHeight?: number;
    codedWidth?: number;
    codedHeight?: number;
    width?: number;
    height?: number;
  };
  if (typeof anyMedia.videoWidth === "number" && typeof anyMedia.videoHeight === "number") {
    return { w: anyMedia.videoWidth, h: anyMedia.videoHeight };
  }
  if (typeof anyMedia.naturalWidth === "number" && typeof anyMedia.naturalHeight === "number") {
    return { w: anyMedia.naturalWidth, h: anyMedia.naturalHeight };
  }
  if (typeof anyMedia.displayWidth === "number" || typeof anyMedia.codedWidth === "number") {
    return {
      w: anyMedia.displayWidth || anyMedia.codedWidth || 0,
      h: anyMedia.displayHeight || anyMedia.codedHeight || 0,
    };
  }
  return { w: anyMedia.width ?? 0, h: anyMedia.height ?? 0 };
}

/** SVG-style `tableValues` strings for the red, green and blue transfer curves. */
export interface CurveTables {
  r: string;
  g: string;
  b: string;
}

export interface RenderFrameOptions {
  /** Colour-curve tables of a clip's grade, applied after the colour matrices. */
  resolveCurveTables?: (clipId: string) => CurveTables | null | undefined;
  /**
   * When true and the frame has no 2D-canvas layers, keeps the rendered frame
   * on `this.glCanvas` and skips the `ctx2d` flush so `enqueuePboReadback` can
   * read directly from the WebGL canvas.
   */
  skip2dFlushIfGlOnly?: boolean;
}

/** Resamples three `tableValues` strings into a 256x1 RGBA lookup row. */
export function buildCurveLut(tables: CurveTables): Uint8Array {
  const lut = new Uint8Array(256 * 4).fill(255);
  [tables.r, tables.g, tables.b].forEach((text, ch) => {
    const v = text.trim().split(/[\s,]+/).map(Number).filter(Number.isFinite);
    for (let i = 0; i < 256; i++) {
      let out = i / 255;
      if (v.length > 1) {
        const x = out * (v.length - 1);
        const lo = Math.floor(x);
        const hi = Math.min(v.length - 1, lo + 1);
        out = v[lo] + (v[hi] - v[lo]) * (x - lo);
      }
      lut[i * 4 + ch] = Math.round(Math.max(0, Math.min(1, out)) * 255);
    }
  });
  return lut;
}

/** Clip `positionX/Y` are reference units; returns a copy of `plan` in target px. */
function scalePlanPositions(plan: UnifiedFramePlan, k: number): UnifiedFramePlan {
  const scaled = new Map<PlannedClipLayer, PlannedClipLayer>(
    plan.visualLayers.map((l) => [l, { ...l, posX: l.posX * k, posY: l.posY * k }])
  );
  const swap = (l: PlannedClipLayer) => scaled.get(l) ?? l;
  return {
    ...plan,
    visualLayers: plan.visualLayers.map(swap),
    renderList: plan.renderList?.map((item): PlannedRenderItem => {
      if (item.kind === "visual" || item.kind === "stage" || item.kind === "scene") {
        return { ...item, layer: swap(item.layer) };
      }
      if (item.kind === "transition") return { ...item, from: swap(item.from), to: swap(item.to) };
      return item.kind === "effect" ? { ...item, targets: item.targets.map(swap) } : item;
    }),
  };
}

/** Text clips follow their clip transform like the preview's full-stage text layer. */
function resolveClipTransformValues(clip: TimelineClip, localTime: number) {
  const t = clip.transform as any;
  let x = t?.positionX ?? t?.position?.x ?? 0;
  let y = t?.positionY ?? t?.position?.y ?? 0;
  let sx = t?.scaleX ?? (typeof t?.scale === "object" ? t.scale?.x : t?.scale) ?? 1;
  let sy = t?.scaleY ?? (typeof t?.scale === "object" ? t.scale?.y : t?.scale) ?? 1;
  let rot = t?.rotation ?? 0;
  if (t?.keyframes) {
    const kf = evaluateTransformKeyframes(t, localTime, Math.max(0.01, clip.duration || 1));
    if (kf.position) ({ x, y } = kf.position);
    if (kf.scale) ({ x: sx, y: sy } = kf.scale);
    if (kf.rotation !== undefined) rot = kf.rotation;
  }
  const mx = t?.mirror?.horizontal ? -1 : 1;
  const my = t?.mirror?.vertical ? -1 : 1;
  return { x, y, sx, sy, rot, mx, my };
}

function applyClipTransform(
  ctx: CanvasRenderingContext2D,
  clip: TimelineClip,
  localTime: number,
  w: number,
  h: number,
  positionScale: number
) {
  if (!clip.transform) return;
  const { x, y, sx, sy, rot, mx, my } = resolveClipTransformValues(clip, localTime);
  if (!x && !y && sx * mx === 1 && sy * my === 1 && !rot) return;
  ctx.translate(w / 2 + x * positionScale, h / 2 + y * positionScale);
  ctx.scale(sx * mx, sy * my);
  ctx.rotate((rot * Math.PI) / 180);
  ctx.translate(-w / 2, -h / 2);
}

/**
 * Shared GPU compositor for WebGL2 canvas rendering & export.
 */
export class UnifiedWebGLCompositor {
  private glCanvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private quadBuffer: WebGLBuffer | null = null;
  private tex: WebGLTexture | null = null;
  private texWidth = 0;
  private texHeight = 0;
  private maskTex: WebGLTexture | null = null;
  private maskTexWidth = 0;
  private maskTexHeight = 0;
  private curveTex: WebGLTexture | null = null;
  private curveTexAllocated = false;
  private readonly fromCanvas: HTMLCanvasElement;
  private readonly toCanvas: HTMLCanvasElement;
  private readonly transitionCanvas: HTMLCanvasElement;
  private curveKey = "";
  private curveResolver: RenderFrameOptions["resolveCurveTables"];
  private positionScale = 1;
  private loc: UniformLocations | null = null;
  private cmScratch = new Float32Array(MAX_COLOR_MATRICES * 9);
  private coScratch = new Float32Array(MAX_COLOR_MATRICES * 3);
  private effectCanvas: HTMLCanvasElement;
  private maskedEffectCanvas: HTMLCanvasElement;
  private textLayerCanvas: HTMLCanvasElement;
  private textMaskCanvas: HTMLCanvasElement;
  private sceneCanvas: HTMLCanvasElement;
  private readbackFbo: WebGLFramebuffer | null = null;
  private readbackTex: WebGLTexture | null = null;
  private readbackTexWidth = 0;
  private readbackTexHeight = 0;
  private transitionFbo: WebGLFramebuffer | null = null;
  private transitionFromTex: WebGLTexture | null = null;
  private transitionToTex: WebGLTexture | null = null;
  private transitionTexWidth = 0;
  private transitionTexHeight = 0;
  private pboQueue: Array<{
    pbo: WebGLBuffer;
    sync: WebGLSync;
    byteLength: number;
    frameIndex: number;
  }> = [];
  private pboFreePool: Array<{ pbo: WebGLBuffer; byteLength: number }> = [];
  private disposed = false;
  private contextLost = false;
  private lastFrameGlOnly = false;
  /** Non-fatal render problems from the last renderFrame call (unsupported filters, shader errors). */
  public lastFrameWarnings: string[] = [];

  private readonly onContextLost = (ev: Event) => {
    ev.preventDefault();
    this.contextLost = true;
    // Every GL object of the lost context is invalid; drop references without deleting.
    this.gl = null;
    this.program = null;
    this.vao = null;
    this.quadBuffer = null;
    this.tex = null;
    this.texWidth = 0;
    this.texHeight = 0;
    this.maskTex = null;
    this.maskTexWidth = 0;
    this.maskTexHeight = 0;
    this.curveTex = null;
    this.curveKey = "";
    this.curveTexAllocated = false;
    this.transitionFbo = null;
    this.transitionFromTex = null;
    this.transitionToTex = null;
    this.transitionTexWidth = 0;
    this.transitionTexHeight = 0;
    this.loc = null;
    this.readbackFbo = null;
    this.readbackTex = null;
    this.readbackTexWidth = 0;
    this.readbackTexHeight = 0;
    this.transitionFbo = null;
    this.transitionFromTex = null;
    this.transitionToTex = null;
    this.transitionTexWidth = 0;
    this.transitionTexHeight = 0;
    this.lastFrameGlOnly = false;
    this.pboQueue = [];
    this.pboFreePool = [];
  };

  private readonly onContextRestored = () => {
    this.contextLost = false;
    if (!this.disposed) this.initGL();
  };

  constructor(width = 1280, height = 720) {
    const make = () => {
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(width));
      c.height = Math.max(1, Math.round(height));
      return c;
    };
    this.glCanvas = make();
    this.effectCanvas = make();
    this.maskedEffectCanvas = make();
    this.textLayerCanvas = make();
    this.textMaskCanvas = make();
    this.sceneCanvas = make();
    this.fromCanvas = make();
    this.toCanvas = make();
    this.transitionCanvas = make();
    this.glCanvas.addEventListener("webglcontextlost", this.onContextLost, false);
    this.glCanvas.addEventListener("webglcontextrestored", this.onContextRestored, false);
    this.initGL();
  }

  private initGL() {
    const gl = this.glCanvas.getContext("webgl2", {
      alpha: true,
      premultipliedAlpha: false,
      preserveDrawingBuffer: true,
    });
    if (!gl) return;
    const compile = (type: number, src: string) => {
      const sh = gl.createShader(type);
      if (!sh) return null;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        this.lastFrameWarnings.push(
          `Compositor shader compile failed: ${gl.getShaderInfoLog(sh) ?? "unknown error"}`
        );
        gl.deleteShader(sh);
        return null;
      }
      return sh;
    };
    const vs = compile(gl.VERTEX_SHADER, UNIFIED_VERT);
    const fs = compile(gl.FRAGMENT_SHADER, UNIFIED_FRAG);
    if (!vs || !fs) {
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
      return;
    }
    const prog = gl.createProgram();
    if (!prog) return;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      this.lastFrameWarnings.push(
        `Compositor program link failed: ${gl.getProgramInfoLog(prog) ?? "unknown error"}`
      );
      gl.deleteProgram(prog);
      return;
    }

    const vao = gl.createVertexArray();
    const buf = gl.createBuffer();
    if (!vao || !buf) {
      if (vao) gl.deleteVertexArray(vao);
      if (buf) gl.deleteBuffer(buf);
      gl.deleteProgram(prog);
      return;
    }
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );
    const attrib = gl.getAttribLocation(prog, "a_position");
    if (attrib >= 0) {
      gl.enableVertexAttribArray(attrib);
      gl.vertexAttribPointer(attrib, 2, gl.FLOAT, false, 0, 0);
    }
    gl.bindVertexArray(null);

    const loc = {} as UniformLocations;
    for (const name of UNIFORM_NAMES) loc[name] = gl.getUniformLocation(prog, name);

    this.gl = gl;
    this.program = prog;
    this.vao = vao;
    this.quadBuffer = buf;
    this.loc = loc;
    this.tex = gl.createTexture();
    this.texWidth = 0;
    this.texHeight = 0;
    this.maskTex = gl.createTexture();
    this.maskTexWidth = 0;
    this.maskTexHeight = 0;
    this.curveTex = gl.createTexture();
    this.curveKey = "";
    this.curveTexAllocated = false;
    this.readbackTexWidth = 0;
    this.readbackTexHeight = 0;
    this.transitionFbo = null;
    this.transitionFromTex = null;
    this.transitionToTex = null;
    this.transitionTexWidth = 0;
    this.transitionTexHeight = 0;
    for (const t of [this.tex, this.maskTex, this.curveTex]) {
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  public isWebGLReady(): boolean {
    return Boolean(
      !this.contextLost &&
        this.gl &&
        !this.gl.isContextLost() &&
        this.program &&
        this.vao &&
        this.tex &&
        this.loc
    );
  }

  public get isDisposed(): boolean {
    return this.disposed;
  }

  /**
   * Releases every GL object (program, quad buffer, VAO, textures, PBOs,
   * fence syncs, readback FBO), the effect-shader program cache, and the 2D
   * scratch canvases. The instance cannot render afterwards.
   */
  public dispose(): void {
    if (this.disposed) return;
    this.disposeReadback();
    const gl = this.gl;
    if (gl && !gl.isContextLost()) {
      if (this.program) gl.deleteProgram(this.program);
      if (this.vao) gl.deleteVertexArray(this.vao);
      if (this.quadBuffer) gl.deleteBuffer(this.quadBuffer);
      if (this.tex) gl.deleteTexture(this.tex);
      if (this.maskTex) gl.deleteTexture(this.maskTex);
      if (this.curveTex) gl.deleteTexture(this.curveTex);
      if (this.transitionFbo) gl.deleteFramebuffer(this.transitionFbo);
      if (this.transitionFromTex) gl.deleteTexture(this.transitionFromTex);
      if (this.transitionToTex) gl.deleteTexture(this.transitionToTex);
      disposeGlTransitionContext(gl);
    }
    // Browsers cap live WebGL contexts; free this one instead of waiting for GC.
    gl?.getExtension?.("WEBGL_lose_context")?.loseContext();
    this.gl = null;
    this.program = null;
    this.vao = null;
    this.quadBuffer = null;
    this.tex = null;
    this.texWidth = 0;
    this.texHeight = 0;
    this.maskTex = null;
    this.maskTexWidth = 0;
    this.maskTexHeight = 0;
    this.curveTex = null;
    this.curveKey = "";
    this.curveTexAllocated = false;
    this.transitionFbo = null;
    this.transitionFromTex = null;
    this.transitionToTex = null;
    this.transitionTexWidth = 0;
    this.transitionTexHeight = 0;
    this.loc = null;
    disposeShaderCanvas(this.effectCanvas, { loseContext: true });
    this.glCanvas.removeEventListener("webglcontextlost", this.onContextLost, false);
    this.glCanvas.removeEventListener("webglcontextrestored", this.onContextRestored, false);
    disposeGlTransitionCanvas(this.transitionCanvas);
    for (const c of [
      this.fromCanvas,
      this.toCanvas,
      this.transitionCanvas,
      this.glCanvas,
      this.effectCanvas,
      this.maskedEffectCanvas,
      this.textLayerCanvas,
      this.textMaskCanvas,
      this.sceneCanvas,
    ]) {
      c.width = 0;
      c.height = 0;
    }
    this.disposed = true;
    this.lastFrameGlOnly = false;
  }

  private static uploadTex2D(
    gl: WebGL2RenderingContext,
    source: TexImageSource,
    w: number,
    h: number,
    prevW: number,
    prevH: number
  ): boolean {
    if (prevW === w && prevH === h) {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, source);
      return false;
    }
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    return true;
  }

  private static ensureSize(c: HTMLCanvasElement, w: number, h: number) {
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
  }

  /**
   * Composites `plan` onto `targetCanvas`. Layers draw in `plan.renderList`
   * order: WebGL2 for media (grade, crop, transform, cutout in one pass) and
   * 2D canvas for stage grids, scenes, effects, text and captions.
   *
   * `masks` accepts per-clip resolvers (preferred) or the legacy single-mask
   * object. `resolveGradeFilterCss` returns the preview CSS grade for a clip;
   * it is converted to color matrices and evaluated per layer in the shader.
   * Without it the shader uses each layer's parametric grade.
   */
  public renderFrame(
    targetCanvas: HTMLCanvasElement,
    plan: UnifiedFramePlan,
    resolveMedia: (clipId: string) => MediaSource | null,
    resolveMask?: (clipId: string) => HTMLCanvasElement | null,
    masks?: CompositorMaskResolvers | LegacyCompositorMasks,
    captions?: {
      cues?: CaptionCue[];
      styleId?: CaptionStyleId;
    },
    resolveGradeFilterCss?: (clipId: string) => string | undefined,
    options: RenderFrameOptions = {}
  ): void {
    if (this.disposed) throw new Error("UnifiedWebGLCompositor.renderFrame called after dispose()");
    const w = Math.max(1, targetCanvas.width);
    const h = Math.max(1, targetCanvas.height);
    const ctx2d = targetCanvas.getContext("2d");
    if (!ctx2d) throw new Error("UnifiedWebGLCompositor: target canvas has no 2D context");
    this.lastFrameWarnings = [];
    this.lastFrameGlOnly = false;

    const resolvers = this.normalizeMasks(plan, masks);

    const glReady = this.isWebGLReady();
    const skip2dIfGlOnly = Boolean(glReady && options.skip2dFlushIfGlOnly);
    let bgFilled = false;
    const ensureBg = () => {
      if (bgFilled) return;
      bgFilled = true;
      ctx2d.fillStyle = "#090a0f";
      ctx2d.fillRect(0, 0, w, h);
    };
    if (!skip2dIfGlOnly) {
      ensureBg();
    }

    let glDirty = false;
    let used2d = false;
    if (glReady && this.gl) {
      UnifiedWebGLCompositor.ensureSize(this.glCanvas, w, h);
      this.gl.viewport(0, 0, w, h);
      if (skip2dIfGlOnly) {
        this.gl.clearColor(9 / 255, 10 / 255, 15 / 255, 1);
      } else {
        this.gl.clearColor(0, 0, 0, 0);
      }
      this.gl.clear(this.gl.COLOR_BUFFER_BIT);
    }
    const flushGl = () => {
      if (!glDirty || !this.gl) return;
      ensureBg();
      ctx2d.drawImage(this.glCanvas, 0, 0, w, h);
      if (skip2dIfGlOnly) {
        this.gl.clearColor(0, 0, 0, 0);
      }
      this.gl.clear(this.gl.COLOR_BUFFER_BIT);
      glDirty = false;
    };

    this.curveResolver = options.resolveCurveTables;
    this.positionScale = positionUnitPx(w, h);
    if (this.positionScale !== 1) plan = scalePlanPositions(plan, this.positionScale);
    const renderList = plan.renderList ?? buildRenderList(plan.visualLayers, plan.effectLayers, plan.textLayers);
    // CreativeElement overlays draw above media, effects and scenes, below text and captions.
    let elementsPending = Boolean(plan.elementLayers?.length);
    const drawElements = () => {
      if (!elementsPending || !plan.elementLayers) return;
      elementsPending = false;
      used2d = true;
      ensureBg();
      flushGl();
      drawExportElementLayers(ctx2d, plan.elementLayers, plan.timeSec, { width: w, height: h }, (src) => {
        const media = resolveMedia(elementMediaKey(src));
        return media instanceof HTMLImageElement ? media : null;
      });
    };
    for (const item of renderList) {
      if (item.kind === "text" || item.kind === "caption") drawElements();
      switch (item.kind) {
        case "visual": {
          const needs2d =
            (item.layer.blendMode ?? "normal") !== "normal" || (item.layer.cornerRadius ?? 0) > 0;
          if (needs2d) {
            used2d = true;
            ensureBg();
            flushGl();
          }
          if (glReady && !needs2d) {
            if (this.drawVisualLayerGl(item.layer, w, h, resolveMedia, resolveMask, resolveGradeFilterCss)) {
              glDirty = true;
            }
          } else {
            used2d = true;
            ensureBg();
            this.drawVisualLayer2d(ctx2d, item.layer, w, h, resolveMedia, resolveMask, resolveGradeFilterCss);
          }
          break;
        }
        case "transition": {
          const glBody = getGlTransition(item.glsl)?.body ?? "";
          const usesSubjectMask =
            item.glsl === "person-focus" ||
            item.glsl === "silhouette-flash" ||
            glBody.includes("u_fromMask") ||
            glBody.includes("u_toMask");
          const fromMask =
            usesSubjectMask
              ? (resolvers.effectMask?.(item.from.clip.id) ?? resolveMask?.(item.from.clip.id) ?? null)
              : null;
          const toMask =
            usesSubjectMask
              ? (resolvers.effectMask?.(item.to.clip.id) ?? resolveMask?.(item.to.clip.id) ?? null)
              : null;
          const hasMaskOpts =
            Boolean(fromMask || toMask || item.outlineColor || typeof item.outlineWidth === "number");
          const maskOpts = hasMaskOpts
            ? {
                fromMask,
                toMask,
                outlineColor: item.outlineColor,
                outlineWidth: item.outlineWidth,
              }
            : undefined;

          if (glReady && this.gl && typeof this.gl.createFramebuffer === "function") {
            const gl = this.gl;
            if (!this.transitionFbo) this.transitionFbo = gl.createFramebuffer();
            if (!this.transitionFromTex) this.transitionFromTex = gl.createTexture();
            if (!this.transitionToTex) this.transitionToTex = gl.createTexture();
            if (this.transitionFbo && this.transitionFromTex && this.transitionToTex) {
              if (this.transitionTexWidth !== w || this.transitionTexHeight !== h) {
                for (const t of [this.transitionFromTex, this.transitionToTex]) {
                  gl.bindTexture(gl.TEXTURE_2D, t);
                  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
                  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
                  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
                  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
                  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
                }
                this.transitionTexWidth = w;
                this.transitionTexHeight = h;
              }

              const paintToTex = (
                layer: PlannedClipLayer,
                tex: WebGLTexture,
                fallbackCanvas: HTMLCanvasElement
              ): boolean => {
                const needs2d =
                  (layer.blendMode ?? "normal") !== "normal" || (layer.cornerRadius ?? 0) > 0;
                if (!needs2d) {
                  gl.bindFramebuffer(gl.FRAMEBUFFER, this.transitionFbo);
                  gl.framebufferTexture2D(
                    gl.FRAMEBUFFER,
                    gl.COLOR_ATTACHMENT0,
                    gl.TEXTURE_2D,
                    tex,
                    0
                  );
                  gl.viewport(0, 0, w, h);
                  gl.clearColor(0, 0, 0, 0);
                  gl.clear(gl.COLOR_BUFFER_BIT);
                  const ok = this.drawVisualLayerGl(
                    layer,
                    w,
                    h,
                    resolveMedia,
                    resolveMask,
                    resolveGradeFilterCss
                  );
                  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
                  return ok;
                }
                UnifiedWebGLCompositor.ensureSize(fallbackCanvas, w, h);
                const lCtx = fallbackCanvas.getContext("2d");
                if (!lCtx) return false;
                lCtx.clearRect(0, 0, w, h);
                const media = resolveMedia(layer.clip.id);
                this.drawVisualLayer2d(lCtx, layer, w, h, resolveMedia, resolveMask, resolveGradeFilterCss);
                if (!media || !isTexImageReady(media)) return false;
                gl.activeTexture(gl.TEXTURE0);
                gl.bindTexture(gl.TEXTURE_2D, tex);
                gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
                gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, fallbackCanvas);
                gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
                return true;
              };

              const hasFrom = paintToTex(item.from, this.transitionFromTex, this.fromCanvas);
              const hasTo = paintToTex(item.to, this.transitionToTex, this.toCanvas);
              if (!hasFrom && !hasTo) break;

              if (hasFrom && hasTo) {
                gl.bindFramebuffer(gl.FRAMEBUFFER, null);
                gl.viewport(0, 0, w, h);
                gl.enable(gl.BLEND);
                gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
                const res = renderGlTransitionInContext(
                  gl,
                  item.glsl,
                  { fromTex: this.transitionFromTex, toTex: this.transitionToTex },
                  item.progress,
                  w,
                  h,
                  item.intensity ?? 1,
                  item.mode ?? 0,
                  maskOpts
                );
                if (res.ok) {
                  glDirty = true;
                  break;
                }
                this.lastFrameWarnings.push(`Transition ${item.glsl} failed: ${res.error}`);
              }
            }
          }

          used2d = true;
          ensureBg();
          flushGl();
          if (glReady && this.gl && skip2dIfGlOnly) {
            this.gl.clearColor(0, 0, 0, 0);
            this.gl.clear(this.gl.COLOR_BUFFER_BIT);
          }
          const paint = (layer: PlannedClipLayer, into: HTMLCanvasElement): boolean => {
            UnifiedWebGLCompositor.ensureSize(into, w, h);
            const lCtx = into.getContext("2d");
            if (!lCtx) return false;
            lCtx.clearRect(0, 0, w, h);
            const needs2d =
              (layer.blendMode ?? "normal") !== "normal" || (layer.cornerRadius ?? 0) > 0;
            if (glReady && !needs2d) {
              if (!this.drawVisualLayerGl(layer, w, h, resolveMedia, resolveMask, resolveGradeFilterCss)) {
                return false;
              }
              lCtx.drawImage(this.glCanvas, 0, 0, w, h);
              this.gl?.clear(this.gl.COLOR_BUFFER_BIT);
              return true;
            }
            const media = resolveMedia(layer.clip.id);
            this.drawVisualLayer2d(lCtx, layer, w, h, resolveMedia, resolveMask, resolveGradeFilterCss);
            return Boolean(media && isTexImageReady(media));
          };
          const hasFrom = paint(item.from, this.fromCanvas);
          const hasTo = paint(item.to, this.toCanvas);
          if (!hasFrom && !hasTo) break;
          const res =
            hasFrom && hasTo
              ? renderGlTransitionToCanvas(
                  this.transitionCanvas,
                  item.glsl,
                  this.fromCanvas,
                  this.toCanvas,
                  item.progress,
                  w,
                  h,
                  item.intensity ?? 1,
                  item.mode ?? 0,
                  maskOpts
                )
              : null;
          if (res?.ok) {
            ctx2d.drawImage(this.transitionCanvas, 0, 0, w, h);
            break;
          }
          // One side has no frame, or no WebGL2: plain crossfade.
          if (res) this.lastFrameWarnings.push(`Transition ${item.glsl} failed: ${res.error}`);
          ctx2d.save();
          if (hasFrom) ctx2d.drawImage(this.fromCanvas, 0, 0, w, h);
          if (hasTo) {
            ctx2d.globalAlpha = hasFrom ? item.progress : 1;
            ctx2d.drawImage(this.toCanvas, 0, 0, w, h);
          }
          ctx2d.restore();
          break;
        }
        case "stage":
          used2d = true;
          ensureBg();
          flushGl();
          this.drawStageLayer(ctx2d, targetCanvas, item.layer, plan.timeSec, w, h, resolveMedia, captions?.cues ?? []);
          break;
        case "scene":
          used2d = true;
          ensureBg();
          flushGl();
          if (item.layer.clip.sceneConfig?.behindSubject && !item.background) {
            this.drawSceneBehindSubject(ctx2d, targetCanvas, item.layer, plan, w, h, resolveMedia, resolvers, captions?.cues ?? []);
          } else {
            this.drawSceneLayer(ctx2d, targetCanvas, item.layer, plan.timeSec, w, h, captions?.cues ?? []);
          }
          break;
        case "effect":
          used2d = true;
          ensureBg();
          flushGl();
          this.drawEffectLayer(ctx2d, targetCanvas, item.fx, item.targets, w, h, resolveMedia, resolvers);
          break;
        case "text":
        case "caption": {
          used2d = true;
          ensureBg();
          flushGl();
          this.drawTextClip(ctx2d, item.clip, plan, w, h, resolveMedia, resolvers);
          break;
        }
        default: {
          const exhaustive: never = item;
          throw new Error(`Unknown render item ${JSON.stringify(exhaustive)}`);
        }
      }
    }
    drawElements();
    if (captions?.cues?.length) {
      used2d = true;
    }
    if (skip2dIfGlOnly && !used2d && glDirty) {
      this.lastFrameGlOnly = true;
    } else {
      ensureBg();
      flushGl();
    }
    if (glReady && this.gl) this.gl.bindVertexArray(null);

    this.drawCaptionCues(ctx2d, plan, w, h, captions);
  }

  private normalizeMasks(
    plan: UnifiedFramePlan,
    masks: CompositorMaskResolvers | LegacyCompositorMasks | undefined
  ): CompositorMaskResolvers {
    if (!masks) return {};
    const effect = masks.effectMask;
    const text = masks.textInvertedMask;
    if (typeof effect === "function" || typeof text === "function") {
      return {
        effectMask: typeof effect === "function" ? effect : undefined,
        textInvertedMask: typeof text === "function" ? text : undefined,
      };
    }
    const ownerId = plan.visualLayers[0]?.clip.id;
    const legacyEffect = effect instanceof HTMLCanvasElement ? effect : null;
    const legacyText = text instanceof HTMLCanvasElement ? text : null;
    return {
      effectMask: legacyEffect ? (clipId) => (clipId === ownerId ? legacyEffect : null) : undefined,
      textInvertedMask: legacyText ? (clipId) => (clipId === ownerId ? legacyText : null) : undefined,
    };
  }

  private uploadGradeUniforms(
    gl: WebGL2RenderingContext,
    loc: UniformLocations,
    layer: PlannedClipLayer,
    resolveGradeFilterCss?: (clipId: string) => string | undefined
  ) {
    const css = resolveGradeFilterCss?.(layer.clip.id);
    const useCss = Boolean(resolveGradeFilterCss);
    const parsed = cssFilterToColorMatrices(css);
    if (parsed.unsupported.length > 0) {
      this.lastFrameWarnings.push(
        `Clip ${layer.clip.id}: grade filter functions without a shader equivalent were skipped: ${parsed.unsupported.join(" ")}`
      );
    }
    const count = Math.min(MAX_COLOR_MATRICES, parsed.steps.length);
    for (let i = 0; i < count; i++) {
      const s = parsed.steps[i];
      this.cmScratch.set(s.m, i * 9);
      this.coScratch.set(s.offset, i * 3);
    }
    gl.uniform1i(loc.u_cmCount, count);
    if (count > 0) {
      // Row-major data; WebGL2 accepts transpose=true.
      gl.uniformMatrix3fv(loc.u_cm, true, this.cmScratch, 0, count * 9);
      gl.uniform3fv(loc.u_co, this.coScratch, 0, count * 3);
    }
    gl.uniform1f(loc.u_cmAlpha, parsed.alpha);

    const g = useCss ? extractGradeUniforms(null) : layer.grade;
    gl.uniform1f(loc.u_brightness, g.brightness);
    gl.uniform1f(loc.u_contrast, g.contrast);
    gl.uniform1f(loc.u_saturation, g.saturation);
    gl.uniform1f(loc.u_exposure, g.exposure);
    gl.uniform1f(loc.u_temperature, g.temperature);
    gl.uniform1f(loc.u_tint, g.tint);
    gl.uniform1f(loc.u_gamma, g.gamma);
  }

  private drawVisualLayerGl(
    layer: PlannedClipLayer,
    w: number,
    h: number,
    resolveMedia: (clipId: string) => MediaSource | null,
    resolveMask: ((clipId: string) => HTMLCanvasElement | null) | undefined,
    resolveGradeFilterCss: ((clipId: string) => string | undefined) | undefined
  ): boolean {
    const gl = this.gl;
    const loc = this.loc;
    if (!gl || !loc || !this.program || !this.vao || !this.tex) return false;
    const media = resolveMedia(layer.clip.id);
    if (!media || !isTexImageReady(media)) return false;
    const { w: mw, h: mh } = mediaDims(media);
    if (mw <= 0 || mh <= 0) return false;

    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    if (UnifiedWebGLCompositor.uploadTex2D(gl, media, mw, mh, this.texWidth, this.texHeight)) {
      this.texWidth = mw;
      this.texHeight = mh;
    }
    gl.uniform1i(loc.u_tex, 0);

    const maskEl = resolveMask?.(layer.clip.id) ?? null;
    const hasMask = hasPixels(maskEl) && Boolean(this.maskTex);
    gl.uniform1i(loc.u_hasMask, hasMask ? 1 : 0);
    // The matte already carries the output mode's inversion, so it is always multiplied in.
    const cleanedColor = hasMask && getRefinedMatteFrame(layer.clip.id)?.canvas === maskEl;
    gl.uniform1i(loc.u_maskMode, hasMask ? (cleanedColor ? 2 : 1) : 0);
    this.bindCurve(gl, loc, layer.clip.id);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.maskTex);
    if (hasMask && maskEl) {
      if (
        UnifiedWebGLCompositor.uploadTex2D(
          gl,
          maskEl,
          maskEl.width,
          maskEl.height,
          this.maskTexWidth,
          this.maskTexHeight
        )
      ) {
        this.maskTexWidth = maskEl.width;
        this.maskTexHeight = maskEl.height;
      }
    }
    gl.uniform1i(loc.u_mask, 1);

    const parsedClip = parseClipPathForShader(layer.clipPath);
    gl.uniform2f(loc.u_stageSize, w, h);
    gl.uniform2f(loc.u_mediaSize, mw, mh);
    gl.uniform2f(
      loc.u_translate,
      layer.posX + (layer.motion?.offsetX ?? 0) * w,
      layer.posY + (layer.motion?.offsetY ?? 0) * h
    );
    gl.uniform2f(loc.u_scale, layer.scaleX, layer.scaleY);
    gl.uniform1f(loc.u_rotationRad, (layer.rotationDeg * Math.PI) / 180);
    gl.uniform4f(
      loc.u_crop,
      layer.crop.left / 100,
      layer.crop.top / 100,
      layer.crop.right / 100,
      layer.crop.bottom / 100
    );
    gl.uniform2f(loc.u_flip, layer.flipH ? -1 : 1, layer.flipV ? -1 : 1);
    gl.uniform1f(loc.u_opacity, layer.opacity);
    gl.uniform1i(loc.u_clipMode, parsedClip.mode);
    gl.uniform4f(
      loc.u_clipParams,
      parsedClip.params[0],
      parsedClip.params[1],
      parsedClip.params[2],
      parsedClip.params[3]
    );
    this.uploadGradeUniforms(gl, loc, layer, resolveGradeFilterCss);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    return true;
  }

  /** Applies the layer's stage placement to `ctx` so media-space drawing lands where the shader draws it. */
  private static applyPlacement(ctx: CanvasRenderingContext2D, p: LayerStagePlacement) {
    ctx.translate(p.translateX, p.translateY);
    ctx.rotate(p.rotationRad);
    ctx.scale(p.scaleX, p.scaleY);
  }

  /** Canvas 2D fallback for media when WebGL2 is unavailable or the context was lost. */
  private drawVisualLayer2d(
    ctx2d: CanvasRenderingContext2D,
    layer: PlannedClipLayer,
    w: number,
    h: number,
    resolveMedia: (clipId: string) => MediaSource | null,
    resolveMask: ((clipId: string) => HTMLCanvasElement | null) | undefined,
    resolveGradeFilterCss: ((clipId: string) => string | undefined) | undefined
  ) {
    const media = resolveMedia(layer.clip.id);
    if (!media || !isTexImageReady(media)) return;
    const { w: mw, h: mh } = mediaDims(media);
    if (mw <= 0 || mh <= 0) return;
    const p = computeLayerStagePlacement(layer, w, h, mw, mh);
    const maskEl = resolveMask?.(layer.clip.id) ?? null;
    const scratch = this.maskedEffectCanvas;
    UnifiedWebGLCompositor.ensureSize(scratch, w, h);
    const sCtx = scratch.getContext("2d");
    if (!sCtx) return;
    sCtx.clearRect(0, 0, w, h);
    sCtx.save();
    UnifiedWebGLCompositor.applyPlacement(sCtx, p);
    sCtx.beginPath();
    sCtx.rect(p.crop.x, p.crop.y, p.crop.w, p.crop.h);
    sCtx.clip();
    const radius = (layer.cornerRadius ?? 0) / 100;
    if (radius > 0 && typeof sCtx.roundRect === "function") {
      sCtx.beginPath();
      sCtx.roundRect(-w / 2, -h / 2, w, h, [{ x: w * radius, y: h * radius }]);
      sCtx.clip();
    }
    const css = resolveGradeFilterCss?.(layer.clip.id);
    if (css) sCtx.filter = css;
    sCtx.drawImage(media, -p.drawW / 2, -p.drawH / 2, p.drawW, p.drawH);
    sCtx.filter = "none";
    if (hasPixels(maskEl)) {
      sCtx.globalCompositeOperation = "destination-in";
      sCtx.drawImage(maskEl, -p.drawW / 2, -p.drawH / 2, p.drawW, p.drawH);
    }
    sCtx.restore();
    ctx2d.save();
    ctx2d.globalAlpha = layer.opacity;
    if (layer.blendMode && layer.blendMode !== "normal") {
      ctx2d.globalCompositeOperation = layer.blendMode as GlobalCompositeOperation;
    }
    ctx2d.drawImage(scratch, 0, 0, w, h);
    ctx2d.restore();
  }

  private bindCurve(gl: WebGL2RenderingContext, loc: UniformLocations, clipId: string) {
    const tables = this.curveResolver?.(clipId);
    gl.uniform1i(loc.u_hasCurve, tables ? 1 : 0);
    gl.uniform1i(loc.u_curve, 2);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.curveTex);
    if (!tables) return;
    const key = `${tables.r}|${tables.g}|${tables.b}`;
    if (key === this.curveKey) return;
    this.curveKey = key;
    const lut = buildCurveLut(tables);
    if (this.curveTexAllocated) {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 1, gl.RGBA, gl.UNSIGNED_BYTE, lut);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, lut);
      this.curveTexAllocated = true;
    }
  }

  private drawStageLayer(
    ctx2d: CanvasRenderingContext2D,
    targetCanvas: HTMLCanvasElement,
    layer: PlannedClipLayer,
    timeSec: number,
    w: number,
    h: number,
    resolveMedia: (clipId: string) => MediaSource | null,
    captionCues: CaptionCue[]
  ) {
    const slots = layer.clip.stageSlots ?? [];
    const sortedSlots = slots
      .map((slot, idx) => ({ slot, originalIndex: idx }))
      .filter(({ slot }) => slot.visible !== false)
      .sort((a, b) => (a.slot.zIndex ?? a.originalIndex) - (b.slot.zIndex ?? b.originalIndex));
    for (const { slot } of sortedSlots) {
      const sceneClip = layer.slotScenes?.[slot.slotId];
      if (sceneClip) {
        this.drawSlotScene(ctx2d, targetCanvas, sceneClip, slot, layer.opacity, timeSec, w, h, captionCues);
        continue;
      }
      const slotClipId = legacySlotString(slot, "clipId");
      const media = (slotClipId ? resolveMedia(slotClipId) : null) ?? resolveMedia(slot.slotId) ?? null;
      if (!media || !isTexImageReady(media)) continue;
      const { w: natW, h: natH } = mediaDims(media);
      if (natW <= 0 || natH <= 0) continue;

      const cellX = (slot.rect.x / 100) * w;
      const cellY = (slot.rect.y / 100) * h;
      const cellW = (slot.rect.width / 100) * w;
      const cellH = (slot.rect.height / 100) * h;
      const { fit: fitMode, scale: contentScale, offsetX, offsetY } = readSlotContent(slot);

      const tr = compute_slot_draw_rect(
        { width: natW, height: natH },
        { x: cellX, y: cellY, width: cellW, height: cellH },
        fitMode,
        contentScale,
        { x: offsetX, y: offsetY }
      );

      ctx2d.save();
      ctx2d.globalAlpha = Math.max(0, Math.min(1, (slot.opacity ?? 1) * layer.opacity));
      const radius = (slot.cornerRadius ?? 0) * (h / 720);
      ctx2d.beginPath();
      if (radius > 0) {
        ctx2d.roundRect(cellX, cellY, cellW, cellH, radius);
      } else {
        ctx2d.rect(cellX, cellY, cellW, cellH);
      }
      ctx2d.clip();
      if (slot.rotation) {
        const cx = cellX + cellW / 2;
        const cy = cellY + cellH / 2;
        ctx2d.translate(cx, cy);
        ctx2d.rotate((slot.rotation * Math.PI) / 180);
        ctx2d.translate(-cx, -cy);
      }
      ctx2d.drawImage(media, tr.draw_rect.x, tr.draw_rect.y, tr.draw_rect.width, tr.draw_rect.height);
      ctx2d.restore();
    }
  }

  private drawSlotScene(
    ctx2d: CanvasRenderingContext2D,
    targetCanvas: HTMLCanvasElement,
    clip: TimelineClip,
    slot: StageSlot,
    stageOpacity: number,
    timeSec: number,
    w: number,
    h: number,
    captionCues: CaptionCue[]
  ) {
    const cell = {
      x: (slot.rect.x / 100) * w,
      y: (slot.rect.y / 100) * h,
      w: Math.max(1, Math.round((slot.rect.width / 100) * w)),
      h: Math.max(1, Math.round((slot.rect.height / 100) * h)),
    };
    // Planned on its own, so the scene's transform is relative to the cell.
    const planned = buildFramePlan([clip], timeSec).visualLayers[0];
    if (!planned) return;
    const unit = positionUnitPx(cell.w, cell.h);
    drawSceneFrame(this.sceneCanvas, {
      clip,
      timeSec,
      width: cell.w,
      height: cell.h,
      captionCues,
      sourceElement: targetCanvas,
    });
    ctx2d.save();
    ctx2d.beginPath();
    ctx2d.rect(cell.x, cell.y, cell.w, cell.h);
    ctx2d.clip();
    ctx2d.translate(cell.x, cell.y);
    compositeSceneLayer(
      ctx2d,
      this.sceneCanvas,
      {
        ...planned,
        posX: planned.posX * unit,
        posY: planned.posY * unit,
        opacity: planned.opacity * (slot.opacity ?? 1) * stageOpacity,
      },
      cell.w,
      cell.h
    );
    ctx2d.restore();
  }

  /** A scene between the background and the subject: occluded like behind-subject text. */
  private drawSceneBehindSubject(
    ctx2d: CanvasRenderingContext2D,
    targetCanvas: HTMLCanvasElement,
    layer: PlannedClipLayer,
    plan: UnifiedFramePlan,
    w: number,
    h: number,
    resolveMedia: (clipId: string) => MediaSource | null,
    resolvers: CompositorMaskResolvers,
    captionCues: CaptionCue[]
  ) {
    const aligned = this.resolveAlignedMask(plan.visualLayers, resolvers.textInvertedMask, w, h, resolveMedia);
    const occlusion = aligned ? this.buildTextOcclusionMask(aligned, w, h) : null;
    UnifiedWebGLCompositor.ensureSize(this.textLayerCanvas, w, h);
    const sCtx = occlusion ? this.textLayerCanvas.getContext("2d") : null;
    if (!occlusion || !sCtx) {
      this.drawSceneLayer(ctx2d, targetCanvas, layer, plan.timeSec, w, h, captionCues);
      return;
    }
    sCtx.clearRect(0, 0, w, h);
    this.drawSceneLayer(sCtx, targetCanvas, layer, plan.timeSec, w, h, captionCues);
    sCtx.save();
    sCtx.globalCompositeOperation = "destination-in";
    sCtx.drawImage(occlusion, 0, 0, w, h);
    sCtx.restore();
    ctx2d.save();
    const blend = sceneBlendMode(layer.clip);
    if (blend !== "normal") ctx2d.globalCompositeOperation = blend as GlobalCompositeOperation;
    ctx2d.drawImage(this.textLayerCanvas, 0, 0, w, h);
    ctx2d.restore();
  }

  private drawSceneLayer(
    ctx2d: CanvasRenderingContext2D,
    targetCanvas: HTMLCanvasElement,
    layer: PlannedClipLayer,
    timeSec: number,
    w: number,
    h: number,
    captionCues: CaptionCue[]
  ) {
    drawSceneFrame(this.sceneCanvas, {
      clip: layer.clip,
      timeSec,
      width: w,
      height: h,
      captionCues,
      sourceElement: targetCanvas,
    });
    compositeSceneLayer(ctx2d, this.sceneCanvas, layer, w, h);
  }

  /**
   * Picks the topmost target layer whose subsystem mask exists and returns it
   * with that layer's placement, so the mask follows pan/scale/rotate/crop.
   */
  private resolveAlignedMask(
    targets: readonly PlannedClipLayer[],
    resolver: ((clipId: string) => HTMLCanvasElement | null) | undefined,
    w: number,
    h: number,
    resolveMedia: (clipId: string) => MediaSource | null
  ): { mask: HTMLCanvasElement; placement: LayerStagePlacement } | null {
    if (!resolver) return null;
    for (let i = targets.length - 1; i >= 0; i--) {
      const target = targets[i];
      const mask = resolver(target.clip.id);
      if (!hasPixels(mask)) continue;
      const media = resolveMedia(target.clip.id);
      const dims = media ? mediaDims(media) : { w: 0, h: 0 };
      const mw = dims.w > 0 ? dims.w : mask.width;
      const mh = dims.h > 0 ? dims.h : mask.height;
      return { mask, placement: computeLayerStagePlacement(target, w, h, mw, mh) };
    }
    return null;
  }

  private drawEffectLayer(
    ctx2d: CanvasRenderingContext2D,
    targetCanvas: HTMLCanvasElement,
    fx: PlannedEffectLayer,
    targets: readonly PlannedClipLayer[],
    w: number,
    h: number,
    resolveMedia: (clipId: string) => MediaSource | null,
    resolvers: CompositorMaskResolvers
  ) {
    const code =
      fx.clip.effectConfig?.code || fx.clip.shaderConfig?.fragmentSource || fx.clip.codeConfig?.code || "";
    const cssFilter =
      (fx.clip.type === "effect" || fx.clip.type === "adjustment") && fx.clip.effectConfig
        ? computeEffectClipCssFilter(
            fx.clip.effectConfig,
            computeEnvelope(fx.clip.effectConfig, fx.localTime, fx.clip.duration)
          )
        : "";
    const isGlsl = fx.clip.type === "shader" || isGlslShaderCode(code);
    if (!code.trim() && !cssFilter) return;

    const scope = fx.clip.effectConfig?.applyTo ?? "all";
    const isScoped = scope === "subject" || scope === "background";
    let aligned: { mask: HTMLCanvasElement; placement: LayerStagePlacement } | null = null;
    if (isScoped) {
      // Only the effect subsystem's own mask for the layers this effect sits on.
      aligned = this.resolveAlignedMask(targets, resolvers.effectMask, w, h, resolveMedia);
      if (!aligned) {
        this.lastFrameWarnings.push(
          `Effect ${fx.clip.id} (applyTo=${scope}) skipped: no effect mask for the layers below it`
        );
        return;
      }
    }

    const isBackgroundEffect = fx.clip.effectConfig?.category === "backgrounds";
    const shouldClipToTargets =
      (fx.clip.type === "effect" || fx.clip.type === "adjustment") &&
      !isBackgroundEffect &&
      targets.length > 0;

    // Render into an offscreen canvas whenever we read targetCanvas or need masking,
    // so targetCanvas is never read and written in the same draw.
    const useOffscreen = Boolean(aligned || (!isGlsl && cssFilter));
    let drawTargetCtx: CanvasRenderingContext2D = ctx2d;
    let clippedCtx2d = false;
    if (useOffscreen) {
      UnifiedWebGLCompositor.ensureSize(this.maskedEffectCanvas, w, h);
      const mCtx = this.maskedEffectCanvas.getContext("2d");
      if (!mCtx) throw new Error("UnifiedWebGLCompositor: effect scratch canvas has no 2D context");
      mCtx.clearRect(0, 0, w, h);
      drawTargetCtx = mCtx;
    } else if (shouldClipToTargets) {
      clippedCtx2d = this.clipToTargetLayers(ctx2d, targets, w, h, resolveMedia);
    }

    if (isGlsl) {
      const uniforms: Record<string, number> = {
        amount: fx.amountNorm,
        intensity: fx.amountNorm,
        strength: fx.amountNorm,
      };
      for (const [k, v] of Object.entries(fx.clip.effectConfig?.params ?? {})) {
        if (typeof v === "number" && Number.isFinite(v)) uniforms[k] = v;
        else if (typeof v === "boolean") uniforms[k] = v ? 1 : 0;
      }
      const res = renderShaderToCanvas(this.effectCanvas, code || DEFAULT_FRAGMENT_SHADER, {
        time: fx.localTime,
        duration: fx.clip.duration,
        width: w,
        height: h,
        uniforms,
        sourceElement: targetCanvas,
        maskElement: aligned ? this.stageSpaceMask(aligned, w, h) : null,
      });
      if (!res.ok) {
        this.lastFrameWarnings.push(`Effect ${fx.clip.id} shader failed: ${res.error ?? "unknown error"}`);
        if (clippedCtx2d) ctx2d.restore();
        return;
      }
      if (res.inputError) {
        this.lastFrameWarnings.push(`Effect ${fx.clip.id} rendered without input: ${res.inputError}`);
      }
      drawTargetCtx.save();
      // GLSL effect shaders already receive amount/intensity/strength uniforms and blend against u_source;
      // multiplying globalAlpha here would double-attenuate fade envelopes and cause boundary jumps.
      drawTargetCtx.globalAlpha = 1;
      drawTargetCtx.drawImage(this.effectCanvas, 0, 0, w, h);
      drawTargetCtx.restore();
    } else if (cssFilter) {
      drawTargetCtx.save();
      drawTargetCtx.globalAlpha = Math.max(0, Math.min(1, fx.amountNorm));
      drawTargetCtx.filter = cssFilter;
      drawTargetCtx.drawImage(targetCanvas, 0, 0, w, h);
      drawTargetCtx.filter = "none";
      drawTargetCtx.restore();
    } else {
      const { fn, error } = compileCodeClip(code);
      if (!fn) {
        this.lastFrameWarnings.push(`Effect ${fx.clip.id} code failed to compile: ${error ?? "unknown error"}`);
        if (clippedCtx2d) ctx2d.restore();
        return;
      }
      const dur = Math.max(0.001, fx.clip.duration);
      drawTargetCtx.save();
      drawTargetCtx.globalAlpha = Math.max(0, Math.min(1, fx.amountNorm));
      fn({
        ctx: drawTargetCtx,
        width: w,
        height: h,
        time: fx.localTime,
        duration: dur,
        progress: Math.min(1, Math.max(0, fx.localTime / dur)),
        params:
          (fx.clip.type === "code" ? fx.clip.codeConfig?.params : fx.clip.effectConfig?.params) ?? {},
      });
      drawTargetCtx.restore();
    }

    if (useOffscreen && drawTargetCtx !== ctx2d) {
      if (aligned) {
        const p = aligned.placement;
        drawTargetCtx.save();
        drawTargetCtx.globalCompositeOperation = scope === "subject" ? "destination-in" : "destination-out";
        UnifiedWebGLCompositor.applyPlacement(drawTargetCtx, p);
        drawTargetCtx.beginPath();
        drawTargetCtx.rect(p.crop.x, p.crop.y, p.crop.w, p.crop.h);
        drawTargetCtx.clip();
        drawTargetCtx.drawImage(aligned.mask, -p.drawW / 2, -p.drawH / 2, p.drawW, p.drawH);
        drawTargetCtx.restore();
      }
      const clipApplied = shouldClipToTargets
        ? this.clipToTargetLayers(ctx2d, targets, w, h, resolveMedia)
        : false;
      ctx2d.drawImage(this.maskedEffectCanvas, 0, 0, w, h);
      if (clipApplied) ctx2d.restore();
    } else if (clippedCtx2d) {
      ctx2d.restore();
    }
  }

  /**
   * Clips `ctx2d` to the union of `targets` stage-space media rects so effects
   * only affect actual video/image pixels and never bleed into empty letterbox bars.
   */
  private clipToTargetLayers(
    ctx2d: CanvasRenderingContext2D,
    targets: readonly PlannedClipLayer[],
    w: number,
    h: number,
    resolveMedia: (clipId: string) => MediaSource | null
  ): boolean {
    const placements: LayerStagePlacement[] = [];
    for (const target of targets) {
      const media = resolveMedia(target.clip.id);
      if (!media || !isTexImageReady(media)) continue;
      const { w: mw, h: mh } = mediaDims(media);
      if (mw <= 0 || mh <= 0) continue;
      placements.push(computeLayerStagePlacement(target, w, h, mw, mh));
    }
    if (placements.length === 0) return false;

    ctx2d.save();
    if (
      placements.length > 1 &&
      typeof Path2D !== "undefined" &&
      typeof DOMMatrix !== "undefined"
    ) {
      const union = new Path2D();
      for (const p of placements) {
        const rectPath = new Path2D();
        rectPath.rect(p.crop.x, p.crop.y, p.crop.w, p.crop.h);
        const m = new DOMMatrix()
          .translate(p.translateX, p.translateY)
          .rotate((p.rotationRad * 180) / Math.PI)
          .scale(p.scaleX, p.scaleY);
        union.addPath(rectPath, m);
      }
      ctx2d.clip(union);
      return true;
    }

    const p = placements[0];
    UnifiedWebGLCompositor.applyPlacement(ctx2d, p);
    ctx2d.beginPath();
    ctx2d.rect(p.crop.x, p.crop.y, p.crop.w, p.crop.h);
    ctx2d.clip();
    // Reset transform so subsequent drawImage(..., 0, 0, w, h) stays in stage space.
    if (typeof ctx2d.setTransform === "function") {
      ctx2d.setTransform(1, 0, 0, 1, 0, 0);
    } else {
      ctx2d.scale(p.scaleX !== 0 ? 1 / p.scaleX : 1, p.scaleY !== 0 ? 1 / p.scaleY : 1);
      ctx2d.rotate(-p.rotationRad);
      ctx2d.translate(-p.translateX, -p.translateY);
    }
    return true;
  }

  /** The aligned clip matte drawn into stage space, for shaders that sample `u_mask`. */
  private stageSpaceMask(
    aligned: { mask: HTMLCanvasElement; placement: LayerStagePlacement },
    w: number,
    h: number
  ): HTMLCanvasElement | null {
    UnifiedWebGLCompositor.ensureSize(this.textMaskCanvas, w, h);
    const mCtx = this.textMaskCanvas.getContext("2d");
    if (!mCtx) return null;
    const p = aligned.placement;
    mCtx.save();
    mCtx.clearRect(0, 0, w, h);
    UnifiedWebGLCompositor.applyPlacement(mCtx, p);
    mCtx.beginPath();
    mCtx.rect(p.crop.x, p.crop.y, p.crop.w, p.crop.h);
    mCtx.clip();
    mCtx.drawImage(aligned.mask, -p.drawW / 2, -p.drawH / 2, p.drawW, p.drawH);
    mCtx.restore();
    return this.textMaskCanvas;
  }

  /**
   * Builds a stage-space text visibility mask: opaque everywhere except the
   * target layer's visible media rect, where it is the inverted subject alpha.
   * Text outside the subject's media stays visible.
   */
  private buildTextOcclusionMask(
    aligned: { mask: HTMLCanvasElement; placement: LayerStagePlacement },
    w: number,
    h: number
  ): HTMLCanvasElement | null {
    UnifiedWebGLCompositor.ensureSize(this.textMaskCanvas, w, h);
    const mCtx = this.textMaskCanvas.getContext("2d");
    if (!mCtx) return null;
    const p = aligned.placement;
    mCtx.save();
    mCtx.globalCompositeOperation = "source-over";
    mCtx.clearRect(0, 0, w, h);
    mCtx.fillStyle = "#ffffff";
    mCtx.fillRect(0, 0, w, h);
    UnifiedWebGLCompositor.applyPlacement(mCtx, p);
    mCtx.beginPath();
    mCtx.rect(p.crop.x, p.crop.y, p.crop.w, p.crop.h);
    mCtx.clip();
    mCtx.clearRect(-p.drawW, -p.drawH, p.drawW * 2, p.drawH * 2);
    mCtx.drawImage(aligned.mask, -p.drawW / 2, -p.drawH / 2, p.drawW, p.drawH);
    mCtx.restore();
    return this.textMaskCanvas;
  }

  private drawTextClip(
    ctx2d: CanvasRenderingContext2D,
    txt: TimelineClip,
    plan: UnifiedFramePlan,
    w: number,
    h: number,
    resolveMedia: (clipId: string) => MediaSource | null,
    resolvers: CompositorMaskResolvers
  ): void {
    if (!txt.textOverlay?.text) return;
    const to = txt.textOverlay;
    const localT = Math.max(0, plan.timeSec - txt.start);
    const anim = evaluateTextAnimation(
      {
        animationIn: to.animationIn,
        animationOut: to.animationOut,
        animationDuration: to.animationDuration,
        outDuration: to.outDuration,
        easing: to.animationEasing,
      },
      localT,
      txt.duration
    );

    const st = resolveTextStyle(to, w, h);
    const {
      fontSize,
      fontString: fontStr,
      baseX,
      baseY,
      scaleFactor,
      lineHeightPx,
      letterSpacingPx,
    } = st;
    const baseOpacity = typeof to.opacity === "number" ? Math.max(0, Math.min(1, to.opacity)) : 1;
    const finalOpacity = Math.max(0, Math.min(1, baseOpacity * anim.opacity));
    if (finalOpacity <= 0.002) return;

    const rawText = to.text;
    const displayText =
      anim.visibleCharsRatio < 0.999
        ? Array.from(rawText)
            .slice(0, Math.max(0, Math.round(Array.from(rawText).length * anim.visibleCharsRatio)))
            .join("")
        : rawText;
    if (!displayText) return;

    // behindSubject: occlude by the topmost visual layer that has a text mask, aligned to
    // that layer's transform. No mask means plain text (never another subsystem's mask).
    const occlusionMask = to.behindSubject
      ? (() => {
          const aligned = this.resolveAlignedMask(plan.visualLayers, resolvers.textInvertedMask, w, h, resolveMedia);
          return aligned ? this.buildTextOcclusionMask(aligned, w, h) : null;
        })()
      : null;
    const shouldOcclude = Boolean(occlusionMask);
    UnifiedWebGLCompositor.ensureSize(this.textLayerCanvas, w, h);
    const tCtx = shouldOcclude ? this.textLayerCanvas.getContext("2d") : ctx2d;
    if (!tCtx) return;
    if (shouldOcclude) {
      tCtx.clearRect(0, 0, w, h);
    }

    const lines = displayText.split("\n");

    tCtx.save();
    tCtx.globalAlpha = finalOpacity;
    if (st.blendMode !== "normal") {
      tCtx.globalCompositeOperation = st.blendMode as GlobalCompositeOperation;
    }
    tCtx.font = fontStr;
    tCtx.textBaseline = "middle";
    tCtx.textAlign = st.textAlign;
    if (anim.blurPx > 0.05) {
      tCtx.filter = `blur(${anim.blurPx.toFixed(1)}px)`;
    }

    const totalBlockH = lines.length * lineHeightPx;
    const maxLineW = lines.reduce((maxW, line) => {
      const wLine =
        tCtx.measureText(line).width + Math.max(0, line.length - 1) * letterSpacingPx;
      return Math.max(maxW, wLine);
    }, 0);

    const tr = resolveClipTransformValues(txt, localT);
    const centerOffsetX =
      st.textAlign === "left" ? maxLineW / 2 : st.textAlign === "right" ? -maxLineW / 2 : 0;
    tCtx.translate(
      baseX + tr.x * this.positionScale + centerOffsetX,
      baseY + tr.y * this.positionScale
    );
    if (tr.sx * tr.mx !== 1 || tr.sy * tr.my !== 1) {
      tCtx.scale(tr.sx * tr.mx, tr.sy * tr.my);
    }
    if (tr.rot !== 0) {
      tCtx.rotate((tr.rot * Math.PI) / 180);
    }
    tCtx.translate(-centerOffsetX, 0);

    tCtx.translate(anim.translateX * scaleFactor, anim.translateY * scaleFactor);
    if (anim.rotation !== 0) {
      tCtx.rotate((anim.rotation * Math.PI) / 180);
    }
    if (anim.scale !== 1) {
      tCtx.scale(anim.scale, anim.scale);
    }

    // Rounded background box (C4)
    if (to.backgroundColor && to.backgroundColor !== "transparent") {
      const padX = fontSize * 0.45;
      const padY = fontSize * 0.25;
      const boxW = maxLineW + padX * 2;
      const boxH = totalBlockH + padY * 2;
      const boxX =
        to.textAlign === "left"
          ? -padX
          : to.textAlign === "right"
            ? -boxW + padX
            : -boxW / 2;
      const boxY = -boxH / 2;
      const radius = Math.min(
        (to.backgroundRadius ?? 8) * scaleFactor,
        boxW / 2,
        boxH / 2
      );
      tCtx.fillStyle = to.backgroundColor;
      tCtx.beginPath();
      tCtx.roundRect(boxX, boxY, boxW, boxH, Math.max(0, radius));
      tCtx.fill();
    }

    const parseTextShadowLayers = (css?: string) => {
      if (!css) return [];
      const parts: string[] = [];
      let depth = 0;
      let start = 0;
      for (let i = 0; i < css.length; i++) {
        const ch = css[i];
        if (ch === "(") depth++;
        else if (ch === ")") depth = Math.max(0, depth - 1);
        else if (ch === "," && depth === 0) {
          parts.push(css.slice(start, i).trim());
          start = i + 1;
        }
      }
      parts.push(css.slice(start).trim());
      return parts
        .map((part) => {
          const m = part.match(
            /^(-?\d+(?:\.\d+)?)px\s+(-?\d+(?:\.\d+)?)px\s+(\d+(?:\.\d+)?)px\s+(.+)$/
          );
          if (!m) return null;
          return {
            ox: parseFloat(m[1]),
            oy: parseFloat(m[2]),
            blur: parseFloat(m[3]),
            color: m[4].trim(),
          };
        })
        .filter((x): x is { ox: number; oy: number; blur: number; color: string } => Boolean(x));
    };

    const applyShadow = () => {
      if (anim.glitchOffsetPx > 0.2) {
        tCtx.shadowColor = "rgba(0, 255, 255, 0.75)";
        tCtx.shadowBlur = 0;
        tCtx.shadowOffsetX = -anim.glitchOffsetPx * scaleFactor;
        tCtx.shadowOffsetY = 0;
      } else if (to.shadowBlur || to.shadowOffsetX || to.shadowOffsetY || to.shadowColor) {
        tCtx.shadowColor = to.shadowColor || "rgba(0,0,0,0.65)";
        tCtx.shadowBlur = (to.shadowBlur ?? 0) * scaleFactor;
        tCtx.shadowOffsetX = (to.shadowOffsetX ?? 0) * scaleFactor;
        tCtx.shadowOffsetY = (to.shadowOffsetY ?? 0) * scaleFactor;
      }
    };

    if (to.customEffectCode?.trim()) {
      const { frames } = evaluateCustomTextEffect(
        to.customEffectCode,
        displayText,
        localT,
        txt.duration,
        to.animationDuration ?? 0.65,
        to.outDuration ?? 0.55
      );
      let globalIdx = 0;
      tCtx.textAlign = "left";
      for (let li = 0; li < lines.length; li++) {
        const lineChars = Array.from(lines[li]);
        const lineW =
          tCtx.measureText(lines[li]).width +
          Math.max(0, lineChars.length - 1) * letterSpacingPx;
        let cursorX =
          to.textAlign === "left" ? 0 : to.textAlign === "right" ? -lineW : -lineW / 2;
        const lineY = -totalBlockH / 2 + (li + 0.5) * lineHeightPx;

        for (const ch of lineChars) {
          const cf = frames[globalIdx] ?? { opacity: 1 };
          globalIdx++;
          const drawCh = ch === " " ? "\u00A0" : ch;
          const adv = tCtx.measureText(drawCh).width;
          const cOp = Math.max(0, Math.min(1, cf.opacity ?? 1));
          if (cOp > 0.002) {
            tCtx.save();
            tCtx.globalAlpha = finalOpacity * cOp;
            if (cf.blur && cf.blur > 0.05) {
              tCtx.filter = `blur(${cf.blur.toFixed(1)}px)`;
            }
            tCtx.translate(
              cursorX + adv / 2 + (cf.x ?? 0) * scaleFactor,
              lineY + (cf.y ?? 0) * scaleFactor
            );
            if (cf.rotate) tCtx.rotate((cf.rotate * Math.PI) / 180);
            if (cf.scale && cf.scale !== 1) tCtx.scale(cf.scale, cf.scale);
            if (cf.particles && cf.particles.length > 0) {
              for (const pt of cf.particles) {
                if (pt.opacity <= 0.01) return;
                tCtx.save();
                tCtx.globalAlpha = finalOpacity * cOp * pt.opacity;
                tCtx.fillStyle = pt.color || "#ffffff";
                const px = pt.dx * scaleFactor;
                const py = pt.dy * scaleFactor;
                const pr = Math.max(0.75, (pt.size * scaleFactor) / 2);
                tCtx.beginPath();
                if (pt.shape === "square") {
                  tCtx.translate(px, py);
                  tCtx.rotate(0.45);
                  tCtx.fillRect(-pr, -pr, pr * 2, pr * 2);
                } else if (pt.shape === "spark") {
                  tCtx.ellipse(px, py, pr * 0.7, pr * 1.4, 0, 0, Math.PI * 2);
                  tCtx.fill();
                } else {
                  tCtx.arc(px, py, pr, 0, Math.PI * 2);
                  tCtx.fill();
                }
                tCtx.restore();
              }
            }
            const shadowLayers = parseTextShadowLayers(cf.textShadow);
            if (shadowLayers.length > 0) {
              // Draw multi-layer textShadow in reverse CSS order so layer 0 sits closest to glyph
              for (let si = shadowLayers.length - 1; si >= 0; si--) {
                const sl = shadowLayers[si];
                tCtx.save();
                tCtx.shadowColor = sl.color;
                tCtx.shadowBlur = sl.blur * scaleFactor;
                tCtx.shadowOffsetX = sl.ox * scaleFactor;
                tCtx.shadowOffsetY = sl.oy * scaleFactor;
                tCtx.fillStyle = sl.color;
                tCtx.fillText(drawCh, -adv / 2, 0);
                tCtx.restore();
              }
            } else {
              applyShadow();
            }
            const effStrokeW = cf.strokeWidth && cf.strokeWidth > 0 ? cf.strokeWidth : to.outlineWidth;
            const effStrokeColor =
              cf.strokeWidth && cf.strokeWidth > 0 ? cf.strokeColor || "#000000" : to.outlineColor || "#000000";
            if (effStrokeW && effStrokeW > 0) {
              tCtx.lineWidth = effStrokeW * 2 * scaleFactor;
              tCtx.strokeStyle = effStrokeColor;
              tCtx.lineJoin = "round";
              tCtx.strokeText(drawCh, -adv / 2, 0);
            }
            tCtx.fillStyle = cf.color || to.color || "#ffffff";
            tCtx.fillText(drawCh, -adv / 2, 0);
            tCtx.restore();
          }
          cursorX += adv + letterSpacingPx;
        }
        globalIdx++; // account for '\n'
      }
    } else {
      applyShadow();
      for (let li = 0; li < lines.length; li++) {
        const line = lines[li];
        const lineY = -totalBlockH / 2 + (li + 0.5) * lineHeightPx;
        if (Math.abs(letterSpacingPx) > 0.1) {
          const chars = Array.from(line);
          const totalW =
            tCtx.measureText(line).width + Math.max(0, chars.length - 1) * letterSpacingPx;
          let cx =
            to.textAlign === "left" ? 0 : to.textAlign === "right" ? -totalW : -totalW / 2;
          const prevAlign = tCtx.textAlign;
          tCtx.textAlign = "left";
          for (const ch of chars) {
            const adv = tCtx.measureText(ch).width;
            if (to.outlineWidth && to.outlineWidth > 0) {
              tCtx.lineWidth = to.outlineWidth * 2 * scaleFactor;
              tCtx.strokeStyle = to.outlineColor || "#000000";
              tCtx.lineJoin = "round";
              tCtx.strokeText(ch, cx, lineY);
            }
            tCtx.fillStyle = to.color || "#ffffff";
            tCtx.fillText(ch, cx, lineY);
            cx += adv + letterSpacingPx;
          }
          tCtx.textAlign = prevAlign;
        } else {
          if (to.outlineWidth && to.outlineWidth > 0) {
            tCtx.lineWidth = to.outlineWidth * 2 * scaleFactor;
            tCtx.strokeStyle = to.outlineColor || "#000000";
            tCtx.lineJoin = "round";
            tCtx.strokeText(line, 0, lineY);
          }
          tCtx.fillStyle = to.color || "#ffffff";
          tCtx.fillText(line, 0, lineY);
        }
      }
    }
    tCtx.restore();

    if (occlusionMask) {
      tCtx.save();
      tCtx.globalCompositeOperation = "destination-in";
      tCtx.drawImage(occlusionMask, 0, 0, w, h);
      tCtx.restore();
      ctx2d.drawImage(this.textLayerCanvas, 0, 0, w, h);
    }
  }

  private drawCaptionCues(
    ctx2d: CanvasRenderingContext2D,
    plan: UnifiedFramePlan,
    w: number,
    h: number,
    captions: { cues?: CaptionCue[]; styleId?: CaptionStyleId } | undefined
  ): void {
    // Active captionCues fallback when no explicit caption clip nodes are on timeline (A8)
    const hasExplicitCaptionClips = plan.textLayers.some((t) => t.type === "caption");
    if (!hasExplicitCaptionClips && captions?.cues?.length) {
      const activeCue = getActiveCaptionAtTime(captions.cues, plan.timeSec);
      if (activeCue?.cue.text) {
        const preset =
          getCaptionPresetById(captions.styleId ?? "clean") ?? CAPTION_STYLE_PRESETS[0];
        const style = resolveCaptionStyle(preset, w, h);
        ctx2d.save();
        ctx2d.font = style.fontString;
        const runs = buildCaptionWordRuns(
          activeCue.cue.text,
          activeCue.activeWordIndex,
          style.highlightMode,
          style.uppercase
        );
        const layout = layoutCaptionWords(runs, style, (t) => ctx2d.measureText(t).width);
        drawCaptionLayout(ctx2d, layout, style);
        ctx2d.restore();
      }
    }
  }

  /**
   * Starts an asynchronous WebGL2 PBO + fenceSync readback of `sourceCanvas`.
   *
   * Orientation: a DOM canvas uploaded with UNPACK_FLIP_Y_WEBGL=false puts the canvas's top row
   * at texture row 0, and `readPixels(0, 0, ...)` starts at row 0, so the PBO bytes are top-down
   * exactly like `getImageData` (verified in headless Chromium/WebGL2; FLIP_Y=true inverts it).
   * The export session is therefore opened with `vflip: false` for both readback paths; see
   * `PBO_READBACK_ROW_ORDER`. Returns false if WebGL2 PBO readback is unavailable (caller
   * falls back to getImageData).
   */
  public enqueuePboReadback(sourceCanvas: HTMLCanvasElement, frameIndex: number): boolean {
    const gl = this.gl;
    if (!gl || typeof gl.fenceSync !== "function") return false;
    const w = Math.max(1, sourceCanvas.width);
    const h = Math.max(1, sourceCanvas.height);
    const byteLength = w * h * 4;

    if (!this.readbackFbo) this.readbackFbo = gl.createFramebuffer();
    if (!this.readbackTex) this.readbackTex = gl.createTexture();
    if (!this.readbackFbo || !this.readbackTex) return false;

    let slot = this.pboFreePool.pop();
    if (slot && slot.byteLength !== byteLength) {
      gl.deleteBuffer(slot.pbo);
      slot = undefined;
    }
    if (!slot) {
      const pbo = gl.createBuffer();
      if (!pbo) return false;
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo);
      gl.bufferData(gl.PIXEL_PACK_BUFFER, byteLength, gl.STREAM_READ);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      slot = { pbo, byteLength };
    }

    gl.bindTexture(gl.TEXTURE_2D, this.readbackTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, PBO_READBACK_ROW_ORDER === "bottom-up");
    const readSource =
      this.lastFrameGlOnly &&
      sourceCanvas !== this.glCanvas &&
      this.glCanvas.width === w &&
      this.glCanvas.height === h
        ? this.glCanvas
        : sourceCanvas;
    const reallocated = UnifiedWebGLCompositor.uploadTex2D(
      gl,
      readSource,
      w,
      h,
      this.readbackTexWidth,
      this.readbackTexHeight
    );
    if (reallocated) {
      this.readbackTexWidth = w;
      this.readbackTexHeight = h;
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.readbackFbo);
    if (reallocated) {
      gl.framebufferTexture2D(
        gl.FRAMEBUFFER,
        gl.COLOR_ATTACHMENT0,
        gl.TEXTURE_2D,
        this.readbackTex,
        0
      );
    }

    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, slot.pbo);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (!sync) {
      this.pboFreePool.push(slot);
      return false;
    }
    gl.flush();
    this.pboQueue.push({ pbo: slot.pbo, sync, byteLength, frameIndex });
    return true;
  }

  public get pendingReadbackCount(): number {
    return this.pboQueue.length;
  }

  public get isLastFrameGlOnly(): boolean {
    return this.lastFrameGlOnly;
  }

  public copyGlCanvasTo2d(targetCanvas: HTMLCanvasElement): boolean {
    const ctx2d = targetCanvas.getContext("2d");
    if (!ctx2d) return false;
    ctx2d.drawImage(this.glCanvas, 0, 0, targetCanvas.width, targetCanvas.height);
    return true;
  }

  /**
   * Awaits the oldest in-flight PBO fenceSync and returns its RGBA bytes.
   *
   * Pass `target` (a pre-allocated buffer of the frame's byte length, e.g. from a ring) to
   * avoid allocating per frame. Fence status only changes between event-loop tasks, so the
   * poll yields with a MessageChannel macrotask instead of setTimeout (no 4ms clamp).
   */
  public async drainOldestPboReadback(
    target?: Uint8Array
  ): Promise<{ frameIndex: number; bytes: Uint8Array } | null> {
    const gl = this.gl;
    const entry = this.pboQueue.shift();
    if (!gl || !entry) return null;
    if (target && target.byteLength !== entry.byteLength) {
      gl.deleteSync(entry.sync);
      this.pboFreePool.push({ pbo: entry.pbo, byteLength: entry.byteLength });
      throw new Error(
        `PBO readback target is ${target.byteLength} bytes, frame ${entry.frameIndex} needs ${entry.byteLength}`
      );
    }

    const deadline = performance.now() + 5000;
    while (true) {
      const status = gl.clientWaitSync(entry.sync, gl.SYNC_FLUSH_COMMANDS_BIT, 0);
      if (status === gl.ALREADY_SIGNALED || status === gl.CONDITION_SATISFIED) {
        break;
      }
      if (status === gl.WAIT_FAILED || performance.now() > deadline) {
        gl.deleteSync(entry.sync);
        this.pboFreePool.push({ pbo: entry.pbo, byteLength: entry.byteLength });
        throw new Error(`WebGL2 PBO readback fence failed at frame ${entry.frameIndex}`);
      }
      await yieldMacrotask();
    }

    gl.deleteSync(entry.sync);
    const out = target ?? new Uint8Array(entry.byteLength);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, entry.pbo);
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, out);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    this.pboFreePool.push({ pbo: entry.pbo, byteLength: entry.byteLength });
    return { frameIndex: entry.frameIndex, bytes: out };
  }

  public disposeReadback(): void {
    this.readbackTexWidth = 0;
    this.readbackTexHeight = 0;
    const gl = this.gl;
    if (!gl) return;
    for (const entry of this.pboQueue) {
      gl.deleteSync(entry.sync);
      gl.deleteBuffer(entry.pbo);
    }
    this.pboQueue = [];
    for (const slot of this.pboFreePool) {
      gl.deleteBuffer(slot.pbo);
    }
    this.pboFreePool = [];
    if (this.readbackFbo) {
      gl.deleteFramebuffer(this.readbackFbo);
      this.readbackFbo = null;
    }
    if (this.readbackTex) {
      gl.deleteTexture(this.readbackTex);
      this.readbackTex = null;
    }
  }
}
