/**
 * Minimal WebM (Matroska) muxer for one VP8/VP9 video track and an optional Opus track.
 * Timestamps come from the caller, so frame pacing is exact however long rendering takes.
 */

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

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.byteLength, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

function bytesOf(value: number, width?: number): Uint8Array {
  const bytes: number[] = [];
  let rest = Math.max(0, Math.round(value));
  do {
    bytes.unshift(rest % 256);
    rest = Math.floor(rest / 256);
  } while (rest > 0);
  while (width && bytes.length < width) bytes.unshift(0);
  return Uint8Array.from(bytes);
}

/** Element size as an 8-byte EBML variable integer. */
function sizeOf(length: number): Uint8Array {
  const out = bytesOf(length, 8);
  out[0] = 0x01;
  return out;
}

function element(id: number, ...children: Uint8Array[]): Uint8Array {
  const length = children.reduce((n, c) => n + c.byteLength, 0);
  return concat([bytesOf(id), sizeOf(length), ...children]);
}

const uint = (id: number, value: number, width?: number) => element(id, bytesOf(value, width));
const text = (id: number, value: string) => element(id, new TextEncoder().encode(value));
function float(id: number, value: number): Uint8Array {
  const data = new Uint8Array(8);
  new DataView(data.buffer).setFloat64(0, value);
  return element(id, data);
}

/** OpusHead for encoders that do not hand one out. */
export function opusHead(channels: number, sampleRate: number, preSkip = 312): Uint8Array {
  const head = new Uint8Array(19);
  head.set(new TextEncoder().encode("OpusHead"));
  const view = new DataView(head.buffer);
  view.setUint8(8, 1);
  view.setUint8(9, channels);
  view.setUint16(10, preSkip, true);
  view.setUint32(12, sampleRate, true);
  return head;
}

export function muxWebm({ video, audio, durationSec }: WebmMuxInput): Uint8Array[] {
  if (video.packets.length === 0) throw new Error("WebM export produced no video frames");

  const tracks = [
    element(
      0xae,
      uint(0xd7, 1),
      uint(0x73c5, 1),
      uint(0x83, 1),
      text(0x86, video.codec),
      uint(0x23e383, 1e9 / video.fps),
      element(0xe0, uint(0xb0, video.width), uint(0xba, video.height))
    ),
  ];
  if (audio) {
    const head = audio.codecPrivate ?? opusHead(audio.channels, audio.sampleRate);
    const preSkip = head.byteLength >= 12 ? head[10] | (head[11] << 8) : 0;
    tracks.push(
      element(
        0xae,
        uint(0xd7, 2),
        uint(0x73c5, 2),
        uint(0x83, 2),
        text(0x86, "A_OPUS"),
        element(0x63a2, head),
        uint(0x56aa, (preSkip / 48000) * 1e9),
        uint(0x56bb, 80_000_000),
        element(0xe1, float(0xb5, audio.sampleRate), uint(0x9f, audio.channels))
      )
    );
  }

  const blocks = [
    ...video.packets.map((p) => ({ ...p, track: 1 })),
    ...(audio?.packets ?? []).map((p) => ({ ...p, track: 2 })),
  ].sort((a, b) => a.timestampUs - b.timestampUs || a.track - b.track);

  // One cluster per video keyframe, so every cluster is a seek point.
  const clusters: Array<{ timeMs: number; blocks: Uint8Array[] }> = [];
  for (const block of blocks) {
    const timeMs = Math.round(block.timestampUs / 1000);
    let cluster = clusters[clusters.length - 1];
    if (!cluster || (block.track === 1 && block.keyframe) || timeMs - cluster.timeMs > 30_000) {
      cluster = { timeMs, blocks: [] };
      clusters.push(cluster);
    }
    const header = new Uint8Array(4);
    header[0] = 0x80 | block.track;
    new DataView(header.buffer).setInt16(1, timeMs - cluster.timeMs);
    header[3] = block.keyframe || block.track === 2 ? 0x80 : 0;
    cluster.blocks.push(element(0xa3, header, block.data));
  }

  const info = element(
    0x1549a966,
    uint(0x2ad7b1, 1_000_000),
    text(0x4d80, "loupe"),
    text(0x5741, "loupe"),
    float(0x4489, durationSec * 1000)
  );
  const trackList = element(0x1654ae6b, ...tracks);
  const body = clusters.map((c) => element(0x1f43b675, uint(0xe7, c.timeMs), ...c.blocks));

  // Cue positions are fixed width, so the Cues size is known before the offsets are.
  const cuesFor = (offsets: number[]) =>
    element(
      0x1c53bb6b,
      ...clusters.map((c, i) =>
        element(0xbb, uint(0xb3, c.timeMs, 8), element(0xb7, uint(0xf7, 1), uint(0xf1, offsets[i], 8)))
      )
    );
  let position = info.byteLength + trackList.byteLength + cuesFor(clusters.map(() => 0)).byteLength;
  const offsets = body.map((cluster) => {
    const at = position;
    position += cluster.byteLength;
    return at;
  });

  const header = element(
    0x1a45dfa3,
    uint(0x4286, 1),
    uint(0x42f7, 1),
    uint(0x42f2, 4),
    uint(0x42f3, 8),
    text(0x4282, "webm"),
    uint(0x4287, 4),
    uint(0x4285, 2)
  );
  return [header, concat([bytesOf(0x18538067), sizeOf(position)]), info, trackList, cuesFor(offsets), ...body];
}
