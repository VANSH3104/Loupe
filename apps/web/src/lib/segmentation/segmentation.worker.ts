import {
  AutoModelForImageSegmentation,
  AutoProcessor,
  RawImage,
  SamModel,
  SamProcessor,
  env,
} from "@huggingface/transformers";

// Allow browser cache + remote HuggingFace Hub models
env.allowLocalModels = false;
env.useBrowserCache = true;

type WorkerEngineKind = "onnx-rmbg" | "onnx-sam";

interface InitMessage {
  type: "init";
  requestId: string;
  engine: WorkerEngineKind;
  device: "webgpu" | "wasm";
}

interface SegmentMessage {
  type: "segment";
  requestId: string;
  engine: WorkerEngineKind;
  device: "webgpu" | "wasm";
  frameKey: string;
  width: number;
  height: number;
  rgbaBuffer: ArrayBuffer;
  prompts?: Array<
    | { type: "auto" }
    | { type: "point"; points: Array<{ x: number; y: number; label: 0 | 1 }> }
    | { type: "box"; box: [number, number, number, number] }
  >;
}

interface DisposeMessage {
  type: "dispose";
  requestId: string;
  engine?: WorkerEngineKind;
}

type IncomingMessage = InitMessage | SegmentMessage | DisposeMessage;

const RMBG_MODEL_ID = "briaai/RMBG-1.4";
const SAM_MODEL_ID = "Xenova/slimsam-77-uniform";

let rmbgPromise: Promise<{ model: any; processor: any }> | null = null;
let samPromise: Promise<{ model: any; processor: any }> | null = null;
let cachedSamFrameKey: string | null = null;
let cachedSamEmbeddings: any = null;

async function ensureRmbg(device: "webgpu" | "wasm") {
  if (!rmbgPromise) {
    rmbgPromise = (async () => {
      const model = await AutoModelForImageSegmentation.from_pretrained(RMBG_MODEL_ID, {
        device,
        dtype: device === "webgpu" ? "fp16" : "q8",
      });
      const processor = await AutoProcessor.from_pretrained(RMBG_MODEL_ID);
      return { model, processor };
    })();
  }
  return rmbgPromise;
}

async function ensureSam(device: "webgpu" | "wasm") {
  if (!samPromise) {
    samPromise = (async () => {
      const model = await SamModel.from_pretrained(SAM_MODEL_ID, {
        device,
        dtype: device === "webgpu" ? "fp16" : "q8",
      });
      const processor = await SamProcessor.from_pretrained(SAM_MODEL_ID);
      return { model, processor };
    })();
  }
  return samPromise;
}

function normalizeMaskFloatToUint8(data: Float32Array | Uint8Array): {
  mask: Uint8Array;
  confidence: number;
} {
  const out = new Uint8Array(data.length);
  let sum = 0;
  if (data instanceof Uint8Array) {
    for (let i = 0; i < data.length; i++) {
      out[i] = data[i];
      sum += data[i] / 255;
    }
  } else {
    let min = Infinity;
    let max = -Infinity;
    for (let i = 0; i < data.length; i++) {
      const v = data[i];
      if (v < min) min = v;
      if (v > max) max = v;
    }
    const needSigmoid = min < 0 || max > 1;
    for (let i = 0; i < data.length; i++) {
      let v = data[i];
      if (needSigmoid) {
        v = 1 / (1 + Math.exp(-v));
      }
      const clamped = v < 0 ? 0 : v > 1 ? 1 : v;
      out[i] = Math.round(clamped * 255);
      sum += clamped;
    }
  }
  return {
    mask: out,
    confidence: out.length > 0 ? sum / out.length : 0,
  };
}

