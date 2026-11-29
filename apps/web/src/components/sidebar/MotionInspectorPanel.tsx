import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Trash2, X } from "lucide-react";
import type { ClipMotionTransition, TimelineClip } from "@/types/editor";
import { evaluateMotionAtTime, type EasingType } from "@/lib/motion-engine";
import { StepperPill } from "@/components/ui/stepper-pill";
import { SliderRow } from "@/components/ui/slider-row";

interface MotionInspectorPanelProps {
  clip: TimelineClip;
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
  { id: "ease-in-out", label: "Ease in and out", path: "M 3 15 C 9 15 11 5 17 5" },
];

const PLACEMENT_OPTIONS: Array<{ id: ClipMotionTransition["position"]; label: string }> = [
  { id: "between", label: "Cut" },
  { id: "in", label: "In" },
  { id: "out", label: "Out" },
  { id: "full", label: "Full" },
];

const DIRECTION_OPTIONS: Array<{
  id: NonNullable<ClipMotionTransition["direction"]>;
  label: string;
  icon: typeof ArrowLeft;
  presetId: string;
}> = [
  { id: "left", label: "Left", icon: ArrowLeft, presetId: "motion-pan-left" },
  { id: "right", label: "Right", icon: ArrowRight, presetId: "motion-pan-right" },
  { id: "up", label: "Up", icon: ArrowUp, presetId: "motion-tilt-up" },
  { id: "down", label: "Down", icon: ArrowDown, presetId: "motion-tilt-up" },
];

