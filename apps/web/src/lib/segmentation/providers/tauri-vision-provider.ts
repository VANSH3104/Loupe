import { invoke } from "@tauri-apps/api/core";
import { isDesktopApp } from "@/lib/platform";
import type {
  ISegmentationProvider,
  SegmentationFrameInput,
  SegmentationMaskResult,
} from "../types";

interface CachedMaskResponse {
  width: number;
  height: number;
  mask: number[];
  model_id: string;
  millis: number;
}

export interface VisionModelStatus {
  native_onnx_compiled: boolean;
  models_dir: string;
  rvm_installed: boolean;
  isnet_installed: boolean;
  slimsam_encoder_installed: boolean;
  slimsam_decoder_installed: boolean;
  /** Models `vision_segment_frame` can actually run in this build (e.g. ["rvm-mobilenetv3"]). */
  runnable_models?: string[];
}

/**
 * True only when the native backend can really segment a frame: the ONNX
 * feature is compiled in and a model it executes is installed. Installed but
 * unused models (IS-Net, SlimSAM) do not count.
 */
export function canRunNativeSegmentation(status: VisionModelStatus): boolean {
  if (!status.native_onnx_compiled) return false;
  if (Array.isArray(status.runnable_models)) return status.runnable_models.length > 0;
  return status.rvm_installed;
}

function describeError(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function resolveActiveProjectDir(): string | null {
  const w = globalThis as { __LOUPE_PROJECT_DIR__?: string; localStorage?: Storage };
  if (w.__LOUPE_PROJECT_DIR__) return w.__LOUPE_PROJECT_DIR__;
  try {
    return w.localStorage?.getItem("loupe_active_project_dir") || null;
  } catch (err) {
    // localStorage can throw (e.g. disabled storage); disk mask cache is then unavailable.
    console.warn("[tauri-vision] project dir lookup failed:", describeError(err));
    return null;
  }
}

export async function persistMaskToLoupeDiskCache(params: {
  mediaKey: string;
  sourcePtsSec: number;
  subject: "auto" | "person" | "object";
  modelId: string;
  width: number;
  height: number;
  mask: Uint8Array;
}): Promise<void> {
  if (!isDesktopApp()) return;
  const projectDir = resolveActiveProjectDir();
  if (!projectDir) return;
  const timeMs = Math.max(0, Math.round(params.sourcePtsSec * 1000));
  try {
    await invoke("vision_save_cached_mask", {
      projectDir,
      mediaKey: params.mediaKey,
      timeMs,
      subject: params.subject,
      modelId: params.modelId,
      width: params.width,
      height: params.height,
      mask: Array.from(params.mask),
    });
  } catch (err) {
    // Disk cache write is best-effort; inference already succeeded.
    console.warn("[tauri-vision] mask cache write failed:", describeError(err));
  }
}

export async function getMaskFromLoupeDiskCache(params: {
  mediaKey: string;
  sourcePtsSec: number;
  subject: "auto" | "person" | "object";
}): Promise<CachedMaskResponse | null> {
  if (!isDesktopApp()) return null;
  const projectDir = resolveActiveProjectDir();
  if (!projectDir) return null;
  const timeMs = Math.max(0, Math.round(params.sourcePtsSec * 1000));
  try {
    return await invoke<CachedMaskResponse | null>("vision_get_cached_mask", {
      projectDir,
      mediaKey: params.mediaKey,
      timeMs,
      subject: params.subject,
    });
  } catch (err) {
    console.warn("[tauri-vision] mask cache read failed:", describeError(err));
    return null;
  }
}

/**
 * Tauri Native ONNX Vision Provider (RVM + .loupe/cache/masks/ PNG store).
 * Checks disk cache first (10 FPS grid, 250ms reach) and runs native CoreML/DirectML
 * inference when compiled with `vision-onnx` + models installed.
 */
export class TauriNativeVisionProvider implements ISegmentationProvider {
  readonly id = "tauri-onnx" as const;
  readonly label = "Native HD Matting (CoreML / DirectML ONNX)";
  readonly supportsPointAndBox = false;

  private ready = false;
  private nativeCompiled = false;
  private hasModels = false;

  isReady(): boolean {
    return this.ready;
  }

  async initialize(): Promise<boolean> {
    if (!isDesktopApp()) return false;
    try {
      const status = await invoke<VisionModelStatus>("vision_model_status");
      this.nativeCompiled = status.native_onnx_compiled;
      this.hasModels = canRunNativeSegmentation(status);
      this.ready = true;
      return true;
    } catch (err) {
      console.warn("[tauri-vision] model status unavailable:", describeError(err));
      this.ready = false;
      return false;
    }
  }

  async segmentFrame(input: SegmentationFrameInput): Promise<SegmentationMaskResult | null> {
    if (!isDesktopApp()) return null;
    const t0 = performance.now();
    const projectDir = resolveActiveProjectDir();
    if (!projectDir) return null;
    const timeMs = Math.max(0, Math.round(input.sourcePtsSec * 1000));

    // 1. Always check `.loupe/cache/masks/` 10 FPS PNG store first
    const mediaKey = input.mediaKey ?? input.clipId;
    const cached = await getMaskFromLoupeDiskCache({
      mediaKey,
      sourcePtsSec: input.sourcePtsSec,
      subject: "auto",
    });
    if (cached && cached.mask.length === cached.width * cached.height) {
      const mask = new Uint8Array(cached.mask);
      let sum = 0;
      for (let i = 0; i < mask.length; i++) sum += mask[i] / 255;
      return {
        frameIndex: input.frameIndex,
        sourcePtsSec: input.sourcePtsSec,
        width: cached.width,
        height: cached.height,
        mask,
        confidence: mask.length > 0 ? sum / mask.length : 0,
        engineId: "tauri-onnx",
        inferenceMs: performance.now() - t0,
      };
    }

    // 2. Run native RVM inference if compiled & the model is present
    if (!this.nativeCompiled || !this.hasModels) {
      return null;
    }

    // Errors propagate to the registry, which records them and falls back.
    const res = await invoke<CachedMaskResponse>("vision_segment_frame", {
      projectDir,
      mediaKey,
      timeMs,
      subject: "auto",
      rgba: Array.from(input.rgbaData),
      width: input.width,
      height: input.height,
      resetState: input.frameIndex === 0,
    });
    const mask = new Uint8Array(res.mask);
    let sum = 0;
    for (let i = 0; i < mask.length; i++) sum += mask[i] / 255;
    return {
      frameIndex: input.frameIndex,
      sourcePtsSec: input.sourcePtsSec,
      width: res.width,
      height: res.height,
      mask,
      confidence: mask.length > 0 ? sum / mask.length : 0,
      engineId: "tauri-onnx",
      inferenceMs: performance.now() - t0,
    };
  }

  async dispose(): Promise<void> {
    this.ready = false;
  }
}
