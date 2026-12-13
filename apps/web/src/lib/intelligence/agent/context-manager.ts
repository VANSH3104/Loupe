import type { TimelineClip, TimelineTrack, AspectRatio } from "@/types/editor";
import type { AgentContextState, ModelMessage } from "./types";
import type { ResourceRegistry } from "../resource-registry";
import type { SkillRegistry } from "../skills/skill-registry";

export function buildShortIdMaps(clips: TimelineClip[]): {
  idToShort: Map<string, string>;
  shortToId: Map<string, string>;
} {
  const idToShort = new Map<string, string>();
  const shortToId = new Map<string, string>();
  clips.forEach((clip, idx) => {
    const shortId = `c${idx + 1}`;
    idToShort.set(clip.id, shortId);
    shortToId.set(shortId, clip.id);
  });
  return { idToShort, shortToId };
}

export function refreshShortIdMaps(state: AgentContextState): void {
  for (const clip of state.clips) {
    if (!state.idToShort.has(clip.id)) {
      const nextNum = state.idToShort.size + 1;
      const shortId = `c${nextNum}`;
      state.idToShort.set(clip.id, shortId);
      state.shortToId.set(shortId, clip.id);
    }
  }
}

/**
 * Resolves a clip reference from a short ID ("c1"), real ID, or fuzzy text ("the second clip", "intro").
 */
export function resolveClipId(
  ref: string | undefined,
  state: AgentContextState
): { clip: TimelineClip; shortId: string } | { error: string } {
  if (!ref || !ref.trim()) {
    if (state.selectedClipId) {
      const selected = state.clips.find((c) => c.id === state.selectedClipId);
      if (selected) {
        return { clip: selected, shortId: state.idToShort.get(selected.id) || selected.id };
      }
    }
    if (state.clips.length === 1) {
      const only = state.clips[0];
      return { clip: only, shortId: state.idToShort.get(only.id) || only.id };
    }
    const available = state.clips
      .slice(0, 8)
      .map((c) => `${state.idToShort.get(c.id) || c.id}("${c.name}")`)
      .join(", ");
    return {
      error: `Missing clipId. Available clips: ${available || "none (timeline is empty)"}.`,
    };
  }

  const trimmed = ref.trim();
  const realFromShort = state.shortToId.get(trimmed.toLowerCase()) || state.shortToId.get(trimmed);
  if (realFromShort) {
    const found = state.clips.find((c) => c.id === realFromShort);
    if (found) return { clip: found, shortId: state.idToShort.get(found.id) || found.id };
  }

  const exact = state.clips.find((c) => c.id === trimmed);
  if (exact) return { clip: exact, shortId: state.idToShort.get(exact.id) || exact.id };

  // Fuzzy ordinal / name resolution
  const lower = trimmed.toLowerCase();
  const ordinalMap: Record<string, number> = {
    first: 0,
    "1st": 0,
    second: 1,
    "2nd": 1,
    third: 2,
    "3rd": 2,
    fourth: 3,
    "4th": 3,
    last: state.clips.length - 1,
  };
  for (const [word, idx] of Object.entries(ordinalMap)) {
    if (lower.includes(word) && idx >= 0 && idx < state.clips.length) {
      const c = state.clips[idx];
      return { clip: c, shortId: state.idToShort.get(c.id) || c.id };
    }
  }

  const byName = state.clips.filter((c) => c.name.toLowerCase().includes(lower));
  if (byName.length === 1) {
    return { clip: byName[0], shortId: state.idToShort.get(byName[0].id) || byName[0].id };
  }

  const available = state.clips
    .slice(0, 8)
    .map((c) => `${state.idToShort.get(c.id) || c.id}("${c.name}")`)
    .join(", ");
  return {
    error: `Clip "${ref}" not found. Valid clip IDs: ${available || "none"}.`,
  };
}

export function isClipOrTrackLocked(clip: TimelineClip, state: AgentContextState): boolean {
  if ((clip as TimelineClip & { locked?: boolean }).locked) return true;
  const track = state.tracks.find((t) => t.id === clip.trackId);
  return Boolean(track?.locked);
}

