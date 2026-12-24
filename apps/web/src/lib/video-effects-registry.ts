/**
 * Dynamic Video Effects Registry
 *
 * Non-hardcoded registry of trackable Video Effects organized into categories:
 * Light & Film, Stylize, Distort, Backgrounds, and Custom (AI / User).
 * Each effect defines dynamic Parameters, editable internal Code, and live
 * CSS/Canvas filter evaluation for VideoPlayer.
 */

import type { ClipColorGrade } from "@/types/editor";
import { isGlslShaderCode } from "@/lib/webgl-shader-pass";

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
  defaultApplyTo?: "all" | "subject" | "background";
  isCustom?: boolean;
  source?: "builtin" | "ai" | "user" | "imported";
}

export const CUSTOM_VIDEO_EFFECTS_KEY = "ai_editor_custom_video_effects";

/**
 * GLSL ES 3.00 equivalents of the CSS filter functions (Filter Effects spec
 * matrices, applied in sRGB like the browser's shorthand filters), so effects
 * render identically in preview (CodeShaderOverlay) and export (compositor)
 * without depending on CanvasRenderingContext2D.filter.
 */
const GLSL_COLOR_HELPERS = `float fxLuma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
vec3 fxSaturate(vec3 c, float s) {
  return vec3(
    dot(c, vec3(0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s)),
    dot(c, vec3(0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s)),
    dot(c, vec3(0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s))
  );
}
vec3 fxSepia(vec3 c, float a) {
  float k = 1.0 - clamp(a, 0.0, 1.0);
  return vec3(
    dot(c, vec3(0.393 + 0.607 * k, 0.769 - 0.769 * k, 0.189 - 0.189 * k)),
    dot(c, vec3(0.349 - 0.349 * k, 0.686 + 0.314 * k, 0.168 - 0.168 * k)),
    dot(c, vec3(0.272 - 0.272 * k, 0.534 - 0.534 * k, 0.131 + 0.869 * k))
  );
}
vec3 fxHueRotate(vec3 c, float deg) {
  float r = radians(deg);
  float cs = cos(r);
  float sn = sin(r);
  return vec3(
    dot(c, vec3(0.213 + cs * 0.787 - sn * 0.213, 0.715 - cs * 0.715 - sn * 0.715, 0.072 - cs * 0.072 + sn * 0.928)),
    dot(c, vec3(0.213 - cs * 0.213 + sn * 0.143, 0.715 + cs * 0.285 + sn * 0.140, 0.072 - cs * 0.072 - sn * 0.283)),
    dot(c, vec3(0.213 - cs * 0.213 - sn * 0.787, 0.715 - cs * 0.715 + sn * 0.715, 0.072 + cs * 0.928 + sn * 0.072))
  );
}
vec3 fxContrast(vec3 c, float k) { return (c - 0.5) * k + 0.5; }
vec3 fxHueColor(float deg) {
  float h = fract(deg / 360.0) * 6.0;
  return clamp(vec3(abs(h - 3.0) - 1.0, 2.0 - abs(h - 2.0), 2.0 - abs(h - 4.0)), 0.0, 1.0);
}
`;

/** Golden-angle disc blur of u_input with a radius in pixels (24 taps). */
const GLSL_BLUR_HELPER = `vec4 fxDiscBlur(vec2 uv, float radiusPx) {
  vec2 texel = 1.0 / max(u_resolution, vec2(1.0));
  vec4 acc = texture(u_input, uv);
  float wsum = 1.0;
  if (radiusPx < 0.01) return acc;
  for (int i = 0; i < 24; i++) {
    float fi = float(i) + 0.5;
    float r = sqrt(fi / 24.0) * radiusPx;
    float a = fi * 2.39996323;
    vec2 off = vec2(cos(a), sin(a)) * r * texel;
    float w = 1.0 - 0.5 * (r / radiusPx);
    acc += texture(u_input, clamp(uv + off, 0.0, 1.0)) * w;
    wsum += w;
  }
  return acc / wsum;
}
`;

