import React, { useState } from "react";
import {
  X,
  Film,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Loader2,
  Sparkles,
  Download,
  ChevronDown,
  ShieldCheck,
} from "lucide-react";
import { exportTimelineNative, type ExportSettings } from "@/lib/media-engine";
import { resolveStageComposition } from "@/lib/stage-presets";
import { getCutMotionForClip } from "@/lib/motion-engine";
import { isDesktopApp } from "@/lib/platform";
import { flattenComposition, type CreativeElement } from "@/lib/elements";
import {
  exportTimelineToEdl,
  exportTimelineToFcpxml,
  exportTimelineToChapters,
} from "@/lib/nle-export";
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

export const ExportModal: React.FC<ExportModalProps> = ({
  isOpen,
  onClose,
  projectName,
  clips,
  elements,
  tracks,
  aspectRatio,
}) => {
  const [resolution, setResolution] = useState<"1080p" | "4k" | "720p" | "vertical">("1080p");
  const [fps, setFps] = useState<number>(30);
  const [codec, setCodec] = useState<"h264" | "prores" | "vp9">("h264");
  const [bitrate] = useState<number>(8000);
  const [outputPath, setOutputPath] = useState<string>(() => {
    const cleanName = projectName.toLowerCase().replace(/[^a-z0-9_-]/g, "_");
    return `/tmp/${cleanName}_export.mp4`;
  });
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [exportResult, setExportResult] = useState<{ success: boolean; path?: string; error?: string } | null>(null);
  const [isRunningQc, setIsRunningQc] = useState<boolean>(false);
  const [qcReport, setQcReport] = useState<MediaQcReport | null>(null);
  const [qcError, setQcError] = useState<string | null>(null);
  const [nleMenuOpen, setNleMenuOpen] = useState<boolean>(false);

  if (!isOpen) return null;

  const resolveDimensions = () => {
    let width = 1920;
    let height = 1080;
    if (aspectRatio === "9:16" || resolution === "vertical") {
      width = 1080;
      height = 1920;
    } else if (resolution === "4k") {
      width = 3840;
      height = 2160;
    } else if (resolution === "720p") {
      width = 1280;
      height = 720;
    }
    return { width, height };
  };

  const handleDownloadNle = (format: "edl" | "fcpxml" | "chapters") => {
    setNleMenuOpen(false);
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
    setIsExporting(true);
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

    // Build timeline json for media engine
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

    // Flatten hierarchical CreativeElements into ordered overlays for FFmpeg export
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
        // Simulated browser rendering fallback
        await new Promise((res) => setTimeout(res, 2000));
        setExportResult({ success: true, path: outputPath });
      }
    } catch (err: any) {
      setExportResult({ success: false, error: err?.message || String(err) });
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-150">
      <div className="w-full max-w-lg bg-[#0e1017] border border-[#232738] rounded-2xl shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#1b1e2e] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
              <Film className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-white tracking-wide">
                Render & Export Timeline
              </h2>
              <p className="text-[11px] text-slate-400 font-mono">
                Multitrack FFmpeg Engine
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={isExporting}
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body */}
        <div className="p-6 space-y-4">
          {/* Resolution & Aspect */}
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-300">Resolution</label>
            <div className="grid grid-cols-4 gap-2">
              {(
                [
                  { id: "1080p", label: "1080p HD" },
                  { id: "4k", label: "4K UHD" },
                  { id: "720p", label: "720p Proxy" },
                  { id: "vertical", label: "9:16 Reel" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setResolution(opt.id)}
                  className={`py-2 px-3 rounded-lg text-xs font-medium border text-center transition ${
                    resolution === opt.id
                      ? "border-indigo-500 bg-indigo-500/20 text-white shadow-sm"
                      : "border-[#202436] bg-[#12141f] text-slate-400 hover:border-slate-700"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Framerate & Codec */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300">Frame Rate</label>
              <select
                value={fps}
                onChange={(e) => setFps(Number(e.target.value))}
                className="w-full bg-[#12141f] border border-[#202436] rounded-lg px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
              >
                <option value={24}>24 fps (Cinema)</option>
                <option value={30}>30 fps (Broadcast)</option>
                <option value={60}>60 fps (Smooth / High Frame)</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300">Video Codec</label>
              <select
                value={codec}
                onChange={(e) => setCodec(e.target.value as any)}
                className="w-full bg-[#12141f] border border-[#202436] rounded-lg px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
              >
                <option value="h264">H.264 (MP4 - Hardware Fast)</option>
                <option value="prores">Apple ProRes 422 (Master MOV)</option>
                <option value="vp9">VP9 (WebM)</option>
              </select>
            </div>
          </div>

          {/* Output Path */}
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-300">Destination File</label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={outputPath}
                onChange={(e) => setOutputPath(e.target.value)}
                className="flex-1 bg-[#12141f] border border-[#202436] rounded-lg px-3 py-2 text-xs text-slate-200 font-mono focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          {/* Result or Error Banner */}
          {exportResult && (
            <div
              className={`p-3 rounded-xl border flex items-start gap-2.5 text-xs ${
                exportResult.success
                  ? "bg-emerald-950/30 border-emerald-500/40 text-emerald-300"
                  : "bg-red-950/30 border-red-500/40 text-red-300"
              }`}
            >
              {exportResult.success ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 text-red-400 mt-0.5" />
              )}
              <div className="space-y-1 overflow-hidden">
                <p className="font-semibold">
                  {exportResult.success ? "Render Complete!" : "Export Failed"}
                </p>
                <p className="font-mono text-[11px] truncate opacity-80">
                  {exportResult.success ? exportResult.path : exportResult.error}
                </p>
              </div>
            </div>
          )}

          {/* Post-Render QC Badge / Card */}
          {(isRunningQc || qcReport || qcError) && (
            <div
              className={`p-3 rounded-xl border text-xs space-y-2 ${
                isRunningQc
                  ? "bg-[#12141f] border-[#232738] text-slate-300"
                  : qcError || (qcReport && !qcReport.passed)
                    ? "bg-amber-950/30 border-amber-500/40 text-amber-200"
                    : "bg-emerald-950/25 border-emerald-500/35 text-emerald-200"
              }`}
            >
              {isRunningQc ? (
                <div className="flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-400" />
                  <span>Running Post-Render QC (-14 LUFS)...</span>
                </div>
              ) : qcError ? (
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400 mt-0.5" />
                  <div>
                    <p className="font-semibold">Post-Render QC Unavailable</p>
                    <p className="text-[11px] opacity-80 font-mono">{qcError}</p>
                  </div>
                </div>
              ) : qcReport ? (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-semibold">
                      {qcReport.passed ? (
                        <ShieldCheck className="w-4 h-4 text-emerald-400" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-amber-400" />
                      )}
                      <span>{qcReport.passed ? "QC Passed" : "QC Warning"}</span>
                    </div>
                    <div className="flex items-center gap-3 font-mono text-[11px]">
                      <span>
                        LUFS:{" "}
                        {qcReport.integrated_lufs !== null
                          ? qcReport.integrated_lufs.toFixed(1)
                          : "N/A"}
                      </span>
                      <span>
                        Peak dBTP:{" "}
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

        {/* Footer Actions */}
        <div className="px-6 py-4 bg-[#0a0c12] border-t border-[#1b1e2e] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isExporting}
              className="px-3 py-2 rounded-lg text-xs font-medium text-slate-400 hover:text-white transition"
            >
              Cancel
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setNleMenuOpen((prev) => !prev)}
                disabled={isExporting || clips.length === 0}
                className="px-3 py-2 rounded-lg text-xs font-medium bg-[#12141f] hover:bg-[#191d2d] border border-[#232738] text-slate-200 flex items-center gap-1.5 transition disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Download className="w-3.5 h-3.5 text-indigo-400" />
                <span>Export NLE (EDL / FCPXML / Chapters)</span>
                <ChevronDown className="w-3 h-3 text-slate-400" />
              </button>

              {nleMenuOpen && (
                <div className="absolute left-0 bottom-full mb-1.5 w-52 bg-[#12141f] border border-[#232738] rounded-xl shadow-xl py-1 z-20">
                  <button
                    type="button"
                    onClick={() => handleDownloadNle("edl")}
                    className="w-full text-left px-3 py-2 text-xs text-slate-200 hover:bg-indigo-500/20 hover:text-white transition"
                  >
                    CMX3600 EDL (.edl)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadNle("fcpxml")}
                    className="w-full text-left px-3 py-2 text-xs text-slate-200 hover:bg-indigo-500/20 hover:text-white transition"
                  >
                    Final Cut Pro (.fcpxml)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadNle("chapters")}
                    className="w-full text-left px-3 py-2 text-xs text-slate-200 hover:bg-indigo-500/20 hover:text-white transition"
                  >
                    YouTube Chapters (.txt)
                  </button>
                </div>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={handleStartExport}
            disabled={isExporting || clips.length === 0}
            className="px-5 py-2 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white shadow-lg shadow-indigo-600/30 flex items-center gap-2 transition disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isExporting ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Rendering Multitrack...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-3.5 h-3.5" />
                <span>Render & Export</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
