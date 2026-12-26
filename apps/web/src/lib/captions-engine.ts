export interface TranscriptWord {
  text: string;
  start: number;
  end: number;
  confidence?: number;
  isFiller?: boolean;
}

export interface CaptionCue {
  id: string;
  start: number;
  end: number;
  text: string;
  words?: TranscriptWord[];
}

export type CaptionStyleId =
  | "clean"
  | "bold-pop"
  | "karaoke"
  | "boxed"
  | "lower-third";

export interface CaptionStylePreset {
  id: CaptionStyleId;
  name: string;
  description: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  color: string;
  highlightColor: string;
  backgroundColor: string;
  outlineColor: string;
  position: "bottom" | "center" | "top";
  uppercase?: boolean;
  animation: "none" | "pop" | "fade" | "slide-up";
}

export const CAPTION_STYLE_PRESETS: CaptionStylePreset[] = [
  {
    id: "clean",
    name: "Clean",
    description: "Minimal readable subtitles with subtle drop shadow.",
    fontFamily: "Inter, system-ui, sans-serif",
    fontSize: 42,
    fontWeight: 600,
    color: "#FFFFFF",
    highlightColor: "#FFFFFF",
    backgroundColor: "rgba(0, 0, 0, 0)",
    outlineColor: "#000000",
    position: "bottom",
    uppercase: false,
    animation: "fade",
  },
  {
    id: "bold-pop",
    name: "Bold Pop",
    description: "High-impact uppercase captions with punchy pop-in motion.",
    fontFamily: "Inter, system-ui, sans-serif",
    fontSize: 56,
    fontWeight: 800,
    color: "#FFFFFF",
    highlightColor: "#FACC15",
    backgroundColor: "rgba(0, 0, 0, 0)",
    outlineColor: "#09090B",
    position: "center",
    uppercase: true,
    animation: "pop",
  },
  {
    id: "karaoke",
    name: "Karaoke",
    description: "Word-by-word active highlight synced to speech timing.",
    fontFamily: "Inter, system-ui, sans-serif",
    fontSize: 50,
    fontWeight: 700,
    color: "#E4E4E7",
    highlightColor: "#38BDF8",
    backgroundColor: "rgba(9, 9, 11, 0.55)",
    outlineColor: "#09090B",
    position: "bottom",
    uppercase: false,
    animation: "pop",
  },
  {
    id: "boxed",
    name: "Boxed",
    description: "High-contrast pill backdrop for busy visual backgrounds.",
    fontFamily: "Inter, system-ui, sans-serif",
    fontSize: 44,
    fontWeight: 600,
    color: "#FFFFFF",
    highlightColor: "#A855F7",
    backgroundColor: "rgba(9, 9, 11, 0.82)",
    outlineColor: "#000000",
    position: "bottom",
    uppercase: false,
    animation: "slide-up",
  },
  {
    id: "lower-third",
    name: "Lower Third",
    description: "Editorial broadcast-style caption bar anchored low.",
    fontFamily: "Inter, system-ui, sans-serif",
    fontSize: 38,
    fontWeight: 500,
    color: "#F4F4F5",
    highlightColor: "#F97316",
    backgroundColor: "rgba(24, 24, 27, 0.78)",
    outlineColor: "#18181B",
    position: "bottom",
    uppercase: false,
    animation: "slide-up",
  },
];

export interface TitleCardPreset {
  id: string;
  name: string;
  category: "title" | "lower-third" | "callout";
  description: string;
  defaultText: string;
  fontSize: number;
  color: string;
  position: "center" | "bottom" | "top";
  defaultDuration: number;
  motionPresetId?: string;
  fontFamily?: string;
  fontWeight?: number | string;
  previewText?: string;
  shadow?: string;
  defaultAnimation?: string;
  backgroundColor?: string;
  borderColor?: string;
  uppercase?: boolean;
  italic?: boolean;
  outlineColor?: string;
  outlineWidth?: number;
  behindSubject?: boolean;
  customEffectCode?: string;
  animationOut?: string;
}

