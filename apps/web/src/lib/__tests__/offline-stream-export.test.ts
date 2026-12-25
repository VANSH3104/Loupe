import { describe, expect, it } from "vitest";
import type { TimelineClip } from "@/types/editor";
import {
  buildStreamAudioClips,
  classifyReadbackRowOrder,
  computeExportFrameCount,
  flipRowsInPlace,
  FrameBufferRing,
  resolveStageSlotSources,
  type ExportAudioTrackState,
} from "@/lib/offline-stream-export";
import { buildFramePlan } from "@/lib/unified-webgl-compositor";
import {
  computeElementAlpha,
  fitImageSize,
  selectActiveElementLayers,
  type ExportElementLayer,
} from "@/lib/export-element-layers";

const W = 4;
const H = 3;

/** Builds a WxH RGBA frame whose row r is filled with value (r + 1) * 40, top row first. */
function topDownFrame(): Uint8Array {
  const bytes = new Uint8Array(W * H * 4);
  for (let r = 0; r < H; r++) bytes.fill((r + 1) * 40, r * W * 4, (r + 1) * W * 4);
  return bytes;
}

function row(bytes: Uint8Array, r: number): Uint8Array {
  return bytes.slice(r * W * 4, (r + 1) * W * 4);
}

describe("computeExportFrameCount", () => {
  it("is round(duration * fps) at 24/30/60", () => {
    expect(computeExportFrameCount(1.37, 24)).toBe(33);
    expect(computeExportFrameCount(1.37, 30)).toBe(41);
    expect(computeExportFrameCount(1.37, 60)).toBe(82);
    // ceil would emit an extra frame here (10.0000001 * 30 -> 301)
    expect(computeExportFrameCount(10.0000001, 30)).toBe(300);
  });

  it("never returns zero and rejects NaN", () => {
    expect(computeExportFrameCount(0, 30)).toBe(1);
    expect(() => computeExportFrameCount(Number.NaN, 30)).toThrow(/Invalid export timing/);
    expect(() => computeExportFrameCount(5, 0)).toThrow(/Invalid export timing/);
  });
});

describe("readback orientation", () => {
  const frame = topDownFrame();
  const top = row(frame, 0);
  const bottom = row(frame, H - 1);

  it("classifies a top-down readback (getImageData order)", () => {
    expect(classifyReadbackRowOrder(frame, W, H, top, bottom)).toBe("top-down");
  });

  it("detects an upside-down readback and flipRowsInPlace restores getImageData order", () => {
    const flipped = frame.slice();
    flipRowsInPlace(flipped, W, H);
    expect(classifyReadbackRowOrder(flipped, W, H, top, bottom)).toBe("bottom-up");
    flipRowsInPlace(flipped, W, H);
    expect(Array.from(flipped)).toEqual(Array.from(frame));
  });

  it("returns null when top and bottom rows are identical (cannot tell)", () => {
    const flat = new Uint8Array(W * H * 4).fill(7);
    expect(classifyReadbackRowOrder(flat, W, H, row(flat, 0), row(flat, H - 1))).toBeNull();
  });
});

describe("FrameBufferRing", () => {
  it("reuses the same pre-allocated buffers round-robin", () => {
    const ring = new FrameBufferRing(16, 3);
    const a = ring.acquire();
    const b = ring.acquire();
    const c = ring.acquire();
    expect(new Set([a, b, c]).size).toBe(3);
    expect(ring.acquire()).toBe(a);
    expect(a.byteLength).toBe(16);
  });
});

function clip(partial: Partial<TimelineClip> & { id: string }): TimelineClip {
  return {
    name: partial.id,
    start: 0,
    duration: 2,
    trackId: "v1",
    type: "video",
    filePath: `/media/${partial.id}.mp4`,
    ...partial,
  } as TimelineClip;
}

const identityPath = (p?: string | null) => (p ? p : null);

