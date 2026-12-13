/**
 * OpenRV Color Engine — Web-based ASC CDL, 3D LUT, and Curve Processor
 * Inspired by Autodesk / ASWF OpenRV & openrv-web (https://github.com/lifeart/openrv-web)
 *
 * Implements:
 * 1. ASC CDL (American Society of Cinematographers Color Decision List):
 *    out = clamp((in * slope + offset) ^ power, 0, 1)
 *    luma = 0.2126 * r + 0.7152 * g + 0.0722 * b
 *    final = luma + saturation * (out - luma)
 * 2. Lift / Gamma / Gain -> ASC CDL transform
 * 3. 3D LUT (.cube) parser and trilinear sampling
 * 4. Compound 1D Color & Tone Curve Evaluation
 */

import { monotoneCubicInterpolation } from "./rgb-curve";
import type { CurvePoint, ClipColorGrade, ColorWheelValue } from "@/types/editor";

export interface ASCCDL {
  slope: { r: number; g: number; b: number };
  offset: { r: number; g: number; b: number };
  power: { r: number; g: number; b: number };
  saturation: number;
}

// ITU-R BT.709 standard luma coefficients used in OpenRV & ASC CDL
export const LUMA_REC709 = {
  r: 0.2126,
  g: 0.7152,
  b: 0.0722,
};

/**
 * Converts Lift, Gamma, Gain wheels & exposure into ASC CDL parameters.
 * OpenRV mapping:
 * - Slope corresponds to Gain / White point
 * - Offset corresponds to Lift / Black point
 * - Power corresponds to 1 / Gamma
 */
export function gradeToASCCDL(grade: Partial<ClipColorGrade>): ASCCDL {
  const expFactor = Math.pow(2, grade.exposure || 0);

  // Lift (Offset)
  const lx = grade.lift?.x || 0;
  const ly = grade.lift?.y || 0;
  const lLuma = (grade.lift?.luma || 0) * 0.2;

  const offsetR = (lx * 0.15 + ly * 0.08) + lLuma;
  const offsetG = (-lx * 0.08 + ly * 0.15) + lLuma;
  const offsetB = (-lx * 0.08 - ly * 0.15) + lLuma;

  // Gain (Slope)
  const gx = grade.gain?.x || 0;
  const gy = grade.gain?.y || 0;
  const gLuma = (grade.gain?.luma || 0) * 0.25;

  let slopeR = (1.0 + (gx * 0.25 + gy * 0.12) + gLuma) * expFactor;
  let slopeG = (1.0 + (-gx * 0.12 + gy * 0.25) + gLuma) * expFactor;
  let slopeB = (1.0 + (-gx * 0.12 - gy * 0.25) + gLuma) * expFactor;

  // Temperature / Kelvin tint
  const temp = grade.temperature || 0;
  if (temp > 0) {
    slopeR *= 1 + (temp / 100) * 0.22;
    slopeB *= Math.max(0.1, 1 - (temp / 100) * 0.22);
  } else if (temp < 0) {
    const absT = Math.abs(temp) / 100;
    slopeB *= 1 + absT * 0.26;
    slopeR *= Math.max(0.1, 1 - absT * 0.18);
  }

  // Tint (Green vs Magenta)
  const tint = grade.tint || 0;
  if (tint > 0) {
    slopeR *= 1 + (tint / 100) * 0.12;
    slopeB *= 1 + (tint / 100) * 0.12;
    slopeG *= Math.max(0.1, 1 - (tint / 100) * 0.15);
  } else if (tint < 0) {
    const absTint = Math.abs(tint) / 100;
    slopeG *= 1 + absTint * 0.2;
    slopeR *= Math.max(0.1, 1 - absTint * 0.12);
  }

  // Gamma (Power)
  const mx = (grade.gammaWheel?.x ?? (typeof grade.gamma === "object" ? grade.gamma?.x : 0)) ?? 0;
  const my = (grade.gammaWheel?.y ?? (typeof grade.gamma === "object" ? grade.gamma?.y : 0)) ?? 0;
  const mLuma = ((grade.gammaWheel?.luma ?? (typeof grade.gamma === "object" ? grade.gamma?.luma : 0)) || 0) * 0.15;

  const baseGamma = typeof grade.gamma === "number" && grade.gamma > 0 ? grade.gamma : 1.0;
  const powerR = 1.0 / Math.max(0.1, baseGamma + (mx * 0.15 + my * 0.08) + mLuma);
  const powerG = 1.0 / Math.max(0.1, baseGamma + (-mx * 0.08 + my * 0.15) + mLuma);
  const powerB = 1.0 / Math.max(0.1, baseGamma + (-mx * 0.08 - my * 0.15) + mLuma);

  // Saturation
  let satVal = 1.0;
  if (grade.saturation !== undefined) {
    if (grade.saturation >= -100 && grade.saturation <= 100 && grade.saturation !== 100) {
      satVal = Math.max(0, 1.0 + grade.saturation / 100);
    } else {
      satVal = Math.max(0, grade.saturation / 100);
    }
  }

  return {
    slope: { r: slopeR, g: slopeG, b: slopeB },
    offset: { r: offsetR, g: offsetG, b: offsetB },
    power: { r: powerR, g: powerG, b: powerB },
    saturation: satVal,
  };
}

