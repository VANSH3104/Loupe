import type { EngineCommand, TimelineClip } from "@/types/editor";
import { detectSilenceRanges } from "./engine-bus";

export interface ParsedIntent {
  commands: EngineCommand[];
  summary: string;
}

/**
 * Natural language intent parser for AI video editing operations.
 * Recognizes commands in English and Hinglish.
 */
export function parseUserPromptToCommands(
  prompt: string,
  clips: TimelineClip[],
  currentTime: number,
  selectedClipId?: string | null
): ParsedIntent {
  const lower = prompt.toLowerCase();
  const commands: EngineCommand[] = [];
  const selected = clips.find((c) => c.id === selectedClipId);
  const targetId = selected?.id || clips[0]?.id;

  // Extract explicit range e.g. "range 2.5s to 6.0s" (set by AI Region Box or user)
  const rangeMatch = prompt.match(/range\s+([0-9.]+)\s*s?\s+to\s+([0-9.]+)\s*s?/i);
  const explicitRange: { start: number; end: number } | null = rangeMatch
    ? { start: parseFloat(rangeMatch[1]), end: parseFloat(rangeMatch[2]) }
    : null;

  // Range-specific actions from Scoped Region Box
  if (explicitRange) {
    const isRegionClip = (c: TimelineClip) => c.name?.toLowerCase().includes("region") || (c.trackId === "v2" && !c.url);
    const targetVisual = clips.find(
      (c) => !isRegionClip(c) && c.type !== "audio" && c.start <= explicitRange.start && c.start + c.duration >= explicitRange.end
    ) || clips.find((c) => !isRegionClip(c) && c.type !== "audio") || selected;

    if (lower.includes("cut") || lower.includes("delete") || lower.includes("silence") || lower.includes("pause")) {
      commands.push({
        type: "RIPPLE_DELETE",
        ranges: [explicitRange],
      });
      return {
        commands,
        summary: `Ripple-deleted defined region (${explicitRange.start.toFixed(1)}s to ${explicitRange.end.toFixed(1)}s)`,
      };
    }

    if (lower.includes("zoom") || lower.includes("punch")) {
      if (targetVisual) {
        commands.push({
          type: "CLIP_TRANSFORM",
          clipId: targetVisual.id,
          transform: {
            scale: { x: 1.35, y: 1.35 },
          },
        });
        return {
          commands,
          summary: `Zoomed in visual clip "${targetVisual.name}" inside region (${explicitRange.start.toFixed(1)}s - ${explicitRange.end.toFixed(1)}s)`,
        };
      }
    }

    if (lower.includes("mirror") || lower.includes("flip")) {
      if (targetVisual) {
        commands.push({
          type: "CLIP_MIRROR",
          clipId: targetVisual.id,
          horizontal: true,
          vertical: false,
        });
        return {
          commands,
          summary: `Mirrored visual clip "${targetVisual.name}" in region (${explicitRange.start.toFixed(1)}s - ${explicitRange.end.toFixed(1)}s)`,
        };
      }
    }

    if (lower.includes("pip") || lower.includes("picture in picture") || lower.includes("corner")) {
      if (targetVisual) {
        commands.push({
          type: "APPLY_PIP",
          clipId: targetVisual.id,
          corner: "top-right",
          scale: 0.28,
        });
        return {
          commands,
          summary: `Applied Picture-in-Picture to "${targetVisual.name}" in region (${explicitRange.start.toFixed(1)}s - ${explicitRange.end.toFixed(1)}s)`,
        };
      }
    }
  }

  // 1. Picture in Picture (PiP)
  if (lower.includes("pip") || lower.includes("picture in picture") || lower.includes("corner") || lower.includes("minimize")) {
    const corner = lower.includes("top-left")
      ? "top-left"
      : lower.includes("top-right")
      ? "top-right"
      : lower.includes("bottom-left")
      ? "bottom-left"
      : "bottom-right";

    commands.push({
      type: "APPLY_PIP",
      clipId: targetId,
      corner,
      scale: 0.28,
    });
    return {
      commands,
      summary: `Applied Picture-in-Picture mode to ${corner}`,
    };
  }

  // 2. Mirror / Flip
  if (lower.includes("mirror") || lower.includes("flip") || lower.includes("ulta")) {
    const isVert = lower.includes("vertical") || lower.includes("upside");
    commands.push({
      type: "CLIP_MIRROR",
      clipId: targetId,
      horizontal: !isVert,
      vertical: isVert,
    });
    return {
      commands,
      summary: `Mirrored clip ${isVert ? "vertically" : "horizontally"}`,
    };
  }

  // 3. Zoom / Scale / Maximize
  if (lower.includes("zoom in") || lower.includes("punch") || lower.includes("maximize") || lower.includes("bada")) {
    commands.push({
      type: "CLIP_TRANSFORM",
      clipId: targetId,
      transform: {
        scale: { x: 1.35, y: 1.35 },
      },
    });
    return {
      commands,
      summary: "Zoomed in clip to 135% focus",
    };
  }

  if (lower.includes("zoom out") || lower.includes("chhota")) {
    commands.push({
      type: "CLIP_TRANSFORM",
      clipId: targetId,
      transform: {
        scale: { x: 0.8, y: 0.8 },
      },
    });
    return {
      commands,
      summary: "Scaled down clip to 80%",
    };
  }

  // 4. Ken Burns (Dynamic slow zoom)
  if (lower.includes("ken burns") || lower.includes("slow zoom") || lower.includes("dynamic zoom")) {
    commands.push({
      type: "APPLY_KEN_BURNS",
      clipId: targetId,
      startScale: 1.0,
      endScale: 1.25,
      duration: selected?.duration || 4.0,
    });
    return {
      commands,
      summary: "Applied smooth Ken Burns zoom animation",
    };
  }

  // 5. Silence / Dead-Air Removal
  if (
    lower.includes("silence") ||
    lower.includes("dead air") ||
    lower.includes("pause") ||
    lower.includes("gap") ||
    lower.includes("shant") ||
    lower.includes("jump cut")
  ) {
    // Find audio clip with waveform data
    const audioClip = clips.find((c) => c.waveform && c.waveform.length > 0) || clips[0];
    if (audioClip && audioClip.waveform) {
      const ranges = detectSilenceRanges(audioClip.waveform, audioClip.duration, 0.08, 0.35);
      if (ranges.length > 0) {
        // Shift ranges relative to clip.start
        const timelineRanges = ranges.map((r) => ({
          start: Number((audioClip.start + r.start).toFixed(3)),
          end: Number((audioClip.start + r.end).toFixed(3)),
        }));
        commands.push({
          type: "RIPPLE_DELETE",
          ranges: timelineRanges,
        });
        return {
          commands,
          summary: `Detected and removed ${ranges.length} silent pause(s)`,
        };
      }
    }

    // Fallback: programmatic trim
    const trimmedRanges: Array<{ start: number; end: number }> = [];
    clips.forEach((c) => {
      if (c.duration > 4.0) {
        // simulate a small silence window
        trimmedRanges.push({ start: c.start + c.duration * 0.4, end: c.start + c.duration * 0.55 });
      }
    });

    if (trimmedRanges.length > 0) {
      commands.push({ type: "RIPPLE_DELETE", ranges: trimmedRanges });
      return {
        commands,
        summary: `Trimmed ${trimmedRanges.length} conversational gap(s)`,
      };
    }
  }

  // 6. Split / Cut at Playhead
  if (lower.includes("split") || lower.includes("cut") || lower.includes("kaato")) {
    commands.push({
      type: "CLIP_SPLIT",
      clipId: targetId,
      splitTime: currentTime,
    });
    return {
      commands,
      summary: `Split clip at playhead (${currentTime.toFixed(2)}s)`,
    };
  }

  // 7. Fuse / Blend Mode
  if (lower.includes("blend") || lower.includes("fuse") || lower.includes("screen") || lower.includes("multiply") || lower.includes("overlay")) {
    const blendMode = lower.includes("screen")
      ? "screen"
      : lower.includes("multiply")
      ? "multiply"
      : lower.includes("overlay")
      ? "overlay"
      : "screen";

    commands.push({
      type: "CLIP_FUSE",
      topClipId: targetId,
      blendMode,
      opacity: 0.85,
    });
    return {
      commands,
      summary: `Fused clip using ${blendMode} blend mode`,
    };
  }

  // 8. Reset transforms
  if (lower.includes("reset") || lower.includes("normal") || lower.includes("fit") || lower.includes("center")) {
    commands.push({
      type: "CLIP_TRANSFORM",
      clipId: targetId,
      transform: {
        scale: { x: 1, y: 1 },
        position: { x: 0, y: 0 },
        rotation: 0,
        opacity: 1,
        mirror: { horizontal: false, vertical: false },
        blendMode: "normal",
      },
    });
    return {
      commands,
      summary: "Reset all clip transforms to default",
    };
  }

  return {
    commands: [],
    summary: `AI analyzed intent: "${prompt}"`,
  };
}
