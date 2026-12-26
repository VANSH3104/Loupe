import { registerCustomGlTransition } from "@/lib/gl-transitions";
import type { GlTransitionId } from "@/types/editor";

export type EasingType =
  | "linear"
  | "ease-in"
  | "ease-out"
  | "ease-in-out"
  | "snappy"
  | "expo-out"
  | "spring"
  | "cubic-bezier";

export type CubicBezierPoints = [number, number, number, number];

export interface MotionKeyframe {
  /** Normalized progress in [0, 1] */
  t: number;
  scale?: number;
  offsetX?: number;
  offsetY?: number;
  rotation?: number;
  easing?: EasingType;
  bezier?: CubicBezierPoints;
}

export interface MotionEvaluation {
  scale: number;
  offsetX: number;
  offsetY: number;
  rotation: number;
  opacity?: number;
  clipPath?: string;
}

export interface EvaluateMotionOptions {
  intensity?: number;
  easing?: EasingType;
  coverClamp?: boolean;
  customKeyframes?: MotionKeyframe[];
}

const PRESET_BEZIERS: Record<Exclude<EasingType, "linear" | "cubic-bezier">, CubicBezierPoints> = {
  "ease-in": [0.42, 0, 1, 1],
  "ease-out": [0, 0, 0.58, 1],
  "ease-in-out": [0.42, 0, 0.58, 1],
  snappy: [0.2, 0.9, 0.25, 1],
  "expo-out": [0.16, 1, 0.3, 1],
  spring: [0.34, 1.45, 0.64, 1],
};

const DEFAULT_CUBIC_BEZIER: CubicBezierPoints = [0.25, 0.1, 0.25, 1];

function clamp01(value: number): number {
  if (!Number.isFinite(value)) {
    return value === Infinity ? 1 : 0;
  }
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function normalizeZero(n: number): number {
  return Object.is(n, -0) ? 0 : n;
}

/**
 * Evaluates a cubic-bezier curve y(t) for x(u) = t using Newton-Raphson
 * with a bisection fallback to guarantee convergence.
 */
function evaluateCubicBezier(t: number, points: CubicBezierPoints): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;

  const x1 = clamp01(points[0]);
  const y1 = points[1];
  const x2 = clamp01(points[2]);
  const y2 = points[3];

  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;

  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;

  const sampleX = (u: number) => ((ax * u + bx) * u + cx) * u;
  const sampleY = (u: number) => ((ay * u + by) * u + cy) * u;
  const sampleDX = (u: number) => (3 * ax * u + 2 * bx) * u + cx;

  // Newton-Raphson pass
  let u = t;
  for (let i = 0; i < 8; i++) {
    const err = sampleX(u) - t;
    if (Math.abs(err) < 1e-7) {
      return sampleY(u);
    }
    const dx = sampleDX(u);
    if (Math.abs(dx) < 1e-6) {
      break;
    }
    const next = u - err / dx;
    if (next < 0 || next > 1) {
      break;
    }
    u = next;
  }

  // Bisection fallback
  let lo = 0;
  let hi = 1;
  u = t;
  for (let i = 0; i < 24; i++) {
    const x = sampleX(u);
    const err = x - t;
    if (Math.abs(err) < 1e-7 || hi - lo < 1e-7) {
      break;
    }
    if (err < 0) {
      lo = u;
    } else {
      hi = u;
    }
    u = 0.5 * (lo + hi);
  }

  return sampleY(u);
}

/**
 * Evaluates an easing curve for a progress value clamped to [0, 1].
 */
export function evaluateEasing(
  progress: number,
  easing: EasingType = "linear",
  bezier?: CubicBezierPoints
): number {
  const t = clamp01(progress);
  if (t === 0 || t === 1 || easing === "linear") {
    return t;
  }
  if (easing === "cubic-bezier") {
    return evaluateCubicBezier(t, bezier ?? DEFAULT_CUBIC_BEZIER);
  }
  return evaluateCubicBezier(t, PRESET_BEZIERS[easing]);
}

/**
 * Clamps offsetX and offsetY to the maximum cover-mode overflow bounds
 * |(scale - 1) / (2 * scale)| so the frame never reveals black borders.
 */
export function clampMotionToCoverBounds(evalResult: MotionEvaluation): MotionEvaluation {
  const safeScale =
    Number.isFinite(evalResult.scale) && evalResult.scale > 0 ? evalResult.scale : 1;
  const safeRotation = Number.isFinite(evalResult.rotation) ? normalizeZero(evalResult.rotation) : 0;
  const rad = (Math.abs(safeRotation) * Math.PI) / 180;
  const minScaleForRotation = Math.abs(Math.cos(rad)) + Math.abs(Math.sin(rad));
  const clampedScale = Math.max(safeScale, minScaleForRotation);
  const maxOffset = Math.max(0, (clampedScale - minScaleForRotation) / (2 * clampedScale));

  const clampOffset = (val: number) => {
    if (!Number.isFinite(val)) return 0;
    if (val > maxOffset) return normalizeZero(maxOffset);
    if (val < -maxOffset) return normalizeZero(-maxOffset);
    return normalizeZero(val);
  };

  return {
    scale: clampedScale,
    offsetX: clampOffset(evalResult.offsetX),
    offsetY: clampOffset(evalResult.offsetY),
    rotation: safeRotation,
    ...(evalResult.opacity !== undefined ? { opacity: clamp01(evalResult.opacity) } : {}),
    ...(evalResult.clipPath !== undefined ? { clipPath: evalResult.clipPath } : {}),
  };
}

function applyIntensityToEvaluation(
  evalResult: MotionEvaluation,
  intensity: number
): MotionEvaluation {
  const factor = Number.isFinite(intensity) ? Math.max(0, intensity) : 1;
  return {
    scale: 1 + (evalResult.scale - 1) * factor,
    offsetX: normalizeZero(evalResult.offsetX * factor),
    offsetY: normalizeZero(evalResult.offsetY * factor),
    rotation: normalizeZero(evalResult.rotation * factor),
  };
}