/** Default GLSL for user/AI effects registered without code: contrast + saturation scaled by u_intensity (0-100). */
export const DEFAULT_CUSTOM_EFFECT_GLSL = `uniform float u_intensity;
${GLSL_COLOR_HELPERS}
void main() {
  vec4 base = texture(u_input, v_uv);
  float k = clamp(u_intensity / 100.0, 0.0, 1.0);
  vec3 c = fxContrast(base.rgb, 1.0 + 0.12 * k);
  c = fxSaturate(c, 1.0 + 0.2 * k);
  fragColor = vec4(clamp(c, 0.0, 1.0), base.a);
}`;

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
    grade: { contrast: 118, saturation: 112 },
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
    code: `${GLSL_COLOR_HELPERS}
void main() {
  vec4 base = texture(u_input, v_uv);
  vec3 c = base.rgb;
  vec3 l = vec3(fxLuma(c));
  vec3 overlay = mix(2.0 * c * l, 1.0 - 2.0 * (1.0 - c) * (1.0 - l), step(0.5, l));
  c = mix(c, overlay, 0.8);
  c = fxContrast(c, 1.35);
  c = fxSaturate(c, 0.55);
  c *= 1.02;
  fragColor = vec4(clamp(c, 0.0, 1.0), base.a);
}`,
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
    code: `${GLSL_COLOR_HELPERS}
void main() {
  vec4 base = texture(u_input, v_uv);
  vec3 c = fxSepia(base.rgb, 0.35);
  c = fxSaturate(c, 1.3);
  c *= 1.06;
  c = fxContrast(c, 1.05);
  c = fxHueRotate(c, -8.0);
  float hi = smoothstep(0.55, 1.0, fxLuma(c));
  c += vec3(0.10, 0.06, 0.0) * hi;
  fragColor = vec4(clamp(c, 0.0, 1.0), base.a);
}`,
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
    code: `${GLSL_COLOR_HELPERS}
${GLSL_BLUR_HELPER}
void main() {
  vec4 base = texture(u_input, v_uv);
  vec4 soft = fxDiscBlur(v_uv, 0.6);
  vec4 wide = fxDiscBlur(v_uv, 10.0);
  float bloom = smoothstep(0.5, 1.0, fxLuma(wide.rgb));
  vec3 c = soft.rgb * 1.08;
  c = fxSaturate(c, 1.2);
  c = fxContrast(c, 0.95);
  c = 1.0 - (1.0 - c) * (1.0 - wide.rgb * bloom * 0.45);
  fragColor = vec4(clamp(c, 0.0, 1.0), base.a);
}`,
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
    code: `uniform float u_hue;
uniform float u_contrast;
${GLSL_COLOR_HELPERS}
void main() {
  vec4 base = texture(u_input, v_uv);
  float k = max(0.0, u_contrast) / 100.0;
  float l = clamp((fxLuma(base.rgb) - 0.5) * k + 0.5, 0.0, 1.0);
  vec3 shadow = fxHueColor(u_hue) * 0.32;
  vec3 highlight = mix(fxHueColor(u_hue + 75.0), vec3(1.0), 0.35);
  vec3 c = mix(shadow, highlight, smoothstep(0.0, 1.0, l));
  fragColor = vec4(clamp(c, 0.0, 1.0), base.a);
}`,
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
    code: `uniform float u_hue;
uniform float u_saturation;
${GLSL_COLOR_HELPERS}
void main() {
  vec4 base = texture(u_input, v_uv);
  float l = clamp(fxLuma(base.rgb), 0.0, 1.0);
  vec3 shadow = fxHueColor(u_hue) * 0.22;
  vec3 mid = fxHueColor(u_hue + 45.0) * 0.75;
  vec3 highlight = mix(fxHueColor(u_hue + 90.0), vec3(1.0), 0.55);
  vec3 c = l < 0.5 ? mix(shadow, mid, l * 2.0) : mix(mid, highlight, (l - 0.5) * 2.0);
  c = fxSaturate(c, max(0.0, u_saturation) / 100.0);
  fragColor = vec4(clamp(c, 0.0, 1.0), base.a);
}`,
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
    code: `uniform float u_hue;
uniform float u_intensity;
${GLSL_COLOR_HELPERS}
vec3 sunsetRamp(float t) {
  vec3 c0 = vec3(0.10, 0.02, 0.20);
  vec3 c1 = vec3(0.62, 0.10, 0.42);
  vec3 c2 = vec3(0.98, 0.42, 0.22);
  vec3 c3 = vec3(1.00, 0.90, 0.62);
  if (t < 0.33) return mix(c0, c1, t / 0.33);
  if (t < 0.66) return mix(c1, c2, (t - 0.33) / 0.33);
  return mix(c2, c3, (t - 0.66) / 0.34);
}
void main() {
  vec4 base = texture(u_input, v_uv);
  float l = clamp(fxLuma(base.rgb), 0.0, 1.0);
  // The ramp is authored at hue 330; the Palette Hue param rotates it.
  vec3 mapped = fxHueRotate(sunsetRamp(l), u_hue - 330.0);
  vec3 c = mix(base.rgb, mapped, clamp(u_intensity / 100.0, 0.0, 1.0));
  fragColor = vec4(clamp(c, 0.0, 1.0), base.a);
}`,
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
    code: `uniform float u_levels;
uniform float u_contrast;
${GLSL_COLOR_HELPERS}
void main() {
  vec4 base = texture(u_input, v_uv);
  float steps = max(2.0, floor(u_levels + 0.5)) - 1.0;
  vec3 c = clamp(fxContrast(base.rgb, max(0.0, u_contrast) / 100.0), 0.0, 1.0);
  c = floor(c * steps + 0.5) / steps;
  c = fxSaturate(c, 1.25);
  fragColor = vec4(clamp(c, 0.0, 1.0), base.a);
}`,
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
    code: `uniform float u_threshold;
uniform float u_invert;
${GLSL_COLOR_HELPERS}
void main() {
  vec4 base = texture(u_input, v_uv);
  float t = clamp(u_threshold / 100.0, 0.0, 1.0);
  vec3 c = base.rgb;
  vec3 solar = mix(c, 1.0 - c, step(t, c));
  vec3 outc = mix(solar, 1.0 - c, clamp(u_invert / 100.0, 0.0, 1.0));
  outc = fxContrast(outc, 1.4);
  outc = fxSaturate(outc, 1.6);
  fragColor = vec4(clamp(outc, 0.0, 1.0), base.a);
}`,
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
    code: `uniform float u_dotSize;
uniform float u_contrast;
${GLSL_COLOR_HELPERS}
void main() {
  vec4 base = texture(u_input, v_uv);
  float cell = max(2.0, u_dotSize);
  vec2 px = v_uv * u_resolution;
  // 45-degree screen angle like print halftone.
  mat2 rot = mat2(0.70710678, -0.70710678, 0.70710678, 0.70710678);
  vec2 rp = rot * px;
  vec2 cellCenter = (floor(rp / cell) + 0.5) * cell;
  vec2 centerPx = transpose(rot) * cellCenter;
  vec2 centerUv = clamp(centerPx / max(u_resolution, vec2(1.0)), 0.0, 1.0);
  vec3 ink = texture(u_input, centerUv).rgb;
  ink = clamp(fxContrast(ink, max(0.0, u_contrast) / 100.0), 0.0, 1.0);
  ink = fxSaturate(ink, 0.65);
  float darkness = 1.0 - fxLuma(ink);
  float radius = sqrt(darkness) * cell * 0.62;
  float d = length(rp - cellCenter);
  float dotMask = 1.0 - smoothstep(radius - 0.75, radius + 0.75, d);
  vec3 paper = vec3(0.96, 0.95, 0.92);
  vec3 c = mix(paper, ink * 0.55, dotMask);
  fragColor = vec4(clamp(c, 0.0, 1.0), base.a);
}`,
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
    code: `${GLSL_COLOR_HELPERS}
void main() {
  vec4 base = texture(u_input, v_uv);
  vec3 c = fxSaturate(base.rgb, 0.0);
  c = fxContrast(c, 1.4);
  c *= 0.95;
  fragColor = vec4(clamp(c, 0.0, 1.0), base.a);
}`,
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
    code: `${GLSL_COLOR_HELPERS}
void main() {
  vec4 base = texture(u_input, v_uv);
  vec3 c = fxSepia(base.rgb, 0.35);
  c = fxContrast(c, 0.9);
  c = fxSaturate(c, 0.8);
  c *= 1.06;
  c = mix(vec3(0.07, 0.06, 0.05), vec3(1.0, 0.98, 0.94), clamp(c, 0.0, 1.0));
  fragColor = vec4(clamp(c, 0.0, 1.0), base.a);
}`,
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
    code: `${GLSL_COLOR_HELPERS}
void main() {
  vec4 base = texture(u_input, v_uv);
  vec3 c = fxSaturate(base.rgb, 2.1);
  c = fxContrast(c, 1.2);
  c = fxHueRotate(c, -20.0);
  c *= 1.05;
  fragColor = vec4(clamp(c, 0.0, 1.0), base.a);
}`,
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
    code: `uniform float u_segments;
uniform float u_rotation;
void main() {
  float aspect = u_resolution.x / max(u_resolution.y, 1.0);
  vec2 p = v_uv - 0.5;
  p.x *= aspect;
  float r = length(p);
  float seg = 6.28318530718 / max(3.0, floor(u_segments + 0.5));
  float a = atan(p.y, p.x) - radians(u_rotation);
  a = mod(a, seg);
  a = min(a, seg - a);
  vec2 q = vec2(cos(a), sin(a)) * r;
  q.x /= aspect;
  q += 0.5;
  // Mirror-repeat so samples past the edge reflect back into the frame.
  q = 1.0 - abs(1.0 - mod(q, 2.0));
  fragColor = texture(u_input, q);
}`,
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
    grade: { contrast: 108, brightness: 104 },
    code: `uniform float u_ribs;
uniform float u_blur;
${GLSL_COLOR_HELPERS}
${GLSL_BLUR_HELPER}
void main() {
  float ribs = max(1.0, floor(u_ribs + 0.5));
  float local = fract(v_uv.x * ribs) - 0.5;
  // Each rib acts as a cylindrical lens: offset grows toward the rib edges.
  float bend = local * abs(local) * 1.6 / ribs;
  vec2 uv = vec2(clamp(v_uv.x - bend, 0.0, 1.0), v_uv.y);
  vec4 col = fxDiscBlur(uv, max(0.0, u_blur));
  float edge = smoothstep(0.32, 0.5, abs(local));
  float sheen = (1.0 - abs(local) * 2.0) * 0.06;
  vec3 c = col.rgb * (1.0 - edge * 0.18) + sheen;
  c = fxContrast(c, 1.08) * 1.04;
  fragColor = vec4(clamp(c, 0.0, 1.0), col.a);
}`,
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
    code: `uniform float u_blur;
${GLSL_BLUR_HELPER}
void main() {
  vec4 col = fxDiscBlur(v_uv, max(0.0, u_blur));
  fragColor = vec4(clamp(col.rgb * 1.04, 0.0, 1.0), col.a);
}`,
    source: "builtin",
  },
  {
    id: "vfx_shutter",
    name: "Shutter",
    category: "stylize",
    description: "Directional shutter drag and motion cadence blur.",
    accentColor: "#c084fc",
    defaultDuration: 1.6,
    previewFilter: "contrast(1.08) blur(0.6px)",
    params: [
      { key: "blur", label: "Shutter Drag", min: 0, max: 100, unit: "%", defaultValue: 55 },
      { key: "angle", label: "Angle", min: 0, max: 360, unit: "°", defaultValue: 0 },
    ],
    grade: { contrast: 108 },
    code: `uniform float u_blur;
uniform float u_angle;
void main() {
  float rad = radians(u_angle);
  float aspect = u_resolution.x / max(u_resolution.y, 1.0);
  vec2 dir = vec2(cos(rad), sin(rad) * aspect) * (u_blur / 100.0) * 0.045;
  vec4 acc = vec4(0.0);
  for (int i = 0; i < 12; i++) {
    float t = float(i) / 11.0 - 0.5;
    vec2 q = clamp(v_uv + dir * t, 0.0, 1.0);
    acc += texture(u_input, q);
  }
  fragColor = acc / 12.0;
}`,
    source: "builtin",
  },
  {
    id: "vfx_cutout_flicker",
    name: "Cutout Flicker",
    category: "stylize",
    description: "Stop-motion paper-cutout exposure flicker and micro-jitter.",
    accentColor: "#fbbf24",
    defaultDuration: 2.0,
    previewFilter: "contrast(1.12) brightness(1.04)",
    params: [
      { key: "flicker", label: "Flicker", min: 0, max: 100, unit: "%", defaultValue: 45 },
      { key: "jitter", label: "Jitter", min: 0, max: 100, unit: "%", defaultValue: 35 },
      { key: "speed", label: "FPS", min: 4, max: 24, step: 1, unit: "fps", defaultValue: 12 },
    ],
    grade: { contrast: 112 },
    code: `uniform float u_flicker;
uniform float u_jitter;
uniform float u_speed;
float cfHash(float n) { return fract(sin(n) * 43758.5453123); }
void main() {
  float stepT = floor(u_time * max(1.0, u_speed));
  vec2 off = (vec2(cfHash(stepT * 13.7), cfHash(stepT * 29.3)) - 0.5) * (u_jitter / 100.0) * 0.015;
  vec2 q = clamp(v_uv + off, 0.0, 1.0);
  vec4 base = texture(u_input, q);
  float expMul = 1.0 + (cfHash(stepT * 7.1) - 0.5) * (u_flicker / 100.0) * 0.45;
  vec3 c = clamp(base.rgb * expMul, 0.0, 1.0);
  fragColor = vec4(c, base.a);
}`,
    source: "builtin",
  },
  {
    id: "vfx_grid_overlay",
    name: "Grid",
    category: "stylize",
    description: "Crisp editorial grid lines overlaid on the frame.",
    accentColor: "#38bdf8",
    defaultDuration: 2.0,
    previewFilter: "contrast(1.06)",
    params: [
      { key: "cells", label: "Cells", min: 2, max: 24, step: 1, unit: "", defaultValue: 6 },
      { key: "opacity", label: "Opacity", min: 0, max: 100, unit: "%", defaultValue: 55 },
      { key: "thickness", label: "Line Width", min: 1, max: 6, step: 0.5, unit: "px", defaultValue: 1.5 },
    ],
    grade: {},
    code: `uniform float u_cells;
uniform float u_opacity;
uniform float u_thickness;
void main() {
  vec4 base = texture(u_input, v_uv);
  float n = max(2.0, floor(u_cells + 0.5));
  vec2 res = max(u_resolution, vec2(1.0));
  vec2 g = abs(fract(v_uv * n) - 0.5);
  vec2 pxDist = g * (res / n);
  float line = 1.0 - smoothstep(0.0, max(0.5, u_thickness), min(pxDist.x, pxDist.y));
  vec3 col = mix(base.rgb, vec3(1.0), line * clamp(u_opacity / 100.0, 0.0, 1.0));
  fragColor = vec4(col, base.a);
}`,
    source: "builtin",
  },
  {
    id: "vfx_popup",
    name: "Popup",
    category: "distort",
    description: "Rhythmic elastic scale-pop pulse.",
    accentColor: "#f472b6",
    defaultDuration: 1.2,
    previewFilter: "contrast(1.1) saturate(1.1)",
    params: [
      { key: "pop", label: "Pop Scale", min: 0, max: 100, unit: "%", defaultValue: 40 },
      { key: "speed", label: "Speed", min: 0.5, max: 8, step: 0.5, unit: "Hz", defaultValue: 2.0 },
    ],
    grade: { contrast: 110, saturation: 110 },
    code: `uniform float u_pop;
uniform float u_speed;
void main() {
  float t = fract(u_time * max(0.2, u_speed));
  float env = exp(-t * 5.0) * sin(t * 18.0) * 0.5 + smoothstep(0.0, 0.15, t) * (1.0 - smoothstep(0.15, 0.6, t));
  float sc = 1.0 + env * (u_pop / 100.0) * 0.25;
  vec2 uv = (v_uv - 0.5) / max(0.5, sc) + 0.5;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
    fragColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }
  fragColor = texture(u_input, uv);
}`,
    source: "builtin",
  },
  {
    id: "vfx_red_frame",
    name: "Red Frame",
    category: "light-film",
    description: "Bold red editorial border and subtle crimson edge wash.",
    accentColor: "#ef4444",
    defaultDuration: 2.0,
    previewFilter: "contrast(1.12) saturate(1.2)",
    params: [
      { key: "border", label: "Border", min: 1, max: 12, step: 0.5, unit: "%", defaultValue: 3.5 },
      { key: "tint", label: "Red Wash", min: 0, max: 100, unit: "%", defaultValue: 25 },
      { key: "pulse", label: "Pulse", min: 0, max: 100, unit: "%", defaultValue: 35 },
    ],
    grade: { contrast: 112, saturation: 120 },
    code: `uniform float u_border;
uniform float u_tint;
uniform float u_pulse;
void main() {
  vec4 base = texture(u_input, v_uv);
  float b = clamp(u_border / 100.0, 0.005, 0.2);
  float edge = max(
    step(v_uv.x, b) + step(1.0 - b, v_uv.x),
    step(v_uv.y, b) + step(1.0 - b, v_uv.y)
  );
  float p = 1.0 - (u_pulse / 100.0) * 0.35 * (0.5 + 0.5 * sin(u_time * 5.0));
  vec3 washed = mix(base.rgb, base.rgb * vec3(1.15, 0.75, 0.75) + vec3(0.12, 0.0, 0.0), clamp(u_tint / 100.0, 0.0, 1.0));
  vec3 red = vec3(0.94, 0.16, 0.16) * p;
  vec3 col = mix(washed, red, clamp(edge, 0.0, 1.0));
  fragColor = vec4(clamp(col, 0.0, 1.0), base.a);
}`,
    source: "builtin",
  },
  {
    id: "vfx_tile_mask",
    name: "Tile Mask",
    category: "distort",
    description: "Splits and masks the frame into clean tiled cells with gap.",
    accentColor: "#2dd4bf",
    defaultDuration: 2.0,
    previewFilter: "contrast(1.08)",
    params: [
      { key: "tiles", label: "Tiles", min: 2, max: 10, step: 1, unit: "", defaultValue: 3 },
      { key: "gap", label: "Gap", min: 0, max: 35, step: 1, unit: "%", defaultValue: 10 },
      { key: "repeat", label: "Repeat Image", min: 0, max: 1, step: 1, unit: "", defaultValue: 0 },
    ],
    grade: {},
    code: `uniform float u_tiles;
uniform float u_gap;
uniform float u_repeat;
void main() {
  float n = max(2.0, floor(u_tiles + 0.5));
  vec2 cell = floor(v_uv * n);
  vec2 f = fract(v_uv * n);
  float g = clamp(u_gap / 200.0, 0.0, 0.45);
  float mask = step(g, f.x) * step(f.x, 1.0 - g) * step(g, f.y) * step(f.y, 1.0 - g);
  vec2 innerUv = clamp((f - g) / max(0.001, 1.0 - 2.0 * g), 0.0, 1.0);
  vec2 sampleUv = u_repeat > 0.5 ? innerUv : (cell + innerUv) / n;
  vec4 col = texture(u_input, clamp(sampleUv, 0.0, 1.0));
  fragColor = vec4(col.rgb * mask, col.a * mask);
}`,
    source: "builtin",
  },
  {
    id: "vfx_person_flash",
    name: "Person Flash",
    category: "light-film",
    description: "Subject-isolated highlight flash burst that makes the person pop.",
    accentColor: "#fde047",
    defaultDuration: 1.0,
    defaultApplyTo: "subject",
    previewFilter: "brightness(1.35) contrast(1.15)",
    params: [
      { key: "flash", label: "Flash Peak", min: 0, max: 100, unit: "%", defaultValue: 75 },
      { key: "glow", label: "Highlight Lift", min: 0, max: 100, unit: "%", defaultValue: 45 },
      { key: "speed", label: "Pulse Speed", min: 0.5, max: 6, step: 0.5, unit: "Hz", defaultValue: 1.5 },
    ],
    grade: { brightness: 120, contrast: 112 },
    code: `uniform float u_flash;
uniform float u_glow;
uniform float u_speed;
void main() {
  vec4 base = texture(u_input, v_uv);
  float t = fract(u_time * max(0.2, u_speed));
  float burst = pow(max(0.0, 1.0 - t * 1.6), 2.0);
  float lift = (u_glow / 100.0) * 0.25;
  float peak = (u_flash / 100.0) * 0.85 * burst;
  vec3 c = base.rgb * (1.0 + lift + peak * 0.8) + vec3(1.0, 0.98, 0.92) * peak * 0.65;
  fragColor = vec4(clamp(c, 0.0, 1.0), base.a);
}`,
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
  const amount = Math.max(0, Math.min(1, (effectConfig.amount / 100) * progressRatio));
  if (amount <= 0.01) return "";
  // A GLSL body owns the look (CodeShaderOverlay in preview, the compositor in
  // export). Returning a CSS chain too would apply the effect twice in preview
  // while export applies it once.
  if (isGlslShaderCode(effectConfig.code)) return "";
  const preset = listVideoEffects().find((e) => e.id === effectConfig.effectId);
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
    code: input.code ?? DEFAULT_CUSTOM_EFFECT_GLSL,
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
