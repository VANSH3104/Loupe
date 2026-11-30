import { useEffect, useMemo, useRef, useState } from "react";
import {
  Captions,
  Code2,
  Download,
  FileText,
  Keyboard,
  Languages,
  Loader2,
  Palette,
  Play,
  Plus,
  Replace,
  Scissors,
  Sparkles,
  Trash2,
  Type,
  Upload,
  X,
} from "lucide-react";
import { isDesktopApp } from "@/lib/platform";
import { transcribeMediaInBrowser } from "@/lib/browser-whisper";
import { getStoredUserSettings } from "@/lib/ai-service";
import {
  CAPTION_STYLE_PRESETS,
  DEFAULT_CUSTOM_CAPTION_STYLE_CODE,
  exportCuesToAss,
  exportCuesToSrt,
  exportCuesToVtt,
  groupWordsIntoCues,
  isFillerWord,
  parseSrtToCues,
  planTranscriptEdit,
  translateCaptionCues,
  type CaptionCue,
  type CaptionStyleId,
  type CustomCaptionStyle,
  type TimeRange,
  type TranscriptWord,
} from "@/lib/captions-engine";
import type { TimelineClip } from "@/types/editor";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

type SubtitlesSubTab = "captions" | "script" | "styles";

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

const CUSTOM_STYLES_KEY = "ai_editor_custom_caption_styles";

