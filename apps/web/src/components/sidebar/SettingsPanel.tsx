import { useState } from "react";

export function SettingsPanel() {
  const [fps, setFps] = useState("60");
  const [hardwareAcceleration, setHardwareAcceleration] = useState(true);

  return (
    <div className="flex-1 flex flex-col p-3 space-y-4 overflow-y-auto select-none text-xs">
      <div className="space-y-3">
        <div className="space-y-1">
          <label className="text-[10px] font-mono text-slate-400 uppercase">Playback Frame Rate</label>
          <select
            value={fps}
            onChange={(e) => setFps(e.target.value)}
            className="w-full bg-[#161824] border border-[#232738] rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-indigo-500 cursor-pointer"
          >
            <option value="60">60 FPS (Ultra Smooth)</option>
            <option value="30">30 FPS (Standard Video)</option>
            <option value="24">24 FPS (Cinematic Motion)</option>
          </select>
        </div>

        <div className="p-3 rounded-lg bg-[#12141e] border border-[#1d202e] flex items-center justify-between">
          <div>
            <div className="font-semibold text-white">GPU Metal / WebGPU Rendering</div>
            <div className="text-[10px] text-slate-400">Zero dropped frames on live scrub</div>
          </div>
          <input
            type="checkbox"
            checked={hardwareAcceleration}
            onChange={(e) => setHardwareAcceleration(e.target.checked)}
            className="w-4 h-4 accent-indigo-500 rounded cursor-pointer"
          />
        </div>
      </div>
    </div>
  );
}
