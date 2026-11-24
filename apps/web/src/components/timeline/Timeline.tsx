import { useState, useRef, useCallback, useEffect } from "react";
import {
  Play,
  Pause,
  Scissors,
  Trash2,
  Volume2,
  VolumeX,
  Eye,
  EyeOff,
  Lock,
  Unlock,
  Plus,
  ZoomIn,
  ZoomOut,
  Layers,
  Film,
  Copy,
  ArrowLeftToLine,
  SlidersHorizontal,
  RotateCcw,
  RotateCw,
} from "lucide-react";
import type { TimelineClip } from "@/types/editor";
import { AudioWaveformCanvas } from "./AudioWaveformCanvas";
import { getGlobalDraggedMedia, clearGlobalDraggedMedia } from "@/lib/drag-store";

export interface TimelineTrack {
  id: string;
  name: string;
  type: "video" | "audio";
  muted?: boolean;
  locked?: boolean;
  hidden?: boolean;
}

interface TimelineProps {
  clips: TimelineClip[];
  selectedClipId: string | null;
  onSelectClip: (id: string) => void;
  currentTime: number;
  onSeek: (time: number) => void;
  totalDuration: number;
  onSplitClip: () => void;
  onDeleteClip: () => void;
  onRippleDelete?: () => void;
  onDuplicateClip?: () => void;
  isPlaying?: boolean;
  setIsPlaying?: (p: boolean | ((prev: boolean) => boolean)) => void;
  onAddBlock?: (trackType: "visual" | "audio", trackId?: string) => void;
  onAddAIRegion?: () => void;
  onUpdateClip?: (id: string, updates: Partial<TimelineClip>) => void;
  onAddMediaClipAt?: (media: any, trackId: string, time: number) => void;
  onDropFiles?: (files: FileList | null) => void;
  selectedClipIds?: string[];
  onToggleSelectClip?: (id: string, isMulti: boolean) => void;
  onUndo?: () => void;
  onRedo?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
}

