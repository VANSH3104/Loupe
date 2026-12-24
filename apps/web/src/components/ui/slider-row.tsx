import { useState, useEffect } from "react";

export interface SliderRowProps {
  label: string;
  value: number;
  unit?: string;
  min?: number;
  max?: number;
  step?: number;
  decimals?: number;
  defaultValue?: number;
  labelWidth?: string;
  className?: string;
  onChange: (val: number) => void;
  onCommit?: (val: number) => void;
}

export function SliderRow({
  label,
  value,
  unit = "%",
  min = 0,
  max = 100,
  step = 1,
  decimals = 0,
  defaultValue = 100,
  labelWidth = "w-16",
  className = "",
  onChange,
  onCommit,
}: SliderRowProps) {
  const [isEditing, setIsEditing] = useState(false);
  const clampedDefault = Math.max(min, Math.min(max, defaultValue));
  const safeVal = Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : clampedDefault;
  const [inputVal, setInputVal] = useState(
    decimals > 0 ? safeVal.toFixed(decimals) : Math.round(safeVal).toString()
  );

  useEffect(() => {
    if (!isEditing) {
      const v = Number.isFinite(value) ? value : defaultValue;
      setInputVal(decimals > 0 ? v.toFixed(decimals) : Math.round(v).toString());
    }
  }, [value, decimals, defaultValue, isEditing]);

  const displayVal = decimals > 0 ? safeVal.toFixed(decimals) : Math.round(safeVal).toString();

  const commitValue = () => {
    const parsed = parseFloat(inputVal);
    if (!isNaN(parsed)) {
      const clamped = Math.max(min, Math.min(max, parsed));
      const next = Number(clamped.toFixed(decimals));
      onChange(next);
      onCommit?.(next);
    }
    setIsEditing(false);
  };

  const span = max - min;
  const percentage = span > 0 ? Math.max(0, Math.min(100, ((safeVal - min) / span) * 100)) : 0;

  return (
    <div
      className={`flex items-center justify-between gap-2 select-none ${className}`}
    >
      <span
        title={label}
        className={`text-xs text-zinc-300 font-medium ${labelWidth} shrink-0 truncate`}
      >
        {label}
      </span>

      {/* Custom Neutral Grey Range Slider Track */}
      <div className="flex-1 min-w-[60px] relative flex items-center h-5">
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={safeVal}
          onChange={(e) => onChange(parseFloat(e.target.value))}
          onPointerUp={(e) => onCommit?.(parseFloat((e.target as HTMLInputElement).value))}
          onKeyUp={(e) => onCommit?.(parseFloat((e.target as HTMLInputElement).value))}
          onBlur={(e) => onCommit?.(parseFloat(e.target.value))}
          className="w-full h-1 bg-[#262832] rounded-full appearance-none cursor-pointer focus:outline-none accent-zinc-200"
          style={{
            background: `linear-gradient(to right, #a1a1aa 0%, #a1a1aa ${percentage}%, #262832 ${percentage}%, #262832 100%)`,
          }}
        />
      </div>

      {/* Value Readout Capsule */}
      <div className="w-16 h-7 bg-[#1a1b22] border border-[#292a34] hover:border-zinc-500 rounded-md flex items-center justify-center px-1.5 shrink-0 transition select-none">
        {isEditing ? (
          <input
            type="number"
            step={step}
            value={inputVal}
            onChange={(e) => setInputVal(e.target.value)}
            onBlur={commitValue}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Enter") commitValue();
              if (e.key === "Escape") setIsEditing(false);
            }}
            autoFocus
            className="w-full bg-transparent text-white text-center text-xs font-mono font-medium focus:outline-none"
          />
        ) : (
          <span
            onClick={() => {
              setInputVal(decimals > 0 ? safeVal.toFixed(decimals) : Math.round(safeVal).toString());
              setIsEditing(true);
            }}
            className="text-xs font-mono text-zinc-200 cursor-text hover:text-white truncate whitespace-nowrap"
          >
            {displayVal} {unit}
          </span>
        )}
      </div>
    </div>
  );
}
