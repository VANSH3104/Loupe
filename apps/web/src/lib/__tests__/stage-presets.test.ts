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
} from "../stage-presets";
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
});
