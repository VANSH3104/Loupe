import { describe, expect, it } from "vitest";
import {
  buildFallbackEffectFromPrompt,
  compileTextEffectCode,
  evaluateCustomTextEffect,
} from "../text-effect-runner";

describe("text-effect-runner", () => {
  it("compiles TypeScript effect code with Sucrase including export default", () => {
    const code = `export default function effect(ctx: CharEffectContext): CharEffectFrame {
      return { y: (1 - ctx.progress) * 20, opacity: ctx.progress };
    }`;
    const compiled = compileTextEffectCode(code);
    expect(compiled.error).toBeNull();
    expect(typeof compiled.fn).toBe("function");
  });

  it("evaluates 'Alphabets go in, go out' deterministically per character", () => {
    const { code } = buildFallbackEffectFromPrompt("Alphabets go in, go out");

    const start = evaluateCustomTextEffect(code, "HELLO", 0, 4.0, 0.65, 0.55);
    expect(start.error).toBeNull();
    expect(start.frames).toHaveLength(5);
    expect(start.frames[0].opacity).toBe(0);
    expect(start.frames[4].opacity).toBe(0);

    const mid = evaluateCustomTextEffect(code, "HELLO", 2.0, 4.0, 0.65, 0.55);
    expect(mid.error).toBeNull();
    expect(mid.frames.every((f) => (f.opacity ?? 0) > 0.99)).toBe(true);

    const end = evaluateCustomTextEffect(code, "HELLO", 4.0, 4.0, 0.65, 0.55);
    expect(end.error).toBeNull();
    expect(end.frames[0].opacity).toBe(0);
  });

  it("returns safe fallback frames and error string on invalid user code", () => {
    const bad = evaluateCustomTextEffect("function effect( { broken", "ABC", 1.0, 3.0);
    expect(bad.error).toBeTruthy();
    expect(bad.frames).toHaveLength(3);
    expect(bad.frames[0].opacity).toBe(1);
  });

  it("generates distinct effects for wave, bounce, spin, and rainbow prompts", () => {
    const wave = buildFallbackEffectFromPrompt("ocean wave");
    const bounce = buildFallbackEffectFromPrompt("bouncy pop");
    const spin = buildFallbackEffectFromPrompt("3d spin blur");
    const neon = buildFallbackEffectFromPrompt("neon rainbow");

    expect(wave.name).toBe("Wave Letters");
    expect(bounce.name).toBe("Bouncy Pop In/Out");
    expect(spin.name).toBe("Spin & Blur Reveal");
    expect(neon.name).toBe("Neon Rainbow Pulse");

    for (const preset of [wave, bounce, spin, neon]) {
      const res = evaluateCustomTextEffect(preset.code, "TEST", 1.2, 3.0);
      expect(res.error).toBeNull();
      expect(res.frames).toHaveLength(4);
    }
  });
});
