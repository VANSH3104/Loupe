import {
  Film,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  PanelBottomClose,
  PanelBottomOpen,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Download,
} from "lucide-react";
import type { AspectRatio } from "@/types/editor";

interface HeaderProps {
  showLeftSidebar: boolean;
  setShowLeftSidebar: (v: boolean | ((prev: boolean) => boolean)) => void;
  showRightSidebar: boolean;
  setShowRightSidebar: (v: boolean | ((prev: boolean) => boolean)) => void;
  showTimeline: boolean;
  setShowTimeline: (v: boolean | ((prev: boolean) => boolean)) => void;
  aspectRatio: AspectRatio;
  setAspectRatio: (r: AspectRatio) => void;
  videoScale: number;
  setVideoScale: (s: number | ((prev: number) => number)) => void;
  projectName?: string;
}

export function Header({
  showLeftSidebar,
  setShowLeftSidebar,
  showRightSidebar,
  setShowRightSidebar,
  showTimeline,
  setShowTimeline,
  aspectRatio,
  setAspectRatio,
  videoScale,
  setVideoScale,
  projectName = "Untitled Project.edit",
}: HeaderProps) {
  return (
    <header className="h-11 border-b border-[#181a24] bg-[#0c0d14] px-4 flex items-center justify-between text-xs shrink-0 z-30 select-none">
      {/* Left Mac Window Traffic Lights & Workspace Toggles */}
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-2 mr-2">
          <span className="w-3 h-3 rounded-full bg-[#ff5f56] border border-[#e0443e] inline-block shadow-sm"></span>
          <span className="w-3 h-3 rounded-full bg-[#ffbd2e] border border-[#dea123] inline-block shadow-sm"></span>
          <span className="w-3 h-3 rounded-full bg-[#27c93f] border border-[#1aab29] inline-block shadow-sm"></span>
        </div>

        {/* Left Sidebar Toggle */}
        <button
          onClick={() => setShowLeftSidebar((prev) => !prev)}
          className={`p-1.5 rounded-md border transition ${
            showLeftSidebar
              ? "bg-[#181a25] text-indigo-400 border-[#262a3c]"
              : "bg-transparent text-slate-500 border-transparent hover:text-white"
          }`}
          title="Toggle Left Sidebar"
        >
          {showLeftSidebar ? <PanelLeftClose className="w-4 h-4" /> : <PanelLeftOpen className="w-4 h-4" />}
        </button>

        {/* Timeline Toggle */}
        <button
          onClick={() => setShowTimeline((prev) => !prev)}
          className={`p-1.5 rounded-md border transition ${
            showTimeline
              ? "bg-[#181a25] text-indigo-400 border-[#262a3c]"
              : "bg-transparent text-slate-500 border-transparent hover:text-white"
          }`}
          title="Toggle Bottom Timeline"
        >
          {showTimeline ? <PanelBottomClose className="w-4 h-4" /> : <PanelBottomOpen className="w-4 h-4" />}
        </button>

        <div className="h-4 w-px bg-[#1d202e]" />

        <div className="flex items-center gap-2 px-3 py-1 rounded-md bg-[#141620] border border-[#212433] text-white text-[11px] font-medium shadow-sm">
          <Film className="w-3.5 h-3.5 text-indigo-400" />
          <span className="font-semibold tracking-wide">{projectName}</span>
        </div>
      </div>

      {/* Center Aspect Ratio & Video Zoom Controls */}
      <div className="flex items-center gap-2 bg-[#12141e] px-2.5 py-1 rounded-lg border border-[#1f2231]">
        <span className="text-[10px] uppercase font-bold text-slate-500 font-mono">Aspect</span>
        <div className="flex items-center gap-1">
          {(["16:9", "9:16", "1:1", "21:9"] as const).map((ratio) => (
            <button
              key={ratio}
              onClick={() => setAspectRatio(ratio)}
              className={`px-2 py-0.5 rounded text-[11px] font-mono transition ${
                aspectRatio === ratio
                  ? "bg-indigo-600 text-white font-semibold shadow-sm"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              {ratio}
            </button>
          ))}
        </div>

        <div className="h-3 w-px bg-[#25283a] mx-1" />

        {/* Zoom Scale Controls */}
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setVideoScale((s) => Math.max(0.5, Number((s - 0.1).toFixed(2))))}
            className="p-1 hover:text-white text-slate-400 transition"
            title="Zoom Out"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="text-[11px] font-mono text-indigo-300 w-11 text-center font-semibold">
            {(videoScale * 100).toFixed(0)}%
          </span>
          <button
            onClick={() => setVideoScale((s) => Math.min(2.5, Number((s + 0.1).toFixed(2))))}
            className="p-1 hover:text-white text-slate-400 transition"
            title="Zoom In"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setVideoScale(1.0)}
            className="p-1 hover:text-white text-slate-500 transition text-[10px]"
            title="Reset to 100%"
          >
            <RotateCcw className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Right Export & Right Sidebar Toggle */}
      <div className="flex items-center gap-3">
        <button
          onClick={() => alert("Timeline exported in full lossless resolution!")}
          className="flex items-center gap-1.5 px-3 py-1 rounded-md bg-gradient-to-r from-indigo-600 to-indigo-500 hover:from-indigo-500 hover:to-indigo-400 text-white font-semibold text-[11px] shadow-sm shadow-indigo-600/30 transition"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Export</span>
          <span className="text-[10px] opacity-75 font-mono">⌘E</span>
        </button>

        <div className="h-4 w-px bg-[#1d202e]" />

        <button
          onClick={() => setShowRightSidebar((prev) => !prev)}
          className={`p-1.5 rounded-md border transition ${
            showRightSidebar
              ? "bg-[#181a25] text-indigo-400 border-[#262a3c]"
              : "bg-transparent text-slate-500 border-transparent hover:text-white"
          }`}
          title="Toggle Right AI Copilot"
        >
          {showRightSidebar ? <PanelRightClose className="w-4 h-4" /> : <PanelRightOpen className="w-4 h-4" />}
        </button>
      </div>
    </header>
  );
}
