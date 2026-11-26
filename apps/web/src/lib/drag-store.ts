import type { UploadedMedia } from "@/types/editor";

export interface DragGhostState {
  media: UploadedMedia;
  x: number;
  y: number;
  isOverTimeline: boolean;
  targetTrackId?: string | null;
  isOverCanvas?: boolean;
  canvasX?: number;
  canvasY?: number;
}

type DragListener = (state: DragGhostState | null) => void;

let activeDraggedMedia: UploadedMedia | null = null;
let clearTimer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<DragListener>();

function notify(state: DragGhostState | null) {
  listeners.forEach((l) => l(state));
}

export function subscribeDragGhost(listener: DragListener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * HTML5 In-Memory Store
 */
export function setGlobalDraggedMedia(media: UploadedMedia | null) {
  if (clearTimer) {
    clearTimeout(clearTimer);
    clearTimer = null;
  }
  activeDraggedMedia = media;
  if (typeof window !== "undefined") {
    (window as any).__ACTIVE_DRAG_MEDIA__ = media;
  }
}

export function getGlobalDraggedMedia(): UploadedMedia | null {
  if (activeDraggedMedia) return activeDraggedMedia;
  if (typeof window !== "undefined" && (window as any).__ACTIVE_DRAG_MEDIA__) {
    return (window as any).__ACTIVE_DRAG_MEDIA__;
  }
  return null;
}

export function scheduleClearDraggedMedia(delayMs = 1500) {
  if (clearTimer) {
    clearTimeout(clearTimer);
  }
  clearTimer = setTimeout(() => {
    activeDraggedMedia = null;
    if (typeof window !== "undefined") {
      (window as any).__ACTIVE_DRAG_MEDIA__ = null;
    }
    clearTimer = null;
  }, delayMs);
}

export function clearGlobalDraggedMedia() {
  if (clearTimer) {
    clearTimeout(clearTimer);
    clearTimer = null;
  }
  activeDraggedMedia = null;
  if (typeof window !== "undefined") {
    (window as any).__ACTIVE_DRAG_MEDIA__ = null;
  }
}

/**
 * Pointer-Based Drag Engine
 * Guarantees 100% reliable drag-and-drop in WebKit / macOS Tauri WKWebView.
 */
export function initiatePointerDrag(
  e: React.PointerEvent,
  media: UploadedMedia,
  onDropMedia: (media: UploadedMedia, trackId: string, clientX: number) => void,
  onDropCanvas?: (media: UploadedMedia, clientX: number, clientY: number) => void
) {
  // Only trigger on primary left mouse button
  if (e.button !== 0) return;

  const startX = e.clientX;
  const startY = e.clientY;
  let isDragging = false;
  let rafId: number | null = null;
  let pendingEv: PointerEvent | null = null;

  setGlobalDraggedMedia(media);

  const processMove = () => {
    rafId = null;
    const ev = pendingEv;
    if (!ev) return;

    const dist = Math.hypot(ev.clientX - startX, ev.clientY - startY);
    if (!isDragging && dist > 5) {
      isDragging = true;
    }

    if (!isDragging) return;

    // Detect element under cursor (batched once per animation frame)
    const elements = document.elementsFromPoint(ev.clientX, ev.clientY);

    // Canvas hit-test
    const canvasEl = elements.find(
      (el) =>
        el.getAttribute("data-canvas-stage") ||
        el.getAttribute("data-stage-container") ||
        el.closest?.("[data-canvas-stage]") ||
        el.closest?.("[data-stage-container]")
    );
    const isOverCanvas = Boolean(canvasEl);

    // Timeline hit-test
    const trackEl = elements.find((el) => el.getAttribute("data-track-lane-id"));
    const timelineEl = elements.find(
      (el) => el.getAttribute("data-timeline-canvas") || el.getAttribute("data-track-lane-id")
    );
    const isOverTimeline = !isOverCanvas && Boolean(timelineEl || trackEl);

    let targetTrackId: string | null = null;
    if (isOverTimeline && typeof window !== "undefined" && typeof (window as any).__TIMELINE_RESOLVE_TRACK__ === "function") {
      const res = (window as any).__TIMELINE_RESOLVE_TRACK__(ev.clientY, media.type);
      if (res) {
        targetTrackId = res.trackId;
        (window as any).__TIMELINE_SET_HOVER_TRACK__?.(res.trackId);
      }
    } else {
      targetTrackId = trackEl ? trackEl.getAttribute("data-track-lane-id") : null;
      if (!isOverTimeline && typeof window !== "undefined") {
        (window as any).__TIMELINE_SET_HOVER_TRACK__?.(null);
      }
    }

    // Resolve canvas coordinates if over canvas
    let canvasCoords: { xPercent: number; yPercent: number } | null = null;
    if (isOverCanvas && typeof window !== "undefined" && typeof (window as any).__CANVAS_RESOLVE_COORDS__ === "function") {
      canvasCoords = (window as any).__CANVAS_RESOLVE_COORDS__(ev.clientX, ev.clientY);
    }

    notify({
      media,
      x: ev.clientX,
      y: ev.clientY,
      isOverTimeline,
      targetTrackId,
      isOverCanvas,
      canvasX: canvasCoords?.xPercent,
      canvasY: canvasCoords?.yPercent,
    });
  };

  const onPointerMove = (ev: PointerEvent) => {
    pendingEv = ev;
    if (rafId === null) {
      rafId = requestAnimationFrame(processMove);
    }
  };

  const onPointerUp = (ev: PointerEvent) => {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);

    if (typeof window !== "undefined") {
      (window as any).__TIMELINE_SET_HOVER_TRACK__?.(null);
    }

    if (isDragging) {
      const elements = document.elementsFromPoint(ev.clientX, ev.clientY);

      // Check canvas drop first
      const canvasEl = elements.find(
        (el) =>
          el.getAttribute("data-canvas-stage") ||
          el.getAttribute("data-stage-container") ||
          el.closest?.("[data-canvas-stage]") ||
          el.closest?.("[data-stage-container]")
      );

      if (canvasEl) {
        if (onDropCanvas) {
          onDropCanvas(media, ev.clientX, ev.clientY);
        } else if (typeof window !== "undefined" && typeof (window as any).__CANVAS_DROP_MEDIA__ === "function") {
          (window as any).__CANVAS_DROP_MEDIA__(media, ev.clientX, ev.clientY);
        }
      } else {
        // Fall back to timeline drop
        const trackEl = elements.find((el) => el.getAttribute("data-track-lane-id"));
        const timelineEl = elements.find(
          (el) => el.getAttribute("data-timeline-canvas") || el.getAttribute("data-track-lane-id")
        );

        if (trackEl || timelineEl) {
          let finalTrackId: string | null = null;
          if (typeof window !== "undefined" && typeof (window as any).__TIMELINE_RESOLVE_TRACK__ === "function") {
            const res = (window as any).__TIMELINE_RESOLVE_TRACK__(ev.clientY, media.type);
            if (res) {
              finalTrackId = res.trackId;
            }
          }
          if (!finalTrackId) {
            finalTrackId = trackEl
              ? trackEl.getAttribute("data-track-lane-id")!
              : media.type === "audio"
              ? "a1"
              : "v1";
          }

          onDropMedia(media, finalTrackId, ev.clientX);
        }
      }
    }

    notify(null);
    scheduleClearDraggedMedia(500);
  };

  window.addEventListener("pointermove", onPointerMove);
  window.addEventListener("pointerup", onPointerUp);
}
