import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MockLanguageModelV4 } from "ai/test";
import type { EngineCommand, TimelineClip, TimelineTrack } from "@/types/editor";
import type { CaptionCue } from "@/lib/captions-engine";
import { createResourceRegistry } from "../intelligence/resource-registry";
import { defaultSkillRegistry } from "../intelligence/skills/skill-registry";
import { executeValidatedBatch } from "../intelligence/timeline-transaction";
import { validateCommands } from "../intelligence/command-validator";
import { executeEngineCommand } from "../engine-bus";

// Contract: every agent tool that changes the project must carry that change in
// the run output (commands / captionCues / captionStyleId), because the editor
// only applies what the output carries. Mutating the agent's private state or
// calling editor globals mid-run is lost or bypasses undo.

const mockModelRef: { current: MockLanguageModelV4 | null } = { current: null };

vi.mock("../ai/model-factory", () => ({
  createAiSdkLanguageModel: () => ({
    model: mockModelRef.current,
    providerId: "mock",
    modelId: "mock-model",
  }),
}));

vi.mock("@/lib/browser-whisper", () => ({
  transcribeMediaInBrowser: vi.fn(async () => [
    { text: "hello", start: 0.2, end: 0.6 },
    { text: "world", start: 0.7, end: 1.1 },
    { text: "this", start: 2.5, end: 2.8 },
    { text: "works", start: 2.9, end: 3.4 },
  ]),
}));

const tracks: TimelineTrack[] = [
  { id: "v1", name: "Video 1", type: "video" },
  { id: "a1", name: "Audio 1", type: "audio" },
  { id: "t1", name: "Text", type: "text" } as TimelineTrack,
  { id: "fx1", name: "Effects", type: "video" } as TimelineTrack,
];

function makeClips(): TimelineClip[] {
  return [
    { id: "clip_a", name: "A.mp4", trackId: "v1", type: "video", start: 0, duration: 10, color: "#3b82f6", url: "blob:a" },
    { id: "music", name: "Song.mp3", trackId: "a1", type: "audio", start: 0, duration: 16, color: "#22c55e", url: "blob:m", volume: 0.9 },
    {
      id: "title",
      name: "Title",
      trackId: "t1",
      type: "text",
      start: 1,
      duration: 3,
      color: "#fff",
      textOverlay: { text: "Hello", fontSize: 40, color: "#FFFFFF", position: "center" },
    },
    {
      id: "fx_existing",
      name: "Halation",
      trackId: "fx1",
      type: "effect",
      start: 2,
      duration: 2,
      color: "#000",
      effectConfig: {
        effectId: "vfx_halation",
        name: "Halation",
        amount: 100,
        fadeIn: 0,
        fadeOut: 0,
        applyTo: "all",
        params: { radius: 4, strength: 1 },
      },
    },
  ];
}

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
};

function streamOf(parts: unknown[]) {
  return {
    stream: new ReadableStream({
      start(controller) {
        for (const p of parts) controller.enqueue(p);
        controller.close();
      },
    }),
  };
}

function toolCallStep(calls: Array<{ toolName: string; input: unknown }>) {
  return streamOf([
    { type: "stream-start", warnings: [] },
    ...calls.map((c, i) => ({
      type: "tool-call",
      toolCallId: `call_${i}_${c.toolName}`,
      toolName: c.toolName,
      input: JSON.stringify(c.input),
    })),
    { type: "finish", finishReason: { unified: "tool-calls", raw: "tool_calls" }, usage },
  ]);
}

function textStep(text: string) {
  return streamOf([
    { type: "stream-start", warnings: [] },
    { type: "text-start", id: "t1" },
    { type: "text-delta", id: "t1", delta: text },
    { type: "text-end", id: "t1" },
    { type: "finish", finishReason: { unified: "stop", raw: "stop" }, usage },
  ]);
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value as Record<string, unknown>)) deepFreeze(v);
  }
  return value;
}

async function runTool(
  toolName: string,
  input: unknown,
  extra: { clips?: TimelineClip[]; captionCues?: CaptionCue[]; captionStyleId?: string } = {}
) {
  mockModelRef.current = new MockLanguageModelV4({
    doStream: [toolCallStep([{ toolName, input }]), textStep("Done.")],
  });
  const { runAiSdkTurn } = await import("../ai/api-turn");
  return runAiSdkTurn({
    prompt: `run ${toolName}`,
    clips: extra.clips ?? makeClips(),
    tracks,
    currentTime: 0,
    selectedClipId: null,
    aspectRatio: "16:9",
    timelineVersion: 3,
    settings: { provider: "anthropic", apiKey: "test", model: "mock-model" } as any,
    registry: createResourceRegistry(),
    skillRegistry: defaultSkillRegistry,
    captionCues: extra.captionCues,
    captionStyleId: extra.captionStyleId,
  });
}

