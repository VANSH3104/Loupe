import { useEffect, useState } from "react";
import { BookmarkPlus, Film, Layers, Play, Trash2 } from "lucide-react";
import {
  deleteWireframeTemplate,
  listWireframeTemplates,
  subscribeWireframeTemplates,
  type TimelineWireframeTemplate,
} from "@/lib/timeline-wireframe";
import { LibraryBrowser } from "@/components/library/LibraryBrowser";

interface TemplatesPanelProps {
  hasTimelineClips?: boolean;
  onSaveTimelineTemplate?: (name?: string) => void;
  onApplyWireframeTemplate?: (template: TimelineWireframeTemplate) => void;
  onAddSceneTemplate?: (templateId: string) => void;
}

export function TemplatesPanel({
  hasTimelineClips = false,
  onSaveTimelineTemplate,
  onApplyWireframeTemplate,
  onAddSceneTemplate,
}: TemplatesPanelProps) {
  const [templates, setTemplates] = useState<TimelineWireframeTemplate[]>(() =>
    listWireframeTemplates()
  );
  const [draftName, setDraftName] = useState("");

  useEffect(() => {
    setTemplates(listWireframeTemplates());
    return subscribeWireframeTemplates(() => {
      setTemplates(listWireframeTemplates());
    });
  }, []);

  const handleSave = () => {
    onSaveTimelineTemplate?.(draftName.trim() || undefined);
    setDraftName("");
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 select-none bg-[#090a10] p-3 space-y-3 overflow-y-auto scrollbar-thin">
      <div className="rounded-lg bg-[#121319] border border-white/[0.07] p-3 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-zinc-200">
            Save timeline template
          </span>
          <span className="text-[10px] font-mono text-zinc-500 tabular-nums">
            {templates.length} saved
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={draftName}
            onChange={(e) => setDraftName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && hasTimelineClips) handleSave();
            }}
            placeholder={`Template ${templates.length + 1}`}
            className="flex-1 min-w-0 rounded-lg bg-[#090a10] border border-white/[0.08] px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-white/25 transition"
          />
          <button
            type="button"
            disabled={!hasTimelineClips}
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 px-2.5 py-1.5 text-xs font-medium disabled:opacity-35 disabled:cursor-not-allowed transition shrink-0 cursor-pointer"
          >
            <BookmarkPlus className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span>Save</span>
          </button>
        </div>
      </div>

      {templates.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center text-center px-4 py-8 rounded-lg border border-dashed border-white/[0.08] bg-[#0e1017] space-y-1.5">
          <div className="w-9 h-9 rounded-lg bg-white/[0.04] border border-white/[0.07] flex items-center justify-center text-zinc-400 mb-1">
            <Layers className="w-4 h-4" strokeWidth={1.5} />
          </div>
          <div className="text-xs font-medium text-zinc-200">
            No timeline templates yet
          </div>
          <p className="text-[11px] text-zinc-500 leading-relaxed max-w-[220px]">
            Save an edit structure without audio or media files, then apply it to any new project.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {templates.map((tpl) => (
            <div
              key={tpl.id}
              className="p-3 rounded-lg bg-[#121319] hover:bg-[#151720] border border-white/[0.07] hover:border-white/[0.12] transition space-y-2.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-medium text-zinc-100 truncate">
                    {tpl.name}
                  </div>
                  <div className="flex items-center gap-2 mt-1 text-[10px] font-mono text-zinc-400 tabular-nums">
                    <span className="px-1.5 py-0.5 rounded bg-white/[0.05] border border-white/[0.06] text-zinc-300">
                      {tpl.aspectRatio}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Film className="w-3 h-3 text-zinc-500" strokeWidth={1.5} />
                      {tpl.slotCount} {tpl.slotCount === 1 ? "slot" : "slots"}
                    </span>
                    <span>{tpl.overlayCount} overlays</span>
                    <span>{tpl.duration.toFixed(1)}s</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => deleteWireframeTemplate(tpl.id)}
                  title="Delete template"
                  className="p-1.5 rounded-md text-zinc-500 hover:text-red-400 hover:bg-red-500/10 transition cursor-pointer shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                </button>
              </div>

              <button
                type="button"
                onClick={() => onApplyWireframeTemplate?.(tpl)}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#181a23] hover:bg-[#202330] border border-white/[0.08] hover:border-white/[0.16] py-1.5 text-xs font-medium text-zinc-200 transition cursor-pointer"
              >
                <Play className="w-3 h-3 text-zinc-400" strokeWidth={1.5} />
                <span>Use template</span>
              </button>
            </div>
          ))}
        </div>
      )}

      {onAddSceneTemplate && (
        <div className="pt-3">
          <LibraryBrowser
            kind="scene-template"
            onSelect={() => {}}
            onApply={(entry) => onAddSceneTemplate(entry.id)}
          />
        </div>
      )}
    </div>
  );
}
