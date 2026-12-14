import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MockLanguageModelV4 } from "ai/test";
import type { TimelineClip, TimelineTrack } from "@/types/editor";
import { createResourceRegistry } from "../intelligence/resource-registry";
import { defaultSkillRegistry } from "../intelligence/skills/skill-registry";
import { listVideoEffects } from "@/lib/video-effects-registry";

// Decision-making contract for the live agent path:
// ai-service -> executor -> api-turn (AI SDK streamText) -> agent tools.

const mockModelRef: { current: MockLanguageModelV4 | null } = { current: null };

vi.mock("../ai/model-factory", () => ({
  createAiSdkLanguageModel: () => ({
    model: mockModelRef.current,
    providerId: "mock",
    modelId: "mock-model",
  }),
}));

const tracks: TimelineTrack[] = [
  { id: "v1", name: "Video 1", type: "video" },
  { id: "t1", name: "Text", type: "text" } as TimelineTrack,
  { id: "fx1", name: "Effects", type: "video" } as TimelineTrack,
];

function makeClips(): TimelineClip[] {
  return [
    { id: "clip_a", name: "A.mp4", trackId: "v1", type: "video", start: 0, duration: 10, color: "#3b82f6", url: "blob:a" },
    { id: "clip_b", name: "B.mp4", trackId: "v1", type: "video", start: 10, duration: 6, color: "#3b82f6", url: "blob:b" },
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
      toolCallId: `call_${i}_${c.toolName}_${Math.random().toString(36).slice(2, 7)}`,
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

function installSettings(settings: Record<string, unknown> | null) {
  const store = new Map<string, string>();
  if (settings) store.set("studio_user_settings_v1", JSON.stringify(settings));
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
      clear: () => store.clear(),
    },
  });
}

const originalLocalStorage = (globalThis as { localStorage?: unknown }).localStorage;

beforeEach(() => {
  mockModelRef.current = null;
});

afterEach(() => {
  mockModelRef.current = null;
  if (originalLocalStorage === undefined) {
    delete (globalThis as { localStorage?: unknown }).localStorage;
  } else {
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: originalLocalStorage });
  }
});

describe("1. no keyword router in front of the model", () => {
  const configured: Array<[string, Record<string, unknown>]> = [
    ["cloud provider with key", { aiProvider: "anthropic", apiKey: "sk-test", modelName: "mock-model" }],
    ["keyless custom endpoint (LM Studio / vLLM)", { aiProvider: "custom", customEndpoint: "http://localhost:1234/v1", modelName: "local" }],
    ["ollama", { aiProvider: "ollama", ollamaEndpoint: "http://localhost:11434", modelName: "qwen" }],
  ];

  for (const [label, settings] of configured) {
    it(`sends a keyword-matching prompt to the model when ${label} is configured`, async () => {
      installSettings(settings);
      const model = new MockLanguageModelV4({
        doStream: [textStep("I will fade the title in and slide it from the left.")],
      });
      mockModelRef.current = model;

      const { executeAiEditorPrompt } = await import("../ai-service");
      const res = await executeAiEditorPrompt({
        prompt: "fade the title and slide it in",
        clips: makeClips(),
        tracks,
        currentTime: 0,
        selectedClipId: "title",
      });

      expect(model.doStreamCalls.length).toBeGreaterThanOrEqual(1);
      expect(res.providerUsed).toBe("mock");
      expect(res.route).toBe("model_required");
      expect(res.commands).toEqual([]);
    });
  }

  it("uses the regex engine only when no provider is configured", async () => {
    installSettings({ aiProvider: "openai", apiKey: "" });
    const model = new MockLanguageModelV4({ doStream: [textStep("should not be called")] });
    mockModelRef.current = model;

    const { executeAiEditorPrompt } = await import("../ai-service");
    const res = await executeAiEditorPrompt({
      prompt: "split clip at playhead",
      clips: makeClips(),
      tracks,
      currentTime: 4,
      selectedClipId: "clip_a",
    });

    expect(model.doStreamCalls.length).toBe(0);
    expect(res.isFallback || res.route === "deterministic").toBe(true);
    expect(res.commands.map((c) => c.type)).toEqual(["CLIP_SPLIT"]);
  });
});

