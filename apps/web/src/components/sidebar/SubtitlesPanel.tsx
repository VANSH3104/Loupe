import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Download,
  Keyboard,
  Languages,
  List,
  Loader2,
  Mic,
  Play,
  Plus,
  Replace,
  Trash2,
  Type,
  Upload,
  User,
  X,
} from "lucide-react";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  copyFileToLoupe,
  listTranscriptsInLoupe,
  persistMediaToLoupeBundle,
  persistTranscriptToLoupe,
  sanitizeBundleFilename,
  type BundleTranscriptRecord,
} from "@/lib/loupe-bundle-fs";
import {
  CAPTION_PRESET_CATEGORIES,
  exportCaptionPresetsJson,
  importCaptionPresetsJson,
  listCaptionPresets,
  registerCustomCaptionPreset,
  type CaptionBackgroundMode,
  type CaptionEntranceMode,
  type CaptionExitMode,
  type CaptionHighlightMode,
  type CaptionPresetCategory,
  type ExtendedCaptionPreset,
} from "@/lib/caption-presets-registry";
import { EDITOR_FONT_FAMILIES } from "@/lib/text-animations";
import { isDesktopApp } from "@/lib/platform";
import { transcribeMediaInBrowser } from "@/lib/browser-whisper";
import { getStoredUserSettings } from "@/lib/ai-service";
import {
  exportCuesToAss,
  exportCuesToSrt,
  exportCuesToVtt,
  groupWordsIntoCues,
  isFillerWord,
  parseSrtToCues,
  translateCaptionCues,
  type CaptionCue,
  type CaptionStyleId,
  type TimeRange,
  type TranscriptWord,
} from "@/lib/captions-engine";
import type { TimelineClip } from "@/types/editor";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

export interface SubtitlesPanelProps {
  activeClip?: TimelineClip | null;
  currentTime?: number;
  captionCues?: CaptionCue[];
  transcriptWords?: TranscriptWord[];
  captionStyleId?: CaptionStyleId;
  onChangeCaptionStyle?: (styleId: CaptionStyleId) => void;
  onSetTranscriptData?: (words: TranscriptWord[], cues: CaptionCue[]) => void;
  onApplyTranscriptKeepRanges?: (
    keepRanges: TimeRange[],
    reTimedCues: CaptionCue[]
  ) => void;
  onSeekToTime?: (timeSec: number) => void;
  onConvertCaptionsToTextClips?: (cues: CaptionCue[], styleId: CaptionStyleId) => void;
}

const SAMPLE_TRANSCRIPT_WORDS: TranscriptWord[] = [
  { text: "Welcome", start: 0.0, end: 0.45 },
  { text: "to", start: 0.48, end: 0.62 },
  { text: "um", start: 0.68, end: 0.98, isFiller: true },
  { text: "Loupe", start: 1.05, end: 1.42 },
  { text: "Studio.", start: 1.45, end: 1.92 },
  { text: "Let's", start: 2.95, end: 3.25 },
  { text: "uh", start: 3.3, end: 3.55, isFiller: true },
  { text: "cut", start: 3.6, end: 3.85 },
  { text: "the", start: 3.88, end: 4.02 },
  { text: "pauses", start: 4.05, end: 4.48 },
  { text: "cleanly.", start: 4.52, end: 5.0 },
];

