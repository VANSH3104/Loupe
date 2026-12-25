import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, LayoutGrid, Pause, Play, SlidersHorizontal, Trash2, X } from "lucide-react";
import type { ClipMotionTransition, TimelineClip } from "@/types/editor";
import { evaluateCutTransition, isDirectionalPreset, isDualClipTransition, listCustomMotionPresets, type CustomAiMotionPreset, type EasingType } from "@/lib/motion-engine";
import { disposeGlTransitionCanvas, GL_TRANSITIONS, renderGlTransitionToCanvas } from "@/lib/gl-transitions";
import { subscribeLibrary } from "@/lib/library/library-registry";
import { CAMERA_MOTION_CATEGORIES, CAMERA_MOTION_PRESETS, getMotionPresetCategory } from "@/lib/stage-presets";
import { renderMotionIcon } from "@/components/sidebar/MotionPanel";
import { computeGrading } from "@/lib/color-grading";
import { StepperPill } from "@/components/ui/stepper-pill";
import { SliderRow } from "@/components/ui/slider-row";

interface MotionInspectorPanelProps {
  clip: TimelineClip;
  outgoingClip?: TimelineClip;
  trackName?: string;
  totalCutCount: number;
  onUpdateMotion: (clipId: string, patch: Partial<ClipMotionTransition>) => void;
  onApplyToAllCuts: (motion: ClipMotionTransition, trackId: string) => void;
  onRemoveMotion: (clipId: string) => void;
  onClose: () => void;
}

const EASING_OPTIONS: Array<{
  id: EasingType;
  label: string;
  path: string;
}> = [
  { id: "linear", label: "Linear", path: "M 3 15 L 17 5" },
  { id: "ease-in", label: "Ease in", path: "M 3 15 Q 13 15 17 5" },
  { id: "ease-out", label: "Ease out", path: "M 3 15 Q 7 5 17 5" },
  { id: "ease-in-out", label: "Smooth", path: "M 3 15 C 9 15 11 5 17 5" },
  { id: "snappy", label: "Snappy", path: "M 3 15 C 5 4 9 5 17 5" },
  { id: "expo-out", label: "Expo out", path: "M 3 15 C 4 5 7 5 17 5" },
  { id: "spring", label: "Spring", path: "M 3 15 C 7 2 12 2 17 5" },
];

const DURATION_CHIPS = [0.5, 1.0, 1.5, 2.5];

const SILHOUETTE_OUTLINE_SWATCHES: Array<{ label: string; color: string }> = [
  { label: "White", color: "#ffffff" },
  { label: "Cyan", color: "#22d3ee" },
  { label: "Rose", color: "#f43f5e" },
  { label: "Amber", color: "#f59e0b" },
  { label: "Emerald", color: "#10b981" },
];

type SilhouetteMotionExtras = ClipMotionTransition & {
  outlineColor?: string;
  outlineWidth?: number;
};

function hexToRgbTuple(hex: string): [number, number, number] {
  const clean = hex.replace("#", "").trim();
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return [0.133, 0.827, 0.933];
  const r = parseInt(full.slice(0, 2), 16) / 255;
  const g = parseInt(full.slice(2, 4), 16) / 255;
  const b = parseInt(full.slice(4, 6), 16) / 255;
  return [r, g, b];
}

const ALIGN_OPTIONS: Array<{
  id: "out" | "between" | "in";
  label: string;
  title: string;
}> = [
  { id: "out", label: "End", title: "End at cut (outgoing clip)" },
  { id: "between", label: "Center", title: "Center on cut (both clips)" },
  { id: "in", label: "Start", title: "Start at cut (incoming clip)" },
];

const DIRECTION_OPTIONS: Array<{
  id: NonNullable<ClipMotionTransition["direction"]>;
  label: string;
  icon: typeof ArrowLeft;
}> = [
  { id: "left", label: "Left", icon: ArrowLeft },
  { id: "right", label: "Right", icon: ArrowRight },
  { id: "up", label: "Up", icon: ArrowUp },
  { id: "down", label: "Down", icon: ArrowDown },
];

function createGlPreviewCardCanvas(label: string, topColor: string, bottomColor: string, accentColor: string): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = 320;
  c.height = 180;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  const grad = ctx.createLinearGradient(0, 0, 320, 180);
  grad.addColorStop(0, topColor);
  grad.addColorStop(1, bottomColor);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 320, 180);

  ctx.fillStyle = accentColor;
  ctx.beginPath();
  ctx.arc(240, 62, 34, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "rgba(255,255,255,0.12)";
  ctx.fillRect(24, 128, 120, 8);
  ctx.fillRect(24, 144, 72, 6);

  ctx.fillStyle = "rgba(255,255,255,0.85)";
  ctx.font = "600 18px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillText(label, 24, 42);
  return c;
}

