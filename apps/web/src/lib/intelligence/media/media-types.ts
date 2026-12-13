export interface TimeRange {
  start: number;
  end: number;
}

export interface SceneSummary {
  assetId: string;
  start: number;
  end: number;
  duration: number;
  representativeTimestamp: number;
  detectionMethod: "ffmpeg_scdet" | "clip_boundary";
  confidence: number;
}

export interface FrameSummary {
  assetId: string;
  timestamp: number;
  thumbnailUrl?: string;
  source: "cache" | "browser_canvas" | "tauri_ffmpeg" | "unavailable";
  visualDescription?: string; // Populated only when a verified vision model inspects the frame
  provenance: "deterministic_sample" | "vision_model";
}

export interface BeatEvent {
  timestamp: number;
  strength: number; // 0.0 to 1.0 normalized onset energy
  source: "waveform_flux";
}

export type AudioAnalysisDetailStatus =
  | "no_audio"
  | "not_analyzed"
  | "analysis_failed"
  | "no_speech"
  | "speech_transcription_unavailable"
  | "analyzed";

export interface MediaAnalysis {
  assetId: string;
  clipName: string;
  duration: number;
  video?: {
    scenes: SceneSummary[];
    representativeFrames: FrameSummary[];
  };
  audio?: {
    hasAudio: boolean;
    waveformAvailable: boolean;
    speechAvailable: boolean;
    transcriptAvailable: boolean;
    detailStatus: AudioAnalysisDetailStatus;
    silenceRanges: TimeRange[];
    beats: BeatEvent[];
  };
  analysisStatus: {
    video: "complete" | "partial" | "unavailable";
    audio: "complete" | "partial" | "unavailable";
  };
}

export interface MediaAnalysisSummary {
  analyzedAssetCount: number;
  totalScenes: number;
  totalSilenceRanges: number;
  totalBeats: number;
  sampledFrameCount: number;
  transcriptionAvailable: boolean;
  assets: Array<{
    assetId: string;
    duration: number;
    sceneCount: number;
    silenceRanges: TimeRange[];
    beatCount: number;
    sampleTimestamps: number[];
    audioStatus: AudioAnalysisDetailStatus;
  }>;
}
