import type { EngineCommand, TimelineClip } from "@/types/editor";
import { parseUserPromptToCommands } from "@/lib/ai-intent";
import type { ResourceRegistry } from "./resource-registry";
import { validateCommands, type ValidationIssue } from "./command-validator";

export type TaskRoute =
  | "deterministic"
  | "model_required"
  | "clarification_required"
  | "unsupported";

export interface TaskClassification {
  route: TaskRoute;
  commands?: EngineCommand[];
  summary?: string;
  confidence: number;
  reason?: string;
  missingInformation?: string[];
  validationIssues?: ValidationIssue[];
}

const UNSUPPORTED_CAPABILITY_PATTERNS: Array<{ pattern: RegExp; capability: string; label: string }> = [
  {
    pattern: /\b(transcribe|transcription|auto[- ]?caption|generate subtitles?|whisper)\b/i,
    capability: "native.whisper_subtitles",
    label: "Speech transcription / auto-subtitles (Whisper is not yet wired in this build)",
  },
  {
    pattern: /\b(text[- ]?to[- ]?speech|tts|generate voiceover|ai voice)\b/i,
    capability: "native.tts",
    label: "Neural text-to-speech voiceover",
  },
  {
    pattern: /\b(remove background|green screen|chroma key|rotoscope|object track|face track)\b/i,
    capability: "vision.segmentation",
    label: "Background removal / subject tracking",
  },
];

const CLIP_TARGETED_KEYWORDS =
  /\b(zoom|scale|punch|mirror|flip|ulta|pip|picture in picture|corner|rotate|tilt|turn|move|position|shift|nudge|ken burns|slow zoom|blend|fuse|screen|multiply|overlay|color|grade|moody|teal|orange|golden hour|cinematic|film stock|vintage|contrast|exposure|brighten|darken|warm|cool|saturation|desaturate|vibran|shadows|highlights|lut|split|cut|kaato)\b/i;

const SILENCE_KEYWORDS = /\b(silence|dead air|pause|gap|shant|jump cut)\b/i;

const OPEN_ENDED_VIDEO_INTENT =
  /\b(better|improve|pacing|arrange|rearrange|re-arrange|reorder|re-order|youtube|shorts|reels?|tiktok|montage|highlight|flow|engaging|polish|my video|this video|whole video|entire video|all clips|full video)\b/i;

