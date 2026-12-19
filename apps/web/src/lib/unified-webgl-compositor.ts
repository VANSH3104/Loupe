/**
 * Unified WebGL2 FramePlan & Compositor
 *
 * Single source of truth for timeline frame planning and GPU compositing
 * shared between live preview and export so what you see is what you render.
 */

import type { ColorGrade, TimelineClip } from "@/types/editor";
import { defaultClipTransform } from "@/types/editor";
import {
  evaluateMotionAtTime,
  evaluateTransformKeyframes,
  getCutMotionForClip,
  isAdjacentCut,
  isDualClipTransition,
  type MotionEvaluation,
} from "@/lib/motion-engine";
import {
  compileCodeClip,
  DEFAULT_FRAGMENT_SHADER,
  isGlslShaderCode,
  isTexImageReady,
  renderShaderToCanvas,
} from "@/lib/webgl-shader-pass";
import { computeEffectClipCssFilter } from "@/lib/video-effects-registry";
import { sceneBeatResolver } from "@/lib/scene/scene-beat-resolver";
import { sceneRendererRegistry } from "@/lib/scene/scene-renderers";

export interface UnifiedGradeUniforms {
  brightness: number; // 1.0 = neutral
  contrast: number; // 1.0 = neutral
  saturation: number; // 1.0 = neutral
  exposure: number; // 0.0 = neutral
  temperature: number; // -1..1
  tint: number; // -1..1
  gamma: number; // 1.0 = neutral
}

export interface PlannedClipLayer {
  clip: TimelineClip;
  zIndex: number;
  posX: number;
  posY: number;
  scaleX: number;
  scaleY: number;
  rotationDeg: number;
  opacity: number;
  crop: { top: number; right: number; bottom: number; left: number };
  flipH: boolean;
  flipV: boolean;
  clipPath?: string;
  grade: UnifiedGradeUniforms;
  motion: MotionEvaluation | null;
}

export interface PlannedEffectLayer {
  clip: TimelineClip;
  localTime: number;
  amountNorm: number;
  zIndex: number;
}

export interface UnifiedFramePlan {
  timeSec: number;
  visualLayers: PlannedClipLayer[];
  effectLayers: PlannedEffectLayer[];
  textLayers: TimelineClip[];
}

export function getTrackZIndex(
  trackId: string,
  trackOrderIds?: string[],
  fallback = 10
): number {
  if (!trackOrderIds || trackOrderIds.length === 0) return fallback;
  const idx = trackOrderIds.indexOf(trackId);
  if (idx < 0) return fallback;
  return 10 + Math.max(0, trackOrderIds.length - 1 - idx) * 3;
}

export function computeEnvelope(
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
  if (fadeIn > 0 && localTime < fadeIn) env = Math.min(env, localTime / fadeIn);
  if (fadeOut > 0 && duration - localTime < fadeOut) {
    env = Math.min(env, (duration - localTime) / fadeOut);
  }
  if (ec.animateInOut) {
    const entryDur = Math.max(0.05, ec.entryDuration ?? 0.8);
    const exitDur = Math.max(0.05, ec.exitDuration ?? 0.6);
    if (localTime < entryDur) {
      const t = Math.max(0, Math.min(1, localTime / entryDur));
      env = Math.min(env, 1 - Math.pow(1 - t, 3));
    }
    if (duration - localTime < exitDur) {
      const t = Math.max(0, Math.min(1, (duration - localTime) / exitDur));
      env = Math.min(env, t * t * (3 - 2 * t));
    }
  }
  return Math.max(0, Math.min(1, env));
}

export function extractGradeUniforms(cg?: ColorGrade | null): UnifiedGradeUniforms {
  if (!cg || cg.enabled === false) {
    return {
      brightness: 1,
      contrast: 1,
      saturation: 1,
      exposure: 0,
      temperature: 0,
      tint: 0,
      gamma: 1,
    };
  }
  const intensity =
    typeof cg.lutIntensity === "number" ? Math.max(0, Math.min(100, cg.lutIntensity)) / 100 : 1;
  const exposure = (cg.exposure ?? 0) * intensity;
  const brightness = Math.max(0.1, 1 + ((cg.brightness ?? 0) / 100) * intensity);
  const contrast = Math.max(0.1, 1 + ((cg.contrast ?? 0) / 100) * intensity);
  const saturation = Math.max(0, 1 + ((cg.saturation ?? 0) / 100) * intensity);
  const temperature = Math.max(-1, Math.min(1, ((cg.temperature ?? 0) / 100) * intensity));
  const tint = Math.max(-1, Math.min(1, ((cg.tint ?? 0) / 100) * intensity));
  const gamma =
    typeof cg.gamma === "number" && cg.gamma > 0 ? Math.max(0.2, Math.min(3, cg.gamma)) : 1;
  return { brightness, contrast, saturation, exposure, temperature, tint, gamma };
}

