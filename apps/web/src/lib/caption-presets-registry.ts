/**
 * Dynamic Caption Presets Registry
 *
 * Curated set of 12 high-utility creator caption presets across:
 * - Behind Subject (AI)
 * - Dynamic (word-level animation)
 * - Creator / Social
 * - Editorial / Broadcast
 * Plus custom/AI-generated presets in localStorage.
 */

import { CAPTION_STYLE_PRESETS, TITLE_CARD_PRESETS, type CaptionStyleId, type CaptionStylePreset } from "./captions-engine";

export type CaptionPresetCategory =
  | "behind-subject"
  | "dynamic"
  | "creator"
  | "editorial"
  | "custom";

export type CaptionEntranceMode = "fade" | "slide" | "pop" | "blur" | "typewriter";
export type CaptionHighlightMode = "none" | "current-word" | "keywords";
export type CaptionBackgroundMode = "none" | "box" | "highlighter" | "outline";
export type CaptionExitMode = "fade" | "cut" | "slide";

export const CAPTION_PRESET_CATEGORIES: ReadonlyArray<{
  id: CaptionPresetCategory;
  label: string;
  badge?: string;
}> = [
  { id: "behind-subject", label: "Behind Subject", badge: "AI" },
  { id: "dynamic", label: "Dynamic" },
  { id: "creator", label: "Creator" },
  { id: "editorial", label: "Editorial" },
  { id: "custom", label: "Custom" },
];

export interface ExtendedCaptionPreset extends Omit<CaptionStylePreset, "description"> {
  description?: string;
  category: CaptionPresetCategory;
  behindSubject?: boolean;
  previewText?: string;
  previewBg?: string;
  accentColor?: string;
  entrance?: CaptionEntranceMode;
  highlightMode?: CaptionHighlightMode;
  backgroundMode?: CaptionBackgroundMode;
  exitMode?: CaptionExitMode;
  code?: string;
  isCustom?: boolean;
  source?: "builtin" | "ai" | "user" | "imported";
}

export const CUSTOM_CAPTION_PRESETS_KEY = "ai_editor_custom_caption_presets";

