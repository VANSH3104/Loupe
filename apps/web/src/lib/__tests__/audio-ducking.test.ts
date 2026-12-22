import { describe, expect, it } from "vitest";
import { BUILTIN_SOUND_LIBRARY, SOUND_GROUPS } from "../sound-library";
import {
  computeTrackDuckMultiplier,
  computeNormalizedVolume,
  computeClipFadeMultiplier,
} from "../audio-ducking";
import type { TimelineClip, TimelineTrack } from "@/types/editor";

function makeClip(overrides: Partial<TimelineClip>): TimelineClip {
  return {
    id: overrides.id ?? "c1",
    name: overrides.name ?? "Clip",
    type: overrides.type ?? "audio",
    trackId: overrides.trackId ?? "a1",
    start: overrides.start ?? 0,
    duration: overrides.duration ?? 5,
    color: "#0d9488",
    ...overrides,
  };
}

describe("BUILTIN_SOUND_LIBRARY", () => {
  it("contains 39 sound effects and 3 music tracks with valid asset paths", () => {
    expect(BUILTIN_SOUND_LIBRARY).toHaveLength(42);
    const music = BUILTIN_SOUND_LIBRARY.filter((a) => a.group === "music");
    const sfx = BUILTIN_SOUND_LIBRARY.filter((a) => a.group !== "music");
    expect(music).toHaveLength(3);
    expect(sfx).toHaveLength(39);
    for (const asset of BUILTIN_SOUND_LIBRARY) {
      expect(asset.url.startsWith("/assets/")).toBe(true);
      expect(asset.seconds).toBeGreaterThan(0);
    }
    expect(SOUND_GROUPS.map((g) => g.id)).toContain("music");
  });
});

describe("computeTrackDuckMultiplier", () => {
  const tracks: TimelineTrack[] = [
    { id: "v1", name: "Track 1", type: "video", duckRole: "anchor" },
    { id: "a1", name: "Audio 1", type: "audio", duckRole: "follower" },
    { id: "a2", name: "Audio 2", type: "audio", duckRole: "off" },
  ];

  const clips: TimelineClip[] = [
    makeClip({ id: "speech", type: "video", trackId: "v1", start: 2, duration: 4 }),
    makeClip({ id: "bgm", type: "audio", trackId: "a1", start: 0, duration: 10 }),
  ];

  it("returns 1 for anchor or off tracks, and for followers outside anchor range", () => {
    expect(
      computeTrackDuckMultiplier({ trackId: "v1", time: 3, clips, tracks, duckDb: 12 })
    ).toBe(1);
    expect(
      computeTrackDuckMultiplier({ trackId: "a2", time: 3, clips, tracks, duckDb: 12 })
    ).toBe(1);
    expect(
      computeTrackDuckMultiplier({ trackId: "a1", time: 1.0, clips, tracks, duckDb: 12 })
    ).toBe(1);
  });

  it("attenuates follower tracks by duckDb while anchor speech is active", () => {
    const mult = computeTrackDuckMultiplier({
      trackId: "a1",
      time: 3.5,
      clips,
      tracks,
      duckDb: 12,
    });
    expect(mult).toBeCloseTo(Math.pow(10, -12 / 20), 4);
  });

  it("ramps smoothly during the 0.18s attack/release window", () => {
    const midRamp = computeTrackDuckMultiplier({
      trackId: "a1",
      time: 1.91,
      clips,
      tracks,
      duckDb: 12,
    });
    const fullDuck = Math.pow(10, -12 / 20);
    expect(midRamp).toBeGreaterThan(fullDuck);
    expect(midRamp).toBeLessThan(1);
  });

  it("ignores muted anchor tracks or muted anchor clips", () => {
    const mutedTracks: TimelineTrack[] = [
      { id: "v1", name: "Track 1", type: "video", duckRole: "anchor", muted: true },
      { id: "a1", name: "Audio 1", type: "audio", duckRole: "follower" },
    ];
    expect(
      computeTrackDuckMultiplier({
        trackId: "a1",
        time: 3.5,
        clips,
        tracks: mutedTracks,
        duckDb: 12,
      })
    ).toBe(1);

    const mutedClipList = clips.map((c) => (c.id === "speech" ? { ...c, muted: true } : c));
    expect(
      computeTrackDuckMultiplier({
        trackId: "a1",
        time: 3.5,
        clips: mutedClipList,
        tracks,
        duckDb: 12,
      })
    ).toBe(1);
  });
});

describe("computeNormalizedVolume", () => {
  it("boosts quiet audio peaks toward 0.72 headroom and clamps within [0.15, 2.0]", () => {
    expect(computeNormalizedVolume([0.2, 0.45, 0.3])).toBeCloseTo(1.6, 2);
    expect(computeNormalizedVolume([0.05])).toBe(2);
    expect(computeNormalizedVolume([0.005])).toBe(1);
    expect(computeNormalizedVolume([])).toBe(1);
  });
});

describe("computeClipFadeMultiplier", () => {
  it("ramps linearly across fadeIn and fadeOut windows", () => {
    const clip = { start: 2, duration: 6, audioFadeIn: 1.0, audioFadeOut: 2.0 };
    expect(computeClipFadeMultiplier(clip, 2.5)).toBeCloseTo(0.5, 4);
    expect(computeClipFadeMultiplier(clip, 4.0)).toBe(1);
    expect(computeClipFadeMultiplier(clip, 7.0)).toBeCloseTo(0.5, 4);
    expect(computeClipFadeMultiplier({ start: 0, duration: 4 }, 2.0)).toBe(1);
  });
});
