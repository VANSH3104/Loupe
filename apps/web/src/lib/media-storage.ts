import type { UploadedMedia, TimelineClip } from "@/types/editor";
import type { CreativeElement, VideoElement, AudioElement, ImageElement } from "./elements/element-types";
import {
  isBrowserLoupeFsAvailable,
  resolveActiveBundleDir,
  resolveBrowserLoupeFileUrl,
} from "./loupe-bundle-fs";

const DB_NAME = "loupe_media_store_v1";
const STORE_NAME = "assets";
const DB_VERSION = 1;

let dbPromise: Promise<IDBDatabase | null> | null = null;

function getIndexedDB(): Promise<IDBDatabase | null> {
  if (typeof window === "undefined" || !("indexedDB" in window)) {
    return Promise.resolve(null);
  }
  if (!dbPromise) {
    dbPromise = new Promise((resolve) => {
      try {
        const req = window.indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME, { keyPath: "id" });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => {
          console.warn("IndexedDB open failed (falling back to memory):", req.error);
          resolve(null);
        };
      } catch (err) {
        console.warn("IndexedDB initialization error:", err);
        resolve(null);
      }
    });
  }
  return dbPromise;
}

export interface StoredAssetRecord {
  id: string;
  name: string;
  type: string;
  data: Blob | string; // Blob for binary files, string for SVG/DataURL
  mimeType?: string;
  updatedAt: number;
}

/**
 * Persists an asset's raw binary data or base64 into IndexedDB
 */
export async function persistAssetBinary(
  id: string,
  name: string,
  type: string,
  data: Blob | File | string,
  mimeType?: string
): Promise<boolean> {
  try {
    const db = await getIndexedDB();
    if (!db) return false;

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const record: StoredAssetRecord = {
        id,
        name,
        type,
        data,
        mimeType: mimeType || (data instanceof Blob ? data.type : undefined),
        updatedAt: Date.now(),
      };
      const putReq = store.put(record);
      putReq.onsuccess = () => resolve(true);
      putReq.onerror = () => {
        console.warn("Failed to persist asset binary into IndexedDB", putReq.error);
        resolve(false);
      };
    });
  } catch (err) {
    console.warn("Error in persistAssetBinary:", err);
    return false;
  }
}

/**
 * Retrieves an asset's raw binary data from IndexedDB
 */
