import type { AspectRatio, TimelineClip } from "@/types/editor";
import type { MediaAnalysis } from "./media/media-types";

export interface QualityIssue {
  code:
    | "MISSING_MEDIA"
    | "NEGATIVE_OR_ZERO_DURATION"
    | "INVALID_TRIM_OFFSET"
    | "TRACK_OVERLAP"
    | "AV_SYNC_DRIFT"
    | "TARGET_DURATION_MISMATCH"
    | "EMPTY_TIMELINE";
  message: string;
  clipId?: string;
}

export interface QualityVerificationResult {
  passed: boolean;
  issues: QualityIssue[];
  totalDuration: number;
  summary: string;
}

/**
 * Deterministic timeline quality verification.
 * Checks structural and temporal invariants without claiming aesthetic quality.
 */
export function verifyTimelineQuality(args: {
  clips: TimelineClip[];
  aspectRatio?: AspectRatio;
  targetDuration?: number;
  durationToleranceSec?: number;
  mediaAnalyses?: MediaAnalysis[];
}): QualityVerificationResult {
  const { clips, targetDuration, durationToleranceSec = 5.0 } = args;
  const issues: QualityIssue[] = [];

  if (clips.length === 0) {
    issues.push({
      code: "EMPTY_TIMELINE",
      message: "Timeline has no clips after editing.",
    });
    return {
      passed: false,
      issues,
      totalDuration: 0,
      summary: "Verification failed: empty timeline.",
    };
  }

  // Group clips by trackId to check same-track overlaps
  const byTrack = new Map<string, TimelineClip[]>();

  for (const clip of clips) {
    if (clip.offline || (clip.type !== "text" && clip.type !== "adjustment" && clip.type !== "stage" && !clip.url && !clip.filePath)) {
      issues.push({
        code: "MISSING_MEDIA",
        message: `Clip "${clip.name}" (${clip.id}) has missing or offline media source.`,
        clipId: clip.id,
      });
    }

    if (!Number.isFinite(clip.duration) || clip.duration <= 0 || !Number.isFinite(clip.start) || clip.start < 0) {
      issues.push({
        code: "NEGATIVE_OR_ZERO_DURATION",
        message: `Clip "${clip.name}" (${clip.id}) has invalid start (${clip.start}) or duration (${clip.duration}).`,
        clipId: clip.id,
      });
    }

    const offset = clip.sourceIn ?? clip.offset ?? 0;
    if (!Number.isFinite(offset) || offset < 0) {
      issues.push({
        code: "INVALID_TRIM_OFFSET",
        message: `Clip "${clip.name}" (${clip.id}) has negative trim offset (${offset}).`,
        clipId: clip.id,
      });
    }

    if (clip.linkedClipId) {
      const linked = clips.find((c) => c.id === clip.linkedClipId);
      if (linked && Math.abs(linked.start - clip.start) > 0.05) {
        issues.push({
          code: "AV_SYNC_DRIFT",
          message: `Linked clip "${clip.id}" and "${linked.id}" drifted by ${Math.abs(linked.start - clip.start).toFixed(3)}s.`,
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
        issues.push({
          code: "TRACK_OVERLAP",
          message: `Clips "${prev.id}" and "${curr.id}" overlap on track "${trackId}" (${prevEnd.toFixed(2)}s > ${curr.start.toFixed(2)}s).`,
          clipId: curr.id,
        });
      }
    }
  }

  const totalDuration = Number(
    clips.reduce((max, c) => Math.max(max, c.start + c.duration), 0).toFixed(3)
  );

  if (targetDuration !== undefined && Math.abs(totalDuration - targetDuration) > durationToleranceSec) {
    issues.push({
      code: "TARGET_DURATION_MISMATCH",
      message: `Timeline duration (${totalDuration}s) differs from target (${targetDuration}s) by more than ${durationToleranceSec}s.`,
    });
  }

  return {
    passed: issues.length === 0,
    issues,
    totalDuration,
    summary:
      issues.length === 0
        ? `Verified ${clips.length} clip(s), total duration ${totalDuration}s.`
        : `Verification found ${issues.length} issue(s).`,
  };
}
