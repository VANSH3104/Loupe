import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowLeft, Plus, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  LIBRARY_KIND_LABELS,
  deleteLibraryEntry,
  libraryCategories,
  listLibrary,
  scoreLibraryEntry,
  subscribeLibrary,
} from "@/lib/library/library-registry";
import type { LibraryEntry, LibraryKind } from "@/lib/library/library-types";
import { LibraryCard } from "./LibraryCard";

const SECTION_LIMIT = 6;

// Keyframes referenced by text-motion previews (TextMotionPresetEntry.previewKeyframes).
const TEXT_MOTION_KEYFRAMES = `
  @keyframes lpeFade { 0%,100%{opacity:.25} 50%{opacity:1} }
  @keyframes lpeSlide { 0%{transform:translateX(-12px);opacity:.2} 60%,100%{transform:translateX(0);opacity:1} }
  @keyframes lpeZoom { 0%{transform:scale(.65);opacity:.2} 65%,100%{transform:scale(1);opacity:1} }
  @keyframes lpeBounce { 0%{transform:translateY(-10px)} 50%{transform:translateY(3px)} 75%{transform:translateY(-3px)} 100%{transform:translateY(0)} }
  @keyframes lpeBlur { 0%{filter:blur(4px);opacity:.3} 65%,100%{filter:blur(0);opacity:1} }
  @keyframes lpeGlitch { 0%,100%{transform:translateX(0)} 25%{transform:translateX(-2px)} 50%{transform:translateX(2px)} 75%{transform:translateX(-1px)} }
  @keyframes lpeRise { 0%{transform:translateY(10px);opacity:.2} 65%,100%{transform:translateY(0);opacity:1} }
  @keyframes lpeRotate { 0%{transform:rotate(-12deg) scale(.85);opacity:.3} 65%,100%{transform:rotate(0) scale(1);opacity:1} }
  @keyframes lpePulse { 0%,100%{transform:scale(.95)} 50%{transform:scale(1.08)} }
`;

export interface LibraryBrowserProps {
  kind: LibraryKind;
  selectedKey?: string;
  onSelect: (entry: LibraryEntry) => void;
  /** Not called for entries with a disabledReason. */
  onApply: (entry: LibraryEntry, e: React.MouseEvent) => void;
  /** Extra highlight besides selectedKey (e.g. the animation already on the clip). */
  isEntryActive?: (entry: LibraryEntry) => boolean;
  /** Narrows the list before search/category filtering (e.g. motion phase). */
  filter?: (entry: LibraryEntry) => boolean;
  disabledReason?: (entry: LibraryEntry) => string | undefined;
  onCardPointerDown?: (entry: LibraryEntry, e: React.PointerEvent) => void;
  onCardDragStart?: (entry: LibraryEntry, e: React.DragEvent) => void;
  renderCardPreview?: (entry: LibraryEntry, isHovered: boolean) => ReactNode;
  onCreateWithAi?: (kind: LibraryKind) => void;
  onEditWithAi?: (entry: LibraryEntry) => void;
  headerSlot?: ReactNode;
  emptyHint?: ReactNode;
}

