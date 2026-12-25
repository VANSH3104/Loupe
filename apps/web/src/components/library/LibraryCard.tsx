import { useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { useDraggable } from "@dnd-kit/core";
import { Check, Trash2 } from "lucide-react";
import type { DragItemPayload } from "@/lib/drag-store";
import type { LibraryEntry, LibrarySource } from "@/lib/library/library-types";
import { isGlslShaderCode, renderShaderToCanvas } from "@/lib/webgl-shader-pass";
import { listVideoEffects } from "@/lib/video-effects-registry";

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
  dragData?: DragItemPayload | null;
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

export const EFFECT_PREVIEW_PHOTO_URL = "/assets/effect-preview-portrait.jpg";

const shaderPreviewCache = new Map<string, string>();
let sharedRefCanvas: HTMLCanvasElement | null = null;
let sharedGlCanvas: HTMLCanvasElement | null = null;
let previewPhotoRevision = 0;
let previewPhotoLoaded = false;
let previewPhotoInit = false;
const previewPhotoListeners = new Set<() => void>();

export function subscribePreviewPhoto(listener: () => void) {
  previewPhotoListeners.add(listener);
  return () => previewPhotoListeners.delete(listener);
}

export function getPreviewPhotoSnapshot() {
  return previewPhotoRevision;
}

function ensurePreviewPhotoLoaded() {
  if (previewPhotoInit || typeof Image === "undefined") return;
  previewPhotoInit = true;
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.onload = () => {
    const c = sharedRefCanvas ?? document.createElement("canvas");
    c.width = 160;
    c.height = 120;
    const ctx = c.getContext("2d");
    if (ctx && img.naturalWidth > 0 && img.naturalHeight > 0) {
      const scale = Math.max(c.width / img.naturalWidth, c.height / img.naturalHeight);
      const dw = img.naturalWidth * scale;
      const dh = img.naturalHeight * scale;
      const dx = (c.width - dw) / 2;
      const dy = (c.height - dh) * 0.28;
      ctx.clearRect(0, 0, c.width, c.height);
      ctx.drawImage(img, dx, dy, dw, dh);
      sharedRefCanvas = c;
      previewPhotoLoaded = true;
      shaderPreviewCache.clear();
      previewPhotoRevision += 1;
      previewPhotoListeners.forEach((fn) => fn());
    }
  };
  img.src = EFFECT_PREVIEW_PHOTO_URL;
}

export function getSharedReferenceCanvas(): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  ensurePreviewPhotoLoaded();
  if (sharedRefCanvas) return sharedRefCanvas;
  const c = document.createElement("canvas");
  c.width = 160;
  c.height = 120;
  const ctx = c.getContext("2d");
  if (!ctx) return null;

  // Studio backdrop
  const bg = ctx.createLinearGradient(0, 0, 160, 120);
  bg.addColorStop(0, "#1e222b");
  bg.addColorStop(0.55, "#14161c");
  bg.addColorStop(1, "#0c0d12");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 160, 120);

  // Warm key light
  const key = ctx.createRadialGradient(109, 38, 2, 109, 38, 72);
  key.addColorStop(0, "rgba(244, 201, 155, 0.45)");
  key.addColorStop(0.55, "rgba(148, 163, 184, 0.12)");
  key.addColorStop(1, "rgba(12, 13, 18, 0)");
  ctx.fillStyle = key;
  ctx.fillRect(0, 0, 160, 120);

  // Architectural panels
  ctx.fillStyle = "rgba(38, 42, 54, 0.55)";
  ctx.fillRect(14, 16, 28, 58);
  ctx.fillStyle = "rgba(35, 39, 51, 0.45)";
  ctx.fillRect(114, 22, 32, 48);

  // Key lamp accent
  ctx.fillStyle = "rgba(253, 230, 138, 0.85)";
  ctx.beginPath();
  ctx.arc(112, 34, 13, 0, Math.PI * 2);
  ctx.fill();

  // Head & shoulders silhouette
  ctx.fillStyle = "#272b36";
  ctx.beginPath();
  ctx.moveTo(38, 120);
  ctx.bezierCurveTo(38, 88, 56, 78, 80, 78);
  ctx.bezierCurveTo(104, 78, 122, 88, 122, 120);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = "#d4a373";
  ctx.beginPath();
  ctx.arc(80, 53, 18, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#1c1e26";
  ctx.beginPath();
  ctx.arc(80, 48, 18, Math.PI, 0);
  ctx.fill();

  // Color-check strip
  const swatches = ["#e2e8f0", "#f59e0b", "#10b981", "#3b82f6", "#475569"];
  swatches.forEach((col, i) => {
    ctx.fillStyle = col;
    ctx.fillRect(16 + i * 26, 105, 21, 4);
  });

  sharedRefCanvas = c;
  return c;
}

