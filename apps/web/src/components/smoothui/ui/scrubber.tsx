"use client";

/**
 * Scrubber — SmoothUI component (vendored from smoothui.dev/scrubber)
 * Spring-physics animated slider with label + value display.
 * Pure neutral dark gray styling, seamless track (no split partitions or dividers).
 * Deps: motion, tailwind, cn utility
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { motion, useMotionValue, useSpring, useTransform } from "motion/react";
import { cn } from "#/lib/utils";

export interface ScrubberProps {
  /** Display label shown on the left */
  label?: string;
  /** Current value (controlled) */
  value: number;
  /** Minimum value */
  min?: number;
  /** Maximum value */
  max?: number;
  /** Step size */
  step?: number;
  /** Number of decimal places to display */
  decimals?: number;
  /** Unit string appended to displayed value, e.g. "%" */
  unit?: string;
  /** Default value to snap to on double-click */
  defaultValue?: number;
  /** Whether the scrubber is disabled */
  disabled?: boolean;
  /** Called on every change */
  onChange: (value: number) => void;
  /** Called when user finishes dragging / releases */
  onCommit?: () => void;
  /** Optional class override for the root element */
  className?: string;
}

function snap(value: number, step: number, min: number, max: number, decimals: number): number {
  const stepped = Math.round((value - min) / step) * step + min;
  const clamped = Math.max(min, Math.min(max, stepped));
  return Number(clamped.toFixed(decimals));
}

