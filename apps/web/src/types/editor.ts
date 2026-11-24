export type AspectRatio = "16:9" | "9:16" | "1:1" | "21:9";

export type SidebarTab =
  | "media"
  | "templates"
  | "color"
  | "audio"
  | "subtitles"
  | "text"
  | "connectors"
  | "settings";

export interface UploadedMedia {
  id: string;
  name: string;
  url: string;
  type: "video" | "audio" | "image";
  format?: string;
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
  extractedAudioUrl?: string;
  extractedAudioPath?: string;
}

export interface TimelineTrack {
  id: string;
  name: string;
  type: "video" | "audio";
  index?: number;
  muted?: boolean;
  solo?: boolean;
  locked?: boolean;
  hidden?: boolean;
  volume?: number;
}

export interface TimelineClip {
  id: string;
  name: string;
  start: number; // timelineIn
  duration: number;
  trackId: string;
  color: string;
  url?: string;
  type?: "video" | "audio" | "image" | "text";
  offset?: number; // sourceIn
  filePath?: string;
  thumbnailUrl?: string;
  offline?: boolean;
  sourceIn?: number;
  sourceOut?: number;
  timelineIn?: number;
  timelineOut?: number;
  speed?: number;
  volume?: number;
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
  };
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
  gamma?: ColorWheelValue; // Midtones
  gain?: ColorWheelValue;  // Highlights
  liftColor?: string;      // Backwards-compat hex
  gammaColor?: string;
  gainColor?: string;
  liftLuma?: number;
  gammaLuma?: number;
  gainLuma?: number;
  // Tone / Basics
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

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  commands?: string[];
  timestamp: string;
}
