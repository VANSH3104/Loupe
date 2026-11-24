import { useState, useRef } from "react";
import {
  UploadCloud,
  FileVideo,
  Music,
  Trash2,
  Plus,
  LayoutGrid,
  List,
  Search,
  Clock,
  Sparkles,
  AlertTriangle,
  Link2,
  FolderSearch,
} from "lucide-react";
import type { UploadedMedia } from "@/types/editor";
import { setGlobalDraggedMedia, scheduleClearDraggedMedia, initiatePointerDrag } from "@/lib/drag-store";

interface MediaPanelProps {
  mediaList: UploadedMedia[];
  activeMediaUrl: string | null;
  onSelectMedia: (m: UploadedMedia) => void;
  onUploadFiles: (files: FileList | null) => void;
  onDeleteMedia: (id: string) => void;
  onAddToTimeline?: (m: UploadedMedia) => void;
  onAddMediaClipAtClientX?: (m: UploadedMedia, trackId: string, clientX: number) => void;
  onRelinkMedia?: (mediaId: string, file: File) => void;
  onRelinkFolder?: (files: FileList | null) => void;
}

type MediaFilter = "all" | "video" | "image" | "audio";
type ViewMode = "grid" | "list";

export function MediaPanel({
  mediaList,
  activeMediaUrl,
  onSelectMedia,
  onUploadFiles,
  onDeleteMedia,
  onAddToTimeline,
  onAddMediaClipAtClientX,
  onRelinkMedia,
  onRelinkFolder,
}: MediaPanelProps) {
  const [filter, setFilter] = useState<MediaFilter>("all");
  const [viewMode, setViewMode] = useState<ViewMode>("grid");
  const [searchQuery, setSearchQuery] = useState("");
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [, setBrokenMediaIds] = useState<Set<string>>(new Set());
  const relinkInputRef = useRef<HTMLInputElement | null>(null);
  const folderRelinkInputRef = useRef<HTMLInputElement | null>(null);
  const [relinkTargetId, setRelinkTargetId] = useState<string | null>(null);

  // Filtered media
  const filteredMedia = mediaList.filter((item) => {
    const matchesFilter = filter === "all" || item.type === filter;
    const matchesSearch = item.name.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesFilter && matchesSearch;
  });

  const counts = {
    all: mediaList.length,
    video: mediaList.filter((m) => m.type === "video").length,
    image: mediaList.filter((m) => m.type === "image").length,
    audio: mediaList.filter((m) => m.type === "audio").length,
  };

  const formatDuration = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, "0")}`;
  };

  return (
    <div className="flex-1 flex flex-col p-3 space-y-3 overflow-hidden select-none bg-[#0e1017]">
      {/* Hidden file input for DaVinci Resolve style Media Relinking */}
      <input
        type="file"
        ref={relinkInputRef}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f && relinkTargetId) {
            onRelinkMedia?.(relinkTargetId, f);
            setBrokenMediaIds((prev) => {
              const n = new Set(prev);
              n.delete(relinkTargetId);
              return n;
            });
            setRelinkTargetId(null);
          }
        }}
        className="hidden"
      />

      {/* Hidden file input for DaVinci Resolve style Batch Folder Relinking */}
      <input
        type="file"
        ref={folderRelinkInputRef}
        {...({ webkitdirectory: "", directory: "" } as any)}
        multiple
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onRelinkFolder?.(e.target.files);
            setBrokenMediaIds(new Set());
          }
        }}
        className="hidden"
      />

      {/* Relink Folder Quick Bar (Only shows when offline media exists) */}
      <div className="flex items-center justify-between px-1 text-[11px]">
        <span className="text-slate-400 font-medium">Assets & Media</span>
        {mediaList.some((m) => m.offline) && (
          <button
            type="button"
            onClick={() => folderRelinkInputRef.current?.click()}
            className="flex items-center gap-1.5 px-2 py-1 rounded bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/30 text-[10px] font-medium transition cursor-pointer"
            title="Relink all offline clips from a single folder in one click"
          >
            <FolderSearch className="w-3 h-3 text-amber-400" />
            <span>Relink Folder...</span>
          </button>
        )}
      </div>

      {/* Upload Zone */}
      <label
        onDragOver={(e) => {
          e.preventDefault();
          setIsDraggingOver(true);
        }}
        onDragLeave={() => setIsDraggingOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDraggingOver(false);
          onUploadFiles(e.dataTransfer.files);
        }}
        className={`border border-dashed rounded-xl p-3.5 flex flex-col items-center justify-center text-center cursor-pointer transition group ${
          isDraggingOver
            ? "border-indigo-500 bg-indigo-950/20"
            : "border-[#232738] hover:border-indigo-500/60 bg-[#12141e]/50 hover:bg-indigo-950/10"
        }`}
      >
        <div className="w-8 h-8 rounded-full bg-[#191c2b] group-hover:bg-indigo-600/20 text-slate-400 group-hover:text-indigo-400 flex items-center justify-center mb-1.5 transition">
          <UploadCloud className="w-4 h-4" />
        </div>
        <div className="text-xs font-medium text-slate-200 group-hover:text-white">
          Import Media Assets
        </div>
        <div className="text-[10px] text-slate-500 mt-0.5">
          SVG, PNG, JPG, MP4, MOV, WAV, MP3
        </div>
        <input
          type="file"
          multiple
          accept="video/*,audio/*,image/*,.svg,.png,.jpg,.jpeg,.webp,.gif,.mp4,.mov,.webm,.wav,.mp3,.aac,.m4a"
          className="hidden"
          onChange={(e) => onUploadFiles(e.target.files)}
        />
      </label>

      {/* Filter Tabs & View Controls */}
      <div className="flex items-center justify-between gap-1 pt-1">
        <div className="flex items-center gap-1 bg-[#12141e] p-0.5 rounded-lg border border-[#1e2232] text-[10px]">
          {(
            [
              { id: "all", label: "All" },
              { id: "video", label: "Videos" },
              { id: "image", label: "Images" },
              { id: "audio", label: "Audio" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              onClick={() => setFilter(tab.id)}
              className={`px-2 py-1 rounded-md transition font-medium cursor-pointer ${
                filter === tab.id
                  ? "bg-indigo-600 text-white shadow-xs"
                  : "text-slate-400 hover:text-slate-200 hover:bg-white/[0.04]"
              }`}
            >
              {tab.label}{" "}
              <span className={`text-[9px] ml-0.5 ${filter === tab.id ? "text-indigo-200" : "text-slate-500"}`}>
                {counts[tab.id]}
              </span>
            </button>
          ))}
        </div>

        {/* View Toggle */}
        <div className="flex items-center gap-0.5 bg-[#12141e] p-0.5 rounded-lg border border-[#1e2232] text-slate-400">
          <button
            onClick={() => setViewMode("grid")}
            className={`p-1 rounded transition cursor-pointer ${
              viewMode === "grid" ? "bg-[#1f2334] text-white" : "hover:text-slate-200"
            }`}
            title="Grid View"
          >
            <LayoutGrid className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setViewMode("list")}
            className={`p-1 rounded transition cursor-pointer ${
              viewMode === "list" ? "bg-[#1f2334] text-white" : "hover:text-slate-200"
            }`}
            title="List View"
          >
            <List className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Search Bar */}
      <div className="relative">
        <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Filter by name..."
          className="w-full pl-8 pr-2.5 py-1.5 rounded-lg bg-[#12141e] border border-[#1e2232] text-[11px] text-slate-200 placeholder-slate-500 focus:outline-none focus:border-indigo-500/60 transition"
        />
      </div>

      {/* Media Assets Container */}
      <div className="flex-1 min-h-0 overflow-y-auto pr-1 scrollbar-thin">
        {filteredMedia.length === 0 ? (
          <div className="text-center py-10 px-4 text-slate-500 text-[11px] flex flex-col items-center justify-center">
            <div className="w-8 h-8 rounded-full bg-white/[0.02] border border-white/[0.04] flex items-center justify-center mb-2 text-slate-600">
              <Sparkles className="w-4 h-4" />
            </div>
            {mediaList.length === 0
              ? "No assets imported yet. Drop SVGs, images, videos or audio clips above."
              : "No media matching this filter."}
          </div>
        ) : viewMode === "grid" ? (
          /* GRID VIEW */
          <div className="grid grid-cols-2 gap-2">
            {filteredMedia.map((m) => {
              const isActive = activeMediaUrl === m.url;
              return (
                <div
                  key={m.id}
                  draggable
                  onDragStart={(e) => {
                    setGlobalDraggedMedia(m);
                    try {
                      const payload = JSON.stringify(m);
                      e.dataTransfer.setData("media-item", payload);
                      e.dataTransfer.setData("application/json", payload);
                      e.dataTransfer.setData("text/plain", m.name || payload);
                      e.dataTransfer.setData("text", m.name || payload);
                    } catch {}
                    e.dataTransfer.effectAllowed = "copy";
                  }}
                  onDragEnd={() => {
                    scheduleClearDraggedMedia(1500);
                  }}
                  onClick={() => onSelectMedia(m)}
                  onDoubleClick={() => onAddToTimeline?.(m)}
                  onPointerDown={(e) => {
                    initiatePointerDrag(e, m, (draggedMedia, targetTrackId, clientX) => {
                      onAddMediaClipAtClientX?.(draggedMedia, targetTrackId, clientX);
                    });
                  }}
                  className={`group relative rounded-lg border overflow-hidden transition cursor-grab active:cursor-grabbing flex flex-col bg-[#12141e] ${
                    isActive
                      ? "border-indigo-500 shadow-md ring-1 ring-indigo-500/50"
                      : "border-[#1e2232] hover:border-[#2f354c]"
                  }`}
                >
                  {/* Thumbnail Container */}
                  <div className="aspect-video w-full bg-[#0a0b10] relative flex items-center justify-center overflow-hidden">
                    {m.offline ? (
                      <div className="w-full h-full flex flex-col items-center justify-center bg-red-950/25 border border-red-500/20 text-red-400 p-2 text-center">
                        <AlertTriangle className="w-4 h-4 text-red-400 mb-0.5" />
                        <span className="text-[8px] font-mono font-bold uppercase tracking-wider text-red-300">Offline</span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setRelinkTargetId(m.id);
                            relinkInputRef.current?.click();
                          }}
                          className="mt-1 px-1.5 py-0.5 rounded bg-red-600/30 hover:bg-red-600/50 text-[9px] text-red-200 border border-red-500/30 flex items-center gap-1 transition cursor-pointer"
                          title="Relink missing media file"
                        >
                          <Link2 className="w-2.5 h-2.5" />
                          <span>Relink</span>
                        </button>
                      </div>
                    ) : m.type === "image" ? (
                      <div className="w-full h-full p-2 flex items-center justify-center bg-[radial-gradient(#1e2232_1px,transparent_1px)] [background-size:8px_8px]">
                        <img
                          src={m.thumbnailUrl || m.url}
                          alt={m.name}
                          draggable={false}
                          className="max-w-full max-h-full object-contain pointer-events-none drop-shadow-sm select-none"
                        />
                      </div>
                    ) : m.type === "video" ? (
                      m.thumbnailUrl && !m.thumbnailUrl.endsWith(".mov") && !m.thumbnailUrl.endsWith(".mp4") ? (
                        <img
                          src={m.thumbnailUrl}
                          alt={m.name}
                          draggable={false}
                          className="w-full h-full object-cover pointer-events-none select-none"
                        />
                      ) : (
                        <div className="flex items-center justify-center w-full h-full text-indigo-400 bg-indigo-950/20">
                          <FileVideo className="w-6 h-6 opacity-75" />
                        </div>
                      )
                    ) : (
                      /* Audio Preview */
                      <div className="flex flex-col items-center justify-center w-full h-full bg-emerald-950/15 text-emerald-400 gap-1">
                        <Music className="w-5 h-5 opacity-80" />
                        <div className="flex items-center gap-0.5 h-3">
                          <span className="w-0.5 h-1.5 bg-emerald-400/60 rounded-full" />
                          <span className="w-0.5 h-3 bg-emerald-400 rounded-full" />
                          <span className="w-0.5 h-2 bg-emerald-400/80 rounded-full" />
                          <span className="w-0.5 h-2.5 bg-emerald-400 rounded-full" />
                          <span className="w-0.5 h-1 bg-emerald-400/50 rounded-full" />
                        </div>
                      </div>
                    )}

                    {/* Format Badge */}
                    <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded text-[8px] font-mono font-bold bg-black/75 text-slate-300 border border-white/10 uppercase">
                      {m.format || m.type}
                    </span>

                    {/* Duration or Dimensions Badge */}
                    <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded text-[8px] font-mono bg-black/75 text-slate-300 border border-white/10">
                      {m.type === "image"
                        ? m.dimensions || "IMG"
                        : formatDuration(m.duration)}
                    </span>

                    {/* Quick Hover Overlay */}
                    <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition flex items-center justify-center gap-1.5 backdrop-blur-[1px] pointer-events-none">
                      {onAddToTimeline && (
                        <button
                          type="button"
                          draggable={false}
                          onPointerDown={(e) => e.stopPropagation()}
                          onMouseDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            onAddToTimeline(m);
                          }}
                          className="p-1.5 rounded-md bg-indigo-600 hover:bg-indigo-500 text-white transition shadow-sm pointer-events-auto cursor-pointer"
                          title="Add to Timeline (+)"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        draggable={false}
                        onPointerDown={(e) => e.stopPropagation()}
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          onDeleteMedia(m.id);
                        }}
                        className="p-1.5 rounded-md bg-red-600/80 hover:bg-red-600 text-white transition shadow-sm pointer-events-auto cursor-pointer"
                        title="Remove Asset"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Metadata Footer */}
                  <div className="p-1.5 bg-[#12141e] flex items-center justify-between gap-1">
                    <div className="flex flex-col min-w-0">
                      <span className="text-[10px] font-medium text-slate-200 truncate leading-tight" title={m.name}>
                        {m.name}
                      </span>
                      <span className="text-[9px] font-mono text-slate-500 mt-0.5">
                        {m.size}
                      </span>
                    </div>
                    {onAddToTimeline && (
                      <button
                        type="button"
                        draggable={false}
                        onPointerDown={(e) => e.stopPropagation()}
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          onAddToTimeline(m);
                        }}
                        className="p-1 rounded bg-[#1e2334] hover:bg-indigo-600 text-slate-300 hover:text-white transition shrink-0 cursor-pointer shadow-xs"
                        title="Add to Timeline (+)"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          /* LIST VIEW */
          <div className="space-y-1.5">
            {filteredMedia.map((m) => {
              const isActive = activeMediaUrl === m.url;
              return (
                <div
                  key={m.id}
                  draggable
                  onDragStart={(e) => {
                    setGlobalDraggedMedia(m);
                    try {
                      const payload = JSON.stringify(m);
                      e.dataTransfer.setData("media-item", payload);
                      e.dataTransfer.setData("application/json", payload);
                      e.dataTransfer.setData("text/plain", m.name || payload);
                      e.dataTransfer.setData("text", m.name || payload);
                    } catch {}
                    e.dataTransfer.effectAllowed = "copy";
                  }}
                  onDragEnd={() => {
                    scheduleClearDraggedMedia(1500);
                  }}
                  onClick={() => onSelectMedia(m)}
                  onDoubleClick={() => onAddToTimeline?.(m)}
                  onPointerDown={(e) => {
                    initiatePointerDrag(e, m, (draggedMedia, targetTrackId, clientX) => {
                      onAddMediaClipAtClientX?.(draggedMedia, targetTrackId, clientX);
                    });
                  }}
                  className={`p-2 rounded-lg border transition cursor-grab active:cursor-grabbing flex items-center justify-between text-xs group ${
                    isActive
                      ? "bg-indigo-950/40 border-indigo-500 text-white shadow-xs"
                      : "bg-[#12141e] hover:bg-[#161926] border-[#1e2232] text-slate-300"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded bg-[#0a0b10] border border-white/5 flex items-center justify-center shrink-0 overflow-hidden relative">
                      {m.type === "image" ? (
                        <img
                          src={m.thumbnailUrl || m.url}
                          alt={m.name}
                          draggable={false}
                          className="w-full h-full object-contain p-0.5 select-none"
                        />
                      ) : m.type === "video" ? (
                        m.thumbnailUrl ? (
                          <img
                            src={m.thumbnailUrl}
                            alt={m.name}
                            draggable={false}
                            className="w-full h-full object-cover select-none"
                          />
                        ) : (
                          <FileVideo className="w-4 h-4 text-indigo-400" />
                        )
                      ) : (
                        <Music className="w-4 h-4 text-emerald-400" />
                      )}
                    </div>

                    <div className="min-w-0">
                      <div className="font-medium text-[11px] truncate leading-tight" title={m.name}>
                        {m.name}
                      </div>
                      <div className="flex items-center gap-2 text-[9px] font-mono text-slate-500 mt-0.5">
                        <span className="px-1 py-0.2 rounded bg-white/5 font-semibold text-slate-400 uppercase">
                          {m.format || m.type}
                        </span>
                        {m.dimensions && <span>{m.dimensions}</span>}
                        {m.type !== "image" && (
                          <span className="flex items-center gap-0.5">
                            <Clock className="w-2.5 h-2.5" />
                            {formatDuration(m.duration)}
                          </span>
                        )}
                        <span>{m.size}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition">
                    {onAddToTimeline && (
                      <button
                        type="button"
                        draggable={false}
                        onPointerDown={(e) => e.stopPropagation()}
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          onAddToTimeline(m);
                        }}
                        className="p-1 rounded hover:bg-indigo-600 hover:text-white text-slate-400 transition cursor-pointer"
                        title="Add to Timeline (+)"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      draggable={false}
                      onPointerDown={(e) => e.stopPropagation()}
                      onMouseDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        onDeleteMedia(m.id);
                      }}
                      className="p-1 rounded hover:text-red-400 text-slate-500 transition cursor-pointer"
                      title="Remove asset"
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
    </div>
  );
}
