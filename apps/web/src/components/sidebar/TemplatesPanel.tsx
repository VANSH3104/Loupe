import { Smartphone, Monitor, Square, Tv } from "lucide-react";
import type { AspectRatio } from "@/types/editor";

interface TemplatesPanelProps {
  currentAspect: AspectRatio;
  onSelectAspect: (aspect: AspectRatio) => void;
}

export function TemplatesPanel({ currentAspect, onSelectAspect }: TemplatesPanelProps) {
  const templates: Array<{
    id: AspectRatio;
    title: string;
    description: string;
    icon: React.ReactNode;
    resolution: string;
  }> = [
    {
      id: "9:16",
      title: "Reels / TikTok / Shorts",
      description: "Vertical mobile format with safe margins",
      icon: <Smartphone className="w-5 h-5 text-indigo-400" />,
      resolution: "1080 × 1920",
    },
    {
      id: "16:9",
      title: "YouTube / Widescreen",
      description: "Standard cinematic desktop & TV landscape",
      icon: <Monitor className="w-5 h-5 text-emerald-400" />,
      resolution: "1920 × 1080",
    },
    {
      id: "1:1",
      title: "Square Post",
      description: "Instagram feeds, LinkedIn, and carousels",
      icon: <Square className="w-5 h-5 text-amber-400" />,
      resolution: "1080 × 1080",
    },
    {
      id: "21:9",
      title: "Cinemascope Anamorphic",
      description: "Ultra-widescreen dramatic aspect ratio",
      icon: <Tv className="w-5 h-5 text-violet-400" />,
      resolution: "2560 × 1080",
    },
  ];

  return (
    <div className="flex-1 flex flex-col p-3 space-y-3 overflow-y-auto select-none">
      <div className="text-[11px] text-slate-400">
        Select a canvas aspect ratio preset for your export target:
      </div>

      <div className="space-y-2">
        {templates.map((tpl) => (
          <div
            key={tpl.id}
            onClick={() => onSelectAspect(tpl.id)}
            className={`p-3 rounded-xl border transition cursor-pointer flex items-start gap-3 ${
              currentAspect === tpl.id
                ? "bg-indigo-950/40 border-indigo-500 text-white shadow-sm"
                : "bg-[#12141e] hover:bg-[#161926] border-[#1d202e] text-slate-300"
            }`}
          >
            <div className="p-2 rounded-lg bg-[#181a26] border border-[#232738] shrink-0 mt-0.5">
              {tpl.icon}
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-xs text-white">{tpl.title}</span>
                <span className="text-[10px] font-mono text-indigo-300 font-medium">
                  {tpl.resolution}
                </span>
              </div>
              <p className="text-[10px] text-slate-400 mt-0.5 leading-relaxed">
                {tpl.description}
              </p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
