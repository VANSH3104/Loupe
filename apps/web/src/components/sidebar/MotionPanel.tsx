import { useRef, useState } from "react";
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
import { initiateMotionPointerDrag } from "@/lib/drag-store";
import { LibraryBrowser } from "@/components/library/LibraryBrowser";
import {
  resolveCameraMotionPreset,
} from "@/lib/library/library-registry";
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

function renderCameraPreview(entry: LibraryEntry, isHovered: boolean) {
  if (entry.preview.kind !== "icon") return null;
  const preset = resolveCameraMotionPreset(entry.id);
  const hasGlsl = Boolean(preset?.glsl || entry.tags.includes("glsl"));
  return (
    <div className="relative h-12 w-full bg-[#101218] flex items-center justify-center overflow-hidden">
      {hasGlsl && (
        <span className="absolute top-1 left-1 text-[8px] font-mono font-medium text-cyan-300/90 px-1 py-0.5 rounded bg-cyan-500/10 border border-cyan-400/20 leading-none">
          GL
        </span>
      )}
      <div
        className={`w-9 h-6 rounded border bg-white/[0.03] flex items-center justify-center text-zinc-200 transition-transform ${
          isHovered ? "scale-105 border-white/30" : "border-white/15"
        }`}
      >
        {renderMotionIcon(entry.preview.icon as CameraMotionPreset["iconType"], "w-3.5 h-3.5")}
      </div>
      {entry.preview.label && (
        <span className="absolute bottom-1 right-1 text-[8px] font-mono text-zinc-400 px-1 py-0.5 rounded bg-[#181a22] border border-white/[0.06] leading-none whitespace-nowrap">
          {entry.preview.label}
        </span>
      )}
    </div>
  );
}

export function MotionPanel({ onApplyCameraMotion }: MotionPanelProps) {
  const [selectedKey, setSelectedKey] = useState<string | undefined>(undefined);
  const pointerDownPosRef = useRef<{ x: number; y: number } | null>(null);
  const didDragRef = useRef(false);

  return (
    <div className="w-full h-full flex flex-col bg-[#0e0f13] overflow-hidden select-none">
      <div className="flex-1 overflow-y-auto p-3 space-y-3 custom-scrollbar">
        <p className="text-[11px] text-zinc-500 leading-snug">
          Drag onto a cut between clips, or click to apply at playhead
        </p>

        <LibraryBrowser
          kind="camera-motion"
          selectedKey={selectedKey}
          onSelect={(entry) => setSelectedKey(entry.key)}
          onCardPointerDown={(entry, e) => {
            const startX = e.clientX;
            const startY = e.clientY;
            pointerDownPosRef.current = { x: startX, y: startY };
            didDragRef.current = false;

            const handleMove = (moveEvent: PointerEvent) => {
              if (Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) > 5) {
                didDragRef.current = true;
              }
            };
            const handleEnd = () => {
              window.removeEventListener("pointermove", handleMove);
              window.removeEventListener("pointerup", handleEnd);
              window.removeEventListener("pointercancel", handleEnd);
            };
            window.addEventListener("pointermove", handleMove);
            window.addEventListener("pointerup", handleEnd);
            window.addEventListener("pointercancel", handleEnd);

            const motion = resolveCameraMotionPreset(entry.id);
            if (motion) initiateMotionPointerDrag(e, motion);
          }}
          onApply={(entry, e) => {
            const start = pointerDownPosRef.current;
            const didDrag = didDragRef.current;
            pointerDownPosRef.current = null;
            didDragRef.current = false;
            // A drag that ended on the card still fires click; it was handled by the drop.
            if (didDrag || (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 5)) return;
            const motion = resolveCameraMotionPreset(entry.id);
            if (motion) onApplyCameraMotion?.(motion);
          }}
          renderCardPreview={renderCameraPreview}
        />
      </div>
    </div>
  );
}
