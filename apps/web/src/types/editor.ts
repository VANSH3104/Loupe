import type { TextAnimationId } from "../lib/text-animations";
import type { CaptionCue } from "../lib/captions-engine";

export type { TextAnimationId };

export type AspectRatio = "16:9" | "9:16" | "1:1" | "21:9";

export type SidebarTab =
  | "media"
  | "stock"
  | "stage"
  | "motion"
  | "inspector"
  | "templates"
  | "effects"
  | "audio"
  | "voice"
  | "subtitles"
  | "text"
  | "connectors"
  | "settings";

export interface StageSlotRect {
  x: number;      // % of canvas width (may be < 0 or > 100 when positioned outside output bounds)
  y: number;      // % of canvas height (may be < 0 or > 100 when positioned outside output bounds)
  width: number;  // % of canvas width
  height: number; // % of canvas height
}

export interface StageSlot {
  slotId: string;
  label: string;
  shortLabel?: string;
  rect: StageSlotRect;
  // Interactive Composition Object Transform Properties
  rotation?: number;        // degrees (-360..360, default 0)
  scaleX?: number;          // content scale X inside object frame (default 1)
  scaleY?: number;          // content scale Y inside object frame (default 1)
  // Movable Content Inside Cell (CapCut / Canva style)
  content_offset_x?: number; // fraction of cell width (-1..1), default 0.0
  content_offset_y?: number; // fraction of cell height (-1..1), default 0.0
  content_scale?: number;    // extra zoom on top of fit, default 1.0
  focalPoint?: {            // focal point % (0..100, default 50, 50)
    x: number;
    y: number;
  };
  anchorX?: number;         // transform origin X % (0..100, default 50)
  anchorY?: number;         // transform origin Y % (0..100, default 50)
  opacity?: number;         // 0..1 (default 1)
  aspectLocked?: boolean;   // lock aspect ratio during resize (default false)
  // Layer & Visibility Management
  zIndex?: number;          // explicit layer order (default array index)
  locked?: boolean;         // prevent accidental drag/resize/rotation
  visible?: boolean;        // show/hide object in preview & export (default true)
  // Source & Framing
  trackId?: string;         // e.g. "v1", "v2", "v3"
  mediaId?: string;         // media library id
  mediaUrl?: string;        // explicit url or thumbnail
  mediaName?: string;       // friendly display name
  cropMode?: "cover" | "contain" | "stretch";
  cropInsets?: {
    top: number;
    right: number;
    bottom: number;
    left: number;
  };
  cornerRadius?: number;    // border radius in px (default 0)
  // Instance-level optional Color Grade override (does not overwrite source clip grade)
  colorGradeOverride?: ClipColorGrade;
}

export interface StagePreset {
  id: string;
  name: string;
  category: "basic" | "split" | "creative" | "track" | "custom";
  description: string;
  slotCount: number;
  slots: StageSlot[];
  isCustom?: boolean;
}

export interface UploadedMedia {
  id: string;
  name: string;
  url: string;
  type: "video" | "audio" | "image";
  format?: string;
  mimeType?: string;
  duration: number;
  size: string;
  dimensions?: string;
  thumbnailUrl?: string;
  filePath?: string;
  offline?: boolean;
  createdAt?: number;
  fps?: number;
  codec?: string;
  sampleRate?: number;
  channels?: number;
  isVfr?: boolean;
  hasAudio?: boolean;
  extractedAudioUrl?: string;
  extractedAudioPath?: string;
}

/** A library preset being dragged onto the timeline or canvas. */
export interface PresetDragItem {
  kind: "effect-preset" | "text-preset";
  type: "effect" | "text";
  id: string;
  name: string;
  duration: number;
  preset: unknown;
}

export interface TimelineTrack {
  id: string;
  name: string;
  type: "video" | "audio" | "text" | "caption" | "effect";
  index?: number;
  muted?: boolean;
  solo?: boolean;
  locked?: boolean;
  hidden?: boolean;
  volume?: number;
  duckRole?: "off" | "anchor" | "follower";
}

export interface ClipMotionKeyframe {
  t: number;
  scale?: number;
  offsetX?: number;
  offsetY?: number;
  rotation?: number;
  easing?: "linear" | "ease-in" | "ease-out" | "ease-in-out" | "cubic-bezier";
  bezier?: [number, number, number, number];
}

