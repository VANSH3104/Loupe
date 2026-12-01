import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Download,
  Film,
  Layers,
  Play,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Type,
  Upload,
  Wand2,
  X,
} from "lucide-react";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SliderRow } from "@/components/ui/slider-row";
import { Switch } from "@/components/ui/switch";
import {
  BUILTIN_TEXT_EFFECT_TEMPLATES,
  TEXT_EFFECT_CATEGORIES,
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
  exportVideoEffectsJson,
  importVideoEffectsJson,
  listVideoEffects,
  registerCustomVideoEffect,
  VIDEO_EFFECT_CATEGORIES,
  type VideoEffectPreset,
} from "@/lib/video-effects-registry";
import {
  exportTextMotionsJson,
  importTextMotionsJson,
  listTextMotions,
  registerCustomTextMotion,
  TEXT_MOTION_CATEGORIES,
  type TextMotionPhase,
  type TextMotionPresetEntry,
} from "@/lib/text-motion-registry";
import type { TextAnimationId } from "@/lib/text-animations";
import type { TimelineClip } from "@/types/editor";
import type { ClipColorGrade } from "@/types/models";

type EffectsTargetTab = "video" | "text" | "motion";

export interface EffectsPanelProps {
  selectedTextClip?: TimelineClip | null;
  selectedVisualClip?: TimelineClip | null;
  selectedEffectClip?: TimelineClip | null;
  onAddEffectClip?: (preset: VideoEffectPreset) => void;
  onSelectClip?: (id: string) => void;
  onUpdateTextOverlay?: (
    clipId: string,
    patch: Partial<NonNullable<TimelineClip["textOverlay"]>>
  ) => void;
  onUpdateClip?: (clipId: string, updates: Partial<TimelineClip>) => void;
  onPreviewTextClip?: (startTime: number) => void;
}