/** Replays the output commands the way the editor does (timeline commands only). */
function replay(commands: EngineCommand[]): TimelineClip[] {
  const timelineCommands = commands.filter(
    (c) =>
      c.type !== "APPLY_STAGE_GRID" &&
      c.type !== "ADD_TEXT" &&
      c.type !== "UPDATE_TEXT" &&
      c.type !== "APPLY_CAMERA_MOTION"
  );
  const result = executeValidatedBatch(
    {
      batchId: "editor_replay",
      timelineVersion: 3,
      commands: timelineCommands,
      explanation: "replay",
      reversibility: "reversible_timeline",
    },
    makeClips(),
    0,
    null,
    3,
    createResourceRegistry()
  );
  expect(result.error).toBeUndefined();
  expect(result.committed).toBe(true);
  return result.updatedClips;
}

let captionsApi: { setCues: ReturnType<typeof vi.fn>; setStyle: ReturnType<typeof vi.fn> };

beforeEach(() => {
  captionsApi = { setCues: vi.fn(), setStyle: vi.fn() };
  (globalThis as any).window = { __LOUPE_CAPTIONS_API__: captionsApi, dispatchEvent: () => true };
});

afterEach(() => {
  delete (globalThis as any).window;
  mockModelRef.current = null;
});

describe("agent tool output contract", () => {
  it("set_speed returns an UPDATE_CLIP whose replay sets speed and duration", async () => {
    const output = await runTool("set_speed", { clipId: "clip_a", speed: 2 });
    const cmd = output.commands.find((c) => c.type === "UPDATE_CLIP");
    expect(cmd?.patch?.speed).toBe(2);
    const clip = replay(output.commands).find((c) => c.id === "clip_a")!;
    expect(clip.speed).toBe(2);
    expect(clip.duration).toBe(5);
  });

  it("master_audio returns UPDATE_CLIP volume commands whose replay sets the gains", async () => {
    const output = await runTool("master_audio", {});
    expect(output.commands.some((c) => c.type === "UPDATE_CLIP" && c.patch?.volume !== undefined)).toBe(true);
    const clips = replay(output.commands);
    expect(clips.find((c) => c.id === "clip_a")!.volume).toBe(1);
    expect(clips.find((c) => c.id === "music")!.volume).toBe(0.25);
  });

  it("add_effect_clip returns an ADD_CLIP whose replay inserts the effect clip", async () => {
    const output = await runTool("add_effect_clip", { effectId: "vfx_duotone", start: 1, duration: 3 });
    const add = output.commands.find((c) => c.type === "ADD_CLIP");
    expect(add).toBeDefined();
    const clips = replay(output.commands);
    const fx = clips.find((c) => c.id === add!.clip.id)!;
    expect(fx).toBeDefined();
    expect(fx.type).toBe("effect");
    expect(fx.trackId).toBe("fx1");
    expect(fx.start).toBe(1);
    expect(fx.duration).toBe(3);
    expect(fx.effectConfig?.effectId).toBe("vfx_duotone");
    expect(clips).toHaveLength(makeClips().length + 1);
  });

  it("update_effect_clip returns an UPDATE_CLIP whose replay merges effectConfig and params", async () => {
    const output = await runTool("update_effect_clip", {
      clipId: "fx_existing",
      amount: 40,
      params: { radius: 9 },
    });
    expect(output.commands.some((c) => c.type === "UPDATE_CLIP")).toBe(true);
    const fx = replay(output.commands).find((c) => c.id === "fx_existing")!;
    expect(fx.effectConfig?.amount).toBe(40);
    expect(fx.effectConfig?.params).toEqual({ radius: 9, strength: 1 });
    expect(fx.effectConfig?.effectId).toBe("vfx_halation");
  });

  it("update_text does not mutate the editor's clip objects and returns UPDATE_TEXT", async () => {
    const input = deepFreeze(makeClips());
    const snapshot = structuredClone(input);
    const output = await runTool("update_text", { clipId: "title", text: "Bye", color: "#FF0000" }, { clips: input });
    expect(input).toEqual(snapshot);
    const cmd = output.commands.find((c) => c.type === "UPDATE_TEXT");
    expect(cmd).toBeDefined();
    expect(cmd!.clipId).toBe("title");
    expect(cmd!.text).toBe("Bye");
    expect(output.commands.some((c) => c.type === "UPDATE_CLIP")).toBe(false);
  });

  it("set_caption_style returns captionStyleId and does not call the editor captions API", async () => {
    const output = await runTool("set_caption_style", { styleId: "sideline" }, { captionStyleId: "clean" });
    expect(output.captionStyleId).toBe("sideline");
    expect(captionsApi.setStyle).not.toHaveBeenCalled();
    expect(captionsApi.setCues).not.toHaveBeenCalled();
  });

  it("set_caption_style to the current style reports no caption change", async () => {
    const output = await runTool("set_caption_style", { styleId: "sideline" }, { captionStyleId: "sideline" });
    expect(output.captionStyleId).toBeUndefined();
  });

  it("add_captions returns captionCues and a style without calling the editor captions API", async () => {
    const output = await runTool("add_captions", { clipId: "clip_a", style: "sideline" }, { captionCues: [] });
    expect(output.captionCues?.length).toBeGreaterThan(0);
    expect(output.captionCues?.map((c) => c.text).join(" ")).toContain("hello");
    expect(output.captionStyleId).toBe("sideline");
    expect(captionsApi.setCues).not.toHaveBeenCalled();
    expect(captionsApi.setStyle).not.toHaveBeenCalled();
  });

  it("auto_captions returns captionCues without calling the editor captions API", async () => {
    const output = await runTool("auto_captions", { clipId: "clip_a" }, { captionCues: [] });
    expect(output.captionCues?.length).toBeGreaterThan(0);
    expect(captionsApi.setCues).not.toHaveBeenCalled();
  });

  it("create_custom_caption_preset returns the new preset as captionStyleId without calling the API", async () => {
    const output = await runTool("create_custom_caption_preset", { id: "my_cap", name: "My Cap", color: "#FFCC00" });
    expect(output.captionStyleId).toBe("my_cap");
    expect(captionsApi.setStyle).not.toHaveBeenCalled();
  });

  it("delete_range returns a RIPPLE_DELETE whose replay removes the range", async () => {
    const output = await runTool("delete_range", { startTime: 6, endTime: 8 });
    expect(output.commands.some((c) => c.type === "RIPPLE_DELETE")).toBe(true);
    const videoSeconds = replay(output.commands)
      .filter((c) => c.trackId === "v1")
      .reduce((sum, c) => sum + c.duration, 0);
    expect(videoSeconds).toBeCloseTo(8, 3);
  });

  it("returns no caption fields when no caption tool ran", async () => {
    const output = await runTool("set_speed", { clipId: "clip_a", speed: 2 }, { captionCues: [], captionStyleId: "clean" });
    expect(output.captionCues).toBeUndefined();
    expect(output.captionStyleId).toBeUndefined();
  });
});

