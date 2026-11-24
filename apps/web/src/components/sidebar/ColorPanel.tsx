import { useState, useRef, useCallback, useEffect } from "react";
import {
  Palette,
  RotateCcw,
  Sparkles,
  Sun,
  Contrast as ContrastIcon,
  Sliders,
  Check,
  Disc,
  FolderDown,
  Download,
  Search,
  Upload,
  Layers,
  Wand2,
  Trash2,
  SlidersHorizontal,
} from "lucide-react";
import type { TimelineClip } from "@/types/editor";
import {
  BUILTIN_LUTS,
  getStoredProjectLuts,
  saveProjectLut,
  deleteProjectLut,
  generateCubeLut,
  downloadCubeFile,
  type LutItem,
} from "@/lib/lut-generator";

export interface ColorGradeState {
  presetName: string;
  temperature: number; // -100 to +100
  tint: number;        // -100 to +100
  exposure: number;    // -5 to +5
  contrast: number;    // -100 to +100
  saturation: number;  // 0 to 200
  liftColor: string;   // Hex for shadows
  gammaColor: string;  // Hex for midtones
  gainColor: string;   // Hex for highlights
  liftLuma: number;    // -100 to +100
  gammaLuma: number;   // -100 to +100
  gainLuma: number;    // -100 to +100
  lutName: string;
  lutIntensity: number; // 0 to 200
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
  liftLuma: 0,
  gammaLuma: 0,
  gainLuma: 0,
  lutName: "None",
  lutIntensity: 100,
};

