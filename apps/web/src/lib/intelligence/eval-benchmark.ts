import type { EngineCommand, TimelineClip } from "@/types/editor";
import type { ResourceRegistry } from "./resource-registry";
import { validateCommands } from "./command-validator";
import type { HardwareProfile } from "./hardware-profile";

export const BENCHMARK_DATASET_VERSION = "loupe-bench-v1.0";

export interface BenchmarkScenario {
  id: string;
  category: "editing_plan" | "schema_compliance" | "visual_description" | "latency";
  prompt: string;
  clips: TimelineClip[];
  expectedMinCommands: number;
}

export interface BenchmarkRunRecord {
  modelId: string;
  modelVersion: string;
  datasetVersion: string;
  hardware: HardwareProfile;
  timestamp: string;
  scenarioCount: number;
  validOutputRate: number;
  schemaComplianceRate: number;
  taskSuccessRate: number;
  avgLatencyMs: number;
  totalTokens: number;
}

export const REPRESENTATIVE_BENCHMARK_DATASET: BenchmarkScenario[] = [
  {
    id: "bench_split_intro",
    category: "schema_compliance",
    prompt: "Split the intro clip at 4.0 seconds",
    clips: [
      {
        id: "c1",
        name: "Intro.mp4",
        trackId: "v1",
        start: 0,
        duration: 10,
        type: "video",
        color: "#3b82f6",
        url: "blob:intro",
      },
    ],
    expectedMinCommands: 1,
  },
  {
    id: "bench_color_grade",
    category: "editing_plan",
    prompt: "Give the clip a high-contrast moody grade",
    clips: [
      {
        id: "c1",
        name: "Scene.mp4",
        trackId: "v1",
        start: 0,
        duration: 8,
        type: "video",
        color: "#3b82f6",
        url: "blob:scene",
      },
    ],
    expectedMinCommands: 1,
  },
];

/**
 * Executes a reproducible benchmark suite over a real model runner callback.
 * Never fabricates benchmark scores.
 */
export async function runModelBenchmarkSuite(args: {
  modelId: string;
  modelVersion: string;
  hardware: HardwareProfile;
  registry: ResourceRegistry;
  dataset?: BenchmarkScenario[];
  runner: (scenario: BenchmarkScenario) => Promise<{
    commands: EngineCommand[];
    tokensUsed?: number;
  }>;
}): Promise<BenchmarkRunRecord> {
  const dataset = args.dataset ?? REPRESENTATIVE_BENCHMARK_DATASET;
  let validCount = 0;
  let schemaCompliantCount = 0;
  let successCount = 0;
  let totalLatencyMs = 0;
  let totalTokens = 0;

  for (const scenario of dataset) {
    const t0 = performance.now();
    try {
      const out = await args.runner(scenario);
      totalLatencyMs += performance.now() - t0;
      totalTokens += out.tokensUsed ?? 0;

      if (Array.isArray(out.commands)) {
        schemaCompliantCount += 1;
        const validation = validateCommands(
          out.commands,
          scenario.clips,
          0,
          scenario.clips[0]?.id,
          args.registry
        );
        if (validation.valid) {
          validCount += 1;
          if (out.commands.length >= scenario.expectedMinCommands) {
            successCount += 1;
          }
        }
      }
    } catch {
      totalLatencyMs += performance.now() - t0;
    }
  }

  const n = Math.max(1, dataset.length);
  return {
    modelId: args.modelId,
    modelVersion: args.modelVersion,
    datasetVersion: BENCHMARK_DATASET_VERSION,
    hardware: args.hardware,
    timestamp: new Date().toISOString(),
    scenarioCount: dataset.length,
    validOutputRate: Number((validCount / n).toFixed(3)),
    schemaComplianceRate: Number((schemaComplianceRateCountOrValid(schemaCompliantCount) / n).toFixed(3)),
    taskSuccessRate: Number((successCount / n).toFixed(3)),
    avgLatencyMs: Number((totalLatencyMs / n).toFixed(2)),
    totalTokens,
  };
}

function schemaComplianceRateCountOrValid(v: number): number {
  return v;
}

export interface AgentV2BenchmarkCase {
  id: string;
  difficulty: "easy" | "medium" | "hard" | "edge";
  prompt: string;
  clips: TimelineClip[];
  expectZeroTools?: boolean;
  expectClarification?: boolean;
  expectMinCommands?: number;
}

