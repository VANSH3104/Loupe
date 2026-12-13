import { useState } from "react";
import { Check, Code2, Copy, Sparkles } from "lucide-react";
import type { CodeStatus, LibraryEntry } from "@/lib/library/library-types";

const STATUS_BADGES: Record<CodeStatus, { label: string; className: string } | null> = {
  live: {
    label: "Runs live",
    className: "bg-emerald-500/15 border-emerald-500/40 text-emerald-300",
  },
  reference: {
    label: "Reference: preview uses an approximation",
    className: "bg-amber-500/15 border-amber-500/40 text-amber-300",
  },
  none: null,
};

const LANGUAGE_LABELS = { glsl: "GLSL", typescript: "TS", json: "JSON" } as const;

export interface LibraryCodePanelProps {
  entry: LibraryEntry;
  onEditWithAi?: (entry: LibraryEntry) => void;
}

export function LibraryCodePanel({ entry, onEditWithAi }: LibraryCodePanelProps) {
  const [copied, setCopied] = useState(false);
  const status = STATUS_BADGES[entry.codeStatus];

  const handleCopy = async () => {
    if (!entry.code) return;
    try {
      await navigator.clipboard.writeText(entry.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {
      // clipboard may be unavailable (permissions / insecure context)
    }
  };

  return (
    <div className="p-2.5 rounded-xl bg-[#14151a] border border-[#24252d] space-y-2">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <span className="text-[11px] font-semibold text-zinc-100 flex items-center gap-1.5 truncate">
            <Code2 className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
            <span className="truncate">{entry.name}</span>
            {entry.codeLanguage && (
              <span className="text-[9px] font-mono text-zinc-500 shrink-0">
                {LANGUAGE_LABELS[entry.codeLanguage]}
              </span>
            )}
          </span>
          {entry.description && (
            <p className="text-[10px] text-zinc-500 truncate">{entry.description}</p>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {onEditWithAi && (
            <button
              type="button"
              onClick={() => onEditWithAi(entry)}
              className="px-2 py-0.5 rounded bg-violet-600/20 border border-violet-500/40 text-[10px] text-violet-200 hover:bg-violet-600/35 flex items-center gap-1 cursor-pointer"
            >
              <Sparkles className="w-2.5 h-2.5" />
              Edit with AI
            </button>
          )}
          {entry.code && (
            <button
              type="button"
              onClick={handleCopy}
              className="px-1.5 py-0.5 rounded bg-[#0e0f13] border border-[#24252d] text-[10px] text-zinc-300 hover:text-white flex items-center gap-1 cursor-pointer"
            >
              {copied ? (
                <Check className="w-2.5 h-2.5 text-emerald-400" />
              ) : (
                <Copy className="w-2.5 h-2.5" />
              )}
              {copied ? "Copied" : "Copy"}
            </button>
          )}
        </div>
      </div>
      {status && entry.code && (
        <span
          className={`inline-block px-1.5 py-0.5 rounded border text-[9px] font-medium ${status.className}`}
        >
          {status.label}
        </span>
      )}
      {entry.code ? (
        <textarea
          readOnly
          rows={6}
          value={entry.code}
          spellCheck={false}
          onKeyDown={(e) => e.stopPropagation()}
          className="w-full rounded-md bg-[#090a0e] border border-[#262730] p-2 font-mono text-[10px] leading-relaxed text-zinc-100 focus:outline-none focus:border-violet-500/60 resize-y"
        />
      ) : (
        <p className="text-[10px] text-zinc-500">This template has no code.</p>
      )}
    </div>
  );
}
