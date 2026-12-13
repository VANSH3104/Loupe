import type { AspectRatio, EngineCommand, TimelineClip } from "@/types/editor";
import { defaultAdapterRegistry } from "./adapters/adapter-registry";

export interface TimelineReviewIssue {
  code: string;
  severity: "error" | "warn" | "info";
  message: string;
  clipId?: string;
  fixCommands?: EngineCommand[];
}

export interface TimelineReviewReport {
  score: number;
  passed: boolean;
  issues: TimelineReviewIssue[];
  suggestedFixes: EngineCommand[];
}

export interface AutoEditPlan {
  aspectRatio: AspectRatio;
  commands: EngineCommand[];
  summary: string;
}

const DEAD_AIR_GAP_THRESHOLD_SEC = 1.5;
const AUTO_EDIT_GAP_THRESHOLD_SEC = 0.35;
const OVERLAP_EPSILON_SEC = 0.001;

const CUT_MOTION_PRESETS = [
  "push-in",
  "dynamic-zoom",
  "pan-right",
  "pull-back",
  "organic-drift",
] as const;

function isVisualClip(clip: TimelineClip): boolean {
  return (
    !clip.disabled &&
    clip.type !== "audio" &&
    clip.type !== "text" &&
    clip.type !== "adjustment"
  );
}

function getClipStart(clip: TimelineClip): number {
  const raw = clip.timelineIn ?? clip.start;
  return Number.isFinite(raw) ? Math.max(0, raw) : 0;
}

function hasColorGrade(clip: TimelineClip): boolean {
  const cg = clip.colorGrade;
  if (!cg || cg.enabled === false) return false;
  return Boolean(
    cg.presetName ||
      cg.lutName ||
      cg.exposure ||
      cg.contrast ||
      cg.saturation ||
      cg.vibrance ||
      cg.temperature ||
      cg.tint ||
      cg.highlights ||
      cg.shadows
  );
}

function hasMotionPolish(clip: TimelineClip): boolean {
  if (clip.motionTransition) return true;
  const kf = clip.transform?.keyframes;
  if (!kf) return false;
  return Boolean(
    (kf.scale && kf.scale.length > 0) ||
      (kf.position && kf.position.length > 0) ||
      (kf.rotation && kf.rotation.length > 0)
  );
}

function findDeadAirGaps(
  visualClips: TimelineClip[],
  thresholdSeconds: number
): Array<{ start: number; end: number }> {
  const valid = visualClips
    .filter((c) => Number.isFinite(c.duration) && c.duration > 0)
    .map((c) => {
      const start = getClipStart(c);
      return { start, end: start + c.duration };
    })
    .sort((a, b) => a.start - b.start);

  if (valid.length < 2) return [];

  // Merge overlapping visual intervals so covered multi-track regions aren't flagged as gaps
  const merged: Array<{ start: number; end: number }> = [valid[0]];
  for (let i = 1; i < valid.length; i++) {
    const prev = merged[merged.length - 1];
    const curr = valid[i];
    if (curr.start <= prev.end + OVERLAP_EPSILON_SEC) {
      prev.end = Math.max(prev.end, curr.end);
    } else {
      merged.push({ ...curr });
    }
  }

  const gaps: Array<{ start: number; end: number }> = [];
  for (let i = 1; i < merged.length; i++) {
    const gapStart = merged[i - 1].end;
    const gapEnd = merged[i].start;
    if (gapEnd - gapStart > thresholdSeconds) {
      gaps.push({
        start: Number(gapStart.toFixed(3)),
        end: Number(gapEnd.toFixed(3)),
      });
    }
  }

  return gaps;
}

/**
 * Audits a timeline for structural errors, pacing dead-air gaps, and unpolished clips,
 * returning a quality score and actionable `EngineCommand` fixes.
 */
