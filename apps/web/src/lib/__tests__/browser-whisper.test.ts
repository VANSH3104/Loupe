import { describe, expect, it } from "vitest";
import { normalizeAsrChunksToWords } from "../browser-whisper";

describe("browser-whisper normalizeAsrChunksToWords", () => {
  it("normalizes word-level Whisper chunks with timeline offset and filler flags", () => {
    const words = normalizeAsrChunksToWords(
      {
        chunks: [
          { text: " Hello ", timestamp: [0.0, 0.45] },
          { text: " um ", timestamp: [0.5, 0.8] },
          { text: " world.", timestamp: [0.85, 1.3] },
        ],
      },
      2.0
    );

    expect(words).toHaveLength(3);
    expect(words[0]).toMatchObject({ text: "Hello", start: 2.0, end: 2.45, isFiller: false });
    expect(words[1]).toMatchObject({ text: "um", start: 2.5, end: 2.8, isFiller: true });
    expect(words[2]).toMatchObject({ text: "world.", start: 2.85, end: 3.3, isFiller: false });
  });

  it("interpolates multi-word phrase chunks monotonically", () => {
    const words = normalizeAsrChunksToWords({
      chunks: [{ text: "one two three", timestamp: [1.0, 2.5] }],
    });

    expect(words).toHaveLength(3);
    expect(words[0].start).toBe(1.0);
    expect(words[1].start).toBeGreaterThan(words[0].start);
    expect(words[2].start).toBeGreaterThan(words[1].start);
    expect(words[2].end).toBeLessThanOrEqual(2.5);
  });
});
