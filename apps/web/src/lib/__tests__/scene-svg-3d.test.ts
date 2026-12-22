import { describe, expect, it } from "vitest";
import {
  drawSvg,
  interpolateSvgTemplate,
  isSvgMarkup,
  parseSvg,
  parseSvgTransform,
} from "../scene/svg-canvas";
import {
  affineFromTriangles,
  buildPlaneMesh,
  projectPlanePoint,
  type PlaneCamera,
} from "../scene/pseudo-3d";
import {
  SvgCanvasSceneRenderer,
  Three3DSceneRenderer,
  sceneRendererRegistry,
  type SceneRenderContext,
} from "../scene/scene-renderers";
import { skillPackRegistry } from "../skills/skill-pack-registry";
import { CURRENT_SCENE_SCHEMA_VERSION } from "../scene/scene-migrations";
import type { SceneNodeConfig } from "@/types/editor";

interface Call {
  op: string;
  args: unknown[];
}

function makeRecordingCtx(): { ctx: CanvasRenderingContext2D; calls: Call[] } {
  const calls: Call[] = [];
  const state: Record<string | symbol, unknown> = {
    globalAlpha: 1,
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    font: "",
    textAlign: "left",
    lineCap: "butt",
    lineJoin: "miter",
  };
  const ctx = new Proxy(state, {
    get(target, prop) {
      if (prop in target) return target[prop];
      if (prop === "measureText") return (text: string) => ({ width: text.length * 8 });
      return (...args: unknown[]) => {
        calls.push({ op: String(prop), args });
      };
    },
    set(target, prop, value) {
      target[prop] = value;
      calls.push({ op: `set:${String(prop)}`, args: [value] });
      return true;
    },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
}

function makeCanvas(ctx: CanvasRenderingContext2D | null): HTMLCanvasElement {
  return { width: 0, height: 0, getContext: (k: string) => (k === "2d" ? ctx : null) } as unknown as HTMLCanvasElement;
}

const fakePath = (d: string) => ({ d }) as unknown as Path2D;

function baseConfig(overrides: Partial<SceneNodeConfig>): SceneNodeConfig {
  return {
    schemaVersion: CURRENT_SCENE_SCHEMA_VERSION,
    templateRef: { skillId: "t", templateId: "t", templateVersion: 1 },
    renderer: "svg-canvas",
    mode: "overlay",
    theme: { accent: "#ff00aa", text: "#ffffff", bg: "#101010" },
    blocks: [],
    props: {},
    paramsSchema: [],
    ...overrides,
  };
}

function renderCtx(canvas: HTMLCanvasElement, config: SceneNodeConfig, localTime = 1): SceneRenderContext {
  return {
    canvas,
    width: 200,
    height: 100,
    localTime,
    duration: 4,
    config,
    beats: { all: [], byBlockId: new Map() },
  };
}

describe("svg-canvas parser and rasterizer", () => {
  it("detects SVG markup", () => {
    expect(isSvgMarkup(`<svg viewBox="0 0 1 1"></svg>`)).toBe(true);
    expect(isSvgMarkup(`<?xml version="1.0"?>\n<svg></svg>`)).toBe(true);
    expect(isSvgMarkup(`ctx.fillRect(0,0,1,1)`)).toBe(false);
  });

  it("parses nested elements, self-closing tags, entities and comments", () => {
    const res = parseSvg(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><!-- c --><g id="grp" fill="red"><rect width="5" height="5"/><text x="1">A &amp; B</text></g></svg>`
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const g = res.svg.ids.get("grp");
    expect(g?.children.map((c) => c.tag)).toEqual(["rect", "text"]);
    expect(g?.children[1].text).toBe("A & B");
  });

  it("reports malformed markup instead of rendering garbage", () => {
    const res = parseSvg(`<svg><g></svg>`);
    expect(res.ok).toBe(false);
  });

  it("composes transforms in SVG order", () => {
    const m = parseSvgTransform("translate(10, 0) rotate(90)");
    // point (1, 0) -> rotate 90 -> (0, 1) -> translate -> (10, 1)
    const x = m[0] * 1 + m[2] * 0 + m[4];
    const y = m[1] * 1 + m[3] * 0 + m[5];
    expect(x).toBeCloseTo(10);
    expect(y).toBeCloseTo(1);
  });

  it("draws shapes with viewBox fitting, inherited paint, gradients and paths", () => {
    const res = parseSvg(`<svg viewBox="0 0 100 50">
      <defs><linearGradient id="g1"><stop offset="0" stop-color="#123456"/></linearGradient></defs>
      <g fill="#00ff00" opacity="0.5">
        <rect x="0" y="0" width="10" height="10"/>
        <circle cx="5" cy="5" r="2" fill="url(#g1)"/>
      </g>
      <path d="M0 0 L10 10" fill="none" stroke="#0000ff" stroke-width="2"/>
      <text x="1" y="2" font-size="12" text-anchor="middle" style="fill:#abcdef">Hi</text>
    </svg>`);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const { ctx, calls } = makeRecordingCtx();
    const drawn = drawSvg(ctx, res.svg, { width: 200, height: 100, createPath: fakePath });
    expect(drawn).toBe(4);
    expect(calls.find((c) => c.op === "scale")?.args).toEqual([2, 2]);
    const fills = calls.filter((c) => c.op === "set:fillStyle").map((c) => c.args[0]);
    expect(fills).toEqual(["#00ff00", "#123456", "#abcdef"]);
    const alphas = calls.filter((c) => c.op === "set:globalAlpha").map((c) => c.args[0]);
    expect(alphas[0]).toBeCloseTo(0.5);
    const strokePath = calls.find((c) => c.op === "stroke");
    expect(strokePath?.args[0]).toEqual({ d: "M0 0 L10 10" });
    expect(calls.find((c) => c.op === "fillText")?.args).toEqual(["Hi", 1, 2]);
    expect(calls.some((c) => c.op === "set:textAlign" && c.args[0] === "center")).toBe(true);
  });

  it("interpolates {{params}} with XML escaping", () => {
    expect(interpolateSvgTemplate(`<text>{{title}}</text>`, { title: "a<b" })).toBe("<text>a&lt;b</text>");
  });

  it("renders an SVG codeOverride with theme tokens through the svg-canvas renderer", () => {
    const renderer = new SvgCanvasSceneRenderer({ createPath: fakePath });
    const { ctx, calls } = makeRecordingCtx();
    renderer.render(
      renderCtx(
        makeCanvas(ctx),
        baseConfig({ codeOverride: `<svg viewBox="0 0 200 100"><rect width="20" height="20" fill="{{themeAccent}}"/></svg>` })
      )
    );
    expect(renderer.lastError).toBeNull();
    expect(calls.some((c) => c.op === "set:fillStyle" && c.args[0] === "#ff00aa")).toBe(true);
    expect(calls.some((c) => c.op === "fill")).toBe(true);
  });

  it("surfaces SVG parse errors on the canvas", () => {
    const renderer = new SvgCanvasSceneRenderer();
    const { ctx, calls } = makeRecordingCtx();
    renderer.render(renderCtx(makeCanvas(ctx), baseConfig({ codeOverride: `<svg><g></svg>` })));
    expect(renderer.lastError).toMatch(/closing tag/);
    expect(calls.some((c) => c.op === "fillText" && String(c.args[0]).startsWith("SVG Error"))).toBe(true);
  });

  it("renders svg_markup blocks from any renderer", () => {
    const { ctx, calls } = makeRecordingCtx();
    sceneRendererRegistry.resolve("canvas-2d").render(
      renderCtx(
        makeCanvas(ctx),
        baseConfig({
          renderer: "canvas-2d",
          blocks: [
            {
              id: "s1",
              primitiveId: "svg_markup",
              props: { svg: `<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" fill="#111111"/></svg>` },
            },
          ],
        })
      )
    );
    expect(calls.some((c) => c.op === "arc")).toBe(true);
    expect(calls.some((c) => c.op === "set:fillStyle" && c.args[0] === "#111111")).toBe(true);
  });
});

