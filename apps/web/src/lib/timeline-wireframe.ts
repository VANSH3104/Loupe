import type {
  AspectRatio,
  StageSlot,
  TimelineClip,
  TimelineTrack,
} from "@/types/editor";

export interface TimelineWireframeNode {
  type: NonNullable<TimelineClip["type"]>;
  trackId: string;
  start: number;
  duration: number;
  name: string;
  color: string;
  isPlaceholder?: boolean;
  speed?: number;
  speedRamps?: TimelineClip["speedRamps"];
  cornerRadius?: number;
  transform?: TimelineClip["transform"];
  colorGrade?: TimelineClip["colorGrade"];
  motionTransition?: TimelineClip["motionTransition"];
  matte?: TimelineClip["matte"];
  effectConfig?: TimelineClip["effectConfig"];
  textOverlay?: TimelineClip["textOverlay"];
  captionStyleId?: string;
  codeConfig?: TimelineClip["codeConfig"];
  shaderConfig?: TimelineClip["shaderConfig"];
  sceneConfig?: TimelineClip["sceneConfig"];
  stagePresetId?: string;
  stagePresetName?: string;
  stageSlots?: StageSlot[];
}

export interface TimelineWireframeTemplate {
  id: string;
  name: string;
  aspectRatio: AspectRatio;
  duration: number;
  slotCount: number;
  overlayCount: number;
  createdAt: string;
  tracks: TimelineTrack[];
  nodes: TimelineWireframeNode[];
}

const STORAGE_KEY = "loupe_wireframe_templates_v1";
const listeners = new Set<() => void>();
let inMemoryFallback: TimelineWireframeTemplate[] = [];

function notifyListeners(): void {
  for (const cb of listeners) cb();
}

function readStorage(): TimelineWireframeTemplate[] {
  if (typeof localStorage === "undefined") return inMemoryFallback;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeStorage(list: TimelineWireframeTemplate[]): void {
  inMemoryFallback = list;
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    } catch {
      // ignore quota errors
    }
  }
  notifyListeners();
}

export function isPlaceholderMediaClip(clip: TimelineClip): boolean {
  const t = clip.type ?? "video";
  if (t !== "video" && t !== "image") return false;
  if (clip.id.startsWith("motion_") || (clip as any).motionPresetId) return false;
  if (clip.stageSlots && clip.stageSlots.length > 0) return false;
  return !clip.url && !clip.filePath;
}

function isAudioTrack(track: TimelineTrack): boolean {
  return track.type === "audio" || /^a\d+$/.test(track.id);
}

function stripStageSlotMedia(slots?: StageSlot[]): StageSlot[] | undefined {
  if (!slots || slots.length === 0) return undefined;
  return slots.map((slot) => {
    const cloned = structuredClone(slot);
    delete cloned.mediaId;
    delete cloned.mediaUrl;
    delete cloned.mediaName;
    return cloned;
  });
}

