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
    canvas.width = Math.max(10, width * dpr);
    canvas.height = Math.max(10, height * dpr);
    ctx.scale(dpr, dpr);

    ctx.clearRect(0, 0, width, height);

    if (!peaks || peaks.length === 0) {
      // Clean fallback: subtle repeating procedural peaks
      const barWidth = 2;
      const barGap = 2;
      const totalBars = Math.floor(width / (barWidth + barGap));
      const midY = height / 2;

      ctx.fillStyle = `${barColor}55`;
      for (let i = 0; i < totalBars; i++) {
        const x = i * (barWidth + barGap);
        // Pseudo-random but deterministic height based on index
        const h = Math.max(3, (Math.sin(i * 0.4) * 0.4 + 0.5) * (height * 0.7));
        ctx.fillRect(x, midY - h / 2, barWidth, h);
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

    const barWidth = 2;
    const barGap = 1.5;
    const step = barWidth + barGap;
    const totalBars = Math.floor(width / step);
    const midY = height / 2;

    ctx.fillStyle = barColor;

    for (let i = 0; i < totalBars; i++) {
      const peakIdx = Math.floor((i / totalBars) * visiblePeaks.length);
      const amp = visiblePeaks[peakIdx] || 0.05;
      const barHeight = Math.max(2, amp * (height * 0.85));

      const x = i * step;
      const y = midY - barHeight / 2;

      // Draw rounded rect bar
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