function applyIntensityToKeyframes(
  keyframes: MotionKeyframe[],
  intensity: number
): MotionKeyframe[] {
  const factor = Number.isFinite(intensity) ? Math.max(0, intensity) : 1;
  return keyframes.map((kf) => ({
    ...kf,
    scale: kf.scale !== undefined ? 1 + (kf.scale - 1) * factor : 1,
    offsetX: kf.offsetX !== undefined ? normalizeZero(kf.offsetX * factor) : 0,
    offsetY: kf.offsetY !== undefined ? normalizeZero(kf.offsetY * factor) : 0,
    rotation: kf.rotation !== undefined ? normalizeZero(kf.rotation * factor) : 0,
  }));
}

/**
 * Deterministic layered multi-frequency sine-wave drift evaluation.
 * Produces smooth handheld motion with zero per-frame random jitter.
 */
function evaluateOrganicDrift(
  localTimeSec: number,
  durationSec: number,
  intensity: number
): MotionEvaluation {
  const safeDuration = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 1;
  const clampedTime = Number.isFinite(localTimeSec)
    ? Math.max(0, Math.min(safeDuration, localTimeSec))
    : 0;

  // Layered incommensurate frequencies for non-repeating organic handheld drift
  const norm = 1.75; // 1 + 0.5 + 0.25
  const waveX =
    (Math.sin(1.35 * clampedTime + 0.4) +
      0.5 * Math.sin(3.11 * clampedTime + 1.7) +
      0.25 * Math.sin(5.47 * clampedTime + 2.9)) /
    norm;

  const waveY =
    (Math.sin(1.13 * clampedTime + 1.2) +
      0.5 * Math.sin(2.77 * clampedTime + 0.5) +
      0.25 * Math.sin(4.93 * clampedTime + 3.8)) /
    norm;

  const waveRot =
    (Math.sin(0.97 * clampedTime + 2.1) +
      0.5 * Math.sin(2.39 * clampedTime + 0.9) +
      0.25 * Math.sin(4.31 * clampedTime + 4.4)) /
    norm;

  return applyIntensityToEvaluation(
    {
      scale: 1.08,
      offsetX: waveX * 0.025,
      offsetY: waveY * 0.02,
      rotation: waveRot * 0.8,
    },
    intensity
  );
}

const PRESET_KEYFRAMES: Record<string, MotionKeyframe[]> = {
  // Dynamic Zoom: strong ease-in-out scale curve (1.0 -> 1.18 -> 1.05)
  "motion-zoom-in": [
    { t: 0, scale: 1.0, offsetX: 0, offsetY: 0, rotation: 0, easing: "cubic-bezier", bezier: [0.65, 0, 0.35, 1] },
    { t: 0.5, scale: 1.18, offsetX: 0, offsetY: 0, rotation: 0, easing: "cubic-bezier", bezier: [0.65, 0, 0.35, 1] },
    { t: 1, scale: 1.05, offsetX: 0, offsetY: 0, rotation: 0 },
  ],
  // Cinematic Push-In: smooth cubic-bezier ([0.22, 1, 0.36, 1]) zoom 1.0 -> 1.15
  "motion-cinematic-push": [
    { t: 0, scale: 1.0, offsetX: 0, offsetY: 0, rotation: 0, easing: "cubic-bezier", bezier: [0.22, 1, 0.36, 1] },
    { t: 1, scale: 1.15, offsetX: 0, offsetY: 0, rotation: 0 },
  ],
  // Pull-Back Reveal: starts zoomed in (1.16) and eases out smoothly to 1.0
  "motion-pull-back": [
    { t: 0, scale: 1.16, offsetX: 0, offsetY: 0, rotation: 0, easing: "ease-out" },
    { t: 1, scale: 1.0, offsetX: 0, offsetY: 0, rotation: 0 },
  ],
  // Pan Left: pre-zoomed (1.12) + smooth ease-in-out offsetX from +0.05 to -0.05
  "motion-pan-left": [
    { t: 0, scale: 1.12, offsetX: 0.05, offsetY: 0, rotation: 0, easing: "ease-in-out" },
    { t: 1, scale: 1.12, offsetX: -0.05, offsetY: 0, rotation: 0 },
  ],
  // Pan Right: pre-zoomed (1.12) + smooth ease-in-out offsetX from -0.05 to +0.05
  "motion-pan-right": [
    { t: 0, scale: 1.12, offsetX: -0.05, offsetY: 0, rotation: 0, easing: "ease-in-out" },
    { t: 1, scale: 1.12, offsetX: 0.05, offsetY: 0, rotation: 0 },
  ],
  // Tilt Up: pre-zoomed (1.12) + smooth ease-in-out offsetY from +0.05 to -0.05
  "motion-tilt-up": [
    { t: 0, scale: 1.12, offsetX: 0, offsetY: 0.05, rotation: 0, easing: "ease-in-out" },
    { t: 1, scale: 1.12, offsetX: 0, offsetY: -0.05, rotation: 0 },
  ],
  // Tilt Down: pre-zoomed (1.12) + smooth ease-in-out offsetY from -0.05 to +0.05
  "motion-tilt-down": [
    { t: 0, scale: 1.12, offsetX: 0, offsetY: -0.05, rotation: 0, easing: "ease-in-out" },
    { t: 1, scale: 1.12, offsetX: 0, offsetY: 0.05, rotation: 0 },
  ],
  // Whip Pan: pre-zoomed (1.22) + high-energy directional sweep
  "motion-whip-pan": [
    { t: 0, scale: 1.22, offsetX: -0.08, offsetY: 0, rotation: 0, easing: "cubic-bezier", bezier: [0.85, 0, 0.15, 1] },
    { t: 1, scale: 1.22, offsetX: 0.08, offsetY: 0, rotation: 0 },
  ],
  // Crash Zoom: fast high-impact punch zoom 1.0 -> 1.35 -> 1.0
  "motion-crash-zoom": [
    { t: 0, scale: 1.0, offsetX: 0, offsetY: 0, rotation: 0, easing: "cubic-bezier", bezier: [0.75, 0, 0.25, 1] },
    { t: 0.5, scale: 1.35, offsetX: 0, offsetY: 0, rotation: 0, easing: "cubic-bezier", bezier: [0.22, 1, 0.36, 1] },
    { t: 1, scale: 1.0, offsetX: 0, offsetY: 0, rotation: 0 },
  ],
  // Dutch Tilt: pre-zoomed (1.14) + smooth rotational roll -3.5° -> +3.5°
  "motion-dutch-tilt": [
    { t: 0, scale: 1.14, offsetX: 0, offsetY: 0, rotation: -3.5, easing: "ease-in-out" },
    { t: 1, scale: 1.14, offsetX: 0, offsetY: 0, rotation: 3.5 },
  ],
  // Breathing Zoom: subtle organic scale pulse (1.0 -> 1.06 -> 1.0)
  "motion-breathing": [
    { t: 0, scale: 1.0, offsetX: 0, offsetY: 0, rotation: 0, easing: "ease-in-out" },
    { t: 0.5, scale: 1.06, offsetX: 0, offsetY: 0, rotation: 0, easing: "ease-in-out" },
    { t: 1, scale: 1.0, offsetX: 0, offsetY: 0, rotation: 0 },
  ],
};

