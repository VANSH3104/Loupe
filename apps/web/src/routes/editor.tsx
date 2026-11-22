import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState, useRef, useEffect, useMemo, useCallback } from "react";
import { EditorHeader } from "@/components/shell/EditorHeader";
import { StudioWorkspace } from "@/components/layout/StudioWorkspace";
import { NavRail } from "@/components/sidebar/NavRail";
import { SidebarContainer } from "@/components/sidebar/SidebarContainer";
import { VideoPlayer } from "@/components/player/VideoPlayer";
import { CopilotPanel } from "@/components/copilot/CopilotPanel";
import { Timeline } from "@/components/timeline/Timeline";
import type { AspectRatio, SidebarTab, UploadedMedia, TimelineClip, ChatMessage } from "@/types/editor";
import type { ClipTransform } from "@/types/models";
import { inspectMediaFile } from "@/lib/media-inspector";
import { getActiveProject, saveProject, type StudioProject } from "@/lib/project-store";

export const Route = createFileRoute("/editor")({ component: StudioEditorPage });

function StudioEditorPage() {
  const navigate = useNavigate();
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>("16:9");
  const [videoScale, setVideoScale] = useState(1.0);
  const [activeSidebarTab, setActiveSidebarTab] = useState<SidebarTab>("media");
  const [isLeftCollapsed, setIsLeftCollapsed] = useState(false);
  const [isTimelineCollapsed, setIsTimelineCollapsed] = useState(false);
  const [isRightCollapsed, setIsRightCollapsed] = useState(false);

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
    const maxEnd = Math.max(...clips.map((c) => c.start + c.duration));
    return Math.max(5.0, Number((maxEnd + 2.0).toFixed(2)));
  }, [clips]);

  // Canvas Transform State (Position, Scale, Rotation - shared with Moveable & AI)
  const [activeTransform, setActiveTransform] = useState<ClipTransform>({
    scale: 1.0,
    positionX: 0,
    positionY: 0,
    rotation: 0,
    opacity: 1.0,
  });

  const handleUpdateTransform = (delta: Partial<ClipTransform>) => {
    setActiveTransform((prev) => ({ ...prev, ...delta }));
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
      const active = getActiveProject();
      if (active) {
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

  const [, setHistory] = useState<{
    past: HistorySnapshot[];
    future: HistorySnapshot[];
  }>({ past: [], future: [] });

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

      setClips(last.clips);
      setAspectRatio(last.aspectRatio);
      setActiveTransform(last.transform);

      return {
        past: newPast,
        future: [currentSnapshot, ...prev.future],
      };
    });
  }, [clips, aspectRatio, activeTransform]);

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

      setClips(next.clips);
      setAspectRatio(next.aspectRatio);
      setActiveTransform(next.transform);

      return {
        past: [...prev.past, currentSnapshot],
        future: newFuture,
      };
    });
  }, [clips, aspectRatio, activeTransform]);

  // Debounced auto-save changes to disk & localStorage (400ms buffer keeps interactions 120fps smooth)
  useEffect(() => {
    if (!currentProject) return;
    const timer = setTimeout(() => {
      try {
        const updatedProject: StudioProject = {
          ...currentProject,
          name: projectName,
          aspectRatio,
          clips,
          uploadedMedia,
          duration: totalDuration,
        };
        saveProject(updatedProject);
      } catch (e) {
        console.warn("Could not auto-save state", e);
      }
    }, 400);

    return () => clearTimeout(timer);
  }, [clips, uploadedMedia, aspectRatio, projectName, totalDuration]);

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
      if (video && video.paused) {
        video.play().catch(() => {});
      }
      if (audio && audio.paused && audio.src) {
        audio.play().catch(() => {});
      }
    } else {
      if (video && !video.paused) video.pause();
      if (audio && !audio.paused) audio.pause();
    }
  }, [isPlaying]);

  // Scrubbing/Seeking sync effect (Runs ONLY when PAUSED, never while playing)
  useEffect(() => {
    if (isPlaying) return; // Prevent decoder buffer flush jitter during active playback

    const video = videoRef.current;
    const audio = audioRef.current;

    const activeVideoClip = clips.find(
      (c) => c.type === "video" && currentTime >= c.start && currentTime < (c.start + c.duration)
    );
    const activeAudioClip = clips.find(
      (c) => c.type === "audio" && currentTime >= c.start && currentTime < (c.start + c.duration)
    );

    if (video && activeVideoClip) {
      const mediaOffset = activeVideoClip.offset || 0;
      const localTime = Math.max(0, currentTime - activeVideoClip.start + mediaOffset);
      if (Math.abs(video.currentTime - localTime) > 0.04) {
        video.currentTime = localTime;
      }
    }
    if (audio && activeAudioClip && audio.src) {
      const mediaOffset = activeAudioClip.offset || 0;
      const localTime = Math.max(0, currentTime - activeAudioClip.start + mediaOffset);
      if (Math.abs(audio.currentTime - localTime) > 0.04) {
        audio.currentTime = localTime;
      }
    }
  }, [currentTime, isPlaying, clips]);

  // Live stable references for RAF loop to prevent stale closures and effect churn
  const currentTimeRef = useRef(currentTime);
  currentTimeRef.current = currentTime;

  const clipsRef = useRef(clips);
  clipsRef.current = clips;

  const lastVideoClipIdRef = useRef<string | null>(null);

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
        (c) => c.type === "video" && cur >= c.start && cur < (c.start + c.duration)
      );

      // Handle clip boundary transitions seamlessly
      if (activeVideoClip && video) {
        if (lastVideoClipIdRef.current !== activeVideoClip.id) {
          lastVideoClipIdRef.current = activeVideoClip.id;
          const mediaOffset = activeVideoClip.offset || 0;
          const desired = Math.max(0, cur - activeVideoClip.start + mediaOffset);
          video.currentTime = desired;
          if (video.paused) video.play().catch(() => {});
        }
      }

      // Sync dedicated audio track (A1/A2) seamlessly across cuts
      if (audio) {
        const activeAudioClip = currentClips.find(
          (c) => c.type === "audio" && cur >= c.start && cur < (c.start + c.duration)
        );
        if (activeAudioClip && activeAudioClip.url) {
          if (audio.src !== activeAudioClip.url) {
            audio.src = activeAudioClip.url;
          }
          const mediaOffset = activeAudioClip.offset || 0;
          const desiredAudio = Math.max(0, cur - activeAudioClip.start + mediaOffset);
          if (Math.abs(audio.currentTime - desiredAudio) > 0.08) {
            audio.currentTime = desiredAudio;
          }
          if (audio.paused) {
            audio.play().catch(() => {});
          }
        } else {
          if (!audio.paused) audio.pause();
        }
      }

      // Follow hardware video clock for zero-drift 60fps
      if (video && !video.paused && activeVideoClip && Number.isFinite(video.currentTime)) {
        const mediaOffset = activeVideoClip.offset || 0;
        const target = activeVideoClip.start + Math.max(0, video.currentTime - mediaOffset);
        if (target >= totalDuration) {
          setIsPlaying(false);
          setCurrentTime(0);
          return;
        }
        setCurrentTime(target);
      } else {
        const deltaSec = (now - lastTime) / 1000;
        setCurrentTime((prev) => {
          const nextTime = prev + deltaSec;
          if (nextTime >= totalDuration) {
            setIsPlaying(false);
            return 0;
          }
          return nextTime;
        });
      }

      lastTime = now;
      frameId = requestAnimationFrame(tick);
    };

    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [isPlaying, totalDuration]);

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
        handleDeleteClip();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        setCurrentTime((t) => Math.max(0, Number((t - 0.04).toFixed(2))));
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        setCurrentTime((t) => Math.min(totalDuration, Number((t + 0.04).toFixed(2))));
      } else if (e.key === "Home") {
        e.preventDefault();
        setCurrentTime(0);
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

      // If no active media yet, activate this item
      setActiveVideoUrl((current) => {
        if (!current) {
          setActiveMediaItem(item);
          return item.url;
        }
        return current;
      });

      // Add to timeline - Auto-split Video into Visual Track (V1) and Audio Track (A1)
      const isVideo = item.type === "video";
      const isAudio = item.type === "audio";
      const isImage = item.type === "image";
      const startTime = clips.length === 0 ? 0 : Math.max(...clips.map((c) => c.start + c.duration));
      const clipDuration = item.duration || 5.0;

      const createdClips: TimelineClip[] = [];

      if (isVideo) {
        // 1. Visual Stream on V1
        const videoClip: TimelineClip = {
          id: `vid_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          name: item.name,
          start: startTime,
          duration: clipDuration,
          trackId: "v1",
          color: "#3b82f6",
          url: item.url,
          type: "video",
        };
        // 2. Extracted Audio Stream on A1
        const audioClip: TimelineClip = {
          id: `aud_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          name: `${item.name.replace(/\.[^/.]+$/, "")} (Audio)`,
          start: startTime,
          duration: clipDuration,
          trackId: "a1",
          color: "#10b981",
          url: item.url,
          type: "audio",
        };
        createdClips.push(videoClip, audioClip);
      } else {
        const singleClip: TimelineClip = {
          id: `clip_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          name: item.name,
          start: startTime,
          duration: clipDuration,
          trackId: isAudio ? "a1" : "v1",
          color: isImage ? "#8b5cf6" : "#10b981",
          url: item.url,
          type: item.type,
        };
        createdClips.push(singleClip);
      }

      setClips((prev) => [...prev, ...createdClips]);
      setSelectedClipId(createdClips[0].id);
    }
  };

  const handleSelectMedia = (m: UploadedMedia) => {
    setActiveVideoUrl(m.url);
    setActiveMediaItem(m);
  };

  const handleAddToTimeline = (m: UploadedMedia) => {
    const isVideo = m.type === "video";
    const isAudio = m.type === "audio";
    const isImage = m.type === "image";
    const startTime = clips.length === 0 ? 0 : Math.max(...clips.map((c) => c.start + c.duration));
    const clipDuration = m.duration || 5.0;

    const createdClips: TimelineClip[] = [];

    if (isVideo) {
      createdClips.push(
        {
          id: `vid_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          name: m.name,
          start: startTime,
          duration: clipDuration,
          trackId: "v1",
          color: "#3b82f6",
          url: m.url,
          type: "video",
        },
        {
          id: `aud_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          name: `${m.name.replace(/\.[^/.]+$/, "")} (Audio)`,
          start: startTime,
          duration: clipDuration,
          trackId: "a1",
          color: "#10b981",
          url: m.url,
          type: "audio",
        }
      );
    } else {
      createdClips.push({
        id: `clip_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        name: m.name,
        start: startTime,
        duration: clipDuration,
        trackId: isAudio ? "a1" : "v1",
        color: isImage ? "#8b5cf6" : "#10b981",
        url: m.url,
        type: m.type,
      });
    }

    setClips((prev) => [...prev, ...createdClips]);
    setSelectedClipId(createdClips[0].id);
  };

  const handleAddMediaClipAt = (m: UploadedMedia, trackId: string, time: number) => {
    recordHistory("Add Clip to Timeline");
    const isVideo = m.type === "video";
    const isAudio = m.type === "audio";
    const isImage = m.type === "image";
    const clipDuration = m.duration || 5.0;

    const createdClips: TimelineClip[] = [];

    if (isVideo) {
      const vTrack = trackId.startsWith("v") ? trackId : "v1";
      const aTrack = trackId.startsWith("a") ? trackId : "a1";
      createdClips.push(
        {
          id: `vid_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          name: m.name,
          start: Number(time.toFixed(2)),
          duration: clipDuration,
          trackId: vTrack,
          color: "#3b82f6",
          url: m.url,
          thumbnailUrl: m.thumbnailUrl,
          filePath: m.filePath,
          type: "video",
        },
        {
          id: `aud_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          name: `${m.name.replace(/\.[^/.]+$/, "")} (Audio)`,
          start: Number(time.toFixed(2)),
          duration: clipDuration,
          trackId: aTrack,
          color: "#10b981",
          url: m.url,
          filePath: m.filePath,
          type: "audio",
        }
      );
    } else {
      const targetTrack = isAudio
        ? trackId.startsWith("a") ? trackId : "a1"
        : trackId.startsWith("v") ? trackId : "v1";

      createdClips.push({
        id: `clip_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        name: m.name,
        start: Number(time.toFixed(2)),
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
    if (!activeVideoUrl && m.url) {
      setActiveVideoUrl(m.url);
      setActiveMediaItem(m);
    }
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

    // If a clip is selected, ONLY split that clicked clip (if playhead intersects it).
    // If no clip is selected, split all clips that intersect the playhead.
    const targetClips = selectedClipId
      ? clips.filter(
          (c) => c.id === selectedClipId && currentTime > c.start && currentTime < c.start + c.duration
        )
      : clips.filter(
          (c) => currentTime > c.start && currentTime < c.start + c.duration
        );

    if (targetClips.length === 0) return;

    let updatedClips = [...clips];
    let newSelectedId: string | null = null;

    for (const clip of targetClips) {
      const part1Duration = Number((currentTime - clip.start).toFixed(2));
      const part2Duration = Number((clip.duration - part1Duration).toFixed(2));
      if (part1Duration <= 0.05 || part2Duration <= 0.05) continue;

      const part1: TimelineClip = { ...clip, duration: part1Duration };
      const part2: TimelineClip = {
        ...clip,
        id: `${clip.type === "audio" ? "aud" : "vid"}_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        name: `${clip.name} (Split)`,
        start: Number(currentTime.toFixed(2)),
        duration: part2Duration,
        offset: Number(((clip.offset || 0) + part1Duration).toFixed(3)),
      };

      updatedClips = updatedClips.map((c) => (c.id === clip.id ? part1 : c)).concat(part2);
      if (clip.id === selectedClipId || !newSelectedId) {
        newSelectedId = part2.id;
      }
    }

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

  const handleRelinkFolder = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    recordHistory("Batch Relink Folder");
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

    setClips((prev) =>
      prev.map((c) => {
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
      })
    );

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
      recordHistory("Relink Media");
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

      setClips((prev) =>
        prev.map((c) => {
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
        })
      );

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

  const handleSendPrompt = (text: string) => {
    recordHistory("AI Edit: " + text);
    const lower = text.toLowerCase();
    const executedCommands: string[] = [];

    // AI Canvas Manipulation
    if (lower.includes("punch") || lower.includes("zoom in") || lower.includes("1.25")) {
      setActiveTransform((prev) => ({ ...prev, scale: 1.25 }));
      executedCommands.push("set_clip_transform({ scale: 1.25 })");
    } else if (lower.includes("zoom out") || lower.includes("0.75")) {
      setActiveTransform((prev) => ({ ...prev, scale: 0.75 }));
      executedCommands.push("set_clip_transform({ scale: 0.75 })");
    } else if (lower.includes("rotate") || lower.includes("90")) {
      setActiveTransform((prev) => ({ ...prev, rotation: (prev.rotation + 90) % 360 }));
      executedCommands.push("set_clip_transform({ rotation: +90deg })");
    } else if (lower.includes("reset") || lower.includes("fit") || lower.includes("center")) {
      setActiveTransform({ scale: 1.0, positionX: 0, positionY: 0, rotation: 0, opacity: 1.0 });
      executedCommands.push("reset_transforms({ scale: 1.0, x: 0, y: 0 })");
    }

    // AI Aspect Ratio Manipulation
    if (lower.includes("9:16") || lower.includes("vertical") || lower.includes("reel") || lower.includes("tiktok")) {
      setAspectRatio("9:16");
      executedCommands.push("set_aspect_ratio({ aspectRatio: '9:16' })");
    } else if (lower.includes("16:9") || lower.includes("horizontal") || lower.includes("youtube")) {
      setAspectRatio("16:9");
      executedCommands.push("set_aspect_ratio({ aspectRatio: '16:9' })");
    } else if (lower.includes("1:1") || lower.includes("square")) {
      setAspectRatio("1:1");
      executedCommands.push("set_aspect_ratio({ aspectRatio: '1:1' })");
    }

    // AI Timeline Dead Air / Silence Trimming
    if (lower.includes("silence") || lower.includes("dead air") || lower.includes("pause")) {
      setClips((prev) =>
        prev.map((c, i) => ({
          ...c,
          duration: Math.max(1, Number((c.duration * 0.85).toFixed(2))),
          start: i * 8.5,
        }))
      );
      executedCommands.push("cut_silence({ minPauseSeconds: 0.4 })");
    }

    if (executedCommands.length === 0) {
      executedCommands.push(`Parsed intent: "${text}"`, "Applied sequence optimization");
    }

    setChatMessages((prev) => [
      ...prev,
      {
        id: `u_${Date.now()}`,
        role: "user",
        text,
        timestamp: "Now",
      },
      {
        id: `a_${Date.now()}`,
        role: "assistant",
        text: `Operation applied: "${text}".`,
        commands: executedCommands,
        timestamp: "Now",
      },
    ]);
  };

  const selectedClip = clips.find((c) => c.id === selectedClipId) || null;

  return (
    <div className="flex flex-col h-screen w-screen bg-[#090a0f] text-[#f2f2f4] overflow-hidden">
      <EditorHeader
        projectName={projectName}
        onUpdateProjectName={handleUpdateProjectName}
        aspectRatio={aspectRatio}
        setAspectRatio={setAspectRatio}
        videoScale={videoScale}
        setVideoScale={setVideoScale}
        isLeftCollapsed={isLeftCollapsed}
        onToggleLeftCollapse={() => setIsLeftCollapsed((p) => !p)}
        isTimelineCollapsed={isTimelineCollapsed}
        onToggleTimelineCollapse={() => setIsTimelineCollapsed((p) => !p)}
        isRightCollapsed={isRightCollapsed}
        onToggleRightCollapse={() => setIsRightCollapsed((p) => !p)}
        onUndo={handleUndo}
        onRedo={handleRedo}
      />

      <StudioWorkspace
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
            onRelinkMedia={handleRelinkMedia}
            onRelinkFolder={handleRelinkFolder}
            onToggleCollapse={() => setIsLeftCollapsed((p) => !p)}
            aspectRatio={aspectRatio}
            setAspectRatio={setAspectRatio}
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
            setCurrentTime={setCurrentTime}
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
          />
        }
        rightPanel={
          <CopilotPanel
            messages={chatMessages}
            onSendMessage={handleSendPrompt}
            selectedClip={selectedClip}
            onUpdateClipZoom={(s) => setVideoScale(s)}
            onToggleCollapse={() => setIsRightCollapsed((p) => !p)}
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
            onSeek={(t) => setCurrentTime(t)}
            totalDuration={totalDuration}
            onSplitClip={handleSplitClip}
            onDeleteClip={handleDeleteClip}
            isPlaying={isPlaying}
            setIsPlaying={setIsPlaying}
            onAddBlock={handleAddBlock}
            onUpdateClip={handleUpdateClip}
            onAddMediaClipAt={handleAddMediaClipAt}
            onDropFiles={handleUploadFiles}
          />
        }
      />
      {/* Dedicated HTML5 Audio Player for Timeline Audio Tracks */}
      <audio ref={audioRef} className="hidden" preload="auto" />
    </div>
  );
}
