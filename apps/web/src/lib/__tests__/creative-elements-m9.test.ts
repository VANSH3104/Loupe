import { describe, expect, it } from "vitest";
import {
  applyTimelineClipUpdater,
  createElementOp,
  deleteElementOp,
  deserializeProject,
  duplicateElementOp,
  enableElementOp,
  groupElementsOp,
  lockElementOp,
  pushElementHistory,
  redoElementHistory,
  reorderElementOp,
  reparentElementOp,
  runElementTransaction,
  serializeProject,
  undoElementHistory,
  ungroupElementOp,
  updateElementOp,
  validateRenderCompatibility,
  type CreativeElement,
  type ElementHistoryState,
  type GroupElement,
  type ShapeElement,
  type VideoElement,
} from "../elements";
import { executeAiEditorPrompt } from "../ai-service";
import { defaultClipTransform, type TimelineClip } from "../../types/editor";

describe("M9 Unified Creative Editor State & Element Integration", () => {
  it("performs immutable CRUD, lock, enable, and reorder operations on authoritative CreativeElement[]", () => {
    let elements: CreativeElement[] = [];

    const c1 = createElementOp<VideoElement>(elements, "video", {
      id: "v1",
      name: "Clip A",
      start: 0,
      duration: 5,
      layer: 0,
    });
    expect(c1.ok).toBe(true);
    elements = c1.elements;

    const c2 = createElementOp<ShapeElement>(elements, "shape", {
      id: "s1",
      name: "Badge",
      start: 1,
      duration: 3,
      layer: 2,
    });
    expect(c2.ok).toBe(true);
    elements = c2.elements;

    const prevRef = elements;
    const upd = updateElementOp<ShapeElement>(elements, "s1", { fill: "#22c55e" });
    expect(upd.ok).toBe(true);
    expect(upd.elements).not.toBe(prevRef);
    expect((upd.elements.find((e) => e.id === "s1") as ShapeElement).fill).toBe("#22c55e");
    elements = upd.elements;

    const locked = lockElementOp(elements, "s1", true);
    expect(locked.elements.find((e) => e.id === "s1")?.locked).toBe(true);

    const disabled = enableElementOp(locked.elements, "s1", false);
    expect(disabled.elements.find((e) => e.id === "s1")?.enabled).toBe(false);

    const reordered = reorderElementOp(disabled.elements, "s1", -1);
    expect(reordered.elements.map((e) => e.id)).toEqual(["s1", "v1"]);

    const dup = duplicateElementOp(reordered.elements, "v1", "v1-copy", 5);
    expect(dup.ok).toBe(true);
    expect(dup.elements.find((e) => e.id === "v1-copy")?.start).toBe(5);

    const del = deleteElementOp(dup.elements, "v1-copy");
    expect(del.ok).toBe(true);
    expect(del.elements.find((e) => e.id === "v1-copy")).toBeUndefined();
  });

  it("rolls back invalid transactions without partially mutating state", () => {
    const initial = createElementOp<VideoElement>([], "video", {
      id: "v1",
      start: 0,
      duration: 5,
    }).elements;

    // Duplicate ID rejected
    const dupId = createElementOp(initial, "shape", { id: "v1" });
    expect(dupId.ok).toBe(false);
    expect(dupId.elements).toBe(initial);

    // Invalid duration rejected
    const badDur = updateElementOp(initial, "v1", { duration: -3 });
    expect(badDur.ok).toBe(false);
    expect(badDur.elements).toBe(initial);
    expect(badDur.elements[0].duration).toBe(5);

    // Multi-step transaction rollback on error
    const tx = runElementTransaction(initial, (els) => {
      els[0] = { ...els[0], name: "Mutated" };
      throw new Error("Simulated failure");
    });
    expect(tx.ok).toBe(false);
    expect(tx.elements[0].name).toBe("video-v1");
  });

  it("supports reversible grouping, ungrouping, reparenting, and duplicate-free undo/redo", () => {
    let elements: CreativeElement[] = [];
    elements = createElementOp(elements, "shape", { id: "s1", start: 0, duration: 4, layer: 1 }).elements;
    elements = createElementOp(elements, "text", { id: "t1", start: 0, duration: 4, layer: 2 }).elements;
    elements = createElementOp(elements, "composition", { id: "comp1", start: 0, duration: 10, layer: 0 }).elements;

    let history: ElementHistoryState = { past: [], future: [] };
    const baseTransform = defaultClipTransform();

    // Record before grouping
    history = pushElementHistory(history, {
      elements,
      aspectRatio: "16:9",
      transform: baseTransform,
      actionName: "Group Elements",
    });
    // Duplicate push of identical state is ignored
    const deduped = pushElementHistory(history, {
      elements,
      aspectRatio: "16:9",
      transform: baseTransform,
      actionName: "Group Elements",
    });
    expect(deduped.past).toHaveLength(1);

    const grouped = groupElementsOp(elements, ["s1", "t1"], { id: "grp1", name: "Card" });
    expect(grouped.ok).toBe(true);
    elements = grouped.elements;
    expect(elements.find((e) => e.id === "s1")?.parentId).toBe("grp1");

    // Reparent group into composition
    history = pushElementHistory(history, {
      elements,
      aspectRatio: "16:9",
      transform: baseTransform,
      actionName: "Reparent Group",
    });
    const reparented = reparentElementOp(elements, "grp1", "comp1");
    expect(reparented.ok).toBe(true);
    elements = reparented.elements;
    expect(elements.find((e) => e.id === "grp1")?.parentId).toBe("comp1");

    // Undo reparent
    const undo1 = undoElementHistory(history, {
      elements,
      aspectRatio: "16:9",
      transform: baseTransform,
      actionName: "Current",
    });
    expect(undo1.restored).not.toBeNull();
    elements = undo1.restored!.elements;
    history = undo1.history;
    expect(elements.find((e) => e.id === "grp1")?.parentId).toBeNull();

    // Redo reparent
    const redo1 = redoElementHistory(history, {
      elements,
      aspectRatio: "16:9",
      transform: baseTransform,
      actionName: "Current",
    });
    expect(redo1.restored).not.toBeNull();
    elements = redo1.restored!.elements;
    expect(elements.find((e) => e.id === "grp1")?.parentId).toBe("comp1");

    // Ungroup
    const ungrouped = ungroupElementOp(elements, "grp1");
    expect(ungrouped.ok).toBe(true);
    expect(ungrouped.elements.find((e) => e.id === "grp1")).toBeUndefined();
    expect(ungrouped.elements.find((e) => e.id === "s1")?.parentId).toBe("comp1");
  });

  it("applies TimelineClip[] updaters to authoritative CreativeElement[] while preserving shapes and groups", () => {
    let elements: CreativeElement[] = [];
    elements = createElementOp<VideoElement>(elements, "video", {
      id: "v1",
      name: "Main Video",
      start: 0,
      duration: 10,
      trackId: "v1",
      locked: true,
    }).elements;
    elements = createElementOp<ShapeElement>(elements, "shape", {
      id: "s1",
      name: "Overlay Shape",
      start: 2,
      duration: 4,
    }).elements;
    elements = createElementOp<GroupElement>(elements, "group", {
      id: "g1",
      name: "UI Group",
      start: 0,
      duration: 10,
    }).elements;

    // Simulate a legacy split/trim updater from editor.tsx
    const nextElements = applyTimelineClipUpdater(elements, (prevClips: TimelineClip[]) =>
      prevClips.map((c) => (c.id === "v1" ? { ...c, duration: 6 } : c))
    );

    expect(nextElements.find((e) => e.id === "v1")?.duration).toBe(6);
    expect(nextElements.find((e) => e.id === "v1")?.locked).toBe(true);
    expect(nextElements.find((e) => e.id === "s1")?.type).toBe("shape");
    expect(nextElements.find((e) => e.id === "g1")?.type).toBe("group");
  });

  it("integrates authoritative elements with AI execution, timelineVersion, and rendering boundary", async () => {
    let elements: CreativeElement[] = [];
    elements = createElementOp<VideoElement>(elements, "video", {
      id: "v1",
      name: "Intro",
      start: 0,
      duration: 8,
      trackId: "v1",
    }).elements;
    elements = createElementOp(elements, "effect", {
      id: "s1",
      name: "Adjustment LUT",
      start: 1,
      duration: 3,
    }).elements;

    const compat = validateRenderCompatibility(elements, "export");
    expect(compat.compatible).toBe(false);
    expect(compat.supportedIds).toEqual(["v1"]);
    expect(compat.unsupported[0].elementId).toBe("s1");

    const aiResp = await executeAiEditorPrompt({
      prompt: "mute video",
      clips: [
        {
          id: "v1",
          name: "Intro",
          start: 0,
          duration: 8,
          trackId: "v1",
          color: "#3b82f6",
          type: "video",
        },
      ],
      elements,
      currentTime: 2,
      selectedClipId: "v1",
      timelineVersion: 7,
    });

    expect(aiResp.timelineVersion).toBe(7);

    // Save/load round-trip preserves mixed elements
    const saved = serializeProject(
      {
        id: "m9-proj",
        name: "M9 Project",
        aspectRatio: "16:9",
        clips: [],
        uploadedMedia: [],
        duration: 8,
        createdAt: "2026-01-01",
        updatedAt: "2026-01-01",
        location: "Local",
      },
      elements
    );
    const loaded = deserializeProject(saved);
    expect(loaded.errors).toHaveLength(0);
    expect(loaded.project.elements.map((e) => e.id)).toEqual(["v1", "s1"]);
  });
});
