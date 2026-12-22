import type {
  ISegmentationProvider,
  SegmentationFrameInput,
  SegmentationMaskResult,
} from "../types";

type OnnxEngineKind = "onnx-rmbg" | "onnx-sam";

interface PendingWorkerCall {
  resolve: (value: any) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

let sharedWorker: Worker | null = null;
const pendingCalls = new Map<string, PendingWorkerCall>();
let reqSeq = 0;

function getSharedWorker(): Worker | null {
  if (typeof Worker === "undefined") return null;
  if (!sharedWorker) {
    sharedWorker = new Worker(
      new URL("../segmentation.worker.ts", import.meta.url),
      { type: "module" }
    );
    sharedWorker.onmessage = (ev: MessageEvent<any>) => {
      const msg = ev.data;
      if (!msg?.requestId) return;
      const pending = pendingCalls.get(msg.requestId);
      if (!pending) return;
      clearTimeout(pending.timer);
      pendingCalls.delete(msg.requestId);
      if (msg.type === "error") {
        pending.reject(new Error(msg.error || "Segmentation worker error"));
      } else {
        pending.resolve(msg);
      }
    };
    sharedWorker.onerror = (err) => {
      for (const [id, pending] of pendingCalls.entries()) {
        clearTimeout(pending.timer);
        pending.reject(new Error(err.message || "Segmentation worker crashed"));
        pendingCalls.delete(id);
      }
      sharedWorker = null;
    };
  }
  return sharedWorker;
}

export async function detectPreferredOnnxDevice(): Promise<"webgpu" | "wasm"> {
  if (typeof navigator !== "undefined" && "gpu" in navigator) {
    try {
      const adapter = await (navigator as any).gpu?.requestAdapter?.();
      if (adapter) return "webgpu";
    } catch {
      // fall through to wasm
    }
  }
  return "wasm";
}

export class OnnxWorkerProvider implements ISegmentationProvider {
  readonly id: OnnxEngineKind;
  readonly label: string;
  readonly supportsPointAndBox: boolean;

  private ready = false;
  private initPromise: Promise<boolean> | null = null;
  private device: "webgpu" | "wasm" = "wasm";

  constructor(engine: OnnxEngineKind) {
    this.id = engine;
    if (engine === "onnx-sam") {
      this.label = "Any Object Click/Box (SlimSAM ONNX)";
      this.supportsPointAndBox = true;
    } else {
      this.label = "HD Auto Subject (RMBG ONNX)";
      this.supportsPointAndBox = false;
    }
  }

  isReady(): boolean {
    return this.ready;
  }

  async initialize(): Promise<boolean> {
    if (this.ready) return true;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      const worker = getSharedWorker();
      if (!worker) return false;
      this.device = await detectPreferredOnnxDevice();
      try {
        await this.callWorker(
          worker,
          {
            type: "init",
            engine: this.id,
            device: this.device,
          },
          [],
          60000
        );
        this.ready = true;
        return true;
      } catch {
        // Retry once with WASM if WebGPU failed
        if (this.device === "webgpu") {
          this.device = "wasm";
          try {
            await this.callWorker(
              worker,
              {
                type: "init",
                engine: this.id,
                device: "wasm",
              },
              [],
              60000
            );
            this.ready = true;
            return true;
          } catch {
            this.initPromise = null;
            return false;
          }
        }
        this.initPromise = null;
        return false;
      }
    })();

    return this.initPromise;
  }

  async segmentFrame(input: SegmentationFrameInput): Promise<SegmentationMaskResult | null> {
    const ok = await this.initialize();
    const worker = getSharedWorker();
    if (!ok || !worker) return null;

    const copy = new Uint8ClampedArray(input.rgbaData);
    const res = await this.callWorker(
      worker,
      {
        type: "segment",
        engine: this.id,
        device: this.device,
        frameKey: `${input.clipId}:${input.frameIndex}`,
        width: input.width,
        height: input.height,
        rgbaBuffer: copy.buffer,
        prompts: input.prompts,
      },
      [copy.buffer],
      30000
    );

    if (!res?.maskBuffer) return null;
    return {
      frameIndex: input.frameIndex,
      sourcePtsSec: input.sourcePtsSec,
      width: res.width,
      height: res.height,
      mask: new Uint8Array(res.maskBuffer),
      confidence: res.confidence ?? 0,
      engineId: this.id,
      inferenceMs: res.inferenceMs ?? 0,
    };
  }

  async dispose(): Promise<void> {
    const worker = getSharedWorker();
    if (worker) {
      try {
        await this.callWorker(
          worker,
          { type: "dispose", engine: this.id },
          [],
          5000
        );
      } catch {
        // ignore
      }
    }
    this.ready = false;
    this.initPromise = null;
  }

  private callWorker(
    worker: Worker,
    payload: Record<string, any>,
    transfer: Transferable[],
    timeoutMs: number
  ): Promise<any> {
    const requestId = `seg-${++reqSeq}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pendingCalls.delete(requestId);
        reject(new Error(`Segmentation worker timed out (${timeoutMs}ms)`));
      }, timeoutMs);
      pendingCalls.set(requestId, { resolve, reject, timer });
      worker.postMessage({ ...payload, requestId }, transfer);
    });
  }
}
