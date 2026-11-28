import React, { useState, useMemo, useRef, useEffect } from "react";
import {
  Search,
  Plus,
  Check,
  Upload,
  Layers,
  Film,
  Trash2,
  ChevronDown,
  ChevronRight,
  X,
  Video,
  ZoomIn,
  MoveHorizontal,
  Compass,
  RotateCw,
  ArrowLeftRight,
  Crop,
  Eye,
  EyeOff,
  Lock,
  Unlock,
  Copy,
  ArrowUp,
  ArrowDown,
  AlignLeft,
  AlignCenterHorizontal,
  AlignRight,
  AlignStartVertical,
  AlignCenterVertical,
  AlignEndVertical,
  Columns,
  Rows,
  Link2,
  Link2Off,
  Move,
  LayoutGrid,
  SlidersHorizontal,
} from "lucide-react";
import { StepperPill } from "@/components/ui/stepper-pill";
import { SliderRow } from "@/components/ui/slider-row";
import { toast } from "sonner";
import {
  DEFAULT_STAGE_PRESETS,
  CAMERA_MOTION_PRESETS,
  type CameraMotionPreset,
  getCustomStagePresets,
  saveCustomStagePreset,
  deleteCustomStagePreset,
  autoAssignSlots,
  alignStageSlots,
  reorderStageSlot,
  duplicateStageSlot,
  createNewStageSlot,
  fitStageSlotsToMedia,
  normalizeStageSlot,
  type StageAlignmentType,
} from "@/lib/stage-presets";
import type {
  StagePreset,
  StageSlot,
  UploadedMedia,
  TimelineClip,
  TimelineTrack,
} from "@/types/editor";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";

interface StagePanelProps {
  mediaList: UploadedMedia[];
  clips: TimelineClip[];
  tracks: TimelineTrack[];
  currentTime: number;
  onApplyStageNode: (preset: StagePreset, slots: StageSlot[], duration?: number) => void;
  onApplyCameraMotion?: (motion: CameraMotionPreset) => void;
  onUploadMedia?: (files: FileList | null) => void;
  activeStageClip?: TimelineClip | null;
  onCloseInspector?: () => void;
  onUpdateStageSlots?: (clipId: string, slots: StageSlot[], presetId?: string, presetName?: string, recordUndo?: boolean) => void;
  onAssignMediaToSlotTrack?: (
    stageClipId: string,
    slotId: string,
    media: { name: string; url: string; type?: "video" | "image"; id?: string }
  ) => void;
  selectedSlotIds?: string[];
  onSelectSlotIds?: (ids: string[]) => void;
}

