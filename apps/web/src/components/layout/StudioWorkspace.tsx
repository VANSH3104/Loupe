import { useState, useEffect, useCallback, type ReactNode } from "react";
import { ChevronUp } from "lucide-react";

interface StudioWorkspaceProps {
  navRail: ReactNode;
  leftPanel: ReactNode;
  centerCanvas: ReactNode;
  rightPanel: ReactNode;
  timeline: ReactNode;
  projectName?: string;
  isAutoSaved?: boolean;
  isSidebarFullHeight?: boolean;
  onToggleSidebarFullHeight?: () => void;
  isLeftCollapsed?: boolean;
  onToggleLeftCollapse?: () => void;
  isTimelineCollapsed?: boolean;
  onToggleTimelineCollapse?: () => void;
  isRightCollapsed?: boolean;
  onToggleRightCollapse?: () => void;
}

const DEFAULT_LEFT_WIDTH = 340;
const MIN_LEFT_WIDTH = 340;
const MAX_LEFT_WIDTH = 580;

const DEFAULT_RIGHT_WIDTH = 320;
const MIN_RIGHT_WIDTH = 240;
const MAX_RIGHT_WIDTH = 500;

const DEFAULT_TIMELINE_HEIGHT = 270;
const MIN_TIMELINE_HEIGHT = 160;
const MAX_TIMELINE_HEIGHT = 550;

const STORAGE_KEY = "studio_workspace_layout_v1";

