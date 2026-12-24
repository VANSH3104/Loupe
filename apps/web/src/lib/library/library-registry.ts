/**
 * Unified template library.
 *
 * Wraps the per-kind registries (video effects, text effects, text motions,
 * camera motions) behind one LibraryEntry shape so the UI and the agent can
 * browse and search them the same way. The underlying registries stay the
 * source of truth; nothing here persists data.
 */

import {
  CAMERA_MOTION_CATEGORIES,
  CAMERA_MOTION_PRESETS,
  getMotionPresetCategory,
  type CameraMotionPreset,
} from "@/lib/stage-presets";
import {
  deleteCustomMotionPreset,
  listCustomMotionPresets,
  type CustomAiMotionPreset,
} from "@/lib/motion-engine";
import { BUILTIN_TEXT_EFFECT_TEMPLATES, TEXT_EFFECT_CATEGORIES } from "@/lib/text-effects-catalog";
import { deleteCustomTextEffect, listCustomTextEffects } from "@/lib/text-effect-runner";
import { listTextMotions, TEXT_MOTION_CATEGORIES } from "@/lib/text-motion-registry";
import {
  deleteCustomVideoEffect,
  listVideoEffects,
  VIDEO_EFFECT_CATEGORIES,
} from "@/lib/video-effects-registry";
import type {
  LibraryAdapter,
  LibraryCategory,
  LibraryEntry,
  LibraryKind,
  LibrarySource,
} from "./library-types";
import { sceneTemplateAdapter } from "./scene-template-adapter";
import { skillPackRegistry } from "@/lib/skills/skill-pack-registry";

export const LIBRARY_KINDS: readonly LibraryKind[] = [
  "video-effect",
  "text-effect",
  "text-motion",
  "camera-motion",
  "scene-template",
];

export const LIBRARY_KIND_LABELS: Record<LibraryKind, string> = {
  "video-effect": "video effect",
  "text-effect": "text effect",
  "text-motion": "text motion",
  "camera-motion": "camera motion",
  "scene-template": "scene template",
};

const withoutAll = (cats: ReadonlyArray<{ id: string; label: string }>): LibraryCategory[] =>
  cats.filter((c) => c.id !== "all").map((c) => ({ id: c.id, label: c.label }));

const labelFor = (cats: LibraryCategory[], id: string) =>
  cats.find((c) => c.id === id)?.label ?? id;

// Custom entries may carry free-form categories; unknown ones are browsed under "custom".
const knownCategory = (cats: LibraryCategory[], id: string | undefined) =>
  id && cats.some((c) => c.id === id) ? id : "custom";

const CAMERA_CATEGORIES: LibraryCategory[] = [
  ...CAMERA_MOTION_CATEGORIES.map((c) => ({ id: c.id, label: c.label })),
  { id: "custom", label: "Custom" },
];

const CUSTOM_CAMERA_ICON: CameraMotionPreset["iconType"] = "drift";

/**
 * Converts an AI camera motion to the CameraMotionPreset shape the editor's
 * apply / drag-onto-cut path expects. The renderer looks keyframes up by id
 * in the motion-engine registry, so `transform` only summarizes them.
 */
export function customMotionToCameraPreset(p: CustomAiMotionPreset): CameraMotionPreset {
  const kfs = p.keyframes ?? p.incomingKeyframes ?? p.outgoingKeyframes ?? [];
  const first = kfs[0];
  const last = kfs[kfs.length - 1];
  return {
    id: p.id,
    name: p.name,
    shortLabel: p.shortLabel || "AI",
    description: p.description ?? "AI-generated camera motion",
    category: "custom",
    iconType: CUSTOM_CAMERA_ICON,
    transform: {
      startScale: first?.scale ?? 1,
      endScale: last?.scale ?? 1,
      startPosition: { x: first?.offsetX ?? 0, y: first?.offsetY ?? 0 },
      endPosition: { x: last?.offsetX ?? 0, y: last?.offsetY ?? 0 },
    },
  };
}

/** Looks up a built-in or AI camera motion by id in CameraMotionPreset shape. */
export function resolveCameraMotionPreset(id: string): CameraMotionPreset | undefined {
  const builtin = CAMERA_MOTION_PRESETS.find((m) => m.id === id);
  if (builtin) return builtin;
  const custom = listCustomMotionPresets().find((m) => m.id === id);
  return custom ? customMotionToCameraPreset(custom) : undefined;
}

const videoEffectAdapter: LibraryAdapter = {
  updateEvent: "custom-video-effects-updated",
  categories: () => withoutAll(VIDEO_EFFECT_CATEGORIES),
  list: () => {
    const cats = withoutAll(VIDEO_EFFECT_CATEGORIES);
    return listVideoEffects().map((fx) => {
      const category = knownCategory(cats, fx.category);
      return {
        key: `video-effect:${fx.id}`,
        kind: "video-effect",
        id: fx.id,
        name: fx.name,
        category,
        categoryLabel: labelFor(cats, category),
        description: fx.description,
        source: fx.source ?? (fx.isCustom ? "user" : "builtin"),
        tags: [category, ...(fx.params ?? []).map((p) => p.key)],
        code: fx.code,
        codeLanguage: "glsl",
        // Rendering is a CSS filter / grade approximation; the GLSL is not executed.
        codeStatus: "reference",
        preview: {
          kind: "filter",
          filter: fx.previewFilter,
          gradient: fx.previewGradient,
          accent: fx.accentColor,
        },
      };
    });
  },
};

