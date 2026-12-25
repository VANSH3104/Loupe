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
  /** Subject matte in output space, bound to `u_mask` (alpha = subject). */
  maskElement?: TexImageSource | null;
}

interface CachedProgram {
  program: WebGLProgram;
  vao: WebGLVertexArrayObject;
  buffer: WebGLBuffer;
  texture: WebGLTexture | null;
  texWidth: number;
  texHeight: number;
  maskTexture: WebGLTexture | null;
  maskTexWidth: number;
  maskTexHeight: number;
  usesMask: boolean;
  source: string;
  /** Uniform locations resolved once per program; `null` records "not present". */
  locations: Map<string, WebGLUniformLocation | null>;
}

const EMPTY_MASK_PIXEL = new Uint8Array([0, 0, 0, 0]);
const NORMALIZED_SHADER_CACHE_LIMIT = 128;
const normalizedShaderCache = new Map<string, string>();

/** Max compiled programs kept per WebGL2 context before least-recently-used eviction. */
export const SHADER_PROGRAM_CACHE_LIMIT = 16;
/** Max compiled code clips kept before least-recently-used eviction. */
export const CODE_CLIP_CACHE_LIMIT = 64;

/**
 * Per-context LRU of programs keyed by normalized fragment source. A Map keeps
 * insertion order, so re-inserting on hit moves an entry to the young end.
 */
const programCache = new WeakMap<WebGL2RenderingContext, Map<string, CachedProgram>>();

function releaseProgram(gl: WebGL2RenderingContext, entry: CachedProgram): void {
  gl.deleteProgram(entry.program);
  gl.deleteVertexArray(entry.vao);
  gl.deleteBuffer(entry.buffer);
  if (entry.texture) gl.deleteTexture(entry.texture);
  if (entry.maskTexture) gl.deleteTexture(entry.maskTexture);
  entry.locations.clear();
}

function getProgramLru(gl: WebGL2RenderingContext): Map<string, CachedProgram> {
  let lru = programCache.get(gl);
  if (!lru) {
    lru = new Map();
    programCache.set(gl, lru);
  }
  return lru;
}

function uniformLocation(
  gl: WebGL2RenderingContext,
  cached: CachedProgram,
  name: string
): WebGLUniformLocation | null {
  if (cached.locations.has(name)) return cached.locations.get(name) ?? null;
  const loc = gl.getUniformLocation(cached.program, name);
  cached.locations.set(name, loc);
  return loc;
}

/** Number of programs currently cached for `gl` (for diagnostics and tests). */
export function getCachedProgramCount(gl: WebGL2RenderingContext): number {
  return programCache.get(gl)?.size ?? 0;
}

/** Deletes every cached program, VAO, buffer and texture created for `gl`. */
export function disposeShaderPassContext(gl: WebGL2RenderingContext): void {
  const lru = programCache.get(gl);
  if (!lru) return;
  if (!gl.isContextLost?.()) {
    for (const entry of lru.values()) releaseProgram(gl, entry);
  }
  lru.clear();
  programCache.delete(gl);
}

/**
 * Releases the GL resources `renderShaderToCanvas` allocated on `canvas`.
 * Does not create a context if the canvas never had one.
 */
export function disposeShaderCanvas(
  canvas: HTMLCanvasElement,
  options: { loseContext?: boolean } = {}
): void {
  const gl = contextByCanvas.get(canvas);
  if (!gl) return;
  disposeShaderPassContext(gl);
  // Only for canvases being thrown away: browsers cap live WebGL contexts.
  if (options.loseContext) gl.getExtension?.("WEBGL_lose_context")?.loseContext();
  contextByCanvas.delete(canvas);
}

const contextByCanvas = new WeakMap<HTMLCanvasElement, WebGL2RenderingContext>();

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
  const cacheKey = extraUniformNames.length === 0 ? src : `${src}\0${extraUniformNames.join("\0")}`;
  const cached = normalizedShaderCache.get(cacheKey);
  if (cached !== undefined) return cached;

  const normalized = computeNormalizedFragmentShader(src, extraUniformNames);
  if (normalizedShaderCache.size >= NORMALIZED_SHADER_CACHE_LIMIT) {
    const oldestKey = normalizedShaderCache.keys().next().value;
    if (oldestKey !== undefined) normalizedShaderCache.delete(oldestKey);
  }
  normalizedShaderCache.set(cacheKey, normalized);
  return normalized;
}

