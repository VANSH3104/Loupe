import { ALL_FORMATS, Input, UrlSource, VideoSampleSink, type VideoSample } from "mediabunny";

const TIMESTAMP_EPSILON = 1e-6;
const FORWARD_JUMP_THRESHOLD_SEC = 1.0;

/**
 * Sequential-first WebCodecs video decoder backed by Mediabunny.
 * Caches the active `VideoFrame` across sub-frame timestamps and closes every
 * superseded `VideoSample` and `VideoFrame` immediately to bound GPU memory.
 */
export class MediabunnyClipDecoder {
  private readonly input: Input;
  private readonly sink: VideoSampleSink;
  private iterator: AsyncGenerator<VideoSample, void, unknown> | null = null;
  private currentFrame: VideoFrame | null = null;
  private currentStart = -Infinity;
  private currentEnd = -Infinity;
  private disposed = false;
  private orientedCanvas: OffscreenCanvas | HTMLCanvasElement | null = null;
  private orientedCtx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null = null;

  private constructor(input: Input, sink: VideoSampleSink) {
    this.input = input;
    this.sink = sink;
  }

  /**
   * Opens `url` with Mediabunny and returns a decoder if the primary video track
   * exists and is decodable by WebCodecs; otherwise disposes and returns `null`.
   */
  static async open(url: string): Promise<MediabunnyClipDecoder | null> {
    if (typeof VideoDecoder === "undefined") return null;
    const input = new Input({ formats: ALL_FORMATS, source: new UrlSource(url) });
    try {
      const track = await input.getPrimaryVideoTrack();
      if (!track || !(await track.canDecode())) {
        input.dispose();
        return null;
      }
      return new MediabunnyClipDecoder(input, new VideoSampleSink(track));
    } catch {
      input.dispose();
      return null;
    }
  }

  /**
   * Decodes (or returns the cached) `VideoFrame` at `timeSec`.
   * The returned `VideoFrame` is owned by this decoder and closed on the next
   * frame advance or `dispose()`.
   */
  async decodeAt(timeSec: number): Promise<VideoFrame | null> {
    if (this.disposed) return null;
    const t = Math.max(0, Number.isFinite(timeSec) ? timeSec : 0);

    if (
      this.currentFrame !== null &&
      t >= this.currentStart - TIMESTAMP_EPSILON &&
      t < this.currentEnd - TIMESTAMP_EPSILON
    ) {
      return this.currentFrame;
    }

    const jumpedBackward = t < this.currentStart - TIMESTAMP_EPSILON;
    const jumpedFarForward =
      this.currentFrame !== null && t - this.currentEnd > FORWARD_JUMP_THRESHOLD_SEC;

    if (jumpedBackward || jumpedFarForward) {
      await this.resetIterator();
    }

    if (!this.iterator) {
      this.iterator = this.sink.samples(t);
    }

    let candidate: VideoSample | null = null;
    while (!this.disposed) {
      const step = await this.iterator.next();
      if (step.done) break;
      const sample = step.value;
      const start = sample.timestamp;
      const end = start + Math.max(0, sample.duration);

      if (end <= t + TIMESTAMP_EPSILON && sample.duration > 0) {
        candidate?.close();
        candidate = sample;
        continue;
      }

      candidate?.close();
      candidate = sample;
      break;
    }

    if (!candidate) {
      return this.currentFrame;
    }

    const start = candidate.timestamp;
    const end = start + Math.max(0, candidate.duration);
    let nextFrame: VideoFrame;
    try {
      if (candidate.rotation !== 0 || candidate.flip) {
        const dw = Math.max(1, candidate.displayWidth || candidate.codedWidth);
        const dh = Math.max(1, candidate.displayHeight || candidate.codedHeight);
        if (!this.orientedCanvas) {
          this.orientedCanvas =
            typeof OffscreenCanvas !== "undefined"
              ? new OffscreenCanvas(dw, dh)
              : document.createElement("canvas");
          this.orientedCtx = this.orientedCanvas.getContext("2d") as
            | OffscreenCanvasRenderingContext2D
            | CanvasRenderingContext2D
            | null;
        }
        if (this.orientedCanvas.width !== dw) this.orientedCanvas.width = dw;
        if (this.orientedCanvas.height !== dh) this.orientedCanvas.height = dh;
        if (this.orientedCtx) {
          this.orientedCtx.clearRect(0, 0, dw, dh);
          candidate.draw(this.orientedCtx, 0, 0, dw, dh);
          nextFrame = new VideoFrame(this.orientedCanvas, {
            timestamp: candidate.microsecondTimestamp,
            duration: candidate.microsecondDuration || undefined,
          });
        } else {
          nextFrame = candidate.toVideoFrame();
        }
      } else {
        nextFrame = candidate.toVideoFrame();
      }
    } finally {
      candidate.close();
    }

    if (this.disposed) {
      nextFrame.close();
      return null;
    }

    this.currentFrame?.close();
    this.currentFrame = nextFrame;
    this.currentStart = Math.min(t, start);
    this.currentEnd = end;
    return this.currentFrame;
  }

  private async resetIterator(): Promise<void> {
    const it = this.iterator;
    this.iterator = null;
    if (it) {
      try {
        await it.return(undefined);
      } catch {
        // Ignore iterator teardown errors during seek resets.
      }
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.currentFrame?.close();
    this.currentFrame = null;
    this.orientedCtx = null;
    this.orientedCanvas = null;
    const it = this.iterator;
    this.iterator = null;
    if (it) {
      void it.return(undefined).catch(() => undefined);
    }
    this.input.dispose();
  }
}