async function runTurn(prompt: string, settings: Record<string, unknown>, clips = makeClips()) {
  const { runAiSdkTurn } = await import("../ai/api-turn");
  return runAiSdkTurn({
    prompt,
    clips,
    tracks,
    currentTime: 0,
    selectedClipId: null,
    aspectRatio: "16:9",
    timelineVersion: 3,
    settings: settings as never,
    registry: createResourceRegistry(),
    skillRegistry: defaultSkillRegistry,
  });
}

function toolNamesSentOnCall(model: MockLanguageModelV4, call: number): string[] {
  return (model.doStreamCalls[call]?.tools ?? []).map((t) => t.name);
}

function systemTextOnCall(model: MockLanguageModelV4, call: number): string {
  return model.doStreamCalls[call].prompt
    .filter((m) => m.role === "system")
    .map((m) => String(m.content))
    .join(" ");
}

describe("2. model-driven tool discovery", () => {
  it("a weak/local model starts with a compact core set and can activate tools it finds with find_tools", async () => {
    const effectId = listVideoEffects()[0].id;
    const model = new MockLanguageModelV4({
      doStream: [
        toolCallStep([{ toolName: "find_tools", input: { query: "effect" } }]),
        toolCallStep([{ toolName: "add_effect_clip", input: { effectId, start: 0, duration: 2 } }]),
        textStep("Added a punchy effect over the opening."),
      ],
    });
    mockModelRef.current = model;

    const output = await runTurn("make it pop", { aiProvider: "ollama", modelName: "qwen" });

    const firstStepTools = toolNamesSentOnCall(model, 0);
    expect(firstStepTools).toContain("find_tools");
    expect(firstStepTools).not.toContain("add_effect_clip");
    expect(toolNamesSentOnCall(model, 1)).toContain("add_effect_clip");
    expect(output.commands.map((c) => c.type)).toEqual(["ADD_CLIP"]);
  });

  it("a capable cloud model sees the whole catalog, including find_tools, from the first step", async () => {
    const model = new MockLanguageModelV4({
      doStream: [
        toolCallStep([{ toolName: "set_color_grade", input: { clipId: "clip_a", contrast: 20, saturation: 15 } }]),
        textStep("Graded."),
      ],
    });
    mockModelRef.current = model;

    await runTurn("make it pop", { aiProvider: "anthropic", apiKey: "k" });

    const names = toolNamesSentOnCall(model, 0);
    expect(names).toContain("find_tools");
    expect(names).toContain("add_effect_clip");
    expect(names).toContain("set_motion_preset");
    expect(names).not.toContain("spawn_agent");
  });

  it("measures the tool schema payload for both exposure modes", async () => {
    const { createAgentToolCatalog, CORE_TOOL_NAMES } = await import("../ai/tool-activation");
    const catalog = createAgentToolCatalog();
    const size = (names?: readonly string[]) =>
      catalog
        .filter((t) => !names || names.includes(t.name))
        .reduce((sum, t) => sum + JSON.stringify({ name: t.name, description: t.description, parameters: t.jsonSchema }).length, 0);
    const all = size();
    const core = size(CORE_TOOL_NAMES);
    console.info(`[tool-schema] catalog=${catalog.length} tools, all=${all} chars, core=${CORE_TOOL_NAMES.length} tools ${core} chars`);
    expect(core).toBeLessThan(all / 2);
    for (const name of CORE_TOOL_NAMES) expect(catalog.some((t) => t.name === name)).toBe(true);
  });

  it("find_tools uses the same catalog the MCP bridge exposes", async () => {
    const { createAgentToolCatalog } = await import("../ai/tool-activation");
    const names = createAgentToolCatalog().map((t) => t.name);
    expect(names).toContain("add_effect_clip");
    expect(names).toContain("cinematic_grade");
    expect(new Set(names).size).toBe(names.length);
  });
});

