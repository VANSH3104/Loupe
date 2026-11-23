import { useState } from "react";
import {
  Palette,
  RotateCcw,
  Sparkles,
  Sun,
  Contrast as ContrastIcon,
  Sliders,
  Check,
} from "lucide-react";
import type { TimelineClip } from "@/types/editor";

export interface ColorGradeState {
  presetName: string;
  temperature: number; // -100 to +100
  tint: number;        // -100 to +100
  exposure: number;    // -5 to +5
  contrast: number;    // -100 to +100
  saturation: number;  // 0 to 200
  liftColor: string;   // Hex / RGB for shadows
  gammaColor: string;  // Hex for midtones
  gainColor: string;   // Hex for highlights
  lutName: string;
  lutIntensity: number; // 0 to 100
}

export const DEFAULT_COLOR_GRADE: ColorGradeState = {
  presetName: "Natural Rec.709",
  temperature: 0,
  tint: 0,
  exposure: 0,
  contrast: 0,
  saturation: 100,
  liftColor: "#000000",
  gammaColor: "#808080",
  gainColor: "#ffffff",
  lutName: "None",
  lutIntensity: 100,
};

interface ColorPanelProps {
  selectedClip: TimelineClip | null;
  onUpdateColorGrade: (grade: ColorGradeState) => void;
}

