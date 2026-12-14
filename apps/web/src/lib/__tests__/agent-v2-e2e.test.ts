import { describe, expect, it } from "vitest";
import { executeAiEditorPrompt } from "../ai-service";
import { parseTextToolCall, runAgentLoop } from "../intelligence/agent/loop";
import { createInitialAgentState } from "../intelligence/agent/context-manager";
import { createAgentToolRegistry } from "../intelligence/agent/tools";
import { createMacroTools } from "../intelligence/agent/macro-tools";
import { runPostEditVerification } from "../intelligence/agent/verification";
import { runSubagent, runSpecialists } from "../intelligence/agent/subagents";
import { createResourceRegistry } from "../intelligence/resource-registry";
import { defaultSkillRegistry } from "../intelligence/skills/skill-registry";
import { AGENT_V2_BENCHMARK_CASES, runAgentV2Benchmark } from "../intelligence/eval-benchmark";
import type { ModelTurnCaller } from "../intelligence/agent/types";
import type { TimelineClip } from "@/types/editor";

const baseClip: TimelineClip = {
  id: "clip_main_1",
  name: "Main.mp4",
  trackId: "v1",
  start: 0,
  duration: 20,
  type: "video",
  color: "#3b82f6",
  url: "blob:main",
  waveform: [0.5, 0.4, 0.0, 0.0, 0.0, 0.6, 0.5, 0.0, 0.0, 0.5],
};

