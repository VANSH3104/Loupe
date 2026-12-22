import { describe, expect, it } from "vitest";
import {
  matteTemporalProcessor,
  refineMaskConfidence,
  toFloatConfidence,
} from "../subject-segmentation";
import { DEFAULT_MATTE_PARAMS } from "../matting";

const W = 32;
const H = 32;

/** Deterministic PRNG so the noisy sequence is reproducible. */
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

/** Static subject (left half = 1, right half = 0) with per-frame uint8 noise, like a real provider. */
function noisyStaticFrame(rand: () => number): Uint8Array {
  const out = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const base = x < W / 2 ? 0.8 : 0.2;
      const v = base + (rand() - 0.5) * 0.08;
      out[y * W + x] = Math.round(Math.max(0, Math.min(1, v)) * 255);
    }
  }
  return out;
}

function meanFrameDelta(frames: Array<Float32Array | Uint8Array>): number {
  let total = 0;
  let count = 0;
  for (let f = 1; f < frames.length; f++) {
    const a = toFloatConfidence(frames[f - 1], W * H);
    const b = toFloatConfidence(frames[f], W * H);
    for (let i = 0; i < W * H; i++) {
      total += Math.abs(a[i] - b[i]);
      count++;
    }
  }
  return total / count;
}

function runSequence(temporalSmoothing: number, key: string): Array<Float32Array | Uint8Array> {
  const rand = lcg(42);
  const params = { ...DEFAULT_MATTE_PARAMS, temporalSmoothing };
  const out: Array<Float32Array | Uint8Array> = [];
  for (let f = 0; f < 24; f++) {
    const raw = noisyStaticFrame(rand);
    out.push(refineMaskConfidence(raw, W, H, params, { cacheKey: key, timeSec: f / 24 }));
  }
  return out;
}

describe("refineMaskConfidence (temporal + spatial on uint8 provider masks)", () => {
  it("normalizes Uint8Array provider output to 0..1 floats", () => {
    const f = toFloatConfidence(new Uint8Array([0, 255, 51]), 3);
    expect(f[0]).toBe(0);
    expect(f[1]).toBe(1);
    expect(f[2]).toBeCloseTo(0.2, 6);
  });

  it("actually refines Uint8Array masks instead of passing them through", () => {
    matteTemporalProcessor.clear();
    const raw = new Uint8Array(W * H).fill(128);
    const out = refineMaskConfidence(raw, W, H, DEFAULT_MATTE_PARAMS, { cacheKey: "a", timeSec: 0 });
    expect(out).toBeInstanceOf(Float32Array);
  });

  it("a static noisy uint8 sequence has lower frame-to-frame delta with smoothing on", () => {
    matteTemporalProcessor.clear();
    const rawDelta = meanFrameDelta(
      (() => {
        const rand = lcg(42);
        return Array.from({ length: 24 }, () => noisyStaticFrame(rand));
      })()
    );
    const offDelta = meanFrameDelta(runSequence(0, "off"));
    const onDelta = meanFrameDelta(runSequence(0.9, "on"));
    expect(onDelta).toBeLessThan(offDelta);
    expect(onDelta).toBeLessThan(rawDelta * 0.5);
  });

  it("returns the input untouched only when the caller already stabilized it", () => {
    const raw = new Uint8Array(W * H);
    expect(refineMaskConfidence(raw, W, H, DEFAULT_MATTE_PARAMS, { alreadyStabilized: true })).toBe(raw);
  });
});
