// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import {
  isGlslShaderCode,
  normalizeFragmentShader,
  renderShaderToCanvas,
} from "../webgl-shader-pass";
import { findUnknownTemplateReferences } from "../library/template-library";
import { parseTimelineTsx, serializeTimelineToTsx } from "../timeline-jsx";
import { computeEffectEnvelope } from "../../components/player/CodeShaderOverlay";

function createMockWebGL2Context() {
  const uniformValues: Record<string, unknown> = {};
  const texImages: unknown[] = [];
  let compiledSources: string[] = [];

  const gl: Record<string, unknown> = {
    VERTEX_SHADER: 35633,
    FRAGMENT_SHADER: 35632,
    COMPILE_STATUS: 35713,
    LINK_STATUS: 35714,
    ARRAY_BUFFER: 34962,
    STATIC_DRAW: 35044,
    TEXTURE0: 33984,
    TEXTURE_2D: 3553,
    UNPACK_FLIP_Y_WEBGL: 37440,
    TEXTURE_WRAP_S: 10242,
    TEXTURE_WRAP_T: 10243,
    TEXTURE_MIN_FILTER: 10241,
    TEXTURE_MAG_FILTER: 10240,
    CLAMP_TO_EDGE: 33071,
    LINEAR: 9729,
    RGBA: 6408,
    UNSIGNED_BYTE: 5121,
    FLOAT: 5126,
    COLOR_BUFFER_BIT: 16384,
    TRIANGLES: 4,
    createShader: vi.fn(() => ({})),
    shaderSource: vi.fn((_s: unknown, src: string) => {
      compiledSources.push(src);
    }),
    compileShader: vi.fn(),
    getShaderParameter: vi.fn(() => true),
    getShaderInfoLog: vi.fn(() => ""),
    deleteShader: vi.fn(),
    createProgram: vi.fn(() => ({})),
    attachShader: vi.fn(),
    linkProgram: vi.fn(),
    getProgramParameter: vi.fn(() => true),
    getProgramInfoLog: vi.fn(() => ""),
    deleteProgram: vi.fn(),
    createVertexArray: vi.fn(() => ({})),
    createBuffer: vi.fn(() => ({})),
    bindVertexArray: vi.fn(),
    bindBuffer: vi.fn(),
    bufferData: vi.fn(),
    getAttribLocation: vi.fn(() => 0),
    enableVertexAttribArray: vi.fn(),
    vertexAttribPointer: vi.fn(),
    createTexture: vi.fn(() => ({})),
    deleteVertexArray: vi.fn(),
    deleteTexture: vi.fn(),
    viewport: vi.fn(),
    clearColor: vi.fn(),
    clear: vi.fn(),
    useProgram: vi.fn(),
    getUniformLocation: vi.fn((_p: unknown, name: string) => ({ name })),
    uniform1f: vi.fn((loc: { name: string }, val: number) => {
      uniformValues[loc.name] = val;
    }),
    uniform2f: vi.fn((loc: { name: string }, x: number, y: number) => {
      uniformValues[loc.name] = [x, y];
    }),
    uniform1i: vi.fn((loc: { name: string }, val: number) => {
      uniformValues[loc.name] = val;
    }),
    activeTexture: vi.fn(),
    bindTexture: vi.fn(),
    pixelStorei: vi.fn(),
    texParameteri: vi.fn(),
    texImage2D: vi.fn((...args: unknown[]) => {
      texImages.push(args);
    }),
    drawArrays: vi.fn(),
  };

  return { gl, uniformValues, texImages, compiledSources };
}

