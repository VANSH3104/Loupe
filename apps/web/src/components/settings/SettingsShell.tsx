import { useState, useEffect } from "react";
import {
  SlidersHorizontal,
  Cpu,
  Keyboard,
  RefreshCw,
  CheckCircle2,
  Eye,
  EyeOff,
  Bot,
  Save,
  Check,
  Zap,
} from "lucide-react";
import type { UserSettings } from "@/types/models";
import {
  fetchAvailableModels,
  getDiscoveredModels,
  saveDiscoveredModels,
  DEFAULT_PROVIDER_MODELS,
} from "@/lib/ai-service";

const SETTINGS_STORAGE_KEY = "studio_user_settings_v1";

const DEFAULT_SETTINGS: UserSettings = {
  modelProvider: "openai",
  aiProvider: "openai",
  executionBackend: "builtin",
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
  const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null);
  const [isTesting, setIsTesting] = useState(false);
  const [isDiscovering, setIsDiscovering] = useState(false);
  const [showApiKey, setShowApiKey] = useState(false);
  const [isSaved, setIsSaved] = useState(false);
  const [useCustomModelInput, setUseCustomModelInput] = useState(false);

  const currentProvider = settings.aiProvider || "openai";

  // Dynamic models discovered from API
  const [availableModels, setAvailableModels] = useState<string[]>(() => {
    return getDiscoveredModels(currentProvider);
  });

  useEffect(() => {
    const list = getDiscoveredModels(currentProvider);
    setAvailableModels(list);
    // If current modelName isn't set, default to first available
    if (!settings.modelName && list.length > 0) {
      setSettings((s) => ({ ...s, modelName: list[0] }));
    }
  }, [currentProvider]);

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

  const handleDiscoverModels = async () => {
    setIsDiscovering(true);
    setTestResult(null);
    const apiKey = settings.apiKey?.trim();
    const endpoint = currentProvider === "custom" ? settings.customEndpoint : settings.ollamaEndpoint;

    const res = await fetchAvailableModels(currentProvider, apiKey, endpoint);
    if (res.success && res.models.length > 0) {
      setAvailableModels(res.models);
      saveDiscoveredModels(currentProvider, res.models);
      setTestResult({
        success: true,
        message: `Discovered ${res.models.length} accessible models from ${currentProvider.toUpperCase()} API!`,
      });
      if (!res.models.includes(settings.modelName || "")) {
        setSettings((s) => ({ ...s, modelName: res.models[0] }));
      }
    } else {
      setTestResult({
        success: false,
        message: res.error || "Failed to discover models. Check credentials or endpoint URL.",
      });
    }
    setIsDiscovering(false);
  };

  const handleTestConnection = async () => {
    setIsTesting(true);
    setTestResult(null);

    const provider = settings.aiProvider || "openai";
    const apiKey = settings.apiKey?.trim();

    try {
      if (provider === "ollama") {
        const endpoint = (settings.ollamaEndpoint || "http://localhost:11434").replace(/\/$/, "");
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 4000);
        const res = await fetch(`${endpoint}/api/tags`, { signal: controller.signal });
        clearTimeout(timeoutId);
        if (!res.ok) throw new Error(`Ollama responded with HTTP ${res.status}`);
        const data = await res.json();
        const models = (data.models || []).map((m: any) => m.name);
        if (models.length > 0) {
          setAvailableModels(models);
          saveDiscoveredModels("ollama", models);
        }
        setTestResult({
          success: true,
          message: `Connected! Ollama local instance active with ${models.length} model(s) ready.`,
        });
      } else if (provider === "openai" || provider === "custom") {
        if (!apiKey && provider === "openai") {
          throw new Error("OpenAI API Key is missing. Please enter your key starting with 'sk-'.");
        }
        const endpoint = (provider === "custom" && settings.customEndpoint ? settings.customEndpoint : "https://api.openai.com/v1").replace(/\/$/, "");
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 6000);
        const res = await fetch(`${endpoint}/models`, {
          headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
          signal: controller.signal,
        });
        clearTimeout(timeoutId);
        if (res.status === 401) throw new Error("401 Unauthorized: Invalid API Key.");
        if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
        const data = await res.json();
        let models = (data.data || []).map((m: any) => m.id);
        if (provider === "openai") {
          models = models.filter((id: string) => id.includes("gpt") || id.includes("o1") || id.includes("o3"));
        }
        if (models.length > 0) {
          setAvailableModels(models.sort());
          saveDiscoveredModels(provider, models.sort());
        }
        setTestResult({
          success: true,
          message: `Connection Verified! ${provider === "custom" ? "Custom endpoint" : "OpenAI API"} active • ${models.length} models accessible.`,
        });
      } else if (provider === "gemini") {
        if (!apiKey) throw new Error("Gemini API Key is missing. Please enter your Google AI Studio key.");
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 6000);
        const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`, {
          signal: controller.signal,
        });
        clearTimeout(timeoutId);
        if (!res.ok) throw new Error(`Gemini API returned HTTP ${res.status}. Check API key.`);
        const data = await res.json();
        const models = (data.models || [])
          .filter((m: any) => m.supportedGenerationMethods?.includes("generateContent"))
          .map((m: any) => m.name.replace(/^models\//, ""));
        if (models.length > 0) {
          setAvailableModels(models);
          saveDiscoveredModels("gemini", models);
        }
        setTestResult({
          success: true,
          message: `Connected! Google Gemini verified • ${models.length} model(s) accessible.`,
        });
      } else if (provider === "anthropic") {
        if (!apiKey) throw new Error("Anthropic API Key is missing. Please enter your 'sk-ant-' key.");
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 6000);
        const res = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-api-key": apiKey,
            "anthropic-version": "2023-06-01",
            "anthropic-dangerous-direct-browser-access": "true",
          },
          body: JSON.stringify({
            model: "claude-3-5-haiku-20241022",
            max_tokens: 5,
            messages: [{ role: "user", content: "ping" }],
          }),
          signal: controller.signal,
        });
        clearTimeout(timeoutId);
        if (res.status === 401) throw new Error("401 Unauthorized: Invalid Anthropic API key.");
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData?.error?.message || `HTTP ${res.status}: ${res.statusText}`);
        }
        setTestResult({
          success: true,
          message: "Anthropic Claude API connected and verified in real time!",
        });
      }
    } catch (err: any) {
      setTestResult({
        success: false,
        message: err.name === "AbortError" ? "Connection timed out. Check endpoint or network." : err.message || "Failed to connect.",
      });
    } finally {
      setIsTesting(false);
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
            {/* 0. Autonomous Acceptance Verification (OpenChatCut AI SDK) */}
            <div className="p-4 rounded-lg bg-[#0e1017] border border-[#1b1f2e] space-y-2">
              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <div>
                  <h3 className="font-semibold text-xs text-slate-200">
                    Autonomous Acceptance Verification
                  </h3>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Powered by Vercel AI SDK. Automatically verifies timeline edits before completing a task.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={settings.autonomousAcceptance ?? true}
                  onChange={(e) =>
                    setSettings((s) => ({
                      ...s,
                      autonomousAcceptance: e.target.checked,
                    }))
                  }
                  className="h-4 w-4 accent-indigo-500 cursor-pointer"
                />
              </label>
            </div>

            {/* 1. Provider Segmented Selection */}
            <div className="p-4 rounded-lg bg-[#0e1017] border border-[#1b1f2e] space-y-3">
              <div>
                <h3 className="font-semibold text-xs text-slate-200">AI Provider</h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Select the LLM backend used by Timeline Copilot for reasoning and automated edits.
                </p>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 pt-1">
                {(
                  [
                    { id: "openai", name: "OpenAI", desc: "GPT-4o, o3-mini" },
                    { id: "anthropic", name: "Anthropic", desc: "Claude 3.7 / 3.5" },
                    { id: "gemini", name: "Google", desc: "Gemini 2.5 Flash / Pro" },
                    { id: "ollama", name: "Ollama", desc: "Local Offline GPU" },
                    { id: "custom", name: "Custom API", desc: "OpenRouter / vLLM / Groq" },
                  ] as const
                ).map((prov) => {
                  const isSelected = currentProvider === prov.id;
                  return (
                    <button
                      key={prov.id}
                      type="button"
                      onClick={() => {
                        const defaultModel = DEFAULT_PROVIDER_MODELS[prov.id]?.[0] || "default";
                        setSettings((s) => ({
                          ...s,
                          aiProvider: prov.id,
                          modelProvider: prov.id as any,
                          modelName: defaultModel,
                        }));
                        const list = getDiscoveredModels(prov.id);
                        setAvailableModels(list);
                      }}
                      className={`p-2.5 rounded-md border text-left transition flex flex-col justify-between cursor-pointer ${
                        isSelected
                          ? "bg-[#181a28] border-indigo-500/70 text-white shadow-xs"
                          : "bg-[#11131c] border-[#1c202e] hover:border-[#2b3148] text-slate-300"
                      }`}
                    >
                      <span className="font-semibold text-xs truncate">{prov.name}</span>
                      <span className="text-[9.5px] text-slate-400 font-mono truncate mt-0.5">{prov.desc}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 2. Provider Credentials & Model Discovery */}
            <div className="p-4 rounded-lg bg-[#0e1017] border border-[#1b1f2e] space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-[#1b1f2e]">
                <div>
                  <h3 className="font-semibold text-xs text-white capitalize">
                    {currentProvider} Configuration
                  </h3>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Credentials are stored securely on your local device.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleDiscoverModels}
                    disabled={isDiscovering}
                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-[#141622] hover:bg-[#1a1d2e] border border-[#22273a] text-xs font-medium text-slate-200 transition cursor-pointer disabled:opacity-50"
                    title="Query API to list all models your key has access to"
                  >
                    <RefreshCw className={`w-3 h-3 text-indigo-400 ${isDiscovering ? "animate-spin" : ""}`} />
                    <span>{isDiscovering ? "Discovering..." : "Discover Models"}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleTestConnection}
                    disabled={isTesting}
                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-[#181a28] hover:bg-[#202538] border border-[#2a3048] text-xs font-medium text-white transition cursor-pointer disabled:opacity-50"
                  >
                    <Zap className={`w-3 h-3 text-indigo-400 ${isTesting ? "animate-spin" : ""}`} />
                    <span>{isTesting ? "Testing..." : "Test Connection"}</span>
                  </button>
                </div>
              </div>

              {testResult && (
                <div
                  className={`p-2.5 rounded border text-xs flex items-center gap-2 font-mono ${
                    testResult.success
                      ? "bg-emerald-950/30 border-emerald-500/30 text-emerald-300"
                      : "bg-red-950/30 border-red-500/30 text-red-300"
                  }`}
                >
                  {testResult.success ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  ) : (
                    <span className="w-3.5 h-3.5 rounded-full bg-red-500/20 text-red-400 flex items-center justify-center font-bold text-[9px] shrink-0">
                      !
                    </span>
                  )}
                  <span className="truncate">{testResult.message}</span>
                </div>
              )}

              {/* Form Grid: Completely clean, no overlapping inputs! */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* API Key (for cloud providers) */}
                {currentProvider !== "ollama" && (
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-mono uppercase text-slate-400 tracking-wider">
                      {currentProvider.toUpperCase()} API Key
                    </label>
                    <div className="relative">
                      <input
                        type={showApiKey ? "text" : "password"}
                        value={settings.apiKey || ""}
                        placeholder="sk-..."
                        onChange={(e) => setSettings((s) => ({ ...s, apiKey: e.target.value }))}
                        className="w-full bg-[#12141e] border border-[#1e2336] focus:border-indigo-500 rounded px-3 py-1.5 pr-8 text-xs text-white font-mono focus:outline-none transition"
                      />
                      <button
                        type="button"
                        onClick={() => setShowApiKey(!showApiKey)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white transition cursor-pointer"
                      >
                        {showApiKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>
                )}

                {/* Model Selection - Clean unified dropdown with Custom toggle */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-[10px] font-mono uppercase text-slate-400 tracking-wider">
                      Model Selection
                    </label>
                    <button
                      type="button"
                      onClick={() => setUseCustomModelInput(!useCustomModelInput)}
                      className="text-[10px] text-indigo-400 hover:text-indigo-300 transition cursor-pointer"
                    >
                      {useCustomModelInput ? "Choose from list" : "Enter custom ID"}
                    </button>
                  </div>

                  {useCustomModelInput ? (
                    <input
                      type="text"
                      value={settings.modelName || ""}
                      onChange={(e) => setSettings((s) => ({ ...s, modelName: e.target.value }))}
                      placeholder="e.g. gpt-4o or meta-llama/llama-3.3-70b"
                      className="w-full bg-[#12141e] border border-[#1e2336] focus:border-indigo-500 rounded px-3 py-1.5 text-xs text-white font-mono focus:outline-none transition"
                    />
                  ) : (
                    <select
                      value={settings.modelName || availableModels[0] || ""}
                      onChange={(e) => setSettings((s) => ({ ...s, modelName: e.target.value }))}
                      className="w-full bg-[#12141e] border border-[#1e2336] focus:border-indigo-500 rounded px-3 py-1.5 text-xs text-white font-mono focus:outline-none transition cursor-pointer"
                    >
                      {availableModels.map((m) => (
                        <option key={m} value={m} className="bg-[#0e1017] text-white">
                          {m}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                {/* Endpoint Host / URL */}
                {(currentProvider === "ollama" || currentProvider === "custom") && (
                  <div className="space-y-1.5 md:col-span-2">
                    <label className="text-[10px] font-mono uppercase text-slate-400 tracking-wider">
                      Endpoint Host (Ollama / vLLM / OpenRouter / Groq Base URL)
                    </label>
                    <input
                      type="text"
                      value={
                        currentProvider === "ollama"
                          ? settings.ollamaEndpoint
                          : settings.customEndpoint || "https://api.openai.com/v1"
                      }
                      onChange={(e) =>
                        setSettings((s) =>
                          currentProvider === "ollama"
                            ? { ...s, ollamaEndpoint: e.target.value }
                            : { ...s, customEndpoint: e.target.value }
                        )
                      }
                      placeholder={currentProvider === "ollama" ? "http://localhost:11434" : "https://api.openai.com/v1"}
                      className="w-full bg-[#12141e] border border-[#1e2336] focus:border-indigo-500 rounded px-3 py-1.5 text-xs text-white font-mono focus:outline-none transition"
                    />
                  </div>
                )}
              </div>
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
