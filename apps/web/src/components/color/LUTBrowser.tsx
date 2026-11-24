import { useState, useRef, useMemo } from "react";
import {
  Search,
  Upload,
  Download,
  Trash2,
  Check,
  Sparkles,
  Sliders,
} from "lucide-react";
import {
  BUILTIN_LUTS,
  getStoredProjectLuts,
  deleteProjectLut,
  downloadCubeFile,
  type LutItem,
} from "@/lib/lut-generator";
import { ColorSlider } from "./ColorSlider";

interface LUTBrowserProps {
  activeLutName?: string;
  lutIntensity?: number;
  onApplyLut: (lut: LutItem) => void;
  onUpdateIntensity: (intensity: number) => void;
  onImportCubeFile: (file: File) => void;
}

export function LUTBrowser({
  activeLutName,
  lutIntensity = 100,
  onApplyLut,
  onUpdateIntensity,
  onImportCubeFile,
}: LUTBrowserProps) {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<string>("All");
  const [userLuts, setUserLuts] = useState<LutItem[]>(() => getStoredProjectLuts());
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const allLuts = useMemo(() => {
    return [...userLuts, ...BUILTIN_LUTS];
  }, [userLuts]);

  const categories = ["All", "Cinematic", "Film Stocks", "Camera Log", "My LUTs"];

  const filtered = allLuts.filter((item) => {
    const itemCat = (item.category || "").toLowerCase();
    const isMyLut = itemCat === "custom" || item.isCustom;
    const matchesCat =
      category === "All" ||
      (category === "My LUTs" ? isMyLut : itemCat === category.toLowerCase() || (category === "Cinematic" && itemCat === "creative") || (category === "Film Stocks" && itemCat === "film") || (category === "Camera Log" && itemCat === "camera"));
    const matchesSearch = item.name.toLowerCase().includes(search.toLowerCase());
    return matchesCat && matchesSearch;
  });

  const handleDeleteUserLut = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    deleteProjectLut(id);
    setUserLuts(getStoredProjectLuts());
  };

  const handleExportLut = (e: React.MouseEvent, lut: LutItem) => {
    e.stopPropagation();
    if (lut.cubeData) {
      downloadCubeFile(lut.cubeData, `${lut.name.toLowerCase().replace(/\s+/g, "_")}.cube`);
    }
  };

  return (
    <div className="flex-1 flex flex-col p-3 gap-3 overflow-hidden select-none">
      {/* Hidden File Input for .cube import */}
      <input
        type="file"
        ref={fileInputRef}
        accept=".cube"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            onImportCubeFile(file);
            setUserLuts(getStoredProjectLuts());
          }
        }}
        className="hidden"
      />

      {/* Search & Actions Bar */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search LUTs..."
            className="w-full pl-8 pr-2.5 py-1.5 rounded-md bg-[#11131e] border border-[#1b1f2e] text-[11px] text-slate-200 placeholder-slate-500 focus:outline-none focus:border-[#2e3650] transition"
          />
        </div>

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#131624] hover:bg-[#1c2236] text-slate-300 hover:text-white border border-[#202538] text-[10px] font-medium transition cursor-pointer shrink-0"
          title="Import .cube 3D LUT"
        >
          <Upload className="w-3 h-3 text-slate-400" />
          <span>Import</span>
        </button>
      </div>

      {/* Category Pills */}
      <div className="flex items-center gap-1 overflow-x-auto no-scrollbar py-0.5">
        {categories.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setCategory(cat)}
            className={`px-2 py-0.5 rounded-md text-[10px] font-medium transition cursor-pointer shrink-0 ${
              category === cat
                ? "bg-[#202538] text-slate-100 border border-white/[0.08]"
                : "bg-[#11131e] hover:bg-[#181c2c] text-slate-400 hover:text-slate-200 border border-transparent"
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Active LUT Intensity Slider */}
      {activeLutName && activeLutName !== "None" && (
        <div className="p-2.5 rounded-lg bg-[#0e1018] border border-[#181b29] flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-slate-300 font-medium">
              Applied: <span className="text-slate-100 font-semibold">{activeLutName}</span>
            </span>
            <span className="font-mono text-[10px] text-indigo-300 font-semibold tabular-nums">
              {lutIntensity}%
            </span>
          </div>
          <ColorSlider
            label="Blend Intensity"
            value={lutIntensity}
            min={0}
            max={100}
            step={1}
            format={(v) => `${Math.round(v)}%`}
            onChange={(v) => onUpdateIntensity(v)}
          />
        </div>
      )}

      {/* Compact LUT Grid */}
      <div className="flex-1 min-h-0 overflow-y-auto pr-1 scrollbar-thin">
        {filtered.length === 0 ? (
          <div className="text-center py-12 px-4 text-slate-500 text-[11px] flex flex-col items-center justify-center">
            <Sparkles className="w-6 h-6 mb-2 text-slate-600" />
            <span>No LUTs matching this search.</span>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            {filtered.map((lut) => {
              const isApplied = activeLutName === lut.name;

              return (
                <div
                  key={lut.id}
                  onClick={() => onApplyLut(lut)}
                  className={`group relative rounded-lg border overflow-hidden transition cursor-pointer flex flex-col bg-[#0c0e17] ${
                    isApplied
                      ? "border-indigo-400/90 ring-1 ring-indigo-400/30"
                      : "border-[#191d2d] hover:border-[#2b314a]"
                  }`}
                >
                  {/* Thumbnail / Gradient Preview */}
                  <div className="aspect-video w-full relative bg-[#090b10] flex items-center justify-center overflow-hidden">
                    {lut.previewGradient ? (
                      <div
                        style={{ background: lut.previewGradient }}
                        className="w-full h-full opacity-90 transition-transform duration-300 group-hover:scale-105"
                      />
                    ) : (
                      <div className="w-full h-full bg-[#121422] flex items-center justify-center text-slate-400">
                        <Sliders className="w-5 h-5 opacity-60" />
                      </div>
                    )}

                    {/* Applied Checkmark Badge */}
                    {isApplied && (
                      <div className="absolute top-1 right-1 w-4 h-4 rounded-full bg-indigo-600 text-white flex items-center justify-center shadow-xs">
                        <Check className="w-2.5 h-2.5 stroke-[3]" />
                      </div>
                    )}

                    {/* Format Badge */}
                    <span className="absolute bottom-1 left-1 px-1 py-0.2 rounded text-[7px] font-mono font-bold bg-black/80 text-slate-300 border border-white/10 uppercase">
                      {lut.category}
                    </span>

                    {/* Hover Actions: Export or Delete */}
                    <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition flex items-center justify-center gap-1.5 backdrop-blur-[1px]">
                      {lut.cubeData && (
                        <button
                          type="button"
                          onClick={(e) => handleExportLut(e, lut)}
                          className="p-1 rounded bg-[#1f2438] hover:bg-[#2c334e] text-white transition shadow-xs cursor-pointer"
                          title="Export .cube"
                        >
                          <Download className="w-3 h-3" />
                        </button>
                      )}
                      {(lut.category?.toLowerCase() === "custom" || lut.isCustom) && (
                        <button
                          type="button"
                          onClick={(e) => handleDeleteUserLut(e, lut.id)}
                          className="p-1 rounded bg-rose-600/80 hover:bg-rose-600 text-white transition shadow-xs cursor-pointer"
                          title="Delete LUT"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Name Footer */}
                  <div className="p-1.5 bg-[#0f111a] flex flex-col">
                    <span className="text-[10px] font-medium text-slate-200 truncate leading-tight" title={lut.name}>
                      {lut.name}
                    </span>
                    <span className="text-[8px] font-mono text-slate-500 mt-0.5 truncate">
                      {lut.description || "3D Cube Look"}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
