/**
 * Shared `.loupe/cache/manifest.json` & artifact JSON envelope utilities.
 *
 * Pure TypeScript so both the Tauri frontend (`loupe-bundle-fs.ts`) and
 * Node/Vitest tests can share the exact same merge, envelope, and sync logic.
 */

export const ENVELOPE_SCHEMA_VERSION = 1;
export const MANIFEST_SCHEMA_VERSION = 2;

export type ArtifactKind =
  | "meta"
  | "proxy"
  | "thumbnail"
  | "audio"
  | "peaks"
  | "waveform"
  | "transcript"
  | "matte"
  | "card"
  | "attachment"
  | "look";

export type ArtifactStatus = "pending" | "running" | "done" | "failed";

export interface ArtifactEnvelope<T = unknown> {
  schema: number;
  kind: ArtifactKind;
  id: string;
  source: {
    assetId: string;
    hash: string;
  };
  generator: {
    name: string;
    version: string;
  };
  origin: string;
  status: ArtifactStatus;
  createdAt: number;
  updatedAt: number;
  data: T;
  [extra: string]: unknown;
}

export interface ManifestArtifactEntry {
  kind: ArtifactKind;
  path: string;
  sourceId: string;
  dependsOn: string[];
  inputHash: string;
  params?: Record<string, unknown>;
  version: string;
  status: ArtifactStatus;
  createdAt: number;
  updatedAt: number;
  createdBy: string;
  [extra: string]: unknown;
}

export interface AssetCacheManifestEntry {
  id: string;
  name?: string;
  type?: string;
  status: "preparing" | "ready" | "error";
  jobs: Record<string, ArtifactStatus | undefined>;
  paths: {
    media?: string;
    meta?: string;
    thumbnails?: string[];
    proxy?: string;
    audio?: string;
    peaks?: string;
    waveform?: string;
    transcript?: string;
    matte?: string;
    [extra: string]: unknown;
  };
  updatedAt: string;
  [extra: string]: unknown;
}

export interface LoupeCacheManifest {
  version: number;
  schema?: number;
  assets: Record<string, AssetCacheManifestEntry>;
  artifacts?: Record<string, ManifestArtifactEntry>;
  [extra: string]: unknown;
}

export interface ManifestIoAdapter {
  readText: (relPath: string) => Promise<string | null>;
  writeTextAtomic: (relPath: string, content: string) => Promise<string | null>;
  fileExists?: (relPath: string) => Promise<boolean>;
  deleteCacheFile?: (relPath: string) => Promise<boolean>;
}

const ENVELOPE_KEY_ORDER = [
  "schema",
  "kind",
  "id",
  "source",
  "generator",
  "origin",
  "status",
  "createdAt",
  "updatedAt",
  "data",
] as const;

/**
 * Serializes JSON with deterministic key ordering and 2-space indentation,
 * preserving any unknown extra keys in alphabetical order after known keys.
 */
export function serializeStableJson(
  value: unknown,
  preferredOrder: readonly string[] = ENVELOPE_KEY_ORDER
): string {
  const sortValue = (v: unknown, isRoot: boolean): unknown => {
    if (Array.isArray(v)) {
      return v.map((item) => sortValue(item, false));
    }
    if (v && typeof v === "object") {
      const obj = v as Record<string, unknown>;
      const out: Record<string, unknown> = {};
      const allKeys = Object.keys(obj);
      const ordered = isRoot
        ? [
            ...preferredOrder.filter((k) => k in obj),
            ...allKeys.filter((k) => !(preferredOrder as readonly string[]).includes(k)).sort(),
          ]
        : [...allKeys].sort();
      for (const k of ordered) {
        if (obj[k] !== undefined) {
          out[k] = sortValue(obj[k], false);
        }
      }
      return out;
    }
    return v;
  };

  return `${JSON.stringify(sortValue(value, true), null, 2)}\n`;
}

/**
 * Builds or updates a common artifact JSON envelope while preserving any
 * unknown extra fields from an existing envelope on disk.
 */
export function createArtifactEnvelope<T>(
  input: {
    kind: ArtifactKind;
    id: string;
    source: { assetId: string; hash: string };
    generator: { name: string; version: string };
    origin: string;
    status: ArtifactStatus;
    data: T;
    createdAt?: number;
    updatedAt?: number;
  },
  existing?: Record<string, unknown> | null
): ArtifactEnvelope<T> {
  const now = Date.now();
  const base: Record<string, unknown> = existing ? { ...existing } : {};
  const existingCreatedAt =
    typeof base.createdAt === "number" ? base.createdAt : undefined;

  return {
    ...base,
    schema: ENVELOPE_SCHEMA_VERSION,
    kind: input.kind,
    id: input.id,
    source: {
      assetId: input.source.assetId,
      hash: input.source.hash,
    },
    generator: {
      name: input.generator.name,
      version: input.generator.version,
    },
    origin: input.origin,
    status: input.status,
    createdAt: input.createdAt ?? existingCreatedAt ?? now,
    updatedAt: input.updatedAt ?? now,
    data: input.data,
  };
}

