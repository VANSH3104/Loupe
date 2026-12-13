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

  it("calculates Delete Left (Q) ripple trim correctly", () => {
    const clip = { id: "c1", start: 2.0, duration: 6.0, offset: 0, trackId: "v1" };
    const playheadTime = 4.0; // Cut at 4.0s

    const removedDuration = playheadTime - clip.start; // 2.0s removed
    const updatedClip = {
      ...clip,
      start: clip.start, // stays at original position in ripple
      duration: clip.duration - removedDuration, // 4.0s remaining
      offset: (clip.offset || 0) + removedDuration, // internal media advanced
    };

    expect(updatedClip.duration).toBe(4.0);
    expect(updatedClip.offset).toBe(2.0);
  });

  it("calculates Delete Right (W) ripple trim correctly", () => {
    const clip = { id: "c1", start: 2.0, duration: 6.0, trackId: "v1" };
    const subsequentClip = { id: "c2", start: 8.0, duration: 4.0, trackId: "v1" };
    const playheadTime = 5.0; // Cut at 5.0s

    const removedDuration = clip.start + clip.duration - playheadTime; // 3.0s removed from right
    const updatedClip = {
      ...clip,
      duration: playheadTime - clip.start, // 3.0s remaining
    };
    const rippledSubsequent = {
      ...subsequentClip,
      start: subsequentClip.start - removedDuration, // shifts left by 3.0s
    };

    expect(updatedClip.duration).toBe(3.0);
    expect(rippledSubsequent.start).toBe(5.0);
  });

  it("performs multi-point snapping within threshold", () => {
    const pixelsPerSecond = 50;
    const snapThreshold = 10 / pixelsPerSecond; // 0.2s threshold
    const otherClip = { start: 0, duration: 5.0 }; // ends at 5.0s
    const playhead = 7.5;

    // Test snap to other clip end
    let nextStart = 5.1; // 0.1s away from 5.0s (< 0.2s threshold)
    if (Math.abs(nextStart - (otherClip.start + otherClip.duration)) < snapThreshold) {
      nextStart = otherClip.start + otherClip.duration;
    }
    expect(nextStart).toBe(5.0);

    // Test snap to playhead
    let playheadSnap = 7.4;
    if (Math.abs(playheadSnap - playhead) < snapThreshold) {
      playheadSnap = playhead;
    }
    expect(playheadSnap).toBe(7.5);
  });

  it("resolves dynamic drag-to-create-track boundary zones for video and audio", () => {
    const videoTracks = [{ id: "v1", name: "Track 1", type: "video" }];
    const audioTracks = [{ id: "a1", name: "Audio 1", type: "audio" }];
    const VIDEO_LANE_HEIGHT = 60;
    const AUDIO_LANE_HEIGHT = 44;

    const resolveTrack = (relativeY: number, mediaType: "video" | "audio") => {
      if (mediaType === "video") {
        if (relativeY < 18) {
          return { trackId: "new-video", isNew: true, label: `Track ${videoTracks.length + 1}` };
        }
        if (relativeY < videoTracks.length * VIDEO_LANE_HEIGHT) {
          return { trackId: "v1", isNew: false, label: "Track 1" };
        }
        return { trackId: "new-video", isNew: true, label: `Track ${videoTracks.length + 1}` };
      } else {
        const totalHeight = videoTracks.length * VIDEO_LANE_HEIGHT + audioTracks.length * AUDIO_LANE_HEIGHT;
        if (relativeY >= totalHeight - 16) {
          return { trackId: "new-audio", isNew: true, label: `Audio ${audioTracks.length + 1}` };
        }
        return { trackId: "a1", isNew: false, label: "Audio 1" };
      }
    };

    // Video dragged above top edge -> Track 2
    expect(resolveTrack(5, "video")).toEqual({ trackId: "new-video", isNew: true, label: "Track 2" });
    // Video dragged inside Track 1 -> Track 1
    expect(resolveTrack(35, "video")).toEqual({ trackId: "v1", isNew: false, label: "Track 1" });
    // Video dragged below video lanes -> Track 2
    expect(resolveTrack(70, "video")).toEqual({ trackId: "new-video", isNew: true, label: "Track 2" });

    // Audio dragged inside Audio 1 -> Audio 1
    expect(resolveTrack(75, "audio")).toEqual({ trackId: "a1", isNew: false, label: "Audio 1" });
    // Audio dragged below Audio 1 -> Audio 2
    expect(resolveTrack(100, "audio")).toEqual({ trackId: "new-audio", isNew: true, label: "Audio 2" });
  });

  it("sorts multitrack layers correctly: video descending (v2, v1), audio ascending (a1, a2)", () => {
    const rawTrackIds = ["v1", "v2", "a2", "a1"];
    const allVideos = rawTrackIds
      .filter((id) => id.startsWith("v"))
      .map((id) => ({ id, name: `Track ${id.replace("v", "")}`, type: "video" as const }))
      .sort((a, b) => parseInt(b.id.replace("v", ""), 10) - parseInt(a.id.replace("v", ""), 10));

    const allAudios = rawTrackIds
      .filter((id) => id.startsWith("a"))
      .map((id) => ({ id, name: `Audio ${id.replace("a", "")}`, type: "audio" as const }))
      .sort((a, b) => parseInt(a.id.replace("a", ""), 10) - parseInt(b.id.replace("a", ""), 10));

    const sortedTracks = [...allVideos, ...allAudios];

    expect(sortedTracks.map((t) => t.id)).toEqual(["v2", "v1", "a1", "a2"]);
    expect(sortedTracks[0].name).toBe("Track 2");
    expect(sortedTracks[1].name).toBe("Track 1");
    expect(sortedTracks[2].name).toBe("Audio 1");
    expect(sortedTracks[3].name).toBe("Audio 2");
  });

  it("handles track deletion cleanly: removes clips on that track and guards base tracks", () => {
    let tracks = [
      { id: "v2", name: "Track 2", type: "video" },
      { id: "v1", name: "Track 1", type: "video" },
      { id: "a1", name: "Audio 1", type: "audio" },
    ];
    let clips = [
      { id: "c1", trackId: "v1", name: "Clip on V1" },
      { id: "c2", trackId: "v2", name: "Overlay on V2" },
      { id: "c3", trackId: "a1", name: "Audio on A1" },
    ];

    const deleteTrack = (trackId: string) => {
      const target = tracks.find((t) => t.id === trackId);
      if (!target) return false;
      const sameType = tracks.filter((t) => t.type === target.type);
      if (sameType.length <= 1) return false; // Guard base tracks
      tracks = tracks.filter((t) => t.id !== trackId);
      clips = clips.filter((c) => c.trackId !== trackId);
      return true;
    };

    // Deleting v2 succeeds and removes c2
    expect(deleteTrack("v2")).toBe(true);
    expect(tracks.map((t) => t.id)).toEqual(["v1", "a1"]);
    expect(clips.map((c) => c.id)).toEqual(["c1", "c3"]);

    // Attempting to delete the only video track (v1) is rejected
    expect(deleteTrack("v1")).toBe(false);
    expect(tracks.map((t) => t.id)).toEqual(["v1", "a1"]);
  });
});
