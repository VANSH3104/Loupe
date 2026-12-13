import React, { useState, useRef, useCallback, useEffect } from "react";
import { RotateCcw, ChevronUp, ChevronDown } from "lucide-react";
import type { ColorWheelValue } from "@/types/editor";

interface ColorWheelsProps {
  lift: ColorWheelValue;
  gamma: ColorWheelValue;
  gain: ColorWheelValue;
  offset?: ColorWheelValue;
  saturation?: number;
  onChangeLift: (val: ColorWheelValue) => void;
  onChangeGamma: (val: ColorWheelValue) => void;
  onChangeGain: (val: ColorWheelValue) => void;
  onChangeOffset?: (val: ColorWheelValue) => void;
  onResetWheels?: () => void;
  onChangeSaturation?: (sat: number) => void;
  onCommit: () => void;
}

interface SingleWheelProps {
  label: string;
  value: ColorWheelValue;
  onChange: (val: ColorWheelValue) => void;
  onCommit: () => void;
}

function SingleWheel({ label, value, onChange, onCommit }: SingleWheelProps) {
  const wheelRef = useRef<HTMLDivElement | null>(null);
  const [isDraggingWheel, setIsDraggingWheel] = useState(false);
  const [isDraggingLuma, setIsDraggingLuma] = useState(false);
  const [isEditingLuma, setIsEditingLuma] = useState(false);
  const [isEditingXY, setIsEditingXY] = useState(false);
  const [lumaText, setLumaText] = useState("");
  const [xText, setXText] = useState("");
  const [yText, setYText] = useState("");

  const isDraggingWheelRef = useRef(false);
  const isDraggingLumaRef = useRef(false);
  const lumaDragStartX = useRef<number>(0);
  const lumaDragStartVal = useRef<number>(0);

  // Position is normalized -1.0 to +1.0
  const x = value?.x ?? 0;
  const y = value?.y ?? 0;
  const luma = value?.luma ?? 0;

  const xRef = useRef(x);
  const yRef = useRef(y);
  const lumaRef = useRef(luma);
  useEffect(() => {
    xRef.current = x;
    yRef.current = y;
    lumaRef.current = luma;
  }, [x, y, luma]);

  // Convert normalized x,y to percentage for CSS puck placement (center is 50%, radius is 40%)
  const puckLeft = 50 + x * 40;
  const puckTop = 50 + y * 40;
  const isMoved = Math.hypot(x, y) > 0.02;

  // Process wheel pointer position
  const processWheelPointer = useCallback(
    (clientX: number, clientY: number) => {
      if (!wheelRef.current) return;
      const rect = wheelRef.current.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;
      const radius = rect.width / 2;

      let dx = (clientX - centerX) / radius;
      let dy = (clientY - centerY) / radius;
      const dist = Math.hypot(dx, dy);

      if (dist > 1) {
        dx /= dist;
        dy /= dist;
      }

      onChange({
        x: Number(dx.toFixed(3)),
        y: Number(dy.toFixed(3)),
        luma: lumaRef.current,
      });
    },
    [onChange]
  );

  const handleWheelPointerDown = (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingWheel(true);
    isDraggingWheelRef.current = true;
    const targetEl = e.currentTarget as HTMLElement;
    try {
      targetEl.setPointerCapture(e.pointerId);
    } catch {}

    processWheelPointer(e.clientX, e.clientY);

    let wheelRafId: number | null = null;
    let pendingWheelCoords: { clientX: number; clientY: number } | null = null;

    const flushWheelPointer = () => {
      wheelRafId = null;
      if (!pendingWheelCoords || !isDraggingWheelRef.current) return;
      processWheelPointer(pendingWheelCoords.clientX, pendingWheelCoords.clientY);
    };

    const handleWindowPointerMove = (ev: PointerEvent) => {
      if (!isDraggingWheelRef.current) return;
      pendingWheelCoords = { clientX: ev.clientX, clientY: ev.clientY };
      if (wheelRafId === null) {
        wheelRafId = requestAnimationFrame(flushWheelPointer);
      }
    };

    const handleWindowPointerUp = (ev: PointerEvent) => {
      if (wheelRafId !== null) {
        cancelAnimationFrame(wheelRafId);
        flushWheelPointer();
      }
      if (isDraggingWheelRef.current) {
        isDraggingWheelRef.current = false;
        setIsDraggingWheel(false);
        onCommit();
      }
      try {
        if (targetEl.hasPointerCapture(ev.pointerId)) {
          targetEl.releasePointerCapture(ev.pointerId);
        }
      } catch {}
      window.removeEventListener("pointermove", handleWindowPointerMove);
      window.removeEventListener("pointerup", handleWindowPointerUp);
      window.removeEventListener("pointercancel", handleWindowPointerUp);
    };

    window.addEventListener("pointermove", handleWindowPointerMove);
    window.addEventListener("pointerup", handleWindowPointerUp);
    window.addEventListener("pointercancel", handleWindowPointerUp);
  };

  const handleResetWheel = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    onChange({ x: 0, y: 0, luma: 0 });
    onCommit();
  };

  const handleResetChromaticOnly = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    onChange({ x: 0, y: 0, luma });
    onCommit();
  };

  // Interactive Luma Scrubbing with Pointer Capture
  const handleLumaPointerDown = (e: React.PointerEvent) => {
    if (isEditingLuma) return;
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingLuma(true);
    isDraggingLumaRef.current = true;
    const targetEl = e.currentTarget as HTMLElement;
    try {
      targetEl.setPointerCapture(e.pointerId);
    } catch {}

    lumaDragStartX.current = e.clientX;
    lumaDragStartVal.current = luma;

    let lumaRafId: number | null = null;
    let pendingLumaEv: PointerEvent | null = null;

    const flushLumaMove = () => {
      lumaRafId = null;
      if (!pendingLumaEv || !isDraggingLumaRef.current) return;
      const deltaX = pendingLumaEv.clientX - lumaDragStartX.current;
      const sensitivity = pendingLumaEv.shiftKey ? 0.002 : 0.006;
      const nextLuma = Math.max(-1, Math.min(1, lumaDragStartVal.current + deltaX * sensitivity));
      onChange({ x: xRef.current, y: yRef.current, luma: Number(nextLuma.toFixed(2)) });
    };

    const handleWindowLumaMove = (ev: PointerEvent) => {
      if (!isDraggingLumaRef.current) return;
      pendingLumaEv = ev;
      if (lumaRafId === null) {
        lumaRafId = requestAnimationFrame(flushLumaMove);
      }
    };

    const handleWindowLumaUp = (ev: PointerEvent) => {
      if (lumaRafId !== null) {
        cancelAnimationFrame(lumaRafId);
        flushLumaMove();
      }
      if (isDraggingLumaRef.current) {
        isDraggingLumaRef.current = false;
        setIsDraggingLuma(false);
        onCommit();
      }
      try {
        if (targetEl.hasPointerCapture(ev.pointerId)) {
          targetEl.releasePointerCapture(ev.pointerId);
        }
      } catch {}
      window.removeEventListener("pointermove", handleWindowLumaMove);
      window.removeEventListener("pointerup", handleWindowLumaUp);
      window.removeEventListener("pointercancel", handleWindowLumaUp);
    };

    window.addEventListener("pointermove", handleWindowLumaMove);
    window.addEventListener("pointerup", handleWindowLumaUp);
    window.addEventListener("pointercancel", handleWindowLumaUp);
  };

  const handleLumaStep = (delta: number) => {
    const nextLuma = Math.max(-1, Math.min(1, luma + delta));
    onChange({ x, y, luma: Number(nextLuma.toFixed(2)) });
    onCommit();
  };

  const commitLumaInput = () => {
    const val = parseFloat(lumaText);
    if (!isNaN(val)) {
      const nextLuma = Math.max(-1, Math.min(1, val));
      onChange({ x, y, luma: Number(nextLuma.toFixed(2)) });
      onCommit();
    }
    setIsEditingLuma(false);
  };

  const commitXYInput = () => {
    const parsedX = parseFloat(xText);
    const parsedY = parseFloat(yText);
    const newX = !isNaN(parsedX) ? Math.max(-1, Math.min(1, parsedX)) : x;
    const newY = !isNaN(parsedY) ? Math.max(-1, Math.min(1, parsedY)) : y;
    onChange({ x: Number(newX.toFixed(3)), y: Number(newY.toFixed(3)), luma });
    onCommit();
    setIsEditingXY(false);
  };

  return (
    <div className="flex flex-col items-center min-w-0 p-2 rounded-xl bg-[#1a1b22] border border-[#292a34]">
      {/* Wheel Header with Label & Center Reset */}
      <div className="flex items-center justify-between w-full mb-1.5 px-1">
        <span className="text-[11px] font-bold text-zinc-200 tracking-wide">{label}</span>
        <button
          type="button"
          onClick={handleResetWheel}
          className={`p-1 rounded transition cursor-pointer ${
            isMoved || luma !== 0
              ? "text-zinc-200 hover:text-white bg-zinc-700/60 shadow-xs"
              : "text-zinc-500 hover:text-zinc-300 hover:bg-zinc-800/40"
          }`}
          title={`Reset ${label} (X, Y, and Luma)`}
        >
          <RotateCcw className="w-2.5 h-2.5" />
        </button>
      </div>

      {/* Circular Color Wheel */}
      <div
        ref={wheelRef}
        onPointerDown={handleWheelPointerDown}
        onDoubleClick={handleResetChromaticOnly}
        className={`relative w-24 h-24 rounded-full p-[2px] select-none cursor-crosshair group shadow-md transition-shadow ${
          isDraggingWheel ? "ring-2 ring-indigo-400/50 shadow-[0_0_12px_rgba(99,102,241,0.3)]" : ""
        }`}
        style={{
          background:
            "conic-gradient(from 90deg, #ff0000 0deg, #ffff00 60deg, #00ff00 120deg, #00ffff 180deg, #0000ff 240deg, #ff00ff 300deg, #ff0000 360deg)",
        }}
        title="Drag pointer to shift color cast. Double-click to center."
      >
        {/* Inner Dark Gamut Well */}
        <div className="w-full h-full rounded-full bg-[#101116] relative overflow-hidden flex items-center justify-center border border-black/80">
          {/* Subtle radial saturation gradient */}
          <div
            className="absolute inset-0 pointer-events-none rounded-full"
            style={{
              background: "radial-gradient(circle at center, rgba(16,17,22,0.92) 0%, rgba(16,17,22,0.4) 75%, transparent 100%)",
            }}
          />

          {/* SVG Connection vector line from center to puck */}
          <svg className="absolute inset-0 w-full h-full pointer-events-none">
            {isMoved && (
              <line
                x1="50%"
                y1="50%"
                x2={`${puckLeft}%`}
                y2={`${puckTop}%`}
                stroke="#38bdf8"
                strokeWidth="1.5"
                strokeOpacity="0.9"
              />
            )}
          </svg>

          {/* Precision Center Crosshair Axes */}
          <div className="absolute w-full h-px bg-white/[0.09]" />
          <div className="absolute h-full w-px bg-white/[0.09]" />
          <div className="w-1.5 h-1.5 rounded-full border border-white/25 pointer-events-none" />

          {/* Draggable Puck */}
          <div
            style={{
              left: `${puckLeft}%`,
              top: `${puckTop}%`,
            }}
            className={`absolute w-3.5 h-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 transition-transform duration-75 flex items-center justify-center shadow-md ${
              isMoved
                ? "border-[#38bdf8] bg-[#0c0d12] shadow-[0_0_8px_rgba(56,189,248,0.6)]"
                : "border-white/80 bg-[#181920]"
            }`}
          >
            <div className={`w-1 h-1 rounded-full ${isMoved ? "bg-[#38bdf8]" : "bg-white"}`} />
          </div>
        </div>
      </div>

      {/* Numeric Coordinates Readout (X, Y) */}
      <div className="w-full mt-2 flex items-center justify-between text-[10px] font-mono px-1 py-0.5 rounded bg-[#16171d] border border-[#24252d]">
        {isEditingXY ? (
          <div className="flex items-center gap-1 w-full" onClick={(e) => e.stopPropagation()}>
            <span className="text-zinc-500 text-[9px]">X:</span>
            <input
              type="number"
              step="0.05"
              value={xText}
              onChange={(e) => setXText(e.target.value)}
              onBlur={commitXYInput}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitXYInput();
                if (e.key === "Escape") setIsEditingXY(false);
              }}
              autoFocus
              className="w-10 bg-[#0d0e12] border border-zinc-600 rounded text-center text-[10px] text-white px-0.5"
            />
            <span className="text-zinc-500 text-[9px] ml-1">Y:</span>
            <input
              type="number"
              step="0.05"
              value={yText}
              onChange={(e) => setYText(e.target.value)}
              onBlur={commitXYInput}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitXYInput();
                if (e.key === "Escape") setIsEditingXY(false);
              }}
              className="w-10 bg-[#0d0e12] border border-zinc-600 rounded text-center text-[10px] text-white px-0.5"
            />
          </div>
        ) : (
          <div
            className="flex items-center justify-between w-full cursor-pointer hover:text-white text-zinc-400 transition"
            onClick={() => {
              setXText(x.toFixed(2));
              setYText(y.toFixed(2));
              setIsEditingXY(true);
            }}
            title="Click to edit X / Y chromaticity values"
          >
            <span>X: <span className="text-zinc-300">{x >= 0 ? `+${x.toFixed(2)}` : x.toFixed(2)}</span></span>
            <span>Y: <span className="text-zinc-300">{y >= 0 ? `+${y.toFixed(2)}` : y.toFixed(2)}</span></span>
          </div>
        )}
      </div>

      {/* Scrubbable & Editable Luma Slider Bar */}
      <div
        onPointerDown={handleLumaPointerDown}
        onDoubleClick={() => {
          onChange({ x, y, luma: 0 });
          onCommit();
        }}
        className={`w-full mt-1.5 bg-[#16171d] border rounded-lg flex items-center justify-between px-2 py-1 select-none transition cursor-ew-resize group ${
          isDraggingLuma ? "border-zinc-400 bg-[#1c1d25]" : "border-[#24252d] hover:border-zinc-500"
        }`}
        title="Drag horizontally to adjust Luma. Double-click to reset."
      >
        <span className="text-[10px] text-zinc-400 font-medium pointer-events-none">Luma</span>

        <div className="flex items-center gap-1">
          {isEditingLuma ? (
            <input
              type="number"
              step="0.01"
              value={lumaText}
              onChange={(e) => setLumaText(e.target.value)}
              onBlur={commitLumaInput}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitLumaInput();
                if (e.key === "Escape") setIsEditingLuma(false);
              }}
              autoFocus
              className="w-12 text-right bg-[#0c0d12] border border-zinc-500 text-white font-mono text-[10px] px-1 rounded focus:outline-none"
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
            />
          ) : (
            <span
              className="text-[10px] font-mono text-zinc-200 group-hover:text-white tabular-nums cursor-text"
              onClick={(e) => {
                e.stopPropagation();
                setLumaText(luma.toFixed(2));
                setIsEditingLuma(true);
              }}
              onPointerDown={(e) => e.stopPropagation()}
            >
              {luma >= 0 ? `+${luma.toFixed(2)}` : luma.toFixed(2)}
            </span>
          )}

          {/* Stepper Buttons */}
          <div className="flex flex-col -mr-0.5 opacity-40 group-hover:opacity-100 transition">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleLumaStep(0.02);
              }}
              className="p-0 hover:text-white text-zinc-400 leading-none cursor-pointer"
              title="Increase Luma (+0.02)"
            >
              <ChevronUp className="w-2.5 h-2.5" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleLumaStep(-0.02);
              }}
              className="p-0 hover:text-white text-zinc-400 leading-none cursor-pointer"
              title="Decrease Luma (-0.02)"
            >
              <ChevronDown className="w-2.5 h-2.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function ColorWheels({
  lift,
  gamma,
  gain,
  offset = { x: 0, y: 0, luma: 0 },
  saturation,
  onChangeLift,
  onChangeGamma,
  onChangeGain,
  onChangeOffset,
  onResetWheels,
  onChangeSaturation,
  onCommit,
}: ColorWheelsProps) {
  const handleResetAll = () => {
    if (onResetWheels) {
      onResetWheels();
    } else {
      onChangeLift({ x: 0, y: 0, luma: 0 });
      onChangeGamma({ x: 0, y: 0, luma: 0 });
      onChangeGain({ x: 0, y: 0, luma: 0 });
      onChangeOffset?.({ x: 0, y: 0, luma: 0 });
      if (onChangeSaturation) onChangeSaturation(0);
      onCommit();
    }
  };

  return (
    <div className="flex flex-col gap-2.5 p-2.5 rounded-xl bg-[#16171d] border border-[#24252d] shrink-0">
      {/* Wheels Top Action Bar */}
      <div className="flex items-center justify-between px-0.5 pb-1 border-b border-[#24252d]">
        <div className="flex items-center gap-1.5">
          <span className="text-xs font-bold text-zinc-200">Color Wheels</span>
          <span className="text-[10px] text-zinc-500 font-mono">Lift • Gamma • Gain • Offset</span>
        </div>
        <button
          type="button"
          onClick={handleResetAll}
          className="flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#1a1b22] hover:bg-[#24252f] text-zinc-400 hover:text-white border border-[#292a34] text-[10px] font-medium transition cursor-pointer"
          title="Reset All Wheels & Luma"
        >
          <RotateCcw className="w-2.5 h-2.5 text-zinc-400" />
          <span>Reset All</span>
        </button>
      </div>

      {/* 4 Wheels: Lift, Gamma, Gain, Offset in a Responsive 2x2 Grid */}
      <div className="grid grid-cols-2 gap-2.5 w-full">
        <SingleWheel label="Lift (Shadows)" value={lift} onChange={onChangeLift} onCommit={onCommit} />
        <SingleWheel label="Gamma (Midtones)" value={gamma} onChange={onChangeGamma} onCommit={onCommit} />
        <SingleWheel label="Gain (Highlights)" value={gain} onChange={onChangeGain} onCommit={onCommit} />
        <SingleWheel
          label="Offset (Global)"
          value={offset}
          onChange={(val) => onChangeOffset?.(val)}
          onCommit={onCommit}
        />
      </div>

      {/* Grade Saturation Full-Width Slider */}
      {onChangeSaturation && (
        <div className="w-full mt-1 bg-[#1a1b22] border border-[#292a34] rounded-xl flex items-center justify-between px-3 py-2 select-none">
          <span className="text-xs text-zinc-300 font-medium">Master Saturation</span>
          <div className="flex items-center gap-2">
            <input
              type="range"
              min="-100"
              max="100"
              value={saturation || 0}
              onChange={(e) => {
                onChangeSaturation(parseInt(e.target.value, 10));
                onCommit();
              }}
              className="w-24 accent-zinc-200 h-1 bg-[#24252d] rounded-lg cursor-pointer"
            />
            <span className="font-mono text-xs text-white min-w-[44px] text-right">
              {100 + (saturation || 0)}%
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
