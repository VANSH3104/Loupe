import type { EngineCommand, TimelineClip } from "@/types/editor";
import type { ResourceRegistry } from "./resource-registry";
import { validateCommands } from "./command-validator";
import type { HardwareProfile } from "./hardware-profile";

export const BENCHMARK_DATASET_VERSION = "filmcraft-bench-v1.0";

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
    schemaComplianceRate: Number((schemaCompliantCount / n).toFixed(3)),
    taskSuccessRate: Number((successCount / n).toFixed(3)),
    avgLatencyMs: Number((totalLatencyMs / n).toFixed(2)),
    totalTokens,
  };
}
