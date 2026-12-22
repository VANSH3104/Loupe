import { FilesetResolver, ImageSegmenter } from "@mediapipe/tasks-vision";
import type {
  ISegmentationProvider,
  SegmentationFrameInput,
  SegmentationMaskResult,
} from "../types";

const MEDIAPIPE_WASM_ROOT =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm";
const SELFIE_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite";

interface LoadedMediaPipe {
  segmenter: ImageSegmenter;
  maskIndex: number;
  invert: boolean;
}

export class MediaPipeImageProvider implements ISegmentationProvider {
  readonly id = "mediapipe" as const;
  readonly label = "Fast Auto Human (MediaPipe)";
  readonly supportsPointAndBox = false;

  private loaded: LoadedMediaPipe | null = null;
  private initPromise: Promise<boolean> | null = null;
  private workCanvas: HTMLCanvasElement | null = null;

  isReady(): boolean {
    return this.loaded !== null;
  }

  async initialize(): Promise<boolean> {
    if (this.loaded) return true;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      try {
        const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_ROOT);
        let segmenter: ImageSegmenter;
        try {
          segmenter = await ImageSegmenter.createFromOptions(vision, {
            baseOptions: { modelAssetPath: SELFIE_MODEL_URL, delegate: "GPU" },
            runningMode: "IMAGE",
            outputCategoryMask: false,
            outputConfidenceMasks: true,
          });
        } catch {
          segmenter = await ImageSegmenter.createFromOptions(vision, {
            baseOptions: { modelAssetPath: SELFIE_MODEL_URL, delegate: "CPU" },
            runningMode: "IMAGE",
            outputCategoryMask: false,
            outputConfidenceMasks: true,
          });
        }
        const labels = segmenter.getLabels?.() ?? [];
        const personIdx = labels.findIndex((l) => /person|selfie|foreground/i.test(l));
        const bgIdx = labels.findIndex((l) => /background/i.test(l));
        const maskIndex = personIdx >= 0 ? personIdx : 0;
        const invert = personIdx < 0 && bgIdx === 0;
        this.loaded = { segmenter, maskIndex, invert };
        return true;
      } catch {
        this.initPromise = null;
        return false;
      }
    })();

    return this.initPromise;
  }

  async segmentFrame(input: SegmentationFrameInput): Promise<SegmentationMaskResult | null> {
    const ok = await this.initialize();
    if (!ok || !this.loaded) return null;

    const t0 = performance.now();
    const { width, height, rgbaData, frameIndex, sourcePtsSec } = input;
    if (width <= 0 || height <= 0 || rgbaData.length < width * height * 4) {
      return null;
    }

    if (!this.workCanvas && typeof document !== "undefined") {
      this.workCanvas = document.createElement("canvas");
    }
    if (!this.workCanvas) return null;

    if (this.workCanvas.width !== width || this.workCanvas.height !== height) {
      this.workCanvas.width = width;
      this.workCanvas.height = height;
    }
    const ctx = this.workCanvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;

    const imgData = new ImageData(new Uint8ClampedArray(rgbaData), width, height);
    ctx.putImageData(imgData, 0, 0);

    const result = this.loaded.segmenter.segment(this.workCanvas);
    try {
      const masks = result.confidenceMasks ?? [];
      const rawMask = masks[this.loaded.maskIndex] ?? masks[0];
      if (!rawMask) return null;

      const mw = rawMask.width;
      const mh = rawMask.height;
      const floats = rawMask.getAsFloat32Array();
      const quantized = new Uint8Array(mw * mh);
      let fgSum = 0;

      for (let i = 0; i < quantized.length; i++) {
        const raw = floats[i] ?? 0;
        const c = this.loaded.invert ? 1 - raw : raw;
        const clamped = c < 0 ? 0 : c > 1 ? 1 : c;
        const q = Math.round(clamped * 255);
        quantized[i] = q;
        fgSum += clamped;
      }

      return {
        frameIndex,
        sourcePtsSec,
        width: mw,
        height: mh,
        mask: quantized,
        confidence: quantized.length > 0 ? fgSum / quantized.length : 0,
        engineId: this.id,
        inferenceMs: performance.now() - t0,
      };
    } finally {
      result.close();
    }
  }

  async dispose(): Promise<void> {
    try {
      this.loaded?.segmenter.close();
    } catch {
      // ignore
    }
    this.loaded = null;
    this.initPromise = null;
    this.workCanvas = null;
  }
}
