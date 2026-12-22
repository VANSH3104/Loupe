import {
  computeMatteWindowRange,
  DEFAULT_MATTE_CACHE_MAX_BYTES,
  inferenceEdgeForResolutionKey,
  MatteCache,
  sanitizeMatteFps,
  timeSecToFrameIndex,
} from "@/lib/matting/matte-cache";
import { MATTING_PIPELINE_VERSION } from "@/lib/matting/types";
import { segmentationRegistry } from "./provider-registry";
import {
  hashSelectionPrompts,
  type SegmentationEngineId,
  type SelectionPrompt,
} from "./types";

export interface MatteAnalysisProgress {
  clipKey: string;
  status: "idle" | "analyzing" | "done" | "error";
  completed: number;
  total: number;
  percent: number;
  engineId?: string;
  error?: string;
}

export interface PreAnalyzeOptions {
  clipKey: string;
  sourceUrl: string;
  durationSec: number;
  fps?: number;
  centerTimeSec?: number;
  direction?: "forward" | "reverse";
  resolutionKey?: string;
  engineId?: SegmentationEngineId;
  prompts?: SelectionPrompt[];
  cache: MatteCache;
  onProgress?: (progress: MatteAnalysisProgress) => void;
}

const DEFAULT_MASK_RATE = 10;
const PROGRESS_THROTTLE_MS = 200;

function yieldMainThread(): Promise<void> {
  const sched = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
  if (sched && typeof sched.yield === "function") {
    return sched.yield();
  }
  if (typeof requestIdleCallback === "function") {
    return new Promise((resolve) => {
      requestIdleCallback(() => resolve(), { timeout: 16 });
    });
  }
  return new Promise((resolve) => setTimeout(resolve, 4));
}

function buildDirectionalOrder(
  centerFrame: number,
  startFrame: number,
  endFrame: number,
  direction: "forward" | "reverse"
): number[] {
  const order: number[] = [];
  if (direction === "reverse") {
    for (let f = centerFrame; f >= startFrame; f--) order.push(f);
    for (let f = centerFrame + 1; f <= endFrame; f++) order.push(f);
  } else {
    for (let f = centerFrame; f <= endFrame; f++) order.push(f);
    for (let f = centerFrame - 1; f >= startFrame; f--) order.push(f);
  }
  return order;
}

async function waitForVideoReady(videoEl: HTMLVideoElement, url: string, signal: AbortSignal): Promise<void> {
  if (!url.startsWith("blob:") && !url.startsWith("data:")) {
    videoEl.crossOrigin = "anonymous";
  }
  videoEl.muted = true;
  videoEl.playsInline = true;
  videoEl.preload = "auto";

  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      videoEl.removeEventListener("loadeddata", onReady);
      videoEl.removeEventListener("canplay", onReady);
      videoEl.removeEventListener("error", onErr);
      signal.removeEventListener("abort", onAbort);
      clearTimeout(timer);
    };
    const onReady = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };
    const onErr = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error("Video decode failed during matte pre-analysis"));
    };
    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error("Aborted"));
    };
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error("Timed out loading video for matte pre-analysis"));
    }, 10000);

    videoEl.addEventListener("loadeddata", onReady);
    videoEl.addEventListener("canplay", onReady);
    videoEl.addEventListener("error", onErr);
    signal.addEventListener("abort", onAbort, { once: true });

    videoEl.src = url;
    videoEl.load();
    if (videoEl.readyState >= 2) {
      onReady();
    }
  });
}

async function seekVideoExact(
  videoEl: HTMLVideoElement,
  timeSec: number,
  signal: AbortSignal
): Promise<void> {
  const target = Math.max(0, timeSec);
  if (Math.abs(videoEl.currentTime - target) < 0.002) return;

  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      videoEl.removeEventListener("seeked", onSeeked);
      signal.removeEventListener("abort", onAbort);
      clearTimeout(timer);
    };
    const onSeeked = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };
    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error("Aborted"));
    };
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(`Analyzer seek timed out at ${target.toFixed(3)}s`));
    }, 2000);

    videoEl.addEventListener("seeked", onSeeked);
    signal.addEventListener("abort", onAbort, { once: true });
    videoEl.currentTime = target;
  });

  if (Math.abs(videoEl.currentTime - target) > 0.05) {
    throw new Error(
      `Analyzer seek landed at ${videoEl.currentTime.toFixed(3)}s instead of ${target.toFixed(3)}s`
    );
  }
}

export class ClipMatteAnalyzer {
  private readonly activeJobs = new Map<string, AbortController>();

  cancel(clipKey?: string): void {
    if (!clipKey) {
      for (const ctrl of this.activeJobs.values()) ctrl.abort();
      this.activeJobs.clear();
      return;
    }
    const existing = this.activeJobs.get(clipKey);
    if (existing) {
      existing.abort();
      this.activeJobs.delete(clipKey);
    }
  }

