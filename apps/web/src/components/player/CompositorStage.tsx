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
import { getPlaybackTime } from "@/lib/playback-store";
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

function planNeedsMasks(plan: UnifiedFramePlan): boolean {
  if (plan.visualLayers.some((l) => Boolean(l.clip.matte?.enabled))) return true;
  if (
    plan.effectLayers.some(
      (e) =>
        e.clip.effectConfig?.applyTo === "subject" ||
        e.clip.effectConfig?.applyTo === "background"
    )
  ) {
    return true;
  }
  if (plan.textLayers.some((t) => Boolean(t.textOverlay?.behindSubject))) return true;
  return plan.renderList.some(
    (item) =>
      (item.kind === "transition" &&
        (item.glsl === "person-focus" || item.glsl === "silhouette-flash")) ||
      (item.kind === "scene" && Boolean(item.layer.clip.sceneConfig?.behindSubject))
  );
}

/**
 * The preview picture, drawn by the same compositor as export. It covers the
 * DOM media elements (which keep decoding and receiving pointer events);
 * editing handles sit above it.
 */
function planNeedsCompositor(plan: ReturnType<typeof buildFramePlan>): boolean {
  if (plan.effectLayers.length > 0 || plan.textLayers.length > 0 || (plan.elementLayers?.length ?? 0) > 0) {
    return true;
  }
  if (plan.renderList.length !== 1 || plan.renderList[0].kind !== "visual") {
    return true;
  }
  const layer = plan.renderList[0].layer;
  if (layer.clip.matte?.enabled || layer.motion || layer.clip.type === "stage") {
    return true;
  }
  if (layer.clip.colorGrade) {
    return true;
  }
  if (Math.abs(layer.opacity - 1) > 0.001 || Math.abs(layer.scaleX - 1) > 0.001 || Math.abs(layer.scaleY - 1) > 0.001 || Math.abs(layer.rotationDeg) > 0.01 || Math.abs(layer.posX) > 0.01 || Math.abs(layer.posY) > 0.01) {
    return true;
  }
  return false;
}

export function CompositorStage(props: CompositorStageProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const propsRef = useRef(props);
  const dirtyRef = useRef(true);
  propsRef.current = props;

  useEffect(() => {
    dirtyRef.current = true;
  }, [
    props.clips,
    props.trackOrderIds,
    props.captionCues,
    props.captionStyleId,
    props.isPlaying ? 0 : props.timeSec,
  ]);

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
    let avgRenderMs = 8;
    let adaptiveScale = 1.5;
    let slowStreak = 0;
    let fastStreak = 0;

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

      const timeSec = p.isPlaying ? getPlaybackTime() : p.timeSec;
      const plan = buildFramePlan(p.clips, timeSec, p.trackOrderIds);
      if (!planNeedsCompositor(plan) && !(p.isPlaying && ready)) {
        if (ready) {
          // Notify VideoPlayer to reveal native <video> first; keep canvas visible for this tick so there is no 1-frame black gap.
          setReady(false);
          return;
        }
        canvas.style.visibility = "hidden";
        drawnSignature = "";
        return;
      }
      let mediaSignature = "";
      let waiting = false;
      let hasReadyVideo = false;
      for (const layer of plan.visualLayers) {
        const keys =
          layer.clip.type === "stage" && layer.clip.stageSlots?.length
            ? layer.clip.stageSlots.map((s) => s.slotId)
            : [layer.clip.id];
        const isPrimaryActive =
          timeSec >= layer.clip.start && timeSec < layer.clip.start + layer.clip.duration;
        for (const key of keys) {
          const el = p.getMedia(key);
          if (!el) continue;
          if (el instanceof HTMLVideoElement) {
            if (el.readyState >= 2 && el.videoWidth > 0) {
              hasReadyVideo = true;
            } else if (!el.error && isPrimaryActive) {
              // Don't freeze an active outgoing clip while a pre-rolling/transitioning incoming clip seeks.
              waiting = true;
            }
            mediaSignature += `${key}:${el.currentTime.toFixed(3)}:${el.readyState};`;
          } else {
            mediaSignature += `${key}:${el.complete ? 1 : 0};`;
          }
        }
      }
      if (waiting && !hasReadyVideo) return;

      const signature = `${timeSec.toFixed(3)}|${mediaSignature}${cssW}x${cssH}`;
      if (!dirtyRef.current && signature === drawnSignature) return;

      if (!planNeedsMasks(plan)) {
        masks = null;
        maskSignature = "";
      } else if (!maskJobRunning && (signature !== maskSignature || p.clips !== maskClips)) {
        maskJobRunning = true;
        maskSignature = signature;
        maskClips = p.clips;
        void renderExportMasks({
          plan,
          timeSec,
          fps: p.fps ?? 30,
          quality: "preview",
          isPlaying: Boolean(p.isPlaying),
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

      const hasMotion = plan.visualLayers.some((l) => Boolean(l.motion));
      const maxDpr = Math.min(
        window.devicePixelRatio || 1,
        MAX_PREVIEW_EDGE / Math.max(cssW, cssH)
      );
      const dpr = p.isPlaying
        ? Math.min(
            maxDpr,
            plan.effectLayers.length === 0 && !hasMotion ? 1 : adaptiveScale
          )
        : maxDpr;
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
        const t0 = performance.now();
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
        const renderMs = performance.now() - t0;
        if (p.isPlaying) {
          avgRenderMs = avgRenderMs * 0.7 + renderMs * 0.3;
          if (avgRenderMs > 18) {
            slowStreak += 1;
            fastStreak = 0;
            if (slowStreak >= 4 && adaptiveScale > 0.85) {
              adaptiveScale = adaptiveScale > 1.25 ? 1.25 : adaptiveScale > 1.0 ? 1.0 : 0.85;
              slowStreak = 0;
            }
          } else if (avgRenderMs < 8) {
            fastStreak += 1;
            slowStreak = 0;
            if (fastStreak >= 20 && adaptiveScale < 1.5) {
              adaptiveScale = adaptiveScale < 1.0 ? 1.0 : adaptiveScale < 1.25 ? 1.25 : 1.5;
              fastStreak = 0;
            }
          } else {
            slowStreak = 0;
            fastStreak = 0;
          }
        }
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
