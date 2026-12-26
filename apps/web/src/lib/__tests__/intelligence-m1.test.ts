import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createResourceRegistry } from "../intelligence/resource-registry";
import { validateCommands } from "../intelligence/command-validator";
import { classifyTask } from "../intelligence/task-classifier";
import { executeAiEditorPrompt } from "../ai-service";
import { executeEngineCommand } from "../engine-bus";
import type { TimelineClip } from "@/types/editor";

function makeClip(overrides: Partial<TimelineClip> = {}): TimelineClip {
  return {
    id: "clip_1",
    name: "Intro.mp4",
    trackId: "v1",
    start: 0,
    duration: 10,
    type: "video",
    url: "blob:intro",
    color: "#3b82f6",
    ...overrides,
  };
}

describe("M1: Resource Registry", () => {
  it("marks verified deterministic tools available and mock features unavailable", () => {
    const reg = createResourceRegistry({
      isDesktop: () => false,
      hasDom: () => true,
      getSettings: () => ({}),
    });

    expect(reg.isAvailable("deterministic.intent_parser")).toBe(true);
    expect(reg.isAvailable("deterministic.engine_bus")).toBe(true);
    expect(reg.isAvailable("deterministic.template_engine")).toBe(true);
    expect(reg.hasCapability("timeline.mutate")).toBe(true);

    // Mock UI features must never be reported as available
    expect(reg.isAvailable("native.whisper_subtitles")).toBe(false);
    expect(reg.isAvailable("native.audio_dsp")).toBe(false);

    // Waveform native extractor unavailable in browser mode
    expect(reg.isAvailable("media.waveform_extractor")).toBe(false);
    expect(reg.get("media.waveform_extractor")?.status).toBe("unavailable");
  });

  it("detects desktop runtime availability and handles probe failures safely", () => {
    const desktopReg = createResourceRegistry({
      isDesktop: () => true,
      hasDom: () => true,
      getSettings: () => ({ aiProvider: "openai", apiKey: "sk-test" }),
    });
    expect(desktopReg.isAvailable("media.waveform_extractor")).toBe(true);
    expect(desktopReg.isAvailable("model.configured_provider")).toBe(true);

    const faultyReg = createResourceRegistry({
      isDesktop: () => {
        throw new Error("Tauri bridge crashed");
      },
      hasDom: () => true,
      getSettings: () => {
        throw new Error("Corrupted settings");
      },
    });
    expect(faultyReg.get("media.waveform_extractor")?.status).toBe("unknown");
    expect(faultyReg.get("model.configured_provider")?.status).toBe("unknown");
    expect(faultyReg.isAvailable("deterministic.engine_bus")).toBe(true);
  });
});

describe("M1: Command Validator", () => {
  const reg = createResourceRegistry({ isDesktop: () => false, hasDom: () => true, getSettings: () => ({}) });

  it("rejects out-of-bounds splits, unknown clips, and non-finite color values without clamping", () => {
    const clip = makeClip({ id: "c1", start: 0, duration: 10 });

    const badSplit = validateCommands(
      [{ type: "CLIP_SPLIT", clipId: "c1", splitTime: 15 }],
      [clip],
      5,
      "c1",
      reg
    );
    expect(badSplit.valid).toBe(false);
    expect(badSplit.issues.some((i) => i.code === "SPLIT_TOO_CLOSE_TO_EDGE")).toBe(true);

    const missingClip = validateCommands(
      [{ type: "CLIP_MIRROR", clipId: "non_existent", horizontal: true }],
      [clip],
      5,
      "c1",
      reg
    );
    expect(missingClip.valid).toBe(false);
    expect(missingClip.issues[0].code).toBe("CLIP_NOT_FOUND");

    const badColor = validateCommands(
      [{ type: "APPLY_COLOR_GRADE", clipId: "c1", colorGrade: { exposure: 99 } as any }],
      [clip],
      5,
      "c1",
      reg
    );
    expect(badColor.valid).toBe(false);
    expect(badColor.issues[0].code).toBe("PARAM_OUT_OF_RANGE");
  });

  it("accepts valid deterministic commands", () => {
    const clip = makeClip({ id: "c1", start: 0, duration: 10 });
    const res = validateCommands(
      [{ type: "CLIP_SPLIT", clipId: "c1", splitTime: 4.5 }],
      [clip],
      4.5,
      "c1",
      reg
    );
    expect(res.valid).toBe(true);
    expect(res.issues).toHaveLength(0);
  });
});

