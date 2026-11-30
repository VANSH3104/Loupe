/**
 * Browser-Based Subject Segmentation (Text Behind Person)
 *
 * Uses @mediapipe/tasks-vision ImageSegmenter in stateless IMAGE mode so it
 * works identically for still images, paused/scrubbed video frames, and live
 * playback without monotonic-timestamp lockups.
 */

import { FilesetResolver, ImageSegmenter } from "@mediapipe/tasks-vision";

const MEDIAPIPE_WASM_ROOT =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm";
const SELFIE_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite";

export type SegmentableSource = HTMLImageElement | HTMLVideoElement;

let segmenterPromise: Promise<{
  segmenter: ImageSegmenter;
  maskIndex: number;
  invert: boolean;
}> | null = null;
let lastSegmenterError: string | null = null;
let maskBufferCanvas: HTMLCanvasElement | null = null;
let lastSegmentedImageSrc: string | null = null;
let inFlight = false;

export function getSubjectSegmenterError(): string | null {
  return lastSegmenterError;
}

export function resetSubjectMaskCache(): void {
  lastSegmentedImageSrc = null;
}

function resolveForegroundChannel(labels: string[]): {
  maskIndex: number;
  invert: boolean;
} {
  const lower = labels.map((l) => l.toLowerCase());
  const fgIdx = lower.findIndex(
    (l) => l.includes("person") || l.includes("selfie") || l.includes("foreground")
  );
  if (fgIdx >= 0) {
    return { maskIndex: fgIdx, invert: false };
  }
  if (lower.length === 1 && lower[0].includes("background")) {
    return { maskIndex: 0, invert: true };
  }
  // Default 2-class models often place background at 0 and person at 1
  if (lower.length >= 2 && lower[0].includes("background")) {
    return { maskIndex: 1, invert: false };
  }
  return { maskIndex: 0, invert: false };
}

export async function getSubjectSegmenter(): Promise<{
  segmenter: ImageSegmenter;
  maskIndex: number;
  invert: boolean;
} | null> {
  if (typeof window === "undefined") return null;
  if (segmenterPromise) {
    try {
      return await segmenterPromise;
    } catch {
      return null;
    }
  }

  segmenterPromise = (async () => {
    try {
      const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_ROOT);
      const segmenter = await ImageSegmenter.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: SELFIE_MODEL_URL,
          delegate: "GPU",
        },
        runningMode: "IMAGE",
        outputCategoryMask: false,
        outputConfidenceMasks: true,
      });
      const labels = typeof segmenter.getLabels === "function" ? segmenter.getLabels() : [];
      const { maskIndex, invert } = resolveForegroundChannel(labels);
      lastSegmenterError = null;
      return { segmenter, maskIndex, invert };
    } catch (err) {
      lastSegmenterError =
        err instanceof Error ? err.message : "Could not initialize subject segmentation";
      segmenterPromise = null;
      throw err;
    }
  })();

  try {
    return await segmenterPromise;
  } catch {
    return null;
  }
}

/**
 * Pure compositing helper: writes the `(mw, mh)` confidence mask into
 * `maskCanvas` sized strictly to `(mw, mh)`, then draws the source media at
 * `(srcW, srcH)` onto `targetCanvas` and applies `destination-in` so the mask
 * upscales cleanly across the entire frame.
 */
