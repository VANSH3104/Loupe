import { useState, useCallback, useMemo, useRef, useEffect, type RefObject } from "react";
import Moveable from "react-moveable";
import {
  Play,
  Pause,
  ChevronLeft,
  ChevronRight,
  Maximize,
  Minimize,
  Volume2,
  VolumeX,
  RotateCcw,
  RotateCw,
  Move,
  Grid,
  Crosshair,
  AlertTriangle,
  Link2,
  FolderSearch,
  Check,
  X,
  Crop,
  ChevronDown,
  FastForward,
  Magnet,
  Lock,
  Eye,
  EyeOff,
} from "lucide-react";
import type { AspectRatio, StageSlot, TimelineClip } from "@/types/editor";
import { defaultClipTransform } from "@/types/editor";
import type { ClipTransform } from "@/types/models";
import { BUILTIN_LUTS } from "@/lib/lut-generator";
import { LOOK_PRESETS } from "@/components/color/GradePanel";
import { monotoneCubicInterpolation } from "#/lib/rgb-curve";

interface VideoPlayerProps {
  videoUrl: string | null;
  videoRef: RefObject<HTMLVideoElement | null>;
  mediaType?: "video" | "audio" | "image";
  mediaName?: string;
  clips?: TimelineClip[];
  selectedClipId?: string | null;
  isPlaying: boolean;
  setIsPlaying: (p: boolean | ((prev: boolean) => boolean)) => void;
  currentTime: number;
  setCurrentTime: (t: number | ((prev: number) => number)) => void;
  totalDuration: number;
  videoScale: number;
  setVideoScale?: (s: number | ((prev: number) => number)) => void;
  aspectRatio: AspectRatio;
  setAspectRatio?: (aspect: AspectRatio) => void;
  transform?: ClipTransform;
  onUpdateTransform?: (t: Partial<ClipTransform>, recordUndo?: boolean) => void;
  onRecordHistory?: (actionName: string) => void;
  onDropFiles: (files: FileList | null) => void;
  onRelinkMedia?: (file: File) => void;
  onRelinkFolder?: (files: FileList | null) => void;
  colorGrade?: any;
  skimmerTime?: number | null;
  onSelectClip?: (id: string | null) => void;
  onUpdateStageSlots?: (clipId: string, slots: StageSlot[], presetId?: string, presetName?: string, recordUndo?: boolean) => void;
  selectedSlotIds?: string[];
  onSelectSlotIds?: (ids: string[]) => void;
}

function hexToRgb(hex: string) {
  const clean = hex.replace("#", "");
  if (clean.length === 6) {
    const r = parseInt(clean.substring(0, 2), 16) / 255;
    const g = parseInt(clean.substring(2, 4), 16) / 255;
    const b = parseInt(clean.substring(4, 6), 16) / 255;
    return { r, g, b };
  }
  return { r: 1, g: 1, b: 1 };
}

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

