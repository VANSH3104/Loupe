import { useState, useRef, useCallback, useEffect, memo } from "react";
import {
  Play,
  Pause,
  Scissors,
  Trash2,
  Volume2,
  VolumeX,
  Eye,
  EyeOff,
  ZoomIn,
  ZoomOut,
  Film,
  Copy,
  ArrowLeftToLine,
  ArrowRightToLine,
  RotateCcw,
  RotateCw,
  Camera,
  Magnet,
  SkipBack,
  SkipForward,
  Grid2x2,
  Palette,
  FastForward,
} from "lucide-react";
import type { TimelineClip } from "@/types/editor";
import { AudioWaveformCanvas } from "./AudioWaveformCanvas";
import { getGlobalDraggedMedia, clearGlobalDraggedMedia } from "@/lib/drag-store";
import { useVideoThumbnail } from "@/lib/video-thumbnails";
import {
  TooltipProvider,
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { toast } from "sonner";

export interface TimelineTrack {
  id: string;
  name: string;
  type: "video" | "audio";
  muted?: boolean;
  locked?: boolean;
  hidden?: boolean;
  solo?: boolean;
}

export interface TimelineProps {
  clips: TimelineClip[];
  selectedClipId: string | null;
  onSelectClip: (id: string) => void;
  currentTime: number;
  onSeek: (time: number) => void;
  totalDuration: number;
  onSplitClip: () => void;
  onDeleteClip: () => void;
  onDeleteLeft?: () => void;
  onDeleteRight?: () => void;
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
  onHoverSeek?: (time: number | null) => void;
  onDeleteTrack?: (trackId: string) => void;
}

// Accessible, dark-themed hover action tooltip powered by shadcn Tooltip
function ActionTooltip({
  title,
  shortcut,
  children,
}: {
  title: string;
  shortcut?: string;
  children: React.ReactElement;
}) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent
        side="top"
        sideOffset={6}
        className="px-2 py-1 rounded-md bg-[#181a24] text-white border border-white/10 shadow-xl flex items-center gap-1.5 z-50 text-[11px] font-medium"
      >
        <span>{title}</span>
        {shortcut && (
          <span className="px-1 py-0.2 bg-white/15 rounded text-[10px] font-mono text-slate-300">
            {shortcut}
          </span>
        )}
      </TooltipContent>
    </Tooltip>
  );
}

