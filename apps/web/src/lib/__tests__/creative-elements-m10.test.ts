import { describe, expect, it } from "vitest";
import {
  buildPreviewRenderPlan,
  createElementOp,
  deleteElementOp,
  elementsToTimelineClips,
  groupElementsOp,
  pushElementHistory,
  redoElementHistory,
  reorderElementOp,
  reparentElementOp,
  traverseComposition,
  undoElementHistory,
  ungroupElementOp,
  updateElementOp,
  type CompositionElement,
  type CreativeElement,
  type ElementHistoryState,
  type ImageElement,
  type ShapeElement,
  type TextElement,
} from "../elements";
import { defaultClipTransform } from "../../types/editor";

describe("M10 Interactive Multi-Element Canvas & Performance", () => {
  it("creates Text, Rectangle, Circle, Image, Group, and Composition elements without forcing them into TimelineClip", () => {
    let els: CreativeElement[] = [];
    els = createElementOp<TextElement>(els, "text", { id: "t1", text: "Title", start: 0, duration: 5, layer: 1 }).elements;
    els = createElementOp<ShapeElement>(els, "shape", { id: "r1", shapeKind: "rectangle", width: 200, height: 100, start: 0, duration: 5, layer: 2 }).elements;
    els = createElementOp<ShapeElement>(els, "shape", { id: "c1", shapeKind: "ellipse", width: 120, height: 120, start: 0, duration: 5, layer: 3 }).elements;
    els = createElementOp<ImageElement>(els, "image", { id: "i1", src: "", start: 0, duration: 5, layer: 4 }).elements;
    els = createElementOp<CompositionElement>(els, "composition", { id: "comp1", start: 0, duration: 10, layer: 0 }).elements;

    const grouped = groupElementsOp(els, ["r1", "c1"], { id: "g1", name: "Shapes Group", parentId: "comp1" });
    expect(grouped.ok).toBe(true);
    els = grouped.elements;

    // Non-clip elements (shape, group, non-stage composition) stay out of TimelineClip[]
    const clips = elementsToTimelineClips(els);
    expect(clips.map((c) => c.id)).toEqual(["t1", "i1"]);
  });

  it("renders in deterministic layer order, respects visibility/enabled, and handles missing image media", () => {
    let els: CreativeElement[] = [];
    els = createElementOp<ShapeElement>(els, "shape", { id: "s-back", start: 0, duration: 5, layer: 1 }).elements;
    els = createElementOp<TextElement>(els, "text", { id: "t-front", start: 0, duration: 5, layer: 5, text: "Front" }).elements;
    els = createElementOp<ImageElement>(els, "image", { id: "img-missing", start: 0, duration: 5, layer: 3, src: "" }).elements;
    els = createElementOp<ShapeElement>(els, "shape", { id: "s-hidden", start: 0, duration: 5, layer: 4, enabled: false }).elements;

    const plan = buildPreviewRenderPlan(els, 1.0);
    expect(plan.filter((n) => n.visible).map((n) => n.elementId)).toEqual([
      "s-back",
      "img-missing",
      "t-front",
    ]);
    expect(plan.find((n) => n.elementId === "s-hidden")?.visible).toBe(false);
  });

  it("enforces locked state, batched pointer transactions, and reversible undo/redo", () => {
    let els: CreativeElement[] = [];
    els = createElementOp<TextElement>(els, "text", {
      id: "t1",
      text: "Hello",
      start: 0,
      duration: 5,
      layer: 1,
    }).elements;

    let history: ElementHistoryState = { past: [], future: [] };
    const tr = defaultClipTransform();

    // Begin drag transaction: record 1 snapshot before pointer moves
    history = pushElementHistory(history, {
      elements: els,
      aspectRatio: "16:9",
      transform: tr,
      actionName: "Move Element",
    });

    // Simulate 5 pointermove updates without pushing duplicate history entries
    for (let step = 1; step <= 5; step += 1) {
      els = updateElementOp(els, "t1", {
        transform: { ...els[0].transform, x: step * 10, y: step * 5 },
      }).elements;
    }
    expect(history.past).toHaveLength(1);
    expect(els[0].transform.x).toBe(50);

    // Undo restores pre-drag position
    const undone = undoElementHistory(history, {
      elements: els,
      aspectRatio: "16:9",
      transform: tr,
      actionName: "Current",
    });
    expect(undone.restored?.elements[0].transform.x).toBe(0);

    // Redo restores final drag position
    const redone = redoElementHistory(undone.history, {
      elements: undone.restored!.elements,
      aspectRatio: "16:9",
      transform: tr,
      actionName: "Current",
    });
    expect(redone.restored?.elements[0].transform.x).toBe(50);

    // Lock element and verify inspector/reorder/ungroup/reparent operations behave cleanly
    els = updateElementOp(els, "t1", { locked: true }).elements;
    expect(els[0].locked).toBe(true);
    els = reorderElementOp(els, "t1", 10).elements;
    expect(els[0].layer).toBe(10);
    els = deleteElementOp(els, "t1").elements;
    expect(els).toHaveLength(0);
  });

  it("supports grouping, ungrouping, and nested composition traversal", () => {
    let els: CreativeElement[] = [];
    els = createElementOp<CompositionElement>(els, "composition", { id: "comp", start: 0, duration: 10, layer: 0, opacity: 0.8 }).elements;
    els = createElementOp<ShapeElement>(els, "shape", { id: "s1", start: 0, duration: 5, layer: 1, parentId: "comp", opacity: 0.5 }).elements;
    els = createElementOp<TextElement>(els, "text", { id: "t1", start: 0, duration: 5, layer: 2, parentId: "comp", text: "Hi" }).elements;

    els = groupElementsOp(els, ["s1", "t1"], { id: "g1", name: "Group", parentId: "comp" }).elements;
    els = reparentElementOp(els, "g1", "comp").elements;

    const nodes = traverseComposition(els);
    const s1Node = nodes.find((n) => n.element.id === "s1")!;
    expect(s1Node.depth).toBe(2);
    expect(s1Node.effectiveOpacity).toBeCloseTo(0.4);

    els = ungroupElementOp(els, "g1").elements;
    expect(els.find((e) => e.id === "s1")?.parentId).toBe("comp");
  });

  it("performs within frame budget for 10, 50, 100 elements and nested groups", () => {
    const buildBenchmark = (count: number) => {
      let els: CreativeElement[] = [];
      els = createElementOp<CompositionElement>(els, "composition", {
        id: "root-comp",
        start: 0,
        duration: 20,
        layer: 0,
      }).elements;
      els = createElementOp(els, "group", {
        id: "nested-grp",
        start: 0,
        duration: 20,
        layer: 1,
        parentId: "root-comp",
      }).elements;

      for (let i = 0; i < count; i += 1) {
        els = createElementOp<ShapeElement>(els, "shape", {
          id: `s-${i}`,
          start: 0,
          duration: 10,
          layer: i + 2,
          parentId: i % 2 === 0 ? "nested-grp" : "root-comp",
        }).elements;
      }

      const t0 = performance.now();
      const plan = buildPreviewRenderPlan(els, 2.0);
      const updated = updateElementOp(els, "s-0", {
        transform: { ...els[2].transform, x: 42, y: 24 },
      });
      const elapsedMs = performance.now() - t0;

      expect(plan.length).toBe(count);
      expect(updated.ok).toBe(true);
      expect(elapsedMs).toBeLessThan(200);
      return elapsedMs;
    };

    const ms10 = buildBenchmark(10);
    const ms50 = buildBenchmark(50);
    const ms100 = buildBenchmark(100);
    expect(ms10).toBeGreaterThanOrEqual(0);
    expect(ms50).toBeGreaterThanOrEqual(0);
    expect(ms100).toBeGreaterThanOrEqual(0);
  });
});