/**
 * Pure frame planner: determines every active visual layer, transition state,
 * color grade, effect, and text overlay at `timeSec`.
 */
export function buildFramePlan(
  clips: readonly TimelineClip[],
  timeSec: number,
  trackOrderIds?: string[]
): UnifiedFramePlan {
  const visualPool = clips.filter(
    (c) =>
      !c.disabled &&
      c.trackId !== "ai1" &&
      c.type !== "audio" &&
      c.type !== "effect" &&
      c.type !== "adjustment" &&
      c.type !== "code" &&
      c.type !== "shader" &&
      c.type !== "text" &&
      c.type !== "caption" &&
      !(
        !c.url &&
        (c.id.startsWith("motion_") ||
          (c.type as string) === "motion" ||
          Boolean((c as any).motionPresetId))
      )
  );

  const activeVisual = visualPool
    .filter((c) => {
      if (timeSec >= c.start && timeSec < c.start + c.duration) return true;
      const mt = c.motionTransition;
      if (
        mt &&
        (mt.position === undefined || mt.position === "between" || mt.position === "full") &&
        isDualClipTransition(mt.presetId)
      ) {
        const span = Math.min(c.duration / 2, Math.max(0.2, mt.duration || 1.5) / 2);
        if (timeSec >= c.start - span && timeSec < c.start) return true;
      }
      const clipEnd = c.start + c.duration;
      const nextDual = visualPool.find(
        (n) =>
          n.motionTransition &&
          (n.motionTransition.position === undefined ||
            n.motionTransition.position === "between" ||
            n.motionTransition.position === "full") &&
          isDualClipTransition(n.motionTransition.presetId) &&
          isAdjacentCut(c, n)
      );
      if (nextDual?.motionTransition) {
        const span = Math.min(
          c.duration / 2,
          Math.max(0.2, nextDual.motionTransition.duration || 1.5) / 2
        );
        if (timeSec >= clipEnd && timeSec <= clipEnd + span) return true;
      }
      return false;
    })
    .sort((a, b) => {
      const za = getTrackZIndex(a.trackId, trackOrderIds, 10);
      const zb = getTrackZIndex(b.trackId, trackOrderIds, 10);
      if (za !== zb) return za - zb;
      return a.start - b.start;
    });

  const activeAdjustment = clips.find(
    (c) =>
      !c.disabled &&
      (c.type === "adjustment" || c.name.toLowerCase().includes("color grade")) &&
      timeSec >= c.start - 0.005 &&
      timeSec < c.start + c.duration
  );

  const visualLayers: PlannedClipLayer[] = activeVisual.map((clip, idx) => {
    const clipT = (clip.transform || defaultClipTransform()) as any;
    let posX =
      clipT.positionX ?? (typeof clipT.position === "object" ? clipT.position?.x : 0) ?? 0;
    let posY =
      clipT.positionY ?? (typeof clipT.position === "object" ? clipT.position?.y : 0) ?? 0;
    let scaleX =
      clipT.scaleX ?? (typeof clipT.scale === "object" ? clipT.scale?.x : clipT.scale) ?? 1;
    let scaleY =
      clipT.scaleY ?? (typeof clipT.scale === "object" ? clipT.scale?.y : clipT.scale) ?? 1;
    let rotationDeg = clipT.rotation ?? 0;
    let opacity =
      clipT.opacity !== undefined
        ? clipT.opacity > 1
          ? clipT.opacity / 100
          : clipT.opacity
        : 1;

    if (clipT.keyframes) {
      const elapsed = Math.max(0, timeSec - clip.start);
      const kf = evaluateTransformKeyframes(clipT, elapsed, Math.max(0.01, clip.duration || 1));
      if (kf.position) {
        posX = kf.position.x;
        posY = kf.position.y;
      }
      if (kf.scale) {
        scaleX = kf.scale.x;
        scaleY = kf.scale.y;
      }
      if (kf.rotation !== undefined) rotationDeg = kf.rotation;
      if (kf.opacity !== undefined) opacity = kf.opacity;
    }

    const mtEval = getCutMotionForClip(clip, clips, timeSec);
    const ownMotionPresetId = (clip as any).motionPresetId as string | undefined;
    const motion = mtEval
      ? mtEval
      : ownMotionPresetId
        ? evaluateMotionAtTime(
            ownMotionPresetId,
            Math.max(0, timeSec - clip.start),
            Math.max(0.05, clip.duration || 1),
            (clip as any).motionOptions
          )
        : null;

    const motionScale = motion?.scale ?? 1;
    const motionRot = motion?.rotation ?? 0;
    const motionOpacity = motion?.opacity ?? 1;

    const baseZ = getTrackZIndex(clip.trackId, trackOrderIds, 10 + idx);
    const isIncomingDual = Boolean(
      mtEval &&
        clip.motionTransition &&
        isDualClipTransition(clip.motionTransition.presetId) &&
        timeSec <
          clip.start +
            Math.min(clip.duration / 2, Math.max(0.2, clip.motionTransition.duration || 1.5) / 2)
    );

    const crop = clipT.crop || { top: 0, right: 0, bottom: 0, left: 0 };
    const effectiveGrade = activeAdjustment?.colorGrade ?? clip.colorGrade;

    return {
      clip,
      zIndex: isIncomingDual ? baseZ + 1 : baseZ,
      posX,
      posY,
      scaleX: scaleX * motionScale,
      scaleY: scaleY * motionScale,
      rotationDeg: rotationDeg + motionRot,
      opacity: Math.max(0, Math.min(1, opacity * motionOpacity)),
      crop: {
        top: crop.top || 0,
        right: crop.right || 0,
        bottom: crop.bottom || 0,
        left: crop.left || 0,
      },
      flipH: Boolean(clipT.mirror?.horizontal),
      flipV: Boolean(clipT.mirror?.vertical),
      clipPath: motion?.clipPath,
      grade: extractGradeUniforms(effectiveGrade),
      motion,
    };
  });

  visualLayers.sort((a, b) => a.zIndex - b.zIndex);

  const effectLayers: PlannedEffectLayer[] = clips
    .filter(
      (c) =>
        !c.disabled &&
        (c.type === "code" ||
          c.type === "shader" ||
          ((c.type === "effect" || c.type === "adjustment") && Boolean(c.effectConfig))) &&
        timeSec >= c.start &&
        timeSec < c.start + c.duration
    )
    .map((c) => {
      const localTime = Math.max(0, timeSec - c.start);
      const env = c.effectConfig ? computeEnvelope(c.effectConfig, localTime, c.duration) : 1;
      const amountNorm = c.effectConfig
        ? (Math.max(0, Math.min(100, c.effectConfig.amount ?? 100)) / 100) * env
        : 1;
      return {
        clip: c,
        localTime,
        amountNorm,
        zIndex: getTrackZIndex(c.trackId, trackOrderIds, 20),
      };
    });

  const textLayers = clips.filter(
    (c) =>
      !c.disabled &&
      (c.type === "text" || c.type === "caption" || Boolean(c.textOverlay?.text)) &&
      timeSec >= c.start &&
      timeSec < c.start + c.duration
  );

  return { timeSec, visualLayers, effectLayers, textLayers };
}

