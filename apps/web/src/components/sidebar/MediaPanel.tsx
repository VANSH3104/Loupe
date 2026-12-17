import { useState, useRef, useEffect } from "react";
import {
  FileVideo,
  Music,
  Trash2,
  Plus,
  LayoutGrid,
  List,
  Search,
  Play,
  Image as ImageIcon,
  AlertTriangle,
  Link2,
  FolderSearch,
  Film,
  Download,
  Globe,
} from "lucide-react";
import type { UploadedMedia, TimelineClip } from "@/types/editor";
import { setGlobalDraggedMedia, scheduleClearDraggedMedia, initiatePointerDrag } from "@/lib/drag-store";
import { useVideoThumbnail } from "@/lib/video-thumbnails";
import {
  searchStockMedia,
  listDownloadedStockRecords,
  type StockMediaAsset,
  type StockMediaCategory,
} from "@/lib/stock-media";

interface MediaPanelProps {
  mediaList: UploadedMedia[];
  activeMediaUrl: string | null;
  onSelectMedia: (m: UploadedMedia) => void;
  onUploadFiles: (files: FileList | null) => void;
  onDeleteMedia: (id: string) => void;
  onAddToTimeline?: (m: UploadedMedia) => void;
  onAddMediaClipAtClientX?: (m: UploadedMedia, trackId: string, clientX: number) => void;
  onDropMediaOnCanvas?: (media: UploadedMedia, clientX: number, clientY: number) => void;
  onRelinkMedia?: (mediaId: string, file: File) => void;
  onRelinkFolder?: (files: FileList | null) => void;
  onImportStockAsset?: (asset: StockMediaAsset, addToTimeline?: boolean) => Promise<void>;
  timelineClips?: TimelineClip[];
}

type MediaFilter = "all" | "video" | "image" | "audio" | "downloaded";
type ViewMode = "grid" | "list";

