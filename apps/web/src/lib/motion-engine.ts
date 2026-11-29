export type EasingType = "linear" | "ease-in" | "ease-out" | "ease-in-out" | "cubic-bezier";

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
  const maxOffset = Math.max(0, (safeScale - 1) / (2 * safeScale));

  const clampOffset = (val: number) => {
    if (!Number.isFinite(val)) return 0;
    if (val > maxOffset) return normalizeZero(maxOffset);
    if (val < -maxOffset) return normalizeZero(-maxOffset);
    return normalizeZero(val);
  };

  return {
    scale: safeScale,
    offsetX: clampOffset(evalResult.offsetX),
    offsetY: clampOffset(evalResult.offsetY),
    rotation: Number.isFinite(evalResult.rotation) ? normalizeZero(evalResult.rotation) : 0,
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
        scale: lerp(s1, s2, eased),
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

  if (options?.customKeyframes && options.customKeyframes.length > 0) {
    const scaled =
      intensity !== 1
        ? applyIntensityToKeyframes(options.customKeyframes, intensity)
        : options.customKeyframes;
    result = interpolateKeyframes(scaled, progress, options.easing);
  } else if (presetId === "motion-drift") {
    result = evaluateOrganicDrift(localTimeSec, durationSec, intensity);
  } else {
    const keyframes = buildMotionKeyframesForPreset(presetId, durationSec, intensity);
    result = interpolateKeyframes(keyframes, progress, options?.easing);
  }

  return coverClamp ? clampMotionToCoverBounds(result) : result;
}
