// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import {
  CODE_CLIP_CACHE_LIMIT,
  SHADER_PROGRAM_CACHE_LIMIT,
  compileCodeClip,
  disposeShaderCanvas,
  getCachedProgramCount,
  getCodeClipCacheSize,
  renderShaderToCanvas,
} from "../webgl-shader-pass";

function createCountingGl() {
  let nextId = 0;
  const live = { programs: new Set<number>(), buffers: new Set<number>(), vaos: new Set<number>() };
  const counts = { compiles: 0, getUniformLocation: 0 };
  const obj = (kind: "programs" | "buffers" | "vaos") => {
    const id = ++nextId;
    live[kind].add(id);
    return { id };
  };
  const gl = {
    VERTEX_SHADER: 1,
    FRAGMENT_SHADER: 2,
    COMPILE_STATUS: 3,
    LINK_STATUS: 4,
    ARRAY_BUFFER: 5,
    STATIC_DRAW: 6,
    TEXTURE0: 7,
    TEXTURE1: 21,
    TEXTURE_2D: 8,
    UNPACK_FLIP_Y_WEBGL: 9,
    TEXTURE_WRAP_S: 10,
    TEXTURE_WRAP_T: 11,
    TEXTURE_MIN_FILTER: 12,
    TEXTURE_MAG_FILTER: 13,
    CLAMP_TO_EDGE: 14,
    LINEAR: 15,
    RGBA: 16,
    UNSIGNED_BYTE: 17,
    FLOAT: 18,
    COLOR_BUFFER_BIT: 19,
    TRIANGLES: 20,
    isContextLost: () => false,
    createShader: vi.fn(() => ({})),
    shaderSource: vi.fn(),
    compileShader: vi.fn(() => {
      counts.compiles++;
    }),
    getShaderParameter: vi.fn(() => true),
    getShaderInfoLog: vi.fn(() => ""),
    deleteShader: vi.fn(),
    createProgram: vi.fn(() => obj("programs")),
    deleteProgram: vi.fn((p: { id: number }) => live.programs.delete(p.id)),
    attachShader: vi.fn(),
    linkProgram: vi.fn(),
    getProgramParameter: vi.fn(() => true),
    getProgramInfoLog: vi.fn(() => ""),
    createVertexArray: vi.fn(() => obj("vaos")),
    deleteVertexArray: vi.fn((v: { id: number }) => live.vaos.delete(v.id)),
    createBuffer: vi.fn(() => obj("buffers")),
    deleteBuffer: vi.fn((b: { id: number }) => live.buffers.delete(b.id)),
    bindVertexArray: vi.fn(),
    bindBuffer: vi.fn(),
    bufferData: vi.fn(),
    getAttribLocation: vi.fn(() => 0),
    enableVertexAttribArray: vi.fn(),
    vertexAttribPointer: vi.fn(),
    createTexture: vi.fn(() => ({})),
    deleteTexture: vi.fn(),
    viewport: vi.fn(),
    clearColor: vi.fn(),
    clear: vi.fn(),
    useProgram: vi.fn(),
    getUniformLocation: vi.fn((_p: unknown, name: string) => {
      counts.getUniformLocation++;
      return { name };
    }),
    uniform1f: vi.fn(),
    uniform2f: vi.fn(),
    uniform1i: vi.fn(),
    activeTexture: vi.fn(),
    bindTexture: vi.fn(),
    pixelStorei: vi.fn(),
    texParameteri: vi.fn(),
    texImage2D: vi.fn(),
    texSubImage2D: vi.fn(),
    drawArrays: vi.fn(),
  };
  return { gl, live, counts };
}

const shaderN = (n: number) =>
  `#version 300 es\nprecision highp float;\nin vec2 v_uv;\nout vec4 fragColor;\nvoid main(){ fragColor = vec4(${n}.0); }`;

const params = { time: 0.5, duration: 1, width: 32, height: 32 };

