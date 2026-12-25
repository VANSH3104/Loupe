import { Fragment, memo, useState, useCallback, useMemo, useRef, useEffect, type RefObject } from "react";
import { useDroppable } from "@dnd-kit/core";
import { captureStageCompositeDataUrl } from "@/lib/ai/agent-context-transfer";
import Moveable from "react-moveable";
import {
  Play,
  Pause,
  ChevronLeft,
  ChevronRight,
  Maximize,
  Minimize,
  Volume2,
  VolumeX,
  RotateCcw,
  RotateCw,
  Move,
  Grid,
  Crosshair,
  AlertTriangle,
  Link2,
  FolderSearch,
  Check,
  X,
  Crop,
  ChevronDown,
  FastForward,
  Magnet,
  Lock,
  Eye,
  Undo2,
  Redo2,
  Copy,
  Trash2,
  AlignCenterHorizontal,
  AlignCenterVertical,
  ArrowUp,
  ArrowDown,
  MousePointer2,
  ZoomIn,
  ZoomOut,
  AlignLeft,
  AlignCenter,
  AlignRight,
  MoveVertical,
  Contrast,
  Droplet,
  BookmarkPlus,
  CopyCheck,
  Pencil,
  Film,
} from "lucide-react";
import { isPlaceholderMediaClip } from "@/lib/timeline-wireframe";
import type { AspectRatio, MatteBrushStroke, MatteSelectionPrompt, PresetDragItem, StageSlot, TimelineClip, UploadedMedia } from "@/types/editor";
import { defaultClipTransform } from "@/types/editor";
import type { ClipTransform } from "@/types/models";
import {
  alignStageSlots,
  reorderStageSlot,
  duplicateStageSlot,
  compute_slot_draw_rect,
  readSlotContent,
} from "@/lib/stage-presets";
import { computeGrading, mergeColorGrades } from "@/lib/color-grading";
import {
  screenToCanvasCoordinates,
  computeDroppedObjectRect,
  type CanvasCoordinates,
} from "@/lib/canvas-coords";
import { subscribeDragGhost, getGlobalDraggedMedia } from "@/lib/drag-store";
import { getPlaybackTime, subscribePlaybackTime } from "@/lib/playback-store";
import { evaluateMotionAtTime, evaluateTransformKeyframes, getCutMotionForClip, isAdjacentCut, isDualClipTransition, isDualTransition } from "@/lib/motion-engine";
import {
  type CaptionCue,
  type CaptionStyleId,
} from "@/lib/captions-engine";
import { computeEffectClipCssFilter } from "@/lib/video-effects-registry";
import type { CoreCreativeElementType, CreativeElement } from "@/lib/elements";
import {
  evaluateTextAnimation,
  EDITOR_FONT_FAMILIES,
} from "@/lib/text-animations";
import { evaluateCustomTextEffect } from "@/lib/text-effect-runner";
import { CompositorStage } from "./CompositorStage";
import { resolveTextFontSizePx, resolveTextStyle, textStageScale } from "@/lib/text-style-resolver";
import { isClipStyleDirty, saveClipStyleAsPreset } from "@/lib/caption-presets-registry";
import { toast } from "sonner";
import { positionUnitPx } from "@/lib/unified-webgl-compositor";
import { CodeShaderOverlay, computeEffectEnvelope, getTrackLayerZIndex } from "./CodeShaderOverlay";
import { SceneOverlay } from "./SceneOverlay";
import {
  cancelClipMatteAnalysis,
  getEffectAlphaMaskCanvas,
  getFastPlayableUrl,
  getInvertedTextMaskDataUrl,
  preAnalyzeClipMattes,
  prewarmSubjectSegmenter,
  renderForegroundPersonMask,
  subscribeMatteAnalysisProgress,
  warmFastPlayableUrl,
} from "@/lib/subject-segmentation";
import type { MatteAnalysisProgress } from "@/lib/segmentation";
import {
  DEFAULT_MATTE_PARAMS,
  resolveClipSourceTime,
  resolveClipSpeedAtTime,
  resolveMediaIdentity,
} from "@/lib/matting";
import {
  IDENTITY_AFFINE,
  clientPointToMediaUv,
  parseTransformOrigin,
  type Affine2D,
} from "@/lib/matting/matte-coords";
import { timelineSync, type TimelineSyncState } from "@/lib/timeline-sync";
import { coalescedSeekVideo, videoFrameCache } from "@/lib/video-frame-cache";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { StepperPill } from "@/components/ui/stepper-pill";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@/components/ui/toggle-group";
import { SliderRow } from "@/components/ui/slider-row";
import { StudioColorPicker } from "@/components/ui/studio-color-picker";

interface VideoPlayerProps {
  videoUrl: string | null;
  videoRef: RefObject<HTMLVideoElement | null>;
  mediaType?: "video" | "audio" | "image";
  mediaName?: string;
  clips?: TimelineClip[];
  selectedClipId?: string | null;
  isPlaying: boolean;
  setIsPlaying: (p: boolean | ((prev: boolean) => boolean)) => void;
  currentTime: number;
  setCurrentTime: (t: number | ((prev: number) => number)) => void;
  totalDuration: number;
  videoScale: number;
  setVideoScale?: (s: number | ((prev: number) => number)) => void;
  aspectRatio: AspectRatio;
  setAspectRatio?: (aspect: AspectRatio) => void;
  transform?: ClipTransform;
  onUpdateTransform?: (t: Partial<ClipTransform>, recordUndo?: boolean) => void;
  onRecordHistory?: (actionName: string) => void;
  onDropFiles: (files: FileList | null) => void;
  onDropMediaOnCanvas?: (media: UploadedMedia | PresetDragItem, screenX: number, screenY: number) => void;
  onDropFilesOnCanvas?: (files: FileList | null, screenX: number, screenY: number) => void;
  onRelinkMedia?: (file: File) => void;
  onRelinkFolder?: (files: FileList | null) => void;
  relinkRevision?: number;
  colorGrade?: any;
  skimmerTime?: number | null;
  onSelectClip?: (id: string | null) => void;
  onUpdateStageSlots?: (clipId: string, slots: StageSlot[], presetId?: string, presetName?: string, recordUndo?: boolean) => void;
  selectedSlotIds?: string[];
  onSelectSlotIds?: (ids: string[]) => void;
  onUndo?: () => void;
  onRedo?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  creativeElements?: readonly CreativeElement[];
  selectedElementIds?: readonly string[];
  onSelectElements?: (ids: string[]) => void;
  onCreateElement?: (type: CoreCreativeElementType, overrides?: Record<string, unknown>) => void;
  onUpdateElement?: (id: string, patch: Partial<CreativeElement>, recordUndo?: boolean) => void;
  onDeleteElements?: (ids: string[]) => void;
  onDuplicateElement?: (id: string) => void;
  onGroupSelected?: () => void;
  onUngroupElement?: (groupId: string) => void;
  onReorderElement?: (id: string, deltaLayer: number) => void;
  captionCues?: CaptionCue[];
  captionStyleId?: CaptionStyleId;
  onUpdateTextOverlay?: (
    clipId: string,
    patch: Partial<NonNullable<TimelineClip["textOverlay"]>>
  ) => void;
  onApplyTextStyleToAll?: (clipId: string) => void;
  isCircleFrameActive?: boolean;
  annotatedRegions?: Array<{
    xPct: number;
    yPct: number;
    wPct: number;
    hPct: number;
    timeSec: number;
  }>;
  onCircleFrameRegion?: (region: {
    xPct: number;
    yPct: number;
    wPct: number;
    hPct: number;
    timeSec: number;
    frameImageDataUrl?: string;
  }) => void;
  trackOrderIds?: string[];
  activeMatteBrush?: {
    clipId: string;
    mode: "add" | "remove" | "restore";
    radius: number;
    scope?: "matte" | "text" | "effect";
    windowDurationSec?: number;
  } | null;
  onAddMatteBrushStroke?: (clipId: string, stroke: MatteBrushStroke) => void;
}

/**
 * Isolated, memoized media renderer for each Stage composition slot.
 * Keeps <video> element identity, playback state, and seeking completely
 * decoupled from selection overlays and Moveable interaction updates.
 */
const StageSlotMedia = memo(function StageSlotMedia({
  mediaUrl,
  isImg,
  label,
  shortLabel,
  trackId,
  itemStyle,
  isPlaying,
  effectiveTime,
  trackStart,
  trackOffset,
}: {
  mediaUrl: string | null;
  isImg: boolean;
  label: string;
  shortLabel?: string;
  trackId?: string;
  itemStyle: React.CSSProperties;
  isPlaying: boolean;
  effectiveTime: number;
  trackStart?: number;
  trackOffset?: number;
}) {
  const videoElRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = videoElRef.current;
    if (!el || isImg || !mediaUrl) return;

    const targetTime =
      trackStart !== undefined
        ? Math.max(0, effectiveTime - trackStart + (trackOffset || 0))
        : effectiveTime;

    if (el.readyState >= 2 && !el.seeking && Math.abs(el.currentTime - targetTime) > 0.35) {
      el.currentTime = targetTime;
    }
    if (isPlaying && el.paused) {
      el.play().catch(() => {});
    } else if (!isPlaying && !el.paused) {
      el.pause();
    }
  }, [mediaUrl, isImg, isPlaying, effectiveTime, trackStart, trackOffset]);

  if (!mediaUrl) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center border border-dashed border-[#292a34] bg-[#101116]/80 text-zinc-500 text-[10px] font-mono pointer-events-none">
        <span className="font-medium text-zinc-300">{shortLabel || label}</span>
        <span className="text-[9px] text-zinc-500 mt-0.5">
          {trackId ? trackId.toUpperCase() : "Unassigned"}
        </span>
      </div>
    );
  }

  if (isImg) {
    return (
      <img
        src={mediaUrl}
        alt={label}
        style={itemStyle}
        className="pointer-events-none select-none max-w-none max-h-none"
      />
    );
  }

  return (
    <video
      ref={videoElRef}
      src={mediaUrl}
      style={itemStyle}
      className="pointer-events-none select-none max-w-none max-h-none"
      muted
      playsInline
      autoPlay={isPlaying}
    />
  );
});

