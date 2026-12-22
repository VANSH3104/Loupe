import { describe, expect, it, vi } from "vitest";
import {
  computeMatteWindowRange,
  MatteCache,
  timeSecToFrameIndex,
} from "../matting/matte-cache";
import {
  hashSelectionPrompts,
  SegmentationProviderRegistry,
  type ISegmentationProvider,
  type SegmentationFrameInput,
  type SegmentationMaskResult,
} from "../segmentation";

function makeFakeProvider(
  id: "tauri-onnx" | "onnx-rmbg" | "onnx-sam",
  impl: (input: SegmentationFrameInput) => Promise<SegmentationMaskResult | null>
): ISegmentationProvider {
  return {
    id,
    label: id,
    supportsPointAndBox: id === "onnx-sam",
    initialize: vi.fn(async () => true),
    isReady: () => true,
    segmentFrame: impl,
    dispose: vi.fn(async () => {}),
  };
}

describe("SegmentationProviderRegistry", () => {
  it("routes point and box prompts to onnx-sam and auto requests to native/ONNX order", () => {
    const registry = new SegmentationProviderRegistry();
    expect(registry.resolveEngineOrder("auto", false)).toEqual(["tauri-onnx", "onnx-rmbg", "mediapipe"]);
    expect(registry.resolveEngineOrder("onnx-rmbg", false)).toEqual(["tauri-onnx", "onnx-rmbg", "mediapipe"]);
    expect(registry.resolveEngineOrder("auto", true)).toEqual(["onnx-sam"]);
    expect(registry.resolveEngineOrder("mediapipe", true)).toEqual(["onnx-sam"]);
  });

  it("falls back to onnx-rmbg when primary tauri-onnx provider throws or returns null", async () => {
    const registry = new SegmentationProviderRegistry();
    const failing = makeFakeProvider("tauri-onnx", async () => {
      throw new Error("Native ONNX unavailable");
    });
    const fallback = makeFakeProvider("onnx-rmbg", async (input) => ({
      frameIndex: input.frameIndex,
      sourcePtsSec: input.sourcePtsSec,
      width: 2,
      height: 2,
      mask: new Uint8Array([0, 255, 255, 0]),
      confidence: 0.5,
      engineId: "onnx-rmbg",
      inferenceMs: 4,
    }));

    registry.register(failing);
    registry.register(fallback);

    const res = await registry.segmentWithFallback(
      {
        clipId: "clip-1",
        frameIndex: 12,
        sourcePtsSec: 0.4,
        width: 2,
        height: 2,
        rgbaData: new Uint8ClampedArray(16),
      },
      "auto"
    );

    expect(res).not.toBeNull();
    expect(res?.engineId).toBe("onnx-rmbg");
    expect(res?.frameIndex).toBe(12);
    expect(Array.from(res?.mask ?? [])).toEqual([0, 255, 255, 0]);
  });
});

describe("MatteCache byte budget and directional window", () => {
  it("evicts oldest entries when byte budget is exceeded", () => {
    const cache = new MatteCache(100, 1024); // 1 KB budget
    for (let f = 0; f < 5; f++) {
      const key = cache.makeFrameKey("clip-a", f, "720p", "onnx-rmbg", "auto");
      cache.set("clip-a", key, {
        maskData: new Uint8Array(400),
        mw: 20,
        mh: 20,
        frameIndex: f,
        modelId: "onnx-rmbg",
        pipelineVersion: 3,
        resolutionKey: "720p",
      });
    }
    expect(cache.currentBytes).toBeLessThanOrEqual(1024);
    expect(cache.size).toBe(2);
    expect(cache.getByFrameIndex("clip-a", 0, "720p", "onnx-rmbg", "auto")).toBeUndefined();
    expect(cache.getByFrameIndex("clip-a", 4, "720p", "onnx-rmbg", "auto")).toBeDefined();
  });

  it("isolates cached masks by promptHash so SAM point updates never hit stale auto masks", () => {
    const cache = new MatteCache(100, 1024 * 1024);
    const ptHash = hashSelectionPrompts([{ type: "point", points: [{ x: 0.5, y: 0.5, label: 1 }] }]);
    const key = cache.makeFrameKey("clip-b", 10, "720p", "onnx-sam", ptHash);
    cache.set("clip-b", key, {
      maskData: new Uint8Array([255, 0, 0, 255]),
      mw: 2,
      mh: 2,
      frameIndex: 10,
      modelId: "onnx-sam",
      pipelineVersion: 3,
      resolutionKey: "720p",
      promptHash: ptHash,
    });

    expect(cache.getByFrameIndex("clip-b", 10, "720p", "onnx-sam", ptHash)).toBeDefined();
    expect(cache.getByFrameIndex("clip-b", 10, "720p", "onnx-sam", "auto")).toBeUndefined();
  });

  it("allocates ~80% of the sliding window ahead in both forward and reverse directions", () => {
    const fwd = computeMatteWindowRange(500, 2000, 100, "forward");
    expect(fwd.startFrame).toBe(481);
    expect(fwd.endFrame).toBe(580);
    expect(fwd.endFrame - 500).toBe(80);

    const rev = computeMatteWindowRange(500, 2000, 100, "reverse");
    expect(rev.startFrame).toBe(420);
    expect(rev.endFrame).toBe(519);
    expect(500 - rev.startFrame).toBe(80);

    expect(timeSecToFrameIndex(1.0, 60)).toBe(60);
  });
});
