/**
 * Tauri `.loupe` Bundle Filesystem Bridge
 *
 * Persists media, proxies, cache artifacts (meta, waveforms, thumbnails, audio,
 * transcripts), look frames, and AI chat sessions directly into the active
 * `<project>.loupe/` folder on disk so the bundle is the single source of truth.
 */

import { getActiveProject, getCustomSaveDirectory, getSavedProjects } from "./project-store";
import {
  computeInputHash,
  createArtifactEnvelope,
  deriveWaveformFromPeaks,
  getDeterministicThumbnailPath,
  isSafeDeletableArtifactPath,
  MANIFEST_REL_PATH,
  parseArtifactEnvelope,
  parseManifestText,
  serializeStableJson,
  type ArtifactStatus,
  type ManifestPatch,
  type AssetCacheManifestEntry as ManifestAssetEntry,
  type LoupeCacheManifest as SharedLoupeCacheManifest,
  type ManifestArtifactEntry,
  type TimelineFrameReference,
} from "./loupe-cache-manifest";

export interface LoupeTarget {
  projectId: string;
  customDir?: string;
}

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && Boolean((window as any).__TAURI_INTERNALS__);
}

export function isBrowserLoupeFsAvailable(): boolean {
  return (
    typeof window !== "undefined" &&
    !isTauriRuntime() &&
    typeof window.location?.protocol === "string" &&
    window.location.protocol.startsWith("http")
  );
}