export function formatCompactProjectSummary(state: AgentContextState): string {
  const totalDuration = state.clips.reduce((m, c) => Math.max(m, c.start + c.duration), 0);
  const selectedShort = state.selectedClipId
    ? state.idToShort.get(state.selectedClipId) || state.selectedClipId
    : "none";
  return [
    `Project: ${state.projectName || "Untitled"} (${state.aspectRatio})`,
    `Tracks: ${state.tracks.length}, Clips: ${state.clips.length}, TotalDuration: ${totalDuration.toFixed(2)}s`,
    `Playhead: ${state.currentTime.toFixed(2)}s, Selected: ${selectedShort}, TimelineVersion: v${state.timelineVersion}`,
  ].join(" | ");
}

/** Clip lines in the workspace summary before it points to the read tools. */
export const WORKSPACE_CLIP_LINE_CAP = 60;

export interface LibraryKindCount {
  kind: string;
  total: number;
  custom: number;
}

function quoteName(name: string, max = 48): string {
  const clean = name.replace(/\s+/g, " ").trim();
  return `"${clean.length > max ? `${clean.slice(0, max - 1)}…` : clean}"`;
}

/**
 * The project context sent with every agent run. Bounded by design: one line
 * per clip up to WORKSPACE_CLIP_LINE_CAP, then a pointer to the read tools.
 * Short IDs match the ones the tools accept.
 */
export function formatWorkspaceSummary(
  state: AgentContextState,
  library: readonly LibraryKindCount[] = []
): string {
  refreshShortIdMaps(state);
  const short = (id: string) => state.idToShort.get(id) || id;
  const duration = state.clips.reduce((m, c) => Math.max(m, c.start + c.duration), 0);
  const selectedIds =
    state.selectedClipIds && state.selectedClipIds.length > 0
      ? state.selectedClipIds
      : state.selectedClipId
        ? [state.selectedClipId]
        : [];
  const tracks = state.tracks
    .map((t) => {
      const flags = [t.locked && "locked", t.hidden && "hidden", t.muted && "muted"].filter(Boolean);
      return `${t.id}(${t.type}${flags.length ? `,${flags.join(",")}` : ""})`;
    })
    .join(", ");
  const cueCount = state.captionCues?.length ?? 0;
  const libraryLine = library.length
    ? library.map((k) => `${k.kind} ${k.total}${k.custom ? ` (${k.custom} custom)` : ""}`).join(", ")
    : "unavailable";

  const ordered = [...state.clips].sort((a, b) => a.start - b.start || a.trackId.localeCompare(b.trackId));
  const clipLines = ordered
    .slice(0, WORKSPACE_CLIP_LINE_CAP)
    .map(
      (c) =>
        `${short(c.id)} ${c.type || "video"} ${c.trackId} ${c.start.toFixed(2)}-${(c.start + c.duration).toFixed(2)} ${quoteName(c.name)}${isClipOrTrackLocked(c, state) ? " LOCKED" : ""}`
    );
  const hidden = ordered.length - clipLines.length;

  return [
    `Project: ${state.projectName || state.projectId || "Untitled"} (rev ${state.timelineVersion})`,
    `Aspect ratio: ${state.aspectRatio} | Duration: ${duration.toFixed(2)}s | Playhead: ${state.currentTime.toFixed(2)}s`,
    `Tracks: ${tracks || "none"}`,
    `Selected: ${selectedIds.length ? selectedIds.map(short).join(", ") : "none"}`,
    `Captions: ${cueCount} cue${cueCount === 1 ? "" : "s"}, style ${state.captionStyleId || "default"}`,
    `Library: ${libraryLine} (ids via search_resources / list_resources)`,
    `Clips (${ordered.length}), one per line as: id type track start-end "name"`,
    ...(clipLines.length ? clipLines : ["(timeline is empty)"]),
    ...(hidden > 0 ? [`+${hidden} more clips; use get_timeline (time range) or get_clip for them.`] : []),
  ].join("\n");
}

