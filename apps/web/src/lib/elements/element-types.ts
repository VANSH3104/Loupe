export type CoreCreativeElementType =
  | "video"
  | "audio"
  | "text"
  | "shape"
  | "image"
  | "effect"
  | "group"
  | "composition"
  | "custom";

export interface ElementTransform {
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  rotation: number;
  anchorX: number;
  anchorY: number;
}

export const DEFAULT_ELEMENT_TRANSFORM: ElementTransform = {
  x: 0,
  y: 0,
  scaleX: 1,
  scaleY: 1,
  rotation: 0,
  anchorX: 0.5,
  anchorY: 0.5,
};

export interface ElementEffectSpec {
  id: string;
  kind: string;
  enabled: boolean;
  params: Record<string, number | string | boolean>;
}

export interface ElementAnimationMetadata {
  keyframes?: Record<string, Array<{ time: number; value: number; easing?: string }>>;
  presets?: Array<{ kind: "fade-in" | "fade-out" | "slide" | "scale"; duration: number }>;
}

export interface ElementCapabilities {
  canHaveChildren: boolean;
  hasVisualOutput: boolean;
  hasAudioOutput: boolean;
  supportsTrim: boolean;
  supportsTransform: boolean;
  supportsOpacity: boolean;
  supportsEffects: boolean;
  supportsAnimation: boolean;
  previewSupported: boolean;
  exportSupported: boolean;
  exportNotes?: string;
}

export interface BaseCreativeElement<TType extends string = string> {
  id: string;
  type: TType;
  name: string;
  enabled: boolean;
  locked: boolean;
  start: number;
  duration: number;
  layer: number;
  parentId: string | null;
  trackId?: string;
  transform: ElementTransform;
  opacity: number;
  effects: ElementEffectSpec[];
  animation: ElementAnimationMetadata;
  metadata?: Record<string, unknown>;
}

export interface VideoElement extends BaseCreativeElement<"video"> {
  mediaId?: string;
  src?: string;
  sourceStart: number;
  sourceDuration?: number;
  volume: number;
  muted: boolean;
  playbackRate: number;
  colorGrade?: {
    brightness: number;
    contrast: number;
    saturation: number;
    temperature: number;
    tint: number;
    exposure: number;
    highlights: number;
    shadows: number;
  };
  crop?: { top: number; right: number; bottom: number; left: number };
  mirror?: { horizontal: boolean; vertical: boolean };
  fadeIn?: number;
  fadeOut?: number;
}

export interface AudioElement extends BaseCreativeElement<"audio"> {
  mediaId?: string;
  src?: string;
  sourceStart: number;
  sourceDuration?: number;
  volume: number;
  muted: boolean;
  pan: number;
  /** Mirrors TimelineClip.speed; absent means 1. */
  playbackRate?: number;
  fadeIn?: number;
  fadeOut?: number;
}

export interface TextElement extends BaseCreativeElement<"text"> {
  text: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  color: string;
  backgroundColor?: string;
  textAlign: "left" | "center" | "right";
  lineHeight: number;
  letterSpacing: number;
  fadeIn?: number;
  fadeOut?: number;
}

export type ShapeKind = "rectangle" | "ellipse" | "polygon" | "line" | "path";

export interface ShapeElement extends BaseCreativeElement<"shape"> {
  shapeKind: ShapeKind;
  width: number;
  height: number;
  fill: string;
  stroke?: string;
  strokeWidth: number;
  cornerRadius: number;
  points?: Array<{ x: number; y: number }>;
}

export interface ImageElement extends BaseCreativeElement<"image"> {
  mediaId?: string;
  src?: string;
  naturalWidth?: number;
  naturalHeight?: number;
  fit: "contain" | "cover" | "fill";
  fadeIn?: number;
  fadeOut?: number;
}

export interface EffectElement extends BaseCreativeElement<"effect"> {
  effectKind: "color-grade" | "blur" | "vignette" | "lut" | "adjustment" | "effect" | "shader" | "code";
  intensity: number;
  parameters: Record<string, number | string | boolean>;
  targetScope: "below" | "parent";
}

export interface GroupElement extends BaseCreativeElement<"group"> {
  childIds: string[];
  blendMode: "normal" | "multiply" | "screen" | "overlay";
  collapsed?: boolean;
}

export interface CompositionElement extends BaseCreativeElement<"composition"> {
  childIds: string[];
  width: number;
  height: number;
  fps: number;
  backgroundColor: string;
}

export interface CustomElement extends BaseCreativeElement<"custom"> {
  customKind: string;
  payload: Record<string, unknown>;
  schemaVersion?: number;
}

export interface UnknownCreativeElement extends BaseCreativeElement<string> {
  rawType: string;
  rawPayload: Record<string, unknown>;
}

export type KnownCreativeElement =
  | VideoElement
  | AudioElement
  | TextElement
  | ShapeElement
  | ImageElement
  | EffectElement
  | GroupElement
  | CompositionElement
  | CustomElement;

export type CreativeElement = KnownCreativeElement | UnknownCreativeElement;

export interface ElementValidationIssue {
  elementId: string;
  field: string;
  severity: "error" | "warning";
  message: string;
}

export interface ElementValidationResult {
  valid: boolean;
  issues: ElementValidationIssue[];
}

export type ElementLifecycleEvent =
  | { type: "created"; element: CreativeElement }
  | { type: "updated"; element: CreativeElement; previous: CreativeElement }
  | { type: "deleted"; elementId: string }
  | { type: "duplicated"; sourceId: string; clone: CreativeElement };

export interface ElementHandler<T extends CreativeElement = CreativeElement> {
  readonly type: T["type"];
  readonly capabilities: ElementCapabilities;
  createDefault(overrides: Partial<T> & { id: string }): T;
  validate(element: T): ElementValidationIssue[];
  duplicate(element: T, newId: string, timeOffset?: number): T;
  serialize(element: T): Record<string, unknown>;
  deserialize(raw: Record<string, unknown>): T;
}
