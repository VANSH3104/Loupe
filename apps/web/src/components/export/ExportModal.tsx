import React, { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { toast } from "sonner";
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  Download,
  Film,
  Loader2,
  X,
} from "lucide-react";
import type { ExportSettings } from "@/lib/media-engine";
import { buildFramePlan, UnifiedWebGLCompositor } from "@/lib/unified-webgl-compositor";
import { ensureSceneFonts } from "@/lib/scene/scene-draw";
import { getFastPlayableUrl } from "@/lib/subject-segmentation";
import { renderExportMasks } from "@/lib/export-masks";
import { resolveStageComposition, type ResolvedCompositionObject } from "@/lib/stage-presets";
import { getCutMotionForClip } from "@/lib/motion-engine";
import { isDesktopApp } from "@/lib/platform";
import { flattenComposition, type CreativeElement } from "@/lib/elements";
import { selectOverlayElements } from "@/lib/export-element-layers";
import {
  exportTimelineToChapters,
  exportTimelineToEdl,
  exportTimelineToFcpxml,
} from "@/lib/nle-export";
import { isPlaceholderMediaClip } from "@/lib/timeline-wireframe";
import type { CaptionCue, CaptionStyleId } from "@/lib/captions-engine";
import { getActiveProject } from "@/lib/project-store";
import { persistMediaToLoupeBundle, resolveActiveBundleDir } from "@/lib/loupe-bundle-fs";
import { getStoredUserSettings } from "@/lib/ai-service";
import { buildStreamAudioClips, runOfflineStreamExport } from "@/lib/offline-stream-export";
import { renderBrowserWebmExport } from "./browser-export";
import { requiresCanvasCompositorExport, selectVisibleClips } from "./export-routing";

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

