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
  float n = hash(floor(uv * vec2(ratio, 1.0) * 180.0));
  float t = smoothstep(n - 0.1, n + 0.1, progress * 1.2 - 0.1);
  return mix(getFromColor(uv), getToColor(uv), t);
}`,
  },
  {
    id: "wipe",
    name: "Soft Wipe",
    body: `
vec4 transition(vec2 uv) {
  float edge = progress * 1.1 - 0.05;
  return mix(getToColor(uv), getFromColor(uv), smoothstep(edge - 0.05, edge + 0.05, uv.x));
}`,
  },
  {
    id: "crosswarp",
    name: "Cross Warp",
    body: `
vec4 transition(vec2 uv) {
  float t = smoothstep(0.0, 1.0, progress * 2.0 + uv.x - 1.0);
  vec2 c = uv - 0.5;
  return mix(getFromColor(c * (1.0 - t) + 0.5), getToColor(c * t + 0.5), t);
}`,
  },
  {
    id: "zoom",
    name: "Zoom Through",
    body: `
vec4 transition(vec2 uv) {
  vec2 c = uv - 0.5;
  vec4 a = getFromColor(c * (1.0 - 0.45 * progress) + 0.5);
  vec4 b = getToColor(c * (1.0 + 0.45 * (progress - 1.0)) + 0.5);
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
uniform float u_progress;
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
  progress: WebGLUniformLocation | null;
  ratio: WebGLUniformLocation | null;
  resolution: WebGLUniformLocation | null;
}

interface Resources {
  gl: WebGL2RenderingContext;
  vao: WebGLVertexArrayObject;
  buffer: WebGLBuffer;
  textures: [WebGLTexture, WebGLTexture];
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
  const textures = [gl.createTexture()!, gl.createTexture()!] as [WebGLTexture, WebGLTexture];
  for (const t of textures) {
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }
  return { gl, vao, buffer, textures, passes: new Map() };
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
    progress: gl.getUniformLocation(program, "u_progress"),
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
  height: number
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
  [from, to].forEach((source, unit) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, res.textures[unit]);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  });
  gl.uniform1i(pass.from, 0);
  gl.uniform1i(pass.to, 1);
  gl.uniform1f(pass.progress, Math.max(0, Math.min(1, progress)));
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
