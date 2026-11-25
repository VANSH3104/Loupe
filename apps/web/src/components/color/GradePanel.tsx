import React, { useState, useRef } from "react";
import {
  SlidersHorizontal,
  ChevronRight,
  ChevronDown,
  Check,
  ExternalLink,
  Sparkles,
  Columns,
  Activity,
  ClipboardCopy,
  ClipboardPaste,
  RotateCcw,
  Plus,
} from "lucide-react";
import { ColorWheels } from "./ColorWheels";
import { ColorCurves } from "./ColorCurves";
import { ColorCapsule } from "./ColorCapsule";
import { VideoScopes } from "./VideoScopes";
import type { ClipColorGrade, ColorWheelValue, TimelineClip } from "@/types/editor";
import { toast } from "sonner";

interface GradePanelProps {
  grade: ClipColorGrade;
  onChangeGrade: (updated: Partial<ClipColorGrade>) => void;
  onCommit: () => void;
  onNavigateToLuts?: () => void;
  selectedClip?: TimelineClip | null;
}

interface LookPreset {
  id: string;
  name: string;
  category: "Cinematic" | "Film" | "Creative" | "Vintage";
  grade: Partial<ClipColorGrade>;
  previewFilterCss: string;
  fallbackThumbnail: string;
}

const LOOK_PRESETS: LookPreset[] = [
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
      temperature: 8,
      tint: 4,
      saturation: -12,
      vibrance: 5,
      lift: { x: 0.04, y: 0.02, luma: 0.06 },
      gamma: { x: 0.02, y: 0.02, luma: 0.02 },
      gain: { x: 0.06, y: -0.02, luma: 0.04 },
    },
    previewFilterCss: "contrast(90%) brightness(105%) saturate(88%) sepia(18%)",
    fallbackThumbnail: "https://images.unsplash.com/photo-1518495973542-4542c06a5843?auto=format&fit=crop&w=260&q=80",
  },
  {
    id: "technicolor",
    name: "Technicolor",
    category: "Creative",
    grade: {
      presetName: "Technicolor",
      exposure: 0.0,
      contrast: 32,
      highlights: 5,
      shadows: -8,
      temperature: -2,
      tint: 6,
      saturation: 45,
      vibrance: 30,
      lift: { x: -0.06, y: 0.04, luma: -0.04 },
      gamma: { x: 0.04, y: -0.02, luma: 0.03 },
      gain: { x: 0.14, y: -0.06, luma: 0.16 },
    },
    previewFilterCss: "contrast(132%) saturate(145%) brightness(102%)",
    fallbackThumbnail: "https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=260&q=80",
  },
  {
    id: "newsreel",
    name: "Newsreel",
    category: "Film",
    grade: {
      presetName: "Newsreel",
      exposure: 0.1,
      contrast: 42,
      highlights: 12,
      shadows: -14,
      temperature: 0,
      tint: 0,
      saturation: -100,
      vibrance: -100,
      lift: { x: 0, y: 0, luma: -0.06 },
      gamma: { x: 0, y: 0, luma: 0 },
      gain: { x: 0, y: 0, luma: 0.12 },
    },
    previewFilterCss: "grayscale(100%) contrast(140%) brightness(106%)",
    fallbackThumbnail: "https://images.unsplash.com/photo-1488161628813-04466f872be2?auto=format&fit=crop&w=260&q=80",
  },
  {
    id: "teal_orange",
    name: "Teal & Orange",
    category: "Cinematic",
    grade: {
      presetName: "Teal & Orange",
      exposure: -0.1,
      contrast: 35,
      highlights: -18,
      shadows: 14,
      temperature: 14,
      tint: -3,
      saturation: 30,
      vibrance: 22,
      lift: { x: -0.12, y: 0.08, luma: -0.04 },
      gamma: { x: 0.04, y: -0.02, luma: 0.03 },
      gain: { x: 0.16, y: -0.08, luma: 0.18 },
    },
    previewFilterCss: "contrast(135%) saturate(130%) hue-rotate(-5deg)",
    fallbackThumbnail: "https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?auto=format&fit=crop&w=260&q=80",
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
      temperature: 24,
      tint: 4,
      saturation: 32,
      vibrance: 25,
      lift: { x: 0.04, y: -0.02, luma: 0.02 },
      gamma: { x: 0.08, y: -0.04, luma: 0.05 },
      gain: { x: 0.18, y: -0.06, luma: 0.14 },
    },
    previewFilterCss: "contrast(120%) saturate(130%) sepia(25%) brightness(108%)",
    fallbackThumbnail: "https://images.unsplash.com/photo-1470252649378-9c29740c9fa8?auto=format&fit=crop&w=260&q=80",
  },
  {
    id: "moody_noir",
    name: "Moody Noir",
    category: "Film",
    grade: {
      presetName: "Moody Noir",
      exposure: -0.3,
      contrast: 38,
      highlights: -28,
      shadows: 6,
      temperature: -12,
      tint: -2,
      saturation: -18,
      vibrance: 8,
      lift: { x: -0.08, y: 0.06, luma: -0.08 },
      gamma: { x: -0.02, y: 0.02, luma: -0.02 },
      gain: { x: -0.04, y: 0.08, luma: 0.06 },
    },
    previewFilterCss: "contrast(138%) saturate(80%) brightness(85%) hue-rotate(180deg)",
    fallbackThumbnail: "https://images.unsplash.com/photo-1448375240586-882707db888b?auto=format&fit=crop&w=260&q=80",
  },
];

