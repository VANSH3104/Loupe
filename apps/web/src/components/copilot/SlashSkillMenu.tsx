import { useEffect, useMemo, useRef, useState } from "react";
import { Search, Sparkles, Wand2, X } from "lucide-react";
import { defaultSkillRegistry } from "@/lib/intelligence/skills/skill-registry";
import { listLibrary } from "@/lib/library/library-registry";

export interface SlashSkillItem {
  kind: "skill" | "template";
  id: string;
  label: string;
  description: string;
  promptPrefix: string;
}

export interface SlashSkillMenuProps {
  open: boolean;
  onClose: () => void;
  onSelect: (item: SlashSkillItem) => void;
}

export function SlashSkillMenu({ open, onClose, onSelect }: SlashSkillMenuProps) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const allItems = useMemo<SlashSkillItem[]>(() => {
    const skills: SlashSkillItem[] = defaultSkillRegistry.getAll().map((s) => ({
      kind: "skill",
      id: s.id,
      label: s.name,
      description: s.description,
      promptPrefix:
        s.id === "loupe"
          ? `Use /loupe (${s.name}): `
          : `Use /loupe /${s.id} (${s.name}): `,
    }));
    const effectTemplates: SlashSkillItem[] = listLibrary("video-effect")
      .filter((e) => e.source !== "builtin")
      .slice(0, 12)
      .map((e) => ({
        kind: "template",
        id: e.id,
        label: e.name,
        description: e.description || "Saved custom video effect template",
        promptPrefix: `Apply saved template "${e.name}" (id: ${e.id}) `,
      }));
    const sceneTemplates: SlashSkillItem[] = listLibrary("scene-template")
      .slice(0, 16)
      .map((e) => ({
        kind: "template",
        id: e.id,
        label: e.name,
        description: e.description || "Scene template",
        promptPrefix: `Add scene template "${e.name}" (templateId: ${e.id}) using add_scene_node: `,
      }));
    return [...skills, ...sceneTemplates, ...effectTemplates];
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.replace(/^\/+/, "").trim().toLowerCase();
    if (!q) return allItems;
    return allItems.filter(
      (item) =>
        item.id.toLowerCase().includes(q) ||
        item.label.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q)
    );
  }, [allItems, query]);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActiveIndex(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  useEffect(() => {
    if (activeIndex >= filtered.length) {
      setActiveIndex(Math.max(0, filtered.length - 1));
    }
  }, [filtered.length, activeIndex]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-label="Slash skills and templates"
      className="absolute bottom-full left-2 right-2 mb-1.5 z-50 rounded-xl border border-[#24252d] bg-[#14151a] shadow-2xl overflow-hidden"
    >
      <div className="flex items-center gap-2 px-3 py-2 border-b border-[#24252d] bg-[#0e0f13]">
        <Search className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActiveIndex(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActiveIndex((i) => Math.min(filtered.length - 1, i + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActiveIndex((i) => Math.max(0, i - 1));
            } else if ((e.key === "Enter" || e.key === "Tab") && filtered[activeIndex]) {
              e.preventDefault();
              onSelect(filtered[activeIndex]);
              onClose();
            } else if (e.key === "Escape") {
              e.preventDefault();
              onClose();
            }
          }}
          placeholder="Filter skills & templates..."
          className="flex-1 bg-transparent text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none"
        />
        <button
          type="button"
          onClick={onClose}
          aria-label="Close slash skill menu"
          className="p-1 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-[#1e2028] transition-colors cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="max-h-60 overflow-y-auto p-1.5 space-y-1">
        {filtered.length === 0 ? (
          <div className="px-3 py-4 text-center text-xs text-zinc-500">
            No matching skills or templates.
          </div>
        ) : (
          filtered.map((item, idx) => {
            const selected = idx === activeIndex;
            return (
              <button
                key={`${item.kind}:${item.id}`}
                type="button"
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={() => {
                  onSelect(item);
                  onClose();
                }}
                className={`w-full text-left px-2.5 py-2 rounded-lg flex items-start gap-2.5 border transition-colors cursor-pointer ${
                  selected
                    ? "bg-[#1e2028] border-[#2f323f] text-zinc-100"
                    : "border-transparent text-zinc-300 hover:bg-[#1a1c24]"
                }`}
              >
                {item.kind === "skill" ? (
                  <Sparkles className="w-3.5 h-3.5 text-zinc-400 mt-0.5 shrink-0" />
                ) : (
                  <Wand2 className="w-3.5 h-3.5 text-zinc-400 mt-0.5 shrink-0" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="px-1.5 py-0.5 rounded bg-[#0e0f13] border border-[#24252d] text-[10px] font-mono text-zinc-200 shrink-0">
                      /{item.id}
                    </span>
                    <span className="text-xs font-medium text-zinc-100 truncate">
                      {item.label}
                    </span>
                  </div>
                  <p className="text-[11px] text-zinc-400 truncate mt-1">
                    {item.description}
                  </p>
                </div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
