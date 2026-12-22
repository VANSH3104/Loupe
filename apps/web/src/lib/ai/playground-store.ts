import { z } from "zod";

export type PlaygroundAgentMode = "interactive" | "auto";

export const PLAYGROUND_ASSET_TYPES = [
  "video-effect",
  "text-effect",
  "text-motion",
  "camera-motion",
  "color-grade",
  "caption-style",
  "transition",
  "template",
] as const;

export type PlaygroundAssetType = (typeof PLAYGROUND_ASSET_TYPES)[number];

export const PlaygroundParamFieldSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("slider"),
    key: z.string().min(1),
    label: z.string().min(1),
    defaultValue: z.number(),
    min: z.number(),
    max: z.number(),
    step: z.number().positive().optional(),
    unit: z.string().optional(),
  }),
  z.object({
    kind: z.literal("toggle"),
    key: z.string().min(1),
    label: z.string().min(1),
    defaultValue: z.boolean(),
  }),
  z.object({
    kind: z.literal("select"),
    key: z.string().min(1),
    label: z.string().min(1),
    defaultValue: z.string(),
    options: z.array(z.object({ label: z.string().min(1), value: z.string().min(1) })).min(1),
  }),
  z.object({
    kind: z.literal("number"),
    key: z.string().min(1),
    label: z.string().min(1),
    defaultValue: z.number(),
    min: z.number().optional(),
    max: z.number().optional(),
    step: z.number().positive().optional(),
    unit: z.string().optional(),
  }),
]);

export type PlaygroundParamField = z.infer<typeof PlaygroundParamFieldSchema>;

export interface PlaygroundPreviewState {
  frameDataUrl?: string;
  filterCss?: string;
  overlayText?: string;
  note?: string;
}

export interface PlaygroundDraftSnapshot {
  version: number;
  label: string;
  name: string;
  description: string;
  code?: string;
  parameters: Record<string, number | string | boolean>;
  previewState: PlaygroundPreviewState;
  savedAt: string;
}

export interface PlaygroundDraft {
  draftId: string;
  projectId: string;
  targetClipId: string | null;
  assetType: PlaygroundAssetType;
  assetId: string;
  name: string;
  description: string;
  code?: string;
  parameters: Record<string, number | string | boolean>;
  paramsSchema: PlaygroundParamField[];
  previewState: PlaygroundPreviewState;
  version: number;
  history: PlaygroundDraftSnapshot[];
  historyIndex: number;
  committed: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface OpenPlaygroundInput {
  projectId: string;
  targetClipId?: string | null;
  assetType: PlaygroundAssetType;
  assetId?: string;
  name: string;
  description?: string;
  code?: string;
  parameters?: Record<string, number | string | boolean>;
  paramsSchema?: PlaygroundParamField[];
  previewState?: PlaygroundPreviewState;
}

export interface UpdatePlaygroundPatch {
  name?: string;
  description?: string;
  code?: string;
  parameters?: Record<string, number | string | boolean>;
  previewState?: PlaygroundPreviewState;
  label?: string;
  skipHistory?: boolean;
}

const AGENT_MODE_KEY = "loupe_agent_mode_v1";

function readInitialMode(): PlaygroundAgentMode {
  if (typeof localStorage === "undefined") return "interactive";
  try {
    const raw = localStorage.getItem(AGENT_MODE_KEY);
    return raw === "auto" ? "auto" : "interactive";
  } catch {
    return "interactive";
  }
}

let activeMode: PlaygroundAgentMode = readInitialMode();
const modeListeners = new Set<(mode: PlaygroundAgentMode) => void>();

export function getAgentMode(): PlaygroundAgentMode {
  return activeMode;
}

export function setAgentMode(mode: PlaygroundAgentMode): void {
  if (activeMode === mode) return;
  activeMode = mode;
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(AGENT_MODE_KEY, mode);
    } catch {
      // ignore storage failures
    }
  }
  modeListeners.forEach((cb) => cb(activeMode));
}

export function subscribeAgentMode(cb: (mode: PlaygroundAgentMode) => void): () => void {
  modeListeners.add(cb);
  cb(activeMode);
  return () => {
    modeListeners.delete(cb);
  };
}

export function canCreateInCurrentMode(): boolean {
  return activeMode === "interactive";
}

