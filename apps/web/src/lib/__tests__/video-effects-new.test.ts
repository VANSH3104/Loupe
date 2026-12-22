import { describe, expect, it } from "vitest";
import { BUILTIN_VIDEO_EFFECTS, computeEffectClipCssFilter } from "../video-effects-registry";

const NEW_IDS = [
  "vfx_bleach_bypass",
  "vfx_golden_hour",
  "vfx_dreamy_glow",
  "vfx_noir",
  "vfx_vintage_fade",
  "vfx_cyber_neon",
  "vfx_soft_focus",
];

const cfg = (effectId: string, amount: number) => ({ effectId, amount }) as never;

describe("new video effects", () => {
  it("are registered once with unique ids, in a known category", () => {
    const ids = BUILTIN_VIDEO_EFFECTS.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of NEW_IDS) {
      const e = BUILTIN_VIDEO_EFFECTS.find((x) => x.id === id);
      expect(e, id).toBeTruthy();
      expect(["light-film", "stylize", "distort", "backgrounds"]).toContain(e!.category);
    }
  });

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
