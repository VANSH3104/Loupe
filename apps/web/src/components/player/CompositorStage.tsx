import { useEffect, useRef } from "react";
import type { ClipColorGrade, TimelineClip } from "@/types/editor";
import {
  buildFramePlan,
  mergeColorGrades,
  UnifiedWebGLCompositor,
  type CurveTables,
  type UnifiedFramePlan,
} from "@/lib/unified-webgl-compositor";
import { renderExportMasks, type ExportFrameMasks } from "@/lib/export-masks";
import type { CaptionCue, CaptionStyleId } from "@/lib/captions-engine";

/** Longest edge of the preview render target; export renders at its own size. */
const MAX_PREVIEW_EDGE = 1920;

export type PreviewMedia = HTMLVideoElement | HTMLImageElement;

export interface ClipGradeResult {
  filterCss?: string;
  curveTables?: CurveTables | null;
}

export interface CompositorStageProps {
  clips: readonly TimelineClip[];
  timeSec: number;
  isPlaying: boolean;
  trackOrderIds?: string[];
  captionCues?: CaptionCue[];
  captionStyleId?: CaptionStyleId;
  fps?: number;
  zIndex: number;
  /** The live DOM element decoding `key` (clip id or stage slot id). */
  getMedia: (key: string) => PreviewMedia | null;
  computeGrade: (grade: ClipColorGrade | undefined, clipId: string) => ClipGradeResult;
  /** True once frames are drawn; false when the DOM preview must show instead. */
  onReady: (ready: boolean) => void;
}

/** Same grade selection as export: the clip's own grade plus every active adjustment layer. */
export function resolveClipGrades(
  clips: readonly TimelineClip[],
  plan: UnifiedFramePlan,
  computeGrade: CompositorStageProps["computeGrade"]
): (clipId: string) => ClipGradeResult {
  const t = plan.timeSec;
  const adjustment = clips
    .filter(
      (c) =>
        !c.disabled &&
        c.colorGrade &&
        (c.type === "adjustment" || c.name.toLowerCase().includes("color grade")) &&
        t >= c.start - 0.005 &&
        t < c.start + c.duration
    )
    .reduce<ClipColorGrade | undefined>(
      (acc, c) => (acc ? mergeColorGrades(acc, c.colorGrade) : c.colorGrade),
      undefined
    );
  return (clipId) => {
    const own = plan.visualLayers.find((l) => l.clip.id === clipId)?.clip.colorGrade;
    return computeGrade(adjustment ? mergeColorGrades(own, adjustment) : own, clipId);
  };
}

function planMediaKeys(plan: UnifiedFramePlan): string[] {
  return plan.visualLayers.flatMap((l) =>
    l.clip.type === "stage" && l.clip.stageSlots?.length
      ? l.clip.stageSlots.map((s) => s.slotId)
      : [l.clip.id]
  );
}

/**
 * The preview picture, drawn by the same compositor as export. It covers the
 * DOM media elements (which keep decoding and receiving pointer events);
 * editing handles sit above it.
 */
export function CompositorStage(props: CompositorStageProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const propsRef = useRef(props);
  const dirtyRef = useRef(true);
  propsRef.current = props;
  dirtyRef.current = true;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const compositor = new UnifiedWebGLCompositor(2, 2);
    if (!compositor.isWebGLReady()) {
      compositor.dispose();
      return;
    }

    let disposed = false;
    let ready = false;
    let raf = 0;
    let masks: ExportFrameMasks | null = null;
    let maskJobRunning = false;
    let maskSignature = "";
    let maskClips: readonly TimelineClip[] | null = null;
    let drawnSignature = "";

    const setReady = (next: boolean) => {
      if (next === ready) return;
      ready = next;
      propsRef.current.onReady(next);
    };

    const invalidateMasks = () => {
      maskSignature = "";
      dirtyRef.current = true;
    };

    const tick = () => {
      if (disposed) return;
      raf = requestAnimationFrame(tick);
      const p = propsRef.current;
      const cssW = canvas.clientWidth;
      const cssH = canvas.clientHeight;
      if (cssW <= 0 || cssH <= 0) return;

      const plan = buildFramePlan(p.clips, p.timeSec, p.trackOrderIds);
      let mediaSignature = "";
      let waiting = false;
      for (const key of planMediaKeys(plan)) {
        const el = p.getMedia(key);
        if (!el) continue;
        if (el instanceof HTMLVideoElement) {
          // A seeking video has no frame to upload; keep the last picture.
          if ((el.readyState < 2 || el.videoWidth <= 0) && !el.error) waiting = true;
          mediaSignature += `${key}:${el.currentTime.toFixed(3)}:${el.readyState};`;
        } else {
          mediaSignature += `${key}:${el.complete ? 1 : 0};`;
        }
      }
      if (waiting) return;

      const signature = `${p.timeSec.toFixed(3)}|${mediaSignature}${cssW}x${cssH}`;
      if (!dirtyRef.current && signature === drawnSignature) return;

      if (!maskJobRunning && (signature !== maskSignature || p.clips !== maskClips)) {
        maskJobRunning = true;
        maskSignature = signature;
        maskClips = p.clips;
        void renderExportMasks({
          plan,
          timeSec: p.timeSec,
          fps: p.fps ?? 30,
          quality: "preview",
          resolveMedia: p.getMedia,
        })
          .then((result) => {
            masks = result;
            drawnSignature = "";
            // The segmenter may still be loading: ask again.
            if (result.failedClips.length > 0) setTimeout(() => (maskSignature = ""), 250);
          })
          .catch((err) => console.warn("[preview] matte failed", err))
          .finally(() => (maskJobRunning = false));
      }

      const dpr = Math.min(window.devicePixelRatio || 1, MAX_PREVIEW_EDGE / Math.max(cssW, cssH));
      const w = Math.max(1, Math.round(cssW * dpr));
      const h = Math.max(1, Math.round(cssH * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      dirtyRef.current = false;
      drawnSignature = signature;

      const grade = resolveClipGrades(p.clips, plan, p.computeGrade);
      try {
        compositor.renderFrame(
          canvas,
          plan,
          p.getMedia,
          masks?.resolveMask,
          masks?.masks,
          p.captionCues?.length ? { cues: p.captionCues, styleId: p.captionStyleId } : undefined,
          (id) => grade(id).filterCss,
          { resolveCurveTables: (id) => grade(id).curveTables }
        );
        canvas.style.visibility = "visible";
        setReady(true);
      } catch (err) {
        // e.g. a cross-origin source taints the upload: fall back to the DOM preview.
        console.warn("[preview] compositor failed", err);
        canvas.style.visibility = "hidden";
        setReady(false);
      }
    };

    window.addEventListener("loupe-matte-frame-ready", invalidateMasks);
    raf = requestAnimationFrame(tick);
    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      window.removeEventListener("loupe-matte-frame-ready", invalidateMasks);
      compositor.dispose();
      setReady(false);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      data-compositor-stage="true"
      className="absolute inset-0 w-full h-full pointer-events-none"
      style={{ zIndex: props.zIndex, visibility: "hidden" }}
    />
  );
}
