/**
 * Dual-clip GLSL transitions, shared by preview and export.
 *
 * Contract (gl-transitions style): a body defines `vec4 transition(vec2 uv)`
 * (uv origin bottom-left) and may call `getFromColor(uv)` / `getToColor(uv)`
 * and read `progress` (0..1), `ratio` (width / height) and `u_resolution`.
 * The wrapper declares `u_from`, `u_to`, `u_progress`, `ratio`, `u_resolution`.
 * Colours are premultiplied. progress 0 must be exactly `from`, 1 exactly `to`.
 */
import type { GlTransitionId } from "@/types/editor";

export interface GlTransition {
  id: GlTransitionId;
  name: string;
  body: string;
}

export const GL_TRANSITIONS: readonly GlTransition[] = [
  {
    id: "dissolve",
    name: "Grain Dissolve",
    body: `
float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
vec4 transition(vec2 uv) {
  float k = clamp(u_intensity, 0.25, 2.5);
  float n = hash(floor(uv * vec2(ratio, 1.0) * (180.0 / sqrt(k))));
  float edge = 0.1 / k;
  float t = smoothstep(n - edge, n + edge, progress * (1.0 + 2.0 * edge) - edge);
  return mix(getFromColor(uv), getToColor(uv), t);
}`,
  },
  {
    id: "wipe",
    name: "Soft Wipe",
    body: `
vec4 transition(vec2 uv) {
  float edgeWidth = 0.05 / clamp(u_intensity, 0.25, 2.5);
  float edge = progress * (1.0 + 2.0 * edgeWidth) - edgeWidth;
  return mix(getToColor(uv), getFromColor(uv), smoothstep(edge - edgeWidth, edge + edgeWidth, uv.x));
}`,
  },
  {
    id: "crosswarp",
    name: "Cross Warp",
    body: `
vec4 transition(vec2 uv) {
  float k = clamp(u_intensity, 0.25, 2.5);
  float t = smoothstep(0.0, 1.0, progress * 2.0 + (uv.x - 1.0) * min(k, 1.8));
  vec2 c = uv - 0.5;
  return mix(getFromColor(c * (1.0 - t * min(k, 1.5)) + 0.5), getToColor(c * mix(1.0, t, min(k, 1.5)) + 0.5), t);
}`,
  },
  {
    id: "zoom",
    name: "Zoom Through",
    body: `
vec4 transition(vec2 uv) {
  vec2 c = uv - 0.5;
  float z = 0.45 * clamp(u_intensity, 0.25, 2.5);
  vec4 a = getFromColor(c * (1.0 - z * progress) + 0.5);
  vec4 b = getToColor(c * (1.0 + z * (progress - 1.0)) + 0.5);
  return mix(a, b, smoothstep(0.2, 0.8, progress));
}`,
  },
  {
    id: "slide",
    name: "Push Slide",
    body: `
vec4 transition(vec2 uv) {
  float p = smoothstep(0.0, 1.0, progress);
  float x = uv.x + p;
  return x < 1.0 ? getFromColor(vec2(x, uv.y)) : getToColor(vec2(x - 1.0, uv.y));
}`,
  },
  {
    id: "circle",
    name: "Circle Open",
    body: `
vec4 transition(vec2 uv) {
  vec2 d = (uv - 0.5) * vec2(ratio, 1.0);
  float radius = progress * (length(vec2(ratio, 1.0) * 0.5) + 0.04) - 0.02;
  return mix(getToColor(uv), getFromColor(uv), smoothstep(radius - 0.02, radius + 0.02, length(d)));
}`,
  },
  {
    id: "flash",
    name: "Flash",
    body: `
vec4 transition(vec2 uv) {
  vec4 fromC = getFromColor(uv);
  vec4 toC = getToColor(uv);
  float cut = smoothstep(0.35, 0.65, progress);
  vec4 base = mix(fromC, toC, cut);
  float k = clamp(u_intensity, 0.25, 2.5);
  float burst = pow(sin(clamp(progress, 0.0, 1.0) * 3.14159265), 1.6);
  vec3 flashColor = vec3(1.0, 0.95, 0.85);
  vec3 rgb = mix(base.rgb, flashColor * base.a, clamp(burst * 0.92 * k, 0.0, 1.0)) + flashColor * burst * 0.45 * k * base.a;
  return vec4(clamp(rgb, 0.0, 1.0), base.a);
}`,
  },
  {
    id: "film-burn",
    name: "Film Burn",
    body: `
float fbHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}
float fbNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(fbHash(i), fbHash(i + vec2(1.0, 0.0)), u.x),
    mix(fbHash(i + vec2(0.0, 1.0)), fbHash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}
float fbFbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * fbNoise(p);
    p *= 2.02;
    a *= 0.5;
  }
  return v;
}
vec4 transition(vec2 uv) {
  vec4 fromC = getFromColor(uv);
  vec4 toC = getToColor(uv);
  float n = fbFbm(uv * vec2(ratio * 2.5, 2.5) + vec2(progress * 1.4, -progress * 0.7));
  float burn = smoothstep(0.0, 0.5, progress) * (1.0 - smoothstep(0.5, 1.0, progress));
  float k = clamp(u_intensity, 0.25, 2.5);
  float leak = smoothstep(0.25, 0.85, n + burn * 0.65 - 0.35) * burn;
  float cut = smoothstep(n * 0.35 + 0.15, n * 0.35 + 0.55, progress);
  vec4 base = mix(fromC, toC, cut);
  vec3 warm = mix(vec3(1.0, 0.38, 0.08), vec3(1.0, 0.9, 0.55), leak);
  vec3 rgb = base.rgb + warm * leak * 1.35 * k * base.a;
  return vec4(clamp(rgb, 0.0, 1.0), base.a);
}`,
  },
  {
    id: "grid",
    name: "Grid",
    body: `
float gridHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
vec4 transition(vec2 uv) {
  float k = clamp(u_intensity, 0.25, 2.5);
  vec2 g = vec2(6.0, 4.0);
  vec2 cell = floor(uv * g);
  vec2 lc = fract(uv * g);
  float order = 0.0;
  if (u_mode < 0.5) {
    // 0: Horizontal sweep (left -> right)
    order = cell.x / max(1.0, g.x - 1.0);
  } else if (u_mode < 1.5) {
    // 1: Vertical sweep (top -> bottom)
    order = 1.0 - cell.y / max(1.0, g.y - 1.0);
  } else if (u_mode < 2.5) {
    // 2: Random scatter
    order = gridHash(cell);
  } else {
    // 3: Center radial
    vec2 center = (g - 1.0) * 0.5;
    order = length(cell - center) / max(0.001, length(center));
  }
  float stagger = 0.55;
  float tp = smoothstep(0.0, 1.0, clamp(progress * (1.0 + stagger) - order * stagger, 0.0, 1.0));
  float s = abs(cos(tp * 3.14159265));
  vec2 c = lc - 0.5;
  if (u_mode > 0.5 && u_mode < 1.5) {
    c.y /= max(s, 0.001);
  } else {
    c.x /= max(s, 0.001);
  }
  float gap = 0.04 * min(k, 1.6) * sin(tp * 3.14159265);
  if (max(abs(c.x), abs(c.y)) > 0.5 - gap) {
    return vec4(0.0, 0.0, 0.0, 1.0);
  }
  vec2 q = clamp((cell + c + 0.5) / g, 0.0, 1.0);
  return tp < 0.5 ? getFromColor(q) : getToColor(q);
}`,
  },
  {
    id: "person-focus",
    name: "Person Focus",
    body: `
vec4 sampleDisc(bool fromTex, vec2 uv, float radiusPx) {
  vec4 acc = vec4(0.0);
  vec2 px = radiusPx / max(u_resolution, vec2(1.0));
  for (int i = 0; i < 16; i++) {
    float fi = float(i);
    float r = sqrt((fi + 0.5) / 16.0);
    float a = fi * 2.39996323;
    vec2 q = clamp(uv + vec2(cos(a), sin(a)) * r * px, 0.0, 1.0);
    acc += fromTex ? getFromColor(q) : getToColor(q);
  }
  return acc / 16.0;
}
vec4 transition(vec2 uv) {
  float k = clamp(u_intensity, 0.25, 2.5);
  float bell = sin(clamp(progress, 0.0, 1.0) * 3.14159265);
  float zoom = 1.0 + 0.08 * bell * min(k, 1.8);
  vec2 zUv = clamp((uv - vec2(0.5, 0.45)) / zoom + vec2(0.5, 0.45), 0.0, 1.0);
  vec2 d = (zUv - vec2(0.5, 0.45)) * vec2(ratio, 1.0);
  float fallbackMask = 1.0 - smoothstep(0.18, 0.58, length(d));
  float mA = u_hasFromMask > 0.5 ? texture(u_fromMask, zUv).a : fallbackMask;
  float mB = u_hasToMask > 0.5 ? texture(u_toMask, zUv).a : fallbackMask;
  float bgBlur = 22.0 * bell * k;
  vec4 sharpA = getFromColor(zUv);
  vec4 sharpB = getToColor(zUv);
  vec4 blurA = bgBlur > 0.5 ? sampleDisc(true, zUv, bgBlur) : sharpA;
  vec4 blurB = bgBlur > 0.5 ? sampleDisc(false, zUv, bgBlur) : sharpB;
  vec4 a = mix(blurA, sharpA, smoothstep(0.2, 0.8, mA));
  vec4 b = mix(blurB, sharpB, smoothstep(0.2, 0.8, mB));
  float cut = smoothstep(0.25, 0.75, progress);
  return mix(a, b, cut);
}`,
  },
];

