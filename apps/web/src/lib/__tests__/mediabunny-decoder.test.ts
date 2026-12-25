// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const inputDispose = vi.fn();
  const canDecode = vi.fn(async () => true);
  const getPrimaryVideoTrack = vi.fn(async () => ({ canDecode }));
  const samples = vi.fn();
  return { inputDispose, canDecode, getPrimaryVideoTrack, samples };
});

vi.mock("mediabunny", () => {
  class Input {
    getPrimaryVideoTrack = mocks.getPrimaryVideoTrack;
    dispose = mocks.inputDispose;
  }
  class UrlSource {
    constructor(public url: string) {}
  }
  class VideoSampleSink {
    samples = mocks.samples;
  }
  return {
    ALL_FORMATS: [],
    Input,
    UrlSource,
    VideoSampleSink,
  };
});

import { MediabunnyClipDecoder } from "@/lib/mediabunny-video-decoder";

function makeSample(timestamp: number, duration: number, closedFrames: number[], closedSamples: number[]) {
  return {
    timestamp,
    duration,
    toVideoFrame: vi.fn(() => ({
      timestamp: timestamp * 1e6,
      close: () => closedFrames.push(timestamp),
    })),
    close: vi.fn(() => closedSamples.push(timestamp)),
  };
}

describe("MediabunnyClipDecoder", () => {
  const originalVideoDecoder = globalThis.VideoDecoder;

  beforeEach(() => {
    vi.clearAllMocks();
    (globalThis as unknown as { VideoDecoder: unknown }).VideoDecoder = function VideoDecoderStub() {};
    mocks.canDecode.mockResolvedValue(true);
    mocks.getPrimaryVideoTrack.mockResolvedValue({ canDecode: mocks.canDecode });
  });

  afterEach(() => {
    (globalThis as unknown as { VideoDecoder: unknown }).VideoDecoder = originalVideoDecoder;
  });

  it("returns null when VideoDecoder is unavailable, canDecode is false, or track lookup throws", async () => {
    (globalThis as unknown as { VideoDecoder: unknown }).VideoDecoder = undefined;
    expect(await MediabunnyClipDecoder.open("file:///clip.mp4")).toBeNull();

    (globalThis as unknown as { VideoDecoder: unknown }).VideoDecoder = function VideoDecoderStub() {};
    mocks.canDecode.mockResolvedValueOnce(false);
    expect(await MediabunnyClipDecoder.open("file:///clip.mp4")).toBeNull();
    expect(mocks.inputDispose).toHaveBeenCalledTimes(1);

    mocks.getPrimaryVideoTrack.mockRejectedValueOnce(new Error("bad container"));
    expect(await MediabunnyClipDecoder.open("file:///clip.mp4")).toBeNull();
    expect(mocks.inputDispose).toHaveBeenCalledTimes(2);
  });

  it("caches VideoFrame within [timestamp, timestamp + duration) and closes superseded samples/frames", async () => {
    const closedFrames: number[] = [];
    const closedSamples: number[] = [];
    const dur = 1 / 30;
    const sampleList = [
      makeSample(0, dur, closedFrames, closedSamples),
      makeSample(dur, dur, closedFrames, closedSamples),
      makeSample(2 * dur, dur, closedFrames, closedSamples),
    ];

    mocks.samples.mockImplementation(async function* () {
      for (const s of sampleList) yield s;
    });

    const decoder = await MediabunnyClipDecoder.open("file:///clip.mp4");
    expect(decoder).not.toBeNull();

    // 60fps queries over 30fps samples: frame 0 hits twice, frame 1 hits twice.
    const f0a = await decoder!.decodeAt(0);
    const f0b = await decoder!.decodeAt(1 / 60);
    expect(f0a).toBe(f0b);
    expect(closedFrames).toEqual([]);
    expect(closedSamples).toEqual([0]);

    const f1a = await decoder!.decodeAt(dur);
    const f1b = await decoder!.decodeAt(dur + 1 / 60);
    expect(f1a).toBe(f1b);
    expect(f1a).not.toBe(f0a);
    expect(closedFrames).toEqual([0]);
    expect(closedSamples).toEqual([0, dur]);

    decoder!.dispose();
    expect(closedFrames).toEqual([0, dur]);
    expect(mocks.inputDispose).toHaveBeenCalledTimes(1);
  });

  it("closes skipped intermediate samples without converting to VideoFrame and resets on backward jumps", async () => {
    const closedFrames: number[] = [];
    const closedSamples: number[] = [];
    const s0 = makeSample(0, 0.1, closedFrames, closedSamples);
    const s1 = makeSample(0.1, 0.1, closedFrames, closedSamples);
    const s2 = makeSample(0.2, 0.1, closedFrames, closedSamples);
    const s0Back = makeSample(0, 0.1, closedFrames, closedSamples);

    let pass = 0;
    mocks.samples.mockImplementation(async function* () {
      pass++;
      if (pass === 1) {
        yield s0;
        yield s1;
        yield s2;
      } else {
        yield s0Back;
      }
    });

    const decoder = await MediabunnyClipDecoder.open("file:///clip.mp4");
    await decoder!.decodeAt(0.25);
    expect(s0.toVideoFrame).not.toHaveBeenCalled();
    expect(s1.toVideoFrame).not.toHaveBeenCalled();
    expect(s2.toVideoFrame).toHaveBeenCalledTimes(1);
    expect(closedSamples).toEqual([0, 0.1, 0.2]);

    await decoder!.decodeAt(0.02);
    expect(mocks.samples).toHaveBeenCalledTimes(2);
    expect(closedFrames).toEqual([0.2]);

    decoder!.dispose();
    expect(closedFrames).toEqual([0.2, 0]);
  });

  it("benchmarks sequential decodeAt throughput and frame cleanup", async () => {
    const frameCount = 60;
    const fps = 30;
    const dur = 1 / fps;
    const closedFrames: number[] = [];
    const closedSamples: number[] = [];

    mocks.samples.mockImplementation(async function* () {
      for (let i = 0; i < frameCount; i++) {
        yield makeSample(i * dur, dur, closedFrames, closedSamples);
      }
    });

    const decoder = await MediabunnyClipDecoder.open("file:///bench.mp4");
    const t0 = performance.now();
    for (let i = 0; i < frameCount; i++) {
      await decoder!.decodeAt(i * dur);
    }
    const mbMs = performance.now() - t0;
    decoder!.dispose();

    expect(closedFrames.length).toBe(frameCount);
    expect(closedSamples.length).toBe(frameCount);
    expect(mbMs).toBeLessThan(100);
    console.info(`[bench] ${frameCount} frames: Mediabunny decodeAt=${mbMs.toFixed(2)}ms`);
  });
});
