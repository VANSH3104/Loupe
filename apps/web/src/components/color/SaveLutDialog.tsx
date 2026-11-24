import { useState } from "react";
import { X, FolderDown, Download, Check } from "lucide-react";
import {
  generateCubeLut,
  saveProjectLut,
  downloadCubeFile,
  type LutItem,
} from "@/lib/lut-generator";
import type { ClipColorGrade } from "@/types/editor";

interface SaveLutDialogProps {
  isOpen: boolean;
  onClose: () => void;
  currentGrade: ClipColorGrade;
  onLutSaved?: (lut: LutItem) => void;
}

export function SaveLutDialog({
  isOpen,
  onClose,
  currentGrade,
  onLutSaved,
}: SaveLutDialogProps) {
  const [name, setName] = useState(currentGrade.presetName || "My Custom Grade");
  const [category, setCategory] = useState<"Cinematic" | "Film Stocks" | "Creative" | "Custom">("Custom");
  const [description, setDescription] = useState("");
  const [gridSize, setGridSize] = useState<17 | 33 | 65>(33);
  const [isSaved, setIsSaved] = useState(false);

  if (!isOpen) return null;

  const buildCube = () => {
    return generateCubeLut(
      name,
      {
        presetName: name,
        temperature: currentGrade.temperature ?? 0,
        tint: currentGrade.tint ?? 0,
        contrast: currentGrade.contrast ?? 0,
        saturation: 100 + (currentGrade.saturation ?? 0),
        exposure: currentGrade.exposure ?? 0,
        liftColor: currentGrade.liftColor || "#000000",
        gammaColor: currentGrade.gammaColor || "#808080",
        gainColor: currentGrade.gainColor || "#ffffff",
        liftLuma: (currentGrade.lift?.luma ?? 0) * 50,
        gammaLuma: (currentGrade.gamma?.luma ?? 0) * 50,
        gainLuma: (currentGrade.gain?.luma ?? 0) * 50,
      },
      gridSize
    );
  };

  const handleSave = () => {
    if (!name.trim()) return;
    const cubeData = buildCube();
    const mappedCategory =
      category === "Cinematic" ? "creative" : category === "Film Stocks" ? "film" : category === "Creative" ? "creative" : "custom";
    const newLut: LutItem = {
      id: `lut_saved_${Date.now()}`,
      name: name.trim(),
      category: mappedCategory,
      description: description.trim() || `Saved from timeline grade (${gridSize}³)`,
      previewGradient: "linear-gradient(135deg, #8b5cf6 0%, #ec4899 50%, #f59e0b 100%)",
      cubeData,
    };
    saveProjectLut(newLut);
    setIsSaved(true);
    onLutSaved?.(newLut);
    setTimeout(() => {
      setIsSaved(false);
      onClose();
    }, 1200);
  };

  const handleDownload = () => {
    const cubeData = buildCube();
    downloadCubeFile(cubeData, `${name.toLowerCase().replace(/[^a-z0-9_-]/g, "_")}.cube`);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-sm rounded-xl bg-[#0f111a] border border-[#23273b] shadow-2xl p-4 flex flex-col gap-3 select-none">
        {/* Header */}
        <div className="flex items-center justify-between pb-2 border-b border-[#1b1f2e]">
          <div className="flex items-center gap-2">
            <FolderDown className="w-4 h-4 text-purple-400" />
            <span className="text-xs font-semibold text-white">Save Grade as LUT</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded text-slate-400 hover:text-white transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Inputs */}
        <div className="flex flex-col gap-2.5 text-[11px]">
          <div className="flex flex-col gap-1">
            <label className="text-slate-400 font-medium">LUT Name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Golden Teal Noir"
              className="w-full px-2.5 py-1.5 rounded-lg bg-[#141724] border border-[#23273b] text-xs text-white placeholder-slate-500 focus:outline-none focus:border-purple-500 transition"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-slate-400 font-medium">Category</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as any)}
              className="w-full px-2.5 py-1.5 rounded-lg bg-[#141724] border border-[#23273b] text-xs text-slate-200 focus:outline-none focus:border-purple-500 transition cursor-pointer"
            >
              <option value="Custom">Custom / My LUTs</option>
              <option value="Cinematic">Cinematic</option>
              <option value="Film Stocks">Film Stocks</option>
              <option value="Creative">Creative</option>
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-slate-400 font-medium">Description & Tags (Optional)</label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g. High contrast for dusk scenes, warm skin"
              className="w-full px-2.5 py-1.5 rounded-lg bg-[#141724] border border-[#23273b] text-xs text-white placeholder-slate-500 focus:outline-none focus:border-purple-500 transition"
            />
          </div>

          <div className="flex items-center justify-between pt-1">
            <span className="text-slate-400">Resolution</span>
            <div className="flex items-center gap-1">
              {([17, 33, 65] as const).map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => setGridSize(sz)}
                  className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold transition cursor-pointer ${
                    gridSize === sz
                      ? "bg-purple-600 text-white"
                      : "bg-[#141724] text-slate-400 border border-[#23273b]"
                  }`}
                >
                  {sz}³
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Buttons */}
        <div className="flex items-center gap-2 pt-2 border-t border-[#1b1f2e]">
          <button
            type="button"
            onClick={handleDownload}
            className="px-3 py-1.5 rounded-lg bg-[#161928] hover:bg-[#202538] text-slate-300 border border-[#23273b] text-[11px] font-medium transition cursor-pointer flex items-center gap-1.5 shrink-0"
            title="Download .cube file to disk"
          >
            <Download className="w-3.5 h-3.5 text-purple-400" />
            <span>.cube</span>
          </button>

          <button
            type="button"
            onClick={handleSave}
            disabled={!name.trim() || isSaved}
            className="flex-1 py-1.5 px-3 rounded-lg bg-purple-600 hover:bg-purple-500 disabled:opacity-40 text-white text-[11px] font-medium transition cursor-pointer flex items-center justify-center gap-1.5 shadow-sm"
          >
            {isSaved ? <Check className="w-3.5 h-3.5" /> : <FolderDown className="w-3.5 h-3.5" />}
            <span>{isSaved ? "Saved to Library!" : "Save to LUT Library"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
