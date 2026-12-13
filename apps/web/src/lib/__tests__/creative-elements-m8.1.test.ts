import { describe, expect, it } from "vitest";
import {
  buildPreviewRenderPlan,
  createDefaultElementRegistry,
  CURRENT_PROJECT_SCHEMA_VERSION,
  deleteElementWithHierarchy,
  deserializeProject,
  elementsToTimelineClips,
  groupElements,
  orderElements,
  reparentElement,
  serializeProject,
  timelineClipsToElements,
  traverseComposition,
  ungroupElement,
  validateHierarchy,
  validateRenderCompatibility,
  type CompositionElement,
  type GroupElement,
  type ShapeElement,
  type TextElement,
} from "../elements";
import { buildProjectContext } from "../intelligence/project-context";
import type { ResourceRegistry } from "../intelligence/resource-registry";
import { getSavedProjects } from "../project-store";
import { defaultClipTransform, type TimelineClip } from "../../types/editor";

describe("M8.1 Creative Architecture Integration & Regression Hardening", () => {
  describe("1. Timeline Round-Trip Integrity", () => {
    it("preserves all TimelineClip fields, transforms, effects, audio, stage, and extra metadata", () => {
      const baseTransform = defaultClipTransform();
      baseTransform.position = { x: 120, y: -45 };
      baseTransform.scale = { x: 1.5, y: 1.5 };
      baseTransform.rotation = 12;
      baseTransform.opacity = 0.85;
      baseTransform.mirror = { horizontal: true, vertical: false };
      baseTransform.crop = { top: 5, right: 10, bottom: 5, left: 10 };

      const fixtures = [
        {
          id: "vid-1",
          name: "A-Roll",
          start: 1.25,
          duration: 8.5,
          trackId: "v1",
          color: "#3b82f6",
          type: "video",
          url: "blob:vid-1",
          filePath: "/media/aroll.mp4",
          thumbnailUrl: "blob:thumb-1",
          offline: false,
          offset: 2.0,
          sourceIn: 2.0,
          sourceOut: 10.5,
          timelineIn: 1.25,
          timelineOut: 9.75,
          speed: 1.25,
          volume: 0.8,
          reverse: true,
          cornerRadius: 16,
          linkedClipId: "aud-1",
          muted: false,
          transform: baseTransform,
          colorGrade: { exposure: 0.4, contrast: 15, presetName: "Cinematic" },
          customPluginTag: "preserve-me",
        },
        {
          id: "aud-1",
          name: "Dialogue",
          start: 1.25,
          duration: 8.5,
          trackId: "a1",
          color: "#10b981",
          type: "audio",
          filePath: "/media/aroll.wav",
          sourceIn: 2.0,
          volume: 0.9,
          muted: true,
          linkedClipId: "vid-1",
          waveform: [0.1, 0.5, 0.8, 0.2],
        },
        {
          id: "txt-1",
          name: "Lower Third",
          start: 2.0,
          duration: 3.0,
          trackId: "v2",
          color: "#f59e0b",
          type: "text",
          textOverlay: {
            text: "Loupe Studio",
            fontSize: 42,
            color: "#ffffff",
            position: "bottom-left",
          },
        },
        {
          id: "stg-1",
          name: "Split Stage",
          start: 0,
          duration: 5.0,
          trackId: "v3",
          color: "#8b5cf6",
          type: "stage",
          stagePresetId: "split-2",
          stagePresetName: "2-Up Split",
          stageSlots: [
            {
              slotId: "slot-1",
              label: "Left",
              rect: { x: 0, y: 0, width: 50, height: 100 },
            },
          ],
        },
      ] as unknown as TimelineClip[];

      const elements = timelineClipsToElements(fixtures);
      const roundTripped = elementsToTimelineClips(elements);

      expect(roundTripped).toHaveLength(4);
      const [rtVid, rtAud, rtTxt, rtStg] = roundTripped as Array<
        TimelineClip & { customPluginTag?: string }
      >;

      expect(rtVid.id).toBe("vid-1");
      expect(rtVid.start).toBe(1.25);
      expect(rtVid.duration).toBe(8.5);
      expect(rtVid.sourceOut).toBe(10.5);
      expect(rtVid.timelineOut).toBe(9.75);
      expect(rtVid.reverse).toBe(true);
      expect(rtVid.cornerRadius).toBe(16);
      expect(rtVid.linkedClipId).toBe("aud-1");
      expect(rtVid.thumbnailUrl).toBe("blob:thumb-1");
      expect(rtVid.transform?.opacity).toBe(0.85);
      expect(rtVid.transform?.position).toEqual({ x: 120, y: -45 });
      expect(rtVid.transform?.mirror).toEqual({ horizontal: true, vertical: false });
      expect(rtVid.colorGrade?.presetName).toBe("Cinematic");
      expect(rtVid.customPluginTag).toBe("preserve-me");

      expect(rtAud.waveform).toEqual([0.1, 0.5, 0.8, 0.2]);
      expect(rtAud.muted).toBe(true);
      expect(rtAud.linkedClipId).toBe("vid-1");

      expect(rtTxt.textOverlay?.position).toBe("bottom-left");
      expect(rtTxt.textOverlay?.text).toBe("Loupe Studio");

      expect(rtStg.stagePresetId).toBe("split-2");
      expect(rtStg.stageSlots).toHaveLength(1);
    });
  });

  describe("2. Deep Composition Hierarchy, Reparenting & Deletion", () => {
    it("handles 3-level nesting, world transforms, reparenting, cycle rejection, and parent deletion", () => {
      const registry = createDefaultElementRegistry();
      const comp = registry.create<CompositionElement>("composition", {
        id: "comp",
        start: 0,
        duration: 10,
        layer: 0,
        opacity: 0.5,
        transform: { x: 10, y: 20, scaleX: 2, scaleY: 2, rotation: 0, anchorX: 0.5, anchorY: 0.5 },
      });
      const outerGrp = registry.create<GroupElement>("group", {
        id: "grp-outer",
        parentId: "comp",
        layer: 1,
        opacity: 0.5,
        transform: { x: 5, y: 5, scaleX: 1, scaleY: 1, rotation: 10, anchorX: 0.5, anchorY: 0.5 },
        childIds: ["grp-inner"],
      });
      const innerGrp = registry.create<GroupElement>("group", {
        id: "grp-inner",
        parentId: "grp-outer",
        layer: 2,
        opacity: 0.8,
        enabled: true,
        childIds: ["leaf-shape"],
      });
      const leafShape = registry.create<ShapeElement>("shape", {
        id: "leaf-shape",
        parentId: "grp-inner",
        layer: 3,
        opacity: 1,
        transform: { x: 4, y: 6, scaleX: 1, scaleY: 1, rotation: 5, anchorX: 0.5, anchorY: 0.5 },
      });

      const tree = [comp, outerGrp, innerGrp, leafShape];
      expect(validateHierarchy(tree, registry)).toEqual([]);

      const nodes = traverseComposition(tree);
      const leafNode = nodes.find((n) => n.element.id === "leaf-shape")!;
      expect(leafNode.depth).toBe(3);
      expect(leafNode.effectiveOpacity).toBeCloseTo(0.2);
      expect(leafNode.worldTransform.x).toBe(28); // 10 + 5*2 + 4*2
      expect(leafNode.worldTransform.rotation).toBe(15);

      // Cycle prevention on reparent
      expect(() => reparentElement(tree, "comp", "grp-inner", registry)).toThrow(/circular/i);

      // Valid reparent to comp
      const reparented = reparentElement(tree, "leaf-shape", "comp", registry);
      expect(reparented.find((e) => e.id === "leaf-shape")?.parentId).toBe("comp");
      expect((reparented.find((e) => e.id === "grp-inner") as GroupElement).childIds).not.toContain(
        "leaf-shape"
      );

      // Promote deletion of grp-outer
      const promoted = deleteElementWithHierarchy(tree, "grp-outer", "promote");
      expect(promoted.find((e) => e.id === "grp-outer")).toBeUndefined();
      expect(promoted.find((e) => e.id === "grp-inner")?.parentId).toBe("comp");

      // Cascade deletion of grp-outer
      const cascaded = deleteElementWithHierarchy(tree, "grp-outer", "cascade");
      expect(cascaded.map((e) => e.id)).toEqual(["comp"]);

      // Grouping + ungrouping + ordering stability
      const grouped = groupElements([comp, leafShape], ["leaf-shape"], {
        id: "grp-new",
        parentId: "comp",
      });
      expect(orderElements(grouped).map((e) => e.id)).toEqual(["comp", "grp-new", "leaf-shape"]);
      const ungrouped = ungroupElement(grouped, "grp-new");
      expect(ungrouped.find((e) => e.id === "leaf-shape")?.parentId).toBe("comp");
    });
  });

  describe("3. Serialization, Corrupted Data & Non-Destructive Migration", () => {
    it("handles corrupted payloads and preserves original storage on failed migration", () => {
      expect(() => deserializeProject(null)).toThrow();
      expect(() => deserializeProject("corrupted")).toThrow();

      const corruptedElements = {
        schemaVersion: 2,
        id: "proj-corrupt",
        clips: [],
        elements: [null, 42, { id: "ok-1", type: "shape", start: 0, duration: 3 }],
      };
      const result = deserializeProject(corruptedElements);
      expect(result.errors).toHaveLength(2);
      expect(result.project.elements).toHaveLength(1);
      expect(result.project.name).toBe("Untitled Project");

      // Preserve raw localStorage project when migration reports errors
      const brokenStored = {
        id: "legacy-broken",
        name: "Keep Me Intact",
        aspectRatio: "16:9",
        clips: [],
        elements: [{ id: "bad-el", type: "video", start: -5, duration: 0 }],
        uploadedMedia: [],
        duration: 10,
        createdAt: "2026-01-01",
        updatedAt: "2026-01-01",
        location: "Local",
      };
      const prevStorage = globalThis.localStorage;
      const store = new Map<string, string>([
        ["ai_editor_projects_v2", JSON.stringify([brokenStored])],
      ]);
      Object.defineProperty(globalThis, "localStorage", {
        configurable: true,
        value: {
          getItem: (k: string) => store.get(k) ?? null,
          setItem: (k: string, v: string) => store.set(k, v),
          removeItem: (k: string) => store.delete(k),
        },
      });
      try {
        const loaded = getSavedProjects();
        expect(loaded).toHaveLength(1);
        expect(loaded[0].schemaVersion).toBeUndefined();
        expect(loaded[0].name).toBe("Keep Me Intact");
      } finally {
        Object.defineProperty(globalThis, "localStorage", {
          configurable: true,
          value: prevStorage,
        });
      }

      const v2 = serializeProject(
        {
          id: "p2",
          name: "V2",
          aspectRatio: "16:9",
          clips: [],
          uploadedMedia: [],
          duration: 5,
          createdAt: "2026-01-01",
          updatedAt: "2026-01-01",
          location: "Local",
        },
        result.project.elements
      );
      expect(v2.schemaVersion).toBe(CURRENT_PROJECT_SCHEMA_VERSION);
      expect(deserializeProject(v2).errors).toHaveLength(0);
    });
  });

  describe("4. Actual Renderer & Export Parity", () => {
    it("reports export compatibility matching actual crates/media/src/export.rs capabilities", () => {
      const registry = createDefaultElementRegistry();
      const elements = [
        registry.create("video", { id: "v1", start: 0, duration: 5 }),
        registry.create("audio", { id: "a1", start: 0, duration: 5 }),
        registry.create<TextElement>("text", { id: "t1", start: 0, duration: 5, text: "Hi" }),
        registry.create("image", { id: "i1", start: 0, duration: 5 }),
        registry.create("shape", { id: "s1", start: 0, duration: 5 }),
        registry.create("effect", { id: "e1", start: 0, duration: 5 }),
        registry.create("group", { id: "g1", start: 0, duration: 5 }),
        registry.create("composition", { id: "c1", start: 0, duration: 5 }),
        registry.create("custom", { id: "cu1", start: 0, duration: 5 }),
      ];

      const preview = buildPreviewRenderPlan(elements, 1.0);
      // 7 leaf elements (group and composition are containers)
      expect(preview).toHaveLength(7);

      const exportReport = validateRenderCompatibility(elements, "export", registry);
      expect(exportReport.compatible).toBe(false);
      expect(exportReport.supportedIds).toEqual(["v1", "a1", "t1", "i1", "s1", "g1", "c1"]);
      expect(exportReport.unsupported.map((u) => u.elementId)).toEqual(["e1", "cu1"]);
    });
  });

  describe("6. AI ProjectContext Edge Cases", () => {
    const mockRegistry = { getAll: () => [] } as unknown as ResourceRegistry;

    it("handles empty projects, missing media, and large mixed projects compactly", () => {
      const emptyCtx = buildProjectContext({
        timelineVersion: 1,
        aspectRatio: "16:9",
        totalDuration: 0,
        currentTime: 0,
        clips: [],
        elements: [],
        registry: mockRegistry,
      });
      expect(emptyCtx.elementsSummary).toBeUndefined();
      expect(emptyCtx.totalClipCount).toBe(0);

      const registry = createDefaultElementRegistry();
      const largeElements = Array.from({ length: 200 }, (_, i) =>
        registry.create(i % 4 === 0 ? "effect" : i % 4 === 1 ? "group" : "video", {
          id: `el-${i}`,
          start: i * 0.5,
          duration: 1,
        })
      );
      const missingMediaClip: TimelineClip = {
        id: "missing-1",
        name: "Offline Clip",
        start: 0,
        duration: 3,
        trackId: "v1",
        color: "#000",
        type: "video",
      };

      const largeCtx = buildProjectContext({
        timelineVersion: 2,
        aspectRatio: "16:9",
        totalDuration: 100,
        currentTime: 10,
        clips: [missingMediaClip],
        elements: largeElements,
        registry: mockRegistry,
      });

      expect(largeCtx.clips[0].metadataStatus).toBe("unavailable");
      expect(largeCtx.elementsSummary?.totalElements).toBe(200);
      expect(largeCtx.elementsSummary?.countsByType).toEqual({
        effect: 50,
        group: 50,
        video: 100,
      });
      expect(largeCtx.elementsSummary?.containerCount).toBe(50);
      expect(largeCtx.elementsSummary?.exportUnsupportedTypes).toEqual(["effect"]);
    });
  });
});
