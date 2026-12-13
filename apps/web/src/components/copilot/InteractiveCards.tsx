import { useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Eye,
  Film,
  Layers,
  Loader2,
  Palette,
  Play,
  SlidersHorizontal,
  Sparkles,
  Subtitles,
  Wand2,
  X,
  ArrowLeftRight,
} from "lucide-react";
import type {
  InteractiveCard,
  ParameterControl,
} from "@/lib/copilot/card-schemas";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export type CardActionPhase = "idle" | "loading" | "success" | "error";

export interface CardActionResult {
  ok: boolean;
  message?: string;
}

export interface InteractiveCardHandlers {
  onApplyCard?: (
    card: InteractiveCard,
    payload?: Record<string, unknown>
  ) => Promise<CardActionResult> | CardActionResult;
  onPreviewCard?: (
    card: InteractiveCard,
    active: boolean,
    payload?: Record<string, unknown>
  ) => Promise<CardActionResult> | CardActionResult;
  onCancelCard?: (card: InteractiveCard) => void;
}

function useCardActionState() {
  const [phase, setPhase] = useState<CardActionPhase>("idle");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const runAction = async (
    fn?: () => Promise<CardActionResult> | CardActionResult
  ) => {
    if (!fn) {
      setPhase("error");
      setFeedback("Action handler is not connected.");
      return;
    }
    setPhase("loading");
    setFeedback(null);
    try {
      const res = await fn();
      if (res.ok) {
        setPhase("success");
        setFeedback(res.message ?? "Applied");
      } else {
        setPhase("error");
        setFeedback(res.message ?? "Operation failed");
      }
    } catch (err) {
      setPhase("error");
      setFeedback(err instanceof Error ? err.message : "Operation failed");
    }
  };

  return {
    phase,
    feedback,
    previewing,
    setPreviewing,
    expanded,
    setExpanded,
    runAction,
    setPhase,
    setFeedback,
  };
}

function CardShell({
  children,
  accentClass = "border-white/[0.08]",
}: {
  children: React.ReactNode;
  accentClass?: string;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: "easeOut" }}
      className={`rounded-xl bg-[#16171b] border ${accentClass} p-3 space-y-2.5 shadow-sm`}
    >
      {children}
    </motion.div>
  );
}

function CardFeedbackBar({
  phase,
  feedback,
}: {
  phase: CardActionPhase;
  feedback: string | null;
}) {
  if (!feedback || phase === "idle") return null;
  return (
    <div
      className={`flex items-center gap-1.5 text-[11px] px-2 py-1 rounded-md border ${
        phase === "success"
          ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-300"
          : phase === "error"
            ? "bg-red-500/10 border-red-500/25 text-red-300"
            : "bg-white/[0.04] border-white/[0.08] text-zinc-300"
      }`}
    >
      {phase === "loading" && <Loader2 className="w-3 h-3 animate-spin shrink-0" />}
      {phase === "success" && <Check className="w-3 h-3 shrink-0" />}
      {phase === "error" && <AlertTriangle className="w-3 h-3 shrink-0" />}
      <span className="truncate">{feedback}</span>
    </div>
  );
}