export function composeForegroundCutout(
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  maskData: Float32Array,
  mw: number,
  mh: number,
  maskCanvas: HTMLCanvasElement,
  targetCanvas: HTMLCanvasElement,
  invertMask = false
): boolean {
  if (srcW <= 0 || srcH <= 0 || mw <= 0 || mh <= 0) return false;

  if (targetCanvas.width !== srcW || targetCanvas.height !== srcH) {
    targetCanvas.width = srcW;
    targetCanvas.height = srcH;
  }
  // Crucial: maskCanvas MUST match the mask's (mw, mh) dimensions so drawImage
  // bilinearly upscales it to (srcW, srcH) instead of clipping to top-left!
  if (maskCanvas.width !== mw || maskCanvas.height !== mh) {
    maskCanvas.width = mw;
    maskCanvas.height = mh;
  }

  const ctx = targetCanvas.getContext("2d");
  const maskCtx = maskCanvas.getContext("2d");
  if (!ctx || !maskCtx) return false;

  const imgData = maskCtx.createImageData(mw, mh);
  const px = imgData.data;
  const len = Math.min(maskData.length, mw * mh);
  for (let i = 0; i < len; i++) {
    const raw = invertMask ? 1 - maskData[i] : maskData[i];
    // Smoothstep feathering across 0.35..0.72 for crisp person edges without halo
    const t = raw <= 0.35 ? 0 : raw >= 0.72 ? 1 : (raw - 0.35) / 0.37;
    const smooth = t * t * (3 - 2 * t);
    const alpha = Math.round(smooth * 255);
    const o = i * 4;
    px[o] = 255;
    px[o + 1] = 255;
    px[o + 2] = 255;
    px[o + 3] = alpha;
  }

  maskCtx.putImageData(imgData, 0, 0);
  ctx.clearRect(0, 0, srcW, srcH);
  ctx.globalCompositeOperation = "source-over";
  ctx.drawImage(source, 0, 0, srcW, srcH);
  ctx.globalCompositeOperation = "destination-in";
  ctx.drawImage(maskCanvas, 0, 0, srcW, srcH);
  ctx.globalCompositeOperation = "source-over";
  return true;
}

function getSourceDimensions(source: SegmentableSource): { w: number; h: number; ready: boolean } {
  if (source instanceof HTMLVideoElement) {
    return {
      w: source.videoWidth,
      h: source.videoHeight,
      ready: source.readyState >= 2 && source.videoWidth > 0 && source.videoHeight > 0,
    };
  }
  return {
    w: source.naturalWidth,
    h: source.naturalHeight,
    ready: source.complete && source.naturalWidth > 0 && source.naturalHeight > 0,
  };
}

/**
 * Segments the foreground person from an `HTMLImageElement` or `HTMLVideoElement`
 * and composites ONLY the foreground person pixels onto `targetCanvas`.
 */
export async function renderForegroundPersonMask(
  source: SegmentableSource,
  targetCanvas: HTMLCanvasElement
): Promise<boolean> {
  const { w: srcW, h: srcH, ready } = getSourceDimensions(source);
  if (!ready) return false;

  // Still images only need segmentation once per image URL
  if (source instanceof HTMLImageElement && lastSegmentedImageSrc === source.src && targetCanvas.width === srcW && targetCanvas.height === srcH) {
    return true;
  }

  if (inFlight) return false;
  inFlight = true;

  try {
    const loaded = await getSubjectSegmenter();
    if (!loaded) return false;

    if (!maskBufferCanvas) {
      maskBufferCanvas = document.createElement("canvas");
    }

    let drewMask = false;
    loaded.segmenter.segment(source, (result) => {
      const masks = result.confidenceMasks;
      if (!masks || masks.length === 0) return;
      const idx = Math.min(loaded.maskIndex, masks.length - 1);
      const confidenceMask = masks[idx];
      if (!confidenceMask) return;

      const maskData = confidenceMask.getAsFloat32Array();
      drewMask = composeForegroundCutout(
        source,
        srcW,
        srcH,
        maskData,
        confidenceMask.width,
        confidenceMask.height,
        maskBufferCanvas!,
        targetCanvas,
        loaded.invert
      );
      if (drewMask && source instanceof HTMLImageElement) {
        lastSegmentedImageSrc = source.src;
      }
    });

    return drewMask;
  } catch (err) {
    lastSegmenterError = err instanceof Error ? err.message : String(err);
    return false;
  } finally {
    inFlight = false;
  }
}
