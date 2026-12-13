import { describe, expect, it } from "vitest";
import type { TimelineClip } from "@/types/editor";
import {
  exportTimelineToChapters,
  exportTimelineToEdl,
  exportTimelineToFcpxml,
  exportTimelineToSrt,
  formatSmpteTimecode,
} from "../nle-export";
import { planAutoEdit, reviewTimeline } from "../intelligence/auto-director";
import { defaultAdapterRegistry } from "../intelligence/adapters/adapter-registry";

function makeClip(overrides: Partial<TimelineClip> = {}): TimelineClip {
  return {
    id: "clip-1",
    name: "Intro Shot",
    start: 0,
    duration: 4.5,
    trackId: "v1",
    color: "#3b82f6",
    type: "video",
    url: "file:///media/intro.mp4",
    ...overrides,
  };
}

describe("nle-export", () => {
  it("formats SMPTE timecodes accurately at 30fps", () => {
    expect(formatSmpteTimecode(0, 30)).toBe("00:00:00:00");
    expect(formatSmpteTimecode(4.5, 30)).toBe("00:00:04:15");
    expect(formatSmpteTimecode(65, 30)).toBe("00:01:05:00");
    expect(formatSmpteTimecode(-5, 30)).toBe("00:00:00:00");
  });

  it("exports valid CMX3600 EDL with source/record timecodes and motion transition comments", () => {
    const clips: TimelineClip[] = [
      makeClip({
        id: "c1",
        name: "A-Roll Intro",
        start: 0,
        duration: 4.5,
        sourceIn: 2,
        motionTransition: {
          presetId: "push-in",
          name: "Push In",
          shortLabel: "Push",
          duration: 0.75,
          position: "out",
        },
      }),
      makeClip({
        id: "c2",
        name: "B-Roll Cut",
        start: 4.5,
        duration: 3,
        speed: 2,
      }),
    ];

    const edl = exportTimelineToEdl(clips, "Demo Edit", 30);

    expect(edl).toContain("TITLE: Demo Edit");
    expect(edl).toContain("FCM: NON-DROP FRAME");
    expect(edl).toContain("001  AROLLINT V     C        00:00:02:00 00:00:06:15 00:00:00:00 00:00:04:15");
    expect(edl).toContain("* FROM CLIP NAME: A-Roll Intro");
    expect(edl).toContain("* MOTION TRANSITION: Push In (push-in, out, 0.75s)");
    expect(edl).toContain("002  BROLLCUT V     C        00:00:00:00 00:00:06:00 00:00:04:15 00:00:07:15");
    expect(edl).toContain("* SPEED: 200%");
  });

  it("exports valid FCPXML 1.9 with asset resources, spine clips, speed/rate, and transition markers", () => {
    const clips: TimelineClip[] = [
      makeClip({
        id: "c1",
        name: "Opening & Hook",
        start: 0,
        duration: 4,
        speed: 1.5,
        motionTransition: {
          presetId: "dynamic-zoom",
          name: "Dynamic Zoom",
          shortLabel: "Zoom",
          duration: 0.5,
          position: "between",
        },
      }),
      makeClip({
        id: "c2",
        name: "Main Segment",
        start: 6,
        duration: 5,
        url: "file:///media/main.mp4",
      }),
    ];

    const xml = exportTimelineToFcpxml(clips, {
      projectName: "Loupe Launch",
      width: 1920,
      height: 1080,
      fps: 30,
    });

    expect(xml).toContain('<!DOCTYPE fcpxml>');
    expect(xml).toContain('<fcpxml version="1.9">');
    expect(xml).toContain('<format id="r1"');
    expect(xml).toContain('<asset id="r2" name="Opening &amp; Hook"');
    expect(xml).toContain('<asset id="r3" name="Main Segment"');
    expect(xml).toContain('<project name="Loupe Launch">');
    expect(xml).toContain('<timeMap>');
    expect(xml).toContain('<marker start="0s"');
    expect(xml).toContain('Transition: Dynamic Zoom (dynamic-zoom, between)');
    expect(xml).toContain('<gap name="Gap"');
  });

  it("exports YouTube chapters and SRT subtitles", () => {
    const clips: TimelineClip[] = [
      makeClip({ id: "c1", name: "Intro", start: 0, duration: 10 }),
      makeClip({ id: "c2", name: "Setup & Gear", start: 65, duration: 20 }),
      makeClip({
        id: "t1",
        name: "Caption 1",
        type: "text",
        trackId: "t1",
        start: 1.5,
        duration: 2.5,
        textOverlay: { text: "Welcome to Loupe" },
      }),
    ];

    const chapters = exportTimelineToChapters(clips);
    expect(chapters).toBe("0:00 Intro\n0:01 Welcome to Loupe\n1:05 Setup & Gear");

    const srt = exportTimelineToSrt(clips);
    expect(srt).toContain("1\n00:00:01,500 --> 00:00:04,000\nWelcome to Loupe");
  });
});

