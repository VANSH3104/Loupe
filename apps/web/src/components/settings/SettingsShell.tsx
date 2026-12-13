import { useState, useEffect } from "react";
import {
  SlidersHorizontal,
  Cpu,
  Keyboard,
  RefreshCw,
  CheckCircle2,
  Bot,
  Save,
  Check,
  Terminal,
  AlertTriangle,
} from "lucide-react";
import type { UserSettings } from "@/types/models";
import { checkAgentCli, type CliCheckResult } from "@/lib/ai/cli-agent-service";
import { listSupportedCliAdapters } from "@/lib/ai/cli-mcp-adapters";

const SETTINGS_STORAGE_KEY = "studio_user_settings_v1";

const DEFAULT_SETTINGS: UserSettings = {
  modelProvider: "openai",
  aiProvider: "openai",
  executionBackend: "cli",
  cliAgentId: "agy",
  cliCustomCommand: "",
  autonomousAcceptance: false,
  apiKey: "",
  modelName: "gpt-4o",
  customEndpoint: "https://api.openai.com/v1",
  ollamaEndpoint: "http://localhost:11434",
  whisperEndpoint: "http://localhost:8000/v1/audio",
  whisperProvider: "local",
  whisperApiKey: "",
  temperature: 0.2,
  hardwareAcceleration: true,
  autoSaveIntervalSeconds: 30,
  defaultFps: 24,
  defaultAspectRatio: "16:9",
  theme: "obsidian_dark",
};