export const TITLE_CARD_PRESETS: TitleCardPreset[] = [
  {
    id: "hero-title",
    name: "Hero Title",
    category: "title",
    description: "Centered full-frame opener for intros and main sections.",
    defaultText: "Your Story Starts Here",
    fontSize: 72,
    color: "#FFFFFF",
    position: "center",
    defaultDuration: 3.5,
    motionPresetId: "fade-scale-in",
    fontFamily: "'Inter', system-ui, sans-serif",
    fontWeight: 800,
    previewText: "New\nChapter",
    shadow: "0 4px 24px rgba(0, 0, 0, 0.65)",
    defaultAnimation: "fade-scale-in",
  },
  {
    id: "minimal-lower-third",
    name: "Minimal Lower Third",
    category: "lower-third",
    description: "Clean single-line editorial identifier anchored at the bottom.",
    defaultText: "Alex Rivera — Creative Director",
    fontSize: 34,
    color: "#F4F4F5",
    position: "bottom",
    defaultDuration: 4.0,
    motionPresetId: "rise-up",
    fontFamily: "'Inter', system-ui, sans-serif",
    fontWeight: 500,
    previewText: "Alex Rivera\nCreative Director",
    shadow: "0 2px 10px rgba(0, 0, 0, 0.55)",
    defaultAnimation: "rise-up",
  },
  {
    id: "speaker-tag",
    name: "Speaker Tag",
    category: "lower-third",
    description: "Compact speaker name and role badge for interviews.",
    defaultText: "Dr. Maya Lin • AI Research",
    fontSize: 32,
    color: "#FFFFFF",
    position: "bottom",
    defaultDuration: 3.5,
    motionPresetId: "slide-in-left",
    fontFamily: "'JetBrains Mono', 'SF Mono', monospace",
    fontWeight: 600,
    previewText: "Dr. Maya Lin\nAI Research",
    shadow: "0 2px 12px rgba(0, 0, 0, 0.6)",
    defaultAnimation: "slide-in-left",
  },
  {
    id: "chapter-bumper",
    name: "Chapter Bumper",
    category: "title",
    description: "Bold section divider to structure multi-part videos.",
    defaultText: "Chapter 01 — The Setup",
    fontSize: 56,
    color: "#FACC15",
    position: "center",
    defaultDuration: 2.5,
    motionPresetId: "cinematic-rise",
    fontFamily: "'Space Grotesk', 'Inter', system-ui, sans-serif",
    fontWeight: 900,
    previewText: "CHAPTER\n01",
    shadow: "0 6px 28px rgba(250, 204, 21, 0.25), 0 3px 12px rgba(0, 0, 0, 0.7)",
    defaultAnimation: "cinematic-rise",
  },
  {
    id: "callout-pill",
    name: "Callout Pill",
    category: "callout",
    description: "Top-anchored highlight pill for key takeaways or tips.",
    defaultText: "Pro Tip: Cut pauses over 0.8s",
    fontSize: 30,
    color: "#38BDF8",
    position: "top",
    defaultDuration: 3.0,
    motionPresetId: "pop-in",
    fontFamily: "'Plus Jakarta Sans', 'Inter', system-ui, sans-serif",
    fontWeight: 700,
    previewText: "Pro Tip\nCut > 0.8s",
    shadow: "0 4px 16px rgba(56, 189, 248, 0.3), 0 2px 8px rgba(0, 0, 0, 0.5)",
    defaultAnimation: "pop-in",
  },
  {
    id: "kinetic-quote",
    name: "Editorial Quote",
    category: "callout",
    description: "Expressive italic pull-quote card for memorable soundbites.",
    defaultText: "“Simplicity is the ultimate sophistication.”",
    fontSize: 48,
    color: "#FFFFFF",
    position: "center",
    defaultDuration: 4.0,
    motionPresetId: "settle-up",
    fontFamily: "'DM Serif Display', 'Georgia', serif",
    fontWeight: 400,
    italic: true,
    previewText: "“Simplicity\nis key.”",
    shadow: "0 4px 20px rgba(0, 0, 0, 0.7)",
    defaultAnimation: "settle-up",
  },
  {
    id: "pop-hook",
    name: "Retention Hook",
    category: "title",
    description: "High-contrast yellow punch box hook for Reels, Shorts & YouTube intros.",
    defaultText: "WAIT FOR THE END",
    fontSize: 64,
    color: "#111827",
    backgroundColor: "#FACC15",
    uppercase: true,
    position: "center",
    defaultDuration: 2.5,
    fontFamily: "'Anton', 'Montserrat', sans-serif",
    fontWeight: 800,
    previewText: "WAIT FOR\nTHE END",
    shadow: "0 2px 0 rgba(0, 0, 0, 0.25)",
  },
  {
    id: "editorial-serif",
    name: "Magazine Title",
    category: "title",
    description: "High-contrast luxury serif headline for documentaries and vlogs.",
    defaultText: "The Quiet Hours",
    fontSize: 68,
    color: "#F8FAFC",
    position: "center",
    defaultDuration: 3.5,
    fontFamily: "'DM Serif Display', 'Georgia', serif",
    fontWeight: 400,
    previewText: "The Quiet\nHours",
    shadow: "0 6px 24px rgba(0, 0, 0, 0.75)",
  },
  {
    id: "bold-outline",
    name: "Display Impact",
    category: "title",
    description: "Ultra-heavy condensed display title for high-energy intros.",
    defaultText: "NEXT LEVEL",
    fontSize: 78,
    color: "#FFFFFF",
    uppercase: true,
    position: "center",
    defaultDuration: 2.8,
    fontFamily: "'Archivo Black', 'Montserrat', sans-serif",
    fontWeight: 900,
    previewText: "NEXT\nLEVEL",
    shadow: "0 4px 0 #18181B, 0 8px 24px rgba(0,0,0,0.8)",
  },
  {
    id: "brush-vibe",
    name: "Creator Script",
    category: "title",
    description: "Warm handwritten script accent for personal vlogs and travel.",
    defaultText: "Summer Diaries",
    fontSize: 60,
    color: "#FDE68A",
    position: "center",
    defaultDuration: 3.2,
    fontFamily: "'Pacifico', cursive",
    fontWeight: 400,
    previewText: "Summer\nDiaries",
    shadow: "0 4px 18px rgba(0, 0, 0, 0.75)",
  },
  {
    id: "apple-box",
    name: "Clean Border Box",
    category: "lower-third",
    description: "Thin-lined rectangular border lower third with crisp tracked type.",
    defaultText: "SAN FRANCISCO • DAY 02",
    fontSize: 28,
    color: "#F4F4F5",
    backgroundColor: "rgba(15, 17, 23, 0.72)",
    borderColor: "rgba(255, 255, 255, 0.35)",
    uppercase: true,
    position: "bottom",
    defaultDuration: 4.0,
    fontFamily: "'Space Grotesk', 'Inter', sans-serif",
    fontWeight: 600,
    previewText: "SAN FRANCISCO\nDAY 02",
    shadow: "none",
  },
  {
    id: "social-handle",
    name: "Social Handle",
    category: "lower-third",
    description: "Clean creator @handle pill anchored at the bottom.",
    defaultText: "@loupe.studio",
    fontSize: 30,
    color: "#FFFFFF",
    backgroundColor: "rgba(24, 24, 27, 0.85)",
    borderColor: "rgba(56, 189, 248, 0.55)",
    position: "bottom",
    defaultDuration: 3.5,
    fontFamily: "'Inter', system-ui, sans-serif",
    fontWeight: 600,
    previewText: "@loupe\n.studio",
    shadow: "none",
  },
  {
    id: "tech-spec",
    name: "Tech Spec Readout",
    category: "callout",
    description: "Monospace spec callout for product reviews and tutorials.",
    defaultText: "4K • 60FPS • LOG-C",
    fontSize: 28,
    color: "#34D399",
    backgroundColor: "rgba(6, 78, 59, 0.35)",
    borderColor: "rgba(52, 211, 153, 0.45)",
    uppercase: true,
    position: "top",
    defaultDuration: 3.0,
    fontFamily: "'JetBrains Mono', monospace",
    fontWeight: 600,
    previewText: "4K • 60FPS\nLOG-C",
    shadow: "none",
  },
  {
    id: "sticker-pop",
    name: "Comic Sticker",
    category: "callout",
    description: "Punchy comic-style sticker badge inspired by Vedit title cards.",
    defaultText: "BOOM!",
    fontSize: 64,
    color: "#FFFFFF",
    backgroundColor: "#EF4444",
    uppercase: true,
    position: "center",
    defaultDuration: 2.0,
    fontFamily: "'Bangers', cursive",
    fontWeight: 400,
    previewText: "BOOM!",
    shadow: "2px 3px 0 #18181B",
  },
];