/** Ids of the GLSL transitions in `lib/gl-transitions.ts`. */
export type BuiltinGlTransitionId =
  | "dissolve"
  | "wipe"
  | "crosswarp"
  | "zoom"
  | "slide"
  | "circle"
  | "flash"
  | "film-burn"
  | "grid"
  | "person-focus"
  | "directional-wipe"
  | "cross-zoom"
  | "rgb-split"
  | "window-slice"
  | "portal-expand"
  | "swirl"
  | "radial"
  | "silhouette-flash";

export type GlTransitionId = BuiltinGlTransitionId | (string & {});

export interface ClipMotionTransition {
  presetId: string;
  /** When set, the cut is a shader blend of both clips and the camera preset is ignored. */
  glsl?: GlTransitionId;
  name: string;
  shortLabel: string;
  duration: number;
  easing?: string;
  bezier?: [number, number, number, number];
  intensity?: number;
  direction?: "left" | "right" | "up" | "down";
  gridMode?: "horizontal" | "vertical" | "random" | "radial";
  outlineColor?: string;
  outlineWidth?: number;
  position: "between" | "in" | "out" | "full";
  customKeyframes?: ClipMotionKeyframe[];
  outgoingKeyframes?: ClipMotionKeyframe[];
  incomingKeyframes?: ClipMotionKeyframe[];
}

export interface SpeedRampKeyframe {
  /** Clip-local timeline time in seconds [0, clip.duration] */
  time: number;
  /** Playback speed multiplier at this keyframe (> 0) */
  speed: number;
}

export type SceneRendererKind = "svg-canvas" | "canvas-2d" | "three-3d" | "glsl";
export type SceneLayoutMode = "overlay" | "slide" | "panel" | "background";

export interface SceneBeatTrigger {
  id: string;
  at: number;
  anchor?: string;
  action: "enter" | "exit" | "check" | "strike" | "circle" | "countUp" | "camera" | "custom";
  targetBlockId?: string;
  payload?: Record<string, unknown>;
}

export interface SceneParamField {
  key: string;
  label: string;
  type: "text" | "textarea" | "number" | "color" | "select" | "boolean" | "list";
  defaultValue: unknown;
  unit?: string;
  min?: number;
  max?: number;
  step?: number;
  group?: string;
  options?: string[];
  itemSchema?: SceneParamField[];
}

export interface SceneTheme {
  paletteId?: string;
  bg?: string;
  surface?: string;
  accent?: string;
  text?: string;
  fontFamily?: string;
}

export interface SceneBlock {
  id: string;
  primitiveId: string;
  props: Record<string, unknown>;
  beats?: SceneBeatTrigger[];
}

export interface SceneNodeConfig {
  schemaVersion: number;
  templateRef: {
    skillId: string;
    templateId: string;
    templateVersion: number;
  };
  renderer: SceneRendererKind;
  mode: SceneLayoutMode;
  theme: SceneTheme;
  blocks: SceneBlock[];
  props: Record<string, unknown>;
  paramsSchema: SceneParamField[];
  codeOverride?: string;
  /** Draw between the background and the person, using the clip matte. */
  behindSubject?: boolean;
  animationIn?: {
    easing: string;
    duration: number;
    kind: "fade" | "pop" | "slide-up" | "slide-left" | "draw" | "none";
  };
  animationOut?: {
    easing: string;
    duration: number;
    kind: "fade" | "pop" | "slide-down" | "none";
  };
}

