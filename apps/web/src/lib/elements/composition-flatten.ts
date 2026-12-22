import { orderElements, traverseComposition, validateHierarchy } from "./composition-hierarchy";
import { defaultElementRegistry, ElementTypeRegistry } from "./element-registry";
import type {
  AudioElement,
  CreativeElement,
  CustomElement,
  ElementTransform,
  ImageElement,
  ShapeElement,
  TextElement,
  VideoElement,
} from "./element-types";

export interface FlattenOptions {
  width: number;
  height: number;
  fps: number;
  totalDuration?: number;
  registry?: ElementTypeRegistry;
  /** When provided in browser/Node with an exists check, verifies referenced media paths. */
  mediaExists?: (pathOrUrl: string) => boolean;
}

export interface FlattenedVisualLayer {
  id: string;
  elementType: "video" | "image" | "shape" | "text" | "custom";
  name: string;
  start: number;
  duration: number;
  zOrder: number;
  worldTransform: ElementTransform;
  opacity: number;
  contentHash: string;
  // Video / Image source fields
  src?: string;
  sourceStart?: number;
  playbackRate?: number;
  fit?: "contain" | "cover" | "fill";
  colorGrade?: VideoElement["colorGrade"];
  crop?: VideoElement["crop"];
  mirror?: VideoElement["mirror"];
  volume?: number;
  muted?: boolean;
  fadeIn?: number;
  fadeOut?: number;
  // Shape fields
  shapeKind?: ShapeElement["shapeKind"];
  width?: number;
  height?: number;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  cornerRadius?: number;
  svgMarkup?: string;
  // Text fields
  text?: string;
  fontFamily?: string;
  fontSize?: number;
  fontWeight?: number;
  color?: string;
  backgroundColor?: string;
  textAlign?: TextElement["textAlign"];
}

export interface FlattenedAudioLayer {
  id: string;
  name: string;
  src: string;
  start: number;
  duration: number;
  sourceStart: number;
  volume: number;
  muted: boolean;
  fadeIn?: number;
  fadeOut?: number;
}

export interface FlattenedExportPlan {
  valid: boolean;
  width: number;
  height: number;
  fps: number;
  totalDuration: number;
  visualLayers: FlattenedVisualLayer[];
  audioLayers: FlattenedAudioLayer[];
  skippedDisabledIds: string[];
  skippedOutOfRangeIds?: string[];
  missingAssets: Array<{ elementId: string; type: string; src: string; reason: string }>;
  unsupportedElements: Array<{ elementId: string; type: string; reason: string }>;
  errors: string[];
}

function escapeXml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * Deterministic 32-bit FNV-1a hex hash for caching flattened render assets.
 */
