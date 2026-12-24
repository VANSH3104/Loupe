import { describe, expect, it } from "vitest";
import {
  addCustomTile,
  assignAllItemsToTile,
  clearTileAssignments,
  cycleTextOrientation,
  deleteBuiltInCategory,
  deleteCustomTile,
  loadPanelOrganizerState,
  loadTextOrganizerState,
  moveCategoryInOrder,
  moveCustomTile,
  moveItemToBuiltInCategory,
  presetMatchesFilter,
  renameCustomTile,
  resolveItemBuiltInCategory,
  resolveOrderedCategories,
  restoreBuiltInCategories,
  savePanelOrganizerState,
  saveTextOrganizerState,
  toggleBuiltInVisibility,
  togglePresetTileAssignment,
  type BuiltInCategory,
  type TextOrganizerState,
} from "../text-panel-organizer";

function makeState(
  overrides: Partial<TextOrganizerState> = {}
): TextOrganizerState {
  return {
    orientation: "grid-2",
    customTiles: [],
    assignments: {},
    builtInOverrides: {},
    hiddenBuiltInIds: [],
    deletedBuiltInIds: [],
    categoryOrder: [],
    ...overrides,
  };
}

function makeDefaultLoadedState(
  overrides: Partial<TextOrganizerState> = {}
): TextOrganizerState {
  return makeState({
    customTiles: [{ id: "custom", label: "Custom" }],
    ...overrides,
  });
}

