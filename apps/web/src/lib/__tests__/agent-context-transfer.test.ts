// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import {
  formatTimelineSelectionContext,
  saveDataUrlAttachmentToLoupe,
} from "../ai/agent-context-transfer";
import type { TimelineClip } from "@/types/editor";

describe("Phase 4: Agent Context Transfer & Attachments", () => {
  it("formats selected clips, range, playhead, and screenshot into structured context", () => {
    const clip: TimelineClip = {
      id: "vid_1",
      name: "intro.mov",
      type: "video",
      trackId: "v1",
      start: 2.5,
      duration: 6.0,
      offset: 1.0,
      speed: 1.5,
      color: "bg-blue-900",
    };

    const text = formatTimelineSelectionContext({
      projectName: "Demo",
      currentTime: 4.25,
      selectedClips: [clip],
      range: { start: 2.5, end: 5.5 },
      screenshotRelPath: "cache/attachments/frame_4.25s.png",
      screenshotAbsPath: "/tmp/Demo.loupe/cache/attachments/frame_4.25s.png",
      note: "Add halation here",
    });

    expect(text).toContain("[Loupe Timeline Context]");
    expect(text).toContain("playhead: 4.25s");
    expect(text).toContain("range: 2.50s - 5.50s");
    expect(text).toContain("id=vid_1 | track=v1 | type=video | 2.50s-8.50s");
    expect(text).toContain("speed=1.5x, offset=1.00s");
    expect(text).toContain("frame_screenshot: cache/attachments/frame_4.25s.png");
    expect(text).toContain("request: Add halation here");
  });

  it("handles empty clip selection and invalid dataUrl safely", async () => {
    const text = formatTimelineSelectionContext({
      currentTime: 0,
      selectedClips: [],
    });
    expect(text).toContain("selected_clips: none");

    const invalid = await saveDataUrlAttachmentToLoupe("not-a-data-url");
    expect(invalid).toBeNull();
  });
});