describe("buildStreamAudioClips", () => {
  const tracks: ExportAudioTrackState[] = [
    { id: "v1", volume: 1 },
    { id: "a1", volume: 0.5 },
  ];

  it("maps sourceIn, speed and volume through the shared source-time helper", () => {
    const out = buildStreamAudioClips(
      [clip({ id: "c1", trackId: "a1", type: "audio", start: 1, duration: 2, offset: 3, speed: 1.5, volume: 0.8 })],
      tracks,
      identityPath
    );
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ start: 1, duration: 2, source_in: 3, reverse: false });
    expect(out[0].speed).toBeCloseTo(1.5, 6);
    expect(out[0].volume).toBeCloseTo(0.4, 6);
    expect(out[0].envelope_offset).toBeUndefined();
  });

  it("marks reversed clips and keeps the source window", () => {
    const [seg] = buildStreamAudioClips(
      [clip({ id: "r", start: 0, duration: 2, offset: 1, speed: 1, reverse: true })],
      tracks,
      identityPath
    );
    expect(seg).toMatchObject({ reverse: true, source_in: 1 });
    expect(seg.speed * seg.duration).toBeCloseTo(2, 6);
  });

  it("segments speed ramps with parent-clip fade envelopes and contiguous source spans", () => {
    const ramp = clip({
      id: "ramp",
      start: 4,
      duration: 2,
      offset: 0,
      speedRamps: [
        { time: 0, speed: 1 },
        { time: 2, speed: 3 },
      ],
      audioFadeIn: 0.3,
    } as Partial<TimelineClip> & { id: string });
    const segs = buildStreamAudioClips([ramp], tracks, identityPath, 0.5);
    expect(segs).toHaveLength(4);
    let expectedSource = 0;
    for (const [k, s] of segs.entries()) {
      expect(s.start).toBeCloseTo(4 + 0.5 * k, 6);
      expect(s.source_in).toBeCloseTo(expectedSource, 6);
      expect(s.envelope_offset).toBeCloseTo(0.5 * k, 6);
      expect(s.envelope_duration).toBe(2);
      expect(s.fade_in).toBe(0.3);
      expectedSource += s.speed * s.duration;
    }
    // Later segments play faster on a rising ramp; total source = integral of 1..3 over 2s = 4s.
    expect(segs[3].speed).toBeGreaterThan(segs[0].speed);
    expect(expectedSource).toBeCloseTo(4, 3);
  });

  it("drops muted/hidden tracks, honours solo, and skips video audio replaced by a linked audio clip", () => {
    const clips = [
      clip({ id: "v", trackId: "v1", linkedClipId: "a" }),
      clip({ id: "a", trackId: "a1", type: "audio" }),
      clip({ id: "m", trackId: "muted" }),
      clip({ id: "h", trackId: "hidden" }),
    ];
    const base: ExportAudioTrackState[] = [
      { id: "v1" },
      { id: "a1" },
      { id: "muted", muted: true },
      { id: "hidden", hidden: true },
    ];
    expect(buildStreamAudioClips(clips, base, identityPath).map((s) => s.file_path)).toEqual(["/media/a.mp4"]);
    const solo = buildStreamAudioClips(
      [clip({ id: "x", trackId: "v1" }), clip({ id: "y", trackId: "a1", type: "audio" })],
      [{ id: "v1", solo: true }, { id: "a1" }],
      identityPath
    );
    expect(solo.map((s) => s.file_path)).toEqual(["/media/x.mp4"]);
  });

  it("keeps video clip audio when its linked audio clip has no resolvable filePath", () => {
    const clips = [
      clip({ id: "v", trackId: "v1", linkedClipId: "a", filePath: "/media/v.mp4" }),
      clip({ id: "a", trackId: "a1", type: "audio", filePath: undefined }),
    ];
    const out = buildStreamAudioClips(clips, [{ id: "v1" }, { id: "a1" }], identityPath);
    expect(out.map((s) => s.file_path)).toEqual(["/media/v.mp4"]);
  });

  it("keeps audio of a hidden-track clip only while a visible stage slot shows it", () => {
    const clips = [
      clip({ id: "src", trackId: "hidden", start: 0, duration: 6 }),
      clip({
        id: "stage",
        trackId: "v1",
        type: "stage",
        start: 2,
        duration: 3,
        filePath: undefined,
        stageSlots: [{ slotId: "s1", label: "A", rect: { x: 0, y: 0, width: 50, height: 100 }, trackId: "hidden" }],
      }),
    ];
    const out = buildStreamAudioClips(clips, [{ id: "v1" }, { id: "hidden", hidden: true }], identityPath);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ start: 2, duration: 3, source_in: 2, envelope_offset: 2, envelope_duration: 6 });
  });
});

