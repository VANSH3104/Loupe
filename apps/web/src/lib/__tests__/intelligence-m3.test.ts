import { describe, it, expect, vi } from "vitest";
import {
  createSkillRegistry,
  parseSkillMarkdown,
} from "../intelligence/skills/skill-registry";
import { createResourceRegistry } from "../intelligence/resource-registry";
import { planResources } from "../intelligence/resource-planner";
import { selectBestModel, executeWithBoundedRepair } from "../intelligence/model-router";
import { orchestrateSkills } from "../intelligence/skill-orchestrator";
import { createContextBuilder } from "../intelligence/context-builder";
import type { TimelineClip } from "@/types/editor";

function makeClip(overrides: Partial<TimelineClip> = {}): TimelineClip {
  return {
    id: "clip_1",
    name: "Scene1.mp4",
    trackId: "v1",
    start: 0,
    duration: 10,
    type: "video",
    color: "#3b82f6",
    url: "blob:scene1",
    ...overrides,
  };
}

describe("M3: Skill Registry & SKILL.md Validation", () => {
  it("loads built-in provider-independent skills with valid semver and operations", () => {
    const reg = createSkillRegistry();
    expect(reg.get("cinematic-editor")?.version).toBe("1.0.0");
    expect(reg.get("professional-colorist")?.allowedOperations).toContain("APPLY_COLOR_GRADE");
    expect(reg.get("speech-cleanup")?.requirements.needsAudioAnalysis).toBe(true);
    expect(reg.get("vlog-pacing")?.version).toBe("1.0.0");
    expect(reg.get("broll-director")?.requirements.needsVision).toBe(true);
    expect(reg.get("audio-mastering")?.requirements.needsAudioAnalysis).toBe(true);
    expect(reg.get("social-reframer")?.allowedOperations).toContain("APPLY_TEMPLATE");
    expect(reg.get("motion-overlays")?.allowedOperations).toContain("CLIP_TRANSFORM");

    const reelsMatches = reg.matchSkills("Reframe this horizontal vlog for Instagram Reels 9:16");
    expect(reelsMatches[0].id).toBe("social-reframer");
    expect(reelsMatches.some((s) => s.id === "vlog-pacing")).toBe(true);

    const audioMatches = reg.matchSkills("Duck the music bed because the voice sounds muffled");
    expect(audioMatches[0].id).toBe("audio-mastering");
  });

  it("rejects malformed SKILL.md metadata, duplicate IDs, cycles, and missing skills", () => {
    expect(() => parseSkillMarkdown("# No frontmatter")).toThrow(/frontmatter/i);
    expect(() =>
      parseSkillMarkdown(`---
id: bad-skill
name: Bad
version: v1
description: Missing semver
allowedOperations:
  - CLIP_SPLIT
---`)
    ).toThrow(/semver/i);

    const reg = createSkillRegistry({ loadBuiltins: false });
    const baseSkill = (id: string, deps: string[]) => ({
      id,
      name: id,
      version: "1.0.0",
      description: "test",
      triggers: { intents: [] },
      requirements: { resources: ["deterministic.engine_bus"], capabilities: [], needsVision: false, needsAudioAnalysis: false },
      modelRequirements: { minimumCapabilities: [] },
      inputsSchema: {},
      outputsSchema: {},
      allowedOperations: ["CLIP_SPLIT" as const],
      dependencies: deps,
      executionPolicy: { requiresApproval: false, destructive: false, reversible: true },
      failureConditions: [],
      fallbackBehavior: "abort" as const,
      instructions: "Test",
    });

    reg.register(baseSkill("a", ["b"]));
    expect(() => reg.register(baseSkill("a", []))).toThrow(/Duplicate/i);
    reg.register(baseSkill("b", ["a"]));

    const cycle = reg.resolveDependencies(["a"]);
    expect(cycle.ok).toBe(false);
    expect(cycle.error).toContain("cycle");

    const missing = reg.resolveDependencies(["does-not-exist"]);
    expect(missing.ok).toBe(false);
    expect(missing.error).toContain("Missing");
  });
});