/**
 * Builds normalized MotionKeyframe[] for a camera motion preset.
 */
export function buildMotionKeyframesForPreset(
  presetId: string,
  durationSec: number,
  intensity = 1
): MotionKeyframe[] {
  if (presetId === "motion-drift") {
    const safeDuration = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 1;
    const steps = Math.max(8, Math.min(32, Math.ceil(safeDuration * 2)));
    const keyframes: MotionKeyframe[] = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const evalResult = evaluateOrganicDrift(t * safeDuration, safeDuration, intensity);
      keyframes.push({
        t,
        scale: evalResult.scale,
        offsetX: evalResult.offsetX,
        offsetY: evalResult.offsetY,
        rotation: evalResult.rotation,
        easing: "ease-in-out",
      });
    }
    return keyframes;
  }

  const base = PRESET_KEYFRAMES[presetId];
  if (!base) {
    return [
      { t: 0, scale: 1, offsetX: 0, offsetY: 0, rotation: 0, easing: "linear" },
      { t: 1, scale: 1, offsetX: 0, offsetY: 0, rotation: 0 },
    ];
  }

  return applyIntensityToKeyframes(base, intensity);
}

function interpolateKeyframes(
  keyframes: MotionKeyframe[],
  progress: number,
  easingOverride?: EasingType
): MotionEvaluation {
  if (keyframes.length === 0) {
    return { scale: 1, offsetX: 0, offsetY: 0, rotation: 0 };
  }

  const sorted = [...keyframes].sort((a, b) => a.t - b.t);
  const toEval = (kf: MotionKeyframe): MotionEvaluation => ({
    scale: kf.scale ?? 1,
    offsetX: kf.offsetX ?? 0,
    offsetY: kf.offsetY ?? 0,
    rotation: kf.rotation ?? 0,
  });

  if (sorted.length === 1 || progress <= sorted[0].t) {
    return toEval(sorted[0]);
  }
  const last = sorted[sorted.length - 1];
  if (progress >= last.t) {
    return toEval(last);
  }

  for (let i = 0; i < sorted.length - 1; i++) {
    const k1 = sorted[i];
    const k2 = sorted[i + 1];
    if (progress >= k1.t && progress <= k2.t) {
      const span = k2.t - k1.t;
      if (span <= 0) {
        return toEval(k2);
      }
      const localProgress = (progress - k1.t) / span;
      const segmentEasing = easingOverride ?? k1.easing ?? "linear";
      const eased = evaluateEasing(localProgress, segmentEasing, k1.bezier);

      const s1 = k1.scale ?? 1;
      const s2 = k2.scale ?? 1;
      const x1 = k1.offsetX ?? 0;
      const x2 = k2.offsetX ?? 0;
      const y1 = k1.offsetY ?? 0;
      const y2 = k2.offsetY ?? 0;
      const r1 = k1.rotation ?? 0;
      const r2 = k2.rotation ?? 0;

      return {
        scale: s1 > 0 && s2 > 0 ? s1 * Math.pow(s2 / s1, eased) : lerp(s1, s2, eased),
        offsetX: normalizeZero(lerp(x1, x2, eased)),
        offsetY: normalizeZero(lerp(y1, y2, eased)),
        rotation: normalizeZero(lerp(r1, r2, eased)),
      };
    }
  }

  return toEval(last);
}

/**
 * Evaluates camera motion transform at a given local clip time.
 */
export function evaluateMotionAtTime(
  presetId: string,
  localTimeSec: number,
  durationSec: number,
  options?: EvaluateMotionOptions
): MotionEvaluation {
  const intensity = options?.intensity ?? 1;
  const coverClamp = options?.coverClamp ?? true;
  const progress =
    Number.isFinite(durationSec) && durationSec > 0 ? clamp01(localTimeSec / durationSec) : 0;

  let result: MotionEvaluation;

  hydrateCustomMotionPresets();
  const registeredAi = customAiPresetRegistry.get(presetId);

  if (options?.customKeyframes && options.customKeyframes.length > 0) {
    const scaled =
      intensity !== 1
        ? applyIntensityToKeyframes(options.customKeyframes, intensity)
        : options.customKeyframes;
    result = interpolateKeyframes(scaled, progress, options.easing);
  } else if (registeredAi?.keyframes && registeredAi.keyframes.length > 0) {
    const aiIntensity = options?.intensity ?? registeredAi.defaultIntensity ?? 1;
    const scaled =
      aiIntensity !== 1
        ? applyIntensityToKeyframes(registeredAi.keyframes, aiIntensity)
        : registeredAi.keyframes;
    result = interpolateKeyframes(scaled, progress, options?.easing ?? registeredAi.easing);
  } else if (presetId === "motion-drift") {
    result = evaluateOrganicDrift(localTimeSec, durationSec, intensity);
  } else {
    const keyframes = buildMotionKeyframesForPreset(presetId, durationSec, intensity);
    result = interpolateKeyframes(keyframes, progress, options?.easing);
  }

  return coverClamp ? clampMotionToCoverBounds(result) : result;
}

export interface CustomAiMotionPreset {
  id: string;
  name: string;
  shortLabel: string;
  description?: string;
  glsl?: GlTransitionId;
  glslBody?: string;
  keyframes?: MotionKeyframe[];
  outgoingKeyframes?: MotionKeyframe[];
  incomingKeyframes?: MotionKeyframe[];
  easing?: EasingType;
  bezier?: CubicBezierPoints;
  defaultIntensity?: number;
}

const CUSTOM_MOTIONS_STORAGE_KEY = "ai_editor_custom_motions";
const customAiPresetRegistry = new Map<string, CustomAiMotionPreset>();