const FILLER_WORDS = new Set([
  "um",
  "umm",
  "uh",
  "uhh",
  "er",
  "err",
  "erm",
  "ah",
  "ahh",
  "eh",
  "hm",
  "hmm",
  "mhm",
  "mm",
  "mmm",
  "uh-huh",
  "uh-uh",
  "huh",
]);

function normalizeToken(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^[^a-z0-9-]+|[^a-z0-9-]+$/gi, "");
}

function roundTime(sec: number): number {
  return Math.round(sec * 1_000_000) / 1_000_000;
}

/**
 * Returns true if the given spoken token is a hesitation/filler word
 * (e.g. "um", "uh", "er", "ah", "hmm", "erm"), ignoring surrounding punctuation.
 */
export function isFillerWord(word: string): boolean {
  const normalized = normalizeToken(word);
  if (!normalized) return false;
  return FILLER_WORDS.has(normalized);
}

/**
 * Groups chronological transcript words into CaptionCue segments,
 * starting a new cue whenever `maxWordsPerCue` is reached or the silence gap
 * between consecutive words exceeds `maxGapSec`.
 */
export function groupWordsIntoCues(
  words: TranscriptWord[],
  maxWordsPerCue = 6,
  maxGapSec = 0.6
): CaptionCue[] {
  if (words.length === 0) return [];

  const limit = Math.max(1, Math.floor(maxWordsPerCue));
  const cues: CaptionCue[] = [];
  let bucket: TranscriptWord[] = [];

  const flush = () => {
    if (bucket.length === 0) return;
    const text = bucket
      .map((w) => w.text.trim())
      .filter(Boolean)
      .join(" ");
    cues.push({
      id: `cue-${cues.length + 1}`,
      start: bucket[0].start,
      end: bucket[bucket.length - 1].end,
      text,
      words: bucket.map((w) => ({ ...w })),
    });
    bucket = [];
  };

  for (const word of words) {
    if (bucket.length > 0) {
      const prev = bucket[bucket.length - 1];
      const gap = word.start - prev.end;
      if (bucket.length >= limit || gap > maxGapSec) {
        flush();
      }
    }
    bucket.push(word);
  }
  flush();

  return cues;
}

