import {
  BufferTarget,
  EncodedAudioPacketSource,
  EncodedPacket,
  EncodedVideoPacketSource,
  Output,
  WebMOutputFormat,
} from "mediabunny";

export interface WebmPacket {
  data: Uint8Array;
  timestampUs: number;
  keyframe: boolean;
}

export interface WebmMuxInput {
  video: { codec: "V_VP8" | "V_VP9"; width: number; height: number; fps: number; packets: WebmPacket[] };
  audio?: { sampleRate: number; channels: number; codecPrivate?: Uint8Array; packets: WebmPacket[] };
  durationSec: number;
}

/**
 * Muxes encoded VP8/VP9 video packets and optional Opus audio packets into a
 * seekable WebM container using Mediabunny.
 */
export async function muxWebm({ video, audio }: WebmMuxInput): Promise<Uint8Array[]> {
  if (video.packets.length === 0) throw new Error("WebM export produced no video frames");

  const target = new BufferTarget();
  const output = new Output({ format: new WebMOutputFormat(), target });

  const videoSource = new EncodedVideoPacketSource(video.codec === "V_VP9" ? "vp9" : "vp8");
  output.addVideoTrack(videoSource, {
    frameRate: video.fps,
    decoderConfig: {
      codec: video.codec === "V_VP9" ? "vp09.00.41.08" : "vp8",
      codedWidth: video.width,
      codedHeight: video.height,
    },
  });

  let audioSource: EncodedAudioPacketSource | null = null;
  if (audio) {
    audioSource = new EncodedAudioPacketSource("opus");
    output.addAudioTrack(audioSource, {
      decoderConfig: {
        codec: "opus",
        sampleRate: audio.sampleRate,
        numberOfChannels: audio.channels,
        ...(audio.codecPrivate ? { description: audio.codecPrivate } : {}),
      },
    });
  }

  await output.start();

  const defaultVideoDur = 1 / Math.max(1, video.fps);
  for (let i = 0; i < video.packets.length; i++) {
    const p = video.packets[i];
    const next = video.packets[i + 1];
    const durSec = next ? Math.max(1e-6, (next.timestampUs - p.timestampUs) / 1e6) : defaultVideoDur;
    await videoSource.add(new EncodedPacket(p.data, p.keyframe ? "key" : "delta", p.timestampUs / 1e6, durSec));
  }
  videoSource.close();

  if (audio && audioSource) {
    for (let i = 0; i < audio.packets.length; i++) {
      const p = audio.packets[i];
      const next = audio.packets[i + 1];
      const durSec = next ? Math.max(1e-6, (next.timestampUs - p.timestampUs) / 1e6) : 0.02;
      await audioSource.add(new EncodedPacket(p.data, "key", p.timestampUs / 1e6, durSec));
    }
    audioSource.close();
  }

  await output.finalize();
  if (!target.buffer) throw new Error("Mediabunny WebM muxer produced no output buffer");
  return [new Uint8Array(target.buffer)];
}
