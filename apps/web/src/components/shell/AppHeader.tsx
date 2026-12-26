import { useState, useEffect } from "react";
import { Link } from "@tanstack/react-router";
import { Bug, SlidersHorizontal, Folder } from "lucide-react";
import { getCustomSaveDirectory, DEFAULT_DISK_PATH } from "@/lib/project-store";
import { useIsMacOS } from "@/lib/platform";

const GITHUB_ISSUES_URL = "https://github.com/VANSH3104/Loupe/issues/new";

async function openBugReportPage() {
  if (typeof window !== "undefined" && (window as any).__TAURI_INTERNALS__) {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("open_external_url", { url: GITHUB_ISSUES_URL });
      return;
    } catch {
      // Fallback to window.open
    }
  }
  if (typeof window !== "undefined") {
    window.open(GITHUB_ISSUES_URL, "_blank", "noopener,noreferrer");
  }
}

function formatShortFolder(dir: string): string {
  const cleaned = dir.replace(/\/+$/, "");
  const parts = cleaned.split("/").filter(Boolean);
  return parts[parts.length - 1] || "Projects";
}

export function AppHeader() {
  const [currentSaveDir, setCurrentSaveDir] = useState(DEFAULT_DISK_PATH);
  const isMac = useIsMacOS();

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

        <button
          type="button"
          onClick={() => void openBugReportPage()}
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