export interface TimeRange {
  start: number;
  end: number;
}

export interface TranscriptEditOptions {
  removeFillers?: boolean;
  minPauseSec?: number;
  removePhrases?: string[];
  totalDurationSec?: number;
}

export interface TranscriptEditPlan {
  keepRanges: TimeRange[];
  cues: CaptionCue[];
  stats: {
    fillersRemoved: number;
    pausesRemoved: number;
    phrasesRemoved: number;
    timeSavedSec: number;
  };
}

function mergeRanges(ranges: TimeRange[]): TimeRange[] {
  if (ranges.length === 0) return [];
  const sorted = [...ranges]
    .filter((r) => r.end > r.start)
    .sort((a, b) => a.start - b.start);
  if (sorted.length === 0) return [];

  const merged: TimeRange[] = [{ ...sorted[0] }];
  for (let i = 1; i < sorted.length; i++) {
    const current = sorted[i];
    const last = merged[merged.length - 1];
    if (current.start <= last.end + 1e-9) {
      last.end = Math.max(last.end, current.end);
    } else {
      merged.push({ ...current });
    }
  }
  return merged;
}

function mapTimeToCompactedTimeline(
  timeSec: number,
  keepRanges: readonly TimeRange[]
): number {
  let offset = 0;
  for (const range of keepRanges) {
    if (timeSec <= range.start) {
      return roundTime(offset);
    }
    if (timeSec <= range.end) {
      return roundTime(offset + (timeSec - range.start));
    }
    offset += range.end - range.start;
  }
  return roundTime(offset);
}

/**
 * Plans non-destructive timeline cuts for filler words, long pauses, and
 * unwanted phrases, then re-times all remaining words and CaptionCues onto
 * the compacted timeline so captions stay 100% synced with the edited cuts.
 */
