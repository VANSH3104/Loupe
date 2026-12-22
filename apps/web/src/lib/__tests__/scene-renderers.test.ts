import { describe, expect, it, vi } from "vitest";
import {
  GlslSceneRenderer,
  sceneRendererRegistry,
  type SceneRenderContext,
} from "../scene/scene-renderers";
import type { renderShaderToCanvas } from "../webgl-shader-pass";
import { CURRENT_SCENE_SCHEMA_VERSION, normalizeSceneConfig } from "../scene/scene-migrations";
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
  };
  const ctx = new Proxy(state, {
    get(target, prop) {
      if (prop in target) return target[prop];
      if (prop === "createLinearGradient" || prop === "createRadialGradient") {
        return (...args: unknown[]) => {
          calls.push({ op: String(prop), args });
          return { addColorStop: () => {} };
        };
      }
      if (prop === "measureText") {
        return (text: string) => ({ width: text.length * 8 });
      }
      if (prop === "getTransform") {
        return () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
      }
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
  return {
    width: 0,
    height: 0,
    getContext: (kind: string) => (kind === "2d" ? ctx : null),
  } as unknown as HTMLCanvasElement;
}

function makeConfig(overrides: Partial<SceneNodeConfig> = {}): SceneNodeConfig {
  return {
    schemaVersion: CURRENT_SCENE_SCHEMA_VERSION,
    templateRef: { skillId: "test", templateId: "test", templateVersion: 1 },
    renderer: "canvas-2d",
    mode: "overlay",
    theme: { accent: "#ff0000", text: "#ffffff", surface: "#000000", bg: "#111111" },
    blocks: [],
    props: { speed: 2, headline: "Hello" },
    paramsSchema: [],
    ...overrides,
  };
}

function makeRenderCtx(canvas: HTMLCanvasElement, config: SceneNodeConfig): SceneRenderContext {
  return {
    canvas,
    width: 640,
    height: 360,
    localTime: 1.5,
    duration: 3,
    config,
    beats: { all: [], byBlockId: new Map() },
    sourceElement: null,
  };
}

describe("scene config normalization", () => {
  it("keeps background mode instead of downgrading it to overlay", () => {
    expect(normalizeSceneConfig({ mode: "background" }).mode).toBe("background");
    expect(normalizeSceneConfig({ mode: "bogus" }).mode).toBe("overlay");
  });
});

describe("GlslSceneRenderer", () => {
  it("calls renderShaderToCanvas with (canvas, source, ShaderRenderParams) and blits the GL canvas", () => {
    const glCanvas = makeCanvas(null);
    const renderShader = vi.fn<typeof renderShaderToCanvas>(() => ({ ok: true }));
    const renderer = new GlslSceneRenderer({ createCanvas: () => glCanvas, renderShader });
    const { ctx, calls } = makeRecordingCtx();
    const target = makeCanvas(ctx);
    const config = makeConfig({ renderer: "glsl", codeOverride: "void main(){}" });

    renderer.render(makeRenderCtx(target, config));

    expect(renderShader).toHaveBeenCalledTimes(1);
    const [canvasArg, sourceArg, paramsArg] = renderShader.mock.calls[0];
    expect(canvasArg).toBe(glCanvas);
    expect(sourceArg).toBe("void main(){}");
    expect(paramsArg).toEqual({
      time: 1.5,
      duration: 3,
      width: 640,
      height: 360,
      uniforms: { speed: 2 },
      sourceElement: null,
    });
    const draw = calls.find((c) => c.op === "drawImage");
    expect(draw?.args).toEqual([glCanvas, 0, 0, 640, 360]);
    expect(renderer.lastError).toBeNull();
  });

  it("surfaces shader compile errors on the target canvas instead of failing silently", () => {
    const renderShader = vi.fn<typeof renderShaderToCanvas>(() => ({ ok: false, error: "bad shader" }));
    const renderer = new GlslSceneRenderer({ createCanvas: () => makeCanvas(null), renderShader });
    const { ctx, calls } = makeRecordingCtx();
    renderer.render(makeRenderCtx(makeCanvas(ctx), makeConfig({ renderer: "glsl" })));
    expect(renderer.lastError).toBe("bad shader");
    expect(calls.some((c) => c.op === "fillText" && String(c.args[0]).includes("bad shader"))).toBe(true);
    expect(calls.some((c) => c.op === "drawImage")).toBe(false);
  });
});

describe("scene codeOverride calling convention", () => {
  const render = (code: string) => {
    const { ctx, calls } = makeRecordingCtx();
    sceneRendererRegistry
      .resolve("canvas-2d")
      .render(makeRenderCtx(makeCanvas(ctx), makeConfig({ codeOverride: code })));
    return calls;
  };

  it("passes a single CodeDrawContext state to draw(state) functions", () => {
    const calls = render(
      `function draw({ ctx, width, height, time, duration, progress, params }) {
        ctx.fillRect(time, duration, width * progress, params.speed);
        ctx.fillText(String(height), 0, 0);
      }`
    );
    expect(calls.find((c) => c.op === "fillRect")?.args).toEqual([1.5, 3, 320, 2]);
    expect(calls.find((c) => c.op === "fillText")?.args[0]).toBe("360");
    expect(calls.some((c) => String(c.args[0]).startsWith("Scene Code Error"))).toBe(false);
  });

  it("keeps the documented render(ctx, { t, width, params }) two-argument form working", () => {
    const calls = render(
      `function render(ctx, { t, width, height, params }) { ctx.fillRect(t, 0, width, params.themeAccent === "#ff0000" ? height : -1); }`
    );
    expect(calls.find((c) => c.op === "fillRect")?.args).toEqual([1.5, 0, 640, 360]);
  });

  it("runs top-level snippets with ctx, t, width, height and params in scope", () => {
    const calls = render(`ctx.fillRect(t, progress, width, height); ctx.fillText(params.headline, 0, 0);`);
    expect(calls.find((c) => c.op === "fillRect")?.args).toEqual([1.5, 0.5, 640, 360]);
    expect(calls.find((c) => c.op === "fillText")?.args[0]).toBe("Hello");
  });

  it("reports compile errors on the canvas", () => {
    const calls = render(`function draw(state) { this is not js }`);
    expect(calls.some((c) => c.op === "fillText" && String(c.args[0]).startsWith("Scene Code Error"))).toBe(true);
  });
});