export function EffectsPanel({
  selectedTextClip = null,
  selectedVisualClip = null,
  selectedEffectClip = null,
  onAddEffectClip,
  onSelectClip,
  onUpdateTextOverlay,
  onUpdateClip,
  onPreviewTextClip,
}: EffectsPanelProps) {
  const [targetTab, setTargetTab] = useState<EffectsTargetTab>("video");

  useEffect(() => {
    if (selectedEffectClip) {
      setTargetTab("video");
    }
  }, [selectedEffectClip]);

  // --- TEXT EFFECTS STATE ---
  const [effectCategory, setEffectCategory] = useState<string>("all");
  const [effectSearch, setEffectSearch] = useState("");
  const [selectedEffectId, setSelectedEffectId] = useState<string>("fx_neon_glow");
  const [fxColor, setFxColor] = useState("#a855f7");
  const [fxIntensity, setFxIntensity] = useState(80);
  const [fxSpread, setFxSpread] = useState(14);
  const [fxDuration, setFxDuration] = useState(1.1);
  const [fxAnimation, setFxAnimation] = useState<TextAnimationId>("pulse");
  const [showAdvancedCode, setShowAdvancedCode] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [savedToast, setSavedToast] = useState(false);

  const [savedCustomEffects, setSavedCustomEffects] = useState<StoredTextEffectEntry[]>(() =>
    listCustomTextEffects()
  );
  const textImportRef = useRef<HTMLInputElement | null>(null);

  // --- VIDEO EFFECTS STATE ---
  const [videoEffects, setVideoEffects] = useState<VideoEffectPreset[]>(() => listVideoEffects());
  const [videoCategory, setVideoCategory] = useState<string>("all");
  const [activeVideoCategoryPage, setActiveVideoCategoryPage] = useState<string | null>(null);
  const [activeTextCategoryPage, setActiveTextCategoryPage] = useState<string | null>(null);
  const [videoSearch, setVideoSearch] = useState("");
  const [selectedVideoEffectId, setSelectedVideoEffectId] = useState<string>("vfx_halation");
  const [showVideoAdvanced, setShowVideoAdvanced] = useState(true);
  const [savedVideoToast, setSavedVideoToast] = useState(false);
  const videoImportRef = useRef<HTMLInputElement | null>(null);

  // --- MOTION STATE (moved from TextPanel) ---
  const [motionPhase, setMotionPhase] = useState<TextMotionPhase>("in");
  const [motionSearch, setMotionSearch] = useState("");
  const [activeMotionCategoryPage, setActiveMotionCategoryPage] = useState<string | null>(null);
  const [allMotions, setAllMotions] = useState<TextMotionPresetEntry[]>(() => listTextMotions());
  const [selectedMotionId, setSelectedMotionId] = useState<string>("mot_fade_in");
  const [motionDelaySec, setMotionDelaySec] = useState(0);
  const [motionDirection, setMotionDirection] = useState<"up" | "down" | "left" | "right">("up");
  const [motionIntensity, setMotionIntensity] = useState(80);
  const [hoveredMotionId, setHoveredMotionId] = useState<string | null>(null);
  const [showMotionAdvanced, setShowMotionAdvanced] = useState(false);
  const [motionCodeDraft, setMotionCodeDraft] = useState("");
  const [copiedMotionCode, setCopiedMotionCode] = useState(false);
  const [savedMotionToast, setSavedMotionToast] = useState(false);
  const motionImportRef = useRef<HTMLInputElement | null>(null);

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

  const filteredMotions = useMemo(() => {
    const q = motionSearch.trim().toLowerCase();
    return allMotions.filter((m) => {
      if (m.phase !== motionPhase) return false;
      if (!q) return true;
      return m.name.toLowerCase().includes(q) || m.category.toLowerCase().includes(q);
    });
  }, [allMotions, motionPhase, motionSearch]);

  const selectedMotionEntry = useMemo(
    () =>
      allMotions.find((m) => m.id === selectedMotionId) ??
      filteredMotions[0] ??
      allMotions[0],
    [allMotions, selectedMotionId, filteredMotions]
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

  const filteredEffectTemplates = useMemo(() => {
    const q = effectSearch.trim().toLowerCase();
    return BUILTIN_TEXT_EFFECT_TEMPLATES.filter((fx) => {
      if (effectCategory !== "all" && fx.category !== effectCategory) return false;
      if (!q) return true;
      return (
        fx.name.toLowerCase().includes(q) ||
        fx.category.includes(q) ||
        fx.description.toLowerCase().includes(q)
      );
    });
  }, [effectCategory, effectSearch]);

  const filteredCustomTextEffects = useMemo(() => {
    const q = effectSearch.trim().toLowerCase();
    return savedCustomEffects.filter((fx) => {
      if (effectCategory !== "all" && effectCategory !== "custom") return false;
      if (!q) return true;
      return (
        fx.name.toLowerCase().includes(q) ||
        (fx.prompt?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [savedCustomEffects, effectCategory, effectSearch]);

  const filteredVideoEffects = useMemo(() => {
    const q = videoSearch.trim().toLowerCase();
    return videoEffects.filter((fx) => {
      if (videoCategory !== "all" && fx.category !== videoCategory) return false;
      if (!q) return true;
      return (
        fx.name.toLowerCase().includes(q) ||
        fx.category.includes(q) ||
        fx.description.toLowerCase().includes(q)
      );
    });
  }, [videoEffects, videoCategory, videoSearch]);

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

  const handleExportTextEffects = () => {
    const json = exportTextEffectsJson();
    const blob = new Blob([json], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "loupe-text-effects.json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleExportVideoEffects = () => {
    const json = exportVideoEffectsJson();
    const blob = new Blob([json], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "loupe-video-effects.json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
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

  const updateVisualGrade = (patch: Partial<ClipColorGrade>) => {
    if (!selectedVisualClip || !onUpdateClip) return;
    onUpdateClip(selectedVisualClip.id, {
      colorGrade: {
        ...(selectedVisualClip.colorGrade ?? {}),
        ...patch,
      },
    });
  };

  return (
    <div className="flex-1 flex flex-col overflow-hidden select-none text-xs bg-[#0e0f13]">
      {/* Top Switcher: Video | Text */}
      <div className="p-2.5 border-b border-[#24252d] bg-[#14151a] space-y-2 shrink-0">
        <div className="flex items-center justify-between px-0.5">
          <div className="min-w-0">
            <h3 className="text-xs font-semibold text-zinc-100 leading-tight">
              Effects
            </h3>
            <p className="text-[10px] text-zinc-500 truncate">
              {targetTab === "text"
                ? selectedTextClip?.textOverlay
                  ? `"${selectedTextClip.textOverlay.text.slice(0, 26)}"`
                  : "Select a text clip"
                : selectedVisualClip
                ? selectedVisualClip.name || "Video clip selected"
                : "Select a video or image clip"}
            </p>
          </div>
          {targetTab === "text" && selectedTextClip && (
            <button
              type="button"
              onClick={() =>
                onUpdateTextOverlay?.(selectedTextClip.id, {
                  customEffectCode: undefined,
                  customEffectName: undefined,
                  customEffectPrompt: undefined,
                  shadowBlur: 12,
                  shadowColor: "rgba(0,0,0,0.85)",
                })
              }
              title="Reset text effect"
              className="px-2 py-1 rounded-md bg-[#0e0f13] border border-[#24252d] hover:border-zinc-500 text-[10px] text-zinc-400 hover:text-zinc-100 flex items-center gap-1 transition cursor-pointer"
            >
              <RotateCcw className="w-2.5 h-2.5" />
              Reset
            </button>
          )}
        </div>

        <Tabs
          value={targetTab}
          onValueChange={(v) => setTargetTab(v as EffectsTargetTab)}
        >
          <TabsList className="grid grid-cols-3 w-full h-8 p-0.5 rounded-lg bg-[#0e0f13] border border-[#24252d]">
            <TabsTrigger
              value="video"
              className="flex items-center justify-center gap-1.5 py-1 px-2 rounded-md text-[11px] font-medium text-zinc-400 hover:text-zinc-200 data-active:bg-violet-600/25 data-active:text-violet-100 data-active:border-violet-500/40 cursor-pointer"
            >
              <Film className="w-3.5 h-3.5 shrink-0" />
              <span>Video</span>
            </TabsTrigger>
            <TabsTrigger
              value="text"
              className="flex items-center justify-center gap-1.5 py-1 px-2 rounded-md text-[11px] font-medium text-zinc-400 hover:text-zinc-200 data-active:bg-violet-600/25 data-active:text-violet-100 data-active:border-violet-500/40 cursor-pointer"
            >
              <Type className="w-3.5 h-3.5 shrink-0" />
              <span>Text</span>
            </TabsTrigger>
            <TabsTrigger
              value="motion"
              className="flex items-center justify-center gap-1.5 py-1 px-2 rounded-md text-[11px] font-medium text-zinc-400 hover:text-zinc-200 data-active:bg-violet-600/25 data-active:text-violet-100 data-active:border-violet-500/40 cursor-pointer"
            >
              <Wand2 className="w-3.5 h-3.5 shrink-0" />
              <span>Motion</span>
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3 custom-scrollbar">
        {targetTab === "text" && (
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
                    : selectedTextClip.textOverlay?.behindSubject
                    ? "bg-sky-500/20 border-sky-400/70 text-sky-200 cursor-pointer"
                    : "bg-[#1b1c22] border-[#292a34] text-zinc-300 hover:border-zinc-500 cursor-pointer"
                }`}
              >
                {selectedTextClip?.textOverlay?.behindSubject ? "On" : "Off"}
              </button>
            </div>

            {/* Text Effects Search + Import/Export JSON */}
                <div className="flex items-center gap-1.5">
                  <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={effectSearch}
                      onChange={(e) => setEffectSearch(e.target.value)}
                      onKeyDown={(e) => e.stopPropagation()}
                      placeholder="Search text effects..."
                      className="w-full h-8 rounded-lg bg-[#14151a] border border-[#24252d] pl-8 pr-2.5 text-xs text-zinc-200 placeholder:text-zinc-500 focus:outline-none focus:border-violet-500/60"
                    />
                  </div>
                  <input
                    ref={textImportRef}
                    type="file"
                    accept=".json,application/json"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (!file) return;
                      try {
                        importTextEffectsJson(await file.text());
                        setSavedCustomEffects(listCustomTextEffects());
                      } catch {
                        // ignore invalid JSON
                      }
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => textImportRef.current?.click()}
                    title="Import Effects JSON"
                    className="h-8 px-2 rounded-lg bg-[#14151a] border border-[#24252d] hover:border-zinc-500 text-zinc-300 hover:text-white flex items-center cursor-pointer"
                  >
                    <Upload className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={handleExportTextEffects}
                    title="Export Custom Effects JSON"
                    className="h-8 px-2 rounded-lg bg-[#14151a] border border-[#24252d] hover:border-zinc-500 text-zinc-300 hover:text-white flex items-center cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                  </button>
                </div>

                {activeTextCategoryPage && (
                  <div className="flex items-center justify-between pb-1 border-b border-[#24252d]">
                    <button
                      type="button"
                      onClick={() => setActiveTextCategoryPage(null)}
                      className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-300 hover:text-white cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>
                        {TEXT_EFFECT_CATEGORIES.find((c) => c.id === activeTextCategoryPage)?.label}
                      </span>
                    </button>
                    <span className="text-[10px] text-zinc-500">All Effects</span>
                  </div>
                )}

                {/* Effect Categories */}
                {!activeTextCategoryPage && (
                  <div className="flex items-center gap-1 overflow-x-auto pb-1">
                    {TEXT_EFFECT_CATEGORIES.map((cat) => (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setEffectCategory(cat.id)}
                        className={`px-2 py-0.5 rounded-full text-[10px] border shrink-0 transition cursor-pointer ${
                          effectCategory === cat.id
                            ? "bg-violet-600/25 border-violet-500 text-violet-100"
                            : "bg-[#14151a] border-[#24252d] text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        {cat.label}
                      </button>
                    ))}
                  </div>
                )}

                {(() => {
                  const limit = activeTextCategoryPage || effectSearch.trim() ? 999 : 6;
                  const visibleTextFx = activeTextCategoryPage
                    ? filteredEffectTemplates.filter((f) => f.category === activeTextCategoryPage)
                    : filteredEffectTemplates.slice(0, limit);
                  const hasMoreText = !activeTextCategoryPage && !effectSearch.trim() && filteredEffectTemplates.length > 6;
                  return (
                    <>
                      {hasMoreText && (
                        <div className="flex items-center justify-between">
                          <span className="text-[10.5px] font-semibold text-zinc-300">
                            {TEXT_EFFECT_CATEGORIES.find((c) => c.id === effectCategory)?.label || "Effects"}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setActiveTextCategoryPage(
                                effectCategory === "all" ? "glow" : effectCategory
                              )
                            }
                            className="text-[10px] font-medium text-violet-300 hover:text-violet-200 cursor-pointer"
                          >
                            Show More ({filteredEffectTemplates.length}) →
                          </button>
                        </div>
                      )}
                      <div className="grid grid-cols-3 gap-1.5">
                        {visibleTextFx.map((fx) => {
                          const isSelected =
                            selectedEffectId === fx.id &&
                            !savedCustomEffects.some(
                              (c) => c.name === selectedTextClip?.textOverlay?.customEffectName
                            );
                          return (
                            <button
                              key={fx.id}
                              type="button"
                              onClick={() => handleSelectEffectCard(fx)}
                              className={`relative flex flex-col overflow-hidden rounded-xl border transition cursor-pointer ${
                                isSelected
                                  ? "bg-violet-600/15 border-violet-500"
                                  : "bg-[#14151a] border-[#24252d] hover:border-zinc-500"
                              }`}
                            >
                              {isSelected && (
                                <span className="absolute top-1 right-1 w-3.5 h-3.5 rounded-full bg-violet-500 text-white flex items-center justify-center">
                                  <Check className="w-2.5 h-2.5" />
                                </span>
                              )}
                              <div className="h-12 w-full bg-[#191a22] flex items-center justify-center overflow-hidden px-1">
                                <span
                                  className="text-sm font-extrabold"
                                  style={fx.previewStyle(
                                    fx.defaultColor,
                                    fx.defaultIntensity,
                                    fx.defaultSpread
                                  )}
                                >
                                  Aa
                                </span>
                              </div>
                              <div className="w-full px-1.5 py-1 border-t border-[#24252d] bg-[#14151a] text-center">
                                <span className="text-[10px] font-medium text-zinc-200 truncate block">
                                  {fx.name}
                                </span>
                              </div>
                            </button>
                          );
                        })}

                  {filteredCustomTextEffects.map((preset) => {
                    const isCustomSelected =
                      selectedTextClip?.textOverlay?.customEffectName === preset.name;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          if (!selectedTextClip) return;
                          onUpdateTextOverlay?.(selectedTextClip.id, {
                            customEffectName: preset.name,
                            customEffectPrompt: preset.prompt,
                            customEffectCode: preset.code,
                          });
                          onPreviewTextClip?.(selectedTextClip.start);
                        }}
                        className={`relative flex flex-col overflow-hidden rounded-xl border transition cursor-pointer ${
                          isCustomSelected
                            ? "bg-violet-600/15 border-violet-500"
                            : "bg-[#14151a] border-[#24252d] hover:border-violet-400/60"
                        }`}
                      >
                        <span className="absolute top-1 left-1 px-1 rounded bg-violet-600/30 text-[8px] font-mono text-violet-200">
                          Custom
                        </span>
                        <div className="h-12 w-full bg-[#191a22] flex items-center justify-center overflow-hidden px-1">
                          <span
                            className="text-sm font-extrabold text-violet-200"
                            style={{ textShadow: "0 0 10px rgba(168,85,247,0.65)" }}
                          >
                            Aa
                          </span>
                        </div>
                        <div className="w-full px-1.5 py-1 border-t border-[#24252d] bg-[#14151a] text-center">
                          <span className="text-[10px] font-medium text-zinc-200 truncate block">
                            {preset.name}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                      </div>
                    </>
                  );
                })()}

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
                            onUpdateTextOverlay?.(selectedTextClip.id, {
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
                const updateEffectConfig = (
                  patch: Partial<NonNullable<TimelineClip["effectConfig"]>>
                ) => {
                  onUpdateClip?.(selectedEffectClip.id, {
                    effectConfig: { ...ec, ...patch },
                  });
                };
                return (
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2 pb-2 border-b border-[#24252d]">
                      <div>
                        <div className="text-[11px] font-semibold text-zinc-100">
                          <span className="text-zinc-400">Effects / </span>
                          {ec.name}
                        </div>
                        <div className="text-[10px] text-zinc-500 mt-0.5">
                          Effect · {selectedEffectClip.duration.toFixed(1)}s
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onSelectClip?.("")}
                        title="Back to Effects"
                        className="p-1 rounded hover:bg-[#1b1c24] text-zinc-400 hover:text-white cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="p-2.5 rounded-xl bg-[#14151a] border border-[#24252d] space-y-2">
                      <span className="text-[10.5px] font-semibold text-zinc-300 block">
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
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <span className="text-xs text-zinc-300 font-medium">Apply to</span>
                        <div className="flex items-center gap-0.5 bg-[#0e0f13] p-0.5 rounded-md border border-[#24252d]">
                          {(["all", "subject", "background"] as const).map((target) => (
                            <button
                              key={target}
                              type="button"
                              onClick={() => updateEffectConfig({ applyTo: target })}
                              className={`px-2 py-0.5 rounded text-[10.5px] capitalize cursor-pointer ${
                                (ec.applyTo ?? "all") === target
                                  ? "bg-[#24252d] text-white font-medium"
                                  : "text-zinc-400 hover:text-zinc-200"
                              }`}
                            >
                              {target}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="p-2.5 rounded-xl bg-[#14151a] border border-[#24252d] space-y-2">
                      <span className="text-[10.5px] font-semibold text-zinc-300 block">
                        Parameters
                      </span>
                      {(presetSchema?.params ?? []).map((p) => (
                        <SliderRow
                          key={p.key}
                          label={p.label}
                          value={Number(ec.params?.[p.key] ?? p.defaultValue)}
                          min={p.min}
                          max={p.max}
                          step={p.step ?? 1}
                          unit={p.unit ?? ""}
                          labelWidth="w-24"
                          onChange={(v) =>
                            updateEffectConfig({
                              params: { ...(ec.params ?? {}), [p.key]: v },
                            })
                          }
                        />
                      ))}

                      <div className="flex items-center justify-between py-1">
                        <span className="text-xs text-zinc-300 font-medium">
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
                            labelWidth="w-24"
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
                            labelWidth="w-24"
                            onChange={(v) => updateEffectConfig({ exitDuration: v })}
                          />
                        </>
                      )}
                    </div>

                    <div className="rounded-xl bg-[#14151a] border border-[#24252d] overflow-hidden">
                      <button
                        type="button"
                        onClick={() => setShowVideoAdvanced((v) => !v)}
                        className="w-full px-3 py-2 flex items-center justify-between text-[11px] font-medium text-zinc-300 hover:text-white cursor-pointer"
                      >
                        <span className="flex items-center gap-1.5">
                          {showVideoAdvanced ? (
                            <ChevronDown className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5" />
                          )}
                          Code
                        </span>
                        <Code2 className="w-3.5 h-3.5 text-zinc-500" />
                      </button>
                      {showVideoAdvanced && (
                        <div className="px-3 pb-3 pt-2 border-t border-[#24252d] space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] font-mono text-zinc-400">
                              Effect Shader (GLSL)
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                registerCustomVideoEffect({
                                  name: `${ec.name} (Custom)`,
                                  category: "custom",
                                  code: ec.code,
                                  params: presetSchema?.params,
                                });
                                setVideoEffects(listVideoEffects());
                                setSavedVideoToast(true);
                                setTimeout(() => setSavedVideoToast(false), 1400);
                              }}
                              className="px-2 py-0.5 rounded bg-violet-600/20 border border-violet-500/40 text-[10px] text-violet-200 hover:bg-violet-600/35 cursor-pointer"
                            >
                              {savedVideoToast ? "Saved" : "Save Custom"}
                            </button>
                          </div>
                          <textarea
                            rows={7}
                            value={ec.code ?? presetSchema?.code ?? ""}
                            spellCheck={false}
                            onChange={(e) => updateEffectConfig({ code: e.target.value })}
                            onKeyDown={(e) => e.stopPropagation()}
                            className="w-full rounded-md bg-[#090a0e] border border-[#262730] p-2 font-mono text-[10px] leading-relaxed text-zinc-100 focus:outline-none focus:border-violet-500/60 resize-y"
                          />
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()
            ) : (
              <>
                <div className="flex items-center gap-1.5">
                  <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={videoSearch}
                      onChange={(e) => setVideoSearch(e.target.value)}
                      onKeyDown={(e) => e.stopPropagation()}
                      placeholder="Search video effects..."
                      className="w-full h-8 rounded-lg bg-[#14151a] border border-[#24252d] pl-8 pr-2.5 text-xs text-zinc-200 placeholder:text-zinc-500 focus:outline-none focus:border-violet-500/60"
                    />
                  </div>
                  <input
                    ref={videoImportRef}
                    type="file"
                    accept=".json,application/json"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (!file) return;
                      try {
                        importVideoEffectsJson(await file.text());
                        setVideoEffects(listVideoEffects());
                      } catch {
                        // ignore invalid JSON
                      }
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => videoImportRef.current?.click()}
                    title="Import Video Effects JSON"
                    className="h-8 px-2 rounded-lg bg-[#14151a] border border-[#24252d] hover:border-zinc-500 text-zinc-300 hover:text-white flex items-center cursor-pointer"
                  >
                    <Upload className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={handleExportVideoEffects}
                    title="Export Video Effects JSON"
                    className="h-8 px-2 rounded-lg bg-[#14151a] border border-[#24252d] hover:border-zinc-500 text-zinc-300 hover:text-white flex items-center cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                  </button>
                </div>

                {!activeVideoCategoryPage && (
                  <div className="flex items-center gap-1 overflow-x-auto pb-1">
                    {VIDEO_EFFECT_CATEGORIES.map((cat) => (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setVideoCategory(cat.id)}
                        className={`px-2 py-0.5 rounded-full text-[10px] border shrink-0 transition cursor-pointer ${
                          videoCategory === cat.id
                            ? "bg-violet-600/25 border-violet-500 text-violet-100"
                            : "bg-[#14151a] border-[#24252d] text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        {cat.label}
                      </button>
                    ))}
                  </div>
                )}

                {activeVideoCategoryPage && (
                  <div className="flex items-center justify-between pb-1 border-b border-[#24252d]">
                    <button
                      type="button"
                      onClick={() => setActiveVideoCategoryPage(null)}
                      className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-300 hover:text-white cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>
                        {VIDEO_EFFECT_CATEGORIES.find((c) => c.id === activeVideoCategoryPage)?.label}
                      </span>
                    </button>
                    <span className="text-[10px] text-zinc-500">All Effects</span>
                  </div>
                )}

                {VIDEO_EFFECT_CATEGORIES.filter(
                  (c) =>
                    c.id !== "all" &&
                    (activeVideoCategoryPage
                      ? c.id === activeVideoCategoryPage
                      : videoCategory === "all" || videoCategory === c.id)
                ).map((cat) => {
                  const items = filteredVideoEffects.filter((v) => v.category === cat.id);
                  if (items.length === 0) return null;
                  const isDrilldown = activeVideoCategoryPage === cat.id;
                  const visibleItems = isDrilldown || videoSearch.trim() ? items : items.slice(0, 6);
                  return (
                    <div key={cat.id} className="space-y-2">
                      {!isDrilldown && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-zinc-200">
                            {cat.label}
                          </span>
                          {items.length > 6 && !videoSearch.trim() && (
                            <button
                              type="button"
                              onClick={() => setActiveVideoCategoryPage(cat.id)}
                              className="text-[10px] font-medium text-violet-300 hover:text-violet-200 cursor-pointer"
                            >
                              Show More ({items.length}) →
                            </button>
                          )}
                        </div>
                      )}
                      <div className="grid grid-cols-3 gap-1.5">
                        {visibleItems.map((vfx) => {
                          const isSelected = selectedVideoEffectId === vfx.id;
                          return (
                            <button
                              key={vfx.id}
                              type="button"
                              onClick={() => {
                                setSelectedVideoEffectId(vfx.id);
                                if (onAddEffectClip) {
                                  onAddEffectClip(vfx);
                                } else {
                                  applyVideoEffectToClip(vfx);
                                }
                              }}
                              className={`group relative flex flex-col overflow-hidden rounded-xl border transition cursor-pointer text-left ${
                                isSelected
                                  ? "bg-violet-600/15 border-violet-500"
                                  : "bg-[#14151a] border-[#24252d] hover:border-zinc-500"
                              }`}
                            >
                              <span
                                title="Add to Effects track"
                                className="absolute top-1 right-1 z-10 w-4 h-4 rounded-full bg-black/70 border border-white/20 text-white flex items-center justify-center opacity-80 group-hover:opacity-100"
                              >
                                <Plus className="w-2.5 h-2.5" />
                              </span>
                              <div
                                className="aspect-square w-full flex items-center justify-center overflow-hidden"
                                style={{
                                  background:
                                    vfx.previewGradient ||
                                    `radial-gradient(circle at 50% 45%, ${vfx.accentColor}44, #191a22 80%)`,
                                  filter: vfx.previewFilter,
                                }}
                              >
                                <Film className="w-5 h-5" style={{ color: vfx.accentColor }} />
                              </div>
                              <div className="w-full px-1.5 py-1 border-t border-[#24252d] bg-[#14151a]">
                                <span className="text-[10px] font-medium text-zinc-200 truncate block">
                                  {vfx.name}
                                </span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </>
            )}
          </div>
        )}

        {targetTab === "motion" && (
          <div className="space-y-3">
            <style>{`
              @keyframes lpeFade { 0%,100%{opacity:.25} 50%{opacity:1} }
              @keyframes lpeSlide { 0%{transform:translateX(-12px);opacity:.2} 60%,100%{transform:translateX(0);opacity:1} }
              @keyframes lpeZoom { 0%{transform:scale(.65);opacity:.2} 65%,100%{transform:scale(1);opacity:1} }
              @keyframes lpeBounce { 0%{transform:translateY(-10px)} 50%{transform:translateY(3px)} 75%{transform:translateY(-3px)} 100%{transform:translateY(0)} }
              @keyframes lpeBlur { 0%{filter:blur(4px);opacity:.3} 65%,100%{filter:blur(0);opacity:1} }
              @keyframes lpeGlitch { 0%,100%{transform:translateX(0)} 25%{transform:translateX(-2px)} 50%{transform:translateX(2px)} 75%{transform:translateX(-1px)} }
              @keyframes lpeRise { 0%{transform:translateY(10px);opacity:.2} 65%,100%{transform:translateY(0);opacity:1} }
              @keyframes lpeRotate { 0%{transform:rotate(-12deg) scale(.85);opacity:.3} 65%,100%{transform:rotate(0) scale(1);opacity:1} }
              @keyframes lpePulse { 0%,100%{transform:scale(.95)} 50%{transform:scale(1.08)} }
            `}</style>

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
                  onClick={() => {
                    setMotionPhase(phase.id);
                    setActiveMotionCategoryPage(null);
                  }}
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

            <div className="flex items-center gap-1.5">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={motionSearch}
                  onChange={(e) => setMotionSearch(e.target.value)}
                  onKeyDown={(e) => e.stopPropagation()}
                  placeholder="Search motions..."
                  className="w-full h-8 rounded-lg bg-[#14151a] border border-[#24252d] pl-8 pr-2.5 text-xs text-zinc-200 placeholder:text-zinc-500 focus:outline-none focus:border-violet-500/60"
                />
              </div>
              <input
                ref={motionImportRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  try {
                    importTextMotionsJson(await file.text());
                    setAllMotions(listTextMotions());
                  } catch {}
                }}
              />
              <button
                type="button"
                onClick={() => motionImportRef.current?.click()}
                title="Import Motions JSON"
                className="h-8 px-2 rounded-lg bg-[#14151a] border border-[#24252d] hover:border-zinc-500 text-zinc-300 hover:text-white flex items-center cursor-pointer"
              >
                <Upload className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => {
                  const blob = new Blob([exportTextMotionsJson()], { type: "application/json;charset=utf-8" });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = "loupe-text-motions.json";
                  document.body.appendChild(a);
                  a.click();
                  a.remove();
                  setTimeout(() => URL.revokeObjectURL(url), 1000);
                }}
                title="Export Custom Motions JSON"
                className="h-8 px-2 rounded-lg bg-[#14151a] border border-[#24252d] hover:border-zinc-500 text-zinc-300 hover:text-white flex items-center cursor-pointer"
              >
                <Download className="w-3 h-3" />
              </button>
            </div>

            {activeMotionCategoryPage && (
              <div className="flex items-center justify-between pb-1 border-b border-[#24252d]">
                <button
                  type="button"
                  onClick={() => setActiveMotionCategoryPage(null)}
                  className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-300 hover:text-white cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>
                    {TEXT_MOTION_CATEGORIES.find((c) => c.id === activeMotionCategoryPage)?.label}
                  </span>
                </button>
                <span className="text-[10px] text-zinc-500">All Motions</span>
              </div>
            )}

            {TEXT_MOTION_CATEGORIES.filter(
              (c) =>
                c.id !== "all" &&
                (!activeMotionCategoryPage || c.id === activeMotionCategoryPage)
            ).map((cat) => {
              const items = filteredMotions.filter((m) => m.category === cat.id);
              if (items.length === 0) return null;
              const isDrilldown = activeMotionCategoryPage === cat.id;
              const visibleItems = isDrilldown || motionSearch.trim() ? items : items.slice(0, 6);
              return (
                <div key={cat.id} className="space-y-2">
                  {!isDrilldown && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-zinc-200">
                        {cat.label}
                      </span>
                      {items.length > 6 && !motionSearch.trim() && (
                        <button
                          type="button"
                          onClick={() => setActiveMotionCategoryPage(cat.id)}
                          className="text-[10px] font-medium text-violet-300 hover:text-violet-200 cursor-pointer"
                        >
                          Show More ({items.length}) →
                        </button>
                      )}
                    </div>
                  )}
                  <div className="grid grid-cols-3 gap-1.5">
                    {visibleItems.map((motion) => {
                      const isActive =
                        selectedMotionId === motion.id ||
                        (activeMotionId === motion.animationId &&
                          motion.animationId !== "none" &&
                          !motion.isCustom);
                      const animCss =
                        isActive || hoveredMotionId === motion.id
                          ? motion.previewKeyframes
                          : undefined;
                      return (
                        <button
                          key={motion.id}
                          type="button"
                          onMouseEnter={() => setHoveredMotionId(motion.id)}
                          onMouseLeave={() => setHoveredMotionId(null)}
                          onClick={() => {
                            setSelectedMotionId(motion.id);
                            setMotionCodeDraft(motion.code);
                            if (!selectedTextClip) return;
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
                          }}
                          className={`relative flex flex-col overflow-hidden rounded-xl border transition ${
                            selectedTextClip
                              ? "cursor-pointer"
                              : "opacity-60 cursor-not-allowed"
                          } ${
                            isActive
                              ? "bg-violet-600/15 border-violet-500"
                              : "bg-[#14151a] border-[#24252d] hover:border-zinc-500"
                          }`}
                        >
                          {motion.isCustom && (
                            <span className="absolute top-1 left-1 px-1 rounded bg-violet-600/30 text-[8px] font-mono text-violet-200">
                              Custom
                            </span>
                          )}
                          {isActive && (
                            <span className="absolute top-1 right-1 w-3.5 h-3.5 rounded-full bg-violet-500 text-white flex items-center justify-center">
                              <Check className="w-2.5 h-2.5" />
                            </span>
                          )}
                          <div className="h-12 w-full bg-[#191a22] flex items-center justify-center overflow-hidden">
                            <span
                              className="text-sm font-bold text-white"
                              style={{ animation: animCss }}
                            >
                              {motion.animationId === "typewriter" ? "Aa|" : "Aa"}
                            </span>
                          </div>
                          <div className="w-full px-1.5 py-1 border-t border-[#24252d] bg-[#14151a] text-center">
                            <span className="text-[10px] font-medium text-zinc-200 truncate block">
                              {motion.name}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}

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
