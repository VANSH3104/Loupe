import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  ArrowDown,
  ArrowRightLeft,
  ArrowUp,
  Blend,
  CircleDot,
  Compass,
  Focus,
  Layers,
  Maximize2,
  Minimize2,
  MoveHorizontal,
  PanelLeftClose,
  RefreshCw,
  RotateCw,
  Send,
  SunMedium,
  Zap,
  ZoomIn,
} from "lucide-react";
import type { CameraMotionPreset } from "@/lib/stage-presets";
import type { GlTransitionId } from "@/types/editor";
import { LibraryBrowser } from "@/components/library/LibraryBrowser";
import { disposeGlTransitionCanvas, renderGlTransitionToCanvas } from "@/lib/gl-transitions";
import { resolveCameraMotionPreset } from "@/lib/library/library-registry";
import type { LibraryEntry } from "@/lib/library/library-types";

const MOTION_ICON_MAP: Record<CameraMotionPreset["iconType"], typeof Compass> = {
  zoom: ZoomIn,
  push: Maximize2,
  pull: Minimize2,
  "pan-left": MoveHorizontal,
  "pan-right": MoveHorizontal,
  tilt: ArrowUp,
  "tilt-down": ArrowDown,
  whip: Zap,
  "crash-zoom": Focus,
  dutch: RotateCw,
  breathing: Activity,
  drift: Compass,
  fade: Blend,
  fly: Send,
  "push-slide": ArrowRightLeft,
  slide: PanelLeftClose,
  dissolve: Layers,
  flash: SunMedium,
  iris: CircleDot,
  spin: RefreshCw,
  wipe: PanelLeftClose,
  crosswarp: ArrowRightLeft,
  "film-burn": SunMedium,
};

export function renderMotionIcon(iconType: CameraMotionPreset["iconType"], className = "w-4 h-4") {
  const Icon = MOTION_ICON_MAP[iconType] ?? Compass;
  return <Icon className={className} />;
}

interface MotionPanelProps {
  onApplyCameraMotion?: (motion: CameraMotionPreset) => void;
  /** Prefills the chat composer with a template request (never auto-sent). */
  onRequestAi?: (text: string) => void;
}

const glTransitionPreviewCache = new Map<string, string>();
let sharedGlTransitionCanvas: HTMLCanvasElement | null = null;
let sharedMotionFrameACanvas: HTMLCanvasElement | null = null;
let sharedMotionFrameBCanvas: HTMLCanvasElement | null = null;

function getSharedMotionFrameACanvas(): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  if (sharedMotionFrameACanvas) return sharedMotionFrameACanvas;
  const c = document.createElement("canvas");
  c.width = 160;
  c.height = 120;
  const ctx = c.getContext("2d");
  if (!ctx) return null;

  // Frame A: deep slate/indigo gradient with crisp geometric horizon & amber focal orb
  const bg = ctx.createLinearGradient(0, 0, 160, 120);
  bg.addColorStop(0, "#1e293b");
  bg.addColorStop(0.55, "#111827");
  bg.addColorStop(1, "#090d16");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 160, 120);

  // Subtle rule-of-thirds grid
  ctx.strokeStyle = "rgba(255, 255, 255, 0.06)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(53, 0);
  ctx.lineTo(53, 120);
  ctx.moveTo(107, 0);
  ctx.lineTo(107, 120);
  ctx.moveTo(0, 40);
  ctx.lineTo(160, 40);
  ctx.moveTo(0, 80);
  ctx.lineTo(160, 80);
  ctx.stroke();

  // Geometric horizon band
  ctx.fillStyle = "rgba(99, 102, 241, 0.14)";
  ctx.fillRect(0, 74, 160, 46);
  ctx.fillStyle = "rgba(165, 180, 252, 0.25)";
  ctx.fillRect(0, 74, 160, 1.5);

  // Warm amber focal orb
  const glow = ctx.createRadialGradient(112, 42, 4, 112, 42, 44);
  glow.addColorStop(0, "rgba(251, 191, 36, 0.55)");
  glow.addColorStop(0.6, "rgba(245, 158, 11, 0.16)");
  glow.addColorStop(1, "rgba(245, 158, 11, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 160, 120);

  ctx.fillStyle = "#fbbf24";
  ctx.beginPath();
  ctx.arc(112, 42, 13, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "rgba(255, 255, 255, 0.22)";
  ctx.fillRect(16, 26, 44, 5);
  ctx.fillRect(16, 36, 28, 4);

  sharedMotionFrameACanvas = c;
  return c;
}

function getSharedMotionFrameBCanvas(): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  if (sharedMotionFrameBCanvas) return sharedMotionFrameBCanvas;
  const c = document.createElement("canvas");
  c.width = 160;
  c.height = 120;
  const ctx = c.getContext("2d");
  if (!ctx) return null;

  // Frame B: rich obsidian/teal gradient with cyan architectural bars
  const bg = ctx.createLinearGradient(0, 0, 160, 120);
  bg.addColorStop(0, "#0f292e");
  bg.addColorStop(0.55, "#0b1720");
  bg.addColorStop(1, "#070b10");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 160, 120);

  const glow = ctx.createRadialGradient(48, 46, 4, 48, 46, 56);
  glow.addColorStop(0, "rgba(34, 211, 238, 0.45)");
  glow.addColorStop(0.6, "rgba(6, 182, 212, 0.14)");
  glow.addColorStop(1, "rgba(6, 182, 212, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 160, 120);

  // Cyan architectural bars
  ctx.fillStyle = "rgba(34, 211, 238, 0.72)";
  ctx.fillRect(22, 28, 10, 56);
  ctx.fillStyle = "rgba(34, 211, 238, 0.42)";
  ctx.fillRect(38, 40, 10, 44);
  ctx.fillStyle = "rgba(34, 211, 238, 0.22)";
  ctx.fillRect(54, 52, 10, 32);

  ctx.fillStyle = "rgba(255, 255, 255, 0.18)";
  ctx.fillRect(86, 36, 52, 5);
  ctx.fillRect(86, 47, 36, 4);
  ctx.fillRect(86, 57, 44, 4);

  sharedMotionFrameBCanvas = c;
  return c;
}

