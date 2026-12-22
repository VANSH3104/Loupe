export type SegmentationEngineId = "auto" | "tauri-onnx" | "onnx-rmbg" | "onnx-sam" | "mediapipe";

export type SelectionPrompt =
  | { type: "auto" }
  | {
      type: "point";
      points: Array<{ x: number; y: number; label: 0 | 1 }>;
    }
  | {
      type: "box";
      /** Normalized [x1, y1, x2, y2] in 0..1 */
      box: [number, number, number, number];
    };

export interface SegmentationFrameInput {
  clipId: string;
  /**
   * Media identity (file path / URL) used for persistent mask caches, so split,
   * duplicated or moved clips of the same source share masks. Defaults to clipId.
   */
  mediaKey?: string;
  frameIndex: number;
  sourcePtsSec: number;
  width: number;
  height: number;
  /** RGBA pixel buffer or HTMLCanvasElement/ImageData-compatible source */
  rgbaData: Uint8ClampedArray;
  prompts?: SelectionPrompt[];
}

export interface SegmentationMaskResult {
  frameIndex: number;
  sourcePtsSec: number;
  width: number;
  height: number;
  /** Quantized alpha mask 0..255 (row-major, length = width * height) */
  mask: Uint8Array;
  confidence: number;
  engineId: Exclude<SegmentationEngineId, "auto">;
  inferenceMs: number;
}

export interface SegmentationCapabilities {
  webgpu: boolean;
  wasmSimd: boolean;
  preferredBackend: "webgpu" | "wasm";
}

export interface ISegmentationProvider {
  readonly id: Exclude<SegmentationEngineId, "auto">;
  readonly label: string;
  readonly supportsPointAndBox: boolean;
  initialize(): Promise<boolean>;
  isReady(): boolean;
  segmentFrame(input: SegmentationFrameInput): Promise<SegmentationMaskResult | null>;
  dispose(): Promise<void>;
}

export function hashSelectionPrompts(prompts?: SelectionPrompt[]): string {
  if (!prompts || prompts.length === 0) return "auto";
  return prompts
    .map((p) => {
      if (p.type === "auto") return "auto";
      if (p.type === "point") {
        return `pt:${p.points
          .map((pt) => `${pt.x.toFixed(3)},${pt.y.toFixed(3)},${pt.label}`)
          .join(";")}`;
      }
      return `box:${p.box.map((v) => v.toFixed(3)).join(",")}`;
    })
    .join("|");
}