export function hashRenderPayload(input: unknown): string {
  const str = JSON.stringify(input);
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

export function generateShapeSvg(shape: ShapeElement): string {
  const w = Math.max(1, Math.round(shape.width));
  const h = Math.max(1, Math.round(shape.height));
  const sw = Math.max(0, shape.strokeWidth);
  const strokeAttr = shape.stroke && sw > 0 ? escapeXml(shape.stroke) : "none";
  const fillAttr = escapeXml(shape.fill);

  if (shape.shapeKind === "ellipse") {
    const rx = Math.max(0.5, w / 2 - sw / 2);
    const ry = Math.max(0.5, h / 2 - sw / 2);
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><ellipse cx="${w / 2}" cy="${h / 2}" rx="${rx}" ry="${ry}" fill="${fillAttr}" stroke="${strokeAttr}" stroke-width="${sw}"/></svg>`;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect x="${sw / 2}" y="${sw / 2}" width="${Math.max(1, w - sw)}" height="${Math.max(1, h - sw)}" rx="${Math.max(0, shape.cornerRadius)}" fill="${fillAttr}" stroke="${strokeAttr}" stroke-width="${sw}"/></svg>`;
}

export function generateTextSvg(text: TextElement, canvasWidth: number, canvasHeight: number): string {
  const anchor =
    text.textAlign === "left" ? "start" : text.textAlign === "right" ? "end" : "middle";
  const x =
    text.textAlign === "left"
      ? 16
      : text.textAlign === "right"
        ? canvasWidth - 16
        : canvasWidth / 2;
  const y = canvasHeight / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${canvasWidth}" height="${canvasHeight}" viewBox="0 0 ${canvasWidth} ${canvasHeight}"><text x="${x}" y="${y}" font-family="${escapeXml(text.fontFamily)}" font-size="${text.fontSize}" font-weight="${text.fontWeight}" fill="${escapeXml(text.color)}" text-anchor="${anchor}" dominant-baseline="middle">${escapeXml(text.text)}</text></svg>`;
}

/**
 * Computes root-mean-square normalized pixel error [0..1] between two equal-length RGBA buffers.
 * Used for deterministic preview/export frame parity assertions.
 */
export function computeRgbaFrameRmse(a: Uint8Array, b: Uint8Array): number {
  if (a.length !== b.length || a.length === 0) {
    throw new Error(`Frame buffer length mismatch (${a.length} vs ${b.length})`);
  }
  let sumSq = 0;
  for (let i = 0; i < a.length; i += 1) {
    const diff = (a[i] - b[i]) / 255;
    sumSq += diff * diff;
  }
  return Math.sqrt(sumSq / a.length);
}

/**
 * Deterministically flattens a hierarchical CreativeElement[] tree (including
 * nested groups and compositions) into ordered visual/audio export layers.
 */
export function flattenComposition(
  elements: readonly CreativeElement[],
  options: FlattenOptions
): FlattenedExportPlan {
  const registry = options.registry ?? defaultElementRegistry;
  const errors: string[] = [];
  const skippedDisabledIds: string[] = [];
  const skippedOutOfRangeIds: string[] = [];
  const missingAssets: FlattenedExportPlan["missingAssets"] = [];
  const unsupportedElements: FlattenedExportPlan["unsupportedElements"] = [];
  const visualLayers: FlattenedVisualLayer[] = [];
  const audioLayers: FlattenedAudioLayer[] = [];

  if (!Number.isFinite(options.width) || options.width <= 0 || !Number.isFinite(options.height) || options.height <= 0) {
    errors.push(`Invalid composition dimensions: ${options.width}x${options.height}`);
  }
  if (!Number.isFinite(options.fps) || options.fps <= 0) {
    errors.push(`Invalid composition fps: ${options.fps}`);
  }

  for (const el of elements) {
    const val = registry.validate(el);
    for (const issue of val.issues) {
      if (issue.severity === "error") {
        errors.push(`[${issue.elementId}] ${issue.field}: ${issue.message}`);
      }
    }
  }

  const hierarchyIssues = validateHierarchy(elements, registry);
  for (const issue of hierarchyIssues) {
    if (issue.severity === "error") {
      errors.push(`[${issue.elementId}] ${issue.field}: ${issue.message}`);
    }
  }

  if (errors.length > 0) {
    return {
      valid: false,
      width: options.width,
      height: options.height,
      fps: options.fps,
      totalDuration: options.totalDuration ?? 0,
      visualLayers: [],
      audioLayers: [],
      skippedDisabledIds,
      missingAssets,
      unsupportedElements,
      errors,
    };
  }

  const ordered = orderElements(elements);
  const nodes = traverseComposition(ordered);
  let maxEnd = 0;

  for (let idx = 0; idx < nodes.length; idx += 1) {
    const node = nodes[idx];
    const el = node.element;

    if (!node.effectiveEnabled || node.effectiveOpacity <= 0) {
      skippedDisabledIds.push(el.id);
      continue;
    }

    if (el.type === "group" || el.type === "composition") {
      // Container nodes have their transforms, enabled state, timing window, and opacity
      // propagated to their children during traversal.
      continue;
    }

    if (node.effectiveDuration <= 0) {
      skippedOutOfRangeIds.push(el.id);
      continue;
    }

    const effStart = node.effectiveStart;
    const effDuration = node.effectiveDuration;
    maxEnd = Math.max(maxEnd, effStart + effDuration);

    if (el.type === "video") {
      const v = el as VideoElement;
      if (!v.src || (options.mediaExists && !options.mediaExists(v.src))) {
        missingAssets.push({
          elementId: v.id,
          type: "video",
          src: v.src ?? "",
          reason: "Video element is missing an accessible media file path.",
        });
        continue;
      }
      visualLayers.push({
        id: v.id,
        elementType: "video",
        name: v.name,
        start: effStart,
        duration: effDuration,
        zOrder: el.layer,
        worldTransform: node.worldTransform,
        opacity: node.effectiveOpacity,
        src: v.src,
        sourceStart: v.sourceStart,
        playbackRate: v.playbackRate,
        colorGrade: v.colorGrade,
        crop: v.crop,
        mirror: v.mirror,
        volume: v.volume,
        muted: v.muted,
        fadeIn: v.fadeIn,
        fadeOut: v.fadeOut,
        contentHash: hashRenderPayload({ type: "video", src: v.src, s: v.sourceStart, d: effDuration, r: node.worldTransform.rotation }),
      });
      if (!v.muted && v.volume > 0) {
        audioLayers.push({
          id: `${v.id}-audio`,
          name: `${v.name} (Audio)`,
          src: v.src,
          start: effStart,
          duration: effDuration,
          sourceStart: v.sourceStart,
          volume: v.volume,
          muted: false,
          fadeIn: v.fadeIn,
          fadeOut: v.fadeOut,
        });
      }
    } else if (el.type === "audio") {
      const a = el as AudioElement;
      if (!a.src || (options.mediaExists && !options.mediaExists(a.src))) {
        missingAssets.push({
          elementId: a.id,
          type: "audio",
          src: a.src ?? "",
          reason: "Audio element is missing an accessible media file path.",
        });
        continue;
      }
      if (!a.muted) {
        audioLayers.push({
          id: a.id,
          name: a.name,
          src: a.src,
          start: effStart,
          duration: effDuration,
          sourceStart: a.sourceStart,
          volume: a.volume,
          muted: false,
          fadeIn: a.fadeIn,
          fadeOut: a.fadeOut,
        });
      }
    } else if (el.type === "image") {
      const img = el as ImageElement;
      if (!img.src || (options.mediaExists && !options.mediaExists(img.src))) {
        missingAssets.push({
          elementId: img.id,
          type: "image",
          src: img.src ?? "",
          reason: "Image element is missing an accessible image file path.",
        });
        continue;
      }
      visualLayers.push({
        id: img.id,
        elementType: "image",
        name: img.name,
        start: effStart,
        duration: effDuration,
        zOrder: el.layer,
        worldTransform: node.worldTransform,
        opacity: node.effectiveOpacity,
        src: img.src,
        fit: img.fit,
        fadeIn: img.fadeIn,
        fadeOut: img.fadeOut,
        contentHash: hashRenderPayload({ type: "image", src: img.src, fit: img.fit, r: node.worldTransform.rotation }),
      });
    } else if (el.type === "shape") {
      const s = el as ShapeElement;
      if (s.shapeKind !== "rectangle" && s.shapeKind !== "ellipse") {
        unsupportedElements.push({
          elementId: s.id,
          type: `shape:${s.shapeKind}`,
          reason: `Shape kind "${s.shapeKind}" is not supported for native export rasterization (only rectangle and ellipse are supported).`,
        });
        continue;
      }
      const svgMarkup = generateShapeSvg(s);
      visualLayers.push({
        id: s.id,
        elementType: "shape",
        name: s.name,
        start: effStart,
        duration: effDuration,
        zOrder: el.layer,
        worldTransform: node.worldTransform,
        opacity: node.effectiveOpacity,
        shapeKind: s.shapeKind,
        width: s.width,
        height: s.height,
        fill: s.fill,
        stroke: s.stroke,
        strokeWidth: s.strokeWidth,
        cornerRadius: s.cornerRadius,
        svgMarkup,
        contentHash: hashRenderPayload({
          type: "shape",
          shapeKind: s.shapeKind,
          w: s.width,
          h: s.height,
          fill: s.fill,
          stroke: s.stroke,
          sw: s.strokeWidth,
          r: s.cornerRadius,
          rot: node.worldTransform.rotation,
        }),
      });
    } else if (el.type === "text") {
      const t = el as TextElement;
      const svgMarkup = generateTextSvg(t, options.width, options.height);
      visualLayers.push({
        id: t.id,
        elementType: "text",
        name: t.name,
        start: effStart,
        duration: effDuration,
        zOrder: el.layer,
        worldTransform: node.worldTransform,
        opacity: node.effectiveOpacity,
        text: t.text,
        fontFamily: t.fontFamily,
        fontSize: t.fontSize,
        fontWeight: t.fontWeight,
        color: t.color,
        backgroundColor: t.backgroundColor,
        textAlign: t.textAlign,
        fadeIn: t.fadeIn,
        fadeOut: t.fadeOut,
        svgMarkup,
        contentHash: hashRenderPayload({
          type: "text",
          text: t.text,
          font: t.fontFamily,
          size: t.fontSize,
          color: t.color,
          align: t.textAlign,
        }),
      });
    } else if (el.type === "effect") {
      // Effect / shader / adjustment / transition layers are composited by UnifiedWebGLCompositor
      // and forwarded to native export without blocking preflight.
      continue;
    } else if (el.type === "custom" && (el as CustomElement).customKind === "scene") {
      // Scene nodes are software-composited in preview/export without blocking preflight.
      visualLayers.push({
        id: el.id,
        elementType: "custom",
        name: el.name,
        start: effStart,
        duration: effDuration,
        zOrder: el.layer,
        worldTransform: node.worldTransform,
        opacity: node.effectiveOpacity,
        contentHash: hashRenderPayload({
          type: "scene",
          payload: (el as CustomElement).payload,
        }),
      });
    } else {
      const caps = registry.getCapabilities(el.type);
      unsupportedElements.push({
        elementId: el.id,
        type: el.type,
        reason:
          caps.exportNotes ??
          `Element type "${el.type}" cannot be flattened for native FFmpeg export.`,
      });
    }
  }

  visualLayers.sort((a, b) => {
    if (a.zOrder !== b.zOrder) return a.zOrder - b.zOrder;
    if (a.start !== b.start) return a.start - b.start;
    return a.id.localeCompare(b.id);
  });

  const totalDuration = Math.max(options.totalDuration ?? 0, maxEnd);
  const valid =
    errors.length === 0 &&
    missingAssets.length === 0 &&
    unsupportedElements.length === 0;

  return {
    valid,
    width: options.width,
    height: options.height,
    fps: options.fps,
    totalDuration,
    visualLayers,
    audioLayers,
    skippedDisabledIds,
    skippedOutOfRangeIds,
    missingAssets,
    unsupportedElements,
    errors,
  };
}