export function resolveBrowserLoupeFileUrl(relPath: string): string {
  const cleaned = relPath.replace(/^\/+/, "");
  return `/__loupe_fs/file?path=${encodeURIComponent(cleaned)}`;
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

export function inferExtensionFromMime(
  mimeType?: string,
  fallbackKind?: "video" | "audio" | "image"
): string {
  const mime = (mimeType || "").toLowerCase().split(";")[0].trim();
  if (mime === "video/quicktime") return "mov";
  if (mime === "video/webm") return "webm";
  if (mime === "video/x-matroska") return "mkv";
  if (mime === "video/mp4") return "mp4";
  if (mime === "audio/mpeg" || mime === "audio/mp3") return "mp3";
  if (mime === "audio/wav" || mime === "audio/wave" || mime === "audio/x-wav") return "wav";
  if (mime === "audio/mp4" || mime === "audio/aac" || mime === "audio/x-m4a") return "m4a";
  if (mime === "audio/ogg") return "ogg";
  if (mime === "audio/opus") return "opus";
  if (mime === "audio/flac") return "flac";
  if (mime === "image/png") return "png";
  if (mime === "image/webp") return "webp";
  if (mime === "image/gif") return "gif";
  if (mime === "image/svg+xml") return "svg";
  if (mime === "image/avif") return "avif";
  if (mime === "image/jpeg" || mime === "image/jpg") return "jpg";
  if (fallbackKind === "audio") return "mp3";
  if (fallbackKind === "image") return "png";
  return "mp4";
}

export function ensureMediaFilenameExtension(
  fileName: string,
  mimeType?: string,
  fallbackKind?: "video" | "audio" | "image"
): string {
  const cleaned = sanitizeBundleFilename(fileName, "media");
  if (/\.[a-z0-9]{2,5}$/i.test(cleaned)) return cleaned;
  const ext = inferExtensionFromMime(mimeType, fallbackKind);
  return `${cleaned}.${ext}`;
}

export function inferMediaTypeFromFilename(name: string): "video" | "audio" | "image" | null {
  const lower = (name || "").toLowerCase();
  if (/\.(mp4|mov|webm|mkv|m4v|ogv)$/.test(lower)) return "video";
  if (/\.(mp3|wav|m4a|aac|ogg|opus|flac)$/.test(lower)) return "audio";
  if (/\.(png|jpe?g|webp|gif|svg|avif|heic|bmp)$/.test(lower)) return "image";
  return null;
}

const TAURI_RAW_CHUNK_BYTES = 4 * 1024 * 1024;

export async function writeLoupeFile(
  relPath: string,
  data: Uint8Array | Blob,
  targetOverride?: Partial<LoupeTarget>
): Promise<string | null> {
  if (isBrowserLoupeFsAvailable()) {
    try {
      const res = await fetch(resolveBrowserLoupeFileUrl(relPath), {
        method: "PUT",
        body: data instanceof Uint8Array ? new Blob([new Uint8Array(data)]) : data,
      });
      if (!res.ok) {
        console.error(`[loupe-bundle-fs] writeLoupeFile(${relPath}) failed: HTTP ${res.status} ${await res.text()}`);
        return null;
      }
      return relPath;
    } catch (err) {
      console.error(`[loupe-bundle-fs] writeLoupeFile(${relPath}) failed:`, err);
      return null;
    }
  }
  if (!isTauriRuntime()) return null;
  const target = getActiveLoupeTarget(targetOverride);
  if (!target) return null;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const totalSize = data instanceof Uint8Array ? data.byteLength : data.size;
    let lastResult: string | null = null;

    if (totalSize === 0) {
      lastResult = await invoke<string>("write_loupe_file_raw", new Uint8Array(0), {
        headers: {
          "x-project-id": encodeURIComponent(target.projectId),
          "x-custom-dir": encodeURIComponent(target.customDir || ""),
          "x-rel-path": encodeURIComponent(relPath),
          "x-append": "0",
        },
      });
      return lastResult;
    }

    for (let offset = 0; offset < totalSize; offset += TAURI_RAW_CHUNK_BYTES) {
      const end = Math.min(totalSize, offset + TAURI_RAW_CHUNK_BYTES);
      const chunk =
        data instanceof Uint8Array
          ? data.subarray(offset, end)
          : new Uint8Array(await data.slice(offset, end).arrayBuffer());
      lastResult = await invoke<string>("write_loupe_file_raw", chunk, {
        headers: {
          "x-project-id": encodeURIComponent(target.projectId),
          "x-custom-dir": encodeURIComponent(target.customDir || ""),
          "x-rel-path": encodeURIComponent(relPath),
          "x-append": offset > 0 ? "1" : "0",
        },
      });
    }
    return lastResult;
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
  if (isBrowserLoupeFsAvailable()) {
    return writeLoupeFile(relPath, new TextEncoder().encode(content), targetOverride);
  }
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

export async function computeFastFileFingerprint(filePath: string): Promise<string | null> {
  if (!isTauriRuntime() || !filePath) return null;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<string>("compute_fast_file_fingerprint", { filePath });
  } catch {
    return null;
  }
}

async function deleteLoupePath(
  command: "delete_loupe_cache_file" | "delete_loupe_media_file",
  relPath: string,
  targetOverride?: Partial<LoupeTarget>
): Promise<boolean> {
  if (isBrowserLoupeFsAvailable()) {
    const res = await fetch(resolveBrowserLoupeFileUrl(relPath), { method: "DELETE" });
    if (!res.ok) throw new Error(`delete ${relPath} failed: HTTP ${res.status} ${await res.text()}`);
    const data = (await res.json()) as { deleted?: boolean };
    return Boolean(data?.deleted);
  }
  if (!isTauriRuntime()) return false;
  const target = getActiveLoupeTarget(targetOverride);
  if (!target) return false;
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<boolean>(command, {
    projectId: target.projectId,
    customDir: target.customDir,
    relPath,
  });
}

/** Deletes a file or directory under cache/ or proxies/. Resolves false when it did not exist. */
export function deleteLoupeCacheFile(relPath: string, targetOverride?: Partial<LoupeTarget>): Promise<boolean> {
  return deleteLoupePath("delete_loupe_cache_file", relPath, targetOverride);
}

/** Deletes a file under media/. Resolves false when it did not exist. */
export function deleteLoupeMediaFile(relPath: string, targetOverride?: Partial<LoupeTarget>): Promise<boolean> {
  return deleteLoupePath("delete_loupe_media_file", relPath, targetOverride);
}

/**
 * Reads a text file from the active bundle. Resolves null when the file does
 * not exist or no bundle backend is available; rejects on any other failure.
 */
export async function readLoupeText(
  relPath: string,
  targetOverride?: Partial<LoupeTarget>
): Promise<string | null> {
  if (isBrowserLoupeFsAvailable()) {
    const res = await fetch(resolveBrowserLoupeFileUrl(relPath), { cache: "no-store" });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`readLoupeText(${relPath}) failed: HTTP ${res.status}`);
    return res.text();
  }
  if (!isTauriRuntime()) return null;
  const target = getActiveLoupeTarget(targetOverride);
  if (!target) return null;
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<string | null>("read_loupe_text", {
    projectId: target.projectId,
    customDir: target.customDir,
    relPath,
  });
}

/**
 * Reads an image file from the active bundle as a base64 data URL so vision models
 * can inspect `.loupe/cache/attachments/`, `.loupe/look/`, or `.loupe/media/`.
 */
