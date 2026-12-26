import { describe, expect, it } from "vitest";
import { renumberTrackNames, type NumberableTrack } from "../timeline-tracks";

describe("renumberTrackNames", () => {
  it("shifts Audio 2 to Audio 1 when Audio 1 is deleted while keeping track IDs", () => {
    const remaining: NumberableTrack[] = [
      { id: "v1", name: "Track 1", type: "video" },
      { id: "a2", name: "Audio 2", type: "audio" },
      { id: "a3", name: "Audio 3", type: "audio" },
    ];

    const result = renumberTrackNames(remaining);

    expect(result).toEqual([
      { id: "v1", name: "Track 1", type: "video" },
      { id: "a2", name: "Audio 1", type: "audio" },
      { id: "a3", name: "Audio 2", type: "audio" },
    ]);
  });

  it("shifts stacked video tracks descending so bottom track becomes Track 1", () => {
    const remaining: NumberableTrack[] = [
      { id: "v3", name: "Track 3", type: "video" },
      { id: "v2", name: "Track 2", type: "video" },
      { id: "a1", name: "Audio 1", type: "audio" },
    ];

    const result = renumberTrackNames(remaining);

    expect(result).toEqual([
      { id: "v3", name: "Track 2", type: "video" },
      { id: "v2", name: "Track 1", type: "video" },
      { id: "a1", name: "Audio 1", type: "audio" },
    ]);
  });

  it("preserves custom track names and special grid/scene tracks", () => {
    const remaining: NumberableTrack[] = [
      { id: "scene", name: "Scene", type: "video" },
      { id: "v1", name: "Main Camera", type: "video" },
      { id: "a2", name: "Voiceover", type: "audio" },
      { id: "a3", name: "Audio 3", type: "audio" },
    ];

    const result = renumberTrackNames(remaining);

    expect(result).toEqual([
      { id: "scene", name: "Scene", type: "video" },
      { id: "v1", name: "Main Camera", type: "video" },
      { id: "a2", name: "Voiceover", type: "audio" },
      { id: "a3", name: "Audio 2", type: "audio" },
    ]);
  });
});