describe("WebGL shader pipeline & custom inline templates", () => {
  it("recognizes GLSL ES 3.00, WebGL1, and Shadertoy shaders and rejects non-shader strings", () => {
    expect(
      isGlslShaderCode(`#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_input;
out vec4 fragColor;
void main() { fragColor = texture(u_input, v_uv); }`)
    ).toBe(true);

    expect(
      isGlslShaderCode(`void mainImage(out vec4 fragColor, in vec2 fragCoord) { fragColor = vec4(1.0); }`)
    ).toBe(true);

    expect(isGlslShaderCode("// just a comment")).toBe(false);
    expect(isGlslShaderCode("")).toBe(false);
  });

  it("normalizes legacy GLSL and Shadertoy mainImage into valid GLSL ES 3.00", () => {
    const legacy = normalizeFragmentShader(`varying vec2 v_uv;
uniform sampler2D u_input;
void main() { gl_FragColor = texture2D(u_input, v_uv); }`);
    expect(legacy).toContain("#version 300 es");
    expect(legacy).toContain("in vec2 v_uv;");
    expect(legacy).toContain("out vec4 fragColor;");
    expect(legacy).toContain("texture(u_input, v_uv)");
    expect(legacy).not.toContain("gl_FragColor");

    const toy = normalizeFragmentShader(
      `void mainImage(out vec4 fragColor, in vec2 fragCoord) { fragColor = vec4(fragCoord.x, 0.0, 0.0, 1.0); }`
    );
    expect(toy).toContain("#version 300 es");
    expect(toy).toContain("void main()");
    expect(toy).toContain("mainImage(fragColor, v_uv * max(u_resolution, vec2(1.0)))");
  });

  it("renders shader to canvas, binds custom uniforms + amount/intensity aliases, and skips unready textures safely", () => {
    const { gl, uniformValues, texImages } = createMockWebGL2Context();
    const canvas = document.createElement("canvas");
    vi.spyOn(canvas, "getContext").mockReturnValue(gl as unknown as WebGL2RenderingContext);

    const shader = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_input;
uniform float u_hasInput;
uniform float u_amount;
uniform float u_wave_speed;
out vec4 fragColor;
void main() { fragColor = texture(u_input, v_uv); }`;

    const readySource = document.createElement("canvas");
    readySource.width = 160;
    readySource.height = 90;

    const res1 = renderShaderToCanvas(canvas, shader, {
      time: 1.5,
      duration: 3.0,
      width: 640,
      height: 360,
      uniforms: { amount: 0.75, waveSpeed: 2.5 },
      sourceElement: readySource,
    });
    expect(res1.ok).toBe(true);
    expect(uniformValues.u_time).toBe(1.5);
    expect(uniformValues.u_progress).toBe(0.5);
    expect(uniformValues.u_resolution).toEqual([640, 360]);
    expect(uniformValues.u_hasInput).toBe(1.0);
    expect(uniformValues.u_amount).toBe(0.75);
    expect(uniformValues.u_wave_speed).toBe(2.5);
    expect(texImages).toHaveLength(1);

    // Null or unready source must not throw and sets u_hasInput = 0
    const res2 = renderShaderToCanvas(canvas, shader, {
      time: 0.5,
      duration: 3.0,
      width: 640,
      height: 360,
      uniforms: { amount: 1.0 },
      sourceElement: null,
    });
    expect(res2.ok).toBe(true);
    expect(uniformValues.u_hasInput).toBe(0.0);
    expect(texImages).toHaveLength(1);
  });

  it("allows custom inline AI effects and motions in timeline.tsx without blocking as unknown templates", () => {
    const unknown = findUnknownTemplateReferences([
      {
        id: "fx_1",
        name: "Water Wave",
        effectConfig: {
          effectId: "custom_water_wave",
          code: "#version 300 es\nvoid main(){}",
        },
      },
      {
        id: "clip_1",
        name: "Motion Clip",
        motionTransition: {
          presetId: "custom_whip",
        },
      },
    ]);
    expect(unknown).toEqual([]);
  });

  it("round-trips GLSL effectConfig.code containing > and {} through serializeTimelineToTsx and parseTimelineTsx without dropping the clip", () => {
    const glsl = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_input;
uniform float u_hasInput;
uniform float u_amount;
out vec4 fragColor;
void main() {
  vec4 base = u_hasInput > 0.5 ? texture(u_input, v_uv) : vec4(0.0);
  fragColor = mix(base, vec4(1.0, 0.2, 0.2, 1.0), u_amount);
}`;
    const tsx = serializeTimelineToTsx({
      aspectRatio: "16:9",
      revision: 3,
      clips: [
        {
          id: "fx_glsl_1",
          name: "Water Wave",
          type: "effect",
          trackId: "fx1",
          start: 1.0,
          duration: 3.0,
          color: "bg-violet-950/70",
          effectConfig: {
            effectId: "custom_water_wave" as any,
            name: "Water Wave",
            amount: 85,
            fadeIn: 0,
            fadeOut: 0,
            applyTo: "all",
            params: {},
            code: glsl,
          },
        },
      ],
    });
    const parsed = parseTimelineTsx(tsx);
    expect(parsed.clips).toHaveLength(1);
    expect(parsed.clips[0].id).toBe("fx_glsl_1");
    expect(parsed.clips[0].effectConfig?.code).toBe(glsl);
  });

  it("computes animateInOut and fadeIn/fadeOut effect envelopes cleanly without affecting playback", () => {
    expect(computeEffectEnvelope({ animateInOut: true, entryDuration: 1.0, exitDuration: 1.0 }, 0.0, 4.0)).toBe(0);
    expect(computeEffectEnvelope({ animateInOut: true, entryDuration: 1.0, exitDuration: 1.0 }, 0.5, 4.0)).toBeGreaterThan(0.5);
    expect(computeEffectEnvelope({ animateInOut: true, entryDuration: 1.0, exitDuration: 1.0 }, 2.0, 4.0)).toBe(1);
    expect(computeEffectEnvelope({ animateInOut: true, entryDuration: 1.0, exitDuration: 1.0 }, 3.5, 4.0)).toBe(0.5);
    expect(computeEffectEnvelope({ animateInOut: true, entryDuration: 1.0, exitDuration: 1.0 }, 4.0, 4.0)).toBe(0);
    expect(computeEffectEnvelope({ fadeIn: 1.0, fadeOut: 1.0 }, 0.25, 4.0)).toBe(0.25);
  });
});