describe("3. step budget", () => {
  it("completes a 10-step tool sequence and returns every command", async () => {
    const steps = Array.from({ length: 10 }, (_, i) =>
      toolCallStep([{ toolName: "move", input: { clipId: "clip_b", start: 10 + (i + 1) } }])
    );
    const model = new MockLanguageModelV4({ doStream: [...steps, textStep("Moved B ten times.")] });
    mockModelRef.current = model;

    const output = await runTurn("nudge B right ten times", { aiProvider: "anthropic", apiKey: "k" });

    expect(model.doStreamCalls.length).toBe(11);
    expect(output.commands).toHaveLength(10);
    expect(output.explanation).toBe("Moved B ten times.");
  });

  it("tells the model to verify and finish when 3 steps remain, and reports an honest stop at the limit", async () => {
    let n = 0;
    const model = new MockLanguageModelV4({
      doStream: async () => {
        n += 1;
        return toolCallStep([{ toolName: "get_timeline", input: {} }]);
      },
    });
    mockModelRef.current = model;

    const { MAX_AGENT_STEPS } = await import("../ai/api-turn");
    const output = await runTurn("keep inspecting", { aiProvider: "anthropic", apiKey: "k" });

    expect(MAX_AGENT_STEPS).toBe(24);
    expect(n).toBe(24);
    expect(systemTextOnCall(model, 20)).not.toMatch(/STEP BUDGET/);
    expect(systemTextOnCall(model, 21)).toMatch(/STEP BUDGET: 3 steps left/);
    expect(systemTextOnCall(model, 23)).toMatch(/STEP BUDGET: 1 step left/);
    expect(output.explanation).toMatch(/step limit/i);
  });

  it("stops early when the model answers with text and no tool calls", async () => {
    const model = new MockLanguageModelV4({ doStream: [textStep("Hi! What should we edit?")] });
    mockModelRef.current = model;
    const output = await runTurn("hi", { aiProvider: "anthropic", apiKey: "k" });
    expect(model.doStreamCalls.length).toBe(1);
    expect(output.explanation).toBe("Hi! What should we edit?");
    expect(output.commands).toEqual([]);
  });
});

function makeManyClips(count: number): TimelineClip[] {
  const clips: TimelineClip[] = [];
  for (let i = 0; i < count; i++) {
    const isText = i % 4 === 3;
    clips.push({
      id: `clip_${String(i).padStart(3, "0")}_${"x".repeat(12)}`,
      name: isText ? `Lower third ${i}` : `Interview_take_${i}_final_graded_v2.mp4`,
      trackId: isText ? "t1" : "v1",
      type: isText ? "text" : "video",
      start: i * 2.5,
      duration: 2.5,
      color: "#3b82f6",
      url: `blob:http://localhost:5173/${"a".repeat(36)}`,
      ...(isText
        ? { textOverlay: { text: `Speaker ${i} - Head of Product Design`, fontSize: 40, color: "#FFFFFF", position: "bottom" as const } }
        : {}),
    });
  }
  return clips;
}

async function contextSentToModel(clips: TimelineClip[]) {
  const model = new MockLanguageModelV4({ doStream: [textStep("ok")] });
  mockModelRef.current = model;
  const { runAiSdkTurn } = await import("../ai/api-turn");
  const { AGENT_CORE_SYSTEM_PROMPT } = await import("../intelligence/agent/prompts");
  await runAiSdkTurn({
    prompt: "tighten the edit",
    clips,
    tracks,
    currentTime: 12.5,
    selectedClipId: clips[2]?.id ?? null,
    aspectRatio: "16:9",
    timelineVersion: 3,
    settings: { aiProvider: "anthropic", apiKey: "k" } as never,
    registry: createResourceRegistry(),
    skillRegistry: defaultSkillRegistry,
    captionCues: [{ id: "cue1", start: 0, end: 1, text: "hello" }],
    captionStyleId: "clean",
  });
  return systemTextOnCall(model, 0).replace(AGENT_CORE_SYSTEM_PROMPT, "");
}

