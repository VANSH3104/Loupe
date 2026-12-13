import { useState, type ReactNode } from "react";
import { Check, Film } from "lucide-react";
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
        <div
          className="aspect-square w-full flex items-center justify-center overflow-hidden"
          style={{
            background:
              p.gradient ||
              `radial-gradient(circle at 50% 45%, ${p.accent ?? "#a855f7"}44, #191a22 80%)`,
            filter: p.filter,
          }}
        >
          <Film className="w-5 h-5" style={{ color: p.accent }} />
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
}: LibraryCardProps) {
  const [isHovered, setIsHovered] = useState(false);
  const badge = SOURCE_BADGES[entry.source];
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
      className={`relative flex flex-col overflow-hidden rounded-xl border transition text-left outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
        disabledReason ? "opacity-60 cursor-not-allowed" : "cursor-pointer"
      } ${
        isSelected
          ? "bg-violet-600/15 border-violet-500"
          : "bg-[#14151a] border-[#24252d] hover:border-zinc-500"
      }`}
    >
      {badge && (
        <span className="absolute top-1 left-1 z-10 px-1 rounded bg-violet-600/30 text-[8px] font-mono text-violet-200">
          {badge}
        </span>
      )}
      {isSelected && (
        <span className="absolute top-1 right-1 z-10 w-3.5 h-3.5 rounded-full bg-violet-500 text-white flex items-center justify-center">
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
