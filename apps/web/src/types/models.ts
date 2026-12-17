/**
 * Core Data Models & Schemas for the Premium AI-Native Video Editor.
 * Completely decoupled from visual UI components for predictable state and replayability.
 */

export type AspectRatio = "16:9" | "9:16" | "1:1" | "21:9" | "4:5";
export type Resolution = "1080p" | "4K" | "720p" | "Source";
export type FrameRate = 24 | 30 | 60;

export interface ProjectMetadata {
  id: string;
  name: string;
  description?: string;
  aspectRatio: AspectRatio;
  resolution: Resolution;
  fps: FrameRate;
  duration: number; // in seconds
  createdAt: string;
  updatedAt: string;
  thumbnailUrl?: string;
  tags?: string[];
  isAutoSaved: boolean;
}

export type MediaAssetType = "video" | "audio" | "image" | "caption";

export interface MediaAsset {
  id: string;
  name: string;
  type: MediaAssetType;
  duration: number; // seconds
  sizeBytes: number;
  url: string;
  thumbnailUrl?: string;
  codec?: string;
  resolution?: string;
  sampleRate?: number;
  channels?: number;
  waveform?: number[];
  transcription?: Array<{
    start: number;
    end: number;
    text: string;
    speaker?: string;
  }>;
}

export type TrackType = "video" | "audio" | "overlay" | "text";

export interface Track {
  id: string;
  name: string;
  type: TrackType;
  order: number;
  isMuted: boolean;
  isLocked: boolean;
  isVisible: boolean;
  volume: number; // 0 to 100
}

export interface ClipTransform {
  scale: number;
  scaleX?: number;
  scaleY?: number;
  positionX: number; // offset in px
  positionY: number; // offset in px
  position?: { x: number; y: number };
  width?: number; // width in px
  height?: number; // height in px
  lockAspect?: boolean;
  rotation: number; // degrees
  opacity: number; // 0 to 1 or 0 to 100
  blendMode?: string;
  mirror?: {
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
  anchor?: { x: number; y: number };
  keyframes?: any;
}

export interface Clip {
  id: string;
  trackId: string;
  mediaId?: string;
  name: string;
  start: number; // timeline start in seconds
  duration: number; // duration on timeline in seconds
  sourceOffset: number; // offset into source media
  speed: number; // 1.0 = normal
  color: string;
  transform: ClipTransform;
  url?: string;
  waveform?: number[];
  textOverlay?: {
    text: string;
    style: "hormozi" | "minimal" | "karaoke" | "cinematic";
    position: "top" | "center" | "bottom" | "lower_third";
  };
}

export interface TimelineState {
  id: string;
  projectId: string;
  duration: number;
  fps: FrameRate;
  tracks: Track[];
  clips: Clip[];
  playheadTime: number; // seconds
  selectedClipIds: string[];
  isPlaying: boolean;
  snappingEnabled: boolean;
  zoomScale: number; // px per second
}

export type AIOperationStatus = "pending" | "running" | "completed" | "failed";

export interface AIOperation {
  id: string;
  type: "cut_silence" | "punch_in" | "add_captions" | "generate_broll" | "voice_isolation" | "auto_reframe";
  title: string;
  description: string;
  status: AIOperationStatus;
  progressPercent: number; // 0 to 100
  timestamp: string;
  summary?: string;
  error?: string;
  commandSnippet?: string;
  undoSnapshot?: {
    tracks: Track[];
    clips: Clip[];
  };
}

export interface UserSettings {
  modelProvider: "ollama" | "lm_studio" | "vllm" | "cloud" | "openai" | "anthropic" | "gemini" | "custom";
  aiProvider?: "openai" | "anthropic" | "gemini" | "ollama" | "custom";
  executionBackend?: "builtin" | "cli";
  cliAgentId?: string;
  cliCustomCommand?: string;
  autonomousAcceptance?: boolean;
  maxAcceptanceIterations?: number;
  apiKey?: string;
  modelName?: string;
  customEndpoint?: string;
  ollamaEndpoint: string;
  whisperEndpoint: string;
  whisperProvider?: "local" | "openai" | "groq";
  whisperApiKey?: string;
  temperature?: number;
  hardwareAcceleration: boolean;
  autoSaveIntervalSeconds: number;
  defaultFps: FrameRate;
  defaultAspectRatio: AspectRatio;
  theme: "obsidian_dark";
  commercialOnlyDefault?: boolean;
  stockMediaKeys?: {
    pexelsApiKey?: string;
    pixabayApiKey?: string;
    coverrApiKey?: string;
    unsplashAccessKey?: string;
    freesoundApiKey?: string;
    jamendoClientId?: string;
    lotsOfSoundsApiKey?: string;
    nasaApiKey?: string;
  };
}
