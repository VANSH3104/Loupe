import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useDraggable } from "@dnd-kit/core";
import {
  FileVideo,
  Music,
  Trash2,
  Plus,
  LayoutGrid,
  List,
  Search,
  Play,
  Square,
  Image as ImageIcon,
  AlertTriangle,
  Link2,
  FolderSearch,
  Film,
} from "lucide-react";
import type { UploadedMedia, TimelineClip } from "@/types/editor";
import type { DragItemPayload } from "@/lib/drag-store";
import { useVideoThumbnail } from "@/lib/video-thumbnails";
import { listDownloadedStockRecords } from "@/lib/stock-media";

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
  isAudioPlaying?: boolean;
  onToggleAudioPreview?: (m: UploadedMedia) => void;
  onSelect: (m: UploadedMedia) => void;
  onAdd?: (m: UploadedMedia) => void;
  onDelete: (id: string) => void;
  onAddMediaClipAtClientX?: (m: UploadedMedia, trackId: string, clientX: number) => void;
  onDropMediaOnCanvas?: (media: UploadedMedia, clientX: number, clientY: number) => void;
  onRelinkClick?: (id: string) => void;
}

const MediaCard = memo(function MediaCard({
  media,
  isActive,
  isAudioPlaying = false,
  onToggleAudioPreview,
  onSelect,
  onAdd,
  onDelete,
  onAddMediaClipAtClientX,
  onDropMediaOnCanvas,
  onRelinkClick,
}: MediaCardProps) {
  const [isHovered, setIsHovered] = useState(false);
  const [imgLoadError, setImgLoadError] = useState(false);
  const [imgFallbackToUrl, setImgFallbackToUrl] = useState(false);
  useEffect(() => {
    setImgLoadError(false);
    setImgFallbackToUrl(false);
  }, [media.url, media.thumbnailUrl]);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const thumb = useVideoThumbnail(media.url, media.thumbnailUrl);
  const dragData: DragItemPayload = {
    kind: "media",
    media,
    onDropMedia: (draggedMedia, targetTrackId, clientX) => {
      onAddMediaClipAtClientX?.(draggedMedia, targetTrackId, clientX);
    },
    onDropCanvas: (draggedMedia, clientX, clientY) => {
      onDropMediaOnCanvas?.(draggedMedia, clientX, clientY);
    },
  };
  const { attributes, listeners, setNodeRef } = useDraggable({
    id: `media-${media.id}`,
    data: dragData,
  });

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
      ref={setNodeRef}
      draggable={false}
      {...attributes}
      {...listeners}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onClick={() => onSelect(media)}
      onDoubleClick={() => onAdd?.(media)}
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
                onPointerDown={(e) => e.stopPropagation()}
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
            {/* Live Hover Video Preview (mounted only on hover to avoid 500+ DOM <video> decoders) */}
            {isHovered && (
              <video
                ref={videoRef}
                src={media.url}
                muted
                playsInline
                autoPlay
                loop
                preload="metadata"
                className="absolute inset-0 w-full h-full object-cover pointer-events-none z-10"
              />
            )}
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
            {(media.url || media.thumbnailUrl) && !imgLoadError ? (
              <img
                src={
                  imgFallbackToUrl
                    ? media.url
                    : media.thumbnailUrl && !media.thumbnailUrl.startsWith("blob:")
                    ? media.thumbnailUrl
                    : media.url || media.thumbnailUrl
                }
                alt={media.name}
                draggable={false}
                onError={() => {
                  if (!imgFallbackToUrl && media.url && media.thumbnailUrl && media.url !== media.thumbnailUrl) {
                    setImgFallbackToUrl(true);
                  } else {
                    setImgLoadError(true);
                  }
                }}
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
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          onRelinkClick(media.id);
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
          <div className="flex flex-col items-center justify-center w-full h-full bg-emerald-950/20 text-emerald-400 gap-2">
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onToggleAudioPreview?.(media);
              }}
              title={isAudioPlaying ? "Stop preview" : "Preview audio"}
              className={`w-9 h-9 rounded-full flex items-center justify-center border transition cursor-pointer ${
                isAudioPlaying
                  ? "bg-emerald-500/25 border-emerald-400/60 text-emerald-200"
                  : "bg-[#14151a]/90 border-[#2f323f] text-emerald-300 hover:bg-[#1c1e26] hover:text-white"
              }`}
            >
              {isAudioPlaying ? (
                <Square className="w-3.5 h-3.5 fill-current" />
              ) : (
                <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
              )}
            </button>
            <div className="flex items-center gap-0.5 h-2.5">
              <span className="w-0.5 h-1.5 bg-emerald-400/60 rounded-full" />
              <span className="w-0.5 h-2.5 bg-emerald-400 rounded-full" />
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
            onPointerDown={(e) => e.stopPropagation()}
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
            onPointerDown={(e) => e.stopPropagation()}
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
});

