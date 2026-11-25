import { useState, useRef, useCallback, useEffect } from "react";
import { RotateCcw, ChevronDown, CircleDot } from "lucide-react";
import type { ColorWheelValue } from "@/types/editor";

interface ColorWheelsProps {
  lift: ColorWheelValue;
  gamma: ColorWheelValue;
  gain: ColorWheelValue;
  saturation?: number;
  onChangeLift: (val: ColorWheelValue) => void;
  onChangeGamma: (val: ColorWheelValue) => void;
  onChangeGain: (val: ColorWheelValue) => void;
  onChangeSaturation?: (sat: number) => void;
  onCommit: () => void;
}

interface SingleWheelProps {
  label: string;
  subtitle?: string;
  value: ColorWheelValue;
  onChange: (val: ColorWheelValue) => void;
  onCommit: () => void;
}

function SingleWheel({ label, value, onChange, onCommit }: SingleWheelProps) {
  const wheelRef = useRef<HTMLDivElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const rafId = useRef<number | null>(null);
  const pendingCoords = useRef<{ clientX: number; clientY: number } | null>(null);

  // Position is normalized -1 to +1
  const x = value?.x ?? 0;
  const y = value?.y ?? 0;
  const luma = value?.luma ?? 0;

  // Convert normalized x,y to percentage for CSS placement
  // center is at 50%, radius is 40% of wheel
  const puckLeft = 50 + x * 40;
  const puckTop = 50 + y * 40;
  const isMoved = Math.hypot(x, y) > 0.02;

  const processPointer = useCallback(
    (clientX: number, clientY: number) => {
      if (!wheelRef.current) return;
      const rect = wheelRef.current.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;
      const radius = rect.width / 2;

      let dx = (clientX - centerX) / radius;
      let dy = (clientY - centerY) / radius;
      const dist = Math.hypot(dx, dy);

      // Clamp to unit circle with smooth falloff
      if (dist > 1) {
        dx /= dist;
        dy /= dist;
      }

      onChange({
        x: Number(dx.toFixed(3)),
        y: Number(dy.toFixed(3)),
        luma,
      });
    },
    [onChange, luma]
  );

  const schedulePointerUpdate = useCallback(
    (clientX: number, clientY: number) => {
      pendingCoords.current = { clientX, clientY };
      if (rafId.current === null) {
        rafId.current = requestAnimationFrame(() => {
          rafId.current = null;
          if (pendingCoords.current) {
            processPointer(pendingCoords.current.clientX, pendingCoords.current.clientY);
          }
        });
      }
    },
    [processPointer]
  );

  useEffect(() => {
    return () => {
      if (rafId.current !== null) {
        cancelAnimationFrame(rafId.current);
      }
    };
  }, []);

  const handlePointerDown = (e: React.PointerEvent) => {
    e.preventDefault();
    setIsDragging(true);
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    processPointer(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDragging) return;
    schedulePointerUpdate(e.clientX, e.clientY);
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (!isDragging) return;
    setIsDragging(false);
    if (rafId.current !== null) {
      cancelAnimationFrame(rafId.current);
      rafId.current = null;
    }
    if (pendingCoords.current) {
      processPointer(pendingCoords.current.clientX, pendingCoords.current.clientY);
    }
    (e.target as HTMLElement).releasePointerCapture?.(e.pointerId);
    onCommit();
  };

  const handleReset = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    onChange({ x: 0, y: 0, luma: 0 });
    onCommit();
  };

  return (
    <div className="flex-1 flex flex-col items-center min-w-0">
      {/* Circular Color Wheel */}
      <div
        ref={wheelRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onDoubleClick={handleReset}
        className="relative w-22 h-22 rounded-full p-[2px] select-none cursor-crosshair group shadow-md"
        style={{
          background:
            "conic-gradient(from 90deg, #ff0000 0deg, #ffff00 60deg, #00ff00 120deg, #00ffff 180deg, #0000ff 240deg, #ff00ff 300deg, #ff0000 360deg)",
        }}
      >
        {/* Inner Dark Gamut Well */}
        <div className="w-full h-full rounded-full bg-[#121318] relative overflow-hidden flex items-center justify-center border border-black/60">
          {/* SVG Connection vector line when puck is moved */}
          <svg className="absolute inset-0 w-full h-full pointer-events-none">
            {isMoved && (
              <line
                x1="50%"
                y1="50%"
                x2={`${puckLeft}%`}
                y2={`${puckTop}%`}
                stroke="#4ade80"
                strokeWidth="1.2"
                strokeOpacity="0.8"
              />
            )}
          </svg>

          {/* Subtle Precision Axes */}
          <div className="absolute w-full h-px bg-white/[0.08]" />
          <div className="absolute h-full w-px bg-white/[0.08]" />
          <div className="w-1.5 h-1.5 rounded-full border border-white/20" />

          {/* Interactive Precision Draggable Puck */}
          <div
            style={{
              left: `${puckLeft}%`,
              top: `${puckTop}%`,
            }}
            className={`absolute w-3.5 h-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 transition-transform duration-75 flex items-center justify-center shadow-md ${
              isMoved
                ? "border-[#4ade80] bg-[#121318] shadow-[0_0_8px_rgba(74,222,128,0.5)]"
                : "border-white bg-[#181920]"
            }`}
          >
            <div className={`w-1 h-1 rounded-full ${isMoved ? "bg-[#4ade80]" : "bg-white"}`} />
          </div>
        </div>
      </div>

      {/* Luma capsule readout / scrub */}
      <div className="w-full mt-2 bg-[#18181c] border border-[#27272e] rounded-lg flex items-center justify-between px-2 py-1 select-none">
        <span className="text-[10px] text-slate-400 font-medium">Luma</span>
        <input
          type="number"
          step="0.01"
          min="-1"
          max="1"
          value={luma >= 0 ? luma.toFixed(2) : luma.toFixed(2)}
          onChange={(e) =>
            onChange({
              x,
              y,
              luma: parseFloat(e.target.value) || 0,
            })
          }
          className="w-12 text-right bg-transparent text-white font-mono text-[10px] focus:outline-none"
        />
      </div>
    </div>
  );
}

