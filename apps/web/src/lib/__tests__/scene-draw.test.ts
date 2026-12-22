// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { compositeSceneLayer, drawSceneFrame, resolveSceneEnvelope } from "@/lib/scene/scene-draw";
import { scenePrimitiveRegistry, sceneRendererRegistry } from "@/lib/scene/scene-renderers";
import { sceneBeatResolver } from "@/lib/scene/scene-beat-resolver";
import { UnifiedWebGLCompositor, buildFramePlan } from "@/lib/unified-webgl-compositor";
import * as shaderPass from "@/lib/webgl-shader-pass";
import type { SceneLayoutMode, SceneNodeConfig, SceneRendererKind, TimelineClip } from "@/types/editor";

/** Shared, ordered log of every call and property write on every 2D context. */
let log: string[] = [];
const contexts = new WeakMap<HTMLCanvasElement, unknown>();

function fmt(v: unknown): string {
  if (typeof v === "number") return String(Math.round(v * 1000) / 1000);
  if (v instanceof HTMLCanvasElement) return `canvas(${v.width}x${v.height})`;
  return JSON.stringify(v) ?? "undefined";
}

function recorder(canvas: HTMLCanvasElement) {
  const state: Record<string | symbol, unknown> = { canvas, globalAlpha: 1 };
  return new Proxy(state, {
    get(target, key) {
      if (key in target) return target[key];
      if (key === "measureText") return (t: string) => ({ width: t.length * 10 });
      if (key === "createLinearGradient") return () => ({ addColorStop: () => {} });
      return (...args: unknown[]) => void log.push(`${String(key)}(${args.map(fmt).join(",")})`);
    },
    set(target, key, value) {
      log.push(`${String(key)}=${fmt(value)}`);
      target[key] = value;
      return true;
    },
  });
}

beforeEach(() => {
  log = [];
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (
    this: HTMLCanvasElement,
    type: string
  ) {
    if (type !== "2d") return null;
    if (!contexts.has(this)) contexts.set(this, recorder(this));
    return contexts.get(this) as never;
  } as never);
  vi.spyOn(shaderPass, "renderShaderToCanvas").mockImplementation((_c, _src, params) => {
    log.push(`shader(${params.time},${params.duration},${params.width}x${params.height})`);
    return { ok: true };
  });
});
afterEach(() => vi.restoreAllMocks());

const RENDERERS: SceneRendererKind[] = ["canvas-2d", "svg-canvas", "three-3d", "glsl"];
const MODES: SceneLayoutMode[] = ["overlay", "slide", "panel", "background"];

function scene(
  renderer: SceneRendererKind,
  mode: SceneLayoutMode,
  patch: Partial<SceneNodeConfig> = {}
): TimelineClip {
  return {
    id: "s",
    name: "Scene",
    type: "scene",
    trackId: "scene",
    start: 1,
    duration: 4,
    color: "",
    sceneConfig: {
      schemaVersion: 1,
      templateRef: { skillId: "x", templateId: "y", templateVersion: 1 },
      renderer,
      mode,
      theme: { bg: "#101010", accent: "#ff0000" },
      blocks: [
        {
          id: "b",
          primitiveId: "stat_counter_card",
          props: {},
          beats: [{ id: "n", at: 0.5, action: "countUp", payload: { duration: 1 } }],
        },
      ],
      props: {},
      paramsSchema: [],
      animationIn: { easing: "linear", duration: 0.5, kind: "slide-up" },
      animationOut: { easing: "linear", duration: 0.5, kind: "fade" },
      ...patch,
    },
  };
}

function draw(clip: TimelineClip, timeSec: number, width = 1280, height = 720): string[] {
  log = [];
  drawSceneFrame(document.createElement("canvas"), { clip, timeSec, width, height });
  return log;
}