export function parseArtifactEnvelope<T = unknown>(
  raw: string | null | undefined
): ArtifactEnvelope<T> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    return parsed as ArtifactEnvelope<T>;
  } catch {
    return null;
  }
}

const lockQueues = new Map<string, Promise<void>>();

/**
 * Serializes async operations sharing the same lock key so concurrent
 * writers never clobber each other's read-modify-write cycle.
 */
export async function withManifestLock<T>(
  lockKey: string,
  fn: () => Promise<T>
): Promise<T> {
  const prev = lockQueues.get(lockKey) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = prev.then(() => current);
  lockQueues.set(lockKey, chained);
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (lockQueues.get(lockKey) === chained) {
      lockQueues.delete(lockKey);
    }
  }
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v);
}

export function deepMergePreservingUnknown(
  base: Record<string, unknown>,
  patch: Record<string, unknown>
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    if (isPlainObject(out[k]) && isPlainObject(v)) {
      out[k] = deepMergePreservingUnknown(
        out[k] as Record<string, unknown>,
        v
      );
    } else {
      out[k] = v;
    }
  }
  return out;
}

/**
 * Re-reads `cache/manifest.json` from disk under an async mutex, merges the
 * incoming patch while preserving unknown fields, and writes atomically.
 */
export async function mergeManifestOnDisk(
  io: ManifestIoAdapter,
  patch: {
    assets?: Record<string, Partial<AssetCacheManifestEntry>>;
    artifacts?: Record<string, Partial<ManifestArtifactEntry>>;
    [extra: string]: unknown;
  },
  lockKey = "default"
): Promise<LoupeCacheManifest> {
  return withManifestLock(lockKey, async () => {
    const raw = await io.readText("cache/manifest.json");
    let current: LoupeCacheManifest = {
      version: 1,
      schema: MANIFEST_SCHEMA_VERSION,
      assets: {},
      artifacts: {},
    };
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (isPlainObject(parsed)) {
          current = {
            ...parsed,
            version: typeof parsed.version === "number" ? parsed.version : 1,
            schema:
              typeof parsed.schema === "number"
                ? parsed.schema
                : MANIFEST_SCHEMA_VERSION,
            assets: isPlainObject(parsed.assets)
              ? (parsed.assets as Record<string, AssetCacheManifestEntry>)
              : {},
            artifacts: isPlainObject(parsed.artifacts)
              ? (parsed.artifacts as Record<string, ManifestArtifactEntry>)
              : {},
          };
        }
      } catch {
        // Fallback to fresh manifest if disk file was empty or corrupt
      }
    }

    const merged = deepMergePreservingUnknown(
      current as Record<string, unknown>,
      patch as Record<string, unknown>
    ) as LoupeCacheManifest;

    await io.writeTextAtomic(
      "cache/manifest.json",
      serializeStableJson(merged, ["version", "schema", "assets", "artifacts"])
    );
    return merged;
  });
}

/**
 * Dependency graph:
 * - audio -> peaks -> waveform
 * - audio -> transcript (transcript does NOT depend on waveform)
 */
export const ARTIFACT_DEPENDENCY_PARENTS: Partial<Record<ArtifactKind, readonly ArtifactKind[]>> = {
  peaks: ["audio"],
  waveform: ["peaks"],
  transcript: ["audio"],
};

function fnv1a64Hex(bytes: Uint8Array, seed = 0xcbf29ce484222325n): string {
  let hash = seed;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  for (let i = 0; i < bytes.length; i++) {
    hash ^= BigInt(bytes[i]);
    hash = (hash * prime) & mask;
  }
  return hash.toString(16).padStart(16, "0");
}

/**
 * Computes a fast source fingerprint from size, mtimeMs, and head/tail bytes
 * (never reading/hashing the full file).
 */
export function computeFastSourceHash(input: {
  size: number;
  mtimeMs: number;
  headBytes: Uint8Array;
  tailBytes?: Uint8Array;
}): string {
  const enc = new TextEncoder();
  const tail = input.tailBytes ?? new Uint8Array(0);
  const header = enc.encode(`${input.size}:${Math.trunc(input.mtimeMs)}:`);
  const combined = new Uint8Array(header.length + input.headBytes.length + tail.length);
  combined.set(header, 0);
  combined.set(input.headBytes, header.length);
  combined.set(tail, header.length + input.headBytes.length);
  const h1 = fnv1a64Hex(combined, 0xcbf29ce484222325n);
  const h2 = fnv1a64Hex(combined, 0x84222325cbf29ce4n);
  return `${input.size}:${Math.trunc(input.mtimeMs)}:${h1}${h2}`;
}

