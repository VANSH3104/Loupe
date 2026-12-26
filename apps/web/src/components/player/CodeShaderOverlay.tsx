import { useEffect, useRef } from "react";
import type { TimelineClip } from "@/types/editor";
import {
  compileCodeClip,
  DEFAULT_FRAGMENT_SHADER,
  disposeShaderCanvas,
  isGlslShaderCode,
  isTexImageReady,
  renderShaderToCanvas,
} from "@/lib/webgl-shader-pass";
import { getFastPlayableUrl, warmFastPlayableUrl } from "@/lib/subject-segmentation";

export function computeEffectEnvelope(
  ec: {
    fadeIn?: number;
    fadeOut?: number;
    animateInOut?: boolean;
    entryDuration?: number;
    exitDuration?: number;
  },
  localTime: number,
  duration: number
): number {
  let env = 1;
  const fadeIn = Math.max(0, ec.fadeIn ?? 0);
  const fadeOut = Math.max(0, ec.fadeOut ?? 0);
  if (fadeIn > 0 && localTime < fadeIn) {
    env = Math.min(env, localTime / fadeIn);
  }
  if (fadeOut > 0 && duration - localTime < fadeOut) {
    env = Math.min(env, (duration - localTime) / fadeOut);
  }
  if (ec.animateInOut) {
    const entryDur = Math.max(0.05, ec.entryDuration ?? 0.8);
    const exitDur = Math.max(0.05, ec.exitDuration ?? 0.6);
    if (localTime < entryDur) {
      const t = Math.max(0, Math.min(1, localTime / entryDur));
      const easedIn = 1 - Math.pow(1 - t, 3);
      env = Math.min(env, easedIn);
    }
    if (duration - localTime < exitDur) {
      const t = Math.max(0, Math.min(1, (duration - localTime) / exitDur));
      const easedOut = t * t * (3 - 2 * t);
      env = Math.min(env, easedOut);
    }
  }
  return Math.max(0, Math.min(1, env));
}

export function getTrackLayerZIndex(
  trackId: string,
  trackOrderIds?: string[],
  fallback = 20
): number {
  if (!trackOrderIds || trackOrderIds.length === 0) return fallback;
  const idx = trackOrderIds.indexOf(trackId);
  if (idx < 0) return fallback;
  return 10 + Math.max(0, trackOrderIds.length - 1 - idx) * 3;
}

export interface CodeShaderOverlayProps {
  clips: TimelineClip[];
  effectiveTime: number;
  width: number;
  height: number;
  sourceElement?: TexImageSource | null;
  getSourceElement?: () => TexImageSource | null;
  getMaskElement?: () => HTMLCanvasElement | null;
  getSourceFilterCss?: (clip: TimelineClip) => string | undefined;
  sourceFilterCss?: string;
  trackOrderIds?: string[];
}

/**
 * Renders active `code` (2D Canvas via Sucrase) and `shader` (WebGL2 GLSL ES 3.00)
 * clips over the preview stage at `effectiveTime`, honoring track z-order and
 * `All / Subject / Background` masking without modifying video playback speed.
 */
export function CodeShaderOverlay({
  clips,
  effectiveTime,
  width,
  height,
  sourceElement,
  getSourceElement,
  getMaskElement,
  getSourceFilterCss,
  sourceFilterCss,
  trackOrderIds,
}: CodeShaderOverlayProps) {
  const active = clips.filter(
    (c) =>
      (c.type === "code" ||
        c.type === "shader" ||
        ((c.type === "effect" || c.type === "adjustment") && Boolean(c.effectConfig?.code?.trim()))) &&
      !c.disabled &&
      effectiveTime >= c.start &&
      effectiveTime < c.start + c.duration
  );

  if (active.length === 0) return null;

  const resolveTrackZIndex = (clip: TimelineClip): number => {
    if (
      clip.effectConfig?.category === "backgrounds" &&
      clip.effectConfig?.applyTo !== "background"
    ) {
      return 2;
    }
    return getTrackLayerZIndex(clip.trackId, trackOrderIds, 20);
  };

  return (
    <>
      {active.map((clip) => {
        const isEffectLike = clip.type === "effect" || clip.type === "adjustment";
        const code = clip.effectConfig?.code || clip.shaderConfig?.fragmentSource || "";
        const samplesSource =
          (isEffectLike || clip.type === "shader") &&
          Boolean(code) &&
          isGlslShaderCode(code) &&
          /\b(u_input|u_texture|u_tex|iChannel0)\b/.test(code);
        const resolvedFilterCss = samplesSource
          ? (getSourceFilterCss?.(clip) ?? sourceFilterCss)
          : undefined;
        return (
          <div
            key={clip.id}
            className="absolute inset-0 pointer-events-none"
            style={{
              zIndex: resolveTrackZIndex(clip),
              filter: resolvedFilterCss || undefined,
            }}
          >
            <ClipCanvas
              clip={clip}
              localTime={Math.max(0, effectiveTime - clip.start)}
              width={Math.max(1, Math.round(Number.isFinite(width) ? width : 800))}
              height={Math.max(1, Math.round(Number.isFinite(height) ? height : 450))}
              sourceElement={sourceElement}
              getSourceElement={getSourceElement}
              getMaskElement={getMaskElement}
            />
          </div>
        );
      })}
    </>
  );
}

