/**
 * Deterministic Per-Character Text Effect Compiler & AI Generator
 *
 * Uses Sucrase in-browser transpilation so AI-generated (and user-edited)
 * TypeScript/JS effect functions execute deterministically per character at any
 * timeline timestamp, supporting smooth scrubbing and frame-accurate playback.
 */

import { transform } from "sucrase";
import { getStoredUserSettings } from "./ai-service";

export interface CharEffectContext {
  char: string;
  index: number;
  total: number;
  time: number;
  duration: number;
  progress: number;
  inDur: number;
  outDur: number;
  clamp: (v: number, min?: number, max?: number) => number;
  lerp: (a: number, b: number, t: number) => number;
  easeOut: (t: number) => number;
  easeIn: (t: number) => number;
  spring: (t: number, overshoot?: number) => number;
}

export interface CharParticle {
  dx: number;
  dy: number;
  size: number;
  opacity: number;
  color?: string;
  shape?: "circle" | "spark" | "square";
}

export interface CharEffectFrame {
  x?: number;
  y?: number;
  scale?: number;
  rotate?: number;
  opacity?: number;
  blur?: number;
  color?: string;
  textShadow?: string;
  strokeColor?: string;
  strokeWidth?: number;
  particles?: CharParticle[];
}

export type CompiledCharEffect = (ctx: CharEffectContext) => CharEffectFrame;

export interface CompileResult {
  fn: CompiledCharEffect | null;
  error: string | null;
}

const clamp = (v: number, min = 0, max = 1): number =>
  Math.min(max, Math.max(min, Number.isFinite(v) ? v : min));

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

const easeOut = (t: number): number => {
  const p = clamp(t);
  return 1 - Math.pow(1 - p, 3);
};

const easeIn = (t: number): number => {
  const p = clamp(t);
  return p * p * p;
};

const spring = (t: number, overshoot = 1.7): number => {
  const p = clamp(t) - 1;
  return 1 + (overshoot + 1) * p * p * p + overshoot * p * p;
};

const compileCache = new Map<string, CompileResult>();

/**
 * Normalizes and compiles user/AI-authored effect code with Sucrase into a
 * sandboxed per-character evaluator function.
 */
export function compileTextEffectCode(code: string): CompileResult {
  const trimmed = code.trim();
  if (!trimmed) {
    return { fn: null, error: "Effect code is empty." };
  }

  const cached = compileCache.get(trimmed);
  if (cached) return cached;

  try {
    // Strip optional `export default` / `export ` prefixes so the user can write
    // natural module-style `export default function effect(ctx) { ... }`.
    const normalizedSource = trimmed
      .replace(/\bexport\s+default\s+function\b/g, "function")
      .replace(/\bexport\s+default\s+/g, "const effect = ")
      .replace(/\bexport\s+(?=(?:const|let|var|function)\b)/g, "");

    const transpiled = transform(normalizedSource, {
      transforms: ["typescript"],
    }).code;

    const factory = new Function(
      `${transpiled}
      if (typeof effect === "function") return effect;
      throw new Error("Define a function named 'effect(ctx)'");`
    );

    const fn = factory() as CompiledCharEffect;
    if (typeof fn !== "function") {
      const res = { fn: null, error: "Effect must export or define function effect(ctx)." };
      compileCache.set(trimmed, res);
      return res;
    }

    const res: CompileResult = { fn, error: null };
    if (compileCache.size > 64) compileCache.clear();
    compileCache.set(trimmed, res);
    return res;
  } catch (err) {
    const res: CompileResult = {
      fn: null,
      error: err instanceof Error ? err.message : String(err),
    };
    return res;
  }
}

/**
 * Evaluates a compiled custom text effect for every character at a given time.
 */
