import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MockLanguageModelV4 } from "ai/test";
import type { TimelineClip, TimelineTrack } from "@/types/editor";
import { createResourceRegistry } from "../intelligence/resource-registry";
import { defaultSkillRegistry } from "../intelligence/skills/skill-registry";
import { transcribeMediaInBrowser } from "@/lib/browser-whisper";

// Captions reuse the transcript saved for a clip instead of re-running Whisper.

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

// In-memory stand-in for the .loupe bundle transcript cache.
const savedTranscripts = new Map<string, unknown>();
vi.mock("@/lib/loupe-bundle-fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/loupe-bundle-fs")>();
  return {
    ...actual,
    persistTranscriptToLoupe: vi.fn(async (key: string, transcript: unknown) => {
      savedTranscripts.set(key, JSON.parse(JSON.stringify(transcript)));
      return `cache/transcripts/${key}/transcript.json`;
    }),
    loadTranscriptFromLoupe: vi.fn(async (key: string) => savedTranscripts.get(key) ?? null),
  };
});

const tracks: TimelineTrack[] = [
  { id: "v1", name: "Video 1", type: "video" },
  { id: "a1", name: "Audio 1", type: "audio" },
];

function makeClips(): TimelineClip[] {
  return [
    { id: "clip_a", name: "A.mp4", trackId: "v1", type: "video", start: 0, duration: 10, color: "#3b82f6", url: "blob:a" },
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

async function runSteps(calls: Array<{ toolName: string; input: unknown }>) {
  mockModelRef.current = new MockLanguageModelV4({
    doStream: [...calls.map((c) => toolCallStep([c])), textStep("Done.")],
  });
  const { runAiSdkTurn } = await import("../ai/api-turn");
  return runAiSdkTurn({
    prompt: "captions",
    clips: makeClips(),
    tracks,
    currentTime: 0,
    selectedClipId: null,
    aspectRatio: "16:9",
    timelineVersion: 1,
    settings: { provider: "anthropic", apiKey: "test", model: "mock-model" } as any,
    registry: createResourceRegistry(),
    skillRegistry: defaultSkillRegistry,
    captionCues: [],
  });
}

beforeEach(() => {
  savedTranscripts.clear();
  vi.mocked(transcribeMediaInBrowser).mockClear();
  (globalThis as any).window = {
    __LOUPE_CAPTIONS_API__: { setCues: vi.fn(), setStyle: vi.fn() },
    dispatchEvent: () => true,
  };
});

afterEach(() => {
  delete (globalThis as any).window;
  mockModelRef.current = null;
});

describe("captions reuse the saved transcript", () => {
  it("a second add_captions on the same clip reuses the saved transcript and yields the same cues", async () => {
    const first = await runSteps([{ toolName: "add_captions", input: { clipId: "clip_a" } }]);
    expect(transcribeMediaInBrowser).toHaveBeenCalledTimes(1);
    expect(first.captionCues?.length).toBeGreaterThan(0);
    expect(savedTranscripts.has("clip_a")).toBe(true);

    const second = await runSteps([{ toolName: "add_captions", input: { clipId: "clip_a" } }]);
    expect(transcribeMediaInBrowser).toHaveBeenCalledTimes(1);
    expect(second.captionCues).toEqual(first.captionCues);
  });

  it("transcribes once per run when captions are generated twice in the same run", async () => {
    const out = await runSteps([
      { toolName: "add_captions", input: { clipId: "clip_a" } },
      { toolName: "auto_captions", input: { clipId: "clip_a", style: "bold-pop" } },
    ]);
    expect(transcribeMediaInBrowser).toHaveBeenCalledTimes(1);
    expect(out.captionCues?.length).toBeGreaterThan(0);
  });

  it("falls back to transcribing when the saved transcript is empty", async () => {
    savedTranscripts.set("clip_a", { words: [] });
    const out = await runSteps([{ toolName: "add_captions", input: { clipId: "clip_a" } }]);
    expect(transcribeMediaInBrowser).toHaveBeenCalledTimes(1);
    expect(out.captionCues?.length).toBeGreaterThan(0);
  });
});
