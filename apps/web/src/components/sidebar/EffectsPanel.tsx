import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Layers,
  Play,
  Plus,
  Sparkles,
  X,
} from "lucide-react";
import { SliderRow } from "@/components/ui/slider-row";
import { Switch } from "@/components/ui/switch";
import { LibraryBrowser } from "@/components/library/LibraryBrowser";
import { LibraryJsonButtons } from "@/components/library/LibraryJsonButtons";
import { MatteBrushControls, type MatteBrushState } from "@/components/sidebar/MatteBrushControls";
import { initiatePointerDrag, setGlobalDraggedMedia } from "@/lib/drag-store";
import type { LibraryEntry, LibraryKind } from "@/lib/library/library-types";
import {
  BUILTIN_TEXT_EFFECT_TEMPLATES,
  type TextEffectTemplate,
} from "@/lib/text-effects-catalog";
import {
  compileTextEffectCode,
  exportTextEffectsJson,
  importTextEffectsJson,
  listCustomTextEffects,
  registerCustomTextEffect,
  type StoredTextEffectEntry,
} from "@/lib/text-effect-runner";
import {
  computeDynamicEffectFilterCss,
  exportVideoEffectsJson,
  importVideoEffectsJson,
  listVideoEffects,
  registerCustomVideoEffect,
  type VideoEffectPreset,
} from "@/lib/video-effects-registry";
import {
  exportTextMotionsJson,
  importTextMotionsJson,
  listTextMotions,
  registerCustomTextMotion,
  type TextMotionPhase,
  type TextMotionPresetEntry,
} from "@/lib/text-motion-registry";
import { createWithAi } from "@/lib/ai/create-with-ai";
import type { TextAnimationId } from "@/lib/text-animations";
import type { PresetDragItem, TimelineClip } from "@/types/editor";

type EffectsTargetTab = "video" | "text" | "motion";

const NO_TEXT_CLIP_REASON = () => "Select a text clip to apply";

export interface EffectsPanelProps {
  selectedTextClip?: TimelineClip | null;
  selectedVisualClip?: TimelineClip | null;
  selectedEffectClip?: TimelineClip | null;
  onAddEffectClip?: (preset: VideoEffectPreset) => void;
  onAddMediaClipAtClientX?: (m: any, trackId: string, clientX: number) => void;
  onSelectClip?: (id: string) => void;
  onUpdateTextOverlay?: (
    clipId: string,
    patch: Partial<NonNullable<TimelineClip["textOverlay"]>>
  ) => void;
  onUpdateClip?: (clipId: string, updates: Partial<TimelineClip>) => void;
  onPreviewTextClip?: (startTime: number) => void;
  /** Prefills the chat composer with a template request (never auto-sent). */
  onRequestAi?: (text: string) => void;
  activeMatteBrush?: MatteBrushState | null;
  onChangeMatteBrush?: (brush: MatteBrushState | null) => void;
}

