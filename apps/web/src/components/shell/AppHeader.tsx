import { useState, useEffect } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowUpCircle, Bug, SlidersHorizontal, Folder } from "lucide-react";
import { getCustomSaveDirectory, DEFAULT_DISK_PATH } from "@/lib/project-store";
import { useIsMacOS } from "@/lib/platform";
import {
  checkForAppUpdate,
  openExternalUrl,
  type AppUpdateInfo,
} from "@/lib/app-updater";

const GITHUB_ISSUES_URL = "https://github.com/VANSH3104/Loupe/issues/new";

function formatShortFolder(dir: string): string {
  const cleaned = dir.replace(/\/+$/, "");
  const parts = cleaned.split("/").filter(Boolean);
  return parts[parts.length - 1] || "Projects";
}

export function AppHeader() {
  const [currentSaveDir, setCurrentSaveDir] = useState(DEFAULT_DISK_PATH);
  const [updateInfo, setUpdateInfo] = useState<AppUpdateInfo | null>(null);
  const isMac = useIsMacOS();

  useEffect(() => {
    let cancelled = false;
    void checkForAppUpdate().then((info) => {
      if (!cancelled && info?.hasUpdate) {
        setUpdateInfo(info);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    setCurrentSaveDir(getCustomSaveDirectory());
    const onSaveDirChanged = (ev: Event) => {
      const next = (ev as CustomEvent<string>).detail;
      setCurrentSaveDir(typeof next === "string" && next.trim() ? next : getCustomSaveDirectory());
    };
    window.addEventListener("loupe-save-dir-changed", onSaveDirChanged);
    window.addEventListener("storage", onSaveDirChanged);
    return () => {
      window.removeEventListener("loupe-save-dir-changed", onSaveDirChanged);
      window.removeEventListener("storage", onSaveDirChanged);
    };
  }, []);

  return (
    <header
      suppressHydrationWarning
      className={`h-[44px] border-b border-[#24252d] bg-[#0e0f13] pr-3.5 flex items-center justify-between text-xs shrink-0 z-30 select-none font-sans ${
        isMac ? "pl-[82px]" : "pl-3.5"
      }`}
    >
      {/* Left: App Identity */}
      <div className="flex items-center gap-3 titlebar-no-drag">
        <Link to="/" className="inline-flex items-center leading-none group" title="Loupe Studio">
          <img
            src="/loupe-wordmark.svg"
            alt="Loupe"
            className="h-6 w-auto block select-none"
          />
        </Link>
      </div>

      {/* Center Drag Area */}
      <div data-tauri-drag-region className="flex-1 h-full titlebar-drag" />

      {/* Right: Storage Directory Badge & Settings */}
      <div className="flex items-center gap-2 titlebar-no-drag">
        <div
          className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md bg-[#14151a] border border-[#24252d] text-[11px] text-zinc-300"
          title={`Library folder: ${currentSaveDir}`}
        >
          <Folder className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
          <span className="font-medium truncate max-w-[140px]">
            {formatShortFolder(currentSaveDir)}
          </span>
        </div>

        {updateInfo?.hasUpdate && (
          <button
            type="button"
            onClick={() => void openExternalUrl(updateInfo.releaseUrl)}
            className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md bg-emerald-500/15 border border-emerald-500/35 hover:bg-emerald-500/25 text-emerald-300 hover:text-emerald-200 text-[11px] font-medium transition-colors cursor-pointer"
            title={`Loupe Studio v${updateInfo.latestVersion} is available (current: v${updateInfo.currentVersion}). Click to download.`}
            aria-label={`Update available: v${updateInfo.latestVersion}`}
          >
            <ArrowUpCircle className="w-3.5 h-3.5 shrink-0" />
            <span>Update v{updateInfo.latestVersion}</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => void openExternalUrl(GITHUB_ISSUES_URL)}
          className="group inline-flex items-center gap-1.5 h-7 px-2 rounded-md bg-[#14151a] border border-[#24252d] hover:bg-[#1e2028] text-zinc-400 hover:text-zinc-100 transition-colors cursor-pointer"
          title="Found a bug? Report an issue on GitHub"
          aria-label="Report a bug on GitHub"
        >
          <Bug className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden group-hover:inline text-[11px] font-medium whitespace-nowrap">
            Report Bug
          </span>
        </button>

        <Link
          to="/settings"
          className="p-1.5 rounded-md bg-[#14151a] border border-[#24252d] hover:bg-[#1e2028] text-zinc-400 hover:text-zinc-100 transition-colors"
          title="Studio Preferences (Cmd+,)"
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
        </Link>
      </div>
    </header>
  );
}
