import React, { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { toast } from "sonner";
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Download,
  FileCode2,
  Film,
  FolderOpen,
  FolderOutput,
  Loader2,
  ShieldCheck,
  X,
} from "lucide-react";
import { exportTimelineNative, type ExportSettings } from "@/lib/media-engine";
import { buildFramePlan, UnifiedWebGLCompositor } from "@/lib/unified-webgl-compositor";
import { isGlslShaderCode } from "@/lib/webgl-shader-pass";
import {
  getEffectAlphaMaskCanvas,
  getFastPlayableUrl,
  getSubjectAlphaMaskCanvas,
  getTextAlphaMaskCanvas,
  renderForegroundPersonMask,
} from "@/lib/subject-segmentation";
import { resolveStageComposition } from "@/lib/stage-presets";
import { getCutMotionForClip } from "@/lib/motion-engine";
import { isDesktopApp } from "@/lib/platform";
import { flattenComposition, type CreativeElement } from "@/lib/elements";
import {
  exportTimelineToChapters,
  exportTimelineToEdl,
  exportTimelineToFcpxml,
} from "@/lib/nle-export";
import { isPlaceholderMediaClip } from "@/lib/timeline-wireframe";
import type { CaptionCue, CaptionStyleId } from "@/lib/captions-engine";
import { getActiveProject } from "@/lib/project-store";
import { getStoredUserSettings } from "@/lib/ai-service";
import { runOfflineStreamExport, type StreamAudioClipPayload } from "@/lib/offline-stream-export";

const USE_LEGACY_MEDIA_RECORDER_FALLBACK = false;

const LAST_EXPORT_DIR_KEY = "loupe_last_export_dir";

function readSavedExportDir(): string {
  if (typeof localStorage === "undefined") return "~/Movies/Loupe";
  try {
    const saved = localStorage.getItem(LAST_EXPORT_DIR_KEY)?.trim().replace(/[/\\]+$/, "");
    return saved || "~/Movies/Loupe";
  } catch {
    return "~/Movies/Loupe";
  }
}

function saveExportDirFromPath(fullPath: string): void {
  if (typeof localStorage === "undefined") return;
  const idx = Math.max(fullPath.lastIndexOf("/"), fullPath.lastIndexOf("\\"));
  if (idx <= 0) return;
  const dir = fullPath.slice(0, idx).trim().replace(/[/\\]+$/, "");
  if (!dir) return;
  try {
    localStorage.setItem(LAST_EXPORT_DIR_KEY, dir);
  } catch {
    // ignore storage quota errors
  }
}

function requiresCanvasCompositorExport(
  clips: ReadonlyArray<TimelineClip>
): { needed: boolean; reason: string | null } {
  for (const c of clips) {
    if (c.disabled) continue;
    if (c.type === "scene" || c.type === "code" || c.type === "shader" || c.type === "stage") {
      return { needed: true, reason: `Uses ${c.type} layers rendered by the canvas compositor` };
    }
    if (c.matte?.enabled) {
      return { needed: true, reason: `Uses subject matte on "${c.name}"` };
    }
    if (c.type === "effect" || c.type === "adjustment") {
      return { needed: true, reason: `Uses ${c.type} layer "${c.effectConfig?.name || c.name}"` };
    }
    if (c.type === "text" || c.type === "caption" || c.textOverlay?.text) {
      return { needed: true, reason: "Text/caption requires the canvas compositor" };
    }
    if (c.textOverlay?.behindSubject) {
      return { needed: true, reason: "Uses text-behind-subject occlusion" };
    }
    if (
      c.motionTransition ||
      (c.transform?.keyframes && Object.keys(c.transform.keyframes).length > 0) ||
      (typeof c.transform?.rotation === "number" && Math.abs(c.transform.rotation) > 0.01) ||
      (typeof c.cornerRadius === "number" && c.cornerRadius > 0) ||
      (typeof c.speed === "number" && Math.abs(c.speed - 1) > 0.001) ||
      c.reverse ||
      (c.speedRamps && c.speedRamps.length > 0)
    ) {
      return { needed: true, reason: `Uses motion, speed, or transform on "${c.name}"` };
    }
    if (
      (c.type === "video" || c.type === "image") &&
      c.url &&
      !resolveAbsoluteClipFilePath(c.filePath)
    ) {
      return { needed: true, reason: `Clip "${c.name}" is only in browser memory (no local file path)` };
    }
  }
  return { needed: false, reason: null };
}

function resolveAbsoluteClipFilePath(rawPath?: string | null): string | null {
  if (!rawPath || !rawPath.trim()) return null;
  const p = rawPath.trim();
  if (p.startsWith("/") || p.startsWith("~") || /^[A-Za-z]:[\\/]/.test(p)) {
    return p;
  }
  const activeLoc = getActiveProject()?.location?.trim().replace(/[/\\]+$/, "");
  if (!activeLoc) return p;
  const cleanedRel = p.replace(/^[/\\]+/, "");
  return `${activeLoc}/${cleanedRel}`;
}
import type { TimelineClip, TimelineTrack } from "@/types/editor";

interface QcTimeRange {
  start: number;
  end: number;
  duration: number;
}

interface QcIssue {
  kind?: string;
  severity?: string;
  message: string;
}

interface MediaQcReport {
  passed: boolean;
  file_path: string;
  duration_sec: number;
  size_bytes: number;
  integrated_lufs: number | null;
  true_peak_dbtp: number | null;
  lra: number | null;
  black_ranges: QcTimeRange[];
  freeze_ranges: QcTimeRange[];
  silence_ranges: QcTimeRange[];
  issues: QcIssue[];
}

interface ExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  projectName: string;
  clips: TimelineClip[];
  elements?: readonly CreativeElement[];
  tracks: TimelineTrack[];
  aspectRatio: string;
  captionCues?: CaptionCue[];
  captionStyleId?: CaptionStyleId;
}

type ResolutionKey = "1080p" | "4k" | "720p" | "vertical";
type CodecKey = "h264" | "prores" | "vp9" | "mp3" | "wav";

const AUDIO_BITRATE_OPTIONS = [128, 192, 256, 320] as const;

const FPS_OPTIONS: Array<{ value: number; label: string; tag: string }> = [
  { value: 24, label: "24 fps", tag: "Cinema" },
  { value: 30, label: "30 fps", tag: "Standard" },
  { value: 60, label: "60 fps", tag: "Smooth" },
];

const CODEC_OPTIONS: Array<{
  id: CodecKey;
  label: string;
  ext: "mp4" | "mov" | "webm" | "mp3" | "wav";
  tag: string;
  audioOnly?: boolean;
}> = [
  { id: "h264", label: "H.264", ext: "mp4", tag: "MP4" },
  { id: "prores", label: "ProRes 422", ext: "mov", tag: "Master" },
  { id: "vp9", label: "VP9", ext: "webm", tag: "WebM" },
  { id: "mp3", label: "MP3 Audio", ext: "mp3", tag: "Audio", audioOnly: true },
  { id: "wav", label: "WAV Audio", ext: "wav", tag: "Lossless", audioOnly: true },
];

function computeDimensionsForPreset(
  aspectRatio: string,
  resolution: ResolutionKey
): { width: number; height: number } {
  const effectiveAspect = resolution === "vertical" ? "9:16" : aspectRatio;
  if (effectiveAspect === "9:16") {
    if (resolution === "4k") return { width: 2160, height: 3840 };
    if (resolution === "720p") return { width: 720, height: 1280 };
    return { width: 1080, height: 1920 };
  }
  if (effectiveAspect === "1:1") {
    if (resolution === "4k") return { width: 2160, height: 2160 };
    if (resolution === "720p") return { width: 720, height: 720 };
    return { width: 1080, height: 1080 };
  }
  if (effectiveAspect === "21:9") {
    if (resolution === "4k") return { width: 5120, height: 2160 };
    if (resolution === "720p") return { width: 1680, height: 720 };
    return { width: 2560, height: 1080 };
  }
  if (resolution === "4k") return { width: 3840, height: 2160 };
  if (resolution === "720p") return { width: 1280, height: 720 };
  return { width: 1920, height: 1080 };
}

