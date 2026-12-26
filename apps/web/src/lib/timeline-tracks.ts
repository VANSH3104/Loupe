export interface NumberableTrack {
  id: string;
  name: string;
  type: "video" | "audio" | "text" | "caption" | "effect";
}

const SPECIAL_TRACK_IDS = new Set(["grid", "layout", "stage", "scene"]);

function isDefaultTrackName(
  type: NumberableTrack["type"],
  name: string
): boolean {
  const trimmed = name.trim();
  switch (type) {
    case "audio":
      return /^Audio(?: \d+)?$/i.test(trimmed);
    case "video":
      return /^Track(?: \d+)?$/i.test(trimmed);
    case "text":
      return /^Text(?: \d+)?$/i.test(trimmed);
    case "caption":
      return /^Captions?(?: \d+)?$/i.test(trimmed);
    case "effect":
      return /^Effects?(?: \d+)?$/i.test(trimmed);
  }
}

/**
 * Re-numbers auto-named timeline tracks consecutively (1..N) after track
 * deletion or insertion while preserving track IDs and custom user names.
 *
 * Audio tracks are numbered ascending top-to-bottom (`Audio 1`, `Audio 2`, ...).
 * Video, text, caption, and effect tracks stack upward, so their lowest lane
 * is `1` (`Track 2`, `Track 1`).
 */
export function renumberTrackNames<T extends NumberableTrack>(tracks: readonly T[]): T[] {
  const audioTracks = tracks.filter((t) => t.type === "audio");
  const videoTracks = tracks.filter(
    (t) => t.type === "video" && !SPECIAL_TRACK_IDS.has(t.id)
  );
  const textTracks = tracks.filter((t) => t.type === "text");
  const captionTracks = tracks.filter((t) => t.type === "caption");
  const effectTracks = tracks.filter((t) => t.type === "effect");

  const nextNames = new Map<string, string>();

  audioTracks.forEach((t, idx) => {
    if (isDefaultTrackName("audio", t.name)) {
      nextNames.set(t.id, `Audio ${idx + 1}`);
    }
  });

  videoTracks.forEach((t, idx) => {
    if (isDefaultTrackName("video", t.name)) {
      const num = videoTracks.length - idx;
      nextNames.set(t.id, `Track ${num}`);
    }
  });

  textTracks.forEach((t, idx) => {
    if (isDefaultTrackName("text", t.name)) {
      const num = textTracks.length - idx;
      nextNames.set(
        t.id,
        textTracks.length === 1 && t.name.trim() === "Text" ? "Text" : `Text ${num}`
      );
    }
  });

  captionTracks.forEach((t, idx) => {
    if (isDefaultTrackName("caption", t.name)) {
      const num = captionTracks.length - idx;
      nextNames.set(t.id, num === 1 ? "Captions" : `Captions ${num}`);
    }
  });

  effectTracks.forEach((t, idx) => {
    if (isDefaultTrackName("effect", t.name)) {
      const num = effectTracks.length - idx;
      nextNames.set(t.id, num === 1 ? "Effects" : `Effects ${num}`);
    }
  });

  let changed = false;
  const updated = tracks.map((t) => {
    const nextName = nextNames.get(t.id);
    if (nextName && nextName !== t.name) {
      changed = true;
      return { ...t, name: nextName };
    }
    return t;
  });

  return changed ? updated : (tracks as T[]);
}