describe("4. compact project context", () => {
  it("sends a bounded one-line-per-clip summary with selection, captions and library counts", async () => {
    const context = await contextSentToModel(makeManyClips(40));
    console.info(`[context-size] 40 clips: ${context.length} chars`);

    expect(context).toMatch(/Aspect ratio: 16:9/);
    expect(context).toMatch(/Playhead: 12\.50s/);
    expect(context).toMatch(/Selected: c3/);
    expect(context).toMatch(/Captions: 1 cue, style clean/);
    expect(context).toMatch(/Library: .*video-effect \d+/);
    expect(context).toMatch(/^c1 video v1 0\.00-2\.50 "Interview_take_0_final_graded_v2\.mp4"$/m);
    expect(context).toMatch(/^c4 text t1 7\.50-10\.00 "Lower third 3"$/m);
    expect(context).not.toContain("blob:");
    expect(context.length).toBeLessThan(4000);
  });

  it("caps the clip list at 60 lines and points to the read tools for the rest", async () => {
    const context = await contextSentToModel(makeManyClips(75));
    const clipLines = context.split("\n").filter((l) => /^c\d+ /.test(l));
    expect(clipLines).toHaveLength(60);
    expect(context).toMatch(/\+15 more clips; use get_timeline/);
  });
});

function toolResultsSentOnCall(model: MockLanguageModelV4, call: number): Record<string, string> {
  const out: Record<string, string> = {};
  for (const message of model.doStreamCalls[call].prompt) {
    if (message.role !== "tool") continue;
    for (const part of message.content as Array<{ type: string; toolName?: string; output?: unknown }>) {
      if (part.type === "tool-result" && part.toolName) out[part.toolName] = JSON.stringify(part.output);
    }
  }
  return out;
}

