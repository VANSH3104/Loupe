import type { TimelineClip } from "@/types/editor";
import type { ModelCapabilities } from "./model-capabilities";
import { sampleRepresentativeFrames } from "./media/frame-sampler";

export interface VisualObservation {
  assetId: string;
  timestamp: number;
  description: string;
  confidence?: number;
  provider: string;
  analysisStatus: "complete" | "failed" | "unavailable";
  reason?: string;
}

export interface VisionDispatchArgs {
  provider: string;
  modelId: string;
  imageDataUrl: string;
  prompt: string;
  signal?: AbortSignal;
}

export type VisionModelCaller = (args: VisionDispatchArgs) => Promise<{
  description: string;
  confidence?: number;
}>;

/**
 * Analyzes representative sampled JPEG frames using a verified vision-capable
 * provider. Never invents visual observations when vision is unavailable.
 */
export async function analyzeClipFramesWithVision(args: {
  clip: TimelineClip;
  modelCapabilities: ModelCapabilities;
  localOnly?: boolean;
  frameCount?: number;
  prompt?: string;
  callVisionModel?: VisionModelCaller;
  signal?: AbortSignal;
}): Promise<VisualObservation[]> {
  const {
    clip,
    modelCapabilities,
    localOnly = false,
    frameCount = 2,
    prompt = "Describe the visual composition, subject, lighting, and camera motion concisely.",
    callVisionModel,
    signal,
  } = args;

  if (!modelCapabilities.available) {
    return [
      {
        assetId: clip.id,
        timestamp: 0,
        description: "",
        provider: modelCapabilities.provider,
        analysisStatus: "unavailable",
        reason: "Configured AI provider is unavailable.",
      },
    ];
  }

  if (localOnly && !modelCapabilities.isLocal) {
    return [
      {
        assetId: clip.id,
        timestamp: 0,
        description: "",
        provider: modelCapabilities.provider,
        analysisStatus: "unavailable",
        reason: "Local-only privacy mode blocks sending video frames to cloud vision providers.",
      },
    ];
  }

  if (modelCapabilities.vision !== "verified") {
    return [
      {
        assetId: clip.id,
        timestamp: 0,
        description: "",
        provider: modelCapabilities.provider,
        analysisStatus: "unavailable",
        reason: `Model "${modelCapabilities.modelId}" does not have verified vision capability (status: ${modelCapabilities.vision}).`,
      },
    ];
  }

  const frames = await sampleRepresentativeFrames(clip, {
    count: frameCount,
    signal,
  });

  const usableFrames = frames.filter((f) => Boolean(f.thumbnailUrl));
  if (usableFrames.length === 0) {
    return [
      {
        assetId: clip.id,
        timestamp: 0,
        description: "",
        provider: modelCapabilities.provider,
        analysisStatus: "unavailable",
        reason: "No representative frames could be sampled from this clip.",
      },
    ];
  }

  if (!callVisionModel) {
    return usableFrames.map((f) => ({
      assetId: clip.id,
      timestamp: f.timestamp,
      description: "",
      provider: modelCapabilities.provider,
      analysisStatus: "unavailable",
      reason: "Vision transport caller not provided.",
    }));
  }

  const observations: VisualObservation[] = [];
  for (const frame of usableFrames) {
    if (signal?.aborted) break;
    try {
      const res = await callVisionModel({
        provider: modelCapabilities.provider,
        modelId: modelCapabilities.modelId,
        imageDataUrl: frame.thumbnailUrl!,
        prompt,
        signal,
      });
      if (!res.description || !res.description.trim()) {
        observations.push({
          assetId: clip.id,
          timestamp: frame.timestamp,
          description: "",
          provider: modelCapabilities.provider,
          analysisStatus: "failed",
          reason: "Vision provider returned an empty description.",
        });
      } else {
        observations.push({
          assetId: clip.id,
          timestamp: frame.timestamp,
          description: res.description.trim(),
          confidence: res.confidence,
          provider: modelCapabilities.provider,
          analysisStatus: "complete",
        });
      }
    } catch (err: unknown) {
      observations.push({
        assetId: clip.id,
        timestamp: frame.timestamp,
        description: "",
        provider: modelCapabilities.provider,
        analysisStatus: "failed",
        reason: err instanceof Error ? err.message : "Vision request failed",
      });
    }
  }

  return observations;
}
