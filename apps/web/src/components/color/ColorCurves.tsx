import React, { useState, useRef, useEffect, useMemo, useCallback } from "react";
import { RotateCcw, Plus, Trash2 } from "lucide-react";
import type { CurvePoint } from "@/types/editor";
import {
  monotoneCubicInterpolation,
  generateLUT,
  generateCubeLUTFromCurves,
  findInsertIndex,
  clamp,
} from "#/lib/rgb-curve";

export type ToneCurveChannel = "rgb" | "shadows" | "midtones" | "highlights";
export type ColorCurveChannel = "rgb" | "r" | "g" | "b";
export type CurveChannel = ToneCurveChannel | ColorCurveChannel | "saturation" | "hue" | "brightness";

interface ColorCurvesProps {
  curves?: {
    rgb?: CurvePoint[];
    r?: CurvePoint[];
    g?: CurvePoint[];
    b?: CurvePoint[];
    shadows?: CurvePoint[];
    midtones?: CurvePoint[];
    highlights?: CurvePoint[];
    saturation?: CurvePoint[];
    hue?: CurvePoint[];
    brightness?: CurvePoint[];
  };
  previewMediaUrl?: string;
  onChangeCurve: (channel: CurveChannel, points: CurvePoint[]) => void;
  onResetAllCurves?: () => void;
  onCommit: () => void;
}

const DEFAULT_CURVE_POINTS: CurvePoint[] = [
  { x: 0.0, y: 0.0 },
  { x: 1.0, y: 1.0 },
];