export function planTranscriptEdit(
  words: TranscriptWord[],
  options: TranscriptEditOptions = {}
): TranscriptEditPlan {
  const {
    removeFillers = false,
    minPauseSec,
    removePhrases = [],
    totalDurationSec,
  } = options;

  const inferredEnd =
    words.length > 0 ? Math.max(...words.map((w) => w.end)) : 0;
  const totalDuration = Math.max(
    0,
    totalDurationSec !== undefined ? totalDurationSec : inferredEnd
  );

  if (words.length === 0) {
    return {
      keepRanges: totalDuration > 0 ? [{ start: 0, end: totalDuration }] : [],
      cues: [],
      stats: {
        fillersRemoved: 0,
        pausesRemoved: 0,
        phrasesRemoved: 0,
        timeSavedSec: 0,
      },
    };
  }

  const removedIndices = new Set<number>();
  let phrasesRemoved = 0;
  let fillersRemoved = 0;
  let pausesRemoved = 0;

  // 1. Match contiguous multi-word or single-word phrases (case/punctuation-insensitive).
  const normalizedWordTokens = words.map((w) => normalizeToken(w.text));
  const phraseTokenLists = removePhrases
    .map((phrase) =>
      phrase
        .split(/\s+/)
        .map(normalizeToken)
        .filter(Boolean)
    )
    .filter((tokens) => tokens.length > 0)
    .sort((a, b) => b.length - a.length);

  if (phraseTokenLists.length > 0) {
    let i = 0;
    while (i < words.length) {
      let matchedLength = 0;
      for (const phraseTokens of phraseTokenLists) {
        if (i + phraseTokens.length > words.length) continue;
        let matches = true;
        for (let j = 0; j < phraseTokens.length; j++) {
          if (
            removedIndices.has(i + j) ||
            normalizedWordTokens[i + j] !== phraseTokens[j]
          ) {
            matches = false;
            break;
          }
        }
        if (matches) {
          matchedLength = phraseTokens.length;
          break;
        }
      }
      if (matchedLength > 0) {
        for (let j = 0; j < matchedLength; j++) {
          removedIndices.add(i + j);
        }
        phrasesRemoved += 1;
        i += matchedLength;
      } else {
        i += 1;
      }
    }
  }

  // 2. Mark filler words not already removed by phrase matching.
  if (removeFillers) {
    for (let i = 0; i < words.length; i++) {
      if (removedIndices.has(i)) continue;
      const word = words[i];
      if (word.isFiller === true || isFillerWord(word.text)) {
        removedIndices.add(i);
        fillersRemoved += 1;
      }
    }
  }

  const cutRanges: TimeRange[] = [];
  for (const idx of removedIndices) {
    const w = words[idx];
    const start = Math.max(0, w.start);
    const end = Math.min(totalDuration, w.end);
    if (end > start) {
      cutRanges.push({ start, end });
    }
  }

  const keptWords = words.filter((_, idx) => !removedIndices.has(idx));

  // 3. Identify pauses >= minPauseSec between kept words (and leading/trailing silence).
  if (minPauseSec !== undefined && minPauseSec > 0) {
    if (keptWords.length === 0) {
      if (totalDuration >= minPauseSec) {
        cutRanges.push({ start: 0, end: totalDuration });
        pausesRemoved += 1;
      }
    } else {
      if (keptWords[0].start >= minPauseSec) {
        cutRanges.push({ start: 0, end: keptWords[0].start });
        pausesRemoved += 1;
      }
      for (let i = 1; i < keptWords.length; i++) {
        const prevEnd = keptWords[i - 1].end;
        const nextStart = keptWords[i].start;
        if (nextStart - prevEnd >= minPauseSec) {
          cutRanges.push({ start: prevEnd, end: nextStart });
          pausesRemoved += 1;
        }
      }
      const lastEnd = keptWords[keptWords.length - 1].end;
      if (totalDuration - lastEnd >= minPauseSec) {
        cutRanges.push({ start: lastEnd, end: totalDuration });
        pausesRemoved += 1;
      }
    }
  }

  const mergedCuts = mergeRanges(cutRanges);

  // 4. Compute keepRanges as the complement of mergedCuts within [0, totalDuration].
  const keepRanges: TimeRange[] = [];
  let cursor = 0;
  for (const cut of mergedCuts) {
    const clampedStart = Math.max(cursor, Math.min(totalDuration, cut.start));
    const clampedEnd = Math.max(clampedStart, Math.min(totalDuration, cut.end));
    if (clampedStart > cursor) {
      keepRanges.push({
        start: roundTime(cursor),
        end: roundTime(clampedStart),
      });
    }
    cursor = clampedEnd;
  }
  if (cursor < totalDuration) {
    keepRanges.push({
      start: roundTime(cursor),
      end: roundTime(totalDuration),
    });
  }

  const keptDuration = keepRanges.reduce(
    (sum, r) => sum + (r.end - r.start),
    0
  );
  const timeSavedSec = roundTime(Math.max(0, totalDuration - keptDuration));

  // 5. Re-time kept words onto the compacted timeline and rebuild cues.
  const retimedWords: TranscriptWord[] = keptWords.map((w) => ({
    ...w,
    start: mapTimeToCompactedTimeline(w.start, keepRanges),
    end: mapTimeToCompactedTimeline(w.end, keepRanges),
  }));

  const cues = groupWordsIntoCues(retimedWords);

  return {
    keepRanges,
    cues,
    stats: {
      fillersRemoved,
      pausesRemoved,
      phrasesRemoved,
      timeSavedSec,
    },
  };
}

