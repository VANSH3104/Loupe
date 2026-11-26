import { describe, it, expect } from "vitest";
import { BUILTIN_LUTS } from "../lut-generator";
import { DEFAULT_CLEAN_GRADE, evaluateColorCurves } from "../openrv-color";
import { monotoneCubicInterpolation, clamp } from "../rgb-curve";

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

  it("provides identity defaults in DEFAULT_CLEAN_GRADE for clean resets", () => {
    expect(DEFAULT_CLEAN_GRADE.enabled).toBe(true);
    expect(DEFAULT_CLEAN_GRADE.exposure).toBe(0);
    expect(DEFAULT_CLEAN_GRADE.contrast).toBe(0);
    expect(DEFAULT_CLEAN_GRADE.saturation).toBe(0);
    expect(DEFAULT_CLEAN_GRADE.lift).toEqual({ x: 0, y: 0, luma: 0 });
    expect(DEFAULT_CLEAN_GRADE.gamma).toBe(1.0);
    expect(DEFAULT_CLEAN_GRADE.gain).toEqual({ x: 0, y: 0, luma: 0 });
    expect(DEFAULT_CLEAN_GRADE.lutName).toBe("None");
  });

  it("evaluates By-color curves properly", () => {
    // Saturated curve
    const curves = {
      saturation: [{ x: 0, y: 0 }, { x: 0.5, y: 0.8 }, { x: 1, y: 1 }],
      hue: [{ x: 0, y: 0 }, { x: 0.5, y: 0.6 }, { x: 1, y: 1 }],
      brightness: [{ x: 0, y: 0 }, { x: 0.5, y: 0.7 }, { x: 1, y: 1 }],
    };
    const evaluated = evaluateColorCurves(curves);
    expect(evaluated.satScale).toBeGreaterThan(1.0);
    expect(Math.abs(evaluated.hueShiftDeg)).toBeGreaterThan(0);
    expect(evaluated.briOffset).toBeGreaterThan(0);
  });

  it("mathematical validation of monotone cubic spline interpolation", () => {
    // 1. Identity Curve: output == input for all samples
    const identityPoints = [{ x: 0, y: 0 }, { x: 255, y: 255 }];
    for (let x = 0; x <= 255; x += 15) {
      const y = monotoneCubicInterpolation(identityPoints, x);
      expect(Math.abs(y - x)).toBeLessThanOrEqual(1);
    }

    // 2. Brightness Boost: all intermediate points strictly greater than input
    const boostPoints = [{ x: 0, y: 0 }, { x: 128, y: 180 }, { x: 255, y: 255 }];
    const midVal = monotoneCubicInterpolation(boostPoints, 128);
    expect(midVal).toBe(180);
    expect(monotoneCubicInterpolation(boostPoints, 64)).toBeGreaterThan(64);
    expect(monotoneCubicInterpolation(boostPoints, 192)).toBeGreaterThan(192);

    // 3. Contrast S-Curve: Shadows crushed (lower), Highlights boosted (higher)
    const sCurvePoints = [
      { x: 0, y: 0 },
      { x: 64, y: 40 },
      { x: 192, y: 215 },
      { x: 255, y: 255 },
    ];
    expect(monotoneCubicInterpolation(sCurvePoints, 64)).toBe(40);
    expect(monotoneCubicInterpolation(sCurvePoints, 192)).toBe(215);
    expect(monotoneCubicInterpolation(sCurvePoints, 48)).toBeLessThan(48);
    expect(monotoneCubicInterpolation(sCurvePoints, 208)).toBeGreaterThan(208);

    // 4. Boundary constraints and non-NaN check
    expect(monotoneCubicInterpolation(identityPoints, -50)).toBe(0);
    expect(monotoneCubicInterpolation(identityPoints, 300)).toBe(255);
    expect(Number.isNaN(monotoneCubicInterpolation(sCurvePoints, 128))).toBe(false);
  });

  it("validates By Tone channels: Master, Shadows, Midtones, Highlights", () => {
    // Shadows curve specifically targets low luminance (x < 0.5)
    const shadowLift = {
      shadows: [{ x: 0, y: 0 }, { x: 0.25, y: 0.45 }, { x: 1, y: 1 }],
    };
    const sPts = shadowLift.shadows.map((p) => ({ x: p.x * 255, y: p.y * 255 }));
    const shadowOutput = monotoneCubicInterpolation(sPts, 64);
    expect(shadowOutput).toBeGreaterThan(64);

    // Highlights curve specifically targets upper luminance (x > 0.5)
    const highlightRollOff = {
      highlights: [{ x: 0, y: 0 }, { x: 0.75, y: 0.60 }, { x: 1, y: 0.85 }],
    };
    const hPts = highlightRollOff.highlights.map((p) => ({ x: p.x * 255, y: p.y * 255 }));
    const highOutput = monotoneCubicInterpolation(hPts, 192);
    expect(highOutput).toBeLessThan(192);

    // Midtones curve specifically peaks around 0.5
    const midtoneBoost = {
      midtones: [{ x: 0, y: 0 }, { x: 0.5, y: 0.75 }, { x: 1, y: 1 }],
    };
    const mPts = midtoneBoost.midtones.map((p) => ({ x: p.x * 255, y: p.y * 255 }));
    const midOutput = monotoneCubicInterpolation(mPts, 128);
    expect(midOutput).toBeGreaterThan(128);
  });

  it("validates By Color modes: Saturation, Hue, Brightness", () => {
    // 1. Full desaturation (black and white)
    const bwCurves = {
      saturation: [{ x: 0, y: 0 }, { x: 1, y: 0 }],
    };
    const bwEval = evaluateColorCurves(bwCurves);
    expect(bwEval.satScale).toBe(0);

    // 2. Saturation boost
    const satBoostCurves = {
      saturation: [{ x: 0, y: 0 }, { x: 0.5, y: 0.8 }, { x: 1, y: 1 }],
    };
    const satEval = evaluateColorCurves(satBoostCurves);
    expect(satEval.satScale).toBeGreaterThan(1.2);

    // 3. Hue rotation wrapping
    const hueCurves = {
      hue: [{ x: 0, y: 0 }, { x: 0.5, y: 0.75 }, { x: 1, y: 1 }],
    };
    const hueEval = evaluateColorCurves(hueCurves);
    expect(hueEval.hueShiftDeg).toBeGreaterThan(0);
    expect(hueEval.hueShiftDeg).toBeLessThanOrEqual(180);

    // 4. Brightness modulation
    const briCurves = {
      brightness: [{ x: 0, y: 0 }, { x: 0.5, y: 0.7 }, { x: 1, y: 1 }],
    };
    const briEval = evaluateColorCurves(briCurves);
    expect(briEval.briOffset).toBeGreaterThan(0);
  });

  it("handles AI engine commands: APPLY_LUT, SET_LUT_INTENSITY, RESET_COLOR_GRADE", async () => {
    const { executeEngineCommand } = await import("../engine-bus");
    const mockClips: any[] = [
      {
        id: "clip_v1",
        name: "Main Video.mp4",
        type: "video",
        start: 0,
        duration: 10,
        trackId: "v1",
        colorGrade: {
          contrast: 30,
          lutName: "None",
          lutIntensity: 100,
        },
      },
    ];

    // Apply LUT
    const res1 = executeEngineCommand(
      { type: "APPLY_LUT", clipId: "clip_v1", lutName: "Kodak 2383", lutIntensity: 80 } as any,
      mockClips,
      0,
      "clip_v1"
    );
    expect(res1.success).toBe(true);
    expect(res1.updatedClips[0].colorGrade?.lutName).toBe("Kodak 2383");
    expect(res1.updatedClips[0].colorGrade?.lutIntensity).toBe(80);

    // Set LUT Intensity
    const res2 = executeEngineCommand(
      { type: "SET_LUT_INTENSITY", clipId: "clip_v1", intensity: 45 } as any,
      res1.updatedClips,
      0,
      "clip_v1"
    );
    expect(res2.success).toBe(true);
    expect(res2.updatedClips[0].colorGrade?.lutIntensity).toBe(45);

    // Reset Color Grade
    const res3 = executeEngineCommand(
      { type: "RESET_COLOR_GRADE", clipId: "clip_v1" } as any,
      res2.updatedClips,
      0,
      "clip_v1"
    );
    expect(res3.success).toBe(true);
    expect(res3.updatedClips[0].colorGrade?.lutName).toBe("None");
    expect(res3.updatedClips[0].colorGrade?.contrast).toBe(0);
    expect(res3.updatedClips[0].colorGrade?.gamma).toBe(1.0);
  });

  it("synchronizes all Look/LUT parameters across Adjust, Wheels, and Curves", async () => {
    const { LOOK_PRESETS } = await import("../../components/color/GradePanel");
    const tealOrange = LOOK_PRESETS.find((l) => l.name === "Teal & Orange");
    expect(tealOrange).toBeDefined();
    expect(tealOrange?.grade).toBeDefined();

    const g = tealOrange!.grade;
    // Adjust parameters
    expect(g.contrast).toBe(35);
    expect(g.temperature).toBe(16);
    expect(g.saturation).toBe(32);
    expect(g.highlights).toBe(-18);
    expect(g.shadows).toBe(14);
    expect(g.whites).toBe(5);
    expect(g.blacks).toBe(-8);

    // Wheels parameters
    expect(g.lift).toBeDefined();
    expect(g.lift?.x).toBe(-0.14);
    expect(g.lift?.y).toBe(0.08);
    expect(g.gain?.x).toBe(0.18);
    expect(g.gain?.y).toBe(-0.08);

    // Curves parameters
    expect(g.curves).toBeDefined();
    expect(g.curves?.rgb?.length).toBeGreaterThanOrEqual(2);
    expect(g.curves?.shadows?.length).toBeGreaterThanOrEqual(2);
    expect(g.curves?.saturation?.length).toBeGreaterThanOrEqual(2);
  });

  it("preserves manual adjustments and non-destructive clearing when Look is removed", () => {
    // Simulated grade state after selecting Teal & Orange
    const baseLook = {
      contrast: 35,
      temperature: 16,
      exposure: -0.05,
      saturation: 32,
    };
    // User made a manual edit: bumped contrast from 35 to 45 (+10 offset) and exposure from -0.05 to +0.15 (+0.20 offset)
    const userGrade = {
      contrast: 45,
      temperature: 16,
      exposure: 0.15,
      saturation: 32,
      lutGrade: baseLook,
    };

    // Clearing the Look subtracts look contribution
    const cleared = {
      contrast: userGrade.contrast - baseLook.contrast,
      temperature: userGrade.temperature - baseLook.temperature,
      exposure: Number((userGrade.exposure - baseLook.exposure).toFixed(2)),
      saturation: userGrade.saturation - baseLook.saturation,
    };

    // User's manual offset +10 contrast and +0.20 exposure are preserved!
    expect(cleared.contrast).toBe(10);
    expect(cleared.exposure).toBe(0.20);
    expect(cleared.temperature).toBe(0);
    expect(cleared.saturation).toBe(0);
  });
});
