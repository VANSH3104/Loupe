import { Plus } from "lucide-react";

export function TextPanel() {
  const typographyPresets = [
    { id: "heading", label: "Title Card", style: "font-black text-lg tracking-widest uppercase", bg: "bg-white/10" },
    { id: "lower_third", label: "Speaker Lower Third", style: "font-semibold text-xs text-indigo-300", bg: "bg-indigo-950/60" },
    { id: "callout", label: "Cyber Callout Pill", style: "font-mono text-[11px] text-[#00f5a0]", bg: "bg-[#00f5a0]/10" },
  ];

  return (
    <div className="flex-1 flex flex-col p-3 space-y-4 overflow-y-auto select-none text-xs">
      <div className="space-y-2">
        <span className="text-[10px] uppercase font-bold text-slate-500 font-mono tracking-wider">
          Add On-Screen Typography
        </span>

        <div className="space-y-2">
          {typographyPresets.map((preset) => (
            <div
              key={preset.id}
              onClick={() => alert(`Added ${preset.label} overlay to timeline.`)}
              className="p-3 rounded-xl bg-[#12141e] hover:bg-[#161926] border border-[#1d202e] hover:border-[#2d3248] transition cursor-pointer flex items-center justify-between"
            >
              <div>
                <span className="font-semibold text-white block mb-1">{preset.label}</span>
                <span className={`px-2 py-0.5 rounded ${preset.bg} ${preset.style}`}>Preview Text</span>
              </div>
              <button className="p-1.5 rounded-lg bg-[#1a1d2c] text-indigo-400 hover:bg-indigo-600 hover:text-white transition">
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
