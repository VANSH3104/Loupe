export type AspectRatio = "16:9" | "9:16" | "1:1" | "21:9";

export type SidebarTab =
  | "media"
  | "templates"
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

export type EngineCommand =
  | { type: "CLIP_TRANSFORM"; clipId: string; transform: Partial<ClipTransform> }
  | { type: "CLIP_MIRROR"; clipId: string; horizontal?: boolean; vertical?: boolean }
  | { type: "CLIP_FUSE"; topClipId: string; blendMode: BlendMode; opacity: number }
  | { type: "CLIP_ANIMATE"; clipId: string; keyframes: ClipTransform["keyframes"] }
  | { type: "CLIP_SPLIT"; clipId: string; splitTime: number }
  | { type: "RIPPLE_DELETE"; ranges: Array<{ start: number; end: number }> }
  | { type: "CLIP_SPEED"; clipId: string; speed: number }
  | { type: "APPLY_PIP"; clipId: string; corner: "top-right" | "bottom-right" | "top-left" | "bottom-left"; scale: number }
  | { type: "APPLY_KEN_BURNS"; clipId: string; startScale: number; endScale: number; duration: number };

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  commands?: string[];
  timestamp: string;
}
