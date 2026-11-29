import { useMemo, useState } from "react";
import { Search, X, ZoomIn, MoveHorizontal, Compass } from "lucide-react";
import {
  CAMERA_MOTION_PRESETS,
  type CameraMotionPreset,
} from "@/lib/stage-presets";
import { initiateMotionPointerDrag } from "@/lib/drag-store";

interface MotionPanelProps {
  onApplyCameraMotion?: (motion: CameraMotionPreset) => void;
}

export function MotionPanel({ onApplyCameraMotion: _onApplyCameraMotion }: MotionPanelProps) {
  const [searchQuery, setSearchQuery] = useState("");

  const filteredMotions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return CAMERA_MOTION_PRESETS;
    return CAMERA_MOTION_PRESETS.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q) ||
        m.shortLabel.toLowerCase().includes(q)
    );
  }, [searchQuery]);

  const heroMotion = filteredMotions[0];
  const restMotions = filteredMotions.slice(1);

  return (
    <div className="w-full h-full flex flex-col bg-[#0e0f13] overflow-hidden select-none">
      <div className="flex-1 overflow-y-auto p-3 space-y-3 custom-scrollbar">
        <p className="text-[10px] text-zinc-500 leading-snug">
          Drag onto timeline or between clips, or click to add at playhead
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
              onClick={() => setSearchQuery("")}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>

        {/* Camera Motion Presets — Drag-only placement onto timeline cuts */}
        <p className="text-[11px] text-zinc-500 px-0.5 leading-snug">
          Drag any motion onto a cut between clips on the timeline
        </p>
        <div className="space-y-2.5">
          {heroMotion && (
            <div
              onPointerDown={(e) => initiateMotionPointerDrag(e, heroMotion)}
              className="w-full p-2 rounded-xl border border-[#24252d] hover:border-zinc-500 bg-[#14151a] hover:bg-[#1e2029] transition cursor-grab active:cursor-grabbing flex flex-col gap-2 items-start text-left shadow-xs group select-none"
            >
              <div className="w-full aspect-[16/9] rounded-lg bg-gradient-to-br from-[#1c1d25] via-[#24252d] to-[#14151a] border border-[#2e303b] p-2 flex flex-col items-center justify-center relative shadow-sm overflow-hidden">
                <div className="w-16 h-10 rounded border border-white/20 bg-white/5 flex items-center justify-center group-hover:scale-105 transition">
                  <ZoomIn className="w-5 h-5 text-white" />
                </div>
                <div className="w-12 h-0.5 bg-white/20 rounded-full mt-2" />
              </div>
              <div>
                <div className="text-xs font-semibold text-white group-hover:text-zinc-200 transition">
                  {heroMotion.name}
                </div>
                <p className="text-[10px] text-zinc-400 mt-0.5">
                  {heroMotion.description}
                </p>
              </div>
            </div>
          )}

          {restMotions.map((motion) => (
            <div
              key={motion.id}
              onPointerDown={(e) => initiateMotionPointerDrag(e, motion)}
              className="w-full p-2 rounded-xl border border-[#24252d] hover:border-zinc-500 bg-[#14151a] hover:bg-[#1e2029] transition cursor-grab active:cursor-grabbing flex items-center gap-3 text-left shadow-xs group select-none"
            >
              <div className="w-8 h-8 rounded-lg bg-[#24252d] border border-[#2e303b] flex items-center justify-center text-zinc-300 group-hover:scale-105 transition shrink-0">
                {motion.iconType === "pan-left" || motion.iconType === "pan-right" ? (
                  <MoveHorizontal className="w-3.5 h-3.5" />
                ) : (
                  <Compass className="w-3.5 h-3.5" />
                )}
              </div>

              <div className="flex-1 min-w-0">
                <div className="text-xs font-semibold text-white group-hover:text-zinc-200 transition">
                  {motion.name}
                </div>
                <p className="text-[10px] text-zinc-400 truncate mt-0.5">
                  {motion.description}
                </p>
              </div>

              <span className="text-[9px] font-mono text-zinc-400 px-1.5 py-0.5 rounded bg-[#24252d] border border-[#2e303b] shrink-0">
                {motion.shortLabel}
              </span>
            </div>
          ))}

          {filteredMotions.length === 0 && (
            <div className="py-8 text-center text-xs text-zinc-500">
              No camera motion presets match "{searchQuery}"
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