/**
 * Computes the artifact inputHash from sourceHash + params + generatorVersion.
 */
export function computeInputHash(input: {
  sourceHash: string;
  params?: Record<string, unknown>;
  generatorVersion: string;
}): string {
  const canonicalParams = serializeStableJson(input.params ?? {}, []);
  const enc = new TextEncoder();
  const payload = enc.encode(`${input.sourceHash}|${input.generatorVersion}|${canonicalParams}`);
  const h1 = fnv1a64Hex(payload, 0xcbf29ce484222325n);
  const h2 = fnv1a64Hex(payload, 0x84222325cbf29ce4n);
  return `${h1}${h2}`;
}

export async function shouldSkipArtifact(
  io: ManifestIoAdapter,
  artifactId: string,
  expectedInputHash: string
): Promise<boolean> {
  const raw = await io.readText("cache/manifest.json");
  if (!raw) return false;
  try {
    const parsed = JSON.parse(raw) as LoupeCacheManifest;
    const entry = parsed.artifacts?.[artifactId];
    if (!entry) return false;
    if (entry.status !== "done") return false;
    if (entry.inputHash !== expectedInputHash) return false;
    if (!entry.path) return false;
    if (io.fileExists) {
      return await io.fileExists(entry.path);
    }
    const text = await io.readText(entry.path);
    return text !== null;
  } catch {
    return false;
  }
}

export async function registerArtifactInManifest(
  io: ManifestIoAdapter,
  entry: Omit<ManifestArtifactEntry, "createdAt" | "updatedAt"> & {
    createdAt?: number;
    updatedAt?: number;
  },
  lockKey = "default"
): Promise<LoupeCacheManifest> {
  const artifactId = `${entry.kind}:${entry.sourceId}`;
  const now = Date.now();
  return mergeManifestOnDisk(
    io,
    {
      artifacts: {
        [artifactId]: {
          ...entry,
          createdAt: entry.createdAt ?? now,
          updatedAt: entry.updatedAt ?? now,
        },
      },
    },
    lockKey
  );
}

/**
 * Cleanup guard: only manifest-registered artifacts under `cache/` (excluding
 * `cache/attachments/` and `cache/manifest.json`) or `proxies/` may be deleted.
 * Never deletes source `media/` or user `cache/attachments/`.
 */
export function isSafeDeletableArtifactPath(relPath: string): boolean {
  const normalized = relPath.trim().replace(/\\/g, "/").replace(/^\/+/, "");
  if (!normalized) return false;
  if (normalized.startsWith("media/")) return false;
  if (normalized.startsWith("cache/attachments/")) return false;
  if (normalized === "cache/manifest.json") return false;
  return normalized.startsWith("cache/") || normalized.startsWith("proxies/");
}

/**
 * Invalidates an artifact (or all artifacts for a sourceId) and its transitive
 * dependents according to `dependsOn` and `ARTIFACT_DEPENDENCY_PARENTS`.
 * Deletes only safe manifest-registered files under `cache/` or `proxies/`.
 */
export async function invalidateArtifactsAndCleanup(
  io: ManifestIoAdapter,
  target: { artifactId?: string; sourceId?: string },
  lockKey = "default"
): Promise<{ invalidatedIds: string[]; deletedPaths: string[] }> {
  return withManifestLock(lockKey, async () => {
    const raw = await io.readText("cache/manifest.json");
    if (!raw) return { invalidatedIds: [], deletedPaths: [] };

    let parsed: LoupeCacheManifest;
    try {
      parsed = JSON.parse(raw) as LoupeCacheManifest;
    } catch {
      return { invalidatedIds: [], deletedPaths: [] };
    }

    const artifacts = { ...(parsed.artifacts ?? {}) };
    const toInvalidate = new Set<string>();

    if (target.artifactId && artifacts[target.artifactId]) {
      toInvalidate.add(target.artifactId);
    }
    if (target.sourceId) {
      for (const [id, entry] of Object.entries(artifacts)) {
        if (entry.sourceId === target.sourceId) {
          toInvalidate.add(id);
        }
      }
    }

    // Transitively walk dependents via dependsOn + ARTIFACT_DEPENDENCY_PARENTS
    let expanded = true;
    while (expanded) {
      expanded = false;
      for (const [id, entry] of Object.entries(artifacts)) {
        if (toInvalidate.has(id)) continue;
        const explicitDep = (entry.dependsOn ?? []).some((dep) => toInvalidate.has(dep));
        const parentKinds = ARTIFACT_DEPENDENCY_PARENTS[entry.kind] ?? [];
        const implicitDep = parentKinds.some((pk) => toInvalidate.has(`${pk}:${entry.sourceId}`));
        if (explicitDep || implicitDep) {
          toInvalidate.add(id);
          expanded = true;
        }
      }
    }

    const deletedPaths: string[] = [];
    for (const id of toInvalidate) {
      const entry = artifacts[id];
      if (entry?.path && isSafeDeletableArtifactPath(entry.path) && io.deleteCacheFile) {
        const deleted = await io.deleteCacheFile(entry.path);
        if (deleted) deletedPaths.push(entry.path);
      }
      delete artifacts[id];
    }

    const nextManifest: LoupeCacheManifest = {
      ...parsed,
      artifacts,
    };
    await io.writeTextAtomic(
      "cache/manifest.json",
      serializeStableJson(nextManifest, ["version", "schema", "assets", "artifacts"])
    );

    return { invalidatedIds: Array.from(toInvalidate), deletedPaths };
  });
}

