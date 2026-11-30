import { useMemo, useRef, useState } from "react";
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
  Search,
  Send,
  SunMedium,
  X,
  Zap,
  ZoomIn,
} from "lucide-react";
import {
  CAMERA_MOTION_CATEGORIES,
  CAMERA_MOTION_PRESETS,
  getMotionPresetCategory,
  type CameraMotionCategory,
  type CameraMotionPreset,
} from "@/lib/stage-presets";
import { initiateMotionPointerDrag } from "@/lib/drag-store";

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
};

export function renderMotionIcon(iconType: CameraMotionPreset["iconType"], className = "w-4 h-4") {
  const Icon = MOTION_ICON_MAP[iconType] ?? Compass;
  return <Icon className={className} />;
}

interface MotionPanelProps {
  onApplyCameraMotion?: (motion: CameraMotionPreset) => void;
}

export function MotionPanel({ onApplyCameraMotion }: MotionPanelProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState<"all" | CameraMotionCategory>("all");
  const pointerDownPosRef = useRef<{ x: number; y: number } | null>(null);

  const filteredMotions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return CAMERA_MOTION_PRESETS.filter((m) => {
      if (activeCategory !== "all" && getMotionPresetCategory(m) !== activeCategory) {
        return false;
      }
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q) ||
        m.shortLabel.toLowerCase().includes(q)
      );
    });
  }, [searchQuery, activeCategory]);

  const groupedSections = useMemo(() => {
    const categories =
      activeCategory === "all"
        ? CAMERA_MOTION_CATEGORIES
        : CAMERA_MOTION_CATEGORIES.filter((c) => c.id === activeCategory);

    return categories
      .map((cat) => ({
        ...cat,
        items: filteredMotions.filter((m) => getMotionPresetCategory(m) === cat.id),
      }))
      .filter((sec) => sec.items.length > 0);
  }, [filteredMotions, activeCategory]);

  return (
    <div className="w-full h-full flex flex-col bg-[#0e0f13] overflow-hidden select-none">
      <div className="flex-1 overflow-y-auto p-3 space-y-3 custom-scrollbar">
        <p className="text-[11px] text-zinc-500 leading-snug">
          Drag onto a cut between clips, or click to apply at playhead
        </p>

        {/* Search Input */}
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search camera motion presets..."
            className="w-full pl-8 pr-7 py-1.5 rounded-lg bg-[#14151a] border border-[#24252d] text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-zinc-500 transition"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>

        {/* Category Filter Pills */}
        <div className="flex items-center gap-1 flex-wrap">
          <button
            type="button"
            onClick={() => setActiveCategory("all")}
            className={`px-2 py-1 rounded-md text-[10px] font-medium border transition cursor-pointer ${
              activeCategory === "all"
                ? "bg-[#24252d] border-zinc-400 text-white"
                : "bg-[#14151a] border-[#24252d] text-zinc-400 hover:text-zinc-200 hover:border-zinc-600"
            }`}
          >
            All
          </button>
          {CAMERA_MOTION_CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setActiveCategory(cat.id)}
              className={`px-2 py-1 rounded-md text-[10px] font-medium border transition cursor-pointer ${
                activeCategory === cat.id
                  ? "bg-[#24252d] border-zinc-400 text-white"
                  : "bg-[#14151a] border-[#24252d] text-zinc-400 hover:text-zinc-200 hover:border-zinc-600"
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        {/* Categorized 2-Column Visual Motion Grid */}
        <div className="space-y-4">
          {groupedSections.map((section) => (
            <div key={section.id} className="space-y-2">
              <div className="flex items-center justify-between px-0.5">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                  {section.label}
                </span>
                <span className="text-[10px] font-mono text-zinc-600">{section.items.length}</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {section.items.map((motion) => (
                  <div
                    key={motion.id}
                    onPointerDown={(e) => {
                      pointerDownPosRef.current = { x: e.clientX, y: e.clientY };
                      initiateMotionPointerDrag(e, motion);
                    }}
                    onClick={(e) => {
                      const start = pointerDownPosRef.current;
                      pointerDownPosRef.current = null;
                      if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 5) {
                        return;
                      }
                      onApplyCameraMotion?.(motion);
                    }}
                    className="p-2 rounded-xl border border-[#24252d] hover:border-zinc-500 bg-[#14151a] hover:bg-[#1c1e27] transition cursor-grab active:cursor-grabbing flex flex-col gap-2 text-left group select-none"
                  >
                    <div className="relative w-full h-14 rounded-lg bg-[#101218] border border-white/[0.06] flex items-center justify-center overflow-hidden">
                      <div className="w-11 h-7 rounded border border-white/15 bg-white/[0.03] flex items-center justify-center text-zinc-200 group-hover:scale-105 group-hover:border-white/30 transition-transform">
                        {renderMotionIcon(motion.iconType)}
                      </div>
                      <span className="absolute top-1 right-1 text-[8px] font-mono text-zinc-400 px-1 py-0.5 rounded bg-[#181a22] border border-white/[0.06] leading-none">
                        {motion.shortLabel}
                      </span>
                    </div>

                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold text-white group-hover:text-zinc-200 truncate">
                        {motion.name}
                      </div>
                      <p className="text-[10px] text-zinc-400 line-clamp-2 leading-tight mt-0.5">
                        {motion.description}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        {filteredMotions.length === 0 && (
          <div className="py-8 text-center text-xs text-zinc-500">
            No camera motion presets match "{searchQuery}"
          </div>
        )}
      </div>
    </div>
  );
}
