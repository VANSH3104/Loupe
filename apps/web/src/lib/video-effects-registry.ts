/**
 * Dynamic Video Effects Registry
 *
 * Non-hardcoded registry of trackable Video Effects organized into categories:
 * Light & Film, Stylize, Distort, Backgrounds, and Custom (AI / User).
 * Each effect defines dynamic Parameters, editable internal Code, and live
 * CSS/Canvas filter evaluation for VideoPlayer.
 */

import type { ClipColorGrade } from "@/types/models";

export type VideoEffectCategory =
  | "light-film"
  | "stylize"
  | "distort"
  | "backgrounds"
  | "custom";

export const VIDEO_EFFECT_CATEGORIES: ReadonlyArray<{
  id: "all" | VideoEffectCategory;
  label: string;
}> = [
  { id: "all", label: "All" },
  { id: "light-film", label: "Light & Film" },
  { id: "stylize", label: "Stylize" },
  { id: "distort", label: "Distort" },
  { id: "backgrounds", label: "Backgrounds" },
  { id: "custom", label: "Custom" },
];

export interface VideoEffectParamSchema {
  key: string;
  label: string;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  defaultValue: number;
}

export interface VideoEffectPreset {
  id: string;
  name: string;
  category: VideoEffectCategory;
  description: string;
  accentColor: string;
  defaultDuration: number;
  previewFilter: string;
  previewGradient?: string;
  params: VideoEffectParamSchema[];
  grade: Partial<ClipColorGrade>;
  code: string;
  isCustom?: boolean;
  source?: "builtin" | "ai" | "user" | "imported";
}

export const CUSTOM_VIDEO_EFFECTS_KEY = "ai_editor_custom_video_effects";

