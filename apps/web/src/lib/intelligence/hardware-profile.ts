import { isDesktopApp, getPlatform } from "@/lib/platform";

export interface HardwareProfile {
  os: string;
  cpuArch: string;
  logicalCores: number;
  systemMemoryMb: number | null;
  gpuBackend: "metal" | "cuda" | "vulkan" | "none" | "unknown";
  gpuAvailable: boolean;
  source: "tauri_native" | "browser_navigator" | "unknown";
}

export interface LocalModelSpec {
  modelId: string;
  estimatedMemoryMb: number | null;
  contextWindow: number | null;
  quantization?: string;
}

export interface HardwareCompatibilityResult {
  compatible: boolean;
  executionMode: "gpu_accelerated" | "cpu_fallback" | "incompatible" | "unknown";
  reason: string;
}

export async function detectHardwareProfile(
  overrideProbe?: () => Promise<Partial<HardwareProfile>>
): Promise<HardwareProfile> {
  if (overrideProbe) {
    const p = await overrideProbe();
    return {
      os: p.os ?? "unknown",
      cpuArch: p.cpuArch ?? "unknown",
      logicalCores: p.logicalCores ?? 1,
      systemMemoryMb: p.systemMemoryMb ?? null,
      gpuBackend: p.gpuBackend ?? "unknown",
      gpuAvailable: Boolean(p.gpuAvailable),
      source: p.source ?? "tauri_native",
    };
  }

  if (isDesktopApp()) {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const res = await invoke<{
        os: string;
        cpuArch: string;
        logicalCores: number;
        systemMemoryMb: number | null;
        gpuBackend: "metal" | "none";
        gpuAvailable: boolean;
      }>("get_hardware_profile");
      return {
        ...res,
        source: "tauri_native",
      };
    } catch {
      // Fall through to browser probe
    }
  }

  if (typeof navigator !== "undefined") {
    const nav = navigator as Navigator & { deviceMemory?: number };
    return {
      os: getPlatform(),
      cpuArch: "wasm",
      logicalCores: nav.hardwareConcurrency || 1,
      systemMemoryMb: typeof nav.deviceMemory === "number" ? nav.deviceMemory * 1024 : null,
      gpuBackend: "unknown",
      gpuAvailable: false,
      source: "browser_navigator",
    };
  }

  return {
    os: "unknown",
    cpuArch: "unknown",
    logicalCores: 1,
    systemMemoryMb: null,
    gpuBackend: "unknown",
    gpuAvailable: false,
    source: "unknown",
  };
}

/**
 * Checks whether a local model fits safely within available system memory
 * (max 70% threshold). Never assumes compatibility from model name alone.
 */
export function checkModelHardwareCompatibility(
  model: LocalModelSpec,
  hardware: HardwareProfile
): HardwareCompatibilityResult {
  if (model.estimatedMemoryMb === null || hardware.systemMemoryMb === null) {
    return {
      compatible: true,
      executionMode: hardware.gpuAvailable ? "gpu_accelerated" : "cpu_fallback",
      reason: "Memory footprint or system RAM unmeasured; compatibility marked provisional.",
    };
  }

  const maxAllowedMb = hardware.systemMemoryMb * 0.7;
  if (model.estimatedMemoryMb > maxAllowedMb) {
    return {
      compatible: false,
      executionMode: "incompatible",
      reason: `Model "${model.modelId}" requires ~${model.estimatedMemoryMb}MB, exceeding 70% of ${hardware.systemMemoryMb}MB system RAM.`,
    };
  }

  if (hardware.gpuAvailable) {
    return {
      compatible: true,
      executionMode: "gpu_accelerated",
      reason: `Compatible with ${hardware.gpuBackend.toUpperCase()} backend (${model.estimatedMemoryMb}MB <= ${Math.round(maxAllowedMb)}MB).`,
    };
  }

  return {
    compatible: true,
    executionMode: "cpu_fallback",
    reason: `No GPU backend detected; compatible via CPU fallback (${hardware.logicalCores} cores).`,
  };
}
