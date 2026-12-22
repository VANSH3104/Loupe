import {
  flattenComposition,
  type FlattenedVisualLayer,
} from "@/lib/elements/composition-flatten";
import { elementToTimelineClip } from "@/lib/elements/timeline-adapter";
import type { CreativeElement } from "@/lib/elements";

/**
 * CreativeElement overlays (shapes, images, standalone text) for the canvas export paths
 * (stream export and browser fallback). Geometry matches the native FFmpeg filtergraph:
 * each layer is centred on the output frame and offset by `worldTransform.x/y` pixels.
 */
export type ExportElementLayer = FlattenedVisualLayer & {
  elementType: "shape" | "image" | "text";
};

export interface ExportElementPlan {
  layers: ExportElementLayer[];
  /** Human-readable reasons the composition could not be flattened. Empty when valid. */
  problems: string[];
}

/** Key under which an image element's decoded source is resolved through `resolveMedia`. */
export function elementMediaKey(src: string): string {
  return `element-src:${src}`;
}

const RENDERABLE: ReadonlySet<string> = new Set(["shape", "image", "text"]);

/**
 * Elements the export must draw itself. Everything that converts to a timeline clip (video,
 * image, text, scene, stage) is already drawn from the clip list; drawing it again would
 * double it. Elements on hidden tracks are left out, as in the preview.
 */
export function selectOverlayElements(
  elements: readonly CreativeElement[] | undefined,
  hiddenTrackIds: ReadonlySet<string> = new Set()
): CreativeElement[] {
  return (elements ?? []).filter(
    (el) => elementToTimelineClip(el) === null && !(el.trackId && hiddenTrackIds.has(el.trackId))
  );
}

/** Flattens elements once per export into z-ordered, time-ranged layers. */
export function planExportElementLayers(
  elements: readonly CreativeElement[] | undefined,
  size: { width: number; height: number; fps: number }
): ExportElementPlan {
  if (!elements || elements.length === 0) return { layers: [], problems: [] };
  const flat = flattenComposition(elements, size);
  const problems = [
    ...flat.errors,
    ...flat.missingAssets.map((m) => `${m.elementId}: ${m.reason}`),
    ...flat.unsupportedElements.map((u) => `${u.elementId} (${u.type}): ${u.reason}`),
  ];
  const layers = flat.visualLayers
    .filter((l): l is ExportElementLayer => RENDERABLE.has(l.elementType))
    .sort((a, b) => a.zOrder - b.zOrder);
  return { layers, problems };
}

/** Layers visible at `timeSec`, in ascending z-order. */
export function selectActiveElementLayers(
  layers: readonly ExportElementLayer[],
  timeSec: number
): ExportElementLayer[] {
  return layers.filter((l) => timeSec >= l.start && timeSec < l.start + l.duration);
}

/** Opacity including the layer's fade-in/fade-out envelope at `timeSec`. */
export function computeElementAlpha(layer: ExportElementLayer, timeSec: number): number {
  const local = timeSec - layer.start;
  let env = 1;
  if (layer.fadeIn && layer.fadeIn > 0 && local < layer.fadeIn) {
    env = Math.min(env, Math.max(0, local / layer.fadeIn));
  }
  const remaining = layer.duration - local;
  if (layer.fadeOut && layer.fadeOut > 0 && remaining < layer.fadeOut) {
    env = Math.min(env, Math.max(0, remaining / layer.fadeOut));
  }
  const base = Number.isFinite(layer.opacity) ? layer.opacity : 1;
  return Math.max(0, Math.min(1, base * env));
}

function positiveOr(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback;
}

/** Image draw size inside a W*scaleX x H*scaleY box, following the native fit modes. */
export function fitImageSize(
  natural: { width: number; height: number },
  box: { width: number; height: number },
  fit: "contain" | "cover" | "fill" | undefined
): { width: number; height: number } {
  if (fit === "fill" || natural.width <= 0 || natural.height <= 0) return box;
  const ratio =
    fit === "cover"
      ? Math.max(box.width / natural.width, box.height / natural.height)
      : Math.min(box.width / natural.width, box.height / natural.height);
  return { width: natural.width * ratio, height: natural.height * ratio };
}

