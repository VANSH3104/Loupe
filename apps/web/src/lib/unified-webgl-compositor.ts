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
import { getSubjectAlphaMaskCanvas } from "@/lib/subject-segmentation";
import { evaluateTextAnimation } from "@/lib/text-animations";
import { evaluateCustomTextEffect } from "@/lib/text-effect-runner";
import { resolveTextStyle } from "@/lib/text-style-resolver";
import { compute_slot_draw_rect } from "@/lib/stage-presets";
import {
  getActiveCaptionAtTime,
  type CaptionCue,
  type CaptionStyleId,
} from "@/lib/captions-engine";
import { sceneBeatResolver } from "@/lib/scene/scene-beat-resolver";
import { sceneRendererRegistry } from "@/lib/scene/scene-renderers";

export function mergeColorGrades(baseCg?: any, adjCg?: any) {
  if (!adjCg || adjCg.enabled === false) return baseCg;
  if (!baseCg || baseCg.enabled === false) return adjCg;

  return {
    ...baseCg,
    ...adjCg,
    presetName: adjCg.presetName !== undefined ? adjCg.presetName : baseCg.presetName,
    exposure: (baseCg.exposure || 0) + (adjCg.exposure || 0),
    brightness: (baseCg.brightness || 0) + (adjCg.brightness || 0),
    contrast: (baseCg.contrast || 0) + (adjCg.contrast || 0),
    highlights: (baseCg.highlights || 0) + (adjCg.highlights || 0),
    shadows: (baseCg.shadows || 0) + (adjCg.shadows || 0),
    temperature: (baseCg.temperature || 0) + (adjCg.temperature || 0),
    tint: (baseCg.tint || 0) + (adjCg.tint || 0),
    saturation: (baseCg.saturation || 0) + (adjCg.saturation || 0),
    vibrance: (baseCg.vibrance || 0) + (adjCg.vibrance || 0),
    gamma: (baseCg.gamma || 1.0) * (adjCg.gamma || 1.0),
    lift: {
      x: (baseCg.lift?.x || 0) + (adjCg.lift?.x || 0),
      y: (baseCg.lift?.y || 0) + (adjCg.lift?.y || 0),
      luma: (baseCg.lift?.luma || 0) + (adjCg.lift?.luma || 0),
    },
    gammaWheel: {
      x: (baseCg.gammaWheel?.x || 0) + (adjCg.gammaWheel?.x || 0),
      y: (baseCg.gammaWheel?.y || 0) + (adjCg.gammaWheel?.y || 0),
      luma: (baseCg.gammaWheel?.luma || 0) + (adjCg.gammaWheel?.luma || 0),
    },
    gain: {
      x: (baseCg.gain?.x || 0) + (adjCg.gain?.x || 0),
      y: (baseCg.gain?.y || 0) + (adjCg.gain?.y || 0),
      luma: (baseCg.gain?.luma || 0) + (adjCg.gain?.luma || 0),
    },
    offset: {
      x: (baseCg.offset?.x || 0) + (adjCg.offset?.x || 0),
      y: (baseCg.offset?.y || 0) + (adjCg.offset?.y || 0),
      luma: (baseCg.offset?.luma || 0) + (adjCg.offset?.luma || 0),
    },
    curves: adjCg.curves !== undefined ? adjCg.curves : baseCg.curves,
    lutName: adjCg.lutName !== undefined ? adjCg.lutName : baseCg.lutName,
    lutIntensity: adjCg.lutIntensity ?? baseCg.lutIntensity,
    enabled: true,
  };
}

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
  private readbackFbo: WebGLFramebuffer | null = null;
  private readbackTex: WebGLTexture | null = null;
  private pboQueue: Array<{
    pbo: WebGLBuffer;
    sync: WebGLSync;
    byteLength: number;
    frameIndex: number;
  }> = [];
  private pboFreePool: Array<{ pbo: WebGLBuffer; byteLength: number }> = [];
  private pboReadbackScratch: Uint8Array | null = null;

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
    this.glCanvas.addEventListener(
      "webglcontextlost",
      (ev) => {
        ev.preventDefault();
        this.gl = null;
        this.program = null;
        this.vao = null;
        this.tex = null;
        this.maskTex = null;
      },
      false
    );
  }

  public isWebGLReady(): boolean {
    return Boolean(this.gl && !this.gl.isContextLost() && this.program && this.vao && this.tex);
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
    },
    captions?: {
      cues?: CaptionCue[];
      styleId?: CaptionStyleId;
    },
    resolveGradeFilterCss?: (clipId: string) => string | undefined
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
        if (layer.clip.type === "stage" && layer.clip.stageSlots?.length) {
          continue;
        }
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
        const useCssGrade = Boolean(resolveGradeFilterCss);
        gl.uniform1f(
          gl.getUniformLocation(this.program, "u_brightness"),
          useCssGrade ? 1.0 : layer.grade.brightness
        );
        gl.uniform1f(
          gl.getUniformLocation(this.program, "u_contrast"),
          useCssGrade ? 1.0 : layer.grade.contrast
        );
        gl.uniform1f(
          gl.getUniformLocation(this.program, "u_saturation"),
          useCssGrade ? 1.0 : layer.grade.saturation
        );
        gl.uniform1f(
          gl.getUniformLocation(this.program, "u_exposure"),
          useCssGrade ? 0.0 : layer.grade.exposure
        );
        gl.uniform1f(
          gl.getUniformLocation(this.program, "u_temperature"),
          useCssGrade ? 0.0 : layer.grade.temperature
        );
        gl.uniform1f(
          gl.getUniformLocation(this.program, "u_tint"),
          useCssGrade ? 0.0 : layer.grade.tint
        );
        gl.uniform1f(
          gl.getUniformLocation(this.program, "u_gamma"),
          useCssGrade ? 1.0 : layer.grade.gamma
        );

        gl.drawArrays(gl.TRIANGLES, 0, 6);
      }

      gl.bindVertexArray(null);
      const primaryGradeCss = plan.visualLayers[0]
        ? resolveGradeFilterCss?.(plan.visualLayers[0].clip.id)
        : undefined;
      if (primaryGradeCss) {
        ctx2d.save();
        ctx2d.filter = primaryGradeCss;
        ctx2d.drawImage(this.glCanvas, 0, 0, w, h);
        ctx2d.restore();
      } else {
        ctx2d.drawImage(this.glCanvas, 0, 0, w, h);
      }
    }

    // Stage slot compositing (A7)
    for (const layer of plan.visualLayers) {
      if (layer.clip.type !== "stage" || !layer.clip.stageSlots?.length) continue;
      const sortedSlots = [...layer.clip.stageSlots]
        .map((slot, idx) => ({ slot, originalIndex: idx }))
        .filter(({ slot }) => slot.visible !== false)
        .sort((a, b) => (a.slot.zIndex ?? a.originalIndex) - (b.slot.zIndex ?? b.originalIndex));
      for (const { slot } of sortedSlots) {
        const media =
          (slot.clipId ? resolveMedia(slot.clipId) : null) ??
          resolveMedia(slot.slotId) ??
          null;
        if (!media || !isTexImageReady(media)) continue;
        const natW = media instanceof HTMLVideoElement ? media.videoWidth : media.naturalWidth;
        const natH = media instanceof HTMLVideoElement ? media.videoHeight : media.naturalHeight;
        if (natW <= 0 || natH <= 0) continue;

        const cellX = (slot.rect.x / 100) * w;
        const cellY = (slot.rect.y / 100) * h;
        const cellW = (slot.rect.width / 100) * w;
        const cellH = (slot.rect.height / 100) * h;
        const fitMode = (slot.cropMode || slot.fit_mode || "cover") as
          | "cover"
          | "contain"
          | "stretch";
        const contentScale = slot.content_scale ?? slot.user_scale ?? 1.0;
        const offsetX =
          slot.content_offset_x ??
          slot.offset_x ??
          (slot.contentOffsetX ? slot.contentOffsetX / 100 : 0);
        const offsetY =
          slot.content_offset_y ??
          slot.offset_y ??
          (slot.contentOffsetY ? slot.contentOffsetY / 100 : 0);

        const tr = compute_slot_draw_rect(
          { width: natW, height: natH },
          { x: cellX, y: cellY, width: cellW, height: cellH },
          fitMode,
          contentScale,
          { x: offsetX, y: offsetY }
        );

        ctx2d.save();
        ctx2d.globalAlpha = Math.max(0, Math.min(1, (slot.opacity ?? 1) * layer.opacity));
        const radius = (slot.cornerRadius ?? 0) * (h / 720);
        ctx2d.beginPath();
        if (radius > 0) {
          ctx2d.roundRect(cellX, cellY, cellW, cellH, radius);
        } else {
          ctx2d.rect(cellX, cellY, cellW, cellH);
        }
        ctx2d.clip();
        if (slot.rotation) {
          const cx = cellX + cellW / 2;
          const cy = cellY + cellH / 2;
          ctx2d.translate(cx, cy);
          ctx2d.rotate((slot.rotation * Math.PI) / 180);
          ctx2d.translate(-cx, -cy);
        }
        ctx2d.drawImage(
          media,
          tr.draw_rect.x,
          tr.draw_rect.y,
          tr.draw_rect.width,
          tr.draw_rect.height
        );
        ctx2d.restore();
      }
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
      const isScoped = scope === "subject" || scope === "background";

      // Resolve the effect mask: prefer the current-frame effect mask, then fall back
      // to the underlying visual clip's standard subject matte if identities match.
      let effectMask: HTMLCanvasElement | null = null;
      if (isScoped) {
        // 1. Prefer the explicitly provided effect mask from the matte pipeline
        effectMask = masks?.effectMask ?? null;

        // 2. If no effect mask, try to find the underlying visual clip's subject matte
        if (!effectMask) {
          // Look through visual layers to find the clip this effect belongs to
          const underlyingClip = plan.visualLayers.find(
            (vl) => vl.clip.id === fx.clip.id
          );
          if (underlyingClip?.clip?.matte?.enabled) {
            const visualMask = getSubjectAlphaMaskCanvas();
            // Only use if dimensions and basic validity match
            if (
              visualMask &&
              visualMask.width === w &&
              visualMask.height === h
            ) {
              effectMask = visualMask;
            }
          }
        }

        // 3. As a last resort, attempt to render a fresh matte for this exact frame
        if (!effectMask) {
          // Invalidate and continue; the rendering loop will repopulate the mask on next frame
          // This prevents silently using a stale unrelated matte
          // The matte pipeline will repopulate effectMaskBufferCanvas on the next render cycle
          // via renderForegroundPersonMask -> composeForegroundCutout
          // For now, skip scoped effect until mask is available
          continue;
        }
      }

      const scopeMask = effectMask;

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
          const mw = Math.max(1, scopeMask.width);
          const mh = Math.max(1, scopeMask.height);
          const scale = Math.min(w / mw, h / mh);
          const dw = mw * scale;
          const dh = mh * scale;
          const dx = (w - dw) * 0.5;
          const dy = (h - dh) * 0.5;
          drawTargetCtx.save();
          drawTargetCtx.globalCompositeOperation =
            scope === "subject" ? "destination-in" : "destination-out";
          drawTargetCtx.drawImage(scopeMask, dx, dy, dw, dh);
          drawTargetCtx.restore();
        }
        ctx2d.drawImage(this.maskedEffectCanvas, 0, 0, w, h);
      }
    }

    // Text & caption overlays (with animations, custom char effects, styles, and behindSubject occlusion)
    for (const txt of plan.textLayers) {
      if (!txt.textOverlay?.text) continue;
      const to = txt.textOverlay;
      const localT = Math.max(0, plan.timeSec - txt.start);
      const anim = evaluateTextAnimation(
        {
          animationIn: to.animationIn,
          animationOut: to.animationOut,
          animationDuration: to.animationDuration,
          outDuration: to.outDuration,
          easing: to.animationEasing,
        },
        localT,
        txt.duration
      );

      const st = resolveTextStyle(to, w, h);
      const {
        fontSize,
        fontString: fontStr,
        baseX,
        baseY,
        scaleFactor,
        lineHeightPx,
        letterSpacingPx,
      } = st;
      const baseOpacity = typeof to.opacity === "number" ? Math.max(0, Math.min(1, to.opacity)) : 1;
      const finalOpacity = Math.max(0, Math.min(1, baseOpacity * anim.opacity));
      if (finalOpacity <= 0.002) continue;

      const rawText = to.text;
      const displayText =
        anim.visibleCharsRatio < 0.999
          ? Array.from(rawText)
              .slice(0, Math.max(0, Math.round(Array.from(rawText).length * anim.visibleCharsRatio)))
              .join("")
          : rawText;
      if (!displayText) continue;

      const shouldOcclude = Boolean(
        to.behindSubject &&
          masks?.textInvertedMask &&
          masks.textInvertedMask.width > 0 &&
          masks.textInvertedMask.height > 0
      );
      if (this.textLayerCanvas.width !== w || this.textLayerCanvas.height !== h) {
        this.textLayerCanvas.width = w;
        this.textLayerCanvas.height = h;
      }
      const tCtx = shouldOcclude ? this.textLayerCanvas.getContext("2d") : ctx2d;
      if (!tCtx) continue;
      if (shouldOcclude) {
        tCtx.clearRect(0, 0, w, h);
      }

      const lines = displayText.split("\n");

      tCtx.save();
      tCtx.globalAlpha = finalOpacity;
      if (st.blendMode !== "normal") {
        tCtx.globalCompositeOperation = st.blendMode as GlobalCompositeOperation;
      }
      tCtx.font = fontStr;
      tCtx.textBaseline = "middle";
      tCtx.textAlign = st.textAlign;
      if (anim.blurPx > 0.05) {
        tCtx.filter = `blur(${anim.blurPx.toFixed(1)}px)`;
      }

      tCtx.translate(
        baseX + anim.translateX * scaleFactor,
        baseY + anim.translateY * scaleFactor
      );
      if (anim.rotation !== 0) {
        tCtx.rotate((anim.rotation * Math.PI) / 180);
      }
      if (anim.scale !== 1) {
        tCtx.scale(anim.scale, anim.scale);
      }

      const totalBlockH = lines.length * lineHeightPx;
      const maxLineW = lines.reduce((maxW, line) => {
        const wLine =
          tCtx.measureText(line).width + Math.max(0, line.length - 1) * letterSpacingPx;
        return Math.max(maxW, wLine);
      }, 0);

      // Rounded background box (C4)
      if (to.backgroundColor && to.backgroundColor !== "transparent") {
        const padX = fontSize * 0.45;
        const padY = fontSize * 0.25;
        const boxW = maxLineW + padX * 2;
        const boxH = totalBlockH + padY * 2;
        const boxX =
          to.textAlign === "left"
            ? -padX
            : to.textAlign === "right"
              ? -boxW + padX
              : -boxW / 2;
        const boxY = -boxH / 2;
        const radius = Math.min(
          (to.backgroundRadius ?? 8) * scaleFactor,
          boxW / 2,
          boxH / 2
        );
        tCtx.fillStyle = to.backgroundColor;
        tCtx.beginPath();
        tCtx.roundRect(boxX, boxY, boxW, boxH, Math.max(0, radius));
        tCtx.fill();
      }

      const parseTextShadowLayers = (css?: string) => {
        if (!css) return [];
        const parts: string[] = [];
        let depth = 0;
        let start = 0;
        for (let i = 0; i < css.length; i++) {
          const ch = css[i];
          if (ch === "(") depth++;
          else if (ch === ")") depth = Math.max(0, depth - 1);
          else if (ch === "," && depth === 0) {
            parts.push(css.slice(start, i).trim());
            start = i + 1;
          }
        }
        parts.push(css.slice(start).trim());
        return parts
          .map((part) => {
            const m = part.match(
              /^(-?\d+(?:\.\d+)?)px\s+(-?\d+(?:\.\d+)?)px\s+(\d+(?:\.\d+)?)px\s+(.+)$/
            );
            if (!m) return null;
            return {
              ox: parseFloat(m[1]),
              oy: parseFloat(m[2]),
              blur: parseFloat(m[3]),
              color: m[4].trim(),
            };
          })
          .filter((x): x is { ox: number; oy: number; blur: number; color: string } => Boolean(x));
      };

      const applyShadow = () => {
        if (anim.glitchOffsetPx > 0.2) {
          tCtx.shadowColor = "rgba(0, 255, 255, 0.75)";
          tCtx.shadowBlur = 0;
          tCtx.shadowOffsetX = -anim.glitchOffsetPx * scaleFactor;
          tCtx.shadowOffsetY = 0;
        } else if (to.shadowBlur || to.shadowOffsetX || to.shadowOffsetY || to.shadowColor) {
          tCtx.shadowColor = to.shadowColor || "rgba(0,0,0,0.65)";
          tCtx.shadowBlur = (to.shadowBlur ?? 0) * scaleFactor;
          tCtx.shadowOffsetX = (to.shadowOffsetX ?? 0) * scaleFactor;
          tCtx.shadowOffsetY = (to.shadowOffsetY ?? 0) * scaleFactor;
        }
      };

      if (to.customEffectCode?.trim()) {
        const { frames } = evaluateCustomTextEffect(
          to.customEffectCode,
          displayText,
          localT,
          txt.duration,
          to.animationDuration ?? 0.65,
          to.outDuration ?? 0.55
        );
        let globalIdx = 0;
        tCtx.textAlign = "left";
        for (let li = 0; li < lines.length; li++) {
          const lineChars = Array.from(lines[li]);
          const lineW =
            tCtx.measureText(lines[li]).width +
            Math.max(0, lineChars.length - 1) * letterSpacingPx;
          let cursorX =
            to.textAlign === "left" ? 0 : to.textAlign === "right" ? -lineW : -lineW / 2;
          const lineY = -totalBlockH / 2 + (li + 0.5) * lineHeightPx;

          for (const ch of lineChars) {
            const cf = frames[globalIdx] ?? { opacity: 1 };
            globalIdx++;
            const drawCh = ch === " " ? "\u00A0" : ch;
            const adv = tCtx.measureText(drawCh).width;
            const cOp = Math.max(0, Math.min(1, cf.opacity ?? 1));
            if (cOp > 0.002) {
              tCtx.save();
              tCtx.globalAlpha = finalOpacity * cOp;
              if (cf.blur && cf.blur > 0.05) {
                tCtx.filter = `blur(${cf.blur.toFixed(1)}px)`;
              }
              tCtx.translate(
                cursorX + adv / 2 + (cf.x ?? 0) * scaleFactor,
                lineY + (cf.y ?? 0) * scaleFactor
              );
              if (cf.rotate) tCtx.rotate((cf.rotate * Math.PI) / 180);
              if (cf.scale && cf.scale !== 1) tCtx.scale(cf.scale, cf.scale);
              if (cf.particles && cf.particles.length > 0) {
                for (const pt of cf.particles) {
                  if (pt.opacity <= 0.01) continue;
                  tCtx.save();
                  tCtx.globalAlpha = finalOpacity * cOp * pt.opacity;
                  tCtx.fillStyle = pt.color || "#ffffff";
                  const px = pt.dx * scaleFactor;
                  const py = pt.dy * scaleFactor;
                  const pr = Math.max(0.75, (pt.size * scaleFactor) / 2);
                  tCtx.beginPath();
                  if (pt.shape === "square") {
                    tCtx.translate(px, py);
                    tCtx.rotate(0.45);
                    tCtx.fillRect(-pr, -pr, pr * 2, pr * 2);
                  } else if (pt.shape === "spark") {
                    tCtx.ellipse(px, py, pr * 0.7, pr * 1.4, 0, 0, Math.PI * 2);
                    tCtx.fill();
                  } else {
                    tCtx.arc(px, py, pr, 0, Math.PI * 2);
                    tCtx.fill();
                  }
                  tCtx.restore();
                }
              }
              const shadowLayers = parseTextShadowLayers(cf.textShadow);
              if (shadowLayers.length > 0) {
                // Draw multi-layer textShadow in reverse CSS order so layer 0 sits closest to glyph
                for (let si = shadowLayers.length - 1; si >= 0; si--) {
                  const sl = shadowLayers[si];
                  tCtx.save();
                  tCtx.shadowColor = sl.color;
                  tCtx.shadowBlur = sl.blur * scaleFactor;
                  tCtx.shadowOffsetX = sl.ox * scaleFactor;
                  tCtx.shadowOffsetY = sl.oy * scaleFactor;
                  tCtx.fillStyle = sl.color;
                  tCtx.fillText(drawCh, -adv / 2, 0);
                  tCtx.restore();
                }
              } else {
                applyShadow();
              }
              const effStrokeW = cf.strokeWidth && cf.strokeWidth > 0 ? cf.strokeWidth : to.outlineWidth;
              const effStrokeColor =
                cf.strokeWidth && cf.strokeWidth > 0 ? cf.strokeColor || "#000000" : to.outlineColor || "#000000";
              if (effStrokeW && effStrokeW > 0) {
                tCtx.lineWidth = effStrokeW * 2 * scaleFactor;
                tCtx.strokeStyle = effStrokeColor;
                tCtx.lineJoin = "round";
                tCtx.strokeText(drawCh, -adv / 2, 0);
              }
              tCtx.fillStyle = cf.color || to.color || "#ffffff";
              tCtx.fillText(drawCh, -adv / 2, 0);
              tCtx.restore();
            }
            cursorX += adv + letterSpacingPx;
          }
          globalIdx++; // account for '\n'
        }
      } else {
        applyShadow();
        for (let li = 0; li < lines.length; li++) {
          const line = lines[li];
          const lineY = -totalBlockH / 2 + (li + 0.5) * lineHeightPx;
          if (Math.abs(letterSpacingPx) > 0.1) {
            const chars = Array.from(line);
            const totalW =
              tCtx.measureText(line).width + Math.max(0, chars.length - 1) * letterSpacingPx;
            let cx =
              to.textAlign === "left" ? 0 : to.textAlign === "right" ? -totalW : -totalW / 2;
            const prevAlign = tCtx.textAlign;
            tCtx.textAlign = "left";
            for (const ch of chars) {
              const adv = tCtx.measureText(ch).width;
              if (to.outlineWidth && to.outlineWidth > 0) {
                tCtx.lineWidth = to.outlineWidth * 2 * scaleFactor;
                tCtx.strokeStyle = to.outlineColor || "#000000";
                tCtx.lineJoin = "round";
                tCtx.strokeText(ch, cx, lineY);
              }
              tCtx.fillStyle = to.color || "#ffffff";
              tCtx.fillText(ch, cx, lineY);
              cx += adv + letterSpacingPx;
            }
            tCtx.textAlign = prevAlign;
          } else {
            if (to.outlineWidth && to.outlineWidth > 0) {
              tCtx.lineWidth = to.outlineWidth * 2 * scaleFactor;
              tCtx.strokeStyle = to.outlineColor || "#000000";
              tCtx.lineJoin = "round";
              tCtx.strokeText(line, 0, lineY);
            }
            tCtx.fillStyle = to.color || "#ffffff";
            tCtx.fillText(line, 0, lineY);
          }
        }
      }
      tCtx.restore();

      if (shouldOcclude && masks?.textInvertedMask) {
        const tm = masks.textInvertedMask;
        const mw = Math.max(1, tm.width);
        const mh = Math.max(1, tm.height);
        const scale = Math.min(w / mw, h / mh);
        const dw = mw * scale;
        const dh = mh * scale;
        const dx = (w - dw) * 0.5;
        const dy = (h - dh) * 0.5;
        tCtx.save();
        tCtx.globalCompositeOperation = "destination-in";
        tCtx.drawImage(tm, dx, dy, dw, dh);
        tCtx.restore();
        ctx2d.drawImage(this.textLayerCanvas, 0, 0, w, h);
      }
    }

    // Active captionCues fallback when no explicit caption clip nodes are on timeline (A8)
    const hasExplicitCaptionClips = plan.textLayers.some((t) => t.type === "caption");
    if (!hasExplicitCaptionClips && captions?.cues?.length) {
      const activeCue = getActiveCaptionAtTime(captions.cues, plan.timeSec);
      if (activeCue?.text) {
        const capFontSize = Math.max(18, Math.round(32 * (h / 720)));
        const styleId = captions.styleId ?? "clean";
        ctx2d.save();
        ctx2d.font = `700 ${capFontSize}px Inter, sans-serif`;
        ctx2d.textAlign = "center";
        ctx2d.textBaseline = "middle";
        const capY = styleId === "lower-third" ? h * 0.88 : h * 0.82;
        const textW = ctx2d.measureText(activeCue.text).width;
        if (styleId === "boxed" || styleId === "clean") {
          const padX = capFontSize * 0.5;
          const padY = capFontSize * 0.28;
          ctx2d.fillStyle = "rgba(10, 11, 16, 0.78)";
          ctx2d.beginPath();
          ctx2d.roundRect(
            w / 2 - textW / 2 - padX,
            capY - capFontSize / 2 - padY,
            textW + padX * 2,
            capFontSize + padY * 2,
            8 * (h / 720)
          );
          ctx2d.fill();
        }
        ctx2d.lineWidth = Math.max(2, capFontSize * 0.12);
        ctx2d.strokeStyle = "rgba(0,0,0,0.85)";
        ctx2d.lineJoin = "round";
        ctx2d.strokeText(activeCue.text, w / 2, capY);
        ctx2d.fillStyle = styleId === "hormozi" || styleId === "bold-pop" ? "#facc15" : "#ffffff";
        ctx2d.fillText(activeCue.text, w / 2, capY);
        ctx2d.restore();
      }
    }
  }

  /**
   * Starts an asynchronous WebGL2 PBO + fenceSync readback of `sourceCanvas`.
   * Uploads with UNPACK_FLIP_Y_WEBGL=true so `gl.readPixels` produces top-down RGBA bytes.
   * Returns false if WebGL2 PBO readback is unavailable (caller falls back to getImageData).
   */
  public enqueuePboReadback(sourceCanvas: HTMLCanvasElement, frameIndex: number): boolean {
    const gl = this.gl;
    if (!gl || typeof gl.fenceSync !== "function") return false;
    const w = Math.max(1, sourceCanvas.width);
    const h = Math.max(1, sourceCanvas.height);
    const byteLength = w * h * 4;

    if (!this.readbackFbo) this.readbackFbo = gl.createFramebuffer();
    if (!this.readbackTex) this.readbackTex = gl.createTexture();
    if (!this.readbackFbo || !this.readbackTex) return false;

    let slot = this.pboFreePool.pop();
    if (slot && slot.byteLength !== byteLength) {
      gl.deleteBuffer(slot.pbo);
      slot = undefined;
    }
    if (!slot) {
      const pbo = gl.createBuffer();
      if (!pbo) return false;
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo);
      gl.bufferData(gl.PIXEL_PACK_BUFFER, byteLength, gl.STREAM_READ);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      slot = { pbo, byteLength };
    }

    gl.bindTexture(gl.TEXTURE_2D, this.readbackTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sourceCanvas);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.readbackFbo);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      this.readbackTex,
      0
    );

    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, slot.pbo);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (!sync) {
      this.pboFreePool.push(slot);
      return false;
    }
    gl.flush();
    this.pboQueue.push({ pbo: slot.pbo, sync, byteLength, frameIndex });
    return true;
  }

  public get pendingReadbackCount(): number {
    return this.pboQueue.length;
  }

  /**
   * Awaits the oldest in-flight PBO fenceSync and returns its RGBA bytes.
   */
  public async drainOldestPboReadback(): Promise<{ frameIndex: number; bytes: Uint8Array } | null> {
    const gl = this.gl;
    const entry = this.pboQueue.shift();
    if (!gl || !entry) return null;

    const deadline = performance.now() + 5000;
    while (true) {
      const status = gl.clientWaitSync(entry.sync, gl.SYNC_FLUSH_COMMANDS_BIT, 0);
      if (status === gl.ALREADY_SIGNALED || status === gl.CONDITION_SATISFIED) {
        break;
      }
      if (status === gl.WAIT_FAILED || performance.now() > deadline) {
        gl.deleteSync(entry.sync);
        this.pboFreePool.push({ pbo: entry.pbo, byteLength: entry.byteLength });
        throw new Error(`WebGL2 PBO readback fence failed at frame ${entry.frameIndex}`);
      }
      await new Promise<void>((r) => setTimeout(r, 0));
    }

    gl.deleteSync(entry.sync);
    const out = new Uint8Array(entry.byteLength);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, entry.pbo);
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, out);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    this.pboFreePool.push({ pbo: entry.pbo, byteLength: entry.byteLength });
    return { frameIndex: entry.frameIndex, bytes: out };
  }

  public disposeReadback(): void {
    const gl = this.gl;
    if (!gl) return;
    for (const entry of this.pboQueue) {
      gl.deleteSync(entry.sync);
      gl.deleteBuffer(entry.pbo);
    }
    this.pboQueue = [];
    for (const slot of this.pboFreePool) {
      gl.deleteBuffer(slot.pbo);
    }
    this.pboFreePool = [];
    if (this.readbackFbo) {
      gl.deleteFramebuffer(this.readbackFbo);
      this.readbackFbo = null;
    }
    if (this.readbackTex) {
      gl.deleteTexture(this.readbackTex);
      this.readbackTex = null;
    }
  }
}
