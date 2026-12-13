/**
 * Dynamic Text Motion Registry
 *
 * Non-hardcoded registry of Text Motions (In / Loop / Out) organized into
 * studio categories. Every motion carries internal Sucrase-compilable code so
 * users, the AI agent, and the AI Playground can inspect, edit, import, export,
 * and create custom motions dynamically.
 */

import { compileTextEffectCode } from "./text-effect-runner";
import type { TextAnimationId } from "./text-animations";

export type TextMotionPhase = "in" | "loop" | "out";

export type TextMotionCategory =
  | "entrance"
  | "exit"
  | "loop"
  | "text-reveal"
  | "transform"
  | "bounce-spring"
  | "rotation"
  | "cinematic"
  | "custom";

export const TEXT_MOTION_CATEGORIES: ReadonlyArray<{
  id: "all" | TextMotionCategory;
  label: string;
}> = [
  { id: "all", label: "All" },
  { id: "entrance", label: "Entrance" },
  { id: "exit", label: "Exit" },
  { id: "loop", label: "Loop" },
  { id: "text-reveal", label: "Text Reveal" },
  { id: "transform", label: "Transform" },
  { id: "bounce-spring", label: "Bounce & Spring" },
  { id: "rotation", label: "Rotation" },
  { id: "cinematic", label: "Cinematic" },
  { id: "custom", label: "Custom" },
];

export interface TextMotionPresetEntry {
  id: string;
  name: string;
  phase: TextMotionPhase;
  category: TextMotionCategory;
  animationId: TextAnimationId;
  defaultDuration: number;
  defaultEasing: string;
  defaultDirection?: "up" | "down" | "left" | "right";
  defaultIntensity?: number;
  previewKeyframes?: string;
  code: string;
  isCustom?: boolean;
  source?: "builtin" | "ai" | "user" | "imported";
  createdAt?: number;
}

export const CUSTOM_TEXT_MOTIONS_KEY = "ai_editor_custom_text_motions";

const buildMotionCode = (body: string) => `function effect(ctx) {\n${body}\n}`;

