import { describe, expect, it } from "vitest";
import { BUILTIN_TEXT_EFFECT_TEMPLATES } from "../text-effects-catalog";
import { compileTextEffectCode, evaluateCustomTextEffect } from "../text-effect-runner";
import { TEXT_ANIMATION_PRESETS, evaluateTextAnimation } from "../text-animations";

describe("Text Effects & Motion separation", () => {
  it("compiles and evaluates every built-in text effect cleanly across the full timeline", () => {
    for (const tpl of BUILTIN_TEXT_EFFECT_TEMPLATES) {
      const code = tpl.buildCode(tpl.defaultColor, tpl.defaultIntensity, tpl.defaultSpread);
      const compiled = compileTextEffectCode(code);
      expect(compiled.error, `${tpl.id} compile error`).toBeNull();

      const mid = evaluateCustomTextEffect(code, "Loupe", 2.5, 5.0);
      expect(mid.error, `${tpl.id} eval error`).toBeNull();
      expect(mid.frames).toHaveLength(5);
    }
  });

  it("keeps 3D Extrusion, Glow, and Gaussian Blur active across the whole clip and preserves base text color", () => {
    const extrude = BUILTIN_TEXT_EFFECT_TEMPLATES.find((t) => t.id === "fx_3d_extrude")!;
    const extrudeCode = extrude.buildCode("#ff00aa", 80, 6);
    const lateExtrude = evaluateCustomTextEffect(extrudeCode, "ABC", 3.5, 5.0);
    expect(lateExtrude.frames[0].textShadow).toContain("#ff00aa");
    expect(lateExtrude.frames[0].color).toBeUndefined();

    const blur = BUILTIN_TEXT_EFFECT_TEMPLATES.find((t) => t.id === "fx_gaussian_blur")!;
    const blurCode = blur.buildCode("#ffffff", 70, 10);
    const lateBlur = evaluateCustomTextEffect(blurCode, "ABC", 3.5, 5.0);
    expect((lateBlur.frames[0].blur ?? 0)).toBeGreaterThan(0.5);

    const glow = BUILTIN_TEXT_EFFECT_TEMPLATES.find((t) => t.id === "fx_neon_glow")!;
    const glowCode = glow.buildCode("#22d3ee", 80, 14);
    const lateGlow = evaluateCustomTextEffect(glowCode, "ABC", 3.5, 5.0);
    expect(lateGlow.frames[0].textShadow).toContain("#22d3ee");
    expect(lateGlow.frames[0].color).toBeUndefined();
  });

  it("emits deterministic particles with custom effect color across particle effects", () => {
    const particleIds = [
      "fx_particle_glow",
      "fx_spark_particles",
      "fx_snow_drift",
      "fx_confetti_pop",
    ];
    for (const id of particleIds) {
      const tpl = BUILTIN_TEXT_EFFECT_TEMPLATES.find((t) => t.id === id)!;
      const code = tpl.buildCode("#10b981", 85, 12);
      const res = evaluateCustomTextEffect(code, "Hi", 2.0, 5.0);
      expect(res.frames[0].particles?.length ?? 0, `${id} should emit particles`).toBeGreaterThan(0);
      expect(res.frames[0].color).toBeUndefined();
      expect(JSON.stringify(res.frames[0].particles)).toContain("#10b981");
    }
  });

  it("evaluates all existing text motion presets cleanly during intro and settle", () => {
    const continuousHold = new Set(["breathe", "float", "pulse"]);
    for (const preset of TEXT_ANIMATION_PRESETS) {
      const intro = evaluateTextAnimation(
        { animationIn: preset.id, animationDuration: 0.5 },
        0.15,
        4.0
      );
      const settled = evaluateTextAnimation(
        { animationIn: preset.id, animationDuration: 0.5 },
        2.0,
        4.0
      );
      expect(Number.isFinite(intro.opacity)).toBe(true);
      expect(settled.opacity).toBeCloseTo(1, 2);
      expect(settled.translateX).toBeCloseTo(0, 2);
      if (continuousHold.has(preset.id)) {
        expect(Number.isFinite(settled.translateY)).toBe(true);
      } else {
        expect(settled.translateY).toBeCloseTo(0, 2);
      }
    }
  });
});
