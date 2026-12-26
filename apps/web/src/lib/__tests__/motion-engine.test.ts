import { describe, expect, it } from "vitest";
import { CAMERA_MOTION_PRESETS } from "../stage-presets";
import {
  CUT_ADJACENCY_TOLERANCE_SEC,
  buildMotionKeyframesForPreset,
  clampMotionToCoverBounds,
  clearCustomMotionPresets,
  evaluateEasing,
  evaluateMotionAtTime,
  evaluateCutTransition,
  getCutMotionForClip,
  getCustomMotionPreset,
  isAdjacentCut,
  listCustomMotionPresets,
  registerCustomMotionPreset,
  type CutClipMotionInput,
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

  describe("All 28 CAMERA_MOTION_PRESETS", () => {
    it("covers every preset defined in CAMERA_MOTION_PRESETS", () => {
      expect(CAMERA_MOTION_PRESETS).toHaveLength(28);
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

    it("evaluates Tilt Down (scale 1.12, offsetY -0.05 -> +0.05)", () => {
      const start = evaluateMotionAtTime("motion-tilt-down", 0, 4);
      const mid = evaluateMotionAtTime("motion-tilt-down", 2, 4);
      const end = evaluateMotionAtTime("motion-tilt-down", 4, 4);

      expect(start.scale).toBeCloseTo(1.12, 5);
      expect(start.offsetY).toBeCloseTo(-0.05, 5);
      expect(mid.offsetY).toBeCloseTo(0, 4);
      expect(end.offsetY).toBeCloseTo(0.05, 5);
      expect(end.offsetX).toBe(0);
    });

    it("evaluates Whip Pan (scale 1.22, directional sweep within cover bounds)", () => {
      const start = evaluateMotionAtTime("motion-whip-pan", 0, 4);
      const mid = evaluateMotionAtTime("motion-whip-pan", 2, 4);
      const end = evaluateMotionAtTime("motion-whip-pan", 4, 4);

      expect(start.scale).toBeCloseTo(1.22, 5);
      expect(start.offsetX).toBeCloseTo(-0.08, 5);
      expect(mid.offsetX).toBeCloseTo(0, 4);
      expect(end.offsetX).toBeCloseTo(0.08, 5);
    });

    it("evaluates Crash Zoom (1.0 -> 1.35 -> 1.0)", () => {
      const start = evaluateMotionAtTime("motion-crash-zoom", 0, 4);
      const peak = evaluateMotionAtTime("motion-crash-zoom", 2, 4);
      const end = evaluateMotionAtTime("motion-crash-zoom", 4, 4);

      expect(start.scale).toBeCloseTo(1.0, 5);
      expect(peak.scale).toBeCloseTo(1.35, 5);
      expect(end.scale).toBeCloseTo(1.0, 5);
    });

    it("evaluates Dutch Tilt (scale 1.14, rotation -3.5 -> +3.5)", () => {
      const start = evaluateMotionAtTime("motion-dutch-tilt", 0, 4);
      const mid = evaluateMotionAtTime("motion-dutch-tilt", 2, 4);
      const end = evaluateMotionAtTime("motion-dutch-tilt", 4, 4);

      expect(start.scale).toBeCloseTo(1.14, 5);
      expect(start.rotation).toBeCloseTo(-3.5, 5);
      expect(mid.rotation).toBeCloseTo(0, 4);
      expect(end.rotation).toBeCloseTo(3.5, 5);
    });

    it("evaluates Breathing Zoom (1.0 -> 1.06 -> 1.0)", () => {
      const start = evaluateMotionAtTime("motion-breathing", 0, 4);
      const peak = evaluateMotionAtTime("motion-breathing", 2, 4);
      const end = evaluateMotionAtTime("motion-breathing", 4, 4);

      expect(start.scale).toBeCloseTo(1.0, 5);
      expect(peak.scale).toBeCloseTo(1.06, 5);
      expect(end.scale).toBeCloseTo(1.0, 5);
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
    it("clamps offsets to |(scale - 1) / (2 * scale)| when unrotated and expands scale when rotated", () => {
      const clampedAt1 = clampMotionToCoverBounds({
        scale: 1.0,
        offsetX: 0.1,
        offsetY: -0.1,
        rotation: 0,
      });
      expect(clampedAt1).toEqual({ scale: 1.0, offsetX: 0, offsetY: 0, rotation: 0 });

      const scale = 1.12;
      const expectedMax = (scale - 1) / (2 * scale);
      const clampedAt112 = clampMotionToCoverBounds({
        scale,
        offsetX: 0.2,
        offsetY: -0.2,
        rotation: 0,
      });
      expect(clampedAt112.offsetX).toBeCloseTo(expectedMax, 8);
      expect(clampedAt112.offsetY).toBeCloseTo(-expectedMax, 8);

      const rotated = clampMotionToCoverBounds({
        scale: 1.0,
        offsetX: 0.1,
        offsetY: -0.1,
        rotation: 1.5,
      });
      expect(rotated.scale).toBeGreaterThan(1.0);
      expect(rotated.offsetX).toBe(0);
      expect(rotated.offsetY).toBe(0);
      expect(rotated.rotation).toBe(1.5);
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
      // Exponential (log-space) scale interpolation: 1.0 * (1.2/1.0)^0.5 = sqrt(1.2)
      expect(linearMid.scale).toBeCloseTo(Math.sqrt(1.2), 5);

      const easeInMid = evaluateMotionAtTime("custom", 1, 2, {
        customKeyframes,
        easing: "ease-in",
      });
      expect(easeInMid.scale).toBeLessThan(linearMid.scale);
    });

    it("evaluates cut-seam transitions bridging outgoing Clip A to incoming Clip B", () => {
      const seam = 5.0;
      const dur = 1.0;

      // Cinematic Push-In: continuous slow push on both sides (1.0 -> 1.18 outgoing, 1.0 -> 1.18 incoming)
      const outStart = evaluateCutTransition("motion-cinematic-push", 4.5, seam, dur, "outgoing");
      const outEnd = evaluateCutTransition("motion-cinematic-push", 5.0, seam, dur, "outgoing");
      expect(outStart.scale).toBeCloseTo(1.0, 4);
      expect(outEnd.scale).toBeCloseTo(1.18, 4);

      const inStart = evaluateCutTransition("motion-cinematic-push", 5.0, seam, dur, "incoming");
      const inEnd = evaluateCutTransition("motion-cinematic-push", 5.5, seam, dur, "incoming");
      expect(inStart.scale).toBeCloseTo(1.0, 4);
      expect(inEnd.scale).toBeCloseTo(1.18, 4);

      // Whip Pan starts & ends at scale 1.0 with zero sudden zoom pop and Cover clamping
      const panStart = evaluateCutTransition("motion-pan-left", 4.5, seam, dur, "outgoing");
      const panOut = evaluateCutTransition("motion-pan-left", 5.0, seam, dur, "outgoing");
      const panIn = evaluateCutTransition("motion-pan-left", 5.0, seam, dur, "incoming");
      const panEnd = evaluateCutTransition("motion-pan-left", 5.5, seam, dur, "incoming");
      expect(panStart.scale).toBeCloseTo(1.0, 4);
      expect(panEnd.scale).toBeCloseTo(1.0, 4);
      expect(panOut.offsetX).toBeLessThan(0);
      expect(panIn.offsetX).toBeGreaterThan(0);
    });

    it("applies linear, ease-in, ease-out, and ease-in-out overrides in evaluateCutTransition", () => {
      const seam = 4.0;
      const dur = 2.0; // incoming window [4.0, 5.0], quarter point at 4.25 (progress=0.25)
      const tQuarter = 4.25;

      const linear = evaluateCutTransition("motion-zoom-in", tQuarter, seam, dur, "incoming", {
        easing: "linear",
      });
      const easeIn = evaluateCutTransition("motion-zoom-in", tQuarter, seam, dur, "incoming", {
        easing: "ease-in",
      });
      const easeOut = evaluateCutTransition("motion-zoom-in", tQuarter, seam, dur, "incoming", {
        easing: "ease-out",
      });
      const easeInOut = evaluateCutTransition("motion-zoom-in", tQuarter, seam, dur, "incoming", {
        easing: "ease-in-out",
      });

      // Incoming zoom-in decelerates from 1.3 -> 1.0:
      // ease-in moves slowest at start (stays closer to 1.3), ease-out moves fastest at start (closer to 1.0)
      expect(easeIn.scale).toBeGreaterThan(linear.scale);
      expect(linear.scale).toBeGreaterThan(easeOut.scale);
      expect(easeInOut.scale).toBeGreaterThan(easeOut.scale);
    });

    it("handles unknown presetId and zero duration safely", () => {
      const unknown = evaluateMotionAtTime("non-existent-preset", 1, 4);
      expect(unknown).toEqual({ scale: 1, offsetX: 0, offsetY: 0, rotation: 0 });

      const zeroDur = evaluateMotionAtTime("motion-zoom-in", 2, 0);
      expect(zeroDur).toEqual({ scale: 1, offsetX: 0, offsetY: 0, rotation: 0 });
    });

    it("supports customKeyframes and custom cubic-bezier in evaluateCutTransition", () => {
      const seam = 5.0;
      const dur = 1.0; // between: [4.5, 5.0] outgoing, [5.0, 5.5] incoming
      const customKeyframes: MotionKeyframe[] = [
        { t: 0, scale: 1.0, offsetX: 0, offsetY: 0, rotation: 0, easing: "linear" },
        { t: 0.5, scale: 1.3, offsetX: -0.08, offsetY: 0.04, rotation: -3, easing: "linear" },
        { t: 1.0, scale: 1.0, offsetX: 0, offsetY: 0, rotation: 0 },
      ];

      const outStart = evaluateCutTransition("custom-ai", 4.5, seam, dur, "outgoing", {
        alignment: "between",
        customKeyframes,
      });
      const outEnd = evaluateCutTransition("custom-ai", 5.0, seam, dur, "outgoing", {
        alignment: "between",
        customKeyframes,
      });
      const inStart = evaluateCutTransition("custom-ai", 5.0, seam, dur, "incoming", {
        alignment: "between",
        customKeyframes,
      });
      const inEnd = evaluateCutTransition("custom-ai", 5.5, seam, dur, "incoming", {
        alignment: "between",
        customKeyframes,
      });

      expect(outStart.scale).toBeCloseTo(1.0, 4);
      expect(outEnd.scale).toBeCloseTo(1.3, 4);
      expect(outEnd.offsetX).toBeCloseTo(-0.08, 4);
      expect(outEnd.rotation).toBeCloseTo(-3, 4);
      expect(inStart.scale).toBeCloseTo(1.3, 4);
      expect(inEnd.scale).toBeCloseTo(1.0, 4);

      const bezierMid = evaluateCutTransition("motion-zoom-in", 5.25, seam, dur, "incoming", {
        easing: "cubic-bezier",
        bezier: [0.1, 0.9, 0.2, 1],
      });
      const linearMid = evaluateCutTransition("motion-zoom-in", 5.25, seam, dur, "incoming", {
        easing: "linear",
      });
      expect(bezierMid.scale).toBeLessThan(linearMid.scale);
    });
  });

  describe("Cut-Seam Adjacency, Combination, Modes, and Cover Clamp", () => {
    it("detects adjacency accurately (exact, within tolerance, gap, overlap)", () => {
      expect(CUT_ADJACENCY_TOLERANCE_SEC).toBe(0.25);
      const a = { id: "a", start: 0, duration: 4, trackId: "v1" };

      expect(isAdjacentCut(a, { id: "b1", start: 4.0, duration: 3, trackId: "v1" })).toBe(true);
      expect(isAdjacentCut(a, { id: "b2", start: 4.2, duration: 3, trackId: "v1" })).toBe(true);
      expect(isAdjacentCut(a, { id: "b3", start: 4.5, duration: 3, trackId: "v1" })).toBe(false);
      expect(isAdjacentCut(a, { id: "b4", start: 4.75, duration: 3, trackId: "v1" })).toBe(false);
      expect(isAdjacentCut(a, { id: "b5", start: 3.5, duration: 3, trackId: "v1" })).toBe(false);
      expect(isAdjacentCut(a, { id: "b6", start: 4.0, duration: 3, trackId: "v2" })).toBe(false);
    });

    it("evaluates both incoming and outgoing cut transitions on middle clip B in A -> B -> C", () => {
      const clips: CutClipMotionInput[] = [
        { id: "A", start: 0, duration: 4, trackId: "v1" },
        {
          id: "B",
          start: 4,
          duration: 1.0,
          trackId: "v1",
          motionTransition: {
            presetId: "motion-zoom-in",
            duration: 2.0,
            intensity: 1,
            easing: "linear",
            position: "between",
          },
        },
        {
          id: "C",
          start: 5,
          duration: 4,
          trackId: "v1",
          motionTransition: {
            presetId: "motion-pan-left",
            duration: 2.0,
            intensity: 1,
            easing: "linear",
            position: "between",
          },
        },
      ];

      // Clip B has duration 1.0s with both incoming & outgoing transitions -> each capped to 0.5s ([4.0, 4.5] and [4.5, 5.0])
      const atBStart = getCutMotionForClip(clips[1], clips, 4.0);
      expect(atBStart).not.toBeNull();
      expect(atBStart!.scale).toBeCloseTo(1.3, 4); // incoming zoom-in at t=0

      const atBEnd = getCutMotionForClip(clips[1], clips, 5.0);
      expect(atBEnd).not.toBeNull();
      expect(atBEnd!.scale).toBeCloseTo(1.28, 4); // outgoing pan-left from C at seam
      expect(atBEnd!.offsetX).toBeLessThan(0);

      // Outside both windows (e.g. if B were longer) returns null
      const longClips: CutClipMotionInput[] = [
        { id: "A", start: 0, duration: 4, trackId: "v1" },
        { ...clips[1], duration: 5.0 },
        { ...clips[2], start: 9.0 },
      ];
      expect(getCutMotionForClip(longClips[1], longClips, 6.5)).toBeNull();
    });

    it("does not hijack non-directional presets when direction is passed", () => {
      const res = evaluateCutTransition("motion-zoom-in", 5.25, 5.0, 1.0, "incoming", {
        direction: "left",
        easing: "linear",
      });
      expect(res.offsetX).toBe(0);
      expect(res.offsetY).toBe(0);
      expect(res.scale).toBeGreaterThan(1.0);
    });

    it("produces distinct curves for Dynamic Zoom, Cinematic Push-In, and Pull-Back Reveal", () => {
      const seam = 5.0;
      const dur = 1.0;

      const zoomOut = evaluateCutTransition("motion-zoom-in", 4.75, seam, dur, "outgoing", { easing: "linear" });
      const zoomIn = evaluateCutTransition("motion-zoom-in", 5.25, seam, dur, "incoming", { easing: "linear" });

      const pushOut = evaluateCutTransition("motion-cinematic-push", 4.75, seam, dur, "outgoing", { easing: "linear" });
      const pushInStart = evaluateCutTransition("motion-cinematic-push", 5.0, seam, dur, "incoming", { easing: "linear" });

      const pullOut = evaluateCutTransition("motion-pull-back", 4.75, seam, dur, "outgoing", { easing: "linear" });
      const pullInStart = evaluateCutTransition("motion-pull-back", 5.0, seam, dur, "incoming", { easing: "linear" });

      expect(zoomOut.scale).toBeGreaterThan(pushOut.scale);
      expect(zoomIn.scale).toBeGreaterThan(1.1);
      expect(pushInStart.scale).toBeCloseTo(1.0, 4);
      expect(pullOut.scale).toBeCloseTo(1.0, 4);
      expect(pullInStart.scale).toBeCloseTo(1.22, 4);
    });

    it("maintains continuity for out/between/in alignments and identity outside window", () => {
      const seam = 5.0;
      const dur = 1.0;

      for (const preset of CAMERA_MOTION_PRESETS) {
        // Pull-back "out" must start at 1.0 (no pop)
        const outStart = evaluateCutTransition(preset.id, seam - dur, seam, dur, "outgoing", {
          alignment: "out",
        });
        expect(outStart.scale).toBeCloseTo(1.0, 4);

        // "in" ends at 1.0 for zoom/pull/pan/push/drift
        const inEnd = evaluateCutTransition(preset.id, seam + dur, seam, dur, "incoming", {
          alignment: "in",
        });
        expect(inEnd.scale).toBeCloseTo(1.0, 4);

        // Identity outside window via getCutMotionForClip
        const clipA: CutClipMotionInput = { id: "a", start: 0, duration: 5, trackId: "v1" };
        const clipB: CutClipMotionInput = {
          id: "b",
          start: 5,
          duration: 5,
          trackId: "v1",
          motionTransition: { presetId: preset.id, duration: 1.0, position: "between" },
        };
        expect(getCutMotionForClip(clipA, [clipA, clipB], 1.0)).toBeNull();
        expect(getCutMotionForClip(clipB, [clipA, clipB], 8.0)).toBeNull();
      }
    });

    it("never exposes cover edges for any preset at intensity 0.25, 1.0, and 2.0", () => {
      const intensities = [0.25, 1.0, 2.0];
      const alignments: Array<"out" | "between" | "in"> = ["out", "between", "in"];
      for (const preset of CAMERA_MOTION_PRESETS) {
        if (preset.id === "motion-fly" || preset.id === "motion-push-transition") continue;
        for (const intensity of intensities) {
          for (const alignment of alignments) {
            for (const phase of ["outgoing", "incoming"] as const) {
              for (const frac of [0, 0.25, 0.5, 0.75, 1]) {
                const t = phase === "outgoing" ? 5.0 - (1 - frac) : 5.0 + frac;
                const evalRes = evaluateCutTransition(preset.id, t, 5.0, 1.0, phase, {
                  intensity,
                  alignment,
                  coverClamp: true,
                });
                const maxBound = Math.max(0, (evalRes.scale - 1) / (2 * evalRes.scale)) + 1e-6;
                expect(Math.abs(evalRes.offsetX)).toBeLessThanOrEqual(maxBound);
                expect(Math.abs(evalRes.offsetY)).toBeLessThanOrEqual(maxBound);
              }
            }
          }
        }
      }
    });

    it("evaluates cut transitions for Tilt Down, Whip Pan, Crash Zoom, Dutch Tilt, and Breathing Zoom", () => {
      const seam = 5.0;
      const dur = 1.0;

      // Tilt Down: directional down pan in between mode (+Y outgoing, -Y incoming)
      const tiltOut = evaluateCutTransition("motion-tilt-down", 5.0, seam, dur, "outgoing");
      const tiltIn = evaluateCutTransition("motion-tilt-down", 5.0, seam, dur, "incoming");
      expect(tiltOut.offsetY).toBeGreaterThan(0);
      expect(tiltIn.offsetY).toBeLessThan(0);
      expect(tiltOut.offsetX).toBe(0);

      // Whip Pan: defaults to "right" with preZoom = 1.34, supports direction override
      const whipRightOut = evaluateCutTransition("motion-whip-pan", 5.0, seam, dur, "outgoing");
      const whipRightIn = evaluateCutTransition("motion-whip-pan", 5.0, seam, dur, "incoming");
      expect(whipRightOut.scale).toBeCloseTo(1.34, 4);
      expect(whipRightOut.offsetX).toBeGreaterThan(0);
      expect(whipRightIn.offsetX).toBeLessThan(0);

      const whipUpOut = evaluateCutTransition("motion-whip-pan", 5.0, seam, dur, "outgoing", {
        direction: "up",
      });
      expect(whipUpOut.offsetY).toBeLessThan(0);
      expect(whipUpOut.offsetX).toBe(0);

      // Fade: 1 -> 0 outgoing, 0 -> 1 incoming
      const fadeOutEnd = evaluateCutTransition("motion-fade", 5.0, seam, dur, "outgoing");
      const fadeInStart = evaluateCutTransition("motion-fade", 5.0, seam, dur, "incoming");
      const fadeInEnd = evaluateCutTransition("motion-fade", 5.5, seam, dur, "incoming");
      expect(fadeOutEnd.opacity).toBeCloseTo(0, 4);
      expect(fadeInStart.opacity).toBeCloseTo(0, 4);
      expect(fadeInEnd.opacity).toBeCloseTo(1, 4);

      // Fly: dual-clip cross-fly (Clip A stays visible underneath, Clip B flies in on top)
      const flyOut = evaluateCutTransition("motion-fly", 5.0, seam, dur, "outgoing", {
        direction: "right",
        easing: "linear",
      });
      const flyIn = evaluateCutTransition("motion-fly", 5.0, seam, dur, "incoming", {
        direction: "right",
        easing: "linear",
      });
      expect(flyOut.opacity).toBeGreaterThan(0.5);
      expect(flyIn.offsetX).toBeCloseTo(-0.125, 4);
      expect(flyIn.opacity).toBeCloseTo(0.5, 4);

      // Push: Clip A and Clip B move simultaneously across [seam - span, seam + span] (zero black gap)
      const pushOut = evaluateCutTransition("motion-push-transition", 5.0, seam, dur, "outgoing", {
        direction: "left",
        easing: "linear",
      });
      const pushIn = evaluateCutTransition("motion-push-transition", 5.0, seam, dur, "incoming", {
        direction: "left",
        easing: "linear",
      });
      expect(pushOut.offsetX).toBeCloseTo(-0.5, 4);
      expect(pushIn.offsetX).toBeCloseTo(0.5, 4);
      expect(Math.abs(pushOut.offsetX - pushIn.offsetX)).toBeCloseTo(1.0, 4);

      // Slide: directional clipPath inset reveal over Clip A
      const slideInMid = evaluateCutTransition("motion-slide", 5.0, seam, dur, "incoming", {
        direction: "right",
        easing: "linear",
      });
      expect(slideInMid.clipPath).toContain("inset(");

      // Dissolve, Flash, Iris Reveal, Spin
      const dissolveOut = evaluateCutTransition("motion-dissolve", 5.0, seam, dur, "outgoing");
      const dissolveIn = evaluateCutTransition("motion-dissolve", 5.0, seam, dur, "incoming", {
        easing: "linear",
      });
      expect(dissolveOut.opacity).toBeCloseTo(1.0, 4);
      expect(dissolveIn.opacity).toBeCloseTo(0.5, 4);

      const flashOut = evaluateCutTransition("motion-flash", 5.0, seam, dur, "outgoing");
      expect(flashOut.opacity).toBeCloseTo(0.1, 4);
      expect(flashOut.scale).toBeCloseTo(1.12, 4);

      const irisIn = evaluateCutTransition("motion-iris", 5.0, seam, dur, "incoming", {
        easing: "linear",
      });
      expect(irisIn.clipPath).toContain("circle(");

      const spinOut = evaluateCutTransition("motion-spin", 5.0, seam, dur, "outgoing");
      expect(spinOut.rotation).toBeCloseTo(18, 4);
      expect(spinOut.scale).toBeCloseTo(1.35, 4);

      // Crash Zoom: 1 -> 1.45 outgoing, 1.45 -> 1 incoming
      const crashOutStart = evaluateCutTransition("motion-crash-zoom", 4.5, seam, dur, "outgoing");
      const crashOutEnd = evaluateCutTransition("motion-crash-zoom", 5.0, seam, dur, "outgoing");
      const crashInStart = evaluateCutTransition("motion-crash-zoom", 5.0, seam, dur, "incoming");
      const crashInEnd = evaluateCutTransition("motion-crash-zoom", 5.5, seam, dur, "incoming");
      expect(crashOutStart.scale).toBeCloseTo(1.0, 4);
      expect(crashOutEnd.scale).toBeCloseTo(1.45, 4);
      expect(crashInStart.scale).toBeCloseTo(1.45, 4);
      expect(crashInEnd.scale).toBeCloseTo(1.0, 4);

      // Dutch Tilt: ±3.5° across "between" and sin(PI * rawProgress) taper in "in"/"out"
      const dutchOut = evaluateCutTransition("motion-dutch-tilt", 5.0, seam, dur, "outgoing", {
        alignment: "between",
      });
      const dutchIn = evaluateCutTransition("motion-dutch-tilt", 5.0, seam, dur, "incoming", {
        alignment: "between",
      });
      expect(dutchOut.scale).toBeCloseTo(1.14, 4);
      expect(dutchOut.rotation).toBeCloseTo(-3.5, 4);
      expect(dutchIn.rotation).toBeCloseTo(3.5, 4);

      const dutchSingleMid = evaluateCutTransition("motion-dutch-tilt", 5.5, seam, dur, "incoming", {
        alignment: "in",
      });
      const dutchSingleEnd = evaluateCutTransition("motion-dutch-tilt", 6.0, seam, dur, "incoming", {
        alignment: "in",
      });
      expect(dutchSingleMid.scale).toBeCloseTo(1.14, 4);
      expect(dutchSingleMid.rotation).toBeCloseTo(3.5, 4);
      expect(dutchSingleEnd.scale).toBeCloseTo(1.0, 4);
      expect(dutchSingleEnd.rotation).toBeCloseTo(0, 4);

      // Breathing Zoom: subtle 1.0 -> 1.06 -> 1.0 pulse
      const breathMid = evaluateCutTransition("motion-breathing", 5.5, seam, dur, "incoming", {
        alignment: "in",
      });
      expect(breathMid.scale).toBeCloseTo(1.06, 4);
    });

    it("passes direction through getCutMotionForClip for motion-tilt-down and motion-whip-pan", () => {
      const clipA: CutClipMotionInput = { id: "a", start: 0, duration: 5, trackId: "v1" };
      const clipB: CutClipMotionInput = {
        id: "b",
        start: 5,
        duration: 5,
        trackId: "v1",
        motionTransition: {
          presetId: "motion-whip-pan",
          duration: 1.0,
          direction: "left",
          position: "between",
        },
      };
      const atSeamOut = getCutMotionForClip(clipA, [clipA, clipB], 5.0);
      expect(atSeamOut).not.toBeNull();
      expect(atSeamOut!.offsetX).toBeLessThan(0);

      const clipC: CutClipMotionInput = {
        id: "c",
        start: 5,
        duration: 5,
        trackId: "v1",
        motionTransition: {
          presetId: "motion-tilt-down",
          duration: 1.0,
          direction: "up",
          position: "between",
        },
      };
      const tiltOverridden = getCutMotionForClip(clipA, [clipA, clipC], 5.0);
      expect(tiltOverridden).not.toBeNull();
      expect(tiltOverridden!.offsetY).toBeLessThan(0);
    });

    it("supports pro easings (snappy, expo-out, spring) and runtime AI custom preset registry", () => {
      expect(evaluateEasing(0.3, "snappy")).toBeGreaterThan(0.5);
      expect(evaluateEasing(0.3, "expo-out")).toBeGreaterThan(0.7);
      expect(evaluateEasing(0.5, "spring")).toBeGreaterThan(1.0);

      clearCustomMotionPresets();
      registerCustomMotionPreset({
        id: "ai-custom-whip-zoom",
        name: "AI Whip Zoom",
        shortLabel: "AIWZ",
        keyframes: [
          { t: 0, scale: 1.0, offsetX: 0, offsetY: 0, rotation: 0, easing: "spring" },
          { t: 0.5, scale: 1.25, offsetX: 0.05, offsetY: 0, rotation: 2, easing: "expo-out" },
          { t: 1.0, scale: 1.0, offsetX: 0, offsetY: 0, rotation: 0 },
        ],
      });

      expect(getCustomMotionPreset("ai-custom-whip-zoom")?.name).toBe("AI Whip Zoom");
      expect(listCustomMotionPresets()).toHaveLength(1);

      const aiClipEval = evaluateMotionAtTime("ai-custom-whip-zoom", 1, 2);
      expect(aiClipEval.scale).toBeCloseTo(1.25, 3);

      const aiCutEval = evaluateCutTransition("ai-custom-whip-zoom", 5.0, 5.0, 1.0, "outgoing");
      expect(aiCutEval.scale).toBeCloseTo(1.25, 3);

      clearCustomMotionPresets();
      expect(listCustomMotionPresets()).toHaveLength(0);
    });
  });
});