export function ColorPanel({ selectedClip, onUpdateColorGrade }: ColorPanelProps) {
  const [activePreset, setActivePreset] = useState<string>("Natural Rec.709");
  const [grade, setGrade] = useState<ColorGradeState>(DEFAULT_COLOR_GRADE);

  const presets = [
    {
      id: "teal_orange",
      name: "Teal & Orange",
      desc: "Hollywood blockbuster warm skin tones with teal shadows",
      grade: {
        presetName: "Teal & Orange",
        temperature: 15,
        tint: -4,
        exposure: 0.1,
        contrast: 20,
        saturation: 120,
        liftColor: "#0d2b38",
        gammaColor: "#808080",
        gainColor: "#ffecd1",
        lutName: "Hollywood_Teal_Orange.cube",
        lutIntensity: 90,
      },
    },
    {
      id: "moody_noir",
      name: "Moody Film Noir",
      desc: "Crushed blacks, high contrast silver monochrome",
      grade: {
        presetName: "Moody Film Noir",
        temperature: -8,
        tint: 0,
        exposure: -0.3,
        contrast: 35,
        saturation: 40,
        liftColor: "#050810",
        gammaColor: "#656a75",
        gainColor: "#e0e5ed",
        lutName: "Moody_Noir.cube",
        lutIntensity: 100,
      },
    },
    {
      id: "golden_vlog",
      name: "Golden Hour Vlog",
      desc: "Sun-drenched warmth, soft highlights and vibrant saturation",
      grade: {
        presetName: "Golden Hour Vlog",
        temperature: 24,
        tint: 6,
        exposure: 0.2,
        contrast: 12,
        saturation: 115,
        liftColor: "#140e08",
        gammaColor: "#917e6a",
        gainColor: "#fff2d6",
        lutName: "Golden_Vlog.cube",
        lutIntensity: 85,
      },
    },
    {
      id: "cyberpunk",
      name: "Cyberpunk Neon",
      desc: "Deep purple-cyan shadows with glowing magenta highlights",
      grade: {
        presetName: "Cyberpunk Neon",
        temperature: -20,
        tint: 28,
        exposure: 0.0,
        contrast: 28,
        saturation: 135,
        liftColor: "#100524",
        gammaColor: "#52758a",
        gainColor: "#ffd6f5",
        lutName: "Cyberpunk_Neon.cube",
        lutIntensity: 95,
      },
    },
  ];

  const handleApplyPreset = (p: typeof presets[0]) => {
    setActivePreset(p.name);
    setGrade(p.grade);
    onUpdateColorGrade(p.grade);
  };

  const handleChange = (key: keyof ColorGradeState, value: any) => {
    const updated = { ...grade, [key]: value, presetName: "Custom Grade" };
    setActivePreset("Custom Grade");
    setGrade(updated);
    onUpdateColorGrade(updated);
  };

  const handleReset = () => {
    setActivePreset("Natural Rec.709");
    setGrade(DEFAULT_COLOR_GRADE);
    onUpdateColorGrade(DEFAULT_COLOR_GRADE);
  };

  return (
    <div className="h-full w-full flex flex-col bg-[#0c0d14] text-slate-300 font-sans select-none overflow-hidden">
      {/* Header */}
      <div className="h-10 px-3.5 border-b border-[#181a24] flex items-center justify-between shrink-0 bg-[#090a10]">
        <div className="flex items-center gap-2">
          <Palette className="w-4 h-4 text-purple-400" />
          <span className="font-semibold text-xs text-slate-100 tracking-tight">Color Grading</span>
        </div>
        <button
          onClick={handleReset}
          className="flex items-center gap-1 text-[10px] text-slate-400 hover:text-white bg-white/[0.04] hover:bg-white/[0.08] px-2 py-0.5 rounded transition cursor-pointer"
          title="Reset All Adjustments"
        >
          <RotateCcw className="w-3 h-3" />
          <span>Reset</span>
        </button>
      </div>

      {/* Target Clip Banner */}
      <div className="px-3 py-1.5 bg-[#12141e] border-b border-[#1b1e2c] flex items-center justify-between text-[10.5px]">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
          <span className="text-slate-400">Target:</span>
          <span className="text-slate-200 font-medium truncate max-w-[150px]">
            {selectedClip ? selectedClip.name : "Base Sequence (All Visuals)"}
          </span>
        </div>
        <span className="font-mono text-[9px] text-purple-300 bg-purple-950/60 px-1.5 py-0.5 rounded border border-purple-500/20">
          Rec.709
        </span>
      </div>

      {/* Main Controls Scroll Area */}
      <div className="flex-1 overflow-y-auto p-3 space-y-4 scrollbar-thin">
        {/* Section 1: Cinematic Presets */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-200">
            <span className="flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              <span>Cinematic Looks & LUTs</span>
            </span>
            <span className="text-[10px] text-slate-500 font-normal">1-Click</span>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            {presets.map((p) => {
              const isSelected = activePreset === p.name;
              return (
                <button
                  key={p.id}
                  onClick={() => handleApplyPreset(p)}
                  className={`p-2 rounded-lg text-left transition cursor-pointer flex flex-col justify-between border ${
                    isSelected
                      ? "bg-purple-950/40 border-purple-500/60 shadow-xs"
                      : "bg-[#141622] hover:bg-[#1a1e30] border-white/5"
                  }`}
                >
                  <div className="flex items-center justify-between w-full">
                    <span className="text-xs font-medium text-slate-100">{p.name}</span>
                    {isSelected && <Check className="w-3 h-3 text-purple-400" />}
                  </div>
                  <span className="text-[9.5px] text-slate-400 mt-1 line-clamp-2 leading-tight">
                    {p.desc}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Section 2: 3-Way Color Wheels (Lift, Gamma, Gain) */}
        <div className="space-y-2.5 pt-2 border-t border-white/[0.06]">
          <div className="text-xs font-semibold text-slate-200 flex items-center justify-between">
            <span className="flex items-center gap-1.5">
              <Sliders className="w-3.5 h-3.5 text-indigo-400" />
              <span>3-Way Color Wheels</span>
            </span>
            <span className="text-[9.5px] font-mono text-slate-400">FilmCraft Engine</span>
          </div>

          <div className="grid grid-cols-3 gap-2">
            {/* Lift (Shadows) */}
            <div className="flex flex-col items-center p-2 rounded-lg bg-[#12141e] border border-white/5 space-y-1.5">
              <span className="text-[10px] font-semibold text-slate-300">Lift (Shadows)</span>
              <input
                type="color"
                value={grade.liftColor}
                onChange={(e) => handleChange("liftColor", e.target.value)}
                className="w-10 h-10 rounded-full border border-white/20 cursor-pointer bg-transparent"
                title="Shadows Tint"
              />
              <span className="text-[9px] font-mono text-slate-500 uppercase">{grade.liftColor}</span>
            </div>

            {/* Gamma (Midtones) */}
            <div className="flex flex-col items-center p-2 rounded-lg bg-[#12141e] border border-white/5 space-y-1.5">
              <span className="text-[10px] font-semibold text-slate-300">Gamma (Mids)</span>
              <input
                type="color"
                value={grade.gammaColor}
                onChange={(e) => handleChange("gammaColor", e.target.value)}
                className="w-10 h-10 rounded-full border border-white/20 cursor-pointer bg-transparent"
                title="Midtones Tint"
              />
              <span className="text-[9px] font-mono text-slate-500 uppercase">{grade.gammaColor}</span>
            </div>

            {/* Gain (Highlights) */}
            <div className="flex flex-col items-center p-2 rounded-lg bg-[#12141e] border border-white/5 space-y-1.5">
              <span className="text-[10px] font-semibold text-slate-300">Gain (Highs)</span>
              <input
                type="color"
                value={grade.gainColor}
                onChange={(e) => handleChange("gainColor", e.target.value)}
                className="w-10 h-10 rounded-full border border-white/20 cursor-pointer bg-transparent"
                title="Highlights Tint"
              />
              <span className="text-[9px] font-mono text-slate-500 uppercase">{grade.gainColor}</span>
            </div>
          </div>
        </div>

        {/* Section 3: Basic Tone & Exposure Sliders */}
        <div className="space-y-3 pt-2 border-t border-white/[0.06]">
          <div className="text-xs font-semibold text-slate-200">Basic Tone & White Balance</div>

          {/* Temperature */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-400">Temperature</span>
              <span className="font-mono text-slate-300">{grade.temperature > 0 ? `+${grade.temperature}` : grade.temperature}</span>
            </div>
            <input
              type="range"
              min="-100"
              max="100"
              value={grade.temperature}
              onChange={(e) => handleChange("temperature", parseFloat(e.target.value))}
              className="w-full accent-amber-500 h-1.5 bg-[#1b1f30] rounded-lg cursor-pointer"
            />
          </div>

          {/* Contrast */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-400 flex items-center gap-1">
                <ContrastIcon className="w-3 h-3 text-slate-400" />
                <span>Contrast</span>
              </span>
              <span className="font-mono text-slate-300">{grade.contrast > 0 ? `+${grade.contrast}` : grade.contrast}</span>
            </div>
            <input
              type="range"
              min="-100"
              max="100"
              value={grade.contrast}
              onChange={(e) => handleChange("contrast", parseFloat(e.target.value))}
              className="w-full accent-indigo-500 h-1.5 bg-[#1b1f30] rounded-lg cursor-pointer"
            />
          </div>

          {/* Saturation */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-400">Saturation</span>
              <span className="font-mono text-slate-300">{grade.saturation}%</span>
            </div>
            <input
              type="range"
              min="0"
              max="200"
              value={grade.saturation}
              onChange={(e) => handleChange("saturation", parseFloat(e.target.value))}
              className="w-full accent-purple-500 h-1.5 bg-[#1b1f30] rounded-lg cursor-pointer"
            />
          </div>

          {/* Exposure */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-400 flex items-center gap-1">
                <Sun className="w-3 h-3 text-slate-400" />
                <span>Exposure</span>
              </span>
              <span className="font-mono text-slate-300">{grade.exposure.toFixed(1)} EV</span>
            </div>
            <input
              type="range"
              min="-2.0"
              max="2.0"
              step="0.1"
              value={grade.exposure}
              onChange={(e) => handleChange("exposure", parseFloat(e.target.value))}
              className="w-full accent-amber-400 h-1.5 bg-[#1b1f30] rounded-lg cursor-pointer"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
