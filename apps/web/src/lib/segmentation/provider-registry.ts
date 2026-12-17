import type {
  ISegmentationProvider,
  SegmentationEngineId,
  SegmentationFrameInput,
  SegmentationMaskResult,
} from "./types";
import { MediaPipeImageProvider } from "./providers/mediapipe-provider";
import { OnnxWorkerProvider } from "./providers/onnx-provider";

export class SegmentationProviderRegistry {
  private readonly providers = new Map<
    Exclude<SegmentationEngineId, "auto">,
    ISegmentationProvider
  >();

  constructor() {
    this.register(new MediaPipeImageProvider());
    this.register(new OnnxWorkerProvider("onnx-rmbg"));
    this.register(new OnnxWorkerProvider("onnx-sam"));
  }

  register(provider: ISegmentationProvider): void {
    this.providers.set(provider.id, provider);
  }

  get(id: Exclude<SegmentationEngineId, "auto">): ISegmentationProvider | undefined {
    return this.providers.get(id);
  }

  list(): ISegmentationProvider[] {
    return Array.from(this.providers.values());
  }

  resolveEngineOrder(
    requested: SegmentationEngineId = "auto",
    hasPointOrBoxPrompt = false
  ): Array<Exclude<SegmentationEngineId, "auto">> {
    if (hasPointOrBoxPrompt) {
      return ["onnx-sam"];
    }
    if (requested === "onnx-sam") return ["onnx-sam", "onnx-rmbg", "mediapipe"];
    if (requested === "onnx-rmbg") return ["onnx-rmbg", "mediapipe"];
    if (requested === "mediapipe") return ["mediapipe"];
    // "auto": prefer fast MediaPipe first if already warmed or low-end PC,
    // while allowing explicit HD/ONNX upgrade
    return ["mediapipe", "onnx-rmbg"];
  }

  async segmentWithFallback(
    input: SegmentationFrameInput,
    requested: SegmentationEngineId = "auto"
  ): Promise<SegmentationMaskResult | null> {
    const hasPrompt = Boolean(
      input.prompts?.some((p) => p.type === "point" || p.type === "box")
    );
    const order = this.resolveEngineOrder(requested, hasPrompt);

    for (const engineId of order) {
      const provider = this.providers.get(engineId);
      if (!provider) continue;
      try {
        const res = await provider.segmentFrame(input);
        if (res) {
          // If fast human-only MediaPipe finds virtually no person (<1.5% foreground)
          // and a general-object ONNX fallback follows in the chain, try the fallback.
          if (
            engineId === "mediapipe" &&
            res.confidence < 0.015 &&
            order.indexOf(engineId) < order.length - 1
          ) {
            continue;
          }
          return res;
        }
      } catch {
        // try next fallback provider
      }
    }
    return null;
  }

  async prewarm(requested: SegmentationEngineId = "auto"): Promise<boolean> {
    const order = this.resolveEngineOrder(requested, false);
    for (const engineId of order) {
      const provider = this.providers.get(engineId);
      if (!provider) continue;
      const ok = await provider.initialize();
      if (ok) return true;
    }
    return false;
  }

  async disposeAll(): Promise<void> {
    await Promise.all(
      Array.from(this.providers.values()).map((p) => p.dispose())
    );
  }
}

export const segmentationRegistry = new SegmentationProviderRegistry();