function ClipCanvas({
  clip,
  localTime,
  width,
  height,
  sourceElement,
  getSourceElement,
  getMaskElement,
}: {
  clip: TimelineClip;
  localTime: number;
  width: number;
  height: number;
  sourceElement?: TexImageSource | null;
  getSourceElement?: () => TexImageSource | null;
  getMaskElement?: () => HTMLCanvasElement | null;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const offscreenGlRef = useRef<HTMLCanvasElement | null>(null);
  const shadowVideoRef = useRef<HTMLVideoElement | null>(null);
  const shadowSrcRef = useRef<string | null>(null);

  // Free the offscreen WebGL context with the clip; browsers cap live contexts.
  useEffect(
    () => () => {
      if (offscreenGlRef.current) disposeShaderCanvas(offscreenGlRef.current, { loseContext: true });
      offscreenGlRef.current = null;
    },
    []
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const resolveSource = () => getSourceElement?.() ?? sourceElement ?? null;

    let cleanupMediaListeners: (() => void) | null = null;
    let attachedSrc: TexImageSource | null = null;

    const attachListeners = (src: TexImageSource | null) => {
      if (!src || src === attachedSrc) return;
      cleanupMediaListeners?.();
      cleanupMediaListeners = null;
      attachedSrc = src;
      if (typeof HTMLVideoElement !== "undefined" && src instanceof HTMLVideoElement) {
        const onReady = () => drawFrame();
        src.addEventListener("loadeddata", onReady);
        src.addEventListener("seeked", onReady);
        src.addEventListener("canplay", onReady);
        cleanupMediaListeners = () => {
          src.removeEventListener("loadeddata", onReady);
          src.removeEventListener("seeked", onReady);
          src.removeEventListener("canplay", onReady);
        };
      } else if (typeof HTMLImageElement !== "undefined" && src instanceof HTMLImageElement && !src.complete) {
        const onLoad = () => drawFrame();
        src.addEventListener("load", onLoad);
        cleanupMediaListeners = () => src.removeEventListener("load", onLoad);
      }
    };

    const drawContainedMask = (
      ctx2d: CanvasRenderingContext2D,
      maskEl: HTMLCanvasElement,
      op: GlobalCompositeOperation
    ) => {
      const mw = maskEl.width;
      const mh = maskEl.height;
      if (mw <= 0 || mh <= 0 || width <= 0 || height <= 0) return;
      const scale = Math.min(width / mw, height / mh);
      const dw = mw * scale;
      const dh = mh * scale;
      const dx = (width - dw) * 0.5;
      const dy = (height - dh) * 0.5;
      ctx2d.globalCompositeOperation = op;
      ctx2d.drawImage(maskEl, dx, dy, dw, dh);
      ctx2d.globalCompositeOperation = "source-over";
    };

    const getContainedMediaRect = (media: TexImageSource | null) => {
      if (!media) return null;
      let sw = 0;
      let sh = 0;
      if (typeof HTMLVideoElement !== "undefined" && media instanceof HTMLVideoElement) {
        sw = media.videoWidth;
        sh = media.videoHeight;
      } else if (typeof HTMLImageElement !== "undefined" && media instanceof HTMLImageElement) {
        sw = media.naturalWidth || media.width;
        sh = media.naturalHeight || media.height;
      } else if (typeof HTMLCanvasElement !== "undefined" && media instanceof HTMLCanvasElement) {
        sw = media.width;
        sh = media.height;
      }
      if (sw <= 0 || sh <= 0 || width <= 0 || height <= 0) return null;
      const scale = Math.min(width / sw, height / sh);
      const dw = sw * scale;
      const dh = sh * scale;
      return {
        dx: (width - dw) * 0.5,
        dy: (height - dh) * 0.5,
        dw,
        dh,
      };
    };

    const blitToVisible2d = (
      sourceCanvas: HTMLCanvasElement,
      applyTo: string,
      maskEl: HTMLCanvasElement | null,
      alpha = 1,
      mediaRect: { dx: number; dy: number; dw: number; dh: number } | null = null
    ) => {
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      const ctx2d = canvas.getContext("2d");
      if (!ctx2d) return;
      ctx2d.clearRect(0, 0, width, height);
      ctx2d.save();
      if (mediaRect) {
        ctx2d.beginPath();
        ctx2d.rect(mediaRect.dx, mediaRect.dy, mediaRect.dw, mediaRect.dh);
        ctx2d.clip();
      }
      ctx2d.globalCompositeOperation = "source-over";
      ctx2d.globalAlpha = Math.max(0, Math.min(1, alpha));
      ctx2d.drawImage(sourceCanvas, 0, 0, width, height);
      ctx2d.restore();
      if (maskEl && maskEl.width > 0 && maskEl.height > 0 && (applyTo === "subject" || applyTo === "background")) {
        drawContainedMask(ctx2d, maskEl, applyTo === "subject" ? "destination-in" : "destination-out");
      }
    };

    const resolveUntaintedSource = (src: TexImageSource | null): TexImageSource | null => {
      if (typeof HTMLVideoElement !== "undefined" && src instanceof HTMLVideoElement) {
        const rawUrl = src.currentSrc || src.src || "";
        const isTauriAsset =
          rawUrl.startsWith("asset://") || rawUrl.startsWith("http://asset.localhost");
        if (isTauriAsset) {
          const fastUrl = getFastPlayableUrl(rawUrl);
          if (fastUrl && fastUrl !== rawUrl) {
            if (!shadowVideoRef.current) {
              const sv = document.createElement("video");
              sv.muted = true;
              sv.playsInline = true;
              sv.preload = "auto";
              shadowVideoRef.current = sv;
            }
            const sv = shadowVideoRef.current;
            if (shadowSrcRef.current !== fastUrl) {
              shadowSrcRef.current = fastUrl;
              sv.src = fastUrl;
              sv.onloadeddata = () => drawFrame();
              sv.onseeked = () => drawFrame();
            }
            if (Math.abs(sv.currentTime - src.currentTime) > 0.05 && Number.isFinite(src.currentTime)) {
              try {
                sv.currentTime = src.currentTime;
              } catch {
                // ignore seek errors
              }
            }
            if (sv.readyState >= 2) return sv;
          } else {
            warmFastPlayableUrl(rawUrl, () => drawFrame());
          }
        }
      }
      return src;
    };

    const drawFrame = (): boolean => {
      try {
        const rawSrc = resolveSource();
        attachListeners(rawSrc);
        const src = resolveUntaintedSource(rawSrc);
        const applyTo = clip.effectConfig?.applyTo ?? "all";
        const maskEl = applyTo !== "all" ? getMaskElement?.() ?? null : null;
        const waitingForMask = (applyTo === "subject" || applyTo === "background") && (!maskEl || maskEl.width === 0 || maskEl.height === 0);

        const isEffectLike = clip.type === "effect" || clip.type === "adjustment";
        if (isEffectLike && clip.effectConfig?.code && isGlslShaderCode(clip.effectConfig.code)) {
          const needsInput = /\b(u_input|u_texture|u_tex|iChannel0)\b/.test(clip.effectConfig.code);
          if (needsInput && !isTexImageReady(src)) {
            const ctx2d = canvas.getContext("2d");
            ctx2d?.clearRect(0, 0, width, height);
            return false;
          }
          const env = computeEffectEnvelope(clip.effectConfig, localTime, clip.duration);
          const amountNorm = (Math.max(0, Math.min(100, clip.effectConfig.amount ?? 100)) / 100) * env;
          const uniforms: Record<string, number> = {
            amount: amountNorm,
            intensity: amountNorm,
            strength: amountNorm,
          };
          for (const [k, v] of Object.entries(clip.effectConfig.params ?? {})) {
            if (typeof v === "number" && Number.isFinite(v)) uniforms[k] = v;
            else if (typeof v === "boolean") uniforms[k] = v ? 1 : 0;
          }

          if (!offscreenGlRef.current) {
            offscreenGlRef.current = document.createElement("canvas");
          }
          const glCanvas = offscreenGlRef.current;
          const res = renderShaderToCanvas(glCanvas, clip.effectConfig.code, {
            time: localTime,
            duration: clip.duration,
            width,
            height,
            uniforms,
            sourceElement: src,
            maskElement: maskEl,
          });
          if (!res.ok && res.error) {
            console.warn("[CodeShaderOverlay] GLSL render error:", res.error);
          }
          if (waitingForMask) {
            const ctx2d = canvas.getContext("2d");
            ctx2d?.clearRect(0, 0, width, height);
            return false;
          }
          const mediaRect =
            clip.effectConfig?.category !== "backgrounds"
              ? getContainedMediaRect(src)
              : null;
          blitToVisible2d(glCanvas, applyTo, maskEl, amountNorm, mediaRect);
          return isTexImageReady(src);
        }
        if (clip.type === "shader") {
          if (!offscreenGlRef.current) {
            offscreenGlRef.current = document.createElement("canvas");
          }
          const glCanvas = offscreenGlRef.current;
          const res = renderShaderToCanvas(
            glCanvas,
            clip.shaderConfig?.fragmentSource || DEFAULT_FRAGMENT_SHADER,
            {
              time: localTime,
              duration: clip.duration,
              width,
              height,
              uniforms: clip.shaderConfig?.uniforms,
              sourceElement: src,
            }
          );
          if (!res.ok && res.error) {
            console.warn("[CodeShaderOverlay] GLSL render error:", res.error);
          }
          blitToVisible2d(glCanvas, "all", null);
          return isTexImageReady(src);
        }

        if (clip.type === "code" || (isEffectLike && clip.effectConfig?.code && !isGlslShaderCode(clip.effectConfig.code))) {
          if (canvas.width !== width || canvas.height !== height) {
            canvas.width = width;
            canvas.height = height;
          }
          const ctx = canvas.getContext("2d");
          if (!ctx) return true;
          ctx.clearRect(0, 0, width, height);
          const rawCode = clip.type === "code" ? clip.codeConfig?.code || "" : clip.effectConfig?.code || "";
          const { fn } = compileCodeClip(rawCode);
          if (fn) {
            const dur = Math.max(0.001, clip.duration);
            const env =
              isEffectLike && clip.effectConfig
                ? computeEffectEnvelope(clip.effectConfig, localTime, clip.duration)
                : 1;
            const amountNorm =
              isEffectLike && clip.effectConfig
                ? (Math.max(0, Math.min(100, clip.effectConfig.amount ?? 100)) / 100) * env
                : 1;
            ctx.save();
            ctx.globalAlpha = Math.max(0, Math.min(1, amountNorm));
            fn({
              ctx,
              width,
              height,
              time: localTime,
              duration: dur,
              progress: Math.min(1, Math.max(0, localTime / dur)),
              params: (clip.type === "code" ? clip.codeConfig?.params : clip.effectConfig?.params) ?? {},
            });
            ctx.restore();
          }
          if (maskEl && maskEl.width > 0 && maskEl.height > 0 && (applyTo === "subject" || applyTo === "background")) {
            drawContainedMask(ctx, maskEl, applyTo === "subject" ? "destination-in" : "destination-out");
          }
          return !waitingForMask;
        }
      } catch {
        /* isolate shader/code errors from crashing the player */
      }
      return true;
    };

    const ready = drawFrame();
    let rafId = 0;
    let retries = 0;
    if (!ready) {
      const retry = () => {
        if (drawFrame() || retries >= 30) return;
        retries += 1;
        rafId = requestAnimationFrame(retry);
      };
      rafId = requestAnimationFrame(retry);
    }

    const onMaskUpdated = () => {
      const scope = clip.effectConfig?.applyTo ?? "all";
      if (scope === "subject" || scope === "background") {
        drawFrame();
      }
    };
    window.addEventListener("subject-mask-updated", onMaskUpdated);

    return () => {
      window.removeEventListener("subject-mask-updated", onMaskUpdated);
      if (rafId) cancelAnimationFrame(rafId);
      cleanupMediaListeners?.();
    };
  }, [clip, localTime, width, height, sourceElement, getSourceElement, getMaskElement]);

  return (
    <canvas
      ref={canvasRef}
      width={width}
      height={height}
      className="absolute inset-0 w-full h-full pointer-events-none"
    />
  );
}
