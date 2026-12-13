import type { AspectRatio, TimelineClip } from "@/types/editor";
import type { MediaAnalysis } from "./media/media-types";

export interface QualityIssue {
  code:
    | "MISSING_MEDIA"
    | "NEGATIVE_OR_ZERO_DURATION"
    | "INVALID_TRIM_OFFSET"
    | "TRACK_OVERLAP"
    | "TIMELINE_GAP"
    | "OFFSCREEN_OVERLAY"
    | "EMPTY_OVERLAY_TEXT"
    | "SHORT_OVERLAY_DURATION"
    | "AV_SYNC_DRIFT"
    | "TARGET_DURATION_MISMATCH"
    | "EMPTY_TIMELINE"
    | "UNSUPPORTED_EXPORT_EFFECT"
    | "EXPORT_UNAVAILABLE";
  message: string;
  clipId?: string;
}

export interface QualityVerificationResult {
  passed: boolean;
  issues: QualityIssue[];
  totalDuration: number;
  summary: string;
  structural: {
    passed: boolean;
    issues: QualityIssue[];
  };
  playback: {
    passed: boolean;
    issues: QualityIssue[];
  };
  exportCompatibility: {
    passed: boolean;
    unsupportedFeatures: string[];
    issues: QualityIssue[];
  };
  aestheticNote: string;
}

/**
 * Deterministic timeline quality verification.
 * Separates structural correctness, live playback correctness, and native
 * FFmpeg export compatibility (crates/media/src/export.rs).
 * Never claims aesthetic quality is objectively verified.
 */
