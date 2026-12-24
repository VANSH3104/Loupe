import { describe, expect, it } from "vitest";
import { BUILTIN_VIDEO_EFFECTS, computeEffectClipCssFilter } from "../video-effects-registry";
import { isGlslShaderCode, normalizeFragmentShader } from "../webgl-shader-pass";

const NEW_IDS = [
  "vfx_bleach_bypass",
  "vfx_golden_hour",
  "vfx_dreamy_glow",
  "vfx_noir",
  "vfx_vintage_fade",
  "vfx_cyber_neon",
  "vfx_soft_focus",
];

const NEW_GLSL_IDS = [
  "vfx_shutter",
  "vfx_cutout_flicker",
  "vfx_grid_overlay",
  "vfx_popup",
  "vfx_red_frame",
  "vfx_tile_mask",
  "vfx_person_flash",
];

const cfg = (effectId: string, amount: number) => ({ effectId, amount }) as never;

describe("new video effects", () => {
  it("are registered once with unique ids, in a known category", () => {
    const ids = BUILTIN_VIDEO_EFFECTS.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of [...NEW_IDS, ...NEW_GLSL_IDS]) {
      const e = BUILTIN_VIDEO_EFFECTS.find((x) => x.id === id);
      expect(e, id).toBeTruthy();
      expect(["light-film", "stylize", "distort", "backgrounds"]).toContain(e!.category);
    }
  });

  for (const id of NEW_GLSL_IDS) {
    it(`${id}: has valid GLSL shader code and normalizes cleanly`, () => {
      const e = BUILTIN_VIDEO_EFFECTS.find((x) => x.id === id)!;
      expect(isGlslShaderCode(e.code)).toBe(true);
      const paramKeys = e.params.map((p) => p.key);
      const normalized = normalizeFragmentShader(e.code, paramKeys);
      expect(normalized).toContain("#version 300 es");
      expect(normalized).toContain("uniform sampler2D u_input;");
      expect(normalized).toContain("void main()");
    });
  }

  for (const id of NEW_IDS) {
    it(`${id}: off at 0, scales with amount, never emits NaN`, () => {
      expect(computeEffectClipCssFilter(cfg(id, 0))).toBe("");
      const half = computeEffectClipCssFilter(cfg(id, 50));
      const full = computeEffectClipCssFilter(cfg(id, 100));
      expect(full.length).toBeGreaterThan(0);
      expect(half).not.toBe(full);
      expect(full).not.toMatch(/NaN|undefined/);
    });
  }
});