export const BUILTIN_EXTENDED_CAPTION_PRESETS: readonly ExtendedCaptionPreset[] = [
  // Behind Subject (AI)
  {
    id: "billboard" as CaptionStyleId,
    name: "Marquee Gold",
    category: "behind-subject",
    behindSubject: true,
    fontFamily: "'Montserrat', 'Inter', sans-serif",
    fontSize: 64,
    fontWeight: 900,
    color: "#FACC15",
    highlightColor: "#FFFFFF",
    backgroundColor: "rgba(0, 0, 0, 0)",
    outlineColor: "#000000",
    position: "center",
    animation: "pop",
    entrance: "pop",
    highlightMode: "keywords",
    backgroundMode: "none",
    exitMode: "fade",
    uppercase: true,
    previewText: "YOU KNOW\nTHE BEST",
    previewBg: "linear-gradient(135deg, #422006 0%, #1c1917 100%)",
    accentColor: "#FACC15",
    source: "builtin",
  },
  {
    id: "sideline" as CaptionStyleId,
    name: "Condensed",
    category: "behind-subject",
    behindSubject: true,
    fontFamily: "'Bebas Neue', 'Inter', sans-serif",
    fontSize: 56,
    fontWeight: 800,
    color: "#A3E635",
    highlightColor: "#FFFFFF",
    backgroundColor: "rgba(0, 0, 0, 0)",
    outlineColor: "#000000",
    position: "center",
    animation: "slide-up",
    entrance: "slide",
    highlightMode: "current-word",
    backgroundMode: "none",
    exitMode: "slide",
    uppercase: true,
    previewText: "AND THE\nBEST PART",
    previewBg: "linear-gradient(135deg, #1a2e05 0%, #18181b 100%)",
    accentColor: "#A3E635",
    source: "builtin",
  },
  {
    id: "marquee" as CaptionStyleId,
    name: "Clean Depth",
    category: "behind-subject",
    behindSubject: true,
    fontFamily: "'Inter', system-ui, sans-serif",
    fontSize: 44,
    fontWeight: 700,
    color: "#FFFFFF",
    highlightColor: "#F87171",
    backgroundColor: "rgba(0, 0, 0, 0)",
    outlineColor: "#000000",
    position: "top",
    animation: "fade",
    entrance: "fade",
    highlightMode: "keywords",
    backgroundMode: "none",
    exitMode: "fade",
    uppercase: false,
    previewText: "Most exciting\npart",
    previewBg: "linear-gradient(135deg, #27272a 0%, #09090b 100%)",
    accentColor: "#F87171",
    source: "builtin",
  },

  // Dynamic (Word-Level)
  {
    id: "karaoke" as CaptionStyleId,
    name: "Karaoke",
    category: "dynamic",
    fontFamily: "'Inter', system-ui, sans-serif",
    fontSize: 44,
    fontWeight: 800,
    color: "#FFFFFF",
    highlightColor: "#FACC15",
    backgroundColor: "rgba(0, 0, 0, 0)",
    outlineColor: "#000000",
    position: "bottom",
    animation: "pop",
    entrance: "pop",
    highlightMode: "current-word",
    backgroundMode: "outline",
    exitMode: "cut",
    uppercase: false,
    previewText: "Follow the beat",
    accentColor: "#FACC15",
    source: "builtin",
  },
  {
    id: "word-pop" as CaptionStyleId,
    name: "Word Pop",
    category: "dynamic",
    fontFamily: "'Montserrat', 'Inter', sans-serif",
    fontSize: 48,
    fontWeight: 900,
    color: "#FFFFFF",
    highlightColor: "#38BDF8",
    backgroundColor: "rgba(0, 0, 0, 0)",
    outlineColor: "#000000",
    position: "center",
    animation: "pop",
    entrance: "pop",
    highlightMode: "current-word",
    backgroundMode: "outline",
    exitMode: "cut",
    uppercase: true,
    previewText: "POP WORD",
    accentColor: "#38BDF8",
    source: "builtin",
  },
  {
    id: "typewriter-cap" as CaptionStyleId,
    name: "Typewriter",
    category: "dynamic",
    fontFamily: "'JetBrains Mono', 'SF Mono', monospace",
    fontSize: 34,
    fontWeight: 600,
    color: "#E4E4E7",
    highlightColor: "#34D399",
    backgroundColor: "rgba(9, 10, 14, 0.72)",
    outlineColor: "#000000",
    position: "bottom",
    animation: "typewriter",
    entrance: "typewriter",
    highlightMode: "current-word",
    backgroundMode: "box",
    exitMode: "cut",
    uppercase: false,
    previewText: "Typing out...",
    accentColor: "#34D399",
    source: "builtin",
  },

  // Creator / Social
  {
    id: "hormozi" as CaptionStyleId,
    name: "Hormozi",
    category: "creator",
    fontFamily: "'Montserrat', 'Impact', sans-serif",
    fontSize: 52,
    fontWeight: 900,
    color: "#FFFFFF",
    highlightColor: "#22C55E",
    backgroundColor: "rgba(0, 0, 0, 0)",
    outlineColor: "#000000",
    position: "center",
    animation: "pop",
    entrance: "pop",
    highlightMode: "current-word",
    backgroundMode: "outline",
    exitMode: "cut",
    uppercase: true,
    previewText: "MAKE IT\nCOUNT",
    accentColor: "#22C55E",
    source: "builtin",
  },
  {
    id: "pulse" as CaptionStyleId,
    name: "Highlighter",
    category: "creator",
    fontFamily: "'Inter', system-ui, sans-serif",
    fontSize: 44,
    fontWeight: 800,
    color: "#FFFFFF",
    highlightColor: "#FACC15",
    backgroundColor: "#7C3AED",
    outlineColor: "#000000",
    position: "bottom",
    animation: "pop",
    entrance: "pop",
    highlightMode: "current-word",
    backgroundMode: "highlighter",
    exitMode: "cut",
    uppercase: false,
    previewText: "Viral hook",
    accentColor: "#A855F7",
    source: "builtin",
  },
  {
    id: "neon-cap" as CaptionStyleId,
    name: "Neon Glow",
    category: "creator",
    fontFamily: "'Montserrat', 'Inter', sans-serif",
    fontSize: 46,
    fontWeight: 800,
    color: "#67E8F9",
    highlightColor: "#F472B6",
    backgroundColor: "rgba(0, 0, 0, 0)",
    outlineColor: "#0E7490",
    position: "center",
    animation: "pop",
    entrance: "blur",
    highlightMode: "keywords",
    backgroundMode: "outline",
    exitMode: "fade",
    uppercase: true,
    previewText: "NEON GLOW",
    accentColor: "#22D3EE",
    source: "builtin",
  },

  // Editorial / Broadcast
  {
    id: "clean" as CaptionStyleId,
    name: "Clean",
    category: "editorial",
    fontFamily: "'Inter', system-ui, sans-serif",
    fontSize: 38,
    fontWeight: 600,
    color: "#FFFFFF",
    highlightColor: "#FFFFFF",
    backgroundColor: "rgba(0, 0, 0, 0)",
    outlineColor: "#000000",
    position: "bottom",
    animation: "fade",
    entrance: "fade",
    highlightMode: "none",
    backgroundMode: "outline",
    exitMode: "fade",
    uppercase: false,
    previewText: "Clean subtitle",
    accentColor: "#E4E4E7",
    source: "builtin",
  },
  {
    id: "boxed" as CaptionStyleId,
    name: "Boxed Pill",
    category: "editorial",
    fontFamily: "'Inter', system-ui, sans-serif",
    fontSize: 38,
    fontWeight: 600,
    color: "#FFFFFF",
    highlightColor: "#FACC15",
    backgroundColor: "rgba(9, 10, 14, 0.78)",
    outlineColor: "#000000",
    position: "bottom",
    animation: "fade",
    entrance: "fade",
    highlightMode: "none",
    backgroundMode: "box",
    exitMode: "fade",
    uppercase: false,
    previewText: "Boxed pill",
    accentColor: "#94A3B8",
    source: "builtin",
  },
  {
    id: "lower-third-cap" as CaptionStyleId,
    name: "Lower Third",
    category: "editorial",
    fontFamily: "'Inter', system-ui, sans-serif",
    fontSize: 34,
    fontWeight: 700,
    color: "#F4F4F5",
    highlightColor: "#38BDF8",
    backgroundColor: "rgba(15, 23, 42, 0.85)",
    outlineColor: "#000000",
    position: "bottom",
    animation: "slide-up",
    entrance: "slide",
    highlightMode: "none",
    backgroundMode: "box",
    exitMode: "slide",
    uppercase: false,
    previewText: "Speaker Title",
    accentColor: "#38BDF8",
    source: "builtin",
  },
];