async function renderBrowserWebmExport(params: {
  clips: TimelineClip[];
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  videoBitrateBps: number;
  codec: CodecKey;
  onProgress: (pct: number) => void;
  onFrame?: (renderedCanvas: HTMLCanvasElement, timeSec: number) => void;
}): Promise<Blob> {
  const { clips, width, height, fps, durationSec, videoBitrateBps, codec, onProgress, onFrame } = params;
  if (typeof document === "undefined" || typeof MediaRecorder === "undefined") {
    throw new Error("Browser MediaRecorder is unavailable in this environment.");
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Failed to acquire 2D canvas context for browser export.");

  // Preload image/video elements for clips with URLs.
  // Avoid setting crossOrigin on blob:/data:/tauri/asset.localhost URLs (WKWebView rejects them).
  const needsCorsAttr = (url: string) => {
    if (!/^https?:\/\//i.test(url)) return false;
    try {
      const parsed = new URL(url, window.location.href);
      if (parsed.origin === window.location.origin) return false;
      if (parsed.hostname === "asset.localhost" || parsed.hostname === "tauri.localhost") return false;
      return true;
    } catch {
      return false;
    }
  };

  const mediaMap = new Map<string, HTMLVideoElement | HTMLImageElement>();
  await Promise.all(
    clips.map(async (clip) => {
      const rawUrl = clip.url;
      const resolvedUrl = getFastPlayableUrl(rawUrl) || rawUrl;
      if (!resolvedUrl) return;
      if (clip.type === "image") {
        await new Promise<void>((resolve) => {
          let retried = false;
          const tryLoad = (url: string, withCors: boolean) => {
            const img = new Image();
            if (withCors) img.crossOrigin = "anonymous";
            img.onload = () => {
              mediaMap.set(clip.id, img);
              resolve();
            };
            img.onerror = () => {
              if (withCors && !retried) {
                retried = true;
                tryLoad(url, false);
              } else if (rawUrl && url !== rawUrl && !retried) {
                retried = true;
                tryLoad(rawUrl, needsCorsAttr(rawUrl));
              } else {
                resolve();
              }
            };
            img.src = url;
          };
          tryLoad(resolvedUrl, needsCorsAttr(resolvedUrl));
        });
      } else if (clip.type === "video" || !clip.type) {
        await new Promise<void>((resolve) => {
          let settled = false;
          let retried = false;
          const finish = () => {
            if (settled) return;
            settled = true;
            resolve();
          };
          const timer = setTimeout(finish, 6000);
          const tryLoad = (url: string, withCors: boolean) => {
            const vid = document.createElement("video");
            if (withCors) vid.crossOrigin = "anonymous";
            vid.muted = true;
            vid.playsInline = true;
            vid.preload = "auto";
            const onReady = () => {
              clearTimeout(timer);
              mediaMap.set(clip.id, vid);
              finish();
            };
            vid.onloadeddata = onReady;
            vid.oncanplay = onReady;
            vid.onerror = () => {
              if (withCors && !retried) {
                retried = true;
                tryLoad(url, false);
              } else if (rawUrl && url !== rawUrl && !retried) {
                retried = true;
                tryLoad(rawUrl, needsCorsAttr(rawUrl));
              } else {
                clearTimeout(timer);
                finish();
              }
            };
            vid.src = url;
            try {
              vid.load();
            } catch {
              // ignore
            }
          };
          tryLoad(resolvedUrl, needsCorsAttr(resolvedUrl));
        });
      }
    })
  );

  const preferredMime =
    codec === "h264" && MediaRecorder.isTypeSupported("video/webm;codecs=h264")
      ? "video/webm;codecs=h264"
      : MediaRecorder.isTypeSupported("video/webm;codecs=vp9")
        ? "video/webm;codecs=vp9"
        : "video/webm";
  const mimeType = preferredMime;
  const canvasStream = canvas.captureStream(fps);
  let audioCtx: AudioContext | null = null;
  const combinedStream = new MediaStream([...canvasStream.getVideoTracks()]);

  try {
    if (typeof AudioContext !== "undefined") {
      audioCtx = new AudioContext();
      const dest = audioCtx.createMediaStreamDestination();
      let hasAudioSource = false;
      for (const [, media] of mediaMap.entries()) {
        if (media instanceof HTMLVideoElement) {
          try {
            media.muted = false;
            const src = audioCtx.createMediaElementSource(media);
            src.connect(dest);
            hasAudioSource = true;
          } catch {
            // cross-origin or unattached media
          }
        }
      }
      if (hasAudioSource) {
        dest.stream.getAudioTracks().forEach((tr) => combinedStream.addTrack(tr));
      } else {
        void audioCtx.close();
        audioCtx = null;
      }
    }
  } catch {
    audioCtx = null;
  }

  const recorder = new MediaRecorder(combinedStream, {
    mimeType,
    videoBitsPerSecond: Math.max(500_000, videoBitrateBps),
  });
  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  const totalSec = Math.max(0.5, durationSec);
  const frameIntervalMs = 1000 / Math.max(15, Math.min(60, fps));

  const finished = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => {
      if (audioCtx) void audioCtx.close();
      resolve(new Blob(chunks, { type: mimeType }));
    };
    recorder.onerror = (ev) => {
      if (audioCtx) void audioCtx.close();
      reject(new Error((ev as any)?.error?.message || "MediaRecorder export failed"));
    };
  });

  const compositor = new UnifiedWebGLCompositor(width, height);
  const maskTargetCanvas = document.createElement("canvas");
  maskTargetCanvas.width = Math.min(640, width);
  maskTargetCanvas.height = Math.min(360, height);

  recorder.start(250);
  const startWall = performance.now();

  await new Promise<void>((resolve) => {
    const drawTick = async () => {
      const elapsedSec = (performance.now() - startWall) / 1000;
      const t = Math.min(totalSec, elapsedSec);
      onProgress(Math.min(99, Math.round((t / totalSec) * 100)));

      const plan = buildFramePlan(clips, t);
      for (const layer of plan.visualLayers) {
        const media = mediaMap.get(layer.clip.id);
        if (media instanceof HTMLVideoElement) {
          const speed = layer.clip.speed || 1;
          const targetTime = Math.max(
            0,
            (layer.clip.sourceIn || 0) + (t - layer.clip.start) * speed
          );
          if (Math.abs(media.playbackRate - speed) > 0.01) {
            media.playbackRate = speed;
          }
          if (media.paused && t >= layer.clip.start && t < layer.clip.start + layer.clip.duration) {
            void media.play().catch(() => {});
          }
          if (Math.abs(media.currentTime - targetTime) > 0.35 && Number.isFinite(targetTime)) {
            try {
              media.currentTime = targetTime;
            } catch {
              // ignore seek errors on unready streams
            }
          }
        }
      }

      const primaryVisual = plan.visualLayers[0]?.clip;
      const primaryMedia = primaryVisual ? mediaMap.get(primaryVisual.id) : null;
      const hasScopedFx = plan.effectLayers.some(
        (fx) => fx.clip.effectConfig?.applyTo === "subject" || fx.clip.effectConfig?.applyTo === "background"
      );
      const hasBehindText = plan.textLayers.some((tx) => Boolean(tx.textOverlay?.behindSubject));
      const needsMask = Boolean(
        primaryVisual &&
          primaryMedia &&
          (primaryVisual.matte?.enabled || hasScopedFx || hasBehindText)
      );

      let maskReady = false;
      if (needsMask && primaryVisual && primaryMedia) {
        const allStrokes = primaryVisual.matte?.strokes ?? [];
        const matteStrokes = allStrokes.filter((s) => (s.scope ?? "matte") === "matte");
        const effectStrokes = allStrokes.filter((s) => s.scope === "effect");
        const textStrokes = allStrokes.filter((s) => s.scope === "text");
        const speed = primaryVisual.speed || 1;
        const sourceTime = Math.max(0, (primaryVisual.sourceIn || 0) + (t - primaryVisual.start) * speed);
        maskReady = await renderForegroundPersonMask(primaryMedia, maskTargetCanvas, {
          filePath: primaryVisual.filePath || "",
          timeSec: sourceTime,
          fps,
          mediaKey: primaryVisual.id,
          clipId: primaryVisual.id,
          clipName: primaryVisual.name,
          isPlaying: false,
          previewMode: "scrub",
          quality: "export",
          matteState: primaryVisual.matte
            ? { ...primaryVisual.matte, strokes: matteStrokes }
            : undefined,
          effectStrokes,
          textStrokes,
          computeTextMask: hasBehindText,
        });
      }

      compositor.renderFrame(
        canvas,
        plan,
        (clipId) => mediaMap.get(clipId) ?? null,
        (clipId) => {
          const vc = plan.visualLayers.find((l) => l.clip.id === clipId)?.clip;
          return vc?.matte?.enabled && maskReady ? getSubjectAlphaMaskCanvas() : null;
        },
        maskReady
          ? {
              effectMask: hasScopedFx ? getEffectAlphaMaskCanvas() : null,
              textInvertedMask: hasBehindText ? getTextAlphaMaskCanvas() : null,
            }
          : undefined
      );
      onFrame?.(canvas, t);

      if (elapsedSec >= totalSec) {
        onProgress(100);
        for (const [, media] of mediaMap.entries()) {
          if (media instanceof HTMLVideoElement && !media.paused) {
            media.pause();
          }
        }
        resolve();
        return;
      }
      setTimeout(drawTick, frameIntervalMs);
    };
    void drawTick();
  });

  recorder.stop();
  combinedStream.getTracks().forEach((tr) => tr.stop());
  return finished;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  isOpen,
  onClose,
  projectName,
  clips,
  elements,
  tracks,
  aspectRatio,
  captionCues,
  captionStyleId,
}) => {
  const [resolution, setResolution] = useState<ResolutionKey>(
    aspectRatio === "9:16" ? "vertical" : "1080p"
  );
  const [fps, setFps] = useState<number>(30);
  const [codec, setCodec] = useState<CodecKey>("h264");
  const bitrateEditedRef = useRef<boolean>(false);
  const recommendedBitrateMbps = (res: ResolutionKey, targetFps: number, vt: boolean) => {
    const base =
      res === "4k"
        ? targetFps >= 50
          ? 50
          : 35
        : res === "720p"
          ? targetFps >= 50
            ? 8
            : 5
          : targetFps >= 50
            ? 14
            : 8;
    return Math.min(120, Math.round(vt ? base * 1.25 : base));
  };
  const [bitrateMbps, setBitrateMbps] = useState<number>(() =>
    recommendedBitrateMbps(
      aspectRatio === "9:16" ? "vertical" : "1080p",
      30,
      getStoredUserSettings().hardwareAcceleration !== false
    )
  );
  const bitrate = bitrateMbps * 1000;
  const [audioBitrateKbps, setAudioBitrateKbps] = useState<number>(192);
  const isAudioOnly = codec === "mp3" || codec === "wav";
  const [tenBitColor, setTenBitColor] = useState<boolean>(false);
  const [hardwareAccel, setHardwareAccel] = useState<boolean>(
    () => getStoredUserSettings().hardwareAcceleration !== false
  );
  useEffect(() => {
    if (bitrateEditedRef.current) return;
    setBitrateMbps(recommendedBitrateMbps(resolution, fps, hardwareAccel && codec === "h264" && !tenBitColor));
  }, [resolution, fps, hardwareAccel, codec, tenBitColor]);
  const [previewTimeSec, setPreviewTimeSec] = useState<number>(0);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewThumbUrl = useMemo(() => {
    const firstVisual = clips.find((c) => c.type !== "audio" && (c.thumbnailUrl || c.url));
    return firstVisual?.thumbnailUrl || (firstVisual?.type === "image" ? firstVisual.url : undefined);
  }, [clips]);
  const [outputPath, setOutputPath] = useState<string>(() => {
    const cleanName = projectName.toLowerCase().replace(/[^a-z0-9_-]/g, "_") || "loupe_export";
    return `${readSavedExportDir()}/${cleanName}_export.mp4`;
  });
  const [nleFeedback, setNleFeedback] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [exportProgress, setExportProgress] = useState<number>(0);
  const [exportResult, setExportResult] = useState<{
    success: boolean;
    path?: string;
    downloadUrl?: string;
    downloadName?: string;
    error?: string;
  } | null>(null);
  const [isRunningQc, setIsRunningQc] = useState<boolean>(false);
  const [qcReport, setQcReport] = useState<MediaQcReport | null>(null);
  const [qcError, setQcError] = useState<string | null>(null);
  const lastBlobUrlRef = useRef<string | null>(null);
  const cancelRequestedRef = useRef<boolean>(false);

  useEffect(() => {
    return () => {
      if (lastBlobUrlRef.current) {
        URL.revokeObjectURL(lastBlobUrlRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    if (aspectRatio === "9:16") {
      setResolution("vertical");
    }
    const cleanName = projectName.toLowerCase().replace(/[^a-z0-9_-]/g, "_") || "loupe_export";
    const ext = CODEC_OPTIONS.find((c) => c.id === codec)?.ext ?? "mp4";
    const savedDir = readSavedExportDir();
    setOutputPath((prev) => {
      const idx = Math.max(prev.lastIndexOf("/"), prev.lastIndexOf("\\"));
      const currentDir = idx > 0 ? prev.slice(0, idx) : savedDir;
      const targetDir = currentDir || savedDir;
      return `${targetDir}/${cleanName}_export.${ext}`;
    });
  }, [isOpen, projectName, aspectRatio, codec]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isExporting) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, isExporting, onClose]);

  const handleSelectCodec = (nextCodec: CodecKey) => {
    setCodec(nextCodec);
    const ext = CODEC_OPTIONS.find((c) => c.id === nextCodec)?.ext ?? "mp4";
    setOutputPath((prev) => prev.replace(/\.(mp4|mov|webm|mp3|wav)$/i, "") + `.${ext}`);
  };

  const handleBrowseOutputPath = async () => {
    const ext = CODEC_OPTIONS.find((c) => c.id === codec)?.ext ?? "mp4";
    const suggestedName =
      outputPath.split(/[/\\]/).pop() ||
      `${projectName.toLowerCase().replace(/[^a-z0-9_-]/g, "_") || "loupe_export"}.${ext}`;
    if (typeof window !== "undefined" && typeof (window as any).showSaveFilePicker === "function") {
      try {
        const handle = await (window as any).showSaveFilePicker({
          suggestedName,
          types: [
            {
              description: `${codec.toUpperCase()} Video`,
              accept: { "video/*": [`.${ext}`] },
            },
          ],
        });
        if (handle?.name) {
          const dir = outputPath.includes("/") ? outputPath.slice(0, outputPath.lastIndexOf("/") + 1) : "/tmp/";
          setOutputPath(`${dir}${handle.name}`);
        }
      } catch {
        // user cancelled picker
      }
      return;
    }
    if (isDesktopApp()) {
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        const dir = await invoke<string | null>("pick_directory");
        if (dir) {
          const cleanDir = dir.replace(/[/\\]+$/, "");
          const sep = dir.includes("\\") ? "\\" : "/";
          const nextPath = `${cleanDir}${sep}${suggestedName}`;
          setOutputPath(nextPath);
          saveExportDirFromPath(nextPath);
        }
      } catch {
        // picker unavailable or cancelled
      }
    }
  };

  const resolveDimensions = () => computeDimensionsForPreset(aspectRatio, resolution);

  const resolutionPresets = useMemo(
    () =>
      (
        [
          { id: "1080p", label: "1080p HD" },
          { id: "4k", label: "4K UHD" },
          { id: "720p", label: "720p Proxy" },
          { id: "vertical", label: "9:16 Reel" },
        ] as const
      ).map((p) => {
        const d = computeDimensionsForPreset(aspectRatio, p.id);
        return { ...p, dims: `${d.width}×${d.height}` };
      }),
    [aspectRatio]
  );

  const unboundSlots = useMemo(
    () => clips.filter((c) => isPlaceholderMediaClip(c)),
    [clips]
  );

  const telemetry = useMemo(() => {
    const durationSec = clips.reduce(
      (max, c) => Math.max(max, (c.start || 0) + (c.duration || 0)),
      0
    );
    const activeTracks = tracks.filter((t) => !t.hidden).length;
    const { width: estW, height: estH } = resolveDimensions();
    const proresKbps = Math.round(
      220000 * ((estW * estH * fps) / (1920 * 1080 * 30))
    );
    const totalKbps =
      codec === "wav"
        ? 1536
        : codec === "mp3"
          ? audioBitrateKbps
          : codec === "prores"
            ? (proresKbps + audioBitrateKbps) * 1.02
            : (bitrate + audioBitrateKbps) * 1.02;
    const estMb = Math.max(0.1, (totalKbps * Math.max(1, durationSec)) / 8192);
    return {
      durationSec,
      activeTracks,
      clipCount: clips.length,
      estSizeLabel: estMb >= 100 ? `~${Math.round(estMb)} MB` : `~${estMb.toFixed(1)} MB`,
    };
  }, [clips, tracks, bitrate, audioBitrateKbps, codec, resolution, fps]);

  const handleDownloadNle = (format: "edl" | "fcpxml" | "chapters") => {
    const safeName = projectName.toLowerCase().replace(/[^a-z0-9_-]/g, "_") || "loupe_timeline";
    const { width, height } = resolveDimensions();
    let content = "";
    let filename = `${safeName}.txt`;
    let mimeType = "text/plain;charset=utf-8";

    if (format === "edl") {
      content = exportTimelineToEdl(clips, projectName, fps);
      filename = `${safeName}.edl`;
    } else if (format === "fcpxml") {
      content = exportTimelineToFcpxml(clips, { projectName, width, height, fps });
      filename = `${safeName}.fcpxml`;
      mimeType = "application/xml;charset=utf-8";
    } else {
      content = exportTimelineToChapters(clips);
      filename = `${safeName}_chapters.txt`;
    }

    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setNleFeedback(`Downloaded ${filename}`);
    setTimeout(() => setNleFeedback(null), 2500);
  };

  const handleStartExport = async () => {
    if (unboundSlots.length > 0) {
      setExportResult({
        success: false,
        error: `Fill ${unboundSlots.length} empty video slot${unboundSlots.length === 1 ? "" : "s"} before rendering.`,
      });
      return;
    }

    setIsExporting(true);
    setExportProgress(0);
    setExportResult(null);
    setQcReport(null);
    setQcError(null);

    const { width, height } = resolveDimensions();

    const settings: ExportSettings = {
      output_path: outputPath,
      width,
      height,
      fps,
      video_bitrate_kbps: bitrate,
      format: codec === "prores" ? "mov" : codec === "vp9" ? "webm" : "mp4",
      codec,
      ten_bit: isDesktopApp() ? tenBitColor : false,
    };

    const slotPlacementByClipId: Record<string, { draw_rect: any; clip_rect: any }> = {};
    for (const c of clips) {
      if (c.stageSlots && c.stageSlots.length > 0) {
        const resolved = resolveStageComposition(c.stageSlots, clips, width, height, c.start);
        for (const r of resolved) {
          if (r.sourceClipId) {
            slotPlacementByClipId[r.sourceClipId] = {
              draw_rect: r.draw_rect,
              clip_rect: r.clip_rect,
            };
          }
        }
      }
    }

    const clipsMap: Record<string, any> = {};
    for (const c of clips) {
      clipsMap[c.id] = {
        id: c.id,
        name: c.name,
        asset_id: c.id,
        track_id: c.trackId || (c.type === "audio" ? "a1" : "v1"),
        clip_type: c.type === "audio" ? "audio" : "video",
        timeline_range: { start: c.start, duration: c.duration },
        source_range: { start: c.sourceIn || c.offset || 0, duration: c.duration },
        speed: c.speed || 1.0,
        volume: c.volume ?? 1.0,
        linked_clip_id: c.linkedClipId || null,
        color: c.color || "#3b82f6",
        muted: c.muted || false,
        disabled: c.disabled || false,
        file_path: resolveAbsoluteClipFilePath(c.filePath),
        transform: c.transform || null,
        motion_transition: c.motionTransition || null,
        motion_samples:
          c.motionTransition || clips.some((n) => n.id !== c.id && n.motionTransition)
            ? [0, 0.25, 0.5, 0.75, 1].map((frac) => {
                const sampleTime = c.start + c.duration * frac;
                return {
                  t: sampleTime,
                  eval: getCutMotionForClip(c, clips, sampleTime),
                };
              })
            : null,
        color_grade: c.colorGrade || null,
        text_overlay: c.textOverlay || null,
        matte: c.matte || null,
        effect_config: c.effectConfig || null,
        slot_placement: slotPlacementByClipId[c.id] || null,
        stage_slots: c.stageSlots || null,
        resolved_composition:
          c.stageSlots && c.stageSlots.length > 0
            ? resolveStageComposition(c.stageSlots, clips, width, height, c.start)
            : null,
      };
    }

    let flattenedOverlays: Array<Record<string, unknown>> = [];
    if (elements && elements.length > 0) {
      const clipById = new Map(clips.map((c) => [c.id, c]));
      const sanitizedElements = elements.filter((el) => {
        const matchingClip = clipById.get(el.id);
        if (
          matchingClip &&
          (matchingClip.type === "effect" ||
            matchingClip.type === "shader" ||
            matchingClip.type === "code" ||
            matchingClip.type === "adjustment" ||
            matchingClip.type === "transition")
        ) {
          return false;
        }
        return true;
      });
      const flat = flattenComposition(sanitizedElements, { width, height, fps });
      if (flat.errors.length > 0 || flat.unsupportedElements.length > 0 || flat.missingAssets.length > 0) {
        const reasons = [
          ...flat.errors,
          ...flat.missingAssets.map((m) => `${m.elementId}: ${m.reason}`),
          ...flat.unsupportedElements.map((u) => `${u.elementId} (${u.type}): ${u.reason}`),
        ];
        setExportResult({
          success: false,
          error: `Export preflight failed: ${reasons.join("; ")}`,
        });
        setIsExporting(false);
        return;
      }
      flattenedOverlays = flat.visualLayers
        .filter((l) => l.elementType === "shape" || l.elementType === "text" || l.elementType === "image")
        .map((l) => ({
          id: l.id,
          kind: l.elementType,
          start: l.start,
          duration: l.duration,
          z_order: l.zOrder,
          x: l.worldTransform.x,
          y: l.worldTransform.y,
          scale_x: l.worldTransform.scaleX,
          scale_y: l.worldTransform.scaleY,
          rotation: l.worldTransform.rotation,
          opacity: l.opacity,
          src: l.src ?? null,
          fit: l.fit ?? null,
          shape_kind: l.shapeKind ?? null,
          width: l.width ?? null,
          height: l.height ?? null,
          fill: l.fill ?? null,
          stroke: l.stroke ?? null,
          stroke_width: l.strokeWidth ?? null,
          corner_radius: l.cornerRadius ?? null,
          text: l.text ?? null,
          font_family: l.fontFamily ?? null,
          font_size: l.fontSize ?? null,
          color: l.color ?? null,
          text_align: l.textAlign ?? null,
          content_hash: l.contentHash,
        }));
    }

    const timelineData = {
      id: "export_tl",
      name: projectName,
      timebase_fps: fps,
      tracks: tracks.map((t, idx) => ({
        id: t.id,
        name: t.name,
        track_type: t.type === "audio" ? "audio" : "video",
        index: idx,
        muted: t.muted || false,
        solo: t.solo || false,
        locked: t.locked || false,
        visible: !t.hidden,
        volume: t.volume ?? 1.0,
      })),
      clips: clipsMap,
      overlays: flattenedOverlays,
    };

    const streamAudioClips: StreamAudioClipPayload[] = [];
    const trackMap = new Map(tracks.map((t) => [t.id, t]));
    for (const clip of clips) {
      if (clip.disabled || clip.muted) continue;
      if (clip.type !== "audio" && clip.type !== "video") continue;
      const track = trackMap.get(clip.trackId);
      if (track?.muted) continue;
      const absPath = resolveAbsoluteClipFilePath(clip.filePath);
      if (!absPath) continue;
      const vol = (clip.volume ?? 1.0) * (track?.volume ?? 1.0);
      if (!Number.isFinite(vol) || vol <= 0.0001) continue;
      streamAudioClips.push({
        file_path: absPath,
        start: Math.max(0, clip.start),
        duration: Math.max(0.05, clip.duration),
        source_in: Math.max(0, clip.offset ?? clip.sourceIn ?? 0),
        volume: vol,
        speed: clip.speed || 1.0,
        fade_in: clip.audioFadeIn ?? clip.fadeIn ?? null,
        fade_out: clip.audioFadeOut ?? clip.fadeOut ?? null,
      });
    }

    const compositorRoute = requiresCanvasCompositorExport(clips);
    if (!compositorRoute.needed && captionCues?.length) {
      compositorRoute.needed = true;
      compositorRoute.reason = "Captions require the canvas compositor";
    }
    cancelRequestedRef.current = false;
    try {
      if (isDesktopApp() && isAudioOnly) {
        const chosenDirIdx = Math.max(outputPath.lastIndexOf("/"), outputPath.lastIndexOf("\\"));
        const chosenDir = chosenDirIdx > 0 ? outputPath.slice(0, chosenDirIdx) : readSavedExportDir();
        const chosenSep = chosenDir.includes("\\") ? "\\" : "/";
        const chosenBase = (
          outputPath.split(/[/\\]/).pop() ||
          `${projectName.toLowerCase().replace(/[^a-z0-9_-]/g, "_") || "loupe_export"}.${codec}`
        ).replace(/\.(mp4|mov|webm|mp3|wav)$/i, "");
        const targetPath = `${chosenDir}${chosenSep}${chosenBase || "loupe_export"}.${codec}`;

        setExportProgress(25);
        const { invoke } = await import("@tauri-apps/api/core");
        const rendered = await invoke<string>("export_audio_only", {
          outputPath: targetPath,
          format: codec,
          durationSec: telemetry.durationSec,
          audioBitrateKbps,
          audioClips: streamAudioClips,
        });
        setExportProgress(100);
        setExportResult({ success: true, path: rendered });
        toast.success(`Exported audio to ${rendered}`);
      } else if (isDesktopApp() && !compositorRoute.needed) {
        const rendered = await exportTimelineNative(timelineData, settings);
        setExportResult({ success: true, path: rendered });
        toast.success(`Exported to ${rendered}`);

        setIsRunningQc(true);
        try {
          const { invoke } = await import("@tauri-apps/api/core");
          const report = await invoke<MediaQcReport>("run_media_qc", {
            filePath: rendered,
            targetLufs: -14,
          });
          setQcReport(report);
        } catch (qcErr: any) {
          setQcError(qcErr?.message || String(qcErr));
        } finally {
          setIsRunningQc(false);
        }
      } else if (isDesktopApp() && !USE_LEGACY_MEDIA_RECORDER_FALLBACK) {
        const chosenExt = CODEC_OPTIONS.find((c) => c.id === codec)?.ext ?? "mp4";
        const chosenDirIdx = Math.max(outputPath.lastIndexOf("/"), outputPath.lastIndexOf("\\"));
        const chosenDir = chosenDirIdx > 0 ? outputPath.slice(0, chosenDirIdx) : readSavedExportDir();
        const chosenSep = chosenDir.includes("\\") ? "\\" : "/";
        const chosenBase = (
          outputPath.split(/[/\\]/).pop() ||
          `${projectName.toLowerCase().replace(/[^a-z0-9_-]/g, "_") || "loupe_export"}.${chosenExt}`
        ).replace(/\.(mp4|mov|webm|mp3|wav)$/i, "");
        const targetPath = `${chosenDir}${chosenSep}${chosenBase || "loupe_export"}.${chosenExt}`;

        const rendered = await runOfflineStreamExport({
          clips,
          audioClips: streamAudioClips,
          trackOrderIds: tracks.map((t) => t.id),
          captionCues,
          captionStyleId,
          outputPath: targetPath,
          width,
          height,
          fps,
          durationSec: telemetry.durationSec,
          videoBitrateKbps: bitrate,
          audioBitrateKbps,
          codec,
          tenBit: tenBitColor,
          hardwareAccel,
          isCancelled: () => cancelRequestedRef.current,
          onProgress: (pct) => setExportProgress(pct),
          onFrame: (renderedCanvas, t) => {
            setPreviewTimeSec(t);
            const target = previewCanvasRef.current;
            if (!target) return;
            const pctx = target.getContext("2d");
            if (!pctx) return;
            pctx.clearRect(0, 0, target.width, target.height);
            pctx.drawImage(renderedCanvas, 0, 0, target.width, target.height);
          },
        });
        setExportResult({ success: true, path: rendered });
        toast.success(`Exported to ${rendered}`);
      } else {
        const blob = await renderBrowserWebmExport({
          clips,
          width,
          height,
          fps,
          durationSec: telemetry.durationSec,
          videoBitrateBps: bitrate * 1000,
          codec,
          onProgress: setExportProgress,
          onFrame: (renderedCanvas, t) => {
            setPreviewTimeSec(t);
            const target = previewCanvasRef.current;
            if (!target) return;
            const pctx = target.getContext("2d");
            if (!pctx) return;
            pctx.clearRect(0, 0, target.width, target.height);
            pctx.drawImage(renderedCanvas, 0, 0, target.width, target.height);
          },
        });
        if (lastBlobUrlRef.current) {
          URL.revokeObjectURL(lastBlobUrlRef.current);
        }
        const blobUrl = URL.createObjectURL(blob);
        lastBlobUrlRef.current = blobUrl;
        const chosenDirIdx = Math.max(outputPath.lastIndexOf("/"), outputPath.lastIndexOf("\\"));
        const chosenDir = chosenDirIdx > 0 ? outputPath.slice(0, chosenDirIdx) : readSavedExportDir();
        const chosenSep = chosenDir.includes("\\") ? "\\" : "/";
        const chosenBase = (
          outputPath.split(/[/\\]/).pop() ||
          `${projectName.toLowerCase().replace(/[^a-z0-9_-]/g, "_") || "loupe_export"}.webm`
        ).replace(/\.(mp4|mov|webm)$/i, "");
        const safeName = `${chosenBase || "loupe_export"}.webm`;

        if (isDesktopApp()) {
          const targetPath = `${chosenDir}${chosenSep}${safeName}`;
          const bytes = Array.from(new Uint8Array(await blob.arrayBuffer()));
          const { invoke } = await import("@tauri-apps/api/core");
          const savedPath = await invoke<string>("save_exported_bytes", {
            outputPath: targetPath,
            bytes,
          });
          setExportResult({
            success: true,
            path: savedPath,
            downloadUrl: blobUrl,
            downloadName: safeName,
          });
          toast.success(`Exported to ${savedPath}`);
        } else {
          const link = document.createElement("a");
          link.href = blobUrl;
          link.download = safeName;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          setExportResult({
            success: true,
            path: safeName,
            downloadUrl: blobUrl,
            downloadName: safeName,
          });
          toast.success(`Downloaded ${safeName}`);
        }
      }
    } catch (err: any) {
      const msg = err?.message || String(err);
      if (/cancelled by user/i.test(msg)) {
        setExportResult({ success: false, error: "Export cancelled" });
        toast.info("Export cancelled");
      } else {
        setExportResult({ success: false, error: msg });
        toast.error(`Export failed: ${msg}`);
      }
    } finally {
      setIsExporting(false);
    }
  };

  const { width, height } = resolveDimensions();
  const isVerticalFrame = height > width;
  const isDesktop = isDesktopApp();

  useEffect(() => {
    if (!isOpen || isExporting || !previewCanvasRef.current) return;
    let cancelled = false;
    const canvas = previewCanvasRef.current;
    const pw = 480;
    const ph = Math.max(160, Math.round((pw * height) / Math.max(1, width)));
    canvas.width = pw;
    canvas.height = ph;

    const plan = buildFramePlan(clips, previewTimeSec);
    const needed = plan.visualLayers
      .map((l) => l.clip)
      .filter((c) => c.url && (c.type === "video" || c.type === "image" || !c.type));

    const compositor = new UnifiedWebGLCompositor(pw, ph);
    const mediaMap = new Map<string, HTMLVideoElement | HTMLImageElement>();

    const renderNow = async () => {
      if (cancelled || !previewCanvasRef.current) return;
      const primaryVisual = plan.visualLayers[0]?.clip;
      const primaryMedia = primaryVisual ? mediaMap.get(primaryVisual.id) : null;
      const hasScopedFx = plan.effectLayers.some(
        (fx) => fx.clip.effectConfig?.applyTo === "subject" || fx.clip.effectConfig?.applyTo === "background"
      );
      const hasBehindText = plan.textLayers.some((tx) => Boolean(tx.textOverlay?.behindSubject));
      let maskReady = false;
      if (primaryVisual && primaryMedia && (primaryVisual.matte?.enabled || hasScopedFx || hasBehindText)) {
        const maskTarget = document.createElement("canvas");
        maskTarget.width = pw;
        maskTarget.height = ph;
        const allStrokes = primaryVisual.matte?.strokes ?? [];
        const matteStrokes = allStrokes.filter((s) => (s.scope ?? "matte") === "matte");
        const effectStrokes = allStrokes.filter((s) => s.scope === "effect");
        const textStrokes = allStrokes.filter((s) => s.scope === "text");
        const speed = primaryVisual.speed || 1;
        const sourceTime = Math.max(0, (primaryVisual.sourceIn || 0) + (previewTimeSec - primaryVisual.start) * speed);
        maskReady = await renderForegroundPersonMask(
          primaryMedia,
          maskTarget,
          primaryVisual.id,
          {
            filePath: primaryVisual.filePath || "",
            timeSec: sourceTime,
            fps,
            mediaKey: primaryVisual.id,
            clipId: primaryVisual.id,
            clipName: primaryVisual.name,
            isPlaying: false,
            previewMode: "scrub",
            quality: "preview",
            matteState: primaryVisual.matte
              ? { ...primaryVisual.matte, strokes: matteStrokes }
              : undefined,
            effectStrokes,
            textStrokes,
            computeTextMask: hasBehindText,
          }
        );
      }
      if (cancelled || !previewCanvasRef.current) return;
      compositor.renderFrame(
        previewCanvasRef.current,
        plan,
        (id) => mediaMap.get(id) ?? null,
        (clipId) => {
          const vc = plan.visualLayers.find((l) => l.clip.id === clipId)?.clip;
          return vc?.matte?.enabled && maskReady ? getSubjectAlphaMaskCanvas() : null;
        },
        maskReady
          ? {
              effectMask: hasScopedFx ? getEffectAlphaMaskCanvas() : null,
              textInvertedMask: hasBehindText ? getTextAlphaMaskCanvas() : null,
            }
          : undefined
      );
    };

    void renderNow();
    if (needed.length === 0) return;

    Promise.all(
      needed.map(
        (clip) =>
          new Promise<void>((resolve) => {
            const resolvedUrl = getFastPlayableUrl(clip.url) || clip.url;
            if (!resolvedUrl) {
              resolve();
              return;
            }
            if (clip.type === "image") {
              const img = new Image();
              img.crossOrigin = "anonymous";
              img.onload = () => {
                mediaMap.set(clip.id, img);
                resolve();
              };
              img.onerror = () => resolve();
              img.src = resolvedUrl;
            } else {
              const vid = document.createElement("video");
              vid.crossOrigin = "anonymous";
              vid.muted = true;
              vid.playsInline = true;
              vid.preload = "auto";
              const targetT = Math.max(
                0,
                (clip.sourceIn || 0) + (previewTimeSec - clip.start) * (clip.speed || 1)
              );
              const finish = () => {
                mediaMap.set(clip.id, vid);
                resolve();
              };
              vid.onseeked = finish;
              vid.onloadeddata = () => {
                if (Math.abs(vid.currentTime - targetT) > 0.05 && Number.isFinite(targetT)) {
                  try {
                    vid.currentTime = targetT;
                  } catch {
                    finish();
                  }
                } else {
                  finish();
                }
              };
              vid.onerror = () => resolve();
              vid.src = resolvedUrl;
              setTimeout(() => resolve(), 900);
            }
          })
      )
    ).then(() => void renderNow());

    return () => {
      cancelled = true;
    };
  }, [isOpen, isExporting, clips, previewTimeSec, width, height]);

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-8">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={() => {
              if (!isExporting) onClose();
            }}
            className="absolute inset-0 bg-black/60 backdrop-blur-[2px]"
          />

          <motion.div
            initial={{ scale: 0.98, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.98, opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="relative z-10 w-full max-w-5xl max-h-[calc(100vh-48px)] bg-[#14151a] border border-[#24252d] rounded-2xl shadow-2xl flex flex-col overflow-hidden select-none"
          >
            {/* Header */}
            <div className="px-6 py-3.5 border-b border-[#24252d] flex items-center justify-between bg-[#14151a] shrink-0">
              <div className="w-8" />
              <div className="flex items-center gap-2">
                <ArrowUpRight className="w-3.5 h-3.5" style={{ color: "var(--loupe-accent, #38bdf8)" }} />
                <h2 className="text-xs font-semibold text-zinc-100">Export</h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                disabled={isExporting}
                title="Close (Esc)"
                className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] transition disabled:opacity-40 cursor-pointer"
              >
                <X className="w-4 h-4" strokeWidth={1.5} />
              </button>
            </div>

            {/* 3-Column Body */}
            <div className="flex-1 min-h-0 overflow-y-auto p-6 space-y-5">
              {unboundSlots.length > 0 && (
                <div className="p-3 rounded-lg bg-amber-950/25 border border-amber-500/35 text-xs text-amber-200 flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" strokeWidth={1.5} />
                  <div className="space-y-0.5">
                    <div className="font-medium">
                      {unboundSlots.length} empty video {unboundSlots.length === 1 ? "slot" : "slots"}
                    </div>
                    <p className="text-[11px] text-amber-200/80">
                      Drop video media onto every dashed slot on the timeline before rendering.
                    </p>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start">
                {/* Left Column: Preview & Summary */}
                <div className="space-y-5">
                  <div className="space-y-2.5">
                    <h3 className="text-xs font-semibold text-zinc-100">Preview</h3>
                    <div className="rounded-xl overflow-hidden bg-[#0e0f13] border border-[#24252d] aspect-video flex items-center justify-center relative">
                      <canvas
                        ref={previewCanvasRef}
                        className="w-full h-full object-contain"
                      />
                      {!previewThumbUrl && clips.length === 0 && (
                        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 text-zinc-500 pointer-events-none">
                          <Film className="w-6 h-6" strokeWidth={1.4} />
                          <span className="text-[11px] font-mono">{width}×{height}</span>
                        </div>
                      )}
                    </div>
                    <div className="space-y-2">
                      {(() => {
                        const maxDur = Math.max(0.1, telemetry.durationSec);
                        const pct = isExporting
                          ? exportProgress
                          : Math.min(100, Math.max(0, (previewTimeSec / maxDur) * 100));
                        return (
                          <div className="relative h-4 flex items-center group">
                            <div className="w-full h-1 rounded-full bg-[#24252d] overflow-hidden">
                              <div
                                className="h-full rounded-full transition-[width] duration-75"
                                style={{
                                  width: `${pct}%`,
                                  backgroundColor: "var(--loupe-accent, #38bdf8)",
                                }}
                              />
                            </div>
                            {!isExporting && (
                              <div
                                className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full bg-white shadow border border-black/40 pointer-events-none transition-transform group-hover:scale-125"
                                style={{ left: `${pct}%` }}
                              />
                            )}
                            {!isExporting && (
                              <input
                                type="range"
                                min={0}
                                max={maxDur}
                                step={0.05}
                                value={Math.min(previewTimeSec, maxDur)}
                                onChange={(e) => setPreviewTimeSec(Number(e.target.value))}
                                aria-label="Preview scrub position"
                                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                              />
                            )}
                          </div>
                        );
                      })()}
                      <div className="flex items-center justify-between text-[10.5px] font-mono text-zinc-500 tabular-nums">
                        <span>
                          00:00:{(isExporting ? (exportProgress / 100) * telemetry.durationSec : previewTimeSec).toFixed(2).padStart(5, "0")} / 00:00:{telemetry.durationSec.toFixed(2).padStart(5, "0")}
                        </span>
                        {isExporting && (
                          <span className="text-zinc-300">Rendering {exportProgress}%</span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2 pt-2 border-t border-[#24252d]">
                    <h3 className="text-xs font-semibold text-zinc-100">Summary</h3>
                    <div className="rounded-xl bg-[#17181f] border border-[#24252d] divide-y divide-[#24252d] text-xs">
                      <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                        <span className="text-zinc-400">Format</span>
                        <span className="font-mono text-[11px] text-zinc-200 tabular-nums">
                          {isAudioOnly
                            ? codec === "wav"
                              ? "WAV · 48 kHz · 16-bit PCM Stereo"
                              : `MP3 · 48 kHz · ${audioBitrateKbps} kbps Stereo`
                            : codec === "prores"
                              ? `${width} × ${height} · ${fps} fps · PRORES 422 HQ · ${audioBitrateKbps}k`
                              : `${width} × ${height} · ${fps} fps · ${codec.toUpperCase()} · ${bitrateMbps}M · ${audioBitrateKbps}k${isDesktop && tenBitColor ? " · 10-bit" : ""}`}
                        </span>
                      </div>
                      <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                        <span className="text-zinc-400">Duration</span>
                        <span className="font-mono text-[11px] text-zinc-200 tabular-nums">
                          {telemetry.durationSec.toFixed(1)}s ({telemetry.estSizeLabel})
                        </span>
                      </div>
                      <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                        <span className="text-zinc-400">Contents</span>
                        <span className="font-mono text-[11px] text-zinc-200 tabular-nums">
                          {telemetry.clipCount} clips · {telemetry.activeTracks} tracks
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Middle Column: Output */}
                <div className="space-y-3">
                  <h3 className="text-xs font-semibold text-zinc-100">Output</h3>
                  <div className="space-y-2.5 text-xs">
                    <div className="flex items-center justify-between gap-3 py-1">
                      <span className="text-zinc-400">Format</span>
                      <select
                        value={codec}
                        onChange={(e) => handleSelectCodec(e.target.value as CodecKey)}
                        className="w-44 h-8 px-2.5 rounded-lg bg-[#17181f] border border-[#24252d] text-xs text-zinc-100 focus:outline-none cursor-pointer"
                      >
                        {CODEC_OPTIONS.map((opt) => (
                          <option
                            key={opt.id}
                            value={opt.id}
                            disabled={!isDesktop && (opt.id === "prores" || opt.audioOnly)}
                          >
                            {opt.label} ({!isDesktop && (opt.id === "prores" || opt.audioOnly) ? "Desktop only" : opt.tag})
                          </option>
                        ))}
                      </select>
                    </div>

                    {!isAudioOnly && (
                      <>
                        <div className="flex items-center justify-between gap-3 py-1">
                          <span className="text-zinc-400">Resolution</span>
                          <select
                            value={resolution}
                            onChange={(e) => setResolution(e.target.value as ResolutionKey)}
                            className="w-44 h-8 px-2.5 rounded-lg bg-[#17181f] border border-[#24252d] text-xs text-zinc-100 focus:outline-none cursor-pointer"
                          >
                            {resolutionPresets.map((opt) => (
                              <option key={opt.id} value={opt.id}>
                                {opt.label} ({opt.dims})
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="flex items-center justify-between gap-3 py-1">
                          <span className="text-zinc-400">Frame rate</span>
                          <select
                            value={fps}
                            onChange={(e) => setFps(Number(e.target.value))}
                            className="w-44 h-8 px-2.5 rounded-lg bg-[#17181f] border border-[#24252d] text-xs text-zinc-100 focus:outline-none cursor-pointer"
                          >
                            {FPS_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label} ({opt.tag})
                              </option>
                            ))}
                          </select>
                        </div>

                        {codec === "prores" ? (
                          <div className="flex items-center justify-between gap-3 py-1">
                            <span className="text-zinc-400">Profile</span>
                            <span className="w-44 text-right text-[11px] font-mono text-zinc-300">
                              422 HQ · Fixed quality
                            </span>
                          </div>
                        ) : (
                          <div className="space-y-1 py-1">
                            <div className="flex items-center justify-between gap-3">
                              <span className="text-zinc-400">Bitrate</span>
                              <div className="w-44 flex items-center gap-1.5">
                                <input
                                  type="number"
                                  min={2}
                                  max={120}
                                  value={bitrateMbps}
                                  onChange={(e) => {
                                    bitrateEditedRef.current = true;
                                    setBitrateMbps(Math.max(2, Math.min(120, Number(e.target.value) || 8)));
                                  }}
                                  className="flex-1 min-w-0 h-8 px-2.5 rounded-lg bg-[#17181f] border border-[#24252d] text-xs font-mono text-zinc-100 focus:outline-none"
                                />
                                <span className="h-8 px-2.5 rounded-lg bg-[#17181f] border border-[#24252d] text-[11px] text-zinc-400 flex items-center">
                                  Mbps
                                </span>
                              </div>
                            </div>
                            {codec === "h264" && isDesktop && !tenBitColor && hardwareAccel && (
                              <p className="text-[10px] text-zinc-500 text-right">
                                VideoToolbox is fast; raise bitrate ~1.5x for x264-equivalent quality.
                              </p>
                            )}
                          </div>
                        )}
                      </>
                    )}

                    {codec !== "wav" && (
                      <div className="flex items-center justify-between gap-3 py-1">
                        <span className="text-zinc-400">Audio bitrate</span>
                        <select
                          value={audioBitrateKbps}
                          onChange={(e) => setAudioBitrateKbps(Number(e.target.value))}
                          className="w-44 h-8 px-2.5 rounded-lg bg-[#17181f] border border-[#24252d] text-xs font-mono text-zinc-100 focus:outline-none cursor-pointer"
                        >
                          {AUDIO_BITRATE_OPTIONS.map((kbps) => (
                            <option key={kbps} value={kbps}>
                              {kbps} kbps
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {codec === "h264" && isDesktop && !tenBitColor && (
                      <div className="flex items-center justify-between gap-3 py-1">
                        <div className="flex flex-col">
                          <span className="text-zinc-400">Hardware encode (VT)</span>
                          <span className="text-[10px] text-zinc-500">
                            {hardwareAccel ? "Fast VideoToolbox" : "libx264 higher quality per Mbps"}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setHardwareAccel((v) => !v)}
                          title="Toggle VideoToolbox hardware encoding vs libx264"
                          className={`w-9 h-5 rounded-full border transition-colors p-0.5 cursor-pointer ${
                            hardwareAccel
                              ? "bg-zinc-100 border-zinc-100"
                              : "bg-[#17181f] border-[#2e303c]"
                          }`}
                        >
                          <span
                            className={`block w-3.5 h-3.5 rounded-full transition-transform ${
                              hardwareAccel ? "translate-x-4 bg-[#14151a]" : "translate-x-0 bg-zinc-400"
                            }`}
                          />
                        </button>
                      </div>
                    )}

                    {codec === "wav" && (
                      <div className="flex items-center justify-between gap-3 py-1">
                        <span className="text-zinc-400">Sample format</span>
                        <span className="w-44 text-right text-[11px] font-mono text-zinc-300">
                          48 kHz · 16-bit PCM
                        </span>
                      </div>
                    )}

                    {!isAudioOnly && (
                      <div className="flex items-center justify-between gap-3 py-1">
                        <div className="flex flex-col">
                          <span className="text-zinc-400">10-bit colour</span>
                          {!isDesktop && (
                            <span className="text-[10px] text-zinc-500">Desktop FFmpeg only</span>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={!isDesktop}
                          onClick={() => setTenBitColor((v) => !v)}
                          title={!isDesktop ? "10-bit colour requires desktop FFmpeg export" : "Toggle 10-bit colour"}
                          className={`w-9 h-5 rounded-full border transition-colors p-0.5 ${
                            !isDesktop ? "opacity-40 cursor-not-allowed " : "cursor-pointer "
                          }${
                            isDesktop && tenBitColor
                              ? "bg-zinc-100 border-zinc-100"
                              : "bg-[#17181f] border-[#2e303c]"
                          }`}
                        >
                          <span
                            className={`block w-3.5 h-3.5 rounded-full transition-transform ${
                              isDesktop && tenBitColor ? "translate-x-4 bg-[#14151a]" : "translate-x-0 bg-zinc-400"
                            }`}
                          />
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Right Column: Destination & NLE */}
                <div className="space-y-5">
                  <div className="space-y-2.5">
                    <h3 className="text-xs font-semibold text-zinc-100">Destination</h3>
                    {isDesktop ? (
                      <div className="space-y-2">
                        <div className="space-y-1">
                          <label className="text-[10.5px] font-medium text-zinc-400">File name</label>
                          <div className="flex items-center">
                            <input
                              type="text"
                              value={(outputPath.split(/[/\\]/).pop() || "").replace(/\.(mp4|mov|webm|mp3|wav)$/i, "")}
                              onChange={(e) => {
                                const ext = CODEC_OPTIONS.find((c) => c.id === codec)?.ext ?? "mp4";
                                const rawBase = e.target.value
                                  .replace(/[/\\]/g, "")
                                  .replace(/\.(mp4|mov|webm|mp3|wav)$/i, "");
                                const idx = Math.max(outputPath.lastIndexOf("/"), outputPath.lastIndexOf("\\"));
                                const dir = idx > 0 ? outputPath.slice(0, idx) : readSavedExportDir();
                                const sep = dir.includes("\\") ? "\\" : "/";
                                setOutputPath(`${dir}${sep}${rawBase}.${ext}`);
                              }}
                              placeholder="my_export"
                              className="flex-1 min-w-0 h-8 bg-[#17181f] border border-[#24252d] border-r-0 rounded-l-lg px-2.5 text-xs text-zinc-200 font-mono focus:outline-none focus:border-zinc-400 transition"
                            />
                            <span className="h-8 px-2.5 bg-[#121318] border border-[#24252d] rounded-r-lg text-[11px] font-mono text-zinc-400 flex items-center select-none shrink-0">
                              .{CODEC_OPTIONS.find((c) => c.id === codec)?.ext ?? "mp4"}
                            </span>
                          </div>
                        </div>
                        <div className="space-y-1">
                          <label className="text-[10.5px] font-medium text-zinc-400">Folder</label>
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={(() => {
                                const idx = Math.max(outputPath.lastIndexOf("/"), outputPath.lastIndexOf("\\"));
                                return idx > 0 ? outputPath.slice(0, idx) : readSavedExportDir();
                              })()}
                              onChange={(e) => {
                                const dir = e.target.value.replace(/[/\\]+$/, "");
                                const name = outputPath.split(/[/\\]/).pop() || "loupe_export.mp4";
                                const sep = dir.includes("\\") ? "\\" : "/";
                                const next = `${dir}${sep}${name}`;
                                setOutputPath(next);
                                saveExportDirFromPath(next);
                              }}
                              className="flex-1 min-w-0 h-8 bg-[#17181f] border border-[#24252d] rounded-lg px-2.5 text-xs text-zinc-200 font-mono focus:outline-none focus:border-zinc-400 transition"
                            />
                            <button
                              type="button"
                              onClick={handleBrowseOutputPath}
                              className="h-8 px-2.5 rounded-lg bg-[#1b1c24] hover:bg-[#242632] border border-[#2e303c] text-xs text-zinc-200 flex items-center gap-1.5 transition shrink-0 cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5 text-zinc-400" strokeWidth={1.5} />
                              <span>Browse</span>
                            </button>
                          </div>
                        </div>
                        <p className="text-[10.5px] font-mono text-zinc-500 truncate">{outputPath}</p>
                      </div>
                    ) : (
                      <div className="rounded-lg bg-[#17181f] border border-[#24252d] px-3 py-2.5 text-[11px] text-zinc-400 flex items-center justify-between gap-2">
                        <span>Downloads directly as WebM</span>
                        <span className="font-mono text-zinc-200">.webm</span>
                      </div>
                    )}
                  </div>

                  <div className="space-y-2">
                    <div>
                      <h3 className="text-xs font-semibold text-zinc-100">Timeline interchange</h3>
                      <p className="text-[11px] text-zinc-500 mt-0.5">
                        Export cuts & markers for Premiere, DaVinci, or YouTube.
                      </p>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {(
                        [
                          { id: "edl", label: "CMX3600", ext: ".edl" },
                          { id: "fcpxml", label: "Final Cut", ext: ".fcpxml" },
                          { id: "chapters", label: "Chapters", ext: ".txt" },
                        ] as const
                      ).map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          disabled={isExporting || clips.length === 0}
                          onClick={() => handleDownloadNle(item.id)}
                          className="px-2.5 py-2 rounded-lg bg-[#17181f] hover:bg-[#1e202a] border border-[#24252d] text-left transition disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer group"
                        >
                          <div className="flex items-center justify-between text-[11px] font-medium text-zinc-200">
                            <span>{item.label}</span>
                            <ArrowUpRight className="w-3 h-3 text-zinc-500 group-hover:text-zinc-200 transition" strokeWidth={1.5} />
                          </div>
                          <div className="text-[10px] font-mono text-zinc-500">{item.ext}</div>
                        </button>
                      ))}
                    </div>
                    {nleFeedback && (
                      <div className="text-[11px] text-emerald-400 font-medium">
                        {nleFeedback}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Render Result */}
              {exportResult && (
                <div
                  className={`p-3 rounded-lg border flex items-start gap-2.5 text-xs ${
                    exportResult.success
                      ? "bg-emerald-950/25 border-emerald-500/35 text-emerald-200"
                      : "bg-red-950/25 border-red-500/35 text-red-200"
                  }`}
                >
                  {exportResult.success ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400 mt-0.5" strokeWidth={1.5} />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0 text-red-400 mt-0.5" strokeWidth={1.5} />
                  )}
                  <div className="flex-1 min-w-0 space-y-1">
                    <p className="font-medium">
                      {exportResult.success ? "Render complete" : "Export failed"}
                    </p>
                    <p className="font-mono text-[11px] break-all max-h-24 overflow-y-auto opacity-80">
                      {exportResult.success ? exportResult.path : exportResult.error}
                    </p>
                    {exportResult.success && exportResult.downloadUrl && (
                      <a
                        href={exportResult.downloadUrl}
                        download={exportResult.downloadName || "loupe_export.webm"}
                        className="inline-flex items-center gap-1.5 mt-1 px-2.5 py-1 rounded-md bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/35 text-emerald-100 text-[11px] font-medium transition"
                      >
                        <Download className="w-3 h-3" strokeWidth={1.5} />
                        <span>Download again</span>
                      </a>
                    )}
                  </div>
                </div>
              )}

              {/* Post-Render QC */}
              {(isRunningQc || qcReport || qcError) && (
                <div
                  className={`p-3 rounded-lg border text-xs space-y-2 ${
                    isRunningQc
                      ? "bg-[#12141c] border-white/[0.08] text-zinc-300"
                      : qcError || (qcReport && !qcReport.passed)
                        ? "bg-amber-950/25 border-amber-500/35 text-amber-200"
                        : "bg-emerald-950/20 border-emerald-500/35 text-emerald-200"
                  }`}
                >
                  {isRunningQc ? (
                    <div className="flex items-center gap-2">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-zinc-300" />
                      <span>Running Post-Render QC (-14 LUFS)...</span>
                    </div>
                  ) : qcError ? (
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400 mt-0.5" strokeWidth={1.5} />
                      <div>
                        <p className="font-medium">Post-Render QC unavailable</p>
                        <p className="text-[11px] opacity-80 font-mono">{qcError}</p>
                      </div>
                    </div>
                  ) : qcReport ? (
                    <>
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 font-medium">
                          {qcReport.passed ? (
                            <ShieldCheck className="w-4 h-4 text-emerald-400" strokeWidth={1.5} />
                          ) : (
                            <AlertTriangle className="w-4 h-4 text-amber-400" strokeWidth={1.5} />
                          )}
                          <span>{qcReport.passed ? "QC passed" : "QC warning"}</span>
                        </div>
                        <div className="flex items-center gap-3 font-mono text-[11px] tabular-nums">
                          <span>
                            LUFS:{" "}
                            {qcReport.integrated_lufs !== null
                              ? qcReport.integrated_lufs.toFixed(1)
                              : "N/A"}
                          </span>
                          <span>
                            Peak:{" "}
                            {qcReport.true_peak_dbtp !== null
                              ? qcReport.true_peak_dbtp.toFixed(1)
                              : "N/A"}
                          </span>
                        </div>
                      </div>
                      {(qcReport.issues.length > 0 ||
                        qcReport.black_ranges.length > 0 ||
                        qcReport.freeze_ranges.length > 0 ||
                        qcReport.silence_ranges.length > 0) && (
                        <ul className="space-y-0.5 text-[11px] opacity-90 list-disc list-inside">
                          {qcReport.issues.map((issue, idx) => (
                            <li key={idx}>{issue.message}</li>
                          ))}
                          {qcReport.issues.length === 0 && qcReport.black_ranges.length > 0 && (
                            <li>{qcReport.black_ranges.length} black frame segment(s) detected</li>
                          )}
                          {qcReport.issues.length === 0 && qcReport.freeze_ranges.length > 0 && (
                            <li>{qcReport.freeze_ranges.length} freeze frame segment(s) detected</li>
                          )}
                          {qcReport.issues.length === 0 && qcReport.silence_ranges.length > 0 && (
                            <li>{qcReport.silence_ranges.length} silence segment(s) detected</li>
                          )}
                        </ul>
                      )}
                    </>
                  ) : null}
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="px-6 py-3.5 bg-[#14151a] border-t border-[#24252d] flex items-center justify-between gap-3 shrink-0">
              <button
                type="button"
                onClick={() => {
                  if (isExporting) {
                    cancelRequestedRef.current = true;
                  } else {
                    onClose();
                  }
                }}
                className="px-3 py-2 rounded-lg text-xs font-medium text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.05] transition cursor-pointer"
              >
                {isExporting ? "Cancel" : "Close"}
              </button>

              <button
                type="button"
                onClick={handleStartExport}
                disabled={isExporting || clips.length === 0 || unboundSlots.length > 0}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-zinc-100 hover:bg-white text-zinc-950 flex items-center gap-2 transition disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                {isExporting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span className="tabular-nums">
                      {exportProgress > 0 ? `Rendering ${exportProgress}%` : "Rendering..."}
                    </span>
                  </>
                ) : (
                  <span>Render master</span>
                )}
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