function hslToHex(h: number, s: number, l: number): string {
  l = Math.max(0, Math.min(1, l));
  s = Math.max(0, Math.min(1, s));
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0, g = 0, b = 0;
  if (0 <= h && h < 60) { r = c; g = x; b = 0; }
  else if (60 <= h && h < 120) { r = x; g = c; b = 0; }
  else if (120 <= h && h < 180) { r = 0; g = c; b = x; }
  else if (180 <= h && h < 240) { r = 0; g = x; b = c; }
  else if (240 <= h && h < 300) { r = x; g = 0; b = c; }
  else if (300 <= h && h < 360) { r = c; g = 0; b = x; }
  const toHex = (n: number) => Math.round((n + m) * 255).toString(16).padStart(2, "0");
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function hexToPuckPosition(hex: string): { x: number; y: number } {
  if (!hex || hex === "#000000" || hex === "#808080" || hex === "#ffffff") {
    return { x: 0, y: 0 };
  }
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return { x: 0, y: 0 };
  const r = parseInt(clean.substring(0, 2), 16) / 255;
  const g = parseInt(clean.substring(2, 4), 16) / 255;
  const b = parseInt(clean.substring(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d === 0) return { x: 0, y: 0 };
  let h = 0;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  h = Math.round(h * 60);
  if (h < 0) h += 360;
  const s = max === 0 ? 0 : d / max;
  const rad = (h * Math.PI) / 180;
  return {
    x: Math.cos(rad) * s,
    y: Math.sin(rad) * s,
  };
}

interface InteractiveWheelProps {
  title: string;
  subtitle: string;
  color: string;
  luma: number;
  baseLightness: number;
  onColorChange: (color: string) => void;
  onLumaChange: (luma: number) => void;
  onCommit: () => void;
}

function InteractiveWheel({
  title,
  subtitle,
  color,
  luma,
  baseLightness,
  onColorChange,
  onLumaChange,
  onCommit,
}: InteractiveWheelProps) {
  const wheelRef = useRef<HTMLDivElement | null>(null);
  const [puckPos, setPuckPos] = useState(() => hexToPuckPosition(color));

  useEffect(() => {
    setPuckPos(hexToPuckPosition(color));
  }, [color]);

  const updateFromPointer = useCallback(
    (clientX: number, clientY: number) => {
      if (!wheelRef.current) return;
      const rect = wheelRef.current.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;
      const radius = rect.width / 2;

      let dx = (clientX - centerX) / radius;
      let dy = (clientY - centerY) / radius;
      const dist = Math.hypot(dx, dy);

      if (dist > 1) {
        dx /= dist;
        dy /= dist;
      }

      setPuckPos({ x: dx, y: dy });

      const finalDist = Math.min(1, Math.hypot(dx, dy));
      let angle = (Math.atan2(dy, dx) * 180) / Math.PI;
      if (angle < 0) angle += 360;

      const effectiveLightness = Math.max(0.1, Math.min(0.9, baseLightness + (luma / 100) * 0.25));
      const hex = hslToHex(angle, finalDist, effectiveLightness);
      onColorChange(hex);
    },
    [baseLightness, luma, onColorChange]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    updateFromPointer(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.buttons > 0) {
      updateFromPointer(e.clientX, e.clientY);
    }
  };

  const handlePointerUp = () => {
    onCommit();
  };

  const handleReset = (e: React.MouseEvent) => {
    e.stopPropagation();
    setPuckPos({ x: 0, y: 0 });
    const defaultHex = baseLightness < 0.2 ? "#000000" : baseLightness > 0.8 ? "#ffffff" : "#808080";
    onColorChange(defaultHex);
    onLumaChange(0);
    onCommit();
  };

  const RADIUS_PX = 38;

  return (
    <div className="flex flex-col items-center p-2 rounded-xl bg-[#12141e]/90 border border-[#1e2234] select-none hover:border-indigo-500/30 transition shadow-sm">
      <div className="w-full flex items-center justify-between px-1 mb-1.5">
        <div className="flex flex-col">
          <span className="text-[11px] font-semibold text-slate-200 tracking-tight leading-none">{title}</span>
          <span className="text-[8.5px] font-mono text-slate-500 uppercase">{subtitle}</span>
        </div>
        <button
          type="button"
          onClick={handleReset}
          className="p-1 rounded hover:bg-white/10 text-slate-500 hover:text-slate-200 transition cursor-pointer"
          title="Reset to center (double-click wheel)"
        >
          <RotateCcw className="w-2.5 h-2.5" />
        </button>
      </div>

      {/* Circular Chromatic Color Disc */}
      <div
        ref={wheelRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onDoubleClick={handleReset}
        style={{
          width: `${RADIUS_PX * 2}px`,
          height: `${RADIUS_PX * 2}px`,
          background: `radial-gradient(circle at center, #808080 0%, transparent 75%), conic-gradient(from 0deg, #ff0000, #ffff00, #00ff00, #00ffff, #0000ff, #ff00ff, #ff0000)`,
        }}
        className="relative rounded-full border border-white/20 shadow-inner cursor-crosshair touch-none overflow-visible group"
      >
        <div className="absolute inset-x-0 top-1/2 -translate-y-px h-px bg-white/20 pointer-events-none" />
        <div className="absolute inset-y-0 left-1/2 -translate-x-px w-px bg-white/20 pointer-events-none" />
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-2 h-2 rounded-full border border-white/40 pointer-events-none" />

        {/* 2D Draggable Puck Reticle */}
        <div
          style={{
            transform: `translate(${puckPos.x * (RADIUS_PX - 5)}px, ${puckPos.y * (RADIUS_PX - 5)}px)`,
            backgroundColor: color,
          }}
          className="absolute top-1/2 left-1/2 -ml-2 -mt-2 w-4 h-4 rounded-full border-2 border-white shadow-[0_0_8px_rgba(0,0,0,0.8)] pointer-events-none transition-transform duration-75"
        />
      </div>

      {/* Master Luminance Slider Track Under Wheel */}
      <div className="w-full mt-2.5 space-y-1">
        <div className="flex items-center justify-between text-[9px] font-mono px-0.5">
          <span className="text-slate-400">Y</span>
          <span className="text-slate-300">{luma > 0 ? `+${luma}` : luma}</span>
        </div>
        <input
          type="range"
          min="-100"
          max="100"
          value={luma}
          onChange={(e) => onLumaChange(parseFloat(e.target.value))}
          onMouseUp={onCommit}
          onTouchEnd={onCommit}
          className="w-full accent-indigo-400 h-1 bg-[#1a1d2c] rounded-full cursor-pointer"
        />
      </div>
    </div>
  );
}

interface ColorPanelProps {
  selectedClip: TimelineClip | null;
  onUpdateColorGrade: (grade: ColorGradeState, recordUndo?: boolean) => void;
}

type ColorSubTab = "wheels" | "luts" | "create";

export function ColorPanel({ selectedClip, onUpdateColorGrade }: ColorPanelProps) {
  const [activeSubTab, setActiveSubTab] = useState<ColorSubTab>("wheels");
  const [grade, setGrade] = useState<ColorGradeState>(DEFAULT_COLOR_GRADE);

  // LUT Library State
  const [lutCategory, setLutCategory] = useState<"all" | "creative" | "film" | "camera" | "custom">("all");
  const [lutSearch, setLutSearch] = useState("");
  const [projectLuts, setProjectLuts] = useState<LutItem[]>(() => getStoredProjectLuts());
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Create LUT State
  const [lutTitle, setLutTitle] = useState("My_Cinematic_LUT");
  const [gridSize, setGridSize] = useState<number>(33);
  const [aiPrompt, setAiPrompt] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);

  useEffect(() => {
    if (selectedClip?.colorGrade) {
      setGrade((prev) => ({ ...prev, ...selectedClip.colorGrade }));
    }
  }, [selectedClip]);

  const handleApplyLut = (item: LutItem) => {
    const updated: ColorGradeState = {
      ...grade,
      ...item.grade,
      presetName: item.name,
      lutName: item.filename || `${item.name.replace(/\s+/g, "_")}.cube`,
    };
    setGrade(updated);
    onUpdateColorGrade(updated, true);
  };

  const handleSliderChange = (key: keyof ColorGradeState, value: any) => {
    const updated = { ...grade, [key]: value, presetName: "Custom Grade" };
    setGrade(updated);
    onUpdateColorGrade(updated, false);
  };

  const handleSliderCommit = () => {
    onUpdateColorGrade(grade, true);
  };

  const handleReset = () => {
    setGrade(DEFAULT_COLOR_GRADE);
    onUpdateColorGrade(DEFAULT_COLOR_GRADE, true);
  };

  // Import .cube file from client disk into project LUTs
  const handleImportCubeFile = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const file = files[0];
    const reader = new FileReader();
    reader.onload = (e) => {
      const text = e.target?.result as string;
      if (!text) return;

      const titleMatch = text.match(/TITLE\s+"([^"]+)"/i);
      const name = titleMatch ? titleMatch[1] : file.name.replace(/\.[^/.]+$/, "");

      const newLut: LutItem = {
        id: `lut_${Date.now()}`,
        name,
        category: "custom",
        description: `Imported from ${file.name}`,
        swatch: "from-[#101322] via-[#2d334d] to-[#7c88b0]",
        filename: file.name,
        cubeData: text,
        isCustom: true,
        grade: {
          presetName: name,
          lutName: file.name,
          lutIntensity: 100,
        },
      };

      const updated = saveProjectLut(newLut);
      setProjectLuts(updated);
      handleApplyLut(newLut);
    };
    reader.readAsText(file);
  };

  // Export current grade as .cube file
  const handleExportCube = () => {
    const content = generateCubeLut(lutTitle, grade, gridSize);
    downloadCubeFile(lutTitle, content);
  };

  // Save current grade to Project LUTs
  const handleSaveToProjectLuts = () => {
    const content = generateCubeLut(lutTitle, grade, gridSize);
    const newLut: LutItem = {
      id: `custom_lut_${Date.now()}`,
      name: lutTitle,
      category: "custom",
      description: `Created in Filmcraft (${gridSize}³ grid)`,
      swatch: "from-[#1b172b] via-[#4d3b7a] to-[#c4abfc]",
      filename: `${lutTitle.replace(/\s+/g, "_")}.cube`,
      cubeData: content,
      isCustom: true,
      grade: {
        ...grade,
        presetName: lutTitle,
        lutName: `${lutTitle.replace(/\s+/g, "_")}.cube`,
      },
    };
    const updated = saveProjectLut(newLut);
    setProjectLuts(updated);
    setSaveSuccess(true);
    setTimeout(() => setSaveSuccess(false), 2000);
  };

  // AI Prompt to LUT generation
  const handleAiGenerateLut = () => {
    if (!aiPrompt.trim()) return;
    setIsGenerating(true);

    setTimeout(() => {
      const p = aiPrompt.toLowerCase();
      let generated: Partial<ColorGradeState> = {
        presetName: `AI: ${aiPrompt.slice(0, 24)}...`,
        lutName: `AI_${Date.now()}.cube`,
      };

      if (p.includes("warm") || p.includes("gold") || p.includes("sun") || p.includes("portra")) {
        generated = {
          ...generated,
          temperature: 24,
          tint: 4,
          exposure: 0.1,
          contrast: 18,
          saturation: 115,
          gainColor: "#fff2d6",
          liftColor: "#140e06",
          gainLuma: 4,
        };
      } else if (p.includes("cold") || p.includes("cyber") || p.includes("neon") || p.includes("blue")) {
        generated = {
          ...generated,
          temperature: -22,
          tint: 28,
          exposure: 0.0,
          contrast: 32,
          saturation: 140,
          gainColor: "#ffd6f5",
          liftColor: "#051329",
          gainLuma: 8,
        };
      } else if (p.includes("noir") || p.includes("bw") || p.includes("monochrome") || p.includes("black and white")) {
        generated = {
          ...generated,
          temperature: -5,
          tint: 0,
          exposure: -0.2,
          contrast: 42,
          saturation: 0,
          gainColor: "#e6e9f0",
          liftColor: "#050608",
          liftLuma: -12,
        };
      } else {
        // Universal cinematic blockbuster look
        generated = {
          ...generated,
          temperature: 14,
          tint: -6,
          exposure: 0.1,
          contrast: 24,
          saturation: 122,
          gainColor: "#ffe7ce",
          liftColor: "#08212e",
          liftLuma: -6,
        };
      }

      const updated = { ...grade, ...generated };
      setGrade(updated);
      onUpdateColorGrade(updated, true);
      setLutTitle(`AI_${aiPrompt.slice(0, 16).replace(/[^a-zA-Z0-9]/g, "_")}`);
      setIsGenerating(false);
    }, 450);
  };

  const allLuts = [...BUILTIN_LUTS, ...projectLuts];
  const filteredLuts = allLuts.filter((lut) => {
    const matchesCategory = lutCategory === "all" || lut.category === lutCategory;
    const matchesSearch =
      !lutSearch ||
      lut.name.toLowerCase().includes(lutSearch.toLowerCase()) ||
      lut.description.toLowerCase().includes(lutSearch.toLowerCase());
    return matchesCategory && matchesSearch;
  });

  return (
    <div className="h-full w-full flex flex-col bg-[#0c0d14] text-slate-300 font-sans select-none overflow-hidden">
      {/* Top Header & Reset Button */}
      <div className="h-10 px-3.5 border-b border-[#181a24] flex items-center justify-between shrink-0 bg-[#090a10]">
        <div className="flex items-center gap-2">
          <Palette className="w-4 h-4 text-purple-400" />
          <span className="font-semibold text-xs text-slate-100 tracking-tight">Filmcraft Lumetri Color</span>
        </div>
        <button
          onClick={handleReset}
          className="flex items-center gap-1 text-[10.5px] text-slate-400 hover:text-white bg-white/[0.04] hover:bg-white/[0.08] px-2 py-0.5 rounded transition cursor-pointer active:scale-95"
          title="Reset Color Adjustments"
        >
          <RotateCcw className="w-3 h-3" />
          <span>Reset</span>
        </button>
      </div>

      {/* Target Clip Banner */}
      <div className="px-3 py-1.5 bg-[#12141e] border-b border-[#1b1e2c] flex items-center justify-between text-[10.5px] shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
          <span className="text-slate-400">Target:</span>
          <span className="text-slate-200 font-medium truncate max-w-[150px]">
            {selectedClip ? selectedClip.name : "Base Video (All Tracks)"}
          </span>
        </div>
        <span className="font-mono text-[9px] text-purple-300 bg-purple-950/60 px-1.5 py-0.5 rounded border border-purple-500/20">
          {grade.presetName || "Rec.709"}
        </span>
      </div>

      {/* Native Filmcraft Sub-Navigation Segmented Control */}
      <div className="p-2.5 pb-1 border-b border-white/[0.06] shrink-0 bg-[#0d0e17]">
        <div className="flex items-center bg-[#12141e] p-0.5 rounded-lg border border-[#1e2232] text-[11px]">
          <button
            onClick={() => setActiveSubTab("wheels")}
            className={`flex-1 py-1 rounded-md transition font-medium flex items-center justify-center gap-1.5 cursor-pointer ${
              activeSubTab === "wheels"
                ? "bg-purple-600 text-white shadow-xs"
                : "text-slate-400 hover:text-slate-200 hover:bg-white/[0.04]"
            }`}
          >
            <Disc className="w-3 h-3" />
            <span>Wheels & Tone</span>
          </button>
          <button
            onClick={() => setActiveSubTab("luts")}
            className={`flex-1 py-1 rounded-md transition font-medium flex items-center justify-center gap-1.5 cursor-pointer ${
              activeSubTab === "luts"
                ? "bg-purple-600 text-white shadow-xs"
                : "text-slate-400 hover:text-slate-200 hover:bg-white/[0.04]"
            }`}
          >
            <Layers className="w-3 h-3" />
            <span>LUT Library</span>
          </button>
          <button
            onClick={() => setActiveSubTab("create")}
            className={`flex-1 py-1 rounded-md transition font-medium flex items-center justify-center gap-1.5 cursor-pointer ${
              activeSubTab === "create"
                ? "bg-purple-600 text-white shadow-xs"
                : "text-slate-400 hover:text-slate-200 hover:bg-white/[0.04]"
            }`}
          >
            <FolderDown className="w-3 h-3" />
            <span>Create LUT</span>
          </button>
        </div>
      </div>

      {/* Sub-Panel 1: Wheels & Tone */}
      {activeSubTab === "wheels" && (
        <div className="flex-1 overflow-y-auto p-3 space-y-4 scrollbar-thin">
          {/* 3-Way Color Wheels */}
          <div className="space-y-2">
            <div className="text-xs font-semibold text-slate-200 flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <Disc className="w-3.5 h-3.5 text-indigo-400" />
                <span>3-Way Color Wheels</span>
              </span>
              <span className="text-[9px] font-mono text-indigo-400">Direct 2D Tracking</span>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              <InteractiveWheel
                title="Lift"
                subtitle="Shadows"
                color={grade.liftColor}
                luma={grade.liftLuma}
                baseLightness={0.05}
                onColorChange={(hex) => handleSliderChange("liftColor", hex)}
                onLumaChange={(y) => handleSliderChange("liftLuma", y)}
                onCommit={handleSliderCommit}
              />
              <InteractiveWheel
                title="Gamma"
                subtitle="Midtones"
                color={grade.gammaColor}
                luma={grade.gammaLuma}
                baseLightness={0.5}
                onColorChange={(hex) => handleSliderChange("gammaColor", hex)}
                onLumaChange={(y) => handleSliderChange("gammaLuma", y)}
                onCommit={handleSliderCommit}
              />
              <InteractiveWheel
                title="Gain"
                subtitle="Highlights"
                color={grade.gainColor}
                luma={grade.gainLuma}
                baseLightness={0.92}
                onColorChange={(hex) => handleSliderChange("gainColor", hex)}
                onLumaChange={(y) => handleSliderChange("gainLuma", y)}
                onCommit={handleSliderCommit}
              />
            </div>
          </div>

          {/* Tone & White Balance Sliders */}
          <div className="space-y-3 pt-2 border-t border-white/[0.06]">
            <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
              <Sliders className="w-3.5 h-3.5 text-slate-400" />
              <span>Tone & White Balance</span>
            </div>

            {/* Temperature */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span
                  onDoubleClick={() => { handleSliderChange("temperature", 0); handleSliderCommit(); }}
                  className="text-slate-400 hover:text-white cursor-pointer"
                  title="Double-click to reset"
                >
                  Temperature (Cool / Warm)
                </span>
                <span className="font-mono text-slate-300">{grade.temperature > 0 ? `+${grade.temperature}` : grade.temperature}</span>
              </div>
              <input
                type="range"
                min="-100"
                max="100"
                value={grade.temperature}
                onChange={(e) => handleSliderChange("temperature", parseFloat(e.target.value))}
                onMouseUp={handleSliderCommit}
                onTouchEnd={handleSliderCommit}
                style={{ background: "linear-gradient(to right, #38bdf8, #64748b, #f59e0b)" }}
                className="w-full h-1.5 rounded-lg appearance-none cursor-pointer"
              />
            </div>

            {/* Tint */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span
                  onDoubleClick={() => { handleSliderChange("tint", 0); handleSliderCommit(); }}
                  className="text-slate-400 hover:text-white cursor-pointer"
                  title="Double-click to reset"
                >
                  Tint (Green / Magenta)
                </span>
                <span className="font-mono text-slate-300">{grade.tint > 0 ? `+${grade.tint}` : grade.tint}</span>
              </div>
              <input
                type="range"
                min="-100"
                max="100"
                value={grade.tint}
                onChange={(e) => handleSliderChange("tint", parseFloat(e.target.value))}
                onMouseUp={handleSliderCommit}
                onTouchEnd={handleSliderCommit}
                style={{ background: "linear-gradient(to right, #22c55e, #64748b, #ec4899)" }}
                className="w-full h-1.5 rounded-lg appearance-none cursor-pointer"
              />
            </div>

            {/* Exposure */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span
                  onDoubleClick={() => { handleSliderChange("exposure", 0); handleSliderCommit(); }}
                  className="text-slate-400 flex items-center gap-1 hover:text-white cursor-pointer"
                  title="Double-click to reset"
                >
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
                onChange={(e) => handleSliderChange("exposure", parseFloat(e.target.value))}
                onMouseUp={handleSliderCommit}
                onTouchEnd={handleSliderCommit}
                className="w-full accent-amber-400 h-1.5 bg-[#1b1f30] rounded-lg cursor-pointer"
              />
            </div>

            {/* Contrast */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span
                  onDoubleClick={() => { handleSliderChange("contrast", 0); handleSliderCommit(); }}
                  className="text-slate-400 flex items-center gap-1 hover:text-white cursor-pointer"
                  title="Double-click to reset"
                >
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
                onChange={(e) => handleSliderChange("contrast", parseFloat(e.target.value))}
                onMouseUp={handleSliderCommit}
                onTouchEnd={handleSliderCommit}
                className="w-full accent-indigo-500 h-1.5 bg-[#1b1f30] rounded-lg cursor-pointer"
              />
            </div>

            {/* Saturation */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span
                  onDoubleClick={() => { handleSliderChange("saturation", 100); handleSliderCommit(); }}
                  className="text-slate-400 hover:text-white cursor-pointer"
                  title="Double-click to reset"
                >
                  Saturation
                </span>
                <span className="font-mono text-slate-300">{grade.saturation}%</span>
              </div>
              <input
                type="range"
                min="0"
                max="200"
                value={grade.saturation}
                onChange={(e) => handleSliderChange("saturation", parseFloat(e.target.value))}
                onMouseUp={handleSliderCommit}
                onTouchEnd={handleSliderCommit}
                className="w-full accent-purple-500 h-1.5 bg-[#1b1f30] rounded-lg cursor-pointer"
              />
            </div>
          </div>
        </div>
      )}

      {/* Sub-Panel 2: LUT Library (Browse, Search, Categories, Intensity, Import) */}
      {activeSubTab === "luts" && (
        <div className="flex-1 overflow-y-auto p-3 space-y-3 scrollbar-thin">
          {/* Hidden File Picker for .cube / .3dl Import */}
          <input
            type="file"
            ref={fileInputRef}
            accept=".cube,.3dl,text/plain"
            onChange={(e) => handleImportCubeFile(e.target.files)}
            className="hidden"
          />

          {/* Search & Import Bar */}
          <div className="flex items-center gap-1.5">
            <div className="flex-1 relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={lutSearch}
                onChange={(e) => setLutSearch(e.target.value)}
                placeholder="Search 3D LUTs..."
                className="w-full bg-[#10121a] border border-[#1e2234] rounded-lg pl-8 pr-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-purple-500/60"
              />
            </div>
            <button
              onClick={() => fileInputRef.current?.click()}
              className="px-2.5 py-1.5 rounded-lg bg-[#141624] hover:bg-[#1f2338] border border-[#24283c] text-slate-300 hover:text-white text-xs flex items-center gap-1.5 transition cursor-pointer active:scale-95 shrink-0"
              title="Import .cube or .3dl file from disk"
            >
              <Upload className="w-3.5 h-3.5 text-purple-400" />
              <span>Import</span>
            </button>
          </div>

          {/* Categories Filter Chips */}
          <div className="flex items-center gap-1 overflow-x-auto pb-1 scrollbar-none text-[10px]">
            {(
              [
                { id: "all", label: "All" },
                { id: "creative", label: "Cinematic" },
                { id: "film", label: "Film Stocks" },
                { id: "camera", label: "Camera Log" },
                { id: "custom", label: "Project LUTs" },
              ] as const
            ).map((cat) => (
              <button
                key={cat.id}
                onClick={() => setLutCategory(cat.id)}
                className={`px-2 py-1 rounded-md transition font-medium whitespace-nowrap cursor-pointer ${
                  lutCategory === cat.id
                    ? "bg-purple-600 text-white shadow-xs"
                    : "bg-[#12141e] text-slate-400 hover:text-slate-200 border border-[#1e2232]"
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          {/* LUT Intensity Slider */}
          <div className="p-2.5 rounded-xl bg-[#12141e] border border-[#1e2234] space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-400 flex items-center gap-1.5">
                <SlidersHorizontal className="w-3 h-3 text-purple-400" />
                <span>Active LUT Intensity</span>
              </span>
              <span className="font-mono text-purple-300 font-medium">{grade.lutIntensity || 100}%</span>
            </div>
            <input
              type="range"
              min="0"
              max="200"
              value={grade.lutIntensity || 100}
              onChange={(e) => handleSliderChange("lutIntensity", parseFloat(e.target.value))}
              onMouseUp={handleSliderCommit}
              onTouchEnd={handleSliderCommit}
              className="w-full accent-purple-500 h-1.5 bg-[#1b1f30] rounded-lg cursor-pointer"
            />
          </div>

          {/* LUT Grid */}
          <div className="grid grid-cols-2 gap-2 pt-1">
            {filteredLuts.map((item) => {
              const isSelected = grade.presetName === item.name;
              return (
                <div
                  key={item.id}
                  onClick={() => handleApplyLut(item)}
                  className={`p-2.5 rounded-xl text-left transition cursor-pointer flex flex-col justify-between border relative overflow-hidden group ${
                    isSelected
                      ? "bg-purple-950/40 border-purple-500/70 shadow-sm ring-1 ring-purple-500/40"
                      : "bg-[#141622] hover:bg-[#1a1e30] border-white/5"
                  }`}
                >
                  <div className={`h-2 w-full rounded-full bg-gradient-to-r ${item.swatch} mb-2 shadow-xs`} />
                  <div className="flex items-center justify-between w-full">
                    <span className="text-xs font-medium text-slate-100 truncate pr-1">{item.name}</span>
                    {isSelected ? (
                      <Check className="w-3 h-3 text-purple-400 shrink-0" />
                    ) : item.isCustom ? (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          const updated = deleteProjectLut(item.id);
                          setProjectLuts(updated);
                        }}
                        className="opacity-0 group-hover:opacity-100 text-slate-500 hover:text-red-400 transition p-0.5"
                        title="Delete custom LUT"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    ) : null}
                  </div>
                  <span className="text-[9.5px] text-slate-400 mt-1 line-clamp-2 leading-tight">
                    {item.description}
                  </span>
                </div>
              );
            })}
          </div>

          {filteredLuts.length === 0 && (
            <div className="p-6 text-center text-xs text-slate-500 border border-dashed border-[#1e2232] rounded-xl">
              No 3D LUTs found matching "{lutSearch}".
            </div>
          )}
        </div>
      )}

      {/* Sub-Panel 3: Create LUT (Export .cube & AI Prompt Generator) */}
      {activeSubTab === "create" && (
        <div className="flex-1 overflow-y-auto p-3 space-y-4 scrollbar-thin">
          {/* Section 1: AI Prompt to 3D LUT */}
          <div className="p-3 rounded-xl bg-[#12141e] border border-purple-500/20 space-y-2.5 shadow-sm">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
              <Wand2 className="w-3.5 h-3.5 text-purple-400" />
              <span>AI Create LUT</span>
            </div>
            <p className="text-[10px] text-slate-400 leading-relaxed">
              Describe a visual mood, film stock, or director style to synthesize a custom 3D LUT:
            </p>
            <div className="space-y-2">
              <input
                type="text"
                value={aiPrompt}
                onChange={(e) => setAiPrompt(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleAiGenerateLut()}
                placeholder="e.g. 1970s warm golden hour with soft pastel shadows..."
                className="w-full bg-[#0a0b12] border border-[#202538] rounded-lg px-2.5 py-1.5 text-xs text-white placeholder:text-slate-600 focus:outline-none focus:border-purple-500/60"
              />
              <button
                onClick={handleAiGenerateLut}
                disabled={isGenerating || !aiPrompt.trim()}
                className="w-full py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-white font-medium text-xs flex items-center justify-center gap-1.5 transition disabled:opacity-40 cursor-pointer shadow-sm active:scale-98"
              >
                <Sparkles className="w-3 h-3" />
                <span>{isGenerating ? "Synthesizing Grade..." : "Generate 3D LUT"}</span>
              </button>
            </div>
          </div>

          {/* Section 2: Export Current Grade as .cube */}
          <div className="space-y-3 pt-1">
            <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
              <Download className="w-3.5 h-3.5 text-slate-400" />
              <span>Export Cube LUT 1.0</span>
            </div>

            {/* LUT Name */}
            <div className="space-y-1">
              <label className="text-[10.5px] text-slate-400">LUT Filename</label>
              <input
                type="text"
                value={lutTitle}
                onChange={(e) => setLutTitle(e.target.value)}
                placeholder="LUT Name"
                className="w-full bg-[#12141e] border border-[#1e2232] rounded-lg px-2.5 py-1.5 text-xs text-white font-mono focus:outline-none focus:border-purple-500/60"
              />
            </div>

            {/* Grid Size / Precision */}
            <div className="space-y-1">
              <label className="text-[10.5px] text-slate-400 flex items-center justify-between">
                <span>3D Grid Precision</span>
                <span className="font-mono text-purple-400">{gridSize}³ points</span>
              </label>
              <div className="grid grid-cols-3 gap-1 bg-[#12141e] p-0.5 rounded-lg border border-[#1e2232] text-[10px]">
                {[
                  { size: 17, label: "17³ (Fast)" },
                  { size: 33, label: "33³ (Standard)" },
                  { size: 65, label: "65³ (Mastering)" },
                ].map((item) => (
                  <button
                    key={item.size}
                    onClick={() => setGridSize(item.size)}
                    className={`py-1 rounded font-mono transition cursor-pointer ${
                      gridSize === item.size
                        ? "bg-purple-600 text-white shadow-xs"
                        : "text-slate-400 hover:text-white"
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Actions */}
            <div className="space-y-2 pt-2">
              <button
                onClick={handleExportCube}
                className="w-full py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-xs flex items-center justify-center gap-1.5 transition cursor-pointer shadow-sm active:scale-98"
                title="Download .cube file for DaVinci Resolve, Premiere, and Filmcraft"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export .cube File</span>
              </button>

              <button
                onClick={handleSaveToProjectLuts}
                className="w-full py-2 rounded-lg bg-[#141624] hover:bg-[#1e2338] border border-[#242940] text-slate-200 font-medium text-xs flex items-center justify-center gap-1.5 transition cursor-pointer active:scale-98"
              >
                {saveSuccess ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="text-emerald-300">Saved to Project LUTs!</span>
                  </>
                ) : (
                  <>
                    <Layers className="w-3.5 h-3.5 text-purple-400" />
                    <span>Save to Project Library</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
