import { useState } from "react";
import { Smartphone, Monitor, Square, Tv, Sparkles } from "lucide-react";
import { LibraryBrowser } from "@/components/library/LibraryBrowser";
import { createWithAi } from "@/lib/ai/create-with-ai";
import { initiatePointerDrag, setGlobalDraggedMedia } from "@/lib/drag-store";
import { buildEditWithAiPrompt } from "@/lib/library/library-registry";
import { skillPackRegistry } from "@/lib/skills/skill-pack-registry";
import type { AspectRatio } from "@/types/editor";

interface TemplatesPanelProps {
  currentAspect: AspectRatio;
  onSelectAspect: (aspect: AspectRatio) => void;
  onAddSceneTemplate?: (templateId: string) => void;
  onAddMediaClipAtClientX?: (m: any, trackId: string, clientX: number) => void;
  onRequestAi?: (text: string) => void;
}

export function TemplatesPanel({
  currentAspect,
  onSelectAspect,
  onAddSceneTemplate,
  onAddMediaClipAtClientX,
  onRequestAi,
}: TemplatesPanelProps) {
  const [subTab, setSubTab] = useState<"scenes" | "aspect">("scenes");
  const [selectedSkillId, setSelectedSkillId] = useState<string>("all");
  const [selectedKey, setSelectedKey] = useState<string | undefined>(undefined);

  const packs = skillPackRegistry.listPacks();

  const aspectPresets: Array<{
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
    <div className="flex-1 flex flex-col min-h-0 select-none">
      <div className="px-3 pt-2.5 pb-2 border-b border-white/[0.06] flex items-center gap-1">
        <button
          type="button"
          onClick={() => setSubTab("scenes")}
          className={`flex-1 rounded-lg py-1.5 text-xs font-medium transition ${
            subTab === "scenes"
              ? "bg-amber-500/15 text-amber-300 border border-amber-500/35"
              : "text-slate-400 hover:text-slate-200 hover:bg-white/[0.04]"
          }`}
        >
          Scene Templates
        </button>
        <button
          type="button"
          onClick={() => setSubTab("aspect")}
          className={`flex-1 rounded-lg py-1.5 text-xs font-medium transition ${
            subTab === "aspect"
              ? "bg-indigo-500/15 text-indigo-300 border border-indigo-500/35"
              : "text-slate-400 hover:text-slate-200 hover:bg-white/[0.04]"
          }`}
        >
          Canvas Aspect
        </button>
      </div>

      {subTab === "scenes" ? (
        <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
          <div className="px-3 pt-2.5 pb-1.5 flex items-center gap-1.5 overflow-x-auto scrollbar-none">
            <button
              type="button"
              onClick={() => setSelectedSkillId("all")}
              className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-medium border transition ${
                selectedSkillId === "all"
                  ? "bg-amber-500/20 border-amber-400/50 text-amber-200"
                  : "bg-[#12141e] border-[#1d202e] text-slate-400 hover:text-slate-200"
              }`}
            >
              All Skills ({packs.length})
            </button>
            {packs.map((pack) => (
              <button
                key={pack.id}
                type="button"
                onClick={() => setSelectedSkillId(pack.id)}
                className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-medium border transition inline-flex items-center gap-1 ${
                  selectedSkillId === pack.id
                    ? "bg-amber-500/20 border-amber-400/50 text-amber-200"
                    : "bg-[#12141e] border-[#1d202e] text-slate-400 hover:text-slate-200"
                }`}
              >
                <Sparkles className="w-3 h-3" />
                <span>{pack.name}</span>
              </button>
            ))}
          </div>

          <LibraryBrowser
            kind="scene-template"
            selectedKey={selectedKey}
            filter={(entry) =>
              selectedSkillId === "all" || entry.tags.includes(selectedSkillId)
            }
            onSelect={(entry) => setSelectedKey(entry.key)}
            onApply={(entry) => {
              setSelectedKey(entry.key);
              onAddSceneTemplate?.(entry.id);
            }}
            onCardPointerDown={(entry, e) => {
              const dragItem = {
                kind: "scene-template",
                type: "scene",
                id: entry.id,
                name: entry.name,
                duration: 4.0,
              };
              initiatePointerDrag(
                e,
                dragItem as any,
                (dragged, targetTrackId, clientX) => {
                  onAddMediaClipAtClientX?.(dragged, targetTrackId, clientX);
                }
              );
            }}
            onCardDragStart={(entry, e) => {
              const dragItem = {
                kind: "scene-template",
                type: "scene",
                id: entry.id,
                name: entry.name,
                duration: 4.0,
              };
              setGlobalDraggedMedia(dragItem);
              try {
                const payload = JSON.stringify(dragItem);
                e.dataTransfer.setData("media-item", payload);
                e.dataTransfer.setData("application/json", payload);
                e.dataTransfer.setData("text/plain", entry.name || payload);
                e.dataTransfer.effectAllowed = "copy";
              } catch {}
            }}
            onCreateWithAi={
              onRequestAi ? (kind) => void createWithAi(kind, onRequestAi) : undefined
            }
            onEditWithAi={
              onRequestAi ? (entry) => onRequestAi(buildEditWithAiPrompt(entry)) : undefined
            }
          />
        </div>
      ) : (
        <div className="flex-1 flex flex-col p-3 space-y-3 overflow-y-auto">
          <div className="text-[11px] text-slate-400">
            Select a canvas aspect ratio preset for your export target:
          </div>

          <div className="space-y-2">
            {aspectPresets.map((tpl) => (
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
      )}
    </div>
  );
}
