export type TileOrientation = "grid-2" | "grid-3" | "list";

export interface CustomFilterTile {
  id: string;
  label: string;
}

export interface BuiltInCategory {
  id: string;
  label: string;
}

export interface OrderedCategory {
  id: string;
  label: string;
  kind: "builtin" | "custom";
  hidden: boolean;
}

export interface PanelOrganizerState {
  orientation: TileOrientation;
  customTiles: CustomFilterTile[];
  assignments: Record<string, string[]>;
  builtInOverrides: Record<string, string>;
  hiddenBuiltInIds: string[];
  deletedBuiltInIds: string[];
  categoryOrder: string[];
}

function createDefaultState(seedCustomTile = true): PanelOrganizerState {
  return {
    orientation: "grid-2",
    customTiles: seedCustomTile ? [{ id: "custom", label: "Custom" }] : [],
    assignments: {},
    builtInOverrides: {},
    hiddenBuiltInIds: [],
    deletedBuiltInIds: [],
    categoryOrder: [],
  };
}

const VALID_ORIENTATIONS: ReadonlySet<TileOrientation> = new Set([
  "grid-2",
  "grid-3",
  "list",
]);

function isValidOrientation(value: unknown): value is TileOrientation {
  return (
    typeof value === "string" &&
    VALID_ORIENTATIONS.has(value as TileOrientation)
  );
}

export function loadPanelOrganizerState(
  storageKey: string,
  options?: { seedCustomTile?: boolean }
): PanelOrganizerState {
  const seedCustomTile = options?.seedCustomTile ?? true;
  if (typeof window === "undefined" || typeof localStorage === "undefined") {
    return createDefaultState(seedCustomTile);
  }
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) {
      return createDefaultState(seedCustomTile);
    }
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") {
      return createDefaultState(seedCustomTile);
    }
    const record = parsed as Record<string, unknown>;
    const orientation: TileOrientation = isValidOrientation(record.orientation)
      ? record.orientation
      : "grid-2";

    const customTiles: CustomFilterTile[] = Array.isArray(record.customTiles)
      ? record.customTiles.filter(
          (item): item is CustomFilterTile =>
            Boolean(item) &&
            typeof item === "object" &&
            typeof (item as CustomFilterTile).id === "string" &&
            typeof (item as CustomFilterTile).label === "string" &&
            (item as CustomFilterTile).id.trim().length > 0 &&
            (item as CustomFilterTile).label.trim().length > 0
        )
      : [];

    const assignments: Record<string, string[]> = {};
    if (record.assignments && typeof record.assignments === "object") {
      for (const [itemId, tileIds] of Object.entries(
        record.assignments as Record<string, unknown>
      )) {
        if (Array.isArray(tileIds)) {
          const validIds = Array.from(
            new Set(
              tileIds.filter(
                (id): id is string => typeof id === "string" && id.length > 0
              )
            )
          );
          if (validIds.length > 0) {
            assignments[itemId] = validIds;
          }
        }
      }
    }

    const builtInOverrides: Record<string, string> = {};
    if (
      record.builtInOverrides &&
      typeof record.builtInOverrides === "object" &&
      !Array.isArray(record.builtInOverrides)
    ) {
      for (const [itemId, categoryId] of Object.entries(
        record.builtInOverrides as Record<string, unknown>
      )) {
        if (
          typeof itemId === "string" &&
          itemId.trim().length > 0 &&
          typeof categoryId === "string"
        ) {
          builtInOverrides[itemId] = categoryId;
        }
      }
    }

    const hiddenBuiltInIds: string[] = Array.isArray(record.hiddenBuiltInIds)
      ? Array.from(
          new Set(
            record.hiddenBuiltInIds.filter(
              (id): id is string =>
                typeof id === "string" && id.trim().length > 0
            )
          )
        )
      : [];

    const deletedBuiltInIds: string[] = Array.isArray(record.deletedBuiltInIds)
      ? Array.from(
          new Set(
            record.deletedBuiltInIds.filter(
              (id): id is string =>
                typeof id === "string" && id.trim().length > 0
            )
          )
        )
      : [];

    const categoryOrder: string[] = Array.isArray(record.categoryOrder)
      ? Array.from(
          new Set(
            record.categoryOrder.filter(
              (id): id is string =>
                typeof id === "string" && id.trim().length > 0
            )
          )
        )
      : [];

    return {
      orientation,
      customTiles,
      assignments,
      builtInOverrides,
      hiddenBuiltInIds,
      deletedBuiltInIds,
      categoryOrder,
    };
  } catch {
    return createDefaultState();
  }
}