function DetailsSection({
  details,
  expanded,
}: {
  details?: string;
  expanded: boolean;
}) {
  return (
    <AnimatePresence initial={false}>
      {expanded && details && (
        <motion.div
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: "auto" }}
          exit={{ opacity: 0, height: 0 }}
          className="overflow-hidden"
        >
          <p className="text-[11px] text-zinc-400 leading-relaxed pt-1 border-t border-white/[0.06]">
            {details}
          </p>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function StandardCardFooter({
  state,
  details,
  onPreview,
  onApply,
  applyLabel = "Apply",
  showPreview = true,
}: {
  state: ReturnType<typeof useCardActionState>;
  details?: string;
  onPreview?: () => void;
  onApply: () => void;
  applyLabel?: string;
  showPreview?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-2 pt-0.5">
      <div className="flex items-center gap-1.5">
        {showPreview && onPreview && (
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={state.phase === "loading"}
            onClick={onPreview}
            className={`h-7 px-2.5 text-[11px] gap-1 rounded-lg cursor-pointer ${
              state.previewing
                ? "bg-indigo-500/20 border-indigo-400/40 text-indigo-200"
                : "bg-[#1c1d22] border-white/[0.1] text-zinc-300 hover:bg-[#25262c]"
            }`}
          >
            <Eye className="w-3 h-3" />
            <span>{state.previewing ? "Previewing" : "Preview"}</span>
          </Button>
        )}
        <Button
          type="button"
          size="xs"
          disabled={state.phase === "loading"}
          onClick={onApply}
          className="h-7 px-2.5 text-[11px] gap-1 rounded-lg bg-zinc-100 hover:bg-white text-zinc-900 font-medium cursor-pointer"
        >
          {state.phase === "loading" ? (
            <Loader2 className="w-3 h-3 animate-spin" />
          ) : state.phase === "success" ? (
            <Check className="w-3 h-3" />
          ) : (
            <Play className="w-2.5 h-2.5" />
          )}
          <span>{state.phase === "success" ? "Applied" : applyLabel}</span>
        </Button>
      </div>
      {details && (
        <button
          type="button"
          onClick={() => state.setExpanded((v) => !v)}
          className="inline-flex items-center gap-1 text-[11px] text-zinc-400 hover:text-zinc-200 transition cursor-pointer"
        >
          <span>{state.expanded ? "Less" : "Details"}</span>
          {state.expanded ? (
            <ChevronUp className="w-3 h-3" />
          ) : (
            <ChevronDown className="w-3 h-3" />
          )}
        </button>
      )}
    </div>
  );
}

// 1. Template Card
function TemplateCard({
  card,
  handlers,
}: {
  card: Extract<InteractiveCard, { type: "template" }>;
  handlers: InteractiveCardHandlers;
}) {
  const state = useCardActionState();
  return (
    <CardShell>
      <div className="flex items-start gap-2.5">
        <div
          className="w-11 h-11 rounded-lg shrink-0 border border-white/10 flex items-center justify-center"
          style={{
            background:
              card.previewGradient ??
              "linear-gradient(135deg, rgba(99,102,241,0.35), rgba(16,185,129,0.22))",
          }}
        >
          <Layers className="w-4 h-4 text-white/85" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-xs font-semibold text-zinc-100 truncate">
              {card.name}
            </span>
            {card.category && (
              <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-4 border-white/10 text-zinc-400">
                {card.category}
              </Badge>
            )}
            {card.badge && (
              <Badge className="text-[10px] px-1.5 py-0 h-4 bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                {card.badge}
              </Badge>
            )}
          </div>
          {card.description && (
            <p className="text-[11.5px] text-zinc-400 mt-0.5 line-clamp-2">
              {card.description}
            </p>
          )}
          {card.tags && card.tags.length > 0 && (
            <div className="flex flex-wrap gap-1 mt-1.5">
              {card.tags.map((tag) => (
                <span
                  key={tag}
                  className="text-[10px] px-1.5 py-0.5 rounded bg-white/[0.04] text-zinc-400 border border-white/[0.06]"
                >
                  {tag}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
      <DetailsSection details={card.details} expanded={state.expanded} />
      <CardFeedbackBar phase={state.phase} feedback={state.feedback} />
      <StandardCardFooter
        state={state}
        details={card.details}
        onPreview={() => {
          const next = !state.previewing;
          state.setPreviewing(next);
          void state.runAction(() => handlers.onPreviewCard?.(card, next) ?? { ok: true, message: next ? "Preview active" : "Preview cleared" });
        }}
        onApply={() => void state.runAction(() => handlers.onApplyCard?.(card) ?? { ok: false, message: "No apply handler" })}
        applyLabel="Apply Template"
      />
    </CardShell>
  );
}

// 2. Effect Card
function EffectCard({
  card,
  handlers,
}: {
  card: Extract<InteractiveCard, { type: "effect" }>;
  handlers: InteractiveCardHandlers;
}) {
  const state = useCardActionState();
  return (
    <CardShell>
      <div className="flex items-start gap-2.5">
        <div
          className="w-10 h-10 rounded-lg shrink-0 border border-white/10 flex items-center justify-center"
          style={{
            background:
              card.previewGradient ??
              "linear-gradient(135deg, rgba(245,158,11,0.35), rgba(239,68,68,0.22))",
          }}
        >
          <Sparkles className="w-4 h-4 text-amber-200" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-xs font-semibold text-zinc-100 truncate">
                {card.name}
              </span>
              {card.category && (
                <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-4 border-white/10 text-zinc-400">
                  {card.category}
                </Badge>
              )}
            </div>
            {card.intensity !== undefined && (
              <span className="text-[10px] font-mono text-zinc-400 shrink-0">
                {Math.round(card.intensity * 100)}%
              </span>
            )}
          </div>
          {card.description && (
            <p className="text-[11.5px] text-zinc-400 mt-0.5 line-clamp-2">
              {card.description}
            </p>
          )}
        </div>
      </div>
      <DetailsSection details={card.details} expanded={state.expanded} />
      <CardFeedbackBar phase={state.phase} feedback={state.feedback} />
      <StandardCardFooter
        state={state}
        details={card.details}
        onPreview={() => {
          const next = !state.previewing;
          state.setPreviewing(next);
          void state.runAction(() => handlers.onPreviewCard?.(card, next) ?? { ok: true, message: next ? "Effect previewing" : "Preview off" });
        }}
        onApply={() => void state.runAction(() => handlers.onApplyCard?.(card) ?? { ok: false, message: "No apply handler" })}
        applyLabel="Apply Effect"
      />
    </CardShell>
  );
}

// 3. Transition Card
function TransitionCard({
  card,
  handlers,
}: {
  card: Extract<InteractiveCard, { type: "transition" }>;
  handlers: InteractiveCardHandlers;
}) {
  const state = useCardActionState();
  return (
    <CardShell>
      <div className="flex items-start gap-2.5">
        <div className="w-10 h-10 rounded-lg shrink-0 border border-white/10 bg-gradient-to-br from-sky-500/25 to-indigo-500/20 flex items-center justify-center">
          <ArrowLeftRight className="w-4 h-4 text-sky-300" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-xs font-semibold text-zinc-100">{card.name}</span>
            {card.duration !== undefined && (
              <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-4 border-white/10 text-zinc-400 font-mono">
                {card.duration}s
              </Badge>
            )}
            {card.direction && (
              <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-4 border-white/10 text-zinc-400">
                {card.direction}
              </Badge>
            )}
          </div>
          {card.description && (
            <p className="text-[11.5px] text-zinc-400 mt-0.5">{card.description}</p>
          )}
        </div>
      </div>
      <DetailsSection details={card.details} expanded={state.expanded} />
      <CardFeedbackBar phase={state.phase} feedback={state.feedback} />
      <StandardCardFooter
        state={state}
        details={card.details}
        onPreview={() => {
          const next = !state.previewing;
          state.setPreviewing(next);
          void state.runAction(() => handlers.onPreviewCard?.(card, next) ?? { ok: true, message: next ? "Transition previewing" : "Preview off" });
        }}
        onApply={() => void state.runAction(() => handlers.onApplyCard?.(card) ?? { ok: false, message: "No apply handler" })}
        applyLabel="Select Transition"
      />
    </CardShell>
  );
}

// 4. Preset Card
function PresetCard({
  card,
  handlers,
}: {
  card: Extract<InteractiveCard, { type: "preset" }>;
  handlers: InteractiveCardHandlers;
}) {
  const state = useCardActionState();
  const swatches = card.previewColors?.length
    ? card.previewColors
    : ["#1e1b4b", "#6366f1", "#f59e0b"];

  return (
    <CardShell>
      <div className="flex items-start gap-2.5">
        <div className="w-10 h-10 rounded-lg shrink-0 border border-white/10 overflow-hidden grid grid-cols-3">
          {swatches.slice(0, 3).map((hex, i) => (
            <span key={i} style={{ backgroundColor: hex }} className="h-full w-full" />
          ))}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <Palette className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            <span className="text-xs font-semibold text-zinc-100 truncate">
              {card.name}
            </span>
            {card.category && (
              <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-4 border-white/10 text-zinc-400">
                {card.category}
              </Badge>
            )}
          </div>
          {card.description && (
            <p className="text-[11.5px] text-zinc-400 mt-0.5">{card.description}</p>
          )}
        </div>
      </div>
      <DetailsSection details={card.details} expanded={state.expanded} />
      <CardFeedbackBar phase={state.phase} feedback={state.feedback} />
      <StandardCardFooter
        state={state}
        details={card.details}
        onPreview={() => {
          const next = !state.previewing;
          state.setPreviewing(next);
          void state.runAction(() => handlers.onPreviewCard?.(card, next) ?? { ok: true, message: next ? "Preset previewing" : "Preview off" });
        }}
        onApply={() => void state.runAction(() => handlers.onApplyCard?.(card) ?? { ok: false, message: "No apply handler" })}
        applyLabel="Apply Preset"
      />
    </CardShell>
  );
}

// 5. Caption Style Card
function CaptionStyleCard({
  card,
  handlers,
}: {
  card: Extract<InteractiveCard, { type: "caption-style" }>;
  handlers: InteractiveCardHandlers;
}) {
  const state = useCardActionState();
  return (
    <CardShell>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Subtitles className="w-3.5 h-3.5 text-indigo-400" />
          <span className="text-xs font-semibold text-zinc-100">{card.name}</span>
        </div>
        {card.badge && (
          <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-4 border-white/10 text-zinc-300">
            {card.badge}
          </Badge>
        )}
      </div>
      <div
        className="rounded-lg px-3 py-2 text-center text-xs font-semibold tracking-wide border border-white/[0.06]"
        style={{
          backgroundColor: card.bgColor ?? "rgba(0,0,0,0.55)",
          color: card.accentColor ?? "#f4f4f5",
          fontFamily: card.fontFamily ?? "inherit",
        }}
      >
        {card.sampleText ?? "Captions look crisp on every frame."}
      </div>
      {card.description && (
        <p className="text-[11.5px] text-zinc-400">{card.description}</p>
      )}
      <DetailsSection details={card.details} expanded={state.expanded} />
      <CardFeedbackBar phase={state.phase} feedback={state.feedback} />
      <StandardCardFooter
        state={state}
        details={card.details}
        onPreview={() => {
          const next = !state.previewing;
          state.setPreviewing(next);
          void state.runAction(() => handlers.onPreviewCard?.(card, next) ?? { ok: true, message: next ? "Caption previewing" : "Preview off" });
        }}
        onApply={() => void state.runAction(() => handlers.onApplyCard?.(card) ?? { ok: false, message: "No apply handler" })}
        applyLabel="Use Caption Style"
      />
    </CardShell>
  );
}

// 6. Animation Card
function AnimationCard({
  card,
  handlers,
}: {
  card: Extract<InteractiveCard, { type: "animation" }>;
  handlers: InteractiveCardHandlers;
}) {
  const state = useCardActionState();
  return (
    <CardShell>
      <div className="flex items-start gap-2.5">
        <div className="w-10 h-10 rounded-lg shrink-0 border border-white/10 bg-gradient-to-br from-emerald-500/20 to-teal-500/20 flex items-center justify-center">
          <Wand2 className="w-4 h-4 text-emerald-300" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-xs font-semibold text-zinc-100">{card.name}</span>
            {card.duration !== undefined && (
              <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-4 border-white/10 text-zinc-400 font-mono">
                {card.duration}s
              </Badge>
            )}
            {card.easing && (
              <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-4 border-white/10 text-zinc-400">
                {card.easing}
              </Badge>
            )}
          </div>
          {card.description && (
            <p className="text-[11.5px] text-zinc-400 mt-0.5">{card.description}</p>
          )}
        </div>
      </div>
      <DetailsSection details={card.details} expanded={state.expanded} />
      <CardFeedbackBar phase={state.phase} feedback={state.feedback} />
      <StandardCardFooter
        state={state}
        details={card.details}
        onPreview={() => {
          const next = !state.previewing;
          state.setPreviewing(next);
          void state.runAction(() => handlers.onPreviewCard?.(card, next) ?? { ok: true, message: next ? "Animation previewing" : "Preview off" });
        }}
        onApply={() => void state.runAction(() => handlers.onApplyCard?.(card) ?? { ok: false, message: "No apply handler" })}
        applyLabel="Select Animation"
      />
    </CardShell>
  );
}

// 7. Parameter Card (Sliders, Dropdowns, Toggles, Numeric Inputs)
function ParameterCard({
  card,
  handlers,
}: {
  card: Extract<InteractiveCard, { type: "parameter" }>;
  handlers: InteractiveCardHandlers;
}) {
  const state = useCardActionState();
  const [values, setValues] = useState<Record<string, number | string | boolean>>(() => {
    const initial: Record<string, number | string | boolean> = {};
    card.controls.forEach((ctrl) => {
      initial[ctrl.key] = ctrl.value;
    });
    return initial;
  });

  const updateControl = (ctrl: ParameterControl, nextVal: number | string | boolean) => {
    const nextMap = { ...values, [ctrl.key]: nextVal };
    setValues(nextMap);
    state.setPhase("idle");
    if (state.previewing) {
      void handlers.onPreviewCard?.(card, true, nextMap);
    }
  };

  return (
    <CardShell>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <SlidersHorizontal className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
          <span className="text-xs font-semibold text-zinc-100 truncate">
            {card.title}
          </span>
        </div>
        {card.target && (
          <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-4 border-white/10 text-zinc-400 shrink-0">
            {card.target}
          </Badge>
        )}
      </div>
      {card.description && (
        <p className="text-[11.5px] text-zinc-400">{card.description}</p>
      )}

      <div className="space-y-2.5 pt-1">
        {card.controls.map((ctrl) => {
          const val = values[ctrl.key];
          if (ctrl.kind === "slider") {
            const num = typeof val === "number" ? val : ctrl.value;
            return (
              <div key={ctrl.key} className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-zinc-300">{ctrl.label}</span>
                  <span className="font-mono text-zinc-400">
                    {num}
                    {ctrl.unit ?? ""}
                  </span>
                </div>
                <Slider
                  value={[num]}
                  min={ctrl.min}
                  max={ctrl.max}
                  step={ctrl.step ?? 1}
                  onValueChange={(arr) =>
                    updateControl(ctrl, Array.isArray(arr) ? (arr[0] ?? num) : (arr as number))
                  }
                />
              </div>
            );
          }

          if (ctrl.kind === "select") {
            const strVal = typeof val === "string" ? val : ctrl.value;
            return (
              <div key={ctrl.key} className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-zinc-300">{ctrl.label}</span>
                <Select
                  value={strVal}
                  onValueChange={(next) => {
                    if (next !== null) updateControl(ctrl, next);
                  }}
                >
                  <SelectTrigger className="h-7 w-[140px] bg-[#1c1d22] border-white/[0.1] text-[11px] text-zinc-200">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-[#18191e] border-white/[0.1] text-zinc-200">
                    {ctrl.options.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value} className="text-xs">
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            );
          }

          if (ctrl.kind === "toggle") {
            const checked = typeof val === "boolean" ? val : ctrl.value;
            return (
              <div key={ctrl.key} className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-zinc-300">{ctrl.label}</span>
                <Switch
                  checked={checked}
                  onCheckedChange={(next) => updateControl(ctrl, next)}
                />
              </div>
            );
          }

          // number input
          const numVal = typeof val === "number" ? val : ctrl.value;
          return (
            <div key={ctrl.key} className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-zinc-300">{ctrl.label}</span>
              <div className="flex items-center gap-1">
                <input
                  type="number"
                  value={numVal}
                  min={ctrl.min}
                  max={ctrl.max}
                  step={ctrl.step ?? 0.1}
                  onChange={(e) => {
                    const parsed = Number(e.target.value);
                    if (!Number.isNaN(parsed)) updateControl(ctrl, parsed);
                  }}
                  className="w-20 h-7 px-2 rounded-md bg-[#1c1d22] border border-white/[0.1] text-[11px] font-mono text-zinc-100 focus:outline-none focus:border-indigo-400/50"
                />
                {ctrl.unit && (
                  <span className="text-[10px] text-zinc-400">{ctrl.unit}</span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <DetailsSection details={card.details} expanded={state.expanded} />
      <CardFeedbackBar phase={state.phase} feedback={state.feedback} />
      <StandardCardFooter
        state={state}
        details={card.details}
        onPreview={() => {
          const next = !state.previewing;
          state.setPreviewing(next);
          void state.runAction(
            () =>
              handlers.onPreviewCard?.(card, next, values) ?? {
                ok: true,
                message: next ? "Live parameter preview on" : "Preview off",
              }
          );
        }}
        onApply={() =>
          void state.runAction(
            () =>
              handlers.onApplyCard?.(card, values) ?? {
                ok: false,
                message: "No apply handler",
              }
          )
        }
        applyLabel="Apply Parameters"
      />
    </CardShell>
  );
}

// 8. Comparison Card
function ComparisonCard({
  card,
  handlers,
}: {
  card: Extract<InteractiveCard, { type: "comparison" }>;
  handlers: InteractiveCardHandlers;
}) {
  const state = useCardActionState();
  const [selectedId, setSelectedId] = useState<string>(
    card.selectedOptionId ?? card.options[0]?.id ?? ""
  );

  const selectedOption = card.options.find((o) => o.id === selectedId) ?? card.options[0];

  return (
    <CardShell>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-zinc-100">{card.title}</span>
        <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-4 border-white/10 text-zinc-400">
          {card.options.length} options
        </Badge>
      </div>
      {card.description && (
        <p className="text-[11.5px] text-zinc-400">{card.description}</p>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {card.options.map((opt) => {
          const isSelected = opt.id === selectedId;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                setSelectedId(opt.id);
                state.setPhase("idle");
              }}
              className={`text-left rounded-lg p-2.5 border transition cursor-pointer space-y-1.5 ${
                isSelected
                  ? "bg-indigo-500/12 border-indigo-400/50"
                  : "bg-[#1c1d22] border-white/[0.08] hover:border-white/20"
              }`}
            >
              {opt.previewGradient && (
                <div
                  className="h-8 w-full rounded border border-white/10"
                  style={{ background: opt.previewGradient }}
                />
              )}
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-[11.5px] font-medium text-zinc-100 truncate">
                  {opt.label}
                </span>
                {opt.badge && (
                  <Badge className="text-[9px] px-1 py-0 h-4 bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                    {opt.badge}
                  </Badge>
                )}
              </div>
              {opt.description && (
                <p className="text-[11px] text-zinc-400 line-clamp-2">{opt.description}</p>
              )}
              {opt.metrics && opt.metrics.length > 0 && (
                <div className="space-y-0.5 pt-1 border-t border-white/[0.06]">
                  {opt.metrics.map((m) => (
                    <div key={m.label} className="flex items-center justify-between text-[10px]">
                      <span className="text-zinc-500">{m.label}</span>
                      <span className="text-zinc-300 font-mono">{m.value}</span>
                    </div>
                  ))}
                </div>
              )}
            </button>
          );
        })}
      </div>
      <DetailsSection details={card.details} expanded={state.expanded} />
      <CardFeedbackBar phase={state.phase} feedback={state.feedback} />
      <StandardCardFooter
        state={state}
        details={card.details}
        onPreview={() => {
          const next = !state.previewing;
          state.setPreviewing(next);
          void state.runAction(
            () =>
              handlers.onPreviewCard?.(card, next, { selectedOption }) ?? {
                ok: true,
                message: next ? `Previewing ${selectedOption?.label}` : "Preview off",
              }
          );
        }}
        onApply={() =>
          void state.runAction(
            () =>
              handlers.onApplyCard?.(card, { selectedOption }) ?? {
                ok: false,
                message: "No apply handler",
              }
          )
        }
        applyLabel={selectedOption ? `Apply ${selectedOption.label}` : "Apply Selected"}
      />
    </CardShell>
  );
}

// 9. Confirmation Card
function ConfirmationCard({
  card,
  handlers,
}: {
  card: Extract<InteractiveCard, { type: "confirmation" }>;
  handlers: InteractiveCardHandlers;
}) {
  const state = useCardActionState();
  const [cancelled, setCancelled] = useState(false);

  const severityBorder =
    card.severity === "destructive"
      ? "border-red-500/30"
      : card.severity === "warning"
        ? "border-amber-500/30"
        : "border-white/[0.1]";

  return (
    <CardShell accentClass={severityBorder}>
      <div className="flex items-start gap-2">
        <AlertTriangle
          className={`w-4 h-4 mt-0.5 shrink-0 ${
            card.severity === "destructive"
              ? "text-red-400"
              : card.severity === "warning"
                ? "text-amber-400"
                : "text-indigo-400"
          }`}
        />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-zinc-100">{card.title}</span>
            {cancelled && (
              <Badge variant="outline" className="text-[10px] h-4 border-white/10 text-zinc-400">
                Cancelled
              </Badge>
            )}
          </div>
          <p className="text-[11.5px] text-zinc-300 leading-relaxed">{card.description}</p>
          {card.impact && (
            <p className="text-[11px] text-zinc-400 font-mono bg-white/[0.03] px-2 py-1 rounded border border-white/[0.06]">
              {card.impact}
            </p>
          )}
        </div>
      </div>
      <DetailsSection details={card.details} expanded={state.expanded} />
      <CardFeedbackBar phase={state.phase} feedback={state.feedback} />
      {!cancelled && state.phase !== "success" && (
        <div className="flex items-center justify-between gap-2 pt-0.5">
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              size="xs"
              disabled={state.phase === "loading"}
              onClick={() =>
                void state.runAction(
                  () =>
                    handlers.onApplyCard?.(card) ?? {
                      ok: false,
                      message: "No confirmation handler",
                    }
                )
              }
              className={`h-7 px-2.5 text-[11px] font-medium gap-1 rounded-lg cursor-pointer ${
                card.severity === "destructive"
                  ? "bg-red-500 hover:bg-red-400 text-white"
                  : "bg-zinc-100 hover:bg-white text-zinc-900"
              }`}
            >
              {state.phase === "loading" ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Check className="w-3 h-3" />
              )}
              <span>{card.confirmLabel ?? "Confirm"}</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled={state.phase === "loading"}
              onClick={() => {
                setCancelled(true);
                handlers.onCancelCard?.(card);
              }}
              className="h-7 px-2 text-[11px] text-zinc-400 hover:text-zinc-200 gap-1 cursor-pointer"
            >
              <X className="w-3 h-3" />
              <span>{card.cancelLabel ?? "Cancel"}</span>
            </Button>
          </div>
          {card.details && (
            <button
              type="button"
              onClick={() => state.setExpanded((v) => !v)}
              className="text-[11px] text-zinc-400 hover:text-zinc-200 cursor-pointer"
            >
              {state.expanded ? "Less" : "Details"}
            </button>
          )}
        </div>
      )}
    </CardShell>
  );
}

// 10. Progress Card
function ProgressCard({
  card,
}: {
  card: Extract<InteractiveCard, { type: "progress" }>;
}) {
  return (
    <CardShell>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          {card.status === "running" ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-400 shrink-0" />
          ) : card.status === "completed" ? (
            <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          ) : card.status === "error" ? (
            <AlertTriangle className="w-3.5 h-3.5 text-red-400 shrink-0" />
          ) : (
            <Film className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
          )}
          <span className="text-xs font-semibold text-zinc-100 truncate">
            {card.title}
          </span>
        </div>
        <span className="text-[10.5px] font-mono text-zinc-400 shrink-0">
          {Math.round(card.progress)}%
        </span>
      </div>

      <Progress value={card.progress} className="h-1.5 bg-white/[0.08]" />

      {card.currentStep && (
        <p className="text-[11px] text-zinc-400 truncate">{card.currentStep}</p>
      )}

      {card.steps && card.steps.length > 0 && (
        <div className="space-y-1 pt-1 border-t border-white/[0.06]">
          {card.steps.map((step, idx) => (
            <div key={idx} className="flex items-center gap-2 text-[11px]">
              {step.status === "running" ? (
                <Loader2 className="w-3 h-3 animate-spin text-indigo-400 shrink-0" />
              ) : step.status === "done" ? (
                <Check className="w-3 h-3 text-emerald-400 shrink-0" />
              ) : step.status === "error" ? (
                <AlertTriangle className="w-3 h-3 text-red-400 shrink-0" />
              ) : (
                <span className="w-1.5 h-1.5 rounded-full bg-zinc-600 mx-[3px] shrink-0" />
              )}
              <span
                className={
                  step.status === "done"
                    ? "text-zinc-300"
                    : step.status === "running"
                      ? "text-zinc-100 font-medium"
                      : step.status === "error"
                        ? "text-red-300"
                        : "text-zinc-500"
                }
              >
                {step.label}
              </span>
            </div>
          ))}
        </div>
      )}

      {card.errorMessage && (
        <div className="text-[11px] text-red-300 bg-red-500/10 border border-red-500/25 rounded-md px-2 py-1">
          {card.errorMessage}
        </div>
      )}
    </CardShell>
  );
}

export function InteractiveCardRenderer({
  card,
  handlers,
}: {
  card: InteractiveCard;
  handlers: InteractiveCardHandlers;
}) {
  switch (card.type) {
    case "template":
      return <TemplateCard card={card} handlers={handlers} />;
    case "effect":
      return <EffectCard card={card} handlers={handlers} />;
    case "transition":
      return <TransitionCard card={card} handlers={handlers} />;
    case "preset":
      return <PresetCard card={card} handlers={handlers} />;
    case "caption-style":
      return <CaptionStyleCard card={card} handlers={handlers} />;
    case "animation":
      return <AnimationCard card={card} handlers={handlers} />;
    case "parameter":
      return <ParameterCard card={card} handlers={handlers} />;
    case "comparison":
      return <ComparisonCard card={card} handlers={handlers} />;
    case "confirmation":
      return <ConfirmationCard card={card} handlers={handlers} />;
    case "progress":
      return <ProgressCard card={card} />;
  }
}

export function InteractiveCardDeck({
  cards,
  handlers,
}: {
  cards: InteractiveCard[];
  handlers: InteractiveCardHandlers;
}) {
  if (!cards || cards.length === 0) return null;
  return (
    <div className="grid grid-cols-1 gap-2 pt-1">
      {cards.map((card) => (
        <InteractiveCardRenderer key={card.id} card={card} handlers={handlers} />
      ))}
    </div>
  );
}
