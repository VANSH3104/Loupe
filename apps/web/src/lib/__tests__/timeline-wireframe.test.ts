import { afterEach, describe, expect, it } from "vitest";
import type { TimelineClip, TimelineTrack } from "@/types/editor";
import {
  deleteWireframeTemplate,
  extractWireframeFromTimeline,
  instantiateWireframe,
  isPlaceholderMediaClip,
  listWireframeTemplates,
  saveWireframeTemplate,
  subscribeWireframeTemplates,
} from "@/lib/timeline-wireframe";

const createdIds: string[] = [];

afterEach(() => {
  while (createdIds.length > 0) {
    const id = createdIds.pop();
    if (id) deleteWireframeTemplate(id);
  }
});

describe("timeline-wireframe", () => {
  it("excludes audio tracks/clips, strips media URLs, and preserves non-media edit metadata", () => {
    const tracks: TimelineTrack[] = [
      { id: "scene", name: "Scene", type: "video" },
      { id: "fx1", name: "Effects", type: "effect" },
      { id: "text1", name: "Text 1", type: "text" },
      { id: "v1", name: "Track 1", type: "video" },
      { id: "a1", name: "Audio 1", type: "audio" },
    ];

    const clips: TimelineClip[] = [
      {
        id: "vid-1",
        name: "Reference Reel.mp4",
        type: "video",
        trackId: "v1",
        start: 0,
        duration: 4.5,
        color: "bg-indigo-600",
        url: "file:///tmp/reel.mp4",
        filePath: "/Users/test/project/.loupe/media/reel.mp4",
        speed: 1.25,
        transform: {
          position: { x: 12, y: -8 },
          scale: { x: 1.15, y: 1.15 },
          rotation: 3,
          anchor: { x: 0.5, y: 0.5 },
          opacity: 0.95,
          blendMode: "normal",
          mirror: { horizontal: false, vertical: false },
          crop: { top: 0, bottom: 0, left: 0, right: 0 },
        },
        colorGrade: {
          presetName: "Portra 400",
          exposure: 0.3,
          contrast: 12,
          saturation: 108,
          temperature: 10,
          tint: 0,
          highlights: -5,
          shadows: 8,
          vignette: 15,
        },
        motionTransition: {
          presetId: "zoom-punch",
          name: "Zoom Punch",
          shortLabel: "Zoom",
          position: "out",
          duration: 0.35,
          easing: "cubic-bezier(0.22, 1, 0.36, 1)",
          intensity: 0.9,
        },
      },
      {
        id: "aud-1",
        name: "Reel Audio",
        type: "audio",
        trackId: "a1",
        start: 0,
        duration: 4.5,
        color: "bg-teal-600",
        url: "file:///tmp/reel.mp3",
      },
      {
        id: "fx-1",
        name: "Glow Pass",
        type: "effect",
        trackId: "fx1",
        start: 1,
        duration: 2.5,
        color: "bg-violet-600",
        effectConfig: {
          effectId: "glow",
          name: "Soft Glow",
          amount: 65,
          fadeIn: 0.2,
          fadeOut: 0.2,
          applyTo: "all",
          params: { intensity: 0.65 },
        },
      },
      {
        id: "txt-1",
        name: "Hook Title",
        type: "text",
        trackId: "text1",
        start: 0.5,
        duration: 2.0,
        color: "bg-amber-600",
        textOverlay: {
          text: "WAIT FOR IT",
          fontFamily: "Inter",
          fontSize: 48,
          color: "#ffffff",
          position: "top-center",
          animationIn: "fade",
        },
      },
      {
        id: "scn-1",
        name: "Lower Third Graphic",
        type: "scene",
        trackId: "scene",
        start: 2.0,
        duration: 3.0,
        color: "bg-amber-950/70",
        sceneConfig: {
          schemaVersion: 1,
          templateRef: {
            skillId: "loupe",
            templateId: "editorial-card",
            templateVersion: 1,
          },
          renderer: "canvas-2d",
          mode: "overlay",
          theme: { accent: "#6366f1" },
          blocks: [],
          props: { title: "Intro" },
          paramsSchema: [],
        },
      },
      {
        id: "stg-1",
        name: "Split Grid",
        type: "stage",
        trackId: "grid",
        start: 0,
        duration: 4.5,
        color: "bg-slate-800",
        stagePresetId: "split-2",
        stageSlots: [
          {
            slotId: "slot-a",
            label: "Top",
            rect: { x: 0, y: 0, width: 100, height: 50 },
            mediaId: "m-1",
            mediaUrl: "file:///tmp/reel.mp4",
            mediaName: "reel.mp4",
          },
        ],
      },
    ];

    const wf = extractWireframeFromTimeline(clips, tracks, "9:16", "Reel Blueprint");

    expect(wf.name).toBe("Reel Blueprint");
    expect(wf.aspectRatio).toBe("9:16");
    expect(wf.duration).toBe(5);
    expect(wf.slotCount).toBe(1);
    expect(wf.overlayCount).toBe(4);

    // Excludes audio track and audio clip
    expect(wf.tracks.some((t) => t.type === "audio" || t.id === "a1")).toBe(false);
    expect(wf.nodes.some((n) => n.type === "audio")).toBe(false);

    // Video node is converted into a stripped placeholder slot with edits intact
    const videoNode = wf.nodes.find((n) => n.type === "video");
    expect(videoNode).toBeDefined();
    expect(videoNode?.isPlaceholder).toBe(true);
    expect(videoNode?.name).toBe("Slot 1 (Video)");
    expect((videoNode as any).url).toBeUndefined();
    expect((videoNode as any).filePath).toBeUndefined();
    expect(videoNode?.speed).toBe(1.25);
    expect(videoNode?.colorGrade?.presetName).toBe("Portra 400");
    expect(videoNode?.motionTransition?.presetId).toBe("zoom-punch");
    expect(videoNode?.transform?.position.x).toBe(12);

    // Stage slot media bindings stripped
    const stageNode = wf.nodes.find((n) => n.type === "stage");
    expect(stageNode?.stageSlots?.[0]?.mediaUrl).toBeUndefined();
    expect(stageNode?.stageSlots?.[0]?.mediaId).toBeUndefined();
    expect(stageNode?.stageSlots?.[0]?.mediaName).toBeUndefined();

    // Non-media overlays preserved
    expect(wf.nodes.find((n) => n.type === "effect")?.effectConfig?.effectId).toBe("glow");
    expect(wf.nodes.find((n) => n.type === "text")?.textOverlay?.text).toBe("WAIT FOR IT");
    expect(wf.nodes.find((n) => n.type === "scene")?.sceneConfig?.templateRef.templateId).toBe("editorial-card");
  });

  it("instantiates fresh IDs and marks instantiated video/image clips as placeholders", () => {
    const wf = extractWireframeFromTimeline(
      [
        {
          id: "orig-1",
          name: "Clip A",
          type: "video",
          trackId: "v1",
          start: 0,
          duration: 3,
          color: "bg-indigo-600",
          url: "file:///a.mp4",
          colorGrade: {
            presetName: "Teal & Orange",
            contrast: 10,
            saturation: 105,
          },
        },
        {
          id: "orig-2",
          name: "Title",
          type: "text",
          trackId: "text1",
          start: 0.5,
          duration: 2,
          color: "bg-amber-600",
          textOverlay: {
            text: "Hello",
            fontFamily: "Inter",
            fontSize: 32,
            color: "#fff",
            position: "center",
          },
        },
      ],
      [
        { id: "text1", name: "Text 1", type: "text" },
        { id: "v1", name: "Track 1", type: "video" },
      ],
      "16:9",
      "Test Instantiation"
    );

    const inst1 = instantiateWireframe(wf);
    const inst2 = instantiateWireframe(wf);

    expect(inst1.aspectRatio).toBe("16:9");
    expect(inst1.clips).toHaveLength(2);
    expect(inst1.clips[0].id).not.toBe("orig-1");
    expect(inst1.clips[0].id).not.toBe(inst2.clips[0].id);

    const slot = inst1.clips.find((c) => c.type === "video")!;
    const text = inst1.clips.find((c) => c.type === "text")!;
    expect(isPlaceholderMediaClip(slot)).toBe(true);
    expect(isPlaceholderMediaClip(text)).toBe(false);
    expect(slot.colorGrade?.presetName).toBe("Teal & Orange");
    expect(text.textOverlay?.text).toBe("Hello");
  });

  it("identifies placeholder media clips accurately", () => {
    expect(
      isPlaceholderMediaClip({
        id: "p1",
        name: "Slot 1",
        type: "video",
        trackId: "v1",
        start: 0,
        duration: 3,
        color: "",
      })
    ).toBe(true);

    expect(
      isPlaceholderMediaClip({
        id: "p2",
        name: "Bound",
        type: "video",
        trackId: "v1",
        start: 0,
        duration: 3,
        color: "",
        url: "file:///bound.mp4",
      })
    ).toBe(false);

    expect(
      isPlaceholderMediaClip({
        id: "sc1",
        name: "Scene",
        type: "scene",
        trackId: "scene",
        start: 0,
        duration: 3,
        color: "",
      })
    ).toBe(false);
  });

  it("saves, lists, notifies subscribers, and deletes wireframe templates", () => {
    let calls = 0;
    const unsub = subscribeWireframeTemplates(() => {
      calls += 1;
    });

    const wf = extractWireframeFromTimeline(
      [
        {
          id: "c1",
          name: "A",
          type: "video",
          trackId: "v1",
          start: 0,
          duration: 2,
          color: "bg-indigo-600",
          url: "file:///a.mp4",
        },
      ],
      [{ id: "v1", name: "Track 1", type: "video" }],
      "9:16",
      "Persisted Blueprint"
    );
    createdIds.push(wf.id);

    saveWireframeTemplate(wf);
    expect(calls).toBe(1);
    expect(listWireframeTemplates().some((t) => t.id === wf.id)).toBe(true);

    const deleted = deleteWireframeTemplate(wf.id);
    expect(deleted).toBe(true);
    expect(calls).toBe(2);
    expect(listWireframeTemplates().some((t) => t.id === wf.id)).toBe(false);

    unsub();
  });
});