describe("webgl-shader-pass caches", () => {
  it("keeps multiple programs per context instead of recompiling when effects alternate", () => {
    const { gl, counts } = createCountingGl();
    const canvas = document.createElement("canvas");
    vi.spyOn(canvas, "getContext").mockReturnValue(gl as unknown as WebGL2RenderingContext);

    for (let frame = 0; frame < 5; frame++) {
      expect(renderShaderToCanvas(canvas, shaderN(1), params).ok).toBe(true);
      expect(renderShaderToCanvas(canvas, shaderN(2), params).ok).toBe(true);
    }
    // 2 programs x (vertex + fragment) compiled once.
    expect(counts.compiles).toBe(4);
    expect(getCachedProgramCount(gl as unknown as WebGL2RenderingContext)).toBe(2);
  });

  it("resolves uniform locations once per program, not every frame", () => {
    const { gl, counts } = createCountingGl();
    const canvas = document.createElement("canvas");
    vi.spyOn(canvas, "getContext").mockReturnValue(gl as unknown as WebGL2RenderingContext);
    renderShaderToCanvas(canvas, shaderN(1), { ...params, uniforms: { amount: 1 } });
    const afterFirst = counts.getUniformLocation;
    for (let i = 0; i < 10; i++) {
      renderShaderToCanvas(canvas, shaderN(1), { ...params, uniforms: { amount: 1 } });
    }
    expect(counts.getUniformLocation).toBe(afterFirst);
  });

  it("evicts least-recently-used programs with their buffers and VAOs, and dispose releases all", () => {
    const { gl, live } = createCountingGl();
    const canvas = document.createElement("canvas");
    vi.spyOn(canvas, "getContext").mockReturnValue(gl as unknown as WebGL2RenderingContext);
    const total = SHADER_PROGRAM_CACHE_LIMIT + 5;
    for (let i = 0; i < total; i++) renderShaderToCanvas(canvas, shaderN(i), params);

    expect(getCachedProgramCount(gl as unknown as WebGL2RenderingContext)).toBe(SHADER_PROGRAM_CACHE_LIMIT);
    expect(live.programs.size).toBe(SHADER_PROGRAM_CACHE_LIMIT);
    expect(live.buffers.size).toBe(SHADER_PROGRAM_CACHE_LIMIT);
    expect(live.vaos.size).toBe(SHADER_PROGRAM_CACHE_LIMIT);

    disposeShaderCanvas(canvas);
    expect(live.programs.size).toBe(0);
    expect(live.buffers.size).toBe(0);
    expect(live.vaos.size).toBe(0);
    expect(getCachedProgramCount(gl as unknown as WebGL2RenderingContext)).toBe(0);
  });

  it("bounds the code clip cache", () => {
    for (let i = 0; i < CODE_CLIP_CACHE_LIMIT + 20; i++) {
      compileCodeClip(`function draw(s){ s.ctx.fillRect(0,0,${i},1); }`);
    }
    expect(getCodeClipCacheSize()).toBe(CODE_CLIP_CACHE_LIMIT);
    expect(compileCodeClip("function draw(s){}").fn).toBeTypeOf("function");
  });

  it("reuses texSubImage2D for matching dimensions, caches 1x1 dummy mask, and sets texParameteri once", () => {
    const { gl } = createCountingGl();
    const canvas = document.createElement("canvas");
    vi.spyOn(canvas, "getContext").mockReturnValue(gl as unknown as WebGL2RenderingContext);

    const src = document.createElement("canvas");
    src.width = 64;
    src.height = 36;
    const maskShader =
      "#version 300 es\nprecision highp float;\nin vec2 v_uv;\nuniform sampler2D u_input;\nuniform sampler2D u_mask;\nout vec4 fragColor;\nvoid main(){ fragColor = texture(u_input, v_uv) * texture(u_mask, v_uv).a; }";

    renderShaderToCanvas(canvas, maskShader, { ...params, sourceElement: src });
    expect(gl.texParameteri).toHaveBeenCalledTimes(8);
    expect(gl.texImage2D).toHaveBeenCalledTimes(2);
    expect(gl.texSubImage2D).toHaveBeenCalledTimes(0);

    for (let i = 0; i < 4; i++) {
      renderShaderToCanvas(canvas, maskShader, { ...params, sourceElement: src });
    }
    expect(gl.texParameteri).toHaveBeenCalledTimes(8);
    expect(gl.texImage2D).toHaveBeenCalledTimes(2);
    expect(gl.texSubImage2D).toHaveBeenCalledTimes(4);

    src.width = 128;
    src.height = 72;
    renderShaderToCanvas(canvas, maskShader, { ...params, sourceElement: src });
    expect(gl.texImage2D).toHaveBeenCalledTimes(3);
    expect(gl.texSubImage2D).toHaveBeenCalledTimes(4);
  });
});