export function MotionInspectorPanel({
  clip,
  trackName = "Track",
  totalCutCount,
  onUpdateMotion,
  onApplyToAllCuts,
  onRemoveMotion,
  onClose,
}: MotionInspectorPanelProps) {
  const mt = clip.motionTransition;
  const [previewProgress, setPreviewProgress] = useState(0);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (!mt) return;
    let start = performance.now();
    const cycleMs = Math.max(600, (mt.duration || 1.5) * 1000);

    const loop = (now: number) => {
      const elapsed = (now - start) % (cycleMs + 450);
      const p = Math.min(1, elapsed / cycleMs);
      setPreviewProgress(p);
      rafRef.current = requestAnimationFrame(loop);
    };

    rafRef.current = requestAnimationFrame(loop);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [mt?.presetId, mt?.duration, mt?.easing, mt?.intensity]);

  if (!mt) return null;

  const evalMotion = evaluateMotionAtTime(
    mt.presetId,
    previewProgress * Math.max(0.2, mt.duration),
    Math.max(0.2, mt.duration),
    {
      intensity: mt.intensity ?? 1.0,
      easing: (mt.easing as EasingType) || "ease-in-out",
      coverClamp: true,
    }
  );

  const previewImg = clip.thumbnailUrl || (clip.type === "image" ? clip.url : undefined);
  const activeEasing = (mt.easing as EasingType) || "ease-in-out";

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
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-white/[0.08] text-zinc-400 hover:text-white transition cursor-pointer shrink-0"
            title="Back to Motion presets"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
        <div className="text-[11px] text-zinc-400 mt-0.5 font-mono">
          {mt.name} · {mt.duration.toFixed(1)}s
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3 custom-scrollbar">
        {/* Bulk Apply + Delete Row */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onApplyToAllCuts(mt, clip.trackId || "v1")}
            className="flex-1 h-8 px-3 rounded-lg bg-[#16171d] hover:bg-[#1e2029] border border-[#24252d] text-xs font-medium text-zinc-200 transition cursor-pointer"
          >
            Use on all {Math.max(1, totalCutCount)} cuts
          </button>
          <button
            type="button"
            onClick={() => {
              onRemoveMotion(clip.id);
              onClose();
            }}
            className="h-8 w-8 rounded-lg bg-[#16171d] hover:bg-red-500/15 border border-[#24252d] hover:border-red-500/40 text-zinc-400 hover:text-red-400 flex items-center justify-center transition cursor-pointer shrink-0"
            title="Remove motion"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Live Animated Mini-Preview */}
        <div className="relative w-full aspect-[16/9] rounded-xl overflow-hidden border border-[#24252d] bg-[#14151a]">
          {previewImg ? (
            <img
              src={previewImg}
              alt={clip.name}
              style={{
                transform: `translate3d(${(evalMotion.offsetX * 100).toFixed(2)}%, ${(evalMotion.offsetY * 100).toFixed(2)}%, 0) scale(${evalMotion.scale.toFixed(4)}) rotate(${evalMotion.rotation.toFixed(2)}deg)`,
                transformOrigin: "center center",
              }}
              className="w-full h-full object-cover will-change-transform"
            />
          ) : (
            <div
              style={{
                transform: `translate3d(${(evalMotion.offsetX * 100).toFixed(2)}%, ${(evalMotion.offsetY * 100).toFixed(2)}%, 0) scale(${evalMotion.scale.toFixed(4)}) rotate(${evalMotion.rotation.toFixed(2)}deg)`,
              }}
              className="w-full h-full bg-gradient-to-br from-[#1f2230] to-[#12131a] flex items-center justify-center text-[11px] font-mono text-zinc-400"
            >
              {mt.shortLabel}
            </div>
          )}

          {/* Bottom Progress Scrub Indicator */}
          <div className="absolute left-2.5 right-2.5 bottom-2 h-1 rounded-full bg-white/20 overflow-hidden pointer-events-none">
            <div
              style={{ width: `${Math.round(previewProgress * 100)}%` }}
              className="h-full bg-white rounded-full"
            />
          </div>
        </div>

        {/* Duration Control */}
        <div className="p-2.5 rounded-xl bg-[#14151a] border border-[#24252d] space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-zinc-300 font-medium">Duration</span>
            <StepperPill
              prefix=""
              value={Number(mt.duration.toFixed(1))}
              min={0.2}
              max={5.0}
              step={0.1}
              unit="s"
              onChange={(val) => onUpdateMotion(clip.id, { duration: Number(val.toFixed(2)) })}
            />
          </div>
          <SliderRow
            label="Intensity"
            value={Math.round((mt.intensity ?? 1.0) * 100)}
            min={25}
            max={200}
            step={5}
            unit="%"
            onChange={(val) => onUpdateMotion(clip.id, { intensity: Number((val / 100).toFixed(2)) })}
          />
        </div>

        {/* Direction Selector */}
        <div className="p-2.5 rounded-xl bg-[#14151a] border border-[#24252d] flex items-center justify-between gap-2">
          <span className="text-xs text-zinc-300 font-medium shrink-0">Direction</span>
          <div className="flex items-center gap-1">
            {DIRECTION_OPTIONS.map((dir) => {
              const Icon = dir.icon;
              const inferredDir =
                mt.direction ||
                (mt.presetId === "motion-pan-right"
                  ? "right"
                  : mt.presetId === "motion-tilt-up"
                    ? "up"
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
                      presetId:
                        mt.presetId.includes("pan") || mt.presetId.includes("tilt")
                          ? dir.presetId
                          : mt.presetId,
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

        {/* Easing Curve Selector */}
        <div className="p-2.5 rounded-xl bg-[#14151a] border border-[#24252d] flex items-center justify-between gap-2">
          <span className="text-xs text-zinc-300 font-medium shrink-0">Easing</span>
          <div className="flex items-center gap-1">
            {EASING_OPTIONS.map((opt) => {
              const active = activeEasing === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  title={opt.label}
                  onClick={() => onUpdateMotion(clip.id, { easing: opt.id })}
                  className={`w-8 h-7 rounded-md flex items-center justify-center border transition cursor-pointer ${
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

        {/* Easing Curve Selector */}
        <div className="p-2.5 rounded-xl bg-[#14151a] border border-[#24252d] flex items-center justify-between gap-2">
          <span className="text-xs text-zinc-300 font-medium shrink-0">Placement</span>
          <div className="flex items-center gap-1 bg-[#0e0f13] p-0.5 rounded-lg border border-[#24252d]">
            {PLACEMENT_OPTIONS.map((p) => {
              const active = mt.position === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onUpdateMotion(clip.id, { position: p.id })}
                  className={`px-2 py-1 rounded-md text-[11px] font-medium transition cursor-pointer ${
                    active
                      ? "bg-[#24252d] text-white"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
