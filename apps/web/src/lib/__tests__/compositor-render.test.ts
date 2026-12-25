// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  UnifiedWebGLCompositor,
  applyColorSteps,
  buildFramePlan,
  computeLayerStagePlacement,
  cssFilterToColorMatrices,
  stagePointToMediaUv,
  type PlannedClipLayer,
} from "@/lib/unified-webgl-compositor";
import { sceneBeatResolver } from "@/lib/scene/scene-beat-resolver";
import { sceneRendererRegistry } from "@/lib/scene/scene-renderers";
import type { TimelineClip } from "@/types/editor";

function clip(overrides: Partial<TimelineClip>): TimelineClip {
  return {
    id: "c",
    name: "Clip",
    type: "video",
    trackId: "v1",
    start: 0,
    duration: 4,
    url: "/a.mp4",
    color: "bg-zinc-800",
    ...overrides,
  };
}

type Call = { op: string; args: unknown[]; composite: string; transform: number[] };

/** Records 2D drawing calls with the transform and composite op active at the time. */
function recording2dContext(canvas: HTMLCanvasElement, log: Call[]) {
  let m = [1, 0, 0, 1, 0, 0];
  const stack: Array<{ m: number[]; composite: string }> = [];
  const mul = (n: number[]) => {
    const [a, b, c, d, e, f] = m;
    m = [
      a * n[0] + c * n[1],
      b * n[0] + d * n[1],
      a * n[2] + c * n[3],
      b * n[2] + d * n[3],
      a * n[4] + c * n[5] + e,
      b * n[4] + d * n[5] + f,
    ];
  };
  const ctx = {
    canvas,
    globalCompositeOperation: "source-over",
    globalAlpha: 1,
    filter: "none",
    fillStyle: "",
    strokeStyle: "",
    font: "",
    textAlign: "left",
    textBaseline: "alphabetic",
    lineWidth: 1,
    lineJoin: "miter",
    shadowColor: "",
    shadowBlur: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    save() {
      stack.push({ m: [...m], composite: ctx.globalCompositeOperation });
    },
    restore() {
      const s = stack.pop();
      if (s) {
        m = s.m;
        ctx.globalCompositeOperation = s.composite;
      }
    },
    translate(x: number, y: number) {
      mul([1, 0, 0, 1, x, y]);
    },
    rotate(r: number) {
      mul([Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]);
    },
    scale(x: number, y: number) {
      mul([x, 0, 0, y, 0, 0]);
    },
    drawImage(...args: unknown[]) {
      log.push({ op: "drawImage", args, composite: ctx.globalCompositeOperation, transform: [...m] });
    },
    fillRect(...args: unknown[]) {
      log.push({ op: "fillRect", args, composite: ctx.globalCompositeOperation, transform: [...m] });
    },
    clearRect() {},
    beginPath() {},
    rect() {},
    roundRect() {},
    clip() {},
    fill() {},
    arc() {},
    ellipse() {},
    measureText: (t: string) => ({ width: t.length * 10 }),
    fillText(...args: unknown[]) {
      log.push({ op: "fillText", args, composite: ctx.globalCompositeOperation, transform: [...m] });
    },
    strokeText() {},
  };
  return ctx;
}

function installCanvasMocks(log: Call[]) {
  const ctxs = new WeakMap<HTMLCanvasElement, ReturnType<typeof recording2dContext>>();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (
    this: HTMLCanvasElement,
    kind: string
  ) {
    if (kind !== "2d") return null;
    let c = ctxs.get(this);
    if (!c) {
      c = recording2dContext(this, log);
      ctxs.set(this, c);
    }
    return c as unknown as CanvasRenderingContext2D;
  } as typeof HTMLCanvasElement.prototype.getContext);
}

function readyImage(w: number, h: number): HTMLImageElement {
  const img = document.createElement("img");
  Object.defineProperty(img, "complete", { value: true });
  Object.defineProperty(img, "naturalWidth", { value: w });
  Object.defineProperty(img, "naturalHeight", { value: h });
  return img;
}

function maskCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("buildFramePlan render list", () => {
  const tracks = ["fx", "v2", "v1"];

  it("draws background scenes behind media and keeps text after every media layer", () => {
    const bgScene = clip({
      id: "bg",
      type: "scene",
      trackId: "fx",
      url: undefined,
      sceneConfig: { mode: "background", blocks: [], renderer: "blocks" } as unknown as TimelineClip["sceneConfig"],
    });
    const base = clip({ id: "base", trackId: "v1" });
    const top = clip({ id: "top", trackId: "v2", type: "image", url: "/a.png" });
    const title = clip({ id: "title", type: "text", trackId: "v1", url: undefined, textOverlay: { text: "Hi" } as TimelineClip["textOverlay"] });
    const plan = buildFramePlan([title, top, base, bgScene], 1, tracks);
    expect(
      plan.renderList.map((i) => (i.kind === "text" || i.kind === "caption" ? i.clip.id : i.kind === "effect" ? i.fx.clip.id : i.kind === "transition" ? i.to.clip.id : i.layer.clip.id))
    ).toEqual(["bg", "base", "top", "title"]);
  });

  it("targets an effect clip at the visual layers below it by track, not by its own clip id", () => {
    const base = clip({ id: "base", trackId: "v1" });
    const above = clip({ id: "above", trackId: "fx", type: "image", url: "/b.png" });
    const fx = clip({
      id: "fx1",
      type: "effect",
      trackId: "v2",
      url: undefined,
      effectConfig: { effectId: "x", name: "X", amount: 100, fadeIn: 0, fadeOut: 0, applyTo: "subject", params: {}, code: "x" },
    });
    const plan = buildFramePlan([base, above, fx], 1, tracks);
    const item = plan.renderList.find((i) => i.kind === "effect");
    expect(item?.kind).toBe("effect");
    if (item?.kind !== "effect") return;
    expect(item.targets.map((t) => t.clip.id)).toEqual(["base"]);
  });

  it("merges adjustment grades with the clip grade instead of replacing it", () => {
    const base = clip({ id: "base", colorGrade: { enabled: true, saturation: 50 } });
    const adj = clip({
      id: "adj",
      type: "adjustment",
      name: "Adjustment",
      url: undefined,
      colorGrade: { enabled: true, exposure: 1 },
    });
    const plan = buildFramePlan([base, adj], 1, ["v1"]);
    expect(plan.visualLayers[0].grade.saturation).toBeCloseTo(1.5);
    expect(plan.visualLayers[0].grade.exposure).toBeCloseTo(1);
  });
});

describe("CSS grade to shader color matrices", () => {
  const near = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 4));

  it("matches the Filter Effects definitions", () => {
    near(applyColorSteps([0.5, 0.25, 0.1], cssFilterToColorMatrices("brightness(120%)").steps), [0.6, 0.3, 0.12]);
    near(applyColorSteps([0.25, 0.75, 0.5], cssFilterToColorMatrices("contrast(150%)").steps), [0.125, 0.875, 0.5]);
    const gray = applyColorSteps([1, 0, 0], cssFilterToColorMatrices("saturate(0%)").steps);
    near(gray, [0.213, 0.213, 0.213]);
    near(applyColorSteps([0.3, 0.6, 0.9], cssFilterToColorMatrices("hue-rotate(0deg)").steps), [0.3, 0.6, 0.9]);
    near(applyColorSteps([0.2, 0.4, 0.6], cssFilterToColorMatrices("invert(100%)").steps), [0.8, 0.6, 0.4]);
  });

  it("clamps between functions like CSS (brightness then contrast)", () => {
    const steps = cssFilterToColorMatrices("brightness(200%) contrast(50%)").steps;
    // 0.8 * 2 = 1.6 -> clamp 1.0 -> contrast 0.5: 0.5*1 + 0.25 = 0.75
    near(applyColorSteps([0.8, 0.8, 0.8], steps), [0.75, 0.75, 0.75]);
  });

  it("parses the exact strings computeGrading emits and reports unsupported functions", () => {
    const parsed = cssFilterToColorMatrices("contrast(112.0%) brightness(96.5%) saturate(130.0%) hue-rotate(-4.2deg) sepia(6.0%) blur(2px)");
    expect(parsed.steps).toHaveLength(5);
    expect(parsed.unsupported).toEqual(["blur(2px)"]);
  });
});

