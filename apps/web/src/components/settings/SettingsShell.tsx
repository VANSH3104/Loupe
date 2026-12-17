import { useState, useEffect } from "react";
import {
  Keyboard,
  RefreshCw,
  Bot,
  Save,
  Check,
  KeyRound,
  ExternalLink,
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

const STOCK_API_PROVIDERS = [
  {
    key: "pexelsApiKey",
    label: "Pexels",
    hint: "Modern HD/4K video B-roll & photos · 200 req/hr",
    signupUrl: "https://www.pexels.com/api/",
  },
  {
    key: "pixabayApiKey",
    label: "Pixabay",
    hint: "Stock videos, photos & vectors · 100 req/60s",
    signupUrl: "https://pixabay.com/api/docs/",
  },
  {
    key: "coverrApiKey",
    label: "Coverr",
    hint: "Curated HD/4K stock video B-roll · Coverr API",
    signupUrl: "https://coverr.co/api",
  },
  {
    key: "unsplashAccessKey",
    label: "Unsplash",
    hint: "High-res editorial & lifestyle photos · 50 req/hr demo",
    signupUrl: "https://unsplash.com/developers",
  },
  {
    key: "freesoundApiKey",
    label: "Freesound",
    hint: "700k+ SFX, drum loops & BPM audio · non-commercial free tier",
    signupUrl: "https://freesound.org/apiv2/apply/",
  },
  {
    key: "jamendoClientId",
    label: "Jamendo",
    hint: "Full-length independent music · non-commercial free tier",
    signupUrl: "https://developer.jamendo.com/v3.0",
  },
  {
    key: "lotsOfSoundsApiKey",
    label: "Lots of Sounds",
    hint: "Full CC0 SFX, music, lofi & ambient downloads",
    signupUrl: "https://www.lotsofsounds.com/dashboard/api-keys",
  },
  {
    key: "nasaApiKey",
    label: "NASA",
    hint: "Raises NASA library limit from 30/hr to 1,000/hr",
    signupUrl: "https://api.nasa.gov/",
  },
] as const;

const SHORTCUTS = [
  { key: "Space", action: "Play / Pause" },
  { key: "J / K / L", action: "Shuttle Reverse / Stop / Forward" },
  { key: "S / B", action: "Split at Playhead" },
  { key: "⌘D / Ctrl+D", action: "Duplicate Clip" },
  { key: "⌘Z / Ctrl+Z", action: "Undo" },
  { key: "⌘⇧Z / Ctrl+Y", action: "Redo" },
  { key: "Shift+Backspace", action: "Ripple Delete" },
  { key: "Backspace / Delete", action: "Delete Selected" },
  { key: "⌘E / Ctrl+E", action: "Export" },
];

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

  const [activeTab, setActiveTab] = useState<"ai" | "media_apis" | "shortcuts">("ai");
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
      void fetch("http://127.0.0.1:9876/stock-config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ keys: settings.stockMediaKeys || {} }),
      }).catch(() => {});
      setIsSaved(true);
      setTimeout(() => setIsSaved(false), 2000);
    } catch (e) {
      console.warn("Failed to save settings to storage", e);
    }
  };

  const handleOpenExternalUrl = async (url: string) => {
    if (typeof window !== "undefined" && (window as any).__TAURI_INTERNALS__) {
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        await invoke("plugin:opener|open_url", { url });
        return;
      } catch {
        // fall through to window.open
      }
    }
    window.open(url, "_blank", "noopener,noreferrer");
  };

  const navItems = [
    { id: "ai" as const, label: "AI & Transcription", icon: Bot },
    { id: "media_apis" as const, label: "Media & Stock APIs", icon: KeyRound },
    { id: "shortcuts" as const, label: "Shortcuts", icon: Keyboard },
  ];

  return (
    <div className="flex-1 flex flex-col bg-[#0e0f13] text-zinc-100 overflow-y-auto px-6 py-8 select-none font-sans">
      <div className="max-w-4xl mx-auto w-full space-y-6">
        {/* Header */}
        <div className="border-b border-[#24252d] pb-4 flex items-center justify-between gap-4">
          <div>
            <h1 className="text-base font-semibold tracking-tight text-zinc-100">
              Preferences
            </h1>
            <p className="text-xs text-zinc-400 mt-0.5">
              AI runtime, transcription, and stock media credentials.
            </p>
          </div>

          <button
            type="button"
            onClick={handleSaveSettings}
            className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-md bg-zinc-100 hover:bg-white text-[#0e0f13] font-medium text-xs transition-colors cursor-pointer"
          >
            {isSaved ? (
              <>
                <Check className="w-3.5 h-3.5" strokeWidth={2} />
                <span>Saved</span>
              </>
            ) : (
              <>
                <Save className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span>Save</span>
              </>
            )}
          </button>
        </div>

        {/* Two-column preferences layout */}
        <div className="flex flex-col md:flex-row gap-8 items-start">
          <nav className="w-full md:w-48 shrink-0 space-y-0.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`w-full h-8 px-2.5 rounded-lg text-xs font-medium flex items-center gap-2 transition-colors cursor-pointer text-left ${
                    active
                      ? "bg-[#181920] text-zinc-100 border border-[#2a2c38]"
                      : "text-zinc-400 hover:text-zinc-100 hover:bg-[#14151a] border border-transparent"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="flex-1 min-w-0 w-full">
            {activeTab === "ai" && (
              <div className="divide-y divide-[#24252d]">
                {/* Agent CLI Section */}
                <section className="pb-6 space-y-4">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <h2 className="text-sm font-medium text-zinc-100">Agent CLI Runtime</h2>
                      <p className="text-xs text-zinc-400 mt-0.5">
                        Coding agent executed inside each project&apos;s `.loupe/` folder.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCheckCliStatus(selectedCliId, settings.cliCustomCommand)}
                      disabled={isCheckingCli}
                      className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg bg-[#14151a] hover:bg-[#1c1e26] border border-[#24252d] text-xs text-zinc-200 transition-colors cursor-pointer disabled:opacity-50 shrink-0"
                    >
                      <RefreshCw className={`w-3 h-3 ${isCheckingCli ? "animate-spin" : ""}`} strokeWidth={1.5} />
                      <span>{isCheckingCli ? "Checking" : "Verify"}</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {listSupportedCliAdapters().map((adapter) => {
                      const isSelected = selectedCliId === adapter.id;
                      return (
                        <button
                          key={adapter.id}
                          type="button"
                          onClick={() =>
                            setSettings((s) => ({
                              ...s,
                              executionBackend: "cli",
                              cliAgentId: adapter.id,
                            }))
                          }
                          className={`px-3 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                            isSelected
                              ? "bg-[#1c1e26] border-zinc-300 text-zinc-100"
                              : "bg-[#14151a] border-[#24252d] hover:border-[#3a3d4d] text-zinc-300 hover:text-zinc-100"
                          }`}
                        >
                          <div className="text-xs font-medium truncate">{adapter.displayName}</div>
                          <div className="text-[11px] text-zinc-400 font-mono truncate mt-0.5">
                            {adapter.binaryName || "custom"}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {selectedCliId === "custom" && (
                    <div className="space-y-1.5">
                      <label className="text-xs text-zinc-300 block">Custom Command</label>
                      <input
                        type="text"
                        value={settings.cliCustomCommand || ""}
                        placeholder="codex --approval-mode full-auto"
                        onChange={(e) =>
                          setSettings((s) => ({ ...s, cliCustomCommand: e.target.value, executionBackend: "cli" }))
                        }
                        className="w-full bg-[#14151a] border border-[#24252d] focus:border-zinc-400 rounded-lg px-3 py-1.5 text-xs text-zinc-100 font-mono focus:outline-none"
                      />
                    </div>
                  )}

                  {cliCheck && (
                    <div className="flex items-center justify-between text-xs text-zinc-300 pt-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            cliCheck.installed ? "bg-emerald-400" : "bg-amber-400"
                          }`}
                        />
                        <span className="font-mono text-[11px] truncate text-zinc-200">
                          {cliCheck.installed
                            ? `${cliCheck.resolvedPath}${cliCheck.version ? ` (${cliCheck.version})` : ""}`
                            : cliCheck.error || `'${cliCheck.binary}' not found`}
                        </span>
                      </div>
                      <span className="text-[11px] text-zinc-400 shrink-0 ml-3">
                        {cliCheck.authenticated ? "Authenticated" : "Sign-in required"}
                      </span>
                    </div>
                  )}
                </section>

                {/* Whisper Section */}
                <section className="pt-6 space-y-4">
                  <div>
                    <h2 className="text-sm font-medium text-zinc-100">Speech-to-Text (Whisper)</h2>
                    <p className="text-xs text-zinc-400 mt-0.5">
                      Used for automatic subtitle transcription and transcript editing.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-xs text-zinc-300 block">Engine</label>
                      <select
                        value={settings.whisperProvider || "local"}
                        onChange={(e) => setSettings((s) => ({ ...s, whisperProvider: e.target.value as any }))}
                        className="w-full h-8 bg-[#14151a] border border-[#24252d] focus:border-zinc-400 rounded-lg px-2.5 text-xs text-zinc-100 focus:outline-none cursor-pointer"
                      >
                        <option value="local">Local Whisper C++</option>
                        <option value="openai">OpenAI Whisper API</option>
                        <option value="groq">Groq Whisper API</option>
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs text-zinc-300 block">
                        {settings.whisperProvider === "local" ? "Service URL" : "API Key"}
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
                        className="w-full h-8 bg-[#14151a] border border-[#24252d] focus:border-zinc-400 rounded-lg px-2.5 text-xs text-zinc-100 font-mono focus:outline-none"
                      />
                    </div>
                  </div>
                </section>
              </div>
            )}

            {activeTab === "media_apis" && (
              <div className="divide-y divide-[#24252d]">
                <div className="pb-4 flex items-center justify-between gap-4">
                  <div>
                    <h2 className="text-sm font-medium text-zinc-100">Commercial-Safe Filter</h2>
                    <p className="text-xs text-zinc-400 mt-0.5">
                      Hide non-commercial (NC) and no-derivatives (ND) assets in stock search.
                    </p>
                  </div>
                  <Switch
                    checked={settings.commercialOnlyDefault ?? true}
                    onCheckedChange={(checked) =>
                      setSettings((s) => ({ ...s, commercialOnlyDefault: checked }))
                    }
                  />
                </div>

                {STOCK_API_PROVIDERS.map((item) => (
                  <div
                    key={item.key}
                    className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2.5">
                        <span className="text-xs font-medium text-zinc-100">{item.label}</span>
                        <a
                          href={item.signupUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => {
                            e.preventDefault();
                            void handleOpenExternalUrl(item.signupUrl);
                          }}
                          className="inline-flex items-center gap-1 text-[11px] text-zinc-300 hover:text-white underline-offset-2 hover:underline cursor-pointer"
                        >
                          <span>Get API Key</span>
                          <ExternalLink className="w-3 h-3" strokeWidth={1.5} />
                        </a>
                      </div>
                      <p className="text-[11px] text-zinc-400 mt-0.5">{item.hint}</p>
                    </div>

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
                      className="w-full sm:w-64 h-8 bg-[#14151a] border border-[#24252d] focus:border-zinc-400 rounded-lg px-2.5 text-xs text-zinc-100 font-mono placeholder:text-zinc-500 focus:outline-none shrink-0"
                    />
                  </div>
                ))}
              </div>
            )}

            {activeTab === "shortcuts" && (
              <div className="divide-y divide-[#24252d]">
                {SHORTCUTS.map((sc, i) => (
                  <div key={i} className="py-2.5 flex items-center justify-between gap-4">
                    <span className="text-xs text-zinc-200">{sc.action}</span>
                    <kbd className="px-2 py-0.5 rounded bg-[#14151a] border border-[#24252d] text-zinc-200 font-mono text-[11px] shrink-0">
                      {sc.key}
                    </kbd>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
