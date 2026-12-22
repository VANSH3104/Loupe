import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { executeAiEditorPrompt } from "../ai-service";
import { executeValidatedBatch } from "../intelligence/timeline-transaction";
import { createResourceRegistry } from "../intelligence/resource-registry";
import { verifyTimelineQuality } from "../intelligence/quality-verifier";
import { inspectOllamaServer, ollamaDetailsToCapabilities } from "../intelligence/ollama-client";
import { clearMediaAnalysisCache } from "../intelligence/media/media-analyzer";
import type { TimelineClip } from "@/types/editor";

function makeClip(overrides: Partial<TimelineClip> = {}): TimelineClip {
  return {
    id: "clip_1",
    name: "Footage.mp4",
    trackId: "v1",
    start: 0,
    duration: 30,
    type: "video",
    color: "#3b82f6",
    url: "blob:footage",
    ...overrides,
  };
}

describe("M6: End-to-End Acceptance Scenarios", () => {
  const originalFetch = globalThis.fetch;
  const originalLocalStorage = (globalThis as any).localStorage;
  let memoryStorage: Record<string, string> = {};

  beforeEach(() => {
    clearMediaAnalysisCache();
    memoryStorage = {
      studio_user_settings_v1: JSON.stringify({
        aiProvider: "openai",
        apiKey: "sk-test-m6",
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

  it("Scenario A (Simple Editing): trims clip and improves colors through Engine Bus", async () => {
    const reg = createResourceRegistry({ isDesktop: () => false, hasDom: () => true, getSettings: () => ({}) });
    const initialClips = [makeClip({ id: "c1", start: 0, duration: 30 })];
    let turn = 0;

    const res = await executeAiEditorPrompt({
      prompt: "Trim this clip to 20 seconds and improve its colors",
      clips: initialClips,
      currentTime: 5,
      selectedClipId: "c1",
      timelineVersion: 1,
      registry: reg,
      customTurnCaller: async () => {
        turn++;
        if (turn === 1) {
          return {
            text: "Splitting and grading.",
            toolCalls: [
              { id: "1", name: "split", args: { clipId: "c1", time: 20 } },
              { id: "2", name: "cinematic_grade", args: { clipId: "c1", look: "cinematic" } },
            ],
          };
        }
        return { text: "Done.", toolCalls: [{ id: "3", name: "finish", args: { summary: "Trimmed and graded." } }] };
      },
    });

    expect(res.commands.length).toBeGreaterThanOrEqual(2);
    const tx = executeValidatedBatch(
      {
        batchId: "e2e_a",
        timelineVersion: 1,
        commands: res.commands,
        explanation: res.explanation,
        reversibility: "reversible_timeline",
      },
      initialClips,
      5,
      "c1",
      1,
      reg
    );

    expect(tx.committed).toBe(true);
    expect(tx.updatedClips).toHaveLength(2);
    expect(tx.updatedClips[0].duration).toBe(20);
    expect(tx.updatedClips[0].colorGrade?.contrast).toBe(18);
  });

  it("Scenario B (Compound Editing): runs multi-skill cinematic reel, speech cleanup, music sync & color grading", async () => {
    const stages: string[] = [];
    const fetchSpy = vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      const sysPrompt: string = body?.messages?.[0]?.content || "";

      if (sysPrompt.includes("cinematic-editor")) {
        return {
          ok: true,
          json: async () => ({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    explanation: "Split intro for reel pacing",
                    commands: [{ type: "CLIP_SPLIT", clipId: "c1", splitTime: 4 }],
                  }),
                },
              },
            ],
          }),
        };
      }
      if (sysPrompt.includes("speech-cleanup")) {
        return {
          ok: true,
          json: async () => ({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    explanation: "Removed silent pause",
                    commands: [{ type: "RIPPLE_DELETE", ranges: [{ start: 1.5, end: 2.2 }] }],
                  }),
                },
              },
            ],
          }),
        };
      }
      if (sysPrompt.includes("music-sync")) {
        return {
          ok: true,
          json: async () => ({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    explanation: "Synced subtle punch zoom to beat",
                    commands: [
                      { type: "CLIP_TRANSFORM", clipId: "c1", transform: { scale: { x: 1.12, y: 1.12 } } },
                    ],
                  }),
                },
              },
            ],
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  explanation: "Applied cinematic color grade",
                  commands: [{ type: "APPLY_COLOR_GRADE", clipId: "c1", colorGrade: { contrast: 20 } }],
                }),
              },
            },
          ],
        }),
      };
    });
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const clip = makeClip({
      id: "c1",
      start: 0,
      duration: 12,
      waveform: [0.5, 0.01, 0.01, 0.01, 0.9, 0.1, 0.85, 0.1, 0.9, 0.1, 0.5, 0.5],
    });

    const t0 = performance.now();
    let turn = 0;
    const res = await executeAiEditorPrompt({
      prompt: "Create a cinematic 12-second reel with speech cleanup, music synchronization, and professional color grading",
      clips: [clip],
      currentTime: 2,
      selectedClipId: "c1",
      timelineVersion: 1,
      onProgress: (stage) => stages.push(stage),
      customTurnCaller: async () => {
        turn++;
        if (turn === 1) {
          return {
            text: "Reframing, grading, and trimming.",
            toolCalls: [
              { id: "1", name: "reframe", args: { aspect: "9:16" } },
              { id: "2", name: "cinematic_grade", args: { clipId: "c1", look: "cinematic" } },
              { id: "3", name: "split", args: { clipId: "c1", time: 6 } },
            ],
          };
        }
        return { text: "Done.", toolCalls: [{ id: "4", name: "finish", args: { summary: "Built cinematic reel." } }] };
      },
    });
    const elapsedMs = performance.now() - t0;

    expect(res.agentRunLog?.outcome).toBe("finished");
    expect(res.aspectRatio).toBe("9:16");
    expect(res.commands.length).toBeGreaterThanOrEqual(3);
    expect(elapsedMs).toBeLessThan(500);
  });

  it("Scenario C (Missing Capabilities): handles unavailable Whisper without fabricating transcript", async () => {
    const res = await executeAiEditorPrompt({
      prompt: "Transcribe the speech and create captions",
      clips: [makeClip({ id: "c1" })],
      currentTime: 1,
      selectedClipId: "c1",
      customTurnCaller: async () => ({
        text: "Whisper transcription is not configured in this environment.",
        toolCalls: [{ id: "1", name: "finish", args: { summary: "Whisper unavailable." } }],
      }),
    });

    expect(res.commands).toHaveLength(0);
    expect(res.explanation).toContain("Whisper");
  });

  it("Scenario D (Provider Failure & Timeout): preserves timeline and avoids infinite retries", async () => {
    const initialClips = [makeClip({ id: "c1", duration: 10 })];
    let calls = 0;
    const res = await executeAiEditorPrompt({
      prompt: "Create a poetic montage with emotional pacing",
      clips: initialClips,
      currentTime: 2,
      selectedClipId: "c1",
      customTurnCaller: async () => {
        calls++;
        throw new Error("Network timeout");
      },
    });

    expect(res.isFallback).toBe(true);
    expect(res.commands).toHaveLength(0);
    expect(res.explanation).toContain("Network timeout");
    expect(calls).toBe(1);
  });

  it("Scenario E (Export Compatibility): verifies filtergraph-supported color/transform pass while unmapped curves/rotation flag honestly", () => {
    const supportedTimeline = [
      makeClip({
        id: "c1",
        start: 0,
        duration: 10,
        colorGrade: { presetName: "Moody", contrast: 20, enabled: true } as any,
        transform: {
          scale: { x: 0.3, y: 0.3 },
          position: { x: 20, y: 20 },
          rotation: 0,
          opacity: 1,
          anchor: { x: 0.5, y: 0.5 },
          blendMode: "normal",
          mirror: { horizontal: true, vertical: false },
        },
      }),
    ];
    const okExport = verifyTimelineQuality({ clips: supportedTimeline, ffmpegAvailable: true });
    expect(okExport.exportCompatibility.passed).toBe(true);

    const unsupportedEffects = [
      makeClip({
        id: "c1",
        colorGrade: { presetName: "Curves", curves: { rgb: [{ x: 0, y: 0 }, { x: 1, y: 1 }] }, enabled: true } as any,
        transform: {
          scale: { x: 1, y: 1 },
          position: { x: 0, y: 0 },
          rotation: 45,
          opacity: 1,
          anchor: { x: 0.5, y: 0.5 },
          blendMode: "normal",
          mirror: { horizontal: false, vertical: false },
        },
      }),
    ];
    const partialExport = verifyTimelineQuality({ clips: unsupportedEffects, ffmpegAvailable: true });
    expect(partialExport.playback.passed).toBe(true);
    expect(partialExport.exportCompatibility.passed).toBe(false);
    expect(partialExport.exportCompatibility.unsupportedFeatures).toContain("curves");
    expect(partialExport.exportCompatibility.unsupportedFeatures).toContain("rotation");
  });

  it("Ollama inspection: reads /api/tags and /api/show capabilities without guessing from model name", async () => {
    globalThis.fetch = vi.fn().mockImplementation(async (url: string) => {
      if (url.endsWith("/api/tags")) {
        return {
          ok: true,
          json: async () => ({
            models: [{ name: "qwen2.5-vl:7b", size: 4_500_000_000, details: { parameter_size: "7B", quantization_level: "Q4_K_M" } }],
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          capabilities: ["completion", "vision", "tools"],
          model_info: { "qwen25vl.context_length": 32768 },
        }),
      };
    }) as unknown as typeof fetch;

    const status = await inspectOllamaServer("http://localhost:11434", {
      inspectModelName: "qwen2.5-vl:7b",
    });
    expect(status.reachable).toBe(true);
    expect(status.models[0].contextWindow).toBe(32768);
    expect(status.models[0].supportsVision).toBe("verified");
    const caps = ollamaDetailsToCapabilities(status.models[0]);
    expect(caps.vision).toBe("verified");
    expect(caps.toolCalling).toBe("verified");
  });
});
