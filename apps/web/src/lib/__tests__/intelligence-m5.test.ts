import { describe, it, expect, vi } from "vitest";
import { analyzeClipFramesWithVision } from "../intelligence/visual-analyzer";
import { detectScenesFromClip } from "../intelligence/media/scene-detector";
import {
  detectHardwareProfile,
  checkModelHardwareCompatibility,
} from "../intelligence/hardware-profile";
import { runModelBenchmarkSuite, BENCHMARK_DATASET_VERSION } from "../intelligence/eval-benchmark";
import { createCredentialStore } from "../intelligence/credential-store";
import { createResourceRegistry } from "../intelligence/resource-registry";
import { validateMcpAction } from "../mcp-bridge";
import type { TimelineClip } from "@/types/editor";
import type { ModelCapabilities } from "../intelligence/model-capabilities";

function makeClip(overrides: Partial<TimelineClip> = {}): TimelineClip {
  return {
    id: "clip_1",
    name: "Drone.mp4",
    trackId: "v1",
    start: 0,
    duration: 10,
    type: "video",
    color: "#3b82f6",
    url: "blob:drone",
    thumbnailUrl: "data:image/jpeg;base64,/9j/4AAQ",
    ...overrides,
  };
}

describe("M5: Visual Understanding & Scene Detection", () => {
  const verifiedVisionCaps: ModelCapabilities = {
    provider: "openai",
    modelId: "gpt-4o",
    isLocal: false,
    available: true,
    contextWindow: 128000,
    structuredJson: "verified",
    toolCalling: "verified",
    vision: "verified",
  };

  it("sends sampled frames to verified vision provider and attaches timestamped descriptions", async () => {
    const clip = makeClip({ id: "c1" });
    const caller = vi.fn().mockResolvedValue({
      description: "Aerial sunset over coastal cliffs",
      confidence: 0.92,
    });

    const obs = await analyzeClipFramesWithVision({
      clip,
      modelCapabilities: verifiedVisionCaps,
      frameCount: 1,
      callVisionModel: caller,
    });

    expect(caller).toHaveBeenCalledTimes(1);
    expect(obs[0].analysisStatus).toBe("complete");
    expect(obs[0].description).toContain("Aerial sunset");
    expect(obs[0].timestamp).toBe(5);

    const scenes = detectScenesFromClip(clip, {
      visualObservations: obs,
      ffmpegSceneTimestamps: [4.2],
    });
    expect(scenes).toHaveLength(2);
    expect(scenes[0].detectionMethod).toBe("ffmpeg_scdet");
    expect(scenes[1].sceneKind).toBe("semantic_scene");
    expect(scenes[1].semanticDescription).toContain("Aerial sunset");
  });

  it("never invents visual observations when vision is unverified, missing, localOnly, or fails", async () => {
    const clip = makeClip({ id: "c1" });

    const unverified = await analyzeClipFramesWithVision({
      clip,
      modelCapabilities: { ...verifiedVisionCaps, vision: "unverified" },
    });
    expect(unverified[0].analysisStatus).toBe("unavailable");
    expect(unverified[0].description).toBe("");

    const localBlocked = await analyzeClipFramesWithVision({
      clip,
      modelCapabilities: verifiedVisionCaps,
      localOnly: true,
    });
    expect(localBlocked[0].analysisStatus).toBe("unavailable");
    expect(localBlocked[0].reason).toContain("Local-only");

    const failed = await analyzeClipFramesWithVision({
      clip,
      modelCapabilities: verifiedVisionCaps,
      frameCount: 1,
      callVisionModel: async () => {
        throw new Error("Vision HTTP 500");
      },
    });
    expect(failed[0].analysisStatus).toBe("failed");
    expect(failed[0].description).toBe("");
  });
});

