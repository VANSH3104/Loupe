import {
  FolderClosed,
  Grid2x2,
  Layers,
  Wand2,
  Type,
  Music,
  Subtitles,
  SlidersHorizontal,
  Compass,
  Globe,
} from "lucide-react";
import { motion } from "motion/react";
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
  const navItems: Array<{ id: SidebarTab; label: string; icon: React.ReactNode }> = [
    { id: "media", label: "Media", icon: <FolderClosed className="w-4 h-4" strokeWidth={1.6} /> },
    { id: "stock", label: "Stock", icon: <Globe className="w-4 h-4" strokeWidth={1.6} /> },
    { id: "stage", label: "Grid", icon: <Grid2x2 className="w-4 h-4" strokeWidth={1.6} /> },
    { id: "motion", label: "Motion", icon: <Compass className="w-4 h-4" strokeWidth={1.6} /> },
    { id: "templates", label: "Templates", icon: <Layers className="w-4 h-4" strokeWidth={1.6} /> },
    { id: "effects", label: "Effects", icon: <Wand2 className="w-4 h-4" strokeWidth={1.6} /> },
    { id: "text", label: "Text", icon: <Type className="w-4 h-4" strokeWidth={1.6} /> },
    { id: "audio", label: "Audio", icon: <Music className="w-4 h-4" strokeWidth={1.6} /> },
    { id: "subtitles", label: "Captions", icon: <Subtitles className="w-4 h-4" strokeWidth={1.6} /> },
  ];

  const handleTabClick = (tab: SidebarTab) => {
    if (activeTab === tab && !isCollapsed) {
      if (onToggleCollapse) onToggleCollapse();
    } else {
      setActiveTab(tab);
      if (isCollapsed && onExpand) {
        onExpand();
      }
    }
  };

  return (
    <aside className="w-16 h-full border-r border-[#24252d] bg-[#0e0f13] flex flex-col items-center py-2 px-1.5 gap-1 text-zinc-400 shrink-0 select-none">
      <div className="w-full flex flex-col gap-1">
        {navItems.map((item) => {
          const isActive = activeTab === item.id && !isCollapsed;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleTabClick(item.id)}
              className={`w-full py-2 px-1 rounded-lg flex flex-col items-center justify-center gap-1 transition-transform duration-150 active:scale-[0.95] cursor-pointer relative ${
                isActive
                  ? "text-white font-medium"
                  : "text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.04]"
              }`}
              title={item.label}
            >
              {isActive && (
                <motion.div
                  layoutId="nav-rail-active"
                  transition={{ type: "spring", stiffness: 460, damping: 34 }}
                  className="absolute inset-0 rounded-lg bg-[#1e2028] border border-white/[0.1] shadow-xs"
                />
              )}
              <div className="relative z-10 flex items-center justify-center">{item.icon}</div>
              <span className="relative z-10 text-[10px] tracking-tight leading-none">{item.label}</span>
            </button>
          );
        })}
      </div>

      <div className="flex-1" />

      {/* Settings at the bottom */}
      <button
        type="button"
        onClick={() => handleTabClick("settings")}
        className={`w-full py-2 px-1 rounded-lg flex flex-col items-center justify-center gap-1 transition-transform duration-150 active:scale-[0.95] cursor-pointer relative ${
          activeTab === "settings" && !isCollapsed
            ? "text-white font-medium"
            : "text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.04]"
        }`}
        title="Project Settings"
      >
        {activeTab === "settings" && !isCollapsed && (
          <motion.div
            layoutId="nav-rail-active"
            transition={{ type: "spring", stiffness: 460, damping: 34 }}
            className="absolute inset-0 rounded-lg bg-[#1e2028] border border-white/[0.1] shadow-xs"
          />
        )}
        <SlidersHorizontal className="relative z-10 w-4 h-4" strokeWidth={1.6} />
        <span className="relative z-10 text-[10px] tracking-tight leading-none">Settings</span>
      </button>
    </aside>
  );
}