export function ColorWheels({
  lift,
  gamma,
  gain,
  saturation,
  onChangeLift,
  onChangeGamma,
  onChangeGain,
  onChangeSaturation,
  onCommit,
}: ColorWheelsProps) {
  const handleResetAll = () => {
    onChangeLift({ x: 0, y: 0, luma: 0 });
    onChangeGamma({ x: 0, y: 0, luma: 0 });
    onChangeGain({ x: 0, y: 0, luma: 0 });
    if (onChangeSaturation) onChangeSaturation(0);
    onCommit();
  };

  return (
    <div className="flex flex-col gap-2 p-2.5 rounded-xl bg-[#12131a] border border-[#20222e] shrink-0">
      {/* Wheels Header Row: Lift, Gamma (with reset), Gain */}
      <div className="flex items-center justify-between px-2 text-xs font-semibold text-slate-300">
        <span className="flex-1 text-center">Lift</span>
        <div className="flex-1 flex items-center justify-center gap-1.5">
          <span>Gamma</span>
          <button
            type="button"
            onClick={handleResetAll}
            className="p-0.5 rounded text-slate-400 hover:text-white transition cursor-pointer"
            title="Reset All Color Wheels"
          >
            <RotateCcw className="w-3 h-3" />
          </button>
        </div>
        <span className="flex-1 text-center">Gain</span>
      </div>

      {/* 3 Wheels: Lift, Gamma, Gain */}
      <div className="flex items-start justify-between gap-2 pt-1">
        <SingleWheel label="Lift" value={lift} onChange={onChangeLift} onCommit={onCommit} />
        <SingleWheel label="Gamma" value={gamma} onChange={onChangeGamma} onCommit={onCommit} />
        <SingleWheel label="Gain" value={gain} onChange={onChangeGain} onCommit={onCommit} />
      </div>

      {/* Grade Saturation Full-Width Capsule (Matching Image 4) */}
      {onChangeSaturation && (
        <div className="w-full mt-2 bg-[#18181c] border border-[#27272e] rounded-lg flex items-center justify-between px-3 py-1.5 select-none">
          <span className="text-xs text-slate-300 font-medium">Grade saturation</span>
          <div className="flex items-center gap-2">
            <input
              type="range"
              min="-100"
              max="100"
              value={saturation || 0}
              onChange={(e) => onChangeSaturation(parseInt(e.target.value, 10))}
              className="w-20 accent-indigo-500 h-1 bg-[#262833] rounded-lg cursor-pointer"
            />
            <span className="font-mono text-xs text-white min-w-[40px] text-right">
              {100 + (saturation || 0)}%
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