// GPU-accelerated video filmstrip: seamless repeating frame strip with 0 DOM node recreation
const VideoFilmstrip = memo(function VideoFilmstrip({
  clip,
  height,
}: {
  clip: TimelineClip;
  width?: number;
  height: number;
}) {
  const thumb = useVideoThumbnail(clip.url, clip.thumbnailUrl, (clip.offset || 0) + 0.5);
  // Filmstrip frames ~ 52px wide (approx 16:9 ratio of track height)
  const frameWidth = Math.max(52, Math.round(height * (16 / 9)));

  if (!thumb) {
    return (
      <div className="absolute inset-0 bg-gradient-to-r from-indigo-950/60 via-slate-900/60 to-indigo-950/40 flex items-center justify-center pointer-events-none opacity-85 select-none">
        <Film className="w-4 h-4 text-slate-500 opacity-60" />
      </div>
    );
  }

  return (
    <div
      style={{
        backgroundImage: `url("${thumb}")`,
        backgroundRepeat: "repeat-x",
        backgroundSize: `${frameWidth}px 100%`,
        backgroundPosition: "left top",
      }}
      className="absolute inset-0 pointer-events-none opacity-85 select-none"
    />
  );
});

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
  onDeleteLeft,
  onDeleteRight,
  onDuplicateClip,
  isPlaying = false,
  setIsPlaying,
  onAddBlock: _onAddBlock,
  onUpdateClip,
  onAddMediaClipAt,
  onDropFiles,
  onUndo,
  onRedo,
  canUndo = false,
  canRedo = false,
  onHoverSeek,
  onDeleteTrack,
}: TimelineProps) {
  // Zoom scale: pixels per second (default 45px/s)
  const [pixelsPerSecond, setPixelsPerSecond] = useState(45);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [activeDragClipId, setActiveDragClipId] = useState<string | null>(null);
  const [hoverDropTrackId, setHoverDropTrackId] = useState<string | null>(null);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [snapGuideTime, setSnapGuideTime] = useState<number | null>(null);
  const [skimmerTime, setSkimmerTime] = useState<number | null>(null);
  const hoverRafRef = useRef<number | null>(null);

  // Standard Video & Audio Tracks (Auto-synced with clips state)
  const [tracks, setTracks] = useState<TimelineTrack[]>(() => {
    const existingTrackIds = new Set(clips.map((c) => c.trackId).filter(Boolean));
    const initialTracks: TimelineTrack[] = [];

    // Grid track: always placed at the very top above video tracks
    if (existingTrackIds.has("grid") || existingTrackIds.has("layout") || existingTrackIds.has("stage") || clips.some((c) => c.type === "stage" || c.trackId === "grid" || c.trackId === "layout" || c.trackId === "stage")) {
      initialTracks.push({ id: "grid", name: "Grid", type: "video" });
    }

    const videoNums = Array.from(existingTrackIds)
      .filter((id) => id.startsWith("v"))
      .map((id) => parseInt(id.replace("v", ""), 10))
      .filter((n) => !isNaN(n));
    const maxV = Math.max(1, ...videoNums);
    for (let i = maxV; i >= 1; i--) {
      initialTracks.push({ id: `v${i}`, name: `Track ${i}`, type: "video" });
    }

    // Audio tracks: sorted ascending (e.g. a1, a2)
    const audioNums = Array.from(existingTrackIds)
      .filter((id) => id.startsWith("a"))
      .map((id) => parseInt(id.replace("a", ""), 10))
      .filter((n) => !isNaN(n));
    const maxA = Math.max(1, ...audioNums);
    for (let i = 1; i <= maxA; i++) {
      initialTracks.push({ id: `a${i}`, name: `Audio ${i}`, type: "audio" });
    }

    return initialTracks;
  });

  // Dynamically ensure a track exists and preserve proper order (grid, v2, v1, a1, a2)
  const ensureTrackExists = useCallback((trackId: string, trackType: "video" | "audio") => {
    setTracks((prev) => {
      if (prev.some((t) => t.id === trackId)) return prev;
      const isGrid = trackId === "grid" || trackId === "layout" || trackId === "stage";
      const isVideo = trackType === "video" || isGrid;
      const trackNum =
        parseInt(trackId.replace(/^[va]/, ""), 10) ||
        (isVideo ? prev.filter((t) => t.type === "video" && t.id !== "grid" && t.id !== "layout" && t.id !== "stage").length + 1 : prev.filter((t) => t.type === "audio").length + 1);
      const trackName = isGrid ? "Grid" : isVideo ? `Track ${trackNum}` : `Audio ${trackNum}`;
      const newTrack: TimelineTrack = { id: trackId, name: trackName, type: isVideo ? "video" : "audio" };

      const allVideos = isVideo ? [...prev.filter((t) => t.type === "video"), newTrack] : prev.filter((t) => t.type === "video");
      const allAudios = !isVideo ? [...prev.filter((t) => t.type === "audio"), newTrack] : prev.filter((t) => t.type === "audio");

      // Sort videos descending (grid always at the top, then v3, v2, v1)
      allVideos.sort((a, b) => {
        if (a.id === "grid" || a.id === "layout" || a.id === "stage") return -1;
        if (b.id === "grid" || b.id === "layout" || b.id === "stage") return 1;
        const numA = parseInt(a.id.replace("v", ""), 10) || 0;
        const numB = parseInt(b.id.replace("v", ""), 10) || 0;
        return numB - numA;
      });

      // Sort audios ascending (a1, a2, a3)
      allAudios.sort((a, b) => {
        const numA = parseInt(a.id.replace("a", ""), 10) || 0;
        const numB = parseInt(b.id.replace("a", ""), 10) || 0;
        return numA - numB;
      });

      return [...allVideos, ...allAudios];
    });
  }, []);

  // Automatically keep tracks in sync with any track ID referenced by clips
  useEffect(() => {
    const existingTrackIds = new Set(clips.map((c) => c.trackId).filter(Boolean));
    for (const tId of existingTrackIds) {
      if (!tracks.some((t) => t.id === tId)) {
        const isLayout = tId === "layout" || tId === "stage";
        const isVideo = isLayout || tId.startsWith("v");
        ensureTrackExists(tId, isVideo ? "video" : "audio");
      }
    }
  }, [clips, tracks, ensureTrackExists]);

  const tracksScrollRef = useRef<HTMLDivElement | null>(null);
  const lanesContainerRef = useRef<HTMLDivElement | null>(null);

  const HEADER_WIDTH = 175;
  const VIDEO_LANE_HEIGHT = 60;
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

  // Compact time elapsed for top bar (Image 1 & Screenshot: 0:07 / 0:34)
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

  // Playhead scrub handler with snapping
  const handleRulerPointerDown = (e: React.PointerEvent) => {
    e.preventDefault();
    setIsScrubbing(true);

    const getSnappedSeekTime = (clientX: number) => {
      const rawTime = getTimeFromPointer(clientX);
      if (!snapEnabled) return rawTime;
      const snapThreshold = 10 / pixelsPerSecond;
      for (const c of clips) {
        if (Math.abs(rawTime - c.start) < snapThreshold) return c.start;
        if (Math.abs(rawTime - (c.start + c.duration)) < snapThreshold) return Number((c.start + c.duration).toFixed(3));
      }
      return rawTime;
    };

    onSeek(getSnappedSeekTime(e.clientX));

    const onPointerMove = (ev: PointerEvent) => {
      onSeek(getSnappedSeekTime(ev.clientX));
    };

    const onPointerUp = () => {
      setIsScrubbing(false);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
  };

  // Resolve which track lane pointer is hovering over, or auto-allocate a new track if hovered at boundary
  const resolveTrackAndHover = useCallback(
    (clientY: number, mediaType: "video" | "audio" | "image" = "video") => {
      if (!lanesContainerRef.current) {
        return {
          trackId: mediaType === "audio" ? "a1" : "v1",
          isNew: false,
          label: mediaType === "audio" ? "Audio 1" : "Track 1",
        };
      }
      const containerRect = lanesContainerRef.current.getBoundingClientRect();
      const relativeY = clientY - containerRect.top;
      const isAudio = mediaType === "audio";

      const videoTracks = tracks.filter((t) => t.type === "video");
      const audioTracks = tracks.filter((t) => t.type === "audio");

      if (!isAudio) {
        // Video / Image: hover near top edge (above first video track) or negative relativeY
        if (relativeY < 18) {
          const nextNum = videoTracks.length + 1;
          return { trackId: "new-video", isNew: true, label: `Track ${nextNum}` };
        }
        const videoTotalHeight = videoTracks.length * VIDEO_LANE_HEIGHT;
        if (relativeY >= 18 && relativeY < videoTotalHeight) {
          const idx = Math.min(videoTracks.length - 1, Math.floor(relativeY / VIDEO_LANE_HEIGHT));
          const target = videoTracks[idx];
          return { trackId: target.id, isNew: false, label: target.name };
        }
        // Below video lanes (e.g. over audio or bottom empty space)
        const nextNum = videoTracks.length + 1;
        return { trackId: "new-video", isNew: true, label: `Track ${nextNum}` };
      } else {
        // Audio
        const videoTotalHeight = videoTracks.length * VIDEO_LANE_HEIGHT;
        const audioTotalHeight = audioTracks.length * AUDIO_LANE_HEIGHT;
        const totalHeight = videoTotalHeight + audioTotalHeight;

        // Hovering near bottom of audio tracks or below
        if (relativeY >= totalHeight - 16 || relativeY >= totalHeight) {
          const nextNum = audioTracks.length + 1;
          return { trackId: "new-audio", isNew: true, label: `Audio ${nextNum}` };
        }
        if (relativeY >= videoTotalHeight && relativeY < totalHeight) {
          const relAudioY = relativeY - videoTotalHeight;
          const idx = Math.min(audioTracks.length - 1, Math.floor(relAudioY / AUDIO_LANE_HEIGHT));
          const target = audioTracks[idx];
          return { trackId: target.id, isNew: false, label: target.name };
        }
        return { trackId: audioTracks[0]?.id || "a1", isNew: false, label: audioTracks[0]?.name || "Audio 1" };
      }
    },
    [tracks]
  );

  // Backward compatibility wrapper
  const getTrackFromPointerY = useCallback(
    (clientY: number, fallbackType?: string) => {
      const res = resolveTrackAndHover(clientY, (fallbackType || "video") as any);
      if (res.isNew) {
        const nextId =
          res.trackId === "new-video"
            ? `v${tracks.filter((t) => t.type === "video").length + 1}`
            : `a${tracks.filter((t) => t.type === "audio").length + 1}`;
        ensureTrackExists(nextId, res.trackId === "new-video" ? "video" : "audio");
        return nextId;
      }
      return res.trackId;
    },
    [resolveTrackAndHover, tracks, ensureTrackExists]
  );

  // Add Dynamic Track (used by Drag-to-Create and exposed to AI agents)
  const handleAddTrack = useCallback(
    (type: "video" | "audio") => {
      const isVideo = type === "video";
      const existing = tracks.filter((t) => t.type === type);
      const nums = existing.map((t) => parseInt(t.id.replace(/^[va]/, ""), 10)).filter((n) => !isNaN(n));
      const nextNum = (nums.length > 0 ? Math.max(...nums) : 0) + 1;
      const newId = isVideo ? `v${nextNum}` : `a${nextNum}`;
      ensureTrackExists(newId, type);
      return newId;
    },
    [tracks, ensureTrackExists]
  );

  // Delete Track (exposed to UI and AI agents)
  const handleDeleteTrack = useCallback(
    (trackId: string) => {
      const target = tracks.find((t) => t.id === trackId);
      if (!target) return;

      const sameTypeTracks = tracks.filter((t) => t.type === target.type);
      if (sameTypeTracks.length <= 1) {
        toast.info(`Cannot delete the only ${target.type} track`);
        return;
      }

      setTracks((prev) => prev.filter((t) => t.id !== trackId));
      onDeleteTrack?.(trackId);
    },
    [tracks, onDeleteTrack]
  );

  // Expose timeline utilities and AI actions globally
  useEffect(() => {
    if (typeof window !== "undefined") {
      (window as any).__TIMELINE_TIME_FROM_X__ = getTimeFromPointer;
      (window as any).__TIMELINE_RESOLVE_TRACK__ = resolveTrackAndHover;
      (window as any).__TIMELINE_SET_HOVER_TRACK__ = setHoverDropTrackId;
      (window as any).__TIMELINE_ENSURE_TRACK__ = ensureTrackExists;
      (window as any).__TIMELINE_DELETE_TRACK__ = handleDeleteTrack;
      (window as any).__AI_CREATE_TRACK__ = handleAddTrack;
      (window as any).__AI_DELETE_TRACK__ = handleDeleteTrack;
    }
    return () => {
      if (typeof window !== "undefined") {
        delete (window as any).__TIMELINE_TIME_FROM_X__;
        delete (window as any).__TIMELINE_RESOLVE_TRACK__;
        delete (window as any).__TIMELINE_SET_HOVER_TRACK__;
        delete (window as any).__TIMELINE_ENSURE_TRACK__;
        delete (window as any).__TIMELINE_DELETE_TRACK__;
        delete (window as any).__AI_CREATE_TRACK__;
        delete (window as any).__AI_DELETE_TRACK__;
      }
    };
  }, [getTimeFromPointer, resolveTrackAndHover, ensureTrackExists, handleAddTrack, handleDeleteTrack]);

  // Keep selected clip in view when playhead moves (NEVER auto-scroll while dragging or scrubbing!)
  useEffect(() => {
    if (!selectedClipId || !tracksScrollRef.current) return;
    if (activeDragClipId !== null || isScrubbing) return;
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
  }, [selectedClipId, pixelsPerSecond, clips, activeDragClipId, isScrubbing]);

  // Clip Drag Handler (Move horizontal position + switch tracks with 1:1 hardware directness)
  const handleClipDragStart = (e: React.PointerEvent, clip: TimelineClip) => {
    e.stopPropagation();
    e.preventDefault();
    const targetEl = e.currentTarget as HTMLElement;
    try {
      targetEl.setPointerCapture(e.pointerId);
    } catch {}

    const isMulti = e.metaKey || e.ctrlKey;
    if (onToggleSelectClip) {
      onToggleSelectClip(clip.id, isMulti);
    } else {
      onSelectClip(clip.id);
    }
    setActiveDragClipId(clip.id);

    const startX = e.clientX;
    const initialStart = clip.start;
    const initialScrollLeft = tracksScrollRef.current ? tracksScrollRef.current.scrollLeft : 0;
    const clipType = clip.type === "audio" ? "audio" : "video";
    let rafId: number | null = null;
    let pendingUpdates: { start: number; trackId?: string } | null = null;

    const onPointerMove = (ev: PointerEvent) => {
      const currentScrollLeft = tracksScrollRef.current ? tracksScrollRef.current.scrollLeft : 0;
      const scrollDiff = currentScrollLeft - initialScrollLeft;
      const deltaX = (ev.clientX - startX) + scrollDiff;
      const deltaSec = deltaX / pixelsPerSecond;
      let nextStart = Math.max(0, Number((initialStart + deltaSec).toFixed(3)));
      let currentSnapGuide: number | null = null;

      // Multi-point Snapping (Magnetic snap to clip edges, playhead, and zero)
      if (snapEnabled) {
        const snapThreshold = 10 / pixelsPerSecond;
        for (const other of clips) {
          if (other.id === clip.id) continue;
          // Snap start to other clip end
          if (Math.abs(nextStart - (other.start + other.duration)) < snapThreshold) {
            nextStart = Number((other.start + other.duration).toFixed(3));
            currentSnapGuide = nextStart;
            break;
          }
          // Snap end to other clip start
          if (Math.abs(nextStart + clip.duration - other.start) < snapThreshold) {
            nextStart = Math.max(0, Number((other.start - clip.duration).toFixed(3)));
            currentSnapGuide = other.start;
            break;
          }
          // Snap start to other clip start
          if (Math.abs(nextStart - other.start) < snapThreshold) {
            nextStart = other.start;
            currentSnapGuide = other.start;
            break;
          }
          // Snap end to other clip end
          if (Math.abs(nextStart + clip.duration - (other.start + other.duration)) < snapThreshold) {
            nextStart = Math.max(0, Number((other.start + other.duration - clip.duration).toFixed(3)));
            currentSnapGuide = Number((other.start + other.duration).toFixed(3));
            break;
          }
        }
        // Snap start to playhead
        if (Math.abs(nextStart - currentTime) < snapThreshold) {
          nextStart = currentTime;
          currentSnapGuide = currentTime;
        }
        // Snap end to playhead
        if (Math.abs(nextStart + clip.duration - currentTime) < snapThreshold) {
          nextStart = Math.max(0, Number((currentTime - clip.duration).toFixed(3)));
          currentSnapGuide = currentTime;
        }
        // Snap start to 0
        if (Math.abs(nextStart) < snapThreshold) {
          nextStart = 0;
          currentSnapGuide = 0;
        }
      }

      setSnapGuideTime(currentSnapGuide);

      // Resolve hover track lane with boundary awareness (drag to create new track)
      const res = resolveTrackAndHover(ev.clientY, clipType);
      setHoverDropTrackId(res.trackId);

      const resolvedTrackId = res.isNew
        ? clipType === "audio"
          ? `a${tracks.filter((t) => t.type === "audio").length + 1}`
          : `v${tracks.filter((t) => t.type === "video").length + 1}`
        : res.trackId;

      pendingUpdates = {
        start: nextStart,
        trackId: resolvedTrackId,
      };

      if (!rafId) {
        rafId = requestAnimationFrame(() => {
          if (pendingUpdates) {
            if (!res.isNew) {
              onUpdateClip?.(clip.id, pendingUpdates);
            }
          }
          rafId = null;
        });
      }
    };

    const onPointerUp = () => {
      try {
        targetEl.releasePointerCapture(e.pointerId);
      } catch {}
      if (rafId) cancelAnimationFrame(rafId);

      if (pendingUpdates) {
        if (pendingUpdates.trackId) {
          ensureTrackExists(pendingUpdates.trackId, clipType);
        }
        onUpdateClip?.(clip.id, pendingUpdates);
      }
      setActiveDragClipId(null);
      setHoverDropTrackId(null);
      setSnapGuideTime(null);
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
    const targetEl = e.currentTarget as HTMLElement;
    try {
      targetEl.setPointerCapture(e.pointerId);
    } catch {}
    onSelectClip(clip.id);

    const startX = e.clientX;
    const initialStart = clip.start;
    const initialDuration = clip.duration;
    let trimRafId: number | null = null;
    let pendingTrim: Partial<TimelineClip> | null = null;

    const onPointerMove = (ev: PointerEvent) => {
      const deltaX = ev.clientX - startX;
      const deltaSec = deltaX / pixelsPerSecond;
      let currentSnapGuide: number | null = null;

      if (edge === "left") {
        let newStart = Math.max(0, Math.min(initialStart + initialDuration - 0.2, initialStart + deltaSec));
        if (snapEnabled) {
          const snapThreshold = 10 / pixelsPerSecond;
          for (const other of clips) {
            if (other.id === clip.id) continue;
            if (Math.abs(newStart - (other.start + other.duration)) < snapThreshold) {
              newStart = other.start + other.duration;
              currentSnapGuide = newStart;
              break;
            }
            if (Math.abs(newStart - other.start) < snapThreshold) {
              newStart = other.start;
              currentSnapGuide = other.start;
              break;
            }
          }
          if (Math.abs(newStart - currentTime) < snapThreshold) {
            newStart = currentTime;
            currentSnapGuide = currentTime;
          }
          if (Math.abs(newStart) < snapThreshold) {
            newStart = 0;
            currentSnapGuide = 0;
          }
        }
        setSnapGuideTime(currentSnapGuide);
        const deltaApplied = newStart - initialStart;
        const newDuration = Math.max(0.2, initialDuration - deltaApplied);
        pendingTrim = {
          start: Number(newStart.toFixed(3)),
          duration: Number(newDuration.toFixed(3)),
          offset: Number(((clip.offset || 0) + deltaApplied).toFixed(3)),
        };
      } else {
        let newEnd = initialStart + initialDuration + deltaSec;
        if (snapEnabled) {
          const snapThreshold = 10 / pixelsPerSecond;
          for (const other of clips) {
            if (other.id === clip.id) continue;
            if (Math.abs(newEnd - other.start) < snapThreshold) {
              newEnd = other.start;
              currentSnapGuide = other.start;
              break;
            }
            if (Math.abs(newEnd - (other.start + other.duration)) < snapThreshold) {
              newEnd = other.start + other.duration;
              currentSnapGuide = Number((other.start + other.duration).toFixed(3));
              break;
            }
          }
          if (Math.abs(newEnd - currentTime) < snapThreshold) {
            newEnd = currentTime;
            currentSnapGuide = currentTime;
          }
        }
        setSnapGuideTime(currentSnapGuide);
        const newDuration = Math.max(0.2, newEnd - initialStart);
        pendingTrim = {
          duration: Number(newDuration.toFixed(3)),
        };
      }

      if (!trimRafId) {
        trimRafId = requestAnimationFrame(() => {
          if (pendingTrim) {
            onUpdateClip?.(clip.id, pendingTrim);
          }
          trimRafId = null;
        });
      }
    };

    const onPointerUp = () => {
      try {
        targetEl.releasePointerCapture(e.pointerId);
      } catch {}
      if (trimRafId) cancelAnimationFrame(trimRafId);
      if (pendingTrim) {
        onUpdateClip?.(clip.id, pendingTrim);
      }
      setSnapGuideTime(null);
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

  // Filter clips for each track cleanly
  const getClipsForTrack = (trackId: string, isVideo: boolean) => {
    return clips.filter((c) => {
      if (c.trackId) {
        if (c.trackId === trackId) return true;
        // Backward compatibility for legacy IDs:
        if (trackId === "v1" && (c.trackId === "fx" || c.trackId === "grade" || c.trackId === "captions" || c.trackId === "v1")) {
          // If track v2 doesn't exist, collapse to v1
          const hasV2 = tracks.some((t) => t.id === "v2");
          return !hasV2 || c.trackId === "v1";
        }
        return false;
      }
      return isVideo ? trackId === "v1" : trackId === "a1";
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
      {/* 1. TOP TOOLBAR (Powered by shadcn Button & ActionTooltip) */}
      <TooltipProvider delay={120}>
        <div className="h-10 border-b border-[#181a24] bg-[#0c0d14] px-3 flex items-center justify-between text-xs shrink-0 select-none">
          {/* Left Toolbar Controls: Undo, Redo, 0:07 / 0:34, [ ], |<-, ->|, 🧲, ✂ Split, Duplicate, Delete */}
          <div className="flex items-center gap-1.5 shrink-0">
            {/* Undo */}
            {onUndo && (
              <ActionTooltip title="Undo" shortcut="⌘Z">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={onUndo}
                  disabled={!canUndo}
                  className="text-slate-400 hover:text-white hover:bg-white/[0.08] active:scale-95 disabled:opacity-30 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </Button>
              </ActionTooltip>
            )}

            {/* Redo */}
            {onRedo && (
              <ActionTooltip title="Redo" shortcut="⇧⌘Z">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={onRedo}
                  disabled={!canRedo}
                  className="text-slate-400 hover:text-white hover:bg-white/[0.08] active:scale-95 disabled:opacity-30 cursor-pointer"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                </Button>
              </ActionTooltip>
            )}

            {/* Elapsed / Total Indicator (e.g. 0:07 / 0:34) */}
            <div className="flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-mono text-slate-200 bg-[#12141d] border border-white/[0.08] ml-1">
              <span>{formatElapsed(currentTime)}</span>
              <span className="text-slate-600">/</span>
              <span className="text-slate-500">{formatElapsed(totalDuration)}</span>
            </div>

            <Separator orientation="vertical" className="h-4 bg-white/10 mx-1" />

            {/* In / Out Brackets [ ] */}
            <ActionTooltip title="Mark In / Out Range">
              <Button
                variant="ghost"
                size="xs"
                className="px-1.5 py-0.5 text-[11px] font-mono text-slate-400 hover:text-white hover:bg-white/[0.08] active:scale-95 cursor-pointer"
              >
                [ ]
              </Button>
            </ActionTooltip>

            {/* Delete Left ->| (Hotkey Q) */}
            {onDeleteLeft && (
              <ActionTooltip title="Delete left" shortcut="Q">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={onDeleteLeft}
                  className="text-slate-400 hover:text-white hover:bg-white/[0.08] active:scale-95 cursor-pointer"
                >
                  <ArrowRightToLine className="w-3.5 h-3.5" />
                </Button>
              </ActionTooltip>
            )}

            {/* Delete Right |<- (Hotkey W) */}
            {onDeleteRight && (
              <ActionTooltip title="Delete right" shortcut="W">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={onDeleteRight}
                  className="text-slate-400 hover:text-white hover:bg-white/[0.08] active:scale-95 cursor-pointer"
                >
                  <ArrowLeftToLine className="w-3.5 h-3.5" />
                </Button>
              </ActionTooltip>
            )}

            {/* Snapping / Magnet Toggle Button (🧲) */}
            <ActionTooltip title={snapEnabled ? "Turn snapping off" : "Turn snapping on"} shortcut="S">
              <Button
                variant={snapEnabled ? "secondary" : "ghost"}
                size="icon-sm"
                onClick={() => setSnapEnabled((p) => !p)}
                className={`rounded-full transition active:scale-95 cursor-pointer ${
                  snapEnabled
                    ? "bg-white/15 text-white border border-white/20 shadow-xs"
                    : "text-slate-400 hover:text-white hover:bg-white/[0.08]"
                }`}
              >
                <Magnet className="w-3.5 h-3.5" />
              </Button>
            </ActionTooltip>

            <Separator orientation="vertical" className="h-4 bg-white/10 mx-1" />

            {/* ✂ Split Button (with gold scissor icon) */}
            <ActionTooltip title="Split clip" shortcut="C">
              <Button
                variant="outline"
                size="sm"
                onClick={onSplitClip}
                disabled={!selectedClipId}
                className="flex items-center gap-1.5 px-2.5 py-1 bg-[#161824] hover:bg-[#1e2234] border-white/10 text-xs font-medium text-slate-200 hover:text-white transition disabled:opacity-30 shadow-xs active:scale-95 cursor-pointer"
              >
                <Scissors className="w-3.5 h-3.5 text-[#f5a25d]" />
                <span>Split</span>
              </Button>
            </ActionTooltip>

            {/* Duplicate Button */}
            {onDuplicateClip && (
              <ActionTooltip title="Duplicate" shortcut="⌘D">
                <Button
                  variant="outline"
                  size="icon-sm"
                  onClick={onDuplicateClip}
                  disabled={!selectedClipId}
                  className="bg-[#161824] hover:bg-[#1e2234] border-white/10 text-slate-300 hover:text-white disabled:opacity-30 shadow-xs active:scale-95 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                </Button>
              </ActionTooltip>
            )}

            {/* Delete Button */}
            <ActionTooltip title="Delete" shortcut="Del">
              <Button
                variant="outline"
                size="icon-sm"
                onClick={onDeleteClip}
                disabled={!selectedClipId}
                className="bg-[#161824] hover:bg-red-950/40 border-white/10 text-slate-400 hover:text-red-400 disabled:opacity-30 shadow-xs active:scale-95 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </Button>
            </ActionTooltip>
          </div>

          {/* Center-Right Transport Controls (|< [▶] >|) */}
          <div className="flex items-center gap-2">
            {/* Step Back to Previous Cut */}
            <ActionTooltip title="Previous Cut" shortcut="↑">
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={handleStepBack}
                className="rounded-full text-slate-300 hover:text-white hover:bg-white/[0.08] active:scale-95 cursor-pointer"
              >
                <SkipBack className="w-3.5 h-3.5" />
              </Button>
            </ActionTooltip>

            {/* Play / Pause Button */}
            <ActionTooltip title={isPlaying ? "Pause" : "Play"} shortcut="Space">
              <Button
                variant="default"
                size="icon"
                onClick={() => setIsPlaying?.((prev) => !prev)}
                className="rounded-full bg-white text-black hover:bg-slate-200 shadow-sm active:scale-95 cursor-pointer"
              >
                {isPlaying ? (
                  <Pause className="w-4 h-4 fill-current" />
                ) : (
                  <Play className="w-4 h-4 fill-current ml-0.5" />
                )}
              </Button>
            </ActionTooltip>

            {/* Step Forward to Next Cut */}
            <ActionTooltip title="Next Cut" shortcut="↓">
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={handleStepForward}
                className="rounded-full text-slate-300 hover:text-white hover:bg-white/[0.08] active:scale-95 cursor-pointer"
              >
                <SkipForward className="w-3.5 h-3.5" />
              </Button>
            </ActionTooltip>
          </div>

          {/* Far Right Corner Zoom Controls (🔍- [===O===] 🔍+, Fit, Snapshot, Fullscreen) */}
          <div className="flex items-center gap-2 shrink-0">
            {/* Zoom Out */}
            <ActionTooltip title="Zoom out" shortcut="⌘-">
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => setPixelsPerSecond((s) => Math.max(15, s - 6))}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </Button>
            </ActionTooltip>

            {/* Zoom Slider with White Thumb Handle */}
            <div className="w-24 px-1 flex items-center">
              <input
                type="range"
                min="15"
                max="120"
                value={pixelsPerSecond}
                onChange={(e) => setPixelsPerSecond(Number(e.target.value))}
                className="w-full h-1.5 bg-[#25283a] rounded-full appearance-none cursor-pointer accent-white"
              />
            </div>

            {/* Zoom In */}
            <ActionTooltip title="Zoom in" shortcut="⌘+">
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => setPixelsPerSecond((s) => Math.min(120, s + 6))}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </Button>
            </ActionTooltip>

            {/* Fit Button */}
            <ActionTooltip title="Fit to view" shortcut="⇧Z">
              <Button
                variant="outline"
                size="sm"
                onClick={handleFit}
                className="h-6 px-2 text-xs font-medium bg-[#161824] hover:bg-[#1e2234] border-white/10 text-slate-300 hover:text-white shadow-xs active:scale-95 cursor-pointer"
              >
                Fit
              </Button>
            </ActionTooltip>

            {/* Snapshot Camera Button */}
            <ActionTooltip title="Capture Snapshot Frame">
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => {
                  if (typeof window !== "undefined" && (window as any).__MCP_PREVIEW_FRAME__) {
                    (window as any).__MCP_PREVIEW_FRAME__();
                  }
                }}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <Camera className="w-4 h-4" />
              </Button>
            </ActionTooltip>
          </div>
        </div>
      </TooltipProvider>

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

          {/* Header Placeholder for Dynamic New Video Track (Created when dragged above) */}
          {hoverDropTrackId === "new-video" && (
            <div
              style={{ height: `${VIDEO_LANE_HEIGHT}px` }}
              className="border-b-2 border-dashed border-indigo-400/80 bg-indigo-950/40 px-3 py-1.5 flex items-center gap-2 select-none shrink-0 animate-pulse"
            >
              <Film className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
              <span className="text-xs font-semibold text-indigo-200 whitespace-nowrap">
                Track {tracks.filter((t) => t.type === "video").length + 1}
              </span>
            </div>
          )}

          {/* Standard Track Headers: Video (Track 1) and Audio (Audio 1) */}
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
                {/* Track Icon & Full Clean Name (No truncation) */}
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  {isVideo ? (
                    <Film className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                  ) : (
                    <Volume2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  )}
                  <span className="text-xs font-semibold text-slate-200 whitespace-nowrap select-none">
                    {track.name}
                  </span>
                </div>

                {/* Track Controls: Mute (M) & Visibility Eye */}
                <div className="flex items-center gap-1 shrink-0">
                  <ActionTooltip title={track.muted ? "Unmute Track" : "Mute Track"} shortcut="M">
                    <Button
                      variant={track.muted ? "destructive" : "ghost"}
                      size="icon-xs"
                      onClick={() => toggleTrackProperty(track.id, "muted")}
                      className={`h-5 w-5 rounded text-[10px] font-mono font-bold transition cursor-pointer ${
                        track.muted ? "bg-red-500/20 text-red-400 border border-red-500/30" : "text-slate-400 hover:text-white hover:bg-white/[0.08]"
                      }`}
                    >
                      M
                    </Button>
                  </ActionTooltip>

                  <ActionTooltip title={track.hidden ? (isVideo ? "Show Video Track" : "Unmute Audio Output") : (isVideo ? "Hide Video Track" : "Mute Audio Output")}>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      onClick={() => toggleTrackProperty(track.id, "hidden")}
                      className="h-5 w-5 text-slate-400 hover:text-white hover:bg-white/[0.08] transition cursor-pointer"
                    >
                      {track.hidden ? (
                        isVideo ? <EyeOff className="w-3 h-3 text-red-400" /> : <VolumeX className="w-3 h-3 text-red-400" />
                      ) : (
                        isVideo ? <Eye className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />
                      )}
                    </Button>
                  </ActionTooltip>

                  {/* Delete Track Option (Available when more than 1 track of this type exists) */}
                  {tracks.filter((t) => t.type === track.type).length > 1 && (
                    <ActionTooltip title={`Delete ${track.name}`}>
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteTrack(track.id);
                        }}
                        className="h-5 w-5 text-slate-500 hover:text-red-400 hover:bg-red-500/15 transition cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </Button>
                    </ActionTooltip>
                  )}
                </div>
              </div>
            );
          })}

          {/* Header Placeholder for Dynamic New Audio Track (Created when dragged below) */}
          {hoverDropTrackId === "new-audio" && (
            <div
              style={{ height: `${AUDIO_LANE_HEIGHT}px` }}
              className="border-b-2 border-dashed border-emerald-400/80 bg-emerald-950/40 px-3 py-1.5 flex items-center gap-2 select-none shrink-0 animate-pulse"
            >
              <Volume2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span className="text-xs font-semibold text-emerald-200 whitespace-nowrap">
                Audio {tracks.filter((t) => t.type === "audio").length + 1}
              </span>
            </div>
          )}
        </div>

        {/* Right Scrollable Multitrack Canvas */}
        <div
          ref={tracksScrollRef}
          data-timeline-canvas="true"
          onPointerMove={(e) => {
            const time = getTimeFromPointer(e.clientX);
            setSkimmerTime(time);
            if (hoverRafRef.current) cancelAnimationFrame(hoverRafRef.current);
            hoverRafRef.current = requestAnimationFrame(() => {
              onHoverSeek?.(time);
              hoverRafRef.current = null;
            });
          }}
          onPointerLeave={() => {
            if (hoverRafRef.current) {
              cancelAnimationFrame(hoverRafRef.current);
              hoverRafRef.current = null;
            }
            setSkimmerTime(null);
            onHoverSeek?.(null);
          }}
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

            {/* HOVER SKIMMER GUIDE LINE & POINT-BY-POINT TIMECODE BADGE */}
            {skimmerTime !== null && !isScrubbing && (
              <div
                style={{ left: `${skimmerTime * pixelsPerSecond}px` }}
                className="absolute top-0 bottom-0 w-[1.5px] bg-sky-400/80 pointer-events-none z-30 shadow-[0_0_6px_rgba(56,189,248,0.7)] flex flex-col items-center"
              >
                <div className="absolute top-1 px-1.5 py-0.5 rounded bg-[#090a10]/95 border border-sky-400/50 text-[9px] font-mono font-semibold text-sky-300 shadow-md whitespace-nowrap pointer-events-none">
                  {formatHighPrecision(skimmerTime)}
                </div>
              </div>
            )}

            {/* FULL HEIGHT SOLID PLAYHEAD NEEDLE */}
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

            {/* RAZOR-SHARP CYAN MAGNETIC SNAPPING GUIDE LINE */}
            {snapGuideTime !== null && (
              <div
                style={{ left: `${snapGuideTime * pixelsPerSecond}px` }}
                className="absolute top-0 bottom-0 w-[1.5px] bg-cyan-400 z-50 pointer-events-none shadow-[0_0_8px_rgba(34,211,238,0.9)]"
              />
            )}

            {/* TRACK LANES */}
            <div
              ref={lanesContainerRef}
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = "copy";
                const globalMedia = getGlobalDraggedMedia();
                const mediaType = (globalMedia?.type || "video") as "video" | "audio" | "image";
                const res = resolveTrackAndHover(e.clientY, mediaType);
                setHoverDropTrackId(res.trackId);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                  setHoverDropTrackId(null);
                }
              }}
              onDrop={(e) => {
                e.preventDefault();
                setHoverDropTrackId(null);
                const item = parseDropItem(e);
                if (item) {
                  const dropTime = getTimeFromPointer(e.clientX);
                  const res = resolveTrackAndHover(e.clientY, item.type);
                  const targetTrackId = res.isNew
                    ? item.type === "audio"
                      ? `a${tracks.filter((t) => t.type === "audio").length + 1}`
                      : `v${tracks.filter((t) => t.type === "video").length + 1}`
                    : res.trackId;
                  ensureTrackExists(targetTrackId, item.type === "audio" ? "audio" : "video");
                  onAddMediaClipAt?.(item, targetTrackId, dropTime);
                  return;
                }
                if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                  onDropFiles?.(e.dataTransfer.files);
                }
              }}
              className="flex flex-col relative w-full"
            >
              {/* Dynamic Drop-to-Create Video Track Zone (At top of video tracks) */}
              {hoverDropTrackId === "new-video" && (
                <div
                  style={{ height: `${VIDEO_LANE_HEIGHT}px` }}
                  className="border-b-2 border-dashed border-indigo-400/80 bg-indigo-950/30 flex items-center justify-center text-xs text-indigo-300 font-semibold select-none pointer-events-none shrink-0 animate-pulse shadow-[0_0_15px_rgba(99,102,241,0.25)]"
                >
                  <span>+ Drop here to create Track {tracks.filter((t) => t.type === "video").length + 1}</span>
                </div>
              )}

              {tracks.map((track) => {
                const isVideo = track.type === "video";
                const laneHeight = isVideo ? VIDEO_LANE_HEIGHT : AUDIO_LANE_HEIGHT;
                const trackClips = getClipsForTrack(track.id, isVideo);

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
                          className={`absolute rounded-lg overflow-hidden border cursor-grab active:cursor-grabbing flex items-center group select-none ${
                            isDragging
                              ? "opacity-95 shadow-2xl scale-[1.01] transition-none z-40"
                              : "transition-[border-color,background-color,box-shadow,opacity] duration-150"
                          } ${
                            isSelected
                              ? isVideo
                                ? "border-indigo-400 ring-1 ring-indigo-400/80 shadow-md bg-[#161829] z-30"
                                : "border-emerald-400 ring-1 ring-emerald-400/80 shadow-md bg-emerald-950/40 z-30"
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

                          {/* Adjustment / Color Grade Layer matching Image 6 */}
                          {clip.type === "adjustment" || clip.name.toLowerCase().includes("color grade") ? (
                            <div className="w-full h-full relative flex items-center px-2.5 overflow-hidden pointer-events-none select-none bg-gradient-to-r from-amber-600/95 via-amber-500/90 to-amber-700/95 border border-amber-400/50 rounded-md shadow-sm">
                              <div className="flex items-center gap-1.5 z-10">
                                <Palette className="w-3.5 h-3.5 text-amber-200" />
                                <span className="text-[11px] font-sans font-semibold text-white truncate drop-shadow-xs">
                                  {clip.name}
                                </span>
                                {clip.colorGrade?.presetName && clip.colorGrade.presetName !== "None" && (
                                  <span className="px-1.5 py-0.2 rounded bg-black/40 text-[9px] font-mono text-amber-200">
                                    {clip.colorGrade.presetName}
                                  </span>
                                )}
                              </div>
                            </div>
                          ) : clip.trackId === "stage" || clip.type === "stage" || (clip.stageSlots && clip.stageSlots.length > 0) ? (
                            <div className="w-full h-full relative flex items-center px-2.5 overflow-hidden pointer-events-none select-none bg-gradient-to-r from-blue-600/95 via-blue-500/90 to-indigo-600/95 border border-blue-400/60 rounded-md shadow-sm">
                              <span className="text-[11px] font-sans font-semibold text-white truncate drop-shadow-xs">
                                {clip.name}
                              </span>
                            </div>
                          ) : isVideo ? (
                            <div className="w-full h-full relative flex items-center overflow-hidden pointer-events-none select-none bg-[#0e1017]">
                              {/* Video Frame Filmstrip */}
                              <VideoFilmstrip clip={clip} height={laneHeight - 10} />

                              {/* Subtle dark gradient overlay for text readability */}
                              <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-black/40 pointer-events-none" />

                              {/* Title Overlay: Quiet, crisp hairline pill */}
                              <div className="absolute top-1.5 left-2 z-20 flex items-center gap-1.5 max-w-[85%] pointer-events-none">
                                <span className="px-1.5 py-0.5 rounded bg-black/70 backdrop-blur-xs text-[10px] font-sans font-medium text-slate-200 truncate border border-white/10 shadow-xs">
                                  {clip.name}
                                </span>
                                {clip.speed && clip.speed !== 1.0 && (
                                  <span
                                    className="px-1 py-0.5 rounded bg-black/85 text-[9px] font-mono font-bold text-amber-300 border border-amber-400/40 shadow-xs flex items-center gap-0.5 cursor-help"
                                    title={`Playback Speed: ${clip.speed}x (Fast Forward)`}
                                  >
                                    <FastForward className="w-2.5 h-2.5 text-amber-300" />
                                    <span>{clip.speed}x</span>
                                  </span>
                                )}
                              </div>
                            </div>
                          ) : (
                            /* Standard Audio Clip */
                            <div className="w-full h-full relative flex items-center px-2 pointer-events-none select-none bg-emerald-950/20 overflow-hidden">
                              <AudioWaveformCanvas
                                clip={clip}
                                width={clipWidth}
                                height={laneHeight - 10}
                                barColor={isSelected ? "#6ee7b7" : "#10b981"}
                              />
                              <div className="flex items-center gap-1.5 z-10 pl-1 max-w-[85%] truncate">
                                <span className="text-[9px] font-mono font-medium text-emerald-300 drop-shadow truncate">
                                  {clip.name}
                                </span>
                                {clip.speed && clip.speed !== 1.0 && (
                                  <span
                                    className="px-1 py-0.2 rounded bg-black/85 text-[8px] font-mono font-bold text-emerald-300 border border-emerald-400/40 shadow-xs flex items-center gap-0.5 cursor-help shrink-0"
                                    title={`Audio Playback Speed: ${clip.speed}x (Fast Forward)`}
                                  >
                                    <FastForward className="w-2 h-2 text-emerald-300" />
                                    <span>{clip.speed}x</span>
                                  </span>
                                )}
                              </div>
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

              {/* Dynamic Drop-to-Create Audio Track Zone (At bottom of audio tracks) */}
              {hoverDropTrackId === "new-audio" && (
                <div
                  style={{ height: `${AUDIO_LANE_HEIGHT}px` }}
                  className="border-b-2 border-dashed border-emerald-400/80 bg-emerald-950/30 flex items-center justify-center text-xs text-emerald-300 font-semibold select-none pointer-events-none shrink-0 animate-pulse shadow-[0_0_15px_rgba(16,185,129,0.25)]"
                >
                  <span>+ Drop here to create Audio {tracks.filter((t) => t.type === "audio").length + 1}</span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
