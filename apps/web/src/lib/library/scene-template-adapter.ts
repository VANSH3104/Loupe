import type {
  LibraryAdapter,
  LibraryCategory,
  LibraryEntry,
} from "@/lib/library/library-types";
import {
  SCENE_TEMPLATES_UPDATED_EVENT,
  skillPackRegistry,
  type SkillPackTemplate,
} from "@/lib/skills/skill-pack-registry";

const SCENE_TEMPLATE_CATEGORIES: LibraryCategory[] = [
  { id: "documentary", label: "Documentary" },
  { id: "storytelling", label: "Storytelling" },
  { id: "explainer", label: "Explainer & 2D" },
  { id: "presentation", label: "PPT & Pitch Decks" },
  { id: "3d-motion", label: "3D Motion" },
  { id: "social", label: "Podcast & Social" },
  { id: "overlay", label: "Overlays & Callouts" },
  { id: "custom", label: "Custom" },
];

function categoryLabel(id: string): string {
  return SCENE_TEMPLATE_CATEGORIES.find((c) => c.id === id)?.label ?? "Custom";
}

function templateToLibraryEntry(tpl: SkillPackTemplate): LibraryEntry {
  const accent = tpl.config.theme.accent ?? "#38bdf8";
  const surface = tpl.config.theme.surface ?? "#0f172a";
  const text = tpl.config.theme.text ?? "#f8fafc";
  return {
    key: `scene-template:${tpl.id}`,
    kind: "scene-template",
    id: tpl.id,
    name: tpl.name,
    category: SCENE_TEMPLATE_CATEGORIES.some((c) => c.id === tpl.category) ? tpl.category : "custom",
    categoryLabel: categoryLabel(tpl.category),
    description: tpl.description,
    source: tpl.source,
    tags: [...tpl.tags, tpl.skillId, tpl.config.renderer, tpl.config.mode],
    code: tpl.config.codeOverride ?? JSON.stringify(tpl.config, null, 2),
    codeLanguage: tpl.config.codeOverride ? "typescript" : "json",
    codeStatus: "live",
    preview: {
      kind: "text-style",
      style: {
        backgroundColor: surface,
        color: text,
        borderColor: accent,
        fontFamily: tpl.config.theme.fontFamily ?? "Inter, sans-serif",
      },
    },
  };
}

export const sceneTemplateAdapter: LibraryAdapter = {
  list(): LibraryEntry[] {
    return skillPackRegistry.listTemplates().map(templateToLibraryEntry);
  },
  categories(): LibraryCategory[] {
    return SCENE_TEMPLATE_CATEGORIES;
  },
  updateEvent: SCENE_TEMPLATES_UPDATED_EVENT,
};
