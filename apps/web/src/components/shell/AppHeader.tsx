import { Link, useRouterState } from "@tanstack/react-router";
import { getPlatform } from "@/lib/platform";
import {
  Film,
  LayoutGrid,
  SlidersHorizontal,
  Minus,
  Square,
  X,
} from "lucide-react";

export function AppHeader() {
  const routerState = useRouterState();
  const currentPath = routerState.location.pathname;
  const platform = getPlatform();

  const navLinks = [
    { to: "/" as const, label: "Projects", icon: <LayoutGrid className="w-3.5 h-3.5" /> },
    { to: "/editor" as const, label: "Editor", icon: <Film className="w-3.5 h-3.5" /> },
    { to: "/settings" as const, label: "Settings", icon: <SlidersHorizontal className="w-3.5 h-3.5" /> },
  ];

  return (
    <header className="h-[40px] border-b border-[#1f2230] bg-[#0c0d12] px-3.5 flex items-center justify-between text-xs shrink-0 z-30 titlebar-drag select-none">
      {/* Left: Window Controls + App Identity */}
      <div className="flex items-center gap-3 titlebar-no-drag">
        {platform === "macos" ? (
          <div className="flex items-center gap-1.5 mr-2">
            <span className="w-3 h-3 rounded-full bg-[#ff5f56] border border-[#e0443e] inline-block shadow-xs" />
            <span className="w-3 h-3 rounded-full bg-[#ffbd2e] border border-[#dea123] inline-block shadow-xs" />
            <span className="w-3 h-3 rounded-full bg-[#27c93f] border border-[#1aab29] inline-block shadow-xs" />
          </div>
        ) : (
          <div className="w-5 h-5 rounded bg-indigo-600 flex items-center justify-center text-white text-[10px] font-bold mr-1">
            AE
          </div>
        )}

        <div className="flex items-center gap-2">
          <div className="w-5 h-5 rounded bg-gradient-to-tr from-[#06b6d4] via-[#3b82f6] to-[#10b981] flex items-center justify-center text-black font-extrabold text-[9px] tracking-tight">
            VK
          </div>
          <span className="font-semibold text-white text-xs tracking-wide">Studio Studio</span>
        </div>

        {/* Global Navigation Tabs */}
        <nav className="flex items-center gap-1 ml-3">
          {navLinks.map((link) => {
            const isActive =
              link.to === "/"
                ? currentPath === "/"
                : currentPath.startsWith(link.to);

            return (
              <Link
                key={link.to}
                to={link.to}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-md text-[11px] font-medium transition ${
                  isActive
                    ? "bg-[#181a24] text-white border border-[#2a2d3d]"
                    : "text-slate-400 hover:text-white hover:bg-white/[0.04]"
                }`}
              >
                {link.icon}
                <span>{link.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>

      {/* Center titlebar drag space */}
      <div className="flex-1 h-full titlebar-drag" />

      {/* Right: Windows Controls or Clean Spacer */}
      <div className="flex items-center gap-2 titlebar-no-drag">
        {platform === "windows" ? (
          <div className="flex items-center -mr-3.5">
            <button className="h-[40px] px-3 hover:bg-white/[0.08] text-slate-400 hover:text-white transition">
              <Minus className="w-3 h-3" />
            </button>
            <button className="h-[40px] px-3 hover:bg-white/[0.08] text-slate-400 hover:text-white transition">
              <Square className="w-2.5 h-2.5" />
            </button>
            <button className="h-[40px] px-3 hover:bg-red-600 text-slate-400 hover:text-white transition">
              <X className="w-3 h-3" />
            </button>
          </div>
        ) : (
          <div className="w-12" />
        )}
      </div>
    </header>
  );
}
