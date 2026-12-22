import { useEffect, useRef } from "react";
import type { CaptionCue } from "@/lib/captions-engine";
import { getTrackLayerZIndex } from "@/components/player/CodeShaderOverlay";
import { getPlaybackTime, subscribePlaybackTime } from "@/lib/playback-store";
import {
  compositeSceneLayer,
  drawSceneFrame,
  ensureSceneFonts,
  sceneBlendMode,
  sceneUsesSource,
} from "@/lib/scene/scene-draw";
import { buildFramePlan, positionUnitPx } from "@/lib/unified-webgl-compositor";
import type { TimelineClip } from "@/types/editor";

type SceneSource = HTMLVideoElement | HTMLImageElement | HTMLCanvasElement;

interface SceneOverlayProps {
  clips: TimelineClip[];
  effectiveTime: number;
  width: number;
  height: number;
  trackOrderIds?: string[];
  captionCues?: CaptionCue[];
  getSourceElement?: () => SceneSource | null;
}

/** Fits the raw media onto a stage-sized frame, as the export canvas shows it under a scene. */
function fitSourceToStage(target: HTMLCanvasElement, media: SceneSource, w: number, h: number) {
  const mw = media instanceof HTMLVideoElement ? media.videoWidth : media instanceof HTMLImageElement ? media.naturalWidth : media.width;
  const mh = media instanceof HTMLVideoElement ? media.videoHeight : media instanceof HTMLImageElement ? media.naturalHeight : media.height;
  const ctx = target.getContext("2d");
  if (!ctx || mw <= 0 || mh <= 0) return null;
  target.width = w;
  target.height = h;
  ctx.fillStyle = "#090a0f";
  ctx.fillRect(0, 0, w, h);
  const s = Math.min(w / mw, h / mh);
  ctx.drawImage(media, (w - mw * s) / 2, (h - mh * s) / 2, mw * s, mh * s);
  return target;
}

function SceneClipCanvas({
  clip,
  clips,
  trackOrderIds,
  effectiveTime,
  width,
  height,
  zIndex,
  captionCues,
  getSourceElement,
}: SceneOverlayProps & { clip: TimelineClip; zIndex: number }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sceneRef = useRef<HTMLCanvasElement | null>(null);
  const sourceRef = useRef<HTMLCanvasElement | null>(null);
  const drawRef = useRef<() => void>(() => {});

  drawRef.current = () => {
    const canvas = canvasRef.current;
    const config = clip.sceneConfig;
    if (!canvas || !config) return;
    const timeSec = getPlaybackTime() || effectiveTime;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(width * dpr));
    const h = Math.max(1, Math.round(height * dpr));
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    // The same planned layer the export compositor draws from.
    const layer = buildFramePlan(clips, timeSec, trackOrderIds).visualLayers.find(
      (l) => l.clip.id === clip.id
    );
    if (!ctx || !layer) return;

    let source: SceneSource | null = null;
    if (sceneUsesSource(config)) {
      const media = getSourceElement?.() ?? null;
      if (media) source = fitSourceToStage((sourceRef.current ??= document.createElement("canvas")), media, w, h);
    }
    const scene = (sceneRef.current ??= document.createElement("canvas"));
    drawSceneFrame(scene, {
      clip: layer.clip,
      timeSec,
      width: w,
      height: h,
      captionCues,
      sourceElement: source,
    });
    ctx.scale(w / width, h / height);
    const unit = positionUnitPx(width, height);
    const placed = { ...layer, posX: layer.posX * unit, posY: layer.posY * unit };
    compositeSceneLayer(ctx, scene, placed, width, height, { blend: false });
  };

  // Redraw after every React update (seeks, edits, resizes).
  useEffect(() => {
    drawRef.current();
  });

  useEffect(() => {
    let raf: number | null = null;
    const unsubscribe = subscribePlaybackTime(() => {
      if (raf !== null) cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        raf = null;
        drawRef.current();
      });
    });
    return () => {
      unsubscribe();
      if (raf !== null) cancelAnimationFrame(raf);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void ensureSceneFonts([clip]).then(() => {
      if (!cancelled) drawRef.current();
    });
    return () => {
      cancelled = true;
    };
  }, [clip]);

  return (
    <canvas
      ref={canvasRef}
      data-scene-clip-id={clip.id}
      className="absolute inset-0 w-full h-full pointer-events-none"
      style={{
        zIndex,
        mixBlendMode: sceneBlendMode(clip) as React.CSSProperties["mixBlendMode"],
      }}
    />
  );
}

export function SceneOverlay({
  clips,
  effectiveTime,
  width,
  height,
  trackOrderIds,
  captionCues = [],
  getSourceElement,
}: SceneOverlayProps) {
  const activeScenes = clips.filter(
    (c) =>
      !c.disabled &&
      c.type === "scene" &&
      c.sceneConfig &&
      effectiveTime >= c.start &&
      effectiveTime <= c.start + c.duration
  );

  if (activeScenes.length === 0) return null;

  return (
    <>
      {activeScenes.map((clip) => (
        <SceneClipCanvas
          key={clip.id}
          clip={clip}
          clips={clips}
          trackOrderIds={trackOrderIds}
          effectiveTime={effectiveTime}
          width={width}
          height={height}
          zIndex={
            clip.sceneConfig?.mode === "background"
              ? 2
              : getTrackLayerZIndex(clip.trackId, trackOrderIds, 25)
          }
          captionCues={captionCues}
          getSourceElement={getSourceElement}
        />
      ))}
    </>
  );
}