export async function readLoupeImageDataUrl(
  relPath: string,
  targetOverride?: Partial<LoupeTarget>
): Promise<{ dataUrl: string; mimeType: "image/jpeg" | "image/png" } | null> {
  const mimeType: "image/jpeg" | "image/png" = /\.png(\?|$)/i.test(relPath)
    ? "image/png"
    : "image/jpeg";

  const blobToDataUrl = (blob: Blob): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(reader.error || new Error("FileReader failed"));
      reader.readAsDataURL(blob);
    });

  if (isBrowserLoupeFsAvailable()) {
    const res = await fetch(resolveBrowserLoupeFileUrl(relPath), { cache: "no-store" });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`readLoupeImageDataUrl(${relPath}) failed: HTTP ${res.status}`);
    const blob = await res.blob();
    return { dataUrl: await blobToDataUrl(blob), mimeType };
  }

  if (isTauriRuntime()) {
    const bundleDir = await resolveActiveBundleDir(targetOverride);
    if (!bundleDir) return null;
    try {
      const { convertFileSrc } = await import("@tauri-apps/api/core");
      const normalizedRel = relPath.replace(/^\/+/, "");
      const url = convertFileSrc(`${bundleDir.replace(/\/+$/, "")}/${normalizedRel}`);
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) return null;
      const blob = await res.blob();
      return { dataUrl: await blobToDataUrl(blob), mimeType };
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Lists entry names in a bundle directory (empty when it does not exist).
 * Resolves null when no bundle backend is available.
 */
export async function listLoupeDir(
  relDir: string,
  targetOverride?: Partial<LoupeTarget>
): Promise<string[] | null> {
  if (isBrowserLoupeFsAvailable()) {
    const res = await fetch(`/__loupe_fs/list?dir=${encodeURIComponent(relDir)}`, { cache: "no-store" });
    if (!res.ok) throw new Error(`listLoupeDir(${relDir}) failed: HTTP ${res.status}`);
    return (await res.json()) as string[];
  }
  if (!isTauriRuntime()) return null;
  const target = getActiveLoupeTarget(targetOverride);
  if (!target) return null;
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<string[]>("list_loupe_dir", {
    projectId: target.projectId,
    customDir: target.customDir,
    relDir,
  });
}

/**
 * Absolute path of the active .loupe bundle: <customDir>/<projectId>.loupe in
 * Tauri, the Vite plugin's root in browser dev mode. Null when there is none.
 */
export async function resolveActiveBundleDir(targetOverride?: Partial<LoupeTarget>): Promise<string | null> {
  if (isBrowserLoupeFsAvailable()) {
    const res = await fetch("/__loupe_fs/info", { cache: "no-store" });
    if (!res.ok) throw new Error(`resolveActiveBundleDir failed: HTTP ${res.status}`);
    const info = (await res.json()) as { bundleDir?: string };
    return typeof info.bundleDir === "string" ? info.bundleDir : null;
  }
  if (!isTauriRuntime()) return null;
  const target = getActiveLoupeTarget(targetOverride);
  if (!target) return null;
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<string>("resolve_loupe_bundle_path", {
    projectId: target.projectId,
    customDir: target.customDir,
  });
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
  cacheAttachments: string[];
  agentChats: string[];
  contextFiles: string[];
  scratchFiles: string[];
  revisions: string[];
}

const SNAPSHOT_DIRS = {
  mediaFiles: "media",
  proxyFiles: "proxies",
  lookFiles: "look",
  cacheMeta: "cache/meta",
  cacheAudio: "cache/audio",
  cacheMattes: "cache/mattes",
  cacheWaveforms: "cache/waveforms",
  cacheThumbnails: "cache/thumbnails",
  cacheTranscripts: "cache/transcripts",
  cacheAttachments: "cache/attachments",
  agentChats: "agent/chats",
  contextFiles: ".context",
  scratchFiles: ".scratch",
  revisions: ".revs",
} as const;

/** Resolves null when no bundle backend is available; rejects on read failures. */
export async function readLoupeBundleFromDisk(
  targetOverride?: Partial<LoupeTarget>
): Promise<LoupeBundleDiskSnapshot | null> {
  if (isBrowserLoupeFsAvailable()) {
    const bundlePath = await resolveActiveBundleDir(targetOverride);
    if (!bundlePath) return null;
    const [projectJson, timelineTsx, timelineDts, agentsMd] = await Promise.all(
      ["project.json", "timeline.tsx", "timeline.d.ts", "AGENTS.md"].map((rel) => readLoupeText(rel, targetOverride))
    );
    const lists = await Promise.all(
      Object.values(SNAPSHOT_DIRS).map(async (dir) => (await listLoupeDir(dir, targetOverride)) ?? [])
    );
    const dirs = Object.fromEntries(Object.keys(SNAPSHOT_DIRS).map((k, i) => [k, lists[i]])) as Record<
      keyof typeof SNAPSHOT_DIRS,
      string[]
    >;
    return { bundlePath, projectJson, timelineTsx, timelineDts, agentsMd, ...dirs };
  }
  if (!isTauriRuntime()) return null;
  const target = getActiveLoupeTarget(targetOverride);
  if (!target) return null;
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<LoupeBundleDiskSnapshot>("read_loupe_bundle", {
    projectId: target.projectId,
    customDir: target.customDir,
  });
}

export type { ManifestAssetEntry as AssetCacheManifestEntry, SharedLoupeCacheManifest as LoupeCacheManifest };

/**
 * The one manifest write path. The backend (Tauri `merge_loupe_manifest`, or
 * the Vite plugin's POST /__loupe_fs/merge-manifest) re-reads, merges, derives
 * asset status and writes atomically under its own lock, so concurrent writers
 * in any process never clobber each other. Resolves null when no bundle
 * backend is available; rejects when the merge fails.
 */
export async function mergeLoupeManifest(
  patch: ManifestPatch,
  targetOverride?: Partial<LoupeTarget>
): Promise<SharedLoupeCacheManifest | null> {
  if (isBrowserLoupeFsAvailable()) {
    const res = await fetch("/__loupe_fs/merge-manifest", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    if (!res.ok) {
      throw new Error(`mergeLoupeManifest failed: HTTP ${res.status} ${await res.text()}`);
    }
    const recovered = res.headers.get("X-Loupe-Recovered-Corrupt");
    if (recovered) console.error(`[loupe-bundle-fs] corrupt cache/manifest.json was moved to ${recovered}`);
    return (await res.json()) as SharedLoupeCacheManifest;
  }
  if (!isTauriRuntime()) return null;
  const target = getActiveLoupeTarget(targetOverride);
  if (!target) return null;
  const { invoke } = await import("@tauri-apps/api/core");
  const mergedText = await invoke<string>("merge_loupe_manifest", {
    projectId: target.projectId,
    customDir: target.customDir,
    patchJson: JSON.stringify(patch),
  });
  return JSON.parse(mergedText) as SharedLoupeCacheManifest;
}

/** Logs a failed background manifest update with enough context to act on it. */
export function reportManifestError(context: string, err: unknown): void {
  console.error(`[loupe-bundle-fs] manifest update failed (${context}):`, err);
}

export function buildAssetManifestPatch(
  assetId: string,
  patch: {
    name?: string;
    type?: string;
    jobs?: Partial<ManifestAssetEntry["jobs"]>;
    paths?: Partial<ManifestAssetEntry["paths"]>;
    artifacts?: Record<string, Partial<ManifestArtifactEntry>>;
  },
  now: Date = new Date()
): ManifestPatch {
  const key = sanitizeBundleFilename(assetId, "asset");
  return {
    assets: {
      [key]: {
        id: assetId,
        ...(patch.name ? { name: patch.name } : {}),
        ...(patch.type ? { type: patch.type } : {}),
        // The backend deep-merges jobs/paths into the stored entry and derives status.
        jobs: (patch.jobs ?? {}) as ManifestAssetEntry["jobs"],
        paths: (patch.paths ?? {}) as ManifestAssetEntry["paths"],
        updatedAt: now.toISOString(),
      },
    },
    ...(patch.artifacts ? { artifacts: patch.artifacts } : {}),
  };
}

export async function updateCacheManifestEntry(
  assetId: string,
  patch: {
    name?: string;
    type?: string;
    jobs?: Partial<ManifestAssetEntry["jobs"]>;
    paths?: Partial<ManifestAssetEntry["paths"]>;
    artifacts?: Record<string, Partial<ManifestArtifactEntry>>;
  },
  targetOverride?: Partial<LoupeTarget>
): Promise<void> {
  if (!assetId) return;
  await mergeLoupeManifest(buildAssetManifestPatch(assetId, patch), targetOverride);
}

export interface LoupeMediaFileEntry {
  name: string;
  relPath: string;
  type: "video" | "audio" | "image";
}

/**
 * Lists media files present in the active project's `.loupe/media/` directory.
 */
export async function listLoupeMediaFiles(
  override?: Partial<LoupeTarget>
): Promise<LoupeMediaFileEntry[]> {
  if (isBrowserLoupeFsAvailable()) {
    try {
      const res = await fetch("/__loupe_fs/list?dir=media");
      if (!res.ok) return [];
      const entries = (await res.json()) as string[];
      const out: LoupeMediaFileEntry[] = [];
      for (const name of entries) {
        if (!name || name.startsWith(".") || name.includes(".tmp")) continue;
        const type = inferMediaTypeFromFilename(name);
        if (!type) continue;
        out.push({ name, relPath: `media/${name}`, type });
      }
      return out;
    } catch {
      return [];
    }
  }
  if (!isTauriRuntime()) return [];
  const target = getActiveLoupeTarget(override);
  if (!target) return [];
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const entries = await invoke<string[]>("list_loupe_dir", {
      projectId: target.projectId,
      customDir: target.customDir,
      relDir: "media",
    });
    const out: LoupeMediaFileEntry[] = [];
    for (const name of entries) {
      if (!name || name.startsWith(".") || name.includes(".tmp")) continue;
      const type = inferMediaTypeFromFilename(name);
      if (!type) continue;
      out.push({ name, relPath: `media/${name}`, type });
    }
    return out;
  } catch {
    return [];
  }
}

export async function persistMediaToLoupeBundle(
  mediaId: string,
  fileName: string,
  source: { filePath?: string; blob?: Blob | File }
): Promise<string | null> {
  const safeName = ensureMediaFilenameExtension(fileName, source.blob?.type);
  const relPath = `media/${safeName}`;
  const written = source.filePath
    ? await copyFileToLoupe(source.filePath, relPath)
    : source.blob
    ? await writeLoupeFile(relPath, source.blob)
    : null;
  if (written) {
    updateCacheManifestEntry(mediaId, {
      name: fileName,
      paths: { media: relPath },
    }).catch((err) => reportManifestError(mediaId, err));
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
    updateCacheManifestEntry(mediaId, {
      jobs: { meta: "done" },
      paths: { meta: relPath },
    }).catch((err) => reportManifestError(mediaId, err));
  }
  return written;
}

export async function persistPeaksToLoupe(
  mediaKey: string,
  peaks: number[],
  options?: { sourceHash?: string; pointsPerSecond?: number; origin?: string }
): Promise<string | null> {
  const safeKey = sanitizeBundleFilename(mediaKey, "audio");
  const relPath = `cache/peaks/${safeKey}.json`;
  const sourceHash = options?.sourceHash || "";
  const generatorVersion = "1.0.0";
  const pointsPerSecond = options?.pointsPerSecond ?? 10;
  const inputHash = computeInputHash({
    sourceHash,
    params: { pointsPerSecond },
    generatorVersion,
  });
  const existing = parseArtifactEnvelope(await readLoupeText(relPath));
  const envelope = createArtifactEnvelope(
    {
      kind: "peaks",
      id: `peaks:${mediaKey}`,
      source: { assetId: mediaKey, hash: sourceHash },
      generator: { name: "loupe-peaks", version: generatorVersion },
      origin: options?.origin || "app",
      status: "done",
      data: { peaks, pointsPerSecond },
    },
    existing as Record<string, unknown> | null
  );
  const written = await writeLoupeText(relPath, serializeStableJson(envelope));
  if (written) {
    const now = Date.now();
    updateCacheManifestEntry(mediaKey, {
      jobs: { peaks: "done" },
      paths: { peaks: relPath },
      artifacts: {
        [`peaks:${mediaKey}`]: {
          kind: "peaks",
          path: relPath,
          sourceId: mediaKey,
          dependsOn: [`audio:${mediaKey}`],
          inputHash,
          params: { pointsPerSecond },
          version: generatorVersion,
          status: "done",
          createdAt: envelope.createdAt,
          updatedAt: now,
          createdBy: options?.origin || "app",
        },
      },
    }).catch((err) => reportManifestError(mediaKey, err));
  }
  return written;
}

export async function persistWaveformToLoupe(
  mediaKey: string,
  peaks: number[],
  options?: { sourceHash?: string; targetBars?: number; origin?: string }
): Promise<string | null> {
  const safeKey = sanitizeBundleFilename(mediaKey, "audio");
  const relPath = `cache/waveforms/${safeKey}.json`;
  const sourceHash = options?.sourceHash || "";
  const generatorVersion = "1.0.0";
  const targetBars = options?.targetBars ?? 128;
  const derived = deriveWaveformFromPeaks(peaks, targetBars);
  const inputHash = computeInputHash({
    sourceHash,
    params: { targetBars },
    generatorVersion,
  });
  const existing = parseArtifactEnvelope(await readLoupeText(relPath));
  const envelope = createArtifactEnvelope(
    {
      kind: "waveform",
      id: `waveform:${mediaKey}`,
      source: { assetId: mediaKey, hash: sourceHash },
      generator: { name: "loupe-waveform", version: generatorVersion },
      origin: options?.origin || "app",
      status: "done",
      data: derived,
    },
    existing as Record<string, unknown> | null
  );
  const written = await writeLoupeText(relPath, serializeStableJson(envelope));
  if (written) {
    const now = Date.now();
    updateCacheManifestEntry(mediaKey, {
      jobs: { waveform: "done" },
      paths: { waveform: relPath },
      artifacts: {
        [`waveform:${mediaKey}`]: {
          kind: "waveform",
          path: relPath,
          sourceId: mediaKey,
          dependsOn: [`peaks:${mediaKey}`],
          inputHash,
          params: { targetBars },
          version: generatorVersion,
          status: "done",
          createdAt: envelope.createdAt,
          updatedAt: now,
          createdBy: options?.origin || "app",
        },
      },
    }).catch((err) => reportManifestError(mediaKey, err));
  }
  return written;
}

export async function persistTranscriptToLoupe(
  mediaKey: string,
  transcript: unknown,
  options?: { status?: ArtifactStatus; origin?: string; sourceHash?: string }
): Promise<string | null> {
  const safeKey = sanitizeBundleFilename(mediaKey, "media");
  const relPath = `cache/transcripts/${safeKey}.json`;
  const status: ArtifactStatus = options?.status ?? "done";
  const origin = options?.origin ?? "app";
  const sourceHash = options?.sourceHash ?? "";
  const generatorVersion = "1.0.0";
  const existing = parseArtifactEnvelope(await readLoupeText(relPath));
  const envelope = createArtifactEnvelope(
    {
      kind: "transcript",
      id: `transcript:${mediaKey}`,
      source: { assetId: mediaKey, hash: sourceHash },
      generator: { name: "loupe-whisper", version: generatorVersion },
      origin,
      status,
      data: transcript,
    },
    existing as Record<string, unknown> | null
  );
  const written = await writeLoupeText(relPath, serializeStableJson(envelope));
  if (written) {
    const now = Date.now();
    updateCacheManifestEntry(mediaKey, {
      jobs: { transcript: status },
      paths: { transcript: relPath },
      artifacts: {
        [`transcript:${mediaKey}`]: {
          kind: "transcript",
          path: relPath,
          sourceId: mediaKey,
          dependsOn: [`audio:${mediaKey}`],
          inputHash: computeInputHash({ sourceHash, generatorVersion }),
          version: generatorVersion,
          status,
          createdAt: envelope.createdAt,
          updatedAt: now,
          createdBy: origin,
        },
      },
    }).catch((err) => reportManifestError(mediaKey, err));
  }
  return written;
}

/** Reads what persistTranscriptToLoupe saved for mediaKey; null outside Tauri or when absent. */
export async function loadTranscriptFromLoupe(mediaKey: string): Promise<unknown | null> {
  const safeKey = sanitizeBundleFilename(mediaKey, "media");
  const flatPath = `cache/transcripts/${safeKey}.json`;
  const legacyPath = `cache/transcripts/${safeKey}/transcript.json`;
  const text = (await readLoupeText(flatPath)) || (await readLoupeText(legacyPath));
  if (!text) return null;
  try {
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === "object" && "schema" in parsed && "data" in parsed) {
      return parsed.status === "done" || !parsed.status ? parsed.data : null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export interface BundleTranscriptRecord {
  mediaKey: string;
  path: string;
  status: ArtifactStatus;
  origin: string;
  updatedAt: number;
  data: unknown;
}

/**
 * Lists and reads all transcripts present in `cache/transcripts/` (including those
 * authored by external CLI agents) so the UI reflects disk state.
 */
export async function listTranscriptsInLoupe(): Promise<BundleTranscriptRecord[]> {
  try {
    const entries = (await listLoupeDir("cache/transcripts")) ?? [];
    const results: BundleTranscriptRecord[] = [];
    for (const name of entries) {
      if (!name.endsWith(".json") || name.includes(".tmp")) continue;
      const relPath = `cache/transcripts/${name}`;
      const raw = await readLoupeText(relPath);
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw);
        const mediaKey = name.replace(/\.json$/, "");
        if (parsed && typeof parsed === "object" && "schema" in parsed && "data" in parsed) {
          results.push({
            mediaKey: parsed.source?.assetId || mediaKey,
            path: relPath,
            status: parsed.status || "done",
            origin: parsed.origin || "external",
            updatedAt: typeof parsed.updatedAt === "number" ? parsed.updatedAt : Date.now(),
            data: parsed.data,
          });
        } else {
          results.push({
            mediaKey,
            path: relPath,
            status: "done",
            origin: "external",
            updatedAt: Date.now(),
            data: parsed,
          });
        }
      } catch {
        // Skip invalid JSON
      }
    }
    return results;
  } catch {
    return [];
  }
}

/**
 * Resolves a deterministic `cache/thumbnails/` reference for a timeline frame,
 * reusing an existing file if present or generating it deterministically at the
 * same path if missing. Never writes timeline frames into `cache/attachments/`.
 */
export async function resolveTimelineFrameReference(
  assetId: string,
  sourceTimeMs: number,
  fallbackDataUrl?: string
): Promise<TimelineFrameReference> {
  const relPath = getDeterministicThumbnailPath(assetId, sourceTimeMs);
  if (isTauriRuntime()) {
    const target = getActiveLoupeTarget();
    const safeKey = sanitizeBundleFilename(assetId, "media");
    let exists = false;
    if (target) {
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        const dirEntries = await invoke<string[]>("list_loupe_dir", {
          projectId: target.projectId,
          customDir: target.customDir,
          relDir: `cache/thumbnails/${safeKey}`,
        });
        const expectedFile = relPath.split("/").pop() || "";
        exists = dirEntries.includes(expectedFile);
      } catch {
        exists = false;
      }
    }
    if (!exists && fallbackDataUrl && fallbackDataUrl.startsWith("data:")) {
      const base64 = fallbackDataUrl.split(",")[1];
      if (base64) {
        const binStr = atob(base64);
        const bytes = new Uint8Array(binStr.length);
        for (let i = 0; i < binStr.length; i++) {
          bytes[i] = binStr.charCodeAt(i);
        }
        await writeLoupeFile(relPath, bytes);
      }
    }
  }
  return {
    assetId,
    sourceTimeMs: Math.max(0, Math.round(sourceTimeMs)),
    path: relPath,
  };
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

export async function listLoupeMatteDirs(
  override?: Partial<LoupeTarget>
): Promise<string[] | null> {
  if (isBrowserLoupeFsAvailable()) {
    try {
      const res = await fetch("/__loupe_fs/list?dir=cache/mattes");
      if (!res.ok) return [];
      const entries = (await res.json()) as string[];
      return entries.filter((name) => Boolean(name) && !name.startsWith("."));
    } catch {
      return null;
    }
  }
  if (!isTauriRuntime()) return null;
  const target = getActiveLoupeTarget(override);
  if (!target) return null;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const entries = await invoke<string[]>("list_loupe_dir", {
      projectId: target.projectId,
      customDir: target.customDir,
      relDir: "cache/mattes",
    });
    return entries.filter((name) => Boolean(name) && !name.startsWith("."));
  } catch {
    return [];
  }
}

