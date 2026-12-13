import { useState, type ReactNode } from "react";
import { Check, Film, Trash2 } from "lucide-react";
import type { LibraryEntry, LibrarySource } from "@/lib/library/library-types";

const SOURCE_BADGES: Record<LibrarySource, string | null> = {
  builtin: null,
  ai: "AI",
  user: "Custom",
  imported: "Imported",
};

export interface LibraryCardProps {
  entry: LibraryEntry;
  isSelected: boolean;
  disabledReason?: string;
  renderPreview?: (entry: LibraryEntry, isHovered: boolean) => ReactNode;
  onClick: (e: React.MouseEvent) => void;
  onPointerDown?: (e: React.PointerEvent) => void;
  onDragStart?: (e: React.DragEvent) => void;
  onDelete?: (e: React.MouseEvent) => void;
}

function DefaultPreview({
  entry,
  animate,
}: {
  entry: LibraryEntry;
  animate: boolean;
}) {
  const p = entry.preview;
  switch (p.kind) {
    case "filter":
      return (
        <div className="aspect-[4/3] w-full relative overflow-hidden bg-[#181a20]">
          {/* Base unfiltered sample frame */}
          <svg
            viewBox="0 0 80 60"
            className="w-full h-full block pointer-events-none"
          >
            <defs>
              <linearGradient id={`sky-base-${entry.id}`} x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#2563eb" />
                <stop offset="55%" stopColor="#ec4899" />
                <stop offset="100%" stopColor="#f59e0b" />
              </linearGradient>
              <linearGradient id={`hill-base-${entry.id}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#0f766e" />
                <stop offset="100%" stopColor="#0f172a" />
              </linearGradient>
            </defs>
            <rect width="80" height="60" fill={`url(#sky-base-${entry.id})`} />
            <circle cx="58" cy="17" r="7" fill="#fef08a" />
            <path d="M0 44 L22 25 L42 37 L59 27 L80 43 L80 60 L0 60 Z" fill={`url(#hill-base-${entry.id})`} />
            <circle cx="29" cy="30" r="6" fill="#fde68a" />
            <path d="M18 52 C18 41 40 41 40 52 Z" fill="#f8fafc" />
          </svg>
          {/* Filtered layer: visible by default, smoothly animates wipe on hover without scaling SVG */}
          <div
            className="absolute inset-0 pointer-events-none transition-[clip-path] duration-500 ease-out"
            style={{
              filter: p.filter || "contrast(1.12) saturate(1.18)",
              clipPath: animate ? "inset(0 0 0 0)" : "inset(0 0 0 0)",
            }}
          >
            <svg viewBox="0 0 80 60" className="w-full h-full block pointer-events-none">
              <defs>
                <linearGradient id={`sky-${entry.id}`} x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#2563eb" />
                  <stop offset="55%" stopColor="#ec4899" />
                  <stop offset="100%" stopColor="#f59e0b" />
                </linearGradient>
                <linearGradient id={`hill-${entry.id}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#0f766e" />
                  <stop offset="100%" stopColor="#0f172a" />
                </linearGradient>
              </defs>
              <rect width="80" height="60" fill={`url(#sky-${entry.id})`} />
              <circle cx="58" cy="17" r="7" fill="#fef08a" />
              <path d="M0 44 L22 25 L42 37 L59 27 L80 43 L80 60 L0 60 Z" fill={`url(#hill-${entry.id})`} />
              <circle cx="29" cy="30" r="6" fill="#fde68a" />
              <path d="M18 52 C18 41 40 41 40 52 Z" fill="#f8fafc" />
            </svg>
          </div>
          {animate && (
            <span className="absolute bottom-1 right-1 px-1 py-0.5 rounded bg-black/75 border border-white/10 text-[8px] font-mono text-zinc-200 pointer-events-none">
              FX
            </span>
          )}
        </div>
      );
    case "text-style":
      return (
        <div className="h-12 w-full bg-[#191a22] flex items-center justify-center overflow-hidden px-1">
          <span className="text-sm font-extrabold" style={p.style}>
            Aa
          </span>
        </div>
      );
    case "keyframes":
      return (
        <div className="h-12 w-full bg-[#191a22] flex items-center justify-center overflow-hidden">
          <span
            className="text-sm font-bold text-white"
            style={{ animation: animate ? p.animation : undefined }}
          >
            {p.animationId === "typewriter" ? "Aa|" : "Aa"}
          </span>
        </div>
      );
    case "icon":
      return (
        <div className="h-12 w-full bg-[#191a22] flex items-center justify-center overflow-hidden">
          <span className="text-[10px] font-mono text-zinc-300">{p.label ?? p.icon}</span>
        </div>
      );
  }
}

export function LibraryCard({
  entry,
  isSelected,
  disabledReason,
  renderPreview,
  onClick,
  onPointerDown,
  onDragStart,
  onDelete,
}: LibraryCardProps) {
  const [isHovered, setIsHovered] = useState(false);
  const badge = SOURCE_BADGES[entry.source];
  const isCustom = entry.source !== "builtin";
  return (
    <button
      type="button"
      title={disabledReason ?? entry.description}
      draggable={false}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onPointerDown={onPointerDown}
      onDragStart={onDragStart}
      onClick={onClick}
      className={`group relative flex flex-col overflow-hidden rounded-xl border transition text-left outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 ${
        disabledReason ? "opacity-60 cursor-not-allowed" : "cursor-pointer"
      } ${
        isSelected
          ? "bg-[#1e2028] border-zinc-400"
          : "bg-[#14151a] border-[#24252d] hover:border-zinc-500"
      }`}
    >
      {badge && (
        <span className="absolute top-1 left-1 z-10 px-1 rounded bg-black/60 border border-white/10 text-[8px] font-mono text-zinc-200">
          {badge}
        </span>
      )}
      {isCustom && onDelete && (
        <span
          role="button"
          tabIndex={-1}
          title={`Delete ${entry.name}`}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onDelete(e);
          }}
          className="absolute top-1 right-1 z-20 w-5 h-5 rounded-md bg-black/75 border border-white/10 text-zinc-300 hover:text-red-300 hover:border-red-400/50 flex items-center justify-center opacity-0 group-hover:opacity-100 transition cursor-pointer"
        >
          <Trash2 className="w-3 h-3" />
        </span>
      )}
      {isSelected && !(isCustom && onDelete) && (
        <span className="absolute top-1 right-1 z-10 w-3.5 h-3.5 rounded-full bg-zinc-100 text-zinc-950 flex items-center justify-center">
          <Check className="w-2.5 h-2.5" />
        </span>
      )}
      {renderPreview?.(entry, isHovered) ?? (
        <DefaultPreview entry={entry} animate={isSelected || isHovered} />
      )}
      <div className="w-full px-1.5 py-1 border-t border-[#24252d] bg-[#14151a]">
        <span className="text-[10px] font-medium text-zinc-200 truncate block">{entry.name}</span>
      </div>
    </button>
  );
}
