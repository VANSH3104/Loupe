/**
 * Tauri `.loupe` Bundle Filesystem Bridge
 *
 * Persists media, proxies, cache artifacts (meta, waveforms, thumbnails, audio,
 * transcripts), look frames, and AI chat sessions directly into the active
 * `<project>.loupe/` folder on disk so the bundle is the single source of truth.
 */

import { getActiveProject, getCustomSaveDirectory, getSavedProjects } from "./project-store";

export interface LoupeTarget {
  projectId: string;
  customDir?: string;
}

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && Boolean((window as any).__TAURI_INTERNALS__);
}

export function getActiveLoupeTarget(override?: Partial<LoupeTarget>): LoupeTarget | null {
  if (typeof window === "undefined") return null;
  try {
    const active = getActiveProject();
    const projectId = override?.projectId || active?.id || "";
    if (!projectId) return null;

    let customDir = override?.customDir;
    if (!customDir) {
      const matched =
        active?.id === projectId
          ? active
          : getSavedProjects().find((p) => p.id === projectId);
      if (matched?.location) {
        customDir = matched.location.replace(/\/[^/]+$/, "");
      }
    }
    if (!customDir) {
      customDir = getCustomSaveDirectory();
    }
    return { projectId, customDir };
  } catch {
    return null;
  }
}

export function sanitizeBundleFilename(name: string, fallback = "asset"): string {
  const cleaned = (name || fallback).replace(/[/\\?%*:|"<>]/g, "_").trim();
  return cleaned || fallback;
}

export async function writeLoupeFile(
  relPath: string,
  data: Uint8Array | Blob,
  targetOverride?: Partial<LoupeTarget>
): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  const target = getActiveLoupeTarget(targetOverride);
  if (!target) return null;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const bytes =
      data instanceof Uint8Array
        ? Array.from(data)
        : Array.from(new Uint8Array(await data.arrayBuffer()));
    return await invoke<string>("write_loupe_file", {
      projectId: target.projectId,
      customDir: target.customDir,
      relPath,
      bytes,
    });
  } catch (err) {
    console.warn(`[loupe-bundle-fs] writeLoupeFile(${relPath}) failed:`, err);
    return null;
  }
}

export async function writeLoupeText(
  relPath: string,
  content: string,
  targetOverride?: Partial<LoupeTarget>
): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  const target = getActiveLoupeTarget(targetOverride);
  if (!target) return null;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<string>("write_loupe_text", {
      projectId: target.projectId,
      customDir: target.customDir,
      relPath,
      content,
    });
  } catch (err) {
    console.warn(`[loupe-bundle-fs] writeLoupeText(${relPath}) failed:`, err);
    return null;
  }
}

export async function copyFileToLoupe(
  sourcePath: string,
  relPath: string,
  targetOverride?: Partial<LoupeTarget>
): Promise<string | null> {
  if (!isTauriRuntime() || !sourcePath) return null;
  const target = getActiveLoupeTarget(targetOverride);
  if (!target) return null;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<string>("copy_file_to_loupe", {
      projectId: target.projectId,
      customDir: target.customDir,
      sourcePath,
      relPath,
    });
  } catch (err) {
    console.warn(`[loupe-bundle-fs] copyFileToLoupe(${relPath}) failed:`, err);
    return null;
  }
}

export async function readLoupeText(
  relPath: string,
  targetOverride?: Partial<LoupeTarget>
): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  const target = getActiveLoupeTarget(targetOverride);
  if (!target) return null;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<string | null>("read_loupe_text", {
      projectId: target.projectId,
      customDir: target.customDir,
      relPath,
    });
  } catch {
    return null;
  }
}

export interface LoupeBundleDiskSnapshot {
  bundlePath: string;
  projectJson: string | null;
  timelineTsx: string | null;
  timelineDts: string | null;
  agentsMd: string | null;
  mediaFiles: string[];
  proxyFiles: string[];
  lookFiles: string[];
  cacheMeta: string[];
  cacheAudio: string[];
  cacheMattes: string[];
  cacheWaveforms: string[];
  cacheThumbnails: string[];
  cacheTranscripts: string[];
  agentChats: string[];
  contextFiles: string[];
  scratchFiles: string[];
  revisions: string[];
}

export async function readLoupeBundleFromDisk(
  targetOverride?: Partial<LoupeTarget>
): Promise<LoupeBundleDiskSnapshot | null> {
  if (!isTauriRuntime()) return null;
  const target = getActiveLoupeTarget(targetOverride);
  if (!target) return null;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<LoupeBundleDiskSnapshot>("read_loupe_bundle", {
      projectId: target.projectId,
      customDir: target.customDir,
    });
  } catch {
    return null;
  }
}

export type CacheJobStatus = "pending" | "running" | "done" | "failed" | "n/a";

