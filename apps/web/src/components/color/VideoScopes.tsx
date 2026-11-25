import React, { useState, useMemo } from "react";
import type { ClipColorGrade } from "@/types/editor";

export type ScopeMode = "waveform" | "parade" | "vector" | "histogram";

interface VideoScopesProps {
  grade?: ClipColorGrade;
  clipName?: string;
}

export function VideoScopes({ grade, clipName }: VideoScopesProps) {
  const [scopeMode, setScopeMode] = useState<ScopeMode>("parade");

  // Derive simulated signal levels reacting in real time to the active grade
  const signal = useMemo(() => {
    const exp = (grade?.exposure || 0) * 20;
    const con = ((grade?.contrast || 0) / 100) * 25;
    const bri = (grade?.brightness || 0) * 0.4;
    const temp = (grade?.temperature || 0) * 0.3;
    const tint = (grade?.tint || 0) * 0.25;

    // Lift offsets
    const rLift = ((grade?.lift?.x || 0) * 15 + (grade?.lift?.luma || 0) * 20);
    const gLift = (-(grade?.lift?.x || 0) * 10 + (grade?.lift?.luma || 0) * 20);
    const bLift = (-(grade?.lift?.y || 0) * 15 + (grade?.lift?.luma || 0) * 20);

    // Gain multipliers
    const rGain = ((grade?.gain?.x || 0) * 20 + (grade?.gain?.luma || 0) * 25) + temp;
    const gGain = (-(grade?.gain?.x || 0) * 10 + (grade?.gain?.luma || 0) * 25) - tint;
    const bGain = (-(grade?.gain?.y || 0) * 20 + (grade?.gain?.luma || 0) * 25) - temp;

    // Base clamp
    const clamp = (v: number) => Math.max(2, Math.min(98, v));

    return {
      rHigh: clamp(88 + exp + con + bri + rGain),
      rMid: clamp(52 + exp * 0.5 + bri * 0.5),
      rLow: clamp(12 + rLift - con * 0.5),

      gHigh: clamp(85 + exp + con + bri + gGain),
      gMid: clamp(50 + exp * 0.5 + bri * 0.5),
      gLow: clamp(10 + gLift - con * 0.5),

      bHigh: clamp(84 + exp + con + bri + bGain),
      bMid: clamp(48 + exp * 0.5 + bri * 0.5),
      bLow: clamp(8 + bLift - con * 0.5),
    };
  }, [grade]);

  return (
    <div className="flex flex-col bg-[#0e0f14] border border-[#20222a] rounded-xl overflow-hidden shadow-inner select-none">
      {/* Scope Mode Header */}
      <div className="flex items-center justify-between p-1 border-b border-[#1c1d25] bg-[#14151c]">
        <div className="flex items-center gap-1">
          {(["waveform", "parade", "vector", "histogram"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setScopeMode(mode)}
              className={`px-2.5 py-1 rounded-md text-[10px] font-medium transition cursor-pointer capitalize ${
                scopeMode === mode
                  ? "bg-[#252733] text-white shadow-xs border border-white/[0.08]"
                  : "text-zinc-400 hover:text-zinc-200 hover:bg-[#1a1c24]"
              }`}
            >
              {mode}
            </button>
          ))}
        </div>
      </div>

      {/* Scope Signal Visualizer */}
      <div className="relative h-24 w-full bg-[#090a0e] px-2 py-1.5 flex items-center justify-center font-mono">
        {/* IRE Graticule Grid: 100, 50, 0 lines */}
        <div className="absolute inset-x-0 top-2 border-b border-zinc-800/80 pointer-events-none" />
        <div className="absolute inset-x-0 top-1/2 border-b border-zinc-800/60 border-dashed pointer-events-none" />
        <div className="absolute inset-x-0 bottom-2 border-b border-zinc-800/80 pointer-events-none" />

        {/* Labels */}
        <div className="absolute left-2 inset-y-1 flex flex-col justify-between text-[8px] text-zinc-600 pointer-events-none">
          <span>100</span>
          <span>50</span>
          <span>0</span>
        </div>

        {/* Mode: RGB Parade */}
        {scopeMode === "parade" && (
          <div className="w-full h-full ml-5 flex items-stretch">
            {/* Red Channel */}
            <div className="flex-1 relative border-r border-zinc-800/40 px-2">
              <svg className="w-full h-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none">
                <path
                  d={`M 5 ${100 - signal.rHigh} Q 25 ${100 - signal.rHigh + 4} 45 ${100 - signal.rHigh} M 55 ${100 - signal.rMid} Q 75 ${100 - signal.rMid + 3} 95 ${100 - signal.rMid} M 10 ${100 - signal.rLow} Q 40 ${100 - signal.rLow + 8} 70 ${100 - signal.rLow}`}
                  stroke="#ef4444"
                  strokeWidth="2"
                  fill="none"
                  strokeLinecap="round"
                  className="transition-all duration-150 ease-out"
                />
              </svg>
            </div>

            {/* Green Channel */}
            <div className="flex-1 relative border-r border-zinc-800/40 px-2">
              <svg className="w-full h-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none">
                <path
                  d={`M 5 ${100 - signal.gHigh} Q 25 ${100 - signal.gHigh + 3} 45 ${100 - signal.gHigh} M 50 ${100 - signal.gMid} Q 70 ${100 - signal.gMid + 4} 95 ${100 - signal.gMid} M 15 ${100 - signal.gLow} Q 45 ${100 - signal.gLow + 6} 75 ${100 - signal.gLow}`}
                  stroke="#22c55e"
                  strokeWidth="2"
                  fill="none"
                  strokeLinecap="round"
                  className="transition-all duration-150 ease-out"
                />
              </svg>
            </div>

            {/* Blue Channel */}
            <div className="flex-1 relative px-2">
              <svg className="w-full h-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none">
                <path
                  d={`M 5 ${100 - signal.bHigh} Q 30 ${100 - signal.bHigh + 4} 50 ${100 - signal.bHigh} M 55 ${100 - signal.bMid} Q 75 ${100 - signal.bMid + 5} 95 ${100 - signal.bMid} M 10 ${100 - signal.bLow} Q 40 ${100 - signal.bLow + 7} 70 ${100 - signal.bLow}`}
                  stroke="#3b82f6"
                  strokeWidth="2"
                  fill="none"
                  strokeLinecap="round"
                  className="transition-all duration-150 ease-out"
                />
              </svg>
            </div>
          </div>
        )}

        {/* Mode: Waveform */}
        {scopeMode === "waveform" && (
          <div className="w-full h-full ml-5 relative px-2">
            <svg className="w-full h-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none">
              <path
                d={`M 0 ${100 - signal.gHigh} C 20 ${100 - signal.rHigh}, 40 ${100 - signal.bHigh}, 60 ${100 - signal.gHigh} S 80 ${100 - signal.rHigh}, 100 ${100 - signal.gHigh}`}
                stroke="#4ade80"
                strokeWidth="1.5"
                fill="none"
                opacity="0.8"
                className="transition-all duration-150 ease-out"
              />
              <path
                d={`M 0 ${100 - signal.gMid} C 25 ${100 - signal.rMid}, 50 ${100 - signal.bMid}, 75 ${100 - signal.gMid}, 100 ${100 - signal.rMid}`}
                stroke="#60a5fa"
                strokeWidth="1.2"
                fill="none"
                opacity="0.7"
                className="transition-all duration-150 ease-out"
              />
              <path
                d={`M 0 ${100 - signal.gLow} C 30 ${100 - signal.rLow}, 60 ${100 - signal.bLow}, 100 ${100 - signal.gLow}`}
                stroke="#f87171"
                strokeWidth="1.2"
                fill="none"
                opacity="0.7"
                className="transition-all duration-150 ease-out"
              />
            </svg>
          </div>
        )}

        {/* Mode: Vectorscope */}
        {scopeMode === "vector" && (
          <div className="w-full h-full ml-5 flex items-center justify-center relative">
            <div className="w-20 h-20 rounded-full border border-zinc-700/60 relative flex items-center justify-center">
              {/* I/Q axes & Skin Tone indicator line */}
              <div className="absolute w-full h-[1px] bg-zinc-800" />
              <div className="absolute h-full w-[1px] bg-zinc-800" />
              <div className="absolute w-full h-[1px] bg-amber-500/40 rotate-[57deg]" title="Skin Tone Line" />
              {/* Color center dot */}
              <div
                className="w-3 h-3 rounded-full bg-indigo-400/80 shadow-[0_0_8px_rgba(99,102,241,0.6)] transition-all duration-150"
                style={{
                  transform: `translate(${((grade?.tint || 0) * 0.2).toFixed(1)}px, ${(-(grade?.temperature || 0) * 0.2).toFixed(1)}px)`,
                }}
              />
            </div>
          </div>
        )}

        {/* Mode: Histogram */}
        {scopeMode === "histogram" && (
          <div className="w-full h-full ml-5 relative flex items-end gap-1 px-2 pb-1">
            <div
              className="flex-1 bg-red-500/50 rounded-t-xs transition-all duration-150"
              style={{ height: `${signal.rHigh * 0.7}%` }}
            />
            <div
              className="flex-1 bg-red-500/70 rounded-t-xs transition-all duration-150"
              style={{ height: `${signal.rMid * 0.9}%` }}
            />
            <div
              className="flex-1 bg-green-500/50 rounded-t-xs transition-all duration-150"
              style={{ height: `${signal.gHigh * 0.7}%` }}
            />
            <div
              className="flex-1 bg-green-500/70 rounded-t-xs transition-all duration-150"
              style={{ height: `${signal.gMid * 0.9}%` }}
            />
            <div
              className="flex-1 bg-blue-500/50 rounded-t-xs transition-all duration-150"
              style={{ height: `${signal.bHigh * 0.7}%` }}
            />
            <div
              className="flex-1 bg-blue-500/70 rounded-t-xs transition-all duration-150"
              style={{ height: `${signal.bMid * 0.9}%` }}
            />
          </div>
        )}
      </div>
    </div>
  );
}
