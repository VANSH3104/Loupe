import { describe, expect, it } from "vitest";
import {
  isBackgroundLayerClip,
  resolveLayerZIndex,
  sceneTrackIds,
  sortLayersForComposite,
  type LayerOrderInput,
} from "@/lib/layer-order";

type Item = LayerOrderInput & { id: string };

const ids = (items: Item[]) => items.map((i) => i.id);

describe("layer-order", () => {
  // Top track first, as in the timeline UI.
  const tracks = ["t_text", "t_fx", "v2", "v1"];

  it("puts background scenes behind media, interleaves main layers by track, then text, then captions", () => {
    const items: Item[] = [
      { id: "caption", kind: "caption", trackId: "t_text", start: 0 },
      { id: "text_low", kind: "text", trackId: "v1", start: 0 },
      { id: "fx_mid", kind: "effect", trackId: "t_fx", start: 0 },
      { id: "video_top", kind: "visual", trackId: "v2", start: 0 },
      { id: "video_base", kind: "visual", trackId: "v1", start: 0 },
      { id: "bg_scene", kind: "scene", trackId: "t_text", start: 0, isBackground: true },
      { id: "fg_scene", kind: "scene", trackId: "v2", start: 0 },
    ];
    expect(ids(sortLayersForComposite(items, (i) => i, tracks))).toEqual([
      "bg_scene",
      "video_base",
      "video_top",
      "fg_scene",
      "fx_mid",
      "text_low",
      "caption",
    ]);
  });

  it("keeps text above every main-band layer even when the text track is lowest", () => {
    const text: Item = { id: "t", kind: "text", trackId: "v1", start: 0 };
    const topVideo: Item = { id: "v", kind: "visual", trackId: "t_text", start: 0, boost: 1 };
    expect(resolveLayerZIndex(text, tracks)).toBeGreaterThan(resolveLayerZIndex(topVideo, tracks));
  });

  it("keeps background band below the lowest media layer", () => {
    const bg: Item = { id: "b", kind: "effect", trackId: "t_text", start: 0, isBackground: true };
    const low: Item = { id: "v", kind: "visual", trackId: "v1", start: 0 };
    expect(resolveLayerZIndex(bg, tracks)).toBeLessThan(resolveLayerZIndex(low, tracks));
    expect(resolveLayerZIndex(bg, tracks)).toBeGreaterThanOrEqual(2);
  });

  it("orders an incoming dual-transition clip above the outgoing clip on the same track", () => {
    const out: Item = { id: "out", kind: "visual", trackId: "v1", start: 0 };
    const inc: Item = { id: "in", kind: "visual", trackId: "v1", start: 4, boost: 1 };
    expect(ids(sortLayersForComposite([inc, out], (i) => i, tracks))).toEqual(["out", "in"]);
  });

  it("is deterministic without trackOrderIds (falls back to input order)", () => {
    const items: Item[] = [
      { id: "a", kind: "visual", trackId: "x", start: 0 },
      { id: "b", kind: "visual", trackId: "y", start: 0 },
      { id: "txt", kind: "text", trackId: "z", start: 0 },
    ];
    expect(ids(sortLayersForComposite(items, (i) => i, undefined))).toEqual(["a", "b", "txt"]);
  });

  it("classifies background clips", () => {
    expect(isBackgroundLayerClip({ type: "scene", sceneConfig: { mode: "background" } })).toBe(true);
    expect(isBackgroundLayerClip({ type: "scene", sceneConfig: { mode: "overlay" } })).toBe(false);
    expect(isBackgroundLayerClip({ type: "effect", effectConfig: { category: "backgrounds" } })).toBe(true);
    expect(
      isBackgroundLayerClip({ type: "effect", effectConfig: { category: "backgrounds", applyTo: "background" } })
    ).toBe(false);
    expect(isBackgroundLayerClip({ type: "effect", effectConfig: { category: "color" } })).toBe(false);
  });
});

describe("sceneTrackIds", () => {
  const clips = [
    { type: "video", trackId: "v1" },
    { type: "scene", trackId: "scene" },
    { type: "scene", trackId: "scene" },
    { type: "scene", trackId: "fx1" },
  ];

  it("returns each dedicated scene track once", () => {
    expect(sceneTrackIds(clips)).toEqual(["scene"]);
  });

  it("puts an overlay scene above the video once its track is in the order", () => {
    const order = [...sceneTrackIds(clips), "v1", "a1"];
    const layers: Item[] = [
      { id: "scene", kind: "scene", trackId: "scene", start: 0 },
      { id: "video", kind: "visual", trackId: "v1", start: 0 },
    ];
    expect(ids(sortLayersForComposite(layers, (i) => i, order))).toEqual(["video", "scene"]);
  });
});
