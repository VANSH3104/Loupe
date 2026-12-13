import { z } from "zod";
import {
  listVideoEffects,
  registerCustomVideoEffect,
  type VideoEffectCategory,
} from "@/lib/video-effects-registry";
import {
  BUILTIN_TEXT_EFFECT_TEMPLATES,
} from "@/lib/text-effects-catalog";
import {
  listCustomTextEffects,
  registerCustomTextEffect,
} from "@/lib/text-effect-runner";
import {
  listTextMotions,
} from "@/lib/text-motion-registry";
import {
  listCustomMotionPresets,
  registerCustomMotionPreset,
  type CustomAiMotionPreset,
} from "@/lib/motion-engine";
import {
  listCaptionPresets,
  registerCustomCaptionPreset,
} from "@/lib/caption-presets-registry";
import type { CaptionStyleId } from "@/lib/captions-engine";
import {
  TEXT_ANIMATION_PRESETS,
} from "@/lib/text-animations";
import {
  BUILTIN_LUTS,
  getStoredProjectLuts,
  saveProjectLut,
  type LutItem,
} from "@/lib/lut-generator";
import {
  CAMERA_MOTION_PRESETS,
  DEFAULT_STAGE_PRESETS,
  getCustomStagePresets,
  saveCustomStagePreset,
} from "@/lib/stage-presets";
import type { StageSlot } from "@/types/editor";

export const TEMPLATE_CATEGORIES = [
  "effects",
  "motion",
  "captions",
  "text-animations",
  "color-luts",
  "stages",
] as const;

export type TemplateCategory = (typeof TEMPLATE_CATEGORIES)[number];

export const TemplateSourceSchema = z.enum(["builtin", "custom"]);
export type TemplateSource = z.infer<typeof TemplateSourceSchema>;

export const TemplateManifestEntrySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  category: z.enum(TEMPLATE_CATEGORIES),
  source: TemplateSourceSchema,
  description: z.string().default(""),
  paramsSchema: z.record(z.string(), z.unknown()).default({}),
  filePath: z.string().min(1),
});

export type TemplateManifestEntry = z.infer<typeof TemplateManifestEntrySchema>;

export const CategoryManifestSchema = z.object({
  version: z.literal(1),
  category: z.enum(TEMPLATE_CATEGORIES),
  updatedAt: z.string(),
  entries: z.array(TemplateManifestEntrySchema),
});

export type CategoryManifest = z.infer<typeof CategoryManifestSchema>;

export const RootTemplateManifestSchema = z.object({
  version: z.literal(1),
  updatedAt: z.string(),
  categories: z.array(
    z.object({
      category: z.enum(TEMPLATE_CATEGORIES),
      manifestPath: z.string().min(1),
      count: z.number().int().nonnegative(),
      customCount: z.number().int().nonnegative(),
    })
  ),
});

export type RootTemplateManifest = z.infer<typeof RootTemplateManifestSchema>;

export interface TemplateLibrarySnapshot {
  rootManifest: RootTemplateManifest;
  categoryManifests: Record<TemplateCategory, CategoryManifest>;
  files: Record<string, string>;
  contentHash: string;
}

export interface TemplateStorageAdapter {
  readText(relPath: string): Promise<string | null>;
  writeText(relPath: string, content: string): Promise<void>;
  listFiles?(relDir: string): Promise<string[]>;
}

export interface TemplateReloadIssue {
  category: TemplateCategory | "root";
  id?: string;
  filePath?: string;
  code:
    | "MALFORMED_JSON"
    | "INVALID_MANIFEST"
    | "INVALID_TEMPLATE"
    | "BUILTIN_OVERWRITE_BLOCKED"
    | "DUPLICATE_ID"
    | "MISSING_FILE";
  message: string;
}

export interface TemplateReloadResult {
  importedCount: number;
  skippedCount: number;
  deletedCustomIds: string[];
  errors: TemplateReloadIssue[];
  contentHash: string;
}

function sanitizeSegment(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9._-]/g, "_").replace(/^_+/, "") || "preset";
}