function computeNormalizedFragmentShader(src: string, extraUniformNames: string[] = []): string {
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
  for (const sampler of ["u_input", "u_texture", "u_tex", "iChannel0", "u_mask"]) {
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
  const lru = getProgramLru(gl);
  const existing = lru.get(normalized);
  if (existing) {
    lru.delete(normalized);
    lru.set(normalized, existing);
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
    if (vao) gl.deleteVertexArray(vao);
    if (buf) gl.deleteBuffer(buf);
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

  while (lru.size >= SHADER_PROGRAM_CACHE_LIMIT) {
    const oldestKey = lru.keys().next().value;
    if (oldestKey === undefined) break;
    const oldest = lru.get(oldestKey);
    lru.delete(oldestKey);
    if (oldest) releaseProgram(gl, oldest);
  }

  const texture = createConfiguredTexture(gl);
  const maskTexture = createConfiguredTexture(gl);
  const cached: CachedProgram = {
    program,
    vao,
    buffer: buf,
    texture,
    texWidth: 0,
    texHeight: 0,
    maskTexture,
    maskTexWidth: 0,
    maskTexHeight: 0,
    usesMask: /\bu_mask\b/.test(normalized),
    source: normalized,
    locations: new Map(),
  };
  lru.set(normalized, cached);
  return { cached, error: null };
}

function createConfiguredTexture(gl: WebGL2RenderingContext): WebGLTexture | null {
  const tex = gl.createTexture();
  if (!tex) return null;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  return tex;
}

function getTexImageDimensions(source: TexImageSource): [number, number] | null {
  if (typeof HTMLVideoElement !== "undefined" && source instanceof HTMLVideoElement) {
    return source.videoWidth > 0 && source.videoHeight > 0 ? [source.videoWidth, source.videoHeight] : null;
  }
  if (typeof HTMLImageElement !== "undefined" && source instanceof HTMLImageElement) {
    return source.naturalWidth > 0 && source.naturalHeight > 0 ? [source.naturalWidth, source.naturalHeight] : null;
  }
  if (typeof VideoFrame !== "undefined" && source instanceof VideoFrame) {
    return source.displayWidth > 0 && source.displayHeight > 0 ? [source.displayWidth, source.displayHeight] : null;
  }
  const sized = source as { width?: number; height?: number };
  if (typeof sized.width === "number" && typeof sized.height === "number" && sized.width > 0 && sized.height > 0) {
    return [sized.width, sized.height];
  }
  return null;
}

function uploadTextureSource(
  gl: WebGL2RenderingContext,
  source: TexImageSource,
  prevWidth: number,
  prevHeight: number
): [number, number] {
  const dims = getTexImageDimensions(source);
  if (dims && dims[0] === prevWidth && dims[1] === prevHeight && typeof gl.texSubImage2D === "function") {
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, source);
    return dims;
  }
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  return dims ?? [0, 0];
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
): { ok: boolean; error?: string; inputError?: string } {
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    premultipliedAlpha: false,
    preserveDrawingBuffer: true,
  });
  if (!gl) return { ok: false, error: "WebGL2 not supported" };
  if (gl.isContextLost?.()) {
    programCache.delete(gl);
    return { ok: false, error: "WebGL2 context lost" };
  }
  contextByCanvas.set(canvas, gl);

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
    const loc = uniformLocation(gl, cached, name);
    if (loc) gl.uniform1f(loc, val);
  };
  set1f("u_time", params.time);
  set1f("u_duration", dur);
  set1f("u_progress", progress);

  const resLoc = uniformLocation(gl, cached, "u_resolution");
  if (resLoc) gl.uniform2f(resLoc, canvas.width, canvas.height);

  let inputError: string | undefined;
  if (isTexImageReady(params.sourceElement) && cached.texture) {
    try {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, cached.texture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      const [w, h] = uploadTextureSource(gl, params.sourceElement, cached.texWidth, cached.texHeight);
      cached.texWidth = w;
      cached.texHeight = h;
      for (const samplerName of ["u_input", "u_texture", "u_tex", "iChannel0", "u_textures[0]"]) {
        const texLoc = uniformLocation(gl, cached, samplerName);
        if (texLoc) gl.uniform1i(texLoc, 0);
      }
      set1f("u_hasInput", 1.0);
    } catch (err) {
      // Tainted (cross-origin) sources throw SecurityError on upload. Render the
      // shader without input and report why, so callers can surface it.
      inputError = err instanceof Error ? err.message : String(err);
      set1f("u_hasInput", 0.0);
    }
  } else {
    set1f("u_hasInput", 0.0);
  }

  const maskLoc = cached.usesMask ? uniformLocation(gl, cached, "u_mask") : null;
  const hasMask = Boolean(maskLoc && isTexImageReady(params.maskElement) && cached.maskTexture);
  set1f("u_hasMask", hasMask ? 1 : 0);
  if (maskLoc) {
    // Always point u_mask at unit 1 so it never aliases the input on unit 0.
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, cached.maskTexture);
    if (hasMask && params.maskElement) {
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      const [mw, mh] = uploadTextureSource(gl, params.maskElement, cached.maskTexWidth, cached.maskTexHeight);
      cached.maskTexWidth = mw;
      cached.maskTexHeight = mh;
    } else if (cached.maskTexWidth !== 1 || cached.maskTexHeight !== 1) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, EMPTY_MASK_PIXEL);
      cached.maskTexWidth = 1;
      cached.maskTexHeight = 1;
    }
    gl.uniform1i(maskLoc, 1);
    gl.activeTexture(gl.TEXTURE0);
  }

  if (params.uniforms) {
    for (const [key, val] of Object.entries(params.uniforms)) {
      const snake = key.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`);
      const candidates = key.startsWith("u_") ? [key] : [key, `u_${key}`, `u_${snake}`];
      for (const name of candidates) {
        const loc = uniformLocation(gl, cached, name);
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
  return inputError ? { ok: true, inputError } : { ok: true };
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
type CompiledCodeClip = { fn: CompiledCodeDrawFn | null; error: string | null };
const codeCache = new Map<string, CompiledCodeClip>();

function rememberCodeClip(source: string, res: CompiledCodeClip): CompiledCodeClip {
  codeCache.delete(source);
  codeCache.set(source, res);
  while (codeCache.size > CODE_CLIP_CACHE_LIMIT) {
    const oldestKey = codeCache.keys().next().value;
    if (oldestKey === undefined) break;
    codeCache.delete(oldestKey);
  }
  return res;
}

export function getCodeClipCacheSize(): number {
  return codeCache.size;
}

export function compileCodeClip(source: string): CompiledCodeClip {
  const existing = codeCache.get(source);
  if (existing) return rememberCodeClip(source, existing);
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
      return rememberCodeClip(source, res);
    }
    const res = { fn, error: null };
    return rememberCodeClip(source, res);
  } catch (err) {
    const res = { fn: null, error: err instanceof Error ? err.message : String(err) };
    return rememberCodeClip(source, res);
  }
}
