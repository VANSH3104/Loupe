import type { CaptionStyleId } from "@/lib/captions-engine";
import { computeNormalizedVolume } from "@/lib/audio-ducking";
import { useState, useRef, useEffect } from "react";
import {
  SlidersHorizontal,
  Palette,
  Volume2,
  VolumeX,
  Gauge,
  Scissors,
  Trash2,
  Copy,
  RotateCcw,
  X,
  Layers,
  Sparkles,
  Crop,
  ChevronDown,
  Move,
  Link2,
  Link2Off,
  MoreVertical,
  Maximize2,
  Minimize2,
  FastForward,
  Type,
  Wand2,
  Paintbrush,
  Eye,
  EyeOff,
} from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { createDefaultClipMatteState } from "@/lib/matting/types";
import { MatteBrushControls, type MatteBrushState } from "./MatteBrushControls";
import { prewarmSubjectSegmenter } from "@/lib/subject-segmentation";
import { ColorWorkspace } from "@/components/color/ColorWorkspace";
import { TextInspectorTabs } from "./TextInspectorTabs";
import { SceneInspectorSection } from "./SceneInspectorSection";
import type {
  TimelineClip,
  ClipColorGrade,
} from "@/types/editor";
import type { ClipTransform } from "@/types/models";
import { StepperPill } from "@/components/ui/stepper-pill";
import { SliderRow } from "@/components/ui/slider-row";

export interface ClipInspectorPanelProps {
  selectedClip: TimelineClip | null;
  clips?: TimelineClip[];
  currentTime?: number;
  onSelectClip?: (id: string) => void;
  transform?: ClipTransform;
  onUpdateTransform?: (updates: Partial<ClipTransform>, recordUndo?: boolean) => void;
  onUpdateClip?: (id: string, updates: Partial<TimelineClip>) => void;
  onUpdateColorGrade?: (grade: ClipColorGrade) => void;
  onSplitClip?: (clipId: string) => void;
  onDeleteClip?: (clipId: string) => void;
  onDuplicateClip?: (clipId: string) => void;
  onClose?: () => void;
  isExpanded?: boolean;
  onToggleExpand?: () => void;
  onUpdateTextOverlay?: (
    clipId: string,
    patch: Partial<NonNullable<TimelineClip["textOverlay"]>>
  ) => void;
  onApplyTextStyleToAll?: (sourceClipId: string) => void;
  onPreviewTextClip?: (startTime: number) => void;
  onBrowseTextLibrary?: (subTab?: "titles" | "effects" | "animations") => void;
  captionStyleId?: CaptionStyleId;
  onOpenCaptionThemes?: () => void;
  activeMatteBrush?: MatteBrushState | null;
  onChangeMatteBrush?: (brush: MatteBrushState | null) => void;
  onRequestAi?: (prompt: string) => void;
}