function mergeColorGrades(baseCg?: any, adjCg?: any) {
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

const gradingMemoCache = new Map<string, { filterCss: string | undefined; matrixValues: string | undefined; filterId: string | undefined; curveTables: any }>();

export function computeGrading(inputCg?: any, id: string = "default") {
  if (!inputCg || inputCg.enabled === false) {
    return { filterCss: undefined, matrixValues: undefined, filterId: undefined, curveTables: undefined };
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
  const netWarmCool = lx * 0.35 + mx * 0.55 + gx * 0.45 + ox * 0.65;
  // Down (+Y) = Magenta/Blue, Up (-Y) = Green/Yellow
  const netTint = -ly * 0.35 - my * 0.55 - gy * 0.45 - oy * 0.65;

  temp += netWarmCool * 60;
  tint += netTint * 60;

  const wheelHueShift = (Math.abs(netTint) > 0.02 || Math.abs(netWarmCool) > 0.02)
    ? Math.atan2(netTint, netWarmCool) * (180 / Math.PI) * 0.4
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
      curveContrast += (slope - 1.0) * 240;
      curveBrightness += avgDelta * 260;
    }
  }

  // Tonal Range Curves: Shadows, Midtones, Highlights
  if (cg.curves?.shadows && cg.curves.shadows.length >= 2) {
    const isId = cg.curves.shadows.every((p: any) => Math.abs(p.x - p.y) < 0.015);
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
      curveShadowsOffset = avgShadow * 220;
      curveContrast -= avgShadow * 70;
    }
  }

  if (cg.curves?.midtones && cg.curves.midtones.length >= 2) {
    const isId = cg.curves.midtones.every((p: any) => Math.abs(p.x - p.y) < 0.015);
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
      curveMidtonesOffset = avgMid * 260;
      // Raising midtones gently expands tonal contrast
      curveContrast += (avgMid > 0 ? avgMid * 50 : avgMid * 40);
    }
  }

  if (cg.curves?.highlights && cg.curves.highlights.length >= 2) {
    const isId = cg.curves.highlights.every((p: any) => Math.abs(p.x - p.y) < 0.015);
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
      curveHighlightsOffset = avgHigh * 220;
      curveContrast += avgHigh * 70;
    }
  }

  // Individual R, G, B curves
  if (cg.curves?.r && cg.curves.r.length >= 2) {
    const isId = cg.curves.r.every((p: any) => Math.abs(p.x - p.y) < 0.015);
    if (!isId) {
      const rPts = cg.curves.r.map((p: any) => ({ x: p.x * 255, y: p.y * 255 }));
      let totalDelta = 0;
      for (let i = 0; i <= 16; i++) {
        const sx = (i / 16) * 255;
        const sy = monotoneCubicInterpolation(rPts, sx);
        totalDelta += (sy - sx) / 255;
      }
      curveTemp += (totalDelta / 17) * 260;
    }
  }
  if (cg.curves?.b && cg.curves.b.length >= 2) {
    const isId = cg.curves.b.every((p: any) => Math.abs(p.x - p.y) < 0.015);
    if (!isId) {
      const bPts = cg.curves.b.map((p: any) => ({ x: p.x * 255, y: p.y * 255 }));
      let totalDelta = 0;
      for (let i = 0; i <= 16; i++) {
        const sx = (i / 16) * 255;
        const sy = monotoneCubicInterpolation(bPts, sx);
        totalDelta += (sy - sx) / 255;
      }
      curveTemp -= (totalDelta / 17) * 260;
    }
  }
  if (cg.curves?.g && cg.curves.g.length >= 2) {
    const isId = cg.curves.g.every((p: any) => Math.abs(p.x - p.y) < 0.015);
    if (!isId) {
      const gPts = cg.curves.g.map((p: any) => ({ x: p.x * 255, y: p.y * 255 }));
      let totalDelta = 0;
      for (let i = 0; i <= 16; i++) {
        const sx = (i / 16) * 255;
        const sy = monotoneCubicInterpolation(gPts, sx);
        totalDelta += (sy - sx) / 255;
      }
      curveTint -= (totalDelta / 17) * 260;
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
    10,
    Math.min(
      300,
      100 + baseContrast + curveContrast + lutContrast - liftLuma * 25 + gammaLuma * 30 + (curveHighlightsOffset - curveShadowsOffset) * 0.5 + (whitesEffect - blacksEffect) * 0.4
    )
  );
  const finalBrightness = Math.max(
    10,
    Math.min(
      300,
      100 + exposure * 25 + briAdjustment + curveBriOffset + curveBrightness + curveShadowsOffset * 0.8 + curveMidtonesOffset * 1.0 + curveHighlightsOffset * 0.7 + liftLuma * 35 + gammaLuma * 20 + gainLuma * 40 + offsetLuma * 40 + gammaSliderEffect + highlightsEffect + shadowsEffect + whitesEffect + blacksEffect
    )
  );
  const finalSaturation = Math.max(0, Math.min(300, (satPercent * satFactor + vibrance * 0.4 + lutSaturation)));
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

export function VideoPlayer({
  videoUrl,
  videoRef,
  mediaType = "video",
  mediaName,
  clips = [],
  selectedClipId,
  isPlaying,
  setIsPlaying,
  currentTime,
  setCurrentTime,
  totalDuration,
  videoScale,
  aspectRatio,
  transform = { scale: 1, positionX: 0, positionY: 0, rotation: 0, opacity: 1 },
  onUpdateTransform,
  onRecordHistory,
  onDropFiles,
  onRelinkMedia,
  onRelinkFolder,
  colorGrade,
  skimmerTime,
  onSelectClip,
  onUpdateStageSlots,
  selectedSlotIds = [],
  onSelectSlotIds,
}: VideoPlayerProps) {
  const [isMuted, setIsMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showGrid, setShowGrid] = useState(false);
  const [showSafeAreas, setShowSafeAreas] = useState(false);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [clipToOutput, setClipToOutput] = useState(false);
  const [stageSize, setStageSize] = useState({ width: 800, height: 450 });
  const stageContainerRef = useRef<HTMLDivElement | null>(null);
  const slotRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const moveableRef = useRef<Moveable | null>(null);
  const [failedUrls, setFailedUrls] = useState<Set<string>>(new Set());

  useEffect(() => {
    const el = stageContainerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const obs = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) {
          setStageSize({ width, height });
        }
      }
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);
  const [isColorSplitCompare, setIsColorSplitCompare] = useState<boolean>(
    () => typeof window !== "undefined" && Boolean((window as any).__COLOR_SPLIT_COMPARE__)
  );
  const relinkInputRef = useRef<HTMLInputElement | null>(null);
  const folderRelinkInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const handleSplitChange = (e: any) => {
      setIsColorSplitCompare(Boolean(e.detail));
    };
    window.addEventListener("color-split-compare-change", handleSplitChange);
    return () => window.removeEventListener("color-split-compare-change", handleSplitChange);
  }, []);

  // When hovering on timeline, effective preview time tracks cursor point by point; otherwise tracks playhead
  const effectiveTime = !isPlaying && skimmerTime !== null && skimmerTime !== undefined ? skimmerTime : currentTime;

  // Multitrack Compositor: Find visual clips active at effectiveTime (ordered base v1 to top overlays)
  const activeVisualClips = useMemo(() => {
    if (!clips || clips.length === 0) return [];
    return clips
      .filter(
        (c) =>
          c.trackId !== "ai1" &&
          c.type !== "audio" &&
          c.type !== "adjustment" &&
          effectiveTime >= c.start - 0.005 &&
          effectiveTime < c.start + c.duration
      )
      .sort((a, b) => {
        const aTrack = parseInt(a.trackId?.replace(/\D/g, "") || "1", 10);
        const bTrack = parseInt(b.trackId?.replace(/\D/g, "") || "1", 10);
        return aTrack - bTrack;
      });
  }, [clips, effectiveTime]);

  // Active Adjustment / Color Grade Layer at effectiveTime (if any)
  const activeAdjustmentClip = useMemo(() => {
    return clips.find(
      (c) =>
        (c.type === "adjustment" || c.name.toLowerCase().includes("color grade")) &&
        effectiveTime >= c.start - 0.005 &&
        effectiveTime < c.start + c.duration
    );
  }, [clips, effectiveTime]);

  // Active Stage Compositor Node (if playhead intersects a stage layout block)
  const activeStageClip = useMemo(() => {
    return clips.find(
      (c) =>
        (c.type === "stage" || (c.stageSlots && c.stageSlots.length > 0)) &&
        effectiveTime >= c.start - 0.005 &&
        effectiveTime < c.start + c.duration
    );
  }, [clips, effectiveTime]);

  // Hardware Playback Rate & Pitch Synchronization for Video Monitor
  useEffect(() => {
    const activeVideoClip = clips.find(
      (c) =>
        c.type === "video" &&
        c.url &&
        effectiveTime >= c.start - 0.005 &&
        effectiveTime < c.start + c.duration
    );
    if (videoRef.current && activeVideoClip) {
      const spd = activeVideoClip.speed && activeVideoClip.speed > 0 ? activeVideoClip.speed : 1.0;
      if (videoRef.current.playbackRate !== spd) {
        videoRef.current.playbackRate = spd;
        videoRef.current.defaultPlaybackRate = spd;
      }
      if ("preservesPitch" in videoRef.current) {
        (videoRef.current as any).preservesPitch = true;
      }
    }
  }, [clips, effectiveTime, videoRef]);

  // Timecode (MM:SS.FF at 24fps)
  const formatTimecode = useCallback((sec: number) => {
    const totalFrames = Math.floor(sec * 24);
    const frames = totalFrames % 24;
    const totalSecs = Math.floor(sec);
    const s = totalSecs % 60;
    const m = Math.floor(totalSecs / 60) % 60;
    return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}.${frames
      .toString()
      .padStart(2, "0")}`;
  }, []);

  // Frame stepping (1 frame = 1/24 sec)
  const stepFrames = useCallback(
    (count: number) => {
      const frameDelta = (1 / 24) * count;
      setCurrentTime((prev) =>
        Math.max(0, Math.min(totalDuration, Number((prev + frameDelta).toFixed(3))))
      );
    },
    [setCurrentTime, totalDuration]
  );

  const toggleFullscreen = () => {
    const nextState = !isFullscreen;
    setIsFullscreen(nextState);

    // If running in Tauri desktop environment, also toggle the window fullscreen state
    if (typeof window !== "undefined" && (window as any).__TAURI_INTERNALS__) {
      import("@tauri-apps/api/window")
        .then(({ getCurrentWindow }) => {
          const win = getCurrentWindow();
          win.setFullscreen(nextState).catch(() => {});
        })
        .catch(() => {});
    }

    // Try standard HTML5 Fullscreen API on document
    try {
      if (nextState) {
        if (!document.fullscreenElement) {
          const docEl = document.documentElement as any;
          if (docEl.requestFullscreen) {
            docEl.requestFullscreen().catch(() => {});
          } else if (docEl.webkitRequestFullscreen) {
            docEl.webkitRequestFullscreen();
          }
        }
      } else {
        if (document.fullscreenElement) {
          const doc = document as any;
          if (doc.exitFullscreen) {
            doc.exitFullscreen().catch(() => {});
          } else if (doc.webkitExitFullscreen) {
            doc.webkitExitFullscreen();
          }
        }
      }
    } catch {
      // DOM fallback state (fixed inset-0 z-50) handles fullscreen seamlessly
    }
  };

  // Keyboard shortcut to exit fullscreen on Escape
  useEffect(() => {
    const handleFsKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isFullscreen) {
        toggleFullscreen();
      }
    };
    window.addEventListener("keydown", handleFsKey);
    return () => window.removeEventListener("keydown", handleFsKey);
  }, [isFullscreen]);

  // Interactive on-canvas Bounding Box transform dragging (Move, Scale, ScaleX, ScaleY, Rotate)
  const canvasStageRef = useRef<HTMLDivElement | null>(null);

  // Interactive On-Canvas Crop State matching user reference
  const [isCropping, setIsCropping] = useState(false);
  const [cropPreset, setCropPreset] = useState("Free");
  const [isCropRatioOpen, setIsCropRatioOpen] = useState(false);
  const cropRatioMenuRef = useRef<HTMLDivElement | null>(null);
  const [draftCrop, setDraftCrop] = useState<{ top: number; bottom: number; left: number; right: number }>({
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
  });

  const [cropDrag, setCropDrag] = useState<{
    handle: "top-left" | "top-right" | "bottom-left" | "bottom-right" | "top" | "bottom" | "left" | "right";
    startX: number;
    startY: number;
    initialCrop: { top: number; bottom: number; left: number; right: number };
    boxWidth: number;
    boxHeight: number;
  } | null>(null);

  const handleStartCrop = useCallback(
    (clipId?: string) => {
      const targetId = clipId || selectedClipId;
      const targetClip = clips.find((c) => c.id === targetId);
      if (!targetClip || targetClip.type === "audio") return;

      const curCrop = transform?.crop || targetClip.transform?.crop || {
        top: 0,
        bottom: 0,
        left: 0,
        right: 0,
        aspectRatioPreset: "none",
      };
      setDraftCrop({
        top: curCrop.top || 0,
        bottom: curCrop.bottom || 0,
        left: curCrop.left || 0,
        right: curCrop.right || 0,
      });
      const p = curCrop.aspectRatioPreset;
      setCropPreset(p && p !== "none" ? p.toUpperCase() : "Free");
      setIsCropping(true);
    },
    [clips, selectedClipId, transform]
  );

  const handleApplyCrop = useCallback(() => {
    onRecordHistory?.("Apply Crop");
    onUpdateTransform?.({
      crop: {
        top: Math.round(draftCrop.top),
        bottom: Math.round(draftCrop.bottom),
        left: Math.round(draftCrop.left),
        right: Math.round(draftCrop.right),
        aspectRatioPreset: cropPreset.toLowerCase() as any,
      },
    }, true);
    setIsCropping(false);
  }, [draftCrop, cropPreset, onUpdateTransform, onRecordHistory]);

  const handleCancelCrop = useCallback(() => {
    setIsCropping(false);
  }, []);

  const handleApplyRatioPreset = useCallback((preset: string) => {
    onRecordHistory?.(`Crop Preset: ${preset}`);
    setCropPreset(preset);
    setIsCropRatioOpen(false);

    if (preset === "Free") {
      return;
    }
    if (preset === "Original" || preset === "16:9") {
      setDraftCrop({ top: 0, bottom: 0, left: 0, right: 0 });
    } else if (preset === "4:3") {
      setDraftCrop({ top: 0, bottom: 0, left: 12.5, right: 12.5 });
    } else if (preset === "1:1") {
      setDraftCrop({ top: 0, bottom: 0, left: 21.875, right: 21.875 });
    } else if (preset === "9:16") {
      setDraftCrop({ top: 0, bottom: 0, left: 34.375, right: 34.375 });
    } else if (preset === "21:9") {
      setDraftCrop({ top: 12, bottom: 12, left: 0, right: 0 });
    }
  }, [onRecordHistory]);

  const handleStartCropWithDrag = (
    e: React.PointerEvent,
    handle: "top" | "bottom" | "left" | "right",
    clipId?: string
  ) => {
    e.stopPropagation();
    e.preventDefault();
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);

    const targetId = clipId || selectedClipId;
    const targetClip = clips.find((c) => c.id === targetId);
    if (!targetClip || targetClip.type === "audio") return;

    onRecordHistory?.("Crop Clip");

    const curCrop = transform?.crop || targetClip.transform?.crop || {
      top: 0,
      bottom: 0,
      left: 0,
      right: 0,
      aspectRatioPreset: "none",
    };
    const initial = {
      top: curCrop.top || 0,
      bottom: curCrop.bottom || 0,
      left: curCrop.left || 0,
      right: curCrop.right || 0,
    };
    setDraftCrop(initial);
    setIsCropping(true);

    const rect = canvasStageRef.current?.getBoundingClientRect() || {
      width: 800,
      height: 450,
    };

    setCropDrag({
      handle,
      startX: e.clientX,
      startY: e.clientY,
      initialCrop: initial,
      boxWidth: rect.width || 800,
      boxHeight: rect.height || 450,
    });
  };

  const startCropHandleDrag = (
    e: React.PointerEvent,
    handle: "top-left" | "top-right" | "bottom-left" | "bottom-right" | "top" | "bottom" | "left" | "right"
  ) => {
    e.stopPropagation();
    e.preventDefault();
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);

    onRecordHistory?.("Crop Clip");

    const rect = canvasStageRef.current?.getBoundingClientRect() || {
      width: 800,
      height: 450,
    };

    setCropDrag({
      handle,
      startX: e.clientX,
      startY: e.clientY,
      initialCrop: { ...draftCrop },
      boxWidth: rect.width || 800,
      boxHeight: rect.height || 450,
    });
  };

  useEffect(() => {
    if (!cropDrag) return;

    const handlePointerMove = (e: PointerEvent) => {
      const deltaXPercent = ((e.clientX - cropDrag.startX) / cropDrag.boxWidth) * 100;
      const deltaYPercent = ((e.clientY - cropDrag.startY) / cropDrag.boxHeight) * 100;

      setDraftCrop(() => {
        let { top, bottom, left, right } = cropDrag.initialCrop;

        if (cropDrag.handle.includes("top")) {
          top = Math.max(0, Math.min(100 - cropDrag.initialCrop.bottom - 5, cropDrag.initialCrop.top + deltaYPercent));
        }
        if (cropDrag.handle.includes("bottom")) {
          bottom = Math.max(0, Math.min(100 - cropDrag.initialCrop.top - 5, cropDrag.initialCrop.bottom - deltaYPercent));
        }
        if (cropDrag.handle.includes("left")) {
          left = Math.max(0, Math.min(100 - cropDrag.initialCrop.right - 5, cropDrag.initialCrop.left + deltaXPercent));
        }
        if (cropDrag.handle.includes("right")) {
          right = Math.max(0, Math.min(100 - cropDrag.initialCrop.left - 5, cropDrag.initialCrop.right - deltaXPercent));
        }

        const nextCrop = {
          top: Number(top.toFixed(1)),
          bottom: Number(bottom.toFixed(1)),
          left: Number(left.toFixed(1)),
          right: Number(right.toFixed(1)),
        };

        onUpdateTransform?.({
          crop: {
            ...nextCrop,
            aspectRatioPreset: cropPreset.toLowerCase() as any,
          },
        });

        return nextCrop;
      });
    };

    const handlePointerUp = () => {
      setCropDrag(null);
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
    };
  }, [cropDrag]);

  // Global exposure & keyboard handlers for crop
  useEffect(() => {
    if (typeof window !== "undefined") {
      (window as any).__START_CANVAS_CROP__ = handleStartCrop;
      (window as any).__APPLY_CANVAS_CROP__ = handleApplyCrop;
      (window as any).__CANCEL_CANVAS_CROP__ = handleCancelCrop;
    }
    return () => {
      if (typeof window !== "undefined") {
        delete (window as any).__START_CANVAS_CROP__;
        delete (window as any).__APPLY_CANVAS_CROP__;
        delete (window as any).__CANCEL_CANVAS_CROP__;
      }
    };
  }, [handleStartCrop, handleApplyCrop, handleCancelCrop]);

  useEffect(() => {
    if (!isCropping) return;
    const handleCropKeys = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        e.stopPropagation();
        handleCancelCrop();
      } else if (e.key === "Escape") {
        handleCancelCrop();
      } else if (e.key === "Enter") {
        handleApplyCrop();
      }
    };
    window.addEventListener("keydown", handleCropKeys);
    return () => window.removeEventListener("keydown", handleCropKeys);
  }, [isCropping, handleApplyCrop, handleCancelCrop]);

  const [activeDrag, setActiveDrag] = useState<{
    type: "move" | "scale" | "scaleX" | "scaleY" | "cropLeft" | "cropRight" | "cropTop" | "cropBottom" | "rotate";
    startX: number;
    startY: number;
    containerWidth: number;
    containerHeight: number;
    clipCenterX: number;
    clipCenterY: number;
    startDist: number;
    startDistX: number;
    startDistY: number;
    startAngle: number;
    initialPosX: number;
    initialPosY: number;
    initialScale: number;
    initialScaleX: number;
    initialScaleY: number;
    initialRot: number;
    initialCrop: { top: number; bottom: number; left: number; right: number };
  } | null>(null);

  const startCanvasDrag = (
    e: React.MouseEvent,
    type: "move" | "scale" | "scaleX" | "scaleY" | "cropLeft" | "cropRight" | "cropTop" | "cropBottom" | "rotate"
  ) => {
    e.stopPropagation();
    e.preventDefault();
    onRecordHistory?.(`Transform ${type}`);
    const stageRect = canvasStageRef.current?.getBoundingClientRect() || {
      width: 800,
      height: 450,
      left: 0,
      top: 0,
    };
    const curSx = transform?.scaleX ?? transform?.scale ?? 1.0;
    const curSy = transform?.scaleY ?? transform?.scale ?? 1.0;
    const curPosX = transform?.positionX ?? 0;
    const curPosY = transform?.positionY ?? 0;
    const curRot = transform?.rotation ?? 0;
    const curCrop = transform?.crop || { top: 0, bottom: 0, left: 0, right: 0 };

    // Calculate visual center of the clip on screen
    const clipCenterX = stageRect.left + stageRect.width / 2 + (curPosX / 100) * stageRect.width;
    const clipCenterY = stageRect.top + stageRect.height / 2 + (curPosY / 100) * stageRect.height;
    const startDist = Math.hypot(e.clientX - clipCenterX, e.clientY - clipCenterY);
    const startDistX = Math.abs(e.clientX - clipCenterX);
    const startDistY = Math.abs(e.clientY - clipCenterY);
    const startAngle = Math.atan2(e.clientY - clipCenterY, e.clientX - clipCenterX) * (180 / Math.PI);

    setActiveDrag({
      type,
      startX: e.clientX,
      startY: e.clientY,
      containerWidth: stageRect.width,
      containerHeight: stageRect.height,
      clipCenterX,
      clipCenterY,
      startDist,
      startDistX,
      startDistY,
      startAngle,
      initialPosX: curPosX,
      initialPosY: curPosY,
      initialScale: transform?.scale ?? 1.0,
      initialScaleX: curSx,
      initialScaleY: curSy,
      initialRot: curRot,
      initialCrop: {
        top: curCrop.top || 0,
        bottom: curCrop.bottom || 0,
        left: curCrop.left || 0,
        right: curCrop.right || 0,
      },
    });
  };

  useEffect(() => {
    if (!activeDrag) return;

    const handleMouseMove = (e: MouseEvent) => {
      if (activeDrag.type === "move") {
        const dx = e.clientX - activeDrag.startX;
        const dy = e.clientY - activeDrag.startY;
        // Direct 1:1 pixel cursor-tracking on canvas
        const newPosX = Math.round(activeDrag.initialPosX + dx);
        const newPosY = Math.round(activeDrag.initialPosY + dy);
        onUpdateTransform?.({
          positionX: newPosX,
          positionY: newPosY,
          position: { x: newPosX, y: newPosY },
        });
      } else if (activeDrag.type === "scale") {
        // Proportional Uniform scale (from corner handles, maintaining aspect ratio)
        const curDist = Math.hypot(e.clientX - activeDrag.clipCenterX, e.clientY - activeDrag.clipCenterY);
        const ratio = activeDrag.startDist > 8 ? curDist / activeDrag.startDist : 1.0;
        const newScale = Math.max(0.1, Math.min(5.0, activeDrag.initialScale * ratio));
        const rounded = Number(newScale.toFixed(2));
        onUpdateTransform?.({
          scale: rounded,
          scaleX: rounded,
          scaleY: rounded,
        });
      } else if (activeDrag.type === "scaleX") {
        const curDistX = Math.abs(e.clientX - activeDrag.clipCenterX);
        const ratioX = activeDrag.startDistX > 8 ? curDistX / activeDrag.startDistX : 1.0;
        const newSx = Math.max(0.1, Math.min(5.0, activeDrag.initialScaleX * ratioX));
        onUpdateTransform?.({ scaleX: Number(newSx.toFixed(2)) });
      } else if (activeDrag.type === "scaleY") {
        const curDistY = Math.abs(e.clientY - activeDrag.clipCenterY);
        const ratioY = activeDrag.startDistY > 8 ? curDistY / activeDrag.startDistY : 1.0;
        const newSy = Math.max(0.1, Math.min(5.0, activeDrag.initialScaleY * ratioY));
        onUpdateTransform?.({ scaleY: Number(newSy.toFixed(2)) });
      } else if (activeDrag.type === "cropLeft") {
        const dx = e.clientX - activeDrag.startX;
        const deltaPercentX = (dx / activeDrag.containerWidth) * 100;
        const newLeft = Math.max(0, Math.min(100 - activeDrag.initialCrop.right - 5, activeDrag.initialCrop.left + deltaPercentX));
        onUpdateTransform?.({
          crop: {
            ...activeDrag.initialCrop,
            left: Number(newLeft.toFixed(1)),
          },
        });
      } else if (activeDrag.type === "cropRight") {
        const dx = e.clientX - activeDrag.startX;
        const deltaPercentX = (dx / activeDrag.containerWidth) * 100;
        const newRight = Math.max(0, Math.min(100 - activeDrag.initialCrop.left - 5, activeDrag.initialCrop.right - deltaPercentX));
        onUpdateTransform?.({
          crop: {
            ...activeDrag.initialCrop,
            right: Number(newRight.toFixed(1)),
          },
        });
      } else if (activeDrag.type === "cropTop") {
        const dy = e.clientY - activeDrag.startY;
        const deltaPercentY = (dy / activeDrag.containerHeight) * 100;
        const newTop = Math.max(0, Math.min(100 - activeDrag.initialCrop.bottom - 5, activeDrag.initialCrop.top + deltaPercentY));
        onUpdateTransform?.({
          crop: {
            ...activeDrag.initialCrop,
            top: Number(newTop.toFixed(1)),
          },
        });
      } else if (activeDrag.type === "cropBottom") {
        const dy = e.clientY - activeDrag.startY;
        const deltaPercentY = (dy / activeDrag.containerHeight) * 100;
        const newBottom = Math.max(0, Math.min(100 - activeDrag.initialCrop.top - 5, activeDrag.initialCrop.bottom - deltaPercentY));
        onUpdateTransform?.({
          crop: {
            ...activeDrag.initialCrop,
            bottom: Number(newBottom.toFixed(1)),
          },
        });
      } else if (activeDrag.type === "rotate") {
        const curAngle = Math.atan2(e.clientY - activeDrag.clipCenterY, e.clientX - activeDrag.clipCenterX) * (180 / Math.PI);
        const deltaAngle = curAngle - activeDrag.startAngle;
        const newRot = Math.round(activeDrag.initialRot + deltaAngle);
        onUpdateTransform?.({ rotation: newRot });
      }
    };

    const handleMouseUp = () => {
      setActiveDrag(null);
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };
  }, [activeDrag, onUpdateTransform]);

  const getAspectClass = () => {
    switch (aspectRatio) {
      case "9:16":
        return "h-full max-h-[92%] aspect-[9/16] w-auto";
      case "1:1":
        return "h-full max-h-[92%] aspect-square w-auto";
      case "21:9":
        return "w-full max-w-[94%] aspect-[21/9] h-auto";
      case "16:9":
      default:
        return "w-full max-w-[94%] aspect-video h-auto";
    }
  };

  return (
    <section
      id="canvas-viewport"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        onDropFiles(e.dataTransfer.files);
      }}
      className={`w-full bg-[#090a0f] flex flex-col items-center justify-between p-3 select-none transition-all duration-150 ${
        isFullscreen
          ? "fixed inset-0 z-50 h-screen w-screen max-w-none max-h-none overflow-hidden"
          : "flex-1 h-full relative overflow-hidden"
      }`}
    >
      {/* Top Utility Bar: Guides, Grid, Clean Timecode, Fullscreen */}
      <div className="w-full flex items-center justify-between px-2 py-1 text-[11px] font-mono text-slate-400 shrink-0 relative z-10">
        {/* Left: Guides & Grid Overlays */}
        <div className="flex items-center gap-1.5">
          {/* Grid Toggle */}
          <button
            onClick={(e) => {
              e.stopPropagation();
              setShowGrid((prev) => !prev);
            }}
            className={`p-1.5 rounded transition cursor-pointer ${
              showGrid
                ? "bg-indigo-600/20 text-indigo-400 border border-indigo-500/30"
                : "text-slate-400 hover:text-white hover:bg-white/[0.04]"
            }`}
            title="Toggle Rule-of-Thirds Grid"
          >
            <Grid className="w-3.5 h-3.5" />
          </button>

          {/* Safe Area Guides Toggle */}
          <button
            onClick={(e) => {
              e.stopPropagation();
              setShowSafeAreas((prev) => !prev);
            }}
            className={`p-1.5 rounded transition cursor-pointer ${
              showSafeAreas
                ? "bg-indigo-600/20 text-indigo-400 border border-indigo-500/30"
                : "text-slate-400 hover:text-white hover:bg-white/[0.04]"
            }`}
            title="Toggle Action & Title Safe Areas"
          >
            <Crosshair className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Center: Clean Timecode & Active Playback Speed */}
        <div className="flex items-center gap-1.5 text-xs font-mono font-medium text-slate-300 tracking-wider">
          <span className={skimmerTime !== null && skimmerTime !== undefined ? "text-sky-400 font-bold" : "text-[#f0b75e]"}>
            {formatTimecode(effectiveTime)}
          </span>
          <span className="text-slate-600 mx-1">/</span>
          <span className="text-slate-500 text-[10px]">{formatTimecode(totalDuration)}</span>
          {(() => {
            const activeSpeedClip = selectedClipId ? clips.find((c) => c.id === selectedClipId) : activeVisualClips[activeVisualClips.length - 1];
            if (activeSpeedClip?.speed && activeSpeedClip.speed !== 1.0) {
              return (
                <span
                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-amber-300 text-[10px] font-bold ml-1 cursor-help"
                  title={`Active Speed: ${activeSpeedClip.speed}x (Fast Forward)`}
                >
                  <FastForward className="w-2.5 h-2.5" />
                  <span>{activeSpeedClip.speed}x</span>
                </span>
              );
            }
            return null;
          })()}
        </div>

        {/* Right: Fullscreen */}
        <div className="flex items-center gap-1.5 text-[10px] font-mono">
          <button
            onClick={(e) => {
              e.stopPropagation();
              toggleFullscreen();
            }}
            className="p-1.5 rounded bg-[#11131c] border border-[#1f2230] text-slate-400 hover:text-white transition cursor-pointer"
            title={isFullscreen ? "Exit Fullscreen" : "Fullscreen"}
          >
            {isFullscreen ? <Minimize className="w-3.5 h-3.5" /> : <Maximize className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Main Video Monitor Canvas */}
      <div className="flex-1 w-full flex items-center justify-center min-h-0 relative z-10 py-1">
        <div
          ref={canvasStageRef}
          className={`relative bg-black overflow-hidden flex items-center justify-center transition-all duration-150 select-none ${getAspectClass()} ${
            isFullscreen ? "w-full h-full max-w-none max-h-none rounded-none border-0 shadow-none" : "rounded-md border border-[#161822]"
          }`}
        >
          {/* Hidden file input for DaVinci Resolve style Media Relinking */}
          <input
            type="file"
            ref={relinkInputRef}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) {
                onRelinkMedia?.(f);
                setFailedUrls(new Set());
              }
            }}
            className="hidden"
          />
          <input
            type="file"
            ref={folderRelinkInputRef}
            {...({ webkitdirectory: "", directory: "" } as any)}
            multiple
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                onRelinkFolder?.(e.target.files);
                setFailedUrls(new Set());
              }
            }}
            className="hidden"
          />

          {/* STAGE COMPOSITOR: Interactive Visual Composition Canvas with Moveable */}
          {activeStageClip && activeStageClip.stageSlots && activeStageClip.stageSlots.length > 0 ? (
            (() => {
              const allSlots = activeStageClip.stageSlots || [];
              const sortedSlots = [...allSlots]
                .map((slot, idx) => ({ slot, originalIndex: idx }))
                .filter(({ slot }) => slot.visible !== false)
                .sort((a, b) => (a.slot.zIndex ?? a.originalIndex) - (b.slot.zIndex ?? b.originalIndex));

              const effectiveSelectedIds =
                selectedSlotIds.length > 0
                  ? selectedSlotIds
                  : selectedClipId && selectedClipId !== activeStageClip.id
                    ? sortedSlots
                        .filter(({ slot }) => {
                          const tc = slot.trackId
                            ? clips.find(
                                (c) =>
                                  c.trackId === slot.trackId &&
                                  c.type !== "stage" &&
                                  effectiveTime >= c.start - 0.005 &&
                                  effectiveTime < c.start + c.duration
                              )
                            : null;
                          return tc?.id === selectedClipId;
                        })
                        .map(({ slot }) => slot.slotId)
                    : [];

              const selectedTargets = effectiveSelectedIds
                .filter((id) => {
                  const s = allSlots.find((item) => item.slotId === id);
                  return s && !s.locked && s.visible !== false;
                })
                .map((id) => slotRefs.current[id])
                .filter(Boolean) as HTMLElement[];

              const otherGuidelines = sortedSlots
                .filter(({ slot }) => !effectiveSelectedIds.includes(slot.slotId))
                .map(({ slot }) => slotRefs.current[slot.slotId])
                .filter(Boolean) as HTMLElement[];

              const singleSelectedSlot =
                effectiveSelectedIds.length === 1
                  ? allSlots.find((s) => s.slotId === effectiveSelectedIds[0])
                  : null;

              const commitSlotRectFromDom = (targetEl: HTMLElement, slotId: string, newRot?: number) => {
                if (!onUpdateStageSlots || !stageSize.width || !stageSize.height) return;
                const leftPx = parseFloat(targetEl.style.left || "0");
                const topPx = parseFloat(targetEl.style.top || "0");
                const wPx = parseFloat(targetEl.style.width || `${targetEl.offsetWidth}`);
                const hPx = parseFloat(targetEl.style.height || `${targetEl.offsetHeight}`);

                // Support both px (during moveable drag) and % styles
                const xPct = targetEl.style.left.endsWith("%")
                  ? leftPx
                  : (leftPx / stageSize.width) * 100;
                const yPct = targetEl.style.top.endsWith("%")
                  ? topPx
                  : (topPx / stageSize.height) * 100;
                const wPct = targetEl.style.width.endsWith("%")
                  ? wPx
                  : (wPx / stageSize.width) * 100;
                const hPct = targetEl.style.height.endsWith("%")
                  ? hPx
                  : (hPx / stageSize.height) * 100;

                const updated = allSlots.map((s) => {
                  if (s.slotId !== slotId) return s;
                  return {
                    ...s,
                    rect: {
                      x: Number(xPct.toFixed(2)),
                      y: Number(yPct.toFixed(2)),
                      width: Number(Math.max(2, wPct).toFixed(2)),
                      height: Number(Math.max(2, hPct).toFixed(2)),
                    },
                    ...(newRot !== undefined ? { rotation: Number((newRot % 360).toFixed(1)) } : {}),
                  };
                });
                onUpdateStageSlots(activeStageClip.id, updated, undefined, undefined, true);
              };

              return (
                <div
                  className="absolute inset-0 z-20 flex items-center justify-center"
                  onMouseDown={(e) => {
                    if (e.target === e.currentTarget || e.target === stageContainerRef.current) {
                      onSelectSlotIds?.([]);
                      onSelectClip?.(activeStageClip.id);
                    }
                  }}
                >
                  {/* Floating Composition Canvas Toolbar */}
                  {!isPlaying && (
                    <div
                      onMouseDown={(e) => e.stopPropagation()}
                      className="absolute top-2 right-2 z-50 flex items-center gap-1 px-2 py-1 rounded-lg bg-black/80 backdrop-blur-md border border-white/10 shadow-lg text-[10px]"
                    >
                      <button
                        type="button"
                        onClick={() => setSnapEnabled((p) => !p)}
                        className={`flex items-center gap-1 px-1.5 py-0.5 rounded transition cursor-pointer ${
                          snapEnabled
                            ? "bg-sky-500/20 text-sky-300 border border-sky-400/40"
                            : "text-zinc-400 hover:text-zinc-200"
                        }`}
                        title="Toggle Smart Snapping & Guides"
                      >
                        <Magnet className="w-3 h-3" />
                        <span>Snap</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setClipToOutput((p) => !p)}
                        className={`flex items-center gap-1 px-1.5 py-0.5 rounded transition cursor-pointer ${
                          clipToOutput
                            ? "bg-indigo-500/20 text-indigo-300 border border-indigo-400/40"
                            : "text-zinc-400 hover:text-zinc-200"
                        }`}
                        title={clipToOutput ? "Clipping to Output Frame" : "Showing Overflow Outside Boundary"}
                      >
                        <Crop className="w-3 h-3" />
                        <span>{clipToOutput ? "Clipped" : "Overflow"}</span>
                      </button>
                    </div>
                  )}

                  {/* Output Boundary Frame */}
                  <div
                    ref={stageContainerRef}
                    className={`relative w-full h-full ${
                      clipToOutput || isPlaying
                        ? "overflow-hidden"
                        : "overflow-visible ring-1 ring-white/25"
                    }`}
                  >
                    {sortedSlots.map(({ slot, originalIndex }) => {
                      const trackClip = slot.trackId
                        ? clips.find(
                            (c) =>
                              c.trackId === slot.trackId &&
                              c.type !== "stage" &&
                              effectiveTime >= c.start - 0.005 &&
                              effectiveTime < c.start + c.duration
                          )
                        : null;

                      const isSlotSelected = effectiveSelectedIds.includes(slot.slotId);
                      const mediaUrl = slot.trackId ? (trackClip ? trackClip.url : null) : (slot.mediaUrl || null);
                      const isImg =
                        trackClip?.type === "image" ||
                        Boolean(
                          mediaUrl &&
                            (mediaUrl.endsWith(".jpg") ||
                              mediaUrl.endsWith(".png") ||
                              mediaUrl.endsWith(".jpeg") ||
                              mediaUrl.endsWith(".webp") ||
                              mediaUrl.includes("data:image"))
                        );

                      const clipT = (trackClip?.transform || defaultClipTransform()) as any;
                      const posX = clipT.positionX ?? (typeof clipT.position === "object" ? clipT.position?.x : 0) ?? 0;
                      const posY = clipT.positionY ?? (typeof clipT.position === "object" ? clipT.position?.y : 0) ?? 0;
                      const curScaleX = (slot.scaleX ?? 1) * (clipT.scaleX ?? (typeof clipT.scale === "object" ? clipT.scale?.x : clipT.scale) ?? 1.0);
                      const curScaleY = (slot.scaleY ?? 1) * (clipT.scaleY ?? (typeof clipT.scale === "object" ? clipT.scale?.y : clipT.scale) ?? 1.0);
                      const effMirrorH = Boolean(clipT.mirror?.horizontal);
                      const effMirrorV = Boolean(clipT.mirror?.vertical);
                      const effScaleX = curScaleX * (effMirrorH ? -1 : 1);
                      const effScaleY = curScaleY * (effMirrorV ? -1 : 1);
                      const innerRot = clipT.rotation ?? 0;

                      const baseGrade = slot.colorGradeOverride || trackClip?.colorGrade || (isSlotSelected ? colorGrade : undefined);
                      const effectiveGrade = activeAdjustmentClip?.colorGrade
                        ? mergeColorGrades(baseGrade, activeAdjustmentClip.colorGrade)
                        : baseGrade;
                      const slotGrading = computeGrading(effectiveGrade, slot.slotId);

                      const inset = slot.cropInsets;
                      const clipPathCss =
                        inset && (inset.top || inset.right || inset.bottom || inset.left)
                          ? `inset(${inset.top}% ${inset.right}% ${inset.bottom}% ${inset.left}%)`
                          : undefined;

                      const itemStyle: React.CSSProperties = {
                        transform: `translate(${posX}px, ${posY}px) scale(${effScaleX}, ${effScaleY}) rotate(${innerRot}deg)`,
                        objectFit:
                          slot.cropMode === "cover"
                            ? "cover"
                            : slot.cropMode === "stretch"
                              ? "fill"
                              : "contain",
                        filter: slotGrading.filterCss,
                        clipPath: clipPathCss,
                      };

                      return (
                        <div
                          key={slot.slotId}
                          data-slot-id={slot.slotId}
                          ref={(el) => {
                            slotRefs.current[slot.slotId] = el;
                          }}
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            if (e.shiftKey || e.metaKey || e.ctrlKey) {
                              const exists = effectiveSelectedIds.includes(slot.slotId);
                              const next = exists
                                ? effectiveSelectedIds.filter((id) => id !== slot.slotId)
                                : [...effectiveSelectedIds, slot.slotId];
                              onSelectSlotIds?.(next);
                            } else {
                              onSelectSlotIds?.([slot.slotId]);
                            }
                            onSelectClip?.(activeStageClip.id);
                          }}
                          style={{
                            left: `${slot.rect.x}%`,
                            top: `${slot.rect.y}%`,
                            width: `${slot.rect.width}%`,
                            height: `${slot.rect.height}%`,
                            transform: `rotate(${slot.rotation ?? 0}deg)`,
                            transformOrigin: `${slot.anchorX ?? 50}% ${slot.anchorY ?? 50}%`,
                            opacity: slot.opacity ?? 1,
                            borderRadius: slot.cornerRadius ? `${slot.cornerRadius}px` : undefined,
                            zIndex: (slot.zIndex ?? originalIndex) + (isSlotSelected ? 50 : 10),
                          }}
                          className={`absolute p-0 overflow-hidden select-none ${
                            slot.locked ? "cursor-not-allowed" : "cursor-move"
                          } ${
                            isSlotSelected && !isPlaying
                              ? "ring-1 ring-sky-400"
                              : !isPlaying
                                ? "hover:ring-1 hover:ring-sky-400/50"
                                : ""
                          }`}
                        >
                          <div className="relative w-full h-full flex items-center justify-center overflow-hidden bg-[#0c0e16]">
                            {mediaUrl ? (
                              isImg ? (
                                <img
                                  src={mediaUrl}
                                  alt={slot.label}
                                  style={itemStyle}
                                  className="w-full h-full pointer-events-none"
                                />
                              ) : (
                                <video
                                  src={mediaUrl}
                                  style={itemStyle}
                                  className="w-full h-full pointer-events-none"
                                  muted
                                  playsInline
                                  autoPlay={isPlaying}
                                  ref={(el) => {
                                    if (el) {
                                      const offset = trackClip?.offset || 0;
                                      const targetTime = trackClip
                                        ? Math.max(0, effectiveTime - trackClip.start + offset)
                                        : effectiveTime;
                                      if (Math.abs(el.currentTime - targetTime) > 0.15) {
                                        el.currentTime = targetTime;
                                      }
                                      if (isPlaying && el.paused) {
                                        el.play().catch(() => {});
                                      } else if (!isPlaying && !el.paused) {
                                        el.pause();
                                      }
                                    }
                                  }}
                                />
                              )
                            ) : (
                              <div className="w-full h-full flex flex-col items-center justify-center border border-dashed border-white/15 text-zinc-500 text-[10px] font-mono pointer-events-none">
                                <span className="font-semibold text-zinc-300">{slot.shortLabel || slot.label}</span>
                                <span className="text-[9px] text-zinc-500 mt-0.5">
                                  {slot.trackId ? slot.trackId.toUpperCase() : "Unassigned"}
                                </span>
                              </div>
                            )}

                            {/* Lock Badge */}
                            {slot.locked && !isPlaying && (
                              <div className="absolute top-1.5 right-1.5 p-1 rounded bg-black/75 text-amber-400 pointer-events-none">
                                <Lock className="w-3 h-3" />
                              </div>
                            )}

                            {/* Compact Live Dimension Readout when selected */}
                            {isSlotSelected && !isPlaying && (
                              <div className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/80 border border-sky-400/30 text-[9px] font-mono text-sky-200 pointer-events-none">
                                {slot.label} • {Math.round(slot.rect.width)}%×{Math.round(slot.rect.height)}%
                                {(slot.rotation ?? 0) !== 0 ? ` • ${Math.round(slot.rotation ?? 0)}°` : ""}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}

                    {/* Moveable Interactive Handles (Drag, Resize, Rotate, Multi-Select, Snap) */}
                    {!isPlaying && selectedTargets.length > 0 && (
                      <Moveable
                        ref={moveableRef}
                        target={selectedTargets.length === 1 ? selectedTargets[0] : selectedTargets}
                        container={stageContainerRef.current}
                        draggable={true}
                        resizable={true}
                        rotatable={true}
                        keepRatio={singleSelectedSlot?.aspectLocked ?? false}
                        throttleDrag={0}
                        throttleResize={0}
                        throttleRotate={0}
                        snappable={snapEnabled}
                        snapDirections={{
                          top: true,
                          left: true,
                          bottom: true,
                          right: true,
                          center: true,
                          middle: true,
                        }}
                        elementSnapDirections={{
                          top: true,
                          left: true,
                          bottom: true,
                          right: true,
                          center: true,
                          middle: true,
                        }}
                        isDisplaySnapDigit={true}
                        isDisplayInnerSnapDigit={true}
                        verticalGuidelines={[
                          0,
                          stageSize.width / 3,
                          stageSize.width / 2,
                          (2 * stageSize.width) / 3,
                          stageSize.width,
                        ]}
                        horizontalGuidelines={[
                          0,
                          stageSize.height / 3,
                          stageSize.height / 2,
                          (2 * stageSize.height) / 3,
                          stageSize.height,
                        ]}
                        elementGuidelines={otherGuidelines}
                        onDrag={(e) => {
                          e.target.style.left = `${e.left}px`;
                          e.target.style.top = `${e.top}px`;
                        }}
                        onDragEnd={(e) => {
                          const slotId = e.target.getAttribute("data-slot-id");
                          if (slotId && e.lastEvent) {
                            commitSlotRectFromDom(e.target as HTMLElement, slotId);
                          }
                        }}
                        onDragGroup={(e) => {
                          e.events.forEach((ev) => {
                            ev.target.style.left = `${ev.left}px`;
                            ev.target.style.top = `${ev.top}px`;
                          });
                        }}
                        onDragGroupEnd={(e) => {
                          if (!onUpdateStageSlots || !stageSize.width || !stageSize.height) return;
                          const updates = new Map<string, { x: number; y: number }>();
                          e.events.forEach((ev) => {
                            const id = ev.target.getAttribute("data-slot-id");
                            if (id && ev.lastEvent) {
                              updates.set(id, {
                                x: Number(((parseFloat(ev.target.style.left || "0") / stageSize.width) * 100).toFixed(2)),
                                y: Number(((parseFloat(ev.target.style.top || "0") / stageSize.height) * 100).toFixed(2)),
                              });
                            }
                          });
                          if (updates.size > 0) {
                            const nextSlots = allSlots.map((s) =>
                              updates.has(s.slotId)
                                ? { ...s, rect: { ...s.rect, ...updates.get(s.slotId)! } }
                                : s
                            );
                            onUpdateStageSlots(activeStageClip.id, nextSlots, undefined, undefined, true);
                          }
                        }}
                        onResize={(e) => {
                          e.target.style.width = `${e.width}px`;
                          e.target.style.height = `${e.height}px`;
                          e.target.style.left = `${e.drag.left}px`;
                          e.target.style.top = `${e.drag.top}px`;
                        }}
                        onResizeEnd={(e) => {
                          const slotId = e.target.getAttribute("data-slot-id");
                          if (slotId && e.lastEvent) {
                            commitSlotRectFromDom(e.target as HTMLElement, slotId);
                          }
                        }}
                        onResizeGroup={(e) => {
                          e.events.forEach((ev) => {
                            ev.target.style.width = `${ev.width}px`;
                            ev.target.style.height = `${ev.height}px`;
                            ev.target.style.left = `${ev.drag.left}px`;
                            ev.target.style.top = `${ev.drag.top}px`;
                          });
                        }}
                        onResizeGroupEnd={(e) => {
                          if (!onUpdateStageSlots || !stageSize.width || !stageSize.height) return;
                          const updates = new Map<string, { x: number; y: number; width: number; height: number }>();
                          e.events.forEach((ev) => {
                            const id = ev.target.getAttribute("data-slot-id");
                            if (id && ev.lastEvent) {
                              updates.set(id, {
                                x: Number(((parseFloat(ev.target.style.left || "0") / stageSize.width) * 100).toFixed(2)),
                                y: Number(((parseFloat(ev.target.style.top || "0") / stageSize.height) * 100).toFixed(2)),
                                width: Number(((parseFloat(ev.target.style.width || "0") / stageSize.width) * 100).toFixed(2)),
                                height: Number(((parseFloat(ev.target.style.height || "0") / stageSize.height) * 100).toFixed(2)),
                              });
                            }
                          });
                          if (updates.size > 0) {
                            const nextSlots = allSlots.map((s) =>
                              updates.has(s.slotId)
                                ? { ...s, rect: updates.get(s.slotId)! }
                                : s
                            );
                            onUpdateStageSlots(activeStageClip.id, nextSlots, undefined, undefined, true);
                          }
                        }}
                        onRotate={(e) => {
                          e.target.style.transform = `rotate(${e.rotation}deg)`;
                        }}
                        onRotateEnd={(e) => {
                          const slotId = e.target.getAttribute("data-slot-id");
                          if (slotId && e.lastEvent) {
                            commitSlotRectFromDom(e.target as HTMLElement, slotId, e.lastEvent.rotation);
                          }
                        }}
                        onRotateGroup={(e) => {
                          e.events.forEach((ev) => {
                            ev.target.style.transform = `rotate(${ev.rotation}deg)`;
                          });
                        }}
                        onRotateGroupEnd={(e) => {
                          if (!onUpdateStageSlots) return;
                          const updates = new Map<string, number>();
                          e.events.forEach((ev) => {
                            const id = ev.target.getAttribute("data-slot-id");
                            if (id && ev.lastEvent) {
                              updates.set(id, Number((ev.lastEvent.rotation % 360).toFixed(1)));
                            }
                          });
                          if (updates.size > 0) {
                            const nextSlots = allSlots.map((s) =>
                              updates.has(s.slotId) ? { ...s, rotation: updates.get(s.slotId)! } : s
                            );
                            onUpdateStageSlots(activeStageClip.id, nextSlots, undefined, undefined, true);
                          }
                        }}
                      />
                    )}
                  </div>
                </div>
              );
            })()
          ) : activeVisualClips.length > 0 ? (
            (() => {
              const topVideoClip = [...activeVisualClips].reverse().find((c) => c.url && c.type === "video");

              return activeVisualClips.map((clip, idx) => {
                const isSelected = selectedClipId === clip.id;
                const isOffline = (clip.url && failedUrls.has(clip.url)) || clip.offline;

                if (isOffline) {
                  return (
                    <div
                      key={clip.id}
                      onClick={(e) => e.stopPropagation()}
                      className="absolute inset-0 bg-[#0d0f17] flex flex-col items-center justify-center p-6 text-center select-none border border-red-500/30 z-30"
                    >
                      <div className="w-14 h-14 rounded-2xl bg-red-950/50 border border-red-500/50 flex items-center justify-center text-red-400 mb-2.5 shadow-xl">
                        <AlertTriangle className="w-7 h-7" />
                      </div>
                      <span className="text-sm font-bold text-red-400 tracking-wider uppercase font-mono">
                        MEDIA OFFLINE
                      </span>
                      <span className="text-xs text-slate-300 mt-1 font-mono max-w-[280px] truncate">
                        {clip.name}
                      </span>
                      <p className="text-[10px] text-slate-500 mt-0.5 max-w-xs">
                        Session expired or file moved on disk. Relink single file or entire folder.
                      </p>

                      <div className="flex items-center gap-2 mt-3.5">
                        <button
                          type="button"
                          onClick={() => relinkInputRef.current?.click()}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#181a26] hover:bg-[#232738] text-slate-300 font-semibold text-xs border border-white/10 transition cursor-pointer active:scale-95"
                        >
                          <Link2 className="w-3.5 h-3.5" />
                          <span>Relink File</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => folderRelinkInputRef.current?.click()}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs shadow-md shadow-indigo-600/30 transition cursor-pointer active:scale-95"
                        >
                          <FolderSearch className="w-3.5 h-3.5" />
                          <span>Relink Folder...</span>
                        </button>
                      </div>
                    </div>
                  );
                }

                const isImg =
                  clip.type === "image" ||
                  Boolean(clip.url && (clip.url.endsWith(".jpg") || clip.url.endsWith(".png") || clip.url.endsWith(".webp") || clip.url.endsWith(".svg") || clip.url.includes("data:image")));

                const clipT = (clip.transform || defaultClipTransform()) as any;
                
                // Single source of truth for transform:
                // When selected and active transform exists, use transform; otherwise use clipT
                const posX = isSelected && transform ? transform.positionX : (clipT.positionX ?? (typeof clipT.position === "object" ? clipT.position?.x : 0) ?? 0);
                const posY = isSelected && transform ? transform.positionY : (clipT.positionY ?? (typeof clipT.position === "object" ? clipT.position?.y : 0) ?? 0);
                const curScaleX = isSelected && transform ? (transform.scaleX ?? transform.scale ?? 1.0) : (clipT.scaleX ?? (typeof clipT.scale === "object" ? clipT.scale?.x : clipT.scale) ?? 1.0);
                const curScaleY = isSelected && transform ? (transform.scaleY ?? transform.scale ?? 1.0) : (clipT.scaleY ?? (typeof clipT.scale === "object" ? clipT.scale?.y : clipT.scale) ?? 1.0);
                const effMirrorH = isSelected && transform?.mirror ? transform.mirror.horizontal : Boolean(clipT.mirror?.horizontal);
                const effMirrorV = isSelected && transform?.mirror ? transform.mirror.vertical : Boolean(clipT.mirror?.vertical);

                let effScaleX = curScaleX * (effMirrorH ? -1 : 1) * videoScale;
                let effScaleY = curScaleY * (effMirrorV ? -1 : 1) * videoScale;
                const effRot = isSelected && transform ? transform.rotation : (clipT.rotation ?? 0);
                const effOpacity = isSelected && transform?.opacity !== undefined
                  ? (transform.opacity > 1 ? transform.opacity / 100 : transform.opacity)
                  : (clipT.opacity !== undefined ? (clipT.opacity > 1 ? clipT.opacity / 100 : clipT.opacity) : 1.0);

                // Dynamic keyframe interpolation for animated zooms/pacing
                if (clipT.keyframes?.scale && clipT.keyframes.scale.length >= 2) {
                  const elapsed = Math.max(0, effectiveTime - clip.start);
                  const progress = Math.min(1, Math.max(0, elapsed / (clip.duration || 1)));
                  const startVal = clipT.keyframes.scale[0].value;
                  const endVal = clipT.keyframes.scale[1].value;
                  const curX = startVal.x + (endVal.x - startVal.x) * progress;
                  const curY = startVal.y + (endVal.y - startVal.y) * progress;
                  effScaleX = curX * (effMirrorH ? -1 : 1) * videoScale;
                  effScaleY = curY * (effMirrorV ? -1 : 1) * videoScale;
                }

                // Compute real-time Color Grading filter strictly for this specific clip (never bleed to other timeline clips)
                const activeVisualClip = activeVisualClips[activeVisualClips.length - 1];
                const activeTargetClipId = selectedClipId || activeVisualClip?.id || clips.find((c) => c.type === "video" || c.type === "image")?.id || clips[0]?.id;
                const isTargetedClip = isSelected || (clip.id === activeTargetClipId);
                const baseGrade = isTargetedClip ? (clip.colorGrade || colorGrade) : clip.colorGrade;
                const activeCg = activeAdjustmentClip?.colorGrade
                  ? mergeColorGrades(baseGrade, activeAdjustmentClip.colorGrade)
                  : baseGrade;
                const { filterCss, imageFilterCss, matrixValues, filterId, curveTables } = computeGrading(activeCg, clip.id);

                const effCrop = isSelected && transform?.crop ? transform.crop : clipT.crop;
                let clipPathCss: string | undefined = undefined;
                if (effCrop && !isCropping && (effCrop.top || effCrop.bottom || effCrop.left || effCrop.right)) {
                  clipPathCss = `inset(${effCrop.top}% ${effCrop.right}% ${effCrop.bottom}% ${effCrop.left}%)`;
                }
                const effCornerRadius = clip.cornerRadius ?? 0;
                const effBlend = (isSelected && transform?.blendMode ? transform.blendMode : clipT.blendMode) || "normal";
                const effBlendCss = effBlend !== "normal" ? effBlend : undefined;

                const visualStyle: React.CSSProperties = {
                  transform: `translate(${posX}px, ${posY}px) scale(${effScaleX}, ${effScaleY}) rotate(${effRot}deg)`,
                  opacity: effOpacity,
                  filter: isImg && curveTables ? (imageFilterCss || filterCss) : filterCss,
                  mixBlendMode: effBlendCss as any,
                  clipPath: clipPathCss,
                  borderRadius: effCornerRadius ? `${effCornerRadius}%` : undefined,
                  zIndex: 10 + idx,
                };

                const isRegion = clip.name?.toLowerCase().includes("region") || (clip.trackId === "v2" && !clip.url);

                // Gizmo ONLY visible when paused, not fullscreen, explicitly selected, and not cropping
                const renderGizmo = isSelected && !isRegion && !isFullscreen && !isPlaying && !isCropping && (
                  <div
                    key={`gizmo_${clip.id}`}
                    style={visualStyle}
                    onMouseDown={(e) => {
                      if (e.target === e.currentTarget) {
                        startCanvasDrag(e, "move");
                      }
                    }}
                    className="absolute inset-0 pointer-events-auto border border-zinc-400/60 cursor-move"
                  >
                    {/* Position & Scale readout badge */}
                    {(Math.abs(posX) > 0.5 || Math.abs(posY) > 0.5 || Math.abs(effScaleX - 1) > 0.05) && (
                      <div className="absolute -top-7 left-2 px-1.5 py-0.5 rounded bg-black/80 border border-white/10 text-[9px] font-mono text-zinc-300 pointer-events-none">
                        X: {Math.round(posX)}px Y: {Math.round(posY)}px {effScaleX !== 1 && `• ${effScaleX.toFixed(2)}x`}
                      </div>
                    )}

                    {/* Top Rotate Handle */}
                    <div
                      onMouseDown={(e) => startCanvasDrag(e, "rotate")}
                      className="absolute -top-7 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-full bg-[#12141d]/90 hover:bg-zinc-700 border border-zinc-500 text-[9px] font-mono text-zinc-200 flex items-center gap-1 cursor-ew-resize shadow-md transition z-20"
                      title="Drag to Rotate"
                    >
                      <RotateCw className="w-2.5 h-2.5 text-zinc-300" />
                      <span>{Math.round(effRot)}°</span>
                    </div>

                    {/* Edge Crop Handles: Directly invokes interactive canvas crop mode */}
                    {/* Left Edge Crop Handle */}
                    <div
                      onPointerDown={(e) => handleStartCropWithDrag(e, "left", clip.id)}
                      className="absolute top-1/2 -left-1.5 -translate-y-1/2 w-2 h-7 rounded-full bg-white border border-zinc-600 cursor-ew-resize hover:scale-125 transition shadow-sm z-20"
                      title="Crop Left"
                    />
                    {/* Right Edge Crop Handle */}
                    <div
                      onPointerDown={(e) => handleStartCropWithDrag(e, "right", clip.id)}
                      className="absolute top-1/2 -right-1.5 -translate-y-1/2 w-2 h-7 rounded-full bg-white border border-zinc-600 cursor-ew-resize hover:scale-125 transition shadow-sm z-20"
                      title="Crop Right"
                    />
                    {/* Top Edge Crop Handle */}
                    <div
                      onPointerDown={(e) => handleStartCropWithDrag(e, "top", clip.id)}
                      className="absolute -top-1.5 left-1/2 -translate-x-1/2 h-2 w-7 rounded-full bg-white border border-zinc-600 cursor-ns-resize hover:scale-125 transition shadow-sm z-20"
                      title="Crop Top"
                    />
                    {/* Bottom Edge Crop Handle */}
                    <div
                      onPointerDown={(e) => handleStartCropWithDrag(e, "bottom", clip.id)}
                      className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 h-2 w-7 rounded-full bg-white border border-zinc-600 cursor-ns-resize hover:scale-125 transition shadow-sm z-20"
                      title="Crop Bottom"
                    />

                    {/* Corner Handles: Proportional Scale */}
                    <div
                      onMouseDown={(e) => startCanvasDrag(e, "scale")}
                      className="absolute -top-1.5 -left-1.5 w-3 h-3 rounded-xs bg-white border border-zinc-600 cursor-nwse-resize hover:scale-125 transition shadow-sm z-20"
                      title="Drag Corner to Scale Proportionally"
                    />
                    <div
                      onMouseDown={(e) => startCanvasDrag(e, "scale")}
                      className="absolute -top-1.5 -right-1.5 w-3 h-3 rounded-xs bg-white border border-zinc-600 cursor-nesw-resize hover:scale-125 transition shadow-sm z-20"
                      title="Drag Corner to Scale Proportionally"
                    />
                    <div
                      onMouseDown={(e) => startCanvasDrag(e, "scale")}
                      className="absolute -bottom-1.5 -left-1.5 w-3 h-3 rounded-xs bg-white border border-zinc-600 cursor-nesw-resize hover:scale-125 transition shadow-sm z-20"
                      title="Drag Corner to Scale Proportionally"
                    />
                    <div
                      onMouseDown={(e) => startCanvasDrag(e, "scale")}
                      className="absolute -bottom-1.5 -right-1.5 w-3 h-3 rounded-xs bg-white border border-zinc-600 cursor-nwse-resize hover:scale-125 transition shadow-sm z-20"
                      title="Drag Corner to Scale Proportionally"
                    />
                  </div>
                );

                if (isImg && clip.url) {
                  return (
                    <div key={clip.id} className="contents">
                      {filterId && (
                        <svg
                          style={{ position: "absolute", width: 0, height: 0, pointerEvents: "none" }}
                          aria-hidden="true"
                        >
                          <defs>
                            <filter id={filterId} colorInterpolationFilters="sRGB">
                              {matrixValues && (
                                <feColorMatrix
                                  in="SourceGraphic"
                                  result={curveTables ? "matrixOut" : undefined}
                                  type="matrix"
                                  values={matrixValues}
                                />
                              )}
                              {curveTables && (
                                <feComponentTransfer in={matrixValues ? "matrixOut" : "SourceGraphic"}>
                                  <feFuncR type="table" tableValues={curveTables.r} />
                                  <feFuncG type="table" tableValues={curveTables.g} />
                                  <feFuncB type="table" tableValues={curveTables.b} />
                                </feComponentTransfer>
                              )}
                            </filter>
                          </defs>
                        </svg>
                      )}
                      {/* Split Comparison Left (Original Un-graded) for Images */}
                      {isColorSplitCompare && isSelected && (
                        <img
                          src={clip.url}
                          alt={`${clip.name} (Original)`}
                          style={{
                            ...visualStyle,
                            filter: undefined,
                            clipPath: "polygon(0 0, 50% 0, 50% 100%, 0 100%)",
                          }}
                          className="absolute inset-0 w-full h-full object-contain pointer-events-none origin-center"
                        />
                      )}
                      <img
                        src={clip.url}
                        alt={clip.name}
                        onError={() => clip.url && setFailedUrls((prev) => new Set(prev).add(clip.url!))}
                        onMouseDown={(e) => {
                          e.stopPropagation();
                          onSelectClip?.(clip.id);
                          startCanvasDrag(e, "move");
                        }}
                        style={{
                          ...visualStyle,
                          clipPath: isColorSplitCompare && isSelected ? "polygon(50% 0, 100% 0, 100% 100%, 50% 100%)" : visualStyle.clipPath,
                        }}
                        className={`absolute inset-0 w-full h-full object-contain pointer-events-auto cursor-pointer origin-center ${isPlaying ? "" : "transition-transform duration-75"}`}
                      />
                      {/* Split Comparison Center Divider */}
                      {isColorSplitCompare && isSelected && (
                        <div
                          style={{
                            transform: visualStyle.transform,
                            zIndex: ((visualStyle.zIndex as number) || 10) + 1,
                          }}
                          className="absolute inset-0 pointer-events-none"
                        >
                          <div className="absolute top-0 bottom-0 left-1/2 -translate-x-1/2 w-[2px] bg-white shadow-[0_0_8px_rgba(0,0,0,0.8)]">
                            <span className="absolute top-3 -left-16 px-1.5 py-0.5 rounded bg-black/80 text-[8px] font-mono font-bold text-zinc-300 border border-white/20 select-none">
                              ORIGINAL
                            </span>
                            <span className="absolute top-3 left-2 px-1.5 py-0.5 rounded bg-black/80 text-[8px] font-mono font-bold text-zinc-300 border border-white/20 select-none">
                              GRADED
                            </span>
                          </div>
                        </div>
                      )}
                      {renderGizmo}
                    </div>
                  );
                }

                if (clip.url && clip.type === "video") {
                  return (
                    <div key={clip.id} className="contents">
                      {filterId && (
                        <svg
                          style={{ position: "absolute", width: 0, height: 0, pointerEvents: "none" }}
                          aria-hidden="true"
                        >
                          <defs>
                            <filter id={filterId} colorInterpolationFilters="sRGB">
                              {matrixValues && (
                                <feColorMatrix
                                  in="SourceGraphic"
                                  result={curveTables ? "matrixOut" : undefined}
                                  type="matrix"
                                  values={matrixValues}
                                />
                              )}
                              {curveTables && (
                                <feComponentTransfer in={matrixValues ? "matrixOut" : "SourceGraphic"}>
                                  <feFuncR type="table" tableValues={curveTables.r} />
                                  <feFuncG type="table" tableValues={curveTables.g} />
                                  <feFuncB type="table" tableValues={curveTables.b} />
                                </feComponentTransfer>
                              )}
                            </filter>
                          </defs>
                        </svg>
                      )}
                      {/* Split Comparison Left (Original Un-graded) for Video */}
                      {isColorSplitCompare && isSelected && (
                        <video
                          src={clip.url}
                          playsInline
                          muted
                          style={{
                            ...visualStyle,
                            filter: undefined,
                            clipPath: "polygon(0 0, 50% 0, 50% 100%, 0 100%)",
                          }}
                          className="absolute inset-0 w-full h-full object-contain pointer-events-none origin-center"
                          ref={(el) => {
                            if (el && videoRef.current) {
                              el.currentTime = videoRef.current.currentTime;
                            }
                          }}
                        />
                      )}
                      <video
                        ref={clip.id === topVideoClip?.id ? videoRef : undefined}
                        src={clip.url}
                        playsInline
                        muted={isMuted}
                        onLoadedMetadata={(e) => {
                          const vid = e.currentTarget;
                          const clipSpeed = clip.speed && clip.speed > 0 ? clip.speed : 1.0;
                          vid.playbackRate = clipSpeed;
                        }}
                        onError={() => clip.url && setFailedUrls((prev) => new Set(prev).add(clip.url!))}
                        onMouseDown={(e) => {
                          e.stopPropagation();
                          onSelectClip?.(clip.id);
                          startCanvasDrag(e, "move");
                        }}
                        style={{
                          ...visualStyle,
                          clipPath: isColorSplitCompare && isSelected ? "polygon(50% 0, 100% 0, 100% 100%, 50% 100%)" : visualStyle.clipPath,
                        }}
                        className={`absolute inset-0 w-full h-full object-contain pointer-events-auto cursor-pointer origin-center ${isPlaying ? "" : "transition-transform duration-75"}`}
                      />
                      {/* Split Comparison Center Divider */}
                      {isColorSplitCompare && isSelected && (
                        <div
                          style={{
                            transform: visualStyle.transform,
                            zIndex: ((visualStyle.zIndex as number) || 10) + 1,
                          }}
                          className="absolute inset-0 pointer-events-none"
                        >
                          <div className="absolute top-0 bottom-0 left-1/2 -translate-x-1/2 w-[2px] bg-white shadow-[0_0_8px_rgba(0,0,0,0.8)]">
                            <span className="absolute top-3 -left-16 px-1.5 py-0.5 rounded bg-black/80 text-[8px] font-mono font-bold text-zinc-300 border border-white/20 select-none">
                              ORIGINAL
                            </span>
                            <span className="absolute top-3 left-2 px-1.5 py-0.5 rounded bg-black/80 text-[8px] font-mono font-bold text-zinc-300 border border-white/20 select-none">
                              GRADED
                            </span>
                          </div>
                        </div>
                      )}
                      {renderGizmo}
                    </div>
                  );
                }

                // AI Region / Scoped Adjustment Layer Overlay (Non-blocking, clean borderless monitor)
                if (isRegion) {
                  return (
                    <div
                      key={clip.id}
                      className="absolute inset-0 pointer-events-none"
                      style={{ zIndex: 30 + idx }}
                    >
                      {isSelected && (
                        <div className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded bg-black/80 border border-white/10 text-[10px] font-mono text-indigo-300 flex items-center gap-1.5 shadow-sm">
                          <span className="w-1.5 h-1.5 rounded-full bg-indigo-400" />
                          <span className="font-semibold">{clip.name}</span>
                          <span className="text-slate-400 font-sans">
                            [{clip.start.toFixed(1)}s - {(clip.start + clip.duration).toFixed(1)}s]
                          </span>
                        </div>
                      )}
                    </div>
                  );
                }

                // Fallback Scene Block
                return (
                  <div
                    key={clip.id}
                    style={{ zIndex: 10 + idx }}
                    className="absolute inset-0 w-full h-full flex flex-col items-center justify-center bg-[#101322]/80 border border-white/10 text-slate-300 p-6 select-none"
                  >
                    <div className="w-12 h-12 rounded-xl bg-indigo-950/60 border border-indigo-500/40 flex items-center justify-center text-indigo-400 mb-2 shadow-lg">
                      <Grid className="w-6 h-6" />
                    </div>
                    <span className="text-sm font-semibold tracking-wide text-white">{clip.name}</span>
                    <span className="text-[10px] font-mono text-indigo-400 mt-1 uppercase">
                      TRACK {clip.trackId?.toUpperCase() || "V1"} • ACTIVE SCENE
                    </span>
                  </div>
                );
              });
            })()
          ) : videoUrl && clips.length === 0 ? (
            /* Fallback single media preview when timeline has 0 clips */
            (() => {
              const { filterCss: fbFilterCss, imageFilterCss: fbImgFilterCss, matrixValues: fbMatrix, filterId: fbFilterId, curveTables: fbCurveTables } = computeGrading(colorGrade, "fallback");
              return (
                <>
                  {fbFilterId && (
                    <svg
                      style={{ position: "absolute", width: 0, height: 0, pointerEvents: "none" }}
                      aria-hidden="true"
                    >
                      <defs>
                        <filter id={fbFilterId} colorInterpolationFilters="sRGB">
                          {fbMatrix && (
                            <feColorMatrix
                              in="SourceGraphic"
                              result={fbCurveTables ? "matrixOut" : undefined}
                              type="matrix"
                              values={fbMatrix}
                            />
                          )}
                          {fbCurveTables && (
                            <feComponentTransfer in={fbMatrix ? "matrixOut" : "SourceGraphic"}>
                              <feFuncR type="table" tableValues={fbCurveTables.r} />
                              <feFuncG type="table" tableValues={fbCurveTables.g} />
                              <feFuncB type="table" tableValues={fbCurveTables.b} />
                            </feComponentTransfer>
                          )}
                        </filter>
                      </defs>
                    </svg>
                  )}
                  {mediaType === "image" ? (
                    <img
                      src={videoUrl}
                      alt={mediaName || "Image Canvas"}
                      style={{
                        transform: `translate(${transform.positionX}%, ${transform.positionY}%) scale(${(transform.scaleX ?? transform.scale ?? 1.0) * videoScale}, ${(transform.scaleY ?? transform.scale ?? 1.0) * videoScale}) rotate(${transform.rotation}deg)`,
                        opacity: transform.opacity ?? 1,
                        filter: fbImgFilterCss || fbFilterCss,
                      }}
                      className="w-full h-full object-contain pointer-events-none origin-center"
                    />
                  ) : mediaType === "video" ? (
                    <video
                      ref={videoRef}
                      src={videoUrl}
                      playsInline
                      muted={isMuted}
                      style={{
                        transform: `translate(${transform.positionX}%, ${transform.positionY}%) scale(${(transform.scaleX ?? transform.scale ?? 1.0) * videoScale}, ${(transform.scaleY ?? transform.scale ?? 1.0) * videoScale}) rotate(${transform.rotation}deg)`,
                        opacity: transform.opacity ?? 1,
                        filter: fbFilterCss,
                      }}
                      className="w-full h-full object-contain pointer-events-none origin-center"
                    />
                  ) : null}
                </>
              );
            })()
          ) : (
            /* Clean black monitor canvas when no clip is on the timeline or playhead is outside clips */
            <div className="w-full h-full bg-[#000000]" />
          )}

          {/* Action Safe (93%) & Title Safe (90%) Guides */}
          {showSafeAreas && (
            <div className="absolute inset-0 pointer-events-none z-20">
              <div className="absolute inset-[3.5%] border border-dashed border-cyan-400/50 rounded-sm">
                <span className="absolute top-1 left-1.5 text-[8px] font-mono text-cyan-400/80 bg-black/60 px-1 rounded">
                  ACTION SAFE (93%)
                </span>
              </div>
              <div className="absolute inset-[5%] border border-dashed border-amber-400/50 rounded-sm">
                <span className="absolute top-1 left-1.5 text-[8px] font-mono text-amber-400/80 bg-black/60 px-1 rounded">
                  TITLE SAFE (90%)
                </span>
              </div>
            </div>
          )}

          {/* Rule-of-Thirds Grid */}
          {showGrid && (
            <div className="absolute inset-0 pointer-events-none grid grid-cols-3 grid-rows-3 z-20">
              <div className="border-r border-b border-white/15" />
              <div className="border-r border-b border-white/15" />
              <div className="border-b border-white/15" />
              <div className="border-r border-b border-white/15" />
              <div className="border-r border-b border-white/15" />
              <div className="border-b border-white/15" />
              <div className="border-r border-b border-white/15" />
              <div className="border-r border-b border-white/15" />
              <div />
            </div>
          )}
          {/* On-Canvas Interactive Crop Overlay matching user screenshot */}
          {isCropping && (
            <div className="absolute inset-0 z-40 pointer-events-none select-none">
              {/* Dark Mask Top */}
              <div
                style={{ height: `${draftCrop.top}%` }}
                className="absolute top-0 inset-x-0 bg-black/65 backdrop-blur-[0.5px]"
              />
              {/* Dark Mask Bottom */}
              <div
                style={{ height: `${draftCrop.bottom}%` }}
                className="absolute bottom-0 inset-x-0 bg-black/65 backdrop-blur-[0.5px]"
              />
              {/* Dark Mask Left */}
              <div
                style={{
                  top: `${draftCrop.top}%`,
                  bottom: `${draftCrop.bottom}%`,
                  width: `${draftCrop.left}%`,
                }}
                className="absolute left-0 bg-black/65 backdrop-blur-[0.5px]"
              />
              {/* Dark Mask Right */}
              <div
                style={{
                  top: `${draftCrop.top}%`,
                  bottom: `${draftCrop.bottom}%`,
                  width: `${draftCrop.right}%`,
                }}
                className="absolute right-0 bg-black/65 backdrop-blur-[0.5px]"
              />

              {/* The Interactive Bounding Crop Box */}
              <div
                style={{
                  top: `${draftCrop.top}%`,
                  bottom: `${draftCrop.bottom}%`,
                  left: `${draftCrop.left}%`,
                  right: `${draftCrop.right}%`,
                }}
                className="absolute border border-white/80 shadow-[0_0_0_1px_rgba(0,0,0,0.5)]"
              >
                {/* 4 Corner Angle Brackets (white bold right angles) */}
                <div
                  onPointerDown={(e) => startCropHandleDrag(e, "top-left")}
                  className="absolute -top-1 -left-1 w-5 h-5 pointer-events-auto cursor-nwse-resize z-50 hover:scale-125 transition-transform"
                  title="Crop Corner"
                >
                  <div className="w-full h-full border-t-[3.5px] border-l-[3.5px] border-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.8)]" />
                </div>

                <div
                  onPointerDown={(e) => startCropHandleDrag(e, "top-right")}
                  className="absolute -top-1 -right-1 w-5 h-5 pointer-events-auto cursor-nesw-resize z-50 hover:scale-125 transition-transform"
                  title="Crop Corner"
                >
                  <div className="w-full h-full border-t-[3.5px] border-r-[3.5px] border-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.8)]" />
                </div>

                <div
                  onPointerDown={(e) => startCropHandleDrag(e, "bottom-left")}
                  className="absolute -bottom-1 -left-1 w-5 h-5 pointer-events-auto cursor-nesw-resize z-50 hover:scale-125 transition-transform"
                  title="Crop Corner"
                >
                  <div className="w-full h-full border-b-[3.5px] border-l-[3.5px] border-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.8)]" />
                </div>

                <div
                  onPointerDown={(e) => startCropHandleDrag(e, "bottom-right")}
                  className="absolute -bottom-1 -right-1 w-5 h-5 pointer-events-auto cursor-nwse-resize z-50 hover:scale-125 transition-transform"
                  title="Crop Corner"
                >
                  <div className="w-full h-full border-b-[3.5px] border-r-[3.5px] border-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.8)]" />
                </div>

                {/* 4 Mid-Edge White Rounded Pills */}
                <div
                  onPointerDown={(e) => startCropHandleDrag(e, "top")}
                  className="absolute -top-1.5 left-1/2 -translate-x-1/2 w-8 h-2 bg-white rounded-full border border-black/40 shadow-md cursor-ns-resize pointer-events-auto hover:scale-110 transition z-50"
                  title="Crop Top"
                />
                <div
                  onPointerDown={(e) => startCropHandleDrag(e, "bottom")}
                  className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 w-8 h-2 bg-white rounded-full border border-black/40 shadow-md cursor-ns-resize pointer-events-auto hover:scale-110 transition z-50"
                  title="Crop Bottom"
                />
                <div
                  onPointerDown={(e) => startCropHandleDrag(e, "left")}
                  className="absolute top-1/2 -left-1.5 -translate-y-1/2 w-2 h-8 bg-white rounded-full border border-black/40 shadow-md cursor-ew-resize pointer-events-auto hover:scale-110 transition z-50"
                  title="Crop Left"
                />
                <div
                  onPointerDown={(e) => startCropHandleDrag(e, "right")}
                  className="absolute top-1/2 -right-1.5 -translate-y-1/2 w-2 h-8 bg-white rounded-full border border-black/40 shadow-md cursor-ew-resize pointer-events-auto hover:scale-110 transition z-50"
                  title="Crop Right"
                />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Floating Bottom Action Bar: On-Canvas Crop Toolbar (Image 1) OR Transport Bar */}
      {isCropping ? (
        <div className="bg-[#12141c]/95 backdrop-blur-md border border-[#2b2e40] px-4 py-2 rounded-full flex items-center gap-3 text-slate-300 shadow-2xl shrink-0 z-50">
          {/* Cancel Button */}
          <button
            type="button"
            onClick={handleCancelCrop}
            className="flex items-center gap-1.5 text-xs text-slate-300 hover:text-white transition cursor-pointer"
            title="Cancel Crop (Esc)"
          >
            <X className="w-3.5 h-3.5" />
            <span>Cancel</span>
            <span className="text-[10px] text-slate-500 font-mono">Esc</span>
          </button>

          <div className="w-[1px] h-4 bg-white/15" />

          {/* Ratio Dropdown */}
          <div ref={cropRatioMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setIsCropRatioOpen((v) => !v)}
              className="flex items-center gap-1.5 text-xs text-slate-200 hover:text-white transition cursor-pointer"
              title="Aspect Ratio Preset"
            >
              <Crop className="w-3.5 h-3.5 text-slate-400" />
              <span className="font-medium">{cropPreset}</span>
              <ChevronDown className="w-3 h-3 text-slate-400" />
            </button>

            {isCropRatioOpen && (
              <div className="absolute bottom-full left-0 mb-2 w-32 rounded-xl bg-[#141624] border border-[#2b2e42] shadow-2xl py-1 z-50 divide-y divide-[#1e2232]">
                {["Free", "Original", "16:9", "9:16", "4:3", "1:1", "21:9"].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => handleApplyRatioPreset(preset)}
                    className={`w-full px-3 py-1.5 text-left text-xs transition cursor-pointer ${
                      cropPreset === preset
                        ? "text-indigo-400 font-bold bg-white/[0.04]"
                        : "text-slate-300 hover:bg-white/[0.08] hover:text-white"
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="w-[1px] h-4 bg-white/15" />

          {/* Live Dimension Readout */}
          <span className="text-xs font-mono text-slate-400">
            {Math.max(10, Math.round(((100 - draftCrop.left - draftCrop.right) / 100) * 1920))} ×{" "}
            {Math.max(10, Math.round(((100 - draftCrop.top - draftCrop.bottom) / 100) * 1080))}
          </span>

          {/* Apply Button */}
          <button
            type="button"
            onClick={handleApplyCrop}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white text-black font-semibold text-xs hover:bg-slate-200 shadow-sm active:scale-95 transition cursor-pointer"
            title="Apply Crop (Enter)"
          >
            <Check className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>Apply</span>
            <span className="text-[10px] opacity-60 font-mono">↵</span>
          </button>
        </div>
      ) : (
        /* Floating Bottom Transport Bar */
        <div className="bg-[#11131c]/95 backdrop-blur-md border border-[#1f2230] px-4 py-1.5 rounded-full flex items-center gap-3.5 text-slate-300 shadow-xl shrink-0 z-30">
          <button
            onClick={(e) => {
              e.stopPropagation();
              setCurrentTime(0);
            }}
            className="p-1 rounded-full hover:bg-white/[0.08] text-slate-400 hover:text-white transition cursor-pointer"
            title="Return to Start"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={(e) => {
              e.stopPropagation();
              stepFrames(-1);
            }}
            className="p-1 rounded-full hover:bg-white/[0.08] text-slate-400 hover:text-white transition cursor-pointer"
            title="Step 1 Frame Back (Left Arrow)"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>

          {/* Play / Pause Toggle Button */}
          <button
            onClick={(e) => {
              e.stopPropagation();
              setIsPlaying((prev) => !prev);
            }}
            className="w-8 h-8 rounded-full bg-white text-black flex items-center justify-center hover:bg-slate-200 transition active:scale-95 shadow-md cursor-pointer"
            title="Play / Pause (Space)"
          >
            {isPlaying ? (
              <Pause className="w-3.5 h-3.5 fill-current" />
            ) : (
              <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
            )}
          </button>

          <button
            onClick={(e) => {
              e.stopPropagation();
              stepFrames(1);
            }}
            className="p-1 rounded-full hover:bg-white/[0.08] text-slate-400 hover:text-white transition cursor-pointer"
            title="Step 1 Frame Forward (Right Arrow)"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>

          <div className="h-3 w-px bg-[#262a3c]" />

          <button
            onClick={(e) => {
              e.stopPropagation();
              setIsMuted((prev) => !prev);
            }}
            className={`p-1 rounded-full transition cursor-pointer ${
              isMuted ? "text-red-400" : "text-slate-400 hover:text-white hover:bg-white/[0.08]"
            }`}
            title={isMuted ? "Unmute" : "Mute"}
          >
            {isMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      )}
    </section>
  );
}