export function extractWireframeFromTimeline(
  clips: readonly TimelineClip[],
  tracks: readonly TimelineTrack[],
  aspectRatio: AspectRatio,
  name?: string
): TimelineWireframeTemplate {
  const nonAudioTracks = tracks
    .filter((t) => !isAudioTrack(t))
    .map((t) => ({ id: t.id, name: t.name, type: t.type }));

  let slotIndex = 0;
  let overlayCount = 0;
  let maxEnd = 0;

  const nodes: TimelineWireframeNode[] = [];
  const sortedClips = [...clips].sort((a, b) => a.start - b.start);

  for (const clip of sortedClips) {
    const clipType = clip.type ?? "video";
    if (clipType === "audio" || /^a\d+$/.test(clip.trackId)) continue;

    maxEnd = Math.max(maxEnd, clip.start + clip.duration);
    const isMediaSlot = clipType === "video" || clipType === "image";

    let nodeName = clip.name;
    if (isMediaSlot) {
      slotIndex += 1;
      nodeName = `Slot ${slotIndex} (${clipType === "image" ? "Image" : "Video"})`;
    } else {
      overlayCount += 1;
    }

    const node: TimelineWireframeNode = {
      type: clipType,
      trackId: clip.trackId,
      start: Number(clip.start.toFixed(3)),
      duration: Number(clip.duration.toFixed(3)),
      name: nodeName,
      color: clip.color,
      ...(isMediaSlot ? { isPlaceholder: true } : {}),
      ...(clip.speed !== undefined ? { speed: clip.speed } : {}),
      ...(clip.speedRamps ? { speedRamps: structuredClone(clip.speedRamps) } : {}),
      ...(clip.cornerRadius !== undefined ? { cornerRadius: clip.cornerRadius } : {}),
      ...(clip.transform ? { transform: structuredClone(clip.transform) } : {}),
      ...(clip.colorGrade ? { colorGrade: structuredClone(clip.colorGrade) } : {}),
      ...(clip.motionTransition ? { motionTransition: structuredClone(clip.motionTransition) } : {}),
      ...(clip.matte ? { matte: structuredClone(clip.matte) } : {}),
      ...(clip.effectConfig ? { effectConfig: structuredClone(clip.effectConfig) } : {}),
      ...(clip.textOverlay ? { textOverlay: structuredClone(clip.textOverlay) } : {}),
      ...(clip.captionStyleId ? { captionStyleId: clip.captionStyleId } : {}),
      ...(clip.codeConfig ? { codeConfig: structuredClone(clip.codeConfig) } : {}),
      ...(clip.shaderConfig ? { shaderConfig: structuredClone(clip.shaderConfig) } : {}),
      ...(clip.sceneConfig ? { sceneConfig: structuredClone(clip.sceneConfig) } : {}),
      ...(clip.stagePresetId ? { stagePresetId: clip.stagePresetId } : {}),
      ...(clip.stagePresetName ? { stagePresetName: clip.stagePresetName } : {}),
      ...(clip.stageSlots ? { stageSlots: stripStageSlotMedia(clip.stageSlots) } : {}),
    };

    nodes.push(node);
  }

  const existing = readStorage();
  const resolvedName =
    name?.trim() || `Template ${existing.length + 1}`;

  return {
    id: `tpl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name: resolvedName,
    aspectRatio,
    duration: Number(maxEnd.toFixed(2)),
    slotCount: slotIndex,
    overlayCount,
    createdAt: new Date().toISOString(),
    tracks: nonAudioTracks,
    nodes,
  };
}

export function instantiateWireframe(template: TimelineWireframeTemplate): {
  clips: TimelineClip[];
  tracks: TimelineTrack[];
  aspectRatio: AspectRatio;
} {
  const stamp = Date.now().toString(36);
  const clips: TimelineClip[] = template.nodes.map((node, idx) => {
    const id = `wf_${node.type}_${stamp}_${idx}_${Math.random().toString(36).slice(2, 5)}`;
    const clip: TimelineClip = {
      id,
      name: node.name,
      type: node.type,
      trackId: node.trackId,
      start: node.start,
      duration: node.duration,
      color: node.color,
      ...(node.speed !== undefined ? { speed: node.speed } : {}),
      ...(node.speedRamps ? { speedRamps: structuredClone(node.speedRamps) } : {}),
      ...(node.cornerRadius !== undefined ? { cornerRadius: node.cornerRadius } : {}),
      ...(node.transform ? { transform: structuredClone(node.transform) } : {}),
      ...(node.colorGrade ? { colorGrade: structuredClone(node.colorGrade) } : {}),
      ...(node.motionTransition ? { motionTransition: structuredClone(node.motionTransition) } : {}),
      ...(node.matte ? { matte: structuredClone(node.matte) } : {}),
      ...(node.effectConfig ? { effectConfig: structuredClone(node.effectConfig) } : {}),
      ...(node.textOverlay ? { textOverlay: structuredClone(node.textOverlay) } : {}),
      ...(node.captionStyleId ? { captionStyleId: node.captionStyleId } : {}),
      ...(node.codeConfig ? { codeConfig: structuredClone(node.codeConfig) } : {}),
      ...(node.shaderConfig ? { shaderConfig: structuredClone(node.shaderConfig) } : {}),
      ...(node.sceneConfig ? { sceneConfig: structuredClone(node.sceneConfig) } : {}),
      ...(node.stagePresetId ? { stagePresetId: node.stagePresetId } : {}),
      ...(node.stagePresetName ? { stagePresetName: node.stagePresetName } : {}),
      ...(node.stageSlots ? { stageSlots: structuredClone(node.stageSlots) } : {}),
    };
    return clip;
  });

  return {
    clips,
    tracks: structuredClone(template.tracks),
    aspectRatio: template.aspectRatio,
  };
}

export function listWireframeTemplates(): TimelineWireframeTemplate[] {
  return readStorage();
}

export function saveWireframeTemplate(
  template: TimelineWireframeTemplate
): TimelineWireframeTemplate {
  const existing = readStorage().filter((t) => t.id !== template.id);
  writeStorage([template, ...existing]);
  return template;
}

export function deleteWireframeTemplate(id: string): boolean {
  const existing = readStorage();
  const next = existing.filter((t) => t.id !== id);
  if (next.length === existing.length) return false;
  writeStorage(next);
  return true;
}

export function subscribeWireframeTemplates(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}
