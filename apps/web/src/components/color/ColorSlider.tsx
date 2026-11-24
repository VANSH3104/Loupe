import { useCallback } from "react";

interface ColorSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  defaultValue?: number;
  format?: (val: number) => string;
  gradient?: "temperature" | "tint" | "none";
  onChange: (val: number) => void;
  onChangeEnd?: () => void;
}

export function ColorSlider({
  label,
  value,
  min,
  max,
  step = 1,
  defaultValue = 0,
  format,
  gradient = "none",
  onChange,
  onChangeEnd,
}: ColorSliderProps) {
  const percentage = Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100));

  const formatDisplay = useCallback(
    (v: number) => {
      if (format) return format(v);
      if (v > 0) return `+${v.toFixed(step < 1 ? 2 : 0)}`;
      return v.toFixed(step < 1 ? 2 : 0);
    },
    [format, step]
  );

  const getTrackBackground = () => {
    if (gradient === "temperature") {
      // Blue -> Center Neutral -> Orange
      return "linear-gradient(90deg, #3b82f6 0%, #64748b 50%, #f97316 100%)";
    }
    if (gradient === "tint") {
      // Green -> Center Neutral -> Magenta
      return "linear-gradient(90deg, #22c55e 0%, #64748b 50%, #d946ef 100%)";
    }
    // Default subtle purple active fill
    return `linear-gradient(90deg, #8b5cf6 0%, #6366f1 ${percentage}%, #1e2235 ${percentage}%, #1e2235 100%)`;
  };

  return (
    <div className="flex flex-col gap-1 select-none group">
      <div className="flex items-center justify-between text-[11px]">
        <span
          onDoubleClick={() => {
            onChange(defaultValue);
            onChangeEnd?.();
          }}
          className="text-slate-300 font-medium cursor-pointer hover:text-white transition"
          title="Double-click to reset"
        >
          {label}
        </span>
        <span className="font-mono text-[10px] text-slate-400 group-hover:text-slate-200 transition">
          {formatDisplay(value)}
        </span>
      </div>

      <div className="relative flex items-center h-4">
        {/* Track */}
        <div
          style={{ background: getTrackBackground() }}
          className="w-full h-1.5 rounded-full overflow-hidden relative shadow-inner cursor-pointer"
        />

        {/* Real HTML Range for maximum responsiveness & accessibility */}
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onChange(parseFloat(e.target.value))}
          onPointerUp={() => onChangeEnd?.()}
          onKeyUp={() => onChangeEnd?.()}
          onDoubleClick={() => {
            onChange(defaultValue);
            onChangeEnd?.();
          }}
          className="absolute inset-0 w-full h-full opacity-0 cursor-ew-resize"
        />

        {/* Visible Custom Thumb */}
        <div
          style={{ left: `calc(${percentage}% - 6px)` }}
          className="w-3 h-3 rounded-full bg-white shadow-md border border-[#12141e] pointer-events-none absolute top-1/2 -translate-y-1/2 transition-transform duration-75 group-hover:scale-110"
        />
      </div>
    </div>
  );
}
