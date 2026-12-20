import { createWithAi } from "@/lib/ai/create-with-ai";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, BookmarkPlus, Code2, Layers, Play, RotateCcw, Sparkles, Trash2, Type, Undo2, Redo2, Wand2, X } from "lucide-react";
import {
  TITLE_CARD_PRESETS,
  type TitleCardPreset,
} from "@/lib/captions-engine";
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

type TextPanelSubTab = "titles" | "animations";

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

      </div>
    </div>
  );
}