function syncCustomPresetGlsl(preset: CustomAiMotionPreset): void {
  if (!preset.glslBody) return;
  try {
    registerCustomGlTransition({
      id: preset.glsl || preset.id,
      name: preset.name,
      body: preset.glslBody,
    });
  } catch {
    // ignore invalid custom GLSL during hydration
  }
}

function hydrateCustomMotionPresets(): void {
  if (customAiPresetRegistry.size > 0 || typeof localStorage === "undefined") return;
  try {
    const raw = localStorage.getItem(CUSTOM_MOTIONS_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      for (const p of parsed) {
        if (p && typeof p.id === "string" && typeof p.name === "string") {
          const preset = p as CustomAiMotionPreset;
          customAiPresetRegistry.set(preset.id, preset);
          syncCustomPresetGlsl(preset);
        }
      }
    }
  } catch {
    // ignore storage errors
  }
}

function persistCustomMotionPresets(): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(
      CUSTOM_MOTIONS_STORAGE_KEY,
      JSON.stringify(Array.from(customAiPresetRegistry.values()))
    );
  } catch {
    // ignore storage errors
  }
}

/**
 * Registers or updates a custom AI-generated motion preset at runtime and persists
 * it so both evaluateMotionAtTime/evaluateCutTransition and AI Playground can use it.
 */
export function registerCustomMotionPreset(preset: CustomAiMotionPreset): CustomAiMotionPreset {
  hydrateCustomMotionPresets();
  const normalized: CustomAiMotionPreset = preset.glslBody && !preset.glsl
    ? { ...preset, glsl: preset.id }
    : preset;
  syncCustomPresetGlsl(normalized);
  customAiPresetRegistry.set(normalized.id, normalized);
  persistCustomMotionPresets();
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("custom-motions-updated", { detail: normalized }));
  return normalized;
}

export function getCustomMotionPreset(presetId: string): CustomAiMotionPreset | undefined {
  hydrateCustomMotionPresets();
  return customAiPresetRegistry.get(presetId);
}

export function listCustomMotionPresets(): CustomAiMotionPreset[] {
  hydrateCustomMotionPresets();
  return Array.from(customAiPresetRegistry.values());
}

export function deleteCustomMotionPreset(presetId: string): boolean {
  hydrateCustomMotionPresets();
  const deleted = customAiPresetRegistry.delete(presetId);
  if (!deleted) return false;
  persistCustomMotionPresets();
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("custom-motions-updated", { detail: { id: presetId, deleted: true } }));
  }
  return true;
}

export function clearCustomMotionPresets(): void {
  customAiPresetRegistry.clear();
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.removeItem(CUSTOM_MOTIONS_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
  }
}

export const CUT_ADJACENCY_TOLERANCE_SEC = 0.25;

export interface CutClipMotionInput {
  id: string;
  start: number;
  duration: number;
  trackId?: string;
  type?: string;
  motionTransition?: {
    presetId: string;
    glsl?: string;
    duration: number;
    easing?: string;
    bezier?: CubicBezierPoints;
    intensity?: number;
    direction?: "left" | "right" | "up" | "down";
    position?: "between" | "in" | "out" | "full";
    customKeyframes?: MotionKeyframe[];
    outgoingKeyframes?: MotionKeyframe[];
    incomingKeyframes?: MotionKeyframe[];
  };
}

export function isDirectionalPreset(presetId: string): boolean {
  return (
    presetId === "motion-pan-left" ||
    presetId === "motion-pan-right" ||
    presetId === "motion-tilt-up" ||
    presetId === "motion-tilt-down" ||
    presetId === "motion-whip-pan" ||
    presetId === "motion-fly" ||
    presetId === "motion-push-transition" ||
    presetId === "motion-slide"
  );
}

/**
 * Transitions that composite both outgoing Clip A and incoming Clip B simultaneously
 * across [seam - span, seam + span] so there is never a black gap between clips.
 */
export function isDualClipTransition(presetId: string): boolean {
  return (
    presetId === "motion-push-transition" ||
    presetId === "motion-slide" ||
    presetId === "motion-dissolve" ||
    presetId === "motion-fly" ||
    presetId === "motion-iris"
  );
}

/** True when the cut needs both clips on screen at once. GLSL blends always sit across the seam. */
export function isDualTransition(mt: {
  presetId: string;
  glsl?: string;
  position?: string;
}): boolean {
  if (mt.glsl) return true;
  const custom = mt.presetId ? getCustomMotionPreset(mt.presetId) : undefined;
  if (custom?.glsl || custom?.glslBody) return true;
  const between = !mt.position || mt.position === "between" || mt.position === "full";
  return between && isDualClipTransition(mt.presetId);
}

/**
 * Shared adjacency check for cut-seam transitions on the same track.
 */
export function isAdjacentCut(
  prev: Pick<CutClipMotionInput, "id" | "start" | "duration" | "trackId">,
  next: Pick<CutClipMotionInput, "id" | "start" | "duration" | "trackId">,
  toleranceSec = CUT_ADJACENCY_TOLERANCE_SEC
): boolean {
  if (prev.id === next.id) return false;
  if ((prev.trackId || "v1") !== (next.trackId || "v1")) return false;
  const prevEnd = prev.start + prev.duration;
  return Math.abs(next.start - prevEnd) <= toleranceSec;
}

/**
 * Evaluates a real-editor cut-seam camera motion transition bridging two adjacent clips:
 * - "outgoing": [seamTime - span, seamTime] — accelerates (ease-in) into the cut
 * - "incoming": [seamTime, seamTime + span] — decelerates (ease-out) out of the cut
 * Uses exponential (log-space) scale interpolation and Cover-mode overflow clamping.
 */
