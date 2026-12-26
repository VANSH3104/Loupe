/**
 * Text Animation Presets, Font Catalog & Deterministic Frame Evaluator
 *
 * Provides the font families, 16 categorized text animation presets, and
 * frame-accurate evaluation for In / Hold / Out phases.
 */

export type TextAnimationCategory = "basics" | "reveal" | "move" | "scale-spin";

export type TextAnimationId =
  | "none"
  | "fade"
  | "blur-in"
  | "breathe"
  | "typewriter"
  | "glitch"
  | "wipe"
  | "rise-up"
  | "drop-in"
  | "slide-left"
  | "slide-right"
  | "settle-up"
  | "settle-down"
  | "zoom-in"
  | "zoom-out"
  | "pop-in"
  | "focus-pop"
  | "rotate-in"
  | "bounce"
  | "pulse"
  | "slam"
  | "swing-in"
  | "elastic-pop"
  | "whip-left"
  | "whip-right"
  | "cinematic-rise"
  | "float";

export interface EditorFontFamily {
  id: string;
  name: string;
  family: string;
  category: "sans" | "display" | "serif" | "handwriting" | "mono";
  weights: number[];
}

/**
 * Curated editor font families combining Vedit display/handwriting fonts
 * and Loupe / AI Edit Studio UI & editorial fonts.
 */
export const EDITOR_FONT_FAMILIES: readonly EditorFontFamily[] = [
  {
    id: "inter",
    name: "Inter",
    family: "'Inter', system-ui, sans-serif",
    category: "sans",
    weights: [400, 500, 600, 700, 800, 900],
  },
  {
    id: "space-grotesk",
    name: "Space Grotesk",
    family: "'Space Grotesk', system-ui, sans-serif",
    category: "sans",
    weights: [400, 500, 600, 700],
  },
  {
    id: "jetbrains-mono",
    name: "JetBrains Mono",
    family: "'JetBrains Mono', monospace",
    category: "mono",
    weights: [400, 500, 600, 700, 800],
  },
  {
    id: "montserrat",
    name: "Montserrat",
    family: "'Montserrat', sans-serif",
    category: "sans",
    weights: [400, 500, 600, 700, 800, 900],
  },
  {
    id: "poppins",
    name: "Poppins",
    family: "'Poppins', sans-serif",
    category: "sans",
    weights: [400, 500, 600, 700, 800, 900],
  },
  {
    id: "bebas-neue",
    name: "Bebas Neue",
    family: "'Bebas Neue', sans-serif",
    category: "display",
    weights: [400],
  },
  {
    id: "anton",
    name: "Anton",
    family: "'Anton', sans-serif",
    category: "display",
    weights: [400],
  },
  {
    id: "archivo-black",
    name: "Archivo Black",
    family: "'Archivo Black', sans-serif",
    category: "display",
    weights: [400],
  },
  {
    id: "dm-serif-display",
    name: "DM Serif Display",
    family: "'DM Serif Display', serif",
    category: "serif",
    weights: [400],
  },
  {
    id: "bangers",
    name: "Bangers",
    family: "'Bangers', cursive",
    category: "display",
    weights: [400],
  },
  {
    id: "pacifico",
    name: "Pacifico",
    family: "'Pacifico', cursive",
    category: "handwriting",
    weights: [400],
  },
  {
    id: "permanent-marker",
    name: "Permanent Marker",
    family: "'Permanent Marker', cursive",
    category: "handwriting",
    weights: [400],
  },
] as const;

export interface TextAnimationPreset {
  id: TextAnimationId;
  name: string;
  category: TextAnimationCategory;
  defaultDuration: number;
}

/**
 * All text animation presets grouped across 4 categories.
 */