export function SubtitlesPanel({
  activeClip = null,
  currentTime = 0,
  captionCues = [],
  transcriptWords = [],
  captionStyleId = "clean",
  onChangeCaptionStyle,
  onSetTranscriptData,
  onApplyTranscriptKeepRanges,
  onSeekToTime,
  onConvertCaptionsToTextClips,
}: SubtitlesPanelProps) {
  const [subTab, setSubTab] = useState<SubtitlesSubTab>("captions");
  const [manualText, setManualText] = useState("");
  const [showManualLoader, setShowManualLoader] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [transcribeStatus, setTranscribeStatus] = useState<string | null>(null);
  const [transcribeError, setTranscribeError] = useState<string | null>(null);
  const [removeFillers, setRemoveFillers] = useState(true);
  const [removePauses, setRemovePauses] = useState(true);

  const [translateLang, setTranslateLang] = useState("Hindi");
  const [isTranslating, setIsTranslating] = useState(false);
  const [findText, setFindText] = useState("");
  const [replaceText, setReplaceText] = useState("");

  const [customStyles, setCustomStyles] = useState<CustomCaptionStyle[]>(() => {
    try {
      const raw = localStorage.getItem(CUSTOM_STYLES_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [editingStyleId, setEditingStyleId] = useState<string | null>(null);
  const [styleCodeError, setStyleCodeError] = useState<string | null>(null);
  const srtInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const sync = () => {
      try {
        const raw = localStorage.getItem(CUSTOM_STYLES_KEY);
        setCustomStyles(raw ? JSON.parse(raw) : []);
      } catch {
        // ignore
      }
    };
    window.addEventListener("custom-caption-styles-updated", sync);
    return () => window.removeEventListener("custom-caption-styles-updated", sync);
  }, []);

  const persistCustomStyles = (next: CustomCaptionStyle[]) => {
    setCustomStyles(next);
    try {
      localStorage.setItem(CUSTOM_STYLES_KEY, JSON.stringify(next));
      window.dispatchEvent(new Event("custom-caption-styles-updated"));
    } catch {
      // ignore
    }
  };

  const editPreview = useMemo(() => {
    if (transcriptWords.length === 0) return null;
    return planTranscriptEdit(transcriptWords, {
      removeFillers,
      minPauseSec: removePauses ? 0.65 : 9999,
      totalDurationSec: activeClip?.duration,
    });
  }, [transcriptWords, removeFillers, removePauses, activeClip?.duration]);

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

    if (isDesktopApp() && filePath) {
      setIsTranscribing(true);
      setTranscribeStatus("Running local Whisper...");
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
        const timelineOffset = Math.max(0, (activeClip?.start ?? 0) - (activeClip?.offset ?? 0));
        const words = await transcribeMediaInBrowser(mediaUrl, timelineOffset, setTranscribeStatus);
        if (words.length > 0) {
          const cues = groupWordsIntoCues(words);
          onSetTranscriptData?.(words, cues);
          setTranscribeStatus(null);
          return;
        }
        setTranscribeError("No speech detected in the active clip.");
      } catch (err) {
        setTranscribeError(
          err instanceof Error ? err.message : "Could not transcribe active clip audio."
        );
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

  const handleApplyCuts = () => {
    if (!editPreview) return;
    const reTimedWords = editPreview.cues.flatMap((c) => c.words ?? []);
    onSetTranscriptData?.(reTimedWords, editPreview.cues);
    onApplyTranscriptKeepRanges?.(editPreview.keepRanges, editPreview.cues);
  };

  const handleCreateCustomStyle = () => {
    const id = `custom_${Date.now()}`;
    const parsed = JSON.parse(DEFAULT_CUSTOM_CAPTION_STYLE_CODE);
    const created: CustomCaptionStyle = {
      id,
      name: `Custom Style ${customStyles.length + 1}`,
      code: DEFAULT_CUSTOM_CAPTION_STYLE_CODE,
      ...parsed,
    };
    persistCustomStyles([created, ...customStyles]);
    setEditingStyleId(id);
    setStyleCodeError(null);
  };

  const handleUpdateStyleCode = (styleId: string, nextCode: string) => {
    try {
      const parsed = JSON.parse(nextCode);
      setStyleCodeError(null);
      persistCustomStyles(
        customStyles.map((s) =>
          s.id === styleId
            ? {
                ...s,
                code: nextCode,
                fontFamily: parsed.fontFamily ?? s.fontFamily,
                fontSize: Number(parsed.fontSize ?? s.fontSize),
                fontWeight: Number(parsed.fontWeight ?? s.fontWeight),
                color: parsed.color ?? s.color,
                highlightColor: parsed.highlightColor ?? s.highlightColor,
                backgroundColor: parsed.backgroundColor ?? s.backgroundColor,
                outlineColor: parsed.outlineColor ?? s.outlineColor,
                position: parsed.position ?? s.position,
                uppercase: Boolean(parsed.uppercase),
              }
            : s
        )
      );
    } catch (err) {
      setStyleCodeError(err instanceof Error ? err.message : "Invalid JSON");
      setCustomStyles((prev) =>
        prev.map((s) => (s.id === styleId ? { ...s, code: nextCode } : s))
      );
    }
  };

  const samplePreviewText = captionCues[0]?.text || "Your Story Starts Here";

  return (
    <TooltipProvider delay={200}>
      <div className="w-full h-full flex flex-col bg-[#0e0f13] overflow-hidden select-none">
        {/* Sub-tabs: Captions | Script | Styles */}
        <div className="p-2.5 border-b border-[#24252d] shrink-0">
          <Tabs value={subTab} onValueChange={(v) => setSubTab(v as SubtitlesSubTab)}>
            <TabsList className="w-full grid grid-cols-3 bg-[#14151a] p-1 rounded-lg border border-[#24252d] h-auto">
              {(
                [
                  { id: "captions", label: "Captions", icon: Captions },
                  { id: "script", label: "Script", icon: FileText },
                  { id: "styles", label: "Styles", icon: Palette },
                ] as const
              ).map(({ id, label, icon: Icon }) => (
                <TabsTrigger
                  key={id}
                  value={id}
                  className="flex items-center justify-center gap-1 py-1 px-1.5 rounded-md text-[11px] font-medium text-zinc-400 hover:text-zinc-200 data-active:bg-[#24252d] data-active:text-white data-active:border-transparent cursor-pointer"
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{label}</span>
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </div>

        {/* CAPTIONS TAB */}
        {subTab === "captions" && (
          <div className="flex-1 flex flex-col min-h-0">
            {/* Top Action Strip */}
            <div className="p-3 border-b border-[#24252d] space-y-2 shrink-0">
              <div className="grid grid-cols-4 gap-1.5">
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <button
                        type="button"
                        disabled={isTranscribing}
                        onClick={handleAutoTranscribe}
                        className="h-9 rounded-lg bg-zinc-100 hover:bg-white disabled:opacity-50 text-zinc-950 flex flex-col items-center justify-center gap-0.5 transition cursor-pointer"
                      >
                        {isTranscribing ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5" />
                        )}
                        <span className="text-[9px] font-semibold leading-none">Auto</span>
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
                        className={`h-9 rounded-lg border flex flex-col items-center justify-center gap-0.5 transition cursor-pointer ${
                          showManualLoader
                            ? "bg-[#24252d] border-zinc-400 text-white"
                            : "bg-[#14151a] border-[#24252d] text-zinc-300 hover:text-white hover:border-zinc-500"
                        }`}
                      >
                        <Keyboard className="w-3.5 h-3.5" />
                        <span className="text-[9px] font-medium leading-none">Manual</span>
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
                        className="h-9 rounded-lg bg-[#14151a] border border-[#24252d] text-zinc-300 hover:text-white hover:border-zinc-500 flex flex-col items-center justify-center gap-0.5 transition cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span className="text-[9px] font-medium leading-none">Import</span>
                      </button>
                    }
                  />
                  <TooltipContent side="bottom">Upload .SRT or .VTT</TooltipContent>
                </Tooltip>

                <Tooltip>
                  <TooltipTrigger
                    render={
                      <button
                        type="button"
                        disabled={captionCues.length === 0}
                        onClick={() => onConvertCaptionsToTextClips?.(captionCues, captionStyleId)}
                        className="h-9 rounded-lg bg-[#14151a] border border-[#24252d] text-orange-300 hover:text-orange-200 hover:border-orange-400/60 disabled:opacity-40 flex flex-col items-center justify-center gap-0.5 transition cursor-pointer"
                      >
                        <Type className="w-3.5 h-3.5" />
                        <span className="text-[9px] font-medium leading-none">To Text</span>
                      </button>
                    }
                  />
                  <TooltipContent side="bottom">Convert captions into editable Text clips</TooltipContent>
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
                <span className="text-[10px] uppercase font-semibold text-zinc-400 font-mono tracking-wider">
                  Captions ({captionCues.length})
                </span>
                {captionCues.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onSetTranscriptData?.([], [])}
                    className="text-[10px] text-zinc-500 hover:text-zinc-300 cursor-pointer"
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
                    className={`p-2 rounded-lg border transition space-y-1 ${
                      isActive
                        ? "bg-sky-500/10 border-sky-400/50"
                        : "bg-[#14151a] border-[#24252d] hover:border-zinc-600"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onSeekToTime?.(cue.start)}
                        className={`text-[10px] font-mono tabular-nums cursor-pointer ${
                          isActive ? "text-sky-300" : "text-zinc-500 hover:text-zinc-300"
                        }`}
                      >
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

            {/* Bottom Bar: Download | Translate | Search & Replace */}
            <div className="p-2.5 border-t border-[#24252d] bg-[#0b0c10] flex items-center justify-end gap-1.5 shrink-0">
              <Popover>
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <PopoverTrigger
                        type="button"
                        disabled={captionCues.length === 0}
                        className="h-8 w-8 rounded-lg bg-[#14151a] border border-[#24252d] text-zinc-300 hover:text-white disabled:opacity-40 flex items-center justify-center transition cursor-pointer"
                      >
                        <Download className="w-4 h-4" />
                      </PopoverTrigger>
                    }
                  />
                  <TooltipContent side="top">Download captions</TooltipContent>
                </Tooltip>
                <PopoverContent side="top" sideOffset={8} className="w-40 bg-[#141624] border-[#2b2e42] p-1.5 space-y-1">
                  <button
                    type="button"
                    onClick={() =>
                      triggerFileDownload("captions.srt", exportCuesToSrt(captionCues), "text/plain;charset=utf-8")
                    }
                    className="w-full px-2.5 py-1.5 rounded text-left text-xs text-zinc-200 hover:bg-white/[0.08] cursor-pointer"
                  >
                    Export .SRT
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      triggerFileDownload("captions.vtt", exportCuesToVtt(captionCues), "text/vtt;charset=utf-8")
                    }
                    className="w-full px-2.5 py-1.5 rounded text-left text-xs text-zinc-200 hover:bg-white/[0.08] cursor-pointer"
                  >
                    Export .VTT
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
                    className="w-full px-2.5 py-1.5 rounded text-left text-xs text-zinc-200 hover:bg-white/[0.08] cursor-pointer"
                  >
                    Export .ASS
                  </button>
                </PopoverContent>
              </Popover>

              <Popover>
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <PopoverTrigger
                        type="button"
                        disabled={captionCues.length === 0}
                        className="h-8 w-8 rounded-lg bg-[#14151a] border border-[#24252d] text-zinc-300 hover:text-white disabled:opacity-40 flex items-center justify-center transition cursor-pointer"
                      >
                        <Languages className="w-4 h-4" />
                      </PopoverTrigger>
                    }
                  />
                  <TooltipContent side="top">Translate captions</TooltipContent>
                </Tooltip>
                <PopoverContent side="top" sideOffset={8} className="w-56 bg-[#141624] border-[#2b2e42] p-2.5 space-y-2 text-zinc-200">
                  <span className="text-[11px] font-medium text-zinc-300 block">Translate to</span>
                  <div className="flex flex-wrap gap-1">
                    {["Hindi", "Spanish", "Japanese", "French", "Arabic", "German"].map((lang) => (
                      <button
                        key={lang}
                        type="button"
                        onClick={() => setTranslateLang(lang)}
                        className={`px-2 py-0.5 rounded text-[10px] border cursor-pointer ${
                          translateLang === lang
                            ? "bg-white/[0.14] border-zinc-400 text-white"
                            : "bg-[#0b0c10] border-white/10 text-zinc-400"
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
                    className="w-full py-1.5 rounded-md bg-white text-black text-xs font-semibold hover:bg-zinc-200 disabled:opacity-50 transition cursor-pointer"
                  >
                    {isTranslating ? "Translating..." : `Translate to ${translateLang}`}
                  </button>
                </PopoverContent>
              </Popover>

              <Popover>
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <PopoverTrigger
                        type="button"
                        disabled={captionCues.length === 0}
                        className="h-8 w-8 rounded-lg bg-[#14151a] border border-[#24252d] text-zinc-300 hover:text-white disabled:opacity-40 flex items-center justify-center transition cursor-pointer"
                      >
                        <Replace className="w-4 h-4" />
                      </PopoverTrigger>
                    }
                  />
                  <TooltipContent side="top">Search &amp; replace</TooltipContent>
                </Tooltip>
                <PopoverContent side="top" sideOffset={8} className="w-56 bg-[#141624] border-[#2b2e42] p-2.5 space-y-2 text-zinc-200">
                  <span className="text-[11px] font-medium text-zinc-300 block">Search &amp; Replace</span>
                  <input
                    type="text"
                    value={findText}
                    onChange={(e) => setFindText(e.target.value)}
                    onKeyDown={(e) => e.stopPropagation()}
                    placeholder="Find..."
                    className="w-full h-7 rounded bg-[#0b0c10] border border-white/10 px-2 text-xs text-white focus:outline-none"
                  />
                  <input
                    type="text"
                    value={replaceText}
                    onChange={(e) => setReplaceText(e.target.value)}
                    onKeyDown={(e) => e.stopPropagation()}
                    placeholder="Replace with..."
                    className="w-full h-7 rounded bg-[#0b0c10] border border-white/10 px-2 text-xs text-white focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleReplaceAll}
                    className="w-full py-1.5 rounded-md bg-white/[0.14] hover:bg-white/[0.2] text-xs font-medium text-white transition cursor-pointer"
                  >
                    Replace All
                  </button>
                </PopoverContent>
              </Popover>
            </div>
          </div>
        )}

        {/* SCRIPT TAB */}
        {subTab === "script" && (
          <div className="flex-1 overflow-y-auto p-3 space-y-3 custom-scrollbar">
            <div className="p-3 rounded-lg bg-[#14151a] border border-[#24252d] space-y-2">
              <span className="text-[10px] uppercase font-semibold text-zinc-400 font-mono tracking-wider block">
                Transcript Script
              </span>
              {transcriptWords.length === 0 ? (
                <p className="text-xs text-zinc-500">
                  Generate captions first to edit your video by script.
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5 leading-relaxed">
                  {transcriptWords.map((w, idx) => (
                    <button
                      key={`${w.start}-${idx}`}
                      type="button"
                      onClick={() => onSeekToTime?.(w.start)}
                      className={`px-1.5 py-0.5 rounded text-xs transition cursor-pointer ${
                        w.isFiller
                          ? "bg-amber-500/20 text-amber-200 border border-amber-500/40 line-through"
                          : "bg-white/[0.04] text-zinc-200 hover:bg-white/[0.1]"
                      }`}
                    >
                      {w.text}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {transcriptWords.length > 0 && (
              <div className="p-3 rounded-lg bg-[#14151a] border border-[#24252d] space-y-2.5">
                <span className="text-[10px] uppercase font-semibold text-zinc-400 font-mono tracking-wider block">
                  Smart Cuts
                </span>
                <label className="flex items-center justify-between text-xs text-zinc-300 cursor-pointer">
                  <span>Remove Filler Words</span>
                  <input
                    type="checkbox"
                    checked={removeFillers}
                    onChange={(e) => setRemoveFillers(e.target.checked)}
                    className="accent-white"
                  />
                </label>
                <label className="flex items-center justify-between text-xs text-zinc-300 cursor-pointer">
                  <span>Remove Long Pauses (&gt;0.65s)</span>
                  <input
                    type="checkbox"
                    checked={removePauses}
                    onChange={(e) => setRemovePauses(e.target.checked)}
                    className="accent-white"
                  />
                </label>
                <button
                  type="button"
                  onClick={handleApplyCuts}
                  className="w-full py-2 rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 font-semibold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer"
                >
                  <Scissors className="w-3.5 h-3.5" />
                  Apply Script Cuts
                </button>
              </div>
            )}
          </div>
        )}

        {/* STYLES TAB (Separate Panel for Caption Styles & Custom Style Code) */}
        {subTab === "styles" && (
          <div className="flex-1 overflow-y-auto p-3 space-y-3 custom-scrollbar">
            <div className="flex items-center justify-between">
              <span className="text-[10px] uppercase font-semibold text-zinc-400 font-mono tracking-wider">
                Caption Styles
              </span>
              <button
                type="button"
                onClick={handleCreateCustomStyle}
                className="px-2 py-1 rounded-md bg-white/[0.08] hover:bg-white/[0.15] text-[10px] font-medium text-zinc-200 flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                New Style Code
              </button>
            </div>

            {/* Custom Code Styles */}
            {customStyles.map((cs) => (
              <div
                key={cs.id}
                className="p-2.5 rounded-lg bg-[#14151a] border border-orange-500/35 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-orange-200 truncate">{cs.name}</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        setEditingStyleId((cur) => (cur === cs.id ? null : cs.id))
                      }
                      className="px-1.5 py-0.5 rounded bg-white/[0.08] text-[10px] text-zinc-200 flex items-center gap-1 cursor-pointer"
                    >
                      <Code2 className="w-3 h-3" />
                      Code
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        persistCustomStyles(customStyles.filter((s) => s.id !== cs.id))
                      }
                      className="p-0.5 rounded text-zinc-500 hover:text-red-400 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                <div
                  className="p-2 rounded bg-[#090a0e] text-center truncate"
                  style={{
                    fontFamily: cs.fontFamily,
                    color: cs.color,
                    backgroundColor: cs.backgroundColor,
                    fontWeight: cs.fontWeight,
                  }}
                >
                  {cs.uppercase ? samplePreviewText.toUpperCase() : samplePreviewText}
                </div>
                {editingStyleId === cs.id && (
                  <div className="space-y-1">
                    <textarea
                      rows={7}
                      value={cs.code}
                      spellCheck={false}
                      onChange={(e) => handleUpdateStyleCode(cs.id, e.target.value)}
                      onKeyDown={(e) => e.stopPropagation()}
                      className="w-full rounded bg-[#090a0e] border border-[#262730] p-2 font-mono text-[10px] text-zinc-100 focus:outline-none"
                    />
                    {styleCodeError && (
                      <div className="text-[10px] font-mono text-red-400">{styleCodeError}</div>
                    )}
                  </div>
                )}
              </div>
            ))}

            {/* Built-in Presets (Previewing Real Caption Text) */}
            <div className="space-y-2">
              {CAPTION_STYLE_PRESETS.map((preset) => {
                const isSelected = captionStyleId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onChangeCaptionStyle?.(preset.id)}
                    className={`w-full p-2.5 rounded-lg border text-left transition cursor-pointer space-y-1.5 ${
                      isSelected
                        ? "bg-[#1a1c24] border-zinc-400"
                        : "bg-[#14151a] border-[#24252d] hover:border-zinc-500"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-zinc-100">{preset.name}</span>
                      <span className="text-[10px] text-zinc-400 font-mono">{preset.position}</span>
                    </div>
                    <div
                      className="px-2 py-1 rounded bg-[#090a0e] text-center text-xs truncate"
                      style={{
                        fontFamily: preset.fontFamily,
                        fontWeight: preset.fontWeight,
                        color: preset.color,
                        backgroundColor: preset.backgroundColor,
                      }}
                    >
                      {preset.uppercase ? samplePreviewText.toUpperCase() : samplePreviewText}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </TooltipProvider>
  );
}
