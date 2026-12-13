import React, { useState, useCallback } from "react";
import { GradePanel } from "./GradePanel";
import { SaveLutDialog } from "./SaveLutDialog";
import { DEFAULT_CLEAN_GRADE } from "#/lib/openrv-color";
import type { TimelineClip, ClipColorGrade } from "@/types/editor";
import type { LutItem } from "@/lib/lut-generator";

interface ColorWorkspaceProps {
  selectedClip: TimelineClip | null;
  onUpdateColorGrade: (grade: ClipColorGrade) => void;
}

export function ColorWorkspace({
  selectedClip,
  onUpdateColorGrade,
}: ColorWorkspaceProps) {
  const [targetScope, setTargetScope] = useState<"clip" | "timeline">("clip");
  const [isSaveModalOpen, setIsSaveModalOpen] = useState(false);

  // Extract active color grade or fallback defaults
  const clipGrade: ClipColorGrade = selectedClip?.colorGrade || { ...DEFAULT_CLEAN_GRADE };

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
    // Updates are continuously emitted via handleChangeGrade.
    // Do NOT push stale closure clipGrade back to avoid race conditions.
  }, []);

  // Remove: Completely clears and removes the color grade from clip
  const handleRemoveGrade = () => {
    const cleared: ClipColorGrade = {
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
      whites: 0,
      blacks: 0,
      target: undefined,
      enabled: false,
    };
    onUpdateColorGrade(cleared);
  };

  // Restore: Resets adjustments back to clean original Rec.709 state while remaining enabled
  const handleResetAll = () => {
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
      whites: 0,
      blacks: 0,
      target: targetScope,
      enabled: true,
    };
    onUpdateColorGrade(clean);
  };

  const handleApplyLut = (lut: LutItem) => {
    const pGrade = (lut.grade || {}) as any;
    const nextGrade: ClipColorGrade = {
      ...clipGrade,
      presetName: lut.name,
      lutName: lut.name,
      lutCategory: lut.category,
      lutCubeData: lut.cubeData,
      lutIntensity: 100,
      lutGrade: pGrade,
      filterCss: lut.previewFilterCss,
      target: targetScope,
      enabled: true,
    };

    if (pGrade.exposure !== undefined) nextGrade.exposure = pGrade.exposure;
    if (pGrade.contrast !== undefined) nextGrade.contrast = pGrade.contrast;
    if (pGrade.brightness !== undefined) nextGrade.brightness = pGrade.brightness;
    if (pGrade.highlights !== undefined) nextGrade.highlights = pGrade.highlights;
    if (pGrade.shadows !== undefined) nextGrade.shadows = pGrade.shadows;
    if (pGrade.whites !== undefined) nextGrade.whites = pGrade.whites;
    if (pGrade.blacks !== undefined) nextGrade.blacks = pGrade.blacks;
    if (pGrade.temperature !== undefined) nextGrade.temperature = pGrade.temperature;
    if (pGrade.tint !== undefined) nextGrade.tint = pGrade.tint;
    if (pGrade.saturation !== undefined) nextGrade.saturation = pGrade.saturation > 100 ? pGrade.saturation - 100 : pGrade.saturation;
    if (pGrade.vibrance !== undefined) nextGrade.vibrance = pGrade.vibrance;

    if (pGrade.lift) nextGrade.lift = typeof pGrade.lift === "object" ? pGrade.lift : { x: 0, y: 0, luma: pGrade.liftLuma ? pGrade.liftLuma / 100 : 0 };
    if (pGrade.gamma || pGrade.gammaWheel) {
      const g = pGrade.gammaWheel || pGrade.gamma;
      nextGrade.gammaWheel = typeof g === "object" ? g : { x: 0, y: 0, luma: pGrade.gammaLuma ? pGrade.gammaLuma / 100 : 0 };
      nextGrade.gamma = nextGrade.gammaWheel;
    }
    if (pGrade.gain) nextGrade.gain = typeof pGrade.gain === "object" ? pGrade.gain : { x: 0, y: 0, luma: pGrade.gainLuma ? pGrade.gainLuma / 100 : 0 };
    if (pGrade.offset) nextGrade.offset = typeof pGrade.offset === "object" ? pGrade.offset : { x: 0, y: 0, luma: 0 };
    if (pGrade.curves) nextGrade.curves = JSON.parse(JSON.stringify(pGrade.curves));

    onUpdateColorGrade(nextGrade);
  };

  return (
    <div className="flex-1 flex flex-col h-full bg-[#101116] text-zinc-200 overflow-hidden select-none">
      {/* 1. CONSOLIDATED GRADE PANEL (Header integrated into top toolbar) */}
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-[#101116]">
        <GradePanel
          grade={clipGrade}
          onChangeGrade={handleChangeGrade}
          onCommit={handleCommit}
          onReset={handleResetAll}
          onRemoveGrade={handleRemoveGrade}
          onSaveLook={() => setIsSaveModalOpen(true)}
          isBypassed={isBypassed}
          onToggleBypass={handleToggleBypass}
          selectedClip={selectedClip}
        />
      </div>

      {/* 2. SAVE CURRENT GRADE AS LUT DIALOG */}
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
