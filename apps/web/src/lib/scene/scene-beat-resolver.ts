import type { CaptionCue } from "@/lib/captions-engine";
import type { SceneBeatTrigger, SceneBlock } from "@/types/editor";

export interface ResolvedSceneBeat {
  id: string;
  atSec: number;
  triggered: boolean;
  elapsed: number;
  progress: number;
  action: SceneBeatTrigger["action"];
  targetBlockId?: string;
  payload?: Record<string, unknown>;
}

const DEFAULT_BEAT_WINDOW_SEC = 0.45;

/**
 * Resolves scene beat triggers against transcript word anchors with numeric fallback.
 */
export class SceneBeatResolver {
  resolveAnchorTimeSec(
    trigger: SceneBeatTrigger,
    clipStartSec: number,
    cues: CaptionCue[] = []
  ): number {
    if (!trigger.anchor || cues.length === 0) {
      return Math.max(0, trigger.at);
    }

    const rawAnchor = trigger.anchor.trim();
    const useEnd = rawAnchor.endsWith(">");
    const cleaned = useEnd ? rawAnchor.slice(0, -1).trim() : rawAnchor;
    const colonIdx = cleaned.indexOf(":");
    const cueIdFilter = colonIdx >= 0 ? cleaned.slice(0, colonIdx).trim() : null;
    const wordNeedle = (colonIdx >= 0 ? cleaned.slice(colonIdx + 1) : cleaned).trim().toLowerCase();

    if (!wordNeedle) {
      return Math.max(0, trigger.at);
    }

    const candidateCues = cueIdFilter
      ? cues.filter((c) => c.id === cueIdFilter)
      : cues;

    // Prefer the first occurrence spoken while the clip is on screen.
    let earlier: number | null = null;
    for (const cue of candidateCues) {
      const words = cue.words ?? [];
      for (const w of words) {
        const normalized = w.text.replace(/[^\w'-]/g, "").toLowerCase();
        if (normalized === wordNeedle || w.text.toLowerCase() === wordNeedle) {
          const absTime = useEnd ? w.end : w.start;
          if (absTime >= clipStartSec) return absTime - clipStartSec;
          earlier ??= 0;
        }
      }
    }

    return earlier ?? Math.max(0, trigger.at);
  }

  resolveBeat(
    trigger: SceneBeatTrigger,
    localTimeSec: number,
    clipStartSec: number,
    cues: CaptionCue[] = []
  ): ResolvedSceneBeat {
    const atSec = this.resolveAnchorTimeSec(trigger, clipStartSec, cues);
    const elapsed = Math.max(0, localTimeSec - atSec);
    const triggered = localTimeSec >= atSec;
    const windowSec =
      typeof trigger.payload?.duration === "number" && trigger.payload.duration > 0
        ? trigger.payload.duration
        : DEFAULT_BEAT_WINDOW_SEC;
    const progress = triggered ? Math.min(1, elapsed / windowSec) : 0;

    return {
      id: trigger.id,
      atSec,
      triggered,
      elapsed,
      progress,
      action: trigger.action,
      targetBlockId: trigger.targetBlockId,
      payload: trigger.payload,
    };
  }

  resolveAll(
    blocks: SceneBlock[],
    localTimeSec: number,
    clipStartSec: number,
    cues: CaptionCue[] = []
  ): {
    all: ResolvedSceneBeat[];
    byBlockId: Map<string, ResolvedSceneBeat[]>;
  } {
    const all: ResolvedSceneBeat[] = [];
    const byBlockId = new Map<string, ResolvedSceneBeat[]>();

    for (const block of blocks) {
      const list: ResolvedSceneBeat[] = [];
      for (const beat of block.beats ?? []) {
        const resolved = this.resolveBeat(
          { ...beat, targetBlockId: beat.targetBlockId ?? block.id },
          localTimeSec,
          clipStartSec,
          cues
        );
        list.push(resolved);
        all.push(resolved);
      }
      byBlockId.set(block.id, list);
    }

    return { all, byBlockId };
  }
}

export const sceneBeatResolver = new SceneBeatResolver();
