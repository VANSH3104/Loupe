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
}

export interface TimelineClip {
  id: string;
  name: string;
  start: number;
  duration: number;
  trackId: string;
  color: string;
  url?: string;
  type?: "video" | "audio" | "image" | "text";
  offset?: number;
  filePath?: string;
  thumbnailUrl?: string;
  offline?: boolean;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  commands?: string[];
  timestamp: string;
}
