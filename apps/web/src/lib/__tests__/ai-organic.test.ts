import { describe, expect, it } from "vitest";
import { executeAiEditorPrompt } from "../ai-service";
import { classifyTask } from "../intelligence/task-classifier";
import { planResources } from "../intelligence/resource-planner";
import { defaultResourceRegistry } from "../intelligence/resource-registry";
import { defaultSkillRegistry } from "../intelligence/skills/skill-registry";
import type { TimelineClip } from "@/types/editor";

const sampleClip: TimelineClip = {
  id: "v1_clip",
  name: "Target 2026-03-17",
  type: "video",
  trackId: "v1",
  start: 0,
  duration: 32.8,
  color: "bg-indigo-900",
  url: "blob:http://localhost:5173/fake-clip",
};

describe("organic AI editor routing", () => {
  it("does not emit fake steps or hardcoded replies when no LLM is configured", async () => {
    const res = await executeAiEditorPrompt({
      prompt: "hi",
      clips: [sampleClip],
      currentTime: 0,
    });

    expect(res.commands).toEqual([]);
    expect(res.steps?.some((s) => /mcp|read timeline/i.test(s.label))).toBe(false);
    expect(res.providerUsed).toBe("local-engine");
  });

  it("does not block compound enhancement prompts when waveform is absent", async () => {
    const prompt =
      "Enhance this video by tightening the pacing, trimming silences, and removing filler words. Add dynamic auto-generated captions with modern styling, along with engaging motion graphics, text overlays, and visual effects.";

    const classification = classifyTask(
      prompt,
      [sampleClip],
      0,
      sampleClip.id,
      defaultResourceRegistry
    );
    expect(classification.route).toBe("model_required");

    const skills = defaultSkillRegistry.matchSkills(prompt);
    const plan = await planResources({
      prompt,
      classification,
      skills,
      clips: [sampleClip],
      registry: defaultResourceRegistry,
    });

    expect(plan.blockedReason).toBeUndefined();
    expect(plan.modelRequired).toBe(true);
  });
});