describe("buildFramePlan with a grid", () => {
  it("shows slot-bound and lower media only through the grid", () => {
    const slot = { slotId: "s1", label: "L", rect: { x: 0, y: 0, width: 50, height: 100 }, trackId: "v3" };
    const clips = [
      clip({ id: "grid", trackId: "grid", type: "stage", stageSlots: [slot] }),
      clip({ id: "above", trackId: "v4" }),
      clip({ id: "below", trackId: "v1" }),
      clip({ id: "bound", trackId: "v3" }),
    ];
    const plan = buildFramePlan(clips, 1, ["v4", "grid", "v3", "v1"]);
    expect(plan.visualLayers.map((l) => l.clip.id)).toEqual(["grid", "above"]);
  });
});

describe("resolveStageSlotSources", () => {
  const rect = { x: 0, y: 0, width: 50, height: 100 };
  const stage = clip({
    id: "stage",
    trackId: "grid",
    type: "stage",
    start: 0,
    duration: 6,
    stageSlots: [
      { slotId: "s1", label: "L", rect, trackId: "v1" },
      { slotId: "s2", label: "R", rect, trackId: "v2" },
      { slotId: "s3", label: "free", rect, mediaUrl: "/m.png" },
    ],
  });
  const clips = [stage, clip({ id: "first", trackId: "v1", start: 0, duration: 2 }), clip({ id: "second", trackId: "v1", start: 2, duration: 2 })];

  it("follows the clip on each slot's track over time and leaves unbound slots alone", () => {
    expect([...resolveStageSlotSources([stage], clips, 1)]).toEqual([["s1", "first"], ["s2", null]]);
    expect(resolveStageSlotSources([stage], clips, 3).get("s1")).toBe("second");
  });
});

function element(partial: Partial<ExportElementLayer>): ExportElementLayer {
  return {
    id: "e",
    elementType: "shape",
    name: "e",
    start: 1,
    duration: 2,
    zOrder: 0,
    opacity: 0.8,
    contentHash: "h",
    worldTransform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 0.5, anchorY: 0.5 },
    ...partial,
  } as ExportElementLayer;
}

describe("export element layers", () => {
  it("selects layers active at t in z-order input order", () => {
    const layers = [element({ id: "a", zOrder: 1 }), element({ id: "b", zOrder: 2, start: 5 })];
    expect(selectActiveElementLayers(layers, 1.5).map((l) => l.id)).toEqual(["a"]);
    expect(selectActiveElementLayers(layers, 3)).toEqual([]);
  });

  it("applies fade envelopes on top of opacity", () => {
    const l = element({ fadeIn: 0.5, fadeOut: 0.5 });
    expect(computeElementAlpha(l, 1)).toBeCloseTo(0, 6);
    expect(computeElementAlpha(l, 1.25)).toBeCloseTo(0.4, 6);
    expect(computeElementAlpha(l, 2)).toBeCloseTo(0.8, 6);
    expect(computeElementAlpha(l, 2.75)).toBeCloseTo(0.4, 6);
  });

  it("fits images like the native contain/cover/fill modes", () => {
    const natural = { width: 200, height: 100 };
    const box = { width: 100, height: 100 };
    expect(fitImageSize(natural, box, "contain")).toEqual({ width: 100, height: 50 });
    expect(fitImageSize(natural, box, "cover")).toEqual({ width: 200, height: 100 });
    expect(fitImageSize(natural, box, "fill")).toEqual(box);
  });
});
