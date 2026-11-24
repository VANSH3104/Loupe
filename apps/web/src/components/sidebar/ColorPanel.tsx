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
} from "lucide-react";
import type { TimelineClip } from "@/types/editor";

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
        {/* Subtle Crosshairs */}
        <div className="absolute inset-x-0 top-1/2 -translate-y-px h-px bg-white/20 pointer-events-none" />
        <div className="absolute inset-y-0 left-1/2 -translate-x-px w-px bg-white/20 pointer-events-none" />

        {/* Center Target Neutral Zone */}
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

export function ColorPanel({ selectedClip, onUpdateColorGrade }: ColorPanelProps) {
  const [activePreset, setActivePreset] = useState<string>("Natural Rec.709");
  const [grade, setGrade] = useState<ColorGradeState>(DEFAULT_COLOR_GRADE);

  useEffect(() => {
    if (selectedClip?.colorGrade) {
      setGrade((prev) => ({ ...prev, ...selectedClip.colorGrade }));
      if (selectedClip.colorGrade.presetName) {
        setActivePreset(selectedClip.colorGrade.presetName);
      }
    }
  }, [selectedClip]);

  const presets = [
    {
      id: "teal_orange",
      name: "Teal & Orange",
      desc: "Hollywood warm skin tones with deep teal shadow grading",
      swatch: "from-[#082026] via-[#123842] to-[#f5a25d]",
      grade: {
        presetName: "Teal & Orange",
        temperature: 16,
        tint: -4,
        exposure: 0.1,
        contrast: 22,
        saturation: 125,
        liftColor: "#092430",
        gammaColor: "#808080",
        gainColor: "#ffe6cb",
        liftLuma: -6,
        gammaLuma: 0,
        gainLuma: 4,
        lutName: "Hollywood_Teal_Orange.cube",
        lutIntensity: 90,
      },
    },
    {
      id: "moody_noir",
      name: "Moody Film Noir",
      desc: "Crushed blacks, silvery chrome contrast with muted tones",
      swatch: "from-[#05060a] via-[#474c59] to-[#d8dde8]",
      grade: {
        presetName: "Moody Film Noir",
        temperature: -10,
        tint: 0,
        exposure: -0.3,
        contrast: 38,
        saturation: 35,
        liftColor: "#050810",
        gammaColor: "#656a75",
        gainColor: "#e0e5ed",
        liftLuma: -15,
        gammaLuma: -5,
        gainLuma: 5,
        lutName: "Moody_Noir.cube",
        lutIntensity: 100,
      },
    },
    {
      id: "golden_vlog",
      name: "Golden Hour Vlog",
      desc: "Warm sun-kissed golden highlights with vibrant skin tones",
      swatch: "from-[#241306] via-[#94561b] to-[#ffdb8b]",
      grade: {
        presetName: "Golden Hour Vlog",
        temperature: 28,
        tint: 6,
        exposure: 0.2,
        contrast: 14,
        saturation: 120,
        liftColor: "#1a0f05",
        gammaColor: "#9e774f",
        gainColor: "#fff4d4",
        liftLuma: 2,
        gammaLuma: 4,
        gainLuma: 8,
        lutName: "Golden_Vlog.cube",
        lutIntensity: 85,
      },
    },
    {
      id: "cyberpunk",
      name: "Cyberpunk Neon",
      desc: "Deep cyan-purple shadows with vibrant glowing magenta highlights",
      swatch: "from-[#10052b] via-[#05607a] to-[#ff47be]",
      grade: {
        presetName: "Cyberpunk Neon",
        temperature: -24,
        tint: 32,
        exposure: 0.0,
        contrast: 30,
        saturation: 145,
        liftColor: "#140433",
        gammaColor: "#52758a",
        gainColor: "#ffd6f5",
        liftLuma: -8,
        gammaLuma: 2,
        gainLuma: 10,
        lutName: "Cyberpunk_Neon.cube",
        lutIntensity: 95,
      },
    },
  ];

  const handleApplyPreset = (p: typeof presets[0]) => {
    setActivePreset(p.name);
    setGrade(p.grade);
    onUpdateColorGrade(p.grade, true);
  };

  const handleSliderChange = (key: keyof ColorGradeState, value: any) => {
    const updated = { ...grade, [key]: value, presetName: "Custom Grade" };
    setActivePreset("Custom Grade");
    setGrade(updated);
    onUpdateColorGrade(updated, false);
  };

  const handleSliderCommit = () => {
    onUpdateColorGrade(grade, true);
  };

  const handleReset = () => {
    setActivePreset("Natural Rec.709");
    setGrade(DEFAULT_COLOR_GRADE);
    onUpdateColorGrade(DEFAULT_COLOR_GRADE, true);
  };

  return (
    <div className="h-full w-full flex flex-col bg-[#0c0d14] text-slate-300 font-sans select-none overflow-hidden">
      {/* Header */}
      <div className="h-10 px-3.5 border-b border-[#181a24] flex items-center justify-between shrink-0 bg-[#090a10]">
        <div className="flex items-center gap-2">
          <Palette className="w-4 h-4 text-purple-400" />
          <span className="font-semibold text-xs text-slate-100 tracking-tight">DaVinci Color Studio</span>
        </div>
        <button
          onClick={handleReset}
          className="flex items-center gap-1 text-[10.5px] text-slate-400 hover:text-white bg-white/[0.04] hover:bg-white/[0.08] px-2 py-0.5 rounded transition cursor-pointer active:scale-95"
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
            {selectedClip ? selectedClip.name : "Base Video (Global Grade)"}
          </span>
        </div>
        <span className="font-mono text-[9px] text-purple-300 bg-purple-950/60 px-1.5 py-0.5 rounded border border-purple-500/20">
          Rec.709 3D LUT
        </span>
      </div>

      {/* Main Controls Scroll Area */}
      <div className="flex-1 overflow-y-auto p-3 space-y-4 scrollbar-thin">
        {/* Section 1: Cinematic Presets */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-200">
            <span className="flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              <span>Cinematic Looks</span>
            </span>
            <span className="text-[10px] text-slate-500 font-normal">1-Click</span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {presets.map((p) => {
              const isSelected = activePreset === p.name;
              return (
                <button
                  key={p.id}
                  onClick={() => handleApplyPreset(p)}
                  className={`p-2 rounded-xl text-left transition cursor-pointer flex flex-col justify-between border relative overflow-hidden group ${
                    isSelected
                      ? "bg-purple-950/40 border-purple-500/70 shadow-sm ring-1 ring-purple-500/30"
                      : "bg-[#141622] hover:bg-[#1a1e30] border-white/5"
                  }`}
                >
                  <div className={`h-1.5 w-full rounded-full bg-gradient-to-r ${p.swatch} mb-2 shadow-xs`} />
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
        <div className="space-y-2 pt-2 border-t border-white/[0.06]">
          <div className="text-xs font-semibold text-slate-200 flex items-center justify-between">
            <span className="flex items-center gap-1.5">
              <Disc className="w-3.5 h-3.5 text-indigo-400" />
              <span>3-Way Color Wheels</span>
            </span>
            <span className="text-[9px] font-mono text-indigo-400">Direct 2D Tracking</span>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            {/* Lift (Shadows) */}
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

            {/* Gamma (Midtones) */}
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

            {/* Gain (Highlights) */}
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

        {/* Section 3: Basic Tone & White Balance Sliders */}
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
              style={{
                background: "linear-gradient(to right, #38bdf8, #64748b, #f59e0b)",
              }}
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
              style={{
                background: "linear-gradient(to right, #22c55e, #64748b, #ec4899)",
              }}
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
    </div>
  );
}
