import { describe, expect, it, vi } from "vitest";
import { composeForegroundCutout } from "../subject-segmentation";

function createMockCanvas(initialW = 0, initialH = 0) {
  const ops: Array<{ op: string; args: any[] }> = [];
  let storedImageData: { data: Uint8ClampedArray; width: number; height: number } | null = null;
  const ctx = {
    globalCompositeOperation: "source-over",
    createImageData: (w: number, h: number) => ({
      width: w,
      height: h,
      data: new Uint8ClampedArray(w * h * 4),
    }),
    putImageData: vi.fn((imgData: any) => {
      storedImageData = imgData;
    }),
    clearRect: vi.fn((...args: any[]) => ops.push({ op: "clearRect", args })),
    drawImage: vi.fn((...args: any[]) => ops.push({ op: "drawImage", args })),
  };
  return {
    canvas: {
      width: initialW,
      height: initialH,
      getContext: () => ctx,
    } as unknown as HTMLCanvasElement,
    ctx,
    ops,
    getStoredImageData: () => storedImageData,
  };
}

describe("subject-segmentation composeForegroundCutout", () => {
  it("sizes maskCanvas to (mw, mh) and targetCanvas to (srcW, srcH) so mask upscales across full frame", () => {
    const maskMock = createMockCanvas(1920, 1080);
    const targetMock = createMockCanvas(0, 0);
    const fakeSource = {} as CanvasImageSource;

    // 2x2 mask (simulating 256x256 model mask on a 1920x1080 image/video)
    const maskData = new Float32Array([0.1, 0.9, 0.5, 0.8]);

    const ok = composeForegroundCutout(
      fakeSource,
      1920,
      1080,
      maskData,
      2,
      2,
      maskMock.canvas,
      targetMock.canvas
    );

    expect(ok).toBe(true);
    expect(maskMock.canvas.width).toBe(2);
    expect(maskMock.canvas.height).toBe(2);
    expect(targetMock.canvas.width).toBe(1920);
    expect(targetMock.canvas.height).toBe(1080);

    // Smoothstep alpha curve: 0.1 -> 0, 0.9 -> 255, 0.5 -> intermediate
    const img = maskMock.getStoredImageData()!;
    expect(img.data[3]).toBe(0);
    expect(img.data[7]).toBe(255);
    expect(img.data[11]).toBeGreaterThan(50);
    expect(img.data[11]).toBeLessThan(200);
    expect(img.data[15]).toBe(255);

    // Verify full-frame drawImage + destination-in upscaling
    expect(targetMock.ops).toHaveLength(3);
    expect(targetMock.ops[0]).toEqual({ op: "clearRect", args: [0, 0, 1920, 1080] });
    expect(targetMock.ops[1].args).toEqual([fakeSource, 0, 0, 1920, 1080]);
    expect(targetMock.ops[2].args).toEqual([maskMock.canvas, 0, 0, 1920, 1080]);
    expect(targetMock.ctx.globalCompositeOperation).toBe("source-over");
  });

  it("inverts confidence when model outputs background channel first", () => {
    const maskMock = createMockCanvas();
    const targetMock = createMockCanvas();
    const maskData = new Float32Array([0.95, 0.05]); // 0.95 background -> 0.05 foreground

    const ok = composeForegroundCutout(
      {} as CanvasImageSource,
      800,
      600,
      maskData,
      2,
      1,
      maskMock.canvas,
      targetMock.canvas,
      true
    );

    expect(ok).toBe(true);
    const img = maskMock.getStoredImageData()!;
    expect(img.data[3]).toBe(0);
    expect(img.data[7]).toBe(255);
  });
});