function formatDuration(seconds: number): string {
  if (!seconds || isNaN(seconds)) return "0:00";
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

interface MediaCardProps {
  media: UploadedMedia;
  isActive: boolean;
  onSelect: (m: UploadedMedia) => void;
  onAdd?: (m: UploadedMedia) => void;
  onDelete: (id: string) => void;
  onPointerDragStart: (e: React.PointerEvent) => void;
  onRelinkClick?: () => void;
}

function MediaCard({
  media,
  isActive,
  onSelect,
  onAdd,
  onDelete,
  onPointerDragStart,
  onRelinkClick,
}: MediaCardProps) {
  const [isHovered, setIsHovered] = useState(false);
  const [imgLoadError, setImgLoadError] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const thumb = useVideoThumbnail(media.url, media.thumbnailUrl);

  useEffect(() => {
    setImgLoadError(false);
  }, [media.url, media.thumbnailUrl]);

  useEffect(() => {
    if (media.type === "video" && videoRef.current) {
      if (isHovered) {
        videoRef.current.currentTime = 0;
        const playPromise = videoRef.current.play();
        if (playPromise !== undefined) {
          playPromise.catch(() => {});
        }
      } else {
        videoRef.current.pause();
        videoRef.current.currentTime = 0;
      }
    }
  }, [isHovered, media.type]);

  return (
    <div
      draggable={false}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onClick={() => onSelect(media)}
      onDoubleClick={() => onAdd?.(media)}
      onPointerDown={onPointerDragStart}
      className={`group relative rounded-xl border overflow-hidden transition-colors duration-150 cursor-grab active:cursor-grabbing flex flex-col bg-[#14151a] select-none ${
        isActive
          ? "border-zinc-200 ring-1 ring-white/40"
          : "border-[#24252d] hover:border-[#3a3d4d]"
      }`}
    >
      {/* Thumbnail / Video Preview Surface */}
      <div className="aspect-[16/10] w-full bg-[#0e0f13] relative flex items-center justify-center overflow-hidden">
        {media.offline ? (
          <div className="w-full h-full flex flex-col items-center justify-center bg-red-950/20 border border-red-500/20 text-red-400 p-2 text-center">
            <AlertTriangle className="w-4 h-4 text-red-400 mb-1" />
            <span className="text-[9px] font-mono font-semibold uppercase tracking-wider text-red-300">Offline</span>
            {onRelinkClick && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onRelinkClick();
                }}
                className="mt-1.5 px-2 py-0.5 rounded bg-red-600/30 hover:bg-red-600/50 text-[9px] text-red-200 border border-red-500/30 flex items-center gap-1 transition cursor-pointer"
              >
                <Link2 className="w-2.5 h-2.5" />
                <span>Relink</span>
              </button>
            )}
          </div>
        ) : media.type === "video" ? (
          <>
            {/* Live Hover Video Preview */}
            <video
              ref={videoRef}
              src={media.url}
              muted
              playsInline
              loop
              preload="metadata"
              className={`absolute inset-0 w-full h-full object-cover pointer-events-none transition-opacity duration-200 ${
                isHovered ? "opacity-100 z-10" : "opacity-0 z-0"
              }`}
            />
            {/* Poster Thumbnail (Shown even when NOT hovered) */}
            {thumb ? (
              <img
                src={thumb}
                alt={media.name}
                draggable={false}
                className="w-full h-full object-cover pointer-events-none select-none"
              />
            ) : (
              <div className="flex items-center justify-center w-full h-full text-zinc-400 bg-[#14151a]">
                <Film className="w-6 h-6 opacity-75" />
              </div>
            )}
          </>
        ) : media.type === "image" ? (
          <div className="w-full h-full p-2 flex items-center justify-center bg-[#0e0f13]">
            {(media.thumbnailUrl || media.url) && !imgLoadError ? (
              <img
                src={media.thumbnailUrl || media.url}
                alt={media.name}
                draggable={false}
                onError={() => setImgLoadError(true)}
                className="max-w-full max-h-full object-contain pointer-events-none select-none drop-shadow-sm"
              />
            ) : (
              <div className="flex flex-col items-center justify-center gap-1 text-amber-400/90 text-center">
                {imgLoadError ? (
                  <>
                    <AlertTriangle className="w-5 h-5" />
                    <span className="text-[9px] font-mono">Preview Unavailable</span>
                    {onRelinkClick && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRelinkClick();
                        }}
                        className="mt-0.5 px-2 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/30 text-[9px] text-amber-200 border border-amber-500/30 flex items-center gap-1 transition cursor-pointer"
                      >
                        <Link2 className="w-2.5 h-2.5" />
                        <span>Relink</span>
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    <ImageIcon className="w-6 h-6 text-slate-500 opacity-60" />
                    <span className="text-[9px] font-mono text-slate-500">Loading...</span>
                  </>
                )}
              </div>
            )}
          </div>
        ) : (
          /* Audio */
          <div className="flex flex-col items-center justify-center w-full h-full bg-emerald-950/20 text-emerald-400 gap-1.5">
            <Music className="w-6 h-6 opacity-85" />
            <div className="flex items-center gap-0.5 h-3">
              <span className="w-0.5 h-1.5 bg-emerald-400/60 rounded-full" />
              <span className="w-0.5 h-3 bg-emerald-400 rounded-full" />
              <span className="w-0.5 h-2 bg-emerald-400/80 rounded-full" />
              <span className="w-0.5 h-2.5 bg-emerald-400 rounded-full" />
              <span className="w-0.5 h-1 bg-emerald-400/50 rounded-full" />
            </div>
          </div>
        )}

        {/* Floating Action Buttons on Hover */}
        <div className="absolute top-2 right-2 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition duration-150 z-20">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onAdd?.(media);
            }}
            className="w-6 h-6 rounded-md bg-[#14151a]/90 hover:bg-zinc-100 text-zinc-100 hover:text-[#0e0f13] border border-[#2f323f] flex items-center justify-center transition-colors cursor-pointer"
            title="Add to Timeline (+)"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDelete(media.id);
            }}
            className="w-6 h-6 rounded-md bg-[#14151a]/90 hover:bg-red-950/90 text-zinc-300 hover:text-red-300 border border-[#2f323f] hover:border-red-500/40 flex items-center justify-center transition-colors cursor-pointer"
            title="Remove Media"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Duration badge on thumbnail */}
        <div className="absolute bottom-2 left-2 pointer-events-none z-10">
          {media.type !== "image" ? (
            <span className="px-1.5 py-0.5 rounded bg-[#0e0f13]/85 border border-white/10 text-[9.5px] font-mono text-zinc-200 tabular-nums">
              {formatDuration(media.duration)}
            </span>
          ) : (
            <span className="px-1.5 py-0.5 rounded bg-[#0e0f13]/85 border border-white/10 text-[9.5px] font-mono text-zinc-300">
              {media.dimensions || "IMG"}
            </span>
          )}
        </div>
      </div>

      {/* Card Footer (Icon + Truncated Filename) */}
      <div className="px-2.5 py-2 flex items-center gap-1.5 border-t border-[#24252d] bg-[#11131b]">
        {media.type === "video" ? (
          <Play className="w-2.5 h-2.5 text-zinc-400 shrink-0 fill-current" />
        ) : media.type === "image" ? (
          <ImageIcon className="w-2.5 h-2.5 text-zinc-400 shrink-0" />
        ) : (
          <Music className="w-2.5 h-2.5 text-zinc-400 shrink-0" />
        )}
        <span className="text-[11px] font-medium text-zinc-200 truncate group-hover:text-white transition-colors">
          {media.name}
        </span>
      </div>
    </div>
  );
}

