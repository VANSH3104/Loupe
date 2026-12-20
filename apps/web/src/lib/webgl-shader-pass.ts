/**
 * WebGL2 Fragment Shader Pass & Deterministic Code Clip Runner
 *
 * Renders GLSL ES 3.00 `<shader>` clips via WebGL2 and transpiles TypeScript/JS
 * `<code>` motion-graphic clips via Sucrase for deterministic 2D canvas playback.
 */

import { transform } from "sucrase";

export const DEFAULT_VERTEX_SHADER = `#version 300 es
precision highp float;
in vec2 a_position;
out vec2 v_uv;
out vec2 uv;
void main() {
  v_uv = a_position * 0.5 + 0.5;
  uv = v_uv;
  gl_Position = vec4(a_position, 0.0, 1.0);
}
`;

export const DEFAULT_FRAGMENT_SHADER = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform float u_time;
uniform float u_duration;
uniform float u_progress;
uniform vec2 u_resolution;
out vec4 fragColor;
void main() {
  vec2 uv = v_uv;
  float wave = 0.5 + 0.5 * sin(uv.x * 6.2831 + u_time * 2.0);
  fragColor = vec4(uv.x, wave * 0.6, uv.y, 0.85);
}
`;

export interface ShaderRenderParams {
  time: number;
  duration: number;
  width: number;
  height: number;
  uniforms?: Record<string, number | number[]>;
  sourceElement?: TexImageSource | null;
}

interface CachedProgram {
  program: WebGLProgram;
  vao: WebGLVertexArrayObject;
  texture: WebGLTexture | null;
  source: string;
}

const programCache = new WeakMap<WebGL2RenderingContext, CachedProgram>();

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): { shader: WebGLShader | null; error: string | null } {
  const shader = gl.createShader(type);
  if (!shader) return { shader: null, error: "Failed to create WebGLShader" };
  gl.shaderSource(shader, src);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader) || "Shader compile error";
    gl.deleteShader(shader);
    return { shader: null, error: info };
  }
  return { shader, error: null };
}

export function isGlslShaderCode(code?: string | null): boolean {
  if (!code || typeof code !== "string") return false;
  const t = code.trim();
  if (!t || (t.startsWith("//") && !t.includes("void main"))) return false;
  return (
    /void\s+main(Image)?\s*\(/.test(t) &&
    /(gl_FragColor|fragColor|u_texture|u_input|u_tex|iChannel0)/.test(t)
  );
}

export function normalizeFragmentShader(src: string, extraUniformNames: string[] = []): string {
  const trimmed = src.trim();
  if (!trimmed) return DEFAULT_FRAGMENT_SHADER;
  if (trimmed.startsWith("#version 300 es")) return trimmed;

  const isShadertoy = /void\s+mainImage\s*\(/.test(trimmed);
  const body = trimmed
    .replace(/#version\s+100\s*/g, "")
    .replace(/\bvarying\b/g, "in")
    .replace(/\btexture2D\s*\(/g, "texture(")
    .replace(/\bgl_FragColor\b/g, "fragColor");

  const hasFragColorOut = /\bout\s+vec4\s+fragColor\b/.test(body);
  const hasPrecision = /\bprecision\s+(highp|mediump|lowp)\s+float\s*;/.test(body);
  const hasVuv = /\bin\s+vec2\s+v_uv\b/.test(body);

  const hasDecl = (name: string) => new RegExp(`\\buniform\\s+[^;]*\\b${name}\\b`).test(body);
  const usesIdent = (name: string) => new RegExp(`\\b${name}\\b`).test(body);

  const headerLines = [
    "#version 300 es",
    hasPrecision ? "" : "precision highp float;",
    hasVuv ? "" : "in vec2 v_uv;",
    hasFragColorOut ? "" : "out vec4 fragColor;",
  ];

  if ((isShadertoy && !/\biTime\b/.test(body)) || (usesIdent("u_time") && !hasDecl("u_time"))) {
    headerLines.push("uniform float u_time;");
  }
  if ((isShadertoy && !/\biResolution\b/.test(body)) || (usesIdent("u_resolution") && !hasDecl("u_resolution"))) {
    headerLines.push("uniform vec2 u_resolution;");
  }
  for (const scalar of ["u_duration", "u_progress", "u_hasInput", "u_amount", "u_intensity", "u_strength"]) {
    if (usesIdent(scalar) && !hasDecl(scalar)) {
      headerLines.push(`uniform float ${scalar};`);
    }
  }
  for (const sampler of ["u_input", "u_texture", "u_tex", "iChannel0"]) {
    if (usesIdent(sampler) && !hasDecl(sampler)) {
      headerLines.push(`uniform sampler2D ${sampler};`);
    }
  }
  for (const rawKey of extraUniformNames) {
    const snake = rawKey.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`);
    const uName = snake.startsWith("u_") ? snake : `u_${snake}`;
    const usesPrefixed = usesIdent(uName);
    if (usesPrefixed && !hasDecl(uName)) {
      headerLines.push(`uniform float ${uName};`);
    } else if (!usesPrefixed && rawKey !== uName && usesIdent(rawKey) && !hasDecl(rawKey)) {
      headerLines.push(`uniform float ${rawKey};`);
    }
  }

  const header = headerLines.filter(Boolean).join("\n");

  if (isShadertoy && !/void\s+main\s*\(/.test(body)) {
    return `${header}\n${body}\nvoid main() {\n  mainImage(fragColor, v_uv * max(u_resolution, vec2(1.0)));\n}\n`;
  }

  return `${header}\n${body}`;
}