export function Timeline({
  clips,
  selectedClipId,
  selectedClipIds = [],
  onSelectClip,
  onToggleSelectClip,
  currentTime,
  onSeek,
  totalDuration,
  onSplitClip,
  onDeleteClip,
  onRippleDelete,
  onDuplicateClip,
  isPlaying = false,
  setIsPlaying,
  onAddBlock,
  onAddAIRegion,
  onUpdateClip,
  onAddMediaClipAt,
  onDropFiles,
  onUndo,
  onRedo,
  canUndo = false,
  canRedo = false,
}: TimelineProps) {
  // Zoom scale: pixels per second (default 40px/s)
  const [pixelsPerSecond, setPixelsPerSecond] = useState(40);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [activeDragClipId, setActiveDragClipId] = useState<string | null>(null);
  const [hoverDropTrackId, setHoverDropTrackId] = useState<string | null>(null);

  // Standard NLE Tracks: V2, V1, A1, A2
  const [tracks, setTracks] = useState<TimelineTrack[]>([
    { id: "v2", name: "V2", type: "video" },
    { id: "v1", name: "V1", type: "video" },
    { id: "a1", name: "A1", type: "audio" },
    { id: "a2", name: "A2", type: "audio" },
  ]);

  const tracksScrollRef = useRef<HTMLDivElement | null>(null);

  const HEADER_WIDTH = 135;
  const VIDEO_LANE_HEIGHT = 58;
  const AUDIO_LANE_HEIGHT = 42;

  const formatSMPTE = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    const ms = Math.floor((seconds % 1) * 100);
    return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}.${ms
      .toString()
      .padStart(2, "0")}`;
  };

  // Convert mouse X to timeline time
  const getTimeFromPointer = useCallback(
    (clientX: number) => {
      if (!tracksScrollRef.current) return 0;
      const rect = tracksScrollRef.current.getBoundingClientRect();
      const scrollLeft = tracksScrollRef.current.scrollLeft;
      const offsetX = clientX - rect.left + scrollLeft;
      const safeDuration = Number.isFinite(totalDuration) && totalDuration > 0 ? totalDuration : 60;
      const safePps = Number.isFinite(pixelsPerSecond) && pixelsPerSecond > 0 ? pixelsPerSecond : 40;
      const time = Math.max(0, Math.min(safeDuration, offsetX / safePps));
      return Number.isFinite(time) ? Number(time.toFixed(2)) : 0;
    },
    [pixelsPerSecond, totalDuration]
  );

  const parseDropItem = useCallback((e: React.DragEvent) => {
    // 1. Direct active drag memory pointer (100% reliable across WebKit/Tauri/Safari drag & drop)
    const globalMedia = getGlobalDraggedMedia();
    if (globalMedia) {
      clearGlobalDraggedMedia();
      return globalMedia;
    }
    if (typeof window !== "undefined" && (window as any).__ACTIVE_DRAG_MEDIA__) {
      const item = (window as any).__ACTIVE_DRAG_MEDIA__;
      (window as any).__ACTIVE_DRAG_MEDIA__ = null;
      return item;
    }
    // 2. Fallback to HTML5 dataTransfer keys
    const keys = ["media-item", "application/json", "text/plain", "text"];
    for (const k of keys) {
      try {
        const val = e.dataTransfer.getData(k);
        if (val) {
          const parsed = JSON.parse(val);
          if (parsed && typeof parsed === "object") return parsed;
        }
      } catch {}
    }
    return null;
  }, []);

  // Playhead scrub handler
  const handleRulerPointerDown = (e: React.PointerEvent) => {
    e.preventDefault();
    setIsScrubbing(true);
    onSeek(getTimeFromPointer(e.clientX));

    const onPointerMove = (ev: PointerEvent) => {
      onSeek(getTimeFromPointer(ev.clientX));
    };

    const onPointerUp = () => {
      setIsScrubbing(false);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
  };

  const lanesContainerRef = useRef<HTMLDivElement | null>(null);

  // Mathematically determine which track lane pointer is over
  const getTrackFromPointerY = useCallback(
    (clientY: number, fallbackType?: string) => {
      if (!lanesContainerRef.current) {
        return fallbackType === "audio" ? "a1" : "v1";
      }
      const containerRect = lanesContainerRef.current.getBoundingClientRect();
      const relativeY = clientY - containerRect.top;

      let accumulatedY = 0;
      for (const track of tracks) {
        const laneHeight = track.type === "video" ? VIDEO_LANE_HEIGHT : AUDIO_LANE_HEIGHT;
        if (relativeY >= accumulatedY && relativeY < accumulatedY + laneHeight) {
          return track.id;
        }
        accumulatedY += laneHeight;
      }
      return fallbackType === "audio" ? "a1" : "v1";
    },
    [tracks]
  );

  // Expose time calculation helper for pointer-based drag from other panels
  useEffect(() => {
    if (typeof window !== "undefined") {
      (window as any).__TIMELINE_TIME_FROM_X__ = getTimeFromPointer;
    }
    return () => {
      if (typeof window !== "undefined") {
        delete (window as any).__TIMELINE_TIME_FROM_X__;
      }
    };
  }, [getTimeFromPointer]);
  useEffect(() => {
    if (!selectedClipId || !tracksScrollRef.current) return;
    const clip = clips.find((c) => c.id === selectedClipId);
    if (!clip) return;
    const clipLeft = clip.start * pixelsPerSecond;
    const clipRight = (clip.start + clip.duration) * pixelsPerSecond;
    const container = tracksScrollRef.current;
    const viewLeft = container.scrollLeft;
    const viewRight = viewLeft + container.clientWidth;

    if (clipLeft < viewLeft || clipRight > viewRight) {
      container.scrollTo({
        left: Math.max(0, clipLeft - 60),
        behavior: "smooth",
      });
    }
  }, [selectedClipId, pixelsPerSecond, clips]);

  // Free Clip Drag (Move horizontal start position AND shift across tracks)
  const handleClipDragStart = (e: React.PointerEvent, clip: TimelineClip) => {
    e.stopPropagation();
    e.preventDefault();
    const isMulti = e.metaKey || e.ctrlKey;
    if (onToggleSelectClip) {
      onToggleSelectClip(clip.id, isMulti);
    } else {
      onSelectClip(clip.id);
    }
    setActiveDragClipId(clip.id);

    const startX = e.clientX;
    const initialStart = clip.start;
    const clipType = clip.type === "audio" ? "audio" : "video";
    let rafId: number | null = null;
    let pendingUpdates: { start: number; trackId?: string } | null = null;

    const onPointerMove = (ev: PointerEvent) => {
      const deltaX = ev.clientX - startX;
      const deltaSec = deltaX / pixelsPerSecond;
      const nextStart = Math.max(0, Number((initialStart + deltaSec).toFixed(2)));

      // Mathematically detect which track lane the pointer is hovering over
      let targetTrackId: string | null = null;
      if (lanesContainerRef.current) {
        const containerRect = lanesContainerRef.current.getBoundingClientRect();
        const relativeY = ev.clientY - containerRect.top;

        let accumulatedY = 0;
        for (const track of tracks) {
          const laneHeight = track.type === "video" ? VIDEO_LANE_HEIGHT : AUDIO_LANE_HEIGHT;
          if (relativeY >= accumulatedY - 10 && relativeY <= accumulatedY + laneHeight + 10) {
            if (track.type === clipType) {
              targetTrackId = track.id;
              break;
            }
          }
          accumulatedY += laneHeight;
        }
      }

      setHoverDropTrackId(targetTrackId);
      pendingUpdates = {
        start: nextStart,
        ...(targetTrackId ? { trackId: targetTrackId } : {}),
      };

      if (!rafId) {
        rafId = requestAnimationFrame(() => {
          if (pendingUpdates) {
            onUpdateClip?.(clip.id, pendingUpdates);
          }
          rafId = null;
        });
      }
    };

    const onPointerUp = () => {
      if (rafId) cancelAnimationFrame(rafId);
      if (pendingUpdates) {
        onUpdateClip?.(clip.id, pendingUpdates);
      }
      setActiveDragClipId(null);
      setHoverDropTrackId(null);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
  };

  // Clip Trim Handler (drag left or right handle)
  const handleTrimStart = (
    e: React.PointerEvent,
    clip: TimelineClip,
    edge: "left" | "right"
  ) => {
    e.stopPropagation();
    e.preventDefault();
    onSelectClip(clip.id);

    const startX = e.clientX;
    const initialStart = clip.start;
    const initialDuration = clip.duration;

    const onPointerMove = (ev: PointerEvent) => {
      const deltaX = ev.clientX - startX;
      const deltaSec = deltaX / pixelsPerSecond;

      if (edge === "left") {
        const newStart = Math.max(0, Math.min(initialStart + initialDuration - 0.5, initialStart + deltaSec));
        const newDuration = Math.max(0.5, initialDuration - (newStart - initialStart));
        onUpdateClip?.(clip.id, {
          start: Number(newStart.toFixed(2)),
          duration: Number(newDuration.toFixed(2)),
        });
      } else {
        const newDuration = Math.max(0.5, initialDuration + deltaSec);
        onUpdateClip?.(clip.id, {
          duration: Number(newDuration.toFixed(2)),
        });
      }
    };

    const onPointerUp = () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
  };

  // Add Dynamic Track (creates V2, V3 etc. above V1, or A2, A3 below A1)
  const handleAddTrack = (type: "video" | "audio") => {
    if (type === "video") {
      const videoTracks = tracks.filter((t) => t.type === "video");
      const nextIdx = videoTracks.length + 1;
      const newTrack: TimelineTrack = {
        id: `v${nextIdx}`,
        name: `V${nextIdx}`,
        type: "video",
      };
      setTracks((prev) => {
        const video = prev.filter((t) => t.type === "video");
        const audio = prev.filter((t) => t.type === "audio");
        return [newTrack, ...video, ...audio];
      });
    } else {
      const audioTracks = tracks.filter((t) => t.type === "audio");
      const nextIdx = audioTracks.length + 1;
      const newTrack: TimelineTrack = {
        id: `a${nextIdx}`,
        name: `A${nextIdx}`,
        type: "audio",
      };
      setTracks((prev) => {
        const video = prev.filter((t) => t.type === "video");
        const audio = prev.filter((t) => t.type === "audio");
        return [...video, ...audio, newTrack];
      });
    }
  };

  // Remove Dynamic Track
  const handleRemoveTrack = (trackId: string) => {
    const trackToRemove = tracks.find((t) => t.id === trackId);
    if (!trackToRemove) return;

    const sameTypeTracks = tracks.filter((t) => t.type === trackToRemove.type);
    if (sameTypeTracks.length <= 1) {
      // Keep at least one visual and one audio track
      return;
    }

    const fallbackTrack = sameTypeTracks.find((t) => t.id !== trackId) || sameTypeTracks[0];

    // Reassign clips on this track to fallback track
    clips
      .filter((c) => c.trackId === trackId)
      .forEach((c) => onUpdateClip?.(c.id, { trackId: fallbackTrack.id }));

    setTracks((prev) => prev.filter((t) => t.id !== trackId));
  };

  // Toggle Track Mute/Lock
  const toggleTrackProperty = (trackId: string, prop: "muted" | "locked" | "hidden") => {
    setTracks((prev) =>
      prev.map((t) => (t.id === trackId ? { ...t, [prop]: !t[prop] } : t))
    );
  };

  // Zoom Fit
  const handleFit = () => {
    if (!tracksScrollRef.current) return;
    const availableWidth = tracksScrollRef.current.clientWidth - 40;
    const idealScale = Math.max(15, Math.min(100, availableWidth / Math.max(10, totalDuration)));
    setPixelsPerSecond(Number(idealScale.toFixed(1)));
  };

  // Timeline width
  const timelineContentWidth = Math.max(1000, totalDuration * pixelsPerSecond + 300);

  // Ruler ticks
  const rulerStep = pixelsPerSecond < 25 ? 5 : pixelsPerSecond < 50 ? 2 : 1;
  const numMarkers = Math.ceil(totalDuration / rulerStep);

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
      }}
      onDrop={(e) => {
        e.preventDefault();
        setHoverDropTrackId(null);
        const item = parseDropItem(e);
        if (item) {
          const dropTime = getTimeFromPointer(e.clientX);
          const targetTrack = getTrackFromPointerY(e.clientY, item.type);
          onAddMediaClipAt?.(item, targetTrack, dropTime);
          return;
        }
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          onDropFiles?.(e.dataTransfer.files);
        }
      }}
      className="w-full h-full bg-[#0a0b10] flex flex-col z-20 select-none font-sans overflow-hidden text-slate-300"
    >
      {/* 1. TOP TRANSPORT & RAZOR CUT BAR */}
      <div className="h-10 border-b border-[#181a24] bg-[#0c0d14] px-2.5 flex items-center justify-between gap-2 text-xs shrink-0 overflow-x-auto no-scrollbar select-none">
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Play/Pause */}
          <button
            onClick={() => setIsPlaying?.((prev) => !prev)}
            className="w-7 h-7 rounded-full bg-white text-black flex items-center justify-center hover:bg-slate-200 transition cursor-pointer shadow-xs shrink-0 active:scale-95"
            title={isPlaying ? "Pause (Space)" : "Play (Space)"}
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current ml-0.5" />}
          </button>

          {/* Timecode */}
          <div className="flex items-center gap-1 font-mono text-[11px] font-semibold text-slate-200 px-2 py-0.5 rounded bg-black/40 border border-white/[0.06] shrink-0">
            <span className="text-[#f0b75e]">{formatSMPTE(currentTime)}</span>
            <span className="text-slate-600">/</span>
            <span className="text-slate-500 text-[10px]">{formatSMPTE(totalDuration)}</span>
          </div>

          <div className="h-3.5 w-px bg-white/10 mx-0.5 shrink-0" />

          {/* Scoped Region Button */}
          {onAddAIRegion && (
            <button
              type="button"
              onClick={() => onAddAIRegion?.()}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#161824] hover:bg-[#1f2233] border border-[#25283d] text-slate-300 hover:text-white transition cursor-pointer font-medium text-[11px] shrink-0 whitespace-nowrap"
              title="Add Scoped Adjustment Region at Playhead"
            >
              <SlidersHorizontal className="w-3 h-3 text-slate-400 shrink-0" />
              <span className="hidden sm:inline">+ Region</span>
            </button>
          )}

          {/* Razor Split Button */}
          <button
            onClick={onSplitClip}
            disabled={!selectedClipId}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#161824] hover:bg-[#1e2234] border border-[#25293d] text-slate-300 hover:text-white transition disabled:opacity-30 cursor-pointer font-medium text-[11px] shrink-0 whitespace-nowrap"
            title="Split Clip at Playhead (S or K)"
          >
            <Scissors className="w-3 h-3 text-[#f0b75e] shrink-0" />
            <span>Split<span className="hidden md:inline">&nbsp;Scene</span></span>
          </button>

          {/* Ripple Delete Button */}
          {onRippleDelete && (
            <button
              onClick={onRippleDelete}
              disabled={!selectedClipId}
              className="flex items-center gap-1 px-2 py-1 rounded-md bg-[#161824] hover:bg-amber-950/40 text-slate-400 hover:text-amber-400 border border-[#25293d] hover:border-amber-500/30 transition disabled:opacity-30 cursor-pointer text-[11px] shrink-0 whitespace-nowrap"
              title="Ripple Delete: delete and close gap (Shift+Backspace)"
            >
              <ArrowLeftToLine className="w-3 h-3 text-amber-400 shrink-0" />
              <span className="hidden lg:inline">Ripple</span>
            </button>
          )}

          {/* Duplicate Clip Button */}
          {onDuplicateClip && (
            <button
              onClick={onDuplicateClip}
              disabled={!selectedClipId}
              className="p-1.5 rounded-md hover:bg-white/[0.08] text-slate-400 hover:text-white border border-[#25293d] transition disabled:opacity-30 cursor-pointer shrink-0"
              title="Duplicate Clip (Cmd/Ctrl+D)"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
          )}

          {/* Delete Button */}
          <button
            onClick={onDeleteClip}
            disabled={!selectedClipId}
            className="p-1.5 rounded-md hover:bg-red-950/40 hover:text-red-400 text-slate-500 border border-transparent hover:border-red-500/30 transition disabled:opacity-30 cursor-pointer shrink-0"
            title="Delete Selected Clip (Backspace)"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>

          <div className="h-4 w-px bg-white/10 mx-0.5 shrink-0" />

          {/* Undo / Redo Buttons */}
          {onUndo && (
            <button
              onClick={onUndo}
              disabled={!canUndo}
              className="p-1.5 rounded-md hover:bg-white/[0.08] text-slate-300 hover:text-white border border-[#25293d] transition disabled:opacity-30 cursor-pointer active:scale-95 shrink-0"
              title="Undo (⌘Z / Ctrl+Z)"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}

          {/* Redo Button */}
          {onRedo && (
            <button
              onClick={onRedo}
              disabled={!canRedo}
              className="p-1.5 rounded-md hover:bg-white/[0.08] text-slate-300 hover:text-white border border-[#25293d] transition disabled:opacity-30 cursor-pointer active:scale-95 shrink-0"
              title="Redo (⇧⌘Z / Ctrl+Y)"
            >
              <RotateCw className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Right: Add Layer Dropdown + Track Setup */}
        <div className="flex items-center gap-1.5 shrink-0 ml-auto">
          <button
            onClick={() => handleAddTrack("video")}
            className="flex items-center gap-1 px-2 py-1 rounded-md bg-[#161824] hover:bg-[#202538] border border-[#25293d] text-[10px] text-slate-300 hover:text-white transition cursor-pointer font-medium shrink-0 whitespace-nowrap"
            title="Add Video Overlay Track"
          >
            <Plus className="w-3 h-3 text-indigo-400 shrink-0" />
            <span>+ Track (V)</span>
          </button>
          <button
            onClick={() => handleAddTrack("audio")}
            className="flex items-center gap-1 px-2 py-1 rounded-md bg-[#161824] hover:bg-[#202538] border border-[#25293d] text-[10px] text-slate-300 hover:text-white transition cursor-pointer font-medium shrink-0 whitespace-nowrap"
            title="Add Audio Track"
          >
            <Plus className="w-3 h-3 text-emerald-400 shrink-0" />
            <span>+ Track (A)</span>
          </button>
        </div>
      </div>

      {/* 2. MULTITRACK LANES VIEWPORT */}
      <div className="flex-1 flex min-h-0 relative overflow-hidden">
        {/* Left Fixed Multitrack Headers Column */}
        <div
          style={{ width: `${HEADER_WIDTH}px` }}
          className="h-full shrink-0 border-r border-[#1a1c26] bg-[#0c0d14] flex flex-col z-20 overflow-y-auto"
        >
          {/* Header Spacer for Ruler */}
          <div className="h-6 border-b border-[#181a24] bg-[#08090e] px-2.5 flex items-center justify-between text-[9px] font-mono text-slate-500">
            <span>TRACKS</span>
            <Layers className="w-3 h-3" />
          </div>

          {/* Render Each Track Header in Stack */}
          {tracks.map((track) => {
            const isVideo = track.type === "video";
            const height = isVideo ? VIDEO_LANE_HEIGHT : AUDIO_LANE_HEIGHT;

            return (
              <div
                key={track.id}
                style={{ height: `${height}px` }}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  e.dataTransfer.dropEffect = "copy";
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  const item = parseDropItem(e);
                  if (item) {
                    onAddMediaClipAt?.(item, track.id, currentTime);
                    return;
                  }
                  if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                    onDropFiles?.(e.dataTransfer.files);
                  }
                }}
                className="border-b border-[#181a24] px-2 py-1.5 flex flex-col justify-between transition select-none bg-[#0e1017] hover:bg-[#12141e]"
              >
                {/* Track ID badge + Name */}
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 truncate">
                    <span
                      className={`px-1 rounded text-[9px] font-mono font-bold flex items-center gap-0.5 ${
                        isVideo
                          ? "bg-indigo-600/30 text-indigo-300 border border-indigo-500/30"
                          : "bg-emerald-600/30 text-emerald-300 border border-emerald-500/30"
                      }`}
                    >
                      {track.id.toUpperCase()}
                    </span>
                    <span className="text-[11px] font-medium text-slate-200 truncate">
                      {track.name}
                    </span>
                  </div>

                  {/* Action buttons (Add Block & Delete Track) */}
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => onAddBlock?.(isVideo ? "visual" : "audio", track.id)}
                      className="p-1 rounded hover:bg-white/10 text-slate-400 hover:text-white transition cursor-pointer"
                      title={`Add block to ${track.name}`}
                    >
                      <Plus className="w-3 h-3" />
                    </button>

                    {/* Delete Track (shown when more than 1 track of this type exists) */}
                    {tracks.filter((t) => t.type === track.type).length > 1 && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleRemoveTrack(track.id);
                        }}
                        className="p-1 rounded hover:bg-red-500/20 text-slate-400 hover:text-red-400 transition cursor-pointer"
                        title={`Delete track ${track.name}`}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Track controls (Lock, Mute, Visibility) */}
                <div className="flex items-center gap-2 text-slate-500 text-[10px]">
                  <button
                    onClick={() => toggleTrackProperty(track.id, "locked")}
                    className="hover:text-white transition"
                    title="Lock track"
                  >
                    {track.locked ? <Lock className="w-3 h-3 text-amber-400" /> : <Unlock className="w-3 h-3" />}
                  </button>

                  {isVideo ? (
                    <button
                      onClick={() => toggleTrackProperty(track.id, "hidden")}
                      className="hover:text-white transition"
                      title="Toggle track visibility"
                    >
                      {track.hidden ? <EyeOff className="w-3 h-3 text-red-400" /> : <Eye className="w-3 h-3" />}
                    </button>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => toggleTrackProperty(track.id, "solo" as any)}
                        className={`text-[9px] font-mono font-bold px-1 py-0.5 rounded transition ${
                          (track as any).solo
                            ? "bg-amber-500 text-black shadow-xs shadow-amber-500/50"
                            : "text-slate-500 hover:text-white"
                        }`}
                        title="Solo track audio"
                      >
                        S
                      </button>
                      <button
                        onClick={() => toggleTrackProperty(track.id, "muted")}
                        className="hover:text-white transition"
                        title="Mute track audio"
                      >
                        {track.muted ? <VolumeX className="w-3 h-3 text-red-400" /> : <Volume2 className="w-3 h-3" />}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Right Scrollable Multitrack Canvas */}
        <div
          ref={tracksScrollRef}
          data-timeline-canvas="true"
          onDragOver={(e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = "copy";
          }}
          onDrop={(e) => {
            e.preventDefault();
            setHoverDropTrackId(null);
            const item = parseDropItem(e);
            if (item) {
              const dropTime = getTimeFromPointer(e.clientX);
              const targetTrack = getTrackFromPointerY(e.clientY, item.type);
              onAddMediaClipAt?.(item, targetTrack, dropTime);
              return;
            }
            if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
              onDropFiles?.(e.dataTransfer.files);
            }
          }}
          className="flex-1 h-full overflow-x-auto overflow-y-auto relative bg-[#090a0f] scrollbar-thin"
        >
          <div style={{ width: `${timelineContentWidth}px` }} className="h-full relative flex flex-col">
            {/* TIME RULER (24px) */}
            <div
              onPointerDown={handleRulerPointerDown}
              className="h-6 border-b border-[#181a24] relative text-[10px] font-mono text-slate-500 cursor-pointer select-none bg-[#0a0c14] shrink-0"
            >
              {Array.from({ length: numMarkers }).map((_, idx) => {
                const sec = idx * rulerStep;
                const leftPos = sec * pixelsPerSecond;
                return (
                  <div
                    key={sec}
                    style={{ left: `${leftPos}px` }}
                    className="absolute top-1 transform -translate-x-1/2 flex flex-col items-center pointer-events-none"
                  >
                    <span>{sec}s</span>
                    <div className="w-1 h-1 rounded-full bg-slate-700 mt-0.5" />
                  </div>
                );
              })}
            </div>

            {/* FULL HEIGHT PLAYHEAD NEEDLE */}
            <div
              style={{
                left: `${currentTime * pixelsPerSecond}px`,
                transition: isScrubbing || isPlaying ? "none" : "left 80ms ease-out",
              }}
              className="absolute top-0 bottom-0 z-40 pointer-events-none flex flex-col items-center"
            >
              <div className="w-3 h-3 rounded-full bg-white border border-[#090a0f] shadow-[0_0_8px_rgba(255,255,255,0.9)] -mt-0.5" />
              <div className="w-[1.5px] flex-1 bg-white shadow-[0_0_6px_rgba(255,255,255,0.6)]" />
            </div>

            {/* TRACK LANES */}
            <div
              ref={lanesContainerRef}
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = "copy";
              }}
              onDrop={(e) => {
                e.preventDefault();
                setHoverDropTrackId(null);
                const item = parseDropItem(e);
                if (item) {
                  const dropTime = getTimeFromPointer(e.clientX);
                  const targetTrack = getTrackFromPointerY(e.clientY, item.type);
                  onAddMediaClipAt?.(item, targetTrack, dropTime);
                  return;
                }
                if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                  onDropFiles?.(e.dataTransfer.files);
                }
              }}
              className="flex flex-col relative w-full"
            >
            {tracks.map((track) => {
              const isVideo = track.type === "video";
              const laneHeight = isVideo ? VIDEO_LANE_HEIGHT : AUDIO_LANE_HEIGHT;
              // Filter clips mapped to this track (or fallback to v1 for video, a1 for audio)
              const trackClips = clips.filter((c) => {
                if (c.trackId) return c.trackId === track.id;
                return isVideo ? track.id === "v1" : track.id === "a1";
              });

              return (
                <div
                  key={track.id}
                  data-track-lane-id={track.id}
                  data-track-lane-type={track.type}
                  onPointerDown={(e) => {
                    if (e.target === e.currentTarget) {
                      onSelectClip("");
                    }
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    e.dataTransfer.dropEffect = "copy";
                    setHoverDropTrackId(track.id);
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                      setHoverDropTrackId(null);
                    }
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setHoverDropTrackId(null);
                    const item = parseDropItem(e);
                    if (item) {
                      const dropTime = getTimeFromPointer(e.clientX);
                      onAddMediaClipAt?.(item, track.id, dropTime);
                      return;
                    }
                    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                      onDropFiles?.(e.dataTransfer.files);
                    }
                  }}
                  style={{ height: `${laneHeight}px` }}
                  className={`border-b border-[#161824] relative flex items-center transition-colors ${
                    hoverDropTrackId === track.id
                      ? "bg-indigo-950/40 ring-1 ring-indigo-500/80"
                      : isVideo
                      ? "bg-[#0c0d16]/30"
                      : "bg-[#090e10]/30"
                  }`}
                >
                  {trackClips.map((clip) => {
                    const isSelected = selectedClipIds.length > 0 ? selectedClipIds.includes(clip.id) : selectedClipId === clip.id;
                    const clipLeft = clip.start * pixelsPerSecond;
                    const clipWidth = Math.max(30, clip.duration * pixelsPerSecond);
                    const isDragging = activeDragClipId === clip.id;
                    const isRegion = clip.name?.toLowerCase().includes("region") || (clip.trackId === "v2" && !clip.url);

                    return (
                      <div
                        key={clip.id}
                        onPointerDown={(e) => handleClipDragStart(e, clip)}
                        onDragOver={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          e.dataTransfer.dropEffect = "copy";
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          const item = parseDropItem(e);
                          if (item) {
                            const dropTime = getTimeFromPointer(e.clientX);
                            onAddMediaClipAt?.(item, track.id, dropTime);
                            return;
                          }
                          if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                            onDropFiles?.(e.dataTransfer.files);
                          }
                        }}
                        style={{
                          left: `${clipLeft}px`,
                          width: `${clipWidth}px`,
                          height: `${laneHeight - 8}px`,
                        }}
                        className={`absolute rounded-md overflow-hidden border cursor-grab active:cursor-grabbing transition-all duration-150 flex items-center group select-none ${
                          isDragging ? "opacity-90 shadow-2xl scale-[1.01]" : ""
                        } ${
                          isSelected
                            ? isRegion
                              ? "border-slate-300 ring-1 ring-slate-300/80 shadow-md bg-[#181b28] z-30"
                              : isVideo
                              ? "border-indigo-400 ring-1 ring-indigo-400/80 shadow-md bg-[#161829] z-30"
                              : "border-emerald-400 ring-1 ring-emerald-400/80 shadow-md bg-emerald-950/40 z-30"
                            : isRegion
                            ? "border-[#272b3d] hover:border-[#383e58] bg-[#141624] z-10"
                            : isVideo
                            ? "border-[#1e2236] hover:border-[#313754] bg-[#12141f] z-10"
                            : "border-[#1a2923] hover:border-[#274035] bg-[#0c1612] z-10"
                        }`}
                      >
                        {/* Left Trim Handle */}
                        <div
                          onPointerDown={(e) => handleTrimStart(e, clip, "left")}
                          className="absolute left-0 top-0 bottom-0 w-3 z-20 cursor-ew-resize hover:bg-white/10 transition flex items-center justify-center opacity-0 group-hover:opacity-100"
                        >
                          <div className="w-0.5 h-3.5 bg-slate-400 rounded-full" />
                        </div>

                        {/* Rendering: Region Box vs Video Block vs Audio Waveform */}
                        {isRegion ? (
                          <div className="w-full h-full relative overflow-hidden pointer-events-none select-none bg-[#141624] flex items-center px-2.5 gap-2 border-t-2 border-slate-400/50">
                            <div className="w-4 h-4 rounded bg-[#1c2032] border border-white/10 flex items-center justify-center shrink-0">
                              <SlidersHorizontal className="w-2.5 h-2.5 text-slate-300" />
                            </div>
                            <div className="flex flex-col min-w-0">
                              <span className="text-[10px] font-medium text-slate-200 truncate">
                                {clip.name}
                              </span>
                              <span className="text-[7.5px] font-mono text-slate-400 tracking-wider uppercase">
                                REGION
                              </span>
                            </div>
                          </div>
                        ) : isVideo ? (
                          <div className="w-full h-full relative overflow-hidden pointer-events-none select-none bg-gradient-to-r from-indigo-950/50 via-[#131726] to-indigo-950/30 flex items-center px-2.5 gap-2 border-l-2 border-indigo-500/70">
                            <div className="w-4 h-4 rounded bg-indigo-600/30 border border-indigo-500/40 flex items-center justify-center shrink-0">
                              <Film className="w-2.5 h-2.5 text-indigo-300" />
                            </div>
                            <span className="text-[10px] font-mono font-medium text-slate-200 truncate">
                              {clip.name}
                            </span>
                          </div>
                        ) : (
                          /* Real Dynamic Waveform Canvas / Pro Audio Peak Display */
                          <div className="w-full h-full relative flex items-center px-2 pointer-events-none select-none bg-emerald-950/20 overflow-hidden">
                            <AudioWaveformCanvas
                              clip={clip}
                              width={clipWidth}
                              height={laneHeight - 8}
                              barColor={isSelected ? "#6ee7b7" : "#10b981"}
                            />
                            <span className="text-[9px] font-mono font-medium text-emerald-300 drop-shadow truncate z-10 pl-1">
                              {clip.name}
                            </span>
                          </div>
                        )}

                        {/* Clip Duration Pill at Bottom-Right */}
                        <span className="absolute bottom-1 right-2 px-1.5 py-0.5 rounded text-[8px] font-mono font-bold border z-10 bg-black/80 text-white border-white/10">
                          {clip.duration.toFixed(1)}s
                        </span>

                        {/* Right Trim Handle */}
                        <div
                          onPointerDown={(e) => handleTrimStart(e, clip, "right")}
                          className="absolute right-0 top-0 bottom-0 w-3 z-20 cursor-ew-resize hover:bg-white/10 transition flex items-center justify-center opacity-0 group-hover:opacity-100"
                        >
                          <div className="w-0.5 h-3.5 bg-slate-400 rounded-full" />
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })}
            </div>
          </div>
        </div>
      </div>

      {/* 3. TIMELINE FOOTER (Zoom Controls + Fit) */}
      <div className="h-7 border-t border-[#181a24] bg-[#0c0d14] px-3 flex items-center justify-between text-[10px] font-mono text-slate-400 shrink-0">
        <div className="flex items-center gap-2">
          <span>{tracks.length} tracks</span>
          <span>•</span>
          <span>{clips.length} clips</span>
          <span>•</span>
          <span>24 FPS</span>
        </div>

        {/* Right: Zoom Slider & Fit Button */}
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setPixelsPerSecond((s) => Math.max(15, s - 6))}
              className="p-0.5 hover:text-white transition"
              title="Zoom out"
            >
              <ZoomOut className="w-3 h-3" />
            </button>

            <input
              type="range"
              min="15"
              max="100"
              value={pixelsPerSecond}
              onChange={(e) => setPixelsPerSecond(Number(e.target.value))}
              className="w-20 h-1 bg-slate-700 rounded appearance-none cursor-pointer accent-indigo-500"
            />

            <button
              onClick={() => setPixelsPerSecond((s) => Math.min(100, s + 6))}
              className="p-0.5 hover:text-white transition"
              title="Zoom in"
            >
              <ZoomIn className="w-3 h-3" />
            </button>
          </div>

          <button
            onClick={handleFit}
            className="px-2 py-0.5 rounded bg-[#161824] hover:bg-[#202436] border border-[#25293d] text-slate-300 hover:text-white transition cursor-pointer text-[10px]"
            title="Fit timeline to view"
          >
            Fit
          </button>
        </div>
      </div>
    </div>
  );
}
