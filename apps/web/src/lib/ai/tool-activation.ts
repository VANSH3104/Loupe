import type { ModelCapabilities } from "../intelligence/model-capabilities";
import type { AgentToolDefinition } from "../intelligence/agent/types";
import { createAgentToolRegistry } from "../intelligence/agent/tools";
import { createMacroTools } from "../intelligence/agent/macro-tools";

/** Tools with no runner wired in the in-app agent or the MCP bridge. */
const UNWIRED_TOOL_NAMES = new Set<string>(["spawn_agent"]);

/**
 * The single tool catalog shared by the in-app agent (find_tools) and the MCP
 * bridge (TOOL_SEARCH / LIST_AGENT_TOOLS / CALL_AGENT_TOOL).
 */
export function createAgentToolCatalog(): AgentToolDefinition<any>[] {
  return [...createAgentToolRegistry(), ...createMacroTools()].filter(
    (t) => !UNWIRED_TOOL_NAMES.has(t.name)
  );
}

/**
 * Always callable when the model works from a compact list: inspect, the
 * common edits, library lookup, verification, and the control tools.
 * Everything else is reachable through find_tools.
 */
export const CORE_TOOL_NAMES: readonly string[] = [
  "get_timeline",
  "get_clip",
  "inspect_bundle_image",
  "load_skill",
  "search_resources",
  "list_resources",
  "search_stock_media",
  "place_broll",
  "add_scene_node",
  "split",
  "trim",
  "move",
  "delete_range",
  "add_text",
  "update_text",
  "verify_timeline",
  "inspect_frame",
  "ask_user",
  "finish",
];

/**
 * "all": every catalog tool is visible on every step.
 * "core": CORE_TOOL_NAMES plus whatever find_tools has returned so far.
 */
export type ToolExposure = "all" | "core";

/**
 * Local models and endpoints whose tool calling is unverified get the compact
 * list, because 58 tool schemas (~19 KB) crowd their context and their choices.
 */
export function chooseToolExposure(
  capabilities: Pick<ModelCapabilities, "isLocal" | "toolCalling">
): ToolExposure {
  return capabilities.isLocal || capabilities.toolCalling === "unverified" ? "core" : "all";
}

/** First sentence of a tool description, capped, for find_tools results. */
export function oneLineDescription(description: string, max = 140): string {
  const firstSentence = description.split(/(?<=\.)\s/)[0] ?? description;
  return firstSentence.length > max ? `${firstSentence.slice(0, max - 1)}…` : firstSentence;
}

export function searchToolsByQuery<T extends { name: string; description?: string; category?: string }>(
  query: string,
  catalog: readonly T[],
  limit = 10
): T[] {
  const terms = query
    .toLowerCase()
    .split(/[\s,/_-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 1);
  if (terms.length === 0) return catalog.slice(0, limit);

  const scored = catalog
    .map((tool) => {
      const name = tool.name.toLowerCase();
      const hay = `${name} ${tool.category || ""} ${tool.description || ""}`.toLowerCase();
      let score = 0;
      for (const term of terms) {
        if (name.includes(term)) score += 3;
        else if (hay.includes(term)) score += 1;
      }
      return { tool, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);

  return scored.slice(0, limit).map((s) => s.tool);
}
