import { createWithAi } from "@/lib/ai/create-with-ai";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, BookmarkPlus, Code2, Layers, Play, RotateCcw, Sparkles, Trash2, Type, Undo2, Redo2, Wand2, X } from "lucide-react";
import {
  TITLE_CARD_PRESETS,
  type TitleCardPreset,
} from "@/lib/captions-engine";
import {
  TEXT_ANIMATION_PRESETS,
  type TextAnimationCategory,
  type TextAnimationId,
} from "@/lib/text-animations";
import {
  compileTextEffectCode,
  deleteCustomTextEffect,
  exportTextEffectsJson,
  importTextEffectsJson,
  listCustomTextEffects,
  registerCustomTextEffect,
} from "@/lib/text-effect-runner";
import { BUILTIN_TEXT_EFFECT_TEMPLATES } from "@/lib/text-effects-catalog";
import { listTextMotions, type TextMotionPresetEntry } from "@/lib/text-motion-registry";
import { LibraryBrowser } from "@/components/library/LibraryBrowser";
import { LibraryJsonButtons } from "@/components/library/LibraryJsonButtons";
import {
  buildEditWithAiPrompt,
  listLibrary,
  subscribeLibrary,
} from "@/lib/library/library-registry";
import type { LibraryEntry, LibraryKind } from "@/lib/library/library-types";
import {
  createDefaultClipMatteState,
  normalizeMatteParams,
} from "@/lib/matting";
import { aiMatteAssistant, matteEditor } from "@/lib/subject-segmentation";
import type { MatteParams, TimelineClip } from "@/types/editor";
import { initiatePointerDrag, setGlobalDraggedMedia } from "@/lib/drag-store";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SliderRow } from "@/components/ui/slider-row";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

type TextPanelSubTab = "titles" | "animations";

const ANIMATION_CATEGORIES: readonly {
  id: TextAnimationCategory;
  label: string;
}[] = [
  { id: "basics", label: "Basics" },
  { id: "reveal", label: "Reveal" },
  { id: "move", label: "Move" },
  { id: "scale-spin", label: "Scale & Spin" },
];

const EASING_OPTIONS: readonly { value: string; label: string }[] = [
  { value: "ease-out", label: "Ease Out" },
  { value: "ease-in", label: "Ease In" },
  { value: "ease-in-out", label: "Ease In Out" },
  { value: "linear", label: "Linear" },
  { value: "back-out", label: "Back Out" },
  { value: "spring", label: "Spring" },
];

export interface TextPanelProps {
  currentTime?: number;
  selectedTextClip?: TimelineClip | null;
  activeVisualClip?: TimelineClip | null;
  onUpdateClip?: (id: string, updates: Partial<TimelineClip>) => void;
  onAddTextClip?: (preset: TitleCardPreset) => void;
  onAddMediaClipAtClientX?: (m: any, trackId: string, clientX: number) => void;
  onUpdateTextOverlay?: (
    clipId: string,
    patch: Partial<NonNullable<TimelineClip["textOverlay"]>>
  ) => void;
  onPreviewTextClip?: (startTime: number) => void;
  onApplyTextStyleToAll?: (sourceClipId: string) => void;
  onDeleteTextClip?: (clipId: string) => void;
  initialSubTab?: "titles" | "effects" | "animations";
  onBackToInspector?: () => void;
  /** Prefills the chat composer with a template request (never auto-sent). */
  onRequestAi?: (text: string) => void;
}

const listSavedTextEffects = (): LibraryEntry[] =>
  listLibrary("text-effect").filter((e) => e.source !== "builtin");

