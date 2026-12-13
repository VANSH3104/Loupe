/**
 * Dynamic Text Effects Catalog
 *
 * Starter library of 34+ visual text effects organized into studio categories:
 * Glow, Blur, Glitch, 3D, Texture, Particles, Shadow, Creative, and Custom.
 * Every effect generates internal Sucrase-compilable code so users, AI, and
 * AI Playground can inspect, customize, import, and export effects freely.
 */

import type { CSSProperties } from "react";
import type { TextAnimationId } from "./text-animations";

export type TextEffectCategory =
  | "glow"
  | "blur"
  | "glitch"
  | "3d"
  | "texture"
  | "particles"
  | "shadow"
  | "creative"
  | "custom";

export const TEXT_EFFECT_CATEGORIES: ReadonlyArray<{
  id: "all" | TextEffectCategory;
  label: string;
}> = [
  { id: "all", label: "All" },
  { id: "glow", label: "Glow" },
  { id: "blur", label: "Blur" },
  { id: "glitch", label: "Glitch" },
  { id: "3d", label: "3D" },
  { id: "texture", label: "Texture" },
  { id: "particles", label: "Particles" },
  { id: "shadow", label: "Shadow" },
  { id: "creative", label: "Creative" },
  { id: "custom", label: "Custom" },
];

export interface TextEffectTemplate {
  id: string;
  name: string;
  category: TextEffectCategory;
  description: string;
  defaultColor: string;
  defaultIntensity: number;
  defaultSpread: number;
  defaultDuration: number;
  animationId: TextAnimationId;
  previewStyle: (color: string, intensity: number, spread: number) => CSSProperties;
  buildCode: (color: string, intensity: number, spread: number) => string;
}

const makeGlow = (
  id: string,
  name: string,
  description: string,
  defaultColor: string,
  defaultIntensity: number,
  defaultSpread: number,
  animationId: TextAnimationId = "pulse"
): TextEffectTemplate => ({
  id,
  name,
  category: "glow",
  description,
  defaultColor,
  defaultIntensity,
  defaultSpread,
  defaultDuration: 1.1,
  animationId,
  previewStyle: (c, inten, sp) => ({
    color: "#ffffff",
    textShadow: `0 0 ${Math.round(sp * 0.5)}px ${c}, 0 0 ${Math.round(sp * 1.4)}px ${c}`,
    opacity: 0.72 + (inten / 100) * 0.28,
  }),
  buildCode: (c, inten, sp) => `function effect(ctx) {
  const pulse = 0.85 + 0.15 * Math.sin(ctx.time * 4.2 + ctx.index * 0.25);
  return {
    scale: 1 + ${(inten / 100) * 0.06} * Math.sin(ctx.time * 3.5),
    opacity: ctx.easeOut(ctx.clamp(ctx.progress * 3)),
    blur: Math.max(0, (1 - pulse) * ${(sp * 0.12).toFixed(2)}),
    color: "${c}",
  };
}`,
});

