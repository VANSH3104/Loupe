import { useState, useEffect } from "react";
import { Link } from "@tanstack/react-router";
import { getPlatform, useIsMacOS } from "@/lib/platform";
import {
  RotateCcw,
  RotateCw,
  ChevronDown,
  MessageSquare,
  HelpCircle,
  Share2,
  Download,
  Minus,
  Square,
  X,
  Check,
  LayoutGrid,
} from "lucide-react";
import {
  ToggleLeftSidebarIcon,
  ToggleTimelineIcon,
  ToggleRightSidebarIcon,
  ToggleFullHeightSidebarIcon,
} from "@/components/icons/LayoutIcons";
import type { AspectRatio } from "@/types/editor";

export type WorkspacePreset = "default" | "media-pool" | "color" | "cinema" | "timeline";

interface EditorHeaderProps {
  projectName?: string;
  onUpdateProjectName?: (name: string) => void;
  aspectRatio?: AspectRatio;
  setAspectRatio?: (aspect: AspectRatio) => void;
  videoScale?: number;
  setVideoScale?: (scale: number | ((prev: number) => number)) => void;
  isSidebarFullHeight?: boolean;
  onToggleSidebarFullHeight?: () => void;
  isLeftCollapsed?: boolean;
  onToggleLeftCollapse?: () => void;
  isTimelineCollapsed?: boolean;
  onToggleTimelineCollapse?: () => void;
  isRightCollapsed?: boolean;
  onToggleRightCollapse?: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
  onExport?: () => void;
}

