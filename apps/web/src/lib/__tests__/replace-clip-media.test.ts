import { describe, expect, it } from "vitest";
import { executeEngineCommand } from "../engine-bus";
import { createAgentToolRegistry } from "../intelligence/agent/tools";
import { createDefaultClipMatteState } from "../matting";
import { defaultResourceRegistry } from "../intelligence/resource-registry";
import { buildLoupeBundle } from "../loupe-bundle";
import { sanitizeProjectForStorage } from "../project-store";
import { parseTimelineTsx, serializeTimelineToTsx } from "../timeline-jsx";
import { skillPackRegistry } from "../skills/skill-pack-registry";
import type { EngineCommand, TimelineClip } from "@/types/editor";

function makeAgentState(initialClips: TimelineClip[]) {
  let clips = structuredClone(initialClips);
  const state: any = {
    clips,
    aspectRatio: "9:16",
    currentTime: 0,
    timelineVersion: 1,
    registry: defaultResourceRegistry,
    skillRegistry: {},
    appliedCommands: [] as EngineCommand[],
    idToShort: new Map<string, string>(),
    shortToId: new Map<string, string>(),
    applyCommands: (cmds: EngineCommand[]) => {
      let next = clips;
      let success = true;
      let message = "";
      const executedCommands: string[] = [];
      for (const cmd of cmds) {
        const res = executeEngineCommand(cmd, next, 0);
        message = res.message;
        if (!res.success) {
          success = false;
          break;
        }
        next = res.updatedClips;
        executedCommands.push(...res.executedCommands);
      }
      if (success) {
        clips = next;
        state.clips = clips;
        state.timelineVersion += 1;
      }
      return { ok: success, message, updatedClips: clips, executedCommands };
    },
  };
  return state;
}

function makeReconstructedTimeline(): TimelineClip[] {
  return [
    {
      id: "shot_1",
      name: "reel.mp4",
      type: "video",
      trackId: "v1",
      start: 0,
      duration: 4,
      color: "bg-blue-600",
      url: "asset://localhost/proj.loupe/media/reel.mp4",
      filePath: "/proj.loupe/media/reel.mp4",
      thumbnailUrl: "data:image/png;base64,oldthumb",
      speed: 1.25,
      transform: {
        scale: { x: 1.1, y: 1.1 },
        position: { x: 0, y: -10 },
        rotation: 0,
        opacity: 1,
        anchor: { x: 0.5, y: 0.5 },
        blendMode: "normal",
        mirror: { horizontal: false, vertical: false },
      },
      colorGrade: { presetName: "Portra 400", contrast: 12, saturation: 8 },
      motionTransition: {
        presetId: "push-in",
        name: "Push In",
        shortLabel: "Push",
        duration: 0.6,
        easing: "ease-out",
        position: "between",
      },
      matte: { ...createDefaultClipMatteState(), enabled: true, outputMode: "cutout" },
    },
    {
      id: "shot_2",
      name: "reel.mp4",
      type: "video",
      trackId: "v1",
      start: 4,
      duration: 3.5,
      color: "bg-blue-600",
      url: "asset://localhost/proj.loupe/media/reel.mp4",
      filePath: "/proj.loupe/media/reel.mp4",
      thumbnailUrl: "data:image/png;base64,oldthumb2",
    },
    {
      id: "broll_unrelated",
      name: "other.mp4",
      type: "video",
      trackId: "v2",
      start: 1,
      duration: 2,
      color: "bg-emerald-600",
      url: "asset://localhost/proj.loupe/media/other.mp4",
      filePath: "/proj.loupe/media/other.mp4",
    },
    {
      id: "fx_1",
      name: "Glow",
      type: "effect",
      trackId: "fx1",
      start: 0.5,
      duration: 3,
      color: "bg-violet-950/70",
      effectConfig: {
        effectId: "glow",
        name: "Glow",
        amount: 80,
        fadeIn: 0.2,
        fadeOut: 0.2,
        applyTo: "subject",
        params: { radius: 12 },
      },
    },
    {
      id: "scene_1",
      name: "Clock Callout",
      type: "scene",
      trackId: "scene",
      start: 1,
      duration: 3,
      color: "bg-amber-950/70",
      sceneConfig: skillPackRegistry.instantiateSceneConfig("rea-clock-callout")!,
    },
    {
      id: "cap_1",
      name: "Hook Caption",
      type: "caption",
      trackId: "caption1",
      start: 0.2,
      duration: 2.0,
      color: "bg-orange-500",
      textOverlay: { text: "Watch this", fontSize: 42, color: "#ffffff" } as any,
    },
  ];
}