export async function retrieveAssetBinary(id: string): Promise<StoredAssetRecord | null> {
  try {
    const db = await getIndexedDB();
    if (!db) return null;

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(id);
      req.onsuccess = () => {
        resolve((req.result as StoredAssetRecord) || null);
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

/**
 * Removes an asset from IndexedDB
 */
export async function removeAssetBinary(id: string): Promise<boolean> {
  try {
    const db = await getIndexedDB();
    if (!db) return false;

    return new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const req = store.delete(id);
      req.onsuccess = () => resolve(true);
      req.onerror = () => resolve(false);
    });
  } catch {
    return false;
  }
}

// In-memory active Object URL cache keyed by asset ID to prevent memory leaks and redundant createObjectURL calls
const activeObjectUrls = new Map<string, string>();

export function getCachedObjectUrl(id: string): string | undefined {
  return activeObjectUrls.get(id);
}

export function setCachedObjectUrl(id: string, url: string) {
  activeObjectUrls.set(id, url);
}

/**
 * Validates whether an image or video URL is currently reachable in the browser.
 */
export async function testMediaReachable(url: string, type: "video" | "audio" | "image"): Promise<boolean> {
  if (!url) return false;
  if (url.startsWith("data:")) return true;

  if (type === "image") {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(true);
      img.onerror = () => resolve(false);
      img.src = url;
    });
  }

  // Audio / Video: Use fetch head or media element check
  try {
    if (url.startsWith("blob:") || url.startsWith("http://asset.localhost") || url.startsWith("asset://")) {
      // Test via audio/video element load
      return new Promise((resolve) => {
        const el = document.createElement(type === "audio" ? "audio" : "video");
        el.onloadedmetadata = () => resolve(true);
        el.onerror = () => resolve(false);
        el.src = url;
        // 3 second timeout
        setTimeout(() => resolve(false), 3000);
      });
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Cross-platform asset restoration:
 * Ensures every media asset in the project has a live, playable URL.
 * In desktop (Tauri), resolves through `convertFileSrc(filePath)`.
 * In browser, re-hydrates dead blob URLs from IndexedDB.
 */
export async function restoreProjectMediaAssets(
  uploadedMedia: UploadedMedia[]
): Promise<UploadedMedia[]> {
  if (!uploadedMedia || uploadedMedia.length === 0) return [];

  const isDesktop = typeof window !== "undefined" && Boolean((window as any).__TAURI_INTERNALS__);
  let convertFileSrc: ((path: string) => string) | null = null;

  if (isDesktop) {
    try {
      const tauriApi = await import("@tauri-apps/api/core");
      convertFileSrc = tauriApi.convertFileSrc;
    } catch {
      // Fallback
    }
  }

  const restored = await Promise.all(
    uploadedMedia.map(async (media) => {
      const item: UploadedMedia = { ...media };

      // Desktop: restore from filePath if present (resolving relative bundle paths like "media/...")
      if (isDesktop && convertFileSrc && item.filePath) {
        try {
          let absPath = item.filePath;
          if (!absPath.startsWith("/") && !/^[a-zA-Z]:[\\/]/.test(absPath)) {
            const bundleDir = await resolveActiveBundleDir();
            if (bundleDir) {
              absPath = `${bundleDir.replace(/\/+$/, "")}/${absPath.replace(/^\/+/, "")}`;
            }
          }
          const freshUrl = convertFileSrc(absPath);
          item.url = freshUrl;
          if (
            item.type === "image" &&
            (!item.thumbnailUrl ||
              item.thumbnailUrl === "" ||
              item.thumbnailUrl.startsWith("blob:") ||
              item.thumbnailUrl !== freshUrl)
          ) {
            item.thumbnailUrl = freshUrl;
          }
          item.offline = false;
          return item;
        } catch (e) {
          console.warn(`Failed to convert file src for ${item.filePath}:`, e);
          item.offline = true;
          return item;
        }
      }

      // Browser bundle FS: resolve relative "media/..." paths directly
      if (
        isBrowserLoupeFsAvailable() &&
        item.filePath &&
        !item.filePath.startsWith("/") &&
        !item.filePath.startsWith("blob:")
      ) {
        const bundleUrl = resolveBrowserLoupeFileUrl(item.filePath);
        item.url = bundleUrl;
        if (
          item.type === "image" &&
          (!item.thumbnailUrl ||
            item.thumbnailUrl === "" ||
            item.thumbnailUrl.startsWith("blob:") ||
            item.thumbnailUrl !== bundleUrl)
        ) {
          item.thumbnailUrl = bundleUrl;
        }
        item.offline = false;
        return item;
      }

      // Browser / Fallback: check if existing url is still alive
      let liveUrl = item.url;
      const cached = getCachedObjectUrl(item.id);
      if (cached) {
        liveUrl = cached;
      }

      // If URL is empty, dead, or expired blob, attempt retrieval from IndexedDB
      if (!liveUrl || liveUrl.startsWith("blob:")) {
        const stored = await retrieveAssetBinary(item.id);
        if (stored) {
          if (stored.data instanceof Blob) {
            liveUrl = URL.createObjectURL(stored.data);
            setCachedObjectUrl(item.id, liveUrl);
          } else if (typeof stored.data === "string" && stored.data.startsWith("data:")) {
            liveUrl = stored.data;
          }
          item.url = liveUrl;
          if (item.type === "image") {
            item.thumbnailUrl =
              !item.thumbnailUrl || item.thumbnailUrl.startsWith("blob:")
                ? liveUrl
                : item.thumbnailUrl;
          }
          item.offline = false;
          return item;
        }
      }

      // If still without a valid url
      if (!item.url || item.url === "") {
        item.offline = true;
      }

      return item;
    })
  );

  return restored;
}

/**
 * Hydrates timeline clips and creative elements with freshly restored media URLs.
 */
export function synchronizeClipsWithRestoredMedia(
  clips: TimelineClip[],
  restoredMedia: UploadedMedia[]
): TimelineClip[] {
  const mediaMap = new Map<string, UploadedMedia>();
  for (const m of restoredMedia) {
    mediaMap.set(m.id, m);
    mediaMap.set(m.name.toLowerCase(), m);
    const baseName = m.name.replace(/\.[^/.]+$/, "").toLowerCase();
    mediaMap.set(baseName, m);
  }

  return clips.map((clip) => {
    // Find matching media
    const cleanName = clip.name
      .replace(/\s*\(Audio MP3\)|\s*\(Audio\)|\s*\(Split\s*\d*\)/gi, "")
      .trim()
      .toLowerCase();

    const match =
      (clip.filePath && restoredMedia.find((m) => m.filePath === clip.filePath)) ||
      mediaMap.get(clip.name.toLowerCase()) ||
      mediaMap.get(cleanName) ||
      (clip.url && restoredMedia.find((m) => m.url === clip.url));

    if (match) {
      return {
        ...clip,
        url: match.url || clip.url,
        filePath: match.filePath || clip.filePath,
        thumbnailUrl: match.thumbnailUrl || clip.thumbnailUrl,
        offline: match.offline ?? false,
      };
    }
    return clip;
  });
}

/**
 * Synchronizes CreativeElements with restored media assets
 */
export function synchronizeElementsWithRestoredMedia(
  elements: CreativeElement[],
  restoredMedia: UploadedMedia[]
): CreativeElement[] {
  const mediaMap = new Map<string, UploadedMedia>();
  for (const m of restoredMedia) {
    mediaMap.set(m.id, m);
    mediaMap.set(m.name.toLowerCase(), m);
    const baseName = m.name.replace(/\.[^/.]+$/, "").toLowerCase();
    mediaMap.set(baseName, m);
  }

  return elements.map((el) => {
    const meta = (el.metadata ?? {}) as Record<string, unknown>;
    const cleanName = el.name
      .replace(/\s*\(Audio MP3\)|\s*\(Audio\)|\s*\(Split\s*\d*\)/gi, "")
      .trim()
      .toLowerCase();

    const metaFilePath = typeof meta.filePath === "string" ? meta.filePath : undefined;
    const metaUrl = typeof meta.url === "string" ? meta.url : undefined;
    const match: UploadedMedia | undefined =
      (metaFilePath ? restoredMedia.find((m) => m.filePath === metaFilePath) : undefined) ||
      mediaMap.get(el.name.toLowerCase()) ||
      mediaMap.get(cleanName) ||
      (metaUrl ? restoredMedia.find((m) => m.url === metaUrl) : undefined);

    if (!match) return el;

    const updatedMeta = {
      ...meta,
      url: match.url,
      filePath: match.filePath,
      thumbnailUrl: match.thumbnailUrl,
      offline: match.offline ?? false,
    };

    if (el.type === "video") {
      const v = el as VideoElement;
      return {
        ...v,
        src: match.url || match.filePath || v.src,
        metadata: updatedMeta,
      };
    }
    if (el.type === "audio") {
      const a = el as AudioElement;
      return {
        ...a,
        src: match.extractedAudioUrl || match.url || match.filePath || a.src,
        metadata: updatedMeta,
      };
    }
    if (el.type === "image") {
      const img = el as ImageElement;
      return {
        ...img,
        src: match.url || match.filePath || img.src,
        metadata: updatedMeta,
      };
    }

    return {
      ...el,
      metadata: updatedMeta,
    };
  });
}