export function getGlTransition(id: string | undefined): GlTransition | undefined {
  return GL_TRANSITIONS.find((t) => t.id === id);
}

export function buildGlTransitionShader(body: string): string {
  return `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_from;
uniform sampler2D u_to;
uniform sampler2D u_fromMask;
uniform sampler2D u_toMask;
uniform float u_hasFromMask;
uniform float u_hasToMask;
uniform float u_progress;
uniform float u_intensity;
uniform float u_mode;
uniform float ratio;
uniform vec2 u_resolution;
out vec4 fragColor;
#define progress u_progress
vec4 getFromColor(vec2 uv) { return texture(u_from, uv); }
vec4 getToColor(vec2 uv) { return texture(u_to, uv); }
${body}
void main() { fragColor = transition(v_uv); }
`;
}

const VERTEX = `#version 300 es
in vec2 a_position;
out vec2 v_uv;
void main() {
  v_uv = a_position * 0.5 + 0.5;
  gl_Position = vec4(a_position, 0.0, 1.0);
}
`;

interface Pass {
  program: WebGLProgram;
  from: WebGLUniformLocation | null;
  to: WebGLUniformLocation | null;
  fromMask: WebGLUniformLocation | null;
  toMask: WebGLUniformLocation | null;
  hasFromMask: WebGLUniformLocation | null;
  hasToMask: WebGLUniformLocation | null;
  progress: WebGLUniformLocation | null;
  intensity: WebGLUniformLocation | null;
  mode: WebGLUniformLocation | null;
  ratio: WebGLUniformLocation | null;
  resolution: WebGLUniformLocation | null;
}

