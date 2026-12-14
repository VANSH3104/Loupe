import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createResourceRegistry } from "../intelligence/resource-registry";
import {
  analyzeMediaAssets,
  summarizeMediaIntelligence,
  clearMediaAnalysisCache,
} from "../intelligence/media/media-analyzer";
import { analyzeBeatsFromWaveform } from "../intelligence/media/audio-analyzer";
import { computeSampleTimestamps } from "../intelligence/media/frame-sampler";
import { buildEditingPlan } from "../intelligence/editing-planner";
import { verifyTimelineQuality } from "../intelligence/quality-verifier";
import { buildProjectContext } from "../intelligence/project-context";
import { createSkillRegistry } from "../intelligence/skills/skill-registry";
import { planResources } from "../intelligence/resource-planner";
import { executeAiEditorPrompt } from "../ai-service";
import type { TimelineClip } from "@/types/editor";

function makeClip(overrides: Partial<TimelineClip> = {}): TimelineClip {
  return {
    id: "clip_1",
    name: "Travel.mp4",
    trackId: "v1",
    start: 0,
    duration: 12,
    type: "video",
    color: "#3b82f6",
    url: "blob:travel",
    ...overrides,
  };
}

describe("M4: Runtime Capability Detection", () => {
  it("distinguishes browser, Tauri FFmpeg available/unavailable, requires-download, and failed probes", async () => {
    const browserReg = createResourceRegistry({ isDesktop: () => false, hasDom: () => true, getSettings: () => ({}) });
    await browserReg.probeRuntimeCapabilities();
    expect(browserReg.get("media.ffmpeg")?.status).toBe("unavailable");
    expect(browserReg.get("media.ffmpeg")?.source).toBe("browser");

    const tauriReg = createResourceRegistry({ isDesktop: () => true, hasDom: () => true, getSettings: () => ({}) });
    await tauriReg.probeRuntimeCapabilities(async () => ({
      ffmpegAvailable: true,
      ffprobeAvailable: true,
      whisperCrateLinked: true,
      whisperWeightsPresent: false,
      audioDspCrateLinked: false,
    }));
    expect(tauriReg.get("media.ffmpeg")?.status).toBe("available");
    expect(tauriReg.get("native.whisper_subtitles")?.status).toBe("requires-download");
    expect(tauriReg.get("native.audio_dsp")?.status).toBe("unavailable");

    await tauriReg.probeRuntimeCapabilities(async () => {
      throw new Error("IPC timeout");
    });
    expect(tauriReg.get("media.ffmpeg")?.status).toBe("failed");
  });
});

describe("M4: Media Intelligence & Beat Analysis", () => {
  const reg = createResourceRegistry({ isDesktop: () => false, hasDom: () => true, getSettings: () => ({}) });

  beforeEach(() => {
    clearMediaAnalysisCache();
  });

  it("analyzes scenes, silence ranges, and real waveform beats without fabricating missing data", async () => {
    // Periodic beat peaks every ~0.5s
    const waveform = [0.1, 0.9, 0.1, 0.1, 0.9, 0.1, 0.01, 0.01, 0.01, 0.85, 0.1, 0.1];
    const clips: TimelineClip[] = [
      makeClip({ id: "v1_clip", start: 0, duration: 6, waveform }),
      makeClip({ id: "offline_clip", start: 6, duration: 4, offline: true, url: undefined }),
      makeClip({ id: "text_clip", start: 0, duration: 3, type: "text", url: undefined }),
    ];

    const t0 = performance.now();
    const analyses = await analyzeMediaAssets(clips, reg, { sampleFrames: false, concurrency: 2 });
    const elapsedMs = performance.now() - t0;

    expect(analyses).toHaveLength(3);
    expect(elapsedMs).toBeLessThan(50);
    expect(analyses[0].video?.scenes).toHaveLength(1);
    expect(analyses[0].audio?.beats.length).toBeGreaterThan(0);
    expect(analyses[1].analysisStatus.video).toBe("unavailable");
    expect(analyses[2].audio?.detailStatus).toBe("no_audio");

    const summary = summarizeMediaIntelligence(analyses, reg);
    expect(summary.totalScenes).toBe(1);
    expect(summary.totalBeats).toBeGreaterThan(0);
    expect(summary.transcriptionAvailable).toBe(false);

    // Never fabricates beats when waveform is absent
    expect(analyzeBeatsFromWaveform(undefined, 10)).toEqual([]);
    expect(computeSampleTimestamps(10, 3)).toEqual([2.5, 5, 7.5]);
  });
});

