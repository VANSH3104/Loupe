import { describe, expect, it } from "vitest";
import { buildGlTransitionShader, GL_TRANSITIONS } from "@/lib/gl-transitions";
import { getCutMotionForClip } from "@/lib/motion-engine";
import { buildFramePlan } from "@/lib/unified-webgl-compositor";
import type { TimelineClip } from "@/types/editor";

const clip = (id: string, start: number, duration: number, glsl?: string): TimelineClip =>
  ({
    id,
    name: id,
    type: "video",
    url: `${id}.mp4`,
    trackId: "v1",
    start,
    duration,
    ...(glsl
      ? { motionTransition: { presetId: "motion-dissolve", glsl, duration: 2, position: "between" } }
      : {}),
  }) as TimelineClip;

const a = clip("a", 0, 4);
const b = clip("b", 4, 4, "wipe");
const kinds = (clips: TimelineClip[], t: number) =>
  buildFramePlan(clips, t).renderList.map((i) => i.kind);

describe("GLSL cut transitions", () => {
  it("blends both clips across the seam, keeping both for media seeking", () => {
    const plan = buildFramePlan([a, b], 4);
    expect(plan.visualLayers.map((l) => l.clip.id)).toEqual(["a", "b"]);
    const [item] = plan.renderList;
    expect(plan.renderList).toHaveLength(1);
    expect(item).toMatchObject({ kind: "transition", glsl: "wipe", progress: 0.5 });
    expect(buildFramePlan([a, b], 3).renderList[0]).toMatchObject({ progress: 0 });
    expect(buildFramePlan([a, b], 5).renderList[0]).toMatchObject({ progress: 1 });
  });

  it("draws clips normally outside the window", () => {
    expect(kinds([a, b], 2.9)).toEqual(["visual"]);
    expect(kinds([a, b], 5.1)).toEqual(["visual"]);
  });

  it("limits the window to half of the shorter clip", () => {
    const short = clip("a", 3, 1);
    expect(buildFramePlan([short, b], 3.2).visualLayers.map((l) => l.clip.id)).toEqual(["a"]);
    expect(kinds([short, b], 3.75)).toEqual(["transition"]);
  });

  it("does nothing without an adjacent outgoing clip", () => {
    expect(buildFramePlan([b], 3.5).visualLayers).toHaveLength(0);
    expect(kinds([b], 4.1)).toEqual(["visual"]);
  });

  it("replaces the camera motion on both sides of the cut", () => {
    expect(getCutMotionForClip(a, [a, b], 3.8)).toBeNull();
    expect(getCutMotionForClip(b, [a, b], 4.2)).toBeNull();
  });

  it("wraps every shader in the u_from/u_to/u_progress/ratio contract", () => {
    expect(new Set(GL_TRANSITIONS.map((t) => t.id)).size).toBe(GL_TRANSITIONS.length);
    for (const t of GL_TRANSITIONS) {
      const src = buildGlTransitionShader(t.body);
      for (const name of ["u_from", "u_to", "u_progress", "ratio", "u_resolution", "vec4 transition"]) {
        expect(src).toContain(name);
      }
    }
  });
});