describe("M3: Resource Planner", () => {
  const resReg = createResourceRegistry({ isDesktop: () => false, hasDom: () => true, getSettings: () => ({}) });
  const skillReg = createSkillRegistry();

  it("selects deterministic resources with zero model calls when route is deterministic", async () => {
    const plan = await planResources({
      prompt: "make it teal and orange",
      classification: { route: "deterministic", confidence: 1.0 },
      skills: [skillReg.get("professional-colorist")!],
      clips: [makeClip()],
      registry: resReg,
    });
    expect(plan.modelRequired).toBe(false);
    expect(plan.deterministicSteps).toContain("execute_deterministic_intent");
  });

  it("runs concurrent read-only waveform silence analysis and blocks when waveforms are missing", async () => {
    const speechSkill = skillReg.get("speech-cleanup")!;
    const noWavePlan = await planResources({
      prompt: "clean up speech pauses",
      classification: { route: "model_required", confidence: 0.7 },
      skills: [speechSkill],
      clips: [makeClip({ waveform: undefined })],
      registry: resReg,
    });
    expect(noWavePlan.blockedReason).toContain("waveform");
    expect(noWavePlan.modelRequired).toBe(false);

    const withWavePlan = await planResources({
      prompt: "clean up speech pauses",
      classification: { route: "model_required", confidence: 0.7 },
      skills: [speechSkill],
      clips: [
        makeClip({ id: "c1", duration: 2, waveform: [0.5, 0.01, 0.01, 0.01, 0.5] }),
        makeClip({ id: "c2", duration: 2, waveform: [0.5, 0.4, 0.01, 0.01, 0.5] }),
      ],
      registry: resReg,
    });
    expect(withWavePlan.blockedReason).toBeUndefined();
    expect(withWavePlan.readOnlyAnalyses.filter((a) => a.status === "executed")).toHaveLength(2);
  });
});

describe("M3: Model Router & Bounded Repair", () => {
  it("picks smallest eligible model, enforces verified vision and local-only privacy", () => {
    const smallLocal = {
      tier: "small" as const,
      capabilities: {
        provider: "ollama",
        modelId: "llama3.2:3b",
        isLocal: true,
        available: true,
        contextWindow: 8192,
        structuredJson: "advertised" as const,
        toolCalling: "unverified" as const,
        vision: "unverified" as const,
      },
    };
    const strongCloudVision = {
      tier: "strong" as const,
      capabilities: {
        provider: "openai",
        modelId: "gpt-4o",
        isLocal: false,
        available: true,
        contextWindow: 128000,
        structuredJson: "verified" as const,
        toolCalling: "verified" as const,
        vision: "verified" as const,
      },
    };

    const simple = selectBestModel({
      candidates: [strongCloudVision, smallLocal],
      needsVision: false,
      needsStructuredJson: true,
      minContextChars: 1000,
      localOnly: false,
    });
    // strongCloudVision has verified structuredJson vs smallLocal's advertised
    expect(simple.selected?.capabilities.modelId).toBe("gpt-4o");
    expect(simple.provisional).toBe(true);

    // Local-only blocks cloud and vision-required blocks unverified local vision
    const localOnlyVision = selectBestModel({
      candidates: [strongCloudVision, smallLocal],
      needsVision: true,
      needsStructuredJson: true,
      minContextChars: 1000,
      localOnly: true,
    });
    expect(localOnlyVision.selected).toBeNull();
    expect(localOnlyVision.blockedByPolicy).toBe(true);
  });

  it("allows at most 1 bounded repair attempt and never retries infinitely", async () => {
    let calls = 0;
    const repaired = await executeWithBoundedRepair({
      maxRepairs: 1,
      generate: async (issues) => {
        calls += 1;
        if (!issues) {
          return {
            commands: [{ type: "CLIP_SPLIT", clipId: "bad_id", splitTime: 5 }],
            explanation: "First try",
          };
        }
        return {
          commands: [{ type: "CLIP_SPLIT", clipId: "c1", splitTime: 5 }],
          explanation: "Repaired split",
        };
      },
      validate: (cmds) =>
        cmds[0]?.clipId === "c1"
          ? { valid: true, issues: [] }
          : { valid: false, issues: [{ code: "CLIP_NOT_FOUND", message: "bad_id" }] },
    });

    expect(repaired.success).toBe(true);
    expect(repaired.repaired).toBe(true);
    expect(repaired.attempts).toBe(2);
    expect(calls).toBe(2);

    // Always-invalid output stops after max 2 attempts (1 initial + 1 repair)
    let failCalls = 0;
    const failed = await executeWithBoundedRepair({
      maxRepairs: 1,
      generate: async () => {
        failCalls += 1;
        return { commands: [{ type: "CLIP_SPLIT", clipId: "bad", splitTime: 5 }], explanation: "" };
      },
      validate: () => ({ valid: false, issues: [{ code: "CLIP_NOT_FOUND", message: "bad" }] }),
    });
    expect(failed.success).toBe(false);
    expect(failCalls).toBe(2);
  });
});

