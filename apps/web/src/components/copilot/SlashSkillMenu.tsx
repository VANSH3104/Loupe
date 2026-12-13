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
      promptPrefix: `Use skill /${s.id} (${s.name}): `,
    }));
    const templates: SlashSkillItem[] = listLibrary("video-effect")
      .filter((e) => e.source !== "builtin")
      .slice(0, 12)
      .map((e) => ({
        kind: "template",
        id: e.id,
        label: e.name,
        description: e.description || "Saved custom video effect template",
        promptPrefix: `Apply saved template "${e.name}" (id: ${e.id}) `,
      }));
    return [...skills, ...templates];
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
      className="absolute bottom-full left-2 right-2 mb-1.5 z-50 rounded-xl border border-white/[0.12] bg-[#12141c]/98 backdrop-blur-md shadow-2xl overflow-hidden"
    >
      <div className="flex items-center gap-2 px-2.5 py-2 border-b border-white/[0.08]">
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
          placeholder="Filter skills & templates (e.g. video-effects, user-needs)..."
          className="flex-1 bg-transparent text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none"
        />
        <button
          type="button"
          onClick={onClose}
          aria-label="Close slash skill menu"
          className="p-0.5 rounded text-zinc-400 hover:text-zinc-100 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="max-h-56 overflow-y-auto p-1 space-y-0.5">
        {filtered.length === 0 ? (
          <div className="px-3 py-4 text-center text-[11px] text-zinc-500">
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
                className={`w-full text-left px-2.5 py-1.5 rounded-lg flex items-start gap-2 transition cursor-pointer ${
                  selected ? "bg-indigo-500/20 text-zinc-100" : "text-zinc-300 hover:bg-white/[0.04]"
                }`}
              >
                {item.kind === "skill" ? (
                  <Sparkles className="w-3.5 h-3.5 text-indigo-400 mt-0.5 shrink-0" />
                ) : (
                  <Wand2 className="w-3.5 h-3.5 text-violet-400 mt-0.5 shrink-0" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-mono text-indigo-300">/{item.id}</span>
                    <span className="text-[11.5px] font-medium truncate">{item.label}</span>
                  </div>
                  <p className="text-[10.5px] text-zinc-500 truncate">{item.description}</p>
                </div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
