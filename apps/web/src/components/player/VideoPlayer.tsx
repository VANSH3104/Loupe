import { useState, useCallback, useMemo, useRef, useEffect, type RefObject } from "react";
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
} from "lucide-react";
import type { AspectRatio, TimelineClip } from "@/types/editor";
import { defaultClipTransform } from "@/types/editor";
import type { ClipTransform } from "@/types/models";
import { BUILTIN_LUTS } from "@/lib/lut-generator";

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
  onRelinkMedia?: (file: File) => void;
  onRelinkFolder?: (files: FileList | null) => void;
  colorGrade?: any;
  skimmerTime?: number | null;
  onSelectClip?: (id: string | null) => void;
}

function hexToRgb(hex: string) {
  const clean = hex.replace("#", "");
  if (clean.length === 6) {
    const r = parseInt(clean.substring(0, 2), 16) / 255;
    const g = parseInt(clean.substring(2, 4), 16) / 255;
    const b = parseInt(clean.substring(4, 6), 16) / 255;
    return { r, g, b };
  }
  return { r: 1, g: 1, b: 1 };
}

interface CurvePoint {
  x: number;
  y: number;
}

function evaluateCurve(
  points?: CurvePoint[],
  samples: number = 64,
  masterCurve?: CurvePoint[]
): string | undefined {
  const hasPoints = points && points.length >= 2;
  const hasMaster = masterCurve && masterCurve.length >= 2;
  if (!hasPoints && !hasMaster) return undefined;

  const isPtsIdentity = !hasPoints || points!.every((p) => Math.abs(p.x - p.y) < 0.015);
  const isMasterIdentity = !hasMaster || masterCurve!.every((p) => Math.abs(p.x - p.y) < 0.015);
  if (isPtsIdentity && isMasterIdentity) return undefined;

  const evalCurve = (pts: CurvePoint[], t: number) => {
    const sorted = [...pts].sort((a, b) => a.x - b.x);
    if (t <= sorted[0].x) return sorted[0].y;
    if (t >= sorted[sorted.length - 1].x) return sorted[sorted.length - 1].y;
    for (let j = 0; j < sorted.length - 1; j++) {
      const p1 = sorted[j];
      const p2 = sorted[j + 1];
      if (t >= p1.x && t <= p2.x) {
        const span = p2.x - p1.x;
        const localT = span > 0 ? (t - p1.x) / span : 0;
        return p1.y + localT * (p2.y - p1.y);
      }
    }
    return t;
  };

  const values: number[] = [];
  for (let i = 0; i < samples; i++) {
    const t = i / (samples - 1);
    let val = hasMaster ? evalCurve(masterCurve!, t) : t;
    if (hasPoints) {
      val = evalCurve(points!, val);
    }
    values.push(Math.max(0, Math.min(1, Number(val.toFixed(4)))));
  }

  return values.join(" ");
}

function mergeColorGrades(baseCg?: any, adjCg?: any) {
  if (!adjCg || adjCg.enabled === false) return baseCg;
  if (!baseCg || baseCg.enabled === false) return adjCg;

  return {
    ...baseCg,
    presetName: adjCg.presetName || baseCg.presetName,
    exposure: (baseCg.exposure || 0) + (adjCg.exposure || 0),
    brightness: (baseCg.brightness || 0) + (adjCg.brightness || 0),
    contrast: (baseCg.contrast || 0) + (adjCg.contrast || 0),
    highlights: (baseCg.highlights || 0) + (adjCg.highlights || 0),
    shadows: (baseCg.shadows || 0) + (adjCg.shadows || 0),
    temperature: (baseCg.temperature || 0) + (adjCg.temperature || 0),
    tint: (baseCg.tint || 0) + (adjCg.tint || 0),
    saturation: (baseCg.saturation || 0) + (adjCg.saturation || 0),
    vibrance: (baseCg.vibrance || 0) + (adjCg.vibrance || 0),
    gamma: (baseCg.gamma || 1.0) * (adjCg.gamma || 1.0),
    lift: {
      x: (baseCg.lift?.x || 0) + (adjCg.lift?.x || 0),
      y: (baseCg.lift?.y || 0) + (adjCg.lift?.y || 0),
      luma: (baseCg.lift?.luma || 0) + (adjCg.lift?.luma || 0),
    },
    gammaWheel: {
      x: (baseCg.gammaWheel?.x || 0) + (adjCg.gammaWheel?.x || 0),
      y: (baseCg.gammaWheel?.y || 0) + (adjCg.gammaWheel?.y || 0),
      luma: (baseCg.gammaWheel?.luma || 0) + (adjCg.gammaWheel?.luma || 0),
    },
    gain: {
      x: (baseCg.gain?.x || 0) + (adjCg.gain?.x || 0),
      y: (baseCg.gain?.y || 0) + (adjCg.gain?.y || 0),
      luma: (baseCg.gain?.luma || 0) + (adjCg.gain?.luma || 0),
    },
    curves: adjCg.curves || baseCg.curves,
    lutName: adjCg.lutName && adjCg.lutName !== "None" ? adjCg.lutName : baseCg.lutName,
    lutIntensity: adjCg.lutIntensity ?? baseCg.lutIntensity,
    enabled: true,
  };
}

