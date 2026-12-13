import { useState } from "react";
import { Mic, Sliders } from "lucide-react";

export function AudioPanel() {
  const [isRecording, setIsRecording] = useState(false);
  const [duckingLevel, setDuckingLevel] = useState(12);
  const [autoDenoise, setAutoDenoise] = useState(true);

  return (
    <div className="flex-1 flex flex-col p-3 space-y-4 overflow-y-auto select-none text-xs">
      {/* Voiceover Recorder */}
      <div className="p-3.5 rounded-xl bg-[#12141e] border border-[#1d202e] space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-white flex items-center gap-1.5 text-xs">
            <Mic className="w-3.5 h-3.5 text-indigo-400" /> Live Voiceover
          </span>
          <span className="text-[10px] font-mono text-slate-500">48kHz • 24-bit</span>
        </div>
        <p className="text-[11px] text-slate-400">
          Record voiceover narration synced directly to timeline playback.
        </p>
        <button
          onClick={() => setIsRecording(!isRecording)}
          className={`w-full py-2 rounded-lg font-semibold text-xs flex items-center justify-center gap-2 transition ${
            isRecording
              ? "bg-red-600 hover:bg-red-500 text-white animate-pulse"
              : "bg-[#1a1d2c] hover:bg-[#22263a] text-slate-200 border border-[#272b3e]"
          }`}
        >
          <div className={`w-2 h-2 rounded-full ${isRecording ? "bg-white" : "bg-red-500"}`} />
          {isRecording ? "Recording... Click to Stop" : "Start Voice Recording"}
        </button>
      </div>

      {/* Audio Mastering & Ducking Settings */}
      <div className="p-3.5 rounded-xl bg-[#12141e] border border-[#1d202e] space-y-3">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-white flex items-center gap-1.5 text-xs">
            <Sliders className="w-3.5 h-3.5 text-emerald-400" /> Auto-Ducking
          </span>
          <span className="text-[10px] font-mono text-emerald-400 font-bold">-{duckingLevel} dB</span>
        </div>
        <p className="text-[11px] text-slate-400">
          Automatically attenuates background music whenever speech is detected on narration tracks.
        </p>
        <input
          type="range"
          min="0"
          max="30"
          value={duckingLevel}
          onChange={(e) => setDuckingLevel(Number(e.target.value))}
          className="w-full h-1 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-emerald-500"
        />

        <div className="flex items-center justify-between pt-2 border-t border-white/[0.04]">
          <span className="text-slate-300 text-[11px]">AI De-Noise & Clean Audio</span>
          <input
            type="checkbox"
            checked={autoDenoise}
            onChange={(e) => setAutoDenoise(e.target.checked)}
            className="w-4 h-4 accent-indigo-500 rounded cursor-pointer"
          />
        </div>
      </div>
    </div>
  );
}