export const MediaPanel = memo(function MediaPanel({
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
  timelineClips: _timelineClips = [],
}: MediaPanelProps) {
  const [filter, setFilter] = useState<MediaFilter>("all");
  const [viewMode, setViewMode] = useState<ViewMode>("grid");
  const [searchQuery, setSearchQuery] = useState("");
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const relinkInputRef = useRef<HTMLInputElement | null>(null);
  const folderRelinkInputRef = useRef<HTMLInputElement | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const [relinkTargetId, setRelinkTargetId] = useState<string | null>(null);
  const [playingAudioId, setPlayingAudioId] = useState<string | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    return () => {
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
        previewAudioRef.current = null;
      }
    };
  }, []);

  const handleToggleAudioPreview = async (media: UploadedMedia) => {
    if (playingAudioId === media.id) {
      previewAudioRef.current?.pause();
      setPlayingAudioId(null);
      return;
    }
    let srcUrl = media.url || media.filePath || "";
    if (!srcUrl) return;

    const resolveBundleOrLocalPath = async (rawPath: string): Promise<string> => {
      if (/^(blob:|data:|https?:|asset:|tauri:|\/__loupe_fs\/|\/@fs\/)/i.test(rawPath)) {
        return rawPath;
      }
      const { isBrowserLoupeFsAvailable, isTauriRuntime, resolveActiveBundleDir, resolveBrowserLoupeFileUrl } =
        await import("@/lib/loupe-bundle-fs");
      if (isTauriRuntime()) {
        if (rawPath.startsWith("/")) {
          const { convertFileSrc } = await import("@tauri-apps/api/core");
          return convertFileSrc(rawPath);
        }
        const bundleDir = await resolveActiveBundleDir();
        if (bundleDir) {
          const { convertFileSrc } = await import("@tauri-apps/api/core");
          return convertFileSrc(`${bundleDir.replace(/\/+$/, "")}/${rawPath.replace(/^\/+/, "")}`);
        }
      } else if (isBrowserLoupeFsAvailable()) {
        if (rawPath.startsWith("media/")) {
          return resolveBrowserLoupeFileUrl(rawPath);
        }
        if (import.meta.env.DEV && rawPath.startsWith("/")) {
          return `/@fs${rawPath}`;
        }
      }
      return rawPath;
    };

    srcUrl = await resolveBundleOrLocalPath(srcUrl);

    if (!previewAudioRef.current) {
      previewAudioRef.current = new Audio();
      previewAudioRef.current.addEventListener("ended", () => setPlayingAudioId(null));
      previewAudioRef.current.addEventListener("error", () => setPlayingAudioId(null));
    }
    const audio = previewAudioRef.current;
    audio.pause();
    audio.src = srcUrl;
    audio.currentTime = 0;
    setPlayingAudioId(media.id);
    audio.play().catch(async () => {
      // If a blob: or stale URL failed, retry via media.filePath if available
      if (media.filePath && media.filePath !== srcUrl) {
        const fallbackUrl = await resolveBundleOrLocalPath(media.filePath);
        if (fallbackUrl && fallbackUrl !== srcUrl) {
          audio.src = fallbackUrl;
          audio.currentTime = 0;
          audio.play().catch(() => setPlayingAudioId(null));
          return;
        }
      }
      setPlayingAudioId(null);
    });
  };

  const downloadedTitles = useMemo(
    () => new Set(listDownloadedStockRecords().map((r) => r.title.toLowerCase())),
    [mediaList.length]
  );

  // Filtered media & single-pass counts
  const { filteredMedia, counts } = useMemo(() => {
    const q = searchQuery.toLowerCase();
    const nextCounts = {
      all: mediaList.length,
      video: 0,
      image: 0,
      audio: 0,
      downloaded: 0,
    };
    const filtered: UploadedMedia[] = [];
    for (const item of mediaList) {
      if (item.type === "video") nextCounts.video += 1;
      else if (item.type === "image") nextCounts.image += 1;
      else if (item.type === "audio") nextCounts.audio += 1;
      const isDownloaded =
        item.id.startsWith("stock_") ||
        Boolean(item.filePath?.includes(".loupe/media/")) ||
        downloadedTitles.has(item.name.toLowerCase().replace(/\.[a-z0-9]+$/i, ""));
      if (isDownloaded) nextCounts.downloaded += 1;

      const matchesFilter =
        filter === "all" ||
        (filter === "downloaded" ? isDownloaded : item.type === filter);
      if (matchesFilter && (!q || item.name.toLowerCase().includes(q))) {
        filtered.push(item);
      }
    }
    return { filteredMedia: filtered, counts: nextCounts };
  }, [mediaList, downloadedTitles, filter, searchQuery]);

  const handleRelinkCard = useCallback((id: string) => {
    setRelinkTargetId(id);
    relinkInputRef.current?.click();
  }, []);

  const scrollBoxRef = useRef<HTMLDivElement | null>(null);
  const [scrollWindow, setScrollWindow] = useState<{ top: number; height: number }>({
    top: 0,
    height: 600,
  });
  const scrollRafRef = useRef<number | null>(null);

  useEffect(() => {
    const el = scrollBoxRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      setScrollWindow((prev) =>
        prev.height !== el.clientHeight ? { ...prev, height: el.clientHeight } : prev
      );
    });
    ro.observe(el);
    setScrollWindow((prev) => ({ ...prev, height: el.clientHeight || 600 }));
    return () => ro.disconnect();
  }, []);

  const shouldWindow = filteredMedia.length > 40;
  const GRID_ROW_H = 148;
  const LIST_ROW_H = 54;
  const gridRange = useMemo(() => {
    if (!shouldWindow || viewMode !== "grid") {
      return { start: 0, end: filteredMedia.length, padTop: 0, padBottom: 0 };
    }
    const totalRows = Math.ceil(filteredMedia.length / 2);
    const startRow = Math.max(0, Math.floor(scrollWindow.top / GRID_ROW_H) - 3);
    const endRow = Math.min(
      totalRows,
      Math.ceil((scrollWindow.top + scrollWindow.height) / GRID_ROW_H) + 3
    );
    return {
      start: startRow * 2,
      end: Math.min(filteredMedia.length, endRow * 2),
      padTop: startRow * GRID_ROW_H,
      padBottom: Math.max(0, (totalRows - endRow) * GRID_ROW_H),
    };
  }, [shouldWindow, viewMode, filteredMedia.length, scrollWindow]);

  const listRange = useMemo(() => {
    if (!shouldWindow || viewMode !== "list") {
      return { start: 0, end: filteredMedia.length, padTop: 0, padBottom: 0 };
    }
    const startIdx = Math.max(0, Math.floor(scrollWindow.top / LIST_ROW_H) - 6);
    const endIdx = Math.min(
      filteredMedia.length,
      Math.ceil((scrollWindow.top + scrollWindow.height) / LIST_ROW_H) + 6
    );
    return {
      start: startIdx,
      end: endIdx,
      padTop: startIdx * LIST_ROW_H,
      padBottom: Math.max(0, (filteredMedia.length - endIdx) * LIST_ROW_H),
    };
  }, [shouldWindow, viewMode, filteredMedia.length, scrollWindow]);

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
      <div
        ref={scrollBoxRef}
        onScroll={(e) => {
          if (!shouldWindow) return;
          const el = e.currentTarget;
          if (scrollRafRef.current) return;
          scrollRafRef.current = requestAnimationFrame(() => {
            scrollRafRef.current = null;
            setScrollWindow({ top: el.scrollTop, height: el.clientHeight });
          });
        }}
        className="flex-1 min-h-0 overflow-y-auto pr-1 scrollbar-thin"
      >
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
          <div style={{ paddingTop: gridRange.padTop, paddingBottom: gridRange.padBottom }}>
            <div className="grid grid-cols-2 gap-2.5">
              {filteredMedia.slice(gridRange.start, gridRange.end).map((m) => {
                const isActive = activeMediaUrl === m.url;

                return (
                  <MediaCard
                    key={m.id}
                    media={m}
                    isActive={isActive}
                    isAudioPlaying={playingAudioId === m.id}
                    onToggleAudioPreview={handleToggleAudioPreview}
                    onSelect={onSelectMedia}
                    onAdd={onAddToTimeline}
                    onDelete={onDeleteMedia}
                    onRelinkClick={handleRelinkCard}
                    onAddMediaClipAtClientX={onAddMediaClipAtClientX}
                    onDropMediaOnCanvas={onDropMediaOnCanvas}
                  />
                );
              })}
            </div>
          </div>
        ) : (
          /* LIST VIEW */
          <div
            style={{ paddingTop: listRange.padTop, paddingBottom: listRange.padBottom }}
            className="flex flex-col space-y-1"
          >
            {filteredMedia.slice(listRange.start, listRange.end).map((m) => (
              <MediaListRow
                key={m.id}
                media={m}
                isActive={activeMediaUrl === m.url}
                isAudioPlaying={playingAudioId === m.id}
                onSelect={onSelectMedia}
                onAdd={onAddToTimeline}
                onDelete={onDeleteMedia}
                onToggleAudioPreview={handleToggleAudioPreview}
                onAddMediaClipAtClientX={onAddMediaClipAtClientX}
                onDropMediaOnCanvas={onDropMediaOnCanvas}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
});

interface MediaListRowProps {
  media: UploadedMedia;
  isActive: boolean;
  isAudioPlaying: boolean;
  onSelect: (m: UploadedMedia) => void;
  onAdd?: (m: UploadedMedia) => void;
  onDelete: (id: string) => void;
  onToggleAudioPreview: (m: UploadedMedia) => void;
  onAddMediaClipAtClientX?: (m: UploadedMedia, trackId: string, clientX: number) => void;
  onDropMediaOnCanvas?: (media: UploadedMedia, clientX: number, clientY: number) => void;
}

const MediaListRow = memo(function MediaListRow({
  media,
  isActive,
  isAudioPlaying,
  onSelect,
  onAdd,
  onDelete,
  onToggleAudioPreview,
  onAddMediaClipAtClientX,
  onDropMediaOnCanvas,
}: MediaListRowProps) {
  const dragData: DragItemPayload = {
    kind: "media",
    media,
    onDropMedia: (draggedMedia, targetTrackId, clientX) => {
      onAddMediaClipAtClientX?.(draggedMedia, targetTrackId, clientX);
    },
    onDropCanvas: (draggedMedia, clientX, clientY) => {
      onDropMediaOnCanvas?.(draggedMedia, clientX, clientY);
    },
  };
  const { attributes, listeners, setNodeRef } = useDraggable({
    id: `media-list-${media.id}`,
    data: dragData,
  });

  return (
    <div
      ref={setNodeRef}
      draggable={false}
      {...attributes}
      {...listeners}
      onClick={() => onSelect(media)}
      onDoubleClick={() => onAdd?.(media)}
      className={`group px-2.5 py-2 rounded-lg border flex items-center justify-between text-xs transition cursor-grab active:cursor-grabbing ${
        isActive
          ? "bg-indigo-600/15 border-indigo-500/60 text-white"
          : "bg-[#11131c] border-white/[0.04] hover:border-white/[0.12] text-slate-300 hover:text-white"
      }`}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="w-8 h-8 rounded bg-[#090a0f] flex items-center justify-center shrink-0 overflow-hidden border border-white/[0.06]">
          {media.type === "video" ? (
            <FileVideo className="w-4 h-4 text-indigo-400" />
          ) : media.type === "image" ? (
            <ImageIcon className="w-4 h-4 text-emerald-400" />
          ) : (
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onToggleAudioPreview(media);
              }}
              title={isAudioPlaying ? "Stop preview" : "Preview audio"}
              className="w-full h-full flex items-center justify-center text-emerald-400 hover:text-emerald-200 cursor-pointer"
            >
              {isAudioPlaying ? (
                <Square className="w-3.5 h-3.5 fill-current" />
              ) : (
                <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
              )}
            </button>
          )}
        </div>
        <div className="min-w-0 flex flex-col">
          <span className="font-medium truncate">{media.name}</span>
          <span className="text-[10px] font-mono text-slate-500">
            {media.type === "image" ? media.dimensions || "IMAGE" : formatDuration(media.duration)}
          </span>
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onDelete(media.id);
          }}
          className="p-1 rounded text-slate-500 hover:text-red-400 hover:bg-white/[0.04] transition opacity-0 group-hover:opacity-100 cursor-pointer"
          title="Delete"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
});