export const BUILTIN_TEXT_MOTIONS: readonly TextMotionPresetEntry[] = [
  // Entrance (In)
  {
    id: "mot_none",
    name: "None",
    phase: "in",
    category: "entrance",
    animationId: "none",
    defaultDuration: 0,
    defaultEasing: "ease-out",
    code: buildMotionCode(`  return { opacity: 1 };`),
    source: "builtin",
  },
  {
    id: "mot_fade_in",
    name: "Fade In",
    phase: "in",
    category: "entrance",
    animationId: "fade",
    defaultDuration: 0.45,
    defaultEasing: "ease-out",
    previewKeyframes: "lpeFade 1.4s ease-in-out infinite",
    code: buildMotionCode(`  const p = ctx.easeOut(ctx.clamp(ctx.progress * 2.2));
  return { opacity: p };`),
    source: "builtin",
  },
  {
    id: "mot_slide_left",
    name: "Slide In Left",
    phase: "in",
    category: "entrance",
    animationId: "slide-left",
    defaultDuration: 0.45,
    defaultEasing: "ease-out",
    defaultDirection: "left",
    previewKeyframes: "lpeSlide 1.3s ease-out infinite",
    code: buildMotionCode(`  const p = ctx.easeOut(ctx.clamp(ctx.progress * 2.2));
  return { x: (1 - p) * -48, opacity: p };`),
    source: "builtin",
  },
  {
    id: "mot_slide_right",
    name: "Slide In Right",
    phase: "in",
    category: "entrance",
    animationId: "slide-right",
    defaultDuration: 0.45,
    defaultEasing: "ease-out",
    defaultDirection: "right",
    previewKeyframes: "lpeSlide 1.3s ease-out infinite",
    code: buildMotionCode(`  const p = ctx.easeOut(ctx.clamp(ctx.progress * 2.2));
  return { x: (1 - p) * 48, opacity: p };`),
    source: "builtin",
  },
  {
    id: "mot_rise_up",
    name: "Rise Up",
    phase: "in",
    category: "entrance",
    animationId: "rise-up",
    defaultDuration: 0.45,
    defaultEasing: "ease-out",
    defaultDirection: "up",
    previewKeyframes: "lpeRise 1.2s ease-out infinite",
    code: buildMotionCode(`  const p = ctx.easeOut(ctx.clamp(ctx.progress * 2.3));
  return { y: (1 - p) * 28, opacity: p };`),
    source: "builtin",
  },
  {
    id: "mot_drop_in",
    name: "Drop In",
    phase: "in",
    category: "entrance",
    animationId: "drop-in",
    defaultDuration: 0.45,
    defaultEasing: "ease-out",
    defaultDirection: "down",
    previewKeyframes: "lpeRise 1.2s ease-out infinite",
    code: buildMotionCode(`  const p = ctx.easeOut(ctx.clamp(ctx.progress * 2.3));
  return { y: (1 - p) * -28, opacity: p };`),
    source: "builtin",
  },
  {
    id: "mot_zoom_in",
    name: "Zoom In",
    phase: "in",
    category: "transform",
    animationId: "zoom-in",
    defaultDuration: 0.45,
    defaultEasing: "ease-out",
    previewKeyframes: "lpeZoom 1.2s ease-out infinite",
    code: buildMotionCode(`  const p = ctx.easeOut(ctx.clamp(ctx.progress * 2.2));
  return { scale: 0.6 + 0.4 * p, opacity: p };`),
    source: "builtin",
  },
  {
    id: "mot_pop_in",
    name: "Pop In",
    phase: "in",
    category: "bounce-spring",
    animationId: "pop-in",
    defaultDuration: 0.45,
    defaultEasing: "ease-out",
    previewKeyframes: "lpeZoom 1.2s ease-out infinite",
    code: buildMotionCode(`  const p = ctx.spring(ctx.clamp(ctx.progress * 2.4));
  return { scale: 0.5 + 0.5 * p, opacity: ctx.clamp(p * 1.4) };`),
    source: "builtin",
  },
  {
    id: "mot_bounce_in",
    name: "Bounce In",
    phase: "in",
    category: "bounce-spring",
    animationId: "bounce",
    defaultDuration: 0.55,
    defaultEasing: "ease-out",
    previewKeyframes: "lpeBounce 1.1s ease-out infinite",
    code: buildMotionCode(`  const delay = (ctx.index / Math.max(1, ctx.total)) * 0.25;
  const p = ctx.spring(ctx.clamp((ctx.progress - delay) * 2.5));
  return { y: (1 - p) * -26, scale: 0.8 + 0.2 * p, opacity: ctx.clamp(p * 1.5) };`),
    source: "builtin",
  },
  {
    id: "mot_elastic_in",
    name: "Elastic In",
    phase: "in",
    category: "bounce-spring",
    animationId: "pop-in",
    defaultDuration: 0.65,
    defaultEasing: "ease-out",
    previewKeyframes: "lpeBounce 1.1s ease-out infinite",
    code: buildMotionCode(`  const t = ctx.clamp(ctx.progress * 2.0);
  const elastic = t === 1 ? 1 : 1 - Math.pow(2, -8 * t) * Math.cos(t * 14);
  return { scale: 0.65 + 0.35 * elastic, opacity: ctx.clamp(t * 2) };`),
    source: "builtin",
  },
  {
    id: "mot_rotate_in",
    name: "Rotate In",
    phase: "in",
    category: "rotation",
    animationId: "rotate-in",
    defaultDuration: 0.5,
    defaultEasing: "ease-out",
    previewKeyframes: "lpeRotate 1.3s ease-out infinite",
    code: buildMotionCode(`  const p = ctx.easeOut(ctx.clamp(ctx.progress * 2.2));
  return { rotate: (1 - p) * -18, scale: 0.82 + 0.18 * p, opacity: p };`),
    source: "builtin",
  },
  {
    id: "mot_flip_in",
    name: "Flip In",
    phase: "in",
    category: "rotation",
    animationId: "rotate-in",
    defaultDuration: 0.55,
    defaultEasing: "ease-out",
    previewKeyframes: "lpeRotate 1.3s ease-out infinite",
    code: buildMotionCode(`  const delay = (ctx.index / Math.max(1, ctx.total)) * 0.2;
  const p = ctx.easeOut(ctx.clamp((ctx.progress - delay) * 2.4));
  return { rotate: (1 - p) * 25, y: (1 - p) * 14, opacity: p };`),
    source: "builtin",
  },
  {
    id: "mot_blur_in",
    name: "Blur In",
    phase: "in",
    category: "cinematic",
    animationId: "blur-in",
    defaultDuration: 0.5,
    defaultEasing: "ease-out",
    previewKeyframes: "lpeBlur 1.3s ease-out infinite",
    code: buildMotionCode(`  const p = ctx.easeOut(ctx.clamp(ctx.progress * 2.2));
  return { blur: (1 - p) * 10, scale: 1.06 - 0.06 * p, opacity: p };`),
    source: "builtin",
  },
  {
    id: "mot_focus_in",
    name: "Focus Pop",
    phase: "in",
    category: "cinematic",
    animationId: "focus-pop",
    defaultDuration: 0.5,
    defaultEasing: "ease-out",
    previewKeyframes: "lpeBlur 1.3s ease-out infinite",
    code: buildMotionCode(`  const p = ctx.easeOut(ctx.clamp(ctx.progress * 2.4));
  return { blur: (1 - p) * 8, scale: 1.15 - 0.15 * p, opacity: p };`),
    source: "builtin",
  },
  {
    id: "mot_typewriter",
    name: "Typewriter",
    phase: "in",
    category: "text-reveal",
    animationId: "typewriter",
    defaultDuration: 0.9,
    defaultEasing: "linear",
    previewKeyframes: "lpeFade 1s steps(2) infinite",
    code: buildMotionCode(`  const threshold = ctx.index / Math.max(1, ctx.total);
  const visible = ctx.progress >= threshold * 0.75 ? 1 : 0;
  return { opacity: visible };`),
    source: "builtin",
  },
  {
    id: "mot_wipe_reveal",
    name: "Wipe Reveal",
    phase: "in",
    category: "text-reveal",
    animationId: "wipe",
    defaultDuration: 0.55,
    defaultEasing: "ease-out",
    previewKeyframes: "lpeSlide 1.3s ease-out infinite",
    code: buildMotionCode(`  const threshold = (ctx.index / Math.max(1, ctx.total)) * 0.5;
  const p = ctx.easeOut(ctx.clamp((ctx.progress - threshold) * 3));
  return { x: (1 - p) * -12, opacity: p };`),
    source: "builtin",
  },
  {
    id: "mot_letter_reveal",
    name: "Letter by Letter",
    phase: "in",
    category: "text-reveal",
    animationId: "typewriter",
    defaultDuration: 0.85,
    defaultEasing: "ease-out",
    previewKeyframes: "lpeFade 1.2s ease-in-out infinite",
    code: buildMotionCode(`  const delay = (ctx.index / Math.max(1, ctx.total)) * 0.55;
  const p = ctx.easeOut(ctx.clamp((ctx.progress - delay) * 3.2));
  return { y: (1 - p) * 10, opacity: p };`),
    source: "builtin",
  },
  {
    id: "mot_glitch_in",
    name: "Glitch Reveal",
    phase: "in",
    category: "cinematic",
    animationId: "glitch",
    defaultDuration: 0.55,
    defaultEasing: "linear",
    previewKeyframes: "lpeGlitch 0.4s steps(2) infinite",
    code: buildMotionCode(`  const active = ctx.progress < 0.35 ? 1 : 0;
  return { x: Math.sin(ctx.time * 48 + ctx.index * 2) * active * 6, opacity: 1 };`),
    source: "builtin",
  },
  {
    id: "mot_settle_up",
    name: "Settle Up",
    phase: "in",
    category: "transform",
    animationId: "settle-up",
    defaultDuration: 0.5,
    defaultEasing: "ease-out",
    previewKeyframes: "lpeRise 1.2s ease-out infinite",
    code: buildMotionCode(`  const p = ctx.easeOut(ctx.clamp(ctx.progress * 2.2));
  return { y: (1 - p) * 16, scale: 0.96 + 0.04 * p, opacity: p };`),
    source: "builtin",
  },

  {
    id: "mot_slam",
    name: "Slam",
    phase: "in",
    category: "transform",
    animationId: "slam",
    defaultDuration: 0.3,
    defaultEasing: "ease-out",
    previewKeyframes: "lpeZoom 0.9s ease-out infinite",
    code: buildMotionCode(`  const p = ctx.easeOut(ctx.clamp(ctx.progress * 3));
  return { scale: 2.4 - 1.4 * p, opacity: ctx.clamp(p * 2.2), blur: (1 - p) * 8 };`),
    source: "builtin",
  },
  {
    id: "mot_swing_in",
    name: "Swing In",
    phase: "in",
    category: "rotation",
    animationId: "swing-in",
    defaultDuration: 0.6,
    defaultEasing: "ease-out",
    previewKeyframes: "lpeRotate 1.2s ease-out infinite",
    code: buildMotionCode(`  const p = ctx.spring(ctx.clamp(ctx.progress * 2));
  return { rotate: (1 - p) * -35, y: (1 - p) * -20, opacity: ctx.clamp(p * 1.6) };`),
    source: "builtin",
  },
  {
    id: "mot_elastic_pop",
    name: "Elastic Pop",
    phase: "in",
    category: "bounce-spring",
    animationId: "elastic-pop",
    defaultDuration: 0.7,
    defaultEasing: "ease-out",
    previewKeyframes: "lpeBounce 1.1s ease-out infinite",
    code: buildMotionCode(`  const t = ctx.clamp(ctx.progress * 1.8);
  const e = t === 1 ? 1 : 1 - Math.pow(2, -8 * t) * Math.cos(t * 14);
  return { scale: 0.5 + 0.5 * e, opacity: ctx.clamp(t * 2) };`),
    source: "builtin",
  },
  {
    id: "mot_whip_left",
    name: "Whip Left",
    phase: "in",
    category: "transform",
    animationId: "whip-left",
    defaultDuration: 0.35,
    defaultEasing: "ease-out",
    previewKeyframes: "lpeSlide 0.9s ease-out infinite",
    code: buildMotionCode(`  const p = ctx.easeOut(ctx.clamp(ctx.progress * 2.4));
  return { x: (1 - p) * -240, opacity: ctx.clamp(p * 2), blur: (1 - p) * 12 };`),
    source: "builtin",
  },
  {
    id: "mot_whip_right",
    name: "Whip Right",
    phase: "in",
    category: "transform",
    animationId: "whip-right",
    defaultDuration: 0.35,
    defaultEasing: "ease-out",
    previewKeyframes: "lpeSlide 0.9s ease-out infinite",
    code: buildMotionCode(`  const p = ctx.easeOut(ctx.clamp(ctx.progress * 2.4));
  return { x: (1 - p) * 240, opacity: ctx.clamp(p * 2), blur: (1 - p) * 12 };`),
    source: "builtin",
  },
  {
    id: "mot_cinematic_rise",
    name: "Cinematic Rise",
    phase: "in",
    category: "cinematic",
    animationId: "cinematic-rise",
    defaultDuration: 0.7,
    defaultEasing: "ease-out",
    previewKeyframes: "lpeBlur 1.4s ease-out infinite",
    code: buildMotionCode(`  const p = ctx.easeOut(ctx.clamp(ctx.progress * 1.6));
  return { y: (1 - p) * 28, scale: 1.08 - 0.08 * p, opacity: p, blur: (1 - p) * 16 };`),
    source: "builtin",
  },

  // Loop / Continuous
  {
    id: "mot_loop_none",
    name: "None",
    phase: "loop",
    category: "loop",
    animationId: "none",
    defaultDuration: 0,
    defaultEasing: "linear",
    code: buildMotionCode(`  return { opacity: 1 };`),
    source: "builtin",
  },
  {
    id: "mot_pulse",
    name: "Pulse",
    phase: "loop",
    category: "loop",
    animationId: "pulse",
    defaultDuration: 1.2,
    defaultEasing: "ease-in-out",
    previewKeyframes: "lpePulse 1.4s ease-in-out infinite",
    code: buildMotionCode(`  return { scale: 1 + 0.07 * Math.sin(ctx.time * 4.5) };`),
    source: "builtin",
  },
  {
    id: "mot_breathe",
    name: "Breathe",
    phase: "loop",
    category: "loop",
    animationId: "breathe",
    defaultDuration: 1.8,
    defaultEasing: "ease-in-out",
    previewKeyframes: "lpePulse 1.8s ease-in-out infinite",
    code: buildMotionCode(`  return { scale: 1 + 0.045 * Math.sin(ctx.time * 2.4) };`),
    source: "builtin",
  },
  {
    id: "mot_floating",
    name: "Floating",
    phase: "loop",
    category: "loop",
    animationId: "breathe",
    defaultDuration: 2.0,
    defaultEasing: "ease-in-out",
    previewKeyframes: "lpeRise 1.6s ease-in-out infinite",
    code: buildMotionCode(`  return { y: Math.sin(ctx.time * 2.6) * 6 };`),
    source: "builtin",
  },
  {
    id: "mot_wave_loop",
    name: "Wave",
    phase: "loop",
    category: "loop",
    animationId: "breathe",
    defaultDuration: 1.5,
    defaultEasing: "ease-in-out",
    previewKeyframes: "lpeBounce 1.3s ease-in-out infinite",
    code: buildMotionCode(`  return { y: Math.sin(ctx.time * 4.2 + ctx.index * 0.55) * 6 };`),
    source: "builtin",
  },
  {
    id: "mot_wiggle_loop",
    name: "Wiggle",
    phase: "loop",
    category: "rotation",
    animationId: "pulse",
    defaultDuration: 1.2,
    defaultEasing: "ease-in-out",
    previewKeyframes: "lpeRotate 1.2s ease-in-out infinite",
    code: buildMotionCode(`  return { rotate: Math.sin(ctx.time * 6 + ctx.index * 0.3) * 4 };`),
    source: "builtin",
  },
  {
    id: "mot_flicker_loop",
    name: "Neon Flicker",
    phase: "loop",
    category: "cinematic",
    animationId: "pulse",
    defaultDuration: 1.0,
    defaultEasing: "linear",
    previewKeyframes: "lpeGlitch 0.5s steps(2) infinite",
    code: buildMotionCode(`  const flick = Math.sin(ctx.time * 27) > 0.85 ? 0.45 : 1;
  return { opacity: flick };`),
    source: "builtin",
  },

  // Exit (Out)
  {
    id: "mot_out_none",
    name: "None",
    phase: "out",
    category: "exit",
    animationId: "none",
    defaultDuration: 0,
    defaultEasing: "ease-in",
    code: buildMotionCode(`  return { opacity: 1 };`),
    source: "builtin",
  },
  {
    id: "mot_fade_out",
    name: "Fade Out",
    phase: "out",
    category: "exit",
    animationId: "fade",
    defaultDuration: 0.4,
    defaultEasing: "ease-in",
    previewKeyframes: "lpeFade 1.4s ease-in-out infinite",
    code: buildMotionCode(`  const p = ctx.easeInOut(ctx.clamp((ctx.progress - 0.65) / 0.35));
  return { opacity: 1 - p };`),
    source: "builtin",
  },
  {
    id: "mot_slide_out_left",
    name: "Slide Out Left",
    phase: "out",
    category: "exit",
    animationId: "slide-left",
    defaultDuration: 0.4,
    defaultEasing: "ease-in",
    previewKeyframes: "lpeSlide 1.3s ease-in infinite",
    code: buildMotionCode(`  const p = ctx.easeInOut(ctx.clamp((ctx.progress - 0.65) / 0.35));
  return { x: -48 * p, opacity: 1 - p };`),
    source: "builtin",
  },
  {
    id: "mot_slide_out_right",
    name: "Slide Out Right",
    phase: "out",
    category: "exit",
    animationId: "slide-right",
    defaultDuration: 0.4,
    defaultEasing: "ease-in",
    previewKeyframes: "lpeSlide 1.3s ease-in infinite",
    code: buildMotionCode(`  const p = ctx.easeInOut(ctx.clamp((ctx.progress - 0.65) / 0.35));
  return { x: 48 * p, opacity: 1 - p };`),
    source: "builtin",
  },
  {
    id: "mot_zoom_out",
    name: "Zoom Out",
    phase: "out",
    category: "transform",
    animationId: "zoom-out",
    defaultDuration: 0.4,
    defaultEasing: "ease-in",
    previewKeyframes: "lpeZoom 1.2s ease-in infinite",
    code: buildMotionCode(`  const p = ctx.easeInOut(ctx.clamp((ctx.progress - 0.65) / 0.35));
  return { scale: 1 - 0.4 * p, opacity: 1 - p };`),
    source: "builtin",
  },
  {
    id: "mot_blur_out",
    name: "Blur Out",
    phase: "out",
    category: "cinematic",
    animationId: "blur-in",
    defaultDuration: 0.45,
    defaultEasing: "ease-in",
    previewKeyframes: "lpeBlur 1.3s ease-in infinite",
    code: buildMotionCode(`  const p = ctx.easeInOut(ctx.clamp((ctx.progress - 0.65) / 0.35));
  return { blur: p * 10, opacity: 1 - p };`),
    source: "builtin",
  },
  {
    id: "mot_drop_out",
    name: "Drop Out",
    phase: "out",
    category: "exit",
    animationId: "drop-in",
    defaultDuration: 0.4,
    defaultEasing: "ease-in",
    previewKeyframes: "lpeRise 1.2s ease-in infinite",
    code: buildMotionCode(`  const p = ctx.easeInOut(ctx.clamp((ctx.progress - 0.65) / 0.35));
  return { y: p * 28, opacity: 1 - p };`),
    source: "builtin",
  },
];

