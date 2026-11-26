import React, { useState, useRef, useMemo, useEffect, useCallback } from "react";
import {
  Columns,
  ClipboardCopy,
  ClipboardPaste,
  Check,
  Plus,
  RotateCcw,
  Undo2,
  Redo2,
  Trash2,
  FolderDown,
  Eye,
  EyeOff,
} from "lucide-react";
import { ColorWheels } from "./ColorWheels";
import { ColorCurves } from "./ColorCurves";
import { Scrubber } from "#/components/smoothui/ui/scrubber";
import { ScrollArea } from "#/components/ui/scroll-area";
import { Tooltip, TooltipTrigger, TooltipContent } from "#/components/ui/tooltip";
import { DEFAULT_CLEAN_GRADE } from "#/lib/openrv-color";
import {
  BUILTIN_LUTS,
  getStoredProjectLuts,
  saveProjectLut,
  type LutItem,
} from "@/lib/lut-generator";
import type { ClipColorGrade, ColorWheelValue, TimelineClip } from "@/types/editor";

export interface GradePanelProps {
  grade: ClipColorGrade;
  onChangeGrade: (updated: Partial<ClipColorGrade>) => void;
  onCommit: () => void;
  onReset?: () => void;
  onRemoveGrade?: () => void;
  onSaveLook?: () => void;
  isBypassed?: boolean;
  onToggleBypass?: () => void;
  selectedClip?: TimelineClip | null;
}

export interface LookPreset {
  id: string;
  name: string;
  category: "Cinematic" | "Film" | "Creative" | "Vintage" | "Commercial";
  grade: Partial<ClipColorGrade>;
  previewFilterCss: string;
  fallbackThumbnail: string;
}

