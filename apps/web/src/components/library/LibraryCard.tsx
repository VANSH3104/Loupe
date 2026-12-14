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

function StudioReferenceFrame({ uid }: { uid: string }) {
  return (
    <svg
      viewBox="0 0 120 90"
      className="w-full h-full block pointer-events-none select-none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`bg-${uid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#1e222b" />
          <stop offset="55%" stopColor="#14161c" />
          <stop offset="100%" stopColor="#0c0d12" />
        </linearGradient>
        <radialGradient id={`key-${uid}`} cx="68%" cy="32%" r="52%">
          <stop offset="0%" stopColor="#f4c99b" stopOpacity="0.45" />
          <stop offset="55%" stopColor="#94a3b8" stopOpacity="0.12" />
          <stop offset="100%" stopColor="#0c0d12" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`rim-${uid}`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#60a5fa" stopOpacity="0.32" />
          <stop offset="100%" stopColor="#60a5fa" stopOpacity="0" />
        </linearGradient>
      </defs>
      {/* Studio backdrop */}
      <rect width="120" height="90" fill={`url(#bg-${uid})`} />
      <rect width="120" height="90" fill={`url(#key-${uid})`} />
      {/* Subtle architectural light panels in background */}
      <rect x="10" y="12" width="22" height="44" rx="2" fill="#262a36" opacity="0.55" />
      <rect x="86" y="16" width="24" height="36" rx="2" fill="#232733" opacity="0.45" />
      {/* Warm key light accent */}
      <circle cx="84" cy="26" r="10" fill="#fde68a" opacity="0.85" />
      <circle cx="84" cy="26" r="16" fill="#f59e0b" opacity="0.18" />
      {/* Subject silhouette (head & shoulders) with cool rim & warm key */}
      <path
        d="M28 90 C28 66 42 58 60 58 C78 58 92 66 92 90 Z"
        fill="#272b36"
      />
      <path
        d="M28 90 C28 66 42 58 60 58 L60 90 Z"
        fill={`url(#rim-${uid})`}
      />
      <circle cx="60" cy="40" r="13.5" fill="#d4a373" />
      <path
        d="M46.5 39 C46.5 29 53 25 60 25 C68 25 73.5 30 73.5 39 C71 33 66 31 60 31 C54 31 49 33 46.5 39 Z"
        fill="#1c1e26"
      />
      {/* Neutral color-check bar at bottom edge */}
      <rect x="12" y="79" width="16" height="3" rx="1" fill="#e2e8f0" opacity="0.7" />
      <rect x="31" y="79" width="16" height="3" rx="1" fill="#f59e0b" opacity="0.75" />
      <rect x="50" y="79" width="16" height="3" rx="1" fill="#10b981" opacity="0.75" />
      <rect x="69" y="79" width="16" height="3" rx="1" fill="#3b82f6" opacity="0.75" />
      <rect x="88" y="79" width="20" height="3" rx="1" fill="#475569" opacity="0.75" />
    </svg>
  );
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
        <div className="aspect-[4/3] w-full relative overflow-hidden bg-[#101116]">
          {/* Base unfiltered reference frame */}
          <StudioReferenceFrame uid={`base-${entry.id}`} />
          {/* Filtered layer: full frame at rest, splits on hover for live before/after */}
          <div
            className="absolute inset-0 pointer-events-none transition-[clip-path] duration-300 ease-out"
            style={{
              filter: p.filter || "contrast(1.12) saturate(1.18)",
              clipPath: animate ? "inset(0 0 0 38%)" : "inset(0 0 0 0)",
            }}
          >
            <StudioReferenceFrame uid={`fx-${entry.id}`} />
          </div>
          {/* Split divider line on hover */}
          <div
            className={`absolute inset-y-0 w-px bg-white/50 pointer-events-none transition-opacity duration-200 ${
              animate ? "opacity-100" : "opacity-0"
            }`}
            style={{ left: "38%" }}
          />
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
