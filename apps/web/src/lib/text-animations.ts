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

  switch (presetId) {
    case "none":
      return { ...IDENTITY_FRAME };

    case "fade":
      return { ...IDENTITY_FRAME, opacity: v };

    case "blur-in":
      return { ...IDENTITY_FRAME, opacity: v, blurPx: inv * 14 };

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
      const jitter =
        inv > 0.001 ? Math.sin(rawProgress * 47.3) * inv * 14 : 0;
      return {
        ...IDENTITY_FRAME,
        opacity: v < 0.2 ? 0.4 + v * 3 : 1,
        translateX: jitter * 0.4,
        glitchOffsetPx: jitter,
      };
    }

    case "rise-up":
      return {
        ...IDENTITY_FRAME,
        opacity: clamp01(v * 1.25),
        translateY: inv * 48 * dirSign,
      };

    case "drop-in":
      return {
        ...IDENTITY_FRAME,
        opacity: clamp01(v * 1.25),
        translateY: -inv * 48 * dirSign,
      };

    case "slide-left":
      return {
        ...IDENTITY_FRAME,
        opacity: clamp01(v * 1.25),
        translateX: -inv * 80 * dirSign,
      };

    case "slide-right":
      return {
        ...IDENTITY_FRAME,
        opacity: clamp01(v * 1.25),
        translateX: inv * 80 * dirSign,
      };

    case "settle-up":
      return {
        ...IDENTITY_FRAME,
        opacity: v,
        translateY: inv * 18 * dirSign,
      };

    case "settle-down":
      return {
        ...IDENTITY_FRAME,
        opacity: v,
        translateY: -inv * 18 * dirSign,
      };

    case "zoom-in":
      return {
        ...IDENTITY_FRAME,
        opacity: clamp01(v * 1.2),
        scale: 0.6 + 0.4 * v,
      };

    case "zoom-out":
      return {
        ...IDENTITY_FRAME,
        opacity: clamp01(v * 1.2),
        scale: 1.4 - 0.4 * v,
      };

    case "pop-in": {
      const backProgress =
        phase === "in"
          ? applyEasing(rawProgress, "back-out")
          : 1 - applyEasing(rawProgress, "ease-in");
      return {
        ...IDENTITY_FRAME,
        opacity: clamp01(v * 1.8),
        scale: 0.5 + 0.5 * backProgress,
      };
    }

    case "focus-pop":
      return {
        ...IDENTITY_FRAME,
        opacity: v,
        scale: 1.18 - 0.18 * v,
        blurPx: inv * 10,
      };

    case "rotate-in":
      return {
        ...IDENTITY_FRAME,
        opacity: clamp01(v * 1.2),
        rotation: inv * -18 * dirSign,
        scale: 0.85 + 0.15 * v,
      };

    case "bounce": {
      const springScale =
        phase === "in"
          ? 1 - Math.cos(rawProgress * Math.PI * 2.5) * Math.exp(-rawProgress * 4.5) * 0.65
          : 0.4 + 0.6 * v;
      return {
        ...IDENTITY_FRAME,
        opacity: clamp01(v * 1.6),
        scale: springScale,
      };
    }

    case "breathe":
      return {
        ...IDENTITY_FRAME,
        opacity: v,
        scale: 0.96 + 0.04 * v,
        translateY: inv * 10 * dirSign,
      };

    case "pulse":
      return {
        ...IDENTITY_FRAME,
        opacity: v,
        scale: 0.92 + 0.08 * v,
      };

    case "slam":
      return {
        ...IDENTITY_FRAME,
        opacity: clamp01(v * 2.2),
        scale: 1 + inv * 1.4,
        blurPx: inv * 8,
      };

    case "swing-in": {
      const swing =
        phase === "in" ? 1 - applyEasing(rawProgress, "back-out") : inv;
      return {
        ...IDENTITY_FRAME,
        opacity: clamp01(v * 1.6),
        rotation: -35 * swing * dirSign,
        translateY: -inv * 20,
        scale: 0.9 + 0.1 * v,
      };
    }

    case "elastic-pop": {
      const elastic =
        phase === "in"
          ? rawProgress >= 1
            ? 1
            : 1 - Math.pow(2, -8 * rawProgress) * Math.cos(rawProgress * 14)
          : v;
      return {
        ...IDENTITY_FRAME,
        opacity: clamp01(v * 2),
        scale: 0.5 + 0.5 * elastic,
      };
    }

    case "whip-left":
      return {
        ...IDENTITY_FRAME,
        opacity: clamp01(v * 2),
        translateX: -inv * 240 * dirSign,
        blurPx: inv * 12,
      };

    case "whip-right":
      return {
        ...IDENTITY_FRAME,
        opacity: clamp01(v * 2),
        translateX: inv * 240 * dirSign,
        blurPx: inv * 12,
      };

    case "cinematic-rise":
      return {
        ...IDENTITY_FRAME,
        opacity: v,
        translateY: inv * 28 * dirSign,
        scale: 1 + inv * 0.08,
        blurPx: inv * 16,
      };

    case "float":
      return {
        ...IDENTITY_FRAME,
        opacity: v,
        translateY: inv * 10 * dirSign,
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
    const easedOut = applyEasing(raw, config.easing);
    return evaluatePresetAtVisibility(animOut, raw, 1 - easedOut, "out");
  }

  // Hold phase
  if (animIn === "breathe") {
    return {
      ...IDENTITY_FRAME,
      scale: 1 + Math.sin(t * 2.2) * 0.025,
      translateY: Math.sin(t * 2.2 - Math.PI / 2) * 4,
    };
  }
  if (animIn === "pulse") {
    const beat = Math.pow(Math.max(0, Math.sin(t * Math.PI * 2)), 4);
    return {
      ...IDENTITY_FRAME,
      scale: 1 + beat * 0.08,
    };
  }

  if (animIn === "float") {
    return {
      ...IDENTITY_FRAME,
      translateY: Math.sin(t * 1.6) * 6,
    };
  }

  return { ...IDENTITY_FRAME };
}