describe("M1: Task Classifier & Deterministic-First Routing", () => {
  const reg = createResourceRegistry({ isDesktop: () => false, hasDom: () => true, getSettings: () => ({}) });

  it("routes deterministic prompts locally without requiring API keys", () => {
    const clip = makeClip({ id: "c1", start: 0, duration: 10 });
    const result = classifyTask("make it teal and orange", [clip], 2, "c1", reg);
    expect(result.route).toBe("deterministic");
    expect(result.commands).toHaveLength(1);
    expect(result.commands?.[0].type).toBe("APPLY_COLOR_GRADE");
  });

  it("requires clarification when target clip is ambiguous across multiple clips", () => {
    const c1 = makeClip({ id: "c1", start: 0, duration: 5 });
    const c2 = makeClip({ id: "c2", start: 5, duration: 5 });
    // Playhead at 5.0 overlaps boundary of both c1 and c2, and no clip selected
    const result = classifyTask("zoom in 150%", [c1, c2], 5.0, null, reg);
    expect(result.route).toBe("clarification_required");
    expect(result.missingInformation?.length).toBeGreaterThan(0);
  });

  it("rejects unsupported capabilities clearly instead of guessing", () => {
    const clip = makeClip({ id: "c1" });
    const result = classifyTask("generate ai voiceover with text-to-speech", [clip], 1, "c1", reg);
    expect(result.route).toBe("unsupported");
    expect(result.reason).toContain("text-to-speech");
  });

  it("routes creative/semantic prompts to model_required", () => {
    const clip = makeClip({ id: "c1" });
    const result = classifyTask(
      "reorganize the story arc to build suspense toward the ending",
      [clip],
      1,
      "c1",
      reg
    );
    expect(result.route).toBe("model_required");
  });
});

describe("M1: Provider Call Avoidance & Timeline Safety", () => {
  const originalFetch = globalThis.fetch;
  const originalLocalStorage = (globalThis as any).localStorage;
  let memoryStorage: Record<string, string> = {};

  beforeEach(() => {
    memoryStorage = {
      studio_user_settings_v1: JSON.stringify({
        aiProvider: "openai",
        apiKey: "sk-live-mock",
        modelName: "gpt-4o",
      }),
    };
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        getItem: (k: string) => (k in memoryStorage ? memoryStorage[k] : null),
        setItem: (k: string, v: string) => {
          memoryStorage[k] = v;
        },
        removeItem: (k: string) => {
          delete memoryStorage[k];
        },
        clear: () => {
          memoryStorage = {};
        },
      },
    });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    if (originalLocalStorage === undefined) {
      delete (globalThis as any).localStorage;
    } else {
      Object.defineProperty(globalThis, "localStorage", {
        configurable: true,
        value: originalLocalStorage,
      });
    }
    vi.restoreAllMocks();
  });

  it("executes split tool via customTurnCaller without external network calls", async () => {
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const clip = makeClip({ id: "c1", start: 0, duration: 10 });
    let turn = 0;
    const res = await executeAiEditorPrompt({
      prompt: "split clip at playhead",
      clips: [clip],
      currentTime: 3.5,
      selectedClipId: "c1",
      customTurnCaller: async () => {
        turn++;
        if (turn === 1) {
          return {
            text: "Splitting clip.",
            toolCalls: [{ id: "1", name: "split", args: { clipId: "c1", time: 3.5 } }],
          };
        }
        return { text: "Done.", toolCalls: [{ id: "2", name: "finish", args: { summary: "Split clip at 3.5s." } }] };
      },
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(res.commands).toHaveLength(1);
    expect(res.commands[0].type).toBe("CLIP_SPLIT");

    // Execute through Engine Bus and verify timeline state mutation
    const exec = executeEngineCommand(res.commands[0], [clip], 3.5, "c1");
    expect(exec.success).toBe(true);
    expect(exec.updatedClips).toHaveLength(2);
  });

  it("routes tasks through customTurnCaller and validates returned commands", async () => {
    const clip = makeClip({ id: "c1", start: 0, duration: 10 });
    let turn = 0;
    const res = await executeAiEditorPrompt({
      prompt: "build dramatic narrative pacing for the emotional climax",
      clips: [clip],
      currentTime: 2,
      selectedClipId: "c1",
      customTurnCaller: async () => {
        turn++;
        if (turn === 1) {
          return {
            text: "Applying dramatic grade.",
            toolCalls: [{ id: "1", name: "cinematic_grade", args: { clipId: "c1", look: "cinematic" } }],
          };
        }
        return { text: "Done.", toolCalls: [{ id: "2", name: "finish", args: { summary: "Applied grade." } }] };
      },
    });

    expect(res.commands.length).toBeGreaterThanOrEqual(1);
    expect(res.commands[0].type).toBe("SET_COLOR_GRADE");
  });

  it("blocks invalid commands returned by a model so timeline never mutates", async () => {
    const clip = makeClip({ id: "c1", start: 0, duration: 10 });
    let turn = 0;
    const res = await executeAiEditorPrompt({
      prompt: "adjust storytelling structure",
      clips: [clip],
      currentTime: 5,
      selectedClipId: "c1",
      customTurnCaller: async () => {
        turn++;
        if (turn === 1) {
          return {
            text: "Splitting non-existent clip.",
            toolCalls: [{ id: "1", name: "split", args: { clipId: "hallucinated_id", time: 5 } }],
          };
        }
        return { text: "Done.", toolCalls: [{ id: "2", name: "finish", args: { summary: "Could not split." } }] };
      },
    });

    expect(res.commands).toHaveLength(0);
  });
});
