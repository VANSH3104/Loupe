import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "motion/react";
import {
  AlertTriangle,
  Check,
  Columns2,
  Eye,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Redo2,
  Send,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import {
  commitPlaygroundDraft,
  discardPlaygroundDraft,
  redoPlaygroundDraft,
  subscribePlayground,
  undoPlaygroundDraft,
  updatePlaygroundDraft,
  type PlaygroundDraft,
} from "@/lib/ai/playground-store";
import {
  prewarmSubjectSegmenter,
  renderForegroundPersonMask,
} from "@/lib/subject-segmentation";
import { computeDynamicEffectFilterCss } from "@/lib/video-effects-registry";
import { isGlslShaderCode, renderShaderToCanvas } from "@/lib/webgl-shader-pass";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SliderRow } from "@/components/ui/slider-row";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export interface AiPlaygroundModalProps {
  onCommitTimeline?: (
    draft: PlaygroundDraft
  ) => Promise<{ ok: boolean; error?: string }> | { ok: boolean; error?: string };
  onCommitTemplate?: (
    draft: PlaygroundDraft
  ) => Promise<{ ok: boolean; error?: string }> | { ok: boolean; error?: string };
  onSendTweak?: (draft: PlaygroundDraft, instruction: string) => void;
}

type CompareMode = "after" | "before" | "split";
type ApplyScope = "all" | "subject" | "background";

const QUICK_TWEAKS = [
  "Make it warmer",
  "Reduce the intensity",
  "Make the animation smoother",
  "Increase the glow",
];

function computeStagedFilterCss(draft: PlaygroundDraft): string {
  return (
    computeDynamicEffectFilterCss(draft.parameters, draft.previewState.filterCss, 1) ||
    "none"
  );
}

