import type { PresetDragItem, UploadedMedia } from "@/types/editor";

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

let activeDraggedMedia: UploadedMedia | PresetDragItem | null = null;
let activeDraggedMotion: any | null = null;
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
export function setGlobalDraggedMedia(media: UploadedMedia | PresetDragItem | null) {
  if (clearTimer) {
    clearTimeout(clearTimer);
    clearTimer = null;
  }
  activeDraggedMedia = media;
  if (typeof window !== "undefined") {
    (window as any).__ACTIVE_DRAG_MEDIA__ = media;
  }
}

export function getGlobalDraggedMedia(): UploadedMedia | PresetDragItem | null {
  if (activeDraggedMedia) return activeDraggedMedia;
  if (typeof window !== "undefined" && (window as any).__ACTIVE_DRAG_MEDIA__) {
    return (window as any).__ACTIVE_DRAG_MEDIA__;
  }
  return null;
}

export function setGlobalDraggedMotion(motion: any | null) {
  activeDraggedMotion = motion;
  if (typeof window !== "undefined") {
    (window as any).__ACTIVE_DRAG_MOTION__ = motion;
  }
}

export function getGlobalDraggedMotion(): any | null {
  if (activeDraggedMotion) return activeDraggedMotion;
  if (typeof window !== "undefined" && (window as any).__ACTIVE_DRAG_MOTION__) {
    return (window as any).__ACTIVE_DRAG_MOTION__;
  }
  return null;
}

export function clearGlobalDraggedMotion() {
  activeDraggedMotion = null;
  if (typeof window !== "undefined") {
    (window as any).__ACTIVE_DRAG_MOTION__ = null;
  }
}

/**
 * Pointer-Based Motion Drag Engine
 * Guarantees 100% reliable drag-and-drop onto timeline cuts in WebKit / macOS Tauri WKWebView.
 */
