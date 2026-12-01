import { useEffect, useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Italic,
  Layers,
  RotateCcw,
  Type,
} from "lucide-react";
import {
  TITLE_CARD_PRESETS,
  type TitleCardPreset,
} from "@/lib/captions-engine";
import {
  EDITOR_FONT_FAMILIES,
  type TextAnimationId,
} from "@/lib/text-animations";
import type { TimelineClip } from "@/types/editor";

export type TextPanelSubTab = "titles";
type TitleCategoryFilter = "all" | "title" | "lower-third" | "callout";

export interface TextPanelProps {
  currentTime?: number;
  selectedTextClip?: TimelineClip | null;
  onAddTextClip?: (preset: TitleCardPreset) => void;
  onUpdateTextOverlay?: (
    clipId: string,
    patch: Partial<NonNullable<TimelineClip["textOverlay"]>>
  ) => void;
  onPreviewTextClip?: (startTime: number) => void;
  onApplyTextStyleToAll?: (sourceClipId: string) => void;
}

export function TextPanel({
  currentTime = 0,
  selectedTextClip = null,
  onAddTextClip,
  onUpdateTextOverlay,
  onApplyTextStyleToAll,
}: TextPanelProps) {
  const [titleCategory, setTitleCategory] = useState<TitleCategoryFilter>("all");
  const [titleSearch, setTitleSearch] = useState("");
  const [showBgLayout, setShowBgLayout] = useState(false);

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

  const handleSelectTitlePreset = (preset: TitleCardPreset) => {
    if (selectedTextClip?.textOverlay && onUpdateTextOverlay) {
      onUpdateTextOverlay(selectedTextClip.id, {
        fontFamily: preset.fontFamily,
        fontSize: preset.fontSize,
        fontWeight: typeof preset.fontWeight === "number" ? preset.fontWeight : 700,
        italic: preset.italic,
        color: preset.color,
        backgroundColor: preset.backgroundColor,
        position: preset.position,
        ...(preset.defaultAnimation
          ? { animationIn: preset.defaultAnimation as TextAnimationId }
          : {}),
        text: preset.uppercase
          ? selectedTextClip.textOverlay.text.toUpperCase()
          : selectedTextClip.textOverlay.text,
      });
      return;
    }
    onAddTextClip?.(preset);
  };

  const handleResetSelectedText = () => {
    if (!selectedTextClip) return;
    onUpdateTextOverlay?.(selectedTextClip.id, {
      behindSubject: false,
      backgroundColor: undefined,
      italic: false,
    });
  };

  return (
    <div className="flex-1 flex flex-col overflow-hidden select-none text-xs bg-[#0e0f13]">
      {/* Header */}
      <div className="p-2.5 border-b border-[#24252d] bg-[#14151a] flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Type className="w-3.5 h-3.5 text-violet-400 shrink-0" />
          <div className="min-w-0">
            <h3 className="text-xs font-semibold text-zinc-100 leading-tight">
              Text &amp; Titles
            </h3>
            <p className="text-[10px] text-zinc-500 truncate">
              {selectedTextClip?.textOverlay
                ? `"${selectedTextClip.textOverlay.text.slice(0, 26)}"`
                : "Select or add a text clip"}
            </p>
          </div>
        </div>
        {selectedTextClip && (
          <button
            type="button"
            onClick={handleResetSelectedText}
            title="Reset text styling"
            className="px-2 py-1 rounded-md bg-[#0e0f13] border border-[#24252d] hover:border-zinc-500 text-[10px] text-zinc-400 hover:text-zinc-100 flex items-center gap-1 transition cursor-pointer"
          >
            <RotateCcw className="w-2.5 h-2.5" />
            Reset
          </button>
        )}
      </div>

      {/* Scrollable Content */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3 custom-scrollbar">
        {selectedTextClip?.textOverlay && onUpdateTextOverlay && (
          <div className="p-2.5 rounded-xl bg-[#14151a] border border-[#24252d] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] uppercase font-semibold text-zinc-400 font-mono tracking-wider">
                Selected Text
              </span>
              <div className="flex items-center gap-2">
                {onApplyTextStyleToAll && (
                  <button
                    type="button"
                    onClick={() => onApplyTextStyleToAll(selectedTextClip.id)}
                    className="px-2 py-0.5 rounded bg-violet-600/20 hover:bg-violet-600/35 border border-violet-500/40 text-[10px] font-medium text-violet-200 transition cursor-pointer"
                  >
                    Apply to All
                  </button>
                )}
                <span className="text-[10px] font-mono text-zinc-500">
                  {selectedTextClip.duration.toFixed(1)}s
                </span>
              </div>
            </div>

            <textarea
              rows={2}
              value={selectedTextClip.textOverlay.text}
              onChange={(e) =>
                onUpdateTextOverlay(selectedTextClip.id, { text: e.target.value })
              }
              onKeyDown={(e) => e.stopPropagation()}
              className="w-full rounded-lg bg-[#0e0f13] border border-[#24252d] px-2.5 py-1.5 text-xs text-white placeholder:text-zinc-600 focus:outline-none focus:border-violet-500/60 resize-none"
              placeholder="Type title text..."
            />

            {/* Typography Controls */}
            <div className="grid grid-cols-2 gap-1.5">
              <select
                value={
                  selectedTextClip.textOverlay.fontFamily ||
                  EDITOR_FONT_FAMILIES[0].family
                }
                onChange={(e) =>
                  onUpdateTextOverlay(selectedTextClip.id, {
                    fontFamily: e.target.value,
                  })
                }
                className="h-7 rounded-md bg-[#0e0f13] border border-[#24252d] px-2 text-[11px] text-zinc-200 focus:outline-none"
              >
                {EDITOR_FONT_FAMILIES.map((f) => (
                  <option key={f.id} value={f.family}>
                    {f.name}
                  </option>
                ))}
              </select>

              <div className="flex items-center gap-1">
                <select
                  value={selectedTextClip.textOverlay.fontWeight ?? 700}
                  onChange={(e) =>
                    onUpdateTextOverlay(selectedTextClip.id, {
                      fontWeight: Number(e.target.value),
                    })
                  }
                  className="h-7 rounded-md bg-[#0e0f13] border border-[#24252d] px-1.5 text-[10.5px] text-zinc-200 focus:outline-none flex-1"
                >
                  <option value={400}>400</option>
                  <option value={500}>500</option>
                  <option value={600}>600</option>
                  <option value={700}>700</option>
                  <option value={800}>800</option>
                </select>
                <input
                  type="number"
                  min={12}
                  max={180}
                  value={selectedTextClip.textOverlay.fontSize ?? 48}
                  onChange={(e) =>
                    onUpdateTextOverlay(selectedTextClip.id, {
                      fontSize: Math.max(12, Number(e.target.value) || 48),
                    })
                  }
                  onKeyDown={(e) => e.stopPropagation()}
                  className="w-12 h-7 rounded-md bg-[#0e0f13] border border-[#24252d] px-1.5 text-[11px] text-zinc-200 focus:outline-none"
                />
                <input
                  type="color"
                  value={selectedTextClip.textOverlay.color || "#ffffff"}
                  onChange={(e) =>
                    onUpdateTextOverlay(selectedTextClip.id, {
                      color: e.target.value,
                    })
                  }
                  className="w-7 h-7 rounded-md bg-transparent border border-[#24252d] cursor-pointer shrink-0"
                  title="Text Color"
                />
              </div>
            </div>

            {/* Italic, Alignment & Position */}
            <div className="flex items-center justify-between gap-1.5">
              <button
                type="button"
                onClick={() =>
                  onUpdateTextOverlay(selectedTextClip.id, {
                    italic: !selectedTextClip.textOverlay?.italic,
                  })
                }
                title="Italic"
                className={`h-6 w-6 rounded border flex items-center justify-center cursor-pointer ${
                  selectedTextClip.textOverlay.italic
                    ? "bg-violet-600/30 border-violet-500/60 text-violet-100"
                    : "bg-[#0e0f13] border-[#24252d] text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <Italic className="w-3 h-3" />
              </button>

              <div className="flex items-center gap-0.5 bg-[#0e0f13] p-0.5 rounded-md border border-[#24252d]">
                {(["left", "center", "right"] as const).map((align) => (
                  <button
                    key={align}
                    type="button"
                    onClick={() =>
                      onUpdateTextOverlay(selectedTextClip.id, {
                        textAlign: align,
                      })
                    }
                    className={`px-1.5 py-0.5 rounded text-[10px] capitalize cursor-pointer ${
                      (selectedTextClip.textOverlay?.textAlign ?? "center") ===
                      align
                        ? "bg-violet-600/30 text-violet-100"
                        : "text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    {align}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-0.5 bg-[#0e0f13] p-0.5 rounded-md border border-[#24252d]">
                {(["top", "center", "bottom"] as const).map((pos) => (
                  <button
                    key={pos}
                    type="button"
                    onClick={() =>
                      onUpdateTextOverlay(selectedTextClip.id, {
                        position: pos,
                      })
                    }
                    className={`px-1.5 py-0.5 rounded text-[10px] capitalize cursor-pointer ${
                      (selectedTextClip.textOverlay?.position ?? "bottom") ===
                      pos
                        ? "bg-violet-600/30 text-violet-100"
                        : "text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    {pos}
                  </button>
                ))}
              </div>
            </div>

            {/* Collapsed Background & Layout + Behind Person */}
            <div className="rounded-lg bg-[#0e0f13] border border-[#24252d] overflow-hidden">
              <button
                type="button"
                onClick={() => setShowBgLayout((v) => !v)}
                className="w-full px-2.5 py-1.5 flex items-center justify-between text-[10.5px] font-medium text-zinc-300 hover:text-white cursor-pointer"
              >
                <span className="flex items-center gap-1.5">
                  {showBgLayout ? (
                    <ChevronDown className="w-3 h-3" />
                  ) : (
                    <ChevronRight className="w-3 h-3" />
                  )}
                  Background &amp; Layout
                </span>
              </button>
              {showBgLayout && (
                <div className="px-2.5 pb-2.5 pt-2 border-t border-[#24252d] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10.5px] text-zinc-400">
                      Background Color
                    </span>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="color"
                        value={
                          selectedTextClip.textOverlay.backgroundColor ||
                          "#000000"
                        }
                        onChange={(e) =>
                          onUpdateTextOverlay(selectedTextClip.id, {
                            backgroundColor: e.target.value,
                          })
                        }
                        className="w-6 h-6 rounded border border-[#24252d] bg-transparent cursor-pointer"
                      />
                      {selectedTextClip.textOverlay.backgroundColor && (
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateTextOverlay(selectedTextClip.id, {
                              backgroundColor: undefined,
                            })
                          }
                          className="px-1.5 py-0.5 rounded bg-[#14151a] text-[10px] text-zinc-400 hover:text-white cursor-pointer"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10.5px] text-zinc-400 flex items-center gap-1">
                      <Layers className="w-3 h-3 text-sky-400" />
                      Behind Person (AI Mask)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateTextOverlay(selectedTextClip.id, {
                          behindSubject:
                            !selectedTextClip.textOverlay?.behindSubject,
                        })
                      }
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold border cursor-pointer ${
                        selectedTextClip.textOverlay.behindSubject
                          ? "bg-sky-500/20 border-sky-400/70 text-sky-200"
                          : "bg-[#14151a] border-[#24252d] text-zinc-400"
                      }`}
                    >
                      {selectedTextClip.textOverlay.behindSubject ? "On" : "Off"}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {savedStylePresets.length > 0 && (
          <div className="space-y-1.5">
            <span className="text-[10px] uppercase font-semibold text-violet-300/80 font-mono tracking-wider block">
              Saved Presets ({savedStylePresets.length})
            </span>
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
                      ? "bg-violet-600/25 border-violet-500/60 text-violet-200"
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
                    onClick={() => handleSelectTitlePreset(preset)}
                    className="px-2 py-1.5 rounded-lg bg-[#14151a] border border-violet-500/30 hover:border-violet-400/70 text-left transition cursor-pointer"
                  >
                    <span
                      className="text-[11px] font-semibold block truncate"
                      style={{
                        color: preset.color,
                        fontFamily: preset.fontFamily,
                      }}
                    >
                      {preset.name}
                    </span>
                  </button>
                ))}
            </div>
          </div>
        )}

        <div className="flex items-center justify-between">
          <span className="text-[10px] uppercase font-semibold text-zinc-400 font-mono tracking-wider">
            Title Presets ({filteredTitlePresets.length})
          </span>
          <span className="text-[10px] font-mono text-zinc-500">
            @{currentTime.toFixed(1)}s
          </span>
        </div>

        <input
          type="text"
          value={titleSearch}
          onChange={(e) => setTitleSearch(e.target.value)}
          onKeyDown={(e) => e.stopPropagation()}
          placeholder="Search titles, hooks, lower thirds..."
          className="w-full h-8 rounded-lg bg-[#14151a] border border-[#24252d] px-2.5 text-xs text-zinc-200 placeholder:text-zinc-500 focus:outline-none focus:border-violet-500/60"
        />

        <div className="flex items-center gap-1 flex-wrap">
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
              className={`px-2 py-0.5 rounded-full text-[10.5px] font-medium border transition cursor-pointer ${
                titleCategory === cat.id
                  ? "bg-violet-600/25 border-violet-500/60 text-violet-100"
                  : "bg-[#14151a] border-[#24252d] text-zinc-400 hover:text-zinc-200"
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-2">
          {filteredTitlePresets.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => handleSelectTitlePreset(preset)}
              className="group flex flex-col overflow-hidden rounded-xl bg-[#14151a] border border-[#24252d] hover:border-violet-500/60 transition cursor-pointer text-left"
            >
              <div className="aspect-[4/3] w-full bg-[#1b1c22] flex items-center justify-center p-2.5 overflow-hidden">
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
    </div>
  );
}
