import React, { useState, useRef, useEffect, useCallback } from "react";
import {
  SlidersHorizontal,
  Palette,
  Volume2,
  VolumeX,
  Gauge,
  Scissors,
  Trash2,
  Copy,
  RotateCcw,
  X,
  Layers,
  Sparkles,
  Eye,
  EyeOff,
  Crop,
  FlipHorizontal,
  FlipVertical,
  Columns,
  ClipboardCopy,
  ClipboardPaste,
  ChevronDown,
  ChevronUp,
  ChevronRight,
  Move,
  Link2,
  Link2Off,
  MoreVertical,
  Settings,
  Clock,
  Maximize2,
  FastForward,
} from "lucide-react";
import { ColorWheels } from "@/components/color/ColorWheels";
import { ColorCurves } from "@/components/color/ColorCurves";
import type {
  TimelineClip,
  ClipColorGrade,
  ColorWheelValue,
  CurvePoint,
} from "@/types/editor";
import type { ClipTransform } from "@/types/models";

export interface ClipInspectorPanelProps {
  selectedClip: TimelineClip | null;
  clips?: TimelineClip[];
  onSelectClip?: (id: string) => void;
  transform?: ClipTransform;
  onUpdateTransform?: (updates: Partial<ClipTransform>) => void;
  onUpdateClip?: (id: string, updates: Partial<TimelineClip>) => void;
  onUpdateColorGrade?: (grade: ClipColorGrade) => void;
  onSplitClip?: (clipId: string) => void;
  onDeleteClip?: (clipId: string) => void;
  onDuplicateClip?: (clipId: string) => void;
  onClose?: () => void;
}

export interface LookPresetItem {
  id: string;
  name: string;
  thumbnail: string;
  grade: Partial<ClipColorGrade>;
}

export const CLIP_LOOKS: LookPresetItem[] = [
  {
    id: "none",
    name: "None",
    thumbnail:
      "https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=160&q=80",
    grade: {
      presetName: "None",
      exposure: 0,
      brightness: 0,
      contrast: 0,
      saturation: 0,
      highlights: 0,
      shadows: 0,
      temperature: 0,
      tint: 0,
      vibrance: 0,
      lift: { x: 0, y: 0, luma: 0 },
      gamma: { x: 0, y: 0, luma: 0 },
      gain: { x: 0, y: 0, luma: 0 },
      lutName: "None",
    },
  },
  {
    id: "cinematic",
    name: "Cinematic",
    thumbnail:
      "https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?auto=format&fit=crop&w=160&q=80",
    grade: {
      presetName: "Cinematic",
      exposure: -0.1,
      brightness: -2,
      contrast: 22,
      highlights: -15,
      shadows: 10,
      temperature: -4,
      tint: 2,
      saturation: 15,
      vibrance: 8,
      lift: { x: -0.06, y: 0.04, luma: -0.02 },
      gamma: { x: 0.02, y: -0.02, luma: 0.02 },
      gain: { x: 0.08, y: -0.04, luma: 0.08 },
    },
  },
  {
    id: "bw",
    name: "Black & White",
    thumbnail:
      "https://images.unsplash.com/photo-1488161628813-04466f872be2?auto=format&fit=crop&w=160&q=80",
    grade: {
      presetName: "Black & White",
      exposure: 0.05,
      brightness: 0,
      contrast: 40,
      highlights: 10,
      shadows: -10,
      saturation: -100,
      vibrance: -100,
      lift: { x: 0, y: 0, luma: -0.05 },
      gamma: { x: 0, y: 0, luma: 0 },
      gain: { x: 0, y: 0, luma: 0.1 },
    },
  },
  {
    id: "vintage",
    name: "Vintage",
    thumbnail:
      "https://images.unsplash.com/photo-1509114397022-ed747cca3f65?auto=format&fit=crop&w=160&q=80",
    grade: {
      presetName: "Vintage",
      exposure: 0.1,
      brightness: 4,
      contrast: -10,
      highlights: -25,
      shadows: 30,
      temperature: 16,
      tint: 6,
      saturation: -12,
      vibrance: -5,
      lift: { x: 0.08, y: 0.02, luma: 0.08 },
      gamma: { x: 0.02, y: 0.04, luma: 0.02 },
      gain: { x: 0.12, y: 0.04, luma: -0.04 },
    },
  },
  {
    id: "teal-orange",
    name: "Teal & Orange",
    thumbnail:
      "https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=160&q=80",
    grade: {
      presetName: "Teal & Orange",
      exposure: -0.05,
      brightness: 0,
      contrast: 30,
      highlights: -18,
      shadows: 14,
      temperature: 10,
      tint: -2,
      saturation: 25,
      vibrance: 12,
      lift: { x: -0.12, y: 0.08, luma: -0.04 },
      gamma: { x: 0.04, y: -0.02, luma: 0.03 },
      gain: { x: 0.14, y: -0.06, luma: 0.15 },
    },
  },
  {
    id: "golden-hour",
    name: "Golden Hour",
    thumbnail:
      "https://images.unsplash.com/photo-1470252649378-9c29740c9fa8?auto=format&fit=crop&w=160&q=80",
    grade: {
      presetName: "Golden Hour",
      exposure: 0.08,
      brightness: 2,
      contrast: 18,
      highlights: -8,
      shadows: 16,
      temperature: 22,
      tint: 4,
      saturation: 30,
      vibrance: 15,
      lift: { x: 0.04, y: -0.02, luma: 0.02 },
      gamma: { x: 0.08, y: -0.04, luma: 0.05 },
      gain: { x: 0.18, y: -0.06, luma: 0.12 },
    },
  },
];

/**
 * Stepper pill matching Image: Position X / Y, Size W / H.
 * Allows clicking up/down chevrons, direct typing, or scrubbing.
 */
interface StepperPillProps {
  prefix: string;
  value: number;
  unit?: string;
  step?: number;
  min?: number;
  max?: number;
  onChange: (val: number) => void;
}

