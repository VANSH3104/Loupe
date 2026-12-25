import { describe, expect, it, vi } from "vitest";
import { composeForegroundCutout } from "../subject-segmentation";
import {
  AIMatteAssistant,
  DEFAULT_MATTE_PARAMS,
  MatteCache,
  MatteEdgeRefiner,
  MatteEditor,
  MatteRequestTracker,
  resolveClipSourceTime,
  resolveClipSpeedAtTime,
  resolveMediaIdentity,
  resolveTimelineTimeFromSourceTime,
} from "../matting";
import { TimelineSyncEngine } from "../timeline-sync";
import { VideoFrameCache, coalescedSeekVideo } from "../video-frame-cache";
import type { TimelineClip } from "@/types/editor";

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

  it("dampens micro-jitter across consecutive frames while snapping on fast motion and seek jumps", () => {
    const maskMock = createMockCanvas();
    const targetMock = createMockCanvas();

    // Frame 1 at t=1.00s: edge pixel at 0.50 confidence
    composeForegroundCutout(
      {} as CanvasImageSource,
      640,
      360,
      new Float32Array([0.5, 0.5, 0.5, 0.5]),
      2,
      2,
      maskMock.canvas,
      targetMock.canvas,
      false,
      { cacheKey: "clip-stabilize", timeSec: 1.0 }
    );
    const alphaFrame1 = maskMock.getStoredImageData()!.data[3];

    // Frame 2 at t=1.04s: tiny +0.025 oscillation (< 0.035 deadzone) -> deadzone damps heavily (alpha stays very close)
    composeForegroundCutout(
      {} as CanvasImageSource,
      640,
      360,
      new Float32Array([0.525, 0.525, 0.525, 0.525]),
      2,
      2,
      maskMock.canvas,
      targetMock.canvas,
      false,
      { cacheKey: "clip-stabilize", timeSec: 1.04 }
    );
    const alphaJitter = maskMock.getStoredImageData()!.data[3];
    expect(Math.abs(alphaJitter - alphaFrame1)).toBeLessThanOrEqual(8);

    // Frame 3 at t=1.08s: fast movement (0.50 -> 0.95) -> snaps immediately
    composeForegroundCutout(
      {} as CanvasImageSource,
      640,
      360,
      new Float32Array([0.95, 0.95, 0.95, 0.95]),
      2,
      2,
      maskMock.canvas,
      targetMock.canvas,
      false,
      { cacheKey: "clip-stabilize", timeSec: 1.08 }
    );
    const alphaFast = maskMock.getStoredImageData()!.data[3];
    expect(alphaFast).toBe(255);

    // Frame 4 after seek jump to t=5.00s: temporal state resets cleanly to new frame
    composeForegroundCutout(
      {} as CanvasImageSource,
      640,
      360,
      new Float32Array([0.1, 0.1, 0.1, 0.1]),
      2,
      2,
      maskMock.canvas,
      targetMock.canvas,
      false,
      { cacheKey: "clip-stabilize", timeSec: 5.0 }
    );
    expect(maskMock.getStoredImageData()!.data[3]).toBe(0);
  });

  it("composites cached Uint8Array masks without re-running temporal smoothing", () => {
    const maskMock = createMockCanvas();
    const targetMock = createMockCanvas();
    const cached = new Uint8Array([0, 255]);

    const ok = composeForegroundCutout(
      {} as CanvasImageSource,
      800,
      600,
      cached,
      2,
      1,
      maskMock.canvas,
      targetMock.canvas,
      false,
      { alreadyStabilized: true }
    );

    expect(ok).toBe(true);
    const img = maskMock.getStoredImageData()!;
    expect(img.data[3]).toBe(0);
    expect(img.data[7]).toBe(255);
  });

  it("interprets natural-language matte instructions nondestructively via AIMatteAssistant", () => {
    const assistant = new AIMatteAssistant();
    const res = assistant.interpret(
      "Remove green halo around hair and restore the missing part of my left shoulder",
      DEFAULT_MATTE_PARAMS
    );
    expect(res.paramPatch.spillRemoval).toBeGreaterThanOrEqual(0.9);
    expect(res.paramPatch.hairDetail).toBeGreaterThan(DEFAULT_MATTE_PARAMS.hairDetail);
    expect(res.addedStrokes).toHaveLength(1);
    expect(res.addedStrokes[0].mode).toBe("add");
  });

  it("supports nondestructive brush undo/redo in MatteEditor and versioned keys in MatteCache", () => {
    const editor = new MatteEditor();
    const stroke = {
      id: "s1",
      mode: "add" as const,
      points: [{ x: 0.4, y: 0.6 }],
      radius: 0.05,
      softness: 0.5,
    };
    editor.pushHistory("clip-1", []);
    expect(editor.canUndo("clip-1")).toBe(true);
    const undone = editor.undo("clip-1", [stroke]);
    expect(undone).toEqual([]);
    expect(editor.canRedo("clip-1")).toBe(true);
    const redone = editor.redo("clip-1", []);
    expect(redone).toHaveLength(1);

    const cache = new MatteCache(10);
    const k = cache.makeKey("clip-1", 1.5, "720p");
    cache.set("clip-1", k, {
      maskData: new Uint8Array([0, 255]),
      mw: 2,
      mh: 1,
      modelId: "mediapipe-selfie-segmenter-v1",
      pipelineVersion: 2,
      resolutionKey: "720p",
    });
    expect(cache.get(k)?.mw).toBe(2);
    cache.clear("clip-1");
    expect(cache.get(k)).toBeUndefined();

    const refiner = new MatteEdgeRefiner();
    const tightAlpha = refiner.confidenceToAlpha(0.5, {
      ...DEFAULT_MATTE_PARAMS,
      edgeShift: -0.8,
    });
    const looseAlpha = refiner.confidenceToAlpha(0.5, {
      ...DEFAULT_MATTE_PARAMS,
      edgeShift: 0.8,
    });
    expect(tightAlpha).toBeLessThan(looseAlpha);
  });

  it("maps timeline time to exact source time across speed, offset, and reverse clips", () => {
    expect(
      resolveClipSourceTime({ start: 2, duration: 4, offset: 1, speed: 1.5, reverse: false }, 4)
    ).toBeCloseTo(4.0, 5);

    expect(
      resolveClipSourceTime({ start: 2, duration: 4, offset: 1, speed: 1.0, reverse: true }, 3)
    ).toBeCloseTo(4.0, 5);
  });

  it("rejects stale async matte requests via MatteRequestTracker", () => {
    const tracker = new MatteRequestTracker();
    const canvas = createMockCanvas().canvas;

    const r1 = tracker.beginRequest(canvas, "clip-a");
    expect(r1.clipChanged).toBe(false);
    expect(tracker.isCurrent(canvas, r1.requestId)).toBe(true);

    const r2 = tracker.beginRequest(canvas, "clip-a");
    expect(r2.clipChanged).toBe(false);
    expect(tracker.isCurrent(canvas, r1.requestId)).toBe(false);
    expect(tracker.isCurrent(canvas, r2.requestId)).toBe(true);

    const r3 = tracker.beginRequest(canvas, "clip-b");
    expect(r3.clipChanged).toBe(true);
    expect(tracker.isCurrent(canvas, r2.requestId)).toBe(false);
    expect(tracker.isCurrent(canvas, r3.requestId)).toBe(true);
  });

  it("integrates variable speed ramps and computes exact inverse timeline mapping", () => {
    const rampClip = {
      start: 5,
      duration: 4,
      offset: 2,
      speed: 1,
      reverse: false,
      speedRamps: [
        { time: 0, speed: 1 },
        { time: 2, speed: 3 },
        { time: 4, speed: 1 },
      ],
    };
    // From t=0..2: average speed = 2x -> 4s of source; from t=2..4: avg speed = 2x -> 4s of source
    expect(resolveClipSourceTime(rampClip, 5)).toBeCloseTo(2, 5);
    expect(resolveClipSourceTime(rampClip, 7)).toBeCloseTo(6, 5);
    expect(resolveClipSourceTime(rampClip, 9)).toBeCloseTo(10, 5);
    expect(resolveClipSpeedAtTime(rampClip, 6)).toBeCloseTo(2, 5);

    // Exact inverse mapping round-trips across speed ramps and reverse playback
    for (const tlTime of [5, 5.5, 6.25, 7, 8.1, 9]) {
      const src = resolveClipSourceTime(rampClip, tlTime);
      expect(resolveTimelineTimeFromSourceTime(rampClip, src)).toBeCloseTo(tlTime, 4);
    }

    const revRampClip = { ...rampClip, reverse: true };
    expect(resolveClipSourceTime(revRampClip, 5)).toBeCloseTo(10, 5);
    expect(resolveClipSourceTime(revRampClip, 7)).toBeCloseTo(6, 5);
    expect(resolveClipSourceTime(revRampClip, 9)).toBeCloseTo(2, 5);
    for (const tlTime of [5, 5.75, 7, 8.5, 9]) {
      const src = resolveClipSourceTime(revRampClip, tlTime);
      expect(resolveTimelineTimeFromSourceTime(revRampClip, src)).toBeCloseTo(tlTime, 4);
    }
  });

  it("uses frame-rate-aware keys and rejects stale frames in MatteCache.getNearest", () => {
    const cache = new MatteCache(20);
    const k60a = cache.makeKey("media-a", 1.0, "720p", 60);
    const k60b = cache.makeKey("media-a", 1.0 + 1 / 60, "720p", 60);
    expect(k60a).not.toBe(k60b);

    cache.set("media-a", k60a, {
      maskData: new Uint8Array([255]),
      mw: 1,
      mh: 1,
      sourceTimeSec: 1.0,
      fps: 60,
      modelId: "mediapipe-selfie-segmenter-v1",
      pipelineVersion: 2,
      resolutionKey: "720p",
    });

    // Within half a 60fps frame (~8ms) hits; 30ms away does not return stale mask
    expect(cache.getNearest("media-a", 1.004, "720p", (1 / 60) * 0.55)?.sourceTimeSec).toBe(1.0);
    expect(cache.getNearest("media-a", 1.03, "720p", (1 / 60) * 0.55)).toBeUndefined();
  });

  it("synchronizes hover, scrub, speed edits, splits, and rVFC frames via TimelineSyncEngine", () => {
    const engine = new TimelineSyncEngine();
    const events: Array<{ time: number; src: number; mode: string; fps: number }> = [];
    const unsub = engine.subscribe((s) => {
      events.push({
        time: s.timelineTimeSec,
        src: s.sourceTimeSec,
        mode: s.mode,
        fps: s.fps,
      });
    });

    const baseClip: TimelineClip = {
      id: "clip-1",
      name: "Interview.mp4",
      start: 2,
      duration: 4,
      offset: 1,
      speed: 2,
      fps: 60,
      trackId: "v1",
      color: "#fff",
      type: "video",
      filePath: "/media/interview.mp4",
    };
    engine.setClips([baseClip]);

    // Real-time hover updates immediately with speed-mapped source time
    engine.updateTimelineState(3.5, "hover", false);
    let snap = engine.getSnapshot();
    expect(snap.mode).toBe("hover");
    expect(snap.sourceTimeSec).toBeCloseTo(4.0, 5);
    expect(snap.fps).toBe(60);
    expect(snap.playbackSpeed).toBe(2);

    // Splitting / duplicating preserves mediaKey so cached frames are reused
    const splitRight: TimelineClip = {
      ...baseClip,
      id: "clip-1-split",
      start: 4,
      duration: 2,
      offset: 5,
      speed: 0.5,
      reverse: true,
    };
    expect(resolveMediaIdentity(splitRight)).toBe(resolveMediaIdentity(baseClip));
    engine.setClips([{ ...baseClip, duration: 2 }, splitRight]);
    engine.updateTimelineState(5, "scrub", false);
    snap = engine.getSnapshot();
    expect(snap.activeClipId).toBe("clip-1-split");
    // Reverse at 0.5x over duration 2 from offset 5: at t=5 (elapsed=1), src = 5 + (2 - 1) * 0.5 = 5.5
    expect(snap.sourceTimeSec).toBeCloseTo(5.5, 5);

    // rVFC frame presentation updates sourceFrameTimestampSec and detects actual FPS
    let rvfcCb: ((now: number, meta: { mediaTime: number }) => void) | null = null;
    const mockVideo = {
      readyState: 4,
      seeking: false,
      currentTime: 5.5,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      requestVideoFrameCallback: vi.fn((cb: any) => {
        rvfcCb = cb;
        return 1;
      }),
      cancelVideoFrameCallback: vi.fn(),
    } as unknown as HTMLVideoElement;

    engine.attachVideoElement(mockVideo);
    engine.updateTimelineState(5, "playback", true);
    rvfcCb!(16, { mediaTime: 5.5 });
    rvfcCb!(32.667, { mediaTime: 5.5 + 1 / 60 });
    snap = engine.getSnapshot();
    expect(snap.sourceFrameTimestampSec).toBeCloseTo(5.5 + 1 / 60, 5);
    expect(snap.fps).toBeCloseTo(60, 0);
    expect(events.length).toBeGreaterThanOrEqual(4);

    unsub();
    engine.dispose();
  });

  it("handles 0.25x/0.5x/1x/1.5x/2x, VFR, rapid scrub, clip moves/trims/undo, and measures sync overhead", () => {
    const engine = new TimelineSyncEngine();
    const speeds = [0.25, 0.5, 1, 1.5, 2];
    for (const s of speeds) {
      const clip: TimelineClip = {
        id: `clip-${s}`,
        name: "Test.mp4",
        start: 10,
        duration: 8,
        offset: 2,
        speed: s,
        fps: 24,
        trackId: "v1",
        color: "#000",
        type: "video",
        filePath: "/media/test.mp4",
      };
      engine.setClips([clip]);
      engine.updateTimelineState(14, "playback", true);
      expect(engine.getSnapshot().sourceTimeSec).toBeCloseTo(2 + 4 * s, 5);
    }

    // VFR frame deltas (e.g. 24fps -> 60fps -> 30fps) update detected fps and frameDurationSec
    let rvfcCb: ((now: number, meta: { mediaTime: number }) => void) | null = null;
    const vfrVideo = {
      readyState: 4,
      seeking: false,
      currentTime: 0,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      requestVideoFrameCallback: vi.fn((cb: any) => {
        rvfcCb = cb;
        return 1;
      }),
      cancelVideoFrameCallback: vi.fn(),
    } as unknown as HTMLVideoElement;

    engine.attachVideoElement(vfrVideo);
    engine.updateTimelineState(10, "playback", true);
    rvfcCb!(0, { mediaTime: 2.0 });
    rvfcCb!(41.6, { mediaTime: 2.0416 }); // ~24fps
    expect(engine.getSnapshot().frameDurationSec).toBeCloseTo(0.0416, 3);
    rvfcCb!(58.3, { mediaTime: 2.0416 + 1 / 60 }); // VFR switch to 60fps
    expect(engine.getSnapshot().frameDurationSec).toBeCloseTo(1 / 60, 3);

    // Rapid forward/backward scrubbing across 200 positions + undo/redo clip restore
    const t0 = performance.now();
    for (let i = 0; i < 200; i++) {
      const pos = i % 2 === 0 ? 10 + (i % 8) * 0.5 : 17.5 - (i % 8) * 0.5;
      engine.updateTimelineState(pos, "scrub", false);
    }
    const syncElapsedMs = performance.now() - t0;
    expect(syncElapsedMs).toBeLessThan(50);

    // Undo speed change: restoring previous clip array immediately updates sourceTimeSec
    const originalClip: TimelineClip = {
      id: "clip-undo",
      name: "Test.mp4",
      start: 0,
      duration: 10,
      offset: 0,
      speed: 1,
      trackId: "v1",
      color: "#000",
      type: "video",
    };
    const spedUpClip: TimelineClip = { ...originalClip, speed: 2, duration: 5 };
    engine.setClips([spedUpClip]);
    engine.updateTimelineState(3, "scrub", false);
    expect(engine.getSnapshot().sourceTimeSec).toBeCloseTo(6, 5);
    engine.setClips([originalClip]);
    expect(engine.getSnapshot().sourceTimeSec).toBeCloseTo(3, 5);

    // Measure composeForegroundCutout compositing overhead on 256x256 mask
    const mw = 256;
    const mh = 256;
    const mask = new Float32Array(mw * mh).fill(0.8);
    const maskMock = createMockCanvas(mw, mh);
    const targetMock = createMockCanvas(1280, 720);
    const c0 = performance.now();
    const ok = composeForegroundCutout(
      {} as CanvasImageSource,
      1280,
      720,
      mask,
      mw,
      mh,
      maskMock.canvas,
      targetMock.canvas,
      false,
      { cacheKey: "perf-test", timeSec: 0.1 }
    );
    const composeMs = performance.now() - c0;
    expect(ok).toBe(true);
    expect(composeMs).toBeLessThan(100);

    engine.dispose();
  });

  it("coalesces rapid paused seeks without aborting in-flight decodes and caches timestamped frames", () => {
    const listeners = new Map<string, Array<() => void>>();
    const assignedTimes: number[] = [];
    let currentT = 0;
    let isSeeking = false;

    const mockVideo = {
      readyState: 4,
      get currentTime() {
        return currentT;
      },
      set currentTime(val: number) {
        assignedTimes.push(val);
        currentT = val;
        isSeeking = true;
      },
      get seeking() {
        return isSeeking;
      },
      addEventListener: (ev: string, fn: () => void) => {
        const list = listeners.get(ev) ?? [];
        list.push(fn);
        listeners.set(ev, list);
      },
      removeEventListener: vi.fn(),
    } as unknown as HTMLVideoElement;

    const settled: number[] = [];
    coalescedSeekVideo(mockVideo, 1.0, (_v, t) => settled.push(t));
    // First seek starts immediately
    expect(assignedTimes).toEqual([1.0]);

    // Rapid hover seeks while first seek is still decoding do NOT abort it
    coalescedSeekVideo(mockVideo, 1.5);
    coalescedSeekVideo(mockVideo, 2.0);
    coalescedSeekVideo(mockVideo, 2.75);
    expect(assignedTimes).toEqual([1.0]);

    // When first seek settles, latest pending (2.75) is immediately dispatched
    isSeeking = false;
    listeners.get("seeked")?.forEach((fn) => fn());
    expect(assignedTimes).toEqual([1.0, 2.75]);
    expect(settled).toEqual([1.0]);

    // Second seek settles
    isSeeking = false;
    listeners.get("seeked")?.forEach((fn) => fn());
    expect(settled).toEqual([1.0, 2.75]);

    // VideoFrameCache LRU + close() eviction + getNearest tolerance
    const closed: string[] = [];
    const frameCache = new VideoFrameCache(2);
    const mkBitmap = (id: string) =>
      ({ close: () => closed.push(id) }) as unknown as ImageBitmap;

    frameCache.set(frameCache.makeKey("m1", 1.0, 30), {
      bitmap: mkBitmap("f1"),
      mediaKey: "m1",
      sourceTimeSec: 1.0,
      width: 1280,
      height: 720,
    });
    frameCache.set(frameCache.makeKey("m1", 2.0, 30), {
      bitmap: mkBitmap("f2"),
      mediaKey: "m1",
      sourceTimeSec: 2.0,
      width: 1280,
      height: 720,
    });
    frameCache.set(frameCache.makeKey("m1", 3.0, 30), {
      bitmap: mkBitmap("f3"),
      mediaKey: "m1",
      sourceTimeSec: 3.0,
      width: 1280,
      height: 720,
    });

    expect(closed).toEqual(["f1"]);
    expect(frameCache.getNearest("m1", 2.005, 1 / 60)?.sourceTimeSec).toBe(2.0);
    expect(frameCache.getNearest("m1", 2.1, 1 / 60)).toBeUndefined();
    frameCache.clear("m1");
    expect(closed).toEqual(["f1", "f3", "f2"]);
  });

  it("reuses pooled ImageData per maskCanvas when dimensions match and reallocates on resize", () => {
    const maskMock = createMockCanvas(2, 2);
    const createSpy = vi.spyOn(maskMock.ctx, "createImageData");
    const targetMock = createMockCanvas(0, 0);
    const fakeSource = {} as CanvasImageSource;

    composeForegroundCutout(
      fakeSource,
      100,
      100,
      new Float32Array([0.1, 0.9, 0.5, 0.8]),
      2,
      2,
      maskMock.canvas,
      targetMock.canvas,
      false,
      { alreadyStabilized: true }
    );
    composeForegroundCutout(
      fakeSource,
      100,
      100,
      new Float32Array([0.9, 0.1, 0.2, 0.4]),
      2,
      2,
      maskMock.canvas,
      targetMock.canvas,
      false,
      { alreadyStabilized: true }
    );
    expect(createSpy).toHaveBeenCalledTimes(1);

    composeForegroundCutout(
      fakeSource,
      100,
      100,
      new Float32Array(9),
      3,
      3,
      maskMock.canvas,
      targetMock.canvas,
      false,
      { alreadyStabilized: true }
    );
    expect(createSpy).toHaveBeenCalledTimes(2);
  });

  it("skips getImageData when brushCanvas is empty", () => {
    const maskMock = createMockCanvas(2, 2);
    const targetMock = createMockCanvas(0, 0);
    const getImageDataSpy = vi.fn();
    const emptyBrushCanvas = {
      width: 0,
      height: 0,
      getContext: () => ({ getImageData: getImageDataSpy }),
    } as unknown as HTMLCanvasElement;

    const ok = composeForegroundCutout(
      {} as CanvasImageSource,
      100,
      100,
      new Float32Array([0.2, 0.8, 0.4, 0.6]),
      2,
      2,
      maskMock.canvas,
      targetMock.canvas,
      false,
      { alreadyStabilized: true, brushCanvas: emptyBrushCanvas }
    );

    expect(ok).toBe(true);
    expect(getImageDataSpy).not.toHaveBeenCalled();
  });
});