export function evaluateCutTransition(
  presetId: string,
  currentTimeSec: number,
  seamTimeSec: number,
  durationSec: number,
  phase: "outgoing" | "incoming",
  options?: {
    intensity?: number;
    easing?: EasingType;
    bezier?: CubicBezierPoints;
    direction?: "left" | "right" | "up" | "down";
    coverClamp?: boolean;
    alignment?: "between" | "in" | "out";
    customKeyframes?: MotionKeyframe[];
    outgoingKeyframes?: MotionKeyframe[];
    incomingKeyframes?: MotionKeyframe[];
  }
): MotionEvaluation {
  const alignment = options?.alignment ?? "between";
  const span = alignment === "between" ? Math.max(0.05, durationSec / 2) : Math.max(0.05, durationSec);
  const intensity = Math.max(0, options?.intensity ?? 1);
  const coverClamp = options?.coverClamp ?? true;

  const rawProgress =
    phase === "outgoing"
      ? clamp01((currentTimeSec - (seamTimeSec - span)) / span)
      : clamp01((currentTimeSec - seamTimeSec) / span);

  const defaultEasing: EasingType = phase === "outgoing" ? "ease-in" : "ease-out";
  const t = evaluateEasing(rawProgress, options?.easing ?? defaultEasing, options?.bezier);

  let result: MotionEvaluation;

  hydrateCustomMotionPresets();
  const registeredAi = customAiPresetRegistry.get(presetId);
  const phaseKeyframes =
    phase === "outgoing"
      ? options?.outgoingKeyframes ?? registeredAi?.outgoingKeyframes
      : options?.incomingKeyframes ?? registeredAi?.incomingKeyframes;
  const activeCustomKeyframes =
    phaseKeyframes && phaseKeyframes.length > 0
      ? phaseKeyframes
      : options?.customKeyframes && options.customKeyframes.length > 0
        ? options.customKeyframes
        : registeredAi?.keyframes && registeredAi.keyframes.length > 0
          ? registeredAi.keyframes
          : null;

  const fullProgress = clamp01((currentTimeSec - (seamTimeSec - span)) / (2 * span));
  const tFull = evaluateEasing(
    fullProgress,
    options?.easing ?? "ease-in-out",
    options?.bezier
  );

  if (activeCustomKeyframes) {
    const scaled =
      intensity !== 1
        ? applyIntensityToKeyframes(activeCustomKeyframes, intensity)
        : activeCustomKeyframes;
    const kfProgress =
      phaseKeyframes && phaseKeyframes.length > 0
        ? rawProgress
        : alignment === "between"
          ? phase === "outgoing"
            ? rawProgress * 0.5
            : 0.5 + rawProgress * 0.5
          : rawProgress;
    result = interpolateKeyframes(scaled, kfProgress, options?.easing);
  } else if (presetId === "motion-drift") {
    const localTime =
      alignment === "between"
        ? currentTimeSec - (seamTimeSec - span)
        : phase === "outgoing"
          ? currentTimeSec - (seamTimeSec - span)
          : currentTimeSec - seamTimeSec;
    const totalDriftDur = alignment === "between" ? span * 2 : span;
    const base = evaluateOrganicDrift(localTime, totalDriftDur, intensity);
    // Taper drift amplitude at start/end of the transition window
    const env = Math.sin(Math.PI * clamp01(localTime / totalDriftDur));
    result = {
      scale: 1 + (base.scale - 1) * env,
      offsetX: base.offsetX * env,
      offsetY: base.offsetY * env,
      rotation: base.rotation * env,
    };
  } else if (presetId === "motion-fade") {
    // Fade: fade out to black, then fade in from black
    const opacity =
      alignment === "between"
        ? phase === "outgoing"
          ? 1 - t
          : t
        : phase === "outgoing"
          ? 1 - t
          : t;
    result = { scale: 1, offsetX: 0, offsetY: 0, rotation: 0, opacity: clamp01(opacity) };
  } else if (presetId === "motion-fly") {
    // Fly: dual-clip cross-fly (Clip A stays underneath, Clip B flies in on top with zero black)
    const dir = options?.direction || "right";
    const signX = dir === "left" ? -1 : dir === "right" ? 1 : 0;
    const signY = dir === "up" ? -1 : dir === "down" ? 1 : 0;
    const dist = 0.25 * intensity;
    const zoom = 1 + 0.08 * intensity;
    if (alignment === "between") {
      if (phase === "outgoing") {
        return {
          scale: 1,
          offsetX: 0,
          offsetY: 0,
          rotation: 0,
          opacity: clamp01(1 - 0.35 * tFull),
        };
      }
      return {
        scale: zoom * Math.pow(1 / zoom, tFull),
        offsetX: -signX * dist * (1 - tFull),
        offsetY: -signY * dist * (1 - tFull),
        rotation: 0,
        opacity: clamp01(tFull),
      };
    }
    if (phase === "outgoing") {
      return {
        scale: Math.pow(zoom, t),
        offsetX: signX * dist * t,
        offsetY: signY * dist * t,
        rotation: 0,
        opacity: clamp01(1 - t),
      };
    }
    return {
      scale: zoom * Math.pow(1 / zoom, t),
      offsetX: -signX * dist * (1 - t),
      offsetY: -signY * dist * (1 - t),
      rotation: 0,
      opacity: clamp01(t),
    };
  } else if (presetId === "motion-push-transition") {
    // Push: Clip B pushes Clip A off-screen simultaneously across [seam - span, seam + span] (zero black)
    const dir = options?.direction || "left";
    const signX = dir === "left" ? -1 : dir === "right" ? 1 : 0;
    const signY = dir === "up" ? -1 : dir === "down" ? 1 : 0;
    if (alignment === "between") {
      if (phase === "outgoing") {
        return {
          scale: 1,
          offsetX: signX * tFull,
          offsetY: signY * tFull,
          rotation: 0,
          opacity: 1,
        };
      }
      return {
        scale: 1,
        offsetX: -signX * (1 - tFull),
        offsetY: -signY * (1 - tFull),
        rotation: 0,
        opacity: 1,
      };
    }
    if (phase === "outgoing") {
      return { scale: 1, offsetX: signX * t, offsetY: signY * t, rotation: 0, opacity: 1 };
    }
    return {
      scale: 1,
      offsetX: -signX * (1 - t),
      offsetY: -signY * (1 - t),
      rotation: 0,
      opacity: 1,
    };
  } else if (presetId === "motion-slide") {
    // Slide: Clip A stays underneath while Clip B wipes in over it (zero black)
    const dir = options?.direction || "right";
    if (alignment === "between") {
      if (phase === "outgoing") {
        result = { scale: 1, offsetX: 0, offsetY: 0, rotation: 0, opacity: 1 };
      } else {
        const pctIn = ((1 - tFull) * 100).toFixed(2);
        const clipPath =
          dir === "left"
            ? `inset(0 0 0 ${pctIn}%)`
            : dir === "right"
              ? `inset(0 ${pctIn}% 0 0)`
              : dir === "up"
                ? `inset(${pctIn}% 0 0 0)`
                : `inset(0 0 ${pctIn}% 0)`;
        result = { scale: 1, offsetX: 0, offsetY: 0, rotation: 0, opacity: 1, clipPath };
      }
    } else {
      const pctOut = (t * 100).toFixed(2);
      const pctIn = ((1 - t) * 100).toFixed(2);
      const clipPath =
        phase === "outgoing"
          ? dir === "left"
            ? `inset(0 ${pctOut}% 0 0)`
            : dir === "right"
              ? `inset(0 0 0 ${pctOut}%)`
              : dir === "up"
                ? `inset(0 0 ${pctOut}% 0)`
                : `inset(${pctOut}% 0 0 0)`
          : dir === "left"
            ? `inset(0 0 0 ${pctIn}%)`
            : dir === "right"
              ? `inset(0 ${pctIn}% 0 0)`
              : dir === "up"
                ? `inset(${pctIn}% 0 0 0)`
                : `inset(0 0 ${pctIn}% 0)`;
      result = { scale: 1, offsetX: 0, offsetY: 0, rotation: 0, clipPath };
    }
  } else if (presetId === "motion-dissolve") {
    // Dissolve: Clip A stays underneath, Clip B cross-dissolves 0 -> 1 on top (zero black)
    if (alignment === "between") {
      result =
        phase === "outgoing"
          ? { scale: 1, offsetX: 0, offsetY: 0, rotation: 0, opacity: 1 }
          : {
              scale: 1 + 0.03 * intensity * (1 - tFull),
              offsetX: 0,
              offsetY: 0,
              rotation: 0,
              opacity: clamp01(tFull),
            };
    } else {
      const opacity = phase === "outgoing" ? 1 - 0.85 * t : 0.15 + 0.85 * t;
      result = { scale: 1, offsetX: 0, offsetY: 0, rotation: 0, opacity: clamp01(opacity) };
    }
  } else if (presetId === "motion-flash") {
    // Flash: sharp opacity dip + scale punch right at the cut seam
    const opacity =
      phase === "outgoing"
        ? 1 - 0.9 * Math.pow(t, 2)
        : 0.1 + 0.9 * (1 - Math.pow(1 - t, 2));
    const peak = 1 + 0.12 * intensity;
    const scale = phase === "outgoing" ? Math.pow(peak, t) : peak * Math.pow(1 / peak, t);
    result = { scale, offsetX: 0, offsetY: 0, rotation: 0, opacity: clamp01(opacity) };
  } else if (presetId === "motion-iris") {
    // Iris Reveal: Clip A stays underneath while Clip B opens circularly on top (zero black)
    if (alignment === "between") {
      result =
        phase === "outgoing"
          ? { scale: 1, offsetX: 0, offsetY: 0, rotation: 0, opacity: 1 }
          : {
              scale: 1,
              offsetX: 0,
              offsetY: 0,
              rotation: 0,
              opacity: 1,
              clipPath: `circle(${Math.max(0, tFull * 75).toFixed(2)}% at 50% 50%)`,
            };
    } else {
      const pct =
        phase === "outgoing"
          ? Math.max(0, (1 - t) * 75).toFixed(2)
          : Math.max(0, t * 75).toFixed(2);
      result = {
        scale: 1,
        offsetX: 0,
        offsetY: 0,
        rotation: 0,
        clipPath: `circle(${pct}% at 50% 50%)`,
      };
    }
  } else if (presetId === "motion-spin") {
    // Spin: dynamic rotational spin into/out of the cut with cover-safe zoom
    const coverScale = 1 + 0.35 * intensity;
    const maxRot = 18 * intensity;
    if (alignment === "between") {
      result =
        phase === "outgoing"
          ? { scale: Math.pow(coverScale, t), offsetX: 0, offsetY: 0, rotation: maxRot * t }
          : {
              scale: coverScale * Math.pow(1 / coverScale, t),
              offsetX: 0,
              offsetY: 0,
              rotation: -maxRot * (1 - t),
            };
    } else {
      const env = Math.sin(Math.PI * rawProgress);
      result = {
        scale: 1 + (coverScale - 1) * env,
        offsetX: 0,
        offsetY: 0,
        rotation: maxRot * env,
      };
    }
  } else if (isDirectionalPreset(presetId)) {
    const isWhip = presetId === "motion-whip-pan";
    const dir =
      options?.direction ||
      (presetId === "motion-pan-right" || isWhip
        ? "right"
        : presetId === "motion-tilt-up"
          ? "up"
          : presetId === "motion-tilt-down"
            ? "down"
            : "left");
    const preZoom = isWhip ? 1 + 0.34 * intensity : 1 + 0.28 * intensity;
    const maxCoverTravel = Math.max(0, (preZoom - 1) / (2 * preZoom));
    const travel = Math.min((isWhip ? 0.14 : 0.11) * intensity, maxCoverTravel);
    const signX = dir === "left" ? -1 : dir === "right" ? 1 : 0;
    const signY = dir === "up" ? -1 : dir === "down" ? 1 : 0;

    if (alignment === "between") {
      if (phase === "outgoing") {
        // Smoothly ramp scale 1.0 -> preZoom while panning into cut (no sudden zoom pop)
        result = {
          scale: Math.pow(preZoom, t),
          offsetX: signX * travel * t,
          offsetY: signY * travel * t,
          rotation: 0,
        };
      } else {
        // Enter from opposite side and settle scale preZoom -> 1.0 smoothly
        result = {
          scale: preZoom * Math.pow(1 / preZoom, t),
          offsetX: -signX * travel * (1 - t),
          offsetY: -signY * travel * (1 - t),
          rotation: 0,
        };
      }
    } else {
      // Single-clip End/Start pan: ramp overflow smoothly via sin(pi*t) so scale starts & ends at 1.0
      const env = Math.sin(Math.PI * rawProgress);
      const scaleRamp = 1 + (preZoom - 1) * env;
      const offsetRamp = phase === "outgoing" ? t : -(1 - t);
      result = {
        scale: scaleRamp,
        offsetX: signX * travel * offsetRamp,
        offsetY: signY * travel * offsetRamp,
        rotation: 0,
      };
    }
  } else if (presetId === "motion-crash-zoom") {
    // Crash Zoom: fast high-impact punch zoom into the cut (1 -> peak outgoing, peak -> 1 incoming)
    const peak = 1 + 0.45 * intensity;
    if (phase === "outgoing") {
      result = {
        scale: Math.pow(peak, t),
        offsetX: 0,
        offsetY: 0,
        rotation: 0,
      };
    } else {
      result = {
        scale: peak * Math.pow(1 / peak, t),
        offsetX: 0,
        offsetY: 0,
        rotation: 0,
      };
    }
  } else if (presetId === "motion-dutch-tilt") {
    // Dutch Tilt: subtle dynamic rotational roll (±3.5° * intensity) with cover-safe scale
    const coverScale = 1 + 0.14 * intensity;
    const maxRot = 3.5 * intensity;
    if (alignment === "between") {
      if (phase === "outgoing") {
        result = {
          scale: Math.pow(coverScale, t),
          offsetX: 0,
          offsetY: 0,
          rotation: -maxRot * t,
        };
      } else {
        result = {
          scale: coverScale * Math.pow(1 / coverScale, t),
          offsetX: 0,
          offsetY: 0,
          rotation: maxRot * (1 - t),
        };
      }
    } else {
      const env = Math.sin(Math.PI * rawProgress);
      result = {
        scale: 1 + (coverScale - 1) * env,
        offsetX: 0,
        offsetY: 0,
        rotation: (phase === "outgoing" ? -maxRot : maxRot) * env,
      };
    }
  } else if (presetId === "motion-breathing") {
    // Breathing Zoom: subtle organic scale pulse (1.0 -> 1.06 * intensity -> 1.0)
    const peak = 1 + 0.06 * intensity;
    if (alignment === "between") {
      result = {
        scale: phase === "outgoing" ? Math.pow(peak, t) : peak * Math.pow(1 / peak, t),
        offsetX: 0,
        offsetY: 0,
        rotation: 0,
      };
    } else {
      const env = Math.sin(Math.PI * rawProgress);
      result = {
        scale: 1 + (peak - 1) * env,
        offsetX: 0,
        offsetY: 0,
        rotation: 0,
      };
    }
  } else if (presetId === "motion-pull-back") {
    const peak = 1 + 0.22 * intensity;
    if (alignment === "between") {
      if (phase === "outgoing") {
        // Pull-Back Reveal: outgoing clip stays identity; reveal happens on incoming clip
        result = { scale: 1, offsetX: 0, offsetY: 0, rotation: 0 };
      } else {
        result = {
          scale: peak * Math.pow(1 / peak, t),
          offsetX: 0,
          offsetY: 0,
          rotation: 0,
        };
      }
    } else if (phase === "outgoing") {
      // Outgoing "out" alignment starts at 1.0 (no pop) and eases smoothly back to 1.0
      const env = Math.sin(Math.PI * rawProgress);
      result = {
        scale: 1 + (peak - 1) * env,
        offsetX: 0,
        offsetY: 0,
        rotation: 0,
      };
    } else {
      // Incoming "in" alignment starts zoomed in at peak and pulls back smoothly to 1.0
      result = {
        scale: peak * Math.pow(1 / peak, t),
        offsetX: 0,
        offsetY: 0,
        rotation: 0,
      };
    }
  } else if (presetId === "motion-cinematic-push") {
    // Cinematic Push-In: slow continuous push on both sides (incoming starts at 1.0, no punch)
    const peak = 1 + 0.18 * intensity;
    if (alignment === "between") {
      result = {
        scale: Math.pow(peak, t),
        offsetX: 0,
        offsetY: 0,
        rotation: 0,
      };
    } else {
      // Single-clip End/Start push: smooth bell curve 1.0 -> peak -> 1.0 so it never snaps on exit
      const env = Math.sin(Math.PI * rawProgress);
      result = {
        scale: 1 + (peak - 1) * env,
        offsetX: 0,
        offsetY: 0,
        rotation: 0,
      };
    }
  } else {
    // motion-zoom-in (Dynamic Zoom): strong log-space zoom punch into cut, settle out
    const peak = 1 + 0.3 * intensity;
    if (phase === "outgoing") {
      result = {
        scale: Math.pow(peak, t),
        offsetX: 0,
        offsetY: 0,
        rotation: 0,
      };
    } else {
      result = {
        scale: peak * Math.pow(1 / peak, t),
        offsetX: 0,
        offsetY: 0,
        rotation: 0,
      };
    }
  }

  return coverClamp ? clampMotionToCoverBounds(result) : result;
}