export function Scrubber({
  label,
  value,
  min = 0,
  max = 100,
  step = 1,
  decimals = 0,
  unit = "",
  defaultValue,
  disabled = false,
  onChange,
  onCommit,
  className,
}: ScrubberProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editString, setEditString] = useState("");

  // Percentage 0-100
  const pct = Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100));

  // Spring-physics fill width
  const rawPct = useMotionValue(pct);
  const springPct = useSpring(rawPct, { stiffness: 340, damping: 36, mass: 0.5 });
  const fillWidth = useTransform(springPct, (v) => `${v}%`);
  const thumbLeft = useTransform(springPct, (v) => `calc(${v}% - 1px)`);

  useEffect(() => {
    rawPct.set(pct);
  }, [pct, rawPct]);

  const getValueFromEvent = useCallback(
    (clientX: number): number => {
      const track = trackRef.current;
      if (!track) return value;
      const rect = track.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const raw = ratio * (max - min) + min;
      return snap(raw, step, min, max, decimals);
    },
    [value, min, max, step, decimals]
  );

  const isDraggingRef = useRef(false);

  const handlePointerDown = (e: React.PointerEvent) => {
    if (disabled || isEditing) return;
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
    isDraggingRef.current = true;
    const targetEl = e.currentTarget as HTMLElement;
    try {
      targetEl.setPointerCapture(e.pointerId);
    } catch {}

    const next = getValueFromEvent(e.clientX);
    onChange(next);

    let rafId: number | null = null;
    let pendingClientX: number | null = null;
    let lastVal = next;

    const flushScrub = () => {
      rafId = null;
      if (pendingClientX === null || !isDraggingRef.current) return;
      const val = getValueFromEvent(pendingClientX);
      if (val !== lastVal) {
        lastVal = val;
        onChange(val);
      }
    };

    const handlePointerMoveCapture = (ev: PointerEvent) => {
      if (!isDraggingRef.current) return;
      pendingClientX = ev.clientX;
      if (rafId === null) {
        rafId = requestAnimationFrame(flushScrub);
      }
    };

    const handlePointerUpCapture = (ev: PointerEvent) => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        flushScrub();
      }
      if (isDraggingRef.current) {
        isDraggingRef.current = false;
        setIsDragging(false);
        onCommit?.();
      }
      try {
        if (targetEl.hasPointerCapture(ev.pointerId)) {
          targetEl.releasePointerCapture(ev.pointerId);
        }
      } catch {}
      window.removeEventListener("pointermove", handlePointerMoveCapture);
      window.removeEventListener("pointerup", handlePointerUpCapture);
      window.removeEventListener("pointercancel", handlePointerUpCapture);
    };

    window.addEventListener("pointermove", handlePointerMoveCapture);
    window.addEventListener("pointerup", handlePointerUpCapture);
    window.addEventListener("pointercancel", handlePointerUpCapture);
  };

  const handleDoubleClick = useCallback(() => {
    if (disabled) return;
    const def = defaultValue ?? 0;
    onChange(snap(def, step, min, max, decimals));
    onCommit?.();
  }, [disabled, defaultValue, step, min, max, decimals, onChange, onCommit]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (disabled || isEditing) return;
      let next = value;
      const stepMultiplier = e.shiftKey ? 10 : 1;
      const delta = step * stepMultiplier;
      if (e.key === "ArrowRight" || e.key === "ArrowUp") {
        e.preventDefault();
        next = Math.min(max, value + delta);
      } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
        e.preventDefault();
        next = Math.max(min, value - delta);
      } else if (e.key === "Home") {
        e.preventDefault();
        next = min;
      } else if (e.key === "End") {
        e.preventDefault();
        next = max;
      } else {
        return;
      }
      onChange(snap(next, step, min, max, decimals));
      onCommit?.();
    },
    [disabled, isEditing, value, step, min, max, decimals, onChange, onCommit]
  );

  const commitEdit = useCallback(() => {
    const parsed = parseFloat(editString);
    if (!isNaN(parsed)) {
      onChange(snap(parsed, step, min, max, decimals));
      onCommit?.();
    }
    setIsEditing(false);
  }, [editString, step, min, max, decimals, onChange, onCommit]);

  const displayValue =
    decimals > 0 ? value.toFixed(decimals) : Math.round(value).toString();

  return (
    <div
      tabIndex={disabled ? -1 : 0}
      role="slider"
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      onKeyDown={handleKeyDown}
      className={cn(
        "group relative flex items-center justify-between h-9 w-full rounded-xl overflow-hidden select-none transition-colors",
        "bg-[#16171d] border border-[#24252d]",
        isDragging && "border-zinc-400 ring-1 ring-zinc-400/20 bg-[#1c1d24]",
        !isDragging && !disabled && "hover:border-zinc-500 hover:bg-[#1a1b22]",
        disabled && "opacity-40 cursor-not-allowed",
        className
      )}
      onPointerDown={handlePointerDown}
      onDoubleClick={handleDoubleClick}
      ref={trackRef}
      style={{ cursor: disabled ? "not-allowed" : "ew-resize" }}
    >
      {/* 1. Filled Progress Bar — smooth neutral dark grey fill matching General section */}
      <motion.div
        className="absolute inset-y-0 left-0 bg-[#252630] pointer-events-none"
        style={{ width: fillWidth }}
      />

      {/* 2. Spring Vertical Thumb Indicator */}
      <motion.div
        className="absolute top-1 bottom-1 w-0.5 rounded-full bg-white/90 shadow-xs pointer-events-none"
        style={{ left: thumbLeft }}
      />

      {/* 3. Seamless Content Layer — unified text with NO boxes, dividers, or partition borders */}
      <div className="relative z-10 flex items-center justify-between w-full h-full px-3.5 pointer-events-none">
        {/* Label on the left */}
        {label && (
          <span className="text-xs font-medium text-zinc-300 group-hover:text-white transition truncate">
            {label}
          </span>
        )}

        {/* Value on the right */}
        <div className="pointer-events-auto shrink-0 pl-2">
          {isEditing ? (
            <input
              type="number"
              step={step}
              value={editString}
              onChange={(e) => setEditString(e.target.value)}
              onBlur={commitEdit}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitEdit();
                if (e.key === "Escape") setIsEditing(false);
              }}
              autoFocus
              className="w-16 bg-[#0a0b10] text-white text-right text-xs font-mono px-1.5 py-0.5 rounded border border-zinc-500 focus:outline-none"
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
            />
          ) : (
            <span
              className="text-xs font-mono text-zinc-300 group-hover:text-white transition tabular-nums cursor-text"
              onClick={(e) => {
                e.stopPropagation();
                setEditString(value.toString());
                setIsEditing(true);
              }}
              onPointerDown={(e) => e.stopPropagation()}
            >
              {displayValue}
              {unit}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
