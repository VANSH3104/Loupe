/**
 * Maps a pointer position in client (viewport) pixels to normalized media
 * coordinates (0..1 across the clip's source frame), inverting the clip's real
 * CSS transform (pan / scale / rotation about its transform-origin) and its
 * object-fit letterboxing. Unlike getBoundingClientRect math, this stays exact
 * for rotated clips, whose bounding box is larger than the media.
 */

/** 2D affine CSS matrix (same layout as DOMMatrix a..f). */
export interface Affine2D {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

export const IDENTITY_AFFINE: Affine2D = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };

export interface MediaHitTestInput {
  clientX: number;
  clientY: number;
  /** Client-space rect of the element's untransformed layout box. */
  layoutRect: { left: number; top: number; width: number; height: number };
  /** Layout size in CSS px (offsetWidth / offsetHeight); ratio to layoutRect gives ancestor zoom. */
  layoutWidth: number;
  layoutHeight: number;
  /** The element's own CSS transform. */
  transform: Affine2D;
  /** transform-origin in CSS px, relative to the layout box. */
  origin: { x: number; y: number };
  /** Intrinsic media size; 0 when unknown (treated as fill). */
  naturalWidth: number;
  naturalHeight: number;
  objectFit: "contain" | "cover" | "fill";
}

export interface MediaHitTestResult {
  /** Normalized media coordinates, clamped to 0..1. */
  x: number;
  y: number;
  /** False when the pointer is outside the visible media. */
  inside: boolean;
  /** On-screen size of the media content in client px (for brush cursor sizing). */
  rectWidth: number;
  rectHeight: number;
}

function finiteOr(v: number, fallback: number): number {
  return Number.isFinite(v) ? v : fallback;
}

export function clientPointToMediaUv(input: MediaHitTestInput): MediaHitTestResult {
  const W = Math.max(1e-6, input.layoutWidth);
  const H = Math.max(1e-6, input.layoutHeight);
  const zoomX = input.layoutRect.width > 0 ? input.layoutRect.width / W : 1;
  const zoomY = input.layoutRect.height > 0 ? input.layoutRect.height / H : 1;

  // Pointer in the element's (pre-transform) CSS pixel frame.
  const px = (input.clientX - input.layoutRect.left) / zoomX;
  const py = (input.clientY - input.layoutRect.top) / zoomY;

  // CSS applies translate(origin) * M * translate(-origin): invert it.
  const { a, b, c, d, e, f } = input.transform;
  const det = a * d - b * c;
  let qx = px;
  let qy = py;
  if (Math.abs(det) > 1e-12) {
    const rx = px - input.origin.x - e;
    const ry = py - input.origin.y - f;
    qx = input.origin.x + (d * rx - c * ry) / det;
    qy = input.origin.y + (-b * rx + a * ry) / det;
  }

  // object-fit content box inside the layout box.
  let contentW = W;
  let contentH = H;
  if (input.naturalWidth > 0 && input.naturalHeight > 0 && input.objectFit !== "fill") {
    const sx = W / input.naturalWidth;
    const sy = H / input.naturalHeight;
    const s = input.objectFit === "cover" ? Math.max(sx, sy) : Math.min(sx, sy);
    contentW = input.naturalWidth * s;
    contentH = input.naturalHeight * s;
  }
  const offX = (W - contentW) / 2;
  const offY = (H - contentH) / 2;
  const u = finiteOr((qx - offX) / contentW, 0.5);
  const v = finiteOr((qy - offY) / contentH, 0.5);

  const scaleX = Math.hypot(a, b) || 1;
  const scaleY = Math.hypot(c, d) || 1;
  return {
    x: Math.max(0, Math.min(1, u)),
    y: Math.max(0, Math.min(1, v)),
    inside: u >= 0 && u <= 1 && v >= 0 && v <= 1,
    rectWidth: contentW * zoomX * scaleX,
    rectHeight: contentH * zoomY * scaleY,
  };
}

/** Parses a computed `transform-origin` ("12px 34px" or "12px 34px 0px"). */
export function parseTransformOrigin(value: string, width: number, height: number): { x: number; y: number } {
  const parts = value.trim().split(/\s+/).map((p) => parseFloat(p));
  const x = Number.isFinite(parts[0]) ? parts[0] : width / 2;
  const y = Number.isFinite(parts[1]) ? parts[1] : height / 2;
  return { x, y };
}