export function computeTimelineDiff(
  beforeClips: TimelineClip[],
  afterClips: TimelineClip[],
  state: AgentContextState
): string {
  refreshShortIdMaps(state);
  const beforeMap = new Map(beforeClips.map((c) => [c.id, c]));
  const afterMap = new Map(afterClips.map((c) => [c.id, c]));

  const added: string[] = [];
  const removed: string[] = [];
  const modified: string[] = [];

  for (const [id, c] of afterMap) {
    const shortId = state.idToShort.get(id) || id;
    const prev = beforeMap.get(id);
    if (!prev) {
      added.push(`+${shortId}(${c.type} "${c.name}" ${c.start.toFixed(2)}-${(c.start + c.duration).toFixed(2)}s)`);
    } else if (
      Math.abs(prev.start - c.start) > 0.005 ||
      Math.abs(prev.duration - c.duration) > 0.005 ||
      prev.trackId !== c.trackId ||
      prev.motionTransition !== c.motionTransition ||
      prev.colorGrade !== c.colorGrade ||
      prev.speed !== c.speed ||
      prev.textOverlay !== c.textOverlay ||
      prev.effectConfig !== c.effectConfig ||
      prev.name !== c.name ||
      prev.volume !== c.volume
    ) {
      modified.push(
        `~${shortId}(${c.start.toFixed(2)}-${(c.start + c.duration).toFixed(2)}s)`
      );
    }
  }

  for (const [id, c] of beforeMap) {
    if (!afterMap.has(id)) {
      const shortId = state.idToShort.get(id) || id;
      removed.push(`-${shortId}("${c.name}")`);
    }
  }

  if (added.length === 0 && removed.length === 0 && modified.length === 0) {
    return "Timeline diff: no clip changes.";
  }

  const totalAfter = afterClips.reduce((m, c) => Math.max(m, c.start + c.duration), 0);
  return `Timeline diff (v${state.timelineVersion}, ${afterClips.length} clips, ${totalAfter.toFixed(2)}s): ${[
    ...added,
    ...modified,
    ...removed,
  ].join(", ")}`;
}

/**
 * Compresses conversation history:
 * - Tool results older than `keepRecentToolSteps` are replaced with their first line.
 * - Images are kept only in the most recent `keepRecentImages` messages.
 */
export function compressMessages(
  messages: ModelMessage[],
  options: { keepRecentToolSteps?: number; keepRecentImages?: number } = {}
): ModelMessage[] {
  const keepRecentTools = options.keepRecentToolSteps ?? 6;
  const keepRecentImages = options.keepRecentImages ?? 2;

  const toolIndices: number[] = [];
  const imageIndices: number[] = [];
  messages.forEach((m, i) => {
    if (m.role === "tool") toolIndices.push(i);
    if (m.images && m.images.length > 0) imageIndices.push(i);
  });

  const toolCutoff =
    toolIndices.length > keepRecentTools
      ? toolIndices[toolIndices.length - keepRecentTools]
      : 0;
  const imageCutoff =
    imageIndices.length > keepRecentImages
      ? imageIndices[imageIndices.length - keepRecentImages]
      : 0;

  return messages.map((m, idx) => {
    let next = m;
    if (m.role === "tool" && idx < toolCutoff && m.content.length > 140) {
      const firstLine = m.content.split("\n")[0].slice(0, 140);
      next = { ...next, content: `${firstLine} [compressed]` };
    }
    if (m.images && m.images.length > 0 && idx < imageCutoff) {
      next = { ...next, images: undefined };
    }
    return next;
  });
}

export function createInitialAgentState(args: {
  projectId?: string;
  projectName?: string;
  aspectRatio: AspectRatio;
  currentTime: number;
  selectedClipId?: string | null;
  selectedClipIds?: string[];
  tracks: TimelineTrack[];
  clips: TimelineClip[];
  timelineVersion: number;
  registry: ResourceRegistry;
  skillRegistry: SkillRegistry;
  modelCapabilities?: AgentContextState["modelCapabilities"];
  captureFrame?: AgentContextState["captureFrame"];
  spawnSubagent?: AgentContextState["spawnSubagent"];
  depth?: number;
  captionCues?: AgentContextState["captionCues"];
  captionStyleId?: string;
}): AgentContextState {
  const clonedClips = args.clips.map((c) => ({ ...c }));
  const { idToShort, shortToId } = buildShortIdMaps(clonedClips);
  return {
    projectId: args.projectId,
    projectName: args.projectName,
    aspectRatio: args.aspectRatio,
    currentTime: args.currentTime,
    selectedClipId: args.selectedClipId,
    selectedClipIds: args.selectedClipIds,
    tracks: [...args.tracks],
    clips: clonedClips,
    initialClips: clonedClips.map((c) => ({ ...c })),
    timelineVersion: args.timelineVersion,
    registry: args.registry,
    skillRegistry: args.skillRegistry,
    idToShort,
    shortToId,
    appliedCommands: [],
    planSteps: [],
    subagentsSpawned: 0,
    depth: args.depth ?? 0,
    modelCapabilities: args.modelCapabilities,
    captureFrame: args.captureFrame,
    spawnSubagent: args.spawnSubagent,
    captionCues: args.captionCues,
    captionStyleId: args.captionStyleId,
  };
}
