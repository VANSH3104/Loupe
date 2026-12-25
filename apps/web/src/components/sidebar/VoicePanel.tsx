import { useEffect, useState } from "react";
import { Loader2, Mic, Play, Plus, Square, Subtitles } from "lucide-react";
import { toast } from "sonner";
import { getStoredUserSettings } from "@/lib/ai-service";
import type { CaptionCue, CaptionStyleId } from "@/lib/captions-engine";
import {
  buildSyncedCaptionsFromScript,
  getCustomTtsConfig,
  isTauriRuntime,
  OPENAI_TTS_VOICES,
  previewTtsInBrowser,
  stopTtsPreview,
  synthesizeTtsToBlob,
  type CustomTtsConfig,
} from "@/lib/tts-engine";

interface VoicePanelProps {
  currentTime?: number;
  captionStyleId?: CaptionStyleId;
  onAddGeneratedAudio?: (blob: Blob, durationSec: number, customName?: string) => void;
  onAddCaptionsToTimeline?: (cues: CaptionCue[], styleId: CaptionStyleId) => void;
}

export function VoicePanel({
  currentTime = 0,
  captionStyleId = "bold-pop",
  onAddGeneratedAudio,
  onAddCaptionsToTimeline,
}: VoicePanelProps) {
  const [script, setScript] = useState("");
  const [rate, setRate] = useState(1.0);
  const [systemVoices, setSystemVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [selectedSystemVoice, setSelectedSystemVoice] = useState("");
  const [openAiVoice, setOpenAiVoice] = useState<string>("alloy");
  const [customTts, setCustomTts] = useState<CustomTtsConfig>(() => getCustomTtsConfig());
  const [selectedCustomVoiceId, setSelectedCustomVoiceId] = useState<string>("");
  const [syncCaptions, setSyncCaptions] = useState(true);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);

  const settings = getStoredUserSettings();
  const hasOpenAiKey = Boolean(
    (
      customTts.openAiTtsKey.trim() ||
      (settings.aiProvider === "openai" ? settings.apiKey : "") ||
      settings.whisperApiKey ||
      ""
    ).trim()
  );
  const desktopAvailable = isTauriRuntime();
  const resolvedProvider =
    customTts.provider !== "auto"
      ? customTts.provider
      : customTts.elevenLabsApiKey.trim()
      ? "elevenlabs"
      : hasOpenAiKey
      ? "openai"
      : desktopAvailable
      ? "native"
      : "preview";

  useEffect(() => {
    const syncCfg = () => setCustomTts(getCustomTtsConfig());
    window.addEventListener("loupe-tts-config-updated", syncCfg);
    return () => window.removeEventListener("loupe-tts-config-updated", syncCfg);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const loadVoices = () => {
      const voices = window.speechSynthesis.getVoices();
      setSystemVoices(voices);
      if (!selectedSystemVoice && voices.length > 0) {
        const preferred = voices.find((v) => v.default) || voices[0];
        if (preferred) setSelectedSystemVoice(preferred.name);
      }
    };
    loadVoices();
    window.speechSynthesis.addEventListener("voiceschanged", loadVoices);
    return () => {
      window.speechSynthesis.removeEventListener("voiceschanged", loadVoices);
      stopTtsPreview();
    };
  }, [selectedSystemVoice]);

  const handleTogglePreview = () => {
    if (isPreviewing) {
      stopTtsPreview();
      setIsPreviewing(false);
      return;
    }
    if (!script.trim()) {
      toast.error("Enter script text to preview");
      return;
    }
    setIsPreviewing(true);
    const started = previewTtsInBrowser(script, selectedSystemVoice, rate, () => {
      setIsPreviewing(false);
    });
    if (!started) {
      setIsPreviewing(false);
      toast.error("Browser speech preview is unavailable");
    }
  };

  const handleGenerateToTimeline = async () => {
    const trimmed = script.trim();
    if (!trimmed) {
      toast.error("Enter script text first");
      return;
    }
    if (!onAddGeneratedAudio) return;

    setIsGenerating(true);
    try {
      const result = await synthesizeTtsToBlob({
        text: trimmed,
        voice: selectedSystemVoice || undefined,
        openAiVoice,
        customVoiceId: selectedCustomVoiceId || undefined,
        rate,
      });
      const label = `TTS: ${trimmed.slice(0, 24)}${trimmed.length > 24 ? "..." : ""}`;
      onAddGeneratedAudio(result.blob, result.durationSec, label);

      if (syncCaptions && onAddCaptionsToTimeline) {
        const cues = buildSyncedCaptionsFromScript(trimmed, currentTime, result.durationSec);
        if (cues.length > 0) {
          onAddCaptionsToTimeline(cues, captionStyleId);
        }
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to generate speech");
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 select-none text-xs bg-[#090a10] p-3 gap-3 overflow-y-auto custom-scrollbar">
      <div className="rounded-xl bg-[#0e0f13] border border-[#24252d] p-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Mic className="w-3.5 h-3.5 text-teal-400 shrink-0" strokeWidth={1.6} />
          <span className="text-[11px] font-medium text-zinc-200 truncate">
            {resolvedProvider === "elevenlabs"
              ? "ElevenLabs Neural TTS"
              : resolvedProvider === "custom"
              ? `Custom TTS (${customTts.customModel || "endpoint"})`
              : resolvedProvider === "openai"
              ? `OpenAI TTS (${customTts.openAiModel})`
              : resolvedProvider === "native"
              ? "Offline System Voice (Desktop)"
              : "Browser Preview Mode"}
          </span>
        </div>
        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/[0.06] text-zinc-400 shrink-0">
          {resolvedProvider === "native"
            ? "Offline"
            : resolvedProvider === "preview"
            ? "Preview"
            : "Custom"}
        </span>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <label className="text-[11px] font-medium text-zinc-300">Script</label>
          <span className="text-[10px] font-mono text-zinc-500 tabular-nums">
            {script.trim() ? `${script.trim().split(/\s+/).length} words` : "0 words"}
          </span>
        </div>
        <textarea
          value={script}
          onChange={(e) => setScript(e.target.value)}
          onKeyDown={(e) => e.stopPropagation()}
          rows={5}
          placeholder="Type or paste voiceover script..."
          className="w-full rounded-xl bg-[#0e0f13] border border-[#24252d] p-2.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-zinc-400 resize-none leading-relaxed"
        />
      </div>

      <div className="space-y-2 rounded-xl bg-[#0e0f13] border border-[#24252d] p-2.5">
        {resolvedProvider === "elevenlabs" || resolvedProvider === "custom" ? (
          <div className="space-y-1">
            <label className="text-[10px] text-zinc-400 block">
              {resolvedProvider === "elevenlabs" ? "ElevenLabs Voice" : "Custom Endpoint Voice"}
            </label>
            <select
              value={selectedCustomVoiceId}
              onChange={(e) => setSelectedCustomVoiceId(e.target.value)}
              className="w-full h-8 px-2 rounded-lg bg-[#14161d] border border-[#24252d] text-xs text-zinc-100 focus:outline-none"
            >
              <option value="">
                Default ({resolvedProvider === "elevenlabs" ? customTts.elevenLabsVoiceId : customTts.customVoice})
              </option>
              {customTts.customVoices.map((cv) => (
                <option key={cv.id} value={cv.voiceId}>
                  {cv.label} ({cv.voiceId})
                </option>
              ))}
            </select>
          </div>
        ) : resolvedProvider === "openai" ? (
          <div className="space-y-1">
            <label className="text-[10px] text-zinc-400 block">OpenAI Voice</label>
            <select
              value={openAiVoice}
              onChange={(e) => setOpenAiVoice(e.target.value)}
              className="w-full h-8 px-2 rounded-lg bg-[#14161d] border border-[#24252d] text-xs text-zinc-100 focus:outline-none"
            >
              {OPENAI_TTS_VOICES.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <div className="space-y-1">
            <label className="text-[10px] text-zinc-400 block">System Voice</label>
            <select
              value={selectedSystemVoice}
              onChange={(e) => setSelectedSystemVoice(e.target.value)}
              className="w-full h-8 px-2 rounded-lg bg-[#14161d] border border-[#24252d] text-xs text-zinc-100 focus:outline-none"
            >
              {systemVoices.length === 0 ? (
                <option value="">Default System Voice</option>
              ) : (
                systemVoices.map((v) => (
                  <option key={`${v.name}_${v.lang}`} value={v.name}>
                    {v.name} ({v.lang})
                  </option>
                ))
              )}
            </select>
          </div>
        )}

        <div className="space-y-1 pt-1">
          <div className="flex items-center justify-between text-[10px] text-zinc-400">
            <span>Speed</span>
            <span className="font-mono text-zinc-200">{rate.toFixed(2)}x</span>
          </div>
          <input
            type="range"
            min="0.75"
            max="1.5"
            step="0.05"
            value={rate}
            onChange={(e) => setRate(Number(e.target.value))}
            className="w-full h-1.5 bg-white/[0.12] rounded-full appearance-none cursor-pointer accent-zinc-100"
          />
        </div>
      </div>

      <label className="flex items-center gap-2 px-2.5 py-2 rounded-xl bg-[#0e0f13] border border-[#24252d] cursor-pointer">
        <input
          type="checkbox"
          checked={syncCaptions}
          onChange={(e) => setSyncCaptions(e.target.checked)}
          className="rounded border-zinc-600 bg-zinc-900 accent-teal-400"
        />
        <Subtitles className="w-3.5 h-3.5 text-zinc-400 shrink-0" strokeWidth={1.6} />
        <span className="text-[11px] text-zinc-300">Also generate synced captions</span>
      </label>

      <div className="flex items-center gap-2 pt-1">
        <button
          type="button"
          onClick={handleTogglePreview}
          disabled={!script.trim()}
          className="h-8 px-3 rounded-lg bg-[#14161d] hover:bg-[#1c1f29] border border-[#24252d] text-zinc-200 text-[11px] font-medium flex items-center justify-center gap-1.5 disabled:opacity-40 transition cursor-pointer"
        >
          {isPreviewing ? (
            <>
              <Square className="w-3 h-3 fill-current" />
              <span>Stop</span>
            </>
          ) : (
            <>
              <Play className="w-3 h-3 fill-current" />
              <span>Preview</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={handleGenerateToTimeline}
          disabled={isGenerating || !script.trim()}
          className="flex-1 h-8 px-3 rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 text-[11px] font-semibold flex items-center justify-center gap-1.5 disabled:opacity-40 transition cursor-pointer"
        >
          {isGenerating ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Generating...</span>
            </>
          ) : (
            <>
              <Plus className="w-3.5 h-3.5" />
              <span>Add to Timeline</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
}
