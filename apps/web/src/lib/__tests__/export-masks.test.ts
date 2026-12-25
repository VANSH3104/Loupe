// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

const render = vi.fn(async (..._args: unknown[]) => true);
const canvases = new Map<string, HTMLCanvasElement>();
const canvasFor = (key: string) => {
  if (!canvases.has(key)) canvases.set(key, document.createElement("canvas"));
  return canvases.get(key)!;
};

vi.mock("@/lib/subject-segmentation", () => ({
  renderForegroundPersonMask: (...args: unknown[]) => render(...args),
  getClipMatteBuffers: (id: string) => ({ cutout: canvasFor(`cutout:${id}`) }),
  getRefinedMatteFrame: (id: string) => ({ canvas: canvasFor(`refined:${id}`) }),
  getSubjectAlphaMaskCanvas: (id: string) => canvasFor(`subject:${id}`),
  getEffectAlphaMaskCanvas: (id: string) => canvasFor(`effect:${id}`),
  getTextAlphaMaskCanvas: (id: string) => canvasFor(`text:${id}`),
}));

import { renderExportMasks } from "@/lib/export-masks";
import { resolveClipSourceTime, resolveMediaIdentity } from "@/lib/matting";
import { buildFramePlan } from "@/lib/unified-webgl-compositor";
import type { TimelineClip } from "@/types/editor";

const video = (id: string, trackId: string, extra: Partial<TimelineClip> = {}) =>
  ({ id, name: id, trackId, type: "video", url: `${id}.mp4`, start: 0, duration: 5, ...extra }) as TimelineClip;
const matte = { enabled: true, outputMode: "cutout", strokes: [] } as unknown as TimelineClip["matte"];

/** Clips with `media: false` have no element to segment, like scenes and text. */
const run = (clips: TimelineClip[], media: (id: string) => boolean = () => true) =>
  renderExportMasks({
    plan: buildFramePlan(clips, 1, ["v2", "v1"]),
    timeSec: 1,
    fps: 30,
    quality: "export",
    resolveMedia: (id) => (media(id) ? document.createElement("video") : null),
  });