/**
 * Evaluates both incoming (clip.motionTransition at clip.start) and outgoing
 * (adjacent next clip's motionTransition at clip.start + clip.duration) independently
 * and combines them so player and exporter share identical cut-seam math.
 */
export function getCutMotionForClip(
  clip: CutClipMotionInput,
  clips: readonly CutClipMotionInput[],
  effectiveTime: number
): MotionEvaluation | null {
  const clipEnd = clip.start + clip.duration;
  // Shader transitions move no layers; the compositor blends the two pictures.
  const mt = clip.motionTransition?.glsl ? undefined : clip.motionTransition;
  const hasIncomingTransition = Boolean(mt && mt.position !== "out");

  const nextAdjacent = clips.find(
    (n) => Boolean(n.motionTransition) && !n.motionTransition?.glsl && isAdjacentCut(clip, n)
  );
  const nextMt = nextAdjacent?.motionTransition;
  const hasOutgoingTransition = Boolean(nextMt && nextMt.position !== "in");

  // Cap spans to clip.duration (or half of it when both incoming and outgoing apply)
  const maxSpan =
    hasIncomingTransition && hasOutgoingTransition
      ? Math.max(0.05, clip.duration / 2)
      : Math.max(0.05, clip.duration);

  const evaluations: MotionEvaluation[] = [];

  if (mt && hasIncomingTransition) {
    const mtDur = Math.max(0.2, mt.duration || 1.5);
    const align: "between" | "in" | "out" =
      mt.position === "in" || mt.position === "out" ? mt.position : "between";
    const rawSpan = align === "between" ? mtDur / 2 : mtDur;
    const inSpan = Math.min(rawSpan, maxSpan);
    const effectiveDur = align === "between" ? inSpan * 2 : inSpan;

    const inDual = align === "between" && isDualClipTransition(mt.presetId);
    const inStart = inDual ? clip.start - inSpan : clip.start;

    if (effectiveTime >= inStart && effectiveTime <= clip.start + inSpan) {
      const isDirectional = isDirectionalPreset(mt.presetId);
      evaluations.push(
        evaluateCutTransition(mt.presetId, effectiveTime, clip.start, effectiveDur, "incoming", {
          intensity: mt.intensity,
          easing: mt.easing as EasingType | undefined,
          bezier: mt.bezier,
          direction: isDirectional ? mt.direction : undefined,
          alignment: align,
          coverClamp: true,
          customKeyframes: mt.customKeyframes,
          outgoingKeyframes: mt.outgoingKeyframes,
          incomingKeyframes: mt.incomingKeyframes,
        })
      );
    }
  }

  if (nextAdjacent && nextMt && hasOutgoingTransition) {
    const nextDur = Math.max(0.2, nextMt.duration || 1.5);
    const align: "between" | "in" | "out" =
      nextMt.position === "in" || nextMt.position === "out" ? nextMt.position : "between";
    const rawSpan = align === "between" ? nextDur / 2 : nextDur;
    const outSpan = Math.min(rawSpan, maxSpan);
    const effectiveDur = align === "between" ? outSpan * 2 : outSpan;

    const outDual = align === "between" && isDualClipTransition(nextMt.presetId);
    const outEnd = outDual ? clipEnd + outSpan : clipEnd;

    if (effectiveTime >= clipEnd - outSpan && effectiveTime <= outEnd) {
      const isDirectional = isDirectionalPreset(nextMt.presetId);
      evaluations.push(
        evaluateCutTransition(nextMt.presetId, effectiveTime, clipEnd, effectiveDur, "outgoing", {
          intensity: nextMt.intensity,
          easing: nextMt.easing as EasingType | undefined,
          bezier: nextMt.bezier,
          direction: isDirectional ? nextMt.direction : undefined,
          alignment: align,
          coverClamp: true,
          customKeyframes: nextMt.customKeyframes,
          outgoingKeyframes: nextMt.outgoingKeyframes,
          incomingKeyframes: nextMt.incomingKeyframes,
        })
      );
    }
  }

  if (evaluations.length === 0) return null;
  if (evaluations.length === 1) return evaluations[0];

  const combined: MotionEvaluation = {
    scale: evaluations.reduce((acc, e) => acc * e.scale, 1),
    offsetX: evaluations.reduce((acc, e) => acc + e.offsetX, 0),
    offsetY: evaluations.reduce((acc, e) => acc + e.offsetY, 0),
    rotation: evaluations.reduce((acc, e) => acc + e.rotation, 0),
    ...(evaluations.some((e) => e.opacity !== undefined)
      ? { opacity: evaluations.reduce((acc, e) => acc * (e.opacity ?? 1), 1) }
      : {}),
    ...(evaluations[0].clipPath || evaluations[1].clipPath
      ? { clipPath: evaluations[1].clipPath || evaluations[0].clipPath }
      : {}),
  };
  if (
    (mt && (mt.presetId === "motion-push-transition" || mt.presetId === "motion-fly")) ||
    (nextMt && (nextMt.presetId === "motion-push-transition" || nextMt.presetId === "motion-fly"))
  ) {
    return combined;
  }
  return clampMotionToCoverBounds(combined);
}