export function StagePanel({
  mediaList,
  clips,
  tracks,
  currentTime,
  onApplyStageNode,
  onApplyCameraMotion,
  onUploadMedia,
  activeStageClip,
  onCloseInspector,
  onUpdateStageSlots,
  onAssignMediaToSlotTrack,
  selectedSlotIds = [],
  onSelectSlotIds,
}: StagePanelProps) {
  // Custom presets stored in localStorage
  const [customPresets, setCustomPresets] = useState<StagePreset[]>(() =>
    getCustomStagePresets()
  );

  const allPresets = useMemo(() => {
    return [...customPresets, ...DEFAULT_STAGE_PRESETS];
  }, [customPresets]);

  // Accordion open/collapse states for organizing
  const [isPresetsOpen, setIsPresetsOpen] = useState(true);
  const [isCameraMotionOpen, setIsCameraMotionOpen] = useState(true);
  const [isLayersOpen, setIsLayersOpen] = useState(true);
  const [isInspectorSectionOpen, setIsInspectorSectionOpen] = useState(true);
  const [isSwitchGridOpen, setIsSwitchGridOpen] = useState(true);
  const [isAssignmentOpen, setIsAssignmentOpen] = useState(true);
  const [inspectorTab, setInspectorTab] = useState<"general" | "layout">("general");

  // Search query
  const [searchQuery, setSearchQuery] = useState("");

  // Determine if in Inspector mode (when a stage clip is selected on the timeline)
  const isInspectorMode = Boolean(activeStageClip);

  // Selected preset for inspector
  const currentPresetId =
    activeStageClip?.stagePresetId || DEFAULT_STAGE_PRESETS[1].id;
  const activePreset = useMemo(() => {
    return allPresets.find((p) => p.id === currentPresetId) || DEFAULT_STAGE_PRESETS[1];
  }, [allPresets, currentPresetId]);

  // Current slot assignments for the active stage clip
  const currentSlots = useMemo<StageSlot[]>(() => {
    if (activeStageClip?.stageSlots && activeStageClip.stageSlots.length > 0) {
      return activeStageClip.stageSlots;
    }
    return activePreset.slots.map((s) => ({ ...s }));
  }, [activeStageClip, activePreset]);

  // Active slot popover target
  const [activePopoverSlotId, setActivePopoverSlotId] = useState<string | null>(null);
  const fileUploadInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadTargetSlotId, setUploadTargetSlotId] = useState<string | null>(null);

  // Switch preset of the selected stage block on the timeline
  const handleSwitchPresetInInspector = (preset: StagePreset) => {
    if (!activeStageClip) return;
    const heroSlot = currentSlots.find((s) => s.shortLabel === "H" || s.slotId === "s1" || s.trackId === "v1");
    const nonHeroSlots = currentSlots.filter((s) => s !== heroSlot);

    const newSlots = preset.slots.map((slot, index) => {
      let defaultTrack = `v${index + 1}`;
      let matchedSourceSlot = currentSlots[index];

      if (slot.shortLabel === "H") {
        defaultTrack = heroSlot?.trackId || "v1";
        matchedSourceSlot = heroSlot || currentSlots[0];
      } else {
        const nonHeroIdx = preset.slots.filter((s, i) => i < index && s.shortLabel !== "H").length;
        matchedSourceSlot = nonHeroSlots[nonHeroIdx];
        defaultTrack = matchedSourceSlot?.trackId || `v${nonHeroIdx + 2}`;
      }

      return normalizeStageSlot({
        ...slot,
        trackId: matchedSourceSlot?.trackId || defaultTrack,
        mediaId: matchedSourceSlot?.mediaId,
        mediaUrl: matchedSourceSlot?.mediaUrl,
        mediaName: matchedSourceSlot?.mediaName,
        cropMode: matchedSourceSlot?.cropMode || "contain",
      });
    });

    if (onUpdateStageSlots) {
      onUpdateStageSlots(activeStageClip.id, newSlots, preset.id, preset.name);
    }
  };

  // Orientation & Arrangement Toggles
  const handleToggleOrientation = () => {
    if (!activeStageClip) return;
    const orientationMap: Record<string, string> = {
      "basic-2col": "basic-2row",
      "basic-2row": "basic-2col",
      "basic-3col": "basic-3row",
      "basic-3row": "basic-3col",
      "basic-4col": "basic-4row",
      "basic-4row": "basic-4col",
      "split-hero-left": "split-hero-top",
      "split-hero-top": "split-hero-left",
      "split-hero-right": "split-hero-bottom",
      "split-hero-bottom": "split-hero-right",
      "split-pip-br": "split-pip-tr",
      "split-pip-tr": "split-pip-br",
    };

    const targetId = orientationMap[activePreset.id];
    if (targetId) {
      const targetPreset = allPresets.find((p) => p.id === targetId);
      if (targetPreset) {
        handleSwitchPresetInInspector(targetPreset);
        return;
      }
    }

    const swapped = currentSlots.map((s) => ({
      ...s,
      rect: {
        x: s.rect.y,
        y: s.rect.x,
        width: s.rect.height,
        height: s.rect.width,
      },
    }));
    if (onUpdateStageSlots) {
      onUpdateStageSlots(activeStageClip.id, swapped, activePreset.id, `${activePreset.name} (Rotated)`);
    }
  };

  const handleSwapSlots = () => {
    if (!activeStageClip || currentSlots.length < 2) return;
    if (activePreset.id === "split-hero-left") {
      const heroRight = allPresets.find((p) => p.id === "split-hero-right");
      if (heroRight) {
        handleSwitchPresetInInspector(heroRight);
        return;
      }
    } else if (activePreset.id === "split-hero-right") {
      const heroLeft = allPresets.find((p) => p.id === "split-hero-left");
      if (heroLeft) {
        handleSwitchPresetInInspector(heroLeft);
        return;
      }
    }

    const updated = [...currentSlots];
    const tempRect = { ...updated[0].rect };
    updated[0].rect = { ...updated[1].rect };
    updated[1].rect = tempRect;

    if (onUpdateStageSlots) {
      onUpdateStageSlots(activeStageClip.id, updated, activePreset.id, `${activePreset.name} (Flipped)`);
    }
  };

  const handleToggleCropMode = () => {
    if (!activeStageClip) return;
    const nextMode: "contain" | "cover" = currentSlots[0]?.cropMode === "contain" ? "cover" : "contain";
    const updated = currentSlots.map((s) => ({
      ...s,
      cropMode: nextMode,
      content_offset_x: 0,
      content_offset_y: 0,
      content_scale: 1.0,
    }));
    if (onUpdateStageSlots) {
      onUpdateStageSlots(activeStageClip.id, updated, undefined, undefined, true);
    }
  };

  const handleSetSlotCropMode = (
    slotId: string,
    mode: "contain" | "cover" | "stretch",
    recordUndo: boolean = false
  ) => {
    if (!activeStageClip) return;
    const updated = currentSlots.map((s) => {
      if (s.slotId !== slotId) return s;
      return {
        ...s,
        cropMode: mode,
        content_offset_x: 0,
        content_offset_y: 0,
        content_scale: 1.0,
      };
    });
    if (onUpdateStageSlots) {
      onUpdateStageSlots(activeStageClip.id, updated, undefined, undefined, recordUndo);
    }
  };

  // Add a 6.0s Stage block directly to the timeline from library
  const handleAddPresetToTimeline = (preset: StagePreset) => {
    const assigned = autoAssignSlots(preset, mediaList, tracks, clips);
    // 6 seconds default duration as requested
    onApplyStageNode(preset, assigned, 6.0);
  };

  // Add camera motion block / apply camera motion
  const handleAddCameraMotion = (motion: CameraMotionPreset) => {
    if (onApplyCameraMotion) {
      onApplyCameraMotion(motion);
    }
  };

  // Slot Assignment Actions
  const handleAssignTrackToSlot = (slotId: string, trackId: string | null) => {
    if (!activeStageClip) return;
    const track = trackId ? tracks.find((t) => t.id === trackId) : null;
    const clipOnTrack = trackId ? clips.find((c) => c.trackId === trackId) : null;

    const updatedSlots = currentSlots.map((s) => {
      if (s.slotId !== slotId) return s;
      return {
        ...s,
        trackId: trackId || undefined,
        mediaId: undefined,
        mediaUrl: clipOnTrack?.url,
        mediaName: clipOnTrack?.name || track?.name,
      };
    });

    if (onUpdateStageSlots) {
      onUpdateStageSlots(activeStageClip.id, updatedSlots);
    }
    setActivePopoverSlotId(null);
  };

  const handleAssignMediaToSlot = (slotId: string, media: UploadedMedia) => {
    if (!activeStageClip) return;
    if (onAssignMediaToSlotTrack) {
      onAssignMediaToSlotTrack(activeStageClip.id, slotId, {
        id: media.id,
        name: media.name,
        url: media.url,
        type: media.type,
      });
    } else {
      const updatedSlots = currentSlots.map((s) => {
        if (s.slotId !== slotId) return s;
        return {
          ...s,
          mediaId: media.id,
          mediaUrl: media.url,
          mediaName: media.name,
          trackId: undefined,
        };
      });

      if (onUpdateStageSlots) {
        onUpdateStageSlots(activeStageClip.id, updatedSlots);
      }
    }
    setActivePopoverSlotId(null);
  };

  // Direct file upload handler
  const handleSlotUploadChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0 || !uploadTargetSlotId || !activeStageClip) return;

    if (onUploadMedia) {
      onUploadMedia(files);
    }

    const file = files[0];
    const objectUrl = URL.createObjectURL(file);
    const isImg = file.type.startsWith("image/");

    if (onAssignMediaToSlotTrack) {
      onAssignMediaToSlotTrack(activeStageClip.id, uploadTargetSlotId, {
        name: file.name,
        url: objectUrl,
        type: isImg ? "image" : "video",
      });
    } else {
      const updatedSlots = currentSlots.map((s) => {
        if (s.slotId !== uploadTargetSlotId) return s;
        return {
          ...s,
          mediaUrl: objectUrl,
          mediaName: file.name,
          trackId: undefined,
        };
      });

      if (onUpdateStageSlots) {
        onUpdateStageSlots(activeStageClip.id, updatedSlots);
      }
    }
    setActivePopoverSlotId(null);
    e.target.value = "";
  };

  // Filtered Presets for library
  const filteredPresets = useMemo(() => {
    if (!searchQuery.trim()) return allPresets;
    const q = searchQuery.toLowerCase();
    return allPresets.filter(
      (p) => p.name.toLowerCase().includes(q) || p.description.toLowerCase().includes(q)
    );
  }, [allPresets, searchQuery]);

  // Helper for preset visual theme colors (matching Loupe's native dark neutral theme)
  const getPresetTheme = (_id: string) => {
    return {
      gradient: "bg-[#101116]",
      border: "border-[#24252d]",
      slotBg: "bg-[#1e2029] border-[#2e303b] text-zinc-300",
    };
  };

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden bg-[#101116] select-none text-zinc-200">
      {/* Hidden file input for slot media upload */}
      <input
        ref={fileUploadInputRef}
        type="file"
        accept="video/*,image/*"
        className="hidden"
        onChange={handleSlotUploadChange}
      />

      {/* ========================================================================= */}
      {/* CASE 1: INSPECTOR VIEW (Native Loupe Color Grading UI Tokens)            */}
      {/* ========================================================================= */}
      {isInspectorMode && activeStageClip ? (
        <div className="flex-1 flex flex-col h-full overflow-y-auto p-3 space-y-3">
          {/* Breadcrumb Header */}
          <div className="flex items-center justify-between border-b border-[#24252d] pb-2">
            <div>
              <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200 tracking-tight">
                <span className="text-zinc-400">Grid /</span>
                <span className="text-white">{activePreset.name}</span>
              </div>
              <div className="text-[10px] font-mono text-zinc-500 mt-0.5">
                {activeStageClip.duration.toFixed(1)}s
              </div>
            </div>

            {onCloseInspector && (
              <button
                onClick={onCloseInspector}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.04] transition cursor-pointer"
                title="Close Inspector"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* PRIMARY TABS: [ General ] [ Layout & Sources ] matching ClipInspectorPanel */}
          <div className="relative flex items-center bg-[#0d0e11] p-1 rounded-xl border border-[#1f2026]">
            {/* Animated sliding indicator pill in neutral dark grey */}
            <div
              className={`absolute top-1 bottom-1 w-[calc(50%-4px)] rounded-lg bg-[#24252c] border border-zinc-600/50 shadow-xs transition-all duration-200 ease-out pointer-events-none ${
                inspectorTab === "general" ? "left-1" : "left-[calc(50%+2px)]"
              }`}
            />
            <button
              type="button"
              onClick={() => setInspectorTab("general")}
              className={`relative z-10 flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition cursor-pointer ${
                inspectorTab === "general" ? "text-white" : "text-zinc-400 hover:text-white"
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-zinc-300" />
              <span>General</span>
            </button>

            <button
              type="button"
              onClick={() => setInspectorTab("layout")}
              className={`relative z-10 flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition cursor-pointer ${
                inspectorTab === "layout" ? "text-white" : "text-zinc-400 hover:text-white"
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5 text-zinc-300" />
              <span>Layout & Sources</span>
            </button>
          </div>

          {inspectorTab === "general" ? (
            <div className="space-y-3">
              {/* Orientation & Adjustment Bar (Segmented Control matching GradePanel) */}
              <div className="flex items-center gap-1 p-1 bg-[#16171d] rounded-lg border border-[#24252d]">
                <button
                  onClick={handleToggleOrientation}
                  className="flex-1 py-1 px-2 rounded-md text-zinc-400 hover:text-white hover:bg-white/[0.04] text-[11px] font-medium flex items-center justify-center gap-1.5 transition cursor-pointer"
                  title="Toggle horizontal rows vs vertical columns orientation"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  <span>Orientation</span>
                </button>

                <button
                  onClick={handleSwapSlots}
                  className="flex-1 py-1 px-2 rounded-md text-zinc-400 hover:text-white hover:bg-white/[0.04] text-[11px] font-medium flex items-center justify-center gap-1.5 transition cursor-pointer"
                  title="Swap slot positions (flip left/right or top/bottom)"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                  <span>Swap</span>
                </button>

                <button
                  onClick={handleToggleCropMode}
                  className="py-1 px-2 rounded-md text-zinc-400 hover:text-white hover:bg-white/[0.04] text-[11px] font-medium flex items-center justify-center gap-1.5 transition cursor-pointer"
                  title="Toggle Cover (Fill Frame) vs Fit (Entire Image)"
                >
                  <Crop className="w-3.5 h-3.5" />
                  <span>{currentSlots[0]?.cropMode === "contain" ? "Fit" : "Cover"}</span>
                </button>
              </div>

              {/* COMPOSITION OBJECTS & LAYER MANAGER (Collapsible Card with Icon Header) */}
              <div className="rounded-xl bg-[#16171d] border border-[#24252d] overflow-hidden">
                <div
                  onClick={() => setIsLayersOpen((p) => !p)}
                  className="px-3.5 py-2.5 flex items-center justify-between cursor-pointer hover:bg-white/[0.02] transition"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Layers className="w-3.5 h-3.5 text-zinc-300 shrink-0" />
                    <span className="text-xs font-bold text-white tracking-tight truncate">
                      Layers ({currentSlots.length})
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => {
                        const { slots: nextSlots, newSlotId } = createNewStageSlot(currentSlots);
                        onUpdateStageSlots?.(activeStageClip.id, nextSlots, undefined, undefined, true);
                        onSelectSlotIds?.([newSlotId]);
                        setIsLayersOpen(true);
                      }}
                      className="flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#24252d] hover:bg-[#2e303b] border border-[#343644] text-zinc-200 hover:text-white text-[10px] font-medium cursor-pointer transition"
                      title="Add new video object to composition"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Add Object</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsLayersOpen((p) => !p)}
                      className="text-zinc-400 hover:text-white transition p-0.5"
                    >
                      <ChevronDown
                        className={`w-3.5 h-3.5 transition-transform ${
                          isLayersOpen ? "" : "-rotate-90"
                        }`}
                      />
                    </button>
                  </div>
                </div>

                {isLayersOpen && (
                  <div className="px-3 pb-3 pt-1 space-y-2 border-t border-[#1e1f27]">
            {/* Layer List (top z-index first) */}
            <div className="space-y-1 max-h-40 overflow-y-auto pr-0.5">
              {[...currentSlots]
                .map((s, i) => ({ s, i }))
                .sort((a, b) => (b.s.zIndex ?? b.i) - (a.s.zIndex ?? a.i))
                .map(({ s: slot }) => {
                  const isSel = selectedSlotIds.includes(slot.slotId);
                  const isHidden = slot.visible === false;
                  return (
                    <div
                      key={slot.slotId}
                      onClick={(e) => {
                        if (e.shiftKey || e.metaKey || e.ctrlKey) {
                          const exists = selectedSlotIds.includes(slot.slotId);
                          onSelectSlotIds?.(
                            exists
                              ? selectedSlotIds.filter((id) => id !== slot.slotId)
                              : [...selectedSlotIds, slot.slotId]
                          );
                        } else {
                          onSelectSlotIds?.([slot.slotId]);
                        }
                      }}
                      className={`flex items-center justify-between px-2 py-1.5 rounded-lg border text-[11px] cursor-pointer transition ${
                        isSel
                          ? "bg-[#24252d] border-zinc-500 text-white"
                          : "bg-[#14151a] hover:bg-[#1a1b22] border-[#24252d] text-zinc-400 hover:text-zinc-200"
                      } ${isHidden ? "opacity-50" : ""}`}
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-[9px] font-mono px-1 rounded bg-white/10 text-zinc-300 shrink-0">
                          {slot.trackId?.toUpperCase() || "OBJ"}
                        </span>
                        <span className="truncate font-medium">{slot.label}</span>
                      </div>

                      <div className="flex items-center gap-0.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => {
                            const next = reorderStageSlot(currentSlots, slot.slotId, "forward");
                            onUpdateStageSlots?.(activeStageClip.id, next, undefined, undefined, true);
                          }}
                          className="p-1 rounded hover:bg-white/10 text-zinc-400 hover:text-white cursor-pointer"
                          title="Bring Forward"
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const next = reorderStageSlot(currentSlots, slot.slotId, "backward");
                            onUpdateStageSlots?.(activeStageClip.id, next, undefined, undefined, true);
                          }}
                          className="p-1 rounded hover:bg-white/10 text-zinc-400 hover:text-white cursor-pointer"
                          title="Send Backward"
                        >
                          <ArrowDown className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const next = currentSlots.map((item) =>
                              item.slotId === slot.slotId
                                ? { ...item, visible: item.visible === false }
                                : item
                            );
                            onUpdateStageSlots?.(activeStageClip.id, next, undefined, undefined, true);
                          }}
                          className="p-1 rounded hover:bg-white/10 text-zinc-400 hover:text-white cursor-pointer"
                          title={isHidden ? "Show Layer" : "Hide Layer"}
                        >
                          {isHidden ? <EyeOff className="w-3 h-3 text-rose-400" /> : <Eye className="w-3 h-3" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const next = currentSlots.map((item) =>
                              item.slotId === slot.slotId ? { ...item, locked: !item.locked } : item
                            );
                            onUpdateStageSlots?.(activeStageClip.id, next, undefined, undefined, true);
                          }}
                          className="p-1 rounded hover:bg-white/10 text-zinc-400 hover:text-white cursor-pointer"
                          title={slot.locked ? "Unlock Object" : "Lock Object"}
                        >
                          {slot.locked ? <Lock className="w-3 h-3 text-amber-400" /> : <Unlock className="w-3 h-3" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const { slots: next, newSlotId } = duplicateStageSlot(currentSlots, slot.slotId);
                            onUpdateStageSlots?.(activeStageClip.id, next, undefined, undefined, true);
                            onSelectSlotIds?.([newSlotId]);
                          }}
                          className="p-1 rounded hover:bg-white/10 text-zinc-400 hover:text-white cursor-pointer"
                          title="Duplicate Object"
                        >
                          <Copy className="w-3 h-3" />
                        </button>
                        {currentSlots.length > 1 && (
                          <button
                            type="button"
                            onClick={() => {
                              const next = currentSlots.filter((item) => item.slotId !== slot.slotId);
                              onUpdateStageSlots?.(activeStageClip.id, next, undefined, undefined, true);
                              onSelectSlotIds?.(selectedSlotIds.filter((id) => id !== slot.slotId));
                            }}
                            className="p-1 rounded hover:bg-rose-500/20 text-zinc-400 hover:text-rose-400 cursor-pointer"
                            title="Delete Object"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
            </div>

            {/* Align & Distribute Bar (when 1+ objects selected) */}
            {selectedSlotIds.length > 0 && (
              <div className="flex items-center justify-between gap-1 p-1 rounded-lg bg-[#16171d] border border-[#24252d]">
                {(
                  [
                    { id: "left", icon: AlignLeft, label: "Align Left" },
                    { id: "center-h", icon: AlignCenterHorizontal, label: "Center Horizontal" },
                    { id: "right", icon: AlignRight, label: "Align Right" },
                    { id: "top", icon: AlignStartVertical, label: "Align Top" },
                    { id: "center-v", icon: AlignCenterVertical, label: "Center Vertical" },
                    { id: "bottom", icon: AlignEndVertical, label: "Align Bottom" },
                    { id: "distribute-h", icon: Columns, label: "Distribute Horizontally (3+)" },
                    { id: "distribute-v", icon: Rows, label: "Distribute Vertically (3+)" },
                  ] as { id: StageAlignmentType; icon: any; label: string }[]
                ).map(({ id, icon: Icon, label }) => {
                  const disabled = (id === "distribute-h" || id === "distribute-v") && selectedSlotIds.length < 3;
                  return (
                    <button
                      key={id}
                      type="button"
                      disabled={disabled}
                      onClick={() => {
                        const next = alignStageSlots(currentSlots, selectedSlotIds, id);
                        onUpdateStageSlots?.(activeStageClip.id, next, undefined, undefined, true);
                      }}
                      className={`p-1 rounded transition ${
                        disabled
                          ? "opacity-30 cursor-not-allowed text-zinc-600"
                          : "hover:bg-white/10 text-zinc-300 hover:text-white cursor-pointer"
                      }`}
                      title={label}
                    >
                      <Icon className="w-3.5 h-3.5" />
                    </button>
                  );
                })}
              </div>
            )}
                  </div>
                )}
              </div>

          {/* CONTEXTUAL OBJECT TRANSFORM INSPECTOR (Collapsible Properties Box) */}
          {selectedSlotIds.length === 1 ? (() => {
            const selSlot = currentSlots.find((s) => s.slotId === selectedSlotIds[0]);
            if (!selSlot) return null;

            const updateSelectedSlot = (patch: Partial<StageSlot>, recordUndo = false) => {
              const next = currentSlots.map((s) =>
                s.slotId === selSlot.slotId ? { ...s, ...patch } : s
              );
              onUpdateStageSlots?.(activeStageClip.id, next, undefined, undefined, recordUndo);
            };

            const updateRect = (rectPatch: Partial<StageSlot["rect"]>, recordUndo = false) => {
              updateSelectedSlot({ rect: { ...selSlot.rect, ...rectPatch } }, recordUndo);
            };

            return (
              <div className="rounded-xl bg-[#16171d] border border-[#24252d] overflow-hidden">
                {/* Header matching Transform card */}
                <div
                  onClick={() => setIsInspectorSectionOpen((p) => !p)}
                  className="px-3.5 py-2.5 flex items-center justify-between cursor-pointer hover:bg-white/[0.02] transition"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Move className="w-3.5 h-3.5 text-zinc-300 shrink-0" />
                    <span className="text-xs font-bold text-white tracking-tight truncate">
                      Properties: {selSlot.label}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => setIsInspectorSectionOpen((p) => !p)}
                      className="text-zinc-400 hover:text-white transition p-0.5"
                    >
                      <ChevronDown
                        className={`w-3.5 h-3.5 transition-transform ${
                          isInspectorSectionOpen ? "" : "-rotate-90"
                        }`}
                      />
                    </button>
                  </div>
                </div>

                {isInspectorSectionOpen && (
                  <div className="px-3 pb-3 pt-1 space-y-2.5 border-t border-[#1e1f27]">
                    {/* Row 1: Position X / Y */}
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs text-zinc-300 font-medium w-13 shrink-0">Position</span>
                      <div className="flex-1 flex items-center gap-1.5 min-w-0">
                        <StepperPill
                          prefix="X"
                          value={Math.round((selSlot.rect.x ?? 0) * 10) / 10}
                          unit="%"
                          step={1}
                          min={0}
                          max={100}
                          decimals={1}
                          onChange={(val) => updateRect({ x: val })}
                        />
                        <StepperPill
                          prefix="Y"
                          value={Math.round((selSlot.rect.y ?? 0) * 10) / 10}
                          unit="%"
                          step={1}
                          min={0}
                          max={100}
                          decimals={1}
                          onChange={(val) => updateRect({ y: val })}
                        />
                      </div>
                    </div>

                    {/* Row 2: Size W / H with Aspect Lock Link */}
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs text-zinc-300 font-medium w-13 shrink-0">Size</span>
                      <div className="flex-1 flex items-center gap-1 min-w-0">
                        <StepperPill
                          prefix="W"
                          value={Math.round((selSlot.rect.width ?? 50) * 10) / 10}
                          unit="%"
                          step={1}
                          min={2}
                          max={100}
                          decimals={1}
                          onChange={(newW) => {
                            if (selSlot.aspectLocked && (selSlot.rect.width ?? 50) > 0) {
                              const ratio = (selSlot.rect.height ?? 100) / (selSlot.rect.width ?? 50);
                              updateRect({ width: newW, height: Number((newW * ratio).toFixed(1)) });
                            } else {
                              updateRect({ width: newW });
                            }
                          }}
                        />

                        <button
                          type="button"
                          onClick={() => updateSelectedSlot({ aspectLocked: !selSlot.aspectLocked }, true)}
                          className={`w-7 h-7.5 rounded-lg border transition cursor-pointer flex items-center justify-center shrink-0 ${
                            selSlot.aspectLocked
                              ? "bg-zinc-700 text-white border-zinc-500 shadow-xs"
                              : "bg-[#181920] text-zinc-400 border-[#282933] hover:text-white"
                          }`}
                          title={selSlot.aspectLocked ? "Proportions Locked" : "Proportions Unlocked"}
                        >
                          {selSlot.aspectLocked ? <Link2 className="w-3.5 h-3.5" /> : <Link2Off className="w-3.5 h-3.5" />}
                        </button>

                        <StepperPill
                          prefix="H"
                          value={Math.round((selSlot.rect.height ?? 100) * 10) / 10}
                          unit="%"
                          step={1}
                          min={2}
                          max={100}
                          decimals={1}
                          onChange={(newH) => {
                            if (selSlot.aspectLocked && (selSlot.rect.height ?? 100) > 0) {
                              const ratio = (selSlot.rect.width ?? 50) / (selSlot.rect.height ?? 100);
                              updateRect({ height: newH, width: Number((newH * ratio).toFixed(1)) });
                            } else {
                              updateRect({ height: newH });
                            }
                          }}
                        />
                      </div>
                    </div>

                    {/* Row 3: Rotation, Scale, Corner Radius */}
                    <div className="grid grid-cols-3 gap-1.5">
                      <StepperPill
                        prefix="Rot"
                        value={selSlot.rotation ?? 0}
                        unit="°"
                        step={1}
                        min={-180}
                        max={180}
                        onChange={(val) => updateSelectedSlot({ rotation: val })}
                      />
                      <StepperPill
                        prefix="Scale"
                        value={Number((selSlot.scaleX ?? 1).toFixed(2))}
                        unit=""
                        step={0.05}
                        min={0.1}
                        max={5}
                        decimals={2}
                        onChange={(val) => updateSelectedSlot({ scaleX: val, scaleY: val })}
                      />
                      <StepperPill
                        prefix="Rad"
                        value={selSlot.cornerRadius ?? 0}
                        unit="px"
                        step={1}
                        min={0}
                        max={100}
                        onChange={(val) => updateSelectedSlot({ cornerRadius: val })}
                      />
                    </div>

                    {/* Row 4: Opacity Slider */}
                    <SliderRow
                      label="Opacity"
                      labelWidth="w-13"
                      className="gap-2"
                      value={Math.round((selSlot.opacity ?? 1) * 100)}
                      unit="%"
                      min={0}
                      max={100}
                      step={1}
                      defaultValue={100}
                      onChange={(val) => updateSelectedSlot({ opacity: val / 100 })}
                    />

                    {/* Row 5: Fit segmented control */}
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs text-zinc-300 font-medium w-13 shrink-0">Fit</span>
                      <div className="flex-1 grid grid-cols-3 gap-1">
                        {(["contain", "cover", "stretch"] as const).map((mode) => {
                          const isActive = (selSlot.cropMode || "contain") === mode;
                          return (
                            <button
                              key={mode}
                              type="button"
                              onClick={() => {
                                handleSetSlotCropMode(selSlot.slotId, mode, true);
                                updateSelectedSlot({
                                  cropMode: mode,
                                  content_offset_x: 0,
                                  content_offset_y: 0,
                                  content_scale: 1.0,
                                });
                              }}
                              className={`py-1.5 px-2 rounded-lg text-xs font-medium capitalize cursor-pointer transition text-center ${
                                isActive
                                  ? "bg-[#282a35] text-white border border-zinc-600 shadow-xs font-semibold"
                                  : "bg-[#181920] text-zinc-400 border border-[#24252e] hover:bg-white/[0.04] hover:text-zinc-200"
                              }`}
                            >
                              {mode}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Row 6: Content Pan inside frame */}
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs text-zinc-300 font-medium w-13 shrink-0">Pan</span>
                      <div className="flex-1 flex items-center gap-1.5 min-w-0">
                        <StepperPill
                          prefix="X"
                          value={Math.round((selSlot.content_offset_x ?? 0) * 100)}
                          unit="%"
                          step={1}
                          min={-100}
                          max={100}
                          onChange={(val) => updateSelectedSlot({ content_offset_x: val / 100 })}
                        />
                        <StepperPill
                          prefix="Y"
                          value={Math.round((selSlot.content_offset_y ?? 0) * 100)}
                          unit="%"
                          step={1}
                          min={-100}
                          max={100}
                          onChange={(val) => updateSelectedSlot({ content_offset_y: val / 100 })}
                        />
                      </div>
                    </div>

                    {/* Row 7: Content Zoom Slider */}
                    <SliderRow
                      label="Zoom"
                      labelWidth="w-13"
                      className="gap-2"
                      value={Math.round((selSlot.content_scale ?? 1) * 100)}
                      unit="%"
                      min={50}
                      max={300}
                      step={1}
                      defaultValue={100}
                      onChange={(val) => updateSelectedSlot({ content_scale: Math.max(0.1, val / 100) })}
                    />

                    {/* Row 8: Quick Proportional Split Helper for 2-column compositions (70/30, 60/40, 50/50) */}
                    {currentSlots.length === 2 && (
                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#1e1f27]">
                        <span className="text-xs text-zinc-300 font-medium w-13 shrink-0">Split</span>
                        <div className="flex-1 grid grid-cols-4 gap-1">
                          {[
                            { label: "50/50", left: 50 },
                            { label: "60/40", left: 60 },
                            { label: "70/30", left: 70 },
                            { label: "30/70", left: 30 },
                          ].map((ratio) => (
                            <button
                              key={ratio.label}
                              type="button"
                              onClick={() => {
                                const next = [
                                  { ...currentSlots[0], rect: { x: 0, y: 0, width: ratio.left, height: 100 } },
                                  { ...currentSlots[1], rect: { x: ratio.left, y: 0, width: 100 - ratio.left, height: 100 } },
                                ];
                                onUpdateStageSlots?.(activeStageClip.id, next, undefined, undefined, true);
                              }}
                              className="py-1 px-1 rounded-lg bg-[#181920] hover:bg-[#22232c] text-zinc-300 hover:text-white border border-[#262732] font-mono text-[11px] cursor-pointer transition text-center"
                            >
                              {ratio.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })() : (
            <div className="px-2.5 py-2 rounded-lg bg-[#14151a] border border-[#24252d] text-[10px] text-zinc-400 text-center">
              Click any video on the canvas to transform, resize, rotate, or adjust properties.
            </div>
          )}
            </div>
          ) : (
            <div className="space-y-3">
              {/* Collapsible Layout Presets Switcher (Matching Box Style with Left Icon) */}
              <div className="rounded-xl bg-[#16171d] border border-[#24252d] overflow-hidden">
                <div
                  onClick={() => setIsSwitchGridOpen((p) => !p)}
                  className="px-3.5 py-2.5 flex items-center justify-between cursor-pointer hover:bg-white/[0.02] transition"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <LayoutGrid className="w-3.5 h-3.5 text-zinc-300 shrink-0" />
                    <span className="text-xs font-bold text-white tracking-tight truncate">
                      Switch Starting Layout
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                    <span className="text-[10px] font-mono text-zinc-300 bg-[#24252d] border border-[#2e303b] px-1.5 py-0.5 rounded">
                      {activePreset.name.replace(/\(.*\)/, "").trim()}
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsSwitchGridOpen((p) => !p)}
                      className="text-zinc-400 hover:text-white transition p-0.5"
                    >
                      <ChevronDown
                        className={`w-3.5 h-3.5 transition-transform ${
                          isSwitchGridOpen ? "" : "-rotate-90"
                        }`}
                      />
                    </button>
                  </div>
                </div>
                {isSwitchGridOpen && (
                  <div className="p-3 border-t border-[#1e1f27]">
                    <div className="grid grid-cols-3 gap-2">
                      {DEFAULT_STAGE_PRESETS.slice(0, 12).map((preset) => {
                        const isSelected = preset.id === activePreset.id;
                        const theme = getPresetTheme(preset.id);
                        return (
                          <button
                            key={preset.id}
                            onClick={() => handleSwitchPresetInInspector(preset)}
                            className={`group p-1.5 rounded-xl border transition cursor-pointer flex flex-col gap-1 items-center text-center ${
                              isSelected
                                ? "bg-[#16171d] border-zinc-400 shadow-sm ring-1 ring-zinc-400/50"
                                : "bg-[#14151a] hover:bg-[#1a1b22] border-[#24252d] hover:border-zinc-500"
                            }`}
                          >
                            {/* Visual thumbnail */}
                            <div className="relative w-full aspect-[16/10] rounded-md bg-[#101116] border border-[#24252d] overflow-hidden p-0.5">
                              <div className="relative w-full h-full rounded">
                                {preset.slots.map((s) => (
                                  <div
                                    key={s.slotId}
                                    style={{
                                      left: `${s.rect.x}%`,
                                      top: `${s.rect.y}%`,
                                      width: `${s.rect.width}%`,
                                      height: `${s.rect.height}%`,
                                    }}
                                    className={`absolute border rounded-[2px] flex items-center justify-center transition text-[7px] font-bold ${
                                      isSelected
                                        ? "bg-zinc-700 border-zinc-400 text-white"
                                        : theme.slotBg
                                    }`}
                                  >
                                    {s.shortLabel}
                                  </div>
                                ))}
                              </div>
                            </div>
                            <span className="text-[9px] font-medium text-zinc-300 group-hover:text-white truncate w-full leading-tight">
                              {preset.name.replace(/\(.*\)/, "").trim()}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Source Assignment Section (Matching Box Style with Left Icon) */}
              <div className="rounded-xl bg-[#16171d] border border-[#24252d] overflow-hidden">
                <div
                  onClick={() => setIsAssignmentOpen((p) => !p)}
                  className="px-3.5 py-2.5 flex items-center justify-between cursor-pointer hover:bg-white/[0.02] transition"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Film className="w-3.5 h-3.5 text-zinc-300 shrink-0" />
                    <span className="text-xs font-bold text-white tracking-tight truncate">
                      Source Assignment
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                    <span className="text-[10px] font-mono text-zinc-300 bg-[#24252d] border border-[#2e303b] px-1.5 py-0.5 rounded">
                      {currentSlots.length} slots
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsAssignmentOpen((p) => !p)}
                      className="text-zinc-400 hover:text-white transition p-0.5"
                    >
                      <ChevronDown
                        className={`w-3.5 h-3.5 transition-transform ${
                          isAssignmentOpen ? "" : "-rotate-90"
                        }`}
                      />
                    </button>
                  </div>
                </div>

                {/* Grid assignment cards in a scrollable container */}
                {isAssignmentOpen && (
                  <div className="p-3 border-t border-[#1e1f27] max-h-[460px] overflow-y-auto space-y-2 scrollbar-thin">
                    <div className="grid grid-cols-2 gap-2">
                {currentSlots.map((slot, sIdx) => {
                  const isAssigned = Boolean(slot.trackId || slot.mediaUrl);
                  const isPopoverOpen = activePopoverSlotId === slot.slotId;
                  const trackObj = slot.trackId ? tracks.find((t) => t.id === slot.trackId) : null;
                  const clipObj = slot.trackId ? clips.find((c) => c.trackId === slot.trackId && c.type !== "stage") : null;
                  const mediaThumb = slot.mediaUrl || clipObj?.thumbnailUrl || clipObj?.url;

                  return (
                    <Popover
                      key={slot.slotId}
                      open={isPopoverOpen}
                      onOpenChange={(open) => setActivePopoverSlotId(open ? slot.slotId : null)}
                    >
                      <PopoverTrigger asChild>
                        <button
                          type="button"
                          className={`w-full h-24 p-2 rounded-xl border transition flex flex-col justify-between text-left cursor-pointer relative overflow-hidden group ${
                            isAssigned
                              ? "bg-[#16171d] hover:bg-[#1c1d25] border-[#24252d] hover:border-zinc-500 shadow-sm"
                              : "bg-[#121318] hover:bg-[#16171d] border-dashed border-[#24252d] hover:border-zinc-500"
                          } ${isPopoverOpen ? "ring-1 ring-zinc-400 border-zinc-400 z-20" : "z-10"}`}
                        >
                          {mediaThumb && (
                            <div
                              className="absolute inset-0 bg-cover bg-center opacity-25 group-hover:opacity-35 pointer-events-none transition"
                              style={{ backgroundImage: `url(${mediaThumb})` }}
                            />
                          )}

                          <div className="relative z-10 flex items-center justify-between w-full">
                            <span className="text-[10px] font-mono font-semibold text-zinc-300 group-hover:text-white truncate max-w-[70px]">
                              {slot.label || `Slot ${sIdx + 1}`}
                            </span>
                            <span className={`text-[9px] font-mono px-1.5 py-0.5 rounded font-bold ${
                              isAssigned ? "bg-[#24252d] text-zinc-200 border border-[#2e303b]" : "bg-[#1c1d25] text-zinc-400 border border-[#24252d]"
                            }`}>
                              {trackObj?.name || slot.trackId?.toUpperCase() || `S${sIdx + 1}`}
                            </span>
                          </div>

                          <div className="relative z-10 flex flex-col w-full">
                            {isAssigned ? (
                              <div className="truncate">
                                <span className="text-[11px] font-medium text-white truncate block">
                                  {clipObj?.name || slot.mediaName || "Assigned"}
                                </span>
                                <span className="text-[9px] text-zinc-400 font-mono">
                                  {slot.cropMode === "cover" ? "Fill (Cover)" : "Fit (No crop)"}
                                </span>
                              </div>
                            ) : (
                              <div className="flex items-center gap-1.5 text-zinc-400 group-hover:text-zinc-200 transition py-1">
                                <Plus className="w-3.5 h-3.5" />
                                <span className="text-[10px] font-medium font-mono">Add media</span>
                              </div>
                            )}
                          </div>
                        </button>
                      </PopoverTrigger>

                      {/* Rich Assignment Popover */}
                      <PopoverContent
                        side="right"
                        align="start"
                        className="w-72 bg-[#14151a] border border-[#24252d] text-zinc-200 p-3 rounded-xl shadow-2xl flex flex-col gap-3 z-50"
                      >
                        <div className="flex items-center justify-between border-b border-white/10 pb-1.5">
                          <span className="text-xs font-semibold text-white">
                            Slot: {slot.label}
                          </span>
                          {isAssigned && (
                            <button
                              onClick={() => handleAssignTrackToSlot(slot.slotId, null)}
                              className="text-[10px] text-rose-400 hover:text-rose-300 font-mono cursor-pointer"
                            >
                              Clear
                            </button>
                          )}
                        </div>

                        {/* Fit vs Cover Mode */}
                        <div className="flex items-center justify-between bg-[#101116] p-1.5 rounded-lg border border-[#24252d]">
                          <span className="text-[10px] font-medium text-zinc-300">Display Fit</span>
                          <div className="flex items-center gap-1">
                            <button
                              onClick={() => handleSetSlotCropMode(slot.slotId, "contain")}
                              className={`px-2 py-0.5 rounded text-[10px] font-mono cursor-pointer transition ${
                                slot.cropMode !== "cover" ? "bg-[#24252d] text-white font-semibold border border-[#2e303b]" : "text-zinc-400 hover:text-zinc-200"
                              }`}
                            >
                              Fit (No Crop)
                            </button>
                            <button
                              onClick={() => handleSetSlotCropMode(slot.slotId, "cover")}
                              className={`px-2 py-0.5 rounded text-[10px] font-mono cursor-pointer transition ${
                                slot.cropMode === "cover" ? "bg-[#24252d] text-white font-semibold border border-[#2e303b]" : "text-zinc-400 hover:text-zinc-200"
                              }`}
                            >
                              Fill (Cover)
                            </button>
                          </div>
                        </div>

                        {/* Upload from computer */}
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setUploadTargetSlotId(slot.slotId);
                            fileUploadInputRef.current?.click();
                          }}
                          className="w-full justify-center gap-1.5 bg-[#16171d] hover:bg-[#202129] border-[#24252d] text-zinc-200 text-xs font-medium cursor-pointer"
                        >
                          <Upload className="w-3.5 h-3.5 text-zinc-300" />
                          <span>Upload from computer</span>
                        </Button>

                        {/* From Library */}
                        {mediaList.length > 0 && (
                          <div className="space-y-1.5">
                            <span className="text-[10px] uppercase font-mono tracking-wider text-zinc-400">
                              From Library
                            </span>
                            <div className="grid grid-cols-2 gap-1.5 max-h-36 overflow-y-auto no-scrollbar pr-0.5">
                              {mediaList.map((m) => (
                                <button
                                  key={m.id}
                                  onClick={() => handleAssignMediaToSlot(slot.slotId, m)}
                                  className={`p-1.5 rounded-lg border text-left transition cursor-pointer flex items-center gap-1.5 ${
                                    slot.mediaId === m.id || slot.mediaUrl === m.url
                                      ? "bg-[#24252d] border-zinc-500 text-white"
                                      : "bg-[#16171d] hover:bg-[#202129] border-[#24252d] text-zinc-300"
                                  }`}
                                >
                                  {m.thumbnailUrl || m.url ? (
                                    <img
                                      src={m.thumbnailUrl || m.url}
                                      alt={m.name}
                                      className="w-7 h-7 rounded object-cover shrink-0 bg-black/40"
                                    />
                                  ) : (
                                    <div className="w-7 h-7 rounded bg-[#16171d] border border-[#24252d] flex items-center justify-center shrink-0">
                                      <Film className="w-3.5 h-3.5 text-zinc-400" />
                                    </div>
                                  )}
                                  <span className="text-[10px] truncate leading-tight font-medium">
                                    {m.name}
                                  </span>
                                </button>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Use existing track */}
                        <div className="space-y-1.5">
                          <span className="text-[10px] uppercase font-mono tracking-wider text-zinc-400">
                            Use Existing Track
                          </span>
                          <div className="space-y-1 max-h-40 overflow-y-auto no-scrollbar">
                            <button
                              onClick={() => handleAssignTrackToSlot(slot.slotId, null)}
                              className={`w-full px-2.5 py-1.5 rounded-lg border flex items-center justify-between text-xs transition cursor-pointer ${
                                !slot.trackId
                                  ? "bg-[#24252d] border-zinc-500 text-white font-medium"
                                  : "bg-[#16171d] hover:bg-[#202129] border-[#24252d] text-zinc-300"
                              }`}
                            >
                              <span>None</span>
                              {!slot.trackId && <Check className="w-3.5 h-3.5 text-zinc-200" />}
                            </button>

                            {tracks
                              .filter((t) => t.type === "video")
                              .map((track) => {
                                const isCurrent = slot.trackId === track.id;
                                return (
                                  <button
                                    key={track.id}
                                    onClick={() =>
                                      handleAssignTrackToSlot(slot.slotId, track.id)
                                    }
                                    className={`w-full px-2.5 py-1.5 rounded-lg border flex items-center justify-between text-xs transition cursor-pointer ${
                                      isCurrent
                                        ? "bg-[#24252d] border-zinc-500 text-white font-medium"
                                        : "bg-[#16171d] hover:bg-[#202129] border-[#24252d] text-zinc-300"
                                    }`}
                                  >
                                    <div className="flex items-center gap-2">
                                      <Layers className="w-3.5 h-3.5 text-zinc-400" />
                                      <span>{track.name}</span>
                                    </div>
                                    {isCurrent && (
                                      <Check className="w-3.5 h-3.5 text-zinc-200" />
                                    )}
                                  </button>
                                );
                              })}
                          </div>
                        </div>
                      </PopoverContent>
                    </Popover>
                  );
                })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      ) : (
        /* ========================================================================= */
        /* CASE 2: ROOT LIBRARY VIEW (Matching Screenshot: media_1795537733747_c566070e) */
        /* ========================================================================= */
        <div className="flex-1 flex flex-col h-full overflow-y-auto p-3 space-y-3">
          {/* Quiet Search Input (No duplicate header!) */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search grid & camera presets..."
              className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#14151a] border border-[#24252d] text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-zinc-500 transition"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          {/* ========================================== */}
          {/* SECTION 1: GRID PRESETS ACCORDION (With Scroller) */}
          {/* ========================================== */}
          <div className="rounded-xl border border-[#24252d] bg-[#14151a] overflow-hidden">
            <button
              onClick={() => setIsPresetsOpen((p) => !p)}
              className="w-full px-3 py-2.5 flex items-center justify-between text-xs font-semibold text-white hover:bg-white/[0.04] transition cursor-pointer select-none"
            >
              <div className="flex items-center gap-2">
                {isPresetsOpen ? (
                  <ChevronDown className="w-3.5 h-3.5 text-zinc-400" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-zinc-400" />
                )}
                <span>Grid presets</span>
              </div>
              <span className="text-[10px] font-mono text-zinc-500">
                {filteredPresets.length}
              </span>
            </button>

            {isPresetsOpen && (
              <div className="p-2.5 border-t border-[#24252d] max-h-[460px] overflow-y-auto pr-1 grid grid-cols-2 gap-2.5 scrollbar-thin">
                {filteredPresets.map((preset) => {
                  const theme = getPresetTheme(preset.id);
                  return (
                    <button
                      key={preset.id}
                      onClick={() => handleAddPresetToTimeline(preset)}
                      className="group p-2 rounded-xl border border-[#24252d] hover:border-zinc-500 bg-[#16171d] hover:bg-[#1e2029] transition cursor-pointer flex flex-col gap-1.5 items-start text-left shadow-xs"
                      title={`Click to add ${preset.name} (6.0s) to timeline`}
                    >
                      {/* Visual thumbnail */}
                      <div className="relative w-full aspect-[16/10] rounded-lg bg-[#101116] border border-[#24252d] overflow-hidden p-1 shadow-inner">
                        <div className="relative w-full h-full rounded">
                          {preset.slots.map((s) => (
                            <div
                              key={s.slotId}
                              style={{
                                left: `${s.rect.x}%`,
                                top: `${s.rect.y}%`,
                                width: `${s.rect.width}%`,
                                height: `${s.rect.height}%`,
                              }}
                              className={`absolute border rounded-[3px] flex items-center justify-center font-bold text-[8px] transition ${theme.slotBg}`}
                            >
                              {s.shortLabel}
                            </div>
                          ))}
                        </div>
                      </div>

                      <div className="flex flex-col w-full min-w-0">
                        <span className="text-[11px] font-medium text-zinc-200 group-hover:text-white truncate leading-tight">
                          {preset.name.replace(/\(.*\)/, "").trim()}
                        </span>
                        <span className="text-[9px] font-mono text-zinc-500 mt-0.5">
                          {preset.slotCount} slots
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* ========================================== */}
          {/* SECTION 2: CAMERA MOTION ACCORDION */}
          {/* ========================================== */}
          <div className="rounded-xl border border-[#24252d] bg-[#14151a] overflow-hidden">
            <button
              onClick={() => setIsCameraMotionOpen((p) => !p)}
              className="w-full px-3 py-2.5 flex items-center justify-between text-xs font-semibold text-white hover:bg-white/[0.04] transition cursor-pointer select-none"
            >
              <div className="flex items-center gap-2">
                {isCameraMotionOpen ? (
                  <ChevronDown className="w-3.5 h-3.5 text-zinc-400" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-zinc-400" />
                )}
                <span>Camera motion</span>
              </div>
              <span className="text-[10px] font-mono text-zinc-500">
                {CAMERA_MOTION_PRESETS.length}
              </span>
            </button>

            {isCameraMotionOpen && (
              <div className="p-2.5 border-t border-[#24252d] space-y-2.5">
                {/* Hero Dynamic Zoom Card */}
                <button
                  onClick={() => handleAddCameraMotion(CAMERA_MOTION_PRESETS[0])}
                  className="w-full p-2 rounded-xl border border-[#24252d] hover:border-zinc-500 bg-[#16171d] hover:bg-[#1e2029] transition cursor-pointer flex flex-col gap-2 items-start text-left shadow-xs group"
                >
                  <div className="w-full aspect-[16/9] rounded-lg bg-gradient-to-br from-[#1c1d25] via-[#24252d] to-[#14151a] border border-[#2e303b] p-2 flex flex-col items-center justify-center relative shadow-sm overflow-hidden">
                    <div className="w-16 h-10 rounded border border-white/20 bg-white/5 flex items-center justify-center group-hover:scale-105 transition">
                      <ZoomIn className="w-5 h-5 text-white" />
                    </div>
                    <div className="w-12 h-0.5 bg-white/20 rounded-full mt-2" />
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-white group-hover:text-zinc-200 transition">
                      {CAMERA_MOTION_PRESETS[0].name}
                    </div>
                    <p className="text-[10px] text-zinc-400 mt-0.5">
                      {CAMERA_MOTION_PRESETS[0].description}
                    </p>
                  </div>
                </button>

                {/* Additional Camera Motion Presets */}
                {CAMERA_MOTION_PRESETS.slice(1).map((motion) => (
                  <button
                    key={motion.id}
                    onClick={() => handleAddCameraMotion(motion)}
                    className="w-full p-2 rounded-xl border border-[#24252d] hover:border-zinc-500 bg-[#16171d] hover:bg-[#1e2029] transition cursor-pointer flex items-center gap-3 text-left shadow-xs group"
                  >
                    <div className="w-8 h-8 rounded-lg bg-[#24252d] border border-[#2e303b] flex items-center justify-center text-zinc-300 group-hover:scale-105 transition shrink-0">
                      {motion.iconType === "pan-left" || motion.iconType === "pan-right" ? (
                        <MoveHorizontal className="w-3.5 h-3.5" />
                      ) : (
                        <Compass className="w-3.5 h-3.5" />
                      )}
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-semibold text-white group-hover:text-zinc-200 transition">
                        {motion.name}
                      </div>
                      <p className="text-[10px] text-zinc-400 truncate mt-0.5">
                        {motion.description}
                      </p>
                    </div>

                    <span className="text-[9px] font-mono text-zinc-400 px-1.5 py-0.5 rounded bg-[#24252d] border border-[#2e303b] shrink-0">
                      {motion.shortLabel}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