describe("shared scene draw", () => {
  for (const renderer of RENDERERS) {
    for (const mode of MODES) {
      it(`${renderer} / ${mode} is deterministic, animates in and out, and matches export`, () => {
        const clip = scene(renderer, mode);
        const [entering, held, leaving] = [1.25, 3, 4.75].map((t) => draw(clip, t));
        for (const [i, t] of [1.25, 3, 4.75].entries()) {
          expect(draw(clip, t)).toEqual([entering, held, leaving][i]);
        }
        expect(held.length).toBeGreaterThan(5);
        expect(entering).not.toEqual(held);
        expect(leaving).not.toEqual(held);
        expect(held.some((c) => c === 'fillStyle="#101010"')).toBe(mode !== "overlay");

        // Export: the compositor must emit exactly the preview's calls.
        const plan = buildFramePlan([clip], 1.25, ["scene"]);
        const target = document.createElement("canvas");
        target.width = 1280;
        target.height = 720;
        log = [];
        new UnifiedWebGLCompositor(1280, 720).renderFrame(target, plan, () => null);
        const exported = log;
        log = [];
        const sceneCanvas = document.createElement("canvas");
        drawSceneFrame(sceneCanvas, { clip, timeSec: 1.25, width: 1280, height: 720, sourceElement: target });
        compositeSceneLayer(
          target.getContext("2d")!,
          sceneCanvas,
          plan.visualLayers[0],
          1280,
          720
        );
        const preview = log;
        const at = exported.join("\n").indexOf(preview.join("\n"));
        expect(at).toBeGreaterThanOrEqual(0);
      });
    }
  }

  it("keeps the three-3d backdrop screen-aligned behind the plane", () => {
    const calls = draw(scene("three-3d", "slide"), 3);
    const backdrop = calls.indexOf("fillRect(0,0,1280,720)");
    expect(backdrop).toBeGreaterThanOrEqual(0);
    expect(backdrop).toBeLessThan(calls.lastIndexOf("drawImage(canvas(1280x720),0,0,1280,720)"));
  });

  it("lays out identically at every output size", () => {
    const clip = scene("canvas-2d", "slide");
    const layout = (c: string[]) => c.filter((l) => /^(fillText|roundRect|moveTo|lineTo|font=)/.test(l));
    expect(layout(draw(clip, 3, 3840, 2160))).toEqual(layout(draw(clip, 3, 640, 360)));
    expect(draw(clip, 3, 3840, 2160)).toContain("scale(3,3)");
  });

  it("scales code overrides and hands them layout units", () => {
    const clip = scene("canvas-2d", "overlay", {
      codeOverride: "function draw({ ctx, width, height, time }) { ctx.fillRect(0, 0, width, height + time); }",
    });
    expect(draw(clip, 3, 1920, 1080)).toContain("fillRect(0,0,1280,722)");
  });

  it("applies the entrance envelope to code, SVG and GLSL scenes", () => {
    const clip = scene("svg-canvas", "overlay", {
      codeOverride: '<svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg>',
      animationIn: { easing: "linear", duration: 1, kind: "fade" },
    });
    expect(draw(clip, 1.5)).toContain("globalAlpha=0.5");
    expect(draw(clip, 1)).not.toContain("drawImage(canvas(1280x720),0,0,1280,720)");
  });

  it("covers every registered primitive at several times", () => {
    const registry = scenePrimitiveRegistry as unknown as { primitives: Map<string, unknown> };
    for (const id of registry.primitives.keys()) {
      const props = id === "svg_markup" ? { svg: '<svg><circle r="4"/></svg>' } : {};
      const clip = scene("canvas-2d", "overlay", { blocks: [{ id: "b", primitiveId: id, props }] });
      for (const t of [1.1, 2, 4.9]) {
        const first = draw(clip, t);
        expect(draw(clip, t)).toEqual(first);
        expect(first.length).toBeGreaterThan(5);
      }
    }
  });

  it("implements every entrance and exit kind", () => {
    const config = scene("canvas-2d", "overlay").sceneConfig!;
    const env = (patch: Partial<SceneNodeConfig>, t: number) =>
      resolveSceneEnvelope({ ...config, animationIn: undefined, animationOut: undefined, ...patch }, t, 4);
    const into = (kind: "fade" | "pop" | "slide-up" | "slide-left" | "draw") =>
      env({ animationIn: { kind, duration: 1, easing: "linear" } }, 0.5);
    expect(into("fade").opacity).toBe(0.5);
    expect(into("pop").scale).toBeCloseTo(0.94);
    expect(into("slide-up").offsetY).toBe(14);
    expect(into("slide-left").offsetX).toBe(24);
    expect(into("draw")).toMatchObject({ opacity: 1, reveal: 0.5 });
    const out = env({ animationOut: { kind: "pop", duration: 1, easing: "linear" } }, 3.5);
    expect(out.scale).toBeCloseTo(0.94);
  });

  it("composites crop, grade and blend from the clip", () => {
    const clip = scene("canvas-2d", "overlay");
    clip.colorGrade = { filterCss: "sepia(1)" } as TimelineClip["colorGrade"];
    clip.transform = {
      crop: { top: 0, right: 50, bottom: 0, left: 0 },
      blendMode: "screen",
    } as unknown as TimelineClip["transform"];
    const target = document.createElement("canvas");
    log = [];
    compositeSceneLayer(target.getContext("2d")!, target, buildFramePlan([clip], 3).visualLayers[0], 100, 100);
    expect(log).toContain('filter="sepia(1)"');
    expect(log).toContain('globalCompositeOperation="screen"');
    expect(log).toContain("rect(-50,-50,50,100)");
  });

  it("anchors beats to the word spoken during the clip", () => {
    const cue = (start: number) => ({ id: `c${start}`, start, end: start + 1, words: [{ text: "go", start, end: start + 1 }] });
    const at = sceneBeatResolver.resolveAnchorTimeSec(
      { id: "a", at: 0, action: "enter", anchor: "go" },
      10,
      [cue(2), cue(12)] as never
    );
    expect(at).toBe(2);
  });

  it("registers all four renderers", () => {
    for (const kind of RENDERERS) expect(sceneRendererRegistry.resolve(kind).kind).toBe(kind);
  });
});
