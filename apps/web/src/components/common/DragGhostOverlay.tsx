import { useState, useEffect } from "react";
import { subscribeDragGhost, type DragGhostState } from "@/lib/drag-store";
import { Film, Music, Image as ImageIcon } from "lucide-react";

export function DragGhostOverlay() {
  const [ghost, setGhost] = useState<DragGhostState | null>(null);

  useEffect(() => {
    return subscribeDragGhost((state) => {
      setGhost(state);
    });
  }, []);

  if (!ghost) return null;

  const m = ghost.media;
  const isVideo = m.type === "video";
  const isAudio = m.type === "audio";

  return (
    <div
      style={{
        position: "fixed",
        left: `${ghost.x + 16}px`,
        top: `${ghost.y + 16}px`,
        transform: "translate3d(0, 0, 0)",
      }}
      className="pointer-events-none z-[9999] flex items-center gap-2.5 px-3 py-2 rounded-lg bg-[#0e1017]/95 border border-indigo-500/80 shadow-[0_8px_30px_rgba(0,0,0,0.8)] backdrop-blur-md select-none text-white animate-in fade-in zoom-in-95 duration-100"
    >
      <div className="w-8 h-8 rounded bg-black/60 border border-white/10 flex items-center justify-center shrink-0 overflow-hidden">
        {m.thumbnailUrl ? (
          <img src={m.thumbnailUrl} alt="" className="w-full h-full object-cover" />
        ) : isVideo ? (
          <Film className="w-4 h-4 text-indigo-400" />
        ) : isAudio ? (
          <Music className="w-4 h-4 text-emerald-400" />
        ) : (
          <ImageIcon className="w-4 h-4 text-purple-400" />
        )}
      </div>

      <div className="flex flex-col min-w-0 pr-1">
        <span className="text-[11px] font-medium text-slate-100 truncate max-w-[140px] leading-tight">
          {m.name}
        </span>
        <div className="flex items-center gap-1.5 mt-0.5">
          <span className="text-[9px] font-mono font-bold uppercase px-1 py-0.2 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
            {m.format || m.type}
          </span>
          {ghost.isOverCanvas ? (
            <span className="text-[9px] font-mono text-cyan-400 font-bold flex items-center gap-0.5">
              <span>Drop →</span>
              <span>Canvas ({Math.round(ghost.canvasX ?? 50)}%, {Math.round(ghost.canvasY ?? 50)}%)</span>
            </span>
          ) : ghost.isOverTimeline ? (
            <span className="text-[9px] font-mono text-emerald-400 font-bold flex items-center gap-0.5">
              <span>Drop →</span>
              <span>{ghost.targetTrackId ? ghost.targetTrackId.toUpperCase() : "Timeline"}</span>
            </span>
          ) : (
            <span className="text-[9px] font-mono text-slate-400">Drag to canvas or timeline</span>
          )}
        </div>
      </div>
    </div>
  );
}
