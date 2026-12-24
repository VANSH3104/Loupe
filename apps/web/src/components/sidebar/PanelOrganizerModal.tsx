import { useEffect, useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  Eye,
  EyeOff,
  Grid3x3,
  GripVertical,
  LayoutGrid,
  List,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  addCustomTile,
  assignAllItemsToTile,
  clearTileAssignments,
  deleteBuiltInCategory,
  deleteCustomTile,
  moveCategoryInOrder,
  moveItemToBuiltInCategory,
  renameCustomTile,
  resolveItemBuiltInCategory,
  resolveOrderedCategories,
  restoreBuiltInCategories,
  toggleBuiltInVisibility,
  toggleItemTileAssignment,
  type BuiltInCategory,
  type PanelOrganizerState,
  type TileOrientation,
} from "@/lib/panel-organizer";

export interface PanelOrganizerPreviewStyle {
  color?: string;
  backgroundColor?: string;
  fontFamily?: string;
  fontWeight?: number | string;
  italic?: boolean;
  uppercase?: boolean;
  borderColor?: string;
  shadow?: string;
}

export interface PanelOrganizerItem {
  id: string;
  name: string;
  category?: string;
  previewText?: string;
  previewStyle?: PanelOrganizerPreviewStyle;
}

export interface PanelOrganizerModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title?: string;
  items: PanelOrganizerItem[];
  builtInCategories?: BuiltInCategory[];
  state: PanelOrganizerState;
  onChangeState: (
    updater: (prev: PanelOrganizerState) => PanelOrganizerState
  ) => void;
}

const ORIENTATION_OPTIONS: Array<{
  value: TileOrientation;
  label: string;
  icon: typeof LayoutGrid;
}> = [
  { value: "grid-2", label: "2-Col Grid", icon: LayoutGrid },
  { value: "grid-3", label: "3-Col Compact", icon: Grid3x3 },
  { value: "list", label: "Horizontal List", icon: List },
];