  async analyzeClip(options: PreAnalyzeOptions): Promise<void> {
    const {
      clipKey,
      sourceUrl,
      durationSec,
      fps: rawFps,
      centerTimeSec = 0,
      direction = "forward",
      resolutionKey = "720p",
      engineId = "auto",
      prompts,
      cache,
      onProgress,
    } = options;

    this.cancel(clipKey);
    const controller = new AbortController();
    this.activeJobs.set(clipKey, controller);
    const { signal } = controller;

    const fps = sanitizeMatteFps(rawFps ?? DEFAULT_MASK_RATE);
    const totalClipFrames = Math.max(1, Math.ceil(Math.max(0.1, durationSec) * fps));
    const centerFrame = Math.min(totalClipFrames - 1, timeSecToFrameIndex(centerTimeSec, fps));

    // Size window from byte budget (assume ~64KB per 256x256 quantized mask)
    const estimatedBytesPerFrame = 64 * 1024;
    const maxWindowFrames = Math.max(
      30,
      Math.floor((cache.byteBudget || DEFAULT_MATTE_CACHE_MAX_BYTES) / estimatedBytesPerFrame)
    );
    const { startFrame, endFrame } = computeMatteWindowRange(
      centerFrame,
      totalClipFrames,
      maxWindowFrames,
      direction
    );
    cache.evictOutsideWindow(clipKey, startFrame, endFrame);

    const frameOrder = buildDirectionalOrder(centerFrame, startFrame, endFrame, direction);
    const promptHash = hashSelectionPrompts(prompts);
    const hasPointOrBox = Boolean(prompts?.some((p) => p.type === "point" || p.type === "box"));
    const effectiveEngine = hasPointOrBox ? "onnx-sam" : engineId;
    // Cache entries are keyed by the engine that produced them; probe every engine
    // this request can resolve to.
    const candidateEngines = segmentationRegistry.resolveEngineOrder(engineId, hasPointOrBox);

    const emit = (patch: Partial<MatteAnalysisProgress>) => {
      const completed = patch.completed ?? 0;
      const total = patch.total ?? frameOrder.length;
      onProgress?.({
        clipKey,
        status: "analyzing",
        completed,
        total,
        percent: total > 0 ? Math.min(100, Math.round((completed / total) * 100)) : 100,
        ...patch,
      });
    };

    emit({ status: "analyzing", completed: 0, total: frameOrder.length });

    let videoEl: HTMLVideoElement | null = null;
    try {
      const warmed = await segmentationRegistry.prewarm(effectiveEngine);
      if (signal.aborted) return;
      if (!warmed) {
        emit({ status: "error", completed: 0, total: frameOrder.length, error: "Segmentation engine unavailable" });
        return;
      }

      if (typeof document === "undefined") return;
      videoEl = document.createElement("video");
      await waitForVideoReady(videoEl, sourceUrl, signal);
      if (signal.aborted) return;

      const srcW = videoEl.videoWidth || 640;
      const srcH = videoEl.videoHeight || 360;
      const maxEdge = inferenceEdgeForResolutionKey(resolutionKey);
      const scale = Math.min(1, maxEdge / Math.max(srcW, srcH));
      const workW = Math.max(64, Math.round(srcW * scale));
      const workH = Math.max(64, Math.round(srcH * scale));

      const workCanvas = document.createElement("canvas");
      workCanvas.width = workW;
      workCanvas.height = workH;
      const workCtx = workCanvas.getContext("2d", { willReadFrequently: true });
      if (!workCtx) {
        emit({ status: "error", completed: 0, total: frameOrder.length, error: "2D canvas unavailable" });
        return;
      }

      let lastProgressAt = performance.now();
      let completed = 0;

      for (const frameIndex of frameOrder) {
        if (signal.aborted) return;

        if (cache.findFrame(clipKey, frameIndex, [resolutionKey], candidateEngines, promptHash)) {
          completed++;
          continue;
        }

        const targetTimeSec = frameIndex / fps;
        await seekVideoExact(videoEl, targetTimeSec, signal);
        if (signal.aborted) return;

        workCtx.drawImage(videoEl, 0, 0, workW, workH);
        const imgData = workCtx.getImageData(0, 0, workW, workH);

        const result = await segmentationRegistry.segmentWithFallback(
          {
            clipId: clipKey,
            frameIndex,
            sourcePtsSec: targetTimeSec,
            width: workW,
            height: workH,
            rgbaData: imgData.data,
            prompts,
          },
          effectiveEngine
        );
        if (signal.aborted) return;

        if (result) {
          const entryKey = cache.makeFrameKey(
            clipKey,
            frameIndex,
            resolutionKey,
            result.engineId,
            promptHash
          );
          cache.set(clipKey, entryKey, {
            maskData: result.mask,
            mw: result.width,
            mh: result.height,
            frameIndex,
            sourceTimeSec: targetTimeSec,
            fps,
            modelId: result.engineId,
            pipelineVersion: MATTING_PIPELINE_VERSION,
            resolutionKey,
            promptHash,
          });
        }

        completed++;
        const now = performance.now();
        if (now - lastProgressAt >= PROGRESS_THROTTLE_MS || completed === frameOrder.length) {
          lastProgressAt = now;
          emit({
            status: completed >= frameOrder.length ? "done" : "analyzing",
            completed,
            total: frameOrder.length,
            engineId: result?.engineId,
          });
        }

        await yieldMainThread();
      }

      if (!signal.aborted) {
        emit({ status: "done", completed: frameOrder.length, total: frameOrder.length });
      }
    } catch (err: any) {
      if (signal.aborted || err?.message === "Aborted") return;
      emit({
        status: "error",
        completed: 0,
        total: frameOrder.length,
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      if (videoEl) {
        videoEl.removeAttribute("src");
        videoEl.load();
      }
      if (this.activeJobs.get(clipKey) === controller) {
        this.activeJobs.delete(clipKey);
      }
    }
  }
}

export const clipMatteAnalyzer = new ClipMatteAnalyzer();