export async function persistSubjectMaskToLoupe(
  clipKey: string,
  maskCanvas: HTMLCanvasElement,
  timeSec = 0,
  frameIndex?: number,
  editSignature?: string
): Promise<string | null> {
  if (!isTauriRuntime() && !isBrowserLoupeFsAvailable()) return null;
  const safeKey = sanitizeBundleFilename(clipKey, "subject");
  const idx =
    typeof frameIndex === "number" && Number.isFinite(frameIndex)
      ? Math.max(0, Math.round(frameIndex))
      : null;
  const bucketMs = Math.round(Math.max(0, timeSec) * 4) * 250;
  const baseKey = idx !== null ? `${safeKey}@f${idx}` : `${safeKey}@${bucketMs}`;
  const dedupeKey = editSignature ? `${baseKey}:${editSignature}` : baseKey;
  if (savedMaskKeys.has(dedupeKey)) return null;
  savedMaskKeys.add(dedupeKey);
  const blob = await new Promise<Blob | null>((resolve) =>
    maskCanvas.toBlob((b) => resolve(b), "image/png")
  );
  if (!blob) return null;
  const relPath =
    idx !== null
      ? `cache/mattes/${safeKey}/frame-${String(idx).padStart(6, "0")}.png`
      : `cache/mattes/${safeKey}/mask-${bucketMs}ms.png`;
  const written = await writeLoupeFile(relPath, blob);
  if (written) {
    updateCacheManifestEntry(clipKey, {
      jobs: { matte: "done" },
      paths: { matte: relPath },
    }).catch((err) => reportManifestError(clipKey, err));
  }
  return written;
}

