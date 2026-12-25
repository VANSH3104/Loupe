import type { DragEndEvent, DragMoveEvent, DragStartEvent } from "@dnd-kit/core";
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

export type DragItemPayload =
  | {
      kind: "media";
      media: UploadedMedia | PresetDragItem;
      onDropMedia?: (media: UploadedMedia, trackId: string, clientX: number) => void;
      onDropCanvas?: (media: UploadedMedia, clientX: number, clientY: number) => void;
    }
  | {
      kind: "motion";
      motion: any;
    };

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

export function getPointerFromDndEvent(event: {
  activatorEvent: Event;
  delta: { x: number; y: number };
}): { x: number; y: number } | null {
  const ev = event.activatorEvent as PointerEvent | MouseEvent | TouchEvent | null;
  if (!ev) return null;
  let startX: number;
  let startY: number;
  if ("clientX" in ev && typeof ev.clientX === "number") {
    startX = ev.clientX;
    startY = ev.clientY;
  } else if ("touches" in ev && ev.touches?.[0]) {
    startX = ev.touches[0].clientX;
    startY = ev.touches[0].clientY;
  } else {
    return null;
  }
  return {
    x: startX + event.delta.x,
    y: startY + event.delta.y,
  };
}

function resolveMotionTrackAtPoint(x: number, y: number): { overTimeline: boolean; trackId: string } {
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
}

function findCanvasElement(elements: Element[]): Element | undefined {
  return elements.find(
    (el) =>
      el.getAttribute("data-canvas-stage") ||
      el.getAttribute("data-stage-container") ||
      el.closest?.("[data-canvas-stage]") ||
      el.closest?.("[data-stage-container]")
  );
}

function updateDragPreviewAtPoint(payload: DragItemPayload, x: number, y: number) {
  if (payload.kind === "motion") {
    const { overTimeline, trackId } = resolveMotionTrackAtPoint(x, y);
    if (typeof window !== "undefined") {
      if (overTimeline) {
        (window as any).__TIMELINE_SET_MOTION_GUIDE__?.(x, trackId);
      } else {
        (window as any).__TIMELINE_SET_MOTION_GUIDE__?.(null, null);
      }
    }
    notify(null);
    return;
  }

  const media = payload.media as UploadedMedia;
  const elements = document.elementsFromPoint(x, y);
  const isOverCanvas = Boolean(findCanvasElement(elements));
  const trackEl = elements.find((el) => el.getAttribute("data-track-lane-id"));
  const timelineEl = elements.find(
    (el) => el.getAttribute("data-timeline-canvas") || el.getAttribute("data-track-lane-id")
  );
  const isOverTimeline = !isOverCanvas && Boolean(timelineEl || trackEl);

  let targetTrackId: string | null = null;
  if (
    isOverTimeline &&
    typeof window !== "undefined" &&
    typeof (window as any).__TIMELINE_RESOLVE_TRACK__ === "function"
  ) {
    const res = (window as any).__TIMELINE_RESOLVE_TRACK__(y, media.type);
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

  let canvasCoords: { xPercent: number; yPercent: number } | null = null;
  if (
    isOverCanvas &&
    typeof window !== "undefined" &&
    typeof (window as any).__CANVAS_RESOLVE_COORDS__ === "function"
  ) {
    canvasCoords = (window as any).__CANVAS_RESOLVE_COORDS__(x, y);
  }

  notify({
    media,
    x,
    y,
    isOverTimeline,
    targetTrackId,
    isOverCanvas,
    canvasX: canvasCoords?.xPercent,
    canvasY: canvasCoords?.yPercent,
  });
}

export function handleDndDragStart(event: DragStartEvent): DragItemPayload | null {
  const payload = event.active.data.current as DragItemPayload | undefined;
  if (!payload) return null;

  if (payload.kind === "motion") {
    setGlobalDraggedMotion(payload.motion);
  } else {
    setGlobalDraggedMedia(payload.media);
  }

  const coords = getPointerFromDndEvent({
    activatorEvent: event.activatorEvent,
    delta: { x: 0, y: 0 },
  });
  if (coords) {
    updateDragPreviewAtPoint(payload, coords.x, coords.y);
  }
  return payload;
}

export function handleDndDragMove(event: DragMoveEvent) {
  const payload = event.active.data.current as DragItemPayload | undefined;
  if (!payload) return;
  const coords = getPointerFromDndEvent(event);
  if (!coords) return;
  updateDragPreviewAtPoint(payload, coords.x, coords.y);
}

export function handleDndDragEnd(
  event: DragEndEvent,
  fallbacks?: {
    onDropMedia?: (media: UploadedMedia, trackId: string, clientX: number) => void;
    onDropCanvas?: (media: UploadedMedia, clientX: number, clientY: number) => void;
  }
) {
  const payload = event.active.data.current as DragItemPayload | undefined;

  if (typeof window !== "undefined") {
    (window as any).__TIMELINE_SET_HOVER_TRACK__?.(null);
    (window as any).__TIMELINE_SET_MOTION_GUIDE__?.(null, null);
  }

  const coords = getPointerFromDndEvent(event);
  if (!payload || !coords) {
    notify(null);
    clearGlobalDraggedMotion();
    scheduleClearDraggedMedia(500);
    return;
  }

  if (payload.kind === "motion") {
    const { overTimeline, trackId } = resolveMotionTrackAtPoint(coords.x, coords.y);
    if (overTimeline && typeof window !== "undefined") {
      (window as any).__TIMELINE_DROP_MOTION__?.(payload.motion, coords.x, trackId);
    }
    notify(null);
    clearGlobalDraggedMotion();
    return;
  }

  const media = payload.media as UploadedMedia;
  const elements = document.elementsFromPoint(coords.x, coords.y);
  const canvasEl = findCanvasElement(elements);

  if (canvasEl) {
    const dropCanvas = payload.onDropCanvas ?? fallbacks?.onDropCanvas;
    if (dropCanvas) {
      dropCanvas(media, coords.x, coords.y);
    } else if (typeof window !== "undefined" && typeof (window as any).__CANVAS_DROP_MEDIA__ === "function") {
      (window as any).__CANVAS_DROP_MEDIA__(media, coords.x, coords.y);
    }
  } else {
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
      const trackEl = elements.find((el) => el.getAttribute("data-track-lane-id"));
      const timelineEl = elements.find(
        (el) => el.getAttribute("data-timeline-canvas") || el.getAttribute("data-track-lane-id")
      );

      if (trackEl || timelineEl) {
        let finalTrackId: string | null = null;
        if (typeof window !== "undefined" && typeof (window as any).__TIMELINE_RESOLVE_TRACK__ === "function") {
          const res = (window as any).__TIMELINE_RESOLVE_TRACK__(coords.y, media.type);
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
        const dropMedia = payload.onDropMedia ?? fallbacks?.onDropMedia;
        dropMedia?.(media, finalTrackId, coords.x);
      }
    }
  }

  notify(null);
  scheduleClearDraggedMedia(500);
}

export function handleDndDragCancel() {
  if (typeof window !== "undefined") {
    (window as any).__TIMELINE_SET_HOVER_TRACK__?.(null);
    (window as any).__TIMELINE_SET_MOTION_GUIDE__?.(null, null);
  }
  notify(null);
  clearGlobalDraggedMotion();
  scheduleClearDraggedMedia(500);
}
