import { useEffect, useRef } from "react";
import type { TimelineClip } from "@/types/editor";
import {
  compileCodeClip,
  DEFAULT_FRAGMENT_SHADER,
  renderShaderToCanvas,
} from "@/lib/webgl-shader-pass";

export interface CodeShaderOverlayProps {
  clips: TimelineClip[];
  effectiveTime: number;
  width: number;
  height: number;
}

/**
 * Renders active `code` (2D Canvas via Sucrase) and `shader` (WebGL2 GLSL ES 3.00)
 * clips over the preview stage at `effectiveTime`.
 */
export function CodeShaderOverlay({
  clips,
  effectiveTime,
  width,
  height,
}: CodeShaderOverlayProps) {
  const active = clips.filter(
    (c) =>
      (c.type === "code" || c.type === "shader") &&
      !c.disabled &&
      effectiveTime >= c.start &&
      effectiveTime < c.start + c.duration
  );

  if (active.length === 0) return null;

  return (
    <div className="absolute inset-0 pointer-events-none z-25">
      {active.map((clip) => (
        <ClipCanvas
          key={clip.id}
          clip={clip}
          localTime={Math.max(0, effectiveTime - clip.start)}
          width={Math.max(1, Math.round(width))}
          height={Math.max(1, Math.round(height))}
        />
      ))}
    </div>
  );
}

function ClipCanvas({
  clip,
  localTime,
  width,
  height,
}: {
  clip: TimelineClip;
  localTime: number;
  width: number;
  height: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (clip.type === "shader") {
      renderShaderToCanvas(
        canvas,
        clip.shaderConfig?.fragmentSource || DEFAULT_FRAGMENT_SHADER,
        {
          time: localTime,
          duration: clip.duration,
          width,
          height,
          uniforms: clip.shaderConfig?.uniforms,
        }
      );
      return;
    }

    if (clip.type === "code") {
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.clearRect(0, 0, width, height);
      const { fn } = compileCodeClip(clip.codeConfig?.code || "");
      if (fn) {
        const dur = Math.max(0.001, clip.duration);
        try {
          fn({
            ctx,
            width,
            height,
            time: localTime,
            duration: dur,
            progress: Math.min(1, Math.max(0, localTime / dur)),
            params: clip.codeConfig?.params ?? {},
          });
        } catch {
          /* ignore runtime draw errors during scrubbing */
        }
      }
    }
  }, [clip, localTime, width, height]);

  return (
    <canvas
      ref={canvasRef}
      width={width}
      height={height}
      className="absolute inset-0 w-full h-full pointer-events-none"
    />
  );
}
