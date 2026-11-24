import { useState } from "react";
import {
  Sparkles,
  Download,
  FolderDown,
  Wand2,
  Check,
  SplitSquareVertical,
} from "lucide-react";
import {
  generateCubeLut,
  downloadCubeFile,
  saveProjectLut,
  type LutItem,
} from "@/lib/lut-generator";
import { ColorSlider } from "./ColorSlider";
import { ColorWheels } from "./ColorWheels";
import type { ClipColorGrade, ColorWheelValue } from "@/types/editor";

interface LUTCreateWorkspaceProps {
  initialGrade?: ClipColorGrade;
  onApplyCreatedLut?: (lut: LutItem) => void;
}

export function LUTCreateWorkspace({
  initialGrade,
  onApplyCreatedLut,
}: LUTCreateWorkspaceProps) {
  const [lutName, setLutName] = useState("Custom Film Look");
  const [gridSize, setGridSize] = useState<17 | 33 | 65>(33);
  const [aiPrompt, setAiPrompt] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSaved, setIsSaved] = useState(false);
  const [showSplitPreview, setShowSplitPreview] = useState(false);

  // Local tuning state initialized from initialGrade
  const [exposure, setExposure] = useState(initialGrade?.exposure ?? 0);
  const [contrast, setContrast] = useState(initialGrade?.contrast ?? 20);
  const [saturation, setSaturation] = useState(initialGrade?.saturation ?? 20);
  const [temperature, setTemperature] = useState(initialGrade?.temperature ?? 0);
  const [tint, setTint] = useState(initialGrade?.tint ?? 0);
  const [lift, setLift] = useState<ColorWheelValue>(
    initialGrade?.lift || { x: 0, y: 0, luma: 0 }
  );
  const [gamma, setGamma] = useState<ColorWheelValue>(
    initialGrade?.gamma || { x: 0, y: 0, luma: 0 }
  );
  const [gain, setGain] = useState<ColorWheelValue>(
    initialGrade?.gain || { x: 0, y: 0, luma: 0 }
  );

  const handleStartFromCurrentGrade = () => {
    if (initialGrade) {
      setExposure(initialGrade.exposure ?? 0);
      setContrast(initialGrade.contrast ?? 0);
      setSaturation(initialGrade.saturation ?? 0);
      setTemperature(initialGrade.temperature ?? 0);
      setTint(initialGrade.tint ?? 0);
      if (initialGrade.lift) setLift(initialGrade.lift);
      if (initialGrade.gamma) setGamma(initialGrade.gamma);
      if (initialGrade.gain) setGain(initialGrade.gain);
    }
  };

  const handleAiGenerate = () => {
    if (!aiPrompt.trim()) return;
    setIsGenerating(true);
    const p = aiPrompt.toLowerCase();

    setTimeout(() => {
      if (p.includes("teal") || p.includes("orange") || p.includes("hollywood")) {
        setTemperature(15);
        setTint(-2);
        setContrast(30);
        setSaturation(25);
        setLift({ x: -0.1, y: 0.05, luma: -0.05 });
        setGain({ x: 0.12, y: -0.06, luma: 0.15 });
        setLutName("AI Teal & Orange");
      } else if (p.includes("noir") || p.includes("moody") || p.includes("dark")) {
        setTemperature(-15);
        setContrast(45);
        setSaturation(-35);
        setExposure(-0.4);
        setLift({ x: -0.05, y: 0.05, luma: -0.1 });
        setGain({ x: -0.02, y: 0.04, luma: 0.02 });
        setLutName("AI Moody Noir");
      } else if (p.includes("warm") || p.includes("golden") || p.includes("summer")) {
        setTemperature(25);
        setTint(6);
        setContrast(15);
        setSaturation(30);
        setGain({ x: 0.15, y: -0.05, luma: 0.12 });
        setLutName("AI Golden Warmth");
      } else {
        // Balanced cinematic pop
        setContrast(25);
        setSaturation(15);
        setTemperature(4);
        setGain({ x: 0.05, y: -0.02, luma: 0.08 });
        setLutName("AI Cinematic Grade");
      }
      setIsGenerating(false);
    }, 600);
  };

  const buildCurrentCube = () => {
    return generateCubeLut(
      lutName,
      {
        presetName: lutName,
        temperature,
        tint,
        contrast,
        saturation: 100 + saturation,
        exposure,
        liftColor: lift.luma > 0 ? "#111111" : "#000000",
        gammaColor: "#808080",
        gainColor: gain.luma > 0 ? "#ffffff" : "#eeeeee",
        liftLuma: lift.luma * 50,
        gammaLuma: gamma.luma * 50,
        gainLuma: gain.luma * 50,
      },
      gridSize
    );
  };

  const handleSaveToMyLuts = () => {
    const cubeData = buildCurrentCube();
    const newLut: LutItem = {
      id: `lut_user_${Date.now()}`,
      name: lutName,
      category: "custom",
      description: `3D LUT created with Filmcraft (${gridSize}³)`,
      previewGradient: "linear-gradient(135deg, #7c3aed 0%, #3b82f6 50%, #ec4899 100%)",
      cubeData,
    };
    saveProjectLut(newLut);
    setIsSaved(true);
    onApplyCreatedLut?.(newLut);
    setTimeout(() => setIsSaved(false), 2500);
  };

  const handleDownloadCube = () => {
    const cubeData = buildCurrentCube();
    const fileName = `${lutName.toLowerCase().replace(/[^a-z0-9_-]/g, "_")}.cube`;
    downloadCubeFile(cubeData, fileName);
  };

  return (
    <div className="flex-1 flex flex-col p-2.5 gap-2.5 overflow-y-auto pr-2 scrollbar-thin select-none">
      {/* Top Creation Controls & Name */}
      <div className="flex flex-col gap-2 p-2 rounded-lg bg-[#0e1018] border border-[#181b29]">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold text-slate-200">LUT Name</span>
          <div className="flex items-center gap-1">
            {initialGrade && (
              <button
                type="button"
                onClick={handleStartFromCurrentGrade}
                className="px-2 py-0.5 rounded-md bg-[#131624] hover:bg-[#1c2236] text-indigo-300 border border-[#22273e] text-[9px] font-medium transition cursor-pointer"
                title="Sync from current grade"
              >
                From Current Grade
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowSplitPreview((p) => !p)}
              className={`p-1 rounded-md transition cursor-pointer border ${
                showSplitPreview
                  ? "bg-[#202538] text-white border-white/20"
                  : "bg-[#131624] text-slate-400 border-[#1e2336] hover:text-white"
              }`}
              title="Toggle Before / After Split View"
            >
              <SplitSquareVertical className="w-3 h-3" />
            </button>
          </div>
        </div>

        <input
          type="text"
          value={lutName}
          onChange={(e) => setLutName(e.target.value)}
          placeholder="e.g. Vintage 35mm Warm"
          className="w-full px-2.5 py-1.5 rounded-md bg-[#11131e] border border-[#1b1f2e] text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-[#2e3650] transition"
        />

        {/* 3D Grid Resolution Picker */}
        <div className="flex items-center justify-between pt-0.5 text-[11px]">
          <span className="text-slate-400 text-[10px]">3D Grid Size</span>
          <div className="flex items-center gap-1">
            {([17, 33, 65] as const).map((sz) => (
              <button
                key={sz}
                type="button"
                onClick={() => setGridSize(sz)}
                className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-bold transition cursor-pointer ${
                  gridSize === sz
                    ? "bg-[#202538] text-slate-100 border border-white/[0.08]"
                    : "bg-[#11131e] hover:bg-[#181c2c] text-slate-400 hover:text-slate-200 border border-transparent"
                }`}
                title={sz === 17 ? "Fast/Mobile" : sz === 33 ? "Standard Desktop" : "Mastering Grade"}
              >
                {sz}³
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* AI Look Generator Prompt */}
      <div className="flex flex-col gap-1.5 p-2 rounded-lg bg-[#0e1018] border border-[#181b29]">
        <div className="flex items-center gap-1.5 text-slate-300 text-[11px] font-semibold">
          <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
          <span>AI LUT Generator</span>
        </div>
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={aiPrompt}
            onChange={(e) => setAiPrompt(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleAiGenerate()}
            placeholder="e.g. Cyberpunk neon, moody teal shadows, warm skin..."
            className="flex-1 px-2.5 py-1.5 rounded-md bg-[#11131e] border border-[#1b1f2e] text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-[#2e3650] transition"
          />
          <button
            type="button"
            onClick={handleAiGenerate}
            disabled={isGenerating || !aiPrompt.trim()}
            className="px-2.5 py-1.5 rounded-md bg-[#1c2133] hover:bg-[#252b42] disabled:opacity-40 text-slate-100 text-xs font-medium border border-white/[0.08] transition cursor-pointer flex items-center gap-1 shadow-xs"
          >
            <Wand2 className="w-3 h-3 text-indigo-400" />
            <span>{isGenerating ? "Cooking..." : "Generate"}</span>
          </button>
        </div>
      </div>

      {/* Color Wheels Fine-Tuning */}
      <ColorWheels
        lift={lift}
        gamma={gamma}
        gain={gain}
        onChangeLift={setLift}
        onChangeGamma={setGamma}
        onChangeGain={setGain}
        onCommit={() => {}}
      />

      {/* Primary Tone Sliders */}
      <div className="p-2.5 rounded-lg bg-[#0e1018] border border-[#181b29] grid grid-cols-2 gap-x-3.5 gap-y-2">
        <ColorSlider
          label="Exposure"
          value={exposure}
          min={-3}
          max={3}
          step={0.05}
          onChange={setExposure}
        />
        <ColorSlider
          label="Temperature"
          value={temperature}
          min={-100}
          max={100}
          step={1}
          gradient="temperature"
          onChange={setTemperature}
        />
        <ColorSlider
          label="Contrast"
          value={contrast}
          min={-100}
          max={100}
          step={1}
          onChange={setContrast}
        />
        <ColorSlider
          label="Tint"
          value={tint}
          min={-100}
          max={100}
          step={1}
          gradient="tint"
          onChange={setTint}
        />
        <ColorSlider
          label="Saturation"
          value={saturation}
          min={-100}
          max={100}
          step={1}
          onChange={setSaturation}
        />
      </div>

      {/* Bottom Save & Export Actions */}
      <div className="flex items-center gap-2 pt-0.5">
        <button
          type="button"
          onClick={handleSaveToMyLuts}
          className="flex-1 py-1.5 px-3 rounded-md bg-[#1c2133] hover:bg-[#252b42] text-slate-100 text-xs font-medium border border-white/[0.08] transition shadow-xs flex items-center justify-center gap-1.5 cursor-pointer"
        >
          {isSaved ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <FolderDown className="w-3.5 h-3.5 text-slate-300" />}
          <span>{isSaved ? "Saved to Library!" : "Save to My LUTs"}</span>
        </button>

        <button
          type="button"
          onClick={handleDownloadCube}
          className="py-1.5 px-3 rounded-md bg-[#131624] hover:bg-[#1c2236] text-slate-200 border border-[#202538] text-xs font-medium transition flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
          title="Download Adobe .cube 1.0 format file"
        >
          <Download className="w-3.5 h-3.5 text-slate-400" />
          <span>Export .cube</span>
        </button>
      </div>
    </div>
  );
}
