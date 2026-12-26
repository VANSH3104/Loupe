import { describe, expect, it } from "vitest";
import { parseTimelineTsx, serializeTimelineToTsx } from "../timeline-jsx";
import type { TimelineClip } from "@/types/editor";

describe("timeline-jsx round-trip", () => {
  it("preserves motionPresetId, motionOptions, and motionTransition customKeyframes", () => {
    const clip = {
      id: "clip_1",
      name: "Intro",
      type: "video",
      trackId: "v1",
      start: 0,
      duration: 5,
      color: "#3b82f6",
      url: "/media/intro.mp4",
      motionPresetId: "slide-cover-in",
      motionOptions: {
        intensity: 1.2,
        easing: "ease-out",
        customKeyframes: [
          { t: 0, scale: 1, offsetX: 0.4, offsetY: 0, rotation: 0 },
          { t: 1, scale: 1.08, offsetX: 0, offsetY: 0, rotation: 0 },
        ],
      },
      motionTransition: {
        presetId: "slide-cover-in",
        name: "Slide Cover In",
        shortLabel: "SLIDE",
        duration: 1.5,
        position: "in",
        customKeyframes: [
          { t: 0, scale: 1, offsetX: 0.4, offsetY: 0, rotation: 0 },
          { t: 1, scale: 1.08, offsetX: 0, offsetY: 0, rotation: 0 },
        ],
      },
    } as unknown as TimelineClip;

    const tsx = serializeTimelineToTsx({
      projectName: "Test",
      aspectRatio: "9:16",
      tracks: [{ id: "v1", name: "Track 1", type: "video" }],
      clips: [clip],
    });

    const parsed = parseTimelineTsx(tsx);
    expect(parsed.clips).toHaveLength(1);

    const out = parsed.clips[0] as TimelineClip & {
      motionPresetId?: string;
      motionOptions?: Record<string, unknown>;
    };
    expect(out.motionPresetId).toBe("slide-cover-in");
    expect(out.motionOptions).toEqual((clip as any).motionOptions);
    expect(out.motionTransition?.customKeyframes).toEqual(
      clip.motionTransition?.customKeyframes
    );
  });
});