export function GradePanel({
  grade,
  onChangeGrade,
  onCommit,
  onNavigateToLuts,
  selectedClip,
}: GradePanelProps) {
  // 3-way Submode Switcher matching Screenshot 1, 2, 3: Adjust / Wheels / Curves
  const [submode, setSubmode] = useState<"adjust" | "wheels" | "curves">("adjust");
  const [showScopes, setShowScopes] = useState<boolean>(false);
  const [isSplitCompare, setIsSplitCompare] = useState<boolean>(false);
  const [copiedGrade, setCopiedGrade] = useState<ClipColorGrade | null>(null);

  const carouselRef = useRef<HTMLDivElement | null>(null);
  const importFileRef = useRef<HTMLInputElement | null>(null);

  // Safe wheel defaults
  const lift: ColorWheelValue = grade.lift || { x: 0, y: 0, luma: grade.liftLuma || 0 };
  const gamma: ColorWheelValue = grade.gamma || (grade as any).gammaWheel || { x: 0, y: 0, luma: grade.gammaLuma || 0 };
  const gain: ColorWheelValue = grade.gain || { x: 0, y: 0, luma: grade.gainLuma || 0 };

  const handleApplyLook = (preset: LookPreset) => {
    onChangeGrade({
      ...preset.grade,
      presetName: preset.name,
      lutName: preset.grade.lutName || preset.name,
      enabled: true,
    });
    onCommit();
    toast.success(`Applied Look: ${preset.name}`);
  };

  const handleCopyGrade = () => {
    setCopiedGrade(grade);
    toast.success("Color grade copied to clipboard");
  };

  const handlePasteGrade = () => {
    if (!copiedGrade) {
      toast.error("No color grade copied yet");
      return;
    }
    onChangeGrade({ ...copiedGrade });
    onCommit();
    toast.success("Color grade pasted");
  };

  const handleResetAll = () => {
    onChangeGrade({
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
      vibrance: 0,
      gamma: 1.0,
      lift: { x: 0, y: 0, luma: 0 },
      gammaWheel: { x: 0, y: 0, luma: 0 },
      gain: { x: 0, y: 0, luma: 0 },
      curves: undefined,
      lutName: "None",
      lutIntensity: 100,
    });
    onCommit();
    toast.success("Reset color grade");
  };

  const handleImportCube = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const text = event.target?.result as string;
      if (text) {
        const name = file.name.replace(/\.cube$/i, "");
        onChangeGrade({
          presetName: name,
          lutName: name,
          lutCategory: "custom",
          lutCubeData: text,
          lutIntensity: 100,
          enabled: true,
        });
        onCommit();
        toast.success(`Imported and applied LUT: ${name}`);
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
      toast.info(next ? "Split comparison enabled (Left: Original | Right: Graded)" : "Split view disabled");
      return next;
    });
  };

  return (
    <div className="flex-1 flex flex-col gap-3 p-3 overflow-y-auto scrollbar-thin select-none bg-[#101116] text-zinc-200">
      {/* Hidden file picker for .cube LUT import */}
      <input
        ref={importFileRef}
        type="file"
        accept=".cube"
        onChange={handleImportCube}
        className="hidden"
      />

      {/* 1. TOP QUICK ACTION BAR matching Screenshot 5 */}
      <div className="flex items-center justify-between bg-[#15161e] p-1 rounded-xl border border-[#232532]">
        <div className="flex items-center gap-1">
          {/* Split Screen Comparison */}
          <button
            type="button"
            onClick={toggleSplitCompare}
            className={`p-2 rounded-lg transition cursor-pointer ${
              isSplitCompare
                ? "bg-zinc-700 text-white shadow-xs"
                : "text-zinc-400 hover:text-white hover:bg-[#1f202b]"
            }`}
            title="Split Comparison [|]"
          >
            <Columns className="w-4 h-4" />
          </button>

          {/* Scopes Visualizer Toggle */}
          <button
            type="button"
            onClick={() => setShowScopes((prev) => !prev)}
            className={`p-2 rounded-lg transition cursor-pointer ${
              showScopes
                ? "bg-zinc-700 text-white shadow-xs"
                : "text-zinc-400 hover:text-white hover:bg-[#1f202b]"
            }`}
            title="Toggle Video Scopes (Waveform / Parade / Vector / Histogram)"
          >
            <Activity className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-1">
          {/* Copy Grade */}
          <button
            type="button"
            onClick={handleCopyGrade}
            className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-[#1f202b] transition cursor-pointer"
            title="Copy Grade"
          >
            <ClipboardCopy className="w-4 h-4" />
          </button>

          {/* Paste Grade */}
          <button
            type="button"
            onClick={handlePasteGrade}
            className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-[#1f202b] transition cursor-pointer"
            title="Paste Grade"
          >
            <ClipboardPaste className="w-4 h-4" />
          </button>

          {/* Reset Grade */}
          <button
            type="button"
            onClick={handleResetAll}
            className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-[#1f202b] transition cursor-pointer"
            title="Reset All Adjustments"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* 2. REAL-TIME VIDEO SCOPES DISPLAY (When toggled on) matching Screenshot 5 */}
      {showScopes && (
        <VideoScopes grade={grade} clipName={selectedClip?.name} />
      )}

      {/* 3. LOOKS FILMSTRIP CAROUSEL WITH REAL CLIP PREVIEW matching Screenshot 4 */}
      <div className="flex flex-col gap-2 shrink-0">
        <div className="flex items-center justify-between px-0.5">
          <span className="text-xs font-semibold text-zinc-300 tracking-tight">Looks</span>
          {onNavigateToLuts && (
            <button
              type="button"
              onClick={onNavigateToLuts}
              className="flex items-center gap-1 text-[10px] font-medium text-zinc-400 hover:text-zinc-200 transition cursor-pointer"
            >
              <span>Library</span>
              <ExternalLink className="w-2.5 h-2.5" />
            </button>
          )}
        </div>

        <div
          ref={carouselRef}
          className="flex items-center gap-2.5 overflow-x-auto scrollbar-none py-1 scroll-smooth"
        >
          {LOOK_PRESETS.map((look) => {
            const isSelected = grade.presetName === look.name;
            return (
              <button
                key={look.id}
                type="button"
                onClick={() => handleApplyLook(look)}
                className={`flex flex-col items-center shrink-0 cursor-pointer group transition ${
                  isSelected ? "scale-102" : "opacity-80 hover:opacity-100"
                }`}
                title={`Apply ${look.name}`}
              >
                {/* 16:9 Thumbnail showing user clip with look applied */}
                <div
                  className={`w-22 h-13 rounded-lg overflow-hidden border relative bg-[#090a0f] transition ${
                    isSelected
                      ? "border-zinc-300 ring-2 ring-zinc-500/50 shadow-md"
                      : "border-[#252733] group-hover:border-zinc-400"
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

          {/* + Import Card matching Screenshot 4 */}
          <button
            type="button"
            onClick={() => importFileRef.current?.click()}
            className="flex flex-col items-center shrink-0 cursor-pointer group transition opacity-80 hover:opacity-100"
            title="Import .cube 3D LUT"
          >
            <div className="w-22 h-13 rounded-lg border border-[#252733] group-hover:border-zinc-400 bg-[#14151c] flex items-center justify-center text-zinc-400 group-hover:text-white transition">
              <Plus className="w-5 h-5 stroke-[1.5]" />
            </div>
            <span className="text-[10px] mt-1.5 text-zinc-400 group-hover:text-white font-medium">
              Import
            </span>
          </button>
        </div>
      </div>

      {/* 4. 3-WAY SUBMODE SWITCHER: [ Adjust ] [ Wheels ] [ Curves ] matching Screenshots 1, 2, 3 */}
      <div className="p-1 bg-[#13141b] rounded-xl border border-[#21232e] flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={() => setSubmode("adjust")}
          className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold transition cursor-pointer text-center ${
            submode === "adjust"
              ? "bg-[#252836] text-white shadow-xs border border-white/10"
              : "text-zinc-400 hover:text-white"
          }`}
        >
          Adjust
        </button>
        <button
          type="button"
          onClick={() => setSubmode("wheels")}
          className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold transition cursor-pointer text-center ${
            submode === "wheels"
              ? "bg-[#252836] text-white shadow-xs border border-white/10"
              : "text-zinc-400 hover:text-white"
          }`}
        >
          Wheels
        </button>
        <button
          type="button"
          onClick={() => setSubmode("curves")}
          className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold transition cursor-pointer text-center ${
            submode === "curves"
              ? "bg-[#252836] text-white shadow-xs border border-white/10"
              : "text-zinc-400 hover:text-white"
          }`}
        >
          Curves
        </button>
      </div>

      {/* 5. SUBMODE 1: ADJUST (Tactile Split-Capsule Controls) matching Screenshot 1 */}
      {submode === "adjust" && (
        <div className="flex flex-col gap-4">
          {/* Section: Light */}
          <div className="flex flex-col gap-2">
            <span className="text-xs font-semibold text-zinc-300">Light</span>
            <div className="flex flex-col gap-1.5">
              <ColorCapsule
                label="Exposure"
                value={grade.exposure ?? 0}
                defaultValue={0}
                min={-5}
                max={5}
                step={0.05}
                decimals={2}
                onChange={(val) => onChangeGrade({ exposure: val })}
                onCommit={onCommit}
              />
              <ColorCapsule
                label="Brightness"
                value={grade.brightness ?? 0}
                defaultValue={0}
                min={-100}
                max={100}
                step={1}
                onChange={(val) => onChangeGrade({ brightness: val })}
                onCommit={onCommit}
              />
              <ColorCapsule
                label="Contrast"
                value={grade.contrast ?? 0}
                defaultValue={0}
                min={-100}
                max={100}
                step={1}
                onChange={(val) => onChangeGrade({ contrast: val })}
                onCommit={onCommit}
              />
              <ColorCapsule
                label="Highlights"
                value={grade.highlights ?? 0}
                defaultValue={0}
                min={-100}
                max={100}
                step={1}
                onChange={(val) => onChangeGrade({ highlights: val })}
                onCommit={onCommit}
              />
              <ColorCapsule
                label="Shadows"
                value={grade.shadows ?? 0}
                defaultValue={0}
                min={-100}
                max={100}
                step={1}
                onChange={(val) => onChangeGrade({ shadows: val })}
                onCommit={onCommit}
              />
              <ColorCapsule
                label="Gamma"
                value={typeof grade.gamma === "number" ? grade.gamma : 1.0}
                defaultValue={1.0}
                min={0.2}
                max={3.0}
                step={0.05}
                decimals={2}
                onChange={(val) => onChangeGrade({ gamma: val })}
                onCommit={onCommit}
              />
            </div>
          </div>

          {/* Section: Color */}
          <div className="flex flex-col gap-2">
            <span className="text-xs font-semibold text-zinc-300">Color</span>
            <div className="flex flex-col gap-1.5">
              <ColorCapsule
                label="Temperature"
                value={grade.temperature ?? 0}
                defaultValue={0}
                min={-100}
                max={100}
                step={1}
                onChange={(val) => onChangeGrade({ temperature: val })}
                onCommit={onCommit}
              />
              <ColorCapsule
                label="Tint"
                value={grade.tint ?? 0}
                defaultValue={0}
                min={-100}
                max={100}
                step={1}
                onChange={(val) => onChangeGrade({ tint: val })}
                onCommit={onCommit}
              />
              <ColorCapsule
                label="Saturation"
                value={grade.saturation ?? 0}
                defaultValue={0}
                min={-100}
                max={100}
                step={1}
                onChange={(val) => onChangeGrade({ saturation: val })}
                onCommit={onCommit}
              />
              <ColorCapsule
                label="Vibrance"
                value={grade.vibrance ?? 0}
                defaultValue={0}
                min={-100}
                max={100}
                step={1}
                onChange={(val) => onChangeGrade({ vibrance: val })}
                onCommit={onCommit}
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
            onChangeLift={(val) => onChangeGrade({ lift: val })}
            onChangeGamma={(val) => onChangeGrade({ gamma: val, gammaWheel: val })}
            onChangeGain={(val) => onChangeGrade({ gain: val })}
            onCommit={onCommit}
          />
        </div>
      )}

      {/* 7. SUBMODE 3: CURVES (By Tone & By Color) matching Screenshots 2 & 3 */}
      {submode === "curves" && (
        <div className="space-y-3">
          <ColorCurves
            curves={grade.curves}
            onChangeCurve={(channel, points) => {
              onChangeGrade({
                curves: {
                  ...(grade.curves || {}),
                  [channel]: points,
                },
              });
            }}
            onCommit={onCommit}
          />
        </div>
      )}
    </div>
  );
}