const UNIFIED_VERT = `#version 300 es
precision highp float;
in vec2 a_position;
out vec2 v_uv;
void main() {
  v_uv = vec2(a_position.x * 0.5 + 0.5, 1.0 - (a_position.y * 0.5 + 0.5));
  gl_Position = vec4(a_position, 0.0, 1.0);
}
`;

const UNIFIED_FRAG = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_tex;
uniform sampler2D u_mask;
uniform int u_hasMask;
uniform int u_maskMode; // 0=none, 1=cutout, 2=erase-subject
uniform vec2 u_stageSize;
uniform vec2 u_mediaSize;
uniform vec2 u_translate; // px
uniform vec2 u_scale;
uniform float u_rotationRad;
uniform vec4 u_crop; // left, top, right, bottom in 0..1
uniform vec2 u_flip; // 1 or -1
uniform float u_opacity;
uniform int u_clipMode; // 0=none, 1=circle, 2=inset
uniform vec4 u_clipParams; // circle: (cx, cy, r, 0) | inset: (top, right, bottom, left) in 0..1
uniform float u_brightness;
uniform float u_contrast;
uniform float u_saturation;
uniform float u_exposure;
uniform float u_temperature;
uniform float u_tint;
uniform float u_gamma;
out vec4 fragColor;

