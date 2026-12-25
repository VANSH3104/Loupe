import { getGlTransition } from "@/lib/gl-transitions";
import { resolveClipSourceTime, resolveMediaIdentity } from "@/lib/matting";
import {
  getClipMatteBuffers,
  getEffectAlphaMaskCanvas,
  getRefinedMatteFrame,
  getSubjectAlphaMaskCanvas,
  getTextAlphaMaskCanvas,
  renderForegroundPersonMask,
  type SegmentableSource,
} from "@/lib/subject-segmentation";
import type { CompositorMaskResolvers, UnifiedFramePlan } from "@/lib/unified-webgl-compositor";
import type { TimelineClip } from "@/types/editor";

export interface ExportFrameMasks {
  /** Clip matte alpha, with the output mode's inversion already applied. */
  resolveMask: (clipId: string) => HTMLCanvasElement | null;
  masks: CompositorMaskResolvers;
  /** Clips that needed a mask on this frame and did not get one. */
  failedClips: string[];
}

interface MaskNeed {
  clip: TimelineClip;
  source: SegmentableSource;
  matte: boolean;
  effect: boolean;
  text: boolean;
  transition: boolean;
}

/**
 * Segments every clip that needs a mask on this frame, each into its own buffers:
 * matted clips, clips under a subject/background-scoped effect, and the topmost
 * media layer when some text sits behind the subject.
 */
export async function renderExportMasks(options: {
  plan: UnifiedFramePlan;
  timeSec: number;
  fps: number;
  quality: "preview" | "export";
  isPlaying?: boolean;
  resolveMedia: (clipId: string) => unknown;
}): Promise<ExportFrameMasks> {
  const { plan, timeSec, fps, quality, isPlaying = false, resolveMedia } = options;
  const needs = new Map<string, MaskNeed>();

  const need = (clip: TimelineClip): MaskNeed | null => {
    const source = resolveMedia(clip.id);
    const isSegmentable =
      source instanceof HTMLVideoElement ||
      source instanceof HTMLImageElement ||
      (typeof HTMLCanvasElement !== "undefined" && source instanceof HTMLCanvasElement) ||
      (typeof VideoFrame !== "undefined" && source instanceof VideoFrame);
    if (!isSegmentable) return null;
    let entry = needs.get(clip.id);
    if (!entry) {
      entry = { clip, source, matte: false, effect: false, text: false, transition: false };
      needs.set(clip.id, entry);
    }
    return entry;
  };

  for (const { clip } of plan.visualLayers) {
    if (!clip.matte?.enabled) continue;
    const entry = need(clip);
    if (entry) entry.matte = true;
  }
  for (const item of plan.renderList) {
    if (item.kind === "transition") {
      const glBody = getGlTransition(item.glsl)?.body ?? "";
      const needsTransitionMask =
        item.glsl === "person-focus" ||
        item.glsl === "silhouette-flash" ||
        glBody.includes("u_fromMask") ||
        glBody.includes("u_toMask");
      if (needsTransitionMask) {
        const fromEntry = need(item.from.clip);
        if (fromEntry) {
          fromEntry.effect = true;
          fromEntry.transition = true;
        }
        const toEntry = need(item.to.clip);
        if (toEntry) {
          toEntry.effect = true;
          toEntry.transition = true;
        }
      }
      continue;
    }
    if (item.kind !== "effect") continue;
    const scope = item.fx.clip.effectConfig?.applyTo;
    if (scope !== "subject" && scope !== "background") continue;
    for (const target of item.targets) {
      const entry = need(target.clip);
      if (entry) entry.effect = true;
    }
  }
  if (
    plan.textLayers.some((t) => t.textOverlay?.behindSubject) ||
    plan.visualLayers.some((l) => l.clip.sceneConfig?.behindSubject)
  ) {
    for (let i = plan.visualLayers.length - 1; i >= 0; i--) {
      const entry = need(plan.visualLayers[i].clip);
      if (entry) {
        entry.text = true;
        break;
      }
    }
  }

  const byMedia = new Map<string, MaskNeed[]>();
  for (const entry of needs.values()) {
    const mediaKey = resolveMediaIdentity(entry.clip);
    const group = byMedia.get(mediaKey);
    if (group) group.push(entry);
    else byMedia.set(mediaKey, [entry]);
  }

  const ready = new Map<string, MaskNeed>();
  // Entries sharing a mediaKey run sequentially because segmentation providers hold per-stream recurrent state.
  await Promise.all(
    Array.from(byMedia, async ([mediaKey, entries]) => {
      for (const entry of entries) {
        const { clip } = entry;
        const strokes = clip.matte?.strokes ?? [];
        const ok = await renderForegroundPersonMask(entry.source, getClipMatteBuffers(clip.id).cutout, mediaKey, {
          filePath: clip.filePath || "",
          timeSec: resolveClipSourceTime(clip, timeSec),
          fps,
          mediaKey,
          clipId: clip.id,
          clipName: clip.name,
          isPlaying: entry.transition ? false : isPlaying,
          previewMode: entry.transition || !isPlaying ? "scrub" : "playback",
          quality,
          matteState: clip.matte
            ? { ...clip.matte, strokes: strokes.filter((s) => (s.scope ?? "matte") === "matte") }
            : undefined,
          effectStrokes: strokes.filter((s) => s.scope === "effect"),
          textStrokes: strokes.filter((s) => s.scope === "text"),
          computeEffectMask: entry.effect,
          computeTextMask: entry.text,
        });
        if (ok) ready.set(clip.id, entry);
      }
    }),
  );

  const failedClips: string[] = [];
  for (const entry of needs.values()) {
    if (!ready.has(entry.clip.id)) failedClips.push(entry.clip.name);
  }

  return {
    resolveMask: (clipId) => {
      if (!ready.get(clipId)?.matte) return null;
      return getRefinedMatteFrame(clipId)?.canvas ?? getSubjectAlphaMaskCanvas(clipId);
    },
    masks: {
      effectMask: (clipId) => (ready.get(clipId)?.effect ? getEffectAlphaMaskCanvas(clipId) : null),
      textInvertedMask: (clipId) => (ready.get(clipId)?.text ? getTextAlphaMaskCanvas(clipId) : null),
    },
    failedClips,
  };
}
