import type { MatteParams } from "@/types/editor";
import { MatteEdgeRefiner } from "./edge-refiner";
import { DEFAULT_MATTE_PARAMS } from "./types";

const VERTEX_SHADER = `#version 300 es
precision highp float;
in vec2 a_position;
out vec2 v_uv;
void main() {
  // Flip Y so CanvasImageSource textures orient top-down
  v_uv = vec2(a_position.x * 0.5 + 0.5, 0.5 - a_position.y * 0.5);
  gl_Position = vec4(a_position, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER = `#version 300 es
precision highp float;

in vec2 v_uv;
uniform sampler2D u_source;
uniform sampler2D u_matte;
uniform sampler2D u_brush;
uniform int u_hasBrush;
uniform vec2 u_resolution;
uniform vec2 u_matteResolution;
uniform float u_edgeRefinement;
uniform float u_edgeFeather;
uniform float u_edgeShift;
uniform float u_spillRemoval;
uniform float u_matteStrength;
uniform float u_maskOpacity;
uniform int u_invertMask;

out vec4 fragColor;

float evalAlpha(float conf) {
  float center = 0.54 - u_edgeShift * 0.16;
  float halfW = 0.065 + u_edgeFeather * 0.24;
  float lo = clamp(center - halfW, 0.0, 0.98);
  float hi = max(lo + 0.02, clamp(center + halfW, 0.02, 1.0));
  float t = clamp((conf - lo) / (hi - lo), 0.0, 1.0);
  float s = t * t * (3.0 - 2.0 * t);
  return pow(s, 1.0 / (0.65 + u_matteStrength * 0.7));
}

