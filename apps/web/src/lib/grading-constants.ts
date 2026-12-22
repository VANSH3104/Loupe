/**
 * Shared color grading coefficients and clamp bounds used by `computeGrading`
 * (and therefore shared by both live preview and canvas export).
 */

export const GRADING_WHEEL_WEIGHTS = {
  lift: 0.35,
  gamma: 0.55,
  gain: 0.45,
  offset: 0.65,
  tempScale: 60,
  tintScale: 60,
  hueShiftScale: 0.4,
  hueDeadzone: 0.02,
} as const;

export const GRADING_CURVE_COEFFS = {
  identityEpsilon: 0.015,
  sampleCount: 16,
  masterContrastScale: 240,
  masterBrightnessScale: 260,
  shadowsOffsetScale: 220,
  shadowsContrastScale: 70,
  midtonesOffsetScale: 260,
  midtonesContrastPosScale: 50,
  midtonesContrastNegScale: 40,
  highlightsOffsetScale: 220,
  highlightsContrastScale: 70,
  channelTempTintScale: 260,
  saturationCurveScale: 3.5,
  brightnessCurveScale: 150,
} as const;

export const GRADING_LIMITS = {
  contrastMin: 10,
  contrastMax: 300,
  brightnessMin: 10,
  brightnessMax: 300,
  saturationMin: 0,
  saturationMax: 300,
  sepiaMax: 100,
  grayscaleMax: 100,
} as const;