function renderGlTransitionPreviewDataUrl(glslId: GlTransitionId): string | null {
  if (typeof document === "undefined") return null;
  const hit = glTransitionPreviewCache.get(glslId);
  if (hit) return hit;

  const fromCanvas = getSharedMotionFrameACanvas();
  const toCanvas = getSharedMotionFrameBCanvas();
  if (!fromCanvas || !toCanvas) return null;

  if (!sharedGlTransitionCanvas) {
    sharedGlTransitionCanvas = document.createElement("canvas");
    sharedGlTransitionCanvas.width = 160;
    sharedGlTransitionCanvas.height = 120;
  }

  const res = renderGlTransitionToCanvas(
    sharedGlTransitionCanvas,
    glslId,
    fromCanvas,
    toCanvas,
    0.48,
    160,
    120
  );
  if (!res.ok) return null;

  try {
    const url = sharedGlTransitionCanvas.toDataURL("image/png");
    glTransitionPreviewCache.set(glslId, url);
    return url;
  } catch {
    return null;
  }
}

function GlTransitionHoverCanvas({ glslId }: { glslId: GlTransitionId }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let rafId: number | null = null;
    const start = performance.now();
    const durationMs = 1200;

    const tick = (now: number) => {
      const fromCanvas = getSharedMotionFrameACanvas();
      const toCanvas = getSharedMotionFrameBCanvas();
      if (fromCanvas && toCanvas) {
        const progress = ((now - start) % durationMs) / durationMs;
        renderGlTransitionToCanvas(canvas, glslId, fromCanvas, toCanvas, progress, 160, 120);
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      disposeGlTransitionCanvas(canvas);
    };
  }, [glslId]);

  return (
    <canvas
      ref={canvasRef}
      width={160}
      height={120}
      className="absolute inset-0 w-full h-full object-cover block pointer-events-none"
    />
  );
}

function getCameraHoverTransform(preset: CameraMotionPreset | undefined, isHovered: boolean): string {
  if (!isHovered) return "scale(1.02)";
  switch (preset?.iconType) {
    case "zoom":
    case "push":
    case "crash-zoom":
      return "scale(1.18)";
    case "pull":
      return "scale(0.95)";
    case "pan-left":
    case "slide":
    case "push-slide":
      return "scale(1.12) translateX(-6%)";
    case "pan-right":
    case "whip":
    case "fly":
      return "scale(1.12) translateX(6%)";
    case "tilt":
      return "scale(1.12) translateY(-5%)";
    case "tilt-down":
      return "scale(1.12) translateY(5%)";
    case "dutch":
      return "scale(1.14) rotate(5deg)";
    case "spin":
      return "scale(1.16) rotate(12deg)";
    case "breathing":
    case "drift":
      return "scale(1.09) translate(2%, -1.5%)";
    default:
      return "scale(1.08)";
  }
}

