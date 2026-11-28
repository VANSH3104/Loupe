import type { UploadedMedia } from "@/types/editor";
import { persistAssetBinary, setCachedObjectUrl } from "./media-storage";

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
  if (!filePath) {
    await persistAssetBinary(id, file.name, type, file, mimeType);
    setCachedObjectUrl(id, url);
  }

  if (typeof window !== "undefined" && (window as any).__TAURI_INTERNALS__ && filePath) {
    try {
      const { convertFileSrc, invoke } = await import("@tauri-apps/api/core");
      url = convertFileSrc(filePath);

      // Probe media streams via native FFprobe service
      const asset = await invoke<any>("register_media_asset", {
        filePath,
        customName: file.name,
      });

      if (asset && asset.metadata) {
        const meta = asset.metadata;
        const vStream = meta.primary_video || meta.video_streams?.[0];
        const aStream = meta.primary_audio || meta.audio_streams?.[0];
        const dimensions = vStream ? `${vStream.width}×${vStream.height}` : undefined;
        const fps = vStream ? Number(vStream.fps.toFixed(2)) : undefined;
        const codec = vStream ? vStream.codec : aStream ? aStream.codec : undefined;
        const sampleRate = aStream ? aStream.sample_rate : undefined;
        const channels = aStream ? aStream.channels : undefined;

        let extractedAudioPath: string | undefined = undefined;
        let extractedAudioUrl: string | undefined = undefined;

        if (meta.has_audio) {
          try {
            const mp3Path = await invoke<string>("extract_audio_to_mp3", { filePath });
            if (mp3Path) {
              extractedAudioPath = mp3Path;
              extractedAudioUrl = convertFileSrc(mp3Path);
            }
          } catch (audioErr) {
            console.warn("Audio extraction to MP3 skipped/failed:", audioErr);
          }
        }

        return {
          id: existingId || asset.id,
          name: asset.name,
          url,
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
          thumbnailUrl: asset.thumbnail_path
            ? convertFileSrc(asset.thumbnail_path)
            : asset.kind === "image"
            ? url
            : undefined,
          filePath,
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
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = reader.result as string;
        const img = new Image();
        img.onload = () => {
          const isSvg = format === "SVG";
          const dimensions = isSvg
            ? "Vector"
            : `${img.naturalWidth}×${img.naturalHeight}`;

          resolve({
            id,
            name: file.name,
            url: dataUrl,
            type: "image",
            format,
            duration: 5.0,
            size,
            dimensions,
            thumbnailUrl: dataUrl,
            filePath,
            createdAt: Date.now(),
          });
        };
        img.onerror = () => {
          resolve({
            id,
            name: file.name,
            url: dataUrl,
            type: "image",
            format,
            duration: 5.0,
            size,
            dimensions: format === "SVG" ? "Vector" : undefined,
            thumbnailUrl: dataUrl,
            filePath,
            createdAt: Date.now(),
          });
        };
        img.src = dataUrl;
      };
      reader.onerror = () => {
        resolve({
          id,
          name: file.name,
          url,
          type: "image",
          format,
          duration: 5.0,
          size,
          thumbnailUrl: url,
          filePath,
          createdAt: Date.now(),
        });
      };
      reader.readAsDataURL(file);
    });
  }

  if (type === "audio") {
    return new Promise((resolve) => {
      const audio = new Audio();
      audio.preload = "metadata";
      audio.onloadedmetadata = () => {
        const duration = Number.isFinite(audio.duration) ? Number(audio.duration.toFixed(2)) : 10.0;
        resolve({
          id,
          name: file.name,
          url,
          type: "audio",
          format,
          duration,
          size,
          filePath,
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
          filePath,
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
      resolve({
        id,
        name: file.name,
        url,
        type: "video",
        format,
        duration: Number.isFinite(video.duration) && video.duration > 0 ? Number(video.duration.toFixed(2)) : 10.0,
        size,
        dimensions: video.videoWidth && video.videoHeight ? `${video.videoWidth}×${video.videoHeight}` : "1920×1080",
        thumbnailUrl: thumbnailUrl || undefined,
        filePath,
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
