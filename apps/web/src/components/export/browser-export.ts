/**
 * Browser (no FFmpeg) WebM export. Frames are rendered one by one with the same renderer as the
 * desktop export and encoded with WebCodecs at exact timestamps, so pacing never depends on
 * how fast the machine renders. Audio is mixed offline and encoded as Opus.
 */
import type { TimelineClip, TimelineTrack } from "@/types/editor";
import type { CaptionCue, CaptionStyleId } from "@/lib/captions-engine";
import type { CreativeElement } from "@/lib/elements";
import {
  buildStreamAudioClips,
  computeExportFrameCount,
  createExportFrameRenderer,
  type StreamAudioClipPayload,
} from "@/lib/offline-stream-export";
import { getFastPlayableUrl } from "@/lib/subject-segmentation";
import { muxWebm, type WebmPacket } from "./webm-muxer";

const SAMPLE_RATE = 48000;
const OPUS_FRAME = 960;

export interface BrowserExportOptions {
  /** Clips to draw (hidden tracks already removed). */
  clips: TimelineClip[];
  /** Every clip, for the audio mix. */
  audioSourceClips: TimelineClip[];
  tracks: TimelineTrack[];
  elements?: readonly CreativeElement[];
  captionCues?: CaptionCue[];
  captionStyleId?: CaptionStyleId;
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  videoBitrateBps: number;
  audioBitrateBps: number;
  onProgress: (percent: number) => void;
  onFrame?: (canvas: HTMLCanvasElement, timeSec: number) => void;
  isCancelled?: () => boolean;
}

export interface BrowserExportResult {
  blob: Blob;
  /** Things that could not be included. */
  warnings: string[];
}

/** Fade gain of one audio span as `[timeline time, gain]` points to ramp between. */
export function fadeGainPoints(clip: StreamAudioClipPayload): Array<[number, number]> {
  const offset = clip.envelope_offset ?? 0;
  const parentStart = clip.start - offset;
  const parentLength = clip.envelope_duration ?? clip.duration;
  const fadeIn = clip.fade_in && clip.fade_in > 0.02 ? clip.fade_in : 0;
  const fadeOut = clip.fade_out && clip.fade_out > 0.02 ? clip.fade_out : 0;
  const end = clip.start + clip.duration;
  const gainAt = (t: number) => {
    const local = t - parentStart;
    let gain = clip.volume;
    if (fadeIn) gain *= Math.max(0, Math.min(1, local / fadeIn));
    if (fadeOut) gain *= Math.max(0, Math.min(1, (parentLength - local) / fadeOut));
    return gain;
  };
  return [clip.start, parentStart + fadeIn, parentStart + parentLength - fadeOut, end]
    .filter((t) => t >= clip.start && t <= end)
    .sort((a, b) => a - b)
    .map((t) => [t, gainAt(t)]);
}

async function mixAudio(
  clips: StreamAudioClipPayload[],
  durationSec: number,
  warnings: string[]
): Promise<AudioBuffer | null> {
  if (clips.length === 0) return null;
  if (typeof OfflineAudioContext === "undefined") {
    warnings.push("Audio left out: this browser cannot mix audio offline.");
    return null;
  }
  const ctx = new OfflineAudioContext(2, Math.max(1, Math.round(durationSec * SAMPLE_RATE)), SAMPLE_RATE);
  const decoded = new Map<string, AudioBuffer | null>();
  let scheduled = 0;

  for (const clip of clips) {
    let buffer = decoded.get(clip.file_path);
    if (buffer === undefined) {
      try {
        const response = await fetch(getFastPlayableUrl(clip.file_path) || clip.file_path);
        buffer = await ctx.decodeAudioData(await response.arrayBuffer());
      } catch {
        buffer = null;
        warnings.push(`No decodable audio in ${clip.file_path.split(/[/\\]/).pop()}.`);
      }
      decoded.set(clip.file_path, buffer);
    }
    if (!buffer) continue;

    const span = clip.duration * clip.speed;
    let source = buffer;
    let offset = clip.source_in;
    if (clip.reverse) {
      const first = Math.floor(clip.source_in * buffer.sampleRate);
      const length = Math.max(1, Math.min(buffer.length - first, Math.round(span * buffer.sampleRate)));
      if (length <= 1) continue;
      source = ctx.createBuffer(buffer.numberOfChannels, length, buffer.sampleRate);
      for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
        source.copyToChannel(buffer.getChannelData(channel).slice(first, first + length).reverse(), channel);
      }
      offset = 0;
    }

    const node = ctx.createBufferSource();
    node.buffer = source;
    // Resampling: unlike the desktop mix (`atempo`), pitch follows the speed.
    node.playbackRate.value = clip.speed;
    const gain = ctx.createGain();
    fadeGainPoints(clip).forEach(([time, value], i) => {
      if (i === 0) gain.gain.setValueAtTime(value, time);
      else gain.gain.linearRampToValueAtTime(value, time);
    });
    node.connect(gain).connect(ctx.destination);
    node.start(clip.start, offset, span);
    scheduled++;
  }
  if (scheduled === 0) return null;
  const mix = await ctx.startRendering();
  for (let channel = 0; channel < mix.numberOfChannels; channel++) {
    const data = mix.getChannelData(channel);
    for (let i = 0; i < data.length; i++) data[i] = Math.max(-0.98, Math.min(0.98, data[i]));
  }
  return mix;
}