export interface TimelineClip {
  id: string;
  name: string;
  start: number; // timelineIn
  duration: number;
  trackId: string;
  color: string;
  url?: string;
  type?: "video" | "audio" | "image" | "text" | "caption" | "effect" | "adjustment" | "stage" | "code" | "shader" | "scene";
  captionCueId?: string;
  captionStyleId?: string;
  codeConfig?: {
    code: string;
    composition?: string;
    params?: Record<string, number | string | boolean>;
  };
  shaderConfig?: {
    fragmentSource: string;
    composition?: string;
    uniforms?: Record<string, number | number[]>;
  };
  sceneConfig?: SceneNodeConfig;
  effectConfig?: {
    effectId: string;
    name: string;
    amount: number; // 0-100
    fadeIn: number; // sec
    fadeOut: number; // sec
    applyTo: "all" | "subject" | "background";
    /** Library category of the source preset; "backgrounds" composites behind media. */
    category?: string;
    params: Record<string, number | boolean>;
    paramsSchema?: Array<{
      key: string;
      label: string;
      min: number;
      max: number;
      step?: number;
      unit?: string;
      defaultValue: number;
    }>;
    animateInOut?: boolean;
    entryDuration?: number;
    exitDuration?: number;
    code?: string;
  };
  offset?: number; // sourceIn
  filePath?: string;
  thumbnailUrl?: string;
  offline?: boolean;
  sourceIn?: number;
  sourceOut?: number;
  timelineIn?: number;
  timelineOut?: number;
  speed?: number;
  speedRamps?: SpeedRampKeyframe[];
  fps?: number;
  volume?: number;
  audioFadeIn?: number;
  audioFadeOut?: number;
  reverse?: boolean;
  cornerRadius?: number;
  linkedClipId?: string;
  muted?: boolean;
  disabled?: boolean;
  waveform?: number[];
  transform?: ClipTransform;
  colorGrade?: ClipColorGrade;
  textOverlay?: {
    text: string;
    fontSize?: number;
    color?: string;
    position?: string;
    fontFamily?: string;
    fontWeight?: number;
    italic?: boolean;
    textAlign?: "left" | "center" | "right";
    letterSpacing?: number;
    lineHeight?: number;
    opacity?: number;
    backgroundColor?: string;
    backgroundRadius?: number;
    outlineColor?: string;
    outlineWidth?: number;
    shadowColor?: string;
    shadowBlur?: number;
    shadowOffsetX?: number;
    shadowOffsetY?: number;
    blendMode?: string;
    animationIn?: TextAnimationId;
    animationOut?: TextAnimationId;
    animationDuration?: number;
    outDuration?: number;
    animationEasing?: string;
    customEffectName?: string;
    customEffectPrompt?: string;
    customEffectCode?: string;
    /** Color / intensity / spread the custom effect code was built from. */
    customEffectParams?: { color?: string; intensity?: number; spread?: number };
    behindSubject?: boolean;
    /** Preset ID this clip's style was created from or last saved to. */
    stylePresetId?: string;
  };
  stagePresetId?: string;
  stagePresetName?: string;
  stageSlots?: StageSlot[];
  motionTransition?: ClipMotionTransition;
  matte?: ClipMatteState;
}

export interface MatteParams {
  edgeRefinement: number;    // 0..1
  edgeFeather: number;       // 0..1
  edgeShift: number;         // -1..1 (negative contracts, positive expands)
  hairDetail: number;        // 0..1
  spillRemoval: number;      // 0..1
  temporalSmoothing: number; // 0..1
  matteStrength: number;     // 0..1
  maskOpacity: number;       // 0..1
}

export interface MatteBrushStroke {
  id: string;
  mode: "add" | "remove" | "restore";
  scope?: "matte" | "text" | "effect";
  points: Array<{ x: number; y: number }>; // normalized 0..1
  radius: number;   // normalized 0.005..0.15
  softness: number; // 0..1
  timeRange?: [number, number];
}

export type MatteOutputMode = "foreground-behind" | "cutout" | "erase-subject" | "manual";

export type MatteEngineId = "auto" | "onnx-rmbg" | "onnx-sam" | "mediapipe";

export type MatteSelectionPrompt =
  | { type: "auto" }
  | { type: "point"; points: Array<{ x: number; y: number; label: 0 | 1 }> }
  | { type: "box"; box: [number, number, number, number] };

export interface ClipMatteState {
  enabled: boolean;
  outputMode?: MatteOutputMode;
  modelId: string;
  engine?: MatteEngineId;
  prompts?: MatteSelectionPrompt[];
  params: MatteParams;
  strokes: MatteBrushStroke[];
  version: number;
}

export interface ColorGradeState {
  presetName: string;
  temperature: number;
  tint: number;
  exposure: number;
  contrast: number;
  saturation: number;
  liftColor?: string;
  gammaColor?: string;
  gainColor?: string;
  liftLuma?: number;
  gammaLuma?: number;
  gainLuma?: number;
  lutName?: string;
  lutIntensity?: number;
}

