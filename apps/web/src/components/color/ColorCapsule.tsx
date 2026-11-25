import React, { useState, useRef, useEffect } from "react";

interface ColorCapsuleProps {
  label: string;
  value: number;
  defaultValue?: number;
  min?: number;
  max?: number;
  step?: number;
  decimals?: number;
  unit?: string;
  onChange: (val: number) => void;
  onCommit?: () => void;
}

export function ColorCapsule({
  label,
  value,
  defaultValue = 0,
  min = -100,
  max = 100,
  step = 1,
  decimals = 0,
  unit = "",
  onChange,
  onCommit,
}: ColorCapsuleProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [editString, setEditString] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const startXRef = useRef(0);
  const startValRef = useRef(0);

  const safeVal = Number.isFinite(value) ? value : defaultValue;
  const displayVal = decimals > 0 ? safeVal.toFixed(decimals) : Math.round(safeVal).toString();

  const handlePointerDown = (e: React.PointerEvent) => {
    if (isEditing) return;
    startXRef.current = e.clientX;
    startValRef.current = safeVal;
    setIsDragging(true);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDragging) return;
    const deltaX = e.clientX - startXRef.current;
    const multiplier = e.shiftKey ? 5 : e.altKey ? 0.2 : 1;
    const scaleFactor = (max - min) / 250;
    const effectiveStep = step < 1 ? step * 0.8 : scaleFactor;
    const rawVal = startValRef.current + deltaX * effectiveStep * multiplier;
    const clamped = Math.max(min, Math.min(max, rawVal));
    const snapped = Math.round(clamped / step) * step;
    onChange(Number(snapped.toFixed(decimals)));
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (isDragging) {
      try {
        (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
      } catch {}
      setIsDragging(false);
      onCommit?.();
    }
  };

  const handleDoubleClick = () => {
    onChange(defaultValue);
    onCommit?.();
  };

  const commitInlineEdit = () => {
    const parsed = parseFloat(editString);
    if (!isNaN(parsed)) {
      const clamped = Math.max(min, Math.min(max, parsed));
      onChange(Number(clamped.toFixed(decimals)));
      onCommit?.();
    }
    setIsEditing(false);
  };

  return (
    <div
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onDoubleClick={handleDoubleClick}
      className={`group flex items-center h-10 w-full rounded-xl bg-[#181920] border transition cursor-ew-resize select-none overflow-hidden ${
        isDragging
          ? "border-zinc-400 ring-1 ring-zinc-400/30 bg-[#22232c]"
          : "border-[#252733] hover:border-zinc-500/80"
      }`}
      title={`${label}: Drag to adjust, Double-click to reset`}
    >
      {/* Left Capsule Half: Label */}
      <div className="flex-1 h-full px-3.5 flex items-center bg-[#20212a] border-r border-[#2a2c3a] text-xs font-medium text-zinc-200 group-hover:text-white transition">
        <span>{label}</span>
      </div>

      {/* Right Capsule Half: Number */}
      <div className="w-24 h-full px-3 flex items-center justify-end bg-[#15161d] text-xs font-mono text-zinc-300">
        {isEditing ? (
          <input
            type="number"
            step={step}
            value={editString}
            onChange={(e) => setEditString(e.target.value)}
            onBlur={commitInlineEdit}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitInlineEdit();
              if (e.key === "Escape") setIsEditing(false);
            }}
            autoFocus
            className="w-full bg-[#0d0e13] text-white text-right text-xs font-mono px-1 py-0.5 rounded border border-zinc-500 focus:outline-none"
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
          />
        ) : (
          <div
            onClick={(e) => {
              e.stopPropagation();
              setEditString(safeVal.toString());
              setIsEditing(true);
            }}
            className="cursor-text hover:text-white transition"
          >
            <span>{displayVal}{unit}</span>
          </div>
        )}
      </div>
    </div>
  );
}
