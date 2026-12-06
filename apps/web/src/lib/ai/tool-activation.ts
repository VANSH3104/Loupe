export const BOOT_TOOL_NAMES = new Set<string>([
  "ToolSearch",
  "load_skill",
  "inspect_bundle",
  "source_print",
  "verify_timeline",
  "inspect_frame",
  "get_timeline_state",
  "review_timeline",
  "begin_edit_session",
  "review_edit_session",
]);

const READ_ONLY_TERMS = [
  "read only",
  "read-only",
  "do not edit",
  "don't edit",
  "without editing",
  "just inspect",
  "only inspect",
];

const INTENT_TOOL_GROUPS: Array<{ keywords: RegExp; tools: string[] }> = [
  {
    keywords: /\b(color|grade|lut|contrast|exposure|warm|cinematic|saturation)\b/i,
    tools: ["apply_color_grade", "set_clip_transform"],
  },
  {
    keywords: /\b(caption|subtitle|text|title|hook|overlay)\b/i,
    tools: ["add_text_or_caption", "source_apply"],
  },
  {
    keywords: /\b(trim|split|cut|silence|pause|ripple|reorder|pace|pacing|beat)\b/i,
    tools: ["split_clip", "ripple_delete_range", "reorder_clips", "source_apply"],
  },
  {
    keywords: /\b(zoom|pan|tilt|camera|motion|shake|push|pull|reframe|aspect|9:16|16:9)\b/i,
    tools: ["apply_camera_motion", "set_aspect_ratio", "set_clip_transform", "apply_stage_grid"],
  },
  {
    keywords: /\b(shader|glsl|code|tsx|jsx|bundle|timeline\.tsx)\b/i,
    tools: ["source_print", "source_apply", "inspect_bundle"],
  },
  {
    keywords: /\b(export|qc|loudness|lufs|edl|fcpxml)\b/i,
    tools: ["export_nle_timeline", "qc_media_file"],
  },
];

export function isReadOnlyRoutingHint(request: string): boolean {
  const lower = request.toLowerCase();
  return READ_ONLY_TERMS.some((term) => lower.includes(term));
}

export function selectActiveToolNames(
  prompt: string,
  allToolNames: readonly string[],
  activatedFromSearch: readonly string[] = []
): string[] {
  const available = new Set(allToolNames);
  const selected = new Set<string>();

  for (const boot of BOOT_TOOL_NAMES) {
    if (available.has(boot)) selected.add(boot);
  }

  for (const extra of activatedFromSearch) {
    if (available.has(extra)) selected.add(extra);
  }

  if (!isReadOnlyRoutingHint(prompt)) {
    for (const group of INTENT_TOOL_GROUPS) {
      if (group.keywords.test(prompt)) {
        for (const t of group.tools) {
          if (available.has(t)) selected.add(t);
        }
      }
    }
  }

  return Array.from(selected);
}

export function searchToolsByQuery<T extends { name: string; description?: string }>(
  query: string,
  catalog: readonly T[],
  limit = 10
): T[] {
  const terms = query
    .toLowerCase()
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);
  if (terms.length === 0) return catalog.slice(0, limit);

  const scored = catalog
    .map((tool) => {
      const hay = `${tool.name} ${tool.description || ""}`.toLowerCase();
      let score = 0;
      for (const term of terms) {
        if (tool.name.toLowerCase().includes(term)) score += 3;
        else if (hay.includes(term)) score += 1;
      }
      return { tool, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);

  return scored.slice(0, limit).map((s) => s.tool);
}