async function encodeOpus(
  mix: AudioBuffer,
  bitrate: number,
  warnings: string[]
): Promise<{ packets: WebmPacket[]; codecPrivate?: Uint8Array } | null> {
  const config = { codec: "opus", sampleRate: SAMPLE_RATE, numberOfChannels: 2, bitrate };
  const supported =
    typeof AudioEncoder !== "undefined" && (await AudioEncoder.isConfigSupported(config)).supported;
  if (!supported) {
    warnings.push("Audio left out: this browser cannot encode Opus.");
    return null;
  }
  const packets: WebmPacket[] = [];
  let codecPrivate: Uint8Array | undefined;
  let failure: Error | null = null;
  const encoder = new AudioEncoder({
    output: (chunk, metadata) => {
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      packets.push({ data, timestampUs: chunk.timestamp, keyframe: true });
      const description = metadata?.decoderConfig?.description;
      if (description) {
        codecPrivate = new Uint8Array(
          ArrayBuffer.isView(description) ? description.buffer.slice(description.byteOffset, description.byteOffset + description.byteLength) : description.slice(0)
        );
      }
    },
    error: (err) => {
      failure = err;
    },
  });
  encoder.configure(config);
  const left = mix.getChannelData(0);
  const right = mix.getChannelData(1);
  for (let at = 0; at < mix.length; at += OPUS_FRAME) {
    const frames = Math.min(OPUS_FRAME, mix.length - at);
    const planar = new Float32Array(frames * 2);
    planar.set(left.subarray(at, at + frames), 0);
    planar.set(right.subarray(at, at + frames), frames);
    const data = new AudioData({
      format: "f32-planar",
      sampleRate: SAMPLE_RATE,
      numberOfFrames: frames,
      numberOfChannels: 2,
      timestamp: Math.round((at / SAMPLE_RATE) * 1e6),
      data: planar,
    });
    encoder.encode(data);
    data.close();
  }
  await encoder.flush();
  encoder.close();
  if (failure) throw failure;
  return { packets, codecPrivate };
}

async function pickVideoCodec(config: Omit<VideoEncoderConfig, "codec">) {
  const level = config.width * config.height > 2_228_224 ? "51" : "41";
  for (const [codec, container] of [
    [`vp09.00.${level}.08`, "V_VP9"],
    ["vp8", "V_VP8"],
  ] as const) {
    if ((await VideoEncoder.isConfigSupported({ ...config, codec })).supported) {
      return { codec, container };
    }
  }
  throw new Error("This browser cannot encode VP9 or VP8 video at this size.");
}

export async function renderBrowserWebmExport(options: BrowserExportOptions): Promise<BrowserExportResult> {
  const { fps, onProgress, onFrame, isCancelled } = options;
  if (typeof VideoEncoder === "undefined" || typeof VideoFrame === "undefined") {
    throw new Error("Browser export needs WebCodecs. Use a current browser or the desktop app.");
  }
  const totalFrames = computeExportFrameCount(options.durationSec, fps);
  const durationSec = totalFrames / fps;
  const warnings: string[] = [];

  const renderer = await createExportFrameRenderer({
    clips: options.clips,
    trackOrderIds: options.tracks.map((t) => t.id),
    captionCues: options.captionCues,
    captionStyleId: options.captionStyleId,
    elements: options.elements,
    width: options.width,
    height: options.height,
    fps,
  });

  const packets: WebmPacket[] = [];
  let failure: Error | null = null;
  let encoder: VideoEncoder | null = null;
  try {
    const { width, height, canvas } = renderer;
    const base = { width, height, bitrate: Math.max(500_000, options.videoBitrateBps), framerate: fps };
    const { codec, container } = await pickVideoCodec(base);
    encoder = new VideoEncoder({
      output: (chunk) => {
        const data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        packets.push({ data, timestampUs: chunk.timestamp, keyframe: chunk.type === "key" });
      },
      error: (err) => {
        failure = err;
      },
    });
    encoder.configure({ ...base, codec });

    const keyInterval = Math.max(1, Math.round(fps * 2));
    for (let i = 0; i < totalFrames; i++) {
      if (isCancelled?.()) throw new Error("Export cancelled by user");
      if (failure) throw failure;
      const t = i / fps;
      await renderer.renderAt(t);
      const frame = new VideoFrame(canvas, {
        timestamp: Math.round(t * 1e6),
        duration: Math.round(1e6 / fps),
      });
      encoder.encode(frame, { keyFrame: i % keyInterval === 0 });
      frame.close();
      while (encoder.encodeQueueSize > 8 && !failure) {
        await new Promise((resolve) => setTimeout(resolve, 4));
      }
      if (i % 4 === 0 || i === totalFrames - 1) onFrame?.(canvas, t);
      onProgress(Math.round(((i + 1) / totalFrames) * 90));
    }
    await encoder.flush();
    if (failure) throw failure;

    const audioClips = buildStreamAudioClips(
      options.audioSourceClips.map((c) => ({ ...c, filePath: c.url || c.filePath })),
      options.tracks,
      (path) => path || null
    );
    const mix = await mixAudio(audioClips, durationSec, warnings);
    const audio = mix ? await encodeOpus(mix, options.audioBitrateBps, warnings) : null;
    onProgress(97);

    const parts = muxWebm({
      video: { codec: container, width, height, fps, packets },
      audio: audio ? { sampleRate: SAMPLE_RATE, channels: 2, ...audio } : undefined,
      durationSec,
    });
    onProgress(100);
    return { blob: new Blob(parts as BlobPart[], { type: "video/webm" }), warnings };
  } finally {
    if (encoder && encoder.state !== "closed") encoder.close();
    renderer.dispose();
  }
}
