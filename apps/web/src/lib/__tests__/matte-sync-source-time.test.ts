import { describe, expect, it } from "vitest";
import {
  resolveClipSourceIn,
  resolveClipSourceTime,
  resolveTimelineTimeFromSourceTime,
} from "@/lib/matting";

describe("canonical clip source time (sourceIn ?? offset ?? 0)", () => {
  it("prefers sourceIn over the legacy offset", () => {
    expect(resolveClipSourceIn({ sourceIn: 4, offset: 1 })).toBe(4);
    expect(resolveClipSourceIn({ offset: 1 })).toBe(1);
    expect(resolveClipSourceIn({})).toBe(0);
  });

  it("keeps an explicit sourceIn of 0 instead of falling back to offset", () => {
    expect(resolveClipSourceIn({ sourceIn: 0, offset: 3 })).toBe(0);
  });

  it("rejects non-finite and negative source-in values", () => {
    expect(resolveClipSourceIn({ sourceIn: Number.NaN })).toBe(0);
    expect(resolveClipSourceIn({ sourceIn: -2 })).toBe(0);
  });

  it("maps timeline time through sourceIn when offset is absent", () => {
    const clip = { start: 10, duration: 5, sourceIn: 2.5 };
    expect(resolveClipSourceTime(clip, 10)).toBeCloseTo(2.5, 9);
    expect(resolveClipSourceTime(clip, 12)).toBeCloseTo(4.5, 9);
  });

  it("applies speed and reverse on top of sourceIn", () => {
    expect(resolveClipSourceTime({ start: 0, duration: 4, sourceIn: 1, speed: 2 }, 1)).toBeCloseTo(3, 9);
    expect(
      resolveClipSourceTime({ start: 0, duration: 4, sourceIn: 1, reverse: true }, 1)
    ).toBeCloseTo(4, 9);
  });

  it("inverse mapping uses the same sourceIn", () => {
    const clip = { start: 3, duration: 6, sourceIn: 2, speed: 1.5 };
    const src = resolveClipSourceTime(clip, 5);
    expect(resolveTimelineTimeFromSourceTime(clip, src)).toBeCloseTo(5, 9);
  });
});
