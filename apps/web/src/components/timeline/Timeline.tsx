import type { TimelineTrack as EditorTrack } from "@/types/editor";
import { useState, useRef, useCallback, useEffect, useMemo, memo, Fragment } from "react";
import { useDroppable } from "@dnd-kit/core";
import { createPortal } from "react-dom";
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
  Palette,
  SlidersHorizontal,
  FastForward,
  MessageSquare,
  Paperclip,
  Pencil,
  Type,
  X,
  ChevronUp,
  ChevronDown,
  ChevronsLeft,
  Mic,
} from "lucide-react";
import { hasTimelineGaps } from "@/lib/timeline-gaps";
import { renumberTrackNames } from "@/lib/timeline-tracks";
import { isPlaceholderMediaClip } from "@/lib/timeline-wireframe";
import {
  getDefaultTrackIdForKind,
  getTrackKindForClipType,
  resolveClipGroupMove,
  resolveCompatibleTrackId,
} from "../../lib/timeline-placement";
import type { TimelineClip, TimelineComment, TimelineRangeSelection } from "@/types/editor";
import { AudioWaveformCanvas } from "./AudioWaveformCanvas";
import {
  getGlobalDraggedMedia,
  clearGlobalDraggedMedia,
  getGlobalDraggedMotion,
  clearGlobalDraggedMotion,
} from "@/lib/drag-store";
import { useVideoThumbnail } from "@/lib/video-thumbnails";
import { subscribePlaybackTime } from "@/lib/playback-store";
import { isAdjacentCut } from "@/lib/motion-engine";
import {
  TooltipProvider,
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from "@/components/ui/tooltip";
import {
  Command,
  CommandGroup,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import { Kbd } from "@/components/ui/kbd";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { toast } from "sonner";

export interface TimelineTrack {
  id: string;
  name: string;
  type: EditorTrack["type"];
  muted?: boolean;
  locked?: boolean;
  hidden?: boolean;
  solo?: boolean;
  duckRole?: "off" | "anchor" | "follower";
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
  onCloseGaps?: () => void;
  onDuplicateClip?: () => void;
  isPlaying?: boolean;
  setIsPlaying?: (p: boolean | ((prev: boolean) => boolean)) => void;
  onAddBlock?: (trackType: "visual" | "audio", trackId?: string) => void;
  onAddAIRegion?: () => void;
  onUpdateClip?: (id: string, updates: Partial<TimelineClip>, recordUndo?: boolean) => void;
  onUpdateClips?: (updates: Array<{ id: string; updates: Partial<TimelineClip> }>) => void;
  onBeginClipDrag?: () => void;
  onAddMediaClipAt?: (media: any, trackId: string, time: number) => void;
  onDropMotionPreset?: (preset: any, timeSec: number, trackId: string) => void;
  onSelectMotionTransition?: (clipId: string) => void;
  onRemoveMotionTransition?: (clipId: string) => void;
  inspectedMotionClipId?: string | null;
  onDropFiles?: (files: FileList | null) => void;
  selectedClipIds?: string[];
  onSelectClips?: (ids: string[]) => void;
  onToggleSelectClip?: (id: string, isMulti: boolean) => void;
  onUndo?: () => void;
  onRedo?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  onToggleCollapseTimeline?: () => void;
  isTimelineCollapsed?: boolean;
  onHoverSeek?: (time: number | null) => void;
  onDeleteTrack?: (trackId: string) => void;
  onMoveTrack?: (trackId: string, direction: "up" | "down", knownGroupIds?: string[]) => void;
  trackOrderIds?: string[];
  selectedRange?: TimelineRangeSelection | null;
  onSelectRange?: (range: TimelineRangeSelection | null) => void;
  onAddToChat?: (payload: { range: TimelineRangeSelection | null; clips: TimelineClip[] }) => void;
  onAddComment?: (comment: { time: number; endTime?: number; text: string }) => void;
  timelineComments?: TimelineComment[];
  isCircleFrameActive?: boolean;
  onToggleCircleFrame?: () => void;
  hasAnnotatedRegion?: boolean;
  onInteractionLockChange?: (locked: boolean) => void;
  onSaveEffectTemplate?: (clip: TimelineClip) => void;
  onSaveTimelineTemplate?: () => void;
  onFillPlaceholderClip?: (clipId: string, media: any) => void;
  onToggleTrackProperty?: (trackId: string, prop: "muted" | "locked" | "hidden") => void;
  onSetTrackDuckRole?: (trackId: string, role: "off" | "anchor" | "follower") => void;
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
        className="px-2.5 py-1.5 rounded-lg bg-[#181a22] text-zinc-100 border border-[#2f323f] shadow-xl flex items-center gap-2 z-50 text-[11px] font-medium"
      >
        <span>{title}</span>
        {shortcut && (
          <kbd className="px-1.5 py-0.5 bg-[#0e0f13] border border-[#2a2c38] rounded text-[10px] font-mono text-zinc-300 leading-none">
            {shortcut}
          </kbd>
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

// Ultra-crisp high-precision timecode for ruler header (00:00:10.933)
function formatHighPrecision(sec: number): string {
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
}

// Compact time elapsed for top bar (0:07 / 0:34)
function formatElapsed(sec: number): string {
  const safeSec = Math.max(0, sec);
  const mins = Math.floor(safeSec / 60);
  const secs = Math.floor(safeSec % 60);
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export const Timeline = memo(function Timeline({
  clips,
  selectedClipId,
  selectedClipIds = [],
  onSelectClip,
  onSelectClips,
  onToggleSelectClip,
  currentTime,
  onSeek,
  totalDuration,
  onSplitClip,
  onDeleteClip,
  onDeleteLeft,
  onDeleteRight,
  onCloseGaps,
  onDuplicateClip,
  isPlaying = false,
  setIsPlaying,
  onAddBlock: _onAddBlock,
  onUpdateClip,
  onUpdateClips,
  onBeginClipDrag,
  onAddMediaClipAt,
  onDropMotionPreset,
  onSelectMotionTransition,
  onRemoveMotionTransition: _onRemoveMotionTransition,
  inspectedMotionClipId,
  onDropFiles,
  onUndo,
  onRedo,
  canUndo = false,
  canRedo = false,
  onHoverSeek,
  onDeleteTrack,
  onMoveTrack,
  trackOrderIds,
  selectedRange = null,
  onSelectRange,
  onAddToChat,
  onAddComment,
  timelineComments = [],
  isCircleFrameActive = false,
  onToggleCircleFrame,
  hasAnnotatedRegion = false,
  onSaveEffectTemplate,
  onSaveTimelineTemplate,
  onFillPlaceholderClip,
  onToggleTrackProperty,
  onSetTrackDuckRole,
  onInteractionLockChange,
}: TimelineProps) {
  // Zoom scale: pixels per second (default 45px/s)
  const [pixelsPerSecond, setPixelsPerSecond] = useState(45);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [activeDragClipId, setActiveDragClipId] = useState<string | null>(null);
  const [isTrimming, setIsTrimming] = useState(false);
  useEffect(() => {
    onInteractionLockChange?.(activeDragClipId !== null || isTrimming || isScrubbing);
  }, [activeDragClipId, isTrimming, isScrubbing, onInteractionLockChange]);
  const [marqueeRect, setMarqueeRect] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);
  const [isCommentInputOpen, setIsCommentInputOpen] = useState(false);
  const [commentDraft, setCommentDraft] = useState("");
  const [hoverDropTrackId, setHoverDropTrackId] = useState<string | null>(null);
  const [motionDropGuideTime, setMotionDropGuideTime] = useState<number | null>(null);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [openDuckMenu, setOpenDuckMenu] = useState<{
    trackId: string;
    top: number;
    left: number;
  } | null>(null);

  useEffect(() => {
    if (!openDuckMenu) return;
    const handlePointerDown = () => setOpenDuckMenu(null);
    window.addEventListener("pointerdown", handlePointerDown);
    return () => window.removeEventListener("pointerdown", handlePointerDown);
  }, [openDuckMenu]);
  const [snapGuideTime, setSnapGuideTime] = useState<number | null>(null);
  const skimmerRef = useRef<HTMLDivElement | null>(null);
  const skimmerLabelRef = useRef<HTMLSpanElement | null>(null);
  const latestHoverTimeRef = useRef<number | null>(null);
  const lastPointerClientXRef = useRef<number | null>(null);
  const hoverRafRef = useRef<number | null>(null);
  const [scrollViewport, setScrollViewport] = useState<{ left: number; width: number }>({
    left: 0,
    width: 1400,
  });
  const scrollViewportRafRef = useRef<number | null>(null);

  // Refs for 60fps imperative playhead & timecode DOM updates without React re-renders
  const currentTimeRef = useRef(currentTime);
  currentTimeRef.current = currentTime;
  const pixelsPerSecondRef = useRef(pixelsPerSecond);
  pixelsPerSecondRef.current = pixelsPerSecond;
  const playheadRef = useRef<HTMLDivElement | null>(null);
  const elapsedRef = useRef<HTMLSpanElement | null>(null);
  const highPrecisionRef = useRef<HTMLSpanElement | null>(null);

  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const isScrubbingRef = useRef(isScrubbing);
  isScrubbingRef.current = isScrubbing;

  useEffect(() => {
    const applyPlaybackTime = (t: number) => {
      currentTimeRef.current = t;
      if (playheadRef.current) {
        playheadRef.current.style.transform = `translate3d(${t * pixelsPerSecondRef.current}px, 0, 0)`;
      }
      if (!isScrubbingRef.current && tracksScrollRef.current) {
        const scroller = tracksScrollRef.current;
        const playheadX = t * pixelsPerSecondRef.current;
        const viewLeft = scroller.scrollLeft;
        const viewRight = viewLeft + scroller.clientWidth;
        if (playheadX > viewRight - 140) {
          scroller.scrollLeft = Math.max(0, playheadX - scroller.clientWidth * 0.25);
        } else if (playheadX < viewLeft + 140 && viewLeft > 0) {
          scroller.scrollLeft = Math.max(0, playheadX - scroller.clientWidth * 0.75);
        }
      }
      if (elapsedRef.current) {
        elapsedRef.current.textContent = formatElapsed(t);
      }
      if (highPrecisionRef.current) {
        highPrecisionRef.current.textContent = formatHighPrecision(t);
      }
    };

    return subscribePlaybackTime(applyPlaybackTime);
  }, []);

  // Standard Video & Audio Tracks (Auto-synced with clips state)
  const [tracks, setTracks] = useState<TimelineTrack[]>(() => {
    const existingTrackIds = new Set(clips.map((c) => c.trackId).filter(Boolean));
    const initialTracks: TimelineTrack[] = [];

    // Grid track: always placed at the very top above text & video tracks
    if (existingTrackIds.has("grid") || existingTrackIds.has("layout") || existingTrackIds.has("stage") || clips.some((c) => c.type === "stage" || c.trackId === "grid" || c.trackId === "layout" || c.trackId === "stage")) {
      initialTracks.push({ id: "grid", name: "Grid", type: "video" });
    }
    if (existingTrackIds.has("scene") || clips.some((c) => c.type === "scene" || c.trackId === "scene")) {
      initialTracks.push({ id: "scene", name: "Scene", type: "video" });
    }

    // Caption tracks: placed above text & video tracks
    const captionIds = Array.from(existingTrackIds)
      .filter((id) => id.startsWith("caption"))
      .sort((a, b) => {
        const numA = parseInt(a.replace(/\D/g, ""), 10) || 1;
        const numB = parseInt(b.replace(/\D/g, ""), 10) || 1;
        return numB - numA;
      });
    for (const id of captionIds) {
      const num = parseInt(id.replace(/\D/g, ""), 10) || 1;
      initialTracks.push({
        id,
        name: num === 1 ? "Captions" : `Captions ${num}`,
        type: "caption",
      });
    }

    // Text tracks: placed above video tracks (e.g. text, text1, text2)
    const textIds = Array.from(existingTrackIds)
      .filter((id) => id.startsWith("text"))
      .sort((a, b) => {
        const numA = parseInt(a.replace("text", ""), 10) || 1;
        const numB = parseInt(b.replace("text", ""), 10) || 1;
        return numB - numA;
      });
    for (const id of textIds) {
      const num = parseInt(id.replace("text", ""), 10);
      initialTracks.push({ id, name: !isNaN(num) ? `Text ${num}` : "Text", type: "text" });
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

  // Dynamically ensure a track exists and preserve proper order (grid, captions, text, effects, v2, v1, a1, a2)
  const trackOrderIdsRef = useRef<string[] | undefined>(trackOrderIds);
  trackOrderIdsRef.current = trackOrderIds;

  const ensureTrackExists = useCallback((trackId: string, trackType: "video" | "audio" | "text" | "caption" | "effect") => {
    setTracks((prev) => {
      if (prev.some((t) => t.id === trackId)) return prev;
      const isGrid = trackId === "grid" || trackId === "layout" || trackId === "stage";
      const isScene = trackId === "scene";
      const isCaption = trackType === "caption" || trackId.startsWith("caption");
      const isEffect = trackType === "effect" || trackId.startsWith("fx");
      const isText = !isCaption && !isEffect && (trackType === "text" || trackId.startsWith("text"));
      const isVideo = !isCaption && !isEffect && !isText && (trackType === "video" || isGrid || isScene);
      const trackNum = isCaption
        ? parseInt(trackId.replace(/\D/g, ""), 10) ||
          prev.filter((t) => t.type === "caption" || t.id.startsWith("caption")).length + 1
        : isEffect
        ? parseInt(trackId.replace(/\D/g, ""), 10) ||
          prev.filter((t) => t.type === "effect" || t.id.startsWith("fx")).length + 1
        : isText
        ? parseInt(trackId.replace("text", ""), 10) ||
          prev.filter((t) => t.type === "text" || t.id.startsWith("text")).length + 1
        : parseInt(trackId.replace(/^[va]/, ""), 10) ||
          (isVideo
            ? prev.filter((t) => t.type === "video" && t.id !== "grid" && t.id !== "layout" && t.id !== "stage" && t.id !== "scene").length + 1
            : prev.filter((t) => t.type === "audio").length + 1);
      const trackName = isGrid
        ? "Grid"
        : isScene
        ? "Scene"
        : isCaption
        ? trackNum === 1
          ? "Captions"
          : `Captions ${trackNum}`
        : isEffect
        ? trackNum === 1
          ? "Effects"
          : `Effects ${trackNum}`
        : isText
        ? trackId === "text"
          ? "Text"
          : `Text ${trackNum}`
        : isVideo
        ? `Track ${trackNum}`
        : `Audio ${trackNum}`;
      const newTrack: TimelineTrack = {
        id: trackId,
        name: trackName,
        type: isCaption ? "caption" : isEffect ? "effect" : isText ? "text" : isVideo ? "video" : "audio",
      };

      const gridTracks = prev.filter((t) => t.id === "grid" || t.id === "layout" || t.id === "stage" || t.id === "scene");
      const captionTracks = [
        ...prev.filter((t) => t.type === "caption" || t.id.startsWith("caption")),
        ...(isCaption ? [newTrack] : []),
      ];
      const textTracks = [
        ...prev.filter((t) => t.type === "text" || t.id.startsWith("text")),
        ...(isText ? [newTrack] : []),
      ];
      const effectTracks = [
        ...prev.filter((t) => t.type === "effect" || t.id.startsWith("fx")),
        ...(isEffect ? [newTrack] : []),
      ];
      const allVideos = [
        ...prev.filter((t) => t.type === "video" && t.id !== "grid" && t.id !== "layout" && t.id !== "stage" && t.id !== "scene"),
        ...(isVideo && !isGrid && !isScene ? [newTrack] : []),
      ];
      if (isGrid || isScene) gridTracks.push(newTrack);
      const allAudios = [
        ...prev.filter((t) => t.type === "audio"),
        ...(!isVideo && !isText && !isCaption && !isEffect ? [newTrack] : []),
      ];

      captionTracks.sort((a, b) => {
        const numA = parseInt(a.id.replace(/\D/g, ""), 10) || 0;
        const numB = parseInt(b.id.replace(/\D/g, ""), 10) || 0;
        return numB - numA;
      });

      // Sort text tracks descending (text2, text1, text)
      textTracks.sort((a, b) => {
        const numA = parseInt(a.id.replace("text", ""), 10) || 0;
        const numB = parseInt(b.id.replace("text", ""), 10) || 0;
        return numB - numA;
      });

      // Sort effect tracks descending (fx2, fx1)
      effectTracks.sort((a, b) => {
        const numA = parseInt(a.id.replace(/\D/g, ""), 10) || 0;
        const numB = parseInt(b.id.replace(/\D/g, ""), 10) || 0;
        return numB - numA;
      });

      // Sort videos descending (v3, v2, v1)
      allVideos.sort((a, b) => {
        const numA = parseInt(a.id.replace("v", ""), 10) || 0;
        const numB = parseInt(b.id.replace("v", ""), 10) || 0;
        return numB - numA;
      });

      // Preserve existing relative order when trackOrderIds is active; otherwise sort ascending (a1, a2, a3)
      if (!trackOrderIdsRef.current || trackOrderIdsRef.current.length === 0) {
        allAudios.sort((a, b) => {
          const numA = parseInt(a.id.replace("a", ""), 10) || 0;
          const numB = parseInt(b.id.replace("a", ""), 10) || 0;
          return numA - numB;
        });
      }

      const combined = [...gridTracks, ...captionTracks, ...textTracks, ...effectTracks, ...allVideos, ...allAudios];
      const orderIds = trackOrderIdsRef.current;
      if (orderIds && orderIds.length > 0) {
        const orderIndex = (track: TimelineTrack): number => {
          const direct = orderIds.indexOf(track.id);
          if (direct !== -1) return direct;
          if (track.type === "audio") {
            let lastIdx = -1;
            orderIds.forEach((id, i) => {
              const sib = combined.find((t) => t.id === id);
              if (sib?.type === "audio") lastIdx = i;
            });
            return lastIdx !== -1 ? lastIdx + 0.5 : orderIds.length;
          }
          const firstSiblingIdx = orderIds.findIndex((id) => {
            const sib = combined.find((t) => t.id === id);
            return sib?.type === track.type;
          });
          return firstSiblingIdx !== -1 ? firstSiblingIdx - 0.5 : orderIds.length;
        };
        combined.sort((a, b) => orderIndex(a) - orderIndex(b));
      }
      return renumberTrackNames(combined);
    });
  }, []);

  const deletedTrackIdsRef = useRef<Set<string>>(new Set());

  // Automatically keep tracks in sync with any track ID referenced by clips and trackOrderIds
  useEffect(() => {
    const existingTrackIds = new Set(clips.map((c) => c.trackId).filter(Boolean));
    for (const id of Array.from(deletedTrackIdsRef.current)) {
      if (!existingTrackIds.has(id)) {
        deletedTrackIdsRef.current.delete(id);
      }
    }
    for (const tId of existingTrackIds) {
      if (deletedTrackIdsRef.current.has(tId)) continue;
      if (!tracks.some((t) => t.id === tId)) {
        const isCaption = tId.startsWith("caption");
        const isEffect = tId.startsWith("fx");
        const isText =
          !isCaption &&
          !isEffect &&
          (tId.startsWith("text") ||
            /^t\d+$/i.test(tId) ||
            clips.some((c) => c.trackId === tId && c.type === "text"));
        const isLayout = tId === "layout" || tId === "stage" || tId === "grid" || tId === "scene";
        const isVideo = isLayout || tId.startsWith("v");
        ensureTrackExists(
          tId,
          isCaption ? "caption" : isEffect ? "effect" : isText ? "text" : isVideo ? "video" : "audio"
        );
      }
    }
    const hasEmptyOptionalTrack = tracks.some(
      (t) => (t.id === "scene" || t.id === "grid") && !existingTrackIds.has(t.id)
    );
    if (hasEmptyOptionalTrack) {
      setTracks((prev) =>
        prev.filter((t) => !((t.id === "scene" || t.id === "grid") && !existingTrackIds.has(t.id)))
      );
    }
  }, [clips, tracks, ensureTrackExists]);

  useEffect(() => {
    if (!trackOrderIds || trackOrderIds.length === 0) return;
    setTracks((prev) => {
      const orderIndex = (track: TimelineTrack): number => {
        const direct = trackOrderIds.indexOf(track.id);
        if (direct !== -1) return direct;
        if (track.type === "audio") {
          let lastIdx = -1;
          trackOrderIds.forEach((id, i) => {
            const sib = prev.find((t) => t.id === id);
            if (sib?.type === "audio") lastIdx = i;
          });
          return lastIdx !== -1 ? lastIdx + 0.5 : trackOrderIds.length;
        }
        const firstSiblingIdx = trackOrderIds.findIndex((id) => {
          const sib = prev.find((t) => t.id === id);
          return sib?.type === track.type;
        });
        return firstSiblingIdx !== -1 ? firstSiblingIdx - 0.5 : trackOrderIds.length;
      };
      const sorted = [...prev].sort((a, b) => orderIndex(a) - orderIndex(b));
      const changed = sorted.some((t, i) => t.id !== prev[i]?.id);
      return changed ? sorted : prev;
    });
  }, [trackOrderIds]);

  const tracksScrollRef = useRef<HTMLDivElement | null>(null);
  const headersScrollRef = useRef<HTMLDivElement | null>(null);
  const lanesContainerRef = useRef<HTMLDivElement | null>(null);
  const syncingVerticalScrollRef = useRef(false);

  const [verticalZoom, setVerticalZoom] = useState(1);
  const [isZoomPadOpen, setIsZoomPadOpen] = useState(false);
  const zoomPadTriggerRef = useRef<HTMLButtonElement | null>(null);
  const zoomPadPopoverRef = useRef<HTMLDivElement | null>(null);
  const zoomPadAreaRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isZoomPadOpen) return;
    const handlePointerDownOutside = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        zoomPadPopoverRef.current?.contains(target) ||
        zoomPadTriggerRef.current?.contains(target)
      ) {
        return;
      }
      setIsZoomPadOpen(false);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsZoomPadOpen(false);
    };
    document.addEventListener("pointerdown", handlePointerDownOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDownOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isZoomPadOpen]);

  const updateZoomFromPad = useCallback((clientX: number, clientY: number) => {
    const pad = zoomPadAreaRef.current;
    if (!pad) return;
    const rect = pad.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const ny = Math.max(0, Math.min(1, 1 - (clientY - rect.top) / Math.max(1, rect.height)));
    const nextPx = Math.round(15 + nx * (120 - 15));
    const nextVert = Number((0.75 + ny * (1.75 - 0.75)).toFixed(2));
    setPixelsPerSecond(nextPx);
    setVerticalZoom(nextVert);
  }, [setPixelsPerSecond]);

  const HEADER_WIDTH = 212;
  const VIDEO_LANE_HEIGHT = Math.round(60 * verticalZoom);
  const AUDIO_LANE_HEIGHT = Math.round(44 * verticalZoom);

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
    const nowTime = currentTimeRef.current;
    const boundaries = clips
      .flatMap((c) => [c.start, c.start + c.duration])
      .filter((t) => t < nowTime - 0.05)
      .sort((a, b) => b - a);

    if (boundaries.length > 0) {
      onSeek(Number(boundaries[0].toFixed(3)));
    } else {
      onSeek(Math.max(0, Number((nowTime - 1).toFixed(3))));
    }
  };

  // Jump to next clip boundary or step forward
  const handleStepForward = () => {
    const nowTime = currentTimeRef.current;
    const boundaries = clips
      .flatMap((c) => [c.start, c.start + c.duration])
      .filter((t) => t > nowTime + 0.05)
      .sort((a, b) => a - b);

    if (boundaries.length > 0) {
      onSeek(Math.min(totalDuration, Number(boundaries[0].toFixed(3))));
    } else {
      onSeek(Math.min(totalDuration, Number((nowTime + 1).toFixed(3))));
    }
  };

  const formatCompactRangeTime = (sec: number) => {
    const safeSec = Math.max(0, sec);
    const mins = Math.floor(safeSec / 60);
    const secs = Math.floor(safeSec % 60);
    const tenths = Math.floor((safeSec - Math.floor(safeSec)) * 10);
    return `${mins}:${secs.toString().padStart(2, "0")}.${tenths}`;
  };

  // Ruler handler: Click seeks playhead; Drag selects a timeline time range directly
  const handleRulerPointerDown = (e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();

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

    const startClientX = e.clientX;
    const anchor = getSnappedSeekTime(e.clientX);
    let isDraggingRange = false;

    const onPointerMove = (ev: PointerEvent) => {
      if (!isDraggingRange && Math.abs(ev.clientX - startClientX) >= 4 && onSelectRange) {
        isDraggingRange = true;
      }
      if (isDraggingRange && onSelectRange) {
        const cur = getSnappedSeekTime(ev.clientX);
        const start = Math.min(anchor, cur);
        const end = Math.max(anchor, cur);
        onSelectRange({ start, end });
      }
    };

    const onPointerUp = (ev: PointerEvent) => {
      if (isDraggingRange && onSelectRange) {
        const cur = getSnappedSeekTime(ev.clientX);
        const start = Math.min(anchor, cur);
        const end = Math.max(anchor, cur);
        if (end - start < 0.05) {
          onSelectRange(null);
          onSeek(anchor);
        } else {
          onSelectRange({ start, end });
        }
      } else {
        // Plain click without drag -> seek playhead
        onSeek(anchor);
      }
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
  };

  const handleRangeEdgeDrag = (e: React.PointerEvent, edge: "start" | "end") => {
    if (!selectedRange || !onSelectRange) return;
    e.stopPropagation();
    e.preventDefault();
    const fixedAnchor = edge === "start" ? selectedRange.end : selectedRange.start;

    const onPointerMove = (ev: PointerEvent) => {
      const cur = Math.max(0, Math.min(totalDuration, getTimeFromPointer(ev.clientX)));
      const start = Math.min(fixedAnchor, cur);
      const end = Math.max(fixedAnchor, cur);
      onSelectRange({ start, end: Math.max(start + 0.05, end) });
    };

    const onPointerUp = () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
  };

  const activeSelectedClips = useMemo(
    () => clips.filter((c) => selectedClipIds.includes(c.id)),
    [clips, selectedClipIds]
  );
  const hasActiveRange = Boolean(selectedRange && selectedRange.end - selectedRange.start >= 0.05);
  const showSelectionPopover =
    (hasActiveRange || selectedClipIds.length > 1) && !activeDragClipId && !marqueeRect;

  const handleActionAddToChat = useCallback(() => {
    if (!onAddToChat) return;
    let targetClips = activeSelectedClips;
    let targetRange = hasActiveRange ? selectedRange : null;

    if (targetRange && targetClips.length === 0) {
      targetClips = clips.filter(
        (c) => c.start + c.duration > targetRange!.start && c.start < targetRange!.end
      );
    } else if (!targetRange && targetClips.length > 0) {
      const minStart = Math.min(...targetClips.map((c) => c.start));
      const maxEnd = Math.max(...targetClips.map((c) => c.start + c.duration));
      targetRange = { start: minStart, end: maxEnd };
    }

    onAddToChat({ range: targetRange, clips: targetClips });
    setIsCommentInputOpen(false);
  }, [activeSelectedClips, clips, hasActiveRange, onAddToChat, selectedRange]);

  const handleActionClearSelection = useCallback(() => {
    onSelectRange?.(null);
    if (onSelectClips) {
      onSelectClips([]);
    } else {
      onSelectClip("");
    }
    setIsCommentInputOpen(false);
    setCommentDraft("");
  }, [onSelectClip, onSelectClips, onSelectRange]);

  useEffect(() => {
    if (!showSelectionPopover) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || (e.target as HTMLElement)?.isContentEditable) {
        if (e.key === "Escape" && isCommentInputOpen) {
          setIsCommentInputOpen(false);
        }
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "c" || e.key === "C") {
        e.preventDefault();
        setIsCommentInputOpen(true);
      } else if (e.key === "a" || e.key === "A") {
        e.preventDefault();
        handleActionAddToChat();
      } else if (e.key === "Escape") {
        e.preventDefault();
        handleActionClearSelection();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showSelectionPopover, isCommentInputOpen, handleActionAddToChat, handleActionClearSelection]);

  // Resolve which track lane pointer is hovering over, or auto-allocate a new track if hovered at boundary
  const resolveTrackAndHover = useCallback(
    (
      clientY: number,
      mediaType: "video" | "audio" | "image" | "caption" | "text" | "effect" | "adjustment" | "stage" | "code" | "shader" | "scene" = "video"
    ) => {
      if (mediaType === "scene") {
        const sceneTrack = tracks.find((t) => t.id === "scene");
        if (!sceneTrack) {
          return { trackId: "new-scene", isNew: true, label: "Scene", resolvedNewTrackId: "scene" } as any;
        }
        return { trackId: sceneTrack.id, isNew: false, label: sceneTrack.name };
      }
      const requiredKind = getTrackKindForClipType(mediaType);
      if (!lanesContainerRef.current) {
        const defaultId = getDefaultTrackIdForKind(requiredKind);
        const existing = tracks.find((t) => t.id === defaultId) ?? tracks.find((t) => t.type === requiredKind);
        return {
          trackId: existing?.id ?? defaultId,
          isNew: false,
          label: existing?.name ?? (requiredKind === "audio" ? "Audio 1" : requiredKind === "caption" ? "Captions" : requiredKind === "text" ? "Text" : requiredKind === "effect" ? "Effects" : "Track 1"),
        };
      }
      const containerRect = lanesContainerRef.current.getBoundingClientRect();
      const relativeY = clientY - containerRect.top;

      if (requiredKind === "caption" || requiredKind === "text" || requiredKind === "effect") {
        const matchingTracks = tracks.filter((t) => t.type === requiredKind);
        if (matchingTracks.length === 0) {
          return {
            trackId: getDefaultTrackIdForKind(requiredKind),
            isNew: false,
            label: requiredKind === "caption" ? "Captions" : requiredKind === "text" ? "Text" : "Effects",
          };
        }
        const firstAudioIdx = tracks.findIndex((t) => t.type === "audio");
        let audioDividerY = Number.POSITIVE_INFINITY;
        if (firstAudioIdx >= 0) {
          audioDividerY = 0;
          for (let i = 0; i < firstAudioIdx; i++) {
            audioDividerY += tracks[i].type === "video" ? VIDEO_LANE_HEIGHT : AUDIO_LANE_HEIGHT;
          }
        }
        // Never cross past the audio divider into the audio section.
        if (relativeY >= audioDividerY) {
          const fallback = matchingTracks[matchingTracks.length - 1];
          return { trackId: fallback.id, isNew: false, label: fallback.name };
        }
        const firstIdx = tracks.findIndex((t) => t.type === requiredKind);
        let topOffset = 0;
        for (let i = 0; i < firstIdx; i++) {
          topOffset += tracks[i].type === "video" ? VIDEO_LANE_HEIGHT : AUDIO_LANE_HEIGHT;
        }
        const relY = relativeY - topOffset;
        const sectionHeight = matchingTracks.length * AUDIO_LANE_HEIGHT;
        if (relY < -8 || relY >= sectionHeight + 8) {
          const prefix = requiredKind === "caption" ? "captions" : requiredKind === "text" ? "text" : "fx";
          const maxNum = matchingTracks.reduce((max, t) => {
            const n = parseInt(t.id.replace(/\D/g, ""), 10);
            return Number.isFinite(n) && n > max ? n : max;
          }, 0);
          const nextNum = maxNum + 1;
          return {
            trackId: `new-${requiredKind}`,
            isNew: true,
            label: requiredKind === "caption" ? `Captions ${nextNum}` : requiredKind === "text" ? `Text ${nextNum}` : `Effects ${nextNum}`,
            resolvedNewTrackId: `${prefix}${nextNum}`,
          } as any;
        }
        const idx = Math.min(
          matchingTracks.length - 1,
          Math.max(0, Math.floor(relY / AUDIO_LANE_HEIGHT))
        );
        const target = matchingTracks[idx];
        return { trackId: target.id, isNew: false, label: target.name };
      }

      if (requiredKind === "video") {
        const videoTracks = tracks.filter((t) => t.type === "video");
        const firstVideoIdx = tracks.findIndex((t) => t.type === "video");
        let videoTopOffset = 0;
        for (let i = 0; i < (firstVideoIdx >= 0 ? firstVideoIdx : 0); i++) {
          videoTopOffset += tracks[i].type === "video" ? VIDEO_LANE_HEIGHT : AUDIO_LANE_HEIGHT;
        }
        if (videoTracks.length === 0) {
          const nextNum = 1;
          return { trackId: "new-video", isNew: true, label: `Track ${nextNum}` };
        }
        if (relativeY < videoTopOffset + 6) {
          const nextNum = videoTracks.length + 1;
          return { trackId: "new-video", isNew: true, label: `Track ${nextNum}` };
        }
        const videoTotalHeight = videoTracks.length * VIDEO_LANE_HEIGHT;
        if (relativeY >= videoTopOffset + 6 && relativeY < videoTopOffset + videoTotalHeight - 6) {
          const relVideoY = relativeY - videoTopOffset;
          const idx = Math.min(
            videoTracks.length - 1,
            Math.max(0, Math.floor(relVideoY / VIDEO_LANE_HEIGHT))
          );
          const localInLane = relVideoY - idx * VIDEO_LANE_HEIGHT;
          // Seam between two video tracks -> offer creating a new track line right there
          if (idx > 0 && localInLane <= 6) {
            const nextNum = videoTracks.length + 1;
            return {
              trackId: "new-video",
              isNew: true,
              label: `Track ${nextNum}`,
              resolvedNewTrackId: `v${nextNum}`,
            } as any;
          }
          const target = videoTracks[idx];
          return { trackId: target.id, isNew: false, label: target.name };
        }
        const nextNum = videoTracks.length + 1;
        return {
          trackId: "new-video-bottom",
          isNew: true,
          label: `Track ${nextNum}`,
          resolvedNewTrackId: `v${nextNum}`,
        } as any;
      }

      // Audio
      const audioTracks = tracks.filter((t) => t.type === "audio");
      const firstAudioIdx = tracks.findIndex((t) => t.type === "audio");
      let audioTopOffset = 0;
      for (let i = 0; i < (firstAudioIdx >= 0 ? firstAudioIdx : tracks.length); i++) {
        audioTopOffset += tracks[i].type === "video" ? VIDEO_LANE_HEIGHT : AUDIO_LANE_HEIGHT;
      }
      const audioTotalHeight = audioTracks.length * AUDIO_LANE_HEIGHT;
      const totalHeight = audioTopOffset + audioTotalHeight;

      const maxAudioNum = audioTracks.reduce((max, t) => {
        const n = parseInt(t.id.replace(/^a/, ""), 10);
        return Number.isFinite(n) && n > max ? n : max;
      }, 0);
      const nextAudioNum = Math.max(audioTracks.length, maxAudioNum) + 1;

      if (audioTracks.length === 0 || relativeY >= totalHeight + 2) {
        return {
          trackId: "new-audio",
          isNew: true,
          label: `Audio ${nextAudioNum}`,
          resolvedNewTrackId: `a${nextAudioNum}`,
        } as any;
      }
      if (relativeY >= audioTopOffset && relativeY < totalHeight + 2) {
        const relAudioY = relativeY - audioTopOffset;
        const idx = Math.min(audioTracks.length - 1, Math.max(0, Math.floor(relAudioY / AUDIO_LANE_HEIGHT)));
        const target = audioTracks[idx];
        return { trackId: target.id, isNew: false, label: target.name };
      }
      return {
        trackId: audioTracks[0]?.id || "a1",
        isNew: false,
        label: audioTracks[0]?.name || "Audio 1",
      };
    },
    [tracks, VIDEO_LANE_HEIGHT, AUDIO_LANE_HEIGHT]
  );

  // Backward compatibility wrapper
  const getTrackFromPointerY = useCallback(
    (clientY: number, fallbackType?: string) => {
      const kind = getTrackKindForClipType(fallbackType);
      const res = resolveTrackAndHover(clientY, (fallbackType || "video") as any);
      if (res.isNew) {
        const nextId =
          (res as any).resolvedNewTrackId ||
          (res.trackId === "new-video" || res.trackId === "new-video-bottom"
            ? `v${tracks.filter((t) => t.type === "video").length + 1}`
            : res.trackId === "new-scene"
            ? "scene"
            : `a${tracks.filter((t) => t.type === "audio").length + 1}`);
        ensureTrackExists(nextId, kind);
        return nextId;
      }
      const resolved = resolveCompatibleTrackId({
        nodeType: fallbackType,
        preferredTrackId: res.trackId,
        tracks,
      });
      ensureTrackExists(resolved, kind);
      return resolved;
    },
    [resolveTrackAndHover, tracks, ensureTrackExists]
  );

  // Add Dynamic Track (used by Drag-to-Create and exposed to AI agents)
  const isMotionPresetDrag = useCallback(
    (e: React.DragEvent) =>
      Boolean(getGlobalDraggedMotion()) ||
      Array.from(e.dataTransfer.types || []).includes("application/x-motion-preset"),
    []
  );

  const resolveMotionTargetTrack = useCallback(
    (clientY: number, explicitTrackId?: string) => {
      if (explicitTrackId) return explicitTrackId;
      if (!lanesContainerRef.current) return "layout";
      const containerRect = lanesContainerRef.current.getBoundingClientRect();
      const relativeY = clientY - containerRect.top;
      if (relativeY < 18) return "layout";
      const res = resolveTrackAndHover(clientY, "video");
      return res.isNew ? "layout" : res.trackId;
    },
    [resolveTrackAndHover]
  );

  // Only allow snapping to true cut seams between two adjacent visual clips on the same track
  const snapMotionDropTime = useCallback(
    (rawTime: number, trackId: string): number | null => {
      const pool = clips.filter(
        (c) =>
          c.type !== "audio" &&
          c.type !== "stage" &&
          c.trackId !== "layout" &&
          (trackId === "layout" || c.trackId === trackId)
      );
      const cutSeams: number[] = [];
      for (const prev of pool) {
        const prevEnd = prev.start + prev.duration;
        const hasAdjacentNext = pool.some((next) => isAdjacentCut(prev, next));
        if (hasAdjacentNext) {
          cutSeams.push(prevEnd);
        }
      }
      if (cutSeams.length === 0) return null;

      let bestTime: number | null = null;
      let bestDist = 1.0;
      for (const seam of cutSeams) {
        const d = Math.abs(seam - rawTime);
        if (d < bestDist) {
          bestDist = d;
          bestTime = seam;
        }
      }
      return bestTime;
    },
    [clips]
  );

  const handleMotionDrop = useCallback(
    (e: React.DragEvent, explicitTrackId?: string) => {
      const globalMotion = getGlobalDraggedMotion();
      const raw = e.dataTransfer.getData("application/x-motion-preset");
      if (!globalMotion && !raw) return false;
      try {
        const preset = globalMotion || JSON.parse(raw);
        const targetTrackId = resolveMotionTargetTrack(e.clientY, explicitTrackId);
        const timeSec = snapMotionDropTime(getTimeFromPointer(e.clientX), targetTrackId);
        if (timeSec === null) {
          toast.info("Drop motion between two adjacent clips on the timeline");
          clearGlobalDraggedMotion();
          return true;
        }
        onDropMotionPreset?.(preset, timeSec, targetTrackId);
        clearGlobalDraggedMotion();
        return true;
      } catch {
        clearGlobalDraggedMotion();
        return false;
      }
    },
    [getTimeFromPointer, resolveMotionTargetTrack, snapMotionDropTime, onDropMotionPreset]
  );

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
    (trackId: string, notifyParent = true) => {
      const target = tracks.find((t) => t.id === trackId);
      if (!target) return;

      const isOverlayTrack = target.type === "text" || target.type === "caption" || target.type === "effect";
      const sameTypeTracks = tracks.filter((t) => t.type === target.type);
      if (!isOverlayTrack && sameTypeTracks.length <= 1) {
        toast.info(`Cannot delete the only ${target.type} track`);
        return;
      }

      deletedTrackIdsRef.current.add(trackId);
      setTracks((prev) => renumberTrackNames(prev.filter((t) => t.id !== trackId)));
      if (notifyParent) {
        onDeleteTrack?.(trackId);
      }
    },
    [tracks, onDeleteTrack]
  );

  const { setNodeRef: setTimelineDroppableRef } = useDroppable({ id: "timeline-canvas" });
  const setTracksScrollNodeRef = useCallback(
    (node: HTMLDivElement | null) => {
      tracksScrollRef.current = node;
      setTimelineDroppableRef(node);
    },
    [setTimelineDroppableRef]
  );

  // Expose timeline utilities and AI actions globally
  useEffect(() => {
    if (typeof window !== "undefined") {
      (window as any).__TIMELINE_TIME_FROM_X__ = getTimeFromPointer;
      (window as any).__TIMELINE_RESOLVE_TRACK__ = resolveTrackAndHover;
      (window as any).__TIMELINE_SET_HOVER_TRACK__ = setHoverDropTrackId;
      (window as any).__TIMELINE_ENSURE_TRACK__ = ensureTrackExists;
      (window as any).__TIMELINE_DELETE_TRACK__ = handleDeleteTrack;
      (window as any).__TIMELINE_SET_MOTION_GUIDE__ = (clientX: number | null, trackId?: string | null) => {
        if (clientX === null) {
          setMotionDropGuideTime(null);
          return;
        }
        const snapped = snapMotionDropTime(getTimeFromPointer(clientX), trackId || "layout");
        setMotionDropGuideTime(snapped);
      };
      (window as any).__TIMELINE_DROP_MOTION__ = (preset: any, clientX: number, trackId?: string) => {
        const targetTrackId = trackId || resolveMotionTargetTrack(0);
        const timeSec = snapMotionDropTime(getTimeFromPointer(clientX), targetTrackId);
        if (timeSec === null) {
          toast.info("Drop motion between two adjacent clips on the timeline");
          setMotionDropGuideTime(null);
          return;
        }
        onDropMotionPreset?.(preset, timeSec, targetTrackId);
        setMotionDropGuideTime(null);
      };
      (window as any).__AI_CREATE_TRACK__ = handleAddTrack;
      (window as any).__AI_DELETE_TRACK__ = handleDeleteTrack;
      (window as any).__TIMELINE_FILL_PLACEHOLDER__ = (clipId: string, media: any) => {
        onFillPlaceholderClip?.(clipId, media);
      };
    }
    return () => {
      if (typeof window !== "undefined") {
        delete (window as any).__TIMELINE_TIME_FROM_X__;
        delete (window as any).__TIMELINE_RESOLVE_TRACK__;
        delete (window as any).__TIMELINE_SET_HOVER_TRACK__;
        delete (window as any).__TIMELINE_ENSURE_TRACK__;
        delete (window as any).__TIMELINE_DELETE_TRACK__;
        delete (window as any).__TIMELINE_SET_MOTION_GUIDE__;
        delete (window as any).__TIMELINE_DROP_MOTION__;
        delete (window as any).__AI_CREATE_TRACK__;
        delete (window as any).__AI_DELETE_TRACK__;
        delete (window as any).__TIMELINE_FILL_PLACEHOLDER__;
      }
    };
  }, [getTimeFromPointer, resolveTrackAndHover, ensureTrackExists, handleAddTrack, handleDeleteTrack, snapMotionDropTime, resolveMotionTargetTrack, onDropMotionPreset, onFillPlaceholderClip]);

  // Scroll newly selected clip into view only when selection changes and the clip is completely off-screen
  const lastAutoScrolledIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!selectedClipId || !tracksScrollRef.current) {
      lastAutoScrolledIdRef.current = null;
      return;
    }
    if (lastAutoScrolledIdRef.current === selectedClipId) return;
    if (activeDragClipId !== null || isScrubbing) return;
    const clip = clips.find((c) => c.id === selectedClipId);
    if (!clip) return;
    lastAutoScrolledIdRef.current = selectedClipId;
    const clipLeft = clip.start * pixelsPerSecond;
    const clipRight = (clip.start + clip.duration) * pixelsPerSecond;
    const container = tracksScrollRef.current;
    const viewLeft = container.scrollLeft;
    const viewRight = viewLeft + container.clientWidth;

    if (clipRight < viewLeft || clipLeft > viewRight) {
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
    setIsTrimming(true);
    const captureEl = lanesContainerRef.current ?? (e.currentTarget as HTMLElement);
    try {
      captureEl.setPointerCapture(e.pointerId);
    } catch {}

    const isMulti = e.metaKey || e.ctrlKey;
    const activeSelection = selectedClipIds.length > 0 ? selectedClipIds : (selectedClipId ? [selectedClipId] : []);
    const wasSelected = activeSelection.includes(clip.id);

    if (isMulti) {
      if (onToggleSelectClip) {
        onToggleSelectClip(clip.id, true);
      } else if (onSelectClips) {
        onSelectClips(
          wasSelected
            ? activeSelection.filter((id) => id !== clip.id)
            : [...activeSelection, clip.id]
        );
      }
      // If toggling off, do not start dragging
      if (wasSelected) return;
    } else if (!wasSelected || activeSelection.length === 1) {
      if (onSelectClips) {
        onSelectClips([clip.id]);
      } else if (onToggleSelectClip) {
        onToggleSelectClip(clip.id, false);
      } else {
        onSelectClip(clip.id);
      }
    }

    const dragIds = isMulti
      ? Array.from(new Set([...activeSelection, clip.id]))
      : wasSelected
      ? activeSelection
      : [clip.id];
    const dragGroup = clips.filter((c) => dragIds.includes(c.id));
    const initialStarts = new Map<string, number>();
    for (const c of dragGroup) {
      initialStarts.set(c.id, c.start);
    }

    setActiveDragClipId(clip.id);

    const startX = e.clientX;
    const startY = e.clientY;
    const initialStart = clip.start;
    const minGroupStart = Math.min(...dragGroup.map((c) => initialStarts.get(c.id) ?? c.start));
    const initialScrollLeft = tracksScrollRef.current ? tracksScrollRef.current.scrollLeft : 0;
    const clipNodeType =
      clip.type === "adjustment" && clip.effectConfig ? "effect" : clip.type;
    const clipTrackKind = getTrackKindForClipType(clipNodeType);
    let rafId: number | null = null;
    let hasMoved = false;
    let didRecordHistory = false;
    let pendingUpdates: Array<{ id: string; updates: Partial<TimelineClip> }> | null = null;
    let pendingPrimaryTrackId: string | undefined = undefined;

    const buildGroupUpdates = (deltaSec: number, resolvedTrackId: string): Array<{ id: string; updates: Partial<TimelineClip> }> => {
      return resolveClipGroupMove({
        clips,
        tracks,
        movingClips: dragGroup,
        initialStarts,
        primaryClipId: clip.id,
        deltaSec,
        hoveredTrackId: resolvedTrackId,
      });
    };

    const onPointerMove = (ev: PointerEvent) => {
      const currentScrollLeft = tracksScrollRef.current ? tracksScrollRef.current.scrollLeft : 0;
      const scrollDiff = currentScrollLeft - initialScrollLeft;
      const deltaX = (ev.clientX - startX) + scrollDiff;
      const deltaY = ev.clientY - startY;
      if (!hasMoved && (Math.abs(deltaX) > 2 || Math.abs(deltaY) > 2)) {
        hasMoved = true;
        if (!didRecordHistory) {
          didRecordHistory = true;
          onBeginClipDrag?.();
        }
      }
      const deltaSec = deltaX / pixelsPerSecond;
      let nextStart = Math.max(0, Number((initialStart + deltaSec).toFixed(3)));
      let currentSnapGuide: number | null = null;

      // Multi-point Snapping (Magnetic snap to clip edges, playhead, and zero)
      if (snapEnabled) {
        const snapThreshold = 10 / pixelsPerSecond;
        for (const other of clips) {
          if (dragIds.includes(other.id)) continue;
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
        const playheadTime = currentTimeRef.current;
        if (Math.abs(nextStart - playheadTime) < snapThreshold) {
          nextStart = playheadTime;
          currentSnapGuide = playheadTime;
        }
        // Snap end to playhead
        if (Math.abs(nextStart + clip.duration - playheadTime) < snapThreshold) {
          nextStart = Math.max(0, Number((playheadTime - clip.duration).toFixed(3)));
          currentSnapGuide = playheadTime;
        }
        // Snap start to 0
        if (Math.abs(nextStart) < snapThreshold) {
          nextStart = 0;
          currentSnapGuide = 0;
        }
      }

      setSnapGuideTime(currentSnapGuide);

      // Resolve hover track lane with boundary awareness (drag to create new track for video/audio only)
      const res = resolveTrackAndHover(ev.clientY, (clipNodeType ?? clipTrackKind) as any);
      setHoverDropTrackId(res.trackId);

      const resolvedTrackId = res.isNew
        ? (res as any).resolvedNewTrackId
          ? (res as any).resolvedNewTrackId
          : clipTrackKind === "audio"
          ? `a${tracks.filter((t) => t.type === "audio").length + 1}`
          : clipTrackKind === "video"
          ? `v${tracks.filter((t) => t.type === "video").length + 1}`
          : resolveCompatibleTrackId({ nodeType: clipNodeType, fallbackTrackId: clip.trackId, tracks })
        : resolveCompatibleTrackId({
            nodeType: clipNodeType,
            preferredTrackId: res.trackId,
            fallbackTrackId: clip.trackId,
            tracks,
          });

      pendingPrimaryTrackId = resolvedTrackId;
      const effectiveDelta = Math.max(-minGroupStart, nextStart - initialStart);
      pendingUpdates = buildGroupUpdates(effectiveDelta, resolvedTrackId);

      if (!rafId) {
        rafId = requestAnimationFrame(() => {
          if (pendingUpdates) {
            // Only update `start` mid-drag so changing `trackId` never unmounts the dragged clip DOM node
            const liveUpdates = pendingUpdates.map(({ id, updates }) => ({
              id,
              updates: updates.start !== undefined ? { start: updates.start } : {},
            }));
            if (onUpdateClips) {
              onUpdateClips(liveUpdates);
            } else {
              for (const item of liveUpdates) {
                if (item.updates.start !== undefined) {
                  onUpdateClip?.(item.id, item.updates);
                }
              }
            }
          }
          rafId = null;
        });
      }
    };

    const cleanupClipDrag = () => {
      try {
        captureEl.releasePointerCapture(e.pointerId);
      } catch {}
      if (rafId) cancelAnimationFrame(rafId);
      setActiveDragClipId(null);
      setHoverDropTrackId(null);
      setSnapGuideTime(null);
      setIsTrimming(false);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", cleanupClipDrag);
      window.removeEventListener("blur", cleanupClipDrag);
    };

    const onPointerUp = () => {
      try {
        captureEl.releasePointerCapture(e.pointerId);
      } catch {}
      if (rafId) cancelAnimationFrame(rafId);

      if (pendingUpdates && hasMoved) {
        if (pendingPrimaryTrackId) {
          ensureTrackExists(pendingPrimaryTrackId, clipTrackKind);
        }
        for (const item of pendingUpdates) {
          if (item.updates.trackId) {
            const movedClip = dragGroup.find((c) => c.id === item.id);
            ensureTrackExists(item.updates.trackId, getTrackKindForClipType(movedClip?.type));
          }
        }
        if (onUpdateClips) {
          onUpdateClips(pendingUpdates);
        } else {
          for (const item of pendingUpdates) {
            onUpdateClip?.(item.id, item.updates);
          }
        }
      } else if (!hasMoved && !isMulti && wasSelected && activeSelection.length > 1) {
        // Clicking an already-selected clip without dragging selects only that clip
        if (onSelectClips) {
          onSelectClips([clip.id]);
        } else {
          onSelectClip(clip.id);
        }
      }

      setActiveDragClipId(null);
      setHoverDropTrackId(null);
      setSnapGuideTime(null);
      setIsTrimming(false);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", cleanupClipDrag);
      window.removeEventListener("blur", cleanupClipDrag);
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", cleanupClipDrag);
    window.addEventListener("blur", cleanupClipDrag);
  };

  // Marquee (Rubber-Band) Selection Handler on Empty Timeline Canvas
  const handleMarqueePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const container = lanesContainerRef.current;
    if (!container) return;

    const isAdditive = e.metaKey || e.ctrlKey || e.shiftKey;
    const baseSelected = new Set<string>(
      isAdditive
        ? selectedClipIds.length > 0
          ? selectedClipIds
          : selectedClipId
          ? [selectedClipId]
          : []
        : []
    );

    const startRect = container.getBoundingClientRect();
    const startScrollLeft = tracksScrollRef.current ? tracksScrollRef.current.scrollLeft : 0;
    const startScrollTop = tracksScrollRef.current ? tracksScrollRef.current.scrollTop : 0;
    const originX = e.clientX - startRect.left;
    const originY = e.clientY - startRect.top;

    let hasDragged = false;

    const onPointerMove = (ev: PointerEvent) => {
      const curRect = container.getBoundingClientRect();
      const curScrollLeft = tracksScrollRef.current ? tracksScrollRef.current.scrollLeft : 0;
      const curScrollTop = tracksScrollRef.current ? tracksScrollRef.current.scrollTop : 0;
      const curX = ev.clientX - curRect.left + (curScrollLeft - startScrollLeft) * 0;
      const curY = ev.clientY - curRect.top + (curScrollTop - startScrollTop) * 0;

      if (!hasDragged && Math.hypot(curX - originX, curY - originY) < 4) {
        return;
      }
      hasDragged = true;

      const left = Math.max(0, Math.min(originX, curX));
      const top = Math.max(0, Math.min(originY, curY));
      const right = Math.max(originX, curX);
      const bottom = Math.max(originY, curY);
      const rect = { left, top, width: right - left, height: bottom - top };
      setMarqueeRect(rect);

      // AABB intersection against all rendered clips in container coordinates
      const nextSelected = new Set<string>(baseSelected);
      const clipEls = container.querySelectorAll<HTMLElement>("[data-clip-id]");
      clipEls.forEach((el) => {
        const id = el.getAttribute("data-clip-id");
        if (!id) return;
        const r = el.getBoundingClientRect();
        const cLeft = r.left - curRect.left;
        const cTop = r.top - curRect.top;
        const cRight = cLeft + r.width;
        const cBottom = cTop + r.height;

        const intersects =
          cLeft < rect.left + rect.width &&
          cRight > rect.left &&
          cTop < rect.top + rect.height &&
          cBottom > rect.top;

        if (intersects) {
          nextSelected.add(id);
        }
      });

      const nextArr = Array.from(nextSelected);
      if (onSelectClips) {
        onSelectClips(nextArr);
      } else if (nextArr.length > 0) {
        onSelectClip(nextArr[nextArr.length - 1]);
      } else {
        onSelectClip("");
      }
    };

    const onPointerUp = (ev: PointerEvent) => {
      if (!hasDragged && !isAdditive) {
        if (onSelectClips) {
          onSelectClips([]);
        } else {
          onSelectClip("");
        }
        onSeek(getTimeFromPointer(ev.clientX));
      }
      setMarqueeRect(null);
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
    setIsTrimming(true);
    const captureEl = lanesContainerRef.current ?? (e.currentTarget as HTMLElement);
    try {
      captureEl.setPointerCapture(e.pointerId);
    } catch {}
    onSelectClip(clip.id);

    const startX = e.clientX;
    const initialStart = clip.start;
    const initialDuration = clip.duration;
    let trimRafId: number | null = null;
    let pendingTrim: Partial<TimelineClip> | null = null;
    let didRecordTrimHistory = false;

    const onPointerMove = (ev: PointerEvent) => {
      if (!didRecordTrimHistory) {
        didRecordTrimHistory = true;
        onBeginClipDrag?.();
      }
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
          const playheadTime = currentTimeRef.current;
          if (Math.abs(newStart - playheadTime) < snapThreshold) {
            newStart = playheadTime;
            currentSnapGuide = playheadTime;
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
          const playheadTime = currentTimeRef.current;
          if (Math.abs(newEnd - playheadTime) < snapThreshold) {
            newEnd = playheadTime;
            currentSnapGuide = playheadTime;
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
            onUpdateClip?.(clip.id, pendingTrim, false);
          }
          trimRafId = null;
        });
      }
    };

    const onPointerUp = () => {
      if (trimRafId) cancelAnimationFrame(trimRafId);
      if (pendingTrim) {
        onUpdateClip?.(clip.id, pendingTrim, false);
      }
      setSnapGuideTime(null);
      setIsTrimming(false);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
  };

  // Zoom Fit + Centered Zoom
  const applyTimelineZoom = useCallback((computeNext: (prev: number) => number) => {
    setPixelsPerSecond((prev) => {
      const next = Math.max(2, Math.min(120, Number(computeNext(prev).toFixed(1))));
      const scroller = tracksScrollRef.current;
      if (scroller && next !== prev) {
        const anchorTime = currentTimeRef.current;
        requestAnimationFrame(() => {
          const targetX = anchorTime * next;
          scroller.scrollLeft = Math.max(0, targetX - scroller.clientWidth * 0.4);
        });
      }
      return next;
    });
  }, []);

  const handleFit = useCallback(() => {
    if (!tracksScrollRef.current) return;
    const availableWidth = tracksScrollRef.current.clientWidth - 40;
    const idealScale = Math.max(2, Math.min(100, availableWidth / Math.max(10, totalDuration)));
    setPixelsPerSecond(Number(idealScale.toFixed(1)));
  }, [totalDuration]);

  useEffect(() => {
    const onToggleSnap = () => setSnapEnabled((p) => !p);
    const onZoomEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<{ delta?: number; fit?: boolean; reset?: boolean }>).detail;
      if (!detail) return;
      if (detail.fit) {
        handleFit();
      } else if (detail.reset) {
        applyTimelineZoom(() => 45);
      } else if (typeof detail.delta === "number") {
        applyTimelineZoom((s) => s + detail.delta!);
      }
    };
    window.addEventListener("loupe-toggle-snap", onToggleSnap);
    window.addEventListener("loupe-timeline-zoom", onZoomEvent);
    return () => {
      window.removeEventListener("loupe-toggle-snap", onToggleSnap);
      window.removeEventListener("loupe-timeline-zoom", onZoomEvent);
    };
  }, [applyTimelineZoom, handleFit]);

  // Toggle Track Property
  const toggleTrackProperty = (trackId: string, prop: "muted" | "locked" | "hidden") => {
    setTracks((prev) =>
      prev.map((t) => (t.id === trackId ? { ...t, [prop]: !t[prop] } : t))
    );
    onToggleTrackProperty?.(trackId, prop);
  };

  const setTrackDuckRole = (trackId: string, role: "off" | "anchor" | "follower") => {
    setTracks((prev) =>
      prev.map((t) => (t.id === trackId ? { ...t, duckRole: role } : t))
    );
    onSetTrackDuckRole?.(trackId, role);
    setOpenDuckMenu(null);
  };

  // Pre-group clips by track via useMemo to avoid O(tracks * clips) filtering on every render
  const clipsByTrackMap = useMemo(() => {
    const map = new Map<string, TimelineClip[]>();
    for (const t of tracks) {
      map.set(t.id, []);
    }
    const hasV2 = tracks.some((t) => t.id === "v2");
    const defaultTextTrack = tracks.find((t) => t.type === "text" || t.id.startsWith("text"));
    const defaultCaptionTrack = tracks.find((t) => t.type === "caption" || t.id.startsWith("caption"));
    const defaultEffectTrack = tracks.find((t) => t.type === "effect" || t.id.startsWith("fx"));
    for (const c of clips) {
      let targetTrackId: string | undefined;
      if (c.trackId) {
        if (map.has(c.trackId)) {
          targetTrackId = c.trackId;
        } else if (c.type === "caption" && defaultCaptionTrack && map.has(defaultCaptionTrack.id)) {
          targetTrackId = defaultCaptionTrack.id;
        } else if (c.type === "effect" && defaultEffectTrack && map.has(defaultEffectTrack.id)) {
          targetTrackId = defaultEffectTrack.id;
        } else if (c.type === "text" && defaultTextTrack && map.has(defaultTextTrack.id)) {
          targetTrackId = defaultTextTrack.id;
        } else if (
          !hasV2 &&
          (c.trackId === "fx" || c.trackId === "grade" || c.trackId === "captions") &&
          map.has("v1")
        ) {
          targetTrackId = "v1";
        }
      } else {
        if (c.type === "caption" && defaultCaptionTrack) {
          targetTrackId = defaultCaptionTrack.id;
        } else if (c.type === "effect" && defaultEffectTrack) {
          targetTrackId = defaultEffectTrack.id;
        } else if (c.type === "text" && defaultTextTrack) {
          targetTrackId = defaultTextTrack.id;
        } else {
          targetTrackId = c.type === "audio" ? "a1" : "v1";
        }
      }
      if (targetTrackId && map.has(targetTrackId)) {
        map.get(targetTrackId)!.push(c);
      }
    }
    return map;
  }, [clips, tracks]);

  // Timeline width
  const timelineContentWidth = Math.max(1200, totalDuration * pixelsPerSecond + 300);

  // Ruler ticks (scaled cleanly for long timelines + viewport-culled)
  const rulerStep =
    pixelsPerSecond < 5
      ? 30
      : pixelsPerSecond < 10
      ? 15
      : pixelsPerSecond < 25
      ? 5
      : pixelsPerSecond < 50
      ? 2
      : 1;
  const numMarkers = Math.ceil(totalDuration / rulerStep);
  const firstVisibleMarker = Math.max(
    0,
    Math.floor((scrollViewport.left - 240) / Math.max(1, rulerStep * pixelsPerSecond))
  );
  const lastVisibleMarker = Math.min(
    numMarkers - 1,
    Math.ceil((scrollViewport.left + scrollViewport.width + 240) / Math.max(1, rulerStep * pixelsPerSecond))
  );
  const visibleMarkerIndices: number[] = [];
  for (let idx = firstVisibleMarker; idx <= lastVisibleMarker; idx++) {
    visibleMarkerIndices.push(idx);
  }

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
        <div className="@container h-10 border-b border-white/[0.06] bg-[#0d0e13] px-2.5 flex items-center justify-between gap-2 text-xs shrink-0 select-none min-w-0 overflow-x-auto scrollbar-thin">
          {/* Left Toolbar Controls */}
          <div className="flex items-center gap-1 shrink-0">
            {/* Undo */}
            {onUndo && (
              <ActionTooltip title="Undo" shortcut="⌘Z">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={onUndo}
                  disabled={!canUndo}
                  className="h-7 w-7 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] active:scale-95 disabled:opacity-30 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.5} />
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
                  className="h-7 w-7 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] active:scale-95 disabled:opacity-30 cursor-pointer"
                >
                  <RotateCw className="w-3.5 h-3.5" strokeWidth={1.5} />
                </Button>
              </ActionTooltip>
            )}

            {/* Elapsed / Total Indicator */}
            <div className="flex items-center gap-1 px-2 h-7 rounded-md text-[11px] font-mono text-zinc-200 bg-[#14161d] border border-white/[0.07] ml-0.5 tabular-nums">
              <span ref={elapsedRef}>{formatElapsed(currentTime)}</span>
              <span className="text-zinc-600">/</span>
              <span className="text-zinc-500">{formatElapsed(totalDuration)}</span>
            </div>

            <Separator orientation="vertical" className="hidden @[860px]:block h-4 bg-white/[0.08] mx-1" />

            {/* In / Out Range Toggle [ ] */}
            {onSelectRange && (
              <ActionTooltip
                title={
                  hasActiveRange
                    ? "Clear In / Out Range"
                    : selectedClipId
                    ? "Mark In / Out Range on Selected Clip"
                    : "Mark In / Out Range at Playhead"
                }
              >
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => {
                    if (hasActiveRange) {
                      onSelectRange(null);
                      return;
                    }
                    const selClip = selectedClipId
                      ? clips.find((c) => c.id === selectedClipId)
                      : null;
                    if (selClip) {
                      onSelectRange({
                        start: Number(selClip.start.toFixed(3)),
                        end: Number((selClip.start + selClip.duration).toFixed(3)),
                      });
                      return;
                    }
                    const start = Number(Math.max(0, currentTimeRef.current).toFixed(3));
                    const span = Math.max(1, Math.min(4, Math.max(1, totalDuration - start)));
                    onSelectRange({
                      start,
                      end: Number((start + span).toFixed(3)),
                    });
                  }}
                  aria-label={hasActiveRange ? "Clear In / Out Range" : "Mark In / Out Range"}
                  className={`inline-flex px-1.5 h-7 rounded-md text-[11px] font-mono transition active:scale-95 cursor-pointer ${
                    hasActiveRange
                      ? "bg-white/[0.1] text-zinc-100 border border-white/[0.14]"
                      : "text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06]"
                  }`}
                >
                  [ ]
                </Button>
              </ActionTooltip>
            )}

            {/* Delete Left (Q) */}
            {onDeleteLeft && (
              <ActionTooltip title="Trim Left to Playhead" shortcut="Q">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={onDeleteLeft}
                  className="hidden @[820px]:inline-flex h-7 w-7 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] active:scale-95 cursor-pointer"
                >
                  <ArrowRightToLine className="w-3.5 h-3.5" strokeWidth={1.5} />
                </Button>
              </ActionTooltip>
            )}

            {/* Delete Right (W) */}
            {onDeleteRight && (
              <ActionTooltip title="Trim Right to Playhead" shortcut="W">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={onDeleteRight}
                  className="hidden @[820px]:inline-flex h-7 w-7 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] active:scale-95 cursor-pointer"
                >
                  <ArrowLeftToLine className="w-3.5 h-3.5" strokeWidth={1.5} />
                </Button>
              </ActionTooltip>
            )}

            {/* Snapping / Magnet Toggle */}
            <ActionTooltip title={snapEnabled ? "Disable Snapping" : "Enable Snapping"} shortcut="S">
              <Button
                variant={snapEnabled ? "secondary" : "ghost"}
                size="icon-sm"
                onClick={() => setSnapEnabled((p) => !p)}
                className={`h-7 w-7 rounded-md transition active:scale-95 cursor-pointer ${
                  snapEnabled
                    ? "bg-white/[0.1] text-zinc-100 border border-white/[0.14]"
                    : "text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06]"
                }`}
              >
                <Magnet className="w-3.5 h-3.5" strokeWidth={1.5} />
              </Button>
            </ActionTooltip>

            <Separator orientation="vertical" className="hidden @[740px]:block h-4 bg-white/[0.08] mx-1" />

            {/* Split Button (Icon-only — works on selected clip(s) or all clips under playhead) */}
            {(() => {
              const hasSelectedAtPlayhead =
                selectedClipIds.length > 0
                  ? clips.some(
                      (c) =>
                        selectedClipIds.includes(c.id) &&
                        currentTime > c.start + 0.02 &&
                        currentTime < c.start + c.duration - 0.02
                    )
                  : selectedClipId
                  ? clips.some(
                      (c) =>
                        c.id === selectedClipId &&
                        currentTime > c.start + 0.02 &&
                        currentTime < c.start + c.duration - 0.02
                    )
                  : false;
              const hasAnyClipAtPlayhead = clips.some(
                (c) =>
                  currentTime > c.start + 0.02 &&
                  currentTime < c.start + c.duration - 0.02
              );
              const hasSelected = selectedClipIds.length > 0 || Boolean(selectedClipId);
              const canSplit = hasSelected ? hasSelectedAtPlayhead : hasAnyClipAtPlayhead;
              return (
                <ActionTooltip
                  title={
                    selectedClipId || selectedClipIds.length > 0
                      ? "Split selected clip at playhead"
                      : "Split all clips at playhead"
                  }
                  shortcut="⌘B / C"
                >
                  <Button
                    variant="outline"
                    size="icon-sm"
                    onClick={onSplitClip}
                    disabled={!canSplit}
                    aria-label="Split"
                    className={`h-7 w-7 rounded-md transition disabled:opacity-30 active:scale-95 cursor-pointer ${
                      canSplit
                        ? "bg-[#1a1d27] hover:bg-[#232736] border-white/[0.16] text-zinc-100 hover:text-white"
                        : "bg-[#14161d] border-white/[0.08] text-zinc-400"
                    }`}
                  >
                    <Scissors className="w-3.5 h-3.5" strokeWidth={1.5} />
                  </Button>
                </ActionTooltip>
              );
            })()}

            {/* Duplicate Button */}
            {onDuplicateClip && (
              <ActionTooltip title="Duplicate clip" shortcut="⌘D">
                <Button
                  variant="outline"
                  size="icon-sm"
                  onClick={() => onDuplicateClip()}
                  disabled={!selectedClipId}
                  aria-label="Duplicate"
                  className="h-7 w-7 rounded-md bg-[#14161d] hover:bg-[#1c1f29] border-white/[0.08] text-zinc-300 hover:text-white disabled:opacity-30 active:scale-95 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" strokeWidth={1.5} />
                </Button>
              </ActionTooltip>
            )}

            {/* Delete Button */}
            <ActionTooltip title="Delete clip" shortcut="Del">
              <Button
                variant="outline"
                size="icon-sm"
                onClick={onDeleteClip}
                disabled={!selectedClipId}
                aria-label="Delete"
                className="h-7 w-7 rounded-md bg-[#14161d] hover:bg-red-950/50 border-white/[0.08] hover:border-red-500/40 text-zinc-400 hover:text-red-400 disabled:opacity-30 active:scale-95 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
              </Button>
            </ActionTooltip>

            {/* Close Gaps (Ripple) Button */}
            {onCloseGaps && (() => {
              const selectedTrackId = selectedClipId
                ? clips.find((c) => c.id === selectedClipId)?.trackId
                : undefined;
              const canCloseGaps = hasTimelineGaps(clips, selectedTrackId);
              return (
                <ActionTooltip
                  title={
                    selectedTrackId
                      ? "Close gaps on selected clip track"
                      : "Close all timeline gaps"
                  }
                  shortcut="G"
                >
                  <Button
                    variant="outline"
                    size="icon-sm"
                    onClick={onCloseGaps}
                    disabled={!canCloseGaps}
                    aria-label="Close Gaps"
                    className={`h-7 w-7 rounded-md transition disabled:opacity-30 active:scale-95 cursor-pointer ${
                      canCloseGaps
                        ? "bg-[#1a1d27] hover:bg-[#232736] border-white/[0.16] text-zinc-100 hover:text-white"
                        : "bg-[#14161d] border-white/[0.08] text-zinc-400"
                    }`}
                  >
                    <ChevronsLeft className="w-3.5 h-3.5" strokeWidth={1.5} />
                  </Button>
                </ActionTooltip>
              );
            })()}

            {onToggleCircleFrame && (
              <>
                <Separator orientation="vertical" className="hidden @[700px]:block h-4 bg-white/[0.08] mx-0.5" />
                <ActionTooltip
                  title={
                    isCircleFrameActive
                      ? "Exit frame annotation"
                      : hasAnnotatedRegion
                      ? "Frame area attached — click to draw"
                      : "Draw / Annotate frame"
                  }
                >
                  <Button
                    variant="outline"
                    size="icon-sm"
                    onClick={onToggleCircleFrame}
                    aria-label="Draw"
                    className={`relative h-7 w-7 rounded-md transition active:scale-95 cursor-pointer ${
                      isCircleFrameActive || hasAnnotatedRegion
                        ? "bg-amber-500/15 border-amber-400/50 text-amber-200 hover:bg-amber-500/25"
                        : "bg-[#14161d] hover:bg-[#1c1f29] border-white/[0.08] text-zinc-300 hover:text-white"
                    }`}
                  >
                    <Pencil className="w-3.5 h-3.5" strokeWidth={1.5} />
                    {hasAnnotatedRegion && !isCircleFrameActive && (
                      <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-amber-400" aria-hidden="true" />
                    )}
                  </Button>
                </ActionTooltip>
              </>
            )}

          </div>

          {/* Center-Right Transport Controls */}
          <div className="flex items-center gap-1.5 shrink-0">
            <ActionTooltip title="Previous Cut" shortcut="↑">
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={handleStepBack}
                className="h-7 w-7 rounded-full text-zinc-400 hover:text-white hover:bg-white/[0.06] active:scale-95 cursor-pointer"
              >
                <SkipBack className="w-3.5 h-3.5" strokeWidth={1.5} />
              </Button>
            </ActionTooltip>

            <ActionTooltip title={isPlaying ? "Pause" : "Play"} shortcut="Space">
              <Button
                variant="default"
                size="icon"
                onClick={() => setIsPlaying?.((prev) => !prev)}
                className="h-7 w-7 rounded-full bg-zinc-100 text-[#0d0e13] hover:bg-white shadow-sm active:scale-95 cursor-pointer"
              >
                {isPlaying ? (
                  <Pause className="w-3.5 h-3.5 fill-current" />
                ) : (
                  <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                )}
              </Button>
            </ActionTooltip>

            {/* Step Forward to Next Cut */}
            <ActionTooltip title="Next Cut" shortcut="↓">
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={handleStepForward}
                className="h-7 w-7 rounded-full text-zinc-400 hover:text-white hover:bg-white/[0.06] active:scale-95 cursor-pointer"
              >
                <SkipForward className="w-3.5 h-3.5" strokeWidth={1.5} />
              </Button>
            </ActionTooltip>
          </div>

          {/* Far Right Corner Unified Zoom Control + 2D Zoom Pad */}
          <div className="flex items-center gap-1.5 shrink-0">
            <div className="flex items-center gap-0.5 h-7 px-1 rounded-md bg-[#14161d] border border-white/[0.07]">
              {/* Zoom Out */}
              <ActionTooltip title="Zoom out" shortcut="⌘-">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => applyTimelineZoom((s) => s - 6)}
                  className="w-5 h-5 rounded text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] cursor-pointer"
                >
                  <ZoomOut className="w-3.5 h-3.5" strokeWidth={1.5} />
                </Button>
              </ActionTooltip>

              {/* Unified Time Zoom Slider */}
              <ActionTooltip title={`Zoom: ${Math.round((pixelsPerSecond / 45) * 100)}% (${Math.round(pixelsPerSecond)} px/s)`}>
                <div className="hidden @[760px]:flex w-16 @[920px]:w-20 px-1 items-center">
                  <input
                    type="range"
                    min="15"
                    max="120"
                    value={pixelsPerSecond}
                    onChange={(e) => setPixelsPerSecond(Number(e.target.value))}
                    aria-label="Timeline zoom"
                    className="w-full h-1.5 bg-white/[0.12] rounded-full appearance-none cursor-pointer accent-zinc-100"
                  />
                </div>
              </ActionTooltip>

              {/* Zoom In */}
              <ActionTooltip title="Zoom in" shortcut="⌘+">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => applyTimelineZoom((s) => s + 6)}
                  className="w-5 h-5 rounded text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] cursor-pointer"
                >
                  <ZoomIn className="w-3.5 h-3.5" strokeWidth={1.5} />
                </Button>
              </ActionTooltip>

              <div className="w-px h-3.5 bg-white/[0.08] mx-0.5" />

              {/* 2D XY Zoom Pad Trigger */}
              <ActionTooltip title="2D Zoom Pad (Time × Track Height)">
                <button
                  ref={zoomPadTriggerRef}
                  type="button"
                  onClick={() => setIsZoomPadOpen((prev) => !prev)}
                  className={`h-5 px-1.5 rounded text-[10px] font-mono tabular-nums flex items-center gap-1 transition cursor-pointer ${
                    isZoomPadOpen || Math.abs(verticalZoom - 1) > 0.01
                      ? "bg-white/[0.1] text-zinc-100"
                      : "text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06]"
                  }`}
                >
                  <SlidersHorizontal className="w-2.5 h-2.5" strokeWidth={1.5} />
                  <span>{Math.round((pixelsPerSecond / 45) * 100)}%</span>
                </button>
              </ActionTooltip>
            </div>

            {/* Fit Button */}
            <ActionTooltip title="Fit to view" shortcut="⇧Z">
              <Button
                variant="outline"
                size="sm"
                onClick={handleFit}
                className="h-7 px-2.5 rounded-md text-[11px] font-medium bg-[#14161d] hover:bg-[#1c1f29] border-white/[0.08] text-zinc-300 hover:text-white active:scale-95 cursor-pointer"
              >
                Fit
              </Button>
            </ActionTooltip>

            {/* 2D XY Zoom Pad Popover (Portaled to body) */}
            {isZoomPadOpen &&
              typeof document !== "undefined" &&
              zoomPadTriggerRef.current &&
              (() => {
                const rect = zoomPadTriggerRef.current!.getBoundingClientRect();
                const normX = Math.max(0, Math.min(1, (pixelsPerSecond - 15) / (120 - 15)));
                const normY = Math.max(0, Math.min(1, (verticalZoom - 0.75) / (1.75 - 0.75)));
                return createPortal(
                  <div
                    ref={zoomPadPopoverRef}
                    style={{
                      position: "fixed",
                      bottom: Math.max(12, window.innerHeight - rect.top + 8),
                      right: Math.max(12, window.innerWidth - rect.right),
                      zIndex: 9999,
                    }}
                    className="w-56 p-2.5 rounded-xl bg-[#14151a] border border-[#24252d] shadow-2xl text-zinc-200 select-none"
                  >
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-[11px] font-medium text-zinc-300">2D Timeline Zoom</span>
                      <button
                        type="button"
                        onClick={() => {
                          setPixelsPerSecond(45);
                          setVerticalZoom(1);
                        }}
                        className="text-[10px] text-zinc-400 hover:text-zinc-100 px-1.5 py-0.5 rounded hover:bg-[#1c1e26] transition cursor-pointer"
                      >
                        Reset
                      </button>
                    </div>

                    {/* Interactive XY Drag Surface */}
                    <div
                      ref={zoomPadAreaRef}
                      onPointerDown={(e) => {
                        e.currentTarget.setPointerCapture(e.pointerId);
                        updateZoomFromPad(e.clientX, e.clientY);
                      }}
                      onPointerMove={(e) => {
                        if (e.buttons !== 1) return;
                        updateZoomFromPad(e.clientX, e.clientY);
                      }}
                      className="relative w-full h-28 rounded-lg bg-[#0b0c10] border border-[#24252d] cursor-crosshair overflow-hidden touch-none"
                      style={{
                        backgroundImage:
                          "linear-gradient(to right, rgba(255,255,255,0.04) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.04) 1px, transparent 1px)",
                        backgroundSize: "25% 25%",
                      }}
                    >
                      {/* Crosshair Lines */}
                      <div
                        className="absolute top-0 bottom-0 w-px bg-zinc-400/25 pointer-events-none"
                        style={{ left: `${normX * 100}%` }}
                      />
                      <div
                        className="absolute left-0 right-0 h-px bg-zinc-400/25 pointer-events-none"
                        style={{ top: `${(1 - normY) * 100}%` }}
                      />
                      {/* Handle Dot */}
                      <div
                        className="absolute w-3 h-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-zinc-100 border-2 border-[#0b0c10] shadow-[0_0_10px_rgba(255,255,255,0.45)] pointer-events-none"
                        style={{ left: `${normX * 100}%`, top: `${(1 - normY) * 100}%` }}
                      />
                      {/* Live Axis Readouts */}
                      <span className="absolute bottom-1.5 left-2 text-[9.5px] font-mono tabular-nums text-zinc-400 pointer-events-none">
                        ↔ {Math.round(pixelsPerSecond)} px/s
                      </span>
                      <span className="absolute top-1.5 right-2 text-[9.5px] font-mono tabular-nums text-zinc-400 pointer-events-none">
                        ↕ {Math.round(verticalZoom * 100)}%
                      </span>
                    </div>

                    {/* Quick Presets */}
                    <div className="grid grid-cols-4 gap-1 mt-2">
                      {[
                        { label: "Fit", action: () => { handleFit(); setVerticalZoom(1); } },
                        { label: "Compact", action: () => setVerticalZoom(0.75) },
                        { label: "100%", action: () => { setPixelsPerSecond(45); setVerticalZoom(1); } },
                        { label: "Tall", action: () => setVerticalZoom(1.5) },
                      ].map((preset) => (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={preset.action}
                          className="h-6 rounded-md text-[10px] font-medium bg-[#181920] hover:bg-[#24252d] border border-[#24252d] text-zinc-300 hover:text-white transition cursor-pointer"
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>,
                  document.body
                );
              })()}

            {/* Voiceover Quick Trigger */}
            <ActionTooltip title="Voiceover / Speech">
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => {
                  if (typeof window !== "undefined") {
                    window.dispatchEvent(new CustomEvent("loupe-open-voiceover"));
                  }
                }}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <Mic className="w-4 h-4" />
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

      {/* Floating Selection Action Popover (Portaled to body so overflow-hidden never clips it) */}
      {showSelectionPopover && typeof document !== "undefined" && (() => {
        const scrollEl = tracksScrollRef.current;
        if (!scrollEl) return null;
        const scrollRect = scrollEl.getBoundingClientRect();
        const rangeStart = hasActiveRange && selectedRange
          ? selectedRange.start
          : Math.min(...activeSelectedClips.map((c) => c.start));
        const rangeEnd = hasActiveRange && selectedRange
          ? selectedRange.end
          : Math.max(...activeSelectedClips.map((c) => c.start + c.duration));
        const duration = Math.max(0, rangeEnd - rangeStart);

        const rawLeft = scrollRect.left + rangeStart * pixelsPerSecond - scrollEl.scrollLeft;
        const clampedLeft = Math.max(12, Math.min(window.innerWidth - 264, rawLeft));
        const topPx = Math.max(12, scrollRect.top - 8);

        const headerLabel = hasActiveRange && selectedRange
          ? `${formatCompactRangeTime(rangeStart)} – ${formatCompactRangeTime(rangeEnd)}`
          : `${activeSelectedClips.length} clips selected`;

        return createPortal(
          <div
            style={{
              position: "fixed",
              left: `${clampedLeft}px`,
              top: `${topPx}px`,
              transform: "translateY(-100%)",
              zIndex: 9999,
            }}
            onPointerDown={(e) => e.stopPropagation()}
            className="w-60 rounded-xl border border-white/[0.1] bg-[#14151a]/95 backdrop-blur-md shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-3 py-2 border-b border-white/[0.07] text-[11px]">
              <span className="font-mono font-medium tabular-nums text-zinc-100">
                {headerLabel}
              </span>
              <span className="font-mono tabular-nums text-zinc-500">
                {duration.toFixed(1)}s
              </span>
            </div>

            <Command className="bg-transparent text-zinc-200">
              <CommandList>
                <CommandGroup className="p-1">
                  <CommandItem
                    onSelect={() => setIsCommentInputOpen((v) => !v)}
                    className="h-8 flex items-center justify-between px-2.5 rounded-md text-xs cursor-pointer aria-selected:bg-white/[0.06]"
                  >
                    <div className="flex items-center gap-2">
                      <MessageSquare className="w-3.5 h-3.5 text-zinc-400" strokeWidth={1.5} />
                      <span>Comment</span>
                    </div>
                    <Kbd className="bg-white/[0.06] text-zinc-400 border border-white/[0.08] font-mono text-[10px]">C</Kbd>
                  </CommandItem>

                  {isCommentInputOpen && (
                    <div className="px-2 py-1.5 flex items-center gap-1.5">
                      <input
                        type="text"
                        autoFocus
                        value={commentDraft}
                        onChange={(e) => setCommentDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && commentDraft.trim()) {
                            onAddComment?.({
                              time: rangeStart,
                              endTime: hasActiveRange ? rangeEnd : undefined,
                              text: commentDraft.trim(),
                            });
                            setCommentDraft("");
                            setIsCommentInputOpen(false);
                          } else if (e.key === "Escape") {
                            setIsCommentInputOpen(false);
                          }
                        }}
                        placeholder={`Note at ${formatCompactRangeTime(rangeStart)}...`}
                        className="flex-1 h-7 px-2 rounded-md bg-[#0b0c10] border border-white/[0.12] text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-sky-400/60"
                      />
                    </div>
                  )}

                  <CommandItem
                    onSelect={handleActionAddToChat}
                    className="h-8 flex items-center justify-between px-2.5 rounded-md text-xs cursor-pointer aria-selected:bg-white/[0.06]"
                  >
                    <div className="flex items-center gap-2">
                      <Paperclip className="w-3.5 h-3.5 text-zinc-400" strokeWidth={1.5} />
                      <span>Add to chat</span>
                    </div>
                    <Kbd className="bg-white/[0.06] text-zinc-400 border border-white/[0.08] font-mono text-[10px]">A</Kbd>
                  </CommandItem>

                  {activeSelectedClips.length === 1 && activeSelectedClips[0]?.type === "effect" && onSaveEffectTemplate && (
                    <CommandItem
                      onSelect={() => {
                        onSaveEffectTemplate(activeSelectedClips[0]);
                        handleActionClearSelection();
                      }}
                      className="h-8 flex items-center justify-between px-2.5 rounded-md text-xs text-violet-200 cursor-pointer aria-selected:bg-violet-500/15"
                    >
                      <div className="flex items-center gap-2">
                        <SlidersHorizontal className="w-3.5 h-3.5 text-zinc-300" strokeWidth={1.5} />
                        <span>Save to Templates</span>
                      </div>
                    </CommandItem>
                  )}
                </CommandGroup>

                <CommandSeparator className="bg-white/[0.07]" />

                <CommandGroup className="p-1">
                  <CommandItem
                    onSelect={handleActionClearSelection}
                    className="h-8 flex items-center justify-between px-2.5 rounded-md text-xs text-zinc-400 cursor-pointer aria-selected:bg-white/[0.06] aria-selected:text-zinc-200"
                  >
                    <div className="flex items-center gap-2">
                      <X className="w-3.5 h-3.5" strokeWidth={1.5} />
                      <span>Clear range</span>
                    </div>
                    <Kbd className="bg-white/[0.06] text-zinc-400 border border-white/[0.08] font-mono text-[10px]">Esc</Kbd>
                  </CommandItem>
                </CommandGroup>
              </CommandList>
            </Command>
          </div>,
          document.body
        );
      })()}

      {/* 2. TIMELINE CONTENT (Left Track Headers + Right Scrollable Multitrack Canvas) */}
      <div className="flex-1 flex min-h-0 relative overflow-hidden">
        {/* Left Track Headers Column */}
        <div
          ref={headersScrollRef}
          onScroll={(e) => {
            if (syncingVerticalScrollRef.current) return;
            const target = e.currentTarget;
            if (tracksScrollRef.current) {
              syncingVerticalScrollRef.current = true;
              tracksScrollRef.current.scrollTop = target.scrollTop;
              requestAnimationFrame(() => {
                syncingVerticalScrollRef.current = false;
              });
            }
          }}
          style={{ width: `${HEADER_WIDTH}px` }}
          className="h-full shrink-0 border-r border-[#181a24] bg-[#0c0d14] flex flex-col z-20 overflow-y-auto scrollbar-none"
        >
          {/* Ruler Corner: Ultra-Crisp SMPTE / Millisecond Timecode (Image 1: 00:00:10.933) */}
          <div className="h-7 shrink-0 sticky top-0 z-30 border-b border-[#181a24] bg-[#090a0f] px-3 flex items-center justify-start">
            <span ref={highPrecisionRef} className="font-mono text-xs font-semibold tracking-tight text-white/90">
              {formatHighPrecision(currentTime)}
            </span>
          </div>

          {/* Header Placeholder for Dynamic New Video Track (Created when dragged above) */}
          {hoverDropTrackId === "new-video" && (
            <div
              style={{ height: `${VIDEO_LANE_HEIGHT}px` }}
              className="border-b-2 border-dashed border-indigo-400/80 bg-indigo-950/40 px-3 py-1.5 flex items-center gap-2 select-none shrink-0"
            >
              <Film className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
              <span className="text-xs font-semibold text-indigo-200 whitespace-nowrap">
                Track {tracks.filter((t) => t.type === "video").length + 1}
              </span>
            </div>
          )}

          {/* Standard Track Headers: Visual/Overlay Tracks above, Audio Tracks strictly at bottom */}
          {tracks.map((track, trackIdx) => {
            const isVideo = track.type === "video";
            const isText = track.type === "text" || track.id.startsWith("text");
            const isCaption = track.type === "caption" || track.id.startsWith("caption");
            const isEffect = track.type === "effect" || track.id.startsWith("fx");
            const isVisualTrack = isVideo || isText || isCaption || isEffect;
            const isAudioTrack = track.type === "audio";
            const isFirstAudio = isAudioTrack && tracks[trackIdx - 1]?.type !== "audio";
            const visualTracks = tracks.filter((t) => t.type !== "audio");
            const visualIdx = visualTracks.findIndex((t) => t.id === track.id);
            const isFirstVisual = visualIdx === 0;
            const isLastVisual = visualIdx === visualTracks.length - 1;
            const audioTracks = tracks.filter((t) => t.type === "audio");
            const audioIdx = audioTracks.findIndex((t) => t.id === track.id);
            const isFirstAudioTrack = audioIdx === 0;
            const isLastAudioTrack = audioIdx === audioTracks.length - 1;
            const height = isVideo ? VIDEO_LANE_HEIGHT : AUDIO_LANE_HEIGHT;
            const showVisualDropHeader =
              isFirstAudio &&
              (hoverDropTrackId === "new-video-bottom" ||
                hoverDropTrackId === "new-effect" ||
                hoverDropTrackId === "new-text" ||
                hoverDropTrackId === "new-caption" ||
                hoverDropTrackId === "new-scene");

            return (
              <Fragment key={track.id}>
                {showVisualDropHeader && (
                  <div
                    style={{ height: `${AUDIO_LANE_HEIGHT}px` }}
                    className="shrink-0 border-b border-dashed border-indigo-400/80 bg-indigo-950/30 px-2.5 flex items-center text-[11px] font-semibold text-indigo-300 select-none"
                  >
                    <span>+ New Line</span>
                  </div>
                )}
              <div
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
                    const targetTrack = resolveCompatibleTrackId({
                      nodeType: item.type,
                      preferredTrackId: track.id,
                      tracks,
                    });
                    ensureTrackExists(targetTrack, getTrackKindForClipType(item.type));
                    onAddMediaClipAt?.(item, targetTrack, currentTimeRef.current);
                    return;
                  }
                  if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                    onDropFiles?.(e.dataTransfer.files);
                  }
                }}
                className={`shrink-0 border-b border-[#181a24] ${
                  isFirstAudio ? "border-t-2 border-t-zinc-700/80" : ""
                } px-2.5 py-1.5 flex items-center justify-between gap-1.5 transition select-none bg-[#0c0d14] hover:bg-[#11131c]`}
              >
                {/* Track Icon & Clean Name */}
                <div className="flex items-center gap-1.5 min-w-0 flex-1 overflow-hidden">
                  {isCaption ? (
                    <Type className="w-3.5 h-3.5 text-orange-400 shrink-0" />
                  ) : isEffect ? (
                    <SlidersHorizontal className="w-3.5 h-3.5 text-violet-400 shrink-0" />
                  ) : isText ? (
                    <Type className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  ) : isVideo ? (
                    <Film className="w-3.5 h-3.5 text-zinc-300 shrink-0" />
                  ) : (
                    <Volume2 className="w-3.5 h-3.5 text-teal-400 shrink-0" />
                  )}
                  <span className="text-xs font-semibold text-slate-200 truncate select-none">
                    {track.name}
                  </span>
                </div>

                {/* Track Controls: Layer Up/Down, Mute (M) & Visibility Eye */}
                <div className="flex items-center gap-1 shrink-0">
                  {(isVisualTrack || isAudioTrack) && onMoveTrack && (
                    <>
                      <ActionTooltip title="Move Layer Up">
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          disabled={isVisualTrack ? isFirstVisual : isFirstAudioTrack}
                          onClick={() => {
                            const groupIds = tracks
                              .filter((t) => (isAudioTrack ? t.type === "audio" : t.type !== "audio"))
                              .map((t) => t.id);
                            onMoveTrack(track.id, "up", groupIds);
                          }}
                          className="h-5 w-4 text-slate-400 hover:text-white hover:bg-white/[0.08] disabled:opacity-25 disabled:pointer-events-none transition cursor-pointer"
                        >
                          <ChevronUp className="w-3 h-3" />
                        </Button>
                      </ActionTooltip>
                      <ActionTooltip title="Move Layer Down">
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          disabled={isVisualTrack ? isLastVisual : isLastAudioTrack}
                          onClick={() => {
                            const groupIds = tracks
                              .filter((t) => (isAudioTrack ? t.type === "audio" : t.type !== "audio"))
                              .map((t) => t.id);
                            onMoveTrack(track.id, "down", groupIds);
                          }}
                          className="h-5 w-4 text-slate-400 hover:text-white hover:bg-white/[0.08] disabled:opacity-25 disabled:pointer-events-none transition cursor-pointer"
                        >
                          <ChevronDown className="w-3 h-3" />
                        </Button>
                      </ActionTooltip>
                    </>
                  )}
                  {isAudioTrack && (
                    <>
                      <div
                        className="relative"
                        onPointerDown={(e) => e.stopPropagation()}
                      >
                        <ActionTooltip
                          title={
                            track.duckRole === "anchor"
                              ? "Auto duck: Anchor · Speech"
                              : track.duckRole === "follower"
                              ? "Auto duck: Follower · Background music"
                              : "Auto duck"
                          }
                        >
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (openDuckMenu?.trackId === track.id) {
                                setOpenDuckMenu(null);
                                return;
                              }
                              const rect = e.currentTarget.getBoundingClientRect();
                              const menuHeight = 220;
                              const top =
                                rect.bottom + 6 + menuHeight > window.innerHeight
                                  ? Math.max(8, rect.top - menuHeight - 6)
                                  : rect.bottom + 6;
                              const left = Math.max(
                                8,
                                Math.min(rect.left, window.innerWidth - 236)
                              );
                              setOpenDuckMenu({ trackId: track.id, top, left });
                            }}
                            className={`relative h-5 w-5 rounded transition cursor-pointer ${
                              track.duckRole && track.duckRole !== "off"
                                ? "text-teal-300 bg-teal-500/15 hover:bg-teal-500/25"
                                : "text-zinc-400 hover:text-white hover:bg-white/[0.08]"
                            }`}
                          >
                            <SlidersHorizontal className="w-3 h-3" strokeWidth={1.5} />
                            {track.duckRole && track.duckRole !== "off" && (
                              <span
                                className={`absolute -top-0.5 -right-0.5 w-1.5 h-1.5 rounded-full ${
                                  track.duckRole === "anchor"
                                    ? "bg-amber-400"
                                    : "bg-teal-400"
                                }`}
                              />
                            )}
                          </Button>
                        </ActionTooltip>

                        {openDuckMenu?.trackId === track.id &&
                          typeof document !== "undefined" &&
                          createPortal(
                            <div
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => e.stopPropagation()}
                              style={{
                                top: openDuckMenu.top,
                                left: openDuckMenu.left,
                              }}
                              className="fixed z-[120] w-56 rounded-xl bg-[#161821] border border-white/[0.12] shadow-2xl p-1.5 text-left"
                            >
                              <div className="flex items-center justify-between px-2 py-1.5 border-b border-white/[0.07] mb-1">
                                <span className="text-[11px] font-semibold text-zinc-100">
                                  Auto duck
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setOpenDuckMenu(null)}
                                  className="text-zinc-500 hover:text-zinc-200 transition cursor-pointer"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </div>
                              {(
                                [
                                  {
                                    role: "off" as const,
                                    title: "Close",
                                    desc: "Not part of auto-ducking",
                                  },
                                  {
                                    role: "anchor" as const,
                                    title: "Anchor · Speech",
                                    desc: "Speech ducks the other tracks",
                                  },
                                  {
                                    role: "follower" as const,
                                    title: "Follower · Background music",
                                    desc: "Automatically lowered while the anchor speaks",
                                  },
                                ] as const
                              ).map((opt) => {
                                const active = (track.duckRole ?? "off") === opt.role;
                                return (
                                  <button
                                    key={opt.role}
                                    type="button"
                                    onClick={() => setTrackDuckRole(track.id, opt.role)}
                                    className={`w-full text-left px-2.5 py-2 rounded-lg transition cursor-pointer ${
                                      active
                                        ? "bg-white/[0.09] text-white border border-white/[0.12]"
                                        : "text-zinc-300 hover:bg-white/[0.05] border border-transparent"
                                    }`}
                                  >
                                    <div className="text-[11px] font-medium text-zinc-100">
                                      {opt.title}
                                    </div>
                                    <div className="text-[10px] text-zinc-400 leading-snug mt-0.5">
                                      {opt.desc}
                                    </div>
                                  </button>
                                );
                              })}
                            </div>,
                            document.body
                          )}
                      </div>
                    </>
                  )}

                  <ActionTooltip
                    title={
                      track.hidden
                        ? isText
                          ? "Show Text Track"
                          : isVideo
                          ? "Show Video Track"
                          : "Unmute Audio Output"
                        : isText
                        ? "Hide Text Track"
                        : isVideo
                        ? "Hide Video Track"
                        : "Mute Audio Output"
                    }
                  >
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      onClick={() => toggleTrackProperty(track.id, "hidden")}
                      className="h-5 w-5 text-slate-400 hover:text-white hover:bg-white/[0.08] transition cursor-pointer"
                    >
                      {track.hidden ? (
                        isVisualTrack ? <EyeOff className="w-3 h-3 text-red-400" /> : <VolumeX className="w-3 h-3 text-red-400" />
                      ) : (
                        isVisualTrack ? <Eye className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />
                      )}
                    </Button>
                  </ActionTooltip>

                  {/* Delete Track Option (Always available for overlay tracks, or when > 1 track of this type exists) */}
                  {(isText || isCaption || isEffect || tracks.filter((t) => t.type === track.type).length > 1) && (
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
              </Fragment>
            );
          })}

          {/* Header Placeholder for Dynamic New Audio Track (Created when dragged below) */}
          {hoverDropTrackId === "new-audio" && (
            <div
              style={{ height: `${AUDIO_LANE_HEIGHT}px` }}
              className="border-b-2 border-dashed border-emerald-400/80 bg-emerald-950/40 px-3 py-1.5 flex items-center gap-2 select-none shrink-0"
            >
              <Volume2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span className="text-xs font-semibold text-emerald-200 whitespace-nowrap">
                Audio {tracks.filter((t) => t.type === "audio").length + 1}
              </span>
            </div>
          )}
          <div className="min-h-[48px] shrink-0 pointer-events-none" aria-hidden="true" />
        </div>

        {/* Right Scrollable Multitrack Canvas */}
        <div
          ref={setTracksScrollNodeRef}
          data-timeline-canvas="true"
          onScroll={(e) => {
            const target = e.currentTarget;
            if (
              lastPointerClientXRef.current !== null &&
              activeDragClipId === null &&
              !isScrubbing
            ) {
              const time = getTimeFromPointer(lastPointerClientXRef.current);
              latestHoverTimeRef.current = time;
              if (skimmerRef.current) {
                skimmerRef.current.style.display = "flex";
                skimmerRef.current.style.transform = `translate3d(${time * pixelsPerSecond}px, 0, 0)`;
              }
              if (skimmerLabelRef.current) {
                skimmerLabelRef.current.textContent = formatHighPrecision(time);
              }
            }
            if (!scrollViewportRafRef.current) {
              scrollViewportRafRef.current = requestAnimationFrame(() => {
                scrollViewportRafRef.current = null;
                setScrollViewport((prev) =>
                  Math.abs(prev.left - target.scrollLeft) > 80 || prev.width !== target.clientWidth
                    ? { left: target.scrollLeft, width: target.clientWidth }
                    : prev
                );
              });
            }
            if (headersScrollRef.current && !syncingVerticalScrollRef.current) {
              syncingVerticalScrollRef.current = true;
              headersScrollRef.current.scrollTop = target.scrollTop;
              requestAnimationFrame(() => {
                syncingVerticalScrollRef.current = false;
              });
            }
          }}
          onPointerMove={(e) => {
            lastPointerClientXRef.current = e.clientX;
            if (activeDragClipId !== null || isScrubbing) {
              if (skimmerRef.current) skimmerRef.current.style.display = "none";
              return;
            }
            const time = getTimeFromPointer(e.clientX);
            latestHoverTimeRef.current = time;
            if (skimmerRef.current) {
              skimmerRef.current.style.display = "flex";
              skimmerRef.current.style.transform = `translate3d(${time * pixelsPerSecond}px, 0, 0)`;
            }
            if (skimmerLabelRef.current) {
              skimmerLabelRef.current.textContent = formatHighPrecision(time);
            }
            if (!onHoverSeek) return;
            if (hoverRafRef.current) return;
            hoverRafRef.current = window.setTimeout(() => {
              hoverRafRef.current = null;
              if (latestHoverTimeRef.current !== null) {
                onHoverSeek(latestHoverTimeRef.current);
              }
            }, 60);
          }}
          onPointerLeave={() => {
            lastPointerClientXRef.current = null;
            latestHoverTimeRef.current = null;
            if (hoverRafRef.current) {
              clearTimeout(hoverRafRef.current);
              hoverRafRef.current = null;
            }
            if (skimmerRef.current) {
              skimmerRef.current.style.display = "none";
            }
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
          style={{
            backgroundColor: "#090a0f",
            backgroundImage:
              "radial-gradient(55% 65% at 15% 0%, rgba(219, 39, 119, 0.06) 0%, transparent 70%), radial-gradient(rgba(255, 255, 255, 0.032) 1px, transparent 1px)",
            backgroundSize: "100% 100%, 24px 24px",
            backgroundAttachment: "local",
          }}
          className="flex-1 h-full overflow-x-auto overflow-y-auto overscroll-contain will-change-scroll relative bg-[#090a0f] scrollbar-thin"
        >
          <div style={{ width: `${timelineContentWidth}px` }} className="min-h-full relative flex flex-col">
            {/* TIME RULER (28px) */}
            <div
              onPointerDown={handleRulerPointerDown}
              className="h-7 sticky top-0 z-30 border-b border-[#181a24] relative text-[10px] font-mono text-slate-500 cursor-pointer select-none bg-[#090a0f]/90 backdrop-blur-sm shrink-0"
            >
              {visibleMarkerIndices.map((idx) => {
                const sec = idx * rulerStep;
                const leftPos = sec * pixelsPerSecond;
                return (
                  <div
                    key={sec}
                    style={{ left: `${leftPos}px` }}
                    className={`absolute top-1 flex flex-col pointer-events-none ${
                      idx === 0 ? "items-start" : "transform -translate-x-1/2 items-center"
                    }`}
                  >
                    <span>{sec}s</span>
                    <div className="w-px h-2 bg-slate-700 mt-0.5" />
                  </div>
                );
              })}

              {/* Ruler Time-Range Highlight Bar with Left/Right Resize Handles */}
              {hasActiveRange && selectedRange && (
                <div
                  style={{
                    left: `${selectedRange.start * pixelsPerSecond}px`,
                    width: `${Math.max(6, (selectedRange.end - selectedRange.start) * pixelsPerSecond)}px`,
                  }}
                  onPointerDown={(e) => e.stopPropagation()}
                  className="absolute top-0 bottom-0 bg-sky-400/20 border-x-2 border-sky-400 z-20"
                >
                  <div
                    onPointerDown={(e) => handleRangeEdgeDrag(e, "start")}
                    className="absolute -left-1.5 top-0 bottom-0 w-3 cursor-ew-resize"
                    title="Adjust Range Start"
                  />
                  <div
                    onPointerDown={(e) => handleRangeEdgeDrag(e, "end")}
                    className="absolute -right-1.5 top-0 bottom-0 w-3 cursor-ew-resize"
                    title="Adjust Range End"
                  />
                </div>
              )}

              {/* Comment Markers on Ruler */}
              {timelineComments.map((cm) => (
                <div
                  key={cm.id}
                  style={{ left: `${cm.time * pixelsPerSecond}px` }}
                  title={cm.text}
                  className="absolute bottom-0.5 -translate-x-1/2 w-2 h-2 rounded-full bg-amber-400 border border-black z-30 pointer-events-auto"
                />
              ))}
            </div>

            {/* HOVER SKIMMER GUIDE LINE & POINT-BY-POINT TIMECODE BADGE (Imperative DOM transform, 0 re-renders) */}
            <div
              ref={skimmerRef}
              style={{ left: 0, display: "none", willChange: "transform" }}
              className="absolute top-0 bottom-0 w-[1.5px] bg-sky-400/80 pointer-events-none z-40 shadow-[0_0_6px_rgba(56,189,248,0.7)] flex-col items-center"
            >
              <span
                ref={skimmerLabelRef}
                className="absolute top-7 px-1.5 py-0.5 rounded bg-[#090a10]/95 border border-sky-400/50 text-[9px] font-mono font-semibold text-sky-300 shadow-md whitespace-nowrap pointer-events-none"
              />
            </div>

            {/* FULL HEIGHT SOLID PLAYHEAD NEEDLE */}
            <div
              ref={playheadRef}
              style={{
                left: 0,
                transform: `translate3d(${currentTime * pixelsPerSecond}px, 0, 0)`,
                willChange: "transform",
                transition: "none",
              }}
              className="absolute top-0 bottom-0 w-0 overflow-visible z-40 pointer-events-none flex flex-col items-center"
            >
              {/* White Triangle Needle Cap (Draggable Playhead Scrub) */}
              <div
                onPointerDown={(e) => {
                  e.stopPropagation();
                  e.preventDefault();
                  setIsScrubbing(true);
                  let lastClientX = e.clientX;
                  let rafId: number | null = null;

                  const edgeAutoScroll = () => {
                    rafId = null;
                    const scroller = tracksScrollRef.current;
                    if (!scroller) return;
                    const rect = scroller.getBoundingClientRect();
                    const edgeMargin = 56;
                    let delta = 0;
                    if (lastClientX < rect.left + edgeMargin && scroller.scrollLeft > 0) {
                      const ratio = Math.min(1, (rect.left + edgeMargin - lastClientX) / edgeMargin);
                      delta = -Math.max(4, Math.round(ratio * 18));
                    } else if (lastClientX > rect.right - edgeMargin) {
                      const ratio = Math.min(1, (lastClientX - (rect.right - edgeMargin)) / edgeMargin);
                      delta = Math.max(4, Math.round(ratio * 18));
                    }
                    if (delta !== 0) {
                      scroller.scrollLeft = Math.max(0, scroller.scrollLeft + delta);
                      onSeek(getTimeFromPointer(lastClientX));
                      rafId = requestAnimationFrame(edgeAutoScroll);
                    }
                  };

                  const onMove = (ev: PointerEvent) => {
                    lastClientX = ev.clientX;
                    onSeek(getTimeFromPointer(ev.clientX));
                    if (rafId === null) {
                      rafId = requestAnimationFrame(edgeAutoScroll);
                    }
                  };
                  const onUp = () => {
                    if (rafId !== null) cancelAnimationFrame(rafId);
                    setIsScrubbing(false);
                    window.removeEventListener("pointermove", onMove);
                    window.removeEventListener("pointerup", onUp);
                  };
                  window.addEventListener("pointermove", onMove);
                  window.addEventListener("pointerup", onUp);
                }}
                className="pointer-events-auto cursor-ew-resize px-1.5 -mt-0.5 flex justify-center"
                title="Drag playhead"
              >
                <div className="w-0 h-0 border-l-[5px] border-l-transparent border-r-[5px] border-r-transparent border-t-[8px] border-t-white drop-shadow-md" />
              </div>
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

            {/* MOTION PRESET DROP-TIME INDICATOR LINE & PILL */}
            {motionDropGuideTime !== null && (
              <div
                style={{ left: `${motionDropGuideTime * pixelsPerSecond}px` }}
                className="absolute top-0 bottom-0 w-[2px] bg-violet-400 z-50 pointer-events-none shadow-[0_0_10px_rgba(167,139,250,0.9)] flex flex-col items-center"
              >
                <div className="mt-1 px-1.5 py-0.5 rounded bg-violet-600/95 border border-violet-300/60 text-[9px] font-mono font-semibold text-white shadow-md whitespace-nowrap">
                  + Motion {formatHighPrecision(motionDropGuideTime)}
                </div>
              </div>
            )}

            {/* TRACK LANES */}
            <div
              ref={lanesContainerRef}
              onPointerDown={handleMarqueePointerDown}
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = "copy";
                if (isMotionPresetDrag(e)) {
                  setMotionDropGuideTime(getTimeFromPointer(e.clientX));
                  const target = resolveMotionTargetTrack(e.clientY);
                  setHoverDropTrackId(target === "layout" ? "new-video" : target);
                  return;
                }
                const globalMedia = getGlobalDraggedMedia();
                const mediaType = (globalMedia?.type || "video") as any;
                const res = resolveTrackAndHover(e.clientY, mediaType);
                setHoverDropTrackId(res.trackId);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                  setHoverDropTrackId(null);
                  setMotionDropGuideTime(null);
                }
              }}
              onDrop={(e) => {
                e.preventDefault();
                setHoverDropTrackId(null);
                setMotionDropGuideTime(null);
                if (handleMotionDrop(e)) {
                  return;
                }
                const item = parseDropItem(e);
                if (item) {
                  const dropTime = getTimeFromPointer(e.clientX);
                  const res = resolveTrackAndHover(e.clientY, item.type);
                  const rawTrackId = res.isNew
                    ? ((res as any).resolvedNewTrackId ||
                        (item.type === "audio"
                          ? `a${tracks.filter((t) => t.type === "audio").length + 1}`
                          : item.type === "scene"
                          ? "scene"
                          : `v${tracks.filter((t) => t.type === "video").length + 1}`))
                    : res.trackId;
                  const targetTrackId = resolveCompatibleTrackId({
                    nodeType: item.type,
                    preferredTrackId: rawTrackId,
                    tracks,
                  });
                  ensureTrackExists(targetTrackId, getTrackKindForClipType(item.type));
                  onAddMediaClipAt?.(item, targetTrackId, dropTime);
                  return;
                }
                if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                  onDropFiles?.(e.dataTransfer.files);
                }
              }}
              className="flex-1 flex flex-col relative w-full"
            >
              {/* Dynamic Drop-to-Create Video Track Zone (At top of video tracks) */}
              {hoverDropTrackId === "new-video" && (
                <div
                  style={{ height: `${VIDEO_LANE_HEIGHT}px` }}
                  className="border-b-2 border-dashed border-indigo-400/80 bg-indigo-950/30 flex items-center justify-center text-xs text-indigo-300 font-semibold select-none pointer-events-none shrink-0 shadow-[0_0_15px_rgba(99,102,241,0.25)]"
                >
                  <span>+ Drop here to create Track {tracks.filter((t) => t.type === "video").length + 1}</span>
                </div>
              )}

              {tracks.map((track, trackIdx) => {
                const isVideo = track.type === "video";
                const isFirstAudio = track.type === "audio" && tracks[trackIdx - 1]?.type !== "audio";
                const laneHeight = isVideo ? VIDEO_LANE_HEIGHT : AUDIO_LANE_HEIGHT;
                const trackClips = clipsByTrackMap.get(track.id) ?? [];
                const showVisualDropBeforeAudio =
                  isFirstAudio &&
                  (hoverDropTrackId === "new-video-bottom" ||
                    hoverDropTrackId === "new-effect" ||
                    hoverDropTrackId === "new-text" ||
                    hoverDropTrackId === "new-caption" ||
                    hoverDropTrackId === "new-scene");

                return (
                  <Fragment key={track.id}>
                    {showVisualDropBeforeAudio && (
                      <div
                        style={{ height: `${AUDIO_LANE_HEIGHT}px` }}
                        className="border-b-2 border-dashed border-indigo-400/80 bg-indigo-950/30 flex items-center justify-center text-xs text-indigo-300 font-semibold select-none pointer-events-none shrink-0 shadow-[0_0_15px_rgba(99,102,241,0.25)]"
                      >
                        <span>
                          {hoverDropTrackId === "new-scene"
                            ? "+ Drop here to create Scene track"
                            : hoverDropTrackId === "new-effect"
                            ? `+ Drop here to create Effects ${tracks.filter((t) => t.type === "effect").length + 1}`
                            : hoverDropTrackId === "new-text"
                            ? `+ Drop here to create Text ${tracks.filter((t) => t.type === "text").length + 1}`
                            : hoverDropTrackId === "new-caption"
                            ? `+ Drop here to create Captions ${tracks.filter((t) => t.type === "caption").length + 1}`
                            : `+ Drop here to create Track ${tracks.filter((t) => t.type === "video").length + 1}`}
                        </span>
                      </div>
                    )}
                  <div
                    data-track-lane-id={track.id}
                    data-track-lane-type={track.type}
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      e.dataTransfer.dropEffect = "copy";
                      setHoverDropTrackId(track.id);
                      if (isMotionPresetDrag(e)) {
                        setMotionDropGuideTime(getTimeFromPointer(e.clientX));
                      }
                    }}
                    onDragLeave={(e) => {
                      if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                        setHoverDropTrackId(null);
                        setMotionDropGuideTime(null);
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setHoverDropTrackId(null);
                      setMotionDropGuideTime(null);
                      if (handleMotionDrop(e, track.id)) {
                        return;
                      }
                      const item = parseDropItem(e);
                      if (item) {
                        const dropTime = getTimeFromPointer(e.clientX);
                        const targetTrack = resolveCompatibleTrackId({
                          nodeType: item.type,
                          preferredTrackId: track.id,
                          tracks,
                        });
                        ensureTrackExists(targetTrack, getTrackKindForClipType(item.type));
                        onAddMediaClipAt?.(item, targetTrack, dropTime);
                        return;
                      }
                      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                        onDropFiles?.(e.dataTransfer.files);
                      }
                    }}
                    style={{ height: `${laneHeight}px` }}
                    className={`shrink-0 border-b border-[#141622] ${
                      isFirstAudio ? "border-t-2 border-t-zinc-700/80" : ""
                    } relative flex items-center transition-colors ${
                      hoverDropTrackId === track.id
                        ? track.type === "audio"
                          ? "bg-emerald-950/40 ring-1 ring-emerald-500/80"
                          : "bg-indigo-950/40 ring-1 ring-indigo-500/80"
                        : trackIdx % 2 === 1
                        ? "bg-white/[0.015]"
                        : "bg-transparent"
                    } ${
                      track.hidden
                        ? "opacity-35 saturate-50"
                        : track.muted
                        ? "opacity-55 saturate-50"
                        : ""
                    }`}
                  >
                    {trackClips.map((clip) => {
                      const isSelected = selectedClipIds.length > 0 ? selectedClipIds.includes(clip.id) : selectedClipId === clip.id;
                      const isTextClip = clip.type === "text";
                      const isCaptionClip = clip.type === "caption" || track.type === "caption" || track.id.startsWith("caption");
                      const isCodeOrShaderClip = clip.type === "code" || clip.type === "shader";
                      const isEffectClip = clip.type === "effect" || (clip.type === "adjustment" && Boolean(clip.effectConfig));
                      const isPlaceholder = isPlaceholderMediaClip(clip);
                      const hasAnimationBadge = Boolean(
                        clip.motionTransition ||
                          clip.effectConfig?.animateInOut ||
                          (clip.textOverlay?.animationIn && clip.textOverlay.animationIn !== "none") ||
                          (clip.textOverlay?.animationOut && clip.textOverlay.animationOut !== "none") ||
                          clip.textOverlay?.customEffectName ||
                          Object.values(clip.transform?.keyframes ?? {}).some((frames) => frames.length > 0)
                      );
                      const clipLeft = clip.start * pixelsPerSecond;
                      const clipWidth = Math.max(32, clip.duration * pixelsPerSecond);
                      const isDragging = activeDragClipId === clip.id;
                      const mt = clip.motionTransition;
                      const hasAdjacentCutSeam = mt
                        ? trackClips.some((prev) => isAdjacentCut(prev, clip))
                        : false;
                      const showCutBadge = Boolean(mt && hasAdjacentCutSeam);
                      const mtWidth = showCutBadge && mt ? Math.max(12, mt.duration * pixelsPerSecond) : 0;
                      const badgeLeft =
                        mt?.position === "out"
                          ? clipLeft - mtWidth / 2
                          : mt?.position === "in"
                            ? clipLeft + mtWidth / 2
                            : clipLeft;

                      return (
                        <Fragment key={clip.id}>
                        <div
                          data-clip-id={clip.id}
                          data-placeholder-clip-id={isPlaceholder ? clip.id : undefined}
                          onPointerDown={(e) => handleClipDragStart(e, clip)}
                          onDragOver={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            e.dataTransfer.dropEffect = "copy";
                            if (isMotionPresetDrag(e)) {
                              setMotionDropGuideTime(getTimeFromPointer(e.clientX));
                            }
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setHoverDropTrackId(null);
                            setMotionDropGuideTime(null);
                            if (handleMotionDrop(e, track.id)) {
                              return;
                            }
                            const item = parseDropItem(e);
                            if (item) {
                              if (
                                isPlaceholder &&
                                (item.type === "video" || item.type === "image") &&
                                onFillPlaceholderClip
                              ) {
                                onFillPlaceholderClip(clip.id, item);
                                return;
                              }
                              const dropTime = getTimeFromPointer(e.clientX);
                              const targetTrack = resolveCompatibleTrackId({
                                nodeType: item.type,
                                preferredTrackId: track.id,
                                tracks,
                              });
                              ensureTrackExists(targetTrack, getTrackKindForClipType(item.type));
                              onAddMediaClipAt?.(item, targetTrack, dropTime);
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
                            ...(isPlaceholder
                              ? {
                                  backgroundImage:
                                    "repeating-linear-gradient(-45deg, rgba(255,255,255,0.045) 0px, rgba(255,255,255,0.045) 6px, transparent 6px, transparent 12px)",
                                }
                              : {}),
                          }}
                          className={`absolute rounded-lg overflow-hidden border cursor-grab active:cursor-grabbing flex items-center group select-none ${
                            isDragging
                              ? "opacity-95 shadow-2xl scale-[1.01] transition-none z-40"
                              : "transition-[border-color,background-color,box-shadow,opacity] duration-150"
                          } ${
                            isCaptionClip
                              ? isSelected
                                ? "bg-gradient-to-b from-orange-500 to-orange-600 border-white ring-1 ring-white/90 shadow-md z-30"
                                : "bg-gradient-to-b from-orange-500/85 to-orange-600/85 border-orange-300/60 hover:from-orange-400/95 hover:to-orange-500/95 hover:border-orange-200 z-10"
                              : isCodeOrShaderClip
                              ? isSelected
                                ? "bg-sky-600 border-white ring-1 ring-white/90 shadow-md z-30"
                                : "bg-sky-600/85 border-sky-300/60 hover:bg-sky-500/95 hover:border-sky-200 z-10"
                              : isEffectClip
                              ? isSelected
                                ? "bg-violet-600 border-white ring-1 ring-white/90 shadow-md z-30"
                                : "bg-violet-600/85 border-violet-300/60 hover:bg-violet-500/95 hover:border-violet-200 z-10"
                              : isTextClip
                              ? isSelected
                                ? "bg-amber-600 border-white ring-1 ring-white/90 shadow-md z-30"
                                : "bg-amber-600/85 border-amber-300/60 hover:bg-amber-500/95 hover:border-amber-200 z-10"
                              : isPlaceholder
                              ? isSelected
                                ? "border-2 border-dashed border-white ring-1 ring-white/85 shadow-md bg-[#313647] z-30"
                                : "border-2 border-dashed border-zinc-300/70 hover:border-white/90 bg-[#272b38] hover:bg-[#2e3342] z-10"
                              : isSelected
                              ? isVideo
                                ? "border-zinc-200 ring-1 ring-white/80 shadow-md bg-[#181a24] z-30"
                                : "border-emerald-300 ring-1 ring-emerald-300/80 shadow-md bg-emerald-700/70 z-30"
                              : isVideo
                              ? "border-white/[0.12] hover:border-white/[0.28] bg-[#141620] z-10"
                              : "border-teal-400/55 hover:border-teal-300/85 bg-teal-950/65 z-10"
                          }`}
                        >
                          {/* Left Trim Handle */}
                          <div
                            onPointerDown={(e) => handleTrimStart(e, clip, "left")}
                            className="absolute left-0 top-0 bottom-0 w-1.5 z-20 cursor-ew-resize hover:bg-white/15 transition flex items-center justify-center opacity-0 group-hover:opacity-100"
                          >
                            <div className="w-0.5 h-3 bg-slate-300 rounded-full" />
                          </div>

                          {/* Adjustment / Color Grade Layer matching Image 6 */}
                          {(clip.type === "adjustment" && !clip.effectConfig) || clip.name.toLowerCase().includes("color grade") ? (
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
                          ) : clip.type === "scene" ? (
                            <div className="w-full h-full relative flex items-center justify-between gap-1.5 px-2.5 overflow-hidden pointer-events-none select-none bg-gradient-to-r from-cyan-600/90 via-teal-500/85 to-sky-600/90 border border-cyan-300/60 rounded-md shadow-sm">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="px-1 py-0.2 rounded bg-black/30 text-[8.5px] font-mono font-bold text-cyan-100 uppercase shrink-0">
                                  {clip.sceneConfig?.renderer === "three-3d"
                                    ? "3D"
                                    : clip.sceneConfig?.renderer === "svg-canvas"
                                    ? "SVG"
                                    : clip.sceneConfig?.renderer === "glsl"
                                    ? "GLSL"
                                    : "2D"}
                                </span>
                                <span className="text-[11px] font-sans font-semibold text-white truncate drop-shadow-xs">
                                  {clip.name}
                                </span>
                              </div>
                              {clip.sceneConfig?.codeOverride?.trim() && (
                                <span className="px-1 py-0.2 rounded bg-black/25 text-[8.5px] font-mono text-cyan-100 shrink-0">
                                  Code
                                </span>
                              )}
                            </div>
                          ) : isCaptionClip ? (
                            <div className="w-full h-full relative flex items-center px-2.5 overflow-hidden pointer-events-none select-none">
                              <span className="text-[11px] font-sans font-semibold text-white truncate drop-shadow-xs">
                                {clip.textOverlay?.text || clip.name || "Caption"}
                              </span>
                              {hasAnimationBadge && (
                                <span className="ml-auto px-1 py-0.2 rounded bg-black/35 text-[8.5px] font-mono text-white/95 uppercase shrink-0">
                                  Anim
                                </span>
                              )}
                            </div>
                          ) : isCodeOrShaderClip ? (
                            <div className="w-full h-full relative flex items-center gap-1.5 px-2.5 overflow-hidden pointer-events-none select-none">
                              <span className="px-1 py-0.2 rounded bg-cyan-500/20 text-[9px] font-mono font-bold text-cyan-300 uppercase shrink-0">
                                {clip.type === "shader" ? "GLSL" : "TSX"}
                              </span>
                              <span className="text-[11px] font-sans font-medium text-cyan-100 truncate">
                                {clip.name || (clip.type === "shader" ? "Shader" : "Code")}
                              </span>
                            </div>
                          ) : isEffectClip ? (
                            <div className="w-full h-full relative flex items-center justify-between gap-1.5 px-2.5 overflow-hidden pointer-events-none select-none">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <SlidersHorizontal className="w-3 h-3 text-white/90 shrink-0" />
                                <span className="text-[11px] font-sans font-semibold text-white truncate">
                                  {clip.effectConfig?.name || clip.name || "Effect"}
                                </span>
                              </div>
                              <span className="px-1.5 py-0.5 rounded bg-black/25 text-[9px] font-mono text-white/90 uppercase shrink-0">
                                {clip.effectConfig?.applyTo === "subject"
                                  ? "Subj"
                                  : clip.effectConfig?.applyTo === "background"
                                    ? "BG"
                                    : "All"}
                              </span>
                              {hasAnimationBadge && (
                                <span className="px-1 py-0.2 rounded bg-black/25 text-[8.5px] font-mono text-white uppercase shrink-0">
                                  Anim
                                </span>
                              )}
                            </div>
                          ) : isTextClip ? (
                            <div className="w-full h-full relative flex items-center justify-between gap-1.5 px-2.5 overflow-hidden pointer-events-none select-none">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <Type className="w-3 h-3 text-white/90 shrink-0" />
                                <span className="text-[11px] font-sans font-semibold text-white truncate">
                                  {clip.textOverlay?.text || clip.name}
                                </span>
                              </div>
                              {hasAnimationBadge && (
                                <span className="px-1.5 py-0.5 rounded bg-black/25 text-[8.5px] font-mono text-white uppercase shrink-0">
                                  Anim
                                </span>
                              )}
                            </div>
                          ) : isPlaceholder ? (
                            <div className="w-full h-full relative flex items-center justify-between gap-1.5 px-2.5 overflow-hidden pointer-events-none select-none">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <Film className="w-3.5 h-3.5 text-zinc-200 shrink-0" strokeWidth={1.5} />
                                <span className="text-[11px] font-sans font-medium text-white truncate tabular-nums">
                                  Drop video · {clip.duration.toFixed(1)}s
                                </span>
                              </div>
                              <span className="px-1.5 py-0.5 rounded bg-black/35 border border-white/25 text-[9px] font-mono text-zinc-100 uppercase shrink-0">
                                Slot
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
                                {hasAnimationBadge && (
                                  <span className="px-1 py-0.5 rounded bg-black/80 text-[8.5px] font-mono font-semibold text-zinc-200 border border-white/15 uppercase shrink-0">
                                    Anim
                                  </span>
                                )}
                              </div>
                            </div>
                          ) : (
                            /* Standard Audio Clip */
                            <div className="w-full h-full relative flex items-center px-2 pointer-events-none select-none bg-teal-950/45 overflow-hidden">
                              <AudioWaveformCanvas
                                clip={clip}
                                width={clipWidth}
                                height={laneHeight - 10}
                                barColor={isSelected ? "#5eead4" : "#2dd4bf"}
                              />
                              <div className="flex items-center gap-1.5 z-10 pl-1 max-w-[85%] truncate">
                                <span className="px-1.5 py-0.5 rounded bg-black/55 border border-white/10 text-[10px] font-sans font-medium text-teal-100 truncate">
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

                          {/* Duration Pill at Bottom-Right (hidden on text clips for a clean text-only pill) */}
                          {!isTextClip && (
                            <span className="pointer-events-none absolute bottom-1 right-2 px-1.5 py-0.5 rounded text-[8px] font-mono font-bold border z-10 bg-black/80 text-white/90 border-white/10 backdrop-blur-xs">
                              {clip.duration.toFixed(1)}s
                            </span>
                          )}

                          {/* Right Trim Handle */}
                          <div
                            onPointerDown={(e) => handleTrimStart(e, clip, "right")}
                            className="absolute right-0 top-0 bottom-0 w-2.5 z-20 cursor-ew-resize hover:bg-white/15 transition flex items-center justify-center opacity-0 group-hover:opacity-100"
                          >
                            <div className="w-0.5 h-3 bg-slate-300 rounded-full" />
                          </div>
                        </div>

                        {/* Circular Cut-Seam Motion Badge (End / Center / Start at Cut) */}
                        {showCutBadge && mt && (
                          <button
                            type="button"
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectMotionTransition?.(clip.id);
                            }}
                            style={{ left: `${badgeLeft}px` }}
                            title={`${mt.name || "Motion"} (${(typeof mt.duration === "number" ? mt.duration : 0).toFixed(1)}s) — Click to edit`}
                            className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 z-40 w-6 h-6 rounded-full shadow-[0_2px_8px_rgba(0,0,0,0.6)] border flex items-center justify-center transition-transform hover:scale-110 cursor-pointer ${
                              inspectedMotionClipId === clip.id
                                ? "bg-white text-zinc-900 border-sky-400 ring-2 ring-sky-400/50 scale-110"
                                : "bg-zinc-100 hover:bg-white text-zinc-900 border-black/25"
                            }`}
                          >
                            <span className="text-[8px] font-bold tracking-tight leading-none">
                              {(mt.shortLabel || mt.name || "MT").slice(0, 3)}
                            </span>
                          </button>
                        )}
                        </Fragment>
                      );
                    })}
                  </div>
                  </Fragment>
                );
              })}

              {/* Dynamic Drop-to-Create Audio Track Zone (Strictly at bottom below Audio) */}
              {hoverDropTrackId === "new-audio" && (
                <div
                  style={{ height: `${AUDIO_LANE_HEIGHT}px` }}
                  className="border-b-2 border-dashed border-emerald-400/80 bg-emerald-950/30 flex items-center justify-center text-xs text-emerald-300 font-semibold select-none pointer-events-none shrink-0 shadow-[0_0_15px_rgba(16,185,129,0.25)]"
                >
                  <span>+ Drop here to create Audio {tracks.filter((t) => t.type === "audio").length + 1}</span>
                </div>
              )}

              <div className="min-h-[48px] shrink-0 pointer-events-none" aria-hidden="true" />

              {/* Vertical Range Boundary Guides Across All Tracks */}
              {hasActiveRange && selectedRange && (
                <div
                  style={{
                    left: `${selectedRange.start * pixelsPerSecond}px`,
                    width: `${Math.max(6, (selectedRange.end - selectedRange.start) * pixelsPerSecond)}px`,
                  }}
                  className="absolute top-0 bottom-0 bg-sky-400/[0.05] border-x border-sky-400/50 pointer-events-none z-20"
                />
              )}

              {/* Rubber-Band Marquee Selection Rectangle */}
              {marqueeRect && (
                <div
                  style={{
                    left: `${marqueeRect.left}px`,
                    top: `${marqueeRect.top}px`,
                    width: `${marqueeRect.width}px`,
                    height: `${marqueeRect.height}px`,
                  }}
                  className="absolute pointer-events-none border border-indigo-400 bg-indigo-500/20 rounded-sm z-50"
                />
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
});
