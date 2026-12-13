import { describe, expect, it } from "vitest";
import {
  createElementOp,
  flattenComposition,
  traverseComposition,
  type CompositionElement,
  type CreativeElement,
  type GroupElement,
  type ShapeElement,
  type TextElement,
} from "../elements";

describe("M11.1 Timing, Hierarchy & Rotation Hardening", () => {
  it("resolves child timing relative to nested composition windows and clips overflow", () => {
    let els: CreativeElement[] = [];
    // Parent comp active at [5s .. 9s] (duration 4s), rotated +15 deg
    els = createElementOp<CompositionElement>(els, "composition", {
      id: "subcomp",
      start: 5,
      duration: 4,
      layer: 0,
      transform: { x: 10, y: 20, scaleX: 1, scaleY: 1, rotation: 15, anchorX: 0.5, anchorY: 0.5 },
    }).elements;

    // Child starts at local t=1 (global t=6) with duration 5 -> clipped to [6 .. 9] => duration 3s
    els = createElementOp<ShapeElement>(els, "shape", {
      id: "child-clamped",
      parentId: "subcomp",
      start: 1,
      duration: 5,
      layer: 1,
      transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: -45, anchorX: 0.5, anchorY: 0.5 },
    }).elements;

    // Child starts completely past parent end (local t=6 -> global t=11 > 9) -> out of range
    els = createElementOp<TextElement>(els, "text", {
      id: "child-outside",
      parentId: "subcomp",
      start: 6,
      duration: 2,
      layer: 2,
      text: "Outside",
    }).elements;

    const plan = flattenComposition(els, { width: 1280, height: 720, fps: 30 });
    expect(plan.valid).toBe(true);
    expect(plan.skippedOutOfRangeIds).toEqual(["child-outside"]);
    expect(plan.visualLayers).toHaveLength(1);
    expect(plan.visualLayers[0].start).toBe(6);
    expect(plan.visualLayers[0].duration).toBe(3);
    // Rotation composes parent (+15) + child (-45) = -30
    expect(plan.visualLayers[0].worldTransform.rotation).toBe(-30);
  });

  it("propagates disabled parent, zero-opacity parent, and z-order across nested containers", () => {
    let els: CreativeElement[] = [];
    els = createElementOp<GroupElement>(els, "group", {
      id: "g-disabled",
      enabled: false,
      start: 0,
      duration: 5,
      layer: 0,
    }).elements;
    els = createElementOp<ShapeElement>(els, "shape", {
      id: "s-in-disabled",
      parentId: "g-disabled",
      start: 0,
      duration: 5,
      layer: 1,
    }).elements;

    els = createElementOp<GroupElement>(els, "group", {
      id: "g-zero",
      opacity: 0,
      start: 0,
      duration: 5,
      layer: 2,
    }).elements;
    els = createElementOp<TextElement>(els, "text", {
      id: "t-in-zero",
      parentId: "g-zero",
      start: 0,
      duration: 5,
      layer: 3,
      text: "Invisible",
    }).elements;

    els = createElementOp<ShapeElement>(els, "shape", {
      id: "s-visible-top",
      start: 0,
      duration: 5,
      layer: 10,
    }).elements;
    els = createElementOp<ShapeElement>(els, "shape", {
      id: "s-visible-bottom",
      start: 0,
      duration: 5,
      layer: 1,
    }).elements;

    const plan = flattenComposition(els, { width: 1920, height: 1080, fps: 30 });
    expect(plan.skippedDisabledIds).toEqual(
      expect.arrayContaining(["g-disabled", "s-in-disabled", "g-zero", "t-in-zero"])
    );
    expect(plan.visualLayers.map((l) => l.id)).toEqual(["s-visible-bottom", "s-visible-top"]);

    const nodes = traverseComposition(els);
    expect(nodes.find((n) => n.element.id === "t-in-zero")?.effectiveOpacity).toBe(0);
  });
});