function drawShape(ctx: CanvasRenderingContext2D, layer: ExportElementLayer): void {
  const sx = positiveOr(layer.worldTransform.scaleX, 1);
  const sy = positiveOr(layer.worldTransform.scaleY, 1);
  const width = positiveOr(layer.width, 100) * sx;
  const height = positiveOr(layer.height, 100) * sy;
  ctx.beginPath();
  if (layer.shapeKind === "ellipse") {
    ctx.ellipse(0, 0, width / 2, height / 2, 0, 0, Math.PI * 2);
  } else {
    const radius = Math.min(Math.max(0, layer.cornerRadius ?? 0), width / 2, height / 2);
    ctx.roundRect(-width / 2, -height / 2, width, height, radius);
  }
  if (layer.fill) {
    ctx.fillStyle = layer.fill;
    ctx.fill();
  }
  if (layer.stroke && (layer.strokeWidth ?? 0) > 0) {
    ctx.strokeStyle = layer.stroke;
    ctx.lineWidth = layer.strokeWidth ?? 1;
    ctx.stroke();
  }
}

function drawImageLayer(
  ctx: CanvasRenderingContext2D,
  layer: ExportElementLayer,
  w: number,
  h: number,
  image: CanvasImageSource & { naturalWidth?: number; naturalHeight?: number; width: number; height: number }
): void {
  const box = {
    width: w * positiveOr(layer.worldTransform.scaleX, 1),
    height: h * positiveOr(layer.worldTransform.scaleY, 1),
  };
  const natural = {
    width: image.naturalWidth ?? image.width,
    height: image.naturalHeight ?? image.height,
  };
  const size = fitImageSize(natural, box, layer.fit);
  if (layer.fit === "cover") {
    ctx.beginPath();
    ctx.rect(-box.width / 2, -box.height / 2, box.width, box.height);
    ctx.clip();
  }
  ctx.drawImage(image, -size.width / 2, -size.height / 2, size.width, size.height);
}

function drawText(ctx: CanvasRenderingContext2D, layer: ExportElementLayer, w: number): void {
  const text = (layer.text ?? "").trim();
  if (!text) return;
  const sy = positiveOr(layer.worldTransform.scaleY, 0.1);
  const fontSize = Math.max(8, Math.min(240, positiveOr(layer.fontSize, 48) * sy));
  const family = layer.fontFamily?.trim() || "Inter, Arial, sans-serif";
  ctx.font = `${layer.fontWeight ?? 400} ${fontSize}px ${family}`;
  ctx.textBaseline = "middle";
  const align = layer.textAlign === "left" || layer.textAlign === "right" ? layer.textAlign : "center";
  // Native drawtext anchors left/right text 16px from the frame edge, centred text on centre.
  const anchorX = align === "left" ? -w / 2 + 16 : align === "right" ? w / 2 - 16 : 0;
  ctx.textAlign = align;
  if (layer.backgroundColor) {
    const metrics = ctx.measureText(text);
    const left =
      align === "left" ? anchorX : align === "right" ? anchorX - metrics.width : -metrics.width / 2;
    const pad = fontSize * 0.25;
    ctx.fillStyle = layer.backgroundColor;
    ctx.fillRect(left - pad, -fontSize / 2 - pad, metrics.width + pad * 2, fontSize + pad * 2);
  }
  ctx.fillStyle = layer.color || "#ffffff";
  ctx.fillText(text, anchorX, 0);
}

/**
 * Draws the given (already time-filtered) element layers onto `ctx` in order.
 * `resolveImage` returns a decoded image for an image layer's `src`, or null if it failed to
 * load; missing images are reported through `onMissingImage` instead of being dropped silently.
 */
export function drawExportElementLayers(
  ctx: CanvasRenderingContext2D,
  layers: readonly ExportElementLayer[],
  timeSec: number,
  size: { width: number; height: number },
  resolveImage: (src: string) => HTMLImageElement | ImageBitmap | null,
  onMissingImage?: (layer: ExportElementLayer) => void
): void {
  const { width: w, height: h } = size;
  for (const layer of layers) {
    const alpha = computeElementAlpha(layer, timeSec);
    if (alpha <= 0) continue;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(w / 2 + (layer.worldTransform.x || 0), h / 2 + (layer.worldTransform.y || 0));
    const rotation = layer.worldTransform.rotation || 0;
    if (rotation) ctx.rotate((rotation * Math.PI) / 180);
    if (layer.elementType === "shape") {
      drawShape(ctx, layer);
    } else if (layer.elementType === "image") {
      const image = layer.src ? resolveImage(layer.src) : null;
      if (image) {
        drawImageLayer(ctx, layer, w, h, image);
      } else {
        onMissingImage?.(layer);
      }
    } else {
      drawText(ctx, layer, w);
    }
    ctx.restore();
  }
}