function getOrBuildProgram(
  gl: WebGL2RenderingContext,
  fragmentSource: string,
  extraUniformNames: string[] = []
): { cached: CachedProgram | null; error: string | null } {
  const normalized = normalizeFragmentShader(fragmentSource, extraUniformNames);
  const existing = programCache.get(gl);
  if (existing && existing.source === normalized) {
    return { cached: existing, error: null };
  }

  const vert = compileShader(gl, gl.VERTEX_SHADER, DEFAULT_VERTEX_SHADER);
  if (!vert.shader) return { cached: null, error: vert.error };
  const frag = compileShader(gl, gl.FRAGMENT_SHADER, normalized);
  if (!frag.shader) {
    gl.deleteShader(vert.shader);
    return { cached: null, error: frag.error };
  }

  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vert.shader);
    gl.deleteShader(frag.shader);
    return { cached: null, error: "Failed to create WebGLProgram" };
  }
  gl.attachShader(program, vert.shader);
  gl.attachShader(program, frag.shader);
  gl.linkProgram(program);
  gl.deleteShader(vert.shader);
  gl.deleteShader(frag.shader);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(program) || "Program link error";
    gl.deleteProgram(program);
    return { cached: null, error: info };
  }

  const vao = gl.createVertexArray();
  const buf = gl.createBuffer();
  if (!vao || !buf) {
    gl.deleteProgram(program);
    return { cached: null, error: "Failed to allocate WebGL2 quad" };
  }

  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
    gl.STATIC_DRAW
  );
  const loc = gl.getAttribLocation(program, "a_position");
  if (loc >= 0) {
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  }
  gl.bindVertexArray(null);

  if (existing) {
    gl.deleteProgram(existing.program);
    gl.deleteVertexArray(existing.vao);
    if (existing.texture) gl.deleteTexture(existing.texture);
  }

  const texture = gl.createTexture();
  const cached: CachedProgram = { program, vao, texture, source: normalized };
  programCache.set(gl, cached);
  return { cached, error: null };
}

export function isTexImageReady(source?: TexImageSource | null): source is TexImageSource {
  if (!source) return false;
  if (typeof HTMLVideoElement !== "undefined" && source instanceof HTMLVideoElement) {
    return source.readyState >= 2 && source.videoWidth > 0 && source.videoHeight > 0;
  }
  if (typeof HTMLImageElement !== "undefined" && source instanceof HTMLImageElement) {
    return source.complete && source.naturalWidth > 0 && source.naturalHeight > 0;
  }
  if (typeof HTMLCanvasElement !== "undefined" && source instanceof HTMLCanvasElement) {
    return source.width > 0 && source.height > 0;
  }
  return true;
}