function readCustomMotionsFromStorage(): TextMotionPresetEntry[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(CUSTOM_TEXT_MOTIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeCustomMotionsToStorage(entries: TextMotionPresetEntry[]) {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(CUSTOM_TEXT_MOTIONS_KEY, JSON.stringify(entries));
  } catch {
    // ignore storage quota errors
  }
}

export function listCustomTextMotions(): TextMotionPresetEntry[] {
  return readCustomMotionsFromStorage();
}

export function listTextMotions(): TextMotionPresetEntry[] {
  const custom = readCustomMotionsFromStorage();
  const byId = new Map<string, TextMotionPresetEntry>();
  for (const item of BUILTIN_TEXT_MOTIONS) {
    byId.set(item.id, item);
  }
  for (const item of custom) {
    byId.set(item.id, item);
  }
  return Array.from(byId.values());
}

export function registerCustomTextMotion(input: {
  id?: string;
  name: string;
  phase?: TextMotionPhase;
  category?: TextMotionCategory;
  animationId?: TextAnimationId;
  defaultDuration?: number;
  defaultEasing?: string;
  defaultDirection?: "up" | "down" | "left" | "right";
  defaultIntensity?: number;
  code: string;
  source?: "ai" | "user" | "imported";
}): TextMotionPresetEntry {
  const compiled = compileTextEffectCode(input.code);
  if (compiled.error) {
    throw new Error(`Invalid motion code: ${compiled.error}`);
  }
  const id =
    input.id?.trim() ||
    `custom_motion_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const entry: TextMotionPresetEntry = {
    id,
    name: input.name.trim() || "Custom Motion",
    phase: input.phase ?? "in",
    category: input.category ?? "custom",
    animationId: input.animationId ?? "fade",
    defaultDuration: input.defaultDuration ?? 0.55,
    defaultEasing: input.defaultEasing ?? "ease-out",
    defaultDirection: input.defaultDirection ?? "up",
    defaultIntensity: input.defaultIntensity ?? 80,
    code: input.code,
    isCustom: true,
    source: input.source ?? "user",
    createdAt: Date.now(),
  };

  const existing = readCustomMotionsFromStorage().filter((m) => m.id !== entry.id);
  const next = [...existing, entry];
  writeCustomMotionsToStorage(next);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("custom-text-motions-updated", { detail: entry }));
  }
  return entry;
}

export function exportTextMotionsJson(): string {
  return JSON.stringify(listCustomTextMotions(), null, 2);
}

export function importTextMotionsJson(rawJson: string): TextMotionPresetEntry[] {
  const parsed = JSON.parse(rawJson);
  const items: unknown[] = Array.isArray(parsed) ? parsed : [parsed];
  const imported: TextMotionPresetEntry[] = [];
  for (const raw of items) {
    if (!raw || typeof raw !== "object") continue;
    const obj = raw as Record<string, unknown>;
    if (typeof obj.code !== "string" || typeof obj.name !== "string") continue;
    imported.push(
      registerCustomTextMotion({
        id: typeof obj.id === "string" ? obj.id : undefined,
        name: obj.name,
        phase:
          obj.phase === "in" || obj.phase === "loop" || obj.phase === "out"
            ? obj.phase
            : "in",
        category:
          typeof obj.category === "string"
            ? (obj.category as TextMotionCategory)
            : "custom",
        animationId:
          typeof obj.animationId === "string"
            ? (obj.animationId as TextAnimationId)
            : "fade",
        defaultDuration:
          typeof obj.defaultDuration === "number" ? obj.defaultDuration : 0.55,
        defaultEasing:
          typeof obj.defaultEasing === "string" ? obj.defaultEasing : "ease-out",
        code: obj.code,
        source: "imported",
      })
    );
  }
  return imported;
}
