// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import {
  buildGlTransitionShader,
  getGlTransition,
  GL_TRANSITIONS,
  registerCustomGlTransition,
  renderGlTransitionToCanvas,
} from "@/lib/gl-transitions";
import { getCutMotionForClip, registerCustomMotionPreset } from "@/lib/motion-engine";
import { CAMERA_MOTION_PRESETS } from "@/lib/stage-presets";
import { buildFramePlan } from "@/lib/unified-webgl-compositor";
import type { TimelineClip } from "@/types/editor";

const clip = (id: string, start: number, duration: number, glsl?: string): TimelineClip =>
  ({
    id,
    name: id,
    type: "video",
    url: `${id}.mp4`,
    trackId: "v1",
    start,
    duration,
    ...(glsl
      ? { motionTransition: { presetId: "motion-dissolve", glsl, duration: 2, position: "between" } }
      : {}),
  }) as TimelineClip;

const a = clip("a", 0, 4);
const b = clip("b", 4, 4, "wipe");
const kinds = (clips: TimelineClip[], t: number) =>
  buildFramePlan(clips, t).renderList.map((i) => i.kind);

describe("GLSL cut transitions", () => {
  it("blends both clips across the seam, keeping both for media seeking", () => {
    const plan = buildFramePlan([a, b], 4);
    expect(plan.visualLayers.map((l) => l.clip.id)).toEqual(["a", "b"]);
    const [item] = plan.renderList;
    expect(plan.renderList).toHaveLength(1);
    expect(item).toMatchObject({ kind: "transition", glsl: "wipe", progress: 0.5 });
    expect(buildFramePlan([a, b], 3).renderList[0]).toMatchObject({ progress: 0 });
    const nearEnd = buildFramePlan([a, b], 4.999).renderList[0];
    expect(nearEnd).toMatchObject({ kind: "transition" });
    if (nearEnd.kind === "transition") {
      expect(nearEnd.progress).toBeGreaterThan(0.99);
    }
    const atEnd = buildFramePlan([a, b], 5).renderList[0];
    expect(atEnd).toMatchObject({ kind: "visual" });
    if (atEnd.kind === "visual") {
      expect(atEnd.layer.clip.id).toBe("b");
    }
  });

  it("draws clips normally outside the window", () => {
    expect(kinds([a, b], 2.9)).toEqual(["visual"]);
    expect(kinds([a, b], 5.1)).toEqual(["visual"]);
  });

  it("limits the window to half of the shorter clip", () => {
    const short = clip("a", 3, 1);
    expect(buildFramePlan([short, b], 3.2).visualLayers.map((l) => l.clip.id)).toEqual(["a"]);
    expect(kinds([short, b], 3.75)).toEqual(["transition"]);
  });

  it("does nothing without an adjacent outgoing clip", () => {
    expect(buildFramePlan([b], 3.5).visualLayers).toHaveLength(0);
    expect(kinds([b], 4.1)).toEqual(["visual"]);
  });

  it("replaces the camera motion on both sides of the cut", () => {
    expect(getCutMotionForClip(a, [a, b], 3.8)).toBeNull();
    expect(getCutMotionForClip(b, [a, b], 4.2)).toBeNull();
  });

  it("wraps every shader in the u_from/u_to/u_progress/ratio contract", () => {
    expect(new Set(GL_TRANSITIONS.map((t) => t.id)).size).toBe(GL_TRANSITIONS.length);
    for (const t of GL_TRANSITIONS) {
      const src = buildGlTransitionShader(t.body);
      for (const name of ["u_from", "u_to", "u_progress", "ratio", "u_resolution", "vec4 transition"]) {
        expect(src).toContain(name);
      }
    }
  });

  it("reuses texSubImage2D for matching dimensions across from, to, and masks", () => {
    const gl = {
      VERTEX_SHADER: 1,
      FRAGMENT_SHADER: 2,
      COMPILE_STATUS: 3,
      LINK_STATUS: 4,
      ARRAY_BUFFER: 5,
      STATIC_DRAW: 6,
      TEXTURE0: 7,
      TEXTURE_2D: 8,
      UNPACK_FLIP_Y_WEBGL: 9,
      UNPACK_PREMULTIPLY_ALPHA_WEBGL: 10,
      TEXTURE_WRAP_S: 11,
      TEXTURE_WRAP_T: 12,
      TEXTURE_MIN_FILTER: 13,
      TEXTURE_MAG_FILTER: 14,
      CLAMP_TO_EDGE: 15,
      LINEAR: 16,
      RGBA: 17,
      UNSIGNED_BYTE: 18,
      FLOAT: 19,
      TRIANGLES: 20,
      isContextLost: () => false,
      createShader: vi.fn(() => ({})),
      shaderSource: vi.fn(),
      compileShader: vi.fn(),
      getShaderParameter: vi.fn(() => true),
      getShaderInfoLog: vi.fn(() => ""),
      deleteShader: vi.fn(),
      createProgram: vi.fn(() => ({})),
      attachShader: vi.fn(),
      bindAttribLocation: vi.fn(),
      linkProgram: vi.fn(),
      getProgramParameter: vi.fn(() => true),
      getProgramInfoLog: vi.fn(() => ""),
      deleteProgram: vi.fn(),
      createVertexArray: vi.fn(() => ({})),
      isVertexArray: vi.fn(() => true),
      createBuffer: vi.fn(() => ({})),
      bindVertexArray: vi.fn(),
      bindBuffer: vi.fn(),
      bufferData: vi.fn(),
      enableVertexAttribArray: vi.fn(),
      vertexAttribPointer: vi.fn(),
      createTexture: vi.fn(() => ({})),
      viewport: vi.fn(),
      useProgram: vi.fn(),
      getUniformLocation: vi.fn((_p: unknown, name: string) => ({ name })),
      uniform1f: vi.fn(),
      uniform2f: vi.fn(),
      uniform3f: vi.fn(),
      uniform1i: vi.fn(),
      activeTexture: vi.fn(),
      bindTexture: vi.fn(),
      pixelStorei: vi.fn(),
      texParameteri: vi.fn(),
      texImage2D: vi.fn(),
      texSubImage2D: vi.fn(),
      drawArrays: vi.fn(),
    };
    const canvas = document.createElement("canvas");
    vi.spyOn(canvas, "getContext").mockReturnValue(gl as unknown as WebGL2RenderingContext);

    const makeSource = (w: number, h: number) => {
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      return c;
    };
    const from = makeSource(64, 36);
    const to = makeSource(64, 36);
    const fromMask = makeSource(64, 36);
    const toMask = makeSource(64, 36);

    renderGlTransitionToCanvas(canvas, "wipe", from, to, 0.25, 64, 36, 1, 0, { fromMask, toMask });
    expect(gl.texImage2D).toHaveBeenCalledTimes(4);
    expect(gl.texSubImage2D).toHaveBeenCalledTimes(0);

    renderGlTransitionToCanvas(canvas, "wipe", from, to, 0.5, 64, 36, 1, 0, { fromMask, toMask });
    expect(gl.texImage2D).toHaveBeenCalledTimes(4);
    expect(gl.texSubImage2D).toHaveBeenCalledTimes(4);

    to.width = 128;
    renderGlTransitionToCanvas(canvas, "wipe", from, to, 0.75, 64, 36, 1, 0, { fromMask, toMask });
    expect(gl.texImage2D).toHaveBeenCalledTimes(5);
    expect(gl.texSubImage2D).toHaveBeenCalledTimes(7);
  });

  it("includes all curated transitions in GL_TRANSITIONS and CAMERA_MOTION_PRESETS", () => {
    const expectedIds = [
      "directional-wipe",
      "cross-zoom",
      "rgb-split",
      "window-slice",
      "portal-expand",
      "swirl",
      "radial",
      "silhouette-flash",
    ];
    for (const id of expectedIds) {
      const t = getGlTransition(id);
      expect(t).toBeDefined();
      expect(t?.body).toContain("if (p <= 0.0) return getFromColor(uv);");
      expect(t?.body).toContain("if (p >= 1.0) return getToColor(uv);");
      expect(CAMERA_MOTION_PRESETS.some((p) => p.glsl === id && p.category === "transition")).toBe(true);
    }
  });

  it("flash hits pure white vec3(1.0) at midpoint with u_intensity >= 1.0", () => {
    const flash = getGlTransition("flash");
    expect(flash).toBeDefined();
    expect(flash?.body).toContain("vec3(1.0)");
    expect(flash?.body).not.toContain("0.92");
    expect(flash?.body).toContain("if (p <= 0.0) return getFromColor(uv);");
    expect(flash?.body).toContain("if (p >= 1.0) return getToColor(uv);");
  });

  it("person-focus composites over an opaque backdrop instead of transparent alpha", () => {
    const pf = getGlTransition("person-focus");
    expect(pf).toBeDefined();
    expect(pf?.body).toContain("vec4(clamp(rgb, 0.0, 1.0), 1.0)");
    expect(pf?.body).toContain("0.001, 0.999");
  });

  it("silhouette-flash uses real segmentation masks without circle fallback and supports RGB outline", () => {
    const sf = getGlTransition("silhouette-flash");
    expect(sf).toBeDefined();
    expect(sf?.body).not.toContain("fallbackMask");
    expect(sf?.body).toContain("u_outlineColor");
    expect(sf?.body).toContain("u_outlineWidth");
    const wrapped = buildGlTransitionShader(sf!.body);
    expect(wrapped).toContain("uniform vec3 u_outlineColor;");
    expect(wrapped).toContain("uniform float u_outlineWidth;");
  });

  it("registers custom GLSL transitions and resolves them via CustomAiMotionPreset", () => {
    const customBody = `vec4 transition(vec2 uv) {
      return mix(getFromColor(uv), getToColor(uv), clamp(progress, 0.0, 1.0));
    }`;
    const registered = registerCustomGlTransition({
      id: "ai-custom-fade",
      name: "AI Custom Fade",
      body: customBody,
    });
    expect(registered.id).toBe("ai-custom-fade");
    expect(getGlTransition("ai-custom-fade")?.body).toBe(customBody.trim());

    expect(() =>
      registerCustomGlTransition({ id: "bad", name: "Bad", body: "void main() {}" })
    ).toThrow(/transition\(vec2 uv\)/);

    registerCustomMotionPreset({
      id: "ai-motion-glsl",
      name: "AI Motion GLSL",
      shortLabel: "AI",
      glslBody: customBody,
    });
    expect(getGlTransition("ai-motion-glsl")).toBeDefined();

    const customIncoming = {
      ...clip("c", 4, 4),
      motionTransition: { presetId: "ai-motion-glsl", duration: 2, position: "between" },
    } as TimelineClip;
    const plan = buildFramePlan([a, customIncoming], 4);
    expect(plan.renderList[0]).toMatchObject({ kind: "transition", glsl: "ai-motion-glsl", progress: 0.5 });
  });
});
