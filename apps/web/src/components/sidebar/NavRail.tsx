import {
  FolderClosed,
  Grid2x2,
  LayoutGrid,
  Sparkles,
  Type,
  Music,
  Subtitles,
  SlidersHorizontal,
  Compass,
} from "lucide-react";
import type { SidebarTab } from "@/types/editor";

interface NavRailProps {
  activeTab: SidebarTab;
  setActiveTab: (tab: SidebarTab) => void;
  onExpand?: () => void;
  onToggleCollapse?: () => void;
  isCollapsed?: boolean;
}

export function NavRail({
  activeTab,
  setActiveTab,
  onExpand,
  onToggleCollapse,
  isCollapsed,
}: NavRailProps) {
  // Pure, non-duplicate, distinct studio tabs
  const navItems: Array<{ id: SidebarTab; label: string; icon: React.ReactNode }> = [
    { id: "media", label: "Media", icon: <FolderClosed className="w-4 h-4" /> },
    { id: "stage", label: "Grid", icon: <Grid2x2 className="w-4 h-4" /> },
    { id: "motion", label: "Motion", icon: <Compass className="w-4 h-4" /> },
    { id: "templates", label: "Templates", icon: <LayoutGrid className="w-4 h-4" /> },
    { id: "effects", label: "Effects", icon: <Sparkles className="w-4 h-4" /> },
    { id: "text", label: "Text", icon: <Type className="w-4 h-4" /> },
    { id: "audio", label: "Audio", icon: <Music className="w-4 h-4" /> },
    { id: "subtitles", label: "Captions", icon: <Subtitles className="w-4 h-4" /> },
  ];

  const handleTabClick = (tab: SidebarTab) => {
    if (activeTab === tab && !isCollapsed) {
      // Clicking the active open tab collapses/hides the drawer!
      if (onToggleCollapse) onToggleCollapse();
    } else {
      setActiveTab(tab);
      // If it was collapsed, open it
      if (isCollapsed && onExpand) {
        onExpand();
      }
    }
  };

  return (
    <aside className="w-16 h-full border-r border-[#1a1c26] bg-[#0a0b10] flex flex-col items-center py-2 px-1 gap-1 text-slate-400 shrink-0 select-none">
      <div className="w-full flex flex-col gap-1">
        {navItems.map((item) => {
          const isActive = activeTab === item.id && !isCollapsed;
          return (
            <button
              key={item.id}
              onClick={() => handleTabClick(item.id)}
              className={`w-full py-2 px-1 rounded-lg flex flex-col items-center justify-center gap-1 transition cursor-pointer relative ${
                isActive
                  ? "text-white bg-[#1e202d] border border-white/10 shadow-xs font-semibold"
                  : "text-slate-400 hover:text-white hover:bg-white/[0.04]"
              }`}
              title={item.label}
            >
              <div className="flex items-center justify-center">{item.icon}</div>
              <span className="text-[10px] tracking-tight leading-none">{item.label}</span>
            </button>
          );
        })}
      </div>

      <div className="flex-1" />

      {/* Settings at the bottom */}
      <button
        onClick={() => handleTabClick("settings")}
        className={`w-full py-2 px-1 rounded-lg flex flex-col items-center justify-center gap-1 transition cursor-pointer ${
          activeTab === "settings" && !isCollapsed
            ? "text-white bg-white/[0.09] shadow-xs font-semibold"
            : "text-slate-400 hover:text-white hover:bg-white/[0.04]"
        }`}
        title="Project Settings"
      >
        <SlidersHorizontal className="w-4 h-4" />
        <span className="text-[10px] tracking-tight leading-none">Settings</span>
      </button>
    </aside>
  );
}