/**
 * Returns the active CaptionCue at `timeSec` and the 0-based index of the
 * active word inside `cue.words` (or `-1` if `cue.words` is unavailable or
 * `timeSec` precedes the first word).
 */
export function getActiveCaptionAtTime(
  cues: readonly CaptionCue[],
  timeSec: number
): { cue: CaptionCue; activeWordIndex: number } | null {
  let matchedCue: CaptionCue | null = null;

  for (const cue of cues) {
    if (timeSec >= cue.start && timeSec < cue.end) {
      matchedCue = cue;
      break;
    }
  }
  if (!matchedCue) {
    for (const cue of cues) {
      if (timeSec >= cue.start && timeSec <= cue.end) {
        matchedCue = cue;
        break;
      }
    }
  }

  if (!matchedCue) return null;

  const words = matchedCue.words;
  if (!words || words.length === 0) {
    return { cue: matchedCue, activeWordIndex: -1 };
  }

  for (let i = 0; i < words.length; i++) {
    if (timeSec >= words[i].start && timeSec <= words[i].end) {
      return { cue: matchedCue, activeWordIndex: i };
    }
  }

  // In an inter-word gap inside the cue, keep the most recently started word active.
  let lastStarted = -1;
  for (let i = 0; i < words.length; i++) {
    if (timeSec >= words[i].start) {
      lastStarted = i;
    } else {
      break;
    }
  }

  return { cue: matchedCue, activeWordIndex: lastStarted };
}

function formatSrtTimestamp(sec: number): string {
  const totalMs = Math.max(0, Math.round(sec * 1000));
  const hours = Math.floor(totalMs / 3_600_000);
  const minutes = Math.floor((totalMs % 3_600_000) / 60_000);
  const seconds = Math.floor((totalMs % 60_000) / 1000);
  const ms = totalMs % 1000;

  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(
    2,
    "0"
  )}:${String(seconds).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
}

/**
 * Exports CaptionCues to SubRip (.srt) subtitle format.
 */
export function exportCuesToSrt(cues: readonly CaptionCue[]): string {
  if (cues.length === 0) return "";
  return cues
    .map((cue, idx) => {
      const start = formatSrtTimestamp(cue.start);
      const end = formatSrtTimestamp(cue.end);
      return `${idx + 1}\n${start} --> ${end}\n${cue.text}`;
    })
    .join("\n\n");
}