export function savePanelOrganizerState(
  storageKey: string,
  state: PanelOrganizerState
): void {
  if (typeof window === "undefined" || typeof localStorage === "undefined") {
    return;
  }
  try {
    localStorage.setItem(storageKey, JSON.stringify(state));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function cycleTileOrientation(
  orientation: TileOrientation
): TileOrientation {
  if (orientation === "grid-2") return "grid-3";
  if (orientation === "grid-3") return "list";
  return "grid-2";
}

export function addCustomTile(
  state: PanelOrganizerState,
  label: string
): PanelOrganizerState {
  const trimmed = label.trim();
  if (!trimmed) return state;

  const lower = trimmed.toLowerCase();
  if (state.customTiles.some((t) => t.label.toLowerCase() === lower)) {
    return state;
  }

  const baseSlug =
    trimmed
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "tile";

  const existingIds = new Set(state.customTiles.map((t) => t.id));
  let id = baseSlug;
  let counter = 2;
  while (existingIds.has(id)) {
    id = `${baseSlug}-${counter++}`;
  }

  const existingOrder = state.categoryOrder ?? [];
  const tileKey = `tile:${id}`;
  const categoryOrder =
    existingOrder.length > 0 && !existingOrder.includes(tileKey)
      ? [...existingOrder, tileKey]
      : existingOrder;

  return {
    ...state,
    customTiles: [...state.customTiles, { id, label: trimmed }],
    categoryOrder,
  };
}

export function renameCustomTile(
  state: PanelOrganizerState,
  tileId: string,
  label: string
): PanelOrganizerState {
  const trimmed = label.trim();
  if (!trimmed) return state;

  const lower = trimmed.toLowerCase();
  if (
    state.customTiles.some(
      (t) => t.id !== tileId && t.label.toLowerCase() === lower
    )
  ) {
    return state;
  }

  let changed = false;
  const customTiles = state.customTiles.map((t) => {
    if (t.id === tileId && t.label !== trimmed) {
      changed = true;
      return { ...t, label: trimmed };
    }
    return t;
  });

  return changed ? { ...state, customTiles } : state;
}

export function deleteCustomTile(
  state: PanelOrganizerState,
  tileId: string
): PanelOrganizerState {
  const customTiles = state.customTiles.filter((t) => t.id !== tileId);
  const assignments: Record<string, string[]> = {};

  for (const [itemId, tileIds] of Object.entries(state.assignments)) {
    const filtered = tileIds.filter((id) => id !== tileId);
    if (filtered.length > 0) {
      assignments[itemId] = filtered;
    }
  }

  const tileKey = `tile:${tileId}`;
  const categoryOrder = (state.categoryOrder ?? []).filter(
    (key) => key !== tileKey
  );

  return {
    ...state,
    customTiles,
    assignments,
    categoryOrder,
  };
}

export function moveCustomTile(
  state: PanelOrganizerState,
  tileId: string,
  direction: "up" | "down"
): PanelOrganizerState {
  const index = state.customTiles.findIndex((t) => t.id === tileId);
  if (index === -1) return state;

  const targetIndex = direction === "up" ? index - 1 : index + 1;
  if (targetIndex < 0 || targetIndex >= state.customTiles.length) {
    return state;
  }

  const customTiles = [...state.customTiles];
  const [moved] = customTiles.splice(index, 1);
  customTiles.splice(targetIndex, 0, moved);

  return {
    ...state,
    customTiles,
  };
}

export function toggleItemTileAssignment(
  state: PanelOrganizerState,
  itemId: string,
  tileId: string
): PanelOrganizerState {
  const current = state.assignments[itemId] ?? [];
  const exists = current.includes(tileId);
  const nextIds = exists
    ? current.filter((id) => id !== tileId)
    : Array.from(new Set([...current, tileId]));

  const assignments = { ...state.assignments };
  if (nextIds.length > 0) {
    assignments[itemId] = nextIds;
  } else {
    delete assignments[itemId];
  }

  return {
    ...state,
    assignments,
  };
}

export function resolveItemBuiltInCategory(
  item: { id: string; category?: string },
  state: PanelOrganizerState
): string | undefined {
  const override = state.builtInOverrides?.[item.id];
  if (override === "") return undefined;
  return override ?? item.category;
}

export function moveItemToBuiltInCategory(
  state: PanelOrganizerState,
  itemId: string,
  builtInCategoryId: string
): PanelOrganizerState {
  if (!itemId) return state;
  if (state.builtInOverrides?.[itemId] === builtInCategoryId) return state;

  return {
    ...state,
    builtInOverrides: {
      ...state.builtInOverrides,
      [itemId]: builtInCategoryId,
    },
  };
}

export function itemMatchesFilter(
  item: { id: string; category?: string },
  filterId: string,
  organizerState: PanelOrganizerState
): boolean {
  if (filterId === "all") return true;
  if (filterId.startsWith("tile:")) {
    const tileId = filterId.slice("tile:".length);
    const assigned = organizerState.assignments[item.id];
    return Array.isArray(assigned) && assigned.includes(tileId);
  }
  return resolveItemBuiltInCategory(item, organizerState) === filterId;
}

export function resolveOrderedCategories(
  builtIn: BuiltInCategory[],
  state: PanelOrganizerState
): OrderedCategory[] {
  const hiddenSet = new Set(state.hiddenBuiltInIds ?? []);
  const deletedSet = new Set(state.deletedBuiltInIds ?? []);
  const byId = new Map<string, OrderedCategory>();
  const defaultKeys: string[] = [];

  for (const cat of builtIn) {
    if (deletedSet.has(cat.id)) continue;
    byId.set(cat.id, {
      id: cat.id,
      label: cat.label,
      kind: "builtin",
      hidden: hiddenSet.has(cat.id),
    });
    defaultKeys.push(cat.id);
  }

  for (const tile of state.customTiles) {
    const key = `tile:${tile.id}`;
    byId.set(key, {
      id: key,
      label: tile.label,
      kind: "custom",
      hidden: false,
    });
    defaultKeys.push(key);
  }

  const ordered: OrderedCategory[] = [];
  const seen = new Set<string>();

  for (const key of state.categoryOrder ?? []) {
    const item = byId.get(key);
    if (item && !seen.has(key)) {
      seen.add(key);
      ordered.push(item);
    }
  }

  for (const key of defaultKeys) {
    const item = byId.get(key);
    if (item && !seen.has(key)) {
      seen.add(key);
      ordered.push(item);
    }
  }

  return ordered;
}

export function toggleBuiltInVisibility(
  state: PanelOrganizerState,
  builtInId: string
): PanelOrganizerState {
  const current = state.hiddenBuiltInIds ?? [];
  const exists = current.includes(builtInId);
  const hiddenBuiltInIds = exists
    ? current.filter((id) => id !== builtInId)
    : [...current, builtInId];

  return {
    ...state,
    hiddenBuiltInIds,
  };
}

export function deleteBuiltInCategory(
  state: PanelOrganizerState,
  builtInId: string
): PanelOrganizerState {
  if (!builtInId) return state;
  const currentDeleted = state.deletedBuiltInIds ?? [];
  const deletedBuiltInIds = currentDeleted.includes(builtInId)
    ? currentDeleted
    : [...currentDeleted, builtInId];
  const hiddenBuiltInIds = (state.hiddenBuiltInIds ?? []).filter(
    (id) => id !== builtInId
  );
  const categoryOrder = (state.categoryOrder ?? []).filter(
    (key) => key !== builtInId
  );

  return {
    ...state,
    deletedBuiltInIds,
    hiddenBuiltInIds,
    categoryOrder,
  };
}

export function restoreBuiltInCategories(
  state: PanelOrganizerState
): PanelOrganizerState {
  if (
    (state.deletedBuiltInIds ?? []).length === 0 &&
    (state.hiddenBuiltInIds ?? []).length === 0
  ) {
    return state;
  }
  return {
    ...state,
    deletedBuiltInIds: [],
    hiddenBuiltInIds: [],
  };
}

export function moveCategoryInOrder(
  state: PanelOrganizerState,
  categoryKey: string,
  direction: "up" | "down",
  allKeys: string[]
): PanelOrganizerState {
  const allSet = new Set(allKeys);
  if (!allSet.has(categoryKey)) return state;

  const effectiveOrder: string[] = [];
  const seen = new Set<string>();

  for (const key of state.categoryOrder ?? []) {
    if (allSet.has(key) && !seen.has(key)) {
      seen.add(key);
      effectiveOrder.push(key);
    }
  }
  for (const key of allKeys) {
    if (!seen.has(key)) {
      seen.add(key);
      effectiveOrder.push(key);
    }
  }

  const index = effectiveOrder.indexOf(categoryKey);
  if (index === -1) return state;

  const targetIndex = direction === "up" ? index - 1 : index + 1;
  if (targetIndex < 0 || targetIndex >= effectiveOrder.length) {
    return state;
  }

  const nextOrder = [...effectiveOrder];
  const [moved] = nextOrder.splice(index, 1);
  nextOrder.splice(targetIndex, 0, moved);

  return {
    ...state,
    categoryOrder: nextOrder,
  };
}

export function assignAllItemsToTile(
  state: PanelOrganizerState,
  tileId: string,
  itemIds: string[]
): PanelOrganizerState {
  if (!tileId || itemIds.length === 0) return state;
  let changed = false;
  const assignments = { ...state.assignments };

  for (const itemId of itemIds) {
    const current = assignments[itemId] ?? [];
    if (!current.includes(tileId)) {
      assignments[itemId] = [...current, tileId];
      changed = true;
    }
  }

  return changed ? { ...state, assignments } : state;
}

export function clearTileAssignments(
  state: PanelOrganizerState,
  tileId: string
): PanelOrganizerState {
  if (!tileId) return state;
  let changed = false;
  const assignments: Record<string, string[]> = {};

  for (const [itemId, tileIds] of Object.entries(state.assignments)) {
    const filtered = tileIds.filter((id) => id !== tileId);
    if (filtered.length !== tileIds.length) {
      changed = true;
    }
    if (filtered.length > 0) {
      assignments[itemId] = filtered;
    }
  }

  return changed ? { ...state, assignments } : state;
}
