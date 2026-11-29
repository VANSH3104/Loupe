import { describe, expect, it } from "vitest";
import { CAMERA_MOTION_PRESETS } from "../stage-presets";
import {
  buildMotionKeyframesForPreset,
  clampMotionToCoverBounds,
  evaluateEasing,
  evaluateMotionAtTime,
  type MotionKeyframe,
} from "../motion-engine";

describe("Camera Motion & Keyframe Interpolation Engine", () => {
  describe("evaluateEasing", () => {
    it("clamps progress to [0, 1] and handles non-finite values", () => {
      expect(evaluateEasing(-0.5, "linear")).toBe(0);
      expect(evaluateEasing(1.5, "linear")).toBe(1);
      expect(evaluateEasing(Number.NaN, "ease-in-out")).toBe(0);
      expect(evaluateEasing(-Infinity, "ease-out")).toBe(0);
      expect(evaluateEasing(Infinity, "ease-in")).toBe(1);
    });

    it("returns exact 0 and 1 at boundaries for all easing types", () => {
      const types = ["linear", "ease-in", "ease-out", "ease-in-out", "cubic-bezier"] as const;
      for (const type of types) {
        expect(evaluateEasing(0, type, [0.22, 1, 0.36, 1])).toBe(0);
        expect(evaluateEasing(1, type, [0.22, 1, 0.36, 1])).toBe(1);
      }
    });

    it("produces expected curve shapes for ease-in, ease-out, ease-in-out, and cubic-bezier", () => {
      expect(evaluateEasing(0.35, "linear")).toBeCloseTo(0.35, 6);
      expect(evaluateEasing(0.25, "ease-in")).toBeLessThan(0.25);
      expect(evaluateEasing(0.25, "ease-out")).toBeGreaterThan(0.25);

      // ease-in-out is symmetric around 0.5
      expect(evaluateEasing(0.5, "ease-in-out")).toBeCloseTo(0.5, 4);
      const a = evaluateEasing(0.2, "ease-in-out");
      const b = evaluateEasing(0.8, "ease-in-out");
      expect(a + b).toBeCloseTo(1, 4);

      // Cinematic push-in cubic-bezier [0.22, 1, 0.36, 1] rises quickly early
      const pushMid = evaluateEasing(0.5, "cubic-bezier", [0.22, 1, 0.36, 1]);
      expect(pushMid).toBeGreaterThan(0.75);
    });
  });

  describe("All 7 CAMERA_MOTION_PRESETS", () => {
    it("covers every preset defined in CAMERA_MOTION_PRESETS", () => {
      expect(CAMERA_MOTION_PRESETS).toHaveLength(7);
      for (const preset of CAMERA_MOTION_PRESETS) {
        const keyframes = buildMotionKeyframesForPreset(preset.id, 4);
        expect(keyframes.length).toBeGreaterThanOrEqual(2);
        const start = evaluateMotionAtTime(preset.id, 0, 4);
        const mid = evaluateMotionAtTime(preset.id, 2, 4);
        const end = evaluateMotionAtTime(preset.id, 4, 4);
        for (const sample of [start, mid, end]) {
          expect(Number.isFinite(sample.scale)).toBe(true);
          expect(Number.isFinite(sample.offsetX)).toBe(true);
          expect(Number.isFinite(sample.offsetY)).toBe(true);
          expect(Number.isFinite(sample.rotation)).toBe(true);
        }
      }
    });

    it("evaluates Dynamic Zoom (1.0 -> 1.18 -> 1.05)", () => {
      const start = evaluateMotionAtTime("motion-zoom-in", 0, 4);
      const peak = evaluateMotionAtTime("motion-zoom-in", 2, 4);
      const end = evaluateMotionAtTime("motion-zoom-in", 4, 4);

      expect(start.scale).toBeCloseTo(1.0, 5);
      expect(peak.scale).toBeCloseTo(1.18, 5);
      expect(end.scale).toBeCloseTo(1.05, 5);
      expect(peak.offsetX).toBe(0);
      expect(peak.offsetY).toBe(0);
    });

    it("evaluates Cinematic Push-In (1.0 -> 1.15 with [0.22, 1, 0.36, 1])", () => {
      const start = evaluateMotionAtTime("motion-cinematic-push", 0, 5);
      const mid = evaluateMotionAtTime("motion-cinematic-push", 2.5, 5);
      const end = evaluateMotionAtTime("motion-cinematic-push", 5, 5);

      expect(start.scale).toBeCloseTo(1.0, 5);
      expect(mid.scale).toBeGreaterThan(1.1);
      expect(end.scale).toBeCloseTo(1.15, 5);
    });

    it("evaluates Pull-Back Reveal (1.16 -> 1.0)", () => {
      const start = evaluateMotionAtTime("motion-pull-back", 0, 4);
      const mid = evaluateMotionAtTime("motion-pull-back", 2, 4);
      const end = evaluateMotionAtTime("motion-pull-back", 4, 4);

      expect(start.scale).toBeCloseTo(1.16, 5);
      expect(mid.scale).toBeLessThan(1.08);
      expect(end.scale).toBeCloseTo(1.0, 5);
    });

    it("evaluates Pan Left (scale 1.12, offsetX +0.05 -> -0.05)", () => {
      const start = evaluateMotionAtTime("motion-pan-left", 0, 4);
      const mid = evaluateMotionAtTime("motion-pan-left", 2, 4);
      const end = evaluateMotionAtTime("motion-pan-left", 4, 4);

      expect(start.scale).toBeCloseTo(1.12, 5);
      expect(start.offsetX).toBeCloseTo(0.05, 5);
      expect(mid.offsetX).toBeCloseTo(0, 4);
      expect(end.offsetX).toBeCloseTo(-0.05, 5);
      expect(end.offsetY).toBe(0);
    });

    it("evaluates Pan Right (scale 1.12, offsetX -0.05 -> +0.05)", () => {
      const start = evaluateMotionAtTime("motion-pan-right", 0, 4);
      const mid = evaluateMotionAtTime("motion-pan-right", 2, 4);
      const end = evaluateMotionAtTime("motion-pan-right", 4, 4);

      expect(start.scale).toBeCloseTo(1.12, 5);
      expect(start.offsetX).toBeCloseTo(-0.05, 5);
      expect(mid.offsetX).toBeCloseTo(0, 4);
      expect(end.offsetX).toBeCloseTo(0.05, 5);
    });

    it("evaluates Tilt Up (scale 1.12, offsetY +0.05 -> -0.05)", () => {
      const start = evaluateMotionAtTime("motion-tilt-up", 0, 4);
      const mid = evaluateMotionAtTime("motion-tilt-up", 2, 4);
      const end = evaluateMotionAtTime("motion-tilt-up", 4, 4);

      expect(start.scale).toBeCloseTo(1.12, 5);
      expect(start.offsetY).toBeCloseTo(0.05, 5);
      expect(mid.offsetY).toBeCloseTo(0, 4);
      expect(end.offsetY).toBeCloseTo(-0.05, 5);
      expect(end.offsetX).toBe(0);
    });
  });

  describe("Organic Drift determinism & smoothness", () => {
    it("is 100% deterministic across repeated evaluations", () => {
      const first = evaluateMotionAtTime("motion-drift", 1.73, 6);
      const second = evaluateMotionAtTime("motion-drift", 1.73, 6);
      expect(first).toEqual(second);
    });

    it("produces smooth handheld motion within ±0.8 deg rotation and cover bounds", () => {
      const duration = 6;
      const dt = 1 / 60; // 60fps frame step
      let prev = evaluateMotionAtTime("motion-drift", 0, duration);
      let maxDeltaX = 0;
      let maxDeltaY = 0;
      let maxDeltaRot = 0;

      for (let t = dt; t <= duration; t += dt) {
        const curr = evaluateMotionAtTime("motion-drift", t, duration);
        expect(curr.scale).toBeCloseTo(1.08, 5);
        expect(Math.abs(curr.rotation)).toBeLessThanOrEqual(0.8 + 1e-9);

        const maxCoverOffset = (curr.scale - 1) / (2 * curr.scale);
        expect(Math.abs(curr.offsetX)).toBeLessThanOrEqual(maxCoverOffset + 1e-9);
        expect(Math.abs(curr.offsetY)).toBeLessThanOrEqual(maxCoverOffset + 1e-9);

        maxDeltaX = Math.max(maxDeltaX, Math.abs(curr.offsetX - prev.offsetX));
        maxDeltaY = Math.max(maxDeltaY, Math.abs(curr.offsetY - prev.offsetY));
        maxDeltaRot = Math.max(maxDeltaRot, Math.abs(curr.rotation - prev.rotation));
        prev = curr;
      }

      // Frame-to-frame deltas at 60fps must be tiny (no per-frame random jitter)
      expect(maxDeltaX).toBeLessThan(0.002);
      expect(maxDeltaY).toBeLessThan(0.002);
      expect(maxDeltaRot).toBeLessThan(0.05);
    });
  });

  describe("Cover-mode overflow clamping", () => {
    it("clamps offsets to |(scale - 1) / (2 * scale)|", () => {
      const clampedAt1 = clampMotionToCoverBounds({
        scale: 1.0,
        offsetX: 0.1,
        offsetY: -0.1,
        rotation: 1.5,
      });
      expect(clampedAt1).toEqual({ scale: 1.0, offsetX: 0, offsetY: 0, rotation: 1.5 });

      const scale = 1.12;
      const expectedMax = (scale - 1) / (2 * scale);
      const clampedAt112 = clampMotionToCoverBounds({
        scale,
        offsetX: 0.2,
        offsetY: -0.2,
        rotation: -0.5,
      });
      expect(clampedAt112.offsetX).toBeCloseTo(expectedMax, 8);
      expect(clampedAt112.offsetY).toBeCloseTo(-expectedMax, 8);
      expect(clampedAt112.rotation).toBe(-0.5);
    });

    it("respects coverClamp option in evaluateMotionAtTime", () => {
      const customKeyframes: MotionKeyframe[] = [
        { t: 0, scale: 1.0, offsetX: 0.25, offsetY: -0.25, rotation: 0 },
        { t: 1, scale: 1.0, offsetX: 0.25, offsetY: -0.25, rotation: 0 },
      ];

      const clamped = evaluateMotionAtTime("custom", 0.5, 2, { customKeyframes });
      expect(clamped.offsetX).toBe(0);
      expect(clamped.offsetY).toBe(0);

      const unclamped = evaluateMotionAtTime("custom", 0.5, 2, {
        customKeyframes,
        coverClamp: false,
      });
      expect(unclamped.offsetX).toBe(0.25);
      expect(unclamped.offsetY).toBe(-0.25);
    });
  });

  describe("Intensity, customKeyframes, and edge cases", () => {
    it("scales motion proportionally with intensity", () => {
      const zero = evaluateMotionAtTime("motion-cinematic-push", 5, 5, { intensity: 0 });
      expect(zero).toEqual({ scale: 1, offsetX: 0, offsetY: 0, rotation: 0 });

      const doubled = evaluateMotionAtTime("motion-cinematic-push", 5, 5, { intensity: 2 });
      expect(doubled.scale).toBeCloseTo(1.3, 5);
    });

    it("interpolates unsorted customKeyframes and supports easing overrides", () => {
      const customKeyframes: MotionKeyframe[] = [
        { t: 1, scale: 1.2 },
        { t: 0, scale: 1.0 },
      ];
      const linearMid = evaluateMotionAtTime("custom", 1, 2, {
        customKeyframes,
        easing: "linear",
      });
      expect(linearMid.scale).toBeCloseTo(1.1, 5);

      const easeInMid = evaluateMotionAtTime("custom", 1, 2, {
        customKeyframes,
        easing: "ease-in",
      });
      expect(easeInMid.scale).toBeLessThan(1.1);
    });

    it("handles unknown presetId and zero duration safely", () => {
      const unknown = evaluateMotionAtTime("non-existent-preset", 1, 4);
      expect(unknown).toEqual({ scale: 1, offsetX: 0, offsetY: 0, rotation: 0 });

      const zeroDur = evaluateMotionAtTime("motion-zoom-in", 2, 0);
      expect(zeroDur).toEqual({ scale: 1, offsetX: 0, offsetY: 0, rotation: 0 });
    });
  });
});