function stableHash(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

function buildEffectsEntries(): {
  entries: TemplateManifestEntry[];
  payLoads: Record<string, unknown>;
} {
  const entries: TemplateManifestEntry[] = [];
  const payLoads: Record<string, unknown> = {};

  for (const fx of listVideoEffects()) {
    const source: TemplateSource = fx.isCustom || (fx.source && fx.source !== "builtin") ? "custom" : "builtin";
    const filePath = `effects/${source}/${sanitizeSegment(fx.id)}.json`;
    const paramsSchema: Record<string, unknown> = {};
    for (const p of fx.params ?? []) {
      paramsSchema[p.key] = {
        type: "range",
        label: p.label,
        min: p.min,
        max: p.max,
        step: p.step,
        default: p.defaultValue,
        unit: p.unit,
      };
    }
    entries.push({
      id: fx.id,
      name: fx.name,
      category: "effects",
      source,
      description: fx.description || "",
      paramsSchema,
      filePath,
    });
    payLoads[filePath] = {
      kind: "video-effect",
      id: fx.id,
      name: fx.name,
      category: fx.category,
      description: fx.description,
      previewFilter: fx.previewFilter,
      previewGradient: fx.previewGradient,
      accentColor: fx.accentColor,
      code: fx.code,
      params: fx.params ?? [],
      source,
    };
  }

  for (const tfx of BUILTIN_TEXT_EFFECT_TEMPLATES) {
    const id = `textfx:${tfx.id}`;
    const filePath = `effects/builtin/${sanitizeSegment(id)}.json`;
    entries.push({
      id,
      name: tfx.name,
      category: "effects",
      source: "builtin",
      description: tfx.description || "",
      paramsSchema: {
        intensity: { type: "range", min: 0, max: 1, default: 0.7 },
        speed: { type: "range", min: 0.25, max: 3, default: 1 },
      },
      filePath,
    });
    payLoads[filePath] = {
      kind: "text-effect",
      id: tfx.id,
      name: tfx.name,
      category: tfx.category,
      description: tfx.description,
      previewStyle: tfx.previewStyle,
      source: "builtin",
    };
  }

  for (const ctfx of listCustomTextEffects()) {
    const id = `textfx:${ctfx.id}`;
    const filePath = `effects/custom/${sanitizeSegment(id)}.json`;
    entries.push({
      id,
      name: ctfx.name,
      category: "effects",
      source: "custom",
      description: "",
      paramsSchema: {
        intensity: { type: "range", min: 0, max: 1, default: 0.7 },
        speed: { type: "range", min: 0.25, max: 3, default: 1 },
      },
      filePath,
    });
    payLoads[filePath] = {
      kind: "text-effect",
      id: ctfx.id,
      name: ctfx.name,
      category: ctfx.category,
      code: ctfx.code,
      source: "custom",
    };
  }

  return { entries, payLoads };
}

function buildMotionEntries(): {
  entries: TemplateManifestEntry[];
  payLoads: Record<string, unknown>;
} {
  const entries: TemplateManifestEntry[] = [];
  const payLoads: Record<string, unknown> = {};

  for (const cam of CAMERA_MOTION_PRESETS) {
    const filePath = `motion/builtin/${sanitizeSegment(cam.id)}.json`;
    entries.push({
      id: cam.id,
      name: cam.name,
      category: "motion",
      source: "builtin",
      description: cam.description || "",
      paramsSchema: {
        intensity: { type: "range", min: 0, max: 2, default: 1 },
        duration: { type: "number", min: 0.1, default: 1.5 },
      },
      filePath,
    });
    payLoads[filePath] = { kind: "camera-motion", ...cam, source: "builtin" };
  }

  for (const custom of listCustomMotionPresets()) {
    const filePath = `motion/custom/${sanitizeSegment(custom.id)}.json`;
    entries.push({
      id: custom.id,
      name: custom.name,
      category: "motion",
      source: "custom",
      description: custom.description || "",
      paramsSchema: {
        shortLabel: { type: "string", default: custom.shortLabel },
      },
      filePath,
    });
    payLoads[filePath] = { kind: "camera-motion", ...custom, source: "custom" };
  }

  for (const tm of listTextMotions()) {
    const source: TemplateSource = tm.source === "builtin" ? "builtin" : "custom";
    const id = `textmotion:${tm.id}`;
    const filePath = `motion/${source}/${sanitizeSegment(id)}.json`;
    entries.push({
      id,
      name: tm.name,
      category: "motion",
      source,
      description: tm.category || "",
      paramsSchema: { category: { type: "string", default: tm.category } },
      filePath,
    });
    payLoads[filePath] = { kind: "text-motion", ...tm, source };
  }

  return { entries, payLoads };
}

function buildCaptionEntries(): {
  entries: TemplateManifestEntry[];
  payLoads: Record<string, unknown>;
} {
  const entries: TemplateManifestEntry[] = [];
  const payLoads: Record<string, unknown> = {};

  for (const cap of listCaptionPresets()) {
    const source: TemplateSource = cap.isCustom ? "custom" : "builtin";
    const filePath = `captions/${source}/${sanitizeSegment(cap.id)}.json`;
    entries.push({
      id: cap.id,
      name: cap.name,
      category: "captions",
      source,
      description: cap.description || "",
      paramsSchema: {
        fontFamily: { type: "string", default: cap.fontFamily },
        fontSize: { type: "number", default: cap.fontSize },
        color: { type: "string", default: cap.color },
        position: { type: "string", default: cap.position },
      },
      filePath,
    });
    payLoads[filePath] = { kind: "caption-preset", ...cap, source };
  }

  return { entries, payLoads };
}

function buildTextAnimationEntries(): {
  entries: TemplateManifestEntry[];
  payLoads: Record<string, unknown>;
} {
  const entries: TemplateManifestEntry[] = [];
  const payLoads: Record<string, unknown> = {};

  for (const anim of TEXT_ANIMATION_PRESETS) {
    const filePath = `text-animations/builtin/${sanitizeSegment(anim.id)}.json`;
    entries.push({
      id: anim.id,
      name: anim.name,
      category: "text-animations",
      source: "builtin",
      description: `${anim.category} text animation`,
      paramsSchema: {
        defaultDuration: { type: "number", default: anim.defaultDuration },
        category: { type: "string", default: anim.category },
      },
      filePath,
    });
    payLoads[filePath] = { kind: "text-animation", ...anim, source: "builtin" };
  }

  return { entries, payLoads };
}

function buildColorLutEntries(): {
  entries: TemplateManifestEntry[];
  payLoads: Record<string, unknown>;
} {
  const entries: TemplateManifestEntry[] = [];
  const payLoads: Record<string, unknown> = {};

  for (const lut of BUILTIN_LUTS) {
    const filePath = `color-luts/builtin/${sanitizeSegment(lut.id)}.json`;
    entries.push({
      id: lut.id,
      name: lut.name,
      category: "color-luts",
      source: "builtin",
      description: `${lut.category} LUT`,
      paramsSchema: { intensity: { type: "range", min: 0, max: 1, default: 1 } },
      filePath,
    });
    payLoads[filePath] = { kind: "color-lut", ...lut, source: "builtin" };
  }

  for (const lut of getStoredProjectLuts()) {
    const filePath = `color-luts/custom/${sanitizeSegment(lut.id)}.json`;
    entries.push({
      id: lut.id,
      name: lut.name,
      category: "color-luts",
      source: "custom",
      description: `${lut.category} custom LUT`,
      paramsSchema: { intensity: { type: "range", min: 0, max: 1, default: 1 } },
      filePath,
    });
    payLoads[filePath] = { kind: "color-lut", ...lut, source: "custom" };
  }

  return { entries, payLoads };
}

function buildStageEntries(): {
  entries: TemplateManifestEntry[];
  payLoads: Record<string, unknown>;
} {
  const entries: TemplateManifestEntry[] = [];
  const payLoads: Record<string, unknown> = {};
  const builtinIds = new Set<string>();

  for (const st of DEFAULT_STAGE_PRESETS) {
    if (builtinIds.has(st.id)) continue;
    builtinIds.add(st.id);
    const filePath = `stages/builtin/${sanitizeSegment(st.id)}.json`;
    entries.push({
      id: st.id,
      name: st.name,
      category: "stages",
      source: "builtin",
      description: st.description || "",
      paramsSchema: {
        slots: { type: "array", count: st.slots.length },
        category: { type: "string", default: st.category },
      },
      filePath,
    });
    payLoads[filePath] = { kind: "stage-preset", ...st, source: "builtin" };
  }

  for (const st of getCustomStagePresets()) {
    if (builtinIds.has(st.id)) continue;
    const filePath = `stages/custom/${sanitizeSegment(st.id)}.json`;
    entries.push({
      id: st.id,
      name: st.name,
      category: "stages",
      source: "custom",
      description: st.description || "",
      paramsSchema: {
        slots: { type: "array", count: st.slots.length },
        category: { type: "string", default: st.category },
      },
      filePath,
    });
    payLoads[filePath] = { kind: "stage-preset", ...st, source: "custom" };
  }

  return { entries, payLoads };
}

export interface CategoryBuildResult {
  entries: TemplateManifestEntry[];
  payLoads: Record<string, unknown>;
}

export interface TemplateImportContext {
  entry: TemplateManifestEntry;
  templateJson: unknown;
}

/**
 * Visitor interface over template categories so export, import/validation,
 * built-in ID collection, and future schema upgrades/DTS generation share
 * one typed traversal without scattered category if/else chains.
 */
export interface TemplateCategoryVisitor<R, C = void> {
  visitEffects(ctx: C): R;
  visitMotion(ctx: C): R;
  visitCaptions(ctx: C): R;
  visitTextAnimations(ctx: C): R;
  visitColorLuts(ctx: C): R;
  visitStages(ctx: C): R;
}

export interface TemplateCategoryNode {
  readonly category: TemplateCategory;
  accept<R, C>(visitor: TemplateCategoryVisitor<R, C>, ctx: C): R;
}

export const TEMPLATE_CATEGORY_NODES: readonly TemplateCategoryNode[] = [
  { category: "effects", accept: (v, c) => v.visitEffects(c) },
  { category: "motion", accept: (v, c) => v.visitMotion(c) },
  { category: "captions", accept: (v, c) => v.visitCaptions(c) },
  { category: "text-animations", accept: (v, c) => v.visitTextAnimations(c) },
  { category: "color-luts", accept: (v, c) => v.visitColorLuts(c) },
  { category: "stages", accept: (v, c) => v.visitStages(c) },
];

const CATEGORY_NODE_MAP = new Map<TemplateCategory, TemplateCategoryNode>(
  TEMPLATE_CATEGORY_NODES.map((node) => [node.category, node])
);

export function visitTemplateCategory<R, C>(
  category: TemplateCategory,
  visitor: TemplateCategoryVisitor<R, C>,
  ctx: C
): R {
  const node = CATEGORY_NODE_MAP.get(category);
  if (!node) {
    throw new Error(`Unsupported template category: ${category}`);
  }
  return node.accept(visitor, ctx);
}

const builtinIdsVisitor: TemplateCategoryVisitor<Set<string>> = {
  visitEffects: () =>
    new Set([
      ...listVideoEffects()
        .filter((fx) => !fx.isCustom && (!fx.source || fx.source === "builtin"))
        .map((fx) => fx.id),
      ...BUILTIN_TEXT_EFFECT_TEMPLATES.map((t) => `textfx:${t.id}`),
    ]),
  visitMotion: () =>
    new Set([
      ...CAMERA_MOTION_PRESETS.map((m) => m.id),
      ...listTextMotions()
        .filter((tm) => tm.source === "builtin")
        .map((tm) => `textmotion:${tm.id}`),
    ]),
  visitCaptions: () =>
    new Set(
      listCaptionPresets()
        .filter((c) => !c.isCustom)
        .map((c) => c.id)
    ),
  visitTextAnimations: () => new Set(TEXT_ANIMATION_PRESETS.map((a) => a.id)),
  visitColorLuts: () => new Set(BUILTIN_LUTS.map((l) => l.id)),
  visitStages: () => new Set(DEFAULT_STAGE_PRESETS.map((s) => s.id)),
};

export function getBuiltinTemplateIds(): Record<TemplateCategory, Set<string>> {
  const out = {} as Record<TemplateCategory, Set<string>>;
  for (const node of TEMPLATE_CATEGORY_NODES) {
    out[node.category] = node.accept(builtinIdsVisitor, undefined);
  }
  return out;
}

const templateExportVisitor: TemplateCategoryVisitor<CategoryBuildResult> = {
  visitEffects: buildEffectsEntries,
  visitMotion: buildMotionEntries,
  visitCaptions: buildCaptionEntries,
  visitTextAnimations: buildTextAnimationEntries,
  visitColorLuts: buildColorLutEntries,
  visitStages: buildStageEntries,
};

export function buildTemplateLibrarySnapshot(nowIso = new Date().toISOString()): TemplateLibrarySnapshot {
  const categoryManifests = {} as Record<TemplateCategory, CategoryManifest>;
  const files: Record<string, string> = {};
  const rootCategories: RootTemplateManifest["categories"] = [];
  const hashParts: string[] = [];

  for (const node of TEMPLATE_CATEGORY_NODES) {
    const category = node.category;
    const { entries, payLoads } = node.accept(templateExportVisitor, undefined);
    const manifest: CategoryManifest = {
      version: 1,
      category,
      updatedAt: nowIso,
      entries,
    };
    categoryManifests[category] = manifest;
    const manifestPath = `${category}/manifest.json`;
    files[manifestPath] = JSON.stringify(manifest, null, 2);
    hashParts.push(`${manifestPath}:${JSON.stringify(entries)}`);

    for (const [relPath, payload] of Object.entries(payLoads)) {
      const serialized = JSON.stringify(payload, null, 2);
      files[relPath] = serialized;
      hashParts.push(`${relPath}:${serialized}`);
    }

    rootCategories.push({
      category,
      manifestPath,
      count: entries.length,
      customCount: entries.filter((e) => e.source === "custom").length,
    });
  }

  const rootManifest: RootTemplateManifest = {
    version: 1,
    updatedAt: nowIso,
    categories: rootCategories,
  };
  files["manifest.json"] = JSON.stringify(rootManifest, null, 2);

  return {
    rootManifest,
    categoryManifests,
    files,
    contentHash: stableHash(hashParts.join("|")),
  };
}

const CustomVideoEffectPayloadSchema = z.object({
  kind: z.literal("video-effect").optional(),
  id: z.string().min(1),
  name: z.string().min(1),
  category: z.string().optional(),
  description: z.string().optional(),
  previewFilter: z.string().optional(),
  previewGradient: z.string().optional(),
  accentColor: z.string().optional(),
  code: z.string().optional(),
  params: z.array(z.any()).optional(),
});

const CustomTextEffectPayloadSchema = z.object({
  kind: z.literal("text-effect"),
  id: z.string().min(1),
  name: z.string().min(1),
  category: z.string().optional(),
  description: z.string().optional(),
  code: z.string().min(1),
});

const CustomCaptionPayloadSchema = z.object({
  kind: z.literal("caption-preset").optional(),
  id: z.string().min(1),
  name: z.string().min(1),
  fontFamily: z.string().optional(),
  fontSize: z.number().positive().optional(),
  color: z.string().optional(),
  backgroundColor: z.string().optional(),
  position: z.enum(["top", "center", "bottom"]).optional(),
});

const CustomStagePayloadSchema = z.object({
  kind: z.literal("stage-preset").optional(),
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().optional(),
  category: z.enum(["split", "track", "basic", "creative", "custom"]).optional(),
  slots: z.array(z.record(z.string(), z.unknown())).min(1),
});

const CustomLutPayloadSchema = z.object({
  kind: z.literal("color-lut").optional(),
  id: z.string().min(1),
  name: z.string().min(1),
  category: z.string().optional(),
  description: z.string().optional(),
  previewFilterCss: z.string().optional(),
  cubeData: z.string().optional(),
});

const templateImportVisitor: TemplateCategoryVisitor<boolean, TemplateImportContext> = {
  visitEffects: ({ entry, templateJson }) => {
    const asText = CustomTextEffectPayloadSchema.safeParse(templateJson);
    if (asText.success) {
      registerCustomTextEffect({
        id: asText.data.id,
        name: asText.data.name,
        category: asText.data.category || "custom",
        code: asText.data.code,
      });
      return true;
    }
    const asVideo = CustomVideoEffectPayloadSchema.safeParse(templateJson);
    if (!asVideo.success) {
      throw new Error("Invalid video/text effect template payload");
    }
    registerCustomVideoEffect({
      id: asVideo.data.id,
      name: asVideo.data.name,
      category: (asVideo.data.category as VideoEffectCategory) || "custom",
      description: asVideo.data.description || entry.description,
      previewFilter: asVideo.data.previewFilter || "contrast(1.05)",
      accentColor: asVideo.data.accentColor,
      code: asVideo.data.code,
      params: asVideo.data.params,
      source: "user",
    });
    return true;
  },
  visitMotion: ({ templateJson }) => {
    const raw = templateJson as Record<string, unknown>;
    if (typeof raw?.id !== "string" || typeof raw?.name !== "string") {
      throw new Error("Invalid motion preset payload");
    }
    registerCustomMotionPreset(raw as unknown as CustomAiMotionPreset);
    return true;
  },
  visitCaptions: ({ entry, templateJson }) => {
    const parsed = CustomCaptionPayloadSchema.safeParse(templateJson);
    if (!parsed.success) throw new Error("Invalid caption preset payload");
    registerCustomCaptionPreset({
      id: parsed.data.id as CaptionStyleId,
      name: parsed.data.name,
      description: entry.description,
      fontFamily: parsed.data.fontFamily,
      fontSize: parsed.data.fontSize,
      color: parsed.data.color,
      backgroundColor: parsed.data.backgroundColor,
      position: parsed.data.position,
      source: "user",
    });
    return true;
  },
  visitTextAnimations: () => false,
  visitColorLuts: ({ entry, templateJson }) => {
    const parsed = CustomLutPayloadSchema.safeParse(templateJson);
    if (!parsed.success) throw new Error("Invalid LUT preset payload");
    saveProjectLut({
      id: parsed.data.id,
      name: parsed.data.name,
      category: (parsed.data.category as LutItem["category"]) || "Film",
      description: parsed.data.description || entry.description || "Custom LUT",
      previewFilterCss: parsed.data.previewFilterCss,
      cubeData: parsed.data.cubeData,
    });
    return true;
  },
  visitStages: ({ entry, templateJson }) => {
    const parsed = CustomStagePayloadSchema.safeParse(templateJson);
    if (!parsed.success) throw new Error("Invalid stage preset payload");
    saveCustomStagePreset({
      id: parsed.data.id,
      name: parsed.data.name,
      description: parsed.data.description || entry.description,
      category: parsed.data.category || "custom",
      slotCount: parsed.data.slots.length,
      slots: parsed.data.slots as unknown as StageSlot[],
      isCustom: true,
    });
    return true;
  },
};

export async function reloadTemplateLibraryFromStorage(
  storage: TemplateStorageAdapter,
  previouslyLoadedCustomIds: Set<string> = new Set()
): Promise<TemplateReloadResult> {
  const errors: TemplateReloadIssue[] = [];
  let importedCount = 0;
  let skippedCount = 0;
  const builtinIds = getBuiltinTemplateIds();
  const seenCustomIds = new Set<string>();
  const hashParts: string[] = [];

  for (const category of TEMPLATE_CATEGORIES) {
    const manifestPath = `${category}/manifest.json`;
    const rawManifest = await storage.readText(manifestPath);
    if (!rawManifest) continue;

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawManifest);
    } catch (err) {
      errors.push({
        category,
        filePath: manifestPath,
        code: "MALFORMED_JSON",
        message: `Malformed JSON in ${manifestPath}: ${err instanceof Error ? err.message : String(err)}`,
      });
      continue;
    }

    const parsedManifest = CategoryManifestSchema.safeParse(parsedJson);
    if (!parsedManifest.success) {
      errors.push({
        category,
        filePath: manifestPath,
        code: "INVALID_MANIFEST",
        message: `Invalid manifest schema in ${manifestPath}`,
      });
      continue;
    }

    hashParts.push(`${manifestPath}:${JSON.stringify(parsedManifest.data.entries)}`);
    const seenIdsInCategory = new Set<string>();

    for (const entry of parsedManifest.data.entries) {
      if (seenIdsInCategory.has(entry.id)) {
        skippedCount += 1;
        errors.push({
          category,
          id: entry.id,
          code: "DUPLICATE_ID",
          message: `Duplicate template id "${entry.id}" in ${category}`,
        });
        continue;
      }
      seenIdsInCategory.add(entry.id);

      if (entry.source === "builtin") {
        continue;
      }

      if (builtinIds[category].has(entry.id)) {
        skippedCount += 1;
        errors.push({
          category,
          id: entry.id,
          filePath: entry.filePath,
          code: "BUILTIN_OVERWRITE_BLOCKED",
          message: `Blocked custom template "${entry.id}" from overwriting built-in ${category} preset.`,
        });
        continue;
      }

      const rawTemplate = await storage.readText(entry.filePath);
      if (!rawTemplate) {
        skippedCount += 1;
        errors.push({
          category,
          id: entry.id,
          filePath: entry.filePath,
          code: "MISSING_FILE",
          message: `Template file missing: ${entry.filePath}`,
        });
        continue;
      }

      let templateJson: unknown;
      try {
        templateJson = JSON.parse(rawTemplate);
      } catch (err) {
        skippedCount += 1;
        errors.push({
          category,
          id: entry.id,
          filePath: entry.filePath,
          code: "MALFORMED_JSON",
          message: `Malformed JSON in ${entry.filePath}: ${err instanceof Error ? err.message : String(err)}`,
        });
        continue;
      }

      hashParts.push(`${entry.filePath}:${rawTemplate}`);

      try {
        const imported = visitTemplateCategory(category, templateImportVisitor, {
          entry,
          templateJson,
        });
        if (imported) {
          seenCustomIds.add(`${category}:${entry.id}`);
          importedCount += 1;
        }
      } catch (err) {
        skippedCount += 1;
        errors.push({
          category,
          id: entry.id,
          filePath: entry.filePath,
          code: "INVALID_TEMPLATE",
          message: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }

  const deletedCustomIds: string[] = [];
  for (const prevId of previouslyLoadedCustomIds) {
    if (!seenCustomIds.has(prevId)) {
      deletedCustomIds.push(prevId);
    }
  }
  previouslyLoadedCustomIds.clear();
  for (const id of seenCustomIds) {
    previouslyLoadedCustomIds.add(id);
  }

  return {
    importedCount,
    skippedCount,
    deletedCustomIds,
    errors,
    contentHash: stableHash(hashParts.join("|")),
  };
}

/**
 * Coordinates debounced Loupe -> Library exports and deduplicated Library -> Loupe reloads
 * so external CLI edits appear immediately without infinite sync loops.
 */
export interface UnknownTemplateRef {
  clipId: string;
  clipName: string;
  category: TemplateCategory;
  presetId: string;
}

/**
 * Validates that clip preset references from external `timeline.tsx` edits
 * exist in Loupe's registered Templates Library (builtin or user-approved custom).
 */
export function findUnknownTemplateReferences(
  clips: ReadonlyArray<{
    id: string;
    name: string;
    stagePresetId?: string;
    effectConfig?: { effectId?: string; code?: string; paramsSchema?: unknown[] };
    colorGrade?: { lutName?: string };
    motionTransition?: { presetId?: string; in?: string; out?: string; code?: string; paramsSchema?: unknown[] };
  }>
): UnknownTemplateRef[] {
  const snap = buildTemplateLibrarySnapshot();
  const knownByCat: Record<TemplateCategory, Set<string>> = {
    effects: new Set(snap.categoryManifests.effects.entries.map((e) => e.id)),
    motion: new Set(snap.categoryManifests.motion.entries.map((e) => e.id)),
    captions: new Set(snap.categoryManifests.captions.entries.map((e) => e.id)),
    "text-animations": new Set(snap.categoryManifests["text-animations"].entries.map((e) => e.id)),
    "color-luts": new Set(snap.categoryManifests["color-luts"].entries.map((e) => e.id)),
    stages: new Set(snap.categoryManifests.stages.entries.map((e) => e.id)),
  };

  const unknown: UnknownTemplateRef[] = [];
  for (const c of clips) {
    const isCustomInlineEffect =
      Boolean(c.effectConfig?.code) ||
      Boolean(c.effectConfig?.paramsSchema?.length) ||
      Boolean(c.effectConfig?.effectId?.startsWith("custom_"));
    if (
      c.effectConfig?.effectId &&
      !isCustomInlineEffect &&
      !knownByCat.effects.has(c.effectConfig.effectId)
    ) {
      unknown.push({
        clipId: c.id,
        clipName: c.name,
        category: "effects",
        presetId: c.effectConfig.effectId,
      });
    }
    if (c.stagePresetId && !knownByCat.stages.has(c.stagePresetId)) {
      unknown.push({
        clipId: c.id,
        clipName: c.name,
        category: "stages",
        presetId: c.stagePresetId,
      });
    }
    if (c.colorGrade?.lutName && !knownByCat["color-luts"].has(c.colorGrade.lutName)) {
      unknown.push({
        clipId: c.id,
        clipName: c.name,
        category: "color-luts",
        presetId: c.colorGrade.lutName,
      });
    }
    const isCustomInlineMotion =
      Boolean(c.motionTransition?.code) ||
      Boolean(c.motionTransition?.paramsSchema?.length);
    const motionIds = [
      c.motionTransition?.presetId,
      c.motionTransition?.in,
      c.motionTransition?.out,
    ].filter((id): id is string => Boolean(id));
    for (const mid of motionIds) {
      if (!isCustomInlineMotion && !mid.startsWith("custom_") && !knownByCat.motion.has(mid)) {
        unknown.push({
          clipId: c.id,
          clipName: c.name,
          category: "motion",
          presetId: mid,
        });
      }
    }
  }
  return unknown;
}

export class TemplateLibrarySyncController {
  private lastExportHash: string | null = null;
  private lastImportHash: string | null = null;
  private loadedCustomIds = new Set<string>();
  private exportTimer: ReturnType<typeof setTimeout> | null = null;
  private inFlight = false;

  constructor(private readonly storage: TemplateStorageAdapter) {}

  async exportNow(): Promise<TemplateLibrarySnapshot> {
    const snapshot = buildTemplateLibrarySnapshot();
    if (snapshot.contentHash === this.lastExportHash) {
      return snapshot;
    }
    this.lastExportHash = snapshot.contentHash;
    for (const [relPath, content] of Object.entries(snapshot.files)) {
      await this.storage.writeText(relPath, content);
    }
    this.lastImportHash = snapshot.contentHash;
    return snapshot;
  }

  scheduleExport(delayMs = 300): void {
    if (this.exportTimer) clearTimeout(this.exportTimer);
    this.exportTimer = setTimeout(() => {
      this.exportTimer = null;
      void this.exportNow();
    }, delayMs);
  }

  async syncFromStorage(): Promise<TemplateReloadResult | null> {
    if (this.inFlight) return null;
    this.inFlight = true;
    try {
      const res = await reloadTemplateLibraryFromStorage(this.storage, this.loadedCustomIds);
      if (res.contentHash === this.lastImportHash || res.contentHash === this.lastExportHash) {
        return null;
      }
      this.lastImportHash = res.contentHash;
      return res;
    } finally {
      this.inFlight = false;
    }
  }

  dispose(): void {
    if (this.exportTimer) {
      clearTimeout(this.exportTimer);
      this.exportTimer = null;
    }
  }
}