export function StudioWorkspace({
  navRail,
  leftPanel,
  centerCanvas,
  rightPanel,
  timeline,
  isSidebarFullHeight = false,
  isLeftCollapsed: propIsLeftCollapsed,
  onToggleLeftCollapse,
  isTimelineCollapsed: propIsTimelineCollapsed,
  onToggleTimelineCollapse,
  isRightCollapsed: propIsRightCollapsed,
  onToggleRightCollapse,
}: StudioWorkspaceProps) {
  // Dimensions
  const [leftWidth, setLeftWidth] = useState<number>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (typeof parsed.leftWidth === "number") {
          return Math.max(MIN_LEFT_WIDTH, Math.min(MAX_LEFT_WIDTH, parsed.leftWidth));
        }
      }
    } catch {}
    return DEFAULT_LEFT_WIDTH;
  });

  const [rightWidth, setRightWidth] = useState<number>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (typeof parsed.rightWidth === "number") return parsed.rightWidth;
      }
    } catch {}
    return DEFAULT_RIGHT_WIDTH;
  });

  const [timelineHeight, setTimelineHeight] = useState<number>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (typeof parsed.timelineHeight === "number") return parsed.timelineHeight;
      }
    } catch {}
    return DEFAULT_TIMELINE_HEIGHT;
  });

  // Collapsed flags (support controlled via props or fallback to internal)
  const [internalLeftCollapsed, setInternalLeftCollapsed] = useState(false);
  const [internalTimelineCollapsed, setInternalTimelineCollapsed] = useState(false);
  const [internalRightCollapsed, setInternalRightCollapsed] = useState(false);

  const isLeftCollapsed = propIsLeftCollapsed !== undefined ? propIsLeftCollapsed : internalLeftCollapsed;
  const isTimelineCollapsed = propIsTimelineCollapsed !== undefined ? propIsTimelineCollapsed : internalTimelineCollapsed;
  const isRightCollapsed = propIsRightCollapsed !== undefined ? propIsRightCollapsed : internalRightCollapsed;

  const handleToggleLeft = () => {
    if (onToggleLeftCollapse) onToggleLeftCollapse();
    else setInternalLeftCollapsed((p) => !p);
  };

  const handleToggleTimeline = () => {
    if (onToggleTimelineCollapse) onToggleTimelineCollapse();
    else setInternalTimelineCollapsed((p) => !p);
  };

  const handleToggleRight = () => {
    if (onToggleRightCollapse) onToggleRightCollapse();
    else setInternalRightCollapsed((p) => !p);
  };

  // Active dragging state (disables transition animations during 1:1 tracking)
  const [isDragging, setIsDragging] = useState<"left" | "right" | "timeline" | null>(null);

  // Persistence
  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ leftWidth, rightWidth, timelineHeight })
      );
    } catch {}
  }, [leftWidth, rightWidth, timelineHeight]);

  // Dragging logic with direct pointer capture
  const handleLeftPointerDown = useCallback((e: React.PointerEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const initialWidth = isLeftCollapsed ? MIN_LEFT_WIDTH : leftWidth;
    if (isLeftCollapsed) {
      if (onToggleLeftCollapse) onToggleLeftCollapse();
      else setInternalLeftCollapsed(false);
    }
    setIsDragging("left");

    const onPointerMove = (ev: PointerEvent) => {
      const deltaX = ev.clientX - startX;
      const nextWidth = Math.max(MIN_LEFT_WIDTH, Math.min(MAX_LEFT_WIDTH, initialWidth + deltaX));
      setLeftWidth(nextWidth);
    };

    const onPointerUp = () => {
      setIsDragging(null);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
  }, [leftWidth, isLeftCollapsed]);

  const handleRightPointerDown = useCallback((e: React.PointerEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const initialWidth = isRightCollapsed ? MIN_RIGHT_WIDTH : rightWidth;
    if (isRightCollapsed) {
      if (onToggleRightCollapse) onToggleRightCollapse();
      else setInternalRightCollapsed(false);
    }
    setIsDragging("right");

    const onPointerMove = (ev: PointerEvent) => {
      const deltaX = startX - ev.clientX;
      const nextWidth = Math.max(MIN_RIGHT_WIDTH, Math.min(MAX_RIGHT_WIDTH, initialWidth + deltaX));
      setRightWidth(nextWidth);
    };

    const onPointerUp = () => {
      setIsDragging(null);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
  }, [rightWidth, isRightCollapsed]);

  const handleTimelinePointerDown = useCallback((e: React.PointerEvent) => {
    e.preventDefault();
    const startY = e.clientY;
    const initialHeight = isTimelineCollapsed ? MIN_TIMELINE_HEIGHT : timelineHeight;
    if (isTimelineCollapsed) {
      if (onToggleTimelineCollapse) onToggleTimelineCollapse();
      else setInternalTimelineCollapsed(false);
    }
    setIsDragging("timeline");

    const onPointerMove = (ev: PointerEvent) => {
      const deltaY = startY - ev.clientY;
      const nextHeight = Math.max(MIN_TIMELINE_HEIGHT, Math.min(MAX_TIMELINE_HEIGHT, initialHeight + deltaY));
      setTimelineHeight(nextHeight);
    };

    const onPointerUp = () => {
      setIsDragging(null);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
  }, [timelineHeight, isTimelineCollapsed]);



  if (isSidebarFullHeight) {
    return (
      <div
        className={`flex-1 flex min-h-0 relative select-none bg-[#090a0f] overflow-hidden ${
          isDragging ? "cursor-col-resize select-none" : ""
        }`}
      >
        {/* Full-Height Left NavRail (Spans from top to bottom) */}
        <div className="w-16 shrink-0 z-20 flex flex-col border-r border-[#1e2230] bg-[#0c0d13] h-full">
          {navRail}
        </div>

        {/* Full-Height Left Panel Drawer (Spans all the way down past timeline!) */}
        <div
          style={{
            width: isLeftCollapsed ? 0 : `${leftWidth}px`,
            transition: isDragging === "left" ? "none" : "width 220ms cubic-bezier(0.16, 1, 0.3, 1)",
          }}
          className="h-full shrink-0 relative overflow-hidden bg-[#10121a] flex flex-col z-10 border-r border-[#1e2230]"
        >
          <div className="w-full h-full min-w-[340px] flex flex-col">
            {leftPanel}
          </div>
        </div>

        {/* Left Resizer Handle */}
        <div
          onPointerDown={handleLeftPointerDown}
          onDoubleClick={handleToggleLeft}
          className={`relative group w-[6px] -ml-[3px] h-full cursor-col-resize z-30 flex items-center justify-center transition-colors ${
            isDragging === "left" ? "bg-[#8b5cf6]" : "hover:bg-[#8b5cf6]/60 bg-transparent"
          }`}
          title="Double-click edge to toggle panel (Drag to resize)"
        >
          <div className="absolute inset-y-0 left-[2px] w-[1px] bg-[#1d212e] group-hover:bg-[#8b5cf6] transition-colors" />
          <div className="hidden group-hover:flex w-1 h-8 rounded-full bg-white/80 shadow-md transition" />
        </div>

        {/* Middle Column: Center Canvas Stage (top) + Horizontal Resizer + Bottom Timeline */}
        <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
          {/* Center Canvas Stage (Flex-1 fills remaining space) */}
          <div className="flex-1 min-w-0 h-full flex flex-col relative bg-[#090a0f] overflow-hidden">
            {centerCanvas}
          </div>

          {/* Horizontal Resizer Handle (Between Viewport and Timeline) */}
          <div
            onPointerDown={handleTimelinePointerDown}
            onDoubleClick={handleToggleTimeline}
            className={`relative group h-[5px] -my-[2px] w-full cursor-row-resize z-30 flex items-center justify-center transition-colors ${
              isDragging === "timeline" ? "bg-[#8b5cf6]" : "hover:bg-[#8b5cf6]/60 bg-transparent"
            }`}
            title="Double-click to toggle timeline (Drag to resize)"
          >
            <div className="absolute inset-x-0 top-[2px] h-[1px] bg-[#1d212e] group-hover:bg-[#8b5cf6] transition-colors" />
            <div className="z-30 px-3 py-0.5 rounded-full bg-[#181b26] border border-[#2b3044] text-[9px] font-mono text-slate-400 group-hover:text-white flex items-center gap-1 shadow-sm opacity-0 group-hover:opacity-100 transition pointer-events-none">
              <span>TIMELINE</span>
              <span className="text-slate-500">•</span>
              <span>{Math.round(timelineHeight)}px</span>
            </div>
          </div>

          {/* Resizable Bottom Timeline Panel */}
          <div
            style={{
              height: isTimelineCollapsed ? 34 : `${timelineHeight}px`,
              transition: isDragging === "timeline" ? "none" : "height 220ms cubic-bezier(0.16, 1, 0.3, 1)",
            }}
            className="w-full shrink-0 relative overflow-hidden bg-[#0c0d14] flex flex-col z-20"
          >
            {isTimelineCollapsed ? (
              <div className="h-full px-4 flex items-center justify-between bg-[#11131b] border-t border-[#1e2230]">
                <span className="text-xs font-mono text-slate-400">Timeline Collapsed</span>
                <button
                  onClick={handleToggleTimeline}
                  className="flex items-center gap-1 text-xs text-indigo-400 hover:text-indigo-300 font-medium"
                >
                  <ChevronUp className="w-3.5 h-3.5" />
                  <span>Expand Timeline</span>
                </button>
              </div>
            ) : (
              <div className="w-full h-full relative flex flex-col">
                {timeline}
              </div>
            )}
          </div>
        </div>

        {/* Right Resizer Handle (FULL HEIGHT) */}
        <div
          onPointerDown={handleRightPointerDown}
          onDoubleClick={handleToggleRight}
          className={`relative group w-[6px] -mr-[3px] h-full cursor-col-resize z-30 flex items-center justify-center transition-colors ${
            isDragging === "right" ? "bg-[#8b5cf6]" : "hover:bg-[#8b5cf6]/60 bg-transparent"
          }`}
          title="Double-click edge to toggle AI Copilot (Drag to resize)"
        >
          <div className="absolute inset-y-0 right-[2px] w-[1px] bg-[#1d212e] group-hover:bg-[#8b5cf6] transition-colors" />
          <div className="hidden group-hover:flex w-1 h-8 rounded-full bg-white/80 shadow-md transition" />
        </div>

        {/* Resizable Right Panel (FULL HEIGHT) */}
        <div
          style={{
            width: isRightCollapsed ? 0 : `${rightWidth}px`,
            transition: isDragging === "right" ? "none" : "width 220ms cubic-bezier(0.16, 1, 0.3, 1)",
          }}
          className="h-full shrink-0 relative overflow-hidden bg-[#10121a] flex flex-col z-20 border-l border-[#1e2230]"
        >
          <div className="w-full h-full min-w-[240px] flex flex-col">
            {rightPanel}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`flex-1 flex min-h-0 relative select-none bg-[#090a0f] overflow-hidden ${
        isDragging ? "cursor-col-resize select-none" : ""
      }`}
    >
      {/* Main Left & Center Column: Top Viewport + Bottom Timeline */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {/* Top Viewport: NavRail + LeftPanel + CenterCanvas */}
        <div className="flex-1 flex min-h-0 relative overflow-hidden">
          {/* Fixed NavRail (Width: 64px) */}
          <div className="w-16 shrink-0 z-20 flex flex-col border-r border-[#1e2230] bg-[#0c0d13]">
            {navRail}
          </div>

          {/* Resizable Left Panel (Drawer) */}
          <div
            style={{
              width: isLeftCollapsed ? 0 : `${leftWidth}px`,
              transition: isDragging === "left" ? "none" : "width 220ms cubic-bezier(0.16, 1, 0.3, 1)",
            }}
            className="h-full shrink-0 relative overflow-hidden bg-[#10121a] flex flex-col z-10"
          >
            <div className="w-full h-full min-w-[340px] flex flex-col">
              {leftPanel}
            </div>
          </div>

          {/* Left Resizer Handle */}
          <div
            onPointerDown={handleLeftPointerDown}
            onDoubleClick={handleToggleLeft}
            className={`relative group w-[6px] -ml-[3px] h-full cursor-col-resize z-30 flex items-center justify-center transition-colors ${
              isDragging === "left" ? "bg-[#8b5cf6]" : "hover:bg-[#8b5cf6]/60 bg-transparent"
            }`}
            title="Double-click edge to toggle panel (Drag to resize)"
          >
            <div className="absolute inset-y-0 left-[2px] w-[1px] bg-[#1d212e] group-hover:bg-[#8b5cf6] transition-colors" />
            <div className="hidden group-hover:flex w-1 h-8 rounded-full bg-white/80 shadow-md transition" />
          </div>

          {/* Center Canvas Stage (Flex-1 fills remaining space) */}
          <div className="flex-1 min-w-0 h-full flex flex-col relative bg-[#090a0f] overflow-hidden">
            {centerCanvas}
          </div>
        </div>

        {/* Horizontal Resizer Handle (Between Viewport and Timeline) */}
        <div
          onPointerDown={handleTimelinePointerDown}
          onDoubleClick={handleToggleTimeline}
          className={`relative group h-[5px] -my-[2px] w-full cursor-row-resize z-30 flex items-center justify-center transition-colors ${
            isDragging === "timeline" ? "bg-[#8b5cf6]" : "hover:bg-[#8b5cf6]/60 bg-transparent"
          }`}
          title="Double-click to toggle timeline (Drag to resize)"
        >
          <div className="absolute inset-x-0 top-[2px] h-[1px] bg-[#1d212e] group-hover:bg-[#8b5cf6] transition-colors" />
          <div className="z-30 px-3 py-0.5 rounded-full bg-[#181b26] border border-[#2b3044] text-[9px] font-mono text-slate-400 group-hover:text-white flex items-center gap-1 shadow-sm opacity-0 group-hover:opacity-100 transition pointer-events-none">
            <span>TIMELINE</span>
            <span className="text-slate-500">•</span>
            <span>{Math.round(timelineHeight)}px</span>
          </div>
        </div>

        {/* Resizable Bottom Timeline Panel */}
        <div
          style={{
            height: isTimelineCollapsed ? 34 : `${timelineHeight}px`,
            transition: isDragging === "timeline" ? "none" : "height 220ms cubic-bezier(0.16, 1, 0.3, 1)",
          }}
          className="w-full shrink-0 relative overflow-hidden bg-[#0c0d14] flex flex-col z-20"
        >
          {isTimelineCollapsed ? (
            <div className="h-full px-4 flex items-center justify-between bg-[#11131b] border-t border-[#1e2230]">
              <span className="text-xs font-mono text-slate-400">Timeline Collapsed</span>
              <button
                onClick={handleToggleTimeline}
                className="flex items-center gap-1 text-xs text-indigo-400 hover:text-indigo-300 font-medium"
              >
                <ChevronUp className="w-3.5 h-3.5" />
                <span>Expand Timeline</span>
              </button>
            </div>
          ) : (
            <div className="w-full h-full relative flex flex-col">
              {timeline}
            </div>
          )}
        </div>
      </div>

      {/* Right Resizer Handle (FULL HEIGHT!) */}
      <div
        onPointerDown={handleRightPointerDown}
        onDoubleClick={handleToggleRight}
        className={`relative group w-[6px] -mr-[3px] h-full cursor-col-resize z-30 flex items-center justify-center transition-colors ${
          isDragging === "right" ? "bg-[#8b5cf6]" : "hover:bg-[#8b5cf6]/60 bg-transparent"
        }`}
        title="Double-click edge to toggle AI Copilot (Drag to resize)"
      >
        <div className="absolute inset-y-0 right-[2px] w-[1px] bg-[#1d212e] group-hover:bg-[#8b5cf6] transition-colors" />
        <div className="hidden group-hover:flex w-1 h-8 rounded-full bg-white/80 shadow-md transition" />
      </div>

      {/* Resizable Right Panel (FULL HEIGHT: Spans from top to bottom of window!) */}
      <div
        style={{
          width: isRightCollapsed ? 0 : `${rightWidth}px`,
          transition: isDragging === "right" ? "none" : "width 220ms cubic-bezier(0.16, 1, 0.3, 1)",
        }}
        className="h-full shrink-0 relative overflow-hidden bg-[#10121a] flex flex-col z-20 border-l border-[#1e2230]"
      >
        <div className="w-full h-full min-w-[240px] flex flex-col">
          {rightPanel}
        </div>
      </div>
    </div>
  );
}
