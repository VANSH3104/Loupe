import { useState, useRef, useCallback, useEffect } from "react";
import { RotateCcw, ChevronDown, CircleDot } from "lucide-react";
import type { ColorWheelValue } from "@/types/editor";

interface ColorWheelsProps {
  lift: ColorWheelValue;
  gamma: ColorWheelValue;
  gain: ColorWheelValue;
  onChangeLift: (val: ColorWheelValue) => void;
  onChangeGamma: (val: ColorWheelValue) => void;
  onChangeGain: (val: ColorWheelValue) => void;
  onCommit: () => void;
}

interface SingleWheelProps {
  label: string;
  subtitle: string;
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

  const lumaPercentage = Math.max(0, Math.min(100, ((luma + 1) / 2) * 100));

  return (
    <div className="flex-1 flex flex-col items-center min-w-0">
      {/* Header */}
      <div className="w-full flex items-center justify-between mb-1 px-1">
        <span className="text-[10px] font-semibold text-slate-300 tracking-tight">{label}</span>
        <button
          type="button"
          onClick={handleReset}
          className="text-slate-500 hover:text-slate-300 transition p-0.5 rounded cursor-pointer"
          title={`Reset ${label}`}
        >
          <RotateCcw className="w-2.5 h-2.5" />
        </button>
      </div>

      {/* Circular Color Wheel */}
      <div
        ref={wheelRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onDoubleClick={handleReset}
        className="relative w-24 h-24 rounded-full p-[2px] select-none cursor-crosshair group shadow-inner"
        style={{
          background:
            "conic-gradient(from 90deg, #ff0000 0deg, #ffff00 60deg, #00ff00 120deg, #00ffff 180deg, #0000ff 240deg, #ff00ff 300deg, #ff0000 360deg)",
        }}
      >
        {/* Inner Dark Gamut Well */}
        <div className="w-full h-full rounded-full bg-[#080910] relative overflow-hidden flex items-center justify-center border border-black/50">
          {/* Subtle Precision Axes */}
          <div className="absolute w-full h-px bg-white/[0.06]" />
          <div className="absolute h-full w-px bg-white/[0.06]" />
          <div className="w-1.5 h-1.5 rounded-full border border-white/15" />

          {/* Interactive Precision Draggable Puck */}
          <div
            style={{
              left: `${puckLeft}%`,
              top: `${puckTop}%`,
            }}
            className="absolute w-3 h-3 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white bg-slate-900/80 shadow-xs pointer-events-none transition-transform duration-75 flex items-center justify-center"
          >
            <div className="w-0.5 h-0.5 rounded-full bg-white" />
          </div>
        </div>
      </div>

      {/* Master Luma Slider */}
      <div className="w-full mt-2 px-0.5 flex items-center gap-1.5">
        <div className="flex-1 relative flex items-center h-3">
          <div
            style={{
              background: `linear-gradient(90deg, #323850 0%, #464f70 ${lumaPercentage}%, #161826 ${lumaPercentage}%, #161826 100%)`,
            }}
            className="w-full h-1 rounded-full overflow-hidden"
          />
          <input
            type="range"
            min={-1}
            max={1}
            step={0.01}
            value={luma}
            onChange={(e) =>
              onChange({
                x,
                y,
                luma: parseFloat(e.target.value),
              })
            }
            onPointerUp={onCommit}
            onKeyUp={onCommit}
            onDoubleClick={() => {
              onChange({ x, y, luma: 0 });
              onCommit();
            }}
            className="absolute inset-0 w-full h-full opacity-0 cursor-ew-resize"
          />
          <div
            style={{ left: `calc(${lumaPercentage}% - 3px)` }}
            className="w-1.5 h-2.5 rounded-xs bg-slate-200 border border-[#0e1017] pointer-events-none absolute top-1/2 -translate-y-1/2 shadow-xs"
          />
        </div>

        {/* Numeric Readout */}
        <span className="font-mono text-[9px] text-slate-400 w-7 text-right tabular-nums">
          {luma >= 0 ? `+${luma.toFixed(2)}` : luma.toFixed(2)}
        </span>
      </div>
    </div>
  );
}

export function ColorWheels({
  lift,
  gamma,
  gain,
  onChangeLift,
  onChangeGamma,
  onChangeGain,
  onCommit,
}: ColorWheelsProps) {
  const [wheelMode, setWheelMode] = useState<"primary" | "log" | "hdr">("primary");

  const handleResetAll = () => {
    onChangeLift({ x: 0, y: 0, luma: 0 });
    onChangeGamma({ x: 0, y: 0, luma: 0 });
    onChangeGain({ x: 0, y: 0, luma: 0 });
    onCommit();
  };

  return (
    <div className="flex flex-col gap-2 p-2 rounded-lg bg-[#0e1018] border border-[#181b29] shrink-0">
      {/* Wheels Toolbar Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <CircleDot className="w-3.5 h-3.5 text-indigo-400" />
          <span className="text-xs font-semibold text-slate-200">Color Wheels</span>
        </div>

        <div className="flex items-center gap-1.5">
          {/* Mode Dropdown */}
          <div className="relative">
            <select
              value={wheelMode}
              onChange={(e) => setWheelMode(e.target.value as any)}
              className="appearance-none bg-[#121522] border border-[#1e2336] hover:border-[#2f3650] text-[10px] text-slate-300 font-medium pl-2 pr-4.5 py-0.5 rounded cursor-pointer focus:outline-none transition"
            >
              <option value="primary">Primary</option>
              <option value="log">Log</option>
              <option value="hdr">HDR</option>
            </select>
            <ChevronDown className="w-2.5 h-2.5 text-slate-400 absolute right-1.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>

          {/* Reset All */}
          <button
            type="button"
            onClick={handleResetAll}
            className="p-1 rounded bg-[#121522] hover:bg-[#1b2032] text-slate-400 hover:text-white border border-[#1e2336] transition cursor-pointer"
            title="Reset All Color Wheels"
          >
            <RotateCcw className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* 3 Wheels: Lift, Gamma, Gain */}
      <div className="flex items-start justify-between gap-2 pt-0.5">
        <SingleWheel
          label="Lift"
          subtitle="Shadows"
          value={lift}
          onChange={onChangeLift}
          onCommit={onCommit}
        />
        <div className="w-px h-30 bg-[#181b29] self-center shrink-0" />
        <SingleWheel
          label="Gamma"
          subtitle="Midtones"
          value={gamma}
          onChange={onChangeGamma}
          onCommit={onCommit}
        />
        <div className="w-px h-30 bg-[#181b29] self-center shrink-0" />
        <SingleWheel
          label="Gain"
          subtitle="Highlights"
          value={gain}
          onChange={onChangeGain}
          onCommit={onCommit}
        />
      </div>
    </div>
  );
}