export function PanelOrganizerModal({
  open,
  onOpenChange,
  title = "Organize Items",
  items,
  builtInCategories = [],
  state,
  onChangeState,
}: PanelOrganizerModalProps) {
  const orderedCategories = useMemo(
    () => resolveOrderedCategories(builtInCategories, state),
    [builtInCategories, state]
  );

  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(
    () => orderedCategories[0]?.id ?? null
  );
  const [newTileLabel, setNewTileLabel] = useState("");
  const [editingTileId, setEditingTileId] = useState<string | null>(null);
  const [editingTileLabel, setEditingTileLabel] = useState("");
  const [itemSearch, setItemSearch] = useState("");
  const [filterToSelected, setFilterToSelected] = useState(false);
  const [draggedItemId, setDraggedItemId] = useState<string | null>(null);
  const [dragOverCategoryId, setDragOverCategoryId] = useState<string | null>(
    null
  );

  useEffect(() => {
    if (!open) {
      setEditingTileId(null);
      setDraggedItemId(null);
      setDragOverCategoryId(null);
      return;
    }
    if (selectedCategoryId === null) {
      return;
    }
    if (orderedCategories.some((c) => c.id === selectedCategoryId)) {
      return;
    }
    setSelectedCategoryId(orderedCategories[0]?.id ?? null);
  }, [open, selectedCategoryId, orderedCategories]);

  const selectedCategory = useMemo(
    () =>
      selectedCategoryId
        ? orderedCategories.find((c) => c.id === selectedCategoryId) ?? null
        : null,
    [orderedCategories, selectedCategoryId]
  );

  const selectedCustomTile = useMemo(() => {
    if (selectedCategory?.kind !== "custom") return null;
    const tileId = selectedCategory.id.slice("tile:".length);
    return state.customTiles.find((t) => t.id === tileId) ?? null;
  }, [selectedCategory, state.customTiles]);

  const builtInLabelById = useMemo(() => {
    const map = new Map<string, string>();
    for (const cat of builtInCategories) {
      map.set(cat.id, cat.label);
    }
    return map;
  }, [builtInCategories]);

  const allCategoryKeys = useMemo(
    () => orderedCategories.map((c) => c.id),
    [orderedCategories]
  );

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const cat of orderedCategories) {
      counts[cat.id] = 0;
    }
    for (const item of items) {
      const builtInId = resolveItemBuiltInCategory(item, state);
      if (builtInId && builtInId in counts) {
        counts[builtInId] += 1;
      }
      const assigned = state.assignments[item.id];
      if (!assigned) continue;
      for (const tileId of assigned) {
        const key = `tile:${tileId}`;
        if (key in counts) {
          counts[key] += 1;
        }
      }
    }
    return counts;
  }, [items, orderedCategories, state]);

  const filteredItems = useMemo(() => {
    const q = itemSearch.trim().toLowerCase();
    return items.filter((item) => {
      if (filterToSelected && selectedCategory) {
        if (selectedCategory.kind === "builtin") {
          if (resolveItemBuiltInCategory(item, state) !== selectedCategory.id) {
            return false;
          }
        } else {
          const tileId = selectedCategory.id.slice("tile:".length);
          const assigned = state.assignments[item.id] ?? [];
          if (!assigned.includes(tileId)) {
            return false;
          }
        }
      }
      if (!q) return true;
      const resolvedCategory = resolveItemBuiltInCategory(item, state);
      const resolvedLabel = resolvedCategory
        ? builtInLabelById.get(resolvedCategory) ?? resolvedCategory
        : undefined;
      return (
        item.name.toLowerCase().includes(q) ||
        (resolvedCategory && resolvedCategory.toLowerCase().includes(q)) ||
        (resolvedLabel && resolvedLabel.toLowerCase().includes(q)) ||
        (item.previewText && item.previewText.toLowerCase().includes(q))
      );
    });
  }, [
    builtInLabelById,
    filterToSelected,
    itemSearch,
    items,
    selectedCategory,
    state,
  ]);

  const handleAddTile = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newTileLabel.trim();
    if (!trimmed) return;
    const prevIds = new Set(state.customTiles.map((t) => t.id));
    let createdId: string | null = null;
    onChangeState((prev) => {
      const next = addCustomTile(prev, trimmed);
      const added = next.customTiles.find((t) => !prevIds.has(t.id));
      if (added) {
        createdId = added.id;
      }
      return next;
    });
    if (createdId) {
      setSelectedCategoryId(`tile:${createdId}`);
    }
    setNewTileLabel("");
  };

  const handleCommitRename = (tileId: string) => {
    const trimmed = editingTileLabel.trim();
    if (trimmed) {
      onChangeState((prev) => renameCustomTile(prev, tileId, trimmed));
    }
    setEditingTileId(null);
  };

  const handleDropOnCategory = (
    e: React.DragEvent,
    cat: (typeof orderedCategories)[number]
  ) => {
    e.preventDefault();
    const itemId = draggedItemId || e.dataTransfer.getData("text/plain");
    setDragOverCategoryId(null);
    setDraggedItemId(null);
    if (!itemId) return;

    if (cat.kind === "builtin") {
      onChangeState((prev) => moveItemToBuiltInCategory(prev, itemId, cat.id));
    } else {
      const tileId = cat.id.slice("tile:".length);
      onChangeState((prev) => {
        const assigned = prev.assignments[itemId] ?? [];
        if (assigned.includes(tileId)) return prev;
        return toggleItemTileAssignment(prev, itemId, tileId);
      });
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-4xl bg-[#0e0f13] border border-[#24252d] ring-0 text-zinc-100 p-0 gap-0 overflow-hidden select-none">
        <DialogHeader className="px-4 py-3 pr-10 border-b border-[#24252d] bg-[#14151a] flex-row items-center justify-between gap-3 space-y-0">
          <DialogTitle className="text-sm font-semibold text-zinc-100">
            {title}
          </DialogTitle>
          <span className="text-[11px] font-mono text-zinc-400">
            {orderedCategories.filter((c) => c.kind === "builtin").length}{" "}
            built-in · {state.customTiles.length} custom · {items.length}{" "}
            presets
          </span>
        </DialogHeader>

        {/* Tile Orientation Selector */}
        <div className="px-4 py-2.5 border-b border-[#24252d] bg-[#0e0f13] flex items-center justify-between gap-3 flex-wrap">
          <span className="text-[11px] font-medium text-zinc-400">
            Layout orientation
          </span>
          <div className="flex items-center gap-1.5">
            {ORIENTATION_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const isActive = state.orientation === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() =>
                    onChangeState((prev) => ({
                      ...prev,
                      orientation: opt.value,
                    }))
                  }
                  className={`h-7 px-2.5 rounded-md text-[11px] font-medium border inline-flex items-center gap-1.5 transition cursor-pointer ${
                    isActive
                      ? "bg-zinc-100 border-zinc-100 text-zinc-950"
                      : "bg-[#14151a] border-[#24252d] text-zinc-400 hover:text-zinc-100 hover:border-zinc-500"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Two-column organizer body */}
        <div className="grid grid-cols-1 sm:grid-cols-12 divide-y sm:divide-y-0 sm:divide-x divide-[#24252d] h-[520px] min-h-0">
          {/* Left column: Categories · Built-in & Custom */}
          <div className="sm:col-span-4 flex flex-col min-h-0 bg-[#0e0f13]">
            <div className="p-3 border-b border-[#24252d] space-y-2 shrink-0">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-zinc-300">
                  Categories · Built-in &amp; Custom
                </span>
                <span className="text-[10px] font-mono text-zinc-500">
                  {orderedCategories.length}
                </span>
              </div>
              <form onSubmit={handleAddTile} className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={newTileLabel}
                  onChange={(e) => setNewTileLabel(e.target.value)}
                  onKeyDown={(e) => e.stopPropagation()}
                  placeholder="+ New category..."
                  className="flex-1 min-w-0 h-7 px-2.5 rounded-md bg-[#14151a] border border-[#24252d] text-[11px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-zinc-500"
                />
                <button
                  type="submit"
                  disabled={!newTileLabel.trim()}
                  className="h-7 px-2.5 rounded-md bg-zinc-100 text-zinc-950 text-[11px] font-medium hover:bg-white disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1 transition cursor-pointer shrink-0"
                >
                  <Plus className="w-3 h-3" />
                  <span>Add</span>
                </button>
              </form>
            </div>

            <div className="flex-1 overflow-y-auto p-2 space-y-1">
              {orderedCategories.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center px-4 py-6">
                  <p className="text-[11px] text-zinc-400">
                    No categories yet
                  </p>
                  <p className="text-[10px] text-zinc-500 mt-1">
                    Add a category above to group and filter presets.
                  </p>
                </div>
              ) : (
                orderedCategories.map((cat, index) => {
                  const isSelected = selectedCategory?.id === cat.id;
                  const isCustom = cat.kind === "custom";
                  const customTileId = isCustom
                    ? cat.id.slice("tile:".length)
                    : null;
                  const isEditing =
                    customTileId !== null && editingTileId === customTileId;
                  const isDropTarget = dragOverCategoryId === cat.id;
                  const count = categoryCounts[cat.id] ?? 0;

                  return (
                    <div
                      key={cat.id}
                      onDragOver={(e) => {
                        if (!draggedItemId) return;
                        e.preventDefault();
                        e.dataTransfer.dropEffect = "move";
                        if (dragOverCategoryId !== cat.id) {
                          setDragOverCategoryId(cat.id);
                        }
                      }}
                      onDragLeave={(e) => {
                        if (e.currentTarget.contains(e.relatedTarget as Node)) {
                          return;
                        }
                        if (dragOverCategoryId === cat.id) {
                          setDragOverCategoryId(null);
                        }
                      }}
                      onDrop={(e) => handleDropOnCategory(e, cat)}
                      className={`group flex items-center gap-1.5 px-2 py-1.5 rounded-md border transition ${
                        isDropTarget
                          ? "ring-2 ring-zinc-100 bg-[#1f2230] border-zinc-400 text-zinc-100"
                          : isSelected
                          ? "bg-[#1b1d26] border-zinc-500 text-zinc-100"
                          : "bg-[#14151a] border-[#24252d] text-zinc-300 hover:border-zinc-600"
                      } ${cat.hidden ? "opacity-60" : ""}`}
                    >
                      {isEditing && customTileId ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            handleCommitRename(customTileId);
                          }}
                          className="flex-1 flex items-center gap-1 min-w-0"
                        >
                          <input
                            type="text"
                            value={editingTileLabel}
                            onChange={(e) =>
                              setEditingTileLabel(e.target.value)
                            }
                            onKeyDown={(e) => {
                              e.stopPropagation();
                              if (e.key === "Escape") {
                                setEditingTileId(null);
                              }
                            }}
                            autoFocus
                            className="flex-1 min-w-0 h-6 px-1.5 rounded bg-[#0e0f13] border border-zinc-500 text-[11px] text-zinc-100 focus:outline-none"
                          />
                          <button
                            type="submit"
                            aria-label="Save category name"
                            className="p-1 text-zinc-300 hover:text-white cursor-pointer"
                          >
                            <Check className="w-3 h-3" />
                          </button>
                        </form>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedCategoryId((prev) =>
                                prev === cat.id ? null : cat.id
                              )
                            }
                            className="flex-1 min-w-0 flex items-center justify-between gap-1.5 text-left cursor-pointer"
                          >
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span
                                className={`px-1 py-0.2 rounded text-[9px] border shrink-0 ${
                                  isCustom
                                    ? "bg-[#1b1d26] border-zinc-700 text-zinc-300"
                                    : "bg-[#0e0f13] border-[#24252d] text-zinc-500"
                                }`}
                              >
                                {isCustom ? "Custom" : "Built-in"}
                              </span>
                              <span
                                className={`text-[11px] font-medium truncate ${
                                  cat.hidden ? "line-through text-zinc-400" : ""
                                }`}
                              >
                                {cat.label}
                              </span>
                            </div>
                            <span className="px-1.5 py-0.5 rounded bg-[#0e0f13] border border-[#24252d] text-[10px] font-mono text-zinc-400 shrink-0">
                              {count}
                            </span>
                          </button>

                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              disabled={index === 0}
                              onClick={() =>
                                onChangeState((prev) =>
                                  moveCategoryInOrder(
                                    prev,
                                    cat.id,
                                    "up",
                                    allCategoryKeys
                                  )
                                )
                              }
                              title="Move up"
                              aria-label={`Move ${cat.label} up`}
                              className="p-1 rounded text-zinc-500 hover:text-zinc-200 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                            >
                              <ArrowUp className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              disabled={index === orderedCategories.length - 1}
                              onClick={() =>
                                onChangeState((prev) =>
                                  moveCategoryInOrder(
                                    prev,
                                    cat.id,
                                    "down",
                                    allCategoryKeys
                                  )
                                )
                              }
                              title="Move down"
                              aria-label={`Move ${cat.label} down`}
                              className="p-1 rounded text-zinc-500 hover:text-zinc-200 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                            >
                              <ArrowDown className="w-3 h-3" />
                            </button>

                            {isCustom && customTileId ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingTileId(customTileId);
                                    setEditingTileLabel(cat.label);
                                  }}
                                  title={`Rename ${cat.label}`}
                                  aria-label={`Rename ${cat.label}`}
                                  className="p-1 rounded text-zinc-500 hover:text-zinc-200 cursor-pointer"
                                >
                                  <Pencil className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onChangeState((prev) =>
                                      deleteCustomTile(prev, customTileId)
                                    )
                                  }
                                  title={`Delete ${cat.label}`}
                                  aria-label={`Delete ${cat.label}`}
                                  className="p-1 rounded text-zinc-500 hover:text-red-400 cursor-pointer"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onChangeState((prev) =>
                                      toggleBuiltInVisibility(prev, cat.id)
                                    )
                                  }
                                  title={
                                    cat.hidden
                                      ? `Show ${cat.label} in filter bar`
                                      : `Hide ${cat.label} from filter bar`
                                  }
                                  aria-label={
                                    cat.hidden
                                      ? `Show ${cat.label}`
                                      : `Hide ${cat.label}`
                                  }
                                  className={`p-1 rounded cursor-pointer ${
                                    cat.hidden
                                      ? "text-zinc-500 hover:text-zinc-200"
                                      : "text-zinc-400 hover:text-zinc-100"
                                  }`}
                                >
                                  {cat.hidden ? (
                                    <EyeOff className="w-3 h-3" />
                                  ) : (
                                    <Eye className="w-3 h-3" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onChangeState((prev) =>
                                      deleteBuiltInCategory(prev, cat.id)
                                    )
                                  }
                                  title={`Delete ${cat.label}`}
                                  aria-label={`Delete ${cat.label}`}
                                  className="p-1 rounded text-zinc-500 hover:text-red-400 cursor-pointer"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  );
                })
              )}
            </div>
            {(state.deletedBuiltInIds?.length ?? 0) > 0 && (
              <div className="px-3 py-2 border-t border-[#24252d] shrink-0 flex items-center justify-between">
                <button
                  type="button"
                  onClick={() =>
                    onChangeState((prev) => restoreBuiltInCategories(prev))
                  }
                  className="text-[11px] text-zinc-400 hover:text-zinc-100 transition cursor-pointer"
                >
                  Restore deleted ({state.deletedBuiltInIds?.length ?? 0})
                </button>
              </div>
            )}
          </div>

          {/* Right column: Presets · Drag to any category or click to assign */}
          <div className="sm:col-span-8 flex flex-col min-h-0 bg-[#0e0f13]">
            <div className="p-3 border-b border-[#24252d] space-y-2 shrink-0">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[11px] font-medium text-zinc-300">
                  Presets · Drag to any category or click to assign
                </span>
                <span className="text-[10px] font-mono text-zinc-500">
                  {filteredItems.length} shown
                </span>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <div className="relative flex-1 min-w-[180px]">
                  <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={itemSearch}
                    onChange={(e) => setItemSearch(e.target.value)}
                    onKeyDown={(e) => e.stopPropagation()}
                    placeholder="Filter presets by name or category..."
                    className="w-full h-7 pl-8 pr-7 rounded-md bg-[#14151a] border border-[#24252d] text-[11px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-zinc-500"
                  />
                  {itemSearch && (
                    <button
                      type="button"
                      onClick={() => setItemSearch("")}
                      aria-label="Clear preset search"
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>

                {selectedCategory && (
                  <div className="inline-flex items-center rounded-md border border-[#24252d] bg-[#14151a] p-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setFilterToSelected(false)}
                      className={`px-2 py-0.5 rounded text-[10px] font-medium transition cursor-pointer ${
                        !filterToSelected
                          ? "bg-zinc-100 text-zinc-950"
                          : "text-zinc-400 hover:text-zinc-100"
                      }`}
                    >
                      All
                    </button>
                    <button
                      type="button"
                      onClick={() => setFilterToSelected(true)}
                      className={`px-2 py-0.5 rounded text-[10px] font-medium transition cursor-pointer max-w-[140px] truncate ${
                        filterToSelected
                          ? "bg-zinc-100 text-zinc-950"
                          : "text-zinc-400 hover:text-zinc-100"
                      }`}
                    >
                      In &ldquo;{selectedCategory.label}&rdquo;
                    </button>
                  </div>
                )}

                {selectedCustomTile && (
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={filteredItems.length === 0}
                      onClick={() =>
                        onChangeState((prev) =>
                          assignAllItemsToTile(
                            prev,
                            selectedCustomTile.id,
                            filteredItems.map((i) => i.id)
                          )
                        )
                      }
                      className="h-7 px-2 rounded-md bg-[#14151a] border border-[#24252d] text-[10px] text-zinc-300 hover:text-white hover:border-zinc-500 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
                    >
                      Select all
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onChangeState((prev) =>
                          clearTileAssignments(prev, selectedCustomTile.id)
                        )
                      }
                      className="h-7 px-2 rounded-md bg-[#14151a] border border-[#24252d] text-[10px] text-zinc-400 hover:text-zinc-100 hover:border-zinc-500 transition cursor-pointer"
                    >
                      Clear
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3">
              {filteredItems.length === 0 ? (
                <div className="h-full flex items-center justify-center text-[11px] text-zinc-500 py-6">
                  No matching presets
                </div>
              ) : (
                <div className="grid grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {filteredItems.map((item) => {
                    const assignedIds = state.assignments[item.id] ?? [];
                    const assignedTiles = state.customTiles.filter((t) =>
                      assignedIds.includes(t.id)
                    );
                    const resolvedBuiltInId = resolveItemBuiltInCategory(
                      item,
                      state
                    );
                    const resolvedBuiltInLabel = resolvedBuiltInId
                      ? builtInLabelById.get(resolvedBuiltInId) ??
                        resolvedBuiltInId
                      : null;

                    const isInSelectedCategory =
                      selectedCategory?.kind === "builtin"
                        ? resolvedBuiltInId === selectedCategory.id
                        : selectedCustomTile
                        ? assignedIds.includes(selectedCustomTile.id)
                        : false;

                    const isDragging = draggedItemId === item.id;
                    const ps = item.previewStyle;

                    return (
                      <div
                        key={item.id}
                        draggable
                        onDragStart={(e) => {
                          setDraggedItemId(item.id);
                          try {
                            e.dataTransfer.setData("text/plain", item.id);
                            e.dataTransfer.effectAllowed = "move";
                          } catch {
                            // Ignore dataTransfer errors in restricted contexts
                          }
                        }}
                        onDragEnd={() => {
                          setDraggedItemId(null);
                          setDragOverCategoryId(null);
                        }}
                        onClick={() => {
                          if (selectedCategory?.kind === "builtin") {
                            const nextBuiltInId =
                              resolvedBuiltInId === selectedCategory.id
                                ? ""
                                : selectedCategory.id;
                            onChangeState((prev) =>
                              moveItemToBuiltInCategory(
                                prev,
                                item.id,
                                nextBuiltInId
                              )
                            );
                          } else if (selectedCustomTile) {
                            onChangeState((prev) =>
                              toggleItemTileAssignment(
                                prev,
                                item.id,
                                selectedCustomTile.id
                              )
                            );
                          }
                        }}
                        className={`group flex flex-col overflow-hidden rounded-lg border transition cursor-pointer ${
                          isDragging ? "opacity-50" : ""
                        } ${
                          isInSelectedCategory
                            ? "bg-[#191b24] border-zinc-300 ring-1 ring-zinc-300/60"
                            : "bg-[#14151a] border-[#24252d] hover:border-zinc-500"
                        }`}
                      >
                        <div className="aspect-[16/10] bg-[#1b1c22] flex items-center justify-center overflow-hidden relative p-2.5">
                          <span
                            className="absolute top-1.5 left-1.5 p-0.5 rounded bg-[#0e0f13]/75 text-zinc-500 group-hover:text-zinc-200 transition cursor-grab active:cursor-grabbing"
                            title="Drag to category"
                          >
                            <GripVertical className="w-3 h-3" />
                          </span>

                          {isInSelectedCategory && (
                            <span className="absolute top-1.5 right-1.5 w-4 h-4 rounded-full bg-zinc-100 text-zinc-950 flex items-center justify-center shadow-sm">
                              <Check className="w-2.5 h-2.5 stroke-[2.5]" />
                            </span>
                          )}

                          <span
                            className={`whitespace-pre-line text-center leading-tight line-clamp-3 text-[13px] ${
                              ps?.backgroundColor ? "px-2 py-0.5 rounded" : ""
                            } ${ps?.uppercase ? "uppercase tracking-wide" : ""}`}
                            style={{
                              fontFamily:
                                ps?.fontFamily ||
                                "'Inter', system-ui, sans-serif",
                              fontWeight: ps?.fontWeight ?? 700,
                              fontStyle: ps?.italic ? "italic" : "normal",
                              color: ps?.color || "#f4f4f5",
                              backgroundColor: ps?.backgroundColor,
                              border: ps?.borderColor
                                ? `1px solid ${ps.borderColor}`
                                : undefined,
                              textShadow: ps?.shadow,
                            }}
                          >
                            {item.previewText || item.name}
                          </span>
                        </div>

                        <div className="p-2 border-t border-[#24252d] space-y-1.5 flex-1 flex flex-col justify-between bg-[#14151a]">
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="text-[11px] font-medium text-zinc-200 truncate">
                              {item.name}
                            </span>
                            {resolvedBuiltInLabel && (
                              <span className="px-1.5 py-0.2 rounded bg-[#0e0f13] border border-[#24252d] text-[9px] text-zinc-400 shrink-0 max-w-[85px] truncate">
                                {resolvedBuiltInLabel}
                              </span>
                            )}
                          </div>

                          {assignedTiles.length > 0 && (
                            <div className="flex items-center gap-1 flex-wrap">
                              {assignedTiles.map((tile) => {
                                const isCurrentTile =
                                  selectedCustomTile?.id === tile.id;
                                return (
                                  <span
                                    key={tile.id}
                                    className={`inline-flex items-center gap-0.5 pl-1.5 pr-1 py-0.2 rounded text-[9px] border max-w-[100px] ${
                                      isCurrentTile
                                        ? "bg-zinc-100 border-zinc-100 text-zinc-950 font-medium"
                                        : "bg-[#1b1d26] border-zinc-700 text-zinc-300"
                                    }`}
                                  >
                                    <span className="truncate">
                                      {tile.label}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onChangeState((prev) =>
                                          toggleItemTileAssignment(
                                            prev,
                                            item.id,
                                            tile.id
                                          )
                                        );
                                      }}
                                      aria-label={`Remove ${item.name} from ${tile.label}`}
                                      className={`rounded-full p-0.2 transition cursor-pointer ${
                                        isCurrentTile
                                          ? "hover:bg-zinc-300 text-zinc-700"
                                          : "hover:bg-zinc-700 text-zinc-400 hover:text-zinc-100"
                                      }`}
                                    >
                                      <X className="w-2.5 h-2.5" />
                                    </button>
                                  </span>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>

        <DialogFooter className="px-4 py-2.5 border-t border-[#24252d] bg-[#14151a] flex items-center justify-between sm:justify-between gap-2">
          <span className="text-[11px] text-zinc-400">
            Drag presets onto categories or select a category and click cards
          </span>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="h-7 px-3 rounded-md bg-zinc-100 text-zinc-950 text-[11px] font-medium hover:bg-white transition cursor-pointer"
          >
            Done
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
