import { afterEach, describe, expect, it, vi } from "vitest";
import { MockLanguageModelV4 } from "ai/test";
import type { TimelineClip, TimelineTrack } from "@/types/editor";
import { createResourceRegistry } from "../intelligence/resource-registry";
import { defaultSkillRegistry } from "../intelligence/skills/skill-registry";
import { createInitialAgentState } from "../intelligence/agent/context-manager";
import { createAgentToolRegistry } from "../intelligence/agent/tools";
import { executeValidatedBatch } from "../intelligence/timeline-transaction";

const mockModelRef: { current: MockLanguageModelV4 | null } = { current: null };

vi.mock("../ai/model-factory", () => ({
  createAiSdkLanguageModel: () => ({
    model: mockModelRef.current,
    providerId: "mock",
    modelId: "mock-model",
  }),
}));

const tracks: TimelineTrack[] = [{ id: "v1", name: "Video 1", type: "video" }];

function makeClips(): TimelineClip[] {
  return [
    { id: "clip_a", name: "A.mp4", trackId: "v1", type: "video", start: 0, duration: 10, color: "#3b82f6", url: "blob:a" },
    { id: "clip_b", name: "B.mp4", trackId: "v1", type: "video", start: 10, duration: 6, color: "#3b82f6", url: "blob:b" },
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

afterEach(() => {
  vi.useRealTimers();
  mockModelRef.current = null;
});

describe("agent edits reach the editor", () => {
  it("returns the timeline commands and aspect ratio the agent's tools applied", async () => {
    mockModelRef.current = new MockLanguageModelV4({
      doStream: [
        toolCallStep([
          { toolName: "split", input: { clipId: "clip_a", time: 4 } },
          { toolName: "reframe", input: { aspect: "9:16" } },
        ]),
        textStep("Split the intro and reframed to vertical."),
      ],
    });

    const { runAiSdkTurn } = await import("../ai/api-turn");
    const output = await runAiSdkTurn({
      prompt: "split the intro at 4s and make it vertical",
      clips: makeClips(),
      tracks,
      currentTime: 0,
      selectedClipId: null,
      aspectRatio: "16:9",
      timelineVersion: 3,
      settings: { provider: "anthropic", apiKey: "test", model: "mock-model" } as any,
      registry: createResourceRegistry(),
      skillRegistry: defaultSkillRegistry,
    });

    expect(output.commands.map((c) => c.type)).toEqual(["CLIP_SPLIT"]);
    expect(output.aspectRatio).toBe("9:16");
  });

  it("replaying the agent's commands on the editor timeline reproduces the agent's clips", async () => {
    const registry = createResourceRegistry();
    const state = createInitialAgentState({
      projectName: "Replay",
      aspectRatio: "16:9",
      currentTime: 0,
      selectedClipId: null,
      tracks,
      clips: makeClips(),
      timelineVersion: 3,
      registry,
      skillRegistry: defaultSkillRegistry,
    });
    const tools = new Map(createAgentToolRegistry().map((t) => [t.name, t]));

    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    const split = await tools.get("split")!.execute({ clipId: "clip_a", time: 4 }, state);
    expect(split.ok).toBe(true);
    const newPiece = state.clips.find((c) => c.id !== "clip_a" && c.id !== "clip_b")!;
    const moved = await tools.get("move")!.execute({ clipId: newPiece.id, start: 20 }, state);
    expect(moved.ok).toBe(true);

    vi.setSystemTime(60_000);
    const replay = executeValidatedBatch(
      {
        batchId: "editor_replay",
        timelineVersion: 3,
        commands: state.appliedCommands,
        explanation: "replay",
        reversibility: "reversible_timeline",
      },
      makeClips(),
      0,
      null,
      3,
      registry
    );

    expect(replay.error).toBeUndefined();
    expect(replay.committed).toBe(true);
    const summarize = (clips: TimelineClip[]) =>
      clips.map((c) => ({ id: c.id, start: c.start, duration: c.duration })).sort((a, b) => a.id.localeCompare(b.id));
    expect(summarize(replay.updatedClips)).toEqual(summarize(state.clips));
  });
});
