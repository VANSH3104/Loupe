/**
 * Clip color grade evaluation shared by the preview, the grade panel and export.
 * Kept free of React so tests and export can load it without the player UI.
 */
import { BUILTIN_LUTS } from "@/lib/lut-generator";
import { LOOK_PRESETS } from "@/lib/look-presets";
import { monotoneCubicInterpolation } from "#/lib/rgb-curve/utils/curve";
import {
  GRADING_CURVE_COEFFS,
  GRADING_LIMITS,
  GRADING_WHEEL_WEIGHTS,
} from "@/lib/grading-constants";

interface CurvePoint {
  x: number;
  y: number;
}

function evaluateCurve(
  points?: CurvePoint[],
  samples: number = 64,
  masterCurve?: CurvePoint[],
  toneCurves?: {
    shadows?: CurvePoint[];
    midtones?: CurvePoint[];
    highlights?: CurvePoint[];
  }
): string | undefined {
  const hasPoints = points && points.length >= 2;
  const hasMaster = masterCurve && masterCurve.length >= 2;
  const hasShadows = toneCurves?.shadows && toneCurves.shadows.length >= 2;
  const hasMidtones = toneCurves?.midtones && toneCurves.midtones.length >= 2;
  const hasHighlights = toneCurves?.highlights && toneCurves.highlights.length >= 2;

  const isPtsId = !hasPoints || points!.every((p) => Math.abs(p.x - p.y) < 0.015);
  const isMasterId = !hasMaster || masterCurve!.every((p) => Math.abs(p.x - p.y) < 0.015);
  const isShadowsId = !hasShadows || toneCurves!.shadows!.every((p) => Math.abs(p.x - p.y) < 0.015);
  const isMidtonesId = !hasMidtones || toneCurves!.midtones!.every((p) => Math.abs(p.x - p.y) < 0.015);
  const isHighlightsId = !hasHighlights || toneCurves!.highlights!.every((p) => Math.abs(p.x - p.y) < 0.015);

  if (isPtsId && isMasterId && isShadowsId && isMidtonesId && isHighlightsId) return undefined;

  // Convert 0.0-1.0 points to 0-255 for monotone cubic spline
  const pts255 = hasPoints && !isPtsId ? points!.map((p) => ({ x: p.x * 255, y: p.y * 255 })) : null;
  const master255 = hasMaster && !isMasterId ? masterCurve!.map((p) => ({ x: p.x * 255, y: p.y * 255 })) : null;
  const shadows255 = hasShadows && !isShadowsId ? toneCurves!.shadows!.map((p) => ({ x: p.x * 255, y: p.y * 255 })) : null;
  const midtones255 = hasMidtones && !isMidtonesId ? toneCurves!.midtones!.map((p) => ({ x: p.x * 255, y: p.y * 255 })) : null;
  const highlights255 = hasHighlights && !isHighlightsId ? toneCurves!.highlights!.map((p) => ({ x: p.x * 255, y: p.y * 255 })) : null;

  const values: number[] = [];
  for (let i = 0; i < samples; i++) {
    const t = i / (samples - 1);
    let val255 = t * 255;

    // Apply master RGB curve
    if (master255) {
      val255 = monotoneCubicInterpolation(master255, val255);
    }

    // Apply tonal range curves (Shadows, Midtones, Highlights)
    if (shadows255 && t < 0.6) {
      const w = Math.max(0, 1 - t / 0.5);
      const delta = monotoneCubicInterpolation(shadows255, t * 255) - t * 255;
      val255 += delta * w;
    }
    if (midtones255) {
      const w = Math.max(0, 1 - Math.abs(t - 0.5) / 0.4);
      const delta = monotoneCubicInterpolation(midtones255, t * 255) - t * 255;
      val255 += delta * w;
    }
    if (highlights255 && t > 0.4) {
      const w = Math.max(0, (t - 0.4) / 0.5);
      const delta = monotoneCubicInterpolation(highlights255, t * 255) - t * 255;
      val255 += delta * w;
    }

    // Apply individual channel curve (R, G, or B)
    if (pts255) {
      val255 = monotoneCubicInterpolation(pts255, val255);
    }

    const val = Math.max(0, Math.min(1, val255 / 255));
    values.push(Number(val.toFixed(4)));
  }

  return values.join(" ");
}

