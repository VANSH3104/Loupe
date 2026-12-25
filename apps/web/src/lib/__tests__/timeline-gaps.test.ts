import { describe, expect, it } from "vitest";
import { closeTimelineGaps, hasTimelineGaps } from "../timeline-gaps";
import type { TimelineClip } from "@/types/editor";

const makeClip = (overrides: Partial<TimelineClip>): TimelineClip => ({
  id: "c1",
  name: "clip",
  type: "video",
  trackId: "v1",
  start: 0,
  duration: 4,
  offset: 0,
  url: "/tmp/a.mp4",
  ...overrides,
});

describe("timeline-gaps", () => {
  it("closes a leading 6s gap back to 0s and packs subsequent clips", () => {
    const clips = [
      makeClip({ id: "c1", start: 6, duration: 3 }),
      makeClip({ id: "c2", start: 12, duration: 2.5 }),
    ];
    expect(hasTimelineGaps(clips, "v1")).toBe(true);

    const { clips: packed, movedCount } = closeTimelineGaps(clips, "v1");
    expect(movedCount).toBe(2);
    expect(packed[0].start).toBe(0);
    expect(packed[1].start).toBe(3);
    expect(hasTimelineGaps(packed, "v1")).toBe(false);
  });

  it("keeps linked audio clips aligned when closing gaps on a video track", () => {
    const clips = [
      makeClip({ id: "v1", trackId: "v1", start: 6, duration: 4, linkedClipId: "a1" }),
      makeClip({ id: "a1", type: "audio", trackId: "a1", start: 6, duration: 4, linkedClipId: "v1" }),
    ];
    const { clips: packed } = closeTimelineGaps(clips, "v1");
    expect(packed[0].start).toBe(0);
    expect(packed[1].start).toBe(0);
  });

  it("returns movedCount 0 when clips already have no gaps", () => {
    const clips = [
      makeClip({ id: "c1", start: 0, duration: 3 }),
      makeClip({ id: "c2", start: 3, duration: 2 }),
    ];
    expect(hasTimelineGaps(clips)).toBe(false);
    const res = closeTimelineGaps(clips);
    expect(res.movedCount).toBe(0);
  });
});
