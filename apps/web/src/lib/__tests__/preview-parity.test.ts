import { describe, expect, it } from "vitest";
import { buildCurveLut, buildFramePlan, positionUnitPx } from "@/lib/unified-webgl-compositor";
import { resolveClipGrades } from "@/components/player/CompositorStage";
import type { TimelineClip } from "@/types/editor";

const clip = (patch: Partial<TimelineClip>): TimelineClip =>
  ({
    id: "c",
    name: "c",
    type: "video",
    url: "a.mp4",
    trackId: "v1",
    start: 0,
    duration: 4,
    ...patch,
  }) as TimelineClip;

const scene = (patch: Partial<TimelineClip> = {}) =>
  clip({ id: "s", type: "scene", url: "", trackId: "v2", sceneConfig: {} as never, ...patch });

describe("plan parity between preview and export", () => {
  it("keeps a slot-bound scene inside its stage cell instead of full-frame", () => {
    const stage = clip({
      id: "grid",
      type: "stage",
      url: "",
      trackId: "v3",
      stageSlots: [{ slotId: "a", trackId: "v2", rect: { x: 0, y: 0, width: 50, height: 100 } }] as never,
    });
    const plan = buildFramePlan([stage, scene()], 1, ["v3", "v2"]);
    expect(plan.visualLayers.map((l) => l.clip.id)).toEqual(["grid"]);
    expect(plan.visualLayers[0].slotScenes?.a.id).toBe("s");
    expect(plan.renderList.map((i) => i.kind)).toEqual(["stage"]);
  });

  it("applies a camera-motion node to the media it targets only", () => {
    const motion = clip({
      id: "motion_1",
      url: "",
      trackId: "motion",
      motionPresetId: "motion-zoom-in",
    } as never);
    const plan = buildFramePlan([clip({}), motion], 2);
    expect(plan.visualLayers).toHaveLength(1);
    expect(plan.visualLayers[0].motion).not.toBeNull();
    const elsewhere = { ...motion, targetClipId: "other" } as TimelineClip;
    expect(buildFramePlan([clip({}), elsewhere], 2).visualLayers[0].motion).toBeNull();
  });

  it("scales positions with the frame's short side", () => {
    expect(positionUnitPx(1280, 720)).toBe(1);
    expect(positionUnitPx(3840, 2160)).toBe(3);
    expect(positionUnitPx(1080, 1920)).toBe(1.5);
  });

  it("resamples curve tables into a per-channel lookup", () => {
    const lut = buildCurveLut({ r: "1 0", g: "0 1", b: "0 0.5 0.5" });
    expect([lut[0], lut[1], lut[2], lut[3]]).toEqual([255, 0, 0, 255]);
    expect([lut[1020], lut[1021], lut[1022]]).toEqual([0, 255, 128]);
  });

  it("grades each clip with its own grade plus active adjustment layers only", () => {
    const own = clip({ colorGrade: { exposure: 10 } as never });
    const other = clip({ id: "d", trackId: "v0" });
    const plan = buildFramePlan([own, other], 1, ["v1", "v0"]);
    const seen: Array<unknown> = [];
    const grade = resolveClipGrades([own, other], plan, (cg) => {
      seen.push(cg);
      return {};
    });
    grade("c");
    grade("d");
    expect(seen).toEqual([{ exposure: 10 }, undefined]);
  });

  it("keeps GLSL between-clip transitions synced across the seam without double-draw or gap drop", () => {
    const a = clip({ id: "a", start: 0, duration: 4 });
    const b = clip({
      id: "b",
      start: 4.08,
      duration: 4,
      motionTransition: {
        presetId: "motion-dissolve",
        glsl: "fade",
        duration: 1.0,
        position: "between",
      } as never,
    });

    const before = buildFramePlan([a, b], 3.57, ["v1"]);
    expect(before.renderList.map((i) => i.kind)).toEqual(["visual"]);
    expect(before.visualLayers.map((l) => l.clip.id)).toEqual(["a"]);

    const mid = buildFramePlan([a, b], 4.5, ["v1"]);
    expect(mid.renderList.map((i) => i.kind)).toEqual(["transition"]);
    if (mid.renderList[0]?.kind === "transition") {
      expect(mid.renderList[0].from.clip.id).toBe("a");
      expect(mid.renderList[0].to.clip.id).toBe("b");
    }

    const after = buildFramePlan([a, b], 4.58, ["v1"]);
    expect(after.renderList.map((i) => i.kind)).toEqual(["visual"]);
    expect(after.visualLayers.map((l) => l.clip.id)).toEqual(["b"]);
  });

  it("keeps outgoing clip active under non-GLSL dual transition when outgoing is shorter", () => {
    const a = clip({ id: "a", start: 0, duration: 0.8 });
    const b = clip({
      id: "b",
      start: 0.8,
      duration: 4,
      motionTransition: {
        presetId: "motion-iris",
        duration: 1.5,
        position: "between",
      } as never,
    });

    const lateInTransition = buildFramePlan([a, b], 1.4, ["v1"]);
    expect(lateInTransition.visualLayers.map((l) => l.clip.id)).toEqual(["a", "b"]);
    expect(lateInTransition.visualLayers[1].zIndex).toBeGreaterThan(
      lateInTransition.visualLayers[0].zIndex
    );
  });
});