export function initiateMotionPointerDrag(e: React.PointerEvent, motion: any) {
  if (e.button !== 0) return;

  const startX = e.clientX;
  const startY = e.clientY;
  let isDragging = false;
  let rafId: number | null = null;
  let pendingEv: PointerEvent | null = null;
  let pillEl: HTMLDivElement | null = null;

  setGlobalDraggedMotion(motion);

  const cleanupPill = () => {
    if (pillEl) {
      pillEl.remove();
      pillEl = null;
    }
  };

  const ensurePill = (x: number, y: number) => {
    if (!pillEl && typeof document !== "undefined") {
      pillEl = document.createElement("div");
      pillEl.textContent = motion.shortLabel || motion.name || "Motion";
      pillEl.style.cssText =
        "position:fixed;z-index:9999;pointer-events:none;padding:3px 9px;border-radius:9999px;background:#f4f4f5;color:#18181b;font:600 11px/1.2 Inter,system-ui,sans-serif;box-shadow:0 4px 12px rgba(0,0,0,0.45);white-space:nowrap;transform:translate(10px,-14px);";
      document.body.appendChild(pillEl);
    }
    if (pillEl) {
      pillEl.style.left = `${x}px`;
      pillEl.style.top = `${y}px`;
    }
  };

  const resolveTrackAtPoint = (x: number, y: number): { overTimeline: boolean; trackId: string } => {
    const els = document.elementsFromPoint(x, y);
    const trackEl = els.find((el) => el.getAttribute("data-track-lane-id"));
    const timelineEl = els.find(
      (el) => el.getAttribute("data-timeline-canvas") || el.getAttribute("data-track-lane-id")
    );
    if (!trackEl && !timelineEl) {
      return { overTimeline: false, trackId: "layout" };
    }
    const explicitId = trackEl?.getAttribute("data-track-lane-id");
    if (explicitId) {
      return { overTimeline: true, trackId: explicitId };
    }
    if (typeof window !== "undefined" && typeof (window as any).__TIMELINE_RESOLVE_TRACK__ === "function") {
      const res = (window as any).__TIMELINE_RESOLVE_TRACK__(y, "video");
      if (res?.trackId) {
        return { overTimeline: true, trackId: res.trackId };
      }
    }
    return { overTimeline: true, trackId: "layout" };
  };

  const processMove = () => {
    rafId = null;
    const ev = pendingEv;
    if (!ev) return;

    if (!isDragging && Math.hypot(ev.clientX - startX, ev.clientY - startY) > 5) {
      isDragging = true;
    }
    if (!isDragging) return;

    ensurePill(ev.clientX, ev.clientY);
    const { overTimeline, trackId } = resolveTrackAtPoint(ev.clientX, ev.clientY);
    if (typeof window !== "undefined") {
      if (overTimeline) {
        (window as any).__TIMELINE_SET_MOTION_GUIDE__?.(ev.clientX, trackId);
      } else {
        (window as any).__TIMELINE_SET_MOTION_GUIDE__?.(null, null);
      }
    }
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
    cleanupPill();

    if (typeof window !== "undefined") {
      (window as any).__TIMELINE_SET_MOTION_GUIDE__?.(null, null);
    }

    if (isDragging) {
      const { overTimeline, trackId } = resolveTrackAtPoint(ev.clientX, ev.clientY);
      if (overTimeline && typeof window !== "undefined") {
        (window as any).__TIMELINE_DROP_MOTION__?.(motion, ev.clientX, trackId);
      }
    }
    clearGlobalDraggedMotion();
  };

  const cleanupMotionDrag = () => {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
    window.removeEventListener("pointercancel", cleanupMotionDrag);
    window.removeEventListener("blur", cleanupMotionDrag);
    cleanupPill();
    if (typeof window !== "undefined") {
      (window as any).__TIMELINE_SET_MOTION_GUIDE__?.(null, null);
    }
    clearGlobalDraggedMotion();
  };

  window.addEventListener("pointermove", onPointerMove);
  window.addEventListener("pointerup", onPointerUp);
  window.addEventListener("pointercancel", cleanupMotionDrag);
  window.addEventListener("blur", cleanupMotionDrag);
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
  e.preventDefault();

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

  const cleanupDrag = () => {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
    window.removeEventListener("pointercancel", cleanupDrag);
    window.removeEventListener("blur", cleanupDrag);
    window.removeEventListener("dragend", cleanupDrag);
    if (typeof window !== "undefined") {
      (window as any).__TIMELINE_SET_HOVER_TRACK__?.(null);
    }
    notify(null);
    scheduleClearDraggedMedia(500);
  };

  const onPointerUp = (ev: PointerEvent) => {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
    window.removeEventListener("pointercancel", cleanupDrag);
    window.removeEventListener("blur", cleanupDrag);
    window.removeEventListener("dragend", cleanupDrag);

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
        // Check if dropping directly onto a wireframe placeholder clip slot
        const placeholderEl =
          media.type === "video" || media.type === "image"
            ? elements.find((el) => el.getAttribute("data-placeholder-clip-id"))
            : null;
        const placeholderClipId = placeholderEl?.getAttribute("data-placeholder-clip-id");
        if (
          placeholderClipId &&
          typeof window !== "undefined" &&
          typeof (window as any).__TIMELINE_FILL_PLACEHOLDER__ === "function"
        ) {
          (window as any).__TIMELINE_FILL_PLACEHOLDER__(placeholderClipId, media);
        } else {
          // Fall back to timeline track drop
          const trackEl = elements.find((el) => el.getAttribute("data-track-lane-id"));
          const timelineEl = elements.find(
            (el) => el.getAttribute("data-timeline-canvas") || el.getAttribute("data-track-lane-id")
          );

          if (trackEl || timelineEl) {
            let finalTrackId: string | null = null;
            if (typeof window !== "undefined" && typeof (window as any).__TIMELINE_RESOLVE_TRACK__ === "function") {
              const res = (window as any).__TIMELINE_RESOLVE_TRACK__(ev.clientY, media.type);
              if (res) {
                finalTrackId =
                  res.isNew && res.resolvedNewTrackId ? res.resolvedNewTrackId : res.trackId;
              }
            }
            if (!finalTrackId) {
              finalTrackId = trackEl
                ? trackEl.getAttribute("data-track-lane-id")!
                : media.type === "audio"
                ? "a1"
                : (media.type as string) === "scene"
                ? "scene"
                : "v1";
            }

            onDropMedia(media, finalTrackId, ev.clientX);
          }
        }
      }
    }

    notify(null);
    scheduleClearDraggedMedia(500);
  };

  window.addEventListener("pointermove", onPointerMove);
  window.addEventListener("pointerup", onPointerUp);
  window.addEventListener("pointercancel", cleanupDrag);
  window.addEventListener("blur", cleanupDrag);
  window.addEventListener("dragend", cleanupDrag);
}