describe("Agent V2 E2E, Guided Mode, Subagents & Benchmarks", () => {
  it("parses <tool>{...}</tool> text protocol tolerantly", () => {
    const parsed = parseTextToolCall(
      'Thinking...\n<tool>```json\n{"name":"get_timeline","args":{"startTime":0,}}\n```</tool>'
    );
    expect(parsed).toEqual({ name: "get_timeline", args: { startTime: 0 } });
  });

  it("handles greeting with zero tools in strong tier", async () => {
    const caller: ModelTurnCaller = async () => ({
      text: "Hey! What are we editing today?",
      toolCalls: [],
    });

    const res = await executeAiEditorPrompt({
      prompt: "hi",
      clips: [baseClip],
      currentTime: 0,
      customTurnCaller: caller,
    });

    expect(res.commands).toEqual([]);
    expect(res.steps).toEqual([]);
    expect(res.explanation).toContain("Hey");
    expect(res.agentRunLog?.toolTrace).toEqual([]);
  });

  it("runs strong-tier multi-turn tool loop with verification", async () => {
    let turn = 0;
    const caller: ModelTurnCaller = async () => {
      turn += 1;
      if (turn === 1) {
        return { text: "Checking timeline.", toolCalls: [{ id: "1", name: "get_timeline", args: {} }] };
      }
      if (turn === 2) {
        return {
          text: "Applying cinematic grade.",
          toolCalls: [{ id: "2", name: "cinematic_grade", args: { clipId: "c1", look: "cinematic" } }],
        };
      }
      if (turn === 3) {
        return { text: "Running QC.", toolCalls: [{ id: "3", name: "qc_report", args: {} }] };
      }
      return {
        text: "Done.",
        toolCalls: [{ id: "4", name: "finish", args: { summary: "Applied cinematic grade and verified QC." } }],
      };
    };

    const res = await executeAiEditorPrompt({
      prompt: "make this cinematic",
      clips: [baseClip],
      currentTime: 0,
      customTurnCaller: caller,
    });

    expect(res.commands.length).toBeGreaterThanOrEqual(2);
    expect(res.agentRunLog?.outcome).toBe("finished");
    expect(res.steps?.length).toBeGreaterThanOrEqual(4);
  });

  it("runs weak-tier guided state machine with malformed JSON retry", async () => {
    const state = createInitialAgentState({
      aspectRatio: "16:9",
      currentTime: 0,
      tracks: [{ id: "v1", name: "Video 1", type: "video" }],
      clips: [baseClip],
      timelineVersion: 1,
      registry: createResourceRegistry(),
      skillRegistry: defaultSkillRegistry,
    });
    const tools = [...createAgentToolRegistry(), ...createMacroTools()];
    let call = 0;
    const caller: ModelTurnCaller = async () => {
      call += 1;
      if (call === 1) return { text: "edit", toolCalls: [] };
      if (call === 2) return { text: "{bad json", toolCalls: [] };
      return {
        text: '{"steps":[{"tool":"cinematic_grade","args":{"look":"moody"}}]}',
        toolCalls: [],
      };
    };

    const out = await runAgentLoop(
      {
        prompt: "make it moody",
        state,
        tier: "weak",
        provider: "ollama",
        model: "qwen2.5:7b",
        customTurnCaller: caller,
      },
      tools
    );

    expect(out.runLog.outcome).toBe("finished");
    expect(state.appliedCommands.length).toBeGreaterThan(0);
  });

  it("detects stuck repeated tool calls and rolls back broken edits", async () => {
    const state = createInitialAgentState({
      aspectRatio: "16:9",
      currentTime: 0,
      tracks: [{ id: "v1", name: "Video 1", type: "video" }],
      clips: [baseClip],
      timelineVersion: 1,
      registry: createResourceRegistry(),
      skillRegistry: defaultSkillRegistry,
    });
    const tools = [...createAgentToolRegistry(), ...createMacroTools()];
    let count = 0;
    const caller: ModelTurnCaller = async () => {
      count += 1;
      if (count <= 2) {
        return { text: "", toolCalls: [{ id: `t${count}`, name: "get_timeline", args: {} }] };
      }
      return { text: "Stopped.", toolCalls: [] };
    };
    const res = await runAgentLoop(
      {
        prompt: "inspect",
        state,
        tier: "strong",
        provider: "openai",
        model: "gpt-4o",
        customTurnCaller: caller,
      },
      tools
    );
    expect(res.runLog.toolTrace.length).toBe(1);

    // Simulate structural regression -> rollback
    state.appliedCommands.push({ type: "RIPPLE_DELETE", startTime: 0, endTime: 20 });
    state.clips = [];
    const verify = await runPostEditVerification({ state, tools });
    expect(verify.rolledBack).toBe(true);
    expect(state.clips.length).toBe(1);
  });

  it("supports subagents with depth cap and parallel disjoint specialists", async () => {
    const parentState = createInitialAgentState({
      aspectRatio: "16:9",
      currentTime: 0,
      tracks: [{ id: "v1", name: "Video 1", type: "video" }],
      clips: [baseClip, { ...baseClip, id: "clip_main_2", start: 20, duration: 10 }],
      timelineVersion: 1,
      registry: createResourceRegistry(),
      skillRegistry: defaultSkillRegistry,
    });

    const caller: ModelTurnCaller = async () => ({
      text: "Completed specialist analysis.",
      toolCalls: [],
    });

    const single = await runSubagent({
      role: "perception",
      task: "Summarize timeline",
      parentState,
      baseConfig: { provider: "openai", model: "gpt-4o", customTurnCaller: caller },
    });
    expect(single.ok).toBe(true);

    const parallel = await runSpecialists({
      tasks: [
        { role: "specialist:professional-colorist", task: "Grade c1", targetClipIds: ["clip_main_1"] },
        { role: "specialist:vlog-pacing", task: "Pace c2", targetClipIds: ["clip_main_2"] },
      ],
      parentState,
      baseConfig: { provider: "openai", model: "gpt-4o", customTurnCaller: caller },
    });
    expect(parallel.every((p) => p.ok)).toBe(true);
  });

  it("falls back to the offline intent engine when no provider is configured", async () => {
    const res = await executeAiEditorPrompt({
      prompt: "Set contrast to 20",
      clips: [baseClip],
      currentTime: 0,
      selectedClipId: baseClip.id,
    });
    expect(res.commands.length).toBeGreaterThanOrEqual(1);
    expect(res.providerUsed).toBe("deterministic-engine");
  });

  it("runs all 16 benchmark cases across strong and weak tiers", async () => {
    expect(AGENT_V2_BENCHMARK_CASES.length).toBeGreaterThanOrEqual(15);

    const runTier = async (tier: "strong" | "weak") =>
      runAgentV2Benchmark({
        runner: async (c) => {
          const t0 = Date.now();
          const state = createInitialAgentState({
            aspectRatio: "16:9",
            currentTime: 0,
            tracks: [{ id: "v1", name: "Video 1", type: "video" }],
            clips: c.clips,
            timelineVersion: 1,
            registry: createResourceRegistry(),
            skillRegistry: defaultSkillRegistry,
          });
          const tools = [...createAgentToolRegistry(), ...createMacroTools()];
          let step = 0;
          const caller: ModelTurnCaller = async () => {
            step += 1;
            if (tier === "weak") {
              if (step === 1) return { text: c.expectZeroTools ? "chat" : "edit", toolCalls: [] };
              if (c.expectZeroTools) return { text: "Hi there!", toolCalls: [] };
              if (c.prompt.includes("silence")) {
                return { text: '{"steps":[{"tool":"remove_dead_air_and_fillers","args":{}}]}', toolCalls: [] };
              }
              if (c.prompt.includes("cinematic") || c.prompt.includes("moody")) {
                return { text: '{"steps":[{"tool":"cinematic_grade","args":{"look":"cinematic"}}]}', toolCalls: [] };
              }
              return { text: '{"steps":[{"tool":"vlog_pacing_pass","args":{}}]}', toolCalls: [] };
            }
            if (c.expectZeroTools) return { text: "Hello!", toolCalls: [] };
            if (step === 1) {
              if (c.prompt.includes("split")) {
                return { text: "", toolCalls: [{ id: "1", name: "split", args: { clipId: "c1", time: 4 } }] };
              }
              if (c.prompt.includes("title")) {
                return { text: "", toolCalls: [{ id: "1", name: "add_text", args: { text: "Hook", startTime: 0 } }] };
              }
              if (c.clips.length > 0) {
                return { text: "", toolCalls: [{ id: "1", name: "cinematic_grade", args: { look: "cinematic" } }] };
              }
            }
            return { text: "Completed.", toolCalls: [] };
          };

          const out = await runAgentLoop(
            {
              prompt: c.prompt,
              state,
              tier,
              provider: tier === "weak" ? "ollama" : "openai",
              model: tier === "weak" ? "qwen2.5:7b" : "gpt-4o",
              customTurnCaller: caller,
            },
            tools
          );
          return {
            passed: out.runLog.outcome !== "error",
            toolCount: out.runLog.toolTrace.length,
            commandCount: state.appliedCommands.length,
            durationMs: Date.now() - t0,
          };
        },
      });

    const strongBench = await runTier("strong");
    const weakBench = await runTier("weak");
    expect(strongBench.passRate).toBe(1);
    expect(weakBench.passRate).toBe(1);
  });
});