export function renderShaderToCanvas(
  canvas: HTMLCanvasElement,
  fragmentSource: string,
  params: ShaderRenderParams
): { ok: boolean; error?: string } {
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    premultipliedAlpha: false,
    preserveDrawingBuffer: true,
  });
  if (!gl) return { ok: false, error: "WebGL2 not supported" };

  const extraUniforms = params.uniforms ? Object.keys(params.uniforms) : [];
  const { cached, error } = getOrBuildProgram(
    gl,
    fragmentSource || DEFAULT_FRAGMENT_SHADER,
    extraUniforms
  );
  if (!cached) return { ok: false, error: error ?? "Shader compilation failed" };

  if (canvas.width !== params.width || canvas.height !== params.height) {
    canvas.width = Math.max(1, Math.round(params.width));
    canvas.height = Math.max(1, Math.round(params.height));
  }

  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);

  gl.useProgram(cached.program);
  gl.bindVertexArray(cached.vao);

  const dur = Math.max(0.001, params.duration);
  const progress = Math.min(1, Math.max(0, params.time / dur));

  const set1f = (name: string, val: number) => {
    const loc = gl.getUniformLocation(cached.program, name);
    if (loc) gl.uniform1f(loc, val);
  };
  set1f("u_time", params.time);
  set1f("u_duration", dur);
  set1f("u_progress", progress);

  const resLoc = gl.getUniformLocation(cached.program, "u_resolution");
  if (resLoc) gl.uniform2f(resLoc, canvas.width, canvas.height);

  if (isTexImageReady(params.sourceElement) && cached.texture) {
    try {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, cached.texture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, params.sourceElement);
      for (const samplerName of ["u_input", "u_texture", "u_tex", "iChannel0", "u_textures[0]"]) {
        const texLoc = gl.getUniformLocation(cached.program, samplerName);
        if (texLoc) gl.uniform1i(texLoc, 0);
      }
      set1f("u_hasInput", 1.0);
    } catch {
      set1f("u_hasInput", 0.0);
    }
  } else {
    set1f("u_hasInput", 0.0);
  }

  if (params.uniforms) {
    for (const [key, val] of Object.entries(params.uniforms)) {
      const snake = key.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`);
      const candidates = key.startsWith("u_") ? [key] : [key, `u_${key}`, `u_${snake}`];
      for (const name of candidates) {
        const loc = gl.getUniformLocation(cached.program, name);
        if (!loc) continue;
        if (typeof val === "number") gl.uniform1f(loc, val);
        else if (val.length === 2) gl.uniform2f(loc, val[0], val[1]);
        else if (val.length === 3) gl.uniform3f(loc, val[0], val[1], val[2]);
        else if (val.length === 4) gl.uniform4f(loc, val[0], val[1], val[2], val[3]);
      }
    }
  }

  gl.drawArrays(gl.TRIANGLES, 0, 6);
  gl.bindVertexArray(null);
  return { ok: true };
}

export interface CodeDrawContext {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  time: number;
  duration: number;
  progress: number;
  params: Record<string, number | string | boolean>;
}

export type CompiledCodeDrawFn = (state: CodeDrawContext) => void;
const codeCache = new Map<string, { fn: CompiledCodeDrawFn | null; error: string | null }>();

export function compileCodeClip(source: string): { fn: CompiledCodeDrawFn | null; error: string | null } {
  const existing = codeCache.get(source);
  if (existing) return existing;
  try {
    const transformed = transform(source, { transforms: ["typescript", "jsx"] }).code;
    const factory = new Function(
      `${transformed}
      if (typeof draw === "function") return draw;
      if (typeof render === "function") return render;
      return null;`
    );
    const fn = factory() as CompiledCodeDrawFn | null;
    if (typeof fn !== "function") {
      const res = { fn: null, error: "Code clip must define a `draw(state)` or `render(state)` function." };
      codeCache.set(source, res);
      return res;
    }
    const res = { fn, error: null };
    codeCache.set(source, res);
    return res;
  } catch (err) {
    const res = { fn: null, error: err instanceof Error ? err.message : String(err) };
    codeCache.set(source, res);
    return res;
  }
}
