import type { ValidationIssue } from "../command-validator";
import type {
  AdapterValidationResult,
  EditorCapabilityAdapter,
} from "./adapter-types";

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function ok(): AdapterValidationResult {
  return { valid: true, issues: [] };
}

function fromIssues(issues: ValidationIssue[]): AdapterValidationResult {
  return { valid: issues.length === 0, issues };
}

export const timelineEditingAdapter: EditorCapabilityAdapter = {
  id: "timeline-editing",
  name: "Timeline Editing",
  creativeRole:
    "Cut, split, trim, ripple-delete, move, and reorder clips on the timeline for pacing and narrative structure.",
  operations: [
    {
      type: "CLIP_SPLIT",
      schemaDoc:
        '{ type: "CLIP_SPLIT", clipId?: string, splitTime?: number } — Splits a clip at splitTime (defaults to currentTime).',
      creativeHint:
        "Use to isolate a beat, remove a dead section, or create an edit point for a transition or framing change.",
    },
    {
      type: "RIPPLE_DELETE",
      schemaDoc:
        '{ type: "RIPPLE_DELETE", ranges: Array<{ start: number, end: number }> } — Removes time ranges and shifts subsequent clips left.',
      creativeHint:
        "Use to tighten pacing by cutting silences, retakes, or low-energy pauses while keeping the timeline contiguous.",
    },
    {
      type: "MOVE_CLIP",
      schemaDoc:
        '{ type: "MOVE_CLIP", clipId: string, newStart: number } — Moves a clip to a new timeline start time in seconds.',
      creativeHint:
        "Use to align a clip with an audio beat, narration cue, or another visual layer.",
    },
    {
      type: "REORDER_CLIPS",
      schemaDoc:
        '{ type: "REORDER_CLIPS", order: string[], startOffset?: number } — Re-sequences the listed clip IDs back-to-back.',
      creativeHint:
        "Use to restructure story beats, put the strongest hook first, or group related shots.",
    },
  ],
};

export const colorGradingAdapter: EditorCapabilityAdapter = {
  id: "color-grading",
  name: "Color Grading",
  creativeRole:
    "Shape mood, exposure, contrast, white balance, LUTs, color wheels, and tone curves across clips.",
  operations: [
    {
      type: "APPLY_COLOR_GRADE",
      schemaDoc:
        '{ type: "APPLY_COLOR_GRADE", clipId?: string, colorGrade: { exposure?: number, contrast?: number, saturation?: number, temperature?: number, tint?: number, highlights?: number, shadows?: number, vibrance?: number, lutIntensity?: number } }',
      creativeHint:
        "Use to establish a cohesive visual mood or match lighting across shots.",
    },
    {
      type: "SET_COLOR_GRADE",
      schemaDoc:
        '{ type: "SET_COLOR_GRADE", clipId?: string, colorGrade: Record<string, number> } — Updates color grade parameters on a clip.',
    },
    {
      type: "APPLY_LUT",
      schemaDoc:
        '{ type: "APPLY_LUT", clipId?: string, lutId: string, intensity?: number } — Applies a creative LUT preset to a clip.',
      creativeHint:
        "Use for rapid filmic or stylized color transforms, paired with intensity tuning.",
    },
    {
      type: "SET_LUT_INTENSITY",
      schemaDoc:
        '{ type: "SET_LUT_INTENSITY", clipId?: string, intensity: number } — Adjusts LUT blend intensity (0 to 100).',
    },
    {
      type: "RESET_COLOR_GRADE",
      schemaDoc:
        '{ type: "RESET_COLOR_GRADE", clipId?: string } — Resets all color grading adjustments on a clip.',
    },
    {
      type: "SET_COLOR_WHEELS",
      schemaDoc:
        '{ type: "SET_COLOR_WHEELS", clipId?: string, payload: Record<string, unknown> } — Adjusts lift/gamma/gain color wheels.',
    },
    {
      type: "SET_COLOR_CURVES",
      schemaDoc:
        '{ type: "SET_COLOR_CURVES", clipId?: string, payload: Record<string, unknown> } — Adjusts RGB/luma tone curves.',
    },
  ],
};