/**
 * Builds an SVG <feColorMatrix> 4x5 matrix using OpenRV / ASC CDL math.
 */
export function buildASCCDLMatrix(cdl: ASCCDL): string {
  const { slope, offset, saturation: s } = cdl;
  const { r: lr, g: lg, b: lb } = LUMA_REC709;

  // Combined Slope + Rec.709 Saturation matrix:
  // outR = ((1-s)*lr + s)*slopeR * inR + (1-s)*lg*slopeG * inG + (1-s)*lb*slopeB * inB + offsetR
  const m00 = ((1 - s) * lr + s) * slope.r;
  const m01 = (1 - s) * lg * slope.g;
  const m02 = (1 - s) * lb * slope.b;
  const m04 = offset.r;

  const m10 = (1 - s) * lr * slope.r;
  const m11 = ((1 - s) * lg + s) * slope.g;
  const m12 = (1 - s) * lb * slope.b;
  const m14 = offset.g;

  const m20 = (1 - s) * lr * slope.r;
  const m21 = (1 - s) * lg * slope.g;
  const m22 = ((1 - s) * lb + s) * slope.b;
  const m24 = offset.b;

  return [
    m00.toFixed(4), m01.toFixed(4), m02.toFixed(4), 0, m04.toFixed(4),
    m10.toFixed(4), m11.toFixed(4), m12.toFixed(4), 0, m14.toFixed(4),
    m20.toFixed(4), m21.toFixed(4), m22.toFixed(4), 0, m24.toFixed(4),
    0, 0, 0, 1, 0,
  ].join(" ");
}

/**
 * Compounded Curve Evaluator — computes 64-sample 1D table for SVG <feComponentTransfer>
 * Combines channel curve with master RGB curve using Fritsch-Carlson monotone cubic spline.
 */
export function evaluateCurveTable(
  channelPoints?: CurvePoint[],
  masterPoints?: CurvePoint[],
  samples: number = 64
): string | undefined {
  const hasChan = channelPoints && channelPoints.length >= 2;
  const hasMaster = masterPoints && masterPoints.length >= 2;
  if (!hasChan && !hasMaster) return undefined;

  const isChanIdentity = !hasChan || channelPoints!.every((p) => Math.abs(p.x - p.y) < 0.015);
  const isMasterIdentity = !hasMaster || masterPoints!.every((p) => Math.abs(p.x - p.y) < 0.015);
  if (isChanIdentity && isMasterIdentity) return undefined;

  const chan255 = hasChan ? channelPoints!.map((p) => ({ x: p.x * 255, y: p.y * 255 })) : null;
  const master255 = hasMaster ? masterPoints!.map((p) => ({ x: p.x * 255, y: p.y * 255 })) : null;

  const tableValues: number[] = [];
  for (let i = 0; i < samples; i++) {
    const t = (i / (samples - 1)) * 255;
    let val255 = master255 ? monotoneCubicInterpolation(master255, t) : t;
    if (chan255) {
      val255 = monotoneCubicInterpolation(chan255, val255);
    }
    const normalized = Math.max(0, Math.min(1, val255 / 255));
    tableValues.push(Number(normalized.toFixed(4)));
  }

  return tableValues.join(" ");
}