export function MotionInspectorPanel({
  clip,
  outgoingClip,
  trackName = "Track",
  totalCutCount: _totalCutCount,
  onUpdateMotion,
  onApplyToAllCuts: _onApplyToAllCuts,
  onRemoveMotion,
  onClose,
}: MotionInspectorPanelProps) {
  const mt = clip.motionTransition;
  const [previewProgress, setPreviewProgress] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [inspectorTab, setInspectorTab] = useState<"general" | "templates">("general");
  const rafRef = useRef<number | null>(null);
  const progressRef = useRef(0);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const outgoingVideoRef = useRef<HTMLVideoElement | null>(null);
  const outgoingImgRef = useRef<HTMLImageElement | null>(null);
  const glCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const glImgRef = useRef<HTMLImageElement | null>(null);
  const glFallbackFromRef = useRef<HTMLCanvasElement | null>(null);
  const glFallbackToRef = useRef<HTMLCanvasElement | null>(null);
  const drawGlFrameRef = useRef<(progress: number) => void>(() => {});
  const [glRenderFailed, setGlRenderFailed] = useState(false);
  const [customPresets, setCustomPresets] = useState<CustomAiMotionPreset[]>(() => listCustomMotionPresets());
  const clipFilterCss = useMemo(
    () => computeGrading(clip.colorGrade, `motion-inspector-${clip.id}`).filterCss,
    [clip.colorGrade, clip.id]
  );

  useEffect(() => {
    setCustomPresets(listCustomMotionPresets());
    return subscribeLibrary("camera-motion", () => setCustomPresets(listCustomMotionPresets()));
  }, []);

  drawGlFrameRef.current = (progress: number) => {
    if (!mt?.glsl) return;
    const canvas = glCanvasRef.current;
    if (!canvas) return;

    if (!glFallbackFromRef.current) {
      glFallbackFromRef.current = createGlPreviewCardCanvas("A", "#1e293b", "#0f172a", "rgba(56, 189, 248, 0.25)");
    }
    if (!glFallbackToRef.current) {
      glFallbackToRef.current = createGlPreviewCardCanvas("B", "#312e81", "#0f172a", "rgba(167, 139, 250, 0.3)");
    }

    const outVideoEl = outgoingVideoRef.current;
    const outImgEl = outgoingImgRef.current;
    const fromSource: TexImageSource | null =
      outVideoEl && outVideoEl.readyState >= 2
        ? outVideoEl
        : outImgEl && outImgEl.complete && outImgEl.naturalWidth > 0
          ? outImgEl
          : glFallbackFromRef.current;

    const videoEl = videoRef.current;
    const imgEl = glImgRef.current;
    const toSource: TexImageSource | null =
      videoEl && videoEl.readyState >= 2
        ? videoEl
        : imgEl && imgEl.complete && imgEl.naturalWidth > 0
          ? imgEl
          : glFallbackToRef.current;

    if (!fromSource || !toSource) return;
    const gridModeNum =
      mt.gridMode === "vertical"
        ? 1
        : mt.gridMode === "random"
          ? 2
          : mt.gridMode === "radial"
            ? 3
            : 0;
    const mtExtras = mt as SilhouetteMotionExtras;
    const outlineColor = mtExtras.outlineColor ?? "#22d3ee";
    const outlineWidth = mtExtras.outlineWidth ?? 3;
    try {
      const res = renderGlTransitionToCanvas(
        canvas,
        mt.glsl,
        fromSource,
        toSource,
        progress,
        320,
        180,
        mt.intensity ?? 1,
        gridModeNum,
        mt.glsl === "silhouette-flash"
          ? { outlineColor: hexToRgbTuple(outlineColor), outlineWidth }
          : undefined
      );
      if (glRenderFailed !== !res.ok) setGlRenderFailed(!res.ok);
    } catch {
      if (!glRenderFailed) setGlRenderFailed(true);
    }
  };

  useEffect(() => {
    if (!mt || isPaused) return;
    const cycleMs = Math.max(600, (mt.duration || 1.5) * 1000);
    const totalMs = cycleMs + 400;
    let start = performance.now() - progressRef.current * cycleMs;
    let lastStateUpdate = 0;
    let lastGlDraw = 0;

    const loop = (now: number) => {
      const elapsed = (now - start) % totalMs;
      const p = Math.min(1, elapsed / cycleMs);
      progressRef.current = p;
      if (progressBarRef.current) {
        progressBarRef.current.style.transform = `scaleX(${p})`;
      }
      if (mt.glsl) {
        if (now - lastGlDraw >= 33) {
          lastGlDraw = now;
          drawGlFrameRef.current(p);
        }
      } else if (now - lastStateUpdate >= 45) {
        lastStateUpdate = now;
        setPreviewProgress(p);
      }
      rafRef.current = requestAnimationFrame(loop);
    };

    rafRef.current = requestAnimationFrame(loop);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [mt?.presetId, mt?.glsl, mt?.duration, mt?.easing, mt?.intensity, isPaused]);

  useEffect(() => {
    for (const v of [videoRef.current, outgoingVideoRef.current]) {
      if (!v) continue;
      if (isPaused) {
        v.pause();
      } else {
        v.play().catch(() => {});
      }
    }
  }, [isPaused]);

  useEffect(() => {
    setGlRenderFailed(false);
  }, [mt?.glsl]);

  useEffect(() => {
    return () => {
      if (glCanvasRef.current) {
        disposeGlTransitionCanvas(glCanvasRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!mt?.glsl) return;
    drawGlFrameRef.current(progressRef.current);
  }, [
    mt?.glsl,
    mt?.intensity,
    mt?.gridMode,
    (mt as SilhouetteMotionExtras | undefined)?.outlineColor,
    (mt as SilhouetteMotionExtras | undefined)?.outlineWidth,
    outgoingClip?.id,
    clip.id,
  ]);

  if (!mt) return null;

  const dur = Math.max(0.2, mt.duration || 1.5);
  const currentAlign: "out" | "between" | "in" =
    mt.position === "in" || mt.position === "out" ? mt.position : "between";
  const previewPhase: "outgoing" | "incoming" =
    currentAlign === "out"
      ? "outgoing"
      : currentAlign === "in"
        ? "incoming"
        : previewProgress < 0.5
          ? "outgoing"
          : "incoming";
  const previewTime =
    currentAlign === "out"
      ? (previewProgress - 1) * dur
      : currentAlign === "in"
        ? previewProgress * dur
        : (previewProgress - 0.5) * dur;

  const isVideoClip = clip.type !== "image" && Boolean(clip.url);
  const previewImg = clip.thumbnailUrl || (clip.type === "image" ? clip.url : undefined);
  const isOutgoingVideoClip = Boolean(outgoingClip && outgoingClip.type !== "image" && outgoingClip.url);
  const outgoingPreviewImg = outgoingClip
    ? outgoingClip.thumbnailUrl || (outgoingClip.type === "image" ? outgoingClip.url : undefined)
    : undefined;
  const outEndSrc = outgoingClip
    ? (outgoingClip.sourceIn ?? outgoingClip.offset ?? 0) +
      outgoingClip.duration * (outgoingClip.speed ?? 1)
    : 0;
  const activeEasing = (mt.easing as EasingType) || "ease-in-out";
  const supportsDirection = isDirectionalPreset(mt.presetId);
  const activeEasingLabel = EASING_OPTIONS.find((e) => e.id === activeEasing)?.label || "Ease in and out";

  const isDual = currentAlign === "between" && isDualClipTransition(mt.presetId);
  const evalOutgoingMotion = isDual
    ? evaluateCutTransition(mt.presetId, previewTime, 0, dur, "outgoing", {
        intensity: mt.intensity ?? 1.0,
        easing: activeEasing,
        bezier: mt.bezier,
        direction: supportsDirection ? mt.direction : undefined,
        alignment: currentAlign,
        coverClamp: true,
      })
    : null;
  const evalMotion = evaluateCutTransition(
    mt.presetId,
    previewTime,
    0,
    dur,
    isDual ? "incoming" : previewPhase,
    {
      intensity: mt.intensity ?? 1.0,
      easing: activeEasing,
      bezier: mt.bezier,
      direction: supportsDirection ? mt.direction : undefined,
      alignment: currentAlign,
      coverClamp: true,
      customKeyframes: mt.customKeyframes,
      outgoingKeyframes: mt.outgoingKeyframes,
      incomingKeyframes: mt.incomingKeyframes,
    }
  );

  return (
    <div className="w-full h-full flex flex-col bg-[#0e0f13] overflow-hidden select-none">
      {/* Header */}
      <div className="px-3.5 pt-3 pb-2.5 border-b border-[#1f2230] shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0 text-xs">
            <span className="text-zinc-500 shrink-0">{trackName}</span>
            <span className="text-zinc-600">/</span>
            <span className="text-zinc-100 font-medium truncate" title={clip.name}>
              {clip.name}
            </span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => {
                onRemoveMotion(clip.id);
                onClose();
              }}
              className="p-1 rounded hover:bg-red-500/15 text-zinc-400 hover:text-red-400 transition cursor-pointer"
              title="Remove motion"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded hover:bg-white/[0.08] text-zinc-400 hover:text-white transition cursor-pointer"
              title="Back to Motion presets"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2.5 custom-scrollbar">
        {/* Segmented Tab Switcher (matches StagePanel General / Layout & Sources) */}
        <div className="flex items-center p-1 rounded-xl bg-[#14151a] border border-[#24252d]">
          <button
            type="button"
            onClick={() => setInspectorTab("general")}
            className={`flex-1 py-1.5 px-2.5 rounded-lg text-[11px] font-medium flex items-center justify-center gap-1.5 transition cursor-pointer ${
              inspectorTab === "general"
                ? "bg-[#22242e] text-white shadow-xs border border-white/[0.08]"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>General</span>
          </button>
          <button
            type="button"
            onClick={() => setInspectorTab("templates")}
            className={`flex-1 py-1.5 px-2.5 rounded-lg text-[11px] font-medium flex items-center justify-center gap-1.5 transition cursor-pointer ${
              inspectorTab === "templates"
                ? "bg-[#22242e] text-white shadow-xs border border-white/[0.08]"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            <span>Templates</span>
          </button>
        </div>

        {inspectorTab === "templates" ? (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500 px-0.5">
                Shader Blend (both clips)
              </div>
              <div className="grid grid-cols-3 gap-2">
                {GL_TRANSITIONS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    aria-pressed={mt.glsl === t.id}
                    onClick={() => {
                      const nextGlsl = mt.glsl === t.id ? undefined : t.id;
                      const matchingPreset = CAMERA_MOTION_PRESETS.find((p) => p.glsl === nextGlsl);
                      onUpdateMotion(clip.id, {
                        glsl: nextGlsl,
                        ...(nextGlsl
                          ? {
                              name: matchingPreset?.name ?? t.name,
                              shortLabel: matchingPreset?.shortLabel ?? t.name.slice(0, 6),
                            }
                          : {}),
                        position: "between",
                      });
                    }}
                    className={`px-1.5 py-2 rounded-xl border text-[9px] font-medium transition cursor-pointer ${
                      mt.glsl === t.id
                        ? "bg-[#16171d] border-zinc-400 text-white ring-1 ring-zinc-400/50"
                        : "bg-[#101116] border-[#24252d] text-zinc-300 hover:border-zinc-500"
                    }`}
                  >
                    {t.name}
                  </button>
                ))}
              </div>
            </div>
            {CAMERA_MOTION_CATEGORIES.map((section) => {
              const items = CAMERA_MOTION_PRESETS.filter(
                (p) => getMotionPresetCategory(p) === section.id
              );
              if (items.length === 0) return null;
              return (
                <div key={section.id} className="space-y-1.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500 px-0.5">
                    {section.label}
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {items.map((preset) => {
                      const isSelected = preset.glsl
                        ? mt.glsl === preset.glsl
                        : !mt.glsl && mt.presetId === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => {
                            const defaultDir =
                              preset.id === "motion-whip-pan" ||
                              preset.id === "motion-slide"
                                ? "right"
                                : "left";
                            onUpdateMotion(clip.id, {
                              glsl: preset.glsl,
                              presetId: preset.id,
                              name: preset.name,
                              shortLabel: preset.shortLabel,
                              direction: isDirectionalPreset(preset.id) ? defaultDir : undefined,
                            });
                          }}
                          className={`group p-1.5 rounded-xl border transition cursor-pointer flex flex-col gap-1 items-center text-center ${
                            isSelected
                              ? "bg-[#16171d] border-zinc-400 shadow-sm ring-1 ring-zinc-400/50"
                              : "bg-[#101116] hover:bg-[#1a1b22] border-[#24252d] hover:border-zinc-500"
                          }`}
                        >
                          <div className="relative w-full aspect-[16/10] rounded-md bg-[#0c0d12] border border-[#24252d] flex items-center justify-center overflow-hidden">
                            <div className="text-zinc-300 group-hover:text-white group-hover:scale-105 transition-transform">
                              {renderMotionIcon(preset.iconType, "w-3.5 h-3.5")}
                            </div>
                            <span className="absolute bottom-0.5 right-0.5 text-[7px] font-mono text-zinc-400 px-1 rounded bg-[#181a22] leading-tight">
                              {preset.shortLabel}
                            </span>
                          </div>
                          <span className="text-[9px] font-medium text-zinc-300 group-hover:text-white truncate w-full leading-tight">
                            {preset.name}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
            {customPresets.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500 px-0.5">
                  Custom
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {customPresets.map((preset) => {
                    const customGlsl = preset.glsl ?? (preset.glslBody ? preset.id : undefined);
                    const isSelected = mt.presetId === preset.id && (customGlsl ? mt.glsl === customGlsl : !mt.glsl);
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() =>
                          onUpdateMotion(clip.id, {
                            glsl: customGlsl,
                            presetId: preset.id,
                            name: preset.name,
                            shortLabel: preset.shortLabel || "AI",
                            direction: undefined,
                            customKeyframes: preset.keyframes as ClipMotionTransition["customKeyframes"],
                            outgoingKeyframes: preset.outgoingKeyframes as ClipMotionTransition["outgoingKeyframes"],
                            incomingKeyframes: preset.incomingKeyframes as ClipMotionTransition["incomingKeyframes"],
                            ...(preset.easing ? { easing: preset.easing } : {}),
                            ...(preset.defaultIntensity !== undefined ? { intensity: preset.defaultIntensity } : {}),
                          })
                        }
                        className={`group p-1.5 rounded-xl border transition cursor-pointer flex flex-col gap-1 items-center text-center ${
                          isSelected
                            ? "bg-[#16171d] border-zinc-400 shadow-sm ring-1 ring-zinc-400/50"
                            : "bg-[#101116] hover:bg-[#1a1b22] border-[#24252d] hover:border-zinc-500"
                        }`}
                      >
                        <div className="relative w-full aspect-[16/10] rounded-md bg-[#0c0d12] border border-[#24252d] flex items-center justify-center overflow-hidden">
                          <div className="text-zinc-300 group-hover:text-white group-hover:scale-105 transition-transform">
                            {renderMotionIcon("drift", "w-3.5 h-3.5")}
                          </div>
                          <span className="absolute bottom-0.5 right-0.5 text-[7px] font-mono text-zinc-400 px-1 rounded bg-[#181a22] leading-tight">
                            {preset.shortLabel || "AI"}
                          </span>
                        </div>
                        <span className="text-[9px] font-medium text-zinc-300 group-hover:text-white truncate w-full leading-tight">
                          {preset.name}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        ) : (
          <>
        {/* Live Animated Mini-Preview (click to pause/play) */}
        <div
          onClick={() => setIsPaused((p) => !p)}
          title={isPaused ? "Click to play preview" : "Click to pause preview"}
          className="relative w-full aspect-[16/9] rounded-xl overflow-hidden border border-[#24252d] bg-[#14151a] cursor-pointer group"
        >
          {mt.glsl ? (
            <>
              {isOutgoingVideoClip && outgoingClip && (
                <video
                  ref={outgoingVideoRef}
                  src={outgoingClip.url}
                  poster={outEndSrc > 0.05 ? undefined : outgoingClip.thumbnailUrl}
                  muted
                  playsInline
                  loop
                  autoPlay
                  crossOrigin={outgoingClip.url?.startsWith("http") ? "anonymous" : undefined}
                  onLoadedMetadata={(e) => {
                    const winStart = Math.max(0, outEndSrc - 5);
                    if (e.currentTarget.currentTime < winStart || e.currentTarget.currentTime > outEndSrc) {
                      e.currentTarget.currentTime = winStart;
                    }
                  }}
                  onTimeUpdate={(e) => {
                    const winStart = Math.max(0, outEndSrc - 5);
                    const winEnd = Math.max(winStart + 0.5, outEndSrc);
                    if (e.currentTarget.currentTime >= winEnd || e.currentTarget.currentTime < winStart - 0.1) {
                      e.currentTarget.currentTime = winStart;
                    }
                  }}
                  className="absolute inset-0 w-full h-full object-cover opacity-0 pointer-events-none"
                />
              )}
              {!isOutgoingVideoClip && outgoingPreviewImg && (
                <img
                  ref={outgoingImgRef}
                  src={outgoingPreviewImg}
                  alt=""
                  crossOrigin={outgoingPreviewImg.startsWith("http") ? "anonymous" : undefined}
                  className="absolute inset-0 w-full h-full object-cover opacity-0 pointer-events-none"
                />
              )}
              {isVideoClip && (
                <video
                  ref={videoRef}
                  src={clip.url}
                  poster={(clip.sourceIn ?? clip.offset ?? 0) > 0.05 ? undefined : clip.thumbnailUrl}
                  muted
                  playsInline
                  loop
                  autoPlay
                  crossOrigin={clip.url?.startsWith("http") ? "anonymous" : undefined}
                  onLoadedMetadata={(e) => {
                    const cutSrc = clip.sourceIn ?? clip.offset ?? 0;
                    if (e.currentTarget.currentTime < cutSrc || e.currentTarget.currentTime > cutSrc + 5) {
                      e.currentTarget.currentTime = cutSrc;
                    }
                  }}
                  onTimeUpdate={(e) => {
                    const cutSrc = clip.sourceIn ?? clip.offset ?? 0;
                    const winEnd = cutSrc + Math.min(5, Math.max(0.5, clip.duration || 5));
                    if (e.currentTarget.currentTime >= winEnd || e.currentTarget.currentTime < cutSrc - 0.1) {
                      e.currentTarget.currentTime = cutSrc;
                    }
                  }}
                  className="sr-only"
                />
              )}
              {!isVideoClip && previewImg && (
                <img
                  ref={glImgRef}
                  src={previewImg}
                  alt=""
                  crossOrigin="anonymous"
                  className="sr-only"
                />
              )}
              {glRenderFailed ? (
                <div className="w-full h-full bg-[#14151a] flex flex-col items-center justify-center gap-1 text-[11px] font-mono text-zinc-300">
                  <span>{GL_TRANSITIONS.find((t) => t.id === mt.glsl)?.name ?? mt.glsl}</span>
                  <span className="text-[10px] text-zinc-500">{Math.round(progressRef.current * 100)}%</span>
                </div>
              ) : (
                <canvas
                  ref={glCanvasRef}
                  width={320}
                  height={180}
                  className="w-full h-full object-cover"
                />
              )}
            </>
          ) : (
            <>
              {isDual && evalOutgoingMotion && (
                <div
                  style={{
                    transform: `scale(${evalOutgoingMotion.scale.toFixed(4)}) rotate(${evalOutgoingMotion.rotation.toFixed(2)}deg) translate3d(${(evalOutgoingMotion.offsetX * 100).toFixed(2)}%, ${(evalOutgoingMotion.offsetY * 100).toFixed(2)}%, 0)`,
                    transformOrigin: "center center",
                    opacity: evalOutgoingMotion.opacity ?? 1,
                    clipPath: evalOutgoingMotion.clipPath,
                  }}
                  className="absolute inset-0 w-full h-full will-change-transform"
                >
                  {previewImg ? (
                    <img src={previewImg} alt="Outgoing clip" className="w-full h-full object-cover brightness-50 grayscale contrast-125" />
                  ) : isVideoClip ? (
                    <video
                      ref={outgoingVideoRef}
                      src={clip.url}
                      muted
                      playsInline
                      loop
                      autoPlay
                      onLoadedMetadata={(e) => {
                        const cutSrc = clip.sourceIn ?? clip.offset ?? 0;
                        const winStart = Math.max(0, cutSrc - 5);
                        if (e.currentTarget.currentTime < winStart || e.currentTarget.currentTime > cutSrc) {
                          e.currentTarget.currentTime = winStart;
                        }
                      }}
                      onTimeUpdate={(e) => {
                        const cutSrc = clip.sourceIn ?? clip.offset ?? 0;
                        const winStart = Math.max(0, cutSrc - 5);
                        const winEnd = Math.max(winStart + 0.5, cutSrc);
                        if (e.currentTarget.currentTime >= winEnd || e.currentTarget.currentTime < winStart - 0.1) {
                          e.currentTarget.currentTime = winStart;
                        }
                      }}
                      className="w-full h-full object-cover brightness-50 grayscale contrast-125"
                    />
                  ) : null}
                  <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded bg-black/70 border border-white/10 text-[9px] font-mono text-zinc-400 pointer-events-none">
                    A
                  </span>
                </div>
              )}
              {isVideoClip ? (
                <div
                  style={{
                    clipPath: evalMotion.clipPath,
                    opacity: evalMotion.opacity ?? 1,
                  }}
                  className="absolute inset-0 w-full h-full overflow-hidden"
                >
                  <video
                    ref={videoRef}
                    src={clip.url}
                    poster={(clip.sourceIn ?? clip.offset ?? 0) > 0.05 ? undefined : clip.thumbnailUrl}
                    muted
                    playsInline
                    loop
                    autoPlay
                    onLoadedMetadata={(e) => {
                      const cutSrc = clip.sourceIn ?? clip.offset ?? 0;
                      if (e.currentTarget.currentTime < cutSrc || e.currentTarget.currentTime > cutSrc + 5) {
                        e.currentTarget.currentTime = cutSrc;
                      }
                    }}
                    onTimeUpdate={(e) => {
                      const cutSrc = clip.sourceIn ?? clip.offset ?? 0;
                      const winEnd = cutSrc + Math.min(5, Math.max(0.5, clip.duration || 5));
                      if (e.currentTarget.currentTime >= winEnd || e.currentTarget.currentTime < cutSrc - 0.1) {
                        e.currentTarget.currentTime = cutSrc;
                      }
                    }}
                    style={{
                      transform: `scale(${evalMotion.scale.toFixed(4)}) rotate(${evalMotion.rotation.toFixed(2)}deg) translate3d(${(evalMotion.offsetX * 100).toFixed(2)}%, ${(evalMotion.offsetY * 100).toFixed(2)}%, 0)`,
                      transformOrigin: "center center",
                      filter: clipFilterCss,
                    }}
                    className="w-full h-full object-cover will-change-transform"
                  />
                </div>
              ) : previewImg ? (
                <div
                  style={{
                    clipPath: evalMotion.clipPath,
                    opacity: evalMotion.opacity ?? 1,
                  }}
                  className="absolute inset-0 w-full h-full overflow-hidden"
                >
                  <img
                    src={previewImg}
                    alt={clip.name}
                    style={{
                      transform: `translate3d(${(evalMotion.offsetX * 100).toFixed(2)}%, ${(evalMotion.offsetY * 100).toFixed(2)}%, 0) scale(${evalMotion.scale.toFixed(4)}) rotate(${evalMotion.rotation.toFixed(2)}deg)`,
                      transformOrigin: "center center",
                      filter: clipFilterCss,
                    }}
                    className="w-full h-full object-cover will-change-transform"
                  />
                </div>
              ) : (
                <div
                  style={{
                    transform: `translate3d(${(evalMotion.offsetX * 100).toFixed(2)}%, ${(evalMotion.offsetY * 100).toFixed(2)}%, 0) scale(${evalMotion.scale.toFixed(4)}) rotate(${evalMotion.rotation.toFixed(2)}deg)`,
                  }}
                  className="w-full h-full bg-[#14151a] flex items-center justify-center text-[11px] font-mono text-zinc-400"
                >
                  {mt.shortLabel || mt.name || "MT"}
                </div>
              )}
            </>
          )}

          {/* Play/Pause Toggle + Live HUD Pill */}
          <div className="absolute left-2.5 bottom-4 flex items-center gap-1.5 pointer-events-none">
            <span className="px-2 py-0.5 rounded-md bg-black/70 backdrop-blur-xs border border-white/10 text-[10px] font-mono text-zinc-200">
              {(typeof mt.duration === "number" ? mt.duration : 0).toFixed(1)}s · {activeEasingLabel}
            </span>
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setIsPaused((p) => !p);
            }}
            className="absolute right-2.5 bottom-4 w-6 h-6 rounded-full bg-black/70 hover:bg-black/90 backdrop-blur-xs border border-white/15 flex items-center justify-center text-white transition cursor-pointer"
            title={isPaused ? "Play preview" : "Pause preview"}
          >
            {isPaused ? (
              <Play className="w-3 h-3 ml-0.5" fill="currentColor" />
            ) : (
              <Pause className="w-3 h-3" fill="currentColor" />
            )}
          </button>

          {/* Bottom Progress Scrub Indicator */}
          <div className="absolute left-2.5 right-2.5 bottom-2 h-1 rounded-full bg-white/20 overflow-hidden pointer-events-none">
            <div
              ref={progressBarRef}
              style={{ transform: "scaleX(0)" }}
              className="h-full w-full origin-left bg-white rounded-full will-change-transform"
            />
          </div>
        </div>

        {/* Timing & Intensity Card */}
        <div className="p-2.5 rounded-xl bg-[#14151a] border border-[#24252d] space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-zinc-300 font-medium">Duration</span>
            <div className="w-24 shrink-0 flex">
              <StepperPill
                prefix=""
                value={Number((typeof mt.duration === "number" ? mt.duration : 0).toFixed(1))}
                min={0.2}
                max={Math.max(30, Number((clip.duration || 10).toFixed(1)))}
                step={0.1}
                decimals={1}
                unit="s"
                onChange={(val) => onUpdateMotion(clip.id, { duration: Number(val.toFixed(2)) })}
              />
            </div>
          </div>

          {/* Quick Decimal Point Chips */}
          <div className="grid grid-cols-4 gap-1">
            {DURATION_CHIPS.map((sec) => {
              const active = Math.abs(mt.duration - sec) < 0.05;
              return (
                <button
                  key={sec}
                  type="button"
                  onClick={() => onUpdateMotion(clip.id, { duration: sec })}
                  className={`py-1 rounded-md text-[11px] font-mono border transition cursor-pointer ${
                    active
                      ? "bg-[#24252d] border-zinc-400 text-white"
                      : "bg-[#0e0f13] border-[#24252d] text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {sec.toFixed(1)}s
                </button>
              );
            })}
          </div>

          <div className="pt-1 border-t border-white/[0.05]">
            <SliderRow
              label="Intensity"
              value={Math.round((mt.intensity ?? 1.0) * 100)}
              min={25}
              max={250}
              step={5}
              unit="%"
              onChange={(val) => onUpdateMotion(clip.id, { intensity: Number((val / 100).toFixed(2)) })}
            />
          </div>
        </div>

        {/* Curve, Alignment & Conditional Direction Card */}
        <div className="p-2.5 rounded-xl bg-[#14151a] border border-[#24252d] space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-zinc-300 font-medium shrink-0">Align</span>
            {mt.glsl ? (
              <span className="text-[10px] text-zinc-400 text-right">
                WebGL transitions blend across the cut
              </span>
            ) : (
              <div className="flex items-center gap-1 bg-[#0e0f13] p-0.5 rounded-lg border border-[#24252d]">
                {ALIGN_OPTIONS.map((al) => {
                  const currentAlign =
                    mt.position === "in" || mt.position === "out" ? mt.position : "between";
                  const active = currentAlign === al.id;
                  return (
                    <button
                      key={al.id}
                      type="button"
                      title={al.title}
                      onClick={() => onUpdateMotion(clip.id, { position: al.id })}
                      className={`px-2 py-1 rounded-md text-[11px] font-medium transition cursor-pointer ${
                        active
                          ? "bg-[#24252d] text-white"
                          : "text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      {al.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {mt.glsl === "grid" && (
            <div className="space-y-1.5 pt-2 border-t border-white/[0.05]">
              <span className="text-[11px] text-zinc-400 font-medium block">Grid Style</span>
              <div className="grid grid-cols-4 gap-1">
                {(
                  [
                    { id: "horizontal", label: "Horiz" },
                    { id: "vertical", label: "Vert" },
                    { id: "random", label: "Random" },
                    { id: "radial", label: "Center" },
                  ] as const
                ).map((gm) => {
                  const active = (mt.gridMode ?? "horizontal") === gm.id;
                  return (
                    <button
                      key={gm.id}
                      type="button"
                      onClick={() => onUpdateMotion(clip.id, { gridMode: gm.id })}
                      className={`py-1 rounded-md text-[10px] font-medium border transition cursor-pointer ${
                        active
                          ? "bg-[#24252d] border-zinc-400 text-white"
                          : "bg-[#0e0f13] border-[#24252d] text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      {gm.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {mt.glsl === "silhouette-flash" && (() => {
            const mtExtras = mt as SilhouetteMotionExtras;
            const activeOutlineColor = mtExtras.outlineColor ?? "#22d3ee";
            const activeOutlineWidth = mtExtras.outlineWidth ?? 3;
            return (
              <div className="space-y-2.5 pt-2 border-t border-white/[0.05]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-zinc-300 font-medium">RGB Boundary</span>
                  <div className="flex items-center gap-1.5">
                    {SILHOUETTE_OUTLINE_SWATCHES.map((swatch) => {
                      const active = activeOutlineColor.toLowerCase() === swatch.color.toLowerCase();
                      return (
                        <button
                          key={swatch.color}
                          type="button"
                          title={swatch.label}
                          aria-label={`Set outline color ${swatch.label}`}
                          onClick={() =>
                            onUpdateMotion(clip.id, { outlineColor: swatch.color } as Partial<ClipMotionTransition>)
                          }
                          style={{ backgroundColor: swatch.color }}
                          className={`w-4 h-4 rounded-full border transition cursor-pointer ${
                            active
                              ? "border-white ring-2 ring-white/40 scale-110"
                              : "border-white/25 hover:scale-105"
                          }`}
                        />
                      );
                    })}
                    <label
                      className="relative w-5 h-5 rounded-md border border-[#24252d] bg-[#0e0f13] flex items-center justify-center overflow-hidden cursor-pointer hover:border-zinc-400 transition"
                      title="Custom RGB color"
                    >
                      <span
                        className="w-3 h-3 rounded-xs border border-white/20"
                        style={{ backgroundColor: activeOutlineColor }}
                      />
                      <input
                        type="color"
                        aria-label="Custom RGB outline color"
                        value={activeOutlineColor}
                        onChange={(e) =>
                          onUpdateMotion(clip.id, { outlineColor: e.target.value } as Partial<ClipMotionTransition>)
                        }
                        className="absolute inset-0 opacity-0 cursor-pointer"
                      />
                    </label>
                  </div>
                </div>
                <SliderRow
                  label="Outline Width"
                  value={activeOutlineWidth}
                  min={0}
                  max={10}
                  step={0.5}
                  unit="px"
                  onChange={(val) =>
                    onUpdateMotion(clip.id, { outlineWidth: Number(val.toFixed(1)) } as Partial<ClipMotionTransition>)
                  }
                />
              </div>
            );
          })()}

          <div className="pt-2 border-t border-white/[0.05] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-zinc-300 font-medium shrink-0">Easing</span>
              <span className="text-[10px] font-mono text-zinc-400">{activeEasingLabel}</span>
            </div>
            <div className="grid grid-cols-7 gap-1 bg-[#0e0f13] p-1 rounded-lg border border-[#24252d]">
              {EASING_OPTIONS.map((opt) => {
                const active = activeEasing === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    title={opt.label}
                    onClick={() => onUpdateMotion(clip.id, { easing: opt.id })}
                    className={`h-7 rounded-md flex items-center justify-center border transition cursor-pointer ${
                      active
                        ? "bg-[#24252d] border-zinc-400 text-white"
                        : "bg-transparent border-transparent hover:bg-white/[0.05] text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    <svg viewBox="0 0 20 20" className="w-4 h-4 fill-none stroke-current" strokeWidth="1.75" strokeLinecap="round">
                      <path d={opt.path} />
                    </svg>
                  </button>
                );
              })}
            </div>
          </div>

          {supportsDirection && (
            <div className="pt-2 border-t border-white/[0.05] flex items-center justify-between gap-2">
              <span className="text-xs text-zinc-300 font-medium shrink-0">Direction</span>
              <div className="flex items-center gap-1">
                {DIRECTION_OPTIONS.map((dir) => {
                  const Icon = dir.icon;
                  const inferredDir =
                    mt.direction ||
                    (mt.presetId === "motion-whip-pan" || mt.presetId === "motion-slide"
                      ? "right"
                      : mt.presetId === "motion-pan-left"
                        ? "left"
                        : undefined);
                  const active = inferredDir === dir.id;
                  return (
                    <button
                      key={dir.id}
                      type="button"
                      title={dir.label}
                      onClick={() =>
                        onUpdateMotion(clip.id, {
                          direction: dir.id,
                        })
                      }
                      className={`w-8 h-7 rounded-md flex items-center justify-center border transition cursor-pointer ${
                        active
                          ? "bg-[#24252d] border-zinc-400 text-white"
                          : "bg-transparent border-transparent hover:bg-white/[0.05] text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" strokeWidth={1.75} />
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
          </>
        )}
      </div>
    </div>
  );
}
