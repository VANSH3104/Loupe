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
  Star,
  Search,
  ChevronLeft,
  ChevronRight,
  X,
} from "lucide-react";
import { ColorWheels } from "./ColorWheels";
import { ColorCurves } from "./ColorCurves";
import { Scrubber } from "#/components/smoothui/ui/scrubber";
import { ScrollArea } from "#/components/ui/scroll-area";
import { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider } from "#/components/ui/tooltip";
import { DEFAULT_CLEAN_GRADE } from "#/lib/openrv-color";
import {
  BUILTIN_LUTS,
  getStoredProjectLuts,
  saveProjectLut,
  STANDARD_REFERENCE_IMAGE,
  type LutItem,
} from "@/lib/lut-generator";
import { computeGrading } from "@/components/player/VideoPlayer";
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
  category: "Cinematic" | "Film" | "Creative" | "Black & White" | "Portrait" | "Landscape" | "Vintage" | "Technical" | "Favorites" | "Commercial" | string;
  description?: string;
  source?: string;
  author?: string;
  license?: string;
  inputColorSpace?: string;
  outputColorSpace?: string;
  format?: string;
  tags?: string[];
  grade: Partial<ClipColorGrade>;
  previewFilterCss: string;
  fallbackThumbnail: string;
}

export const LOOK_PRESETS: LookPreset[] = BUILTIN_LUTS.map((l) => {
  const isTealOrange = l.name === "Teal & Orange";
  return {
    id: l.id,
    name: l.name,
    category: l.category as any,
    description: l.description,
    source: l.source,
    author: l.author,
    license: l.license,
    inputColorSpace: l.inputColorSpace,
    outputColorSpace: l.outputColorSpace,
    format: l.format,
    tags: l.tags,
    grade: {
      presetName: l.name,
      lutName: l.grade?.lutName || `${l.name.replace(/\s+/g, "_")}.cube`,
      lutCategory: l.category,
      lutCubeData: l.cubeData,
      lutIntensity: l.grade?.lutIntensity ?? 100,
      lutGrade: l.grade as any,
      ...l.grade,
      ...(isTealOrange ? { contrast: 35, saturation: 32 } : {}),
    },
    previewFilterCss: l.previewFilterCss || "contrast(120%) saturate(110%)",
    fallbackThumbnail: l.fallbackThumbnail || STANDARD_REFERENCE_IMAGE,
  };
});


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

  // Categories and Filters for Looks & LUTs
  const CATEGORIES = [
    "All",
    "Cinematic",
    "Film",
    "Creative",
    "Black & White",
    "Portrait",
    "Landscape",
    "Vintage",
    "Technical",
    "Favorites",
  ] as const;

  const [selectedCategory, setSelectedCategory] = useState<string>("All");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [showSearch, setShowSearch] = useState<boolean>(false);
  const [favorites, setFavorites] = useState<string[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const saved =
        localStorage.getItem("loupe_favorite_luts") ||
        localStorage.getItem("filmcraft_favorite_luts");
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const toggleFavorite = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    setFavorites((prev) => {
      const next = prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id];
      try {
        localStorage.setItem("loupe_favorite_luts", JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const handleScrollCarousel = (direction: "left" | "right") => {
    if (!carouselRef.current) return;
    const amount = direction === "left" ? -300 : 300;
    carouselRef.current.scrollBy({ left: amount, behavior: "smooth" });
  };

  // Determine media preview URL: use clip thumbnail or actual clip URL
  const previewMediaUrl = selectedClip?.thumbnail || selectedClip?.url;

  // All looks & LUTs: custom imported LUTs first, followed by built-in look library
  const allLooks = useMemo(() => {
    const seen = new Set<string>();
    const combined: LookPreset[] = [];
    for (const item of [...customLooks, ...LOOK_PRESETS]) {
      const key = item.name.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        combined.push(item);
      }
    }
    return combined;
  }, [customLooks]);

  const filteredLooks = useMemo(() => {
    let list = allLooks;
    if (selectedCategory === "Favorites") {
      list = list.filter((l) => favorites.includes(l.id));
    } else if (selectedCategory !== "All") {
      list = list.filter((l) => {
        const cat = (l.category || "").toLowerCase();
        const target = selectedCategory.toLowerCase();
        if (target === "film") return cat.includes("film");
        if (target === "black & white") return cat.includes("black") || cat.includes("white") || cat.includes("monochrome") || cat === "b&w";
        return cat === target;
      });
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter(
        (l) =>
          l.name.toLowerCase().includes(q) ||
          (l.description && l.description.toLowerCase().includes(q)) ||
          (l.category && l.category.toLowerCase().includes(q)) ||
          (l.tags && l.tags.some((t) => t.toLowerCase().includes(q)))
      );
    }

    return list;
  }, [allLooks, selectedCategory, favorites, searchQuery]);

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
          {/* Header Row: Title, Search toggle, Category counter, Carousel navigation */}
          <div className="flex items-center justify-between px-0.5">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-zinc-200 tracking-tight">Looks & LUTs</span>
              <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-[#1b1c24] text-zinc-400 border border-[#262835]">
                {filteredLooks.length}
              </span>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setShowSearch((prev) => !prev)}
                className={`p-1 rounded hover:bg-[#1f2029] text-zinc-400 hover:text-zinc-200 transition ${
                  showSearch || searchQuery ? "text-white bg-[#1f2029]" : ""
                }`}
                title="Search Looks & LUTs"
              >
                <Search className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => handleScrollCarousel("left")}
                className="p-1 rounded hover:bg-[#1f2029] text-zinc-400 hover:text-zinc-200 transition cursor-pointer"
                title="Scroll left"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => handleScrollCarousel("right")}
                className="p-1 rounded hover:bg-[#1f2029] text-zinc-400 hover:text-zinc-200 transition cursor-pointer"
                title="Scroll right"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Optional Search Input */}
          {showSearch && (
            <div className="relative px-0.5 animate-in fade-in duration-150">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search looks, film stocks, cameras..."
                className="w-full bg-[#14151b] border border-[#272834] rounded-md pl-7 pr-7 py-1 text-xs text-zinc-200 placeholder-zinc-500 focus:outline-none focus:border-zinc-400 transition"
                autoFocus
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-200 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          )}

          {/* Categories Pill Bar directly on top of the carousel as requested */}
          <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none py-0.5 px-0.5">
            {CATEGORIES.map((cat) => {
              const isActive = selectedCategory === cat;
              const isFavCat = cat === "Favorites";
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`flex items-center gap-1 text-[10px] px-2.5 py-1 rounded-full whitespace-nowrap transition cursor-pointer shrink-0 ${
                    isActive
                      ? "bg-zinc-100 text-zinc-950 font-semibold shadow-xs"
                      : "bg-[#16171e] hover:bg-[#1e2029] text-zinc-400 hover:text-zinc-200 border border-[#262835]"
                  }`}
                >
                  {isFavCat && (
                    <Star
                      className={`w-2.5 h-2.5 ${isActive ? "fill-zinc-950 text-zinc-950" : "fill-amber-400/80 text-amber-400"}`}
                    />
                  )}
                  <span>{cat}</span>
                  {isFavCat && favorites.length > 0 && (
                    <span
                      className={`text-[9px] px-1 rounded-full ${
                        isActive ? "bg-zinc-300 text-zinc-950" : "bg-[#252733] text-zinc-400"
                      }`}
                    >
                      {favorites.length}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Filmstrip Carousel with High Fidelity Framing */}
          <TooltipProvider delay={900}>
            <div
              ref={carouselRef}
              className="flex items-center gap-2.5 overflow-x-auto scrollbar-none py-1.5 scroll-smooth"
            >
              {filteredLooks.map((look) => {
                const isSelected =
                  grade.presetName === look.name ||
                  grade.lutName === look.name ||
                  (look.grade?.lutName && grade.lutName === look.grade.lutName);
                const isFav = favorites.includes(look.id);
                const gradingResult = computeGrading(look.grade, look.id);
                const thumbnailFilter = gradingResult.filterCss || look.previewFilterCss;

                return (
                  <Tooltip key={look.id}>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        onClick={() => handleApplyLook(look)}
                        className={`flex flex-col items-center shrink-0 cursor-pointer group transition duration-150 ${
                          isSelected ? "scale-[1.02]" : "opacity-85 hover:opacity-100"
                        }`}
                      >
                        {/* 16:9 Widescreen Framing with Rounded Corners and Crisp Border */}
                        <div
                          className={`w-26 h-15 rounded-lg overflow-hidden border relative bg-[#090a0f] transition-all duration-200 ${
                            isSelected
                              ? "border-white ring-2 ring-white/60 shadow-lg shadow-black/60"
                              : "border-[#24252d] group-hover:border-zinc-400 group-hover:shadow-md"
                          }`}
                        >
                          <img
                            src={previewMediaUrl || STANDARD_REFERENCE_IMAGE}
                            alt={look.name}
                            style={{ filter: thumbnailFilter }}
                            className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-105"
                          />

                          {/* Top-left Favorite Star Toggle Button */}
                          <div
                            role="button"
                            tabIndex={0}
                            onClick={(e) => toggleFavorite(look.id, e)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                toggleFavorite(look.id, e as any);
                              }
                            }}
                            className={`absolute top-1 left-1 w-4 h-4 rounded-full flex items-center justify-center transition cursor-pointer ${
                              isFav
                                ? "bg-black/70 text-amber-400 opacity-100"
                                : "bg-black/50 text-zinc-400 hover:text-amber-300 opacity-0 group-hover:opacity-100"
                            }`}
                            title={isFav ? "Favorited" : "Favorite"}
                          >
                            <Star className={`w-2.5 h-2.5 ${isFav ? "fill-amber-400 text-amber-400" : ""}`} />
                          </div>

                          {/* Top-right Selected Active Badge */}
                          {isSelected && (
                            <div className="absolute top-1 right-1 w-3.5 h-3.5 rounded-full bg-white text-zinc-950 flex items-center justify-center shadow-md animate-in zoom-in-50 duration-150">
                              <Check className="w-2.5 h-2.5 stroke-[3]" />
                            </div>
                          )}

                          {/* Bottom-left Category Indicator Tag on Hover */}
                          <div className="absolute bottom-1 left-1.5 text-[8px] font-medium tracking-tight px-1 py-0.2 rounded bg-black/70 text-zinc-300 opacity-0 group-hover:opacity-100 transition backdrop-blur-xs">
                            {look.category}
                          </div>
                        </div>

                        {/* Clean Typography Below Framing */}
                        <span
                          className={`text-[10px] mt-1.5 truncate max-w-[104px] text-center transition ${
                            isSelected ? "text-white font-semibold" : "text-zinc-400 group-hover:text-zinc-200"
                          }`}
                        >
                          {look.name}
                        </span>
                      </button>
                    </TooltipTrigger>
                    <TooltipContent side="top" className="flex-col items-start gap-0.5 max-w-[220px] bg-[#14151b] border border-[#2b2d3a] p-2.5">
                      <div className="text-[11px] font-semibold text-zinc-100">{look.name}</div>
                      <div className="text-[9px] text-indigo-400 font-medium">
                        {look.category} {look.outputColorSpace ? `• ${look.outputColorSpace}` : ""}
                      </div>
                      {look.description && (
                        <div className="text-[10px] text-zinc-400 leading-snug mt-0.5">{look.description}</div>
                      )}
                    </TooltipContent>
                  </Tooltip>
                );
              })}

              {/* Empty state when no looks match filter/search */}
              {filteredLooks.length === 0 && (
                <div className="flex items-center justify-center py-4 px-6 text-zinc-500 text-xs italic">
                  {selectedCategory === "Favorites"
                    ? "No favorites yet. Star any look to see it here!"
                    : "No looks match your search."}
                </div>
              )}

              {/* Import LUTs button with matching frame */}
              <button
                type="button"
                onClick={() => importFileRef.current?.click()}
                className="flex flex-col items-center shrink-0 cursor-pointer group transition opacity-80 hover:opacity-100"
                title="Import .cube 3D LUT"
              >
                <div className="w-26 h-15 rounded-lg border border-dashed border-[#292a34] hover:border-zinc-300 bg-[#14151a] hover:bg-[#1a1b22] flex flex-col items-center justify-center gap-1 transition">
                  <Plus className="w-4 h-4 text-zinc-400 group-hover:text-white transition" />
                  <span className="text-[9px] font-semibold text-zinc-400 group-hover:text-zinc-200">Import</span>
                </div>
                <span className="text-[10px] mt-1.5 truncate max-w-[104px] text-center text-zinc-500 group-hover:text-zinc-300">
                  Import LUT
                </span>
              </button>
            </div>
          </TooltipProvider>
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