export const motionTransformAdapter: EditorCapabilityAdapter = {
  id: "motion-transform",
  name: "Motion & Transform",
  creativeRole:
    "Control framing, scale, position, rotation, mirroring, Picture-in-Picture, Ken Burns motion, and clip blending.",
  operations: [
    {
      type: "CLIP_TRANSFORM",
      schemaDoc:
        '{ type: "CLIP_TRANSFORM", clipId?: string, transform: { scale?: { x: number, y: number }, position?: { x: number, y: number }, rotation?: number, opacity?: number, keyframes?: unknown[] } }',
      creativeHint:
        "Use to reframe shots, punch in for emphasis, or animate position/scale over time.",
    },
    {
      type: "CLIP_MIRROR",
      schemaDoc:
        '{ type: "CLIP_MIRROR", clipId?: string, horizontal?: boolean, vertical?: boolean } — Mirrors a clip horizontally or vertically.',
    },
    {
      type: "APPLY_PIP",
      schemaDoc:
        '{ type: "APPLY_PIP", clipId?: string, corner?: "top-right" | "bottom-right" | "top-left" | "bottom-left", scale?: number } — Places a clip as a Picture-in-Picture overlay.',
      creativeHint:
        "Use for reactions, speaker insets, or secondary angle callouts over main footage.",
    },
    {
      type: "APPLY_KEN_BURNS",
      schemaDoc:
        '{ type: "APPLY_KEN_BURNS", clipId?: string, startScale?: number, endScale?: number, duration?: number } — Adds smooth zoom/pan motion to a clip.',
      creativeHint:
        "Use to bring still images or static shots to life with subtle cinematic movement.",
    },
    {
      type: "CLIP_FUSE",
      schemaDoc:
        '{ type: "CLIP_FUSE", clipId?: string, blendMode?: string, opacity?: number } — Configures blend mode and opacity for compositing.',
    },
    {
      type: "APPLY_CAMERA_MOTION",
      schemaDoc:
        '{ type: "APPLY_CAMERA_MOTION", clipId?: string, presetId: "dynamic-zoom"|"push-in"|"pull-back"|"pan-left"|"pan-right"|"tilt-up"|"organic-drift", startTime?: number, duration?: number, trackId?: string, intensity?: number, easing?: "linear"|"ease-in"|"ease-out"|"ease-in-out"|"cubic-bezier" }',
      creativeHint:
        "Use to place animated camera motion (zoom, push-in, pull-back, pan, tilt, or organic drift) on a clip or between cuts on the timeline.",
      validate(cmd): AdapterValidationResult {
        const issues: ValidationIssue[] = [];
        if (typeof cmd?.presetId !== "string" || cmd.presetId.trim().length === 0) {
          issues.push({
            code: "MISSING_PARAMETER",
            message: "APPLY_CAMERA_MOTION requires a non-empty string presetId",
            field: "presetId",
          });
        }
        if (cmd?.startTime !== undefined && (!isFiniteNumber(cmd.startTime) || cmd.startTime < 0)) {
          issues.push({
            code: "PARAM_OUT_OF_RANGE",
            message: `startTime must be a finite number >= 0 (got ${String(cmd.startTime)})`,
            field: "startTime",
          });
        }
        if (cmd?.duration !== undefined && (!isFiniteNumber(cmd.duration) || cmd.duration <= 0)) {
          issues.push({
            code: "PARAM_OUT_OF_RANGE",
            message: `duration must be a finite number > 0 (got ${String(cmd.duration)})`,
            field: "duration",
          });
        }
        return issues.length > 0 ? fromIssues(issues) : ok();
      },
    },
  ],
};

