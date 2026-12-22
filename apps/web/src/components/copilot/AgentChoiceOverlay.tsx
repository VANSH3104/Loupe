import { useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { ArrowRight, Plus, Sparkles, X } from "lucide-react";
import { LibraryCard } from "@/components/library/LibraryCard";
import { searchLibrary } from "@/lib/library/library-registry";
import {
  answerChoice,
  requestChoice,
  subscribeChoice,
  type ChoiceOption,
  type PendingChoice,
} from "@/lib/ai/agent-choice";

const KIND_LABEL: Record<ChoiceOption["kind"], string> = {
  template: "Template",
  effect: "Effect",
  motion: "Motion",
  "caption-style": "Caption style",
  preset: "Preset",
  new: "New",
};

function usePendingChoice(): PendingChoice | null {
  const [pending, setPending] = useState<PendingChoice | null>(null);
  useEffect(() => subscribeChoice(setPending), []);
  return pending;
}

function isTypingTarget(target: EventTarget | null): boolean {
  const tag = (target as HTMLElement | null)?.tagName;
  return tag === "INPUT" || tag === "TEXTAREA";
}

export function AgentChoiceOverlay() {
  const pending = usePendingChoice();
  const [custom, setCustom] = useState("");
  const dialogRef = useRef<HTMLDivElement>(null);

  const id = pending?.id;
  const options = pending?.request.options;

  useEffect(() => {
    setCustom("");
    if (id) dialogRef.current?.focus();
  }, [id]);

  useEffect(() => {
    if (!id || !options) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        answerChoice(id, { status: "dismissed" });
        return;
      }
      if (isTypingTarget(e.target)) return;
      if (e.key === "Enter") {
        e.preventDefault();
        const pick = options.find((o) => o.recommended) ?? options[0];
        answerChoice(id, { status: "chosen", optionId: pick.id });
        return;
      }
      const n = Number(e.key);
      if (Number.isInteger(n) && n >= 1 && n <= options.length) {
        e.preventDefault();
        answerChoice(id, { status: "chosen", optionId: options[n - 1].id });
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [id, options]);

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const w = window as unknown as { __loupeChoiceDemo?: () => Promise<unknown> };
    w.__loupeChoiceDemo = () => {
      const found = searchLibrary("", { limit: 3 });
      const entries = Object.fromEntries(found.map((e) => [e.key, e]));
      return requestChoice(
        {
          question: "Found in your library. Use one?",
          options: [
            ...found.map((e, i) => ({
              id: e.key,
              kind: "effect" as const,
              name: e.name,
              recommended: i === 0,
              reason: i === 0 ? "Closest match to your request" : undefined,
            })),
            { id: "__create_new__", kind: "new" as const, name: "Create new with AI" },
          ],
          allowCustom: true,
        },
        entries
      ).then((a) => {
        console.log("[Loupe choice demo] answer:", a);
        return a;
      });
    };
    return () => {
      delete w.__loupeChoiceDemo;
    };
  }, []);

  if (!pending) return null;
  const { request, entries } = pending;
  const matches = request.options.filter((o) => o.kind !== "new");
  const createNew = request.options.find((o) => o.kind === "new");
  const recommended = request.options.find((o) => o.recommended);
  const choose = (optionId: string) => answerChoice(pending.id, { status: "chosen", optionId });

  return (
    <div
      className="absolute inset-0 z-40 flex items-end justify-center bg-black/65 backdrop-blur-[2px] p-3"
      onClick={() => answerChoice(pending.id, { status: "dismissed" })}
    >
      <motion.div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="agent-choice-title"
        tabIndex={-1}
        initial={{ opacity: 0, y: 10, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.15, ease: "easeOut" }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-h-[88%] flex flex-col overflow-hidden rounded-xl border border-white/[0.1] bg-[#131418] shadow-2xl outline-none"
      >
        <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 border-b border-white/[0.08] bg-[#17181d]">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="w-3.5 h-3.5 shrink-0 text-indigo-400" aria-hidden="true" />
            <span className="font-medium text-xs text-zinc-100 truncate">
              {matches.length > 0 ? "Suggested presets" : "Create with AI"}
            </span>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={() => answerChoice(pending.id, { status: "dismissed" })}
            className="p-1 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.07] focus-visible:ring-2 focus-visible:ring-indigo-400/50 outline-none transition cursor-pointer"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3.5 space-y-3">
          <div>
            <h2 id="agent-choice-title" className="text-[13px] font-medium text-zinc-100 leading-snug">
              {request.question}
            </h2>
            {recommended?.reason && (
              <p className="mt-1 text-[11.5px] text-zinc-400 leading-snug">{recommended.reason}</p>
            )}
          </div>

          {matches.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-1">
              {matches.map((opt, i) => {
                const entry = entries[opt.id];
                if (!entry) return null;
                return (
                  <div key={opt.id} className="relative min-w-0 pt-1.5 flex flex-col">
                    {opt.recommended && (
                      <span className="absolute top-0 left-2 z-20 px-1.5 py-px rounded-full bg-indigo-500 text-[9px] font-medium text-white shadow">
                        Recommended
                      </span>
                    )}
                    <div className={opt.recommended ? "rounded-xl ring-1 ring-indigo-400/70" : ""}>
                      <LibraryCard
                        entry={entry}
                        isSelected={false}
                        onClick={() => choose(opt.id)}
                      />
                    </div>
                    <p className="mt-1 px-0.5 text-[10px] text-zinc-500 truncate">
                      <span className="font-mono text-zinc-400">{i + 1}</span> · {KIND_LABEL[opt.kind]}
                    </p>
                  </div>
                );
              })}
            </div>
          )}

          {request.allowCustom && (
            <div className="flex items-center gap-1.5">
              <input
                value={custom}
                onChange={(e) => setCustom(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && custom.trim()) {
                    e.preventDefault();
                    answerChoice(pending.id, { status: "custom", text: custom.trim() });
                  }
                }}
                aria-label="Describe what you want"
                placeholder={request.customPlaceholder ?? "Describe what you want to create..."}
                className="min-w-0 flex-1 h-8 rounded-lg bg-[#1a1b20] border border-white/[0.1] px-2.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-indigo-400/60"
              />
              <button
                type="button"
                disabled={!custom.trim()}
                onClick={() => {
                  if (!custom.trim()) return;
                  answerChoice(pending.id, { status: "custom", text: custom.trim() });
                }}
                className="h-8 px-2.5 rounded-lg bg-zinc-100 hover:bg-white disabled:opacity-40 text-zinc-900 text-xs font-medium inline-flex items-center gap-1 transition cursor-pointer shrink-0"
              >
                <span>Send</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 px-3.5 py-2 border-t border-white/[0.08] bg-[#16171c]">
          {createNew ? (
            <button
              type="button"
              onClick={() => choose(createNew.id)}
              className="px-2.5 py-1 rounded-md bg-white/[0.05] hover:bg-white/[0.09] border border-white/[0.08] text-[11px] text-zinc-200 focus-visible:ring-2 focus-visible:ring-indigo-400/50 outline-none inline-flex items-center gap-1.5 transition cursor-pointer"
            >
              <Plus className="w-3 h-3 text-indigo-400" aria-hidden="true" />
              <span>{createNew.name}</span>
            </button>
          ) : (
            <span />
          )}
          <span className="shrink-0 text-[10px] text-zinc-500 whitespace-nowrap">
            {matches.length > 0 ? `1-${matches.length} pick · Enter recommended · Esc skip` : "Enter send · Esc close"}
          </span>
        </div>
      </motion.div>
    </div>
  );
}