describe("layer placement mirrors the shader mapping", () => {
  const layer: Pick<
    PlannedClipLayer,
    "posX" | "posY" | "scaleX" | "scaleY" | "rotationDeg" | "flipH" | "flipV" | "crop" | "motion"
  > = {
    posX: 120,
    posY: -40,
    scaleX: 0.6,
    scaleY: 0.8,
    rotationDeg: 30,
    flipH: true,
    flipV: false,
    crop: { top: 10, right: 0, bottom: 5, left: 20 },
    motion: null,
  };

  it("maps media uv through the 2D placement back to the same uv in the shader mirror", () => {
    const W = 1280;
    const H = 720;
    const p = computeLayerStagePlacement(layer, W, H, 1920, 1080);
    for (const [u, v] of [
      [0.5, 0.5],
      [0.3, 0.2],
      [0.9, 0.85],
    ]) {
      // local point that samples uv (u, v): x = (u - 0.5) * drawW
      const lx = (u - 0.5) * p.drawW;
      const ly = (v - 0.5) * p.drawH;
      const sx = lx * p.scaleX;
      const sy = ly * p.scaleY;
      const c = Math.cos(p.rotationRad);
      const s = Math.sin(p.rotationRad);
      const px = sx * c - sy * s + p.translateX;
      const py = sx * s + sy * c + p.translateY;
      const back = stagePointToMediaUv(layer, W, H, 1920, 1080, px, py);
      expect(back).not.toBeNull();
      // Flip is folded into the placement scale, so local x always samples texture u = x / drawW + 0.5.
      expect(back!.u).toBeCloseTo(u, 5);
      expect(back!.v).toBeCloseTo(v, 5);
    }
  });

  it("reports cropped regions as discarded", () => {
    const p = computeLayerStagePlacement({ ...layer, flipH: false, rotationDeg: 0 }, 1280, 720, 1920, 1080);
    // uv (0.1, 0.5) is inside the 20% left crop.
    const px = (0.1 - 0.5) * p.drawW * p.scaleX + p.translateX;
    const py = p.translateY;
    expect(stagePointToMediaUv({ ...layer, flipH: false, rotationDeg: 0 }, 1280, 720, 1920, 1080, px, py)).toBeNull();
  });
});

