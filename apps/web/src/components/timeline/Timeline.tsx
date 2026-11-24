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
  Plus,
  ZoomIn,
  ZoomOut,
  Film,
  Copy,
  ArrowLeftToLine,
  RotateCcw,
  RotateCw,
  Camera,
  Maximize2,
  Magnet,
  ChevronDown,
  Sparkles,
  Subtitles,
  Palette,
  SkipBack,
  SkipForward,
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
  solo?: boolean;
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
  onToggleCollapseTimeline?: () => void;
  isTimelineCollapsed?: boolean;
}

const DEFAULT_TRACKS: TimelineTrack[] = [
  { id: "captions", name: "Captions", type: "video" },
  { id: "fx", name: "FX", type: "video" },
  { id: "grade", name: "Grade", type: "video" },
  { id: "v1", name: "Track 1", type: "video" },
  { id: "a1", name: "Audio 1", type: "audio" },
];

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
  onToggleCollapseTimeline,
}: TimelineProps) {
  // Zoom scale: pixels per second (default 45px/s)
  const [pixelsPerSecond, setPixelsPerSecond] = useState(45);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [activeDragClipId, setActiveDragClipId] = useState<string | null>(null);
  const [hoverDropTrackId, setHoverDropTrackId] = useState<string | null>(null);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [skimmerTime, setSkimmerTime] = useState<number | null>(null);

  // Semantic timeline tracks inspired by Image 1
  const [tracks, setTracks] = useState<TimelineTrack[]>(DEFAULT_TRACKS);

  const tracksScrollRef = useRef<HTMLDivElement | null>(null);
  const lanesContainerRef = useRef<HTMLDivElement | null>(null);

  const HEADER_WIDTH = 145;
  const VIDEO_LANE_HEIGHT = 56;
  const AUDIO_LANE_HEIGHT = 44;

  // Ultra-crisp high-precision timecode for ruler header (Image 1: 00:00:10.933)
  const formatHighPrecision = (sec: number) => {
    const safeSec = Math.max(0, sec);
    const totalSecs = Math.floor(safeSec);
    const hours = Math.floor(totalSecs / 3600);
    const mins = Math.floor((totalSecs % 3600) / 60);
    const secs = totalSecs % 60;
    const ms = Math.round((safeSec - totalSecs) * 1000);
    const actualSecs = ms >= 1000 ? secs + 1 : secs;
    const actualMs = ms >= 1000 ? 0 : ms;
    return `${hours.toString().padStart(2, "0")}:${mins.toString().padStart(2, "0")}:${actualSecs
      .toString()
      .padStart(2, "0")}.${actualMs.toString().padStart(3, "0")}`;
  };

  // Compact time elapsed for top bar (Image 1: 0:10 / 0:21)
  const formatElapsed = (sec: number) => {
    const safeSec = Math.max(0, sec);
    const mins = Math.floor(safeSec / 60);
    const secs = Math.floor(safeSec % 60);
    return `${mins}:${secs.toString().padStart(2, "0")}`;
  };

  // Convert mouse X position to timeline timestamp
  const getTimeFromPointer = useCallback(
    (clientX: number) => {
      if (!tracksScrollRef.current) return 0;
      const rect = tracksScrollRef.current.getBoundingClientRect();
      const scrollLeft = tracksScrollRef.current.scrollLeft;
      const offsetX = clientX - rect.left + scrollLeft;
      const safeDuration = Number.isFinite(totalDuration) && totalDuration > 0 ? totalDuration : 60;
      const safePps = Number.isFinite(pixelsPerSecond) && pixelsPerSecond > 0 ? pixelsPerSecond : 45;
      const time = Math.max(0, Math.min(safeDuration, offsetX / safePps));
      return Number.isFinite(time) ? Number(time.toFixed(3)) : 0;
    },
    [pixelsPerSecond, totalDuration]
  );

  const parseDropItem = useCallback((e: React.DragEvent) => {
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

  // Jump to previous clip boundary or step back
  const handleStepBack = () => {
    const boundaries = clips
      .flatMap((c) => [c.start, c.start + c.duration])
      .filter((t) => t < currentTime - 0.05)
      .sort((a, b) => b - a);

    if (boundaries.length > 0) {
      onSeek(Number(boundaries[0].toFixed(3)));
    } else {
      onSeek(Math.max(0, Number((currentTime - 1).toFixed(3))));
    }
  };

  // Jump to next clip boundary or step forward
  const handleStepForward = () => {
    const boundaries = clips
      .flatMap((c) => [c.start, c.start + c.duration])
      .filter((t) => t > currentTime + 0.05)
      .sort((a, b) => a - b);

    if (boundaries.length > 0) {
      onSeek(Math.min(totalDuration, Number(boundaries[0].toFixed(3))));
    } else {
      onSeek(Math.min(totalDuration, Number((currentTime + 1).toFixed(3))));
    }
  };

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

  // Detect which track lane pointer is hovering over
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

  // Expose time calculation helper for pointer-based drag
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

  // Keep selected clip in view when playhead moves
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

  // Clip Drag Handler (Move horizontal position + switch tracks)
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
      let nextStart = Math.max(0, Number((initialStart + deltaSec).toFixed(3)));

      // Snapping to boundaries
      if (snapEnabled) {
        const snapThreshold = 10 / pixelsPerSecond;
        for (const other of clips) {
          if (other.id === clip.id) continue;
          if (Math.abs(nextStart - (other.start + other.duration)) < snapThreshold) {
            nextStart = other.start + other.duration;
            break;
          }
          if (Math.abs(nextStart + clip.duration - other.start) < snapThreshold) {
            nextStart = other.start - clip.duration;
            break;
          }
        }
        if (Math.abs(nextStart - currentTime) < snapThreshold) {
          nextStart = currentTime;
        }
      }

      // Detect hover track lane
      let targetTrackId: string | null = null;
      if (lanesContainerRef.current) {
        const containerRect = lanesContainerRef.current.getBoundingClientRect();
        const relativeY = ev.clientY - containerRect.top;

        let accumulatedY = 0;
        for (const track of tracks) {
          const laneHeight = track.type === "video" ? VIDEO_LANE_HEIGHT : AUDIO_LANE_HEIGHT;
          if (relativeY >= accumulatedY - 8 && relativeY <= accumulatedY + laneHeight + 8) {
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

  // Clip Trim Handler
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

  // Zoom Fit
  const handleFit = () => {
    if (!tracksScrollRef.current) return;
    const availableWidth = tracksScrollRef.current.clientWidth - 40;
    const idealScale = Math.max(15, Math.min(100, availableWidth / Math.max(10, totalDuration)));
    setPixelsPerSecond(Number(idealScale.toFixed(1)));
  };

  // Toggle Track Property
  const toggleTrackProperty = (trackId: string, prop: "muted" | "locked" | "hidden") => {
    setTracks((prev) =>
      prev.map((t) => (t.id === trackId ? { ...t, [prop]: !t[prop] } : t))
    );
  };

  // Semantic Track Filtering
  const getClipsForTrack = (trackId: string) => {
    return clips.filter((c) => {
      if (trackId === "captions") {
        return c.trackId === "captions" || c.trackId === "subtitles" || c.type === "text" || !!c.textOverlay;
      }
      if (trackId === "fx") {
        return (
          c.trackId === "fx" ||
          c.trackId === "v2" ||
          c.trackId === "ai1" ||
          c.name?.toLowerCase().includes("region") ||
          (c.trackId !== "captions" && c.trackId !== "grade" && c.trackId !== "v1" && c.type !== "audio")
        );
      }
      if (trackId === "grade") {
        return c.trackId === "grade" || c.name?.toLowerCase().includes("grade");
      }
      if (trackId === "v1") {
        return c.trackId === "v1" || (!c.trackId && c.type !== "audio");
      }
      if (trackId === "a1") {
        return c.trackId === "a1" || c.trackId === "a2" || (!c.trackId && c.type === "audio") || c.type === "audio";
      }
      return c.trackId === trackId;
    });
  };

  // Timeline width
  const timelineContentWidth = Math.max(1200, totalDuration * pixelsPerSecond + 300);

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
      {/* 1. TOP TOOLBAR (Inspired by Image 1) */}
      <div className="h-10 border-b border-[#181a24] bg-[#0c0d14] px-3 flex items-center justify-between text-xs shrink-0 select-none">
        {/* Left Toolbar Controls (Undo, Redo, Elapsed/Total, In/Out, Jump, Magnet) */}
        <div className="flex items-center gap-1.5 shrink-0">
          {/* Undo */}
          {onUndo && (
            <button
              onClick={onUndo}
              disabled={!canUndo}
              className="p-1 rounded text-slate-400 hover:text-white hover:bg-white/[0.06] transition disabled:opacity-30 cursor-pointer active:scale-95"
              title="Undo (⌘Z)"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}

          {/* Redo */}
          {onRedo && (
            <button
              onClick={onRedo}
              disabled={!canRedo}
              className="p-1 rounded text-slate-400 hover:text-white hover:bg-white/[0.06] transition disabled:opacity-30 cursor-pointer active:scale-95"
              title="Redo (⇧⌘Z)"
            >
              <RotateCw className="w-3.5 h-3.5" />
            </button>
          )}

          {/* Elapsed / Total Indicator (0:10 / 0:21) */}
          <div className="flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-mono text-slate-300 bg-[#12141d] border border-white/[0.06] ml-1">
            <span>{formatElapsed(currentTime)}</span>
            <span className="text-slate-600">/</span>
            <span className="text-slate-500">{formatElapsed(totalDuration)}</span>
          </div>

          <div className="h-3.5 w-px bg-white/10 mx-1" />

          {/* In / Out Brackets */}
          <button
            type="button"
            className="px-1.5 py-0.5 rounded text-[11px] font-mono text-slate-400 hover:text-white hover:bg-white/[0.06] transition cursor-pointer"
            title="Mark In / Out Range"
          >
            [ ]
          </button>

          {/* Jump to Start */}
          <button
            type="button"
            onClick={() => onSeek(0)}
            className="p-1 rounded text-slate-400 hover:text-white hover:bg-white/[0.06] transition cursor-pointer"
            title="Jump to Start (Home)"
          >
            <span className="font-mono text-xs font-bold leading-none">|←</span>
          </button>

          {/* Jump to End */}
          <button
            type="button"
            onClick={() => onSeek(totalDuration)}
            className="p-1 rounded text-slate-400 hover:text-white hover:bg-white/[0.06] transition cursor-pointer"
            title="Jump to End (End)"
          >
            <span className="font-mono text-xs font-bold leading-none">→|</span>
          </button>

          {/* Snapping / Magnet Toggle Button (Active Pill as in Image 1) */}
          <button
            type="button"
            onClick={() => setSnapEnabled((p) => !p)}
            className={`p-1.5 rounded-full transition cursor-pointer ${
              snapEnabled
                ? "bg-white/15 text-white border border-white/20 shadow-xs"
                : "text-slate-500 hover:text-slate-300 hover:bg-white/[0.06]"
            }`}
            title={snapEnabled ? "Snapping Enabled (S)" : "Snapping Disabled (S)"}
          >
            <Magnet className="w-3.5 h-3.5" />
          </button>

          <div className="h-3.5 w-px bg-white/10 mx-1" />

          {/* Split Clip Button */}
          <button
            onClick={onSplitClip}
            disabled={!selectedClipId}
            className="flex items-center gap-1 px-2 py-1 rounded bg-[#151722] hover:bg-[#1e2232] border border-white/10 text-slate-300 hover:text-white transition disabled:opacity-30 cursor-pointer text-[11px]"
            title="Split Clip at Playhead"
          >
            <Scissors className="w-3 h-3 text-[#f0b75e]" />
            <span>Split</span>
          </button>

          {/* Ripple Delete Button */}
          {onRippleDelete && (
            <button
              onClick={onRippleDelete}
              disabled={!selectedClipId}
              className="flex items-center gap-1 px-2 py-1 rounded bg-[#151722] hover:bg-amber-950/40 border border-white/10 hover:border-amber-500/30 text-slate-400 hover:text-amber-400 transition disabled:opacity-30 cursor-pointer text-[11px]"
              title="Ripple Delete"
            >
              <ArrowLeftToLine className="w-3 h-3 text-amber-400" />
            </button>
          )}

          {/* Duplicate Clip Button */}
          {onDuplicateClip && (
            <button
              onClick={onDuplicateClip}
              disabled={!selectedClipId}
              className="p-1 rounded text-slate-400 hover:text-white hover:bg-white/[0.06] transition disabled:opacity-30 cursor-pointer"
              title="Duplicate Clip (⌘D)"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
          )}

          {/* Delete Button */}
          <button
            onClick={onDeleteClip}
            disabled={!selectedClipId}
            className="p-1 rounded text-slate-500 hover:text-red-400 hover:bg-red-950/40 transition disabled:opacity-30 cursor-pointer"
            title="Delete Selected Clip"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Center Transport Controls (Step Back, Play/Pause, Step Forward) */}
        <div className="flex items-center gap-2">
          {/* Step Back to Previous Cut */}
          <button
            onClick={handleStepBack}
            className="p-1.5 rounded-full hover:bg-white/[0.08] text-slate-300 hover:text-white transition cursor-pointer active:scale-95"
            title="Previous Cut (Up Arrow)"
          >
            <SkipBack className="w-3.5 h-3.5" />
          </button>

          {/* Play / Pause Button */}
          <button
            onClick={() => setIsPlaying?.((prev) => !prev)}
            className="w-7 h-7 rounded-full bg-white text-black flex items-center justify-center hover:bg-slate-200 transition cursor-pointer shadow-xs active:scale-95"
            title={isPlaying ? "Pause (Space)" : "Play (Space)"}
          >
            {isPlaying ? (
              <Pause className="w-3.5 h-3.5 fill-current" />
            ) : (
              <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
            )}
          </button>

          {/* Step Forward to Next Cut */}
          <button
            onClick={handleStepForward}
            className="p-1.5 rounded-full hover:bg-white/[0.08] text-slate-300 hover:text-white transition cursor-pointer active:scale-95"
            title="Next Cut (Down Arrow)"
          >
            <SkipForward className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Right Controls (Zoom Slider, Fit, Snapshot, Fullscreen, Hide timeline) */}
        <div className="flex items-center gap-2">
          {/* Zoom Out */}
          <button
            onClick={() => setPixelsPerSecond((s) => Math.max(15, s - 6))}
            className="p-1 rounded text-slate-400 hover:text-white transition cursor-pointer"
            title="Zoom out"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>

          {/* Zoom Slider */}
          <input
            type="range"
            min="15"
            max="120"
            value={pixelsPerSecond}
            onChange={(e) => setPixelsPerSecond(Number(e.target.value))}
            className="w-20 h-1 bg-[#25283a] rounded-full appearance-none cursor-pointer accent-indigo-400"
          />

          {/* Zoom In */}
          <button
            onClick={() => setPixelsPerSecond((s) => Math.min(120, s + 6))}
            className="p-1 rounded text-slate-400 hover:text-white transition cursor-pointer"
            title="Zoom in"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>

          {/* Fit Button */}
          <button
            onClick={handleFit}
            className="px-2 py-0.5 rounded text-[11px] font-medium bg-[#151722] hover:bg-[#1f2233] border border-white/10 text-slate-300 hover:text-white transition cursor-pointer"
            title="Fit timeline to window"
          >
            Fit
          </button>

          {/* Snapshot Camera Button */}
          <button
            onClick={() => {
              if (typeof window !== "undefined" && (window as any).__MCP_PREVIEW_FRAME__) {
                (window as any).__MCP_PREVIEW_FRAME__();
              }
            }}
            className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-white/[0.06] transition cursor-pointer"
            title="Capture Snapshot Frame"
          >
            <Camera className="w-3.5 h-3.5" />
          </button>

          {/* Fullscreen Button */}
          <button
            onClick={() => {
              if (!document.fullscreenElement) {
                document.documentElement.requestFullscreen?.().catch(() => {});
              } else {
                document.exitFullscreen?.().catch(() => {});
              }
            }}
            className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-white/[0.06] transition cursor-pointer"
            title="Toggle Fullscreen"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>

          {/* Hide Timeline Button (from Image 1) */}
          {onToggleCollapseTimeline && (
            <button
              onClick={onToggleCollapseTimeline}
              className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#151722] hover:bg-[#1e2232] border border-white/10 text-[11px] font-medium text-slate-300 hover:text-white transition cursor-pointer"
              title="Collapse Timeline"
            >
              <span>Hide timeline</span>
              <ChevronDown className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* 2. TIMELINE CONTENT (Left Track Headers + Right Scrollable Multitrack Canvas) */}
      <div className="flex-1 flex min-h-0 relative overflow-hidden">
        {/* Left Track Headers Column */}
        <div
          style={{ width: `${HEADER_WIDTH}px` }}
          className="h-full shrink-0 border-r border-[#181a24] bg-[#0c0d14] flex flex-col z-20 overflow-y-auto"
        >
          {/* Ruler Corner: Ultra-Crisp SMPTE / Millisecond Timecode (Image 1: 00:00:10.933) */}
          <div className="h-7 border-b border-[#181a24] bg-[#090a0f] px-3 flex items-center justify-start">
            <span className="font-mono text-xs font-semibold tracking-tight text-white/90">
              {formatHighPrecision(currentTime)}
            </span>
          </div>

          {/* Semantic Track Headers */}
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
                className="border-b border-[#181a24] px-3 py-1.5 flex items-center justify-between transition select-none bg-[#0c0d14] hover:bg-[#11131c]"
              >
                {/* Track Icon & Name */}
                <div className="flex items-center gap-2 min-w-0">
                  {track.id === "captions" ? (
                    <Subtitles className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  ) : track.id === "fx" ? (
                    <Sparkles className="w-3.5 h-3.5 text-purple-400 shrink-0" />
                  ) : track.id === "grade" ? (
                    <Palette className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  ) : track.id === "v1" ? (
                    <Film className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                  ) : (
                    <Volume2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  )}
                  <span className="text-xs font-medium text-slate-200 truncate">
                    {track.name}
                  </span>
                </div>

                {/* Track Controls: Mute (M) & Visibility Eye & Add */}
                <div className="flex items-center gap-1.5 text-slate-400">
                  {track.id === "fx" && onAddAIRegion && (
                    <button
                      type="button"
                      onClick={() => onAddAIRegion()}
                      className="p-1 rounded hover:bg-white/[0.08] text-purple-300 hover:text-white transition cursor-pointer"
                      title="Add AI Node / Scoped Region"
                    >
                      <Plus className="w-3 h-3 text-purple-400" />
                    </button>
                  )}
                  {onAddBlock && track.id !== "fx" && (
                    <button
                      type="button"
                      onClick={() => onAddBlock(isVideo ? "visual" : "audio", track.id)}
                      className="p-1 rounded hover:bg-white/[0.08] text-slate-400 hover:text-white transition cursor-pointer"
                      title={`Add block to ${track.name}`}
                    >
                      <Plus className="w-3 h-3 text-slate-400" />
                    </button>
                  )}
                  {track.type === "video" ? (
                    <>
                      {track.id !== "captions" && (
                        <button
                          type="button"
                          onClick={() => toggleTrackProperty(track.id, "muted")}
                          className={`w-5 h-5 rounded text-[10px] font-mono font-bold flex items-center justify-center transition cursor-pointer ${
                            track.muted ? "bg-red-500/20 text-red-400" : "hover:bg-white/[0.06] hover:text-white"
                          }`}
                          title="Mute Track"
                        >
                          M
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => toggleTrackProperty(track.id, "hidden")}
                        className="p-1 rounded hover:bg-white/[0.06] hover:text-white transition cursor-pointer"
                        title="Toggle Visibility"
                      >
                        {track.hidden ? (
                          <EyeOff className="w-3 h-3 text-red-400" />
                        ) : (
                          <Eye className="w-3 h-3" />
                        )}
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => toggleTrackProperty(track.id, "muted")}
                        className={`w-5 h-5 rounded text-[10px] font-mono font-bold flex items-center justify-center transition cursor-pointer ${
                          track.muted ? "bg-red-500/20 text-red-400" : "hover:bg-white/[0.06] hover:text-white"
                        }`}
                        title="Mute Audio Track"
                      >
                        M
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleTrackProperty(track.id, "hidden")}
                        className="p-1 rounded hover:bg-white/[0.06] hover:text-white transition cursor-pointer"
                        title="Toggle Audio Track"
                      >
                        {track.hidden ? (
                          <VolumeX className="w-3 h-3 text-red-400" />
                        ) : (
                          <Volume2 className="w-3 h-3" />
                        )}
                      </button>
                    </>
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
          onPointerMove={(e) => {
            const time = getTimeFromPointer(e.clientX);
            setSkimmerTime(time);
          }}
          onPointerLeave={() => setSkimmerTime(null)}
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
            {/* TIME RULER (28px) */}
            <div
              onPointerDown={handleRulerPointerDown}
              className="h-7 border-b border-[#181a24] relative text-[10px] font-mono text-slate-500 cursor-pointer select-none bg-[#090a0f] shrink-0"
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
                    <div className="w-px h-2 bg-slate-700 mt-0.5" />
                  </div>
                );
              })}
            </div>

            {/* HOVER SKIMMER GUIDE LINE */}
            {skimmerTime !== null && !isScrubbing && (
              <div
                style={{ left: `${skimmerTime * pixelsPerSecond}px` }}
                className="absolute top-0 bottom-0 w-px bg-sky-400/50 pointer-events-none z-30"
              />
            )}

            {/* FULL HEIGHT SOLID PLAYHEAD NEEDLE (Image 1 Style) */}
            <div
              style={{
                left: `${currentTime * pixelsPerSecond}px`,
                transition: isScrubbing || isPlaying ? "none" : "left 60ms ease-out",
              }}
              className="absolute top-0 bottom-0 z-40 pointer-events-none flex flex-col items-center"
            >
              {/* White Triangle Needle Cap */}
              <div className="w-0 h-0 border-l-[5px] border-l-transparent border-r-[5px] border-r-transparent border-t-[8px] border-t-white -mt-0.5 drop-shadow-md" />
              {/* Solid White Line Crossing All Tracks */}
              <div className="w-[1.5px] flex-1 bg-white shadow-[0_0_8px_rgba(255,255,255,0.8)]" />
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
                const trackClips = getClipsForTrack(track.id);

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
                    className={`border-b border-[#141622] relative flex items-center transition-colors ${
                      hoverDropTrackId === track.id
                        ? "bg-indigo-950/40 ring-1 ring-indigo-500/80"
                        : "bg-[#090a0f]"
                    }`}
                  >
                    {trackClips.map((clip) => {
                      const isSelected = selectedClipIds.length > 0 ? selectedClipIds.includes(clip.id) : selectedClipId === clip.id;
                      const clipLeft = clip.start * pixelsPerSecond;
                      const clipWidth = Math.max(32, clip.duration * pixelsPerSecond);
                      const isDragging = activeDragClipId === clip.id;

                      // Visual Block Categories (FX Node vs Color Grade vs Track 1 Video vs Audio)
                      const isFxTrack = track.id === "fx";
                      const isGradeTrack = track.id === "grade";
                      const isCaptionsTrack = track.id === "captions";
                      const isAiNode = isFxTrack && (clip.name?.toLowerCase().includes("node") || clip.name?.toLowerCase().includes("ai") || clip.name?.toLowerCase().includes("region") || !clip.url);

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
                            height: `${laneHeight - 10}px`,
                          }}
                          className={`absolute rounded-lg overflow-hidden border cursor-grab active:cursor-grabbing transition-all duration-150 flex items-center group select-none ${
                            isDragging ? "opacity-90 shadow-2xl scale-[1.01]" : ""
                          } ${
                            isSelected
                              ? isGradeTrack
                                ? "border-amber-400 ring-1 ring-amber-400/80 shadow-md bg-amber-950/80 z-30"
                                : isAiNode
                                ? "border-purple-300 ring-1 ring-purple-300/80 shadow-md bg-purple-900 z-30"
                                : isVideo
                                ? "border-indigo-400 ring-1 ring-indigo-400/80 shadow-md bg-[#161829] z-30"
                                : "border-emerald-400 ring-1 ring-emerald-400/80 shadow-md bg-emerald-950/40 z-30"
                              : isGradeTrack
                              ? "border-amber-500/40 hover:border-amber-400/70 bg-[#451a03]/90 z-10"
                              : isAiNode
                              ? "border-purple-500/50 hover:border-purple-400 bg-[#581c87] z-10"
                              : isCaptionsTrack
                              ? "border-sky-500/40 hover:border-sky-400/70 bg-[#0c2a40] z-10"
                              : isVideo
                              ? "border-white/[0.08] hover:border-white/[0.2] bg-[#12141f] z-10"
                              : "border-emerald-500/30 hover:border-emerald-400/60 bg-[#0c1612] z-10"
                          }`}
                        >
                          {/* Left Trim Handle */}
                          <div
                            onPointerDown={(e) => handleTrimStart(e, clip, "left")}
                            className="absolute left-0 top-0 bottom-0 w-2.5 z-20 cursor-ew-resize hover:bg-white/15 transition flex items-center justify-center opacity-0 group-hover:opacity-100"
                          >
                            <div className="w-0.5 h-3 bg-slate-300 rounded-full" />
                          </div>

                          {/* 1. FX Track: AI Graph Nodes (Vertical Purple Pill with 3 Connected Dots from Image 1) */}
                          {isAiNode ? (
                            <div className="w-full h-full flex items-center justify-between px-2 gap-1.5 bg-gradient-to-r from-purple-800 to-purple-900 pointer-events-none select-none text-white">
                              {/* 3-Dot Connected Node Graph Symbol (Image 1 FX Pill) */}
                              <div className="flex flex-col items-center justify-center shrink-0 w-3 h-3">
                                <div className="w-1 h-1 rounded-full bg-white mb-0.5" />
                                <div className="flex items-center gap-1">
                                  <div className="w-1 h-1 rounded-full bg-white" />
                                  <div className="w-1 h-1 rounded-full bg-white" />
                                </div>
                              </div>
                              <span className="text-[10px] font-medium truncate flex-1">
                                {clip.name}
                              </span>
                            </div>
                          ) : isGradeTrack ? (
                            /* 2. Grade Track: Color Grade Banner (Warm Amber/Bronze Pill from Image 1) */
                            <div className="w-full h-full flex items-center px-3 gap-2 bg-gradient-to-r from-[#78350f] via-[#92400e] to-[#78350f] pointer-events-none select-none text-amber-100 border-l-2 border-amber-400">
                              <Palette className="w-3 h-3 text-amber-300 shrink-0" />
                              <span className="text-[11px] font-medium tracking-wide">
                                Color grade
                              </span>
                              {clip.colorGrade?.presetName && (
                                <span className="text-[9px] font-mono text-amber-300/80 bg-black/40 px-1.5 py-0.5 rounded truncate">
                                  {clip.colorGrade.presetName}
                                </span>
                              )}
                            </div>
                          ) : isCaptionsTrack ? (
                            /* 3. Captions Track */
                            <div className="w-full h-full flex items-center px-2.5 gap-1.5 bg-[#0e273a] text-sky-200 pointer-events-none select-none">
                              <Subtitles className="w-3 h-3 text-sky-400 shrink-0" />
                              <span className="text-[10px] font-medium truncate">
                                {clip.textOverlay?.text || clip.name}
                              </span>
                            </div>
                          ) : isVideo ? (
                            /* 4. Primary Video Track (Track 1) with Film Thumbnail + Live Waveform + Cut Dots (Image 1) */
                            <div className="w-full h-full relative flex items-center overflow-hidden pointer-events-none select-none bg-[#10121c]">
                              {/* Thumbnail preview if available */}
                              {clip.thumbnailUrl ? (
                                <img
                                  src={clip.thumbnailUrl}
                                  alt={clip.name}
                                  draggable={false}
                                  className="absolute inset-0 w-full h-full object-cover opacity-60"
                                />
                              ) : (
                                <div className="absolute inset-0 bg-gradient-to-r from-indigo-950/60 to-slate-900/40" />
                              )}

                              {/* Title overlay */}
                              <div className="relative z-10 px-2.5 flex items-center gap-1.5 truncate">
                                <span className="text-[10px] font-mono font-medium text-white truncate drop-shadow">
                                  {clip.name}
                                </span>
                              </div>

                              {/* Bottom Audio Waveform Strip (from Image 1) */}
                              <div className="absolute bottom-0 inset-x-0 h-3.5 bg-black/50 overflow-hidden flex items-center px-1">
                                <div className="w-full h-full opacity-70 flex items-center gap-0.5">
                                  {Array.from({ length: 32 }).map((_, i) => (
                                    <span
                                      key={i}
                                      style={{ height: `${20 + ((i * 17) % 80)}%` }}
                                      className="w-0.5 bg-white/70 rounded-full shrink-0"
                                    />
                                  ))}
                                </div>
                              </div>

                              {/* White Edit Cut Points (Circular Dots from Image 1) */}
                              <div className="absolute left-1.5 top-1/2 -translate-y-1/2 w-2 h-2 rounded-full bg-white shadow-xs border border-black/40 z-10" />
                              <div className="absolute right-1.5 top-1/2 -translate-y-1/2 w-2 h-2 rounded-full bg-white shadow-xs border border-black/40 z-10" />
                            </div>
                          ) : (
                            /* 5. Audio Track */
                            <div className="w-full h-full relative flex items-center px-2 pointer-events-none select-none bg-emerald-950/20 overflow-hidden">
                              <AudioWaveformCanvas
                                clip={clip}
                                width={clipWidth}
                                height={laneHeight - 10}
                                barColor={isSelected ? "#6ee7b7" : "#10b981"}
                              />
                              <span className="text-[9px] font-mono font-medium text-emerald-300 drop-shadow truncate z-10 pl-1">
                                {clip.name}
                              </span>
                            </div>
                          )}

                          {/* Duration Pill at Bottom-Right */}
                          <span className="absolute bottom-1 right-2 px-1.5 py-0.5 rounded text-[8px] font-mono font-bold border z-10 bg-black/80 text-white/90 border-white/10 backdrop-blur-xs">
                            {clip.duration.toFixed(1)}s
                          </span>

                          {/* Right Trim Handle */}
                          <div
                            onPointerDown={(e) => handleTrimStart(e, clip, "right")}
                            className="absolute right-0 top-0 bottom-0 w-2.5 z-20 cursor-ew-resize hover:bg-white/15 transition flex items-center justify-center opacity-0 group-hover:opacity-100"
                          >
                            <div className="w-0.5 h-3 bg-slate-300 rounded-full" />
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
    </div>
  );
}