export const BUILTIN_VIDEO_EFFECTS: readonly VideoEffectPreset[] = [
  // Light & Film
  {
    id: "vfx_halation",
    name: "Halation",
    category: "light-film",
    description: "Warm film highlight bloom and soft rolloff.",
    accentColor: "#f97316",
    defaultDuration: 2.0,
    previewFilter: "contrast(1.08) saturate(1.22) brightness(1.04) sepia(0.18)",
    params: [
      { key: "bloom", label: "Bloom", min: 0, max: 100, unit: "%", defaultValue: 65 },
      { key: "warmth", label: "Warmth", min: 0, max: 100, unit: "%", defaultValue: 45 },
    ],
    grade: { contrast: 108, saturation: 120, brightness: 104 },
    code: `vec4 applyHalation(vec2 uv, float bloom, float warmth) {
  vec4 base = texture(u_input, uv);
  vec2 texel = 1.0 / max(u_resolution, vec2(1.0));
  vec4 blur = (
    texture(u_input, clamp(uv + vec2(texel.x * 4.0, 0.0), 0.0, 1.0)) +
    texture(u_input, clamp(uv - vec2(texel.x * 4.0, 0.0), 0.0, 1.0)) +
    texture(u_input, clamp(uv + vec2(0.0, texel.y * 4.0), 0.0, 1.0)) +
    texture(u_input, clamp(uv - vec2(0.0, texel.y * 4.0), 0.0, 1.0))
  ) * 0.25;
  float hi = smoothstep(0.62, 1.0, dot(blur.rgb, vec3(0.299, 0.587, 0.114)));
  float b = clamp(bloom / 100.0, 0.0, 1.0);
  float w = clamp(warmth / 100.0, 0.0, 1.0);
  vec3 halo = vec3(1.0, 0.42 + w * 0.25, 0.18) * hi * b * 0.55;
  return vec4(clamp(base.rgb + halo, 0.0, 1.0), base.a);
}

void main() {
  fragColor = applyHalation(v_uv, u_bloom, u_warmth);
}`,
    source: "builtin",
  },
  {
    id: "vfx_paper_cutout",
    name: "Paper Cutout",
    category: "light-film",
    description: "Tactile layered paper grid & rough edges.",
    accentColor: "#fde68a",
    defaultDuration: 1.4,
    previewFilter: "contrast(1.18) saturate(1.12)",
    params: [
      { key: "roughness", label: "Edge Roughness", min: 0, max: 100, unit: "%", defaultValue: 82 },
      { key: "tiles", label: "Tiles", min: 1, max: 12, step: 1, unit: "", defaultValue: 4 },
      { key: "shift", label: "Tile Shift", min: 0, max: 50, unit: "%", defaultValue: 7 },
    ],
    grade: { contrast: 118, saturation: 112, sharpen: 20 },
    code: `vec2 tileDistort(vec2 uv, float aspect) {
  vec2 tiles = aspect > 1.0 ? vec2(u_tiles, u_tiles / aspect) : vec2(u_tiles * aspect, u_tiles);
  vec2 fromCenter = fract(uv * tiles) - 0.5;
  float roughNorm = clamp(u_roughness / 100.0, 0.0, 1.0);
  float shiftNorm = clamp(u_shift / 100.0, 0.0, 1.0);
  float edge = sin(uv.x * 32.0) * sin(uv.y * 32.0) * (roughNorm * 0.008);
  return uv + fromCenter * (shiftNorm * 0.18) + edge;
}

void main() {
  float aspect = u_resolution.x / max(u_resolution.y, 1.0);
  vec2 q = clamp(tileDistort(vec2(v_uv.x, 1.0 - v_uv.y), aspect), 0.0, 1.0);
  fragColor = texture(u_input, vec2(q.x, 1.0 - q.y));
}`,
    source: "builtin",
  },
  {
    id: "vfx_bleach_bypass",
    name: "Bleach Bypass",
    category: "light-film",
    description: "Gritty silver-retain look, high contrast and muted color.",
    accentColor: "#94a3b8",
    defaultDuration: 2.0,
    previewFilter: "contrast(1.35) saturate(0.55) brightness(1.02)",
    params: [],
    grade: { contrast: 135, saturation: 55 },
    code: `// Bleach Bypass: scaled CSS filter chain, see computeEffectClipCssFilter`,
    source: "builtin",
  },
  {
    id: "vfx_golden_hour",
    name: "Golden Hour",
    category: "light-film",
    description: "Warm low-sun glow with lifted highlights.",
    accentColor: "#f59e0b",
    defaultDuration: 2.0,
    previewFilter: "sepia(0.35) saturate(1.3) brightness(1.06) contrast(1.05) hue-rotate(-8deg)",
    params: [],
    grade: { saturation: 130, brightness: 106 },
    code: `// Golden Hour: scaled CSS filter chain, see computeEffectClipCssFilter`,
    source: "builtin",
  },
  {
    id: "vfx_dreamy_glow",
    name: "Dreamy Glow",
    category: "light-film",
    description: "Soft bloom with a gentle, hazy highlight.",
    accentColor: "#f9a8d4",
    defaultDuration: 1.8,
    previewFilter: "blur(0.6px) brightness(1.08) saturate(1.2) contrast(0.95)",
    params: [],
    grade: { brightness: 108, saturation: 120 },
    code: `// Dreamy Glow: scaled CSS filter chain, see computeEffectClipCssFilter`,
    source: "builtin",
  },

  // Stylize
  {
    id: "vfx_duotone",
    name: "Duotone",
    category: "stylize",
    description: "Two-tone indigo & magenta tonal map.",
    accentColor: "#a855f7",
    defaultDuration: 2.0,
    previewFilter: "grayscale(1) contrast(1.25) sepia(0.6) hue-rotate(225deg) saturate(2.2)",
    params: [
      { key: "hue", label: "Hue Shift", min: 0, max: 360, unit: "°", defaultValue: 225 },
      { key: "contrast", label: "Contrast", min: 50, max: 200, unit: "%", defaultValue: 125 },
    ],
    grade: { contrast: 125, saturation: 145 },
    code: `// Duotone tonal remap\nuniform float u_hue;\nuniform float u_contrast;`,
    source: "builtin",
  },
  {
    id: "vfx_tritone",
    name: "Tritone",
    category: "stylize",
    description: "Warm shadow-mid-highlight cinema split.",
    accentColor: "#fb7185",
    defaultDuration: 2.0,
    previewFilter: "contrast(1.2) sepia(0.45) hue-rotate(315deg) saturate(1.8)",
    params: [
      { key: "hue", label: "Hue Shift", min: 0, max: 360, unit: "°", defaultValue: 315 },
      { key: "saturation", label: "Saturation", min: 50, max: 250, unit: "%", defaultValue: 180 },
    ],
    grade: { contrast: 120, saturation: 160 },
    code: `// Tritone color split\nuniform float u_hue;\nuniform float u_saturation;`,
    source: "builtin",
  },
  {
    id: "vfx_gradient_map",
    name: "Gradient Map",
    category: "stylize",
    description: "Luminance-mapped sunset gradient.",
    accentColor: "#f43f5e",
    defaultDuration: 2.0,
    previewFilter: "contrast(1.22) sepia(0.55) hue-rotate(330deg) saturate(2.0)",
    params: [
      { key: "hue", label: "Palette Hue", min: 0, max: 360, unit: "°", defaultValue: 330 },
      { key: "intensity", label: "Map Strength", min: 0, max: 100, unit: "%", defaultValue: 85 },
    ],
    grade: { contrast: 122, saturation: 150 },
    code: `// Gradient map LUT\nuniform float u_hue;\nuniform float u_intensity;`,
    source: "builtin",
  },
  {
    id: "vfx_posterize",
    name: "Posterize",
    category: "stylize",
    description: "Crisp stepped color bands.",
    accentColor: "#c084fc",
    defaultDuration: 1.8,
    previewFilter: "contrast(1.65) saturate(1.55)",
    params: [
      { key: "levels", label: "Levels", min: 2, max: 16, step: 1, unit: "", defaultValue: 5 },
      { key: "contrast", label: "Contrast", min: 80, max: 220, unit: "%", defaultValue: 165 },
    ],
    grade: { contrast: 165, saturation: 155 },
    code: `// Posterize quantization\nuniform float u_levels;`,
    source: "builtin",
  },
  {
    id: "vfx_solarize",
    name: "Solarize",
    category: "stylize",
    description: "Inverted highlight curve with electric pop.",
    accentColor: "#38bdf8",
    defaultDuration: 1.8,
    previewFilter: "invert(0.18) contrast(1.4) saturate(1.6)",
    params: [
      { key: "threshold", label: "Threshold", min: 0, max: 100, unit: "%", defaultValue: 50 },
      { key: "invert", label: "Invert Mix", min: 0, max: 100, unit: "%", defaultValue: 25 },
    ],
    grade: { contrast: 140, saturation: 160 },
    code: `// Solarize curve\nuniform float u_threshold;`,
    source: "builtin",
  },
  {
    id: "vfx_halftone",
    name: "Halftone",
    category: "stylize",
    description: "Graphic print dot-screen contrast.",
    accentColor: "#e4e4e7",
    defaultDuration: 2.0,
    previewFilter: "grayscale(0.35) contrast(1.45)",
    params: [
      { key: "dotSize", label: "Dot Size", min: 2, max: 24, unit: "px", defaultValue: 6 },
      { key: "contrast", label: "Contrast", min: 80, max: 200, unit: "%", defaultValue: 145 },
    ],
    grade: { contrast: 145, saturation: 70 },
    code: `// Halftone dot screen\nuniform float u_dotSize;`,
    source: "builtin",
  },
  {
    id: "vfx_noir",
    name: "Noir",
    category: "stylize",
    description: "Deep black and white with hard contrast.",
    accentColor: "#e4e4e7",
    defaultDuration: 2.0,
    previewFilter: "grayscale(1) contrast(1.4) brightness(0.95)",
    params: [],
    grade: { saturation: 0, contrast: 140 },
    code: `// Noir: scaled CSS filter chain, see computeEffectClipCssFilter`,
    source: "builtin",
  },
  {
    id: "vfx_vintage_fade",
    name: "Vintage Fade",
    category: "stylize",
    description: "Faded blacks, warm tint, softened color.",
    accentColor: "#d6a56b",
    defaultDuration: 2.0,
    previewFilter: "sepia(0.35) contrast(0.9) saturate(0.8) brightness(1.06)",
    params: [],
    grade: { contrast: 90, saturation: 80 },
    code: `// Vintage Fade: scaled CSS filter chain, see computeEffectClipCssFilter`,
    source: "builtin",
  },
  {
    id: "vfx_cyber_neon",
    name: "Cyber Neon",
    category: "stylize",
    description: "Hyper-saturated neon with a cool shift.",
    accentColor: "#22d3ee",
    defaultDuration: 1.6,
    previewFilter: "saturate(2.1) contrast(1.2) hue-rotate(-20deg) brightness(1.05)",
    params: [],
    grade: { saturation: 210, contrast: 120 },
    code: `// Cyber Neon: scaled CSS filter chain, see computeEffectClipCssFilter`,
    source: "builtin",
  },

  // Distort
  {
    id: "vfx_twirl",
    name: "Twirl",
    category: "distort",
    description: "Vortex radial warp centered on frame.",
    accentColor: "#818cf8",
    defaultDuration: 1.6,
    previewFilter: "contrast(1.1) saturate(1.15)",
    params: [
      { key: "angle", label: "Swirl Angle", min: -180, max: 180, unit: "°", defaultValue: 45 },
      { key: "radius", label: "Radius", min: 10, max: 100, unit: "%", defaultValue: 60 },
    ],
    grade: { contrast: 110, saturation: 115 },
    code: `vec2 twirlUV(vec2 uv, float angleDeg, float radiusNorm) {
  vec2 p = uv - 0.5;
  float dist = length(p);
  float factor = max(0.0, 1.0 - dist / max(0.05, radiusNorm));
  float a = radians(angleDeg) * factor * factor;
  float s = sin(a), c = cos(a);
  return vec2(p.x * c - p.y * s, p.x * s + p.y * c) + 0.5;
}

void main() {
  vec2 q = clamp(twirlUV(v_uv, u_angle, clamp(u_radius / 100.0, 0.05, 1.0)), 0.0, 1.0);
  fragColor = texture(u_input, q);
}`,
    source: "builtin",
  },
  {
    id: "vfx_wave",
    name: "Wave",
    category: "distort",
    description: "Fluid sinusoidal ripple across the frame.",
    accentColor: "#38bdf8",
    defaultDuration: 2.0,
    previewFilter: "saturate(1.2) contrast(1.06)",
    params: [
      { key: "amplitude", label: "Amplitude", min: 0, max: 100, unit: "%", defaultValue: 35 },
      { key: "frequency", label: "Frequency", min: 1, max: 20, unit: "Hz", defaultValue: 6 },
    ],
    grade: { saturation: 120, contrast: 106 },
    code: `vec2 waveUV(vec2 uv, float amp, float freq) {
  float offset = sin(uv.y * freq * 6.28318 + u_time * 3.0) * (amp * 0.0005);
  return vec2(uv.x + offset, uv.y);
}

void main() {
  vec2 q = clamp(waveUV(v_uv, u_amplitude, u_frequency), 0.0, 1.0);
  fragColor = texture(u_input, q);
}`,
    source: "builtin",
  },
  {
    id: "vfx_kaleidoscope",
    name: "Kaleidoscope",
    category: "distort",
    description: "Mirrored geometric prism symmetry.",
    accentColor: "#ec4899",
    defaultDuration: 2.0,
    previewFilter: "contrast(1.15) saturate(1.3)",
    params: [
      { key: "segments", label: "Segments", min: 3, max: 16, step: 1, unit: "", defaultValue: 6 },
      { key: "rotation", label: "Rotation", min: 0, max: 360, unit: "°", defaultValue: 30 },
    ],
    grade: { contrast: 115, saturation: 130 },
    code: `// Kaleidoscope polar symmetry\nuniform float u_segments;`,
    source: "builtin",
  },
  {
    id: "vfx_fluted_glass",
    name: "Fluted Glass",
    category: "distort",
    description: "Architectural ribbed glass refraction.",
    accentColor: "#cbd5e1",
    defaultDuration: 2.0,
    previewFilter: "blur(1.2px) contrast(1.08) brightness(1.04)",
    params: [
      { key: "ribs", label: "Rib Count", min: 4, max: 48, step: 1, unit: "", defaultValue: 18 },
      { key: "blur", label: "Frost Blur", min: 0, max: 12, unit: "px", defaultValue: 2 },
    ],
    grade: { blur: 2, contrast: 108, brightness: 104 },
    code: `// Fluted glass ribs\nuniform float u_ribs;\nuniform float u_blur;`,
    source: "builtin",
  },

  {
    id: "vfx_soft_focus",
    name: "Soft Focus",
    category: "distort",
    description: "Even diffusion blur with a touch of lift.",
    accentColor: "#a5b4fc",
    defaultDuration: 1.4,
    previewFilter: "blur(2px) brightness(1.04)",
    params: [
      { key: "blur", label: "Blur", min: 0, max: 12, step: 0.5, unit: "px", defaultValue: 2 },
    ],
    grade: { brightness: 104 },
    code: `// Soft Focus: scaled CSS filter chain, see computeEffectClipCssFilter`,
    source: "builtin",
  },

  // Backgrounds
  {
    id: "vfx_aurora",
    name: "Aurora",
    category: "backgrounds",
    description: "Northern lights emerald & violet ambient wash.",
    accentColor: "#34d399",
    defaultDuration: 3.0,
    previewFilter: "saturate(1.3)",
    previewGradient: "radial-gradient(circle at 70% 30%, rgba(52,211,153,0.45), rgba(139,92,246,0.35), #090a0f)",
    params: [
      { key: "speed", label: "Flow Speed", min: 0, max: 100, unit: "%", defaultValue: 50 },
      { key: "intensity", label: "Glow", min: 0, max: 100, unit: "%", defaultValue: 75 },
    ],
    grade: { saturation: 125 },
    code: `uniform float u_time;
uniform float u_speed;
uniform float u_intensity;
void main() {
  float t = u_time * (0.4 + u_speed * 0.015);
  float glow = clamp(u_intensity / 100.0, 0.2, 1.5);
  float wave1 = sin(v_uv.x * 4.5 + t) * 0.5 + 0.5;
  float wave2 = cos(v_uv.y * 3.2 - t * 0.7 + v_uv.x * 2.0) * 0.5 + 0.5;
  vec3 emerald = vec3(0.08, 0.78, 0.56);
  vec3 violet = vec3(0.48, 0.24, 0.88);
  vec3 base = vec3(0.04, 0.05, 0.08);
  vec3 col = base + mix(violet, emerald, wave1) * (0.35 + 0.55 * wave2) * glow;
  fragColor = vec4(col, 1.0);
}`,
    source: "builtin",
  },
  {
    id: "vfx_mesh_gradient",
    name: "Mesh Gradient",
    category: "backgrounds",
    description: "Smooth multi-point studio color mesh.",
    accentColor: "#fb923c",
    defaultDuration: 3.0,
    previewFilter: "saturate(1.25)",
    previewGradient: "radial-gradient(circle at 25% 30%, rgba(168,85,247,0.55), rgba(251,146,60,0.45), #18181b)",
    params: [
      { key: "softness", label: "Softness", min: 10, max: 100, unit: "%", defaultValue: 70 },
    ],
    grade: { saturation: 120 },
    code: `uniform float u_time;
uniform float u_softness;
void main() {
  float s = clamp(u_softness / 100.0, 0.2, 1.2);
  vec2 p1 = vec2(0.25 + 0.08 * sin(u_time * 0.6), 0.30 + 0.06 * cos(u_time * 0.5));
  vec2 p2 = vec2(0.75 + 0.06 * cos(u_time * 0.4), 0.70 + 0.08 * sin(u_time * 0.7));
  float d1 = exp(-dot(v_uv - p1, v_uv - p1) / (0.18 + 0.35 * s));
  float d2 = exp(-dot(v_uv - p2, v_uv - p2) / (0.18 + 0.35 * s));
  vec3 bg = vec3(0.08, 0.08, 0.11);
  vec3 col = bg + vec3(0.66, 0.33, 0.96) * d1 * 0.75 + vec3(0.98, 0.57, 0.24) * d2 * 0.75;
  fragColor = vec4(col, 1.0);
}`,
    source: "builtin",
  },
];