describe("M4: Autonomous Editing Planner & Quality Verification", () => {
  const reg = createResourceRegistry({ isDesktop: () => false, hasDom: () => true, getSettings: () => ({}) });
  const skillReg = createSkillRegistry();

  it("extracts target duration and aspect ratio into a structured EditingPlan", async () => {
    const clip = makeClip({ id: "c1", duration: 60 });
    const ctx = buildProjectContext({
      timelineVersion: 1,
      aspectRatio: "16:9",
      totalDuration: 60,
      currentTime: 0,
      clips: [clip],
      registry: reg,
    });
    const skills = skillReg.matchSkills("Create a cinematic 60-second Instagram reel and improve colors");
    const resourcePlan = await planResources({
      prompt: "Create a cinematic 60-second Instagram reel",
      classification: { route: "model_required", confidence: 0.7 },
      skills,
      clips: [clip],
      registry: reg,
    });

    const plan = buildEditingPlan({
      prompt: "Create a cinematic 60-second Instagram reel and improve colors",
      projectContext: ctx,
      mediaAnalyses: [],
      skills,
      resourcePlan,
    });

    expect(plan.targetDuration).toBe(60);
    expect(plan.targetAspectRatio).toBe("9:16");
    expect(plan.selectedAssets).toContain("c1");
    expect(plan.decisions.length).toBeGreaterThanOrEqual(2);
  });

  it("detects missing media, negative offsets, track overlaps, and duration mismatches", () => {
    const badClips: TimelineClip[] = [
      makeClip({ id: "c1", start: 0, duration: 5, offset: -1 }),
      makeClip({ id: "c2", start: 3, duration: 4, offline: true, url: undefined }), // overlaps c1 + offline
    ];
    const res = verifyTimelineQuality({
      clips: badClips,
      targetDuration: 30,
      durationToleranceSec: 2,
    });

    expect(res.passed).toBe(false);
    const codes = res.issues.map((i) => i.code);
    expect(codes).toContain("INVALID_TRIM_OFFSET");
    expect(codes).toContain("MISSING_MEDIA");
    expect(codes).toContain("TRACK_OVERLAP");
    expect(codes).toContain("TARGET_DURATION_MISMATCH");
  });
});

describe("M4: Compound Multi-Skill Copilot Integration", () => {
  const originalFetch = globalThis.fetch;
  const originalLocalStorage = (globalThis as any).localStorage;
  let memoryStorage: Record<string, string> = {};

  beforeEach(() => {
    clearMediaAnalysisCache();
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

  it("executes compound multi-skill prompt via orchestrateSkills and verifies final timeline", async () => {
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
                    commands: [{ type: "CLIP_SPLIT", clipId: "c1", splitTime: 5 }],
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
                    explanation: "Synced subtle beat punch zoom",
                    commands: [
                      { type: "CLIP_TRANSFORM", clipId: "c1", transform: { scale: { x: 1.1, y: 1.1 } } },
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
                  explanation: "Applied vibrant reel grade",
                  commands: [
                    { type: "APPLY_COLOR_GRADE", clipId: "c1", colorGrade: { contrast: 25 } },
                  ],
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
      waveform: [0.1, 0.9, 0.1, 0.85, 0.1, 0.9, 0.1, 0.85],
    });

    let turn = 0;
    const res = await executeAiEditorPrompt({
      prompt: "Create a cinematic 12-second Instagram reel, sync cuts with music, and improve colors",
      clips: [clip],
      currentTime: 2,
      selectedClipId: "c1",
      timelineVersion: 1,
      customTurnCaller: async () => {
        turn++;
        if (turn === 1) {
          return {
            text: "Reframing and grading.",
            toolCalls: [
              { id: "1", name: "reframe", args: { aspect: "9:16" } },
              { id: "2", name: "cinematic_grade", args: { clipId: "c1", look: "cinematic" } },
            ],
          };
        }
        return { text: "Done.", toolCalls: [{ id: "3", name: "finish", args: { summary: "Created reel." } }] };
      },
    });

    expect(res.commands.length).toBeGreaterThanOrEqual(2);
    expect(res.aspectRatio).toBe("9:16");
  });
});