export const TEXT_ANIMATION_PRESETS: readonly TextAnimationPreset[] = [
  // Basics (4)
  { id: "none", name: "None", category: "basics", defaultDuration: 0 },
  { id: "fade", name: "Fade", category: "basics", defaultDuration: 0.45 },
  { id: "blur-in", name: "Blur In", category: "basics", defaultDuration: 0.5 },
  { id: "breathe", name: "Breathe", category: "basics", defaultDuration: 0.5 },
  { id: "float", name: "Float", category: "basics", defaultDuration: 0.6 },

  // Reveal (3)
  { id: "typewriter", name: "Typewriter", category: "reveal", defaultDuration: 0.9 },
  { id: "glitch", name: "Glitch", category: "reveal", defaultDuration: 0.55 },
  { id: "wipe", name: "Wipe Reveal", category: "reveal", defaultDuration: 0.55 },

  // Move (6)
  { id: "rise-up", name: "Rise Up", category: "move", defaultDuration: 0.45 },
  { id: "drop-in", name: "Drop In", category: "move", defaultDuration: 0.45 },
  { id: "slide-left", name: "Slide In Left", category: "move", defaultDuration: 0.45 },
  { id: "slide-right", name: "Slide In Right", category: "move", defaultDuration: 0.45 },
  { id: "settle-up", name: "Settle Up", category: "move", defaultDuration: 0.5 },
  { id: "settle-down", name: "Settle Down", category: "move", defaultDuration: 0.5 },
  { id: "whip-left", name: "Whip Left", category: "move", defaultDuration: 0.35 },
  { id: "whip-right", name: "Whip Right", category: "move", defaultDuration: 0.35 },
  { id: "cinematic-rise", name: "Cinematic Rise", category: "move", defaultDuration: 0.7 },

  // Scale & Spin (7)
  { id: "zoom-in", name: "Zoom In", category: "scale-spin", defaultDuration: 0.45 },
  { id: "zoom-out", name: "Zoom Out", category: "scale-spin", defaultDuration: 0.45 },
  { id: "pop-in", name: "Pop In", category: "scale-spin", defaultDuration: 0.45 },
  { id: "focus-pop", name: "Focus Pop", category: "scale-spin", defaultDuration: 0.5 },
  { id: "rotate-in", name: "Rotate In", category: "scale-spin", defaultDuration: 0.5 },
  { id: "bounce", name: "Bounce In", category: "scale-spin", defaultDuration: 0.55 },
  { id: "pulse", name: "Beat Pulse", category: "scale-spin", defaultDuration: 0.5 },
  { id: "slam", name: "Slam", category: "scale-spin", defaultDuration: 0.3 },
  { id: "swing-in", name: "Swing In", category: "scale-spin", defaultDuration: 0.6 },
  { id: "elastic-pop", name: "Elastic Pop", category: "scale-spin", defaultDuration: 0.7 },
] as const;

export interface TextAnimationEvalConfig {
  animationIn?: TextAnimationId;
  animationOut?: TextAnimationId;
  animationDuration?: number;
  outDuration?: number;
  easing?: string;
}

export interface TextAnimationFrame {
  opacity: number;
  translateX: number;
  translateY: number;
  scale: number;
  rotation: number;
  blurPx: number;
  visibleCharsRatio: number;
  glitchOffsetPx: number;
}

const IDENTITY_FRAME: TextAnimationFrame = {
  opacity: 1,
  translateX: 0,
  translateY: 0,
  scale: 1,
  rotation: 0,
  blurPx: 0,
  visibleCharsRatio: 1,
  glitchOffsetPx: 0,
};

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function applyEasing(rawT: number, easing?: string): number {
  const t = clamp01(rawT);
  switch (easing) {
    case "linear":
      return t;
    case "ease-in":
      return t * t * t;
    case "ease-in-out":
      return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    case "back-out":
    case "spring": {
      const c1 = 1.70158;
      const c3 = c1 + 1;
      return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
    }
    case "ease-out":
    default:
      return 1 - Math.pow(1 - t, 3);
  }
}

export interface TextAnimationPresetParams {
  opacityScale?: number;
  translateX?: number;
  translateY?: number;
  scaleFrom?: number;
  rotation?: number;
  blurPx?: number;
  glitchFreq?: number;
  glitchAmp?: number;
}

