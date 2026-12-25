import { useState, useEffect } from "react";
import {
  Keyboard,
  RefreshCw,
  Bot,
  Save,
  Check,
  KeyRound,
  ExternalLink,
  SlidersHorizontal,
  Mic,
  Download,
  Volume2,
  Square,
  Plus,
  Trash2,
  Eye,
  EyeOff,
} from "lucide-react";
import {
  getCustomStockProviders,
  saveCustomStockProviders,
  type CustomStockProvider,
  type StockMediaCategory,
} from "@/lib/stock-media";
import {
  getCustomTtsConfig,
  saveCustomTtsConfig,
  type CustomTtsConfig,
} from "@/lib/tts-engine";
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

const APPEARANCE_STORAGE_KEY = "loupe_appearance_v1";


interface AppearancePrefs {
  theme: "dark" | "light";
  accent: string;
  playhead: string;
}

const DEFAULT_APPEARANCE: AppearancePrefs = {
  theme: "dark",
  accent: "#38bdf8",
  playhead: "#ffffff",
};

const TRANSCRIBER_MODELS = [
  {
    id: "tiny-en",
    name: "Tiny (English)",
    desc: "Fastest draft. Rough on names and punctuation.",
    bars: 2,
    sizeMb: 78,
  },
  {
    id: "tiny",
    name: "Tiny (Multilingual)",
    desc: "Fastest draft, any language.",
    bars: 2,
    sizeMb: 78,
  },
  {
    id: "base-en",
    name: "Base (English)",
    desc: "The sweet spot: solid captions at ~10x realtime.",
    bars: 3,
    sizeMb: 148,
  },
  {
    id: "base",
    name: "Base (Multilingual)",
    desc: "Solid captions, any language.",
    bars: 3,
    sizeMb: 148,
  },
  {
    id: "small-en",
    name: "Small (English)",
    desc: "Noticeably better wording; a few times slower.",
    bars: 5,
    sizeMb: 488,
  },
  {
    id: "small",
    name: "Small (Multilingual)",
    desc: "Best quality offered, any language.",
    bars: 5,
    sizeMb: 488,
  },
  {
    id: "parakeet-25",
    name: "Fast, 25 languages",
    desc: "Quick captions with punctuation and every word timed, in 25 languages.",
    bars: 5,
    sizeMb: 671,
  },
] as const;

const SPEECH_VOICE_MODELS = [
  {
    id: "studio",
    name: "Studio voice",
    desc: "Closest to a studio voice, in a stock voice or your own recording.",
    bars: 5,
    sizeMb: 1124,
  },
  {
    id: "many",
    name: "Many voices",
    desc: "Dozens of voices in English, Spanish, Hindi, Italian and Portuguese.",
    bars: 4,
    sizeMb: 366,
  },
  {
    id: "quick",
    name: "Quick voice",
    desc: "Any voice from a few seconds of it, in several languages.",
    bars: 5,
    sizeMb: 165,
  },
] as const;