export function ColorCurves({
  curves,
  previewMediaUrl,
  onChangeCurve,
  onResetAllCurves,
  onCommit,
}: ColorCurvesProps) {
  // Mode: "tone" (Master RGB, Shadows, Midtones, Highlights) vs "color" (Master RGB, Red, Green, Blue)
  const [curveMode, setCurveMode] = useState<"tone" | "color">("tone");
  const [activeChannel, setActiveChannel] = useState<CurveChannel>("rgb");
  const draggingPointIndexRef = useRef<number | null>(null);
  const [activePointIndex, setActivePointIndex] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  // Selected point input/output numeric fields
  const [inputValText, setInputValText] = useState<string>("");
  const [outputValText, setOutputValText] = useState<string>("");

  // Real-time media histogram bins (32 bins across 0..255)
  const [histogramBins, setHistogramBins] = useState<number[]>([]);

  useEffect(() => {
    if (!previewMediaUrl) {
      // Default tonal distribution curve if media is absent
      const synthetic = Array.from({ length: 32 }, (_, i) => {
        const x = i / 31;
        return Math.sin(x * Math.PI) * 0.7 + Math.exp(-Math.pow((x - 0.4) / 0.25, 2)) * 0.8;
      });
      setHistogramBins(synthetic);
      return;
    }

    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 64;
        canvas.height = 64;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, 64, 64);
        const data = ctx.getImageData(0, 0, 64, 64).data;
        const bins = new Array(32).fill(0);
        for (let i = 0; i < data.length; i += 4) {
          const luma = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
          const binIdx = Math.min(31, Math.floor(luma / 8));
          bins[binIdx]++;
        }
        const maxVal = Math.max(...bins, 1);
        setHistogramBins(bins.map((b) => b / maxVal));
      } catch {}
    };
    img.src = previewMediaUrl;
  }, [previewMediaUrl]);

  // Active channel points normalized [0.0 - 1.0]
  const currentPoints = useMemo(() => {
    const raw = curves?.[activeChannel];
    if (raw && raw.length >= 2) {
      return [...raw].sort((a, b) => a.x - b.x);
    }
    return DEFAULT_CURVE_POINTS;
  }, [curves, activeChannel]);

  // Synchronous ref to prevent stale closure during rapid pointer drag gestures
  const pointsRef = useRef<CurvePoint[]>(currentPoints);
  useEffect(() => {
    pointsRef.current = currentPoints;
    if (activePointIndex !== null && currentPoints[activePointIndex]) {
      setInputValText(currentPoints[activePointIndex].x.toFixed(2));
      setOutputValText(currentPoints[activePointIndex].y.toFixed(2));
    }
  }, [currentPoints, activePointIndex]);

  // Convert normalized 0.0-1.0 points to 0-255 scale for rgb-curve spline
  const points255 = useMemo(() => {
    return currentPoints.map((pt) => ({
      x: clamp(Math.round(pt.x * 255), 0, 255),
      y: clamp(Math.round(pt.y * 255), 0, 255),
    }));
  }, [currentPoints]);

  const canvasWidth = 280;
  const canvasHeight = 200;

  // Generate smooth spline curve using Fritsch-Carlson monotone cubic interpolation
  const pathData = useMemo(() => {
    if (points255.length < 2) return "";
    let d = "";
    const step = 4;
    for (let px = 0; px <= canvasWidth; px += step) {
      const curveX = (px / canvasWidth) * 255;
      const curveY = monotoneCubicInterpolation(points255, curveX);
      const canvasY = canvasHeight - (curveY / 255) * canvasHeight;

      if (px === 0) {
        d += `M ${px} ${canvasY}`;
      } else {
        d += ` L ${px} ${canvasY}`;
      }
    }
    return d;
  }, [points255, canvasWidth, canvasHeight]);

  // Histogram SVG background path
  const histogramPath = useMemo(() => {
    if (!histogramBins.length) return "";
    let d = `M 0 ${canvasHeight}`;
    const stepX = canvasWidth / (histogramBins.length - 1);
    histogramBins.forEach((val, i) => {
      const px = i * stepX;
      const py = canvasHeight - val * (canvasHeight * 0.65);
      d += ` L ${px} ${py}`;
    });
    d += ` L ${canvasWidth} ${canvasHeight} Z`;
    return d;
  }, [histogramBins, canvasWidth, canvasHeight]);

  // Expose Copilot API via window.__LOUPE_CURVES_COPILOT__ (with legacy alias)
  useEffect(() => {
    if (typeof window === "undefined") return;

    const api = {
      getPoints: (channel?: CurveChannel) => {
        if (channel) return curves?.[channel] || DEFAULT_CURVE_POINTS;
        return {
          rgb: curves?.rgb || DEFAULT_CURVE_POINTS,
          r: curves?.r || DEFAULT_CURVE_POINTS,
          g: curves?.g || DEFAULT_CURVE_POINTS,
          b: curves?.b || DEFAULT_CURVE_POINTS,
          shadows: curves?.shadows || DEFAULT_CURVE_POINTS,
          midtones: curves?.midtones || DEFAULT_CURVE_POINTS,
          highlights: curves?.highlights || DEFAULT_CURVE_POINTS,
          saturation: curves?.saturation || DEFAULT_CURVE_POINTS,
          hue: curves?.hue || DEFAULT_CURVE_POINTS,
          brightness: curves?.brightness || DEFAULT_CURVE_POINTS,
        };
      },
      setPoints: (channel: CurveChannel, newPoints: CurvePoint[]) => {
        onChangeCurve(channel, newPoints);
        onCommit();
      },
      reset: (channel?: CurveChannel) => {
        if (channel) {
          onChangeCurve(channel, DEFAULT_CURVE_POINTS);
        } else {
          (
            [
              "rgb",
              "shadows",
              "midtones",
              "highlights",
              "saturation",
              "hue",
              "brightness",
              "r",
              "g",
              "b",
            ] as CurveChannel[]
          ).forEach((ch) => onChangeCurve(ch, DEFAULT_CURVE_POINTS));
        }
        onCommit();
      },
      getLUT: () => {
        const to255 = (pts?: CurvePoint[]) =>
          (pts || DEFAULT_CURVE_POINTS).map((p) => ({
            x: Math.round(p.x * 255),
            y: Math.round(p.y * 255),
          }));

        return generateLUT({
          master: to255(curves?.rgb),
          red: to255(curves?.r),
          green: to255(curves?.g),
          blue: to255(curves?.b),
          saturation: to255(curves?.saturation),
          hue: to255(curves?.hue),
          brightness: to255(curves?.brightness),
        });
      },
      exportCubeLUT: (title = "Loupe_Grade_Curves") => {
        const to255 = (pts?: CurvePoint[]) =>
          (pts || DEFAULT_CURVE_POINTS).map((p) => ({
            x: Math.round(p.x * 255),
            y: Math.round(p.y * 255),
          }));

        return generateCubeLUTFromCurves(
          {
            master: to255(curves?.rgb),
            red: to255(curves?.r),
            green: to255(curves?.g),
            blue: to255(curves?.b),
            saturation: to255(curves?.saturation),
            hue: to255(curves?.hue),
            brightness: to255(curves?.brightness),
          },
          title
        );
      },
    };
    (window as any).__LOUPE_CURVES_COPILOT__ = api;
    (window as any).__FILMCRAFT_CURVES_COPILOT__ = api;

    return () => {
      delete (window as any).__LOUPE_CURVES_COPILOT__;
      delete (window as any).__FILMCRAFT_CURVES_COPILOT__;
    };
  }, [curves, onChangeCurve, onCommit]);

  // Pointer interactions for dragging and adding control points
  const handleSvgPointerDown = (e: React.PointerEvent) => {
    if (!svgRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    const targetEl = e.currentTarget as HTMLElement;
    try {
      targetEl.setPointerCapture(e.pointerId);
    } catch {}

    const rect = svgRef.current.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, 1 - (e.clientY - rect.top) / rect.height));

    const pts = pointsRef.current;
    // Check if pointer hit near an existing point (within 24px radius)
    let closestIndex = -1;
    let closestDist = Infinity;
    pts.forEach((pt, idx) => {
      const px = pt.x * rect.width;
      const py = (1 - pt.y) * rect.height;
      const dist = Math.hypot(e.clientX - (rect.left + px), e.clientY - (rect.top + py));
      if (dist < 24 && dist < closestDist) {
        closestDist = dist;
        closestIndex = idx;
      }
    });

    if (closestIndex !== -1) {
      draggingPointIndexRef.current = closestIndex;
      setActivePointIndex(closestIndex);
      setInputValText(pts[closestIndex].x.toFixed(2));
      setOutputValText(pts[closestIndex].y.toFixed(2));
    } else {
      // Click on canvas creates a new control point and immediately begins dragging it
      const insertX = Math.max(0.04, Math.min(0.96, nx));
      const newPoint = { x: Number(insertX.toFixed(3)), y: Number(ny.toFixed(3)) };
      const insertIdx = findInsertIndex(
        pts.map((p) => ({ x: p.x * 255, y: p.y * 255 })),
        insertX * 255
      );
      const updated = [...pts];
      updated.splice(insertIdx, 0, newPoint);
      pointsRef.current = updated;
      draggingPointIndexRef.current = insertIdx;
      setActivePointIndex(insertIdx);
      setInputValText(newPoint.x.toFixed(2));
      setOutputValText(newPoint.y.toFixed(2));
      onChangeCurve(activeChannel, updated);
    }

    let curveRafId: number | null = null;
    let pendingCurveEv: PointerEvent | null = null;

    const flushCurveMove = () => {
      curveRafId = null;
      if (!pendingCurveEv || draggingPointIndexRef.current === null || !svgRef.current) return;
      const ev = pendingCurveEv;
      const svgRect = svgRef.current.getBoundingClientRect();
      const curNx = Math.max(0, Math.min(1, (ev.clientX - svgRect.left) / svgRect.width));
      const curNy = Math.max(0, Math.min(1, 1 - (ev.clientY - svgRect.top) / svgRect.height));

      const updated = [...pointsRef.current];
      const activeIdx = draggingPointIndexRef.current;
      if (activeIdx === 0) {
        // First point pinned to x=0
        updated[0] = { x: 0, y: Number(curNy.toFixed(3)) };
      } else if (activeIdx === updated.length - 1) {
        // Last point pinned to x=1
        updated[updated.length - 1] = { x: 1, y: Number(curNy.toFixed(3)) };
      } else {
        // Intermediate point: clamp x to preserve strictly ascending order
        const minX = (updated[activeIdx - 1]?.x ?? 0) + 0.02;
        const maxX = (updated[activeIdx + 1]?.x ?? 1) - 0.02;
        const clampedX = Math.max(minX, Math.min(maxX, curNx));
        updated[activeIdx] = { x: Number(clampedX.toFixed(3)), y: Number(curNy.toFixed(3)) };
      }

      pointsRef.current = updated;
      setInputValText(updated[activeIdx].x.toFixed(2));
      setOutputValText(updated[activeIdx].y.toFixed(2));
      onChangeCurve(activeChannel, updated);
    };

    const handleWindowCurveMove = (ev: PointerEvent) => {
      pendingCurveEv = ev;
      if (curveRafId === null) {
        curveRafId = requestAnimationFrame(flushCurveMove);
      }
    };

    const handleWindowCurveUp = (ev: PointerEvent) => {
      if (curveRafId !== null) {
        cancelAnimationFrame(curveRafId);
        flushCurveMove();
      }
      draggingPointIndexRef.current = null;
      onCommit();
      try {
        if (targetEl.hasPointerCapture(ev.pointerId)) {
          targetEl.releasePointerCapture(ev.pointerId);
        }
      } catch {}
      window.removeEventListener("pointermove", handleWindowCurveMove);
      window.removeEventListener("pointerup", handleWindowCurveUp);
      window.removeEventListener("pointercancel", handleWindowCurveUp);
    };

    window.addEventListener("pointermove", handleWindowCurveMove);
    window.addEventListener("pointerup", handleWindowCurveUp);
    window.addEventListener("pointercancel", handleWindowCurveUp);
  };

  // Double-click to remove custom control points
  const handleSvgDoubleClick = (e: React.MouseEvent) => {
    if (!svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const pts = pointsRef.current;
    pts.forEach((pt, idx) => {
      if (idx === 0 || idx === pts.length - 1) return;
      const px = pt.x * rect.width;
      const py = (1 - pt.y) * rect.height;
      const dist = Math.hypot(e.clientX - (rect.left + px), e.clientY - (rect.top + py));
      if (dist < 20) {
        const updated = pts.filter((_, i) => i !== idx);
        pointsRef.current = updated;
        setActivePointIndex(null);
        onChangeCurve(activeChannel, updated);
        onCommit();
      }
    });
  };

  // Right-click on a point to delete it
  const handleSvgContextMenu = (e: React.MouseEvent) => {
    if (!svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const pts = pointsRef.current;
    pts.forEach((pt, idx) => {
      if (idx === 0 || idx === pts.length - 1) return;
      const px = pt.x * rect.width;
      const py = (1 - pt.y) * rect.height;
      const dist = Math.hypot(e.clientX - (rect.left + px), e.clientY - (rect.top + py));
      if (dist < 20) {
        e.preventDefault();
        const updated = pts.filter((_, i) => i !== idx);
        pointsRef.current = updated;
        setActivePointIndex(null);
        onChangeCurve(activeChannel, updated);
        onCommit();
      }
    });
  };

  // Accessible keyboard controls on graph
  const handleGraphKeyDown = (e: React.KeyboardEvent) => {
    if (activePointIndex === null) return;
    const pts = [...pointsRef.current];
    const pt = pts[activePointIndex];
    if (!pt) return;

    const step = e.shiftKey ? 0.05 : 0.01;

    if (e.key === "ArrowUp") {
      e.preventDefault();
      pt.y = Math.min(1, Number((pt.y + step).toFixed(2)));
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      pt.y = Math.max(0, Number((pt.y - step).toFixed(2)));
    } else if (e.key === "ArrowRight" && activePointIndex > 0 && activePointIndex < pts.length - 1) {
      e.preventDefault();
      const maxX = (pts[activePointIndex + 1]?.x ?? 1) - 0.02;
      pt.x = Math.min(maxX, Number((pt.x + step).toFixed(2)));
    } else if (e.key === "ArrowLeft" && activePointIndex > 0 && activePointIndex < pts.length - 1) {
      e.preventDefault();
      const minX = (pts[activePointIndex - 1]?.x ?? 0) + 0.02;
      pt.x = Math.max(minX, Number((pt.x - step).toFixed(2)));
    } else if ((e.key === "Delete" || e.key === "Backspace") && activePointIndex > 0 && activePointIndex < pts.length - 1) {
      e.preventDefault();
      const updated = pts.filter((_, i) => i !== activePointIndex);
      pointsRef.current = updated;
      setActivePointIndex(null);
      onChangeCurve(activeChannel, updated);
      onCommit();
      return;
    } else if (e.key === "Tab") {
      e.preventDefault();
      const nextIdx = e.shiftKey
        ? (activePointIndex - 1 + pts.length) % pts.length
        : (activePointIndex + 1) % pts.length;
      setActivePointIndex(nextIdx);
      return;
    } else {
      return;
    }

    pts[activePointIndex] = pt;
    pointsRef.current = pts;
    setInputValText(pt.x.toFixed(2));
    setOutputValText(pt.y.toFixed(2));
    onChangeCurve(activeChannel, pts);
    onCommit();
  };

  const handleResetCurve = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    pointsRef.current = DEFAULT_CURVE_POINTS;
    setActivePointIndex(null);
    draggingPointIndexRef.current = null;

    if (e?.altKey || e?.shiftKey) {
      if (onResetAllCurves) {
        onResetAllCurves();
      } else {
        onChangeCurve(activeChannel, DEFAULT_CURVE_POINTS);
        onCommit();
      }
    } else {
      onChangeCurve(activeChannel, DEFAULT_CURVE_POINTS);
      onCommit();
    }
  };

  const handleCommitNumericPoint = () => {
    if (activePointIndex === null) return;
    const parsedX = parseFloat(inputValText);
    const parsedY = parseFloat(outputValText);
    if (isNaN(parsedX) || isNaN(parsedY)) return;

    const pts = [...pointsRef.current];
    if (activePointIndex === 0) {
      pts[0] = { x: 0, y: Math.max(0, Math.min(1, parsedY)) };
    } else if (activePointIndex === pts.length - 1) {
      pts[pts.length - 1] = { x: 1, y: Math.max(0, Math.min(1, parsedY)) };
    } else {
      const minX = (pts[activePointIndex - 1]?.x ?? 0) + 0.02;
      const maxX = (pts[activePointIndex + 1]?.x ?? 1) - 0.02;
      const clampedX = Math.max(minX, Math.min(maxX, parsedX));
      pts[activePointIndex] = { x: Number(clampedX.toFixed(3)), y: Math.max(0, Math.min(1, parsedY)) };
    }

    pointsRef.current = pts;
    onChangeCurve(activeChannel, pts);
    onCommit();
  };

  const handleDeleteActivePoint = () => {
    if (activePointIndex === null || activePointIndex === 0 || activePointIndex === pointsRef.current.length - 1) return;
    const updated = pointsRef.current.filter((_, i) => i !== activePointIndex);
    pointsRef.current = updated;
    setActivePointIndex(null);
    onChangeCurve(activeChannel, updated);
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
      case "shadows":
        return "#60a5fa";
      case "midtones":
        return "#f59e0b";
      case "highlights":
        return "#f43f5e";
      case "saturation":
        return "#38bdf8";
      case "hue":
        return "#c084fc";
      case "brightness":
        return "#facc15";
      default:
        return "#ffffff";
    }
  };

  const strokeColor = getChannelColor();

  return (
    <div className="flex flex-col gap-2.5 select-none p-2.5 rounded-xl bg-[#16171d] border border-[#24252d]">
      {/* 1. Header with Channel Switcher and Reset Controls */}
      <div className="flex items-center justify-between pb-1 border-b border-[#24252d]">
        <div className="flex items-center gap-1.5">
          <span className="text-xs font-bold text-zinc-200">Curves</span>
          <span className="text-[10px] text-zinc-500 font-mono">
            {curveMode === "tone" ? "Tonal Ranges" : "Color Ranges"}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleResetCurve}
            className="flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#1a1b22] hover:bg-[#24252f] text-zinc-400 hover:text-white border border-[#292a34] text-[10px] font-medium transition cursor-pointer"
            title="Reset active channel curve"
          >
            <RotateCcw className="w-2.5 h-2.5 text-zinc-400" />
            <span>Reset Channel</span>
          </button>
          {onResetAllCurves && (
            <button
              type="button"
              onClick={onResetAllCurves}
              className="px-2 py-0.5 rounded-md bg-[#1a1b22] hover:bg-[#24252f] text-zinc-400 hover:text-white border border-[#292a34] text-[10px] font-medium transition cursor-pointer"
              title="Reset all tone and color curves to default linear"
            >
              Reset All
            </button>
          )}
        </div>
      </div>

      {/* 2. Primary Curve Mode Selector: [ By Tone ] [ By Color ] */}
      <div className="w-full p-1 bg-[#14151a] rounded-xl border border-[#292a34] grid grid-cols-2 gap-1">
        <button
          type="button"
          onClick={() => {
            setCurveMode("tone");
            setActiveChannel("rgb");
            setActivePointIndex(null);
          }}
          className={`py-1.5 px-3 rounded-lg text-xs font-semibold transition text-center cursor-pointer ${
            curveMode === "tone"
              ? "bg-[#24252c] text-white shadow-xs border border-zinc-600/50"
              : "text-zinc-400 hover:text-white hover:bg-white/[0.04]"
          }`}
        >
          By Tone
        </button>
        <button
          type="button"
          onClick={() => {
            setCurveMode("color");
            setActiveChannel("saturation");
            setActivePointIndex(null);
          }}
          className={`py-1.5 px-3 rounded-lg text-xs font-semibold transition text-center cursor-pointer ${
            curveMode === "color"
              ? "bg-[#24252c] text-white shadow-xs border border-zinc-600/50"
              : "text-zinc-400 hover:text-white hover:bg-white/[0.04]"
          }`}
        >
          By Color
        </button>
      </div>

      {/* 3. Channel Tabs */}
      {curveMode === "tone" ? (
        /* By Tone: Master RGB, Shadows, Midtones, Highlights */
        <div className="flex items-center gap-1 text-xs">
          <button
            type="button"
            onClick={() => { setActiveChannel("rgb"); setActivePointIndex(null); }}
            className={`flex-1 py-1 px-2 rounded-lg text-[11px] font-semibold transition cursor-pointer text-center ${
              activeChannel === "rgb"
                ? "bg-[#24252c] text-white shadow-xs border border-zinc-500/40"
                : "text-zinc-400 hover:text-white hover:bg-white/[0.03]"
            }`}
          >
            Master
          </button>
          <button
            type="button"
            onClick={() => { setActiveChannel("shadows"); setActivePointIndex(null); }}
            className={`flex-1 py-1 px-2 rounded-lg text-[11px] font-semibold transition cursor-pointer text-center ${
              activeChannel === "shadows"
                ? "bg-[#24252c] text-blue-400 shadow-xs border border-blue-500/40"
                : "text-zinc-400 hover:text-white hover:bg-white/[0.03]"
            }`}
          >
            Shadows
          </button>
          <button
            type="button"
            onClick={() => { setActiveChannel("midtones"); setActivePointIndex(null); }}
            className={`flex-1 py-1 px-2 rounded-lg text-[11px] font-semibold transition cursor-pointer text-center ${
              activeChannel === "midtones"
                ? "bg-[#24252c] text-amber-400 shadow-xs border border-amber-500/40"
                : "text-zinc-400 hover:text-white hover:bg-white/[0.03]"
            }`}
          >
            Midtones
          </button>
          <button
            type="button"
            onClick={() => { setActiveChannel("highlights"); setActivePointIndex(null); }}
            className={`flex-1 py-1 px-2 rounded-lg text-[11px] font-semibold transition cursor-pointer text-center ${
              activeChannel === "highlights"
                ? "bg-[#24252c] text-pink-400 shadow-xs border border-pink-500/40"
                : "text-zinc-400 hover:text-white hover:bg-white/[0.03]"
            }`}
          >
            Highlights
          </button>
        </div>
      ) : (
        /* By Color: Saturation, Hue, Brightness */
        <div className="flex items-center gap-1.5 text-xs">
          <button
            type="button"
            onClick={() => { setActiveChannel("saturation"); setActivePointIndex(null); }}
            className={`flex-1 py-1 px-2 rounded-lg text-[11px] font-semibold transition cursor-pointer text-center ${
              activeChannel === "saturation"
                ? "bg-[#24252c] text-sky-400 shadow-xs border border-sky-500/40"
                : "text-zinc-400 hover:text-white hover:bg-white/[0.03]"
            }`}
          >
            Saturation
          </button>
          <button
            type="button"
            onClick={() => { setActiveChannel("hue"); setActivePointIndex(null); }}
            className={`flex-1 py-1 px-2 rounded-lg text-[11px] font-semibold transition cursor-pointer text-center ${
              activeChannel === "hue"
                ? "bg-[#24252c] text-fuchsia-400 shadow-xs border border-fuchsia-500/40"
                : "text-zinc-400 hover:text-white hover:bg-white/[0.03]"
            }`}
          >
            Hue
          </button>
          <button
            type="button"
            onClick={() => { setActiveChannel("brightness"); setActivePointIndex(null); }}
            className={`flex-1 py-1 px-2 rounded-lg text-[11px] font-semibold transition cursor-pointer text-center ${
              activeChannel === "brightness"
                ? "bg-[#24252c] text-amber-400 shadow-xs border border-amber-500/40"
                : "text-zinc-400 hover:text-white hover:bg-white/[0.03]"
            }`}
          >
            Brightness
          </button>
        </div>
      )}

      {/* 4. Interactive Graph Canvas with Grid & Real-Time Histogram Overlay */}
      <div
        tabIndex={0}
        onKeyDown={handleGraphKeyDown}
        className="relative w-full h-52 bg-[#101116] rounded-xl border border-[#24252d] overflow-hidden select-none outline-none focus:border-zinc-500 transition-colors cursor-crosshair"
        title="Click to add point. Drag to modify. Double-click or Right-click point to delete. Arrow keys to nudge."
      >
        <svg
          ref={svgRef}
          viewBox={`0 0 ${canvasWidth} ${canvasHeight}`}
          preserveAspectRatio="none"
          onPointerDown={handleSvgPointerDown}
          onDoubleClick={handleSvgDoubleClick}
          onContextMenu={handleSvgContextMenu}
          className="w-full h-full block"
        >
          {/* Subtle Real-Time Histogram Density Area */}
          {histogramPath && (
            <path
              d={histogramPath}
              fill="rgba(255,255,255,0.04)"
              stroke="none"
              className="pointer-events-none"
            />
          )}

          {/* 4x4 Grid Lines matching DaVinci Resolve */}
          <line x1="0" y1={canvasHeight * 0.25} x2={canvasWidth} y2={canvasHeight * 0.25} stroke="#ffffff" strokeOpacity="0.06" strokeWidth="1" />
          <line x1="0" y1={canvasHeight * 0.50} x2={canvasWidth} y2={canvasHeight * 0.50} stroke="#ffffff" strokeOpacity="0.08" strokeWidth="1" strokeDasharray="3 3" />
          <line x1="0" y1={canvasHeight * 0.75} x2={canvasWidth} y2={canvasHeight * 0.75} stroke="#ffffff" strokeOpacity="0.06" strokeWidth="1" />

          <line x1={canvasWidth * 0.25} y1="0" x2={canvasWidth * 0.25} y2={canvasHeight} stroke="#ffffff" strokeOpacity="0.06" strokeWidth="1" />
          <line x1={canvasWidth * 0.50} y1="0" x2={canvasWidth * 0.50} y2={canvasHeight} stroke="#ffffff" strokeOpacity="0.08" strokeWidth="1" strokeDasharray="3 3" />
          <line x1={canvasWidth * 0.75} y1="0" x2={canvasWidth * 0.75} y2={canvasHeight} stroke="#ffffff" strokeOpacity="0.06" strokeWidth="1" />

          {/* 45-Degree Neutral Identity Baseline */}
          <line
            x1="0"
            y1={canvasHeight}
            x2={canvasWidth}
            y2="0"
            stroke="#ffffff"
            strokeOpacity="0.12"
            strokeDasharray="2 2"
            strokeWidth="1"
            className="pointer-events-none"
          />

          {/* Smooth Interpolated Spline Curve */}
          <path
            d={pathData}
            fill="none"
            stroke={strokeColor}
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="pointer-events-none"
          />

          {/* Draggable Control Points */}
          {currentPoints.map((pt, idx) => {
            const cx = pt.x * canvasWidth;
            const cy = canvasHeight - pt.y * canvasHeight;
            const isSelected = activePointIndex === idx;

            return (
              <g key={`pt_${idx}`}>
                {/* Generous Invisible Hit Target for Precise Touching & Dragging */}
                <circle
                  cx={cx}
                  cy={cy}
                  r="14"
                  fill="transparent"
                  className="cursor-pointer"
                />

                {/* Visible Control Node */}
                <circle
                  cx={cx}
                  cy={cy}
                  r={isSelected ? "5.5" : "4"}
                  fill={isSelected ? "#ffffff" : strokeColor}
                  stroke="#101116"
                  strokeWidth="2"
                  className="pointer-events-none drop-shadow-md"
                />

                {/* Focus Ring on Selected Point */}
                {isSelected && (
                  <circle
                    cx={cx}
                    cy={cy}
                    r="8"
                    fill="none"
                    stroke="#ffffff"
                    strokeWidth="1"
                    strokeOpacity="0.8"
                    className="pointer-events-none"
                  />
                )}
              </g>
            );
          })}
        </svg>

        {/* Axis Labels - Subtle corner badges that don't collide with curve points */}
        <div className="absolute bottom-1.5 left-2 text-[9px] font-mono text-zinc-500/80 bg-[#16171d]/80 px-1 py-0.5 rounded pointer-events-none select-none">
          0.0
        </div>
        <div className="absolute bottom-1.5 right-2 text-[9px] font-mono text-zinc-500/80 bg-[#16171d]/80 px-1 py-0.5 rounded pointer-events-none select-none">
          1.0
        </div>
        <div className="absolute top-1.5 left-2 text-[9px] font-mono text-zinc-500/80 bg-[#16171d]/80 px-1 py-0.5 rounded pointer-events-none select-none">
          1.0
        </div>
      </div>

      {/* 5. Selected Point Numeric Input / Output Controls & Delete Point */}
      <div className="flex items-center justify-between px-2 py-1.5 rounded-lg bg-[#14151a] border border-[#292a34] text-xs">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5 font-mono text-[11px]">
            <span className="text-zinc-500">In:</span>
            <input
              type="number"
              step="0.05"
              min="0"
              max="1"
              disabled={activePointIndex === null}
              value={inputValText}
              onChange={(e) => setInputValText(e.target.value)}
              onBlur={handleCommitNumericPoint}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleCommitNumericPoint();
              }}
              placeholder="0.00"
              className="w-14 px-1.5 py-0.5 rounded bg-[#1a1b22] border border-[#292a34] text-white text-center text-xs disabled:opacity-40 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none focus:outline-none focus:border-zinc-500 transition"
            />
          </div>

          <div className="flex items-center gap-1.5 font-mono text-[11px]">
            <span className="text-zinc-500">Out:</span>
            <input
              type="number"
              step="0.05"
              min="0"
              max="1"
              disabled={activePointIndex === null}
              value={outputValText}
              onChange={(e) => setOutputValText(e.target.value)}
              onBlur={handleCommitNumericPoint}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleCommitNumericPoint();
              }}
              placeholder="0.00"
              className="w-14 px-1.5 py-0.5 rounded bg-[#1a1b22] border border-[#292a34] text-white text-center text-xs disabled:opacity-40 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none focus:outline-none focus:border-zinc-500 transition"
            />
          </div>
        </div>

        {/* Delete point button */}
        {activePointIndex !== null && activePointIndex > 0 && activePointIndex < currentPoints.length - 1 && (
          <button
            type="button"
            onClick={handleDeleteActivePoint}
            className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] text-zinc-400 hover:text-rose-400 hover:bg-rose-950/30 transition cursor-pointer"
            title="Delete Selected Point"
          >
            <Trash2 className="w-3 h-3" />
            <span>Delete Point</span>
          </button>
        )}
      </div>
    </div>
  );
}