export interface TimelineFrameReference {
  assetId: string;
  sourceTimeMs: number;
  path: string;
}

export function sanitizeManifestKey(name: string, fallback = "asset"): string {
  const cleaned = (name || fallback).replace(/[/\\?%*:|"<>]/g, "_").trim();
  return cleaned || fallback;
}

/**
 * Computes source-relative timestamp (in ms, quantized to 250ms buckets)
 * so moving or trimming a clip on the timeline never changes its frame key.
 */
export function computeTimelineSourceTimeMs(
  clip: { start: number; sourceIn?: number; offset?: number },
  timelineTimeSec: number
): number {
  const offsetSec = Math.max(0, timelineTimeSec - clip.start);
  const sourceSec = (clip.sourceIn ?? clip.offset ?? 0) + offsetSec;
  return Math.round(Math.max(0, sourceSec) * 4) * 250;
}

export function getDeterministicThumbnailPath(
  assetId: string,
  sourceTimeMs: number
): string {
  const safeId = sanitizeManifestKey(assetId, "media");
  const safeMs = Math.max(0, Math.round(sourceTimeMs));
  return `cache/thumbnails/${safeId}/frame-${safeMs}ms.jpg`;
}

/**
 * Resolves a deterministic `cache/thumbnails/` reference for a timeline frame,
 * reusing an existing thumbnail if present or writing it deterministically if missing.
 * Never copies timeline frames into `cache/attachments/`.
 */
export async function resolveOrCreateTimelineFrameReference(
  io: ManifestIoAdapter & {
    writeBytesAtomic?: (relPath: string, bytes: Uint8Array) => Promise<string | null>;
  },
  input: {
    assetId: string;
    sourceTimeMs: number;
    generateBytes?: () => Promise<Uint8Array | null> | Uint8Array | null;
  }
): Promise<TimelineFrameReference> {
  const relPath = getDeterministicThumbnailPath(input.assetId, input.sourceTimeMs);
  const exists = io.fileExists
    ? await io.fileExists(relPath)
    : (await io.readText(relPath)) !== null;

  if (!exists && input.generateBytes && io.writeBytesAtomic) {
    const bytes = await input.generateBytes();
    if (bytes) {
      await io.writeBytesAtomic(relPath, bytes);
    }
  }

  return {
    assetId: input.assetId,
    sourceTimeMs: Math.max(0, Math.round(input.sourceTimeMs)),
    path: relPath,
  };
}

/**
 * Derives UI-ready waveform bars from raw peaks data.
 */
export function deriveWaveformFromPeaks(
  peaks: number[],
  targetBars = 128
): { bars: number[]; peakMax: number; rmsAvg: number; sampleCount: number } {
  if (!peaks || peaks.length === 0) {
    return { bars: [], peakMax: 0, rmsAvg: 0, sampleCount: 0 };
  }
  const safeTarget = Math.max(1, Math.min(targetBars, peaks.length));
  const bucketSize = peaks.length / safeTarget;
  const bars: number[] = [];
  let peakMax = 0;
  let sumSq = 0;

  for (let i = 0; i < peaks.length; i++) {
    const val = Math.abs(peaks[i]);
    if (val > peakMax) peakMax = val;
    sumSq += val * val;
  }

  for (let b = 0; b < safeTarget; b++) {
    const start = Math.floor(b * bucketSize);
    const end = Math.max(start + 1, Math.floor((b + 1) * bucketSize));
    let maxInBucket = 0;
    for (let j = start; j < end && j < peaks.length; j++) {
      const v = Math.abs(peaks[j]);
      if (v > maxInBucket) maxInBucket = v;
    }
    bars.push(Number(maxInBucket.toFixed(4)));
  }

  return {
    bars,
    peakMax: Number(peakMax.toFixed(4)),
    rmsAvg: Number(Math.sqrt(sumSq / peaks.length).toFixed(4)),
    sampleCount: peaks.length,
  };
}
