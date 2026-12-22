import { useState } from "react";
import { Paintbrush } from "lucide-react";
import type { TimelineClip } from "@/types/editor";
import { createDefaultClipMatteState } from "@/lib/matting/types";
import { SliderRow } from "@/components/ui/slider-row";

export interface MatteBrushState {
  clipId: string;
  mode: "add" | "remove" | "restore";
  radius: number;
  scope?: "matte" | "text" | "effect";
  windowDurationSec?: number;
}

interface MatteBrushControlsProps {
  targetClip: TimelineClip;
  activeMatteBrush: MatteBrushState | null;
  onChangeMatteBrush?: (brush: MatteBrushState | null) => void;
  onUpdateClip?: (id: string, updates: Partial<TimelineClip>) => void;
  label?: string;
  scope?: "matte" | "text" | "effect";
}

/**
 * Shared Mask & Refine Brush controls for Background & Matte, Scoped Effects
 * (Subject / Background), and Behind-Subject Text segmentation.
 */
export function MatteBrushControls({
  targetClip,
  activeMatteBrush,
  onChangeMatteBrush,
  onUpdateClip,
  label = "Refine Mask Brush",
  scope = "matte",
}: MatteBrushControlsProps) {
  const [rangeMode, setRangeMode] = useState<"frame" | "window" | "all">("all");
  const [windowSec, setWindowSec] = useState<number>(5);
  const resolvedWindowSec =
    rangeMode === "frame" ? 0.1 : rangeMode === "window" ? windowSec : undefined;
  const isBrushingThisClip =
    activeMatteBrush?.clipId === targetClip.id &&
    (activeMatteBrush?.scope ?? "matte") === scope;
  const allStrokes = targetClip.matte?.strokes ?? [];
  const strokes = allStrokes.filter((s) => (s.scope ?? "matte") === scope);

  const applyWindowToLastStroke = (nextWin: number | undefined) => {
    if (!onUpdateClip || strokes.length === 0 || !targetClip.matte) return;
    const lastId = strokes[strokes.length - 1].id;
    const nextAll = allStrokes.map((s) => {
      if (s.id !== lastId) return s;
      if (nextWin === undefined) {
        const { timeRange: _drop, ...rest } = s;
        return rest;
      }
      if (s.timeRange) {
        const mid = (s.timeRange[0] + s.timeRange[1]) * 0.5;
        const start = Math.max(0, mid - nextWin / 2);
        return {
          ...s,
          timeRange: [Number(start.toFixed(2)), Number((start + nextWin).toFixed(2))] as [number, number],
        };
      }
      return s;
    });
    onUpdateClip(targetClip.id, {
      matte: { ...targetClip.matte, strokes: nextAll },
    });
  };
  const handleToggleMode = (mode: "add" | "remove" | "restore") => {
    if (!onChangeMatteBrush) return;
    if (isBrushingThisClip && activeMatteBrush?.mode === mode) {
      onChangeMatteBrush(null);
    } else {
      onChangeMatteBrush({
        clipId: targetClip.id,
        mode,
        radius: activeMatteBrush?.radius ?? 0.04,
        scope,
        windowDurationSec: resolvedWindowSec,
      });
    }
  };

  const handleClearStrokes = () => {
    if (!onUpdateClip) return;
    const baseMatte = targetClip.matte ?? createDefaultClipMatteState(false, "foreground-behind");
    onUpdateClip(targetClip.id, {
      matte: {
        ...baseMatte,
        strokes: allStrokes.filter((s) => (s.scope ?? "matte") !== scope),
      },
    });
  };

  return (
    <div
      data-matte-brush-controls="true"
      className="p-2.5 rounded-xl bg-[#14151a] border border-[#24252d] space-y-2"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-zinc-200 flex items-center gap-1.5">
          <Paintbrush className="w-3.5 h-3.5 text-zinc-400" />
          {label}
          {isBrushingThisClip && activeMatteBrush && (
            <span className="px-1.5 py-0.5 rounded bg-zinc-100 text-[#0e0f13] text-[9.5px] font-semibold capitalize">
              {activeMatteBrush.mode}
            </span>
          )}
        </span>
        {strokes.length > 0 && (
          <button
            type="button"
            onClick={handleClearStrokes}
            className="text-[10px] text-zinc-400 hover:text-zinc-200 cursor-pointer"
          >
            Clear ({strokes.length})
          </button>
        )}
      </div>

      <div className="grid grid-cols-3 gap-1">
        {(
          [
            { id: "add", label: "Add" },
            { id: "remove", label: "Remove" },
            { id: "restore", label: "Restore" },
          ] as const
        ).map((m) => {
          const active = isBrushingThisClip && activeMatteBrush?.mode === m.id;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => handleToggleMode(m.id)}
              className={`h-7 rounded-md text-[10.5px] font-medium border transition-colors cursor-pointer ${
                active
                  ? "bg-zinc-100 border-zinc-100 text-[#0e0f13]"
                  : "bg-[#0e0f13] border-[#24252d] text-zinc-300 hover:bg-[#1e2028]"
              }`}
            >
              {m.label}
            </button>
          );
        })}
      </div>

      {isBrushingThisClip && activeMatteBrush && onChangeMatteBrush && (
        <SliderRow
          label="Brush Size"
          value={Math.round(activeMatteBrush.radius * 100)}
          min={1}
          max={12}
          step={1}
          unit="%"
          labelWidth="w-20"
          onChange={(v) =>
            onChangeMatteBrush({
              ...activeMatteBrush,
              radius: v / 100,
            })
          }
        />
      )}

      <div className="flex items-center justify-between gap-2 pt-0.5">
        <span className="text-[10.5px] text-zinc-400">Apply to</span>
        <div className="flex items-center gap-0.5 bg-[#0e0f13] p-0.5 rounded-md border border-[#24252d]">
          {(
            [
              { id: "frame", label: "This Frame" },
              { id: "window", label: `${windowSec}s` },
              { id: "all", label: "All" },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                setRangeMode(opt.id);
                const nextWin =
                  opt.id === "frame" ? 0.1 : opt.id === "window" ? windowSec : undefined;
                if (isBrushingThisClip && activeMatteBrush && onChangeMatteBrush) {
                  onChangeMatteBrush({
                    ...activeMatteBrush,
                    windowDurationSec: nextWin,
                  });
                }
                applyWindowToLastStroke(nextWin);
              }}
              className={`px-2 py-0.5 rounded text-[10px] font-medium transition-colors cursor-pointer ${
                rangeMode === opt.id
                  ? "bg-[#24252d] text-zinc-100"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {rangeMode === "window" && (
        <SliderRow
          label="Duration"
          value={windowSec}
          min={0.5}
          max={30}
          step={0.5}
          decimals={1}
          unit="s"
          labelWidth="w-20"
          onChange={(v) => {
            setWindowSec(v);
            if (isBrushingThisClip && activeMatteBrush && onChangeMatteBrush) {
              onChangeMatteBrush({
                ...activeMatteBrush,
                windowDurationSec: v,
              });
            }
            applyWindowToLastStroke(v);
          }}
        />
      )}
    </div>
  );
}