describe("REA Media Replacement (replace_clip_media)", () => {
  const tools = createAgentToolRegistry({ includeControlTools: true });
  const replaceTool = tools.find((t) => t.name === "replace_clip_media")!;

  it("replaces a single clip while preserving timeline properties, grades, effects, and unrelated clips", async () => {
    const state = makeAgentState(makeReconstructedTimeline());
    const res = await replaceTool.execute(
      {
        clipId: "shot_1",
        newUrl: "asset://localhost/proj.loupe/media/my_clip.mp4",
        newFilePath: "/proj.loupe/media/my_clip.mp4",
        newName: "my_clip.mp4",
      },
      state
    );

    expect(res.ok).toBe(true);
    const shot1 = state.clips.find((c: TimelineClip) => c.id === "shot_1")!;
    expect(shot1.url).toBe("asset://localhost/proj.loupe/media/my_clip.mp4");
    expect(shot1.filePath).toBe("/proj.loupe/media/my_clip.mp4");
    expect(shot1.name).toBe("my_clip.mp4");
    expect(shot1.thumbnailUrl).toBeUndefined();
    expect(shot1.offline).toBe(false);
    // Preserved edit properties
    expect(shot1.start).toBe(0);
    expect(shot1.duration).toBe(4);
    expect(shot1.speed).toBe(1.25);
    expect(shot1.transform?.scale).toEqual({ x: 1.1, y: 1.1 });
    expect(shot1.colorGrade?.presetName).toBe("Portra 400");
    expect(shot1.motionTransition?.presetId).toBe("push-in");
    expect(shot1.matte?.enabled).toBe(true);

    // Unrelated clips untouched
    const shot2 = state.clips.find((c: TimelineClip) => c.id === "shot_2")!;
    expect(shot2.url).toBe("asset://localhost/proj.loupe/media/reel.mp4");
    expect(state.clips.find((c: TimelineClip) => c.id === "fx_1")?.effectConfig?.effectId).toBe("glow");
    expect(state.clips.find((c: TimelineClip) => c.id === "scene_1")?.sceneConfig?.templateRef.templateId).toBe("rea-clock-callout");
    expect(state.clips.find((c: TimelineClip) => c.id === "cap_1")?.textOverlay?.text).toBe("Watch this");
  });

  it("replaces all shared-source clips without touching unrelated media", async () => {
    const state = makeAgentState(makeReconstructedTimeline());
    const res = await replaceTool.execute(
      {
        oldUrlOrPath: "/proj.loupe/media/reel.mp4",
        newUrl: "asset://localhost/proj.loupe/media/user_take.mp4",
        newFilePath: "/proj.loupe/media/user_take.mp4",
        newName: "user_take.mp4",
      },
      state
    );

    expect(res.ok).toBe(true);
    expect(state.clips.find((c: TimelineClip) => c.id === "shot_1")?.url).toBe(
      "asset://localhost/proj.loupe/media/user_take.mp4"
    );
    expect(state.clips.find((c: TimelineClip) => c.id === "shot_2")?.url).toBe(
      "asset://localhost/proj.loupe/media/user_take.mp4"
    );
    expect(state.clips.find((c: TimelineClip) => c.id === "broll_unrelated")?.url).toBe(
      "asset://localhost/proj.loupe/media/other.mp4"
    );
  });

  it("warns on shorter duration and mismatched aspect ratio without discarding edits", async () => {
    const state = makeAgentState(makeReconstructedTimeline());
    const res = await replaceTool.execute(
      {
        clipId: "shot_1",
        newUrl: "asset://localhost/proj.loupe/media/short_landscape.mp4",
        newDuration: 2.0,
        newWidth: 1920,
        newHeight: 1080,
      },
      state
    );

    expect(res.ok).toBe(true);
    expect(res.text).toContain("Warnings:");
    expect(res.text).toContain("2.00s");
    expect(res.text).toContain("1920x1080");
    // Duration and edits preserved
    expect(state.clips.find((c: TimelineClip) => c.id === "shot_1")?.duration).toBe(4);
  });

  it("rejects path traversal and missing source media without partial mutation", async () => {
    const initial = makeReconstructedTimeline();
    const state = makeAgentState(initial);

    const traversal = await replaceTool.execute(
      { clipId: "shot_1", newFilePath: "../../etc/passwd" },
      state
    );
    expect(traversal.ok).toBe(false);
    expect(state.clips).toEqual(initial);

    const missingArgs = await replaceTool.execute({ clipId: "shot_1" }, state);
    expect(missingArgs.ok).toBe(false);
    expect(state.clips).toEqual(initial);

    const missingClip = await replaceTool.execute(
      { clipId: "nonexistent", newUrl: "asset://localhost/x.mp4" },
      state
    );
    expect(missingClip.ok).toBe(false);
    expect(state.clips).toEqual(initial);
  });

  it("persists replaced media across storage sanitization, bundle export, and timeline.tsx round-trip", async () => {
    const state = makeAgentState(makeReconstructedTimeline());
    await replaceTool.execute(
      {
        oldUrlOrPath: "/proj.loupe/media/reel.mp4",
        newUrl: "asset://localhost/proj.loupe/media/final_take.mp4",
        newFilePath: "/proj.loupe/media/final_take.mp4",
        newName: "final_take.mp4",
      },
      state
    );

    const sanitized = sanitizeProjectForStorage({
      id: "proj_test",
      name: "REA Test",
      aspectRatio: "9:16",
      location: "/proj.loupe",
      clips: state.clips,
      uploadedMedia: [],
      duration: 10,
      createdAt: "2026-12-15T00:00:00Z",
      updatedAt: "Just now",
    });
    expect(sanitized.clips.find((c) => c.id === "shot_1")?.filePath).toBe(
      "/proj.loupe/media/final_take.mp4"
    );

    const bundle = buildLoupeBundle(sanitized);
    expect(bundle.files["timeline.tsx"]).toContain("final_take.mp4");
    expect(bundle.files["cache/cards/scene_1.json"]).toBeDefined();

    const tsx = serializeTimelineToTsx({ aspectRatio: "9:16", clips: state.clips });
    const parsed = parseTimelineTsx(tsx, state.clips);
    expect(parsed.clips.find((c) => c.id === "shot_1")?.url).toBe(
      "asset://localhost/proj.loupe/media/final_take.mp4"
    );
    expect(parsed.clips.find((c) => c.id === "scene_1")?.type).toBe("scene");
  });
});
