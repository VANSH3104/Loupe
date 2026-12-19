import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState, useRef, useEffect, useMemo, useCallback, type SetStateAction } from "react";
import { toast } from "sonner";
import { EditorHeader } from "@/components/shell/EditorHeader";
import { StudioWorkspace } from "@/components/layout/StudioWorkspace";
import { NavRail } from "@/components/sidebar/NavRail";
import { SidebarContainer } from "@/components/sidebar/SidebarContainer";
import { VideoPlayer } from "@/components/player/VideoPlayer";
import { CopilotPanel } from "@/components/copilot/CopilotPanel";
import {
  AgentTerminalPanel,
  dispatchSendToAgent,
} from "@/components/copilot/AgentTerminalPanel";
import { captureStageCompositeDataUrl } from "@/lib/ai/agent-context-transfer";
import type { PlaygroundDraft } from "@/lib/ai/playground-store";
import {
  computeDynamicEffectFilterCss,
  registerCustomVideoEffect,
} from "@/lib/video-effects-registry";
import { registerCustomTextEffect } from "@/lib/text-effect-runner";
import { registerCustomMotionPreset } from "@/lib/motion-engine";
import { registerCustomCaptionPreset } from "@/lib/caption-presets-registry";
import { skillPackRegistry } from "@/lib/skills/skill-pack-registry";
import { getStoredUserSettings } from "@/lib/ai-service";
import { Timeline } from "@/components/timeline/Timeline";
import { ExportModal } from "@/components/export/ExportModal";
import { DragGhostOverlay } from "@/components/common/DragGhostOverlay";
import {
  resolveClipSourceTime,
  resolveClipSpeedAtTime,
  resolveTimelineTimeFromSourceTime,
} from "@/lib/matting";
import { timelineSync, findPrimaryVideoClip } from "@/lib/timeline-sync";
import {
  resolveCompatibleTrackId,
  resolveNonOverlappingTrackAndStart,
} from "@/lib/timeline-placement";
import { coalescedSeekVideo, videoFrameCache } from "@/lib/video-frame-cache";
import { resolveMediaIdentity } from "@/lib/matting";
import { clearSubjectMaskCache } from "@/lib/subject-segmentation";
import {
  extractWireframeFromTimeline,
  instantiateWireframe,
  saveWireframeTemplate,
  type TimelineWireframeTemplate,
} from "@/lib/timeline-wireframe";
import {
  computeTrackDuckMultiplier,
  computeNormalizedVolume,
  computeClipFadeMultiplier,
  type DuckRole,
} from "@/lib/audio-ducking";
import type { SoundAsset } from "@/lib/sound-library";
import { downloadStockAssetFile, type StockMediaAsset } from "@/lib/stock-media";
import type {
  AgentExecutionMode,
  AgentProposedPlan,
  AgentStep,
  AspectRatio,
  EngineCommand,
  SidebarTab,
  UploadedMedia,
  TimelineClip,
  ChatContextAttachment,
  ChatMessage,
  ChatSession,
  TimelineComment,
  TimelineRangeSelection,
  TimelineTrack,
  StagePreset,
  StageSlot,
} from "@/types/editor";
import {
  createChatSession,
  DEFAULT_GREETING_MESSAGE,
  deriveChatTitle,
  getActiveChatSessionId,
  loadChatSessions,
  loadProjectChatSessionsFromLoupe,
  saveChatSessions,
  setActiveChatSessionId,
} from "@/lib/chat-store";
import type { ClipTransform } from "@/types/models";
import { extractAndPersistVideoAudioToLoupe, inspectMediaFile } from "@/lib/media-inspector";
import {
  restoreProjectMediaAssets,
  synchronizeElementsWithRestoredMedia,
  removeAssetBinary,
} from "@/lib/media-storage";
import { clearMediaAnalysisCache } from "@/lib/intelligence/media/media-analyzer";
import {
  getActiveProject,
  createNewProject,
  saveProject,
  loadProjectFromTauriDisk,
  type StudioProject,
} from "@/lib/project-store";
import {
  createTauriTemplateStorageAdapter,
  readLoupeText,
  resolveTimelineFrameReference,
  persistMediaToLoupeBundle,
  listLoupeMediaFiles,
  deleteLoupeCacheFile,
  deleteLoupeMediaFile,
  deleteMediaBundleArtifacts,
  generateLoupeProxy,
  isTauriRuntime,
  resolveBrowserLoupeFileUrl,
  copyFileToLoupe,
  listLoupeMatteDirs,
  writeLoupeText,
  sanitizeBundleFilename,
} from "@/lib/loupe-bundle-fs";
import { computeTimelineSourceTimeMs } from "@/lib/loupe-cache-manifest";
import {
  TemplateLibrarySyncController,
  findUnknownTemplateReferences,
} from "@/lib/library/template-library";
import { parseTimelineTsx, serializeTimelineToTsx } from "@/lib/timeline-jsx";
import {
  applyTimelineClipUpdater,
  createElementOp,
  CURRENT_PROJECT_SCHEMA_VERSION,
  deleteElementOp,
  duplicateElementOp,
  elementsToTimelineClips,
  groupElementsOp,
  reorderElementOp,
  reparentElementOp,
  timelineClipsToElements,
  ungroupElementOp,
  updateElementOp,
  type CoreCreativeElementType,
  type CreativeElement,
} from "@/lib/elements";
import { executeEngineCommand } from "@/lib/engine-bus";
import { executeAiEditorPrompt, requiresConfirmationForPlan } from "@/lib/ai-service";
import { defaultResourceRegistry } from "@/lib/intelligence/resource-registry";
import { executeValidatedBatch } from "@/lib/intelligence/timeline-transaction";
import { defaultClipTransform } from "@/types/editor";
import { mcpBridge } from "@/lib/mcp-bridge";
import { DEFAULT_STAGE_PRESETS, CAMERA_MOTION_PRESETS, suggestStagePreset, autoAssignSlots, createNewStageSlot, normalizeStageSlot, type CameraMotionPreset } from "@/lib/stage-presets";
import { buildMotionKeyframesForPreset, isAdjacentCut, type EasingType } from "@/lib/motion-engine";
import { screenToCanvasCoordinates, computeDroppedObjectRect } from "@/lib/canvas-coords";
import { getPlaybackTime, setPlaybackTime } from "@/lib/playback-store";
import {
  CAPTION_STYLE_PRESETS,
  type CaptionCue,
  type CaptionStyleId,
  type TimeRange,
  type TitleCardPreset,
  type TranscriptWord,
} from "@/lib/captions-engine";
import type { TextAnimationId } from "@/lib/text-animations";
import { getCaptionPresetById } from "@/lib/caption-presets-registry";
import type { VideoEffectPreset } from "@/lib/video-effects-registry";

export const Route = createFileRoute("/editor")({ component: StudioEditorPage });

