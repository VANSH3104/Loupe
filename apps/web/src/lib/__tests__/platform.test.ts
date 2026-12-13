import { describe, it, expect } from "vitest";
import { getPlatform, getModifierKey } from "../platform";
import { STUDIO_PALETTE, STUDIO_MEASUREMENTS } from "../design-tokens";

describe("Platform Utilities", () => {
  it("should return a valid platform", () => {
    const platform = getPlatform();
    expect(["macos", "windows", "linux", "web"]).toContain(platform);
  });

  it("should provide correct modifier key for OS", () => {
    const mod = getModifierKey();
    expect(["⌘", "Ctrl"]).toContain(mod);
  });
});

describe("Design Tokens & Palette", () => {
  it("should define approved core theme colors", () => {
    expect(STUDIO_PALETTE.obsidian).toBe("#090a0f");
    expect(STUDIO_PALETTE.secondary).toBe("#0d0e14");
    expect(STUDIO_PALETTE.surface).toBe("#12151e");
    expect(STUDIO_PALETTE.violet).toBe("#8b5cf6");
    expect(STUDIO_PALETTE.green).toBe("#10b981");
    expect(STUDIO_PALETTE.blue).toBe("#3b82f6");
    expect(STUDIO_PALETTE.amber).toBe("#f0b75e");
  });

  it("should have standard NLE track and panel dimensions", () => {
    expect(STUDIO_MEASUREMENTS.titlebarHeight).toBe(38);
    expect(STUDIO_MEASUREMENTS.timelineHeaderWidth).toBe(190);
    expect(STUDIO_MEASUREMENTS.timelineRowHeight).toBe(74);
  });
});
