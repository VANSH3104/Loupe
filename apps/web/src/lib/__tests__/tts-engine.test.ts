import { describe, expect, it } from "vitest";
import { buildSyncedCaptionsFromScript } from "../tts-engine";

describe("tts-engine", () => {
  it("builds proportionally timed synced captions covering [startSec, startSec + durationSec]", () => {
    const script = "Hello everyone welcome to Loupe Studio today we are editing a video";
    const cues = buildSyncedCaptionsFromScript(script, 2.0, 6.0, 4);

    expect(cues.length).toBe(3);
    expect(cues[0].start).toBe(2.0);
    expect(cues[cues.length - 1].end).toBeCloseTo(8.0, 2);
    for (let i = 1; i < cues.length; i++) {
      expect(cues[i].start).toBeCloseTo(cues[i - 1].end, 3);
    }
  });

  it("returns empty array for empty text or zero duration", () => {
    expect(buildSyncedCaptionsFromScript("   ", 0, 3)).toEqual([]);
    expect(buildSyncedCaptionsFromScript("Hello", 0, 0)).toEqual([]);
  });
});
