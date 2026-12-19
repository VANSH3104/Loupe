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
  mergeManifestOnDisk,
  parseArtifactEnvelope,
  serializeStableJson,
  withManifestLock,
  type ArtifactStatus,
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

export async function writeLoupeFile(
  relPath: string,
  data: Uint8Array | Blob,
  targetOverride?: Partial<LoupeTarget>
): Promise<string | null> {
  if (isBrowserLoupeFsAvailable()) {
    try {
      const bodyBytes =
        data instanceof Uint8Array
          ? new Uint8Array(data)
          : new Uint8Array(await data.arrayBuffer());
      const res = await fetch(resolveBrowserLoupeFileUrl(relPath), {
        method: "PUT",
        body: bodyBytes.buffer,
      });
      if (!res.ok) return null;
      return relPath;
    } catch {
      return null;
    }
  }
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

export async function deleteLoupeCacheFile(
  relPath: string,
  targetOverride?: Partial<LoupeTarget>
): Promise<boolean> {
  if (isBrowserLoupeFsAvailable()) {
    try {
      const res = await fetch(resolveBrowserLoupeFileUrl(relPath), { method: "DELETE" });
      if (!res.ok) return false;
      const data = (await res.json()) as { deleted?: boolean };
      return Boolean(data?.deleted);
    } catch {
      return false;
    }
  }
  if (!isTauriRuntime()) return false;
  const target = getActiveLoupeTarget(targetOverride);
  if (!target) return false;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<boolean>("delete_loupe_cache_file", {
      projectId: target.projectId,
      customDir: target.customDir,
      relPath,
    });
  } catch (err) {
    console.warn(`[loupe-bundle-fs] deleteLoupeCacheFile(${relPath}) failed:`, err);
    return false;
  }
}

export async function deleteLoupeMediaFile(
  relPath: string,
  targetOverride?: Partial<LoupeTarget>
): Promise<boolean> {
  if (isBrowserLoupeFsAvailable()) {
    try {
      const res = await fetch(resolveBrowserLoupeFileUrl(relPath), { method: "DELETE" });
      if (!res.ok) return false;
      const data = (await res.json()) as { deleted?: boolean };
      return Boolean(data?.deleted);
    } catch {
      return false;
    }
  }
  if (!isTauriRuntime()) return false;
  const target = getActiveLoupeTarget(targetOverride);
  if (!target) return false;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<boolean>("delete_loupe_media_file", {
      projectId: target.projectId,
      customDir: target.customDir,
      relPath,
    });
  } catch (err) {
    console.warn(`[loupe-bundle-fs] deleteLoupeMediaFile(${relPath}) failed:`, err);
    return false;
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

export async function mergeLoupeManifest(
  patch: {
    assets?: Record<string, Partial<ManifestAssetEntry>>;
    artifacts?: Record<string, Partial<ManifestArtifactEntry>>;
    [extra: string]: unknown;
  },
  targetOverride?: Partial<LoupeTarget>
): Promise<SharedLoupeCacheManifest | null> {
  if (!isTauriRuntime()) return null;
  const target = getActiveLoupeTarget(targetOverride);
  if (!target) return null;
  const lockKey = `${target.customDir || ""}/${target.projectId}`;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    return await withManifestLock(lockKey, async () => {
      const mergedText = await invoke<string>("merge_loupe_manifest", {
        projectId: target.projectId,
        customDir: target.customDir,
        patchJson: JSON.stringify(patch),
      });
      return JSON.parse(mergedText) as SharedLoupeCacheManifest;
    });
  } catch (err) {
    console.warn("[loupe-bundle-fs] mergeLoupeManifest failed:", err);
    return mergeManifestOnDisk(
      {
        readText: (rel) => readLoupeText(rel, targetOverride),
        writeTextAtomic: (rel, content) => writeLoupeText(rel, content, targetOverride),
      },
      patch,
      lockKey
    );
  }
}

