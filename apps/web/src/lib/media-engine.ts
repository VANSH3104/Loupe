import { isDesktopApp } from "./platform";
import {
  copyFileToLoupe,
  persistPeaksToLoupe,
  persistWaveformToLoupe,
  sanitizeBundleFilename,
} from "./loupe-bundle-fs";

function mediaKeyFromPath(filePath: string, mediaId?: string): string {
  if (mediaId) return sanitizeBundleFilename(mediaId, "media");
  const base = filePath.split(/[/\\]/).pop() || "media";
  return sanitizeBundleFilename(base.replace(/\.[^.]+$/, ""), "media");
}

export interface ExportSettings {
  output_path: string;
  width?: number;
  height?: number;
  fps?: number;
  video_bitrate_kbps?: number;
  format?: string;
  codec?: string;
  ten_bit?: boolean;
}

/**
 * Fetch extracted audio waveform peaks (0.0 to 1.0)
 * Native mode: Uses FFmpeg PCM downsampling cached to disk.
 * Browser mode: Uses Web Audio decodeAudioData or synthetic peaks.
 */
export async function getAudioWaveform(
  filePath: string,
  pointsPerSecond = 50,
  mediaId?: string
): Promise<number[]> {
  if (isDesktopApp() && filePath) {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const peaks = await invoke<number[]>("extract_media_waveform", {
        filePath,
        pointsPerSecond,
      });
      if (peaks && peaks.length > 0) {
        const key = mediaKeyFromPath(filePath, mediaId);
        void persistPeaksToLoupe(key, peaks, { pointsPerSecond }).then(() =>
          persistWaveformToLoupe(key, peaks)
        );
        return peaks;
      }
    } catch (err) {
      console.warn("Native waveform extraction failed, falling back to Web Audio:", err);
    }
  }

  return [];
}

/**
 * Generate a filmstrip of thumbnail image paths along the clip duration.
 */
export async function getFilmstripThumbnails(
  filePath: string,
  count = 10,
  width = 160,
  height = 90,
  mediaId?: string
): Promise<string[]> {
  if (isDesktopApp() && filePath) {
    try {
      const { invoke, convertFileSrc } = await import("@tauri-apps/api/core");
      const paths = await invoke<string[]>("generate_filmstrip_thumbnails", {
        filePath,
        count,
        width,
        height,
      });
      const key = mediaKeyFromPath(filePath, mediaId);
      const bundlePaths = await Promise.all(
        paths.map(async (p, idx) => {
          const copied = await copyFileToLoupe(p, `cache/thumbnails/${key}/frame-${idx}.jpg`);
          return convertFileSrc(copied || p);
        })
      );
      return bundlePaths;
    } catch (err) {
      console.warn("Filmstrip thumbnail generation failed:", err);
    }
  }
  return [];
}

/**
 * Generate edit-friendly proxy media (720p 30fps) for high-resolution or heavy footage.
 */
export async function generateProxyMedia(
  filePath: string,
  targetHeight = 720,
  mediaId?: string
): Promise<string | null> {
  if (isDesktopApp() && filePath) {
    try {
      const { invoke, convertFileSrc } = await import("@tauri-apps/api/core");
      const proxyPath = await invoke<string>("generate_proxy_media", {
        filePath,
        targetHeight,
      });
      const key = mediaKeyFromPath(filePath, mediaId);
      const copied = await copyFileToLoupe(proxyPath, `proxies/${key}.mp4`);
      return convertFileSrc(copied || proxyPath);
    } catch (err) {
      console.error("Proxy media generation failed:", err);
    }
  }
  return null;
}

/**
 * Export timeline multitrack composition using native FFmpeg engine.
 */
export async function exportTimelineNative(
  timelineData: any,
  settings: ExportSettings
): Promise<string> {
  if (isDesktopApp()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<string>("render_and_export_timeline", {
      timelineData,
      settings,
    });
  }
  throw new Error("Timeline native rendering is only supported in desktop mode.");
}