export function EffectsPanel({
  selectedTextClip = null,
  selectedVisualClip = null,
  selectedEffectClip = null,
  onAddEffectClip,
  onAddMediaClipAtClientX,
  onSelectClip,
  onUpdateTextOverlay,
  onUpdateClip,
  onPreviewTextClip,
  onRequestAi,
  activeMatteBrush = null,
  onChangeMatteBrush,
}: EffectsPanelProps) {
  const [targetTab, setTargetTab] = useState<EffectsTargetTab>("video");

  useEffect(() => {
    if (selectedEffectClip) {
      setTargetTab("video");
    }
  }, [selectedEffectClip]);

  // --- TEXT EFFECTS STATE ---
  const [selectedEffectId, setSelectedEffectId] = useState<string>("fx_neon_glow");
  const [textLibraryKey, setTextLibraryKey] = useState<string | null>(null);
  const [fxColor, setFxColor] = useState("#a855f7");
  const [fxIntensity, setFxIntensity] = useState(80);
  const [fxSpread, setFxSpread] = useState(14);
  const [fxDuration, setFxDuration] = useState(1.1);
  const [fxAnimation, setFxAnimation] = useState<TextAnimationId>("pulse");
  const [showAdvancedCode, setShowAdvancedCode] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [savedEffectId, setSavedEffectId] = useState<string | null>(null);
  const [savedToast, setSavedToast] = useState(false);

  const [savedCustomEffects, setSavedCustomEffects] = useState<StoredTextEffectEntry[]>(() =>
    listCustomTextEffects()
  );

  // --- VIDEO EFFECTS STATE ---
  const [videoEffects, setVideoEffects] = useState<VideoEffectPreset[]>(() => listVideoEffects());
  const [selectedVideoEffectId, setSelectedVideoEffectId] = useState<string>("vfx_halation");
  const [showVideoAdvanced, setShowVideoAdvanced] = useState(true);
  const [savedVideoToast, setSavedVideoToast] = useState(false);

  // --- MOTION STATE (moved from TextPanel) ---
  const [motionPhase, setMotionPhase] = useState<TextMotionPhase>("in");
  const [allMotions, setAllMotions] = useState<TextMotionPresetEntry[]>(() => listTextMotions());
  const [selectedMotionId, setSelectedMotionId] = useState<string>("mot_fade_in");
  const [motionDelaySec, setMotionDelaySec] = useState(0);
  const [motionDirection, setMotionDirection] = useState<"up" | "down" | "left" | "right">("up");
  const [motionIntensity, setMotionIntensity] = useState(80);
  const [showMotionAdvanced, setShowMotionAdvanced] = useState(false);
  const [motionCodeDraft, setMotionCodeDraft] = useState("");
  const [copiedMotionCode, setCopiedMotionCode] = useState(false);
  const [savedMotionToast, setSavedMotionToast] = useState(false);

  useEffect(() => {
    const syncText = () => setSavedCustomEffects(listCustomTextEffects());
    const syncVideo = () => setVideoEffects(listVideoEffects());
    const syncMotions = () => setAllMotions(listTextMotions());
    window.addEventListener("custom-text-effects-updated", syncText);
    window.addEventListener("custom-video-effects-updated", syncVideo);
    window.addEventListener("custom-text-motions-updated", syncMotions);
    return () => {
      window.removeEventListener("custom-text-effects-updated", syncText);
      window.removeEventListener("custom-video-effects-updated", syncVideo);
      window.removeEventListener("custom-text-motions-updated", syncMotions);
    };
  }, []);

  const handleCreateWithAi = onRequestAi
    ? (kind: LibraryKind) => void createWithAi(kind, onRequestAi)
    : undefined;

  const motionById = useMemo(
    () => new Map(allMotions.map((m) => [m.id, m] as const)),
    [allMotions]
  );

  const selectedMotionEntry = useMemo(
    () =>
      motionById.get(selectedMotionId) ??
      allMotions.find((m) => m.phase === motionPhase) ??
      allMotions[0],
    [allMotions, motionById, selectedMotionId, motionPhase]
  );

  useEffect(() => {
    if (selectedMotionEntry) {
      setMotionCodeDraft(selectedMotionEntry.code);
    }
  }, [selectedMotionEntry]);

  const motionCodeError = useMemo(() => {
    if (!motionCodeDraft.trim()) return null;
    return compileTextEffectCode(motionCodeDraft).error;
  }, [motionCodeDraft]);

  const activeMotionId: TextAnimationId =
    motionPhase === "out"
      ? selectedTextClip?.textOverlay?.animationOut ?? "none"
      : selectedTextClip?.textOverlay?.animationIn ?? "none";

  const isMotionInPhase = useCallback(
    (entry: LibraryEntry) => motionById.get(entry.id)?.phase === motionPhase,
    [motionById, motionPhase]
  );

  const isMotionOnClip = (entry: LibraryEntry) => {
    const motion = motionById.get(entry.id);
    return (
      !!motion &&
      activeMotionId === motion.animationId &&
      motion.animationId !== "none" &&
      !motion.isCustom
    );
  };

  const applyMotionEntry = (entry: LibraryEntry) => {
    const motion = motionById.get(entry.id);
    if (!motion || !selectedTextClip) return;
    onUpdateTextOverlay?.(
      selectedTextClip.id,
      motion.phase === "out"
        ? {
            animationOut: motion.animationId,
            outDuration: motion.defaultDuration,
          }
        : {
            animationIn: motion.animationId,
            animationDuration: motion.defaultDuration,
            animationEasing: motion.defaultEasing,
          }
    );
    if (motion.animationId !== "none") {
      onPreviewTextClip?.(selectedTextClip.start);
    }
  };

  const selectedTemplate = useMemo(
    () =>
      BUILTIN_TEXT_EFFECT_TEMPLATES.find((e) => e.id === selectedEffectId) ??
      BUILTIN_TEXT_EFFECT_TEMPLATES[0],
    [selectedEffectId]
  );

  const customEffectCode = selectedTextClip?.textOverlay?.customEffectCode;
  const activeEffectCode =
    customEffectCode ?? selectedTemplate.buildCode(fxColor, fxIntensity, fxSpread);

  const customEffectError = useMemo(() => {
    if (!customEffectCode) return null;
    return compileTextEffectCode(customEffectCode).error;
  }, [customEffectCode]);

  const appliedCustomTextEffect = savedCustomEffects.find(
    (c) => c.name === selectedTextClip?.textOverlay?.customEffectName
  );
  const selectedTextKey = appliedCustomTextEffect
    ? `text-effect:${appliedCustomTextEffect.id}`
    : textLibraryKey ?? `text-effect:${selectedEffectId}`;

  const applyEffectTemplateToClip = (
    tpl: TextEffectTemplate,
    color = tpl.defaultColor,
    intensity = tpl.defaultIntensity,
    spread = tpl.defaultSpread,
    duration = tpl.defaultDuration,
    anim = tpl.animationId
  ) => {
    if (!selectedTextClip) return;
    const code = tpl.buildCode(color, intensity, spread);
    // Preserve existing text color; only update shadow & effect code
    onUpdateTextOverlay?.(selectedTextClip.id, {
      animationIn: anim,
      animationDuration: duration,
      shadowColor: color,
      shadowBlur: Math.round(spread * (intensity / 65)),
      customEffectName: tpl.name,
      customEffectCode: code,
    });
  };

  const handleSelectEffectCard = (tpl: TextEffectTemplate) => {
    setSelectedEffectId(tpl.id);
    setFxColor(tpl.defaultColor);
    setFxIntensity(tpl.defaultIntensity);
    setFxSpread(tpl.defaultSpread);
    setFxDuration(tpl.defaultDuration);
    setFxAnimation(tpl.animationId);
    applyEffectTemplateToClip(
      tpl,
      tpl.defaultColor,
      tpl.defaultIntensity,
      tpl.defaultSpread,
      tpl.defaultDuration,
      tpl.animationId
    );
  };

  const applyTextEffectEntry = (entry: LibraryEntry) => {
    const tpl = BUILTIN_TEXT_EFFECT_TEMPLATES.find((t) => t.id === entry.id);
    if (tpl) {
      handleSelectEffectCard(tpl);
      return;
    }
    const preset = savedCustomEffects.find((c) => c.id === entry.id);
    if (!preset || !selectedTextClip) return;
    onUpdateTextOverlay?.(selectedTextClip.id, {
      customEffectName: preset.name,
      customEffectPrompt: preset.prompt,
      customEffectCode: preset.code,
    });
    onPreviewTextClip?.(selectedTextClip.start);
  };

  const handleSaveTextEffectToLibrary = (name: string, code: string) => {
    try {
      registerCustomTextEffect({ name, code });
      setSavedCustomEffects(listCustomTextEffects());
      setSavedToast(true);
      setTimeout(() => setSavedToast(false), 1400);
    } catch {
      // ignore invalid effect code
    }
  };

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(activeEffectCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1200);
    } catch {
      // ignore
    }
  };

  const applyVideoEffectToClip = (preset: VideoEffectPreset) => {
    setSelectedVideoEffectId(preset.id);
    if (!selectedVisualClip || !onUpdateClip) return;
    const prevGrade = selectedVisualClip.colorGrade ?? {};
    onUpdateClip(selectedVisualClip.id, {
      colorGrade: {
        ...prevGrade,
        ...preset.grade,
      },
    });
  };

  const applyVideoEffectEntry = (entry: LibraryEntry) => {
    const vfx = videoEffects.find((v) => v.id === entry.id);
    if (!vfx) return;
    setSelectedVideoEffectId(vfx.id);
    if (onAddEffectClip) {
      onAddEffectClip(vfx);
    } else {
      applyVideoEffectToClip(vfx);
    }
  };

  return (
    <div className="flex-1 flex flex-col overflow-hidden select-none text-xs bg-[#0e0f13]">
      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3 custom-scrollbar">
        {false && targetTab === "text" && (
          <div className="space-y-3">
            {/* Behind Person (AI Mask) */}
            <div className="p-2.5 rounded-xl bg-[#14151a] border border-[#24252d] flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                  <span className="text-[11px] font-medium text-zinc-200 truncate">
                    Behind Person (AI Mask)
                  </span>
                </div>
                <p className="text-[10px] text-zinc-500 truncate">
                  Place text behind detected subject
                </p>
              </div>
              <button
                type="button"
                disabled={!selectedTextClip}
                onClick={() => {
                  if (!selectedTextClip) return;
                  onUpdateTextOverlay?.(selectedTextClip.id, {
                    behindSubject: !selectedTextClip.textOverlay?.behindSubject,
                  });
                }}
                className={`px-2.5 py-1 rounded-md text-[10px] font-semibold border transition shrink-0 ${
                  !selectedTextClip
                    ? "opacity-50 cursor-not-allowed border-[#24252d] text-zinc-500"
                    : selectedTextClip?.textOverlay?.behindSubject
                    ? "bg-sky-500/20 border-sky-400/70 text-sky-200 cursor-pointer"
                    : "bg-[#1b1c22] border-[#292a34] text-zinc-300 hover:border-zinc-500 cursor-pointer"
                }`}
              >
                {selectedTextClip?.textOverlay?.behindSubject ? "On" : "Off"}
              </button>
            </div>

                {/* Effect-Specific Settings */}
                <div className="p-3 rounded-xl bg-[#14151a] border border-[#24252d] space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-xs font-semibold text-zinc-100 flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-violet-400" />
                        {selectedTextClip?.textOverlay?.customEffectName ||
                          selectedTemplate.name}
                      </span>
                      <p className="text-[10px] text-zinc-500 truncate">
                        {selectedTemplate.description}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={!selectedTextClip}
                      onClick={() =>
                        selectedTextClip && onPreviewTextClip?.(selectedTextClip.start)
                      }
                      className="p-1.5 rounded-lg bg-[#1b1c24] border border-[#2e303b] text-zinc-200 hover:text-white disabled:opacity-40 cursor-pointer shrink-0"
                      title="Preview effect"
                    >
                      <Play className="w-3 h-3 fill-current" />
                    </button>
                  </div>

                  {/* Glow / Effect Color Swatches */}
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-zinc-400">Effect Color</span>
                    <div className="flex items-center gap-1.5">
                      {["#a855f7", "#ec4899", "#38bdf8", "#fbbf24", "#ffffff"].map(
                        (c) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() => {
                              setFxColor(c);
                              applyEffectTemplateToClip(
                                selectedTemplate,
                                c,
                                fxIntensity,
                                fxSpread,
                                fxDuration,
                                fxAnimation
                              );
                            }}
                            style={{ backgroundColor: c }}
                            className={`w-4 h-4 rounded-full border cursor-pointer ${
                              fxColor === c
                                ? "ring-2 ring-violet-400 border-white"
                                : "border-white/20"
                            }`}
                          />
                        )
                      )}
                      <label
                        className="w-4 h-4 rounded-full border border-[#323442] bg-[#0e0f13] flex items-center justify-center cursor-pointer relative"
                        title="Custom Color"
                      >
                        <Plus className="w-2.5 h-2.5 text-zinc-300" />
                        <input
                          type="color"
                          value={fxColor}
                          onChange={(e) => {
                            const c = e.target.value;
                            setFxColor(c);
                            applyEffectTemplateToClip(
                              selectedTemplate,
                              c,
                              fxIntensity,
                              fxSpread,
                              fxDuration,
                              fxAnimation
                            );
                          }}
                          className="opacity-0 absolute inset-0 w-full h-full cursor-pointer"
                        />
                      </label>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-zinc-400">Intensity</span>
                      <span className="font-mono text-zinc-300">{fxIntensity}%</span>
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={100}
                      value={fxIntensity}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        setFxIntensity(v);
                        applyEffectTemplateToClip(
                          selectedTemplate,
                          fxColor,
                          v,
                          fxSpread,
                          fxDuration,
                          fxAnimation
                        );
                      }}
                      className="w-full accent-violet-500 cursor-pointer"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-zinc-400">Spread / Blur</span>
                      <span className="font-mono text-zinc-300">{fxSpread}px</span>
                    </div>
                    <input
                      type="range"
                      min={2}
                      max={32}
                      value={fxSpread}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        setFxSpread(v);
                        applyEffectTemplateToClip(
                          selectedTemplate,
                          fxColor,
                          fxIntensity,
                          v,
                          fxDuration,
                          fxAnimation
                        );
                      }}
                      className="w-full accent-violet-500 cursor-pointer"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={fxAnimation}
                      onChange={(e) => {
                        const a = e.target.value as TextAnimationId;
                        setFxAnimation(a);
                        applyEffectTemplateToClip(
                          selectedTemplate,
                          fxColor,
                          fxIntensity,
                          fxSpread,
                          fxDuration,
                          a
                        );
                      }}
                      className="h-7 rounded-md bg-[#0e0f13] border border-[#24252d] px-2 text-[11px] text-zinc-200 focus:outline-none"
                    >
                      <option value="pulse">Anim: Pulse</option>
                      <option value="breathe">Anim: Breathe</option>
                      <option value="fade">Anim: Fade</option>
                      <option value="pop-in">Anim: Pop</option>
                      <option value="glitch">Anim: Glitch</option>
                      <option value="none">Anim: None</option>
                    </select>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] text-zinc-400">Dur</span>
                      <input
                        type="range"
                        min={0.3}
                        max={2.5}
                        step={0.1}
                        value={fxDuration}
                        onChange={(e) => {
                          const d = Number(e.target.value);
                          setFxDuration(d);
                          applyEffectTemplateToClip(
                            selectedTemplate,
                            fxColor,
                            fxIntensity,
                            fxSpread,
                            d,
                            fxAnimation
                          );
                        }}
                        className="w-full accent-violet-500 cursor-pointer"
                      />
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={!selectedTextClip}
                    onClick={() => {
                      applyEffectTemplateToClip(
                        selectedTemplate,
                        fxColor,
                        fxIntensity,
                        fxSpread,
                        fxDuration,
                        fxAnimation
                      );
                      if (selectedTextClip) onPreviewTextClip?.(selectedTextClip.start);
                    }}
                    className="w-full py-2 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-xs font-semibold text-white transition cursor-pointer"
                  >
                    Apply Effect
                  </button>
                </div>

            <LibraryBrowser
              kind="text-effect"
              selectedKey={selectedTextKey}
              onSelect={(entry) => setTextLibraryKey(entry.key)}
              onApply={applyTextEffectEntry}
              onCreateWithAi={handleCreateWithAi}
              headerSlot={
                <LibraryJsonButtons
                  onImport={(raw) => {
                    importTextEffectsJson(raw);
                    setSavedCustomEffects(listCustomTextEffects());
                  }}
                  exportJson={exportTextEffectsJson}
                  exportFileName="loupe-text-effects.json"
                  importTitle="Import Effects JSON"
                  exportTitle="Export Custom Effects JSON"
                />
              }
            />


            {/* Collapsed Advanced Options (Effect-specific Editable Code) */}
            <div className="rounded-xl bg-[#14151a] border border-[#24252d] overflow-hidden">
              <button
                type="button"
                onClick={() => setShowAdvancedCode((v) => !v)}
                className="w-full px-3 py-2 flex items-center justify-between text-[11px] font-medium text-zinc-300 hover:text-white cursor-pointer"
              >
                <span className="flex items-center gap-1.5">
                  {showAdvancedCode ? (
                    <ChevronDown className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5" />
                  )}
                  Advanced Options
                </span>
                <Code2 className="w-3.5 h-3.5 text-zinc-500" />
              </button>

              {showAdvancedCode && (
                <div className="px-3 pb-3 pt-2 border-t border-[#24252d] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-mono text-zinc-400 truncate">
                      {selectedTextClip?.textOverlay?.customEffectName ||
                        selectedTemplate.name}{" "}
                      (Editable TS)
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          handleSaveTextEffectToLibrary(
                            `${selectedTextClip?.textOverlay?.customEffectName || selectedTemplate.name} Custom`,
                            activeEffectCode
                          )
                        }
                        className="px-1.5 py-0.5 rounded bg-violet-600/20 border border-violet-500/40 text-[10px] text-violet-200 hover:bg-violet-600/35 cursor-pointer"
                      >
                        {savedToast ? "Saved" : "Save Custom"}
                      </button>
                      <button
                        type="button"
                        onClick={handleCopyCode}
                        className="px-1.5 py-0.5 rounded bg-[#0e0f13] border border-[#24252d] text-[10px] text-zinc-300 hover:text-white flex items-center gap-1 cursor-pointer"
                      >
                        {copiedCode ? (
                          <Check className="w-2.5 h-2.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-2.5 h-2.5" />
                        )}
                        {copiedCode ? "Copied" : "Copy"}
                      </button>
                      {customEffectCode && selectedTextClip && (
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateTextOverlay?.(selectedTextClip!.id, {
                              customEffectCode: undefined,
                              customEffectName: undefined,
                              customEffectPrompt: undefined,
                            })
                          }
                          className="p-0.5 rounded text-zinc-500 hover:text-zinc-200 cursor-pointer"
                          title="Clear effect code"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                  <textarea
                    rows={7}
                    value={activeEffectCode}
                    spellCheck={false}
                    onChange={(e) => {
                      if (!selectedTextClip) return;
                      onUpdateTextOverlay?.(selectedTextClip.id, {
                        customEffectName:
                          selectedTextClip.textOverlay?.customEffectName ||
                          selectedTemplate.name,
                        customEffectCode: e.target.value,
                      });
                    }}
                    onKeyDown={(e) => e.stopPropagation()}
                    className="w-full rounded-md bg-[#090a0e] border border-[#262730] p-2 font-mono text-[10px] leading-relaxed text-zinc-100 focus:outline-none focus:border-violet-500/60 resize-y"
                  />
                  {customEffectError && (
                    <div className="px-2 py-1 rounded bg-red-950/50 border border-red-500/40 text-[10px] font-mono text-red-300 break-words">
                      {customEffectError}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
        {targetTab === "video" && (
          <div className="space-y-3">
            {selectedEffectClip?.effectConfig ? (
              (() => {
                const ec = selectedEffectClip.effectConfig;
                const presetSchema = videoEffects.find((v) => v.id === ec.effectId);
                const isNewOrCustomEffect =
                  !presetSchema ||
                  (Boolean(ec.code?.trim()) &&
                    (ec.code ?? "").trim() !== (presetSchema.code ?? "").trim());
                const rawSchema = Array.isArray(ec.paramsSchema)
                  ? ec.paramsSchema
                  : Array.isArray(presetSchema?.params)
                    ? presetSchema.params
                    : [];
                const paramDefs = rawSchema.filter(
                  (p): p is NonNullable<typeof p> =>
                    Boolean(p && typeof p === "object" && p.key)
                );
                const updateEffectConfig = (
                  patch: Partial<NonNullable<TimelineClip["effectConfig"]>>
                ) => {
                  onUpdateClip?.(selectedEffectClip.id, {
                    effectConfig: { ...ec, ...patch },
                  });
                };
                return (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#24252d]">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100 truncate">
                          <span className="text-zinc-400">Effects /</span>
                          <span className="truncate">{ec.name}</span>
                        </div>
                        <div className="text-[10px] font-mono text-zinc-500 mt-0.5">
                          Effect · {selectedEffectClip.duration.toFixed(1)}s
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {isNewOrCustomEffect && (
                          <button
                            type="button"
                            onClick={() => {
                              const customId = `fx_user_${Date.now().toString(36)}`;
                              registerCustomVideoEffect({
                                id: customId,
                                name: `${ec.name} (Custom)`,
                                category: presetSchema?.category ?? "custom",
                                description: `Saved from "${ec.name}"`,
                                defaultDuration: selectedEffectClip.duration || 2.0,
                                params: paramDefs,
                                code: ec.code ?? presetSchema?.code ?? "",
                                source: "user",
                              });
                              setVideoEffects(listVideoEffects());
                              setSavedEffectId(selectedEffectClip.id);
                              setTimeout(() => setSavedEffectId(null), 1800);
                            }}
                            title="Save this effect to the Effects library"
                            className="inline-flex items-center gap-1 h-7 rounded-md border border-[#24252d] bg-[#1a1c22] hover:bg-[#24252d] px-2.5 text-[11px] font-medium text-zinc-200 hover:text-white transition cursor-pointer"
                          >
                            <BookmarkPlus className="w-3.5 h-3.5 text-zinc-400" />
                            <span>{savedEffectId === selectedEffectClip.id ? "Saved" : "Save"}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onSelectClip?.("")}
                          title="Back to Effects"
                          className="p-1.5 rounded-md text-zinc-400 hover:text-white hover:bg-white/[0.08] transition cursor-pointer"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <div className="p-3 rounded-xl bg-[#14151a] border border-[#24252d] space-y-2.5">
                      <span className="text-[11px] font-semibold text-zinc-200 block">
                        Effect
                      </span>
                      <SliderRow
                        label="Amount"
                        value={ec.amount ?? 100}
                        min={0}
                        max={100}
                        unit="%"
                        labelWidth="w-20"
                        onChange={(v) => updateEffectConfig({ amount: v })}
                      />
                      <SliderRow
                        label="Fade in"
                        value={ec.fadeIn ?? 0}
                        min={0}
                        max={Math.max(0.5, selectedEffectClip.duration)}
                        step={0.1}
                        decimals={1}
                        unit="s"
                        labelWidth="w-20"
                        onChange={(v) => updateEffectConfig({ fadeIn: v })}
                      />
                      <SliderRow
                        label="Fade out"
                        value={ec.fadeOut ?? 0}
                        min={0}
                        max={Math.max(0.5, selectedEffectClip.duration)}
                        step={0.1}
                        decimals={1}
                        unit="s"
                        labelWidth="w-20"
                        onChange={(v) => updateEffectConfig({ fadeOut: v })}
                      />
                      <div className="flex items-center justify-between gap-2 pt-1 min-w-0">
                        <span className="text-[11px] text-zinc-300 font-medium shrink-0">Apply to</span>
                        <div className="flex items-center gap-0.5 bg-[#0e0f13] p-0.5 rounded-lg border border-[#24252d] shrink-0">
                          {(["all", "subject", "background"] as const).map((target) => (
                            <button
                              key={target}
                              type="button"
                              onClick={() => updateEffectConfig({ applyTo: target })}
                              className={`px-2 py-1 rounded-md text-[11px] capitalize transition-colors cursor-pointer whitespace-nowrap ${
                                (ec.applyTo ?? "all") === target
                                  ? "bg-[#24252d] text-zinc-100 font-medium"
                                  : "text-zinc-400 hover:text-zinc-200"
                              }`}
                            >
                              {target}
                            </button>
                          ))}
                        </div>
                      </div>
                      {(ec.applyTo === "subject" || ec.applyTo === "background") &&
                        (selectedVisualClip && onChangeMatteBrush ? (
                          <div className="pt-1.5">
                            <MatteBrushControls
                              targetClip={selectedVisualClip}
                              activeMatteBrush={activeMatteBrush}
                              onChangeMatteBrush={onChangeMatteBrush}
                              onUpdateClip={onUpdateClip}
                              label="Refine Effect Mask Brush"
                              scope="effect"
                            />
                          </div>
                        ) : (
                          <p className="text-[10.5px] text-zinc-500 pt-1">
                            Uses the active video clip matte at the playhead to isolate the {ec.applyTo}.
                          </p>
                        ))}
                    </div>

                    <div className="p-3 rounded-xl bg-[#14151a] border border-[#24252d] space-y-2.5">
                      <span className="text-[11px] font-semibold text-zinc-200 block">
                        {paramDefs.length > 0 ? "Parameters" : "Animation"}
                      </span>
                      {paramDefs.map((p) => (
                        <SliderRow
                          key={p.key}
                          label={p.label || p.key}
                          value={Number(ec.params?.[p.key] ?? p.defaultValue ?? 0)}
                          min={typeof p.min === "number" ? p.min : 0}
                          max={typeof p.max === "number" ? p.max : 100}
                          step={typeof p.step === "number" && p.step > 0 ? p.step : 1}
                          decimals={(typeof p.step === "number" ? p.step : 1) < 1 ? 1 : 0}
                          unit={p.unit ?? ""}
                          labelWidth="w-20"
                          onChange={(v) =>
                            updateEffectConfig({
                              params: { ...(ec.params ?? {}), [p.key]: v },
                            })
                          }
                        />
                      ))}

                      <div className="flex items-center justify-between py-0.5">
                        <span className="text-[11px] text-zinc-300 font-medium">
                          Animate In &amp; Out
                        </span>
                        <Switch
                          checked={Boolean(ec.animateInOut)}
                          onCheckedChange={(checked) =>
                            updateEffectConfig({ animateInOut: checked })
                          }
                        />
                      </div>

                      {ec.animateInOut && (
                        <>
                          <SliderRow
                            label="Entry Dur"
                            value={ec.entryDuration ?? 0.8}
                            min={0.1}
                            max={3.0}
                            step={0.1}
                            decimals={1}
                            unit="s"
                            labelWidth="w-20"
                            onChange={(v) => updateEffectConfig({ entryDuration: v })}
                          />
                          <SliderRow
                            label="Exit Dur"
                            value={ec.exitDuration ?? 0.6}
                            min={0.1}
                            max={3.0}
                            step={0.1}
                            decimals={1}
                            unit="s"
                            labelWidth="w-20"
                            onChange={(v) => updateEffectConfig({ exitDuration: v })}
                          />
                        </>
                      )}
                    </div>

                    <div className="rounded-xl bg-[#14151a] border border-[#24252d] overflow-hidden">
                      <button
                        type="button"
                        onClick={() => setShowVideoAdvanced((v) => !v)}
                        className="w-full px-3 py-2 flex items-center justify-between text-[11px] font-medium text-zinc-200 hover:text-white cursor-pointer"
                      >
                        <span className="flex items-center gap-1.5">
                          {showVideoAdvanced ? (
                            <ChevronDown className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5" />
                          )}
                          Effect Code
                        </span>
                        <Code2 className="w-3.5 h-3.5 text-zinc-400" />
                      </button>
                      {showVideoAdvanced && (
                        <div className="px-3 pb-3 pt-2 border-t border-[#24252d] space-y-2 bg-[#0e0f13]">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] font-mono text-zinc-400">
                              GLSL Fragment Shader
                            </span>
                            {(isNewOrCustomEffect || savedVideoToast) && (
                              <button
                                type="button"
                                onClick={() => {
                                  const schema = (ec.paramsSchema ?? presetSchema?.params ?? [])
                                    .filter((p): p is NonNullable<typeof p> => Boolean(p && typeof p === "object" && p.key))
                                    .map((p) => ({
                                      ...p,
                                      defaultValue: Number(ec.params?.[p.key] ?? p.defaultValue ?? 0),
                                    }));
                                  const previewFilter = computeDynamicEffectFilterCss(
                                    ec.params ?? {},
                                    typeof (ec.params as Record<string, unknown>)?.filterCss === "string"
                                      ? String((ec.params as Record<string, unknown>).filterCss)
                                      : undefined
                                  );
                                  registerCustomVideoEffect({
                                    name: ec.name.endsWith("(Custom)") ? ec.name : `${ec.name} (Custom)`,
                                    category: "custom",
                                    code: ec.code ?? presetSchema?.code,
                                    previewFilter: previewFilter || undefined,
                                    params: schema,
                                  });
                                  setVideoEffects(listVideoEffects());
                                  setSavedVideoToast(true);
                                  setTimeout(() => setSavedVideoToast(false), 1400);
                                }}
                                className="h-6 px-2.5 rounded-md bg-[#1c1e26] border border-[#2f323f] text-[10px] font-medium text-zinc-100 hover:bg-[#262934] hover:border-[#3e4252] transition-colors cursor-pointer"
                              >
                                {savedVideoToast ? "Saved" : "Save Custom"}
                              </button>
                            )}
                          </div>
                          <textarea
                            rows={7}
                            value={ec.code ?? presetSchema?.code ?? ""}
                            spellCheck={false}
                            onChange={(e) => updateEffectConfig({ code: e.target.value })}
                            onKeyDown={(e) => e.stopPropagation()}
                            className="w-full rounded-md bg-[#090a0e] border border-[#24252d] p-2 font-mono text-[10px] leading-relaxed text-zinc-100 focus:outline-none focus:border-zinc-500 resize-y"
                          />
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()
            ) : (
              <>
              <LibraryBrowser
                kind="video-effect"
                selectedKey={`video-effect:${selectedVideoEffectId}`}
                onSelect={(entry) => setSelectedVideoEffectId(entry.id)}
                onApply={applyVideoEffectEntry}
                onCardPointerDown={(entry, e) => {
                  const vfx = videoEffects.find((v) => v.id === entry.id);
                  if (!vfx) return;
                  const dragItem: PresetDragItem = {
                    kind: "effect-preset",
                    type: "effect",
                    id: vfx.id,
                    name: vfx.name,
                    duration: vfx.defaultDuration || 2.0,
                    preset: vfx,
                  };
                  initiatePointerDrag(
                    e,
                    dragItem as any,
                    (dragged, targetTrackId, clientX) => {
                      onAddMediaClipAtClientX?.(dragged, targetTrackId, clientX);
                    }
                  );
                }}
                onCardDragStart={(entry, e) => {
                  const vfx = videoEffects.find((v) => v.id === entry.id);
                  if (!vfx) return;
                  const dragItem: PresetDragItem = {
                    kind: "effect-preset",
                    type: "effect",
                    id: vfx.id,
                    name: vfx.name,
                    duration: vfx.defaultDuration || 2.0,
                    preset: vfx,
                  };
                  setGlobalDraggedMedia(dragItem);
                  try {
                    const payload = JSON.stringify(dragItem);
                    e.dataTransfer.setData("media-item", payload);
                    e.dataTransfer.setData("application/json", payload);
                    e.dataTransfer.setData("text/plain", vfx.name || payload);
                    e.dataTransfer.effectAllowed = "copy";
                  } catch {}
                }}
                onCreateWithAi={handleCreateWithAi}
                headerSlot={
                  <LibraryJsonButtons
                    onImport={(raw) => {
                      importVideoEffectsJson(raw);
                      setVideoEffects(listVideoEffects());
                    }}
                    exportJson={exportVideoEffectsJson}
                    exportFileName="loupe-video-effects.json"
                    importTitle="Import Video Effects JSON"
                    exportTitle="Export Video Effects JSON"
                  />
                }
              />
              </>
            )}
          </div>
        )}

        {false && targetTab === "motion" && (
          <div className="space-y-3">
            {!selectedTextClip && (
              <div className="px-3 py-2 rounded-xl bg-[#14151a] border border-[#24252d] text-[11px] text-zinc-400">
                Select a text or caption clip on the timeline to animate it.
              </div>
            )}

            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: "in", label: "→ In" },
                  { id: "loop", label: "↻ Loop" },
                  { id: "out", label: "Out →" },
                ] as const
              ).map((phase) => (
                <button
                  key={phase.id}
                  type="button"
                  onClick={() => setMotionPhase(phase.id)}
                  className={`py-1.5 rounded-lg text-[11px] font-medium border transition cursor-pointer ${
                    motionPhase === phase.id
                      ? "bg-violet-600/25 border-violet-500 text-violet-100"
                      : "bg-[#14151a] border-[#24252d] text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {phase.label}
                </button>
              ))}
            </div>

            <LibraryBrowser
              key={motionPhase}
              kind="text-motion"
              selectedKey={`text-motion:${selectedMotionId}`}
              filter={isMotionInPhase}
              isEntryActive={isMotionOnClip}
              disabledReason={selectedTextClip ? undefined : NO_TEXT_CLIP_REASON}
              onSelect={(entry) => {
                setSelectedMotionId(entry.id);
                setMotionCodeDraft(motionById.get(entry.id)?.code ?? "");
              }}
              onApply={applyMotionEntry}
              onCreateWithAi={handleCreateWithAi}
              headerSlot={
                <LibraryJsonButtons
                  onImport={(raw) => {
                    importTextMotionsJson(raw);
                    setAllMotions(listTextMotions());
                  }}
                  exportJson={exportTextMotionsJson}
                  exportFileName="loupe-text-motions.json"
                  importTitle="Import Motions JSON"
                  exportTitle="Export Custom Motions JSON"
                />
              }
            />
            <div className="p-3 rounded-xl bg-[#14151a] border border-[#24252d] space-y-2.5">
              <SliderRow
                label="Duration"
                value={
                  motionPhase === "out"
                    ? selectedTextClip?.textOverlay?.outDuration ?? 0.4
                    : selectedTextClip?.textOverlay?.animationDuration ?? 0.6
                }
                min={0.1}
                max={2.5}
                step={0.05}
                decimals={2}
                unit="s"
                labelWidth="w-16"
                onChange={(val) => {
                  if (!selectedTextClip) return;
                  onUpdateTextOverlay?.(
                    selectedTextClip.id,
                    motionPhase === "out"
                      ? { outDuration: val }
                      : { animationDuration: val }
                  );
                }}
              />
              <SliderRow
                label="Delay"
                value={motionDelaySec}
                min={0}
                max={1.5}
                step={0.1}
                decimals={1}
                unit="s"
                labelWidth="w-16"
                onChange={setMotionDelaySec}
              />
              <SliderRow
                label="Intensity"
                value={motionIntensity}
                min={20}
                max={150}
                step={5}
                unit="%"
                labelWidth="w-16"
                onChange={setMotionIntensity}
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={selectedTextClip?.textOverlay?.animationEasing ?? "ease-out"}
                  disabled={!selectedTextClip}
                  onChange={(e) => {
                    if (!selectedTextClip) return;
                    onUpdateTextOverlay?.(selectedTextClip.id, {
                      animationEasing: e.target.value,
                    });
                  }}
                  className="h-7 rounded-md bg-[#0e0f13] border border-[#24252d] px-2 text-[11px] text-zinc-200 focus:outline-none"
                >
                  <option value="ease-out">Ease Out</option>
                  <option value="ease-in">Ease In</option>
                  <option value="ease-in-out">Ease In-Out</option>
                  <option value="linear">Linear</option>
                </select>
                <select
                  value={motionDirection}
                  onChange={(e) => setMotionDirection(e.target.value as any)}
                  className="h-7 rounded-md bg-[#0e0f13] border border-[#24252d] px-2 text-[11px] text-zinc-200 focus:outline-none"
                >
                  <option value="up">Dir: Up</option>
                  <option value="down">Dir: Down</option>
                  <option value="left">Dir: Left</option>
                  <option value="right">Dir: Right</option>
                </select>
              </div>
              <button
                type="button"
                disabled={!selectedTextClip}
                onClick={() =>
                  selectedTextClip && onPreviewTextClip?.(selectedTextClip.start)
                }
                className="w-full py-2 rounded-lg bg-[#1b1c24] hover:bg-[#24252d] border border-[#2e303b] disabled:opacity-40 text-xs font-medium text-zinc-100 flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                Preview Animation
              </button>
            </div>

            <div className="rounded-xl bg-[#14151a] border border-[#24252d] overflow-hidden">
              <button
                type="button"
                onClick={() => setShowMotionAdvanced((v) => !v)}
                className="w-full px-3 py-2 flex items-center justify-between text-[11px] font-medium text-zinc-300 hover:text-white cursor-pointer"
              >
                <span className="flex items-center gap-1.5">
                  {showMotionAdvanced ? (
                    <ChevronDown className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5" />
                  )}
                  Advanced Options
                </span>
                <Code2 className="w-3.5 h-3.5 text-zinc-500" />
              </button>
              {showMotionAdvanced && (
                <div className="px-3 pb-3 pt-2 border-t border-[#24252d] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-mono text-zinc-400 truncate">
                      {selectedMotionEntry?.name || "Motion"} (Editable TS)
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={Boolean(motionCodeError)}
                        onClick={() => {
                          if (!motionCodeDraft.trim() || motionCodeError) return;
                          const baseName = selectedMotionEntry?.name || "Custom Motion";
                          const saved = registerCustomTextMotion({
                            name: baseName.includes("(Custom)")
                              ? baseName
                              : `${baseName} (Custom)`,
                            phase: motionPhase,
                            category: "custom",
                            animationId: selectedMotionEntry?.animationId ?? "fade",
                            defaultDuration:
                              motionPhase === "out"
                                ? selectedTextClip?.textOverlay?.outDuration ?? 0.4
                                : selectedTextClip?.textOverlay?.animationDuration ?? 0.6,
                            defaultEasing:
                              selectedTextClip?.textOverlay?.animationEasing ?? "ease-out",
                            defaultDirection: motionDirection,
                            defaultIntensity: motionIntensity,
                            code: motionCodeDraft,
                            source: "user",
                          });
                          setAllMotions(listTextMotions());
                          setSelectedMotionId(saved.id);
                          setSavedMotionToast(true);
                          setTimeout(() => setSavedMotionToast(false), 1400);
                        }}
                        className="px-1.5 py-0.5 rounded bg-violet-600/20 border border-violet-500/40 text-[10px] text-violet-200 hover:bg-violet-600/35 disabled:opacity-40 cursor-pointer"
                      >
                        {savedMotionToast ? "Saved" : "Save Custom"}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(motionCodeDraft);
                            setCopiedMotionCode(true);
                            setTimeout(() => setCopiedMotionCode(false), 1200);
                          } catch {}
                        }}
                        className="px-1.5 py-0.5 rounded bg-[#0e0f13] border border-[#24252d] text-[10px] text-zinc-300 hover:text-white flex items-center gap-1 cursor-pointer"
                      >
                        {copiedMotionCode ? (
                          <Check className="w-2.5 h-2.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-2.5 h-2.5" />
                        )}
                        {copiedMotionCode ? "Copied" : "Copy"}
                      </button>
                    </div>
                  </div>
                  <textarea
                    rows={6}
                    value={motionCodeDraft}
                    spellCheck={false}
                    onChange={(e) => setMotionCodeDraft(e.target.value)}
                    onKeyDown={(e) => e.stopPropagation()}
                    className="w-full rounded-md bg-[#090a0e] border border-[#262730] p-2 font-mono text-[10px] leading-relaxed text-zinc-100 focus:outline-none focus:border-violet-500/60 resize-y"
                  />
                  {motionCodeError && (
                    <div className="px-2 py-1 rounded bg-red-950/50 border border-red-500/40 text-[10px] font-mono text-red-300 break-words">
                      {motionCodeError}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