const CUSTOM_TEXT_EFFECT_PREVIEW = {
  color: "#ddd6fe",
  textShadow: "0 0 10px rgba(168,85,247,0.65)",
};

const textEffectAdapter: LibraryAdapter = {
  updateEvent: "custom-text-effects-updated",
  categories: () => withoutAll(TEXT_EFFECT_CATEGORIES),
  list: () => {
    const cats = withoutAll(TEXT_EFFECT_CATEGORIES);
    const builtins: LibraryEntry[] = BUILTIN_TEXT_EFFECT_TEMPLATES.map((tpl) => ({
      key: `text-effect:${tpl.id}`,
      kind: "text-effect",
      id: tpl.id,
      name: tpl.name,
      category: tpl.category,
      categoryLabel: labelFor(cats, tpl.category),
      description: tpl.description,
      source: "builtin",
      tags: [tpl.category, tpl.animationId],
      code: tpl.buildCode(tpl.defaultColor, tpl.defaultIntensity, tpl.defaultSpread),
      codeLanguage: "typescript",
      codeStatus: "live",
      preview: {
        kind: "text-style",
        style: tpl.previewStyle(
          tpl.defaultColor,
          tpl.defaultIntensity,
          tpl.defaultSpread
        ) as Record<string, string | number>,
      },
    }));
    const custom: LibraryEntry[] = listCustomTextEffects().map((fx) => {
      const category = knownCategory(cats, fx.category);
      // The text-effect store has no source field; infer it from what it does keep.
      const source: LibrarySource =
        fx.category === "imported" ? "imported" : fx.prompt ? "ai" : "user";
      return {
        key: `text-effect:${fx.id}`,
        kind: "text-effect",
        id: fx.id,
        name: fx.name,
        category,
        categoryLabel: labelFor(cats, category),
        description: fx.prompt,
        source,
        tags: [category],
        code: fx.code,
        codeLanguage: "typescript",
        codeStatus: "live",
        preview: { kind: "text-style", style: CUSTOM_TEXT_EFFECT_PREVIEW },
      };
    });
    return [...builtins, ...custom];
  },
};

const textMotionAdapter: LibraryAdapter = {
  updateEvent: "custom-text-motions-updated",
  categories: () => withoutAll(TEXT_MOTION_CATEGORIES),
  list: () => {
    const cats = withoutAll(TEXT_MOTION_CATEGORIES);
    return listTextMotions().map((m) => {
      const category = knownCategory(cats, m.category);
      return {
        key: `text-motion:${m.id}`,
        kind: "text-motion",
        id: m.id,
        name: m.name,
        category,
        categoryLabel: labelFor(cats, category),
        source: m.source ?? (m.isCustom ? "user" : "builtin"),
        tags: [`phase:${m.phase}`, m.animationId],
        code: m.code,
        codeLanguage: "typescript",
        // Validated on save, but applying only sets animationIn/Out.
        codeStatus: "reference",
        preview: { kind: "keyframes", animationId: m.animationId, animation: m.previewKeyframes },
      };
    });
  },
};

const cameraMotionAdapter: LibraryAdapter = {
  updateEvent: "custom-motions-updated",
  categories: () => CAMERA_CATEGORIES,
  list: () => {
    const builtins: LibraryEntry[] = CAMERA_MOTION_PRESETS.map((m) => {
      const category = getMotionPresetCategory(m);
      return {
        key: `camera-motion:${m.id}`,
        kind: "camera-motion",
        id: m.id,
        name: m.name,
        category,
        categoryLabel: labelFor(CAMERA_CATEGORIES, category),
        description: m.description,
        source: "builtin",
        tags: [category, m.shortLabel, m.iconType, ...(m.glsl ? ["glsl", m.glsl] : [])],
        code: JSON.stringify(
          m.glsl ? { ...m.transform, glsl: m.glsl } : m.transform,
          null,
          2
        ),
        codeLanguage: "json",
        // Built-in motions are evaluated from motion-engine by id, not from this transform.
        codeStatus: "reference",
        preview: { kind: "icon", icon: m.iconType, label: m.shortLabel },
      };
    });
    const custom: LibraryEntry[] = listCustomMotionPresets().map((m) => ({
      key: `camera-motion:${m.id}`,
      kind: "camera-motion",
      id: m.id,
      name: m.name,
      category: "custom",
      categoryLabel: "Custom",
      description: m.description,
      source: "ai",
      tags: ["custom", m.shortLabel],
      code: JSON.stringify(
        {
          keyframes: m.keyframes,
          outgoingKeyframes: m.outgoingKeyframes,
          incomingKeyframes: m.incomingKeyframes,
          easing: m.easing,
          defaultIntensity: m.defaultIntensity,
        },
        null,
        2
      ),
      codeLanguage: "json",
      codeStatus: "live",
      preview: { kind: "icon", icon: CUSTOM_CAMERA_ICON, label: m.shortLabel },
    }));
    const builtinIds = new Set(builtins.map((b) => b.id));
    return [...builtins, ...custom.filter((c) => !builtinIds.has(c.id))];
  },
};