function validateAndCoerceParameters(
  schema: PlaygroundParamField[],
  rawParams: Record<string, unknown>
): Record<string, number | string | boolean> {
  const result: Record<string, number | string | boolean> = {};
  const schemaMap = new Map(schema.map((f) => [f.key, f]));

  for (const field of schema) {
    result[field.key] = field.defaultValue;
  }

  for (const [key, val] of Object.entries(rawParams)) {
    const field = schemaMap.get(key);
    if (!field) {
      if (typeof val === "number" || typeof val === "string" || typeof val === "boolean") {
        result[key] = val;
      }
      continue;
    }
    if (field.kind === "slider" || field.kind === "number") {
      const num = typeof val === "number" ? val : Number(val);
      if (!Number.isNaN(num)) {
        let clamped = num;
        if (field.min !== undefined) clamped = Math.max(field.min, clamped);
        if (field.max !== undefined) clamped = Math.min(field.max, clamped);
        result[key] = clamped;
      }
    } else if (field.kind === "toggle") {
      result[key] = Boolean(val);
    } else if (field.kind === "select") {
      const str = String(val);
      if (field.options.some((o) => o.value === str)) {
        result[key] = str;
      }
    }
  }

  return result;
}

let draftSeq = 0;
let currentDraft: PlaygroundDraft | null = null;
let committingDraftId: string | null = null;
let disconnectTimer: ReturnType<typeof setTimeout> | null = null;

const draftListeners = new Set<(draft: PlaygroundDraft | null) => void>();
let cleanupHook: ((draftId: string) => void) | null = null;

export function setPlaygroundCleanupHook(hook: ((draftId: string) => void) | null): void {
  cleanupHook = hook;
}

function emitDraft(): void {
  draftListeners.forEach((cb) => cb(currentDraft));
}

export function getPlaygroundDraft(): PlaygroundDraft | null {
  return currentDraft;
}

export function subscribePlayground(cb: (draft: PlaygroundDraft | null) => void): () => void {
  draftListeners.add(cb);
  cb(currentDraft);
  return () => {
    draftListeners.delete(cb);
  };
}

export function openPlayground(
  input: OpenPlaygroundInput
): { ok: true; draft: PlaygroundDraft } | { ok: false; error: string } {
  if (!canCreateInCurrentMode()) {
    return {
      ok: false,
      error: "AI Playground and custom asset creation are disabled in Auto Mode.",
    };
  }
  if (!input.name.trim()) {
    return { ok: false, error: "Playground draft requires a non-empty name." };
  }

  if (disconnectTimer) {
    clearTimeout(disconnectTimer);
    disconnectTimer = null;
  }

  const now = new Date().toISOString();
  const schema = input.paramsSchema ?? [];
  const parameters = validateAndCoerceParameters(schema, input.parameters ?? {});
  const previewState: PlaygroundPreviewState = input.previewState ?? {};
  const draftId = `pg_${Date.now()}_${++draftSeq}`;
  const assetId = input.assetId?.trim() || `custom_${draftSeq}`;

  const initialSnapshot: PlaygroundDraftSnapshot = {
    version: 1,
    label: "Draft 1",
    name: input.name.trim(),
    description: input.description?.trim() ?? "",
    code: input.code,
    parameters,
    previewState,
    savedAt: now,
  };

  currentDraft = {
    draftId,
    projectId: input.projectId || "default_project",
    targetClipId: input.targetClipId ?? null,
    assetType: input.assetType,
    assetId,
    name: initialSnapshot.name,
    description: initialSnapshot.description,
    code: input.code,
    parameters,
    paramsSchema: schema,
    previewState,
    version: 1,
    history: [initialSnapshot],
    historyIndex: 0,
    committed: false,
    createdAt: now,
    updatedAt: now,
  };

  emitDraft();
  return { ok: true, draft: currentDraft };
}

export function updatePlaygroundDraft(
  draftId: string,
  patch: UpdatePlaygroundPatch
): { ok: true; draft: PlaygroundDraft } | { ok: false; error: string } {
  if (!currentDraft || currentDraft.draftId !== draftId) {
    return { ok: false, error: `Playground draft "${draftId}" not found.` };
  }
  if (currentDraft.committed) {
    return { ok: false, error: "Draft has already been committed." };
  }

  const nextParams = patch.parameters
    ? validateAndCoerceParameters(currentDraft.paramsSchema, {
        ...currentDraft.parameters,
        ...patch.parameters,
      })
    : currentDraft.parameters;

  const nextName = patch.name?.trim() || currentDraft.name;
  const nextDesc =
    patch.description !== undefined ? patch.description.trim() : currentDraft.description;
  const nextCode = patch.code !== undefined ? patch.code : currentDraft.code;
  const nextPreview: PlaygroundPreviewState = patch.previewState
    ? { ...currentDraft.previewState, ...patch.previewState }
    : currentDraft.previewState;

  const now = new Date().toISOString();
  if (patch.skipHistory) {
    currentDraft = {
      ...currentDraft,
      name: nextName,
      description: nextDesc,
      code: nextCode,
      parameters: nextParams,
      previewState: nextPreview,
      updatedAt: now,
    };
    emitDraft();
    return { ok: true, draft: currentDraft };
  }

  const baseHistory = currentDraft.history.slice(0, currentDraft.historyIndex + 1);
  const nextVersion = baseHistory.length + 1;

  const snapshot: PlaygroundDraftSnapshot = {
    version: nextVersion,
    label: patch.label || `Draft ${nextVersion}`,
    name: nextName,
    description: nextDesc,
    code: nextCode,
    parameters: nextParams,
    previewState: nextPreview,
    savedAt: now,
  };

  currentDraft = {
    ...currentDraft,
    name: nextName,
    description: nextDesc,
    code: nextCode,
    parameters: nextParams,
    previewState: nextPreview,
    version: nextVersion,
    history: [...baseHistory, snapshot],
    historyIndex: baseHistory.length,
    updatedAt: now,
  };

  emitDraft();
  return { ok: true, draft: currentDraft };
}

