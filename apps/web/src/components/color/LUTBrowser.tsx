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
import { Scrubber } from "#/components/smoothui/ui/scrubber";

interface LUTBrowserProps {
  activeLutName?: string;
  lutIntensity?: number;
  onApplyLut: (lut: LutItem) => void;
  onUpdateIntensity: (intensity: number) => void;
  onImportCubeFile: (file: File) => void;
  previewMediaUrl?: string | null;
}

export function LUTBrowser({
  activeLutName,
  lutIntensity = 100,
  onApplyLut,
  onUpdateIntensity,
  onImportCubeFile,
  previewMediaUrl,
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
          <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search LUTs..."
            className="w-full pl-8 pr-2.5 py-1.5 rounded-lg bg-[#1a1b22] border border-[#292a34] text-[11px] text-zinc-200 placeholder-zinc-500 focus:outline-none focus:border-zinc-500 transition"
          />
        </div>

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#1a1b22] hover:bg-[#23242e] text-zinc-300 hover:text-white border border-[#292a34] text-[10px] font-medium transition cursor-pointer shrink-0"
          title="Import .cube 3D LUT"
        >
          <Upload className="w-3 h-3 text-zinc-400" />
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
            className={`px-2.5 py-1 rounded-lg text-[10px] font-semibold transition cursor-pointer shrink-0 ${
              category === cat
                ? "bg-[#24252c] text-white shadow-xs border border-zinc-600/50"
                : "bg-[#16171d] hover:bg-[#202129] text-zinc-400 hover:text-white border border-[#24252d]"
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Active LUT Intensity Slider */}
      {activeLutName && activeLutName !== "None" && (
        <div className="p-2.5 rounded-xl bg-[#16171d] border border-[#24252d] flex flex-col gap-2">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-zinc-400 font-medium">
              Applied: <span className="text-white font-semibold">{activeLutName}</span>
            </span>
          </div>
          <Scrubber
            label="Blend Intensity"
            value={lutIntensity}
            defaultValue={100}
            min={0}
            max={100}
            step={1}
            unit="%"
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
                  className={`group relative rounded-lg border overflow-hidden transition cursor-pointer flex flex-col bg-[#16171d] ${
                    isApplied
                      ? "border-zinc-300 ring-1 ring-zinc-400/40"
                      : "border-[#24252d] hover:border-zinc-500"
                  }`}
                >
                  {/* Thumbnail Preview matching Screenshot 8 (media_1795599130845_123786aa.png) */}
                  <div className="aspect-video w-full relative bg-[#090b10] flex items-center justify-center overflow-hidden">
                    {previewMediaUrl || lut.fallbackThumbnail ? (
                      <img
                        src={previewMediaUrl || lut.fallbackThumbnail}
                        alt={lut.name}
                        style={{ filter: lut.previewFilterCss || "none" }}
                        className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-105"
                      />
                    ) : lut.previewGradient ? (
                      <div
                        style={{ background: lut.previewGradient }}
                        className="w-full h-full opacity-90 transition-transform duration-300 group-hover:scale-105"
                      />
                    ) : (
                      <div className="w-full h-full bg-[#1a1b22] flex items-center justify-center text-zinc-400">
                        <Sliders className="w-5 h-5 opacity-60" />
                      </div>
                    )}

                    {/* Applied Checkmark Badge */}
                    {isApplied && (
                      <div className="absolute top-1.5 right-1.5 w-4 h-4 rounded-full bg-white text-zinc-900 flex items-center justify-center shadow-xs">
                        <Check className="w-2.5 h-2.5 stroke-[3]" />
                      </div>
                    )}

                    {/* Category Badge matching Screenshot 8 */}
                    <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded text-[8px] font-mono font-bold bg-black/85 text-zinc-300 border border-white/10 uppercase tracking-wider">
                      {lut.category}
                    </span>

                    {/* Hover Actions: Export or Delete */}
                    <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition flex items-center justify-center gap-1.5 backdrop-blur-[1px]">
                      {lut.cubeData && (
                        <button
                          type="button"
                          onClick={(e) => handleExportLut(e, lut)}
                          className="p-1 rounded bg-[#24252c] hover:bg-[#2e303a] text-white transition shadow-xs cursor-pointer"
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

                  {/* Card Title & Description matching Screenshot 8 */}
                  <div className="p-2.5 flex flex-col gap-0.5 bg-[#16171d]">
                    <span className="text-xs font-semibold text-zinc-100 truncate group-hover:text-white transition">
                      {lut.name}
                    </span>
                    <span className="text-[10px] text-zinc-400 line-clamp-1 leading-tight">
                      {lut.description}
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