export function ClipInspectorPanel({
  selectedClip,
  clips = [],
  currentTime = 0,
  transform,
  onUpdateTransform,
  onUpdateClip,
  onUpdateColorGrade,
  onSplitClip,
  onDeleteClip,
  onDuplicateClip,
  onClose,
  isExpanded,
  onToggleExpand,
  onUpdateTextOverlay,
  onApplyTextStyleToAll,
  onPreviewTextClip,
  onBrowseTextLibrary,
  captionStyleId,
  onOpenCaptionThemes,
  activeMatteBrush = null,
  onChangeMatteBrush,
  onRequestAi: _onRequestAi,
}: ClipInspectorPanelProps) {
  // Primary tabs: "general" | "color" for visual clips
  const [activeMode, setActiveMode] = useState<"general" | "color">("general");

  // Accordion open/collapse states
  const [openSections, setOpenSections] = useState({
    transform: true,
    crop: true,
    compositing: false,
    matte: false,
    matteBrush: false,
    playback: false,
    audio: true,
  });

  const toggleSection = (key: keyof typeof openSections) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  // Inline clip rename state
  const [isEditingName, setIsEditingName] = useState(false);
  const [clipNameInput, setClipNameInput] = useState("");

  // More options menu state
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setIsMenuOpen(false);
      }
    };
    if (isMenuOpen) {
      document.addEventListener("mousedown", handleOutsideClick);
    }
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [isMenuOpen]);

  useEffect(() => {
    if (!selectedClip) return;
    const onPromptUpdate = (ev: Event) => {
      const detail = (ev as CustomEvent<{ clipId?: string; prompt?: any }>).detail;
      if (!detail?.clipId || detail.clipId !== selectedClip.id || !detail.prompt || !onUpdateClip) {
        return;
      }
      const base = selectedClip.matte ?? createDefaultClipMatteState(true, "cutout");
      const existingPrompts = base.prompts ?? [];
      const nextPrompts =
        detail.prompt.type === "box"
          ? [detail.prompt]
          : [...existingPrompts.filter((p) => p.type === "point"), detail.prompt];
      onUpdateClip(selectedClip.id, {
        matte: {
          ...base,
          enabled: true,
          engine: "onnx-sam",
          prompts: nextPrompts,
        },
      });
    };
    window.addEventListener("loupe-matte-prompt-update", onPromptUpdate);
    return () => window.removeEventListener("loupe-matte-prompt-update", onPromptUpdate);
  }, [selectedClip?.id, selectedClip?.matte, onUpdateClip]);

  if (!selectedClip) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 text-center select-none text-slate-400 bg-[#0d0f17]">
        <Layers className="w-8 h-8 text-slate-600 mb-2" />
        <span className="text-xs font-medium text-slate-300">No Clip Selected</span>
        <span className="text-[10px] text-slate-500 mt-1 max-w-[200px]">
          Click any video, image, or adjustment layer clip on the timeline to inspect properties and color grade.
        </span>
      </div>
    );
  }

  const trackNum = selectedClip.trackId?.replace(/\D/g, "") || "1";
  const trackDisplayName = selectedClip.trackId?.startsWith("a")
    ? `Audio ${trackNum}`
    : selectedClip.type === "scene" || selectedClip.trackId === "scene"
    ? `Scene Node`
    : selectedClip.type === "adjustment"
    ? `Adjustment Track`
    : `Track ${trackNum}`;
  const clipDurationFormatted = `${selectedClip.duration.toFixed(1)}s`;
  const clipType = selectedClip.type
    ? selectedClip.type.charAt(0).toUpperCase() + selectedClip.type.slice(1)
    : "Video";

  const isVideo = selectedClip.type === "video";
  const isImage = selectedClip.type === "image";
  const isScene = selectedClip.type === "scene";
  const isEffect = selectedClip.type === "effect";
  const isAudio = selectedClip.type === "audio";
  const isText = selectedClip.type === "text" || Boolean(selectedClip.textOverlay?.text);
  const isVisual = isVideo || isImage || isScene;
  const showTransformCard = isVisual;

  // Safe helper to extract numeric value from scalar or {x, y}
  const getNum = (v: any, fallback: number = 0): number => {
    if (typeof v === "number" && !isNaN(v)) return v;
    if (v && typeof v === "object" && typeof v.x === "number" && !isNaN(v.x)) return v.x;
    return fallback;
  };

  const rawScaleX = getNum(transform?.scaleX ?? transform?.scale ?? (selectedClip?.transform as any)?.scaleX ?? selectedClip?.transform?.scale, 1.0);
  const rawScaleY = getNum(transform?.scaleY ?? transform?.scale ?? (selectedClip?.transform as any)?.scaleY ?? (selectedClip?.transform?.scale as any)?.y ?? selectedClip?.transform?.scale, 1.0);
  const scalePercent = Math.round(rawScaleX * 100);

  const posX = Math.round(getNum(transform?.positionX ?? (transform?.position as any)?.x ?? (selectedClip?.transform as any)?.positionX ?? selectedClip?.transform?.position?.x, 0));
  const posY = Math.round(getNum(transform?.positionY ?? (transform?.position as any)?.y ?? (selectedClip?.transform as any)?.positionY ?? selectedClip?.transform?.position?.y, 0));

  const baseW = 960;
  const baseH = 540;
  const widthPx = Math.round(transform?.width ?? (selectedClip?.transform as any)?.width ?? (baseW * rawScaleX));
  const heightPx = Math.round(transform?.height ?? (selectedClip?.transform as any)?.height ?? (baseH * rawScaleY));
  const isAspectLocked = transform?.lockAspect ?? (selectedClip?.transform as any)?.lockAspect ?? true;

  const rotationDeg = getNum(transform?.rotation ?? selectedClip?.transform?.rotation, 0);

  // Crop parameters
  const activeCropPreset = transform?.crop?.aspectRatioPreset || "none";

  // Compositing parameters
  const opacityVal = transform?.opacity !== undefined ? Math.round(transform.opacity > 1 ? transform.opacity : transform.opacity * 100) : 100;
  const blendMode = transform?.blendMode || "normal";
  const cornerRadiusVal = selectedClip.cornerRadius ?? 0;

  // Playback parameters
  const currentSpeed = selectedClip.speed ?? 1.0;
  const isReversed = Boolean(selectedClip.reverse);

  // Audio parameters
  const volumeVal = Math.round((selectedClip.volume ?? 1.0) * 100);
  const isMuted = Boolean(selectedClip.muted);

  // Reset Transform handler
  const handleResetTransform = () => {
    onUpdateTransform?.({
      positionX: 0,
      positionY: 0,
      position: { x: 0, y: 0 },
      scale: 1.0,
      scaleX: 1.0,
      scaleY: 1.0,
      rotation: 0,
      width: 960,
      height: 540,
      lockAspect: true,
      mirror: { horizontal: false, vertical: false },
    });
  };

  // Reset Crop handler
  const handleResetCrop = () => {
    onUpdateTransform?.({
      crop: {
        top: 0,
        bottom: 0,
        left: 0,
        right: 0,
        aspectRatioPreset: "none",
      },
    }, true);
  };

  // Rename commit
  const commitRename = () => {
    if (clipNameInput.trim() && clipNameInput !== selectedClip.name) {
      onUpdateClip?.(selectedClip.id, { name: clipNameInput.trim() });
    }
    setIsEditingName(false);
  };

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden bg-[#101114] select-none text-zinc-200">
      {/* ========================================================================= */}
      {/* 1. TOP HEADER: Matching screenshot (Track 1 / Name + Video · 4.3s + Menu) */}
      {/* ========================================================================= */}
      <div className="p-3 border-b border-[#202127] flex items-center justify-between shrink-0 bg-[#131418] relative">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          {/* Thumbnail rounded box */}
          <div className="w-12 h-8 rounded-lg overflow-hidden border border-[#272832] bg-[#18191f] shrink-0 relative flex items-center justify-center">
            {selectedClip.type === "audio" ? (
              <Volume2 className="w-4 h-4 text-zinc-400" strokeWidth={1.5} />
            ) : selectedClip.thumbnailUrl || selectedClip.url ? (
              <img
                src={selectedClip.thumbnailUrl || selectedClip.url}
                alt={selectedClip.name}
                className="w-full h-full object-cover"
              />
            ) : (
              <Layers className="w-4 h-4 text-zinc-500" />
            )}
          </div>

          {/* Name & Subtitle matching the user's screenshot: Track 1 / Movie on 11-09- */}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-xs">
              <span className="text-zinc-400 font-medium shrink-0">{trackDisplayName}</span>
              <span className="text-zinc-600 font-sans">/</span>
              {isEditingName ? (
                <input
                  type="text"
                  value={clipNameInput}
                  onChange={(e) => setClipNameInput(e.target.value)}
                  onBlur={commitRename}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") commitRename();
                    if (e.key === "Escape") setIsEditingName(false);
                  }}
                  autoFocus
                  className="bg-[#1c1d24] text-white text-xs font-semibold px-1.5 py-0.5 rounded border border-zinc-500 focus:outline-none w-full"
                />
              ) : (
                <div
                  onDoubleClick={() => {
                    setClipNameInput(selectedClip.name);
                    setIsEditingName(true);
                  }}
                  className="text-white font-semibold text-xs truncate cursor-pointer hover:text-zinc-200 transition"
                  title="Double click to rename"
                >
                  {selectedClip.name}
                </div>
              )}
            </div>
            <div className="flex items-center gap-1.5 text-[11px] text-zinc-400 mt-0.5 truncate">
              <span>{clipType} · {clipDurationFormatted}</span>
              {selectedClip.speed && selectedClip.speed !== 1.0 && (
                <span
                  className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-zinc-800 border border-zinc-700 text-zinc-300 text-[10px] font-mono cursor-help"
                  title={`Playback Speed: ${selectedClip.speed}x (Fast Forward)`}
                >
                  <FastForward className="w-2.5 h-2.5 text-zinc-300" />
                  <span>{selectedClip.speed}x</span>
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Right Visibility (Eye), Menu (⋮) & Close (✕) */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() =>
              onUpdateClip?.(selectedClip.id, {
                disabled: !selectedClip.disabled,
              })
            }
            title={
              selectedClip.disabled
                ? "Show node in preview & export"
                : "Hide node (bypass)"
            }
            aria-pressed={Boolean(selectedClip.disabled)}
            className={`p-1 rounded-md transition cursor-pointer ${
              selectedClip.disabled
                ? "text-rose-400 bg-rose-500/15 hover:bg-rose-500/25"
                : "text-zinc-400 hover:text-white hover:bg-white/[0.08]"
            }`}
          >
            {selectedClip.disabled ? (
              <EyeOff className="w-4 h-4" strokeWidth={1.5} />
            ) : (
              <Eye className="w-4 h-4" strokeWidth={1.5} />
            )}
          </button>
          <div ref={menuRef} className="relative">
            <button
              type="button"
              onClick={() => setIsMenuOpen((v) => !v)}
              className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-white/[0.08] transition cursor-pointer"
              title={`${clipType} options`}
            >
              {isAudio ? (
                <Volume2 className="w-4 h-4" strokeWidth={1.5} />
              ) : isEffect ? (
                <SlidersHorizontal className="w-4 h-4" strokeWidth={1.5} />
              ) : isScene ? (
                <Layers className="w-4 h-4" strokeWidth={1.5} />
              ) : isText ? (
                <Type className="w-4 h-4" strokeWidth={1.5} />
              ) : selectedClip.type === "adjustment" ? (
                <Palette className="w-4 h-4" strokeWidth={1.5} />
              ) : (
                <MoreVertical className="w-4 h-4" strokeWidth={1.5} />
              )}
            </button>

            {isMenuOpen && (
              <div className="absolute right-0 top-full mt-1.5 w-48 bg-[#181920] border border-[#272832] rounded-xl shadow-2xl py-1 z-50 divide-y divide-[#202129]">
                {isText ? (
                  <>
                    <div className="py-1">
                      {onApplyTextStyleToAll && (
                        <button
                          type="button"
                          onClick={() => {
                            onApplyTextStyleToAll(selectedClip.id);
                            setIsMenuOpen(false);
                          }}
                          className="w-full px-3 py-1.5 text-left text-xs text-zinc-200 hover:bg-white/[0.06] hover:text-white flex items-center justify-between"
                        >
                          <span>Apply Style to All</span>
                          <Sparkles className="w-3 h-3 text-zinc-400" />
                        </button>
                      )}
                      {onBrowseTextLibrary && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              onBrowseTextLibrary("effects");
                              setIsMenuOpen(false);
                            }}
                            className="w-full px-3 py-1.5 text-left text-xs text-zinc-200 hover:bg-white/[0.06] hover:text-white flex items-center justify-between"
                          >
                            <span>Browse Text Effects</span>
                            <Sparkles className="w-3 h-3 text-zinc-400" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onBrowseTextLibrary("animations");
                              setIsMenuOpen(false);
                            }}
                            className="w-full px-3 py-1.5 text-left text-xs text-zinc-200 hover:bg-white/[0.06] hover:text-white flex items-center justify-between"
                          >
                            <span>Browse Text Motion</span>
                            <Wand2 className="w-3 h-3 text-zinc-400" />
                          </button>
                        </>
                      )}
                      {onUpdateTextOverlay && (
                        <button
                          type="button"
                          onClick={() => {
                            onUpdateTextOverlay(selectedClip.id, {
                              customEffectCode: undefined,
                              customEffectName: undefined,
                              customEffectPrompt: undefined,
                              animationIn: "none",
                              animationOut: "none",
                            });
                            setIsMenuOpen(false);
                          }}
                          className="w-full px-3 py-1.5 text-left text-xs text-zinc-300 hover:bg-white/[0.06] hover:text-white flex items-center justify-between"
                        >
                          <span>Reset Effect &amp; Motion</span>
                          <RotateCcw className="w-3 h-3 text-zinc-500" />
                        </button>
                      )}
                    </div>
                    <div className="py-1">
                      {onDuplicateClip && (
                        <button
                          type="button"
                          onClick={() => {
                            onDuplicateClip(selectedClip.id);
                            setIsMenuOpen(false);
                          }}
                          className="w-full px-3 py-1.5 text-left text-xs text-zinc-300 hover:bg-white/[0.06] hover:text-white flex items-center justify-between"
                        >
                          <span>Duplicate Text</span>
                          <Copy className="w-3 h-3 text-zinc-500" />
                        </button>
                      )}
                      {onSplitClip && (
                        <button
                          type="button"
                          onClick={() => {
                            onSplitClip(selectedClip.id);
                            setIsMenuOpen(false);
                          }}
                          className="w-full px-3 py-1.5 text-left text-xs text-zinc-300 hover:bg-white/[0.06] hover:text-white flex items-center justify-between"
                        >
                          <span>Split at Playhead</span>
                          <Scissors className="w-3 h-3 text-zinc-500" />
                        </button>
                      )}
                    </div>
                    {onDeleteClip && (
                      <div className="py-1">
                        <button
                          type="button"
                          onClick={() => {
                            onDeleteClip(selectedClip.id);
                            setIsMenuOpen(false);
                          }}
                          className="w-full px-3 py-1.5 text-left text-xs text-red-400 hover:bg-red-500/10 flex items-center justify-between"
                        >
                          <span>Delete Text</span>
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    )}
                  </>
                ) : isAudio ? (
                  <>
                    <div className="py-1">
                      <button
                        type="button"
                        onClick={() => {
                          setClipNameInput(selectedClip.name);
                          setIsEditingName(true);
                          setIsMenuOpen(false);
                        }}
                        className="w-full px-3 py-1.5 text-left text-xs text-zinc-300 hover:bg-white/[0.06] hover:text-white flex items-center justify-between"
                      >
                        <span>Rename Audio</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onUpdateClip?.(selectedClip.id, { muted: !selectedClip.muted });
                          setIsMenuOpen(false);
                        }}
                        className="w-full px-3 py-1.5 text-left text-xs text-zinc-300 hover:bg-white/[0.06] hover:text-white flex items-center justify-between"
                      >
                        <span>{selectedClip.muted ? "Unmute Audio" : "Mute Audio"}</span>
                        {selectedClip.muted ? (
                          <Volume2 className="w-3 h-3 text-zinc-400" />
                        ) : (
                          <VolumeX className="w-3 h-3 text-zinc-400" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onUpdateClip?.(selectedClip.id, { volume: 1.0, speed: 1.0, reverse: false });
                          setIsMenuOpen(false);
                        }}
                        className="w-full px-3 py-1.5 text-left text-xs text-zinc-300 hover:bg-white/[0.06] hover:text-white flex items-center justify-between"
                      >
                        <span>Reset Volume &amp; Speed</span>
                        <RotateCcw className="w-3 h-3 text-zinc-500" />
                      </button>
                    </div>
                    <div className="py-1">
                      {onDuplicateClip && (
                        <button
                          type="button"
                          onClick={() => {
                            onDuplicateClip(selectedClip.id);
                            setIsMenuOpen(false);
                          }}
                          className="w-full px-3 py-1.5 text-left text-xs text-zinc-300 hover:bg-white/[0.06] hover:text-white flex items-center justify-between"
                        >
                          <span>Duplicate Audio</span>
                          <Copy className="w-3 h-3 text-zinc-500" />
                        </button>
                      )}
                      {onSplitClip && (
                        <button
                          type="button"
                          onClick={() => {
                            onSplitClip(selectedClip.id);
                            setIsMenuOpen(false);
                          }}
                          className="w-full px-3 py-1.5 text-left text-xs text-zinc-300 hover:bg-white/[0.06] hover:text-white flex items-center justify-between"
                        >
                          <span>Split at Playhead</span>
                          <Scissors className="w-3 h-3 text-zinc-500" />
                        </button>
                      )}
                    </div>
                    {onDeleteClip && (
                      <div className="py-1">
                        <button
                          type="button"
                          onClick={() => {
                            onDeleteClip(selectedClip.id);
                            setIsMenuOpen(false);
                          }}
                          className="w-full px-3 py-1.5 text-left text-xs text-red-400 hover:bg-red-500/10 flex items-center justify-between"
                        >
                          <span>Delete Audio</span>
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    )}
                  </>
                ) : isEffect && selectedClip.effectConfig ? (
                  <>
                    <div className="py-1">
                      <button
                        type="button"
                        onClick={() => {
                          setClipNameInput(selectedClip.name);
                          setIsEditingName(true);
                          setIsMenuOpen(false);
                        }}
                        className="w-full px-3 py-1.5 text-left text-xs text-zinc-300 hover:bg-white/[0.06] hover:text-white flex items-center justify-between"
                      >
                        <span>Rename Effect</span>
                      </button>
                      {(["all", "subject", "background"] as const).map((scope) => (
                        <button
                          key={scope}
                          type="button"
                          onClick={() => {
                            onUpdateClip?.(selectedClip.id, {
                              effectConfig: {
                                ...selectedClip.effectConfig!,
                                applyTo: scope,
                              },
                            });
                            setIsMenuOpen(false);
                          }}
                          className="w-full px-3 py-1.5 text-left text-xs text-zinc-300 hover:bg-white/[0.06] hover:text-white flex items-center justify-between"
                        >
                          <span className="capitalize">Apply to {scope}</span>
                          {(selectedClip.effectConfig?.applyTo ?? "all") === scope && (
                            <span className="text-[10px] font-mono text-zinc-400">Active</span>
                          )}
                        </button>
                      ))}
                    </div>
                    <div className="py-1">
                      {onDuplicateClip && (
                        <button
                          type="button"
                          onClick={() => {
                            onDuplicateClip(selectedClip.id);
                            setIsMenuOpen(false);
                          }}
                          className="w-full px-3 py-1.5 text-left text-xs text-zinc-300 hover:bg-white/[0.06] hover:text-white flex items-center justify-between"
                        >
                          <span>Duplicate Effect</span>
                          <Copy className="w-3 h-3 text-zinc-500" />
                        </button>
                      )}
                      {onSplitClip && (
                        <button
                          type="button"
                          onClick={() => {
                            onSplitClip(selectedClip.id);
                            setIsMenuOpen(false);
                          }}
                          className="w-full px-3 py-1.5 text-left text-xs text-zinc-300 hover:bg-white/[0.06] hover:text-white flex items-center justify-between"
                        >
                          <span>Split at Playhead</span>
                          <Scissors className="w-3 h-3 text-zinc-500" />
                        </button>
                      )}
                    </div>
                    {onDeleteClip && (
                      <div className="py-1">
                        <button
                          type="button"
                          onClick={() => {
                            onDeleteClip(selectedClip.id);
                            setIsMenuOpen(false);
                          }}
                          className="w-full px-3 py-1.5 text-left text-xs text-red-400 hover:bg-red-500/10 flex items-center justify-between"
                        >
                          <span>Delete Effect</span>
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    )}
                  </>
                ) : isScene ? (
                  <>
                    <div className="py-1">
                      <button
                        type="button"
                        onClick={() => {
                          setClipNameInput(selectedClip.name);
                          setIsEditingName(true);
                          setIsMenuOpen(false);
                        }}
                        className="w-full px-3 py-1.5 text-left text-xs text-zinc-300 hover:bg-white/[0.06] hover:text-white flex items-center justify-between"
                      >
                        <span>Rename Scene</span>
                      </button>
                      {selectedClip.sceneConfig && (
                        <button
                          type="button"
                          onClick={() => {
                            const nextMode =
                              selectedClip.sceneConfig?.mode === "background" ? "overlay" : "background";
                            onUpdateClip?.(selectedClip.id, {
                              sceneConfig: {
                                ...selectedClip.sceneConfig!,
                                mode: nextMode,
                              },
                            });
                            setIsMenuOpen(false);
                          }}
                          className="w-full px-3 py-1.5 text-left text-xs text-zinc-300 hover:bg-white/[0.06] hover:text-white flex items-center justify-between"
                        >
                          <span>
                            {selectedClip.sceneConfig.mode === "background"
                              ? "Switch to Overlay"
                              : "Switch to Background"}
                          </span>
                          <Layers className="w-3 h-3 text-zinc-500" />
                        </button>
                      )}
                      {selectedClip.sceneConfig && (
                        <button
                          type="button"
                          onClick={() => {
                            onUpdateClip?.(selectedClip.id, {
                              sceneConfig: {
                                ...selectedClip.sceneConfig!,
                                behindSubject: !selectedClip.sceneConfig?.behindSubject,
                              },
                            });
                            setIsMenuOpen(false);
                          }}
                          className="w-full px-3 py-1.5 text-left text-xs text-zinc-300 hover:bg-white/[0.06] hover:text-white flex items-center justify-between"
                        >
                          <span>
                            {selectedClip.sceneConfig.behindSubject ? "Bring in front of person" : "Place behind person"}
                          </span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          onUpdateTransform?.({
                            position: { x: 0, y: 0 },
                            positionX: 0,
                            positionY: 0,
                            scale: 1,
                            scaleX: 1,
                            scaleY: 1,
                            rotation: 0,
                            opacity: 1,
                          });
                          onUpdateColorGrade?.({});
                          setIsMenuOpen(false);
                        }}
                        className="w-full px-3 py-1.5 text-left text-xs text-zinc-300 hover:bg-white/[0.06] hover:text-white flex items-center justify-between"
                      >
                        <span>Reset Transform &amp; Grade</span>
                        <RotateCcw className="w-3 h-3 text-zinc-500" />
                      </button>
                    </div>
                    <div className="py-1">
                      {onDuplicateClip && (
                        <button
                          type="button"
                          onClick={() => {
                            onDuplicateClip(selectedClip.id);
                            setIsMenuOpen(false);
                          }}
                          className="w-full px-3 py-1.5 text-left text-xs text-zinc-300 hover:bg-white/[0.06] hover:text-white flex items-center justify-between"
                        >
                          <span>Duplicate Scene</span>
                          <Copy className="w-3 h-3 text-zinc-500" />
                        </button>
                      )}
                      {onSplitClip && (
                        <button
                          type="button"
                          onClick={() => {
                            onSplitClip(selectedClip.id);
                            setIsMenuOpen(false);
                          }}
                          className="w-full px-3 py-1.5 text-left text-xs text-zinc-300 hover:bg-white/[0.06] hover:text-white flex items-center justify-between"
                        >
                          <span>Split at Playhead</span>
                          <Scissors className="w-3 h-3 text-zinc-500" />
                        </button>
                      )}
                    </div>
                    {onDeleteClip && (
                      <div className="py-1">
                        <button
                          type="button"
                          onClick={() => {
                            onDeleteClip(selectedClip.id);
                            setIsMenuOpen(false);
                          }}
                          className="w-full px-3 py-1.5 text-left text-xs text-red-400 hover:bg-red-500/10 flex items-center justify-between"
                        >
                          <span>Delete Scene</span>
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <div className="py-1">
                      <button
                        type="button"
                        onClick={() => {
                          setClipNameInput(selectedClip.name);
                          setIsEditingName(true);
                          setIsMenuOpen(false);
                        }}
                        className="w-full px-3 py-1.5 text-left text-xs text-zinc-300 hover:bg-white/[0.06] hover:text-white flex items-center justify-between"
                      >
                        <span>Rename {clipType}</span>
                      </button>
                      {onUpdateTransform && (
                        <button
                          type="button"
                          onClick={() => {
                            onUpdateTransform({
                              position: { x: 0, y: 0 },
                              positionX: 0,
                              positionY: 0,
                              scale: 1,
                              scaleX: 1,
                              scaleY: 1,
                              rotation: 0,
                              opacity: 1,
                            });
                            setIsMenuOpen(false);
                          }}
                          className="w-full px-3 py-1.5 text-left text-xs text-zinc-300 hover:bg-white/[0.06] hover:text-white flex items-center justify-between"
                        >
                          <span>Reset Transform</span>
                          <RotateCcw className="w-3 h-3 text-zinc-500" />
                        </button>
                      )}
                      {onUpdateColorGrade && (
                        <button
                          type="button"
                          onClick={() => {
                            onUpdateColorGrade({});
                            setIsMenuOpen(false);
                          }}
                          className="w-full px-3 py-1.5 text-left text-xs text-zinc-300 hover:bg-white/[0.06] hover:text-white flex items-center justify-between"
                        >
                          <span>Reset Color Grade</span>
                          <Palette className="w-3 h-3 text-zinc-500" />
                        </button>
                      )}
                    </div>
                    <div className="py-1">
                      {onDuplicateClip && (
                        <button
                          type="button"
                          onClick={() => {
                            onDuplicateClip(selectedClip.id);
                            setIsMenuOpen(false);
                          }}
                          className="w-full px-3 py-1.5 text-left text-xs text-zinc-300 hover:bg-white/[0.06] hover:text-white flex items-center justify-between"
                        >
                          <span>Duplicate {clipType}</span>
                          <Copy className="w-3 h-3 text-zinc-500" />
                        </button>
                      )}
                      {onSplitClip && (
                        <button
                          type="button"
                          onClick={() => {
                            onSplitClip(selectedClip.id);
                            setIsMenuOpen(false);
                          }}
                          className="w-full px-3 py-1.5 text-left text-xs text-zinc-300 hover:bg-white/[0.06] hover:text-white flex items-center justify-between"
                        >
                          <span>Split at Playhead</span>
                          <Scissors className="w-3 h-3 text-zinc-500" />
                        </button>
                      )}
                    </div>
                    {onDeleteClip && (
                      <div className="py-1">
                        <button
                          type="button"
                          onClick={() => {
                            onDeleteClip(selectedClip.id);
                            setIsMenuOpen(false);
                          }}
                          className="w-full px-3 py-1.5 text-left text-xs text-red-400 hover:bg-red-500/10 flex items-center justify-between"
                        >
                          <span>Delete {clipType}</span>
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>

          {onToggleExpand && (
            <button
              onClick={onToggleExpand}
              className={`p-1 rounded-md transition cursor-pointer ${
                isExpanded
                  ? "text-indigo-400 bg-indigo-500/15 hover:bg-indigo-500/25"
                  : "text-zinc-400 hover:text-white hover:bg-white/[0.08]"
              }`}
              title={isExpanded ? "Restore standard drawer height" : "Extend drawer to full height"}
            >
              {isExpanded ? (
                <Minimize2 className="w-4 h-4" />
              ) : (
                <Maximize2 className="w-4 h-4" />
              )}
            </button>
          )}

          {onClose && (
            <button
              onClick={() => {
                if (selectedClip.type === "caption" && onOpenCaptionThemes) {
                  onOpenCaptionThemes();
                } else if (isText && onBrowseTextLibrary) {
                  onBrowseTextLibrary("titles");
                } else {
                  onClose();
                }
              }}
              className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-white/[0.08] transition cursor-pointer"
              title={
                selectedClip.type === "caption" && onOpenCaptionThemes
                  ? "Back to Caption Themes"
                  : isText
                  ? "Back to Text Library"
                  : "Close Inspector"
              }
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 2. PRIMARY TABS: [ General ] [ Color ] with subtle neutral grey pill       */}
      {/* ========================================================================= */}
      {isVisual && (
        <div className="p-2 border-b border-[#202127] bg-[#121316]">
          <div className="relative flex items-center bg-[#0d0e11] p-1 rounded-xl border border-[#1f2026]">
            {/* Animated sliding indicator pill in neutral dark grey */}
            <div
              className={`absolute top-1 bottom-1 w-[calc(50%-4px)] rounded-lg bg-[#24252c] border border-zinc-600/50 shadow-xs transition-all duration-200 ease-out pointer-events-none ${
                activeMode === "general" ? "left-1" : "left-[calc(50%+2px)]"
              }`}
            />
            <button
              onClick={() => setActiveMode("general")}
              className={`relative z-10 flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition cursor-pointer ${
                activeMode === "general" ? "text-white" : "text-zinc-400 hover:text-white"
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-zinc-300" />
              <span>General</span>
            </button>

            <button
              onClick={() => setActiveMode("color")}
              className={`relative z-10 flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition cursor-pointer ${
                activeMode === "color" ? "text-white" : "text-zinc-400 hover:text-white"
              }`}
            >
              <Palette className="w-3.5 h-3.5 text-zinc-300" />
              <span>Color</span>
            </button>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 3. MAIN CONTENT AREA                                                      */}
      {/* ========================================================================= */}
      {isText && onUpdateTextOverlay ? (
        <div className="flex-1 overflow-y-auto p-3 space-y-3 scrollbar-thin">
          <TextInspectorTabs
            clip={selectedClip}
            onUpdateTextOverlay={onUpdateTextOverlay}
            onApplyTextStyleToAll={onApplyTextStyleToAll}
            onPreviewTextClip={onPreviewTextClip}
            onBrowseTextLibrary={onBrowseTextLibrary}
            captionStyleId={captionStyleId}
            onOpenCaptionThemes={onOpenCaptionThemes}
            clips={clips}
            onUpdateClip={onUpdateClip}
            activeMatteBrush={activeMatteBrush}
            onChangeMatteBrush={onChangeMatteBrush}
          />
        </div>
      ) : activeMode === "general" ? (
        <div className="flex-1 overflow-y-auto p-3 space-y-3 scrollbar-thin">
          <div className="space-y-3">
            {selectedClip.type === "scene" && selectedClip.sceneConfig && onUpdateClip && (
              <SceneInspectorSection
                clip={selectedClip}
                onUpdateClip={onUpdateClip}
              />
            )}
            {(selectedClip.type === "video" || selectedClip.type === "image") &&
              (selectedClip.trackId !== "v1" || selectedClip.id.startsWith("broll_")) &&
              onUpdateClip && (
                <div className="rounded-xl bg-[#16171d] border border-[#24252d] p-3 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5 text-zinc-400" />
                      <span className="text-xs font-semibold text-zinc-100">B-Roll Overlay</span>
                    </div>
                    <span className="px-1.5 py-0.5 rounded bg-[#0e0f13] border border-white/[0.08] text-[10px] font-mono text-zinc-400">
                      {selectedClip.trackId}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5">
                    {[
                      { label: "Full", x: 0, y: 0, scale: 1 },
                      { label: "PiP Top-R", x: 280, y: -160, scale: 0.36 },
                      { label: "PiP Bot-R", x: 280, y: 120, scale: 0.36 },
                    ].map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() =>
                          onUpdateTransform?.({
                            position: { x: preset.x, y: preset.y },
                            positionX: preset.x,
                            positionY: preset.y,
                            scale: preset.scale,
                            scaleX: preset.scale,
                            scaleY: preset.scale,
                          })
                        }
                        className="h-7 rounded-md bg-[#0e0f13] hover:bg-[#1c1e26] border border-[#24252d] text-[11px] font-medium text-zinc-200 transition-colors cursor-pointer"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>

                  {selectedClip.type === "video" && (
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-[11px] text-zinc-400">Keep dialogue clean (mute B-roll)</span>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateClip(selectedClip.id, { muted: !selectedClip.muted })
                        }
                        className={`h-6 px-2.5 rounded-md text-[11px] font-medium border transition-colors cursor-pointer ${
                          selectedClip.muted
                            ? "bg-sky-500/15 border-sky-400/40 text-sky-200"
                            : "bg-[#0e0f13] border-[#24252d] text-zinc-300 hover:text-white"
                        }`}
                      >
                        {selectedClip.muted ? "Muted" : "Audio On"}
                      </button>
                    </div>
                  )}
                </div>
              )}
            {/* --------------------------------------------------------------------- */}
            {/* CARD 1: TRANSFORM (Position, Size, Scale, Rotation, Flip)              */}
            {/* --------------------------------------------------------------------- */}
            {showTransformCard && (
              <div className="rounded-xl bg-[#16171d] border border-[#24252d] overflow-hidden">
              {/* Card Header */}
              <div
                onClick={() => toggleSection("transform")}
                className="px-3.5 py-2.5 flex items-center justify-between cursor-pointer hover:bg-white/[0.02] transition"
              >
                <div className="flex items-center gap-2">
                  <Move className="w-3.5 h-3.5 text-zinc-300" />
                  <span className="text-xs font-bold text-white tracking-tight">Transform</span>
                </div>
                <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                  {(() => {
                    const clipKf = (transform?.keyframes ?? selectedClip.transform?.keyframes) as
                      | {
                          position?: Array<{ time: number; value: { x: number; y: number }; easing?: string }>;
                          scale?: Array<{ time: number; value: { x: number; y: number }; easing?: string }>;
                          rotation?: Array<{ time: number; value: number; easing?: string }>;
                        }
                      | undefined;
                    const localTime = Number(
                      Math.max(0, Math.min(selectedClip.duration || 0, currentTime - selectedClip.start)).toFixed(3)
                    );
                    const hasAnyKf = Boolean(
                      (clipKf?.position?.length ?? 0) > 0 ||
                        (clipKf?.scale?.length ?? 0) > 0 ||
                        (clipKf?.rotation?.length ?? 0) > 0
                    );
                    const hasKfAtPlayhead = Boolean(
                      clipKf?.position?.some((k) => Math.abs(k.time - localTime) < 0.05) ||
                        clipKf?.scale?.some((k) => Math.abs(k.time - localTime) < 0.05) ||
                        clipKf?.rotation?.some((k) => Math.abs(k.time - localTime) < 0.05)
                    );
                    const handleToggleTransformKeyframe = () => {
                      if (!onUpdateTransform) return;
                      const posX = transform?.positionX ?? selectedClip.transform?.position?.x ?? 0;
                      const posY = transform?.positionY ?? selectedClip.transform?.position?.y ?? 0;
                      const sx = transform?.scaleX ?? transform?.scale ?? selectedClip.transform?.scale?.x ?? 1;
                      const sy = transform?.scaleY ?? transform?.scale ?? selectedClip.transform?.scale?.y ?? 1;
                      const rot = transform?.rotation ?? selectedClip.transform?.rotation ?? 0;
                      const prevPos = clipKf?.position ?? [];
                      const prevScale = clipKf?.scale ?? [];
                      const prevRot = clipKf?.rotation ?? [];
                      if (hasKfAtPlayhead) {
                        const nextPos = prevPos.filter((k) => Math.abs(k.time - localTime) >= 0.05);
                        const nextScale = prevScale.filter((k) => Math.abs(k.time - localTime) >= 0.05);
                        const nextRot = prevRot.filter((k) => Math.abs(k.time - localTime) >= 0.05);
                        const hasRem = nextPos.length > 0 || nextScale.length > 0 || nextRot.length > 0;
                        onUpdateTransform(
                          {
                            keyframes: hasRem
                              ? { ...clipKf, position: nextPos, scale: nextScale, rotation: nextRot }
                              : undefined,
                          },
                          true
                        );
                        return;
                      }
                      const upsert = <T extends { time: number }>(arr: T[], item: T) =>
                        [...arr.filter((k) => Math.abs(k.time - localTime) >= 0.05), item].sort(
                          (a, b) => a.time - b.time
                        );
                      onUpdateTransform(
                        {
                          keyframes: {
                            ...clipKf,
                            position: upsert(prevPos, { time: localTime, value: { x: posX, y: posY }, easing: "ease-in-out" }),
                            scale: upsert(prevScale, { time: localTime, value: { x: sx, y: sy }, easing: "ease-in-out" }),
                            rotation: upsert(prevRot, { time: localTime, value: rot, easing: "ease-in-out" }),
                          },
                        },
                        true
                      );
                    };
                    const kfCount = Math.max(
                      clipKf?.position?.length ?? 0,
                      clipKf?.scale?.length ?? 0,
                      clipKf?.rotation?.length ?? 0
                    );
                    return (
                      <button
                        type="button"
                        onClick={handleToggleTransformKeyframe}
                        className={`transition cursor-pointer flex items-center gap-1 ${
                          hasKfAtPlayhead
                            ? "text-cyan-400 hover:text-cyan-300"
                            : hasAnyKf
                              ? "text-amber-300 hover:text-amber-200"
                              : "text-zinc-400 hover:text-white"
                        }`}
                        title={
                          hasKfAtPlayhead
                            ? `Remove transform keyframe at ${localTime.toFixed(2)}s`
                            : `Add transform keyframe at ${localTime.toFixed(2)}s`
                        }
                      >
                        <span className="text-xs">{hasKfAtPlayhead ? "◆" : "◇"}</span>
                        {kfCount > 0 && (
                          <span className="text-[9px] font-mono tabular-nums">{kfCount}</span>
                        )}
                      </button>
                    );
                  })()}
                  <button
                    type="button"
                    onClick={handleResetTransform}
                    className="text-zinc-400 hover:text-white transition"
                    title="Reset Transform"
                  >
                    <RotateCcw className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleSection("transform")}
                    className="text-zinc-400 hover:text-white transition ml-1"
                  >
                    <ChevronDown
                      className={`w-3.5 h-3.5 transition-transform ${
                        openSections.transform ? "" : "-rotate-90"
                      }`}
                    />
                  </button>
                </div>
              </div>

              {openSections.transform && (
                <div className="px-3.5 pb-3.5 pt-1 space-y-3 border-t border-[#1e1f27]">
                  {/* Row 1: Position X / Y */}
                  <div className="flex items-center justify-between gap-2.5">
                    <span className="text-xs text-zinc-300 font-medium w-16 shrink-0">Position</span>
                    <div className="flex-1 flex items-center gap-2">
                      <StepperPill
                        prefix="X"
                        value={posX}
                        unit="px"
                        step={1}
                        onChange={(val) => onUpdateTransform?.({ positionX: val, position: { x: val, y: posY } })}
                      />
                      <StepperPill
                        prefix="Y"
                        value={posY}
                        unit="px"
                        step={1}
                        onChange={(val) => onUpdateTransform?.({ positionY: val, position: { x: posX, y: val } })}
                      />
                    </div>
                  </div>

                  {/* Row 2: Size W / H with Aspect Lock link icon */}
                  <div className="flex items-center justify-between gap-2.5">
                    <span className="text-xs text-zinc-300 font-medium w-16 shrink-0">Size</span>
                    <div className="flex-1 flex items-center gap-1.5">
                      <StepperPill
                        prefix="W"
                        value={widthPx}
                        unit="px"
                        step={10}
                        min={10}
                        max={3840}
                        onChange={(val) => {
                          const nextW = Math.max(10, val);
                          const newScaleX = Number((nextW / baseW).toFixed(3));
                          if (isAspectLocked) {
                            const nextH = Math.round(baseH * newScaleX);
                            onUpdateTransform?.({
                              width: nextW,
                              height: nextH,
                              scale: newScaleX,
                              scaleX: newScaleX,
                              scaleY: newScaleX,
                            });
                          } else {
                            onUpdateTransform?.({
                              width: nextW,
                              scaleX: newScaleX,
                            });
                          }
                        }}
                      />

                      {/* Aspect Ratio Lock Button in Neutral Grey */}
                      <button
                        type="button"
                        onClick={() => onUpdateTransform?.({ lockAspect: !isAspectLocked })}
                        className={`p-1.5 rounded-md transition cursor-pointer shrink-0 ${
                          isAspectLocked
                            ? "bg-zinc-700 text-white border border-zinc-500 shadow-xs"
                            : "bg-[#1c1d24] text-zinc-400 border border-[#282933] hover:text-white"
                        }`}
                        title={isAspectLocked ? "Proportions Locked" : "Proportions Unlocked"}
                      >
                        {isAspectLocked ? <Link2 className="w-3.5 h-3.5" /> : <Link2Off className="w-3.5 h-3.5" />}
                      </button>

                      <StepperPill
                        prefix="H"
                        value={heightPx}
                        unit="px"
                        step={10}
                        min={10}
                        max={2160}
                        onChange={(val) => {
                          const nextH = Math.max(10, val);
                          const newScaleY = Number((nextH / baseH).toFixed(3));
                          if (isAspectLocked) {
                            const nextW = Math.round(baseW * newScaleY);
                            onUpdateTransform?.({
                              width: nextW,
                              height: nextH,
                              scale: newScaleY,
                              scaleX: newScaleY,
                              scaleY: newScaleY,
                            });
                          } else {
                            onUpdateTransform?.({
                              height: nextH,
                              scaleY: newScaleY,
                            });
                          }
                        }}
                      />
                    </div>
                  </div>

                  {/* Row 3: Scale Slider */}
                  <SliderRow
                    label="Scale"
                    value={scalePercent}
                    unit="%"
                    min={10}
                    max={300}
                    step={1}
                    defaultValue={100}
                    onChange={(val) => {
                      const s = Number((val / 100).toFixed(3));
                      onUpdateTransform?.({
                        scale: s,
                        scaleX: s,
                        scaleY: s,
                        width: Math.round(baseW * s),
                        height: Math.round(baseH * s),
                      });
                    }}
                  />

                  {/* Row 4: Rotation Slider */}
                  <SliderRow
                    label="Rotation"
                    value={rotationDeg}
                    unit="°"
                    min={-180}
                    max={180}
                    step={0.5}
                    decimals={1}
                    defaultValue={0}
                    onChange={(val) => onUpdateTransform?.({ rotation: val })}
                  />
                </div>
              )}
            </div>
            )}

            {/* --------------------------------------------------------------------- */}
            {/* CARD 2: CROP (Presets & Canvas Crop Tool)                             */}
            {/* --------------------------------------------------------------------- */}
            {isVisual && (
              <div className="rounded-xl bg-[#16171d] border border-[#24252d] overflow-hidden">
              <div
                onClick={() => toggleSection("crop")}
                className="px-3.5 py-2.5 flex items-center justify-between cursor-pointer hover:bg-white/[0.02] transition"
              >
                <div className="flex items-center gap-2">
                  <Crop className="w-3.5 h-3.5 text-zinc-300" />
                  <span className="text-xs font-bold text-white tracking-tight">Crop</span>
                </div>
                <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    onClick={handleResetCrop}
                    className="text-zinc-400 hover:text-white transition"
                    title="Reset Crop"
                  >
                    <RotateCcw className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleSection("crop")}
                    className="text-zinc-400 hover:text-white transition ml-1"
                  >
                    <ChevronDown
                      className={`w-3.5 h-3.5 transition-transform ${
                        openSections.crop ? "" : "-rotate-90"
                      }`}
                    />
                  </button>
                </div>
              </div>

              {openSections.crop && (
                <div className="px-3.5 pb-3.5 pt-1 space-y-3 border-t border-[#1e1f27]">
                  {/* Aspect Ratio Preset Buttons: None, 16:9, 4:3, 1:1 */}
                  <div className="grid grid-cols-4 gap-1.5">
                    {[
                      { id: "none", label: "None" },
                      { id: "16:9", label: "16:9" },
                      { id: "4:3", label: "4:3" },
                      { id: "1:1", label: "1:1" },
                    ].map((p) => {
                      const isActive = activeCropPreset === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            let top = 0;
                            let bottom = 0;
                            let left = 0;
                            let right = 0;
                            if (p.id === "4:3") {
                              left = 12.5;
                              right = 12.5;
                            } else if (p.id === "1:1") {
                              left = 21.9;
                              right = 21.9;
                            }
                            onUpdateTransform?.({
                              crop: {
                                top,
                                bottom,
                                left,
                                right,
                                aspectRatioPreset: p.id as any,
                              },
                            }, true);
                          }}
                          className={`py-1.5 px-1 rounded-lg text-xs font-medium text-center transition cursor-pointer ${
                            isActive
                              ? "bg-zinc-700 text-white border border-zinc-500 shadow-xs"
                              : "bg-[#1c1d24] text-zinc-400 border border-[#282933] hover:text-white"
                          }`}
                        >
                          {p.label}
                        </button>
                      );
                    })}
                  </div>

                  {/* Primary Button: Open interactive crop mode directly on canvas */}
                  <button
                    type="button"
                    onClick={() => (window as any).__START_CANVAS_CROP__?.(selectedClip.id)}
                    className="w-full py-2 px-3 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border border-zinc-600 font-semibold text-xs flex items-center justify-center gap-2 transition cursor-pointer shadow-xs hover:shadow"
                  >
                    <Crop className="w-3.5 h-3.5 text-zinc-300" />
                    <span>Edit Crop on Canvas</span>
                  </button>
                </div>
              )}
            </div>
            )}

            {/* --------------------------------------------------------------------- */}
            {/* CARD 3: COMPOSITING (Opacity, Blend Mode, Corner Radius)               */}
            {/* --------------------------------------------------------------------- */}
            {isVisual && (
              <div className="rounded-xl bg-[#16171d] border border-[#24252d] overflow-hidden">
              <div
                onClick={() => toggleSection("compositing")}
                className="px-3.5 py-2.5 flex items-center justify-between cursor-pointer hover:bg-white/[0.02] transition"
              >
                <div className="flex items-center gap-2">
                  <Layers className="w-3.5 h-3.5 text-zinc-300" />
                  <span className="text-xs font-bold text-white tracking-tight">Compositing</span>
                </div>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-zinc-400 transition-transform ${
                    openSections.compositing ? "" : "-rotate-90"
                  }`}
                />
              </div>

              {openSections.compositing && (
                <div className="px-3.5 pb-3.5 pt-1 space-y-3 border-t border-[#1e1f27]">
                  {/* Opacity */}
                  <SliderRow
                    label="Opacity"
                    value={opacityVal}
                    unit="%"
                    min={0}
                    max={100}
                    step={1}
                    defaultValue={100}
                    onChange={(val) => onUpdateTransform?.({ opacity: val / 100 })}
                  />

                  {/* Blend Mode Dropdown */}
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs text-zinc-300 font-medium w-16 shrink-0">Blend</span>
                    <select
                      value={blendMode}
                      onChange={(e) => onUpdateTransform?.({ blendMode: e.target.value })}
                      className="flex-1 h-8 bg-[#1c1d24] border border-[#282933] rounded-lg px-2.5 text-xs text-zinc-200 font-medium focus:outline-none cursor-pointer capitalize"
                    >
                      <option value="normal" className="bg-[#1c1d24]">Normal</option>
                      <option value="screen" className="bg-[#1c1d24]">Screen</option>
                      <option value="multiply" className="bg-[#1c1d24]">Multiply</option>
                      <option value="overlay" className="bg-[#1c1d24]">Overlay</option>
                      <option value="darken" className="bg-[#1c1d24]">Darken</option>
                      <option value="lighten" className="bg-[#1c1d24]">Lighten</option>
                      <option value="color-dodge" className="bg-[#1c1d24]">Color Dodge</option>
                    </select>
                  </div>

                  {/* Corner Radius */}
                  <SliderRow
                    label="Radius"
                    value={cornerRadiusVal}
                    unit="%"
                    min={0}
                    max={100}
                    step={1}
                    defaultValue={0}
                    onChange={(val) => onUpdateClip?.(selectedClip.id, { cornerRadius: val })}
                  />
                </div>
              )}
            </div>
            )}

            {/* --------------------------------------------------------------------- */}
            {/* CARD 3.5: BACKGROUND & MATTE (Remove Background, Cutout, Brush)       */}
            {/* --------------------------------------------------------------------- */}
            {isVisual && (
              <div className="rounded-xl bg-[#16171d] border border-[#24252d] overflow-hidden">
                <div
                  onClick={() => toggleSection("matte")}
                  className="px-3.5 py-2.5 flex items-center justify-between cursor-pointer hover:bg-white/[0.02] transition"
                >
                  <div className="flex items-center gap-2">
                    <Wand2 className="w-3.5 h-3.5 text-zinc-300" />
                    <span className="text-xs font-bold text-white tracking-tight">Background &amp; Matte</span>
                  </div>
                  <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                    <Switch
                      checked={
                        Boolean(selectedClip.matte?.enabled) &&
                        (selectedClip.matte?.outputMode === "cutout" ||
                          selectedClip.matte?.outputMode === "erase-subject")
                      }
                      onCheckedChange={(checked) => {
                        if (checked) prewarmSubjectSegmenter();
                        const base = selectedClip.matte ?? createDefaultClipMatteState(checked, "cutout");
                        const hasBrushStrokes = (base.strokes?.length ?? 0) > 0;
                        onUpdateClip?.(selectedClip.id, {
                          matte: {
                            ...base,
                            enabled: checked || hasBrushStrokes,
                            outputMode: checked
                              ? base.outputMode === "erase-subject"
                                ? "erase-subject"
                                : "cutout"
                              : hasBrushStrokes
                                ? "manual"
                                : "foreground-behind",
                          },
                        });
                      }}
                    />
                    <ChevronDown
                      onClick={() => toggleSection("matte")}
                      className={`w-3.5 h-3.5 text-zinc-400 transition-transform cursor-pointer ${
                        openSections.matte ? "" : "-rotate-90"
                      }`}
                    />
                  </div>
                </div>

                {openSections.matte &&
                  !(
                    selectedClip.matte?.enabled &&
                    (selectedClip.matte.outputMode === "cutout" ||
                      selectedClip.matte.outputMode === "erase-subject")
                  ) && (
                    <div className="px-3.5 pb-3 pt-2 border-t border-[#1e1f27] flex items-center justify-between gap-2">
                      <span className="text-[11px] text-zinc-400">
                        Isolate subject with transparent background
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          prewarmSubjectSegmenter();
                          const base = selectedClip.matte ?? createDefaultClipMatteState(true, "cutout");
                          onUpdateClip?.(selectedClip.id, {
                            matte: { ...base, enabled: true, outputMode: "cutout" },
                          });
                        }}
                        className="h-7 px-2.5 rounded-md bg-zinc-100 hover:bg-white text-[11px] font-medium text-[#0e0f13] transition cursor-pointer shrink-0"
                      >
                        Remove BG
                      </button>
                    </div>
                  )}

                {openSections.matte &&
                  selectedClip.matte?.enabled &&
                  (selectedClip.matte.outputMode === "cutout" ||
                    selectedClip.matte.outputMode === "erase-subject") && (
                    <div className="px-3.5 pb-3.5 pt-2 space-y-3 border-t border-[#1e1f27]">
                      {/* Mode Switch: Keep Subject vs Erase Subject + Reset */}
                      <div className="flex items-center gap-1.5">
                        <div className="flex-1 grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-[#0e0f13] border border-[#24252d]">
                          {(
                            [
                              { id: "cutout", label: "Keep Subject" },
                              { id: "erase-subject", label: "Erase Subject" },
                            ] as const
                          ).map((opt) => {
                            const active = selectedClip.matte?.outputMode === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => {
                                  const base = selectedClip.matte ?? createDefaultClipMatteState(true, opt.id);
                                  onUpdateClip?.(selectedClip.id, {
                                    matte: { ...base, enabled: true, outputMode: opt.id },
                                  });
                                }}
                                className={`h-7 rounded-md text-[11px] font-medium transition cursor-pointer ${
                                  active
                                    ? "bg-[#24252d] text-zinc-100"
                                    : "text-zinc-400 hover:text-zinc-200"
                                }`}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                        <button
                          type="button"
                          title="Reset matte settings"
                          onClick={() => {
                            const fresh = createDefaultClipMatteState(true, selectedClip.matte?.outputMode ?? "cutout");
                            onUpdateClip?.(selectedClip.id, {
                              matte: { ...fresh, strokes: selectedClip.matte?.strokes ?? [] },
                            });
                          }}
                          className="h-8 w-8 rounded-lg bg-[#0e0f13] hover:bg-[#1c1e26] border border-[#24252d] text-zinc-400 hover:text-zinc-100 flex items-center justify-center transition cursor-pointer shrink-0"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {/* Engine Selector: Auto (Fast) vs HD (RMBG ONNX) vs Click/Box (SlimSAM) */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-medium text-zinc-400">
                            Segmentation Engine
                          </span>
                          {selectedClip.matte?.engine === "onnx-sam" &&
                            (selectedClip.matte?.prompts?.length ?? 0) > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  const base = selectedClip.matte ?? createDefaultClipMatteState(true, "cutout");
                                  onUpdateClip?.(selectedClip.id, {
                                    matte: { ...base, prompts: [] },
                                  });
                                }}
                                className="text-[10px] text-zinc-400 hover:text-zinc-200 cursor-pointer"
                              >
                                Clear points ({selectedClip.matte?.prompts?.length})
                              </button>
                            )}
                        </div>
                        <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-[#0e0f13] border border-[#24252d]">
                          {(
                            [
                              { id: "auto", label: "Auto Fast" },
                              { id: "onnx-rmbg", label: "HD Subject" },
                              { id: "onnx-sam", label: "Click / Box" },
                            ] as const
                          ).map((eng) => {
                            const currentEngine = selectedClip.matte?.engine ?? "auto";
                            const active = currentEngine === eng.id;
                            return (
                              <button
                                key={eng.id}
                                type="button"
                                onClick={() => {
                                  prewarmSubjectSegmenter(eng.id);
                                  const base = selectedClip.matte ?? createDefaultClipMatteState(true, "cutout");
                                  onUpdateClip?.(selectedClip.id, {
                                    matte: { ...base, enabled: true, engine: eng.id },
                                  });
                                }}
                                className={`h-7 rounded-md text-[10px] font-medium transition cursor-pointer ${
                                  active
                                    ? "bg-[#24252d] text-zinc-100"
                                    : "text-zinc-400 hover:text-zinc-200"
                                }`}
                              >
                                {eng.label}
                              </button>
                            );
                          })}
                        </div>
                        {selectedClip.matte?.engine === "onnx-sam" && (
                          <p className="text-[10px] text-zinc-500">
                            Click any object on preview (Alt+Click to exclude) or drag a box.
                          </p>
                        )}
                      </div>

                      <SliderRow
                        label="Refine"
                        value={Math.round((selectedClip.matte.params.edgeRefinement ?? 0.65) * 100)}
                        unit="%"
                        min={0}
                        max={100}
                        step={1}
                        defaultValue={65}
                        onChange={(val) =>
                          onUpdateClip?.(selectedClip.id, {
                            matte: {
                              ...selectedClip.matte!,
                              params: { ...selectedClip.matte!.params, edgeRefinement: val / 100 },
                            },
                          })
                        }
                      />

                      <SliderRow
                        label="Feather"
                        value={Math.round((selectedClip.matte.params.edgeFeather ?? 0.25) * 100)}
                        unit="%"
                        min={0}
                        max={100}
                        step={1}
                        defaultValue={25}
                        onChange={(val) =>
                          onUpdateClip?.(selectedClip.id, {
                            matte: {
                              ...selectedClip.matte!,
                              params: { ...selectedClip.matte!.params, edgeFeather: val / 100 },
                            },
                          })
                        }
                      />

                      <SliderRow
                        label="Edge Shift"
                        value={Math.round((selectedClip.matte.params.edgeShift ?? 0) * 100)}
                        unit=""
                        min={-100}
                        max={100}
                        step={2}
                        defaultValue={0}
                        onChange={(val) =>
                          onUpdateClip?.(selectedClip.id, {
                            matte: {
                              ...selectedClip.matte!,
                              params: { ...selectedClip.matte!.params, edgeShift: val / 100 },
                            },
                          })
                        }
                      />

                      <SliderRow
                        label="Spill Fix"
                        value={Math.round((selectedClip.matte.params.spillRemoval ?? 0.75) * 100)}
                        unit="%"
                        min={0}
                        max={100}
                        step={1}
                        defaultValue={75}
                        onChange={(val) =>
                          onUpdateClip?.(selectedClip.id, {
                            matte: {
                              ...selectedClip.matte!,
                              params: { ...selectedClip.matte!.params, spillRemoval: val / 100 },
                            },
                          })
                        }
                      />
                    </div>
                  )}
              </div>
            )}

            {/* --------------------------------------------------------------------- */}
            {/* CARD 3.6: MASK & REFINE BRUSH (Independent of Background & Matte)     */}
            {/* --------------------------------------------------------------------- */}
            {isVisual && onChangeMatteBrush && (
              <div
                data-matte-brush-controls="true"
                className="rounded-xl bg-[#16171d] border border-[#24252d] overflow-hidden"
              >
                <div
                  onClick={() => toggleSection("matteBrush")}
                  className="px-3.5 py-2.5 flex items-center justify-between cursor-pointer hover:bg-white/[0.02] transition"
                >
                  <div className="flex items-center gap-2">
                    <Paintbrush className="w-3.5 h-3.5 text-zinc-300" />
                    <span className="text-xs font-bold text-white tracking-tight">Mask &amp; Refine Brush</span>
                    {activeMatteBrush?.clipId === selectedClip.id &&
                      (activeMatteBrush?.scope ?? "matte") === "matte" && (
                      <span className="px-1.5 py-0.5 rounded bg-zinc-100 text-[#0e0f13] text-[9.5px] font-semibold capitalize">
                        {activeMatteBrush.mode}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                    {(selectedClip.matte?.strokes?.filter((s) => (s.scope ?? "matte") === "matte").length ?? 0) > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          const remaining = (selectedClip.matte?.strokes ?? []).filter(
                            (s) => (s.scope ?? "matte") !== "matte"
                          );
                          const isManualOnly = selectedClip.matte?.outputMode === "manual";
                          onUpdateClip?.(selectedClip.id, {
                            matte: {
                              ...selectedClip.matte!,
                              enabled: isManualOnly && remaining.length === 0 ? false : selectedClip.matte!.enabled,
                              strokes: remaining,
                            },
                          });
                        }}
                        className="text-[10px] text-zinc-400 hover:text-zinc-200 cursor-pointer"
                      >
                        Clear ({selectedClip.matte!.strokes.filter((s) => (s.scope ?? "matte") === "matte").length})
                      </button>
                    )}
                    <Switch
                      checked={
                        (activeMatteBrush?.clipId === selectedClip.id &&
                          (activeMatteBrush?.scope ?? "matte") === "matte") ||
                        (Boolean(selectedClip.matte?.enabled) &&
                          selectedClip.matte?.outputMode === "manual")
                      }
                      onCheckedChange={(checked) => {
                        const base = selectedClip.matte ?? createDefaultClipMatteState(checked, "manual");
                        const isAiActive =
                          Boolean(base.enabled) &&
                          (base.outputMode === "cutout" || base.outputMode === "erase-subject");
                        onUpdateClip?.(selectedClip.id, {
                          matte: {
                            ...base,
                            enabled: checked || isAiActive,
                            outputMode: checked
                              ? isAiActive
                                ? base.outputMode
                                : "manual"
                              : isAiActive
                                ? base.outputMode
                                : "foreground-behind",
                          },
                        });
                        if (checked) {
                          if (activeMatteBrush?.clipId !== selectedClip.id) {
                            onChangeMatteBrush({
                              clipId: selectedClip.id,
                              mode: "remove",
                              radius: 0.045,
                            });
                          }
                          setOpenSections((prev) => ({ ...prev, matteBrush: true }));
                        } else if (activeMatteBrush?.clipId === selectedClip.id) {
                          onChangeMatteBrush(null);
                        }
                      }}
                    />
                    <ChevronDown
                      onClick={() => toggleSection("matteBrush")}
                      className={`w-3.5 h-3.5 text-zinc-400 transition-transform cursor-pointer ${
                        openSections.matteBrush ? "" : "-rotate-90"
                      }`}
                    />
                  </div>
                </div>

                {openSections.matteBrush && (
                  <div className="px-3.5 pb-3.5 pt-2 space-y-2.5 border-t border-[#1e1f27]">
                    <MatteBrushControls
                      targetClip={selectedClip}
                      activeMatteBrush={activeMatteBrush ?? null}
                      onUpdateClip={onUpdateClip}
                      onChangeMatteBrush={(brush) => {
                        // Starting a brush on a clip with no active matte turns on a manual matte.
                        if (brush && !selectedClip.matte?.enabled) {
                          const base = selectedClip.matte ?? createDefaultClipMatteState(true, "manual");
                          onUpdateClip?.(selectedClip.id, {
                            matte: { ...base, enabled: true, outputMode: "manual" },
                          });
                        }
                        onChangeMatteBrush(brush);
                      }}
                    />
                  </div>
                )}
              </div>
            )}

            {/* --------------------------------------------------------------------- */}
            {/* CARD 4: PLAYBACK (Speed, Reverse) - Both Video and Audio Clips        */}
            {/* --------------------------------------------------------------------- */}
            {(isVideo || isAudio) && (
              <div className="rounded-xl bg-[#16171d] border border-[#24252d] overflow-hidden">
              <div
                onClick={() => toggleSection("playback")}
                className="px-3.5 py-2.5 flex items-center justify-between cursor-pointer hover:bg-white/[0.02] transition"
              >
                <div className="flex items-center gap-2">
                  <Gauge className="w-3.5 h-3.5 text-zinc-300" />
                  <span className="text-xs font-bold text-white tracking-tight">Playback</span>
                  {currentSpeed !== 1.0 && (
                    <span
                      className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-zinc-800 border border-zinc-700 text-[10px] font-mono text-zinc-300 cursor-help"
                      title={`Playback Speed: ${currentSpeed}x (Fast Forward)`}
                    >
                      <FastForward className="w-2.5 h-2.5 text-zinc-300" />
                      <span>{currentSpeed}x</span>
                    </span>
                  )}
                </div>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-zinc-400 transition-transform ${
                    openSections.playback ? "" : "-rotate-90"
                  }`}
                />
              </div>

              {openSections.playback && (
                <div className="px-3.5 pb-3.5 pt-1 space-y-3 border-t border-[#1e1f27]">
                  {/* Reverse Playback iOS Switch */}
                  <div className="flex items-center justify-between p-2 rounded-lg bg-[#1c1d24] border border-[#282933]">
                    <span className="text-xs text-zinc-300 font-medium">Reverse playback</span>
                    <button
                      type="button"
                      onClick={() => onUpdateClip?.(selectedClip.id, { reverse: !isReversed })}
                      className={`w-10 h-5 rounded-full transition p-0.5 cursor-pointer ${
                        isReversed ? "bg-zinc-200" : "bg-[#282934]"
                      }`}
                    >
                      <div
                        className={`w-4 h-4 rounded-full bg-white transition-transform ${
                          isReversed ? "translate-x-5 !bg-zinc-950" : "translate-x-0"
                        }`}
                      />
                    </button>
                  </div>

                  {/* Speed Header + Fast Forward Badge & Sync Audio Speed Button */}
                  <div className="flex items-center justify-between pb-0.5">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs text-zinc-300 font-medium">Speed</span>
                      {currentSpeed !== 1.0 && (
                        <span
                          className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-zinc-800 border border-zinc-700 text-[10px] font-mono text-zinc-300 cursor-help"
                          title={`Fast Forward: ${currentSpeed}x playback speed`}
                        >
                          <FastForward className="w-2.5 h-2.5 text-zinc-300" />
                          <span>{currentSpeed}x</span>
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const targetType = isVideo ? "audio" : "video";
                        const allClips = clips && clips.length > 0 ? clips : ((window as any).__AI_GET_PROJECT_STATE__?.()?.clips || []);
                        const peerClips = allClips.filter((c: any) => c.type === targetType);
                        peerClips.forEach((p: any) => {
                          onUpdateClip?.(p.id, { speed: currentSpeed });
                        });
                      }}
                      className="flex items-center gap-1 px-2 py-0.5 rounded bg-[#202129] hover:bg-[#282934] border border-[#2d2e3a] hover:border-zinc-500 text-zinc-300 hover:text-white text-[11px] font-medium transition cursor-pointer"
                      title={
                        isVideo
                          ? "Sync Audio Speed: Match audio clip playback speed with video"
                          : "Sync Video Speed: Match video clip playback speed with audio"
                      }
                    >
                      <Volume2 className="w-3 h-3 text-zinc-400" />
                      <span>{isVideo ? "Sync Audio Speed" : "Sync Video Speed"}</span>
                    </button>
                  </div>

                  {/* Speed */}
                  <SliderRow
                    label="Speed"
                    value={currentSpeed}
                    unit="x"
                    min={0.1}
                    max={8.0}
                    step={0.1}
                    decimals={2}
                    defaultValue={1.0}
                    onChange={(val) => onUpdateClip?.(selectedClip.id, { speed: val })}
                  />

                  {/* Quick Speed Pills in Neutral Grey */}
                  <div className="grid grid-cols-6 gap-1">
                    {[0.5, 1.0, 1.25, 1.5, 2.0, 4.0].map((spd) => {
                      const isActive = Math.abs(currentSpeed - spd) < 0.01;
                      return (
                        <button
                          key={spd}
                          type="button"
                          onClick={() => onUpdateClip?.(selectedClip.id, { speed: spd })}
                          className={`py-1 text-[11px] font-mono rounded transition cursor-pointer ${
                            isActive
                              ? "bg-zinc-700 text-white border border-zinc-500 font-bold shadow-xs"
                              : "bg-[#1c1d24] text-zinc-400 border border-[#282933] hover:text-white"
                          }`}
                          title={`Set speed to ${spd}x`}
                        >
                          {spd}x
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
            )}

            {/* --------------------------------------------------------------------- */}
            {/* CARD 5: AUDIO (Volume, Mute, Fades, Normalize)                        */}
            {/* --------------------------------------------------------------------- */}
            {isAudio && (
              <div className="rounded-xl bg-[#16171d] border border-[#24252d] overflow-hidden">
              <div
                onClick={() => toggleSection("audio")}
                className="px-3.5 py-2.5 flex items-center justify-between cursor-pointer hover:bg-white/[0.02] transition"
              >
                <div className="flex items-center gap-2">
                  <Volume2 className="w-3.5 h-3.5 text-zinc-300" />
                  <span className="text-xs font-bold text-white tracking-tight">Audio</span>
                </div>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-zinc-400 transition-transform ${
                    openSections.audio ? "" : "-rotate-90"
                  }`}
                />
              </div>

              {openSections.audio && (
                <div className="px-3.5 pb-3.5 pt-2 space-y-3 border-t border-[#1e1f27]">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-zinc-300 font-medium">Mute Clip</span>
                    <button
                      type="button"
                      onClick={() => onUpdateClip?.(selectedClip.id, { muted: !isMuted })}
                      className={`p-1.5 rounded-lg border transition cursor-pointer ${
                        isMuted
                          ? "bg-red-500/20 border-red-500/50 text-red-300"
                          : "bg-[#1c1d24] border-[#282933] text-zinc-400 hover:text-white"
                      }`}
                    >
                      {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                    </button>
                  </div>

                  <SliderRow
                    label="Volume"
                    value={isMuted ? 0 : volumeVal}
                    unit="%"
                    min={0}
                    max={200}
                    step={1}
                    defaultValue={100}
                    onChange={(val) =>
                      onUpdateClip?.(selectedClip.id, {
                        volume: val / 100,
                        muted: val === 0,
                      })
                    }
                  />

                  <div className="grid grid-cols-4 gap-1">
                    {[0, 50, 100, 150].map((pct) => {
                      const active = (isMuted ? 0 : volumeVal) === pct;
                      return (
                        <button
                          key={pct}
                          type="button"
                          onClick={() =>
                            onUpdateClip?.(selectedClip.id, {
                              volume: pct / 100,
                              muted: pct === 0,
                            })
                          }
                          className={`py-1 rounded-md text-[10px] font-mono tabular-nums border transition cursor-pointer ${
                            active
                              ? "bg-zinc-200 text-zinc-950 border-zinc-200 font-semibold"
                              : "bg-[#1c1d24] border-[#282933] text-zinc-400 hover:text-white"
                          }`}
                        >
                          {pct}%
                        </button>
                      );
                    })}
                  </div>

                  <SliderRow
                    label="Fade In"
                    value={Number((selectedClip.audioFadeIn ?? 0).toFixed(1))}
                    unit="s"
                    min={0}
                    max={Math.min(5, Number(selectedClip.duration.toFixed(1)))}
                    step={0.1}
                    defaultValue={0}
                    onChange={(val) =>
                      onUpdateClip?.(selectedClip.id, { audioFadeIn: val })
                    }
                  />

                  <SliderRow
                    label="Fade Out"
                    value={Number((selectedClip.audioFadeOut ?? 0).toFixed(1))}
                    unit="s"
                    min={0}
                    max={Math.min(5, Number(selectedClip.duration.toFixed(1)))}
                    step={0.1}
                    defaultValue={0}
                    onChange={(val) =>
                      onUpdateClip?.(selectedClip.id, { audioFadeOut: val })
                    }
                  />

                  <div className="grid grid-cols-2 gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        const peaks =
                          selectedClip.waveform && selectedClip.waveform.length > 0
                            ? selectedClip.waveform
                            : [0.55];
                        const normalized = computeNormalizedVolume(peaks);
                        onUpdateClip?.(selectedClip.id, {
                          volume: normalized,
                          muted: false,
                        });
                      }}
                      className="py-1.5 px-2 rounded-lg bg-[#1c1d24] hover:bg-[#242630] border border-[#282933] text-zinc-200 text-[11px] font-medium transition cursor-pointer"
                    >
                      Normalize
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateClip?.(selectedClip.id, {
                          volume: 1.0,
                          muted: false,
                          audioFadeIn: 0,
                          audioFadeOut: 0,
                        })
                      }
                      className="py-1.5 px-2 rounded-lg bg-[#1c1d24] hover:bg-[#242630] border border-[#282933] text-zinc-400 hover:text-zinc-200 text-[11px] font-medium transition cursor-pointer"
                    >
                      Reset Audio
                    </button>
                  </div>
                </div>
              )}
            </div>
            )}
          </div>
        </div>
      ) : (
        <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
          <ColorWorkspace
            selectedClip={selectedClip}
            onUpdateColorGrade={(grade) => {
              onUpdateColorGrade?.(grade);
            }}
          />
        </div>
      )}
    </div>
  );
}