export async function generateLoupeProxy(
  mediaId: string,
  mediaRelPath: string,
  targetOverride?: Partial<LoupeTarget>
): Promise<string | null> {
  const safeKey = sanitizeBundleFilename(mediaId, "proxy");
  if (isBrowserLoupeFsAvailable()) {
    try {
      const res = await fetch(
        `/__loupe_fs/proxy?path=${encodeURIComponent(mediaRelPath)}&key=${encodeURIComponent(safeKey)}`,
        { method: "POST" }
      );
      if (!res.ok) return null;
      const data = (await res.json()) as { path?: string };
      return data?.path ?? null;
    } catch {
      return null;
    }
  }
  if (isTauriRuntime()) {
    try {
      const target = getActiveLoupeTarget(targetOverride);
      if (!target) return null;
      const { invoke } = await import("@tauri-apps/api/core");
      const proxyPath = await invoke<string>("generate_proxy_media", {
        filePath: mediaRelPath,
        targetHeight: 480,
      });
      if (!proxyPath) return null;
      return await copyFileToLoupe(proxyPath, `proxies/${safeKey}.mp4`, targetOverride);
    } catch {
      return null;
    }
  }
  return null;
}

export interface BundleCleanupResult {
  deleted: string[];
  failed: Array<{ path: string; error: string }>;
  prunedAssets: string[];
  prunedArtifacts: string[];
}