function renderShaderPreviewDataUrl(entry: LibraryEntry, photoRev: number): string | null {
  if (typeof document === "undefined") return null;
  if (!entry.code || !isGlslShaderCode(entry.code)) return null;
  const cacheKey = `${entry.id}:${photoRev}:${entry.code}`;
  const hit = shaderPreviewCache.get(cacheKey);
  if (hit) return hit;

  const refCanvas = getSharedReferenceCanvas();
  if (!refCanvas) return null;
  if (!sharedGlCanvas) {
    sharedGlCanvas = document.createElement("canvas");
    sharedGlCanvas.width = 160;
    sharedGlCanvas.height = 120;
  }

  const uniforms: Record<string, number> = {
    amount: 0.9,
    intensity: 0.9,
    strength: 0.9,
  };
  const preset = listVideoEffects().find((v) => v.id === entry.id);
  if (preset) {
    for (const p of preset.params) {
      uniforms[p.key] = p.defaultValue;
    }
  }

  const res = renderShaderToCanvas(sharedGlCanvas, entry.code, {
    time: 0.85,
    duration: 2.0,
    width: 160,
    height: 120,
    uniforms,
    sourceElement: refCanvas,
  });
  if (!res.ok) return null;

  try {
    const url = sharedGlCanvas.toDataURL("image/png");
    shaderPreviewCache.set(cacheKey, url);
    return url;
  } catch {
    return null;
  }
}

function DefaultPreview({
  entry,
  animate,
}: {
  entry: LibraryEntry;
  animate: boolean;
}) {
  const p = entry.preview;
  const photoRev = useSyncExternalStore(
    subscribePreviewPhoto,
    getPreviewPhotoSnapshot,
    getPreviewPhotoSnapshot
  );
  const shaderUrl = useMemo(
    () => (p.kind === "filter" ? renderShaderPreviewDataUrl(entry, photoRev) : null),
    [p.kind, entry, photoRev]
  );

  switch (p.kind) {
    case "filter":
      return (
        <div className="aspect-[4/3] w-full relative overflow-hidden bg-[#101116]">
          {shaderUrl ? (
            <img
              key={shaderUrl}
              src={shaderUrl}
              alt={entry.name}
              className={`w-full h-full object-cover block will-change-transform transition-transform duration-150 ease-out ${
                animate ? "scale-[1.03]" : "scale-100"
              }`}
            />
          ) : (
            <div
              className={`w-full h-full will-change-transform transition-transform duration-150 ease-out ${
                animate ? "scale-[1.03]" : "scale-100"
              }`}
              style={{
                filter: p.filter || "contrast(1.12) saturate(1.18)",
              }}
            >
              <img
                src={EFFECT_PREVIEW_PHOTO_URL}
                alt={entry.name}
                className="w-full h-full object-cover object-[50%_28%] block pointer-events-none select-none"
              />
            </div>
          )}
        </div>
      );
    case "text-style":
      if (entry.kind === "scene-template") {
        const bg = String(p.style.backgroundColor ?? "#11131a");
        const fg = String(p.style.color ?? "#f4f4f5");
        const accent = String(p.style.borderColor ?? "#f59e0b");
        return (
          <div
            className="aspect-[4/3] w-full relative overflow-hidden flex flex-col justify-between p-2.5"
            style={{ backgroundColor: bg }}
          >
            <div className="flex items-center justify-between gap-1">
              <span
                className="h-1 w-6 rounded-full"
                style={{ backgroundColor: accent }}
              />
              <span className="text-[8px] font-mono uppercase opacity-70" style={{ color: fg }}>
                {entry.category}
              </span>
            </div>
            <div className="space-y-1">
              <div
                className="text-[11px] font-semibold leading-tight line-clamp-2"
                style={{ color: fg, fontFamily: String(p.style.fontFamily ?? "Inter, sans-serif") }}
              >
                {entry.name}
              </div>
              <div className="h-1 w-2/3 rounded-full opacity-25" style={{ backgroundColor: fg }} />
            </div>
          </div>
        );
      }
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
  dragData,
  renderPreview,
  onClick,
  onPointerDown,
  onDragStart,
  onDelete,
}: LibraryCardProps) {
  const [isHovered, setIsHovered] = useState(false);
  const { attributes, listeners, setNodeRef } = useDraggable({
    id: `library-${entry.kind}-${entry.id}`,
    data: dragData ?? undefined,
    disabled: !dragData,
  });
  const badge = SOURCE_BADGES[entry.source];
  const isCustom = entry.source !== "builtin";
  return (
    <button
      ref={setNodeRef}
      type="button"
      title={disabledReason ?? entry.description}
      draggable={false}
      {...attributes}
      {...listeners}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onPointerDown={(e) => {
        listeners?.onPointerDown?.(e);
        onPointerDown?.(e);
      }}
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
