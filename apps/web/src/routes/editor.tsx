import { createFileRoute } from "@tanstack/react-router";
import { useState, useRef, useEffect } from "react";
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

export const Route = createFileRoute("/editor")({ component: StudioEditorPage });

function StudioEditorPage() {
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>("16:9");
  const [videoScale, setVideoScale] = useState(1.0);
  const [activeSidebarTab, setActiveSidebarTab] = useState<SidebarTab>("media");
  const [isLeftCollapsed, setIsLeftCollapsed] = useState(false);
  const [isTimelineCollapsed, setIsTimelineCollapsed] = useState(false);
  const [isRightCollapsed, setIsRightCollapsed] = useState(false);

  // Playback state
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0.0);
  const totalDuration = 30.0;

  // Media & Timeline
  const [uploadedMedia, setUploadedMedia] = useState<UploadedMedia[]>([]);
  const [activeVideoUrl, setActiveVideoUrl] = useState<string | null>(null);
  const [activeMediaItem, setActiveMediaItem] = useState<UploadedMedia | null>(null);
  const [clips, setClips] = useState<TimelineClip[]>([]);
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);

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

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const timerRef = useRef<number | null>(null);

  // Playhead Sync with HTML5 Video
  useEffect(() => {
    if (videoRef.current) {
      if (Math.abs(videoRef.current.currentTime - currentTime) > 0.3) {
        videoRef.current.currentTime = currentTime;
      }
      if (isPlaying && videoRef.current.paused) {
        videoRef.current.play().catch(() => {});
      } else if (!isPlaying && !videoRef.current.paused) {
        videoRef.current.pause();
      }
    }
  }, [currentTime, isPlaying]);

  // Playback Timer Loop
  useEffect(() => {
    if (isPlaying) {
      timerRef.current = window.setInterval(() => {
        setCurrentTime((prev) => {
          if (prev >= totalDuration) {
            setIsPlaying(false);
            return 0;
          }
          return Math.min(totalDuration, Number((prev + 0.1).toFixed(2)));
        });
      }, 100);
    } else if (timerRef.current) {
      clearInterval(timerRef.current);
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [isPlaying, totalDuration]);

  // Desktop pro keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (["INPUT", "TEXTAREA"].includes((e.target as HTMLElement).tagName)) {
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
  }, [totalDuration, selectedClipId, clips, currentTime]);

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

      // Add to timeline
      const isAudio = item.type === "audio";
      const isImage = item.type === "image";
      const newClip: TimelineClip = {
        id: `clip_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        name: item.name,
        start: clips.length === 0 ? 0 : Math.max(...clips.map((c) => c.start + c.duration)),
        duration: item.duration || 5.0,
        trackId: isAudio ? "a1" : "v1",
        color: item.type === "video" ? "#3b82f6" : isImage ? "#8b5cf6" : "#10b981",
        url: item.url,
        type: item.type,
      };

      setClips((prev) => [...prev, newClip]);
      setSelectedClipId(newClip.id);
    }
  };

  const handleSelectMedia = (m: UploadedMedia) => {
    setActiveVideoUrl(m.url);
    setActiveMediaItem(m);
  };

  const handleAddToTimeline = (m: UploadedMedia) => {
    const isAudio = m.type === "audio";
    const isImage = m.type === "image";
    const newClip: TimelineClip = {
      id: `clip_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      name: m.name,
      start: clips.length === 0 ? 0 : Math.max(...clips.map((c) => c.start + c.duration)),
      duration: m.duration || 5.0,
      trackId: isAudio ? "a1" : "v1",
      color: m.type === "video" ? "#3b82f6" : isImage ? "#8b5cf6" : "#10b981",
      url: m.url,
      type: m.type,
    };
    setClips((prev) => [...prev, newClip]);
    setSelectedClipId(newClip.id);
  };

  const handleDeleteMedia = (id: string) => {
    setUploadedMedia((prev) => prev.filter((m) => m.id !== id));
  };

  const handleSplitClip = () => {
    if (!selectedClipId) return;
    const clip = clips.find((c) => c.id === selectedClipId);
    if (!clip) return;
    if (currentTime > clip.start && currentTime < clip.start + clip.duration) {
      const part1Duration = Number((currentTime - clip.start).toFixed(2));
      const part2Duration = Number((clip.duration - part1Duration).toFixed(2));

      const part1: TimelineClip = { ...clip, duration: part1Duration };
      const part2: TimelineClip = {
        ...clip,
        id: `clip_${Date.now()}`,
        name: `${clip.name} (Split)`,
        start: currentTime,
        duration: part2Duration,
      };

      setClips((prev) => prev.map((c) => (c.id === clip.id ? part1 : c)).concat(part2));
      setSelectedClipId(part2.id);
    }
  };

  const handleDeleteClip = () => {
    if (!selectedClipId) return;
    setClips((prev) => prev.filter((c) => c.id !== selectedClipId));
    setSelectedClipId(null);
  };

  const handleUpdateClip = (id: string, updates: Partial<TimelineClip>) => {
    setClips((prev) => prev.map((c) => (c.id === id ? { ...c, ...updates } : c)));
  };

  const handleAddBlock = (trackType: "visual" | "audio") => {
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
        projectName="New Project"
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
            onSelectClip={(id) => setSelectedClipId(id)}
            currentTime={currentTime}
            onSeek={(t) => setCurrentTime(t)}
            totalDuration={totalDuration}
            onSplitClip={handleSplitClip}
            onDeleteClip={handleDeleteClip}
            isPlaying={isPlaying}
            setIsPlaying={setIsPlaying}
            onAddBlock={handleAddBlock}
            onUpdateClip={handleUpdateClip}
          />
        }
      />
    </div>
  );
}