/**
 * Deletes a media item's derived files (fixed layout plus every path its
 * manifest entry and artifacts registered) and prunes it from the manifest so
 * no orphan entry points at files that are gone. Source media is never deleted.
 */
export async function deleteMediaBundleArtifacts(
  mediaId: string,
  fileName?: string,
  targetOverride?: Partial<LoupeTarget>
): Promise<BundleCleanupResult> {
  const safeId = sanitizeBundleFilename(mediaId, "media");
  const paths = new Set<string>([
    `proxies/${safeId}.mp4`,
    `cache/mattes/${safeId}`,
    `cache/meta/${safeId}`,
    `cache/thumbnails/${safeId}`,
    `cache/waveforms/${safeId}.json`,
    `cache/peaks/${safeId}.json`,
    `cache/transcripts/${safeId}.json`,
  ]);
  if (fileName) {
    const safeName = sanitizeBundleFilename(fileName, safeId);
    paths.add(`cache/mattes/${safeName}`);
    paths.add(`media/${fileName}.license.json`);
    paths.add(`media/${safeId}-${safeName}.license.json`);
  }

  const { manifest, corrupt } = parseManifestText(await readLoupeText(MANIFEST_REL_PATH, targetOverride));
  const sourceIds = new Set([mediaId, safeId]);
  const prunedArtifacts = corrupt
    ? []
    : Object.entries(manifest.artifacts ?? {})
        .filter(([, a]) => sourceIds.has(a.sourceId))
        .map(([id]) => id);
  for (const id of prunedArtifacts) {
    const artifactPath = manifest.artifacts?.[id]?.path;
    if (artifactPath && isSafeDeletableArtifactPath(artifactPath)) paths.add(artifactPath);
  }
  const entry = corrupt ? undefined : manifest.assets[safeId];
  for (const [kind, value] of Object.entries(entry?.paths ?? {})) {
    if (kind === "media") continue;
    for (const p of Array.isArray(value) ? value : [value]) {
      if (typeof p === "string" && isSafeDeletableArtifactPath(p)) paths.add(p);
    }
  }

  const result: BundleCleanupResult = { deleted: [], failed: [], prunedAssets: [], prunedArtifacts: [] };
  await Promise.all(
    [...paths].map(async (p) => {
      try {
        const removed = p.startsWith("media/")
          ? await deleteLoupeMediaFile(p, targetOverride)
          : await deleteLoupeCacheFile(p, targetOverride);
        if (removed) result.deleted.push(p);
      } catch (err) {
        result.failed.push({ path: p, error: err instanceof Error ? err.message : String(err) });
      }
    })
  );

  const merged = await mergeLoupeManifest(
    { remove: { assets: [safeId], artifacts: prunedArtifacts } },
    targetOverride
  );
  if (merged) {
    result.prunedAssets = entry ? [safeId] : [];
    result.prunedArtifacts = prunedArtifacts;
  }
  if (result.failed.length > 0) {
    console.error(`[loupe-bundle-fs] could not delete some artifacts of ${mediaId}:`, result.failed);
  }
  return result;
}