interface Resources {
  gl: WebGL2RenderingContext;
  vao: WebGLVertexArrayObject;
  buffer: WebGLBuffer;
  textures: [WebGLTexture, WebGLTexture, WebGLTexture, WebGLTexture];
  textureSizes: [[number, number], [number, number], [number, number], [number, number]];
  passes: Map<GlTransitionId, Pass>;
}

const resources = new WeakMap<HTMLCanvasElement, Resources>();

function createResources(gl: WebGL2RenderingContext): Resources {
  const vao = gl.createVertexArray()!;
  const buffer = gl.createBuffer()!;
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const textures = [
    gl.createTexture()!,
    gl.createTexture()!,
    gl.createTexture()!,
    gl.createTexture()!,
  ] as [WebGLTexture, WebGLTexture, WebGLTexture, WebGLTexture];
  for (const t of textures) {
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }
  return {
    gl,
    vao,
    buffer,
    textures,
    textureSizes: [
      [0, 0],
      [0, 0],
      [0, 0],
      [0, 0],
    ],
    passes: new Map(),
  };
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

function uploadTransitionTexture(
  gl: WebGL2RenderingContext,
  res: Resources,
  unit: 0 | 1 | 2 | 3,
  source: TexImageSource
): void {
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, res.textures[unit]);
  const dims = getTexImageDimensions(source);
  const [prevW, prevH] = res.textureSizes[unit];
  if (dims && dims[0] === prevW && dims[1] === prevH && typeof gl.texSubImage2D === "function") {
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, source);
    return;
  }
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  res.textureSizes[unit][0] = dims ? dims[0] : 0;
  res.textureSizes[unit][1] = dims ? dims[1] : 0;
}