describe("5. self-check reads the agent's current state", () => {
  it("verify_timeline, qc_report and inspect_frame see the split the agent just made", async () => {
    const model = new MockLanguageModelV4({
      doStream: [
        toolCallStep([{ toolName: "split", input: { clipId: "clip_a", time: 4 } }]),
        toolCallStep([
          { toolName: "verify_timeline", input: {} },
          { toolName: "qc_report", input: {} },
          { toolName: "inspect_frame", input: { time: 5 } },
        ]),
        textStep("Split at 4s and verified."),
      ],
    });
    mockModelRef.current = model;

    const output = await runTurn("split the intro at 4s", { aiProvider: "anthropic", apiKey: "k" });

    const splitResult = toolResultsSentOnCall(model, 1).split;
    expect(splitResult).toMatch(/Timeline diff \(v\d+, 4 clips/);
    expect(splitResult).toMatch(/~c1\(0\.00-4\.00s\)/);
    expect(splitResult).not.toMatch(/~c2|~c3/);
    const checks = toolResultsSentOnCall(model, 2);
    expect(checks.verify_timeline).toMatch(/Verified 4 clip\(s\)/);
    expect(checks.qc_report).toMatch(/QC passed=/);
    // At 5s the active video clip is the new right-hand piece, not clip_a.
    expect(checks.inspect_frame).not.toMatch(/"id":"clip_a"/);
    expect(checks.inspect_frame).toMatch(/Inspected 1 frame/);
    expect(output.commands.map((c) => c.type)).toEqual(["CLIP_SPLIT"]);
  });

  it("every mutating tool result carries a post-edit diff", async () => {
    const presetId = (await import("@/lib/stage-presets")).CAMERA_MOTION_PRESETS[0].id;
    const model = new MockLanguageModelV4({
      doStream: [
        toolCallStep([{ toolName: "update_text", input: { clipId: "title", text: "Welcome" } }]),
        toolCallStep([{ toolName: "set_motion_preset", input: { clipId: "clip_a", presetId } }]),
        toolCallStep([{ toolName: "reframe", input: { aspect: "9:16" } }]),
        textStep("Done."),
      ],
    });
    mockModelRef.current = model;

    await runTurn("retitle, add motion, go vertical", { aiProvider: "anthropic", apiKey: "k" });

    expect(toolResultsSentOnCall(model, 1).update_text).toMatch(/Timeline diff[^"]*~c3/);
    expect(toolResultsSentOnCall(model, 2).set_motion_preset).toMatch(/APPLY_CAMERA_MOTION/);
    expect(toolResultsSentOnCall(model, 3).reframe).toMatch(/aspect 16:9 -> 9:16/);
  });
});

describe("6. system prompt matches the runtime", () => {
  it("describes the step budget, find_tools, library reuse, ask_user, verification and honest reporting, and is shorter than before", async () => {
    const { AGENT_CORE_SYSTEM_PROMPT } = await import("../intelligence/agent/prompts");
    const { MAX_AGENT_STEPS } = await import("../ai/api-turn");
    const { createAgentToolCatalog } = await import("../ai/tool-activation");
    const prompt = AGENT_CORE_SYSTEM_PROMPT;
    console.info(`[system-prompt] ${prompt.length} chars`);

    expect(prompt.length).toBeLessThan(3000); // previous prompt: 3,599 chars
    expect(prompt).toContain(`${MAX_AGENT_STEPS} steps`);
    expect(prompt).toContain("find_tools");
    expect(prompt).toMatch(/search_resources[\s\S]*before creating/i);
    expect(prompt).toMatch(/ask_user[^.]*only when/i);
    expect(prompt).toMatch(/verify_timeline/);
    expect(prompt).not.toMatch(/sub-?agent/i);

    const known = new Set([...createAgentToolCatalog().map((t) => t.name), "find_tools"]);
    const mentioned = Array.from(prompt.matchAll(/`([a-z][a-z_]+)`/g), (m) => m[1]).filter((n) => n.includes("_"));
    expect(mentioned.length).toBeGreaterThan(5);
    for (const name of mentioned) expect(known.has(name), `prompt names unknown tool ${name}`).toBe(true);
  });
});

describe("7. honest set_speed", () => {
  async function runSetSpeed(clipId: string, extraClips: TimelineClip[] = []) {
    const { createInitialAgentState } = await import("../intelligence/agent/context-manager");
    const { createAgentToolRegistry } = await import("../intelligence/agent/tools");
    const state = createInitialAgentState({
      aspectRatio: "16:9",
      currentTime: 0,
      tracks: [...tracks, { id: "a1", name: "Audio", type: "audio" }],
      clips: [...makeClips(), ...extraClips],
      timelineVersion: 1,
      registry: createResourceRegistry(),
      skillRegistry: defaultSkillRegistry,
    });
    const tool = createAgentToolRegistry().find((t) => t.name === "set_speed")!;
    const parsed = tool.parseArgs({ clipId, speed: 2 });
    if (!parsed.ok) throw new Error(parsed.error);
    return { res: await tool.execute(parsed.data, state), state };
  }

  it("refuses clip types that have no playback rate, without changing anything", async () => {
    const { res, state } = await runSetSpeed("title");
    expect(res.ok).toBe(false);
    expect(res.text).toMatch(/applies only to video and audio clips/i);
    expect(res.commandsApplied).toBeUndefined();
    expect(state.appliedCommands).toEqual([]);
  });

  it("applies to video and audio clips", async () => {
    const video = await runSetSpeed("clip_a");
    expect(video.res.ok).toBe(true);
    expect(video.state.clips.find((c) => c.id === "clip_a")?.speed).toBe(2);

    const music: TimelineClip = { id: "music", name: "Song.mp3", trackId: "a1", type: "audio", start: 0, duration: 8, color: "#0f0", url: "blob:m" };
    const audio = await runSetSpeed("music", [music]);
    expect(audio.res.ok).toBe(true);
    expect(audio.state.clips.find((c) => c.id === "music")?.duration).toBe(4);
  });
  it("add_effect_clip refuses an unknown effect id instead of adding a different effect", async () => {
    const { createInitialAgentState } = await import("../intelligence/agent/context-manager");
    const { createAgentToolRegistry } = await import("../intelligence/agent/tools");
    const state = createInitialAgentState({
      aspectRatio: "16:9",
      currentTime: 0,
      tracks,
      clips: makeClips(),
      timelineVersion: 1,
      registry: createResourceRegistry(),
      skillRegistry: defaultSkillRegistry,
    });
    const tool = createAgentToolRegistry().find((t) => t.name === "add_effect_clip")!;
    const res = await tool.execute({ effectId: "vfx_does_not_exist" }, state);
    expect(res.ok).toBe(false);
    expect(res.text).toMatch(/Unknown video effect "vfx_does_not_exist"/);
    expect(state.clips).toHaveLength(3);
  });
});
