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
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  commands?: string[];
  timestamp: string;
}
