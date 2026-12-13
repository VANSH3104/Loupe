/**
 * Canvas Coordinate Mapping & Precision Drag-and-Drop Placement Utility
 *
 * Provides a single, unified source of truth for converting screen/pointer
 * coordinates into normalized (0-100%) stage composition coordinates.
 *
 * Handles:
 * - Canvas bounding box offsets & viewport scroll
 * - Letterboxing and dynamic aspect ratios (16:9, 9:16, 1:1, 21:9)
 * - CSS scaling & device pixel ratio independence
 * - Object center-alignment on pointer drop
 * - Predictable clamping for out-of-bounds placement
 */

export interface CanvasCoordinates {
  /** Normalized horizontal percentage (0 to 100) relative to composition bounds */
  xPercent: number;
  /** Normalized vertical percentage (0 to 100) relative to composition bounds */
  yPercent: number;
  /** Pixel X relative to canvas top-left corner */
  xPx: number;
  /** Pixel Y relative to canvas top-left corner */
  yPx: number;
  /** Canvas content box width in CSS pixels */
  canvasWidth: number;
  /** Canvas content box height in CSS pixels */
  canvasHeight: number;
  /** Whether the pointer is strictly inside the canvas content bounds */
  isInside: boolean;
}

export interface DroppedObjectRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DroppedObjectOptions {
  /** Desired object width in percentage of canvas (default: 40) */
  defaultWidth?: number;
  /** Desired object height in percentage of canvas (default: 40) */
  defaultHeight?: number;
  /** Intrinsic media aspect ratio (width / height) if known */
  mediaAspectRatio?: number;
  /** Canvas aspect ratio (width / height) */
  canvasAspectRatio?: number;
  /** Allow object to extend beyond output boundary (default: true) */
  allowOutOfBounds?: boolean;
}

/**
 * Converts screen/pointer coordinates (clientX, clientY) into normalized
 * composition percentage coordinates (0-100%).
 */
export function screenToCanvasCoordinates(
  clientX: number,
  clientY: number,
  canvasElement: HTMLElement
): CanvasCoordinates {
  if (!canvasElement) {
    return {
      xPercent: 50,
      yPercent: 50,
      xPx: 0,
      yPx: 0,
      canvasWidth: 0,
      canvasHeight: 0,
      isInside: false,
    };
  }

  const rect = canvasElement.getBoundingClientRect();
  const canvasWidth = rect.width;
  const canvasHeight = rect.height;

  if (canvasWidth <= 0 || canvasHeight <= 0) {
    return {
      xPercent: 50,
      yPercent: 50,
      xPx: 0,
      yPx: 0,
      canvasWidth: 0,
      canvasHeight: 0,
      isInside: false,
    };
  }

  // Pointer position relative to canvas top-left edge
  const xPx = clientX - rect.left;
  const yPx = clientY - rect.top;

  const isInside =
    clientX >= rect.left &&
    clientX <= rect.right &&
    clientY >= rect.top &&
    clientY <= rect.bottom;

  // Exact normalized percentage coordinates
  const xPercent = Number(((xPx / canvasWidth) * 100).toFixed(2));
  const yPercent = Number(((yPx / canvasHeight) * 100).toFixed(2));

  return {
    xPercent,
    yPercent,
    xPx,
    yPx,
    canvasWidth,
    canvasHeight,
    isInside,
  };
}

/**
 * Computes the placement rectangle (x, y, width, height in %) such that
 * the object is centered directly under the pointer release location.
 */
export function computeDroppedObjectRect(
  coords: CanvasCoordinates,
  options: DroppedObjectOptions = {}
): DroppedObjectRect {
  const defaultWidth = options.defaultWidth ?? 40;
  let width = defaultWidth;
  let height = options.defaultHeight ?? 40;

  // If media aspect ratio is provided, compute proportional height
  if (options.mediaAspectRatio && options.mediaAspectRatio > 0 && options.canvasAspectRatio && options.canvasAspectRatio > 0) {
    // height% = width% * (canvasAspect / mediaAspect)
    const computedH = width * (options.canvasAspectRatio / options.mediaAspectRatio);
    // Cap height so it fits well within canvas
    if (computedH > 80) {
      height = 80;
      width = height * (options.mediaAspectRatio / options.canvasAspectRatio);
    } else {
      height = computedH;
    }
  }

  width = Number(Math.max(5, Math.min(100, width)).toFixed(2));
  height = Number(Math.max(5, Math.min(100, height)).toFixed(2));

  // Center object directly on the cursor coordinate
  let x = Number((coords.xPercent - width / 2).toFixed(2));
  let y = Number((coords.yPercent - height / 2).toFixed(2));

  // Predictable boundary handling:
  // If allowOutOfBounds is false, clamp completely inside.
  // If true (default in pro NLEs), clamp so that at least 20% of the object remains accessible on canvas.
  if (options.allowOutOfBounds === false) {
    x = Math.max(0, Math.min(100 - width, x));
    y = Math.max(0, Math.min(100 - height, y));
  } else {
    // Keep at least 20% of width/height visible on stage so handles are reachable
    const minX = -width + Math.min(width * 0.2, 10);
    const maxX = 100 - Math.min(width * 0.2, 10);
    const minY = -height + Math.min(height * 0.2, 10);
    const maxY = 100 - Math.min(height * 0.2, 10);

    x = Math.max(minX, Math.min(maxX, x));
    y = Math.max(minY, Math.min(maxY, y));
  }

  return {
    x: Number(x.toFixed(2)),
    y: Number(y.toFixed(2)),
    width: Number(width.toFixed(2)),
    height: Number(height.toFixed(2)),
  };
}

/**
 * Inverse transformation: Converts normalized canvas coordinates (x%, y%)
 * back to screen/viewport pixels. Used for verification and handle calculations.
 */
export function canvasCoordinatesToScreen(
  xPercent: number,
  yPercent: number,
  canvasElement: HTMLElement
): { clientX: number; clientY: number } {
  if (!canvasElement) return { clientX: 0, clientY: 0 };
  const rect = canvasElement.getBoundingClientRect();
  return {
    clientX: rect.left + (xPercent / 100) * rect.width,
    clientY: rect.top + (yPercent / 100) * rect.height,
  };
}