describe("M3: Skill Orchestrator", () => {
  const resReg = createResourceRegistry({ isDesktop: () => false, hasDom: () => true, getSettings: () => ({}) });

  it("executes multi-skill dependency chain sequentially, refreshes context, and enforces allowedOperations", async () => {
    const skillReg = createSkillRegistry();
    const ctxBuilder = createContextBuilder();
    const seenVersions: number[] = [];

    const result = await orchestrateSkills({
      prompt: "Create a cinematic cut and color grade",
      skillIds: ["cinematic-editor", "professional-colorist"],
      clips: [makeClip({ id: "c1", start: 0, duration: 10 })],
      currentTime: 4,
      selectedClipId: "c1",
      timelineVersion: 1,
      aspectRatio: "16:9",
      registry: resReg,
      skillRegistry: skillReg,
      contextBuilder: ctxBuilder,
      strictSkillOperations: true,
      modelRunner: async ({ skill, context }) => {
        seenVersions.push(context.timelineVersion);
        if (skill.id === "cinematic-editor") {
          return {
            commands: [{ type: "CLIP_SPLIT", clipId: "c1", splitTime: 4 }],
            explanation: "Split intro at 4s",
          };
        }
        return {
          commands: [{ type: "APPLY_COLOR_GRADE", clipId: "c1", colorGrade: { contrast: 20 } }],
          explanation: "Added contrast",
        };
      },
    });

    expect(result.success).toBe(true);
    expect(result.initialTimelineVersion).toBe(1);
    expect(result.finalTimelineVersion).toBe(3);
    expect(seenVersions).toEqual([1, 2]);
    expect(result.updatedClips).toHaveLength(2);
  });

  it("rejects unauthorized operations for a skill and reports partial failure cleanly", async () => {
    const skillReg = createSkillRegistry();
    const ctxBuilder = createContextBuilder();

    const result = await orchestrateSkills({
      prompt: "Grade and split",
      skillIds: ["cinematic-editor", "professional-colorist"],
      clips: [makeClip({ id: "c1", start: 0, duration: 10 })],
      currentTime: 4,
      selectedClipId: "c1",
      timelineVersion: 1,
      aspectRatio: "16:9",
      registry: resReg,
      skillRegistry: skillReg,
      contextBuilder: ctxBuilder,
      strictSkillOperations: true,
      modelRunner: async ({ skill }) => {
        if (skill.id === "cinematic-editor") {
          return {
            commands: [{ type: "CLIP_MIRROR" as any, clipId: "c1" }], // Not in cinematic-editor allowedOperations!
            explanation: "Unauthorized mirror",
          };
        }
        return { commands: [], explanation: "" };
      },
    });

    expect(result.success).toBe(false);
    expect(result.phases[0].status).toBe("failed");
    expect(result.phases[0].issues?.[0].code).toBe("UNAUTHORIZED_SKILL_OPERATION");
  });

  it("supports AbortSignal cancellation", async () => {
    const controller = new AbortController();
    controller.abort();
    const result = await orchestrateSkills({
      prompt: "Cinematic edit",
      skillIds: ["cinematic-editor"],
      clips: [makeClip({ id: "c1" })],
      currentTime: 1,
      timelineVersion: 1,
      aspectRatio: "16:9",
      registry: resReg,
      skillRegistry: createSkillRegistry(),
      contextBuilder: createContextBuilder(),
      modelRunner: vi.fn(),
      signal: controller.signal,
    });
    expect(result.success).toBe(false);
    expect(result.phases[0].status).toBe("cancelled");
  });
});