/**
 * Computes a live CSS filter string for an active effect clip on the timeline.
 */
export function computeDynamicEffectFilterCss(
  params: Record<string, unknown>,
  baseFilterCss?: string,
  progressRatio = 1
): string {
  const parts: string[] = [];
  const scale = Math.max(0, Math.min(1, progressRatio));
  const num = (key: string, fallback = 0) =>
    typeof params[key] === "number" && Number.isFinite(params[key] as number)
      ? (params[key] as number)
      : fallback;

  const blur = num("blur", 0);
  const warmth = num("warmth", num("temperature", 0));
  const hue = num("hue", num("hueRotate", 0));
  const contrast = num("contrast", 0);
  const saturation = num("saturation", num("saturate", 0));
  const glow = num("glow", num("bloom", 0));
  const brightness = num("brightness", num("exposure", 0));
  const sepia = num("sepia", 0);
  const grayscale = num("grayscale", 0);
  const invert = num("invert", 0);

  if (blur > 0) parts.push(`blur(${(blur * scale).toFixed(1)}px)`);
  if (warmth > 0) parts.push(`sepia(${Math.min(0.6, (warmth / 150) * scale).toFixed(2)})`);
  else if (warmth < 0) parts.push(`hue-rotate(${Math.round((warmth / 4) * scale)}deg)`);
  if (sepia > 0) parts.push(`sepia(${Math.min(1, (sepia / 100) * scale).toFixed(2)})`);
  if (grayscale > 0) parts.push(`grayscale(${Math.min(1, (grayscale / 100) * scale).toFixed(2)})`);
  if (invert > 0) parts.push(`invert(${Math.min(1, (invert / 100) * scale).toFixed(2)})`);
  if (hue !== 0) parts.push(`hue-rotate(${Math.round(hue * scale)}deg)`);
  if (contrast !== 0) parts.push(`contrast(${Math.max(0.3, 1 + (contrast / 100) * scale).toFixed(2)})`);
  if (saturation !== 0) parts.push(`saturate(${Math.max(0, 1 + (saturation / 100) * scale).toFixed(2)})`);
  if (glow > 0 || brightness !== 0) {
    const b = 1 + ((glow * 0.004) + (brightness / 100)) * scale;
    parts.push(`brightness(${Math.max(0.3, b).toFixed(2)})`);
  }

  if (parts.length > 0) return parts.join(" ");
  return baseFilterCss?.trim() || "";
}

