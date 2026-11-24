import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState, useRef, useEffect, useMemo, useCallback } from "react";
import { toast } from "sonner";
import { EditorHeader } from "@/components/shell/EditorHeader";
import { StudioWorkspace } from "@/components/layout/StudioWorkspace";
import { NavRail } from "@/components/sidebar/NavRail";
import { SidebarContainer } from "@/components/sidebar/SidebarContainer";
import { VideoPlayer } from "@/components/player/VideoPlayer";
import { CopilotPanel } from "@/components/copilot/CopilotPanel";
import { Timeline } from "@/components/timeline/Timeline";
import { ExportModal } from "@/components/export/ExportModal";
import { DragGhostOverlay } from "@/components/common/DragGhostOverlay";
import type { AspectRatio, SidebarTab, UploadedMedia, TimelineClip, ChatMessage } from "@/types/editor";
import type { ClipTransform } from "@/types/models";
import { inspectMediaFile } from "@/lib/media-inspector";
import { getActiveProject, createNewProject, saveProject, type StudioProject } from "@/lib/project-store";
import { executeEngineCommand } from "@/lib/engine-bus";
import { executeAiEditorPrompt } from "@/lib/ai-service";
import { defaultClipTransform } from "@/types/editor";
import { mcpBridge } from "@/lib/mcp-bridge";

export const Route = createFileRoute("/editor")({ component: StudioEditorPage });