void main() {
  vec4 src = texture(u_source, v_uv);
  vec2 mTexel = 1.0 / max(u_matteResolution, vec2(1.0));
  // 9-tap tent pre-filter eliminates blocky low-res MediaPipe confidence grid edges
  float c0 = texture(u_matte, v_uv).a;
  float cCard =
    texture(u_matte, v_uv + vec2(mTexel.x, 0.0)).a +
    texture(u_matte, v_uv - vec2(mTexel.x, 0.0)).a +
    texture(u_matte, v_uv + vec2(0.0, mTexel.y)).a +
    texture(u_matte, v_uv - vec2(0.0, mTexel.y)).a;
  float cDiag =
    texture(u_matte, v_uv + vec2(mTexel.x, mTexel.y)).a +
    texture(u_matte, v_uv + vec2(-mTexel.x, mTexel.y)).a +
    texture(u_matte, v_uv + vec2(mTexel.x, -mTexel.y)).a +
    texture(u_matte, v_uv + vec2(-mTexel.x, -mTexel.y)).a;
  float baseConf = c0 * 0.36 + cCard * 0.11 + cDiag * 0.05;

  // Multi-scale joint-bilateral guided upsampling snaps low-res matte to high-res RGB edges
  float refinedConf = baseConf;
  if (u_edgeRefinement > 0.01) {
    vec2 rgbTexel = 1.75 / max(u_resolution, vec2(1.0));
    vec2 matteTexel = 1.5 / max(u_matteResolution, vec2(1.0));
    vec2 texel = max(rgbTexel, matteTexel);
    float sumC = baseConf * 1.6;
    float sumW = 1.6;
    float invSigmaC2 = 1.0 / (0.012 + (1.0 - u_edgeRefinement) * 0.075);

    for (int dy = -1; dy <= 1; dy++) {
      for (int dx = -1; dx <= 1; dx++) {
        if (dx == 0 && dy == 0) continue;
        vec2 off = vec2(float(dx), float(dy)) * texel;
        vec3 nRgb = texture(u_source, v_uv + off).rgb;
        float nConf = texture(u_matte, v_uv + off).a;
        vec3 dRgb = nRgb - src.rgb;
        float spatialW = (dx == 0 || dy == 0) ? 1.0 : 0.707;
        float w = spatialW * exp(-dot(dRgb, dRgb) * invSigmaC2);
        sumC += nConf * w;
        sumW += w;
      }
    }
    // Fine high-res pass for hair, glasses & facial contours
    for (int dy = -1; dy <= 1; dy++) {
      for (int dx = -1; dx <= 1; dx++) {
        if (dx == 0 && dy == 0) continue;
        vec2 off = vec2(float(dx), float(dy)) * rgbTexel;
        vec3 nRgb = texture(u_source, v_uv + off).rgb;
        float nConf = texture(u_matte, v_uv + off).a;
        vec3 dRgb = nRgb - src.rgb;
        float w = 0.85 * exp(-dot(dRgb, dRgb) * invSigmaC2 * 1.8);
        sumC += nConf * w;
        sumW += w;
      }
    }
    refinedConf = mix(baseConf, sumC / sumW, u_edgeRefinement * 0.95);
  }

  // 8-neighbor smooth morphological Edge Shift: erode (< 0) or dilate (> 0) boundary cleanly
  if (abs(u_edgeShift) > 0.01) {
    vec2 shiftStep = max(2.0 / max(u_resolution, vec2(1.0)), 1.15 / max(u_matteResolution, vec2(1.0))) * (0.45 + abs(u_edgeShift) * 1.85);
    float n1 = texture(u_matte, v_uv + vec2(shiftStep.x, 0.0)).a;
    float n2 = texture(u_matte, v_uv - vec2(shiftStep.x, 0.0)).a;
    float n3 = texture(u_matte, v_uv + vec2(0.0, shiftStep.y)).a;
    float n4 = texture(u_matte, v_uv - vec2(0.0, shiftStep.y)).a;
    float d1 = texture(u_matte, v_uv + vec2(shiftStep.x, shiftStep.y)).a;
    float d2 = texture(u_matte, v_uv + vec2(-shiftStep.x, shiftStep.y)).a;
    float d3 = texture(u_matte, v_uv + vec2(shiftStep.x, -shiftStep.y)).a;
    float d4 = texture(u_matte, v_uv + vec2(-shiftStep.x, -shiftStep.y)).a;
    if (u_edgeShift < 0.0) {
      float minCard = min(min(n1, n2), min(n3, n4));
      float minDiag = min(min(d1, d2), min(d3, d4));
      float minN = mix(minCard, min(minCard, minDiag), 0.65);
      refinedConf = mix(refinedConf, min(refinedConf, minN), clamp(-u_edgeShift, 0.0, 1.0) * 0.88);
    } else {
      float maxCard = max(max(n1, n2), max(n3, n4));
      float maxDiag = max(max(d1, d2), max(d3, d4));
      float maxN = mix(maxCard, max(maxCard, maxDiag), 0.65);
      refinedConf = mix(refinedConf, max(refinedConf, maxN), clamp(u_edgeShift, 0.0, 1.0) * 0.88);
    }
  }

  // Optical Feather pre-softening across RGB/matte edge when u_edgeFeather > 0.15
  if (u_edgeFeather > 0.15) {
    vec2 fStep = max(2.5 / max(u_resolution, vec2(1.0)), 1.25 / max(u_matteResolution, vec2(1.0))) * (u_edgeFeather * 1.4);
    float fAvg =
      (texture(u_matte, v_uv + vec2(fStep.x, 0.0)).a +
       texture(u_matte, v_uv - vec2(fStep.x, 0.0)).a +
       texture(u_matte, v_uv + vec2(0.0, fStep.y)).a +
       texture(u_matte, v_uv - vec2(0.0, fStep.y)).a) * 0.25;
    refinedConf = mix(refinedConf, fAvg, clamp((u_edgeFeather - 0.15) * 0.65, 0.0, 0.55));
  }

  float alpha = evalAlpha(refinedConf);
  if (u_invertMask == 1) {
    alpha = 1.0 - alpha;
  }

  // Nondestructive brush layer: 0.5 = neutral, >0.5 = add, <0.5 = remove
  if (u_hasBrush == 1) {
    float b = texture(u_brush, v_uv).r;
    if (b > 0.505) {
      alpha = mix(alpha, 1.0, clamp((b - 0.5) * 2.0, 0.0, 1.0));
    } else if (b < 0.495) {
      alpha = mix(alpha, 0.0, clamp((0.5 - b) * 2.0, 0.0, 1.0));
    }
  }

  alpha *= u_maskOpacity;

  // Foreground color decontamination (removes green/dark/background halos on semi-transparent edges)
  vec3 fgColor = src.rgb;
  if (u_spillRemoval > 0.01 && alpha > 0.02 && alpha < 0.96) {
    vec2 stepUv = max(4.0 / max(u_resolution, vec2(1.0)), 0.75 / max(u_matteResolution, vec2(1.0)));
    vec3 accColor = vec3(0.0);
    float accW = 0.0;
    for (int dy = -1; dy <= 1; dy++) {
      for (int dx = -1; dx <= 1; dx++) {
        if (dx == 0 && dy == 0) continue;
        vec2 suv = v_uv + vec2(float(dx), float(dy)) * stepUv;
        float nA = evalAlpha(texture(u_matte, suv).a);
        if (nA > 0.78) {
          accColor += texture(u_source, suv).rgb * nA;
          accW += nA;
        }
      }
    }
    if (accW > 0.001) {
      vec3 interiorFg = accColor / accW;
      float decontamAmt = clamp((1.0 - alpha) * u_spillRemoval * 0.9, 0.0, 0.92);
      fgColor = mix(fgColor, interiorFg, decontamAmt);
    }
    // Suppress green/magenta chroma spill on fringe pixels
    float maxRB = max(fgColor.r, fgColor.b);
    if (fgColor.g > maxRB) {
      fgColor.g = mix(fgColor.g, maxRB, u_spillRemoval * 0.65 * (1.0 - alpha));
    }
  }

  fragColor = vec4(fgColor * alpha, alpha);
}
`;

interface WebGLMatteResources {
  gl: WebGL2RenderingContext;
  program: WebGLProgram;
  vao: WebGLVertexArrayObject;
  sourceTex: WebGLTexture;
  matteTex: WebGLTexture;
  brushTex: WebGLTexture;
  uniforms: Record<string, WebGLUniformLocation | null>;
}

/**
 * GPU-accelerated WebGL2 matte compositor with reusable textures/shaders and
 * automatic 2D-canvas fallback for headless/test environments.
 */
export class MatteRenderer {
  private readonly glCache = new WeakMap<HTMLCanvasElement, WebGLMatteResources | null>();
  private readonly edgeRefiner = new MatteEdgeRefiner();
  private scratchAlpha: Uint8Array | null = null;

  clear(canvas: HTMLCanvasElement): void {
    const existing = this.glCache.has(canvas)
      ? this.glCache.get(canvas)
      : this.getWebGLResources(canvas);
    if (existing) {
      const { gl } = existing;
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      return;
    }
    const ctx = canvas.getContext("2d");
    if (ctx && typeof ctx.clearRect === "function") {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  }

  render(
    source: CanvasImageSource,
    srcW: number,
    srcH: number,
    confidenceData: Float32Array | Uint8Array,
    mw: number,
    mh: number,
    maskCanvas: HTMLCanvasElement,
    targetCanvas: HTMLCanvasElement,
    params: MatteParams = DEFAULT_MATTE_PARAMS,
    brushCanvas: HTMLCanvasElement | null = null,
    invertMask = false
  ): boolean {
    if (srcW <= 0 || srcH <= 0 || mw <= 0 || mh <= 0) return false;

    if (targetCanvas.width !== srcW || targetCanvas.height !== srcH) {
      targetCanvas.width = srcW;
      targetCanvas.height = srcH;
    }
    if (maskCanvas.width !== mw || maskCanvas.height !== mh) {
      maskCanvas.width = mw;
      maskCanvas.height = mh;
    }

    const res = this.getWebGLResources(targetCanvas);
    if (res) {
      return this.renderWebGL(
        res,
        source,
        srcW,
        srcH,
        confidenceData,
        mw,
        mh,
        params,
        brushCanvas,
        invertMask
      );
    }

    return this.render2DFallback(
      source,
      srcW,
      srcH,
      confidenceData,
      mw,
      mh,
      maskCanvas,
      targetCanvas,
      params,
      brushCanvas,
      invertMask
    );
  }

  private renderWebGL(
    res: WebGLMatteResources,
    source: CanvasImageSource,
    srcW: number,
    srcH: number,
    confidenceData: Float32Array | Uint8Array,
    mw: number,
    mh: number,
    params: MatteParams,
    brushCanvas: HTMLCanvasElement | null,
    invertMask: boolean
  ): boolean {
    const { gl, program, vao, sourceTex, matteTex, brushTex, uniforms } = res;
    gl.viewport(0, 0, srcW, srcH);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(program);
    gl.bindVertexArray(vao);

    // Upload source frame
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, sourceTex);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      source as TexImageSource
    );
    gl.uniform1i(uniforms.u_source, 0);

    // Upload confidence matte into ALPHA channel (reusing scratch buffer)
    const len = Math.min(confidenceData.length, mw * mh);
    const needed = mw * mh;
    if (!this.scratchAlpha || this.scratchAlpha.length < needed) {
      this.scratchAlpha = new Uint8Array(needed);
    }
    const alphaBytes = this.scratchAlpha.subarray(0, needed);
    if (confidenceData instanceof Uint8Array) {
      alphaBytes.set(confidenceData.subarray(0, len));
    } else {
      for (let i = 0; i < len; i++) {
        const v = confidenceData[i];
        alphaBytes[i] = v <= 0 ? 0 : v >= 1 ? 255 : Math.round(v * 255);
      }
    }
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, matteTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.ALPHA, mw, mh, 0, gl.ALPHA, gl.UNSIGNED_BYTE, alphaBytes);
    gl.uniform1i(uniforms.u_matte, 1);

    // Upload optional brush layer
    if (brushCanvas) {
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, brushTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, brushCanvas);
      gl.uniform1i(uniforms.u_brush, 2);
      gl.uniform1i(uniforms.u_hasBrush, 1);
    } else {
      gl.uniform1i(uniforms.u_hasBrush, 0);
    }

    gl.uniform2f(uniforms.u_resolution, srcW, srcH);
    gl.uniform2f(uniforms.u_matteResolution, mw, mh);
    gl.uniform1f(uniforms.u_edgeRefinement, params.edgeRefinement);
    gl.uniform1f(uniforms.u_edgeFeather, params.edgeFeather);
    gl.uniform1f(uniforms.u_edgeShift, params.edgeShift);
    gl.uniform1f(uniforms.u_spillRemoval, params.spillRemoval);
    gl.uniform1f(uniforms.u_matteStrength, params.matteStrength);
    gl.uniform1f(uniforms.u_maskOpacity, params.maskOpacity);
    gl.uniform1i(uniforms.u_invertMask, invertMask ? 1 : 0);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
    return true;
  }

  private render2DFallback(
    source: CanvasImageSource,
    srcW: number,
    srcH: number,
    confidenceData: Float32Array | Uint8Array,
    mw: number,
    mh: number,
    maskCanvas: HTMLCanvasElement,
    targetCanvas: HTMLCanvasElement,
    params: MatteParams,
    brushCanvas: HTMLCanvasElement | null,
    invertMask: boolean
  ): boolean {
    const ctx = targetCanvas.getContext("2d");
    const maskCtx = maskCanvas.getContext("2d");
    if (!ctx || !maskCtx) return false;

    const imgData = maskCtx.createImageData(mw, mh);
    const px = imgData.data;
    const len = Math.min(confidenceData.length, mw * mh);

    for (let i = 0; i < len; i++) {
      const conf =
        confidenceData instanceof Uint8Array ? confidenceData[i] / 255 : confidenceData[i];
      const rawAlpha = this.edgeRefiner.confidenceToAlpha(conf, params);
      const alpha = invertMask ? 255 - rawAlpha : rawAlpha;
      const o = i * 4;
      px[o] = 255;
      px[o + 1] = 255;
      px[o + 2] = 255;
      px[o + 3] = alpha;
    }

    maskCtx.putImageData(imgData, 0, 0);
    if (brushCanvas && brushCanvas.width > 0 && brushCanvas.height > 0) {
      const scaledBrush = document.createElement("canvas");
      scaledBrush.width = mw;
      scaledBrush.height = mh;
      const sbCtx = scaledBrush.getContext("2d");
      if (sbCtx) {
        sbCtx.drawImage(brushCanvas, 0, 0, mw, mh);
        const bData = sbCtx.getImageData(0, 0, mw, mh).data;
        const mImg = maskCtx.getImageData(0, 0, mw, mh);
        const mData = mImg.data;
        const total = mw * mh;
        for (let i = 0; i < total; i++) {
          const p = i * 4;
          const b = bData[p] / 255;
          if (b > 0.505) {
            const t = Math.min(1, (b - 0.5) * 2);
            mData[p + 3] = Math.round(mData[p + 3] + (255 - mData[p + 3]) * t);
          } else if (b < 0.495) {
            const t = Math.min(1, (0.5 - b) * 2);
            mData[p + 3] = Math.round(mData[p + 3] * (1 - t));
          }
        }
        maskCtx.putImageData(mImg, 0, 0);
      }
    }
    ctx.clearRect(0, 0, srcW, srcH);
    ctx.globalCompositeOperation = "source-over";
    ctx.drawImage(source, 0, 0, srcW, srcH);
    ctx.globalCompositeOperation = "destination-in";
    ctx.drawImage(maskCanvas, 0, 0, srcW, srcH);
    ctx.globalCompositeOperation = "source-over";
    return true;
  }

  private getWebGLResources(canvas: HTMLCanvasElement): WebGLMatteResources | null {
    if (this.glCache.has(canvas)) {
      return this.glCache.get(canvas) ?? null;
    }
    try {
      const gl = canvas.getContext("webgl2", {
        alpha: true,
        premultipliedAlpha: true,
        antialias: false,
        preserveDrawingBuffer: true,
      }) as WebGL2RenderingContext | null;
      if (!gl || typeof gl.createProgram !== "function") {
        this.glCache.set(canvas, null);
        return null;
      }

      const vs = this.compile(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
      const fs = this.compile(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
      if (!vs || !fs) {
        this.glCache.set(canvas, null);
        return null;
      }

      const program = gl.createProgram()!;
      gl.attachShader(program, vs);
      gl.attachShader(program, fs);
      gl.linkProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        gl.deleteProgram(program);
        this.glCache.set(canvas, null);
        return null;
      }

      const vao = gl.createVertexArray()!;
      gl.bindVertexArray(vao);
      const buf = gl.createBuffer()!;
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(program, "a_position");
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      gl.bindVertexArray(null);

      const createTex = () => {
        const tex = gl.createTexture()!;
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        return tex;
      };

      const uniforms: Record<string, WebGLUniformLocation | null> = {};
      for (const name of [
        "u_source",
        "u_matte",
        "u_brush",
        "u_hasBrush",
        "u_resolution",
        "u_matteResolution",
        "u_edgeRefinement",
        "u_edgeFeather",
        "u_edgeShift",
        "u_spillRemoval",
        "u_matteStrength",
        "u_maskOpacity",
        "u_invertMask",
      ]) {
        uniforms[name] = gl.getUniformLocation(program, name);
      }

      const resources: WebGLMatteResources = {
        gl,
        program,
        vao,
        sourceTex: createTex(),
        matteTex: createTex(),
        brushTex: createTex(),
        uniforms,
      };
      this.glCache.set(canvas, resources);
      return resources;
    } catch {
      this.glCache.set(canvas, null);
      return null;
    }
  }

  private compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  }
}
