import { useEffect, useMemo, useRef, useState } from "react";
import {
  Mic,
  Square,
  SlidersHorizontal,
  Play,
  Plus,
  Search,
  Volume2,
  Music,
  Wand2,
} from "lucide-react";
import {
  BUILTIN_SOUND_LIBRARY,
  SOUND_GROUPS,
  type SoundAsset,
  type SoundGroupId,
} from "@/lib/sound-library";
import {
  searchStockMedia,
  type StockMediaAsset,
} from "@/lib/stock-media";
import { setGlobalDraggedMedia } from "@/lib/drag-store";
import type { TimelineClip } from "@/types/editor";

interface AudioPanelProps {
  onAddSoundAsset?: (asset: SoundAsset) => void;
  onImportStockAsset?: (asset: StockMediaAsset, addToTimeline?: boolean) => Promise<void>;
  onRecordedAudio?: (blob: Blob, durationSec: number) => void;
  duckDb?: number;
  onChangeDuckDb?: (db: number) => void;
  selectedClip?: TimelineClip | null;
  onNormalizeSelectedAudio?: () => void;
}

function formatSec(sec: number): string {
  if (sec < 60) return `${sec.toFixed(1)}s`;
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export function AudioPanel({
  onAddSoundAsset,
  onImportStockAsset,
  onRecordedAudio,
  duckDb = 12,
  onChangeDuckDb,
  selectedClip,
  onNormalizeSelectedAudio,
}: AudioPanelProps) {
  const [subTab, setSubTab] = useState<"library" | "online" | "voiceover">("library");
  const [searchQuery, setSearchQuery] = useState("");
  const [activeGroup, setActiveGroup] = useState<SoundGroupId | "all">("all");
  const [playingId, setPlayingId] = useState<string | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);

  // Online stock audio search state
  const [onlineQuery, setOnlineQuery] = useState("");
  const [onlineKind, setOnlineKind] = useState<"all" | "music" | "sound_effects">("all");
  const [onlineResults, setOnlineResults] = useState<StockMediaAsset[]>([]);
  const [onlineLoading, setOnlineLoading] = useState(false);
  const [importingId, setImportingId] = useState<string | null>(null);

  useEffect(() => {
    if (subTab !== "online") return;
    const q = onlineQuery.trim();
    if (!q) {
      setOnlineResults([]);
      return;
    }
    const timer = window.setTimeout(async () => {
      setOnlineLoading(true);
      try {
        const cats: Array<"music" | "sound_effects"> =
          onlineKind === "all" ? ["music", "sound_effects"] : [onlineKind];
        const res = await searchStockMedia({ query: q, categories: cats, limit: 20 });
        setOnlineResults(res.assets);
      } finally {
        setOnlineLoading(false);
      }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [subTab, onlineQuery, onlineKind]);

  // Live Voiceover Recorder state
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [recordError, setRecordError] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordStartRef = useRef<number>(0);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
        previewAudioRef.current = null;
      }
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
      }
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const filteredAssets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return BUILTIN_SOUND_LIBRARY.filter((asset) => {
      if (activeGroup !== "all" && asset.group !== activeGroup) return false;
      if (!q) return true;
      return (
        asset.name.toLowerCase().includes(q) ||
        asset.tags.some((tag) => tag.toLowerCase().includes(q))
      );
    });
  }, [searchQuery, activeGroup]);

  const handleTogglePreview = (asset: SoundAsset) => {
    if (playingId === asset.id) {
      previewAudioRef.current?.pause();
      setPlayingId(null);
      return;
    }

    if (!previewAudioRef.current) {
      previewAudioRef.current = new Audio();
      previewAudioRef.current.addEventListener("ended", () => setPlayingId(null));
      previewAudioRef.current.addEventListener("error", () => setPlayingId(null));
    }

    const audio = previewAudioRef.current;
    audio.pause();
    audio.src = asset.url;
    audio.currentTime = 0;
    setPlayingId(asset.id);
    audio.play().catch(() => setPlayingId(null));
  };

  const handleStartRecording = async () => {
    setRecordError(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setRecordError("Microphone recording is not supported in this browser.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      chunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      recordStartRef.current = performance.now();
      setRecordSeconds(0);

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
      };

      recorder.onstop = () => {
        if (timerRef.current !== null) {
          window.clearInterval(timerRef.current);
          timerRef.current = null;
        }
        const elapsed = Math.max(0.5, (performance.now() - recordStartRef.current) / 1000);
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
        stream.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
        setIsRecording(false);
        if (blob.size > 0) {
          onRecordedAudio?.(blob, Number(elapsed.toFixed(2)));
        }
      };

      recorder.start(100);
      setIsRecording(true);
      timerRef.current = window.setInterval(() => {
        setRecordSeconds((performance.now() - recordStartRef.current) / 1000);
      }, 100);
    } catch {
      setRecordError("Microphone permission denied or unavailable.");
      setIsRecording(false);
    }
  };

  const handleStopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.stop();
    }
  };

  const isAudioOrVideoSelected =
    selectedClip && (selectedClip.type === "audio" || selectedClip.type === "video");

  return (
    <div className="flex-1 flex flex-col min-h-0 select-none text-xs">
      {/* Sub-tab switcher */}
      <div className="px-3 pt-3 pb-2 border-b border-white/[0.06] shrink-0">
        <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#0b0d12] border border-white/[0.06]">
          <button
            type="button"
            onClick={() => setSubTab("library")}
            className={`py-1.5 px-1.5 rounded-md text-[11px] font-medium flex items-center justify-center gap-1 transition cursor-pointer ${
              subTab === "library"
                ? "bg-zinc-800 text-zinc-100 shadow-sm"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Music className="w-3 h-3" strokeWidth={1.5} />
            Local FX
          </button>
          <button
            type="button"
            onClick={() => setSubTab("online")}
            className={`py-1.5 px-1.5 rounded-md text-[11px] font-medium flex items-center justify-center gap-1 transition cursor-pointer ${
              subTab === "online"
                ? "bg-zinc-800 text-zinc-100 shadow-sm"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Search className="w-3 h-3" strokeWidth={1.5} />
            Online
          </button>
          <button
            type="button"
            onClick={() => setSubTab("voiceover")}
            className={`py-1.5 px-1.5 rounded-md text-[11px] font-medium flex items-center justify-center gap-1 transition cursor-pointer ${
              subTab === "voiceover"
                ? "bg-zinc-800 text-zinc-100 shadow-sm"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <SlidersHorizontal className="w-3 h-3" strokeWidth={1.5} />
            Mix
          </button>
        </div>
      </div>

      {subTab === "online" ? (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="p-3 space-y-2 border-b border-white/[0.06] shrink-0">
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                strokeWidth={1.5}
              />
              <input
                type="text"
                value={onlineQuery}
                onChange={(e) => setOnlineQuery(e.target.value)}
                onKeyDown={(e) => e.stopPropagation()}
                placeholder="Search free beats, music, SFX..."
                className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#0b0d12] border border-white/[0.08] text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-zinc-500"
              />
            </div>
            <div className="flex gap-1">
              {(
                [
                  { id: "all", label: "All Audio" },
                  { id: "music", label: "Music" },
                  { id: "sound_effects", label: "SFX" },
                ] as const
              ).map((k) => (
                <button
                  key={k.id}
                  type="button"
                  onClick={() => setOnlineKind(k.id)}
                  className={`px-2 py-1 rounded-md text-[11px] font-medium transition cursor-pointer ${
                    onlineKind === k.id
                      ? "bg-zinc-200 text-zinc-950"
                      : "bg-white/[0.04] text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {k.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
            {onlineLoading ? (
              <div className="py-10 text-center text-zinc-400 text-[11px]">
                Searching providers...
              </div>
            ) : onlineResults.length === 0 ? (
              <div className="py-10 text-center text-zinc-500 text-[11px]">
                {onlineQuery.trim()
                  ? "No matching online audio found."
                  : "Type a query (e.g. 'cinematic whoosh', 'lofi beat', 'rain')."}
              </div>
            ) : (
              onlineResults.map((asset) => {
                const isPlaying = playingId === asset.id;
                const isImporting = importingId === asset.id;
                return (
                  <div
                    key={asset.id}
                    className="flex items-center gap-2 p-2 rounded-lg bg-[#11131a] border border-white/[0.06] hover:border-white/[0.14] transition"
                  >
                    <button
                      type="button"
                      disabled={!asset.previewUrl}
                      onClick={() =>
                        handleTogglePreview({
                          id: asset.id,
                          name: asset.title,
                          group: "music",
                          seconds: asset.duration || 5,
                          url: asset.previewUrl || "",
                          tags: [],
                        })
                      }
                      className={`w-7 h-7 rounded-md flex items-center justify-center shrink-0 transition cursor-pointer ${
                        isPlaying
                          ? "bg-teal-500/20 text-teal-300 border border-teal-500/40"
                          : "bg-white/[0.05] text-zinc-300 hover:bg-white/[0.1]"
                      }`}
                    >
                      {isPlaying ? (
                        <Square className="w-3 h-3 fill-current" strokeWidth={1.5} />
                      ) : (
                        <Play className="w-3 h-3 fill-current" strokeWidth={1.5} />
                      )}
                    </button>

                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium text-zinc-100 truncate">
                        {asset.title}
                      </div>
                      <div className="flex items-center gap-1.5 text-[10px] font-mono text-zinc-500">
                        <span>{asset.source}</span>
                        <span>·</span>
                        <span className="text-zinc-400">{asset.license || "CC0"}</span>
                        {asset.duration ? <span>· {formatSec(asset.duration)}</span> : null}
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={isImporting || !asset.downloadUrl}
                      onClick={async () => {
                        if (!onImportStockAsset) return;
                        setImportingId(asset.id);
                        try {
                          await onImportStockAsset(asset, true);
                        } finally {
                          setImportingId(null);
                        }
                      }}
                      className="px-2 py-1 rounded-md bg-white/[0.06] hover:bg-white/[0.14] disabled:opacity-40 text-zinc-200 text-[11px] font-medium shrink-0 transition cursor-pointer"
                    >
                      {isImporting ? "..." : "Add"}
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : subTab === "library" ? (
        <div className="flex-1 flex flex-col min-h-0">
          {/* Search & Group Filter */}
          <div className="p-3 space-y-2.5 border-b border-white/[0.06] shrink-0">
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                strokeWidth={1.5}
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search sound effects & music..."
                className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#0b0d12] border border-white/[0.08] text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-zinc-500"
              />
            </div>

            <div className="flex flex-wrap gap-1">
              {SOUND_GROUPS.map((group) => {
                const active = activeGroup === group.id;
                return (
                  <button
                    key={group.id}
                    type="button"
                    onClick={() => setActiveGroup(group.id)}
                    className={`px-2 py-1 rounded-md text-[11px] font-medium transition cursor-pointer ${
                      active
                        ? "bg-zinc-200 text-zinc-950"
                        : "bg-white/[0.04] text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.08]"
                    }`}
                  >
                    {group.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Asset List */}
          <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
            {filteredAssets.length === 0 ? (
              <div className="py-10 text-center text-zinc-500 text-[11px]">
                No matching audio assets.
              </div>
            ) : (
              filteredAssets.map((asset) => {
                const isPlaying = playingId === asset.id;
                return (
                  <div
                    key={asset.id}
                    draggable
                    onDragStart={(e) => {
                      const payload = {
                        id: asset.id,
                        name: asset.name,
                        type: "audio" as const,
                        url: asset.url,
                        duration: asset.seconds,
                      };
                      e.dataTransfer.setData("application/json", JSON.stringify(payload));
                      setGlobalDraggedMedia(payload as any);
                    }}
                    className="group flex items-center gap-2 p-2 rounded-lg bg-[#11131a] border border-white/[0.06] hover:border-white/[0.14] transition"
                  >
                    <button
                      type="button"
                      onClick={() => handleTogglePreview(asset)}
                      title={isPlaying ? "Stop preview" : "Preview sound"}
                      className={`w-7 h-7 rounded-md flex items-center justify-center shrink-0 transition cursor-pointer ${
                        isPlaying
                          ? "bg-teal-500/20 text-teal-300 border border-teal-500/40"
                          : "bg-white/[0.05] text-zinc-300 hover:bg-white/[0.1] hover:text-white"
                      }`}
                    >
                      {isPlaying ? (
                        <Square className="w-3 h-3 fill-current" strokeWidth={1.5} />
                      ) : (
                        <Play className="w-3 h-3 fill-current" strokeWidth={1.5} />
                      )}
                    </button>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-medium text-zinc-100 truncate">
                          {asset.name}
                        </span>
                        {asset.group === "music" && (
                          <span className="px-1.5 py-0.5 rounded bg-white/[0.06] text-[9px] font-mono uppercase tracking-wide text-zinc-400 shrink-0">
                            Music
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] font-mono tabular-nums text-zinc-500">
                        {formatSec(asset.seconds)}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => onAddSoundAsset?.(asset)}
                      title="Add to timeline"
                      className="px-2 py-1 rounded-md bg-white/[0.06] hover:bg-white/[0.14] text-zinc-200 text-[11px] font-medium flex items-center gap-1 shrink-0 transition cursor-pointer"
                    >
                      <Plus className="w-3 h-3" strokeWidth={1.5} />
                      Add
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-3 space-y-3">
          {/* Live Voiceover Recorder */}
          <div className="p-3.5 rounded-xl bg-[#11131a] border border-white/[0.08] space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-zinc-100 flex items-center gap-1.5 text-xs">
                <Mic className="w-3.5 h-3.5 text-zinc-300" strokeWidth={1.5} />
                Live Voiceover
              </span>
              <span className="text-[10px] font-mono tabular-nums text-zinc-500">
                {isRecording ? `${recordSeconds.toFixed(1)}s` : "48kHz"}
              </span>
            </div>
            <p className="text-[11px] text-zinc-400 leading-relaxed">
              Record narration directly onto your timeline at the current playhead.
            </p>
            {recordError && (
              <p className="text-[11px] text-red-400 bg-red-500/10 border border-red-500/20 rounded-md px-2.5 py-1.5">
                {recordError}
              </p>
            )}
            <button
              type="button"
              onClick={isRecording ? handleStopRecording : handleStartRecording}
              className={`w-full py-2 rounded-lg font-medium text-xs flex items-center justify-center gap-2 transition cursor-pointer ${
                isRecording
                  ? "bg-red-600 hover:bg-red-500 text-white"
                  : "bg-white/[0.06] hover:bg-white/[0.12] text-zinc-100 border border-white/[0.08]"
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  isRecording ? "bg-white animate-pulse" : "bg-red-500"
                }`}
              />
              {isRecording ? "Stop & Add to Timeline" : "Start Voice Recording"}
            </button>
          </div>

          {/* Auto-Ducking Depth */}
          <div className="p-3.5 rounded-xl bg-[#11131a] border border-white/[0.08] space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-zinc-100 flex items-center gap-1.5 text-xs">
                <Volume2 className="w-3.5 h-3.5 text-teal-400" strokeWidth={1.5} />
                Auto-Ducking Depth
              </span>
              <span className="text-[11px] font-mono tabular-nums text-teal-400 font-semibold">
                -{duckDb} dB
              </span>
            </div>
            <p className="text-[11px] text-zinc-400 leading-relaxed">
              Set <span className="text-zinc-200 font-medium">Anchor · Speech</span> and{" "}
              <span className="text-zinc-200 font-medium">Follower · Background music</span>{" "}
              from any track header on the timeline.
            </p>
            <input
              type="range"
              min={6}
              max={24}
              step={1}
              value={duckDb}
              onChange={(e) => onChangeDuckDb?.(Number(e.target.value))}
              className="w-full h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-teal-400"
            />
            <div className="flex justify-between text-[10px] font-mono tabular-nums text-zinc-500">
              <span>-6 dB</span>
              <span>-12 dB</span>
              <span>-24 dB</span>
            </div>
          </div>

          {/* Audio Normalization */}
          <div className="p-3.5 rounded-xl bg-[#11131a] border border-white/[0.08] space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-zinc-100 flex items-center gap-1.5 text-xs">
                <Wand2 className="w-3.5 h-3.5 text-zinc-300" strokeWidth={1.5} />
                Normalize Clip Gain
              </span>
            </div>
            <p className="text-[11px] text-zinc-400 leading-relaxed">
              Analyze waveform peaks on the selected clip and balance loudness to -1 dBFS.
            </p>
            <button
              type="button"
              disabled={!isAudioOrVideoSelected}
              onClick={() => onNormalizeSelectedAudio?.()}
              className="w-full py-2 rounded-lg font-medium text-xs bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-40 disabled:pointer-events-none text-zinc-100 border border-white/[0.08] transition cursor-pointer"
            >
              {isAudioOrVideoSelected
                ? `Normalize "${selectedClip.name}"`
                : "Select an Audio or Video Clip"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