export interface ColorWheelValue {
  x: number;     // -1.0 to 1.0 (hue/saturation vector)
  y: number;     // -1.0 to 1.0
  luma: number;  // -1.0 to 1.0 (master brightness)
}

export interface CurvePoint {
  x: number; // 0 to 1
  y: number; // 0 to 1
}

export interface HSLChannel {
  hue: number;        // -180 to 180
  saturation: number; // -100 to 100
  luminance: number;  // -100 to 100
}

export interface ClipColorGrade {
  enabled?: boolean;
  target?: "clip" | "timeline";
  presetName?: string;
  // Color Wheels
  lift?: ColorWheelValue;  // Shadows
  /** Midtones. A number is the gamma slider (1 = neutral); older grades store the midtone wheel here. */
  gamma?: ColorWheelValue | number;
  /** Midtone color wheel. */
  gammaWheel?: ColorWheelValue;
  gain?: ColorWheelValue;  // Highlights
  offset?: ColorWheelValue; // Master / Global Offset
  liftColor?: string;      // Backwards-compat hex
  gammaColor?: string;
  gainColor?: string;
  liftLuma?: number;
  gammaLuma?: number;
  gainLuma?: number;
  offsetLuma?: number;
  // Tone / Basics
  brightness?: number;     // -100 to +100
  exposure?: number;       // -5.00 to +5.00
  contrast?: number;       // -100 to +100
  highlights?: number;     // -100 to +100
  shadows?: number;        // -100 to +100
  whites?: number;         // -100 to +100
  blacks?: number;         // -100 to +100
  temperature?: number;    // -100 to +100
  tint?: number;           // -100 to +100
  saturation?: number;     // -100 to +100 (or 0-200)
  vibrance?: number;       // -100 to +100
  // Spline Curves
  curves?: {
    rgb?: CurvePoint[];
    r?: CurvePoint[];
    g?: CurvePoint[];
    b?: CurvePoint[];
    shadows?: CurvePoint[];
    midtones?: CurvePoint[];
    highlights?: CurvePoint[];
    saturation?: CurvePoint[];
    hue?: CurvePoint[];
    brightness?: CurvePoint[];
  };
  // HSL
  hsl?: {
    red?: HSLChannel;
    orange?: HSLChannel;
    yellow?: HSLChannel;
    green?: HSLChannel;
    cyan?: HSLChannel;
    blue?: HSLChannel;
    magenta?: HSLChannel;
  };
  // Effects
  vignette?: number;       // 0 to 100
  filmGrain?: number;      // 0 to 100
  halation?: number;       // 0 to 100
  // LUT
  lutName?: string;
  lutCategory?: string;
  lutIntensity?: number;   // 0 to 100 (or 0 to 200)
  lutCubeData?: string;
  lutGrade?: any;
  filterCss?: string;
}

export type BlendMode =
  | "normal"
  | "multiply"
  | "screen"
  | "overlay"
  | "darken"
  | "lighten"
  | "color-dodge";

export interface Keyframe<T> {
  time: number; // Offset relative to clip start in seconds
  value: T;
  easing?: "linear" | "ease-in" | "ease-out" | "ease-in-out" | "spring";
}

export interface ClipTransform {
  position: { x: number; y: number }; // Normalized offset or pixel offset
  scale: { x: number; y: number }; // 1.0 = 100%, 0.25 = PiP, 2.0 = Zoom
  rotation: number; // in degrees (-360 to 360)
  anchor: { x: number; y: number }; // 0.5, 0.5 = center
  opacity: number; // 0.0 to 1.0
  blendMode: BlendMode;
  mirror: {
    horizontal: boolean;
    vertical: boolean;
  };
  crop?: {
    top: number;
    bottom: number;
    left: number;
    right: number;
    aspectRatioPreset?: "none" | "16:9" | "4:3" | "1:1" | "custom";
  };
  keyframes?: {
    position?: Keyframe<{ x: number; y: number }>[];
    scale?: Keyframe<{ x: number; y: number }>[];
    opacity?: Keyframe<number>[];
    rotation?: Keyframe<number>[];
  };
}

