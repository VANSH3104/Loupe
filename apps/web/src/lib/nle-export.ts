import type { TimelineClip } from "@/types/editor";

function sanitizeFps(fps?: number): number {
  if (typeof fps !== "number" || !Number.isFinite(fps) || fps <= 0) {
    return 30;
  }
  return fps;
}

function sanitizeSeconds(seconds: number): number {
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds < 0) {
    return 0;
  }
  return seconds;
}

function pad2(value: number): string {
  return String(Math.floor(value)).padStart(2, "0");
}

function pad3(value: number): string {
  return String(Math.floor(value)).padStart(3, "0");
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function sanitizeReelName(clip: TimelineClip, index: number): string {
  const raw = (clip.name || clip.id || `AX${index + 1}`)
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  const trimmed = raw.slice(0, 8);
  return (trimmed || `AX${pad3(index + 1)}`).padEnd(8, " ");
}

function getClipTiming(clip: TimelineClip): {
  recordIn: number;
  recordOut: number;
  sourceIn: number;
  sourceOut: number;
  duration: number;
  speed: number;
} {
  const recordIn = sanitizeSeconds(clip.timelineIn ?? clip.start);
  const duration = sanitizeSeconds(clip.duration);
  const recordOut = sanitizeSeconds(clip.timelineOut ?? recordIn + duration);
  const speed =
    typeof clip.speed === "number" && Number.isFinite(clip.speed) && clip.speed > 0
      ? clip.speed
      : 1;
  const sourceIn = sanitizeSeconds(clip.sourceIn ?? clip.offset ?? 0);
  const sourceOut = sanitizeSeconds(clip.sourceOut ?? sourceIn + duration * speed);
  return { recordIn, recordOut, sourceIn, sourceOut, duration, speed };
}

function sortClipsForTimeline(clips: TimelineClip[]): TimelineClip[] {
  return [...clips]
    .filter((clip) => !clip.disabled && sanitizeSeconds(clip.duration) > 0)
    .sort((a, b) => {
      const startDiff = sanitizeSeconds(a.timelineIn ?? a.start) - sanitizeSeconds(b.timelineIn ?? b.start);
      if (Math.abs(startDiff) > 0.0001) return startDiff;
      return a.trackId.localeCompare(b.trackId);
    });
}

/**
 * Formats a time in seconds as SMPTE non-drop-frame timecode (`HH:MM:SS:FF`).
 */
export function formatSmpteTimecode(seconds: number, fps = 30): string {
  const safeFps = sanitizeFps(fps);
  const roundedFps = Math.max(1, Math.round(safeFps));
  const safeSeconds = sanitizeSeconds(seconds);
  const totalFrames = Math.round(safeSeconds * safeFps);

  const frames = totalFrames % roundedFps;
  const totalWholeSeconds = Math.floor(totalFrames / roundedFps);
  const secs = totalWholeSeconds % 60;
  const mins = Math.floor(totalWholeSeconds / 60) % 60;
  const hrs = Math.floor(totalWholeSeconds / 3600);

  return `${pad2(hrs)}:${pad2(mins)}:${pad2(secs)}:${pad2(frames)}`;
}

/**
 * Exports timeline clips to a CMX3600 EDL string with source/record timecodes
 * and motion transition comments.
 */
export function exportTimelineToEdl(
  clips: TimelineClip[],
  title = "Loupe Timeline",
  fps = 30
): string {
  const safeFps = sanitizeFps(fps);
  const safeTitle = (title || "Loupe Timeline").replace(/[\r\n]+/g, " ").trim();
  const ordered = sortClipsForTimeline(clips);

  const lines: string[] = [
    `TITLE: ${safeTitle}`,
    "FCM: NON-DROP FRAME",
    "",
  ];

  ordered.forEach((clip, idx) => {
    const editNumber = pad3(idx + 1);
    const reel = sanitizeReelName(clip, idx);
    const trackCode = clip.type === "audio" ? "A    " : "V    ";
    const { recordIn, recordOut, sourceIn, sourceOut, speed } = getClipTiming(clip);

    const srcInTc = formatSmpteTimecode(sourceIn, safeFps);
    const srcOutTc = formatSmpteTimecode(sourceOut, safeFps);
    const recInTc = formatSmpteTimecode(recordIn, safeFps);
    const recOutTc = formatSmpteTimecode(recordOut, safeFps);

    lines.push(
      `${editNumber}  ${reel} ${trackCode} C        ${srcInTc} ${srcOutTc} ${recInTc} ${recOutTc}`
    );
    lines.push(`* FROM CLIP NAME: ${(clip.name || clip.id).replace(/[\r\n]+/g, " ")}`);

    if (speed !== 1) {
      lines.push(`* SPEED: ${(speed * 100).toFixed(0)}%`);
    }

    if (clip.motionTransition) {
      const mt = clip.motionTransition;
      lines.push(
        `* MOTION TRANSITION: ${mt.name} (${mt.presetId}, ${mt.position}, ${sanitizeSeconds(mt.duration).toFixed(2)}s)`
      );
    }

    lines.push("");
  });

  return lines.join("\n").trimEnd() + "\n";
}

function formatFcpxmlTime(seconds: number, fps: number): string {
  const safeSeconds = sanitizeSeconds(seconds);
  if (safeSeconds === 0) return "0s";
  const timebase = Math.max(1, Math.round(fps * 100));
  const units = Math.round(safeSeconds * timebase);
  if (units === 0) return "0s";
  return `${units}/${timebase}s`;
}

/**
 * Exports timeline clips to an FCPXML 1.9 document with asset resources,
 * spine clips, speed/rate conform metadata, and transition markers.
 */
export function exportTimelineToFcpxml(
  clips: TimelineClip[],
  options?: { projectName?: string; width?: number; height?: number; fps?: number }
): string {
  const fps = sanitizeFps(options?.fps ?? 30);
  const width =
    typeof options?.width === "number" && options.width > 0 ? Math.round(options.width) : 1920;
  const height =
    typeof options?.height === "number" && options.height > 0 ? Math.round(options.height) : 1080;
  const projectName = options?.projectName?.trim() || "Loupe Project";
  const timebase = Math.max(1, Math.round(fps * 100));
  const frameDuration = `100/${timebase}s`;

  const ordered = sortClipsForTimeline(clips);

  // Build unique media asset resources
  const assetIdByKey = new Map<string, string>();
  const assetElements: string[] = [];
  let resourceCounter = 2;

  for (const clip of ordered) {
    if (clip.type === "text" || clip.type === "adjustment") continue;
    const key = clip.filePath || clip.url || clip.id;
    if (assetIdByKey.has(key)) continue;

    const assetId = `r${resourceCounter++}`;
    assetIdByKey.set(key, assetId);

    const { sourceOut } = getClipTiming(clip);
    const assetDur = Math.max(sourceOut, sanitizeSeconds(clip.duration));
    const srcAttr = clip.filePath || clip.url || `file:///${encodeURIComponent(clip.name || clip.id)}`;
    const hasVideo = clip.type === "audio" ? "0" : "1";
    const hasAudio = clip.type === "image" ? "0" : "1";

    assetElements.push(
      `    <asset id="${assetId}" name="${escapeXml(clip.name || clip.id)}" src="${escapeXml(srcAttr)}" start="0s" duration="${formatFcpxmlTime(assetDur, fps)}" hasVideo="${hasVideo}" hasAudio="${hasAudio}" format="r1"/>`
    );
  }

  const spineItems: string[] = [];
  let cursor = 0;

  for (const clip of ordered) {
    const { recordIn, recordOut, sourceIn, duration, speed } = getClipTiming(clip);

    if (recordIn - cursor > 0.001) {
      const gapDuration = recordIn - cursor;
      spineItems.push(
        `            <gap name="Gap" offset="${formatFcpxmlTime(cursor, fps)}" duration="${formatFcpxmlTime(gapDuration, fps)}"/>`
      );
    }

    const offsetAttr = formatFcpxmlTime(recordIn, fps);
    const durAttr = formatFcpxmlTime(duration, fps);
    const startAttr = formatFcpxmlTime(sourceIn, fps);
    const clipName = escapeXml(clip.name || clip.id);

    const innerNodes: string[] = [];

    if (speed !== 1) {
      const sourceSpan = duration * speed;
      innerNodes.push(
        `              <timeMap>`,
        `                <timept time="0s" value="${formatFcpxmlTime(sourceIn, fps)}" interp="linear"/>`,
        `                <timept time="${durAttr}" value="${formatFcpxmlTime(sourceIn + sourceSpan, fps)}" interp="linear"/>`,
        `              </timeMap>`
      );
    }

    if (clip.motionTransition) {
      const mt = clip.motionTransition;
      const markerDur = formatFcpxmlTime(Math.min(duration, sanitizeSeconds(mt.duration)), fps);
      const markerLabel = escapeXml(
        `Transition: ${mt.name} (${mt.presetId}, ${mt.position})`
      );
      innerNodes.push(
        `              <marker start="${startAttr}" duration="${markerDur}" value="${markerLabel}"/>`
      );
    }

    if (clip.type === "text" || clip.textOverlay?.text) {
      const textContent = escapeXml(clip.textOverlay?.text || clip.name || "Title");
      if (innerNodes.length > 0) {
        spineItems.push(
          `            <title name="${clipName}" offset="${offsetAttr}" duration="${durAttr}" start="${startAttr}">`,
          `              <text><text-style ref="ts1">${textContent}</text-style></text>`,
          ...innerNodes,
          `            </title>`
        );
      } else {
        spineItems.push(
          `            <title name="${clipName}" offset="${offsetAttr}" duration="${durAttr}" start="${startAttr}">`,
          `              <text><text-style ref="ts1">${textContent}</text-style></text>`,
          `            </title>`
        );
      }
    } else {
      const key = clip.filePath || clip.url || clip.id;
      const refId = assetIdByKey.get(key) ?? "r1";
      const tag = assetIdByKey.has(key) ? "asset-clip" : "clip";
      if (innerNodes.length > 0) {
        spineItems.push(
          `            <${tag} name="${clipName}" ref="${refId}" offset="${offsetAttr}" duration="${durAttr}" start="${startAttr}">`,
          ...innerNodes,
          `            </${tag}>`
        );
      } else {
        spineItems.push(
          `            <${tag} name="${clipName}" ref="${refId}" offset="${offsetAttr}" duration="${durAttr}" start="${startAttr}"/>`
        );
      }
    }

    if (recordOut > cursor) {
      cursor = recordOut;
    }
  }

  const totalDuration = formatFcpxmlTime(cursor, fps);

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<!DOCTYPE fcpxml>`,
    `<fcpxml version="1.9">`,
    `  <resources>`,
    `    <format id="r1" name="FFVideoFormat${height}p${Math.round(fps)}" frameDuration="${frameDuration}" width="${width}" height="${height}" colorSpace="1-1-1 (Rec. 709)"/>`,
    ...assetElements,
    `  </resources>`,
    `  <library>`,
    `    <event name="Loupe Export">`,
    `      <project name="${escapeXml(projectName)}">`,
    `        <sequence format="r1" duration="${totalDuration}" tcStart="0s" tcFormat="NDF">`,
    `          <spine>`,
    ...spineItems,
    `          </spine>`,
    `        </sequence>`,
    `      </project>`,
    `    </event>`,
    `  </library>`,
    `</fcpxml>`,
    "",
  ].join("\n");
}

function formatChapterTimestamp(seconds: number): string {
  const whole = Math.max(0, Math.floor(sanitizeSeconds(seconds)));
  const secs = whole % 60;
  const mins = Math.floor(whole / 60) % 60;
  const hrs = Math.floor(whole / 3600);
  if (hrs > 0) {
    return `${hrs}:${pad2(mins)}:${pad2(secs)}`;
  }
  return `${mins}:${pad2(secs)}`;
}

/**
 * Exports timeline clips into a YouTube chapter timestamp list (`0:00 Intro\n...`).
 */
export function exportTimelineToChapters(clips: TimelineClip[]): string {
  const ordered = sortClipsForTimeline(clips).filter((c) => c.type !== "audio");
  if (ordered.length === 0) return "";

  const chapters: Array<{ second: number; label: string }> = [];
  const seenSeconds = new Set<number>();

  for (const clip of ordered) {
    const second = Math.max(0, Math.floor(sanitizeSeconds(clip.timelineIn ?? clip.start)));
    if (seenSeconds.has(second)) continue;
    seenSeconds.add(second);

    const rawLabel = clip.textOverlay?.text || clip.name || `Chapter ${chapters.length + 1}`;
    const label = rawLabel.replace(/[\r\n]+/g, " ").trim() || `Chapter ${chapters.length + 1}`;
    chapters.push({ second, label });
  }

  if (chapters.length > 0 && chapters[0].second > 0) {
    chapters.unshift({ second: 0, label: "Intro" });
  }

  return chapters
    .map((ch) => `${formatChapterTimestamp(ch.second)} ${ch.label}`)
    .join("\n");
}

function formatSrtTimestamp(seconds: number): string {
  const safeSeconds = sanitizeSeconds(seconds);
  const totalMs = Math.round(safeSeconds * 1000);
  const ms = totalMs % 1000;
  const totalWholeSeconds = Math.floor(totalMs / 1000);
  const secs = totalWholeSeconds % 60;
  const mins = Math.floor(totalWholeSeconds / 60) % 60;
  const hrs = Math.floor(totalWholeSeconds / 3600);

  return `${pad2(hrs)}:${pad2(mins)}:${pad2(secs)},${pad3(ms)}`;
}

/**
 * Exports text/caption clips on the timeline to SubRip (`.srt`) subtitle format.
 */
export function exportTimelineToSrt(clips: TimelineClip[]): string {
  const textClips = sortClipsForTimeline(clips).filter((clip) => {
    const text = clip.textOverlay?.text;
    return (clip.type === "text" || Boolean(text)) && typeof text === "string" && text.trim().length > 0;
  });

  if (textClips.length === 0) return "";

  return textClips
    .map((clip, index) => {
      const { recordIn, recordOut } = getClipTiming(clip);
      const text = (clip.textOverlay?.text || clip.name).trim();
      return `${index + 1}\n${formatSrtTimestamp(recordIn)} --> ${formatSrtTimestamp(recordOut)}\n${text}`;
    })
    .join("\n\n")
    .concat("\n");
}