export function SettingsShell() {
  const [settings, setSettings] = useState<UserSettings>(() => {
    try {
      const saved = localStorage.getItem(SETTINGS_STORAGE_KEY);
      if (saved) return { ...DEFAULT_SETTINGS, ...JSON.parse(saved) };
    } catch (e) {
      console.warn("Failed to load settings from storage", e);
    }
    return DEFAULT_SETTINGS;
  });

  const [activeTab, setActiveTab] = useState<"ai" | "performance" | "shortcuts">("ai");
  const [cliCheck, setCliCheck] = useState<CliCheckResult | null>(null);
  const [isCheckingCli, setIsCheckingCli] = useState(false);
  const [isSaved, setIsSaved] = useState(false);

  const selectedCliId = settings.cliAgentId || "agy";

  const handleCheckCliStatus = async (agentId = selectedCliId, customCmd = settings.cliCustomCommand) => {
    setIsCheckingCli(true);
    try {
      const res = await checkAgentCli(agentId, customCmd);
      setCliCheck(res);
    } finally {
      setIsCheckingCli(false);
    }
  };

  useEffect(() => {
    void handleCheckCliStatus(selectedCliId, settings.cliCustomCommand);
  }, [selectedCliId]);

  const handleSaveSettings = () => {
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
      setIsSaved(true);
      window.dispatchEvent(new Event("storage"));
      setTimeout(() => setIsSaved(false), 2200);
    } catch (err) {
      console.error("Save settings error", err);
    }
  };

  const shortcuts = [
    { key: "Space", action: "Toggle Playback (Play / Pause)" },
    { key: "J / K / L", action: "Shuttle Playback (Reverse / Stop / Forward 2x)" },
    { key: "S or B", action: "Razor Blade Tool (Split at Playhead)" },
    { key: "+ Region", action: "Add Scoped Adjustment Region at Playhead" },
    { key: "⌘D / Ctrl+D", action: "Duplicate Clip or Region" },
    { key: "⌘Z / Ctrl+Z", action: "Undo Last Operation" },
    { key: "⌘⇧Z / Ctrl+Y", action: "Redo Operation" },
    { key: "Shift+Backspace", action: "Ripple Delete Selected Clip" },
    { key: "Backspace / Delete", action: "Delete Selected Clip" },
    { key: "⌘E / Ctrl+E", action: "Open Lossless Multitrack Export Dialog" },
  ];

  return (
    <div className="flex-1 flex flex-col bg-[#090a0f] text-[#f2f2f4] overflow-y-auto p-6 md:p-8 select-none font-sans">
      <div className="max-w-4xl mx-auto w-full space-y-6">
        {/* Top Header */}
        <div className="border-b border-[#1b1f2e] pb-4 flex items-center justify-between">
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-white flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-indigo-400" />
              <span>Studio Preferences</span>
            </h1>
            <p className="text-xs text-slate-400 mt-0.5">
              Configure connected AI models, API keys, speech transcription, and engine pipeline.
            </p>
          </div>

          <button
            onClick={handleSaveSettings}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-xs shadow-xs transition cursor-pointer active:scale-95"
          >
            {isSaved ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-300" />
                <span>Saved</span>
              </>
            ) : (
              <>
                <Save className="w-3.5 h-3.5" />
                <span>Save Changes</span>
              </>
            )}
          </button>
        </div>

        {/* Tab Navigation - Pro Segmented Control */}
        <div className="flex items-center gap-1.5 border-b border-[#1b1f2e] pb-2">
          <button
            onClick={() => setActiveTab("ai")}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition cursor-pointer ${
              activeTab === "ai"
                ? "bg-[#181a28] text-white border border-[#262c3e] shadow-xs"
                : "text-slate-400 hover:text-white hover:bg-white/[0.03]"
            }`}
          >
            <Bot className="w-3.5 h-3.5 text-indigo-400" />
            <span>AI Model & Copilot</span>
          </button>

          <button
            onClick={() => setActiveTab("performance")}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition cursor-pointer ${
              activeTab === "performance"
                ? "bg-[#181a28] text-white border border-[#262c3e] shadow-xs"
                : "text-slate-400 hover:text-white hover:bg-white/[0.03]"
            }`}
          >
            <Cpu className="w-3.5 h-3.5 text-slate-400" />
            <span>GPU & Engine</span>
          </button>

          <button
            onClick={() => setActiveTab("shortcuts")}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition cursor-pointer ${
              activeTab === "shortcuts"
                ? "bg-[#181a28] text-white border border-[#262c3e] shadow-xs"
                : "text-slate-400 hover:text-white hover:bg-white/[0.03]"
            }`}
          >
            <Keyboard className="w-3.5 h-3.5 text-slate-400" />
            <span>Keyboard Shortcuts</span>
          </button>
        </div>

        {/* AI SETUP TAB */}
        {activeTab === "ai" && (
          <div className="space-y-4">
            {/* 1. Terminal-Native Agent CLI Selection */}
            <div className="p-4 rounded-lg bg-[#0e1017] border border-[#1b1f2e] space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-semibold text-xs text-slate-200 flex items-center gap-1.5">
                    <Terminal className="w-3.5 h-3.5 text-indigo-400" />
                    <span>Agent CLI Runtime</span>
                  </h3>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Select which coding agent CLI runs inside each project&apos;s `.loupe/` directory.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCheckCliStatus(selectedCliId, settings.cliCustomCommand)}
                  disabled={isCheckingCli}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-[#141622] hover:bg-[#1a1d2e] border border-[#22273a] text-xs font-medium text-slate-200 transition cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3 h-3 text-indigo-400 ${isCheckingCli ? "animate-spin" : ""}`} />
                  <span>{isCheckingCli ? "Checking..." : "Check CLI"}</span>
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-1">
                {listSupportedCliAdapters().map((adapter) => {
                  const isSelected = selectedCliId === adapter.id;
                  return (
                    <button
                      key={adapter.id}
                      type="button"
                      onClick={() => {
                        setSettings((s) => ({
                          ...s,
                          executionBackend: "cli",
                          cliAgentId: adapter.id,
                        }));
                      }}
                      className={`p-2.5 rounded-md border text-left transition flex flex-col justify-between cursor-pointer ${
                        isSelected
                          ? "bg-[#181a28] border-indigo-500/70 text-white shadow-xs"
                          : "bg-[#11131c] border-[#1c202e] hover:border-[#2b3148] text-slate-300"
                      }`}
                    >
                      <span className="font-semibold text-xs truncate">{adapter.displayName}</span>
                      <span className="text-[9.5px] text-slate-400 font-mono truncate mt-0.5">
                        {adapter.binaryName || "custom binary"}
                      </span>
                    </button>
                  );
                })}
              </div>

              {selectedCliId === "custom" && (
                <div className="space-y-1.5 pt-1">
                  <label className="text-[10px] font-mono uppercase text-slate-400 tracking-wider">
                    Custom CLI Command
                  </label>
                  <input
                    type="text"
                    value={settings.cliCustomCommand || ""}
                    placeholder="e.g. codex --approval-mode full-auto"
                    onChange={(e) =>
                      setSettings((s) => ({ ...s, cliCustomCommand: e.target.value, executionBackend: "cli" }))
                    }
                    className="w-full bg-[#12141e] border border-[#1e2336] focus:border-indigo-500 rounded px-3 py-1.5 text-xs text-white font-mono focus:outline-none transition"
                  />
                </div>
              )}

              {cliCheck && (
                <div
                  className={`p-2.5 rounded border text-xs space-y-1 font-mono ${
                    cliCheck.installed
                      ? "bg-emerald-950/30 border-emerald-500/30 text-emerald-300"
                      : "bg-amber-950/30 border-amber-500/30 text-amber-300"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    {cliCheck.installed ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    )}
                    <span className="truncate">
                      {cliCheck.installed
                        ? `Installed: ${cliCheck.resolvedPath}${cliCheck.version ? ` (${cliCheck.version})` : ""}`
                        : cliCheck.error || `'${cliCheck.binary}' not found`}
                    </span>
                  </div>
                  <div className="text-[10.5px] opacity-85 pl-5">
                    Auth: {cliCheck.authenticated ? "Ready" : "Needs sign-in"} ({cliCheck.authDetail})
                  </div>
                </div>
              )}
            </div>

            {/* 3. Speech-to-Text Transcription Engine (Whisper) */}
            <div className="p-4 rounded-lg bg-[#0e1017] border border-[#1b1f2e] space-y-3">
              <div>
                <h3 className="font-semibold text-xs text-white">
                  Speech-to-Text Engine (Whisper)
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Powers text-based timeline editing, automatic subtitle generation, and pause trimming.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-[10px] font-mono uppercase text-slate-400 tracking-wider">Engine Type</label>
                  <select
                    value={settings.whisperProvider || "local"}
                    onChange={(e) => setSettings((s) => ({ ...s, whisperProvider: e.target.value as any }))}
                    className="w-full bg-[#12141e] border border-[#1e2336] focus:border-indigo-500 rounded px-3 py-1.5 text-xs text-white font-mono focus:outline-none transition cursor-pointer"
                  >
                    <option value="local">Local Whisper C++ (Offline / Zero Cost)</option>
                    <option value="openai">OpenAI Whisper Cloud API</option>
                    <option value="groq">Groq Whisper (Ultra Fast Sub-second)</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-mono uppercase text-slate-400 tracking-wider">
                    {settings.whisperProvider === "local" ? "Local Whisper Service URL" : "Whisper API Key"}
                  </label>
                  <input
                    type={settings.whisperProvider === "local" ? "text" : "password"}
                    value={
                      settings.whisperProvider === "local"
                        ? settings.whisperEndpoint
                        : settings.whisperApiKey || settings.apiKey || ""
                    }
                    onChange={(e) =>
                      setSettings((s) =>
                        settings.whisperProvider === "local"
                          ? { ...s, whisperEndpoint: e.target.value }
                          : { ...s, whisperApiKey: e.target.value }
                      )
                    }
                    placeholder={settings.whisperProvider === "local" ? "http://localhost:8000/v1/audio" : "sk-..."}
                    className="w-full bg-[#12141e] border border-[#1e2336] focus:border-indigo-500 rounded px-3 py-1.5 text-xs text-white font-mono focus:outline-none transition"
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        {/* PERFORMANCE TAB */}
        {activeTab === "performance" && (
          <div className="space-y-4">
            <div className="p-4 rounded-lg bg-[#0e1017] border border-[#1b1f2e] space-y-4">
              <div>
                <h3 className="font-semibold text-xs text-white">GPU Pipeline & Performance</h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Configure hardware decoding acceleration and timeline cache preferences.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-3 rounded bg-[#12141e] border border-[#1e2336] flex items-center justify-between">
                  <div>
                    <span className="font-medium text-xs text-white block">Hardware Acceleration</span>
                    <span className="text-[10px] text-slate-400 font-mono">Use Metal / CUDA for real-time video compositing</span>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.hardwareAcceleration}
                    onChange={(e) => setSettings((s) => ({ ...s, hardwareAcceleration: e.target.checked }))}
                    className="w-4 h-4 accent-indigo-500 cursor-pointer"
                  />
                </div>

                <div className="p-3 rounded bg-[#12141e] border border-[#1e2336] space-y-1">
                  <span className="font-medium text-xs text-white block">Auto-Save Interval</span>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      value={settings.autoSaveIntervalSeconds}
                      onChange={(e) => setSettings((s) => ({ ...s, autoSaveIntervalSeconds: parseInt(e.target.value) || 30 }))}
                      className="w-20 bg-[#0e1017] border border-[#1e2336] rounded px-2 py-1 text-xs text-white font-mono"
                    />
                    <span className="text-[11px] text-slate-400">seconds</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* SHORTCUTS TAB */}
        {activeTab === "shortcuts" && (
          <div className="p-4 rounded-lg bg-[#0e1017] border border-[#1b1f2e] space-y-3">
            <div>
              <h3 className="font-semibold text-xs text-white">Keyboard Shortcuts</h3>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Industry-standard NLE playback and razor edit keybindings.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
              {shortcuts.map((sc, i) => (
                <div
                  key={i}
                  className="p-2.5 rounded bg-[#12141e] border border-[#1e2336] flex items-center justify-between text-xs"
                >
                  <span className="text-slate-300 text-[11px]">{sc.action}</span>
                  <kbd className="px-2 py-0.5 rounded bg-black/50 border border-white/10 text-[10px] font-mono text-slate-300">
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