export function mergeColorGrades(baseCg?: any, adjCg?: any) {
  if (!adjCg || adjCg.enabled === false) return baseCg;
  if (!baseCg || baseCg.enabled === false) return adjCg;

  return {
    ...baseCg,
    ...adjCg,
    presetName: adjCg.presetName !== undefined ? adjCg.presetName : baseCg.presetName,
    exposure: (baseCg.exposure || 0) + (adjCg.exposure || 0),
    brightness: (baseCg.brightness || 0) + (adjCg.brightness || 0),
    contrast: (baseCg.contrast || 0) + (adjCg.contrast || 0),
    highlights: (baseCg.highlights || 0) + (adjCg.highlights || 0),
    shadows: (baseCg.shadows || 0) + (adjCg.shadows || 0),
    temperature: (baseCg.temperature || 0) + (adjCg.temperature || 0),
    tint: (baseCg.tint || 0) + (adjCg.tint || 0),
    saturation: (baseCg.saturation || 0) + (adjCg.saturation || 0),
    vibrance: (baseCg.vibrance || 0) + (adjCg.vibrance || 0),
    gamma: (baseCg.gamma || 1.0) * (adjCg.gamma || 1.0),
    lift: {
      x: (baseCg.lift?.x || 0) + (adjCg.lift?.x || 0),
      y: (baseCg.lift?.y || 0) + (adjCg.lift?.y || 0),
      luma: (baseCg.lift?.luma || 0) + (adjCg.lift?.luma || 0),
    },
    gammaWheel: {
      x: (baseCg.gammaWheel?.x || 0) + (adjCg.gammaWheel?.x || 0),
      y: (baseCg.gammaWheel?.y || 0) + (adjCg.gammaWheel?.y || 0),
      luma: (baseCg.gammaWheel?.luma || 0) + (adjCg.gammaWheel?.luma || 0),
    },
    gain: {
      x: (baseCg.gain?.x || 0) + (adjCg.gain?.x || 0),
      y: (baseCg.gain?.y || 0) + (adjCg.gain?.y || 0),
      luma: (baseCg.gain?.luma || 0) + (adjCg.gain?.luma || 0),
    },
    offset: {
      x: (baseCg.offset?.x || 0) + (adjCg.offset?.x || 0),
      y: (baseCg.offset?.y || 0) + (adjCg.offset?.y || 0),
      luma: (baseCg.offset?.luma || 0) + (adjCg.offset?.luma || 0),
    },
    curves: adjCg.curves !== undefined ? adjCg.curves : baseCg.curves,
    lutName: adjCg.lutName !== undefined ? adjCg.lutName : baseCg.lutName,
    lutIntensity: adjCg.lutIntensity ?? baseCg.lutIntensity,
    enabled: true,
  };
}

export interface GradingResult {
  filterCss: string | undefined;
  /** `filterCss` plus the SVG curve filter, for elements that accept `url(#...)`. */
  imageFilterCss: string | undefined;
  matrixValues: string | undefined;
  filterId: string | undefined;
  curveTables: { r: string; g: string; b: string } | undefined;
}

const gradingMemoCache = new Map<string, GradingResult>();

