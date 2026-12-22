import { describe, expect, it } from "vitest";
import type { TimelineClip } from "@/types/editor";
import type { CreativeElement } from "@/lib/elements";
import { selectOverlayElements } from "@/lib/export-element-layers";
import { timelineClipsToElements } from "@/lib/elements/timeline-adapter";
import { requiresCanvasCompositorExport, selectVisibleClips } from "../export-routing";
import { fadeGainPoints } from "../browser-export";

const clip = (id: string, extra: Partial<TimelineClip> = {}) =>
  ({ id, name: id, trackId: "v1", type: "video", url: `${id}.mp4`, filePath: `/m/${id}.mp4`, start: 0, duration: 2, ...extra }) as TimelineClip;
const route = (clips: TimelineClip[]) => requiresCanvasCompositorExport(clips, (p) => p ?? null);

describe("requiresCanvasCompositorExport", () => {
  it("keeps plain cuts and audio on the native path, identity transform included", () => {
    const identity = {
      position: { x: 0, y: 0 }, scale: { x: 1, y: 1 }, rotation: 0, anchor: { x: 0.5, y: 0.5 },
      opacity: 1, blendMode: "normal", mirror: { horizontal: false, vertical: false },
    } as TimelineClip["transform"];
    const music = clip("m", { type: "audio", trackId: "a1", duration: 4 });
    expect(route([clip("a", { transform: identity }), clip("b", { start: 2 }), music]).needed).toBe(false);
  });

  it.each([
    ["a colour grade", { colorGrade: { enabled: true } }],
    ["a scaled clip", { transform: { scale: { x: 0.5, y: 0.5 } } }],
    ["speed", { speed: 2 }],
    ["reverse", { reverse: true }],
    ["a clip with no local file", { filePath: undefined }],
  ])("sends %s to the compositor", (_label, extra) => {
    expect(route([clip("a", extra as Partial<TimelineClip>)]).needed).toBe(true);
  });

  it("sends overlapping layers to the compositor, which owns track order", () => {
    expect(route([clip("a"), clip("b", { trackId: "v2", start: 1 })]).reason).toMatch(/overlaps/);
  });
});

describe("export inputs", () => {
  it("drops the visuals of hidden tracks but keeps their audio entry", () => {
    const clips = [clip("a"), clip("b", { trackId: "v2" }), clip("c", { trackId: "a1", type: "audio" })];
    const visible = selectVisibleClips(clips, [{ id: "v2", hidden: true }, { id: "a1", hidden: true }]);
    expect(visible.map((c) => c.id)).toEqual(["a", "c"]);
  });

  it("does not draw a clip a second time as an element overlay", () => {
    const elements = timelineClipsToElements([
      clip("video"),
      clip("image", { type: "image", url: "i.png" }),
      clip("title", { type: "text", textOverlay: { text: "hi" } }),
    ]);
    const shape = { ...elements[0], id: "shape", type: "shape", trackId: "v3" } as unknown as CreativeElement;
    expect(selectOverlayElements([...elements, shape]).map((e) => e.id)).toEqual(["shape"]);
    expect(selectOverlayElements([shape], new Set(["v3"]))).toEqual([]);
  });
});

describe("fadeGainPoints", () => {
  const base = { file_path: "a", start: 2, duration: 4, source_in: 0, volume: 0.5, speed: 1 };

  it("ramps a whole clip in and out", () => {
    expect(fadeGainPoints({ ...base, fade_in: 1, fade_out: 2 })).toEqual([
      [2, 0], [3, 0.5], [4, 0.5], [6, 0],
    ]);
  });

  it("evaluates a ramp segment on its parent clip's envelope", () => {
    // Second half of the same clip: already faded in, fading out to the end.
    const points = fadeGainPoints({
      ...base, start: 4, duration: 2, fade_in: 1, fade_out: 2, envelope_offset: 2, envelope_duration: 4,
    });
    expect(points).toEqual([[4, 0.5], [4, 0.5], [6, 0]]);
  });
});