/**
 * Shared preset motion parameters for `evaluatePresetAtVisibility`.
 * Keeping all amplitudes, scales, blurs, and rotations in one table ensures
 * preview and export stay in sync when tuning presets.
 */
export const TEXT_ANIMATION_PRESET_PARAMS: Partial<Record<TextAnimationId, TextAnimationPresetParams>> = {
  "blur-in": { blurPx: 14 },
  glitch: { glitchFreq: 47.3, glitchAmp: 14 },
  "rise-up": { opacityScale: 1.25, translateY: 48 },
  "drop-in": { opacityScale: 1.25, translateY: -48 },
  "slide-left": { opacityScale: 1.25, translateX: -80 },
  "slide-right": { opacityScale: 1.25, translateX: 80 },
  "settle-up": { translateY: 18 },
  "settle-down": { translateY: -18 },
  "zoom-in": { opacityScale: 1.2, scaleFrom: 0.6 },
  "zoom-out": { opacityScale: 1.2, scaleFrom: 1.4 },
  "pop-in": { opacityScale: 1.8, scaleFrom: 0.5 },
  "focus-pop": { scaleFrom: 1.18, blurPx: 10 },
  "rotate-in": { opacityScale: 1.2, rotation: -18, scaleFrom: 0.85 },
  bounce: { opacityScale: 1.6, scaleFrom: 0.4 },
  breathe: { scaleFrom: 0.96, translateY: 10 },
  pulse: { scaleFrom: 0.92 },
  slam: { opacityScale: 2.2, scaleFrom: 2.4, blurPx: 8 },
  "swing-in": { opacityScale: 1.6, rotation: -35, translateY: -20, scaleFrom: 0.9 },
  "elastic-pop": { opacityScale: 2, scaleFrom: 0.5 },
  "whip-left": { opacityScale: 2, translateX: -240, blurPx: 12 },
  "whip-right": { opacityScale: 2, translateX: 240, blurPx: 12 },
  "cinematic-rise": { translateY: 28, scaleFrom: 1.08, blurPx: 16 },
  float: { translateY: 10 },
};

/**
 * Evaluate a single preset at `visibility` in [0, 1], where 0 is hidden/off-stage
 * and 1 is fully settled at identity.
 */