export interface AssetCacheManifestEntry {
  id: string;
  name?: string;
  type?: string;
  status: "preparing" | "ready" | "partial";
  jobs: {
    meta?: CacheJobStatus;
    thumbnail?: CacheJobStatus;
    proxy?: CacheJobStatus;
    audio?: CacheJobStatus;
    waveform?: CacheJobStatus;
    transcript?: CacheJobStatus;
    matte?: CacheJobStatus;
  };
  paths: {
    media?: string;
    meta?: string;
    thumbnails?: string[];
    proxy?: string;
    audio?: string;
    waveform?: string;
    transcript?: string;
    matte?: string;
  };
  updatedAt: string;
}

export interface LoupeCacheManifest {
  version: 1;
  assets: Record<string, AssetCacheManifestEntry>;
}

const inMemoryManifest: LoupeCacheManifest = { version: 1, assets: {} };

export async function updateCacheManifestEntry(
  assetId: string,
  patch: {
    name?: string;
    type?: string;
    jobs?: Partial<AssetCacheManifestEntry["jobs"]>;
    paths?: Partial<AssetCacheManifestEntry["paths"]>;
  }
): Promise<void> {
  if (!assetId) return;
  const key = sanitizeBundleFilename(assetId, "asset");
  const prev = inMemoryManifest.assets[key] ?? {
    id: assetId,
    status: "preparing",
    jobs: {},
    paths: {},
    updatedAt: new Date().toISOString(),
  };
  const nextJobs = { ...prev.jobs, ...(patch.jobs ?? {}) };
  const nextPaths = { ...prev.paths, ...(patch.paths ?? {}) };
  const jobValues = Object.values(nextJobs);
  const hasRunning = jobValues.some((j) => j === "running" || j === "pending");
  const nextEntry: AssetCacheManifestEntry = {
    ...prev,
    ...(patch.name ? { name: patch.name } : {}),
    ...(patch.type ? { type: patch.type } : {}),
    status: hasRunning ? "preparing" : "ready",
    jobs: nextJobs,
    paths: nextPaths,
    updatedAt: new Date().toISOString(),
  };
  inMemoryManifest.assets[key] = nextEntry;
  await writeLoupeText("cache/manifest.json", JSON.stringify(inMemoryManifest, null, 2));
}

export async function persistMediaToLoupeBundle(
  mediaId: string,
  fileName: string,
  source: { filePath?: string; blob?: Blob | File }
): Promise<string | null> {
  const safeName = sanitizeBundleFilename(fileName, mediaId);
  const relPath = `media/${mediaId}-${safeName}`;
  const written = source.filePath
    ? await copyFileToLoupe(source.filePath, relPath)
    : source.blob
    ? await writeLoupeFile(relPath, source.blob)
    : null;
  if (written) {
    void updateCacheManifestEntry(mediaId, {
      name: fileName,
      paths: { media: relPath },
    });
  }
  return written;
}

export async function persistProbeMetaToLoupe(
  mediaId: string,
  metadata: unknown
): Promise<string | null> {
  const relPath = `cache/meta/${sanitizeBundleFilename(mediaId, "media")}/probe.json`;
  const written = await writeLoupeText(relPath, JSON.stringify(metadata, null, 2));
  if (written) {
    void updateCacheManifestEntry(mediaId, {
      jobs: { meta: "done" },
      paths: { meta: relPath },
    });
  }
  return written;
}

export async function persistWaveformToLoupe(
  mediaKey: string,
  peaks: number[]
): Promise<string | null> {
  const relPath = `cache/waveforms/${sanitizeBundleFilename(mediaKey, "audio")}.json`;
  const written = await writeLoupeText(relPath, JSON.stringify({ peaks, updatedAt: Date.now() }));
  if (written) {
    void updateCacheManifestEntry(mediaKey, {
      jobs: { waveform: "done" },
      paths: { waveform: relPath },
    });
  }
  return written;
}

export async function persistTranscriptToLoupe(
  mediaKey: string,
  transcript: unknown
): Promise<string | null> {
  const relPath = `cache/transcripts/${sanitizeBundleFilename(mediaKey, "media")}/transcript.json`;
  const written = await writeLoupeText(relPath, JSON.stringify(transcript, null, 2));
  if (written) {
    void updateCacheManifestEntry(mediaKey, {
      jobs: { transcript: "done" },
      paths: { transcript: relPath },
    });
  }
  return written;
}

/** Reads what persistTranscriptToLoupe saved for mediaKey; null outside Tauri or when absent. */
export async function loadTranscriptFromLoupe(mediaKey: string): Promise<unknown | null> {
  const relPath = `cache/transcripts/${sanitizeBundleFilename(mediaKey, "media")}/transcript.json`;
  const text = await readLoupeText(relPath);
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export async function persistContextImageToLoupe(
  attachmentId: string,
  dataUrl: string
): Promise<string | null> {
  if (!dataUrl.startsWith("data:")) return null;
  const base64 = dataUrl.split(",")[1];
  if (!base64) return null;
  const binStr = atob(base64);
  const bytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i++) {
    bytes[i] = binStr.charCodeAt(i);
  }
  const safeId = sanitizeBundleFilename(attachmentId, "context");
  return writeLoupeFile(`.context/${safeId}.png`, bytes);
}

