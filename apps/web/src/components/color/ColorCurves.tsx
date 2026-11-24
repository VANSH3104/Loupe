import { useState, useRef } from "react";
import { TrendingUp, RotateCcw, Pipette, ChevronDown } from "lucide-react";
import type { CurvePoint } from "@/types/editor";

interface ColorCurvesProps {
  curves?: {
    rgb?: CurvePoint[];
    r?: CurvePoint[];
    g?: CurvePoint[];
    b?: CurvePoint[];
  };
  onChangeCurve: (channel: "rgb" | "r" | "g" | "b", points: CurvePoint[]) => void;
  onCommit: () => void;
}

const DEFAULT_CURVE_POINTS: CurvePoint[] = [
  { x: 0.0, y: 0.0 },
  { x: 0.25, y: 0.25 },
  { x: 0.5, y: 0.5 },
  { x: 0.75, y: 0.75 },
  { x: 1.0, y: 1.0 },
];

export function ColorCurves({ curves, onChangeCurve, onCommit }: ColorCurvesProps) {
  const [activeChannel, setActiveChannel] = useState<"rgb" | "r" | "g" | "b">("rgb");
  const [curveType, setCurveType] = useState<"RGB" | "Hue vs Sat" | "Hue vs Hue">("RGB");
  const [activePointIndex, setActivePointIndex] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const points = curves?.[activeChannel] && curves[activeChannel]!.length >= 2
    ? curves[activeChannel]!
    : DEFAULT_CURVE_POINTS;

  // Generate smooth SVG Catmull-Rom or Cubic Bezier path through sorted points
  const sortedPoints = [...points].sort((a, b) => a.x - b.x);

  const generatePathData = () => {
    if (sortedPoints.length === 0) return "";
    const w = 260;
    const h = 100;

    let path = `M ${sortedPoints[0].x * w} ${(1 - sortedPoints[0].y) * h}`;

    for (let i = 0; i < sortedPoints.length - 1; i++) {
      const p0 = sortedPoints[Math.max(0, i - 1)];
      const p1 = sortedPoints[i];
      const p2 = sortedPoints[i + 1];
      const p3 = sortedPoints[Math.min(sortedPoints.length - 1, i + 2)];

      const cp1x = (p1.x + (p2.x - p0.x) / 6) * w;
      const cp1y = (1 - (p1.y + (p2.y - p0.y) / 6)) * h;
      const cp2x = (p2.x - (p3.x - p1.x) / 6) * w;
      const cp2y = (1 - (p2.y - (p3.y - p1.y) / 6)) * h;
      const endX = p2.x * w;
      const endY = (1 - p2.y) * h;

      path += ` C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${endX} ${endY}`;
    }

    return path;
  };

  const pathData = generatePathData();
  const areaPathData = `${pathData} L 260 100 L 0 100 Z`;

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
    // Keep first point at x=0 and last at x=1 if desirable, but allow y adjustment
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

  const channelColors = {
    rgb: { stroke: "#cbd5e1", fill: "rgba(203, 213, 225, 0.12)" },
    r: { stroke: "#f87171", fill: "rgba(239, 68, 68, 0.15)" },
    g: { stroke: "#4ade80", fill: "rgba(34, 197, 94, 0.15)" },
    b: { stroke: "#60a5fa", fill: "rgba(59, 130, 246, 0.15)" },
  };

  return (
    <div className="flex flex-col gap-2 p-2 rounded-lg bg-[#0e1018] border border-[#181b29] shrink-0">
      {/* Curves Toolbar Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <TrendingUp className="w-3.5 h-3.5 text-indigo-400" />
          <span className="text-xs font-semibold text-slate-200">Curves</span>
        </div>

        <div className="flex items-center gap-1.5">
          {/* Mode Dropdown */}
          <div className="relative">
            <select
              value={curveType}
              onChange={(e) => setCurveType(e.target.value as any)}
              className="appearance-none bg-[#121522] border border-[#1e2336] hover:border-[#2f3650] text-[10px] text-slate-300 font-medium pl-2 pr-4.5 py-0.5 rounded cursor-pointer focus:outline-none transition"
            >
              <option value="RGB">RGB</option>
              <option value="Hue vs Sat">Hue vs Sat</option>
              <option value="Hue vs Hue">Hue vs Hue</option>
            </select>
            <ChevronDown className="w-2.5 h-2.5 text-slate-400 absolute right-1.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>

          <button
            type="button"
            onClick={handleResetCurve}
            className="p-1 rounded bg-[#121522] hover:bg-[#1c2236] text-slate-400 hover:text-white border border-[#1e2336] transition cursor-pointer"
            title="Reset Active Curve"
          >
            <RotateCcw className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* SVG Interactive Spline Canvas */}
      <div className="relative w-full h-28 bg-[#0a0c14] rounded-lg border border-[#1e2336] overflow-hidden select-none">
        <svg
          ref={svgRef}
          viewBox="0 0 260 100"
          preserveAspectRatio="none"
          onPointerDown={handleAddPoint}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          className="w-full h-full cursor-crosshair"
        >
          {/* Coordinate Grid */}
          <line x1="65" y1="0" x2="65" y2="100" stroke="#1c2032" strokeWidth="0.8" strokeDasharray="2 2" />
          <line x1="130" y1="0" x2="130" y2="100" stroke="#1c2032" strokeWidth="0.8" strokeDasharray="2 2" />
          <line x1="195" y1="0" x2="195" y2="100" stroke="#1c2032" strokeWidth="0.8" strokeDasharray="2 2" />
          <line x1="0" y1="25" x2="260" y2="25" stroke="#1c2032" strokeWidth="0.8" strokeDasharray="2 2" />
          <line x1="0" y1="50" x2="260" y2="50" stroke="#1c2032" strokeWidth="0.8" strokeDasharray="2 2" />
          <line x1="0" y1="75" x2="260" y2="75" stroke="#1c2032" strokeWidth="0.8" strokeDasharray="2 2" />

          {/* Area Under Curve Fill */}
          <path d={areaPathData} fill={channelColors[activeChannel].fill} />

          {/* Spline Curve Stroke */}
          <path
            d={pathData}
            fill="none"
            stroke={channelColors[activeChannel].stroke}
            strokeWidth="2"
            strokeLinecap="round"
          />

          {/* Draggable Control Points */}
          {sortedPoints.map((p, idx) => {
            const cx = p.x * 260;
            const cy = (1 - p.y) * 100;
            const isPointActive = activePointIndex === idx;

            return (
              <circle
                key={idx}
                cx={cx}
                cy={cy}
                r={isPointActive ? 5 : 3.5}
                fill="#ffffff"
                stroke={channelColors[activeChannel].stroke}
                strokeWidth={isPointActive ? 2 : 1.5}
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
            );
          })}
        </svg>
      </div>

      {/* Channel Selector Pills & Tools */}
      <div className="flex items-center justify-between pt-0.5">
        <div className="flex items-center gap-0.5 bg-[#10121c] p-0.5 rounded-md border border-[#181b29] text-[10px]">
          {(
            [
              { id: "rgb", label: "RGB" },
              { id: "r", label: "R" },
              { id: "g", label: "G" },
              { id: "b", label: "B" },
            ] as const
          ).map((ch) => (
            <button
              key={ch.id}
              type="button"
              onClick={() => setActiveChannel(ch.id)}
              className={`px-2 py-0.5 rounded-sm transition font-medium cursor-pointer ${
                activeChannel === ch.id
                  ? ch.id === "rgb"
                    ? "bg-[#202538] text-white border border-white/[0.08]"
                    : ch.id === "r"
                    ? "bg-rose-950/60 text-rose-300 border border-rose-500/30"
                    : ch.id === "g"
                    ? "bg-emerald-950/60 text-emerald-300 border border-emerald-500/30"
                    : "bg-blue-950/60 text-blue-300 border border-blue-500/30"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              {ch.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            className="p-1 rounded bg-[#121522] hover:bg-[#1c2236] text-slate-400 hover:text-white border border-[#1e2336] transition cursor-pointer"
            title="Sample Color From Screen"
          >
            <Pipette className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={handleResetCurve}
            className="p-1 rounded bg-[#121522] hover:bg-[#1c2236] text-slate-400 hover:text-white border border-[#1e2336] transition cursor-pointer"
            title="Reset Channel Curve"
          >
            <RotateCcw className="w-3 h-3" />
          </button>
        </div>
      </div>
    </div>
  );
}