function safeDecodeUri(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function normalizeDecodedFilePath(raw: string): string {
  const decoded = safeDecodeUri(raw.split("?")[0]);
  if (/^\/[A-Za-z]:[\\/]/.test(decoded)) {
    return decoded.slice(1);
  }
  if (decoded.startsWith("/") || /^[A-Za-z]:[\\/]/.test(decoded)) {
    return decoded;
  }
  return `/${decoded}`;
}

function resolveAbsoluteClipFilePath(
  rawPath?: string | null,
  activeBundleDir?: string | null
): string | null {
  if (!rawPath || !rawPath.trim()) return null;
  const p = rawPath.trim();

  if (/^file:\/\//i.test(p)) {
    return normalizeDecodedFilePath(p.slice("file://".length));
  }
  if (p.startsWith("/@fs/")) {
    return normalizeDecodedFilePath(p.slice("/@fs".length));
  }
  const httpFsMatch = p.match(/^https?:\/\/[^/]+\/@fs(\/.*)$/i);
  if (httpFsMatch) {
    return normalizeDecodedFilePath(httpFsMatch[1]);
  }
  const assetMatch = p.match(/^(?:asset:\/\/localhost|https?:\/\/asset\.localhost)\/(.*)$/i);
  if (assetMatch) {
    return normalizeDecodedFilePath(assetMatch[1]);
  }
  if (/^(https?:|blob:|data:)/i.test(p)) {
    return null;
  }

  if (p.startsWith("/") || p.startsWith("~") || /^[A-Za-z]:[\\/]/.test(p)) {
    return p;
  }
  const activeLoc = (
    activeBundleDir || getActiveProject()?.location
  )?.trim().replace(/[/\\]+$/, "");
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
  const [qcExpanded, setQcExpanded] = useState(false);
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
  const previewCompositorRef = useRef<{
    compositor: UnifiedWebGLCompositor;
    width: number;
    height: number;
  } | null>(null);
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
  /** Native job that the Cancel button must stop in Rust. */
  const nativeJobRef = useRef<string | null>(null);
  const [isFinalizing, setIsFinalizing] = useState<boolean>(false);

  /** Runs a native FFmpeg command as a cancellable job with its progress events. */
  const runNativeJob = async (command: string, args: Record<string, unknown>): Promise<string> => {
    const { invoke } = await import("@tauri-apps/api/core");
    const { listen } = await import("@tauri-apps/api/event");
    const jobId = `ui_export_${Date.now()}`;
    const unlisten = await listen<{ job_id: string; phase: string; percent: number }>(
      "export-progress",
      ({ payload }) => {
        if (payload.job_id !== jobId) return;
        setExportProgress(Math.floor(payload.percent));
        setIsFinalizing(payload.phase === "finalizing");
      }
    );
    nativeJobRef.current = jobId;
    try {
      return await invoke<string>(command, { ...args, jobId });
    } finally {
      nativeJobRef.current = null;
      unlisten();
    }
  };

  const runPostExportQc = async (filePath: string): Promise<void> => {
    setIsRunningQc(true);
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const report = await invoke<MediaQcReport>("run_media_qc", {
        filePath,
        targetLufs: -14,
      });
      setQcReport(report);
    } catch (qcErr: any) {
      setQcError(qcErr?.message || String(qcErr));
    } finally {
      setIsRunningQc(false);
    }
  };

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
    setIsFinalizing(false);
    cancelRequestedRef.current = false;
    setExportResult(null);
    setQcReport(null);
    setQcError(null);

    const { width, height } = resolveDimensions();

    const hiddenTrackIds = new Set(tracks.filter((t) => t.hidden).map((t) => t.id));
    const overlayElements = selectOverlayElements(elements, hiddenTrackIds);
    let flatOverlaysResult: ReturnType<typeof flattenComposition> | null = null;
    if (overlayElements.length > 0) {
      const flat = flattenComposition(overlayElements, { width, height, fps });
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
      flatOverlaysResult = flat;
    }

    const activeBundleDir = await resolveActiveBundleDir().catch(() => null);
    const resolveExportPath = (p?: string | null) =>
      resolveAbsoluteClipFilePath(p, activeBundleDir);

    const audioSourceClips = await Promise.all(
      clips.map(async (c) => {
        const candidatePath = c.filePath?.trim() ? c.filePath : c.url;
        if (resolveExportPath(candidatePath)) {
          return candidatePath === c.filePath ? c : { ...c, filePath: candidatePath };
        }
        if (
          isDesktopApp() &&
          !c.disabled &&
          !c.muted &&
          (c.type === "audio" || c.type === "video") &&
          c.url &&
          /^(blob:|data:|https?:)/i.test(c.url)
        ) {
          try {
            const res = await fetch(c.url);
            if (res.ok) {
              const blob = await res.blob();
              const ext = c.type === "audio" ? "wav" : "mp4";
              const safeName =
                (c.name || c.id).replace(/[^a-z0-9._-]+/gi, "_") +
                (/\.[a-z0-9]{2,5}$/i.test(c.name || "") ? "" : `.${ext}`);
              const relPath = await persistMediaToLoupeBundle(
                c.id,
                safeName,
                { blob }
              );
              if (relPath) {
                return { ...c, filePath: relPath };
              }
            }
          } catch {
            // Fall through to normal path check
          }
        }
        return c.filePath?.trim() ? c : { ...c, filePath: c.url ?? c.filePath };
      })
    );
    const streamAudioClips = buildStreamAudioClips(
      audioSourceClips,
      tracks,
      resolveExportPath
    );
    if (
      streamAudioClips.length === 0 &&
      clips.some((c) => !c.disabled && !c.muted && (c.type === "audio" || c.type === "video"))
    ) {
      console.warn(
        "[export] streamAudioClips is empty — exported video will have no audio",
        clips.map((c) => ({ id: c.id, type: c.type, filePath: c.filePath, url: c.url }))
      );
      if (isDesktopApp()) {
        toast.warning("No local audio file paths found; exporting video without audio.");
      }
    }
    const visibleClips = selectVisibleClips(clips, tracks);

    const compositorRoute = requiresCanvasCompositorExport(visibleClips, resolveExportPath);
    if (!compositorRoute.needed && captionCues?.length) {
      compositorRoute.needed = true;
      compositorRoute.reason = "Captions require the canvas compositor";
    }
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

        const rendered = await runNativeJob("export_audio_only", {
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
        const settings: ExportSettings = {
          output_path: outputPath,
          width,
          height,
          fps,
          video_bitrate_kbps: bitrate,
          format: codec === "prores" ? "mov" : codec === "vp9" ? "webm" : "mp4",
          codec,
          ten_bit: isDesktopApp() ? tenBitColor : false,
          audio_bitrate_kbps: audioBitrateKbps,
          hardware_accel: hardwareAccel,
        };

        const slotPlacementByClipId: Record<string, { draw_rect: ResolvedCompositionObject["drawRect"]; clip_rect: ResolvedCompositionObject["clipRect"] }> = {};
        for (const c of clips) {
          if (c.stageSlots && c.stageSlots.length > 0) {
            const resolved = resolveStageComposition(c.stageSlots, clips, width, height, c.start);
            for (const r of resolved) {
              if (r.sourceClipId) {
                slotPlacementByClipId[r.sourceClipId] = {
                  draw_rect: r.drawRect,
                  clip_rect: r.clipRect,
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
            reverse: c.reverse || false,
            volume: c.volume ?? 1.0,
            linked_clip_id: c.linkedClipId || null,
            color: c.color || "#3b82f6",
            muted: c.muted || false,
            disabled: c.disabled || false,
            file_path: resolveExportPath(c.filePath),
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

        const flattenedOverlays: Array<Record<string, unknown>> = flatOverlaysResult
          ? flatOverlaysResult.visualLayers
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
              }))
          : [];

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

        const rendered = await runNativeJob("render_and_export_timeline", { timelineData, settings });
        setExportResult({ success: true, path: rendered });
        toast.success(`Exported to ${rendered}`);
        await runPostExportQc(rendered);
      } else if (isDesktopApp()) {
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
          clips: visibleClips,
          elements: overlayElements,
          onFinalizing: () => setIsFinalizing(true),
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
        await runPostExportQc(rendered);
      } else {
        const { blob, warnings } = await renderBrowserWebmExport({
          clips: visibleClips,
          audioSourceClips: clips,
          tracks,
          elements: overlayElements,
          captionCues,
          captionStyleId,
          width,
          height,
          fps,
          durationSec: telemetry.durationSec,
          videoBitrateBps: bitrate * 1000,
          audioBitrateBps: audioBitrateKbps * 1000,
          onProgress: setExportProgress,
          isCancelled: () => cancelRequestedRef.current,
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
        for (const warning of warnings) toast.warning(warning);
        if (lastBlobUrlRef.current) {
          URL.revokeObjectURL(lastBlobUrlRef.current);
        }
        const blobUrl = URL.createObjectURL(blob);
        lastBlobUrlRef.current = blobUrl;
        const chosenBase = (
          outputPath.split(/[/\\]/).pop() ||
          `${projectName.toLowerCase().replace(/[^a-z0-9_-]/g, "_") || "loupe_export"}.webm`
        ).replace(/\.(mp4|mov|webm)$/i, "");
        const safeName = `${chosenBase || "loupe_export"}.webm`;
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
  const isDesktop = isDesktopApp();

  useEffect(() => {
    if (isOpen && !isExporting) return;
    if (previewCompositorRef.current) {
      previewCompositorRef.current.compositor.dispose();
      previewCompositorRef.current = null;
    }
  }, [isOpen, isExporting]);

  useEffect(() => {
    return () => {
      if (previewCompositorRef.current) {
        previewCompositorRef.current.compositor.dispose();
        previewCompositorRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!isOpen || isExporting || !previewCanvasRef.current) return;
    let cancelled = false;
    const canvas = previewCanvasRef.current;
    const pw = 480;
    const ph = Math.max(160, Math.round((pw * height) / Math.max(1, width)));
    canvas.width = pw;
    canvas.height = ph;

    const visible = selectVisibleClips(clips, tracks);
    const plan = buildFramePlan(visible, previewTimeSec, tracks.map((t) => t.id));
    const needed = plan.visualLayers
      .map((l) => l.clip)
      .filter((c) => c.url && (c.type === "video" || c.type === "image" || !c.type));

    let entry = previewCompositorRef.current;
    if (!entry || entry.width !== pw || entry.height !== ph || entry.compositor.isDisposed) {
      entry?.compositor.dispose();
      entry = { compositor: new UnifiedWebGLCompositor(pw, ph), width: pw, height: ph };
      previewCompositorRef.current = entry;
    }
    const compositor = entry.compositor;
    const mediaMap = new Map<string, HTMLVideoElement | HTMLImageElement>();

    const renderNow = async () => {
      if (cancelled || !previewCanvasRef.current || compositor.isDisposed) return;
      await ensureSceneFonts(visible);
      const { computeGrading } = await import("@/lib/color-grading");
      const { resolveClipGrades } = await import("@/components/player/CompositorStage");
      const frameMasks = await renderExportMasks({
        plan,
        timeSec: previewTimeSec,
        fps,
        quality: "preview",
        resolveMedia: (id) => mediaMap.get(id) ?? null,
      });
      if (cancelled || !previewCanvasRef.current || compositor.isDisposed) return;
      const grade = resolveClipGrades(visible, plan, computeGrading);
      compositor.renderFrame(
        previewCanvasRef.current,
        plan,
        (id) => mediaMap.get(id) ?? null,
        frameMasks.resolveMask,
        frameMasks.masks,
        captionCues?.length ? { cues: captionCues, styleId: captionStyleId } : undefined,
        (id) => grade(id).filterCss,
        { resolveCurveTables: (id) => grade(id).curveTables }
      );
    };

    void renderNow();
    if (needed.length > 0) {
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
    }

    return () => {
      cancelled = true;
    };
  }, [isOpen, isExporting, clips, tracks, captionCues, captionStyleId, previewTimeSec, width, height]);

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
            className="relative z-10 w-full max-w-5xl max-h-[calc(100vh-48px)] bg-[#121318] border border-white/[0.08] rounded-2xl shadow-2xl flex flex-col overflow-hidden select-none"
          >
            {/* Header */}
            <div className="h-12 px-6 border-b border-white/[0.08] flex items-center justify-between bg-[#121318] shrink-0">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-zinc-100 tracking-tight">Export</h2>
                <span className="text-[11px] font-mono text-zinc-500 tabular-nums">
                  {width}×{height} · {fps} fps
                </span>
              </div>
              <button
                type="button"
                onClick={onClose}
                disabled={isExporting}
                title="Close (Esc)"
                className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] transition-colors disabled:opacity-40 cursor-pointer"
              >
                <X className="w-4 h-4" strokeWidth={1.5} />
              </button>
            </div>

            {/* 3-Column Body */}
            <div className="flex-1 min-h-0 overflow-y-auto p-6 space-y-6">
              {unboundSlots.length > 0 && (
                <div className="p-4 rounded-xl bg-[#17181f] border border-white/[0.08] text-xs text-zinc-200 flex items-start gap-3">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" strokeWidth={1.5} />
                  <div className="space-y-1">
                    <div className="font-medium text-zinc-100">
                      {unboundSlots.length} empty video {unboundSlots.length === 1 ? "slot" : "slots"}
                    </div>
                    <p className="text-[11px] text-zinc-400">
                      Drop video media onto every dashed slot on the timeline before rendering
                    </p>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
                {/* Left Column: Preview & Summary */}
                <div className="space-y-5">
                  <div className="space-y-3">
                    <h3 className="text-xs font-medium text-zinc-300">Preview</h3>
                    <div className="rounded-xl overflow-hidden bg-[#0b0c10] border border-white/[0.08] aspect-video flex items-center justify-center relative">
                      <canvas
                        ref={previewCanvasRef}
                        className="w-full h-full object-contain"
                      />
                      {!previewThumbUrl && clips.length === 0 && (
                        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-zinc-500 pointer-events-none">
                          <Film className="w-5 h-5" strokeWidth={1.5} />
                          <span className="text-[11px] font-mono tabular-nums">{width}×{height}</span>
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
                            <div className="w-full h-1 rounded-full bg-white/[0.08] overflow-hidden">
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
                                className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full bg-zinc-100 shadow border border-black/40 pointer-events-none"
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
                      <div className="flex items-center justify-between text-[11px] font-mono text-zinc-500 tabular-nums">
                        <span>
                          00:00:{(isExporting ? (exportProgress / 100) * telemetry.durationSec : previewTimeSec).toFixed(2).padStart(5, "0")} / 00:00:{telemetry.durationSec.toFixed(2).padStart(5, "0")}
                        </span>
                        {isExporting && (
                          <span className="text-zinc-200">Rendering {exportProgress}%</span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-3 pt-4 border-t border-white/[0.08]">
                    <h3 className="text-xs font-medium text-zinc-300">Summary</h3>
                    <div className="rounded-xl bg-[#17181f] border border-white/[0.08] divide-y divide-white/[0.06] text-xs">
                      <div className="px-3 py-2 flex items-center justify-between gap-3">
                        <span className="text-zinc-400 shrink-0">Format</span>
                        <span className="font-mono text-[11px] text-zinc-200 tabular-nums text-right truncate">
                          {isAudioOnly
                            ? codec === "wav"
                              ? "WAV · 48 kHz · 16-bit"
                              : `MP3 · ${audioBitrateKbps}k Stereo`
                            : codec === "prores"
                              ? `${width}×${height} · ProRes 422 HQ`
                              : `${width}×${height} · ${codec.toUpperCase()} · ${bitrateMbps}M${isDesktop && tenBitColor ? " · 10-bit" : ""}`}
                        </span>
                      </div>
                      <div className="px-3 py-2 flex items-center justify-between gap-3">
                        <span className="text-zinc-400 shrink-0">Duration</span>
                        <span className="font-mono text-[11px] text-zinc-200 tabular-nums">
                          {telemetry.durationSec.toFixed(1)}s ({telemetry.estSizeLabel})
                        </span>
                      </div>
                      <div className="px-3 py-2 flex items-center justify-between gap-3">
                        <span className="text-zinc-400 shrink-0">Contents</span>
                        <span className="font-mono text-[11px] text-zinc-200 tabular-nums">
                          {telemetry.clipCount} clips · {telemetry.activeTracks} tracks
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Middle Column: Output */}
                <div className="space-y-3">
                  <h3 className="text-xs font-medium text-zinc-300">Output</h3>
                  <div className="space-y-2 text-xs">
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
                <div className="space-y-6">
                  <div className="space-y-3">
                    <h3 className="text-xs font-medium text-zinc-300">Destination</h3>
                    {isDesktop ? (
                      <div className="space-y-3">
                        <div className="space-y-1.5">
                          <label className="text-[11px] font-medium text-zinc-400">File name</label>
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
                              className="flex-1 min-w-0 h-8 bg-[#17181f] border border-white/[0.08] border-r-0 rounded-l-lg px-2.5 text-xs text-zinc-200 font-mono focus:outline-none focus:border-zinc-400 transition-colors"
                            />
                            <span className="h-8 px-2.5 bg-[#0e0f13] border border-white/[0.08] rounded-r-lg text-[11px] font-mono text-zinc-400 flex items-center select-none shrink-0">
                              .{CODEC_OPTIONS.find((c) => c.id === codec)?.ext ?? "mp4"}
                            </span>
                          </div>
                        </div>
                        <div className="space-y-1.5">
                          <label className="text-[11px] font-medium text-zinc-400">Folder</label>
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
                              className="flex-1 min-w-0 h-8 bg-[#17181f] border border-white/[0.08] rounded-lg px-2.5 text-xs text-zinc-200 font-mono focus:outline-none focus:border-zinc-400 transition-colors"
                            />
                            <button
                              type="button"
                              onClick={handleBrowseOutputPath}
                              className="h-8 px-3 rounded-lg bg-[#1b1c24] hover:bg-[#242632] border border-white/[0.1] text-xs font-medium text-zinc-200 flex items-center gap-1.5 transition-colors shrink-0 cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5 text-zinc-400" strokeWidth={1.5} />
                              <span>Browse</span>
                            </button>
                          </div>
                        </div>
                        <p className="text-[11px] font-mono text-zinc-500 truncate">{outputPath}</p>
                      </div>
                    ) : (
                      <div className="rounded-xl bg-[#17181f] border border-white/[0.08] px-3 py-2.5 text-[11px] text-zinc-400 flex items-center justify-between gap-2">
                        <span>Downloads directly as WebM</span>
                        <span className="font-mono text-zinc-200">.webm</span>
                      </div>
                    )}
                  </div>

                  <div className="space-y-3 pt-4 border-t border-white/[0.08]">
                    <div>
                      <h3 className="text-xs font-medium text-zinc-300">Timeline interchange</h3>
                      <p className="text-[11px] text-zinc-500 mt-1">
                        Export cuts and markers for Premiere, DaVinci, or YouTube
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
                          className="p-2.5 rounded-xl bg-[#17181f] hover:bg-[#1e202a] border border-white/[0.08] text-left transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer group"
                        >
                          <div className="flex items-center justify-between text-[11px] font-medium text-zinc-200">
                            <span>{item.label}</span>
                            <ArrowUpRight className="w-3 h-3 text-zinc-500 group-hover:text-zinc-200 transition-colors" strokeWidth={1.5} />
                          </div>
                          <div className="text-[11px] font-mono text-zinc-500 mt-0.5">{item.ext}</div>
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

              {/* Render Result & QC (single compact status row) */}
              {(exportResult || isRunningQc || qcReport || qcError) && (
                <div className="pt-4 border-t border-white/[0.08] flex flex-col gap-2 text-xs">
                  {exportResult && (
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2 min-w-0">
                        {exportResult.success ? (
                          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" strokeWidth={1.5} />
                        ) : (
                          <AlertCircle className="w-4 h-4 shrink-0 text-red-400" strokeWidth={1.5} />
                        )}
                        <span className="font-medium text-zinc-100 shrink-0">
                          {exportResult.success ? "Saved" : "Export failed"}
                        </span>
                        <span
                          className="font-mono text-[11px] text-zinc-400 truncate"
                          title={exportResult.success ? exportResult.path : exportResult.error}
                        >
                          {exportResult.success
                            ? (exportResult.path ?? "").split(/[/\\]/).pop() || exportResult.path || "Completed"
                            : exportResult.error}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        {isRunningQc && (
                          <span className="inline-flex items-center gap-1.5 text-[11px] text-zinc-400">
                            <Loader2 className="w-3 h-3 animate-spin" strokeWidth={1.5} />
                            Checking loudness
                          </span>
                        )}
                        {!isRunningQc && qcReport && (() => {
                          const hasWarnings =
                            qcReport.issues.length > 0 ||
                            qcReport.black_ranges.length > 0 ||
                            qcReport.freeze_ranges.length > 0 ||
                            qcReport.silence_ranges.length > 0;
                          return (
                            <div className="inline-flex items-center gap-2 font-mono text-[11px] text-zinc-400 tabular-nums">
                              {hasWarnings ? (
                                <button
                                  type="button"
                                  onClick={() => setQcExpanded((v) => !v)}
                                  className="inline-flex items-center gap-1 text-amber-400 hover:text-amber-300 transition-colors cursor-pointer font-sans font-medium"
                                >
                                  <span>{qcReport.passed ? "QC passed" : "QC warning"}</span>
                                  <ChevronDown
                                    className={`w-3 h-3 transition-transform ${qcExpanded ? "rotate-180" : ""}`}
                                    strokeWidth={1.5}
                                  />
                                </button>
                              ) : (
                                <span className={qcReport.passed ? "text-emerald-400 font-sans font-medium" : "text-amber-400 font-sans font-medium"}>
                                  {qcReport.passed ? "QC passed" : "QC warning"}
                                </span>
                              )}
                              {qcReport.integrated_lufs !== null && (
                                <span>{qcReport.integrated_lufs.toFixed(1)} LUFS</span>
                              )}
                              {qcReport.true_peak_dbtp !== null && (
                                <span>{qcReport.true_peak_dbtp.toFixed(1)} dBTP</span>
                              )}
                            </div>
                          );
                        })()}
                        {!isRunningQc && qcError && (
                          <span className="text-[11px] text-zinc-500" title={qcError}>
                            QC skipped
                          </span>
                        )}
                        {exportResult.success && exportResult.downloadUrl && (
                          <a
                            href={exportResult.downloadUrl}
                            download={exportResult.downloadName || "loupe_export.webm"}
                            className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md bg-white/[0.06] hover:bg-white/[0.1] text-zinc-200 text-[11px] font-medium transition-colors"
                          >
                            <Download className="w-3 h-3" strokeWidth={1.5} />
                            <span>Download</span>
                          </a>
                        )}
                      </div>
                    </div>
                  )}

                  {!exportResult && isRunningQc && (
                    <div className="flex items-center gap-2 text-[11px] text-zinc-400">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
                      <span>Checking loudness</span>
                    </div>
                  )}

                  {!isRunningQc && qcExpanded && qcReport && (
                    qcReport.issues.length > 0 ||
                    qcReport.black_ranges.length > 0 ||
                    qcReport.freeze_ranges.length > 0 ||
                    qcReport.silence_ranges.length > 0
                  ) && (
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pl-6 text-[11px] text-amber-300/90">
                      {qcReport.issues.map((issue, idx) => (
                        <span key={idx}>{issue.message}</span>
                      ))}
                      {qcReport.issues.length === 0 && qcReport.black_ranges.length > 0 && (
                        <span>{qcReport.black_ranges.length} black segment(s)</span>
                      )}
                      {qcReport.issues.length === 0 && qcReport.freeze_ranges.length > 0 && (
                        <span>{qcReport.freeze_ranges.length} freeze segment(s)</span>
                      )}
                      {qcReport.issues.length === 0 && qcReport.silence_ranges.length > 0 && (
                        <span>{qcReport.silence_ranges.length} silence segment(s)</span>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="px-6 py-3 bg-[#121318] border-t border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
              <button
                type="button"
                onClick={() => {
                  if (isExporting) {
                    cancelRequestedRef.current = true;
                    const jobId = nativeJobRef.current;
                    if (jobId) {
                      void import("@tauri-apps/api/core").then(({ invoke }) =>
                        invoke("cancel_export_job", { jobId })
                      );
                    }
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
                      {isFinalizing
                        ? "Finalizing..."
                        : exportProgress > 0
                          ? `Rendering ${exportProgress}%`
                          : "Rendering..."}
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
