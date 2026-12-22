import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Command,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  defaultSkillRegistry,
  parseImportedSkillFile,
} from "@/lib/intelligence/skills/skill-registry";

export interface SlashSkillItem {
  kind: "skill";
  origin: "loupe" | "subskill" | "user";
  id: string;
  label: string;
  description: string;
  instructions: string;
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
  const [revision, setRevision] = useState(0);
  const [editorMode, setEditorMode] = useState<"none" | "create" | "edit">("none");
  const [draftId, setDraftId] = useState("");
  const [draftName, setDraftName] = useState("");
  const [draftDescription, setDraftDescription] = useState("");
  const [draftInstructions, setDraftInstructions] = useState("");
  const [editorError, setEditorError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const activeItemRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    return defaultSkillRegistry.subscribe(() => {
      setRevision((r) => r + 1);
    });
  }, []);

  const allItems = useMemo<SlashSkillItem[]>(() => {
    void revision;
    return defaultSkillRegistry.getSlashSkills().map((s) => ({
      kind: "skill",
      origin: s.origin,
      id: s.id,
      label: s.name,
      description: s.description,
      instructions: s.instructions,
      promptPrefix:
        s.id === "loupe"
          ? `Use /loupe (${s.name}): `
          : `Use /loupe /${s.id} (${s.name}): `,
    }));
  }, [open, revision]);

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
      setEditorMode("none");
      setEditorError(null);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  useEffect(() => {
    if (activeIndex >= filtered.length) {
      setActiveIndex(Math.max(0, filtered.length - 1));
    }
  }, [filtered.length, activeIndex]);

  useEffect(() => {
    if (!open || editorMode !== "none") return;
    activeItemRef.current?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, open, editorMode]);

  if (!open) return null;

  const openCreateEditor = () => {
    setEditorMode("create");
    setDraftId("");
    setDraftName("");
    setDraftDescription("");
    setDraftInstructions("");
    setEditorError(null);
  };

  const openEditEditor = (item: SlashSkillItem) => {
    setEditorMode("edit");
    setDraftId(item.id);
    setDraftName(item.label);
    setDraftDescription(item.description);
    setDraftInstructions(item.instructions);
    setEditorError(null);
  };

  const handleImportFile = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    const parsed = parseImportedSkillFile(file.name, text);
    setDraftId(parsed.id === "loupe" ? "custom-loupe" : parsed.id);
    setDraftName(parsed.name);
    setDraftDescription(parsed.description);
    setDraftInstructions(parsed.instructions);
    setEditorError(null);
  };

  const handleSaveSkill = () => {
    const resolvedId =
      draftId.trim() ||
      draftName
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, "-")
        .replace(/^-+|-+$/g, "");
    if (!resolvedId) {
      setEditorError("Enter a skill name or slash ID.");
      return;
    }
    if (editorMode === "create" && resolvedId === "loupe") {
      setEditorError("The /loupe ID is reserved; edit the Master skill directly.");
      return;
    }
    if (!draftInstructions.trim()) {
      setEditorError("Add skill instructions or import a markdown file.");
      return;
    }
    try {
      defaultSkillRegistry.upsertUserSkill({
        id: resolvedId,
        name: draftName.trim() || resolvedId,
        description: draftDescription.trim() || "Custom Loupe skill",
        instructions: draftInstructions,
      });
      setEditorMode("none");
      setEditorError(null);
    } catch (err: any) {
      setEditorError(err?.message || "Failed to save skill");
    }
  };

  return (
    <div
      role="dialog"
      aria-label="Loupe skills"
      className="absolute bottom-full left-2 right-2 mb-2 z-50 rounded-xl border border-white/[0.08] bg-[#111217] shadow-2xl overflow-hidden"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".md,.markdown,.txt"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          void handleImportFile(f);
          e.target.value = "";
        }}
      />

      {editorMode !== "none" ? (
        <div className="flex flex-col">
          <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-white/[0.06] bg-[#0b0c10]">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setEditorMode("none")}
                className="p-1 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] transition cursor-pointer"
                aria-label="Back to skills"
              >
                <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.5} />
              </button>
              <span className="text-xs font-medium text-zinc-100">
                {editorMode === "edit" ? `Edit /${draftId}` : "Add custom skill"}
              </span>
            </div>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-[11px] font-medium text-zinc-200 transition cursor-pointer"
            >
              <Upload className="w-3 h-3 text-zinc-400" strokeWidth={1.5} />
              <span>Import .md</span>
            </button>
          </div>

          <div className="p-3 space-y-2.5 max-h-72 overflow-y-auto scrollbar-thin">
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={draftName}
                onChange={(e) => {
                  const val = e.target.value;
                  setDraftName(val);
                  if (editorMode === "create" && !draftId) {
                    // auto-preview slug only on save unless user types id
                  }
                }}
                placeholder="Skill name"
                className="rounded-lg bg-[#0b0c10] border border-white/[0.08] px-2.5 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-white/25"
              />
              <input
                type="text"
                value={draftId}
                disabled={editorMode === "edit"}
                onChange={(e) => setDraftId(e.target.value)}
                placeholder="slash-id"
                className="rounded-lg bg-[#0b0c10] border border-white/[0.08] px-2.5 py-1.5 text-xs font-mono text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-white/25 disabled:opacity-50"
              />
            </div>

            <input
              type="text"
              value={draftDescription}
              onChange={(e) => setDraftDescription(e.target.value)}
              placeholder="Short description"
              className="w-full rounded-lg bg-[#0b0c10] border border-white/[0.08] px-2.5 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-white/25"
            />

            <textarea
              rows={4}
              value={draftInstructions}
              onChange={(e) => setDraftInstructions(e.target.value)}
              placeholder="Skill instructions (Markdown)"
              className="w-full rounded-lg bg-[#0b0c10] border border-white/[0.08] px-2.5 py-1.5 text-xs font-mono text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-white/25 resize-y"
            />

            {editorError && (
              <p className="text-[11px] text-red-400">{editorError}</p>
            )}

            <div className="flex items-center justify-end gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => setEditorMode("none")}
                className="px-2.5 py-1.5 rounded-lg text-xs text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.05] transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveSkill}
                className="px-3 py-1.5 rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 text-xs font-medium transition cursor-pointer"
              >
                Save skill
              </button>
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className="flex items-center gap-2 px-3 py-2 border-b border-white/[0.06] bg-[#0b0c10]">
            <Search className="w-3.5 h-3.5 text-zinc-500 shrink-0" strokeWidth={1.5} />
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
              placeholder="Filter skills"
              className="flex-1 bg-transparent text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none"
            />
            <span className="text-[10px] font-mono text-zinc-500 tabular-nums shrink-0">
              {filtered.length}
            </span>
            <button
              type="button"
              onClick={openCreateEditor}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-[11px] font-medium text-zinc-200 transition cursor-pointer shrink-0"
              title="Add custom skill"
            >
              <Plus className="w-3 h-3" strokeWidth={1.5} />
              <span>Add</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close slash skill menu"
              className="p-1 rounded-md text-zinc-500 hover:text-zinc-200 hover:bg-white/[0.06] transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" strokeWidth={1.5} />
            </button>
          </div>

          <div className="max-h-72 overflow-y-auto p-1.5 space-y-0.5 scrollbar-thin">
            {filtered.length === 0 ? (
              <div className="px-3 py-6 text-center text-xs text-zinc-500">
                No matching skills
              </div>
            ) : (
              filtered.map((item, idx) => {
                const selected = idx === activeIndex;
                const isProtectedMaster = item.id === "loupe";
                const originLabel =
                  item.origin === "loupe"
                    ? "Master"
                    : item.origin === "user"
                      ? "Custom"
                      : null;
                return (
                  <div
                    key={item.id}
                    ref={selected ? activeItemRef : null}
                    onMouseEnter={() => setActiveIndex(idx)}
                    className={`group relative w-full rounded-lg border transition-colors ${
                      selected
                        ? "bg-[#1a1c24] border-white/[0.1] text-zinc-100"
                        : "border-transparent text-zinc-300 hover:bg-white/[0.03]"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onSelect(item);
                        onClose();
                      }}
                      className="w-full px-2.5 py-2 text-left flex items-start gap-2.5 cursor-pointer"
                    >
                      <div
                        className={`w-6 h-6 rounded-md border flex items-center justify-center mt-0.5 shrink-0 transition-colors ${
                          item.origin === "loupe"
                            ? "bg-zinc-100/10 border-zinc-300/25 text-zinc-100"
                            : item.origin === "user"
                              ? "bg-violet-500/10 border-violet-400/25 text-violet-300"
                              : selected
                                ? "bg-white/[0.08] border-white/[0.14] text-zinc-200"
                                : "bg-white/[0.04] border-white/[0.07] text-zinc-400"
                        }`}
                      >
                        <Command className="w-3 h-3" strokeWidth={1.6} />
                      </div>
                      <div className="min-w-0 flex-1 pr-1 group-hover:pr-12 transition-[padding]">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-[12px] font-medium text-zinc-100 truncate">
                            {item.label}
                          </span>
                          {originLabel && (
                            <span
                              className={`text-[9.5px] font-medium px-1.5 py-px rounded border shrink-0 ${
                                item.origin === "loupe"
                                  ? "bg-zinc-100/10 border-zinc-300/20 text-zinc-200"
                                  : "bg-violet-500/10 border-violet-400/20 text-violet-300"
                              }`}
                            >
                              {originLabel}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 mt-0.5 min-w-0">
                          <span className="text-[10px] font-mono text-zinc-300 bg-white/[0.04] border border-white/[0.06] rounded px-1 py-px shrink-0">
                            /{item.id}
                          </span>
                          <span className="text-[11px] text-zinc-500 truncate">
                            {item.description}
                          </span>
                        </div>
                      </div>
                    </button>

                    <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-0.5 pl-2 bg-gradient-to-l from-[#1a1c24] via-[#1a1c24] to-transparent opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto focus-within:opacity-100 focus-within:pointer-events-auto transition-opacity">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openEditEditor(item);
                        }}
                        title={`Edit /${item.id}`}
                        aria-label={`Edit /${item.id}`}
                        className="p-1.5 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.08] transition cursor-pointer"
                      >
                        <Pencil className="w-3 h-3" strokeWidth={1.5} />
                      </button>
                      {!isProtectedMaster && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            defaultSkillRegistry.removeSlashSkill(item.id);
                          }}
                          title={`Remove /${item.id}`}
                          aria-label={`Remove /${item.id}`}
                          className="p-1.5 rounded-md text-zinc-400 hover:text-red-400 hover:bg-red-500/10 transition cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" strokeWidth={1.5} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="px-3 py-1.5 border-t border-white/[0.06] bg-[#0b0c10] flex items-center justify-between text-[10px] text-zinc-500 select-none">
            <div className="flex items-center gap-2.5">
              <span>
                <kbd className="font-mono text-zinc-400">↑↓</kbd> Navigate
              </span>
              <span>
                <kbd className="font-mono text-zinc-400">↵</kbd> Insert
              </span>
              <span>
                <kbd className="font-mono text-zinc-400">Esc</kbd> Close
              </span>
            </div>
            <span className="font-mono text-zinc-600 tabular-nums">
              {filtered.length} skills
            </span>
          </div>
        </>
      )}
    </div>
  );
}
