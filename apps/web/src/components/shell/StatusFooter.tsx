import { Cpu, Clock } from "lucide-react";
import { getPlatform } from "@/lib/platform";

interface StatusFooterProps {
  currentFps?: number;
  currentResolution?: string;
  currentTimecode?: string;
  activeOperationsCount?: number;
}

export function StatusFooter({
  currentFps = 24,
  currentResolution = "1920 × 1080",
  currentTimecode = "01:00:04:12",
  activeOperationsCount = 0,
}: StatusFooterProps) {
  const platform = getPlatform();

  return (
    <footer className="h-6 border-t border-[#181a24] bg-[#0c0d12] px-3 flex items-center justify-between text-[10px] font-mono text-slate-500 shrink-0 select-none z-30">
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-1.5 text-slate-400">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
          <span>Local Engine</span>
        </div>

        <span className="text-[#1f2230]">•</span>

        <div className="flex items-center gap-1 text-slate-400">
          <Cpu className="w-3 h-3 text-slate-400" />
          <span>GPU ({platform})</span>
        </div>

        <span className="text-[#1f2230]">•</span>

        <div className="flex items-center gap-1 text-slate-400">
          <Clock className="w-3 h-3 text-slate-400" />
          <span>{currentFps} FPS • {currentResolution}</span>
        </div>
      </div>

      <div className="flex items-center gap-3">
        {activeOperationsCount > 0 ? (
          <span className="text-indigo-400 font-medium">
            {activeOperationsCount} tasks active
          </span>
        ) : (
          <span className="text-slate-500">Ready</span>
        )}

        <span className="text-[#1f2230]">•</span>

        <span className="text-slate-300 font-mono font-medium">
          {currentTimecode}
        </span>
      </div>
    </footer>
  );
}
