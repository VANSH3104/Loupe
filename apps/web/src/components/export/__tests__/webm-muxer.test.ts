// @vitest-environment node
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { muxWebm, type WebmPacket } from "../webm-muxer";

/** WebCodecs is not available in Node, so real packets come from FFmpeg's encoders. */
const hasFfmpeg = spawnSync("ffmpeg", ["-version"]).status === 0;
const dir = mkdtempSync(path.join(tmpdir(), "loupe-webm-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function tool(name: "ffmpeg" | "ffprobe", args: string[]): string {
  const out = spawnSync(name, args, { encoding: "utf8" });
  if (out.status !== 0) throw new Error(`${name} failed: ${out.stderr}`);
  return `${out.stdout}${out.stderr}`.trim();
}

function ivfPackets(file: Buffer, fps: number): WebmPacket[] {
  const packets: WebmPacket[] = [];
  for (let at = 32; at < file.length; ) {
    const size = file.readUInt32LE(at);
    const data = new Uint8Array(file.subarray(at + 12, at + 12 + size));
    // VP9 keyframe: the frame_type bit (0x04 in profile 0) is clear.
    packets.push({ data, timestampUs: Math.round((packets.length * 1e6) / fps), keyframe: (data[0] & 0x04) === 0 });
    at += 12 + size;
  }
  return packets;
}

/** Opus packets from an Ogg file, without the two header packets. */
function oggOpus(file: Buffer): { codecPrivate: Uint8Array; packets: WebmPacket[] } {
  const all: Buffer[] = [];
  let pending: Buffer[] = [];
  for (let at = 0; at < file.length; ) {
    const segments = file[at + 26];
    let data = at + 27 + segments;
    for (let i = 0; i < segments; i++) {
      const length = file[at + 27 + i];
      pending.push(file.subarray(data, data + length));
      data += length;
      if (length < 255) {
        all.push(Buffer.concat(pending));
        pending = [];
      }
    }
    at = data;
  }
  return {
    codecPrivate: new Uint8Array(all[0]),
    packets: all.slice(2).map((p, i) => ({ data: new Uint8Array(p), timestampUs: i * 20_000, keyframe: true })),
  };
}

describe.skipIf(!hasFfmpeg)("muxWebm", () => {
  it("writes a seekable WebM with exact frame pacing and synced Opus", async () => {
    const fps = 24;
    const ivf = path.join(dir, "v.ivf");
    const ogg = path.join(dir, "a.ogg");
    const out = path.join(dir, "out.webm");
    tool("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", `testsrc2=s=128x72:r=${fps}:d=3`, "-c:v", "libvpx-vp9", "-g", "48", "-auto-alt-ref", "0", ivf]);
    tool("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "sine=frequency=440:duration=3", "-c:a", "libopus", "-frame_duration", "20", ogg]);
    const video = ivfPackets(readFileSync(ivf), fps);
    const audio = oggOpus(readFileSync(ogg));

    const parts = await muxWebm({
      video: { codec: "V_VP9", width: 128, height: 72, fps, packets: video },
      audio: { sampleRate: 48000, channels: 2, ...audio },
      durationSec: 3,
    });
    writeFileSync(out, Buffer.concat(parts));

    // Every packet decodes, with no demuxer or decoder complaints.
    expect(tool("ffmpeg", ["-v", "error", "-i", out, "-f", "null", "-"])).toBe("");
    const probe = (entries: string, extra: string[]) =>
      tool("ffprobe", ["-v", "error", ...extra, "-show_entries", entries, "-of", "csv=p=0", out]).split(/\r?\n/);
    expect(probe("stream=codec_name,width,height,nb_read_frames", ["-count_frames", "-select_streams", "v:0"])).toEqual(["vp9,128,72,72"]);
    expect(probe("stream=codec_name,sample_rate", ["-select_streams", "a:0"])).toEqual(["opus,48000"]);
    const times = probe("packet=pts_time", ["-select_streams", "v:0"]).map((t) => Number.parseFloat(t));
    expect(times).toHaveLength(72);
    times.forEach((t, i) => expect(Math.abs(t - i / fps)).toBeLessThanOrEqual(0.001));
    expect(Number(probe("format=duration", [])[0])).toBeCloseTo(3, 1);
    // Seeking lands on the requested keyframe, which needs working cues and clusters.
    const seeked = probe("packet=pts_time", ["-read_intervals", "2%+#1", "-select_streams", "v:0"]);
    expect(Number.parseFloat(seeked[0])).toBeCloseTo(2, 1);
  });
});
