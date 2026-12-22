// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { seekVideoDeterministically } from "@/lib/offline-stream-export";

type FrameCallback = (now: number, metadata: { mediaTime: number }) => void;

/** A paused video whose seeks behave as scripted: which frames get presented, and `seeked`. */
class FakeVideo extends EventTarget {
  paused = true;
  seeking = false;
  readyState = 4;
  duration = 10;
  private time = 0;
  private callbacks = new Map<number, FrameCallback>();
  private nextHandle = 1;
  /** mediaTimes presented after each seek; `null` means `seeked` never fires. */
  script: (target: number) => number[] | null = (target) => [target];
  requestVideoFrameCallback?: (cb: FrameCallback) => number = (cb) => {
    this.callbacks.set(this.nextHandle, cb);
    return this.nextHandle++;
  };
  cancelVideoFrameCallback = (handle: number) => {
    this.callbacks.delete(handle);
  };
  pause() {}
  get currentTime() {
    return this.time;
  }
  set currentTime(value: number) {
    this.time = value;
    const frames = this.script(value);
    if (!frames) return;
    this.seeking = true;
    setTimeout(() => {
      this.seeking = false;
      this.dispatchEvent(new Event("seeked"));
      for (const mediaTime of frames) {
        const pending = [...this.callbacks.values()];
        this.callbacks.clear();
        pending.forEach((cb) => cb(0, { mediaTime }));
      }
    }, 1);
  }
  get element() {
    return this as unknown as HTMLVideoElement;
  }
}

/** Runs a seek to completion under fake timers and returns its error, if any. */
async function seek(video: FakeVideo, time: number): Promise<Error | null> {
  const result = seekVideoDeterministically(video.element, time, 30).then(
    () => null,
    (err: Error) => err
  );
  await vi.advanceTimersByTimeAsync(30_000);
  return result;
}

describe("seekVideoDeterministically", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("resolves once the presented frame belongs to the target", async () => {
    const video = new FakeVideo();
    expect(await seek(video, 1)).toBeNull();
  });

  it("throws instead of using a frame from the wrong time", async () => {
    const video = new FakeVideo();
    video.script = () => [3.5];
    expect((await seek(video, 1))?.message).toMatch(/never presented \(got mediaTime 3\.500s\)/);
  });

  it("throws when no frame is presented after a jump", async () => {
    const video = new FakeVideo();
    expect(await seek(video, 1)).toBeNull();
    video.script = () => [];
    expect((await seek(video, 4))?.message).toMatch(/never presented/);
  });

  it("accepts silence when the target is still on the verified frame", async () => {
    const video = new FakeVideo();
    expect(await seek(video, 1)).toBeNull();
    video.script = () => [];
    expect(await seek(video, 1.033)).toBeNull();
  });

  it("accepts silence at 0.033s after starting at 0s", async () => {
    const video = new FakeVideo();
    expect(await seek(video, 0)).toBeNull();
    video.script = () => [];
    expect(await seek(video, 0.033)).toBeNull();
  });

  it("accepts silence near video.duration when the last video frame is earlier", async () => {
    const video = new FakeVideo();
    video.duration = 8.92;
    expect(await seek(video, 8.7)).toBeNull();
    video.script = () => [];
    expect(await seek(video, 8.9)).toBeNull();
  });

  it("retries once on a transient seek timeout and succeeds", async () => {
    const video = new FakeVideo();
    let calls = 0;
    video.script = (target) => {
      calls++;
      return calls === 1 ? null : [target];
    };
    const p = seekVideoDeterministically(video.element, 2.5, 30).then(
      () => null,
      (err: Error) => err
    );
    await vi.advanceTimersByTimeAsync(25_000);
    expect(await p).toBeNull();
    expect(calls).toBe(2);
  });

  it("times out when the seek never completes", async () => {
    const video = new FakeVideo();
    video.script = () => null;
    expect((await seek(video, 2))?.message).toMatch(/timed out/);
  });

  it("relies on the seeked contract where requestVideoFrameCallback does not exist", async () => {
    const video = new FakeVideo();
    video.requestVideoFrameCallback = undefined;
    video.script = () => [];
    expect(await seek(video, 2)).toBeNull();
    video.script = () => null;
    expect((await seek(video, 5))?.message).toMatch(/timed out/);
  });
});