export function computeGrading(inputCg?: any, id: string = "default"): GradingResult {
  if (!inputCg || inputCg.enabled === false) {
    return { filterCss: undefined, imageFilterCss: undefined, matrixValues: undefined, filterId: undefined, curveTables: undefined };
  }

  // Fast memoization: avoid expensive regex/spline recalculation when grade has not changed
  let curvesKey = "";
  if (inputCg.curves) {
    const c = inputCg.curves;
    curvesKey = (c.rgb ? `rgb:${c.rgb.length}:${c.rgb[0]?.y}:${c.rgb[c.rgb.length - 1]?.y}:${c.rgb[1]?.x}:${c.rgb[1]?.y}` : "") +
      (c.midtones ? `m:${c.midtones.length}:${c.midtones[1]?.x}:${c.midtones[1]?.y}` : "") +
      (c.shadows ? `s:${c.shadows.length}:${c.shadows[1]?.x}:${c.shadows[1]?.y}` : "") +
      (c.highlights ? `h:${c.highlights.length}:${c.highlights[1]?.x}:${c.highlights[1]?.y}` : "") +
      (c.r ? `r:${c.r.length}:${c.r[1]?.x}:${c.r[1]?.y}` : "") +
      (c.g ? `g:${c.g.length}:${c.g[1]?.x}:${c.g[1]?.y}` : "") +
      (c.b ? `b:${c.b.length}:${c.b[1]?.x}:${c.b[1]?.y}` : "") +
      (c.saturation ? `sat:${c.saturation.length}:${c.saturation[1]?.x}:${c.saturation[1]?.y}` : "") +
      (c.hue ? `hue:${c.hue.length}:${c.hue[1]?.x}:${c.hue[1]?.y}` : "") +
      (c.brightness ? `bri:${c.brightness.length}:${c.brightness[1]?.x}:${c.brightness[1]?.y}` : "");
  }

  const cacheKey = id + ":" + (inputCg.lutName || "") + ":" + (inputCg.presetName || "") + ":" +
    (inputCg.filterCss || "") + ":" +
    (inputCg.lutIntensity ?? 100) + ":" + (inputCg.exposure ?? 0) + ":" + (inputCg.contrast ?? 0) + ":" +
    (inputCg.brightness ?? 0) + ":" + (inputCg.temperature ?? 0) + ":" + (inputCg.tint ?? 0) + ":" +
    (inputCg.saturation ?? 0) + ":" + (inputCg.vibrance ?? 0) + ":" + (inputCg.highlights ?? 0) + ":" +
    (inputCg.shadows ?? 0) + ":" + (typeof inputCg.gamma === "number" ? inputCg.gamma : 1) + ":" +
    (inputCg.lift?.x ?? 0) + "," + (inputCg.lift?.y ?? 0) + "," + (inputCg.lift?.luma ?? 0) + ":" +
    (inputCg.gain?.x ?? 0) + "," + (inputCg.gain?.y ?? 0) + "," + (inputCg.gain?.luma ?? 0) + ":" +
    (inputCg.gammaWheel?.x ?? (typeof inputCg.gamma === "object" ? inputCg.gamma?.x ?? 0 : 0)) + "," +
    (inputCg.gammaWheel?.y ?? (typeof inputCg.gamma === "object" ? inputCg.gamma?.y ?? 0 : 0)) + "," +
    (inputCg.gammaWheel?.luma ?? (typeof inputCg.gamma === "object" ? inputCg.gamma?.luma ?? 0 : 0)) + ":" +
    curvesKey;

  const cached = gradingMemoCache.get(cacheKey);
  if (cached) return cached;

  let cg = { ...inputCg };

  // 1. 3D LUT Evaluation & Dynamic Blend Intensity (0% - 100%)
  let lutContrast = 0;
  let lutSaturation = 0;
  let lutBrightness = 0;
  let lutHueRotate = 0;
  let lutSepia = 0;
  let lutGrayscale = 0;
  let lutTemp = 0;
  let lutTint = 0;
  let lutExposure = 0;
  let lutLiftX = 0, lutLiftY = 0, lutLiftLuma = 0;
  let lutGammaX = 0, lutGammaY = 0, lutGammaLuma = 0;
  let lutGainX = 0, lutGainY = 0, lutGainLuma = 0;

  const lutIntensity = typeof cg.lutIntensity === "number" ? Math.max(0, Math.min(100, cg.lutIntensity)) : 100;
  const intensity = lutIntensity / 100;
  const isLutActive = Boolean((cg.lutName && cg.lutName !== "None") || (cg.presetName && cg.presetName !== "Natural Rec.709") || cg.filterCss) && intensity > 0.005;

  let isExplicitLook = false;
  let lookContrast = 0;
  let lookTemp = 0;
  let lookTint = 0;
  let lookExposure = 0;
  let lookBrightness = 0;
  let lookSat = 0;
  let lookLiftX = 0;
  let lookLiftY = 0;
  let lookLiftLuma = 0;
  let lookGammaX = 0;
  let lookGammaY = 0;
  let lookGammaLuma = 0;
  let lookGainX = 0;
  let lookGainY = 0;
  let lookGainLuma = 0;

  if (isLutActive && intensity > 0) {
    const norm = (s?: string) => (s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    const targetLut = norm(cg.lutName);
    const targetPreset = norm(cg.presetName);
    const matchedLut = BUILTIN_LUTS.find(
      (l) => (targetLut && (norm(l.name) === targetLut || norm(l.id) === targetLut || norm(l.grade?.lutName) === targetLut)) ||
             (targetPreset && (norm(l.name) === targetPreset || norm(l.id) === targetPreset))
    );
    const matchedLook = LOOK_PRESETS.find(
      (l) => (targetLut && (norm(l.name) === targetLut || norm(l.id) === targetLut || norm(l.grade?.lutName) === targetLut)) ||
             (targetPreset && (norm(l.name) === targetPreset || norm(l.id) === targetPreset || norm(l.grade?.presetName) === targetPreset))
    );
    const matchedPreview = cg.filterCss || (cg.lutGrade as any)?.filterCss || (cg.lutGrade as any)?.previewFilterCss || matchedLut?.previewFilterCss || matchedLook?.previewFilterCss;
    const matchedGrade = (cg.lutGrade as any) || matchedLut?.grade || matchedLook?.grade;

    isExplicitLook = Boolean(
      matchedGrade && (
        matchedGrade.contrast !== undefined ||
        matchedGrade.temperature !== undefined ||
        matchedGrade.exposure !== undefined ||
        matchedGrade.saturation !== undefined ||
        matchedGrade.lift !== undefined ||
        matchedGrade.curves !== undefined
      )
    );

    if (isExplicitLook && matchedGrade) {
      lookContrast = matchedGrade.contrast ?? 0;
      lookTemp = matchedGrade.temperature ?? 0;
      lookTint = matchedGrade.tint ?? 0;
      lookExposure = matchedGrade.exposure ?? 0;
      lookBrightness = matchedGrade.brightness ?? 0;
      lookSat = matchedGrade.saturation !== undefined
        ? (matchedGrade.saturation > 100 ? matchedGrade.saturation - 100 : matchedGrade.saturation)
        : 0;
      if (matchedGrade.lift) {
        lookLiftX = matchedGrade.lift.x ?? 0;
        lookLiftY = matchedGrade.lift.y ?? 0;
        lookLiftLuma = matchedGrade.lift.luma ?? (matchedGrade.liftLuma ? matchedGrade.liftLuma / 100 : 0);
      }
      if (matchedGrade.gamma) {
        lookGammaX = typeof matchedGrade.gamma === "object" ? (matchedGrade.gamma.x ?? 0) : 0;
        lookGammaY = typeof matchedGrade.gamma === "object" ? (matchedGrade.gamma.y ?? 0) : 0;
        lookGammaLuma = typeof matchedGrade.gamma === "object" ? (matchedGrade.gamma.luma ?? 0) : (matchedGrade.gammaLuma ? matchedGrade.gammaLuma / 100 : 0);
      }
      if (matchedGrade.gain) {
        lookGainX = matchedGrade.gain.x ?? 0;
        lookGainY = matchedGrade.gain.y ?? 0;
        lookGainLuma = matchedGrade.gain.luma ?? (matchedGrade.gainLuma ? matchedGrade.gainLuma / 100 : 0);
      }
    } else if (matchedPreview) {
      // LUT-only file (e.g. raw .cube) where parameters are not decomposed into sliders
      const conMatch = matchedPreview.match(/contrast\((\d+)%\)/);
      if (conMatch?.[1]) lutContrast = (parseInt(conMatch[1], 10) - 100) * intensity;

      const satMatch = matchedPreview.match(/saturate\((\d+)%\)/);
      if (satMatch?.[1]) lutSaturation = (parseInt(satMatch[1], 10) - 100) * intensity;

      const briMatch = matchedPreview.match(/brightness\((\d+)%\)/);
      if (briMatch?.[1]) lutBrightness = (parseInt(briMatch[1], 10) - 100) * intensity;

      const hueMatch = matchedPreview.match(/hue-rotate\((-?\d+)deg\)/);
      if (hueMatch?.[1]) lutHueRotate = parseInt(hueMatch[1], 10) * intensity;

      const sepMatch = matchedPreview.match(/sepia\((\d+)%\)/);
      if (sepMatch?.[1]) lutSepia = parseInt(sepMatch[1], 10) * intensity;

      const grayMatch = matchedPreview.match(/grayscale\((\d+)%\)/);
      if (grayMatch?.[1]) lutGrayscale = parseInt(grayMatch[1], 10) * intensity;
    }
  }

  // 2. Base Adjustments with Look Blend Intensity
  let temp: number;
  let tint: number;
  let exposure: number;
  let baseContrast: number;
  let briAdjustment: number;
  let satPercent: number;

  if (isExplicitLook) {
    const userTemp = (cg.temperature || 0) - lookTemp;
    temp = userTemp + lookTemp * intensity;

    const userTint = (cg.tint || 0) - lookTint;
    tint = userTint + lookTint * intensity;

    const userExp = (cg.exposure || 0) - lookExposure;
    exposure = userExp + lookExposure * intensity;

    const userCon = (cg.contrast || 0) - lookContrast;
    baseContrast = userCon + lookContrast * intensity;

    const userBri = (cg.brightness || 0) - lookBrightness;
    briAdjustment = userBri + lookBrightness * intensity;

    const rawSat = cg.saturation !== undefined ? (cg.saturation > 100 ? cg.saturation - 100 : cg.saturation) : 0;
    const userSat = rawSat - lookSat;
    satPercent = 100 + userSat + lookSat * intensity;
  } else {
    temp = (cg.temperature || 0) + lutTemp;
    tint = (cg.tint || 0) + lutTint;
    exposure = (cg.exposure || 0) + lutExposure;
    baseContrast = (cg.contrast || 0);
    briAdjustment = (cg.brightness || 0) + lutBrightness;
    if (cg.saturation !== undefined) {
      if (cg.saturation > 100) {
        satPercent = cg.saturation;
      } else if (cg.saturation >= -100 && cg.saturation <= 100 && cg.saturation !== 100) {
        satPercent = 100 + cg.saturation;
      } else {
        satPercent = cg.saturation;
      }
    } else {
      satPercent = 100;
    }
  }

  const vibrance = cg.vibrance || 0;

  // 3. Color Wheels (Lift, Gamma, Gain, Offset) Evaluation
  const gammaObj = (cg.gammaWheel && typeof cg.gammaWheel === "object")
    ? cg.gammaWheel
    : (cg.gamma && typeof cg.gamma === "object")
    ? cg.gamma
    : null;
  const liftObj = cg.lift && typeof cg.lift === "object" ? cg.lift : null;
  const gainObj = cg.gain && typeof cg.gain === "object" ? cg.gain : null;
  const offsetObj = cg.offset && typeof cg.offset === "object" ? cg.offset : null;

  let lx: number;
  let ly: number;
  let liftLuma: number;
  let mx: number;
  let my: number;
  let gammaLuma: number;
  let gx: number;
  let gy: number;
  let gainLuma: number;
  const offsetLuma = (offsetObj?.luma ?? (cg.offsetLuma ? cg.offsetLuma / 100 : 0));
  const ox = offsetObj?.x || 0;
  const oy = offsetObj?.y || 0;

  if (isExplicitLook) {
    const rawLiftLuma = liftObj?.luma ?? (cg.liftLuma ? cg.liftLuma / 100 : 0);
    const userLiftX = (liftObj?.x || 0) - lookLiftX;
    const userLiftY = (liftObj?.y || 0) - lookLiftY;
    const userLiftLuma = rawLiftLuma - lookLiftLuma;
    lx = userLiftX + lookLiftX * intensity;
    ly = userLiftY + lookLiftY * intensity;
    liftLuma = userLiftLuma + lookLiftLuma * intensity;

    const rawGammaLuma = gammaObj?.luma ?? (cg.gammaLuma ? cg.gammaLuma / 100 : 0);
    const userGammaX = (gammaObj?.x || 0) - lookGammaX;
    const userGammaY = (gammaObj?.y || 0) - lookGammaY;
    const userGammaLuma = rawGammaLuma - lookGammaLuma;
    mx = userGammaX + lookGammaX * intensity;
    my = userGammaY + lookGammaY * intensity;
    gammaLuma = userGammaLuma + lookGammaLuma * intensity;

    const rawGainLuma = gainObj?.luma ?? (cg.gainLuma ? cg.gainLuma / 100 : 0);
    const userGainX = (gainObj?.x || 0) - lookGainX;
    const userGainY = (gainObj?.y || 0) - lookGainY;
    const userGainLuma = rawGainLuma - lookGainLuma;
    gx = userGainX + lookGainX * intensity;
    gy = userGainY + lookGainY * intensity;
    gainLuma = userGainLuma + lookGainLuma * intensity;
  } else {
    liftLuma = (liftObj?.luma ?? (cg.liftLuma ? cg.liftLuma / 100 : 0)) + lutLiftLuma;
    gammaLuma = (gammaObj?.luma ?? (cg.gammaLuma ? cg.gammaLuma / 100 : 0)) + lutGammaLuma;
    gainLuma = (gainObj?.luma ?? (cg.gainLuma ? cg.gainLuma / 100 : 0)) + lutGainLuma;
    lx = (liftObj?.x || 0) + lutLiftX;
    ly = (liftObj?.y || 0) + lutLiftY;
    mx = (gammaObj?.x || 0) + lutGammaX;
    my = (gammaObj?.y || 0) + lutGammaY;
    gx = (gainObj?.x || 0) + lutGainX;
    gy = (gainObj?.y || 0) + lutGainY;
  }

  // Wheel chromaticity influence on color temperature, tint, and hue
  // Right (+X) = Red/Warm, Left (-X) = Cyan/Cool
  const netWarmCool =
    lx * GRADING_WHEEL_WEIGHTS.lift +
    mx * GRADING_WHEEL_WEIGHTS.gamma +
    gx * GRADING_WHEEL_WEIGHTS.gain +
    ox * GRADING_WHEEL_WEIGHTS.offset;
  // Down (+Y) = Magenta/Blue, Up (-Y) = Green/Yellow
  const netTint =
    -ly * GRADING_WHEEL_WEIGHTS.lift -
    my * GRADING_WHEEL_WEIGHTS.gamma -
    gy * GRADING_WHEEL_WEIGHTS.gain -
    oy * GRADING_WHEEL_WEIGHTS.offset;

  temp += netWarmCool * GRADING_WHEEL_WEIGHTS.tempScale;
  tint += netTint * GRADING_WHEEL_WEIGHTS.tintScale;

  const wheelHueShift = (Math.abs(netTint) > GRADING_WHEEL_WEIGHTS.hueDeadzone || Math.abs(netWarmCool) > GRADING_WHEEL_WEIGHTS.hueDeadzone)
    ? Math.atan2(netTint, netWarmCool) * (180 / Math.PI) * GRADING_WHEEL_WEIGHTS.hueShiftScale
    : 0;

  // 4. Tone Curves Evaluation (Master RGB, R, G, B)
  const masterPoints = cg.curves?.rgb;
  // Generate SVG table values for hardware accelerated SVG curves
  const toneCurves = {
    shadows: cg.curves?.shadows,
    midtones: cg.curves?.midtones,
    highlights: cg.curves?.highlights,
  };
  const rTable = evaluateCurve(cg.curves?.r, 64, masterPoints, toneCurves);
  const gTable = evaluateCurve(cg.curves?.g, 64, masterPoints, toneCurves);
  const bTable = evaluateCurve(cg.curves?.b, 64, masterPoints, toneCurves);
  const filterId = `cg_filter_${id.replace(/[^a-zA-Z0-9_-]/g, "_")}`;

  const curveTables = (rTable || gTable || bTable)
    ? { r: rTable || "0 1", g: gTable || "0 1", b: bTable || "0 1" }
    : undefined;

  let curveTemp = 0;
  let curveTint = 0;
  let curveContrast = 0;
  let curveBrightness = 0;
  let curveShadowsOffset = 0;
  let curveMidtonesOffset = 0;
  let curveHighlightsOffset = 0;

  // Master RGB Curve
  if (masterPoints && masterPoints.length >= 2) {
    const isMasterId = masterPoints.every((p: any) => Math.abs(p.x - p.y) < 0.015);
    if (!isMasterId) {
      const pts255 = masterPoints.map((p: any) => ({ x: p.x * 255, y: p.y * 255 }));
      let totalDelta = 0;
      for (let i = 0; i <= 16; i++) {
        const sx = (i / 16) * 255;
        const sy = monotoneCubicInterpolation(pts255, sx);
        totalDelta += (sy - sx) / 255;
      }
      const avgDelta = totalDelta / 17;
      const y25 = monotoneCubicInterpolation(pts255, 64) / 255;
      const y75 = monotoneCubicInterpolation(pts255, 192) / 255;

      const slope = (y75 - y25) / 0.5;
      curveContrast += (slope - 1.0) * GRADING_CURVE_COEFFS.masterContrastScale;
      curveBrightness += avgDelta * GRADING_CURVE_COEFFS.masterBrightnessScale;
    }
  }

  // Tonal Range Curves: Shadows, Midtones, Highlights
  if (cg.curves?.shadows && cg.curves.shadows.length >= 2) {
    const isId = cg.curves.shadows.every((p: any) => Math.abs(p.x - p.y) < GRADING_CURVE_COEFFS.identityEpsilon);
    if (!isId) {
      const sPts = cg.curves.shadows.map((p: any) => ({ x: p.x * 255, y: p.y * 255 }));
      let shadowDelta = 0;
      let totalW = 0;
      for (let i = 0; i <= 8; i++) {
        const t = i / 16;
        const sx = t * 255;
        const sy = monotoneCubicInterpolation(sPts, sx);
        const weight = Math.max(0, 1 - t / 0.5);
        shadowDelta += ((sy - sx) / 255) * weight;
        totalW += weight;
      }
      const avgShadow = shadowDelta / (totalW || 1);
      curveShadowsOffset = avgShadow * GRADING_CURVE_COEFFS.shadowsOffsetScale;
      curveContrast -= avgShadow * GRADING_CURVE_COEFFS.shadowsContrastScale;
    }
  }

  if (cg.curves?.midtones && cg.curves.midtones.length >= 2) {
    const isId = cg.curves.midtones.every((p: any) => Math.abs(p.x - p.y) < GRADING_CURVE_COEFFS.identityEpsilon);
    if (!isId) {
      const mPts = cg.curves.midtones.map((p: any) => ({ x: p.x * 255, y: p.y * 255 }));
      let midDelta = 0;
      let totalW = 0;
      for (let i = 2; i <= 14; i++) {
        const t = i / 16;
        const sx = t * 255;
        const sy = monotoneCubicInterpolation(mPts, sx);
        const weight = Math.sin(t * Math.PI);
        midDelta += ((sy - sx) / 255) * weight;
        totalW += weight;
      }
      const avgMid = midDelta / (totalW || 1);
      curveMidtonesOffset = avgMid * GRADING_CURVE_COEFFS.midtonesOffsetScale;
      // Raising midtones gently expands tonal contrast
      curveContrast += avgMid > 0
        ? avgMid * GRADING_CURVE_COEFFS.midtonesContrastPosScale
        : avgMid * GRADING_CURVE_COEFFS.midtonesContrastNegScale;
    }
  }

  if (cg.curves?.highlights && cg.curves.highlights.length >= 2) {
    const isId = cg.curves.highlights.every((p: any) => Math.abs(p.x - p.y) < GRADING_CURVE_COEFFS.identityEpsilon);
    if (!isId) {
      const hPts = cg.curves.highlights.map((p: any) => ({ x: p.x * 255, y: p.y * 255 }));
      let highDelta = 0;
      let totalW = 0;
      for (let i = 8; i <= 16; i++) {
        const t = i / 16;
        const sx = t * 255;
        const sy = monotoneCubicInterpolation(hPts, sx);
        const weight = Math.max(0, (t - 0.5) / 0.5);
        highDelta += ((sy - sx) / 255) * weight;
        totalW += weight;
      }
      const avgHigh = highDelta / (totalW || 1);
      curveHighlightsOffset = avgHigh * GRADING_CURVE_COEFFS.highlightsOffsetScale;
      curveContrast += avgHigh * GRADING_CURVE_COEFFS.highlightsContrastScale;
    }
  }

  // Individual R, G, B curves
  if (cg.curves?.r && cg.curves.r.length >= 2) {
    const isId = cg.curves.r.every((p: any) => Math.abs(p.x - p.y) < GRADING_CURVE_COEFFS.identityEpsilon);
    if (!isId) {
      const rPts = cg.curves.r.map((p: any) => ({ x: p.x * 255, y: p.y * 255 }));
      let totalDelta = 0;
      for (let i = 0; i <= 16; i++) {
        const sx = (i / 16) * 255;
        const sy = monotoneCubicInterpolation(rPts, sx);
        totalDelta += (sy - sx) / 255;
      }
      curveTemp += (totalDelta / 17) * GRADING_CURVE_COEFFS.channelTempTintScale;
    }
  }
  if (cg.curves?.b && cg.curves.b.length >= 2) {
    const isId = cg.curves.b.every((p: any) => Math.abs(p.x - p.y) < GRADING_CURVE_COEFFS.identityEpsilon);
    if (!isId) {
      const bPts = cg.curves.b.map((p: any) => ({ x: p.x * 255, y: p.y * 255 }));
      let totalDelta = 0;
      for (let i = 0; i <= 16; i++) {
        const sx = (i / 16) * 255;
        const sy = monotoneCubicInterpolation(bPts, sx);
        totalDelta += (sy - sx) / 255;
      }
      curveTemp -= (totalDelta / 17) * GRADING_CURVE_COEFFS.channelTempTintScale;
    }
  }
  if (cg.curves?.g && cg.curves.g.length >= 2) {
    const isId = cg.curves.g.every((p: any) => Math.abs(p.x - p.y) < GRADING_CURVE_COEFFS.identityEpsilon);
    if (!isId) {
      const gPts = cg.curves.g.map((p: any) => ({ x: p.x * 255, y: p.y * 255 }));
      let totalDelta = 0;
      for (let i = 0; i <= 16; i++) {
        const sx = (i / 16) * 255;
        const sy = monotoneCubicInterpolation(gPts, sx);
        totalDelta += (sy - sx) / 255;
      }
      curveTint -= (totalDelta / 17) * GRADING_CURVE_COEFFS.channelTempTintScale;
    }
  }

  // 5. By-Color Curves (Saturation, Hue, Brightness)
  let satFactor = 1.0;
  if (cg.curves?.saturation && cg.curves.saturation.length >= 2) {
    const isIdentity = cg.curves.saturation.every((p: any) => Math.abs(p.x - p.y) < 0.015);
    if (!isIdentity) {
      const pts255 = cg.curves.saturation.map((p: any) => ({ x: p.x * 255, y: p.y * 255 }));
      let totalDelta = 0;
      for (let i = 0; i <= 16; i++) {
        const sx = (i / 16) * 255;
        const sy = monotoneCubicInterpolation(pts255, sx);
        totalDelta += (sy - sx) / 255;
      }
      const avgDelta = totalDelta / 17;
      satFactor = Math.max(0, 1.0 + avgDelta * 3.5);
    }
  }

  let hueRotateDeg = 0;
  if (cg.curves?.hue && cg.curves.hue.length >= 2) {
    const isIdentity = cg.curves.hue.every((p: any) => Math.abs(p.x - p.y) < 0.015);
    if (!isIdentity) {
      const pts255 = cg.curves.hue.map((p: any) => ({ x: p.x * 255, y: p.y * 255 }));
      let totalDelta = 0;
      for (let i = 0; i <= 16; i++) {
        const sx = (i / 16) * 255;
        const sy = monotoneCubicInterpolation(pts255, sx);
        totalDelta += (sy - sx) / 255;
      }
      let rawHue = (totalDelta / 17) * 360;
      while (rawHue > 180) rawHue -= 360;
      while (rawHue < -180) rawHue += 360;
      hueRotateDeg = rawHue;
    }
  }

  let curveBriOffset = 0;
  if (cg.curves?.brightness && cg.curves.brightness.length >= 2) {
    const isIdentity = cg.curves.brightness.every((p: any) => Math.abs(p.x - p.y) < 0.015);
    if (!isIdentity) {
      const pts255 = cg.curves.brightness.map((p: any) => ({ x: p.x * 255, y: p.y * 255 }));
      let totalDelta = 0;
      for (let i = 0; i <= 16; i++) {
        const sx = (i / 16) * 255;
        const sy = monotoneCubicInterpolation(pts255, sx);
        totalDelta += (sy - sx) / 255;
      }
      curveBriOffset = (totalDelta / 17) * 150;
    }
  }

  temp += curveTemp;
  tint += curveTint;

  // 6. Identity Neutral Check
  const isLiftNeutral = !liftObj || (lx === 0 && ly === 0 && liftLuma === 0 && !cg.liftColor);
  const isGammaNeutral = !gammaObj || (mx === 0 && my === 0 && gammaLuma === 0 && !cg.gammaColor);
  const isGainNeutral = !gainObj || (gx === 0 && gy === 0 && gainLuma === 0 && !cg.gainColor);
  const isOffsetNeutral = !offsetObj || (ox === 0 && oy === 0 && offsetLuma === 0);
  const hasColorCurves = Math.abs(satFactor - 1.0) > 0.01 || Math.abs(hueRotateDeg) > 0.5 || Math.abs(curveBriOffset) > 0.5;
  const hasToneCurves =
    Boolean(curveTables) ||
    Math.abs(curveContrast) > 0.5 ||
    Math.abs(curveBrightness) > 0.5 ||
    Math.abs(curveTemp) > 0.5 ||
    Math.abs(curveTint) > 0.5 ||
    Math.abs(curveShadowsOffset) > 0.5 ||
    Math.abs(curveMidtonesOffset) > 0.5 ||
    Math.abs(curveHighlightsOffset) > 0.5;

  const isNeutral =
    temp === 0 &&
    tint === 0 &&
    exposure === 0 &&
    baseContrast === 0 &&
    (cg.contrast || 0) === 0 &&
    (cg.saturation || 0) === 0 &&
    vibrance === 0 &&
    (cg.highlights || 0) === 0 &&
    (cg.shadows || 0) === 0 &&
    (cg.whites || 0) === 0 &&
    (cg.blacks || 0) === 0 &&
    isLiftNeutral &&
    isGammaNeutral &&
    isGainNeutral &&
    isOffsetNeutral &&
    !isLutActive &&
    !hasColorCurves &&
    !hasToneCurves;

  if (isNeutral) {
    return { filterCss: undefined, imageFilterCss: undefined, matrixValues: undefined, filterId: undefined, curveTables: undefined };
  }

  // 7. Compose Comprehensive GPU-Accelerated Video Filter
  const baseGamma = typeof cg.gamma === "number" && cg.gamma > 0 ? cg.gamma : 1.0;
  const gammaSliderEffect = (baseGamma - 1.0) * 40;

  const highlightsEffect = ((cg.highlights || 0) * (isExplicitLook ? intensity : 1)) * 0.15;
  const shadowsEffect = ((cg.shadows || 0) * (isExplicitLook ? intensity : 1)) * 0.15;
  const whitesEffect = ((cg.whites || 0) * (isExplicitLook ? intensity : 1)) * 0.15;
  const blacksEffect = ((cg.blacks || 0) * (isExplicitLook ? intensity : 1)) * 0.15;

  const finalContrast = Math.max(
    GRADING_LIMITS.contrastMin,
    Math.min(
      GRADING_LIMITS.contrastMax,
      100 + baseContrast + curveContrast + lutContrast - liftLuma * 25 + gammaLuma * 30 + (curveHighlightsOffset - curveShadowsOffset) * 0.5 + (whitesEffect - blacksEffect) * 0.4
    )
  );
  const finalBrightness = Math.max(
    GRADING_LIMITS.brightnessMin,
    Math.min(
      GRADING_LIMITS.brightnessMax,
      100 + exposure * 25 + briAdjustment + curveBriOffset + curveBrightness + curveShadowsOffset * 0.8 + curveMidtonesOffset * 1.0 + curveHighlightsOffset * 0.7 + liftLuma * 35 + gammaLuma * 20 + gainLuma * 40 + offsetLuma * 40 + gammaSliderEffect + highlightsEffect + shadowsEffect + whitesEffect + blacksEffect
    )
  );
  const finalSaturation = Math.max(
    GRADING_LIMITS.saturationMin,
    Math.min(GRADING_LIMITS.saturationMax, satPercent * satFactor + vibrance * 0.4 + lutSaturation)
  );
  const finalHueRotate = hueRotateDeg + (tint * 0.4) + wheelHueShift + lutHueRotate;

  // Temperature / Warmth mapping
  let extraSepia = lutSepia;
  let warmCoolHue = 0;
  if (temp > 0) {
    extraSepia += (temp / 100) * 20;
    warmCoolHue -= (temp / 100) * 8;
  } else if (temp < 0) {
    warmCoolHue += (temp / 100) * 15;
  }

  const netHueDeg = finalHueRotate + warmCoolHue;

  // Assemble clean native CSS filter string (100% compatible with <video> and <img> across Chrome, Safari, Firefox)
  const filterParts: string[] = [];
  if (Math.abs(finalContrast - 100) > 0.5) filterParts.push(`contrast(${finalContrast.toFixed(1)}%)`);
  if (Math.abs(finalBrightness - 100) > 0.5) filterParts.push(`brightness(${finalBrightness.toFixed(1)}%)`);
  if (Math.abs(finalSaturation - 100) > 0.5) filterParts.push(`saturate(${finalSaturation.toFixed(1)}%)`);
  if (Math.abs(netHueDeg) > 0.5) filterParts.push(`hue-rotate(${netHueDeg.toFixed(1)}deg)`);
  if (extraSepia > 0.5) filterParts.push(`sepia(${Math.min(100, extraSepia).toFixed(1)}%)`);
  if (lutGrayscale > 0.5) filterParts.push(`grayscale(${Math.min(100, lutGrayscale).toFixed(1)}%)`);

  const nativeFilterCss = filterParts.length > 0 ? filterParts.join(" ") : undefined;

  // IMPORTANT: Do NOT prepend url(#...) into the primary filterCss, because WebKit/Safari strictly
  // rejects url(#...) on HTML <video> elements, dropping the entire CSS filter!
  // Instead, return nativeFilterCss as filterCss (for video and default), and provide imageFilterCss with url(#...) for <img>.
  const imageFilterCss = curveTables
    ? (nativeFilterCss ? `url(#${filterId}) ${nativeFilterCss}` : `url(#${filterId})`)
    : nativeFilterCss;

  const result = {
    filterCss: nativeFilterCss,
    imageFilterCss,
    matrixValues: undefined,
    filterId,
    curveTables,
  };
  gradingMemoCache.set(cacheKey, result);
  if (gradingMemoCache.size > 200) {
    const firstKey = gradingMemoCache.keys().next().value;
    if (firstKey) gradingMemoCache.delete(firstKey);
  }
  return result;
}