const DEFAULT_CLIP: TimelineClip = {
  id: "c_bench_1",
  name: "Interview.mp4",
  trackId: "v1",
  start: 0,
  duration: 24,
  type: "video",
  color: "#3b82f6",
  url: "blob:interview",
  waveform: [0.5, 0.4, 0.0, 0.0, 0.0, 0.6, 0.5, 0.0, 0.0, 0.5],
};

export const AGENT_V2_BENCHMARK_CASES: AgentV2BenchmarkCase[] = [
  { id: "v2_greeting", difficulty: "easy", prompt: "hi", clips: [DEFAULT_CLIP], expectZeroTools: true },
  { id: "v2_question", difficulty: "easy", prompt: "what tools do you have?", clips: [DEFAULT_CLIP], expectZeroTools: true },
  { id: "v2_cut_silence", difficulty: "medium", prompt: "cut the silence", clips: [DEFAULT_CLIP], expectMinCommands: 1 },
  { id: "v2_cinematic", difficulty: "medium", prompt: "make it cinematic", clips: [DEFAULT_CLIP], expectMinCommands: 1 },
  { id: "v2_add_captions", difficulty: "medium", prompt: "add captions", clips: [DEFAULT_CLIP], expectMinCommands: 0 },
  { id: "v2_tiktok_30s", difficulty: "hard", prompt: "make a 30s TikTok from this", clips: [DEFAULT_CLIP], expectMinCommands: 0 },
  { id: "v2_ambiguous", difficulty: "edge", prompt: "make it better", clips: [DEFAULT_CLIP], expectClarification: false },
  { id: "v2_impossible", difficulty: "edge", prompt: "render a 3D Pixar dragon flying over my clip", clips: [DEFAULT_CLIP], expectZeroTools: false },
  { id: "v2_empty_timeline", difficulty: "edge", prompt: "remove silences", clips: [], expectMinCommands: 0 },
  { id: "v2_split_4s", difficulty: "easy", prompt: "split at 4s", clips: [DEFAULT_CLIP], expectMinCommands: 1 },
  { id: "v2_title_hook", difficulty: "medium", prompt: "add a hook title at 0s", clips: [DEFAULT_CLIP], expectMinCommands: 1 },
  { id: "v2_vlog_pacing", difficulty: "medium", prompt: "tighten the vlog pacing", clips: [DEFAULT_CLIP], expectMinCommands: 1 },
  { id: "v2_moody_grade", difficulty: "medium", prompt: "apply a moody grade", clips: [DEFAULT_CLIP], expectMinCommands: 1 },
  { id: "v2_motion_zoom", difficulty: "medium", prompt: "add a dynamic zoom to the clip", clips: [DEFAULT_CLIP], expectMinCommands: 1 },
  { id: "v2_reframe_vertical", difficulty: "easy", prompt: "reframe to 9:16", clips: [DEFAULT_CLIP], expectMinCommands: 0 },
  { id: "v2_master_audio", difficulty: "medium", prompt: "balance the audio levels", clips: [DEFAULT_CLIP], expectMinCommands: 0 },
];

export async function runAgentV2Benchmark(args: {
  cases?: AgentV2BenchmarkCase[];
  runner: (c: AgentV2BenchmarkCase) => Promise<{
    passed: boolean;
    toolCount: number;
    commandCount: number;
    durationMs: number;
  }>;
}): Promise<{
  total: number;
  passed: number;
  passRate: number;
  avgDurationMs: number;
  results: Array<{ id: string; difficulty: string; passed: boolean; toolCount: number; commandCount: number }>;
}> {
  const list = args.cases ?? AGENT_V2_BENCHMARK_CASES;
  const results: Array<{ id: string; difficulty: string; passed: boolean; toolCount: number; commandCount: number }> = [];
  let totalMs = 0;

  for (const item of list) {
    const out = await args.runner(item);
    totalMs += out.durationMs;
    results.push({
      id: item.id,
      difficulty: item.difficulty,
      passed: out.passed,
      toolCount: out.toolCount,
      commandCount: out.commandCount,
    });
  }

  const passed = results.filter((r) => r.passed).length;
  return {
    total: list.length,
    passed,
    passRate: Number((passed / Math.max(1, list.length)).toFixed(3)),
    avgDurationMs: Number((totalMs / Math.max(1, list.length)).toFixed(2)),
    results,
  };
}
