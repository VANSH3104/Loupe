import { describe, it, expect } from "vitest";
import { BUILTIN_LUTS } from "../lut-generator";

describe("Color Grading & LUT Engine", () => {
  it("contains standard cinematic and film stock LUTs", () => {
    expect(BUILTIN_LUTS.length).toBeGreaterThan(5);
    const tealOrange = BUILTIN_LUTS.find((l) => l.name === "Teal & Orange");
    expect(tealOrange).toBeDefined();
    expect(tealOrange?.grade).toBeDefined();
    expect(tealOrange?.grade?.temperature).toBe(16);
    expect(tealOrange?.grade?.contrast).toBe(22);
  });

  it("has valid color wheel values in creative presets", () => {
    const moody = BUILTIN_LUTS.find((l) => l.name === "Moody Film Noir");
    expect(moody).toBeDefined();
    expect(moody?.grade?.saturation).toBe(35);
  });
});