export function computeEffectClipCssFilter(
  effectConfig: NonNullable<import("@/types/editor").TimelineClip["effectConfig"]>,
  progressRatio = 1
): string {
  const preset = listVideoEffects().find((e) => e.id === effectConfig.effectId);
  const amount = Math.max(0, Math.min(1, (effectConfig.amount / 100) * progressRatio));
  if (amount <= 0.01) return "";
  if (!preset) {
    const fallbackCss =
      typeof effectConfig.params?.filterCss === "string"
        ? effectConfig.params.filterCss
        : "";
    return computeDynamicEffectFilterCss(effectConfig.params ?? {}, fallbackCss, amount);
  }

  const params = effectConfig.params ?? {};
  switch (preset.id) {
    case "vfx_halation":
      return `contrast(${(1 + 0.08 * amount).toFixed(2)}) saturate(${(1 + 0.25 * amount).toFixed(2)}) sepia(${(0.22 * amount).toFixed(2)})`;
    case "vfx_duotone":
      return `grayscale(${(amount * 0.9).toFixed(2)}) contrast(${(1 + (((Number(params.contrast ?? 125) - 100) / 100) * amount)).toFixed(2)}) sepia(${(0.55 * amount).toFixed(2)}) hue-rotate(${Math.round(Number(params.hue ?? 225))}deg) saturate(${(1 + 1.1 * amount).toFixed(2)})`;
    case "vfx_tritone":
    case "vfx_gradient_map":
      return `contrast(${(1 + 0.22 * amount).toFixed(2)}) sepia(${(0.5 * amount).toFixed(2)}) hue-rotate(${Math.round(Number(params.hue ?? 320))}deg) saturate(${(1 + 0.9 * amount).toFixed(2)})`;
    case "vfx_posterize":
      return `contrast(${(1 + (((Number(params.contrast ?? 165) - 100) / 100) * amount)).toFixed(2)}) saturate(${(1 + 0.5 * amount).toFixed(2)})`;
    case "vfx_solarize":
      return `invert(${((Number(params.invert ?? 25) / 100) * amount).toFixed(2)}) contrast(${(1 + 0.4 * amount).toFixed(2)})`;
    case "vfx_halftone":
      return `grayscale(${(0.55 * amount).toFixed(2)}) contrast(${(1 + 0.45 * amount).toFixed(2)})`;
    case "vfx_fluted_glass":
      return `blur(${(Number(params.blur ?? 2) * amount).toFixed(1)}px) contrast(${(1 + 0.08 * amount).toFixed(2)})`;
    case "vfx_bleach_bypass":
      return `contrast(${(1 + 0.35 * amount).toFixed(2)}) saturate(${(1 - 0.45 * amount).toFixed(2)}) brightness(${(1 + 0.02 * amount).toFixed(2)})`;
    case "vfx_golden_hour":
      return `sepia(${(0.35 * amount).toFixed(2)}) saturate(${(1 + 0.3 * amount).toFixed(2)}) brightness(${(1 + 0.06 * amount).toFixed(2)}) contrast(${(1 + 0.05 * amount).toFixed(2)}) hue-rotate(${(-8 * amount).toFixed(0)}deg)`;
    case "vfx_dreamy_glow":
      return `blur(${(0.6 * amount).toFixed(1)}px) brightness(${(1 + 0.08 * amount).toFixed(2)}) saturate(${(1 + 0.2 * amount).toFixed(2)}) contrast(${(1 - 0.05 * amount).toFixed(2)})`;
    case "vfx_noir":
      return `grayscale(${amount.toFixed(2)}) contrast(${(1 + 0.4 * amount).toFixed(2)}) brightness(${(1 - 0.05 * amount).toFixed(2)})`;
    case "vfx_vintage_fade":
      return `sepia(${(0.35 * amount).toFixed(2)}) contrast(${(1 - 0.1 * amount).toFixed(2)}) saturate(${(1 - 0.2 * amount).toFixed(2)}) brightness(${(1 + 0.06 * amount).toFixed(2)})`;
    case "vfx_cyber_neon":
      return `saturate(${(1 + 1.1 * amount).toFixed(2)}) contrast(${(1 + 0.2 * amount).toFixed(2)}) hue-rotate(${(-20 * amount).toFixed(0)}deg) brightness(${(1 + 0.05 * amount).toFixed(2)})`;
    case "vfx_soft_focus":
      return `blur(${(Number(params.blur ?? 2) * amount).toFixed(1)}px) brightness(${(1 + 0.04 * amount).toFixed(2)})`;
    default:
      return preset.previewFilter;
  }
}

