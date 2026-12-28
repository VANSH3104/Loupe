import type { UploadedMedia } from "@/types/editor";
import { persistAssetBinary, setCachedObjectUrl } from "./media-storage";
import {
  computeFastFileFingerprint,
  copyFileToLoupe,
  ensureMediaFilenameExtension,
  isBrowserLoupeFsAvailable,
  isTauriRuntime,
  persistMediaToLoupeBundle,
  persistPeaksToLoupe,
  persistProbeMetaToLoupe,
  persistWaveformToLoupe,
  reportManifestError,
  sanitizeBundleFilename,
  updateCacheManifestEntry,
  writeLoupeFile,
  writeLoupeText,
} from "./loupe-bundle-fs";
import { computeInputHash } from "./loupe-cache-manifest";

const MAX_BUNDLE_CONCURRENCY = 2;
let activeBundleJobs = 0;
const bundleJobQueue: Array<() => void> = [];

function enqueueBundleJob<T>(task: () => Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const run = () => {
      activeBundleJobs++;
      task()
        .then(resolve, reject)
        .finally(() => {
          activeBundleJobs--;
          const next = bundleJobQueue.shift();
          if (next) next();
        });
    };
    if (activeBundleJobs < MAX_BUNDLE_CONCURRENCY) {
      run();
    } else {
      bundleJobQueue.push(run);
    }
  });
}

export async function extractAndPersistVideoAudioToLoupe(
  mediaId: string,
  sourceFilePath: string,
  duration = 0,
  sampleRate = 44100,
  channels = 2
): Promise<{ finalPath: string; mp3Url: string } | null> {
  if (!isTauriRuntime() || !sourceFilePath || sourceFilePath.startsWith("blob:")) {
    return null;
  }
  try {
    const { convertFileSrc, invoke } = await import("@tauri-apps/api/core");
    const mp3Path = await invoke<string>("extract_audio_to_mp3", { filePath: sourceFilePath });
    if (!mp3Path) return null;
    const audioKey = sanitizeBundleFilename(mediaId, "audio");
    const audioRelPath = `cache/audio/${audioKey}/track.mp3`;
    const copied = await copyFileToLoupe(mp3Path, audioRelPath);
    void writeLoupeText(
      `cache/audio/${audioKey}/track.json`,
      JSON.stringify(
        {
          file: "track.mp3",
          duration,
          sampleRate,
          channels,
          version: 2,
          createdAt: new Date().toISOString(),
        },
        null,
        2
      )
    );
    const finalPath = copied || mp3Path;
    const sourceHash = (await computeFastFileFingerprint(finalPath)) || "";
    const now = Date.now();
    if (copied) {
      updateCacheManifestEntry(mediaId, {
        jobs: { audio: "done" },
        paths: { audio: audioRelPath },
        artifacts: {
          [`audio:${mediaId}`]: {
            kind: "audio",
            path: audioRelPath,
            sourceId: mediaId,
            dependsOn: [],
            inputHash: computeInputHash({ sourceHash, generatorVersion: "1.0.0" }),
            version: "1.0.0",
            status: "done",
            createdAt: now,
            updatedAt: now,
            createdBy: "app",
          },
        },
      }).catch((err) => reportManifestError(mediaId, err));
    }

    // Auto-generate raw peaks -> derived waveform right after audio extraction
    void invoke<number[]>("extract_media_waveform", {
      filePath: finalPath,
      pointsPerSecond: 10,
    })
      .then(async (peaks) => {
        if (!peaks || peaks.length === 0) return;
        await persistPeaksToLoupe(mediaId, peaks, { sourceHash, pointsPerSecond: 10 });
        await persistWaveformToLoupe(mediaId, peaks, { sourceHash, targetBars: 128 });
      })
      .catch(() => {});

    return { finalPath, mp3Url: convertFileSrc(finalPath) };
  } catch (err) {
    console.warn("[media-inspector] extractAndPersistVideoAudioToLoupe failed:", err);
    return null;
  }
}

