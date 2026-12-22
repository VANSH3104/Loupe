import { useState, useEffect } from "react";
import { AnimatePresence, motion } from "motion/react";
import { subscribeDragGhost, type DragGhostState } from "@/lib/drag-store";
import { Film, Music, Image as ImageIcon, Sparkles, Type, Wand2 } from "lucide-react";

export function DragGhostOverlay() {
  const [ghost, setGhost] = useState<DragGhostState | null>(null);

  useEffect(() => {
    return subscribeDragGhost((state) => {
      setGhost(state);
    });
  }, []);

  const m = ghost?.media;
  const mediaType = (m?.type as string | undefined) ?? "video";
  const isVideo = mediaType === "video";
  const isAudio = mediaType === "audio";
  const isScene = mediaType === "scene";
  const isEffect = mediaType === "effect";
  const isText = mediaType === "text" || mediaType === "caption";

  return (
    <AnimatePresence>
      {ghost && m && (
        <motion.div
          key="drag-ghost"
          initial={{ opacity: 0, scale: 0.92, rotate: 0 }}
          animate={{ opacity: 1, scale: 1.03, rotate: -1 }}
          exit={{ opacity: 0, scale: 0.9, y: 6, rotate: 0 }}
          transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
          style={{
            position: "fixed",
            left: `${ghost.x + 14}px`,
            top: `${ghost.y + 14}px`,
          }}
          className="pointer-events-none z-[9999] flex items-center gap-2.5 px-3 py-2 rounded-xl bg-[#12131a]/95 border border-zinc-700/90 shadow-2xl backdrop-blur-md select-none text-white"
        >
          <div className="w-8 h-8 rounded-lg bg-zinc-900 border border-white/10 flex items-center justify-center shrink-0 overflow-hidden">
            {m.thumbnailUrl ? (
              <img src={m.thumbnailUrl} alt="" className="w-full h-full object-cover" />
            ) : isScene ? (
              <Sparkles className="w-4 h-4 text-amber-400" />
            ) : isEffect ? (
              <Wand2 className="w-4 h-4 text-violet-400" />
            ) : isText ? (
              <Type className="w-4 h-4 text-sky-400" />
            ) : isVideo ? (
              <Film className="w-4 h-4 text-indigo-400" />
            ) : isAudio ? (
              <Music className="w-4 h-4 text-emerald-400" />
            ) : (
              <ImageIcon className="w-4 h-4 text-zinc-300" />
            )}
          </div>

          <div className="flex flex-col min-w-0 pr-1">
            <span className="text-[11px] font-medium text-zinc-100 truncate max-w-[150px] leading-tight">
              {m.name}
            </span>
            <div className="flex items-center gap-1.5 mt-0.5">
              <span className="text-[9px] font-mono font-semibold uppercase px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300 border border-zinc-700">
                {m.format || mediaType}
              </span>
              {ghost.isOverCanvas ? (
                <span className="text-[9px] font-mono text-sky-400 font-semibold flex items-center gap-0.5">
                  <span>Drop →</span>
                  <span>Canvas ({Math.round(ghost.canvasX ?? 50)}%, {Math.round(ghost.canvasY ?? 50)}%)</span>
                </span>
              ) : ghost.isOverTimeline ? (
                <span className="text-[9px] font-mono text-emerald-400 font-semibold flex items-center gap-0.5">
                  <span>Drop →</span>
                  <span>{ghost.targetTrackId ? ghost.targetTrackId.toUpperCase() : "Timeline"}</span>
                </span>
              ) : (
                <span className="text-[9px] font-mono text-zinc-400">Drag to timeline</span>
              )}
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