export function reviewTimeline(
  clips: TimelineClip[],
  aspectRatio: AspectRatio
): TimelineReviewReport {
  const issues: TimelineReviewIssue[] = [];
  let score = 100;

  // 1. Check for clips with invalid durations (<= 0 or non-finite)
  for (const clip of clips) {
    if (clip.disabled) continue;
    if (!Number.isFinite(clip.duration) || clip.duration <= 0) {
      issues.push({
        code: "INVALID_CLIP_DURATION",
        severity: "error",
        message: `Clip "${clip.name || clip.id}" has an invalid duration (${String(clip.duration)}s).`,
        clipId: clip.id,
      });
      score -= 25;
    }
  }

  // 2. Check for overlapping visual clips on the same track
  const visualByTrack = new Map<string, TimelineClip[]>();
  for (const clip of clips) {
    if (!isVisualClip(clip) || !Number.isFinite(clip.duration) || clip.duration <= 0) {
      continue;
    }
    const list = visualByTrack.get(clip.trackId) ?? [];
    list.push(clip);
    visualByTrack.set(clip.trackId, list);
  }

  for (const [trackId, trackClips] of visualByTrack.entries()) {
    const sorted = [...trackClips].sort((a, b) => getClipStart(a) - getClipStart(b));
    for (let i = 1; i < sorted.length; i++) {
      const prev = sorted[i - 1];
      const curr = sorted[i];
      const prevEnd = getClipStart(prev) + prev.duration;
      const currStart = getClipStart(curr);

      if (prevEnd - currStart > OVERLAP_EPSILON_SEC) {
        const fixCommands: EngineCommand[] = [
          {
            type: "MOVE_CLIP",
            clipId: curr.id,
            newStart: Number(prevEnd.toFixed(3)),
          },
        ];
        issues.push({
          code: "OVERLAPPING_CLIPS",
          severity: "error",
          message: `Clip "${curr.name || curr.id}" overlaps "${prev.name || prev.id}" on track ${trackId} by ${(prevEnd - currStart).toFixed(2)}s.`,
          clipId: curr.id,
          fixCommands,
        });
        score -= 20;
      }
    }
  }

  // 3. Check for large dead-air gaps (> 1.5s) between visual clips
  const visualClips = clips.filter(isVisualClip);
  const deadAirGaps = findDeadAirGaps(visualClips, DEAD_AIR_GAP_THRESHOLD_SEC);
  for (const gap of deadAirGaps) {
    const gapLen = gap.end - gap.start;
    const fixCommands: EngineCommand[] = [
      {
        type: "RIPPLE_DELETE",
        ranges: [{ start: gap.start, end: gap.end }],
      },
    ];
    issues.push({
      code: "DEAD_AIR_GAP",
      severity: "warn",
      message: `Dead-air gap of ${gapLen.toFixed(2)}s detected between ${gap.start.toFixed(2)}s and ${gap.end.toFixed(2)}s.`,
      fixCommands,
    });
    score -= 10;
  }

  // 4. Check for un-graded / un-polished visual clips
  let polishPenalty = 0;
  for (const clip of visualClips) {
    if (!Number.isFinite(clip.duration) || clip.duration <= 0) continue;
    const graded = hasColorGrade(clip);
    const polished = hasMotionPolish(clip);
    if (!graded && !polished) {
      const fixCommands: EngineCommand[] = [
        {
          type: "APPLY_COLOR_GRADE",
          clipId: clip.id,
          colorGrade: {
            contrast: 8,
            saturation: 6,
            vibrance: 10,
          },
        },
        {
          type: "APPLY_CAMERA_MOTION",
          clipId: clip.id,
          presetId: aspectRatio === "9:16" ? "dynamic-zoom" : "push-in",
          startTime: getClipStart(clip),
          duration: Math.min(1.0, clip.duration),
          intensity: 0.4,
          easing: "ease-in-out",
        },
      ];
      issues.push({
        code: "UNPOLISHED_CLIP",
        severity: "info",
        message: `Clip "${clip.name || clip.id}" has no color grade or camera motion polish.`,
        clipId: clip.id,
        fixCommands,
      });
      polishPenalty = Math.min(15, polishPenalty + 3);
    }
  }
  score -= polishPenalty;

  const clampedScore = Math.max(0, Math.min(100, Math.round(score)));
  const hasErrors = issues.some((issue) => issue.severity === "error");
  const suggestedFixes = issues.flatMap((issue) => issue.fixCommands ?? []);

  return {
    score: clampedScore,
    passed: !hasErrors && clampedScore >= 60,
    issues,
    suggestedFixes,
  };
}

/**
 * Generates a platform-tailored batch of validated `EngineCommand` operations
 * using Loupe's capability adapters (ripple-delete gaps, cohesive color grade,
 * cut-seam camera motion, and an optional opening title hook).
 */
