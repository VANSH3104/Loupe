import { useState, useCallback } from "react";
import {
  Sliders,
  Box,
  Sparkles,
  Eye,
  EyeOff,
  MoreVertical,
  ChevronDown,
  CircleDot,
  RotateCcw,
  FolderDown,
  Wand2,
} from "lucide-react";
import { GradePanel } from "./GradePanel";
import { LUTBrowser } from "./LUTBrowser";
import { LUTCreateWorkspace } from "./LUTCreateWorkspace";
import { SaveLutDialog } from "./SaveLutDialog";
import type { TimelineClip, ClipColorGrade } from "@/types/editor";
import type { LutItem } from "@/lib/lut-generator";

interface ColorWorkspaceProps {
  selectedClip: TimelineClip | null;
  onUpdateColorGrade: (grade: ClipColorGrade) => void;
}

export type ColorTab = "grade" | "luts" | "create";

export function ColorWorkspace({
  selectedClip,
  onUpdateColorGrade,
}: ColorWorkspaceProps) {
  const [activeTab, setActiveTab] = useState<ColorTab>("grade");
  const [targetScope, setTargetScope] = useState<"clip" | "timeline">("clip");
  const [isSaveModalOpen, setIsSaveModalOpen] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);

  // Extract active color grade or default
  const clipGrade: ClipColorGrade = selectedClip?.colorGrade || {
    enabled: true,
    presetName: "Natural Rec.709",
    exposure: 0,
    contrast: 0,
    saturation: 0,
    temperature: 0,
    tint: 0,
    highlights: 0,
    shadows: 0,
    vibrance: 0,
    lift: { x: 0, y: 0, luma: 0 },
    gamma: { x: 0, y: 0, luma: 0 },
    gain: { x: 0, y: 0, luma: 0 },
    lutName: "None",
    lutIntensity: 100,
  };

  const isBypassed = clipGrade.enabled === false;

  const handleToggleBypass = () => {
    onUpdateColorGrade({
      ...clipGrade,
      enabled: isBypassed ? true : false,
    });
  };

  const handleChangeGrade = useCallback(
    (updated: Partial<ClipColorGrade>) => {
      onUpdateColorGrade({
        ...clipGrade,
        ...updated,
        target: targetScope,
      });
    },
    [clipGrade, onUpdateColorGrade, targetScope]
  );

  const handleCommit = useCallback(() => {
    // Pushes state snapshot to undo/redo history
    onUpdateColorGrade({ ...clipGrade });
  }, [clipGrade, onUpdateColorGrade]);

  const handleResetAll = () => {
    onUpdateColorGrade({
      enabled: true,
      presetName: "Natural Rec.709",
      exposure: 0,
      contrast: 0,
      saturation: 0,
      temperature: 0,
      tint: 0,
      highlights: 0,
      shadows: 0,
      vibrance: 0,
      lift: { x: 0, y: 0, luma: 0 },
      gamma: { x: 0, y: 0, luma: 0 },
      gain: { x: 0, y: 0, luma: 0 },
      lutName: "None",
      lutIntensity: 100,
    });
  };

  const handleApplyLut = (lut: LutItem) => {
    const nextGrade: ClipColorGrade = {
      ...clipGrade,
      ...(lut.grade || {}),
      presetName: lut.name,
      lutName: lut.name,
      lutCategory: lut.category,
      lutCubeData: lut.cubeData,
      lutIntensity: clipGrade.lutIntensity || 100,
      target: targetScope,
      enabled: true,
    };
    onUpdateColorGrade(nextGrade);
  };

  const handleCreateLutFromGrade = () => {
    setActiveTab("create");
    setIsMenuOpen(false);
  };

  return (
    <div className="flex-1 flex flex-col h-full bg-[#0a0b12] text-slate-200 overflow-hidden select-none">
      {/* 1. TOP HEADER (Studio dark neutral chrome) */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-[#161926] bg-[#0b0d14] shrink-0">
        {/* Left: Studio Icon & Title */}
        <div className="flex items-center gap-2">
          <div className="w-5 h-5 rounded-md bg-[#141724] border border-[#22273a] flex items-center justify-center text-slate-300 shadow-xs">
            <CircleDot className="w-3 h-3 text-indigo-400" />
          </div>
          <span className="text-xs font-semibold text-slate-100 tracking-tight">Color Grading</span>
        </div>

        {/* Right: Target Selector, Bypass Eye, More Menu */}
        <div className="flex items-center gap-1.5">
          {/* Target Dropdown (Clip / Timeline) */}
          <div className="relative">
            <select
              value={targetScope}
              onChange={(e) => setTargetScope(e.target.value as any)}
              className="appearance-none bg-[#121522] border border-[#1e2336] hover:border-[#2f3650] text-[10px] text-slate-300 font-medium pl-2 pr-4.5 py-1 rounded-md cursor-pointer focus:outline-none transition"
            >
              <option value="clip">Clip</option>
              <option value="timeline">Timeline</option>
            </select>
            <ChevronDown className="w-2.5 h-2.5 text-slate-400 absolute right-1.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>

          {/* Bypass Grade Toggle (Eye Icon) */}
          <button
            type="button"
            onClick={handleToggleBypass}
            className={`p-1 rounded-md border transition cursor-pointer ${
              isBypassed
                ? "bg-amber-950/30 text-amber-400 border-amber-500/30 hover:bg-amber-950/50"
                : "bg-[#121522] hover:bg-[#1a1e30] text-slate-400 hover:text-slate-200 border-[#1e2336]"
            }`}
            title={isBypassed ? "Grade Bypassed (Click to Enable)" : "Bypass Grade Preview"}
          >
            {isBypassed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
          </button>

          {/* More Options Dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setIsMenuOpen((p) => !p)}
              className="p-1 rounded-md bg-[#121522] hover:bg-[#1a1e30] text-slate-400 hover:text-slate-200 border border-[#1e2336] transition cursor-pointer"
              title="More Actions"
            >
              <MoreVertical className="w-3.5 h-3.5" />
            </button>

            {isMenuOpen && (
              <div
                className="absolute right-0 top-full mt-1 w-44 rounded-lg bg-[#10131e] border border-[#202538] shadow-2xl py-1 z-50 text-[11px]"
                onMouseLeave={() => setIsMenuOpen(false)}
              >
                <button
                  type="button"
                  onClick={() => {
                    setIsSaveModalOpen(true);
                    setIsMenuOpen(false);
                  }}
                  className="w-full px-3 py-1.5 text-left text-slate-300 hover:bg-[#1b2033] hover:text-white transition flex items-center gap-2 cursor-pointer"
                >
                  <FolderDown className="w-3.5 h-3.5 text-slate-400" />
                  <span>Save Grade as LUT</span>
                </button>
                <button
                  type="button"
                  onClick={handleCreateLutFromGrade}
                  className="w-full px-3 py-1.5 text-left text-slate-300 hover:bg-[#1b2033] hover:text-white transition flex items-center gap-2 cursor-pointer"
                >
                  <Wand2 className="w-3.5 h-3.5 text-indigo-400" />
                  <span>Create LUT from Grade</span>
                </button>
                <div className="h-px bg-[#1a1e2e] my-1" />
                <button
                  type="button"
                  onClick={() => {
                    handleResetAll();
                    setIsMenuOpen(false);
                  }}
                  className="w-full px-3 py-1.5 text-left text-rose-400 hover:bg-rose-950/30 transition flex items-center gap-2 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset All Color Grades</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 2. SUB-TABS (Segmented quiet studio control) */}
      <div className="px-2.5 pt-2 pb-1 shrink-0">
        <div className="flex items-center p-0.5 rounded-lg bg-[#0e1018] border border-[#181b29] text-[11px] font-medium">
          <button
            type="button"
            onClick={() => setActiveTab("grade")}
            className={`flex-1 py-1 px-2 rounded-md flex items-center justify-center gap-1.5 transition cursor-pointer ${
              activeTab === "grade"
                ? "bg-[#1c2133] text-slate-100 shadow-xs border border-white/[0.08]"
                : "text-slate-400 hover:text-slate-200 hover:bg-[#131622]"
            }`}
          >
            <Sliders className="w-3 h-3 text-indigo-400" />
            <span>Grade</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("luts")}
            className={`flex-1 py-1 px-2 rounded-md flex items-center justify-center gap-1.5 transition cursor-pointer ${
              activeTab === "luts"
                ? "bg-[#1c2133] text-slate-100 shadow-xs border border-white/[0.08]"
                : "text-slate-400 hover:text-slate-200 hover:bg-[#131622]"
            }`}
          >
            <Box className="w-3 h-3 text-slate-400" />
            <span>LUTs</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("create")}
            className={`flex-1 py-1 px-2 rounded-md flex items-center justify-center gap-1.5 transition cursor-pointer ${
              activeTab === "create"
                ? "bg-[#1c2133] text-slate-100 shadow-xs border border-white/[0.08]"
                : "text-slate-400 hover:text-slate-200 hover:bg-[#131622]"
            }`}
          >
            <Sparkles className="w-3 h-3 text-indigo-400" />
            <span>Create LUT</span>
          </button>
        </div>
      </div>

      {/* 3. ACTIVE TAB WORKSPACE CONTENT */}
      {activeTab === "grade" && (
        <GradePanel
          grade={clipGrade}
          onChangeGrade={handleChangeGrade}
          onCommit={handleCommit}
          onNavigateToLuts={() => setActiveTab("luts")}
          selectedClip={selectedClip}
        />
      )}

      {activeTab === "luts" && (
        <LUTBrowser
          activeLutName={clipGrade.lutName}
          lutIntensity={clipGrade.lutIntensity ?? 100}
          onApplyLut={handleApplyLut}
          onUpdateIntensity={(val) => {
            handleChangeGrade({ lutIntensity: val });
            handleCommit();
          }}
          onImportCubeFile={(file) => {
            const reader = new FileReader();
            reader.onload = (e) => {
              const text = e.target?.result as string;
              if (text) {
                const name = file.name.replace(/\.cube$/i, "");
                handleApplyLut({
                  id: `lut_imported_${Date.now()}`,
                  name,
                  category: "custom",
                  description: "Imported 3D Cube LUT",
                  cubeData: text,
                });
              }
            };
            reader.readAsText(file);
          }}
        />
      )}

      {activeTab === "create" && (
        <LUTCreateWorkspace
          initialGrade={clipGrade}
          onApplyCreatedLut={handleApplyLut}
        />
      )}

      {/* 4. SAVE CURRENT GRADE AS LUT DIALOG */}
      <SaveLutDialog
        isOpen={isSaveModalOpen}
        onClose={() => setIsSaveModalOpen(false)}
        currentGrade={clipGrade}
        onLutSaved={(savedLut) => {
          handleApplyLut(savedLut);
        }}
      />
    </div>
  );
}