export function defaultClipTransform(): ClipTransform {
  return {
    position: { x: 0, y: 0 },
    scale: { x: 1, y: 1 },
    rotation: 0,
    anchor: { x: 0.5, y: 0.5 },
    opacity: 1,
    blendMode: "normal",
    mirror: {
      horizontal: false,
      vertical: false,
    },
  };
}

// Completely extensible, open-ended dynamic command interface.
// Zero hardcoding: allows community plugins, custom AI models, and user-defined scripts
// to register and execute arbitrary operations at runtime in real time.
export interface DynamicEngineCommand {
  type: string;
  clipId?: string;
  payload?: Record<string, any>;
  transform?: Partial<ClipTransform>;
  horizontal?: boolean;
  vertical?: boolean;
  blendMode?: BlendMode;
  opacity?: number;
  keyframes?: ClipTransform["keyframes"];
  splitTime?: number;
  ranges?: Array<{ start: number; end: number }>;
  speed?: number;
  corner?: "top-right" | "bottom-right" | "top-left" | "bottom-left";
  scale?: number;
  startScale?: number;
  endScale?: number;
  duration?: number;
  [key: string]: any;
}

export type EngineCommand = DynamicEngineCommand;

export interface TimelineRangeSelection {
  start: number;
  end: number;
}

export interface TimelineComment {
  id: string;
  time: number;
  endTime?: number;
  text: string;
  createdAt: number;
}

export interface ChatAttachmentClip {
  id: string;
  name: string;
  type: NonNullable<TimelineClip["type"]> | "unknown";
  trackId: string;
  trackIndex: number;
  startTime: number;
  duration: number;
}

export interface ChatAttachmentRegion {
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  centerXPct: number;
  centerYPct: number;
  quadrant: string;
  timeSec: number;
}

export interface ChatContextAttachment {
  id: string;
  kind: "range" | "clips";
  label: string;
  startTime: number;
  endTime: number;
  duration: number;
  clips: ChatAttachmentClip[];
  region?: ChatAttachmentRegion;
  frameImageDataUrl?: string;
  frameRef?: {
    assetId: string;
    sourceTimeMs: number;
    path: string;
  };
}

export type AgentExecutionMode = "auto" | "manual" | "mixed";

export interface AgentStep {
  id: string;
  kind: "read_timeline" | "inspect_frames" | "analyze_audio" | "skill" | "plan" | "validate" | "apply" | "verify" | "mcp";
  label: string;
  status: "running" | "done" | "skipped" | "error";
  detail?: string;
  path?: string;
  mcpTool?: string;
}

export interface AgentClarificationOption {
  id: string;
  label: string;
  value: string;
}

export interface AgentClarification {
  question: string;
  options?: AgentClarificationOption[];
  allowCustomInput?: boolean;
  pendingPrompt?: string;
  answeredValue?: string;
}

export interface AgentProposedPlan {
  commands: EngineCommand[];
  aspectRatio?: AspectRatio | null;
  summary: string;
  status: "pending" | "applied" | "discarded";
  timelineVersion: number;
  /** Caption track changes to apply on approval (absent when unchanged). */
  captionCues?: CaptionCue[];
  captionStyleId?: string;
}

export interface EditSessionSummary {
  editSessionId: string;
  clientName: string;
  approvalMode: "manual" | "auto";
  status: "drafting" | "awaiting_review" | "applied" | "rejected" | "cancelled" | "stale" | "failed";
  operationCount: number;
  baseRevision: string;
}

export interface RunRecoverySummary {
  runId: string;
  status: "running" | "paused" | "awaiting_reconcile" | "completed" | "failed";
  attemptCount: number;
  lastError?: string;
}

import type { InteractiveCard } from "@/lib/copilot/card-schemas";

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  commands?: string[];
  attachments?: ChatContextAttachment[];
  steps?: AgentStep[];
  clarification?: AgentClarification;
  proposedPlan?: AgentProposedPlan;
  editSession?: EditSessionSummary;
  runRecovery?: RunRecoverySummary;
  cards?: InteractiveCard[];
  timestamp: string;
  isFallback?: boolean; // true when executed via local engine (no cloud provider)
}

export interface ChatSession {
  id: string;
  title: string;
  projectId?: string;
  createdAt: number;
  updatedAt: number;
  messages: ChatMessage[];
  draftAttachments?: ChatContextAttachment[];
}
