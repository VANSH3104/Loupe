import { useState } from "react";
import { Sparkles, Wand2 } from "lucide-react";

export function SubtitlesPanel() {
  const [selectedStyle, setSelectedStyle] = useState<"hormozi" | "minimal" | "karaoke" | "cinema">("hormozi");

  const captionStyles = [
    {
      id: "hormozi" as const,
      name: "High-Retention (Hormozi)",
      preview: "BOLD YELLOW KEYWORD",
      color: "text-amber-300 font-black bg-black/80 px-2 py-0.5 rounded",
    },
    {
      id: "minimal" as const,
      name: "Clean Minimalist",
      preview: "Clean, elegant sans-serif line",
      color: "text-white font-medium bg-black/50 px-2 py-0.5 rounded",
    },
    {
      id: "karaoke" as const,
      name: "Dynamic Word-by-Word",
      preview: "Word highlight tracking",
      color: "text-emerald-400 font-bold bg-slate-900 px-2 py-0.5 rounded",
    },
    {
      id: "cinema" as const,
      name: "Cinematic Film Subtitle",
      preview: "Italicised narrative text",
      color: "text-slate-200 font-serif italic",
    },
  ];

  return (
    <div className="flex-1 flex flex-col p-3 space-y-4 overflow-y-auto select-none text-xs">
      <div className="p-3.5 rounded-xl bg-[#12141e] border border-[#1d202e] space-y-2.5">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-indigo-400" />
          <span className="font-semibold text-white">Auto-Transcribe Speech</span>
        </div>
        <p className="text-[11px] text-slate-400">
          Uses local Whisper to transcribe video audio with millisecond word timestamps.
        </p>
        <button
          onClick={() => alert("Local Whisper transcription job triggered.")}
          className="w-full py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 font-semibold text-white flex items-center justify-center gap-1.5 transition shadow-sm"
        >
          <Wand2 className="w-3.5 h-3.5" /> Generate Word Captions
        </button>
      </div>

      <div className="space-y-2">
        <span className="text-[10px] uppercase font-bold text-slate-500 font-mono tracking-wider">
          Subtitle Visual Styles
        </span>
        {captionStyles.map((style) => (
          <div
            key={style.id}
            onClick={() => setSelectedStyle(style.id)}
            className={`p-3 rounded-xl border transition cursor-pointer space-y-1.5 ${
              selectedStyle === style.id
                ? "bg-indigo-950/40 border-indigo-500 text-white"
                : "bg-[#12141e] hover:bg-[#161926] border-[#1d202e] text-slate-300"
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="font-semibold text-xs text-white">{style.name}</span>
              {selectedStyle === style.id && (
                <span className="text-[10px] font-mono text-indigo-400 font-bold">Active</span>
              )}
            </div>
            <div className={`text-xs ${style.color}`}>{style.preview}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
