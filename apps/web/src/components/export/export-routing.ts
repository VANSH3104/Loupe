import type { TimelineClip, TimelineTrack } from "@/types/editor";

/** The clips the preview shows: hidden tracks drop their visuals (audio is mixed separately). */
export function selectVisibleClips(
  clips: readonly TimelineClip[],
  tracks: readonly Pick<TimelineTrack, "id" | "hidden">[]
): TimelineClip[] {
  const hidden = new Set(tracks.filter((t) => t.hidden).map((t) => t.id));
  return clips.filter((c) => !hidden.has(c.trackId) || c.type === "audio" || c.trackId.startsWith("a"));
}

function hasTransform(clip: TimelineClip): boolean {
  const t = clip.transform;
  if (!t) return false;
  const off = (value: number | undefined, neutral: number) =>
    typeof value === "number" && Math.abs(value - neutral) > 0.001;
  return (
    off(t.position?.x, 0) ||
    off(t.position?.y, 0) ||
    off(t.scale?.x, 1) ||
    off(t.scale?.y, 1) ||
    off(t.rotation, 0) ||
    off(t.opacity, 1) ||
    Boolean(t.mirror?.horizontal || t.mirror?.vertical) ||
    Boolean(t.crop && (t.crop.top || t.crop.bottom || t.crop.left || t.crop.right)) ||
    Boolean(t.blendMode && t.blendMode !== "normal") ||
    Boolean(t.keyframes && Object.values(t.keyframes).some((k) => Array.isArray(k) && k.length > 0))
  );
}

/**
 * The native FFmpeg filtergraph only reproduces the preview for plain cuts, trims and audio.
 * Anything it would approximate or drop goes to the canvas compositor.
 */
export function requiresCanvasCompositorExport(
  clips: readonly TimelineClip[],
  resolveFilePath: (filePath?: string | null) => string | null
): { needed: boolean; reason: string | null } {
  const yes = (reason: string) => ({ needed: true, reason });
  const media: TimelineClip[] = [];
  for (const c of clips) {
    if (c.disabled) continue;
    if (c.type === "scene" || c.type === "code" || c.type === "shader" || c.type === "stage") {
      return yes(`Uses ${c.type} layers rendered by the canvas compositor`);
    }
    if (c.matte?.enabled) return yes(`Uses subject matte on "${c.name}"`);
    if (c.type === "effect" || c.type === "adjustment") {
      return yes(`Uses ${c.type} layer "${c.effectConfig?.name || c.name}"`);
    }
    if (c.type === "text" || c.type === "caption" || c.textOverlay?.text) {
      return yes("Text/caption requires the canvas compositor");
    }
    if (c.textOverlay?.behindSubject) return yes("Uses text-behind-subject occlusion");
    if (c.colorGrade && c.colorGrade.enabled !== false) return yes(`Uses a colour grade on "${c.name}"`);
    if (
      c.motionTransition ||
      hasTransform(c) ||
      (typeof c.cornerRadius === "number" && c.cornerRadius > 0) ||
      (typeof c.speed === "number" && Math.abs(c.speed - 1) > 0.001) ||
      c.reverse ||
      (c.speedRamps && c.speedRamps.length > 0)
    ) {
      return yes(`Uses motion, speed, or transform on "${c.name}"`);
    }
    if (c.type === "audio") continue;
    if ((c.type === "video" || c.type === "image") && c.url && !resolveFilePath(c.filePath)) {
      return yes(`Clip "${c.name}" is only in browser memory (no local file path)`);
    }
    media.push(c);
  }
  // Layer order across tracks is the compositor's job.
  media.sort((a, b) => a.start - b.start);
  let end = 0;
  for (const c of media) {
    if (c.start < end - 0.001) return yes(`"${c.name}" overlaps another layer`);
    end = Math.max(end, c.start + c.duration);
  }
  return { needed: false, reason: null };
}