function evaluatePresetAtVisibility(
  presetId: TextAnimationId,
  rawProgress: number,
  visibility: number,
  phase: "in" | "out",
): TextAnimationFrame {
  const v = clamp01(visibility);
  const inv = 1 - v;
  // On exit, directional move animations continue in their natural travel direction.
  const dirSign = phase === "in" ? 1 : -1;
  const p = TEXT_ANIMATION_PRESET_PARAMS[presetId];

  switch (presetId) {
    case "none":
      return { ...IDENTITY_FRAME };

    case "fade":
      return { ...IDENTITY_FRAME, opacity: v };

    case "blur-in":
      return { ...IDENTITY_FRAME, opacity: v, blurPx: inv * (p?.blurPx ?? 14) };

    case "typewriter":
      return {
        ...IDENTITY_FRAME,
        visibleCharsRatio: phase === "in" ? clamp01(rawProgress) : v,
      };

    case "wipe":
      return {
        ...IDENTITY_FRAME,
        visibleCharsRatio: v,
      };

    case "glitch": {
      const freq = p?.glitchFreq ?? 47.3;
      const amp = p?.glitchAmp ?? 14;
      const jitter = inv > 0.001 ? Math.sin(rawProgress * freq) * inv * amp : 0;
      return {
        ...IDENTITY_FRAME,
        opacity: v < 0.2 ? 0.4 + v * 3 : 1,
        translateX: jitter * 0.4,
        glitchOffsetPx: jitter,
      };
    }

    case "rise-up":
    case "drop-in":
      return {
        ...IDENTITY_FRAME,
        opacity: clamp01(v * (p?.opacityScale ?? 1.25)),
        translateY: inv * (p?.translateY ?? 48) * dirSign,
      };

    case "slide-left":
    case "slide-right":
      return {
        ...IDENTITY_FRAME,
        opacity: clamp01(v * (p?.opacityScale ?? 1.25)),
        translateX: inv * (p?.translateX ?? 80) * dirSign,
      };

    case "settle-up":
    case "settle-down":
      return {
        ...IDENTITY_FRAME,
        opacity: v,
        translateY: inv * (p?.translateY ?? 18) * dirSign,
      };

    case "zoom-in":
    case "zoom-out": {
      const s0 = p?.scaleFrom ?? 0.6;
      return {
        ...IDENTITY_FRAME,
        opacity: clamp01(v * (p?.opacityScale ?? 1.2)),
        scale: s0 + (1 - s0) * v,
      };
    }

    case "pop-in": {
      const s0 = p?.scaleFrom ?? 0.5;
      const backProgress =
        phase === "in"
          ? applyEasing(rawProgress, "back-out")
          : 1 - applyEasing(rawProgress, "ease-in");
      return {
        ...IDENTITY_FRAME,
        opacity: clamp01(v * (p?.opacityScale ?? 1.8)),
        scale: s0 + (1 - s0) * backProgress,
      };
    }

    case "focus-pop": {
      const s0 = p?.scaleFrom ?? 1.18;
      return {
        ...IDENTITY_FRAME,
        opacity: v,
        scale: s0 + (1 - s0) * v,
        blurPx: inv * (p?.blurPx ?? 10),
      };
    }

    case "rotate-in": {
      const s0 = p?.scaleFrom ?? 0.85;
      return {
        ...IDENTITY_FRAME,
        opacity: clamp01(v * (p?.opacityScale ?? 1.2)),
        rotation: inv * (p?.rotation ?? -18) * dirSign,
        scale: s0 + (1 - s0) * v,
      };
    }

    case "bounce": {
      const s0 = p?.scaleFrom ?? 0.4;
      const springScale =
        phase === "in"
          ? 1 - Math.cos(rawProgress * Math.PI * 2.5) * Math.exp(-rawProgress * 4.5) * 0.65
          : s0 + (1 - s0) * v;
      return {
        ...IDENTITY_FRAME,
        opacity: clamp01(v * (p?.opacityScale ?? 1.6)),
        scale: springScale,
      };
    }

    case "breathe": {
      const s0 = p?.scaleFrom ?? 0.96;
      return {
        ...IDENTITY_FRAME,
        opacity: v,
        scale: s0 + (1 - s0) * v,
        translateY: inv * (p?.translateY ?? 10) * dirSign,
      };
    }

    case "pulse": {
      const s0 = p?.scaleFrom ?? 0.92;
      return {
        ...IDENTITY_FRAME,
        opacity: v,
        scale: s0 + (1 - s0) * v,
      };
    }

    case "slam": {
      const s0 = p?.scaleFrom ?? 2.4;
      return {
        ...IDENTITY_FRAME,
        opacity: clamp01(v * (p?.opacityScale ?? 2.2)),
        scale: 1 + inv * (s0 - 1),
        blurPx: inv * (p?.blurPx ?? 8),
      };
    }

    case "swing-in": {
      const s0 = p?.scaleFrom ?? 0.9;
      const swing =
        phase === "in" ? 1 - applyEasing(rawProgress, "back-out") : inv;
      return {
        ...IDENTITY_FRAME,
        opacity: clamp01(v * (p?.opacityScale ?? 1.6)),
        rotation: (p?.rotation ?? -35) * swing * dirSign,
        translateY: inv * (p?.translateY ?? -20),
        scale: s0 + (1 - s0) * v,
      };
    }

    case "elastic-pop": {
      const s0 = p?.scaleFrom ?? 0.5;
      const elastic =
        phase === "in"
          ? rawProgress >= 1
            ? 1
            : 1 - Math.pow(2, -8 * rawProgress) * Math.cos(rawProgress * 14)
          : v;
      return {
        ...IDENTITY_FRAME,
        opacity: clamp01(v * (p?.opacityScale ?? 2)),
        scale: s0 + (1 - s0) * elastic,
      };
    }

    case "whip-left":
    case "whip-right":
      return {
        ...IDENTITY_FRAME,
        opacity: clamp01(v * (p?.opacityScale ?? 2)),
        translateX: inv * (p?.translateX ?? -240) * dirSign,
        blurPx: inv * (p?.blurPx ?? 12),
      };

    case "cinematic-rise": {
      const s0 = p?.scaleFrom ?? 1.08;
      return {
        ...IDENTITY_FRAME,
        opacity: v,
        translateY: inv * (p?.translateY ?? 28) * dirSign,
        scale: 1 + inv * (s0 - 1),
        blurPx: inv * (p?.blurPx ?? 16),
      };
    }

    case "float":
      return {
        ...IDENTITY_FRAME,
        opacity: v,
        translateY: inv * (p?.translateY ?? 10) * dirSign,
      };

    default:
      return { ...IDENTITY_FRAME };
  }
}