function StepperPill({
  prefix,
  value,
  unit = "px",
  step = 1,
  min = -9999,
  max = 9999,
  onChange,
}: StepperPillProps) {
  const [isEditing, setIsEditing] = useState(false);
  const safeVal = Number.isFinite(value) ? value : 0;
  const [inputVal, setInputVal] = useState(Math.round(safeVal).toString());
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Drag-scrub state
  const isDraggingRef = useRef(false);
  const startXRef = useRef(0);
  const startValRef = useRef(0);

  useEffect(() => {
    if (!isEditing) {
      setInputVal(Math.round(Number.isFinite(value) ? value : 0).toString());
    }
  }, [value, isEditing]);

  const commitValue = () => {
    const parsed = parseFloat(inputVal);
    if (!isNaN(parsed)) {
      const clamped = Math.max(min, Math.min(max, parsed));
      onChange(clamped);
    }
    setIsEditing(false);
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (isEditing) return;
    isDraggingRef.current = false;
    startXRef.current = e.clientX;
    startValRef.current = Number.isFinite(value) ? value : 0;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (isEditing || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const deltaX = e.clientX - startXRef.current;
    if (!isDraggingRef.current && Math.abs(deltaX) > 2) {
      isDraggingRef.current = true;
    }
    if (isDraggingRef.current) {
      const multiplier = e.shiftKey ? 10 : e.altKey ? 0.2 : 1;
      const stepVal = step * multiplier;
      const newVal = startValRef.current + Math.round((deltaX * stepVal) / 1.5);
      const clamped = Math.max(min, Math.min(max, newVal));
      onChange(clamped);
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (!isDraggingRef.current && !isEditing) {
      setIsEditing(true);
      setTimeout(() => inputRef.current?.select(), 0);
    }
    isDraggingRef.current = false;
  };

  return (
    <div
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      className="flex-1 min-w-0 flex items-center justify-between h-8 bg-[#1a1b22] border border-[#292a34] hover:border-zinc-500 rounded-lg px-2 transition select-none group cursor-ew-resize relative"
    >
      <span className="text-[11px] font-mono text-zinc-400 font-semibold shrink-0 pr-1 select-none pointer-events-none">
        {prefix}
      </span>

      {isEditing ? (
        <input
          ref={inputRef}
          type="number"
          step={step}
          value={inputVal}
          onChange={(e) => setInputVal(e.target.value)}
          onBlur={commitValue}
          onKeyDown={(e) => {
            if (e.key === "Enter") commitValue();
            if (e.key === "Escape") setIsEditing(false);
          }}
          autoFocus
          className="flex-1 min-w-0 bg-transparent text-white text-center text-xs font-mono font-medium focus:outline-none cursor-text"
        />
      ) : (
        <span className="flex-1 min-w-0 text-center text-xs font-mono text-zinc-200 hover:text-white truncate whitespace-nowrap px-0.5 pointer-events-none">
          {Math.round(safeVal)} <span className="text-zinc-400 text-[10px]">{unit}</span>
        </span>
      )}

      {/* Up / Down Stepper Arrows */}
      <div className="flex flex-col shrink-0 opacity-60 group-hover:opacity-100 transition pl-0.5">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onChange(Math.min(max, safeVal + step));
          }}
          className="text-zinc-400 hover:text-white transition cursor-pointer p-0.5"
        >
          <ChevronUp className="w-2.5 h-2.5" />
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onChange(Math.max(min, safeVal - step));
          }}
          className="text-zinc-400 hover:text-white transition cursor-pointer p-0.5"
        >
          <ChevronDown className="w-2.5 h-2.5" />
        </button>
      </div>
    </div>
  );
}

/**
 * Grey tactile slider row matching professional NLE styling:
 * [ Label ]  ──────────●──────  [ Value Unit ]
 */
interface SliderRowProps {
  label: string;
  value: number;
  unit?: string;
  min?: number;
  max?: number;
  step?: number;
  decimals?: number;
  defaultValue?: number;
  onChange: (val: number) => void;
}

function SliderRow({
  label,
  value,
  unit = "%",
  min = 0,
  max = 200,
  step = 1,
  decimals = 0,
  defaultValue = 100,
  onChange,
}: SliderRowProps) {
  const [isEditing, setIsEditing] = useState(false);
  const safeVal = Number.isFinite(value) ? value : defaultValue;
  const [inputVal, setInputVal] = useState(decimals > 0 ? safeVal.toFixed(decimals) : Math.round(safeVal).toString());

  useEffect(() => {
    if (!isEditing) {
      const v = Number.isFinite(value) ? value : defaultValue;
      setInputVal(decimals > 0 ? v.toFixed(decimals) : Math.round(v).toString());
    }
  }, [value, decimals, defaultValue, isEditing]);

  const displayVal = decimals > 0 ? safeVal.toFixed(decimals) : Math.round(safeVal).toString();

  const commitValue = () => {
    const parsed = parseFloat(inputVal);
    if (!isNaN(parsed)) {
      const clamped = Math.max(min, Math.min(max, parsed));
      onChange(Number(clamped.toFixed(decimals)));
    }
    setIsEditing(false);
  };

  const percentage = Math.max(0, Math.min(100, ((safeVal - min) / (max - min)) * 100));

  return (
    <div className="flex items-center justify-between gap-3 select-none">
      <span className="text-xs text-zinc-300 font-medium w-16 shrink-0">{label}</span>

      {/* Custom Neutral Grey Range Slider Track */}
      <div className="flex-1 relative flex items-center h-5">
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onChange(parseFloat(e.target.value))}
          className="w-full h-1 bg-[#262832] rounded-full appearance-none cursor-pointer focus:outline-none accent-zinc-200"
          style={{
            background: `linear-gradient(to right, #a1a1aa 0%, #a1a1aa ${percentage}%, #262832 ${percentage}%, #262832 100%)`,
          }}
        />
      </div>

      {/* Value Readout Capsule */}
      <div className="w-20 h-7 bg-[#1a1b22] border border-[#292a34] hover:border-zinc-500 rounded-md flex items-center justify-center px-2 shrink-0 transition select-none">
        {isEditing ? (
          <input
            type="number"
            step={step}
            value={inputVal}
            onChange={(e) => setInputVal(e.target.value)}
            onBlur={commitValue}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitValue();
              if (e.key === "Escape") setIsEditing(false);
            }}
            autoFocus
            className="w-full bg-transparent text-white text-center text-xs font-mono font-medium focus:outline-none"
          />
        ) : (
          <span
            onClick={() => {
              setInputVal(decimals > 0 ? safeVal.toFixed(decimals) : Math.round(safeVal).toString());
              setIsEditing(true);
            }}
            className="text-xs font-mono text-zinc-200 cursor-text hover:text-white truncate whitespace-nowrap"
          >
            {displayVal} {unit}
          </span>
        )}
      </div>
    </div>
  );
}

/**
 * Tactile scrub capsule matching Color Adjustments (Exposure, Brightness, etc.)
 */
interface ScrubCapsuleProps {
  label: string;
  value: number;
  defaultValue?: number;
  min?: number;
  max?: number;
  step?: number;
  decimals?: number;
  unit?: string;
  hasTicks?: boolean;
  fillRatio?: number;
  onChange: (val: number) => void;
}