self.onmessage = async (ev: MessageEvent<IncomingMessage>) => {
  const msg = ev.data;
  try {
    if (msg.type === "dispose") {
      if (!msg.engine || msg.engine === "onnx-rmbg") rmbgPromise = null;
      if (!msg.engine || msg.engine === "onnx-sam") {
        samPromise = null;
        cachedSamFrameKey = null;
        cachedSamEmbeddings = null;
      }
      self.postMessage({ type: "disposed", requestId: msg.requestId });
      return;
    }

    if (msg.type === "init") {
      if (msg.engine === "onnx-rmbg") {
        await ensureRmbg(msg.device);
      } else {
        await ensureSam(msg.device);
      }
      self.postMessage({ type: "ready", requestId: msg.requestId, engine: msg.engine });
      return;
    }

    if (msg.type === "segment") {
      const t0 = performance.now();
      const rgba = new Uint8ClampedArray(msg.rgbaBuffer);
      const image = new RawImage(rgba, msg.width, msg.height, 4);

      if (msg.engine === "onnx-rmbg") {
        const { model, processor } = await ensureRmbg(msg.device);
        const { pixel_values } = await processor(image);
        const { output } = await model({ input: pixel_values });
        const maskTensor = output[0][0];
        const mh = maskTensor.dims[maskTensor.dims.length - 2] ?? msg.height;
        const mw = maskTensor.dims[maskTensor.dims.length - 1] ?? msg.width;
        const raw = maskTensor.data as Float32Array | Uint8Array;
        const { mask, confidence } = normalizeMaskFloatToUint8(raw);

        self.postMessage(
          {
            type: "result",
            requestId: msg.requestId,
            width: mw,
            height: mh,
            maskBuffer: mask.buffer,
            confidence,
            inferenceMs: performance.now() - t0,
          },
          { transfer: [mask.buffer] }
        );
        return;
      }

      // onnx-sam (SlimSAM point & box prompts with cached frame embeddings)
      const { model, processor } = await ensureSam(msg.device);
      const inputPoints: number[][][] = [[]];
      const inputLabels: number[][] = [[]];
      const inputBoxes: number[][][] = [];

      for (const prompt of msg.prompts ?? []) {
        if (prompt.type === "point") {
          for (const pt of prompt.points) {
            inputPoints[0].push([pt.x * msg.width, pt.y * msg.height]);
            inputLabels[0].push(pt.label);
          }
        } else if (prompt.type === "box") {
          const [x1, y1, x2, y2] = prompt.box;
          inputBoxes.push([[x1 * msg.width, y1 * msg.height, x2 * msg.width, y2 * msg.height]]);
        }
      }

      if (inputPoints[0].length === 0 && inputBoxes.length === 0) {
        // Default center point fallback when SAM is invoked with no explicit prompt
        inputPoints[0].push([msg.width * 0.5, msg.height * 0.5]);
        inputLabels[0].push(1);
      }

      const procOpts: Record<string, any> = {};
      if (inputPoints[0].length > 0) {
        procOpts.input_points = inputPoints;
        procOpts.input_labels = inputLabels;
      }
      if (inputBoxes.length > 0) {
        procOpts.input_boxes = inputBoxes;
      }

      const inputs = await processor(image, procOpts);
      if (cachedSamFrameKey !== msg.frameKey || !cachedSamEmbeddings) {
        cachedSamEmbeddings = await model.get_image_embeddings(inputs);
        cachedSamFrameKey = msg.frameKey;
      }

      const outputs = await model({
        ...inputs,
        ...cachedSamEmbeddings,
      });

      const masks = await processor.post_process_masks(
        outputs.pred_masks,
        inputs.original_sizes,
        inputs.reshaped_input_sizes
      );

      // Select highest-IoU mask from batch 0
      const iouScores: Float32Array | number[] = outputs.iou_scores?.data ?? [1];
      let bestIdx = 0;
      let bestScore = -Infinity;
      for (let i = 0; i < iouScores.length; i++) {
        if (iouScores[i] > bestScore) {
          bestScore = iouScores[i];
          bestIdx = i;
        }
      }

      const maskBatch = masks[0];
      const mh = maskBatch.dims[maskBatch.dims.length - 2] ?? msg.height;
      const mw = maskBatch.dims[maskBatch.dims.length - 1] ?? msg.width;
      const stride = mw * mh;
      const fullData = maskBatch.data as Float32Array | Uint8Array;
      const slice = fullData.subarray(bestIdx * stride, (bestIdx + 1) * stride);
      const { mask, confidence } = normalizeMaskFloatToUint8(slice);

      self.postMessage(
        {
          type: "result",
          requestId: msg.requestId,
          width: mw,
          height: mh,
          maskBuffer: mask.buffer,
          confidence,
          inferenceMs: performance.now() - t0,
        },
        { transfer: [mask.buffer] }
      );
    }
  } catch (err: any) {
    self.postMessage({
      type: "error",
      requestId: msg.requestId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
};
