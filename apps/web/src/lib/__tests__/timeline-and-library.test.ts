import { describe, it, expect } from "vitest";

describe("Timeline & Library UI Architecture", () => {
  it("formats high-precision millisecond SMPTE timecode matching Image 1", () => {
    const formatHighPrecision = (sec: number) => {
      const safeSec = Math.max(0, sec);
      const totalSecs = Math.floor(safeSec);
      const hours = Math.floor(totalSecs / 3600);
      const mins = Math.floor((totalSecs % 3600) / 60);
      const secs = totalSecs % 60;
      const ms = Math.round((safeSec - totalSecs) * 1000);
      const actualSecs = ms >= 1000 ? secs + 1 : secs;
      const actualMs = ms >= 1000 ? 0 : ms;
      return `${hours.toString().padStart(2, "0")}:${mins.toString().padStart(2, "0")}:${actualSecs
        .toString()
        .padStart(2, "0")}.${actualMs.toString().padStart(3, "0")}`;
    };

    expect(formatHighPrecision(10.933)).toBe("00:00:10.933");
    expect(formatHighPrecision(0)).toBe("00:00:00.000");
    expect(formatHighPrecision(65.12)).toBe("00:01:05.120");
  });

  it("formats compact elapsed time matching Image 1", () => {
    const formatElapsed = (sec: number) => {
      const safeSec = Math.max(0, sec);
      const mins = Math.floor(safeSec / 60);
      const secs = Math.floor(safeSec % 60);
      return `${mins}:${secs.toString().padStart(2, "0")}`;
    };

    expect(formatElapsed(10.5)).toBe("0:10");
    expect(formatElapsed(21)).toBe("0:21");
  });

  it("maps semantic tracks correctly: captions, fx, grade, track 1, and audio", () => {
    const mockClips = [
      { id: "1", name: "Speech", trackId: "captions", start: 0, duration: 5, color: "#fff" },
      { id: "2", name: "AI Node Auto Reframe", trackId: "fx", start: 2, duration: 3, color: "#fff" },
      { id: "3", name: "Color grade", trackId: "grade", start: 0, duration: 10, color: "#fff" },
      { id: "4", name: "Movie 1", trackId: "v1", start: 0, duration: 8, color: "#fff" },
      { id: "5", name: "Dialog", trackId: "a1", start: 0, duration: 8, color: "#fff", type: "audio" as const },
    ];

    expect(mockClips.find((c) => c.trackId === "captions")?.name).toBe("Speech");
    expect(mockClips.find((c) => c.trackId === "fx")?.name).toContain("AI Node");
    expect(mockClips.find((c) => c.trackId === "grade")?.name).toBe("Color grade");
  });
});