describe("pseudo-3D projection", () => {
  const cam = (o: Partial<PlaneCamera> = {}): PlaneCamera => ({
    width: 1280,
    height: 720,
    fovDeg: 40,
    distance: 1,
    rotateXDeg: 0,
    rotateYDeg: 0,
    rotateZDeg: 0,
    ...o,
  });

  it("maps the plane exactly onto the frame at distance 1 with no rotation", () => {
    const tl = projectPlanePoint({ x: -640, y: -360 }, cam());
    const br = projectPlanePoint({ x: 640, y: 360 }, cam());
    expect(tl?.x).toBeCloseTo(0);
    expect(tl?.y).toBeCloseTo(0);
    expect(br?.x).toBeCloseTo(1280);
    expect(br?.y).toBeCloseTo(720);
  });

  it("foreshortens the receding edge when yawed", () => {
    const c = cam({ rotateYDeg: 30 });
    const leftTop = projectPlanePoint({ x: -640, y: -360 }, c)!;
    const leftBottom = projectPlanePoint({ x: -640, y: 360 }, c)!;
    const rightTop = projectPlanePoint({ x: 640, y: -360 }, c)!;
    const rightBottom = projectPlanePoint({ x: 640, y: 360 }, c)!;
    const leftH = leftBottom.y - leftTop.y;
    const rightH = rightBottom.y - rightTop.y;
    expect(Math.abs(leftH - rightH)).toBeGreaterThan(40);
  });

  it("pulls the plane smaller when the camera dollies out", () => {
    const br = projectPlanePoint({ x: 640, y: 360 }, cam({ distance: 2 }))!;
    expect(br.x).toBeCloseTo(640 + 320);
  });

  it("solves an affine transform that maps the source triangle onto the destination", () => {
    const src: [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }] = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 0, y: 10 },
    ];
    const dst: typeof src = [
      { x: 5, y: 7 },
      { x: 25, y: 9 },
      { x: 3, y: 30 },
    ];
    const m = affineFromTriangles(src, dst)!;
    for (let k = 0; k < 3; k++) {
      const x = m[0] * src[k].x + m[2] * src[k].y + m[4];
      const y = m[1] * src[k].x + m[3] * src[k].y + m[5];
      expect(x).toBeCloseTo(dst[k].x);
      expect(y).toBeCloseTo(dst[k].y);
    }
    expect(affineFromTriangles(src, dst)).not.toBeNull();
    expect(affineFromTriangles([src[0], src[0], src[1]], dst)).toBeNull();
  });

  it("builds 2 * n * n triangles", () => {
    expect(buildPlaneMesh(cam({ rotateYDeg: 20 }), 6)).toHaveLength(72);
  });
});

describe("Three3DSceneRenderer", () => {
  it("renders blocks into a layer and draws it as a projected plane", () => {
    const layerRec = makeRecordingCtx();
    const layer = makeCanvas(layerRec.ctx);
    const renderer = new Three3DSceneRenderer({ createCanvas: () => layer, segments: 4 });
    const target = makeRecordingCtx();
    const cfg = skillPackRegistry.instantiateSceneConfig("3d-orbit-showcase")!;
    expect(cfg.renderer).toBe("three-3d");
    renderer.render({
      canvas: makeCanvas(target.ctx),
      width: 1280,
      height: 720,
      localTime: 1.2,
      duration: 5,
      config: cfg,
      beats: { all: [], byBlockId: new Map() },
    });
    expect(layerRec.calls.some((c) => c.op === "fillText" && c.args[0] === "Studio Engine")).toBe(true);
    const draws = target.calls.filter((c) => c.op === "drawImage");
    expect(draws).toHaveLength(32);
    expect(draws.every((c) => c.args[0] === layer)).toBe(true);
  });
});
