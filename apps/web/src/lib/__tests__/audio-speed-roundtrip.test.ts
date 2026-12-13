import { describe, expect, it } from "vitest";
import type { TimelineClip } from "@/types/editor";
import { elementsToTimelineClips, timelineClipsToElements } from "../elements/timeline-adapter";
import { applyTimelineClipUpdater } from "../elements/element-state-store";

// The editor's clips are derived from elements, so audio speed must survive
// the TimelineClip -> element -> TimelineClip round-trip.

const audioClip: TimelineClip = {
  id: "music",
  name: "Song.mp3",
  trackId: "a1",
  type: "audio",
  start: 0,
  duration: 8,
  color: "#22c55e",
  url: "blob:m",
  volume: 0.9,
  speed: 0.5,
};

describe("audio clip speed round-trip", () => {
  it("keeps speed 0.5 through timelineClipsToElements -> elementsToTimelineClips", () => {
    const clips = elementsToTimelineClips(timelineClipsToElements([audioClip]));
    expect(clips.find((c) => c.id === "music")?.speed).toBe(0.5);
  });

  it("keeps a speed change made through applyTimelineClipUpdater (the editor's setClips path)", () => {
    const elements = timelineClipsToElements([{ ...audioClip, speed: undefined }]);
    const next = applyTimelineClipUpdater(elements, (prev) =>
      prev.map((c) => (c.id === "music" ? { ...c, speed: 0.5, duration: 16 } : c))
    );
    const clip = elementsToTimelineClips(next).find((c) => c.id === "music");
    expect(clip?.speed).toBe(0.5);
    expect(clip?.duration).toBe(16);
  });

  it("does not invent a speed for audio clips that had none", () => {
    const clips = elementsToTimelineClips(timelineClipsToElements([{ ...audioClip, speed: undefined }]));
    expect(clips.find((c) => c.id === "music")?.speed).toBeUndefined();
  });
});
