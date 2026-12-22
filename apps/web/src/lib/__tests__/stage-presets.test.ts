// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import {
  DEFAULT_STAGE_PRESETS,
  CAMERA_MOTION_PRESETS,
  getCustomStagePresets,
  saveCustomStagePreset,
  deleteCustomStagePreset,
  suggestStagePreset,
  autoAssignSlots,
  resolveStageComposition,
  alignStageSlots,
  reorderStageSlot,
  duplicateStageSlot,
  createNewStageSlot,
  fitSlotRectToMediaAspect,
  fitStageSlotsToMedia,
  normalizeStageSlot,
  computeFit,
  compute_slot_draw_rect,
} from "../stage-presets";
import type { StageSlot } from "@/types/editor";
import type { UploadedMedia, TimelineClip, TimelineTrack, StagePreset } from "@/types/editor";

describe("Stage Presets & Compositor System", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("contains all required categories and practical presets", () => {
    expect(DEFAULT_STAGE_PRESETS.length).toBeGreaterThanOrEqual(20);

    const categories = new Set(DEFAULT_STAGE_PRESETS.map((p) => p.category));
    expect(categories.has("basic")).toBe(true);
    expect(categories.has("split")).toBe(true);
    expect(categories.has("creative")).toBe(true);
    expect(categories.has("track")).toBe(true);

    // Verify key presets exist
    const names = DEFAULT_STAGE_PRESETS.map((p) => p.id);
    expect(names).toContain("basic-2col");
    expect(names).toContain("basic-2x2");
    expect(names).toContain("split-hero-left");
    expect(names).toContain("split-pip-br");
    expect(names).toContain("creative-podcast");
    expect(names).toContain("creative-reaction");
  });

  it("ensures all presets have valid normalized slot coordinates and labels", () => {
    for (const preset of DEFAULT_STAGE_PRESETS) {
      expect(preset.slots.length).toBe(preset.slotCount);
      expect(preset.slots.length).toBeGreaterThan(0);

      for (const slot of preset.slots) {
        expect(slot.slotId).toBeTruthy();
        expect(slot.label).toBeTruthy();
        expect(slot.rect.x).toBeGreaterThanOrEqual(0);
        expect(slot.rect.x).toBeLessThanOrEqual(100);
        expect(slot.rect.y).toBeGreaterThanOrEqual(0);
        expect(slot.rect.y).toBeLessThanOrEqual(100);
        expect(slot.rect.width).toBeGreaterThan(0);
        expect(slot.rect.width).toBeLessThanOrEqual(100);
        expect(slot.rect.height).toBeGreaterThan(0);
        expect(slot.rect.height).toBeLessThanOrEqual(100);
      }
    }
  });

  it("correctly suggests layout presets based on available media and tracks", () => {
    const dummyMedia: UploadedMedia[] = [
      { id: "m1", name: "Camera A.mp4", url: "/camA.mp4", type: "video", duration: 10, size: "10MB" },
      { id: "m2", name: "Camera B.mp4", url: "/camB.mp4", type: "video", duration: 10, size: "10MB" },
      { id: "m3", name: "Screen Share.mp4", url: "/screen.mp4", type: "video", duration: 10, size: "10MB" },
    ];

    const dummyClips: TimelineClip[] = [
      { id: "c1", name: "Clip 1", start: 0, duration: 10, trackId: "v1", color: "#3b82f6", type: "video" },
      { id: "c2", name: "Clip 2", start: 0, duration: 10, trackId: "v2", color: "#3b82f6", type: "video" },
      { id: "c3", name: "Clip 3", start: 0, duration: 10, trackId: "v3", color: "#3b82f6", type: "video" },
    ];

    const suggestion = suggestStagePreset(dummyMedia, dummyClips);
    expect(suggestion).toBeDefined();
    expect(suggestion.slotCount).toBe(3);
    expect(suggestion.id).toBe("split-hero-left");
  });

  it("automatically assigns tracks and library media to layout slots", () => {
    const preset = DEFAULT_STAGE_PRESETS.find((p) => p.id === "split-hero-left")!;
    expect(preset).toBeDefined();

    const tracks: TimelineTrack[] = [
      { id: "v1", name: "Track 1", type: "video" },
      { id: "v2", name: "Track 2", type: "video" },
      { id: "v3", name: "Track 3", type: "video" },
    ];

    const clips: TimelineClip[] = [
      { id: "c1", name: "Main Interview", start: 0, duration: 10, trackId: "v1", color: "#3b82f6", url: "/main.mp4" },
      { id: "c2", name: "Guest Video", start: 0, duration: 10, trackId: "v2", color: "#3b82f6", url: "/guest.mp4" },
      { id: "c3", name: "Presentation", start: 0, duration: 10, trackId: "v3", color: "#3b82f6", url: "/slides.mp4" },
    ];

    const assigned = autoAssignSlots(preset, [], tracks, clips);
    expect(assigned.length).toBe(3);
    expect(assigned[0].trackId).toBe("v1");
    expect(assigned[0].mediaName).toBe("Main Interview");
    expect(assigned[1].trackId).toBe("v2");
    expect(assigned[1].mediaName).toBe("Guest Video");
    expect(assigned[2].trackId).toBe("v3");
    expect(assigned[2].mediaName).toBe("Presentation");
  });

  it("saves, lists, and deletes custom user-defined stage presets in localStorage", () => {
    expect(getCustomStagePresets()).toEqual([]);

    const custom: StagePreset = {
      id: "custom-test-1",
      name: "My Custom Split",
      category: "custom",
      description: "Custom layout",
      slotCount: 2,
      slots: [
        { slotId: "s1", label: "Left 60", rect: { x: 0, y: 0, width: 60, height: 100 } },
        { slotId: "s2", label: "Right 40", rect: { x: 60, y: 0, width: 40, height: 100 } },
      ],
      isCustom: true,
    };

    saveCustomStagePreset(custom);
    const stored = getCustomStagePresets();
    expect(stored.length).toBe(1);
    expect(stored[0].id).toBe("custom-test-1");
    expect(stored[0].name).toBe("My Custom Split");

    deleteCustomStagePreset("custom-test-1");
    expect(getCustomStagePresets()).toEqual([]);
  });

  it("includes practical camera motion presets with valid transforms", () => {
    expect(CAMERA_MOTION_PRESETS.length).toBeGreaterThanOrEqual(6);
    const zoom = CAMERA_MOTION_PRESETS.find((m) => m.id === "motion-zoom-in");
    expect(zoom).toBeDefined();
    expect(zoom?.shortLabel).toBe("Z...");
    expect(zoom?.transform.startScale).toBe(1.0);
    expect(zoom?.transform.endScale).toBeGreaterThan(1.0);
  });

  it("supports full interactive composition workflow: 70/30 resize, out-of-bounds clipping, overlap, z-order, and 9:16 aspect ratio", () => {
    // 1. Initialize Side by Side
    const sideBySide = DEFAULT_STAGE_PRESETS.find((p) => p.id === "basic-2col")!;
    let slots = sideBySide.slots.map((s) => ({ ...s, rect: { ...s.rect } }));

    // 2. Resize independently to 70/30 proportions
    slots[0].rect.width = 70;
    slots[1].rect.x = 70;
    slots[1].rect.width = 30;

    // 3. Move left object partially outside the canvas (x: -20%, width: 70%)
    slots[0].rect.x = -20;

    const clips: TimelineClip[] = [
      { id: "c1", name: "Cam A", start: 0, duration: 10, trackId: "v1", color: "#3b82f6", url: "/a.mp4" },
      { id: "c2", name: "Cam B", start: 0, duration: 10, trackId: "v2", color: "#3b82f6", url: "/b.mp4" },
    ];
    slots[0].trackId = "v1";
    slots[1].trackId = "v2";

    // 4. Resolve at 1920x1080 (16:9) and verify strict output boundary clipping
    const resolved16x9 = resolveStageComposition(slots, clips, 1920, 1080, 2);
    expect(resolved16x9[0].isPartiallyOutside).toBe(true);
    expect(resolved16x9[0].isCompletelyOutside).toBe(false);
    // Raw pixel X is -20% of 1920 = -384, width is 70% = 1344, so clipped starts at 0 with width 960
    expect(resolved16x9[0].pixelRect.x).toBe(-384);
    expect(resolved16x9[0].clippedPixelRect.x).toBe(0);
    expect(resolved16x9[0].clippedPixelRect.width).toBe(960);

    // 5. Move completely outside and verify it is preserved in state but clipped to 0px in output
    slots[0].rect.x = 120;
    const resolvedOutside = resolveStageComposition(slots, clips, 1920, 1080, 2);
    expect(resolvedOutside[0].isCompletelyOutside).toBe(true);
    expect(resolvedOutside[0].clippedPixelRect.width).toBe(0);

    // Move back inside
    slots[0].rect.x = 0;

    // 6. Add another video object, overlap, and change layer ordering
    const added = createNewStageSlot(slots, "v3");
    slots = added.slots;
    expect(slots.length).toBe(3);

    // Bring original slot 0 to front
    slots = reorderStageSlot(slots, slots[0].slotId, "front");
    const resolvedOrdered = resolveStageComposition(slots, clips, 1920, 1080, 2);
    expect(resolvedOrdered[resolvedOrdered.length - 1].slotId).toBe(slots[2].slotId);

    // 7. Resize canvas to 9:16 (1080x1920) and verify proportional resolution
    const resolved9x16 = resolveStageComposition(slots, clips, 1080, 1920, 2);
    const camB = resolved9x16.find((o) => o.trackId === "v2")!;
    expect(camB.pixelRect.x).toBeCloseTo(1080 * 0.7, 1);
    expect(camB.pixelRect.width).toBeCloseTo(1080 * 0.3, 1);
    expect(camB.pixelRect.height).toBe(1920);

    // 8. Duplicate object & verify independent identity
    const dup = duplicateStageSlot(slots, slots[0].slotId);
    expect(dup.slots.length).toBe(4);
    expect(dup.newSlotId).not.toBe(slots[0].slotId);

    // 9. Align objects
    const aligned = alignStageSlots(dup.slots, [dup.newSlotId], "center-h");
    const centered = aligned.find((s) => s.slotId === dup.newSlotId)!;
    expect(centered.rect.x).toBeCloseTo((100 - centered.rect.width) / 2, 1);
  });

  it("fits slot rectangles to media aspect ratio without cropping", () => {
    // Tall left Hero slot (58% x 94% on 16:9 canvas) with landscape 1920x1080 media
    const tallSlot = { x: 2, y: 3, width: 58, height: 94 };
    const fittedLandscape = fitSlotRectToMediaAspect(tallSlot, 1920, 1080, 16 / 9);
    expect(fittedLandscape.width).toBe(58);
    expect(fittedLandscape.height).toBeCloseTo(58, 1);
    expect(fittedLandscape.y).toBeCloseTo(3 + (94 - 58) / 2, 1);

    // Wide slot (80% x 40% on 16:9 canvas) with square 1000x1000 media
    const wideSlot = { x: 10, y: 10, width: 80, height: 40 };
    const fittedSquare = fitSlotRectToMediaAspect(wideSlot, 1000, 1000, 16 / 9);
    expect(fittedSquare.height).toBe(40);
    expect(fittedSquare.width).toBeCloseTo(22.5, 1);
    expect(fittedSquare.x).toBeCloseTo(10 + (80 - 22.5) / 2, 1);

    // fitStageSlotsToMedia sets cropMode: "contain" and adapts slot bounds from media dimensions
    const preset = DEFAULT_STAGE_PRESETS.find((p) => p.id === "split-hero-left")!;
    const mediaList: UploadedMedia[] = [
      {
        id: "m1",
        name: "screen.mp4",
        url: "blob:screen",
        type: "video",
        duration: 6,
        size: "5 MB",
        dimensions: "1920×1080",
      },
    ];
    const clips: TimelineClip[] = [
      { id: "c1", name: "screen.mp4", start: 0, duration: 6, trackId: "v1", color: "#fff", url: "blob:screen" },
    ];
    const assignedSlots = preset.slots.map((s, idx) => ({ ...s, trackId: `v${idx + 1}` }));
    const fittedSlots = fitStageSlotsToMedia(assignedSlots, clips, mediaList, 16 / 9);
    expect(fittedSlots[0].cropMode).toBe("contain");
    expect(fittedSlots[0].rect.height).toBeLessThan(assignedSlots[0].rect.height);
  });

  describe("computeFit & Grid Slot Viewport Clipping", () => {
    it("normalizes an old slot with no new fields to offset 0, 0, scale 1.0, and default cropMode", () => {
      // Old slot representation from previous project versions (lacks content_offset_x, content_offset_y, content_scale)
      const oldSlot = {
        slotId: "old_s1",
        label: "Hero Video",
        rect: { x: 0, y: 0, width: 50, height: 100 },
      };

      const normalized = normalizeStageSlot(oldSlot as any);
      expect(normalized.content_offset_x).toBe(0.0);
      expect(normalized.content_offset_y).toBe(0.0);
      expect(normalized.content_scale).toBe(1.0);
      expect(normalized.cropMode).toBe("cover");

      // Also converts legacy contentOffsetX / contentOffsetY if present
      const legacySlot = {
        slotId: "legacy_s2",
        label: "Panned Slot",
        rect: { x: 50, y: 0, width: 50, height: 100 },
        cropMode: "contain" as const,
        contentOffsetX: 25,
        contentOffsetY: -10,
      };
      const normalizedLegacy = normalizeStageSlot(legacySlot as any);
      expect(normalizedLegacy.content_offset_x).toBe(0.25);
      expect(normalizedLegacy.content_offset_y).toBe(-0.1);
      expect(normalizedLegacy.content_scale).toBe(1.0);
      expect(normalizedLegacy.cropMode).toBe("contain");
    });
    it("handles 16:9 source in a 50%x100% cell with Cover, Contain, and Stretch", () => {
      const src16x9 = { width: 1920, height: 1080 };
      const cell50x100 = { x: 0, y: 0, width: 960, height: 1080 };

      // Cover: scale = max(960/1920, 1080/1080) = 1.0. Fills cell, no black bars, clipped to cell boundary.
      const cover = computeFit(src16x9, cell50x100, "cover", { x: 50, y: 50 });
      expect(cover.scaleX).toBe(1.0);
      expect(cover.scaleY).toBe(1.0);
      expect(cover.drawRect.width).toBe(1920);
      expect(cover.drawRect.height).toBe(1080);
      expect(cover.drawRect.x).toBe(-480); // centered horizontally: (960 - 1920) / 2
      expect(cover.drawRect.y).toBe(0);
      expect(cover.clipRect).toEqual(cell50x100);

      // Cover with focal point shift: x = 0 (left-aligned)
      const coverLeft = computeFit(src16x9, cell50x100, "cover", { x: 0, y: 50 });
      expect(coverLeft.drawRect.x).toBe(0);
      expect(coverLeft.clipRect).toEqual(cell50x100);

      // Cover with focal point shift: x = 100 (right-aligned)
      const coverRight = computeFit(src16x9, cell50x100, "cover", { x: 100, y: 50 });
      expect(coverRight.drawRect.x).toBe(-960);
      expect(coverRight.clipRect).toEqual(cell50x100);

      // Contain: scale = min(960/1920, 1080/1080) = 0.5. Letterboxed vertically inside cell.
      const contain = computeFit(src16x9, cell50x100, "contain");
      expect(contain.scaleX).toBe(0.5);
      expect(contain.scaleY).toBe(0.5);
      expect(contain.drawRect.width).toBe(960);
      expect(contain.drawRect.height).toBe(540);
      expect(contain.drawRect.x).toBe(0);
      expect(contain.drawRect.y).toBe(270); // centered vertically: (1080 - 540) / 2
      expect(contain.clipRect).toEqual(cell50x100);

      // Stretch: scales X and Y independently to exactly fill the cell
      const stretch = computeFit(src16x9, cell50x100, "stretch");
      expect(stretch.drawRect).toEqual(cell50x100);
      expect(stretch.scaleX).toBe(960 / 1920);
      expect(stretch.scaleY).toBe(1080 / 1080);
      expect(stretch.clipRect).toEqual(cell50x100);
    });

    it("handles 9:16 source in a wide cell", () => {
      const src9x16 = { width: 1080, height: 1920 };
      const wideCell = { x: 0, y: 0, width: 1920, height: 540 };

      // Cover: scale = max(1920/1080, 540/1920) = 1.777... Fills cell completely without black bars.
      const cover = computeFit(src9x16, wideCell, "cover", { x: 50, y: 50 });
      expect(cover.scaleX).toBeCloseTo(1920 / 1080, 3);
      expect(cover.scaleY).toBeCloseTo(1920 / 1080, 3);
      expect(cover.drawRect.width).toBe(1920);
      expect(cover.drawRect.height).toBeCloseTo(1920 * (16 / 9), 1);
      expect(cover.clipRect).toEqual(wideCell);

      // Contain: scale = min(1920/1080, 540/1920) = 540/1920 = 0.28125. Pillarboxed inside cell.
      const contain = computeFit(src9x16, wideCell, "contain");
      expect(contain.scaleX).toBeCloseTo(540 / 1920, 4);
      expect(contain.scaleY).toBeCloseTo(540 / 1920, 4);
      expect(contain.drawRect.height).toBe(540);
      expect(contain.drawRect.width).toBeCloseTo(1080 * (540 / 1920), 2);
      expect(contain.clipRect).toEqual(wideCell);
    });

    it("verifies 3-slot layout (Hero left half, top-right, bottom-right) where no slot draws outside its cell", () => {
      const slots: StageSlot[] = [
        {
          slotId: "hero",
          label: "Hero Video",
          trackId: "v1",
          rect: { x: 0, y: 0, width: 50, height: 100 },
          cropMode: "cover",
          content_offset_x: 0,
          content_offset_y: 0,
        },
        {
          slotId: "top_right",
          label: "Top Right",
          trackId: "v2",
          rect: { x: 50, y: 0, width: 50, height: 50 },
          cropMode: "contain",
        },
        {
          slotId: "bottom_right",
          label: "Bottom Right",
          trackId: "v3",
          rect: { x: 50, y: 50, width: 50, height: 50 },
          cropMode: "contain",
        },
      ];

      const clips: TimelineClip[] = [
        { id: "c1", name: "hero.mp4", start: 0, duration: 10, trackId: "v1", color: "#3b82f6", url: "/hero.mp4" },
        { id: "c2", name: "tr.mp4", start: 0, duration: 10, trackId: "v2", color: "#10b981", url: "/tr.mp4" },
        { id: "c3", name: "br.mp4", start: 0, duration: 10, trackId: "v3", color: "#f59e0b", url: "/br.mp4" },
      ];

      const resolved = resolveStageComposition(slots, clips, 1920, 1080, 2);
      expect(resolved).toHaveLength(3);

      const hero = resolved.find((s) => s.slotId === "hero")!;
      const tr = resolved.find((s) => s.slotId === "top_right")!;
      const br = resolved.find((s) => s.slotId === "bottom_right")!;

      // Hero slot cell and clip boundary
      expect(hero.pixelRect).toEqual({ x: 0, y: 0, width: 960, height: 1080 });
      expect(hero.clipRect).toEqual({ x: 0, y: 0, width: 960, height: 1080 });

      // TR slot cell and clip boundary
      expect(tr.pixelRect).toEqual({ x: 960, y: 0, width: 960, height: 540 });
      expect(tr.clipRect).toEqual({ x: 960, y: 0, width: 960, height: 540 });

      // BR slot cell and clip boundary
      expect(br.pixelRect).toEqual({ x: 960, y: 540, width: 960, height: 540 });
      expect(br.clipRect).toEqual({ x: 960, y: 540, width: 960, height: 540 });

      // Verification: Hero's clipped region NEVER enters TR or BR's x-space (>= 960)
      expect(hero.clipRect.x + hero.clipRect.width).toBeLessThanOrEqual(tr.clipRect.x);
      expect(hero.clipRect.x + hero.clipRect.width).toBeLessThanOrEqual(br.clipRect.x);

      // TR's clipped region NEVER enters BR's y-space (>= 540)
      expect(tr.clipRect.y + tr.clipRect.height).toBeLessThanOrEqual(br.clipRect.y);

      // Every slot's visible output is strictly bounded to its own cell
      for (const item of resolved) {
        expect(item.clipRect.x).toBeGreaterThanOrEqual(0);
        expect(item.clipRect.y).toBeGreaterThanOrEqual(0);
        expect(item.clipRect.x + item.clipRect.width).toBeLessThanOrEqual(1920);
        expect(item.clipRect.y + item.clipRect.height).toBeLessThanOrEqual(1080);
      }
    });

    it("verifies compute_slot_draw_rect directly in pixel space across Cover, Contain, Stretch, offset, and zoom", () => {
      const srcSize = { width: 1920, height: 1080 };
      const cellRect = { x: 0, y: 0, width: 960, height: 1080 };

      // Cover: fills cell height (1080), overflows width (1920 > 960), centered at x=-480
      const cover = compute_slot_draw_rect(srcSize, cellRect, "cover", 1.0, { x: 0, y: 0 });
      expect(cover.draw_rect).toEqual({ x: -480, y: 0, width: 1920, height: 1080 });
      expect(cover.clip_rect).toEqual(cellRect);

      // Contain: letterboxes inside cell, fits width 960, height 540, centered vertically at y=270
      const contain = compute_slot_draw_rect(srcSize, cellRect, "contain", 1.0, { x: 0, y: 0 });
      expect(contain.draw_rect).toEqual({ x: 0, y: 270, width: 960, height: 540 });
      expect(contain.clip_rect).toEqual(cellRect);

      // Stretch: exact cell dimensions
      const stretch = compute_slot_draw_rect(srcSize, cellRect, "stretch", 1.0, { x: 0, y: 0 });
      expect(stretch.draw_rect).toEqual({ x: 0, y: 0, width: 960, height: 1080 });
      expect(stretch.clip_rect).toEqual(cellRect);

      // Offset: moving content right by 0.2 of cell width shifts center by +192px
      const shifted = compute_slot_draw_rect(srcSize, cellRect, "cover", 1.0, { x: 0.2, y: 0 });
      expect(shifted.draw_rect.x).toBeCloseTo(-288, 1);
      expect(shifted.draw_rect.y).toBe(0);
      expect(shifted.draw_rect.width).toBe(1920);
      expect(shifted.draw_rect.height).toBe(1080);
      expect(shifted.clip_rect).toEqual(cellRect);

      // Zoom: content_scale 1.5 increases draw size to 2880x1620
      const zoomed = compute_slot_draw_rect(srcSize, cellRect, "cover", 1.5, { x: 0, y: 0 });
      expect(zoomed.draw_rect).toEqual({ x: -960, y: -270, width: 2880, height: 1620 });
      expect(zoomed.clip_rect).toEqual(cellRect);
    });
  });
});
