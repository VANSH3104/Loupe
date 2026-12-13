import { describe, expect, it } from "vitest";
import {
  buildPreviewRenderPlan,
  createDefaultElementRegistry,
  CURRENT_PROJECT_SCHEMA_VERSION,
  deserializeProject,
  ElementTypeRegistry,
  elementsToTimelineClips,
  groupElements,
  orderElements,
  serializeProject,
  timelineClipsToElements,
  traverseComposition,
  ungroupElement,
  validateHierarchy,
  validateRenderCompatibility,
  wouldCreateCycle,
  type CompositionElement,
  type ElementLifecycleEvent,
  type GroupElement,
  type ShapeElement,
  type TextElement,
  type VideoElement,
} from "../elements";
import { buildProjectContext } from "../intelligence/project-context";
import type { ResourceRegistry } from "../intelligence/resource-registry";
import type { TimelineClip } from "../../types/editor";

describe("M8 Creative Element Model & Composition Architecture", () => {
  it("creates and validates all 9 core element types with distinct capabilities", () => {
    const registry = createDefaultElementRegistry();
    expect(registry.listTypes()).toEqual(
      expect.arrayContaining([
        "video",
        "audio",
        "text",
        "shape",
        "image",
        "effect",
        "group",
        "composition",
        "custom",
      ])
    );

    const elements = [
      registry.create("video", { id: "v1", start: 0, duration: 5 }),
      registry.create("audio", { id: "a1", start: 0, duration: 5 }),
      registry.create("text", { id: "t1", start: 1, duration: 3, text: "Hello Loupe" }),
      registry.create("shape", { id: "s1", start: 0, duration: 4, shapeKind: "rectangle", width: 320, height: 180 }),
      registry.create("image", { id: "i1", start: 2, duration: 3 }),
      registry.create("effect", { id: "e1", start: 0, duration: 5, effectKind: "color-grade" }),
      registry.create("group", { id: "g1", start: 0, duration: 5, childIds: [] }),
      registry.create("composition", { id: "c1", start: 0, duration: 10, width: 1920, height: 1080 }),
      registry.create("custom", { id: "cu1", start: 0, duration: 2, customKind: "lottie", payload: { loop: true } }),
    ];

    for (const el of elements) {
      const res = registry.validate(el);
      expect(res.valid, `Element ${el.id} (${el.type}) should be valid`).toBe(true);
    }

    expect(registry.getCapabilities("group").canHaveChildren).toBe(true);
    expect(registry.getCapabilities("composition").canHaveChildren).toBe(true);
    expect(registry.getCapabilities("video").canHaveChildren).toBe(false);
    expect(registry.getCapabilities("effect").exportSupported).toBe(false);
    expect(registry.getCapabilities("video").exportSupported).toBe(true);
    expect(registry.getCapabilities("shape").exportSupported).toBe(true);
  });

  it("rejects invalid element properties", () => {
    const registry = createDefaultElementRegistry();
    const badText = registry.create<TextElement>("text", {
      id: "bad-text",
      start: -1,
      duration: 0,
      opacity: 1.5,
      fontSize: -10,
    });

    const validation = registry.validate(badText);
    expect(validation.valid).toBe(false);
    const fields = validation.issues.map((i) => i.field);
    expect(fields).toEqual(expect.arrayContaining(["start", "duration", "opacity", "fontSize"]));
  });

  it("duplicates elements cleanly and emits lifecycle events", () => {
    const registry = createDefaultElementRegistry();
    const events: ElementLifecycleEvent[] = [];
    const unsubscribe = registry.onLifecycle((e) => events.push(e));

    const shape = registry.create<ShapeElement>("shape", {
      id: "s1",
      name: "Badge",
      start: 2,
      duration: 4,
      fill: "#ff0000",
    });
    const updated = registry.update(shape, { opacity: 0.75 });
    const clone = registry.duplicate(updated, "s1-copy", 3);
    registry.notifyDeleted("s1");
    unsubscribe();

    expect(clone.id).toBe("s1-copy");
    expect(clone.start).toBe(5);
    expect(clone.opacity).toBe(0.75);
    expect(clone.fill).toBe("#ff0000");
    expect(events.map((e) => e.type)).toEqual(["created", "updated", "duplicated", "deleted"]);
  });

  it("supports registering a new element type via ElementTypeRegistry without modifying core types", () => {
    const registry = createDefaultElementRegistry();
    registry.register({
      type: "particle-emitter",
      capabilities: {
        canHaveChildren: false,
        hasVisualOutput: true,
        hasAudioOutput: false,
        supportsTrim: false,
        supportsTransform: true,
        supportsOpacity: true,
        supportsEffects: false,
        supportsAnimation: true,
        previewSupported: true,
        exportSupported: false,
      },
      createDefault: (overrides) =>
        ({
          id: overrides.id,
          type: "particle-emitter",
          name: overrides.name ?? "Particles",
          enabled: true,
          locked: false,
          start: overrides.start ?? 0,
          duration: overrides.duration ?? 5,
          layer: overrides.layer ?? 0,
          parentId: overrides.parentId ?? null,
          transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 0.5, anchorY: 0.5 },
          opacity: 1,
          effects: [],
          animation: {},
          rawType: "particle-emitter",
          rawPayload: {},
        }) as ReturnType<ElementTypeRegistry["deserialize"]>,
      validate: () => [],
      duplicate: (el, newId, offset = 0) => ({ ...el, id: newId, start: el.start + offset }),
      serialize: (el) => ({ ...el }),
      deserialize: (raw) => raw as unknown as ReturnType<ElementTypeRegistry["deserialize"]>,
    });

    expect(registry.has("particle-emitter")).toBe(true);
    const created = registry.create("particle-emitter", { id: "p1", duration: 3 });
    expect(created.type).toBe("particle-emitter");
  });

  it("groups, ungroups, traverses nested compositions, and composes transforms/opacity", () => {
    const registry = createDefaultElementRegistry();
    const comp = registry.create<CompositionElement>("composition", {
      id: "comp1",
      start: 0,
      duration: 10,
      layer: 0,
      opacity: 0.8,
      transform: { x: 100, y: 50, scaleX: 2, scaleY: 2, rotation: 0, anchorX: 0.5, anchorY: 0.5 },
    });
    const rect = registry.create<ShapeElement>("shape", {
      id: "rect1",
      start: 0,
      duration: 5,
      layer: 1,
      parentId: "comp1",
      opacity: 0.5,
      transform: { x: 10, y: 20, scaleX: 1, scaleY: 1, rotation: 15, anchorX: 0.5, anchorY: 0.5 },
    });
    const label = registry.create<TextElement>("text", {
      id: "txt1",
      start: 1,
      duration: 4,
      layer: 2,
      parentId: "comp1",
    });

    const grouped = groupElements([comp, rect, label], ["rect1", "txt1"], {
      id: "grp1",
      name: "Card Group",
      parentId: "comp1",
    });
    expect(validateHierarchy(grouped, registry)).toEqual([]);

    const nodes = traverseComposition(grouped);
    const rectNode = nodes.find((n) => n.element.id === "rect1")!;
    expect(rectNode.depth).toBe(2);
    expect(rectNode.effectiveOpacity).toBeCloseTo(0.4);
    expect(rectNode.worldTransform.x).toBe(120);
    expect(rectNode.worldTransform.y).toBe(90);

    const ungrouped = ungroupElement(grouped, "grp1");
    expect(ungrouped.find((e) => e.id === "grp1")).toBeUndefined();
    expect(ungrouped.find((e) => e.id === "rect1")?.parentId).toBe("comp1");
  });

  it("detects circular references, missing parents, and non-container parents", () => {
    const registry = createDefaultElementRegistry();
    const g1 = registry.create<GroupElement>("group", { id: "g1", parentId: "g2" });
    const g2 = registry.create<GroupElement>("group", { id: "g2", parentId: "g1" });
    const v1 = registry.create<VideoElement>("video", { id: "v1" });
    const t1 = registry.create<TextElement>("text", { id: "t1", parentId: "v1" });
    const orphan = registry.create<ShapeElement>("shape", { id: "s-orphan", parentId: "missing" });

    expect(wouldCreateCycle([g1, g2], "g1", "g2")).toBe(true);
    const issues = validateHierarchy([g1, g2, v1, t1, orphan], registry);
    expect(issues.some((i) => i.message.includes("Circular"))).toBe(true);
    expect(issues.some((i) => i.message.includes("cannot have child elements"))).toBe(true);
    expect(issues.some((i) => i.message.includes("does not exist"))).toBe(true);
  });

  it("orders elements deterministically by layer, start, and id", () => {
    const registry = createDefaultElementRegistry();
    const a = registry.create("text", { id: "b", layer: 2, start: 0 });
    const b = registry.create("shape", { id: "a", layer: 1, start: 3 });
    const c = registry.create("video", { id: "c", layer: 1, start: 1 });

    expect(orderElements([a, b, c]).map((e) => e.id)).toEqual(["c", "b", "a"].map((id) =>
      id === "b" ? "a" : id === "a" ? "b" : "c"
    ));
    // Layer 1 start 1 (c), Layer 1 start 3 (a), Layer 2 start 0 (b)
    expect(orderElements([a, b, c]).map((e) => e.id)).toEqual(["c", "a", "b"]);
  });

  it("separates preview rendering and accurately reports FFmpeg export compatibility", () => {
    const registry = createDefaultElementRegistry();
    const video = registry.create<VideoElement>("video", { id: "v1", start: 0, duration: 5, layer: 0 });
    const shape = registry.create<ShapeElement>("shape", { id: "s1", start: 1, duration: 3, layer: 1 });
    const text = registry.create<TextElement>("text", { id: "t1", start: 2, duration: 4, layer: 2 });

    const previewAt15 = buildPreviewRenderPlan([video, shape, text], 1.5);
    expect(previewAt15.map((n) => n.elementId)).toEqual(["v1", "s1"]);
    expect(previewAt15[1].backend).toBe("css_svg");

    const effect = registry.create("effect", { id: "e1", start: 0, duration: 5, effectKind: "color-grade" });
    const exportReport = validateRenderCompatibility([video, shape, text, effect], "export", registry);
    expect(exportReport.compatible).toBe(false);
    expect(exportReport.supportedIds).toEqual(["v1", "s1", "t1"]);
    expect(exportReport.unsupported.map((u) => u.elementId)).toEqual(["e1"]);
  });

  it("converts bidirectionally between TimelineClip[] and CreativeElement[] without forcing shapes/groups into clips", () => {
    const clips: TimelineClip[] = [
      {
        id: "clip-v1",
        name: "Intro",
        start: 0,
        duration: 6,
        trackId: "v1",
        color: "#3b82f6",
        type: "video",
        filePath: "/tmp/intro.mp4",
        speed: 1.5,
      },
      {
        id: "clip-t1",
        name: "Title",
        start: 1,
        duration: 3,
        trackId: "v2",
        color: "#10b981",
        type: "text",
        textOverlay: { text: "Loupe", fontSize: 64, color: "#ffffff" },
      },
    ];

    const elements = timelineClipsToElements(clips);
    expect(elements).toHaveLength(2);
    expect(elements[0].type).toBe("video");
    expect((elements[0] as VideoElement).playbackRate).toBe(1.5);
    expect((elements[1] as TextElement).text).toBe("Loupe");

    const registry = createDefaultElementRegistry();
    const shape = registry.create("shape", { id: "shape-only", start: 0, duration: 2 });
    const roundTrippedClips = elementsToTimelineClips([...elements, shape]);
    expect(roundTrippedClips).toHaveLength(2);
    expect(roundTrippedClips[0].id).toBe("clip-v1");
    expect(roundTrippedClips[1].textOverlay?.text).toBe("Loupe");
  });

  it("migrates legacy v1 StudioProject payloads, preserves unknown elements, and reports invalid serialized data", () => {
    const legacyV1 = {
      id: "proj-1",
      name: "Legacy Edit",
      aspectRatio: "16:9",
      clips: [
        {
          id: "c1",
          name: "Clip 1",
          start: 0,
          duration: 4,
          trackId: "v1",
          color: "#000",
          type: "video",
        },
      ],
      uploadedMedia: [],
      duration: 4,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      location: "Local",
    };

    const migrated = deserializeProject(legacyV1);
    expect(migrated.migratedFromVersion).toBe(1);
    expect(migrated.project.schemaVersion).toBe(CURRENT_PROJECT_SCHEMA_VERSION);
    expect(migrated.project.elements).toHaveLength(1);
    expect(migrated.project.elements[0].type).toBe("video");
    expect(migrated.errors).toHaveLength(0);

    const serialized = serializeProject(migrated.project, migrated.project.elements);
    expect(serialized.schemaVersion).toBe(2);

    // Unknown future element + invalid duration element
    const futurePayload = {
      ...serialized,
      elements: [
        ...serialized.elements,
        { id: "future-1", type: "3d-gaussian-splat", name: "Splat", start: 0, duration: 5 },
        { id: "broken-1", type: "shape", name: "Bad", start: 0, duration: -2 },
      ],
    };

    const loaded = deserializeProject(futurePayload);
    expect(loaded.project.elements.some((e) => e.id === "future-1")).toBe(true);
    expect(loaded.warnings.some((w) => w.includes("3d-gaussian-splat"))).toBe(true);
    expect(loaded.errors.some((err) => err.includes("broken-1"))).toBe(true);
  });

  it("summarizes CreativeElements in ProjectContext for AI awareness", () => {
    const registry = createDefaultElementRegistry();
    const elements = [
      registry.create("video", { id: "v1" }),
      registry.create("effect", { id: "e1" }),
      registry.create("custom", { id: "cu1" }),
      registry.create("group", { id: "g1" }),
    ];

    const ctx = buildProjectContext({
      timelineVersion: 1,
      aspectRatio: "16:9",
      totalDuration: 10,
      currentTime: 0,
      clips: [],
      elements,
      registry: { getAll: () => [] } as unknown as ResourceRegistry,
    });

    expect(ctx.elementsSummary).toBeDefined();
    expect(ctx.elementsSummary?.totalElements).toBe(4);
    expect(ctx.elementsSummary?.countsByType).toEqual({ video: 1, effect: 1, custom: 1, group: 1 });
    expect(ctx.elementsSummary?.containerCount).toBe(1);
    expect(ctx.elementsSummary?.exportUnsupportedTypes).toEqual(["effect", "custom"]);
  });
});
