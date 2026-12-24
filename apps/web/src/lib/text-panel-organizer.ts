import {
  loadPanelOrganizerState,
  savePanelOrganizerState,
  type CustomFilterTile,
  type PanelOrganizerState,
  type TileOrientation,
} from "./panel-organizer";

export type TextTileOrientation = TileOrientation;
export type TextCustomTile = CustomFilterTile;
export type TextOrganizerState = PanelOrganizerState;

export const TEXT_ORGANIZER_STORAGE_KEY = "ai_editor_text_panel_organizer";

export function loadTextOrganizerState(): TextOrganizerState {
  return loadPanelOrganizerState(TEXT_ORGANIZER_STORAGE_KEY);
}

export function saveTextOrganizerState(state: TextOrganizerState): void {
  savePanelOrganizerState(TEXT_ORGANIZER_STORAGE_KEY, state);
}

export {
  addCustomTile,
  assignAllItemsToTile,
  clearTileAssignments,
  cycleTileOrientation,
  cycleTileOrientation as cycleTextOrientation,
  deleteBuiltInCategory,
  deleteCustomTile,
  itemMatchesFilter,
  itemMatchesFilter as presetMatchesFilter,
  loadPanelOrganizerState,
  moveCategoryInOrder,
  moveCustomTile,
  moveItemToBuiltInCategory,
  renameCustomTile,
  resolveItemBuiltInCategory,
  resolveOrderedCategories,
  restoreBuiltInCategories,
  savePanelOrganizerState,
  toggleBuiltInVisibility,
  toggleItemTileAssignment,
  toggleItemTileAssignment as togglePresetTileAssignment,
  type BuiltInCategory,
  type CustomFilterTile,
  type OrderedCategory,
  type PanelOrganizerState,
  type TileOrientation,
} from "./panel-organizer";