async function persistDataUrlThumbnailToLoupe(mediaId: string, dataUrl?: string): Promise<void> {
  if (!isTauriRuntime() || !dataUrl || !dataUrl.startsWith("data:")) return;
  try {
    const base64 = dataUrl.split(",")[1];
    if (!base64) return;
    const binStr = atob(base64);
    const bytes = new Uint8Array(binStr.length);
    for (let i = 0; i < binStr.length; i++) {
      bytes[i] = binStr.charCodeAt(i);
    }
    const thumbRelPath = `cache/thumbnails/${sanitizeBundleFilename(mediaId, "media")}/poster.jpg`;
    const written = await writeLoupeFile(thumbRelPath, bytes);
    if (written) {
      updateCacheManifestEntry(mediaId, {
        jobs: { thumbnail: "done" },
        paths: { thumbnail: thumbRelPath },
      }).catch((err) => reportManifestError(mediaId, err));
    }
  } catch {
    // Non-fatal thumbnail persistence error
  }
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function detectMediaKind(file: File): {
  type: "video" | "audio" | "image";
  format: string;
} {
  const mime = file.type.toLowerCase();
  const ext = file.name.split(".").pop()?.toUpperCase() || "";

  if (mime.includes("svg") || ext === "SVG") {
    return { type: "image", format: "SVG" };
  }
  if (mime.startsWith("image/") || ["PNG", "JPG", "JPEG", "WEBP", "GIF", "AVIF", "BMP", "ICO"].includes(ext)) {
    return { type: "image", format: ext || "IMG" };
  }
  if (mime.startsWith("audio/") || ["MP3", "WAV", "OGG", "AAC", "M4A", "FLAC"].includes(ext)) {
    return { type: "audio", format: ext || "AUDIO" };
  }
  // Default to video
  return { type: "video", format: ext || "VIDEO" };
}

/**
 * Inspects any uploaded file (SVG, PNG, JPG, MP4, WAV, etc.)
 * Extracts dimensions, duration, thumbnails, and returns a unified UploadedMedia record.
 */
export async function inspectMediaFile(file: File, existingId?: string): Promise<UploadedMedia> {
  const { type, format } = detectMediaKind(file);
  const filePath = (file as any).path || "";
  let url = URL.createObjectURL(file);
  const id = existingId || `m_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const size = formatFileSize(file.size);
  const mimeType = file.type || undefined;

  // Persist binary Blob into IndexedDB and .loupe/media/ in throttled background queue so multi-file imports never hang UI
  let resolvedFilePath = filePath;
  let browserBundlePersistPromise: Promise<string | null> | null = null;
  const canPersistToBundle = isTauriRuntime() || isBrowserLoupeFsAvailable();
  const normalizedName = ensureMediaFilenameExtension(file.name, mimeType, type);
  const expectedRelPath = canPersistToBundle ? `media/${normalizedName}` : "";

  if (!filePath) {
    setCachedObjectUrl(id, url);
    void persistAssetBinary(id, file.name, type, file, mimeType).catch((err) =>
      console.warn("[media-inspector] IndexedDB persist skipped:", err)
    );
    if (canPersistToBundle) {
      browserBundlePersistPromise = enqueueBundleJob(() =>
        persistMediaToLoupeBundle(id, normalizedName, { blob: file })
      );
    }
  }

  if (isTauriRuntime() && resolvedFilePath) {
    try {
      const { convertFileSrc, invoke } = await import("@tauri-apps/api/core");
      url = convertFileSrc(resolvedFilePath);

      // Probe media streams via native FFprobe service
      const asset = await invoke<any>("register_media_asset", {
        filePath: resolvedFilePath,
        customName: file.name,
      });

      if (asset && asset.metadata) {
        const resolvedId = id;
        const meta = asset.metadata;
        const vStream = meta.primary_video || meta.video_streams?.[0];
        const aStream = meta.primary_audio || meta.audio_streams?.[0];
        const dimensions = vStream ? `${vStream.width}×${vStream.height}` : undefined;
        const fps = vStream ? Number(vStream.fps.toFixed(2)) : undefined;
        const codec = vStream ? vStream.codec : aStream ? aStream.codec : undefined;
        const sampleRate = aStream ? aStream.sample_rate : undefined;
        const channels = aStream ? aStream.channels : undefined;

        const keepFastBlobUrl = file.size > 0 && file.size <= 250 * 1024 * 1024;
        if (keepFastBlobUrl) {
          setCachedObjectUrl(resolvedId, url);
        }

        // Persist media + probe metadata + poster thumbnail + extracted audio into .loupe bundle without blocking UI
        const persistedBundlePath = await enqueueBundleJob(() =>
          persistMediaToLoupeBundle(resolvedId, asset.name || file.name, {
            filePath: resolvedFilePath,
            blob: resolvedFilePath ? undefined : file,
          })
        );
        const bundleMediaPath = persistedBundlePath || resolvedFilePath;
        if (persistedBundlePath) {
          void persistProbeMetaToLoupe(resolvedId, meta);
        }

        if (persistedBundlePath && asset.kind === "video" && bundleMediaPath && !bundleMediaPath.startsWith("blob:")) {
          void enqueueBundleJob(() =>
            extractAndPersistVideoAudioToLoupe(
              resolvedId,
              bundleMediaPath,
              meta.duration > 0 ? Number(meta.duration.toFixed(2)) : 0,
              sampleRate || 44100,
              channels || 2
            )
          );
        }

        let bundleThumbPath = asset.thumbnail_path as string | undefined;
        if (persistedBundlePath && bundleThumbPath) {
          void copyFileToLoupe(
            bundleThumbPath,
            `cache/thumbnails/${sanitizeBundleFilename(resolvedId, "media")}/poster.jpg`
          );
        }

        if (persistedBundlePath && asset.kind === "video" && vStream && vStream.height > 720) {
          void enqueueBundleJob(() =>
            import("./media-engine").then(({ generateProxyMedia }) =>
              generateProxyMedia(bundleMediaPath, 720, resolvedId)
            )
          );
        }

        const resolvedPlaybackUrl = keepFastBlobUrl ? url : convertFileSrc(bundleMediaPath);

        return {
          id: resolvedId,
          name: asset.name,
          url: resolvedPlaybackUrl,
          type: asset.kind as any,
          format: meta.format_name,
          mimeType,
          duration: meta.duration > 0 ? Number(meta.duration.toFixed(2)) : 10.0,
          size,
          dimensions,
          fps,
          codec,
          sampleRate,
          channels,
          isVfr: meta.is_vfr,
          hasAudio: Boolean(meta.has_audio),
          thumbnailUrl: bundleThumbPath
            ? convertFileSrc(bundleThumbPath)
            : asset.kind === "image"
            ? resolvedPlaybackUrl
            : undefined,
          filePath: bundleMediaPath,
          offline: false,
          createdAt: Date.now(),
        };
      }
    } catch (err) {
      console.warn("Native FFprobe inspection skipped, using browser probe:", err);
    }
  }

  if (type === "image") {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const isSvg = format === "SVG";
        const dimensions = isSvg
          ? "Vector"
          : `${img.naturalWidth}×${img.naturalHeight}`;

        if (browserBundlePersistPromise) {
          void browserBundlePersistPromise.then((persistedPath) => {
            if (persistedPath) {
              void persistProbeMetaToLoupe(id, {
                kind: "image",
                format,
                width: img.naturalWidth,
                height: img.naturalHeight,
                fileName: file.name,
              });
            }
          });
        }

        resolve({
          id,
          name: file.name,
          url,
          type: "image",
          format,
          mimeType,
          duration: 5.0,
          size,
          dimensions,
          thumbnailUrl: expectedRelPath ? undefined : url,
          filePath: expectedRelPath || resolvedFilePath,
          createdAt: Date.now(),
        });
      };
      img.onerror = () => {
        resolve({
          id,
          name: file.name,
          url,
          type: "image",
          format,
          mimeType,
          duration: 5.0,
          size,
          dimensions: format === "SVG" ? "Vector" : undefined,
          thumbnailUrl: expectedRelPath ? undefined : url,
          filePath: expectedRelPath || filePath,
          createdAt: Date.now(),
        });
      };
      img.src = url;
    });
  }

  if (type === "audio") {
    return new Promise((resolve) => {
      const audio = new Audio();
      audio.preload = "metadata";
      audio.onloadedmetadata = () => {
        const duration = Number.isFinite(audio.duration) ? Number(audio.duration.toFixed(2)) : 10.0;
        if (browserBundlePersistPromise) {
          void browserBundlePersistPromise.then((persistedPath) => {
            if (persistedPath) {
              void persistProbeMetaToLoupe(id, {
                kind: "audio",
                format,
                duration,
                fileName: file.name,
              });
            }
          });
        }
        audio.removeAttribute("src");
        audio.load();
        resolve({
          id,
          name: file.name,
          url,
          type: "audio",
          format,
          duration,
          size,
          filePath: expectedRelPath || resolvedFilePath,
          createdAt: Date.now(),
        });
      };
      audio.onerror = () => {
        audio.removeAttribute("src");
        audio.load();
        resolve({
          id,
          name: file.name,
          url,
          type: "audio",
          format,
          duration: 10.0,
          size,
          filePath: expectedRelPath || resolvedFilePath,
          createdAt: Date.now(),
        });
      };
      audio.src = url;
    });
  }

  // Video: Extract metadata & thumbnail frame reliably
  return new Promise((resolve) => {
    const video = document.createElement("video");
    video.preload = "auto";
    video.muted = true;
    video.playsInline = true;

    let hasResolved = false;

    const finish = (thumbnailUrl?: string) => {
      if (hasResolved) return;
      hasResolved = true;
      const duration = Number.isFinite(video.duration) && video.duration > 0 ? Number(video.duration.toFixed(2)) : 10.0;
      const dimensions = video.videoWidth && video.videoHeight ? `${video.videoWidth}×${video.videoHeight}` : "1920×1080";
      const vw = video.videoWidth || 1920;
      const vh = video.videoHeight || 1080;

      // Release decoder immediately
      video.removeAttribute("src");
      video.load();

      if (browserBundlePersistPromise) {
        void browserBundlePersistPromise.then((persistedPath) => {
          if (!persistedPath) return;
          void persistProbeMetaToLoupe(id, {
            kind: "video",
            format,
            duration,
            width: vw,
            height: vh,
            fileName: file.name,
          });
          void persistDataUrlThumbnailToLoupe(id, thumbnailUrl);
          if (!persistedPath.startsWith("blob:")) {
            void enqueueBundleJob(() => extractAndPersistVideoAudioToLoupe(id, persistedPath, duration));
          }
        });
      }

      resolve({
        id,
        name: file.name,
        url,
        type: "video",
        format,
        duration,
        size,
        dimensions,
        thumbnailUrl: thumbnailUrl || undefined,
        filePath: expectedRelPath || resolvedFilePath,
        createdAt: Date.now(),
      });
    };

    video.onloadeddata = () => {
      try {
        video.currentTime = Math.min(0.5, (video.duration || 10) / 2);
      } catch {
        finish();
      }
    };

    video.onseeked = () => {
      try {
        const canvas = document.createElement("canvas");
        const vw = video.videoWidth || 320;
        const vh = video.videoHeight || 180;
        const scale = Math.min(1, 280 / vw);
        canvas.width = Math.max(80, Math.round(vw * scale));
        canvas.height = Math.max(45, Math.round(vh * scale));

        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const dataUrl = canvas.toDataURL("image/jpeg", 0.7);
          finish(dataUrl);
          return;
        }
      } catch {}
      finish();
    };

    // Timeout safety fallback: resolve within 600ms if video seek is sluggish
    const timer = setTimeout(() => {
      finish();
    }, 600);

    video.onerror = () => {
      clearTimeout(timer);
      finish();
    };

    video.src = url;
  });
}

/**
 * Probes the intrinsic duration (in seconds) of a video or audio URL via metadata loading.
 */
export function probeMediaDurationFromUrl(
  url: string,
  type: "video" | "audio" | "image"
): Promise<number | null> {
  if (type === "image" || !url || typeof document === "undefined") {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const el = document.createElement(type === "audio" ? "audio" : "video");
    el.preload = "metadata";
    let settled = false;
    const finish = (duration: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      el.onloadedmetadata = null;
      el.onerror = null;
      try {
        el.removeAttribute("src");
        el.load();
      } catch {
        // ignore cleanup error
      }
      resolve(duration);
    };
    const timer = setTimeout(() => finish(null), 8000);
    el.onloadedmetadata = () => {
      const dur = Number.isFinite(el.duration) && el.duration > 0
        ? Number(el.duration.toFixed(2))
        : null;
      finish(dur);
    };
    el.onerror = () => finish(null);
    el.src = url;
  });
}
