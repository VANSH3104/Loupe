export * from "./types";
export { MatteTemporalProcessor } from "./temporal-processor";
export { MatteEdgeRefiner } from "./edge-refiner";
export { MatteCache, type CachedMatteEntry } from "./matte-cache";
export { MatteEditor } from "./matte-editor";
export { MatteRenderer } from "./matte-renderer";
export { AIMatteAssistant, type MatteAssistantResult } from "./ai-matte-assistant";
export {
  MatteRequestTracker,
  clearCanvasTransparent,
  resolveClipSourceTime,
  resolveTimelineTimeFromSourceTime,
  resolveClipSpeedAtTime,
  resolveMediaIdentity,
  type ClipTimeRemapInput,
  type PreviewSyncMode,
} from "./matte-sync";