export function TextPanel({
  currentTime = 0,
  selectedTextClip = null,
  activeVisualClip = null,
  onUpdateClip,
  onAddTextClip,
  onAddMediaClipAtClientX,
  onUpdateTextOverlay,
  onPreviewTextClip,
  onApplyTextStyleToAll,
  onDeleteTextClip,
  initialSubTab,
  onBackToInspector,
  onRequestAi,
}: TextPanelProps) {
  const [mattePrompt, setMattePrompt] = useState("");
  const [matteStatus, setMatteStatus] = useState<string | null>(null);
  const [showMatteControls, setShowMatteControls] = useState(false);
  const [titleCategory, setTitleCategory] = useState<
    "all" | "title" | "lower-third" | "callout"
  >("all");
  const [titleSearch, setTitleSearch] = useState("");
  const [showCodeEditor, setShowCodeEditor] = useState(false);
  const [savedCustomEffects, setSavedCustomEffects] = useState<LibraryEntry[]>(listSavedTextEffects);

  useEffect(
    () => subscribeLibrary("text-effect", () => setSavedCustomEffects(listSavedTextEffects())),
    []
  );

  const [savedStylePresets, setSavedStylePresets] = useState<
    Array<TitleCardPreset & { folder?: string }>
  >(() => {
    try {
      const raw = localStorage.getItem("ai_editor_saved_text_presets");
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [selectedPresetFolder, setSelectedPresetFolder] = useState<string>("All");
  const [subTab, setSubTab] = useState<"titles" | "effects" | "animations">(initialSubTab ?? "titles");
  useEffect(() => {
    if (initialSubTab) {
      setSubTab(initialSubTab);
    }
  }, [initialSubTab]);
  const [motionPhase, setMotionPhase] = useState<"in" | "loop" | "out">("in");
  const [selectedMotionId, setSelectedMotionId] = useState<string>("pop-in");
  const [textEffectKey, setTextEffectKey] = useState<string | null>(null);
  const motionCatalog = useMemo(() => listTextMotions(), []);
  const motionById = useMemo(
    () => new Map<string, TextMotionPresetEntry>(motionCatalog.map((m) => [m.id, m])),
    [motionCatalog]
  );

  useEffect(() => {
    const sync = () => {
      try {
        const raw = localStorage.getItem("ai_editor_saved_text_presets");
        setSavedStylePresets(raw ? JSON.parse(raw) : []);
      } catch {
        // ignore
      }
    };
    window.addEventListener("saved-text-presets-updated", sync);
    return () => window.removeEventListener("saved-text-presets-updated", sync);
  }, []);

  const customEffectCode = selectedTextClip?.textOverlay?.customEffectCode;
  const customEffectError = useMemo(() => {
    if (!customEffectCode) return null;
    return compileTextEffectCode(customEffectCode).error;
  }, [customEffectCode]);

  const handleSaveCustomEffectPreset = () => {
    if (!selectedTextClip?.textOverlay?.customEffectCode) return;
    try {
      registerCustomTextEffect({
        name: selectedTextClip.textOverlay.customEffectName || "AI Effect",
        prompt: selectedTextClip.textOverlay.customEffectPrompt,
        code: selectedTextClip.textOverlay.customEffectCode,
      });
      setSavedCustomEffects(listSavedTextEffects());
    } catch {
      // invalid effect code is not saved
    }
  };

  const filteredTitlePresets = useMemo(() => {
    const q = titleSearch.trim().toLowerCase();
    return TITLE_CARD_PRESETS.filter((p) => {
      if (titleCategory !== "all" && p.category !== titleCategory) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.defaultText.toLowerCase().includes(q)
      );
    });
  }, [titleCategory, titleSearch]);

  const applyTitlePreset = (preset: TitleCardPreset) => {
    onAddTextClip?.(preset);
  };

  return (
    <div className="flex-1 flex flex-col overflow-hidden select-none text-xs bg-[#0e0f13]">
      {/* Sub-view Back Header (shown only when routed from Text Clip Inspector to Effects or Motion) */}
      {subTab !== "titles" && (
        <div className="px-3 py-2 border-b border-[#24252d] bg-[#0e0f13] flex items-center justify-between shrink-0">
          <button
            type="button"
            onClick={() => {
              if (onBackToInspector) {
                onBackToInspector();
              } else {
                setSubTab("titles");
              }
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#16171f] border border-[#282a36] text-xs font-medium text-zinc-100 hover:bg-[#1e202b] hover:border-[#363948] transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-zinc-300" />
            <span>{subTab === "effects" ? "Back to Text · Effects" : "Back to Text · Motion"}</span>
          </button>
        </div>
      )}

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {subTab === "titles" && (
          <div className="space-y-3">
            {savedStylePresets.length > 0 && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] uppercase font-semibold text-orange-300/80 font-mono tracking-wider">
                    Saved Presets ({savedStylePresets.length})
                  </span>
                </div>
                <div className="flex items-center gap-1 flex-wrap">
                  {[
                    "All",
                    ...Array.from(
                      new Set(savedStylePresets.map((p) => p.folder || "My Presets"))
                    ),
                  ].map((folder) => (
                    <button
                      key={folder}
                      type="button"
                      onClick={() => setSelectedPresetFolder(folder)}
                      className={`px-1.5 py-0.5 rounded text-[9.5px] border transition cursor-pointer ${
                        selectedPresetFolder === folder
                          ? "bg-orange-950/60 border-orange-400/70 text-orange-200"
                          : "bg-[#14151a] border-[#24252d] text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      {folder}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {savedStylePresets
                    .filter(
                      (p) =>
                        selectedPresetFolder === "All" ||
                        (p.folder || "My Presets") === selectedPresetFolder
                    )
                    .map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        draggable={false}
                        onPointerDown={(e) => {
                          const dragItem = {
                            kind: "text-preset",
                            type: "text",
                            id: preset.id,
                            name: preset.name,
                            duration: preset.defaultDuration,
                            preset,
                          };
                          initiatePointerDrag(
                            e,
                            dragItem as any,
                            (dragged, targetTrackId, clientX) => {
                              onAddMediaClipAtClientX?.(dragged, targetTrackId, clientX);
                            }
                          );
                        }}
                        onDragStart={(e) => {
                          const dragItem = {
                            kind: "text-preset",
                            type: "text",
                            id: preset.id,
                            name: preset.name,
                            duration: preset.defaultDuration,
                            preset,
                          };
                          setGlobalDraggedMedia(dragItem);
                          try {
                            const payload = JSON.stringify(dragItem);
                            e.dataTransfer.setData("media-item", payload);
                            e.dataTransfer.setData("application/json", payload);
                            e.dataTransfer.setData("text/plain", preset.name || payload);
                            e.dataTransfer.effectAllowed = "copy";
                          } catch {}
                        }}
                        onClick={() => applyTitlePreset(preset)}
                        className="px-2 py-1.5 rounded-lg bg-[#14151a] border border-orange-500/30 hover:border-orange-400/70 text-left transition cursor-pointer"
                      >
                        <span
                          className="text-[11px] font-semibold block truncate"
                          style={{ color: preset.color, fontFamily: preset.fontFamily }}
                        >
                          {preset.name}
                        </span>
                        <span className="text-[9px] text-zinc-500 block truncate">
                          {preset.folder || "My Presets"}
                        </span>
                      </button>
                    ))}
                </div>
              </div>
            )}

            <div className="-mx-3 -mt-3 px-3 pt-2.5 pb-2.5 space-y-2 bg-[#0e0f13] border-b border-[#24252d]">
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-zinc-400">
                  {filteredTitlePresets.length} title presets
                </span>
              </div>

              <input
                type="text"
                value={titleSearch}
                onChange={(e) => setTitleSearch(e.target.value)}
                onKeyDown={(e) => e.stopPropagation()}
                placeholder="Search titles"
                className="w-full h-8 px-2.5 rounded-lg bg-[#14151a] border border-[#24252d] text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-zinc-500 transition"
              />

              <div className="flex items-center gap-1.5 flex-wrap">
                {(
                  [
                    { id: "all", label: "All" },
                    { id: "title", label: "Titles" },
                    { id: "lower-third", label: "Lower Thirds" },
                    { id: "callout", label: "Callouts" },
                  ] as const
                ).map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setTitleCategory(cat.id)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-medium border transition cursor-pointer ${
                      titleCategory === cat.id
                        ? "bg-zinc-100 border-zinc-100 text-zinc-950"
                        : "bg-[#14151a] border-[#24252d] text-zinc-400 hover:text-zinc-200 hover:border-zinc-600"
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {filteredTitlePresets.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  draggable={false}
                  onPointerDown={(e) => {
                    const dragItem = {
                      kind: "text-preset",
                      type: "text",
                      id: preset.id,
                      name: preset.name,
                      duration: preset.defaultDuration,
                      preset,
                    };
                    initiatePointerDrag(
                      e,
                      dragItem as any,
                      (dragged, targetTrackId, clientX) => {
                        onAddMediaClipAtClientX?.(dragged, targetTrackId, clientX);
                      }
                    );
                  }}
                  onDragStart={(e) => {
                    const dragItem = {
                      kind: "text-preset",
                      type: "text",
                      id: preset.id,
                      name: preset.name,
                      duration: preset.defaultDuration,
                      preset,
                    };
                    setGlobalDraggedMedia(dragItem);
                    try {
                      const payload = JSON.stringify(dragItem);
                      e.dataTransfer.setData("media-item", payload);
                      e.dataTransfer.setData("application/json", payload);
                      e.dataTransfer.setData("text/plain", preset.name || payload);
                      e.dataTransfer.effectAllowed = "copy";
                    } catch {}
                  }}
                  onClick={() => applyTitlePreset(preset)}
                  className="group flex flex-col overflow-hidden rounded-lg bg-[#14151a] border border-[#24252d] hover:border-zinc-500 transition cursor-pointer text-left"
                >
                  <div className="aspect-[4/3] w-full bg-[#1b1c22] flex items-center justify-center p-2.5 overflow-hidden relative">
                    <span
                      className={`whitespace-pre-line text-center leading-tight line-clamp-3 transition-transform duration-200 group-hover:scale-105 ${
                        preset.backgroundColor ? "px-2 py-1 rounded-md" : ""
                      } ${preset.uppercase ? "uppercase tracking-wide" : ""}`}
                      style={{
                        fontFamily:
                          preset.fontFamily || "'Inter', system-ui, sans-serif",
                        fontWeight: preset.fontWeight ?? 700,
                        fontStyle: preset.italic ? "italic" : "normal",
                        color: preset.color,
                        backgroundColor: preset.backgroundColor,
                        border: preset.borderColor
                          ? `1px solid ${preset.borderColor}`
                          : undefined,
                        textShadow: preset.shadow,
                        fontSize: Math.max(
                          11,
                          Math.min(19, Math.round(preset.fontSize * 0.28))
                        ),
                      }}
                    >
                      {preset.previewText || preset.defaultText}
                    </span>
                  </div>
                  <div className="w-full px-2 py-1.5 border-t border-[#24252d] flex items-center justify-between gap-1 bg-[#14151a]">
                    <span className="text-[11px] font-medium text-zinc-200 truncate">
                      {preset.name}
                    </span>
                    <span className="text-[9px] font-mono text-zinc-500 shrink-0">
                      {preset.defaultDuration.toFixed(1)}s
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {subTab === "effects" && (
          <LibraryBrowser
            kind="text-effect"
            selectedKey={textEffectKey ?? undefined}
            isEntryActive={(entry) =>
              Boolean(
                selectedTextClip?.textOverlay?.customEffectCode &&
                  (selectedTextClip.textOverlay.customEffectName === entry.name ||
                    textEffectKey === entry.key)
              )
            }
            onSelect={(entry) => {
              setTextEffectKey(entry.key);
              if (!selectedTextClip) {
                toast.info("Select a text clip on the timeline first");
              }
            }}
            onApply={(entry) => {
              if (!selectedTextClip || !onUpdateTextOverlay) return;
              const builtin = BUILTIN_TEXT_EFFECT_TEMPLATES.find((t) => t.id === entry.id);
              if (builtin) {
                onUpdateTextOverlay(selectedTextClip.id, {
                  color: builtin.defaultColor,
                  customEffectCode: builtin.buildCode(
                    builtin.defaultColor,
                    builtin.defaultIntensity,
                    builtin.defaultSpread
                  ),
                  customEffectName: builtin.name,
                  customEffectParams: {
                    color: builtin.defaultColor,
                    intensity: builtin.defaultIntensity,
                    spread: builtin.defaultSpread,
                  },
                  animationIn: builtin.animationId,
                });
                onPreviewTextClip?.(selectedTextClip.start);
                onBackToInspector?.();
                return;
              }
              const custom = listCustomTextEffects().find((c) => c.id === entry.id);
              if (custom) {
                onUpdateTextOverlay(selectedTextClip.id, {
                  customEffectCode: custom.code,
                  customEffectName: custom.name,
                  customEffectParams: selectedTextClip.textOverlay?.customEffectParams ?? {
                    color: "#a855f7",
                    intensity: 80,
                    spread: 14,
                  },
                });
                onPreviewTextClip?.(selectedTextClip.start);
                onBackToInspector?.();
              }
            }}
            disabledReason={() => (selectedTextClip ? undefined : "Select a text clip first")}
            onCreateWithAi={(kind: LibraryKind) => createWithAi({ kind, onRequestAi })}
            onEditWithAi={(entry) => onRequestAi?.(buildEditWithAiPrompt(entry))}
            headerSlot={
              <LibraryJsonButtons
                onImport={(raw) => importTextEffectsJson(raw)}
                exportJson={exportTextEffectsJson}
                exportFileName="loupe-text-effects.json"
                importTitle="Import Text Effects JSON"
                exportTitle="Export Custom Text Effects JSON"
              />
            }
          />
        )}

        {subTab === "animations" && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#14151a] border border-[#24252d]">
              {(
                [
                  { id: "in", label: "In" },
                  { id: "loop", label: "Loop" },
                  { id: "out", label: "Out" },
                ] as const
              ).map((phase) => (
                <button
                  key={phase.id}
                  type="button"
                  onClick={() => setMotionPhase(phase.id)}
                  className={`py-1 rounded-md text-[11px] font-medium transition cursor-pointer ${
                    motionPhase === phase.id
                      ? "bg-[#24252d] text-white"
                      : "text-zinc-400 hover:text-zinc-200"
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
              filter={(entry) => motionById.get(entry.id)?.phase === motionPhase}
              isEntryActive={(entry) => {
                const m = motionById.get(entry.id);
                if (!m || !selectedTextClip?.textOverlay) return false;
                return m.phase === "out"
                  ? selectedTextClip.textOverlay.animationOut === m.animationId
                  : selectedTextClip.textOverlay.animationIn === m.animationId;
              }}
              disabledReason={() => (selectedTextClip ? undefined : "Select a text clip first")}
              onSelect={(entry) => {
                setSelectedMotionId(entry.id);
                if (!selectedTextClip) {
                  toast.info("Select a text clip on the timeline first");
                }
              }}
              onApply={(entry) => {
                if (!selectedTextClip || !onUpdateTextOverlay) return;
                const m = motionById.get(entry.id);
                if (!m) return;
                if (m.phase === "out") {
                  onUpdateTextOverlay(selectedTextClip.id, {
                    animationOut: m.animationId,
                    outDuration: m.defaultDuration || selectedTextClip.textOverlay?.outDuration || 0.4,
                  });
                } else {
                  onUpdateTextOverlay(selectedTextClip.id, {
                    animationIn: m.animationId,
                    animationDuration: m.defaultDuration || selectedTextClip.textOverlay?.animationDuration || 0.45,
                  });
                }
                onPreviewTextClip?.(selectedTextClip.start);
                onBackToInspector?.();
              }}
              onCreateWithAi={(kind: LibraryKind) => createWithAi({ kind, onRequestAi })}
              onEditWithAi={(entry) => onRequestAi?.(buildEditWithAiPrompt(entry))}
            />
          </div>
        )}

        {false && subTab === "animations" && (
          <div className="space-y-4">
            {!selectedTextClip && (
              <div className="px-2.5 py-2 rounded-lg bg-[#14151a] border border-[#24252d] text-[11px] text-zinc-400">
                Select a text clip on the timeline or canvas to apply animations &amp; AI effects.
              </div>
            )}

            {/* Active AI-Created Custom Effect & Code Editor (shown ONLY for AI-created effects) */}
            {customEffectCode && selectedTextClip && (
              <div className="p-2.5 rounded-lg bg-[#14151a] border border-orange-500/35 space-y-2">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[11px] font-medium text-orange-200 flex items-center gap-1.5 truncate">
                    <Sparkles className="w-3.5 h-3.5 text-orange-400 shrink-0" />
                    {selectedTextClip.textOverlay?.customEffectName || "AI Effect"}
                  </span>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      title="Save to presets"
                      onClick={handleSaveCustomEffectPreset}
                      className="px-1.5 py-0.5 rounded bg-white/[0.06] hover:bg-white/[0.12] text-[10px] text-zinc-300 hover:text-white flex items-center gap-1 cursor-pointer"
                    >
                      <BookmarkPlus className="w-3 h-3" />
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowCodeEditor((v) => !v)}
                      className={`px-2 py-0.5 rounded text-[10px] font-medium flex items-center gap-1 transition cursor-pointer ${
                        showCodeEditor
                          ? "bg-white/[0.14] text-white"
                          : "bg-white/[0.06] text-zinc-300 hover:text-white"
                      }`}
                    >
                      <Code2 className="w-3 h-3" />
                      Code
                    </button>
                    <button
                      type="button"
                      title="Remove custom AI effect"
                      onClick={() => {
                        onUpdateTextOverlay?.(selectedTextClip.id, {
                          customEffectCode: undefined,
                          customEffectName: undefined,
                          customEffectPrompt: undefined,
                        });
                        setShowCodeEditor(false);
                      }}
                      className="p-0.5 rounded text-zinc-500 hover:text-zinc-200 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                {showCodeEditor && (
                  <div className="pt-2 border-t border-[#24252d] space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-mono text-zinc-400 truncate">
                        Sucrase TS Effect
                      </span>
                      <button
                        type="button"
                        onClick={() => onPreviewTextClip?.(selectedTextClip.start)}
                        className="px-1.5 py-0.5 rounded bg-white/[0.08] hover:bg-white/[0.15] text-[10px] text-zinc-200 flex items-center gap-1 cursor-pointer"
                      >
                        <Play className="w-2.5 h-2.5 fill-current" />
                        Preview
                      </button>
                    </div>
                    <textarea
                      rows={8}
                      value={customEffectCode}
                      spellCheck={false}
                      onChange={(e) =>
                        onUpdateTextOverlay?.(selectedTextClip.id, {
                          customEffectCode: e.target.value,
                        })
                      }
                      onKeyDown={(e) => e.stopPropagation()}
                      className="w-full rounded-md bg-[#090a0e] border border-[#262730] p-2 font-mono text-[10.5px] leading-relaxed text-zinc-100 focus:outline-none focus:border-zinc-500 resize-y"
                    />
                    {customEffectError && (
                      <div className="px-2 py-1 rounded bg-red-950/50 border border-red-500/40 text-[10px] font-mono text-red-300 break-words">
                        {customEffectError}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Behind Person (AI Subject Segmentation) + Paired Effects */}
            <div className="p-2.5 rounded-lg bg-[#14151a] border border-[#24252d] flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                  <span className="text-[11px] font-medium text-zinc-200 truncate">
                    Behind Person (AI Mask)
                  </span>
                </div>
                <p className="text-[10px] text-zinc-500 leading-tight mt-0.5">
                  Pairs with any motion or AI effect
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

            {selectedTextClip?.textOverlay?.behindSubject && activeVisualClip && onUpdateClip && (
              <div className="rounded-lg bg-[#14151a] border border-[#24252d] p-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setShowMatteControls((v) => !v)}
                    className="text-[10px] font-semibold uppercase tracking-wider text-sky-300/90 hover:text-sky-200 cursor-pointer flex items-center gap-1"
                  >
                    <Sparkles className="w-3 h-3" />
                    Matte Refinement {showMatteControls ? "▾" : "▸"}
                  </button>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      title="Undo matte edit"
                      disabled={!matteEditor.canUndo(activeVisualClip.id)}
                      onClick={() => {
                        const base = activeVisualClip.matte ?? createDefaultClipMatteState(true);
                        const prev = matteEditor.undo(activeVisualClip.id, base.strokes);
                        if (prev) {
                          onUpdateClip(activeVisualClip.id, {
                            matte: { ...base, strokes: prev },
                          });
                        }
                      }}
                      className="p-1 rounded bg-[#1b1c22] border border-[#292a34] text-zinc-300 disabled:opacity-40 hover:border-zinc-500 cursor-pointer"
                    >
                      <Undo2 className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      title="Redo matte edit"
                      disabled={!matteEditor.canRedo(activeVisualClip.id)}
                      onClick={() => {
                        const base = activeVisualClip.matte ?? createDefaultClipMatteState(true);
                        const next = matteEditor.redo(activeVisualClip.id, base.strokes);
                        if (next) {
                          onUpdateClip(activeVisualClip.id, {
                            matte: { ...base, strokes: next },
                          });
                        }
                      }}
                      className="p-1 rounded bg-[#1b1c22] border border-[#292a34] text-zinc-300 disabled:opacity-40 hover:border-zinc-500 cursor-pointer"
                    >
                      <Redo2 className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      title="Reset to original AI matte"
                      onClick={() => {
                        onUpdateClip(activeVisualClip.id, {
                          matte: createDefaultClipMatteState(true),
                        });
                        setMatteStatus("Reset to original AI matte.");
                      }}
                      className="p-1 rounded bg-[#1b1c22] border border-[#292a34] text-zinc-300 hover:border-zinc-500 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                {showMatteControls && (() => {
                  const baseMatte = activeVisualClip.matte ?? createDefaultClipMatteState(true);
                  const params = normalizeMatteParams(baseMatte.params);
                  const updateParam = (key: keyof MatteParams, val: number) => {
                    onUpdateClip(activeVisualClip.id, {
                      matte: {
                        ...baseMatte,
                        params: { ...params, [key]: val },
                      },
                    });
                  };
                  return (
                    <div className="space-y-2 pt-1">
                      <SliderRow
                        label="Edge Refine"
                        value={Math.round(params.edgeRefinement * 100)}
                        min={0}
                        max={100}
                        unit="%"
                        onChange={(v) => updateParam("edgeRefinement", v / 100)}
                      />
                      <SliderRow
                        label="Spill Removal"
                        value={Math.round(params.spillRemoval * 100)}
                        min={0}
                        max={100}
                        unit="%"
                        onChange={(v) => updateParam("spillRemoval", v / 100)}
                      />
                      <SliderRow
                        label="Hair Detail"
                        value={Math.round(params.hairDetail * 100)}
                        min={0}
                        max={100}
                        unit="%"
                        onChange={(v) => updateParam("hairDetail", v / 100)}
                      />
                      <SliderRow
                        label="Feather"
                        value={Math.round(params.edgeFeather * 100)}
                        min={0}
                        max={100}
                        unit="%"
                        onChange={(v) => updateParam("edgeFeather", v / 100)}
                      />
                      <SliderRow
                        label="Edge Shift"
                        value={Math.round(params.edgeShift * 100)}
                        min={-100}
                        max={100}
                        unit="%"
                        onChange={(v) => updateParam("edgeShift", v / 100)}
                      />
                      <SliderRow
                        label="Temporal Smooth"
                        value={Math.round(params.temporalSmoothing * 100)}
                        min={0}
                        max={100}
                        unit="%"
                        onChange={(v) => updateParam("temporalSmoothing", v / 100)}
                      />
                      <SliderRow
                        label="Mask Opacity"
                        value={Math.round(params.maskOpacity * 100)}
                        min={0}
                        max={100}
                        unit="%"
                        onChange={(v) => updateParam("maskOpacity", v / 100)}
                      />

                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (!mattePrompt.trim()) return;
                          const res = aiMatteAssistant.interpret(mattePrompt, params);
                          if (res.addedStrokes.length > 0) {
                            matteEditor.pushHistory(activeVisualClip.id, baseMatte.strokes);
                          }
                          onUpdateClip(activeVisualClip.id, {
                            matte: {
                              ...baseMatte,
                              params: { ...params, ...res.paramPatch },
                              strokes: [...baseMatte.strokes, ...res.addedStrokes],
                            },
                          });
                          setMatteStatus(res.explanation);
                          setMattePrompt("");
                        }}
                        className="flex items-center gap-1.5 pt-1"
                      >
                        <input
                          type="text"
                          value={mattePrompt}
                          onChange={(e) => setMattePrompt(e.target.value)}
                          onKeyDown={(e) => e.stopPropagation()}
                          placeholder="e.g. remove green halo around hair"
                          className="flex-1 h-7 rounded bg-[#1b1c22] border border-[#292a34] px-2 text-[10px] text-zinc-200 placeholder:text-zinc-500 focus:outline-none focus:border-sky-500/60"
                        />
                        <button
                          type="submit"
                          className="h-7 px-2 rounded bg-sky-500/20 border border-sky-400/50 text-[10px] font-medium text-sky-200 hover:bg-sky-500/30 cursor-pointer shrink-0"
                        >
                          Refine
                        </button>
                      </form>
                      {matteStatus && (
                        <p className="text-[10px] text-sky-300/80 leading-tight">{matteStatus}</p>
                      )}
                    </div>
                  );
                })()}
              </div>
            )}

            {/* Saved Custom AI Presets (always show code toggle when applied) */}
            {(savedCustomEffects.length > 0 || onRequestAi) && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] uppercase font-semibold text-orange-300/80 font-mono tracking-wider block">
                    AI Custom Presets
                  </span>
                  {onRequestAi && (
                    <button
                      type="button"
                      onClick={() => void createWithAi("text-effect", onRequestAi)}
                      className="px-2 py-0.5 rounded bg-violet-600/20 border border-violet-500/40 text-[10px] text-violet-200 hover:bg-violet-600/35 cursor-pointer"
                    >
                      + Create with AI
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {savedCustomEffects.map((preset) => {
                    const isActive = customEffectCode === preset.code;
                    return (
                      <div
                        key={preset.id}
                        className={`group/custom flex items-center justify-between gap-1 rounded-lg border transition ${
                          isActive
                            ? "bg-[#2b1a0c] border-orange-400/70 text-orange-100"
                            : "bg-[#14151a] border-[#24252d] text-zinc-200 hover:border-zinc-500"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            if (!selectedTextClip) return;
                            onUpdateTextOverlay?.(selectedTextClip.id, {
                              customEffectName: preset.name,
                              customEffectPrompt: preset.description,
                              customEffectCode: preset.code,
                            });
                            setShowCodeEditor(true);
                            onPreviewTextClip?.(selectedTextClip.start);
                          }}
                          className={`flex-1 min-w-0 flex items-center gap-1.5 px-2.5 py-2 text-left ${
                            selectedTextClip ? "cursor-pointer" : "opacity-60 cursor-not-allowed"
                          }`}
                        >
                          <Code2 className="w-3 h-3 text-orange-400 shrink-0" />
                          <span className="text-[11px] font-medium truncate">{preset.name}</span>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            deleteCustomTextEffect(preset.id);
                          }}
                          title={`Delete ${preset.name}`}
                          aria-label={`Delete ${preset.name}`}
                          className="p-1.5 mr-1 rounded text-zinc-500 hover:text-red-400 hover:bg-red-500/10 opacity-70 group-hover/custom:opacity-100 transition cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {ANIMATION_CATEGORIES.map((category) => {
              const items = TEXT_ANIMATION_PRESETS.filter(
                (p) => p.category === category.id
              );
              const activeAnim: TextAnimationId =
                selectedTextClip?.textOverlay?.animationIn ?? "none";

              return (
                <div key={category.id} className="space-y-2">
                  <span className="text-[10px] uppercase font-semibold text-zinc-400 font-mono tracking-wider block">
                    {category.label}
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    {items.map((anim) => {
                      const isActive = activeAnim === anim.id;
                      return (
                        <button
                          key={anim.id}
                          type="button"
                          onClick={() => {
                            if (!selectedTextClip) return;
                            onUpdateTextOverlay?.(selectedTextClip.id, {
                              animationIn: anim.id,
                            });
                            if (anim.id !== "none") {
                              onPreviewTextClip?.(selectedTextClip.start);
                            }
                          }}
                          className={`group flex flex-col overflow-hidden rounded-lg border transition text-left ${
                            selectedTextClip
                              ? "cursor-pointer"
                              : "opacity-60 cursor-not-allowed"
                          } ${
                            isActive
                              ? "bg-[#1a1c24] border-zinc-400"
                              : "bg-[#14151a] border-[#24252d] hover:border-zinc-500"
                          }`}
                        >
                          <div className="h-14 w-full bg-[#1b1c22] flex items-center justify-center px-2 overflow-hidden">
                            <span
                              className="text-[11px] font-extrabold tracking-wide text-white uppercase truncate transition-transform duration-200 group-hover:scale-105"
                              style={{
                                filter:
                                  anim.id === "blur-in"
                                    ? "blur(1.2px)"
                                    : undefined,
                                opacity: anim.id === "fade" ? 0.72 : 1,
                                transform:
                                  anim.id === "rotate-in"
                                    ? "rotate(-4deg)"
                                    : undefined,
                                textShadow:
                                  anim.id === "glitch"
                                    ? "1.5px 0 0 rgba(255,0,80,0.85), -1.5px 0 0 rgba(0,220,255,0.85)"
                                    : undefined,
                              }}
                            >
                              THE ADVENTURE BEGI
                            </span>
                          </div>
                          <div className="w-full px-2 py-1.5 border-t border-[#24252d] bg-[#14151a] flex items-center justify-between gap-1">
                            <span className="text-[11px] font-medium text-zinc-200 truncate">
                              {anim.name}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}

            {/* Timing Controls */}
            <div className="p-3 rounded-lg bg-[#14151a] border border-[#24252d] space-y-2.5">
              <span className="text-[10px] uppercase font-semibold text-zinc-400 font-mono tracking-wider block">
                Timing
              </span>

              <SliderRow
                label="In Dur"
                value={selectedTextClip?.textOverlay?.animationDuration ?? 0.5}
                min={0}
                max={2}
                step={0.05}
                decimals={2}
                unit="s"
                defaultValue={0.5}
                labelWidth="w-14"
                onChange={(val) => {
                  if (!selectedTextClip) return;
                  onUpdateTextOverlay?.(selectedTextClip.id, {
                    animationDuration: val,
                  });
                }}
              />

              <SliderRow
                label="Out Dur"
                value={selectedTextClip?.textOverlay?.outDuration ?? 0.4}
                min={0}
                max={2}
                step={0.05}
                decimals={2}
                unit="s"
                defaultValue={0.4}
                labelWidth="w-14"
                onChange={(val) => {
                  if (!selectedTextClip) return;
                  onUpdateTextOverlay?.(selectedTextClip.id, {
                    outDuration: val,
                  });
                }}
              />

              <div className="flex items-center justify-between gap-3 pt-0.5">
                <span className="text-xs text-zinc-300 font-medium w-14 shrink-0">
                  Easing
                </span>
                <Select
                  value={selectedTextClip?.textOverlay?.animationEasing ?? "ease-out"}
                  onValueChange={(val) => {
                    if (!selectedTextClip || !val) return;
                    onUpdateTextOverlay?.(selectedTextClip.id, {
                      animationEasing: val,
                    });
                  }}
                >
                  <SelectTrigger className="flex-1 h-7 bg-[#1a1b22] border-[#292a34] text-xs text-zinc-200">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-[#181920] border-[#292a34] text-zinc-200">
                    {EASING_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