describe("ADD_CLIP / UPDATE_CLIP engine commands", () => {
  const registry = createResourceRegistry();

  it("UPDATE_CLIP rejects keys outside the whitelist and out-of-range values", () => {
    const clips = makeClips();
    const unknownKey = validateCommands(
      [{ type: "UPDATE_CLIP", clipId: "clip_a", patch: { url: "blob:evil" } }],
      clips,
      0,
      null,
      registry
    );
    expect(unknownKey.valid).toBe(false);
    const badSpeed = validateCommands(
      [{ type: "UPDATE_CLIP", clipId: "clip_a", patch: { speed: 10 } }],
      clips,
      0,
      null,
      registry
    );
    expect(badSpeed.valid).toBe(false);
    const missing = validateCommands(
      [{ type: "UPDATE_CLIP", clipId: "nope", patch: { volume: 1 } }],
      clips,
      0,
      null,
      registry
    );
    expect(missing.valid).toBe(false);
  });

  it("ADD_CLIP rejects duplicate ids and invalid clips", () => {
    const clips = makeClips();
    const dup = validateCommands([{ type: "ADD_CLIP", clip: { ...clips[0] } }], clips, 0, null, registry);
    expect(dup.valid).toBe(false);
    const bad = validateCommands(
      [{ type: "ADD_CLIP", clip: { id: "x", name: "x", type: "effect", trackId: "fx1", start: 0, duration: 0, color: "" } }],
      clips,
      0,
      null,
      registry
    );
    expect(bad.valid).toBe(false);
  });

  it("neither command mutates its inputs", () => {
    const clips = deepFreeze(makeClips());
    const patch = deepFreeze({ volume: 0.5, effectConfig: { amount: 10, params: { radius: 2 } }, textOverlay: { text: "Z" } });
    const updated = executeEngineCommand({ type: "UPDATE_CLIP", clipId: "fx_existing", patch }, clips, 0, null);
    expect(updated.success).toBe(true);
    const fx = updated.updatedClips.find((c) => c.id === "fx_existing")!;
    expect(fx.volume).toBe(0.5);
    expect(fx.effectConfig?.params).toEqual({ radius: 2, strength: 1 });
    expect(fx).not.toBe(clips[3]);

    const newClip = deepFreeze({ id: "new", name: "N", type: "effect" as const, trackId: "fx1", start: 0, duration: 1, color: "" });
    const added = executeEngineCommand({ type: "ADD_CLIP", clip: newClip }, clips, 0, null);
    expect(added.success).toBe(true);
    expect(added.updatedClips).toHaveLength(clips.length + 1);
    expect(added.updatedClips[added.updatedClips.length - 1]).not.toBe(newClip);
    expect(added.updatedClips[added.updatedClips.length - 1]).toEqual(newClip);
  });
});