export function EditorHeader({
  projectName = "New Project",
  onUpdateProjectName,
  aspectRatio = "16:9",
  setAspectRatio,
  videoScale = 1.0,
  setVideoScale,
  isSidebarFullHeight = false,
  onToggleSidebarFullHeight,
  isLeftCollapsed = false,
  onToggleLeftCollapse,
  isTimelineCollapsed = false,
  onToggleTimelineCollapse,
  isRightCollapsed = false,
  onToggleRightCollapse,
  onUndo,
  onRedo,
  onExport,
}: EditorHeaderProps) {
  const platform = getPlatform();
  const isMac = useIsMacOS();

  // Dropdown menus
  const [aspectOpen, setAspectOpen] = useState(false);
  const [qualityOpen, setQualityOpen] = useState(false);
  const [zoomOpen, setZoomOpen] = useState(false);
  const [quality, setQuality] = useState("High");

  // Editable Project Name
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [titleValue, setTitleValue] = useState(projectName);

  useEffect(() => {
    setTitleValue(projectName);
  }, [projectName]);

  const handleTitleSubmit = () => {
    setIsEditingTitle(false);
    if (onUpdateProjectName && titleValue.trim()) {
      onUpdateProjectName(titleValue.trim());
    }
  };

  const aspectOptions: Array<{ id: AspectRatio; label: string; desc: string }> = [
    { id: "16:9", label: "16:9", desc: "YouTube, Landscape" },
    { id: "9:16", label: "9:16", desc: "TikTok, Reels, Shorts" },
    { id: "1:1", label: "1:1", desc: "Square, Instagram" },
    { id: "21:9", label: "21:9", desc: "Cinematic Ultrawide" },
  ];

  const zoomOptions = [
    { label: "Fit", value: 1.0 },
    { label: "50%", value: 0.5 },
    { label: "75%", value: 0.75 },
    { label: "100%", value: 1.0 },
    { label: "125%", value: 1.25 },
    { label: "150%", value: 1.5 },
    { label: "200%", value: 2.0 },
  ];

  return (
    <header
      data-tauri-drag-region
      suppressHydrationWarning
      className={`h-[44px] border-b border-[#24252d] bg-[#0e0f13] pr-3 flex items-center justify-between text-xs shrink-0 relative z-50 titlebar-drag select-none ${
        isMac ? "pl-[82px]" : "pl-3"
      }`}
    >
      {/* Left: Back to Projects + Studio Badge + Editable Project Name */}
      <div className="flex items-center gap-2 titlebar-no-drag">
        <Link
          to="/"
          className="p-1.5 rounded-lg hover:bg-white/[0.06] text-zinc-400 hover:text-zinc-100 transition"
          title="Back to Projects Dashboard"
        >
          <LayoutGrid className="w-3.5 h-3.5" />
        </Link>

        {/* Studio Badge */}
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 rounded-md bg-[#14151a] border border-[#24252d] flex items-center justify-center text-zinc-200 font-semibold text-[10px] tracking-tight font-sans">
            VK
          </div>

          {/* Project Title (Click to rename) */}
          {isEditingTitle ? (
            <input
              type="text"
              autoFocus
              value={titleValue}
              onChange={(e) => setTitleValue(e.target.value)}
              onBlur={handleTitleSubmit}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleTitleSubmit();
                if (e.key === "Escape") {
                  setTitleValue(projectName);
                  setIsEditingTitle(false);
                }
              }}
              className="bg-[#14151a] border border-zinc-500 rounded px-1.5 py-0.5 text-xs text-zinc-100 focus:outline-none font-medium"
            />
          ) : (
            <span
              onClick={() => setIsEditingTitle(true)}
              className="font-medium text-xs text-zinc-200 hover:text-white transition cursor-pointer px-1.5 py-0.5 rounded hover:bg-white/[0.04]"
              title="Click to rename project"
            >
              {projectName}
            </span>
          )}
        </div>
      </div>

      {/* Center: Floating Toolbar */}
      <div className="titlebar-no-drag flex items-center bg-[#14151a] border border-[#24252d] rounded-lg px-2 py-1 gap-2">
        {/* Undo / Redo */}
        <div className="flex items-center gap-1">
          <button
            onClick={onUndo}
            className="p-1 rounded hover:bg-white/[0.08] text-slate-400 hover:text-white transition cursor-pointer"
            title="Undo (Ctrl+Z)"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onRedo}
            className="p-1 rounded hover:bg-white/[0.08] text-slate-400 hover:text-white transition cursor-pointer"
            title="Redo (Ctrl+Shift+Z)"
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="h-3 w-px bg-white/10" />

        {/* Aspect Ratio Dropdown */}
        <div className="relative">
          <button
            onClick={() => {
              setAspectOpen(!aspectOpen);
              setQualityOpen(false);
              setZoomOpen(false);
            }}
            className="flex items-center gap-1.5 px-2 py-0.5 rounded hover:bg-white/[0.08] text-slate-300 hover:text-white transition cursor-pointer font-medium text-[11px]"
          >
            <span className="w-3 h-3 rounded-[2px] border border-slate-400 flex items-center justify-center text-[8px]">
              {aspectRatio === "1:1" ? "1" : "▭"}
            </span>
            <span>{aspectRatio}</span>
            <ChevronDown className="w-3 h-3 opacity-60" />
          </button>

          {aspectOpen && (
            <>
              <div
                className="fixed inset-0 z-40 bg-transparent"
                onClick={() => setAspectOpen(false)}
              />
              <div className="absolute top-full left-0 mt-1.5 w-44 bg-[#14151a] border border-[#24252d] rounded-xl shadow-2xl py-1 z-50">
                {aspectOptions.map((opt) => (
                  <div
                    key={opt.id}
                    onClick={() => {
                      if (setAspectRatio) setAspectRatio(opt.id);
                      setAspectOpen(false);
                    }}
                    className={`px-3 py-1.5 hover:bg-white/[0.06] cursor-pointer flex items-center justify-between text-[11px] ${
                      aspectRatio === opt.id ? "text-zinc-100 font-semibold" : "text-zinc-400"
                    }`}
                  >
                    <div>
                      <div>{opt.label}</div>
                      <div className="text-[9px] text-zinc-500 font-normal">{opt.desc}</div>
                    </div>
                    {aspectRatio === opt.id && <Check className="w-3 h-3" />}
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        {/* Quality Dropdown */}
        <div className="relative">
          <button
            onClick={() => {
              setQualityOpen(!qualityOpen);
              setAspectOpen(false);
              setZoomOpen(false);
            }}
            className="flex items-center gap-1 px-2 py-0.5 rounded hover:bg-white/[0.08] text-slate-300 hover:text-white transition cursor-pointer font-medium text-[11px]"
          >
            <span>{quality}</span>
            <ChevronDown className="w-3 h-3 opacity-60" />
          </button>

          {qualityOpen && (
            <>
              <div
                className="fixed inset-0 z-40 bg-transparent"
                onClick={() => setQualityOpen(false)}
              />
              <div className="absolute top-full left-0 mt-1.5 w-32 bg-[#14151a] border border-[#24252d] rounded-xl shadow-2xl py-1 z-50">
                {["Full (4K)", "High (1080p)", "Draft (720p)", "Proxy (540p)"].map((q) => (
                  <div
                    key={q}
                    onClick={() => {
                      setQuality(q.split(" ")[0]);
                      setQualityOpen(false);
                    }}
                    className={`px-3 py-1.5 hover:bg-white/[0.06] cursor-pointer flex items-center justify-between text-[11px] ${
                      quality === q.split(" ")[0] ? "text-zinc-100 font-semibold" : "text-zinc-400"
                    }`}
                  >
                    <span>{q}</span>
                    {quality === q.split(" ")[0] && <Check className="w-3 h-3" />}
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        {/* Zoom / Scale Dropdown */}
        <div className="relative">
          <button
            onClick={() => {
              setZoomOpen(!zoomOpen);
              setAspectOpen(false);
              setQualityOpen(false);
            }}
            className="flex items-center gap-1 px-2 py-0.5 rounded hover:bg-white/[0.08] text-slate-300 hover:text-white transition cursor-pointer font-medium text-[11px]"
          >
            <span>{Math.round(videoScale * 100)}%</span>
            <ChevronDown className="w-3 h-3 opacity-60" />
          </button>

          {zoomOpen && (
            <>
              <div
                className="fixed inset-0 z-40 bg-transparent"
                onClick={() => setZoomOpen(false)}
              />
              <div className="absolute top-full left-0 mt-1.5 w-28 bg-[#14151a] border border-[#24252d] rounded-xl shadow-2xl py-1 z-50">
                {zoomOptions.map((z) => (
                  <div
                    key={z.label}
                    onClick={() => {
                      if (setVideoScale) setVideoScale(z.value);
                      setZoomOpen(false);
                    }}
                    className={`px-3 py-1.5 hover:bg-white/[0.06] cursor-pointer flex items-center justify-between text-[11px] ${
                      videoScale === z.value ? "text-zinc-100 font-semibold" : "text-zinc-400"
                    }`}
                  >
                    <span>{z.label}</span>
                    {videoScale === z.value && <Check className="w-3 h-3" />}
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        {/* Feedback / Comment bubble */}
        <button
          onClick={() => alert("Feedback & comment pins")}
          className="p-1 rounded hover:bg-white/[0.08] text-slate-400 hover:text-white transition cursor-pointer"
          title="Project Feedback & Comments"
        >
          <MessageSquare className="w-3.5 h-3.5" />
        </button>

        {/* Help icon */}
        <button
          onClick={() => alert("Shortcuts: Space (Play/Pause), K (Cut), Ctrl+Z (Undo)")}
          className="p-1 rounded hover:bg-white/[0.08] text-slate-400 hover:text-white transition cursor-pointer"
          title="Keyboard shortcuts & help"
        >
          <HelpCircle className="w-3.5 h-3.5" />
        </button>

        <div className="h-3 w-px bg-white/10" />

        {/* Share Button */}
        <button
          onClick={() => {
            navigator.clipboard.writeText(window.location.href);
            alert("Project share link copied to clipboard!");
          }}
          className="px-2.5 py-1 rounded-md bg-[#1c1e26] hover:bg-[#262934] border border-[#2f323f] text-zinc-200 hover:text-white font-medium text-[11px] transition cursor-pointer flex items-center gap-1.5"
        >
          <Share2 className="w-3 h-3" />
          <span>Share</span>
        </button>

        {/* Export Split Button */}
        <div className="flex items-center rounded-md bg-gradient-to-b from-white to-zinc-200 text-[#0e0f13] shadow-xs overflow-hidden">
          <button
            onClick={onExport || (() => alert("Exporting master video..."))}
            className="flex items-center gap-1.5 px-2.5 py-1 hover:bg-white/60 text-[#0e0f13] font-semibold text-[11px] transition cursor-pointer"
          >
            <Download className="w-3 h-3" />
            <span>Export</span>
          </button>
          <button
            onClick={() => alert("Export formats: MP4 4K, ProRes 422, H.264 Web")}
            className="px-1.5 py-1 border-l border-black/15 hover:bg-white/60 text-[#0e0f13] transition cursor-pointer"
            title="Export options"
          >
            <ChevronDown className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Right: Panel Layout Toggles */}
      <div className="flex items-center gap-1 titlebar-no-drag">
        <button
          onClick={onToggleLeftCollapse}
          className={`p-1.5 rounded-md hover:bg-white/[0.06] transition cursor-pointer ${
            !isLeftCollapsed ? "text-zinc-100 bg-[#1c1e26]" : "text-zinc-500 hover:text-zinc-300"
          }`}
          title="Toggle Primary Side Bar (Left Drawer)"
        >
          <ToggleLeftSidebarIcon active={!isLeftCollapsed} className="w-4 h-4" />
        </button>

        {onToggleSidebarFullHeight && (
          <button
            onClick={onToggleSidebarFullHeight}
            className={`p-1.5 rounded-md hover:bg-white/[0.06] transition cursor-pointer ${
              isSidebarFullHeight
                ? "text-zinc-100 bg-[#1c1e26]"
                : "text-zinc-500 hover:text-zinc-300"
            }`}
            title={
              isSidebarFullHeight
                ? "Restore Primary Side Bar to Split Height"
                : "Extend Primary Side Bar to Full Height (Spans past timeline)"
            }
          >
            <ToggleFullHeightSidebarIcon active={isSidebarFullHeight} className="w-4 h-4" />
          </button>
        )}

        <button
          onClick={onToggleTimelineCollapse}
          className={`p-1.5 rounded-md hover:bg-white/[0.06] transition cursor-pointer ${
            !isTimelineCollapsed ? "text-zinc-100 bg-[#1c1e26]" : "text-zinc-500 hover:text-zinc-300"
          }`}
          title="Toggle Timeline Panel"
        >
          <ToggleTimelineIcon active={!isTimelineCollapsed} className="w-4 h-4" />
        </button>

        <button
          onClick={onToggleRightCollapse}
          className={`p-1.5 rounded-md hover:bg-white/[0.06] transition cursor-pointer ${
            !isRightCollapsed ? "text-zinc-100 bg-[#1c1e26]" : "text-zinc-500 hover:text-zinc-300"
          }`}
          title="Toggle AI Copilot Panel"
        >
          <ToggleRightSidebarIcon active={!isRightCollapsed} className="w-4 h-4" />
        </button>

        {platform === "windows" && (
          <div className="flex items-center -mr-3 ml-2">
            <button className="h-[44px] px-3 hover:bg-white/[0.08] text-slate-400 hover:text-white transition">
              <Minus className="w-3 h-3" />
            </button>
            <button className="h-[44px] px-3 hover:bg-white/[0.08] text-slate-400 hover:text-white transition">
              <Square className="w-2.5 h-2.5" />
            </button>
            <button className="h-[44px] px-3 hover:bg-red-600 text-slate-400 hover:text-white transition">
              <X className="w-3 h-3" />
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
