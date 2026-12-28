import React, { memo, useEffect, useRef, useState } from "react";
import { getAudioWaveform } from "@/lib/media-engine";
import type { TimelineClip } from "@/types/editor";

interface AudioWaveformCanvasProps {
  clip: TimelineClip;
  width: number;
  height: number;
  barColor?: string;
}

export const AudioWaveformCanvas: React.FC<AudioWaveformCanvasProps> = memo(function AudioWaveformCanvas({
  clip,
  width,
  height,
  barColor = "#34d399",
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [peaks, setPeaks] = useState<number[] | null>(clip.waveform || null);

  useEffect(() => {
    if (clip.waveform && clip.waveform.length > 0) {
      setPeaks(clip.waveform);
      return;
    }

    if (!clip.filePath) {
      return;
    }

    let isMounted = true;
    getAudioWaveform(clip.filePath, 50).then((data) => {
      if (isMounted && data && data.length > 0) {
        setPeaks(data);
      }
    });

    return () => {
      isMounted = false;
    };
  }, [clip.filePath, clip.waveform]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const maxBackingWidth = 8192;
    const backingW = Math.min(maxBackingWidth, Math.max(10, Math.round(width * dpr)));
    const scaleX = backingW / Math.max(1, width);
    canvas.width = backingW;
    canvas.height = Math.max(10, Math.round(height * dpr));
    ctx.setTransform(scaleX, 0, 0, dpr, 0, 0);

    ctx.clearRect(0, 0, width, height);

    if (!peaks || peaks.length === 0) {
      // Clean fallback: organic multi-harmonic waveform envelope
      const barWidth = 2;
      const barGap = 1.5;
      const baseStep = barWidth + barGap;
      const totalBars = Math.min(3500, Math.max(1, Math.floor(width / baseStep)));
      const step = width / totalBars;
      const midY = height / 2;

      ctx.fillStyle = `${barColor}99`;
      for (let i = 0; i < totalBars; i++) {
        const x = i * step;
        const env =
          0.32 +
          0.28 * Math.abs(Math.sin(i * 0.27)) +
          0.22 * Math.abs(Math.cos(i * 0.63)) +
          0.14 * Math.abs(Math.sin(i * 1.17));
        const h = Math.max(3, env * (height * 0.78));
        ctx.beginPath();
        ctx.roundRect(x, midY - h / 2, barWidth, h, 1);
        ctx.fill();
      }
      return;
    }

    // Map peaks to sourceIn and sourceOut if trimmed
    const sourceIn = clip.sourceIn || clip.offset || 0;
    const duration = clip.duration;
    const pps = 50; // points per second

    const startIndex = Math.max(0, Math.floor(sourceIn * pps));
    const count = Math.max(1, Math.floor(duration * pps));
    const endIndex = Math.min(peaks.length, startIndex + count);
    const visiblePeaks = peaks.slice(startIndex, endIndex);

    if (visiblePeaks.length === 0) return;

    // Normalize against visible max peak with a safe floor so speech dynamics read clearly
    let maxPeak = 0.08;
    for (let i = 0; i < visiblePeaks.length; i++) {
      if (visiblePeaks[i] > maxPeak) maxPeak = visiblePeaks[i];
    }

    const barWidth = 2;
    const barGap = 1.5;
    const baseStep = barWidth + barGap;
    const totalBars = Math.min(3500, Math.max(1, Math.floor(width / baseStep)));
    const step = width / totalBars;
    const midY = height / 2;

    // Subtle center baseline
    ctx.fillStyle = "rgba(255,255,255,0.08)";
    ctx.fillRect(0, midY - 0.5, width, 1);

    ctx.fillStyle = barColor;

    for (let i = 0; i < totalBars; i++) {
      const sliceStart = Math.floor((i / totalBars) * visiblePeaks.length);
      const sliceEnd = Math.max(
        sliceStart + 1,
        Math.floor(((i + 1) / totalBars) * visiblePeaks.length)
      );
      let peakVal = 0;
      for (let j = sliceStart; j < sliceEnd && j < visiblePeaks.length; j++) {
        if (visiblePeaks[j] > peakVal) peakVal = visiblePeaks[j];
      }
      const norm = Math.min(1, peakVal / maxPeak);
      const shaped = Math.pow(norm, 0.72);
      const barHeight = Math.max(3, shaped * (height * 0.84));

      const x = i * step;
      const y = midY - barHeight / 2;

      ctx.beginPath();
      ctx.roundRect(x, y, barWidth, barHeight, 1);
      ctx.fill();
    }
  }, [peaks, width, height, barColor, clip.sourceIn, clip.offset, clip.duration]);

  return (
    <canvas
      ref={canvasRef}
      style={{ width: `${width}px`, height: `${height}px` }}
      className="absolute inset-0 pointer-events-none"
    />
  );
});