function buildPass(gl: WebGL2RenderingContext, transition: GlTransition): Pass | string {
  const program = gl.createProgram()!;
  const sources: Array<[number, string]> = [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, buildGlTransitionShader(transition.body)],
  ];
  for (const [type, source] of sources) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader) ?? "compile error";
      gl.deleteShader(shader);
      gl.deleteProgram(program);
      return log;
    }
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.bindAttribLocation(program, 0, "a_position");
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program) ?? "link error";
    gl.deleteProgram(program);
    return log;
  }
  return {
    program,
    from: gl.getUniformLocation(program, "u_from"),
    to: gl.getUniformLocation(program, "u_to"),
    fromMask: gl.getUniformLocation(program, "u_fromMask"),
    toMask: gl.getUniformLocation(program, "u_toMask"),
    hasFromMask: gl.getUniformLocation(program, "u_hasFromMask"),
    hasToMask: gl.getUniformLocation(program, "u_hasToMask"),
    progress: gl.getUniformLocation(program, "u_progress"),
    intensity: gl.getUniformLocation(program, "u_intensity"),
    mode: gl.getUniformLocation(program, "u_mode"),
    ratio: gl.getUniformLocation(program, "ratio"),
    resolution: gl.getUniformLocation(program, "u_resolution"),
  };
}

/** Renders one transition frame into `canvas`, reusing its context, programs and textures. */
export function renderGlTransitionToCanvas(
  canvas: HTMLCanvasElement,
  id: GlTransitionId,
  from: TexImageSource,
  to: TexImageSource,
  progress: number,
  width: number,
  height: number,
  intensity = 1,
  mode = 0,
  maskOptions?: {
    fromMask?: TexImageSource | null;
    toMask?: TexImageSource | null;
  }
): { ok: boolean; error?: string } {
  const transition = getGlTransition(id);
  if (!transition) return { ok: false, error: `Unknown transition "${id}"` };
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true });
  if (!gl || gl.isContextLost()) return { ok: false, error: "WebGL2 unavailable" };
  let res = resources.get(canvas);
  if (!res || res.gl !== gl || !gl.isVertexArray(res.vao)) {
    res = createResources(gl);
    resources.set(canvas, res);
  }
  let pass = res.passes.get(id);
  if (!pass) {
    const built = buildPass(gl, transition);
    if (typeof built === "string") return { ok: false, error: built };
    pass = built;
    res.passes.set(id, pass);
  }

  gl.viewport(0, 0, width, height);
  gl.useProgram(pass.program);
  gl.bindVertexArray(res.vao);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  uploadTransitionTexture(gl, res, 0, from);
  uploadTransitionTexture(gl, res, 1, to);
  gl.uniform1i(pass.from, 0);
  gl.uniform1i(pass.to, 1);

  const hasFromMask = Boolean(maskOptions?.fromMask);
  const hasToMask = Boolean(maskOptions?.toMask);
  if (maskOptions?.fromMask) {
    uploadTransitionTexture(gl, res, 2, maskOptions.fromMask);
  }
  if (maskOptions?.toMask) {
    uploadTransitionTexture(gl, res, 3, maskOptions.toMask);
  }
  if (pass.fromMask) gl.uniform1i(pass.fromMask, 2);
  if (pass.toMask) gl.uniform1i(pass.toMask, 3);
  if (pass.hasFromMask) gl.uniform1f(pass.hasFromMask, hasFromMask ? 1 : 0);
  if (pass.hasToMask) gl.uniform1f(pass.hasToMask, hasToMask ? 1 : 0);
  gl.uniform1f(pass.progress, Math.max(0, Math.min(1, progress)));
  if (pass.intensity) gl.uniform1f(pass.intensity, Math.max(0, intensity));
  if (pass.mode) gl.uniform1f(pass.mode, mode);
  gl.uniform1f(pass.ratio, width / Math.max(1, height));
  gl.uniform2f(pass.resolution, width, height);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.bindVertexArray(null);
  return { ok: true };
}

/** Deletes the programs, buffers and textures and releases the context. */
export function disposeGlTransitionCanvas(canvas: HTMLCanvasElement): void {
  const res = resources.get(canvas);
  if (!res) return;
  const { gl } = res;
  for (const pass of res.passes.values()) gl.deleteProgram(pass.program);
  for (const t of res.textures) gl.deleteTexture(t);
  gl.deleteVertexArray(res.vao);
  gl.deleteBuffer(res.buffer);
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  resources.delete(canvas);
}