const SHORTCUTS = [
  { key: "Space", action: "Play / Pause" },
  { key: "J / L", action: "Jump Back 1s / Forward 1s (Shift: 0.5s)" },
  { key: "← / →", action: "Step 1 Frame Back / Forward" },
  { key: "↑ / ↓", action: "Jump to Previous / Next Cut" },
  { key: "Home / End", action: "Jump to Start / End" },
  { key: "S", action: "Toggle Timeline Snapping" },
  { key: "⌘B / C / K", action: "Split Clip at Playhead" },
  { key: "Q / W", action: "Trim Left / Right to Playhead" },
  { key: "G", action: "Close Gaps on Selected Track" },
  { key: "M", action: "Mute / Unmute Selected Clip" },
  { key: "⌘+ / ⌘-", action: "Zoom Timeline In / Out (Centered)" },
  { key: "⌘0 / ⇧Z", action: "Reset Zoom / Fit Timeline to View" },
  { key: "⌘D / Ctrl+D", action: "Duplicate Selected Clip" },
  { key: "⌘Z / ⌘⇧Z", action: "Undo / Redo" },
  { key: "Shift+Del", action: "Ripple Delete Selected" },
  { key: "Del / Backspace", action: "Delete Selected" },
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

  const [activeTab, setActiveTab] = useState<
    "general" | "shortcuts" | "ai" | "speech" | "media_apis"
  >("general");
  const appearance = DEFAULT_APPEARANCE;

  useEffect(() => {
    try {
      localStorage.removeItem(APPEARANCE_STORAGE_KEY);
      document.documentElement.classList.remove("light");
      document.documentElement.style.setProperty("--loupe-accent", DEFAULT_APPEARANCE.accent);
      document.documentElement.style.setProperty("--loupe-playhead", DEFAULT_APPEARANCE.playhead);
    } catch {
      // ignore
    }
  }, []);

  const [selectedTranscriberId, setSelectedTranscriberId] = useState<string>(() => {
    try {
      return localStorage.getItem("loupe_transcriber_model") || "base-en";
    } catch {
      return "base-en";
    }
  });
  const [installedTranscribers, setInstalledTranscribers] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem("loupe_installed_transcribers");
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [selectedSpeechModelId, setSelectedSpeechModelId] = useState<string>(() => {
    try {
      return localStorage.getItem("loupe_speech_model") || "quick";
    } catch {
      return "quick";
    }
  });
  const [installedSpeechModels, setInstalledSpeechModels] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem("loupe_installed_speech");
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [ttsText, setTtsText] = useState("Welcome to Loupe Studio. Your voiceover is ready.");
  const [ttsRate, setTtsRate] = useState(1.0);
  const [ttsVoiceName, setTtsVoiceName] = useState("");
  const [systemVoices, setSystemVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [customTts, setCustomTts] = useState<CustomTtsConfig>(() => getCustomTtsConfig());
  const [newVoiceLabel, setNewVoiceLabel] = useState("");
  const [newVoiceId, setNewVoiceId] = useState("");
  const [showTtsSecret, setShowTtsSecret] = useState(false);
  const [customStockProviders, setCustomStockProviders] = useState<CustomStockProvider[]>(() =>
    getCustomStockProviders()
  );
  const [newStockName, setNewStockName] = useState("");
  const [newStockUrl, setNewStockUrl] = useState("");
  const [newStockKey, setNewStockKey] = useState("");
  const [newStockCategory, setNewStockCategory] = useState<StockMediaCategory>("video");

  const updateCustomTts = (patch: Partial<CustomTtsConfig>) => {
    setCustomTts((prev) => {
      const next = { ...prev, ...patch };
      saveCustomTtsConfig(next);
      return next;
    });
  };

  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const loadVoices = () => {
      const voices = window.speechSynthesis.getVoices();
      setSystemVoices(voices);
      if (!ttsVoiceName && voices.length > 0) {
        const preferred = voices.find((v) => v.lang.startsWith("en")) ?? voices[0];
        setTtsVoiceName(preferred.name);
      }
    };
    loadVoices();
    window.speechSynthesis.addEventListener("voiceschanged", loadVoices);
    return () => window.speechSynthesis.removeEventListener("voiceschanged", loadVoices);
  }, [ttsVoiceName]);

  const handleToggleInstallTranscriber = (id: string) => {
    setInstalledTranscribers((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      try {
        localStorage.setItem("loupe_installed_transcribers", JSON.stringify(next));
      } catch {}
      return next;
    });
    setSelectedTranscriberId(id);
    try {
      localStorage.setItem("loupe_transcriber_model", id);
    } catch {}
  };

  const handleToggleInstallSpeech = (id: string) => {
    setInstalledSpeechModels((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      try {
        localStorage.setItem("loupe_installed_speech", JSON.stringify(next));
      } catch {}
      return next;
    });
    setSelectedSpeechModelId(id);
    try {
      localStorage.setItem("loupe_speech_model", id);
    } catch {}
  };

  const handleSpeakTts = () => {
    if (typeof window === "undefined" || !("speechSynthesis" in window) || !ttsText.trim()) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(ttsText.trim());
    utter.rate = ttsRate;
    const chosen = systemVoices.find((v) => v.name === ttsVoiceName);
    if (chosen) utter.voice = chosen;
    utter.onstart = () => setIsSpeaking(true);
    utter.onend = () => setIsSpeaking(false);
    utter.onerror = () => setIsSpeaking(false);
    window.speechSynthesis.speak(utter);
  };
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
    { id: "general" as const, label: "General", icon: SlidersHorizontal },
    { id: "ai" as const, label: "AI & Transcription", icon: Bot },
    { id: "shortcuts" as const, label: "Shortcuts", icon: Keyboard },
    { id: "speech" as const, label: "Speech & Voiceover", icon: Mic },
    { id: "media_apis" as const, label: "Media & Stock APIs", icon: KeyRound },
  ];

  return (
    <div className="flex-1 flex flex-col bg-[#111217] text-zinc-100 overflow-y-auto px-6 py-8 select-none font-sans">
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
            {activeTab === "general" && (
              <div className="divide-y divide-[#24252d]">
                <div className="py-3 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-xs font-medium text-zinc-100">Draw on the GPU</div>
                    <div className="text-[11px] text-zinc-400">
                      Use WebGL2 / native hardware acceleration for preview and export.
                    </div>
                  </div>
                  <Switch
                    checked={Boolean(settings.hardwareAcceleration)}
                    onCheckedChange={(checked) =>
                      setSettings((s) => ({ ...s, hardwareAcceleration: checked }))
                    }
                  />
                </div>
                <div className="py-3 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-xs font-medium text-zinc-100">Default Frame Rate</div>
                    <div className="text-[11px] text-zinc-400">
                      Timeline playback and export cadence.
                    </div>
                  </div>
                  <select
                    value={settings.defaultFps ?? 24}
                    onChange={(e) => {
                      const fps = Number(e.target.value);
                      setSettings((s) => ({ ...s, defaultFps: fps === 30 || fps === 60 ? fps : 24 }));
                    }}
                    className="h-8 px-2.5 rounded-lg bg-[#14151a] border border-[#24252d] text-xs text-zinc-100 focus:outline-none"
                  >
                    <option value={24}>24 fps</option>
                    <option value={30}>30 fps</option>
                    <option value={60}>60 fps</option>
                  </select>
                </div>
                <div className="py-3 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-xs font-medium text-zinc-100">Default Aspect Ratio</div>
                    <div className="text-[11px] text-zinc-400">
                      Initial frame geometry for new projects.
                    </div>
                  </div>
                  <select
                    value={settings.defaultAspectRatio ?? "16:9"}
                    onChange={(e) =>
                      setSettings((s) => ({ ...s, defaultAspectRatio: e.target.value as any }))
                    }
                    className="h-8 px-2.5 rounded-lg bg-[#14151a] border border-[#24252d] text-xs text-zinc-100 focus:outline-none"
                  >
                    <option value="16:9">16:9 (Landscape)</option>
                    <option value="9:16">9:16 (Vertical)</option>
                    <option value="1:1">1:1 (Square)</option>
                  </select>
                </div>
              </div>
            )}

            {activeTab === "speech" && (
              <div className="space-y-5">
                <div>
                  <h2 className="text-sm font-medium text-zinc-100">Voices</h2>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    Local voice synthesis models and instant text-to-speech preview.
                  </p>
                </div>

                <div className="space-y-2">
                  {SPEECH_VOICE_MODELS.map((m) => {
                    const selected = selectedSpeechModelId === m.id;
                    const installed = installedSpeechModels.includes(m.id);
                    return (
                      <div
                        key={m.id}
                        onClick={() => {
                          setSelectedSpeechModelId(m.id);
                          try {
                            localStorage.setItem("loupe_speech_model", m.id);
                          } catch {}
                        }}
                        className={`px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-4 transition-colors cursor-pointer ${
                          selected
                            ? "bg-[#1b1c24] border-[#3a3c4a]"
                            : "bg-[#17181f] border-[#262732] hover:border-[#343642]"
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span
                            className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                              selected ? "border-zinc-200" : "border-zinc-600"
                            }`}
                          >
                            {selected && (
                              <span
                                className="w-2 h-2 rounded-full"
                                style={{ backgroundColor: appearance.accent }}
                              />
                            )}
                          </span>
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-zinc-100 truncate">
                              {m.name}
                            </div>
                            <div className="text-[11px] text-zinc-400 truncate mt-0.5">
                              {m.desc}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-3 shrink-0">
                          <div className="flex items-center gap-0.5" title="Voice fidelity">
                            {[1, 2, 3, 4, 5].map((b) => (
                              <span
                                key={b}
                                className="w-1 h-2.5 rounded-[1px]"
                                style={{
                                  backgroundColor:
                                    b <= m.bars ? appearance.accent : "#2c2e3a",
                                }}
                              />
                            ))}
                          </div>
                          <span className="text-[11px] font-mono text-zinc-400 w-14 text-right tabular-nums">
                            {m.sizeMb} MB
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleToggleInstallSpeech(m.id);
                            }}
                            className={`h-7 px-2.5 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                              installed
                                ? "bg-[#22242e] border-[#3a3c4a] text-zinc-100"
                                : "bg-[#1b1c24] border-[#2e303c] text-zinc-200 hover:bg-[#242632]"
                            }`}
                          >
                            {installed ? (
                              <>
                                <Check className="w-3 h-3" />
                                <span>Installed</span>
                              </>
                            ) : (
                              <>
                                <Download className="w-3 h-3" />
                                <span>Download</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Working Text-to-Speech Synthesizer */}
                <div className="p-4 rounded-xl bg-[#17181f] border border-[#262732] space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-zinc-100">
                      Text-to-Speech Generator
                    </span>
                    <span className="text-[10.5px] font-mono text-zinc-400">
                      {systemVoices.length} OS voice{systemVoices.length === 1 ? "" : "s"} ready
                    </span>
                  </div>
                  <textarea
                    rows={2}
                    value={ttsText}
                    onChange={(e) => setTtsText(e.target.value)}
                    placeholder="Enter script to synthesize speech..."
                    className="w-full rounded-lg bg-[#111217] border border-[#262732] px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-zinc-400 resize-none"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2 flex-1 min-w-[180px]">
                      <select
                        value={ttsVoiceName}
                        onChange={(e) => setTtsVoiceName(e.target.value)}
                        className="h-8 flex-1 min-w-0 rounded-lg bg-[#111217] border border-[#262732] px-2.5 text-xs text-zinc-100 focus:outline-none"
                      >
                        {systemVoices.length === 0 ? (
                          <option value="">Default System Voice</option>
                        ) : (
                          systemVoices.map((v) => (
                            <option key={v.name} value={v.name}>
                              {v.name} ({v.lang})
                            </option>
                          ))
                        )}
                      </select>
                      <select
                        value={ttsRate}
                        onChange={(e) => setTtsRate(Number(e.target.value))}
                        className="h-8 rounded-lg bg-[#111217] border border-[#262732] px-2 text-xs font-mono text-zinc-100 focus:outline-none"
                      >
                        <option value={0.85}>0.85x</option>
                        <option value={1}>1.0x</option>
                        <option value={1.15}>1.15x</option>
                        <option value={1.3}>1.3x</option>
                      </select>
                    </div>
                    <div className="flex items-center gap-2">
                      {isSpeaking && (
                        <button
                          type="button"
                          onClick={() => {
                            window.speechSynthesis?.cancel();
                            setIsSpeaking(false);
                          }}
                          className="h-8 px-3 rounded-lg bg-[#1b1c24] border border-[#2e303c] text-xs font-medium text-zinc-200 hover:bg-[#242632] inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Square className="w-3 h-3" />
                          <span>Stop</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleSpeakTts}
                        className="h-8 px-3.5 rounded-lg bg-zinc-100 hover:bg-white text-[#111217] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                        <span>Speak</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Custom TTS Provider & Voices Configuration */}
                <div className="p-4 rounded-xl bg-[#14151c] border border-white/[0.08] space-y-3.5 shadow-sm">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <span className="text-xs font-semibold text-zinc-100 block">
                        TTS Provider &amp; Custom Voices
                      </span>
                      <span className="text-[11px] text-zinc-400">
                        Connect ElevenLabs, OpenAI, or any OpenAI-compatible local server (Kokoro / Piper).
                      </span>
                    </div>
                    <div className="inline-flex p-0.5 rounded-lg bg-[#0d0e13] border border-white/[0.07] shrink-0">
                      {(
                        [
                          { id: "auto", label: "Auto" },
                          { id: "elevenlabs", label: "ElevenLabs" },
                          { id: "openai", label: "OpenAI" },
                          { id: "custom", label: "Custom" },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => updateCustomTts({ provider: opt.id })}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition cursor-pointer ${
                            customTts.provider === opt.id
                              ? "bg-[#242632] text-zinc-100 shadow-xs"
                              : "text-zinc-400 hover:text-zinc-200"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {customTts.provider === "elevenlabs" && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                      <div className="space-y-1">
                        <label className="text-[10px] uppercase tracking-wider font-medium text-zinc-400 block">
                          ElevenLabs API Key
                        </label>
                        <div className="relative">
                          <input
                            type={showTtsSecret ? "text" : "password"}
                            value={customTts.elevenLabsApiKey}
                            onChange={(e) => updateCustomTts({ elevenLabsApiKey: e.target.value })}
                            placeholder="xi-api-key"
                            className="w-full h-8 rounded-lg bg-[#0d0e13] border border-white/[0.08] pl-2.5 pr-8 text-xs font-mono text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-zinc-400"
                          />
                          <button
                            type="button"
                            onClick={() => setShowTtsSecret((p) => !p)}
                            className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200 cursor-pointer"
                            aria-label="Toggle API key visibility"
                          >
                            {showTtsSecret ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] uppercase tracking-wider font-medium text-zinc-400 block">
                          Default Voice ID
                        </label>
                        <input
                          type="text"
                          value={customTts.elevenLabsVoiceId}
                          onChange={(e) => updateCustomTts({ elevenLabsVoiceId: e.target.value })}
                          placeholder="21m00Tcm4TlvDq8ikWAM"
                          className="w-full h-8 rounded-lg bg-[#0d0e13] border border-white/[0.08] px-2.5 text-xs font-mono text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-zinc-400"
                        />
                      </div>
                    </div>
                  )}

                  {customTts.provider === "openai" && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                      <div className="space-y-1">
                        <label className="text-[10px] uppercase tracking-wider font-medium text-zinc-400 block">
                          OpenAI API Key (Optional if set in AI)
                        </label>
                        <div className="relative">
                          <input
                            type={showTtsSecret ? "text" : "password"}
                            value={customTts.openAiTtsKey}
                            onChange={(e) => updateCustomTts({ openAiTtsKey: e.target.value })}
                            placeholder="sk-..."
                            className="w-full h-8 rounded-lg bg-[#0d0e13] border border-white/[0.08] pl-2.5 pr-8 text-xs font-mono text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-zinc-400"
                          />
                          <button
                            type="button"
                            onClick={() => setShowTtsSecret((p) => !p)}
                            className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200 cursor-pointer"
                            aria-label="Toggle API key visibility"
                          >
                            {showTtsSecret ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] uppercase tracking-wider font-medium text-zinc-400 block">
                          Model Quality
                        </label>
                        <select
                          value={customTts.openAiModel}
                          onChange={(e) =>
                            updateCustomTts({ openAiModel: e.target.value as "tts-1" | "tts-1-hd" })
                          }
                          className="w-full h-8 rounded-lg bg-[#0d0e13] border border-white/[0.08] px-2.5 text-xs text-zinc-100 focus:outline-none"
                        >
                          <option value="tts-1">tts-1 (Fast)</option>
                          <option value="tts-1-hd">tts-1-hd (Studio HD)</option>
                        </select>
                      </div>
                    </div>
                  )}

                  {customTts.provider === "custom" && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                      <div className="space-y-1">
                        <label className="text-[10px] uppercase tracking-wider font-medium text-zinc-400 block">
                          Endpoint Base URL
                        </label>
                        <input
                          type="text"
                          value={customTts.customEndpoint}
                          onChange={(e) => updateCustomTts({ customEndpoint: e.target.value })}
                          placeholder="http://127.0.0.1:8880/v1"
                          className="w-full h-8 rounded-lg bg-[#0d0e13] border border-white/[0.08] px-2.5 text-xs font-mono text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-zinc-400"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] uppercase tracking-wider font-medium text-zinc-400 block">
                          Bearer API Key (Optional)
                        </label>
                        <input
                          type={showTtsSecret ? "text" : "password"}
                          value={customTts.customApiKey}
                          onChange={(e) => updateCustomTts({ customApiKey: e.target.value })}
                          placeholder="Optional"
                          className="w-full h-8 rounded-lg bg-[#0d0e13] border border-white/[0.08] px-2.5 text-xs font-mono text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-zinc-400"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] uppercase tracking-wider font-medium text-zinc-400 block">
                          Model ID
                        </label>
                        <input
                          type="text"
                          value={customTts.customModel}
                          onChange={(e) => updateCustomTts({ customModel: e.target.value })}
                          placeholder="kokoro"
                          className="w-full h-8 rounded-lg bg-[#0d0e13] border border-white/[0.08] px-2.5 text-xs font-mono text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-zinc-400"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] uppercase tracking-wider font-medium text-zinc-400 block">
                          Default Voice ID
                        </label>
                        <input
                          type="text"
                          value={customTts.customVoice}
                          onChange={(e) => updateCustomTts({ customVoice: e.target.value })}
                          placeholder="af_heart"
                          className="w-full h-8 rounded-lg bg-[#0d0e13] border border-white/[0.08] px-2.5 text-xs font-mono text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-zinc-400"
                        />
                      </div>
                    </div>
                  )}

                  {/* Add Custom Voice IDs */}
                  <div className="pt-3 border-t border-white/[0.07] space-y-2">
                    <span className="text-[10px] uppercase tracking-wider font-medium text-zinc-400 block">
                      Saved Custom Voices
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={newVoiceLabel}
                        onChange={(e) => setNewVoiceLabel(e.target.value)}
                        placeholder="Voice name (e.g. Hindi Narrator)"
                        className="h-8 flex-1 min-w-[140px] rounded-lg bg-[#0d0e13] border border-white/[0.08] px-2.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
                      />
                      <input
                        type="text"
                        value={newVoiceId}
                        onChange={(e) => setNewVoiceId(e.target.value)}
                        placeholder="Voice ID / Model"
                        className="h-8 flex-1 min-w-[140px] rounded-lg bg-[#0d0e13] border border-white/[0.08] px-2.5 text-xs font-mono text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (!newVoiceLabel.trim() || !newVoiceId.trim()) return;
                          const prov =
                            customTts.provider === "elevenlabs" || customTts.provider === "custom"
                              ? customTts.provider
                              : "openai";
                          updateCustomTts({
                            customVoices: [
                              ...customTts.customVoices,
                              {
                                id: `cv_${Date.now()}`,
                                label: newVoiceLabel.trim(),
                                voiceId: newVoiceId.trim(),
                                provider: prov,
                              },
                            ],
                          });
                          setNewVoiceLabel("");
                          setNewVoiceId("");
                        }}
                        className="h-8 px-3 rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0 transition"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add Voice</span>
                      </button>
                    </div>
                    {customTts.customVoices.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {customTts.customVoices.map((cv) => (
                          <div
                            key={cv.id}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0d0e13] border border-white/[0.08] text-[11px] text-zinc-200"
                          >
                            <span className="font-medium">{cv.label}</span>
                            <span className="text-zinc-500 font-mono text-[10px]">({cv.voiceId})</span>
                            <button
                              type="button"
                              onClick={() =>
                                updateCustomTts({
                                  customVoices: customTts.customVoices.filter((v) => v.id !== cv.id),
                                })
                              }
                              className="text-zinc-500 hover:text-rose-400 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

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

                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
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

                {/* Transcriber Models Section */}
                <section className="py-6 space-y-3">
                  <div>
                    <h2 className="text-sm font-medium text-zinc-100">Models</h2>
                    <p className="text-xs text-zinc-400 mt-0.5">
                      Local speech recognition models for captions and transcript editing.
                    </p>
                  </div>

                  <div className="space-y-2">
                    {TRANSCRIBER_MODELS.map((m) => {
                      const selected = selectedTranscriberId === m.id;
                      const installed = installedTranscribers.includes(m.id);
                      return (
                        <div
                          key={m.id}
                          onClick={() => {
                            setSelectedTranscriberId(m.id);
                            try {
                              localStorage.setItem("loupe_transcriber_model", m.id);
                            } catch {}
                          }}
                          className={`px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-4 transition-colors cursor-pointer ${
                            selected
                              ? "bg-[#1b1c24] border-[#3a3c4a]"
                              : "bg-[#17181f] border-[#262732] hover:border-[#343642]"
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span
                              className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                                selected ? "border-zinc-200" : "border-zinc-600"
                              }`}
                            >
                              {selected && (
                                <span
                                  className="w-2 h-2 rounded-full"
                                  style={{ backgroundColor: appearance.accent }}
                                />
                              )}
                            </span>
                            <div className="min-w-0">
                              <div className="text-xs font-medium text-zinc-100 truncate">
                                {m.name}
                              </div>
                              <div className="text-[11px] text-zinc-400 truncate mt-0.5">
                                {m.desc}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-3 shrink-0">
                            <div className="flex items-center gap-0.5" title="Model quality">
                              {[1, 2, 3, 4, 5].map((b) => (
                                <span
                                  key={b}
                                  className="w-1 h-2.5 rounded-[1px]"
                                  style={{
                                    backgroundColor:
                                      b <= m.bars ? appearance.accent : "#2c2e3a",
                                  }}
                                />
                              ))}
                            </div>
                            <span className="text-[11px] font-mono text-zinc-400 w-14 text-right tabular-nums">
                              {m.sizeMb} MB
                            </span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleToggleInstallTranscriber(m.id);
                              }}
                              className={`h-7 px-2.5 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                                installed
                                  ? "bg-[#22242e] border-[#3a3c4a] text-zinc-100"
                                  : "bg-[#1b1c24] border-[#2e303c] text-zinc-200 hover:bg-[#242632]"
                              }`}
                            >
                              {installed ? (
                                <>
                                  <Check className="w-3 h-3" />
                                  <span>Installed</span>
                                </>
                              ) : (
                                <>
                                  <Download className="w-3 h-3" />
                                  <span>Download</span>
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-zinc-400 pt-1">
                    <span>
                      {installedTranscribers.length} installed ·{" "}
                      {TRANSCRIBER_MODELS.filter((m) => installedTranscribers.includes(m.id)).reduce(
                        (sum, m) => sum + m.sizeMb,
                        0
                      )}{" "}
                      MB on disk
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-zinc-300">
                      <Check className="w-3 h-3" style={{ color: appearance.accent }} />
                      Runs locally
                    </span>
                  </div>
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

                {/* Custom User-Added Stock Media Providers */}
                <div className="py-5 space-y-3">
                  <div>
                    <span className="text-xs font-semibold text-zinc-100 block">
                      Custom Stock Media Providers
                    </span>
                    <span className="text-[11px] text-zinc-400">
                      Add your own JSON search endpoint (?q=...) for video, images, music, or SFX.
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                    <input
                      type="text"
                      value={newStockName}
                      onChange={(e) => setNewStockName(e.target.value)}
                      placeholder="Provider Name"
                      className="h-8 rounded-lg bg-[#14151a] border border-[#24252d] px-2.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
                    />
                    <input
                      type="text"
                      value={newStockUrl}
                      onChange={(e) => setNewStockUrl(e.target.value)}
                      placeholder="https://api.example.com/search"
                      className="sm:col-span-2 h-8 rounded-lg bg-[#14151a] border border-[#24252d] px-2.5 text-xs font-mono text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
                    />
                    <select
                      value={newStockCategory}
                      onChange={(e) => setNewStockCategory(e.target.value as StockMediaCategory)}
                      className="h-8 rounded-lg bg-[#14151a] border border-[#24252d] px-2 text-xs text-zinc-100 focus:outline-none"
                    >
                      <option value="video">Video</option>
                      <option value="images">Images</option>
                      <option value="music">Music</option>
                      <option value="sound_effects">Sound Effects</option>
                    </select>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="password"
                      value={newStockKey}
                      onChange={(e) => setNewStockKey(e.target.value)}
                      placeholder="Optional Bearer API Key"
                      className="h-8 flex-1 rounded-lg bg-[#14151a] border border-[#24252d] px-2.5 text-xs font-mono text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!newStockName.trim() || !newStockUrl.trim()) return;
                        const next: CustomStockProvider[] = [
                          ...customStockProviders,
                          {
                            id: `sp_${Date.now()}`,
                            name: newStockName.trim(),
                            endpointUrl: newStockUrl.trim(),
                            apiKey: newStockKey.trim() || undefined,
                            category: newStockCategory,
                          },
                        ];
                        setCustomStockProviders(next);
                        saveCustomStockProviders(next);
                        setNewStockName("");
                        setNewStockUrl("");
                        setNewStockKey("");
                      }}
                      className="h-8 px-3 rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0 transition"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Provider</span>
                    </button>
                  </div>
                  {customStockProviders.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {customStockProviders.map((cp) => (
                        <div
                          key={cp.id}
                          className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-[#14151a] border border-[#24252d] text-[11px] text-zinc-200"
                        >
                          <span className="font-medium">{cp.name}</span>
                          <span className="text-zinc-500 font-mono text-[10px]">{cp.category}</span>
                          <button
                            type="button"
                            onClick={() => {
                              const next = customStockProviders.filter((p) => p.id !== cp.id);
                              setCustomStockProviders(next);
                              saveCustomStockProviders(next);
                            }}
                            className="text-zinc-500 hover:text-rose-400 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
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

                {/* Custom User-Added Stock Media Providers */}
                <div className="py-5 space-y-3">
                  <div>
                    <span className="text-xs font-semibold text-zinc-100 block">
                      Custom Stock Media Providers
                    </span>
                    <span className="text-[11px] text-zinc-400">
                      Add your own JSON search endpoint (?q=...) for video, images, music, or SFX.
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                    <input
                      type="text"
                      value={newStockName}
                      onChange={(e) => setNewStockName(e.target.value)}
                      placeholder="Provider Name"
                      className="h-8 rounded-lg bg-[#14151a] border border-[#24252d] px-2.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
                    />
                    <input
                      type="text"
                      value={newStockUrl}
                      onChange={(e) => setNewStockUrl(e.target.value)}
                      placeholder="https://api.example.com/search"
                      className="sm:col-span-2 h-8 rounded-lg bg-[#14151a] border border-[#24252d] px-2.5 text-xs font-mono text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
                    />
                    <select
                      value={newStockCategory}
                      onChange={(e) => setNewStockCategory(e.target.value as StockMediaCategory)}
                      className="h-8 rounded-lg bg-[#14151a] border border-[#24252d] px-2 text-xs text-zinc-100 focus:outline-none"
                    >
                      <option value="video">Video</option>
                      <option value="images">Images</option>
                      <option value="music">Music</option>
                      <option value="sound_effects">Sound Effects</option>
                    </select>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="password"
                      value={newStockKey}
                      onChange={(e) => setNewStockKey(e.target.value)}
                      placeholder="Optional Bearer API Key"
                      className="h-8 flex-1 rounded-lg bg-[#14151a] border border-[#24252d] px-2.5 text-xs font-mono text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!newStockName.trim() || !newStockUrl.trim()) return;
                        const next: CustomStockProvider[] = [
                          ...customStockProviders,
                          {
                            id: `sp_${Date.now()}`,
                            name: newStockName.trim(),
                            endpointUrl: newStockUrl.trim(),
                            apiKey: newStockKey.trim() || undefined,
                            category: newStockCategory,
                          },
                        ];
                        setCustomStockProviders(next);
                        saveCustomStockProviders(next);
                        setNewStockName("");
                        setNewStockUrl("");
                        setNewStockKey("");
                      }}
                      className="h-8 px-3 rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0 transition"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Provider</span>
                    </button>
                  </div>
                  {customStockProviders.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {customStockProviders.map((cp) => (
                        <div
                          key={cp.id}
                          className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-[#14151a] border border-[#24252d] text-[11px] text-zinc-200"
                        >
                          <span className="font-medium">{cp.name}</span>
                          <span className="text-zinc-500 font-mono text-[10px]">{cp.category}</span>
                          <button
                            type="button"
                            onClick={() => {
                              const next = customStockProviders.filter((p) => p.id !== cp.id);
                              setCustomStockProviders(next);
                              saveCustomStockProviders(next);
                            }}
                            className="text-zinc-500 hover:text-rose-400 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