export const BUILTIN_TEXT_EFFECT_TEMPLATES: readonly TextEffectTemplate[] = [
  // Glow (6)
  makeGlow("fx_neon_glow", "Neon Glow", "Vibrant electric neon bloom with subtle pulse.", "#a855f7", 80, 14, "pulse"),
  makeGlow("fx_outer_glow", "Outer Glow", "Clean halo radiance around crisp letterforms.", "#38bdf8", 75, 16, "fade"),
  makeGlow("fx_soft_glow", "Soft Glow", "Warm ambient glow with gentle entrance.", "#f59e0b", 70, 14, "breathe"),
  makeGlow("fx_bloom", "Bloom", "High-energy specular bloom with soft falloff.", "#f472b6", 85, 18, "pulse"),
  makeGlow("fx_electric_glow", "Electric Glow", "Charged cyan energy with micro flicker.", "#22d3ee", 85, 14, "pulse"),
  makeGlow("fx_light_sweep", "Light Sweep", "Shining highlight sweeping across characters.", "#fef08a", 80, 12, "fade"),

  // Blur (4)
  {
    id: "fx_gaussian_blur",
    name: "Gaussian Blur",
    category: "blur",
    description: "Optical rack-focus pull from soft bokeh to sharp.",
    defaultColor: "#ffffff",
    defaultIntensity: 70,
    defaultSpread: 10,
    defaultDuration: 0.65,
    animationId: "blur-in",
    previewStyle: () => ({ color: "#ffffff", filter: "blur(1.4px)", opacity: 0.88 }),
    buildCode: (_c, _inten, sp) => `function effect(ctx) {
  const p = ctx.easeOut(ctx.clamp(ctx.progress * 2.4));
  return { blur: (1 - p) * ${Math.max(4, sp)}, scale: 1.06 - 0.06 * p, opacity: p };
}`,
  },
  {
    id: "fx_motion_blur",
    name: "Motion Blur",
    category: "blur",
    description: "Fast directional slide with optical motion streak.",
    defaultColor: "#e2e8f0",
    defaultIntensity: 75,
    defaultSpread: 12,
    defaultDuration: 0.55,
    animationId: "slide-left",
    previewStyle: () => ({ color: "#ffffff", textShadow: "-6px 0 6px rgba(255,255,255,0.45)" }),
    buildCode: (_c, inten, sp) => `function effect(ctx) {
  const p = ctx.easeOut(ctx.clamp(ctx.progress * 2.5));
  return { x: (1 - p) * -40, blur: (1 - p) * ${(sp * 0.7).toFixed(1)}, opacity: p };
}`,
  },
  {
    id: "fx_frosted_glass",
    name: "Frosted Glass",
    category: "blur",
    description: "Translucent glass sheen with crisp specular edge.",
    defaultColor: "#e2e8f0",
    defaultIntensity: 65,
    defaultSpread: 10,
    defaultDuration: 0.7,
    animationId: "blur-in",
    previewStyle: () => ({
      color: "rgba(255,255,255,0.88)",
      backgroundColor: "rgba(255,255,255,0.08)",
      border: "1px solid rgba(255,255,255,0.22)",
      padding: "2px 7px",
      borderRadius: "6px",
    }),
    buildCode: () => `function effect(ctx) {
  const p = ctx.easeOut(ctx.clamp(ctx.progress * 2.2));
  return { scale: 0.92 + 0.08 * p, blur: (1 - p) * 6, opacity: p };
}`,
  },
  {
    id: "fx_soft_focus",
    name: "Soft Focus",
    category: "blur",
    description: "Dreamy halation with smooth fade settle.",
    defaultColor: "#f8fafc",
    defaultIntensity: 60,
    defaultSpread: 8,
    defaultDuration: 0.8,
    animationId: "fade",
    previewStyle: () => ({ color: "#f8fafc", textShadow: "0 0 8px rgba(255,255,255,0.55)" }),
    buildCode: () => `function effect(ctx) {
  const p = ctx.easeOut(ctx.clamp(ctx.progress * 2));
  return { blur: (1 - p) * 5, opacity: p };
}`,
  },

  // Glitch (5)
  {
    id: "fx_rgb_split",
    name: "RGB Split",
    category: "glitch",
    description: "Chromatic red/cyan channel separation.",
    defaultColor: "#ec4899",
    defaultIntensity: 80,
    defaultSpread: 6,
    defaultDuration: 0.6,
    animationId: "glitch",
    previewStyle: (c) => ({ color: "#ffffff", textShadow: `2px 0 0 ${c}, -2px 0 0 #06b6d4` }),
    buildCode: (_c, inten) => `function effect(ctx) {
  const active = ctx.progress < 0.35 ? 1 : 0;
  const amp = active * ${(inten / 100) * 7};
  return { x: Math.sin(ctx.time * 48 + ctx.index * 2) * amp, opacity: 1 };
}`,
  },
  {
    id: "fx_digital_glitch",
    name: "Digital Glitch",
    category: "glitch",
    description: "Snappy digital jitter and frame-stepped offset.",
    defaultColor: "#22d3ee",
    defaultIntensity: 85,
    defaultSpread: 8,
    defaultDuration: 0.55,
    animationId: "glitch",
    previewStyle: () => ({ color: "#ffffff", textShadow: "-2px -1px 0 #22d3ee, 2px 1px 0 #f43f5e" }),
    buildCode: (_c, inten) => `function effect(ctx) {
  const step = Math.floor(ctx.time * 18);
  const amp = ctx.progress < 0.4 ? ${(inten / 100) * 9} : 0;
  return { x: Math.sin(step * 7 + ctx.index) * amp, y: Math.cos(step * 3) * (amp * 0.35) };
}`,
  },
  {
    id: "fx_vhs_distort",
    name: "VHS Distortion",
    category: "glitch",
    description: "Analog tape tracking wobble and scan jitter.",
    defaultColor: "#a855f7",
    defaultIntensity: 70,
    defaultSpread: 6,
    defaultDuration: 1.0,
    animationId: "glitch",
    previewStyle: () => ({ color: "#f1f5f9", textShadow: "1.5px 0 0 #a855f7, -1.5px 0 0 #38bdf8" }),
    buildCode: (_c, inten) => `function effect(ctx) {
  return { x: Math.sin(ctx.time * 16 + ctx.index * 0.6) * ${(inten / 100) * 3.5}, opacity: 0.94 };
}`,
  },
  {
    id: "fx_wave_distort",
    name: "Wave Distortion",
    category: "glitch",
    description: "Fluid horizontal ripple across characters.",
    defaultColor: "#38bdf8",
    defaultIntensity: 70,
    defaultSpread: 8,
    defaultDuration: 1.3,
    animationId: "breathe",
    previewStyle: (c) => ({ color: "#ffffff", textShadow: `0 2px 10px ${c}` }),
    buildCode: (_c, inten) => `function effect(ctx) {
  const wave = Math.sin(ctx.time * 4.5 - ctx.index * 0.55);
  return { y: wave * ${(inten / 100) * 8}, rotate: wave * ${(inten / 100) * 4} };
}`,
  },
  {
    id: "fx_scanlines",
    name: "Scanlines",
    category: "glitch",
    description: "CRT monitor micro-flicker with crisp edges.",
    defaultColor: "#4ade80",
    defaultIntensity: 65,
    defaultSpread: 6,
    defaultDuration: 0.9,
    animationId: "pulse",
    previewStyle: (c) => ({ color: c, textShadow: `0 0 8px ${c}` }),
    buildCode: (c) => `function effect(ctx) {
  const flick = 0.88 + 0.12 * Math.sin(ctx.time * 32);
  return { opacity: flick, color: "${c}" };
}`,
  },

  // 3D (4)
  {
    id: "fx_3d_extrude",
    name: "3D Extrusion",
    category: "3d",
    description: "Layered isometric shadow extrusion with pop.",
    defaultColor: "#8b5cf6",
    defaultIntensity: 80,
    defaultSpread: 6,
    defaultDuration: 0.7,
    animationId: "pop-in",
    previewStyle: (c) => ({
      color: "#ffffff",
      textShadow: `1px 1px 0 ${c}, 2px 2px 0 ${c}, 3px 3px 0 #4c1d95, 4px 5px 10px rgba(0,0,0,0.7)`,
    }),
    buildCode: () => `function effect(ctx) {
  const p = ctx.spring(ctx.clamp(ctx.progress * 2.2));
  return { scale: 0.75 + 0.25 * p, y: (1 - p) * 18, opacity: ctx.clamp(p * 1.5) };
}`,
  },
  {
    id: "fx_bevel",
    name: "Bevel",
    category: "3d",
    description: "Sculpted specular top highlight and deep base.",
    defaultColor: "#cbd5e1",
    defaultIntensity: 75,
    defaultSpread: 6,
    defaultDuration: 0.65,
    animationId: "fade",
    previewStyle: () => ({ color: "#f8fafc", textShadow: "0 -1px 0 #ffffff, 0 2px 3px rgba(0,0,0,0.85)" }),
    buildCode: () => `function effect(ctx) {
  const p = ctx.easeOut(ctx.clamp(ctx.progress * 2.2));
  return { scale: 0.94 + 0.06 * p, opacity: p };
}`,
  },
  {
    id: "fx_liquid_chrome",
    name: "Liquid Chrome",
    category: "3d",
    description: "Reflective metallic sheen with fluid wave.",
    defaultColor: "#38bdf8",
    defaultIntensity: 75,
    defaultSpread: 8,
    defaultDuration: 1.4,
    animationId: "breathe",
    previewStyle: (c) => ({
      backgroundImage: `linear-gradient(135deg, #ffffff 20%, ${c} 65%, #818cf8 100%)`,
      WebkitBackgroundClip: "text",
      color: "transparent",
    }),
    buildCode: (_c, inten) => `function effect(ctx) {
  const wave = Math.sin(ctx.time * 3.8 - ctx.index * 0.45);
  return { y: wave * ${(inten / 100) * 5}, scale: 1 + wave * 0.03 };
}`,
  },
  {
    id: "fx_3d_shadow",
    name: "3D Shadow",
    category: "3d",
    description: "Deep perspective shadow lifting text off screen.",
    defaultColor: "#6366f1",
    defaultIntensity: 80,
    defaultSpread: 10,
    defaultDuration: 0.7,
    animationId: "rise-up",
    previewStyle: (c) => ({ color: "#ffffff", textShadow: `0 4px 0 ${c}, 0 8px 14px rgba(0,0,0,0.8)` }),
    buildCode: () => `function effect(ctx) {
  const p = ctx.easeOut(ctx.clamp(ctx.progress * 2.2));
  return { y: (1 - p) * 20, opacity: p };
}`,
  },

  // Texture (4)
  {
    id: "fx_gold_foil",
    name: "Gold Foil",
    category: "texture",
    description: "Warm metallic gold gradient with shimmer.",
    defaultColor: "#fbbf24",
    defaultIntensity: 80,
    defaultSpread: 10,
    defaultDuration: 1.1,
    animationId: "fade",
    previewStyle: () => ({
      backgroundImage: "linear-gradient(135deg, #fef08a, #f59e0b, #b45309)",
      WebkitBackgroundClip: "text",
      color: "transparent",
    }),
    buildCode: () => `function effect(ctx) {
  const p = ctx.easeOut(ctx.clamp(ctx.progress * 2.4));
  return { scale: 0.96 + 0.04 * p, opacity: p };
}`,
  },
  {
    id: "fx_silver_foil",
    name: "Silver Foil",
    category: "texture",
    description: "Brushed platinum sheen with crisp contrast.",
    defaultColor: "#e2e8f0",
    defaultIntensity: 75,
    defaultSpread: 8,
    defaultDuration: 1.0,
    animationId: "fade",
    previewStyle: () => ({
      backgroundImage: "linear-gradient(135deg, #ffffff, #94a3b8, #f8fafc)",
      WebkitBackgroundClip: "text",
      color: "transparent",
    }),
    buildCode: () => `function effect(ctx) {
  const p = ctx.easeOut(ctx.clamp(ctx.progress * 2.4));
  return { opacity: p };
}`,
  },
  {
    id: "fx_holographic",
    name: "Holographic",
    category: "texture",
    description: "Iridescent prism spectrum across letterforms.",
    defaultColor: "#c084fc",
    defaultIntensity: 80,
    defaultSpread: 10,
    defaultDuration: 1.3,
    animationId: "breathe",
    previewStyle: () => ({
      backgroundImage: "linear-gradient(90deg, #38bdf8, #c084fc, #f472b6)",
      WebkitBackgroundClip: "text",
      color: "transparent",
    }),
    buildCode: (_c, inten) => `function effect(ctx) {
  return { y: Math.sin(ctx.time * 3.5 + ctx.index * 0.4) * ${(inten / 100) * 4}, opacity: 1 };
}`,
  },
  {
    id: "fx_grain",
    name: "Film Grain",
    category: "texture",
    description: "Subtle analog cinema micro-jitter.",
    defaultColor: "#f4f4f5",
    defaultIntensity: 60,
    defaultSpread: 6,
    defaultDuration: 1.0,
    animationId: "fade",
    previewStyle: () => ({ color: "#f4f4f5", opacity: 0.9 }),
    buildCode: () => `function effect(ctx) {
  return { x: Math.sin(ctx.time * 40 + ctx.index) * 0.6, opacity: 0.95 };
}`,
  },

  // Particles (4)
  {
    id: "fx_particle_glow",
    name: "Particle Glow",
    category: "particles",
    description: "Staggered sparkle scatter settling into crisp type.",
    defaultColor: "#fbbf24",
    defaultIntensity: 85,
    defaultSpread: 12,
    defaultDuration: 1.0,
    animationId: "pop-in",
    previewStyle: (c) => ({ color: "#fef3c7", textShadow: `0 0 10px ${c}, -7px -3px 4px ${c}, 7px 3px 4px ${c}` }),
    buildCode: (c, inten) => `function effect(ctx) {
  const delay = (ctx.index / Math.max(1, ctx.total)) * 0.45;
  const p = ctx.spring(ctx.clamp((ctx.progress - delay) * 2.4));
  const jitter = (1 - p) * ${(inten / 100) * 18};
  return {
    x: Math.sin(ctx.index * 3.1) * jitter,
    y: Math.cos(ctx.index * 2.7) * jitter,
    scale: 0.5 + 0.5 * p,
    opacity: ctx.clamp(p * 1.4),
  };
}`,
  },
  {
    id: "fx_spark_particles",
    name: "Spark Particles",
    category: "particles",
    description: "Energetic ember burst locking into position.",
    defaultColor: "#fb923c",
    defaultIntensity: 85,
    defaultSpread: 12,
    defaultDuration: 0.9,
    animationId: "pop-in",
    previewStyle: (c) => ({ color: "#ffedd5", textShadow: `0 0 10px ${c}` }),
    buildCode: (_c, inten) => `function effect(ctx) {
  const p = ctx.spring(ctx.clamp(ctx.progress * 2.5));
  const amp = (1 - p) * ${(inten / 100) * 22};
  return { x: Math.cos(ctx.index * 4) * amp, y: Math.sin(ctx.index * 3) * amp, opacity: p };
}`,
  },
  {
    id: "fx_snow_drift",
    name: "Snow Drift",
    category: "particles",
    description: "Gentle winter float with soft settle.",
    defaultColor: "#e0f2fe",
    defaultIntensity: 65,
    defaultSpread: 10,
    defaultDuration: 1.4,
    animationId: "drop-in",
    previewStyle: () => ({ color: "#f0f9ff", textShadow: "0 0 10px rgba(186,230,253,0.75)" }),
    buildCode: (_c, inten) => `function effect(ctx) {
  const p = ctx.easeOut(ctx.clamp(ctx.progress * 2));
  return { y: (1 - p) * -22 + Math.sin(ctx.time * 2 + ctx.index) * ${(inten / 100) * 3}, opacity: p };
}`,
  },
  {
    id: "fx_confetti_pop",
    name: "Confetti Pop",
    category: "particles",
    description: "Playful multi-angle scatter and bounce.",
    defaultColor: "#f472b6",
    defaultIntensity: 80,
    defaultSpread: 10,
    defaultDuration: 0.85,
    animationId: "bounce",
    previewStyle: () => ({ color: "#ffffff", textShadow: "-2px 0 0 #38bdf8, 2px 0 0 #f472b6" }),
    buildCode: (_c, inten) => `function effect(ctx) {
  const p = ctx.spring(ctx.clamp(ctx.progress * 2.3));
  return { rotate: (1 - p) * (ctx.index % 2 === 0 ? 18 : -18), scale: 0.6 + 0.4 * p, opacity: p };
}`,
  },

  // Shadow (4)
  {
    id: "fx_drop_shadow",
    name: "Drop Shadow",
    category: "shadow",
    description: "Clean editorial elevation shadow.",
    defaultColor: "#000000",
    defaultIntensity: 80,
    defaultSpread: 12,
    defaultDuration: 0.6,
    animationId: "fade",
    previewStyle: () => ({ color: "#ffffff", textShadow: "0 4px 10px rgba(0,0,0,0.9)" }),
    buildCode: () => `function effect(ctx) {
  const p = ctx.easeOut(ctx.clamp(ctx.progress * 2.5));
  return { opacity: p };
}`,
  },
  {
    id: "fx_long_shadow",
    name: "Long Shadow",
    category: "shadow",
    description: "Bold diagonal graphic shadow.",
    defaultColor: "#4c1d95",
    defaultIntensity: 85,
    defaultSpread: 8,
    defaultDuration: 0.65,
    animationId: "slide-left",
    previewStyle: (c) => ({ color: "#ffffff", textShadow: `1px 1px 0 ${c}, 2px 2px 0 ${c}, 3px 3px 0 ${c}, 4px 4px 0 ${c}` }),
    buildCode: () => `function effect(ctx) {
  const p = ctx.easeOut(ctx.clamp(ctx.progress * 2.4));
  return { x: (1 - p) * -14, y: (1 - p) * -14, opacity: p };
}`,
  },
  {
    id: "fx_retro_shadow",
    name: "Retro Shadow",
    category: "shadow",
    description: "Crisp offset pop-art shadow.",
    defaultColor: "#f43f5e",
    defaultIntensity: 85,
    defaultSpread: 4,
    defaultDuration: 0.6,
    animationId: "pop-in",
    previewStyle: (c) => ({ color: "#ffffff", textShadow: `2.5px 2.5px 0 ${c}` }),
    buildCode: () => `function effect(ctx) {
  const p = ctx.spring(ctx.clamp(ctx.progress * 2.4));
  return { scale: 0.8 + 0.2 * p, opacity: p };
}`,
  },
  {
    id: "fx_offset_outline",
    name: "Offset Outline",
    category: "shadow",
    description: "High-contrast crisp border outline.",
    defaultColor: "#000000",
    defaultIntensity: 90,
    defaultSpread: 4,
    defaultDuration: 0.5,
    animationId: "none",
    previewStyle: () => ({ color: "#ffffff", WebkitTextStroke: "1px #a855f7" }),
    buildCode: () => `function effect(ctx) {
  return { opacity: 1 };
}`,
  },

  // Creative (3)
  {
    id: "fx_gradient_fill",
    name: "Gradient Fill",
    category: "creative",
    description: "Vibrant multi-stop gradient typography.",
    defaultColor: "#a855f7",
    defaultIntensity: 80,
    defaultSpread: 8,
    defaultDuration: 0.8,
    animationId: "fade",
    previewStyle: (c) => ({
      backgroundImage: `linear-gradient(90deg, ${c}, #ec4899, #f59e0b)`,
      WebkitBackgroundClip: "text",
      color: "transparent",
    }),
    buildCode: () => `function effect(ctx) {
  const p = ctx.easeOut(ctx.clamp(ctx.progress * 2.2));
  return { opacity: p, scale: 0.95 + 0.05 * p };
}`,
  },
  {
    id: "fx_duotone",
    name: "Duotone",
    category: "creative",
    description: "Stylized two-tone contrast punch.",
    defaultColor: "#38bdf8",
    defaultIntensity: 75,
    defaultSpread: 8,
    defaultDuration: 0.75,
    animationId: "pop-in",
    previewStyle: (c) => ({ color: c, textShadow: "2px 2px 0 #1e1b4b" }),
    buildCode: () => `function effect(ctx) {
  const p = ctx.easeOut(ctx.clamp(ctx.progress * 2.5));
  return { scale: 0.9 + 0.1 * p, opacity: p };
}`,
  },
  {
    id: "fx_vintage_print",
    name: "Vintage Print",
    category: "creative",
    description: "Warm retro cinema typography.",
    defaultColor: "#fde68a",
    defaultIntensity: 70,
    defaultSpread: 8,
    defaultDuration: 0.9,
    animationId: "fade",
    previewStyle: () => ({ color: "#fef3c7", textShadow: "1px 2px 0 rgba(120,53,15,0.8)" }),
    buildCode: () => `function effect(ctx) {
  const p = ctx.easeOut(ctx.clamp(ctx.progress * 2));
  return { opacity: p * 0.95 };
}`,
  },
];