export async function persistLookFrameToLoupe(
  timeSec: number,
  dataUrl: string
): Promise<string | null> {
  if (!dataUrl.startsWith("data:")) return null;
  const base64 = dataUrl.split(",")[1];
  if (!base64) return null;
  const binStr = atob(base64);
  const bytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i++) {
    bytes[i] = binStr.charCodeAt(i);
  }
  const timeTag = timeSec.toFixed(3).replace(".", "_");
  return writeLoupeFile(`look/frame-${timeTag}.png`, bytes);
}

export async function persistChatSessionToLoupe(
  session: { id: string; [key: string]: unknown },
  projectId?: string
): Promise<string | null> {
  const safeId = sanitizeBundleFilename(session.id, "chat");
  return writeLoupeText(
    `agent/chats/${safeId}.json`,
    JSON.stringify(session, null, 2),
    projectId ? { projectId } : undefined
  );
}

const savedMaskKeys = new Set<string>();

export function clearPersistedSubjectMaskKeys(clipKey?: string): void {
  if (!clipKey) {
    savedMaskKeys.clear();
    return;
  }
  const safeKey = sanitizeBundleFilename(clipKey, "subject");
  for (const key of savedMaskKeys) {
    if (key.startsWith(`${safeKey}@`)) {
      savedMaskKeys.delete(key);
    }
  }
}

export async function persistSubjectMaskToLoupe(
  clipKey: string,
  maskCanvas: HTMLCanvasElement,
  timeSec = 0
): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  const safeKey = sanitizeBundleFilename(clipKey, "subject");
  const bucketMs = Math.round(Math.max(0, timeSec) * 4) * 250;
  const dedupeKey = `${safeKey}@${bucketMs}`;
  if (savedMaskKeys.has(dedupeKey)) return null;
  savedMaskKeys.add(dedupeKey);
  const blob = await new Promise<Blob | null>((resolve) =>
    maskCanvas.toBlob((b) => resolve(b), "image/png")
  );
  if (!blob) return null;
  const relPath = `cache/mattes/${safeKey}/mask-${bucketMs}ms.png`;
  const written = await writeLoupeFile(relPath, blob);
  if (written) {
    void updateCacheManifestEntry(clipKey, {
      jobs: { matte: "done" },
      paths: { matte: relPath },
    });
  }
  return written;
}

const savedFrameKeys = new Set<string>();
let frameExportCanvas: HTMLCanvasElement | null = null;

export function clearPersistedVideoFrameKeys(mediaKey?: string): void {
  if (!mediaKey) {
    savedFrameKeys.clear();
    return;
  }
  const safeKey = sanitizeBundleFilename(mediaKey, "media");
  for (const key of savedFrameKeys) {
    if (key.startsWith(`${safeKey}@`)) {
      savedFrameKeys.delete(key);
    }
  }
}

export async function persistVideoFrameToLoupe(
  mediaKey: string,
  bitmap: ImageBitmap,
  timeSec = 0
): Promise<string | null> {
  if (!isTauriRuntime() || typeof document === "undefined") return null;
  const safeKey = sanitizeBundleFilename(mediaKey, "media");
  const bucketMs = Math.round(Math.max(0, timeSec) * 4) * 250;
  const dedupeKey = `${safeKey}@${bucketMs}`;
  if (savedFrameKeys.has(dedupeKey)) return null;
  savedFrameKeys.add(dedupeKey);

  if (!frameExportCanvas) {
    frameExportCanvas = document.createElement("canvas");
  }
  const maxDim = 480;
  const scale = Math.min(1, maxDim / Math.max(1, bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  if (frameExportCanvas.width !== w || frameExportCanvas.height !== h) {
    frameExportCanvas.width = w;
    frameExportCanvas.height = h;
  }
  const ctx = frameExportCanvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(bitmap, 0, 0, w, h);

  const blob = await new Promise<Blob | null>((resolve) =>
    frameExportCanvas!.toBlob((b) => resolve(b), "image/jpeg", 0.85)
  );
  if (!blob) return null;

  const relPath = `cache/thumbnails/${safeKey}/frame-${bucketMs}ms.jpg`;
  const written = await writeLoupeFile(relPath, blob);
  if (written) {
    void updateCacheManifestEntry(mediaKey, {
      jobs: { thumbnail: "done" },
      paths: { thumbnails: [relPath] },
    });
  }
  return written;
}

export async function getTemplatesLibraryDir(): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<string>("get_templates_library_dir");
  } catch (err) {
    console.warn("[loupe-bundle-fs] getTemplatesLibraryDir failed:", err);
    return null;
  }
}

export function createTauriTemplateStorageAdapter(): import("./library/template-library").TemplateStorageAdapter {
  return {
    async readText(relPath: string): Promise<string | null> {
      if (!isTauriRuntime()) return null;
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        return await invoke<string | null>("read_template_library_text", { relPath });
      } catch {
        return null;
      }
    },
    async writeText(relPath: string, content: string): Promise<void> {
      if (!isTauriRuntime()) return;
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke<string>("write_template_library_text", { relPath, content });
    },
  };
}

