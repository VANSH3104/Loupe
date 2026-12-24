import { useMemo, useState } from "react";
import {
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Layers,
  RotateCcw,
  Sparkles,
  Wand2,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SliderRow } from "@/components/ui/slider-row";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { compileTextEffectCode, registerCustomTextEffect } from "@/lib/text-effect-runner";
import { MatteBrushControls, type MatteBrushState } from "@/components/sidebar/MatteBrushControls";
import { createDefaultClipMatteState } from "@/lib/matting/types";
import { prewarmSubjectSegmenter } from "@/lib/subject-segmentation";
import { BUILTIN_TEXT_EFFECT_TEMPLATES } from "@/lib/text-effects-catalog";
import { TEXT_ANIMATION_PRESETS } from "@/lib/text-animations";
import { listTextMotions, type TextMotionPresetEntry } from "@/lib/text-motion-registry";
import { isClipStyleDirty, listCaptionPresets, saveClipStyleAsPreset } from "@/lib/caption-presets-registry";
import type { CaptionStyleId } from "@/lib/captions-engine";
import type { TimelineClip } from "@/types/editor";
import { toast } from "sonner";

const EASING_OPTIONS: readonly { value: string; label: string }[] = [
  { value: "ease-out", label: "Ease Out" },
  { value: "ease-in", label: "Ease In" },
  { value: "ease-in-out", label: "Ease In Out" },
  { value: "linear", label: "Linear" },
  { value: "back-out", label: "Back Out" },
  { value: "spring", label: "Spring" },
];

export interface TextInspectorTabsProps {
  clip: TimelineClip;
  onUpdateTextOverlay: (
    clipId: string,
    patch: Partial<NonNullable<TimelineClip["textOverlay"]>>
  ) => void;
  onApplyTextStyleToAll?: (sourceClipId: string) => void;
  onPreviewTextClip?: (startTime: number) => void;
  onBrowseTextLibrary?: (subTab?: "titles" | "effects" | "animations") => void;
  captionStyleId?: CaptionStyleId;
  onOpenCaptionThemes?: () => void;
  clips?: TimelineClip[];
  onUpdateClip?: (id: string, updates: Partial<TimelineClip>) => void;
  activeMatteBrush?: MatteBrushState | null;
  onChangeMatteBrush?: (brush: MatteBrushState | null) => void;
}