function formatAssTimestamp(sec: number): string {
  const totalCs = Math.max(0, Math.round(sec * 100));
  const hours = Math.floor(totalCs / 360_000);
  const minutes = Math.floor((totalCs % 360_000) / 6000);
  const seconds = Math.floor((totalCs % 6000) / 100);
  const cs = totalCs % 100;

  return `${hours}:${String(minutes).padStart(2, "0")}:${String(
    seconds
  ).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
}

function cssColorToAss(color: string): string {
  const trimmed = color.trim();
  if (trimmed.startsWith("#")) {
    const hex = trimmed.slice(1);
    if (hex.length === 6) {
      const r = hex.slice(0, 2);
      const g = hex.slice(2, 4);
      const b = hex.slice(4, 6);
      return `&H00${b}${g}${r}`.toUpperCase();
    }
    if (hex.length === 8) {
      const r = hex.slice(0, 2);
      const g = hex.slice(2, 4);
      const b = hex.slice(4, 6);
      const a = 255 - parseInt(hex.slice(6, 8), 16);
      return `&H${a.toString(16).padStart(2, "0")}${b}${g}${r}`.toUpperCase();
    }
  }

  const rgbaMatch = trimmed.match(
    /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)$/i
  );
  if (rgbaMatch) {
    const r = Math.min(255, Number(rgbaMatch[1])).toString(16).padStart(2, "0");
    const g = Math.min(255, Number(rgbaMatch[2])).toString(16).padStart(2, "0");
    const b = Math.min(255, Number(rgbaMatch[3])).toString(16).padStart(2, "0");
    const alphaFloat =
      rgbaMatch[4] !== undefined ? Number(rgbaMatch[4]) : 1;
    const assAlpha = Math.round((1 - Math.max(0, Math.min(1, alphaFloat))) * 255)
      .toString(16)
      .padStart(2, "0");
    return `&H${assAlpha}${b}${g}${r}`.toUpperCase();
  }

  return "&H00FFFFFF";
}

function positionToAssAlignment(position: CaptionStylePreset["position"]): number {
  switch (position) {
    case "top":
      return 8;
    case "center":
      return 5;
    case "bottom":
    default:
      return 2;
  }
}

/**
 * Exports CaptionCues to SubStation Alpha (.ass) format using the specified
 * CaptionStylePreset, emitting `\k` word timing tags when `styleId === "karaoke"`.
 */
export function exportCuesToAss(
  cues: readonly CaptionCue[],
  styleId: CaptionStyleId,
  width = 1920,
  height = 1080
): string {
  const preset =
    CAPTION_STYLE_PRESETS.find((p) => p.id === styleId) ??
    CAPTION_STYLE_PRESETS[0];

  const primaryFont =
    preset.fontFamily.split(",")[0]?.trim().replace(/^['"]+|['"]+$/g, "") || "Inter";
  const primaryColor = cssColorToAss(preset.color);
  const secondaryColor = cssColorToAss(preset.highlightColor);
  const outlineColor = cssColorToAss(preset.outlineColor);
  const backColor = cssColorToAss(preset.backgroundColor);
  const boldFlag = preset.fontWeight >= 700 ? -1 : 0;
  const borderStyle = preset.id === "boxed" || preset.id === "lower-third" ? 3 : 1;
  const alignment = positionToAssAlignment(preset.position);
  const marginV = preset.position === "center" ? 0 : Math.round(height * 0.06);

  const header = [
    "[Script Info]",
    "ScriptType: v4.00+",
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    "WrapStyle: 0",
    "ScaledBorderAndShadow: yes",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    `Style: Default,${primaryFont},${preset.fontSize},${primaryColor},${secondaryColor},${outlineColor},${backColor},${boldFlag},0,0,0,100,100,0,0,${borderStyle},2,1,${alignment},40,40,${marginV},1`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ];

  const events = cues.map((cue) => {
    const start = formatAssTimestamp(cue.start);
    const end = formatAssTimestamp(cue.end);
    let body: string;

    if (styleId === "karaoke") {
      if (cue.words && cue.words.length > 0) {
        body = cue.words
          .map((w) => {
            const cs = Math.max(1, Math.round((w.end - w.start) * 100));
            const wordText = preset.uppercase
              ? w.text.trim().toUpperCase()
              : w.text.trim();
            return `{\\k${cs}}${wordText}`;
          })
          .join(" ");
      } else {
        const cs = Math.max(1, Math.round((cue.end - cue.start) * 100));
        const cueText = preset.uppercase ? cue.text.toUpperCase() : cue.text;
        body = `{\\k${cs}}${cueText}`;
      }
    } else {
      body = preset.uppercase ? cue.text.toUpperCase() : cue.text;
    }

    return `Dialogue: 0,${start},${end},Default,,0,0,0,,${body}`;
  });

  return [...header, ...events].join("\n");
}

export interface CustomCaptionStyle {
  id: string;
  name: string;
  code: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  color: string;
  highlightColor: string;
  backgroundColor: string;
  outlineColor: string;
  position: "bottom" | "center" | "top";
  uppercase?: boolean;
}

export const DEFAULT_CUSTOM_CAPTION_STYLE_CODE = `{
  "fontFamily": "Inter, system-ui, sans-serif",
  "fontSize": 52,
  "fontWeight": 800,
  "color": "#FFFFFF",
  "highlightColor": "#F97316",
  "backgroundColor": "rgba(18, 20, 28, 0.78)",
  "outlineColor": "#000000",
  "position": "bottom",
  "uppercase": false
}`;

function parseTimestampSec(ts: string): number {
  const clean = ts.trim().replace(",", ".");
  const parts = clean.split(":");
  if (parts.length === 3) {
    return Number(parts[0]) * 3600 + Number(parts[1]) * 60 + Number(parts[2]);
  }
  if (parts.length === 2) {
    return Number(parts[0]) * 60 + Number(parts[1]);
  }
  return Number(clean) || 0;
}

/**
 * Parses `.srt` or `.vtt` subtitle text into timed `CaptionCue[]`.
 */
export function parseSrtToCues(raw: string): CaptionCue[] {
  const blocks = raw
    .replace(/\r\n/g, "\n")
    .replace(/^WEBVTT[^\n]*\n+/, "")
    .trim()
    .split(/\n{2,}/);

  const cues: CaptionCue[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const lines = blocks[i].split("\n").map((l) => l.trim()).filter(Boolean);
    if (lines.length === 0) continue;
    const tsIdx = lines.findIndex((l) => l.includes("-->"));
    if (tsIdx === -1) continue;
    const [startRaw, endRaw] = lines[tsIdx].split("-->");
    const start = parseTimestampSec(startRaw);
    const end = Math.max(start + 0.2, parseTimestampSec(endRaw.split(/\s+/)[0]));
    const text = lines.slice(tsIdx + 1).join(" ").trim();
    if (!text) continue;
    cues.push({
      id: `cue_imp_${i + 1}`,
      start: Number(start.toFixed(3)),
      end: Number(end.toFixed(3)),
      text,
    });
  }
  return cues;
}

/**
 * Exports `CaptionCue[]` to WebVTT (`.vtt`) format.
 */
export function exportCuesToVtt(cues: CaptionCue[]): string {
  const fmt = (sec: number) => {
    const ms = Math.max(0, Math.round(sec * 1000));
    const h = Math.floor(ms / 3600000);
    const m = Math.floor((ms % 3600000) / 60000);
    const s = Math.floor((ms % 60000) / 1000);
    const rem = ms % 1000;
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(rem).padStart(3, "0")}`;
  };
  const body = cues
    .map((c) => `${fmt(c.start)} --> ${fmt(c.end)}\n${c.text.trim()}`)
    .join("\n\n");
  return `WEBVTT\n\n${body}\n`;
}