export function LibraryBrowser({
  kind,
  selectedKey,
  onSelect,
  onApply,
  isEntryActive,
  filter,
  disabledReason,
  onCardPointerDown,
  onCardDragStart,
  renderCardPreview,
  onCreateWithAi,
  onEditWithAi,
  headerSlot,
  emptyHint,
}: LibraryBrowserProps) {
  const [entries, setEntries] = useState<LibraryEntry[]>(() => listLibrary(kind));
  const [query, setQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState<string>("all");
  const [drilldown, setDrilldown] = useState<string | null>(null);
  const categories = useMemo(() => libraryCategories(kind), [kind]);
  const kindLabel = LIBRARY_KIND_LABELS[kind];

  useEffect(() => {
    setEntries(listLibrary(kind));
    return subscribeLibrary(kind, () => setEntries(listLibrary(kind)));
  }, [kind]);

  const scoped = useMemo(() => (filter ? entries.filter(filter) : entries), [entries, filter]);

  const matching = useMemo(() => {
    if (!query.trim()) return scoped;
    return scoped
      .map((entry) => ({ entry, score: scoreLibraryEntry(entry, query) }))
      .filter((s) => s.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((s) => s.entry);
  }, [scoped, query]);

  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of matching) map.set(e.category, (map.get(e.category) ?? 0) + 1);
    return map;
  }, [matching]);

  const isSearching = query.trim().length > 0;
  const visibleCategories = categories.filter((c) =>
    drilldown ? c.id === drilldown : activeCategory === "all" || activeCategory === c.id
  );
  const selectedEntry = selectedKey ? entries.find((e) => e.key === selectedKey) : undefined;

  const handleCardClick = (entry: LibraryEntry, e: React.MouseEvent) => {
    onSelect(entry);
    if (!disabledReason?.(entry)) onApply(entry, e);
  };

  const handleRequestDelete = (entry: LibraryEntry) => {
    if (entry.source === "builtin") return;
    toast(`Delete "${entry.name}"?`, {
      description: `Remove this custom ${kindLabel} from your library.`,
      action: {
        label: "Delete",
        onClick: () => {
          const removed = deleteLibraryEntry(entry);
          if (removed) {
            setEntries(listLibrary(kind));
            toast.success(`Deleted "${entry.name}"`);
          }
        },
      },
      cancel: {
        label: "Cancel",
        onClick: () => {},
      },
    });
  };

  return (
    <div className="space-y-3">
      {kind === "text-motion" && <style>{TEXT_MOTION_KEYFRAMES}</style>}

      <div className="-mx-3 -mt-3 px-3 pt-2.5 pb-2.5 space-y-2 bg-[#0e0f13] border-b border-[#24252d]">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-zinc-400 truncate">
          {scoped.length} {kindLabel}s
        </span>
        {onCreateWithAi && (
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => onCreateWithAi(kind)}
            className="h-7 px-2.5 rounded-md bg-[#14151a] border-[#24252d] text-[11px] font-medium text-zinc-200 hover:bg-[#1e2028] hover:text-white gap-1 shrink-0 cursor-pointer"
          >
            <Plus className="w-3 h-3" />
            Create with AI
          </Button>
        )}
      </div>

      <div className="flex items-center gap-1.5">
        <div className="relative flex-1">
          <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.stopPropagation()}
            placeholder={`Search ${kindLabel}s`}
            aria-label={`Search ${kindLabel}s`}
            className="w-full h-8 rounded-lg bg-[#14151a] border border-[#24252d] pl-8 pr-2.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-zinc-500 transition"
          />
        </div>
        {headerSlot}
      </div>

      {drilldown ? (
        <div className="flex items-center justify-between pt-0.5">
          <button
            type="button"
            onClick={() => setDrilldown(null)}
            className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-300 hover:text-white cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{categories.find((c) => c.id === drilldown)?.label}</span>
          </button>
          <span className="text-[11px] text-zinc-500">{counts.get(drilldown) ?? 0}</span>
        </div>
      ) : (
        <div
          role="group"
          aria-label="Categories"
          className="flex items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [mask-image:linear-gradient(to_right,black_90%,transparent)] pr-4"
        >
          {[{ id: "all", label: "All" }, ...categories]
            .filter((c) => c.id === "all" || c.id === activeCategory || (counts.get(c.id) ?? 0) > 0)
            .map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setActiveCategory(cat.id)}
                aria-pressed={activeCategory === cat.id}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium border shrink-0 transition cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 ${
                  activeCategory === cat.id
                    ? "bg-zinc-100 border-zinc-100 text-zinc-950"
                    : "bg-[#14151a] border-[#24252d] text-zinc-400 hover:text-zinc-200 hover:border-zinc-600"
                }`}
              >
                {cat.label}
                <span className="ml-1 opacity-65">
                  {cat.id === "all" ? matching.length : counts.get(cat.id) ?? 0}
                </span>
              </button>
            ))}
        </div>
      )}
      </div>

      {visibleCategories.map((cat) => {
        const items = matching.filter((e) => e.category === cat.id);
        if (items.length === 0) return null;
        const isDrilldown = drilldown === cat.id;
        const visibleItems = isDrilldown || isSearching ? items : items.slice(0, SECTION_LIMIT);
        return (
          <div key={cat.id} className="space-y-2">
            {!isDrilldown && (
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-semibold text-zinc-200">{cat.label}</span>
                <span className="text-[10px] text-zinc-600">{items.length}</span>
                <span className="h-px flex-1 bg-[#1b1c24]" aria-hidden="true" />
                {items.length > SECTION_LIMIT && !isSearching && (
                  <button
                    type="button"
                    onClick={() => setDrilldown(cat.id)}
                    className="text-[10px] font-medium text-zinc-400 hover:text-zinc-100 outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 rounded cursor-pointer"
                  >
                    See all {items.length} →
                  </button>
                )}
              </div>
            )}
            <div className="grid grid-cols-3 gap-1.5">
              {visibleItems.map((entry) => (
                <LibraryCard
                  key={entry.key}
                  entry={entry}
                  isSelected={entry.key === selectedKey || Boolean(isEntryActive?.(entry))}
                  disabledReason={disabledReason?.(entry)}
                  renderPreview={renderCardPreview}
                  onClick={(e) => handleCardClick(entry, e)}
                  onPointerDown={
                    onCardPointerDown ? (e) => onCardPointerDown(entry, e) : undefined
                  }
                  onDragStart={
                    onCardDragStart ? (e) => onCardDragStart(entry, e) : undefined
                  }
                  onDelete={entry.source !== "builtin" ? () => handleRequestDelete(entry) : undefined}
                />
              ))}
            </div>
          </div>
        );
      })}

      {matching.length === 0 && (
        <div className="py-6 text-center text-[11px] text-zinc-500 space-y-1">
          <p>{isSearching ? `No ${kindLabel}s match "${query}"` : `No ${kindLabel}s yet`}</p>
          {onCreateWithAi && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => onCreateWithAi(kind)}
              className="mt-1 h-7 px-2.5 rounded-md bg-[#14151a] border-[#24252d] text-[11px] font-medium text-zinc-200 hover:bg-[#1e2028] hover:text-white inline-flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3 h-3" aria-hidden="true" />
              Create with AI
            </Button>
          )}
          {emptyHint}
        </div>
      )}
    </div>
  );
}