export function MediaPanel({
  mediaList,
  activeMediaUrl,
  onSelectMedia,
  onUploadFiles,
  onDeleteMedia,
  onAddToTimeline,
  onAddMediaClipAtClientX,
  onDropMediaOnCanvas,
  onRelinkMedia,
  onRelinkFolder,
  onImportStockAsset,
  timelineClips: _timelineClips = [],
}: MediaPanelProps) {
  const [panelMode, setPanelMode] = useState<"library" | "stock">("library");
  const [filter, setFilter] = useState<MediaFilter>("all");
  const [viewMode, setViewMode] = useState<ViewMode>("grid");
  const [searchQuery, setSearchQuery] = useState("");
  const [isDraggingOver, setIsDraggingOver] = useState(false);

  // Stock Search state
  const [stockQuery, setStockQuery] = useState("");
  const [stockCategory, setStockCategory] = useState<"all" | "video" | "images" | "audio">("all");
  const [stockResults, setStockResults] = useState<StockMediaAsset[]>([]);
  const [stockLoading, setStockLoading] = useState(false);
  const [importingStockId, setImportingStockId] = useState<string | null>(null);

  useEffect(() => {
    if (panelMode !== "stock") return;
    const q = stockQuery.trim();
    if (!q) {
      setStockResults([]);
      return;
    }
    const timer = window.setTimeout(async () => {
      setStockLoading(true);
      try {
        const cats: StockMediaCategory[] =
          stockCategory === "all"
            ? ["video", "images", "music", "sound_effects"]
            : stockCategory === "audio"
            ? ["music", "sound_effects"]
            : [stockCategory];
        const res = await searchStockMedia({ query: q, categories: cats, limit: 24 });
        setStockResults(res.assets);
      } finally {
        setStockLoading(false);
      }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [panelMode, stockQuery, stockCategory]);
  const relinkInputRef = useRef<HTMLInputElement | null>(null);
  const folderRelinkInputRef = useRef<HTMLInputElement | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const [relinkTargetId, setRelinkTargetId] = useState<string | null>(null);

  const downloadedTitles = new Set(
    listDownloadedStockRecords().map((r) => r.title.toLowerCase())
  );

  // Filtered media
  const filteredMedia = mediaList.filter((item) => {
    const isDownloaded =
      item.id.startsWith("stock_") ||
      Boolean(item.filePath?.includes(".loupe/media/")) ||
      downloadedTitles.has(item.name.toLowerCase().replace(/\.[a-z0-9]+$/i, ""));
    const matchesFilter =
      filter === "all" ||
      (filter === "downloaded" ? isDownloaded : item.type === filter);
    const matchesSearch = item.name.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesFilter && matchesSearch;
  });

  const counts = {
    all: mediaList.length,
    video: mediaList.filter((m) => m.type === "video").length,
    image: mediaList.filter((m) => m.type === "image").length,
    audio: mediaList.filter((m) => m.type === "audio").length,
    downloaded: mediaList.filter(
      (m) =>
        m.id.startsWith("stock_") ||
        Boolean(m.filePath?.includes(".loupe/media/")) ||
        downloadedTitles.has(m.name.toLowerCase().replace(/\.[a-z0-9]+$/i, ""))
    ).length,
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingOver(true);
      }}
      onDragLeave={() => setIsDraggingOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingOver(false);
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          onUploadFiles(e.dataTransfer.files);
        }
      }}
      className={`flex-1 flex flex-col p-3 space-y-3 overflow-hidden select-none bg-[#090a10] transition-colors ${
        isDraggingOver ? "bg-indigo-950/15" : ""
      }`}
    >
      {/* Library | Stock Search Mode Switcher */}
      <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#0e0f13] border border-[#24252d] shrink-0">
        <button
          type="button"
          onClick={() => setPanelMode("library")}
          className={`py-1.5 px-2 rounded-md text-[11px] font-medium flex items-center justify-center gap-1.5 transition cursor-pointer ${
            panelMode === "library"
              ? "bg-[#24252d] text-zinc-100"
              : "text-zinc-400 hover:text-zinc-200"
          }`}
        >
          <Film className="w-3.5 h-3.5" strokeWidth={1.5} />
          Library
        </button>
        <button
          type="button"
          onClick={() => setPanelMode("stock")}
          className={`py-1.5 px-2 rounded-md text-[11px] font-medium flex items-center justify-center gap-1.5 transition cursor-pointer ${
            panelMode === "stock"
              ? "bg-[#24252d] text-zinc-100"
              : "text-zinc-400 hover:text-zinc-200"
          }`}
        >
          <Globe className="w-3.5 h-3.5" strokeWidth={1.5} />
          Stock Search
        </button>
      </div>

      {panelMode === "stock" ? (
        <div className="flex-1 flex flex-col min-h-0 space-y-2.5">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={stockQuery}
              onChange={(e) => setStockQuery(e.target.value)}
              onKeyDown={(e) => e.stopPropagation()}
              placeholder="Search stock videos, images, audio..."
              className="w-full pl-8 pr-2.5 py-1.5 rounded-lg bg-[#0e0f13] border border-[#24252d] text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-zinc-400 transition-colors"
            />
          </div>

          <div className="flex items-center gap-1 bg-[#0e0f13] p-0.5 rounded-lg border border-[#24252d] text-[10px] shrink-0">
            {(
              [
                { id: "all", label: "All" },
                { id: "video", label: "Videos" },
                { id: "images", label: "Images" },
                { id: "audio", label: "Audio" },
              ] as const
            ).map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setStockCategory(c.id)}
                className={`flex-1 py-1 rounded-md font-medium transition cursor-pointer ${
                  stockCategory === c.id
                    ? "bg-[#24252d] text-zinc-100"
                    : "text-zinc-400 hover:text-zinc-100"
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto pr-1 custom-scrollbar">
            {stockLoading ? (
              <div className="py-12 text-center text-xs text-zinc-400">
                Searching providers...
              </div>
            ) : stockResults.length === 0 ? (
              <div className="py-12 text-center text-xs text-zinc-500 px-3">
                {stockQuery.trim()
                  ? "No matching stock media found."
                  : "Search NASA, Wikimedia, Openverse, Lots of Sounds, or add Pexels/Pixabay keys in AI Tools."}
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {stockResults.map((asset) => {
                  const busy = importingStockId === asset.id;
                  return (
                    <div
                      key={asset.id}
                      className="rounded-xl bg-[#11131a] border border-white/[0.08] overflow-hidden flex flex-col"
                    >
                      <div className="aspect-video bg-[#0b0d12] relative flex items-center justify-center overflow-hidden">
                        {asset.thumbnailUrl ? (
                          <img
                            src={asset.thumbnailUrl}
                            alt={asset.title}
                            className="w-full h-full object-cover"
                            loading="lazy"
                          />
                        ) : asset.category === "video" ? (
                          <FileVideo className="w-6 h-6 text-zinc-500" />
                        ) : (
                          <Music className="w-6 h-6 text-zinc-500" />
                        )}
                        <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/75 text-[9px] font-mono text-zinc-200 uppercase">
                          {asset.source}
                        </span>
                      </div>

                      <div className="p-2 space-y-1.5 flex-1 flex flex-col justify-between">
                        <div>
                          <div className="text-[11px] font-medium text-zinc-100 truncate">
                            {asset.title}
                          </div>
                          <div className="text-[10px] font-mono text-zinc-500 truncate">
                            {asset.license || "CC0"}
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-1">
                          <button
                            type="button"
                            disabled={busy || !asset.downloadUrl}
                            onClick={async () => {
                              if (!onImportStockAsset) return;
                              setImportingStockId(asset.id);
                              try {
                                await onImportStockAsset(asset, false);
                              } finally {
                                setImportingStockId(null);
                              }
                            }}
                            className="py-1 px-1.5 rounded bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-40 text-[10px] font-medium text-zinc-200 flex items-center justify-center gap-1 cursor-pointer"
                            title="Download to Library"
                          >
                            <Download className="w-3 h-3" />
                            Save
                          </button>
                          <button
                            type="button"
                            disabled={busy || !asset.downloadUrl}
                            onClick={async () => {
                              if (!onImportStockAsset) return;
                              setImportingStockId(asset.id);
                              try {
                                await onImportStockAsset(asset, true);
                              } finally {
                                setImportingStockId(null);
                              }
                            }}
                            className="py-1 px-1.5 rounded bg-zinc-200 hover:bg-white disabled:opacity-40 text-[10px] font-semibold text-zinc-950 flex items-center justify-center gap-1 cursor-pointer"
                            title="Download & Add to Timeline"
                          >
                            <Plus className="w-3 h-3" />
                            Timeline
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ) : (
        <>
      {/* Hidden file input for primary upload */}
      <input
        type="file"
        ref={uploadInputRef}
        multiple
        accept="video/*,audio/*,image/*,.svg,.png,.jpg,.jpeg,.webp,.gif,.mp4,.mov,.webm,.wav,.mp3,.aac,.m4a"
        className="hidden"
        onChange={(e) => onUploadFiles(e.target.files)}
      />

      {/* Hidden file input for DaVinci Resolve style Media Relinking */}
      <input
        type="file"
        ref={relinkInputRef}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f && relinkTargetId) {
            onRelinkMedia?.(relinkTargetId, f);
            setRelinkTargetId(null);
          }
        }}
        className="hidden"
      />

      {/* Hidden file input for Batch Folder Relinking */}
      <input
        type="file"
        ref={folderRelinkInputRef}
        {...({ webkitdirectory: "", directory: "" } as any)}
        multiple
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onRelinkFolder?.(e.target.files);
          }
        }}
        className="hidden"
      />

      {/* Relink Folder Bar if offline clips exist */}
      {mediaList.some((m) => m.offline) && (
        <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/25 text-amber-300 text-xs">
          <span className="font-medium text-[11px]">Some media files are missing</span>
          <button
            type="button"
            onClick={() => folderRelinkInputRef.current?.click()}
            className="flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 text-[10px] font-medium transition cursor-pointer"
          >
            <FolderSearch className="w-3 h-3 text-amber-400" />
            <span>Relink Folder...</span>
          </button>
        </div>
      )}

      {/* Top Search & Add Bar (Inspired by Image 2) */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search media"
            className="w-full pl-8 pr-2.5 py-1.5 rounded-lg bg-[#0e0f13] border border-[#24252d] text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-zinc-400 transition-colors"
          />
        </div>
        <button
          type="button"
          onClick={() => uploadInputRef.current?.click()}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1c1e26] hover:bg-[#262934] border border-[#2f323f] text-xs font-medium text-zinc-100 transition-colors cursor-pointer shrink-0"
        >
          <Plus className="w-3.5 h-3.5 text-zinc-300" />
          <span>Add</span>
        </button>
      </div>

      {/* Filter Tabs & View Controls */}
      <div className="flex items-center justify-between gap-1">
        <div className="flex items-center gap-1 bg-[#0e0f13] p-0.5 rounded-lg border border-[#24252d] text-[10px]">
          {(
            [
              { id: "all", label: "All" },
              { id: "video", label: "Videos" },
              { id: "image", label: "Images" },
              { id: "audio", label: "Audio" },
              { id: "downloaded", label: "Downloaded" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              onClick={() => setFilter(tab.id)}
              className={`px-2 py-1 rounded-md transition-colors font-medium cursor-pointer ${
                filter === tab.id
                  ? "bg-[#24252d] text-zinc-100"
                  : "text-zinc-400 hover:text-zinc-100"
              }`}
            >
              {tab.label}{" "}
              <span className={`text-[9px] ml-0.5 font-mono ${filter === tab.id ? "text-zinc-200" : "text-zinc-500"}`}>
                {counts[tab.id]}
              </span>
            </button>
          ))}
        </div>

        {/* View Toggle */}
        <div className="flex items-center gap-0.5 bg-[#0e0f13] p-0.5 rounded-lg border border-[#24252d] text-zinc-400">
          <button
            onClick={() => setViewMode("grid")}
            className={`p-1 rounded transition-colors cursor-pointer ${
              viewMode === "grid" ? "bg-[#24252d] text-zinc-100" : "hover:text-zinc-100"
            }`}
            title="Grid View"
          >
            <LayoutGrid className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setViewMode("list")}
            className={`p-1 rounded transition-colors cursor-pointer ${
              viewMode === "list" ? "bg-[#24252d] text-zinc-100" : "hover:text-zinc-100"
            }`}
            title="List View"
          >
            <List className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Media Assets List / Grid */}
      <div className="flex-1 min-h-0 overflow-y-auto pr-1 scrollbar-thin">
        {filteredMedia.length === 0 ? (
          <div
            onClick={() => uploadInputRef.current?.click()}
            className="h-48 rounded-xl border border-dashed border-[#24252d] hover:border-[#3a3d4d] bg-[#14151a]/60 flex flex-col items-center justify-center text-center p-4 cursor-pointer transition-colors group"
          >
            <div className="w-10 h-10 rounded-full bg-[#1c1e26] border border-[#2f323f] text-zinc-400 group-hover:text-zinc-100 flex items-center justify-center mb-2 transition-colors">
              <Plus className="w-5 h-5" />
            </div>
            <span className="text-xs font-medium text-zinc-200 group-hover:text-white">
              {mediaList.length === 0 ? "Import Media Assets" : "No media matches filter"}
            </span>
            <span className="text-[10px] text-zinc-500 mt-1">
              Click or drag & drop video, image, or audio files
            </span>
          </div>
        ) : viewMode === "grid" ? (
          /* GRID VIEW */
          <div className="grid grid-cols-2 gap-2.5">
            {filteredMedia.map((m) => {
              const isActive = activeMediaUrl === m.url;

              return (
                <MediaCard
                  key={m.id}
                  media={m}
                  isActive={isActive}
                  onSelect={onSelectMedia}
                  onAdd={onAddToTimeline}
                  onDelete={onDeleteMedia}
                  onRelinkClick={() => {
                    setRelinkTargetId(m.id);
                    relinkInputRef.current?.click();
                  }}
                  onPointerDragStart={(e) => {
                    initiatePointerDrag(
                      e,
                      m,
                      (draggedMedia, targetTrackId, clientX) => {
                        onAddMediaClipAtClientX?.(draggedMedia, targetTrackId, clientX);
                      },
                      (draggedMedia, clientX, clientY) => {
                        onDropMediaOnCanvas?.(draggedMedia, clientX, clientY);
                      }
                    );
                  }}
                />
              );
            })}
          </div>
        ) : (
          /* LIST VIEW */
          <div className="flex flex-col space-y-1">
            {filteredMedia.map((m) => {
              const isActive = activeMediaUrl === m.url;

              return (
                <div
                  key={m.id}
                  draggable={false}
                  onClick={() => onSelectMedia(m)}
                  onDoubleClick={() => onAddToTimeline?.(m)}
                  onPointerDown={(e) => {
                    initiatePointerDrag(
                      e,
                      m,
                      (draggedMedia, targetTrackId, clientX) => {
                        onAddMediaClipAtClientX?.(draggedMedia, targetTrackId, clientX);
                      },
                      (draggedMedia, clientX, clientY) => {
                        onDropMediaOnCanvas?.(draggedMedia, clientX, clientY);
                      }
                    );
                  }}
                  className={`group px-2.5 py-2 rounded-lg border flex items-center justify-between text-xs transition cursor-grab active:cursor-grabbing ${
                    isActive
                      ? "bg-indigo-600/15 border-indigo-500/60 text-white"
                      : "bg-[#11131c] border-white/[0.04] hover:border-white/[0.12] text-slate-300 hover:text-white"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded bg-[#090a0f] flex items-center justify-center shrink-0 overflow-hidden border border-white/[0.06]">
                      {m.type === "video" ? (
                        <FileVideo className="w-4 h-4 text-indigo-400" />
                      ) : m.type === "image" ? (
                        <ImageIcon className="w-4 h-4 text-emerald-400" />
                      ) : (
                        <Music className="w-4 h-4 text-amber-400" />
                      )}
                    </div>
                    <div className="min-w-0 flex flex-col">
                      <span className="font-medium truncate">{m.name}</span>
                      <span className="text-[10px] font-mono text-slate-500">
                        {m.type === "image" ? m.dimensions || "IMAGE" : formatDuration(m.duration)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteMedia(m.id);
                      }}
                      className="p-1 rounded text-slate-500 hover:text-red-400 hover:bg-white/[0.04] transition opacity-0 group-hover:opacity-100 cursor-pointer"
                      title="Delete"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
        </>
      )}
    </div>
  );
}
