import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  ArrowLeft,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import {
  TITLE_CARD_PRESETS,
  type TitleCardPreset,
} from "@/lib/captions-engine";
import {
  loadTextOrganizerState,
  presetMatchesFilter,
  resolveOrderedCategories,
  saveTextOrganizerState,
  type BuiltInCategory,
  type TextOrganizerState,
} from "@/lib/text-panel-organizer";
import { PanelOrganizerModal } from "@/components/sidebar/PanelOrganizerModal";
import {
  exportTextEffectsJson,
  importTextEffectsJson,
  listCustomTextEffects,
} from "@/lib/text-effect-runner";
import { BUILTIN_TEXT_EFFECT_TEMPLATES } from "@/lib/text-effects-catalog";
import { listTextMotions, type TextMotionPresetEntry } from "@/lib/text-motion-registry";
import { LibraryBrowser } from "@/components/library/LibraryBrowser";
import { LibraryJsonButtons } from "@/components/library/LibraryJsonButtons";
import type { LibraryKind } from "@/lib/library/library-types";
import type { PresetDragItem, TimelineClip } from "@/types/editor";
import { initiatePointerDrag, setGlobalDraggedMedia } from "@/lib/drag-store";


const BUILT_IN_TEXT_CATEGORIES: BuiltInCategory[] = [
  { id: "title", label: "Titles" },
  { id: "lower-third", label: "Lower thirds" },
  { id: "callout", label: "Callouts" },
];

export interface TextPanelProps {
  selectedTextClip?: TimelineClip | null;
  onAddTextClip?: (preset: TitleCardPreset) => void;
  onAddMediaClipAtClientX?: (m: any, trackId: string, clientX: number) => void;
  onUpdateTextOverlay?: (
    clipId: string,
    patch: Partial<NonNullable<TimelineClip["textOverlay"]>>
  ) => void;
  onPreviewTextClip?: (startTime: number) => void;
  initialSubTab?: "titles" | "effects" | "animations";
  onBackToInspector?: () => void;
  /** Prefills the chat composer with a template request (never auto-sent). */
  onRequestAi?: (text: string) => void;
}