function readCustomVideoEffects(): VideoEffectPreset[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(CUSTOM_VIDEO_EFFECTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((fx: any) => ({
      ...fx,
      params: Array.isArray(fx?.params) ? fx.params : [],
    }));
  } catch {
    return [];
  }
}

export function listVideoEffects(): VideoEffectPreset[] {
  const custom = readCustomVideoEffects();
  const map = new Map<string, VideoEffectPreset>();
  for (const fx of BUILTIN_VIDEO_EFFECTS) map.set(fx.id, fx);
  for (const fx of custom) map.set(fx.id, fx);
  return Array.from(map.values());
}

export function registerCustomVideoEffect(input: {
  id?: string;
  name: string;
  category?: VideoEffectCategory;
  description?: string;
  accentColor?: string;
  defaultDuration?: number;
  previewFilter?: string;
  params?: VideoEffectParamSchema[];
  grade?: Partial<ClipColorGrade>;
  code?: string;
  source?: "ai" | "user" | "imported";
}): VideoEffectPreset {
  const id =
    input.id?.trim() ||
    `custom_vfx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const entry: VideoEffectPreset = {
    id,
    name: input.name.trim() || "Custom Effect",
    category: input.category ?? "custom",
    description: input.description ?? "Custom track effect.",
    accentColor: input.accentColor ?? "#a855f7",
    defaultDuration: input.defaultDuration ?? 2.0,
    previewFilter: input.previewFilter ?? "contrast(1.12) saturate(1.2)",
    params: input.params ?? [
      { key: "intensity", label: "Intensity", min: 0, max: 100, unit: "%", defaultValue: 80 },
    ],
    grade: input.grade ?? {},
    code: input.code ?? `// Custom Effect: ${input.name}\nuniform float u_amount;`,
    isCustom: true,
    source: input.source ?? "user",
  };
  const existing = readCustomVideoEffects().filter((e) => e.id !== entry.id);
  const next = [...existing, entry];
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(CUSTOM_VIDEO_EFFECTS_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("custom-video-effects-updated", { detail: entry }));
  }
  return entry;
}