export const LOOK_PRESETS: LookPreset[] = [
  {
    id: "kodak_2383",
    name: "Kodak 2383",
    category: "Film",
    grade: {
      presetName: "Kodak 2383",
      exposure: 0.05,
      contrast: 28,
      highlights: -14,
      shadows: 12,
      whites: -6,
      blacks: 4,
      temperature: 10,
      tint: -4,
      saturation: 18,
      vibrance: 16,
      lift: { x: -0.06, y: 0.05, luma: -0.04 },
      gamma: { x: 0.03, y: -0.02, luma: 0.02 },
      gain: { x: 0.12, y: -0.04, luma: 0.12 },
      offset: { x: 0, y: 0, luma: 0 },
      curves: {
        rgb: [{ x: 0, y: 0 }, { x: 0.25, y: 0.18 }, { x: 0.75, y: 0.82 }, { x: 1, y: 1 }],
        shadows: [{ x: 0, y: 0 }, { x: 0.25, y: 0.20 }, { x: 1, y: 1 }],
        midtones: [{ x: 0, y: 0 }, { x: 0.5, y: 0.52 }, { x: 1, y: 1 }],
        highlights: [{ x: 0, y: 0 }, { x: 0.8, y: 0.84 }, { x: 1, y: 0.98 }],
        saturation: [{ x: 0, y: 0 }, { x: 0.5, y: 0.56 }, { x: 1, y: 1 }],
        hue: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        brightness: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        r: [{ x: 0, y: 0 }, { x: 0.5, y: 0.54 }, { x: 1, y: 1 }],
        g: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        b: [{ x: 0, y: 0 }, { x: 0.5, y: 0.46 }, { x: 1, y: 1 }],
      },
      lutName: "Kodak_2383.cube",
    },
    previewFilterCss: "contrast(128%) saturate(118%) sepia(12%) hue-rotate(-4deg)",
    fallbackThumbnail: "https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?auto=format&fit=crop&w=260&q=80",
  },
  {
    id: "fuji_3513",
    name: "Fuji 3513",
    category: "Film",
    grade: {
      presetName: "Fuji 3513",
      exposure: 0.02,
      contrast: 22,
      highlights: -18,
      shadows: 16,
      whites: -8,
      blacks: 6,
      temperature: -4,
      tint: -2,
      saturation: 14,
      vibrance: 18,
      lift: { x: -0.04, y: 0.02, luma: -0.02 },
      gamma: { x: -0.02, y: 0.03, luma: 0.01 },
      gain: { x: 0.08, y: -0.06, luma: 0.08 },
      offset: { x: 0, y: 0, luma: 0 },
      curves: {
        rgb: [{ x: 0, y: 0 }, { x: 0.22, y: 0.16 }, { x: 0.78, y: 0.84 }, { x: 1, y: 1 }],
        shadows: [{ x: 0, y: 0 }, { x: 0.3, y: 0.24 }, { x: 1, y: 1 }],
        midtones: [{ x: 0, y: 0 }, { x: 0.5, y: 0.5 }, { x: 1, y: 1 }],
        highlights: [{ x: 0, y: 0 }, { x: 0.75, y: 0.78 }, { x: 1, y: 1 }],
        saturation: [{ x: 0, y: 0 }, { x: 0.5, y: 0.54 }, { x: 1, y: 1 }],
        hue: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        brightness: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        r: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        g: [{ x: 0, y: 0 }, { x: 0.5, y: 0.53 }, { x: 1, y: 1 }],
        b: [{ x: 0, y: 0 }, { x: 0.5, y: 0.52 }, { x: 1, y: 1 }],
      },
      lutName: "Fuji_3513.cube",
    },
    previewFilterCss: "contrast(122%) saturate(114%) hue-rotate(4deg)",
    fallbackThumbnail: "https://images.unsplash.com/photo-1518495973542-4542c06a5843?auto=format&fit=crop&w=260&q=80",
  },
  {
    id: "teal_orange",
    name: "Teal & Orange",
    category: "Cinematic",
    grade: {
      presetName: "Teal & Orange",
      exposure: -0.05,
      contrast: 35,
      highlights: -18,
      shadows: 14,
      whites: 5,
      blacks: -8,
      temperature: 16,
      tint: -4,
      saturation: 32,
      vibrance: 24,
      lift: { x: -0.14, y: 0.08, luma: -0.05 },
      gamma: { x: 0.04, y: -0.02, luma: 0.03 },
      gain: { x: 0.18, y: -0.08, luma: 0.18 },
      offset: { x: 0, y: 0, luma: 0 },
      curves: {
        rgb: [{ x: 0, y: 0 }, { x: 0.28, y: 0.22 }, { x: 0.72, y: 0.80 }, { x: 1, y: 1 }],
        shadows: [{ x: 0, y: 0 }, { x: 0.35, y: 0.28 }, { x: 1, y: 1 }],
        midtones: [{ x: 0, y: 0 }, { x: 0.5, y: 0.52 }, { x: 1, y: 1 }],
        highlights: [{ x: 0, y: 0 }, { x: 0.7, y: 0.74 }, { x: 1, y: 1 }],
        saturation: [{ x: 0, y: 0 }, { x: 0.5, y: 0.65 }, { x: 1, y: 1 }],
        hue: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        brightness: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        r: [{ x: 0, y: 0 }, { x: 0.6, y: 0.65 }, { x: 1, y: 1 }],
        g: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        b: [{ x: 0, y: 0 }, { x: 0.3, y: 0.35 }, { x: 1, y: 0.95 }],
      },
      lutName: "Teal_Orange.cube",
    },
    previewFilterCss: "contrast(135%) saturate(132%) hue-rotate(-5deg)",
    fallbackThumbnail: "https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=260&q=80",
  },
  {
    id: "arri_commercial",
    name: "ARRI Alexa",
    category: "Commercial",
    grade: {
      presetName: "ARRI Alexa",
      exposure: 0.0,
      contrast: 18,
      highlights: -12,
      shadows: 8,
      whites: -4,
      blacks: 2,
      temperature: 2,
      tint: 1,
      saturation: 12,
      vibrance: 14,
      lift: { x: 0, y: 0, luma: 0 },
      gamma: { x: 0.02, y: 0, luma: 0.02 },
      gain: { x: 0.06, y: -0.02, luma: 0.06 },
      offset: { x: 0, y: 0, luma: 0 },
      curves: {
        rgb: [{ x: 0, y: 0 }, { x: 0.2, y: 0.18 }, { x: 0.8, y: 0.84 }, { x: 1, y: 1 }],
        shadows: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        midtones: [{ x: 0, y: 0 }, { x: 0.5, y: 0.54 }, { x: 1, y: 1 }],
        highlights: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        saturation: [{ x: 0, y: 0 }, { x: 0.5, y: 0.53 }, { x: 1, y: 1 }],
        hue: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        brightness: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        r: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        g: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        b: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
      },
      lutName: "ARRI_Alexa_Clean.cube",
    },
    previewFilterCss: "contrast(118%) saturate(112%) brightness(102%)",
    fallbackThumbnail: "https://images.unsplash.com/photo-1470252649378-9c29740c9fa8?auto=format&fit=crop&w=260&q=80",
  },
  {
    id: "bleach_bypass",
    name: "Bleach Bypass",
    category: "Cinematic",
    grade: {
      presetName: "Bleach Bypass",
      exposure: -0.15,
      contrast: 52,
      highlights: 10,
      shadows: -22,
      whites: 15,
      blacks: -15,
      temperature: -6,
      tint: 2,
      saturation: -55,
      vibrance: -40,
      lift: { x: 0, y: 0, luma: -0.12 },
      gamma: { x: 0, y: 0, luma: -0.04 },
      gain: { x: 0.04, y: -0.02, luma: 0.16 },
      offset: { x: 0, y: 0, luma: 0 },
      curves: {
        rgb: [{ x: 0, y: 0 }, { x: 0.32, y: 0.18 }, { x: 0.68, y: 0.84 }, { x: 1, y: 1 }],
        shadows: [{ x: 0, y: 0 }, { x: 0.3, y: 0.18 }, { x: 1, y: 1 }],
        midtones: [{ x: 0, y: 0 }, { x: 0.5, y: 0.48 }, { x: 1, y: 1 }],
        highlights: [{ x: 0, y: 0 }, { x: 0.7, y: 0.78 }, { x: 1, y: 1 }],
        saturation: [{ x: 0, y: 0 }, { x: 0.5, y: 0.22 }, { x: 1, y: 0.5 }],
        hue: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        brightness: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        r: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        g: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        b: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
      },
      lutName: "Bleach_Bypass.cube",
    },
    previewFilterCss: "contrast(152%) saturate(50%) brightness(95%)",
    fallbackThumbnail: "https://images.unsplash.com/photo-1448375240586-882707db888b?auto=format&fit=crop&w=260&q=80",
  },
  {
    id: "kodachrome",
    name: "Kodachrome",
    category: "Vintage",
    grade: {
      presetName: "Kodachrome",
      exposure: 0.06,
      contrast: 24,
      highlights: -8,
      shadows: 14,
      whites: 6,
      blacks: -4,
      temperature: 20,
      tint: 6,
      saturation: 28,
      vibrance: 22,
      lift: { x: 0.06, y: -0.02, luma: 0.02 },
      gamma: { x: 0.06, y: -0.03, luma: 0.04 },
      gain: { x: 0.16, y: -0.05, luma: 0.12 },
      offset: { x: 0, y: 0, luma: 0 },
      curves: {
        rgb: [{ x: 0, y: 0 }, { x: 0.25, y: 0.19 }, { x: 0.75, y: 0.83 }, { x: 1, y: 1 }],
        shadows: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        midtones: [{ x: 0, y: 0 }, { x: 0.5, y: 0.55 }, { x: 1, y: 1 }],
        highlights: [{ x: 0, y: 0 }, { x: 0.75, y: 0.79 }, { x: 1, y: 1 }],
        saturation: [{ x: 0, y: 0 }, { x: 0.5, y: 0.62 }, { x: 1, y: 1 }],
        hue: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        brightness: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        r: [{ x: 0, y: 0 }, { x: 0.5, y: 0.56 }, { x: 1, y: 1 }],
        g: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        b: [{ x: 0, y: 0 }, { x: 0.25, y: 0.28 }, { x: 1, y: 0.95 }],
      },
      lutName: "Kodachrome_64.cube",
    },
    previewFilterCss: "contrast(124%) saturate(128%) sepia(22%) brightness(106%)",
    fallbackThumbnail: "https://images.unsplash.com/photo-1488161628813-04466f872be2?auto=format&fit=crop&w=260&q=80",
  },
  {
    id: "golden_hour",
    name: "Golden Hour",
    category: "Creative",
    grade: {
      presetName: "Golden Hour",
      exposure: 0.08,
      contrast: 22,
      highlights: -10,
      shadows: 18,
      whites: 8,
      blacks: 2,
      temperature: 28,
      tint: 4,
      saturation: 32,
      vibrance: 25,
      lift: { x: 0.04, y: -0.02, luma: 0.02 },
      gamma: { x: 0.08, y: -0.04, luma: 0.05 },
      gain: { x: 0.18, y: -0.06, luma: 0.14 },
      offset: { x: 0, y: 0, luma: 0 },
      curves: {
        rgb: [{ x: 0, y: 0 }, { x: 0.22, y: 0.20 }, { x: 0.78, y: 0.86 }, { x: 1, y: 1 }],
        shadows: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        midtones: [{ x: 0, y: 0 }, { x: 0.5, y: 0.60 }, { x: 1, y: 1 }],
        highlights: [{ x: 0, y: 0 }, { x: 0.8, y: 0.86 }, { x: 1, y: 1 }],
        saturation: [{ x: 0, y: 0 }, { x: 0.5, y: 0.64 }, { x: 1, y: 1 }],
        hue: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        brightness: [{ x: 0, y: 0 }, { x: 0.5, y: 0.56 }, { x: 1, y: 1 }],
        r: [{ x: 0, y: 0 }, { x: 0.5, y: 0.58 }, { x: 1, y: 1 }],
        g: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        b: [{ x: 0, y: 0 }, { x: 0.5, y: 0.44 }, { x: 1, y: 1 }],
      },
      lutName: "Golden_Hour.cube",
    },
    previewFilterCss: "contrast(122%) saturate(132%) sepia(26%) brightness(108%)",
    fallbackThumbnail: "https://images.unsplash.com/photo-1470252649378-9c29740c9fa8?auto=format&fit=crop&w=260&q=80",
  },
  {
    id: "nordic_cold",
    name: "Nordic Cold",
    category: "Cinematic",
    grade: {
      presetName: "Nordic Cold",
      exposure: -0.1,
      contrast: 26,
      highlights: -15,
      shadows: 10,
      whites: -6,
      blacks: -4,
      temperature: -24,
      tint: -4,
      saturation: -18,
      vibrance: 5,
      lift: { x: -0.08, y: 0.08, luma: -0.03 },
      gamma: { x: -0.04, y: 0.04, luma: -0.01 },
      gain: { x: -0.06, y: 0.06, luma: 0.06 },
      offset: { x: 0, y: 0, luma: 0 },
      curves: {
        rgb: [{ x: 0, y: 0 }, { x: 0.28, y: 0.24 }, { x: 0.75, y: 0.80 }, { x: 1, y: 1 }],
        shadows: [{ x: 0, y: 0 }, { x: 0.3, y: 0.26 }, { x: 1, y: 1 }],
        midtones: [{ x: 0, y: 0 }, { x: 0.5, y: 0.48 }, { x: 1, y: 1 }],
        highlights: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        saturation: [{ x: 0, y: 0 }, { x: 0.5, y: 0.42 }, { x: 1, y: 1 }],
        hue: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        brightness: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        r: [{ x: 0, y: 0 }, { x: 0.5, y: 0.44 }, { x: 1, y: 1 }],
        g: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        b: [{ x: 0, y: 0 }, { x: 0.5, y: 0.58 }, { x: 1, y: 1 }],
      },
      lutName: "Nordic_Cold.cube",
    },
    previewFilterCss: "contrast(126%) saturate(85%) hue-rotate(190deg) brightness(96%)",
    fallbackThumbnail: "https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?auto=format&fit=crop&w=260&q=80",
  },
  {
    id: "cyberpunk",
    name: "Cyberpunk",
    category: "Creative",
    grade: {
      presetName: "Cyberpunk",
      exposure: -0.12,
      contrast: 40,
      highlights: 8,
      shadows: -16,
      whites: 12,
      blacks: -10,
      temperature: -18,
      tint: 18,
      saturation: 52,
      vibrance: 38,
      lift: { x: -0.14, y: 0.12, luma: -0.08 },
      gamma: { x: 0.06, y: 0.08, luma: 0.04 },
      gain: { x: -0.08, y: 0.16, luma: 0.14 },
      offset: { x: 0, y: 0, luma: 0 },
      curves: {
        rgb: [{ x: 0, y: 0 }, { x: 0.30, y: 0.18 }, { x: 0.70, y: 0.84 }, { x: 1, y: 1 }],
        shadows: [{ x: 0, y: 0 }, { x: 0.3, y: 0.20 }, { x: 1, y: 1 }],
        midtones: [{ x: 0, y: 0 }, { x: 0.5, y: 0.54 }, { x: 1, y: 1 }],
        highlights: [{ x: 0, y: 0 }, { x: 0.75, y: 0.82 }, { x: 1, y: 1 }],
        saturation: [{ x: 0, y: 0 }, { x: 0.5, y: 0.72 }, { x: 1, y: 1 }],
        hue: [{ x: 0, y: 0 }, { x: 0.5, y: 0.62 }, { x: 1, y: 1 }],
        brightness: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        r: [{ x: 0, y: 0 }, { x: 0.5, y: 0.58 }, { x: 1, y: 1 }],
        g: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        b: [{ x: 0, y: 0 }, { x: 0.5, y: 0.62 }, { x: 1, y: 1 }],
      },
      lutName: "Cyberpunk_Neon.cube",
    },
    previewFilterCss: "contrast(140%) saturate(152%) hue-rotate(295deg) brightness(98%)",
    fallbackThumbnail: "https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=260&q=80",
  },
  {
    id: "technicolor",
    name: "Technicolor",
    category: "Vintage",
    grade: {
      presetName: "Technicolor",
      exposure: 0.0,
      contrast: 32,
      highlights: 5,
      shadows: -8,
      whites: 8,
      blacks: -5,
      temperature: -2,
      tint: 6,
      saturation: 45,
      vibrance: 30,
      lift: { x: -0.06, y: 0.04, luma: -0.04 },
      gamma: { x: 0.04, y: -0.02, luma: 0.03 },
      gain: { x: 0.14, y: -0.06, luma: 0.16 },
      offset: { x: 0, y: 0, luma: 0 },
      curves: {
        rgb: [{ x: 0, y: 0 }, { x: 0.24, y: 0.18 }, { x: 0.76, y: 0.84 }, { x: 1, y: 1 }],
        shadows: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        midtones: [{ x: 0, y: 0 }, { x: 0.5, y: 0.54 }, { x: 1, y: 1 }],
        highlights: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        saturation: [{ x: 0, y: 0 }, { x: 0.5, y: 0.68 }, { x: 1, y: 1 }],
        hue: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        brightness: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        r: [{ x: 0, y: 0 }, { x: 0.5, y: 0.56 }, { x: 1, y: 1 }],
        g: [{ x: 0, y: 0 }, { x: 0.5, y: 0.54 }, { x: 1, y: 1 }],
        b: [{ x: 0, y: 0 }, { x: 0.5, y: 0.46 }, { x: 1, y: 1 }],
      },
      lutName: "Technicolor_3Strip.cube",
    },
    previewFilterCss: "contrast(132%) saturate(145%) brightness(102%)",
    fallbackThumbnail: "https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=260&q=80",
  },
  {
    id: "faded_film",
    name: "Faded Film",
    category: "Film",
    grade: {
      presetName: "Faded Film",
      exposure: 0.05,
      contrast: -8,
      highlights: -20,
      shadows: 25,
      whites: -15,
      blacks: 18,
      temperature: 8,
      tint: 4,
      saturation: -12,
      vibrance: 5,
      lift: { x: 0.04, y: 0.02, luma: 0.06 },
      gamma: { x: 0.02, y: 0.02, luma: 0.02 },
      gain: { x: 0.06, y: -0.02, luma: 0.04 },
      offset: { x: 0, y: 0, luma: 0 },
      curves: {
        rgb: [{ x: 0, y: 0.08 }, { x: 0.3, y: 0.30 }, { x: 0.8, y: 0.82 }, { x: 1, y: 0.94 }],
        shadows: [{ x: 0, y: 0.1 }, { x: 0.4, y: 0.45 }, { x: 1, y: 1 }],
        midtones: [{ x: 0, y: 0 }, { x: 0.5, y: 0.52 }, { x: 1, y: 1 }],
        highlights: [{ x: 0, y: 0 }, { x: 0.75, y: 0.74 }, { x: 1, y: 1 }],
        saturation: [{ x: 0, y: 0 }, { x: 0.5, y: 0.45 }, { x: 1, y: 1 }],
        hue: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        brightness: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        r: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        g: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        b: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
      },
      lutName: "Faded_Film.cube",
    },
    previewFilterCss: "contrast(90%) brightness(105%) saturate(88%) sepia(18%)",
    fallbackThumbnail: "https://images.unsplash.com/photo-1518495973542-4542c06a5843?auto=format&fit=crop&w=260&q=80",
  },
  {
    id: "newsreel",
    name: "Newsreel B&W",
    category: "Film",
    grade: {
      presetName: "Newsreel B&W",
      exposure: 0.1,
      contrast: 42,
      highlights: 12,
      shadows: -14,
      whites: 15,
      blacks: -12,
      temperature: 0,
      tint: 0,
      saturation: -100,
      vibrance: -100,
      lift: { x: 0, y: 0, luma: -0.06 },
      gamma: { x: 0, y: 0, luma: 0 },
      gain: { x: 0, y: 0, luma: 0.12 },
      offset: { x: 0, y: 0, luma: 0 },
      curves: {
        rgb: [{ x: 0, y: 0 }, { x: 0.32, y: 0.18 }, { x: 0.68, y: 0.86 }, { x: 1, y: 1 }],
        shadows: [{ x: 0, y: 0 }, { x: 0.3, y: 0.2 }, { x: 1, y: 1 }],
        midtones: [{ x: 0, y: 0 }, { x: 0.5, y: 0.5 }, { x: 1, y: 1 }],
        highlights: [{ x: 0, y: 0 }, { x: 0.7, y: 0.78 }, { x: 1, y: 1 }],
        saturation: [{ x: 0, y: 0 }, { x: 1, y: 0 }],
        hue: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        brightness: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        r: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        g: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        b: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
      },
      lutName: "Newsreel_BW.cube",
    },
    previewFilterCss: "grayscale(100%) contrast(142%) brightness(106%)",
    fallbackThumbnail: "https://images.unsplash.com/photo-1488161628813-04466f872be2?auto=format&fit=crop&w=260&q=80",
  },
];