function readCustomCaptionPresets(): ExtendedCaptionPreset[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(CUSTOM_CAPTION_PRESETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function listCaptionPresets(): ExtendedCaptionPreset[] {
  const custom = readCustomCaptionPresets();
  const map = new Map<string, ExtendedCaptionPreset>();
  for (const item of BUILTIN_EXTENDED_CAPTION_PRESETS) {
    map.set(item.id, item);
  }
  for (const item of custom) {
    map.set(item.id, item);
  }
  return Array.from(map.values());
}

/** Legacy and retired CaptionStyleId values mapped to the closest curated preset. */
const LEGACY_CAPTION_ID_ALIASES: Readonly<Record<string, string>> = {
  "lower-third": "lower-third-cap",
  longhand: "marquee",
  chrome: "billboard",
  cutout: "billboard",
  circled: "sideline",
  blocks: "billboard",
  headline: "marquee",
  "depth-parallax": "sideline",
  "wrap-around": "marquee",
  orbit: "billboard",
  "shadow-cast": "sideline",
  rapid: "karaoke",
  stacked: "word-pop",
  cascade: "karaoke",
  spotlight: "karaoke",
  "bounce-in-cap": "word-pop",
  "slide-mask-cap": "karaoke",
  "wave-cap": "karaoke",
  "blur-reveal-cap": "clean",
  punch: "hormozi",
  "glitch-cap": "neon-cap",
  "shake-emphasis": "hormozi",
  "emoji-pop": "pulse",
  "outline-stroke": "hormozi",
  "gradient-fill": "neon-cap",
  butter: "clean",
  "handwritten-cap": "clean",
  "underline-sweep": "clean",
  "film-title-cap": "clean",
  "speech-bubble": "boxed",
};

/**
 * Resolves a caption preset by id. Legacy and retired ids resolve to their closest
 * curated equivalent or are adapted from CAPTION_STYLE_PRESETS; unknown ids fall
 * back to the neutral "clean" preset, never to a behind-subject preset.
 */
export function getCaptionPresetById(id: string): ExtendedCaptionPreset {
  const presets = listCaptionPresets();
  const direct = presets.find((p) => p.id === id);
  if (direct) return direct;
  const alias = LEGACY_CAPTION_ID_ALIASES[id];
  const aliased = alias ? presets.find((p) => p.id === alias) : undefined;
  if (aliased) return aliased;
  const legacy = CAPTION_STYLE_PRESETS.find((p) => p.id === id);
  if (legacy) {
    return {
      ...legacy,
      category: "editorial",
      highlightMode: legacy.id === "karaoke" || legacy.id === "bold-pop" ? "current-word" : "none",
      backgroundMode: legacy.id === "boxed" ? "box" : "none",
      source: "builtin",
    };
  }
  return presets.find((p) => p.id === "clean") ?? BUILTIN_EXTENDED_CAPTION_PRESETS[0];
}

export function registerCustomCaptionPreset(
  input: Partial<ExtendedCaptionPreset> & { name: string }
): ExtendedCaptionPreset {
  const id = (input.id?.trim() ||
    `custom_cap_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`) as CaptionStyleId;
  const entry: ExtendedCaptionPreset = {
    id,
    name: input.name.trim() || "Custom Caption",
    category: input.category ?? "custom",
    behindSubject: Boolean(input.behindSubject),
    fontFamily: input.fontFamily ?? "'Inter', system-ui, sans-serif",
    fontSize: input.fontSize ?? 42,
    fontWeight: input.fontWeight ?? 700,
    color: input.color ?? "#FFFFFF",
    highlightColor: input.highlightColor ?? "#FACC15",
    backgroundColor: input.backgroundColor ?? "rgba(0, 0, 0, 0)",
    outlineColor: input.outlineColor ?? "#000000",
    position: input.position ?? "bottom",
    animation: input.animation ?? "pop",
    entrance: input.entrance ?? "pop",
    highlightMode: input.highlightMode ?? "none",
    backgroundMode: input.backgroundMode ?? "none",
    exitMode: input.exitMode ?? "fade",
    uppercase: Boolean(input.uppercase),
    previewText: input.previewText ?? "Custom style",
    code: input.code,
    isCustom: true,
    source: input.source ?? "user",
  };
  const existing = readCustomCaptionPresets().filter((p) => p.id !== entry.id);
  const next = [...existing, entry];
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(CUSTOM_CAPTION_PRESETS_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("custom-caption-presets-updated", { detail: entry }));
  }
  return entry;
}

export function exportCaptionPresetsJson(): string {
  return JSON.stringify(readCustomCaptionPresets(), null, 2);
}

export function importCaptionPresetsJson(rawJson: string): ExtendedCaptionPreset[] {
  const parsed = JSON.parse(rawJson);
  const items: unknown[] = Array.isArray(parsed) ? parsed : [parsed];
  const imported: ExtendedCaptionPreset[] = [];
  for (const raw of items) {
    if (!raw || typeof raw !== "object") continue;
    const obj = raw as Record<string, unknown>;
    if (typeof obj.name !== "string") continue;
    imported.push(
      registerCustomCaptionPreset({
        ...(obj as Partial<ExtendedCaptionPreset>),
        name: obj.name,
        source: "imported",
      })
    );
  }
  return imported;
}

const SAVED_TEXT_PRESETS_KEY = "ai_editor_saved_text_presets";

function normFont(f?: string): string {
  return (f ?? "").replace(/['"]/g, "").split(",")[0].trim().toLowerCase();
}

function normBg(bg?: string): string {
  if (!bg || bg === "transparent" || bg === "rgba(0, 0, 0, 0)") return "";
  return bg.trim().toLowerCase();
}

function readSavedTextPresets(): Array<Record<string, any>> {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(SAVED_TEXT_PRESETS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function mapCaptionAnimationToIn(animation?: string): string {
  if (animation === "pop") return "pop-in";
  if (animation === "fade") return "fade";
  if (animation === "slide-up") return "rise-up";
  return "none";
}

interface BaselineStyle {
  fontFamily?: string;
  fontSize?: number;
  fontWeight?: number;
  color?: string;
  italic?: boolean;
  backgroundColor?: string;
  outlineColor?: string;
  outlineWidth?: number;
  position?: string;
  behindSubject?: boolean;
  customEffectCode?: string;
  animationIn?: string;
  animationOut?: string;
}

function resolveBaselineStyle(
  clip: { type?: string; captionStyleId?: string; textOverlay?: Record<string, any> },
  captionStyleId?: string
): BaselineStyle {
  const o = clip.textOverlay ?? {};
  const presetId = o.stylePresetId ?? clip.captionStyleId;

  if (clip.type === "caption") {
    const preset = getCaptionPresetById(presetId ?? captionStyleId ?? "clean");
    return {
      fontFamily: preset.fontFamily,
      fontSize: preset.fontSize,
      fontWeight: preset.fontWeight,
      color: preset.color,
      italic: false,
      backgroundColor: preset.backgroundColor,
      outlineColor: preset.outlineColor,
      outlineWidth: 0,
      position: preset.position,
      behindSubject: Boolean(preset.behindSubject),
      customEffectCode: preset.code ?? "",
      animationIn: mapCaptionAnimationToIn(preset.animation),
      animationOut: "none",
    };
  }

  const resolvedTitleId =
    presetId ??
    (clip.type === "text" && clip.name
      ? TITLE_CARD_PRESETS.find((p) => p.name === clip.name)?.id
      : undefined);

  if (resolvedTitleId) {
    const titlePreset =
      TITLE_CARD_PRESETS.find((p) => p.id === resolvedTitleId) ??
      readSavedTextPresets().find((p) => p.id === resolvedTitleId);
    if (titlePreset) {
      const parsedWeight =
        typeof titlePreset.fontWeight === "number"
          ? titlePreset.fontWeight
          : typeof titlePreset.fontWeight === "string"
            ? parseInt(titlePreset.fontWeight, 10) || 700
            : 700;
      const isSaved = !TITLE_CARD_PRESETS.some((p) => p.id === resolvedTitleId);
      const defaultAnim =
        isSaved
          ? (titlePreset.defaultAnimation ?? "none")
          : titlePreset.defaultAnimation && titlePreset.defaultAnimation !== "fade-scale-in"
            ? titlePreset.defaultAnimation
            : "none";
      return {
        fontFamily: titlePreset.fontFamily || "'Inter', system-ui, sans-serif",
        fontSize: titlePreset.fontSize,
        fontWeight: parsedWeight,
        color: titlePreset.color,
        italic: Boolean(titlePreset.italic),
        backgroundColor: titlePreset.backgroundColor,
        outlineColor: titlePreset.outlineColor,
        outlineWidth: titlePreset.outlineWidth ?? 0,
        position: titlePreset.position,
        behindSubject: Boolean(titlePreset.behindSubject),
        customEffectCode: titlePreset.customEffectCode ?? "",
        animationIn: defaultAnim,
        animationOut: titlePreset.animationOut ?? "none",
      };
    }

    const capPreset = listCaptionPresets().find((p) => p.id === resolvedTitleId);
    if (capPreset) {
      return {
        fontFamily: capPreset.fontFamily,
        fontSize: capPreset.fontSize,
        fontWeight: capPreset.fontWeight,
        color: capPreset.color,
        italic: false,
        backgroundColor: capPreset.backgroundColor,
        outlineColor: capPreset.outlineColor,
        outlineWidth: 0,
        position: capPreset.position,
        behindSubject: Boolean(capPreset.behindSubject),
        customEffectCode: capPreset.code ?? "",
        animationIn: mapCaptionAnimationToIn(capPreset.animation),
        animationOut: "none",
      };
    }
  }

  return {
    fontFamily: "Inter",
    fontSize: 48,
    fontWeight: 700,
    color: "#ffffff",
    italic: false,
    backgroundColor: "",
    outlineColor: "",
    outlineWidth: 0,
    behindSubject: false,
    customEffectCode: "",
    animationIn: "none",
    animationOut: "none",
  };
}

/**
 * Returns true when a text or caption clip's styling has been modified from its
 * active preset (captions or title presets) or default text overlay styling.
 */
export function isClipStyleDirty(
  clip: { type?: string; captionStyleId?: string; textOverlay?: Record<string, any> } | null | undefined,
  captionStyleId?: string
): boolean {
  const o = clip?.textOverlay;
  if (!o || !clip) return false;
  const base = resolveBaselineStyle(clip, captionStyleId);

  if (o.fontFamily && base.fontFamily && normFont(o.fontFamily) !== normFont(base.fontFamily)) return true;
  if (o.fontSize !== undefined && base.fontSize !== undefined && o.fontSize !== base.fontSize) return true;
  if (o.fontWeight !== undefined && base.fontWeight !== undefined && o.fontWeight !== base.fontWeight) return true;
  if (o.color && base.color && o.color.toLowerCase() !== base.color.toLowerCase()) return true;
  if (Boolean(o.italic) !== Boolean(base.italic)) return true;
  if (normBg(o.backgroundColor) !== normBg(base.backgroundColor)) return true;
  if ((o.outlineWidth ?? 0) !== (base.outlineWidth ?? 0)) return true;
  if (
    o.outlineColor &&
    base.outlineColor &&
    o.outlineColor.toLowerCase() !== base.outlineColor.toLowerCase()
  ) {
    return true;
  }
  if (o.position && base.position && o.position !== base.position) return true;
  if (Boolean(o.behindSubject) !== Boolean(base.behindSubject)) return true;
  if ((o.customEffectCode ?? "") !== (base.customEffectCode ?? "")) return true;
  if (o.animationIn !== undefined && o.animationIn !== (base.animationIn ?? "none")) return true;
  if (o.animationOut !== undefined && o.animationOut !== (base.animationOut ?? "none")) return true;
  return false;
}

/**
 * Saves the clip's current text/caption styling into either the Custom Caption
 * Presets library (for caption clips) or Saved Text Presets (for text clips).
 */
export function saveClipStyleAsPreset(
  clip: { name?: string; type?: string; duration?: number; textOverlay?: Record<string, any> },
  customName?: string
): { id: string; kind: "caption" | "text"; name: string } {
  const o = clip.textOverlay ?? {};
  if (clip.type === "caption") {
    const existingCount = readCustomCaptionPresets().length;
    const name = customName?.trim() || `Custom Caption ${existingCount + 1}`;
    const entry = registerCustomCaptionPreset({
      name,
      category: "custom",
      behindSubject: Boolean(o.behindSubject),
      fontFamily: o.fontFamily,
      fontSize: o.fontSize,
      fontWeight: o.fontWeight,
      color: o.color,
      backgroundColor: o.backgroundColor,
      outlineColor: o.outlineColor,
      position: o.position,
      code: o.customEffectCode,
      previewText: typeof o.text === "string" && o.text.trim() ? o.text.slice(0, 24) : name,
      source: "user",
    });
    return { id: entry.id, kind: "caption", name };
  }

  const existing = readSavedTextPresets();
  const name = customName?.trim() || `Custom Style ${existing.length + 1}`;
  const id = `custom_txt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const entry = {
    id,
    name,
    category: "title" as const,
    description: "Saved custom text style",
    defaultText: typeof o.text === "string" && o.text.trim() ? o.text : "Title",
    fontSize: o.fontSize ?? 48,
    color: o.color ?? "#FFFFFF",
    position: (o.position as "top" | "center" | "bottom") ?? "center",
    defaultDuration: clip.duration ?? 3,
    fontFamily: o.fontFamily,
    fontWeight: o.fontWeight ?? 700,
    italic: Boolean(o.italic),
    backgroundColor: o.backgroundColor,
    outlineColor: o.outlineColor,
    outlineWidth: o.outlineWidth ?? 0,
    behindSubject: Boolean(o.behindSubject),
    customEffectCode: o.customEffectCode,
    previewText: typeof o.text === "string" && o.text.trim() ? o.text.slice(0, 18) : name,
    defaultAnimation: o.animationIn ?? "none",
    animationOut: o.animationOut ?? "none",
  };
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(SAVED_TEXT_PRESETS_KEY, JSON.stringify([...existing, entry]));
    } catch {
      // ignore
    }
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("saved-text-presets-updated"));
  }
  return { id, kind: "text", name };
}