function interpolateScalarKeyframes(
  kfs: Array<{ time: number; value: number; easing?: string }> | undefined,
  localTime: number,
  duration: number
): number | undefined {
  if (!kfs || kfs.length === 0) return undefined;
  const sorted = [...kfs].sort((a, b) => a.time - b.time);
  const t = Math.max(0, Math.min(duration, localTime));
  if (t <= sorted[0].time) return sorted[0].value;
  if (t >= sorted[sorted.length - 1].time) return sorted[sorted.length - 1].value;
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (t >= a.time && t <= b.time) {
      const span = Math.max(0.0001, b.time - a.time);
      const p = evaluateEasing((t - a.time) / span, (b.easing as EasingType) || "ease-in-out");
      return a.value + (b.value - a.value) * p;
    }
  }
  return sorted[sorted.length - 1].value;
}

function interpolateVec2Keyframes(
  kfs: Array<{ time: number; value: { x: number; y: number }; easing?: string }> | undefined,
  localTime: number,
  duration: number
): { x: number; y: number } | undefined {
  if (!kfs || kfs.length === 0) return undefined;
  const sorted = [...kfs].sort((a, b) => a.time - b.time);
  const t = Math.max(0, Math.min(duration, localTime));
  if (t <= sorted[0].time) return sorted[0].value;
  if (t >= sorted[sorted.length - 1].time) return sorted[sorted.length - 1].value;
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (t >= a.time && t <= b.time) {
      const span = Math.max(0.0001, b.time - a.time);
      const p = evaluateEasing((t - a.time) / span, (b.easing as EasingType) || "ease-in-out");
      return {
        x: a.value.x + (b.value.x - a.value.x) * p,
        y: a.value.y + (b.value.y - a.value.y) * p,
      };
    }
  }
  return sorted[sorted.length - 1].value;
}

