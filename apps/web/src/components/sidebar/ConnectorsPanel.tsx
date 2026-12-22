import { useEffect, useState } from "react";
import { Cpu, CheckCircle2, RefreshCw, KeyRound, ShieldCheck } from "lucide-react";
import { getStoredUserSettings, saveUserSettings } from "@/lib/ai-service";
import type { UserSettings } from "@/types/models";

export function ConnectorsPanel() {
  const [settings, setSettings] = useState<UserSettings>(() => getStoredUserSettings());
  const [pingStatus, setPingStatus] = useState<string | null>(null);

  useEffect(() => {
    const sync = () => setSettings(getStoredUserSettings());
    window.addEventListener("loupe-user-settings-updated", sync);
    return () => window.removeEventListener("loupe-user-settings-updated", sync);
  }, []);

  const update = (patch: Partial<UserSettings>) => {
    setSettings(saveUserSettings(patch));
  };

  const updateStockKey = (
    key: keyof NonNullable<UserSettings["stockMediaKeys"]>,
    value: string
  ) => {
    update({
      stockMediaKeys: {
        ...settings.stockMediaKeys,
        [key]: value,
      },
    });
  };

  const handleTestLocal = async () => {
    setPingStatus("Checking...");
    try {
      const base = (settings.ollamaEndpoint || "http://localhost:11434").replace(/\/+$/, "");
      const res = await fetch(`${base}/api/tags`, { signal: AbortSignal.timeout(4000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { models?: unknown[] };
      setPingStatus(`Ollama online (${data.models?.length ?? 0} models)`);
    } catch {
      setPingStatus("Ollama unreachable (check host URL)");
    }
  };

  return (
    <div className="flex-1 flex flex-col p-3 space-y-4 overflow-y-auto select-none text-xs">
      <div className="p-3.5 rounded-xl bg-[#11131a] border border-white/[0.08] space-y-2">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-zinc-100 flex items-center gap-1.5">
            <Cpu className="w-3.5 h-3.5 text-zinc-300" strokeWidth={1.5} /> Local AI Inference
          </span>
          <span className="flex items-center gap-1 text-[10px] text-teal-400 font-mono">
            <CheckCircle2 className="w-3 h-3" /> Ready
          </span>
        </div>
        <p className="text-[11px] text-zinc-400">
          Connect local LLM (Ollama) and Whisper endpoints for timeline editing.
        </p>
      </div>

      <div className="space-y-3">
        <div className="space-y-1">
          <label className="text-[10px] font-mono text-zinc-400 uppercase">Ollama Host URL</label>
          <input
            type="text"
            value={settings.ollamaEndpoint}
            onChange={(e) => update({ ollamaEndpoint: e.target.value })}
            onKeyDown={(e) => e.stopPropagation()}
            className="w-full bg-[#0b0d12] border border-white/[0.08] rounded-lg px-2.5 py-1.5 text-xs text-zinc-100 focus:outline-none focus:border-zinc-500 font-mono"
          />
        </div>

        <div className="space-y-1">
          <label className="text-[10px] font-mono text-zinc-400 uppercase">Local Whisper Endpoint</label>
          <input
            type="text"
            value={settings.whisperEndpoint}
            onChange={(e) => update({ whisperEndpoint: e.target.value })}
            onKeyDown={(e) => e.stopPropagation()}
            className="w-full bg-[#0b0d12] border border-white/[0.08] rounded-lg px-2.5 py-1.5 text-xs text-zinc-100 focus:outline-none focus:border-zinc-500 font-mono"
          />
        </div>

        <button
          type="button"
          onClick={handleTestLocal}
          className="w-full py-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-zinc-100 font-medium flex items-center justify-center gap-1.5 transition cursor-pointer"
        >
          <RefreshCw className="w-3 h-3 text-zinc-300" strokeWidth={1.5} /> Test Local Connection
        </button>
        {pingStatus && (
          <div className="text-[11px] text-zinc-300 font-mono px-2 py-1 rounded bg-white/[0.04] border border-white/[0.06]">
            {pingStatus}
          </div>
        )}
      </div>

      {/* Optional Stock Media & Audio API Keys */}
      <div className="p-3.5 rounded-xl bg-[#11131a] border border-white/[0.08] space-y-3">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-zinc-100 flex items-center gap-1.5">
            <KeyRound className="w-3.5 h-3.5 text-zinc-300" strokeWidth={1.5} /> Stock Media & Audio Keys
          </span>
          <span className="text-[10px] font-mono text-zinc-500">Optional</span>
        </div>
        <p className="text-[11px] text-zinc-400 leading-relaxed">
          Keyless sources (Wikimedia, NASA, Openverse, Incompetech, Lots of Sounds) work by default. Add optional free keys to unlock modern B-roll and full catalogs.
        </p>

        <label className="flex items-center justify-between gap-2 p-2 rounded-lg bg-[#0b0d12] border border-white/[0.06] cursor-pointer">
          <span className="flex items-center gap-1.5 text-[11px] text-zinc-200">
            <ShieldCheck className="w-3.5 h-3.5 text-teal-400" strokeWidth={1.5} />
            Commercial-safe only (hide NC/ND)
          </span>
          <input
            type="checkbox"
            checked={settings.commercialOnlyDefault ?? true}
            onChange={(e) => update({ commercialOnlyDefault: e.target.checked })}
            className="w-3.5 h-3.5 accent-teal-400 cursor-pointer"
          />
        </label>

        {(
          [
            { key: "pexelsApiKey", label: "Pexels API Key (Modern Video/Photos)" },
            { key: "pixabayApiKey", label: "Pixabay API Key (Stock B-Roll)" },
            { key: "freesoundApiKey", label: "Freesound API Key (700k+ SFX/Loops)" },
            { key: "jamendoClientId", label: "Jamendo Client ID (Music Tracks)" },
            { key: "lotsOfSoundsApiKey", label: "Lots of Sounds Key (Full CC0)" },
            { key: "nasaApiKey", label: "NASA API Key (1,000 req/hr)" },
          ] as const
        ).map((item) => (
          <div key={item.key} className="space-y-1">
            <label className="text-[10px] font-mono text-zinc-400 uppercase">{item.label}</label>
            <input
              type="password"
              value={settings.stockMediaKeys?.[item.key] ?? ""}
              onChange={(e) => updateStockKey(item.key, e.target.value)}
              onKeyDown={(e) => e.stopPropagation()}
              placeholder="Optional"
              className="w-full bg-[#0b0d12] border border-white/[0.08] rounded-lg px-2.5 py-1.5 text-xs text-zinc-100 font-mono placeholder:text-zinc-600 focus:outline-none focus:border-zinc-500"
            />
          </div>
        ))}
      </div>
    </div>
  );
}
