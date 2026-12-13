import { describe, expect, it } from "vitest";
import {
  computeRgbaFrameRmse,
  createElementOp,
  flattenComposition,
  generateShapeSvg,
  generateTextSvg,
  hashRenderPayload,
  type CompositionElement,
  type CreativeElement,
  type GroupElement,
  type ImageElement,
  type ShapeElement,
  type TextElement,
  type VideoElement,
} from "../elements";

describe("M11 Composition Export Flattening & Render Parity", () => {
  it("flattens nested groups and compositions with world transforms, opacity, enabled state, and z-order", () => {
    let els: CreativeElement[] = [];
    els = createElementOp<CompositionElement>(els, "composition", {
      id: "comp",
      start: 0,
      duration: 10,
      layer: 0,
      opacity: 0.8,
      transform: { x: 20, y: 10, scaleX: 2, scaleY: 2, rotation: 0, anchorX: 0.5, anchorY: 0.5 },
    }).elements;
    els = createElementOp<GroupElement>(els, "group", {
      id: "grp",
      parentId: "comp",
      start: 0,
      duration: 8,
      layer: 1,
      opacity: 0.5,
      transform: { x: 5, y: -5, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 0.5, anchorY: 0.5 },
    }).elements;
    els = createElementOp<ShapeElement>(els, "shape", {
      id: "rect",
      parentId: "grp",
      shapeKind: "rectangle",
      width: 240,
      height: 120,
      fill: "#6366f1",
      stroke: "#ffffff",
      strokeWidth: 4,
      cornerRadius: 12,
      start: 1,
      duration: 4,
      layer: 2,
      opacity: 1,
      transform: { x: 10, y: 15, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 0.5, anchorY: 0.5 },
    }).elements;
    els = createElementOp<TextElement>(els, "text", {
      id: "txt",
      parentId: "grp",
      text: "Title <100%> & More",
      start: 1.5,
      duration: 3,
      layer: 3,
      color: "#ffeedd",
      fontSize: 56,
    }).elements;
    els = createElementOp<ShapeElement>(els, "shape", {
      id: "disabled-shape",
      parentId: "grp",
      enabled: false,
      start: 0,
      duration: 5,
      layer: 4,
    }).elements;

    const plan = flattenComposition(els, { width: 1920, height: 1080, fps: 30 });
    expect(plan.valid).toBe(true);
    expect(plan.skippedDisabledIds).toEqual(["disabled-shape"]);
    expect(plan.visualLayers.map((l) => l.id)).toEqual(["rect", "txt"]);
    expect(plan.totalDuration).toBe(5);

    const rectLayer = plan.visualLayers[0];
    expect(rectLayer.opacity).toBeCloseTo(0.4); // 0.8 * 0.5 * 1.0
    expect(rectLayer.worldTransform.x).toBe(50); // 20 + 2*5 + 2*10
    expect(rectLayer.worldTransform.y).toBe(30); // 10 + 2*(-5) + 2*15
    expect(rectLayer.svgMarkup).toContain("<rect");
    expect(plan.visualLayers[1].svgMarkup).toContain("&lt;100%&gt; &amp; More");
  });

  it("rejects circular hierarchies, missing assets, and unsupported elements explicitly", () => {
    let els: CreativeElement[] = [];
    els = createElementOp<VideoElement>(els, "video", {
      id: "vid-no-src",
      start: 0,
      duration: 5,
    }).elements;
    els = createElementOp<ImageElement>(els, "image", {
      id: "img-missing",
      src: "/nonexistent/img.png",
      start: 0,
      duration: 5,
    }).elements;
    els = createElementOp<ShapeElement>(els, "shape", {
      id: "poly",
      shapeKind: "polygon",
      start: 0,
      duration: 5,
    }).elements;

    const plan = flattenComposition(els, {
      width: 1920,
      height: 1080,
      fps: 30,
      mediaExists: () => false,
    });

    expect(plan.valid).toBe(false);
    expect(plan.missingAssets.map((m) => m.elementId)).toEqual(["img-missing", "vid-no-src"]);
    expect(plan.unsupportedElements.map((u) => u.elementId)).toEqual(["poly"]);

    // Circular hierarchy error
    const badCycle: CreativeElement[] = [
      { ...els[0], id: "g1", type: "group", childIds: ["g2"], parentId: "g2" } as GroupElement,
      { ...els[0], id: "g2", type: "group", childIds: ["g1"], parentId: "g1" } as GroupElement,
    ];
    const cyclePlan = flattenComposition(badCycle, { width: 1280, height: 720, fps: 24 });
    expect(cyclePlan.valid).toBe(false);
    expect(cyclePlan.errors.some((e) => e.includes("Circular"))).toBe(true);
  });

  it("produces deterministic content hashes and safe XML SVG escaping", () => {
    const h1 = hashRenderPayload({ shape: "rect", fill: "#ff0000", w: 100 });
    const h2 = hashRenderPayload({ shape: "rect", fill: "#ff0000", w: 100 });
    const h3 = hashRenderPayload({ shape: "rect", fill: "#00ff00", w: 100 });
    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);

    let els: CreativeElement[] = [];
    const circle = createElementOp<ShapeElement>(els, "shape", {
      id: "c",
      shapeKind: "ellipse",
      width: 120,
      height: 120,
      fill: "#06b6d4",
      stroke: "#000000",
      strokeWidth: 3,
    }).elements[0] as ShapeElement;
    const svg = generateShapeSvg(circle);
    expect(svg).toContain("<ellipse");

    const txt = createElementOp<TextElement>(els, "text", {
      id: "t",
      text: `A&B <C> "D" 'E'`,
    }).elements[0] as TextElement;
    const textSvg = generateTextSvg(txt, 1920, 1080);
    expect(textSvg).toContain("A&amp;B &lt;C&gt; &quot;D&quot; &apos;E&apos;");
  });

  it("verifies RGBA frame comparison parity tolerance and flattening performance up to 100 elements", () => {
    const a = new Uint8Array([255, 0, 0, 255, 0, 255, 0, 255]);
    const bSame = new Uint8Array([255, 0, 0, 255, 0, 255, 0, 255]);
    const bNear = new Uint8Array([252, 2, 1, 255, 2, 253, 0, 255]);
    const bFar = new Uint8Array([0, 0, 255, 255, 255, 0, 0, 255]);

    expect(computeRgbaFrameRmse(a, bSame)).toBe(0);
    expect(computeRgbaFrameRmse(a, bNear)).toBeLessThan(0.02);
    expect(computeRgbaFrameRmse(a, bFar)).toBeGreaterThan(0.5);

    let els: CreativeElement[] = [];
    for (let i = 0; i < 100; i += 1) {
      els = createElementOp<ShapeElement>(els, "shape", {
        id: `s-${i}`,
        shapeKind: i % 2 === 0 ? "rectangle" : "ellipse",
        layer: i,
        start: 0,
        duration: 5,
      }).elements;
    }

    const t0 = performance.now();
    const plan = flattenComposition(els, { width: 1920, height: 1080, fps: 60 });
    const elapsedMs = performance.now() - t0;
    expect(plan.valid).toBe(true);
    expect(plan.visualLayers).toHaveLength(100);
    expect(elapsedMs).toBeLessThan(200);
  });
});