function StudioEditorPage() {
  const navigate = useNavigate();
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>("16:9");
  const [videoScale, setVideoScale] = useState(1.0);
  const [activeSidebarTab, setActiveSidebarTab] = useState<SidebarTab>("media");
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

  // Media & Timeline
  const [uploadedMedia, setUploadedMedia] = useState<UploadedMedia[]>([]);
  const [activeVideoUrl, setActiveVideoUrl] = useState<string | null>(null);
  const [activeMediaItem, setActiveMediaItem] = useState<UploadedMedia | null>(null);
  const [clips, setClips] = useState<TimelineClip[]>([]);
  const [selectedClipIds, setSelectedClipIds] = useState<string[]>([]);
  const selectedClipId = selectedClipIds[selectedClipIds.length - 1] || null;
  const setSelectedClipId = useCallback((id: string | null) => {
    setSelectedClipIds(id ? [id] : []);
  }, []);
  const handleToggleSelectClip = useCallback((id: string, isMulti: boolean) => {
    setSelectedClipIds((prev) => {
      if (isMulti) {
        return prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      }
      return [id];
    });
  }, []);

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
    rotation: 0,
    opacity: 1.0,
  });

  // Synchronize activeTransform whenever selectedClip changes
  useEffect(() => {
    const target = clips.find((c) => c.id === selectedClipId);
    if (target?.transform) {
      const t = target.transform;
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
  }, [selectedClipId, clips]);

  const handleUpdateTransform = (delta: Partial<ClipTransform>) => {
    setActiveTransform((prev) => ({ ...prev, ...delta }));

    if (selectedClipId) {
      setClips((prevClips) =>
        prevClips.map((c) => {
          if (c.id !== selectedClipId) return c;
          const curr = c.transform || defaultClipTransform();
          const nextScaleX =
            delta.scaleX !== undefined
              ? delta.scaleX
              : delta.scale !== undefined
              ? delta.scale
              : curr.scale.x;
          const nextScaleY =
            delta.scaleY !== undefined
              ? delta.scaleY
              : delta.scale !== undefined
              ? delta.scale
              : curr.scale.y;
          return {
            ...c,
            transform: {
              ...curr,
              scale: { x: nextScaleX, y: nextScaleY },
              position: {
                x: delta.positionX !== undefined ? delta.positionX : curr.position.x,
                y: delta.positionY !== undefined ? delta.positionY : curr.position.y,
              },
              rotation: delta.rotation !== undefined ? delta.rotation : curr.rotation,
              opacity: delta.opacity !== undefined ? delta.opacity : curr.opacity,
            },
          };
        })
      );
    }
  };

  const [globalPreviewGrade, setGlobalPreviewGrade] = useState<any>(null);

  const handleUpdateColorGrade = (grade: any, recordUndo: boolean = false) => {
    if (recordUndo) {
      recordHistory("Color Grading");
    }
    setGlobalPreviewGrade(grade);

    if (grade.target === "timeline") {
      setClips((prevClips) =>
        prevClips.map((c) => (c.type !== "audio" ? { ...c, colorGrade: grade } : c))
      );
      return;
    }

    const targetId = selectedClipId || clips.find((c) => c.type === "video" || c.type === "image")?.id || clips[0]?.id;
    if (!targetId) return;

    setClips((prevClips) =>
      prevClips.map((c) => {
        if (c.id !== targetId) return c;
        return {
          ...c,
          colorGrade: grade,
        };
      })
    );
  };

  // Assistant Feed
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([
    {
      id: "init",
      role: "assistant",
      text: "Editor ready. Drop media or type an edit command (e.g., 'Trim pauses', 'Add captions').",
      timestamp: "Ready",
    },
  ]);

  // Active Project State
  const [currentProject, setCurrentProject] = useState<StudioProject | null>(null);
  const [projectName, setProjectName] = useState("New Project");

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
      if (active.clips && active.clips.length > 0) {
        setClips(active.clips);
      }
      if (active.uploadedMedia && active.uploadedMedia.length > 0) {
        setUploadedMedia(active.uploadedMedia);
        const firstVideo = active.uploadedMedia.find((m) => m.type === "video");
        if (firstVideo) {
          setActiveVideoUrl(firstVideo.url);
          setActiveMediaItem(firstVideo);
        }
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

  // Undo / Redo History Stack (Robust multi-step reversible architecture)
  interface HistorySnapshot {
    clips: TimelineClip[];
    aspectRatio: AspectRatio;
    transform: ClipTransform;
    actionName: string;
  }

  const [history, setHistory] = useState<{
    past: HistorySnapshot[];
    future: HistorySnapshot[];
  }>({ past: [], future: [] });

  const canUndo = history.past.length > 0;
  const canRedo = history.future.length > 0;

  // Preserve valid relinked URLs when restoring older edit snapshots
  const preserveRelinkedUrls = useCallback(
    (restoredClips: TimelineClip[], currentClips: TimelineClip[]) => {
      const currentUrlMap = new Map<string, { url?: string; filePath?: string }>();
      for (const c of currentClips) {
        if (c.url && !c.offline) {
          currentUrlMap.set(c.id, { url: c.url, filePath: c.filePath });
        }
      }
      return restoredClips.map((c) => {
        const active = currentUrlMap.get(c.id);
        if (active && active.url) {
          return {
            ...c,
            url: active.url,
            filePath: active.filePath || c.filePath,
            offline: false,
          };
        }
        return c;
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
            clips: JSON.parse(JSON.stringify(clips)),
            aspectRatio,
            transform: { ...activeTransform },
            actionName,
          },
        ],
        future: [],
      }));
    },
    [clips, aspectRatio, activeTransform]
  );

  const handleUndo = useCallback(() => {
    setHistory((prev) => {
      if (prev.past.length === 0) return prev;
      const last = prev.past[prev.past.length - 1];
      const newPast = prev.past.slice(0, -1);

      const currentSnapshot: HistorySnapshot = {
        clips: JSON.parse(JSON.stringify(clips)),
        aspectRatio,
        transform: { ...activeTransform },
        actionName: "Current",
      };

      setClips(preserveRelinkedUrls(last.clips, clips));
      setAspectRatio(last.aspectRatio);
      setActiveTransform(last.transform);

      return {
        past: newPast,
        future: [currentSnapshot, ...prev.future],
      };
    });
  }, [clips, aspectRatio, activeTransform, preserveRelinkedUrls]);

  const handleRedo = useCallback(() => {
    setHistory((prev) => {
      if (prev.future.length === 0) return prev;
      const next = prev.future[0];
      const newFuture = prev.future.slice(1);

      const currentSnapshot: HistorySnapshot = {
        clips: JSON.parse(JSON.stringify(clips)),
        aspectRatio,
        transform: { ...activeTransform },
        actionName: "Current",
      };

      setClips(preserveRelinkedUrls(next.clips, clips));
      setAspectRatio(next.aspectRatio);
      setActiveTransform(next.transform);

      return {
        past: [...prev.past, currentSnapshot],
        future: newFuture,
      };
    });
  }, [clips, aspectRatio, activeTransform, preserveRelinkedUrls]);

  // Debounced auto-save changes to disk & localStorage (400ms buffer keeps interactions 120fps smooth)
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        const proj = currentProject || createNewProject(projectName || "Untitled Project", aspectRatio);
        const updatedProject: StudioProject = {
          ...proj,
          name: projectName,
          aspectRatio,
          clips,
          uploadedMedia,
          duration: totalDuration,
        };
        if (!currentProject) {
          setCurrentProject(proj);
        }
        saveProject(updatedProject);
      } catch (e) {
        console.warn("Could not auto-save state", e);
      }
    }, 400);

    return () => clearTimeout(timer);
  }, [clips, uploadedMedia, aspectRatio, projectName, totalDuration, currentProject]);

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
  const audioRef = useRef<HTMLAudioElement | null>(null);

  // Play / Pause state transition (Zero re-rendering overhead during 60fps playback)
  useEffect(() => {
    const video = videoRef.current;
    const audio = audioRef.current;

    if (isPlaying) {
      const cur = currentTimeRef.current;
      const currentClips = clipsRef.current;
      const activeVideo = currentClips.find(
        (c) => c.type === "video" && cur >= (c.start - 0.005) && cur < (c.start + c.duration)
      );
      const activeAudio = currentClips.find(
        (c) => c.type === "audio" && cur >= (c.start - 0.005) && cur < (c.start + c.duration)
      );

      if (video && activeVideo && video.paused) {
        video.play().catch(() => {});
      }

      if (audio && activeAudio && activeAudio.url) {
        if (audio.src !== activeAudio.url) {
          audio.src = activeAudio.url;
        }
        const mediaOffset = activeAudio.offset || 0;
        audio.currentTime = Math.max(0, cur - activeAudio.start + mediaOffset);
        if (audio.paused) {
          audio.play().catch(() => {});
        }
      }
    } else {
      if (video && !video.paused) video.pause();
      if (audio && !audio.paused) audio.pause();
    }
  }, [isPlaying]);

  // Live stable references for playback and sync
  const currentTimeRef = useRef(currentTime);
  currentTimeRef.current = currentTime;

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
      setCurrentTime(targetTime);

      const video = videoRef.current;
      const audio = audioRef.current;
      const currentClips = clipsRef.current;

      const activeVideoClip = currentClips.find(
        (c) => c.type === "video" && targetTime >= c.start && targetTime < c.start + c.duration
      );
      const activeAudioClip = currentClips.find(
        (c) => c.type === "audio" && targetTime >= c.start && targetTime < c.start + c.duration
      );

      if (video) {
        if (activeVideoClip) {
          lastVideoClipIdRef.current = activeVideoClip.id;
          const mediaOffset = activeVideoClip.offset || 0;
          const localTime = Math.max(0, targetTime - activeVideoClip.start + mediaOffset);
          video.currentTime = localTime;
          video.muted = true;
        } else {
          lastVideoClipIdRef.current = null;
        }
      }

      if (audio) {
        if (activeAudioClip && activeAudioClip.url) {
          if (audio.src !== activeAudioClip.url) {
            audio.src = activeAudioClip.url;
          }
          const mediaOffset = activeAudioClip.offset || 0;
          const localTime = Math.max(0, targetTime - activeAudioClip.start + mediaOffset);
          audio.currentTime = localTime;
          if (isPlayingRef.current && audio.paused) {
            audio.play().catch(() => {});
          }
        } else {
          if (!audio.paused) audio.pause();
        }
      }
    },
    [totalDuration]
  );

  // Scrubbing/Seeking sync effect (Runs when PAUSED to keep elements aligned)
  useEffect(() => {
    if (isPlaying) return; // Active playback is driven by RAF loop

    const video = videoRef.current;
    const audio = audioRef.current;

    const activeVideoClip = clips.find(
      (c) => c.type === "video" && currentTime >= c.start && currentTime < (c.start + c.duration)
    );
    const activeAudioClip = clips.find(
      (c) => c.type === "audio" && currentTime >= c.start && currentTime < (c.start + c.duration)
    );

    if (video) {
      video.muted = true;
      if (activeVideoClip) {
        const mediaOffset = activeVideoClip.offset || 0;
        const localTime = Math.max(0, currentTime - activeVideoClip.start + mediaOffset);
        if (Math.abs(video.currentTime - localTime) > 0.04) {
          video.currentTime = localTime;
        }
      }
    }

    if (audio) {
      if (activeAudioClip && activeAudioClip.url) {
        if (audio.src !== activeAudioClip.url) {
          audio.src = activeAudioClip.url;
        }
        const mediaOffset = activeAudioClip.offset || 0;
        const localTime = Math.max(0, currentTime - activeAudioClip.start + mediaOffset);
        if (Math.abs(audio.currentTime - localTime) > 0.04) {
          audio.currentTime = localTime;
        }
      } else {
        if (!audio.paused) audio.pause();
      }
    }
  }, [currentTime, isPlaying, clips]);

  // Ultra-Smooth 60fps Hardware Clock & Continuous Audio Sync
  useEffect(() => {
    if (!isPlaying) return;

    let frameId: number;
    let lastTime = performance.now();

    const tick = (now: number) => {
      const video = videoRef.current;
      const audio = audioRef.current;
      const cur = currentTimeRef.current;
      const currentClips = clipsRef.current;

      const activeVideoClip = currentClips.find(
        (c) => c.type === "video" && cur >= (c.start - 0.005) && cur < (c.start + c.duration)
      );
      const activeAudioClip = currentClips.find(
        (c) => c.type === "audio" && cur >= (c.start - 0.005) && cur < (c.start + c.duration)
      );

      // Handle video visual playback (purely visual, permanently muted)
      if (video) {
        video.muted = true;
        if (activeVideoClip) {
          if (lastVideoClipIdRef.current !== activeVideoClip.id) {
            lastVideoClipIdRef.current = activeVideoClip.id;
            const mediaOffset = activeVideoClip.offset || 0;
            const desired = Math.max(0, cur - activeVideoClip.start + mediaOffset);
            if (Math.abs(video.currentTime - desired) > 0.08) {
              video.currentTime = desired;
            }
            if (video.paused && isPlaying) video.play().catch(() => {});
          }
        } else {
          if (!video.paused) video.pause();
          lastVideoClipIdRef.current = null;
        }
      }

      // Handle audio sound playback (driven by independent MP3 audio clip)
      if (audio && !audio.seeking) {
        if (activeAudioClip && activeAudioClip.url) {
          if (audio.src !== activeAudioClip.url) {
            audio.src = activeAudioClip.url;
          }
          const mediaOffset = activeAudioClip.offset || 0;
          const desiredAudio = Math.max(0, cur - activeAudioClip.start + mediaOffset);
          const drift = audio.currentTime - desiredAudio;
          if (Math.abs(drift) > 0.25) {
            audio.currentTime = desiredAudio;
            audio.playbackRate = 1.0;
          } else if (Math.abs(drift) > 0.04) {
            // Gently micro-nudge playbackRate to re-align smoothly without buffer flushes
            audio.playbackRate = drift > 0 ? 0.96 : 1.04;
          } else {
            audio.playbackRate = 1.0;
          }
          if (audio.paused && isPlaying) {
            audio.play().catch(() => {});
          }
        } else {
          if (!audio.paused) audio.pause();
        }
      }

      // Audio Master Clock: follow audio hardware clock if playing audio
      if (audio && !audio.paused && activeAudioClip && Number.isFinite(audio.currentTime) && !audio.seeking) {
        const mediaOffset = activeAudioClip.offset || 0;
        const target = activeAudioClip.start + Math.max(0, audio.currentTime - mediaOffset);
        if (target >= totalDuration) {
          setIsPlaying(false);
          handleSeek(0);
          return;
        }
        currentTimeRef.current = target;
        setCurrentTime(target);
      } else if (video && !video.paused && activeVideoClip && Number.isFinite(video.currentTime) && !video.seeking) {
        // Video clock if audio is absent/deleted
        const mediaOffset = activeVideoClip.offset || 0;
        const target = activeVideoClip.start + Math.max(0, video.currentTime - mediaOffset);
        if (target >= totalDuration) {
          setIsPlaying(false);
          handleSeek(0);
          return;
        }
        currentTimeRef.current = target;
        setCurrentTime(target);
      } else {
        // High-precision delta timer fallback
        const deltaSec = (now - lastTime) / 1000;
        const nextTime = Math.min(totalDuration, currentTimeRef.current + deltaSec);
        if (nextTime >= totalDuration) {
          setIsPlaying(false);
          handleSeek(0);
          return;
        }
        currentTimeRef.current = nextTime;
        setCurrentTime(nextTime);
      }

      lastTime = now;
      frameId = requestAnimationFrame(tick);
    };

    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [isPlaying, totalDuration, handleSeek]);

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
      } else if (e.key === "s" || e.key === "S" || e.key === "k" || e.key === "K") {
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
  }, [totalDuration, selectedClipId, clips, currentTime, handleUndo, handleRedo]);

  const handleUploadFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const fileList = Array.from(files);

    for (const file of fileList) {
      const item = await inspectMediaFile(file);

      setUploadedMedia((prev) => [...prev, item]);

      // If no active media preview, preview this imported asset
      setActiveVideoUrl((current) => {
        if (!current) {
          setActiveMediaItem(item);
          return item.url;
        }
        return current;
      });

      toast.success(`Imported "${item.name}" to Media Pool`);
    }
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
      const audId = `aud_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
      const audioUrl = m.extractedAudioUrl || m.url;
      const audioPath = m.extractedAudioPath || m.filePath;

      createdClips.push(
        {
          id: vidId,
          name: m.name,
          start: insertTime,
          duration: clipDuration,
          trackId: targetVTrack,
          color: "#3b82f6",
          url: m.url,
          thumbnailUrl: m.thumbnailUrl,
          filePath: m.filePath,
          type: "video",
        },
        {
          id: audId,
          name: `${m.name.replace(/\.[^/.]+$/, "")} (Audio MP3)`,
          start: insertTime,
          duration: clipDuration,
          trackId: targetATrack,
          color: "#10b981",
          url: audioUrl,
          filePath: audioPath,
          type: "audio",
        }
      );

      if (m.filePath && !m.extractedAudioUrl && typeof window !== "undefined" && (window as any).__TAURI_INTERNALS__) {
        import("@tauri-apps/api/core").then(async ({ invoke, convertFileSrc }) => {
          try {
            const mp3Path = await invoke<string>("extract_audio_to_mp3", { filePath: m.filePath });
            if (mp3Path) {
              const mp3Url = convertFileSrc(mp3Path);
              setClips((prev) =>
                prev.map((c) => (c.id === audId ? { ...c, url: mp3Url, filePath: mp3Path } : c))
              );
            }
          } catch (err) {
            console.warn("Background MP3 extraction error:", err);
          }
        });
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
    toast.success(`Added "${m.name}" to timeline at ${formatTimeSeconds(insertTime)}`);
  };

  const handleAddMediaClipAt = (m: UploadedMedia, trackId: string, time: number) => {
    recordHistory("Add Clip to Timeline");
    const isVideo = m.type === "video";
    const isAudio = m.type === "audio";
    const isImage = m.type === "image";
    const validTime = Number.isFinite(time) && time >= 0 ? Number(time.toFixed(2)) : 0;
    const clipDuration = Number.isFinite(m.duration) && m.duration > 0 ? m.duration : (isAudio ? 10.0 : 5.0);

    const createdClips: TimelineClip[] = [];

    if (isVideo) {
      const vTrack = trackId.startsWith("v") ? trackId : "v1";
      const aTrack = trackId === "v2" ? "a2" : (trackId.startsWith("a") ? trackId : "a1");
      const vidId = `vid_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
      const audId = `aud_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;

      const audioUrl = m.extractedAudioUrl || m.url;
      const audioPath = m.extractedAudioPath || m.filePath;

      createdClips.push(
        {
          id: vidId,
          name: m.name,
          start: validTime,
          duration: clipDuration,
          trackId: vTrack,
          color: "#3b82f6",
          url: m.url,
          thumbnailUrl: m.thumbnailUrl,
          filePath: m.filePath,
          type: "video",
        },
        {
          id: audId,
          name: `${m.name.replace(/\.[^/.]+$/, "")} (Audio MP3)`,
          start: validTime,
          duration: clipDuration,
          trackId: aTrack,
          color: "#10b981",
          url: audioUrl,
          filePath: audioPath,
          type: "audio",
        }
      );

      // Extract MP3 in background if not already extracted
      if (m.filePath && !m.extractedAudioUrl && typeof window !== "undefined" && (window as any).__TAURI_INTERNALS__) {
        import("@tauri-apps/api/core").then(async ({ invoke, convertFileSrc }) => {
          try {
            const mp3Path = await invoke<string>("extract_audio_to_mp3", { filePath: m.filePath });
            if (mp3Path) {
              const mp3Url = convertFileSrc(mp3Path);
              setClips((prev) =>
                prev.map((c) => (c.id === audId ? { ...c, url: mp3Url, filePath: mp3Path } : c))
              );
            }
          } catch (err) {
            console.warn("Background MP3 extraction error:", err);
          }
        });
      }
    } else {
      const targetTrack = isAudio
        ? trackId.startsWith("a") ? trackId : "a1"
        : trackId.startsWith("v") ? trackId : "v1";

      createdClips.push({
        id: `clip_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        name: m.name,
        start: validTime,
        duration: clipDuration,
        trackId: targetTrack,
        color: isAudio ? "#10b981" : isImage ? "#8b5cf6" : "#3b82f6",
        url: m.url,
        thumbnailUrl: m.thumbnailUrl,
        filePath: m.filePath,
        type: m.type,
      });
    }

    setClips((prev) => [...prev, ...createdClips]);
    setSelectedClipId(createdClips[0].id);
    setActiveVideoUrl(m.url);
    setActiveMediaItem(m);
    handleSeek(validTime);
    toast.success(`Placed "${m.name}" on ${trackId.toUpperCase()} at ${formatTimeSeconds(validTime)}`);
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

    // 1. Remove from Media Pool
    setUploadedMedia((prev) => prev.filter((m) => m.id !== id));

    // 2. Cascade delete from Timeline: remove all clips that reference this media
    setClips((prev) =>
      prev.filter((c) => {
        if (target.url && c.url === target.url) return false;
        if (c.name === target.name) return false;
        const baseTarget = target.name.replace(/\.[^/.]+$/, "");
        if (c.name.startsWith(baseTarget)) return false;
        return true;
      })
    );

    // 3. Clear active monitor preview if this media was playing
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

  const handleDeleteClip = () => {
    if (selectedClipIds.length === 0 && !selectedClipId) return;
    recordHistory("Delete Selected Clips");
    const idsToDelete = new Set(selectedClipIds.length > 0 ? selectedClipIds : [selectedClipId!]);
    setClips((prev) => prev.filter((c) => !idsToDelete.has(c.id)));
    setSelectedClipIds([]);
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

  const handleRelinkFolder = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const fileList = Array.from(files);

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
      const cleanName = c.name.replace(/\s*\(Audio\)|\s*\(Split\)/gi, "").trim().toLowerCase();
      const match =
        inspectedMap.get(c.name.toLowerCase()) ||
        inspectedMap.get(cleanName) ||
        inspectedMap.get(c.name.replace(/\.[^/.]+$/, "").toLowerCase());
      if (match) {
        return {
          ...c,
          url: match.url,
          thumbnailUrl: match.thumbnailUrl,
          filePath: match.filePath,
          offline: false,
        };
      }
      return c;
    };

    setClips((prev) => prev.map(updateClipWithMap));

    // Update history snapshots so undo/redo never reverts relinked assets
    setHistory((prev) => ({
      past: prev.past.map((s) => ({ ...s, clips: s.clips.map(updateClipWithMap) })),
      future: prev.future.map((s) => ({ ...s, clips: s.clips.map(updateClipWithMap) })),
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
    setClips((prev) => prev.map((c) => (c.id === id ? { ...c, ...updates } : c)));
  };

  const handleRelinkMedia = async (targetIdOrFile: string | File | null, maybeFile?: File) => {
    const file = maybeFile instanceof File ? maybeFile : (targetIdOrFile instanceof File ? targetIdOrFile : null);
    const targetMediaId = typeof targetIdOrFile === "string" ? targetIdOrFile : null;
    if (!file) return;

    try {
      const inspected = await inspectMediaFile(file);

      setUploadedMedia((prev) => {
        const target = targetMediaId
          ? prev.find((m) => m.id === targetMediaId)
          : prev.find((m) => m.name === file.name) || activeMediaItem || prev[0];

        if (!target) return [...prev, inspected];

        return prev.map((m) =>
          m.id === target.id
            ? {
                ...m,
                url: inspected.url,
                thumbnailUrl: inspected.thumbnailUrl,
                filePath: inspected.filePath,
                offline: false,
              }
            : m
        );
      });

      const updateMatchClip = (c: TimelineClip) => {
        const isMatch =
          (activeMediaItem && c.url === activeMediaItem.url) ||
          c.name.includes(file.name.replace(/\.[^/.]+$/, "")) ||
          file.name.includes(c.name.replace(/\.[^/.]+$/, ""));
        if (isMatch) {
          return {
            ...c,
            url: inspected.url,
            filePath: inspected.filePath,
            offline: false,
          };
        }
        return c;
      };

      setClips((prev) => prev.map(updateMatchClip));

      // Update history snapshots so undo/redo never reverts relinked assets
      setHistory((prev) => ({
        past: prev.past.map((s) => ({ ...s, clips: s.clips.map(updateMatchClip) })),
        future: prev.future.map((s) => ({ ...s, clips: s.clips.map(updateMatchClip) })),
      }));

      setActiveVideoUrl(inspected.url);
      setActiveMediaItem(inspected);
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
        const canvas = document.createElement("canvas");
        canvas.width = Math.min(1280, video.videoWidth);
        canvas.height = Math.round((canvas.width * video.videoHeight) / video.videoWidth);
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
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
      const newClip: TimelineClip = {
        id: `txt_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        trackId: "v2",
        type: "video",
        color: "#6366f1",
        name: text.length > 20 ? `${text.substring(0, 18)}...` : text,
        start,
        duration,
        offset: 0,
        textOverlay: {
          text,
          fontSize,
          color,
          position: "bottom",
        },
      };
      setClips((prev) => [...prev, newClip]);
      setSelectedClipId(newClip.id);
    },
    [currentTime, recordHistory]
  );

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
      onSetAspectRatio: (ratio) => setAspectRatio(ratio),
      onPlaybackControl: (action, seekTime) => {
        if (action === "play") setIsPlaying(true);
        else if (action === "pause") setIsPlaying(false);
        else if (action === "toggle") setIsPlaying((p) => !p);
        else if (action === "seek" && seekTime !== undefined) handleSeek(seekTime);
      },
      onCaptureFrame: captureCurrentFrame,
      onAddText: handleAddTextOverlay,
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
  ]);

  // Sync state mutations to MCP clients
  useEffect(() => {
    mcpBridge.notifyStateChange();
  }, [clips, currentTime, aspectRatio, isPlaying, selectedClipId]);

  const handleSendPrompt = async (text: string) => {
    if (!text.trim() || isAiThinking) return;
    recordHistory("Copilot: " + text);

    // If a Region is selected, automatically scope the prompt to its exact time range!
    const isRegion = selectedClip && (selectedClip.name.toLowerCase().includes("region") || (selectedClip.trackId === "v2" && !selectedClip.url));
    const queryPrompt = isRegion && !text.toLowerCase().includes("range")
      ? `range ${selectedClip.start.toFixed(2)}s to ${(selectedClip.start + selectedClip.duration).toFixed(2)}s: ${text}`
      : text;

    // Immediately post user prompt
    const userMsgId = `u_${Date.now()}`;
    setChatMessages((prev) => [
      ...prev,
      {
        id: userMsgId,
        role: "user",
        text,
        timestamp: "Now",
      },
    ]);

    setIsAiThinking(true);

    try {
      const response = await executeAiEditorPrompt({
        prompt: queryPrompt,
        clips,
        currentTime,
        selectedClipId,
      });

      // 1. Aspect ratio handling
      if (response.aspectRatio) {
        setAspectRatio(response.aspectRatio as AspectRatio);
      }

      // 2. Execute commands atomically
      const executedCmdStrings: string[] = [];
      let workingClips = [...clips];

      if (response.commands && response.commands.length > 0) {
        for (const cmd of response.commands) {
          const res = executeEngineCommand(cmd, workingClips, currentTime, selectedClipId);
          if (res.success) {
            workingClips = res.updatedClips;
            executedCmdStrings.push(...res.executedCommands);
          }
        }
        setClips(workingClips);

        // Sync activeTransform if visual clip was modified by AI command
        const activeTarget = workingClips.find((c) => c.id === selectedClipId) || workingClips.find((c) => c.type !== "audio");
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
      }

      setChatMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: "assistant",
          text: response.explanation,
          commands: executedCmdStrings.length > 0 ? executedCmdStrings : undefined,
          timestamp: "Now",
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
    }
  };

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
            onRelinkMedia={handleRelinkMedia}
            onRelinkFolder={handleRelinkFolder}
            isFullHeight={isSidebarFullHeight}
            onToggleFullHeight={handleToggleSidebarFullHeight}
            onToggleCollapse={() => setIsLeftCollapsed((p) => !p)}
            aspectRatio={aspectRatio}
            setAspectRatio={setAspectRatio}
            selectedClip={selectedClip || (activeVisualClip ? { ...activeVisualClip, colorGrade: activeVisualClip.colorGrade || globalPreviewGrade } : null)}
            onUpdateColorGrade={handleUpdateColorGrade}
            timelineClips={clips}
          />
        }
        centerCanvas={
          <VideoPlayer
            videoUrl={activeVideoUrl}
            videoRef={videoRef}
            mediaType={activeMediaItem?.type || "video"}
            mediaName={activeMediaItem?.name}
            clips={clips}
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
            onDropFiles={handleUploadFiles}
            onRelinkMedia={(f) => handleRelinkMedia(null, f)}
            onRelinkFolder={handleRelinkFolder}
            colorGrade={selectedClip?.colorGrade || activeVisualClip?.colorGrade || globalPreviewGrade}
          />
        }
        rightPanel={
          <CopilotPanel
            messages={chatMessages}
            onSendMessage={handleSendPrompt}
            selectedClip={selectedClip}
            transform={activeTransform}
            onUpdateTransform={handleUpdateTransform}
            onUpdateClipZoom={(s) => setVideoScale(s)}
            onUpdateClipMirror={handleUpdateClipMirror}
            onToggleCollapse={() => setIsRightCollapsed((p) => !p)}
            isAiThinking={isAiThinking}
            onOpenSettings={() => setActiveSidebarTab("settings")}
          />
        }
        timeline={
          <Timeline
            clips={clips}
            selectedClipId={selectedClipId}
            selectedClipIds={selectedClipIds}
            onSelectClip={(id) => setSelectedClipId(id)}
            onToggleSelectClip={handleToggleSelectClip}
            currentTime={currentTime}
            onSeek={handleSeek}
            totalDuration={totalDuration}
            onSplitClip={handleSplitClip}
            onDeleteClip={handleDeleteClip}
            onRippleDelete={handleRippleDeleteClip}
            onDuplicateClip={handleDuplicateClip}
            isPlaying={isPlaying}
            setIsPlaying={setIsPlaying}
            onAddBlock={handleAddBlock}
            onAddAIRegion={handleAddAIRegion}
            onUpdateClip={handleUpdateClip}
            onAddMediaClipAt={handleAddMediaClipAt}
            onDropFiles={handleUploadFiles}
            onUndo={handleUndo}
            onRedo={handleRedo}
            canUndo={canUndo}
            canRedo={canRedo}
            onToggleCollapseTimeline={() => setIsTimelineCollapsed((p) => !p)}
            isTimelineCollapsed={isTimelineCollapsed}
          />
        }
      />
      {/* Dedicated HTML5 Audio Player for Timeline Audio Tracks */}
      <audio ref={audioRef} className="hidden" preload="auto" />

      {/* Multitrack FFmpeg Export Modal */}
      <ExportModal
        isOpen={isExportModalOpen}
        onClose={() => setIsExportModalOpen(false)}
        projectName={projectName}
        clips={clips}
        tracks={[
          { id: "v1", name: "V1", type: "video" },
          { id: "a1", name: "A1", type: "audio" },
        ]}
        aspectRatio={aspectRatio}
      />
      {/* Global Drag Ghost Overlay for Smooth Pointer Drag */}
      <DragGhostOverlay />
    </div>
  );
}