void main() {
  // Clip path evaluation in stage UV space (0..1)
  if (u_clipMode == 1) {
    vec2 aspect = vec2(u_stageSize.x / max(1.0, u_stageSize.y), 1.0);
    vec2 d = (v_uv - u_clipParams.xy) * aspect;
    float dist = length(d);
    if (dist > u_clipParams.z) discard;
  } else if (u_clipMode == 2) {
    if (v_uv.y < u_clipParams.x || v_uv.x > (1.0 - u_clipParams.y) ||
        v_uv.y > (1.0 - u_clipParams.z) || v_uv.x < u_clipParams.w) {
      discard;
    }
  }

  // Inverse transform from stage pixel to centered UV
  vec2 stagePx = v_uv * u_stageSize;
  vec2 centered = stagePx - (u_stageSize * 0.5) - u_translate;
  float c = cos(-u_rotationRad);
  float s = sin(-u_rotationRad);
  vec2 rot = vec2(centered.x * c - centered.y * s, centered.x * s + centered.y * c);
  vec2 unscaled = rot / max(abs(u_scale), vec2(0.0001)) * sign(u_scale);

  // Contain fit inside stage
  float stageAspect = u_stageSize.x / max(1.0, u_stageSize.y);
  float mediaAspect = u_mediaSize.x / max(1.0, u_mediaSize.y);
  vec2 drawSize = mediaAspect > stageAspect
    ? vec2(u_stageSize.x, u_stageSize.x / max(0.0001, mediaAspect))
    : vec2(u_stageSize.y * mediaAspect, u_stageSize.y);

  vec2 uv = (unscaled / max(drawSize, vec2(1.0))) + 0.5;
  if (u_flip.x < 0.0) uv.x = 1.0 - uv.x;
  if (u_flip.y < 0.0) uv.y = 1.0 - uv.y;

  if (uv.x < u_crop.x || uv.x > (1.0 - u_crop.z) || uv.y < u_crop.y || uv.y > (1.0 - u_crop.w)) {
    discard;
  }
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
    discard;
  }

  vec4 col = texture(u_tex, uv);

  // Color grading in linear-ish working pass
  col.rgb *= exp2(u_exposure);
  col.rgb *= u_brightness;
  col.rgb = (col.rgb - 0.5) * u_contrast + 0.5;
  float luma = dot(col.rgb, vec3(0.2126, 0.7152, 0.0722));
  col.rgb = mix(vec3(luma), col.rgb, u_saturation);
  col.r += u_temperature * 0.12;
  col.b -= u_temperature * 0.12;
  col.g += u_tint * 0.1;
  col.rgb = pow(max(col.rgb, vec3(0.0)), vec3(1.0 / max(0.1, u_gamma)));
  col.rgb = clamp(col.rgb, 0.0, 1.0);

  if (u_hasMask == 1) {
    float m = texture(u_mask, uv).a;
    if (u_maskMode == 1) col.a *= m;
    else if (u_maskMode == 2) col.a *= (1.0 - m);
  }

  col.a *= u_opacity;
  fragColor = col;
}
`;

export function parseClipPathForShader(clipPath?: string): {
  mode: number;
  params: [number, number, number, number];
} {
  if (!clipPath) return { mode: 0, params: [0, 0, 0, 0] };
  const circleMatch = clipPath.match(
    /circle\(\s*([\d.]+)%\s+at\s+([\d.]+)%\s+([\d.]+)%\s*\)/i
  );
  if (circleMatch) {
    return {
      mode: 1,
      params: [
        parseFloat(circleMatch[2]) / 100,
        parseFloat(circleMatch[3]) / 100,
        parseFloat(circleMatch[1]) / 100,
        0,
      ],
    };
  }
  const insetMatch = clipPath.match(
    /inset\(\s*([\d.]+)%\s+([\d.]+)%\s+([\d.]+)%\s+([\d.]+)%\s*\)/i
  );
  if (insetMatch) {
    return {
      mode: 2,
      params: [
        parseFloat(insetMatch[1]) / 100,
        parseFloat(insetMatch[2]) / 100,
        parseFloat(insetMatch[3]) / 100,
        parseFloat(insetMatch[4]) / 100,
      ],
    };
  }
  return { mode: 0, params: [0, 0, 0, 0] };
}

/**
 * Shared GPU compositor for WebGL2 canvas rendering & export.
 */
export class UnifiedWebGLCompositor {
  private glCanvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private tex: WebGLTexture | null = null;
  private maskTex: WebGLTexture | null = null;
  private effectCanvas: HTMLCanvasElement;
  private maskedEffectCanvas: HTMLCanvasElement;
  private textLayerCanvas: HTMLCanvasElement;
  private sceneCanvas: HTMLCanvasElement;

  constructor(width = 1280, height = 720) {
    this.glCanvas = document.createElement("canvas");
    this.glCanvas.width = width;
    this.glCanvas.height = height;
    this.effectCanvas = document.createElement("canvas");
    this.effectCanvas.width = width;
    this.effectCanvas.height = height;
    this.maskedEffectCanvas = document.createElement("canvas");
    this.maskedEffectCanvas.width = width;
    this.maskedEffectCanvas.height = height;
    this.textLayerCanvas = document.createElement("canvas");
    this.textLayerCanvas.width = width;
    this.textLayerCanvas.height = height;
    this.sceneCanvas = document.createElement("canvas");
    this.sceneCanvas.width = width;
    this.sceneCanvas.height = height;
    this.initGL();
  }

  private initGL() {
    const gl = this.glCanvas.getContext("webgl2", {
      alpha: true,
      premultipliedAlpha: false,
      preserveDrawingBuffer: true,
    });
    if (!gl) return;
    const compile = (type: number, src: string) => {
      const sh = gl.createShader(type);
      if (!sh) return null;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        gl.deleteShader(sh);
        return null;
      }
      return sh;
    };
    const vs = compile(gl.VERTEX_SHADER, UNIFIED_VERT);
    const fs = compile(gl.FRAGMENT_SHADER, UNIFIED_FRAG);
    if (!vs || !fs) return;
    const prog = gl.createProgram();
    if (!prog) return;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      gl.deleteProgram(prog);
      return;
    }

    const vao = gl.createVertexArray();
    const buf = gl.createBuffer();
    if (!vao || !buf) return;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );
    const loc = gl.getAttribLocation(prog, "a_position");
    if (loc >= 0) {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    }
    gl.bindVertexArray(null);

    this.gl = gl;
    this.program = prog;
    this.vao = vao;
    this.tex = gl.createTexture();
    this.maskTex = gl.createTexture();
  }

  public isWebGLReady(): boolean {
    return Boolean(this.gl && this.program && this.vao && this.tex);
  }

  /**
   * Composites `plan` onto `targetCanvas` using WebGL2 for visual layers +
   * GLSL effects and 2D context for text/captions.
   */
  public renderFrame(
    targetCanvas: HTMLCanvasElement,
    plan: UnifiedFramePlan,
    resolveMedia: (clipId: string) => HTMLVideoElement | HTMLImageElement | null,
    resolveMask?: (clipId: string) => HTMLCanvasElement | null,
    masks?: {
      effectMask?: HTMLCanvasElement | null;
      textInvertedMask?: HTMLCanvasElement | null;
    }
  ): void {
    const w = Math.max(1, targetCanvas.width);
    const h = Math.max(1, targetCanvas.height);
    const ctx2d = targetCanvas.getContext("2d");
    if (!ctx2d) return;

    ctx2d.fillStyle = "#090a0f";
    ctx2d.fillRect(0, 0, w, h);

    if (this.isWebGLReady() && this.gl && this.program && this.vao && this.tex) {
      if (this.glCanvas.width !== w || this.glCanvas.height !== h) {
        this.glCanvas.width = w;
        this.glCanvas.height = h;
      }
      const gl = this.gl;
      gl.viewport(0, 0, w, h);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(this.program);
      gl.bindVertexArray(this.vao);

      for (const layer of plan.visualLayers) {
        const media = resolveMedia(layer.clip.id);
        if (!media || !isTexImageReady(media)) continue;
        const mw =
          media instanceof HTMLVideoElement ? media.videoWidth : media.naturalWidth;
        const mh =
          media instanceof HTMLVideoElement ? media.videoHeight : media.naturalHeight;
        if (mw <= 0 || mh <= 0) continue;

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.tex);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, media);
        gl.uniform1i(gl.getUniformLocation(this.program, "u_tex"), 0);

        const maskEl = resolveMask?.(layer.clip.id) ?? null;
        const hasMask = Boolean(maskEl && maskEl.width > 0 && maskEl.height > 0 && this.maskTex);
        gl.uniform1i(gl.getUniformLocation(this.program, "u_hasMask"), hasMask ? 1 : 0);
        const maskMode =
          layer.clip.matte?.outputMode === "erase-subject" ? 2 : hasMask ? 1 : 0;
        gl.uniform1i(gl.getUniformLocation(this.program, "u_maskMode"), maskMode);
        if (hasMask && maskEl && this.maskTex) {
          gl.activeTexture(gl.TEXTURE1);
          gl.bindTexture(gl.TEXTURE_2D, this.maskTex);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, maskEl);
          gl.uniform1i(gl.getUniformLocation(this.program, "u_mask"), 1);
        }

        const parsedClip = parseClipPathForShader(layer.clipPath);
        const offsetPxX = (layer.motion?.offsetX ?? 0) * w;
        const offsetPxY = (layer.motion?.offsetY ?? 0) * h;

        gl.uniform2f(gl.getUniformLocation(this.program, "u_stageSize"), w, h);
        gl.uniform2f(gl.getUniformLocation(this.program, "u_mediaSize"), mw, mh);
        gl.uniform2f(
          gl.getUniformLocation(this.program, "u_translate"),
          layer.posX + offsetPxX,
          layer.posY + offsetPxY
        );
        gl.uniform2f(gl.getUniformLocation(this.program, "u_scale"), layer.scaleX, layer.scaleY);
        gl.uniform1f(
          gl.getUniformLocation(this.program, "u_rotationRad"),
          (layer.rotationDeg * Math.PI) / 180
        );
        gl.uniform4f(
          gl.getUniformLocation(this.program, "u_crop"),
          layer.crop.left / 100,
          layer.crop.top / 100,
          layer.crop.right / 100,
          layer.crop.bottom / 100
        );
        gl.uniform2f(
          gl.getUniformLocation(this.program, "u_flip"),
          layer.flipH ? -1 : 1,
          layer.flipV ? -1 : 1
        );
        gl.uniform1f(gl.getUniformLocation(this.program, "u_opacity"), layer.opacity);
        gl.uniform1i(gl.getUniformLocation(this.program, "u_clipMode"), parsedClip.mode);
        gl.uniform4f(
          gl.getUniformLocation(this.program, "u_clipParams"),
          parsedClip.params[0],
          parsedClip.params[1],
          parsedClip.params[2],
          parsedClip.params[3]
        );
        gl.uniform1f(gl.getUniformLocation(this.program, "u_brightness"), layer.grade.brightness);
        gl.uniform1f(gl.getUniformLocation(this.program, "u_contrast"), layer.grade.contrast);
        gl.uniform1f(gl.getUniformLocation(this.program, "u_saturation"), layer.grade.saturation);
        gl.uniform1f(gl.getUniformLocation(this.program, "u_exposure"), layer.grade.exposure);
        gl.uniform1f(
          gl.getUniformLocation(this.program, "u_temperature"),
          layer.grade.temperature
        );
        gl.uniform1f(gl.getUniformLocation(this.program, "u_tint"), layer.grade.tint);
        gl.uniform1f(gl.getUniformLocation(this.program, "u_gamma"), layer.grade.gamma);

        gl.drawArrays(gl.TRIANGLES, 0, 6);
      }

      gl.bindVertexArray(null);
      ctx2d.drawImage(this.glCanvas, 0, 0, w, h);
    }

    // Scene layers (motion-graphic / title / lower-third / callout scenes)
    for (const layer of plan.visualLayers) {
      if (layer.clip.type !== "scene" || !layer.clip.sceneConfig) continue;
      const config = layer.clip.sceneConfig;
      if (this.sceneCanvas.width !== w || this.sceneCanvas.height !== h) {
        this.sceneCanvas.width = w;
        this.sceneCanvas.height = h;
      }
      const localTime = Math.max(0, plan.timeSec - layer.clip.start);
      const all: ReturnType<typeof sceneBeatResolver.resolveBeat>[] = [];
      const byBlockId = new Map<string, ReturnType<typeof sceneBeatResolver.resolveBeat>[]>();
      for (const block of config.blocks) {
        const list: ReturnType<typeof sceneBeatResolver.resolveBeat>[] = [];
        for (const b of block.beats ?? []) {
          const atSec = sceneBeatResolver.resolveAnchorTimeSec(b, layer.clip.start, []);
          const elapsed = Math.max(0, localTime - atSec);
          const triggered = localTime >= atSec;
          const windowSec =
            typeof b.payload?.duration === "number" && b.payload.duration > 0
              ? b.payload.duration
              : 0.45;
          const resolved = {
            id: b.id,
            atSec,
            triggered,
            elapsed,
            progress: triggered ? Math.min(1, elapsed / windowSec) : 0,
            action: b.action,
            targetBlockId: b.targetBlockId ?? block.id,
            payload: b.payload,
          };
          list.push(resolved);
          all.push(resolved);
        }
        byBlockId.set(block.id, list);
      }
      const renderer = sceneRendererRegistry.resolve(config.renderer);
      renderer.render({
        canvas: this.sceneCanvas,
        width: w,
        height: h,
        localTime,
        duration: Math.max(0.01, layer.clip.duration),
        config,
        beats: { all, byBlockId },
        sourceElement: targetCanvas,
      });
      ctx2d.save();
      ctx2d.globalAlpha = layer.opacity;
      ctx2d.translate(w / 2 + layer.posX, h / 2 + layer.posY);
      ctx2d.rotate((layer.rotationDeg * Math.PI) / 180);
      ctx2d.scale(layer.scaleX * (layer.flipH ? -1 : 1), layer.scaleY * (layer.flipV ? -1 : 1));
      ctx2d.drawImage(this.sceneCanvas, -w / 2, -h / 2, w, h);
      ctx2d.restore();
    }

    // Effect & shader clips composited on top using targetCanvas as sourceElement
    for (const fx of plan.effectLayers) {
      const code = fx.clip.effectConfig?.code || fx.clip.shaderConfig?.fragmentSource || fx.clip.codeConfig?.code || "";
      const cssFilter =
        (fx.clip.type === "effect" || fx.clip.type === "adjustment") && fx.clip.effectConfig
          ? computeEffectClipCssFilter(
              fx.clip.effectConfig,
              computeEnvelope(fx.clip.effectConfig, fx.localTime, fx.clip.duration)
            )
          : "";
      const isGlsl = fx.clip.type === "shader" || isGlslShaderCode(code);
      if (!code.trim() && !cssFilter) continue;

      const scope = fx.clip.effectConfig?.applyTo ?? "all";
      const scopeMask =
        (scope === "subject" || scope === "background") && masks?.effectMask
          ? masks.effectMask
          : null;

      // For CSS-filter effects (e.g. Duotone, Golden Hour, Bleach Bypass) or scoped effects,
      // render into `maskedEffectCanvas` first so we never read & write `targetCanvas` simultaneously.
      const useOffscreen = Boolean(scopeMask || (!isGlsl && cssFilter));
      let drawTargetCtx: CanvasRenderingContext2D = ctx2d;
      if (useOffscreen) {
        if (this.maskedEffectCanvas.width !== w || this.maskedEffectCanvas.height !== h) {
          this.maskedEffectCanvas.width = w;
          this.maskedEffectCanvas.height = h;
        }
        const mCtx = this.maskedEffectCanvas.getContext("2d");
        if (mCtx) {
          mCtx.clearRect(0, 0, w, h);
          drawTargetCtx = mCtx;
        }
      }

      if (isGlsl) {
        const uniforms: Record<string, number> = {
          amount: fx.amountNorm,
          intensity: fx.amountNorm,
          strength: fx.amountNorm,
        };
        for (const [k, v] of Object.entries(fx.clip.effectConfig?.params ?? {})) {
          if (typeof v === "number" && Number.isFinite(v)) uniforms[k] = v;
          else if (typeof v === "boolean") uniforms[k] = v ? 1 : 0;
        }
        renderShaderToCanvas(this.effectCanvas, code || DEFAULT_FRAGMENT_SHADER, {
          time: fx.localTime,
          duration: fx.clip.duration,
          width: w,
          height: h,
          uniforms,
          sourceElement: targetCanvas,
        });
        drawTargetCtx.save();
        drawTargetCtx.globalAlpha = Math.max(0, Math.min(1, fx.amountNorm));
        drawTargetCtx.drawImage(this.effectCanvas, 0, 0, w, h);
        drawTargetCtx.restore();
      } else if (cssFilter) {
        drawTargetCtx.save();
        drawTargetCtx.globalAlpha = Math.max(0, Math.min(1, fx.amountNorm));
        drawTargetCtx.filter = cssFilter;
        drawTargetCtx.drawImage(targetCanvas, 0, 0, w, h);
        drawTargetCtx.filter = "none";
        drawTargetCtx.restore();
      } else {
        const { fn } = compileCodeClip(code);
        if (fn) {
          const dur = Math.max(0.001, fx.clip.duration);
          drawTargetCtx.save();
          drawTargetCtx.globalAlpha = Math.max(0, Math.min(1, fx.amountNorm));
          fn({
            ctx: drawTargetCtx,
            width: w,
            height: h,
            time: fx.localTime,
            duration: dur,
            progress: Math.min(1, Math.max(0, fx.localTime / dur)),
            params: (fx.clip.type === "code" ? fx.clip.codeConfig?.params : fx.clip.effectConfig?.params) ?? {},
          });
          drawTargetCtx.restore();
        }
      }

      if (useOffscreen && drawTargetCtx !== ctx2d) {
        if (scopeMask) {
          drawTargetCtx.save();
          drawTargetCtx.globalCompositeOperation =
            scope === "subject" ? "destination-in" : "destination-out";
          drawTargetCtx.drawImage(scopeMask, 0, 0, w, h);
          drawTargetCtx.restore();
        }
        ctx2d.drawImage(this.maskedEffectCanvas, 0, 0, w, h);
      }
    }

    // Text & caption overlays (with behindSubject occlusion when textInvertedMask is available)
    for (const txt of plan.textLayers) {
      if (!txt.textOverlay?.text) continue;
      const to = txt.textOverlay;
      const fontSize = Math.max(18, Math.round((to.fontSize || 42) * (h / 1080)));
      const posX = typeof to.x === "number" ? (to.x / 100) * w : w / 2;
      const posY =
        typeof to.y === "number"
          ? (to.y / 100) * h
          : to.position === "top-center"
            ? h * 0.18
            : to.position === "center"
              ? h * 0.5
              : h * 0.82;
      const weight = to.bold === false ? "400" : "600";
      const style = to.italic ? "italic " : "";
      const fontStr = `${style}${weight} ${fontSize}px ${to.fontFamily || "Inter, sans-serif"}`;
      const textOpacity = typeof to.opacity === "number" ? Math.max(0, Math.min(1, to.opacity)) : 1;

      const shouldOcclude = Boolean(to.behindSubject && masks?.textInvertedMask);
      if (this.textLayerCanvas.width !== w || this.textLayerCanvas.height !== h) {
        this.textLayerCanvas.width = w;
        this.textLayerCanvas.height = h;
      }
      const tCtx = shouldOcclude ? this.textLayerCanvas.getContext("2d") : ctx2d;
      if (!tCtx) continue;
      if (shouldOcclude) {
        tCtx.clearRect(0, 0, w, h);
      }

      tCtx.save();
      tCtx.globalAlpha = textOpacity;
      tCtx.font = fontStr;
      tCtx.textAlign = "center";
      tCtx.textBaseline = "middle";
      if (to.backgroundColor && to.backgroundColor !== "transparent") {
        const metrics = tCtx.measureText(to.text);
        const padX = fontSize * 0.45;
        const padY = fontSize * 0.25;
        tCtx.fillStyle = to.backgroundColor;
        tCtx.fillRect(
          posX - metrics.width / 2 - padX,
          posY - fontSize / 2 - padY,
          metrics.width + padX * 2,
          fontSize + padY * 2
        );
      }
      tCtx.fillStyle = to.color || "#ffffff";
      tCtx.fillText(to.text, posX, posY);
      tCtx.restore();

      if (shouldOcclude && masks?.textInvertedMask) {
        tCtx.save();
        tCtx.globalCompositeOperation = "destination-in";
        tCtx.drawImage(masks.textInvertedMask, 0, 0, w, h);
        tCtx.restore();
        ctx2d.drawImage(this.textLayerCanvas, 0, 0, w, h);
      }
    }
  }
}
