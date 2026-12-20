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
  buildCode: (c, inten, sp) => {
    const glow1 = Math.max(2, Math.round((sp * inten) / 140));
    const glow2 = Math.max(8, Math.round((sp * inten) / 55));
    const pulseAmt = id === "fx_neon_glow" || id === "fx_bloom" || id === "fx_electric_glow" ? 0.14 : 0;
    return `function effect(ctx) {
  const pulse = ${pulseAmt > 0 ? `0.86 + ${pulseAmt} * Math.sin(ctx.time * 4.2 + ctx.index * 0.35)` : "1"};
  return {
    opacity: pulse,
    textShadow: \`0 0 ${glow1}px ${c}, 0 0 ${glow2}px ${c}\`,
  };
}`;
  },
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
    buildCode: (_c, inten, sp) => {
      const blurPx = Math.max(0.8, (sp * (inten / 100)) * 0.28).toFixed(2);
      return `function effect(ctx) {
  return { blur: ${blurPx}, opacity: 0.92 };
}`;
    },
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
    buildCode: (c, inten, sp) => {
      const streak = Math.max(3, Math.round((sp * inten) / 140));
      const blur = Math.max(2, Math.round(sp * 0.5));
      return `function effect(ctx) {
  return { textShadow: \`-${streak}px 0 ${blur}px ${c}, -${streak * 2}px 0 ${blur + 2}px rgba(255,255,255,0.28)\` };
}`;
    },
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
    buildCode: (_c, inten, sp) => {
      const blurPx = Math.max(0.4, (sp * (inten / 100)) * 0.12).toFixed(2);
      return `function effect(ctx) {
  return {
    opacity: 0.88,
    blur: ${blurPx},
    color: "rgba(255,255,255,0.9)",
    textShadow: "0 1px 8px rgba(226,232,240,0.45)",
  };
}`;
    },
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
    buildCode: (c, inten, sp) => {
      const halo = Math.max(4, Math.round((sp * inten) / 100));
      return `function effect(ctx) {
  return { blur: 0.6, textShadow: \`0 0 ${halo}px ${c}\` };
}`;
    },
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
    buildCode: (c, inten, sp) => {
      const offset = Math.max(1.5, ((sp * inten) / 220)).toFixed(1);
      return `function effect(ctx) {
  const jitter = Math.sin(ctx.time * 24 + ctx.index * 1.7) * 0.6;
  return {
    textShadow: \`${offset}px 0 0 ${c}, -${offset}px 0 0 #06b6d4\`,
    x: jitter,
  };
}`;
    },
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
    buildCode: (c, inten) => `function effect(ctx) {
  const step = Math.floor(ctx.time * 16);
  const burst = (step % 7 === 0 || step % 11 === 0) ? ${(inten / 100) * 6} : 0;
  return {
    x: Math.sin(step * 7 + ctx.index) * burst,
    y: Math.cos(step * 3) * (burst * 0.3),
    textShadow: \`-2px -1px 0 ${c}, 2px 1px 0 #f43f5e\`,
  };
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
    buildCode: (c, inten) => `function effect(ctx) {
  return {
    x: Math.sin(ctx.time * 16 + ctx.index * 0.6) * ${(inten / 100) * 2.5},
    opacity: 0.94,
    textShadow: \`1.5px 0 0 ${c}, -1.5px 0 0 #38bdf8\`,
  };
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
    buildCode: (c, inten, sp) => `function effect(ctx) {
  const wave = Math.sin(ctx.time * 4.5 - ctx.index * 0.55);
  return {
    y: wave * ${(inten / 100) * 6},
    rotate: wave * ${(inten / 100) * 3.5},
    textShadow: \`0 2px ${Math.max(4, sp)}px ${c}\`,
  };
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
    buildCode: (c, _inten, sp) => `function effect(ctx) {
  const flick = 0.88 + 0.12 * Math.sin(ctx.time * 32);
  return { opacity: flick, color: "${c}", textShadow: \`0 0 ${Math.max(4, sp)}px ${c}\` };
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
    buildCode: (c, inten, sp) => {
      const depth = Math.max(4, Math.round((sp * inten) / 100));
      const layers = Array.from({ length: depth }, (_, idx) => `${(idx + 1) * 1.5}px ${(idx + 1) * 1.5}px 0 ${c}`).join(", ");
      const end = Math.round((depth + 1) * 1.5);
      return `function effect(ctx) {
  return {
    textShadow: \`${layers}, ${end}px ${end + 2}px 10px rgba(0,0,0,0.75)\`,
  };
}`;
    },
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
    buildCode: (c) => `function effect(ctx) {
  return {
    textShadow: \`0 -1px 0 ${c}, 0 2px 3px rgba(0,0,0,0.85)\`,
  };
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
    buildCode: (c, inten) => `function effect(ctx) {
  const wave = Math.sin(ctx.time * 3.8 - ctx.index * 0.45);
  return {
    color: wave > 0.35 ? "#ffffff" : "${c}",
    textShadow: \`0 1px 0 #e2e8f0, 0 3px 10px rgba(56,189,248,0.45)\`,
    y: wave * ${(inten / 100) * 2.5},
  };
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
    buildCode: (c, inten, sp) => {
      const drop = Math.max(3, Math.round((sp * inten) / 180));
      return `function effect(ctx) {
  return {
    textShadow: \`0 ${drop}px 0 ${c}, 0 ${drop * 2}px 14px rgba(0,0,0,0.8)\`,
  };
}`;
    },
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
    buildCode: (c) => `function effect(ctx) {
  const sheen = Math.sin(ctx.time * 3.2 - ctx.index * 0.5);
  return {
    color: sheen > 0.5 ? "#fef08a" : "${c}",
    textShadow: "0 1px 0 #b45309, 0 2px 8px rgba(245,158,11,0.45)",
  };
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
    buildCode: (c) => `function effect(ctx) {
  const sheen = Math.sin(ctx.time * 3.0 - ctx.index * 0.45);
  return {
    color: sheen > 0.4 ? "#ffffff" : "${c}",
    textShadow: "0 1px 0 #64748b, 0 2px 6px rgba(148,163,184,0.4)",
  };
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
    buildCode: () => `function effect(ctx) {
  const palette = ["#38bdf8", "#c084fc", "#f472b6", "#818cf8"];
  const idx = Math.floor((ctx.time * 2 + ctx.index * 0.4)) % palette.length;
  return {
    color: palette[Math.abs(idx)],
    textShadow: "0 0 8px rgba(192,132,252,0.5)",
  };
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
    buildCode: (c) => `function effect(ctx) {
  return { x: Math.sin(ctx.time * 40 + ctx.index) * 0.5, opacity: 0.92, color: "${c}" };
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
    buildCode: (c, inten, sp) => {
      const count = Math.max(2, Math.min(5, Math.round(inten / 22)));
      const radius = Math.max(10, sp * 1.6);
      return `function effect(ctx) {
  const particles = [];
  for (let i = 0; i < ${count}; i++) {
    const seed = ctx.index * 13.7 + i * 7.3;
    const phase = (ctx.time * 0.75 + (seed % 1)) % 1;
    const angle = seed * 2.4 + ctx.time * 0.8;
    const dist = (0.35 + phase * 0.9) * ${radius};
    particles.push({
      dx: Math.cos(angle) * dist,
      dy: Math.sin(angle) * dist - phase * 10,
      size: (1 - phase * 0.5) * 4.5,
      opacity: Math.sin(phase * Math.PI) * 0.95,
      color: i % 2 === 0 ? "${c}" : "#fef3c7",
      shape: "circle",
    });
  }
  return {
    textShadow: \`0 0 10px ${c}\`,
    particles,
  };
}`;
    },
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
    buildCode: (c, inten, sp) => {
      const count = Math.max(2, Math.min(6, Math.round(inten / 18)));
      const rise = Math.max(16, sp * 2.2);
      return `function effect(ctx) {
  const particles = [];
  for (let i = 0; i < ${count}; i++) {
    const seed = ctx.index * 9.1 + i * 5.7;
    const life = (ctx.time * 1.15 + (seed % 1)) % 1;
    particles.push({
      dx: Math.sin(seed * 3.1 + life * 4) * ${Math.max(8, sp)},
      dy: -life * ${rise} + Math.cos(seed) * 6,
      size: (1 - life * 0.6) * 4,
      opacity: (1 - life) * 0.95,
      color: i % 2 === 0 ? "${c}" : "#fde047",
      shape: "spark",
    });
  }
  return {
    textShadow: \`0 0 10px ${c}\`,
    particles,
  };
}`;
    },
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
    buildCode: (c, inten, sp) => {
      const count = Math.max(2, Math.min(5, Math.round(inten / 22)));
      const fall = Math.max(18, sp * 2.4);
      return `function effect(ctx) {
  const particles = [];
  for (let i = 0; i < ${count}; i++) {
    const seed = ctx.index * 11.3 + i * 4.9;
    const life = (ctx.time * 0.55 + (seed % 1)) % 1;
    particles.push({
      dx: Math.sin(ctx.time * 2 + seed) * ${Math.max(10, sp * 1.2)},
      dy: (life - 0.5) * ${fall},
      size: 3 + (i % 2) * 1.5,
      opacity: Math.sin(life * Math.PI) * 0.9,
      color: "${c}",
      shape: "circle",
    });
  }
  return {
    textShadow: \`0 0 10px ${c}\`,
    particles,
  };
}`;
    },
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
    buildCode: (c, inten, sp) => {
      const count = Math.max(2, Math.min(5, Math.round(inten / 20)));
      const spread = Math.max(12, sp * 1.8);
      return `function effect(ctx) {
  const palette = ["${c}", "#38bdf8", "#facc15", "#4ade80"];
  const particles = [];
  for (let i = 0; i < ${count}; i++) {
    const seed = ctx.index * 6.7 + i * 8.3;
    const life = (ctx.time * 0.85 + (seed % 1)) % 1;
    const angle = seed * 2.1;
    particles.push({
      dx: Math.cos(angle) * life * ${spread},
      dy: Math.sin(angle) * life * ${spread} + life * life * 12,
      size: 4.5,
      opacity: Math.sin(life * Math.PI) * 0.95,
      color: palette[(ctx.index + i) % palette.length],
      shape: "square",
    });
  }
  return {
    textShadow: \`-1.5px 0 0 #38bdf8, 1.5px 0 0 ${c}\`,
    particles,
  };
}`;
    },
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
    buildCode: (c, _inten, sp) => `function effect(ctx) {
  return { textShadow: \`0 4px ${Math.max(4, sp)}px ${c}\` };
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
    buildCode: (c, inten, sp) => {
      const steps = Math.max(3, Math.round((sp * inten) / 140));
      const layers = Array.from({ length: steps }, (_, idx) => `${idx + 1}px ${idx + 1}px 0 ${c}`).join(", ");
      return `function effect(ctx) {
  return { textShadow: \`${layers}\` };
}`;
    },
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
    buildCode: (c, _inten, sp) => {
      const off = Math.max(2, sp * 0.6).toFixed(1);
      return `function effect(ctx) {
  return { textShadow: \`${off}px ${off}px 0 ${c}\` };
}`;
    },
  },
  {
    id: "fx_offset_outline",
    name: "Offset Outline",
    category: "shadow",
    description: "High-contrast crisp border outline.",
    defaultColor: "#a855f7",
    defaultIntensity: 90,
    defaultSpread: 4,
    defaultDuration: 0.5,
    animationId: "none",
    previewStyle: () => ({ color: "#ffffff", WebkitTextStroke: "1px #a855f7" }),
    buildCode: (c, _inten, sp) => `function effect(ctx) {
  return { strokeColor: "${c}", strokeWidth: ${Math.max(1, sp * 0.25).toFixed(1)} };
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
    buildCode: (c) => `function effect(ctx) {
  const palette = ["${c}", "#ec4899", "#f59e0b"];
  const idx = ctx.index % palette.length;
  return { color: palette[idx], textShadow: "0 2px 8px rgba(0,0,0,0.45)" };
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
    buildCode: (c) => `function effect(ctx) {
  return { color: "${c}", textShadow: "2px 2px 0 #1e1b4b" };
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
    buildCode: (c) => `function effect(ctx) {
  return { color: "${c}", opacity: 0.95, textShadow: "1px 2px 0 rgba(120,53,15,0.85)" };
}`,
  },
];
