import { useEffect, useMemo, useRef, useState } from "react";
import { useDraggable } from "@dnd-kit/core";
import {
  Square,
  Play,
  Plus,
  Search,
  Music,
  Globe,
  Sparkles,
  Download,
} from "lucide-react";
import { toast } from "sonner";
import {
  BUILTIN_SOUND_LIBRARY,
  type SoundAsset,
} from "@/lib/sound-library";
import {
  getAudioPanelSession,
  searchStockMedia,
  updateAudioPanelSession,
  type StockMediaAsset,
} from "@/lib/stock-media";

const AUDIO_QUICK_PICKS = ["Whoosh", "Riser", "Ambient", "Lofi", "Impact"] as const;
const DEFAULT_AUDIO_DISCOVERY_QUERY = "whoosh";
import type { DragItemPayload } from "@/lib/drag-store";
import type { TimelineClip } from "@/types/editor";

interface AudioPanelProps {
  onAddSoundAsset?: (asset: SoundAsset, addToTimeline?: boolean) => void;
  onAddMediaClipAtClientX?: (m: any, trackId: string, clientX: number) => void;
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
  onAddMediaClipAtClientX,
  onImportStockAsset,
}: AudioPanelProps) {
  const initialSession = getAudioPanelSession();
  const [subTab, setSubTab] = useState<"library" | "online">(initialSession.subTab);
  const [searchQuery, setSearchQuery] = useState(initialSession.searchQuery);
  const [activeSection, setActiveSection] = useState<"music" | "effects">(
    initialSession.activeGroup === "effects" ? "effects" : "music"
  );
  const [playingId, setPlayingId] = useState<string | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);

  // Online stock audio search state
  const [onlineQuery, setOnlineQuery] = useState(initialSession.onlineQuery);
  const [onlineKind, setOnlineKind] = useState<"all" | "sound_effects" | "music">(initialSession.onlineKind);
  const [onlineResults, setOnlineResults] = useState<StockMediaAsset[]>(initialSession.onlineResults);
  const [onlineLoading, setOnlineLoading] = useState(false);
  const [importingId, setImportingId] = useState<string | null>(null);
  const onlineRequestIdRef = useRef(0);

  useEffect(() => {
    updateAudioPanelSession({
      subTab,
      searchQuery,
      activeGroup: activeSection,
      onlineQuery,
      onlineKind,
    });
  }, [subTab, searchQuery, activeSection, onlineQuery, onlineKind]);

  useEffect(() => {
    return () => {
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
        previewAudioRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (subTab !== "online") return;
    const effectiveOnlineQuery = onlineQuery.trim() || DEFAULT_AUDIO_DISCOVERY_QUERY;
    const searchKey = `${effectiveOnlineQuery.toLowerCase()}::${onlineKind}`;
    const session = getAudioPanelSession();
    if (session.lastSearchKey === searchKey && session.onlineResults.length > 0) {
      return;
    }

    const reqId = ++onlineRequestIdRef.current;
    const timer = window.setTimeout(async () => {
      setOnlineLoading(true);
      try {
        const cats: Array<"music" | "sound_effects"> =
          onlineKind === "all" ? ["sound_effects", "music"] : [onlineKind];
        const res = await searchStockMedia({ query: effectiveOnlineQuery, categories: cats, limit: 24 });
        if (reqId !== onlineRequestIdRef.current) return;
        setOnlineResults(res.assets);
        updateAudioPanelSession({
          onlineResults: res.assets,
          lastSearchKey: searchKey,
        });
      } finally {
        if (reqId === onlineRequestIdRef.current) {
          setOnlineLoading(false);
        }
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [subTab, onlineQuery, onlineKind]);

  const filteredAssets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return BUILTIN_SOUND_LIBRARY.filter((asset) => {
      const isMusic = asset.group === "music";
      if (activeSection === "music" && !isMusic) return false;
      if (activeSection === "effects" && isMusic) return false;
      if (!q) return true;
      return (
        asset.name.toLowerCase().includes(q) ||
        asset.tags.some((tag) => tag.toLowerCase().includes(q))
      );
    });
  }, [searchQuery, activeSection]);

  const handleTogglePreview = (asset: SoundAsset) => {
    if (playingId === asset.id) {
      previewAudioRef.current?.pause();
      setPlayingId(null);
      return;
    }

    if (!asset.url) {
      toast.error("No preview URL available for this track");
      return;
    }

    if (!previewAudioRef.current) {
      previewAudioRef.current = new Audio();
      previewAudioRef.current.addEventListener("ended", () => setPlayingId(null));
      previewAudioRef.current.addEventListener("error", () => {
        setPlayingId(null);
        toast.error("Preview unavailable for this track");
      });
    }

    const audio = previewAudioRef.current;
    audio.pause();
    audio.src = asset.url;
    audio.currentTime = 0;
    setPlayingId(asset.id);
    audio.play().catch(() => {
      setPlayingId(null);
      toast.error("Preview unavailable for this track");
    });
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 select-none text-xs bg-[#090a10]">
      {/* Top Mode Switcher: Built-in Library | Online Search */}
      <div className="px-3 pt-3 pb-2 border-b border-white/[0.06] shrink-0">
        <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#0e0f13] border border-[#24252d]">
          <button
            type="button"
            onClick={() => setSubTab("library")}
            className={`py-1.5 px-2 rounded-md text-[11px] font-medium flex items-center justify-center gap-1.5 transition cursor-pointer ${
              subTab === "library"
                ? "bg-[#24252d] text-zinc-100"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Music className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span>Effects &amp; Music</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab("online")}
            className={`py-1.5 px-2 rounded-md text-[11px] font-medium flex items-center justify-center gap-1.5 transition cursor-pointer ${
              subTab === "online"
                ? "bg-[#24252d] text-zinc-100"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Globe className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span>Online</span>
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
                placeholder="Search beats, music, sound effects..."
                className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#0e0f13] border border-[#24252d] text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-zinc-400"
              />
            </div>

            <div className="flex items-center gap-1 bg-[#0e0f13] p-0.5 rounded-lg border border-[#24252d] text-[10px]">
              {(
                [
                  { id: "all", label: "All" },
                  { id: "music", label: "Music" },
                  { id: "sound_effects", label: "Effects" },
                ] as const
              ).map((k) => (
                <button
                  key={k.id}
                  type="button"
                  onClick={() => setOnlineKind(k.id)}
                  className={`flex-1 py-1 rounded-md font-medium transition cursor-pointer ${
                    onlineKind === k.id
                      ? "bg-[#24252d] text-zinc-100"
                      : "text-zinc-400 hover:text-zinc-100"
                  }`}
                >
                  {k.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1">
              {AUDIO_QUICK_PICKS.map((chip) => {
                const active = onlineQuery.trim().toLowerCase() === chip.toLowerCase();
                return (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => setOnlineQuery(active ? "" : chip)}
                    className={`px-2 py-0.5 rounded-md text-[10px] font-medium border transition cursor-pointer ${
                      active
                        ? "bg-[#24252d] border-[#3a3d4d] text-zinc-100"
                        : "bg-[#0e0f13] border-[#24252d] text-zinc-400 hover:text-zinc-200 hover:border-[#323544]"
                    }`}
                  >
                    {chip}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-1.5 custom-scrollbar">
            {onlineLoading ? (
              <div className="py-10 text-center text-zinc-400 text-[11px]">
                Searching providers...
              </div>
            ) : onlineResults.length === 0 ? (
              <div className="py-10 text-center text-zinc-500 text-[11px] px-2">
                {onlineQuery.trim()
                  ? "No matching online audio found."
                  : "Search Openverse, Lots of Sounds, Freesound, Jamendo, or Incompetech."}
              </div>
            ) : (
              onlineResults.map((asset) => (
                <DraggableOnlineAudioRow
                  key={asset.id}
                  asset={asset}
                  isPlaying={playingId === asset.id}
                  isImporting={importingId === asset.id}
                  onTogglePreview={handleTogglePreview}
                  onImportStockAsset={onImportStockAsset}
                  onSetImportingId={setImportingId}
                  onAddMediaClipAtClientX={onAddMediaClipAtClientX}
                />
              ))
            )}
          </div>
        </div>
      ) : (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="p-3 space-y-2 border-b border-white/[0.06] shrink-0">
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                strokeWidth={1.5}
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => e.stopPropagation()}
                placeholder={activeSection === "music" ? "Search music tracks..." : "Search sound effects..."}
                className="w-full h-8 pl-8 pr-2.5 rounded-lg bg-[#0e0f13] border border-[#24252d] text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-zinc-400"
              />
            </div>

            <div className="grid grid-cols-2 gap-1 bg-[#0e0f13] p-0.5 rounded-lg border border-[#24252d] text-[10px]">
              {(
                [
                  { id: "music", label: "Music" },
                  { id: "effects", label: "Effects" },
                ] as const
              ).map((sec) => (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => setActiveSection(sec.id)}
                  className={`py-1 rounded-md font-medium transition cursor-pointer ${
                    activeSection === sec.id
                      ? "bg-[#24252d] text-zinc-100"
                      : "text-zinc-400 hover:text-zinc-100"
                  }`}
                >
                  {sec.label}
                </button>
              ))}
            </div>
          </div>

          {/* Asset List */}
          <div className="flex-1 overflow-y-auto p-3 space-y-1.5 custom-scrollbar">
            {filteredAssets.length === 0 ? (
              <div className="py-10 text-center text-zinc-500 text-[11px]">
                No matching {activeSection === "music" ? "music" : "sound effects"}.
              </div>
            ) : (
              filteredAssets.map((asset) => (
                <DraggableAudioRow
                  key={asset.id}
                  asset={asset}
                  isPlaying={playingId === asset.id}
                  onTogglePreview={handleTogglePreview}
                  onAddSoundAsset={onAddSoundAsset}
                  onAddMediaClipAtClientX={onAddMediaClipAtClientX}
                />
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}

interface DraggableAudioRowProps {
  asset: SoundAsset;
  isPlaying: boolean;
  onTogglePreview: (asset: SoundAsset) => void;
  onAddSoundAsset?: (asset: SoundAsset, addToTimeline?: boolean) => void;
  onAddMediaClipAtClientX?: (m: any, trackId: string, clientX: number) => void;
}

function DraggableAudioRow({
  asset,
  isPlaying,
  onTogglePreview,
  onAddSoundAsset,
  onAddMediaClipAtClientX,
}: DraggableAudioRowProps) {
  const isMusic = asset.group === "music";
  const payload = {
    id: asset.id,
    name: asset.name,
    type: "audio" as const,
    url: asset.url,
    duration: asset.seconds,
  };
  const dragData: DragItemPayload = {
    kind: "media",
    media: payload as any,
    onDropMedia: (dragged, targetTrackId, clientX) => {
      onAddMediaClipAtClientX?.(dragged, targetTrackId, clientX);
    },
  };
  const { attributes, listeners, setNodeRef } = useDraggable({
    id: `audio-${asset.id}`,
    data: dragData,
  });

  return (
    <div
      ref={setNodeRef}
      draggable={false}
      {...attributes}
      {...listeners}
      className="group flex items-center gap-2.5 p-2 rounded-lg bg-[#14151a] border border-[#24252d] hover:border-[#3a3d4d] cursor-grab active:cursor-grabbing select-none transition"
    >
      <button
        type="button"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={() => onTogglePreview(asset)}
        title={isPlaying ? "Stop preview" : "Preview sound"}
        className={`w-7 h-7 rounded-md flex items-center justify-center shrink-0 transition cursor-pointer ${
          isPlaying
            ? "bg-teal-500/20 text-teal-300 border border-teal-500/40"
            : "bg-[#1c1e26] text-zinc-300 hover:text-white"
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
          {asset.name}
        </div>
        <div className="flex items-center gap-1.5 text-[10px] font-mono text-zinc-400">
          <span className="inline-flex items-center gap-0.5">
            {isMusic ? (
              <Music className="w-2.5 h-2.5 text-teal-400" />
            ) : (
              <Sparkles className="w-2.5 h-2.5 text-zinc-400" />
            )}
            {isMusic ? "Music" : "Effect"}
          </span>
          <span>·</span>
          <span className="tabular-nums">{formatSec(asset.seconds)}</span>
        </div>
      </div>

      <button
        type="button"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={() => onAddSoundAsset?.(asset, true)}
        title="Add to timeline"
        className="h-7 px-2.5 rounded-md bg-zinc-200 hover:bg-white text-zinc-950 text-[10px] font-semibold flex items-center gap-1 shrink-0 transition cursor-pointer"
      >
        <Plus className="w-3 h-3" strokeWidth={1.5} />
        <span>Add</span>
      </button>
    </div>
  );
}


interface DraggableOnlineAudioRowProps {
  asset: StockMediaAsset;
  isPlaying: boolean;
  isImporting: boolean;
  onTogglePreview: (asset: SoundAsset) => void;
  onImportStockAsset?: (asset: StockMediaAsset, addToTimeline?: boolean) => Promise<void>;
  onSetImportingId: (id: string | null) => void;
  onAddMediaClipAtClientX?: (m: any, trackId: string, clientX: number) => void;
}

function DraggableOnlineAudioRow({
  asset,
  isPlaying,
  isImporting,
  onTogglePreview,
  onImportStockAsset,
  onSetImportingId,
  onAddMediaClipAtClientX,
}: DraggableOnlineAudioRowProps) {
  const payload = {
    id: asset.id,
    name: asset.title,
    type: "audio" as const,
    url: asset.previewUrl || asset.downloadUrl || "",
    duration: asset.duration || 5,
  };
  const dragData: DragItemPayload = {
    kind: "media",
    media: payload as any,
    onDropMedia: (dragged, targetTrackId, clientX) => {
      onAddMediaClipAtClientX?.(dragged, targetTrackId, clientX);
    },
  };
  const { attributes, listeners, setNodeRef } = useDraggable({
    id: `online-audio-${asset.id}`,
    data: dragData,
    disabled: !payload.url,
  });

  return (
    <div
      ref={setNodeRef}
      draggable={false}
      {...attributes}
      {...listeners}
      className={`flex items-center gap-2.5 p-2 rounded-lg bg-[#14151a] border border-[#24252d] hover:border-[#3a3d4d] select-none transition ${
        payload.url ? "cursor-grab active:cursor-grabbing" : ""
      }`}
    >
      <button
        type="button"
        disabled={!asset.previewUrl}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={() =>
          onTogglePreview({
            id: asset.id,
            name: asset.title,
            group: "music",
            popular: false,
            seconds: asset.duration || 5,
            url: asset.previewUrl || "",
            tags: [],
          })
        }
        className={`w-7 h-7 rounded-md flex items-center justify-center shrink-0 transition cursor-pointer ${
          isPlaying
            ? "bg-teal-500/20 text-teal-300 border border-teal-500/40"
            : "bg-[#1c1e26] text-zinc-300 hover:text-white"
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
        <div className="flex items-center gap-1.5 text-[10px] font-mono text-zinc-400">
          <span className="uppercase">{asset.category === "music" ? "Music" : "FX"}</span>
          <span>·</span>
          <span>{asset.source}</span>
          {asset.duration ? <span>· {formatSec(asset.duration)}</span> : null}
        </div>
      </div>

      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          disabled={isImporting || !asset.downloadUrl}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={async () => {
            if (!onImportStockAsset) return;
            onSetImportingId(asset.id);
            try {
              await onImportStockAsset(asset, false);
            } finally {
              onSetImportingId(null);
            }
          }}
          title="Save to Audio Library"
          className="h-7 px-2 rounded-md bg-[#1c1e26] hover:bg-[#262934] border border-[#2f323f] disabled:opacity-40 text-zinc-200 text-[10px] font-medium flex items-center gap-1 transition cursor-pointer"
        >
          <Download className="w-3 h-3" strokeWidth={1.5} />
          <span>Save</span>
        </button>
        <button
          type="button"
          disabled={isImporting || !asset.downloadUrl}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={async () => {
            if (!onImportStockAsset) return;
            onSetImportingId(asset.id);
            try {
              await onImportStockAsset(asset, true);
            } finally {
              onSetImportingId(null);
            }
          }}
          title="Save & Add to Timeline"
          className="h-7 px-2 rounded-md bg-zinc-200 hover:bg-white disabled:opacity-40 text-zinc-950 text-[10px] font-semibold flex items-center gap-1 transition cursor-pointer"
        >
          <Plus className="w-3 h-3" strokeWidth={1.5} />
          <span>{isImporting ? "..." : "Add"}</span>
        </button>
      </div>
    </div>
  );
}