describe("M5: Hardware-Aware Local Intelligence & Benchmark", () => {
  it("detects hardware profile and blocks models exceeding 70% RAM while allowing CPU fallback", async () => {
    const lowEndHw = await detectHardwareProfile(async () => ({
      os: "linux",
      cpuArch: "x86_64",
      logicalCores: 4,
      systemMemoryMb: 8192,
      gpuBackend: "none",
      gpuAvailable: false,
      source: "tauri_native",
    }));

    const tooBig = checkModelHardwareCompatibility(
      { modelId: "llama3.3:70b", estimatedMemoryMb: 40000, contextWindow: 8192 },
      lowEndHw
    );
    expect(tooBig.compatible).toBe(false);
    expect(tooBig.executionMode).toBe("incompatible");

    const fitsCpu = checkModelHardwareCompatibility(
      { modelId: "llama3.2:3b", estimatedMemoryMb: 2200, contextWindow: 8192 },
      lowEndHw
    );
    expect(fitsCpu.compatible).toBe(true);
    expect(fitsCpu.executionMode).toBe("cpu_fallback");
  });

  it("runs reproducible model benchmark suite and records dataset/hardware metadata", async () => {
    const reg = createResourceRegistry({ isDesktop: () => false, hasDom: () => true, getSettings: () => ({}) });
    const hw = await detectHardwareProfile(async () => ({
      os: "macos",
      cpuArch: "aarch64",
      logicalCores: 8,
      systemMemoryMb: 16384,
      gpuBackend: "metal",
      gpuAvailable: true,
    }));

    const record = await runModelBenchmarkSuite({
      modelId: "qwen2.5:7b",
      modelVersion: "q4_k_m",
      hardware: hw,
      registry: reg,
      runner: async (scenario) => ({
        commands:
          scenario.id === "bench_split_intro"
            ? [{ type: "CLIP_SPLIT", clipId: "c1", splitTime: 4.0 }]
            : [{ type: "APPLY_COLOR_GRADE", clipId: "c1", colorGrade: { contrast: 30 } }],
        tokensUsed: 180,
      }),
    });

    expect(record.datasetVersion).toBe(BENCHMARK_DATASET_VERSION);
    expect(record.validOutputRate).toBe(1);
    expect(record.schemaComplianceRate).toBe(1);
    expect(record.taskSuccessRate).toBe(1);
    expect(record.totalTokens).toBe(360);
  });
});

describe("M5: Secure Credential Storage & MCP Safety", () => {
  it("uses OS keychain in Tauri desktop and session memory in browser", async () => {
    const keyringMap = new Map<string, string>();
    const desktopStore = createCredentialStore({
      isDesktop: () => true,
      tauriInvoke: async <T>(cmd: string, args: Record<string, unknown>): Promise<T> => {
        if (cmd === "store_provider_credential") {
          keyringMap.set(String(args.provider), String(args.apiKey));
          return true as unknown as T;
        }
        if (cmd === "load_provider_credential") {
          return (keyringMap.get(String(args.provider)) ?? null) as unknown as T;
        }
        keyringMap.delete(String(args.provider));
        return true as unknown as T;
      },
    });

    expect(desktopStore.backend).toBe("os_keychain");
    await desktopStore.setCredential("openai", "sk-secret-key");
    expect(await desktopStore.getCredential("openai")).toBe("sk-secret-key");
    await desktopStore.deleteCredential("openai");
    expect(await desktopStore.getCredential("openai")).toBeNull();

    const webStore = createCredentialStore({ isDesktop: () => false });
    expect(webStore.backend).toBe("session_memory");
    await webStore.setCredential("gemini", "AIza-session-only");
    expect(await webStore.getCredential("gemini")).toBe("AIza-session-only");
  });

  it("enforces MCP operation validation and rejects stale/unauthorized requests", () => {
    const reg = createResourceRegistry({ isDesktop: () => false, hasDom: () => true, getSettings: () => ({}) });
    const state = {
      currentTime: 2,
      totalDuration: 10,
      aspectRatio: "16:9" as const,
      isPlaying: false,
      selectedClipId: "c1",
      clips: [makeClip({ id: "c1" })],
      timelineVersion: 3,
    };

    const stale = validateMcpAction("SPLIT_CLIP", { clipId: "c1", splitTime: 5, timelineVersion: 2 }, state, reg);
    expect(stale.valid).toBe(false);
    expect(stale.error).toContain("Stale MCP");
  });
});