export function evaluateCustomTextEffect(
  code: string,
  text: string,
  localTimeSec: number,
  clipDurationSec: number,
  inDur = 0.65,
  outDur = 0.55
): { frames: CharEffectFrame[]; error: string | null } {
  const { fn, error } = compileTextEffectCode(code);
  const chars = Array.from(text);

  if (!fn || error) {
    return {
      frames: chars.map(() => ({ opacity: 1 })),
      error: error ?? "Invalid effect",
    };
  }

  const duration = Math.max(0.1, clipDurationSec);
  const time = Math.max(0, Math.min(localTimeSec, duration));
  const progress = clamp(time / duration);
  const total = Math.max(1, chars.length);

  try {
    const frames = chars.map((char, index) => {
      const raw = fn({
        char,
        index,
        total,
        time,
        duration,
        progress,
        inDur,
        outDur,
        clamp,
        lerp,
        easeOut,
        easeIn,
        spring,
      });
      if (!raw || typeof raw !== "object") return { opacity: 1 };
      const particles = Array.isArray(raw.particles)
        ? raw.particles
            .slice(0, 16)
            .filter((pt): pt is CharParticle => Boolean(pt && typeof pt === "object"))
            .map((pt): CharParticle => ({
              dx: Number.isFinite(pt.dx) ? Math.max(-240, Math.min(240, pt.dx)) : 0,
              dy: Number.isFinite(pt.dy) ? Math.max(-240, Math.min(240, pt.dy)) : 0,
              size: Number.isFinite(pt.size) ? Math.max(1, Math.min(16, pt.size)) : 3,
              opacity: Number.isFinite(pt.opacity) ? clamp(pt.opacity, 0, 1) : 1,
              color: typeof pt.color === "string" ? pt.color : undefined,
              shape: pt.shape === "spark" || pt.shape === "square" ? pt.shape : "circle",
            }))
        : undefined;
      return {
        x: Number.isFinite(raw.x) ? Math.max(-600, Math.min(600, raw.x!)) : 0,
        y: Number.isFinite(raw.y) ? Math.max(-600, Math.min(600, raw.y!)) : 0,
        scale: Number.isFinite(raw.scale) ? Math.max(0.05, Math.min(6, raw.scale!)) : 1,
        rotate: Number.isFinite(raw.rotate) ? Math.max(-720, Math.min(720, raw.rotate!)) : 0,
        opacity: Number.isFinite(raw.opacity) ? clamp(raw.opacity!, 0, 1) : 1,
        blur: Number.isFinite(raw.blur) ? Math.max(0, Math.min(40, raw.blur!)) : 0,
        color: typeof raw.color === "string" ? raw.color : undefined,
        textShadow: typeof raw.textShadow === "string" ? raw.textShadow : undefined,
        strokeColor: typeof raw.strokeColor === "string" ? raw.strokeColor : undefined,
        strokeWidth: Number.isFinite(raw.strokeWidth) ? Math.max(0, Math.min(16, raw.strokeWidth!)) : undefined,
        particles,
      };
    });
    return { frames, error: null };
  } catch (err) {
    return {
      frames: chars.map(() => ({ opacity: 1 })),
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export const AI_EFFECT_PROMPT_CHIPS = [
  "Alphabets go in, go out",
  "Bouncy letter pop-in & drop-out",
  "Ocean wave letters",
  "3D spin & blur reveal",
  "Neon rainbow pulse",
] as const;

export function buildFallbackEffectFromPrompt(prompt: string): {
  name: string;
  code: string;
} {
  const p = prompt.toLowerCase();

  if (p.includes("wave") || p.includes("float")) {
    return {
      name: "Wave Letters",
      code: `function effect(ctx: CharEffectContext): CharEffectFrame {
  const { index, total, time, duration, inDur, outDur, clamp, easeOut, easeIn } = ctx;
  const stagger = (index / Math.max(1, total)) * 0.35;
  const pIn = easeOut(clamp((time - stagger) / Math.max(0.15, inDur)));
  const outStart = duration - outDur - (1 - index / Math.max(1, total)) * 0.25;
  const pOut = time > outStart ? easeIn(clamp((time - outStart) / Math.max(0.15, outDur))) : 0;
  const waveY = Math.sin(time * 5 + index * 0.6) * 8;
  return {
    y: (1 - pIn) * 28 + pOut * -28 + waveY * pIn * (1 - pOut),
    opacity: pIn * (1 - pOut),
    scale: 0.85 + 0.15 * pIn,
  };
}`,
    };
  }

  if (p.includes("bounce") || p.includes("pop")) {
    return {
      name: "Bouncy Pop In/Out",
      code: `function effect(ctx: CharEffectContext): CharEffectFrame {
  const { index, total, time, duration, inDur, outDur, clamp, spring, easeIn } = ctx;
  const delay = (index / Math.max(1, total)) * 0.32;
  const pIn = clamp((time - delay) / Math.max(0.15, inDur));
  const sIn = pIn > 0 ? spring(pIn, 2.2) : 0;
  const outStart = duration - outDur - (index / Math.max(1, total)) * 0.2;
  const pOut = time > outStart ? easeIn(clamp((time - outStart) / Math.max(0.15, outDur))) : 0;
  return {
    y: (1 - sIn) * 32 + pOut * 36,
    scale: Math.max(0.1, sIn * (1 - pOut * 0.6)),
    opacity: clamp(pIn * 2) * (1 - pOut),
  };
}`,
    };
  }

  if (p.includes("spin") || p.includes("rotate") || p.includes("blur") || p.includes("3d")) {
    return {
      name: "Spin & Blur Reveal",
      code: `function effect(ctx: CharEffectContext): CharEffectFrame {
  const { index, total, time, duration, inDur, outDur, clamp, easeOut, easeIn } = ctx;
  const delay = (index / Math.max(1, total)) * 0.35;
  const pIn = easeOut(clamp((time - delay) / Math.max(0.15, inDur)));
  const outStart = duration - outDur - (index / Math.max(1, total)) * 0.25;
  const pOut = time > outStart ? easeIn(clamp((time - outStart) / Math.max(0.15, outDur))) : 0;
  return {
    rotate: (1 - pIn) * -45 + pOut * 45,
    scale: (0.6 + 0.4 * pIn) * (1 - pOut * 0.4),
    blur: (1 - pIn) * 8 + pOut * 8,
    opacity: pIn * (1 - pOut),
  };
}`,
    };
  }

  if (p.includes("rainbow") || p.includes("neon") || p.includes("color")) {
    return {
      name: "Neon Rainbow Pulse",
      code: `function effect(ctx: CharEffectContext): CharEffectFrame {
  const { index, total, time, duration, inDur, outDur, clamp, easeOut, easeIn } = ctx;
  const delay = (index / Math.max(1, total)) * 0.3;
  const pIn = easeOut(clamp((time - delay) / Math.max(0.15, inDur)));
  const outStart = duration - outDur;
  const pOut = time > outStart ? easeIn(clamp((time - outStart) / Math.max(0.15, outDur))) : 0;
  const hue = Math.round((index * 36 + time * 140) % 360);
  return {
    y: (1 - pIn) * 20 + Math.sin(time * 4 + index * 0.5) * 4,
    opacity: pIn * (1 - pOut),
    color: \`hsl(\${hue}, 92%, 68%)\`,
  };
}`,
    };
  }

  // Default: "Alphabets go in, go out" — staggered per-letter slide in from below,
  // hold cleanly, then stagger out upward letter by letter.
  return {
    name: prompt.trim().slice(0, 26) || "Alphabets In & Out",
    code: `function effect(ctx: CharEffectContext): CharEffectFrame {
  const { index, total, time, duration, inDur, outDur, clamp, easeOut, easeIn } = ctx;
  const stagger = (index / Math.max(1, total)) * 0.38;
  const pIn = easeOut(clamp((time - stagger) / Math.max(0.15, inDur)));
  const outDelay = (index / Math.max(1, total)) * 0.32;
  const outStart = Math.max(inDur, duration - outDur - 0.32 + outDelay);
  const pOut = time > outStart ? easeIn(clamp((time - outStart) / Math.max(0.15, outDur))) : 0;

  return {
    y: (1 - pIn) * 34 - pOut * 34,
    scale: (0.82 + 0.18 * pIn) * (1 - pOut * 0.18),
    opacity: pIn * (1 - pOut),
    blur: (1 - pIn) * 4 + pOut * 4,
  };
}`,
  };
}

/**
 * Generates a custom per-character TypeScript effect from a natural-language
 * prompt using the user's configured AI provider, or falls back to a local
 * deterministic effect generator if no API key / endpoint is available.
 */
export async function generateTextEffectFromPrompt(prompt: string): Promise<{
  name: string;
  code: string;
  source: "ai" | "local";
}> {
  const cleanPrompt = prompt.trim();
  if (!cleanPrompt) {
    return { ...buildFallbackEffectFromPrompt("Alphabets go in, go out"), source: "local" };
  }

  const settings = getStoredUserSettings();
  const apiKey = settings.apiKey?.trim();
  const provider = settings.aiProvider || settings.modelProvider || "openai";

  if (!apiKey && provider !== "ollama") {
    return { ...buildFallbackEffectFromPrompt(cleanPrompt), source: "local" };
  }

  const systemPrompt = `You generate deterministic per-character TypeScript text animation functions for a video editor.
Return ONLY valid JSON: {"name": "Short 2-4 word name", "code": "function effect(ctx: CharEffectContext): CharEffectFrame { ... }"}.
Available on ctx: { char, index, total, time, duration, progress, inDur, outDur, clamp, lerp, easeOut, easeIn, spring }.
Return object fields (all optional): { x, y, scale, rotate, opacity, blur, color }.
Rules:
- Pure deterministic math of ctx.time / ctx.duration / ctx.index only (no DOM, no window, no setTimeout).
- Must work cleanly when scrubbed backward or forward.`;

  try {
    let rawText = "";

    if (provider === "anthropic") {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey || "",
          "anthropic-version": "2023-06-01",
          "anthropic-dangerous-direct-browser-access": "true",
        },
        body: JSON.stringify({
          model: settings.modelName || "claude-3-5-sonnet-latest",
          max_tokens: 700,
          system: systemPrompt,
          messages: [{ role: "user", content: cleanPrompt }],
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      rawText = data?.content?.[0]?.text || "";
    } else if (provider === "gemini") {
      const model = settings.modelName || "gemini-2.0-flash";
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: `${systemPrompt}\n\nRequest: ${cleanPrompt}` }] }],
          }),
        }
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
    } else {
      const base =
        provider === "ollama"
          ? `${(settings.ollamaEndpoint || "http://localhost:11434").replace(/\/$/, "")}/v1`
          : (settings.customEndpoint || "https://api.openai.com/v1").replace(/\/$/, "");
      const res = await fetch(`${base}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
        },
        body: JSON.stringify({
          model: settings.modelName || "gpt-4o-mini",
          temperature: 0.3,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: cleanPrompt },
          ],
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      rawText = data?.choices?.[0]?.message?.content || "";
    }

    const cleaned = rawText
      .trim()
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/, "");
    const first = cleaned.indexOf("{");
    const last = cleaned.lastIndexOf("}");
    const parsed = JSON.parse(
      first !== -1 && last > first ? cleaned.slice(first, last + 1) : cleaned
    );

    if (typeof parsed?.code === "string") {
      const compiled = compileTextEffectCode(parsed.code);
      if (compiled.fn) {
        return {
          name:
            typeof parsed.name === "string" && parsed.name.trim()
              ? parsed.name.trim()
              : cleanPrompt.slice(0, 26),
          code: parsed.code,
          source: "ai",
        };
      }
    }
  } catch {
    // Fall back gracefully to deterministic local generator
  }

  return { ...buildFallbackEffectFromPrompt(cleanPrompt), source: "local" };
}

export interface StoredTextEffectEntry {
  id: string;
  name: string;
  category?: string;
  prompt?: string;
  code: string;
}

export const CUSTOM_TEXT_EFFECTS_KEY = "ai_editor_custom_text_effects";

export function listCustomTextEffects(): StoredTextEffectEntry[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(CUSTOM_TEXT_EFFECTS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function registerCustomTextEffect(entry: Omit<StoredTextEffectEntry, "id"> & { id?: string }): StoredTextEffectEntry {
  const compiled = compileTextEffectCode(entry.code);
  if (!compiled.fn) {
    throw new Error(compiled.error || "Invalid text effect code");
  }
  const saved: StoredTextEffectEntry = {
    id: entry.id || `ce_${Date.now()}`,
    name: entry.name,
    category: entry.category || "custom",
    prompt: entry.prompt,
    code: entry.code,
  };
  const next = [saved, ...listCustomTextEffects().filter((e) => e.id !== saved.id && e.code !== saved.code)].slice(0, 50);
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(CUSTOM_TEXT_EFFECTS_KEY, JSON.stringify(next));
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("custom-text-effects-updated"));
      }
    } catch {
      // ignore storage errors
    }
  }
  return saved;
}

export function deleteCustomTextEffect(id: string): StoredTextEffectEntry[] {
  const next = listCustomTextEffects().filter((e) => e.id !== id);
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(CUSTOM_TEXT_EFFECTS_KEY, JSON.stringify(next));
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("custom-text-effects-updated"));
      }
    } catch {
      // ignore storage errors
    }
  }
  return next;
}

export function exportTextEffectsJson(): string {
  return JSON.stringify(listCustomTextEffects(), null, 2);
}

export function importTextEffectsJson(rawJson: string): StoredTextEffectEntry[] {
  const parsed = JSON.parse(rawJson);
  const items = Array.isArray(parsed) ? parsed : [parsed];
  const imported: StoredTextEffectEntry[] = [];
  for (const item of items) {
    if (item && typeof item.name === "string" && typeof item.code === "string") {
      imported.push(
        registerCustomTextEffect({
          id: typeof item.id === "string" ? item.id : undefined,
          name: item.name,
          category: typeof item.category === "string" ? item.category : "imported",
          prompt: typeof item.prompt === "string" ? item.prompt : undefined,
          code: item.code,
        })
      );
    }
  }
  return imported;
}