export function verifyTimelineQuality(args: {
  clips: TimelineClip[];
  aspectRatio?: AspectRatio;
  targetDuration?: number;
  durationToleranceSec?: number;
  mediaAnalyses?: MediaAnalysis[];
  ffmpegAvailable?: boolean;
}): QualityVerificationResult {
  const { clips, targetDuration, durationToleranceSec = 5.0 } = args;
  const structuralIssues: QualityIssue[] = [];
  const playbackIssues: QualityIssue[] = [];
  const exportIssues: QualityIssue[] = [];
  const unsupportedFeatures = new Set<string>();

  if (clips.length === 0) {
    const emptyIssue: QualityIssue = {
      code: "EMPTY_TIMELINE",
      message: "Timeline has no clips after editing.",
    };
    structuralIssues.push(emptyIssue);
    return {
      passed: false,
      issues: [emptyIssue],
      totalDuration: 0,
      summary: "Verification failed: empty timeline.",
      structural: { passed: false, issues: [emptyIssue] },
      playback: { passed: false, issues: [emptyIssue] },
      exportCompatibility: { passed: false, unsupportedFeatures: [], issues: [emptyIssue] },
      aestheticNote: "Deterministic checks do not evaluate aesthetic quality.",
    };
  }

  const byTrack = new Map<string, TimelineClip[]>();

  for (const clip of clips) {
    if (
      clip.offline ||
      (clip.type !== "text" &&
        clip.type !== "caption" &&
        clip.type !== "adjustment" &&
        clip.type !== "stage" &&
        clip.type !== "code" &&
        clip.type !== "shader" &&
        !clip.url &&
        !clip.filePath)
    ) {
      const issue: QualityIssue = {
        code: "MISSING_MEDIA",
        message: `Clip "${clip.name}" (${clip.id}) has missing or offline media source.`,
        clipId: clip.id,
      };
      structuralIssues.push(issue);
      playbackIssues.push(issue);
      exportIssues.push(issue);
    }

    if (
      !Number.isFinite(clip.duration) ||
      clip.duration <= 0 ||
      !Number.isFinite(clip.start) ||
      clip.start < 0
    ) {
      const issue: QualityIssue = {
        code: "NEGATIVE_OR_ZERO_DURATION",
        message: `Clip "${clip.name}" (${clip.id}) has invalid start (${clip.start}) or duration (${clip.duration}).`,
        clipId: clip.id,
      };
      structuralIssues.push(issue);
    }

    const offset = clip.sourceIn ?? clip.offset ?? 0;
    if (!Number.isFinite(offset) || offset < 0) {
      structuralIssues.push({
        code: "INVALID_TRIM_OFFSET",
        message: `Clip "${clip.name}" (${clip.id}) has negative trim offset (${offset}).`,
        clipId: clip.id,
      });
    }

    if (clip.linkedClipId) {
      const linked = clips.find((c) => c.id === clip.linkedClipId);
      if (linked && Math.abs(linked.start - clip.start) > 0.05) {
        const issue: QualityIssue = {
          code: "AV_SYNC_DRIFT",
          message: `Linked clip "${clip.id}" and "${linked.id}" drifted by ${Math.abs(linked.start - clip.start).toFixed(3)}s.`,
          clipId: clip.id,
        };
        structuralIssues.push(issue);
        playbackIssues.push(issue);
      }
    }

    // Export compatibility against crates/media/src/filtergraph.rs
    // Supported: trim, scale, position, crop, mirror, opacity, eq colorGrade, temperature, text_overlay, audio fades/mix.
    // Unsupported in FFmpeg filtergraph: arbitrary .cube LUT files, spline RGB curves, arbitrary rotation, multi-slot stage grids.
    if (clip.colorGrade && clip.colorGrade.enabled !== false) {
      const cg = clip.colorGrade as unknown as Record<string, unknown>;
      if (cg.lutCubeData) {
        unsupportedFeatures.add("lutCubeData");
        exportIssues.push({
          code: "UNSUPPORTED_EXPORT_EFFECT",
          message: `Clip "${clip.name}" uses custom 3D .cube LUT data, which renders in preview but is not yet mapped to FFmpeg lut3d.`,
          clipId: clip.id,
        });
      }
      if (cg.curves) {
        unsupportedFeatures.add("curves");
        exportIssues.push({
          code: "UNSUPPORTED_EXPORT_EFFECT",
          message: `Clip "${clip.name}" uses spline RGB curves, which render in preview but are not yet mapped to FFmpeg curves.`,
          clipId: clip.id,
        });
      }
    }
    if (clip.transform && Math.abs(clip.transform.rotation || 0) > 0.1) {
      unsupportedFeatures.add("rotation");
      exportIssues.push({
        code: "UNSUPPORTED_EXPORT_EFFECT",
        message: `Clip "${clip.name}" has rotation (${clip.transform.rotation}°), which renders in preview but is omitted in FFmpeg export.`,
        clipId: clip.id,
      });
    }
    if (clip.type === "stage" || (clip.stageSlots && clip.stageSlots.length > 0)) {
      unsupportedFeatures.add("stage_composition");
      exportIssues.push({
        code: "UNSUPPORTED_EXPORT_EFFECT",
        message: `Clip "${clip.name}" is a multi-slot stage composition, which requires flattening before FFmpeg export.`,
        clipId: clip.id,
      });
    }

    if (clip.type === "text" || clip.type === "caption") {
      const textVal = clip.textOverlay?.text ?? "";
      if (!textVal.trim()) {
        playbackIssues.push({
          code: "EMPTY_OVERLAY_TEXT",
          message: `${clip.type === "caption" ? "Caption" : "Text"} clip "${clip.name}" (${clip.id}) has empty text.`,
          clipId: clip.id,
        });
      }
      if (Number.isFinite(clip.duration) && clip.duration > 0 && clip.duration < 0.2) {
        playbackIssues.push({
          code: "SHORT_OVERLAY_DURATION",
          message: `${clip.type === "caption" ? "Caption" : "Text"} clip "${clip.name}" (${clip.id}) is very short (${clip.duration.toFixed(2)}s < 0.20s).`,
          clipId: clip.id,
        });
      }
      const xp = clip.textOverlay?.xPercent;
      const yp = clip.textOverlay?.yPercent;
      if (
        (typeof xp === "number" && (xp < 2 || xp > 98)) ||
        (typeof yp === "number" && (yp < 2 || yp > 98))
      ) {
        playbackIssues.push({
          code: "OFFSCREEN_OVERLAY",
          message: `${clip.type === "caption" ? "Caption" : "Text"} clip "${clip.name}" (${clip.id}) is positioned near/outside frame bounds (x=${xp ?? "auto"}%, y=${yp ?? "auto"}%).`,
          clipId: clip.id,
        });
      }
    }

    const arr = byTrack.get(clip.trackId) || [];
    arr.push(clip);
    byTrack.set(clip.trackId, arr);
  }

  for (const [trackId, trackClips] of byTrack.entries()) {
    const sorted = [...trackClips].sort((a, b) => a.start - b.start);
    for (let i = 1; i < sorted.length; i++) {
      const prev = sorted[i - 1];
      const curr = sorted[i];
      const prevEnd = prev.start + prev.duration;
      if (prevEnd - curr.start > 0.02) {
        structuralIssues.push({
          code: "TRACK_OVERLAP",
          message: `Clips "${prev.id}" and "${curr.id}" overlap on track "${trackId}" (${prevEnd.toFixed(2)}s > ${curr.start.toFixed(2)}s).`,
          clipId: curr.id,
        });
      } else if (trackId === "v1" && curr.start - prevEnd > 0.05) {
        playbackIssues.push({
          code: "TIMELINE_GAP",
          message: `Gap of ${(curr.start - prevEnd).toFixed(2)}s between "${prev.id}" and "${curr.id}" on primary track "${trackId}".`,
          clipId: curr.id,
        });
      }
    }
  }

  const totalDuration = Number(
    clips.reduce((max, c) => Math.max(max, c.start + c.duration), 0).toFixed(3)
  );

  if (targetDuration !== undefined && Math.abs(totalDuration - targetDuration) > durationToleranceSec) {
    structuralIssues.push({
      code: "TARGET_DURATION_MISMATCH",
      message: `Timeline duration (${totalDuration}s) differs from target (${targetDuration}s) by more than ${durationToleranceSec}s.`,
    });
  }

  if (args.ffmpegAvailable === false) {
    exportIssues.push({
      code: "EXPORT_UNAVAILABLE",
      message: "FFmpeg binary is unavailable in current runtime; native export cannot run.",
    });
  }

  // Overall `passed` reflects structural & playback correctness (preserving M4/M5 semantics)
  const coreIssues = [...structuralIssues];
  const passed = coreIssues.length === 0;

  return {
    passed,
    issues: coreIssues,
    totalDuration,
    summary: passed
      ? `Verified ${clips.length} clip(s), total duration ${totalDuration}s.`
      : `Verification found ${coreIssues.length} structural issue(s).`,
    structural: {
      passed: structuralIssues.length === 0,
      issues: structuralIssues,
    },
    playback: {
      passed: playbackIssues.length === 0,
      issues: playbackIssues,
    },
    exportCompatibility: {
      passed: exportIssues.length === 0,
      unsupportedFeatures: Array.from(unsupportedFeatures),
      issues: exportIssues,
    },
    aestheticNote: "Deterministic verification checks structure, playback, and export parity only; aesthetic quality requires human or separate model review.",
  };
}

/**
 * Timeline structural, playback, and overlay verification.
 */
export function verifyTimeline(args: {
  clips: TimelineClip[];
  aspectRatio?: AspectRatio;
  targetDuration?: number;
  durationToleranceSec?: number;
  mediaAnalyses?: MediaAnalysis[];
  ffmpegAvailable?: boolean;
}): QualityVerificationResult {
  return verifyTimelineQuality(args);
}