const ADAPTERS: Record<LibraryKind, LibraryAdapter> = {
  "video-effect": videoEffectAdapter,
  "text-effect": textEffectAdapter,
  "text-motion": textMotionAdapter,
  "camera-motion": cameraMotionAdapter,
  "scene-template": sceneTemplateAdapter,
};

export function listLibrary(kind?: LibraryKind): LibraryEntry[] {
  if (kind) return ADAPTERS[kind].list();
  return LIBRARY_KINDS.flatMap((k) => ADAPTERS[k].list());
}

export function libraryCategories(kind: LibraryKind): LibraryCategory[] {
  return ADAPTERS[kind].categories();
}

/**
 * Relevance of an entry for a query; 0 means no match. Every whitespace token
 * must hit some field, and name hits outrank id/tag/category/description hits.
 */
export function scoreLibraryEntry(entry: LibraryEntry, query: string): number {
  const q = query.trim().toLowerCase();
  if (!q) return 1;
  const name = entry.name.toLowerCase();
  const id = entry.id.toLowerCase();
  const tags = entry.tags.join(" ").toLowerCase();
  const category = `${entry.category} ${entry.categoryLabel}`.toLowerCase();
  const description = (entry.description ?? "").toLowerCase();

  let score = 0;
  if (name === q) score += 1000;
  else if (name.startsWith(q)) score += 600;
  else if (name.includes(q)) score += 400;

  for (const token of q.split(/\s+/)) {
    let best = 0;
    if (name.includes(token)) best = 100;
    else if (id.includes(token)) best = 40;
    else if (tags.includes(token)) best = 30;
    else if (category.includes(token)) best = 20;
    else if (description.includes(token)) best = 10;
    if (best === 0) return 0;
    score += best;
  }
  return score;
}

export function searchLibrary(
  query: string,
  opts?: { kinds?: LibraryKind[]; limit?: number }
): LibraryEntry[] {
  const kinds = opts?.kinds?.length ? opts.kinds : LIBRARY_KINDS;
  const scored: Array<{ entry: LibraryEntry; score: number }> = [];
  for (const kind of kinds) {
    for (const entry of ADAPTERS[kind].list()) {
      const score = scoreLibraryEntry(entry, query);
      if (score > 0) scored.push({ entry, score });
    }
  }
  scored.sort((a, b) => b.score - a.score);
  const limit = opts?.limit ?? scored.length;
  return scored.slice(0, limit).map((s) => s.entry);
}

/** Calls `cb` whenever the kind's underlying registry reports a change. */
export function subscribeLibrary(kind: LibraryKind, cb: () => void): () => void {
  const event = ADAPTERS[kind].updateEvent;
  if (!event || typeof window === "undefined") return () => {};
  window.addEventListener(event, cb);
  return () => window.removeEventListener(event, cb);
}

const LIBRARY_KIND_SKILL_ID: Record<LibraryKind, string> = {
  "video-effect": "video-effects",
  "text-effect": "text-creation",
  "text-motion": "motion-effects",
  "camera-motion": "motion-effects",
  "scene-template": "template-scene",
};

export function buildCreateWithAiPrompt(kind: LibraryKind): string {
  const skillId = LIBRARY_KIND_SKILL_ID[kind];
  return `Load the Loupe skill "loupe://skills/${skillId}" (or read skills/loupe/sub-skills/${skillId}/SKILL.md) and create a new ${LIBRARY_KIND_LABELS[kind]} template: <describe the look>. Search the library first and only create a new one if nothing matches.`;
}

export function buildEditWithAiPrompt(entry: LibraryEntry): string {
  return `Edit the ${LIBRARY_KIND_LABELS[entry.kind]} template "${entry.name}" (${entry.id}): <describe the change>. Keep its id unless you create a copy.`;
}

/** Deletes a user/AI/imported custom library entry; returns true if removed. */
export function deleteLibraryEntry(entry: LibraryEntry): boolean {
  if (entry.source === "builtin") return false;
  switch (entry.kind) {
    case "video-effect":
      return deleteCustomVideoEffect(entry.id);
    case "text-effect": {
      const before = listCustomTextEffects().length;
      const after = deleteCustomTextEffect(entry.id).length;
      return after < before;
    }
    case "camera-motion":
      return deleteCustomMotionPreset(entry.id);
    case "scene-template":
      return skillPackRegistry.deleteUserTemplate(entry.id);
    case "text-motion":
      return false;
  }
}