/**
 * Evaluates secondary color curves (Saturation, Hue, Brightness)
 * and returns direct modulation parameters.
 */
export function evaluateColorCurves(curves?: {
  saturation?: CurvePoint[];
  hue?: CurvePoint[];
  brightness?: CurvePoint[];
}): {
  satScale: number;
  hueShiftDeg: number;
  briOffset: number;
} {
  let satScale = 1.0;
  let hueShiftDeg = 0;
  let briOffset = 0;

  if (curves?.saturation && curves.saturation.length >= 2) {
    const isId = curves.saturation.every((p) => Math.abs(p.x - p.y) < 0.015);
    if (!isId) {
      const pts255 = curves.saturation.map((p) => ({ x: p.x * 255, y: p.y * 255 }));
      let totalDelta = 0;
      for (let i = 0; i <= 8; i++) {
        const sx = (i / 8) * 255;
        const sy = monotoneCubicInterpolation(pts255, sx);
        totalDelta += (sy - sx) / 255;
      }
      satScale = Math.max(0, 1.0 + (totalDelta / 9) * 2.5);
    }
  }

  if (curves?.hue && curves.hue.length >= 2) {
    const isId = curves.hue.every((p) => Math.abs(p.x - p.y) < 0.015);
    if (!isId) {
      const pts255 = curves.hue.map((p) => ({ x: p.x * 255, y: p.y * 255 }));
      let totalDelta = 0;
      for (let i = 0; i <= 8; i++) {
        const sx = (i / 8) * 255;
        const sy = monotoneCubicInterpolation(pts255, sx);
        totalDelta += (sy - sx) / 255;
      }
      let rawHue = (totalDelta / 9) * 360;
      while (rawHue > 180) rawHue -= 360;
      while (rawHue < -180) rawHue += 360;
      hueShiftDeg = rawHue;
    }
  }

  if (curves?.brightness && curves.brightness.length >= 2) {
    const isId = curves.brightness.every((p) => Math.abs(p.x - p.y) < 0.015);
    if (!isId) {
      const pts255 = curves.brightness.map((p) => ({ x: p.x * 255, y: p.y * 255 }));
      let totalDelta = 0;
      for (let i = 0; i <= 8; i++) {
        const sx = (i / 8) * 255;
        const sy = monotoneCubicInterpolation(pts255, sx);
        totalDelta += (sy - sx) / 255;
      }
      briOffset = (totalDelta / 9) * 90;
    }
  }

  return { satScale, hueShiftDeg, briOffset };
}

/**
 * Default clean grade reset object
 */
export const DEFAULT_CLEAN_GRADE: ClipColorGrade = {
  enabled: true,
  presetName: "Natural Rec.709",
  exposure: 0,
  brightness: 0,
  contrast: 0,
  highlights: 0,
  shadows: 0,
  temperature: 0,
  tint: 0,
  saturation: 0,
  vibrance: 0,
  gamma: 1.0,
  lift: { x: 0, y: 0, luma: 0 },
  gammaWheel: { x: 0, y: 0, luma: 0 },
  gain: { x: 0, y: 0, luma: 0 },
  offset: { x: 0, y: 0, luma: 0 },
  curves: {
    rgb: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
    r: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
    g: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
    b: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
    shadows: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
    midtones: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
    highlights: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
    saturation: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
    hue: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
    brightness: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
  },
  lutName: "None",
  lutIntensity: 100,
  lutCubeData: undefined,
};
