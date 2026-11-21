import { useState, useCallback, type RefObject } from "react";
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
  Grid,
  Crosshair,
  Music,
} from "lucide-react";
import type { AspectRatio } from "@/types/editor";
import type { ClipTransform } from "@/types/models";

interface VideoPlayerProps {
  videoUrl: string | null;
  videoRef: RefObject<HTMLVideoElement | null>;
  mediaType?: "video" | "audio" | "image";
  mediaName?: string;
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
  onUpdateTransform?: (t: Partial<ClipTransform>) => void;
  onDropFiles: (files: FileList | null) => void;
}

export function VideoPlayer({
  videoUrl,
  videoRef,
  mediaType = "video",
  mediaName,
  isPlaying,
  setIsPlaying,
  currentTime,
  setCurrentTime,
  totalDuration,
  videoScale,
  aspectRatio,
  transform = { scale: 1, positionX: 0, positionY: 0, rotation: 0, opacity: 1 },
  onDropFiles,
}: VideoPlayerProps) {
  const [isMuted, setIsMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showGrid, setShowGrid] = useState(false);
  const [showSafeAreas, setShowSafeAreas] = useState(false);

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
    const container = document.getElementById("canvas-viewport");
    if (!container) return;

    if (!document.fullscreenElement) {
      container.requestFullscreen().then(() => setIsFullscreen(true)).catch(() => {});
    } else {
      document.exitFullscreen().then(() => setIsFullscreen(false)).catch(() => {});
    }
  };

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
      className="flex-1 w-full h-full bg-[#090a0f] flex flex-col items-center justify-between p-3 relative overflow-hidden select-none"
    >
      {/* Top Utility Bar: Guides, Grid, Clean Timecode, Fullscreen */}
      <div className="w-full flex items-center justify-between px-2 py-1 text-[11px] font-mono text-slate-400 shrink-0 z-30">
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

        {/* Center: Clean Timecode */}
        <div className="text-xs font-mono font-medium text-slate-300 tracking-wider">
          <span className="text-[#f0b75e]">{formatTimecode(currentTime)}</span>
          <span className="text-slate-600 mx-1">/</span>
          <span className="text-slate-500 text-[10px]">{formatTimecode(totalDuration)}</span>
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
          onClick={() => setIsPlaying((prev) => !prev)}
          className={`relative rounded-lg border-2 border-[#9d87f5]/80 bg-black shadow-[0_0_24px_rgba(157,135,245,0.18)] overflow-hidden flex items-center justify-center transition-all duration-150 cursor-pointer ${getAspectClass()}`}
        >
          {videoUrl && mediaType === "image" && (
            <img
              src={videoUrl}
              alt={mediaName || "Image Canvas"}
              style={{
                transform: `translate(${transform.positionX}px, ${transform.positionY}px) scale(${transform.scale * videoScale}) rotate(${transform.rotation}deg)`,
                opacity: transform.opacity ?? 1,
              }}
              className="w-full h-full object-contain pointer-events-none origin-center"
            />
          )}

          {videoUrl && mediaType === "audio" && (
            <div className="w-full h-full flex flex-col items-center justify-center bg-[#0a0c14] text-slate-400 p-6 select-none">
              <div className="w-14 h-14 rounded-2xl bg-emerald-950/40 border border-emerald-500/30 flex items-center justify-center text-emerald-400 mb-3 shadow-lg">
                <Music className="w-7 h-7" />
              </div>
              <span className="text-xs font-semibold text-white tracking-wide truncate max-w-[80%]">
                {mediaName || "Audio Master Track"}
              </span>
              <span className="text-[10px] font-mono text-emerald-400 mt-1">
                48kHz • 24-bit PCM Master
              </span>
              <div className="flex items-center gap-1 mt-4 h-6">
                {[12, 24, 18, 30, 16, 28, 22, 14, 26, 18, 32, 20, 15, 25].map((h, i) => (
                  <span
                    key={i}
                    style={{
                      height: isPlaying ? `${Math.max(6, h * 0.9)}px` : "6px",
                      transition: "height 150ms ease",
                    }}
                    className="w-1 bg-emerald-400/80 rounded-full"
                  />
                ))}
              </div>
            </div>
          )}

          {videoUrl && mediaType === "video" && (
            <video
              ref={videoRef}
              src={videoUrl}
              playsInline
              muted={isMuted}
              style={{
                transform: `translate(${transform.positionX}px, ${transform.positionY}px) scale(${transform.scale * videoScale}) rotate(${transform.rotation}deg)`,
                opacity: transform.opacity ?? 1,
              }}
              className="w-full h-full object-contain pointer-events-none origin-center"
            />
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
        </div>
      </div>

      {/* Floating Bottom Transport Bar */}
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
    </section>
  );
}
