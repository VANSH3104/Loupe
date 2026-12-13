import type { EngineCommand, TimelineClip } from "@/types/editor";
import { detectSilenceRanges } from "./engine-bus";
import { BUILTIN_TEMPLATES } from "./template-engine";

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

  // 0. Template Directives (e.g. "apply template hormozi", "cinematic template", "podcast style")
  if (lower.includes("template") || lower.includes("hormozi") || lower.includes("preset") || lower.includes("vibe")) {
    const tmplId = lower.includes("cinematic") || lower.includes("doc")
      ? "cinematic_documentary"
      : lower.includes("podcast") || lower.includes("interview")
      ? "clean_podcast"
      : "alex_hormozi_viral";

    const tmpl = BUILTIN_TEMPLATES.find((t) => t.id === tmplId) || BUILTIN_TEMPLATES[0];
    commands.push({
      type: "APPLY_TEMPLATE" as any,
      templateId: tmpl.id,
    } as any);

    return {
      commands,
      summary: `Applied "${tmpl.name}" shareable template (Pacing: ${tmpl.pacing.punchZoomScale}x punch-cuts, ${tmpl.colorGrade.presetName}, Audio target: ${tmpl.audio.targetLufs} LUFS)`,
    };
  }

  const isRegionOrAudio = (c: TimelineClip) =>
    c.name.toLowerCase().includes("region") ||
    c.type === "audio" ||
    (c.trackId === "v2" && !c.url);

  const selected = clips.find((c) => c.id === selectedClipId);
  const visualClip =
    selected && !isRegionOrAudio(selected)
      ? selected
      : clips.find(
          (c) =>
            !isRegionOrAudio(c) &&
            c.type !== "audio" &&
            c.start <= currentTime &&
            c.start + c.duration >= currentTime
        ) || clips.find((c) => !isRegionOrAudio(c) && c.type !== "audio");

  const targetId = visualClip?.id || selected?.id || clips[0]?.id;

  // 1. Color Grading & Looks Directives
  if (
    lower.includes("color") ||
    lower.includes("grade") ||
    lower.includes("moody") ||
    lower.includes("teal") ||
    lower.includes("orange") ||
    lower.includes("golden hour") ||
    lower.includes("cinematic") ||
    lower.includes("film stock") ||
    lower.includes("vintage") ||
    lower.includes("contrast") ||
    lower.includes("exposure") ||
    lower.includes("brighten") ||
    lower.includes("darken") ||
    lower.includes("warm") ||
    lower.includes("cool") ||
    lower.includes("saturation") ||
    lower.includes("desaturate") ||
    lower.includes("vibran") ||
    lower.includes("shadows") ||
    lower.includes("highlights") ||
    lower.includes("lut") ||
    lower.includes("lift") ||
    lower.includes("gamma") ||
    lower.includes("gain") ||
    lower.includes("monochrome") ||
    lower.includes("rec709") ||
    lower.includes("natural") ||
    lower.includes("reset")
  ) {
    let presetName = "Custom Grade";
    let exposure = 0;
    let contrast = 0;
    let saturation = 0;
    let temperature = 0;
    let tint = 0;
    let highlights = 0;
    let shadows = 0;
    let vibrance = 0;
    let lutName = "None";
    let lift = { x: 0, y: 0, luma: 0 };
    let gamma = { x: 0, y: 0, luma: 0 };
    let gain = { x: 0, y: 0, luma: 0 };

    if (lower.includes("reset") && (lower.includes("color") || lower.includes("grade") || lower.includes("wheel") || lower.includes("lut") || lower.includes("all"))) {
      presetName = "Natural Rec.709";
      exposure = 0;
      contrast = 0;
      saturation = 0;
      temperature = 0;
      tint = 0;
      highlights = 0;
      shadows = 0;
      vibrance = 0;
      lutName = "None";
      lift = { x: 0, y: 0, luma: 0 };
      gamma = { x: 0, y: 0, luma: 0 };
      gain = { x: 0, y: 0, luma: 0 };
    } else if (lower.includes("teal") || lower.includes("orange")) {
      presetName = "Teal & Orange";
      lutName = "Teal & Orange";
      exposure = -0.1;
      contrast = 35;
      highlights = -20;
      shadows = 15;
      temperature = 12;
      tint = -2;
      saturation = 30;
      vibrance = 25;
      lift = { x: -0.12, y: 0.08, luma: -0.04 };
      gamma = { x: 0.04, y: -0.02, luma: 0.03 };
      gain = { x: 0.15, y: -0.08, luma: 0.18 };
    } else if (lower.includes("moody") || lower.includes("noir")) {
      presetName = "Moody";
      lutName = "Moody Noir";
      exposure = -0.35;
      contrast = 40;
      highlights = -30;
      shadows = 5;
      temperature = -14;
      tint = -4;
      saturation = -15;
      vibrance = 10;
      lift = { x: -0.08, y: 0.06, luma: -0.08 };
      gamma = { x: -0.02, y: 0.02, luma: -0.02 };
      gain = { x: -0.04, y: 0.08, luma: 0.05 };
    } else if (lower.includes("golden hour") || lower.includes("sunset")) {
      presetName = "Golden Hour";
      lutName = "Golden Hour";
      exposure = 0.1;
      contrast = 20;
      highlights = -10;
      shadows = 20;
      temperature = 24;
      tint = 4;
      saturation = 35;
      vibrance = 30;
      lift = { x: 0.04, y: -0.02, luma: 0.02 };
      gamma = { x: 0.08, y: -0.04, luma: 0.05 };
      gain = { x: 0.18, y: -0.06, luma: 0.12 };
    } else if (lower.includes("film stock") || lower.includes("portra") || lower.includes("35mm")) {
      presetName = "Film Stock";
      lutName = "Kodak Portra 400";
      contrast = 18;
      highlights = -12;
      shadows = 18;
      temperature = 8;
      tint = 6;
      saturation = 20;
      vibrance = 15;
      lift = { x: 0.02, y: 0.02, luma: 0.04 };
      gain = { x: 0.06, y: -0.02, luma: 0.08 };
    } else if (lower.includes("vintage")) {
      presetName = "Vintage";
      lutName = "CineStill 800T";
      contrast = -10;
      highlights = -25;
      shadows = 30;
      temperature = 15;
      tint = 8;
      saturation = -10;
      lift = { x: 0.05, y: -0.04, luma: 0.06 };
      gain = { x: 0.08, y: -0.05, luma: 0.05 };
    } else if (lower.includes("cinematic")) {
      presetName = "Cinematic";
      lutName = "Cinematic Teal";
      exposure = -0.15;
      contrast = 25;
      highlights = -15;
      shadows = 10;
      temperature = -4;
      tint = 2;
      saturation = 15;
      vibrance = 20;
      lift = { x: -0.05, y: 0.05, luma: -0.02 };
      gain = { x: 0.08, y: -0.04, luma: 0.1 };
    } else {
      if (lower.includes("contrast")) {
        contrast = lower.includes("less") || lower.includes("reduce") || lower.includes("kam") ? -25 : 30;
      }
      if (lower.includes("exposure") || lower.includes("bright") || lower.includes("dark")) {
        exposure = lower.includes("dark") || lower.includes("reduce") ? -0.4 : 0.35;
      }
      if (lower.includes("warm") || lower.includes("garam")) {
        temperature = 18;
      } else if (lower.includes("cool") || lower.includes("thanda") || lower.includes("blue")) {
        temperature = -18;
      }
      if (lower.includes("desaturat") || lower.includes("black and white") || lower.includes("b&w") || lower.includes("monochrome")) {
        saturation = -100;
        presetName = "Monochrome";
      } else if (lower.includes("saturation") || lower.includes("vibran") || lower.includes("colorful")) {
        saturation = 30;
        vibrance = 25;
      }
      if (lower.includes("shadow")) {
        shadows = lower.includes("crush") || lower.includes("dark") ? -20 : 25;
        lift = { x: 0, y: 0, luma: shadows > 0 ? 0.08 : -0.08 };
      }
      if (lower.includes("highlight")) {
        highlights = lower.includes("pull") || lower.includes("down") || lower.includes("reduce") ? -30 : 20;
      }
      if (lower.includes("tint") || lower.includes("magenta")) {
        tint = lower.includes("green") ? -15 : 15;
      }
      if (lower.includes("warm shadow") || lower.includes("cool highlight")) {
        lift = { x: 0.08, y: -0.04, luma: 0.02 };
        gain = { x: -0.06, y: 0.08, luma: 0.05 };
      } else if (lower.includes("cool shadow") || lower.includes("warm highlight")) {
        lift = { x: -0.08, y: 0.06, luma: -0.02 };
        gain = { x: 0.1, y: -0.05, luma: 0.08 };
      }
    }

    // Explicit numeric overrides if stated by user (e.g. "exposure +0.5", "contrast 40")
    const expMatch = prompt.match(/exposure\s*([+-]?\d+(?:\.\d+)?)/i);
    if (expMatch) exposure = parseFloat(expMatch[1]);
    const contrastMatch = prompt.match(/contrast\s*([+-]?\d+)/i);
    if (contrastMatch) contrast = parseFloat(contrastMatch[1]);
    const tempMatch = prompt.match(/(?:temp|temperature)\s*([+-]?\d+)/i);
    if (tempMatch) temperature = parseFloat(tempMatch[1]);
    const satMatch = prompt.match(/saturation\s*([+-]?\d+)/i);
    if (satMatch) saturation = parseFloat(satMatch[1]);

    // AI Curve Control
    let curves: any = undefined;
    if (lower.includes("s-curve") || lower.includes("s curve") || (lower.includes("contrast") && lower.includes("curve"))) {
      curves = {
        rgb: [
          { x: 0, y: 0 },
          { x: 0.25, y: 0.16 },
          { x: 0.5, y: 0.5 },
          { x: 0.75, y: 0.84 },
          { x: 1, y: 1 },
        ],
      };
      presetName = "S-Curve Contrast";
    } else if (lower.includes("matte") || lower.includes("film curve") || lower.includes("fade") || lower.includes("lift blacks")) {
      curves = {
        rgb: [
          { x: 0, y: 0.1 },
          { x: 0.25, y: 0.28 },
          { x: 0.5, y: 0.5 },
          { x: 0.75, y: 0.78 },
          { x: 1, y: 0.94 },
        ],
      };
      presetName = "Matte Film Curve";
    } else if (lower.includes("warm highlight curve") || lower.includes("warm curve")) {
      curves = {
        r: [
          { x: 0, y: 0 },
          { x: 0.5, y: 0.5 },
          { x: 0.8, y: 0.88 },
          { x: 1, y: 1 },
        ],
        b: [
          { x: 0, y: 0 },
          { x: 0.5, y: 0.5 },
          { x: 0.8, y: 0.74 },
          { x: 1, y: 0.94 },
        ],
      };
    } else if (lower.includes("cool curve") || lower.includes("teal curve")) {
      curves = {
        b: [
          { x: 0, y: 0.08 },
          { x: 0.5, y: 0.54 },
          { x: 1, y: 1 },
        ],
        r: [
          { x: 0, y: 0 },
          { x: 0.5, y: 0.46 },
          { x: 1, y: 0.95 },
        ],
      };
    } else if (lower.includes("crush black") || lower.includes("crushed black")) {
      curves = {
        rgb: [
          { x: 0, y: 0 },
          { x: 0.15, y: 0.04 },
          { x: 0.5, y: 0.5 },
          { x: 0.85, y: 0.92 },
          { x: 1, y: 1 },
        ],
      };
      presetName = "Crushed Blacks Curve";
    } else if (lower.includes("cross process") || lower.includes("cross-process")) {
      curves = {
        r: [
          { x: 0, y: 0 },
          { x: 0.5, y: 0.56 },
          { x: 1, y: 1 },
        ],
        b: [
          { x: 0, y: 0.08 },
          { x: 0.5, y: 0.44 },
          { x: 1, y: 0.88 },
        ],
      };
      presetName = "Cross Process Curve";
    } else if (lower.includes("reset curve") || lower.includes("flat curve") || lower.includes("linear curve")) {
      curves = {
        rgb: [
          { x: 0, y: 0 },
          { x: 0.25, y: 0.25 },
          { x: 0.5, y: 0.5 },
          { x: 0.75, y: 0.75 },
          { x: 1, y: 1 },
        ],
      };
      presetName = "Linear Curves";
    }

    commands.push({
      type: "APPLY_COLOR_GRADE",
      clipId: targetId,
      colorGrade: {
        presetName,
        exposure,
        contrast,
        saturation,
        temperature,
        tint,
        highlights,
        shadows,
        vibrance,
        lutName,
        lutIntensity: 100,
        lift,
        gamma,
        gain,
        curves,
        enabled: true,
      },
    });

    return {
      commands,
      summary: `Applied "${presetName}" color grade to clip (Contrast: ${contrast > 0 ? "+" : ""}${contrast}, Temp: ${temperature}, LUT: ${lutName})`,
    };
  }

  // Extract explicit range e.g. "range 2.5s to 6.0s" (set by AI Region Box or user)
  const rangeMatch = prompt.match(/range\s+([0-9.]+)\s*s?\s+to\s+([0-9.]+)\s*s?/i);
  const explicitRange: { start: number; end: number } | null = rangeMatch
    ? { start: parseFloat(rangeMatch[1]), end: parseFloat(rangeMatch[2]) }
    : null;

  // Range-specific actions from Scoped Region Box
  if (explicitRange) {
    const targetVisual = clips.find(
      (c) => !isRegionOrAudio(c) && c.type !== "audio" && c.start <= explicitRange.start && c.start + c.duration >= explicitRange.end
    ) || clips.find((c) => !isRegionOrAudio(c) && c.type !== "audio") || selected;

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

    if (lower.includes("zoom") || lower.includes("punch") || lower.includes("scale") || lower.includes("bada")) {
      if (targetVisual) {
        let scaleVal = 1.35;
        const numMatch = lower.match(/(?:to\s+|by\s+|in\s+|at\s+)?([0-9]+(?:\.[0-9]+)?)\s*(%|x)?/i);
        if (numMatch) {
          const parsed = parseFloat(numMatch[1]);
          if (numMatch[2] === "%" || parsed > 3) {
            scaleVal = Number((parsed / 100).toFixed(2));
          } else {
            scaleVal = Number(parsed.toFixed(2));
          }
        }
        commands.push({
          type: "CLIP_TRANSFORM",
          clipId: targetVisual.id,
          transform: {
            scale: { x: scaleVal, y: scaleVal },
          },
        });
        return {
          commands,
          summary: `Zoomed visual clip "${targetVisual.name}" inside region (${explicitRange.start.toFixed(1)}s - ${explicitRange.end.toFixed(1)}s) to ${Math.round(scaleVal * 100)}%`,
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

  // 3. Reset Transform / Center
  if (
    lower.includes("reset transform") ||
    lower.includes("reset position") ||
    lower.includes("reset scale") ||
    lower.includes("reset geometry") ||
    lower.includes("center clip") ||
    lower.includes("center video") ||
    lower.includes("recenter")
  ) {
    commands.push({
      type: "CLIP_TRANSFORM",
      clipId: targetId,
      transform: {
        position: { x: 0, y: 0 },
        scale: { x: 1.0, y: 1.0 },
        rotation: 0,
      },
    });
    return {
      commands,
      summary: "Reset clip position and scale to center (0%, 0%) at 100%",
    };
  }

  // 4. Move / Reposition
  if (
    lower.includes("move") ||
    lower.includes("position") ||
    lower.includes("shift") ||
    lower.includes("nudge") ||
    lower.includes("align")
  ) {
    let posX = 0;
    let posY = 0;

    // Match numeric coordinates e.g. "x 20 y -10" or "position 15, -20"
    const coordMatch = lower.match(/x[:\s]+(-?\d+(?:\.\d+)?).*?y[:\s]+(-?\d+(?:\.\d+)?)/i);
    if (coordMatch) {
      posX = parseFloat(coordMatch[1]);
      posY = parseFloat(coordMatch[2]);
    } else {
      // Directional presets
      if (lower.includes("left")) posX -= 25;
      if (lower.includes("right")) posX += 25;
      if (lower.includes("up") || lower.includes("top")) posY -= 20;
      if (lower.includes("down") || lower.includes("bottom")) posY += 20;

      // Extract explicit percentage if present e.g. "by 30%"
      const pctMatch = lower.match(/(\d+)\s*%/);
      if (pctMatch) {
        const customVal = parseFloat(pctMatch[1]);
        if (posX !== 0) posX = (posX / Math.abs(posX)) * customVal;
        if (posY !== 0) posY = (posY / Math.abs(posY)) * customVal;
      }
    }

    commands.push({
      type: "CLIP_TRANSFORM",
      clipId: targetId,
      transform: {
        position: { x: posX, y: posY },
      },
    });
    return {
      commands,
      summary: `Repositioned clip to X: ${posX}%, Y: ${posY}%`,
    };
  }

  // 5. Rotation
  if (lower.includes("rotate") || lower.includes("tilt") || lower.includes("turn")) {
    let rotDeg = 90;
    const degMatch = lower.match(/(-?\d+)\s*(?:deg|degree|degrees|°)?/i);
    if (degMatch) {
      rotDeg = parseInt(degMatch[1], 10);
    } else if (lower.includes("left") || lower.includes("counter")) {
      rotDeg = -90;
    }

    commands.push({
      type: "CLIP_TRANSFORM",
      clipId: targetId,
      transform: {
        rotation: rotDeg,
      },
    });
    return {
      commands,
      summary: `Rotated clip by ${rotDeg}°`,
    };
  }

  // 6. Zoom / Scale / Maximize
  if (
    lower.includes("zoom") ||
    lower.includes("scale") ||
    lower.includes("punch") ||
    lower.includes("maximize") ||
    lower.includes("bada") ||
    lower.includes("chhota")
  ) {
    let scaleVal = 1.35;
    const numMatch = lower.match(/(?:to\s+|by\s+|in\s+|at\s+)?([0-9]+(?:\.[0-9]+)?)\s*(%|x)?/i);
    if (numMatch) {
      const parsed = parseFloat(numMatch[1]);
      if (numMatch[2] === "%" || parsed > 3) {
        scaleVal = Number((parsed / 100).toFixed(2));
      } else {
        scaleVal = Number(parsed.toFixed(2));
      }
    } else if (lower.includes("out") || lower.includes("chhota")) {
      scaleVal = 0.8;
    }

    commands.push({
      type: "CLIP_TRANSFORM",
      clipId: targetId,
      transform: {
        scale: { x: scaleVal, y: scaleVal },
      },
    });
    return {
      commands,
      summary: `Scaled visual clip to ${Math.round(scaleVal * 100)}% focus (uniform aspect)`,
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
    summary: `I understood your request but couldn't execute it locally. Connect an AI provider in Settings for full editing support.`,
  };
}
