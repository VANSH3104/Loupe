import type { UploadedMedia } from "@/types/editor";
import { persistAssetBinary, setCachedObjectUrl } from "./media-storage";
import {
  copyFileToLoupe,
  isTauriRuntime,
  persistMediaToLoupeBundle,
  persistProbeMetaToLoupe,
  sanitizeBundleFilename,
  writeLoupeText,
} from "./loupe-bundle-fs";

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

  // Persist binary Blob into IndexedDB for browser / cross-navigation durability
  let resolvedFilePath = filePath;
  if (!filePath) {
    await persistAssetBinary(id, file.name, type, file, mimeType);
    setCachedObjectUrl(id, url);
    if (isTauriRuntime()) {
      const bundleMediaPath = await persistMediaToLoupeBundle(id, file.name, { blob: file });
      if (bundleMediaPath) {
        resolvedFilePath = bundleMediaPath;
        try {
          const { convertFileSrc } = await import("@tauri-apps/api/core");
          url = convertFileSrc(bundleMediaPath);
        } catch {
          // keep blob url fallback
        }
      }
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

        // Persist media + probe metadata + poster thumbnail into .loupe bundle
        const bundleMediaPath =
          (await persistMediaToLoupeBundle(resolvedId, asset.name || file.name, {
            filePath: resolvedFilePath,
          })) || resolvedFilePath;
        void persistProbeMetaToLoupe(resolvedId, meta);

        let bundleThumbPath = asset.thumbnail_path as string | undefined;
        if (bundleThumbPath) {
          const copiedThumb = await copyFileToLoupe(
            bundleThumbPath,
            `cache/thumbnails/${sanitizeBundleFilename(resolvedId, "media")}/poster.jpg`
          );
          if (copiedThumb) bundleThumbPath = copiedThumb;
        }

        let extractedAudioPath: string | undefined = undefined;
        let extractedAudioUrl: string | undefined = undefined;

        if (meta.has_audio) {
          try {
            const mp3Path = await invoke<string>("extract_audio_to_mp3", { filePath: bundleMediaPath });
            if (mp3Path) {
              const audioKey = sanitizeBundleFilename(resolvedId, "audio");
              const copiedAudio = await copyFileToLoupe(
                mp3Path,
                `cache/audio/${audioKey}/track.mp3`
              );
              void writeLoupeText(
                `cache/audio/${audioKey}/track.json`,
                JSON.stringify(
                  {
                    file: "track.mp3",
                    duration: meta.duration || 0,
                    sampleRate: sampleRate || 44100,
                    channels: channels || 2,
                    version: 2,
                    createdAt: new Date().toISOString(),
                  },
                  null,
                  2
                )
              );
              extractedAudioPath = copiedAudio || mp3Path;
              extractedAudioUrl = convertFileSrc(extractedAudioPath);
            }
          } catch (audioErr) {
            console.warn("Audio extraction to MP3 skipped/failed:", audioErr);
          }
        }

        if (asset.kind === "video" && vStream && vStream.height > 720) {
          void import("./media-engine").then(({ generateProxyMedia }) =>
            generateProxyMedia(bundleMediaPath, 720, resolvedId)
          );
        }

        return {
          id: resolvedId,
          name: asset.name,
          url: convertFileSrc(bundleMediaPath),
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
            ? convertFileSrc(bundleMediaPath)
            : undefined,
          filePath: bundleMediaPath,
          offline: false,
          createdAt: Date.now(),
          extractedAudioPath,
          extractedAudioUrl,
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

        void persistProbeMetaToLoupe(id, {
          kind: "image",
          format,
          width: img.naturalWidth,
          height: img.naturalHeight,
          fileName: file.name,
        });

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
          thumbnailUrl: url,
          filePath: resolvedFilePath,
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
          thumbnailUrl: url,
          filePath,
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
        void persistProbeMetaToLoupe(id, {
          kind: "audio",
          format,
          duration,
          fileName: file.name,
        });
        resolve({
          id,
          name: file.name,
          url,
          type: "audio",
          format,
          duration,
          size,
          filePath: resolvedFilePath,
          createdAt: Date.now(),
        });
      };
      audio.onerror = () => {
        resolve({
          id,
          name: file.name,
          url,
          type: "audio",
          format,
          duration: 10.0,
          size,
          filePath: resolvedFilePath,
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
      void persistProbeMetaToLoupe(id, {
        kind: "video",
        format,
        duration,
        width: video.videoWidth || 1920,
        height: video.videoHeight || 1080,
        fileName: file.name,
      });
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
        filePath: resolvedFilePath,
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