describe("UnifiedWebGLCompositor.renderFrame (2D path, no WebGL in jsdom)", () => {
  it("scopes an effect with the effect mask of the layer below, drawn with that layer's transform", () => {
    const log: Call[] = [];
    installCanvasMocks(log);
    const video = clip({
      id: "base",
      type: "image",
      url: "/a.png",
      transform: { position: { x: 100, y: 0 }, scale: { x: 0.5, y: 0.5 }, rotation: 0 } as unknown as TimelineClip["transform"],
    });
    const fx = clip({
      id: "fx1",
      type: "effect",
      trackId: "fx",
      url: undefined,
      effectConfig: {
        effectId: "x",
        name: "X",
        amount: 100,
        fadeIn: 0,
        fadeOut: 0,
        applyTo: "subject",
        params: {},
        code: "function draw(s){ s.ctx.fillRect(0,0,s.width,s.height); }",
      },
    });
    const plan = buildFramePlan([video, fx], 1, ["fx", "v1"]);
    const target = maskCanvas(1280, 720);
    const effectMask = maskCanvas(320, 180);
    const subjectOnly = maskCanvas(320, 180);
    const media = readyImage(1920, 1080);
    const comp = new UnifiedWebGLCompositor(1280, 720);
    const effectResolver = vi.fn((id: string) => (id === "base" ? effectMask : null));
    comp.renderFrame(
      target,
      plan,
      (id) => (id === "base" ? media : null),
      () => subjectOnly,
      { effectMask: effectResolver }
    );
    expect(effectResolver).toHaveBeenCalledWith("base");
    const maskDraw = log.find((c) => c.op === "drawImage" && c.args[0] === effectMask);
    expect(maskDraw?.composite).toBe("destination-in");
    // translate(640 + 100, 360) then scale 0.5: media is drawn at half size, 100 px right.
    expect(maskDraw?.transform[4]).toBeCloseTo(740);
    expect(maskDraw?.transform[0]).toBeCloseTo(0.5);
    // The matte (resolveMask) canvas must never be used to scope the effect.
    expect(log.some((c) => c.op === "drawImage" && c.args[0] === subjectOnly && c.composite !== "destination-in" && c.composite !== "destination-out")).toBe(false);
    expect(comp.lastFrameWarnings).toEqual([]);
  });

  it("skips a scoped effect with a warning when the effect subsystem has no mask (no fallback to the matte)", () => {
    const log: Call[] = [];
    installCanvasMocks(log);
    const base = clip({ id: "base", type: "image", url: "/a.png", matte: { enabled: true } as TimelineClip["matte"] });
    const fx = clip({
      id: "fx1",
      type: "effect",
      trackId: "fx",
      url: undefined,
      effectConfig: { effectId: "x", name: "X", amount: 100, fadeIn: 0, fadeOut: 0, applyTo: "background", params: {}, code: "function draw(s){}" },
    });
    const plan = buildFramePlan([base, fx], 1, ["fx", "v1"]);
    const comp = new UnifiedWebGLCompositor(64, 36);
    comp.renderFrame(maskCanvas(64, 36), plan, () => readyImage(64, 36), () => maskCanvas(64, 36));
    expect(comp.lastFrameWarnings.join(" ")).toMatch(/fx1.*no effect mask/);
  });

  it("renders text with no matte and no effects present", () => {
    const log: Call[] = [];
    installCanvasMocks(log);
    const title = clip({ id: "t", type: "text", url: undefined, textOverlay: { text: "Hello", behindSubject: true } as TimelineClip["textOverlay"] });
    const plan = buildFramePlan([title], 1, ["v1"]);
    const comp = new UnifiedWebGLCompositor(64, 36);
    comp.renderFrame(maskCanvas(64, 36), plan, () => null);
    expect(log.some((c) => c.op === "fillText" && c.args[0] === "Hello")).toBe(true);
  });

  it("passes caption cues to scene beat anchors", () => {
    const log: Call[] = [];
    installCanvasMocks(log);
    const anchorSpy = vi.spyOn(sceneBeatResolver, "resolveAnchorTimeSec");
    const render = vi.fn();
    vi.spyOn(sceneRendererRegistry, "resolve").mockReturnValue({ render } as unknown as ReturnType<typeof sceneRendererRegistry.resolve>);
    const scene = clip({
      id: "s",
      type: "scene",
      url: undefined,
      sceneConfig: {
        mode: "overlay",
        renderer: "blocks",
        blocks: [{ id: "b1", beats: [{ id: "beat", at: 0.5, action: "reveal", anchor: "word:hello" }] }],
      } as unknown as TimelineClip["sceneConfig"],
    });
    const cues = [{ id: "c1", start: 0, end: 2, text: "hello world" }];
    const plan = buildFramePlan([scene], 1, ["v1"]);
    const comp = new UnifiedWebGLCompositor(64, 36);
    comp.renderFrame(maskCanvas(64, 36), plan, () => null, undefined, undefined, {
      cues: cues as unknown as Parameters<typeof comp.renderFrame>[5] extends infer C ? C extends { cues?: infer Q } ? Q : never : never,
    });
    expect(render).toHaveBeenCalled();
    expect(anchorSpy).toHaveBeenCalledWith(expect.anything(), 0, cues);
  });

  it("dispose() makes further renders fail loudly", () => {
    installCanvasMocks([]);
    const comp = new UnifiedWebGLCompositor(32, 32);
    comp.dispose();
    expect(comp.isDisposed).toBe(true);
    expect(() => comp.renderFrame(maskCanvas(32, 32), buildFramePlan([], 0), () => null)).toThrow(/dispose/);
  });

  it("reuses readback texture storage via texSubImage2D when dimensions match and resets on disposeReadback", () => {
    installCanvasMocks([]);
    const comp = new UnifiedWebGLCompositor(64, 36);
    const glMock = {
      TEXTURE_2D: 0x0de1,
      RGBA: 0x1908,
      UNSIGNED_BYTE: 0x1401,
      UNPACK_FLIP_Y_WEBGL: 0x9240,
      FRAMEBUFFER: 0x8d40,
      COLOR_ATTACHMENT0: 0x8ce0,
      PIXEL_PACK_BUFFER: 0x88eb,
      STREAM_READ: 0x88e1,
      SYNC_GPU_COMMANDS_COMPLETE: 0x9117,
      createFramebuffer: vi.fn(() => ({})),
      createTexture: vi.fn(() => ({})),
      createBuffer: vi.fn(() => ({})),
      bindBuffer: vi.fn(),
      bufferData: vi.fn(),
      bindTexture: vi.fn(),
      pixelStorei: vi.fn(),
      texImage2D: vi.fn(),
      texSubImage2D: vi.fn(),
      bindFramebuffer: vi.fn(),
      framebufferTexture2D: vi.fn(),
      readPixels: vi.fn(),
      fenceSync: vi.fn(() => ({})),
      flush: vi.fn(),
      deleteSync: vi.fn(),
      deleteBuffer: vi.fn(),
      deleteFramebuffer: vi.fn(),
      deleteTexture: vi.fn(),
    };
    (comp as unknown as { gl: unknown }).gl = glMock;

    const frameA = maskCanvas(64, 36);
    expect(comp.enqueuePboReadback(frameA, 0)).toBe(true);
    expect(glMock.texImage2D).toHaveBeenCalledTimes(1);
    expect(glMock.texSubImage2D).toHaveBeenCalledTimes(0);
    expect(glMock.pixelStorei).toHaveBeenCalledTimes(1);

    expect(comp.enqueuePboReadback(frameA, 1)).toBe(true);
    expect(glMock.texImage2D).toHaveBeenCalledTimes(1);
    expect(glMock.texSubImage2D).toHaveBeenCalledTimes(1);
    expect(glMock.pixelStorei).toHaveBeenCalledTimes(2);

    const frameB = maskCanvas(128, 72);
    expect(comp.enqueuePboReadback(frameB, 2)).toBe(true);
    expect(glMock.texImage2D).toHaveBeenCalledTimes(2);
    expect(glMock.texSubImage2D).toHaveBeenCalledTimes(1);

    comp.disposeReadback();
    expect(comp.enqueuePboReadback(frameB, 3)).toBe(true);
    expect(glMock.texImage2D).toHaveBeenCalledTimes(3);
    expect(glMock.texSubImage2D).toHaveBeenCalledTimes(1);
  });

  it("skips 2D flush on pure-GL frames when skip2dFlushIfGlOnly is enabled and reads from glCanvas", () => {
    const log: Call[] = [];
    installCanvasMocks(log);
    const comp = new UnifiedWebGLCompositor(64, 36);
    const glCanvasRef = (comp as unknown as { glCanvas: HTMLCanvasElement }).glCanvas;
    const glMock = {
      TEXTURE_2D: 0x0de1,
      TEXTURE0: 0x84c0,
      TEXTURE1: 0x84c1,
      TEXTURE2: 0x84c2,
      RGBA: 0x1908,
      UNSIGNED_BYTE: 0x1401,
      UNPACK_FLIP_Y_WEBGL: 0x9240,
      FRAMEBUFFER: 0x8d40,
      COLOR_ATTACHMENT0: 0x8ce0,
      PIXEL_PACK_BUFFER: 0x88eb,
      STREAM_READ: 0x88e1,
      SYNC_GPU_COMMANDS_COMPLETE: 0x9117,
      COLOR_BUFFER_BIT: 0x4000,
      BLEND: 0x0be2,
      SRC_ALPHA: 0x0302,
      ONE_MINUS_SRC_ALPHA: 0x0303,
      TRIANGLES: 0x0004,
      isContextLost: () => false,
      viewport: vi.fn(),
      clearColor: vi.fn(),
      clear: vi.fn(),
      useProgram: vi.fn(),
      bindVertexArray: vi.fn(),
      enable: vi.fn(),
      blendFunc: vi.fn(),
      activeTexture: vi.fn(),
      bindTexture: vi.fn(),
      pixelStorei: vi.fn(),
      texImage2D: vi.fn(),
      texSubImage2D: vi.fn(),
      uniform1i: vi.fn(),
      uniform1f: vi.fn(),
      uniform2f: vi.fn(),
      uniform4f: vi.fn(),
      uniformMatrix3fv: vi.fn(),
      uniform3fv: vi.fn(),
      drawArrays: vi.fn(),
      createFramebuffer: vi.fn(() => ({})),
      createTexture: vi.fn(() => ({})),
      createBuffer: vi.fn(() => ({})),
      bindBuffer: vi.fn(),
      bufferData: vi.fn(),
      bindFramebuffer: vi.fn(),
      framebufferTexture2D: vi.fn(),
      readPixels: vi.fn(),
      fenceSync: vi.fn(() => ({})),
      flush: vi.fn(),
    };
    const internal = comp as unknown as {
      gl: unknown;
      program: unknown;
      vao: unknown;
      tex: unknown;
      maskTex: unknown;
      curveTex: unknown;
      loc: Record<string, unknown>;
    };
    internal.gl = glMock;
    internal.program = {};
    internal.vao = {};
    internal.tex = {};
    internal.maskTex = {};
    internal.curveTex = {};
    internal.loc = { u_cm: {}, u_co: {}, u_cmCount: {}, u_gamma: {} };

    const img = { naturalWidth: 64, naturalHeight: 36, complete: true } as unknown as HTMLImageElement;
    const vidClip = clip({ id: "v", type: "image" });
    const target = maskCanvas(64, 36);

    comp.renderFrame(target, buildFramePlan([vidClip], 1, ["v1"]), () => img, undefined, undefined, undefined, undefined, {
      skip2dFlushIfGlOnly: true,
    });
    expect(log.some((c) => c.op === "fillRect")).toBe(false);
    expect(log.some((c) => c.op === "drawImage" && c.args[0] === glCanvasRef)).toBe(false);
    expect(glMock.clearColor).toHaveBeenCalledWith(9 / 255, 10 / 255, 15 / 255, 1);

    expect(comp.enqueuePboReadback(target, 0)).toBe(true);
    expect(glMock.texImage2D).toHaveBeenLastCalledWith(
      glMock.TEXTURE_2D,
      0,
      glMock.RGBA,
      glMock.RGBA,
      glMock.UNSIGNED_BYTE,
      glCanvasRef
    );

    log.length = 0;
    const title = clip({ id: "t", type: "text", start: 0, duration: 4, url: undefined, textOverlay: { text: "Hi" } as TimelineClip["textOverlay"] });
    comp.renderFrame(target, buildFramePlan([vidClip, title], 1, ["v1", "t1"]), () => img, undefined, undefined, undefined, undefined, {
      skip2dFlushIfGlOnly: true,
    });
    expect(log.some((c) => c.op === "fillRect")).toBe(true);
    expect(log.some((c) => c.op === "drawImage" && c.args[0] === glCanvasRef)).toBe(true);
    expect(comp.enqueuePboReadback(target, 1)).toBe(true);
    expect(glMock.texSubImage2D).toHaveBeenLastCalledWith(
      glMock.TEXTURE_2D,
      0,
      0,
      0,
      glMock.RGBA,
      glMock.UNSIGNED_BYTE,
      target
    );
  });

  it("uploads VideoFrame-like and canvas MediaSource objects in GL and 2D paths", () => {
    const log: Call[] = [];
    installCanvasMocks(log);
    const comp = new UnifiedWebGLCompositor(64, 36);
    const target = maskCanvas(64, 36);
    const vf = { displayWidth: 128, displayHeight: 72, codedWidth: 128, codedHeight: 72 } as unknown as VideoFrame;
    const vidClip = clip({ id: "v", type: "video" });

    comp.renderFrame(target, buildFramePlan([vidClip], 1, ["v1"]), () => vf);
    expect(log.some((c) => c.op === "drawImage" && c.args[0] === vf)).toBe(true);

    const canvasSource = maskCanvas(64, 36);
    log.length = 0;
    comp.renderFrame(target, buildFramePlan([vidClip], 1, ["v1"]), () => canvasSource);
    expect(log.some((c) => c.op === "drawImage" && c.args[0] === canvasSource)).toBe(true);
  });
});
