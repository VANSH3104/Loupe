import type { UploadedMedia } from "@/types/editor";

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
export async function inspectMediaFile(file: File): Promise<UploadedMedia> {
  const { type, format } = detectMediaKind(file);
  const url = URL.createObjectURL(file);
  const id = `m_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const size = formatFileSize(file.size);

  if (type === "image") {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const isSvg = format === "SVG";
        const dimensions = isSvg
          ? "Vector"
          : `${img.naturalWidth}×${img.naturalHeight}`;

        resolve({
          id,
          name: file.name,
          url,
          type: "image",
          format,
          duration: 5.0, // Default 5s still duration for timeline insertion
          size,
          dimensions,
          thumbnailUrl: url,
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
          duration: 5.0,
          size,
          dimensions: format === "SVG" ? "Vector" : undefined,
          thumbnailUrl: url,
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
        resolve({
          id,
          name: file.name,
          url,
          type: "audio",
          format,
          duration,
          size,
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
          createdAt: Date.now(),
        });
      };
      audio.src = url;
    });
  }

  // Video
  return new Promise((resolve) => {
    const video = document.createElement("video");
    video.preload = "metadata";
    video.muted = true;
    video.playsInline = true;

    video.onloadedmetadata = () => {
      const duration = Number.isFinite(video.duration) ? Number(video.duration.toFixed(2)) : 10.0;
      // Capture a thumbnail snapshot at 0.5s or start
      video.currentTime = Math.min(0.5, duration / 2);
    };

    video.onseeked = () => {
      let thumbnailUrl: string | undefined = undefined;
      try {
        const canvas = document.createElement("canvas");
        canvas.width = Math.min(320, video.videoWidth || 320);
        canvas.height = Math.min(180, video.videoHeight || 180);
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          thumbnailUrl = canvas.toDataURL("image/jpeg", 0.7);
        }
      } catch {
        // Fallback if canvas snapshot fails
      }

      resolve({
        id,
        name: file.name,
        url,
        type: "video",
        format,
        duration: Number.isFinite(video.duration) ? Number(video.duration.toFixed(2)) : 10.0,
        size,
        dimensions: `${video.videoWidth}×${video.videoHeight}`,
        thumbnailUrl,
        createdAt: Date.now(),
      });
    };

    video.onerror = () => {
      resolve({
        id,
        name: file.name,
        url,
        type: "video",
        format,
        duration: 10.0,
        size,
        createdAt: Date.now(),
      });
    };

    video.src = url;
  });
}