export function classifyTask(
  prompt: string,
  clips: TimelineClip[],
  currentTime: number,
  selectedClipId: string | null | undefined,
  registry: ResourceRegistry
): TaskClassification {
  const trimmed = prompt.trim();
  if (!trimmed) {
    return {
      route: "clarification_required",
      confidence: 1.0,
      reason: "Prompt is empty.",
      missingInformation: ["Please describe the edit you want to make."],
    };
  }

  // 1. Reject explicitly unsupported capabilities (unless requesting a template)
  if (!/\b(template|hormozi|preset|vibe)\b/i.test(trimmed)) {
    for (const rule of UNSUPPORTED_CAPABILITY_PATTERNS) {
      if (rule.pattern.test(trimmed)) {
        return {
          route: "unsupported",
          confidence: 0.95,
          reason: `${rule.label} is not available in the current Loupe runtime.`,
        };
      }
    }
  }

  // 2. Empty timeline check for editing prompts
  if (clips.length === 0 && (CLIP_TARGETED_KEYWORDS.test(trimmed) || SILENCE_KEYWORDS.test(trimmed))) {
    return {
      route: "clarification_required",
      confidence: 1.0,
      reason: "Cannot perform timeline edits because the timeline has no clips.",
      missingInformation: ["Add at least one media clip to the timeline first."],
    };
  }

  // 3. Ambiguous deictic / multi-clip target check
  const isGlobalOrTemplate = /\b(template|hormozi|preset|vibe|silence|dead air|pause|jump cut)\b/i.test(trimmed);
  const isOpenEndedVideoIntent = OPEN_ENDED_VIDEO_INTENT.test(trimmed);
  const hasExplicitRange = /range\s+[0-9.]+\s*s?\s+to\s+[0-9.]+\s*s?/i.test(trimmed);
  const visualClips = clips.filter(
    (c) => c.type !== "audio" && !c.name.toLowerCase().includes("region") && !(c.trackId === "v2" && !c.url)
  );
  const refersToSelected = /\b(this clip|that clip|selected clip|that part)\b/i.test(trimmed);

  if (refersToSelected && !selectedClipId && !hasExplicitRange) {
    return {
      route: "clarification_required",
      confidence: 0.9,
      reason: "You referred to a specific clip, but no clip is currently selected.",
      missingInformation: ["Select a clip on the timeline or specify which clip to edit."],
    };
  }

  if (
    !isGlobalOrTemplate &&
    !isOpenEndedVideoIntent &&
    !hasExplicitRange &&
    !selectedClipId &&
    CLIP_TARGETED_KEYWORDS.test(trimmed) &&
    visualClips.length > 1
  ) {
    const overlappingAtPlayhead = visualClips.filter(
      (c) => currentTime >= c.start && currentTime <= c.start + c.duration
    );
    if (overlappingAtPlayhead.length !== 1) {
      return {
        route: "clarification_required",
        confidence: 0.85,
        reason: `Multiple visual clips (${visualClips.length}) exist on the timeline and none is unambiguously targeted.`,
        missingInformation: [
          "Select the target clip or move the playhead over a single clip.",
        ],
      };
    }
  }

  // 4. Silence removal: only require pre-extracted waveform if it's a standalone silence-only request
  // AND no clip has a decodable URL; compound enhancement prompts proceed organically.
  const isCompoundHint =
    /\b(caption|subtitle|text|graphic|effect|motion|zoom|transition|color|grade|enhance|pacing|polish)\b/i.test(
      trimmed
    );
  if (SILENCE_KEYWORDS.test(trimmed) && !hasExplicitRange && !isCompoundHint) {
    const clipWithMediaOrWaveform = clips.find(
      (c) => (Array.isArray(c.waveform) && c.waveform.length > 0) || Boolean(c.url)
    );
    if (!clipWithMediaOrWaveform) {
      return {
        route: "clarification_required",
        confidence: 0.95,
        reason: "Add a video or audio clip with audio first so I can detect silences.",
        missingInformation: ["Video or audio clip on the timeline."],
      };
    }
  }

  // 4.5 Compound multi-domain prompts (e.g. color + music sync + reel pacing) must go to multi-skill orchestration,
  // not be hijacked by a single-intent deterministic rule in ai-intent.ts
  const domainHits = [
    /\b(color|colors|grade|moody|teal|orange|lut|exposure|contrast)\b/i.test(trimmed),
    /\b(music|beat|sync|rhythm)\b/i.test(trimmed),
    SILENCE_KEYWORDS.test(trimmed),
    /\b(trim|split|cut|shorten)\b/i.test(trimmed),
    /\b(reel|instagram|shorts|tiktok|montage|highlight)\b/i.test(trimmed),
  ].filter(Boolean).length;

  if ((domainHits >= 2 || isOpenEndedVideoIntent) && !/\b(template|hormozi)\b/i.test(trimmed)) {
    return {
      route: "model_required",
      confidence: 0.85,
      reason:
        domainHits >= 2
          ? "Compound multi-skill prompt requires coordinated multi-skill orchestration."
          : "Open-ended creative request requires AI planning.",
    };
  }

  // 5. Try existing deterministic intent parser
  const parsed = parseUserPromptToCommands(trimmed, clips, currentTime, selectedClipId);

  if (parsed.commands.length === 0) {
    return {
      route: "model_required",
      confidence: 0.6,
      reason: "Request requires semantic reasoning or creative planning beyond deterministic rules.",
    };
  }

  // 6. Validate commands & verify resources before allowing deterministic execution
  const validation = validateCommands(
    parsed.commands,
    clips,
    currentTime,
    selectedClipId,
    registry
  );

  if (!validation.valid) {
    return {
      route: "clarification_required",
      confidence: 0.85,
      reason: validation.issues.map((i) => i.message).join("; "),
      missingInformation: validation.issues.map((i) => i.message),
      validationIssues: validation.issues,
    };
  }

  return {
    route: "deterministic",
    commands: parsed.commands,
    summary: parsed.summary,
    confidence: 1.0,
  };
}