describe("renderExportMasks", () => {
  beforeEach(() => {
    render.mockReset();
    render.mockResolvedValue(true);
  });

  it("segments every matted clip, not only the bottom one", async () => {
    const out = await run([video("a", "v1", { matte }), video("b", "v2", { matte })]);
    expect(render).toHaveBeenCalledTimes(2);
    expect(out.resolveMask("a")).toBe(canvasFor("refined:a"));
    expect(out.resolveMask("b")).toBe(canvasFor("refined:b"));
  });

  it("computes the behind-text mask on the top layer without matting it", async () => {
    const text = { id: "t", name: "t", trackId: "v2", type: "text", start: 0, duration: 5,
      textOverlay: { text: "hi", behindSubject: true } } as unknown as TimelineClip;
    const out = await run([video("a", "v1"), video("b", "v2"), text]);
    expect(render).toHaveBeenCalledTimes(1);
    expect(out.masks.textInvertedMask?.("b")).toBe(canvasFor("text:b"));
    expect(out.masks.textInvertedMask?.("a")).toBeNull();
    expect(out.resolveMask("b")).toBeNull();
  });

  // The matte cache is keyed by media identity, source frame, fps, resolution and engine.
  // Preview fills it under `resolveMediaIdentity`; export must ask with the same inputs.
  it("asks for the matte with the preview's cache identity, source frame, fps and engine", async () => {
    const clip = video("a", "v1", {
      filePath: "C:/media/a.mp4",
      start: 0.5,
      sourceIn: 2,
      speed: 2,
      matte: { ...matte, engine: "onnx-rvm" } as unknown as TimelineClip["matte"],
    });
    await run([clip]);
    const [, , cacheKey, options] = render.mock.calls[0] as [unknown, unknown, string, Record<string, unknown>];
    expect(cacheKey).toBe(resolveMediaIdentity(clip));
    expect(options.mediaKey).toBe(resolveMediaIdentity(clip));
    expect(options.timeSec).toBe(resolveClipSourceTime(clip, 1));
    expect(options.fps).toBe(30);
    expect(options.quality).toBe("export");
    expect((options.matteState as { engine: string }).engine).toBe("onnx-rvm");
  });

  it("computes the behind-subject mask for a behind-person scene", async () => {
    const scene = { id: "s", name: "s", trackId: "v2", type: "scene", start: 0, duration: 5,
      sceneConfig: { behindSubject: true, mode: "overlay" } } as unknown as TimelineClip;
    const out = await run([video("a", "v1"), scene], (id) => id !== "s");
    expect(out.masks.textInvertedMask?.("a")).toBe(canvasFor("text:a"));
  });

  it("reports a clip whose segmentation failed and gives it no mask", async () => {
    render.mockResolvedValueOnce(false);
    const out = await run([video("a", "v1", { matte })]);
    expect(out.failedClips).toEqual(["a"]);
    expect(out.resolveMask("a")).toBeNull();
  });

  it("segments clips with distinct mediaKeys concurrently", async () => {
    const started: string[] = [];
    const resolvers = new Map<string, (ok: boolean) => void>();
    render.mockImplementation((_source, _cutout, _mediaKey, opts) => {
      const { clipId } = opts as { clipId: string };
      started.push(clipId);
      return new Promise<boolean>((resolve) => {
        resolvers.set(clipId, resolve);
      });
    });

    const promise = run([video("a", "v1", { matte }), video("b", "v2", { matte })]);
    await Promise.resolve();
    expect(started).toEqual(["a", "b"]);

    resolvers.get("a")!(true);
    resolvers.get("b")!(true);
    const out = await promise;
    expect(out.resolveMask("a")).toBe(canvasFor("refined:a"));
    expect(out.resolveMask("b")).toBe(canvasFor("refined:b"));
  });

  it("segments clips sharing a mediaKey sequentially", async () => {
    const events: string[] = [];
    const resolvers = new Map<string, (ok: boolean) => void>();
    render.mockImplementation((_source, _cutout, _mediaKey, opts) => {
      const { clipId } = opts as { clipId: string };
      events.push(`start:${clipId}`);
      return new Promise<boolean>((resolve) => {
        resolvers.set(clipId, (ok) => {
          events.push(`end:${clipId}`);
          resolve(ok);
        });
      });
    });

    const promise = run([
      video("a", "v1", { matte, url: "shared.mp4" }),
      video("b", "v2", { matte, url: "shared.mp4" }),
    ]);
    await Promise.resolve();
    expect(events).toEqual(["start:a"]);

    resolvers.get("a")!(true);
    await new Promise((r) => setTimeout(r, 0));
    expect(events).toEqual(["start:a", "end:a", "start:b"]);

    resolvers.get("b")!(true);
    await promise;
    expect(events).toEqual(["start:a", "end:a", "start:b", "end:b"]);
  });

  it("preserves deterministic failedClips order when later-resolved clips fail first", async () => {
    const resolvers = new Map<string, (ok: boolean) => void>();
    render.mockImplementation((_source, _cutout, _mediaKey, opts) => {
      const { clipId } = opts as { clipId: string };
      return new Promise<boolean>((resolve) => {
        resolvers.set(clipId, resolve);
      });
    });

    const promise = run([video("a", "v1", { matte }), video("b", "v2", { matte })]);
    await Promise.resolve();

    resolvers.get("b")!(false);
    resolvers.get("a")!(false);
    const out = await promise;
    expect(out.failedClips).toEqual(["a", "b"]);
  });

  it("accepts HTMLCanvasElement and VideoFrame sources for segmentation", async () => {
    const canvasSource = document.createElement("canvas");
    class MockVideoFrame {}
    const videoFrameSource = new MockVideoFrame();
    vi.stubGlobal("VideoFrame", MockVideoFrame);
    try {
      const out = await renderExportMasks({
        plan: buildFramePlan([video("a", "v1", { matte }), video("b", "v2", { matte })], 1, ["v2", "v1"]),
        timeSec: 1,
        fps: 30,
        quality: "export",
        resolveMedia: (id) => (id === "a" ? canvasSource : videoFrameSource),
      });
      expect(render).toHaveBeenCalledTimes(2);
      expect(out.resolveMask("a")).toBe(canvasFor("refined:a"));
      expect(out.resolveMask("b")).toBe(canvasFor("refined:b"));
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