export function switchPlaygroundVersion(
  index: number
): { ok: true; draft: PlaygroundDraft } | { ok: false; error: string } {
  if (!currentDraft) return { ok: false, error: "No active Playground draft." };
  if (index < 0 || index >= currentDraft.history.length) {
    return { ok: false, error: `Invalid draft version index ${index}.` };
  }
  const snap = currentDraft.history[index];
  currentDraft = {
    ...currentDraft,
    name: snap.name,
    description: snap.description,
    code: snap.code,
    parameters: { ...snap.parameters },
    previewState: { ...snap.previewState },
    version: snap.version,
    historyIndex: index,
    updatedAt: new Date().toISOString(),
  };
  emitDraft();
  return { ok: true, draft: currentDraft };
}

export function undoPlaygroundDraft() {
  if (!currentDraft) return { ok: false as const, error: "No active Playground draft." };
  if (currentDraft.historyIndex <= 0) {
    return { ok: false as const, error: "Already at earliest draft." };
  }
  return switchPlaygroundVersion(currentDraft.historyIndex - 1);
}

export function redoPlaygroundDraft() {
  if (!currentDraft) return { ok: false as const, error: "No active Playground draft." };
  if (currentDraft.historyIndex >= currentDraft.history.length - 1) {
    return { ok: false as const, error: "Already at latest draft." };
  }
  return switchPlaygroundVersion(currentDraft.historyIndex + 1);
}

export async function commitPlaygroundDraft(
  draftId: string,
  commitFn: (draft: PlaygroundDraft) => Promise<{ ok: boolean; error?: string }> | { ok: boolean; error?: string }
): Promise<{ ok: boolean; error?: string }> {
  if (!currentDraft || currentDraft.draftId !== draftId) {
    return { ok: false, error: `Playground draft "${draftId}" not found.` };
  }
  if (currentDraft.committed || committingDraftId === draftId) {
    return { ok: false, error: "Draft has already been committed." };
  }

  committingDraftId = draftId;
  const snapshot = currentDraft;
  try {
    const res = await commitFn(snapshot);
    if (!res.ok) {
      return { ok: false, error: res.error || "Commit failed." };
    }
    if (currentDraft?.draftId === draftId) {
      currentDraft = { ...currentDraft, committed: true };
      const idToClean = draftId;
      currentDraft = null;
      cleanupHook?.(idToClean);
      emitDraft();
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Commit failed.",
    };
  } finally {
    if (committingDraftId === draftId) committingDraftId = null;
  }
}

export function discardPlaygroundDraft(draftId?: string): boolean {
  if (!currentDraft) return false;
  if (draftId && currentDraft.draftId !== draftId) return false;
  if (disconnectTimer) {
    clearTimeout(disconnectTimer);
    disconnectTimer = null;
  }
  const removedId = currentDraft.draftId;
  currentDraft = null;
  cleanupHook?.(removedId);
  emitDraft();
  return true;
}

export function handlePlaygroundBridgeDisconnect(graceMs = 15000): void {
  if (!currentDraft || currentDraft.committed) return;
  if (disconnectTimer) clearTimeout(disconnectTimer);
  disconnectTimer = setTimeout(() => {
    disconnectTimer = null;
    if (currentDraft && !currentDraft.committed) {
      discardPlaygroundDraft(currentDraft.draftId);
    }
  }, graceMs);
}

export function handlePlaygroundBridgeReconnect(): void {
  if (disconnectTimer) {
    clearTimeout(disconnectTimer);
    disconnectTimer = null;
  }
}

export function resetPlaygroundStoreForTests(): void {
  if (disconnectTimer) {
    clearTimeout(disconnectTimer);
    disconnectTimer = null;
  }
  currentDraft = null;
  committingDraftId = null;
  activeMode = "interactive";
  cleanupHook = null;
  emitDraft();
  modeListeners.forEach((cb) => cb(activeMode));
}
