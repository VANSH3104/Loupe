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
  ChevronDown,
  Layers,
} from "lucide-react";
import type { TimelineClip } from "@/types/editor";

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
  isPlaying?: boolean;
  setIsPlaying?: (p: boolean | ((prev: boolean) => boolean)) => void;
  onAddBlock?: (trackType: "visual" | "audio", trackId?: string) => void;
  onUpdateClip?: (id: string, updates: Partial<TimelineClip>) => void;
}

export function Timeline({
  clips,
  selectedClipId,
  onSelectClip,
  currentTime,
  onSeek,
  totalDuration,
  onSplitClip,
  onDeleteClip,
  isPlaying = false,
  setIsPlaying,
  onAddBlock,
  onUpdateClip,
}: TimelineProps) {
  // Zoom scale: pixels per second (default 40px/s)
  const [pixelsPerSecond, setPixelsPerSecond] = useState(40);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [activeDragClipId, setActiveDragClipId] = useState<string | null>(null);

  // Dynamic Multitrack Setup (V2, V1, A1, A2)
  const [tracks, setTracks] = useState<TimelineTrack[]>([
    { id: "v2", name: "V2 Overlay", type: "video" },
    { id: "v1", name: "V1 Base", type: "video" },
    { id: "a1", name: "A1 Voice", type: "audio" },
    { id: "a2", name: "A2 Music", type: "audio" },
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
      const time = Math.max(0, Math.min(totalDuration, offsetX / pixelsPerSecond));
      return Number(time.toFixed(2));
    },
    [pixelsPerSecond, totalDuration]
  );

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

  // Free Clip Drag (Move horizontal start position)
  const handleClipDragStart = (e: React.PointerEvent, clip: TimelineClip) => {
    e.stopPropagation();
    e.preventDefault();
    onSelectClip(clip.id);
    setActiveDragClipId(clip.id);

    const startX = e.clientX;
    const initialStart = clip.start;

    const onPointerMove = (ev: PointerEvent) => {
      const deltaX = ev.clientX - startX;
      const deltaSec = deltaX / pixelsPerSecond;
      const nextStart = Math.max(0, Number((initialStart + deltaSec).toFixed(2)));

      onUpdateClip?.(clip.id, { start: nextStart });
    };

    const onPointerUp = () => {
      setActiveDragClipId(null);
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

  // Add Dynamic Track (V3 or A3)
  const handleAddTrack = (type: "video" | "audio") => {
    if (type === "video") {
      const videoTracks = tracks.filter((t) => t.type === "video");
      const nextIdx = videoTracks.length + 1;
      const newTrack: TimelineTrack = {
        id: `v${nextIdx}`,
        name: `V${nextIdx} Layer`,
        type: "video",
      };
      setTracks((prev) => [newTrack, ...prev]);
    } else {
      const audioTracks = tracks.filter((t) => t.type === "audio");
      const nextIdx = audioTracks.length + 1;
      const newTrack: TimelineTrack = {
        id: `a${nextIdx}`,
        name: `A${nextIdx} Audio`,
        type: "audio",
      };
      setTracks((prev) => [...prev, newTrack]);
    }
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
    <div className="w-full h-full bg-[#0a0b10] flex flex-col z-20 select-none font-sans overflow-hidden text-slate-300">
      {/* 1. TOP TRANSPORT & RAZOR CUT BAR */}
      <div className="h-10 border-b border-[#181a24] bg-[#0c0d14] px-3 flex items-center justify-between text-xs shrink-0">
        <div className="flex items-center gap-3">
          {/* Play/Pause */}
          <button
            onClick={() => setIsPlaying?.((prev) => !prev)}
            className="w-7 h-7 rounded-full bg-white text-black flex items-center justify-center hover:bg-slate-200 transition cursor-pointer shadow-xs"
            title={isPlaying ? "Pause (Space)" : "Play (Space)"}
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current ml-0.5" />}
          </button>

          {/* Timecode */}
          <div className="flex items-center gap-1 font-mono text-xs font-semibold text-slate-200">
            <span className="text-[#f0b75e]">{formatSMPTE(currentTime)}</span>
            <span className="text-slate-600">/</span>
            <span className="text-slate-500 text-[11px]">{formatSMPTE(totalDuration)}</span>
          </div>

          <div className="h-3.5 w-px bg-white/10" />

          {/* Razor Split Button */}
          <button
            onClick={onSplitClip}
            disabled={!selectedClipId}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#161824] hover:bg-[#1e2234] border border-[#25293d] text-slate-300 hover:text-white transition disabled:opacity-30 cursor-pointer font-medium text-[11px]"
            title="Split Clip at Playhead (S or K)"
          >
            <Scissors className="w-3 h-3 text-[#f0b75e]" />
            <span>Split Scene</span>
          </button>

          {/* Delete Button */}
          <button
            onClick={onDeleteClip}
            disabled={!selectedClipId}
            className="p-1.5 rounded-md hover:bg-red-950/40 hover:text-red-400 text-slate-500 border border-transparent hover:border-red-500/30 transition disabled:opacity-30 cursor-pointer"
            title="Delete Selected Clip (Backspace)"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Right: Add Layer Dropdown + Track Setup */}
        <div className="flex items-center gap-2">
          <button
            onClick={() => handleAddTrack("video")}
            className="flex items-center gap-1 px-2 py-0.5 rounded bg-[#161824] hover:bg-[#202538] border border-[#25293d] text-[10px] text-slate-300 hover:text-white transition cursor-pointer"
            title="Add Video Overlay Track"
          >
            <Plus className="w-3 h-3 text-indigo-400" />
            <span>+ Track (V)</span>
          </button>
          <button
            onClick={() => handleAddTrack("audio")}
            className="flex items-center gap-1 px-2 py-0.5 rounded bg-[#161824] hover:bg-[#202538] border border-[#25293d] text-[10px] text-slate-300 hover:text-white transition cursor-pointer"
            title="Add Audio Track"
          >
            <Plus className="w-3 h-3 text-emerald-400" />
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
                className="border-b border-[#181a24] px-2 py-1.5 flex flex-col justify-between bg-[#0e1017] hover:bg-[#12141e] transition select-none"
              >
                {/* Track ID badge + Name */}
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 truncate">
                    <span
                      className={`px-1 rounded text-[9px] font-mono font-bold ${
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

                  {/* Add Block to THIS track */}
                  <button
                    onClick={() => onAddBlock?.(isVideo ? "visual" : "audio", track.id)}
                    className="p-0.5 rounded hover:bg-white/10 text-slate-400 hover:text-white transition"
                    title={`Add block to ${track.name}`}
                  >
                    <Plus className="w-3 h-3" />
                  </button>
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
                    <button
                      onClick={() => toggleTrackProperty(track.id, "muted")}
                      className="hover:text-white transition"
                      title="Mute track audio"
                    >
                      {track.muted ? <VolumeX className="w-3 h-3 text-red-400" /> : <Volume2 className="w-3 h-3" />}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Right Scrollable Multitrack Canvas */}
        <div
          ref={tracksScrollRef}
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
                  style={{ height: `${laneHeight}px` }}
                  className={`border-b border-[#161824] relative flex items-center ${
                    isVideo ? "bg-[#0c0d16]/30" : "bg-[#090e10]/30"
                  }`}
                >
                  {trackClips.map((clip) => {
                    const isSelected = selectedClipId === clip.id;
                    const clipLeft = clip.start * pixelsPerSecond;
                    const clipWidth = Math.max(30, clip.duration * pixelsPerSecond);

                    return (
                      <div
                        key={clip.id}
                        onPointerDown={(e) => handleClipDragStart(e, clip)}
                        style={{
                          left: `${clipLeft}px`,
                          width: `${clipWidth}px`,
                          height: `${laneHeight - 8}px`,
                        }}
                        className={`absolute rounded-lg overflow-hidden border cursor-grab active:cursor-grabbing transition-shadow flex items-center group ${
                          isSelected
                            ? isVideo
                              ? "border-[#9d87f5] ring-2 ring-[#9d87f5]/80 shadow-[0_0_20px_rgba(157,135,245,0.35)] bg-slate-900 z-30"
                              : "border-emerald-400 ring-2 ring-emerald-400/80 shadow-[0_0_20px_rgba(52,211,153,0.35)] bg-emerald-950/40 z-30"
                            : "border-[#202436] hover:border-[#353c58] bg-[#12141f] z-10"
                        }`}
                      >
                        {/* Left Trim Handle */}
                        <div
                          onPointerDown={(e) => handleTrimStart(e, clip, "left")}
                          className="absolute left-0 top-0 bottom-0 w-2.5 z-20 cursor-ew-resize hover:bg-white/40 transition flex items-center justify-center opacity-0 group-hover:opacity-100"
                        >
                          <div className="w-0.5 h-4 bg-white/80 rounded-full" />
                        </div>

                        {/* Filmstrip / Waveform Body */}
                        {isVideo ? (
                          <div className="w-full h-full flex overflow-hidden pointer-events-none select-none opacity-85">
                            {clip.url ? (
                              Array.from({ length: Math.max(1, Math.ceil(clipWidth / (laneHeight - 8))) }).map((_, fIdx) => (
                                <div
                                  key={fIdx}
                                  className="h-full aspect-square border-r border-black/40 overflow-hidden shrink-0 bg-black"
                                >
                                  <img
                                    src={clip.url}
                                    alt={clip.name}
                                    className="w-full h-full object-cover"
                                  />
                                </div>
                              ))
                            ) : (
                              <div className="w-full h-full bg-indigo-950/30 flex items-center px-2 text-[10px] font-medium text-white">
                                {clip.name}
                              </div>
                            )}
                          </div>
                        ) : (
                          /* Audio Waveform */
                          <div className="w-full flex items-center gap-0.5 h-4 px-2 overflow-hidden pointer-events-none opacity-80">
                            {Array.from({ length: Math.max(10, Math.floor(clipWidth / 4)) }).map((_, wIdx) => {
                              const h = 4 + ((wIdx * 7) % 10);
                              return (
                                <span
                                  key={wIdx}
                                  style={{ height: `${h}px` }}
                                  className="w-0.5 bg-emerald-400/90 rounded-full shrink-0"
                                />
                              );
                            })}
                          </div>
                        )}

                        {/* Clip Duration Pill at Bottom-Left */}
                        <span className="absolute bottom-1 left-2 px-1 py-0.2 rounded text-[8px] font-mono font-bold bg-black/80 text-white border border-white/10 z-10">
                          {clip.duration.toFixed(1)}s
                        </span>

                        {/* Right Trim Handle */}
                        <div
                          onPointerDown={(e) => handleTrimStart(e, clip, "right")}
                          className="absolute right-0 top-0 bottom-0 w-2.5 z-20 cursor-ew-resize hover:bg-white/40 transition flex items-center justify-center opacity-0 group-hover:opacity-100"
                        >
                          <div className="w-0.5 h-4 bg-white/80 rounded-full" />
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
