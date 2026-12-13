import { describe, expect, it } from "vitest";
import {
  CAPTION_STYLE_PRESETS,
  TITLE_CARD_PRESETS,
  exportCuesToAss,
  exportCuesToSrt,
  getActiveCaptionAtTime,
  groupWordsIntoCues,
  isFillerWord,
  planTranscriptEdit,
  type CaptionStyleId,
  type TranscriptWord,
} from "../captions-engine";

describe("captions-engine", () => {
  describe("presets integrity", () => {
    it("exposes all 5 caption style presets with valid fields", () => {
      const expectedIds: CaptionStyleId[] = [
        "clean",
        "bold-pop",
        "karaoke",
        "boxed",
        "lower-third",
      ];
      expect(CAPTION_STYLE_PRESETS).toHaveLength(5);
      expect(CAPTION_STYLE_PRESETS.map((p) => p.id)).toEqual(expectedIds);

      const ids = new Set<string>();
      for (const preset of CAPTION_STYLE_PRESETS) {
        expect(ids.has(preset.id)).toBe(false);
        ids.add(preset.id);
        expect(preset.name.length).toBeGreaterThan(0);
        expect(preset.description.length).toBeGreaterThan(0);
        expect(preset.fontSize).toBeGreaterThan(0);
        expect(preset.fontWeight).toBeGreaterThan(0);
        expect(["bottom", "center", "top"]).toContain(preset.position);
        expect(["none", "pop", "fade", "slide-up"]).toContain(preset.animation);
      }
    });

    it("exposes all 14 title card presets with valid fields", () => {
      const expectedCoreNames = [
        "Hero Title",
        "Minimal Lower Third",
        "Speaker Tag",
        "Chapter Bumper",
        "Callout Pill",
        "Editorial Quote",
        "Retention Hook",
        "Magazine Title",
        "Display Impact",
        "Creator Script",
        "Clean Border Box",
        "Social Handle",
        "Tech Spec Readout",
        "Comic Sticker",
      ];
      expect(TITLE_CARD_PRESETS).toHaveLength(14);
      expect(TITLE_CARD_PRESETS.map((p) => p.name)).toEqual(expectedCoreNames);

      const ids = new Set<string>();
      for (const preset of TITLE_CARD_PRESETS) {
        expect(ids.has(preset.id)).toBe(false);
        ids.add(preset.id);
        expect(["title", "lower-third", "callout"]).toContain(preset.category);
        expect(["center", "bottom", "top"]).toContain(preset.position);
        expect(preset.defaultText.length).toBeGreaterThan(0);
        expect(preset.fontSize).toBeGreaterThan(0);
        expect(preset.defaultDuration).toBeGreaterThan(0);
      }
    });
  });

  describe("isFillerWord", () => {
    it("detects common filler words regardless of case or punctuation", () => {
      expect(isFillerWord("um")).toBe(true);
      expect(isFillerWord("Uh,")).toBe(true);
      expect(isFillerWord("ERM...")).toBe(true);
      expect(isFillerWord("hmm!")).toBe(true);
      expect(isFillerWord("uh-huh")).toBe(true);
      expect(isFillerWord("  ah  ")).toBe(true);
    });

    it("returns false for non-filler words and empty strings", () => {
      expect(isFillerWord("hello")).toBe(false);
      expect(isFillerWord("video")).toBe(false);
      expect(isFillerWord("umbrella")).toBe(false);
      expect(isFillerWord("")).toBe(false);
      expect(isFillerWord("...")).toBe(false);
    });
  });

  describe("groupWordsIntoCues", () => {
    it("returns empty array for empty input", () => {
      expect(groupWordsIntoCues([])).toEqual([]);
    });

    it("splits cues by maxWordsPerCue and maxGapSec", () => {
      const words: TranscriptWord[] = [
        { text: "One", start: 0.0, end: 0.3 },
        { text: "two", start: 0.35, end: 0.6 },
        { text: "three", start: 0.65, end: 0.9 },
        { text: "four", start: 0.95, end: 1.2 },
        // Large gap before "five"
        { text: "five", start: 2.5, end: 2.8 },
        { text: "six", start: 2.9, end: 3.2 },
      ];

      const cues = groupWordsIntoCues(words, 3, 0.5);
      expect(cues).toHaveLength(3);

      expect(cues[0]).toMatchObject({
        id: "cue-1",
        start: 0.0,
        end: 0.9,
        text: "One two three",
      });
      expect(cues[0].words).toHaveLength(3);

      expect(cues[1]).toMatchObject({
        id: "cue-2",
        start: 0.95,
        end: 1.2,
        text: "four",
      });

      expect(cues[2]).toMatchObject({
        id: "cue-3",
        start: 2.5,
        end: 3.2,
        text: "five six",
      });
    });
  });

  describe("planTranscriptEdit", () => {
    it("removes filler words and re-times remaining words and cues onto compacted timeline", () => {
      const words: TranscriptWord[] = [
        { text: "Hello", start: 0.0, end: 0.5 },
        { text: "um,", start: 0.6, end: 1.0 },
        { text: "world", start: 1.1, end: 1.6 },
        { text: "custom-filler", start: 1.7, end: 2.0, isFiller: true },
        { text: "today!", start: 2.1, end: 2.6 },
      ];

      const plan = planTranscriptEdit(words, { removeFillers: true });

      expect(plan.stats).toEqual({
        fillersRemoved: 2,
        pausesRemoved: 0,
        phrasesRemoved: 0,
        timeSavedSec: 0.7,
      });

      expect(plan.keepRanges).toEqual([
        { start: 0, end: 0.6 },
        { start: 1.0, end: 1.7 },
        { start: 2.0, end: 2.6 },
      ]);

      expect(plan.cues).toHaveLength(1);
      expect(plan.cues[0].text).toBe("Hello world today!");
      expect(plan.cues[0].start).toBe(0);
      expect(plan.cues[0].end).toBe(1.9);

      const retimedWords = plan.cues[0].words!;
      expect(retimedWords[0]).toMatchObject({ text: "Hello", start: 0, end: 0.5 });
      expect(retimedWords[1]).toMatchObject({ text: "world", start: 0.7, end: 1.2 });
      expect(retimedWords[2]).toMatchObject({ text: "today!", start: 1.4, end: 1.9 });
    });

    it("removes long pauses >= minPauseSec and keeps cues synced", () => {
      const words: TranscriptWord[] = [
        { text: "First", start: 0.0, end: 0.4 },
        { text: "part.", start: 0.5, end: 0.9 },
        // 1.5s pause between 0.9 and 2.4
        { text: "Second", start: 2.4, end: 2.9 },
        { text: "part.", start: 3.0, end: 3.4 },
      ];

      const plan = planTranscriptEdit(words, {
        minPauseSec: 1.0,
        totalDurationSec: 4.5, // includes 1.1s trailing pause
      });

      expect(plan.stats.pausesRemoved).toBe(2);
      expect(plan.stats.timeSavedSec).toBe(2.6);
      expect(plan.keepRanges).toEqual([{ start: 0, end: 0.9 }, { start: 2.4, end: 3.4 }]);

      // In compacted timeline, "Second" starts immediately at 0.9s
      const allWords = plan.cues.flatMap((c) => c.words ?? []);
      expect(allWords.map((w) => w.text)).toEqual([
        "First",
        "part.",
        "Second",
        "part.",
      ]);
      expect(allWords[2].start).toBe(0.9);
      expect(allWords[3].end).toBe(1.9);
    });

    it("removes matching multi-word phrases and combines with filler/pause removal", () => {
      const words: TranscriptWord[] = [
        { text: "Welcome", start: 0.0, end: 0.5 },
        { text: "you", start: 0.6, end: 0.8 },
        { text: "know", start: 0.8, end: 1.1 },
        { text: "uh", start: 1.2, end: 1.5 },
        { text: "back", start: 1.6, end: 2.0 },
      ];

      const plan = planTranscriptEdit(words, {
        removeFillers: true,
        removePhrases: ["you know"],
      });

      expect(plan.stats).toEqual({
        fillersRemoved: 1,
        pausesRemoved: 0,
        phrasesRemoved: 1,
        timeSavedSec: 0.8,
      });

      expect(plan.cues).toHaveLength(1);
      expect(plan.cues[0].text).toBe("Welcome back");
      expect(plan.cues[0].start).toBe(0);
      expect(plan.cues[0].end).toBe(1.2);
    });
  });

  describe("getActiveCaptionAtTime", () => {
    const cues = groupWordsIntoCues([
      { text: "We", start: 1.0, end: 1.3 },
      { text: "build", start: 1.4, end: 1.8 },
      { text: "fast", start: 1.9, end: 2.3 },
    ]);

    it("returns null outside any cue", () => {
      expect(getActiveCaptionAtTime(cues, 0.5)).toBeNull();
      expect(getActiveCaptionAtTime(cues, 2.5)).toBeNull();
    });

    it("returns the active cue and exact word index during speech", () => {
      const hit0 = getActiveCaptionAtTime(cues, 1.1);
      expect(hit0?.cue.id).toBe("cue-1");
      expect(hit0?.activeWordIndex).toBe(0);

      const hit1 = getActiveCaptionAtTime(cues, 1.6);
      expect(hit1?.activeWordIndex).toBe(1);

      const hit2 = getActiveCaptionAtTime(cues, 2.3);
      expect(hit2?.activeWordIndex).toBe(2);
    });

    it("keeps the most recently started word active during an inter-word gap", () => {
      const gapHit = getActiveCaptionAtTime(cues, 1.35);
      expect(gapHit?.cue.id).toBe("cue-1");
      expect(gapHit?.activeWordIndex).toBe(0);
    });

    it("returns activeWordIndex -1 when cue has no words array", () => {
      const result = getActiveCaptionAtTime(
        [{ id: "c1", start: 0, end: 2, text: "No words" }],
        1.0
      );
      expect(result).toEqual({
        cue: { id: "c1", start: 0, end: 2, text: "No words" },
        activeWordIndex: -1,
      });
    });
  });

  describe("exportCuesToSrt and exportCuesToAss", () => {
    const cues = groupWordsIntoCues(
      [
        { text: "Hello", start: 0.5, end: 1.0 },
        { text: "world", start: 1.1, end: 1.75 },
        { text: "Next", start: 3.0, end: 3.5 },
        { text: "line", start: 3.6, end: 4.2 },
      ],
      2,
      0.5
    );

    it("exports valid SRT subtitles", () => {
      expect(exportCuesToSrt([])).toBe("");
      const srt = exportCuesToSrt(cues);
      expect(srt).toBe(
        [
          "1",
          "00:00:00,500 --> 00:00:01,750",
          "Hello world",
          "",
          "2",
          "00:00:03,000 --> 00:00:04,200",
          "Next line",
        ].join("\n")
      );
    });

    it("exports ASS subtitles with karaoke \\k word timing tags", () => {
      const ass = exportCuesToAss(cues, "karaoke", 1280, 720);
      expect(ass).toContain("PlayResX: 1280");
      expect(ass).toContain("PlayResY: 720");
      expect(ass).toContain(
        "Dialogue: 0,0:00:00.50,0:00:01.75,Default,,0,0,0,,{\\k50}Hello {\\k65}world"
      );
      expect(ass).toContain(
        "Dialogue: 0,0:00:03.00,0:00:04.20,Default,,0,0,0,,{\\k50}Next {\\k60}line"
      );
    });

    it("applies uppercase transform in ASS for bold-pop style", () => {
      const ass = exportCuesToAss(cues, "bold-pop");
      expect(ass).toContain("PlayResX: 1920");
      expect(ass).toContain("PlayResY: 1080");
      expect(ass).toContain("HELLO WORLD");
      expect(ass).toContain("NEXT LINE");
    });
  });
});