export function GradePanel({
  grade,
  onChangeGrade,
  onCommit,
  onReset,
  onRemoveGrade,
  onSaveLook,
  isBypassed = false,
  onToggleBypass,
  selectedClip,
}: GradePanelProps) {
  // 3-way Submode Switcher: Adjust / Wheels / Curves
  const [submode, setSubmode] = useState<"adjust" | "wheels" | "curves">("adjust");
  const [isSplitCompare, setIsSplitCompare] = useState<boolean>(false);
  const [copiedGrade, setCopiedGrade] = useState<ClipColorGrade | null>(null);
  const [customLooks, setCustomLooks] = useState<LookPreset[]>([]);

  const carouselRef = useRef<HTMLDivElement | null>(null);
  const importFileRef = useRef<HTMLInputElement | null>(null);

  // Load custom project LUTs from storage on mount
  useEffect(() => {
    const stored = getStoredProjectLuts();
    if (stored && stored.length > 0) {
      setCustomLooks(
        stored.map((lut) => ({
          id: lut.id,
          name: lut.name,
          category: "Film",
          grade: {
            presetName: lut.name,
            lutName: lut.name,
            lutCategory: "custom",
            lutCubeData: lut.cubeData,
            lutIntensity: 100,
            lutGrade: lut.grade as any,
          },
          previewFilterCss: lut.previewFilterCss || "contrast(115%) saturate(110%)",
          fallbackThumbnail:
            lut.fallbackThumbnail ||
            "https://images.unsplash.com/photo-1518495973542-4542c06a5843?auto=format&fit=crop&w=260&q=80",
        }))
      );
    }
  }, []);

  const handleImportLutFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const text = event.target?.result as string;
      if (text) {
        const name = file.name.replace(/\.cube$/i, "");
        const newLutItem: LutItem = {
          id: `lut_imported_${Date.now()}`,
          name,
          category: "custom",
          description: "Imported 3D Cube LUT",
          cubeData: text,
          isCustom: true,
          previewFilterCss: "contrast(120%) saturate(110%)",
        };

        saveProjectLut(newLutItem);

        const newLook: LookPreset = {
          id: newLutItem.id,
          name: newLutItem.name,
          category: "Film",
          grade: {
            presetName: newLutItem.name,
            lutName: newLutItem.name,
            lutCategory: "custom",
            lutCubeData: text,
            lutIntensity: 100,
          },
          previewFilterCss: "contrast(120%) saturate(110%)",
          fallbackThumbnail:
            "https://images.unsplash.com/photo-1518495973542-4542c06a5843?auto=format&fit=crop&w=260&q=80",
        };

        setCustomLooks((prev) => [newLook, ...prev]);
        handleApplyLook(newLook);
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  // Convert built-in LUT library items into LookPreset format so all LUTs are directly available in the carousel
  const builtinLutLooks = useMemo<LookPreset[]>(() => {
    return BUILTIN_LUTS.map((l) => ({
      id: l.id,
      name: l.name,
      category: (l.category === "film" ? "Film" : l.category === "creative" ? "Cinematic" : "Commercial") as any,
      grade: {
        presetName: l.name,
        lutName: l.grade?.lutName || l.name,
        lutCategory: l.category,
        lutCubeData: l.cubeData,
        lutIntensity: l.grade?.lutIntensity ?? 100,
        lutGrade: l.grade as any,
        ...l.grade,
      },
      previewFilterCss: l.previewFilterCss || "contrast(118%) saturate(112%)",
      fallbackThumbnail: l.fallbackThumbnail || "https://images.unsplash.com/photo-1518495973542-4542c06a5843?auto=format&fit=crop&w=260&q=80",
    }));
  }, []);

  // All looks & LUTs: custom imported LUTs first, followed by Hollywood looks, then built-in LUTs
  const allLooks = useMemo(() => {
    const seen = new Set<string>();
    const combined: LookPreset[] = [];
    for (const item of [...customLooks, ...LOOK_PRESETS, ...builtinLutLooks]) {
      const key = item.name.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        combined.push(item);
      }
    }
    return combined;
  }, [customLooks, builtinLutLooks]);

  // Safe wheel defaults
  const lift: ColorWheelValue = (typeof grade.lift === "object" && grade.lift !== null)
    ? grade.lift
    : { x: 0, y: 0, luma: grade.liftLuma || 0 };
  const gamma: ColorWheelValue = (typeof (grade as any).gammaWheel === "object" && (grade as any).gammaWheel !== null)
    ? (grade as any).gammaWheel
    : (typeof grade.gamma === "object" && grade.gamma !== null ? grade.gamma : { x: 0, y: 0, luma: grade.gammaLuma || 0 });
  const gain: ColorWheelValue = (typeof grade.gain === "object" && grade.gain !== null)
    ? grade.gain
    : { x: 0, y: 0, luma: grade.gainLuma || 0 };
  const offset: ColorWheelValue = (typeof grade.offset === "object" && grade.offset !== null)
    ? grade.offset
    : { x: 0, y: 0, luma: (grade as any).offsetLuma || 0 };

  // Centralized Non-Destructive Undo/Redo History for Color Grading
  const [history, setHistory] = useState<ClipColorGrade[]>([JSON.parse(JSON.stringify(grade))]);
  const [historyIndex, setHistoryIndex] = useState<number>(0);
  const isNavigatingHistoryRef = useRef(false);

  const handleCommitWithHistory = useCallback(() => {
    if (isNavigatingHistoryRef.current) {
      isNavigatingHistoryRef.current = false;
      return;
    }
    const snap = JSON.parse(JSON.stringify(grade));
    setHistory((prev) => {
      const trimmed = prev.slice(0, historyIndex + 1);
      const last = trimmed[trimmed.length - 1];
      if (last && JSON.stringify(last) === JSON.stringify(snap)) {
        return trimmed;
      }
      return [...trimmed, snap];
    });
    setHistoryIndex((prev) => prev + 1);
    onCommit();
  }, [grade, historyIndex, onCommit]);

  const handleUndo = useCallback(() => {
    if (historyIndex > 0) {
      const prevIdx = historyIndex - 1;
      const target = history[prevIdx];
      if (target) {
        isNavigatingHistoryRef.current = true;
        setHistoryIndex(prevIdx);
        onChangeGrade({ ...target });
        onCommit();
      }
    }
  }, [historyIndex, history, onChangeGrade, onCommit]);

  const handleRedo = useCallback(() => {
    if (historyIndex < history.length - 1) {
      const nextIdx = historyIndex + 1;
      const target = history[nextIdx];
      if (target) {
        isNavigatingHistoryRef.current = true;
        setHistoryIndex(nextIdx);
        onChangeGrade({ ...target });
        onCommit();
      }
    }
  }, [historyIndex, history, onChangeGrade, onCommit]);

  // Global keyboard shortcuts: Cmd+Z (Undo) and Cmd+Shift+Z (Redo)
  useEffect(() => {
    const handleGlobalKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        if (e.shiftKey) {
          e.preventDefault();
          handleRedo();
        } else {
          e.preventDefault();
          handleUndo();
        }
      }
    };
    window.addEventListener("keydown", handleGlobalKey);
    return () => window.removeEventListener("keydown", handleGlobalKey);
  }, [handleUndo, handleRedo]);

  const handleApplyLook = (preset: LookPreset) => {
    const pGrade = (preset.grade || {}) as any;

    const hasExplicitGrading = Boolean(
      pGrade.exposure !== undefined ||
      pGrade.contrast !== undefined ||
      pGrade.brightness !== undefined ||
      pGrade.highlights !== undefined ||
      pGrade.shadows !== undefined ||
      pGrade.whites !== undefined ||
      pGrade.blacks !== undefined ||
      pGrade.temperature !== undefined ||
      pGrade.tint !== undefined ||
      pGrade.saturation !== undefined ||
      pGrade.lift !== undefined ||
      pGrade.gamma !== undefined ||
      pGrade.gammaWheel !== undefined ||
      pGrade.gain !== undefined ||
      pGrade.offset !== undefined ||
      pGrade.curves !== undefined
    );

    const baseLookSnapshot = JSON.parse(JSON.stringify(pGrade));

    const updated: Partial<ClipColorGrade> = {
      presetName: preset.name,
      lutName: pGrade.lutName || preset.name,
      lutCategory: pGrade.lutCategory || preset.category,
      lutCubeData: pGrade.lutCubeData,
      lutGrade: baseLookSnapshot,
      filterCss: preset.previewFilterCss,
      lutIntensity: 100,
      enabled: true,
    };

    if (hasExplicitGrading) {
      // 1. Adjust (Light & Color)
      if (pGrade.exposure !== undefined) updated.exposure = pGrade.exposure;
      if (pGrade.contrast !== undefined) updated.contrast = pGrade.contrast;
      if (pGrade.brightness !== undefined) updated.brightness = pGrade.brightness;
      if (pGrade.highlights !== undefined) updated.highlights = pGrade.highlights;
      if (pGrade.shadows !== undefined) updated.shadows = pGrade.shadows;
      if (pGrade.whites !== undefined) updated.whites = pGrade.whites;
      if (pGrade.blacks !== undefined) updated.blacks = pGrade.blacks;
      if (pGrade.temperature !== undefined) updated.temperature = pGrade.temperature;
      if (pGrade.tint !== undefined) updated.tint = pGrade.tint;
      if (pGrade.saturation !== undefined) {
        updated.saturation = pGrade.saturation > 100 ? pGrade.saturation - 100 : pGrade.saturation;
      }
      if (pGrade.vibrance !== undefined) updated.vibrance = pGrade.vibrance;

      // 2. Wheels (Lift, Gamma, Gain, Offset)
      const liftVal = typeof pGrade.lift === "object" && pGrade.lift !== null
        ? pGrade.lift
        : { x: 0, y: 0, luma: pGrade.liftLuma ? pGrade.liftLuma / 100 : 0 };
      const gammaVal = typeof pGrade.gammaWheel === "object" && pGrade.gammaWheel !== null
        ? pGrade.gammaWheel
        : typeof pGrade.gamma === "object" && pGrade.gamma !== null
        ? pGrade.gamma
        : { x: 0, y: 0, luma: pGrade.gammaLuma ? pGrade.gammaLuma / 100 : 0 };
      const gainVal = typeof pGrade.gain === "object" && pGrade.gain !== null
        ? pGrade.gain
        : { x: 0, y: 0, luma: pGrade.gainLuma ? pGrade.gainLuma / 100 : 0 };
      const offsetVal = typeof pGrade.offset === "object" && pGrade.offset !== null
        ? pGrade.offset
        : { x: 0, y: 0, luma: pGrade.offsetLuma ? pGrade.offsetLuma / 100 : 0 };

      updated.lift = { ...liftVal };
      updated.gammaWheel = { ...gammaVal };
      updated.gain = { ...gainVal };
      updated.offset = { ...offsetVal };
      updated.liftLuma = liftVal.luma;
      updated.gammaLuma = gammaVal.luma;
      updated.gainLuma = gainVal.luma;
      updated.offsetLuma = offsetVal.luma;
      updated.liftColor = undefined;
      updated.gammaColor = undefined;
      updated.gainColor = undefined;

      // 3. Curves (Tone & Color)
      if (pGrade.curves) {
        updated.curves = JSON.parse(JSON.stringify(pGrade.curves));
      } else {
        updated.curves = JSON.parse(JSON.stringify(DEFAULT_CLEAN_GRADE.curves));
      }
    }

    onChangeGrade(updated);

    // Save snapshot directly into history stack
    const nextSnapshot = { ...grade, ...updated };
    setHistory((prev) => {
      const trimmed = prev.slice(0, historyIndex + 1);
      return [...trimmed, JSON.parse(JSON.stringify(nextSnapshot))];
    });
    setHistoryIndex((prev) => prev + 1);
  };

  const handleCopyGrade = () => {
    setCopiedGrade(grade);
  };

  const handlePasteGrade = () => {
    if (!copiedGrade) return;
    onChangeGrade({ ...copiedGrade });
    handleCommitWithHistory();
  };

  const handleResetAll = () => {
    if (onReset) {
      onReset();
    } else {
      const clean: ClipColorGrade = {
        ...DEFAULT_CLEAN_GRADE,
        lutGrade: undefined,
        lutCubeData: undefined,
        lutName: "None",
        lutCategory: undefined,
        presetName: "Natural Rec.709",
        filterCss: undefined,
        liftColor: undefined,
        gammaColor: undefined,
        gainColor: undefined,
        liftLuma: 0,
        gammaLuma: 0,
        gainLuma: 0,
        offsetLuma: 0,
        lift: { x: 0, y: 0, luma: 0 },
        gammaWheel: { x: 0, y: 0, luma: 0 },
        gain: { x: 0, y: 0, luma: 0 },
        offset: { x: 0, y: 0, luma: 0 },
        curves: {
          rgb: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
          shadows: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
          midtones: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
          highlights: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
          saturation: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
          hue: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
          brightness: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
          r: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
          g: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
          b: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        },
        lutIntensity: 100,
        enabled: true,
      };
      onChangeGrade(clean);
    }
    const cleanSnapshot: ClipColorGrade = {
      ...DEFAULT_CLEAN_GRADE,
      lutGrade: undefined,
      lutCubeData: undefined,
      lutName: "None",
      lutCategory: undefined,
      presetName: "Natural Rec.709",
      filterCss: undefined,
      enabled: true,
    };
    setHistory((prev) => [...prev.slice(0, historyIndex + 1), cleanSnapshot]);
    setHistoryIndex((prev) => prev + 1);
  };

  const handleRemoveGrade = () => {
    if (onRemoveGrade) {
      onRemoveGrade();
    } else {
      onChangeGrade({
        ...DEFAULT_CLEAN_GRADE,
        lutGrade: undefined,
        lutCubeData: undefined,
        lutName: "None",
        lutCategory: undefined,
        presetName: "Natural Rec.709",
        filterCss: undefined,
        enabled: false,
      });
    }
  };

  const handleImportCube = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const text = event.target?.result as string;
      if (text) {
        const name = file.name.replace(/\.(cube|3dl)$/i, "");
        const newLook: LookPreset = {
          id: `custom_look_${Date.now()}`,
          name,
          category: "Creative",
          grade: {
            presetName: name,
            lutName: name,
            lutCategory: "custom",
            lutCubeData: text,
            lutIntensity: 100,
            enabled: true,
          },
          previewFilterCss: "contrast(115%) saturate(110%) brightness(102%)",
          fallbackThumbnail: previewMediaUrl || "https://images.unsplash.com/photo-1518495973542-4542c06a5843?auto=format&fit=crop&w=260&q=80",
        };
        setCustomLooks((prev) => [newLook, ...prev]);
        handleApplyLook(newLook);
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  // Determine media preview URL: use clip thumbnail or actual clip URL
  const previewMediaUrl = selectedClip?.thumbnail || selectedClip?.url;

  const toggleSplitCompare = () => {
    setIsSplitCompare((prev) => {
      const next = !prev;
      if (typeof window !== "undefined") {
        (window as any).__COLOR_SPLIT_COMPARE__ = next;
        window.dispatchEvent(new CustomEvent("color-split-compare-change", { detail: next }));
      }
      return next;
    });
  };

  return (
    <ScrollArea className="flex-1 h-full w-full select-none bg-[#101116] text-zinc-200">
      <div className="flex flex-col gap-3 p-3">
        {/* Hidden file picker for .cube / .3dl LUT import */}
        <input
          ref={importFileRef}
          type="file"
          accept=".cube,.3dl"
          onChange={handleImportCube}
          className="hidden"
        />

        {/* 1. CONSOLIDATED COLOR GRADING TOOLBAR */}
        <div className="flex items-center justify-between bg-[#16171d] p-1 rounded-xl border border-[#24252d]">
          {/* Left: View & History actions */}
          <div className="flex items-center gap-0.5 sm:gap-1">
            {/* Split Screen Comparison */}
            <Tooltip>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    onClick={toggleSplitCompare}
                    className={`p-1.5 sm:p-2 rounded-lg transition cursor-pointer ${
                      isSplitCompare
                        ? "bg-[#24252c] text-white shadow-xs border border-zinc-600/50"
                        : "text-zinc-400 hover:text-white hover:bg-white/[0.04]"
                    }`}
                  >
                    <Columns className="w-4 h-4" />
                  </button>
                }
              />
              <TooltipContent side="top">Split Comparison [|]</TooltipContent>
            </Tooltip>

            {/* Bypass Color Grading */}
            <Tooltip>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    onClick={onToggleBypass || (() => onChangeGrade({ enabled: isBypassed ? true : false }))}
                    className={`p-1.5 sm:p-2 rounded-lg border transition cursor-pointer ${
                      isBypassed
                        ? "bg-amber-950/40 text-amber-400 border-amber-500/40 hover:bg-amber-950/60"
                        : "border-transparent text-zinc-400 hover:text-white hover:bg-white/[0.04]"
                    }`}
                  >
                    {isBypassed ? <EyeOff className="w-4 h-4 text-amber-400" /> : <Eye className="w-4 h-4" />}
                  </button>
                }
              />
              <TooltipContent side="top">
                {isBypassed ? "Enable Color Grade" : "Bypass Color Grading"}
              </TooltipContent>
            </Tooltip>

            {/* Undo */}
            <Tooltip>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    onClick={handleUndo}
                    disabled={historyIndex <= 0}
                    className="p-1.5 sm:p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.04] disabled:opacity-25 disabled:pointer-events-none transition cursor-pointer"
                  >
                    <Undo2 className="w-4 h-4" />
                  </button>
                }
              />
              <TooltipContent side="top">Undo (⌘Z)</TooltipContent>
            </Tooltip>

            {/* Redo */}
            <Tooltip>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    onClick={handleRedo}
                    disabled={historyIndex >= history.length - 1}
                    className="p-1.5 sm:p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.04] disabled:opacity-25 disabled:pointer-events-none transition cursor-pointer"
                  >
                    <Redo2 className="w-4 h-4" />
                  </button>
                }
              />
              <TooltipContent side="top">Redo (⌘⇧Z)</TooltipContent>
            </Tooltip>
          </div>

          {/* Right: Grade Management actions: Copy, Paste, Save, Restore, Remove */}
          <div className="flex items-center gap-0.5 sm:gap-1">
            {/* Copy Grade */}
            <Tooltip>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    onClick={handleCopyGrade}
                    className="p-1.5 sm:p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.04] transition cursor-pointer"
                  >
                    <ClipboardCopy className="w-4 h-4" />
                  </button>
                }
              />
              <TooltipContent side="top">Copy Grade</TooltipContent>
            </Tooltip>

            {/* Paste Grade */}
            <Tooltip>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    onClick={handlePasteGrade}
                    disabled={!copiedGrade}
                    className="p-1.5 sm:p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.04] disabled:opacity-25 disabled:pointer-events-none transition cursor-pointer"
                  >
                    <ClipboardPaste className="w-4 h-4" />
                  </button>
                }
              />
              <TooltipContent side="top">Paste Grade</TooltipContent>
            </Tooltip>

            {/* Save Grade as Look / LUT */}
            {onSaveLook && (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <button
                      type="button"
                      onClick={onSaveLook}
                      className="p-1.5 sm:p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.04] transition cursor-pointer"
                    >
                      <FolderDown className="w-4 h-4" />
                    </button>
                  }
                />
                <TooltipContent side="top">Save Grade as Look / LUT</TooltipContent>
              </Tooltip>
            )}

            {/* Restore / Reset Grade */}
            <Tooltip>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    onClick={handleResetAll}
                    className="p-1.5 sm:p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.04] transition cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </button>
                }
              />
              <TooltipContent side="top">Restore / Reset Grade</TooltipContent>
            </Tooltip>

            {/* Remove Color Grade */}
            <Tooltip>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    onClick={handleRemoveGrade}
                    className="p-1.5 sm:p-2 rounded-lg text-zinc-400 hover:text-rose-400 hover:bg-white/[0.04] transition cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                }
              />
              <TooltipContent side="top">Remove Color Grade</TooltipContent>
            </Tooltip>
          </div>
        </div>

        {/* Hidden File Input for Custom .cube LUT Imports */}
        <input
          ref={importFileRef}
          type="file"
          accept=".cube"
          onChange={handleImportLutFile}
          className="hidden"
        />

        {/* 2. LOOKS & LUTS FILMSTRIP CAROUSEL */}
        <div className="flex flex-col gap-2 shrink-0">
          <div className="flex items-center justify-between px-0.5">
            <span className="text-xs font-semibold text-zinc-300 tracking-tight">Looks & LUTs</span>
          </div>

          <div
            ref={carouselRef}
            className="flex items-center gap-2.5 overflow-x-auto scrollbar-none py-1 scroll-smooth"
          >
            {/* All Looks & Builtin LUTs directly clickable */}
            {allLooks.map((look) => {
              const isSelected =
                grade.presetName === look.name ||
                grade.lutName === look.name ||
                (look.grade?.lutName && grade.lutName === look.grade.lutName);
              return (
                <button
                  key={look.id}
                  type="button"
                  onClick={() => handleApplyLook(look)}
                  className={`flex flex-col items-center shrink-0 cursor-pointer group transition ${
                    isSelected ? "scale-102" : "opacity-80 hover:opacity-100"
                  }`}
                >
                  {/* 16:9 Thumbnail showing user clip with look applied */}
                  <div
                    className={`w-22 h-13 rounded-lg overflow-hidden border relative bg-[#090a0f] transition ${
                      isSelected
                        ? "border-zinc-300 ring-2 ring-zinc-500/50 shadow-md"
                        : "border-[#24252d] group-hover:border-zinc-500"
                    }`}
                  >
                    <img
                      src={previewMediaUrl || look.fallbackThumbnail}
                      alt={look.name}
                      style={{ filter: look.previewFilterCss }}
                      className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-105"
                    />
                    {isSelected && (
                      <div className="absolute top-1 right-1 w-3.5 h-3.5 rounded-full bg-white text-zinc-900 flex items-center justify-center shadow-xs">
                        <Check className="w-2.5 h-2.5 stroke-[3]" />
                      </div>
                    )}
                  </div>

                  <span
                    className={`text-[10px] mt-1.5 truncate max-w-[88px] text-center transition ${
                      isSelected ? "text-white font-semibold" : "text-zinc-400 group-hover:text-zinc-200"
                    }`}
                  >
                    {look.name}
                  </span>
                </button>
              );
            })}

            {/* Import LUTs button at the very end of Looks & LUTs */}
            <button
              type="button"
              onClick={() => importFileRef.current?.click()}
              className="flex flex-col items-center shrink-0 cursor-pointer group transition opacity-80 hover:opacity-100"
              title="Import .cube 3D LUT"
            >
              <div className="w-22 h-13 rounded-lg border border-dashed border-[#292a34] hover:border-zinc-400 bg-[#14151a] hover:bg-[#1a1b22] flex flex-col items-center justify-center gap-1 transition">
                <Plus className="w-4 h-4 text-zinc-400 group-hover:text-white transition" />
                <span className="text-[9px] font-semibold text-zinc-400 group-hover:text-zinc-200">Import</span>
              </div>
              <span className="text-[10px] mt-1.5 truncate max-w-[88px] text-center text-zinc-500 group-hover:text-zinc-300">
                Import LUT
              </span>
            </button>
          </div>
        </div>

        {/* 3. Active Look / LUT Blend Intensity Scrubber directly under carousel */}
        {((grade.lutName && grade.lutName !== "None") || (grade.presetName && grade.presetName !== "Natural Rec.709")) && (
          <div className="p-2.5 rounded-xl bg-[#16171d] border border-[#24252d] flex flex-col gap-1.5 shrink-0">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-zinc-400 font-medium">
                Active: <span className="text-white font-semibold">{grade.presetName || grade.lutName}</span>
              </span>
              <button
                type="button"
                onClick={() => {
                  const pGrade = (grade.lutGrade || {}) as any;
                  const updated: Partial<ClipColorGrade> = {
                    lutName: "None",
                    presetName: "Natural Rec.709",
                    lutCubeData: undefined,
                    lutGrade: undefined,
                    filterCss: undefined,
                    exposure: Number(((grade.exposure ?? 0) - (pGrade.exposure ?? 0)).toFixed(2)),
                    contrast: (grade.contrast ?? 0) - (pGrade.contrast ?? 0),
                    brightness: (grade.brightness ?? 0) - (pGrade.brightness ?? 0),
                    highlights: (grade.highlights ?? 0) - (pGrade.highlights ?? 0),
                    shadows: (grade.shadows ?? 0) - (pGrade.shadows ?? 0),
                    whites: (grade.whites ?? 0) - (pGrade.whites ?? 0),
                    blacks: (grade.blacks ?? 0) - (pGrade.blacks ?? 0),
                    temperature: (grade.temperature ?? 0) - (pGrade.temperature ?? 0),
                    tint: (grade.tint ?? 0) - (pGrade.tint ?? 0),
                    saturation: (grade.saturation ?? 0) - (pGrade.saturation !== undefined ? (pGrade.saturation > 100 ? pGrade.saturation - 100 : pGrade.saturation) : 0),
                    vibrance: (grade.vibrance ?? 0) - (pGrade.vibrance ?? 0),
                  };

                  if (pGrade.curves) {
                    updated.curves = JSON.parse(JSON.stringify(DEFAULT_CLEAN_GRADE.curves));
                  }
                  if (pGrade.lift) {
                    const curLift = typeof grade.lift === "object" && grade.lift !== null ? grade.lift : { x: 0, y: 0, luma: 0 };
                    const pLift = typeof pGrade.lift === "object" && pGrade.lift !== null ? pGrade.lift : { x: 0, y: 0, luma: pGrade.liftLuma ? pGrade.liftLuma / 100 : 0 };
                    updated.lift = {
                      x: Number((curLift.x - pLift.x).toFixed(2)),
                      y: Number((curLift.y - pLift.y).toFixed(2)),
                      luma: Number((curLift.luma - pLift.luma).toFixed(2)),
                    };
                    updated.liftLuma = updated.lift.luma;
                  }
                  if (pGrade.gamma || pGrade.gammaWheel) {
                    const g = pGrade.gammaWheel || pGrade.gamma;
                    const curGamma = typeof grade.gammaWheel === "object" && grade.gammaWheel !== null ? grade.gammaWheel : { x: 0, y: 0, luma: 0 };
                    const pGamma = typeof g === "object" && g !== null ? g : { x: 0, y: 0, luma: pGrade.gammaLuma ? pGrade.gammaLuma / 100 : 0 };
                    updated.gammaWheel = {
                      x: Number((curGamma.x - pGamma.x).toFixed(2)),
                      y: Number((curGamma.y - pGamma.y).toFixed(2)),
                      luma: Number((curGamma.luma - pGamma.luma).toFixed(2)),
                    };
                    updated.gammaLuma = updated.gammaWheel.luma;
                    updated.gamma = updated.gammaWheel;
                  }
                  if (pGrade.gain) {
                    const curGain = typeof grade.gain === "object" && grade.gain !== null ? grade.gain : { x: 0, y: 0, luma: 0 };
                    const pGain = typeof pGrade.gain === "object" && pGrade.gain !== null ? pGrade.gain : { x: 0, y: 0, luma: pGrade.gainLuma ? pGrade.gainLuma / 100 : 0 };
                    updated.gain = {
                      x: Number((curGain.x - pGain.x).toFixed(2)),
                      y: Number((curGain.y - pGain.y).toFixed(2)),
                      luma: Number((curGain.luma - pGain.luma).toFixed(2)),
                    };
                    updated.gainLuma = updated.gain.luma;
                  }

                  onChangeGrade(updated);
                  const nextSnapshot = { ...grade, ...updated };
                  setHistory((prev) => {
                    const trimmed = prev.slice(0, historyIndex + 1);
                    return [...trimmed, JSON.parse(JSON.stringify(nextSnapshot))];
                  });
                  setHistoryIndex((prev) => prev + 1);
                }}
                className="text-[10px] text-zinc-500 hover:text-rose-400 transition cursor-pointer"
              >
                Clear Look
              </button>
            </div>
            <Scrubber
              label="Blend Intensity"
              value={grade.lutIntensity ?? 100}
              defaultValue={100}
              min={0}
              max={100}
              step={1}
              unit="%"
              onChange={(val) => {
                onChangeGrade({ lutIntensity: val });
              }}
              onCommit={handleCommitWithHistory}
            />
          </div>
        )}

        {/* 4. 3-WAY SUBMODE SWITCHER — pill segment control matching General section */}
        <div className="flex w-full p-1 bg-[#16171d] rounded-xl border border-[#24252d] gap-1 shrink-0">
          {(["adjust", "wheels", "curves"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setSubmode(mode)}
              className={[
                "flex-1 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer text-center capitalize",
                submode === mode
                  ? "bg-[#24252c] text-white shadow-xs border border-zinc-600/50"
                  : "text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.04]",
              ].join(" ")}
            >
              {mode.charAt(0).toUpperCase() + mode.slice(1)}
            </button>
          ))}
        </div>

        {/* 5. SUBMODE 1: ADJUST (Tactile Split-Capsule Controls) matching Screenshot 1 */}
        {submode === "adjust" && (
          <div className="flex flex-col gap-4">
            {/* Section: Light */}
            <div className="flex flex-col gap-2">
              <span className="text-xs font-semibold text-zinc-300">Light</span>
              <div className="flex flex-col gap-1.5">
                <Scrubber
                  label="Exposure"
                  value={grade.exposure ?? 0}
                  defaultValue={0}
                  min={-5}
                  max={5}
                  step={0.05}
                  decimals={2}
                  onChange={(val) => onChangeGrade({ exposure: val })}
                  onCommit={handleCommitWithHistory}
                />
                <Scrubber
                  label="Brightness"
                  value={grade.brightness ?? 0}
                  defaultValue={0}
                  min={-100}
                  max={100}
                  step={1}
                  onChange={(val) => onChangeGrade({ brightness: val })}
                  onCommit={handleCommitWithHistory}
                />
                <Scrubber
                  label="Contrast"
                  value={grade.contrast ?? 0}
                  defaultValue={0}
                  min={-100}
                  max={100}
                  step={1}
                  onChange={(val) => onChangeGrade({ contrast: val })}
                  onCommit={handleCommitWithHistory}
                />
                <Scrubber
                  label="Highlights"
                  value={grade.highlights ?? 0}
                  defaultValue={0}
                  min={-100}
                  max={100}
                  step={1}
                  onChange={(val) => onChangeGrade({ highlights: val })}
                  onCommit={handleCommitWithHistory}
                />
                <Scrubber
                  label="Shadows"
                  value={grade.shadows ?? 0}
                  defaultValue={0}
                  min={-100}
                  max={100}
                  step={1}
                  onChange={(val) => onChangeGrade({ shadows: val })}
                  onCommit={handleCommitWithHistory}
                />
                <Scrubber
                  label="Whites"
                  value={grade.whites ?? 0}
                  defaultValue={0}
                  min={-100}
                  max={100}
                  step={1}
                  onChange={(val) => onChangeGrade({ whites: val })}
                  onCommit={handleCommitWithHistory}
                />
                <Scrubber
                  label="Blacks"
                  value={grade.blacks ?? 0}
                  defaultValue={0}
                  min={-100}
                  max={100}
                  step={1}
                  onChange={(val) => onChangeGrade({ blacks: val })}
                  onCommit={handleCommitWithHistory}
                />
                <Scrubber
                  label="Gamma"
                  value={typeof grade.gamma === "number" ? grade.gamma : 1.0}
                  defaultValue={1.0}
                  min={0.2}
                  max={3.0}
                  step={0.05}
                  decimals={2}
                  onChange={(val) => onChangeGrade({ gamma: val })}
                  onCommit={handleCommitWithHistory}
                />
              </div>
            </div>

            {/* Section: Color */}
            <div className="flex flex-col gap-2">
              <span className="text-xs font-semibold text-zinc-300">Color</span>
              <div className="flex flex-col gap-1.5">
                <Scrubber
                  label="Temperature"
                  value={grade.temperature ?? 0}
                  defaultValue={0}
                  min={-100}
                  max={100}
                  step={1}
                  onChange={(val) => onChangeGrade({ temperature: val })}
                  onCommit={handleCommitWithHistory}
                />
                <Scrubber
                  label="Tint"
                  value={grade.tint ?? 0}
                  defaultValue={0}
                  min={-100}
                  max={100}
                  step={1}
                  onChange={(val) => onChangeGrade({ tint: val })}
                  onCommit={handleCommitWithHistory}
                />
                <Scrubber
                  label="Saturation"
                  value={grade.saturation ?? 0}
                  defaultValue={0}
                  min={-100}
                  max={100}
                  step={1}
                  onChange={(val) => onChangeGrade({ saturation: val })}
                  onCommit={handleCommitWithHistory}
                />
                <Scrubber
                  label="Vibrance"
                  value={grade.vibrance ?? 0}
                  defaultValue={0}
                  min={-100}
                  max={100}
                  step={1}
                  onChange={(val) => onChangeGrade({ vibrance: val })}
                  onCommit={handleCommitWithHistory}
                />
              </div>
            </div>
          </div>
        )}

        {/* 6. SUBMODE 2: WHEELS */}
        {submode === "wheels" && (
          <div className="space-y-3">
            <ColorWheels
              lift={lift}
              gamma={gamma}
              gain={gain}
              offset={offset}
              onChangeLift={(val) => onChangeGrade({ lift: val, liftLuma: val.luma, liftColor: undefined })}
              onChangeGamma={(val) => onChangeGrade({ gammaWheel: val, gammaLuma: val.luma, gammaColor: undefined })}
              onChangeGain={(val) => onChangeGrade({ gain: val, gainLuma: val.luma, gainColor: undefined })}
              onChangeOffset={(val) => onChangeGrade({ offset: val, offsetLuma: val.luma })}
              onResetWheels={() => {
                onChangeGrade({
                  lift: { x: 0, y: 0, luma: 0 },
                  gammaWheel: { x: 0, y: 0, luma: 0 },
                  gain: { x: 0, y: 0, luma: 0 },
                  offset: { x: 0, y: 0, luma: 0 },
                  liftLuma: 0,
                  gammaLuma: 0,
                  gainLuma: 0,
                  offsetLuma: 0,
                  liftColor: undefined,
                  gammaColor: undefined,
                  gainColor: undefined,
                });
                handleCommitWithHistory();
              }}
              onCommit={handleCommitWithHistory}
            />
          </div>
        )}

        {/* 7. SUBMODE 3: PROFESSIONAL RGB CURVES matching Screenshot 5 */}
        {submode === "curves" && (
          <div className="space-y-3">
            <ColorCurves
              curves={grade.curves}
              previewMediaUrl={previewMediaUrl}
              onChangeCurve={(channel, points) => {
                onChangeGrade({
                  curves: {
                    ...(grade.curves || {}),
                    [channel]: points,
                  },
                  enabled: true,
                });
              }}
              onResetAllCurves={() => {
                onChangeGrade({
                  curves: {
                    rgb: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
                    shadows: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
                    midtones: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
                    highlights: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
                    saturation: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
                    hue: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
                    brightness: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
                    r: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
                    g: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
                    b: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
                  },
                });
                handleCommitWithHistory();
              }}
              onCommit={handleCommitWithHistory}
            />
          </div>
        )}
      </div>
    </ScrollArea>
  );
}
