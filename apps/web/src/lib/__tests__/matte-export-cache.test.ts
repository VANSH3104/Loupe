import { describe, expect, it } from "vitest";
import {
  EXPORT_INFERENCE_EDGE,
  MATTING_PIPELINE_VERSION,
  MatteCache,
  MAX_INFERENCE_EDGE,
  PREVIEW_RESOLUTION_KEY,
  inferenceEdgeForResolutionKey,
  matteResolutionKey,
} from "../matting";

const engine = "onnx-rmbg";

function store(cache: MatteCache, resolutionKey: string, frameIndex: number, fps: number) {
  cache.set("clip", cache.makeFrameKey("clip", frameIndex, resolutionKey, engine, "auto"), {
    maskData: new Uint8Array(4),
    mw: 2,
    mh: 2,
    frameIndex,
    sourceTimeSec: frameIndex / fps,
    fps,
    modelId: engine,
    pipelineVersion: MATTING_PIPELINE_VERSION,
    resolutionKey,
    promptHash: "auto",
  });
}

function lookup(cache: MatteCache, quality: "preview" | "export", frameIndex: number, fps: number) {
  return cache.findForRender({
    clipKey: "clip",
    quality,
    resolutionKey: matteResolutionKey(quality, 1920, 1080),
    frameIndex,
    timeSec: frameIndex / fps,
    engineIds: [engine],
    promptHash: "auto",
  });
}

describe("matte cache determinism", () => {
  it("never gives export a preview matte of the same frame", () => {
    const cache = new MatteCache();
    store(cache, PREVIEW_RESOLUTION_KEY, 30, 30);

    expect(lookup(cache, "preview", 30, 30)).toBeDefined();
    expect(lookup(cache, "export", 30, 30)).toBeUndefined();

    store(cache, matteResolutionKey("export", 1920, 1080), 30, 30);
    expect(lookup(cache, "export", 30, 30)?.resolutionKey).toBe("export:1920x1080");
  });

  it("does not match an export matte by a frame index counted at another fps", () => {
    const cache = new MatteCache();
    store(cache, matteResolutionKey("export", 1920, 1080), 24, 24);

    // Frame 24 is 1.0s at 24fps but 0.8s at 30fps.
    expect(lookup(cache, "export", 24, 30)).toBeUndefined();
    expect(lookup(cache, "export", 30, 30)).toBeDefined();
  });

  it("infers at the edge that belongs to the resolution key", () => {
    expect(inferenceEdgeForResolutionKey(PREVIEW_RESOLUTION_KEY)).toBe(MAX_INFERENCE_EDGE);
    expect(inferenceEdgeForResolutionKey(matteResolutionKey("export", 640, 360))).toBe(
      EXPORT_INFERENCE_EDGE
    );
  });
});
