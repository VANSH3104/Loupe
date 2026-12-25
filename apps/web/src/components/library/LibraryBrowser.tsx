import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowLeft, Search, SlidersHorizontal } from "lucide-react";
import type { DragItemPayload } from "@/lib/drag-store";
import { toast } from "sonner";
import { PanelOrganizerModal } from "@/components/sidebar/PanelOrganizerModal";
import {
  LIBRARY_KIND_LABELS,
  deleteLibraryEntry,
  libraryCategories,
  listLibrary,
  scoreLibraryEntry,
  subscribeLibrary,
} from "@/lib/library/library-registry";
import type { LibraryEntry, LibraryKind } from "@/lib/library/library-types";
import {
  itemMatchesFilter,
  loadPanelOrganizerState,
  resolveItemBuiltInCategory,
  resolveOrderedCategories,
  savePanelOrganizerState,
  type PanelOrganizerState,
  type TileOrientation,
} from "@/lib/panel-organizer";
import { LibraryCard } from "./LibraryCard";

const SECTION_LIMIT = 6;

const ORIENTATION_CLASS: Record<TileOrientation, string> = {
  "grid-2": "grid grid-cols-2 gap-2",
  "grid-3": "grid grid-cols-3 gap-1.5",
  list: "flex flex-col gap-1.5",
};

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
  getDragData?: (entry: LibraryEntry) => DragItemPayload | null;
  onCardPointerDown?: (entry: LibraryEntry, e: React.PointerEvent) => void;
  onCardDragStart?: (entry: LibraryEntry, e: React.DragEvent) => void;
  renderCardPreview?: (entry: LibraryEntry, isHovered: boolean) => ReactNode;
  onCreateWithAi?: (kind: LibraryKind) => void;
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
  getDragData,
  onCardPointerDown,
  onCardDragStart,
  renderCardPreview,
  onCreateWithAi,
  headerSlot,
  emptyHint,
}: LibraryBrowserProps) {
  const [entries, setEntries] = useState<LibraryEntry[]>(() => listLibrary(kind));
  const [query, setQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState<string>("all");
  const [drilldown, setDrilldown] = useState<string | null>(null);
  const [isOrganizerOpen, setIsOrganizerOpen] = useState(false);
  const organizerStorageKey = `ai_editor_library_organizer_${kind}`;
  const categories = useMemo(() => libraryCategories(kind), [kind]);
  const kindLabel = LIBRARY_KIND_LABELS[kind];
  const seedCustomTile = !categories.some((c) => c.id === "custom");
  const [organizerState, setOrganizerState] = useState<PanelOrganizerState>(() =>
    loadPanelOrganizerState(organizerStorageKey, { seedCustomTile })
  );

  useEffect(() => {
    setOrganizerState(
      loadPanelOrganizerState(organizerStorageKey, { seedCustomTile })
    );
  }, [organizerStorageKey, seedCustomTile]);

  const updateOrganizerState = (
    updater: (prev: PanelOrganizerState) => PanelOrganizerState
  ) => {
    setOrganizerState((prev) => {
      const next = updater(prev);
      savePanelOrganizerState(organizerStorageKey, next);
      return next;
    });
  };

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

  const orderedCategories = useMemo(
    () => resolveOrderedCategories(categories, organizerState),
    [categories, organizerState]
  );

  const visibleOrderedCategories = useMemo(
    () => orderedCategories.filter((c) => !c.hidden),
    [orderedCategories]
  );

  useEffect(() => {
    if (
      activeCategory !== "all" &&
      !visibleOrderedCategories.some((c) => c.id === activeCategory)
    ) {
      setActiveCategory("all");
    }
    if (
      drilldown &&
      !visibleOrderedCategories.some((c) => c.id === drilldown)
    ) {
      setDrilldown(null);
    }
  }, [activeCategory, drilldown, visibleOrderedCategories]);

  const itemsByCategory = useMemo(() => {
    const map = new Map<string, LibraryEntry[]>();
    for (const cat of visibleOrderedCategories) {
      map.set(cat.id, []);
    }
    for (const entry of matching) {
      const builtInId = resolveItemBuiltInCategory(entry, organizerState);
      if (builtInId && map.has(builtInId)) {
        map.get(builtInId)!.push(entry);
      }
      for (const cat of visibleOrderedCategories) {
        if (cat.kind === "custom" && itemMatchesFilter(entry, cat.id, organizerState)) {
          map.get(cat.id)!.push(entry);
        }
      }
    }
    return map;
  }, [matching, organizerState, visibleOrderedCategories]);

  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const [id, list] of itemsByCategory) {
      map.set(id, list.length);
    }
    return map;
  }, [itemsByCategory]);

  const isSearching = query.trim().length > 0;
  const visibleCategories = useMemo(
    () =>
      visibleOrderedCategories.filter((c) =>
        drilldown ? c.id === drilldown : activeCategory === "all" || activeCategory === c.id
      ),
    [visibleOrderedCategories, drilldown, activeCategory]
  );

  const organizerItems = useMemo(
    () =>
      isOrganizerOpen
        ? scoped.map((e) => ({
            id: e.id,
            name: e.name,
            category: e.category,
            previewText: e.name,
          }))
        : [],
    [isOrganizerOpen, scoped]
  );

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
    <div className="space-y-2.5">
      {kind === "text-motion" && <style>{TEXT_MOTION_KEYFRAMES}</style>}

      <div className="sticky -top-3 z-10 -mx-3 px-3 pt-2 pb-2 space-y-2 bg-[#0e0f13]/95 backdrop-blur-xs border-b border-[#24252d]">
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
        <div className="flex items-center justify-between pt-0.5 gap-1.5">
          <button
            type="button"
            onClick={() => setDrilldown(null)}
            className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-300 hover:text-white cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{orderedCategories.find((c) => c.id === drilldown)?.label}</span>
          </button>
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="text-[11px] text-zinc-500">{counts.get(drilldown) ?? 0}</span>
            <button
              type="button"
              onClick={() => setIsOrganizerOpen(true)}
              title="Organize categories and layout"
              aria-label="Organize categories and layout"
              className="h-6 w-6 rounded-md border bg-[#14151a] border-[#24252d] text-zinc-400 hover:text-zinc-100 hover:border-zinc-500 inline-flex items-center justify-center transition cursor-pointer shrink-0"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-1.5">
          <div
            role="group"
            aria-label="Categories"
            className="flex-1 min-w-0 flex items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [mask-image:linear-gradient(to_right,black_90%,transparent)] pr-4"
          >
            {[{ id: "all", label: "All" }, ...visibleOrderedCategories]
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
          <button
            type="button"
            onClick={() => setIsOrganizerOpen(true)}
            title="Organize categories and layout"
            aria-label="Organize categories and layout"
            className="h-6 w-6 rounded-md border bg-[#14151a] border-[#24252d] text-zinc-400 hover:text-zinc-100 hover:border-zinc-500 inline-flex items-center justify-center transition cursor-pointer shrink-0"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      </div>

      {visibleCategories.map((cat) => {
        const items = itemsByCategory.get(cat.id) ?? [];
        if (items.length === 0) return null;
        const isDrilldown = drilldown === cat.id;
        const showAllInSection = isDrilldown || isSearching || activeCategory !== "all";
        const visibleItems = showAllInSection ? items : items.slice(0, SECTION_LIMIT);
        return (
          <div key={cat.id} className="space-y-1.5">
            {!isDrilldown && activeCategory === "all" && (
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
            <div className={ORIENTATION_CLASS[organizerState.orientation]}>
              {visibleItems.map((entry) => (
                <LibraryCard
                  key={entry.key}
                  entry={entry}
                  isSelected={entry.key === selectedKey || Boolean(isEntryActive?.(entry))}
                  disabledReason={disabledReason?.(entry)}
                  dragData={getDragData?.(entry) ?? null}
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
          {emptyHint}
        </div>
      )}

      {isOrganizerOpen && (
        <PanelOrganizerModal
          open={isOrganizerOpen}
          onOpenChange={setIsOrganizerOpen}
          title={`Organize ${kindLabel}s`}
          builtInCategories={categories}
          items={organizerItems}
          state={organizerState}
          onChangeState={updateOrganizerState}
        />
      )}
    </div>
  );
}