export function VideoPlayer({
  videoUrl,
  videoRef,
  mediaType = "video",
  mediaName,
  clips = [],
  selectedClipId,
  isPlaying,
  setIsPlaying,
  currentTime,
  setCurrentTime,
  totalDuration,
  videoScale,
  setVideoScale,
  aspectRatio,
  transform = { scale: 1, positionX: 0, positionY: 0, rotation: 0, opacity: 1 },
  onUpdateTransform,
  onRecordHistory,
  onDropFiles,
  onDropMediaOnCanvas,
  onDropFilesOnCanvas,
  onRelinkMedia,
  onRelinkFolder,
  relinkRevision,
  colorGrade,
  skimmerTime,
  onSelectClip,
  onUpdateStageSlots,
  selectedSlotIds = [],
  onSelectSlotIds,
  onUndo,
  onRedo,
  canUndo = false,
  canRedo = false,
  captionCues = [],
  captionStyleId = "clean",
  onUpdateTextOverlay,
  onApplyTextStyleToAll,
  isCircleFrameActive = false,
  annotatedRegions = [],
  onCircleFrameRegion,
  trackOrderIds,
  activeMatteBrush = null,
  onAddMatteBrushStroke,
}: VideoPlayerProps) {
  const [isMuted, setIsMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showGrid, setShowGrid] = useState(false);
  const [showSafeAreas, setShowSafeAreas] = useState(false);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [clipToOutput, setClipToOutput] = useState(false);
  const [isInteractingSlot, setIsInteractingSlot] = useState(false);
  const [isPanMode, setIsPanMode] = useState(false);
  const [isPanningContent, setIsPanningContent] = useState(false);
  const panStartRef = useRef<{ startX: number; startY: number; initialOffsetX: number; initialOffsetY: number } | null>(null);
  const [stageSize, setStageSize] = useState({ width: 800, height: 450 });
  const [hoverDropCoords, setHoverDropCoords] = useState<CanvasCoordinates | null>(null);
  const stageContainerRef = useRef<HTMLDivElement | null>(null);
  const slotRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const moveableRef = useRef<Moveable | null>(null);
  const [failedUrls, setFailedUrls] = useState<Set<string>>(new Set());
  const [drawPoints, setDrawPoints] = useState<Array<{ x: number; y: number }> | null>(null);

  useEffect(() => {
    if (!isCircleFrameActive) {
      setDrawPoints(null);
    }
  }, [isCircleFrameActive]);

  useEffect(() => {
    if (relinkRevision !== undefined && relinkRevision > 0) {
      setFailedUrls(new Set());
    }
  }, [relinkRevision]);

  // Register high-precision canvas coordinate resolver and drop executor for drag-store
  const { setNodeRef: setCanvasDroppableRef } = useDroppable({ id: "canvas-stage" });
  const setCanvasStageNodeRef = useCallback(
    (node: HTMLDivElement | null) => {
      canvasStageRef.current = node;
      setCanvasDroppableRef(node);
    },
    [setCanvasDroppableRef]
  );

  useEffect(() => {
    (window as any).__CANVAS_RESOLVE_COORDS__ = (clientX: number, clientY: number) => {
      const el = stageContainerRef.current || canvasStageRef.current;
      if (!el) return null;
      return screenToCanvasCoordinates(clientX, clientY, el);
    };

    (window as any).__CANVAS_DROP_MEDIA__ = (media: UploadedMedia, clientX: number, clientY: number) => {
      onDropMediaOnCanvas?.(media, clientX, clientY);
    };

    return () => {
      delete (window as any).__CANVAS_RESOLVE_COORDS__;
      delete (window as any).__CANVAS_DROP_MEDIA__;
    };
  }, [onDropMediaOnCanvas]);

  // Subscribe to live drag ghost for smooth, rAF-aligned placement preview
  useEffect(() => {
    return subscribeDragGhost((state) => {
      if (state?.isOverCanvas && state.canvasX !== undefined && state.canvasY !== undefined) {
        setHoverDropCoords({
          xPercent: state.canvasX,
          yPercent: state.canvasY,
          xPx: 0,
          yPx: 0,
          canvasWidth: 0,
          canvasHeight: 0,
          isInside: true,
        });
      } else {
        setHoverDropCoords((prev) => (prev ? null : prev));
      }
    });
  }, []);

  useEffect(() => {
    const el = stageContainerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const obs = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) {
          setStageSize({ width, height });
        }
      }
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);
  const isColorSplitCompareInit = typeof window !== "undefined" && Boolean((window as any).__COLOR_SPLIT_COMPARE__);
  const [isColorSplitCompare, setIsColorSplitCompare] = useState<boolean>(isColorSplitCompareInit);
  const [brushCursor, setBrushCursor] = useState<{ x: number; y: number; sizePx: number } | null>(null);
  const relinkInputRef = useRef<HTMLInputElement | null>(null);
  const folderRelinkInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const handleSplitChange = (e: any) => {
      setIsColorSplitCompare(Boolean(e.detail));
    };
    window.addEventListener("color-split-compare-change", handleSplitChange);
    return () => window.removeEventListener("color-split-compare-change", handleSplitChange);
  }, []);

  const [playbackTime, setPlaybackTime] = useState<number>(() => getPlaybackTime());
  const [editingTextClipId, setEditingTextClipId] = useState<string | null>(null);
  const editingOpenedAtRef = useRef<number>(0);
  const inlineTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const scrubPreviewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const subjectMaskCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageCompositeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const activeSubjectSourceRef = useRef<HTMLImageElement | HTMLVideoElement | null>(null);
  const lastAttachedSyncElRef = useRef<HTMLVideoElement | null>(null);
  const mediaElementByClipIdRef = useRef<Record<string, HTMLImageElement | HTMLVideoElement | null>>({});
  const [subjectSourceEpoch, setSubjectSourceEpoch] = useState(0);
  useEffect(() => {
    if (!editingTextClipId) return;
    const raf = requestAnimationFrame(() => {
      const el = inlineTextareaRef.current;
      if (el) {
        el.focus();
        el.select();
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [editingTextClipId]);
  const clipsRefForClock = useRef(clips);
  clipsRefForClock.current = clips;
  useEffect(() => {
    if (!isPlaying) return;
    setPlaybackTime(getPlaybackTime());
    let lastPushAt = performance.now();
    let lastBoundaryKey = "";
    return subscribePlaybackTime((t) => {
      const list = clipsRefForClock.current;
      let needsSmoothUi = false;
      let boundaryKey = "";
      for (let i = 0; i < list.length; i++) {
        const c = list[i];
        const preWin = c.motionTransition ? Math.max(0.75, (c.motionTransition.duration || 1.5) / 2) : 0.75;
        if (t >= c.start - preWin && t <= c.start + c.duration + preWin) {
          boundaryKey += `${c.id},`;
          if (
            c.motionTransition ||
            c.type === "text" ||
            c.type === "caption" ||
            c.type === "scene" ||
            c.type === "shader" ||
            c.type === "code" ||
            c.type === "stage"
          ) {
            needsSmoothUi = true;
          }
        }
      }
      const now = performance.now();
      const minInterval = needsSmoothUi ? 33 : 200;
      if (boundaryKey !== lastBoundaryKey || now - lastPushAt >= minInterval) {
        lastBoundaryKey = boundaryKey;
        lastPushAt = now;
        setPlaybackTime(t);
      }
    });
  }, [isPlaying]);

  // When hovering on timeline, effective preview time tracks cursor point by point; otherwise tracks playhead
  const activeTime = isPlaying ? playbackTime : currentTime;
  const effectiveTime = !isPlaying && skimmerTime !== null && skimmerTime !== undefined ? skimmerTime : activeTime;

  const maxActiveMediaZ = useMemo(() => {
    let maxZ = 10;
    for (let i = 0; i < (clips?.length ?? 0); i++) {
      const c = clips[i];
      if (c.type !== "video" && c.type !== "image") continue;
      if (effectiveTime < c.start || effectiveTime >= c.start + c.duration) continue;
      const z = getTrackLayerZIndex(c.trackId, trackOrderIds, 10 + i);
      if (z > maxZ) maxZ = z;
    }
    return maxZ;
  }, [clips, effectiveTime, trackOrderIds, isPlaying]);

  const hasBehindSubjectText = useMemo(
    () =>
      clips.some(
        (c) =>
          (c.type === "text" || Boolean(c.textOverlay?.text)) &&
          Boolean(c.textOverlay?.behindSubject) &&
          effectiveTime >= c.start &&
          effectiveTime <= c.start + c.duration
      ),
    [clips, effectiveTime]
  );

  const [fastBlobEpoch, setFastBlobEpoch] = useState(0);

  useEffect(() => {
    for (const c of clips) {
      if (c.type === "video" && c.url) {
        warmFastPlayableUrl(c.url, () => setFastBlobEpoch((n) => n + 1));
      }
    }
  }, [clips]);

  useEffect(() => {
    if (
      clips.some(
        (c) =>
          Boolean(c.textOverlay?.behindSubject) ||
          c.effectConfig?.applyTo === "subject" ||
          c.effectConfig?.applyTo === "background"
      )
    ) {
      prewarmSubjectSegmenter();
    }
  }, [clips]);

  const getTrackEffectFiltersForClip = useCallback(
    (clipTrackId: string, isText = false) => {
      if (!clips || clips.length === 0) {
        return { trackFilter: "", subjectFilter: "", hasScoped: false };
      }
      const clipIdx = trackOrderIds ? trackOrderIds.indexOf(clipTrackId) : -1;
      const allParts: string[] = [];
      const bgParts: string[] = [];
      const subjectParts: string[] = [];
      let hasAnyScoped = false;
      for (const c of clips) {
        if ((c.type !== "effect" && c.type !== "adjustment") || c.disabled || !c.effectConfig) continue;
        if (effectiveTime < c.start || effectiveTime >= c.start + c.duration) continue;
        const fxIdx = trackOrderIds ? trackOrderIds.indexOf(c.trackId) : -1;
        if (isText) {
          if (clipIdx < 0 || fxIdx < 0 || fxIdx >= clipIdx) continue;
        } else if (clipIdx >= 0 && fxIdx >= 0 && fxIdx > clipIdx) {
          continue;
        }
        const scope = c.effectConfig.applyTo ?? "all";
        if (scope === "background" || scope === "subject") {
          hasAnyScoped = true;
        }
        const localT = effectiveTime - c.start;
        const env = computeEffectEnvelope(c.effectConfig, localT, c.duration);
        const css = computeEffectClipCssFilter(c.effectConfig, env);
        if (!css) continue;
        if (scope === "background") {
          bgParts.push(css);
        } else if (scope === "subject") {
          subjectParts.push(css);
        } else {
          allParts.push(css);
        }
      }
      return {
        trackFilter: [...allParts, ...bgParts].join(" "),
        subjectFilter: [...allParts, ...subjectParts].join(" "),
        hasScoped: hasAnyScoped || bgParts.length > 0 || subjectParts.length > 0,
      };
    },
    [clips, effectiveTime, trackOrderIds]
  );

  const { activeTrackEffectFilter, activeSubjectEffectFilter, hasScopedTrackEffect, hasScopedCssEffect } = useMemo(() => {
    const res = getTrackEffectFiltersForClip("", false);
    return {
      activeTrackEffectFilter: res.trackFilter,
      activeSubjectEffectFilter: res.subjectFilter,
      hasScopedTrackEffect: res.hasScoped,
      hasScopedCssEffect: res.hasScoped && Boolean(res.trackFilter || res.subjectFilter),
    };
  }, [getTrackEffectFiltersForClip]);

  const getMatteNormalizedPoint = useCallback((clientX: number, clientY: number, clipId?: string) => {
    // Hit-test against the clip's own media element (it carries the real pan/scale/rotation),
    // falling back to the mirrored cutout canvas, then the stage.
    const el: HTMLElement | null =
      (clipId ? mediaElementByClipIdRef.current[clipId] : null) ??
      activeSubjectSourceRef.current ??
      subjectMaskCanvasRef.current ??
      stageContainerRef.current;
    if (!el) return { x: 0.5, y: 0.5, rectWidth: 640, rectHeight: 360 };
    let natW = 0;
    let natH = 0;
    if (el instanceof HTMLVideoElement) {
      natW = el.videoWidth;
      natH = el.videoHeight;
    } else if (el instanceof HTMLImageElement) {
      natW = el.naturalWidth;
      natH = el.naturalHeight;
    } else if (el instanceof HTMLCanvasElement) {
      natW = el.width;
      natH = el.height;
    }
    const cs = window.getComputedStyle(el);
    const layoutW = el.offsetWidth;
    const layoutH = el.offsetHeight;
    // Untransformed layout box in client px: offsetParent rect + offsets (ancestor zoom included).
    let layoutRect: { left: number; top: number; width: number; height: number };
    const parent = el.offsetParent as HTMLElement | null;
    if (parent && parent.offsetWidth > 0 && parent.offsetHeight > 0) {
      const pr = parent.getBoundingClientRect();
      const zx = pr.width / parent.offsetWidth;
      const zy = pr.height / parent.offsetHeight;
      layoutRect = {
        left: pr.left + (parent.clientLeft + el.offsetLeft) * zx,
        top: pr.top + (parent.clientTop + el.offsetTop) * zy,
        width: layoutW * zx,
        height: layoutH * zy,
      };
    } else {
      const r = el.getBoundingClientRect();
      layoutRect = { left: r.left, top: r.top, width: r.width, height: r.height };
    }
    let transform: Affine2D = IDENTITY_AFFINE;
    if (cs.transform && cs.transform !== "none") {
      const m = new DOMMatrixReadOnly(cs.transform);
      transform = { a: m.a, b: m.b, c: m.c, d: m.d, e: m.e, f: m.f };
    }
    const fit = cs.objectFit === "cover" || cs.objectFit === "fill" ? cs.objectFit : "contain";
    const hit = clientPointToMediaUv({
      clientX,
      clientY,
      layoutRect,
      layoutWidth: layoutW,
      layoutHeight: layoutH,
      transform,
      origin: parseTransformOrigin(cs.transformOrigin, layoutW, layoutH),
      naturalWidth: natW,
      naturalHeight: natH,
      objectFit: el === stageContainerRef.current ? "fill" : fit,
    });
    return { x: hit.x, y: hit.y, rectWidth: hit.rectWidth, rectHeight: hit.rectHeight };
  }, []);

  const hasClipMatteCutout = useMemo(
    () =>
      clips.some(
        (c) =>
          (c.type === "video" || c.type === "image") &&
          effectiveTime >= c.start &&
          effectiveTime < c.start + c.duration &&
          Boolean(c.matte?.enabled) &&
          (c.matte?.outputMode === "cutout" ||
            c.matte?.outputMode === "erase-subject" ||
            c.matte?.outputMode === "manual")
      ),
    [clips, effectiveTime]
  );


  const needsSubjectMask = hasBehindSubjectText || hasScopedTrackEffect || hasClipMatteCutout;
  // Set by CompositorStage once it draws; editing modes switch back to the DOM preview.
  const [compositorReady, setCompositorReady] = useState(false);
  const latestClipsRef = useRef(clips);
  latestClipsRef.current = clips;
  const [matteReadyForMask, setMatteReadyForMask] = useState(true);
  const [textMaskUrl, setTextMaskUrl] = useState<string | null>(null);
  const [matteProgress, setMatteProgress] = useState<MatteAnalysisProgress | null>(null);
  const samDragStartRef = useRef<{ x: number; y: number } | null>(null);
  const [samBoxPreview, setSamBoxPreview] = useState<[number, number, number, number] | null>(null);
  const [liveMatteStroke, setLiveMatteStroke] = useState<{
    clipId: string;
    stroke: {
      id: string;
      mode: "add" | "remove" | "restore";
      scope?: "matte" | "text" | "effect";
      points: Array<{ x: number; y: number }>;
      radius: number;
      softness: number;
    };
  } | null>(null);
  const lastLiveStrokeEmitRef = useRef<number>(0);

  useEffect(() => {
    return subscribeMatteAnalysisProgress((progress) => {
      setMatteProgress(progress);
      if (progress.status === "done" || (progress.completed > 0 && progress.completed % 5 === 0)) {
        window.dispatchEvent(new CustomEvent("loupe-matte-frame-ready"));
      }
    });
  }, []);

  const matteFingerprint = useMemo(
    () =>
      clips
        .filter(
          (c) =>
            (c.type === "video" || c.type === "image") &&
            (c.matte?.enabled || Boolean(c.matte?.params) || (c.matte?.strokes?.length ?? 0) > 0)
        )
        .map(
          (c) =>
            `${c.id}:${c.matte?.enabled ? 1 : 0}:${c.matte?.outputMode ?? "fg"}:${JSON.stringify(c.matte?.params ?? {})}:${(c.matte?.strokes ?? []).map((s) => `${s.id}:${s.scope ?? "matte"}:${s.mode}:${s.points.length}:${s.timeRange?.join("-") ?? "all"}`).join(",")}`
        )
        .join("|") + `|live:${liveMatteStroke?.clipId ?? ""}:${liveMatteStroke?.stroke.points.length ?? 0}`,
    [clips, liveMatteStroke]
  );

  useEffect(() => {
    // The compositor segments for itself; a second producer would race it.
    if (!needsSubjectMask || compositorReady) return;
    let disposed = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let maskReqSeq = 0;

    const syncMaskFromState = (syncState: TimelineSyncState) => {
      if (disposed) return;
      const mySeq = ++maskReqSeq;
      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
      const tNow = syncState.timelineTimeSec;
      const latestCutoutClip = latestClipsRef.current.find(
        (c) =>
          (c.type === "video" || c.type === "image") &&
          tNow >= c.start &&
          tNow < c.start + c.duration &&
          Boolean(c.matte?.enabled) &&
          (c.matte?.outputMode === "cutout" ||
            c.matte?.outputMode === "erase-subject" ||
            c.matte?.outputMode === "manual")
      );
      const syncedId = syncState.activeClip?.id;
      const freshSynced = syncedId
        ? latestClipsRef.current.find(
            (c) => c.id === syncedId && (c.type === "video" || c.type === "image")
          )
        : undefined;
      const activeMediaAtTime =
        latestClipsRef.current.find(
          (c) =>
            (c.type === "video" || c.type === "image") &&
            tNow >= c.start &&
            tNow < c.start + c.duration
        ) ??
        latestClipsRef.current.find((c) => c.type === "video" || c.type === "image");
      const activeVisualClip =
        latestCutoutClip ??
        freshSynced ??
        (syncState.activeClip?.type === "video" || syncState.activeClip?.type === "image"
          ? syncState.activeClip
          : undefined) ??
        activeMediaAtTime;

      const sourceEl =
        (activeVisualClip ? mediaElementByClipIdRef.current[activeVisualClip.id] : null) ??
        activeSubjectSourceRef.current ??
        videoRef.current;
      const canvasEl = subjectMaskCanvasRef.current;
      if (!sourceEl || !canvasEl) {
        retryTimer = setTimeout(() => {
          if (!disposed) syncMaskFromState(timelineSync.getSnapshot());
        }, 120);
        return;
      }

      // Mirror exact CSS geometry/filters from the active media element so the
      // foreground cutout aligns 1:1 with panned, scaled, rotated, or graded media.
      canvasEl.style.transform = sourceEl.style.transform;
      canvasEl.style.transformOrigin = sourceEl.style.transformOrigin || "center";
      canvasEl.style.clipPath = sourceEl.style.clipPath;
      canvasEl.style.borderRadius = sourceEl.style.borderRadius;
      canvasEl.style.opacity =
        !hasClipMatteCutout && !hasScopedCssEffect
          ? "0"
          : sourceEl.dataset.matteOpacity || sourceEl.style.opacity || "1";
      const targetCanvasZ =
        sourceEl.dataset.matteZ || String(maxActiveMediaZ + 1);
      if (canvasEl.style.zIndex !== targetCanvasZ) {
        canvasEl.style.zIndex = targetCanvasZ;
      }

      const isEraseSubject =
        Boolean(activeVisualClip?.matte?.enabled) &&
        activeVisualClip?.matte?.outputMode === "erase-subject";
      const clipFx = getTrackEffectFiltersForClip(activeVisualClip?.trackId ?? "", false);
      const ownGradeCss = computeGrading(
        activeVisualClip?.colorGrade || colorGrade,
        activeVisualClip?.id ?? "subject-mask"
      ).filterCss || "";
      if (clipFx.hasScoped) {
        const scopedFilter = isEraseSubject ? clipFx.trackFilter : clipFx.subjectFilter;
        canvasEl.style.filter = [ownGradeCss, scopedFilter].filter(Boolean).join(" ");
      } else {
        canvasEl.style.filter = [ownGradeCss, clipFx.trackFilter].filter(Boolean).join(" ");
      }
      const maskCacheKey = activeVisualClip
        ? resolveMediaIdentity(activeVisualClip)
        : "subject";

      const defaultMatteParams = {
        ...DEFAULT_MATTE_PARAMS,
        edgeRefinement: 0.92,
        edgeFeather: 0.08,
        hairDetail: 0.85,
        spillRemoval: hasBehindSubjectText && !hasScopedTrackEffect ? 0.2 : 0.75,
      };
      const rawMatte = activeVisualClip?.matte;
      const liveAppend =
        liveMatteStroke && liveMatteStroke.clipId === activeVisualClip?.id
          ? [liveMatteStroke.stroke]
          : [];
      const allStrokes = [...(rawMatte?.strokes ?? []), ...liveAppend];
      const effectScopedStrokes = allStrokes.filter(
        (s) => s.scope === "effect"
      );
      const textScopedStrokes = allStrokes.filter(
        (s) => s.scope === "text"
      );
      const scopedStrokes = allStrokes.filter(
        (s) => (s.scope ?? "matte") === "matte"
      );
      const effectiveMatteState = rawMatte?.enabled
        ? { ...rawMatte, strokes: scopedStrokes }
        : needsSubjectMask
        ? {
            enabled: true,
            modelId: "mediapipe-selfie-v1",
            version: 1,
            outputMode: "foreground-behind" as const,
            strokes: scopedStrokes,
            params: rawMatte?.params ?? defaultMatteParams,
          }
        : rawMatte;

      void renderForegroundPersonMask(sourceEl, canvasEl, maskCacheKey, {
        filePath: activeVisualClip?.filePath ?? "",
        timeSec: syncState.sourceTimeSec,
        sourceFrameTimestampSec: syncState.sourceFrameTimestampSec,
        fps: syncState.fps,
        mediaKey: syncState.mediaKey ?? maskCacheKey,
        clipId: activeVisualClip?.id,
        clipName: activeVisualClip?.name,
        isPlaying: syncState.isPlaying,
        previewMode: syncState.mode,
        quality: "preview",
        matteState: effectiveMatteState,
        effectStrokes: effectScopedStrokes,
        textStrokes: textScopedStrokes,
        computeEffectMask: hasScopedTrackEffect,
        computeTextMask: hasBehindSubjectText,
      }).then((drew) => {
        if (disposed || mySeq !== maskReqSeq) return;
        setMatteReadyForMask(drew || !syncState.isPlaying);
        if (drew) {
          if (hasBehindSubjectText) {
            setTextMaskUrl(getInvertedTextMaskDataUrl());
          }
          window.dispatchEvent(new CustomEvent("subject-mask-updated"));
        } else {
          retryTimer = setTimeout(() => {
            if (!disposed) syncMaskFromState(timelineSync.getSnapshot());
          }, 180);
        }
      });
    };

    const handleSourceReady = () => {
      if (!disposed) syncMaskFromState(timelineSync.getSnapshot());
    };

    const initialSource = activeSubjectSourceRef.current ?? videoRef.current;
    if (initialSource instanceof HTMLVideoElement) {
      initialSource.addEventListener("loadeddata", handleSourceReady);
      initialSource.addEventListener("seeked", handleSourceReady);
      initialSource.addEventListener("canplay", handleSourceReady);
    } else if (initialSource instanceof HTMLImageElement) {
      initialSource.addEventListener("load", handleSourceReady);
    }

    syncMaskFromState(timelineSync.getSnapshot());
    const unsubscribe = timelineSync.subscribe(syncMaskFromState);
    const onFrameReady = () => {
      if (!disposed && !timelineSync.getSnapshot().isPlaying) {
        syncMaskFromState(timelineSync.getSnapshot());
      }
    };
    window.addEventListener("loupe-matte-frame-ready", onFrameReady);

    // Refresh text mask when subject mask updates (for behindSubject text)
    const onSubjectMaskUpdated = () => {
      if (!disposed && hasBehindSubjectText) {
        setTextMaskUrl(getInvertedTextMaskDataUrl());
      }
    };
    window.addEventListener("subject-mask-updated", onSubjectMaskUpdated);

    return () => {
      disposed = true;
      if (retryTimer) clearTimeout(retryTimer);
      window.removeEventListener("loupe-matte-frame-ready", onFrameReady);
      window.removeEventListener("subject-mask-updated", onSubjectMaskUpdated);
      if (initialSource instanceof HTMLVideoElement) {
        initialSource.removeEventListener("loadeddata", handleSourceReady);
        initialSource.removeEventListener("seeked", handleSourceReady);
        initialSource.removeEventListener("canplay", handleSourceReady);
      } else if (initialSource instanceof HTMLImageElement) {
        initialSource.removeEventListener("load", handleSourceReady);
      }
      unsubscribe();
    };
  }, [needsSubjectMask, hasBehindSubjectText, hasScopedTrackEffect, hasScopedCssEffect, activeTrackEffectFilter, activeSubjectEffectFilter, subjectSourceEpoch, matteFingerprint, maxActiveMediaZ, videoRef, compositorReady]);

  // Background pre-analysis for active video clips needing subject masks
  useEffect(() => {
    if (!needsSubjectMask) {
      cancelClipMatteAnalysis();
      setMatteProgress(null);
      return;
    }
    const snap = timelineSync.getSnapshot();
    const targetClip =
      clips.find(
        (c) =>
          c.type === "video" &&
          snap.timelineTimeSec >= c.start &&
          snap.timelineTimeSec < c.start + c.duration &&
          (c.matte?.enabled || hasBehindSubjectText || hasScopedTrackEffect)
      ) ?? clips.find((c) => c.type === "video" && c.matte?.enabled);

    if (!targetClip) return;
    const rawUrl = getFastPlayableUrl(targetClip.url) || targetClip.url;
    if (!rawUrl) return;

    const clipKey = resolveMediaIdentity(targetClip);
    void preAnalyzeClipMattes({
      clipKey,
      sourceUrl: rawUrl,
      durationSec: Math.max(0.5, targetClip.duration),
      fps: snap.fps,
      centerTimeSec: snap.sourceTimeSec,
      direction: targetClip.reverse ? "reverse" : "forward",
      engineId: targetClip.matte?.engine ?? "auto",
      prompts: targetClip.matte?.prompts,
    });

    return () => {
      cancelClipMatteAnalysis(clipKey);
    };
  }, [needsSubjectMask, hasBehindSubjectText, hasScopedTrackEffect, matteFingerprint, clips]);

  // Instant cached-frame preview layer during paused hover/scrubbing while <video> seeks
  useEffect(() => {
    let disposed = false;
    const syncScrubPreview = (syncState: TimelineSyncState) => {
      if (disposed) return;
      const previewCanvas = scrubPreviewCanvasRef.current;
      const sourceEl = activeSubjectSourceRef.current ?? videoRef.current;
      if (!previewCanvas) return;

      if (
        syncState.isPlaying ||
        syncState.activeClip?.type !== "video" ||
        !syncState.mediaKey ||
        !(sourceEl instanceof HTMLVideoElement) ||
        !sourceEl.seeking
      ) {
        previewCanvas.style.opacity = "0";
        return;
      }

      const hit = videoFrameCache.getNearest(
        syncState.mediaKey,
        syncState.sourceTimeSec,
        0.35
      );
      if (!hit) {
        previewCanvas.style.opacity = "0";
        return;
      }

      if (previewCanvas.width !== hit.width || previewCanvas.height !== hit.height) {
        previewCanvas.width = hit.width;
        previewCanvas.height = hit.height;
      }
      const ctx = previewCanvas.getContext("2d");
      if (!ctx) return;
      ctx.clearRect(0, 0, hit.width, hit.height);
      ctx.drawImage(hit.bitmap, 0, 0, hit.width, hit.height);

      previewCanvas.style.transform = sourceEl.style.transform;
      previewCanvas.style.transformOrigin = sourceEl.style.transformOrigin || "center";
      previewCanvas.style.clipPath = sourceEl.style.clipPath || (sourceEl.parentElement?.style.clipPath ?? "");
      previewCanvas.style.borderRadius = sourceEl.style.borderRadius;
      previewCanvas.style.filter = sourceEl.style.filter;
      previewCanvas.style.opacity = sourceEl.style.opacity || "1";
    };

    syncScrubPreview(timelineSync.getSnapshot());
    const unsub = timelineSync.subscribe(syncScrubPreview);
    return () => {
      disposed = true;
      unsub();
    };
  }, [videoRef]);




  // Multitrack Compositor: Find visual clips active at effectiveTime (including dual-clip cross-transitions)
  const activeVisualClips = useMemo(() => {
    if (!clips || clips.length === 0) return [];
    const visualPool = clips.filter(
      (c) =>
        c.trackId !== "ai1" &&
        c.type !== "audio" &&
        c.type !== "effect" &&
        c.type !== "adjustment" &&
        c.type !== "code" &&
        c.type !== "shader" &&
        !(
          !c.url &&
          (c.id.startsWith("motion_") ||
            (c.type as string) === "motion" ||
            Boolean((c as any).motionPresetId))
        )
    );
    return visualPool
      .filter((c) => {
        if (effectiveTime >= c.start && effectiveTime < c.start + c.duration) {
          return true;
        }
        // Keep incoming Clip B mounted across [c.start - span, c.start] during dual-clip transitions
        const mt = c.motionTransition;
        if (mt && isDualTransition(mt)) {
          const prevDual = visualPool.find((p) => p.id !== c.id && isAdjacentCut(p, c));
          const maxSpan = prevDual ? Math.min(prevDual.duration / 2, c.duration / 2) : c.duration / 2;
          const span = Math.min(maxSpan, Math.max(0.2, mt.duration || 1.5) / 2);
          if (effectiveTime >= c.start - span && effectiveTime < c.start) {
            return true;
          }
        }
        // Keep outgoing Clip A mounted across [clipEnd, nextDual.start + span) during dual-clip transitions
        const clipEnd = c.start + c.duration;
        const nextDual = visualPool.find(
          (n) => n.motionTransition && isDualTransition(n.motionTransition) && isAdjacentCut(c, n)
        );
        if (nextDual?.motionTransition) {
          const span = Math.min(
            c.duration / 2,
            nextDual.duration / 2,
            Math.max(0.2, nextDual.motionTransition.duration || 1.5) / 2
          );
          if (effectiveTime >= clipEnd && effectiveTime < Math.max(clipEnd, nextDual.start) + span) {
            return true;
          }
        }
        // Pre-mount upcoming clips 0.75s before their visible start (including dual-transition pre-roll)
        // so metadata + first frame are decoded before the cut or transition window begins.
        if (isPlaying && c.type === "video") {
          const mtPre = c.motionTransition;
          const preSpan =
            mtPre && isDualTransition(mtPre)
              ? Math.min(c.duration / 2, Math.max(0.2, mtPre.duration || 1.5) / 2)
              : 0;
          const visibleStart = c.start - preSpan;
          if (visibleStart > effectiveTime && visibleStart <= effectiveTime + 0.75) {
            const prevContinuous =
              preSpan === 0 &&
              visualPool.some((p) => {
                if (p.id === c.id || p.trackId !== c.trackId || p.url !== c.url) return false;
                if (Math.abs((p.start + p.duration) - c.start) > 0.08) return false;
                if ((p.speed ?? 1) !== (c.speed ?? 1) || Boolean(p.reverse) !== Boolean(c.reverse)) return false;
                const expectedIn = (p.sourceIn ?? p.offset ?? 0) + p.duration * (p.speed ?? 1);
                const actualIn = c.sourceIn ?? c.offset ?? 0;
                return Math.abs(actualIn - expectedIn) < 0.08;
              });
            if (!prevContinuous) {
              return true;
            }
          }
        }
        return false;
      })
      .sort((a, b) => {
        if (trackOrderIds && trackOrderIds.length > 0) {
          const za = getTrackLayerZIndex(a.trackId, trackOrderIds, 10);
          const zb = getTrackLayerZIndex(b.trackId, trackOrderIds, 10);
          if (za !== zb) return za - zb;
        }
        const aTrack = parseInt(a.trackId?.replace(/\D/g, "") || "1", 10);
        const bTrack = parseInt(b.trackId?.replace(/\D/g, "") || "1", 10);
        const aLayer = a.type === "text" ? 100 + aTrack : aTrack;
        const bLayer = b.type === "text" ? 100 + bTrack : bTrack;
        if (aLayer !== bLayer) return aLayer - bLayer;
        return a.start - b.start;
      });
  }, [clips, effectiveTime, trackOrderIds, isPlaying]);

  // Merge all active Adjustment / Color Grade layers at effectiveTime (bottom-to-top)
  const activeAdjustmentClip = useMemo(() => {
    const activeAdjustments = clips
      .filter(
        (c) =>
          !c.disabled &&
          c.colorGrade &&
          (c.type === "adjustment" || c.name.toLowerCase().includes("color grade")) &&
          effectiveTime >= c.start - 0.005 &&
          effectiveTime < c.start + c.duration
      )
      .sort((a, b) => {
        if (!trackOrderIds || trackOrderIds.length === 0) return 0;
        const idxA = trackOrderIds.indexOf(a.trackId);
        const idxB = trackOrderIds.indexOf(b.trackId);
        return idxB - idxA;
      });
    if (activeAdjustments.length === 0) return undefined;
    if (activeAdjustments.length === 1) return activeAdjustments[0];
    const merged = activeAdjustments.reduce<any>(
      (acc, c) => (acc ? mergeColorGrades(acc, c.colorGrade) : c.colorGrade),
      undefined
    );
    return { ...activeAdjustments[activeAdjustments.length - 1], colorGrade: merged };
  }, [clips, effectiveTime, trackOrderIds, isPlaying]);

  // Active Stage Compositor Node (if playhead intersects a stage layout block)
  const activeStageClip = useMemo(() => {
    return clips.find(
      (c) =>
        (c.type === "stage" || (c.stageSlots && c.stageSlots.length > 0)) &&
        effectiveTime >= c.start - 0.005 &&
        effectiveTime < c.start + c.duration
    );
  }, [clips, effectiveTime]);

  // Composite active Grid slots into an offscreen canvas so Effects above Grid act on the full Grid output
  const compositeStageToCanvas = useCallback((): HTMLCanvasElement | null => {
    if (!activeStageClip?.stageSlots?.length) return null;
    const w = Math.max(1, Math.round(stageSize.width || 800));
    const h = Math.max(1, Math.round(stageSize.height || 450));
    if (!stageCompositeCanvasRef.current) {
      stageCompositeCanvasRef.current = document.createElement("canvas");
    }
    const offscreen = stageCompositeCanvasRef.current;
    if (offscreen.width !== w || offscreen.height !== h) {
      offscreen.width = w;
      offscreen.height = h;
    }
    const ctx = offscreen.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, w, h);

    const sorted = [...activeStageClip.stageSlots]
      .map((slot, idx) => ({ slot, originalIndex: idx }))
      .filter(({ slot }) => slot.visible !== false)
      .sort((a, b) => (a.slot.zIndex ?? a.originalIndex) - (b.slot.zIndex ?? b.originalIndex));

    let drewAny = false;
    for (const { slot } of sorted) {
      const slotDom = slotRefs.current[slot.slotId];
      if (!slotDom) continue;
      const vid = slotDom.querySelector("video") as HTMLVideoElement | null;
      const img = slotDom.querySelector("img") as HTMLImageElement | null;
      const mediaEl = vid && vid.readyState >= 2 && vid.videoWidth > 0
        ? vid
        : img && img.complete && img.naturalWidth > 0
          ? img
          : null;
      if (!mediaEl) continue;

      const natW = mediaEl instanceof HTMLVideoElement ? mediaEl.videoWidth : mediaEl.naturalWidth;
      const natH = mediaEl instanceof HTMLVideoElement ? mediaEl.videoHeight : mediaEl.naturalHeight;
      const cellX = (slot.rect.x / 100) * w;
      const cellY = (slot.rect.y / 100) * h;
      const cellW = (slot.rect.width / 100) * w;
      const cellH = (slot.rect.height / 100) * h;
      const { fit: fitMode, scale: contentScale, offsetX, offsetY } = readSlotContent(slot);

      const tr = compute_slot_draw_rect(
        { width: natW, height: natH },
        { x: cellX, y: cellY, width: cellW, height: cellH },
        fitMode,
        contentScale,
        { x: offsetX, y: offsetY }
      );

      ctx.save();
      ctx.globalAlpha = slot.opacity ?? 1;
      ctx.beginPath();
      ctx.rect(cellX, cellY, cellW, cellH);
      ctx.clip();
      ctx.drawImage(
        mediaEl,
        tr.draw_rect.x,
        tr.draw_rect.y,
        tr.draw_rect.width,
        tr.draw_rect.height
      );
      ctx.restore();
      drewAny = true;
    }

    return drewAny ? offscreen : null;
  }, [activeStageClip, stageSize.width, stageSize.height]);

  // Active Camera Motion Clip at effectiveTime (motion_ clip or clip with motionPresetId)
  const activeMotionClip = useMemo(() => {
    return clips.find(
      (c) =>
        (c.id.startsWith("motion_") ||
          (c.type as string) === "motion" ||
          Boolean((c as any).motionPresetId)) &&
        !c.url &&
        effectiveTime >= c.start - 0.005 &&
        effectiveTime < c.start + c.duration
    );
  }, [clips, effectiveTime]);

  const activeMotionEval = useMemo(() => {
    if (!activeMotionClip) return null;
    const presetId =
      ((activeMotionClip as any).motionPresetId as string | undefined) ||
      activeMotionClip.stagePresetId ||
      activeMotionClip.id;
    const localTimeSec = Math.max(0, effectiveTime - activeMotionClip.start);
    const durationSec = Math.max(0.05, activeMotionClip.duration || 1);
    return evaluateMotionAtTime(
      presetId,
      localTimeSec,
      durationSec,
      (activeMotionClip as any).motionOptions
    );
  }, [activeMotionClip, effectiveTime]);

  // Timecode (MM:SS.FF at 24fps)
  const formatTimecode = useCallback((sec: number) => {
    const totalFrames = Math.floor(sec * 24);
    const frames = totalFrames % 24;
    const totalSecs = Math.floor(sec);
    const s = totalSecs % 60;
    const m = Math.floor(totalSecs / 60) % 60;
    return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}.${frames
      .toString()
      .padStart(2, "0")}`;
  }, []);

  // Frame stepping (1 frame = 1/24 sec)
  const stepFrames = useCallback(
    (count: number) => {
      const frameDelta = (1 / 24) * count;
      setCurrentTime((prev) =>
        Math.max(0, Math.min(totalDuration, Number((prev + frameDelta).toFixed(3))))
      );
    },
    [setCurrentTime, totalDuration]
  );

  const [showControls, setShowControls] = useState(true);
  const [isHoveringControls, setIsHoveringControls] = useState(false);
  const hideControlsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const resetControlsTimer = useCallback(() => {
    setShowControls(true);
    if (hideControlsTimerRef.current) {
      clearTimeout(hideControlsTimerRef.current);
      hideControlsTimerRef.current = null;
    }
    // Auto-hide controls in full view after 2.5s of inactivity unless hovering the toolbar
    if (isFullscreen && !isHoveringControls) {
      hideControlsTimerRef.current = setTimeout(() => {
        setShowControls(false);
      }, 2500);
    }
  }, [isFullscreen, isHoveringControls]);

  const toggleFullscreen = useCallback(() => {
    // Expand only the final composed video stage in-window (theater view) without triggering OS full-app fullscreen
    setIsFullscreen((prev) => !prev);
  }, []);

  // Reset or clear auto-hide timer when entering/exiting full view
  useEffect(() => {
    if (isFullscreen) {
      resetControlsTimer();
    } else {
      setShowControls(true);
      if (hideControlsTimerRef.current) {
        clearTimeout(hideControlsTimerRef.current);
        hideControlsTimerRef.current = null;
      }
    }
  }, [isFullscreen, resetControlsTimer]);

  // Keyboard shortcuts: F (toggle Full View), Esc (exit), Space (play/pause), ArrowLeft/Right (frame step)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) {
        return;
      }

      // F / f: Toggle Full View (dedicated cinema monitor mode)
      if ((e.key === "f" || e.key === "F") && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        toggleFullscreen();
        return;
      }

      // Escape: Exit Full View
      if (e.key === "Escape" && isFullscreen) {
        e.preventDefault();
        toggleFullscreen();
        return;
      }

      // In Full View: Space toggles play/pause, Arrow keys step frame
      if (isFullscreen) {
        if (e.code === "Space") {
          e.preventDefault();
          setIsPlaying((p) => !p);
          resetControlsTimer();
        } else if (e.key === "ArrowLeft") {
          e.preventDefault();
          stepFrames(-1);
          resetControlsTimer();
        } else if (e.key === "ArrowRight") {
          e.preventDefault();
          stepFrames(1);
          resetControlsTimer();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isFullscreen, toggleFullscreen, stepFrames, setIsPlaying, resetControlsTimer]);

  // Interactive on-canvas Bounding Box transform dragging (Move, Scale, ScaleX, ScaleY, Rotate)
  const canvasStageRef = useRef<HTMLDivElement | null>(null);

  // Interactive On-Canvas Crop State matching user reference
  const [isCropping, setIsCropping] = useState(false);
  const [cropPreset, setCropPreset] = useState("Free");
  const [isCropRatioOpen, setIsCropRatioOpen] = useState(false);
  const cropRatioMenuRef = useRef<HTMLDivElement | null>(null);
  const [draftCrop, setDraftCrop] = useState<{ top: number; bottom: number; left: number; right: number }>({
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
  });
  const originalCropRef = useRef<{ top: number; bottom: number; left: number; right: number; aspectRatioPreset?: any }>({
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
  });

  const [cropDrag, setCropDrag] = useState<{
    handle: "top-left" | "top-right" | "bottom-left" | "bottom-right" | "top" | "bottom" | "left" | "right";
    startX: number;
    startY: number;
    initialCrop: { top: number; bottom: number; left: number; right: number };
    boxWidth: number;
    boxHeight: number;
  } | null>(null);

  const [cropTargetClipId, setCropTargetClipId] = useState<string | null>(null);

  const handleStartCrop = useCallback(
    (clipId?: string) => {
      const targetId = clipId || selectedClipId;
      const targetClip = clips.find((c) => c.id === targetId);
      if (!targetClip || targetClip.type === "audio") return;

      if (targetId && targetId !== selectedClipId) {
        onSelectClip?.(targetId);
      }
      setCropTargetClipId(targetId ?? null);

      const curCrop = transform?.crop || targetClip.transform?.crop || {
        top: 0,
        bottom: 0,
        left: 0,
        right: 0,
        aspectRatioPreset: "none",
      };
      const initial = {
        top: curCrop.top || 0,
        bottom: curCrop.bottom || 0,
        left: curCrop.left || 0,
        right: curCrop.right || 0,
        aspectRatioPreset: curCrop.aspectRatioPreset || "none",
      };
      originalCropRef.current = initial;
      setDraftCrop({
        top: initial.top,
        bottom: initial.bottom,
        left: initial.left,
        right: initial.right,
      });
      const p = curCrop.aspectRatioPreset;
      setCropPreset(p && p !== "none" ? p.toUpperCase() : "Free");
      setIsCropping(true);
    },
    [clips, selectedClipId, transform, onSelectClip]
  );

  const handleApplyCrop = useCallback(() => {
    onRecordHistory?.("Apply Crop");
    if (cropTargetClipId && cropTargetClipId !== selectedClipId) {
      onSelectClip?.(cropTargetClipId);
    }
    onUpdateTransform?.({
      crop: {
        top: Math.round(draftCrop.top),
        bottom: Math.round(draftCrop.bottom),
        left: Math.round(draftCrop.left),
        right: Math.round(draftCrop.right),
        aspectRatioPreset: cropPreset.toLowerCase() as any,
      },
    }, true);
    setIsCropping(false);
    setCropTargetClipId(null);
  }, [draftCrop, cropPreset, onUpdateTransform, onRecordHistory, cropTargetClipId, selectedClipId, onSelectClip]);

  const handleCancelCrop = useCallback(() => {
    setIsCropping(false);
    setCropDrag(null);
    const restored = originalCropRef.current;
    setDraftCrop({
      top: restored.top,
      bottom: restored.bottom,
      left: restored.left,
      right: restored.right,
    });
    if (cropTargetClipId && cropTargetClipId !== selectedClipId) {
      onSelectClip?.(cropTargetClipId);
    }
    onUpdateTransform?.({
      crop: {
        top: restored.top,
        bottom: restored.bottom,
        left: restored.left,
        right: restored.right,
        aspectRatioPreset: restored.aspectRatioPreset || "none",
      },
    }, false);
    setCropTargetClipId(null);
  }, [onUpdateTransform, cropTargetClipId, selectedClipId, onSelectClip]);

  const handleApplyRatioPreset = useCallback((preset: string) => {
    onRecordHistory?.(`Crop Preset: ${preset}`);
    setCropPreset(preset);
    setIsCropRatioOpen(false);

    if (preset === "Free") {
      return;
    }
    // Aspect crop percentages relative to a 16:9 baseline frame
    const CROP_PRESET_RECTS: Record<string, { top: number; bottom: number; left: number; right: number }> = {
      Original: { top: 0, bottom: 0, left: 0, right: 0 },
      "16:9": { top: 0, bottom: 0, left: 0, right: 0 },
      "4:3": { top: 0, bottom: 0, left: 12.5, right: 12.5 },
      "1:1": { top: 0, bottom: 0, left: 21.875, right: 21.875 },
      "9:16": { top: 0, bottom: 0, left: 34.375, right: 34.375 },
      "21:9": { top: 12, bottom: 12, left: 0, right: 0 },
    };
    const nextCrop = CROP_PRESET_RECTS[preset];
    if (nextCrop) {
      setDraftCrop(nextCrop);
    }
  }, [onRecordHistory]);

  const handleStartCropWithDrag = (
    e: React.PointerEvent,
    handle: "top" | "bottom" | "left" | "right",
    clipId?: string
  ) => {
    e.stopPropagation();
    e.preventDefault();
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);

    const targetId = clipId || selectedClipId;
    const targetClip = clips.find((c) => c.id === targetId);
    if (!targetClip || targetClip.type === "audio") return;

    onRecordHistory?.("Crop Clip");

    const curCrop = transform?.crop || targetClip.transform?.crop || {
      top: 0,
      bottom: 0,
      left: 0,
      right: 0,
      aspectRatioPreset: "none",
    };
    const initial = {
      top: curCrop.top || 0,
      bottom: curCrop.bottom || 0,
      left: curCrop.left || 0,
      right: curCrop.right || 0,
    };
    originalCropRef.current = {
      ...initial,
      aspectRatioPreset: curCrop.aspectRatioPreset || "none",
    };
    setDraftCrop(initial);
    setIsCropping(true);

    const rect = canvasStageRef.current?.getBoundingClientRect() || {
      width: 800,
      height: 450,
    };

    setCropDrag({
      handle,
      startX: e.clientX,
      startY: e.clientY,
      initialCrop: initial,
      boxWidth: rect.width || 800,
      boxHeight: rect.height || 450,
    });
  };

  const startCropHandleDrag = (
    e: React.PointerEvent,
    handle: "top-left" | "top-right" | "bottom-left" | "bottom-right" | "top" | "bottom" | "left" | "right"
  ) => {
    e.stopPropagation();
    e.preventDefault();
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);

    onRecordHistory?.("Crop Clip");

    const rect = canvasStageRef.current?.getBoundingClientRect() || {
      width: 800,
      height: 450,
    };

    setCropDrag({
      handle,
      startX: e.clientX,
      startY: e.clientY,
      initialCrop: { ...draftCrop },
      boxWidth: rect.width || 800,
      boxHeight: rect.height || 450,
    });
  };

  useEffect(() => {
    if (!cropDrag) return;

    const handlePointerMove = (e: PointerEvent) => {
      const deltaXPercent = ((e.clientX - cropDrag.startX) / cropDrag.boxWidth) * 100;
      const deltaYPercent = ((e.clientY - cropDrag.startY) / cropDrag.boxHeight) * 100;

      setDraftCrop(() => {
        let { top, bottom, left, right } = cropDrag.initialCrop;

        if (cropDrag.handle.includes("top")) {
          top = Math.max(0, Math.min(100 - cropDrag.initialCrop.bottom - 5, cropDrag.initialCrop.top + deltaYPercent));
        }
        if (cropDrag.handle.includes("bottom")) {
          bottom = Math.max(0, Math.min(100 - cropDrag.initialCrop.top - 5, cropDrag.initialCrop.bottom - deltaYPercent));
        }
        if (cropDrag.handle.includes("left")) {
          left = Math.max(0, Math.min(100 - cropDrag.initialCrop.right - 5, cropDrag.initialCrop.left + deltaXPercent));
        }
        if (cropDrag.handle.includes("right")) {
          right = Math.max(0, Math.min(100 - cropDrag.initialCrop.left - 5, cropDrag.initialCrop.right - deltaXPercent));
        }

        return {
          top: Number(top.toFixed(1)),
          bottom: Number(bottom.toFixed(1)),
          left: Number(left.toFixed(1)),
          right: Number(right.toFixed(1)),
        };
      });
    };

    const handlePointerUp = () => {
      setCropDrag(null);
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
    };
  }, [cropDrag]);

  // Global exposure & keyboard handlers for crop
  useEffect(() => {
    if (typeof window !== "undefined") {
      (window as any).__START_CANVAS_CROP__ = handleStartCrop;
      (window as any).__APPLY_CANVAS_CROP__ = handleApplyCrop;
      (window as any).__CANCEL_CANVAS_CROP__ = handleCancelCrop;
    }
    return () => {
      if (typeof window !== "undefined") {
        delete (window as any).__START_CANVAS_CROP__;
        delete (window as any).__APPLY_CANVAS_CROP__;
        delete (window as any).__CANCEL_CANVAS_CROP__;
      }
    };
  }, [handleStartCrop, handleApplyCrop, handleCancelCrop]);

  useEffect(() => {
    if (!isCropping) return;
    const handleCropKeys = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        e.stopPropagation();
        handleCancelCrop();
      } else if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        handleCancelCrop();
      } else if (e.key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
        handleApplyCrop();
      }
    };
    window.addEventListener("keydown", handleCropKeys, true);
    return () => window.removeEventListener("keydown", handleCropKeys, true);
  }, [isCropping, handleApplyCrop, handleCancelCrop]);

  const [activeDrag, setActiveDrag] = useState<{
    type: "move" | "scale" | "scaleX" | "scaleY" | "cropLeft" | "cropRight" | "cropTop" | "cropBottom" | "rotate";
    startX: number;
    startY: number;
    containerWidth: number;
    containerHeight: number;
    clipCenterX: number;
    clipCenterY: number;
    startDist: number;
    startDistX: number;
    startDistY: number;
    startAngle: number;
    initialPosX: number;
    initialPosY: number;
    initialScale: number;
    initialScaleX: number;
    initialScaleY: number;
    initialRot: number;
    initialCrop: { top: number; bottom: number; left: number; right: number };
  } | null>(null);

  // Stage size in CSS px; clip positions are stored in resolution-independent units.
  const [stageBox, setStageBox] = useState({ width: 1280, height: 720 });
  useEffect(() => {
    const el = canvasStageRef.current;
    if (!el) return;
    const measure = () => {
      if (el.clientWidth > 0 && el.clientHeight > 0) {
        setStageBox({ width: el.clientWidth, height: el.clientHeight });
      }
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const obs = new ResizeObserver(measure);
    obs.observe(el);
    return () => obs.disconnect();
  }, []);
  const stageUnit = positionUnitPx(stageBox.width, stageBox.height);
  const isMatteCutoutBrush =
    Boolean(activeMatteBrush) && (activeMatteBrush?.scope ?? "matte") === "matte";
  const wantsCompositor = clips.length > 0 && !isMatteCutoutBrush && !isCropping && !isColorSplitCompare;
  const composited = wantsCompositor && compositorReady;
  const getPreviewMedia = useCallback(
    (key: string) =>
      (mediaElementByClipIdRef.current[key] as HTMLVideoElement | HTMLImageElement | null | undefined) ??
      slotRefs.current[key]?.querySelector<HTMLVideoElement | HTMLImageElement>("video, img") ??
      null,
    []
  );

  const startCanvasDrag = (
    e: React.MouseEvent,
    type: "move" | "scale" | "scaleX" | "scaleY" | "cropLeft" | "cropRight" | "cropTop" | "cropBottom" | "rotate"
  ) => {
    e.stopPropagation();
    e.preventDefault();
    onRecordHistory?.(`Transform ${type}`);
    const stageRect = canvasStageRef.current?.getBoundingClientRect() || {
      width: 800,
      height: 450,
      left: 0,
      top: 0,
    };
    const curSx = transform?.scaleX ?? transform?.scale ?? 1.0;
    const curSy = transform?.scaleY ?? transform?.scale ?? 1.0;
    const curPosX = transform?.positionX ?? 0;
    const curPosY = transform?.positionY ?? 0;
    const curRot = transform?.rotation ?? 0;
    const curCrop = transform?.crop || { top: 0, bottom: 0, left: 0, right: 0 };

    // Calculate visual center of the clip on screen (use text box center for text/caption overlays)
    const textBox = (e.currentTarget as HTMLElement)?.closest?.("[data-text-box]") as HTMLElement | null;
    const textBoxRect = textBox ? textBox.getBoundingClientRect() : null;
    const clipCenterX = textBoxRect
      ? textBoxRect.left + textBoxRect.width / 2
      : stageRect.left + stageRect.width / 2 + curPosX * stageUnit;
    const clipCenterY = textBoxRect
      ? textBoxRect.top + textBoxRect.height / 2
      : stageRect.top + stageRect.height / 2 + curPosY * stageUnit;
    const startDist = Math.hypot(e.clientX - clipCenterX, e.clientY - clipCenterY);
    const startDistX = Math.abs(e.clientX - clipCenterX);
    const startDistY = Math.abs(e.clientY - clipCenterY);
    const startAngle = Math.atan2(e.clientY - clipCenterY, e.clientX - clipCenterX) * (180 / Math.PI);

    setActiveDrag({
      type,
      startX: e.clientX,
      startY: e.clientY,
      containerWidth: stageRect.width,
      containerHeight: stageRect.height,
      clipCenterX,
      clipCenterY,
      startDist,
      startDistX,
      startDistY,
      startAngle,
      initialPosX: curPosX,
      initialPosY: curPosY,
      initialScale: transform?.scale ?? 1.0,
      initialScaleX: curSx,
      initialScaleY: curSy,
      initialRot: curRot,
      initialCrop: {
        top: curCrop.top || 0,
        bottom: curCrop.bottom || 0,
        left: curCrop.left || 0,
        right: curCrop.right || 0,
      },
    });
  };

  useEffect(() => {
    if (!activeDrag) return;

    const handleMouseMove = (e: MouseEvent) => {
      if (activeDrag.type === "move") {
        const dx = e.clientX - activeDrag.startX;
        const dy = e.clientY - activeDrag.startY;
        // Direct 1:1 pixel cursor-tracking on canvas
        const newPosX = Math.round(activeDrag.initialPosX + dx / stageUnit);
        const newPosY = Math.round(activeDrag.initialPosY + dy / stageUnit);
        onUpdateTransform?.({
          positionX: newPosX,
          positionY: newPosY,
          position: { x: newPosX, y: newPosY },
        });
      } else if (activeDrag.type === "scale") {
        // Proportional Uniform scale (from corner handles, maintaining aspect ratio)
        const curDist = Math.hypot(e.clientX - activeDrag.clipCenterX, e.clientY - activeDrag.clipCenterY);
        const ratio = activeDrag.startDist > 8 ? curDist / activeDrag.startDist : 1.0;
        const newScale = Math.max(0.1, Math.min(5.0, activeDrag.initialScale * ratio));
        const rounded = Number(newScale.toFixed(2));
        onUpdateTransform?.({
          scale: rounded,
          scaleX: rounded,
          scaleY: rounded,
        });
      } else if (activeDrag.type === "scaleX") {
        const curDistX = Math.abs(e.clientX - activeDrag.clipCenterX);
        const ratioX = activeDrag.startDistX > 8 ? curDistX / activeDrag.startDistX : 1.0;
        const newSx = Math.max(0.1, Math.min(5.0, activeDrag.initialScaleX * ratioX));
        onUpdateTransform?.({ scaleX: Number(newSx.toFixed(2)) });
      } else if (activeDrag.type === "scaleY") {
        const curDistY = Math.abs(e.clientY - activeDrag.clipCenterY);
        const ratioY = activeDrag.startDistY > 8 ? curDistY / activeDrag.startDistY : 1.0;
        const newSy = Math.max(0.1, Math.min(5.0, activeDrag.initialScaleY * ratioY));
        onUpdateTransform?.({ scaleY: Number(newSy.toFixed(2)) });
      } else if (activeDrag.type === "cropLeft") {
        const dx = e.clientX - activeDrag.startX;
        const deltaPercentX = (dx / activeDrag.containerWidth) * 100;
        const newLeft = Math.max(0, Math.min(100 - activeDrag.initialCrop.right - 5, activeDrag.initialCrop.left + deltaPercentX));
        onUpdateTransform?.({
          crop: {
            ...activeDrag.initialCrop,
            left: Number(newLeft.toFixed(1)),
          },
        });
      } else if (activeDrag.type === "cropRight") {
        const dx = e.clientX - activeDrag.startX;
        const deltaPercentX = (dx / activeDrag.containerWidth) * 100;
        const newRight = Math.max(0, Math.min(100 - activeDrag.initialCrop.left - 5, activeDrag.initialCrop.right - deltaPercentX));
        onUpdateTransform?.({
          crop: {
            ...activeDrag.initialCrop,
            right: Number(newRight.toFixed(1)),
          },
        });
      } else if (activeDrag.type === "cropTop") {
        const dy = e.clientY - activeDrag.startY;
        const deltaPercentY = (dy / activeDrag.containerHeight) * 100;
        const newTop = Math.max(0, Math.min(100 - activeDrag.initialCrop.bottom - 5, activeDrag.initialCrop.top + deltaPercentY));
        onUpdateTransform?.({
          crop: {
            ...activeDrag.initialCrop,
            top: Number(newTop.toFixed(1)),
          },
        });
      } else if (activeDrag.type === "cropBottom") {
        const dy = e.clientY - activeDrag.startY;
        const deltaPercentY = (dy / activeDrag.containerHeight) * 100;
        const newBottom = Math.max(0, Math.min(100 - activeDrag.initialCrop.top - 5, activeDrag.initialCrop.bottom - deltaPercentY));
        onUpdateTransform?.({
          crop: {
            ...activeDrag.initialCrop,
            bottom: Number(newBottom.toFixed(1)),
          },
        });
      } else if (activeDrag.type === "rotate") {
        const curAngle = Math.atan2(e.clientY - activeDrag.clipCenterY, e.clientX - activeDrag.clipCenterX) * (180 / Math.PI);
        const deltaAngle = curAngle - activeDrag.startAngle;
        const newRot = Math.round(activeDrag.initialRot + deltaAngle);
        onUpdateTransform?.({ rotation: newRot });
      }
    };

    const handleMouseUp = () => {
      setActiveDrag(null);
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };
  }, [activeDrag, onUpdateTransform]);

  const getAspectClass = () => {
    switch (aspectRatio) {
      case "9:16":
        return "h-full max-h-[92%] aspect-[9/16] w-auto";
      case "1:1":
        return "h-full max-h-[92%] aspect-square w-auto";
      case "21:9":
        return "w-full max-w-[94%] aspect-[21/9] h-auto";
      case "16:9":
      default:
        return "w-full max-w-[94%] aspect-video h-auto";
    }
  };

  const getFullscreenAspectClass = () => {
    switch (aspectRatio) {
      case "9:16":
        return "h-[min(100vh,calc(100vw*16/9))] w-auto max-w-full max-h-full aspect-[9/16]";
      case "1:1":
        return "h-[min(100vh,100vw)] w-auto max-w-full max-h-full aspect-square";
      case "21:9":
        return "w-[min(100vw,calc(100vh*21/9))] h-auto max-w-full max-h-full aspect-[21/9]";
      case "16:9":
      default:
        return "w-[min(100vw,calc(100vh*16/9))] h-auto max-w-full max-h-full aspect-video";
    }
  };

  return (
    <section
      id="canvas-viewport"
      onMouseMove={isFullscreen ? resetControlsTimer : undefined}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        onDropFiles(e.dataTransfer.files);
      }}
      className={`w-full select-none ${
        isFullscreen
          ? `fixed inset-0 z-[9999] bg-black flex flex-col items-center justify-center overflow-hidden ${
              showControls ? "cursor-default" : "cursor-none"
            }`
          : "flex-1 h-full relative overflow-hidden bg-[#090a0f] flex flex-col items-center justify-between p-3"
      }`}
    >
      {/* Normal Editor Mode Top Utility Bar */}
      {!isFullscreen && (
        <div className="w-full flex items-center justify-between px-1 py-1 text-[11px] font-mono text-zinc-400 shrink-0 relative z-10">
          {/* Left: Guides & Grid Overlays */}
          <div className="flex items-center gap-1">
            <button
              onClick={(e) => {
                e.stopPropagation();
                setShowGrid((prev) => !prev);
              }}
              className={`p-1.5 rounded-md border transition-colors cursor-pointer ${
                showGrid
                  ? "bg-[#24252d] text-zinc-100 border-[#3a3d4d]"
                  : "border-transparent text-zinc-400 hover:text-zinc-100 hover:bg-[#1c1e26]"
              }`}
              title="Toggle Rule-of-Thirds Grid"
            >
              <Grid className="w-3.5 h-3.5" />
            </button>

            <button
              onClick={(e) => {
                e.stopPropagation();
                setShowSafeAreas((prev) => !prev);
              }}
              className={`p-1.5 rounded-md border transition-colors cursor-pointer ${
                showSafeAreas
                  ? "bg-[#24252d] text-zinc-100 border-[#3a3d4d]"
                  : "border-transparent text-zinc-400 hover:text-zinc-100 hover:bg-[#1c1e26]"
              }`}
              title="Toggle Action & Title Safe Areas"
            >
              <Crosshair className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Center: Clean Timecode & Active Playback Speed */}
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#14151a] border border-[#24252d] text-[11px] font-mono font-medium text-zinc-300 tabular-nums">
            <span className={skimmerTime !== null && skimmerTime !== undefined ? "text-sky-400 font-semibold" : "text-zinc-100"}>
              {formatTimecode(effectiveTime)}
            </span>
            <span className="text-zinc-600">/</span>
            <span className="text-zinc-500">{formatTimecode(totalDuration)}</span>
            {(() => {
              const activeSpeedClip = selectedClipId ? clips.find((c) => c.id === selectedClipId) : activeVisualClips[activeVisualClips.length - 1];
              if (activeSpeedClip?.speed && activeSpeedClip.speed !== 1.0) {
                return (
                  <span
                    className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-amber-300 text-[10px] font-bold ml-1 cursor-help"
                    title={`Active Speed: ${activeSpeedClip.speed}x (Fast Forward)`}
                  >
                    <FastForward className="w-2.5 h-2.5" />
                    <span>{activeSpeedClip.speed}x</span>
                  </span>
                );
              }
              return null;
            })()}
          </div>

          {/* Right: Full View Button */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggleFullscreen();
              }}
              className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg bg-[#181920] hover:bg-[#22242e] border border-[#2a2c38] text-zinc-100 hover:border-[#3a3d4d] transition-colors cursor-pointer text-[11px] font-sans font-medium"
              title="Full View Video Preview (F)"
            >
              <Maximize className="w-3.5 h-3.5 text-zinc-300" />
              <span>Full View</span>
              <kbd className="px-1.5 py-0.5 rounded bg-[#0e0f13] border border-[#2a2c38] text-[9.5px] font-mono text-zinc-400 leading-none">
                F
              </kbd>
            </button>
          </div>
        </div>
      )}

      {/* Dedicated Full View Mode Top Bar (auto-fades with mouse inactivity) */}
      {isFullscreen && (
        <div
          className={`fixed top-6 inset-x-8 z-[10000] flex items-center justify-between pointer-events-none transition-all duration-300 ${
            showControls ? "opacity-100 translate-y-0" : "opacity-0 -translate-y-4"
          }`}
        >
          <div className="flex items-center gap-2.5 px-3.5 py-1.5 rounded-xl bg-[#101116]/90 backdrop-blur-md border border-[#24252d] text-zinc-300 text-xs shadow-2xl pointer-events-auto">
            <span className="font-semibold text-white tracking-tight">{mediaName || "Full View Preview"}</span>
            <span className="text-zinc-600">•</span>
            <span className="font-mono text-[11px] text-amber-400 font-medium">{formatTimecode(effectiveTime)}</span>
            <span className="text-zinc-600">/</span>
            <span className="font-mono text-[10px] text-zinc-500">{formatTimecode(totalDuration)}</span>
            <span className="px-1.5 py-0.5 rounded bg-zinc-800 border border-zinc-700 text-[9px] font-mono text-zinc-300">{aspectRatio}</span>
          </div>

          <button
            type="button"
            onClick={toggleFullscreen}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#101116]/90 backdrop-blur-md border border-[#24252d] text-zinc-300 hover:text-white hover:bg-white/[0.08] text-xs font-medium shadow-2xl pointer-events-auto transition cursor-pointer"
            title="Exit Full View (Esc / F)"
          >
            <Minimize className="w-3.5 h-3.5" />
            <span>Exit Full View</span>
            <kbd className="px-1 py-0.2 rounded bg-zinc-800 border border-zinc-700 text-[9px] font-mono text-zinc-400">Esc</kbd>
          </button>
        </div>
      )}

      {/* Main Video Monitor Canvas */}
      <div className={`w-full flex items-center justify-center min-h-0 relative z-10 ${isFullscreen ? "h-full flex-1 p-0" : "flex-1 py-1"}`}>
        <div
          ref={setCanvasStageNodeRef}
          data-loupe-stage="true"
          data-canvas-stage="true"
          onDragOver={(e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = "copy";
            const el = stageContainerRef.current || canvasStageRef.current;
            if (el) {
              const coords = screenToCanvasCoordinates(e.clientX, e.clientY, el);
              setHoverDropCoords(coords);
            }
          }}
          onDragLeave={(e) => {
            if (!canvasStageRef.current?.contains(e.relatedTarget as Node)) {
              setHoverDropCoords(null);
            }
          }}
          onDrop={(e) => {
            e.preventDefault();
            setHoverDropCoords(null);
            const clientX = e.clientX;
            const clientY = e.clientY;

            // 1. Check dragged media from Media Library
            let draggedMedia: UploadedMedia | PresetDragItem | null = null;
            const json = e.dataTransfer.getData("media-item") || e.dataTransfer.getData("application/json");
            if (json) {
              try {
                draggedMedia = JSON.parse(json);
              } catch {}
            }
            if (!draggedMedia) {
              draggedMedia = getGlobalDraggedMedia();
            }

            if (draggedMedia) {
              onDropMediaOnCanvas?.(draggedMedia, clientX, clientY);
              return;
            }

            // 2. Desktop OS files
            if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
              if (onDropFilesOnCanvas) {
                onDropFilesOnCanvas(e.dataTransfer.files, clientX, clientY);
              } else {
                onDropFiles(e.dataTransfer.files);
              }
            }
          }}
          className={`relative bg-black overflow-hidden flex items-center justify-center select-none ${
            isFullscreen
              ? `shadow-2xl rounded-none border-0 ${getFullscreenAspectClass()}`
              : `rounded-md border border-[#161822] transition-all duration-150 ${getAspectClass()}`
          }`}
        >
          {/* Hidden file input for DaVinci Resolve style Media Relinking */}
          <input
            type="file"
            ref={relinkInputRef}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) {
                onRelinkMedia?.(f);
                setFailedUrls(new Set());
              }
            }}
            className="hidden"
          />
          <input
            type="file"
            ref={folderRelinkInputRef}
            {...({ webkitdirectory: "", directory: "" } as any)}
            multiple
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                onRelinkFolder?.(e.target.files);
                setFailedUrls(new Set());
              }
            }}
            className="hidden"
          />

          {/* STAGE COMPOSITOR: Interactive Visual Composition Canvas with Moveable */}
          {activeStageClip && activeStageClip.stageSlots && activeStageClip.stageSlots.length > 0 && (
            (() => {
              const allSlots = activeStageClip.stageSlots || [];
              const sortedSlots = [...allSlots]
                .map((slot, idx) => ({ slot, originalIndex: idx }))
                .filter(({ slot }) => slot.visible !== false)
                .sort((a, b) => (a.slot.zIndex ?? a.originalIndex) - (b.slot.zIndex ?? b.originalIndex));

              const effectiveSelectedIds =
                selectedSlotIds.length > 0
                  ? selectedSlotIds
                  : selectedClipId && selectedClipId !== activeStageClip.id
                    ? sortedSlots
                        .filter(({ slot }) => {
                          const tc = slot.trackId
                            ? clips.find(
                                (c) =>
                                  c.trackId === slot.trackId &&
                                  c.type !== "stage" &&
                                  effectiveTime >= c.start - 0.005 &&
                                  effectiveTime < c.start + c.duration
                              )
                            : null;
                          return tc?.id === selectedClipId;
                        })
                        .map(({ slot }) => slot.slotId)
                    : [];

              const selectedTargets = effectiveSelectedIds
                .filter((id) => {
                  const s = allSlots.find((item) => item.slotId === id);
                  return s && !s.locked && s.visible !== false;
                })
                .map((id) => slotRefs.current[id])
                .filter(Boolean) as HTMLElement[];

              const otherGuidelines = sortedSlots
                .filter(({ slot }) => !effectiveSelectedIds.includes(slot.slotId))
                .map(({ slot }) => slotRefs.current[slot.slotId])
                .filter(Boolean) as HTMLElement[];

              const singleSelectedSlot =
                effectiveSelectedIds.length === 1
                  ? allSlots.find((s) => s.slotId === effectiveSelectedIds[0])
                  : null;

              const commitSlotRectFromDom = (targetEl: HTMLElement, slotId: string, newRot?: number) => {
                if (!onUpdateStageSlots || !stageSize.width || !stageSize.height) return;
                const leftPx = parseFloat(targetEl.style.left || "0");
                const topPx = parseFloat(targetEl.style.top || "0");
                const wPx = parseFloat(targetEl.style.width || `${targetEl.offsetWidth}`);
                const hPx = parseFloat(targetEl.style.height || `${targetEl.offsetHeight}`);

                // Support both px (during moveable drag) and % styles
                const xPct = targetEl.style.left.endsWith("%")
                  ? leftPx
                  : (leftPx / stageSize.width) * 100;
                const yPct = targetEl.style.top.endsWith("%")
                  ? topPx
                  : (topPx / stageSize.height) * 100;
                const wPct = targetEl.style.width.endsWith("%")
                  ? wPx
                  : (wPx / stageSize.width) * 100;
                const hPct = targetEl.style.height.endsWith("%")
                  ? hPx
                  : (hPx / stageSize.height) * 100;

                const updated = allSlots.map((s) => {
                  if (s.slotId !== slotId) return s;
                  return {
                    ...s,
                    rect: {
                      x: Number(xPct.toFixed(2)),
                      y: Number(yPct.toFixed(2)),
                      width: Number(Math.max(2, wPct).toFixed(2)),
                      height: Number(Math.max(2, hPct).toFixed(2)),
                    },
                    ...(newRot !== undefined ? { rotation: Number((newRot % 360).toFixed(1)) } : {}),
                  };
                });
                onUpdateStageSlots(activeStageClip.id, updated, undefined, undefined, true);
                requestAnimationFrame(() => moveableRef.current?.updateRect());
              };

              const stageZ = getTrackLayerZIndex(activeStageClip.trackId, trackOrderIds, 10);
              return (
                <div
                  className="absolute inset-0 flex flex-col items-center justify-center"
                  style={{ zIndex: composited ? 41 : stageZ }}
                  onMouseDown={(e) => {
                    if (e.target === e.currentTarget || e.target === stageContainerRef.current) {
                      onSelectSlotIds?.([]);
                      onSelectClip?.(activeStageClip.id);
                    }
                  }}
                >
                  {/* Contextual Top Toolbar (Native Loupe Color Grading UI Tokens) */}
                  {!isPlaying && !isFullscreen && (
                    <div
                      onMouseDown={(e) => e.stopPropagation()}
                      className="absolute -top-9 left-1/2 -translate-x-1/2 z-50 flex items-center gap-0.5 px-1.5 py-1 rounded-lg bg-[#14151a]/95 backdrop-blur-md border border-[#24252d] shadow-lg text-[10px] whitespace-nowrap"
                    >
                      <span className="flex items-center gap-1 px-2 py-0.5 rounded bg-[#24252d] text-zinc-200 font-medium">
                        <MousePointer2 className="w-3 h-3 text-zinc-400" />
                        <span>{singleSelectedSlot ? singleSelectedSlot.label : effectiveSelectedIds.length > 1 ? `${effectiveSelectedIds.length} Selected` : "Canvas"}</span>
                      </span>

                      {effectiveSelectedIds.length > 0 && (
                        <>
                          <div className="w-px h-3.5 bg-[#24252d] mx-1" />

                          {singleSelectedSlot && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  const modes: ("contain" | "cover" | "stretch")[] = ["contain", "cover", "stretch"];
                                  const nextMode = modes[(modes.indexOf(singleSelectedSlot.cropMode || "contain") + 1) % modes.length];

                                  const next = allSlots.map((s) => {
                                    if (s.slotId !== singleSelectedSlot.slotId) return s;
                                    return {
                                      ...s,
                                      cropMode: nextMode,
                                      content_offset_x: 0,
                                      content_offset_y: 0,
                                      content_scale: 1.0,
                                    };
                                  });
                                  onUpdateStageSlots?.(activeStageClip.id, next, undefined, undefined, true);
                                }}
                                className="flex items-center gap-1 px-1.5 py-0.5 rounded text-zinc-400 hover:text-white hover:bg-white/[0.04] transition cursor-pointer capitalize"
                                title="Cycle Fit Mode (Contain / Cover / Stretch)"
                              >
                                <Crop className="w-3 h-3" />
                                <span>{singleSelectedSlot.cropMode || "contain"}</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => setIsPanMode((prev) => !prev)}
                                className={`flex items-center gap-1 px-1.5 py-0.5 rounded transition cursor-pointer ${
                                  isPanMode
                                    ? "bg-indigo-600/30 text-indigo-300 font-semibold ring-1 ring-indigo-500/50"
                                    : "text-zinc-400 hover:text-white hover:bg-white/[0.04]"
                                }`}
                                title="Pan & Frame Media Inside Slot (Drag inside to reposition view)"
                              >
                                <Move className="w-3 h-3" />
                                <span>{isPanMode ? "Panning" : "Pan Media"}</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => {
                                  const next = allSlots.map((s) =>
                                    s.slotId === singleSelectedSlot.slotId
                                      ? { ...s, rotation: (((s.rotation ?? 0) + 90) % 360) }
                                      : s
                                  );
                                  onUpdateStageSlots?.(activeStageClip.id, next, undefined, undefined, true);
                                  requestAnimationFrame(() => moveableRef.current?.updateRect());
                                }}
                                className="p-1 rounded text-zinc-400 hover:text-white hover:bg-white/[0.04] transition cursor-pointer"
                                title="Rotate +90°"
                              >
                                <RotateCw className="w-3 h-3" />
                              </button>
                            </>
                          )}

                          <button
                            type="button"
                            onClick={() => {
                              const next = alignStageSlots(allSlots, effectiveSelectedIds, "center-h");
                              onUpdateStageSlots?.(activeStageClip.id, next, undefined, undefined, true);
                              requestAnimationFrame(() => moveableRef.current?.updateRect());
                            }}
                            className="p-1 rounded text-zinc-400 hover:text-white hover:bg-white/[0.04] transition cursor-pointer"
                            title="Center Horizontally"
                          >
                            <AlignCenterHorizontal className="w-3 h-3" />
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              const next = alignStageSlots(allSlots, effectiveSelectedIds, "center-v");
                              onUpdateStageSlots?.(activeStageClip.id, next, undefined, undefined, true);
                              requestAnimationFrame(() => moveableRef.current?.updateRect());
                            }}
                            className="p-1 rounded text-zinc-400 hover:text-white hover:bg-white/[0.04] transition cursor-pointer"
                            title="Center Vertically"
                          >
                            <AlignCenterVertical className="w-3 h-3" />
                          </button>

                          {singleSelectedSlot && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  const next = reorderStageSlot(allSlots, singleSelectedSlot.slotId, "forward");
                                  onUpdateStageSlots?.(activeStageClip.id, next, undefined, undefined, true);
                                }}
                                className="p-1 rounded text-zinc-400 hover:text-white hover:bg-white/[0.04] transition cursor-pointer"
                                title="Bring Forward"
                              >
                                <ArrowUp className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const next = reorderStageSlot(allSlots, singleSelectedSlot.slotId, "backward");
                                  onUpdateStageSlots?.(activeStageClip.id, next, undefined, undefined, true);
                                }}
                                className="p-1 rounded text-zinc-400 hover:text-white hover:bg-white/[0.04] transition cursor-pointer"
                                title="Send Backward"
                              >
                                <ArrowDown className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const { slots: next, newSlotId } = duplicateStageSlot(allSlots, singleSelectedSlot.slotId);
                                  onUpdateStageSlots?.(activeStageClip.id, next, undefined, undefined, true);
                                  onSelectSlotIds?.([newSlotId]);
                                }}
                                className="p-1 rounded text-zinc-400 hover:text-white hover:bg-white/[0.04] transition cursor-pointer"
                                title="Duplicate Object"
                              >
                                <Copy className="w-3 h-3" />
                              </button>
                              {allSlots.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const next = allSlots.filter((s) => s.slotId !== singleSelectedSlot.slotId);
                                    onUpdateStageSlots?.(activeStageClip.id, next, undefined, undefined, true);
                                    onSelectSlotIds?.([]);
                                  }}
                                  className="p-1 rounded text-zinc-400 hover:text-rose-400 hover:bg-white/[0.04] transition cursor-pointer"
                                  title="Delete Object"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                            </>
                          )}
                        </>
                      )}

                      <div className="w-px h-3.5 bg-[#24252d] mx-1" />

                      <button
                        type="button"
                        onClick={() => setSnapEnabled((p) => !p)}
                        className={`flex items-center gap-1 px-1.5 py-0.5 rounded transition cursor-pointer ${
                          snapEnabled
                            ? "bg-[#24252d] text-white"
                            : "text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.04]"
                        }`}
                        title="Toggle Smart Snapping"
                      >
                        <Magnet className="w-3 h-3" />
                        <span>Snap</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setClipToOutput((p) => !p)}
                        className={`flex items-center gap-1 px-1.5 py-0.5 rounded transition cursor-pointer ${
                          clipToOutput
                            ? "bg-[#24252d] text-white"
                            : "text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.04]"
                        }`}
                        title={clipToOutput ? "Clipped to Output Frame" : "Show Overflow Outside Boundary"}
                      >
                        <Eye className="w-3 h-3" />
                        <span>{clipToOutput ? "Clipped" : "Overflow"}</span>
                      </button>

                      {setVideoScale && (
                        <>
                          <div className="w-px h-3.5 bg-[#24252d] mx-1" />
                          <button
                            type="button"
                            onClick={() => setVideoScale((s) => Math.max(0.25, Number((s - 0.15).toFixed(2))))}
                            className="p-1 rounded text-zinc-400 hover:text-white hover:bg-white/[0.04] cursor-pointer"
                            title="Zoom Out"
                          >
                            <ZoomOut className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setVideoScale(1)}
                            className="px-1 text-zinc-300 hover:text-white font-mono cursor-pointer"
                            title="Fit to Canvas (100%)"
                          >
                            {Math.round(videoScale * 100)}%
                          </button>
                          <button
                            type="button"
                            onClick={() => setVideoScale((s) => Math.min(2.5, Number((s + 0.15).toFixed(2))))}
                            className="p-1 rounded text-zinc-400 hover:text-white hover:bg-white/[0.04] cursor-pointer"
                            title="Zoom In"
                          >
                            <ZoomIn className="w-3 h-3" />
                          </button>
                        </>
                      )}

                      {(onUndo || onRedo) && (
                        <>
                          <div className="w-px h-3.5 bg-[#24252d] mx-1" />
                          <button
                            type="button"
                            disabled={!canUndo}
                            onClick={onUndo}
                            className="p-1 rounded text-zinc-400 hover:text-white hover:bg-white/[0.04] disabled:opacity-25 cursor-pointer"
                            title="Undo (Cmd+Z)"
                          >
                            <Undo2 className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            disabled={!canRedo}
                            onClick={onRedo}
                            className="p-1 rounded text-zinc-400 hover:text-white hover:bg-white/[0.04] disabled:opacity-25 cursor-pointer"
                            title="Redo (Cmd+Shift+Z)"
                          >
                            <Redo2 className="w-3 h-3" />
                          </button>
                        </>
                      )}
                    </div>
                  )}

                  {/* Output Boundary Frame */}
                  <div
                    ref={stageContainerRef}
                    data-stage-container="true"
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      e.dataTransfer.dropEffect = "copy";
                      if (stageContainerRef.current) {
                        const coords = screenToCanvasCoordinates(e.clientX, e.clientY, stageContainerRef.current);
                        setHoverDropCoords(coords);
                      }
                    }}
                    onDragLeave={(e) => {
                      if (!stageContainerRef.current?.contains(e.relatedTarget as Node)) {
                        setHoverDropCoords(null);
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setHoverDropCoords(null);
                      const clientX = e.clientX;
                      const clientY = e.clientY;

                      let draggedMedia: UploadedMedia | PresetDragItem | null = null;
                      const json = e.dataTransfer.getData("media-item") || e.dataTransfer.getData("application/json");
                      if (json) {
                        try {
                          draggedMedia = JSON.parse(json);
                        } catch {}
                      }
                      if (!draggedMedia) {
                        draggedMedia = getGlobalDraggedMedia();
                      }

                      if (draggedMedia) {
                        onDropMediaOnCanvas?.(draggedMedia, clientX, clientY);
                        return;
                      }

                      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                        if (onDropFilesOnCanvas) {
                          onDropFilesOnCanvas(e.dataTransfer.files, clientX, clientY);
                        } else {
                          onDropFiles(e.dataTransfer.files);
                        }
                      }
                    }}
                    className={`relative w-full h-full ${
                      clipToOutput || isPlaying
                        ? "overflow-hidden"
                        : "overflow-visible ring-1 ring-white/25"
                    }`}
                  >
                    {/* Grid Slot Wireframe Outline Boxes (shows all slot boundaries like in user screenshot) */}
                    {!isPlaying && !isFullscreen && sortedSlots.map(({ slot }) => (
                      <div
                        key={`wireframe_${slot.slotId}`}
                        style={{
                          left: `${slot.rect.x}%`,
                          top: `${slot.rect.y}%`,
                          width: `${slot.rect.width}%`,
                          height: `${slot.rect.height}%`,
                        }}
                        className={`absolute pointer-events-none border border-dashed transition-colors duration-150 z-10 ${
                          effectiveSelectedIds.includes(slot.slotId)
                            ? "border-sky-400/80 bg-sky-500/[0.03]"
                            : "border-white/20 bg-transparent hover:border-white/35"
                        }`}
                      />
                    ))}
                    {sortedSlots.map(({ slot, originalIndex }) => {
                      const trackClip = slot.trackId
                        ? clips.find(
                            (c) =>
                              c.trackId === slot.trackId &&
                              c.type !== "stage" &&
                              effectiveTime >= c.start - 0.005 &&
                              effectiveTime < c.start + c.duration
                          )
                        : null;

                      const isSlotSelected = effectiveSelectedIds.includes(slot.slotId);
                      const mediaUrl = slot.trackId ? (trackClip?.url ?? null) : (slot.mediaUrl || null);
                      const isImg =
                        trackClip?.type === "image" ||
                        Boolean(
                          mediaUrl &&
                            (mediaUrl.endsWith(".jpg") ||
                              mediaUrl.endsWith(".png") ||
                              mediaUrl.endsWith(".jpeg") ||
                              mediaUrl.endsWith(".webp") ||
                              mediaUrl.includes("data:image"))
                        );

                      const clipT = (trackClip?.transform || defaultClipTransform()) as any;
                      const effMirrorH = Boolean(clipT.mirror?.horizontal);
                      const effMirrorV = Boolean(clipT.mirror?.vertical);
                      const innerRot = clipT.rotation ?? 0;

                      // CRITICAL: Never alter color grade based on selection state!
                      const baseGrade = slot.colorGradeOverride || trackClip?.colorGrade;
                      const effectiveGrade = activeAdjustmentClip?.colorGrade
                        ? mergeColorGrades(baseGrade, activeAdjustmentClip.colorGrade)
                        : baseGrade;
                      const slotGrading = computeGrading(effectiveGrade, slot.slotId);

                      const inset = slot.cropInsets;
                      const clipPathCss =
                        inset && (inset.top || inset.right || inset.bottom || inset.left)
                          ? `inset(${inset.top}% ${inset.right}% ${inset.bottom}% ${inset.left}%)`
                          : undefined;

                      const {
                        offsetX: content_offset_x,
                        offsetY: content_offset_y,
                        scale: content_scale,
                        fit: fit_mode,
                      } = readSlotContent(slot);

                      const stageW = stageSize.width || 800;
                      const stageH = stageSize.height || 450;
                      const cellW = (slot.rect.width / 100) * stageW;
                      const cellH = (slot.rect.height / 100) * stageH;
                      const cellX = (slot.rect.x / 100) * stageW;
                      const cellY = (slot.rect.y / 100) * stageH;

                      const slotDom = slotRefs.current[slot.slotId];
                      const domVideo = slotDom?.querySelector("video");
                      const domImg = slotDom?.querySelector("img");
                      const naturalW = domVideo?.videoWidth || domImg?.naturalWidth || 0;
                      const naturalH = domVideo?.videoHeight || domImg?.naturalHeight || 0;
                      const srcSize = naturalW > 0 && naturalH > 0 ? { width: naturalW, height: naturalH } : { width: 1920, height: 1080 };

                      const transformResult = compute_slot_draw_rect(
                        srcSize,
                        { x: cellX, y: cellY, width: cellW, height: cellH },
                        fit_mode,
                        content_scale,
                        { x: content_offset_x, y: content_offset_y }
                      );

                      const drawLeftPct = cellW > 0 ? ((transformResult.draw_rect.x - cellX) / cellW) * 100 : 0;
                      const drawTopPct = cellH > 0 ? ((transformResult.draw_rect.y - cellY) / cellH) * 100 : 0;
                      const drawWidthPct = cellW > 0 ? (transformResult.draw_rect.width / cellW) * 100 : 100;
                      const drawHeightPct = cellH > 0 ? (transformResult.draw_rect.height / cellH) * 100 : 100;

                      const itemStyle: React.CSSProperties = {
                        position: "absolute",
                        left: `${drawLeftPct}%`,
                        top: `${drawTopPct}%`,
                        width: `${drawWidthPct}%`,
                        height: `${drawHeightPct}%`,
                        objectFit: "fill",
                        transform: `scale(${effMirrorH ? -1 : 1}, ${effMirrorV ? -1 : 1}) rotate(${innerRot}deg)`,
                        filter: slotGrading.filterCss,
                        clipPath: clipPathCss,
                      };

                      return (
                        <div
                          key={slot.slotId}
                          data-slot-id={slot.slotId}
                          ref={(el) => {
                            slotRefs.current[slot.slotId] = el;
                          }}
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            if (isPanMode && isSlotSelected) {
                              e.preventDefault();
                              setIsPanningContent(true);
                              panStartRef.current = {
                                startX: e.clientX,
                                startY: e.clientY,
                                initialOffsetX: content_offset_x,
                                initialOffsetY: content_offset_y,
                              };

                              const handleMouseMove = (moveEv: MouseEvent) => {
                                if (!panStartRef.current || !stageContainerRef.current) return;
                                const rect = stageContainerRef.current.getBoundingClientRect();
                                const cellPixelW = rect.width * (slot.rect.width / 100);
                                const cellPixelH = rect.height * (slot.rect.height / 100);
                                const deltaX = cellPixelW > 0 ? (moveEv.clientX - panStartRef.current.startX) / cellPixelW : 0;
                                const deltaY = cellPixelH > 0 ? (moveEv.clientY - panStartRef.current.startY) / cellPixelH : 0;
                                const nextX = Math.max(-1, Math.min(1, panStartRef.current.initialOffsetX + deltaX));
                                const nextY = Math.max(-1, Math.min(1, panStartRef.current.initialOffsetY + deltaY));

                                const nextSlots = allSlots.map((s) =>
                                  s.slotId === slot.slotId
                                    ? {
                                        ...s,
                                        content_offset_x: Number(nextX.toFixed(4)),
                                        content_offset_y: Number(nextY.toFixed(4)),
                                      }
                                    : s
                                );
                                onUpdateStageSlots?.(activeStageClip.id, nextSlots, undefined, undefined, false);
                              };

                              const handleMouseUp = () => {
                                setIsPanningContent(false);
                                panStartRef.current = null;
                                window.removeEventListener("mousemove", handleMouseMove);
                                window.removeEventListener("mouseup", handleMouseUp);
                                if (activeStageClip) {
                                  onRecordHistory?.("Pan Slot Content");
                                }
                              };

                              window.addEventListener("mousemove", handleMouseMove);
                              window.addEventListener("mouseup", handleMouseUp);
                              return;
                            }

                            if (e.shiftKey || e.metaKey || e.ctrlKey) {
                              const exists = effectiveSelectedIds.includes(slot.slotId);
                              const next = exists
                                ? effectiveSelectedIds.filter((id) => id !== slot.slotId)
                                : [...effectiveSelectedIds, slot.slotId];
                              onSelectSlotIds?.(next);
                            } else {
                              onSelectSlotIds?.([slot.slotId]);
                            }
                            onSelectClip?.(activeStageClip.id);
                          }}
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            setIsPanMode((prev) => !prev);
                          }}
                          style={{
                            left: `${slot.rect.x}%`,
                            top: `${slot.rect.y}%`,
                            width: `${slot.rect.width}%`,
                            height: `${slot.rect.height}%`,
                            transform: `rotate(${slot.rotation ?? 0}deg)`,
                            transformOrigin: `${slot.anchorX ?? 50}% ${slot.anchorY ?? 50}%`,
                            opacity: slot.opacity ?? 1,
                            borderRadius: slot.cornerRadius ? `${slot.cornerRadius}px` : undefined,
                            // CRITICAL: Keep exact layer zIndex regardless of selection so videos never jump/disappear!
                            zIndex: (slot.zIndex ?? originalIndex) + 10,
                            clipPath: "inset(0)",
                          }}
                          className={`absolute p-0 overflow-hidden select-none ${
                            slot.locked
                              ? "cursor-not-allowed"
                              : isPanMode && isSlotSelected
                                ? isPanningContent
                                  ? "cursor-grabbing"
                                  : "cursor-grab"
                                : "cursor-move"
                          }`}
                        >
                          <div className="relative w-full h-full flex items-center justify-center overflow-hidden bg-transparent">
                            {trackClip?.type === "scene" && trackClip.sceneConfig ? (
                              <SceneOverlay
                                clips={[trackClip]}
                                effectiveTime={effectiveTime}
                                width={Math.max(1, Math.round(cellW))}
                                height={Math.max(1, Math.round(cellH))}
                                captionCues={captionCues}
                                getSourceElement={() => activeSubjectSourceRef.current ?? videoRef.current}
                              />
                            ) : (
                              <StageSlotMedia
                                mediaUrl={mediaUrl}
                                isImg={isImg}
                                label={slot.label}
                                shortLabel={slot.shortLabel}
                                trackId={slot.trackId}
                                itemStyle={composited ? { ...itemStyle, opacity: 0 } : itemStyle}
                                isPlaying={isPlaying}
                                effectiveTime={effectiveTime}
                                trackStart={trackClip?.start}
                                trackOffset={trackClip?.offset}
                              />
                            )}

                            {/* Lock Badge */}
                            {slot.locked && !isPlaying && !isFullscreen && (
                              <div className="absolute top-1.5 right-1.5 p-1 rounded bg-black/75 text-zinc-300 pointer-events-none">
                                <Lock className="w-3 h-3" />
                              </div>
                            )}

                            {/* Live Dimension Readout only while actively dragging/resizing/rotating */}
                            {isSlotSelected && isInteractingSlot && !isPlaying && !isFullscreen && (
                              <div className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-[#101116]/90 border border-[#24252d] text-[9px] font-mono text-zinc-200 pointer-events-none shadow">
                                {Math.round(slot.rect.width)}% × {Math.round(slot.rect.height)}%
                                {(slot.rotation ?? 0) !== 0 ? ` • ${Math.round(slot.rotation ?? 0)}°` : ""}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}

                    {/* Moveable Interactive Selection Overlay (Completely Separate From Video Rendering, origin=false) */}
                    {!isPlaying && !isFullscreen && !isPanMode && selectedTargets.length > 0 && (
                      <Moveable
                        ref={moveableRef}
                        target={selectedTargets.length === 1 ? selectedTargets[0] : selectedTargets}
                        container={stageContainerRef.current}
                        origin={false}
                        draggable={true}
                        resizable={true}
                        rotatable={true}
                        keepRatio={singleSelectedSlot?.aspectLocked ?? false}
                        throttleDrag={0}
                        throttleResize={0}
                        throttleRotate={0}
                        snappable={snapEnabled}
                        snapDirections={{
                          top: true,
                          left: true,
                          bottom: true,
                          right: true,
                          center: true,
                          middle: true,
                        }}
                        elementSnapDirections={{
                          top: true,
                          left: true,
                          bottom: true,
                          right: true,
                          center: true,
                          middle: true,
                        }}
                        isDisplaySnapDigit={true}
                        isDisplayInnerSnapDigit={true}
                        verticalGuidelines={[
                          0,
                          stageSize.width / 3,
                          stageSize.width / 2,
                          (2 * stageSize.width) / 3,
                          stageSize.width,
                        ]}
                        horizontalGuidelines={[
                          0,
                          stageSize.height / 3,
                          stageSize.height / 2,
                          (2 * stageSize.height) / 3,
                          stageSize.height,
                        ]}
                        elementGuidelines={otherGuidelines}
                        onDragStart={() => setIsInteractingSlot(true)}
                        onDrag={(e) => {
                          e.target.style.left = `${e.left}px`;
                          e.target.style.top = `${e.top}px`;
                        }}
                        onDragEnd={(e) => {
                          setIsInteractingSlot(false);
                          const slotId = e.target.getAttribute("data-slot-id");
                          if (slotId && e.lastEvent) {
                            commitSlotRectFromDom(e.target as HTMLElement, slotId);
                          }
                        }}
                        onDragGroupStart={() => setIsInteractingSlot(true)}
                        onDragGroup={(e) => {
                          e.events.forEach((ev) => {
                            ev.target.style.left = `${ev.left}px`;
                            ev.target.style.top = `${ev.top}px`;
                          });
                        }}
                        onDragGroupEnd={(e) => {
                          setIsInteractingSlot(false);
                          if (!onUpdateStageSlots || !stageSize.width || !stageSize.height) return;
                          const updates = new Map<string, { x: number; y: number }>();
                          e.events.forEach((ev) => {
                            const id = ev.target.getAttribute("data-slot-id");
                            if (id && ev.lastEvent) {
                              updates.set(id, {
                                x: Number(((parseFloat(ev.target.style.left || "0") / stageSize.width) * 100).toFixed(2)),
                                y: Number(((parseFloat(ev.target.style.top || "0") / stageSize.height) * 100).toFixed(2)),
                              });
                            }
                          });
                          if (updates.size > 0) {
                            const nextSlots = allSlots.map((s) =>
                              updates.has(s.slotId)
                                ? { ...s, rect: { ...s.rect, ...updates.get(s.slotId)! } }
                                : s
                            );
                            onUpdateStageSlots(activeStageClip.id, nextSlots, undefined, undefined, true);
                          }
                        }}
                        onResizeStart={() => setIsInteractingSlot(true)}
                        onResize={(e) => {
                          e.target.style.width = `${e.width}px`;
                          e.target.style.height = `${e.height}px`;
                          e.target.style.left = `${e.drag.left}px`;
                          e.target.style.top = `${e.drag.top}px`;
                        }}
                        onResizeEnd={(e) => {
                          setIsInteractingSlot(false);
                          const slotId = e.target.getAttribute("data-slot-id");
                          if (slotId && e.lastEvent) {
                            commitSlotRectFromDom(e.target as HTMLElement, slotId);
                          }
                        }}
                        onResizeGroupStart={() => setIsInteractingSlot(true)}
                        onResizeGroup={(e) => {
                          e.events.forEach((ev) => {
                            ev.target.style.width = `${ev.width}px`;
                            ev.target.style.height = `${ev.height}px`;
                            ev.target.style.left = `${ev.drag.left}px`;
                            ev.target.style.top = `${ev.drag.top}px`;
                          });
                        }}
                        onResizeGroupEnd={(e) => {
                          setIsInteractingSlot(false);
                          if (!onUpdateStageSlots || !stageSize.width || !stageSize.height) return;
                          const updates = new Map<string, { x: number; y: number; width: number; height: number }>();
                          e.events.forEach((ev) => {
                            const id = ev.target.getAttribute("data-slot-id");
                            if (id && ev.lastEvent) {
                              updates.set(id, {
                                x: Number(((parseFloat(ev.target.style.left || "0") / stageSize.width) * 100).toFixed(2)),
                                y: Number(((parseFloat(ev.target.style.top || "0") / stageSize.height) * 100).toFixed(2)),
                                width: Number(((parseFloat(ev.target.style.width || "0") / stageSize.width) * 100).toFixed(2)),
                                height: Number(((parseFloat(ev.target.style.height || "0") / stageSize.height) * 100).toFixed(2)),
                              });
                            }
                          });
                          if (updates.size > 0) {
                            const nextSlots = allSlots.map((s) =>
                              updates.has(s.slotId)
                                ? { ...s, rect: updates.get(s.slotId)! }
                                : s
                            );
                            onUpdateStageSlots(activeStageClip.id, nextSlots, undefined, undefined, true);
                          }
                        }}
                        onRotateStart={() => setIsInteractingSlot(true)}
                        onRotate={(e) => {
                          e.target.style.transform = `rotate(${e.rotation}deg)`;
                        }}
                        onRotateEnd={(e) => {
                          setIsInteractingSlot(false);
                          const slotId = e.target.getAttribute("data-slot-id");
                          if (slotId && e.lastEvent) {
                            commitSlotRectFromDom(e.target as HTMLElement, slotId, e.lastEvent.rotation);
                          }
                        }}
                        onRotateGroupStart={() => setIsInteractingSlot(true)}
                        onRotateGroup={(e) => {
                          e.events.forEach((ev) => {
                            ev.target.style.transform = `rotate(${ev.rotation}deg)`;
                          });
                        }}
                        onRotateGroupEnd={(e) => {
                          setIsInteractingSlot(false);
                          if (!onUpdateStageSlots) return;
                          const updates = new Map<string, number>();
                          e.events.forEach((ev) => {
                            const id = ev.target.getAttribute("data-slot-id");
                            if (id && ev.lastEvent) {
                              updates.set(id, Number((ev.lastEvent.rotation % 360).toFixed(1)));
                            }
                          });
                          if (updates.size > 0) {
                            const nextSlots = allSlots.map((s) =>
                              updates.has(s.slotId) ? { ...s, rotation: updates.get(s.slotId)! } : s
                            );
                            onUpdateStageSlots(activeStageClip.id, nextSlots, undefined, undefined, true);
                          }
                        }}
                      />
                    )}

                    {/* Active Grid Slot Selection Box & Transform Handles (Strictly follows cell rect) */}
                    {!isPlaying && !isFullscreen && singleSelectedSlot && (() => {
                      const boxLeft = singleSelectedSlot.rect.x;
                      const boxTop = singleSelectedSlot.rect.y;
                      const boxWidth = singleSelectedSlot.rect.width;
                      const boxHeight = singleSelectedSlot.rect.height;

                      return (
                        <div
                          style={{
                            left: `${boxLeft}%`,
                            top: `${boxTop}%`,
                            width: `${boxWidth}%`,
                            height: `${boxHeight}%`,
                            transform: `rotate(${singleSelectedSlot.rotation ?? 0}deg)`,
                            zIndex: 45,
                          }}
                          className="absolute pointer-events-none border-2 border-sky-400 select-none shadow-[0_0_15px_rgba(56,189,248,0.25)]"
                        >
                          {/* Top-Left Fit Mode & Ratio Indicator Badge */}
                          <div className="absolute -top-7 left-0 flex items-center gap-1 px-1.5 py-0.5 rounded bg-black/85 border border-white/20 text-[10px] font-mono text-zinc-200 pointer-events-none select-none shadow">
                            <span className="w-2.5 h-2 rounded-[2px] border border-zinc-400 inline-block" />
                            <span>{singleSelectedSlot.cropMode === "cover" ? "Cover" : singleSelectedSlot.cropMode === "stretch" ? "Stretch" : "Fit"}</span>
                            <ChevronDown className="w-2.5 h-2.5 text-zinc-400" />
                          </div>

                          {/* Top Rotate / Pivot Handle */}
                          <div className="absolute -top-6 left-1/2 -translate-x-1/2 w-4 h-4 rounded-full bg-white border-2 border-sky-500 flex items-center justify-center text-sky-500 shadow pointer-events-none">
                            <RotateCw className="w-2.5 h-2.5" />
                          </div>
                          <div className="absolute -top-2 left-1/2 w-0.5 h-2 bg-sky-400 -translate-x-1/2 pointer-events-none" />

                          {/* Four Corner Handles */}
                          <div className="absolute -top-1.5 -left-1.5 w-3 h-3 bg-white border-2 border-sky-500 rounded-full shadow pointer-events-none" />
                          <div className="absolute -top-1.5 -right-1.5 w-3 h-3 bg-white border-2 border-sky-500 rounded-full shadow pointer-events-none" />
                          <div className="absolute -bottom-1.5 -left-1.5 w-3 h-3 bg-white border-2 border-sky-500 rounded-full shadow pointer-events-none" />
                          <div className="absolute -bottom-1.5 -right-1.5 w-3 h-3 bg-white border-2 border-sky-500 rounded-full shadow pointer-events-none" />

                          {/* Edge Center Pill Handles */}
                          <div className="absolute top-1/2 -left-1 -translate-y-1/2 w-1.5 h-4 bg-white rounded-full border border-sky-500 shadow pointer-events-none" />
                          <div className="absolute top-1/2 -right-1 -translate-y-1/2 w-1.5 h-4 bg-white rounded-full border border-sky-500 shadow pointer-events-none" />
                          <div className="absolute -top-1 left-1/2 -translate-x-1/2 w-4 h-1.5 bg-white rounded-full border border-sky-500 shadow pointer-events-none" />
                          <div className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-4 h-1.5 bg-white rounded-full border border-sky-500 shadow pointer-events-none" />
                        </div>
                      );
                    })()}
                    {hoverDropCoords && !isPlaying && !isFullscreen && (() => {
                      const previewRect = computeDroppedObjectRect(hoverDropCoords);
                      return (
                        <div
                          style={{
                            left: `${previewRect.x}%`,
                            top: `${previewRect.y}%`,
                            width: `${previewRect.width}%`,
                            height: `${previewRect.height}%`,
                            zIndex: 9999,
                          }}
                          className="absolute pointer-events-none border-2 border-dashed border-cyan-400 bg-cyan-500/10 rounded flex flex-col items-center justify-center text-center p-2 backdrop-blur-[1px] transition-all duration-75 shadow-[0_0_20px_rgba(6,182,212,0.3)]"
                        >
                          <div className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-[#101116]/95 border border-cyan-500/40 text-[9px] font-mono text-cyan-200 shadow">
                            <span className="font-semibold">Drop to Place</span>
                            <span className="text-zinc-500">•</span>
                            <span>{Math.round(previewRect.x)}%, {Math.round(previewRect.y)}%</span>
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                </div>
              );
            })()
          )}
          {activeVisualClips.length > 0 ? (
            (() => {
              const hasActiveStage = Boolean(
                activeStageClip && activeStageClip.stageSlots && activeStageClip.stageSlots.length > 0
              );
              const stageSlotTrackIds = hasActiveStage
                ? new Set(activeStageClip!.stageSlots!.map((s) => s.trackId).filter(Boolean))
                : null;
              const stageTrackIdx =
                hasActiveStage && trackOrderIds
                  ? trackOrderIds.indexOf(activeStageClip!.trackId)
                  : -1;
              const topVideoClip =
                [...activeVisualClips]
                  .reverse()
                  .find(
                    (c) =>
                      c.url &&
                      c.type === "video" &&
                      effectiveTime >= c.start &&
                      effectiveTime < c.start + c.duration
                  ) || [...activeVisualClips].reverse().find((c) => c.url && c.type === "video");

              return activeVisualClips.map((clip, idx) => {
                if (hasActiveStage) {
                  const clipIdx = trackOrderIds ? trackOrderIds.indexOf(clip.trackId) : -1;
                  // Only layers strictly ABOVE the Grid track in hierarchy render on top of the Grid;
                  // layers at/below the Grid (and media already bound to Grid slots) are hidden behind it.
                  if (
                    stageTrackIdx < 0 ||
                    clipIdx < 0 ||
                    clipIdx >= stageTrackIdx ||
                    ((clip.type === "video" || clip.type === "image") && stageSlotTrackIds?.has(clip.trackId))
                  ) {
                    return null;
                  }
                }
                const isSelected = selectedClipId === clip.id;
                if (isPlaceholderMediaClip(clip)) {
                  return (
                    <div
                      key={clip.id}
                      onClick={(e) => e.stopPropagation()}
                      style={composited ? { zIndex: 41 } : undefined}
                      className="absolute inset-0 bg-[#0b0c10] flex flex-col items-center justify-center p-6 text-center select-none border border-dashed border-white/15 rounded-lg z-10"
                    >
                      <div className="w-10 h-10 rounded-lg bg-white/[0.04] border border-white/[0.08] flex items-center justify-center text-zinc-400 mb-3">
                        <Film className="w-4 h-4" strokeWidth={1.5} />
                      </div>
                      <span className="text-xs font-medium text-zinc-200">
                        Empty video slot
                      </span>
                      <span className="text-[11px] font-mono text-zinc-400 mt-1 max-w-[260px] truncate tabular-nums">
                        {clip.name} · {clip.duration.toFixed(1)}s
                      </span>
                      <p className="text-[11px] text-zinc-500 mt-1 max-w-xs">
                        Drop a video onto this slot in the timeline
                      </p>
                    </div>
                  );
                }
                const isOffline = (clip.url && failedUrls.has(clip.url)) || clip.offline;

                if (isOffline) {
                  return (
                    <div
                      key={clip.id}
                      onClick={(e) => e.stopPropagation()}
                      style={composited ? { zIndex: 41 } : undefined}
                      className="absolute inset-0 bg-[#0d0f17] flex flex-col items-center justify-center p-6 text-center select-none border border-red-500/30 z-30"
                    >
                      <div className="w-14 h-14 rounded-2xl bg-red-950/50 border border-red-500/50 flex items-center justify-center text-red-400 mb-2.5 shadow-xl">
                        <AlertTriangle className="w-7 h-7" />
                      </div>
                      <span className="text-sm font-bold text-red-400 tracking-wider uppercase font-mono">
                        MEDIA OFFLINE
                      </span>
                      <span className="text-xs text-slate-300 mt-1 font-mono max-w-[280px] truncate">
                        {clip.name}
                      </span>
                      <p className="text-[10px] text-slate-500 mt-0.5 max-w-xs">
                        Session expired or file moved on disk. Relink single file or entire folder.
                      </p>

                      <div className="flex items-center gap-2 mt-3.5">
                        <button
                          type="button"
                          onClick={() => relinkInputRef.current?.click()}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#181a26] hover:bg-[#232738] text-slate-300 font-semibold text-xs border border-white/10 transition cursor-pointer active:scale-95"
                        >
                          <Link2 className="w-3.5 h-3.5" />
                          <span>Relink File</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => folderRelinkInputRef.current?.click()}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs shadow-md shadow-indigo-600/30 transition cursor-pointer active:scale-95"
                        >
                          <FolderSearch className="w-3.5 h-3.5" />
                          <span>Relink Folder...</span>
                        </button>
                      </div>
                    </div>
                  );
                }

                const isImg =
                  clip.type === "image" ||
                  Boolean(clip.url && (clip.url.endsWith(".jpg") || clip.url.endsWith(".png") || clip.url.endsWith(".webp") || clip.url.endsWith(".svg") || clip.url.includes("data:image")));

                const clipT = (clip.transform || defaultClipTransform()) as any;
                
                // Single source of truth for transform:
                // When selected and active transform exists, use transform; otherwise use clipT
                let posX = isSelected && transform ? transform.positionX : (clipT.positionX ?? (typeof clipT.position === "object" ? clipT.position?.x : 0) ?? 0);
                let posY = isSelected && transform ? transform.positionY : (clipT.positionY ?? (typeof clipT.position === "object" ? clipT.position?.y : 0) ?? 0);
                const curScaleX = isSelected && transform ? (transform.scaleX ?? transform.scale ?? 1.0) : (clipT.scaleX ?? (typeof clipT.scale === "object" ? clipT.scale?.x : clipT.scale) ?? 1.0);
                const curScaleY = isSelected && transform ? (transform.scaleY ?? transform.scale ?? 1.0) : (clipT.scaleY ?? (typeof clipT.scale === "object" ? clipT.scale?.y : clipT.scale) ?? 1.0);
                const effMirrorH = isSelected && transform?.mirror ? transform.mirror.horizontal : Boolean(clipT.mirror?.horizontal);
                const effMirrorV = isSelected && transform?.mirror ? transform.mirror.vertical : Boolean(clipT.mirror?.vertical);

                let effScaleX = curScaleX * (effMirrorH ? -1 : 1) * videoScale;
                let effScaleY = curScaleY * (effMirrorV ? -1 : 1) * videoScale;
                let effRot = isSelected && transform ? transform.rotation : (clipT.rotation ?? 0);
                let effOpacity = isSelected && transform?.opacity !== undefined
                  ? (transform.opacity > 1 ? transform.opacity / 100 : transform.opacity)
                  : (clipT.opacity !== undefined ? (clipT.opacity > 1 ? clipT.opacity / 100 : clipT.opacity) : 1.0);

                // Dynamic keyframe interpolation (scale, position, rotation, opacity)
                if (clipT.keyframes) {
                  const elapsed = Math.max(0, effectiveTime - clip.start);
                  const kfEval = evaluateTransformKeyframes(clipT, elapsed, Math.max(0.01, clip.duration || 1));
                  if (kfEval.position) {
                    posX = kfEval.position.x;
                    posY = kfEval.position.y;
                  }
                  if (kfEval.scale) {
                    effScaleX = kfEval.scale.x * (effMirrorH ? -1 : 1) * videoScale;
                    effScaleY = kfEval.scale.y * (effMirrorV ? -1 : 1) * videoScale;
                  }
                  if (kfEval.rotation !== undefined) effRot = kfEval.rotation;
                  if (kfEval.opacity !== undefined) effOpacity = kfEval.opacity;
                }

                // Real-time Camera Motion Engine evaluation (incoming at clip.start + outgoing at clipEnd)
                const mtEval = getCutMotionForClip(clip, clips, effectiveTime);

                const ownMotionPresetId = (clip as any).motionPresetId as string | undefined;
                const appliesGlobalMotion =
                  Boolean(activeMotionClip && activeMotionEval) &&
                  ((activeMotionClip as any).targetClipId
                    ? (activeMotionClip as any).targetClipId === clip.id
                    : !activeMotionClip!.trackId ||
                      activeMotionClip!.trackId === "layout" ||
                      activeMotionClip!.trackId === "grid" ||
                      activeMotionClip!.trackId === "stage" ||
                      activeMotionClip!.trackId === "motion" ||
                      activeMotionClip!.trackId === clip.trackId);
                const motionResult = mtEval
                  ? mtEval
                  : ownMotionPresetId
                    ? evaluateMotionAtTime(
                        ownMotionPresetId,
                        Math.max(0, effectiveTime - clip.start),
                        Math.max(0.05, clip.duration || 1),
                        (clip as any).motionOptions
                      )
                    : appliesGlobalMotion
                      ? activeMotionEval
                      : null;

                const motionScale = motionResult?.scale ?? 1;
                const motionOffsetX = motionResult?.offsetX ?? 0;
                const motionOffsetY = motionResult?.offsetY ?? 0;
                const motionRot = motionResult?.rotation ?? 0;
                const finalScaleX = effScaleX * motionScale;
                const finalScaleY = effScaleY * motionScale;
                const finalRot = effRot + motionRot;

                // Compute real-time Color Grading filter strictly for this specific clip (never bleed to other timeline clips)
                const isBaseVisualLayer = (c: TimelineClip) =>
                  c.type !== "text" &&
                  c.type !== "caption" &&
                  c.type !== "effect" &&
                  c.type !== "adjustment" &&
                  c.type !== "audio" &&
                  c.type !== "code" &&
                  c.type !== "shader";
                const activeMediaClip = [...activeVisualClips]
                  .reverse()
                  .find(isBaseVisualLayer);
                const selectedVisualClip = selectedClipId
                  ? clips.find((c) => c.id === selectedClipId && isBaseVisualLayer(c))
                  : undefined;
                const activeTargetClipId =
                  selectedVisualClip?.id ||
                  activeMediaClip?.id ||
                  clips.find(isBaseVisualLayer)?.id ||
                  clips[0]?.id;
                const isTargetedClip = isSelected || (clip.id === activeTargetClipId);
                const baseGrade = isTargetedClip ? (clip.colorGrade || colorGrade) : clip.colorGrade;
                const activeCg = activeAdjustmentClip?.colorGrade
                  ? mergeColorGrades(baseGrade, activeAdjustmentClip.colorGrade)
                  : baseGrade;
                const { filterCss, imageFilterCss, matrixValues, filterId, curveTables } = computeGrading(activeCg, clip.id);

                const effCrop = isSelected && transform?.crop ? transform.crop : clipT.crop;
                let clipPathCss: string | undefined = undefined;
                if (effCrop && !isCropping && (effCrop.top || effCrop.bottom || effCrop.left || effCrop.right)) {
                  clipPathCss = `inset(${effCrop.top}% ${effCrop.right}% ${effCrop.bottom}% ${effCrop.left}%)`;
                }
                const effCornerRadius = clip.cornerRadius ?? 0;
                const effBlend = (isSelected && transform?.blendMode ? transform.blendMode : clipT.blendMode) || "normal";
                const effBlendCss = effBlend !== "normal" ? effBlend : undefined;

                const motionTranslateCss =
                  motionOffsetX !== 0 || motionOffsetY !== 0
                    ? ` translate(${(motionOffsetX * 100).toFixed(4)}%, ${(motionOffsetY * 100).toFixed(4)}%)`
                    : "";

                const motionOpacity = motionResult?.opacity ?? 1;
                const motionClipPath = motionResult?.clipPath;

                const isTextOrCaption = clip.type === "text" || clip.type === "caption" || Boolean(clip.textOverlay?.text);
                const baseClipZ = getTrackLayerZIndex(clip.trackId, trackOrderIds, 10 + idx);
                const isIncomingDualTransition = Boolean(
                  mtEval &&
                    clip.motionTransition &&
                    isDualClipTransition(clip.motionTransition.presetId) &&
                    effectiveTime <
                      clip.start +
                        Math.min(clip.duration / 2, Math.max(0.2, clip.motionTransition.duration || 1.5) / 2)
                );
                const clipZ = isIncomingDualTransition ? baseClipZ + 1 : baseClipZ;
                const clipTrackFilter = getTrackEffectFiltersForClip(clip.trackId, isTextOrCaption).trackFilter;

                const isUpcomingPreload =
                  effectiveTime < clip.start &&
                  !(
                    clip.motionTransition &&
                    isDualTransition(clip.motionTransition) &&
                    effectiveTime >=
                      clip.start -
                        Math.min(clip.duration / 2, Math.max(0.2, clip.motionTransition.duration || 1.5) / 2)
                  );

                const visualStyle: React.CSSProperties = {
                  transform: motionResult
                    ? `translate3d(${posX * stageUnit}px, ${posY * stageUnit}px, 0px) scale(${finalScaleX}, ${finalScaleY}) rotate(${finalRot}deg)${motionTranslateCss}`
                    : `translate(${posX * stageUnit}px, ${posY * stageUnit}px) scale(${finalScaleX}, ${finalScaleY}) rotate(${finalRot}deg)`,
                  willChange: motionResult ? "transform" : undefined,
                  backfaceVisibility: motionResult ? "hidden" : undefined,
                  opacity: isUpcomingPreload ? 0 : effOpacity * motionOpacity,
                  pointerEvents: isUpcomingPreload ? "none" : undefined,
                  filter: [
                    isImg && curveTables ? imageFilterCss || filterCss : filterCss,
                    clipTrackFilter,
                  ]
                    .filter(Boolean)
                    .join(" ") || undefined,
                  mixBlendMode: effBlendCss as any,
                  clipPath: motionClipPath || clipPathCss,
                  borderRadius: effCornerRadius ? `${effCornerRadius}%` : undefined,
                  zIndex: isUpcomingPreload ? -1 : clipZ,
                };

                const isTextClip = clip.type === "text" || Boolean(clip.textOverlay?.text);
                const isRegion = !isTextClip && (clip.name?.toLowerCase().includes("region") || (clip.trackId === "v2" && !clip.url));

                // Gizmo ONLY visible when paused, not fullscreen, explicitly selected, and not cropping
                const renderGizmo = isSelected && !isRegion && !isFullscreen && !isPlaying && !isCropping && (
                  <div
                    key={`gizmo_${clip.id}`}
                    style={composited ? { ...visualStyle, filter: undefined, opacity: 1, zIndex: 46 } : visualStyle}
                    onMouseDown={(e) => {
                      if (e.target === e.currentTarget) {
                        startCanvasDrag(e, "move");
                      }
                    }}
                    className="absolute inset-0 pointer-events-auto border border-zinc-400/60 cursor-move"
                  >
                    {/* Position & Scale readout badge */}
                    {(Math.abs(posX) > 0.5 || Math.abs(posY) > 0.5 || Math.abs(effScaleX - 1) > 0.05) && (
                      <div className="absolute -top-7 left-2 px-1.5 py-0.5 rounded bg-black/80 border border-white/10 text-[9px] font-mono text-zinc-300 pointer-events-none">
                        X: {Math.round(posX)}px Y: {Math.round(posY)}px {effScaleX !== 1 && `• ${effScaleX.toFixed(2)}x`}
                      </div>
                    )}

                    {/* Top Rotate Handle */}
                    <div
                      onMouseDown={(e) => startCanvasDrag(e, "rotate")}
                      className="absolute -top-7 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-full bg-[#12141d]/90 hover:bg-zinc-700 border border-zinc-500 text-[9px] font-mono text-zinc-200 flex items-center gap-1 cursor-ew-resize shadow-md transition z-20"
                      title="Drag to Rotate"
                    >
                      <RotateCw className="w-2.5 h-2.5 text-zinc-300" />
                      <span>{Math.round(effRot)}°</span>
                    </div>

                    {/* Edge Crop Handles: Directly invokes interactive canvas crop mode */}
                    {/* Left Edge Crop Handle */}
                    <div
                      onPointerDown={(e) => handleStartCropWithDrag(e, "left", clip.id)}
                      className="absolute top-1/2 -left-1.5 -translate-y-1/2 w-2 h-7 rounded-full bg-white border border-zinc-600 cursor-ew-resize hover:scale-125 transition shadow-sm z-20"
                      title="Crop Left"
                    />
                    {/* Right Edge Crop Handle */}
                    <div
                      onPointerDown={(e) => handleStartCropWithDrag(e, "right", clip.id)}
                      className="absolute top-1/2 -right-1.5 -translate-y-1/2 w-2 h-7 rounded-full bg-white border border-zinc-600 cursor-ew-resize hover:scale-125 transition shadow-sm z-20"
                      title="Crop Right"
                    />
                    {/* Top Edge Crop Handle */}
                    <div
                      onPointerDown={(e) => handleStartCropWithDrag(e, "top", clip.id)}
                      className="absolute -top-1.5 left-1/2 -translate-x-1/2 h-2 w-7 rounded-full bg-white border border-zinc-600 cursor-ns-resize hover:scale-125 transition shadow-sm z-20"
                      title="Crop Top"
                    />
                    {/* Bottom Edge Crop Handle */}
                    <div
                      onPointerDown={(e) => handleStartCropWithDrag(e, "bottom", clip.id)}
                      className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 h-2 w-7 rounded-full bg-white border border-zinc-600 cursor-ns-resize hover:scale-125 transition shadow-sm z-20"
                      title="Crop Bottom"
                    />

                    {/* Corner Handles: Proportional Scale */}
                    <div
                      onMouseDown={(e) => startCanvasDrag(e, "scale")}
                      className="absolute -top-1.5 -left-1.5 w-3 h-3 rounded-xs bg-white border border-zinc-600 cursor-nwse-resize hover:scale-125 transition shadow-sm z-20"
                      title="Drag Corner to Scale Proportionally"
                    />
                    <div
                      onMouseDown={(e) => startCanvasDrag(e, "scale")}
                      className="absolute -top-1.5 -right-1.5 w-3 h-3 rounded-xs bg-white border border-zinc-600 cursor-nesw-resize hover:scale-125 transition shadow-sm z-20"
                      title="Drag Corner to Scale Proportionally"
                    />
                    <div
                      onMouseDown={(e) => startCanvasDrag(e, "scale")}
                      className="absolute -bottom-1.5 -left-1.5 w-3 h-3 rounded-xs bg-white border border-zinc-600 cursor-nesw-resize hover:scale-125 transition shadow-sm z-20"
                      title="Drag Corner to Scale Proportionally"
                    />
                    <div
                      onMouseDown={(e) => startCanvasDrag(e, "scale")}
                      className="absolute -bottom-1.5 -right-1.5 w-3 h-3 rounded-xs bg-white border border-zinc-600 cursor-nwse-resize hover:scale-125 transition shadow-sm z-20"
                      title="Drag Corner to Scale Proportionally"
                    />
                  </div>
                );

                if (isImg && clip.url) {
                  return (
                    <div key={clip.id} className="contents">
                      {filterId && Boolean(matrixValues || curveTables) && (
                        <svg
                          style={{ position: "absolute", width: 0, height: 0, pointerEvents: "none" }}
                          aria-hidden="true"
                        >
                          <defs>
                            <filter id={filterId} colorInterpolationFilters="sRGB">
                              {matrixValues && (
                                <feColorMatrix
                                  in="SourceGraphic"
                                  result={curveTables ? "matrixOut" : undefined}
                                  type="matrix"
                                  values={matrixValues}
                                />
                              )}
                              {curveTables && (
                                <feComponentTransfer in={matrixValues ? "matrixOut" : "SourceGraphic"}>
                                  <feFuncR type="table" tableValues={curveTables.r} />
                                  <feFuncG type="table" tableValues={curveTables.g} />
                                  <feFuncB type="table" tableValues={curveTables.b} />
                                </feComponentTransfer>
                              )}
                            </filter>
                          </defs>
                        </svg>
                      )}
                      {/* Split Comparison Left (Original Un-graded) for Images */}
                      {isColorSplitCompare && isSelected && (
                        <img
                          src={getFastPlayableUrl(clip.url)}
                        crossOrigin={getFastPlayableUrl(clip.url)?.startsWith("http") ? "anonymous" : undefined}
                        data-fast-epoch={fastBlobEpoch}
                          alt={`${clip.name} (Original)`}
                          style={{
                            ...visualStyle,
                            filter: undefined,
                            clipPath: "polygon(0 0, 50% 0, 50% 100%, 0 100%)",
                          }}
                          className="absolute inset-0 w-full h-full object-contain pointer-events-none origin-center"
                        />
                      )}
                      <img
                        ref={(el) => {
                          mediaElementByClipIdRef.current[clip.id] = el;
                          if (el) activeSubjectSourceRef.current = el;
                        }}
                        src={getFastPlayableUrl(clip.url)}
                        crossOrigin={getFastPlayableUrl(clip.url)?.startsWith("http") ? "anonymous" : undefined}
                        data-fast-epoch={fastBlobEpoch}
                        data-matte-opacity={String(visualStyle.opacity ?? 1)}
                        data-matte-z={
                          clip.matte?.enabled &&
                          (clip.matte.outputMode === "cutout" ||
                            clip.matte.outputMode === "erase-subject" ||
                            clip.matte.outputMode === "manual")
                            ? String(visualStyle.zIndex ?? 10)
                            : ""
                        }
                        alt={clip.name}
                        onLoad={() => setSubjectSourceEpoch((n) => n + 1)}
                        onError={() => clip.url && setFailedUrls((prev) => new Set(prev).add(clip.url!))}
                        onMouseDown={(e) => {
                          e.stopPropagation();
                          onSelectClip?.(clip.id);
                          startCanvasDrag(e, "move");
                        }}
                        style={{
                          ...visualStyle,
                          opacity:
                            clip.matte?.enabled &&
                            (clip.matte.outputMode === "cutout" ||
                              clip.matte.outputMode === "erase-subject" ||
                              clip.matte.outputMode === "manual")
                              ? activeMatteBrush?.clipId === clip.id
                                ? (Number(visualStyle.opacity ?? 1) || 1) * 0.28
                                : 0
                              : visualStyle.opacity,
                          clipPath: isColorSplitCompare && isSelected ? "polygon(50% 0, 100% 0, 100% 100%, 50% 100%)" : visualStyle.clipPath,
                        }}
                        className={`absolute inset-0 w-full h-full object-contain pointer-events-auto cursor-pointer origin-center ${isPlaying || motionResult ? "" : "transition-transform duration-75"}`}
                      />
                      {/* Split Comparison Center Divider */}
                      {isColorSplitCompare && isSelected && (
                        <div
                          style={{
                            transform: visualStyle.transform,
                            zIndex: ((visualStyle.zIndex as number) || 10) + 1,
                          }}
                          className="absolute inset-0 pointer-events-none"
                        >
                          <div className="absolute top-0 bottom-0 left-1/2 -translate-x-1/2 w-[2px] bg-white shadow-[0_0_8px_rgba(0,0,0,0.8)]">
                            <span className="absolute top-3 -left-16 px-1.5 py-0.5 rounded bg-black/80 text-[8px] font-mono font-bold text-zinc-300 border border-white/20 select-none">
                              ORIGINAL
                            </span>
                            <span className="absolute top-3 left-2 px-1.5 py-0.5 rounded bg-black/80 text-[8px] font-mono font-bold text-zinc-300 border border-white/20 select-none">
                              GRADED
                            </span>
                          </div>
                        </div>
                      )}
                      {renderGizmo}
                    </div>
                  );
                }

                if (clip.url && clip.type === "video") {
                  // Reuse the same <video> DOM element across continuous same-source split cuts
                  // ONLY when neither the clip nor its seam has a dual-clip transition (so key never flips mid-playback).
                  let streamKey = clip.id;
                  const hasDualOnClipOrNext = Boolean(
                    (clip.motionTransition && isDualTransition(clip.motionTransition)) ||
                      activeVisualClips.some(
                        (n) =>
                          n.id !== clip.id &&
                          n.motionTransition &&
                          isDualTransition(n.motionTransition) &&
                          isAdjacentCut(clip, n)
                      )
                  );
                  if (!hasDualOnClipOrNext) {
                    let curClip = clip;
                    for (let guard = 0; guard < 16; guard++) {
                      const prev = clips.find(
                        (p) =>
                          p.id !== curClip.id &&
                          p.type === "video" &&
                          p.trackId === curClip.trackId &&
                          p.url === curClip.url &&
                          !(curClip.motionTransition && isDualTransition(curClip.motionTransition)) &&
                          Math.abs(p.start + p.duration - curClip.start) < 0.08 &&
                          (p.speed ?? 1) === (curClip.speed ?? 1) &&
                          Boolean(p.reverse) === Boolean(curClip.reverse) &&
                          Math.abs(
                            (curClip.sourceIn ?? curClip.offset ?? 0) -
                              ((p.sourceIn ?? p.offset ?? 0) + p.duration * (p.speed ?? 1))
                          ) < 0.08
                      );
                      if (!prev) break;
                      streamKey = prev.id;
                      curClip = prev;
                    }
                  }
                  return (
                    <div key={streamKey} className="contents">
                      {/* Split Comparison Left (Original Un-graded) for Video */}
                      {isColorSplitCompare && isSelected && (
                        <video
                          src={getFastPlayableUrl(clip.url)}
                        crossOrigin={getFastPlayableUrl(clip.url)?.startsWith("http") ? "anonymous" : undefined}
                        data-fast-epoch={fastBlobEpoch}
                          playsInline
                          muted
                          style={{
                            ...visualStyle,
                            filter: undefined,
                            clipPath: "polygon(0 0, 50% 0, 50% 100%, 0 100%)",
                          }}
                          className="absolute inset-0 w-full h-full object-contain pointer-events-none origin-center"
                          ref={(el) => {
                            if (el && videoRef.current) {
                              el.currentTime = videoRef.current.currentTime;
                            }
                          }}
                        />
                      )}
                      <div
                        style={
                          motionClipPath && !(isColorSplitCompare && isSelected)
                            ? { clipPath: motionClipPath, zIndex: visualStyle.zIndex }
                            : undefined
                        }
                        className={motionClipPath && !(isColorSplitCompare && isSelected) ? "absolute inset-0 overflow-hidden" : "contents"}
                      >
                      <video
                        ref={(el) => {
                          mediaElementByClipIdRef.current[clip.id] = el;
                          const isThisCutout = Boolean(
                            clip.matte?.enabled &&
                              (clip.matte.outputMode === "cutout" ||
                                clip.matte.outputMode === "erase-subject" ||
                                clip.matte.outputMode === "manual")
                          );
                          if (el) {
                            el.dataset.matteOpacity = String(visualStyle.opacity ?? 1);
                            el.dataset.matteZ = isThisCutout ? String(visualStyle.zIndex ?? 10) : "";
                            if (isThisCutout) {
                              activeSubjectSourceRef.current = el;
                            }
                          }
                          if (clip.id === topVideoClip?.id) {
                            (videoRef as React.MutableRefObject<HTMLVideoElement | null>).current = el;
                            if (el) {
                              activeSubjectSourceRef.current = el;
                              const clipSpeed = resolveClipSpeedAtTime(clip, effectiveTime);
                              const targetT = resolveClipSourceTime(clip, effectiveTime);
                              if (el.playbackRate !== clipSpeed) {
                                el.playbackRate = clipSpeed;
                              }
                              if (!isPlaying && el.readyState >= 1 && Math.abs(el.currentTime - targetT) > 0.016) {
                                const mKey = resolveMediaIdentity(clip);
                                const cFps = clip.fps ?? 30;
                                coalescedSeekVideo(el, targetT, (v, settled) => {
                                  void videoFrameCache.captureFromVideo(v, mKey, settled, cFps);
                                });
                              } else if (isPlaying && el.paused && el.readyState >= 2) {
                                el.play().catch(() => {});
                              }
                            }
                            if (lastAttachedSyncElRef.current !== el) {
                              lastAttachedSyncElRef.current = el;
                              timelineSync.attachVideoElement(el);
                            }
                          } else if (el) {
                            const clipSpeed = resolveClipSpeedAtTime(clip, effectiveTime);
                            const targetT = resolveClipSourceTime(clip, effectiveTime);
                            if (el.playbackRate !== clipSpeed) {
                              el.playbackRate = clipSpeed;
                            }
                            if (!isPlaying) {
                              if (el.readyState >= 1 && Math.abs(el.currentTime - targetT) > 0.016) {
                                coalescedSeekVideo(el, targetT);
                              }
                              if (!el.paused) el.pause();
                            } else {
                              const isOutsideActiveWindow =
                                effectiveTime < clip.start || effectiveTime >= clip.start + clip.duration;
                              if (isOutsideActiveWindow) {
                                if (el.readyState >= 1 && !el.seeking && Math.abs(el.currentTime - targetT) > 0.04) {
                                  el.currentTime = targetT;
                                }
                                if (!el.paused) el.pause();
                              } else {
                                if (el.readyState >= 1 && !el.seeking && Math.abs(el.currentTime - targetT) > 0.25) {
                                  el.currentTime = targetT;
                                }
                                if (el.paused && el.readyState >= 2) {
                                  el.play().catch(() => {});
                                }
                              }
                            }
                          }
                        }}
                        src={getFastPlayableUrl(clip.url)}
                        crossOrigin={getFastPlayableUrl(clip.url)?.startsWith("http") ? "anonymous" : undefined}
                        data-fast-epoch={fastBlobEpoch}
                        poster={(clip.sourceIn ?? clip.offset ?? 0) > 0.05 ? undefined : clip.thumbnailUrl}
                        preload="auto"
                        playsInline
                        muted={clip.id === topVideoClip?.id ? (isMuted || Boolean(clip.muted)) : true}
                        onLoadedMetadata={(e) => {
                          const vid = e.currentTarget;
                          const clipSpeed = resolveClipSpeedAtTime(clip, effectiveTime);
                          vid.playbackRate = clipSpeed;
                          const targetT = resolveClipSourceTime(clip, effectiveTime);
                          if (Math.abs(vid.currentTime - targetT) > 0.04) {
                            vid.currentTime = targetT;
                          } else if (isPlaying && effectiveTime >= clip.start && vid.paused && vid.readyState >= 2) {
                            vid.play().catch(() => {});
                          }
                        }}
                        onCanPlay={(e) => {
                          const vid = e.currentTarget;
                          const targetT = resolveClipSourceTime(clip, effectiveTime);
                          if (!vid.seeking && Math.abs(vid.currentTime - targetT) > 0.15) {
                            vid.currentTime = targetT;
                            return;
                          }
                          if (isPlaying && effectiveTime >= clip.start && !vid.seeking && vid.paused) {
                            vid.play().catch(() => {});
                          }
                        }}
                        onSeeked={(e) => {
                          const vid = e.currentTarget;
                          if (isPlaying && effectiveTime >= clip.start && vid.paused) {
                            vid.play().catch(() => {});
                          }
                        }}
                        onLoadedData={() => setSubjectSourceEpoch((n) => n + 1)}
                        onError={() => clip.url && setFailedUrls((prev) => new Set(prev).add(clip.url!))}
                        onMouseDown={(e) => {
                          e.stopPropagation();
                          onSelectClip?.(clip.id);
                          startCanvasDrag(e, "move");
                        }}
                        style={{
                          ...visualStyle,
                          opacity:
                            clip.matte?.enabled &&
                            (clip.matte.outputMode === "cutout" ||
                              clip.matte.outputMode === "erase-subject" ||
                              clip.matte.outputMode === "manual")
                              ? activeMatteBrush?.clipId === clip.id
                                ? (Number(visualStyle.opacity ?? 1) || 1) * 0.28
                                : 0
                              : visualStyle.opacity,
                          clipPath: isColorSplitCompare && isSelected ? "polygon(50% 0, 100% 0, 100% 100%, 50% 100%)" : undefined,
                        }}
                        className={`absolute inset-0 w-full h-full object-contain pointer-events-auto cursor-pointer origin-center ${isPlaying || motionResult ? "" : "transition-transform duration-75"}`}
                      />
                      </div>
                      {/* Split Comparison Center Divider */}
                      {isColorSplitCompare && isSelected && (
                        <div
                          style={{
                            transform: visualStyle.transform,
                            zIndex: ((visualStyle.zIndex as number) || 10) + 1,
                          }}
                          className="absolute inset-0 pointer-events-none"
                        >
                          <div className="absolute top-0 bottom-0 left-1/2 -translate-x-1/2 w-[2px] bg-white shadow-[0_0_8px_rgba(0,0,0,0.8)]">
                            <span className="absolute top-3 -left-16 px-1.5 py-0.5 rounded bg-black/80 text-[8px] font-mono font-bold text-zinc-300 border border-white/20 select-none">
                              ORIGINAL
                            </span>
                            <span className="absolute top-3 left-2 px-1.5 py-0.5 rounded bg-black/80 text-[8px] font-mono font-bold text-zinc-300 border border-white/20 select-none">
                              GRADED
                            </span>
                          </div>
                        </div>
                      )}
                      {renderGizmo}
                    </div>
                  );
                }

                // Text / Title Card Overlay Clip
                if (isTextClip && clip.textOverlay) {
                  const overlay = clip.textOverlay;
                  const pos = overlay.position ?? "bottom";
                  const posClass =
                    pos === "top"
                      ? "items-start pt-[10%]"
                      : pos === "center"
                      ? "items-center"
                      : "items-end pb-[10%]";
                  const stageTextScale = textStageScale(stageBox.height);
                  const scaledFontPx = resolveTextFontSizePx(overlay.fontSize, stageBox.height);
                  const animFrame = evaluateTextAnimation(
                    {
                      animationIn: overlay.animationIn,
                      animationOut: overlay.animationOut,
                      animationDuration: overlay.animationDuration,
                      outDuration: overlay.outDuration,
                      easing: overlay.animationEasing,
                    },
                    Math.max(0, effectiveTime - clip.start),
                    Math.max(0.1, clip.duration)
                  );
                  const fullText = overlay.text;
                  const displayText =
                    animFrame.visibleCharsRatio < 1
                      ? fullText.slice(
                          0,
                          Math.max(
                            0,
                            Math.round(fullText.length * animFrame.visibleCharsRatio)
                          )
                        )
                      : fullText;
                  const shadowColor = overlay.shadowColor || "rgba(0,0,0,0.85)";
                  const shadowBlur = (overlay.shadowBlur ?? 12) * stageTextScale;
                  const shadowOffsetX = (overlay.shadowOffsetX ?? 0) * stageTextScale;
                  const shadowOffsetY = (overlay.shadowOffsetY ?? 2) * stageTextScale;
                  const baseShadow = `${shadowOffsetX}px ${shadowOffsetY}px ${shadowBlur}px ${shadowColor}`;
                  const textShadow =
                    Math.abs(animFrame.glitchOffsetPx) > 0.2
                      ? `${animFrame.glitchOffsetPx.toFixed(1)}px 0 0 rgba(255,0,80,0.85), ${(-animFrame.glitchOffsetPx).toFixed(1)}px 0 0 rgba(0,220,255,0.85), ${baseShadow}`
                      : baseShadow;
                  const currentFontFamily =
                    overlay.fontFamily || EDITOR_FONT_FAMILIES[0].family;
                  const currentFontWeight = overlay.fontWeight ?? 700;
                  const isItalic = Boolean(overlay.italic);
                  const currentAlign = overlay.textAlign ?? "center";
                  const currentColor = overlay.color || "#FFFFFF";
                  const currentOpacity = overlay.opacity ?? 1;
                  const currentLineHeight = overlay.lineHeight ?? 1.15;
                  const currentLetterSpacing = overlay.letterSpacing ?? 0;
                  const currentOutlineWidth = overlay.outlineWidth ?? 0;
                  const currentOutlineColor = overlay.outlineColor || "#000000";
                  const currentBgRadius = overlay.backgroundRadius ?? 6;
                  const currentBlendMode = overlay.blendMode || "normal";

                  const alignClass =
                    currentAlign === "left"
                      ? "justify-start"
                      : currentAlign === "right"
                      ? "justify-end"
                      : "justify-center";

                  const isInlineEditing = editingTextClipId === clip.id && !isPlaying;
                  const matchedFont =
                    EDITOR_FONT_FAMILIES.find((f) =>
                      currentFontFamily.toLowerCase().includes(f.name.toLowerCase())
                    ) ?? EDITOR_FONT_FAMILIES[0];

                  const showTextBox = isSelected && !isPlaying && !isFullscreen;
                  // Composited: the canvas shows the glyphs; this box only selects and edits,
                  // placed and sized by the same resolver the canvas uses.
                  const placed = composited ? resolveTextStyle(overlay, stageBox.width, stageBox.height) : null;
                  const placedShift =
                    currentAlign === "left" ? "0%" : currentAlign === "right" ? "-100%" : "-50%";
                  const hideGlyphs = Boolean(placed) && !isInlineEditing;

                  const { transform: textClipTransform, ...textContainerVisualStyle } = visualStyle;

                  return (
                    <Fragment key={clip.id}>
                    <div
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectClip?.(clip.id);
                      }}
                      style={{
                        ...textContainerVisualStyle,
                        zIndex: placed
                          ? 45
                          : overlay.behindSubject
                          ? (Number(visualStyle.zIndex) || 10) > maxActiveMediaZ
                            ? maxActiveMediaZ + 2
                            : Number(visualStyle.zIndex) || 10
                          : clip.type === "caption"
                          ? Math.max(Number(visualStyle.zIndex) || 10, maxActiveMediaZ + 20, 90)
                          : Number(visualStyle.zIndex) || 10,
                        ...(!placed && overlay.behindSubject && textMaskUrl
                          ? {
                              maskImage: `url("${textMaskUrl}")`,
                              WebkitMaskImage: `url("${textMaskUrl}")`,
                              maskSize: "contain",
                              WebkitMaskSize: "contain",
                              maskPosition: "center",
                              WebkitMaskPosition: "center",
                              maskRepeat: "no-repeat",
                              WebkitMaskRepeat: "no-repeat",
                            }
                          : {}),
                        opacity:
                          !placed && overlay.behindSubject && isPlaying && !matteReadyForMask
                            ? 0
                            : visualStyle.opacity,
                        mixBlendMode:
                          currentBlendMode !== "normal"
                            ? (currentBlendMode as any)
                            : undefined,
                      }}
                      className={`absolute inset-0 flex ${alignClass} px-6 pointer-events-none ${posClass}`}
                    >
                      <div
                        data-text-box="true"
                        data-behind-subject-text={overlay.behindSubject ? "true" : undefined}
                        onMouseDown={(e) => {
                          if (isInlineEditing) {
                            e.stopPropagation();
                            return;
                          }
                          e.stopPropagation();
                          onSelectClip?.(clip.id);
                          if (!isPlaying) {
                            startCanvasDrag(e, "move");
                          }
                        }}
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectClip?.(clip.id);
                        }}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          onSelectClip?.(clip.id);
                          if (!isPlaying && onUpdateTextOverlay) {
                            editingOpenedAtRef.current = performance.now();
                            setEditingTextClipId(clip.id);
                          }
                        }}
                        style={{
                          fontSize: `${placed ? placed.fontSize : scaledFontPx}px`,
                          ...(placed
                            ? {
                                position: "absolute" as const,
                                left: placed.baseX,
                                top: placed.baseY,
                                width: "max-content",
                                translate: `${placedShift} -50%`,
                              }
                            : {}),
                          fontFamily: matchedFont.family,
                          fontWeight: currentFontWeight,
                          fontStyle: isItalic ? "italic" : "normal",
                          textAlign: currentAlign,
                          letterSpacing: `${currentLetterSpacing}em`,
                          lineHeight: currentLineHeight,
                          color: hideGlyphs ? "transparent" : currentColor,
                          opacity: currentOpacity * animFrame.opacity,
                          transformOrigin: "center center",
                          transform: [
                            textClipTransform,
                            `translate(${animFrame.translateX}px, ${animFrame.translateY}px) scale(${animFrame.scale}) rotate(${animFrame.rotation}deg)`,
                          ]
                            .filter(Boolean)
                            .join(" "),
                          filter:
                            animFrame.blurPx > 0.05
                              ? `blur(${animFrame.blurPx.toFixed(2)}px)`
                              : undefined,
                          textShadow: hideGlyphs ? "none" : textShadow,
                          WebkitTextStroke:
                            currentOutlineWidth > 0 && !hideGlyphs
                              ? `${currentOutlineWidth}px ${currentOutlineColor}`
                              : undefined,
                          paintOrder:
                            currentOutlineWidth > 0 ? "stroke fill" : undefined,
                          backgroundColor: hideGlyphs ? "transparent" : overlay.backgroundColor,
                          borderRadius: `${currentBgRadius}px`,
                        }}
                        className={`relative pointer-events-auto max-w-[88%] break-words whitespace-pre-line px-3 py-1 transition-colors ${
                          showTextBox
                            ? `border-[1.5px] border-sky-400 ${
                                isInlineEditing ? "cursor-text bg-black/15" : "cursor-move"
                              }`
                            : "select-none cursor-pointer"
                        }`}
                      >
                        {isInlineEditing && onUpdateTextOverlay ? (
                          <div className="inline-grid w-full">
                            <span
                              aria-hidden="true"
                              className="col-start-1 row-start-1 invisible whitespace-pre-wrap break-words pointer-events-none"
                            >
                              {overlay.text
                                ? overlay.text.endsWith("\n")
                                  ? `${overlay.text} `
                                  : overlay.text
                                : " "}
                            </span>
                            <textarea
                              ref={inlineTextareaRef}
                              value={overlay.text}
                              rows={1}
                              onClick={(e) => e.stopPropagation()}
                              onMouseDown={(e) => e.stopPropagation()}
                              onChange={(e) =>
                                onUpdateTextOverlay(clip.id, { text: e.target.value })
                              }
                              onBlur={() => {
                                if (performance.now() - editingOpenedAtRef.current < 150) {
                                  return;
                                }
                                setEditingTextClipId(null);
                              }}
                              onKeyDown={(e) => {
                                e.stopPropagation();
                                if (e.key === "Escape") {
                                  setEditingTextClipId(null);
                                }
                              }}
                              style={{
                                fontSize: "inherit",
                                fontFamily: "inherit",
                                fontWeight: "inherit",
                                fontStyle: "inherit",
                                textAlign: currentAlign,
                                letterSpacing: "inherit",
                                lineHeight: "inherit",
                                color: "inherit",
                              }}
                              className="col-start-1 row-start-1 w-full h-full bg-transparent border-none outline-none resize-none overflow-hidden p-0 m-0"
                            />
                          </div>
                        ) : overlay.customEffectCode && !hideGlyphs ? (
                          (() => {
                            const { frames } = evaluateCustomTextEffect(
                              overlay.customEffectCode,
                              displayText,
                              Math.max(0, effectiveTime - clip.start),
                              Math.max(0.1, clip.duration),
                              overlay.animationDuration ?? 0.65,
                              overlay.outDuration ?? 0.55
                            );
                            const chars = Array.from(displayText);
                            return (
                              <>
                                {chars.map((ch, idx) => {
                                  if (ch === "\n") return <br key={idx} />;
                                  const f = frames[idx] ?? {};
                                  const x = f.x ?? 0;
                                  const y = f.y ?? 0;
                                  const sc = f.scale ?? 1;
                                  const rot = f.rotate ?? 0;
                                  const op = f.opacity ?? 1;
                                  const bl = f.blur ?? 0;
                                  return (
                                    <span
                                      key={idx}
                                      style={{
                                        position: "relative",
                                        display: "inline-block",
                                        transform: `translate(${x}px, ${y}px) scale(${sc}) rotate(${rot}deg)`,
                                        opacity: op,
                                        filter: bl > 0.05 ? `blur(${bl.toFixed(2)}px)` : undefined,
                                        color: f.color ?? undefined,
                                        textShadow: f.textShadow ?? undefined,
                                        WebkitTextStroke:
                                          f.strokeWidth && f.strokeWidth > 0
                                            ? `${f.strokeWidth}px ${f.strokeColor || "#000000"}`
                                            : undefined,
                                        willChange: "transform, opacity",
                                      }}
                                    >
                                      {f.particles && f.particles.length > 0 && (
                                        <span
                                          aria-hidden="true"
                                          className="pointer-events-none absolute inset-0 overflow-visible"
                                        >
                                          {f.particles.map((pt, pIdx) => (
                                            <span
                                              key={pIdx}
                                              style={{
                                                position: "absolute",
                                                left: `calc(50% + ${pt.dx.toFixed(1)}px)`,
                                                top: `calc(50% + ${pt.dy.toFixed(1)}px)`,
                                                width: `${pt.size.toFixed(1)}px`,
                                                height:
                                                  pt.shape === "spark"
                                                    ? `${(pt.size * 1.8).toFixed(1)}px`
                                                    : `${pt.size.toFixed(1)}px`,
                                                borderRadius: pt.shape === "square" ? "1px" : "9999px",
                                                backgroundColor: pt.color || "#ffffff",
                                                opacity: pt.opacity,
                                                boxShadow: `0 0 ${Math.max(2, pt.size).toFixed(1)}px ${pt.color || "#ffffff"}`,
                                                transform:
                                                  pt.shape === "square"
                                                    ? "translate(-50%, -50%) rotate(25deg)"
                                                    : "translate(-50%, -50%)",
                                              }}
                                            />
                                          ))}
                                        </span>
                                      )}
                                      {ch === " " ? "\u00A0" : ch}
                                    </span>
                                  );
                                })}
                              </>
                            );
                          })()
                        ) : (
                          displayText
                        )}

                        {showTextBox && !isInlineEditing && (
                          <>
                            <div
                              onMouseDown={(e) => startCanvasDrag(e, "scale")}
                              className="absolute -top-1 -left-1 w-2 h-2 rounded-full bg-white border-[1.5px] border-sky-400 cursor-nwse-resize hover:scale-125 transition shadow-sm z-20"
                              title="Resize Text"
                            />
                            <div
                              onMouseDown={(e) => startCanvasDrag(e, "scale")}
                              className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-white border-[1.5px] border-sky-400 cursor-nesw-resize hover:scale-125 transition shadow-sm z-20"
                              title="Resize Text"
                            />
                            <div
                              onMouseDown={(e) => startCanvasDrag(e, "scale")}
                              className="absolute -bottom-1 -left-1 w-2 h-2 rounded-full bg-white border-[1.5px] border-sky-400 cursor-nesw-resize hover:scale-125 transition shadow-sm z-20"
                              title="Resize Text"
                            />
                            <div
                              onMouseDown={(e) => startCanvasDrag(e, "scale")}
                              className="absolute -bottom-1 -right-1 w-2 h-2 rounded-full bg-white border-[1.5px] border-sky-400 cursor-nwse-resize hover:scale-125 transition shadow-sm z-20"
                              title="Resize Text"
                            />
                            <div
                              onMouseDown={(e) => startCanvasDrag(e, "scaleX")}
                              className="absolute top-1/2 -left-0.5 -translate-y-1/2 w-1 h-3.5 rounded-full bg-white border border-sky-400 cursor-ew-resize hover:scale-125 transition shadow-xs z-20"
                              title="Adjust Width"
                            />
                            <div
                              onMouseDown={(e) => startCanvasDrag(e, "scaleX")}
                              className="absolute top-1/2 -right-0.5 -translate-y-1/2 w-1 h-3.5 rounded-full bg-white border border-sky-400 cursor-ew-resize hover:scale-125 transition shadow-xs z-20"
                              title="Adjust Width"
                            />
                            <div className="absolute -bottom-6 left-1/2 -translate-x-1/2 flex flex-col items-center z-20">
                              <div className="w-px h-1.5 bg-sky-400/80 pointer-events-none" />
                              <div
                                onMouseDown={(e) => startCanvasDrag(e, "rotate")}
                                className="w-5 h-5 rounded-full bg-white text-zinc-800 border border-sky-400/80 flex items-center justify-center cursor-grab active:cursor-grabbing hover:scale-110 transition shadow-sm"
                                title="Rotate Text"
                              >
                                <RotateCw className="w-2.5 h-2.5" />
                              </div>
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                    </Fragment>
                  );
                }

                // AI Region / Scoped Adjustment Layer Overlay (Non-blocking, clean borderless monitor)
                if (isRegion) {
                  return (
                    <div
                      key={clip.id}
                      className="absolute inset-0 pointer-events-none"
                      style={{ zIndex: clipZ }}
                    >
                      {isSelected && (
                        <div className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded bg-black/80 border border-white/10 text-[10px] font-mono text-indigo-300 flex items-center gap-1.5 shadow-sm">
                          <span className="w-1.5 h-1.5 rounded-full bg-indigo-400" />
                          <span className="font-semibold">{clip.name}</span>
                          <span className="text-slate-400 font-sans">
                            [{clip.start.toFixed(1)}s - {(clip.start + clip.duration).toFixed(1)}s]
                          </span>
                        </div>
                      )}
                    </div>
                  );
                }

                // Fallback Scene Block
                return (
                  <div
                    key={clip.id}
                    style={{ zIndex: clipZ }}
                    className="absolute inset-0 w-full h-full flex flex-col items-center justify-center bg-[#101322]/80 border border-white/10 text-slate-300 p-6 select-none"
                  >
                    <div className="w-12 h-12 rounded-xl bg-indigo-950/60 border border-indigo-500/40 flex items-center justify-center text-indigo-400 mb-2 shadow-lg">
                      <Grid className="w-6 h-6" />
                    </div>
                    <span className="text-sm font-semibold tracking-wide text-white">{clip.name}</span>
                    <span className="text-[10px] font-mono text-indigo-400 mt-1 uppercase">
                      TRACK {clip.trackId?.toUpperCase() || "V1"} • ACTIVE SCENE
                    </span>
                  </div>
                );
              });
            })()
          ) : !(activeStageClip && activeStageClip.stageSlots && activeStageClip.stageSlots.length > 0) && videoUrl && clips.length === 0 ? (
            /* Fallback single media preview when timeline has 0 clips */
            (() => {
              const { filterCss: fbFilterCss, imageFilterCss: fbImgFilterCss, matrixValues: fbMatrix, filterId: fbFilterId, curveTables: fbCurveTables } = computeGrading(colorGrade, "fallback");
              return (
                <>
                  {mediaType === "image" && fbFilterId && Boolean(fbMatrix || fbCurveTables) && (
                    <svg
                      style={{ position: "absolute", width: 0, height: 0, pointerEvents: "none" }}
                      aria-hidden="true"
                    >
                      <defs>
                        <filter id={fbFilterId} colorInterpolationFilters="sRGB">
                          {fbMatrix && (
                            <feColorMatrix
                              in="SourceGraphic"
                              result={fbCurveTables ? "matrixOut" : undefined}
                              type="matrix"
                              values={fbMatrix}
                            />
                          )}
                          {fbCurveTables && (
                            <feComponentTransfer in={fbMatrix ? "matrixOut" : "SourceGraphic"}>
                              <feFuncR type="table" tableValues={fbCurveTables.r} />
                              <feFuncG type="table" tableValues={fbCurveTables.g} />
                              <feFuncB type="table" tableValues={fbCurveTables.b} />
                            </feComponentTransfer>
                          )}
                        </filter>
                      </defs>
                    </svg>
                  )}
                  {mediaType === "image" ? (
                    <img
                      ref={(el) => {
                        if (el) activeSubjectSourceRef.current = el;
                      }}
                      src={videoUrl}
                      alt={mediaName || "Image Canvas"}
                      crossOrigin={videoUrl.startsWith("http") ? "anonymous" : undefined}
                      onLoad={() => setSubjectSourceEpoch((n) => n + 1)}
                      style={{
                        transform: `translate(${transform.positionX}%, ${transform.positionY}%) scale(${(transform.scaleX ?? transform.scale ?? 1.0) * videoScale}, ${(transform.scaleY ?? transform.scale ?? 1.0) * videoScale}) rotate(${transform.rotation}deg)`,
                        opacity: transform.opacity ?? 1,
                        filter: fbImgFilterCss || fbFilterCss,
                      }}
                      className="w-full h-full object-contain pointer-events-none origin-center"
                    />
                  ) : mediaType === "video" ? (
                    <video
                      ref={videoRef}
                      src={videoUrl}
                      crossOrigin={videoUrl?.startsWith("http") ? "anonymous" : undefined}
                      playsInline
                      onLoadedData={() => setSubjectSourceEpoch((n) => n + 1)}
                      onSeeked={() => setSubjectSourceEpoch((n) => n + 1)}
                      muted={
                        isMuted ||
                        Boolean(
                          clips.find(
                            (c) =>
                              c.type === "video" &&
                              c.url === videoUrl &&
                              effectiveTime >= c.start &&
                              effectiveTime <= c.start + c.duration
                          )?.muted
                        )
                      }
                      style={{
                        transform: `translate(${transform.positionX}%, ${transform.positionY}%) scale(${(transform.scaleX ?? transform.scale ?? 1.0) * videoScale}, ${(transform.scaleY ?? transform.scale ?? 1.0) * videoScale}) rotate(${transform.rotation}deg)`,
                        opacity: transform.opacity ?? 1,
                        filter: fbFilterCss,
                      }}
                      className="w-full h-full object-contain pointer-events-none origin-center"
                    />
                  ) : null}
                </>
              );
            })()
          ) : (
            /* Clean black monitor canvas when no clip is on the timeline or playhead is outside clips */
            <div className="w-full h-full bg-[#000000]" />
          )}

          <canvas
            ref={scrubPreviewCanvasRef}
            className="absolute inset-0 w-full h-full object-contain pointer-events-none origin-center"
            style={{ zIndex: 19, opacity: 0 }}
          />

          {((activeMatteBrush &&
            activeVisualClips.some((c) => c.id === activeMatteBrush.clipId)) ||
            hasClipMatteCutout) && (
            <div
              className="absolute inset-0 pointer-events-none"
              style={{
                zIndex: 1,
                backgroundImage:
                  "linear-gradient(45deg, #171920 25%, transparent 25%), linear-gradient(-45deg, #171920 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #171920 75%), linear-gradient(-45deg, transparent 75%, #171920 75%)",
                backgroundSize: "16px 16px",
                backgroundPosition: "0 0, 0 8px, 8px -8px, -8px 0",
                backgroundColor: "#101116",
              }}
            />
          )}

          {needsSubjectMask && (
            <canvas
              ref={subjectMaskCanvasRef}
              className="absolute inset-0 w-full h-full object-contain pointer-events-none origin-center"
              style={{
                zIndex: maxActiveMediaZ + 1,
                opacity:
                  !hasClipMatteCutout && !hasScopedCssEffect
                    ? 0
                    : isPlaying && !matteReadyForMask
                      ? 0
                      : undefined,
              }}
            />
          )}

          {needsSubjectMask && matteProgress && matteProgress.status === "error" && (
            <div className="absolute top-3 right-3 z-50 px-2.5 py-1 rounded-md bg-red-950/90 border border-red-500/30 text-[11px] text-red-200 pointer-events-none">
              Matte error: {matteProgress.error || "failed"}
            </div>
          )}

          {wantsCompositor && (
            <CompositorStage
              clips={editingTextClipId ? clips.filter((c) => c.id !== editingTextClipId) : clips}
              timeSec={effectiveTime}
              isPlaying={isPlaying}
              trackOrderIds={trackOrderIds}
              captionCues={captionCues}
              captionStyleId={captionStyleId}
              zIndex={40}
              getMedia={getPreviewMedia}
              computeGrade={computeGrading}
              onReady={setCompositorReady}
            />
          )}

          {/* Interactive SAM Point & Box Selection Overlay */}
          {!activeMatteBrush &&
            (() => {
              const samClip = activeVisualClips.find(
                (c) => c.matte?.enabled && c.matte?.engine === "onnx-sam"
              );
              if (!samClip) return null;
              return (
                <div
                  className="absolute inset-0 z-40 cursor-crosshair touch-none"
                  title="Click to select object (Alt+Click to exclude) or drag a box"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    e.currentTarget.setPointerCapture(e.pointerId);
                    const pt = getMatteNormalizedPoint(e.clientX, e.clientY, samClip.id);
                    samDragStartRef.current = { x: pt.x, y: pt.y };
                    setSamBoxPreview(null);
                  }}
                  onPointerMove={(e) => {
                    if (!samDragStartRef.current) return;
                    const pt = getMatteNormalizedPoint(e.clientX, e.clientY, samClip.id);
                    const start = samDragStartRef.current;
                    if (Math.hypot(pt.x - start.x, pt.y - start.y) > 0.015) {
                      setSamBoxPreview([
                        Math.min(start.x, pt.x),
                        Math.min(start.y, pt.y),
                        Math.max(start.x, pt.x),
                        Math.max(start.y, pt.y),
                      ]);
                    }
                  }}
                  onPointerUp={(e) => {
                    if (!samDragStartRef.current) return;
                    const start = samDragStartRef.current;
                    const pt = getMatteNormalizedPoint(e.clientX, e.clientY, samClip.id);
                    samDragStartRef.current = null;
                    setSamBoxPreview(null);
                    const dist = Math.hypot(pt.x - start.x, pt.y - start.y);
                    const prompt: MatteSelectionPrompt =
                      dist > 0.015
                        ? {
                            type: "box",
                            box: [
                              Math.min(start.x, pt.x),
                              Math.min(start.y, pt.y),
                              Math.max(start.x, pt.x),
                              Math.max(start.y, pt.y),
                            ],
                          }
                        : {
                            type: "point",
                            points: [{ x: pt.x, y: pt.y, label: e.altKey ? 0 : 1 }],
                          };
                    window.dispatchEvent(
                      new CustomEvent("loupe-matte-prompt-update", {
                        detail: { clipId: samClip.id, prompt },
                      })
                    );
                  }}
                >
                  {samBoxPreview && (
                    <div
                      className="absolute border-2 border-sky-400 bg-sky-400/15 pointer-events-none"
                      style={{
                        left: `${samBoxPreview[0] * 100}%`,
                        top: `${samBoxPreview[1] * 100}%`,
                        width: `${(samBoxPreview[2] - samBoxPreview[0]) * 100}%`,
                        height: `${(samBoxPreview[3] - samBoxPreview[1]) * 100}%`,
                      }}
                    />
                  )}
                </div>
              );
            })()}

          {/* Interactive Matte Brush Refine Overlay */}
          {activeMatteBrush &&
            onAddMatteBrushStroke &&
            activeVisualClips.some((c) => c.id === activeMatteBrush.clipId) && (
            <div
              data-matte-brush-overlay="true"
              className="absolute inset-0 z-[200] cursor-none touch-none"
              onMouseDown={(e) => {
                e.stopPropagation();
                e.preventDefault();
              }}
              onPointerLeave={() => setBrushCursor(null)}
              onPointerDown={(e) => {
                e.stopPropagation();
                e.currentTarget.setPointerCapture(e.pointerId);
                const mapped = getMatteNormalizedPoint(e.clientX, e.clientY, activeMatteBrush.clipId);
                const boxRect = e.currentTarget.getBoundingClientRect();
                const sizePx = Math.max(8, activeMatteBrush.radius * Math.min(mapped.rectWidth, mapped.rectHeight) * 2);
                setBrushCursor({
                  x: e.clientX - boxRect.left,
                  y: e.clientY - boxRect.top,
                  sizePx,
                });
                const initialPts = [{ x: mapped.x, y: mapped.y }];
                (e.currentTarget as any).__matteStrokePts = initialPts;
                lastLiveStrokeEmitRef.current = performance.now();
                setLiveMatteStroke({
                  clipId: activeMatteBrush.clipId,
                  stroke: {
                    id: "live_stroke",
                    mode: activeMatteBrush.mode,
                    scope: activeMatteBrush.scope ?? "matte",
                    points: [...initialPts],
                    radius: activeMatteBrush.radius,
                    softness: activeMatteBrush.mode === "restore" ? 0 : 0.35,
                  },
                });
              }}
              onPointerMove={(e) => {
                const mapped = getMatteNormalizedPoint(e.clientX, e.clientY, activeMatteBrush.clipId);
                const boxRect = e.currentTarget.getBoundingClientRect();
                const sizePx = Math.max(8, activeMatteBrush.radius * Math.min(mapped.rectWidth, mapped.rectHeight) * 2);
                setBrushCursor({
                  x: e.clientX - boxRect.left,
                  y: e.clientY - boxRect.top,
                  sizePx,
                });
                if (e.buttons !== 1) return;
                const pts = (e.currentTarget as any).__matteStrokePts as Array<{ x: number; y: number }> | undefined;
                if (!pts) return;
                pts.push({ x: mapped.x, y: mapped.y });
                const now = performance.now();
                if (now - lastLiveStrokeEmitRef.current >= 80) {
                  lastLiveStrokeEmitRef.current = now;
                  setLiveMatteStroke({
                    clipId: activeMatteBrush.clipId,
                    stroke: {
                      id: "live_stroke",
                      mode: activeMatteBrush.mode,
                      scope: activeMatteBrush.scope ?? "matte",
                      points: [...pts],
                      radius: activeMatteBrush.radius,
                      softness: activeMatteBrush.mode === "restore" ? 0 : 0.35,
                    },
                  });
                }
              }}
              onPointerUp={(e) => {
                const pts = (e.currentTarget as any).__matteStrokePts as Array<{ x: number; y: number }> | undefined;
                (e.currentTarget as any).__matteStrokePts = undefined;
                setLiveMatteStroke(null);
                if (!pts || pts.length === 0) return;
                let timeRange: [number, number] | undefined;
                if (activeMatteBrush.windowDurationSec && activeMatteBrush.windowDurationSec > 0) {
                  const targetClip = activeVisualClips.find(
                    (c) => c.id === activeMatteBrush.clipId
                  );
                  const srcT = targetClip
                    ? resolveClipSourceTime(targetClip, effectiveTime)
                    : timelineSync.getSnapshot().sourceTimeSec;
                  const dur = activeMatteBrush.windowDurationSec;
                  const start = Math.max(0, srcT - dur / 2);
                  timeRange = [Number(start.toFixed(2)), Number((start + dur).toFixed(2))];
                }
                onAddMatteBrushStroke(activeMatteBrush.clipId, {
                  id: `stroke_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                  mode: activeMatteBrush.mode,
                  scope: activeMatteBrush.scope ?? "matte",
                  points: pts,
                  radius: activeMatteBrush.radius,
                  softness: activeMatteBrush.mode === "restore" ? 0 : 0.35,
                  ...(timeRange ? { timeRange } : {}),
                });
              }}
              onPointerCancel={(e) => {
                (e.currentTarget as any).__matteStrokePts = undefined;
                setLiveMatteStroke(null);
              }}
            >
              {brushCursor && (
                <div
                  className="absolute rounded-full pointer-events-none -translate-x-1/2 -translate-y-1/2 border border-white/85 shadow-[0_0_0_1px_rgba(0,0,0,0.65)]"
                  style={{
                    left: brushCursor.x,
                    top: brushCursor.y,
                    width: brushCursor.sizePx,
                    height: brushCursor.sizePx,
                    backgroundColor:
                      activeMatteBrush.mode === "add"
                        ? "rgba(255,255,255,0.14)"
                        : activeMatteBrush.mode === "remove"
                        ? "rgba(239,68,68,0.18)"
                        : "rgba(161,161,170,0.18)",
                  }}
                />
              )}
              <div className="absolute top-2.5 left-1/2 -translate-x-1/2 px-2.5 py-1 rounded-md bg-[#14151a]/90 border border-[#24252d] text-[10.5px] font-medium text-zinc-200 pointer-events-none">
                Brush ({activeMatteBrush.mode}) — drag on media to mask
              </div>
            </div>
          )}

          {/* Action Safe (93%) & Title Safe (90%) Guides */}
          {showSafeAreas && (
            <div className="absolute inset-0 pointer-events-none z-[41]">
              <div className="absolute inset-[3.5%] border border-dashed border-cyan-400/50 rounded-sm">
                <span className="absolute top-1 left-1.5 text-[8px] font-mono text-cyan-400/80 bg-black/60 px-1 rounded">
                  ACTION SAFE (93%)
                </span>
              </div>
              <div className="absolute inset-[5%] border border-dashed border-amber-400/50 rounded-sm">
                <span className="absolute top-1 left-1.5 text-[8px] font-mono text-amber-400/80 bg-black/60 px-1 rounded">
                  TITLE SAFE (90%)
                </span>
              </div>
            </div>
          )}

          {/* Rule-of-Thirds Grid */}
          {showGrid && (
            <div className="absolute inset-0 pointer-events-none grid grid-cols-3 grid-rows-3 z-[41]">
              <div className="border-r border-b border-white/15" />
              <div className="border-r border-b border-white/15" />
              <div className="border-b border-white/15" />
              <div className="border-r border-b border-white/15" />
              <div className="border-r border-b border-white/15" />
              <div className="border-b border-white/15" />
              <div className="border-r border-b border-white/15" />
              <div className="border-r border-b border-white/15" />
              <div />
            </div>
          )}
          {!composited && (
          <CodeShaderOverlay
            clips={clips}
            effectiveTime={effectiveTime}
            width={stageSize.width}
            height={stageSize.height}
            sourceElement={
              activeVisualClips.length > 0 || activeStageClip?.stageSlots?.length
                ? activeSubjectSourceRef.current ?? videoRef.current
                : null
            }
            getSourceElement={() => {
              if (activeVisualClips.length === 0 && !activeStageClip?.stageSlots?.length) {
                return null;
              }
              return activeStageClip?.stageSlots?.length
                ? compositeStageToCanvas() ??
                  activeSubjectSourceRef.current ??
                  videoRef.current ??
                  document.querySelector<HTMLCanvasElement>("canvas[data-scene-clip-id]")
                : activeSubjectSourceRef.current ??
                  videoRef.current ??
                  document.querySelector<HTMLCanvasElement>("canvas[data-scene-clip-id]");
            }}
            getMaskElement={() => {
              // For scoped effects (subject/background), only use the effect-specific mask.
              // Do NOT fall back to subject matte - that would leak subject brush edits into effects.
              // If effect mask is unavailable, return null so CodeShaderOverlay waits/skips.
              return getEffectAlphaMaskCanvas();
            }}
            getSourceFilterCss={(fxClip) => {
              const isBaseVisual = (c: TimelineClip) =>
                c.type !== "text" &&
                c.type !== "caption" &&
                c.type !== "effect" &&
                c.type !== "adjustment" &&
                c.type !== "audio" &&
                c.type !== "code" &&
                c.type !== "shader";
              const fxIdx = trackOrderIds ? trackOrderIds.indexOf(fxClip.trackId) : -1;
              const underlyingVisual = [...activeVisualClips]
                .reverse()
                .find((c) => {
                  if (!isBaseVisual(c)) return false;
                  if (!trackOrderIds || fxIdx < 0) return true;
                  const cIdx = trackOrderIds.indexOf(c.trackId);
                  return cIdx < 0 || cIdx >= fxIdx;
                });
              if (!underlyingVisual) return undefined;
              const selectedVisualClip = selectedClipId
                ? clips.find((c) => c.id === selectedClipId && isBaseVisual(c))
                : undefined;
              const activeTargetClipId =
                selectedVisualClip?.id ||
                underlyingVisual.id ||
                clips.find(isBaseVisual)?.id ||
                clips[0]?.id;
              const isTargeted = underlyingVisual.id === activeTargetClipId;
              const baseGrade = isTargeted
                ? underlyingVisual.colorGrade || colorGrade
                : underlyingVisual.colorGrade;
              const activeCg = activeAdjustmentClip?.colorGrade
                ? mergeColorGrades(baseGrade, activeAdjustmentClip.colorGrade)
                : baseGrade;
              return computeGrading(activeCg, underlyingVisual.id).filterCss || undefined;
            }}
            trackOrderIds={trackOrderIds}
          />
          )}
          {!composited && (
          <SceneOverlay
            clips={
              activeStageClip?.stageSlots?.length
                ? clips.filter(
                    (c) =>
                      c.type !== "scene" ||
                      !activeStageClip.stageSlots!.some(
                        (s) => s.visible !== false && s.trackId && s.trackId === c.trackId
                      )
                  )
                : clips
            }
            effectiveTime={effectiveTime}
            width={stageSize.width}
            height={stageSize.height}
            trackOrderIds={trackOrderIds}
            captionCues={captionCues}
            getSourceElement={() => activeSubjectSourceRef.current ?? videoRef.current}
          />
          )}
          {/* On-Canvas Interactive Crop Overlay matching user screenshot */}
          {isCropping && (
            <div className="absolute inset-0 z-40 pointer-events-none select-none">
              {/* Dark Mask Top */}
              <div
                style={{ height: `${draftCrop.top}%` }}
                className="absolute top-0 inset-x-0 bg-black/65 backdrop-blur-[0.5px]"
              />
              {/* Dark Mask Bottom */}
              <div
                style={{ height: `${draftCrop.bottom}%` }}
                className="absolute bottom-0 inset-x-0 bg-black/65 backdrop-blur-[0.5px]"
              />
              {/* Dark Mask Left */}
              <div
                style={{
                  top: `${draftCrop.top}%`,
                  bottom: `${draftCrop.bottom}%`,
                  width: `${draftCrop.left}%`,
                }}
                className="absolute left-0 bg-black/65 backdrop-blur-[0.5px]"
              />
              {/* Dark Mask Right */}
              <div
                style={{
                  top: `${draftCrop.top}%`,
                  bottom: `${draftCrop.bottom}%`,
                  width: `${draftCrop.right}%`,
                }}
                className="absolute right-0 bg-black/65 backdrop-blur-[0.5px]"
              />

              {/* The Interactive Bounding Crop Box */}
              <div
                style={{
                  top: `${draftCrop.top}%`,
                  bottom: `${draftCrop.bottom}%`,
                  left: `${draftCrop.left}%`,
                  right: `${draftCrop.right}%`,
                }}
                className="absolute border border-white/80 shadow-[0_0_0_1px_rgba(0,0,0,0.5)]"
              >
                {/* 4 Corner Angle Brackets (white bold right angles) */}
                <div
                  onPointerDown={(e) => startCropHandleDrag(e, "top-left")}
                  className="absolute -top-1 -left-1 w-5 h-5 pointer-events-auto cursor-nwse-resize z-50 hover:scale-125 transition-transform"
                  title="Crop Corner"
                >
                  <div className="w-full h-full border-t-[3.5px] border-l-[3.5px] border-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.8)]" />
                </div>

                <div
                  onPointerDown={(e) => startCropHandleDrag(e, "top-right")}
                  className="absolute -top-1 -right-1 w-5 h-5 pointer-events-auto cursor-nesw-resize z-50 hover:scale-125 transition-transform"
                  title="Crop Corner"
                >
                  <div className="w-full h-full border-t-[3.5px] border-r-[3.5px] border-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.8)]" />
                </div>

                <div
                  onPointerDown={(e) => startCropHandleDrag(e, "bottom-left")}
                  className="absolute -bottom-1 -left-1 w-5 h-5 pointer-events-auto cursor-nesw-resize z-50 hover:scale-125 transition-transform"
                  title="Crop Corner"
                >
                  <div className="w-full h-full border-b-[3.5px] border-l-[3.5px] border-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.8)]" />
                </div>

                <div
                  onPointerDown={(e) => startCropHandleDrag(e, "bottom-right")}
                  className="absolute -bottom-1 -right-1 w-5 h-5 pointer-events-auto cursor-nwse-resize z-50 hover:scale-125 transition-transform"
                  title="Crop Corner"
                >
                  <div className="w-full h-full border-b-[3.5px] border-r-[3.5px] border-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.8)]" />
                </div>

                {/* 4 Mid-Edge White Rounded Pills */}
                <div
                  onPointerDown={(e) => startCropHandleDrag(e, "top")}
                  className="absolute -top-1.5 left-1/2 -translate-x-1/2 w-8 h-2 bg-white rounded-full border border-black/40 shadow-md cursor-ns-resize pointer-events-auto hover:scale-110 transition z-50"
                  title="Crop Top"
                />
                <div
                  onPointerDown={(e) => startCropHandleDrag(e, "bottom")}
                  className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 w-8 h-2 bg-white rounded-full border border-black/40 shadow-md cursor-ns-resize pointer-events-auto hover:scale-110 transition z-50"
                  title="Crop Bottom"
                />
                <div
                  onPointerDown={(e) => startCropHandleDrag(e, "left")}
                  className="absolute top-1/2 -left-1.5 -translate-y-1/2 w-2 h-8 bg-white rounded-full border border-black/40 shadow-md cursor-ew-resize pointer-events-auto hover:scale-110 transition z-50"
                  title="Crop Left"
                />
                <div
                  onPointerDown={(e) => startCropHandleDrag(e, "right")}
                  className="absolute top-1/2 -right-1.5 -translate-y-1/2 w-2 h-8 bg-white rounded-full border border-black/40 shadow-md cursor-ew-resize pointer-events-auto hover:scale-110 transition z-50"
                  title="Crop Right"
                />
              </div>
            </div>
          )}

          {/* Creative Canvas Overlay removed */}

          {/* Live Drag & Drop Placement Preview Box (When no active Stage clip exists) */}
          {(!activeStageClip || !activeStageClip.stageSlots || activeStageClip.stageSlots.length === 0) &&
            hoverDropCoords && !isPlaying && !isFullscreen && (() => {
              const previewRect = computeDroppedObjectRect(hoverDropCoords);
              return (
                <div
                  style={{
                    left: `${previewRect.x}%`,
                    top: `${previewRect.y}%`,
                    width: `${previewRect.width}%`,
                    height: `${previewRect.height}%`,
                    zIndex: 9999,
                  }}
                  className="absolute pointer-events-none border-2 border-dashed border-cyan-400 bg-cyan-500/10 rounded flex flex-col items-center justify-center text-center p-2 backdrop-blur-[1px] transition-all duration-75 shadow-[0_0_20px_rgba(6,182,212,0.3)]"
                >
                  <div className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-[#101116]/95 border border-cyan-500/40 text-[9px] font-mono text-cyan-200 shadow">
                    <span className="font-semibold">Drop to Place</span>
                    <span className="text-zinc-500">•</span>
                    <span>{Math.round(previewRect.x)}%, {Math.round(previewRect.y)}%</span>
                  </div>
                </div>
              );
            })()}

          {!isCircleFrameActive &&
            annotatedRegions
              .filter((r) => Math.abs(r.timeSec - effectiveTime) < 0.08)
              .map((r, i) => (
                <div
                  key={`annotated_${i}_${r.xPct}_${r.yPct}`}
                  className="pointer-events-none absolute z-[41] border-2 border-amber-400/85 bg-amber-400/15 rounded-xs"
                  style={{
                    left: `${r.xPct}%`,
                    top: `${r.yPct}%`,
                    width: `${r.wPct}%`,
                    height: `${r.hPct}%`,
                  }}
                >
                  <span className="absolute -top-5 left-0 px-1.5 py-0.5 rounded bg-zinc-950/90 border border-amber-400/40 text-[9.5px] font-mono text-amber-200 tabular-nums whitespace-nowrap">
                    {r.wPct}%×{r.hPct}%
                  </span>
                </div>
              ))}

          {isCircleFrameActive && (
            <div
              className="absolute inset-0 z-[9999] cursor-crosshair select-none bg-black/15 touch-none"
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                const rect = e.currentTarget.getBoundingClientRect();
                if (rect.width <= 0 || rect.height <= 0) return;
                const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
                e.currentTarget.setPointerCapture(e.pointerId);
                setDrawPoints([{ x, y }]);
              }}
              onPointerMove={(e) => {
                if (!drawPoints) return;
                const rect = e.currentTarget.getBoundingClientRect();
                if (rect.width <= 0 || rect.height <= 0) return;
                const curX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                const curY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
                setDrawPoints((prev) => {
                  if (!prev || prev.length === 0) return [{ x: curX, y: curY }];
                  const last = prev[prev.length - 1];
                  if (Math.hypot(curX - last.x, curY - last.y) < 0.004) return prev;
                  return [...prev, { x: curX, y: curY }];
                });
              }}
              onPointerUp={(e) => {
                if (!drawPoints || drawPoints.length === 0) return;
                e.stopPropagation();
                try {
                  e.currentTarget.releasePointerCapture(e.pointerId);
                } catch {}
                const rect = e.currentTarget.getBoundingClientRect();
                const curX = rect.width > 0 ? Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)) : drawPoints[drawPoints.length - 1].x;
                const curY = rect.height > 0 ? Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)) : drawPoints[drawPoints.length - 1].y;
                const allPts = [...drawPoints, { x: curX, y: curY }];

                let minX = 1;
                let minY = 1;
                let maxX = 0;
                let maxY = 0;
                for (const pt of allPts) {
                  if (pt.x < minX) minX = pt.x;
                  if (pt.y < minY) minY = pt.y;
                  if (pt.x > maxX) maxX = pt.x;
                  if (pt.y > maxY) maxY = pt.y;
                }
                const rawW = maxX - minX;
                const rawH = maxY - minY;
                const isClick = rawW < 0.015 && rawH < 0.015;
                const wPct = isClick ? 14 : Math.round(rawW * 1000) / 10;
                const hPct = isClick ? 14 : Math.round(rawH * 1000) / 10;
                const xPct = isClick
                  ? Math.max(0, Math.min(100 - wPct, Math.round((curX * 100 - wPct / 2) * 10) / 10))
                  : Math.round(minX * 1000) / 10;
                const yPct = isClick
                  ? Math.max(0, Math.min(100 - hPct, Math.round((curY * 100 - hPct / 2) * 10) / 10))
                  : Math.round(minY * 1000) / 10;

                const frameImageDataUrl = captureStageCompositeDataUrl(canvasStageRef.current, {
                  fallbackVideo: videoRef?.current,
                  draw:
                    allPts.length > 1
                      ? { points: allPts }
                      : { rectPct: { xPct, yPct, wPct, hPct } },
                });

                setDrawPoints(null);
                onCircleFrameRegion?.({
                  xPct,
                  yPct,
                  wPct,
                  hPct,
                  timeSec: currentTime,
                  frameImageDataUrl,
                });
              }}
              onPointerCancel={() => {
                setDrawPoints(null);
              }}
            >
              <div className="pointer-events-none absolute top-2.5 left-1/2 -translate-x-1/2 rounded-full border border-amber-400/40 bg-zinc-950/85 px-3 py-1 text-[11px] font-medium text-amber-200 shadow-lg backdrop-blur-sm">
                Draw freely on the frame to mark an area for AI
              </div>
              {drawPoints && drawPoints.length > 0 && (
                <svg
                  className="pointer-events-none absolute inset-0 h-full w-full"
                  viewBox="0 0 100 100"
                  preserveAspectRatio="none"
                >
                  <path
                    d={drawPoints
                      .map((pt, i) => `${i === 0 ? "M" : "L"} ${(pt.x * 100).toFixed(2)} ${(pt.y * 100).toFixed(2)}`)
                      .join(" ")}
                    fill="rgba(251, 191, 36, 0.14)"
                    stroke="#fbbf24"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    vectorEffect="non-scaling-stroke"
                  />
                </svg>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Floating Bottom Action Bar: On-Canvas Crop Toolbar (Image 1) OR Transport Bar */}
      {isCropping ? (
        <div className="bg-[#12141c]/95 backdrop-blur-md border border-[#2b2e40] px-4 py-2 rounded-full flex items-center gap-3 text-slate-300 shadow-2xl shrink-0 z-50">
          {/* Cancel Button */}
          <button
            type="button"
            onClick={handleCancelCrop}
            className="flex items-center gap-1.5 text-xs text-slate-300 hover:text-white transition cursor-pointer"
            title="Cancel Crop (Esc)"
          >
            <X className="w-3.5 h-3.5" />
            <span>Cancel</span>
            <span className="text-[10px] text-slate-500 font-mono">Esc</span>
          </button>

          <div className="w-[1px] h-4 bg-white/15" />

          {/* Ratio Dropdown */}
          <div ref={cropRatioMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setIsCropRatioOpen((v) => !v)}
              className="flex items-center gap-1.5 text-xs text-slate-200 hover:text-white transition cursor-pointer"
              title="Aspect Ratio Preset"
            >
              <Crop className="w-3.5 h-3.5 text-slate-400" />
              <span className="font-medium">{cropPreset}</span>
              <ChevronDown className="w-3 h-3 text-slate-400" />
            </button>

            {isCropRatioOpen && (
              <div className="absolute bottom-full left-0 mb-2 w-32 rounded-xl bg-[#141624] border border-[#2b2e42] shadow-2xl py-1 z-50 divide-y divide-[#1e2232]">
                {["Free", "Original", "16:9", "9:16", "4:3", "1:1", "21:9"].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => handleApplyRatioPreset(preset)}
                    className={`w-full px-3 py-1.5 text-left text-xs transition cursor-pointer ${
                      cropPreset === preset
                        ? "text-indigo-400 font-bold bg-white/[0.04]"
                        : "text-slate-300 hover:bg-white/[0.08] hover:text-white"
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="w-[1px] h-4 bg-white/15" />

          {/* Live Dimension Readout */}
          <span className="text-xs font-mono text-slate-400">
            {Math.max(10, Math.round(((100 - draftCrop.left - draftCrop.right) / 100) * 1920))} ×{" "}
            {Math.max(10, Math.round(((100 - draftCrop.top - draftCrop.bottom) / 100) * 1080))}
          </span>

          {/* Apply Button */}
          <button
            type="button"
            onClick={handleApplyCrop}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white text-black font-semibold text-xs hover:bg-slate-200 shadow-sm active:scale-95 transition cursor-pointer"
            title="Apply Crop (Enter)"
          >
            <Check className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>Apply</span>
            <span className="text-[10px] opacity-60 font-mono">↵</span>
          </button>
        </div>
      ) : isFullscreen ? (
        /* Floating Dedicated Full View Cinema Toolbar (auto-hides on mouse inactivity) */
        <div
          onMouseEnter={() => setIsHoveringControls(true)}
          onMouseLeave={() => setIsHoveringControls(false)}
          className={`fixed bottom-8 left-1/2 -translate-x-1/2 z-[10000] flex flex-col items-center gap-2 px-4 py-2.5 rounded-2xl bg-[#101116]/90 backdrop-blur-xl border border-[#24252d] shadow-2xl transition-all duration-300 w-[min(560px,calc(100vw-2rem))] ${
            showControls ? "opacity-100 translate-y-0 pointer-events-auto" : "opacity-0 translate-y-4 pointer-events-none"
          }`}
        >
          {/* Scrubbable Fullscreen Timebar */}
          <div className="w-full flex items-center gap-2.5">
            <span className="text-[10px] font-mono text-zinc-400 tabular-nums w-12 text-right shrink-0">
              {formatTimecode(effectiveTime)}
            </span>
            <div
              role="slider"
              tabIndex={0}
              aria-label="Preview playback time"
              aria-valuemin={0}
              aria-valuemax={Math.max(0, totalDuration)}
              aria-valuenow={Math.min(effectiveTime, totalDuration)}
              onPointerDown={(e) => {
                e.stopPropagation();
                const bar = e.currentTarget;
                const seekToClientX = (clientX: number) => {
                  const rect = bar.getBoundingClientRect();
                  if (rect.width <= 0) return;
                  const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
                  setCurrentTime(Number((ratio * Math.max(0.01, totalDuration)).toFixed(3)));
                };
                bar.setPointerCapture?.(e.pointerId);
                seekToClientX(e.clientX);
                const onMove = (ev: PointerEvent) => seekToClientX(ev.clientX);
                const onUp = () => {
                  bar.releasePointerCapture?.(e.pointerId);
                  window.removeEventListener("pointermove", onMove);
                  window.removeEventListener("pointerup", onUp);
                  window.removeEventListener("pointercancel", onUp);
                };
                window.addEventListener("pointermove", onMove);
                window.addEventListener("pointerup", onUp);
                window.addEventListener("pointercancel", onUp);
              }}
              className="group relative flex-1 h-4 flex items-center cursor-pointer select-none"
            >
              <div className="w-full h-1 rounded-full bg-[#24252d] overflow-hidden">
                <div
                  className="h-full bg-zinc-100 rounded-full"
                  style={{
                    width: `${Math.max(0, Math.min(100, (effectiveTime / Math.max(0.01, totalDuration)) * 100))}%`,
                  }}
                />
              </div>
              <div
                className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full bg-white shadow-md opacity-0 group-hover:opacity-100 transition-opacity"
                style={{
                  left: `${Math.max(0, Math.min(100, (effectiveTime / Math.max(0.01, totalDuration)) * 100))}%`,
                }}
              />
            </div>
            <span className="text-[10px] font-mono text-zinc-500 tabular-nums w-12 shrink-0">
              {formatTimecode(totalDuration)}
            </span>
          </div>

          <div className="flex items-center gap-3.5">
          {/* Return to start */}
          <button
            type="button"
            onClick={() => setCurrentTime(0)}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.08] transition cursor-pointer"
            title="Return to Start (Home)"
          >
            <RotateCcw className="w-4 h-4" />
          </button>

          {/* Previous frame */}
          <button
            type="button"
            onClick={() => stepFrames(-1)}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.08] transition cursor-pointer"
            title="Previous Frame (Left Arrow)"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          {/* Play / Pause button */}
          <button
            type="button"
            onClick={() => setIsPlaying((p) => !p)}
            className="w-9 h-9 rounded-full bg-white text-black flex items-center justify-center hover:bg-zinc-200 active:scale-95 transition shadow-lg cursor-pointer"
            title="Play / Pause (Space)"
          >
            {isPlaying ? (
              <Pause className="w-4 h-4 fill-current" />
            ) : (
              <Play className="w-4 h-4 fill-current ml-0.5" />
            )}
          </button>

          {/* Next frame */}
          <button
            type="button"
            onClick={() => stepFrames(1)}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.08] transition cursor-pointer"
            title="Next Frame (Right Arrow)"
          >
            <ChevronRight className="w-4 h-4" />
          </button>

          <div className="w-px h-4 bg-[#24252d]" />

          {/* Timecode */}
          <div className="flex items-center gap-1 font-mono text-xs text-zinc-300 px-1">
            <span className="text-amber-400 font-semibold">{formatTimecode(effectiveTime)}</span>
            <span className="text-zinc-600">/</span>
            <span className="text-zinc-500 text-[11px]">{formatTimecode(totalDuration)}</span>
          </div>

          <div className="w-px h-4 bg-[#24252d]" />

          {/* Volume / Mute */}
          <button
            type="button"
            onClick={() => setIsMuted((m) => !m)}
            className={`p-1.5 rounded-lg transition cursor-pointer ${
              isMuted ? "text-rose-400 bg-rose-500/10" : "text-zinc-400 hover:text-white hover:bg-white/[0.08]"
            }`}
            title={isMuted ? "Unmute" : "Mute"}
          >
            {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>

          {/* Aspect ratio */}
          <span className="px-1.5 py-0.5 rounded bg-[#16171d] border border-[#24252d] text-[10px] font-mono text-zinc-400">
            {aspectRatio}
          </span>

          <div className="w-px h-4 bg-[#24252d]" />

          {/* Exit Full View */}
          <button
            type="button"
            onClick={toggleFullscreen}
            className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-zinc-300 hover:text-white transition text-xs font-medium cursor-pointer"
            title="Exit Full View (Esc / F)"
          >
            <Minimize className="w-3.5 h-3.5" />
            <span>Exit</span>
          </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col items-center gap-2 shrink-0 z-40 max-w-full">
          {(() => {
            const activeSelectedTextClip =
              !isPlaying && selectedClipId && onUpdateTextOverlay
                ? clips.find(
                    (c) =>
                      c.id === selectedClipId &&
                      (c.type === "text" || Boolean(c.textOverlay?.text)) &&
                      c.textOverlay &&
                      effectiveTime >= c.start &&
                      effectiveTime <= c.start + c.duration
                  )
                : null;

            if (!activeSelectedTextClip?.textOverlay || !onUpdateTextOverlay) return null;
            const updateOverlay = onUpdateTextOverlay;
            const overlay = activeSelectedTextClip.textOverlay;
            const clipId = activeSelectedTextClip.id;
            const currentFontFamily = overlay.fontFamily || EDITOR_FONT_FAMILIES[0].family;
            const matchedFont =
              EDITOR_FONT_FAMILIES.find((f) =>
                currentFontFamily.toLowerCase().includes(f.name.toLowerCase())
              ) ?? EDITOR_FONT_FAMILIES[0];
            const isBold = (overlay.fontWeight ?? 700) >= 700;
            const isItalic = Boolean(overlay.italic);
            const currentAlign = overlay.textAlign ?? "center";
            const currentColor = overlay.color || "#FFFFFF";
            const currentOpacity = overlay.opacity ?? 1;
            const currentLineHeight = overlay.lineHeight ?? 1.15;
            const currentLetterSpacing = overlay.letterSpacing ?? 0;
            const currentOutlineWidth = overlay.outlineWidth ?? 0;
            const currentOutlineColor = overlay.outlineColor || "#000000";
            const currentBgRadius = overlay.backgroundRadius ?? 6;
            const currentBlendMode = overlay.blendMode || "normal";
            const shadowColor = overlay.shadowColor || "rgba(0,0,0,0.85)";
            const shadowBlur = overlay.shadowBlur ?? 12;
            const shadowOffsetX = overlay.shadowOffsetX ?? 0;
            const shadowOffsetY = overlay.shadowOffsetY ?? 2;

            const ActiveAlignIcon =
              currentAlign === "left"
                ? AlignLeft
                : currentAlign === "right"
                ? AlignRight
                : AlignCenter;


            return (
              <TooltipProvider delay={200}>
              <div
                onClick={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
                className="bg-[#14151a]/95 backdrop-blur-md border border-[#24252d] px-2.5 py-1.5 rounded-full flex items-center gap-1.5 text-zinc-200 shadow-2xl max-w-[calc(100%-12px)] flex-nowrap whitespace-nowrap"
              >
                <Popover>
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <PopoverTrigger
                          type="button"
                          className="h-7 w-7 rounded-full flex items-center justify-center text-slate-300 hover:text-white hover:bg-white/[0.08] transition cursor-pointer shrink-0"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </PopoverTrigger>
                      }
                    />
                    <TooltipContent side="top">Edit text</TooltipContent>
                  </Tooltip>
                  <PopoverContent side="top" sideOffset={10} className="w-64 bg-[#141624] border-[#2b2e42] text-zinc-200 p-2.5 space-y-1.5">
                    <span className="text-[11px] font-medium text-zinc-400 block">Edit Text</span>
                    <textarea
                      autoFocus
                      rows={2}
                      value={overlay.text}
                      onChange={(e) => updateOverlay(clipId, { text: e.target.value })}
                      onKeyDown={(e) => e.stopPropagation()}
                      className="w-full rounded-lg bg-[#0b0c10] border border-white/10 px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-sky-400 resize-none"
                    />
                  </PopoverContent>
                </Popover>

                <div className="w-[1px] h-4 bg-white/15 shrink-0" />

                <Select
                  value={matchedFont.family}
                  onValueChange={(val) => {
                    if (!val) return;
                    updateOverlay(clipId, { fontFamily: val });
                  }}
                >
                  <SelectTrigger
                    size="sm"
                    className="w-[122px] h-7 bg-white/[0.05] border-white/10 text-xs text-slate-200 rounded-full px-2.5"
                  >
                    <SelectValue>{matchedFont.name}</SelectValue>
                  </SelectTrigger>
                  <SelectContent className="bg-[#141624] border-[#2b2e42] text-zinc-200">
                    {EDITOR_FONT_FAMILIES.map((f) => (
                      <SelectItem key={f.id} value={f.family} style={{ fontFamily: f.family }}>
                        {f.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <div className="w-14 shrink-0">
                  <StepperPill
                    prefix=""
                    value={overlay.fontSize ?? 48}
                    unit=""
                    min={12}
                    max={160}
                    step={2}
                    className="!h-7 rounded-full"
                    onChange={(val) => updateOverlay(clipId, { fontSize: val })}
                  />
                </div>

                <div className="w-[1px] h-4 bg-white/15 shrink-0" />

                <Tooltip>
                  <TooltipTrigger
                    render={
                      <button
                        type="button"
                        onClick={() => updateOverlay(clipId, { fontWeight: isBold ? 400 : 700 })}
                        className={`h-6 w-6 rounded-full text-[11px] font-bold flex items-center justify-center transition cursor-pointer shrink-0 ${
                          isBold ? "bg-white text-black shadow-xs" : "text-slate-300 hover:bg-white/[0.08]"
                        }`}
                      >
                        B
                      </button>
                    }
                  />
                  <TooltipContent side="top">Bold</TooltipContent>
                </Tooltip>

                <Tooltip>
                  <TooltipTrigger
                    render={
                      <button
                        type="button"
                        onClick={() => updateOverlay(clipId, { italic: !isItalic })}
                        className={`h-6 w-6 rounded-full text-[11px] italic font-serif flex items-center justify-center transition cursor-pointer shrink-0 ${
                          isItalic ? "bg-white text-black shadow-xs" : "text-slate-300 hover:bg-white/[0.08]"
                        }`}
                      >
                        I
                      </button>
                    }
                  />
                  <TooltipContent side="top">Italic</TooltipContent>
                </Tooltip>

                <Popover>
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <PopoverTrigger
                          type="button"
                          className="h-6 w-6 rounded-full flex items-center justify-center text-slate-300 hover:bg-white/[0.08] transition cursor-pointer shrink-0"
                        >
                          <ActiveAlignIcon className="w-3.5 h-3.5" />
                        </PopoverTrigger>
                      }
                    />
                    <TooltipContent side="top">Alignment</TooltipContent>
                  </Tooltip>
                  <PopoverContent side="top" sideOffset={10} className="w-auto bg-[#141624] border-[#2b2e42] p-1.5">
                    <ToggleGroup
                      value={[currentAlign]}
                      onValueChange={(vals) => {
                        const next = vals[0] as "left" | "center" | "right" | undefined;
                        if (next) updateOverlay(clipId, { textAlign: next });
                      }}
                      size="sm"
                      spacing={1}
                    >
                      <ToggleGroupItem value="left" aria-label="Align left" className="h-7 w-7 cursor-pointer">
                        <AlignLeft className="w-3.5 h-3.5" />
                      </ToggleGroupItem>
                      <ToggleGroupItem value="center" aria-label="Align center" className="h-7 w-7 cursor-pointer">
                        <AlignCenter className="w-3.5 h-3.5" />
                      </ToggleGroupItem>
                      <ToggleGroupItem value="right" aria-label="Align right" className="h-7 w-7 cursor-pointer">
                        <AlignRight className="w-3.5 h-3.5" />
                      </ToggleGroupItem>
                    </ToggleGroup>
                  </PopoverContent>
                </Popover>

                <div className="w-[1px] h-4 bg-white/15 shrink-0" />

                <Popover>
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <PopoverTrigger
                          type="button"
                          className="h-6 w-6 rounded-full flex items-center justify-center text-slate-300 hover:bg-white/[0.08] transition cursor-pointer shrink-0"
                        >
                          <MoveVertical className="w-3.5 h-3.5" />
                        </PopoverTrigger>
                      }
                    />
                    <TooltipContent side="top">Spacing</TooltipContent>
                  </Tooltip>
                  <PopoverContent side="top" sideOffset={10} className="w-56 bg-[#141624] border-[#2b2e42] text-zinc-200 p-2.5 space-y-2.5">
                    <SliderRow
                      label="Line height"
                      value={Number(currentLineHeight.toFixed(2))}
                      min={0.8}
                      max={2.5}
                      step={0.05}
                      defaultValue={1.15}
                      labelWidth="w-20"
                      onChange={(val) => updateOverlay(clipId, { lineHeight: val })}
                    />
                    <SliderRow
                      label="Letter spacing"
                      value={Number((currentLetterSpacing * 10).toFixed(1))}
                      min={-1}
                      max={5}
                      step={0.1}
                      unit="px"
                      defaultValue={0}
                      labelWidth="w-20"
                      onChange={(val) =>
                        updateOverlay(clipId, {
                          letterSpacing: Number((val / 10).toFixed(3)),
                        })
                      }
                    />
                  </PopoverContent>
                </Popover>

                <Popover>
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <PopoverTrigger
                          type="button"
                          className="h-6 w-6 rounded-full flex flex-col items-center justify-center gap-0.5 text-slate-200 hover:bg-white/[0.08] transition cursor-pointer shrink-0"
                        >
                          <span className="text-[11px] font-semibold leading-none">A</span>
                          <span
                            className="w-3.5 h-0.5 rounded-full"
                            style={{ backgroundColor: currentColor }}
                          />
                        </PopoverTrigger>
                      }
                    />
                    <TooltipContent side="top">Color &amp; background</TooltipContent>
                  </Tooltip>
                  <PopoverContent side="top" sideOffset={10} className="w-60 bg-[#121318] border-white/[0.08] text-zinc-200 p-2.5 shadow-2xl">
                    <Tabs defaultValue="fill" className="w-full gap-2">
                      <TabsList className="w-full grid grid-cols-3 h-7 bg-[#0b0c10] p-0.5 rounded-lg border border-white/[0.06]">
                        <TabsTrigger value="fill" className="text-[11px] h-6 rounded-md text-zinc-400 data-active:bg-white/[0.12] data-active:text-white">Fill</TabsTrigger>
                        <TabsTrigger value="outline" className="text-[11px] h-6 rounded-md text-zinc-400 data-active:bg-white/[0.12] data-active:text-white">Outline</TabsTrigger>
                        <TabsTrigger value="bg" className="text-[11px] h-6 rounded-md text-zinc-400 data-active:bg-white/[0.12] data-active:text-white">Background</TabsTrigger>
                      </TabsList>

                      <TabsContent value="fill" className="pt-1">
                        <StudioColorPicker
                          value={currentColor}
                          onChange={(hex) => updateOverlay(clipId, { color: hex })}
                        />
                      </TabsContent>

                      <TabsContent value="outline" className="space-y-2.5 pt-1">
                        <StudioColorPicker
                          compact
                          value={currentOutlineColor}
                          onChange={(hex) => updateOverlay(clipId, { outlineColor: hex })}
                          onClear={() => updateOverlay(clipId, { outlineWidth: 0 })}
                        />
                        <SliderRow
                          label="Width"
                          value={currentOutlineWidth}
                          min={0}
                          max={6}
                          step={0.5}
                          unit="px"
                          defaultValue={0}
                          labelWidth="w-12"
                          onChange={(val) => updateOverlay(clipId, { outlineWidth: val })}
                        />
                      </TabsContent>

                      <TabsContent value="bg" className="space-y-2.5 pt-1">
                        <StudioColorPicker
                          compact
                          value={overlay.backgroundColor || "#000000"}
                          onChange={(hex) => updateOverlay(clipId, { backgroundColor: hex })}
                          onClear={
                            overlay.backgroundColor
                              ? () => updateOverlay(clipId, { backgroundColor: undefined })
                              : undefined
                          }
                        />
                        <SliderRow
                          label="Radius"
                          value={currentBgRadius}
                          min={0}
                          max={24}
                          step={2}
                          unit="px"
                          defaultValue={6}
                          labelWidth="w-12"
                          onChange={(val) => updateOverlay(clipId, { backgroundRadius: val })}
                        />
                      </TabsContent>
                    </Tabs>
                  </PopoverContent>
                </Popover>

                <Popover>
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <PopoverTrigger
                          type="button"
                          className="h-6 w-6 rounded-full flex items-center justify-center text-slate-300 hover:bg-white/[0.08] transition cursor-pointer shrink-0"
                        >
                          <Contrast className="w-3.5 h-3.5" />
                        </PopoverTrigger>
                      }
                    />
                    <TooltipContent side="top">Shadow</TooltipContent>
                  </Tooltip>
                  <PopoverContent side="top" sideOffset={10} className="w-56 bg-[#141624] border-[#2b2e42] text-zinc-200 p-2.5 space-y-2.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-medium text-zinc-300">Shadow</span>
                      <input
                        type="color"
                        value={shadowColor.startsWith("#") ? shadowColor : "#000000"}
                        onChange={(e) =>
                          updateOverlay(clipId, { shadowColor: e.target.value })
                        }
                        className="w-5 h-4 rounded bg-transparent border-0 cursor-pointer"
                      />
                    </div>
                    <SliderRow
                      label="Blur"
                      value={shadowBlur}
                      min={0}
                      max={32}
                      step={1}
                      unit="px"
                      defaultValue={12}
                      labelWidth="w-12"
                      onChange={(val) => updateOverlay(clipId, { shadowBlur: val })}
                    />
                    <SliderRow
                      label="Offset X"
                      value={shadowOffsetX}
                      min={-20}
                      max={20}
                      step={1}
                      unit="px"
                      defaultValue={0}
                      labelWidth="w-12"
                      onChange={(val) => updateOverlay(clipId, { shadowOffsetX: val })}
                    />
                    <SliderRow
                      label="Offset Y"
                      value={shadowOffsetY}
                      min={-20}
                      max={20}
                      step={1}
                      unit="px"
                      defaultValue={2}
                      labelWidth="w-12"
                      onChange={(val) => updateOverlay(clipId, { shadowOffsetY: val })}
                    />
                  </PopoverContent>
                </Popover>

                <Popover>
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <PopoverTrigger
                          type="button"
                          className="h-6 w-6 rounded-full flex items-center justify-center text-slate-300 hover:bg-white/[0.08] transition cursor-pointer shrink-0"
                        >
                          <Droplet className="w-3.5 h-3.5" />
                        </PopoverTrigger>
                      }
                    />
                    <TooltipContent side="top">Opacity &amp; blend</TooltipContent>
                  </Tooltip>
                  <PopoverContent side="top" sideOffset={10} className="w-56 bg-[#141624] border-[#2b2e42] text-zinc-200 p-2.5 space-y-2.5">
                    <SliderRow
                      label="Opacity"
                      value={Math.round(currentOpacity * 100)}
                      min={0}
                      max={100}
                      step={5}
                      unit="%"
                      defaultValue={100}
                      labelWidth="w-12"
                      onChange={(val) =>
                        updateOverlay(clipId, {
                          opacity: Math.max(0, Math.min(1, val / 100)),
                        })
                      }
                    />
                    <div className="space-y-1 pt-2 border-t border-white/10">
                      <span className="text-[11px] font-medium text-zinc-300">Blend Mode</span>
                      <div className="grid grid-cols-3 gap-1">
                        {[
                          { id: "normal", label: "Normal" },
                          { id: "screen", label: "Screen" },
                          { id: "multiply", label: "Multiply" },
                          { id: "overlay", label: "Overlay" },
                          { id: "soft-light", label: "Soft" },
                          { id: "difference", label: "Diff" },
                        ].map((b) => (
                          <button
                            key={b.id}
                            type="button"
                            onClick={() => updateOverlay(clipId, { blendMode: b.id })}
                            className={`px-2 py-1 rounded-md text-[10px] text-left transition cursor-pointer ${
                              currentBlendMode === b.id
                                ? "bg-[#24252d] text-white font-medium"
                                : "text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.05]"
                            }`}
                          >
                            {b.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </PopoverContent>
                </Popover>

                <div className="w-[1px] h-4 bg-white/15 shrink-0" />

                {onApplyTextStyleToAll && (
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <button
                          type="button"
                          onClick={() => onApplyTextStyleToAll(clipId)}
                          className="h-6 w-6 rounded-full flex items-center justify-center text-slate-300 hover:text-white hover:bg-white/[0.08] transition cursor-pointer shrink-0"
                        >
                          <CopyCheck className="w-3.5 h-3.5" />
                        </button>
                      }
                    />
                    <TooltipContent side="top">Apply style to all text</TooltipContent>
                  </Tooltip>
                )}

                {isClipStyleDirty(activeSelectedTextClip, captionStyleId) && (
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <button
                          type="button"
                          onClick={() => {
                            const saved = saveClipStyleAsPreset(activeSelectedTextClip);
                            updateOverlay(clipId, { stylePresetId: saved.id });
                            toast.success(`Saved "${saved.name}" to ${saved.kind === "caption" ? "Caption" : "Text"} Presets`);
                          }}
                          className="h-6 px-2 rounded-full flex items-center gap-1 bg-zinc-100 hover:bg-white text-zinc-950 text-[10px] font-medium transition cursor-pointer shrink-0"
                        >
                          <BookmarkPlus className="w-3 h-3" />
                          <span>Save</span>
                        </button>
                      }
                    />
                    <TooltipContent side="top">Save changed style as preset</TooltipContent>
                  </Tooltip>
                )}
              </div>
              </TooltipProvider>
            );
          })()}

          {/* Floating Bottom Transport Bar (Normal mode) */}
          <div className="bg-[#14151a]/95 backdrop-blur-md border border-[#24252d] px-4 py-1.5 rounded-full flex items-center gap-3.5 text-zinc-200 shadow-xl shrink-0 z-30">
          <button
            onClick={(e) => {
              e.stopPropagation();
              setCurrentTime(0);
            }}
            className="p-1 rounded-full hover:bg-white/[0.08] text-slate-400 hover:text-white transition cursor-pointer"
            title="Return to Start"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={(e) => {
              e.stopPropagation();
              stepFrames(-1);
            }}
            className="p-1 rounded-full hover:bg-white/[0.08] text-slate-400 hover:text-white transition cursor-pointer"
            title="Step 1 Frame Back (Left Arrow)"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>

          {/* Play / Pause Toggle Button */}
          <button
            onClick={(e) => {
              e.stopPropagation();
              setIsPlaying((prev) => !prev);
            }}
            className="w-8 h-8 rounded-full bg-white text-black flex items-center justify-center hover:bg-slate-200 transition active:scale-95 shadow-md cursor-pointer"
            title="Play / Pause (Space)"
          >
            {isPlaying ? (
              <Pause className="w-3.5 h-3.5 fill-current" />
            ) : (
              <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
            )}
          </button>

          <button
            onClick={(e) => {
              e.stopPropagation();
              stepFrames(1);
            }}
            className="p-1 rounded-full hover:bg-white/[0.08] text-slate-400 hover:text-white transition cursor-pointer"
            title="Step 1 Frame Forward (Right Arrow)"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>

          <div className="h-3 w-px bg-[#262a3c]" />

          <button
            onClick={(e) => {
              e.stopPropagation();
              setIsMuted((prev) => !prev);
            }}
            className={`p-1 rounded-full transition cursor-pointer ${
              isMuted ? "text-red-400" : "text-slate-400 hover:text-white hover:bg-white/[0.08]"
            }`}
            title={isMuted ? "Unmute" : "Mute"}
          >
            {isMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
          </button>
        </div>
        </div>
      )}
    </section>
  );
}