export const stageGridAdapter: EditorCapabilityAdapter = {
  id: "stage-grid",
  name: "Stage Grid Layouts",
  creativeRole:
    "Compose multi-clip split-screen and grid layouts on the stage for comparisons, dual perspectives, and collages.",
  operations: [
    {
      type: "APPLY_STAGE_GRID",
      schemaDoc:
        '{ type: "APPLY_STAGE_GRID", presetId: "basic-2col" | "split-hero-left" | "split-hero-right" | "basic-3col" | "basic-2x2" | "split-pip-br" | "split-70-30" | "basic-2row", startTime?: number, duration?: number }',
      creativeHint:
        "Use when comparing two or more clips side-by-side, showing before/after, or framing a hero clip with supporting angles.",
      validate(cmd): AdapterValidationResult {
        const issues: ValidationIssue[] = [];
        if (typeof cmd?.presetId !== "string" || cmd.presetId.trim().length === 0) {
          issues.push({
            code: "MISSING_PARAMETER",
            message: "APPLY_STAGE_GRID requires a non-empty string presetId",
            field: "presetId",
          });
        }
        if (cmd?.startTime !== undefined && (!isFiniteNumber(cmd.startTime) || cmd.startTime < 0)) {
          issues.push({
            code: "PARAM_OUT_OF_RANGE",
            message: `startTime must be a finite number >= 0 (got ${String(cmd.startTime)})`,
            field: "startTime",
          });
        }
        if (cmd?.duration !== undefined && (!isFiniteNumber(cmd.duration) || cmd.duration <= 0)) {
          issues.push({
            code: "PARAM_OUT_OF_RANGE",
            message: `duration must be a finite number > 0 (got ${String(cmd.duration)})`,
            field: "duration",
          });
        }
        return issues.length > 0 ? fromIssues(issues) : ok();
      },
    },
  ],
};

export const textOverlayAdapter: EditorCapabilityAdapter = {
  id: "text-overlay",
  name: "Text Overlays",
  creativeRole:
    "Add styled hooks, titles, captions, and lower-thirds timed to key moments on the timeline.",
  operations: [
    {
      type: "ADD_TEXT",
      schemaDoc:
        '{ type: "ADD_TEXT", text: string, startTime?: number, duration?: number, fontSize?: number, color?: string, style?: "hook" | "title" | "caption" | "lower-third", yPercent?: number }',
      creativeHint:
        "Use 'hook' for opening attention-grabbers, 'title' for section headers, 'lower-third' for speaker/topic callouts, and 'caption' for emphasis.",
      validate(cmd): AdapterValidationResult {
        const issues: ValidationIssue[] = [];
        if (typeof cmd?.text !== "string" || cmd.text.trim().length === 0) {
          issues.push({
            code: "MISSING_PARAMETER",
            message: "ADD_TEXT requires a non-empty string text",
            field: "text",
          });
        }
        if (cmd?.startTime !== undefined && (!isFiniteNumber(cmd.startTime) || cmd.startTime < 0)) {
          issues.push({
            code: "PARAM_OUT_OF_RANGE",
            message: `startTime must be a finite number >= 0 (got ${String(cmd.startTime)})`,
            field: "startTime",
          });
        }
        if (cmd?.duration !== undefined && (!isFiniteNumber(cmd.duration) || cmd.duration <= 0)) {
          issues.push({
            code: "PARAM_OUT_OF_RANGE",
            message: `duration must be a finite number > 0 (got ${String(cmd.duration)})`,
            field: "duration",
          });
        }
        if (cmd?.fontSize !== undefined && (!isFiniteNumber(cmd.fontSize) || cmd.fontSize <= 0)) {
          issues.push({
            code: "PARAM_OUT_OF_RANGE",
            message: `fontSize must be a finite number > 0 (got ${String(cmd.fontSize)})`,
            field: "fontSize",
          });
        }
        if (
          cmd?.yPercent !== undefined &&
          (!isFiniteNumber(cmd.yPercent) || cmd.yPercent < 0 || cmd.yPercent > 100)
        ) {
          issues.push({
            code: "PARAM_OUT_OF_RANGE",
            message: `yPercent must be a finite number between 0 and 100 (got ${String(cmd.yPercent)})`,
            field: "yPercent",
          });
        }
        return issues.length > 0 ? fromIssues(issues) : ok();
      },
    },
  ],
};

export const templateAdapter: EditorCapabilityAdapter = {
  id: "template",
  name: "Templates",
  creativeRole:
    "Apply pre-built editing templates that combine pacing, styling, and layout presets.",
  operations: [
    {
      type: "APPLY_TEMPLATE",
      schemaDoc:
        '{ type: "APPLY_TEMPLATE", templateId?: string } — Applies a built-in editing template by ID or name.',
      creativeHint:
        "Use when the user asks for a complete stylistic preset or template look.",
    },
  ],
};

export const BUILTIN_ADAPTERS: EditorCapabilityAdapter[] = [
  timelineEditingAdapter,
  colorGradingAdapter,
  motionTransformAdapter,
  stageGridAdapter,
  textOverlayAdapter,
  templateAdapter,
];