function CameraMotionPreviewCard({
  entry,
  isHovered,
}: {
  entry: LibraryEntry;
  isHovered: boolean;
}) {
  const preset = useMemo(() => resolveCameraMotionPreset(entry.id), [entry.id]);
  const glslId = preset?.glsl;
  const glUrl = useMemo(
    () => (glslId ? renderGlTransitionPreviewDataUrl(glslId) : null),
    [glslId]
  );

  if (entry.preview.kind !== "icon") return null;

  return (
    <div className="aspect-[4/3] w-full relative overflow-hidden bg-[#101218]">
      {glslId ? (
        <>
          {glUrl ? (
            <img
              src={glUrl}
              alt={entry.name}
              className="w-full h-full object-cover block pointer-events-none select-none"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-zinc-400">
              {renderMotionIcon(entry.preview.icon as CameraMotionPreset["iconType"], "w-4 h-4")}
            </div>
          )}
          {isHovered && <GlTransitionHoverCanvas glslId={glslId} />}
        </>
      ) : (
        <div className="relative w-full h-full flex items-center justify-center bg-[radial-gradient(circle_at_50%_35%,rgba(255,255,255,0.06),transparent_70%)]">
          {/* Subtle rule-of-thirds viewfinder grid */}
          <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3 opacity-35">
            <div className="border-r border-b border-white/[0.06]" />
            <div className="border-r border-b border-white/[0.06]" />
            <div className="border-b border-white/[0.06]" />
            <div className="border-r border-b border-white/[0.06]" />
            <div className="border-r border-b border-white/[0.06]" />
            <div className="border-b border-white/[0.06]" />
            <div className="border-r border-white/[0.06]" />
            <div className="border-r border-white/[0.06]" />
            <div />
          </div>

          {/* Animated camera viewport box */}
          <div
            className={`relative w-12 h-9 rounded-md border flex items-center justify-center will-change-transform transition-all duration-300 ease-out ${
              isHovered
                ? "border-white/40 bg-white/[0.08] text-white shadow-[0_0_16px_rgba(255,255,255,0.08)]"
                : "border-white/20 bg-white/[0.03] text-zinc-200"
            }`}
            style={{
              transform: getCameraHoverTransform(preset, isHovered),
              filter:
                preset?.iconType === "flash" && isHovered
                  ? "brightness(1.4)"
                  : preset?.iconType === "fade" && isHovered
                    ? "opacity(0.4)"
                    : undefined,
            }}
          >
            {renderMotionIcon(entry.preview.icon as CameraMotionPreset["iconType"], "w-4 h-4")}
          </div>
        </div>
      )}

      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-7 bg-gradient-to-t from-black/70 via-black/25 to-transparent" />

      <span
        className={`pointer-events-none absolute bottom-1.5 left-1.5 text-[8px] font-mono font-medium px-1 py-0.5 rounded leading-none backdrop-blur-xs border ${
          glslId
            ? "text-cyan-200 bg-cyan-500/20 border-cyan-400/30"
            : "text-zinc-200 bg-black/55 border-white/10"
        }`}
      >
        {glslId ? "GL" : "MOTION"}
      </span>

      {entry.preview.label && (
        <span className="pointer-events-none absolute bottom-1.5 right-1.5 text-[8px] font-mono text-zinc-200 px-1 py-0.5 rounded bg-black/60 backdrop-blur-xs border border-white/10 leading-none whitespace-nowrap">
          {entry.preview.label}
        </span>
      )}
    </div>
  );
}

function renderCameraPreview(entry: LibraryEntry, isHovered: boolean) {
  if (entry.preview.kind !== "icon") return null;
  return <CameraMotionPreviewCard entry={entry} isHovered={isHovered} />;
}

export function MotionPanel({ onApplyCameraMotion }: MotionPanelProps) {
  const [selectedKey, setSelectedKey] = useState<string | undefined>(undefined);
  const pointerDownPosRef = useRef<{ x: number; y: number } | null>(null);

  return (
    <div className="w-full h-full flex flex-col bg-[#0e0f13] overflow-hidden select-none">
      <div className="flex-1 overflow-y-auto p-3 space-y-2.5 custom-scrollbar">
        <p className="text-[11px] text-zinc-500 leading-snug">
          Drag onto a cut between clips, or click to apply at playhead
        </p>

        <LibraryBrowser
          kind="camera-motion"
          selectedKey={selectedKey}
          onSelect={(entry) => setSelectedKey(entry.key)}
          getDragData={(entry) => {
            const motion = resolveCameraMotionPreset(entry.id);
            return motion ? { kind: "motion", motion } : null;
          }}
          onCardPointerDown={(_entry, e) => {
            pointerDownPosRef.current = { x: e.clientX, y: e.clientY };
          }}
          onApply={(entry, e) => {
            const start = pointerDownPosRef.current;
            pointerDownPosRef.current = null;
            // A drag that ended on the card still fires click; it was handled by the drop.
            if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 5) return;
            const motion = resolveCameraMotionPreset(entry.id);
            if (motion) onApplyCameraMotion?.(motion);
          }}
          renderCardPreview={renderCameraPreview}
        />
      </div>
    </div>
  );
}