function computeGrading(inputCg?: any, id: string = "default") {
  if (!inputCg || inputCg.enabled === false) {
    return { filterCss: undefined, matrixValues: undefined, filterId: undefined, curveTables: undefined };
  }

  let cg = { ...inputCg };

  // Check if a 3D LUT is active
  if (cg.lutName && cg.lutName !== "None") {
    const norm = (s?: string) => (s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    const target = norm(cg.lutName);
    const matched = BUILTIN_LUTS.find(
      (l) => norm(l.name) === target || norm(l.id) === target || norm(l.grade?.lutName) === target
    );
    if (matched?.grade) {
      const intensity = (cg.lutIntensity ?? 100) / 100;
      cg = {
        ...matched.grade,
        ...cg,
        temperature: (matched.grade.temperature ?? 0) * intensity + (cg.temperature || 0),
        tint: (matched.grade.tint ?? 0) * intensity + (cg.tint || 0),
        contrast: (matched.grade.contrast ?? 0) * intensity + (cg.contrast || 0),
        saturation: (matched.grade.saturation !== undefined && matched.grade.saturation !== 100)
          ? 100 + (matched.grade.saturation - 100) * intensity + (cg.saturation || 0)
          : (cg.saturation ?? 100),
        exposure: (matched.grade.exposure ?? 0) * intensity + (cg.exposure || 0),
        liftColor: cg.liftColor || matched.grade.liftColor,
        gainColor: cg.gainColor || matched.grade.gainColor,
        lift: cg.lift || (matched.grade as any).lift,
        gamma: cg.gamma || (matched.grade as any).gamma,
        gain: cg.gain || (matched.grade as any).gain,
      };
    }
  }

  const temp = cg.temperature || 0;
  const tint = cg.tint || 0;
  const exposure = cg.exposure || 0;
  const contrast = (cg.contrast || 0) + 100;
  const vibrance = cg.vibrance || 0;

  let satPercent = 100;
  if (cg.saturation !== undefined) {
    if (cg.saturation > 100) {
      satPercent = cg.saturation;
    } else if (cg.saturation >= -100 && cg.saturation <= 100 && cg.saturation !== 100) {
      satPercent = 100 + cg.saturation;
    } else {
      satPercent = cg.saturation;
    }
  }
  const saturation = Math.max(0, Math.min(300, satPercent + vibrance * 0.4));

  // Curves (master RGB compounded with individual channel curves)
  const masterPoints = cg.curves?.rgb;
  const rTable = evaluateCurve(cg.curves?.r, 64, masterPoints);
  const gTable = evaluateCurve(cg.curves?.g, 64, masterPoints);
  const bTable = evaluateCurve(cg.curves?.b, 64, masterPoints);
  const hasCurves = !!(rTable || gTable || bTable);

  const isLiftNeutral =
    !cg.lift ||
    (typeof cg.lift === "object" && (cg.lift.x || 0) === 0 && (cg.lift.y || 0) === 0 && (cg.lift.luma || 0) === 0 && !cg.liftColor);
  const isGammaNeutral =
    !cg.gamma ||
    (typeof cg.gamma === "object" && (cg.gamma.x || 0) === 0 && (cg.gamma.y || 0) === 0 && (cg.gamma.luma || 0) === 0 && !cg.gammaColor);
  const isGainNeutral =
    !cg.gain ||
    (typeof cg.gain === "object" && (cg.gain.x || 0) === 0 && (cg.gain.y || 0) === 0 && (cg.gain.luma || 0) === 0 && !cg.gainColor);

  const isNeutral =
    temp === 0 &&
    tint === 0 &&
    exposure === 0 &&
    (cg.contrast || 0) === 0 &&
    (cg.saturation || 0) === 0 &&
    vibrance === 0 &&
    (cg.highlights || 0) === 0 &&
    (cg.shadows || 0) === 0 &&
    (cg.whites || 0) === 0 &&
    (cg.blacks || 0) === 0 &&
    isLiftNeutral &&
    isGammaNeutral &&
    isGainNeutral &&
    (!cg.lutName || cg.lutName === "None") &&
    !hasCurves;

  if (isNeutral) {
    return { filterCss: undefined, matrixValues: undefined, filterId: undefined, curveTables: undefined };
  }

  // Lift (shadows chromaticity tint + luma offset)
  let rOffset = 0;
  let gOffset = 0;
  let bOffset = 0;

  if (cg.lift && typeof cg.lift === "object") {
    const lx = cg.lift.x || 0;
    const ly = cg.lift.y || 0;
    const luma = (cg.lift.luma || 0) * 0.25;
    rOffset += (lx * 0.20 + ly * 0.10) + luma;
    gOffset += (-lx * 0.10 + ly * 0.20) + luma;
    bOffset += (-lx * 0.10 - ly * 0.20) + luma;
  } else if (cg.liftColor) {
    const lift = hexToRgb(cg.liftColor);
    rOffset += ((lift.r * 255) / 255) * 0.18 + (cg.liftLuma || 0) * 0.002;
    gOffset += ((lift.g * 255) / 255) * 0.18 + (cg.liftLuma || 0) * 0.002;
    bOffset += ((lift.b * 255) / 255) * 0.18 + (cg.liftLuma || 0) * 0.002;
  }

  // Shadows and Blacks tone offsets
  const shadowAdjust = ((cg.shadows || 0) / 100) * 0.15;
  const blacksAdjust = ((cg.blacks || 0) / 100) * 0.12;
  rOffset += shadowAdjust + blacksAdjust;
  gOffset += shadowAdjust + blacksAdjust;
  bOffset += shadowAdjust + blacksAdjust;

  // Gain (highlights chromaticity tint + luma multiplier)
  let rMult = 1.0;
  let gMult = 1.0;
  let bMult = 1.0;

  if (cg.gain && typeof cg.gain === "object") {
    const gx = cg.gain.x || 0;
    const gy = cg.gain.y || 0;
    const luma = (cg.gain.luma || 0) * 0.30;
    rMult += (gx * 0.30 + gy * 0.15) + luma;
    gMult += (-gx * 0.15 + gy * 0.30) + luma;
    bMult += (-gx * 0.15 - gy * 0.30) + luma;
  } else if (cg.gainColor) {
    const gain = hexToRgb(cg.gainColor);
    rMult += (gain.r - 0.5) * 0.5 + (cg.gainLuma || 0) * 0.002;
    gMult += (gain.g - 0.5) * 0.5 + (cg.gainLuma || 0) * 0.002;
    bMult += (gain.b - 0.5) * 0.5 + (cg.gainLuma || 0) * 0.002;
  }

  // Highlights and Whites tone multipliers
  const highlightAdjust = ((cg.highlights || 0) / 100) * 0.20;
  const whitesAdjust = ((cg.whites || 0) / 100) * 0.15;
  rMult += highlightAdjust + whitesAdjust;
  gMult += highlightAdjust + whitesAdjust;
  bMult += highlightAdjust + whitesAdjust;

  // Gamma (midtones tint/shift)
  const gammaObj = (cg.gamma && typeof cg.gamma === "object") ? cg.gamma : (cg.gammaWheel && typeof cg.gammaWheel === "object") ? cg.gammaWheel : null;
  if (gammaObj) {
    const mx = gammaObj.x || 0;
    const my = gammaObj.y || 0;
    const luma = (gammaObj.luma || 0) * 0.20;
    const rGamma = (mx * 0.20 + my * 0.10) + luma;
    const gGamma = (-mx * 0.10 + my * 0.20) + luma;
    const bGamma = (-mx * 0.10 - my * 0.20) + luma;
    rMult += rGamma * 0.5;
    gMult += gGamma * 0.5;
    bMult += bGamma * 0.5;
    rOffset += rGamma * 0.5;
    gOffset += gGamma * 0.5;
    bOffset += bGamma * 0.5;
  } else if (typeof cg.gamma === "number" && cg.gamma > 0 && Math.abs(cg.gamma - 1.0) > 0.01) {
    const gammaFactor = Math.pow(1 / cg.gamma, 0.7);
    rMult *= gammaFactor;
    gMult *= gammaFactor;
    bMult *= gammaFactor;
  }

  // Temperature (Kelvin balance: warm orange vs cool blue)
  if (temp > 0) {
    rMult *= 1 + (temp / 100) * 0.25;
    bMult *= Math.max(0.2, 1 - (temp / 100) * 0.25);
  } else if (temp < 0) {
    const absTemp = Math.abs(temp) / 100;
    bMult *= 1 + absTemp * 0.30;
    rMult *= Math.max(0.2, 1 - absTemp * 0.20);
  }

  // Tint (Green vs Magenta)
  if (tint > 0) {
    rMult *= 1 + (tint / 100) * 0.15;
    bMult *= 1 + (tint / 100) * 0.15;
    gMult *= Math.max(0.2, 1 - (tint / 100) * 0.18);
  } else if (tint < 0) {
    const absTint = Math.abs(tint) / 100;
    gMult *= 1 + absTint * 0.25;
    rMult *= Math.max(0.2, 1 - absTint * 0.15);
  }

  const brightness = Math.max(0, 100 + exposure * 25 + (cg.brightness || 0));
  const filterId = `cg_filter_${id.replace(/[^a-zA-Z0-9_-]/g, "_")}`;

  const hasMatrix =
    Math.abs(rMult - 1.0) > 0.005 ||
    Math.abs(gMult - 1.0) > 0.005 ||
    Math.abs(bMult - 1.0) > 0.005 ||
    Math.abs(rOffset) > 0.002 ||
    Math.abs(gOffset) > 0.002 ||
    Math.abs(bOffset) > 0.002;

  const matrixValues = hasMatrix
    ? `${rMult.toFixed(3)} 0 0 0 ${rOffset.toFixed(3)} 0 ${gMult.toFixed(3)} 0 0 ${gOffset.toFixed(3)} 0 0 ${bMult.toFixed(3)} 0 ${bOffset.toFixed(3)} 0 0 0 1 0`
    : undefined;

  const curveTables = hasCurves
    ? {
        r: rTable || "0 1",
        g: gTable || "0 1",
        b: bTable || "0 1",
      }
    : undefined;

  const hasSvgFilter = !!(matrixValues || curveTables);

  const filterCss = hasSvgFilter
    ? `contrast(${contrast}%) saturate(${saturation}%) brightness(${brightness}%) url(#${filterId})`
    : contrast !== 100 || saturation !== 100 || brightness !== 100
    ? `contrast(${contrast}%) saturate(${saturation}%) brightness(${brightness}%)`
    : undefined;

  return { filterCss, matrixValues, filterId: hasSvgFilter ? filterId : undefined, curveTables };
}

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
  aspectRatio,
  transform = { scale: 1, positionX: 0, positionY: 0, rotation: 0, opacity: 1 },
  onUpdateTransform,
  onRecordHistory,
  onDropFiles,
  onRelinkMedia,
  onRelinkFolder,
  colorGrade,
  skimmerTime,
  onSelectClip,
}: VideoPlayerProps) {
  const [isMuted, setIsMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showGrid, setShowGrid] = useState(false);
  const [showSafeAreas, setShowSafeAreas] = useState(false);
  const [failedUrls, setFailedUrls] = useState<Set<string>>(new Set());
  const [isColorSplitCompare, setIsColorSplitCompare] = useState<boolean>(
    () => typeof window !== "undefined" && Boolean((window as any).__COLOR_SPLIT_COMPARE__)
  );
  const relinkInputRef = useRef<HTMLInputElement | null>(null);
  const folderRelinkInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const handleSplitChange = (e: any) => {
      setIsColorSplitCompare(Boolean(e.detail));
    };
    window.addEventListener("color-split-compare-change", handleSplitChange);
    return () => window.removeEventListener("color-split-compare-change", handleSplitChange);
  }, []);

  // When hovering on timeline, effective preview time tracks cursor point by point; otherwise tracks playhead
  const effectiveTime = !isPlaying && skimmerTime !== null && skimmerTime !== undefined ? skimmerTime : currentTime;

  // Multitrack Compositor: Find visual clips active at effectiveTime (ordered base v1 to top overlays)
  const activeVisualClips = useMemo(() => {
    if (!clips || clips.length === 0) return [];
    return clips
      .filter(
        (c) =>
          c.trackId !== "ai1" &&
          c.type !== "audio" &&
          c.type !== "adjustment" &&
          effectiveTime >= c.start - 0.005 &&
          effectiveTime < c.start + c.duration
      )
      .sort((a, b) => {
        const aTrack = parseInt(a.trackId?.replace(/\D/g, "") || "1", 10);
        const bTrack = parseInt(b.trackId?.replace(/\D/g, "") || "1", 10);
        return aTrack - bTrack;
      });
  }, [clips, effectiveTime]);

  // Active Adjustment / Color Grade Layer at effectiveTime (if any)
  const activeAdjustmentClip = useMemo(() => {
    return clips.find(
      (c) =>
        (c.type === "adjustment" || c.name.toLowerCase().includes("color grade")) &&
        effectiveTime >= c.start - 0.005 &&
        effectiveTime < c.start + c.duration
    );
  }, [clips, effectiveTime]);

  // Active Stage Compositor Node (if playhead intersects a stage layout block)
  const activeStageClip = useMemo(() => {
    return clips.find(
      (c) =>
        (c.type === "stage" || (c.stageSlots && c.stageSlots.length > 0)) &&
        effectiveTime >= c.start - 0.005 &&
        effectiveTime < c.start + c.duration
    );
  }, [clips, effectiveTime]);

  // Hardware Playback Rate & Pitch Synchronization for Video Monitor
  useEffect(() => {
    const activeVideoClip = clips.find(
      (c) =>
        c.type === "video" &&
        c.url &&
        effectiveTime >= c.start - 0.005 &&
        effectiveTime < c.start + c.duration
    );
    if (videoRef.current && activeVideoClip) {
      const spd = activeVideoClip.speed && activeVideoClip.speed > 0 ? activeVideoClip.speed : 1.0;
      if (videoRef.current.playbackRate !== spd) {
        videoRef.current.playbackRate = spd;
        videoRef.current.defaultPlaybackRate = spd;
      }
      if ("preservesPitch" in videoRef.current) {
        (videoRef.current as any).preservesPitch = true;
      }
    }
  }, [clips, effectiveTime, videoRef]);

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

  const toggleFullscreen = () => {
    const nextState = !isFullscreen;
    setIsFullscreen(nextState);

    // If running in Tauri desktop environment, also toggle the window fullscreen state
    if (typeof window !== "undefined" && (window as any).__TAURI_INTERNALS__) {
      import("@tauri-apps/api/window")
        .then(({ getCurrentWindow }) => {
          const win = getCurrentWindow();
          win.setFullscreen(nextState).catch(() => {});
        })
        .catch(() => {});
    }

    // Try standard HTML5 Fullscreen API on document
    try {
      if (nextState) {
        if (!document.fullscreenElement) {
          const docEl = document.documentElement as any;
          if (docEl.requestFullscreen) {
            docEl.requestFullscreen().catch(() => {});
          } else if (docEl.webkitRequestFullscreen) {
            docEl.webkitRequestFullscreen();
          }
        }
      } else {
        if (document.fullscreenElement) {
          const doc = document as any;
          if (doc.exitFullscreen) {
            doc.exitFullscreen().catch(() => {});
          } else if (doc.webkitExitFullscreen) {
            doc.webkitExitFullscreen();
          }
        }
      }
    } catch {
      // DOM fallback state (fixed inset-0 z-50) handles fullscreen seamlessly
    }
  };

  // Keyboard shortcut to exit fullscreen on Escape
  useEffect(() => {
    const handleFsKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isFullscreen) {
        toggleFullscreen();
      }
    };
    window.addEventListener("keydown", handleFsKey);
    return () => window.removeEventListener("keydown", handleFsKey);
  }, [isFullscreen]);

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

  const [cropDrag, setCropDrag] = useState<{
    handle: "top-left" | "top-right" | "bottom-left" | "bottom-right" | "top" | "bottom" | "left" | "right";
    startX: number;
    startY: number;
    initialCrop: { top: number; bottom: number; left: number; right: number };
    boxWidth: number;
    boxHeight: number;
  } | null>(null);

  const handleStartCrop = useCallback(
    (clipId?: string) => {
      const targetId = clipId || selectedClipId;
      const targetClip = clips.find((c) => c.id === targetId);
      if (!targetClip || targetClip.type === "audio") return;

      const curCrop = transform?.crop || targetClip.transform?.crop || {
        top: 0,
        bottom: 0,
        left: 0,
        right: 0,
        aspectRatioPreset: "none",
      };
      setDraftCrop({
        top: curCrop.top || 0,
        bottom: curCrop.bottom || 0,
        left: curCrop.left || 0,
        right: curCrop.right || 0,
      });
      const p = curCrop.aspectRatioPreset;
      setCropPreset(p && p !== "none" ? p.toUpperCase() : "Free");
      setIsCropping(true);
    },
    [clips, selectedClipId, transform]
  );

  const handleApplyCrop = useCallback(() => {
    onRecordHistory?.("Apply Crop");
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
  }, [draftCrop, cropPreset, onUpdateTransform, onRecordHistory]);

  const handleCancelCrop = useCallback(() => {
    setIsCropping(false);
  }, []);

  const handleApplyRatioPreset = useCallback((preset: string) => {
    onRecordHistory?.(`Crop Preset: ${preset}`);
    setCropPreset(preset);
    setIsCropRatioOpen(false);

    if (preset === "Free") {
      return;
    }
    if (preset === "Original" || preset === "16:9") {
      setDraftCrop({ top: 0, bottom: 0, left: 0, right: 0 });
    } else if (preset === "4:3") {
      setDraftCrop({ top: 0, bottom: 0, left: 12.5, right: 12.5 });
    } else if (preset === "1:1") {
      setDraftCrop({ top: 0, bottom: 0, left: 21.875, right: 21.875 });
    } else if (preset === "9:16") {
      setDraftCrop({ top: 0, bottom: 0, left: 34.375, right: 34.375 });
    } else if (preset === "21:9") {
      setDraftCrop({ top: 12, bottom: 12, left: 0, right: 0 });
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

        const nextCrop = {
          top: Number(top.toFixed(1)),
          bottom: Number(bottom.toFixed(1)),
          left: Number(left.toFixed(1)),
          right: Number(right.toFixed(1)),
        };

        onUpdateTransform?.({
          crop: {
            ...nextCrop,
            aspectRatioPreset: cropPreset.toLowerCase() as any,
          },
        });

        return nextCrop;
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
        handleCancelCrop();
      } else if (e.key === "Enter") {
        handleApplyCrop();
      }
    };
    window.addEventListener("keydown", handleCropKeys);
    return () => window.removeEventListener("keydown", handleCropKeys);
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

    // Calculate visual center of the clip on screen
    const clipCenterX = stageRect.left + stageRect.width / 2 + (curPosX / 100) * stageRect.width;
    const clipCenterY = stageRect.top + stageRect.height / 2 + (curPosY / 100) * stageRect.height;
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
        const newPosX = Math.round(activeDrag.initialPosX + dx);
        const newPosY = Math.round(activeDrag.initialPosY + dy);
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

  return (
    <section
      id="canvas-viewport"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        onDropFiles(e.dataTransfer.files);
      }}
      className={`w-full bg-[#090a0f] flex flex-col items-center justify-between p-3 select-none transition-all duration-150 ${
        isFullscreen
          ? "fixed inset-0 z-50 h-screen w-screen max-w-none max-h-none overflow-hidden"
          : "flex-1 h-full relative overflow-hidden"
      }`}
    >
      {/* Top Utility Bar: Guides, Grid, Clean Timecode, Fullscreen */}
      <div className="w-full flex items-center justify-between px-2 py-1 text-[11px] font-mono text-slate-400 shrink-0 relative z-10">
        {/* Left: Guides & Grid Overlays */}
        <div className="flex items-center gap-1.5">
          {/* Grid Toggle */}
          <button
            onClick={(e) => {
              e.stopPropagation();
              setShowGrid((prev) => !prev);
            }}
            className={`p-1.5 rounded transition cursor-pointer ${
              showGrid
                ? "bg-indigo-600/20 text-indigo-400 border border-indigo-500/30"
                : "text-slate-400 hover:text-white hover:bg-white/[0.04]"
            }`}
            title="Toggle Rule-of-Thirds Grid"
          >
            <Grid className="w-3.5 h-3.5" />
          </button>

          {/* Safe Area Guides Toggle */}
          <button
            onClick={(e) => {
              e.stopPropagation();
              setShowSafeAreas((prev) => !prev);
            }}
            className={`p-1.5 rounded transition cursor-pointer ${
              showSafeAreas
                ? "bg-indigo-600/20 text-indigo-400 border border-indigo-500/30"
                : "text-slate-400 hover:text-white hover:bg-white/[0.04]"
            }`}
            title="Toggle Action & Title Safe Areas"
          >
            <Crosshair className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Center: Clean Timecode & Active Playback Speed */}
        <div className="flex items-center gap-1.5 text-xs font-mono font-medium text-slate-300 tracking-wider">
          <span className={skimmerTime !== null && skimmerTime !== undefined ? "text-sky-400 font-bold" : "text-[#f0b75e]"}>
            {formatTimecode(effectiveTime)}
          </span>
          <span className="text-slate-600 mx-1">/</span>
          <span className="text-slate-500 text-[10px]">{formatTimecode(totalDuration)}</span>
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

        {/* Right: Fullscreen */}
        <div className="flex items-center gap-1.5 text-[10px] font-mono">
          <button
            onClick={(e) => {
              e.stopPropagation();
              toggleFullscreen();
            }}
            className="p-1.5 rounded bg-[#11131c] border border-[#1f2230] text-slate-400 hover:text-white transition cursor-pointer"
            title={isFullscreen ? "Exit Fullscreen" : "Fullscreen"}
          >
            {isFullscreen ? <Minimize className="w-3.5 h-3.5" /> : <Maximize className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Main Video Monitor Canvas */}
      <div className="flex-1 w-full flex items-center justify-center min-h-0 relative z-10 py-1">
        <div
          ref={canvasStageRef}
          className={`relative bg-black overflow-hidden flex items-center justify-center transition-all duration-150 select-none ${getAspectClass()} ${
            isFullscreen ? "w-full h-full max-w-none max-h-none rounded-none border-0 shadow-none" : "rounded-md border border-[#161822]"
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

          {/* STAGE COMPOSITOR: Render multi-slot canvas when stage node is active */}
          {activeStageClip && activeStageClip.stageSlots && activeStageClip.stageSlots.length > 0 ? (
            <div className="absolute inset-0 z-20 p-0 flex items-center justify-center">
              <div className="relative w-full h-full">
                {activeStageClip.stageSlots.map((slot, slotIdx) => {
                  const trackClip = slot.trackId
                    ? clips.find(
                        (c) =>
                          c.trackId === slot.trackId &&
                          c.type !== "stage" &&
                          effectiveTime >= c.start - 0.005 &&
                          effectiveTime < c.start + c.duration
                      )
                    : null;

                  const isSelected = Boolean(selectedClipId && trackClip && selectedClipId === trackClip.id);
                  // Source of truth: active timeline clip if track is assigned, else fallback static media
                  const mediaUrl = slot.trackId ? (trackClip ? trackClip.url : null) : (slot.mediaUrl || null);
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
                  const posX = isSelected && transform ? transform.positionX : (clipT.positionX ?? (typeof clipT.position === "object" ? clipT.position?.x : 0) ?? 0);
                  const posY = isSelected && transform ? transform.positionY : (clipT.positionY ?? (typeof clipT.position === "object" ? clipT.position?.y : 0) ?? 0);
                  const curScaleX = isSelected && transform ? (transform.scaleX ?? transform.scale ?? 1.0) : (clipT.scaleX ?? (typeof clipT.scale === "object" ? clipT.scale?.x : clipT.scale) ?? 1.0);
                  const curScaleY = isSelected && transform ? (transform.scaleY ?? transform.scale ?? 1.0) : (clipT.scaleY ?? (typeof clipT.scale === "object" ? clipT.scale?.y : clipT.scale) ?? 1.0);
                  const effMirrorH = isSelected && transform?.mirror ? transform.mirror.horizontal : Boolean(clipT.mirror?.horizontal);
                  const effMirrorV = isSelected && transform?.mirror ? transform.mirror.vertical : Boolean(clipT.mirror?.vertical);
                  const effScaleX = curScaleX * (effMirrorH ? -1 : 1);
                  const effScaleY = curScaleY * (effMirrorV ? -1 : 1);
                  const rot = isSelected && transform ? transform.rotation : (clipT.rotation ?? 0);

                  const baseGrade = trackClip?.colorGrade || colorGrade;
                  const effectiveGrade = activeAdjustmentClip?.colorGrade
                    ? mergeColorGrades(baseGrade, activeAdjustmentClip.colorGrade)
                    : baseGrade;
                  const slotGrading = computeGrading(effectiveGrade, slot.slotId);
                  const itemStyle: React.CSSProperties = {
                    transform: `translate(${posX}px, ${posY}px) scale(${effScaleX}, ${effScaleY}) rotate(${rot}deg)`,
                    objectFit: slot.cropMode === "cover" ? "cover" : "contain",
                    filter: slotGrading.filterCss,
                  };

                  const isInspectingStage = selectedClipId === activeStageClip.id;

                  return (
                    <div
                      key={slot.slotId}
                      onMouseDown={(e) => {
                        e.stopPropagation();
                        if (trackClip) {
                          onSelectClip?.(trackClip.id);
                        } else {
                          onSelectClip?.(activeStageClip.id);
                        }
                      }}
                      style={{
                        left: `${slot.rect.x}%`,
                        top: `${slot.rect.y}%`,
                        width: `${slot.rect.width}%`,
                        height: `${slot.rect.height}%`,
                        zIndex: isSelected ? 40 : 10 + slotIdx * 5,
                      }}
                      className={`absolute p-0 overflow-hidden cursor-pointer select-none transition-all ${
                        isSelected
                          ? "border-2 border-[#38bdf8] shadow-[0_0_15px_rgba(56,189,248,0.4)] z-40"
                          : "border border-transparent hover:border-[#38bdf8]/40"
                      }`}
                    >
                      <div
                        className="relative w-full h-full flex items-center justify-center overflow-hidden cursor-move"
                        onMouseDown={(e) => {
                          if (trackClip) {
                            onSelectClip?.(trackClip.id);
                            startCanvasDrag(e, "move");
                          }
                        }}
                      >
                        {mediaUrl ? (
                          isImg ? (
                            <img
                              src={mediaUrl}
                              alt={slot.label}
                              style={itemStyle}
                              className="w-full h-full pointer-events-none transition-transform duration-75"
                            />
                          ) : (
                            <video
                              src={mediaUrl}
                              style={itemStyle}
                              className="w-full h-full pointer-events-none transition-transform duration-75"
                              muted
                              playsInline
                              autoPlay={isPlaying}
                              ref={(el) => {
                                if (el) {
                                  const offset = trackClip?.offset || 0;
                                  const targetTime = trackClip
                                    ? Math.max(0, effectiveTime - trackClip.start + offset)
                                    : effectiveTime;
                                  if (Math.abs(el.currentTime - targetTime) > 0.15) {
                                    el.currentTime = targetTime;
                                  }
                                  if (isPlaying && el.paused) {
                                    el.play().catch(() => {});
                                  } else if (!isPlaying && !el.paused) {
                                    el.pause();
                                  }
                                }
                              }}
                            />
                          )
                        ) : null}

                        {/* Interactive Selection Bounding Box with transform resize handles (when frame is selected) */}
                        {isSelected && (
                          <div className="absolute inset-0 pointer-events-auto z-40">
                            {/* Position & Zoom readout badge */}
                            <div className="absolute top-2 left-2 px-2 py-0.5 rounded bg-black/85 backdrop-blur-xs border border-sky-400/40 text-[9px] font-mono text-sky-200 pointer-events-none shadow-md flex items-center gap-1.5 z-50">
                              <span>X: {Math.round(posX)}% Y: {Math.round(posY)}%</span>
                              {curScaleX !== 1 && <span>• {curScaleX.toFixed(2)}x</span>}
                              {rot !== 0 && <span>• {Math.round(rot)}°</span>}
                            </div>

                            {/* Center Move Handle */}
                            <div
                              onMouseDown={(e) => startCanvasDrag(e, "move")}
                              onDoubleClick={(e) => {
                                e.stopPropagation();
                                onUpdateTransform?.({ positionX: 0, positionY: 0 });
                              }}
                              className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-sky-500 hover:bg-sky-400 border-2 border-white text-white flex items-center justify-center cursor-move shadow-xl transition active:scale-95 z-50"
                              title="Drag to Pan / Place Media (Double-click to Center)"
                            >
                              <Move className="w-4 h-4" />
                            </div>

                            {/* Top rotation handle */}
                            <div
                              onMouseDown={(e) => startCanvasDrag(e, "rotate")}
                              className="absolute -top-3 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-full bg-black/90 hover:bg-sky-500 border border-sky-400 text-[9px] font-mono text-white flex items-center gap-1 cursor-ew-resize shadow-md transition z-50"
                              title="Drag to Rotate"
                            >
                              <RotateCw className="w-2.5 h-2.5" />
                              <span>{Math.round(rot)}°</span>
                            </div>

                            {/* Corner scale handles */}
                            <div
                              onMouseDown={(e) => startCanvasDrag(e, "scale")}
                              className="absolute -top-1.5 -left-1.5 w-3 h-3 bg-white rounded-full border-2 border-[#38bdf8] shadow-xs cursor-nwse-resize hover:scale-125 transition z-50"
                            />
                            <div
                              onMouseDown={(e) => startCanvasDrag(e, "scale")}
                              className="absolute -top-1.5 -right-1.5 w-3 h-3 bg-white rounded-full border-2 border-[#38bdf8] shadow-xs cursor-nesw-resize hover:scale-125 transition z-50"
                            />
                            <div
                              onMouseDown={(e) => startCanvasDrag(e, "scale")}
                              className="absolute -bottom-1.5 -left-1.5 w-3 h-3 bg-white rounded-full border-2 border-[#38bdf8] shadow-xs cursor-nesw-resize hover:scale-125 transition z-50"
                            />
                            <div
                              onMouseDown={(e) => startCanvasDrag(e, "scale")}
                              className="absolute -bottom-1.5 -right-1.5 w-3 h-3 bg-white rounded-full border-2 border-[#38bdf8] shadow-xs cursor-nwse-resize hover:scale-125 transition z-50"
                            />

                            {/* Mid-edge width & height handles */}
                            <div
                              onMouseDown={(e) => startCanvasDrag(e, "scaleY")}
                              className="absolute -top-1 left-1/2 -translate-x-1/2 w-4 h-1.5 bg-white rounded-full border border-[#38bdf8] cursor-ns-resize hover:scale-125 transition z-50"
                            />
                            <div
                              onMouseDown={(e) => startCanvasDrag(e, "scaleY")}
                              className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-4 h-1.5 bg-white rounded-full border border-[#38bdf8] cursor-ns-resize hover:scale-125 transition z-50"
                            />
                            <div
                              onMouseDown={(e) => startCanvasDrag(e, "scaleX")}
                              className="absolute top-1/2 -left-1 -translate-y-1/2 w-1.5 h-4 bg-white rounded-full border border-[#38bdf8] cursor-ew-resize hover:scale-125 transition z-50"
                            />
                            <div
                              onMouseDown={(e) => startCanvasDrag(e, "scaleX")}
                              className="absolute top-1/2 -right-1 -translate-y-1/2 w-1.5 h-4 bg-white rounded-full border border-[#38bdf8] cursor-ew-resize hover:scale-125 transition z-50"
                            />
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : activeVisualClips.length > 0 ? (
            (() => {
              const topVideoClip = [...activeVisualClips].reverse().find((c) => c.url && c.type === "video");

              return activeVisualClips.map((clip, idx) => {
                const isSelected = selectedClipId === clip.id;
                const isOffline = (clip.url && failedUrls.has(clip.url)) || clip.offline;

                if (isOffline) {
                  return (
                    <div
                      key={clip.id}
                      onClick={(e) => e.stopPropagation()}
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
                const posX = isSelected && transform ? transform.positionX : (clipT.positionX ?? (typeof clipT.position === "object" ? clipT.position?.x : 0) ?? 0);
                const posY = isSelected && transform ? transform.positionY : (clipT.positionY ?? (typeof clipT.position === "object" ? clipT.position?.y : 0) ?? 0);
                const curScaleX = isSelected && transform ? (transform.scaleX ?? transform.scale ?? 1.0) : (clipT.scaleX ?? (typeof clipT.scale === "object" ? clipT.scale?.x : clipT.scale) ?? 1.0);
                const curScaleY = isSelected && transform ? (transform.scaleY ?? transform.scale ?? 1.0) : (clipT.scaleY ?? (typeof clipT.scale === "object" ? clipT.scale?.y : clipT.scale) ?? 1.0);
                const effMirrorH = isSelected && transform?.mirror ? transform.mirror.horizontal : Boolean(clipT.mirror?.horizontal);
                const effMirrorV = isSelected && transform?.mirror ? transform.mirror.vertical : Boolean(clipT.mirror?.vertical);

                let effScaleX = curScaleX * (effMirrorH ? -1 : 1) * videoScale;
                let effScaleY = curScaleY * (effMirrorV ? -1 : 1) * videoScale;
                const effRot = isSelected && transform ? transform.rotation : (clipT.rotation ?? 0);
                const effOpacity = isSelected && transform?.opacity !== undefined
                  ? (transform.opacity > 1 ? transform.opacity / 100 : transform.opacity)
                  : (clipT.opacity !== undefined ? (clipT.opacity > 1 ? clipT.opacity / 100 : clipT.opacity) : 1.0);

                // Dynamic keyframe interpolation for animated zooms/pacing
                if (clipT.keyframes?.scale && clipT.keyframes.scale.length >= 2) {
                  const elapsed = Math.max(0, effectiveTime - clip.start);
                  const progress = Math.min(1, Math.max(0, elapsed / (clip.duration || 1)));
                  const startVal = clipT.keyframes.scale[0].value;
                  const endVal = clipT.keyframes.scale[1].value;
                  const curX = startVal.x + (endVal.x - startVal.x) * progress;
                  const curY = startVal.y + (endVal.y - startVal.y) * progress;
                  effScaleX = curX * (effMirrorH ? -1 : 1) * videoScale;
                  effScaleY = curY * (effMirrorV ? -1 : 1) * videoScale;
                }

                // Compute real-time Color Grading filter from clip.colorGrade composited with active adjustment layer
                const baseGrade = clip.colorGrade || colorGrade;
                const activeCg = activeAdjustmentClip?.colorGrade
                  ? mergeColorGrades(baseGrade, activeAdjustmentClip.colorGrade)
                  : baseGrade;
                const { filterCss, matrixValues, filterId, curveTables } = computeGrading(activeCg, clip.id);

                const effCrop = isSelected && transform?.crop ? transform.crop : clipT.crop;
                let clipPathCss: string | undefined = undefined;
                if (effCrop && !isCropping && (effCrop.top || effCrop.bottom || effCrop.left || effCrop.right)) {
                  clipPathCss = `inset(${effCrop.top}% ${effCrop.right}% ${effCrop.bottom}% ${effCrop.left}%)`;
                }
                const effCornerRadius = clip.cornerRadius ?? 0;
                const effBlend = (isSelected && transform?.blendMode ? transform.blendMode : clipT.blendMode) || "normal";
                const effBlendCss = effBlend !== "normal" ? effBlend : undefined;

                const visualStyle: React.CSSProperties = {
                  transform: `translate(${posX}px, ${posY}px) scale(${effScaleX}, ${effScaleY}) rotate(${effRot}deg)`,
                  opacity: effOpacity,
                  filter: filterCss,
                  mixBlendMode: effBlendCss as any,
                  clipPath: clipPathCss,
                  borderRadius: effCornerRadius ? `${effCornerRadius}%` : undefined,
                  zIndex: 10 + idx,
                };

                const isRegion = clip.name?.toLowerCase().includes("region") || (clip.trackId === "v2" && !clip.url);

                // Gizmo ONLY visible when paused, not fullscreen, explicitly selected, and not cropping
                const renderGizmo = isSelected && !isRegion && !isFullscreen && !isPlaying && !isCropping && (
                  <div
                    key={`gizmo_${clip.id}`}
                    style={visualStyle}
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
                      {filterId && (
                        <svg
                          style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", opacity: 0, pointerEvents: "none" }}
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
                          src={clip.url}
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
                        src={clip.url}
                        alt={clip.name}
                        onError={() => clip.url && setFailedUrls((prev) => new Set(prev).add(clip.url!))}
                        onMouseDown={(e) => {
                          e.stopPropagation();
                          onSelectClip?.(clip.id);
                          startCanvasDrag(e, "move");
                        }}
                        style={{
                          ...visualStyle,
                          clipPath: isColorSplitCompare && isSelected ? "polygon(50% 0, 100% 0, 100% 100%, 50% 100%)" : visualStyle.clipPath,
                        }}
                        className="absolute inset-0 w-full h-full object-contain pointer-events-auto cursor-pointer origin-center transition-transform duration-75"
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
                  return (
                    <div key={clip.id} className="contents">
                      {filterId && (
                        <svg
                          style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", opacity: 0, pointerEvents: "none" }}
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
                      {/* Split Comparison Left (Original Un-graded) for Video */}
                      {isColorSplitCompare && isSelected && (
                        <video
                          src={clip.url}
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
                      <video
                        ref={clip.id === topVideoClip?.id ? videoRef : undefined}
                        src={clip.url}
                        playsInline
                        muted={isMuted}
                        onLoadedMetadata={(e) => {
                          const vid = e.currentTarget;
                          const clipSpeed = clip.speed && clip.speed > 0 ? clip.speed : 1.0;
                          vid.playbackRate = clipSpeed;
                        }}
                        onError={() => clip.url && setFailedUrls((prev) => new Set(prev).add(clip.url!))}
                        onMouseDown={(e) => {
                          e.stopPropagation();
                          onSelectClip?.(clip.id);
                          startCanvasDrag(e, "move");
                        }}
                        style={{
                          ...visualStyle,
                          clipPath: isColorSplitCompare && isSelected ? "polygon(50% 0, 100% 0, 100% 100%, 50% 100%)" : visualStyle.clipPath,
                        }}
                        className="absolute inset-0 w-full h-full object-contain pointer-events-auto cursor-pointer origin-center transition-transform duration-75"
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

                // AI Region / Scoped Adjustment Layer Overlay (Non-blocking, clean borderless monitor)
                if (isRegion) {
                  return (
                    <div
                      key={clip.id}
                      className="absolute inset-0 pointer-events-none"
                      style={{ zIndex: 30 + idx }}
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
                    style={{ zIndex: 10 + idx }}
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
          ) : videoUrl && clips.length === 0 ? (
            /* Fallback single media preview when timeline has 0 clips */
            (() => {
              const { filterCss: fbFilterCss, matrixValues: fbMatrix, filterId: fbFilterId, curveTables: fbCurveTables } = computeGrading(colorGrade, "fallback");
              return (
                <>
                  {fbFilterId && (
                    <svg
                      style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", opacity: 0, pointerEvents: "none" }}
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
                      src={videoUrl}
                      alt={mediaName || "Image Canvas"}
                      style={{
                        transform: `translate(${transform.positionX}%, ${transform.positionY}%) scale(${(transform.scaleX ?? transform.scale ?? 1.0) * videoScale}, ${(transform.scaleY ?? transform.scale ?? 1.0) * videoScale}) rotate(${transform.rotation}deg)`,
                        opacity: transform.opacity ?? 1,
                        filter: fbFilterCss,
                      }}
                      className="w-full h-full object-contain pointer-events-none origin-center"
                    />
                  ) : mediaType === "video" ? (
                    <video
                      ref={videoRef}
                      src={videoUrl}
                      playsInline
                      muted={isMuted}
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
            /* Black studio monitor when playhead is outside clips */
            <div className="w-full h-full flex flex-col items-center justify-center bg-[#07080d] text-slate-500 p-6 select-none">
              <span className="text-xs font-mono text-slate-400">00:00:00:00 • NO CLIP AT PLAYHEAD</span>
              <span className="text-[10px] text-slate-600 mt-1">
                Playhead ({formatTimecode(effectiveTime)}) is outside visual clip bounds
              </span>
            </div>
          )}

          {/* Action Safe (93%) & Title Safe (90%) Guides */}
          {showSafeAreas && (
            <div className="absolute inset-0 pointer-events-none z-20">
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
            <div className="absolute inset-0 pointer-events-none grid grid-cols-3 grid-rows-3 z-20">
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
      ) : (
        /* Floating Bottom Transport Bar */
        <div className="bg-[#11131c]/95 backdrop-blur-md border border-[#1f2230] px-4 py-1.5 rounded-full flex items-center gap-3.5 text-slate-300 shadow-xl shrink-0 z-30">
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
      )}
    </section>
  );
}