describe("auto-director", () => {
  it("detects dead-air gaps (> 1.5s), overlaps, invalid durations, and emits RIPPLE_DELETE fixes", () => {
    const clips: TimelineClip[] = [
      makeClip({ id: "c1", name: "Clip 1", start: 0, duration: 3 }),
      // 2.5s dead-air gap from 3.0 to 5.5
      makeClip({ id: "c2", name: "Clip 2", start: 5.5, duration: 4 }),
      // Overlap on track v1 (starts at 8.5, previous ends at 9.5)
      makeClip({ id: "c3", name: "Clip 3", start: 8.5, duration: 2 }),
      // Invalid duration
      makeClip({ id: "c4", name: "Broken Clip", start: 11, duration: 0 }),
    ];

    const report = reviewTimeline(clips, "16:9");

    expect(report.passed).toBe(false);
    expect(report.score).toBeLessThan(60);

    const gapIssue = report.issues.find((i) => i.code === "DEAD_AIR_GAP");
    expect(gapIssue).toBeDefined();
    expect(gapIssue?.severity).toBe("warn");
    expect(gapIssue?.fixCommands?.[0]).toEqual({
      type: "RIPPLE_DELETE",
      ranges: [{ start: 3, end: 5.5 }],
    });

    const overlapIssue = report.issues.find((i) => i.code === "OVERLAPPING_CLIPS");
    expect(overlapIssue).toBeDefined();
    expect(overlapIssue?.severity).toBe("error");
    expect(overlapIssue?.clipId).toBe("c3");

    const durationIssue = report.issues.find((i) => i.code === "INVALID_CLIP_DURATION");
    expect(durationIssue).toBeDefined();
    expect(durationIssue?.severity).toBe("error");
    expect(durationIssue?.clipId).toBe("c4");

    expect(report.suggestedFixes.some((cmd) => cmd.type === "RIPPLE_DELETE")).toBe(true);
  });

  it("plans a valid auto-edit batch for short-form and YouTube platforms", () => {
    const clips: TimelineClip[] = [
      makeClip({ id: "c1", name: "Hook", start: 0, duration: 3 }),
      makeClip({ id: "c2", name: "Body", start: 5, duration: 4 }),
    ];

    const plan = planAutoEdit(clips, {
      platform: "shorts",
      title: "3 Editing Tricks",
    });

    expect(plan.aspectRatio).toBe("9:16");
    expect(plan.commands.some((c) => c.type === "RIPPLE_DELETE")).toBe(true);
    expect(plan.commands.some((c) => c.type === "APPLY_COLOR_GRADE")).toBe(true);
    expect(plan.commands.some((c) => c.type === "APPLY_CAMERA_MOTION")).toBe(true);
    expect(plan.commands.some((c) => c.type === "ADD_TEXT" && c.text === "3 Editing Tricks")).toBe(
      true
    );

    for (const cmd of plan.commands) {
      const validation = defaultAdapterRegistry.validateOperation(cmd, {
        clips,
        currentTime: 0,
        selectedClipId: null,
      });
      if (validation) {
        expect(validation.valid).toBe(true);
      }
    }

    const ytPlan = planAutoEdit(clips, { platform: "youtube" });
    expect(ytPlan.aspectRatio).toBe("16:9");
  });
});