function StudioEditorPage() {
  const navigate = useNavigate();
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>("16:9");
  const [videoScale, setVideoScale] = useState(1.0);
  const [activeSidebarTab, setActiveSidebarTab] = useState<SidebarTab>("media");
  const [textLibrarySubTab, setTextLibrarySubTab] = useState<"titles" | "effects" | "animations">("titles");
  const [captionCues, setCaptionCues] = useState<CaptionCue[]>([]);
  const [transcriptWords, setTranscriptWords] = useState<TranscriptWord[]>([]);
  const [captionStyleId, setCaptionStyleId] = useState<CaptionStyleId>("clean");
  const [inspectedMotionClipId, setInspectedMotionClipId] = useState<string | null>(null);
  const [isLeftCollapsed, setIsLeftCollapsed] = useState(false);
  const [isTimelineCollapsed, setIsTimelineCollapsed] = useState(false);
  const [isRightCollapsed, setIsRightCollapsed] = useState(false);
  const [isSidebarFullHeight, setIsSidebarFullHeight] = useState<boolean>(() => {
    try {
      return localStorage.getItem("studio_sidebar_full_height") === "true";
    } catch {
      return false;
    }
  });
  const handleToggleSidebarFullHeight = useCallback(() => {
    setIsSidebarFullHeight((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("studio_sidebar_full_height", String(next));
      } catch {}
      return next;
    });
  }, []);

  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [isAiThinking, setIsAiThinking] = useState(false);

  // Playback state
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0.0);
  const [skimmerTime, setSkimmerTime] = useState<number | null>(null);

  // Media & Timeline
  const [uploadedMedia, setUploadedMedia] = useState<UploadedMedia[]>([]);
  const [relinkRevision, setRelinkRevision] = useState(0);
  const [activeVideoUrl, setActiveVideoUrl] = useState<string | null>(null);
  const [activeMediaItem, setActiveMediaItem] = useState<UploadedMedia | null>(null);
  // Authoritative CreativeElement[] state; TimelineClip[] is a derived compatibility view
  const [elements, setElements] = useState<CreativeElement[]>([]);
  const clips = useMemo(() => elementsToTimelineClips(elements), [elements]);
  const setClips = useCallback((updater: SetStateAction<TimelineClip[]>) => {
    setElements((prev) => applyTimelineClipUpdater(prev, updater));
  }, []);
  const timelineVersionRef = useRef<number>(1);
  // Latest caption state, read after an AI run to detect edits made meanwhile.
  const captionCuesRef = useRef(captionCues);
  captionCuesRef.current = captionCues;
  const captionStyleIdRef = useRef(captionStyleId);
  captionStyleIdRef.current = captionStyleId;
  const isInitialTimelineMountRef = useRef<boolean>(true);
  useEffect(() => {
    if (isInitialTimelineMountRef.current) {
      isInitialTimelineMountRef.current = false;
      return;
    }
    timelineVersionRef.current += 1;
  }, [clips, aspectRatio]);
  const [selectedClipIds, setSelectedClipIds] = useState<string[]>([]);
  const selectedClipId = selectedClipIds[selectedClipIds.length - 1] || null;
  const getSidebarTabForClip = useCallback((clip: TimelineClip) => {
    if (clip.type === "caption" || clip.trackId.startsWith("caption")) return "subtitles" as const;
    if (clip.type === "effect" || clip.type === "adjustment" || clip.trackId.startsWith("fx")) return "effects" as const;
    if (clip.type === "stage" || Boolean(clip.stageSlots)) return "stage" as const;
    if (clip.type === "text" || Boolean(clip.textOverlay?.text)) return "inspector" as const;
    if (Boolean((clip as any).motionPresetId) || clip.id.startsWith("motion_")) return "motion" as const;
    return "inspector" as const;
  }, []);

  const setSelectedClipId = useCallback((id: string | null) => {
    setSelectedClipIds(id ? [id] : []);
    if (id) {
      const clip = clips.find((c) => c.id === id);
      if (clip) {
        setActiveSidebarTab(getSidebarTabForClip(clip));
        setIsLeftCollapsed(false);
      }
    }
  }, [clips, getSidebarTabForClip]);
  const handleSelectClips = useCallback((ids: string[]) => {
    setSelectedClipIds(ids);
    const primaryId = ids[ids.length - 1];
    if (primaryId) {
      const clip = clips.find((c) => c.id === primaryId);
      if (clip) {
        setActiveSidebarTab(getSidebarTabForClip(clip));
        setIsLeftCollapsed(false);
      }
    }
  }, [clips, getSidebarTabForClip]);
  const handleToggleSelectClip = useCallback((id: string, isMulti: boolean) => {
    setSelectedClipIds((prev) => {
      if (isMulti) {
        return prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      }
      return [id];
    });
    const clip = clips.find((c) => c.id === id);
    if (clip) {
      setActiveSidebarTab(getSidebarTabForClip(clip));
      setIsLeftCollapsed(false);
    }
  }, [clips, getSidebarTabForClip]);

  // Dynamic Total Duration based on actual video & audio clips
  const totalDuration = useMemo(() => {
    if (clips.length === 0) return 30.0;
    const validEnds = clips
      .map((c) => {
        const start = Number.isFinite(c.start) ? c.start : 0;
        const duration = Number.isFinite(c.duration) && c.duration > 0 ? c.duration : 0;
        return start + duration;
      })
      .filter((n) => Number.isFinite(n));
    if (validEnds.length === 0) return 30.0;
    const maxEnd = Math.max(0, ...validEnds);
    return Math.max(5.0, Number((maxEnd + 2.0).toFixed(2)));
  }, [clips]);

  // Canvas Transform State (Position, Scale, Rotation - shared with Moveable & AI)
  const [activeTransform, setActiveTransform] = useState<ClipTransform>({
    scale: 1.0,
    scaleX: 1.0,
    scaleY: 1.0,
    positionX: 0,
    positionY: 0,
    position: { x: 0, y: 0 },
    width: 960,
    height: 540,
    lockAspect: true,
    rotation: 0,
    opacity: 1.0,
    blendMode: "normal",
    mirror: { horizontal: false, vertical: false },
    crop: { top: 0, bottom: 0, left: 0, right: 0, aspectRatioPreset: "none" },
  });

  // Synchronize activeTransform whenever selectedClip changes
  useEffect(() => {
    const target = clips.find((c) => c.id === selectedClipId);
    if (target) {
      const t = (target.transform || defaultClipTransform()) as any;
      const numScaleX = typeof t.scale === "number" ? t.scale : t.scaleX ?? t.scale?.x ?? 1.0;
      const numScaleY = typeof t.scale === "number" ? t.scale : t.scaleY ?? t.scale?.y ?? 1.0;
      const numPosX = t.positionX ?? (typeof t.position === "object" ? t.position?.x : 0) ?? 0;
      const numPosY = t.positionY ?? (typeof t.position === "object" ? t.position?.y : 0) ?? 0;
      const numW = t.width ?? Math.round(960 * numScaleX);
      const numH = t.height ?? Math.round(540 * numScaleY);

      setActiveTransform({
        scale: numScaleX,
        scaleX: numScaleX,
        scaleY: numScaleY,
        positionX: numPosX,
        positionY: numPosY,
        position: { x: numPosX, y: numPosY },
        width: numW,
        height: numH,
        lockAspect: t.lockAspect ?? true,
        rotation: t.rotation ?? 0,
        opacity: t.opacity ?? 1.0,
        blendMode: t.blendMode || "normal",
        mirror: {
          horizontal: Boolean(t.mirror?.horizontal),
          vertical: Boolean(t.mirror?.vertical),
        },
        crop: t.crop || { top: 0, bottom: 0, left: 0, right: 0, aspectRatioPreset: "none" },
      });
    }
  }, [selectedClipId, clips]);

  // Undo / Redo History Stack (Robust multi-step reversible architecture)
  const [visualTrackOrder, setVisualTrackOrder] = useState<string[]>([]);

  interface HistorySnapshot {
    elements: CreativeElement[];
    aspectRatio: AspectRatio;
    transform: ClipTransform;
    captionCues: CaptionCue[];
    captionStyleId: CaptionStyleId;
    visualTrackOrder: string[];
    actionName: string;
  }

  const [history, setHistory] = useState<{
    past: HistorySnapshot[];
    future: HistorySnapshot[];
  }>({ past: [], future: [] });

  const canUndo = history.past.length > 0;
  const canRedo = history.future.length > 0;

  // Preserve valid relinked URLs when restoring older edit snapshots
  const preserveRelinkedElementUrls = useCallback(
    (restoredElements: CreativeElement[], currentElements: CreativeElement[]) => {
      const currentUrlMap = new Map<string, { url?: string; filePath?: string }>();
      for (const el of currentElements) {
        const meta = el.metadata as Record<string, unknown> | undefined;
        const url = (meta?.url as string | undefined) ?? ("src" in el ? el.src : undefined);
        const filePath = (meta?.filePath as string | undefined) ?? ("src" in el ? el.src : undefined);
        const offline = Boolean(meta?.offline);
        if (url && !offline) {
          currentUrlMap.set(el.id, { url, filePath });
        }
      }
      return restoredElements.map((el) => {
        const active = currentUrlMap.get(el.id);
        if (active && active.url) {
          const nextMeta = {
            ...(el.metadata ?? {}),
            url: active.url,
            filePath: active.filePath || (el.metadata?.filePath as string | undefined),
            offline: false,
          };
          if ("src" in el) {
            return {
              ...el,
              src: active.filePath || active.url,
              metadata: nextMeta,
            };
          }
          return { ...el, metadata: nextMeta };
        }
        return el;
      });
    },
    []
  );

  const recordHistory = useCallback(
    (actionName: string) => {
      setHistory((prev) => ({
        past: [
          ...prev.past.slice(-30),
          {
            elements: JSON.parse(JSON.stringify(elements)),
            aspectRatio,
            transform: { ...activeTransform },
            captionCues,
            captionStyleId,
            visualTrackOrder: [...visualTrackOrder],
            actionName,
          },
        ],
        future: [],
      }));
    },
    [elements, aspectRatio, activeTransform, captionCues, captionStyleId, visualTrackOrder]
  );

  const handleUndo = useCallback(() => {
    setHistory((prev) => {
      if (prev.past.length === 0) return prev;
      const last = prev.past[prev.past.length - 1];
      const newPast = prev.past.slice(0, -1);

      const currentSnapshot: HistorySnapshot = {
        elements: JSON.parse(JSON.stringify(elements)),
        aspectRatio,
        transform: { ...activeTransform },
        captionCues,
        captionStyleId,
        visualTrackOrder: [...visualTrackOrder],
        actionName: "Current",
      };

      setElements(preserveRelinkedElementUrls(last.elements, elements));
      setAspectRatio(last.aspectRatio);
      setActiveTransform(last.transform);
      setCaptionCues(last.captionCues);
      setCaptionStyleId(last.captionStyleId);
      setVisualTrackOrder(last.visualTrackOrder);

      return {
        past: newPast,
        future: [currentSnapshot, ...prev.future],
      };
    });
  }, [elements, aspectRatio, activeTransform, captionCues, captionStyleId, visualTrackOrder, preserveRelinkedElementUrls]);

  const handleRedo = useCallback(() => {
    setHistory((prev) => {
      if (prev.future.length === 0) return prev;
      const next = prev.future[0];
      const newFuture = prev.future.slice(1);

      const currentSnapshot: HistorySnapshot = {
        elements: JSON.parse(JSON.stringify(elements)),
        aspectRatio,
        transform: { ...activeTransform },
        captionCues,
        captionStyleId,
        visualTrackOrder: [...visualTrackOrder],
        actionName: "Current",
      };

      setElements(preserveRelinkedElementUrls(next.elements, elements));
      setAspectRatio(next.aspectRatio);
      setActiveTransform(next.transform);
      setCaptionCues(next.captionCues);
      setCaptionStyleId(next.captionStyleId);
      setVisualTrackOrder(next.visualTrackOrder);

      return {
        past: [...prev.past, currentSnapshot],
        future: newFuture,
      };
    });
  }, [elements, aspectRatio, activeTransform, captionCues, captionStyleId, visualTrackOrder, preserveRelinkedElementUrls]);

  const selectedElement = useMemo(
    () => (selectedClipId ? elements.find((e) => e.id === selectedClipId) ?? null : null),
    [elements, selectedClipId]
  );

  const handleSelectElements = useCallback((ids: string[]) => {
    setSelectedClipIds(ids);
    if (ids.length > 0) {
      setActiveSidebarTab("inspector");
      setIsLeftCollapsed(false);
    }
  }, []);

  const handleCreateElement = useCallback(
    (type: CoreCreativeElementType, overrides: Record<string, unknown> = {}) => {
      const id = `el_${type}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      recordHistory(`Create ${type}`);
      setElements((prev) => {
        const res = createElementOp(prev, type, {
          id,
          layer: prev.length,
          ...overrides,
        });
        if (!res.ok) {
          toast.error(res.errors[0]?.message || `Could not create ${type}`);
          return prev;
        }
        return res.elements;
      });
      setSelectedClipIds([id]);
      setActiveSidebarTab("inspector");
      setIsLeftCollapsed(false);
    },
    [recordHistory]
  );

  const handleUpdateElement = useCallback(
    (id: string, patch: Partial<CreativeElement>, recordUndo = true) => {
      if (recordUndo) {
        recordHistory("Update Element");
      }
      setElements((prev) => {
        const current = prev.find((e) => e.id === id);
        if (!current) return prev;
        // Prevent editing locked elements unless explicitly unlocking
        if (current.locked && patch.locked === undefined) {
          return prev;
        }
        const res = updateElementOp(prev, id, patch);
        return res.ok ? res.elements : prev;
      });
    },
    [recordHistory]
  );

  const handleDeleteElements = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      recordHistory("Delete Elements");
      setElements((prev) => {
        let next = prev;
        for (const id of ids) {
          const res = deleteElementOp(next, id, "cascade");
          if (res.ok) next = res.elements;
        }
        return next;
      });
      setSelectedClipIds([]);
    },
    [recordHistory]
  );

  const handleDuplicateElement = useCallback(
    (id: string) => {
      const newId = `el_dup_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      recordHistory("Duplicate Element");
      setElements((prev) => {
        const res = duplicateElementOp(prev, id, newId, 0.5);
        return res.ok ? res.elements : prev;
      });
      setSelectedClipIds([newId]);
    },
    [recordHistory]
  );

  const handleGroupSelected = useCallback(() => {
    if (selectedClipIds.length < 2) return;
    const groupId = `el_group_${Date.now()}`;
    recordHistory("Group Elements");
    setElements((prev) => {
      const res = groupElementsOp(prev, selectedClipIds, { id: groupId, name: "Group" });
      if (!res.ok) {
        toast.error(res.errors[0]?.message || "Could not group elements");
        return prev;
      }
      return res.elements;
    });
    setSelectedClipIds([groupId]);
  }, [recordHistory, selectedClipIds]);

  const handleUngroupElement = useCallback(
    (groupId: string) => {
      recordHistory("Ungroup Elements");
      setElements((prev) => {
        const res = ungroupElementOp(prev, groupId);
        return res.ok ? res.elements : prev;
      });
      setSelectedClipIds([]);
    },
    [recordHistory]
  );

  const handleReparentElement = useCallback(
    (elementId: string, newParentId: string | null) => {
      recordHistory("Reparent Element");
      setElements((prev) => {
        const res = reparentElementOp(prev, elementId, newParentId);
        if (!res.ok) {
          toast.error(res.errors[0]?.message || "Invalid parent relationship");
          return prev;
        }
        return res.elements;
      });
    },
    [recordHistory]
  );

  const handleReorderElement = useCallback(
    (elementId: string, deltaLayer: number) => {
      recordHistory("Reorder Element");
      setElements((prev) => {
        const target = prev.find((e) => e.id === elementId);
        if (!target || target.locked) return prev;
        const res = reorderElementOp(prev, elementId, target.layer + deltaLayer);
        return res.ok ? res.elements : prev;
      });
    },
    [recordHistory]
  );

  const handleUpdateTransform = (delta: Partial<ClipTransform>, recordUndo: boolean = false) => {
    if (recordUndo) {
      recordHistory(delta.crop ? "Crop Clip" : "Transform Clip");
    }
    setActiveTransform((prev) => {
      const updated = { ...prev, ...delta };
      if (delta.mirror) {
        updated.mirror = { ...prev.mirror, ...delta.mirror };
      }
      if (delta.crop) {
        updated.crop = { ...prev.crop, ...delta.crop };
      }
      return updated;
    });

    if (selectedClipId) {
      setClips((prevClips) =>
        prevClips.map((c) => {
          if (c.id !== selectedClipId) return c;
          const curr = (c.transform || defaultClipTransform()) as any;
          const currScaleX = typeof curr.scale === "number" ? curr.scale : curr.scaleX ?? curr.scale?.x ?? 1.0;
          const currScaleY = typeof curr.scale === "number" ? curr.scale : curr.scaleY ?? curr.scale?.y ?? 1.0;
          const nextScaleX =
            delta.scaleX !== undefined
              ? delta.scaleX
              : delta.scale !== undefined
              ? delta.scale
              : currScaleX;
          const nextScaleY =
            delta.scaleY !== undefined
              ? delta.scaleY
              : delta.scale !== undefined
              ? delta.scale
              : currScaleY;
          const nextPosX =
            delta.positionX !== undefined
              ? delta.positionX
              : curr.positionX ?? (typeof curr.position === "object" ? curr.position?.x : 0) ?? 0;
          const nextPosY =
            delta.positionY !== undefined
              ? delta.positionY
              : curr.positionY ?? (typeof curr.position === "object" ? curr.position?.y : 0) ?? 0;

          const nextMirror = delta.mirror
            ? { ...(curr.mirror || {}), ...delta.mirror }
            : curr.mirror || { horizontal: false, vertical: false };

          const nextCrop = delta.crop
            ? { ...(curr.crop || {}), ...delta.crop }
            : curr.crop;

          const nextW = delta.width !== undefined ? delta.width : curr.width ?? Math.round(960 * nextScaleX);
          const nextH = delta.height !== undefined ? delta.height : curr.height ?? Math.round(540 * nextScaleY);

          return {
            ...c,
            transform: {
              ...curr,
              scale: { x: nextScaleX, y: nextScaleY },
              scaleX: nextScaleX,
              scaleY: nextScaleY,
              positionX: nextPosX,
              positionY: nextPosY,
              position: { x: nextPosX, y: nextPosY },
              width: nextW,
              height: nextH,
              lockAspect: delta.lockAspect !== undefined ? delta.lockAspect : curr.lockAspect ?? true,
              rotation: delta.rotation !== undefined ? delta.rotation : curr.rotation ?? 0,
              opacity: delta.opacity !== undefined ? delta.opacity : curr.opacity ?? 1.0,
              blendMode: delta.blendMode !== undefined ? delta.blendMode : curr.blendMode || "normal",
              mirror: nextMirror,
              crop: nextCrop,
            },
          };
        })
      );
    }
  };

  const [globalPreviewGrade, setGlobalPreviewGrade] = useState<any>(null);

  const handleUpdateColorGrade = (grade: any, recordUndo: boolean = false, targetClipId?: string) => {
    if (recordUndo) {
      recordHistory("Color Grading");
    }

    // Apply color grading strictly to the specific targeted media clip, not the whole timeline
    const targetId =
      targetClipId ||
      selectedClipId ||
      activeVisualClip?.id ||
      clips.find((c) => c.type === "video" || c.type === "image")?.id ||
      clips[0]?.id;

    if (!targetId) {
      setGlobalPreviewGrade((prev: any) => ({ ...(prev || {}), ...grade }));
      return;
    }

    setClips((prevClips) =>
      prevClips.map((c) => {
        if (c.id !== targetId) return c;
        return {
          ...c,
          colorGrade: {
            ...(c.colorGrade || {}),
            ...grade,
            target: "clip",
          },
        };
      })
    );
  };

  // Multi-Chat Session History & Timeline Context Attachments
  const [selectedRange, setSelectedRange] = useState<TimelineRangeSelection | null>(null);
  const [timelineComments, setTimelineComments] = useState<TimelineComment[]>([]);
  const [hiddenTrackIds, setHiddenTrackIds] = useState<string[]>([]);
  const [mutedTrackIds, setMutedTrackIds] = useState<string[]>([]);
  const [duckDb, setDuckDb] = useState<number>(12);
  const [trackDuckRoles, setTrackDuckRoles] = useState<Record<string, DuckRole>>({});
  const duckDbRef = useRef(duckDb);
  duckDbRef.current = duckDb;
  const timelineTracksRef = useRef<TimelineTrack[]>([]);
  const [activeMatteBrush, setActiveMatteBrush] = useState<{
    clipId: string;
    mode: "add" | "remove" | "restore";
    radius: number;
    scope?: "matte" | "text" | "effect";
    windowDurationSec?: number;
  } | null>(null);

  useEffect(() => {
    setActiveMatteBrush((prev) => {
      if (!prev) return null;
      const sel = clips.find((c) => c.id === selectedClipId);
      if (sel && (sel.type === "effect" || sel.type === "text" || Boolean(sel.textOverlay?.text) || sel.id === prev.clipId)) {
        return prev;
      }
      return null;
    });
  }, [selectedClipId]);

  useEffect(() => {
    if (!activeMatteBrush) return;
    if (activeSidebarTab !== "inspector" && activeSidebarTab !== "effects") {
      setActiveMatteBrush(null);
      return;
    }

    const handlePointerDownOutside = (e: PointerEvent) => {
      const target = e.target as Element | null;
      if (!target) return;
      if (
        target.closest('[data-matte-brush-overlay="true"]') ||
        target.closest('[data-matte-brush-controls="true"]')
      ) {
        return;
      }
      setActiveMatteBrush(null);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setActiveMatteBrush(null);
      }
    };

    window.addEventListener("pointerdown", handlePointerDownOutside, true);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDownOutside, true);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [activeMatteBrush, activeSidebarTab]);

  useEffect(() => {
    const seenFolders = new Set<string>();
    const syncMatteFolderDeletion = async () => {
      const dirs = await listLoupeMatteDirs();
      if (!dirs) return;
      const currentSet = new Set(dirs);
      let deletedAny = false;
      for (const prevDir of seenFolders) {
        if (!currentSet.has(prevDir)) {
          deletedAny = true;
          seenFolders.delete(prevDir);
        }
      }
      for (const d of dirs) seenFolders.add(d);
      if (deletedAny) {
        clearSubjectMaskCache();
        setClips((prev) =>
          prev.map((c) => {
            if (!c.matte) return c;
            const hasMatteData = c.matte.enabled || (c.matte.strokes?.length ?? 0) > 0;
            if (!hasMatteData) return c;
            return {
              ...c,
              matte: {
                ...c.matte,
                enabled: false,
                strokes: [],
              },
            };
          })
        );
        window.dispatchEvent(new CustomEvent("loupe-matte-frame-ready"));
      }
    };

    void syncMatteFolderDeletion();
    window.addEventListener("focus", syncMatteFolderDeletion);
    const timer = setInterval(syncMatteFolderDeletion, 3000);
    return () => {
      window.removeEventListener("focus", syncMatteFolderDeletion);
      clearInterval(timer);
    };
  }, []);
  const handleAddMatteBrushStroke = useCallback(
    (
      clipId: string,
      stroke: {
        id: string;
        mode: "add" | "remove" | "restore";
        points: Array<{ x: number; y: number }>;
        radius: number;
        softness: number;
      }
    ) => {
      recordHistory("Refine Matte Brush");
      setClips((prev) =>
        prev.map((c) => {
          if (c.id !== clipId) return c;
          const base = c.matte ?? {
            enabled: false,
            outputMode: "foreground-behind" as const,
            modelId: "mediapipe-selfie-segmenter-v1",
            params: {
              edgeRefinement: 0.65,
              edgeFeather: 0.25,
              edgeShift: 0,
              hairDetail: 0.75,
              spillRemoval: 0.75,
              temporalSmoothing: 0.65,
              matteStrength: 1.0,
              maskOpacity: 1.0,
            },
            strokes: [],
            version: 3,
          };
          return {
            ...c,
            matte: {
              ...base,
              strokes: [...(base.strokes ?? []), stroke],
            },
          };
        })
      );
    },
    [recordHistory, setClips]
  );
  const handleToggleTrackProperty = useCallback(
    (trackId: string, prop: "muted" | "locked" | "hidden") => {
      if (prop === "hidden") {
        setHiddenTrackIds((prev) =>
          prev.includes(trackId) ? prev.filter((id) => id !== trackId) : [...prev, trackId]
        );
      } else if (prop === "muted") {
        setMutedTrackIds((prev) =>
          prev.includes(trackId) ? prev.filter((id) => id !== trackId) : [...prev, trackId]
        );
      }
    },
    []
  );

  const handleSetTrackDuckRole = useCallback((trackId: string, role: DuckRole) => {
    setTrackDuckRoles((prev) => ({ ...prev, [trackId]: role }));
  }, []);

  const handleAddSoundAsset = useCallback(
    (asset: SoundAsset, addToTimeline = true) => {
      const media: UploadedMedia = {
        id: `sfx_${asset.id}_${Date.now()}`,
        name: asset.name,
        type: "audio",
        url: asset.url,
        duration: asset.seconds,
      };
      setUploadedMedia((prev) =>
        prev.some((m) => m.url === media.url && m.type === "audio") ? prev : [media, ...prev]
      );
      if (!addToTimeline) {
        toast.success(`Saved "${asset.name}" to Audio Library`);
        return;
      }
      recordHistory(`Add ${asset.name}`);
      const target = resolveNonOverlappingTrackAndStart({
        clips,
        tracks: timelineTracksRef.current,
        preferredTrackId: "a1",
        desiredStart: currentTimeRef.current,
        duration: asset.seconds,
        nodeType: "audio",
      });
      const newClip: TimelineClip = {
        id: `clip_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: asset.name,
        type: "audio",
        trackId: target.trackId,
        start: Number(target.start.toFixed(2)),
        duration: asset.seconds,
        url: asset.url,
        volume: 1,
        color: "#0d9488",
      };
      setClips((prev) => [...prev, newClip]);
      setSelectedClipId(newClip.id);
      toast.success(`Added "${asset.name}" to ${target.trackId.toUpperCase()}`);
    },
    [clips, recordHistory, setSelectedClipId]
  );

  const handleRecordedAudio = useCallback(
    (blob: Blob, durationSec: number) => {
      const url = URL.createObjectURL(blob);
      const name = `Voiceover ${new Date().toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      })}`;
      const media: UploadedMedia = {
        id: `vo_${Date.now()}`,
        name,
        type: "audio",
        url,
        duration: durationSec,
      };
      setUploadedMedia((prev) => [media, ...prev]);
      recordHistory("Add Voiceover Recording");
      const target = resolveNonOverlappingTrackAndStart({
        clips,
        tracks: timelineTracksRef.current,
        preferredTrackId: "a1",
        desiredStart: currentTimeRef.current,
        duration: durationSec,
        nodeType: "audio",
      });
      const newClip: TimelineClip = {
        id: `clip_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name,
        type: "audio",
        trackId: target.trackId,
        start: Number(target.start.toFixed(2)),
        duration: durationSec,
        url,
        volume: 1,
        color: "#0d9488",
      };
      setClips((prev) => [...prev, newClip]);
      setSelectedClipId(newClip.id);
      toast.success(`Voiceover added to ${target.trackId.toUpperCase()}`);
    },
    [clips, recordHistory, setSelectedClipId]
  );

  const handleNormalizeSelectedAudio = useCallback(() => {
    const targetClip = clips.find((c) => c.id === selectedClipId) || null;
    if (!targetClip || (targetClip.type !== "audio" && targetClip.type !== "video")) return;
    const peaks =
      targetClip.waveformPeaks && targetClip.waveformPeaks.length > 0
        ? targetClip.waveformPeaks
        : [0.55];
    const normalized = computeNormalizedVolume(peaks);
    recordHistory(`Normalize "${targetClip.name}"`);
    setClips((prev) =>
      prev.map((c) => (c.id === targetClip.id ? { ...c, volume: normalized } : c))
    );
    toast.success(`Normalized "${targetClip.name}" to ${Math.round(normalized * 100)}% gain`);
  }, [clips, selectedClipId, recordHistory]);

  const handleAddToTimelineRef = useRef<(m: UploadedMedia) => void>(() => {});
  const handleImportStockAsset = useCallback(
    async (asset: StockMediaAsset, addToTimeline = false) => {
      try {
        const file = await downloadStockAssetFile(asset);
        const inspected = await inspectMediaFile(file);
        const expectedType =
          asset.category === "music" || asset.category === "sound_effects"
            ? "audio"
            : asset.category === "images"
            ? "image"
            : "video";
        const media: UploadedMedia = {
          ...inspected,
          type: inspected.type || expectedType,
          duration:
            Number.isFinite(inspected.duration) && inspected.duration > 0
              ? inspected.duration
              : asset.duration || (expectedType === "audio" ? 10 : 5),
          id: `stock_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        };
        setUploadedMedia((prev) => [media, ...prev]);
        void persistMediaToLoupeBundle(media.id, file.name, { blob: file })
          .then((relPath) => {
            if (relPath && media.type === "video") {
              void generateLoupeProxy(media.id, relPath);
            }
          })
          .catch(() => {});
        if (addToTimeline) {
          handleAddToTimelineRef.current(media);
        }
        toast.success(
          addToTimeline
            ? `Added "${asset.title}" to Library & Timeline`
            : `Saved "${asset.title}" to Library`
        );
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Failed to download stock media");
      }
    },
    []
  );
  const [copilotFocusSignal, setCopilotFocusSignal] = useState(0);
  const [copilotPrefill, setCopilotPrefill] = useState<{ id: number; text: string } | null>(null);
  const handleCommitPlayground = useCallback(
    async (draft: PlaygroundDraft, saveToLibrary: boolean): Promise<{ ok: boolean; error?: string }> => {
      try {
        const stagedFilterCss = computeDynamicEffectFilterCss(
          draft.parameters,
          draft.previewState.filterCss,
          1
        );

        if (saveToLibrary) {
          if (draft.assetType === "video-effect") {
            registerCustomVideoEffect({
              id: draft.assetId,
              name: draft.name,
              description: draft.description || undefined,
              previewFilter: stagedFilterCss || undefined,
              code: draft.code,
              source: "ai",
            });
          } else if (draft.assetType === "text-effect" && draft.code) {
            registerCustomTextEffect({
              id: draft.assetId,
              name: draft.name,
              prompt: draft.description,
              code: draft.code,
            });
          } else if (draft.assetType === "camera-motion") {
            registerCustomMotionPreset({
              id: draft.assetId,
              name: draft.name,
              prompt: draft.description,
              description: draft.description,
              keyframes: [],
            });
          } else if (draft.assetType === "caption-style") {
            registerCustomCaptionPreset({
              id: draft.assetId,
              name: draft.name,
              description: draft.description,
            });
          }
        }

        if (draft.assetType === "color-grade") {
          const p = draft.parameters;
          handleUpdateColorGrade(
            {
              ...(typeof p.temperature === "number" ? { temperature: p.temperature } : {}),
              ...(typeof p.warmth === "number" ? { temperature: p.warmth } : {}),
              ...(typeof p.contrast === "number" ? { contrast: p.contrast } : {}),
              ...(typeof p.saturation === "number" ? { saturation: p.saturation } : {}),
              ...(typeof p.exposure === "number" ? { exposure: p.exposure } : {}),
            },
            true
          );
        } else if (draft.assetType === "video-effect") {
          recordHistory(`Add Effect: ${draft.name}`);
          const effectParams: Record<string, number | boolean> = {};
          for (const [k, v] of Object.entries(draft.parameters)) {
            if (typeof v === "number" || typeof v === "boolean") {
              effectParams[k] = v;
            }
          }
          if (stagedFilterCss) {
            (effectParams as Record<string, unknown>).filterCss = stagedFilterCss;
          }
          const applyScope =
            draft.parameters.applyTo === "subject" || draft.parameters.applyTo === "background"
              ? draft.parameters.applyTo
              : "all";
          const newEffectClip: TimelineClip = {
            id: `fx_${Date.now()}`,
            name: draft.name,
            type: "effect",
            trackId: "fx1",
            start: Number(currentTime.toFixed(2)),
            duration: 2.0,
            color: "bg-violet-950/70 border-violet-400/50",
            effectConfig: {
              effectId: draft.assetId as any,
              name: draft.name,
              amount: 100,
              fadeIn: 0,
              fadeOut: 0,
              applyTo: applyScope,
              params: effectParams,
              animateInOut: false,
              entryDuration: 0.8,
              exitDuration: 0.6,
              code: draft.code,
            },
          };
          setClips((prev) => [...prev, newEffectClip]);
          setSelectedClipId(newEffectClip.id);
        }

        toast.success(
          saveToLibrary
            ? `Saved "${draft.name}" to library and applied.`
            : `Applied "${draft.name}" to timeline.`
        );
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : "Failed to commit Playground draft.",
        };
      }
    },
    [clips, handleUpdateColorGrade, selectedClipId]
  );

  const requestAiTemplate = useCallback((text: string) => {
    setIsRightCollapsed(false);
    if ((getStoredUserSettings().executionBackend ?? "cli") === "cli") {
      dispatchSendToAgent({ note: text });
      return;
    }
    setCopilotPrefill((prev) => ({ id: Math.max(Date.now(), (prev?.id ?? 0) + 1), text }));
  }, []);
  const [liveAgentSteps, setLiveAgentSteps] = useState<AgentStep[]>([]);
  const [executionMode, setExecutionMode] = useState<AgentExecutionMode>(() => {
    try {
      const saved = localStorage.getItem("loupe_copilot_mode_v1");
      if (saved === "auto" || saved === "manual" || saved === "mixed") return saved;
    } catch {}
    return "mixed";
  });

  useEffect(() => {
    try {
      localStorage.setItem("loupe_copilot_mode_v1", executionMode);
    } catch {}
  }, [executionMode]);

  const [chatSessions, setChatSessions] = useState<ChatSession[]>(() => {
    const initialProjectId = getActiveProject()?.id;
    const loaded = loadChatSessions(initialProjectId);
    if (loaded.length > 0) return loaded;
    return [createChatSession(initialProjectId, [DEFAULT_GREETING_MESSAGE])];
  });

  const [activeChatId, setActiveChatId] = useState<string>(() => {
    const initialProjectId = getActiveProject()?.id;
    const savedId = getActiveChatSessionId(initialProjectId);
    if (savedId && chatSessions.some((s) => s.id === savedId)) return savedId;
    return chatSessions[0]?.id || "";
  });

  const activeChatSession = useMemo(
    () => chatSessions.find((s) => s.id === activeChatId) || chatSessions[0],
    [chatSessions, activeChatId]
  );

  const chatMessages = activeChatSession?.messages ?? [DEFAULT_GREETING_MESSAGE];
  const draftAttachments = activeChatSession?.draftAttachments ?? [];
  const [isCircleFrameActive, setIsCircleFrameActive] = useState(false);

  const setChatMessages = useCallback(
    (updater: SetStateAction<ChatMessage[]>) => {
      setChatSessions((prev) =>
        prev.map((s) => {
          if (s.id !== activeChatSession?.id) return s;
          const nextMsgs = typeof updater === "function" ? updater(s.messages) : updater;
          return {
            ...s,
            messages: nextMsgs,
            updatedAt: Date.now(),
          };
        })
      );
    },
    [activeChatSession?.id]
  );

  const setDraftAttachments = useCallback(
    (updater: SetStateAction<ChatContextAttachment[]>) => {
      setChatSessions((prev) =>
        prev.map((s) => {
          if (s.id !== activeChatSession?.id) return s;
          const cur = s.draftAttachments ?? [];
          const next = typeof updater === "function" ? updater(cur) : updater;
          return {
            ...s,
            draftAttachments: next,
          };
        })
      );
    },
    [activeChatSession?.id]
  );

  // Active Project State
  const [currentProject, setCurrentProject] = useState<StudioProject | null>(null);
  const [projectName, setProjectName] = useState("New Project");

  useEffect(() => {
    const pid = currentProject?.id;
    if (!pid) return;
    let cancelled = false;
    void loadProjectChatSessionsFromLoupe(pid).then((sessions) => {
      if (cancelled) return;
      const nextSessions =
        sessions.length > 0
          ? sessions
          : [createChatSession(pid, [DEFAULT_GREETING_MESSAGE])];
      setChatSessions(nextSessions);
      const savedId = getActiveChatSessionId(pid);
      setActiveChatId(
        savedId && nextSessions.some((s) => s.id === savedId)
          ? savedId
          : nextSessions[0]?.id || ""
      );
    });
    return () => {
      cancelled = true;
    };
  }, [currentProject?.id]);

  useEffect(() => {
    const pid = currentProject?.id;
    if (!pid) return;
    const scoped = chatSessions.map((s) => (s.projectId ? s : { ...s, projectId: pid }));
    saveChatSessions(scoped, pid);
  }, [chatSessions, currentProject?.id]);

  useEffect(() => {
    const pid = currentProject?.id;
    if (activeChatId && pid) {
      setActiveChatSessionId(activeChatId, pid);
    }
  }, [activeChatId, currentProject?.id]);

  const handleNewChat = useCallback(() => {
    const next = createChatSession(currentProject?.id, [DEFAULT_GREETING_MESSAGE]);
    setChatSessions((prev) => [next, ...prev]);
    setActiveChatId(next.id);
  }, [currentProject?.id]);

  const handleSelectChatSession = useCallback((sessionId: string) => {
    setActiveChatId(sessionId);
  }, []);

  const handleRenameChatSession = useCallback((sessionId: string, newTitle: string) => {
    setChatSessions((prev) =>
      prev.map((s) => (s.id === sessionId ? { ...s, title: newTitle, updatedAt: Date.now() } : s))
    );
  }, []);

  const handleDeleteChatSession = useCallback(
    (sessionId: string) => {
      setChatSessions((prev) => {
        const filtered = prev.filter((s) => s.id !== sessionId);
        if (filtered.length === 0) {
          const fresh = createChatSession(currentProject?.id, [DEFAULT_GREETING_MESSAGE]);
          setActiveChatId(fresh.id);
          return [fresh];
        }
        if (sessionId === activeChatId) {
          setActiveChatId(filtered[0].id);
        }
        return filtered;
      });
    },
    [activeChatId, currentProject?.id]
  );

  // Load initial state from active project
  useEffect(() => {
    try {
      let active = getActiveProject();
      if (!active) {
        active = createNewProject("Untitled Project", "16:9");
      }
      setCurrentProject(active);
      setProjectName(active.name);
      setAspectRatio(active.aspectRatio || "16:9");
      if (active.captionCues) setCaptionCues(active.captionCues);
      if (active.transcriptWords) setTranscriptWords(active.transcriptWords);
      if (active.captionStyleId) setCaptionStyleId(active.captionStyleId);
      if (active.timelineComments) setTimelineComments(active.timelineComments);
      let initialElements: CreativeElement[] = [];
      if (active.elements && active.elements.length > 0) {
        initialElements = active.elements;
        setElements(initialElements);
      } else if (active.clips && active.clips.length > 0) {
        initialElements = timelineClipsToElements(active.clips);
        setElements(initialElements);
      }

      // Hydrate from .loupe/project.json on disk as source of truth when in Tauri
      const activeId = active.id;
      const activeDir = active.location ? active.location.replace(/\/[^/]+$/, "") : undefined;
      void loadProjectFromTauriDisk(activeId, activeDir).then((diskProj) => {
        if (!diskProj || diskProj.id !== activeId) return;
        if ((diskProj.revision ?? 0) < (active.revision ?? 0)) return;
        setCurrentProject(diskProj);
        setProjectName(diskProj.name);
        setAspectRatio(diskProj.aspectRatio || "16:9");
        if (diskProj.captionCues) setCaptionCues(diskProj.captionCues);
        if (diskProj.transcriptWords) setTranscriptWords(diskProj.transcriptWords);
        if (diskProj.captionStyleId) setCaptionStyleId(diskProj.captionStyleId);
        if (diskProj.timelineComments) setTimelineComments(diskProj.timelineComments);
        if (diskProj.elements && diskProj.elements.length > 0) {
          setElements(diskProj.elements);
        } else if (diskProj.clips && diskProj.clips.length > 0) {
          setElements(timelineClipsToElements(diskProj.clips));
        }
        if (diskProj.uploadedMedia && diskProj.uploadedMedia.length > 0) {
          void restoreProjectMediaAssets(diskProj.uploadedMedia).then((restored) => {
            setUploadedMedia(restored);
            setElements((prevEls) => synchronizeElementsWithRestoredMedia(prevEls, restored));
            const firstVisual = restored.find((m) => (m.type === "video" || m.type === "image") && !m.offline);
            if (firstVisual) {
              setActiveVideoUrl(firstVisual.url);
              setActiveMediaItem(firstVisual);
            }
          });
        }
      });

      if (active.uploadedMedia && active.uploadedMedia.length > 0) {
        // Strip out any legacy hardcoded dummy sample media
        const realMedia = active.uploadedMedia.filter(
          (m) =>
            !m.id?.includes("78833049") &&
            !m.url?.includes("78833049") &&
            !m.name?.includes("78833049")
        );
        setUploadedMedia(realMedia);

        // Asynchronously re-hydrate URLs from IndexedDB / Tauri filesystem
        restoreProjectMediaAssets(realMedia).then((restored) => {
          setUploadedMedia(restored);
          if (initialElements.length > 0) {
            setElements((prevEls) => synchronizeElementsWithRestoredMedia(prevEls, restored));
          }
          clearMediaAnalysisCache();
          const firstVisual = restored.find((m) => (m.type === "video" || m.type === "image") && !m.offline);
          if (firstVisual) {
            setActiveVideoUrl(firstVisual.url);
            setActiveMediaItem(firstVisual);
          }
        }).catch((err) => {
          console.warn("Media asset restoration error:", err);
        });
      } else {
        setUploadedMedia([]);
      }
    } catch (e) {
      console.warn("Could not load saved project state", e);
    }
  }, []);

  const handleUpdateProjectName = (name: string) => {
    setProjectName(name);
    if (currentProject) {
      const updated = { ...currentProject, name };
      setCurrentProject(updated);
      saveProject(updated);
    }
  };

  // Revision of the last bundle this window wrote.
  const lastSavedRevisionRef = useRef(0);
  const lastEditorBodyRef = useRef<string | null>(null);
  const lastDiskBodyRef = useRef<string | null>(null);
  const stripRevFromTsx = (tsx: string) =>
    tsx
      .replace(/\/\/\s*loupe:rev\s+\d+/g, "// loupe:rev _")
      .replace(/\brev=\{\d+\}/g, "rev={_}")
      .trim();

  // Debounced auto-save changes to disk & localStorage (1200ms + idle callback keeps UI smooth)
  useEffect(() => {
    let idleId: number | null = null;
    const flushSave = () => {
      try {
        const proj = currentProject || createNewProject(projectName || "Untitled Project", aspectRatio);
        const revision = Math.max(proj.revision ?? 0, lastSavedRevisionRef.current) + 1;
        lastSavedRevisionRef.current = revision;
        const updatedProject: StudioProject = {
          ...proj,
          schemaVersion: CURRENT_PROJECT_SCHEMA_VERSION,
          revision,
          name: projectName,
          aspectRatio,
          elements,
          clips,
          uploadedMedia,
          captionCues,
          transcriptWords,
          captionStyleId,
          timelineComments,
          duration: totalDuration,
        };
        if (!currentProject) {
          setCurrentProject(proj);
        }
        try {
          lastEditorBodyRef.current = stripRevFromTsx(
            serializeTimelineToTsx({
              aspectRatio,
              revision,
              tracks: [],
              clips,
            })
          );
        } catch {
          // ignore serialization preview error
        }
        saveProject(updatedProject);
      } catch (e) {
        console.warn("Could not auto-save state", e);
      }
    };

    const timer = setTimeout(() => {
      if (typeof window !== "undefined" && "requestIdleCallback" in window) {
        idleId = (window as any).requestIdleCallback(flushSave, { timeout: 600 });
      } else {
        flushSave();
      }
    }, 1200);

    const handleBeforeUnload = () => {
      flushSave();
    };
    if (typeof window !== "undefined") {
      window.addEventListener("beforeunload", handleBeforeUnload);
      window.addEventListener("pagehide", handleBeforeUnload);
    }

    return () => {
      clearTimeout(timer);
      if (idleId !== null && typeof window !== "undefined" && "cancelIdleCallback" in window) {
        (window as any).cancelIdleCallback(idleId);
      }
      if (typeof window !== "undefined") {
        window.removeEventListener("beforeunload", handleBeforeUnload);
        window.removeEventListener("pagehide", handleBeforeUnload);
      }
    };
  }, [
    elements,
    clips,
    uploadedMedia,
    aspectRatio,
    projectName,
    totalDuration,
    currentProject,
    captionCues,
    transcriptWords,
    captionStyleId,
    timelineComments,
  ]);

  const deletedMediaNamesRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const pid = currentProject?.id;
    if (!pid) return;
    try {
      const raw = localStorage.getItem(`loupe_deleted_media_${pid}`);
      if (raw) {
        const arr = JSON.parse(raw) as string[];
        deletedMediaNamesRef.current = new Set(arr);
      }
    } catch {
      // ignore
    }
  }, [currentProject?.id]);

  // Live two-way sync: reload external edits to .loupe/timeline.tsx (on focus + 800ms poll)
  useEffect(() => {
    if (typeof window === "undefined" || !(window as any).__TAURI_INTERNALS__) return;
    const pid = currentProject?.id;
    if (!pid) return;
    let inFlight = false;
    let cancelled = false;

    const syncFromDisk = () => {
      if (inFlight || cancelled) return;
      inFlight = true;
      void readLoupeText("timeline.tsx", { projectId: pid })
        .then((tsx) => {
          if (cancelled || !tsx || !tsx.includes("</timeline>")) return;
          const diskBody = stripRevFromTsx(tsx);
          if (lastDiskBodyRef.current === null) {
            lastDiskBodyRef.current = diskBody;
            if (lastEditorBodyRef.current === null) {
              lastEditorBodyRef.current = diskBody;
            }
            return;
          }
          if (diskBody === lastDiskBodyRef.current) return;
          lastDiskBodyRef.current = diskBody;
          if (diskBody === lastEditorBodyRef.current) return;

          const parsed = parseTimelineTsx(tsx, clipsRef.current);
          if (parsed.clips.length === 0 && clipsRef.current.length > 0 && tsx.includes("<video")) {
            return;
          }
          for (const c of parsed.clips) {
            if (c.motionTransition) {
              const mt = c.motionTransition as any;
              if (typeof mt.duration !== "number" || !Number.isFinite(mt.duration)) {
                mt.duration = 0.8;
              }
              if (!mt.shortLabel) {
                mt.shortLabel = String(mt.name || mt.presetId || "MT").slice(0, 3).toUpperCase();
              }
            }
          }
          lastEditorBodyRef.current = diskBody;
          recordHistory("AI Edit (timeline.tsx)");
          if (typeof parsed.revision === "number") {
            lastSavedRevisionRef.current = Math.max(lastSavedRevisionRef.current, parsed.revision);
            setCurrentProject((prev) => (prev ? { ...prev, revision: parsed.revision } : prev));
          }
          setElements(timelineClipsToElements(parsed.clips));
          setAspectRatio(parsed.aspectRatio);
          console.info("[Editor] Synced external timeline.tsx edit into editor:", {
            clipsCount: parsed.clips.length,
            aspectRatio: parsed.aspectRatio,
            revision: parsed.revision,
          });
        })
        .finally(() => {
          inFlight = false;
        });

      void listLoupeMediaFiles({ projectId: pid }).then((diskFiles) => {
        if (cancelled) return;
        setUploadedMedia((prev) => {
          const diskNames = new Set(diskFiles.map((f) => f.name));
          const existingNames = new Set(prev.map((m) => m.name));
          const missing = diskFiles.filter(
            (f) => !existingNames.has(f.name) && !deletedMediaNamesRef.current.has(f.name)
          );
          const kept = prev.filter((m) => !m.id.startsWith("disk_") || diskNames.has(m.name));
          if (missing.length === 0 && kept.length === prev.length) return prev;
          const added: UploadedMedia[] = missing.map((f) => ({
            id: `disk_${f.name}_${Date.now().toString(36)}`,
            name: f.name,
            type: f.type,
            url: isTauriRuntime() ? f.relPath : resolveBrowserLoupeFileUrl(f.relPath),
            filePath: f.relPath,
            duration: f.type === "image" ? 5 : 10,
          }));
          return [...kept, ...added];
        });
      });
    };

    syncFromDisk();
    const pollIfVisible = () => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      syncFromDisk();
    };
    window.addEventListener("focus", syncFromDisk);
    const interval = setInterval(pollIfVisible, 2500);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", syncFromDisk);
      clearInterval(interval);
    };
  }, [currentProject?.id]);

  // Two-way sync for categorized Templates Library (Loupe <-> Templates folder)
  useEffect(() => {
    if (typeof window === "undefined" || !(window as any).__TAURI_INTERNALS__) return;
    const controller = new TemplateLibrarySyncController(createTauriTemplateStorageAdapter());
    void controller.exportNow();

    const onLocalPresetChange = () => controller.scheduleExport(300);
    const events = [
      "custom-video-effects-updated",
      "custom-caption-presets-updated",
      "custom-text-effects-updated",
    ];
    for (const evt of events) {
      window.addEventListener(evt, onLocalPresetChange);
    }

    const poll = setInterval(() => {
      void controller.syncFromStorage().then((res) => {
        if (res && res.importedCount > 0) {
          console.info("[Editor] Reloaded external templates into Loupe:", res);
        }
        if (res && res.errors.length > 0) {
          console.warn("[Editor] Template reload warnings:", res.errors);
        }
      });
    }, 1500);

    return () => {
      controller.dispose();
      clearInterval(poll);
      for (const evt of events) {
        window.removeEventListener(evt, onLocalPresetChange);
      }
    };
  }, []);

  // Listen to native macOS / OS menu actions
  useEffect(() => {
    if (typeof window !== "undefined" && (window as any).__TAURI_INTERNALS__) {
      import("@tauri-apps/api/event").then(({ listen }) => {
        const unlisten = listen<string>("menu_action", (event) => {
          if (event.payload === "play_pause") {
            setIsPlaying((p) => !p);
          } else if (event.payload === "undo") {
            handleUndo();
          } else if (event.payload === "redo") {
            handleRedo();
          } else if (event.payload === "toggle_left_sidebar") {
            setIsLeftCollapsed((p) => !p);
          } else if (event.payload === "toggle_timeline") {
            setIsTimelineCollapsed((p) => !p);
          } else if (event.payload === "toggle_right_sidebar") {
            setIsRightCollapsed((p) => !p);
          } else if (event.payload === "view_projects") {
            navigate({ to: "/" });
          } else if (event.payload === "view_settings") {
            navigate({ to: "/settings" });
          } else if (event.payload === "export") {
            setIsExportModalOpen(true);
          }
        });
        return () => {
          unlisten.then((fn) => fn());
        };
      });
    }
  }, [navigate, handleUndo, handleRedo]);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioPoolRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const pendingAudioMetaRef = useRef<Set<string>>(new Set());

  const syncAudioPool = useCallback(
    (
      time: number,
      currentClips: TimelineClip[],
      playing: boolean,
      seekImmediate = false
    ): { primaryClip: TimelineClip | null; primaryEl: HTMLAudioElement | null; activeAudioClips: TimelineClip[] } => {
      const pool = audioPoolRef.current;
      const activeAudioClips = currentClips.filter(
        (c) =>
          c.type === "audio" &&
          Boolean(c.url) &&
          time >= c.start - 0.005 &&
          time < c.start + c.duration
      );
      const activeIds = new Set(activeAudioClips.map((c) => c.id));

      for (const [clipId, el] of pool.entries()) {
        if (!activeIds.has(clipId) || !playing) {
          if (!el.paused) el.pause();
          pendingAudioMetaRef.current.delete(clipId);
        }
      }

      let primaryEl: HTMLAudioElement | null = null;
      const driftThreshold = seekImmediate ? 0.02 : 0.35;

      for (const clip of activeAudioClips) {
        const el = pool.get(clip.id);
        if (!el) continue;
        if (!primaryEl) primaryEl = el;

        const audioSpeed = clip.speed && clip.speed > 0 ? clip.speed : 1.0;
        if (el.playbackRate !== audioSpeed) {
          el.playbackRate = audioSpeed;
          el.defaultPlaybackRate = audioSpeed;
        }
        if ("preservesPitch" in el) (el as any).preservesPitch = true;

        const trackState = timelineTracksRef.current.find((t) => t.id === clip.trackId);
        const trackMuted = Boolean(trackState?.muted || trackState?.hidden);
        const targetMuted = Boolean(clip.muted) || trackMuted;
        if (el.muted !== targetMuted) {
          el.muted = targetMuted;
        }

        if (!targetMuted) {
          const audioDuckMult =
            computeTrackDuckMultiplier({
              trackId: clip.trackId,
              time,
              clips: currentClips,
              tracks: timelineTracksRef.current,
              duckDb: duckDbRef.current,
            }) * computeClipFadeMultiplier(clip, time);
          const targetVol = Math.max(0, Math.min(1, (clip.volume ?? 1.0) * audioDuckMult));
          if (Math.abs(el.volume - targetVol) > 0.001) {
            el.volume = targetVol;
          }
        }

        const mediaOffset = clip.offset || 0;
        const desiredAudio = Math.max(0, (time - clip.start) * audioSpeed + mediaOffset);

        if (playing) {
          if (el.readyState >= 1) {
            pendingAudioMetaRef.current.delete(clip.id);
            if (Math.abs(el.currentTime - desiredAudio) > driftThreshold && !el.seeking) {
              el.currentTime = desiredAudio;
            }
            if (el.paused) {
              el.play().catch(() => {});
            }
          } else if (!pendingAudioMetaRef.current.has(clip.id)) {
            pendingAudioMetaRef.current.add(clip.id);
            el.addEventListener(
              "loadedmetadata",
              () => {
                pendingAudioMetaRef.current.delete(clip.id);
                if (!isPlayingRef.current) return;
                const liveTime = currentTimeRef.current;
                if (liveTime < clip.start - 0.005 || liveTime >= clip.start + clip.duration) return;
                const liveDesired = Math.max(0, (liveTime - clip.start) * audioSpeed + mediaOffset);
                if (Math.abs(el.currentTime - liveDesired) > 0.03) {
                  el.currentTime = liveDesired;
                }
                if (el.paused) {
                  el.play().catch(() => {});
                }
              },
              { once: true }
            );
          }
        } else if (el.readyState >= 1 && Math.abs(el.currentTime - desiredAudio) > 0.04) {
          el.currentTime = desiredAudio;
        }
      }

      return {
        primaryClip: activeAudioClips[0] ?? null,
        primaryEl,
        activeAudioClips,
      };
    },
    []
  );

  useEffect(() => {
    return () => {
      for (const el of audioPoolRef.current.values()) {
        el.pause();
        el.removeAttribute("src");
      }
      audioPoolRef.current.clear();
    };
  }, []);

  // Play / Pause state transition (Zero re-rendering overhead during 60fps playback)
  useEffect(() => {
    const video = videoRef.current;

    if (isPlaying) {
      const cur = currentTimeRef.current;
      setPlaybackTime(cur);
      setSkimmerTime(null);
      timelineSync.updateTimelineState(cur, "playback", true);
      const currentClips = clipsRef.current;
      const activeVideo = findPrimaryVideoClip(currentClips, cur);
      const { activeAudioClips } = syncAudioPool(cur, currentClips, true, true);

      if (video && activeVideo) {
        lastVideoClipIdRef.current = activeVideo.id;
        const videoSpeed = resolveClipSpeedAtTime(activeVideo, cur);
        if (video.playbackRate !== videoSpeed) {
          video.playbackRate = videoSpeed;
          video.defaultPlaybackRate = videoSpeed;
        }
        if ("preservesPitch" in video) (video as any).preservesPitch = true;
        const desiredVideoTime = resolveClipSourceTime(activeVideo, cur);
        if (video.readyState >= 1 && Math.abs(video.currentTime - desiredVideoTime) > 0.08) {
          video.currentTime = desiredVideoTime;
        }
        const hasLinkedAudio = activeAudioClips.some(
          (a) => a.url === activeVideo.url || (a.filePath && a.filePath === activeVideo.filePath)
        );
        const videoTrackMuted = Boolean(
          timelineTracksRef.current.find((t) => t.id === activeVideo.trackId)?.muted
        );
        const targetMuted = hasLinkedAudio || Boolean(activeVideo.muted) || videoTrackMuted;
        if (video.muted !== targetMuted) {
          video.muted = targetMuted;
        }
        if (!targetMuted) {
          const duckMult =
            computeTrackDuckMultiplier({
              trackId: activeVideo.trackId,
              time: cur,
              clips: currentClips,
              tracks: timelineTracksRef.current,
              duckDb: duckDbRef.current,
            }) * computeClipFadeMultiplier(activeVideo, cur);
          const targetVol = Math.max(0, Math.min(1, (activeVideo.volume ?? 1.0) * duckMult));
          if (Math.abs(video.volume - targetVol) > 0.001) {
            video.volume = targetVol;
          }
        }
        if (video.paused) {
          video.play().catch(() => {});
        }
      }
    } else {
      if (video && !video.paused) video.pause();
      syncAudioPool(currentTimeRef.current, clipsRef.current, false);
      lastVideoClipIdRef.current = null;
      const pausedAt = wasPlayingRef.current ? getPlaybackTime() : currentTimeRef.current;
      wasPlayingRef.current = false;
      currentTimeRef.current = pausedAt;
      setPlaybackTime(pausedAt);
      setCurrentTime(pausedAt);
      timelineSync.updateTimelineState(pausedAt, "scrub", false);
    }
    if (isPlaying) {
      wasPlayingRef.current = true;
    }
  }, [isPlaying, syncAudioPool]);

  // Keep centralized TimelineSyncEngine synchronized with clip edits, speed changes, splits, trims, and undo/redo
  useEffect(() => {
    timelineSync.setClips(clips);
  }, [clips]);

  // Live stable references for playback and sync
  const wasPlayingRef = useRef(isPlaying);
  const currentTimeRef = useRef(currentTime);
  if (!isPlaying && !wasPlayingRef.current) {
    currentTimeRef.current = currentTime;
  }

  const clipsRef = useRef(clips);
  clipsRef.current = clips;

  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;

  const lastVideoClipIdRef = useRef<string | null>(null);

  // Unified Seek Handler: instantly seeks both <video> and <audio> elements
  const handleSeek = useCallback(
    (timeOrFn: number | ((prev: number) => number)) => {
      const targetTime =
        typeof timeOrFn === "function"
          ? Math.max(0, Math.min(totalDuration, timeOrFn(currentTimeRef.current)))
          : Math.max(0, Math.min(totalDuration, timeOrFn));

      currentTimeRef.current = targetTime;
      setPlaybackTime(targetTime);
      setCurrentTime(targetTime);
      const video = videoRef.current;
      const currentClips = clipsRef.current;

      const activeVideoClip = findPrimaryVideoClip(currentClips, targetTime);
      const { activeAudioClips } = syncAudioPool(targetTime, currentClips, isPlayingRef.current, true);

      if (video) {
        if (activeVideoClip) {
          lastVideoClipIdRef.current = activeVideoClip.id;
          const clipSpeed = resolveClipSpeedAtTime(activeVideoClip, targetTime);
          const localTime = resolveClipSourceTime(activeVideoClip, targetTime);
          const mediaKey = resolveMediaIdentity(activeVideoClip);
          const clipFps = activeVideoClip.fps ?? 30;
          coalescedSeekVideo(video, localTime, (v, settled) => {
            void videoFrameCache.captureFromVideo(v, mediaKey, settled, clipFps);
          });
          video.playbackRate = clipSpeed;
          video.defaultPlaybackRate = clipSpeed;
          if ("preservesPitch" in video) (video as any).preservesPitch = true;
          const hasLinkedAudio = activeAudioClips.some(
            (a) => a.url === activeVideoClip.url || (a.filePath && a.filePath === activeVideoClip.filePath)
          );
          const videoTrackMuted = Boolean(
            timelineTracksRef.current.find((t) => t.id === activeVideoClip.trackId)?.muted
          );
          video.muted = hasLinkedAudio || Boolean(activeVideoClip.muted) || videoTrackMuted;
          if (!video.muted) {
            const duckMult =
              computeTrackDuckMultiplier({
                trackId: activeVideoClip.trackId,
                time: targetTime,
                clips: currentClips,
                tracks: timelineTracksRef.current,
                duckDb: duckDbRef.current,
              }) * computeClipFadeMultiplier(activeVideoClip, targetTime);
            video.volume = Math.max(0, Math.min(1, (activeVideoClip.volume ?? 1.0) * duckMult));
          }
        } else {
          lastVideoClipIdRef.current = null;
        }
      }

      timelineSync.updateTimelineState(
        targetTime,
        isPlayingRef.current ? "playback" : "scrub",
        isPlayingRef.current
      );
    },
    [totalDuration, syncAudioPool]
  );

  // Real-time hover skimming preview: seeks video frame point-by-point as cursor glides on timeline
  const handleHoverSeek = useCallback(
    (time: number | null) => {
      if (isPlaying) return;
      setSkimmerTime(time);

      const targetTime = time !== null ? time : currentTimeRef.current;
      const video = videoRef.current;
      if (video) {
        const currentClips = clipsRef.current;
        const activeVideoClip = findPrimaryVideoClip(currentClips, targetTime);

        if (activeVideoClip) {
          const localTime = resolveClipSourceTime(activeVideoClip, targetTime);
          const clipSpeed = resolveClipSpeedAtTime(activeVideoClip, targetTime);
          const mediaKey = resolveMediaIdentity(activeVideoClip);
          const clipFps = activeVideoClip.fps ?? 30;
          video.playbackRate = clipSpeed;
          video.defaultPlaybackRate = clipSpeed;
          coalescedSeekVideo(video, localTime, (v, settled) => {
            void videoFrameCache.captureFromVideo(v, mediaKey, settled, clipFps);
          });
        } else if (activeVideoUrl) {
          coalescedSeekVideo(video, Math.min(video.duration || targetTime, targetTime));
        }
      }
      timelineSync.updateTimelineState(targetTime, time !== null ? "hover" : "scrub", false);
    },
    [isPlaying, activeVideoUrl]
  );

  // Scrubbing/Seeking/Hover sync effect (Runs when PAUSED to keep elements aligned)
  useEffect(() => {
    if (isPlaying) return; // Active playback is driven by RAF loop

    const effectiveTime = skimmerTime !== null ? skimmerTime : currentTime;
    const video = videoRef.current;

    const activeVideoClip = findPrimaryVideoClip(clips, effectiveTime);
    const { activeAudioClips } = syncAudioPool(effectiveTime, clips, false);

    if (video) {
      if (activeVideoClip) {
        const clipSpeed = resolveClipSpeedAtTime(activeVideoClip, effectiveTime);
        const localTime = resolveClipSourceTime(activeVideoClip, effectiveTime);
        const mediaKey = resolveMediaIdentity(activeVideoClip);
        const clipFps = activeVideoClip.fps ?? 30;
        if (Math.abs(video.currentTime - localTime) > 0.008) {
          coalescedSeekVideo(video, localTime, (v, settled) => {
            void videoFrameCache.captureFromVideo(v, mediaKey, settled, clipFps);
          });
        }
        if (video.playbackRate !== clipSpeed) {
          video.playbackRate = clipSpeed;
          video.defaultPlaybackRate = clipSpeed;
        }
        const hasLinkedAudio = activeAudioClips.some(
          (a) => a.url === activeVideoClip.url || (a.filePath && a.filePath === activeVideoClip.filePath)
        );
        const videoTrackMuted = Boolean(
          timelineTracksRef.current.find((t) => t.id === activeVideoClip.trackId)?.muted
        );
        video.muted = hasLinkedAudio || Boolean(activeVideoClip.muted) || videoTrackMuted;
        if (!video.muted) {
          const duckMult =
            computeTrackDuckMultiplier({
              trackId: activeVideoClip.trackId,
              time: effectiveTime,
              clips,
              tracks: timelineTracksRef.current,
              duckDb: duckDbRef.current,
            }) * computeClipFadeMultiplier(activeVideoClip, effectiveTime);
          video.volume = Math.max(0, Math.min(1, (activeVideoClip.volume ?? 1.0) * duckMult));
        }
      }
    }

    timelineSync.updateTimelineState(
      effectiveTime,
      skimmerTime !== null ? "hover" : "scrub",
      false
    );
  }, [currentTime, skimmerTime, isPlaying, clips, syncAudioPool]);

  // Ultra-Smooth 60fps Hardware Clock & Continuous Audio Sync
  useEffect(() => {
    if (!isPlaying) return;

    let frameId: number;
    let lastTime = performance.now();

    const tick = (now: number) => {
      const video = videoRef.current;
      const cur = currentTimeRef.current;
      const currentClips = clipsRef.current;

      const activeVideoClip = findPrimaryVideoClip(currentClips, cur);
      const { primaryClip: activeAudioClip, primaryEl: audio, activeAudioClips } = syncAudioPool(
        cur,
        currentClips,
        true
      );

      // Handle video visual & embedded audio playback
      if (video) {
        if (activeVideoClip) {
          const clipSpeed = resolveClipSpeedAtTime(activeVideoClip, cur);
          const hasLinkedAudio = activeAudioClips.some(
            (a) => a.url === activeVideoClip.url || (a.filePath && a.filePath === activeVideoClip.filePath)
          );
          const videoTrackMuted = Boolean(
            timelineTracksRef.current.find((t) => t.id === activeVideoClip.trackId)?.muted
          );
          const targetMuted = hasLinkedAudio || Boolean(activeVideoClip.muted) || videoTrackMuted;
          if (video.muted !== targetMuted) {
            video.muted = targetMuted;
          }
          if (!targetMuted) {
            const duckMult =
              computeTrackDuckMultiplier({
                trackId: activeVideoClip.trackId,
                time: cur,
                clips: currentClips,
                tracks: timelineTracksRef.current,
                duckDb: duckDbRef.current,
              }) * computeClipFadeMultiplier(activeVideoClip, cur);
            const targetVol = Math.max(0, Math.min(1, (activeVideoClip.volume ?? 1.0) * duckMult));
            if (Math.abs(video.volume - targetVol) > 0.001) {
              video.volume = targetVol;
            }
          }
          const desired = resolveClipSourceTime(activeVideoClip, cur);

          if (video.readyState >= 2 && !video.seeking) {
            if (lastVideoClipIdRef.current !== activeVideoClip.id) {
              lastVideoClipIdRef.current = activeVideoClip.id;
              if (Math.abs(video.currentTime - desired) > 0.03) {
                video.currentTime = desired;
              }
              if (video.playbackRate !== clipSpeed) {
                video.playbackRate = clipSpeed;
                video.defaultPlaybackRate = clipSpeed;
              }
              if (video.paused) video.play().catch(() => {});
            } else if (video.paused) {
              if (Math.abs(video.currentTime - desired) > 0.03) {
                video.currentTime = desired;
              }
              video.play().catch(() => {});
            } else {
              const vDrift = video.currentTime - desired;
              if (Math.abs(vDrift) > 0.35) {
                // Large drift (jump/cut): perform a clean seek
                video.currentTime = desired;
              }
              if (video.playbackRate !== clipSpeed) {
                video.playbackRate = clipSpeed;
                video.defaultPlaybackRate = clipSpeed;
              }
            }
          }
        } else {
          if (!video.paused) video.pause();
          lastVideoClipIdRef.current = null;
        }
      }

      // Smooth monotonic rAF clock for 60/120fps motion & UI updates; softly phase-lock to media clock
      const deltaSec = Math.max(0, Math.min(0.1, (now - lastTime) / 1000));
      let nextTime = currentTimeRef.current + deltaSec;

      if (audio && !audio.paused && activeAudioClip && Number.isFinite(audio.currentTime) && !audio.seeking) {
        const audioSpeed = activeAudioClip.speed && activeAudioClip.speed > 0 ? activeAudioClip.speed : 1.0;
        const mediaOffset = activeAudioClip.offset || 0;
        const audioTarget = activeAudioClip.start + Math.max(0, (audio.currentTime - mediaOffset) / audioSpeed);
        const drift = audioTarget - nextTime;
        if (Math.abs(drift) > 0.18) {
          nextTime = audioTarget;
        } else if (Math.abs(drift) > 0.03) {
          nextTime += drift * 0.12;
        }
      } else if (video && !video.paused && activeVideoClip && Number.isFinite(video.currentTime) && !video.seeking) {
        const videoTarget = resolveTimelineTimeFromSourceTime(activeVideoClip, video.currentTime);
        const drift = videoTarget - nextTime;
        if (Math.abs(drift) > 0.2) {
          nextTime = videoTarget;
        } else if (Math.abs(drift) > 0.04) {
          nextTime += drift * 0.1;
        }
      }

      if (nextTime >= totalDuration) {
        setIsPlaying(false);
        handleSeek(0);
        return;
      }
      currentTimeRef.current = nextTime;
      setPlaybackTime(nextTime);
      timelineSync.updateTimelineState(nextTime, "playback", true);

      lastTime = now;
      frameId = requestAnimationFrame(tick);
    };

    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [isPlaying, totalDuration, handleSeek]);

  const handleUploadFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const fileList = Array.from(files);

    // Inspect in parallel batches of 4 to avoid sequential blocking & redundant re-renders
    const CONCURRENCY = 4;
    const imported: UploadedMedia[] = [];
    for (let i = 0; i < fileList.length; i += CONCURRENCY) {
      const batch = fileList.slice(i, i + CONCURRENCY);
      const results = await Promise.all(batch.map((file) => inspectMediaFile(file)));
      imported.push(...results);
    }

    if (imported.length === 0) return;
    setUploadedMedia((prev) => [...prev, ...imported]);

    // If no active media preview, preview the first imported asset
    setActiveVideoUrl((current) => {
      if (!current) {
        setActiveMediaItem(imported[0]);
        return imported[0].url;
      }
      return current;
    });

    toast.success(
      imported.length === 1
        ? `Imported "${imported[0].name}" to Media Pool`
        : `Imported ${imported.length} assets to Media Pool`
    );
  };

  const handleSelectMedia = (m: UploadedMedia) => {
    setActiveVideoUrl(m.url);
    setActiveMediaItem(m);
  };

  const formatTimeSeconds = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    const ms = Math.floor((seconds % 1) * 100);
    return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}.${ms
      .toString()
      .padStart(2, "0")}`;
  };

  const handleAddToTimeline = (m: UploadedMedia) => {
    recordHistory("Add Clip to Timeline");
    const isVideo = m.type === "video";
    const isAudio = m.type === "audio";
    const isImage = m.type === "image";

    const clipDuration = Number.isFinite(m.duration) && m.duration > 0 ? m.duration : (isAudio ? 10.0 : 5.0);

    // Collision check helper on a specific track
    const hasCollision = (tId: string, time: number, dur: number) => {
      return clips.some((c) => {
        const cTrack = c.trackId || (c.type === "audio" ? "a1" : "v1");
        if (cTrack !== tId) return false;
        return time < c.start + c.duration && time + dur > c.start;
      });
    };

    // Determine target track and start time
    let insertTime = Number.isFinite(currentTime) && currentTime >= 0 ? Number(currentTime.toFixed(2)) : 0;
    let targetVTrack = "v1";
    let targetATrack = "a1";

    if (isVideo || isImage) {
      if (!hasCollision("v1", insertTime, clipDuration)) {
        targetVTrack = "v1";
      } else if (!hasCollision("v2", insertTime, clipDuration)) {
        targetVTrack = "v2";
      } else {
        // Both tracks occupied at currentTime: append right after the last visual clip
        const visualClips = clips.filter((c) => !c.trackId || c.trackId.startsWith("v"));
        const lastEnd = visualClips.length > 0 ? Math.max(...visualClips.map((c) => c.start + c.duration)) : 0;
        insertTime = Number(lastEnd.toFixed(2));
        targetVTrack = "v1";
      }
    }

    if (isVideo || isAudio) {
      if (!hasCollision("a1", insertTime, clipDuration)) {
        targetATrack = "a1";
      } else if (!hasCollision("a2", insertTime, clipDuration)) {
        targetATrack = "a2";
      } else {
        const audioClips = clips.filter((c) => c.trackId?.startsWith("a"));
        const lastEnd = audioClips.length > 0 ? Math.max(...audioClips.map((c) => c.start + c.duration)) : 0;
        if (!isVideo) {
          insertTime = Number(lastEnd.toFixed(2));
        }
        targetATrack = "a1";
      }
    }

    const createdClips: TimelineClip[] = [];

    if (isVideo) {
      const vidId = `vid_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
      const shouldSeparateAudio = m.hasAudio !== false;
      const audId = shouldSeparateAudio
        ? `aud_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`
        : undefined;

      createdClips.push({
        id: vidId,
        name: m.name,
        start: insertTime,
        duration: clipDuration,
        trackId: targetVTrack,
        color: "#3b82f6",
        url: m.url,
        thumbnailUrl: m.thumbnailUrl,
        filePath: m.filePath,
        muted: shouldSeparateAudio,
        ...(audId ? { linkedClipId: audId } : {}),
        type: "video",
      });

      if (shouldSeparateAudio && audId) {
        const audioUrl = m.extractedAudioUrl || m.url;
        const audioPath = m.extractedAudioPath || m.filePath;
        createdClips.push({
          id: audId,
          name: `${m.name.replace(/\.[^/.]+$/, "")} (Audio MP3)`,
          start: insertTime,
          duration: clipDuration,
          trackId: targetATrack,
          color: "#10b981",
          url: audioUrl,
          filePath: audioPath,
          linkedClipId: vidId,
          type: "audio",
        });
      }

      if (shouldSeparateAudio && audId && !m.extractedAudioUrl && typeof window !== "undefined" && (window as any).__TAURI_INTERNALS__) {
        void (async () => {
          try {
            let sourcePath = m.filePath || "";
            if (!sourcePath && m.url?.startsWith("blob:")) {
              const res = await fetch(m.url);
              const blob = await res.blob();
              sourcePath = (await persistMediaToLoupeBundle(m.id, m.name, { blob })) || "";
              if (sourcePath) {
                setClips((prev) =>
                  prev.map((c) => (c.id === vidId ? { ...c, filePath: sourcePath } : c))
                );
                setUploadedMedia((prev) =>
                  prev.map((u) => (u.id === m.id ? { ...u, filePath: sourcePath } : u))
                );
              }
            }
            if (!sourcePath) return;
            const extracted = await extractAndPersistVideoAudioToLoupe(
              m.id,
              sourcePath,
              m.duration || 0,
              m.sampleRate || 44100,
              m.channels || 2
            );
            if (extracted) {
              setClips((prev) =>
                prev.map((c) =>
                  c.id === audId ? { ...c, url: extracted.mp3Url, filePath: extracted.finalPath } : c
                )
              );
              setUploadedMedia((prev) =>
                prev.map((u) =>
                  u.id === m.id
                    ? { ...u, extractedAudioUrl: extracted.mp3Url, extractedAudioPath: extracted.finalPath }
                    : u
                )
              );
            }
          } catch (err) {
            console.warn("Background MP3 extraction error:", err);
          }
        })();
      }
    } else {
      const targetTrack = isAudio ? targetATrack : targetVTrack;
      createdClips.push({
        id: `clip_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        name: m.name,
        start: insertTime,
        duration: clipDuration,
        trackId: targetTrack,
        color: isImage ? "#8b5cf6" : "#10b981",
        url: m.url,
        thumbnailUrl: m.thumbnailUrl,
        filePath: m.filePath,
        type: m.type,
      });
    }

    setClips((prev) => [...prev, ...createdClips]);
    setSelectedClipId(createdClips[0].id);

    // Immediately activate preview and seek playhead to the new clip
    setActiveVideoUrl(m.url);
    setActiveMediaItem(m);
    handleSeek(insertTime);
  };
  handleAddToTimelineRef.current = handleAddToTimeline;

  const handleAddMediaClipAt = (m: UploadedMedia | any, trackId: string, time: number) => {
    const validTime = Number.isFinite(time) && time >= 0 ? Number(time.toFixed(2)) : 0;
    if (m?.kind === "effect-preset" && m.preset) {
      handleAddEffectClip(m.preset, { startTime: validTime, trackId });
      return;
    }
    if (m?.kind === "text-preset" && m.preset) {
      handleAddTextClip(m.preset, { startTime: validTime, trackId });
      return;
    }
    if (m?.kind === "scene-template" && m.id) {
      handleAddSceneTemplate(m.id, { startTime: validTime, trackId: "scene" });
      return;
    }
    recordHistory("Add Clip to Timeline");
    const isVideo = m.type === "video";
    const isAudio = m.type === "audio";
    const isImage = m.type === "image";
    const clipDuration = Number.isFinite(m.duration) && m.duration > 0 ? m.duration : (isAudio ? 10.0 : 5.0);

    // Resolve dynamic track names like "new-video", "new-video-bottom", "new-audio", "new-scene", etc.
    let resolvedTrackId = trackId;
    if (resolvedTrackId === "new-video" || resolvedTrackId === "new-video-bottom") {
      const videoTrackNums = clips
        .map((c) => c.trackId)
        .filter((id) => id?.startsWith("v"))
        .map((id) => parseInt(id.replace("v", ""), 10))
        .filter((n) => !isNaN(n));
      const maxVideoNum = videoTrackNums.length > 0 ? Math.max(...videoTrackNums) : 1;
      resolvedTrackId = `v${maxVideoNum + 1}`;
    } else if (resolvedTrackId === "new-audio") {
      const audioTrackNums = clips
        .map((c) => c.trackId)
        .filter((id) => id?.startsWith("a"))
        .map((id) => parseInt(id.replace("a", ""), 10))
        .filter((n) => !isNaN(n));
      const maxAudioNum = audioTrackNums.length > 0 ? Math.max(...audioTrackNums) : 1;
      resolvedTrackId = `a${maxAudioNum + 1}`;
    } else if (resolvedTrackId === "new-scene") {
      resolvedTrackId = "scene";
    } else if (resolvedTrackId === "new-effect") {
      const fxNums = clips
        .map((c) => c.trackId)
        .filter((id) => id?.startsWith("fx"))
        .map((id) => parseInt(id.replace("fx", ""), 10))
        .filter((n) => !isNaN(n));
      resolvedTrackId = `fx${(fxNums.length > 0 ? Math.max(...fxNums) : 0) + 1}`;
    } else if (resolvedTrackId === "new-text") {
      const textNums = clips
        .map((c) => c.trackId)
        .filter((id) => id?.startsWith("text"))
        .map((id) => parseInt(id.replace("text", ""), 10))
        .filter((n) => !isNaN(n));
      resolvedTrackId = `text${(textNums.length > 0 ? Math.max(...textNums) : 0) + 1}`;
    } else if (resolvedTrackId === "new-caption") {
      const capNums = clips
        .map((c) => c.trackId)
        .filter((id) => id?.startsWith("captions"))
        .map((id) => parseInt(id.replace("captions", ""), 10))
        .filter((n) => !isNaN(n));
      resolvedTrackId = `captions${(capNums.length > 0 ? Math.max(...capNums) : 0) + 1}`;
    }

    const createdClips: TimelineClip[] = [];

    if (isVideo) {
      const preferredVTrack = resolveCompatibleTrackId({
        nodeType: "video",
        preferredTrackId: resolvedTrackId,
        tracks: timelineTracks,
      });
      const vidId = `vid_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
      const shouldSeparateAudio = m.hasAudio !== false;
      const audId = shouldSeparateAudio
        ? `aud_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`
        : undefined;

      let resolvedStart = validTime;
      setClips((prev) => {
        const placedVideo = resolveNonOverlappingTrackAndStart({
          clips: prev,
          tracks: timelineTracks,
          nodeType: "video",
          preferredTrackId: preferredVTrack,
          desiredStart: validTime,
          duration: clipDuration,
        });
        resolvedStart = placedVideo.start;
        const vTrack = placedVideo.trackId;
        const vNum = vTrack.replace("v", "") || "1";
        const preferredATrack = `a${vNum}`;
        const placedAudio = shouldSeparateAudio
          ? resolveNonOverlappingTrackAndStart({
              clips: prev,
              tracks: timelineTracks,
              nodeType: "audio",
              preferredTrackId: preferredATrack,
              desiredStart: resolvedStart,
              duration: clipDuration,
            })
          : null;
        const nextBatch: TimelineClip[] = [
          {
            id: vidId,
            name: m.name,
            start: resolvedStart,
            duration: clipDuration,
            trackId: vTrack,
            color: "#3b82f6",
            url: m.url,
            thumbnailUrl: m.thumbnailUrl,
            filePath: m.filePath,
            muted: shouldSeparateAudio,
            ...(audId ? { linkedClipId: audId } : {}),
            type: "video",
          },
        ];
        if (shouldSeparateAudio && audId && placedAudio) {
          const audioUrl = m.extractedAudioUrl || m.url;
          const audioPath = m.extractedAudioPath || m.filePath;
          nextBatch.push({
            id: audId,
            name: `${m.name.replace(/\.[^/.]+$/, "")} (Audio MP3)`,
            start: placedAudio.start,
            duration: clipDuration,
            trackId: placedAudio.trackId,
            color: "#10b981",
            url: audioUrl,
            filePath: audioPath,
            linkedClipId: vidId,
            type: "audio",
          });
        }
        return [...prev, ...nextBatch];
      });
      setSelectedClipId(vidId);
      setActiveVideoUrl(m.url);
      setActiveMediaItem(m);
      handleSeek(resolvedStart);

      // Extract MP3 in background if not already extracted
      if (shouldSeparateAudio && audId && !m.extractedAudioUrl && typeof window !== "undefined" && (window as any).__TAURI_INTERNALS__) {
        void (async () => {
          try {
            let sourcePath = m.filePath || "";
            if (!sourcePath && m.url?.startsWith("blob:")) {
              const res = await fetch(m.url);
              const blob = await res.blob();
              sourcePath = (await persistMediaToLoupeBundle(m.id, m.name, { blob })) || "";
              if (sourcePath) {
                setClips((prev) =>
                  prev.map((c) => (c.id === vidId ? { ...c, filePath: sourcePath } : c))
                );
                setUploadedMedia((prev) =>
                  prev.map((u) => (u.id === m.id ? { ...u, filePath: sourcePath } : u))
                );
              }
            }
            if (!sourcePath) return;
            const extracted = await extractAndPersistVideoAudioToLoupe(
              m.id,
              sourcePath,
              m.duration || 0,
              m.sampleRate || 44100,
              m.channels || 2
            );
            if (extracted) {
              setClips((prev) =>
                prev.map((c) =>
                  c.id === audId ? { ...c, url: extracted.mp3Url, filePath: extracted.finalPath } : c
                )
              );
              setUploadedMedia((prev) =>
                prev.map((u) =>
                  u.id === m.id
                    ? { ...u, extractedAudioUrl: extracted.mp3Url, extractedAudioPath: extracted.finalPath }
                    : u
                )
              );
            }
          } catch (err) {
            console.warn("Background MP3 extraction error:", err);
          }
        })();
      }
    } else {
      const preferredTrack = resolveCompatibleTrackId({
        nodeType: m.type,
        preferredTrackId: resolvedTrackId,
        tracks: timelineTracks,
      });
      const clipId = `clip_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
      let resolvedStart = validTime;
      setClips((prev) => {
        const placed = resolveNonOverlappingTrackAndStart({
          clips: prev,
          tracks: timelineTracks,
          nodeType: m.type,
          preferredTrackId: preferredTrack,
          desiredStart: validTime,
          duration: clipDuration,
        });
        resolvedStart = placed.start;
        return [
          ...prev,
          {
            id: clipId,
            name: m.name,
            start: placed.start,
            duration: clipDuration,
            trackId: placed.trackId,
            color: isAudio ? "#10b981" : isImage ? "#8b5cf6" : "#3b82f6",
            url: m.url,
            thumbnailUrl: m.thumbnailUrl,
            filePath: m.filePath,
            type: m.type,
          },
        ];
      });
      setSelectedClipId(clipId);
      setActiveVideoUrl(m.url);
      setActiveMediaItem(m);
      handleSeek(resolvedStart);
    }
  };

  const handleAddMediaClipAtClientX = (m: UploadedMedia, trackId: string, clientX: number) => {
    let dropTime = 0;
    if (typeof window !== "undefined" && typeof (window as any).__TIMELINE_TIME_FROM_X__ === "function") {
      dropTime = (window as any).__TIMELINE_TIME_FROM_X__(clientX);
    }
    handleAddMediaClipAt(m, trackId, dropTime);
  };

  const handleDeleteMedia = (id: string) => {
    recordHistory("Delete Media Asset");
    const target = uploadedMedia.find((m) => m.id === id);
    if (!target) return;

    const isMatchingClip = (c: TimelineClip) => {
      if (target.url && c.url === target.url) return true;
      if (target.filePath && c.filePath === target.filePath) return true;
      if (c.name === target.name) return true;
      return false;
    };

    // 1. Remove from Media Pool, IndexedDB, and .loupe/media/ on disk
    const nextUploadedMedia = uploadedMedia.filter((m) => m.id !== id);
    setUploadedMedia(nextUploadedMedia);
    removeAssetBinary(id);
    clearSubjectMaskCache(resolveMediaIdentity(target));
    const diskNamesToDelete = new Set<string>();
    if (target.name) {
      diskNamesToDelete.add(target.name);
      diskNamesToDelete.add(`${target.id}-${sanitizeBundleFilename(target.name, target.id)}`);
    }
    if (target.filePath) {
      const base = target.filePath.split("/").pop();
      if (base) diskNamesToDelete.add(base);
    }
    for (const fileName of diskNamesToDelete) {
      deletedMediaNamesRef.current.add(fileName);
      void deleteLoupeMediaFile(`media/${fileName}`, { projectId: currentProject?.id });
    }
    void deleteMediaBundleArtifacts(target.id, target.name, { projectId: currentProject?.id });
    // Also remove any disk file in .loupe/media/ matching target.id prefix
    void listLoupeMediaFiles({ projectId: currentProject?.id }).then((entries) => {
      for (const entry of entries) {
        if (entry.name === target.name || entry.name.startsWith(`${target.id}-`)) {
          deletedMediaNamesRef.current.add(entry.name);
          void deleteLoupeMediaFile(entry.relPath, { projectId: currentProject?.id });
        }
      }
      if (currentProject?.id) {
        try {
          localStorage.setItem(
            `loupe_deleted_media_${currentProject.id}`,
            JSON.stringify(Array.from(deletedMediaNamesRef.current))
          );
        } catch {
          // ignore
        }
      }
    });
    if (currentProject?.id) {
      try {
        localStorage.setItem(
          `loupe_deleted_media_${currentProject.id}`,
          JSON.stringify(Array.from(deletedMediaNamesRef.current))
        );
      } catch {
        // ignore
      }
    }

    // 2. Cascade delete from Timeline & clear selection for removed clips
    const removedClipIds = new Set(clips.filter(isMatchingClip).map((c) => c.id));
    const nextClips = clips.filter((c) => !isMatchingClip(c));
    setClips(nextClips);

    // Flush project save immediately so reloading never restores deleted media
    if (currentProject) {
      const revision = Math.max(currentProject.revision ?? 0, lastSavedRevisionRef.current) + 1;
      lastSavedRevisionRef.current = revision;
      saveProject({
        ...currentProject,
        schemaVersion: CURRENT_PROJECT_SCHEMA_VERSION,
        revision,
        name: projectName,
        aspectRatio,
        elements,
        clips: nextClips,
        uploadedMedia: nextUploadedMedia,
        captionCues,
        transcriptWords,
        captionStyleId,
        timelineComments,
        duration: totalDuration,
      });
    }
    if (selectedClipId && removedClipIds.has(selectedClipId)) {
      setSelectedClipId(null);
    }
    if (selectedClipIds.length > 0) {
      setSelectedClipIds((prev) => prev.filter((cid) => !removedClipIds.has(cid)));
    }

    // 3. Free video frame bitmaps, AI matte caches, and blob URLs for this asset
    const mediaKey = target.filePath || target.url || target.id || target.name;
    videoFrameCache.clear(mediaKey);
    clearSubjectMaskCache(mediaKey);
    if (target.url && target.url.startsWith("blob:")) {
      URL.revokeObjectURL(target.url);
    }

    // 4. Clear active monitor preview if this media was playing
    if (activeMediaItem?.id === id || activeVideoUrl === target.url) {
      setActiveMediaItem(null);
      setActiveVideoUrl("");
    }
  };

  const handleSplitClip = () => {
    recordHistory("Split Scene");

    // Independent splitting: only split explicitly selected clip(s), or intersecting clips under playhead
    let targetClips: TimelineClip[] = [];
    const activeSelectedIds = selectedClipIds.length > 0 ? selectedClipIds : (selectedClipId ? [selectedClipId] : []);

    if (activeSelectedIds.length > 0) {
      for (const id of activeSelectedIds) {
        const found = clips.find((c) => c.id === id);
        if (found && currentTime > found.start && currentTime < found.start + found.duration) {
          targetClips.push(found);
        }
      }
    }

    if (targetClips.length === 0) {
      targetClips = clips.filter(
        (c) => currentTime > c.start && currentTime < c.start + c.duration
      );
    }

    if (targetClips.length === 0) return;

    const splitTime = currentTime;
    let updatedClips = [...clips];
    let newSelectedId: string | null = null;

    for (const clip of targetClips) {
      const part1Duration = Number((splitTime - clip.start).toFixed(3));
      const part2Duration = Number((clip.duration - part1Duration).toFixed(3));
      if (part1Duration <= 0.02 || part2Duration <= 0.02) continue;

      const part1: TimelineClip = { ...clip, duration: part1Duration };
      const part2: TimelineClip = {
        ...clip,
        id: `${clip.type === "audio" ? "aud" : "vid"}_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        name: `${clip.name.replace(/\s*\(Split\)/g, "")} (Split)`,
        start: Number((clip.start + part1Duration).toFixed(3)),
        duration: part2Duration,
        offset: Number(((clip.offset || 0) + part1Duration).toFixed(3)),
      };

      updatedClips = updatedClips.map((c) => (c.id === clip.id ? part1 : c)).concat(part2);
      if (clip.id === selectedClipId || !newSelectedId) {
        newSelectedId = part2.id;
      }
    }

    // Sort chronologically by track and start time for deterministic playback ordering
    updatedClips.sort((a, b) => a.start - b.start);

    clipsRef.current = updatedClips;
    setClips(updatedClips);
    if (newSelectedId) setSelectedClipId(newSelectedId);
  };

  const handleDeleteClip = (explicitId?: unknown) => {
    const targetId = typeof explicitId === "string" && explicitId.length > 0 ? explicitId : null;
    if (!targetId && selectedClipIds.length === 0 && !selectedClipId) return;
    recordHistory("Delete Selected Clips");
    const idsToDelete = new Set(
      targetId ? [targetId] : selectedClipIds.length > 0 ? selectedClipIds : [selectedClipId!]
    );
    const deletedCueIds = new Set(
      clips
        .filter((c) => idsToDelete.has(c.id) && c.captionCueId)
        .map((c) => c.captionCueId!)
    );
    if (deletedCueIds.size > 0) {
      setCaptionCues((prev) => prev.filter((cue) => !deletedCueIds.has(cue.id)));
    }
    setClips((prev) => prev.filter((c) => !idsToDelete.has(c.id)));
    setSelectedClipId((prev) => (prev && idsToDelete.has(prev) ? null : prev));
    setSelectedClipIds((prev) => prev.filter((id) => !idsToDelete.has(id)));
  };

  const handleRippleDeleteClip = () => {
    if (selectedClipIds.length === 0 && !selectedClipId) return;
    recordHistory("Ripple Delete Clip");
    const targetId = selectedClipId || selectedClipIds[0];
    const target = clips.find((c) => c.id === targetId);
    if (!target) return;

    const trackId = target.trackId;
    const deletedStart = target.start;
    const deletedDuration = target.duration;

    setClips((prev) =>
      prev
        .filter((c) => c.id !== targetId)
        .map((c) => {
          if (c.trackId === trackId && c.start >= deletedStart) {
            return { ...c, start: Math.max(0, Number((c.start - deletedDuration).toFixed(3))) };
          }
          return c;
        })
    );
    setSelectedClipIds([]);
  };

  // Delete Left (Q): Ripple trim everything to the left of the playhead on the active clip
  const handleDeleteLeft = useCallback(() => {
    let target = selectedClipId ? clips.find((c) => c.id === selectedClipId) : null;
    if (!target) {
      target = clips.find((c) => currentTime >= c.start && currentTime <= c.start + c.duration) || null;
    }
    if (!target) return;

    recordHistory("Delete Left (Q)");
    const cutPoint = currentTime;

    if (cutPoint > target.start && cutPoint < target.start + target.duration) {
      const removedDuration = Number((cutPoint - target.start).toFixed(3));
      const targetTrackId = target.trackId;
      const targetOldStart = target.start;

      setClips((prev) =>
        prev
          .map((c) => {
            if (c.id === target!.id) {
              return {
                ...c,
                start: targetOldStart,
                duration: Number((c.duration - removedDuration).toFixed(3)),
                offset: Number(((c.offset || 0) + removedDuration).toFixed(3)),
              };
            }
            if (c.trackId === targetTrackId && c.start > targetOldStart) {
              return {
                ...c,
                start: Math.max(0, Number((c.start - removedDuration).toFixed(3))),
              };
            }
            return c;
          })
          .filter((c) => c.duration > 0.05)
      );
    } else if (cutPoint >= target.start + target.duration) {
      const targetId = target.id;
      const targetTrackId = target.trackId;
      const deletedStart = target.start;
      const deletedDuration = target.duration;
      setClips((prev) =>
        prev
          .filter((c) => c.id !== targetId)
          .map((c) => {
            if (c.trackId === targetTrackId && c.start >= deletedStart) {
              return { ...c, start: Math.max(0, Number((c.start - deletedDuration).toFixed(3))) };
            }
            return c;
          })
      );
      setSelectedClipId(null);
      setSelectedClipIds([]);
    }
  }, [selectedClipId, clips, currentTime, recordHistory]);

  // Delete Right (W): Ripple trim everything to the right of the playhead on the active clip
  const handleDeleteRight = useCallback(() => {
    let target = selectedClipId ? clips.find((c) => c.id === selectedClipId) : null;
    if (!target) {
      target = clips.find((c) => currentTime >= c.start && currentTime <= c.start + c.duration) || null;
    }
    if (!target) return;

    recordHistory("Delete Right (W)");
    const cutPoint = currentTime;

    if (cutPoint > target.start && cutPoint < target.start + target.duration) {
      const removedDuration = Number((target.start + target.duration - cutPoint).toFixed(3));
      const targetTrackId = target.trackId;
      const targetOldEnd = target.start + target.duration;

      setClips((prev) =>
        prev
          .map((c) => {
            if (c.id === target!.id) {
              return {
                ...c,
                duration: Number((cutPoint - target!.start).toFixed(3)),
              };
            }
            if (c.trackId === targetTrackId && c.start >= targetOldEnd - 0.01) {
              return {
                ...c,
                start: Math.max(0, Number((c.start - removedDuration).toFixed(3))),
              };
            }
            return c;
          })
          .filter((c) => c.duration > 0.05)
      );
    } else if (cutPoint <= target.start) {
      const targetId = target.id;
      const targetTrackId = target.trackId;
      const deletedStart = target.start;
      const deletedDuration = target.duration;
      setClips((prev) =>
        prev
          .filter((c) => c.id !== targetId)
          .map((c) => {
            if (c.trackId === targetTrackId && c.start >= deletedStart) {
              return { ...c, start: Math.max(0, Number((c.start - deletedDuration).toFixed(3))) };
            }
            return c;
          })
      );
      setSelectedClipId(null);
      setSelectedClipIds([]);
    }
  }, [selectedClipId, clips, currentTime, recordHistory]);

  const handleDuplicateClip = () => {
    if (!selectedClipId) return;
    recordHistory("Duplicate Clip");
    const target = clips.find((c) => c.id === selectedClipId);
    if (!target) return;

    const newId = `clip_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const copy: TimelineClip = {
      ...target,
      id: newId,
      name: `${target.name.replace(/\s*\(Copy\)/g, "")} (Copy)`,
      start: Number((target.start + target.duration).toFixed(3)),
    };

    setClips((prev) => [...prev, copy]);
    setSelectedClipId(newId);
  };

  // Desktop pro keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (["INPUT", "TEXTAREA"].includes((e.target as HTMLElement).tagName)) {
        return;
      }

      // Undo / Redo
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        handleRedo();
        return;
      }

      if (e.code === "Space") {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if (e.key.toLowerCase() === "q") {
        e.preventDefault();
        handleDeleteLeft();
      } else if (e.key.toLowerCase() === "w") {
        e.preventDefault();
        handleDeleteRight();
      } else if (e.key === "s" || e.key === "S" || e.key === "c" || e.key === "C" || e.key === "k" || e.key === "K") {
        e.preventDefault();
        handleSplitClip();
      } else if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        if (e.shiftKey) {
          handleRippleDeleteClip();
        } else {
          handleDeleteClip();
        }
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "d") {
        e.preventDefault();
        handleDuplicateClip();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        handleSeek((t) => Math.max(0, Number((t - 0.04).toFixed(2))));
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        handleSeek((t) => Math.min(totalDuration, Number((t + 0.04).toFixed(2))));
      } else if (e.key === "Home") {
        e.preventDefault();
        handleSeek(0);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [totalDuration, selectedClipId, clips, currentTime, handleUndo, handleRedo, handleDeleteLeft, handleDeleteRight, handleSplitClip, handleDeleteClip, handleRippleDeleteClip, handleDuplicateClip, handleSeek]);

  const handleRelinkFolder = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const neededNames = new Set<string>();
    for (const m of uploadedMedia) {
      if (m.offline || !m.url) {
        neededNames.add(m.name.toLowerCase());
        neededNames.add(m.name.replace(/\.[^/.]+$/, "").toLowerCase());
      }
    }
    for (const c of clips) {
      if (c.offline || (!c.url && (c.type === "video" || c.type === "audio" || c.type === "image"))) {
        const clean = c.name
          .replace(/\s*\(Audio MP3\)|\s*\(Audio\)|\s*\(Split\s*\d*\)/gi, "")
          .trim()
          .toLowerCase();
        neededNames.add(c.name.toLowerCase());
        neededNames.add(clean);
        neededNames.add(c.name.replace(/\.[^/.]+$/, "").toLowerCase());
      }
    }
    const fileList = Array.from(files).filter((file) => {
      if (neededNames.size === 0) return false;
      const lower = file.name.toLowerCase();
      const base = file.name.replace(/\.[^/.]+$/, "").toLowerCase();
      return neededNames.has(lower) || neededNames.has(base);
    });
    if (fileList.length === 0) {
      toast.info("No matching offline media files found in that folder");
      return;
    }

    const relinkPromises = fileList.map(async (file) => {
      try {
        return await inspectMediaFile(file);
      } catch {
        return null;
      }
    });

    const inspectedFiles = (await Promise.all(relinkPromises)).filter(Boolean) as UploadedMedia[];
    if (inspectedFiles.length === 0) return;

    const inspectedMap = new Map<string, UploadedMedia>();
    for (const item of inspectedFiles) {
      inspectedMap.set(item.name.toLowerCase(), item);
      const baseName = item.name.replace(/\.[^/.]+$/, "").toLowerCase();
      inspectedMap.set(baseName, item);
    }

    setUploadedMedia((prev) =>
      prev.map((m) => {
        const match =
          inspectedMap.get(m.name.toLowerCase()) ||
          inspectedMap.get(m.name.replace(/\.[^/.]+$/, "").toLowerCase());
        if (match) {
          return {
            ...m,
            url: match.url,
            thumbnailUrl: match.thumbnailUrl,
            filePath: match.filePath,
            offline: false,
          };
        }
        return m;
      })
    );

    const updateClipWithMap = (c: TimelineClip) => {
      const cleanName = c.name
        .replace(/\s*\(Audio MP3\)|\s*\(Audio\)|\s*\(Split\s*\d*\)/gi, "")
        .trim()
        .toLowerCase();
      const match =
        inspectedMap.get(c.name.toLowerCase()) ||
        inspectedMap.get(cleanName) ||
        inspectedMap.get(c.name.replace(/\.[^/.]+$/, "").toLowerCase());
      if (match) {
        return {
          ...c,
          url: c.type === "audio" ? (match.extractedAudioUrl || match.url) : match.url,
          thumbnailUrl: match.thumbnailUrl,
          filePath: c.type === "audio" ? (match.extractedAudioPath || match.filePath) : match.filePath,
          offline: false,
        };
      }
      return c;
    };

    setClips((prev) => prev.map(updateClipWithMap));
    clearMediaAnalysisCache();
    setRelinkRevision((r) => r + 1);

    // Update history snapshots so undo/redo never reverts relinked assets
    setHistory((prev) => ({
      past: prev.past.map((s) => ({
        ...s,
        elements: applyTimelineClipUpdater(s.elements, (prevClips) => prevClips.map(updateClipWithMap)),
      })),
      future: prev.future.map((s) => ({
        ...s,
        elements: applyTimelineClipUpdater(s.elements, (prevClips) => prevClips.map(updateClipWithMap)),
      })),
    }));

    if (activeMediaItem) {
      const match = inspectedMap.get(activeMediaItem.name.toLowerCase());
      if (match) {
        setActiveMediaItem(match);
        setActiveVideoUrl(match.url);
      }
    }
  };

  const handleUpdateClip = (id: string, updates: Partial<TimelineClip>) => {
    recordHistory("Update Clip");
    const targetClip = clips.find((c) => c.id === id);
    if (
      targetClip?.type === "caption" &&
      targetClip.captionCueId &&
      (updates.start !== undefined || updates.duration !== undefined)
    ) {
      const nextStart = updates.start ?? targetClip.start;
      const nextDur = updates.duration ?? targetClip.duration;
      setCaptionCues((prev) =>
        prev.map((cue) =>
          cue.id === targetClip.captionCueId
            ? {
                ...cue,
                start: Number(nextStart.toFixed(2)),
                end: Number((nextStart + nextDur).toFixed(2)),
              }
            : cue
        )
      );
    }

    // Immediately push hardware playback rate to video and audio elements if speed changed
    if (updates.speed !== undefined && updates.speed > 0) {
      const spd = updates.speed;
      if (videoRef.current) {
        videoRef.current.playbackRate = spd;
        videoRef.current.defaultPlaybackRate = spd;
        if ("preservesPitch" in videoRef.current) (videoRef.current as any).preservesPitch = true;
      }
      const poolAudio = audioPoolRef.current.get(id);
      if (poolAudio) {
        poolAudio.playbackRate = spd;
        poolAudio.defaultPlaybackRate = spd;
        if ("preservesPitch" in poolAudio) (poolAudio as any).preservesPitch = true;
      }
    }

    setClips((prev) => {
      const target = prev.find((c) => c.id === id);
      if (!target) return prev;

      // Handle speed update with automatic video/audio linked sync
      if (updates.speed !== undefined && updates.speed > 0 && updates.speed !== target.speed) {
        const newSpeed = updates.speed;

        // Find any paired/linked clips (e.g. video and its corresponding audio track)
        const pairedClips = prev.filter((c) => {
          if (c.id === id) return false;
          // Linked by explicit linkedClipId
          if ((target as any).linkedClipId && c.id === (target as any).linkedClipId) return true;
          if ((c as any).linkedClipId && (c as any).linkedClipId === id) return true;
          // Paired by source asset and timeline track/timing
          const isPairedType =
            (target.type === "video" && c.type === "audio") ||
            (target.type === "audio" && c.type === "video");
          if (!isPairedType) return false;

          const sameAsset = Boolean(
            (c.url && target.url && c.url === target.url) ||
            (c.filePath && target.filePath && c.filePath === target.filePath) ||
            (c.name && target.name && c.name.replace(/\s*\(Audio MP3\)/i, "").trim() === target.name.replace(/\s*\(Audio MP3\)/i, "").trim())
          );
          const sameTime = Math.abs(c.start - target.start) < 0.15;
          return sameAsset && sameTime;
        });

        const pairedIds = new Set(pairedClips.map((c) => c.id));

        return prev.map((c) => {
          if (c.id === id || pairedIds.has(c.id)) {
            const oldSpeed = c.speed && c.speed > 0 ? c.speed : 1.0;
            const baseDuration = c.duration * oldSpeed;
            const newDuration = Math.max(0.1, Number((baseDuration / newSpeed).toFixed(2)));
            return {
              ...c,
              ...updates,
              speed: newSpeed,
              duration: newDuration,
            };
          }
          return c;
        });
      }

      return prev.map((c) => (c.id === id ? { ...c, ...updates } : c));
    });
  };

  const handleRelinkMedia = async (targetIdOrFile: string | File | null, maybeFile?: File) => {
    const file = maybeFile instanceof File ? maybeFile : (targetIdOrFile instanceof File ? targetIdOrFile : null);
    const targetMediaId = typeof targetIdOrFile === "string" ? targetIdOrFile : null;
    if (!file) return;

    try {
      const target = targetMediaId
        ? uploadedMedia.find((m) => m.id === targetMediaId)
        : uploadedMedia.find((m) => m.name === file.name) || activeMediaItem || uploadedMedia[0];

      const inspected = await inspectMediaFile(file, target?.id);

      setUploadedMedia((prev) => {
        if (!target) return [...prev, inspected];

        return prev.map((m) =>
          m.id === target.id
            ? {
                ...m,
                name: inspected.name || m.name,
                url: inspected.url,
                thumbnailUrl: inspected.thumbnailUrl,
                filePath: inspected.filePath,
                dimensions: inspected.dimensions || m.dimensions,
                duration: inspected.duration || m.duration,
                extractedAudioUrl: inspected.extractedAudioUrl,
                extractedAudioPath: inspected.extractedAudioPath,
                offline: false,
              }
            : m
        );
      });

      const baseTargetName = (target?.name || file.name).replace(/\.[^/.]+$/, "").toLowerCase();
      const baseFileName = file.name.replace(/\.[^/.]+$/, "").toLowerCase();

      const updateMatchClip = (c: TimelineClip) => {
        const cleanClipName = c.name
          .replace(/\s*\(Audio MP3\)|\s*\(Audio\)|\s*\(Split\s*\d*\)/gi, "")
          .trim()
          .toLowerCase();
        const isMatch =
          (target && c.url && c.url === target.url) ||
          (target && c.filePath && c.filePath === target.filePath) ||
          (target && target.extractedAudioUrl && c.url === target.extractedAudioUrl) ||
          (activeMediaItem && c.url === activeMediaItem.url) ||
          cleanClipName === baseTargetName ||
          cleanClipName === baseFileName ||
          c.name.toLowerCase().includes(baseFileName) ||
          baseFileName.includes(cleanClipName);
        if (isMatch) {
          return {
            ...c,
            url: c.type === "audio" ? (inspected.extractedAudioUrl || inspected.url) : inspected.url,
            thumbnailUrl: inspected.thumbnailUrl ?? c.thumbnailUrl,
            filePath: c.type === "audio" ? (inspected.extractedAudioPath || inspected.filePath) : inspected.filePath,
            offline: false,
          };
        }
        return c;
      };

      setClips((prev) => prev.map(updateMatchClip));

      // Update history snapshots so undo/redo never reverts relinked assets
      setHistory((prev) => ({
        past: prev.past.map((s) => ({
          ...s,
          elements: applyTimelineClipUpdater(s.elements, (prevClips) => prevClips.map(updateMatchClip)),
        })),
        future: prev.future.map((s) => ({
          ...s,
          elements: applyTimelineClipUpdater(s.elements, (prevClips) => prevClips.map(updateMatchClip)),
        })),
      }));

      clearMediaAnalysisCache();
      setRelinkRevision((r) => r + 1);

      setActiveVideoUrl(inspected.url);
      setActiveMediaItem(inspected);
      toast.success(`Relinked "${inspected.name}"`);
    } catch (err) {
      console.error("Relink media failed", err);
    }
  };

  const handleAddBlock = (trackType: "visual" | "audio") => {
    recordHistory("Add Block");
    if (trackType === "visual") {
      const visualClips = clips.filter((c) => c.trackId === "v1" || c.trackId === "v2" || !c.trackId);
      const start = visualClips.length === 0 ? 0 : Math.max(...visualClips.map((c) => c.start + c.duration));
      const blockNum = visualClips.length + 1;

      const fallbackMedia = uploadedMedia.find((m) => m.type !== "audio");
      const blockUrl = activeVideoUrl || fallbackMedia?.url || "";

      const newClip: TimelineClip = {
        id: `block_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        name: `Scene Block ${blockNum}`,
        start: Number(start.toFixed(2)),
        duration: 3.0,
        trackId: "v1",
        color: "#8b5cf6",
        type: fallbackMedia?.type || "image",
        url: blockUrl,
      };

      setClips((prev) => [...prev, newClip]);
      setSelectedClipId(newClip.id);
      if (blockUrl && !activeVideoUrl) {
        setActiveVideoUrl(blockUrl);
      }
    } else {
      const audioClips = clips.filter((c) => c.trackId === "a1" || c.trackId === "a2");
      const start = audioClips.length === 0 ? 0 : Math.max(...audioClips.map((c) => c.start + c.duration));
      const audioNum = audioClips.length + 1;

      const fallbackAudio = uploadedMedia.find((m) => m.type === "audio");
      const audioUrl = fallbackAudio?.url || "";

      const newClip: TimelineClip = {
        id: `audio_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        name: `Audio Layer ${audioNum}`,
        start: Number(start.toFixed(2)),
        duration: 5.0,
        trackId: "a1",
        color: "#10b981",
        type: "audio",
        url: audioUrl,
      };

      setClips((prev) => [...prev, newClip]);
      setSelectedClipId(newClip.id);
    }
  };

  const handleAddAIRegion = (prompt?: unknown) => {
    recordHistory("Add Scoped Region");
    const regionClips = clips.filter((c) => c.name.toLowerCase().includes("region"));
    const boxNum = regionClips.length + 1;
    const nameStr = typeof prompt === "string" && prompt.trim() ? prompt : `Region ${boxNum}`;

    const newClip: TimelineClip = {
      id: `region_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      name: nameStr,
      start: Number(currentTime.toFixed(2)),
      duration: 3.5,
      trackId: "v2",
      color: "#334155",
      type: "video",
    };

    setClips((prev) => [...prev, newClip]);
    setSelectedClipId(newClip.id);
  };

  const handleAddAdjustmentLayer = useCallback(
    (duration: number = 5.0) => {
      recordHistory("Add Color Grade Layer");
      const videoTrackNums = clips
        .map((c) => c.trackId)
        .filter((id) => id?.startsWith("v"))
        .map((id) => parseInt(id.replace("v", ""), 10))
        .filter((n) => !isNaN(n));
      const targetTrack = videoTrackNums.length > 1 ? "v2" : "v1";

      const newClip: TimelineClip = {
        id: `adj_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        name: "Color grade",
        start: Number(currentTime.toFixed(2)),
        duration,
        trackId: targetTrack,
        color: "#d97706",
        type: "adjustment",
        colorGrade: {
          enabled: true,
          presetName: "Color Grade",
          exposure: 0,
          brightness: 0,
          contrast: 0,
          saturation: 0,
          highlights: 0,
          shadows: 0,
          temperature: 0,
          tint: 0,
          vibrance: 0,
          gamma: 1.0,
          lift: { x: 0, y: 0, luma: 0 },
          gammaWheel: { x: 0, y: 0, luma: 0 },
          gain: { x: 0, y: 0, luma: 0 },
        },
      };

      setClips((prev) => [...prev, newClip]);
      setSelectedClipId(newClip.id);
      setActiveSidebarTab("inspector");
      setIsLeftCollapsed(false);
    },
    [currentTime, clips, recordHistory, setSelectedClipId]
  );

  const playerClips = useMemo(() => {
    if (hiddenTrackIds.length === 0 && mutedTrackIds.length === 0) return clips;
    const hiddenSet = new Set(hiddenTrackIds);
    const mutedSet = new Set(mutedTrackIds);
    return clips
      .filter((c) => {
        if (!hiddenSet.has(c.trackId)) return true;
        // For audio tracks, keep clip entry with muted: true instead of dropping it
        return c.type === "audio" || c.trackId.startsWith("a");
      })
      .map((c) => {
        const isTrackAudioHidden =
          (c.type === "audio" || c.trackId.startsWith("a")) && hiddenSet.has(c.trackId);
        if (mutedSet.has(c.trackId) || isTrackAudioHidden) {
          return { ...c, muted: true };
        }
        return c;
      });
  }, [clips, hiddenTrackIds, mutedTrackIds]);

  const playerCaptionCues = useMemo(() => {
    if (hiddenTrackIds.some((id) => id === "caption" || id.startsWith("caption"))) {
      return [];
    }
    return captionCues;
  }, [captionCues, hiddenTrackIds]);

  // Timeline Tracks derived from clips + base tracks, honoring user/AI visual track hierarchy
  const timelineTracks = useMemo<TimelineTrack[]>(() => {
    const trackIds = Array.from(new Set(clips.map((c) => c.trackId).filter(Boolean)));
    if (!trackIds.includes("v1")) trackIds.push("v1");
    if (!trackIds.includes("v2")) trackIds.push("v2");
    if (!trackIds.includes("a1")) trackIds.push("a1");

    const gridTracks: TimelineTrack[] = [];
    if (trackIds.includes("grid") || trackIds.includes("layout") || trackIds.includes("stage") || clips.some((c) => c.type === "stage" || c.trackId === "grid" || c.trackId === "layout" || c.trackId === "stage")) {
      gridTracks.push({
        id: "grid",
        name: "Grid",
        type: "video" as const,
      });
    }

    const vTracks = trackIds
      .filter((id) => id.startsWith("v"))
      .sort((a, b) => parseInt(b.replace(/\D/g, "") || "1", 10) - parseInt(a.replace(/\D/g, "") || "1", 10))
      .map((id) => ({
        id,
        name: `Track ${id.replace(/\D/g, "") || "1"}`,
        type: "video" as const,
      }));

    const aTracks = trackIds
      .filter((id) => id.startsWith("a"))
      .sort((a, b) => parseInt(a.replace(/\D/g, "") || "1", 10) - parseInt(b.replace(/\D/g, "") || "1", 10))
      .map((id) => ({
        id,
        name: `Audio ${id.replace(/\D/g, "") || "1"}`,
        type: "audio" as const,
      }));

    const textTrackIds = trackIds.filter((id) => id.startsWith("text"));
    if (clips.some((c) => c.type === "text") && !textTrackIds.includes("text1")) {
      textTrackIds.unshift("text1");
    }
    const textTracks: TimelineTrack[] = textTrackIds
      .sort((a, b) => parseInt(b.replace(/\D/g, "") || "1", 10) - parseInt(a.replace(/\D/g, "") || "1", 10))
      .map((id) => ({
        id,
        name: `Text ${id.replace(/\D/g, "") || "1"}`,
        type: "text" as const,
      }));

    const captionTrackIds = trackIds.filter((id) => id.startsWith("caption"));
    if (clips.some((c) => c.type === "caption") && !captionTrackIds.includes("captions1")) {
      captionTrackIds.unshift("captions1");
    }
    const captionTracks: TimelineTrack[] = captionTrackIds
      .sort((a, b) => parseInt(b.replace(/\D/g, "") || "1", 10) - parseInt(a.replace(/\D/g, "") || "1", 10))
      .map((id) => ({
        id,
        name: id === "captions1" ? "Captions" : `Captions ${id.replace(/\D/g, "")}`,
        type: "caption" as const,
      }));

    const effectTrackIds = trackIds.filter((id) => id.startsWith("fx"));
    if (
      clips.some((c) => c.type === "effect" || c.type === "adjustment") &&
      !effectTrackIds.includes("fx1")
    ) {
      effectTrackIds.unshift("fx1");
    }
    const effectTracks: TimelineTrack[] = effectTrackIds
      .sort((a, b) => parseInt(b.replace(/\D/g, "") || "1", 10) - parseInt(a.replace(/\D/g, "") || "1", 10))
      .map((id) => ({
        id,
        name: id === "fx1" ? "Effects" : `Effects ${id.replace(/\D/g, "")}`,
        type: "effect" as const,
      }));

    const defaultVisual = [...captionTracks, ...textTracks, ...effectTracks, ...gridTracks, ...vTracks];
    if (visualTrackOrder.length > 0) {
      const orderIndex = (track: TimelineTrack): number => {
        const direct = visualTrackOrder.indexOf(track.id);
        if (direct !== -1) return direct;
        // Place newly stacked tracks (e.g. fx2, text2, v2) immediately ABOVE their same-type sibling
        const firstSiblingIdx = visualTrackOrder.findIndex((id) => {
          const sib = defaultVisual.find((t) => t.id === id);
          return sib?.type === track.type;
        });
        return firstSiblingIdx !== -1 ? firstSiblingIdx - 0.5 : visualTrackOrder.length;
      };
      defaultVisual.sort((a, b) => orderIndex(a) - orderIndex(b));
    }

    const mutedSet = new Set(mutedTrackIds);
    const hiddenSet = new Set(hiddenTrackIds);
    return [...defaultVisual, ...aTracks].map((track) => ({
      ...track,
      muted: mutedSet.has(track.id),
      hidden: hiddenSet.has(track.id),
      duckRole: trackDuckRoles[track.id] ?? "off",
    }));
  }, [clips, visualTrackOrder, mutedTrackIds, hiddenTrackIds, trackDuckRoles]);
  timelineTracksRef.current = timelineTracks;

  const handleMoveTrack = useCallback(
    (trackId: string, direction: "up" | "down") => {
      const visualIds = timelineTracks.filter((t) => t.type !== "audio").map((t) => t.id);
      const idx = visualIds.indexOf(trackId);
      if (idx < 0) return;
      const swapIdx = direction === "up" ? idx - 1 : idx + 1;
      if (swapIdx < 0 || swapIdx >= visualIds.length) return;
      recordHistory(`Move Track ${direction === "up" ? "Up" : "Down"}`);
      const next = [...visualIds];
      [next[idx], next[swapIdx]] = [next[swapIdx], next[idx]];
      setVisualTrackOrder(next);
    },
    [timelineTracks, recordHistory]
  );

  // Active Stage Compositor Clip & Selected Composition Object IDs
  const [selectedSlotIds, setSelectedSlotIds] = useState<string[]>([]);
  const activeStageClip = useMemo(() => {
    const selected = clips.find(
      (c) => c.id === selectedClipId && (c.type === "stage" || c.stageSlots)
    );
    if (selected) return selected;
    return (
      clips.find(
        (c) =>
          (c.type === "stage" || c.stageSlots) &&
          currentTime >= c.start &&
          currentTime < c.start + c.duration
      ) || null
    );
  }, [clips, selectedClipId, currentTime]);

  // Apply Stage / Layout Preset Node (pure orientation controller on top of timeline tracks)
  const handleApplyStageNode = useCallback(
    (preset: StagePreset, slots: StageSlot[], customDuration?: number) => {
      recordHistory(`Apply Grid: ${preset.name}`);

      const targetSelected = clips.find((c) => c.id === selectedClipId && c.type !== "stage");
      const startSec = targetSelected ? targetSelected.start : Number(currentTime.toFixed(2));
      const stageDuration = customDuration || (targetSelected ? targetSelected.duration : 6.0);

      // Each slot targets the timeline track below it with smart role mapping:
      const linkedSlots = preset.slots.map((s, idx) => {
        let targetTrack = `v${idx + 1}`;
        if (preset.id === "split-hero-right") {
          if (s.slotId === "s3" || s.shortLabel === "H") targetTrack = "v1";
          else if (s.slotId === "s1" || s.shortLabel === "TL") targetTrack = "v2";
          else if (s.slotId === "s2" || s.shortLabel === "BL") targetTrack = "v3";
        } else if (preset.id === "split-hero-bottom") {
          if (s.slotId === "s3" || s.shortLabel === "H") targetTrack = "v1";
          else if (s.slotId === "s1" || s.shortLabel === "TL") targetTrack = "v2";
          else if (s.slotId === "s2" || s.shortLabel === "TR") targetTrack = "v3";
        }
        return normalizeStageSlot({
          ...s,
          trackId: targetTrack,
          mediaId: undefined,
          mediaUrl: undefined,
          mediaName: undefined,
          cropMode: s.cropMode || "contain",
          label: s.label || `Slot ${idx + 1}`,
        });
      });

      const newStageClip: TimelineClip = {
        id: `grid_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        name: `Grid: ${preset.name}`,
        start: startSec,
        duration: stageDuration,
        trackId: "grid",
        color: "#3b82f6",
        type: "stage",
        stagePresetId: preset.id,
        stagePresetName: preset.name,
        stageSlots: linkedSlots,
      };

      // Pure orientation controller: DO NOT inject or force dummy media onto tracks!
      setClips((prev) => [...prev, newStageClip]);
      setSelectedClipId(newStageClip.id);
      setActiveSidebarTab("stage");
      setIsLeftCollapsed(false);
    },
    [currentTime, clips, selectedClipId, recordHistory, setSelectedClipId]
  );

  // Apply Camera Motion Preset directly onto the target clip / cut seam (no separate node)
  const handleApplyCameraMotion = useCallback(
    (
      motion: CameraMotionPreset,
      options?: {
        startTime?: number;
        duration?: number;
        trackId?: string;
        intensity?: number;
        easing?: EasingType;
      }
    ) => {
      const targetTime =
        options?.startTime !== undefined && Number.isFinite(options.startTime)
          ? Math.max(0, options.startTime)
          : currentTime;

      const visualClips = clips.filter(
        (c) => c.type !== "audio" && c.type !== "stage" && c.trackId !== "layout" && !c.id.startsWith("motion_")
      );
      if (visualClips.length === 0) {
        toast.info("Add a video or image clip to the timeline first");
        return;
      }

      const trackPool =
        options?.trackId && options.trackId !== "layout"
          ? visualClips.filter((c) => c.trackId === options.trackId)
          : [];
      const candidates = trackPool.length > 0 ? trackPool : visualClips;

      // Motion transitions are ONLY applicable at a cut seam between two adjacent clips on the same track
      const cutCandidates: Array<{ clip: TimelineClip; seamTime: number }> = [];
      for (const nextClip of candidates) {
        const hasPrevAdjacent = candidates.some((prev) => isAdjacentCut(prev, nextClip));
        if (hasPrevAdjacent) {
          cutCandidates.push({ clip: nextClip, seamTime: nextClip.start });
        }
      }

      if (cutCandidates.length === 0) {
        toast.warning("Cannot apply cut motion: clips have a gap on the track. Close the gap so the clips touch before applying a cut transition.");
        return;
      }

      let bestMatch = cutCandidates[0];
      let bestDist = Math.abs(cutCandidates[0].seamTime - targetTime);
      for (const cand of cutCandidates.slice(1)) {
        const d = Math.abs(cand.seamTime - targetTime);
        if (d < bestDist) {
          bestDist = d;
          bestMatch = cand;
        }
      }

      const targetClip = bestMatch.clip;
      const position: "between" = "between";

      const motionDuration =
        options?.duration !== undefined && Number.isFinite(options.duration) && options.duration > 0
          ? Number(options.duration.toFixed(2))
          : Math.min(2.0, Math.max(0.6, targetClip.duration));
      const motionIntensity =
        options?.intensity !== undefined && Number.isFinite(options.intensity)
          ? options.intensity
          : 1.0;
      const motionEasing: EasingType = options?.easing || "ease-in-out";

      recordHistory(`Apply Camera Motion: ${motion.name}`);
      const targetId = targetClip.id;
      setClips((prev) =>
        prev.map((c) =>
          c.id === targetId
            ? {
                ...c,
                motionTransition: {
                  presetId: motion.id,
                  name: motion.name,
                  shortLabel: motion.shortLabel || "Motion",
                  duration: motionDuration,
                  easing: motionEasing,
                  intensity: motionIntensity,
                  position,
                },
              }
            : c
        )
      );
      setSelectedClipId(targetId);
    },
    [clips, currentTime, selectedClipId, recordHistory, setSelectedClipId]
  );

  const handleRemoveMotionTransition = useCallback(
    (clipId: string) => {
      recordHistory("Remove Camera Motion");
      setClips((prev) =>
        prev.map((c) => (c.id === clipId ? { ...c, motionTransition: undefined } : c))
      );
      setInspectedMotionClipId((prev) => (prev === clipId ? null : prev));
    },
    [recordHistory]
  );

  const handleSelectMotionTransition = useCallback(
    (clipId: string) => {
      setInspectedMotionClipId(clipId);
      setActiveSidebarTab("motion");
      setIsLeftCollapsed(false);
    },
    []
  );

  const handleUpdateMotionTransition = useCallback(
    (clipId: string, patch: Partial<NonNullable<TimelineClip["motionTransition"]>>) => {
      if (patch.presetId) {
        recordHistory(`Switch Camera Motion: ${patch.name || patch.presetId}`);
      }
      setClips((prev) =>
        prev.map((c) =>
          c.id === clipId && c.motionTransition
            ? { ...c, motionTransition: { ...c.motionTransition, ...patch } }
            : c
        )
      );
    },
    [recordHistory]
  );

  const handleApplyMotionToAllCuts = useCallback(
    (motion: NonNullable<TimelineClip["motionTransition"]>, trackId: string) => {
      recordHistory(`Apply ${motion.name} to all cuts`);
      setClips((prev) => {
        const trackVisuals = prev.filter(
          (c) => c.type !== "audio" && c.type !== "stage" && c.trackId === trackId
        );
        return prev.map((c) => {
          if (c.type === "audio" || c.type === "stage" || c.trackId !== trackId) return c;
          const isCutSeam = trackVisuals.some(
            (other) =>
              other.id !== c.id &&
              Math.abs(c.start - (other.start + other.duration)) <= 0.25
          );
          return isCutSeam
            ? { ...c, motionTransition: { ...motion, position: "between" } }
            : c;
        });
      });
    },
    [recordHistory]
  );

  const inspectedMotionClip = useMemo(
    () => (inspectedMotionClipId ? clips.find((c) => c.id === inspectedMotionClipId) || null : null),
    [clips, inspectedMotionClipId]
  );

  // Update Stage Slots in Inspector or Interactive Canvas (with optional Undo snapshot)
  const handleUpdateStageSlots = useCallback(
    (clipId: string, slots: StageSlot[], presetId?: string, presetName?: string, recordUndo: boolean = false) => {
      if (recordUndo) {
        recordHistory(presetName ? `Update Grid: ${presetName}` : "Transform Grid Object");
      }
      setClips((prev) =>
        prev.map((c) => {
          if (c.id !== clipId) return c;
          return {
            ...c,
            stageSlots: slots,
            stagePresetId: presetId || c.stagePresetId,
            stagePresetName: presetName || c.stagePresetName,
            name: presetName ? `Grid: ${presetName}` : c.name,
          };
        })
      );
    },
    [recordHistory]
  );

  // Assign media to an independent timeline track linked to a stage slot
  const handleAssignMediaToSlotTrack = useCallback(
    (
      stageClipId: string,
      slotId: string,
      media: { name: string; url: string; type?: "video" | "image"; id?: string }
    ) => {
      recordHistory(`Assign to Layout Slot: ${media.name}`);
      const stageClip = clips.find((c) => c.id === stageClipId);
      if (!stageClip) return;

      const slotIdx = (stageClip.stageSlots || []).findIndex((s) => s.slotId === slotId);
      const targetTrackId = `v${slotIdx >= 0 ? slotIdx + 1 : 2}`;

      const isImage =
        media.type === "image" ||
        media.url.endsWith(".png") ||
        media.url.endsWith(".jpg") ||
        media.url.endsWith(".jpeg") ||
        media.url.endsWith(".webp") ||
        media.url.includes("data:image");

      const existingClip = clips.find(
        (c) =>
          c.trackId === targetTrackId &&
          c.type !== "stage" &&
          c.start < stageClip.start + stageClip.duration &&
          c.start + c.duration > stageClip.start
      );

      let updatedClips = [...clips];
      if (existingClip) {
        updatedClips = updatedClips.map((c) =>
          c.id === existingClip.id
            ? {
                ...c,
                name: media.name,
                url: media.url,
                thumbnailUrl: media.url,
                type: isImage ? ("image" as const) : ("video" as const),
              }
            : c
        );
      } else {
        const newMediaClip: TimelineClip = {
          id: `slot_media_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          name: media.name,
          start: stageClip.start,
          duration: stageClip.duration,
          trackId: targetTrackId,
          color: isImage ? "#6366f1" : "#3b82f6",
          type: isImage ? "image" : "video",
          url: media.url,
          thumbnailUrl: media.url,
        };
        updatedClips.push(newMediaClip);
      }

      const updatedSlots = (stageClip.stageSlots || []).map((s) => {
        if (s.slotId !== slotId) return s;
        return {
          ...s,
          trackId: targetTrackId,
          mediaId: media.id,
          mediaUrl: media.url,
          mediaName: media.name,
        };
      });

      updatedClips = updatedClips.map((c) =>
        c.id === stageClipId
          ? {
              ...c,
              stageSlots: updatedSlots,
            }
          : c
      );

      setClips(updatedClips);
    },
    [clips, recordHistory]
  );

  // Precision Drag-and-Drop placement directly onto the Stage Composition Canvas
  const handleDropMediaOnCanvas = useCallback(
    (media: UploadedMedia, screenX: number, screenY: number) => {
      recordHistory(`Drop ${media.name} to Canvas`);

      const canvasEl =
        (document.querySelector("[data-stage-container]") as HTMLElement) ||
        (document.querySelector("[data-canvas-stage]") as HTMLElement);
      if (!canvasEl) return;

      const coords = screenToCanvasCoordinates(screenX, screenY, canvasEl);
      const rect = computeDroppedObjectRect(coords);

      const isImage =
        media.type === "image" ||
        media.url.endsWith(".png") ||
        media.url.endsWith(".jpg") ||
        media.url.endsWith(".jpeg") ||
        media.url.endsWith(".webp") ||
        media.url.includes("data:image");

      if (activeStageClip) {
        // Active Stage composition exists -> add as an independent video/image layer
        const currentSlots = activeStageClip.stageSlots || [];
        const nextTrackNum = currentSlots.length + 1;
        const targetTrackId = `v${nextTrackNum}`;

        const { slots: updatedSlots, newSlotId } = createNewStageSlot(currentSlots, {
          rect,
          trackId: targetTrackId,
          media: {
            id: media.id,
            name: media.name,
            url: media.url,
            type: isImage ? "image" : "video",
          },
          label: media.name,
        });

        const newMediaClip: TimelineClip = {
          id: `slot_media_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          name: media.name,
          start: activeStageClip.start,
          duration: activeStageClip.duration,
          trackId: targetTrackId,
          color: isImage ? "#6366f1" : "#3b82f6",
          type: isImage ? "image" : "video",
          url: media.url,
          thumbnailUrl: media.thumbnailUrl || media.url,
        };

        const updatedClips = clips
          .map((c) => (c.id === activeStageClip.id ? { ...c, stageSlots: updatedSlots } : c))
          .concat(newMediaClip);

        setClips(updatedClips);
        setSelectedSlotIds([newSlotId]);
        setActiveSidebarTab("stage");
      } else {
        // No active Stage clip at playhead -> Create new Stage Composition clip
        const stageDuration = 6.0;
        const stageStart = Number(currentTime.toFixed(2));
        const stageClipId = `stage_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
        const slotId = `slot_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;

        const baseSlot: StageSlot = {
          slotId,
          label: media.name,
          shortLabel: "L1",
          rect,
          trackId: "v1",
          mediaId: media.id,
          mediaUrl: media.url,
          mediaName: media.name,
          cropMode: "contain",
          zIndex: 1,
          opacity: 1,
          rotation: 0,
          scaleX: 1,
          scaleY: 1,
          anchorX: 50,
          anchorY: 50,
          visible: true,
          locked: false,
        };

        const newVidId = `slot_media_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
        const shouldSeparateAudio = !isImage && media.hasAudio !== false;
        const newAudId = shouldSeparateAudio ? `aud_${Date.now()}_${Math.random().toString(36).substring(2, 6)}` : undefined;
        const newMediaClip: TimelineClip = {
          id: newVidId,
          name: media.name,
          start: stageStart,
          duration: stageDuration,
          trackId: "v1",
          color: isImage ? "#6366f1" : "#3b82f6",
          type: isImage ? "image" : "video",
          url: media.url,
          thumbnailUrl: media.thumbnailUrl || media.url,
          filePath: media.filePath,
          ...(shouldSeparateAudio ? { muted: true } : {}),
          ...(newAudId ? { linkedClipId: newAudId } : {}),
        };

        const newStageClip: TimelineClip = {
          id: stageClipId,
          name: `Grid: ${media.name}`,
          start: stageStart,
          duration: stageDuration,
          trackId: "stage",
          color: "#8b5cf6",
          type: "stage",
          stagePresetId: "custom",
          stagePresetName: "Custom Composition",
          stageSlots: [baseSlot],
        };

        const extraClips: TimelineClip[] = [newMediaClip, newStageClip];
        if (!isImage && newAudId) {
          extraClips.push({
            id: newAudId,
            name: `${media.name.replace(/\.[^/.]+$/, "")} (Audio MP3)`,
            start: stageStart,
            duration: stageDuration,
            trackId: "a1",
            color: "#10b981",
            url: media.extractedAudioUrl || media.url,
            filePath: media.extractedAudioPath || media.filePath,
            linkedClipId: newVidId,
            type: "audio",
          });
        }
        setClips((prev) => [...prev, ...extraClips]);
        setSelectedClipId(stageClipId);
        setSelectedSlotIds([slotId]);
        setActiveSidebarTab("stage");
      }
    },
    [clips, activeStageClip, currentTime, recordHistory]
  );

  const handleDropFilesOnCanvas = useCallback(
    async (files: FileList | null, screenX: number, screenY: number) => {
      if (!files || files.length === 0) return;
      const fileList = Array.from(files);
      for (const file of fileList) {
        const item = await inspectMediaFile(file);
        setUploadedMedia((prev) => [...prev, item]);
        handleDropMediaOnCanvas(item, screenX, screenY);
      }
    },
    [handleDropMediaOnCanvas]
  );

  // Expose Stage Compositor APIs for AI and MCP server
  useEffect(() => {
    (window as any).__AI_APPLY_STAGE__ = (presetId?: string) => {
      const preset =
        DEFAULT_STAGE_PRESETS.find((p) => p.id === presetId) ||
        suggestStagePreset(uploadedMedia, clips);
      const assigned = autoAssignSlots(preset, uploadedMedia, timelineTracks, clips);
      handleApplyStageNode(preset, assigned, 6.0);
      return { success: true, preset: preset.name, slots: assigned.length };
    };

    (window as any).__AI_SET_SLOT__ = (slotIndex: number, mediaOrTrackId: string) => {
      if (!activeStageClip) return { error: "No active stage clip on timeline" };
      const slots = activeStageClip.stageSlots || [];
      const updated = slots.map((s, idx) => {
        if (idx !== slotIndex) return s;
        if (mediaOrTrackId.startsWith("v") || mediaOrTrackId.startsWith("a") || mediaOrTrackId === "layout") {
          return { ...s, trackId: mediaOrTrackId, mediaId: undefined };
        }
        return { ...s, mediaId: mediaOrTrackId, trackId: undefined };
      });
      handleUpdateStageSlots(activeStageClip.id, updated);
      return { success: true, slots: updated };
    };

    (window as any).__AI_SET_SLOT_CROP_MODE__ = (slotIndex: number, mode: "contain" | "cover") => {
      if (!activeStageClip) return { error: "No active stage clip on timeline" };
      const slots = activeStageClip.stageSlots || [];
      const updated = slots.map((s, idx) => (idx === slotIndex ? { ...s, cropMode: mode } : s));
      handleUpdateStageSlots(activeStageClip.id, updated);
      return { success: true, slots: updated };
    };

    (window as any).__AI_GET_STAGE_STATE__ = () => {
      return {
        activeStageClip,
        currentPreset: activeStageClip?.stagePresetName || null,
        slots: activeStageClip?.stageSlots || [],
        availablePresets: DEFAULT_STAGE_PRESETS.map((p) => ({ id: p.id, name: p.name, slots: p.slotCount })),
      };
    };

    (window as any).__AI_APPLY_CAMERA_MOTION__ = (motionId?: string) => {
      const motion = CAMERA_MOTION_PRESETS.find((m) => m.id === motionId) || CAMERA_MOTION_PRESETS[0];
      handleApplyCameraMotion(motion);
      return { success: true, motion: motion.name };
    };

    (window as any).__AI_GET_SELECTED_CLIP__ = () => {
      const clip = clips.find((c) => c.id === selectedClipId) || null;
      return {
        clip,
        colorGrade: clip?.colorGrade || globalPreviewGrade,
        transform: activeTransform,
        speed: clip?.speed ?? 1.0,
        volume: clip?.volume ?? 1.0,
        muted: clip?.muted ?? false,
      };
    };

    (window as any).__AI_SET_CLIP_COLOR_GRADE__ = (grade: any, clipId?: string) => {
      const targetId = clipId || selectedClipId;
      if (!targetId) return { error: "No clip selected" };
      handleUpdateColorGrade(grade, true, targetId);
      return { success: true, clipId: targetId, grade };
    };

    (window as any).__AI_APPLY_LUT__ = (lutName: string, intensity?: number, cubeData?: string, clipId?: string) => {
      const targetId = clipId || selectedClipId;
      if (!targetId) return { error: "No clip selected" };
      const targetClip = clips.find((c) => c.id === targetId);
      const current = targetClip?.colorGrade || selectedClip?.colorGrade || {};
      const updated = {
        ...current,
        lutName,
        lutIntensity: intensity ?? current.lutIntensity ?? 100,
        lutCubeData: cubeData || current.lutCubeData,
        enabled: true,
      };
      handleUpdateColorGrade(updated, true, targetId);
      return { success: true, clipId: targetId, lutName, intensity: updated.lutIntensity };
    };

    (window as any).__AI_SET_LUT_INTENSITY__ = (intensity: number, clipId?: string) => {
      const targetId = clipId || selectedClipId;
      if (!targetId) return { error: "No clip selected" };
      const targetClip = clips.find((c) => c.id === targetId);
      const current = targetClip?.colorGrade || selectedClip?.colorGrade || {};
      const updated = {
        ...current,
        lutIntensity: intensity,
        enabled: true,
      };
      handleUpdateColorGrade(updated, true, targetId);
      return { success: true, clipId: targetId, lutIntensity: intensity };
    };

    (window as any).__AI_RESET_COLOR_GRADE__ = (clipId?: string) => {
      const targetId = clipId || selectedClipId;
      if (!targetId) return { error: "No clip selected" };
      const cleanGrade = {
        presetName: "Natural Rec.709",
        exposure: 0,
        brightness: 0,
        contrast: 0,
        highlights: 0,
        shadows: 0,
        temperature: 0,
        tint: 0,
        saturation: 0,
        vibrance: 0,
        gamma: 1.0,
        lift: { x: 0, y: 0, luma: 0 },
        gammaWheel: { x: 0, y: 0, luma: 0 },
        gain: { x: 0, y: 0, luma: 0 },
        offset: { x: 0, y: 0, luma: 0 },
        curves: {
          rgb: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
          r: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
          g: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
          b: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
          shadows: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
          midtones: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
          highlights: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
          saturation: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
          hue: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
          brightness: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        },
        lutName: "None",
        lutIntensity: 100,
        lutCubeData: undefined,
        lutGrade: undefined,
        enabled: true,
      };
      handleUpdateColorGrade(cleanGrade, true, targetId);
      return { success: true, clipId: targetId, reset: true };
    };

    (window as any).__AI_SET_COLOR_WHEELS__ = (wheels: { lift?: any; gamma?: any; gain?: any; offset?: any }, clipId?: string) => {
      const targetId = clipId || selectedClipId;
      if (!targetId) return { error: "No clip selected" };
      const targetClip = clips.find((c) => c.id === targetId);
      const current = targetClip?.colorGrade || selectedClip?.colorGrade || {};
      const updated = {
        ...current,
        lift: wheels.lift !== undefined ? wheels.lift : current.lift,
        gammaWheel: wheels.gamma !== undefined ? wheels.gamma : current.gammaWheel,
        gain: wheels.gain !== undefined ? wheels.gain : current.gain,
        offset: wheels.offset !== undefined ? wheels.offset : current.offset,
        enabled: true,
      };
      handleUpdateColorGrade(updated, true, targetId);
      return { success: true, clipId: targetId, wheels };
    };

    (window as any).__AI_SET_COLOR_CURVES__ = (curves: any, clipId?: string) => {
      const targetId = clipId || selectedClipId;
      if (!targetId) return { error: "No clip selected" };
      const targetClip = clips.find((c) => c.id === targetId);
      const current = targetClip?.colorGrade || selectedClip?.colorGrade || {};
      const updated = {
        ...current,
        curves: {
          ...(current.curves || {}),
          ...curves,
        },
        enabled: true,
      };
      handleUpdateColorGrade(updated, true, targetId);
      return { success: true, clipId: targetId, curves: updated.curves };
    };

    (window as any).__AI_SET_CLIP_TRANSFORM__ = (transformUpdates: any, clipId?: string) => {
      if (clipId && clipId !== selectedClipId) {
        setSelectedClipId(clipId);
      }
      handleUpdateTransform(transformUpdates);
      return { success: true, updates: transformUpdates };
    };

    (window as any).__AI_SET_CLIP_CROP__ = (cropUpdates: any, clipId?: string) => {
      if (clipId && clipId !== selectedClipId) {
        setSelectedClipId(clipId);
      }
      const existingCrop = activeTransform.crop || { top: 0, bottom: 0, left: 0, right: 0, aspectRatioPreset: "none" };
      const mergedCrop = { ...existingCrop, ...cropUpdates };
      handleUpdateTransform({ crop: mergedCrop });
      return { success: true, crop: mergedCrop };
    };

    (window as any).__AI_SET_CLIP_COMPOSITING__ = (compositingUpdates: { opacity?: number; blendMode?: string; cornerRadius?: number }, clipId?: string) => {
      const targetId = clipId || selectedClipId;
      if (!targetId) return { error: "No clip selected" };
      if (clipId && clipId !== selectedClipId) {
        setSelectedClipId(clipId);
      }
      const transformPatch: any = {};
      if (compositingUpdates.opacity !== undefined) transformPatch.opacity = compositingUpdates.opacity;
      if (compositingUpdates.blendMode !== undefined) transformPatch.blendMode = compositingUpdates.blendMode;
      if (Object.keys(transformPatch).length > 0) {
        handleUpdateTransform(transformPatch);
      }
      if (compositingUpdates.cornerRadius !== undefined) {
        handleUpdateClip(targetId, { cornerRadius: compositingUpdates.cornerRadius });
      }
      return { success: true, compositing: compositingUpdates };
    };

    (window as any).__AI_SET_CLIP_PLAYBACK__ = (playback: { speed?: number; volume?: number; muted?: boolean; reverse?: boolean }, clipId?: string) => {
      const targetId = clipId || selectedClipId;
      if (!targetId) return { error: "No clip selected" };
      handleUpdateClip(targetId, playback);
      return { success: true, clipId: targetId, playback };
    };

    (window as any).__AI_ADD_COLOR_GRADE_LAYER__ = (duration?: number) => {
      handleAddAdjustmentLayer(duration);
      return { success: true };
    };
  }, [uploadedMedia, clips, timelineTracks, activeStageClip, handleApplyStageNode, handleApplyCameraMotion, handleUpdateStageSlots, handleAddAdjustmentLayer]);

  const handleUpdateClipMirror = (horizontal: boolean, vertical: boolean) => {
    if (!selectedClipId) return;
    recordHistory("Mirror Clip");
    setClips((prev) =>
      prev.map((c) => {
        if (c.id !== selectedClipId) return c;
        const currentTransform = c.transform || defaultClipTransform();
        return {
          ...c,
          transform: {
            ...currentTransform,
            mirror: { horizontal, vertical },
          },
        };
      })
    );
  };

  const selectedClip = clips.find((c) => c.id === selectedClipId) || null;
  const activeVisualClip =
    (selectedClip && selectedClip.type !== "audio" ? selectedClip : null) ||
    clips.find(
      (c) => c.type !== "audio" && c.start <= currentTime && c.start + c.duration > currentTime
    ) ||
    clips.find((c) => c.type === "video" || c.type === "image") ||
    clips[0] ||
    null;

  // Capture current canvas frame for MCP / AI director inspection
  const captureCurrentFrame = useCallback(
    async (seekTime?: number) => {
      if (seekTime !== undefined) {
        handleSeek(seekTime);
      }
      const video = videoRef.current;
      if (!video || video.videoWidth === 0 || video.videoHeight === 0) {
        return {
          currentTime,
          aspectRatio,
          activeClipName: activeVisualClip?.name || "Timeline Canvas",
        };
      }

      try {
        const stageEl = document.querySelector<HTMLElement>("[data-loupe-stage]");
        const dataUrl = captureStageCompositeDataUrl(stageEl, {
          fallbackVideo: video,
          maxWidth: 1280,
          mimeType: "image/jpeg",
        });
        if (dataUrl) {
          return {
            dataUrl,
            currentTime: video.currentTime || currentTime,
            aspectRatio,
            activeClipName: activeVisualClip?.name,
          };
        }
      } catch (err) {
        console.warn("Could not capture video canvas frame:", err);
      }
      return {
        currentTime,
        aspectRatio,
        activeClipName: activeVisualClip?.name,
      };
    },
    [currentTime, aspectRatio, activeVisualClip, handleSeek]
  );

  const handleAddTextOverlay = useCallback(
    ({ text, startTime, duration = 3, fontSize = 36, color = "#ffffff" }: any) => {
      recordHistory("Add Text: " + text);
      const start = startTime !== undefined ? startTime : currentTime;
      const textTrackId = resolveCompatibleTrackId({
        nodeType: "text",
        tracks: timelineTracks,
      });
      const newId = `txt_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
      setClips((prev) => {
        const placed = resolveNonOverlappingTrackAndStart({
          clips: prev,
          tracks: timelineTracks,
          nodeType: "text",
          preferredTrackId: textTrackId,
          desiredStart: start,
          duration,
        });
        const newClip: TimelineClip = {
          id: newId,
          trackId: placed.trackId,
          type: "text",
          color: "#6366f1",
          name: text.length > 20 ? `${text.substring(0, 18)}...` : text,
          start: placed.start,
          duration,
          offset: 0,
          textOverlay: {
            text,
            fontSize,
            color,
            position: "bottom",
          },
        };
        return [...prev, newClip];
      });
      setSelectedClipId(newId);
    },
    [currentTime, recordHistory, timelineTracks]
  );

  const selectedTextClip = useMemo(() => {
    if (selectedClip && (selectedClip.type === "text" || Boolean(selectedClip.textOverlay?.text))) {
      return selectedClip;
    }
    return null;
  }, [selectedClip]);

  const handleUpdateTextOverlay = useCallback(
    (
      clipId: string,
      patch: Partial<NonNullable<TimelineClip["textOverlay"]>>
    ) => {
      setClips((prev) =>
        prev.map((c) => {
          if (c.id !== clipId) return c;
          const baseOverlay = c.textOverlay ?? { text: c.name || "Title" };
          return {
            ...c,
            textOverlay: {
              ...baseOverlay,
              ...patch,
            },
          };
        })
      );
    },
    []
  );

  const handleAddTextClip = useCallback(
    (preset: TitleCardPreset, options?: { startTime?: number; trackId?: string }) => {
      recordHistory(`Add Title: ${preset.name}`);
      const textTrackId = resolveCompatibleTrackId({
        nodeType: "text",
        preferredTrackId: options?.trackId,
        tracks: timelineTracks,
      });
      const desiredStart =
        typeof options?.startTime === "number" && Number.isFinite(options.startTime)
          ? Math.max(0, options.startTime)
          : currentTime;
      const parsedWeight =
        typeof preset.fontWeight === "number"
          ? preset.fontWeight
          : typeof preset.fontWeight === "string"
            ? parseInt(preset.fontWeight, 10) || 700
            : 700;
      const animationIn: TextAnimationId = "none";
      const newId = `txt_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;

      setClips((prev) => {
        const placed = resolveNonOverlappingTrackAndStart({
          clips: prev,
          tracks: timelineTracks,
          nodeType: "text",
          preferredTrackId: textTrackId,
          desiredStart,
          duration: preset.defaultDuration,
        });
        const newClip: TimelineClip = {
          id: newId,
          trackId: placed.trackId,
          type: "text",
          color: "#6366f1",
          name: preset.name,
          start: placed.start,
          duration: preset.defaultDuration,
          offset: 0,
          textOverlay: {
            text: preset.defaultText,
            fontSize: preset.fontSize,
            color: preset.color,
            position: preset.position,
            fontFamily: preset.fontFamily || "'Inter', system-ui, sans-serif",
            fontWeight: parsedWeight,
            italic: preset.italic,
            backgroundColor: preset.backgroundColor,
            textAlign: "center",
            animationIn,
            animationOut: "none",
            animationDuration: 0.5,
            outDuration: 0.4,
          },
        };
        return [...prev, newClip];
      });
      setSelectedClipId(newId);
    },
    [currentTime, recordHistory, timelineTracks]
  );

  const buildCaptionTextOverlay = useCallback(
    (cueText: string, styleId: string): NonNullable<TimelineClip["textOverlay"]> => {
      const preset = getCaptionPresetById(styleId);
      return {
        text: preset.uppercase ? cueText.toUpperCase() : cueText,
        fontSize: preset.fontSize,
        color: preset.color,
        position: preset.position,
        fontFamily: preset.fontFamily,
        fontWeight: preset.fontWeight,
        textAlign: "center",
        backgroundColor:
          preset.backgroundColor !== "rgba(0, 0, 0, 0)" ? preset.backgroundColor : undefined,
        outlineColor: preset.outlineColor,
        behindSubject: Boolean(preset.behindSubject),
        animationIn:
          preset.animation === "pop"
            ? "pop-in"
            : preset.animation === "fade"
            ? "fade"
            : preset.animation === "slide-up"
            ? "rise-up"
            : "none",
        animationOut: "none",
        animationDuration: 0.35,
        outDuration: 0.25,
      };
    },
    []
  );

  const handleChangeCaptionStyle = useCallback(
    (nextStyleId: CaptionStyleId) => {
      setCaptionStyleId(nextStyleId);
      setClips((prev) =>
        prev.map((c) => {
          if (c.type !== "caption") return c;
          const rawText =
            captionCues.find((cue) => cue.id === c.captionCueId)?.text ??
            c.textOverlay?.text ??
            c.name;
          return {
            ...c,
            captionStyleId: nextStyleId,
            textOverlay: {
              ...c.textOverlay,
              ...buildCaptionTextOverlay(rawText, nextStyleId),
            },
          };
        })
      );
    },
    [buildCaptionTextOverlay, captionCues]
  );

  const handleAddEffectClip = useCallback(
    (preset: VideoEffectPreset, options?: { startTime?: number; trackId?: string }) => {
      recordHistory(`Add Effect: ${preset.name}`);
      const params: Record<string, number | boolean> = {};
      for (const p of preset.params) {
        params[p.key] = p.defaultValue;
      }
      const effectTrackId = resolveCompatibleTrackId({
        nodeType: "effect",
        preferredTrackId: options?.trackId,
        tracks: timelineTracks,
      });
      const desiredStart =
        typeof options?.startTime === "number" && Number.isFinite(options.startTime)
          ? Math.max(0, Number(options.startTime.toFixed(2)))
          : Number(currentTime.toFixed(2));
      const duration = preset.defaultDuration || 2.0;
      const newId = `fx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      setClips((prev) => {
        const placed = resolveNonOverlappingTrackAndStart({
          clips: prev,
          tracks: timelineTracks,
          nodeType: "effect",
          preferredTrackId: effectTrackId,
          desiredStart,
          duration,
        });
        const newClip: TimelineClip = {
          id: newId,
          name: preset.name,
          type: "effect",
          trackId: placed.trackId,
          start: placed.start,
          duration,
          color: "bg-violet-950/70 border-violet-400/50",
          effectConfig: {
            effectId: preset.id,
            name: preset.name,
            amount: 100,
            fadeIn: 0,
            fadeOut: 0,
            applyTo: "all",
            params,
            animateInOut: false,
            entryDuration: 0.8,
            exitDuration: 0.6,
            code: preset.code,
          },
        };
        return [...prev, newClip];
      });
      setSelectedClipId(newId);
    },
    [currentTime, recordHistory, setSelectedClipId, timelineTracks]
  );

  const handleAddSceneTemplate = useCallback(
    (templateId?: string, options?: { startTime?: number; trackId?: string }) => {
      const resolvedId = templateId ?? skillPackRegistry.listTemplates()[0]?.id;
      const tpl = resolvedId ? skillPackRegistry.getTemplate(resolvedId) : undefined;
      const sceneConfig = resolvedId ? skillPackRegistry.instantiateSceneConfig(resolvedId) : null;
      if (!tpl || !sceneConfig) return;
      recordHistory(`Add Scene: ${tpl.name}`);
      const targetTrackId = options?.trackId ?? "scene";
      const desiredStart = options?.startTime ?? Number(currentTime.toFixed(2));
      const duration = 4.0;
      const newId = `scene_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      setClips((prev) => {
        const hasSceneTrack = timelineTracks.some((t) => t.id === "scene");
        const effectiveTracks = hasSceneTrack
          ? timelineTracks
          : [...timelineTracks, { id: "scene", name: "Scene", type: "video" as const }];
        const placed = resolveNonOverlappingTrackAndStart({
          clips: prev,
          tracks: effectiveTracks,
          nodeType: "video",
          preferredTrackId: targetTrackId,
          desiredStart,
          duration,
        });
        const newClip: TimelineClip = {
          id: newId,
          name: tpl.name,
          type: "scene",
          trackId: placed.trackId,
          start: placed.start,
          duration,
          color: "bg-amber-950/70 border-amber-400/50",
          sceneConfig,
        };
        return [...prev, newClip];
      });
      setSelectedClipId(newId);
    },
    [currentTime, recordHistory, setSelectedClipId, timelineTracks]
  );

  const handleSaveTimelineTemplate = useCallback(
    (name?: string) => {
      if (!clips.some((c) => c.type !== "audio")) {
        toast.info("Add at least one non-audio clip before saving a template.");
        return;
      }
      const template = extractWireframeFromTimeline(clips, timelineTracks, aspectRatio, name);
      saveWireframeTemplate(template);
      toast.success(
        `Saved template "${template.name}" (${template.slotCount} slots, ${template.overlayCount} overlays)`
      );
    },
    [clips, timelineTracks, aspectRatio]
  );

  const handleApplyWireframeTemplate = useCallback(
    (template: TimelineWireframeTemplate) => {
      recordHistory(`Apply Template: ${template.name}`);
      const next = instantiateWireframe(template);
      setClips(next.clips);
      setAspectRatio(next.aspectRatio);
      setSelectedClipId(null);
      handleSeek(0);
      toast.success(`Applied "${template.name}" — drop videos onto slots to populate`);
    },
    [recordHistory, setClips, setAspectRatio, setSelectedClipId, handleSeek]
  );

  const handleFillPlaceholderClip = useCallback(
    (clipId: string, media: UploadedMedia | any) => {
      if (!media || (!media.url && !media.filePath)) return;
      recordHistory("Fill Video Slot");
      setClips((prev) =>
        prev.map((c) =>
          c.id === clipId
            ? {
                ...c,
                name: media.name || c.name,
                url: media.url,
                filePath: media.filePath,
                offline: false,
              }
            : c
        )
      );
      setSelectedClipId(clipId);
      toast.success(`Bound "${media.name || "media"}" to slot`);
    },
    [recordHistory, setClips, setSelectedClipId]
  );

  const handleApplyTranscriptKeepRanges = useCallback(
    (keepRanges: TimeRange[], reTimedCues: CaptionCue[]) => {
      setCaptionCues(reTimedCues);
      setTranscriptWords(reTimedCues.flatMap((c) => c.words ?? []));

      const targetClip =
        (selectedClip && selectedClip.type !== "audio" ? selectedClip : activeVisualClip) ||
        clips.find((c) => c.type === "video");

      if (!targetClip || keepRanges.length === 0) {
        return;
      }

      const validRanges = keepRanges.filter((r) => r.end > r.start);
      if (validRanges.length === 0) return;

      recordHistory("Transcript Edit");

      const buildCompactedSegments = (baseClip: TimelineClip, idPrefix: string): TimelineClip[] => {
        let cursor = baseClip.start;
        return validRanges.map((range, idx) => {
          const segDuration = Math.max(0.05, range.end - range.start);
          const seg: TimelineClip = {
            ...baseClip,
            id: idx === 0 ? baseClip.id : `${baseClip.id}_${idPrefix}_${Date.now()}_${idx}`,
            start: cursor,
            duration: segDuration,
            offset: (baseClip.offset || 0) + range.start,
          };
          cursor += segDuration;
          return seg;
        });
      };

      const linkedAudio = clips.find(
        (c) =>
          c.id !== targetClip.id &&
          c.type === "audio" &&
          (c.id === targetClip.linkedClipId || c.linkedClipId === targetClip.id)
      );

      setClips((prev) =>
        prev.flatMap((c) => {
          if (c.id === targetClip.id) return buildCompactedSegments(c, "tr");
          if (linkedAudio && c.id === linkedAudio.id) return buildCompactedSegments(c, "tra");
          return [c];
        })
      );

      toast.success(
        `Applied transcript cuts (${validRanges.length} kept segment${validRanges.length === 1 ? "" : "s"})`
      );
    },
    [activeVisualClip, clips, recordHistory, selectedClip]
  );

  // AI Track and Clip Handlers
  const handleCreateTrack = useCallback(
    (type: "video" | "audio" = "video") => {
      recordHistory(`Create ${type === "video" ? "Video" : "Audio"} Track`);
      if (typeof window !== "undefined" && typeof (window as any).__AI_CREATE_TRACK__ === "function") {
        return (window as any).__AI_CREATE_TRACK__(type);
      }
      return type === "video" ? "v2" : "a2";
    },
    [recordHistory]
  );

  const handleDeleteTrack = useCallback(
    (trackId: string) => {
      recordHistory(`Delete Track ${trackId}`);
      setClips((prev) => prev.filter((c) => c.trackId !== trackId));
      if (typeof window !== "undefined" && typeof (window as any).__TIMELINE_DELETE_TRACK__ === "function") {
        (window as any).__TIMELINE_DELETE_TRACK__(trackId, false);
      }
    },
    [recordHistory]
  );

  const handleAddClipFromAi = useCallback(
    (clipData: Partial<TimelineClip>) => {
      recordHistory("AI Add Clip");
      const id = clipData.id || `ai_clip_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
      const nodeType = clipData.type || "video";
      const targetTrackId = resolveCompatibleTrackId({
        nodeType,
        preferredTrackId: clipData.trackId,
        tracks: timelineTracks,
      });
      const desiredStart = typeof clipData.start === "number" ? clipData.start : currentTime;
      const duration = typeof clipData.duration === "number" ? clipData.duration : 5.0;
      setClips((prev) => {
        const placed = resolveNonOverlappingTrackAndStart({
          clips: prev,
          tracks: timelineTracks,
          nodeType,
          preferredTrackId: targetTrackId,
          desiredStart,
          duration,
        });
        const newClip: TimelineClip = {
          id,
          name: clipData.name || "AI Clip",
          url: clipData.url || "",
          thumbnailUrl: clipData.thumbnailUrl,
          color: clipData.color || (nodeType === "audio" ? "#10b981" : "#3b82f6"),
          ...clipData,
          type: nodeType,
          trackId: placed.trackId,
          start: placed.start,
          duration,
        };
        return [...prev, newClip];
      });
      setSelectedClipId(id);
    },
    [currentTime, recordHistory, timelineTracks]
  );

  // Listen for Voiceover quick trigger from Timeline toolbar
  useEffect(() => {
    const onOpenVoiceover = () => {
      setActiveTab("audio");
      setIsLeftCollapsed(false);
    };
    window.addEventListener("loupe-open-voiceover", onOpenVoiceover);
    return () => window.removeEventListener("loupe-open-voiceover", onOpenVoiceover);
  }, []);

  // Expose AI Timeline Control globally
  useEffect(() => {
    if (typeof window !== "undefined") {
      (window as any).__AI_ADD_CLIP__ = handleAddClipFromAi;
      (window as any).__AI_CREATE_TRACK__ = handleCreateTrack;
      (window as any).__AI_DELETE_TRACK__ = handleDeleteTrack;
      (window as any).__AI_SELECT_CLIP__ = (clipId: string) => {
        setSelectedClipId(clipId);
        setActiveSidebarTab("inspector");
        setIsLeftCollapsed(false);
        return { success: true, selectedClipId: clipId };
      };
      (window as any).__AI_UPDATE_CLIP__ = (clipId: string, updates: Partial<TimelineClip>) => {
        handleUpdateClip(clipId, updates);
        return { success: true, clipId, updates };
      };
      (window as any).__AI_SET_CLIP_NAME__ = (name: string, clipId?: string) => {
        const targetId = clipId || selectedClipId;
        if (!targetId) return { error: "No clip selected" };
        handleUpdateClip(targetId, { name });
        return { success: true, clipId: targetId, name };
      };
      (window as any).__AI_DELETE_CLIP__ = (clipId?: string) => {
        const targetId = clipId || selectedClipId;
        if (!targetId) return { error: "No clip selected" };
        handleDeleteClip(targetId);
        return { success: true, deletedClipId: targetId };
      };
      (window as any).__AI_DUPLICATE_CLIP__ = (clipId?: string) => {
        const targetId = clipId || selectedClipId;
        if (!targetId) return { error: "No clip selected" };
        handleDuplicateClip(targetId);
        return { success: true, duplicatedClipId: targetId };
      };
      (window as any).__AI_SPLIT_CLIP__ = (time?: number) => {
        if (typeof time === "number") {
          handleSeek(time);
        }
        handleSplitClip();
        return { success: true, splitTime: time ?? currentTime };
      };
      (window as any).__AI_SEEK__ = (time: number) => {
        handleSeek(time);
        return { success: true, currentTime: time };
      };
      (window as any).__AI_GET_PROJECT_STATE__ = () => ({
        currentTime,
        isPlaying,
        aspectRatio,
        selectedClipId,
        clipsCount: clips.length,
        clips,
      });
    }
    return () => {
      if (typeof window !== "undefined") {
        delete (window as any).__AI_ADD_CLIP__;
        delete (window as any).__AI_CREATE_TRACK__;
        delete (window as any).__AI_DELETE_TRACK__;
        delete (window as any).__AI_SELECT_CLIP__;
        delete (window as any).__AI_UPDATE_CLIP__;
        delete (window as any).__AI_SET_CLIP_NAME__;
        delete (window as any).__AI_DELETE_CLIP__;
        delete (window as any).__AI_DUPLICATE_CLIP__;
        delete (window as any).__AI_SPLIT_CLIP__;
        delete (window as any).__AI_SEEK__;
        delete (window as any).__AI_GET_PROJECT_STATE__;
      }
    };
  }, [
    handleAddClipFromAi,
    handleCreateTrack,
    handleDeleteTrack,
    handleUpdateClip,
    handleDeleteClip,
    handleDuplicateClip,
    handleSplitClip,
    handleSeek,
    setSelectedClipId,
    selectedClipId,
    currentTime,
    isPlaying,
    aspectRatio,
    clips,
  ]);

  // Hook live editor handlers into the local MCP Server Bridge
  useEffect(() => {
    mcpBridge.init({
      getState: () => ({
        currentTime,
        totalDuration,
        aspectRatio,
        isPlaying,
        selectedClipId,
        clips,
        timelineVersion: timelineVersionRef.current,
        activeColorGrade: selectedClip?.colorGrade || globalPreviewGrade,
        activeTransform,
      }),
      onApplyColorGrade: (grade) => handleUpdateColorGrade(grade, true),
      onUpdateTransform: (t) => handleUpdateTransform(t),
      onSplitClip: (time) => {
        if (time !== undefined && Math.abs(time - currentTime) > 0.05) {
          handleSeek(time);
          setTimeout(() => handleSplitClip(), 30);
        } else {
          handleSplitClip();
        }
      },
      onRippleDelete: (start, end) => {
        const target = clips.find(
          (c) =>
            (c.start >= start - 0.1 && c.start + c.duration <= end + 0.1) ||
            (start >= c.start && end <= c.start + c.duration)
        );
        if (target) {
          setSelectedClipId(target.id);
          setTimeout(() => handleRippleDeleteClip(), 30);
        }
      },
      onSetAspectRatio: (ratio) => {
        recordHistory("AI: Set Aspect Ratio");
        setAspectRatio(ratio);
      },
      onPlaybackControl: (action, seekTime) => {
        if (action === "play") setIsPlaying(true);
        else if (action === "pause") setIsPlaying(false);
        else if (action === "toggle") setIsPlaying((p) => !p);
        else if (action === "seek" && seekTime !== undefined) handleSeek(seekTime);
      },
      onCaptureFrame: captureCurrentFrame,
      onAddText: handleAddTextOverlay,
      onCreateTrack: handleCreateTrack,
      onDeleteTrack: handleDeleteTrack,
      onAddClip: handleAddClipFromAi,
      onTranscriptReady: (words) => {
        recordHistory("AI: Add Captions");
        setTranscriptWords(words);
        const cues = buildCaptionCuesFromWords(words, { maxWordsPerCue: 6, maxDurationSec: 3.5 });
        setCaptionCues(cues);
        setClips((prev) => {
          const nonCap = prev.filter((c) => c.type !== "caption" && !c.id.startsWith("cap_node_"));
          if (cues.length === 0) return nonCap;
          const capNodes: TimelineClip[] = cues.map((cue, idx) => ({
            id: `cap_node_${cue.id || idx}`,
            name: cue.text.slice(0, 28) || `Caption ${idx + 1}`,
            type: "caption",
            trackId: "captions1",
            start: Number(cue.start.toFixed(2)),
            duration: Number(Math.max(0.25, cue.end - cue.start).toFixed(2)),
            color: "bg-orange-500/85 border-orange-300/60",
            captionCueId: cue.id,
            captionStyleId: captionStyleIdRef.current,
            textOverlay: buildCaptionTextOverlay(cue.text, captionStyleIdRef.current),
          }));
          return [...nonCap, ...capNodes];
        });
      },
      onApplyVideoEffect: (p) => {
        recordHistory(`AI Effect: ${p.name}`);
        const newId = `fx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const safeStart =
          typeof p.start === "number" && Number.isFinite(p.start) ? Math.max(0, p.start) : currentTime;
        const safeDuration =
          typeof p.duration === "number" && Number.isFinite(p.duration) ? Math.max(0.25, p.duration) : 2.0;
        const safeAmount =
          typeof p.amount === "number" && Number.isFinite(p.amount)
            ? Math.max(0, Math.min(100, p.amount))
            : 100;
        const effectParams: Record<string, number | boolean> = {};
        if (p.parameters) {
          for (const [k, v] of Object.entries(p.parameters)) {
            if ((typeof v === "number" && Number.isFinite(v)) || typeof v === "boolean") {
              effectParams[k] = v;
            }
          }
        }
        if (p.filterCss) {
          (effectParams as Record<string, unknown>).filterCss = p.filterCss;
        }
        const effectTrackId = resolveCompatibleTrackId({
          nodeType: "effect",
          tracks: timelineTracks,
        });
        setClips((prev) => {
          const placed = resolveNonOverlappingTrackAndStart({
            clips: prev,
            tracks: timelineTracks,
            nodeType: "effect",
            preferredTrackId: effectTrackId,
            desiredStart: safeStart,
            duration: safeDuration,
          });
          const newClip: TimelineClip = {
            id: newId,
            name: p.name,
            type: "effect",
            trackId: placed.trackId,
            start: placed.start,
            duration: safeDuration,
            color: "bg-violet-950/70 border-violet-400/50",
            effectConfig: {
              effectId: (p.effectId || `custom_${Date.now()}`) as any,
              name: p.name,
              amount: safeAmount,
              fadeIn: 0,
              fadeOut: 0,
              applyTo: p.applyTo ?? "all",
              params: effectParams,
              paramsSchema: p.paramsSchema,
              animateInOut: Boolean(p.animateInOut),
              entryDuration: p.entryDuration ?? 0.8,
              exitDuration: p.exitDuration ?? 0.6,
              code: p.code,
            },
          };
          return [...prev, newClip];
        });
        setSelectedClipId(newId);
        return newId;
      },
      getCaptions: () => ({
        captionCues: captionCuesRef.current,
        captionStyleId: captionStyleIdRef.current,
      }),
      onImportMediaFile: async (params) => {
        const filePath = params.filePath;
        const name = params.name || filePath.split("/").pop() || "Imported Media";
        let resolvedUrl = filePath;
        if (typeof window !== "undefined" && (window as any).__TAURI_INTERNALS__) {
          try {
            const { convertFileSrc } = await import("@tauri-apps/api/core");
            resolvedUrl = convertFileSrc(filePath);
          } catch {
            // fallback to raw path
          }
        } else if (import.meta.env.DEV && filePath.startsWith("/")) {
          resolvedUrl = `/@fs${filePath}`;
        }
        const id = `media_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        setUploadedMedia((prev) => {
          const existing = prev.find((m) => m.filePath === filePath);
          if (existing) return prev;
          return [
            ...prev,
            {
              id,
              name,
              type: params.type ?? "video",
              url: resolvedUrl,
              filePath,
              offline: false,
            },
          ];
        });
        setActiveVideoUrl((prev) => prev || resolvedUrl);
        return { id, url: resolvedUrl, filePath, name };
      },
      onApplyAgentEdits: (edits) => applyAgentPlanEditsRef.current(edits, edits.summary),
    });
  }, [
    clips,
    currentTime,
    totalDuration,
    aspectRatio,
    isPlaying,
    selectedClipId,
    selectedClip,
    globalPreviewGrade,
    activeTransform,
    handleSeek,
    captureCurrentFrame,
    handleAddTextOverlay,
    handleCreateTrack,
    handleDeleteTrack,
    handleAddClipFromAi,
  ]);

  // Sync state mutations to MCP clients (throttled to structural/selection changes, never 60fps playhead ticks)
  useEffect(() => {
    mcpBridge.notifyStateChange();
  }, [clips, aspectRatio, isPlaying, selectedClipId]);

  const formatAttachmentTime = (sec: number) => {
    const safe = Math.max(0, sec);
    const mins = Math.floor(safe / 60);
    const secs = Math.floor(safe % 60);
    const tenths = Math.floor((safe - Math.floor(safe)) * 10);
    return `${mins}:${secs.toString().padStart(2, "0")}.${tenths}`;
  };

  const handleAddToChatFromTimeline = useCallback(
    (payload: { range: TimelineRangeSelection | null; clips: TimelineClip[] }) => {
      const targetClips = payload.clips;
      const range = payload.range;
      const startTime = range
        ? range.start
        : targetClips.length > 0
        ? Math.min(...targetClips.map((c) => c.start))
        : currentTime;
      const endTime = range
        ? range.end
        : targetClips.length > 0
        ? Math.max(...targetClips.map((c) => c.start + c.duration))
        : currentTime;
      const duration = Math.max(0, Number((endTime - startTime).toFixed(2)));
      const rangeLabel = `${formatAttachmentTime(startTime)}–${formatAttachmentTime(endTime)}`;
      const label =
        targetClips.length > 1 && !range
          ? `${targetClips.length} clips · ${rangeLabel}`
          : targetClips.length > 0 && range
          ? `${rangeLabel} (${targetClips.length})`
          : rangeLabel;

      const trackIdxMap = new Map<string, number>();
      timelineTracks.forEach((t, idx) => trackIdxMap.set(t.id, t.index ?? idx));

      const attachment: ChatContextAttachment = {
        id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        kind: range ? "range" : "clips",
        label,
        startTime: Number(startTime.toFixed(3)),
        endTime: Number(endTime.toFixed(3)),
        duration,
        clips: targetClips.map((c) => ({
          id: c.id,
          name: c.name,
          type: c.type ?? "unknown",
          trackId: c.trackId,
          trackIndex: trackIdxMap.get(c.trackId) ?? 0,
          startTime: Number(c.start.toFixed(3)),
          duration: Number(c.duration.toFixed(3)),
        })),
      };

      const primaryClip = targetClips[0];
      if (attachment.frameImageDataUrl && primaryClip) {
        const assetId = primaryClip.mediaId || primaryClip.id;
        const sourceTimeMs = computeTimelineSourceTimeMs(primaryClip, startTime);
        void resolveTimelineFrameReference(assetId, sourceTimeMs, attachment.frameImageDataUrl).then(
          (frameRef) => {
            setDraftAttachments((prev) =>
              prev.map((a) => (a.id === attachment.id ? { ...a, frameRef } : a))
            );
          }
        );
      }
      setDraftAttachments((prev) => [...prev, attachment]);
      setIsRightCollapsed(false);
      setCopilotFocusSignal((n) => n + 1);
      if ((getStoredUserSettings().executionBackend ?? "cli") === "cli") {
        dispatchSendToAgent({ range, clips: targetClips });
      }
    },
    [currentTime, setDraftAttachments, timelineTracks]
  );

  const handleFocusAttachment = useCallback(
    (att: ChatContextAttachment) => {
      handleSeek(att.startTime);
      setSelectedRange({ start: att.startTime, end: att.endTime });
      if (att.clips.length > 0) {
        setSelectedClipIds(att.clips.map((c) => c.id));
      }
    },
    [handleSeek]
  );

  const handleAttachCurrentSelection = useCallback(() => {
    const selClips = clips.filter((c) => selectedClipIds.includes(c.id));
    if (!selectedRange && selClips.length === 0) {
      toast.info("Select a timeline range (Shift+Drag ruler) or clips first");
      return;
    }
    handleAddToChatFromTimeline({ range: selectedRange, clips: selClips });
  }, [clips, handleAddToChatFromTimeline, selectedClipIds, selectedRange]);

  const handleToggleCircleFrame = useCallback(() => {
    setIsCircleFrameActive((prev) => {
      const next = !prev;
      if (next) {
        setIsPlaying(false);
      }
      return next;
    });
  }, [setIsPlaying]);

  const handleCircleFrameRegion = useCallback(
    (region: {
      xPct: number;
      yPct: number;
      wPct: number;
      hPct: number;
      timeSec: number;
      frameImageDataUrl?: string;
    }) => {
      const activeAtTime = clips.filter(
        (c) => region.timeSec >= c.start && region.timeSec <= c.start + c.duration
      );
      const trackIdxMap = new Map<string, number>();
      timelineTracks.forEach((t, idx) => trackIdxMap.set(t.id, t.index ?? idx));

      const centerXPct = Number((region.xPct + region.wPct / 2).toFixed(1));
      const centerYPct = Number((region.yPct + region.hPct / 2).toFixed(1));
      const vZone = centerYPct < 33.3 ? "top" : centerYPct > 66.6 ? "bottom" : "middle";
      const hZone = centerXPct < 33.3 ? "left" : centerXPct > 66.6 ? "right" : "center";
      const quadrant = vZone === "middle" && hZone === "center" ? "center" : `${vZone}-${hZone}`;
      const timeSecRounded = Number(region.timeSec.toFixed(3));

      const label = `Frame ${formatAttachmentTime(region.timeSec)} (${Math.round(region.xPct)}%,${Math.round(region.yPct)}% · ${Math.round(region.wPct)}×${Math.round(region.hPct)}%)`;
      const attachment: ChatContextAttachment = {
        id: `att_frame_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        kind: activeAtTime.length > 0 ? "clips" : "range",
        label,
        startTime: timeSecRounded,
        endTime: timeSecRounded,
        duration: 0,
        region: {
          xPct: Number(region.xPct.toFixed(1)),
          yPct: Number(region.yPct.toFixed(1)),
          wPct: Number(region.wPct.toFixed(1)),
          hPct: Number(region.hPct.toFixed(1)),
          centerXPct,
          centerYPct,
          quadrant,
          timeSec: timeSecRounded,
        },
        frameImageDataUrl: region.frameImageDataUrl,
        clips: activeAtTime.map((c) => ({
          id: c.id,
          name: c.name,
          type: c.type ?? "unknown",
          trackId: c.trackId,
          trackIndex: trackIdxMap.get(c.trackId) ?? 0,
          startTime: Number(c.start.toFixed(3)),
          duration: Number(c.duration.toFixed(3)),
        })),
      };

      const primaryClip = activeAtTime[0];
      if (attachment.frameImageDataUrl && primaryClip) {
        const assetId = primaryClip.mediaId || primaryClip.id;
        const sourceTimeMs = computeTimelineSourceTimeMs(primaryClip, region.timeSec);
        void resolveTimelineFrameReference(assetId, sourceTimeMs, attachment.frameImageDataUrl).then(
          (frameRef) => {
            setDraftAttachments((prev) =>
              prev.map((a) => (a.id === attachment.id ? { ...a, frameRef } : a))
            );
          }
        );
      }
      setDraftAttachments((prev) => [...prev, attachment]);
      setIsCircleFrameActive(false);
      setIsRightCollapsed(false);
      setCopilotFocusSignal((n) => n + 1);
      if ((getStoredUserSettings().executionBackend ?? "cli") === "cli") {
        dispatchSendToAgent({
          clips: activeAtTime,
          screenshotDataUrl: region.frameImageDataUrl,
          note: `Highlighted region at ${region.timeSec.toFixed(2)}s (${Math.round(region.xPct)}%,${Math.round(region.yPct)}% ${Math.round(region.wPct)}x${Math.round(region.hPct)}%)`,
        });
      }
    },
    [clips, setDraftAttachments, timelineTracks]
  );

  const applyStageAndTextCommands = useCallback(
    (commands: EngineCommand[]): string[] => {
      const applied: string[] = [];
      for (const cmd of commands) {
        if (cmd.type === "APPLY_STAGE_GRID") {
          const presetId = typeof cmd.presetId === "string" ? cmd.presetId : undefined;
          const preset =
            DEFAULT_STAGE_PRESETS.find((p) => p.id === presetId) ||
            suggestStagePreset(uploadedMedia, clips);
          const assigned = autoAssignSlots(preset, uploadedMedia, timelineTracks, clips);
          const duration =
            typeof cmd.duration === "number" && Number.isFinite(cmd.duration) && cmd.duration > 0
              ? cmd.duration
              : 6.0;
          handleApplyStageNode(preset, assigned, duration);
          applied.push(`apply_stage_grid(preset="${preset.id}", duration=${duration})`);
        } else if (cmd.type === "ADD_TEXT") {
          const anyCmd = cmd as Record<string, any>;
          const textValue =
            typeof anyCmd.text === "string" && anyCmd.text.trim() ? anyCmd.text.trim() : "Title";
          const style = typeof anyCmd.style === "string" ? anyCmd.style : undefined;
          const start =
            typeof anyCmd.startTime === "number" && Number.isFinite(anyCmd.startTime)
              ? Math.max(0, anyCmd.startTime)
              : currentTime;
          const duration =
            typeof anyCmd.duration === "number" && Number.isFinite(anyCmd.duration) && anyCmd.duration > 0
              ? anyCmd.duration
              : 3;
          const fontSize =
            typeof anyCmd.fontSize === "number" && Number.isFinite(anyCmd.fontSize) && anyCmd.fontSize > 0
              ? anyCmd.fontSize
              : style === "hook"
                ? 64
                : 42;
          const color =
            typeof anyCmd.color === "string" && anyCmd.color.trim() ? anyCmd.color : "#ffffff";
          const name =
            typeof anyCmd.name === "string" && anyCmd.name.trim()
              ? anyCmd.name
              : style === "hook"
                ? "Hook Title"
                : textValue.slice(0, 24);
          const existingTextTrack = timelineTracks.find((t) => t.type === "text" || t.id.startsWith("text"));
          const textTrackId = existingTextTrack?.id || "text1";
          const newTextClip: TimelineClip = {
            id: `txt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            name,
            type: "text",
            trackId: textTrackId,
            start: Number(start.toFixed(2)),
            duration: Number(duration.toFixed(2)),
            offset: 0,
            color: "bg-orange-950/60 border-orange-500/50",
            textOverlay: {
              text: textValue,
              fontSize,
              color,
              position: (anyCmd.position as "top" | "center" | "bottom") || (style === "hook" ? "center" : "bottom"),
              fontFamily: anyCmd.fontFamily || "'Inter', system-ui, sans-serif",
              fontWeight: typeof anyCmd.fontWeight === "number" ? anyCmd.fontWeight : 700,
              italic: Boolean(anyCmd.italic),
              textAlign: (anyCmd.textAlign as "left" | "center" | "right") || "center",
              backgroundColor: anyCmd.backgroundColor,
              outlineColor: anyCmd.outlineColor,
              animationIn: (anyCmd.animationIn as TextAnimationId) || "none",
              animationOut: (anyCmd.animationOut as TextAnimationId) || "none",
              animationDuration: 0.4,
              outDuration: 0.3,
              behindSubject: Boolean(anyCmd.behindSubject),
            },
          };
          setClips((prev) => [...prev, newTextClip]);
          setSelectedClipId(newTextClip.id);
          applied.push(`add_text(text="${textValue.slice(0, 24)}", start=${start})`);
        } else if (cmd.type === "UPDATE_TEXT") {
          const anyCmd = cmd as Record<string, any>;
          const applyToAll = Boolean(anyCmd.applyToAll);
          const targetId = anyCmd.clipId;
          const patch: Partial<NonNullable<TimelineClip["textOverlay"]>> = {};
          if (anyCmd.fontFamily !== undefined) patch.fontFamily = anyCmd.fontFamily;
          if (anyCmd.fontSize !== undefined) patch.fontSize = anyCmd.fontSize;
          if (anyCmd.fontWeight !== undefined) patch.fontWeight = anyCmd.fontWeight;
          if (anyCmd.italic !== undefined) patch.italic = anyCmd.italic;
          if (anyCmd.color !== undefined) patch.color = anyCmd.color;
          if (anyCmd.backgroundColor !== undefined) patch.backgroundColor = anyCmd.backgroundColor;
          if (anyCmd.outlineColor !== undefined) patch.outlineColor = anyCmd.outlineColor;
          if (anyCmd.position !== undefined) patch.position = anyCmd.position;
          if (anyCmd.textAlign !== undefined) patch.textAlign = anyCmd.textAlign;
          if (anyCmd.animationIn !== undefined) patch.animationIn = anyCmd.animationIn;
          if (anyCmd.animationOut !== undefined) patch.animationOut = anyCmd.animationOut;
          if (anyCmd.behindSubject !== undefined) patch.behindSubject = anyCmd.behindSubject;
          setClips((prev) =>
            prev.map((c) => {
              if (!(c.type === "text" || Boolean(c.textOverlay?.text)) || !c.textOverlay) return c;
              if (!applyToAll && targetId && c.id !== targetId) return c;
              return {
                ...c,
                textOverlay: {
                  ...c.textOverlay,
                  ...patch,
                  ...(!applyToAll && anyCmd.text !== undefined ? { text: anyCmd.text } : {}),
                },
              };
            })
          );
          applied.push(`update_text(${applyToAll ? "all" : targetId || "selected"})`);
        } else if (cmd.type === "APPLY_CAMERA_MOTION") {
          const PRESET_ALIAS_MAP: Record<string, string> = {
            "dynamic-zoom": "motion-zoom-in",
            "push-in": "motion-cinematic-push",
            "pull-back": "motion-pull-back",
            "pan-left": "motion-pan-left",
            "pan-right": "motion-pan-right",
            "tilt-up": "motion-tilt-up",
            "tilt-down": "motion-tilt-down",
            "whip-pan": "motion-whip-pan",
            "crash-zoom": "motion-crash-zoom",
            "dutch-tilt": "motion-dutch-tilt",
            "breathing": "motion-breathing",
            "organic-drift": "motion-drift",
          };
          const VALID_EASINGS: ReadonlySet<string> = new Set([
            "linear",
            "ease-in",
            "ease-out",
            "ease-in-out",
            "cubic-bezier",
          ]);
          const rawPresetId = typeof cmd.presetId === "string" ? cmd.presetId.trim() : "";
          const resolvedId = PRESET_ALIAS_MAP[rawPresetId] ?? rawPresetId;
          const preset =
            CAMERA_MOTION_PRESETS.find((m) => m.id === resolvedId) ||
            CAMERA_MOTION_PRESETS.find((m) =>
              m.name.toLowerCase().includes(rawPresetId.toLowerCase())
            ) ||
            CAMERA_MOTION_PRESETS[0];
          handleApplyCameraMotion(preset, {
            startTime:
              typeof cmd.startTime === "number" && Number.isFinite(cmd.startTime) && cmd.startTime >= 0
                ? cmd.startTime
                : undefined,
            duration:
              typeof cmd.duration === "number" && Number.isFinite(cmd.duration) && cmd.duration > 0
                ? cmd.duration
                : undefined,
            trackId:
              typeof cmd.trackId === "string" && cmd.trackId.trim()
                ? cmd.trackId.trim()
                : undefined,
            intensity:
              typeof cmd.intensity === "number" && Number.isFinite(cmd.intensity)
                ? cmd.intensity
                : undefined,
            easing:
              typeof cmd.easing === "string" && VALID_EASINGS.has(cmd.easing)
                ? (cmd.easing as EasingType)
                : undefined,
          });
          applied.push(`apply_camera_motion(preset="${preset.id}")`);
        }
      }
      return applied;
    },
    [
      uploadedMedia,
      clips,
      timelineTracks,
      currentTime,
      handleApplyStageNode,
      handleCreateElement,
      handleApplyCameraMotion,
    ]
  );

  // Applies AI caption-track changes; callers record the undo step first.
  const applyCaptionChanges = (changes: { captionCues?: CaptionCue[]; captionStyleId?: string }): string[] => {
    const applied: string[] = [];
    if (changes.captionCues !== undefined) {
      setCaptionCues(changes.captionCues);
      applied.push(`set_captions(cues=${changes.captionCues.length})`);
    }
    if (changes.captionStyleId !== undefined) {
      setCaptionStyleId(changes.captionStyleId as CaptionStyleId);
      applied.push(`set_caption_style(id="${changes.captionStyleId}")`);
    }
    return applied;
  };

  const handleSendPrompt = async (text: string, attachedChips?: ChatContextAttachment[]) => {
    const activeAttachments = attachedChips && attachedChips.length > 0 ? attachedChips : draftAttachments;
    if ((!text.trim() && activeAttachments.length === 0) || isAiThinking) return;

    // If a Region is selected, automatically scope the prompt to its exact time range!
    const isRegion = selectedClip && (selectedClip.name.toLowerCase().includes("region") || (selectedClip.trackId === "v2" && !selectedClip.url));
    const queryPrompt = isRegion && !text.toLowerCase().includes("range")
      ? `range ${selectedClip.start.toFixed(2)}s to ${(selectedClip.start + selectedClip.duration).toFixed(2)}s: ${text}`
      : text;

    // Immediately post user prompt & auto-title session if still "New chat"
    const userMsgId = `u_${Date.now()}`;
    const userMsg: ChatMessage = {
      id: userMsgId,
      role: "user",
      text,
      attachments: activeAttachments.length > 0 ? activeAttachments : undefined,
      timestamp: "Now",
    };

    setChatSessions((prev) =>
      prev.map((s) => {
        if (s.id !== activeChatSession?.id) return s;
        const shouldAutoTitle = s.title === "New chat" || s.messages.filter((m) => m.role === "user").length === 0;
        return {
          ...s,
          title: shouldAutoTitle ? deriveChatTitle(text) : s.title,
          messages: [...s.messages, userMsg],
          draftAttachments: [],
          updatedAt: Date.now(),
        };
      })
    );

    setIsAiThinking(true);
    setLiveAgentSteps([]);

    try {
      const isTextSelected = Boolean(
        selectedClip && (selectedClip.type === "text" || selectedClip.textOverlay?.text)
      );
      const wantsBehindSubject =
        /(behind\s+(?:the\s+)?(?:person|subject|people|speaker|me|man|woman|body)|subject\s+mask|occlude)/i.test(
          text
        );
      const wantsMotionEffect =
        (isTextSelected &&
          /(effect|anim|letter|alphabet|bounce|wave|spin|glow|fade|slide|pop|kinetic|go in|go out|reveal|blur)/i.test(
            text
          )) ||
        /(text effect|alphabet|letter.*effect|kinetic text)/i.test(text);

      if (wantsBehindSubject || wantsMotionEffect) {
        const { generateTextEffectFromPrompt } = await import("@/lib/text-effect-runner");
        const generated = wantsMotionEffect
          ? await generateTextEffectFromPrompt(text)
          : null;
        let targetClip = isTextSelected ? selectedClip! : null;

        if (!targetClip) {
          const textTrack =
            timelineTracks.find((t) => t.type === "text" || t.id.startsWith("text"))?.id ||
            "text1";
          const newId = `text_${Date.now()}`;
          targetClip = {
            id: newId,
            name: generated?.name || (wantsBehindSubject ? "Behind Subject" : "AI Text"),
            type: "text",
            trackId: textTrack,
            start: Number(currentTime.toFixed(2)),
            duration: 3.5,
            color: "bg-orange-950/60 border-orange-500/50",
            textOverlay: {
              text: "Your Story Starts Here",
              fontSize: 64,
              color: "#FFFFFF",
              position: "center",
              fontFamily: "'Inter', 'SF Pro Display', system-ui, sans-serif",
              fontWeight: 700,
              textAlign: "center",
              animationIn: "none",
              animationOut: "none",
              animationDuration: 0.65,
              outDuration: 0.55,
              behindSubject: wantsBehindSubject || undefined,
              ...(generated
                ? {
                    customEffectName: generated.name,
                    customEffectPrompt: text,
                    customEffectCode: generated.code,
                  }
                : {}),
            },
          };
          setClips((prev) => [...prev, targetClip!]);
          setSelectedClipId(newId);
        } else {
          handleUpdateTextOverlay(targetClip.id, {
            ...(wantsBehindSubject ? { behindSubject: true } : {}),
            ...(generated
              ? {
                  customEffectName: generated.name,
                  customEffectPrompt: text,
                  customEffectCode: generated.code,
                }
              : {}),
          });
        }

        setCurrentTime(targetClip.start);

        const summaryParts: string[] = [];
        if (generated) summaryParts.push(`custom effect **${generated.name}**`);
        if (wantsBehindSubject) summaryParts.push("**Behind Person (AI Mask)**");

        const replyMsg: ChatMessage = {
          id: `a_${Date.now()}`,
          role: "assistant",
          text: generated
            ? `Applied ${summaryParts.join(" + ")} to "${targetClip.textOverlay?.text || targetClip.name}". You can pair it with any built-in motion or edit its Sucrase TypeScript code in **Text → Motion**.\n\n\`\`\`ts\n${generated.code}\n\`\`\``
            : `Enabled **Behind Person (AI Mask)** on "${targetClip.textOverlay?.text || targetClip.name}" using MediaPipe subject segmentation. You can pair it with any built-in or AI text effect in **Text → Motion**.`,
          timestamp: "Now",
        };
        setChatSessions((prev) =>
          prev.map((s) =>
            s.id === activeChatSession?.id
              ? { ...s, messages: [...s.messages, replyMsg], updatedAt: Date.now() }
              : s
          )
        );
        return;
      }

      const capturedVersion = timelineVersionRef.current;
      const capturedCaptionCues = captionCuesRef.current;
      const capturedCaptionStyleId = captionStyleIdRef.current;
      const chatHistory = (activeChatSession?.messages ?? [])
        .filter((m) => m.text && m.text.trim().length > 0)
        .slice(-16)
        .map((m) => ({ role: m.role, text: m.text }));
      const response = await executeAiEditorPrompt({
        prompt: queryPrompt,
        chatHistory,
        clips,
        elements,
        currentTime,
        selectedClipId,
        selectedClipIds,
        attachments: activeAttachments,
        timelineVersion: capturedVersion,
        aspectRatio,
        totalDuration,
        tracks: timelineTracks,
        projectId: currentProject?.id,
        projectName,
        captionCues: capturedCaptionCues,
        captionStyleId: capturedCaptionStyleId,
        onStep: (step) => {
          setLiveAgentSteps((prev) => {
            const idx = prev.findIndex((s) => s.id === step.id);
            if (idx >= 0) {
              const next = [...prev];
              next[idx] = step;
              return next;
            }
            return [...prev, step];
          });
        },
      });

      const planVersion = capturedVersion;
      const responseHasClipOrAspectChanges =
        (response.commands?.length ?? 0) > 0 ||
        (response.updatedClips?.length ?? 0) > 0 ||
        Boolean(response.aspectRatio);
      const responseHasCaptionChanges =
        response.captionCues !== undefined || response.captionStyleId !== undefined;
      const clipsChangedDuringRun = timelineVersionRef.current !== capturedVersion;
      const captionsChangedDuringRun =
        captionCuesRef.current !== capturedCaptionCues ||
        captionStyleIdRef.current !== capturedCaptionStyleId;

      console.info("[Editor] AI response received:", {
        capturedVersion,
        currentVersion: timelineVersionRef.current,
        commandsCount: response.commands?.length ?? 0,
        updatedClipsCount: response.updatedClips?.length ?? 0,
        captionCuesCount: response.captionCues?.length,
        captionStyleId: response.captionStyleId,
        clipsChangedDuringRun,
        captionsChangedDuringRun,
        executionMode,
      });

      if (
        (responseHasClipOrAspectChanges && clipsChangedDuringRun) ||
        (responseHasCaptionChanges && captionsChangedDuringRun)
      ) {
        console.warn("[Editor] Stale edit guard blocked AI edits:", {
          responseHasClipOrAspectChanges,
          clipsChangedDuringRun,
          responseHasCaptionChanges,
          captionsChangedDuringRun,
        });
        setChatMessages((prev) => [
          ...prev,
          {
            id: `a_${Date.now()}`,
            role: "assistant",
            text:
              "The timeline changed while I was working, so I did not apply my edits and kept your changes. Send the request again to apply it to the current timeline.",
            steps: response.steps,
            timestamp: "Now",
            isFallback: response.isFallback,
          },
        ]);
        return;
      }

      if (response.requiresClarification || response.clarification) {
        setChatMessages((prev) => [
          ...prev,
          {
            id: `a_${Date.now()}`,
            role: "assistant",
            text: response.explanation,
            steps: response.steps,
            clarification: response.clarification,
            timestamp: "Now",
            isFallback: response.isFallback,
          },
        ]);
        return;
      }

      const needsConfirmation = requiresConfirmationForPlan(
        executionMode,
        response.commands || [],
        response.aspectRatio,
        responseHasCaptionChanges
      );

      if (needsConfirmation) {
        setChatMessages((prev) => [
          ...prev,
          {
            id: `a_${Date.now()}`,
            role: "assistant",
            text: responseHasCaptionChanges
              ? `${response.explanation}

Caption changes will be applied when you approve this plan.`
              : response.explanation,
            steps: response.steps,
            proposedPlan: {
              commands: response.commands || [],
              aspectRatio: response.aspectRatio,
              summary: response.explanation,
              status: "pending",
              timelineVersion: planVersion,
              ...(response.captionCues !== undefined ? { captionCues: response.captionCues } : {}),
              ...(response.captionStyleId !== undefined ? { captionStyleId: response.captionStyleId } : {}),
            },
            timestamp: "Now",
            isFallback: response.isFallback,
          },
        ]);
        return;
      }

      const executedCmdStrings: string[] = [];
      let assistantText = response.explanation;
      const finalSteps: AgentStep[] = [...(response.steps ?? [])];
      // One undo step per AI run, covering clip, aspect-ratio and caption changes.
      let historyRecorded = false;
      const recordRunHistory = () => {
        if (historyRecorded) return;
        historyRecorded = true;
        recordHistory("Copilot: " + text);
      };

      // updatedClips is the agent's final timeline, which already contains the
      // effect of its timeline commands, so those commands must not be replayed.
      const appliedAgentTimeline = Boolean(response.updatedClips && response.updatedClips.length > 0);
      if (response.updatedClips && appliedAgentTimeline) {
        recordRunHistory();
        if (response.aspectRatio) {
          setAspectRatio(response.aspectRatio as AspectRatio);
        }
        setClips(response.updatedClips);
        executedCmdStrings.push("Updated timeline.tsx");
        finalSteps.push({
          id: `apply_tsx_${Date.now()}`,
          kind: "apply",
          label: `Synced ${response.updatedClips.length} clip(s) to timeline.tsx`,
          status: "done",
        });
      }

      if (response.commands && response.commands.length > 0) {
        const timelineCommands = appliedAgentTimeline
          ? []
          : response.commands.filter(
              (c) =>
                c.type !== "APPLY_STAGE_GRID" &&
                c.type !== "ADD_TEXT" &&
                c.type !== "UPDATE_TEXT" &&
                c.type !== "APPLY_CAMERA_MOTION"
            );

        if (timelineCommands.length > 0) {
          const batchResult = executeValidatedBatch(
            {
              batchId: `batch_${Date.now()}`,
              timelineVersion: planVersion,
              commands: timelineCommands,
              explanation: response.explanation,
              reversibility: "reversible_timeline",
            },
            clips,
            currentTime,
            selectedClipId,
            timelineVersionRef.current,
            defaultResourceRegistry
          );

          if (!batchResult.committed) {
            setChatMessages((prev) => [
              ...prev,
              {
                id: `a_${Date.now()}`,
                role: "assistant",
                text: `Rejected invalid operation batch: ${batchResult.error || "Validation failed"}`,
                steps: finalSteps,
                timestamp: "Now",
              },
            ]);
            return;
          }

          recordRunHistory();
          if (response.aspectRatio) {
            setAspectRatio(response.aspectRatio as AspectRatio);
          }
          setClips(batchResult.updatedClips);
          executedCmdStrings.push(...batchResult.executedCommands);

          // Sync activeTransform if visual clip was modified by AI command
          const activeTarget =
            batchResult.updatedClips.find((c) => c.id === selectedClipId) ||
            batchResult.updatedClips.find((c) => c.type !== "audio");
          if (activeTarget?.transform) {
            const t = activeTarget.transform;
            setActiveTransform({
              scale: t.scale?.x ?? 1.0,
              scaleX: t.scale?.x ?? 1.0,
              scaleY: t.scale?.y ?? 1.0,
              positionX: t.position?.x ?? 0,
              positionY: t.position?.y ?? 0,
              rotation: t.rotation ?? 0,
              opacity: t.opacity ?? 1.0,
            });
          }
        } else if (response.aspectRatio && !appliedAgentTimeline) {
          recordRunHistory();
          setAspectRatio(response.aspectRatio as AspectRatio);
        }

        const uiCmdStrings = applyStageAndTextCommands(response.commands);
        executedCmdStrings.push(...uiCmdStrings);
        finalSteps.push({
          id: "step_apply",
          kind: "apply",
          label: `Updated timeline.tsx (${executedCmdStrings.length} edit${executedCmdStrings.length === 1 ? "" : "s"} in .loupe)`,
          status: "done",
        });
      } else if (response.aspectRatio && !appliedAgentTimeline) {
        recordRunHistory();
        setAspectRatio(response.aspectRatio as AspectRatio);
        finalSteps.push({
          id: "step_apply",
          kind: "apply",
          label: `Updated aspect ratio to ${response.aspectRatio}`,
          status: "done",
        });
      }

      if (responseHasCaptionChanges) {
        recordRunHistory();
        executedCmdStrings.push(...applyCaptionChanges(response));
        finalSteps.push({
          id: `step_apply_captions_${Date.now()}`,
          kind: "apply",
          label: "Updated captions",
          status: "done",
        });
      }

      setChatMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: "assistant",
          text: assistantText,
          commands: executedCmdStrings.length > 0 ? executedCmdStrings : undefined,
          steps: finalSteps.length > 0 ? finalSteps : undefined,
          runRecovery: response.runRecovery,
          timestamp: "Now",
          isFallback: response.isFallback,
        },
      ]);
    } catch (err: any) {
      setChatMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: "assistant",
          text: `Error processing request: ${err.message || "Unknown error"}`,
          timestamp: "Now",
        },
      ]);
    } finally {
      setIsAiThinking(false);
      setLiveAgentSteps([]);
    }
  };

  const handleAnswerClarification = (messageId: string, answer: string) => {
    setChatMessages((prev) =>
      prev.map((m) =>
        m.id === messageId && m.clarification
          ? { ...m, clarification: { ...m.clarification, answeredValue: answer } }
          : m
      )
    );
    void handleSendPrompt(answer);
  };

  // Applies agent edits (Copilot plan or MCP agent tool) as one undo step, including
  // caption changes. Returns an error message when the batch is rejected (e.g. stale).
  const applyAgentPlanEdits = (
    plan: Omit<AgentProposedPlan, "status">,
    historyLabel?: string
  ): string | null => {
    let historyRecorded = false;
    const recordPlanHistory = (actionName: string) => {
      if (historyRecorded) return;
      historyRecorded = true;
      recordHistory(historyLabel ?? actionName);
    };

    if (plan.commands.length > 0) {
      const timelineCommands = plan.commands.filter(
        (c) =>
          c.type !== "APPLY_STAGE_GRID" &&
          c.type !== "ADD_TEXT" &&
          c.type !== "UPDATE_TEXT" &&
          c.type !== "APPLY_CAMERA_MOTION"
      );

      if (timelineCommands.length > 0) {
        const batchResult = executeValidatedBatch(
          {
            batchId: `batch_${Date.now()}`,
            timelineVersion: plan.timelineVersion,
            commands: timelineCommands,
            explanation: plan.summary,
            reversibility: "reversible_timeline",
          },
          clips,
          currentTime,
          selectedClipId,
          timelineVersionRef.current,
          defaultResourceRegistry
        );

        if (!batchResult.committed) {
          return batchResult.error || "Could not apply proposed edits";
        }

        recordPlanHistory("Copilot: Apply proposed plan");
        if (plan.aspectRatio) {
          setAspectRatio(plan.aspectRatio);
        }
        setClips(batchResult.updatedClips);
      } else if (plan.aspectRatio) {
        recordPlanHistory("Copilot: Apply proposed plan");
        setAspectRatio(plan.aspectRatio);
      }

      applyStageAndTextCommands(plan.commands);
    } else if (plan.aspectRatio) {
      recordPlanHistory("Copilot: Apply proposed aspect ratio");
      setAspectRatio(plan.aspectRatio);
    }

    if (plan.captionCues !== undefined || plan.captionStyleId !== undefined) {
      recordPlanHistory("Copilot: Apply proposed plan");
      applyCaptionChanges(plan);
    }
    return null;
  };
  // The MCP bridge registers once per effect run; the ref always reaches the latest closure.
  const applyAgentPlanEditsRef = useRef(applyAgentPlanEdits);
  applyAgentPlanEditsRef.current = applyAgentPlanEdits;

  const handleApplyProposedPlan = (messageId: string) => {
    const targetMsg = chatMessages.find((m) => m.id === messageId);
    const plan = targetMsg?.proposedPlan;
    if (!plan || plan.status !== "pending") return;
    const applyError = applyAgentPlanEdits(plan);
    if (applyError) {
      toast.error(applyError);
      return;
    }

    setChatMessages((prev) =>
      prev.map((m) =>
        m.id === messageId && m.proposedPlan
          ? {
              ...m,
              proposedPlan: { ...m.proposedPlan, status: "applied" },
              steps: [
                ...(m.steps ?? []),
                {
                  id: `step_apply_${Date.now()}`,
                  kind: "apply",
                  label: `Applied ${plan.commands.length} edit${plan.commands.length === 1 ? "" : "s"} to timeline`,
                  status: "done",
                },
              ],
            }
          : m
      )
    );
    toast.success("Applied proposed edits");
  };

  const handleDiscardProposedPlan = (messageId: string) => {
    setChatMessages((prev) =>
      prev.map((m) =>
        m.id === messageId && m.proposedPlan
          ? { ...m, proposedPlan: { ...m.proposedPlan, status: "discarded" } }
          : m
      )
    );
  };

  const handleApplyTextStyleToAll = useCallback(
    (sourceClipId: string) => {
      const source = clips.find((c) => c.id === sourceClipId);
      if (!source?.textOverlay) return;
      const { text: _ignored, ...stylePatch } = source.textOverlay;
      recordHistory("Apply Text Style to All");
      setClips((prev) =>
        prev.map((c) =>
          (c.type === "text" || Boolean(c.textOverlay?.text)) && c.textOverlay && c.id !== sourceClipId
            ? {
                ...c,
                textOverlay: { ...c.textOverlay, ...stylePatch },
                ...(source.transform ? { transform: { ...source.transform } } : {}),
                ...(source.motionTransition ? { motionTransition: { ...source.motionTransition } } : {}),
              }
            : c
        )
      );
    },
    [clips, recordHistory]
  );

  const handleConvertCaptionsToTextClips = useCallback(
    (cues: CaptionCue[], styleId: CaptionStyleId) => {
      if (cues.length === 0) return;
      recordHistory("Convert Captions to Text Clips");
      const textTrack =
        timelineTracks.find((t) => t.type === "text" || t.id.startsWith("text"))?.id || "text1";
      const preset =
        CAPTION_STYLE_PRESETS.find((p) => p.id === styleId) ?? CAPTION_STYLE_PRESETS[0];

      const newClips: TimelineClip[] = cues.map((cue, idx) => ({
        id: `cap_text_${Date.now()}_${idx}`,
        name: cue.text.slice(0, 24) || `Caption ${idx + 1}`,
        type: "text",
        trackId: textTrack,
        start: Number(cue.start.toFixed(2)),
        duration: Number(Math.max(0.4, cue.end - cue.start).toFixed(2)),
        color: "bg-orange-950/60 border-orange-500/50",
        textOverlay: {
          text: preset.uppercase ? cue.text.toUpperCase() : cue.text,
          fontSize: preset.fontSize,
          color: preset.color,
          position: preset.position,
          fontFamily: preset.fontFamily,
          fontWeight: preset.fontWeight,
          textAlign: "center",
          backgroundColor:
            preset.backgroundColor !== "rgba(0, 0, 0, 0)" ? preset.backgroundColor : undefined,
          outlineColor: preset.outlineColor,
          animationIn:
            preset.animation === "pop"
              ? "pop-in"
              : preset.animation === "fade"
              ? "fade"
              : preset.animation === "slide-up"
              ? "rise-up"
              : "none",
          animationOut: "none",
          animationDuration: 0.35,
          outDuration: 0.25,
        },
      }));

      setClips((prev) => [...prev, ...newClips]);
      setSelectedClipId(newClips[0].id);
      setActiveSidebarTab("inspector");
    },
    [recordHistory, timelineTracks]
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    (window as any).__LOUPE_CAPTIONS_API__ = {
      getCues: () => captionCues,
      setCues: (cues: CaptionCue[]) => setCaptionCues(cues),
      getStyle: () => captionStyleId,
      setStyle: (id: CaptionStyleId) => setCaptionStyleId(id),
      listStyles: () => CAPTION_STYLE_PRESETS,
      convertToTextClips: () => handleConvertCaptionsToTextClips(captionCues, captionStyleId),
      applyTextStyleToAll: (clipId: string) => handleApplyTextStyleToAll(clipId),
    };
  }, [captionCues, captionStyleId, handleConvertCaptionsToTextClips, handleApplyTextStyleToAll]);

  return (
    <div className="flex flex-col h-screen w-screen bg-[#090a0f] text-[#f2f2f4] overflow-hidden">
      <EditorHeader
        projectName={projectName}
        onUpdateProjectName={handleUpdateProjectName}
        aspectRatio={aspectRatio}
        setAspectRatio={setAspectRatio}
        videoScale={videoScale}
        setVideoScale={setVideoScale}
        isSidebarFullHeight={isSidebarFullHeight}
        onToggleSidebarFullHeight={handleToggleSidebarFullHeight}
        isLeftCollapsed={isLeftCollapsed}
        onToggleLeftCollapse={() => setIsLeftCollapsed((p) => !p)}
        isTimelineCollapsed={isTimelineCollapsed}
        onToggleTimelineCollapse={() => setIsTimelineCollapsed((p) => !p)}
        isRightCollapsed={isRightCollapsed}
        onToggleRightCollapse={() => setIsRightCollapsed((p) => !p)}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onExport={() => setIsExportModalOpen(true)}
      />

      <StudioWorkspace
        isSidebarFullHeight={isSidebarFullHeight}
        onToggleSidebarFullHeight={handleToggleSidebarFullHeight}
        isLeftCollapsed={isLeftCollapsed}
        onToggleLeftCollapse={() => setIsLeftCollapsed((p) => !p)}
        isTimelineCollapsed={isTimelineCollapsed}
        onToggleTimelineCollapse={() => setIsTimelineCollapsed((p) => !p)}
        isRightCollapsed={isRightCollapsed}
        onToggleRightCollapse={() => setIsRightCollapsed((p) => !p)}
        navRail={
          <NavRail
            activeTab={activeSidebarTab}
            setActiveTab={setActiveSidebarTab}
            isCollapsed={isLeftCollapsed}
            onExpand={() => setIsLeftCollapsed(false)}
            onToggleCollapse={() => setIsLeftCollapsed((p) => !p)}
          />
        }
        leftPanel={
          <SidebarContainer
            activeTab={activeSidebarTab}
            setActiveTab={setActiveSidebarTab}
            mediaList={uploadedMedia}
            activeMediaUrl={activeVideoUrl}
            onSelectMedia={handleSelectMedia}
            onUploadFiles={handleUploadFiles}
            onDeleteMedia={handleDeleteMedia}
            onAddToTimeline={handleAddToTimeline}
            onAddMediaClipAtClientX={handleAddMediaClipAtClientX}
            onDropMediaOnCanvas={handleDropMediaOnCanvas}
            onRelinkMedia={handleRelinkMedia}
            onRelinkFolder={handleRelinkFolder}
            isFullHeight={isSidebarFullHeight}
            onToggleFullHeight={handleToggleSidebarFullHeight}
            onToggleCollapse={() => setIsLeftCollapsed((p) => !p)}
            aspectRatio={aspectRatio}
            setAspectRatio={setAspectRatio}
            selectedClip={selectedClip || (activeVisualClip ? { ...activeVisualClip, colorGrade: activeVisualClip.colorGrade || globalPreviewGrade } : null)}
            transform={activeTransform}
            onUpdateTransform={handleUpdateTransform}
            onUpdateClip={handleUpdateClip}
            onSplitClip={handleSplitClip}
            onDeleteClip={handleDeleteClip}
            onDuplicateClip={handleDuplicateClip}
            onUpdateColorGrade={handleUpdateColorGrade}
            onSelectClip={setSelectedClipId}
            timelineClips={clips}
            tracks={timelineTracks}
            currentTime={currentTime}
            onApplyStageNode={handleApplyStageNode}
            onApplyCameraMotion={handleApplyCameraMotion}
            inspectedMotionClip={inspectedMotionClip}
            onUpdateMotionTransition={handleUpdateMotionTransition}
            onApplyMotionToAllCuts={handleApplyMotionToAllCuts}
            onRemoveMotionTransition={handleRemoveMotionTransition}
            onCloseMotionInspector={() => setInspectedMotionClipId(null)}
            onCloseInspector={() => {
              setSelectedClipId(null);
              setActiveSidebarTab("media");
            }}
            onBrowseTextLibrary={(subTab) => {
              setTextLibrarySubTab(subTab ?? "titles");
              setActiveSidebarTab("text");
              setIsLeftCollapsed(false);
            }}
            onBackToInspector={() => {
              setTextLibrarySubTab("titles");
              setActiveSidebarTab("inspector");
              setIsLeftCollapsed(false);
            }}
            textLibrarySubTab={textLibrarySubTab}
            onAddSoundAsset={handleAddSoundAsset}
            onImportStockAsset={handleImportStockAsset}
            onRecordedAudio={handleRecordedAudio}
            duckDb={duckDb}
            onChangeDuckDb={setDuckDb}
            onNormalizeSelectedAudio={handleNormalizeSelectedAudio}
            onUpdateStageSlots={handleUpdateStageSlots}
            onAssignMediaToSlotTrack={handleAssignMediaToSlotTrack}
            activeStageClip={activeStageClip}
            selectedSlotIds={selectedSlotIds}
            onSelectSlotIds={setSelectedSlotIds}
            selectedElement={selectedElement}
            creativeElements={elements}
            onUpdateElement={handleUpdateElement}
            onDeleteElement={(id) => handleDeleteElements([id])}
            onDuplicateElement={handleDuplicateElement}
            onUngroupElement={handleUngroupElement}
            onReparentElement={handleReparentElement}
            onReorderElement={handleReorderElement}
            activeVisualClip={activeVisualClip}
            selectedTextClip={selectedTextClip}
            captionCues={playerCaptionCues}
            transcriptWords={transcriptWords}
            captionStyleId={captionStyleId}
            onChangeCaptionStyle={handleChangeCaptionStyle}
            onSetTranscriptData={(words, cues) => {
              setTranscriptWords(words);
              setCaptionCues(cues);
            }}
            onAddCaptionsToTimeline={(cues, styleId) => {
              if (!cues || cues.length === 0) return;
              recordHistory("Add Captions to Timeline");
              setClips((prev) => {
                const nonCap = prev.filter((c) => c.type !== "caption" && !c.id.startsWith("cap_node_"));
                const capNodes: TimelineClip[] = cues.map((cue, idx) => ({
                  id: `cap_node_${cue.id || idx}`,
                  name: cue.text.slice(0, 28) || `Caption ${idx + 1}`,
                  type: "caption",
                  trackId: "captions1",
                  start: Number(cue.start.toFixed(2)),
                  duration: Number(Math.max(0.25, cue.end - cue.start).toFixed(2)),
                  color: "bg-orange-500/85 border-orange-300/60",
                  captionCueId: cue.id,
                  captionStyleId: styleId,
                  textOverlay: buildCaptionTextOverlay(cue.text, styleId),
                }));
                return [...nonCap, ...capNodes];
              });
              toast.success(`Added ${cues.length} captions to timeline`);
            }}
            onAddTextClip={handleAddTextClip}
            onAddEffectClip={handleAddEffectClip}
            onAddSceneTemplate={handleAddSceneTemplate}
            onSaveTimelineTemplate={handleSaveTimelineTemplate}
            onApplyWireframeTemplate={handleApplyWireframeTemplate}
            onUpdateTextOverlay={handleUpdateTextOverlay}
            onPreviewTextClip={(startTime: number) => {
              setCurrentTime(startTime);
            }}
            onApplyTranscriptKeepRanges={handleApplyTranscriptKeepRanges}
            onSeekToTime={(t: number) => setCurrentTime(t)}
            onConvertCaptionsToTextClips={handleConvertCaptionsToTextClips}
            onApplyTextStyleToAll={handleApplyTextStyleToAll}
            onRequestAi={requestAiTemplate}
            onDeleteTextClip={(clipId: string) => {
              recordHistory("Delete Text Clip");
              setClips((prev) => prev.filter((c) => c.id !== clipId));
              setSelectedClipIds((prev) => prev.filter((id) => id !== clipId));
              if (selectedClipId === clipId) setSelectedClipId(null);
            }}
            activeMatteBrush={activeMatteBrush}
            onChangeMatteBrush={setActiveMatteBrush}
          />
        }
        centerCanvas={
          <VideoPlayer
            videoUrl={activeVideoUrl}
            videoRef={videoRef}
            trackOrderIds={timelineTracks.map((t) => t.id)}
            mediaType={activeMediaItem?.type || "video"}
            mediaName={activeMediaItem?.name}
            clips={playerClips}
            selectedClipId={selectedClipId}
            isPlaying={isPlaying}
            setIsPlaying={setIsPlaying}
            currentTime={currentTime}
            setCurrentTime={handleSeek}
            totalDuration={totalDuration}
            videoScale={videoScale}
            setVideoScale={setVideoScale}
            aspectRatio={aspectRatio}
            setAspectRatio={setAspectRatio}
            transform={activeTransform}
            onUpdateTransform={handleUpdateTransform}
            onRecordHistory={recordHistory}
            onDropFiles={handleUploadFiles}
            onDropMediaOnCanvas={handleDropMediaOnCanvas}
            onDropFilesOnCanvas={handleDropFilesOnCanvas}
            onRelinkMedia={(f) => handleRelinkMedia(null, f)}
            onRelinkFolder={handleRelinkFolder}
            relinkRevision={relinkRevision}
            colorGrade={selectedClip?.colorGrade || activeVisualClip?.colorGrade || (clips.length === 0 ? globalPreviewGrade : undefined)}
            skimmerTime={skimmerTime}
            onSelectClip={setSelectedClipId}
            onUpdateStageSlots={handleUpdateStageSlots}
            selectedSlotIds={selectedSlotIds}
            onSelectSlotIds={setSelectedSlotIds}
            onUndo={handleUndo}
            onRedo={handleRedo}
            canUndo={canUndo}
            canRedo={canRedo}
            creativeElements={elements}
            selectedElementIds={selectedClipIds}
            onSelectElements={handleSelectElements}
            onCreateElement={handleCreateElement}
            onUpdateElement={handleUpdateElement}
            onDeleteElements={handleDeleteElements}
            onDuplicateElement={handleDuplicateElement}
            onGroupSelected={handleGroupSelected}
            onUngroupElement={handleUngroupElement}
            onReorderElement={handleReorderElement}
            captionCues={playerCaptionCues}
            captionStyleId={captionStyleId}
            onUpdateTextOverlay={handleUpdateTextOverlay}
            onApplyTextStyleToAll={handleApplyTextStyleToAll}
            isCircleFrameActive={isCircleFrameActive}
            onCircleFrameRegion={handleCircleFrameRegion}
            annotatedRegions={draftAttachments
              .map((a) => a.region)
              .filter((r): r is NonNullable<typeof r> => Boolean(r))}
            activeMatteBrush={activeMatteBrush}
            onAddMatteBrushStroke={handleAddMatteBrushStroke}
          />
        }
        rightPanel={
          (getStoredUserSettings().executionBackend ?? "cli") === "cli" ? (
            <AgentTerminalPanel
              projectId={currentProject?.id || "default_project"}
              projectName={projectName}
              projectLocation={currentProject?.location}
              currentTime={currentTime}
              selectedClips={clips.filter((c) => selectedClipIds.includes(c.id))}
              captureFrame={async () => {
                const stageEl = document.querySelector<HTMLElement>("[data-loupe-stage]") ||
                  (videoRef.current?.closest("div.relative") as HTMLElement | null);
                const dataUrl = captureStageCompositeDataUrl(stageEl, {
                  fallbackVideo: videoRef.current,
                });
                return dataUrl ? { dataUrl } : {};
              }}
              onOpenSettings={() => navigate({ to: "/settings" })}
              onToggleCollapse={() => setIsRightCollapsed((p) => !p)}
              onCommitPlaygroundTimeline={(d) => handleCommitPlayground(d, false)}
              onCommitPlaygroundTemplate={(d) => handleCommitPlayground(d, true)}
            />
          ) : (
            <CopilotPanel
              messages={chatMessages}
              onSendMessage={handleSendPrompt}
              selectedClip={selectedClip}
              selectedClipCount={selectedClipIds.length}
              transform={activeTransform}
              onUpdateTransform={handleUpdateTransform}
              onUpdateClipZoom={(s) => setVideoScale(s)}
              onUpdateClipMirror={handleUpdateClipMirror}
              onToggleCollapse={() => setIsRightCollapsed((p) => !p)}
              isAiThinking={isAiThinking}
              onOpenSettings={() => setActiveSidebarTab("settings")}
              sessions={chatSessions}
              activeSessionId={activeChatSession?.id ?? null}
              onSelectSession={handleSelectChatSession}
              onNewChat={handleNewChat}
              onRenameSession={handleRenameChatSession}
              onDeleteSession={handleDeleteChatSession}
              attachments={draftAttachments}
              onRemoveAttachment={(id) =>
                setDraftAttachments((prev) => prev.filter((a) => a.id !== id))
              }
              onFocusAttachment={handleFocusAttachment}
              onAttachCurrentSelection={handleAttachCurrentSelection}
              focusInputSignal={copilotFocusSignal}
              prefillRequest={copilotPrefill}
              executionMode={executionMode}
              onChangeExecutionMode={setExecutionMode}
              liveSteps={liveAgentSteps}
              onAnswerClarification={handleAnswerClarification}
              onApplyProposedPlan={handleApplyProposedPlan}
              onDiscardProposedPlan={handleDiscardProposedPlan}
              isCircleFrameActive={isCircleFrameActive}
              onToggleCircleFrame={handleToggleCircleFrame}
              hasAnnotatedRegion={draftAttachments.some((a) => Boolean(a.region || a.frameImageDataUrl))}
            />
          )
        }
        timeline={
          <Timeline
            clips={clips}
            selectedClipId={selectedClipId}
            selectedClipIds={selectedClipIds}
            onSelectClip={(id) => setSelectedClipId(id)}
            onSelectClips={handleSelectClips}
            onToggleSelectClip={handleToggleSelectClip}
            selectedRange={selectedRange}
            onSelectRange={setSelectedRange}
            onAddToChat={handleAddToChatFromTimeline}
            onMoveTrack={handleMoveTrack}
            onToggleTrackProperty={handleToggleTrackProperty}
            onSetTrackDuckRole={handleSetTrackDuckRole}
            trackOrderIds={timelineTracks.map((t) => t.id)}
            isCircleFrameActive={isCircleFrameActive}
            onToggleCircleFrame={handleToggleCircleFrame}
            onSaveTimelineTemplate={() => handleSaveTimelineTemplate()}
            onFillPlaceholderClip={handleFillPlaceholderClip}
            onSaveEffectTemplate={(clip) => {
              const ec = clip.effectConfig;
              if (!ec) return;
              const previewFilter = computeDynamicEffectFilterCss(
                ec.params ?? {},
                typeof (ec.params as Record<string, unknown>)?.filterCss === "string"
                  ? String((ec.params as Record<string, unknown>).filterCss)
                  : undefined
              );
              const schema = (ec.paramsSchema ?? []).map((p) => ({
                ...p,
                defaultValue: Number(ec.params?.[p.key] ?? p.defaultValue),
              }));
              registerCustomVideoEffect({
                name: ec.name.endsWith("(Custom)") ? ec.name : `${ec.name} (Custom)`,
                category: "custom",
                code: ec.code,
                previewFilter: previewFilter || undefined,
                params: schema,
                source: "user",
              });
              toast.success(`Saved "${ec.name}" to Templates.`);
            }}
            timelineComments={timelineComments}
            onAddComment={(c) => {
              setTimelineComments((prev) => [
                ...prev,
                {
                  id: `cm_${Date.now()}`,
                  time: c.time,
                  endTime: c.endTime,
                  text: c.text,
                  createdAt: Date.now(),
                },
              ]);
              toast.success("Timeline comment added");
            }}
            currentTime={currentTime}
            onSeek={handleSeek}
            onHoverSeek={handleHoverSeek}
            totalDuration={totalDuration}
            onSplitClip={handleSplitClip}
            onDeleteClip={handleDeleteClip}
            onDeleteLeft={handleDeleteLeft}
            onDeleteRight={handleDeleteRight}
            onRippleDelete={handleRippleDeleteClip}
            onDuplicateClip={handleDuplicateClip}
            isPlaying={isPlaying}
            setIsPlaying={setIsPlaying}
            onAddBlock={handleAddBlock}
            onAddAIRegion={handleAddAIRegion}
            onUpdateClip={handleUpdateClip}
            onUpdateClips={(batch) => {
              const map = new Map(batch.map((b) => [b.id, b.updates]));
              setClips((prev) =>
                prev.map((c) => {
                  const u = map.get(c.id);
                  return u ? { ...c, ...u } : c;
                })
              );
            }}
            onBeginClipDrag={() => recordHistory("Move Clip")}
            onAddMediaClipAt={handleAddMediaClipAt}
            onDropMotionPreset={(preset, timeSec, trackId) =>
              handleApplyCameraMotion(preset, { startTime: timeSec, trackId })
            }
            onSelectMotionTransition={handleSelectMotionTransition}
            onRemoveMotionTransition={handleRemoveMotionTransition}
            inspectedMotionClipId={inspectedMotionClipId}
            onDropFiles={handleUploadFiles}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onDeleteTrack={handleDeleteTrack}
            canUndo={canUndo}
            canRedo={canRedo}
            onToggleCollapseTimeline={() => setIsTimelineCollapsed((p) => !p)}
            isTimelineCollapsed={isTimelineCollapsed}
          />
        }
      />
      {/* Dedicated Per-Clip HTML5 Audio Elements (Declarative Premount + Concurrent Mixing) */}
      {clips
        .filter((c) => c.type === "audio" && Boolean(c.url))
        .map((clip) => (
          <audio
            key={clip.id}
            ref={(el) => {
              if (el) {
                audioPoolRef.current.set(clip.id, el);
              } else {
                audioPoolRef.current.delete(clip.id);
                pendingAudioMetaRef.current.delete(clip.id);
              }
            }}
            src={clip.url}
            preload="auto"
            className="hidden"
          />
        ))}
      {/* Multitrack FFmpeg Export Modal */}
      <ExportModal
        isOpen={isExportModalOpen}
        onClose={() => setIsExportModalOpen(false)}
        projectName={projectName}
        clips={clips}
        elements={elements}
        tracks={timelineTracks}
        aspectRatio={aspectRatio}
      />
      {/* Global Drag Ghost Overlay for Smooth Pointer Drag */}
      <DragGhostOverlay />
    </div>
  );
}
