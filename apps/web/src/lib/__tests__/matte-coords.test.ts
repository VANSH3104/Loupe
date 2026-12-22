import { describe, expect, it } from "vitest";
import {
  IDENTITY_AFFINE,
  clientPointToMediaUv,
  parseTransformOrigin,
  type Affine2D,
  type MediaHitTestInput,
} from "../matting/matte-coords";
import { appendMatteBrushStroke, createDefaultClipMatteState } from "../matting";

function rotation(deg: number): Affine2D {
  const r = (deg * Math.PI) / 180;
  return { a: Math.cos(r), b: Math.sin(r), c: -Math.sin(r), d: Math.cos(r), e: 0, f: 0 };
}

/** Forward CSS mapping, used to place a known media point on screen. */
function project(input: Omit<MediaHitTestInput, "clientX" | "clientY">, u: number, v: number) {
  const W = input.layoutWidth;
  const H = input.layoutHeight;
  const s = Math.min(W / input.naturalWidth, H / input.naturalHeight);
  const cw = input.naturalWidth * s;
  const ch = input.naturalHeight * s;
  const qx = (W - cw) / 2 + u * cw;
  const qy = (H - ch) / 2 + v * ch;
  const { a, b, c, d, e, f } = input.transform;
  const rx = qx - input.origin.x;
  const ry = qy - input.origin.y;
  const px = input.origin.x + a * rx + c * ry + e;
  const py = input.origin.y + b * rx + d * ry + f;
  const zoom = input.layoutRect.width / W;
  return { clientX: input.layoutRect.left + px * zoom, clientY: input.layoutRect.top + py * zoom };
}

const base: Omit<MediaHitTestInput, "clientX" | "clientY"> = {
  layoutRect: { left: 100, top: 50, width: 800, height: 450 },
  layoutWidth: 800,
  layoutHeight: 450,
  transform: IDENTITY_AFFINE,
  origin: { x: 400, y: 225 },
  naturalWidth: 1920,
  naturalHeight: 1080,
  objectFit: "contain",
};

describe("clientPointToMediaUv", () => {
  it("maps an untransformed 16:9 clip 1:1", () => {
    const r = clientPointToMediaUv({ ...base, clientX: 100 + 200, clientY: 50 + 112.5 });
    expect(r.x).toBeCloseTo(0.25, 6);
    expect(r.y).toBeCloseTo(0.25, 6);
    expect(r.inside).toBe(true);
  });

  it("inverts a 30deg rotation + pan + scale (bounding-rect math would be wrong)", () => {
    const t = rotation(30);
    const input = {
      ...base,
      transform: { a: t.a * 0.6, b: t.b * 0.6, c: t.c * 0.6, d: t.d * 0.6, e: 40, f: -25 },
    };
    for (const [u, v] of [
      [0.2, 0.3],
      [0.8, 0.7],
      [0.5, 0.5],
    ]) {
      const p = project(input, u, v);
      const r = clientPointToMediaUv({ ...input, ...p });
      expect(r.x).toBeCloseTo(u, 6);
      expect(r.y).toBeCloseTo(v, 6);
    }
  });

  it("accounts for pillarboxing of portrait media and ancestor zoom", () => {
    const input = {
      ...base,
      naturalWidth: 1080,
      naturalHeight: 1920,
      layoutRect: { left: 0, top: 0, width: 400, height: 225 }, // stage zoomed to 50%
    };
    const p = project(input, 0.9, 0.1);
    const r = clientPointToMediaUv({ ...input, ...p });
    expect(r.x).toBeCloseTo(0.9, 6);
    expect(r.y).toBeCloseTo(0.1, 6);
    // A click in the black pillarbox is outside the media.
    expect(clientPointToMediaUv({ ...input, clientX: 5, clientY: 100 }).inside).toBe(false);
  });

  it("parses computed transform-origin", () => {
    expect(parseTransformOrigin("12px 34.5px 0px", 100, 100)).toEqual({ x: 12, y: 34.5 });
    expect(parseTransformOrigin("", 100, 60)).toEqual({ x: 50, y: 30 });
  });
});

describe("appendMatteBrushStroke (editor handleAddMatteBrushStroke)", () => {
  const stroke = (scope?: "matte" | "effect" | "text") => ({
    id: "s",
    mode: "add" as const,
    scope,
    points: [{ x: 0.5, y: 0.5 }],
    radius: 0.05,
    softness: 0.3,
  });

  it("keeps the stroke scope", () => {
    const m = appendMatteBrushStroke(undefined, stroke("effect"));
    expect(m.strokes[0].scope).toBe("effect");
  });

  it("enables a new matte for matte-scoped strokes so the edit is visible", () => {
    expect(appendMatteBrushStroke(undefined, stroke()).enabled).toBe(true);
    expect(appendMatteBrushStroke(undefined, stroke()).strokes[0].scope).toBe("matte");
  });

  it("does not switch on the clip cutout for effect or text strokes", () => {
    expect(appendMatteBrushStroke(undefined, stroke("effect")).enabled).toBe(false);
    expect(appendMatteBrushStroke(undefined, stroke("text")).enabled).toBe(false);
  });

  it("preserves an existing matte's enabled flag and strokes", () => {
    const existing = { ...createDefaultClipMatteState(false), strokes: [{ ...stroke("text"), id: "old" }] };
    const m = appendMatteBrushStroke(existing, stroke("matte"));
    expect(m.enabled).toBe(false);
    expect(m.strokes.map((s) => s.id)).toEqual(["old", "s"]);
  });
});