/**
 * Drops manifest entries whose files are gone (asset whose media file is
 * missing, artifact whose file is missing). Run when a bundle is opened so
 * entries left by crashes or external deletes do not linger.
 */
export async function reconcileLoupeManifest(
  targetOverride?: Partial<LoupeTarget>
): Promise<{ prunedAssets: string[]; prunedArtifacts: string[] } | null> {
  const raw = await readLoupeText(MANIFEST_REL_PATH, targetOverride);
  if (raw === null) return null;
  const { manifest, corrupt } = parseManifestText(raw);
  if (corrupt) throw new Error("cache/manifest.json is not valid JSON; not reconciling");

  const listings = new Map<string, Set<string> | null>();
  const exists = async (relPath: string): Promise<boolean> => {
    const norm = relPath.replace(/\\/g, "/").replace(/^\/+/, "");
    const slash = norm.lastIndexOf("/");
    const dir = slash >= 0 ? norm.slice(0, slash) : "";
    const name = norm.slice(slash + 1);
    if (!listings.has(dir)) {
      const entries = await listLoupeDir(dir || ".", targetOverride);
      listings.set(dir, entries ? new Set(entries) : null);
    }
    const set = listings.get(dir);
    // Without a listing backend nothing can be proven missing.
    return set === null || set === undefined ? true : set.has(name);
  };

  const prunedAssets: string[] = [];
  for (const [key, entry] of Object.entries(manifest.assets)) {
    const media = entry.paths?.media;
    if (typeof media === "string" && media && !(await exists(media))) prunedAssets.push(key);
  }
  const prunedSet = new Set(prunedAssets);
  const prunedArtifacts: string[] = [];
  for (const [id, artifact] of Object.entries(manifest.artifacts ?? {})) {
    if (prunedSet.has(artifact.sourceId)) continue; // removed with its asset
    if (artifact.path && !(await exists(artifact.path))) prunedArtifacts.push(id);
  }
  if (prunedAssets.length === 0 && prunedArtifacts.length === 0) return { prunedAssets, prunedArtifacts };
  await mergeLoupeManifest({ remove: { assets: prunedAssets, artifacts: prunedArtifacts } }, targetOverride);
  return { prunedAssets, prunedArtifacts };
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
    updateCacheManifestEntry(mediaKey, {
      jobs: { thumbnail: "done" },
      paths: { thumbnails: [relPath] },
    }).catch((err) => reportManifestError(mediaKey, err));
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