export function TextPanel({
  selectedTextClip = null,
  onAddTextClip,
  onAddMediaClipAtClientX,
  onUpdateTextOverlay,
  onPreviewTextClip,
  initialSubTab,
  onBackToInspector,
  onRequestAi,
}: TextPanelProps) {
  const [titleCategory, setTitleCategory] = useState<string>("all");
  const [titleSearch, setTitleSearch] = useState("");
  const [organizerState, setOrganizerState] = useState<TextOrganizerState>(() =>
    loadTextOrganizerState()
  );
  const [isOrganizerOpen, setIsOrganizerOpen] = useState(false);

  const updateOrganizerState = (
    updater: (prev: TextOrganizerState) => TextOrganizerState
  ) => {
    setOrganizerState((prev) => {
      const next = updater(prev);
      saveTextOrganizerState(next);
      if (
        (titleCategory.startsWith("tile:") &&
          !next.customTiles.some((t) => `tile:${t.id}` === titleCategory)) ||
        (next.hiddenBuiltInIds ?? []).includes(titleCategory)
      ) {
        setTitleCategory("all");
      }
      return next;
    });
  };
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



  const filteredSavedPresets = useMemo(() => {
    const q = titleSearch.trim().toLowerCase();
    return savedStylePresets.filter((p) => {
      if (selectedPresetFolder !== "All" && (p.folder || "My Presets") !== selectedPresetFolder) {
        return false;
      }
      if (
        titleCategory !== "all" &&
        titleCategory !== "saved" &&
        !presetMatchesFilter(p, titleCategory, organizerState)
      ) {
        return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.defaultText || "").toLowerCase().includes(q)
      );
    });
  }, [savedStylePresets, selectedPresetFolder, titleCategory, organizerState, titleSearch]);

  const savedFolders = useMemo(
    () => Array.from(new Set(savedStylePresets.map((p) => p.folder || "My Presets"))),
    [savedStylePresets]
  );

  const deleteSavedPreset = (presetId: string) => {
    const next = savedStylePresets.filter((p) => p.id !== presetId);
    setSavedStylePresets(next);
    try {
      localStorage.setItem("ai_editor_saved_text_presets", JSON.stringify(next));
      window.dispatchEvent(new CustomEvent("saved-text-presets-updated"));
    } catch {
      // ignore
    }
    if (next.length === 0 && titleCategory === "saved") {
      setTitleCategory("all");
    }
  };

  const filteredTitlePresets = useMemo(() => {
    if (titleCategory === "saved") return [];
    const q = titleSearch.trim().toLowerCase();
    return TITLE_CARD_PRESETS.filter((p) => {
      if (!presetMatchesFilter(p, titleCategory, organizerState)) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.defaultText.toLowerCase().includes(q)
      );
    });
  }, [titleCategory, organizerState, titleSearch]);

  const applyTitlePreset = (preset: TitleCardPreset) => {
    onAddTextClip?.(preset);
  };

  const organizerItems = useMemo(
    () => [
      ...savedStylePresets.map((p) => ({
        id: p.id,
        name: p.name,
        category: p.category,
        previewText: p.previewText || p.defaultText,
        previewStyle: {
          color: p.color,
          backgroundColor: p.backgroundColor,
          fontFamily: p.fontFamily,
          fontWeight: p.fontWeight,
          italic: p.italic,
          uppercase: p.uppercase,
          borderColor: p.borderColor,
          shadow: p.shadow,
        },
      })),
      ...TITLE_CARD_PRESETS.map((p) => ({
        id: p.id,
        name: p.name,
        category: p.category,
        previewText: p.previewText || p.defaultText,
        previewStyle: {
          color: p.color,
          backgroundColor: p.backgroundColor,
          fontFamily: p.fontFamily,
          fontWeight: p.fontWeight,
          italic: p.italic,
          uppercase: p.uppercase,
          borderColor: p.borderColor,
          shadow: p.shadow,
        },
      })),
    ],
    [savedStylePresets]
  );

  const presetContainerClassName =
    organizerState.orientation === "grid-2"
      ? "grid grid-cols-2 gap-2"
      : organizerState.orientation === "grid-3"
      ? "grid grid-cols-3 gap-1.5"
      : "flex flex-col gap-1.5";

  const renderPresetCard = (
    preset: TitleCardPreset & { folder?: string },
    options?: { removable?: boolean }
  ) => {
    const isList = organizerState.orientation === "list";
    const isCompact = organizerState.orientation === "grid-3";

    return (
      <div
        key={preset.id}
        className="group relative flex flex-col overflow-hidden rounded-lg bg-[#14151a] border border-[#24252d] hover:border-zinc-500 transition"
      >
        {options?.removable && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              deleteSavedPreset(preset.id);
            }}
            title="Remove saved preset"
            aria-label={`Remove ${preset.name}`}
            className="absolute top-1.5 right-1.5 z-10 w-6 h-6 rounded-md bg-[#0e0f13]/85 border border-[#24252d] text-zinc-400 hover:text-zinc-100 hover:border-zinc-500 flex items-center justify-center opacity-0 group-hover:opacity-100 transition cursor-pointer"
          >
            <Trash2 className="w-3 h-3" />
          </button>
        )}
        <button
          type="button"
          draggable={false}
          onPointerDown={(e) => {
            const dragItem: PresetDragItem = {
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
            const dragItem: PresetDragItem = {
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
          className={`flex flex-1 text-left cursor-pointer ${
            isList ? "flex-row items-center" : "flex-col"
          }`}
        >
          <div
            className={`bg-[#1b1c22] flex items-center justify-center overflow-hidden relative ${
              isList
                ? "w-16 h-11 shrink-0 p-1.5"
                : isCompact
                ? "aspect-[4/3] w-full p-1.5"
                : "aspect-[4/3] w-full p-3"
            }`}
          >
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
                WebkitTextStroke:
                  preset.outlineWidth && preset.outlineWidth > 0 && preset.outlineColor
                    ? `${Math.min(1.5, preset.outlineWidth * 0.4)}px ${preset.outlineColor}`
                    : undefined,
                textShadow: preset.shadow,
                fontSize: isList
                  ? Math.max(9, Math.min(13, Math.round(preset.fontSize * 0.2)))
                  : isCompact
                  ? Math.max(9, Math.min(15, Math.round(preset.fontSize * 0.22)))
                  : Math.max(11, Math.min(19, Math.round(preset.fontSize * 0.28))),
              }}
            >
              {preset.previewText || preset.defaultText}
            </span>
          </div>
          <div
            className={`bg-[#14151a] flex items-center justify-between gap-1.5 ${
              isList
                ? "flex-1 min-w-0 px-2.5 py-1.5 border-l border-[#24252d]"
                : isCompact
                ? "w-full px-1.5 py-1.5 border-t border-[#24252d]"
                : "w-full px-2.5 py-2 border-t border-[#24252d]"
            }`}
          >
            <span
              className={`font-medium text-zinc-200 truncate ${
                isCompact ? "text-[10px]" : "text-[11px]"
              }`}
            >
              {preset.name}
            </span>
            {!isCompact && (
              <span className="text-[10px] font-mono text-zinc-500 shrink-0">
                {preset.defaultDuration.toFixed(1)}s
              </span>
            )}
          </div>
        </button>
      </div>
    );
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

      {subTab === "titles" && (
        <div className="px-3 py-3 border-b border-[#24252d] bg-[#0e0f13] space-y-2.5 shrink-0">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={titleSearch}
              onChange={(e) => setTitleSearch(e.target.value)}
              onKeyDown={(e) => e.stopPropagation()}
              placeholder="Search titles"
              className="w-full h-8 pl-8 pr-8 rounded-lg bg-[#14151a] border border-[#24252d] text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-zinc-500 transition"
            />
            {titleSearch && (
              <button
                type="button"
                onClick={() => setTitleSearch("")}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-start justify-between gap-1.5">
            <div className="flex items-center gap-1.5 flex-wrap flex-1 min-w-0">
              {[
                { id: "all", label: "All" },
                ...(savedStylePresets.length > 0
                  ? [{ id: "saved", label: `Saved (${savedStylePresets.length})` }]
                  : []),
                ...resolveOrderedCategories(
                  BUILT_IN_TEXT_CATEGORIES,
                  organizerState
                )
                  .filter((c) => !c.hidden)
                  .map((c) => ({ id: c.id, label: c.label })),
              ].map((cat) => (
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

            <div className="flex items-center shrink-0">
              <button
                type="button"
                onClick={() => setIsOrganizerOpen(true)}
                title="Organize presets and categories"
                aria-label="Organize presets and categories"
                className="h-6 w-6 rounded-md border bg-[#14151a] border-[#24252d] text-zinc-400 hover:text-zinc-100 hover:border-zinc-500 inline-flex items-center justify-center transition cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-3 space-y-4">
        {subTab === "titles" && (
          <div className="space-y-4">
            {savedStylePresets.length > 0 &&
              (titleCategory === "all" ||
                titleCategory === "saved" ||
                filteredSavedPresets.length > 0) && (
                <section className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-zinc-200">
                      Saved presets
                    </span>
                    <span className="text-[11px] text-zinc-500">
                      {filteredSavedPresets.length}
                    </span>
                  </div>

                  {savedFolders.length > 1 && (
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {["All", ...savedFolders].map((folder) => (
                        <button
                          key={folder}
                          type="button"
                          onClick={() => setSelectedPresetFolder(folder)}
                          className={`px-2 py-0.5 rounded-md text-[11px] border transition cursor-pointer ${
                            selectedPresetFolder === folder
                              ? "bg-[#24252d] border-zinc-500 text-zinc-100"
                              : "bg-[#14151a] border-[#24252d] text-zinc-400 hover:text-zinc-200"
                          }`}
                        >
                          {folder}
                        </button>
                      ))}
                    </div>
                  )}

                  {filteredSavedPresets.length > 0 ? (
                    <div className={presetContainerClassName}>
                      {filteredSavedPresets.map((preset) =>
                        renderPresetCard(preset, { removable: true })
                      )}
                    </div>
                  ) : (
                    <p className="text-[11px] text-zinc-500 py-2">
                      No saved presets match your search
                    </p>
                  )}
                </section>
              )}

            {titleCategory !== "saved" && (
              <section className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-zinc-200">
                    Title presets
                  </span>
                  <span className="text-[11px] text-zinc-500">
                    {filteredTitlePresets.length}
                  </span>
                </div>

                {filteredTitlePresets.length > 0 ? (
                  <div className={presetContainerClassName}>
                    {filteredTitlePresets.map((preset) => renderPresetCard(preset))}
                  </div>
                ) : !(
                    titleCategory.startsWith("tile:") &&
                    filteredSavedPresets.length > 0
                  ) ? (
                  <div className="py-8 text-center space-y-2">
                    <p className="text-xs text-zinc-400">
                      {titleCategory.startsWith("tile:")
                        ? "No presets assigned to this tile yet"
                        : "No title presets match your search"}
                    </p>
                    {titleSearch && (
                      <button
                        type="button"
                        onClick={() => setTitleSearch("")}
                        className="px-2.5 py-1 rounded-md bg-[#14151a] border border-[#24252d] text-[11px] text-zinc-200 hover:border-zinc-500 transition cursor-pointer"
                      >
                        Clear search
                      </button>
                    )}
                  </div>
                ) : null}
              </section>
            )}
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
            />
          </div>
        )}

      </div>

      <PanelOrganizerModal
        open={isOrganizerOpen}
        onOpenChange={setIsOrganizerOpen}
        title="Organize Text Presets"
        items={organizerItems}
        builtInCategories={BUILT_IN_TEXT_CATEGORIES}
        state={organizerState}
        onChangeState={updateOrganizerState}
      />
    </div>
  );
}