export function AiPlaygroundModal({
  onCommitTimeline,
  onCommitTemplate,
  onSendTweak,
}: AiPlaygroundModalProps) {
  const [draft, setDraft] = useState<PlaygroundDraft | null>(null);
  const [compareMode, setCompareMode] = useState<CompareMode>("after");
  const [splitPercent, setSplitPercent] = useState(50);
  const [holdingBefore, setHoldingBefore] = useState(false);
  const [isPlayingPreview, setIsPlayingPreview] = useState(false);
  const [applyScope, setApplyScope] = useState<ApplyScope>("all");
  const [maskReady, setMaskReady] = useState(false);
  const previewImgRef = useRef<HTMLImageElement | null>(null);
  const previewMaskCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const shaderCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [shaderActive, setShaderActive] = useState(false);
  const [tweakInput, setTweakInput] = useState("");
  const [busyAction, setBusyAction] = useState<"timeline" | "template" | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  useEffect(() => {
    return subscribePlayground((next) => {
      setDraft(next);
      if (!next) {
        setBusyAction(null);
        setStatusError(null);
        setTweakInput("");
        setIsPlayingPreview(false);
        setApplyScope("all");
        setMaskReady(false);
      } else {
        const paramScope = next.parameters?.applyTo;
        if (paramScope === "subject" || paramScope === "background" || paramScope === "all") {
          setApplyScope(paramScope);
        }
      }
    });
  }, []);

  useEffect(() => {
    if (!draft || applyScope === "all" || !draft.previewState.frameDataUrl) {
      setMaskReady(false);
      return;
    }
    let cancelled = false;
    setMaskReady(false);
    prewarmSubjectSegmenter();
    const runMask = () => {
      const img = previewImgRef.current;
      const canvas = previewMaskCanvasRef.current;
      if (!img || !canvas || !img.complete || img.naturalWidth <= 0) return;
      void renderForegroundPersonMask(img, canvas, `pg_${draft.draftId}`, {
        filePath: "",
        timeSec: 0,
        fps: 30,
        isPlaying: false,
        previewMode: "scrub",
        quality: "preview",
        matteState: {
          enabled: true,
          modelId: "mediapipe-selfie-v1",
          version: 1,
          strokes: [],
          params: {
            edgeRefinement: 0.8,
            edgeFeather: 0.05,
            edgeShift: 0.35,
            hairDetail: 0.85,
            spillRemoval: 0.75,
            temporalSmoothing: 0,
            matteStrength: 1.0,
            maskOpacity: 1.0,
          },
        },
      }).then((ok) => {
        if (!cancelled) setMaskReady(ok);
      });
    };
    runMask();
    const timer = setTimeout(runMask, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [draft?.draftId, draft?.previewState.frameDataUrl, applyScope]);

  const stagedFilterCss = useMemo(
    () => (draft ? computeStagedFilterCss(draft) : "none"),
    [draft]
  );

  const hasGlslShader = Boolean(draft && isGlslShaderCode(draft.code));

  useEffect(() => {
    if (!draft || !hasGlslShader || !draft.code) {
      setShaderActive(false);
      return;
    }
    let cancelled = false;
    let rafId = 0;
    const startMs = performance.now();

    const buildUniforms = () => {
      const uniforms: Record<string, number> = {};
      for (const [k, v] of Object.entries(draft.parameters)) {
        if (typeof v === "number" && Number.isFinite(v)) uniforms[k] = v;
        else if (typeof v === "boolean") uniforms[k] = v ? 1 : 0;
      }
      return uniforms;
    };

    const drawOnce = (tSec: number) => {
      if (cancelled) return;
      const canvas = shaderCanvasRef.current;
      const img = previewImgRef.current;
      if (!canvas || !img || !img.complete || img.naturalWidth <= 0) return;
      const res = renderShaderToCanvas(canvas, draft.code!, {
        time: tSec,
        duration: 10,
        width: img.naturalWidth,
        height: img.naturalHeight,
        uniforms: buildUniforms(),
        sourceElement: img,
      });
      if (!cancelled) setShaderActive(res.ok);
    };

    if (isPlayingPreview) {
      const loop = (now: number) => {
        if (cancelled) return;
        drawOnce((now - startMs) / 1000);
        rafId = requestAnimationFrame(loop);
      };
      rafId = requestAnimationFrame(loop);
    } else {
      drawOnce(0.5);
      const t = setTimeout(() => drawOnce(0.5), 150);
      return () => {
        cancelled = true;
        clearTimeout(t);
      };
    }

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
    };
  }, [draft, hasGlslShader, isPlayingPreview]);

  if (!draft) return null;

  const showOriginalOnly = holdingBefore || compareMode === "before";

  const handleCommit = async (kind: "timeline" | "template") => {
    const handler = kind === "timeline" ? onCommitTimeline : onCommitTemplate;
    if (!handler) {
      setStatusError(`No ${kind} commit handler connected.`);
      return;
    }
    setBusyAction(kind);
    setStatusError(null);
    const res = await commitPlaygroundDraft(draft.draftId, handler);
    setBusyAction(null);
    if (!res.ok) {
      setStatusError(res.error ?? "Commit failed.");
    }
  };

  const handleSendTweak = () => {
    const text = tweakInput.trim();
    if (!text) return;
    onSendTweak?.(draft, text);
    setTweakInput("");
  };

  const p = draft.parameters;
  const rippleHint = /ripple|water|wave|liquid|refract/i.test(`${draft.name} ${draft.description ?? ""}`);
  const tintVal = Number(p.aquaTint ?? p.tint ?? 0);
  const causticsVal = Number(p.causticsShimmer ?? p.caustics ?? p.glow ?? 0);

  const modalContent = (
    <AnimatePresence>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`AI Playground: ${draft.name}`}
        className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.98, y: 8 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.98, y: 8 }}
          transition={{ duration: 0.16, ease: "easeOut" }}
          className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-xl bg-[#111216] border border-white/[0.1] shadow-2xl overflow-hidden text-zinc-100"
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-white/[0.08] bg-[#15161b] shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-indigo-500/15 border border-indigo-400/30 flex items-center justify-center shrink-0">
                <Sparkles className="w-3.5 h-3.5 text-indigo-300" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-semibold text-zinc-100 truncate">
                    {draft.name}
                  </h2>
                  <Badge variant="outline" className="text-[10px] h-4 px-1.5 border-white/10 text-zinc-300">
                    {draft.assetType}
                  </Badge>
                  <Badge className="text-[10px] h-4 px-1.5 bg-amber-500/15 text-amber-300 border border-amber-500/30">
                    Temporary draft
                  </Badge>
                </div>
                {draft.description && (
                  <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                    {draft.description}
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                disabled={draft.historyIndex <= 0}
                onClick={() => undoPlaygroundDraft()}
                title="Undo draft change"
                className="text-zinc-400 hover:text-zinc-100 disabled:opacity-35 cursor-pointer"
              >
                <Undo2 className="w-3.5 h-3.5" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                disabled={draft.historyIndex >= draft.history.length - 1}
                onClick={() => redoPlaygroundDraft()}
                title="Redo draft change"
                className="text-zinc-400 hover:text-zinc-100 disabled:opacity-35 cursor-pointer"
              >
                <Redo2 className="w-3.5 h-3.5" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                onClick={() => discardPlaygroundDraft(draft.draftId)}
                title="Discard & close"
                className="text-zinc-400 hover:text-zinc-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </Button>
            </div>
          </div>

          {/* Body: Preview Canvas + Controls */}
          <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] overflow-hidden">
            {/* Left: Live Frame Preview + Before/After */}
            <div className="flex flex-col min-w-0 min-h-0 overflow-hidden p-4 gap-3 border-b lg:border-b-0 lg:border-r border-white/[0.08] bg-[#0c0d10]">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5">
                  <div className="flex items-center gap-1 bg-[#16171d] border border-white/[0.08] rounded-lg p-0.5">
                    {(["after", "split", "before"] as CompareMode[]).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setCompareMode(m)}
                        className={`px-2 py-1 rounded-md text-[11px] capitalize transition cursor-pointer ${
                          compareMode === m
                            ? "bg-zinc-200 text-zinc-900 font-medium"
                            : "text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-0.5 bg-[#16171d] border border-white/[0.08] rounded-lg p-0.5">
                    {(["all", "subject", "background"] as ApplyScope[]).map((scope) => (
                      <button
                        key={scope}
                        type="button"
                        onClick={() => {
                          setApplyScope(scope);
                          updatePlaygroundDraft(draft.draftId, {
                            parameters: { applyTo: scope },
                            skipHistory: true,
                          });
                        }}
                        className={`px-2 py-1 rounded-md text-[11px] capitalize transition cursor-pointer ${
                          applyScope === scope
                            ? "bg-indigo-500/25 text-indigo-200 border border-indigo-400/40 font-medium"
                            : "text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        {scope}
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  onPointerDown={() => setHoldingBefore(true)}
                  onPointerUp={() => setHoldingBefore(false)}
                  onPointerLeave={() => setHoldingBefore(false)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#16171d] hover:bg-[#1e2028] border border-white/[0.08] text-[11px] text-zinc-300 cursor-pointer select-none"
                >
                  <Eye className="w-3 h-3" />
                  <span>{holdingBefore ? "Showing original" : "Hold for original"}</span>
                </button>
              </div>

              {/* Preview Frame Viewport */}
              <div className="relative flex-1 min-h-[260px] rounded-lg overflow-hidden border border-white/[0.08] bg-[#08090c] flex items-center justify-center">
                {draft.previewState.frameDataUrl ? (
                  <>
                    {/* Original Frame */}
                    <img
                      ref={previewImgRef}
                      src={draft.previewState.frameDataUrl}
                      alt="Original playhead frame"
                      className="max-h-full max-w-full object-contain select-none"
                    />
                    {/* Staged Result Layer */}
                    {!showOriginalOnly && (
                      <div
                        className="absolute inset-0 flex items-center justify-center pointer-events-none overflow-hidden"
                        style={{
                          clipPath:
                            compareMode === "split"
                              ? `inset(0 0 0 ${splitPercent}%)`
                              : undefined,
                        }}
                      >
                        <img
                          src={draft.previewState.frameDataUrl}
                          alt="Staged preview frame"
                          className={`max-h-full max-w-full object-contain select-none transition-transform duration-300 ${
                            isPlayingPreview && !shaderActive ? "scale-[1.02]" : ""
                          }`}
                          style={{
                            filter: applyScope === "subject" || shaderActive ? "none" : stagedFilterCss,
                          }}
                        />
                        {hasGlslShader && (
                          <canvas
                            ref={shaderCanvasRef}
                            className={`absolute inset-0 m-auto max-h-full max-w-full object-contain pointer-events-none ${
                              shaderActive ? "opacity-100" : "opacity-0"
                            }`}
                          />
                        )}
                        {applyScope !== "all" && (
                          <canvas
                            ref={previewMaskCanvasRef}
                            className={`absolute inset-0 m-auto max-h-full max-w-full object-contain pointer-events-none transition-opacity duration-150 ${
                              maskReady ? "opacity-100" : "opacity-0"
                            }`}
                            style={{
                              filter: applyScope === "subject" ? stagedFilterCss : "none",
                            }}
                          />
                        )}
                        {rippleHint && (tintVal > 0 || causticsVal > 0 || isPlayingPreview) && (
                          <div
                            className={`absolute inset-0 pointer-events-none mix-blend-screen ${
                              isPlayingPreview ? "animate-pulse" : ""
                            }`}
                            style={{
                              background: `radial-gradient(circle at 50% 45%, rgba(56, 189, 248, ${Math.min(0.35, (tintVal / 100) * 0.4 + (causticsVal / 100) * 0.15 + (isPlayingPreview ? 0.08 : 0))}), rgba(6, 182, 212, ${Math.min(0.2, (tintVal / 100) * 0.22)}) 60%, transparent 90%)`,
                            }}
                          />
                        )}
                      </div>
                    )}
                  </>
                ) : (
                  <div
                    className="w-full h-full flex flex-col items-center justify-center gap-2 p-6 text-center"
                    style={{ filter: showOriginalOnly ? "none" : stagedFilterCss }}
                  >
                    <Sparkles className="w-6 h-6 text-indigo-400/70" />
                    <span className="text-xs font-medium text-zinc-300">
                      {showOriginalOnly ? "Original clip state" : `Staged: ${draft.name}`}
                    </span>
                    <span className="text-[11px] text-zinc-500">
                      Live playhead frame preview ready
                    </span>
                  </div>
                )}

                {draft.previewState.overlayText && !showOriginalOnly && (
                  <div className="absolute bottom-14 inset-x-4 text-center pointer-events-none">
                    <span className="inline-block px-3 py-1 rounded bg-black/65 text-white text-sm font-semibold border border-white/15">
                      {draft.previewState.overlayText}
                    </span>
                  </div>
                )}

                {/* Local Playground Preview Controls */}
                <div className="absolute bottom-2.5 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/75 border border-white/15 backdrop-blur-md shadow-lg">
                  <button
                    type="button"
                    onClick={() => setIsPlayingPreview((prev) => !prev)}
                    aria-label={isPlayingPreview ? "Pause playground preview" : "Play playground preview"}
                    className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium text-zinc-100 hover:bg-white/10 transition cursor-pointer"
                  >
                    {isPlayingPreview ? (
                      <>
                        <Pause className="w-3 h-3 fill-current" />
                        <span>Pause Preview</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-3 h-3 fill-current" />
                        <span>Play Preview</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsPlayingPreview(false)}
                    title="Reset preview animation"
                    className="p-1 rounded-full text-zinc-400 hover:text-zinc-100 hover:bg-white/10 transition cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                  </button>
                </div>

                {compareMode === "split" && !holdingBefore && (
                  <>
                    <div
                      className="absolute inset-y-0 w-0.5 bg-white/80 pointer-events-none"
                      style={{ left: `${splitPercent}%` }}
                    >
                      <div className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-zinc-900 border border-white/60 flex items-center justify-center shadow">
                        <Columns2 className="w-3 h-3 text-white" />
                      </div>
                    </div>
                    <input
                      type="range"
                      min={5}
                      max={95}
                      value={splitPercent}
                      onChange={(e) => setSplitPercent(Number(e.target.value))}
                      aria-label="Before and After split position"
                      className="absolute inset-0 w-full h-full opacity-0 cursor-ew-resize"
                    />
                  </>
                )}
              </div>
            </div>

            {/* Right: Parameter Controls & AI Follow-up Tweak */}
            <div className="flex flex-col min-h-0 overflow-y-auto p-4 gap-4 bg-[#111216]">
              <div className="space-y-3">
                <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-200">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-indigo-400" />
                  <span>Parameters</span>
                </div>

                {draft.paramsSchema.length === 0 ? (
                  <p className="text-[11.5px] text-zinc-500 bg-[#16171d] border border-white/[0.06] rounded-lg p-3">
                    No manual sliders defined for this draft. Use the AI tweak box below to refine it.
                  </p>
                ) : (
                  <div className="space-y-3 bg-[#16171d] border border-white/[0.08] rounded-lg p-3">
                    {draft.paramsSchema.map((field) => {
                      const val = draft.parameters[field.key] ?? field.defaultValue;
                      if (field.kind === "slider") {
                        const num = typeof val === "number" ? val : field.defaultValue;
                        const step = field.step ?? 1;
                        const decimals = step < 1 ? Math.min(2, String(step).split(".")[1]?.length ?? 1) : 0;
                        return (
                          <SliderRow
                            key={field.key}
                            label={field.label}
                            value={num}
                            min={field.min}
                            max={field.max}
                            step={step}
                            decimals={decimals}
                            defaultValue={field.defaultValue}
                            unit={field.unit ?? ""}
                            labelWidth="w-24 truncate"
                            onChange={(next) => {
                              updatePlaygroundDraft(draft.draftId, {
                                parameters: { [field.key]: next },
                                skipHistory: true,
                              });
                            }}
                            onCommit={(next) => {
                              updatePlaygroundDraft(draft.draftId, {
                                parameters: { [field.key]: next },
                                label: `${field.label}: ${next}`,
                              });
                            }}
                          />
                        );
                      }

                      if (field.kind === "toggle") {
                        const checked = typeof val === "boolean" ? val : field.defaultValue;
                        return (
                          <div key={field.key} className="flex items-center justify-between gap-2">
                            <span className="text-[11px] text-zinc-300">{field.label}</span>
                            <Switch
                              checked={checked}
                              onCheckedChange={(next) =>
                                updatePlaygroundDraft(draft.draftId, {
                                  parameters: { [field.key]: next },
                                  label: `${field.label}: ${next ? "on" : "off"}`,
                                })
                              }
                            />
                          </div>
                        );
                      }

                      if (field.kind === "select") {
                        const strVal = typeof val === "string" ? val : field.defaultValue;
                        return (
                          <div key={field.key} className="flex items-center justify-between gap-2">
                            <span className="text-[11px] text-zinc-300">{field.label}</span>
                            <Select
                              value={strVal}
                              onValueChange={(next) => {
                                if (next !== null) {
                                  updatePlaygroundDraft(draft.draftId, {
                                    parameters: { [field.key]: next },
                                    label: `${field.label}: ${next}`,
                                  });
                                }
                              }}
                            >
                              <SelectTrigger className="h-7 w-[140px] bg-[#1d1e26] border-white/[0.1] text-[11px] text-zinc-200">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent className="z-[10000] bg-[#18191e] border-white/[0.1] text-zinc-200">
                                {field.options.map((opt) => (
                                  <SelectItem key={opt.value} value={opt.value} className="text-xs">
                                    {opt.label}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                        );
                      }

                      const numVal = typeof val === "number" ? val : field.defaultValue;
                      return (
                        <div key={field.key} className="flex items-center justify-between gap-2">
                          <span className="text-[11px] text-zinc-300">{field.label}</span>
                          <input
                            type="number"
                            value={numVal}
                            min={field.min}
                            max={field.max}
                            step={field.step ?? 0.1}
                            onChange={(e) => {
                              const parsed = Number(e.target.value);
                              if (!Number.isNaN(parsed)) {
                                updatePlaygroundDraft(draft.draftId, {
                                  parameters: { [field.key]: parsed },
                                  label: `${field.label}: ${parsed}`,
                                });
                              }
                            }}
                            className="w-20 h-7 px-2 rounded bg-[#1d1e26] border border-white/[0.1] text-[11px] font-mono text-zinc-100"
                          />
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* AI Follow-up Tweak Input */}
              <div className="space-y-2">
                <div className="text-xs font-medium text-zinc-200">AI Follow-up Tweak</div>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_TWEAKS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => onSendTweak?.(draft, q)}
                      className="px-2 py-1 rounded-md bg-[#16171d] hover:bg-[#1f212a] border border-white/[0.08] text-[10.5px] text-zinc-300 cursor-pointer"
                    >
                      {q}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={tweakInput}
                    onChange={(e) => setTweakInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleSendTweak();
                      }
                    }}
                    placeholder="e.g., Make it warmer or reduce glow..."
                    className="flex-1 h-8 px-2.5 rounded-lg bg-[#16171d] border border-white/[0.1] text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-indigo-400/50"
                  />
                  <Button
                    type="button"
                    size="icon-sm"
                    disabled={!tweakInput.trim()}
                    onClick={handleSendTweak}
                    className="h-8 w-8 rounded-lg bg-zinc-100 hover:bg-white text-zinc-900 cursor-pointer shrink-0"
                    title="Send tweak to AI"
                  >
                    <Send className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </div>

              {statusError && (
                <div className="flex items-center gap-1.5 text-[11px] px-2.5 py-2 rounded-lg bg-red-500/10 border border-red-500/25 text-red-300">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>{statusError}</span>
                </div>
              )}
            </div>
          </div>

          {/* Footer: Explicit Commit & Discard Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-t border-white/[0.08] bg-[#15161b] shrink-0">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busyAction !== null}
              onClick={() => discardPlaygroundDraft(draft.draftId)}
              className="h-8 px-3 text-xs text-zinc-400 hover:text-red-300 hover:bg-red-500/10 gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Discard</span>
            </Button>

            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busyAction !== null}
                onClick={() => void handleCommit("timeline")}
                className="h-8 px-3 text-xs bg-[#1c1d24] hover:bg-[#252730] border-white/[0.12] text-zinc-100 gap-1.5 cursor-pointer"
              >
                {busyAction === "timeline" ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Play className="w-3.5 h-3.5" />
                )}
                <span>Add to Timeline</span>
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={busyAction !== null}
                onClick={() => void handleCommit("template")}
                className="h-8 px-3.5 text-xs bg-zinc-100 hover:bg-white text-zinc-900 font-medium gap-1.5 cursor-pointer"
              >
                {busyAction === "template" ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5" />
                )}
                <span>Save to Template (+ Apply)</span>
              </Button>
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );

  if (typeof document !== "undefined") {
    return createPortal(modalContent, document.body);
  }
  return modalContent;
}
