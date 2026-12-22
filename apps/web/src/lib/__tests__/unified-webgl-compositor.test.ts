import { describe, expect, it } from "vitest";
import {
  buildFramePlan,
  computeEnvelope,
  extractGradeUniforms,
  parseClipPathForShader,
} from "@/lib/unified-webgl-compositor";
import type { TimelineClip } from "@/types/editor";

function makeClip(overrides: Partial<TimelineClip>): TimelineClip {
  return {
    id: "clip_1",
    name: "Clip 1",
    type: "video",
    trackId: "v1",
    start: 0,
    duration: 4,
    url: "/sample.mp4",
    color: "bg-zinc-800",
    ...overrides,
  };
}

describe("unified-webgl-compositor", () => {
  it("plans dual-clip iris transition with incoming zIndex above outgoing", () => {
    const clipA = makeClip({ id: "a", start: 0, duration: 4 });
    const clipB = makeClip({
      id: "b",
      start: 4,
      duration: 4,
      motionTransition: {
        presetId: "motion-iris",
        name: "Iris Wipe",
        shortLabel: "Iri",
        duration: 1.5,
        position: "between",
      },
    });

    const plan = buildFramePlan([clipA, clipB], 4.1, ["v1"]);
    expect(plan.visualLayers.map((l) => l.clip.id)).toEqual(["a", "b"]);
    expect(plan.visualLayers[1].zIndex).toBeGreaterThan(plan.visualLayers[0].zIndex);
    expect(plan.visualLayers[1].clipPath).toMatch(/^circle\(/);
  });

  it("parses circle and inset clipPaths for GPU shader uniforms", () => {
    const circle = parseClipPathForShader("circle(37.5% at 50% 50%)");
    expect(circle.mode).toBe(1);
    expect(circle.params[0]).toBeCloseTo(0.5);
    expect(circle.params[1]).toBeCloseTo(0.5);
    expect(circle.params[2]).toBeCloseTo(0.375);

    const inset = parseClipPathForShader("inset(0% 25% 0% 10%)");
    expect(inset.mode).toBe(2);
    expect(inset.params).toEqual([0, 0.25, 0, 0.1]);
  });

  it("extracts neutral and graded uniforms accurately", () => {
    expect(extractGradeUniforms(undefined)).toEqual({
      brightness: 1,
      contrast: 1,
      saturation: 1,
      exposure: 0,
      temperature: 0,
      tint: 0,
      gamma: 1,
    });

    const graded = extractGradeUniforms({
      enabled: true,
      brightness: 20,
      contrast: -10,
      saturation: 50,
      exposure: 0.5,
      temperature: 25,
      tint: -20,
      gamma: 1.2,
      lutIntensity: 100,
    } as any);

    expect(graded.brightness).toBeCloseTo(1.2);
    expect(graded.contrast).toBeCloseTo(0.9);
    expect(graded.saturation).toBeCloseTo(1.5);
    expect(graded.exposure).toBeCloseTo(0.5);
    expect(graded.temperature).toBeCloseTo(0.25);
    expect(graded.tint).toBeCloseTo(-0.2);
    expect(graded.gamma).toBeCloseTo(1.2);
  });

  it("computes effect fade envelope cleanly", () => {
    expect(computeEnvelope({ fadeIn: 0.5, fadeOut: 0.5 }, 0.25, 2.0)).toBeCloseTo(0.5);
    expect(computeEnvelope({ fadeIn: 0.5, fadeOut: 0.5 }, 1.0, 2.0)).toBeCloseTo(1.0);
    expect(computeEnvelope({ fadeIn: 0.5, fadeOut: 0.5 }, 1.75, 2.0)).toBeCloseTo(0.5);
  });
});
