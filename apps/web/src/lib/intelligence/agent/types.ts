import type { AspectRatio, EngineCommand, TimelineClip, TimelineTrack, AgentStep } from "@/types/editor";
import type { ResourceRegistry } from "../resource-registry";
import type { SkillRegistry } from "../skills/skill-registry";
import type { ModelCapabilities } from "../model-capabilities";
import type { ModelTier } from "../model-router";
import type { CaptionCue, TranscriptWord } from "@/lib/captions-engine";

export type AgentTier = "strong" | "medium" | "weak";

export interface AgentToolImage {
  dataUrl: string;
  mimeType: "image/jpeg" | "image/png";
  label?: string;
}

export interface AgentToolResult {
  ok: boolean;
  text: string;
  data?: Record<string, unknown>;
  images?: AgentToolImage[];
  mutated?: boolean;
  commandsApplied?: EngineCommand[];
}

export interface AgentContextState {
  projectId?: string;
  projectName?: string;
  aspectRatio: AspectRatio;
  currentTime: number;
  selectedClipId?: string | null;
  selectedClipIds?: string[];
  tracks: TimelineTrack[];
  clips: TimelineClip[];
  initialClips: TimelineClip[];
  timelineVersion: number;
  registry: ResourceRegistry;
  skillRegistry: SkillRegistry;
  /** Short ID map: shortId ("c1") <-> real clip ID */
  idToShort: Map<string, string>;
  shortToId: Map<string, string>;
  /**
   * Editor caption track state. Caption tools write these instead of touching
   * the editor, and the run output carries them back when they changed.
   */
  captionCues?: CaptionCue[];
  captionStyleId?: string;
  /** Per-run transcript cache keyed by clip ID (timeline-absolute word times). */
  transcripts?: Map<string, TranscriptWord[]>;
  /** Accumulated commands committed via timeline-transaction during this run */
  appliedCommands: EngineCommand[];
  /** Pending user question if ask_user was invoked */
  pendingQuestion?: {
    question: string;
    options?: Array<{ id: string; label: string; value: string }>;
  };
  /** Final summary if finish() was called */
  finishedSummary?: string;
  /** Active plan steps tracked via plan / update_plan */
  planSteps: Array<{ id: string; title: string; status: "pending" | "in_progress" | "done" | "failed" }>;
  /** Subagent spawn counter (capped at 6 per request) */
  subagentsSpawned: number;
  /** Current subagent depth (0 = root, 1 = subagent) */
  depth: number;
  /** Optional model capabilities for the current run */
  modelCapabilities?: ModelCapabilities;
  /** Optional runtime callback for capturing preview frames */
  captureFrame?: (time?: number) => Promise<{ dataUrl?: string }>;
  /** Optional callback to run a subagent */
  spawnSubagent?: (args: {
    role: string;
    task: string;
    context?: string;
  }) => Promise<{ ok: boolean; report: string }>;
}

export interface AgentToolDefinition<TArgs = Record<string, unknown>> {
  name: string;
  description: string;
  category: "read" | "see" | "hear" | "detect" | "edit" | "macro" | "knowledge" | "check" | "control" | "media";
  /** JSON Schema for native tool calling */
  jsonSchema: {
    type: "object";
    properties: Record<string, unknown>;
    required?: string[];
  };
  /** Validate and parse raw arguments */
  parseArgs: (raw: unknown) => { ok: true; data: TArgs } | { ok: false; error: string };
  execute: (args: TArgs, state: AgentContextState) => Promise<AgentToolResult>;
}

export interface ToolTraceEntry {
  stepIndex: number;
  toolName: string;
  args: Record<string, unknown>;
  ok: boolean;
  summary: string;
  durationMs: number;
  imageCount?: number;
}

export interface AgentRunLog {
  runId: string;
  timestamp: string;
  prompt: string;
  provider: string;
  model: string;
  tier: AgentTier;
  toolTrace: ToolTraceEntry[];
  totalDurationMs: number;
  estimatedTokens: number;
  outcome: "finished" | "clarification" | "limit_hit" | "error" | "fallback";
  error?: string;
}

export interface AgentLoopConfig {
  prompt: string;
  state: AgentContextState;
  tier: AgentTier;
  provider: string;
  model: string;
  apiKey?: string;
  ollamaEndpoint?: string;
  customEndpoint?: string;
  maxSteps?: number;
  maxWallMs?: number;
  maxTokens?: number;
  maxImagesPerTurn?: number;
  images?: AgentToolImage[];
  signal?: AbortSignal;
  onStep?: (step: AgentStep) => void;
  /** Optional custom model turn caller for testing or multi-tier escalation */
  customTurnCaller?: ModelTurnCaller;
}

export interface ModelMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  images?: AgentToolImage[];
  toolCallId?: string;
  toolName?: string;
  toolCalls?: Array<{ id: string; name: string; args: Record<string, unknown> }>;
}

export interface ModelTurnResponse {
  text: string;
  toolCalls: Array<{ id: string; name: string; args: Record<string, unknown> }>;
  estimatedTokens?: number;
}

export type ModelTurnCaller = (args: {
  messages: ModelMessage[];
  tools: AgentToolDefinition[];
  tier: AgentTier;
  signal?: AbortSignal;
}) => Promise<ModelTurnResponse>;

export function resolveAgentTier(
  capabilities: ModelCapabilities,
  explicitTier?: ModelTier
): AgentTier {
  if (explicitTier === "strong") return "strong";
  if (explicitTier === "medium") return "medium";
  if (explicitTier === "small") return "weak";
  if (capabilities.isLocal) return "weak";
  if (capabilities.toolCalling === "unverified" && capabilities.structuredJson === "unverified") {
    return "weak";
  }
  if (
    capabilities.toolCalling !== "unverified" &&
    capabilities.structuredJson !== "unverified" &&
    (capabilities.contextWindow === null || capabilities.contextWindow >= 100000)
  ) {
    return "strong";
  }
  return "medium";
}