function formatCueTime(sec: number): string {
  const clamped = Math.max(0, sec);
  const mins = Math.floor(clamped / 60);
  const secs = Math.floor(clamped % 60);
  const frames = Math.floor((clamped % 1) * 30);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}:${String(frames).padStart(2, "0")}`;
}

function wordsFromPlainText(raw: string): TranscriptWord[] {
  const tokens = raw
    .trim()
    .split(/\s+/)
    .filter((t) => t.length > 0);
  let t = 0;
  return tokens.map((text) => {
    const dur = Math.max(0.24, Math.min(0.75, text.length * 0.065));
    const word: TranscriptWord = {
      text,
      start: Number(t.toFixed(2)),
      end: Number((t + dur).toFixed(2)),
      isFiller: isFillerWord(text),
    };
    t += dur + 0.05;
    return word;
  });
}

function triggerFileDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function SubtitlesPanel({
  activeClip = null,
  currentTime = 0,
  captionCues = [],
  captionStyleId = "clean",
  onChangeCaptionStyle,
  onSetTranscriptData,
  onSeekToTime,
}: SubtitlesPanelProps) {
  const [capTab, setCapTab] = useState<"presets" | "transcript">("presets");
  const [allPresets, setAllPresets] = useState<ExtendedCaptionPreset[]>(() =>
    listCaptionPresets()
  );
  const [presetSearch, setPresetSearch] = useState("");
  const [activePresetCategoryPage, setActivePresetCategoryPage] =
    useState<CaptionPresetCategory | null>(null);
  const [showPresetAdvanced, setShowPresetAdvanced] = useState(false);
  const [optEntrance, setOptEntrance] = useState<CaptionEntranceMode>("pop");
  const [optHighlight, setOptHighlight] = useState<CaptionHighlightMode>("current-word");
  const [optUppercase, setOptUppercase] = useState(false);
  const [optFont, setOptFont] = useState<string>(EDITOR_FONT_FAMILIES[0].family);
  const [optBackground, setOptBackground] = useState<CaptionBackgroundMode>("none");
  const [optExit, setOptExit] = useState<CaptionExitMode>("fade");
  const [presetJsonDraft, setPresetJsonDraft] = useState("");
  const [copiedPresetJson, setCopiedPresetJson] = useState(false);
  const [savedPresetToast, setSavedPresetToast] = useState(false);
  const presetImportRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const sync = () => setAllPresets(listCaptionPresets());
    window.addEventListener("custom-caption-presets-updated", sync);
    return () => window.removeEventListener("custom-caption-presets-updated", sync);
  }, []);

  const activePresetObj = useMemo(
    () => allPresets.find((p) => p.id === captionStyleId) ?? allPresets[0],
    [allPresets, captionStyleId]
  );

  useEffect(() => {
    if (activePresetObj) {
      setOptEntrance(activePresetObj.entrance ?? "pop");
      setOptHighlight(activePresetObj.highlightMode ?? "none");
      setOptUppercase(Boolean(activePresetObj.uppercase));
      setOptFont(activePresetObj.fontFamily || EDITOR_FONT_FAMILIES[0].family);
      setOptBackground(activePresetObj.backgroundMode ?? "none");
      setOptExit(activePresetObj.exitMode ?? "fade");
      setPresetJsonDraft(
        activePresetObj.code ||
          `function renderCaption(ctx) {
  const p = ctx.easeOut(ctx.clamp(ctx.progress * 2.5));
  return {
    color: "${activePresetObj.color}",
    highlight: "${activePresetObj.highlightColor}",
    scale: ${activePresetObj.animation === "pop" ? "0.92 + 0.08 * p" : "1.0"},
    opacity: p,
    behindSubject: ${Boolean(activePresetObj.behindSubject)},
  };
}`
      );
    }
  }, [activePresetObj]);

  const [manualText, setManualText] = useState("");
  const [showManualLoader, setShowManualLoader] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [transcribeStatus, setTranscribeStatus] = useState<string | null>(null);
  const [transcribeError, setTranscribeError] = useState<string | null>(null);
  const [bundleTranscripts, setBundleTranscripts] = useState<BundleTranscriptRecord[]>([]);

  useEffect(() => {
    let cancelled = false;
    const syncTranscriptsFromDisk = async () => {
      const records = await listTranscriptsInLoupe();
      if (cancelled) return;
      setBundleTranscripts(records);
      if (captionCues.length === 0) {
        const doneRecord = records.find((r) => r.status === "done" && r.data && Array.isArray((r.data as any).words));
        if (doneRecord) {
          const d = doneRecord.data as { words: TranscriptWord[]; cues?: CaptionCue[] };
          const cues = Array.isArray(d.cues) && d.cues.length > 0 ? d.cues : groupWordsIntoCues(d.words);
          onSetTranscriptData?.(d.words, cues);
        }
      }
    };
    void syncTranscriptsFromDisk();
    const timer = setInterval(() => {
      void syncTranscriptsFromDisk();
    }, 3000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [captionCues.length, onSetTranscriptData]);

  const [translateLang, setTranslateLang] = useState("Hindi");
  const [isTranslating, setIsTranslating] = useState(false);
  const [findText, setFindText] = useState("");
  const [replaceText, setReplaceText] = useState("");
  const [bottomDrawer, setBottomDrawer] = useState<"export" | "translate" | "replace" | null>(null);
  const srtInputRef = useRef<HTMLInputElement | null>(null);

  const syncWordsFromCues = (cues: CaptionCue[]) => {
    const nextWords: TranscriptWord[] = cues.flatMap((c) => {
      if (c.words && c.words.length > 0) return c.words;
      const tokens = c.text.split(/\s+/).filter(Boolean);
      const dur = Math.max(0.2, c.end - c.start);
      const step = dur / Math.max(1, tokens.length);
      return tokens.map((tok, i) => ({
        text: tok,
        start: Number((c.start + i * step).toFixed(3)),
        end: Number((c.start + (i + 1) * step).toFixed(3)),
        isFiller: isFillerWord(tok),
      }));
    });
    onSetTranscriptData?.(nextWords, cues);
  };

  const handleLoadSampleTranscript = () => {
    setTranscribeError(null);
    const cues = groupWordsIntoCues(SAMPLE_TRANSCRIPT_WORDS);
    onSetTranscriptData?.(SAMPLE_TRANSCRIPT_WORDS, cues);
    setShowManualLoader(false);
  };

  const handleLoadManualTranscript = () => {
    const words = wordsFromPlainText(manualText);
    if (words.length === 0) {
      setTranscribeError("Enter some transcript text first.");
      return;
    }
    setTranscribeError(null);
    const cues = groupWordsIntoCues(words);
    onSetTranscriptData?.(words, cues);
    setManualText("");
    setShowManualLoader(false);
  };

  const handleAutoTranscribe = async () => {
    setTranscribeError(null);
    setTranscribeStatus(null);
    const filePath = activeClip?.filePath;
    const mediaUrl = activeClip?.url;
    const transcriptAssetKey = activeClip?.id || "timeline";
    await persistTranscriptToLoupe(transcriptAssetKey, { words: [], cues: [] }, { status: "pending", origin: "user" });

    if (isDesktopApp() && filePath) {
      setIsTranscribing(true);
      setTranscribeStatus("Running local Whisper...");
      void persistTranscriptToLoupe(transcriptAssetKey, { words: [], cues: [] }, { status: "running", origin: "user" });
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        const result = await invoke<{
          words?: Array<{
            text: string;
            start: number;
            end: number;
            confidence?: number;
            isFiller?: boolean;
            is_filler?: boolean;
          }>;
          cues?: CaptionCue[];
          warning?: string | null;
        }>("transcribe_media_file", { filePath });

        const isPlaceholderOnly = Boolean(
          result.warning &&
            (result.warning.includes("silencedetect") || result.warning.includes("not found"))
        );

        if (!isPlaceholderOnly && (result.words?.length ?? 0) > 0) {
          const normalizedWords: TranscriptWord[] = (result.words ?? []).map((w) => ({
            text: w.text,
            start: w.start,
            end: w.end,
            confidence: w.confidence,
            isFiller: Boolean(w.isFiller ?? w.is_filler ?? isFillerWord(w.text)),
          }));
          const cues =
            result.cues && result.cues.length > 0
              ? result.cues.map((cue) => ({
                  ...cue,
                  words: (cue.words ?? []).map((w: any) => ({
                    text: w.text,
                    start: w.start,
                    end: w.end,
                    confidence: w.confidence,
                    isFiller: Boolean(w.isFiller ?? w.is_filler ?? isFillerWord(w.text)),
                  })),
                }))
              : groupWordsIntoCues(normalizedWords);
          onSetTranscriptData?.(normalizedWords, cues);
          void persistTranscriptToLoupe(
            activeClip?.id || "timeline",
            { words: normalizedWords, cues }
          );
          setTranscribeStatus(null);
          return;
        }
      } catch {
        // Fall through to zero-config in-browser Whisper
      } finally {
        setIsTranscribing(false);
      }
    }

    if (mediaUrl) {
      setIsTranscribing(true);
      try {
        let extractedMp3Url: string | undefined;
        console.info("[SubtitlesPanel] auto-transcribe start:", {
          clipId: activeClip?.id,
          filePath,
          mediaUrl: mediaUrl.slice(0, 80),
          isTauri: typeof window !== "undefined" && Boolean((window as any).__TAURI_INTERNALS__),
        });
        if (typeof window !== "undefined" && (window as any).__TAURI_INTERNALS__) {
          try {
            let resolvedPath = filePath;
            if (!resolvedPath && mediaUrl.startsWith("blob:")) {
              const blobRes = await fetch(mediaUrl);
              if (blobRes.ok) {
                const blob = await blobRes.blob();
                const ext = blob.type.includes("quicktime") ? "mov" : "mp4";
                resolvedPath =
                  (await persistMediaToLoupeBundle(
                    activeClip?.id || "media",
                    `${activeClip?.name || "source"}.${ext}`,
                    { blob }
                  )) || "";
                console.info("[SubtitlesPanel] persisted blob to .loupe:", resolvedPath);
              }
            }
            if (resolvedPath) {
              const { convertFileSrc, invoke } = await import("@tauri-apps/api/core");
              const mp3Path = await invoke<string>("extract_audio_to_mp3", { filePath: resolvedPath });
              console.info("[SubtitlesPanel] extract_audio_to_mp3 result:", mp3Path);
              if (mp3Path) {
                const audioKey = sanitizeBundleFilename(activeClip?.id || "audio", "audio").replace(/#/g, "_");
                const copiedPath = await copyFileToLoupe(mp3Path, `cache/audio/${audioKey}/extract.mp3`);
                const safeMp3Path = copiedPath || mp3Path;
                extractedMp3Url = convertFileSrc(safeMp3Path).replace(/#/g, "%23");
                console.info("[SubtitlesPanel] extractedMp3Url:", { copiedPath, safeMp3Path, extractedMp3Url });
              }
            }
          } catch (extractErr) {
            console.warn("[SubtitlesPanel] extract_audio_to_mp3 failed:", extractErr);
          }
        }
        const timelineOffset = Math.max(0, (activeClip?.start ?? 0) - (activeClip?.offset ?? 0));
        const candidates = [extractedMp3Url, mediaUrl].filter(
          (u, idx, arr): u is string => Boolean(u) && arr.indexOf(u) === idx
        );
        let words: TranscriptWord[] = [];
        let lastErr: unknown = null;
        for (const candidate of candidates) {
          try {
            console.info("[SubtitlesPanel] trying transcribeMediaInBrowser:", candidate.slice(0, 80));
            words = await transcribeMediaInBrowser(candidate, timelineOffset, setTranscribeStatus);
            if (words.length > 0) break;
          } catch (err) {
            console.warn("[SubtitlesPanel] candidate failed:", { candidate: candidate.slice(0, 80), err });
            lastErr = err;
          }
        }
        if (words.length === 0 && lastErr) {
          throw lastErr;
        }
        if (words.length > 0) {
          const cues = groupWordsIntoCues(words);
          onSetTranscriptData?.(words, cues);
          void persistTranscriptToLoupe(
            transcriptAssetKey,
            { words, cues },
            { status: "done", origin: "user" }
          );
          setTranscribeStatus(null);
          return;
        }
        void persistTranscriptToLoupe(
          transcriptAssetKey,
          { error: "No speech detected in the active clip." },
          { status: "failed", origin: "user" }
        );
        setTranscribeError("No speech detected in the active clip.");
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Could not transcribe active clip audio.";
        void persistTranscriptToLoupe(
          transcriptAssetKey,
          { error: msg },
          { status: "failed", origin: "user" }
        );
        setTranscribeError(msg);
      } finally {
        setIsTranscribing(false);
        setTranscribeStatus(null);
      }
    } else {
      setTranscribeError("Add a video or audio clip to the timeline first.");
    }

    setShowManualLoader(true);
  };

  const handleUploadSrt = async (file: File | undefined) => {
    if (!file) return;
    const raw = await file.text();
    const cues = parseSrtToCues(raw);
    if (cues.length === 0) {
      setTranscribeError("No valid subtitle cues found in file.");
      return;
    }
    setTranscribeError(null);
    syncWordsFromCues(cues);
  };

  const handleUpdateCueText = (cueId: string, nextText: string) => {
    const nextCues = captionCues.map((c) =>
      c.id === cueId ? { ...c, text: nextText, words: undefined } : c
    );
    syncWordsFromCues(nextCues);
  };

  const handleDeleteCue = (cueId: string) => {
    const nextCues = captionCues.filter((c) => c.id !== cueId);
    syncWordsFromCues(nextCues);
  };

  const handleAddCue = () => {
    const lastEnd = captionCues.length > 0 ? captionCues[captionCues.length - 1].end : currentTime;
    const start = Number(Math.max(currentTime, lastEnd).toFixed(2));
    const newCue: CaptionCue = {
      id: `cue_${Date.now()}`,
      start,
      end: Number((start + 2.5).toFixed(2)),
      text: "New caption line",
    };
    syncWordsFromCues([...captionCues, newCue]);
  };

  const handleTranslateAll = async () => {
    if (captionCues.length === 0 || isTranslating) return;
    setIsTranslating(true);
    setTranscribeError(null);
    try {
      const translated = await translateCaptionCues(
        captionCues,
        translateLang,
        getStoredUserSettings()
      );
      syncWordsFromCues(translated);
    } catch (err) {
      setTranscribeError(err instanceof Error ? err.message : "Translation failed.");
    } finally {
      setIsTranslating(false);
    }
  };

  const handleReplaceAll = () => {
    if (!findText.trim() || captionCues.length === 0) return;
    const escaped = findText.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(escaped, "gi");
    const nextCues = captionCues.map((c) => ({
      ...c,
      text: c.text.replace(regex, replaceText),
      words: undefined,
    }));
    syncWordsFromCues(nextCues);
  };

  return (
    <TooltipProvider delay={200}>
      <div className="flex-1 flex flex-col min-h-0 bg-[#0e0f13]">
        {/* Top Switcher: Presets | Transcript */}
        <div className="p-3 border-b border-[#24252d] bg-[#0e0f13] shrink-0">
          <Tabs
            value={capTab}
            onValueChange={(v) => setCapTab(v as "presets" | "transcript")}
          >
            <TabsList className="grid grid-cols-2 w-full h-8 p-0.5 rounded-lg bg-[#14151a] border border-[#24252d]">
              <TabsTrigger
                value="presets"
                className="flex items-center justify-center gap-1.5 py-1 px-2 rounded-md text-[11px] font-medium text-zinc-400 hover:text-zinc-200 data-active:bg-[#24252d] data-active:text-zinc-100 cursor-pointer"
              >
                <Type className="w-3.5 h-3.5 shrink-0" />
                <span>Presets</span>
              </TabsTrigger>
              <TabsTrigger
                value="transcript"
                className="flex items-center justify-center gap-1.5 py-1 px-2 rounded-md text-[11px] font-medium text-zinc-400 hover:text-zinc-200 data-active:bg-[#24252d] data-active:text-zinc-100 cursor-pointer"
              >
                <List className="w-3.5 h-3.5 shrink-0" />
                <span>Transcript</span>
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </div>

        {capTab === "presets" ? (
          <div className="flex-1 overflow-y-auto p-3 space-y-4 custom-scrollbar">
            {/* Search + Import/Export JSON */}
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={presetSearch}
                onChange={(e) => setPresetSearch(e.target.value)}
                onKeyDown={(e) => e.stopPropagation()}
                placeholder="Search presets"
                className="flex-1 h-8 rounded-lg bg-[#14151a] border border-[#24252d] px-2.5 text-xs text-zinc-200 placeholder:text-zinc-500 focus:outline-none focus:border-zinc-500"
              />
              <input
                ref={presetImportRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  try {
                    importCaptionPresetsJson(await file.text());
                    setAllPresets(listCaptionPresets());
                  } catch {
                    // ignore invalid JSON
                  }
                }}
              />
              <button
                type="button"
                onClick={() => presetImportRef.current?.click()}
                title="Import Caption Presets JSON"
                className="h-8 px-2 rounded-lg bg-[#14151a] border border-[#24252d] hover:border-zinc-500 text-zinc-300 hover:text-white flex items-center cursor-pointer"
              >
                <Upload className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => {
                  triggerFileDownload(
                    "loupe-caption-presets.json",
                    exportCaptionPresetsJson(),
                    "application/json;charset=utf-8"
                  );
                }}
                title="Export Custom Caption Presets JSON"
                className="h-8 px-2 rounded-lg bg-[#14151a] border border-[#24252d] hover:border-zinc-500 text-zinc-300 hover:text-white flex items-center cursor-pointer"
              >
                <Download className="w-3 h-3" />
              </button>
            </div>

            {activePresetCategoryPage && (
              <div className="flex items-center justify-between pb-1 border-b border-[#24252d]">
                <button
                  type="button"
                  onClick={() => setActivePresetCategoryPage(null)}
                  className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-300 hover:text-white cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>
                    {CAPTION_PRESET_CATEGORIES.find((c) => c.id === activePresetCategoryPage)?.label}
                  </span>
                </button>
                <span className="text-[10px] text-zinc-500">All Presets</span>
              </div>
            )}

            {CAPTION_PRESET_CATEGORIES.filter(
              (cat) => !activePresetCategoryPage || cat.id === activePresetCategoryPage
            ).map((cat) => {
              const q = presetSearch.trim().toLowerCase();
              const items = allPresets.filter(
                (p) =>
                  p.category === cat.id &&
                  (!q || p.name.toLowerCase().includes(q))
              );
              if (items.length === 0) return null;
              const isDrilldown = activePresetCategoryPage === cat.id;
              const visibleItems = isDrilldown || q ? items : items.slice(0, 6);

              return (
                <div key={cat.id} className="space-y-2">
                  {!isDrilldown && (
                    <div className="flex items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] font-semibold text-zinc-200">
                          {cat.label}
                        </span>
                        {cat.badge && (
                          <span className="px-1.5 py-0.5 rounded bg-[#1f212b] border border-[#2d303d] text-[9px] font-mono text-zinc-300">
                            {cat.badge}
                          </span>
                        )}
                      </div>
                      {items.length > 6 && !q && (
                        <button
                          type="button"
                          onClick={() => setActivePresetCategoryPage(cat.id)}
                          className="text-[10.5px] font-medium text-zinc-400 hover:text-zinc-100 transition cursor-pointer"
                        >
                          Show all ({items.length})
                        </button>
                      )}
                    </div>
                  )}

                  <div className="grid grid-cols-3 gap-2">
                    {visibleItems.map((preset) => {
                      const isActive = captionStyleId === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => onChangeCaptionStyle?.(preset.id)}
                          className={`group relative flex flex-col overflow-hidden rounded-xl border transition cursor-pointer text-left ${
                            isActive
                              ? "border-zinc-200 ring-1 ring-white/40 bg-[#1a1c24]"
                              : "border-[#24252d] bg-[#14151a] hover:border-[#3a3d4d]"
                          }`}
                        >
                          {isActive && (
                            <span className="absolute top-1.5 right-1.5 z-20 w-4 h-4 rounded-full bg-white text-black flex items-center justify-center shadow">
                              <Check className="w-2.5 h-2.5 stroke-[3]" />
                            </span>
                          )}

                          {cat.id === "behind-subject" ? (
                            <div
                              className="aspect-[3/4] w-full relative overflow-hidden flex items-center justify-center p-1.5"
                              style={{
                                background:
                                  preset.previewBg ||
                                  "linear-gradient(135deg, #27272a, #09090b)",
                              }}
                            >
                              {/* Background Caption Text */}
                              <span
                                className={`whitespace-pre-line text-center leading-[0.95] font-extrabold select-none z-0 ${
                                  preset.uppercase ? "uppercase" : ""
                                }`}
                                style={{
                                  fontFamily: preset.fontFamily,
                                  color: preset.color,
                                  backgroundColor:
                                    preset.backgroundColor !== "rgba(0, 0, 0, 0)"
                                      ? preset.backgroundColor
                                      : undefined,
                                  padding:
                                    preset.backgroundColor !== "rgba(0, 0, 0, 0)"
                                      ? "2px 4px"
                                      : undefined,
                                  borderRadius: "4px",
                                  fontSize: "13px",
                                  textShadow: `0 1px 6px ${preset.outlineColor}`,
                                }}
                              >
                                {preset.previewText || "CAPTION"}
                              </span>
                              {/* Foreground Subject Silhouette */}
                              <div className="absolute inset-x-0 bottom-0 h-[56%] flex items-end justify-center pointer-events-none z-10">
                                <User className="w-10 h-10 text-zinc-900/90 fill-zinc-800/95 drop-shadow-[0_-2px_6px_rgba(0,0,0,0.65)]" />
                              </div>
                              <div className="absolute inset-x-0 bottom-0 h-6 bg-gradient-to-t from-black/80 to-transparent z-10" />
                              <span className="absolute bottom-1 left-1.5 right-1.5 z-20 text-[10px] font-medium text-white truncate">
                                {preset.name}
                              </span>
                            </div>
                          ) : (
                            <>
                              <div className="h-16 w-full bg-[#191a22] flex items-center justify-center p-1.5 overflow-hidden">
                                <span
                                  className={`whitespace-pre-line text-center leading-tight line-clamp-2 ${
                                    preset.uppercase ? "uppercase" : ""
                                  }`}
                                  style={{
                                    fontFamily: preset.fontFamily,
                                    fontWeight: preset.fontWeight,
                                    color: preset.color,
                                    backgroundColor:
                                      preset.backgroundColor !== "rgba(0, 0, 0, 0)"
                                        ? preset.backgroundColor
                                        : undefined,
                                    padding:
                                      preset.backgroundColor !== "rgba(0, 0, 0, 0)"
                                        ? "2px 5px"
                                        : undefined,
                                    borderRadius: "4px",
                                    fontSize: "11px",
                                    textShadow: `0 1px 3px ${preset.outlineColor}`,
                                  }}
                                >
                                  {preset.previewText || "Quick brown fox"}
                                </span>
                              </div>
                              <div className="w-full px-1.5 py-1 border-t border-[#24252d] bg-[#14151a] text-left">
                                <span className="text-[10px] font-medium text-zinc-200 truncate block">
                                  {preset.name}
                                </span>
                              </div>
                            </>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}

            {/* Collapsible Advanced Options (Editable Caption Preset JSON/Config) */}
            <div className="rounded-xl bg-[#14151a] border border-[#24252d] overflow-hidden">
              <button
                type="button"
                onClick={() => setShowPresetAdvanced((v) => !v)}
                className="w-full px-3 py-2 flex items-center justify-between text-[11px] font-medium text-zinc-300 hover:text-white cursor-pointer"
              >
                <span className="flex items-center gap-1.5">
                  {showPresetAdvanced ? (
                    <ChevronDown className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5" />
                  )}
                  Advanced Options
                </span>
                <Code2 className="w-3.5 h-3.5 text-zinc-500" />
              </button>
              {showPresetAdvanced && (
                <div className="px-3 pb-3 pt-2 border-t border-[#24252d] space-y-2.5">
                  {/* Independent Composable Options */}
                  <div className="grid grid-cols-2 gap-1.5">
                    <div className="space-y-1">
                      <span className="text-[10px] text-zinc-400 block">Entrance</span>
                      <select
                        value={optEntrance}
                        onChange={(e) => setOptEntrance(e.target.value as CaptionEntranceMode)}
                        className="w-full h-7 rounded-md bg-[#0e0f13] border border-[#24252d] px-1.5 text-[10.5px] text-zinc-200 focus:outline-none"
                      >
                        <option value="fade">Fade</option>
                        <option value="slide">Slide</option>
                        <option value="pop">Pop</option>
                        <option value="blur">Blur</option>
                        <option value="typewriter">Typewriter</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[10px] text-zinc-400 block">Highlight Mode</span>
                      <select
                        value={optHighlight}
                        onChange={(e) => setOptHighlight(e.target.value as CaptionHighlightMode)}
                        className="w-full h-7 rounded-md bg-[#0e0f13] border border-[#24252d] px-1.5 text-[10.5px] text-zinc-200 focus:outline-none"
                      >
                        <option value="none">None</option>
                        <option value="current-word">Current Word</option>
                        <option value="keywords">Keywords (AI)</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[10px] text-zinc-400 block">Background</span>
                      <select
                        value={optBackground}
                        onChange={(e) => setOptBackground(e.target.value as CaptionBackgroundMode)}
                        className="w-full h-7 rounded-md bg-[#0e0f13] border border-[#24252d] px-1.5 text-[10.5px] text-zinc-200 focus:outline-none"
                      >
                        <option value="none">None</option>
                        <option value="box">Box</option>
                        <option value="highlighter">Highlighter</option>
                        <option value="outline">Outline</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[10px] text-zinc-400 block">Exit</span>
                      <select
                        value={optExit}
                        onChange={(e) => setOptExit(e.target.value as CaptionExitMode)}
                        className="w-full h-7 rounded-md bg-[#0e0f13] border border-[#24252d] px-1.5 text-[10.5px] text-zinc-200 focus:outline-none"
                      >
                        <option value="fade">Fade</option>
                        <option value="cut">Cut</option>
                        <option value="slide">Slide</option>
                      </select>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <select
                      value={optFont}
                      onChange={(e) => setOptFont(e.target.value)}
                      className="flex-1 h-7 rounded-md bg-[#0e0f13] border border-[#24252d] px-1.5 text-[10.5px] text-zinc-200 focus:outline-none"
                    >
                      {EDITOR_FONT_FAMILIES.map((f) => (
                        <option key={f.id} value={f.family}>
                          {f.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => setOptUppercase((u) => !u)}
                      className={`h-7 px-2 rounded-md border text-[10px] font-semibold transition cursor-pointer ${
                        optUppercase
                          ? "bg-[#24252d] border-[#3a3d4d] text-zinc-100"
                          : "bg-[#0e0f13] border-[#24252d] text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      AA
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-mono text-zinc-400 truncate">
                      {activePresetObj?.name || "Preset"} (Editable Function)
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          if (!activePresetObj) return;
                          const saved = registerCustomCaptionPreset({
                            ...activePresetObj,
                            id: undefined,
                            name: `${activePresetObj.name} (Custom)`,
                            category: "custom",
                            entrance: optEntrance,
                            highlightMode: optHighlight,
                            uppercase: optUppercase,
                            fontFamily: optFont,
                            backgroundMode: optBackground,
                            backgroundColor:
                              optBackground === "box"
                                ? "rgba(15, 23, 42, 0.85)"
                                : optBackground === "highlighter"
                                ? "#A3E635"
                                : "rgba(0, 0, 0, 0)",
                            exitMode: optExit,
                            animation:
                              optEntrance === "pop"
                                ? "pop"
                                : optEntrance === "slide"
                                ? "slide-up"
                                : "fade",
                            code: presetJsonDraft,
                            source: "user",
                          });
                          setAllPresets(listCaptionPresets());
                          onChangeCaptionStyle?.(saved.id);
                          setSavedPresetToast(true);
                          setTimeout(() => setSavedPresetToast(false), 1400);
                        }}
                        className="px-2 py-0.5 rounded-md bg-zinc-100 hover:bg-white text-[10px] font-medium text-[#0e0f13] transition cursor-pointer"
                      >
                        {savedPresetToast ? "Saved" : "Save Custom"}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(presetJsonDraft);
                            setCopiedPresetJson(true);
                            setTimeout(() => setCopiedPresetJson(false), 1200);
                          } catch {
                            // ignore
                          }
                        }}
                        className="px-2 py-0.5 rounded-md bg-[#0e0f13] border border-[#24252d] hover:border-[#3a3d4d] text-[10px] text-zinc-300 hover:text-white flex items-center gap-1 transition cursor-pointer"
                      >
                        {copiedPresetJson ? (
                          <Check className="w-2.5 h-2.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-2.5 h-2.5" />
                        )}
                        {copiedPresetJson ? "Copied" : "Copy"}
                      </button>
                    </div>
                  </div>
                  <textarea
                    rows={7}
                    value={presetJsonDraft}
                    spellCheck={false}
                    onChange={(e) => setPresetJsonDraft(e.target.value)}
                    onKeyDown={(e) => e.stopPropagation()}
                    className="w-full rounded-md bg-[#0b0c10] border border-[#24252d] p-2 font-mono text-[10px] leading-relaxed text-zinc-100 focus:outline-none focus:border-zinc-500 resize-y"
                  />
                </div>
              )}
            </div>
          </div>
        ) : (
          <>
            {/* TRANSCRIPT TAB (No "To Text" button — captions stay Caption nodes) */}
            <div className="p-3 border-b border-[#24252d] bg-[#0e0f13] space-y-2 shrink-0">
              <div className="grid grid-cols-3 gap-2">
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <button
                        type="button"
                        disabled={isTranscribing}
                        onClick={handleAutoTranscribe}
                        className="h-10 rounded-lg bg-[#14151a] hover:bg-[#1c1e26] border border-[#24252d] hover:border-[#3a3d4d] disabled:opacity-50 text-zinc-100 flex flex-col items-center justify-center gap-1 transition cursor-pointer"
                      >
                        {isTranscribing ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Mic className="w-3.5 h-3.5 text-zinc-300" />
                        )}
                        <span className="text-[10px] font-medium leading-none">Auto</span>
                      </button>
                    }
                  />
                  <TooltipContent side="bottom">Auto-transcribe speech</TooltipContent>
                </Tooltip>

                <Tooltip>
                  <TooltipTrigger
                    render={
                      <button
                        type="button"
                        onClick={() => setShowManualLoader((v) => !v)}
                        className={`h-10 rounded-lg border flex flex-col items-center justify-center gap-1 transition cursor-pointer ${
                          showManualLoader
                            ? "bg-[#24252d] border-[#3a3d4d] text-zinc-100"
                            : "bg-[#14151a] hover:bg-[#1c1e26] border-[#24252d] hover:border-[#3a3d4d] text-zinc-300 hover:text-zinc-100"
                        }`}
                      >
                        <Keyboard className="w-3.5 h-3.5" />
                        <span className="text-[10px] font-medium leading-none">Manual</span>
                      </button>
                    }
                  />
                  <TooltipContent side="bottom">Paste or load sample text</TooltipContent>
                </Tooltip>

                <Tooltip>
                  <TooltipTrigger
                    render={
                      <button
                        type="button"
                        onClick={() => srtInputRef.current?.click()}
                        className="h-10 rounded-lg bg-[#14151a] hover:bg-[#1c1e26] border border-[#24252d] hover:border-[#3a3d4d] text-zinc-300 hover:text-zinc-100 flex flex-col items-center justify-center gap-1 transition cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span className="text-[10px] font-medium leading-none">Import</span>
                      </button>
                    }
                  />
                  <TooltipContent side="bottom">Upload .SRT or .VTT</TooltipContent>
                </Tooltip>
              </div>

              <input
                ref={srtInputRef}
                type="file"
                accept=".srt,.vtt,text/plain"
                className="hidden"
                onChange={(e) => void handleUploadSrt(e.target.files?.[0])}
              />

              {isTranscribing && transcribeStatus && (
                <div className="text-[10px] text-zinc-400 font-mono truncate">
                  {transcribeStatus}
                </div>
              )}

              {transcribeError && (
                <div className="px-2 py-1.5 rounded bg-red-950/40 border border-red-500/30 text-[10px] text-red-300">
                  {transcribeError}
                </div>
              )}

              {showManualLoader && (
                <div className="pt-2 border-t border-[#24252d] space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] text-zinc-400">Paste transcript</span>
                    <button
                      type="button"
                      onClick={handleLoadSampleTranscript}
                      className="text-[10px] text-zinc-300 hover:text-white underline cursor-pointer"
                    >
                      Load sample
                    </button>
                  </div>
                  <textarea
                    rows={3}
                    value={manualText}
                    onChange={(e) => setManualText(e.target.value)}
                    onKeyDown={(e) => e.stopPropagation()}
                    placeholder="Paste spoken script here..."
                    className="w-full rounded-md bg-[#0e0f13] border border-[#24252d] p-2 text-[11px] text-white placeholder:text-zinc-600 focus:outline-none focus:border-zinc-500 resize-none"
                  />
                  <button
                    type="button"
                    onClick={handleLoadManualTranscript}
                    className="w-full py-1.5 rounded-md bg-[#24252d] hover:bg-[#2f313c] text-[11px] font-medium text-white transition cursor-pointer"
                  >
                    Generate Captions
                  </button>
                </div>
              )}
            </div>

            {/* Timestamped Editable Cue List */}
            <div className="flex-1 overflow-y-auto p-3 space-y-2 custom-scrollbar">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-zinc-400">
                  Captions ({captionCues.length})
                </span>
                {captionCues.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onSetTranscriptData?.([], [])}
                    className="text-[11px] text-zinc-500 hover:text-zinc-200 transition cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>

              {captionCues.map((cue) => {
                const isActive = currentTime >= cue.start && currentTime <= cue.end;
                return (
                  <div
                    key={cue.id}
                    className={`p-2.5 rounded-lg border transition space-y-1.5 ${
                      isActive
                        ? "bg-[#1a1c24] border-[#3a3d4d]"
                        : "bg-[#14151a] border-[#24252d] hover:border-[#323440]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onSeekToTime?.(cue.start)}
                        className={`inline-flex items-center gap-1.5 text-[10px] font-mono tabular-nums cursor-pointer ${
                          isActive ? "text-zinc-100 font-medium" : "text-zinc-500 hover:text-zinc-300"
                        }`}
                      >
                        {isActive && <span className="w-1.5 h-1.5 rounded-full bg-zinc-100" />}
                        {formatCueTime(cue.start)} - {formatCueTime(cue.end)}
                      </button>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onSeekToTime?.(cue.start)}
                          className="p-0.5 rounded text-zinc-400 hover:text-white cursor-pointer"
                        >
                          <Play className="w-3 h-3 fill-current" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteCue(cue.id)}
                          className="p-0.5 rounded text-zinc-500 hover:text-red-400 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                    <input
                      type="text"
                      value={cue.text}
                      onChange={(e) => handleUpdateCueText(cue.id, e.target.value)}
                      onKeyDown={(e) => e.stopPropagation()}
                      className="w-full bg-transparent text-xs text-zinc-100 focus:outline-none border-b border-transparent focus:border-zinc-600 pb-0.5"
                    />
                  </div>
                );
              })}

              <button
                type="button"
                onClick={handleAddCue}
                className="w-full py-2 rounded-lg bg-[#14151a] hover:bg-[#1b1c24] border border-dashed border-[#2c2e38] text-xs font-medium text-zinc-300 hover:text-white flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add
              </button>
            </div>

            {/* Full-Width Bottom Slider Drawer (Export / Translate / Find & Replace) */}
            {bottomDrawer && (
              <div className="w-full border-t border-[#24252d] bg-[#14151a] p-3 space-y-2.5 shrink-0 animate-in slide-in-from-bottom-2 duration-150">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-zinc-200">
                    {bottomDrawer === "export"
                      ? "Export captions"
                      : bottomDrawer === "translate"
                      ? "Translate captions"
                      : "Find and replace"}
                  </span>
                  <button
                    type="button"
                    onClick={() => setBottomDrawer(null)}
                    className="p-0.5 rounded text-zinc-500 hover:text-zinc-200 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                {bottomDrawer === "export" && (
                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        triggerFileDownload("captions.srt", exportCuesToSrt(captionCues), "text/plain;charset=utf-8")
                      }
                      className="py-1.5 rounded-md bg-[#0e0f13] border border-[#24252d] hover:border-zinc-500 text-xs font-medium text-zinc-200 cursor-pointer"
                    >
                      .SRT
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        triggerFileDownload("captions.vtt", exportCuesToVtt(captionCues), "text/vtt;charset=utf-8")
                      }
                      className="py-1.5 rounded-md bg-[#0e0f13] border border-[#24252d] hover:border-zinc-500 text-xs font-medium text-zinc-200 cursor-pointer"
                    >
                      .VTT
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        triggerFileDownload(
                          "captions.ass",
                          exportCuesToAss(captionCues, captionStyleId),
                          "text/plain;charset=utf-8"
                        )
                      }
                      className="py-1.5 rounded-md bg-[#0e0f13] border border-[#24252d] hover:border-zinc-500 text-xs font-medium text-zinc-200 cursor-pointer"
                    >
                      .ASS
                    </button>
                  </div>
                )}

                {bottomDrawer === "translate" && (
                  <div className="space-y-2">
                    <div className="grid grid-cols-3 gap-1 max-h-32 overflow-y-auto pr-0.5 custom-scrollbar">
                      {[
                        "Hindi",
                        "Marathi",
                        "Tamil",
                        "Telugu",
                        "Kannada",
                        "Malayalam",
                        "Bengali",
                        "Gujarati",
                        "Punjabi",
                        "Urdu",
                        "Odia",
                        "Assamese",
                        "Spanish",
                        "French",
                        "German",
                        "Portuguese",
                        "Arabic",
                        "Japanese",
                        "Korean",
                        "Mandarin",
                        "Indonesian",
                        "Turkish",
                        "Russian",
                      ].map((lang) => (
                        <button
                          key={lang}
                          type="button"
                          onClick={() => setTranslateLang(lang)}
                          className={`py-1 rounded-md text-[10.5px] border transition cursor-pointer ${
                            translateLang === lang
                              ? "bg-[#24252d] border-zinc-400 text-white font-medium"
                              : "bg-[#0e0f13] border-[#24252d] text-zinc-400 hover:text-zinc-200"
                          }`}
                        >
                          {lang}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      disabled={isTranslating}
                      onClick={handleTranslateAll}
                      className="w-full py-1.5 rounded-md bg-[#24252d] hover:bg-[#2e303b] border border-white/15 text-zinc-100 text-xs font-semibold disabled:opacity-50 transition cursor-pointer"
                    >
                      {isTranslating ? "Translating..." : `Translate to ${translateLang}`}
                    </button>
                  </div>
                )}

                {bottomDrawer === "replace" && (
                  <div className="space-y-2">
                    <div className="relative">
                      <input
                        type="text"
                        value={findText}
                        onChange={(e) => setFindText(e.target.value)}
                        onKeyDown={(e) => e.stopPropagation()}
                        placeholder="Find..."
                        className="w-full h-8 rounded-md bg-[#0e0f13] border border-[#24252d] px-2.5 pr-12 text-xs text-white placeholder:text-zinc-600 focus:outline-none focus:border-zinc-500"
                      />
                      <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-mono text-zinc-500">
                        {findText.trim()
                          ? `${captionCues.filter((c) => c.text.toLowerCase().includes(findText.trim().toLowerCase())).length} cues`
                          : "0/0"}
                      </span>
                    </div>
                    <input
                      type="text"
                      value={replaceText}
                      onChange={(e) => setReplaceText(e.target.value)}
                      onKeyDown={(e) => e.stopPropagation()}
                      placeholder="Replace with..."
                      className="w-full h-8 rounded-md bg-[#0e0f13] border border-[#24252d] px-2.5 text-xs text-white placeholder:text-zinc-600 focus:outline-none focus:border-zinc-500"
                    />
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        disabled={!findText.trim()}
                        onClick={handleReplaceAll}
                        className="px-3 py-1.5 rounded-md bg-[#24252d] hover:bg-[#2e303b] border border-white/15 disabled:opacity-40 text-xs font-medium text-zinc-100 transition cursor-pointer"
                      >
                        Replace all
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Bottom Bar: Download | Translate | Search & Replace */}
            <div className="px-3 py-2.5 border-t border-[#24252d] bg-[#14151a] flex items-center justify-end gap-1.5 shrink-0">
              <Tooltip>
                <TooltipTrigger
                  render={
                    <button
                      type="button"
                      disabled={captionCues.length === 0}
                      onClick={() => setBottomDrawer((d) => (d === "export" ? null : "export"))}
                      className={`h-8 w-8 rounded-lg border flex items-center justify-center transition cursor-pointer disabled:opacity-40 ${
                        bottomDrawer === "export"
                          ? "bg-[#24252d] border-[#3a3d4d] text-zinc-100"
                          : "bg-[#0e0f13] border-[#24252d] hover:border-[#3a3d4d] text-zinc-300 hover:text-zinc-100"
                      }`}
                    >
                      <Download className="w-4 h-4" />
                    </button>
                  }
                />
                <TooltipContent side="top">Download captions</TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger
                  render={
                    <button
                      type="button"
                      disabled={captionCues.length === 0}
                      onClick={() => setBottomDrawer((d) => (d === "translate" ? null : "translate"))}
                      className={`h-8 w-8 rounded-lg border flex items-center justify-center transition cursor-pointer disabled:opacity-40 ${
                        bottomDrawer === "translate"
                          ? "bg-[#24252d] border-[#3a3d4d] text-zinc-100"
                          : "bg-[#0e0f13] border-[#24252d] hover:border-[#3a3d4d] text-zinc-300 hover:text-zinc-100"
                      }`}
                    >
                      <Languages className="w-4 h-4" />
                    </button>
                  }
                />
                <TooltipContent side="top">Translate captions</TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger
                  render={
                    <button
                      type="button"
                      disabled={captionCues.length === 0}
                      onClick={() => setBottomDrawer((d) => (d === "replace" ? null : "replace"))}
                      className={`h-8 w-8 rounded-lg border flex items-center justify-center transition cursor-pointer disabled:opacity-40 ${
                        bottomDrawer === "replace"
                          ? "bg-[#24252d] border-[#3a3d4d] text-zinc-100"
                          : "bg-[#0e0f13] border-[#24252d] hover:border-[#3a3d4d] text-zinc-300 hover:text-zinc-100"
                      }`}
                    >
                      <Replace className="w-4 h-4" />
                    </button>
                  }
                />
                <TooltipContent side="top">Search &amp; replace</TooltipContent>
              </Tooltip>
            </div>
          </>
        )}
      </div>
    </TooltipProvider>
  );
}
