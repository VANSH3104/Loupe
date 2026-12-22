import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { MatteBrushStroke } from "@/types/editor";

/** Minimal pixel-backed 2D canvas: enough for write2DAlphaMaskCanvas and brush reads. */
interface FakeCanvas {
  width: number;
  height: number;
  pixels: Uint8ClampedArray;
  getContext: (kind: string) => unknown;
  toDataURL: () => string;
}

function makeFakeCanvas(): FakeCanvas {
  const canvas: FakeCanvas = {
    width: 0,
    height: 0,
    pixels: new Uint8ClampedArray(0),
    getContext: (kind: string) => (kind === "2d" ? ctx : null),
    toDataURL: () => `data:image/png;base64,${canvas.width}x${canvas.height}`,
  };
  const ctx = {
    globalCompositeOperation: "source-over",
    createImageData: (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
    putImageData: (img: { data: Uint8ClampedArray }) => {
      canvas.pixels = new Uint8ClampedArray(img.data);
    },
    getImageData: (_x: number, _y: number, w: number, h: number) => ({
      width: w,
      height: h,
      data: canvas.pixels.length === w * h * 4 ? new Uint8ClampedArray(canvas.pixels) : new Uint8ClampedArray(w * h * 4),
    }),
    clearRect: () => undefined,
    drawImage: () => undefined,
    fillRect: () => undefined,
    save: () => undefined,
    restore: () => undefined,
    beginPath: () => undefined,
    arc: () => undefined,
    fill: () => undefined,
    moveTo: () => undefined,
    lineTo: () => undefined,
    stroke: () => undefined,
  };
  return canvas;
}

/** Brush raster at w x h: neutral 128 everywhere except `value` at one pixel. */
function brushWithPixel(w: number, h: number, x: number, y: number, value: number): HTMLCanvasElement {
  const c = makeFakeCanvas();
  c.width = w;
  c.height = h;
  c.pixels = new Uint8ClampedArray(w * h * 4).fill(128);
  const p = (y * w + x) * 4;
  c.pixels[p] = value;
  c.pixels[p + 1] = value;
  c.pixels[p + 2] = value;
  return c as unknown as HTMLCanvasElement;
}

function alphaAt(canvas: HTMLCanvasElement, x: number, y: number): number {
  const c = canvas as unknown as FakeCanvas;
  return c.pixels[(y * c.width + x) * 4 + 3];
}

const g = globalThis as { document?: unknown };
const hadDocument = "document" in g;
beforeAll(() => {
  g.document = { createElement: () => makeFakeCanvas() };
});
afterAll(() => {
  if (!hadDocument) delete g.document;
});

const seg = await import("../subject-segmentation");
const { DEFAULT_MATTE_PARAMS, MatteCache, MatteEditor, computeStrokeSignature } = await import("../matting");

const NO_TEMPORAL = { ...DEFAULT_MATTE_PARAMS, temporalSmoothing: 0 };

function compose(clipId: string, conf: number, opts: Partial<Parameters<typeof seg.composeForegroundCutout>[9]> = {}) {
  const buffers = seg.getClipMatteBuffers(clipId);
  const target = makeFakeCanvas() as unknown as HTMLCanvasElement;
  const ok = seg.composeForegroundCutout(
    {} as CanvasImageSource,
    8,
    8,
    new Float32Array(16).fill(conf),
    4,
    4,
    buffers.subjectMask,
    target,
    false,
    { params: NO_TEMPORAL, alreadyStabilized: true, buffers, ...opts }
  );
  buffers.hasSubjectMask = ok;
  return buffers;
}

describe("per-clip matte buffers and mask independence", () => {
  it("effect mask never falls back to the subject matte", () => {
    seg.releaseClipMatteBuffers();
    compose("clip-a", 0.9, { computeEffectMask: false });
    expect(seg.getSubjectAlphaMaskCanvas("clip-a")).not.toBeNull();
    expect(seg.getEffectAlphaMaskCanvas("clip-a")).toBeNull();
    expect(seg.getTextAlphaMaskCanvas("clip-a")).toBeNull();
  });

  it("matte brush strokes do not leak into the effect mask", () => {
    seg.releaseClipMatteBuffers();
    // Matte brush removes pixel (0,0) from the subject; effect brush is empty.
    const b = compose("clip-a", 0.95, {
      computeEffectMask: true,
      brushCanvas: brushWithPixel(4, 4, 0, 0, 0),
    });
    expect(alphaAt(b.subjectMask, 0, 0)).toBe(0);
    expect(alphaAt(b.effectMask, 0, 0)).toBe(255);
  });

  it("two clips keep separate masks (no shared module canvas)", () => {
    seg.releaseClipMatteBuffers();
    const a = compose("clip-a", 0.95, { computeEffectMask: true });
    const b = compose("clip-b", 0.05, { computeEffectMask: true });
    expect(a.effectMask).not.toBe(b.effectMask);
    expect(alphaAt(seg.getEffectAlphaMaskCanvas("clip-a")!, 1, 1)).toBe(255);
    expect(alphaAt(seg.getEffectAlphaMaskCanvas("clip-b")!, 1, 1)).toBe(0);
  });

  it("text mask is inverted after its own brush: an add stroke hides text there", () => {
    seg.releaseClipMatteBuffers();
    const b = compose("clip-t", 0.05, {
      computeTextMask: true,
      textBrushCanvas: brushWithPixel(4, 4, 2, 2, 255),
    });
    expect(alphaAt(b.textMask, 0, 0)).toBe(255); // background: text visible
    expect(alphaAt(b.textMask, 2, 2)).toBe(0); // brushed into subject: text hidden
    expect(seg.getInvertedTextMaskDataUrl("clip-t")).toContain("data:image/png");
  });

  it("export-size scoped masks keep single-pixel brush precision", () => {
    seg.releaseClipMatteBuffers();
    // 4x4 matte upsampled to a 16x16 export mask; a 1px remove stroke at (9,5) survives.
    const b = compose("clip-x", 0.95, {
      computeEffectMask: true,
      effectBrushCanvas: brushWithPixel(16, 16, 9, 5, 0),
      scopedMaskSize: { width: 16, height: 16 },
    });
    expect(b.effectMask.width).toBe(16);
    expect(alphaAt(b.effectMask, 9, 5)).toBe(0);
    expect(alphaAt(b.effectMask, 8, 5)).toBe(255);
    expect(alphaAt(b.effectMask, 10, 5)).toBe(255);
  });
});

describe("MatteCache keyed by resolved engine id", () => {
  const entry = (engine: string, res: string, t: number) => ({
    maskData: new Uint8Array(4),
    mw: 2,
    mh: 2,
    frameIndex: Math.round(t * 30),
    sourceTimeSec: t,
    fps: 30,
    modelId: engine,
    pipelineVersion: 3,
    resolutionKey: res,
    promptHash: "auto",
  });

  it("an auto request finds a matte stored under the engine that produced it", () => {
    const cache = new MatteCache();
    cache.set("m", cache.makeFrameKey("m", 30, "720p", "onnx-rmbg", "auto"), entry("onnx-rmbg", "720p", 1));
    expect(cache.findFrame("m", 30, ["720p"], ["tauri-onnx", "onnx-rmbg", "mediapipe"], "auto")).toBeDefined();
    expect(cache.findFrame("m", 30, ["720p"], ["mediapipe"], "auto")).toBeUndefined();
  });

  it("export reuses a preview matte of the same source time across fps", () => {
    const cache = new MatteCache();
    cache.set("m", cache.makeFrameKey("m", 30, "720p", "onnx-rmbg", "auto"), entry("onnx-rmbg", "720p", 1.0));
    const hit = cache.findBySourceTime("m", 1.004, ["1920x1080", "720p"], ["onnx-rmbg"], "auto", 0.5 / 60);
    expect(hit?.sourceTimeSec).toBe(1.0);
    expect(cache.findBySourceTime("m", 1.2, ["720p"], ["onnx-rmbg"], "auto", 0.5 / 60)).toBeUndefined();
    expect(cache.findBySourceTime("other", 1.0, ["720p"], ["onnx-rmbg"], "auto", 0.5 / 60)).toBeUndefined();
  });
});

describe("MatteEditor brush layers", () => {
  const stroke = (x: number): MatteBrushStroke => ({
    id: "s1",
    mode: "add",
    scope: "effect",
    points: [{ x, y: 0.5 }],
    radius: 0.05,
    softness: 0,
  });

  it("keys brush rasters by clip and scope", () => {
    const editor = new MatteEditor();
    const a = editor.rasterizeBrushLayer([stroke(0.5)], 8, 8, 0, "effect", "clip-a");
    const b = editor.rasterizeBrushLayer([stroke(0.5)], 8, 8, 0, "effect", "clip-b");
    const a2 = editor.rasterizeBrushLayer([stroke(0.5)], 8, 8, 0, "text", "clip-a");
    expect(a).not.toBe(b);
    expect(a).not.toBe(a2);
  });

  it("signature changes when a point moves or the time range changes", () => {
    const base = computeStrokeSignature([stroke(0.5)]);
    expect(computeStrokeSignature([stroke(0.51)])).not.toBe(base);
    expect(computeStrokeSignature([{ ...stroke(0.5), timeRange: [0, 1] }])).not.toBe(base);
  });
});
