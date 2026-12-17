import { useState, useEffect } from "react";
import {
  SlidersHorizontal,
  Cpu,
  Keyboard,
  RefreshCw,
  Bot,
  Save,
  Check,
  Terminal,
  KeyRound,
  ShieldCheck,
} from "lucide-react";
import { Switch } from "@/components/ui/switch";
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
  commercialOnlyDefault: true,
  stockMediaKeys: {},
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

  const [activeTab, setActiveTab] = useState<"ai" | "performance" | "shortcuts" | "media_apis">("ai");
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
      window.dispatchEvent(new CustomEvent("loupe-user-settings-updated", { detail: settings }));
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
    <div
      className="flex-1 flex flex-col bg-[#0e0f13] text-zinc-100 overflow-y-auto px-4 py-6 sm:px-8 sm:py-8 select-none font-sans"
      style={{
        backgroundImage:
          "radial-gradient(ellipse 80% 45% at 50% -10%, rgba(255,255,255,0.045), transparent 70%), linear-gradient(to right, rgba(255,255,255,0.02) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.02) 1px, transparent 1px)",
        backgroundSize: "100% 100%, 48px 48px, 48px 48px",
      }}
    >
      <div className="max-w-4xl mx-auto w-full space-y-6">
        {/* Top Header */}
        <div className="border-b border-[#24252d] pb-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-xl font-semibold tracking-tight text-zinc-100 flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-zinc-400" />
              <span>Studio Preferences</span>
            </h1>
            <p className="text-xs text-zinc-400">
              Configure connected AI agents, speech transcription, and rendering engine.
            </p>
          </div>

          <button
            type="button"
            onClick={handleSaveSettings}
            className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg bg-zinc-100 hover:bg-white text-[#0e0f13] font-semibold text-xs transition-colors cursor-pointer self-start sm:self-auto"
          >
            {isSaved ? (
              <>
                <Check className="w-3.5 h-3.5" />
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

        {/* Tab Navigation */}
        <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#14151a] border border-[#24252d]">
          <button
            type="button"
            onClick={() => setActiveTab("ai")}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
              activeTab === "ai"
                ? "bg-[#24252d] text-zinc-100"
                : "text-zinc-400 hover:text-zinc-100"
            }`}
          >
            <Bot className="w-3.5 h-3.5" />
            <span>AI Model &amp; Copilot</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("performance")}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
              activeTab === "performance"
                ? "bg-[#24252d] text-zinc-100"
                : "text-zinc-400 hover:text-zinc-100"
            }`}
          >
            <Cpu className="w-3.5 h-3.5" />
            <span>GPU &amp; Engine</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("shortcuts")}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
              activeTab === "shortcuts"
                ? "bg-[#24252d] text-zinc-100"
                : "text-zinc-400 hover:text-zinc-100"
            }`}
          >
            <Keyboard className="w-3.5 h-3.5" />
            <span>Keyboard Shortcuts</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("media_apis")}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
              activeTab === "media_apis"
                ? "bg-[#24252d] text-zinc-100"
                : "text-zinc-400 hover:text-zinc-100"
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>Media &amp; Stock APIs</span>
          </button>
        </div>

        {/* AI SETUP TAB */}
        {activeTab === "ai" && (
          <div className="space-y-4">
            {/* 1. Terminal-Native Agent CLI Selection */}
            <div className="p-5 rounded-2xl bg-[#14151a] border border-[#24252d] space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-semibold text-sm text-zinc-100 flex items-center gap-2">
                    <Terminal className="w-4 h-4 text-zinc-400" />
                    <span>Agent CLI Runtime</span>
                  </h3>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    Select which coding agent CLI runs inside each project&apos;s `.loupe/` directory.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCheckCliStatus(selectedCliId, settings.cliCustomCommand)}
                  disabled={isCheckingCli}
                  className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg bg-[#1c1e26] hover:bg-[#262934] border border-[#2f323f] text-xs font-medium text-zinc-100 transition-colors cursor-pointer disabled:opacity-50 shrink-0"
                >
                  <RefreshCw className={`w-3 h-3 text-zinc-300 ${isCheckingCli ? "animate-spin" : ""}`} />
                  <span>{isCheckingCli ? "Checking" : "Check CLI"}</span>
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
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
                      className={`p-3 rounded-xl border text-left transition-colors flex flex-col justify-between cursor-pointer ${
                        isSelected
                          ? "bg-[#1e2028] border-zinc-200 text-zinc-100"
                          : "bg-[#0e0f13] border-[#24252d] hover:border-[#343642] text-zinc-300"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="font-medium text-xs truncate">{adapter.displayName}</span>
                        {isSelected && (
                          <span className="w-1.5 h-1.5 rounded-full bg-zinc-100 shrink-0" />
                        )}
                      </div>
                      <span className="text-[10.5px] text-zinc-500 font-mono truncate mt-1">
                        {adapter.binaryName || "custom binary"}
                      </span>
                    </button>
                  );
                })}
              </div>

              {selectedCliId === "custom" && (
                <div className="space-y-1.5 pt-1">
                  <label className="text-xs font-medium text-zinc-300 block">
                    Custom CLI Command
                  </label>
                  <input
                    type="text"
                    value={settings.cliCustomCommand || ""}
                    placeholder="e.g. codex --approval-mode full-auto"
                    onChange={(e) =>
                      setSettings((s) => ({ ...s, cliCustomCommand: e.target.value, executionBackend: "cli" }))
                    }
                    className="w-full bg-[#0e0f13] border border-[#24252d] focus:border-zinc-400 rounded-lg px-3 py-2 text-xs text-zinc-100 font-mono focus:outline-none transition-colors"
                  />
                </div>
              )}

              {cliCheck && (
                <div className="p-3 rounded-xl bg-[#0e0f13] border border-[#24252d] text-xs space-y-1">
                  <div className="flex items-center gap-2 text-zinc-200">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        cliCheck.installed ? "bg-emerald-400" : "bg-amber-400"
                      }`}
                    />
                    <span className="font-mono text-[11px] truncate">
                      {cliCheck.installed
                        ? `Installed: ${cliCheck.resolvedPath}${cliCheck.version ? ` (${cliCheck.version})` : ""}`
                        : cliCheck.error || `'${cliCheck.binary}' not found`}
                    </span>
                  </div>
                  <div className="text-[11px] text-zinc-400 pl-4">
                    Auth: {cliCheck.authenticated ? "Ready" : "Needs sign-in"} ({cliCheck.authDetail})
                  </div>
                </div>
              )}
            </div>

            {/* 2. Speech-to-Text Transcription Engine (Whisper) */}
            <div className="p-5 rounded-2xl bg-[#14151a] border border-[#24252d] space-y-4">
              <div>
                <h3 className="font-semibold text-sm text-zinc-100">
                  Speech-to-Text Engine (Whisper)
                </h3>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Powers text-based timeline editing, automatic subtitle generation, and pause trimming.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-zinc-300 block">Engine Type</label>
                  <select
                    value={settings.whisperProvider || "local"}
                    onChange={(e) => setSettings((s) => ({ ...s, whisperProvider: e.target.value as any }))}
                    className="w-full bg-[#0e0f13] border border-[#24252d] focus:border-zinc-400 rounded-lg px-3 py-2 text-xs text-zinc-100 focus:outline-none transition-colors cursor-pointer"
                  >
                    <option value="local">Local Whisper C++ (Offline / Zero Cost)</option>
                    <option value="openai">OpenAI Whisper Cloud API</option>
                    <option value="groq">Groq Whisper (Ultra Fast Sub-second)</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-zinc-300 block">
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
                    className="w-full bg-[#0e0f13] border border-[#24252d] focus:border-zinc-400 rounded-lg px-3 py-2 text-xs text-zinc-100 font-mono focus:outline-none transition-colors"
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        {/* PERFORMANCE TAB */}
        {activeTab === "performance" && (
          <div className="space-y-4">
            <div className="p-5 rounded-2xl bg-[#14151a] border border-[#24252d] space-y-4">
              <div>
                <h3 className="font-semibold text-sm text-zinc-100">GPU Pipeline &amp; Performance</h3>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Configure hardware decoding acceleration and timeline cache preferences.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-3.5 rounded-xl bg-[#0e0f13] border border-[#24252d] flex items-center justify-between gap-3">
                  <div>
                    <span className="font-medium text-xs text-zinc-100 block">Hardware Acceleration</span>
                    <span className="text-[11px] text-zinc-400">Use Metal / CUDA for real-time video compositing</span>
                  </div>
                  <Switch
                    checked={settings.hardwareAcceleration}
                    onCheckedChange={(checked) =>
                      setSettings((s) => ({ ...s, hardwareAcceleration: checked }))
                    }
                  />
                </div>

                <div className="p-3.5 rounded-xl bg-[#0e0f13] border border-[#24252d] space-y-1.5">
                  <span className="font-medium text-xs text-zinc-100 block">Auto-Save Interval</span>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      value={settings.autoSaveIntervalSeconds}
                      onChange={(e) => setSettings((s) => ({ ...s, autoSaveIntervalSeconds: parseInt(e.target.value) || 30 }))}
                      className="w-20 bg-[#14151a] border border-[#24252d] rounded-lg px-2.5 py-1.5 text-xs text-zinc-100 font-mono tabular-nums focus:outline-none focus:border-zinc-400"
                    />
                    <span className="text-xs text-zinc-400">seconds</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* MEDIA & STOCK APIS TAB */}
        {activeTab === "media_apis" && (
          <div className="p-5 rounded-2xl bg-[#14151a] border border-[#24252d] space-y-5">
            <div>
              <h3 className="font-semibold text-sm text-zinc-100 flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-zinc-400" />
                <span>Stock Media &amp; Audio API Keys</span>
              </h3>
              <p className="text-xs text-zinc-400 mt-0.5">
                Keyless sources (NASA, Wikimedia Commons, Openverse, Incompetech, Lots of Sounds) work out of the box. Add optional free keys below to unlock modern lifestyle B-roll and full audio catalogs.
              </p>
            </div>

            <div className="p-3.5 rounded-xl bg-[#0e0f13] border border-[#24252d] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="w-4 h-4 text-teal-400 shrink-0" />
                <div>
                  <span className="font-medium text-xs text-zinc-100 block">
                    Commercial-Safe Filter (Hide NC / ND)
                  </span>
                  <span className="text-[11px] text-zinc-400">
                    Automatically excludes non-commercial and no-derivatives licenses from search results
                  </span>
                </div>
              </div>
              <Switch
                checked={settings.commercialOnlyDefault ?? true}
                onCheckedChange={(checked) =>
                  setSettings((s) => ({ ...s, commercialOnlyDefault: checked }))
                }
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {(
                [
                  {
                    key: "pexelsApiKey",
                    label: "Pexels API Key",
                    hint: "Modern HD/4K lifestyle & business video B-roll + photos (200 req/hr)",
                  },
                  {
                    key: "pixabayApiKey",
                    label: "Pixabay API Key",
                    hint: "Stock videos, photos, and vectors (100 req/60s)",
                  },
                  {
                    key: "freesoundApiKey",
                    label: "Freesound API Key",
                    hint: "700k+ SFX, drum loops, and BPM-tagged audio (non-commercial free tier)",
                  },
                  {
                    key: "jamendoClientId",
                    label: "Jamendo Client ID",
                    hint: "Full-length independent music & soundtracks (non-commercial free tier)",
                  },
                  {
                    key: "lotsOfSoundsApiKey",
                    label: "Lots of Sounds API Key",
                    hint: "Full CC0 SFX, music, lofi, and ambient downloads",
                  },
                  {
                    key: "nasaApiKey",
                    label: "NASA API Key",
                    hint: "Raises NASA library limit from 30/hr to 1,000/hr",
                  },
                ] as const
              ).map((item) => (
                <div key={item.key} className="space-y-1.5">
                  <label className="text-[10px] font-mono text-zinc-400 uppercase block">
                    {item.label}
                  </label>
                  <input
                    type="password"
                    value={settings.stockMediaKeys?.[item.key] ?? ""}
                    onChange={(e) =>
                      setSettings((s) => ({
                        ...s,
                        stockMediaKeys: {
                          ...s.stockMediaKeys,
                          [item.key]: e.target.value,
                        },
                      }))
                    }
                    placeholder="Optional"
                    className="w-full bg-[#0e0f13] border border-[#24252d] rounded-lg px-3 py-2 text-xs text-zinc-100 font-mono placeholder:text-zinc-600 focus:outline-none focus:border-zinc-400"
                  />
                  <p className="text-[11px] text-zinc-500">{item.hint}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* SHORTCUTS TAB */}
        {activeTab === "shortcuts" && (
          <div className="p-5 rounded-2xl bg-[#14151a] border border-[#24252d] space-y-4">
            <div>
              <h3 className="font-semibold text-sm text-zinc-100">Keyboard Shortcuts</h3>
              <p className="text-xs text-zinc-400 mt-0.5">
                Standard NLE playback and razor edit keybindings.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {shortcuts.map((sc, i) => (
                <div
                  key={i}
                  className="p-3 rounded-xl bg-[#0e0f13] border border-[#24252d] flex items-center justify-between gap-2 text-xs"
                >
                  <span className="text-zinc-300 text-xs">{sc.action}</span>
                  <kbd className="px-2 py-0.5 rounded-md bg-[#1c1e26] border border-[#2c2e3a] text-[10.5px] font-mono text-zinc-200 shrink-0">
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
