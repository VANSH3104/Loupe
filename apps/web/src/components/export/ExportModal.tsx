import React, { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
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
}

type ResolutionKey = "1080p" | "4k" | "720p" | "vertical";
type CodecKey = "h264" | "prores" | "vp9";

const FPS_OPTIONS: Array<{ value: number; label: string; tag: string }> = [
  { value: 24, label: "24 fps", tag: "Cinema" },
  { value: 30, label: "30 fps", tag: "Standard" },
  { value: 60, label: "60 fps", tag: "Smooth" },
];

const CODEC_OPTIONS: Array<{
  id: CodecKey;
  label: string;
  ext: "mp4" | "mov" | "webm";
  tag: string;
}> = [
  { id: "h264", label: "H.264", ext: "mp4", tag: "MP4" },
  { id: "prores", label: "ProRes 422", ext: "mov", tag: "Master" },
  { id: "vp9", label: "VP9", ext: "webm", tag: "WebM" },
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
  onProgress: (pct: number) => void;
}): Promise<Blob> {
  const { clips, width, height, fps, durationSec, onProgress } = params;
  if (typeof document === "undefined" || typeof MediaRecorder === "undefined") {
    throw new Error("Browser MediaRecorder is unavailable in this environment.");
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Failed to acquire 2D canvas context for browser export.");

  // Preload image/video elements for clips with URLs
  const mediaMap = new Map<string, HTMLVideoElement | HTMLImageElement>();
  await Promise.all(
    clips.map(async (clip) => {
      if (!clip.url) return;
      if (clip.type === "image") {
        await new Promise<void>((resolve) => {
          const img = new Image();
          img.crossOrigin = "anonymous";
          img.onload = () => {
            mediaMap.set(clip.id, img);
            resolve();
          };
          img.onerror = () => resolve();
          img.src = clip.url!;
        });
      } else if (clip.type === "video" || !clip.type) {
        await new Promise<void>((resolve) => {
          const vid = document.createElement("video");
          vid.crossOrigin = "anonymous";
          vid.muted = true;
          vid.playsInline = true;
          vid.preload = "auto";
          const done = () => resolve();
          vid.onloadeddata = () => {
            mediaMap.set(clip.id, vid);
            done();
          };
          vid.onerror = done;
          vid.src = clip.url!;
          setTimeout(done, 1500);
        });
      }
    })
  );

  const mimeType = MediaRecorder.isTypeSupported("video/webm;codecs=vp9")
    ? "video/webm;codecs=vp9"
    : "video/webm";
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
    videoBitsPerSecond: 6_000_000,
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

  recorder.start(250);
  const startWall = performance.now();

  await new Promise<void>((resolve) => {
    const drawTick = async () => {
      const elapsedSec = (performance.now() - startWall) / 1000;
      const t = Math.min(totalSec, elapsedSec);
      onProgress(Math.min(99, Math.round((t / totalSec) * 100)));

      ctx.fillStyle = "#090a0f";
      ctx.fillRect(0, 0, width, height);

      const active = clips.filter(
        (c) => t >= c.start && t < c.start + c.duration && !c.disabled
      );

      for (const clip of active) {
        if (clip.type === "video" || clip.type === "image" || !clip.type) {
          const media = mediaMap.get(clip.id);
          const tr = clip.transform as any;
          const opacity =
            tr?.opacity !== undefined ? (tr.opacity > 1 ? tr.opacity / 100 : tr.opacity) : 1;
          const scaleX = tr?.scaleX ?? tr?.scale?.x ?? (typeof tr?.scale === "number" ? tr.scale : 1);
          const scaleY = tr?.scaleY ?? tr?.scale?.y ?? (typeof tr?.scale === "number" ? tr.scale : 1);
          const posX = tr?.positionX ?? tr?.position?.x ?? 0;
          const posY = tr?.positionY ?? tr?.position?.y ?? 0;
          const rotDeg = tr?.rotation ?? 0;
          const gradeFilter = clip.colorGrade?.filterCss || "";

          const drawVisual = (el: HTMLVideoElement | HTMLImageElement) => {
            ctx.save();
            ctx.globalAlpha = Math.max(0, Math.min(1, opacity));
            if (gradeFilter) ctx.filter = gradeFilter;
            ctx.translate(width / 2 + posX, height / 2 + posY);
            if (rotDeg) ctx.rotate((rotDeg * Math.PI) / 180);
            ctx.scale(scaleX, scaleY);
            ctx.drawImage(el, -width / 2, -height / 2, width, height);
            ctx.restore();
          };

          if (media instanceof HTMLVideoElement) {
            const targetTime = Math.max(0, (clip.sourceIn || 0) + (t - clip.start) * (clip.speed || 1));
            if (Math.abs(media.currentTime - targetTime) > 0.08 && Number.isFinite(targetTime)) {
              try {
                media.currentTime = targetTime;
              } catch {
                // ignore seek errors on unready streams
              }
            }
            if (media.readyState >= 2) {
              drawVisual(media);
            }
          } else if (media instanceof HTMLImageElement) {
            drawVisual(media);
          }
        } else if ((clip.type === "text" || clip.type === "caption") && clip.textOverlay?.text) {
          const fontSize = Math.max(24, Math.round((clip.textOverlay.fontSize || 42) * (height / 1080)));
          const posY =
            clip.textOverlay.position === "top-center"
              ? height * 0.18
              : clip.textOverlay.position === "center"
                ? height * 0.5
                : height * 0.82;
          ctx.save();
          ctx.font = `600 ${fontSize}px ${clip.textOverlay.fontFamily || "Inter, sans-serif"}`;
          ctx.fillStyle = clip.textOverlay.color || "#ffffff";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(clip.textOverlay.text, width / 2, posY);
          ctx.restore();
        }
      }

      if (elapsedSec >= totalSec) {
        onProgress(100);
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
}) => {
  const [resolution, setResolution] = useState<ResolutionKey>(
    aspectRatio === "9:16" ? "vertical" : "1080p"
  );
  const [fps, setFps] = useState<number>(30);
  const [codec, setCodec] = useState<CodecKey>("h264");
  const [bitrate] = useState<number>(8000);
  const [outputPath, setOutputPath] = useState<string>(() => {
    const cleanName = projectName.toLowerCase().replace(/[^a-z0-9_-]/g, "_") || "loupe_export";
    return `/tmp/${cleanName}_export.mp4`;
  });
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
    setOutputPath((prev) => {
      if (prev.startsWith("/tmp/")) {
        return `/tmp/${cleanName}_export.${ext}`;
      }
      return prev;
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
    setOutputPath((prev) => prev.replace(/\.(mp4|mov|webm)$/i, "") + `.${ext}`);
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
    const estMb = Math.max(0.1, (bitrate * Math.max(1, durationSec)) / 8192);
    return {
      durationSec,
      activeTracks,
      clipCount: clips.length,
      estSizeLabel: estMb >= 100 ? `~${Math.round(estMb)} MB` : `~${estMb.toFixed(1)} MB`,
    };
  }, [clips, tracks, bitrate]);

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
        clip_type: c.type === "audio" ? "Audio" : "Video",
        timeline_range: { start: c.start, duration: c.duration },
        source_range: { start: c.sourceIn || c.offset || 0, duration: c.duration },
        speed: c.speed || 1.0,
        volume: c.volume ?? 1.0,
        linked_clip_id: c.linkedClipId || null,
        color: c.color || "#3b82f6",
        muted: c.muted || false,
        disabled: c.disabled || false,
        file_path: c.filePath || null,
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
      const flat = flattenComposition(elements, { width, height, fps });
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
        track_type: t.type === "audio" ? "Audio" : "Video",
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

    try {
      if (isDesktopApp()) {
        const rendered = await exportTimelineNative(timelineData, settings);
        setExportResult({ success: true, path: rendered });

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
      } else {
        const blob = await renderBrowserWebmExport({
          clips,
          width,
          height,
          fps,
          durationSec: telemetry.durationSec,
          onProgress: setExportProgress,
        });
        if (lastBlobUrlRef.current) {
          URL.revokeObjectURL(lastBlobUrlRef.current);
        }
        const blobUrl = URL.createObjectURL(blob);
        lastBlobUrlRef.current = blobUrl;
        const safeName =
          (projectName.toLowerCase().replace(/[^a-z0-9_-]/g, "_") || "loupe_export") +
          ".webm";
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
      }
    } catch (err: any) {
      setExportResult({ success: false, error: err?.message || String(err) });
    } finally {
      setIsExporting(false);
    }
  };

  const { width, height } = resolveDimensions();
  const isVerticalFrame = height > width;
  const isDesktop = isDesktopApp();

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={() => {
              if (!isExporting) onClose();
            }}
            className="absolute inset-0 bg-black/45 backdrop-blur-[2px]"
          />

          <motion.aside
            initial={{ x: 32, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: 32, opacity: 0 }}
            transition={{ type: "spring", stiffness: 360, damping: 34 }}
            className="relative z-10 m-3 w-full max-w-[460px] max-h-[calc(100vh-24px)] bg-[#0b0c11] border border-white/[0.09] rounded-xl shadow-2xl flex flex-col overflow-hidden select-none"
          >
            {/* Header */}
            <div className="px-5 py-3.5 border-b border-white/[0.06] flex items-center justify-between bg-[#0e1017] shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    isExporting
                      ? "bg-amber-400 animate-pulse"
                      : exportResult?.success
                        ? "bg-emerald-400"
                        : exportResult?.success === false
                          ? "bg-red-400"
                          : "bg-zinc-400"
                  }`}
                />
                <div className="min-w-0">
                  <h2 className="text-xs font-semibold text-zinc-100 truncate">
                    Deliver &amp; Master
                  </h2>
                  <p className="text-[11px] font-mono text-zinc-500 truncate">
                    {projectName}
                  </p>
                </div>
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

            {/* Scrollable Body */}
            <div className="flex-1 min-h-0 overflow-y-auto scrollbar-thin p-5 space-y-5">
              {/* Live Output Blueprint Card */}
              <div className="rounded-lg bg-[#11131b] border border-white/[0.07] p-3.5 flex items-center gap-4">
                <div className="w-16 h-16 rounded-md bg-[#090a0f] border border-white/[0.07] flex items-center justify-center shrink-0">
                  <div
                    className={`border border-dashed border-zinc-400/70 bg-white/[0.04] rounded-[3px] flex items-center justify-center ${
                      isVerticalFrame ? "w-6 h-10" : "w-11 h-7"
                    }`}
                  >
                    <Film className="w-3 h-3 text-zinc-400" strokeWidth={1.5} />
                  </div>
                </div>
                <div className="flex-1 min-w-0 space-y-1.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs font-mono font-medium text-zinc-100 tabular-nums">
                      {width} × {height}
                    </span>
                    <span className="text-[11px] font-mono text-zinc-400 tabular-nums">
                      {telemetry.estSizeLabel}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 text-[11px] font-mono text-zinc-400 tabular-nums">
                    <span>{telemetry.durationSec.toFixed(1)}s</span>
                    <span>{telemetry.clipCount} clips</span>
                    <span>{telemetry.activeTracks} tracks</span>
                  </div>
                </div>
              </div>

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

              {/* Resolution Presets */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-zinc-300">Resolution</label>
                  <span className="text-[10px] font-mono text-zinc-500 tabular-nums">
                    Aspect {resolution === "vertical" ? "9:16" : aspectRatio}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {resolutionPresets.map((opt) => {
                    const active = resolution === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setResolution(opt.id)}
                        className={`px-3 py-2 rounded-lg border text-left transition cursor-pointer flex items-center justify-between ${
                          active
                            ? "bg-zinc-100 border-zinc-100 text-zinc-950"
                            : "bg-[#12141c] border-white/[0.07] text-zinc-300 hover:border-white/[0.18]"
                        }`}
                      >
                        <span className="text-xs font-medium">{opt.label}</span>
                        <span
                          className={`text-[10px] font-mono tabular-nums ${
                            active ? "text-zinc-600" : "text-zinc-500"
                          }`}
                        >
                          {opt.dims}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Frame Rate Segmented Control */}
              <div className="space-y-2">
                <label className="text-xs font-medium text-zinc-300">Frame rate</label>
                <div className="grid grid-cols-3 gap-1.5 p-1 rounded-lg bg-[#090a0f] border border-white/[0.06]">
                  {FPS_OPTIONS.map((opt) => {
                    const active = fps === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setFps(opt.value)}
                        className={`py-1.5 px-2 rounded-md text-center transition cursor-pointer ${
                          active
                            ? "bg-[#1c1f2b] text-zinc-100 border border-white/[0.1]"
                            : "text-zinc-400 hover:text-zinc-200 border border-transparent"
                        }`}
                      >
                        <div className="text-xs font-mono font-medium tabular-nums">
                          {opt.label}
                        </div>
                        <div className="text-[10px] text-zinc-500">{opt.tag}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Codec Segmented Control */}
              <div className="space-y-2">
                <label className="text-xs font-medium text-zinc-300">Codec &amp; container</label>
                <div className="grid grid-cols-3 gap-1.5 p-1 rounded-lg bg-[#090a0f] border border-white/[0.06]">
                  {CODEC_OPTIONS.map((opt) => {
                    const active = codec === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handleSelectCodec(opt.id)}
                        className={`py-1.5 px-2 rounded-md text-center transition cursor-pointer ${
                          active
                            ? "bg-[#1c1f2b] text-zinc-100 border border-white/[0.1]"
                            : "text-zinc-400 hover:text-zinc-200 border border-transparent"
                        }`}
                      >
                        <div className="text-xs font-medium">{opt.label}</div>
                        <div className="text-[10px] font-mono text-zinc-500">{opt.tag}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Destination File (Desktop native path + Browse) */}
              {isDesktop ? (
                <div className="space-y-2">
                  <label className="text-xs font-medium text-zinc-300 flex items-center gap-1.5">
                    <FolderOutput className="w-3.5 h-3.5 text-zinc-400" strokeWidth={1.5} />
                    <span>Destination path</span>
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={outputPath}
                      onChange={(e) => setOutputPath(e.target.value)}
                      className="flex-1 min-w-0 bg-[#090a0f] border border-white/[0.08] rounded-lg px-3 py-2 text-xs text-zinc-200 font-mono focus:outline-none focus:border-white/25 transition"
                    />
                    <button
                      type="button"
                      onClick={handleBrowseOutputPath}
                      className="px-2.5 py-2 rounded-lg bg-[#12141c] hover:bg-[#191c27] border border-white/[0.08] text-xs text-zinc-300 hover:text-zinc-100 flex items-center gap-1.5 transition shrink-0 cursor-pointer"
                    >
                      <FolderOpen className="w-3.5 h-3.5 text-zinc-400" strokeWidth={1.5} />
                      <span>Browse</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="rounded-lg bg-[#0e1017] border border-white/[0.06] px-3 py-2.5 text-[11px] text-zinc-400 flex items-center justify-between gap-2">
                  <span>Browser render downloads directly as WebM</span>
                  <span className="font-mono text-zinc-300">.webm</span>
                </div>
              )}

              {/* NLE Sidecar Deliverables */}
              <div className="space-y-2">
                <label className="text-xs font-medium text-zinc-300 flex items-center gap-1.5">
                  <FileCode2 className="w-3.5 h-3.5 text-zinc-400" strokeWidth={1.5} />
                  <span>Timeline interchange</span>
                </label>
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
                      className="px-2.5 py-2 rounded-lg bg-[#12141c] hover:bg-[#191c27] border border-white/[0.07] hover:border-white/[0.16] text-left transition disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer group"
                    >
                      <div className="flex items-center justify-between text-xs font-medium text-zinc-200">
                        <span>{item.label}</span>
                        <ArrowUpRight className="w-3 h-3 text-zinc-500 group-hover:text-zinc-200 transition" strokeWidth={1.5} />
                      </div>
                      <div className="text-[10px] font-mono text-zinc-500">{item.ext}</div>
                    </button>
                  ))}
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
                    <p className="font-mono text-[11px] truncate opacity-80">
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
            <div className="px-5 py-3.5 bg-[#0e1017] border-t border-white/[0.06] flex items-center justify-between gap-3 shrink-0">
              <button
                type="button"
                onClick={onClose}
                disabled={isExporting}
                className="px-3 py-2 rounded-lg text-xs font-medium text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.05] transition disabled:opacity-40 cursor-pointer"
              >
                Close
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
                      {isDesktop ? "Rendering..." : `Rendering ${exportProgress}%`}
                    </span>
                  </>
                ) : (
                  <span>Render master</span>
                )}
              </button>
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
};
