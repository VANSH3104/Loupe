import type {
  ISegmentationProvider,
  SegmentationEngineId,
  SegmentationFrameInput,
  SegmentationMaskResult,
} from "./types";
import { MediaPipeImageProvider } from "./providers/mediapipe-provider";
import { OnnxWorkerProvider } from "./providers/onnx-provider";
import {
  TauriNativeVisionProvider,
  persistMaskToLoupeDiskCache,
} from "./providers/tauri-vision-provider";

export class SegmentationProviderRegistry {
  private readonly providers = new Map<
    Exclude<SegmentationEngineId, "auto">,
    ISegmentationProvider
  >();
  private lastError: string | null = null;

  /** Last provider failure (cleared on the next successful segmentation). */
  getLastError(): string | null {
    return this.lastError;
  }

  constructor() {
    this.register(new TauriNativeVisionProvider());
    this.register(new OnnxWorkerProvider("onnx-rmbg"));
    this.register(new OnnxWorkerProvider("onnx-sam"));
    this.register(new MediaPipeImageProvider());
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
    if (requested === "onnx-sam") return ["onnx-sam", "tauri-onnx", "onnx-rmbg", "mediapipe"];
    if (requested === "onnx-rmbg") return ["tauri-onnx", "onnx-rmbg", "mediapipe"];
    if (requested === "tauri-onnx") return ["tauri-onnx", "onnx-rmbg", "mediapipe"];
    if (requested === "mediapipe") return ["mediapipe"];
    // "auto": prefer native Tauri ONNX first, then HD WebGPU/WASM RMBG ONNX, with MediaPipe as last-resort fallback
    return ["tauri-onnx", "onnx-rmbg", "mediapipe"];
  }

  async segmentWithFallback(
    input: SegmentationFrameInput,
    requested: SegmentationEngineId = "auto"
  ): Promise<SegmentationMaskResult | null> {
    const hasPrompt = Boolean(
      input.prompts?.some((p) => p.type === "point" || p.type === "box")
    );
    const order = this.resolveEngineOrder(requested, hasPrompt);
    const failures: string[] = [];

    for (const engineId of order) {
      const provider = this.providers.get(engineId);
      if (!provider) continue;
      try {
        const res = await provider.segmentFrame(input);
        if (res) {
          if (engineId !== "tauri-onnx") {
            void persistMaskToLoupeDiskCache({
              mediaKey: input.mediaKey ?? input.clipId,
              sourcePtsSec: input.sourcePtsSec,
              subject: hasPrompt ? "object" : "auto",
              modelId: engineId,
              width: res.width,
              height: res.height,
              mask: res.mask,
            });
          }
          this.lastError = null;
          return res;
        }
        failures.push(`${engineId}: no mask`);
      } catch (err) {
        // Record the failure and try the next fallback provider.
        failures.push(`${engineId}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    this.lastError = failures.length
      ? `All segmentation engines failed (${failures.join("; ")})`
      : "No segmentation engine available";
    console.warn("[segmentation]", this.lastError);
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
