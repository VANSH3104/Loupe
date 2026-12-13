import type { EngineCommand } from "@/types/editor";

export interface SkillDefinition {
  id: string;
  name: string;
  version: string;
  description: string;
  triggers: {
    intents: string[];
    keywords?: string[];
  };
  requirements: {
    resources: string[];
    optionalResources?: string[];
    capabilities: string[];
    needsVision: boolean;
    needsAudioAnalysis: boolean;
  };
  modelRequirements: {
    minimumCapabilities: string[];
    preferredCapabilities?: string[];
  };
  inputsSchema: Record<string, unknown>;
  outputsSchema: Record<string, unknown>;
  allowedOperations: EngineCommand["type"][];
  dependencies: string[];
  executionPolicy: {
    requiresApproval: boolean;
    destructive: boolean;
    reversible: boolean;
  };
  failureConditions: string[];
  fallbackBehavior: "abort" | "deterministic" | "clarify";
  instructions: string;
}
