import React, { useState, useRef } from "react";
import { RotateCcw } from "lucide-react";
import type { CurvePoint } from "@/types/editor";

interface ColorCurvesProps {
  curves?: {
    rgb?: CurvePoint[];
    r?: CurvePoint[];
    g?: CurvePoint[];
    b?: CurvePoint[];
    saturation?: CurvePoint[];
  };
  onChangeCurve: (channel: "rgb" | "r" | "g" | "b" | "saturation", points: CurvePoint[]) => void;
  onCommit: () => void;
}

const DEFAULT_CURVE_POINTS: CurvePoint[] = [
  { x: 0.0, y: 0.0 },
  { x: 1.0, y: 1.0 },
];

export function ColorCurves({ curves, onChangeCurve, onCommit }: ColorCurvesProps) {
  const [curveMode, setCurveMode] = useState<"tone" | "color">("tone");
  const [activeChannel, setActiveChannel] = useState<"rgb" | "r" | "g" | "b" | "saturation">("rgb");
  const [activePointIndex, setActivePointIndex] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const points =
    curves?.[activeChannel] && curves[activeChannel]!.length >= 2
      ? curves[activeChannel]!
      : DEFAULT_CURVE_POINTS;

  // Sorted control points
  const sortedPoints = [...points].sort((a, b) => a.x - b.x);

  // Generate smooth SVG Catmull-Rom or Cubic Bezier path through sorted points
  const generatePathData = (width: number, height: number) => {
    if (sortedPoints.length === 0) return "";

    let path = `M ${sortedPoints[0].x * width} ${(1 - sortedPoints[0].y) * height}`;

    for (let i = 0; i < sortedPoints.length - 1; i++) {
      const p0 = sortedPoints[Math.max(0, i - 1)];
      const p1 = sortedPoints[i];
      const p2 = sortedPoints[i + 1];
      const p3 = sortedPoints[Math.min(sortedPoints.length - 1, i + 2)];

      const cp1x = (p1.x + (p2.x - p0.x) / 6) * width;
      const cp1y = (1 - (p1.y + (p2.y - p0.y) / 6)) * height;
      const cp2x = (p2.x - (p3.x - p1.x) / 6) * width;
      const cp2y = (1 - (p2.y - (p3.y - p1.y) / 6)) * height;
      const endX = p2.x * width;
      const endY = (1 - p2.y) * height;

      path += ` C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${endX} ${endY}`;
    }

    return path;
  };

  const canvasWidth = 260;
  const canvasHeight = 220;
  const pathData = generatePathData(canvasWidth, canvasHeight);

  const handlePointerDownPoint = (index: number, e: React.PointerEvent) => {
    e.stopPropagation();
    setActivePointIndex(index);
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (activePointIndex === null || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, 1 - (e.clientY - rect.top) / rect.height));

    const updated = [...sortedPoints];
    if (activePointIndex === 0) {
      updated[0] = { x: 0, y: Number(ny.toFixed(3)) };
    } else if (activePointIndex === sortedPoints.length - 1) {
      updated[sortedPoints.length - 1] = { x: 1, y: Number(ny.toFixed(3)) };
    } else {
      updated[activePointIndex] = { x: Number(nx.toFixed(3)), y: Number(ny.toFixed(3)) };
    }

    onChangeCurve(activeChannel, updated);
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (activePointIndex !== null) {
      (e.target as HTMLElement).releasePointerCapture?.(e.pointerId);
      setActivePointIndex(null);
      onCommit();
    }
  };

  const handleAddPoint = (e: React.PointerEvent) => {
    if (!svgRef.current || activePointIndex !== null) return;
    const rect = svgRef.current.getBoundingClientRect();
    const nx = Math.max(0.05, Math.min(0.95, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, 1 - (e.clientY - rect.top) / rect.height));

    const newPoints = [...sortedPoints, { x: Number(nx.toFixed(3)), y: Number(ny.toFixed(3)) }];
    onChangeCurve(activeChannel, newPoints);
    onCommit();
  };

  const handleResetCurve = () => {
    onChangeCurve(activeChannel, DEFAULT_CURVE_POINTS);
    onCommit();
  };

  const getChannelColor = () => {
    switch (activeChannel) {
      case "r":
        return "#ef4444";
      case "g":
        return "#22c55e";
      case "b":
        return "#3b82f6";
      case "saturation":
        return "#f59e0b";
      default:
        return "#ffffff";
    }
  };

  const strokeColor = getChannelColor();

  return (
    <div className="flex flex-col gap-3 select-none">
      {/* Sub-Pills: [ By tone ] [ By color ] matching Image 9 */}
      <div className="p-1 bg-[#141620] rounded-xl border border-[#232635] flex items-center gap-1">
        <button
          type="button"
          onClick={() => {
            setCurveMode("tone");
            setActiveChannel("rgb");
          }}
          className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold transition cursor-pointer text-center ${
            curveMode === "tone"
              ? "bg-[#252836] text-white shadow-xs border border-white/10"
              : "text-slate-400 hover:text-white"
          }`}
        >
          By tone
        </button>
        <button
          type="button"
          onClick={() => {
            setCurveMode("color");
            setActiveChannel("r");
          }}
          className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold transition cursor-pointer text-center ${
            curveMode === "color"
              ? "bg-[#252836] text-white shadow-xs border border-white/10"
              : "text-slate-400 hover:text-white"
          }`}
        >
          By color
        </button>
      </div>

      {/* Channels Row matching Image 9 */}
      <div className="flex items-center justify-between px-1 text-xs">
        <div className="flex items-center gap-2">
          {/* All (White) */}
          <button
            type="button"
            onClick={() => setActiveChannel("rgb")}
            className={`px-2.5 py-1 rounded-md text-xs font-semibold transition cursor-pointer ${
              activeChannel === "rgb"
                ? "bg-[#252836] text-white shadow-xs border border-white/10"
                : "text-slate-400 hover:text-white"
            }`}
          >
            All
          </button>

          {/* R */}
          <button
            type="button"
            onClick={() => setActiveChannel("r")}
            className={`flex items-center gap-1 px-2 py-1 rounded-md transition cursor-pointer ${
              activeChannel === "r"
                ? "bg-[#252836] text-red-400 shadow-xs border border-red-500/30"
                : "text-slate-400 hover:text-white"
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-red-500" />
            <span className="font-semibold text-xs">R</span>
          </button>

          {/* G */}
          <button
            type="button"
            onClick={() => setActiveChannel("g")}
            className={`flex items-center gap-1 px-2 py-1 rounded-md transition cursor-pointer ${
              activeChannel === "g"
                ? "bg-[#252836] text-green-400 shadow-xs border border-green-500/30"
                : "text-slate-400 hover:text-white"
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-green-500" />
            <span className="font-semibold text-xs">G</span>
          </button>

          {/* B */}
          <button
            type="button"
            onClick={() => setActiveChannel("b")}
            className={`flex items-center gap-1 px-2 py-1 rounded-md transition cursor-pointer ${
              activeChannel === "b"
                ? "bg-[#252836] text-blue-400 shadow-xs border border-blue-500/30"
                : "text-slate-400 hover:text-white"
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-blue-500" />
            <span className="font-semibold text-xs">B</span>
          </button>

          <span className="text-slate-600 font-mono">|</span>

          {/* Saturation */}
          <button
            type="button"
            onClick={() => setActiveChannel("saturation")}
            className={`px-2 py-1 rounded-md text-xs font-medium transition cursor-pointer ${
              activeChannel === "saturation"
                ? "bg-[#252836] text-amber-300 shadow-xs border border-amber-500/30"
                : "text-slate-400 hover:text-white"
            }`}
          >
            Saturation
          </button>
        </div>

        <button
          type="button"
          onClick={handleResetCurve}
          className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-white/[0.08] transition cursor-pointer"
          title="Reset Active Curve"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* SVG Interactive Spline Canvas matching Image 9 */}
      <div className="relative w-full h-56 bg-[#111217] rounded-xl border border-[#232532] overflow-hidden select-none">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${canvasWidth} ${canvasHeight}`}
          preserveAspectRatio="none"
          onPointerDown={handleAddPoint}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          className="w-full h-full cursor-crosshair"
        >
          <defs>
            <linearGradient id="waveformGrad" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.12" />
              <stop offset="50%" stopColor="#ffffff" stopOpacity="0.05" />
              <stop offset="100%" stopColor="#ffffff" stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {/* 4x4 Grid Lines matching Image 9 */}
          <line x1="65" y1="0" x2="65" y2={canvasHeight} stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
          <line x1="130" y1="0" x2="130" y2={canvasHeight} stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
          <line x1="195" y1="0" x2="195" y2={canvasHeight} stroke="rgba(255,255,255,0.06)" strokeWidth="1" />

          <line x1="0" y1="55" x2={canvasWidth} y2="55" stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
          <line x1="0" y1="110" x2={canvasWidth} y2="110" stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
          <line x1="0" y1="165" x2={canvasWidth} y2="165" stroke="rgba(255,255,255,0.06)" strokeWidth="1" />

          {/* Realistic Luminance Waveform / Histogram Hills matching Image 9 */}
          <path
            d={`
              M 0 ${canvasHeight}
              L 0 170
              L 10 150
              L 16 180
              L 22 145
              L 28 175
              L 34 140
              L 40 160
              L 46 170
              L 52 140
              L 58 175
              L 64 165
              L 70 180
              L 76 150
              L 82 170
              L 88 190
              L 96 175
              L 104 200
              L 112 185
              L 120 205
              L 130 195
              L 140 210
              L 155 205
              L 170 215
              L 185 210
              L 200 218
              L 220 215
              L 240 218
              L 260 220
              L 260 ${canvasHeight}
              Z
            `}
            fill="url(#waveformGrad)"
          />

          {/* Spline Curve Line */}
          <path
            d={pathData}
            fill="none"
            stroke={strokeColor}
            strokeWidth="2.2"
            strokeLinecap="round"
          />

          {/* Control Knots */}
          {sortedPoints.map((p, idx) => {
            const cx = p.x * canvasWidth;
            const cy = (1 - p.y) * canvasHeight;
            const isPointActive = activePointIndex === idx;

            return (
              <g key={idx}>
                {/* Outer halo */}
                <circle
                  cx={cx}
                  cy={cy}
                  r={isPointActive ? 7 : 5.5}
                  fill="#111217"
                  stroke={strokeColor}
                  strokeWidth="2.2"
                  onPointerDown={(e) => handlePointerDownPoint(idx, e)}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    if (idx > 0 && idx < sortedPoints.length - 1) {
                      const filtered = sortedPoints.filter((_, i) => i !== idx);
                      onChangeCurve(activeChannel, filtered);
                      onCommit();
                    }
                  }}
                  className="cursor-pointer transition-transform hover:scale-125"
                />
                {/* Inner center dot for endpoints */}
                {(idx === 0 || idx === sortedPoints.length - 1) && (
                  <circle cx={cx} cy={cy} r="1.5" fill="#111217" pointerEvents="none" />
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