describe("text-panel-organizer", () => {
  it("cycles orientation through grid-2 -> grid-3 -> list -> grid-2", () => {
    expect(cycleTextOrientation("grid-2")).toBe("grid-3");
    expect(cycleTextOrientation("grid-3")).toBe("list");
    expect(cycleTextOrientation("list")).toBe("grid-2");
  });

  it("addCustomTile trims labels, rejects empty/duplicate labels, and generates stable unique IDs", () => {
    let state = makeState();

    state = addCustomTile(state, "   ");
    expect(state.customTiles).toHaveLength(0);

    state = addCustomTile(state, "  Social Hooks  ");
    expect(state.customTiles).toEqual([
      { id: "social-hooks", label: "Social Hooks" },
    ]);

    // Rejects duplicate case-insensitively
    const duplicate = addCustomTile(state, "social hooks");
    expect(duplicate).toBe(state);
    expect(duplicate.customTiles).toHaveLength(1);

    // Generates unique IDs when slugs collide (e.g. punctuation-only difference)
    state = addCustomTile(state, "Social-Hooks!");
    expect(state.customTiles).toHaveLength(2);
    expect(state.customTiles[1].id).toBe("social-hooks-2");
  });

  it("addCustomTile and deleteCustomTile keep categoryOrder in sync", () => {
    let state = makeState({
      categoryOrder: ["callout", "title"],
    });

    state = addCustomTile(state, "Hooks");
    expect(state.categoryOrder).toEqual(["callout", "title", "tile:hooks"]);

    state = deleteCustomTile(state, "hooks");
    expect(state.categoryOrder).toEqual(["callout", "title"]);
  });

  it("renameCustomTile updates label and rejects empty or duplicate names", () => {
    let state = makeState({
      customTiles: [
        { id: "hooks", label: "Hooks" },
        { id: "outros", label: "Outros" },
      ],
    });

    expect(renameCustomTile(state, "hooks", "   ")).toBe(state);
    expect(renameCustomTile(state, "hooks", "outros")).toBe(state);

    state = renameCustomTile(state, "hooks", "  Intros  ");
    expect(state.customTiles[0]).toEqual({ id: "hooks", label: "Intros" });
  });

  it("deleteCustomTile removes the tile and cleans up assignments entries", () => {
    const initial = makeState({
      orientation: "grid-3",
      customTiles: [
        { id: "hooks", label: "Hooks" },
        { id: "outros", label: "Outros" },
      ],
      assignments: {
        "preset-1": ["hooks", "outros"],
        "preset-2": ["hooks"],
      },
      categoryOrder: ["title", "tile:hooks", "tile:outros"],
    });

    const next = deleteCustomTile(initial, "hooks");
    expect(next.customTiles).toEqual([{ id: "outros", label: "Outros" }]);
    expect(next.assignments).toEqual({
      "preset-1": ["outros"],
    });
    expect(next.categoryOrder).toEqual(["title", "tile:outros"]);
  });

  it("togglePresetTileAssignment adds and removes tile IDs cleanly", () => {
    const initial = makeState({
      customTiles: [{ id: "hooks", label: "Hooks" }],
    });

    const added = togglePresetTileAssignment(initial, "preset-1", "hooks");
    expect(added.assignments["preset-1"]).toEqual(["hooks"]);

    const removed = togglePresetTileAssignment(added, "preset-1", "hooks");
    expect(removed.assignments["preset-1"]).toBeUndefined();
    expect(removed.assignments).toEqual({});
  });

  it("presetMatchesFilter handles built-in categories and custom tile IDs", () => {
    const state = makeState({
      customTiles: [{ id: "hooks", label: "Hooks" }],
      assignments: {
        "bold-title": ["hooks"],
      },
    });

    const boldTitle = { id: "bold-title", category: "title" };
    const lowerThird = { id: "news-bar", category: "lower-third" };
    const callout = { id: "arrow-note", category: "callout" };

    expect(presetMatchesFilter(boldTitle, "all", state)).toBe(true);
    expect(presetMatchesFilter(lowerThird, "all", state)).toBe(true);
    expect(presetMatchesFilter(boldTitle, "title", state)).toBe(true);
    expect(presetMatchesFilter(boldTitle, "lower-third", state)).toBe(false);
    expect(presetMatchesFilter(lowerThird, "lower-third", state)).toBe(true);
    expect(presetMatchesFilter(callout, "callout", state)).toBe(true);

    expect(presetMatchesFilter(boldTitle, "tile:hooks", state)).toBe(true);
    expect(presetMatchesFilter(lowerThird, "tile:hooks", state)).toBe(false);
    expect(presetMatchesFilter(boldTitle, "tile:missing", state)).toBe(false);
  });

  it("loadTextOrganizerState and saveTextOrganizerState handle SSR safely", () => {
    const state = loadTextOrganizerState();
    expect(state).toEqual(makeDefaultLoadedState());
    expect(() => saveTextOrganizerState(state)).not.toThrow();
  });

  it("moveCustomTile reorders tiles up and down and ignores out-of-bounds or missing IDs", () => {
    const initial = makeState({
      customTiles: [
        { id: "a", label: "A" },
        { id: "b", label: "B" },
        { id: "c", label: "C" },
      ],
    });

    expect(moveCustomTile(initial, "a", "up")).toBe(initial);
    expect(moveCustomTile(initial, "c", "down")).toBe(initial);
    expect(moveCustomTile(initial, "missing", "up")).toBe(initial);

    const movedUp = moveCustomTile(initial, "b", "up");
    expect(movedUp.customTiles.map((t) => t.id)).toEqual(["b", "a", "c"]);

    const movedDown = moveCustomTile(movedUp, "b", "down");
    expect(movedDown.customTiles.map((t) => t.id)).toEqual(["a", "b", "c"]);
  });

  it("resolveOrderedCategories merges built-in and custom categories using categoryOrder and appends unrecorded ones", () => {
    const builtIn: BuiltInCategory[] = [
      { id: "title", label: "Titles" },
      { id: "lower-third", label: "Lower thirds" },
      { id: "callout", label: "Callouts" },
    ];
    const state = makeState({
      customTiles: [
        { id: "hooks", label: "Hooks" },
        { id: "outros", label: "Outros" },
      ],
      hiddenBuiltInIds: ["lower-third"],
      categoryOrder: ["callout", "tile:hooks", "stale-key", "title"],
    });

    expect(resolveOrderedCategories(builtIn, state)).toEqual([
      { id: "callout", label: "Callouts", kind: "builtin", hidden: false },
      { id: "tile:hooks", label: "Hooks", kind: "custom", hidden: false },
      { id: "title", label: "Titles", kind: "builtin", hidden: false },
      {
        id: "lower-third",
        label: "Lower thirds",
        kind: "builtin",
        hidden: true,
      },
      { id: "tile:outros", label: "Outros", kind: "custom", hidden: false },
    ]);
  });

  it("toggleBuiltInVisibility toggles built-in IDs in hiddenBuiltInIds", () => {
    const initial = makeState();
    const hidden = toggleBuiltInVisibility(initial, "callout");
    expect(hidden.hiddenBuiltInIds).toEqual(["callout"]);

    const hiddenTwo = toggleBuiltInVisibility(hidden, "title");
    expect(hiddenTwo.hiddenBuiltInIds).toEqual(["callout", "title"]);

    const shown = toggleBuiltInVisibility(hiddenTwo, "callout");
    expect(shown.hiddenBuiltInIds).toEqual(["title"]);
  });

  it("deleteBuiltInCategory adds to deletedBuiltInIds, removes from hiddenBuiltInIds and categoryOrder, and resolveOrderedCategories excludes deleted built-ins", () => {
    const builtIn: BuiltInCategory[] = [
      { id: "title", label: "Titles" },
      { id: "lower-third", label: "Lower thirds" },
      { id: "callout", label: "Callouts" },
    ];
    const initial = makeState({
      customTiles: [{ id: "hooks", label: "Hooks" }],
      hiddenBuiltInIds: ["lower-third"],
      categoryOrder: ["callout", "lower-third", "tile:hooks", "title"],
    });

    const afterDelete = deleteBuiltInCategory(initial, "lower-third");
    expect(afterDelete.deletedBuiltInIds).toEqual(["lower-third"]);
    expect(afterDelete.hiddenBuiltInIds).toEqual([]);
    expect(afterDelete.categoryOrder).toEqual([
      "callout",
      "tile:hooks",
      "title",
    ]);

    expect(resolveOrderedCategories(builtIn, afterDelete)).toEqual([
      { id: "callout", label: "Callouts", kind: "builtin", hidden: false },
      { id: "tile:hooks", label: "Hooks", kind: "custom", hidden: false },
      { id: "title", label: "Titles", kind: "builtin", hidden: false },
    ]);

    const restored = restoreBuiltInCategories(afterDelete);
    expect(restored.deletedBuiltInIds).toEqual([]);
    expect(restored.hiddenBuiltInIds).toEqual([]);
    expect(resolveOrderedCategories(builtIn, restored)).toEqual([
      { id: "callout", label: "Callouts", kind: "builtin", hidden: false },
      { id: "tile:hooks", label: "Hooks", kind: "custom", hidden: false },
      { id: "title", label: "Titles", kind: "builtin", hidden: false },
      {
        id: "lower-third",
        label: "Lower thirds",
        kind: "builtin",
        hidden: false,
      },
    ]);
  });

  it("moveCategoryInOrder reorders built-in and custom categories and ignores invalid moves", () => {
    const allKeys = ["title", "lower-third", "callout", "tile:hooks"];
    const initial = makeState({
      customTiles: [{ id: "hooks", label: "Hooks" }],
    });

    expect(moveCategoryInOrder(initial, "title", "up", allKeys)).toBe(initial);
    expect(moveCategoryInOrder(initial, "tile:hooks", "down", allKeys)).toBe(
      initial
    );
    expect(moveCategoryInOrder(initial, "missing", "up", allKeys)).toBe(
      initial
    );

    const movedUp = moveCategoryInOrder(initial, "tile:hooks", "up", allKeys);
    expect(movedUp.categoryOrder).toEqual([
      "title",
      "lower-third",
      "tile:hooks",
      "callout",
    ]);

    const movedDown = moveCategoryInOrder(
      movedUp,
      "title",
      "down",
      movedUp.categoryOrder
    );
    expect(movedDown.categoryOrder).toEqual([
      "lower-third",
      "title",
      "tile:hooks",
      "callout",
    ]);
  });

  it("moveItemToBuiltInCategory supports unselecting an item from its built-in category", () => {
    const initial = makeState();
    const item = { id: "hero-title", category: "title" };
    expect(resolveItemBuiltInCategory(item, initial)).toBe("title");

    const unselected = moveItemToBuiltInCategory(initial, "hero-title", "");
    expect(resolveItemBuiltInCategory(item, unselected)).toBeUndefined();
    expect(presetMatchesFilter(item, "title", unselected)).toBe(false);
    expect(presetMatchesFilter(item, "all", unselected)).toBe(true);
  });

  it("assignAllItemsToTile assigns all provided items without duplicating existing assignments", () => {
    const initial = makeState({
      customTiles: [
        { id: "hooks", label: "Hooks" },
        { id: "outros", label: "Outros" },
      ],
      assignments: {
        "item-1": ["hooks"],
        "item-2": ["outros"],
      },
    });

    const next = assignAllItemsToTile(initial, "hooks", [
      "item-1",
      "item-2",
      "item-3",
    ]);
    expect(next.assignments).toEqual({
      "item-1": ["hooks"],
      "item-2": ["outros", "hooks"],
      "item-3": ["hooks"],
    });

    // Calling again with same items is a no-op
    expect(assignAllItemsToTile(next, "hooks", ["item-1", "item-2"])).toBe(
      next
    );
  });

  it("clearTileAssignments removes only the target tile from all item assignments", () => {
    const initial = makeState({
      customTiles: [
        { id: "hooks", label: "Hooks" },
        { id: "outros", label: "Outros" },
      ],
      assignments: {
        "item-1": ["hooks"],
        "item-2": ["outros", "hooks"],
      },
    });

    const next = clearTileAssignments(initial, "hooks");
    expect(next.assignments).toEqual({
      "item-2": ["outros"],
    });

    expect(clearTileAssignments(next, "hooks")).toBe(next);
  });

  it("resolveItemBuiltInCategory, moveItemToBuiltInCategory, and presetMatchesFilter respect builtInOverrides", () => {
    const boldTitle = { id: "bold-title", category: "title" };
    const initial = makeState();

    expect(resolveItemBuiltInCategory(boldTitle, initial)).toBe("title");

    const moved = moveItemToBuiltInCategory(initial, "bold-title", "callout");
    expect(moved.builtInOverrides).toEqual({ "bold-title": "callout" });
    expect(resolveItemBuiltInCategory(boldTitle, moved)).toBe("callout");
    expect(presetMatchesFilter(boldTitle, "callout", moved)).toBe(true);
    expect(presetMatchesFilter(boldTitle, "title", moved)).toBe(false);

    // Repeating the same override or passing empty IDs is a no-op
    expect(moveItemToBuiltInCategory(moved, "bold-title", "callout")).toBe(
      moved
    );
    expect(moveItemToBuiltInCategory(moved, "", "callout")).toBe(moved);
    const cleared = moveItemToBuiltInCategory(moved, "bold-title", "");
    expect(cleared.builtInOverrides["bold-title"]).toBe("");
    expect(moveItemToBuiltInCategory(cleared, "bold-title", "")).toBe(cleared);
  });

  it("loadPanelOrganizerState and savePanelOrganizerState handle SSR safely, isolate storage keys, and default missing new fields", () => {
    const key = "ai_editor_effects_panel_organizer";
    const state = loadPanelOrganizerState(key);
    expect(state).toEqual(makeDefaultLoadedState());
    expect(() => savePanelOrganizerState(key, state)).not.toThrow();

    const store = new Map<string, string>();
    const prevWindow = (globalThis as { window?: unknown }).window;
    const prevLocalStorage = (globalThis as { localStorage?: unknown })
      .localStorage;
    try {
      Object.defineProperty(globalThis, "window", {
        value: {},
        configurable: true,
      });
      Object.defineProperty(globalThis, "localStorage", {
        value: {
          getItem: (k: string) => store.get(k) ?? null,
          setItem: (k: string, v: string) => {
            store.set(k, v);
          },
        },
        configurable: true,
      });

      // Fresh localStorage seeds default "Custom" category
      expect(loadPanelOrganizerState("fresh_key")).toEqual(
        makeDefaultLoadedState()
      );

      // Invalid JSON falls back to default seeded state
      store.set("invalid_json_key", "{not-valid-json");
      expect(loadPanelOrganizerState("invalid_json_key")).toEqual(
        makeDefaultLoadedState()
      );

      // Explicit empty customTiles saved by user deleting it is respected
      const deletedCustomState = makeState({ customTiles: [] });
      savePanelOrganizerState("deleted_custom_key", deletedCustomState);
      expect(loadPanelOrganizerState("deleted_custom_key")).toEqual(
        deletedCustomState
      );

      const customState = makeState({
        orientation: "list",
        customTiles: [{ id: "favorites", label: "Favorites" }],
        assignments: { "fx-1": ["favorites"] },
        builtInOverrides: { "fx-1": "callout" },
        hiddenBuiltInIds: ["callout"],
        categoryOrder: ["tile:favorites", "title"],
      });
      savePanelOrganizerState(key, customState);
      expect(loadPanelOrganizerState(key)).toEqual(customState);
      expect(loadPanelOrganizerState("other_key")).toEqual(
        makeDefaultLoadedState()
      );

      // Legacy saved JSON without builtInOverrides / hiddenBuiltInIds / categoryOrder defaults safely
      store.set(
        "legacy_key",
        JSON.stringify({
          orientation: "grid-3",
          customTiles: [{ id: "legacy", label: "Legacy" }],
          assignments: {},
        })
      );
      expect(loadPanelOrganizerState("legacy_key")).toEqual(
        makeState({
          orientation: "grid-3",
          customTiles: [{ id: "legacy", label: "Legacy" }],
        })
      );
    } finally {
      Object.defineProperty(globalThis, "window", {
        value: prevWindow,
        configurable: true,
      });
      Object.defineProperty(globalThis, "localStorage", {
        value: prevLocalStorage,
        configurable: true,
      });
    }
  });
});
