// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import {
  TEMPLATE_CATEGORIES,
  TemplateLibrarySyncController,
  buildTemplateLibrarySnapshot,
  reloadTemplateLibraryFromStorage,
  visitTemplateCategory,
  type TemplateCategoryVisitor,
  type TemplateStorageAdapter,
} from "../library/template-library";
import { listVideoEffects } from "../video-effects-registry";
import { listCaptionPresets } from "../caption-presets-registry";

function createMemoryStorage(initial: Record<string, string> = {}): TemplateStorageAdapter & {
  files: Record<string, string>;
} {
  const files: Record<string, string> = { ...initial };
  return {
    files,
    async readText(relPath: string) {
      return relPath in files ? files[relPath] : null;
    },
    async writeText(relPath: string, content: string) {
      files[relPath] = content;
    },
  };
}

describe("TemplateLibrary (Phase 1)", () => {
  beforeEach(() => {
    if (typeof localStorage !== "undefined") {
      localStorage.clear();
    }
  });

  it("exports all 6 categorized manifests and root manifest.json", () => {
    const snap = buildTemplateLibrarySnapshot("2026-12-09T00:00:00.000Z");
    expect(snap.rootManifest.version).toBe(1);
    expect(snap.rootManifest.categories.map((c) => c.category)).toEqual([...TEMPLATE_CATEGORIES]);
    expect(snap.files["manifest.json"]).toBeTruthy();

    for (const cat of TEMPLATE_CATEGORIES) {
      const catManifest = snap.categoryManifests[cat];
      expect(catManifest.entries.length).toBeGreaterThan(0);
      expect(snap.files[`${cat}/manifest.json`]).toBeTruthy();
      const first = catManifest.entries[0];
      expect(snap.files[first.filePath]).toBeTruthy();
    }
  });

  it("dispatches cleanly across all 6 categories via Visitor pattern", () => {
    const visited: string[] = [];
    const visitor: TemplateCategoryVisitor<string> = {
      visitEffects: () => "effects",
      visitMotion: () => "motion",
      visitCaptions: () => "captions",
      visitTextAnimations: () => "text-animations",
      visitColorLuts: () => "color-luts",
      visitStages: () => "stages",
    };

    for (const cat of TEMPLATE_CATEGORIES) {
      visited.push(visitTemplateCategory(cat, visitor, undefined));
    }
    expect(visited).toEqual([...TEMPLATE_CATEGORIES]);
  });

  it("imports valid custom templates created externally into live registries", async () => {
    const storage = createMemoryStorage();
    const controller = new TemplateLibrarySyncController(storage);
    await controller.exportNow();

    const fxManifest = JSON.parse(storage.files["effects/manifest.json"]);
    fxManifest.entries.push({
      id: "custom_cli_prism",
      name: "CLI Prism Glow",
      category: "effects",
      source: "custom",
      description: "Added by external CLI",
      paramsSchema: { amount: { type: "range", min: 0, max: 1, default: 0.6 } },
      filePath: "effects/custom/custom_cli_prism.json",
    });
    storage.files["effects/manifest.json"] = JSON.stringify(fxManifest, null, 2);
    storage.files["effects/custom/custom_cli_prism.json"] = JSON.stringify({
      kind: "video-effect",
      id: "custom_cli_prism",
      name: "CLI Prism Glow",
      category: "custom",
      previewFilter: "saturate(1.4) contrast(1.1)",
    });

    const capManifest = JSON.parse(storage.files["captions/manifest.json"]);
    capManifest.entries.push({
      id: "custom_cli_neon_cap",
      name: "CLI Neon Cap",
      category: "captions",
      source: "custom",
      description: "Custom caption preset",
      paramsSchema: {},
      filePath: "captions/custom/custom_cli_neon_cap.json",
    });
    storage.files["captions/manifest.json"] = JSON.stringify(capManifest, null, 2);
    storage.files["captions/custom/custom_cli_neon_cap.json"] = JSON.stringify({
      kind: "caption-preset",
      id: "custom_cli_neon_cap",
      name: "CLI Neon Cap",
      fontSize: 44,
      color: "#00ffcc",
      position: "bottom",
    });

    const reloadRes = await controller.syncFromStorage();
    expect(reloadRes).not.toBeNull();
    expect(reloadRes!.importedCount).toBe(2);
    expect(reloadRes!.errors).toEqual([]);
    expect(listVideoEffects().some((fx) => fx.id === "custom_cli_prism")).toBe(true);
    expect(listCaptionPresets().some((c) => String(c.id) === "custom_cli_neon_cap")).toBe(true);

    // Deduplicated second poll returns null (no loop)
    const secondPoll = await controller.syncFromStorage();
    expect(secondPoll).toBeNull();
  });

  it("blocks custom templates from overwriting built-in presets and handles malformed/missing/duplicate files safely", async () => {
    const storage = createMemoryStorage({
      "effects/manifest.json": JSON.stringify({
        version: 1,
        category: "effects",
        updatedAt: "2026-12-09T00:00:00.000Z",
        entries: [
          {
            id: "vfx_halation",
            name: "Hijack Halation",
            category: "effects",
            source: "custom",
            description: "Attempted overwrite",
            paramsSchema: {},
            filePath: "effects/custom/vfx_halation.json",
          },
          {
            id: "dup_fx",
            name: "Dup 1",
            category: "effects",
            source: "custom",
            description: "",
            paramsSchema: {},
            filePath: "effects/custom/missing.json",
          },
          {
            id: "dup_fx",
            name: "Dup 2",
            category: "effects",
            source: "custom",
            description: "",
            paramsSchema: {},
            filePath: "effects/custom/missing.json",
          },
        ],
      }),
      "captions/manifest.json": "{ broken json",
    });

    const loaded = new Set<string>(["effects:deleted_custom_id"]);
    const res = await reloadTemplateLibraryFromStorage(storage, loaded);

    expect(res.importedCount).toBe(0);
    expect(res.deletedCustomIds).toEqual(["effects:deleted_custom_id"]);
    expect(res.errors.map((e) => e.code)).toEqual([
      "BUILTIN_OVERWRITE_BLOCKED",
      "MISSING_FILE",
      "DUPLICATE_ID",
      "MALFORMED_JSON",
    ]);
  });
});
