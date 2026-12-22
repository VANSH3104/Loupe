import { describe, expect, it } from "vitest";
import type { TimelineClip, TimelineTrack } from "../../types/editor";
import {
  findNonOverlappingStart,
  getTrackKindForClipType,
  isTrackCompatibleWithNodeType,
  rangesOverlap,
  resolveClipGroupMove,
  resolveCompatibleTrackId,
  resolveNonOverlappingTrackAndStart,
} from "../timeline-placement";

const SAMPLE_TRACKS: TimelineTrack[] = [
  { id: "captions1", name: "Captions", type: "caption" },
  { id: "text1", name: "Text", type: "text" },
  { id: "fx1", name: "Effects", type: "effect" },
  { id: "fx2", name: "Effects 2", type: "effect" },
  { id: "v2", name: "Track 2", type: "video" },
  { id: "v1", name: "Track 1", type: "video" },
  { id: "a1", name: "Audio 1", type: "audio" },
];

function makeClip(overrides: Partial<TimelineClip>): TimelineClip {
  return {
    id: overrides.id ?? "c1",
    name: overrides.name ?? "Clip",
    start: overrides.start ?? 0,
    duration: overrides.duration ?? 2,
    trackId: overrides.trackId ?? "v1",
    color: overrides.color ?? "#3b82f6",
    type: overrides.type ?? "video",
    ...overrides,
  };
}

