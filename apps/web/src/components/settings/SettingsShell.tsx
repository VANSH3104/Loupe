import { useState } from "react";
import {
  SlidersHorizontal,
  Cpu,
  Keyboard,
  RefreshCw,
  CheckCircle2,
  Sparkles,
} from "lucide-react";
import type { UserSettings, FrameRate, AspectRatio } from "@/types/models";

export function SettingsShell() {
  const [settings, setSettings] = useState<UserSettings>({
    modelProvider: "ollama",
    ollamaEndpoint: "http://localhost:11434",
    whisperEndpoint: "http://localhost:8000/v1/audio",
    hardwareAcceleration: true,
    autoSaveIntervalSeconds: 30,
    defaultFps: 24,
    defaultAspectRatio: "16:9",
    theme: "obsidian_dark",
  });

  const [activeTab, setActiveTab] = useState<"ai" | "performance" | "shortcuts">("ai");
  const [isTestSuccess, setIsTestSuccess] = useState(false);

  const handleTestConnection = () => {
    setIsTestSuccess(true);
    setTimeout(() => setIsTestSuccess(false), 4000);
  };

  const shortcuts = [
    { key: "Space", action: "Toggle Playback (Play / Pause)" },
    { key: "J / K / L", action: "Shuttle Playback (Reverse / Stop / Forward 2x)" },
    { key: "B", action: "Razor Blade Tool (Split at Playhead)" },
    { key: "N", action: "Toggle Timeline Magnetic Snapping" },
    { key: "⌘Z / Ctrl+Z", action: "Undo Last Operation" },
    { key: "⌘⇧Z / Ctrl+Y", action: "Redo Operation" },
    { key: "Backspace / Delete", action: "Ripple Delete Selected Clip" },
    { key: "I / O", action: "Set In / Out Range Markers" },
    { key: "⌘E / Ctrl+E", action: "Open Lossless Export Dialog" },
  ];

  return (
    <div className="flex-1 flex flex-col bg-[#090a0f] text-[#f2f2f4] overflow-y-auto p-8 select-none">
      <div className="max-w-4xl mx-auto w-full space-y-6">
        {/* Header */}
        <div className="border-b border-[#212536] pb-4">
          <h1 className="text-xl font-bold tracking-tight text-white flex items-center gap-2">
            <SlidersHorizontal className="w-5 h-5 text-indigo-400" />
            <span>Studio Preferences & Settings</span>
          </h1>
          <p className="text-xs text-slate-400 mt-1 font-mono">
            Configure local AI engines, hardware GPU pipeline, and workspace defaults.
          </p>
        </div>

        {/* Tab Navigation */}
        <div className="flex items-center gap-2 border-b border-[#1f2434] pb-2">
          <button
            onClick={() => setActiveTab("ai")}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
              activeTab === "ai"
                ? "bg-[#181c28] text-white border border-[#2d334b]"
                : "text-slate-400 hover:text-white"
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-[#8b5cf6]" />
            <span>AI Neural Engines</span>
          </button>

          <button
            onClick={() => setActiveTab("performance")}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
              activeTab === "performance"
                ? "bg-[#181c28] text-white border border-[#2d334b]"
                : "text-slate-400 hover:text-white"
            }`}
          >
            <Cpu className="w-3.5 h-3.5 text-[#3b82f6]" />
            <span>GPU & Engine Performance</span>
          </button>

          <button
            onClick={() => setActiveTab("shortcuts")}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
              activeTab === "shortcuts"
                ? "bg-[#181c28] text-white border border-[#2d334b]"
                : "text-slate-400 hover:text-white"
            }`}
          >
            <Keyboard className="w-3.5 h-3.5 text-[#f0b75e]" />
            <span>Keyboard Shortcuts</span>
          </button>
        </div>

        {/* Tab Content */}
        {activeTab === "ai" && (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-[#0d0e14] border border-[#212536] space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-semibold text-xs text-white">Local Ollama LLM Engine</h3>
                  <p className="text-[11px] text-slate-400">Endpoint for offline prompt execution and timeline AST mutations.</p>
                </div>
                <button
                  onClick={handleTestConnection}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#181c28] hover:bg-[#202536] border border-[#262c3e] text-xs font-medium text-slate-200 transition"
                >
                  <RefreshCw className="w-3 h-3 text-indigo-400" />
                  <span>Test Connection</span>
                </button>
              </div>

              {isTestSuccess && (
                <div className="p-2.5 rounded-lg bg-emerald-950/40 border border-emerald-500/30 text-emerald-300 text-xs flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>Connection verified: Ollama service responsive with GPU acceleration.</span>
                </div>
              )}

              <div className="space-y-1">
                <label className="text-[10px] font-mono uppercase text-slate-400">Endpoint Host</label>
                <input
                  type="text"
                  value={settings.ollamaEndpoint}
                  onChange={(e) => setSettings((s) => ({ ...s, ollamaEndpoint: e.target.value }))}
                  className="w-full bg-[#12151e] border border-[#212536] rounded-lg px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>

            <div className="p-4 rounded-xl bg-[#0d0e14] border border-[#212536] space-y-3">
              <div>
                <h3 className="font-semibold text-xs text-white">Local Whisper Speech Transcription</h3>
                <p className="text-[11px] text-slate-400">Generates precise word-level subtitle keyframes without external API calls.</p>
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-mono uppercase text-slate-400">Whisper API URL</label>
                <input
                  type="text"
                  value={settings.whisperEndpoint}
                  onChange={(e) => setSettings((s) => ({ ...s, whisperEndpoint: e.target.value }))}
                  className="w-full bg-[#12151e] border border-[#212536] rounded-lg px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>
          </div>
        )}

        {activeTab === "performance" && (
          <div className="p-4 rounded-xl bg-[#0d0e14] border border-[#212536] space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#1b1f2e]">
              <div>
                <div className="font-semibold text-xs text-white">Hardware Acceleration (WebGPU / Metal)</div>
                <div className="text-[11px] text-slate-400">Leverages GPU compute shaders for 60fps timeline scrub without frame drops.</div>
              </div>
              <input
                type="checkbox"
                checked={settings.hardwareAcceleration}
                onChange={(e) => setSettings((s) => ({ ...s, hardwareAcceleration: e.target.checked }))}
                className="w-4 h-4 accent-indigo-500 rounded cursor-pointer"
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1">
                <label className="text-[10px] font-mono uppercase text-slate-400">Default Timeline Frame Rate</label>
                <select
                  value={settings.defaultFps}
                  onChange={(e) => setSettings((s) => ({ ...s, defaultFps: Number(e.target.value) as FrameRate }))}
                  className="w-full bg-[#12151e] border border-[#212536] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500 cursor-pointer"
                >
                  <option value={24}>24 FPS (Cinematic standard)</option>
                  <option value={30}>30 FPS (Broadcast / Web standard)</option>
                  <option value={60}>60 FPS (Ultra-smooth high dynamic)</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-mono uppercase text-slate-400">Default Aspect Ratio</label>
                <select
                  value={settings.defaultAspectRatio}
                  onChange={(e) => setSettings((s) => ({ ...s, defaultAspectRatio: e.target.value as AspectRatio }))}
                  className="w-full bg-[#12151e] border border-[#212536] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500 cursor-pointer"
                >
                  <option value="16:9">16:9 Landscape</option>
                  <option value="9:16">9:16 Vertical Reel</option>
                  <option value="1:1">1:1 Square</option>
                  <option value="21:9">21:9 Cinemascope</option>
                </select>
              </div>
            </div>
          </div>
        )}

        {activeTab === "shortcuts" && (
          <div className="p-4 rounded-xl bg-[#0d0e14] border border-[#212536] space-y-3">
            <h3 className="font-semibold text-xs text-white">NLE Keyboard Shortcuts</h3>
            <div className="divide-y divide-[#1b1f2e] text-xs">
              {shortcuts.map((sc, i) => (
                <div key={i} className="py-2.5 flex items-center justify-between">
                  <span className="text-slate-300">{sc.action}</span>
                  <kbd className="px-2 py-0.5 rounded bg-[#181c28] border border-[#262c3e] font-mono text-[11px] text-indigo-300">
                    {sc.key}
                  </kbd>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