export async function updateCacheManifestEntry(
  assetId: string,
  patch: {
    name?: string;
    type?: string;
    jobs?: Partial<AssetCacheManifestEntry["jobs"]>;
    paths?: Partial<AssetCacheManifestEntry["paths"]>;
    artifacts?: Record<string, Partial<ManifestArtifactEntry>>;
  }
): Promise<void> {
  if (!assetId) return;
  const key = sanitizeBundleFilename(assetId, "asset");
  const target = getActiveLoupeTarget();
  const lockKey = target ? `${target.customDir || ""}/${target.projectId}` : "default";

  await withManifestLock(lockKey, async () => {
    const existingRaw = await readLoupeText("cache/manifest.json");
    let existingEntry: Partial<ManifestAssetEntry> = {};
    if (existingRaw) {
      try {
        const parsed = JSON.parse(existingRaw);
        if (parsed?.assets?.[key]) {
          existingEntry = parsed.assets[key];
        }
      } catch {
        // Ignore parse error on fresh/corrupt manifest
      }
    }

    const nextJobs = { ...(existingEntry.jobs ?? {}), ...(patch.jobs ?? {}) };
    const nextPaths = { ...(existingEntry.paths ?? {}), ...(patch.paths ?? {}) };
    const jobValues = Object.values(nextJobs);
    const hasRunning = jobValues.some((j) => j === "running" || j === "pending");

    const nextAssetPatch: Record<string, Partial<ManifestAssetEntry>> = {
      [key]: {
        id: assetId,
        ...(patch.name ? { name: patch.name } : {}),
        ...(patch.type ? { type: patch.type } : {}),
        status: hasRunning ? "preparing" : "ready",
        jobs: nextJobs as ManifestAssetEntry["jobs"],
        paths: nextPaths as ManifestAssetEntry["paths"],
        updatedAt: new Date().toISOString(),
      },
    };

    const manifestPatch: {
      assets: Record<string, Partial<ManifestAssetEntry>>;
      artifacts?: Record<string, Partial<ManifestArtifactEntry>>;
    } = {
      assets: nextAssetPatch,
    };
    if (patch.artifacts) {
      manifestPatch.artifacts = patch.artifacts;
    }

    if (isTauriRuntime() && target) {
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        await invoke<string>("merge_loupe_manifest", {
          projectId: target.projectId,
          customDir: target.customDir,
          patchJson: JSON.stringify(manifestPatch),
        });
        return;
      } catch {
        // Fallback to JS read-merge-write
      }
    }

    await mergeManifestOnDisk(
      {
        readText: (rel) => readLoupeText(rel),
        writeTextAtomic: (rel, content) => writeLoupeText(rel, content),
      },
      manifestPatch,
      `${lockKey}:fallback`
    );
  });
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
        const lower = name.toLowerCase();
        const type: "video" | "audio" | "image" | null = /\.(mp4|mov|webm|mkv|m4v)$/.test(lower)
          ? "video"
          : /\.(mp3|wav|m4a|aac|ogg|flac)$/.test(lower)
          ? "audio"
          : /\.(png|jpe?g|webp|gif)$/.test(lower)
          ? "image"
          : null;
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
      const lower = name.toLowerCase();
      const type: "video" | "audio" | "image" | null = /\.(mp4|mov|webm|mkv|m4v)$/.test(lower)
        ? "video"
        : /\.(mp3|wav|m4a|aac|ogg|flac)$/.test(lower)
        ? "audio"
        : /\.(png|jpe?g|webp|gif)$/.test(lower)
        ? "image"
        : null;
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
    void updateCacheManifestEntry(mediaKey, {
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
    });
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
    void updateCacheManifestEntry(mediaKey, {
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
    });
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
    void updateCacheManifestEntry(mediaKey, {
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
    });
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
  if (!isTauriRuntime()) return [];
  const target = getActiveLoupeTarget();
  if (!target) return [];
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const entries = await invoke<string[]>("list_loupe_dir", {
      projectId: target.projectId,
      customDir: target.customDir,
      relDir: "cache/transcripts",
    });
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
    void updateCacheManifestEntry(clipKey, {
      jobs: { matte: "done" },
      paths: { matte: relPath },
    });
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

export async function deleteMediaBundleArtifacts(
  mediaId: string,
  fileName?: string,
  targetOverride?: Partial<LoupeTarget>
): Promise<void> {
  const safeId = sanitizeBundleFilename(mediaId, "media");
  const cleanPaths = [
    `proxies/${safeId}.mp4`,
    `cache/mattes/${safeId}`,
    `cache/meta/${safeId}`,
    `cache/thumbnails/${safeId}`,
    `cache/waveforms/${safeId}.json`,
  ];
  if (fileName) {
    const safeName = sanitizeBundleFilename(fileName, safeId);
    cleanPaths.push(`cache/mattes/${safeName}`);
    cleanPaths.push(`media/${fileName}.license.json`);
    cleanPaths.push(`media/${safeId}-${safeName}.license.json`);
  }
  await Promise.all(
    cleanPaths.map((p) =>
      p.startsWith("media/")
        ? deleteLoupeMediaFile(p, targetOverride)
        : deleteLoupeCacheFile(p, targetOverride)
    )
  );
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

