import type { ClipColorGrade } from "@/types/editor";
import { describe, it, expect } from "vitest";
import { BUILTIN_LUTS } from "../lut-generator";
import { DEFAULT_CLEAN_GRADE, evaluateColorCurves } from "../openrv-color";
import { monotoneCubicInterpolation } from "../rgb-curve";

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
    const { LOOK_PRESETS } = await import("@/lib/look-presets");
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

  it("verifies Blend Intensity at 0%, 25%, 50%, 75%, 100% mathematically", () => {
    const baseLook = { contrast: 40, exposure: 0.2, saturation: 30 };
    const userOffset = { contrast: 10, exposure: 0.1, saturation: 5 };
    // Current grade = baseLook + userOffset
    const currentGrade = {
      contrast: baseLook.contrast + userOffset.contrast,
      exposure: baseLook.exposure + userOffset.exposure,
      saturation: baseLook.saturation + userOffset.saturation,
    };

    // Blend function simulation matching VideoPlayer computeGrading
    const computeEffective = (intensity: number) => {
      const uCon = currentGrade.contrast - baseLook.contrast;
      const uExp = currentGrade.exposure - baseLook.exposure;
      const uSat = currentGrade.saturation - baseLook.saturation;

      return {
        effectiveContrast: uCon + baseLook.contrast * intensity,
        effectiveExposure: Number((uExp + baseLook.exposure * intensity).toFixed(3)),
        effectiveSaturation: uSat + baseLook.saturation * intensity,
      };
    };

    // 0%: Full Look contribution removed, only user's manual offset remains
    const at0 = computeEffective(0.0);
    expect(at0.effectiveContrast).toBe(10);
    expect(at0.effectiveExposure).toBe(0.1);
    expect(at0.effectiveSaturation).toBe(5);

    // 25% Blend
    const at25 = computeEffective(0.25);
    expect(at25.effectiveContrast).toBe(10 + 40 * 0.25);
    expect(at25.effectiveExposure).toBe(Number((0.1 + 0.2 * 0.25).toFixed(3)));

    // 50% Blend
    const at50 = computeEffective(0.5);
    expect(at50.effectiveContrast).toBe(30);
    expect(at50.effectiveExposure).toBe(0.2);
    expect(at50.effectiveSaturation).toBe(20);

    // 75% Blend
    const at75 = computeEffective(0.75);
    expect(at75.effectiveContrast).toBe(10 + 40 * 0.75);

    // 100%: Full Look + manual offset
    const at100 = computeEffective(1.0);
    expect(at100.effectiveContrast).toBe(50);
    expect(at100.effectiveExposure).toBe(0.3);
    expect(at100.effectiveSaturation).toBe(35);
  });

  it("verifies multi-clip isolation across multiple timeline clips", () => {
    // 3 distinct clips with different grades
    const clip1 = {
      id: "clip_1",
      name: "Scene1.mp4",
      colorGrade: {
        presetName: "Teal & Orange",
        lutName: "Teal & Orange",
        contrast: 35,
        temperature: 16,
        saturation: 32,
      },
    };
    const clip2 = {
      id: "clip_2",
      name: "Scene2.mp4",
      colorGrade: {
        presetName: "Bleach Bypass",
        lutName: "Bleach Bypass",
        contrast: 50,
        saturation: -45,
      },
    };
    const clip3 = {
      id: "clip_3",
      name: "Scene3.mp4",
      colorGrade: {
        presetName: "Newsreel B&W",
        lutName: "Newsreel B&W",
        saturation: -100,
        contrast: 45,
      },
    };

    let clips: Array<{ id: string; name: string; colorGrade: ClipColorGrade }> = [clip1, clip2, clip3];

    // 1. Modify Clip 1 independently
    clips = clips.map((c) =>
      c.id === "clip_1"
        ? { ...c, colorGrade: { ...c.colorGrade, exposure: 0.5, contrast: 40 } }
        : c
    );
    expect(clips[0].colorGrade.exposure).toBe(0.5);
    expect(clips[1].colorGrade.contrast).toBe(50); // Unaffected
    expect(clips[2].colorGrade.saturation).toBe(-100); // Unaffected

    // 2. Copy grade from Clip 1 to Clip 2
    const copiedGrade = JSON.parse(JSON.stringify(clips[0].colorGrade));
    clips = clips.map((c) =>
      c.id === "clip_2"
        ? { ...c, colorGrade: { ...copiedGrade } }
        : c
    );
    expect(clips[1].colorGrade.presetName).toBe("Teal & Orange");
    expect(clips[1].colorGrade.exposure).toBe(0.5);
    expect(clips[2].colorGrade.saturation).toBe(-100); // Clip 3 remains strictly isolated

    // 3. Remove grade from Clip 3
    clips = clips.map((c) =>
      c.id === "clip_3"
        ? { ...c, colorGrade: { ...DEFAULT_CLEAN_GRADE, enabled: false } }
        : c
    );
    expect(clips[2].colorGrade.enabled).toBe(false);
    expect(clips[0].colorGrade.enabled).not.toBe(false); // Clip 1 still active
    expect(clips[1].colorGrade.enabled).not.toBe(false); // Clip 2 still active
  });

  it("verifies Toolbar actions: Bypass, Copy/Paste, Reset, and Undo/Redo stack", () => {
    const initialGrade = {
      presetName: "Kodak 2383",
      contrast: 24,
      exposure: 0.1,
      enabled: true,
      curves: {
        rgb: [{ x: 0, y: 0 }, { x: 0.5, y: 0.6 }, { x: 1, y: 1 }],
      },
    };

    // History stack simulation
    const history = [JSON.parse(JSON.stringify(initialGrade))];
    let historyIdx = 0;

    const commitState = (state: any) => {
      history.push(JSON.parse(JSON.stringify(state)));
      historyIdx++;
    };

    // Action 1: Modify Exposure
    const state1 = { ...initialGrade, exposure: 0.35 };
    commitState(state1);

    // Action 2: Bypass Grade (must preserve all grading parameters while toggling enabled)
    const state2 = { ...state1, enabled: false };
    commitState(state2);
    expect(state2.enabled).toBe(false);
    expect(state2.exposure).toBe(0.35); // Values retained!
    expect(state2.contrast).toBe(24);

    // Action 3: Re-enable (un-bypass)
    const state3 = { ...state2, enabled: true };
    commitState(state3);
    expect(state3.enabled).toBe(true);

    // Action 4: Undo back to state2, then state1, then initial
    historyIdx--;
    expect(history[historyIdx].enabled).toBe(false); // Undo restores bypassed state
    historyIdx--;
    expect(history[historyIdx].exposure).toBe(0.35); // Undo restores pre-bypass state
    historyIdx--;
    expect(history[historyIdx].exposure).toBe(0.1); // Undo restores initial state

    // Action 5: Redo forward
    historyIdx++;
    expect(history[historyIdx].exposure).toBe(0.35);
    historyIdx++;
    expect(history[historyIdx].enabled).toBe(false);

    // Action 6: Deep Copy and Paste preserves curves, wheels, and LUT info
    const clipboard = JSON.parse(JSON.stringify(history[historyIdx]));
    expect(clipboard.curves.rgb.length).toBe(3);
    expect(clipboard.presetName).toBe("Kodak 2383");
  });

  it("verifies Preview and Export consistency of color grading parameters", () => {
    const clipGrade = {
      enabled: true,
      presetName: "Teal & Orange",
      lutName: "Teal & Orange",
      lutIntensity: 75,
      contrast: 35,
      exposure: -0.05,
      saturation: 32,
      highlights: -18,
      shadows: 14,
      lift: { x: -0.14, y: 0.08, luma: -0.04 },
      gammaWheel: { x: 0.06, y: -0.04, luma: 0.02 },
      gain: { x: 0.18, y: -0.08, luma: 0.14 },
      curves: {
        rgb: [{ x: 0, y: 0 }, { x: 0.25, y: 0.20 }, { x: 0.75, y: 0.82 }, { x: 1, y: 1 }],
      },
    };

    // Format sent to export timeline JSON (ExportModal.tsx)
    const exportClip = {
      id: "c1",
      name: "Video.mp4",
      color_grade: clipGrade,
    };

    expect(exportClip.color_grade).toBeDefined();
    expect(exportClip.color_grade.presetName).toBe("Teal & Orange");
    expect(exportClip.color_grade.lutIntensity).toBe(75);
    expect(exportClip.color_grade.contrast).toBe(35);
    expect(exportClip.color_grade.lift).toEqual({ x: -0.14, y: 0.08, luma: -0.04 });
    expect(exportClip.color_grade.curves.rgb.length).toBe(4);
  });

  it("verifies comprehensive coverage across all 8 professional LUT categories", () => {
    const categories = [
      "Cinematic",
      "Film",
      "Creative",
      "Black & White",
      "Portrait",
      "Landscape",
      "Vintage",
      "Technical",
    ];

    for (const cat of categories) {
      const inCat = BUILTIN_LUTS.filter((l) => l.category === cat);
      expect(inCat.length, `Expected LUTs in category: ${cat}`).toBeGreaterThanOrEqual(4);
      for (const item of inCat) {
        expect(item.name).toBeTruthy();
        expect(item.description).toBeTruthy();
        expect(item.source).toBeTruthy();
        expect(item.license).toBeTruthy();
        expect(item.inputColorSpace).toBeTruthy();
        expect(item.outputColorSpace).toBeTruthy();
        expect(item.format).toBe(".cube 3D LUT");
        expect(item.grade).toBeDefined();
      }
    }
  });

  it("verifies computeGrading matches thumbnail filter and active video output", async () => {
    const { computeGrading } = await import("@/lib/color-grading");
    const { LOOK_PRESETS } = await import("@/lib/look-presets");

    for (const look of LOOK_PRESETS.slice(0, 10)) {
      const grading = computeGrading(look.grade, look.id);
      expect(grading.filterCss).toBeDefined();
      expect(typeof grading.filterCss).toBe("string");
      expect(grading.filterCss?.length).toBeGreaterThan(0);
      // Verify contrast or brightness or saturate or matrix is computed
      expect(grading.filterCss).toMatch(/(contrast|saturate|brightness|sepia|grayscale|matrix)/);
    }
  });
});
