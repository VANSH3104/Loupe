import { useEffect, useMemo, useRef } from "react";
import type { CaptionCue } from "@/lib/captions-engine";
import { getTrackLayerZIndex } from "@/components/player/CodeShaderOverlay";
import { evaluateTransformKeyframes } from "@/lib/motion-engine";
import { getPlaybackTime, subscribePlaybackTime } from "@/lib/playback-store";
import { sceneBeatResolver } from "@/lib/scene/scene-beat-resolver";
import { sceneRendererRegistry } from "@/lib/scene/scene-renderers";
import type { TimelineClip } from "@/types/editor";

interface SceneOverlayProps {
  clips: TimelineClip[];
  effectiveTime: number;
  width: number;
  height: number;
  trackOrderIds?: string[];
  captionCues?: CaptionCue[];
  getSourceElement?: () => HTMLVideoElement | HTMLImageElement | HTMLCanvasElement | null;
}

function SceneClipCanvas({
  clip,
  effectiveTime,
  width,
  height,
  zIndex,
  captionCues,
  getSourceElement,
}: {
  clip: TimelineClip;
  effectiveTime: number;
  width: number;
  height: number;
  zIndex: number;
  captionCues: CaptionCue[];
  getSourceElement?: () => HTMLVideoElement | HTMLImageElement | HTMLCanvasElement | null;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const clipRef = useRef(clip);
  const sizeRef = useRef({ width, height });
  const getSourceRef = useRef(getSourceElement);
  const cuesRef = useRef(captionCues);
  const effectiveTimeRef = useRef(effectiveTime);
  const rafRef = useRef<number | null>(null);
  const lastRenderedTimeRef = useRef<number>(-1);

  clipRef.current = clip;
  sizeRef.current = { width, height };
  getSourceRef.current = getSourceElement;
  cuesRef.current = captionCues;
  effectiveTimeRef.current = effectiveTime;

  // Pre-resolve beat anchor timestamps when config, start, or cues change (not per frame)
  const resolvedTriggers = useMemo(() => {
    const cfg = clip.sceneConfig;
    if (!cfg) return [];
    return cfg.blocks.map((block) => ({
      blockId: block.id,
      triggers: (block.beats ?? []).map((b) => ({
        ...b,
        targetBlockId: b.targetBlockId ?? block.id,
        resolvedAtSec: sceneBeatResolver.resolveAnchorTimeSec(b, clip.start, captionCues),
      })),
    }));
  }, [clip.sceneConfig, clip.start, captionCues]);

  const resolvedTriggersRef = useRef(resolvedTriggers);
  resolvedTriggersRef.current = resolvedTriggers;

  useEffect(() => {
    const drawAt = (timelineTime: number, force = false) => {
      const canvas = canvasRef.current;
      const curClip = clipRef.current;
      const config = curClip.sceneConfig;
      if (!canvas || !config) return;

      const w = Math.max(1, Math.round(sizeRef.current.width));
      const h = Math.max(1, Math.round(sizeRef.current.height));
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;

      if (!force && Math.abs(timelineTime - lastRenderedTimeRef.current) < 0.001) {
        return;
      }
      lastRenderedTimeRef.current = timelineTime;

      const localTime = Math.max(0, timelineTime - curClip.start);
      const all: ReturnType<typeof sceneBeatResolver.resolveBeat>[] = [];
      const byBlockId = new Map<string, ReturnType<typeof sceneBeatResolver.resolveBeat>[]>();

      for (const entry of resolvedTriggersRef.current) {
        const list: ReturnType<typeof sceneBeatResolver.resolveBeat>[] = [];
        for (const trig of entry.triggers) {
          const atSec = trig.resolvedAtSec;
          const elapsed = Math.max(0, localTime - atSec);
          const triggered = localTime >= atSec;
          const windowSec =
            typeof trig.payload?.duration === "number" && trig.payload.duration > 0
              ? trig.payload.duration
              : 0.45;
          const resolved = {
            id: trig.id,
            atSec,
            triggered,
            elapsed,
            progress: triggered ? Math.min(1, elapsed / windowSec) : 0,
            action: trig.action,
            targetBlockId: trig.targetBlockId,
            payload: trig.payload,
          };
          list.push(resolved);
          all.push(resolved);
        }
        byBlockId.set(entry.blockId, list);
      }

      const renderer = sceneRendererRegistry.resolve(config.renderer);
      renderer.render({
        canvas,
        width: w,
        height: h,
        localTime,
        duration: Math.max(0.01, curClip.duration),
        config,
        beats: { all, byBlockId },
        sourceElement: getSourceRef.current?.() ?? null,
      });

      const kfEval = evaluateTransformKeyframes(curClip.transform, localTime, Math.max(0.01, curClip.duration));
      const baseT = curClip.transform;
      if (kfEval.position || kfEval.scale || kfEval.rotation !== undefined || kfEval.opacity !== undefined) {
        const kx = kfEval.position?.x ?? baseT?.position?.x ?? 0;
        const ky = kfEval.position?.y ?? baseT?.position?.y ?? 0;
        const ksx = (kfEval.scale?.x ?? baseT?.scale?.x ?? 1) * (baseT?.mirror?.horizontal ? -1 : 1);
        const ksy = (kfEval.scale?.y ?? baseT?.scale?.y ?? 1) * (baseT?.mirror?.vertical ? -1 : 1);
        const krot = kfEval.rotation ?? baseT?.rotation ?? 0;
        canvas.style.transform = `translate(${kx}px, ${ky}px) scale(${ksx}, ${ksy}) rotate(${krot}deg)`;
        if (kfEval.opacity !== undefined) {
          canvas.style.opacity = String(kfEval.opacity);
        }
      }
    };

    drawAt(getPlaybackTime() || effectiveTimeRef.current, true);

    const scheduleDraw = (t: number) => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        drawAt(t, false);
      });
    };

    const unsub = subscribePlaybackTime(scheduleDraw);
    return () => {
      unsub();
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      const canvas = canvasRef.current;
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
    };
  }, [clip.id, clip.sceneConfig, clip.start, clip.duration, width, height]);

  const t = clip.transform;
  const cg = clip.colorGrade;
  const tx = t?.position?.x ?? 0;
  const ty = t?.position?.y ?? 0;
  const sx = (t?.scale?.x ?? 1) * (t?.mirror?.horizontal ? -1 : 1);
  const sy = (t?.scale?.y ?? 1) * (t?.mirror?.vertical ? -1 : 1);
  const rot = t?.rotation ?? 0;
  const opacity = t?.opacity ?? 1;
  const crop = t?.crop;
  const clipPath = crop
    ? `inset(${crop.top}% ${crop.right}% ${crop.bottom}% ${crop.left}%)`
    : undefined;
  const filterParts: string[] = [];
  if (cg?.filterCss) filterParts.push(cg.filterCss);
  if (typeof cg?.exposure === "number" && cg.exposure !== 0) {
    filterParts.push(`brightness(${Math.max(0.1, 1 + cg.exposure / 100).toFixed(2)})`);
  }
  if (typeof cg?.contrast === "number" && cg.contrast !== 0) {
    filterParts.push(`contrast(${Math.max(0.1, 1 + cg.contrast / 100).toFixed(2)})`);
  }
  if (typeof cg?.saturation === "number" && cg.saturation !== 0) {
    filterParts.push(`saturate(${Math.max(0, 1 + cg.saturation / 100).toFixed(2)})`);
  }

  return (
    <canvas
      ref={canvasRef}
      data-scene-clip-id={clip.id}
      className="absolute inset-0 w-full h-full pointer-events-none"
      style={{
        zIndex,
        opacity,
        mixBlendMode: (t?.blendMode as React.CSSProperties["mixBlendMode"]) ?? undefined,
        transform: `translate(${tx}px, ${ty}px) scale(${sx}, ${sy}) rotate(${rot}deg)`,
        transformOrigin: "center",
        clipPath,
        filter: filterParts.length > 0 ? filterParts.join(" ") : undefined,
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