describe("timeline-placement", () => {
  describe("node type and layer preservation", () => {
    it("maps every supported node type to its designated layer kind", () => {
      expect(getTrackKindForClipType("effect")).toBe("effect");
      expect(getTrackKindForClipType("adjustment")).toBe("video");
      expect(getTrackKindForClipType("text")).toBe("text");
      expect(getTrackKindForClipType("caption")).toBe("caption");
      expect(getTrackKindForClipType("audio")).toBe("audio");
      expect(getTrackKindForClipType("video")).toBe("video");
      expect(getTrackKindForClipType("image")).toBe("video");
      expect(getTrackKindForClipType("code")).toBe("video");
      expect(getTrackKindForClipType("shader")).toBe("video");
      expect(getTrackKindForClipType("stage")).toBe("video");
    });

    it("never places a node into an unrelated track type", () => {
      expect(
        resolveCompatibleTrackId({
          nodeType: "effect",
          preferredTrackId: "v1",
          tracks: SAMPLE_TRACKS,
        })
      ).toBe("fx1");

      expect(
        resolveCompatibleTrackId({
          nodeType: "text",
          preferredTrackId: "fx1",
          tracks: SAMPLE_TRACKS,
        })
      ).toBe("text1");

      expect(
        resolveCompatibleTrackId({
          nodeType: "video",
          preferredTrackId: "fx1",
          tracks: SAMPLE_TRACKS,
        })
      ).toBe("v2");

      expect(
        resolveCompatibleTrackId({
          nodeType: "audio",
          preferredTrackId: "text1",
          tracks: SAMPLE_TRACKS,
        })
      ).toBe("a1");
    });

    it("allows moving within compatible tracks of the same layer", () => {
      expect(
        resolveCompatibleTrackId({
          nodeType: "effect",
          preferredTrackId: "fx2",
          fallbackTrackId: "fx1",
          tracks: SAMPLE_TRACKS,
        })
      ).toBe("fx2");

      expect(isTrackCompatibleWithNodeType({ id: "fx2", type: "effect" }, "effect")).toBe(true);
      expect(isTrackCompatibleWithNodeType({ id: "v1", type: "video" }, "effect")).toBe(false);
    });
  });

  describe("non-overlapping placement", () => {
    it("places an effect dropped at 18s after an existing 18s..20s effect", () => {
      const existing = [
        makeClip({ id: "fx_1", type: "effect", trackId: "fx1", start: 18, duration: 2 }),
      ];

      const nextStart = findNonOverlappingStart({
        clips: existing,
        trackId: "fx1",
        desiredStart: 18,
        duration: 1.4,
        direction: "next",
      });

      expect(nextStart).toBe(20);
      expect(existing[0].start).toBe(18);
      expect(existing[0].duration).toBe(2);
    });

    it("skips past chained occupied clips to find the next available slot", () => {
      const existing = [
        makeClip({ id: "fx_1", type: "effect", trackId: "fx1", start: 18, duration: 2 }),
        makeClip({ id: "fx_2", type: "effect", trackId: "fx1", start: 20, duration: 1.5 }),
      ];

      const nextStart = findNonOverlappingStart({
        clips: existing,
        trackId: "fx1",
        desiredStart: 18.5,
        duration: 1.4,
        direction: "next",
      });

      expect(nextStart).toBe(21.5);
    });

    it("resolves text layer collisions without overwriting existing text nodes", () => {
      const existing = [
        makeClip({ id: "txt_1", type: "text", trackId: "text1", start: 5, duration: 3 }),
      ];

      const nextStart = findNonOverlappingStart({
        clips: existing,
        trackId: "text1",
        desiredStart: 6,
        duration: 2,
        direction: "next",
      });

      expect(nextStart).toBe(8);
    });

    it("allows adjacent touching clips without false-positive collision", () => {
      expect(rangesOverlap(18, 2, 20, 1.4)).toBe(false);
      const existing = [
        makeClip({ id: "fx_1", type: "effect", trackId: "fx1", start: 18, duration: 2 }),
      ];
      expect(
        findNonOverlappingStart({
          clips: existing,
          trackId: "fx1",
          desiredStart: 20,
          duration: 1.4,
          direction: "next",
        })
      ).toBe(20);
    });
  });

  describe("drag-move collision and layer preservation", () => {
    it("stacks onto a same-type track when hovering an unrelated track or occupied region", () => {
      const stationary = makeClip({
        id: "fx_1",
        type: "effect",
        trackId: "fx1",
        start: 18,
        duration: 2,
      });
      const moving = makeClip({
        id: "fx_2",
        type: "effect",
        trackId: "fx1",
        start: 10,
        duration: 1.4,
      });

      const updates = resolveClipGroupMove({
        clips: [stationary, moving],
        tracks: SAMPLE_TRACKS,
        movingClips: [moving],
        initialStarts: new Map([["fx_2", 10]]),
        primaryClipId: "fx_2",
        deltaSec: 9.2, // desiredStart = 19.2 (inside 18..20)
        hoveredTrackId: "v1", // unrelated layer should be rejected
      });

      expect(updates).toHaveLength(1);
      expect(updates[0].id).toBe("fx_2");
      expect(updates[0].updates.trackId).toBe("fx2");
      expect(updates[0].updates.start).toBe(19.2);
    });

    it("stacks overlapping new nodes onto a new track of the same type", () => {
      const clips = [
        makeClip({ id: "fx_1", type: "effect", trackId: "fx1", start: 18, duration: 2 }),
        makeClip({ id: "txt_1", type: "text", trackId: "text1", start: 4, duration: 3 }),
      ];

      const stackedEffect = resolveNonOverlappingTrackAndStart({
        clips,
        tracks: [{ id: "fx1", type: "effect" }],
        nodeType: "effect",
        preferredTrackId: "fx1",
        desiredStart: 18,
        duration: 2,
      });
      expect(stackedEffect).toEqual({ trackId: "fx2", start: 18 });

      const stackedText = resolveNonOverlappingTrackAndStart({
        clips,
        tracks: [{ id: "text1", type: "text" }],
        nodeType: "text",
        preferredTrackId: "text1",
        desiredStart: 5,
        duration: 2,
      });
      expect(stackedText).toEqual({ trackId: "text2", start: 5 });
    });

    it("prevents multi-selected clips in a group from overlapping each other or stationary clips", () => {
      const stationary = makeClip({
        id: "txt_stationary",
        type: "text",
        trackId: "text1",
        start: 10,
        duration: 2,
      });
      const movingA = makeClip({
        id: "txt_a",
        type: "text",
        trackId: "text1",
        start: 2,
        duration: 2,
      });
      const movingB = makeClip({
        id: "txt_b",
        type: "text",
        trackId: "text1",
        start: 5,
        duration: 2,
      });

      const updates = resolveClipGroupMove({
        clips: [stationary, movingA, movingB],
        tracks: SAMPLE_TRACKS,
        movingClips: [movingA, movingB],
        initialStarts: new Map([
          ["txt_a", 2],
          ["txt_b", 5],
        ]),
        primaryClipId: "txt_a",
        deltaSec: 8, // txt_a wants 10 (collides with stationary 10..12)
        hoveredTrackId: "text1",
      });

      const updA = updates.find((u) => u.id === "txt_a")!.updates;
      const updB = updates.find((u) => u.id === "txt_b")!.updates;
      expect(updA.trackId).toBe("text2");
      expect(updA.start).toBe(10);
      expect(updB.trackId).toBe("text1");
      expect(updB.start).toBe(13);
    });
  });
});