export function planAutoEdit(
  clips: TimelineClip[],
  options: { platform: "youtube" | "shorts" | "tiktok" | "reels"; title?: string }
): AutoEditPlan {
  const isShortForm = options.platform !== "youtube";
  const aspectRatio: AspectRatio = isShortForm ? "9:16" : "16:9";
  const commands: EngineCommand[] = [];
  const summaryParts: string[] = [];

  const visualClips = clips
    .filter((c) => isVisualClip(c) && Number.isFinite(c.duration) && c.duration > 0)
    .sort((a, b) => getClipStart(a) - getClipStart(b));

  // 1. Tighten gaps with RIPPLE_DELETE
  const gaps = findDeadAirGaps(visualClips, AUTO_EDIT_GAP_THRESHOLD_SEC).filter(
    (g) => g.end - g.start > 0.05
  );
  if (gaps.length > 0 && defaultAdapterRegistry.supportsOperation("RIPPLE_DELETE")) {
    commands.push({
      type: "RIPPLE_DELETE",
      ranges: gaps,
    });
    summaryParts.push(`tightened ${gaps.length} timeline gap${gaps.length > 1 ? "s" : ""}`);
  }

  // 2. Cohesive color grade for un-graded visual clips
  const cohesiveGrade = isShortForm
    ? { contrast: 12, saturation: 10, vibrance: 14, exposure: 0.1 }
    : { contrast: 8, saturation: 6, vibrance: 10, temperature: 3 };

  let gradedCount = 0;
  if (defaultAdapterRegistry.supportsOperation("APPLY_COLOR_GRADE")) {
    for (const clip of visualClips) {
      if (!hasColorGrade(clip)) {
        commands.push({
          type: "APPLY_COLOR_GRADE",
          clipId: clip.id,
          colorGrade: cohesiveGrade,
        });
        gradedCount++;
      }
    }
    if (gradedCount > 0) {
      summaryParts.push(`graded ${gradedCount} clip${gradedCount > 1 ? "s" : ""}`);
    }
  }

  // 3. Camera motion on cut seams between consecutive visual clips
  let motionCount = 0;
  if (defaultAdapterRegistry.supportsOperation("APPLY_CAMERA_MOTION")) {
    for (let i = 1; i < visualClips.length; i++) {
      const prev = visualClips[i - 1];
      const curr = visualClips[i];
      if (hasMotionPolish(curr)) continue;

      const seamTime = getClipStart(curr);
      const motionDuration = Math.min(isShortForm ? 0.6 : 0.85, curr.duration);
      if (motionDuration <= 0) continue;

      const presetId = CUT_MOTION_PRESETS[(i - 1) % CUT_MOTION_PRESETS.length];
      commands.push({
        type: "APPLY_CAMERA_MOTION",
        clipId: curr.id,
        presetId,
        startTime: Number(seamTime.toFixed(3)),
        duration: Number(motionDuration.toFixed(3)),
        trackId: prev.trackId === curr.trackId ? curr.trackId : undefined,
        intensity: isShortForm ? 0.65 : 0.45,
        easing: "ease-in-out",
      });
      motionCount++;
    }
    if (motionCount > 0) {
      summaryParts.push(`added ${motionCount} cut-seam motion${motionCount > 1 ? "s" : ""}`);
    }
  }

  // 4. Opening title hook if provided
  const trimmedTitle = options.title?.trim();
  if (trimmedTitle && defaultAdapterRegistry.supportsOperation("ADD_TEXT")) {
    commands.push({
      type: "ADD_TEXT",
      text: trimmedTitle,
      startTime: 0,
      duration: isShortForm ? 2.5 : 3.5,
      style: "hook",
      fontSize: isShortForm ? 54 : 48,
      color: "#FFFFFF",
      yPercent: isShortForm ? 20 : 18,
    });
    summaryParts.push(`added "${trimmedTitle}" hook`);
  }

  const summary =
    summaryParts.length > 0
      ? `Auto-edit plan for ${options.platform} (${aspectRatio}): ${summaryParts.join(", ")}.`
      : `Timeline is already polished for ${options.platform} (${aspectRatio}).`;

  return {
    aspectRatio,
    commands,
    summary,
  };
}