export function deleteCustomVideoEffect(id: string): boolean {
  const existing = readCustomVideoEffects();
  const next = existing.filter((e) => e.id !== id);
  if (next.length === existing.length) return false;
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(CUSTOM_VIDEO_EFFECTS_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("custom-video-effects-updated", { detail: { id, deleted: true } }));
  }
  return true;
}

export function exportVideoEffectsJson(): string {
  return JSON.stringify(readCustomVideoEffects(), null, 2);
}

export function importVideoEffectsJson(rawJson: string): VideoEffectPreset[] {
  const parsed = JSON.parse(rawJson);
  const items: unknown[] = Array.isArray(parsed) ? parsed : [parsed];
  const imported: VideoEffectPreset[] = [];
  for (const raw of items) {
    if (!raw || typeof raw !== "object") continue;
    const obj = raw as Record<string, unknown>;
    if (typeof obj.name !== "string") continue;
    imported.push(
      registerCustomVideoEffect({
        id: typeof obj.id === "string" ? obj.id : undefined,
        name: obj.name,
        category: typeof obj.category === "string" ? (obj.category as VideoEffectCategory) : "custom",
        description: typeof obj.description === "string" ? obj.description : undefined,
        accentColor: typeof obj.accentColor === "string" ? obj.accentColor : undefined,
        grade: (obj.grade as Partial<ClipColorGrade>) ?? {},
        code: typeof obj.code === "string" ? obj.code : undefined,
        source: "imported",
      })
    );
  }
  return imported;
}
