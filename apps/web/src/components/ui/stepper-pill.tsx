import React, { useState, useEffect, useRef } from "react";
import { ChevronUp, ChevronDown } from "lucide-react";

export interface StepperPillProps {
  prefix: string;
  value: number;
  unit?: string;
  step?: number;
  min?: number;
  max?: number;
  decimals?: number;
  className?: string;
  onChange: (val: number) => void;
}

export function StepperPill({
  prefix,
  value,
  unit = "px",
  step = 1,
  min = -9999,
  max = 9999,
  decimals,
  className = "",
  onChange,
}: StepperPillProps) {
  const [isEditing, setIsEditing] = useState(false);
  const safeVal = Number.isFinite(value) ? value : 0;

  const formatValue = (v: number) => {
    if (decimals !== undefined && decimals > 0) {
      const fixed = v.toFixed(decimals);
      return fixed.includes(".") ? fixed.replace(/\.?0+$/, "") : fixed;
    }
    return Math.round(v).toString();
  };

  const [inputVal, setInputVal] = useState(formatValue(safeVal));
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Drag-scrub state
  const isDraggingRef = useRef(false);
  const startXRef = useRef(0);
  const startValRef = useRef(0);

  useEffect(() => {
    if (!isEditing) {
      setInputVal(formatValue(Number.isFinite(value) ? value : 0));
    }
  }, [value, isEditing, decimals]);

  const commitValue = () => {
    const parsed = parseFloat(inputVal);
    if (!isNaN(parsed)) {
      const clamped = Math.max(min, Math.min(max, parsed));
      const finalized = decimals !== undefined ? Number(clamped.toFixed(decimals)) : Math.round(clamped);
      onChange(finalized);
    }
    setIsEditing(false);
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (isEditing) return;
    isDraggingRef.current = false;
    startXRef.current = e.clientX;
    startValRef.current = Number.isFinite(value) ? value : 0;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (isEditing || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const deltaX = e.clientX - startXRef.current;
    if (!isDraggingRef.current && Math.abs(deltaX) > 2) {
      isDraggingRef.current = true;
    }
    if (isDraggingRef.current) {
      const multiplier = e.shiftKey ? 10 : e.altKey ? 0.2 : 1;
      const stepVal = step * multiplier;
      const newVal = startValRef.current + (deltaX * stepVal) / 1.5;
      const stepped =
        decimals !== undefined && decimals > 0
          ? Number(newVal.toFixed(decimals))
          : Math.round(newVal);
      const clamped = Math.max(min, Math.min(max, stepped));
      onChange(clamped);
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (!isDraggingRef.current && !isEditing) {
      setIsEditing(true);
      setTimeout(() => inputRef.current?.select(), 0);
    }
    isDraggingRef.current = false;
  };

  return (
    <div
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      className={`flex-1 min-w-0 flex items-center justify-between h-7.5 bg-[#1a1b22] border border-[#292a34] hover:border-zinc-500 rounded-lg px-1.5 transition select-none group cursor-ew-resize relative ${className}`}
    >
      <span className="text-[10px] font-mono text-zinc-400 font-semibold shrink-0 select-none pointer-events-none">
        {prefix}
      </span>

      {isEditing ? (
        <input
          ref={inputRef}
          type="number"
          step={step}
          value={inputVal}
          onChange={(e) => setInputVal(e.target.value)}
          onBlur={commitValue}
          onKeyDown={(e) => {
            if (e.key === "Enter") commitValue();
            if (e.key === "Escape") setIsEditing(false);
          }}
          autoFocus
          className="flex-1 min-w-0 bg-transparent text-white text-center text-xs font-mono font-medium focus:outline-none cursor-text"
        />
      ) : (
        <span className="flex-1 min-w-0 text-center text-[11px] font-mono text-zinc-200 hover:text-white truncate whitespace-nowrap px-0.5 pointer-events-none">
          {formatValue(safeVal)}
          {unit ? <span className="text-zinc-400 text-[10px] ml-0.5">{unit}</span> : null}
        </span>
      )}

      {/* Up / Down Stepper Arrows */}
      <div className="flex flex-col shrink-0 opacity-50 group-hover:opacity-100 transition -mr-0.5">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            const next = decimals !== undefined ? Number((safeVal + step).toFixed(decimals)) : safeVal + step;
            onChange(Math.min(max, next));
          }}
          className="text-zinc-400 hover:text-white transition cursor-pointer p-0.5"
        >
          <ChevronUp className="w-2.5 h-2.5" />
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            const prev = decimals !== undefined ? Number((safeVal - step).toFixed(decimals)) : safeVal - step;
            onChange(Math.max(min, prev));
          }}
          className="text-zinc-400 hover:text-white transition cursor-pointer p-0.5"
        >
          <ChevronDown className="w-2.5 h-2.5" />
        </button>
      </div>
    </div>
  );
}
