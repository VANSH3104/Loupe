import { useState, useEffect } from "react";
import { Link } from "@tanstack/react-router";
import { SlidersHorizontal, HardDrive } from "lucide-react";
import { getCustomSaveDirectory, DEFAULT_DISK_PATH } from "@/lib/project-store";
import { useIsMacOS } from "@/lib/platform";

export function AppHeader() {
  const [currentSaveDir, setCurrentSaveDir] = useState(DEFAULT_DISK_PATH);
  const isMac = useIsMacOS();

  useEffect(() => {
    setCurrentSaveDir(getCustomSaveDirectory());
  }, []);

  return (
    <header
      data-tauri-drag-region
      suppressHydrationWarning
      className={`h-[40px] border-b border-[#1b1e2a] bg-[#0c0d12] pr-3.5 flex items-center justify-between text-xs shrink-0 z-30 select-none titlebar-drag font-sans transition-all duration-75 ${
        isMac ? "pl-[82px]" : "pl-3.5"
      }`}
    >
      {/* Left: App Identity */}
      <div className="flex items-center gap-3 titlebar-no-drag">
        <Link to="/" className="flex items-center gap-2 group" title="Loupe Studio — One space. Infinite ways to create.">
          <div className="w-5 h-5 rounded bg-white flex items-center justify-center text-[#090a0f] font-extrabold text-[10px] tracking-tighter shadow-sm font-sans group-hover:scale-105 transition-transform">
            L
          </div>
          <span className="font-semibold text-white text-xs tracking-wide">
            Loupe Studio
          </span>
        </Link>
      </div>

      {/* Center Drag Area */}
      <div className="flex-1 h-full titlebar-drag" />

      {/* Right: Storage Directory Badge & Settings */}
      <div className="flex items-center gap-2.5 titlebar-no-drag">
        <div
          className="flex items-center gap-1.5 text-[10px] font-mono text-slate-400 bg-[#141622] px-2.5 py-1 rounded-md border border-white/5"
          title="Current Projects Storage Directory"
        >
          <HardDrive className="w-3 h-3 text-indigo-400" />
          <span>{currentSaveDir}</span>
        </div>

        <Link
          to="/settings"
          className="p-1.5 rounded-lg hover:bg-white/[0.08] text-slate-400 hover:text-white transition"
          title="Studio Preferences (Cmd+,)"
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
        </Link>
      </div>
    </header>
  );
}
