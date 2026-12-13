import { describe, expect, it } from "vitest";
import { createResourceRegistry } from "../intelligence/resource-registry";
import { defaultSkillRegistry } from "../intelligence/skills/skill-registry";
import { createInitialAgentState } from "../intelligence/agent/context-manager";
import { createAgentToolRegistry } from "../intelligence/agent/tools";
import type { TimelineClip, TimelineTrack } from "@/types/editor";

function makeState(clips: TimelineClip[], tracks: TimelineTrack[] = [{ id: "v1", name: "Video 1", type: "video" }]) {
  return createInitialAgentState({
    projectName: "Test Project",
    aspectRatio: "16:9",
    currentTime: 2,
    selectedClipId: clips[0]?.id ?? null,
    tracks,
    clips,
    timelineVersion: 1,
    registry: createResourceRegistry(),
    skillRegistry: defaultSkillRegistry,
  });
}

const sampleClips: TimelineClip[] = [
  {
    id: "clip_intro_uuid",
    name: "Intro.mp4",
    trackId: "v1",
    type: "video",
    start: 0,
    duration: 10,
    color: "#3b82f6",
    url: "blob:intro",
    waveform: [0.5, 0.4, 0.0, 0.0, 0.0, 0.6, 0.5, 0.4],
  },
  {
    id: "clip_outro_uuid",
    name: "Outro.mp4",
    trackId: "v1",
    type: "video",
    start: 10,
    duration: 6,
    color: "#3b82f6",
    url: "blob:outro",
  },
];

describe("agent V2 tool registry", () => {
  const tools = createAgentToolRegistry();
  const byName = new Map(tools.map((t) => [t.name, t]));

  it("reads project summary and timeline with short IDs", async () => {
    const state = makeState(sampleClips);
    const summary = await byName.get("get_project_summary")!.execute({}, state);
    expect(summary.ok).toBe(true);
    expect(summary.text).toContain("Clips: 2");

    const tl = await byName.get("get_timeline")!.execute({}, state);
    expect(tl.ok).toBe(true);
    expect(tl.text).toContain("c1");
    expect(tl.text).toContain("c2");
  });

  it("resolves fuzzy clip names and enforces locked clips", async () => {
    const locked = [{ ...sampleClips[0], locked: true }, sampleClips[1]];
    const state = makeState(locked);

    const clipInfo = await byName.get("get_clip")!.execute({ clipId: "the second clip" }, state);
    expect(clipInfo.ok).toBe(true);
    expect(clipInfo.text).toContain("c2");

    const splitLocked = await byName.get("split")!.execute({ clipId: "c1", time: 4 }, state);
    expect(splitLocked.ok).toBe(false);
    expect(splitLocked.text.toLowerCase()).toContain("locked");
  });

  it("supports dryRun and transactional split with refreshed timeline diff", async () => {
    const state = makeState(sampleClips);
    const dry = await byName.get("split")!.execute({ clipId: "c1", time: 4, dryRun: true }, state);
    expect(dry.ok).toBe(true);
    expect(dry.text).toContain("Dry-run");
    expect(state.clips.length).toBe(2);

    const real = await byName.get("split")!.execute({ clipId: "c1", time: 4 }, state);
    expect(real.ok).toBe(true);
    expect(real.mutated).toBe(true);
    expect(real.text).toContain("Timeline diff");
    expect(state.clips.length).toBe(3);
  });

  it("loads skills on demand and lists real resources", async () => {
    const state = makeState(sampleClips);
    const skill = await byName.get("load_skill")!.execute({ name: "professional-colorist" }, state);
    expect(skill.ok).toBe(true);
    expect(skill.text).toContain("Professional Colorist");

    const res = await byName.get("list_resources")!.execute({ type: "fonts" }, state);
    expect(res.ok).toBe(true);
    expect(res.text).toContain("Fonts:");
  });

  it("runs qc_report and plan/finish control tools", async () => {
    const state = makeState(sampleClips);
    const qc = await byName.get("qc_report")!.execute({}, state);
    expect(qc.ok).toBe(true);
    expect(qc.text).toContain("QC passed=true");

    const plan = await byName.get("plan")!.execute(
      { steps: [{ title: "Inspect frames" }, { title: "Apply grade" }] },
      state
    );
    expect(plan.ok).toBe(true);
    expect(state.planSteps.length).toBe(2);

    const fin = await byName.get("finish")!.execute({ summary: "Done." }, state);
    expect(fin.ok).toBe(true);
    expect(state.finishedSummary).toBe("Done.");
  });
});