/**
 * Translates caption cues into `targetLanguage` using the configured LLM
 * (JSON-keyed by cue index, preserving exact cue timestamps).
 */
export async function translateCaptionCues(
  cues: CaptionCue[],
  targetLanguage: string,
  settings: {
    aiProvider?: string;
    modelProvider?: string;
    apiKey?: string;
    modelName?: string;
    customEndpoint?: string;
    ollamaEndpoint?: string;
  }
): Promise<CaptionCue[]> {
  if (cues.length === 0) return cues;
  const apiKey = settings.apiKey?.trim();
  const provider = settings.aiProvider || settings.modelProvider || "openai";
  if (!apiKey && provider !== "ollama") {
    throw new Error("Add an AI API key in Settings to translate captions.");
  }

  const payload = cues.map((c, idx) => ({ id: idx, text: c.text }));
  const systemPrompt = `Translate each caption into ${targetLanguage}. Return ONLY valid JSON mapping string/number id to translated string: {"0": "...", "1": "..."}. Keep every id, no empty strings.`;

  let rawText = "";
  if (provider === "anthropic") {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey || "",
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true",
      },
      body: JSON.stringify({
        model: settings.modelName || "claude-3-5-sonnet-latest",
        max_tokens: 1500,
        system: systemPrompt,
        messages: [{ role: "user", content: JSON.stringify(payload) }],
      }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    rawText = data?.content?.[0]?.text || "";
  } else if (provider === "gemini") {
    const model = settings.modelName || "gemini-2.0-flash";
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: `${systemPrompt}\n\n${JSON.stringify(payload)}` }] }],
        }),
      }
    );
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
  } else {
    const base =
      provider === "ollama"
        ? `${(settings.ollamaEndpoint || "http://localhost:11434").replace(/\/$/, "")}/v1`
        : (settings.customEndpoint || "https://api.openai.com/v1").replace(/\/$/, "");
    const res = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      },
      body: JSON.stringify({
        model: settings.modelName || "gpt-4o-mini",
        temperature: 0.2,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: JSON.stringify(payload) },
        ],
      }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    rawText = data?.choices?.[0]?.message?.content || "";
  }

  const cleaned = rawText.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  const first = cleaned.indexOf("{");
  const last = cleaned.lastIndexOf("}");
  const parsed = JSON.parse(first !== -1 && last > first ? cleaned.slice(first, last + 1) : cleaned);

  return cues.map((c, idx) => {
    const translated = parsed?.[String(idx)] ?? parsed?.[idx];
    return typeof translated === "string" && translated.trim()
      ? { ...c, text: translated.trim(), words: undefined }
      : c;
  });
}