function ScrubCapsule({
  label,
  value,
  defaultValue = 0,
  min = -100,
  max = 100,
  step = 1,
  decimals = 0,
  unit = "",
  hasTicks = false,
  fillRatio,
  onChange,
}: ScrubCapsuleProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [editString, setEditString] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const startXRef = useRef(0);
  const startValRef = useRef(0);

  const displayVal = decimals > 0 ? value.toFixed(decimals) : Math.round(value).toString();

  const handlePointerDown = (e: React.PointerEvent) => {
    if (isEditing) return;
    startXRef.current = e.clientX;
    startValRef.current = value;
    setIsDragging(true);
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDragging) return;
    const deltaX = e.clientX - startXRef.current;
    const scaleFactor = (max - min) / 250;
    const rawVal = startValRef.current + deltaX * (step < 1 ? step * 0.8 : scaleFactor);
    const clamped = Math.max(min, Math.min(max, rawVal));
    const snapped = Math.round(clamped / step) * step;
    onChange(Number(snapped.toFixed(decimals)));
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (isDragging) {
      (e.target as HTMLElement).releasePointerCapture?.(e.pointerId);
      setIsDragging(false);
    }
  };

  const handleDoubleClick = () => {
    onChange(defaultValue);
  };

  const commitInlineEdit = () => {
    const parsed = parseFloat(editString);
    if (!isNaN(parsed)) {
      const clamped = Math.max(min, Math.min(max, parsed));
      onChange(Number(clamped.toFixed(decimals)));
    }
    setIsEditing(false);
  };

  return (
    <div
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onDoubleClick={handleDoubleClick}
      className={`relative flex items-center h-9 rounded-lg bg-[#181920] border transition cursor-ew-resize select-none overflow-hidden ${
        isDragging
          ? "border-zinc-400 ring-1 ring-zinc-400/40 bg-[#22232b]"
          : "border-[#272832] hover:border-zinc-500"
      }`}
    >
      {fillRatio !== undefined && (
        <div
          className="absolute inset-y-0 left-0 bg-[#282934] pointer-events-none transition-all duration-75"
          style={{ width: `${Math.max(0, Math.min(100, fillRatio * 100))}%` }}
        />
      )}

      <div className="relative z-10 px-3 h-full flex items-center bg-[#21222a] border-r border-[#2c2d38] text-[11px] font-medium text-zinc-300 shrink-0">
        {label}
      </div>

      {hasTicks && (
        <div className="relative z-10 flex-1 flex items-center justify-center gap-1.5 px-3 pointer-events-none opacity-40">
          <div className="w-[1px] h-2 bg-zinc-500" />
          <div className="w-[1px] h-2.5 bg-zinc-500" />
          <div className="w-[1.5px] h-3.5 bg-white" />
          <div className="w-[1px] h-2.5 bg-zinc-500" />
          <div className="w-[1px] h-2 bg-zinc-500" />
        </div>
      )}

      <div className="relative z-10 flex-1 flex items-center justify-end px-3">
        {isEditing ? (
          <input
            type="number"
            step={step}
            value={editString}
            onChange={(e) => setEditString(e.target.value)}
            onBlur={commitInlineEdit}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitInlineEdit();
              if (e.key === "Escape") setIsEditing(false);
            }}
            autoFocus
            className="w-16 bg-[#121318] text-white text-right text-xs font-mono px-1 py-0.5 rounded border border-zinc-400 focus:outline-none"
          />
        ) : (
          <div
            onClick={(e) => {
              e.stopPropagation();
              setEditString(value.toString());
              setIsEditing(true);
            }}
            className="flex items-center gap-1.5 cursor-text text-xs font-mono text-zinc-200 hover:text-white"
          >
            <span>
              {displayVal}
              {unit}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

export function ClipInspectorPanel({
  selectedClip,
  clips = [],
  onSelectClip,
  transform,
  onUpdateTransform,
  onUpdateClip,
  onUpdateColorGrade,
  onSplitClip,
  onDeleteClip,
  onDuplicateClip,
  onClose,
}: ClipInspectorPanelProps) {
  // Only two primary tabs as requested: "General" and "Color"
  const [activeMode, setActiveMode] = useState<"general" | "color">("general");
  const [colorSubmode, setColorSubmode] = useState<"adjust" | "wheels" | "curves">("adjust");
  const [copiedGrade, setCopiedGrade] = useState<ClipColorGrade | null>(null);

  // Accordion open/collapse states
  const [openSections, setOpenSections] = useState({
    transform: true,
    crop: true,
    compositing: false,
    playback: false,
    audio: false,
  });

  const toggleSection = (key: keyof typeof openSections) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  // Inline clip rename state
  const [isEditingName, setIsEditingName] = useState(false);
  const [clipNameInput, setClipNameInput] = useState("");

  // More options menu state
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setIsMenuOpen(false);
      }
    };
    if (isMenuOpen) {
      document.addEventListener("mousedown", handleOutsideClick);
    }
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [isMenuOpen]);

  if (!selectedClip) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 text-center select-none text-slate-400 bg-[#0d0f17]">
        <Layers className="w-8 h-8 text-slate-600 mb-2" />
        <span className="text-xs font-medium text-slate-300">No Clip Selected</span>
        <span className="text-[10px] text-slate-500 mt-1 max-w-[200px]">
          Click any video, image, or adjustment layer clip on the timeline to inspect properties and color grade.
        </span>
      </div>
    );
  }

  // Active color grade with safe defaults
  const cg: ClipColorGrade = selectedClip.colorGrade || {
    enabled: true,
    presetName: "None",
    exposure: 0,
    brightness: 0,
    contrast: 0,
    saturation: 0,
    temperature: 0,
    tint: 0,
    highlights: 0,
    shadows: 0,
    gamma: 1.0,
    vibrance: 0,
    lift: { x: 0, y: 0, luma: 0 },
    gammaWheel: { x: 0, y: 0, luma: 0 },
    gain: { x: 0, y: 0, luma: 0 },
    lutName: "None",
    lutIntensity: 100,
  };

  const handleGradeChange = (patch: Partial<ClipColorGrade>) => {
    const updated: ClipColorGrade = { ...cg, ...patch, enabled: true };
    if (onUpdateColorGrade) {
      onUpdateColorGrade(updated);
    }
    if (onUpdateClip) {
      onUpdateClip(selectedClip.id, { colorGrade: updated });
    }
  };

  const handleApplyLook = (look: LookPresetItem) => {
    handleGradeChange(look.grade);
  };

  const handleCopyGrade = () => {
    setCopiedGrade(cg);
  };

  const handlePasteGrade = () => {
    if (copiedGrade) {
      handleGradeChange(copiedGrade);
    }
  };

  const handleResetGrade = () => {
    const resetGrade: ClipColorGrade = {
      enabled: true,
      presetName: "None",
      exposure: 0,
      brightness: 0,
      contrast: 0,
      saturation: 0,
      temperature: 0,
      tint: 0,
      highlights: 0,
      shadows: 0,
      gamma: 1.0,
      vibrance: 0,
      lift: { x: 0, y: 0, luma: 0 },
      gammaWheel: { x: 0, y: 0, luma: 0 },
      gain: { x: 0, y: 0, luma: 0 },
      curves: undefined,
    };
    handleGradeChange(resetGrade);
  };

  const trackNum = selectedClip.trackId?.replace(/\D/g, "") || "1";
  const trackDisplayName = selectedClip.trackId?.startsWith("a")
    ? `Audio ${trackNum}`
    : selectedClip.type === "adjustment"
    ? `Adjustment Track`
    : `Track ${trackNum}`;
  const clipDurationFormatted = `${selectedClip.duration.toFixed(1)}s`;
  const clipType = selectedClip.type
    ? selectedClip.type.charAt(0).toUpperCase() + selectedClip.type.slice(1)
    : "Video";

  const isVideo = selectedClip.type === "video";
  const isImage = selectedClip.type === "image";
  const isAudio = selectedClip.type === "audio";
  const isVisual = isVideo || isImage;

  // Safe helper to extract numeric value from scalar or {x, y}
  const getNum = (v: any, fallback: number = 0): number => {
    if (typeof v === "number" && !isNaN(v)) return v;
    if (v && typeof v === "object" && typeof v.x === "number" && !isNaN(v.x)) return v.x;
    return fallback;
  };

  const rawScaleX = getNum(transform?.scaleX ?? transform?.scale ?? (selectedClip?.transform as any)?.scaleX ?? selectedClip?.transform?.scale, 1.0);
  const rawScaleY = getNum(transform?.scaleY ?? transform?.scale ?? (selectedClip?.transform as any)?.scaleY ?? (selectedClip?.transform?.scale as any)?.y ?? selectedClip?.transform?.scale, 1.0);
  const scalePercent = Math.round(rawScaleX * 100);

  const posX = Math.round(getNum(transform?.positionX ?? (transform?.position as any)?.x ?? (selectedClip?.transform as any)?.positionX ?? selectedClip?.transform?.position?.x, 0));
  const posY = Math.round(getNum(transform?.positionY ?? (transform?.position as any)?.y ?? (selectedClip?.transform as any)?.positionY ?? selectedClip?.transform?.position?.y, 0));

  const baseW = 960;
  const baseH = 540;
  const widthPx = Math.round(transform?.width ?? (selectedClip?.transform as any)?.width ?? (baseW * rawScaleX));
  const heightPx = Math.round(transform?.height ?? (selectedClip?.transform as any)?.height ?? (baseH * rawScaleY));
  const isAspectLocked = transform?.lockAspect ?? (selectedClip?.transform as any)?.lockAspect ?? true;

  const rotationDeg = getNum(transform?.rotation ?? selectedClip?.transform?.rotation, 0);
  const isFlippedH = Boolean(transform?.mirror?.horizontal ?? selectedClip?.transform?.mirror?.horizontal);
  const isFlippedV = Boolean(transform?.mirror?.vertical ?? selectedClip?.transform?.mirror?.vertical);

  // Crop parameters
  const activeCropPreset = transform?.crop?.aspectRatioPreset || "none";

  // Compositing parameters
  const opacityVal = transform?.opacity !== undefined ? Math.round(transform.opacity > 1 ? transform.opacity : transform.opacity * 100) : 100;
  const blendMode = transform?.blendMode || "normal";
  const cornerRadiusVal = selectedClip.cornerRadius ?? 0;

  // Playback parameters
  const currentSpeed = selectedClip.speed ?? 1.0;
  const isReversed = Boolean(selectedClip.reverse);

  // Audio parameters
  const volumeVal = Math.round((selectedClip.volume ?? 1.0) * 100);
  const isMuted = Boolean(selectedClip.muted);

  // Reset Transform handler
  const handleResetTransform = () => {
    onUpdateTransform?.({
      positionX: 0,
      positionY: 0,
      position: { x: 0, y: 0 },
      scale: 1.0,
      scaleX: 1.0,
      scaleY: 1.0,
      rotation: 0,
      width: 960,
      height: 540,
      lockAspect: true,
      mirror: { horizontal: false, vertical: false },
    });
  };

  // Reset Crop handler
  const handleResetCrop = () => {
    onUpdateTransform?.({
      crop: {
        top: 0,
        bottom: 0,
        left: 0,
        right: 0,
        aspectRatioPreset: "none",
      },
    });
  };

  // Rename commit
  const commitRename = () => {
    if (clipNameInput.trim() && clipNameInput !== selectedClip.name) {
      onUpdateClip?.(selectedClip.id, { name: clipNameInput.trim() });
    }
    setIsEditingName(false);
  };

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden bg-[#101114] select-none text-zinc-200">
      {/* ========================================================================= */}
      {/* 1. TOP HEADER: Matching screenshot (Track 1 / Name + Video · 4.3s + Menu) */}
      {/* ========================================================================= */}
      <div className="p-3 border-b border-[#202127] flex items-center justify-between shrink-0 bg-[#131418] relative">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          {/* Thumbnail rounded box */}
          <div className="w-12 h-8 rounded-lg overflow-hidden border border-[#272832] bg-[#18191f] shrink-0 relative flex items-center justify-center">
            {selectedClip.thumbnailUrl || selectedClip.url ? (
              <img
                src={selectedClip.thumbnailUrl || selectedClip.url}
                alt={selectedClip.name}
                className="w-full h-full object-cover"
              />
            ) : (
              <Layers className="w-4 h-4 text-zinc-500" />
            )}
          </div>

          {/* Name & Subtitle matching the user's screenshot: Track 1 / Movie on 11-09- */}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-xs">
              <span className="text-zinc-400 font-medium shrink-0">{trackDisplayName}</span>
              <span className="text-zinc-600 font-sans">/</span>
              {isEditingName ? (
                <input
                  type="text"
                  value={clipNameInput}
                  onChange={(e) => setClipNameInput(e.target.value)}
                  onBlur={commitRename}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") commitRename();
                    if (e.key === "Escape") setIsEditingName(false);
                  }}
                  autoFocus
                  className="bg-[#1c1d24] text-white text-xs font-semibold px-1.5 py-0.5 rounded border border-zinc-500 focus:outline-none w-full"
                />
              ) : (
                <div
                  onDoubleClick={() => {
                    setClipNameInput(selectedClip.name);
                    setIsEditingName(true);
                  }}
                  className="text-white font-semibold text-xs truncate cursor-pointer hover:text-zinc-200 transition"
                  title="Double click to rename"
                >
                  {selectedClip.name}
                </div>
              )}
            </div>
            <div className="flex items-center gap-1.5 text-[11px] text-zinc-400 mt-0.5 truncate">
              <span>{clipType} · {clipDurationFormatted}</span>
              {selectedClip.speed && selectedClip.speed !== 1.0 && (
                <span
                  className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-zinc-800 border border-zinc-700 text-zinc-300 text-[10px] font-mono cursor-help"
                  title={`Playback Speed: ${selectedClip.speed}x (Fast Forward)`}
                >
                  <FastForward className="w-2.5 h-2.5 text-zinc-300" />
                  <span>{selectedClip.speed}x</span>
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Right Menu (⋮) & Close (✕) */}
        <div className="flex items-center gap-1 shrink-0">
          <div ref={menuRef} className="relative">
            <button
              type="button"
              onClick={() => setIsMenuOpen((v) => !v)}
              className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-white/[0.08] transition cursor-pointer"
              title="Clip options"
            >
              <MoreVertical className="w-4 h-4" />
            </button>

            {isMenuOpen && (
              <div className="absolute right-0 top-full mt-1.5 w-44 bg-[#181920] border border-[#272832] rounded-xl shadow-2xl py-1 z-50 divide-y divide-[#202129]">
                <div className="py-1">
                  <button
                    type="button"
                    onClick={() => {
                      setClipNameInput(selectedClip.name);
                      setIsEditingName(true);
                      setIsMenuOpen(false);
                    }}
                    className="w-full px-3 py-1.5 text-left text-xs text-zinc-300 hover:bg-white/[0.06] hover:text-white flex items-center justify-between"
                  >
                    <span>Rename Clip</span>
                  </button>
                  {onDuplicateClip && (
                    <button
                      type="button"
                      onClick={() => {
                        onDuplicateClip(selectedClip.id);
                        setIsMenuOpen(false);
                      }}
                      className="w-full px-3 py-1.5 text-left text-xs text-zinc-300 hover:bg-white/[0.06] hover:text-white flex items-center justify-between"
                    >
                      <span>Duplicate Clip</span>
                      <Copy className="w-3 h-3 text-zinc-500" />
                    </button>
                  )}
                  {onSplitClip && (
                    <button
                      type="button"
                      onClick={() => {
                        onSplitClip(selectedClip.id);
                        setIsMenuOpen(false);
                      }}
                      className="w-full px-3 py-1.5 text-left text-xs text-zinc-300 hover:bg-white/[0.06] hover:text-white flex items-center justify-between"
                    >
                      <span>Split at Playhead</span>
                      <Scissors className="w-3 h-3 text-zinc-500" />
                    </button>
                  )}
                </div>
                {onDeleteClip && (
                  <div className="py-1">
                    <button
                      type="button"
                      onClick={() => {
                        onDeleteClip(selectedClip.id);
                        setIsMenuOpen(false);
                      }}
                      className="w-full px-3 py-1.5 text-left text-xs text-red-400 hover:bg-red-500/10 flex items-center justify-between"
                    >
                      <span>Delete Clip</span>
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {onClose && (
            <button
              onClick={onClose}
              className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-white/[0.08] transition cursor-pointer"
              title="Close Inspector"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 2. PRIMARY TABS: [ General ] [ Color ] with subtle neutral grey pill       */}
      {/* ========================================================================= */}
      {isVisual && (
        <div className="p-2 border-b border-[#202127] bg-[#121316]">
          <div className="relative flex items-center bg-[#0d0e11] p-1 rounded-xl border border-[#1f2026]">
            {/* Animated sliding indicator pill in neutral dark grey */}
            <div
              className={`absolute top-1 bottom-1 w-[calc(50%-4px)] rounded-lg bg-[#24252c] border border-zinc-600/50 shadow-xs transition-all duration-200 ease-out pointer-events-none ${
                activeMode === "general" ? "left-1" : "left-[calc(50%+2px)]"
              }`}
            />
            <button
              onClick={() => setActiveMode("general")}
              className={`relative z-10 flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition cursor-pointer ${
                activeMode === "general" ? "text-white" : "text-zinc-400 hover:text-white"
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-zinc-300" />
              <span>General</span>
            </button>

            <button
              onClick={() => setActiveMode("color")}
              className={`relative z-10 flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition cursor-pointer ${
                activeMode === "color" ? "text-white" : "text-zinc-400 hover:text-white"
              }`}
            >
              <Palette className="w-3.5 h-3.5 text-zinc-300" />
              <span>Color</span>
            </button>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 3. MAIN SCROLLABLE CONTENT AREA                                           */}
      {/* ========================================================================= */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3 scrollbar-thin">
        {/* ========================================================================= */}
        {/* TAB 1: GENERAL                                                            */}
        {/* ========================================================================= */}
        {activeMode === "general" && (
          <div className="space-y-3">
            {/* --------------------------------------------------------------------- */}
            {/* CARD 1: TRANSFORM (Position, Size, Scale, Rotation, Flip)              */}
            {/* --------------------------------------------------------------------- */}
            {isVisual && (
              <div className="rounded-xl bg-[#16171d] border border-[#24252d] overflow-hidden">
              {/* Card Header */}
              <div
                onClick={() => toggleSection("transform")}
                className="px-3.5 py-2.5 flex items-center justify-between cursor-pointer hover:bg-white/[0.02] transition"
              >
                <div className="flex items-center gap-2">
                  <Move className="w-3.5 h-3.5 text-zinc-300" />
                  <span className="text-xs font-bold text-white tracking-tight">Transform</span>
                </div>
                <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    className="text-zinc-400 hover:text-white transition"
                    title="Keyframe"
                  >
                    <span className="text-xs">◇</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleResetTransform}
                    className="text-zinc-400 hover:text-white transition"
                    title="Reset Transform"
                  >
                    <RotateCcw className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleSection("transform")}
                    className="text-zinc-400 hover:text-white transition ml-1"
                  >
                    <ChevronDown
                      className={`w-3.5 h-3.5 transition-transform ${
                        openSections.transform ? "" : "-rotate-90"
                      }`}
                    />
                  </button>
                </div>
              </div>

              {openSections.transform && (
                <div className="px-3.5 pb-3.5 pt-1 space-y-3 border-t border-[#1e1f27]">
                  {/* Row 1: Position X / Y */}
                  <div className="flex items-center justify-between gap-2.5">
                    <span className="text-xs text-zinc-300 font-medium w-16 shrink-0">Position</span>
                    <div className="flex-1 flex items-center gap-2">
                      <StepperPill
                        prefix="X"
                        value={posX}
                        unit="px"
                        step={1}
                        onChange={(val) => onUpdateTransform?.({ positionX: val, position: { x: val, y: posY } })}
                      />
                      <StepperPill
                        prefix="Y"
                        value={posY}
                        unit="px"
                        step={1}
                        onChange={(val) => onUpdateTransform?.({ positionY: val, position: { x: posX, y: val } })}
                      />
                    </div>
                  </div>

                  {/* Row 2: Size W / H with Aspect Lock link icon */}
                  <div className="flex items-center justify-between gap-2.5">
                    <span className="text-xs text-zinc-300 font-medium w-16 shrink-0">Size</span>
                    <div className="flex-1 flex items-center gap-1.5">
                      <StepperPill
                        prefix="W"
                        value={widthPx}
                        unit="px"
                        step={10}
                        min={10}
                        max={3840}
                        onChange={(val) => {
                          const nextW = Math.max(10, val);
                          const newScaleX = Number((nextW / baseW).toFixed(3));
                          if (isAspectLocked) {
                            const nextH = Math.round(baseH * newScaleX);
                            onUpdateTransform?.({
                              width: nextW,
                              height: nextH,
                              scale: newScaleX,
                              scaleX: newScaleX,
                              scaleY: newScaleX,
                            });
                          } else {
                            onUpdateTransform?.({
                              width: nextW,
                              scaleX: newScaleX,
                            });
                          }
                        }}
                      />

                      {/* Aspect Ratio Lock Button in Neutral Grey */}
                      <button
                        type="button"
                        onClick={() => onUpdateTransform?.({ lockAspect: !isAspectLocked })}
                        className={`p-1.5 rounded-md transition cursor-pointer shrink-0 ${
                          isAspectLocked
                            ? "bg-zinc-700 text-white border border-zinc-500 shadow-xs"
                            : "bg-[#1c1d24] text-zinc-400 border border-[#282933] hover:text-white"
                        }`}
                        title={isAspectLocked ? "Proportions Locked" : "Proportions Unlocked"}
                      >
                        {isAspectLocked ? <Link2 className="w-3.5 h-3.5" /> : <Link2Off className="w-3.5 h-3.5" />}
                      </button>

                      <StepperPill
                        prefix="H"
                        value={heightPx}
                        unit="px"
                        step={10}
                        min={10}
                        max={2160}
                        onChange={(val) => {
                          const nextH = Math.max(10, val);
                          const newScaleY = Number((nextH / baseH).toFixed(3));
                          if (isAspectLocked) {
                            const nextW = Math.round(baseW * newScaleY);
                            onUpdateTransform?.({
                              width: nextW,
                              height: nextH,
                              scale: newScaleY,
                              scaleX: newScaleY,
                              scaleY: newScaleY,
                            });
                          } else {
                            onUpdateTransform?.({
                              height: nextH,
                              scaleY: newScaleY,
                            });
                          }
                        }}
                      />
                    </div>
                  </div>

                  {/* Row 3: Scale Slider */}
                  <SliderRow
                    label="Scale"
                    value={scalePercent}
                    unit="%"
                    min={10}
                    max={300}
                    step={1}
                    defaultValue={100}
                    onChange={(val) => {
                      const s = Number((val / 100).toFixed(3));
                      onUpdateTransform?.({
                        scale: s,
                        scaleX: s,
                        scaleY: s,
                        width: Math.round(baseW * s),
                        height: Math.round(baseH * s),
                      });
                    }}
                  />

                  {/* Row 4: Rotation Slider */}
                  <SliderRow
                    label="Rotation"
                    value={rotationDeg}
                    unit="°"
                    min={-180}
                    max={180}
                    step={0.5}
                    decimals={1}
                    defaultValue={0}
                    onChange={(val) => onUpdateTransform?.({ rotation: val })}
                  />

                  {/* Row 5: Flip Horizontal & Vertical in Neutral Grey */}
                  <div className="flex items-center justify-between gap-2.5 pt-1">
                    <span className="text-xs text-zinc-300 font-medium w-16 shrink-0">Flip</span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          onUpdateTransform?.({
                            mirror: {
                              horizontal: !isFlippedH,
                              vertical: isFlippedV,
                            },
                          });
                        }}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition cursor-pointer ${
                          isFlippedH
                            ? "bg-zinc-700 text-white border border-zinc-500 shadow-xs"
                            : "bg-[#1c1d24] text-zinc-300 border border-[#282933] hover:bg-white/[0.04]"
                        }`}
                        title="Flip Horizontal"
                      >
                        <FlipHorizontal className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          onUpdateTransform?.({
                            mirror: {
                              horizontal: isFlippedH,
                              vertical: !isFlippedV,
                            },
                          });
                        }}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition cursor-pointer ${
                          isFlippedV
                            ? "bg-zinc-700 text-white border border-zinc-500 shadow-xs"
                            : "bg-[#1c1d24] text-zinc-300 border border-[#282933] hover:bg-white/[0.04]"
                        }`}
                        title="Flip Vertical"
                      >
                        <FlipVertical className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
            )}

            {/* --------------------------------------------------------------------- */}
            {/* CARD 2: CROP (Presets & Canvas Crop Tool)                             */}
            {/* --------------------------------------------------------------------- */}
            {isVisual && (
              <div className="rounded-xl bg-[#16171d] border border-[#24252d] overflow-hidden">
              <div
                onClick={() => toggleSection("crop")}
                className="px-3.5 py-2.5 flex items-center justify-between cursor-pointer hover:bg-white/[0.02] transition"
              >
                <div className="flex items-center gap-2">
                  <Crop className="w-3.5 h-3.5 text-zinc-300" />
                  <span className="text-xs font-bold text-white tracking-tight">Crop</span>
                </div>
                <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    className="text-zinc-400 hover:text-white transition"
                    title="Keyframe"
                  >
                    <span className="text-xs">◇</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleResetCrop}
                    className="text-zinc-400 hover:text-white transition"
                    title="Reset Crop"
                  >
                    <RotateCcw className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleSection("crop")}
                    className="text-zinc-400 hover:text-white transition ml-1"
                  >
                    <ChevronDown
                      className={`w-3.5 h-3.5 transition-transform ${
                        openSections.crop ? "" : "-rotate-90"
                      }`}
                    />
                  </button>
                </div>
              </div>

              {openSections.crop && (
                <div className="px-3.5 pb-3.5 pt-1 space-y-3 border-t border-[#1e1f27]">
                  {/* Aspect Ratio Preset Buttons: None, 16:9, 4:3, 1:1 */}
                  <div className="grid grid-cols-4 gap-1.5">
                    {[
                      { id: "none", label: "None" },
                      { id: "16:9", label: "16:9" },
                      { id: "4:3", label: "4:3" },
                      { id: "1:1", label: "1:1" },
                    ].map((p) => {
                      const isActive = activeCropPreset === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            let top = 0;
                            let bottom = 0;
                            let left = 0;
                            let right = 0;
                            if (p.id === "4:3") {
                              left = 12.5;
                              right = 12.5;
                            } else if (p.id === "1:1") {
                              left = 21.9;
                              right = 21.9;
                            }
                            onUpdateTransform?.({
                              crop: {
                                top,
                                bottom,
                                left,
                                right,
                                aspectRatioPreset: p.id as any,
                              },
                            });
                          }}
                          className={`py-1.5 px-1 rounded-lg text-xs font-medium text-center transition cursor-pointer ${
                            isActive
                              ? "bg-zinc-700 text-white border border-zinc-500 shadow-xs"
                              : "bg-[#1c1d24] text-zinc-400 border border-[#282933] hover:text-white"
                          }`}
                        >
                          {p.label}
                        </button>
                      );
                    })}
                  </div>

                  {/* Primary Button: Open interactive crop mode directly on canvas */}
                  <button
                    type="button"
                    onClick={() => (window as any).__START_CANVAS_CROP__?.(selectedClip.id)}
                    className="w-full py-2 px-3 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border border-zinc-600 font-semibold text-xs flex items-center justify-center gap-2 transition cursor-pointer shadow-xs hover:shadow"
                  >
                    <Crop className="w-3.5 h-3.5 text-zinc-300" />
                    <span>Edit Crop on Canvas</span>
                  </button>
                </div>
              )}
            </div>
            )}

            {/* --------------------------------------------------------------------- */}
            {/* CARD 3: COMPOSITING (Opacity, Blend Mode, Corner Radius)               */}
            {/* --------------------------------------------------------------------- */}
            {isVisual && (
              <div className="rounded-xl bg-[#16171d] border border-[#24252d] overflow-hidden">
              <div
                onClick={() => toggleSection("compositing")}
                className="px-3.5 py-2.5 flex items-center justify-between cursor-pointer hover:bg-white/[0.02] transition"
              >
                <div className="flex items-center gap-2">
                  <Layers className="w-3.5 h-3.5 text-zinc-300" />
                  <span className="text-xs font-bold text-white tracking-tight">Compositing</span>
                </div>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-zinc-400 transition-transform ${
                    openSections.compositing ? "" : "-rotate-90"
                  }`}
                />
              </div>

              {openSections.compositing && (
                <div className="px-3.5 pb-3.5 pt-1 space-y-3 border-t border-[#1e1f27]">
                  {/* Opacity */}
                  <SliderRow
                    label="Opacity"
                    value={opacityVal}
                    unit="%"
                    min={0}
                    max={100}
                    step={1}
                    defaultValue={100}
                    onChange={(val) => onUpdateTransform?.({ opacity: val / 100 })}
                  />

                  {/* Blend Mode Dropdown */}
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs text-zinc-300 font-medium w-16 shrink-0">Blend</span>
                    <select
                      value={blendMode}
                      onChange={(e) => onUpdateTransform?.({ blendMode: e.target.value })}
                      className="flex-1 h-8 bg-[#1c1d24] border border-[#282933] rounded-lg px-2.5 text-xs text-zinc-200 font-medium focus:outline-none cursor-pointer capitalize"
                    >
                      <option value="normal" className="bg-[#1c1d24]">Normal</option>
                      <option value="screen" className="bg-[#1c1d24]">Screen</option>
                      <option value="multiply" className="bg-[#1c1d24]">Multiply</option>
                      <option value="overlay" className="bg-[#1c1d24]">Overlay</option>
                      <option value="darken" className="bg-[#1c1d24]">Darken</option>
                      <option value="lighten" className="bg-[#1c1d24]">Lighten</option>
                      <option value="color-dodge" className="bg-[#1c1d24]">Color Dodge</option>
                    </select>
                  </div>

                  {/* Corner Radius */}
                  <SliderRow
                    label="Radius"
                    value={cornerRadiusVal}
                    unit="%"
                    min={0}
                    max={100}
                    step={1}
                    defaultValue={0}
                    onChange={(val) => onUpdateClip?.(selectedClip.id, { cornerRadius: val })}
                  />
                </div>
              )}
            </div>
            )}

            {/* --------------------------------------------------------------------- */}
            {/* CARD 4: PLAYBACK (Speed, Reverse) - Both Video and Audio Clips        */}
            {/* --------------------------------------------------------------------- */}
            {(isVideo || isAudio) && (
              <div className="rounded-xl bg-[#16171d] border border-[#24252d] overflow-hidden">
              <div
                onClick={() => toggleSection("playback")}
                className="px-3.5 py-2.5 flex items-center justify-between cursor-pointer hover:bg-white/[0.02] transition"
              >
                <div className="flex items-center gap-2">
                  <Gauge className="w-3.5 h-3.5 text-zinc-300" />
                  <span className="text-xs font-bold text-white tracking-tight">Playback</span>
                  {currentSpeed !== 1.0 && (
                    <span
                      className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-zinc-800 border border-zinc-700 text-[10px] font-mono text-zinc-300 cursor-help"
                      title={`Playback Speed: ${currentSpeed}x (Fast Forward)`}
                    >
                      <FastForward className="w-2.5 h-2.5 text-zinc-300" />
                      <span>{currentSpeed}x</span>
                    </span>
                  )}
                </div>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-zinc-400 transition-transform ${
                    openSections.playback ? "" : "-rotate-90"
                  }`}
                />
              </div>

              {openSections.playback && (
                <div className="px-3.5 pb-3.5 pt-1 space-y-3 border-t border-[#1e1f27]">
                  {/* Reverse Playback iOS Switch */}
                  <div className="flex items-center justify-between p-2 rounded-lg bg-[#1c1d24] border border-[#282933]">
                    <span className="text-xs text-zinc-300 font-medium">Reverse playback</span>
                    <button
                      type="button"
                      onClick={() => onUpdateClip?.(selectedClip.id, { reverse: !isReversed })}
                      className={`w-10 h-5 rounded-full transition p-0.5 cursor-pointer ${
                        isReversed ? "bg-zinc-200" : "bg-[#282934]"
                      }`}
                    >
                      <div
                        className={`w-4 h-4 rounded-full bg-white transition-transform ${
                          isReversed ? "translate-x-5 !bg-zinc-950" : "translate-x-0"
                        }`}
                      />
                    </button>
                  </div>

                  {/* Speed Header + Fast Forward Badge & Sync Audio Speed Button */}
                  <div className="flex items-center justify-between pb-0.5">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs text-zinc-300 font-medium">Speed</span>
                      {currentSpeed !== 1.0 && (
                        <span
                          className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-zinc-800 border border-zinc-700 text-[10px] font-mono text-zinc-300 cursor-help"
                          title={`Fast Forward: ${currentSpeed}x playback speed`}
                        >
                          <FastForward className="w-2.5 h-2.5 text-zinc-300" />
                          <span>{currentSpeed}x</span>
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const targetType = isVideo ? "audio" : "video";
                        const allClips = clips && clips.length > 0 ? clips : ((window as any).__AI_GET_PROJECT_STATE__?.()?.clips || []);
                        const peerClips = allClips.filter((c: any) => c.type === targetType);
                        peerClips.forEach((p: any) => {
                          onUpdateClip?.(p.id, { speed: currentSpeed });
                        });
                      }}
                      className="flex items-center gap-1 px-2 py-0.5 rounded bg-[#202129] hover:bg-[#282934] border border-[#2d2e3a] hover:border-zinc-500 text-zinc-300 hover:text-white text-[11px] font-medium transition cursor-pointer"
                      title={
                        isVideo
                          ? "Sync Audio Speed: Match audio clip playback speed with video"
                          : "Sync Video Speed: Match video clip playback speed with audio"
                      }
                    >
                      <Volume2 className="w-3 h-3 text-zinc-400" />
                      <span>{isVideo ? "Sync Audio Speed" : "Sync Video Speed"}</span>
                    </button>
                  </div>

                  {/* Speed */}
                  <SliderRow
                    label="Speed"
                    value={currentSpeed}
                    unit="x"
                    min={0.1}
                    max={8.0}
                    step={0.1}
                    decimals={2}
                    defaultValue={1.0}
                    onChange={(val) => onUpdateClip?.(selectedClip.id, { speed: val })}
                  />

                  {/* Quick Speed Pills in Neutral Grey */}
                  <div className="grid grid-cols-6 gap-1">
                    {[0.5, 1.0, 1.25, 1.5, 2.0, 4.0].map((spd) => {
                      const isActive = Math.abs(currentSpeed - spd) < 0.01;
                      return (
                        <button
                          key={spd}
                          type="button"
                          onClick={() => onUpdateClip?.(selectedClip.id, { speed: spd })}
                          className={`py-1 text-[11px] font-mono rounded transition cursor-pointer ${
                            isActive
                              ? "bg-zinc-700 text-white border border-zinc-500 font-bold shadow-xs"
                              : "bg-[#1c1d24] text-zinc-400 border border-[#282933] hover:text-white"
                          }`}
                          title={`Set speed to ${spd}x`}
                        >
                          {spd}x
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
            )}

            {/* --------------------------------------------------------------------- */}
            {/* CARD 5: AUDIO (Volume, Mute) - Audio clips only                       */}
            {/* --------------------------------------------------------------------- */}
            {isAudio && (
              <div className="rounded-xl bg-[#16171d] border border-[#24252d] overflow-hidden">
              <div
                onClick={() => toggleSection("audio")}
                className="px-3.5 py-2.5 flex items-center justify-between cursor-pointer hover:bg-white/[0.02] transition"
              >
                <div className="flex items-center gap-2">
                  <Volume2 className="w-3.5 h-3.5 text-zinc-300" />
                  <span className="text-xs font-bold text-white tracking-tight">Audio</span>
                </div>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-zinc-400 transition-transform ${
                    openSections.audio ? "" : "-rotate-90"
                  }`}
                />
              </div>

              {openSections.audio && (
                <div className="px-3.5 pb-3.5 pt-1 space-y-3 border-t border-[#1e1f27]">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-zinc-300 font-medium">Mute Clip</span>
                    <button
                      type="button"
                      onClick={() => onUpdateClip?.(selectedClip.id, { muted: !isMuted })}
                      className={`p-1.5 rounded-lg border transition ${
                        isMuted
                          ? "bg-red-500/20 border-red-500/50 text-red-300"
                          : "bg-[#1c1d24] border-[#282933] text-zinc-400 hover:text-white"
                      }`}
                    >
                      {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                    </button>
                  </div>

                  <SliderRow
                    label="Volume"
                    value={isMuted ? 0 : volumeVal}
                    unit="%"
                    min={0}
                    max={200}
                    step={1}
                    defaultValue={100}
                    onChange={(val) =>
                      onUpdateClip?.(selectedClip.id, {
                        volume: val / 100,
                        muted: val === 0,
                      })
                    }
                  />
                </div>
              )}
            </div>
            )}
          </div>
        )}

        {/* ========================================================================= */}
        {/* TAB 2: COLOR GRADING (Adjust, Wheels, Curves) in Neutral Grey              */}
        {/* ========================================================================= */}
        {activeMode === "color" && (
          <div className="space-y-4">
            {/* Quick Action Bar: Split Compare, Auto Balance, Copy, Paste, Reset */}
            <div className="flex items-center justify-between bg-[#16171d] p-1.5 rounded-xl border border-[#24252d]">
              <button
                type="button"
                onClick={() => {}}
                className="p-2 rounded-lg hover:bg-[#202129] text-zinc-400 hover:text-white transition"
                title="Split Comparison [|]"
              >
                <Columns className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => {
                  handleGradeChange({
                    exposure: 0.05,
                    contrast: 15,
                    highlights: -10,
                    shadows: 8,
                    saturation: 10,
                  });
                }}
                className="p-2 rounded-lg hover:bg-[#202129] text-zinc-400 hover:text-white transition"
                title="Auto Color Balance"
              >
                <Sparkles className="w-4 h-4 text-zinc-300" />
              </button>

              <button
                type="button"
                onClick={handleCopyGrade}
                className="p-2 rounded-lg hover:bg-[#202129] text-zinc-400 hover:text-white transition"
                title="Copy Color Grade"
              >
                <ClipboardCopy className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={handlePasteGrade}
                className="p-2 rounded-lg hover:bg-[#202129] text-zinc-400 hover:text-white transition"
                title="Paste Color Grade"
              >
                <ClipboardPaste className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={handleResetGrade}
                className="p-2 rounded-lg hover:bg-[#202129] text-zinc-400 hover:text-white transition"
                title="Reset Color Grade"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            </div>

            {/* Looks Filmstrip Carousel */}
            <div className="space-y-2">
              <span className="text-xs font-semibold text-zinc-300">Looks</span>
              <div className="flex items-center gap-2.5 overflow-x-auto no-scrollbar pb-1">
                {CLIP_LOOKS.map((look) => {
                  const isActive = (cg.presetName || "None") === look.name;
                  return (
                    <button
                      key={look.id}
                      onClick={() => handleApplyLook(look)}
                      className="group flex flex-col items-center shrink-0 cursor-pointer transition"
                      title={`Apply ${look.name} Look`}
                    >
                      <div
                        className={`w-19 h-13 rounded-lg overflow-hidden border relative transition ${
                          isActive
                            ? "border-zinc-300 ring-2 ring-zinc-500/50 scale-102"
                            : "border-[#2c2d36] opacity-75 group-hover:opacity-100 group-hover:border-zinc-400"
                        }`}
                      >
                        <img
                          src={look.thumbnail}
                          alt={look.name}
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <span
                        className={`text-[10px] mt-1 truncate max-w-[76px] transition ${
                          isActive ? "text-white font-medium" : "text-zinc-400"
                        }`}
                      >
                        {look.name}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Submode Switcher: Adjust / Wheels / Curves with animated sliding pill in neutral grey */}
            <div className="relative p-1 bg-[#16171d] rounded-xl border border-[#24252d] flex items-center">
              <div
                className={`absolute top-1 bottom-1 w-[calc(33.333%-2.67px)] rounded-lg bg-[#24252c] border border-zinc-600/50 shadow-xs transition-all duration-200 ease-out pointer-events-none ${
                  colorSubmode === "adjust"
                    ? "left-1"
                    : colorSubmode === "wheels"
                    ? "left-[calc(33.333%+1px)]"
                    : "left-[calc(66.666%+1px)]"
                }`}
              />
              <button
                onClick={() => setColorSubmode("adjust")}
                className={`relative z-10 flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold transition cursor-pointer text-center ${
                  colorSubmode === "adjust" ? "text-white" : "text-zinc-400 hover:text-white"
                }`}
              >
                Adjust
              </button>
              <button
                onClick={() => setColorSubmode("wheels")}
                className={`relative z-10 flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold transition cursor-pointer text-center ${
                  colorSubmode === "wheels" ? "text-white" : "text-zinc-400 hover:text-white"
                }`}
              >
                Wheels
              </button>
              <button
                onClick={() => setColorSubmode("curves")}
                className={`relative z-10 flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold transition cursor-pointer text-center ${
                  colorSubmode === "curves" ? "text-white" : "text-zinc-400 hover:text-white"
                }`}
              >
                Curves
              </button>
            </div>

            {/* Submode 1: Adjust */}
            {colorSubmode === "adjust" && (
              <div className="space-y-4">
                <div className="space-y-2">
                  <span className="text-xs font-semibold text-slate-300">Light</span>
                  <div className="space-y-2">
                    <ScrubCapsule
                      label="Exposure"
                      value={cg.exposure ?? 0}
                      defaultValue={0}
                      min={-5}
                      max={5}
                      step={0.05}
                      decimals={2}
                      onChange={(val) => handleGradeChange({ exposure: val })}
                    />
                    <ScrubCapsule
                      label="Brightness"
                      value={cg.brightness ?? 0}
                      defaultValue={0}
                      min={-100}
                      max={100}
                      step={1}
                      onChange={(val) => handleGradeChange({ brightness: val })}
                    />
                    <ScrubCapsule
                      label="Contrast"
                      value={cg.contrast ?? 0}
                      defaultValue={0}
                      min={-100}
                      max={100}
                      step={1}
                      onChange={(val) => handleGradeChange({ contrast: val })}
                    />
                    <ScrubCapsule
                      label="Highlights"
                      value={cg.highlights ?? 0}
                      defaultValue={0}
                      min={-100}
                      max={100}
                      step={1}
                      hasTicks
                      onChange={(val) => handleGradeChange({ highlights: val })}
                    />
                    <ScrubCapsule
                      label="Shadows"
                      value={cg.shadows ?? 0}
                      defaultValue={0}
                      min={-100}
                      max={100}
                      step={1}
                      onChange={(val) => handleGradeChange({ shadows: val })}
                    />
                    <ScrubCapsule
                      label="Gamma"
                      value={cg.gamma ?? 1.0}
                      defaultValue={1.0}
                      min={0.2}
                      max={3.0}
                      step={0.05}
                      decimals={2}
                      onChange={(val) => handleGradeChange({ gamma: val })}
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <span className="text-xs font-semibold text-slate-300">Color</span>
                  <div className="space-y-2">
                    <ScrubCapsule
                      label="Temperature"
                      value={cg.temperature ?? 0}
                      defaultValue={0}
                      min={-100}
                      max={100}
                      step={1}
                      onChange={(val) => handleGradeChange({ temperature: val })}
                    />
                    <ScrubCapsule
                      label="Tint"
                      value={cg.tint ?? 0}
                      defaultValue={0}
                      min={-100}
                      max={100}
                      step={1}
                      onChange={(val) => handleGradeChange({ tint: val })}
                    />
                    <ScrubCapsule
                      label="Saturation"
                      value={cg.saturation ?? 0}
                      defaultValue={0}
                      min={-100}
                      max={100}
                      step={1}
                      onChange={(val) => handleGradeChange({ saturation: val })}
                    />
                    <ScrubCapsule
                      label="Vibrance"
                      value={cg.vibrance ?? 0}
                      defaultValue={0}
                      min={-100}
                      max={100}
                      step={1}
                      onChange={(val) => handleGradeChange({ vibrance: val })}
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Submode 2: Wheels */}
            {colorSubmode === "wheels" && (
              <div className="space-y-3">
                <ColorWheels
                  lift={cg.lift || { x: 0, y: 0, luma: 0 }}
                  gamma={cg.gammaWheel || { x: 0, y: 0, luma: 0 }}
                  gain={cg.gain || { x: 0, y: 0, luma: 0 }}
                  onChange={(wheel, val) => {
                    if (wheel === "lift") handleGradeChange({ lift: val });
                    else if (wheel === "gamma") handleGradeChange({ gammaWheel: val });
                    else if (wheel === "gain") handleGradeChange({ gain: val });
                  }}
                  onResetAll={() => {
                    handleGradeChange({
                      lift: { x: 0, y: 0, luma: 0 },
                      gammaWheel: { x: 0, y: 0, luma: 0 },
                      gain: { x: 0, y: 0, luma: 0 },
                    });
                  }}
                />
              </div>
            )}

            {/* Submode 3: Curves */}
            {colorSubmode === "curves" && (
              <div className="space-y-3">
                <ColorCurves
                  curves={cg.curves}
                  onChange={(curves) => handleGradeChange({ curves })}
                />
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