export function TextInspectorTabs({
  clip,
  onUpdateTextOverlay,
  onApplyTextStyleToAll,
  onBrowseTextLibrary,
  captionStyleId,
  onOpenCaptionThemes,
  clips = [],
  onUpdateClip,
  activeMatteBrush = null,
  onChangeMatteBrush,
}: TextInspectorTabsProps) {
  const overlay = clip.textOverlay ?? { text: clip.name || "Text" };
  const [showAdvancedCode, setShowAdvancedCode] = useState(false);
  const [showMotionCode, setShowMotionCode] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [saveDialogOpen, setSaveDialogOpen] = useState(false);
  const [saveEffectName, setSaveEffectName] = useState("");

  const motionById = useMemo(() => {
    const map = new Map<string, TextMotionPresetEntry>();
    for (const m of listTextMotions()) {
      map.set(m.id, m);
      if (m.animationId !== "none" && !map.has(m.animationId)) {
        map.set(m.animationId, m);
      }
    }
    return map;
  }, []);

  const formatMotionLabel = (id: string | undefined) => {
    if (!id) return "";
    return (
      motionById.get(id)?.name ??
      TEXT_ANIMATION_PRESETS.find((p) => p.id === id)?.name ??
      id.replace(/^mot_/, "").replace(/[-_]/g, " ")
    );
  };

  const hasCustomEffect = overlay.customEffectCode !== undefined;

  const customEffectError = useMemo(() => {
    if (!overlay.customEffectCode) return null;
    return compileTextEffectCode(overlay.customEffectCode).error ?? null;
  }, [overlay.customEffectCode]);

  const isNoneMotion = (id?: string) =>
    !id || id === "none" || id === "mot_none" || id === "mot_loop_none" || id === "mot_out_none";
  const hasInAnim = !isNoneMotion(overlay.animationIn);
  const hasOutAnim = !isNoneMotion(overlay.animationOut);
  const hasAnyMotion = hasInAnim || hasOutAnim;

  const activeTemplate = useMemo(
    () =>
      overlay.customEffectName
        ? BUILTIN_TEXT_EFFECT_TEMPLATES.find((t) => t.name === overlay.customEffectName)
        : undefined,
    [overlay.customEffectName]
  );

  const updateEffectParam = (patch: { color?: string; intensity?: number; spread?: number }) => {
    const nextColor =
      patch.color ??
      (typeof overlay.customEffectParams?.color === "string"
        ? overlay.customEffectParams.color
        : activeTemplate?.defaultColor ?? "#a855f7");
    const nextIntensity =
      patch.intensity ??
      (typeof overlay.customEffectParams?.intensity === "number"
        ? overlay.customEffectParams.intensity
        : activeTemplate?.defaultIntensity ?? 80);
    const nextSpread =
      patch.spread ??
      (typeof overlay.customEffectParams?.spread === "number"
        ? overlay.customEffectParams.spread
        : activeTemplate?.defaultSpread ?? 14);

    onUpdateTextOverlay(clip.id, {
      customEffectParams: {
        ...(overlay.customEffectParams ?? {}),
        color: nextColor,
        intensity: nextIntensity,
        spread: nextSpread,
      },
      ...(activeTemplate
        ? { customEffectCode: activeTemplate.buildCode(nextColor, nextIntensity, nextSpread) }
        : {}),
    });
  };

  return (
    <div className="space-y-3">
      {/* Text Content */}
      <div className="p-3 rounded-xl bg-[#14151a] border border-[#24252d] space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-zinc-200">
            Text Content
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            {isClipStyleDirty(clip, captionStyleId) && (
              <button
                type="button"
                onClick={() => {
                  const saved = saveClipStyleAsPreset(clip);
                  onUpdateTextOverlay(clip.id, { stylePresetId: saved.id });
                  toast.success(`Saved "${saved.name}" to ${saved.kind === "caption" ? "Caption" : "Text"} Presets`);
                }}
                className="h-6 px-2 rounded-md bg-zinc-100 hover:bg-white text-zinc-950 text-[10px] font-medium inline-flex items-center gap-1 transition-colors cursor-pointer"
              >
                <BookmarkPlus className="w-3 h-3" />
                <span>Save Preset</span>
              </button>
            )}
            {onApplyTextStyleToAll && (
              <button
                type="button"
                onClick={() => onApplyTextStyleToAll(clip.id)}
                className="h-6 px-2.5 rounded-md bg-[#1c1e26] border border-[#2f323f] text-[10px] font-medium text-zinc-100 hover:bg-[#262934] hover:border-[#3e4252] transition-colors cursor-pointer"
              >
                Apply Style to All
              </button>
            )}
          </div>
        </div>
        <textarea
          rows={2}
          value={overlay.text}
          onChange={(e) => onUpdateTextOverlay(clip.id, { text: e.target.value })}
          onKeyDown={(e) => e.stopPropagation()}
          className="w-full rounded-lg bg-[#0e0f13] border border-[#24252d] px-2.5 py-1.5 text-xs text-white placeholder:text-zinc-600 focus:outline-none focus:border-zinc-500 resize-none"
          placeholder="Type text..."
        />
      </div>

      {/* Caption Theme Switcher (shown when inspecting a caption clip) */}
      {clip.type === "caption" && onOpenCaptionThemes && (
        <div className="p-3 rounded-xl bg-[#14151a] border border-[#24252d] flex items-center justify-between gap-2">
          <div className="min-w-0">
            <span className="text-[11px] font-medium text-zinc-200 block truncate">
              Caption Theme
            </span>
            <span className="text-[10px] text-zinc-400 truncate block">
              {listCaptionPresets().find((p) => p.id === captionStyleId)?.name ??
                captionStyleId ??
                "Clean"}
            </span>
          </div>
          <button
            type="button"
            onClick={onOpenCaptionThemes}
            className="h-7 px-2.5 rounded-md bg-[#1a1c22] hover:bg-[#24252d] border border-[#24252d] hover:border-[#3a3d4d] text-[11px] font-medium text-zinc-200 hover:text-white transition cursor-pointer shrink-0"
          >
            Change Theme
          </button>
        </div>
      )}

      {/* Behind Person (AI Mask) */}
      <div className="p-3 rounded-xl bg-[#14151a] border border-[#24252d] space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
              <span className="text-[11px] font-medium text-zinc-200 truncate">
                Behind Person (AI Mask)
              </span>
            </div>
            <p className="text-[10px] text-zinc-500 truncate">
              Place text behind detected subject
            </p>
          </div>
          <Switch
            checked={Boolean(overlay.behindSubject)}
            onCheckedChange={(checked) => {
              if (checked) prewarmSubjectSegmenter();
              onUpdateTextOverlay(clip.id, { behindSubject: checked });
            }}
          />
        </div>
        {Boolean(overlay.behindSubject) &&
          (() => {
            const tMid = clip.start + Math.min(clip.duration * 0.5, 0.25);
            const targetClip =
              clips.find(
                (c) =>
                  (c.type === "video" || c.type === "image") &&
                  tMid >= c.start &&
                  tMid < c.start + c.duration
              ) ?? clips.find((c) => c.type === "video" || c.type === "image");
            if (!targetClip || !onUpdateClip) return null;
            const matte = targetClip.matte ?? createDefaultClipMatteState(false, "foreground-behind");
            const updateMatteParam = (key: keyof typeof matte.params, value: number) => {
              onUpdateClip(targetClip.id, {
                matte: {
                  ...matte,
                  params: {
                    ...matte.params,
                    [key]: value,
                  },
                },
              });
            };
            return (
              <div className="pt-2 border-t border-[#20222b] space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-medium text-zinc-400">
                    Subject Mask Tuning
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const defaults = createDefaultClipMatteState(
                        matte.enabled,
                        matte.outputMode ?? "foreground-behind"
                      );
                      onUpdateClip(targetClip.id, {
                        matte: { ...matte, params: defaults.params },
                      });
                    }}
                    className="inline-flex items-center gap-1 text-[10px] text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-2.5 h-2.5" />
                    Reset
                  </button>
                </div>
                <SliderRow
                  label="Refine"
                  value={Math.round(matte.params.edgeRefinement * 100)}
                  min={0}
                  max={100}
                  step={1}
                  unit="%"
                  onChange={(v) => updateMatteParam("edgeRefinement", v / 100)}
                />
                <SliderRow
                  label="Feather"
                  value={Math.round(matte.params.edgeFeather * 100)}
                  min={0}
                  max={100}
                  step={1}
                  unit="%"
                  onChange={(v) => updateMatteParam("edgeFeather", v / 100)}
                />
                <SliderRow
                  label="Edge Shift"
                  value={Math.round(matte.params.edgeShift * 100)}
                  min={-50}
                  max={50}
                  step={1}
                  unit="%"
                  onChange={(v) => updateMatteParam("edgeShift", v / 100)}
                />
                <SliderRow
                  label="Hair Detail"
                  value={Math.round(matte.params.hairDetail * 100)}
                  min={0}
                  max={100}
                  step={1}
                  unit="%"
                  onChange={(v) => updateMatteParam("hairDetail", v / 100)}
                />
                <SliderRow
                  label="Spill Fix"
                  value={Math.round(matte.params.spillRemoval * 100)}
                  min={0}
                  max={100}
                  step={1}
                  unit="%"
                  onChange={(v) => updateMatteParam("spillRemoval", v / 100)}
                />
                {onChangeMatteBrush && (
                  <MatteBrushControls
                    targetClip={targetClip}
                    activeMatteBrush={activeMatteBrush}
                    onChangeMatteBrush={onChangeMatteBrush}
                    onUpdateClip={onUpdateClip}
                    label="Refine Subject Mask Brush"
                    scope="text"
                  />
                )}
              </div>
            );
          })()}
      </div>

      {/* Text Effect Section */}
      <div className="p-3 rounded-xl bg-[#14151a] border border-[#24252d] space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-zinc-200 flex items-center gap-1.5 truncate">
            <Sparkles className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            {hasCustomEffect
              ? overlay.customEffectName || "Text Effect"
              : "Text Effect"}
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            {hasCustomEffect && onBrowseTextLibrary && (
              <button
                type="button"
                onClick={() => onBrowseTextLibrary("effects")}
                className="h-6 px-2.5 rounded-md bg-[#1c1e26] border border-[#2f323f] text-[10px] font-medium text-zinc-100 hover:bg-[#262934] hover:border-[#3e4252] transition-colors cursor-pointer"
              >
                Change
              </button>
            )}
            <Switch
              checked={hasCustomEffect}
              onCheckedChange={(checked) => {
                if (!checked) {
                  onUpdateTextOverlay(clip.id, {
                    customEffectCode: undefined,
                    customEffectName: undefined,
                    customEffectPrompt: undefined,
                  });
                } else {
                  onBrowseTextLibrary?.("effects");
                }
              }}
            />
          </div>
        </div>

        {hasCustomEffect ? (
          <div className="space-y-2.5">
            {/* Text Effect Adjustment Parameters */}
            <div className="space-y-2">
              <label className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-[#0e0f13] border border-[#24252d] text-[11px] text-zinc-300">
                <span>Effect Color</span>
                <input
                  type="color"
                  value={
                    typeof overlay.customEffectParams?.color === "string"
                      ? overlay.customEffectParams.color
                      : "#a855f7"
                  }
                  onChange={(e) => updateEffectParam({ color: e.target.value })}
                  className="w-5 h-5 rounded cursor-pointer bg-transparent border-0"
                />
              </label>
              <SliderRow
                label="Intensity"
                value={
                  typeof overlay.customEffectParams?.intensity === "number"
                    ? overlay.customEffectParams.intensity
                    : 80
                }
                min={0}
                max={100}
                step={1}
                unit="%"
                onChange={(v) => updateEffectParam({ intensity: v })}
              />
              <SliderRow
                label="Spread"
                value={
                  typeof overlay.customEffectParams?.spread === "number"
                    ? overlay.customEffectParams.spread
                    : 14
                }
                min={0}
                max={40}
                step={1}
                unit="px"
                onChange={(v) => updateEffectParam({ spread: v })}
              />
            </div>

            <div className="rounded-lg bg-[#0e0f13] border border-[#24252d] overflow-hidden">
            <button
              type="button"
              onClick={() => setShowAdvancedCode((v) => !v)}
              className="w-full px-2.5 py-2 flex items-center justify-between text-[11px] font-medium text-zinc-300 hover:text-white cursor-pointer"
            >
              <span className="flex items-center gap-1.5">
                {showAdvancedCode ? (
                  <ChevronDown className="w-3.5 h-3.5" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5" />
                )}
                Effect Code
              </span>
              <Code2 className="w-3.5 h-3.5 text-zinc-500" />
            </button>

            {showAdvancedCode && (
              <div className="px-2.5 pb-2.5 pt-2 border-t border-[#24252d] space-y-2">
                <div className="flex items-center justify-end gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setSaveEffectName(`${overlay.customEffectName || "Text Effect"} Custom`);
                      setSaveDialogOpen(true);
                    }}
                    className="px-2 py-0.5 rounded bg-[#14151a] border border-[#24252d] text-[10px] text-zinc-200 hover:border-zinc-500 cursor-pointer"
                  >
                    Save Custom
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(overlay.customEffectCode || "");
                        setCopiedCode(true);
                        setTimeout(() => setCopiedCode(false), 1200);
                      } catch {}
                    }}
                    className="px-2 py-0.5 rounded bg-[#14151a] border border-[#24252d] text-[10px] text-zinc-300 hover:text-white flex items-center gap-1 cursor-pointer"
                  >
                    {copiedCode ? (
                      <Check className="w-2.5 h-2.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-2.5 h-2.5" />
                    )}
                    Copy
                  </button>
                </div>
                <textarea
                  rows={6}
                  value={overlay.customEffectCode ?? ""}
                  placeholder="Paste or write text effect function..."
                  spellCheck={false}
                  onChange={(e) =>
                    onUpdateTextOverlay(clip.id, {
                      customEffectCode: e.target.value,
                    })
                  }
                  onKeyDown={(e) => e.stopPropagation()}
                  className="w-full rounded-md bg-[#090a0e] border border-[#24252d] p-2 font-mono text-[10px] leading-relaxed text-zinc-100 focus:outline-none focus:border-zinc-500 resize-y"
                />
                {customEffectError && (
                  <div className="px-2 py-1 rounded bg-red-950/50 border border-red-500/40 text-[10px] font-mono text-red-300 break-words">
                    {customEffectError}
                  </div>
                )}
              </div>
            )}
            </div>
          </div>
        ) : (
          onBrowseTextLibrary && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => onBrowseTextLibrary("effects")}
              className="w-full h-7 rounded-lg bg-[#0e0f13] border-[#24252d] text-[11px] font-medium text-zinc-200 hover:bg-[#1e2028] hover:text-white"
            >
              Add Text Effect
            </Button>
          )
        )}
      </div>

      {/* Motion Section */}
      <div className="p-3 rounded-xl bg-[#14151a] border border-[#24252d] space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-zinc-200 flex items-center gap-1.5 truncate">
            <Wand2 className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            Motion
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            {hasAnyMotion && onBrowseTextLibrary && (
              <button
                type="button"
                onClick={() => onBrowseTextLibrary("animations")}
                className="h-6 px-2.5 rounded-md bg-[#1c1e26] border border-[#2f323f] text-[10px] font-medium text-zinc-100 hover:bg-[#262934] hover:border-[#3e4252] transition-colors cursor-pointer"
              >
                Change
              </button>
            )}
            <Switch
              checked={hasAnyMotion}
              onCheckedChange={(checked) => {
                if (!checked) {
                  onUpdateTextOverlay(clip.id, {
                    animationIn: "none",
                    animationOut: "none",
                  });
                } else {
                  onBrowseTextLibrary?.("animations");
                }
              }}
            />
          </div>
        </div>

        {hasAnyMotion ? (
          <div className="space-y-2.5">
            <div className="flex flex-wrap gap-1.5">
              {hasInAnim && (
                <div className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-[#0e0f13] border border-[#24252d] text-[11px]">
                  <span className="text-zinc-500 font-medium">In</span>
                  <span className="text-zinc-100 font-medium">
                    {formatMotionLabel(overlay.animationIn)}
                  </span>
                </div>
              )}
              {hasOutAnim && (
                <div className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-[#0e0f13] border border-[#24252d] text-[11px]">
                  <span className="text-zinc-500 font-medium">Out</span>
                  <span className="text-zinc-100 font-medium">
                    {formatMotionLabel(overlay.animationOut)}
                  </span>
                </div>
              )}
            </div>

            <SliderRow
              label="In Dur"
              value={overlay.animationDuration ?? 0.45}
              min={0}
              max={2.0}
              step={0.05}
              unit="s"
              decimals={2}
              defaultValue={0.45}
              onChange={(v) => onUpdateTextOverlay(clip.id, { animationDuration: v })}
            />
            <SliderRow
              label="Out Dur"
              value={overlay.outDuration ?? 0.4}
              min={0}
              max={2.0}
              step={0.05}
              unit="s"
              decimals={2}
              defaultValue={0.4}
              onChange={(v) => onUpdateTextOverlay(clip.id, { outDuration: v })}
            />

            <div className="flex items-center justify-between gap-3 pt-0.5">
              <span className="text-xs text-zinc-300 font-medium w-14 shrink-0">
                Easing
              </span>
              <Select
                value={overlay.animationEasing ?? "ease-out"}
                onValueChange={(val) => {
                  if (!val) return;
                  onUpdateTextOverlay(clip.id, { animationEasing: val });
                }}
              >
                <SelectTrigger className="flex-1 h-7 bg-[#0e0f13] border-[#24252d] text-xs text-zinc-100">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-[#181920] border-[#292a34] text-zinc-100">
                  {EASING_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Collapsible Motion Keyframes Code */}
            {(() => {
              const activeCode =
                (hasInAnim && overlay.animationIn ? motionById.get(overlay.animationIn)?.code : undefined) ||
                (hasOutAnim && overlay.animationOut ? motionById.get(overlay.animationOut)?.code : undefined);
              if (!activeCode) return null;
              return (
                <div className="rounded-lg bg-[#0e0f13] border border-[#24252d] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowMotionCode((v) => !v)}
                    className="w-full px-2.5 py-2 flex items-center justify-between text-[11px] font-medium text-zinc-300 hover:text-white cursor-pointer"
                  >
                    <span className="flex items-center gap-1.5">
                      {showMotionCode ? (
                        <ChevronDown className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5" />
                      )}
                      Motion Code
                    </span>
                    <Code2 className="w-3.5 h-3.5 text-zinc-500" />
                  </button>
                  {showMotionCode && (
                    <pre className="px-2.5 pb-2.5 pt-2 border-t border-[#24252d] font-mono text-[10px] leading-relaxed text-zinc-300 overflow-x-auto">
                      {activeCode}
                    </pre>
                  )}
                </div>
              );
            })()}
          </div>
        ) : (
          onBrowseTextLibrary && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => onBrowseTextLibrary("animations")}
              className="w-full h-7 rounded-lg bg-[#0e0f13] border-[#24252d] text-[11px] font-medium text-zinc-200 hover:bg-[#1e2028] hover:text-white"
            >
              Add Motion
            </Button>
          )
        )}
      </div>

      <Dialog open={saveDialogOpen} onOpenChange={setSaveDialogOpen}>
        <DialogContent
          showCloseButton={false}
          className="bg-[#14151a] border border-[#24252d] text-zinc-100 ring-0 sm:max-w-xs"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const trimmed = saveEffectName.trim();
              if (!trimmed) return;
              const entry = registerCustomTextEffect({
                name: trimmed,
                code: overlay.customEffectCode || "",
              });
              onUpdateTextOverlay(clip.id, { customEffectName: entry.name });
              setSaveDialogOpen(false);
              toast.success(`Saved "${entry.name}"`);
            }}
            className="space-y-4"
          >
            <DialogHeader>
              <DialogTitle className="text-sm font-semibold text-zinc-100">
                Save Custom Text Effect
              </DialogTitle>
              <DialogDescription className="text-xs text-zinc-400">
                Enter a name to save this effect to your custom library.
              </DialogDescription>
            </DialogHeader>
            <input
              type="text"
              autoFocus
              value={saveEffectName}
              onChange={(e) => setSaveEffectName(e.target.value)}
              onKeyDown={(e) => e.stopPropagation()}
              placeholder="Effect name"
              className="w-full rounded-lg bg-[#0e0f13] border border-[#24252d] px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-zinc-400"
            />
            <DialogFooter className="flex-row justify-end gap-2">
              <button
                type="button"
                onClick={() => setSaveDialogOpen(false)}
                className="h-7 px-3 rounded-md bg-[#1c1e26] border border-[#2f323f] text-xs font-medium text-zinc-200 hover:bg-[#262934] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!saveEffectName.trim()}
                className="h-7 px-3 rounded-md bg-zinc-100 text-[#0e0f13] text-xs font-semibold hover:bg-white disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                Save
              </button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
