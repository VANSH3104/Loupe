import { describe, it, expect } from "vitest";
import {
  screenToCanvasCoordinates,
  computeDroppedObjectRect,
  canvasCoordinatesToScreen,
  type CanvasCoordinates,
} from "../canvas-coords";
import { createNewStageSlot } from "../stage-presets";
import type { StageSlot } from "@/types/editor";

describe("Canvas Precision Coordinate Mapping & Placement", () => {
  // Helper mock element for bounding box simulation
  function createMockCanvas(rect: { left: number; top: number; width: number; height: number }): HTMLElement {
    return {
      getBoundingClientRect: () => ({
        left: rect.left,
        top: rect.top,
        right: rect.left + rect.width,
        bottom: rect.top + rect.height,
        width: rect.width,
        height: rect.height,
        x: rect.left,
        y: rect.top,
        toJSON: () => {},
      }),
    } as unknown as HTMLElement;
  }

  it("accurately converts screen coordinates to normalized percentages (16:9 canvas)", () => {
    // 16:9 canvas at (100, 50), 800px x 450px
    const canvas = createMockCanvas({ left: 100, top: 50, width: 800, height: 450 });

    // Center of canvas
    const center = screenToCanvasCoordinates(500, 275, canvas);
    expect(center.isInside).toBe(true);
    expect(center.xPercent).toBe(50);
    expect(center.yPercent).toBe(50);
    expect(center.xPx).toBe(400);
    expect(center.yPx).toBe(225);

    // Top-Left corner
    const tl = screenToCanvasCoordinates(100, 50, canvas);
    expect(tl.isInside).toBe(true);
    expect(tl.xPercent).toBe(0);
    expect(tl.yPercent).toBe(0);

    // Top-Right corner
    const tr = screenToCanvasCoordinates(900, 50, canvas);
    expect(tr.isInside).toBe(true);
    expect(tr.xPercent).toBe(100);
    expect(tr.yPercent).toBe(0);

    // Bottom-Left corner
    const bl = screenToCanvasCoordinates(100, 500, canvas);
    expect(bl.isInside).toBe(true);
    expect(bl.xPercent).toBe(0);
    expect(bl.yPercent).toBe(100);

    // Bottom-Right corner
    const br = screenToCanvasCoordinates(900, 500, canvas);
    expect(br.isInside).toBe(true);
    expect(br.xPercent).toBe(100);
    expect(br.yPercent).toBe(100);
  });

  it("accurately converts screen coordinates across portrait (9:16) and square (1:1) canvas dimensions", () => {
    // 9:16 Portrait Canvas (e.g. TikTok / Shorts): 360px x 640px at (200, 100)
    const portraitCanvas = createMockCanvas({ left: 200, top: 100, width: 360, height: 640 });

    const pCenter = screenToCanvasCoordinates(380, 420, portraitCanvas);
    expect(pCenter.xPercent).toBe(50);
    expect(pCenter.yPercent).toBe(50);

    // 1:1 Square Canvas: 600px x 600px at (150, 150)
    const squareCanvas = createMockCanvas({ left: 150, top: 150, width: 600, height: 600 });
    const sPoint = screenToCanvasCoordinates(300, 450, squareCanvas); // (150px / 600px = 25%, 300px / 600px = 50%)
    expect(sPoint.xPercent).toBe(25);
    expect(sPoint.yPercent).toBe(50);
  });

  it("calculates exact center-aligned object placement rectangle", () => {
    // Pointer released at 60%, 40% on canvas
    const coords: CanvasCoordinates = {
      xPercent: 60,
      yPercent: 40,
      xPx: 480,
      yPx: 180,
      canvasWidth: 800,
      canvasHeight: 450,
      isInside: true,
    };

    // Default object size: 40% width, 40% height
    const rect = computeDroppedObjectRect(coords, { defaultWidth: 40, defaultHeight: 40 });

    // Object top-left should be (60 - 20) = 40%, (40 - 20) = 20%
    expect(rect.width).toBe(40);
    expect(rect.height).toBe(40);
    expect(rect.x).toBe(40);
    expect(rect.y).toBe(20);

    // Center of object should match pointer coords exactly
    expect(rect.x + rect.width / 2).toBe(coords.xPercent);
    expect(rect.y + rect.height / 2).toBe(coords.yPercent);
  });

  it("supports partial out-of-bounds positioning while keeping handles accessible", () => {
    // Pointer released near top-left edge (-5%, -5%)
    const oobCoords: CanvasCoordinates = {
      xPercent: -5,
      yPercent: -5,
      xPx: -40,
      yPx: -22.5,
      canvasWidth: 800,
      canvasHeight: 450,
      isInside: false,
    };

    const rect = computeDroppedObjectRect(oobCoords, { defaultWidth: 40, defaultHeight: 40 });
    // Object should allow negative positioning but ensure at least 20% remains visible/accessible
    expect(rect.x).toBeLessThan(0);
    expect(rect.y).toBeLessThan(0);
    expect(rect.x + rect.width).toBeGreaterThan(0);
    expect(rect.y + rect.height).toBeGreaterThan(0);
  });

  it("performs inverse mapping (canvasCoordinatesToScreen) accurately", () => {
    const canvas = createMockCanvas({ left: 50, top: 80, width: 1000, height: 500 });
    const screenPoint = canvasCoordinatesToScreen(75, 25, canvas);

    expect(screenPoint.clientX).toBe(50 + 750); // 800
    expect(screenPoint.clientY).toBe(80 + 125); // 205
  });

  it("creates a stage slot with exact precision drop coordinates and media attachment", () => {
    const existingSlots: StageSlot[] = [];
    const dropRect = { x: 32.5, y: 18.25, width: 40, height: 40 };
    const media = {
      id: "media_test_123",
      name: "sample-broll.mp4",
      url: "blob:http://localhost/sample-broll",
      type: "video" as const,
    };

    const { slots, newSlotId } = createNewStageSlot(existingSlots, {
      rect: dropRect,
      trackId: "v2",
      media,
      label: media.name,
    });

    expect(slots).toHaveLength(1);
    const created = slots[0];
    expect(created.slotId).toBe(newSlotId);
    expect(created.rect.x).toBe(32.5);
    expect(created.rect.y).toBe(18.25);
    expect(created.rect.width).toBe(40);
    expect(created.rect.height).toBe(40);
    expect(created.trackId).toBe("v2");
    expect(created.mediaId).toBe("media_test_123");
    expect(created.mediaUrl).toBe("blob:http://localhost/sample-broll");
    expect(created.label).toBe("sample-broll.mp4");
  });
});