/**
 * Evaluates text animation transform/opacity/reveal state for a given local clip time.
 * Handles In phase `[0, inDur]`, Hold phase (identity), and Out phase `[clipDuration - outDur, clipDuration]`.
 */
export function evaluateTextAnimation(
  config: TextAnimationEvalConfig,
  localTimeSec: number,
  clipDurationSec: number,
): TextAnimationFrame {
  if (!Number.isFinite(clipDurationSec) || clipDurationSec <= 0) {
    return { ...IDENTITY_FRAME };
  }

  const animIn = config.animationIn ?? "none";
  const animOut = config.animationOut ?? "none";
  const hasIn = animIn !== "none";
  const hasOut = animOut !== "none";

  if (!hasIn && !hasOut) {
    return { ...IDENTITY_FRAME };
  }

  let inDur = hasIn ? Math.max(0, config.animationDuration ?? 0.45) : 0;
  let outDur = hasOut ? Math.max(0, config.outDuration ?? 0.35) : 0;

  // Proportionally scale durations if their sum exceeds clip length.
  if (inDur + outDur > clipDurationSec) {
    const ratio = clipDurationSec / (inDur + outDur);
    inDur *= ratio;
    outDur *= ratio;
  }

  const t = Math.max(0, Math.min(localTimeSec, clipDurationSec));

  // In phase
  if (hasIn && inDur > 0 && t < inDur) {
    const raw = clamp01(t / inDur);
    const eased = applyEasing(raw, config.easing);
    return evaluatePresetAtVisibility(animIn, raw, eased, "in");
  }

  // Out phase
  const outStart = clipDurationSec - outDur;
  if (hasOut && outDur > 0 && t >= outStart) {
    const raw = clamp01((t - outStart) / outDur);
    const outEasing = !config.easing || config.easing === "ease-out" ? "ease-in" : config.easing;
    const easedOut = applyEasing(raw, outEasing);
    return evaluatePresetAtVisibility(animOut, raw, 1 - easedOut, "out");
  }

  // Hold phase
  const holdT = Math.max(0, t - inDur);
  const holdDur = Math.max(0, outStart - inDur);
  const taperWindow = Math.min(0.25, holdDur * 0.25);
  const outTaper =
    hasOut && outDur > 0 && taperWindow > 0
      ? clamp01((outStart - t) / taperWindow)
      : 1;

  if (animIn === "breathe") {
    return {
      ...IDENTITY_FRAME,
      scale: 1 + Math.sin(holdT * 2.2) * 0.025 * outTaper,
      translateY: Math.sin(holdT * 2.2) * 4 * outTaper,
    };
  }
  if (animIn === "pulse") {
    const beat = Math.pow(Math.abs(Math.sin(holdT * Math.PI)), 4);
    return {
      ...IDENTITY_FRAME,
      scale: 1 + beat * 0.08 * outTaper,
    };
  }

  if (animIn === "float") {
    return {
      ...IDENTITY_FRAME,
      translateY: Math.sin(holdT * 1.6) * 6 * outTaper,
    };
  }

  return { ...IDENTITY_FRAME };
}
