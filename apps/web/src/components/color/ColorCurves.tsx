import React, { useState, useRef } from "react";
import { RotateCcw, Plus } from "lucide-react";
import type { CurvePoint } from "@/types/editor";

interface ColorCurvesProps {
  curves?: {
    rgb?: CurvePoint[];
    r?: CurvePoint[];
    g?: CurvePoint[];
    b?: CurvePoint[];
    saturation?: CurvePoint[];
    hue?: CurvePoint[];
    brightness?: CurvePoint[];
  };
  onChangeCurve: (channel: "rgb" | "r" | "g" | "b" | "saturation" | "hue" | "brightness", points: CurvePoint[]) => void;
  onCommit: () => void;
}

const DEFAULT_CURVE_POINTS: CurvePoint[] = [
  { x: 0.0, y: 0.0 },
  { x: 1.0, y: 1.0 },
];

export function ColorCurves({ curves, onChangeCurve, onCommit }: ColorCurvesProps) {
  const [curveMode, setCurveMode] = useState<"tone" | "color">("tone");
  const [activeChannel, setActiveChannel] = useState<"rgb" | "r" | "g" | "b" | "saturation" | "hue" | "brightness">("rgb");
  const [activePointIndex, setActivePointIndex] = useState<number | null>(null);
  const [hoverPos, setHoverPos] = useState<{ x: number; y: number } | null>(null);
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

  const canvasWidth = 280;
  const canvasHeight = 220;
  const pathData = generatePathData(canvasWidth, canvasHeight);

  const handlePointerDownPoint = (index: number, e: React.PointerEvent) => {
    e.stopPropagation();
    setActivePointIndex(index);
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, 1 - (e.clientY - rect.top) / rect.height));

    if (activePointIndex !== null) {
      const updated = [...sortedPoints];
      if (activePointIndex === 0) {
        updated[0] = { x: 0, y: Number(ny.toFixed(3)) };
      } else if (activePointIndex === sortedPoints.length - 1) {
        updated[sortedPoints.length - 1] = { x: 1, y: Number(ny.toFixed(3)) };
      } else {
        updated[activePointIndex] = { x: Number(nx.toFixed(3)), y: Number(ny.toFixed(3)) };
      }
      onChangeCurve(activeChannel, updated);
    } else {
      setHoverPos({ x: e.clientX - rect.left, y: e.clientY - rect.top });
    }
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
      case "hue":
        return "#a855f7";
      case "brightness":
        return "#38bdf8";
      default:
        return "#ffffff";
    }
  };

  const strokeColor = getChannelColor();

  return (
    <div className="flex flex-col gap-2.5 select-none">
      {/* 1. Sub-Pills: [ By tone ] [ By color ] matching Screenshots 2 & 3 */}
      <div className="p-1 bg-[#13141b] rounded-xl border border-[#21232e] flex items-center gap-1">
        <button
          type="button"
          onClick={() => {
            setCurveMode("tone");
            setActiveChannel("rgb");
          }}
          className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold transition cursor-pointer text-center ${
            curveMode === "tone"
              ? "bg-[#252836] text-white shadow-xs border border-white/10"
              : "text-zinc-400 hover:text-white"
          }`}
        >
          By tone
        </button>
        <button
          type="button"
          onClick={() => {
            setCurveMode("color");
            setActiveChannel("saturation");
          }}
          className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold transition cursor-pointer text-center ${
            curveMode === "color"
              ? "bg-[#252836] text-white shadow-xs border border-white/10"
              : "text-zinc-400 hover:text-white"
          }`}
        >
          By color
        </button>
      </div>

      {/* 2. Channel Chips */}
      {curveMode === "tone" ? (
        <div className="flex items-center justify-between px-0.5 text-xs">
          <div className="flex items-center gap-1.5">
            {/* All (Master RGB) */}
            <button
              type="button"
              onClick={() => setActiveChannel("rgb")}
              className={`px-2.5 py-0.5 rounded-md text-xs font-semibold transition cursor-pointer ${
                activeChannel === "rgb"
                  ? "bg-[#252836] text-white shadow-xs border border-white/20"
                  : "text-zinc-400 hover:text-white"
              }`}
            >
              All
            </button>

            {/* Red Channel */}
            <button
              type="button"
              onClick={() => setActiveChannel("r")}
              className={`flex items-center gap-1 px-2 py-0.5 rounded-md transition cursor-pointer ${
                activeChannel === "r"
                  ? "bg-[#252836] text-red-400 shadow-xs border border-red-500/30"
                  : "text-zinc-400 hover:text-white"
              }`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-red-500" />
              <span className="font-semibold text-xs">R</span>
            </button>

            {/* Green Channel */}
            <button
              type="button"
              onClick={() => setActiveChannel("g")}
              className={`flex items-center gap-1 px-2 py-0.5 rounded-md transition cursor-pointer ${
                activeChannel === "g"
                  ? "bg-[#252836] text-green-400 shadow-xs border border-green-500/30"
                  : "text-zinc-400 hover:text-white"
              }`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-green-500" />
              <span className="font-semibold text-xs">G</span>
            </button>

            {/* Blue Channel */}
            <button
              type="button"
              onClick={() => setActiveChannel("b")}
              className={`flex items-center gap-1 px-2 py-0.5 rounded-md transition cursor-pointer ${
                activeChannel === "b"
                  ? "bg-[#252836] text-blue-400 shadow-xs border border-blue-500/30"
                  : "text-zinc-400 hover:text-white"
              }`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />
              <span className="font-semibold text-xs">B</span>
            </button>

            <span className="text-zinc-600 font-mono">|</span>

            {/* Saturation */}
            <button
              type="button"
              onClick={() => setActiveChannel("saturation")}
              className={`px-2 py-0.5 rounded-md text-xs font-medium transition cursor-pointer ${
                activeChannel === "saturation"
                  ? "bg-[#252836] text-amber-300 shadow-xs border border-amber-500/30"
                  : "text-zinc-400 hover:text-white"
              }`}
            >
              Saturation
            </button>
          </div>
        </div>
      ) : (
        /* By color chips matching Screenshot 3: [ Saturation ] [ Hue ] [ Brightness ] */
        <div className="flex items-center gap-1.5 px-0.5 text-xs">
          <button
            type="button"
            onClick={() => setActiveChannel("saturation")}
            className={`px-2.5 py-0.5 rounded-md text-xs font-semibold transition cursor-pointer ${
              activeChannel === "saturation"
                ? "bg-[#252836] text-white shadow-xs border border-white/20"
                : "text-zinc-400 hover:text-white"
            }`}
          >
            Saturation
          </button>
          <button
            type="button"
            onClick={() => setActiveChannel("hue")}
            className={`px-2.5 py-0.5 rounded-md text-xs font-semibold transition cursor-pointer ${
              activeChannel === "hue"
                ? "bg-[#252836] text-white shadow-xs border border-white/20"
                : "text-zinc-400 hover:text-white"
            }`}
          >
            Hue
          </button>
          <button
            type="button"
            onClick={() => setActiveChannel("brightness")}
            className={`px-2.5 py-0.5 rounded-md text-xs font-semibold transition cursor-pointer ${
              activeChannel === "brightness"
                ? "bg-[#252836] text-white shadow-xs border border-white/20"
                : "text-zinc-400 hover:text-white"
            }`}
          >
            Brightness
          </button>
        </div>
      )}

      {/* 3. SVG Interactive Spline Canvas */}
      <div
        className="relative w-full h-56 bg-[#0f1015] rounded-xl border border-[#222430] overflow-hidden select-none"
        onMouseLeave={() => setHoverPos(null)}
      >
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
            <linearGradient id="curveWaveformGrad" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.10" />
              <stop offset="60%" stopColor="#ffffff" stopOpacity="0.04" />
              <stop offset="100%" stopColor="#ffffff" stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {/* 4x4 Grid Lines matching Screenshot 2 */}
          <line x1={canvasWidth * 0.25} y1="0" x2={canvasWidth * 0.25} y2={canvasHeight} stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
          <line x1={canvasWidth * 0.50} y1="0" x2={canvasWidth * 0.50} y2={canvasHeight} stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
          <line x1={canvasWidth * 0.75} y1="0" x2={canvasWidth * 0.75} y2={canvasHeight} stroke="rgba(255,255,255,0.06)" strokeWidth="1" />

          <line x1="0" y1={canvasHeight * 0.25} x2={canvasWidth} y2={canvasHeight * 0.25} stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
          <line x1="0" y1={canvasHeight * 0.50} x2={canvasWidth} y2={canvasHeight * 0.50} stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
          <line x1="0" y1={canvasHeight * 0.75} x2={canvasWidth} y2={canvasHeight * 0.75} stroke="rgba(255,255,255,0.06)" strokeWidth="1" />

          {/* Reference Diagonal Dashed Line y = x matching Screenshot 2 */}
          <line
            x1="0"
            y1={canvasHeight}
            x2={canvasWidth}
            y2="0"
            stroke="rgba(255,255,255,0.22)"
            strokeWidth="1.2"
            strokeDasharray="4 4"
          />

          {/* Realistic Background Histogram Silhouette */}
          <path
            d={`
              M 0 ${canvasHeight}
              L 0 175
              L 12 155
              L 18 185
              L 25 140
              L 32 178
              L 42 135
              L 50 162
              L 60 175
              L 70 138
              L 80 180
              L 95 160
              L 110 182
              L 130 145
              L 145 172
              L 165 192
              L 185 170
              L 205 205
              L 225 180
              L 245 208
              L 265 195
              L ${canvasWidth} 210
              L ${canvasWidth} ${canvasHeight}
              Z
            `}
            fill="url(#curveWaveformGrad)"
          />

          {/* Smooth Spline Curve Line */}
          <path
            d={pathData}
            fill="none"
            stroke={strokeColor}
            strokeWidth="2.4"
            strokeLinecap="round"
          />

          {/* Hollow Circle Control Points matching Screenshot 2 */}
          {sortedPoints.map((pt, idx) => {
            const px = pt.x * canvasWidth;
            const py = (1 - pt.y) * canvasHeight;
            const isActive = activePointIndex === idx;

            return (
              <g key={idx}>
                {/* Invisible hit target for smooth dragging */}
                <circle
                  cx={px}
                  cy={py}
                  r="12"
                  fill="transparent"
                  className="cursor-pointer"
                  onPointerDown={(e) => handlePointerDownPoint(idx, e)}
                />
                {/* Visible hollow circle handle */}
                <circle
                  cx={px}
                  cy={py}
                  r="5"
                  fill="#111217"
                  stroke={isActive ? "#60a5fa" : "#ffffff"}
                  strokeWidth="2.5"
                  className="transition-transform hover:scale-125"
                  style={{ pointerEvents: "none" }}
                />
              </g>
            );
          })}
        </svg>

        {/* Hover "Click to add" Indicator matching Screenshot 3 */}
        {hoverPos && activePointIndex === null && (
          <div
            className="absolute pointer-events-none px-2 py-0.5 rounded bg-zinc-900/90 border border-zinc-700 text-[10px] text-zinc-200 font-mono shadow-md"
            style={{
              left: Math.min(canvasWidth - 90, hoverPos.x + 8),
              top: Math.max(10, hoverPos.y - 25),
            }}
          >
            Click to add
          </div>
        )}
      </div>

      {/* 4. Bottom Spectrum Bar & Actions matching Screenshots 2 & 3 */}
      <div className="flex items-center gap-2 px-0.5">
        {/* Spectrum Bar */}
        <div className="flex-1 h-2 rounded-full overflow-hidden border border-zinc-700/50 relative">
          {curveMode === "color" ? (
            <div className="w-full h-full bg-gradient-to-r from-red-500 via-yellow-400 via-green-500 via-cyan-400 via-blue-500 via-magenta-500 to-red-500" />
          ) : (
            <div className="w-full h-full bg-gradient-to-r from-black via-zinc-500 to-white" />
          )}
        </div>

        {/* Quick Add and Reset Buttons */}
        <button
          type="button"
          onClick={() => {
            const newPoints = [...sortedPoints, { x: 0.5, y: 0.5 }];
            onChangeCurve(activeChannel, newPoints);
            onCommit();
          }}
          className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-zinc-800 transition cursor-pointer"
          title="Add Center Point"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={handleResetCurve}
          className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-zinc-800 transition cursor-pointer"
          title="Reset Curve"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