/**
 * Evaluates ClipTransform keyframes (position, scale, opacity, rotation) at a clip's local time.
 */
export function evaluateTransformKeyframes(
  transform: {
    position?: { x: number; y: number };
    scale?: { x: number; y: number };
    opacity?: number;
    rotation?: number;
    keyframes?: {
      position?: Array<{ time: number; value: { x: number; y: number }; easing?: string }>;
      scale?: Array<{ time: number; value: { x: number; y: number }; easing?: string }>;
      opacity?: Array<{ time: number; value: number; easing?: string }>;
      rotation?: Array<{ time: number; value: number; easing?: string }>;
    };
  } | undefined,
  localTimeSec: number,
  durationSec: number
): {
  position?: { x: number; y: number };
  scale?: { x: number; y: number };
  opacity?: number;
  rotation?: number;
} {
  const kf = transform?.keyframes;
  if (!kf) return {};
  return {
    position: interpolateVec2Keyframes(kf.position, localTimeSec, durationSec),
    scale: interpolateVec2Keyframes(kf.scale, localTimeSec, durationSec),
    opacity: interpolateScalarKeyframes(kf.opacity, localTimeSec, durationSec),
    rotation: interpolateScalarKeyframes(kf.rotation, localTimeSec, durationSec),
  };
}
