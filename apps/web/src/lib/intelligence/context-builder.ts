import type { EngineCommand } from "@/types/editor";
import type { ProjectContext } from "./project-context";
import type { ModelCapabilities } from "./model-capabilities";
import type { SkillDefinition } from "./skills/skill-types";
import type { ResourcePlan } from "./resource-planner";
import { defaultAdapterRegistry } from "./adapters/adapter-registry";

export interface ContextBuildRequest {
  prompt: string;
  projectContext: ProjectContext;
  requiredOperations?: EngineCommand["type"][];
  modelCapabilities?: ModelCapabilities;
  selectedSkill?: SkillDefinition;
  resourcePlan?: ResourcePlan;
}

export interface BuiltModelContext {
  systemPrompt: string;
  userMessage: string;
  timelineVersion: number;
  cacheKey: string;
  cacheHit: boolean;
  estimatedChars: number;
}

const OPERATION_DOCS: Record<string, string> = {
  APPLY_COLOR_GRADE:
    '"APPLY_COLOR_GRADE": { clipId, colorGrade: { presetName, exposure(-5..5), contrast(-100..100), temperature(-100..100), tint, saturation(-100..200), vibrance, highlights, shadows, lutName, lutIntensity(0..100) } }',
  APPLY_TEMPLATE:
    '"APPLY_TEMPLATE": { templateId: "alex_hormozi_viral" | "cinematic_documentary" | "clean_podcast" }',
  CLIP_TRANSFORM:
    '"CLIP_TRANSFORM": { clipId, transform: { scale: {x,y}, position: {x,y}, rotation, opacity } }',
  CLIP_MIRROR: '"CLIP_MIRROR": { clipId, horizontal: boolean, vertical: boolean }',
  CLIP_SPLIT: '"CLIP_SPLIT": { clipId, splitTime: number }',
  RIPPLE_DELETE: '"RIPPLE_DELETE": { ranges: [{ start: number, end: number }] }',
  APPLY_PIP:
    '"APPLY_PIP": { clipId, corner: "top-right"|"bottom-right"|"top-left"|"bottom-left", scale: 0.28 }',
  APPLY_KEN_BURNS:
    '"APPLY_KEN_BURNS": { clipId, startScale: number, endScale: number, duration: number }',
  CLIP_FUSE: '"CLIP_FUSE": { topClipId, blendMode, opacity }',
  MOVE_CLIP: '"MOVE_CLIP": { clipId, newStart: number, trackId?: string }',
  REORDER_CLIPS: '"REORDER_CLIPS": { order: string[], startOffset?: number }',
};

export interface ContextBuilder {
  build(req: ContextBuildRequest): BuiltModelContext;
  clearCache(): void;
}

export function createContextBuilder(): ContextBuilder {
  const summaryCache = new Map<string, string>();

  return {
    clearCache() {
      summaryCache.clear();
    },

    build(req: ContextBuildRequest): BuiltModelContext {
      const {
        projectContext: pc,
        prompt,
        requiredOperations,
        modelCapabilities,
        selectedSkill,
        resourcePlan,
      } = req;

      const allOperationDocs: Record<string, string> = {
        ...OPERATION_DOCS,
        ...defaultAdapterRegistry.getAllOperationDocs(),
      };

      const opsList =
        requiredOperations && requiredOperations.length > 0
          ? requiredOperations.filter((op) => op in allOperationDocs)
          : Object.keys(allOperationDocs);

      const opsSchemaBlock = opsList.map((op) => `- ${allOperationDocs[op]}`).join("\n");

      const creativeGuidance = defaultAdapterRegistry.getCreativeGuidance(
        requiredOperations && requiredOperations.length > 0 ? opsList : undefined
      );
      const guidanceBlock = creativeGuidance ? `\nCreative Direction & Craft:\n${creativeGuidance}` : "";

      const skillBlock = selectedSkill
        ? `\nActive Skill: ${selectedSkill.name} (${selectedSkill.id}@${selectedSkill.version})\n${selectedSkill.instructions}`
        : "";

      const systemPrompt = `You are a Creative Director & Senior Video Editor inside Loupe.
Think holistically about editorial pacing, hook structure, visual hierarchy, grids/split-screen composition, typography/titles, color cohesion, and camera motion before issuing timeline edits.
Respond ONLY with valid JSON:
{ "thinking": "1-2 sentence creative editorial rationale", "explanation": "1-sentence summary for user", "aspectRatio": "16:9"|"9:16"|"1:1"|null, "commands": [...] }
${guidanceBlock}

Allowed Operations:
${opsSchemaBlock}${skillBlock}`;

      const selectedKey = pc.selectedClipIds.join(",") || "none";
      const skillKey = selectedSkill ? `${selectedSkill.id}@${selectedSkill.version}` : "general";
      const cacheKey = `${pc.projectId}:v${pc.timelineVersion}:sel=${selectedKey}:n=${pc.clips.length}:${skillKey}`;

      let projectSummary = summaryCache.get(cacheKey);
      const cacheHit = projectSummary !== undefined;

      if (!projectSummary) {
        // Respect model context window dynamically if available (approximate 4 chars/token, reserve 40% for system/output)
        const maxSummaryChars = modelCapabilities?.contextWindow
          ? Math.max(800, Math.floor(modelCapabilities.contextWindow * 4 * 0.45))
          : 6000;

        const clipLines = pc.clips.map((c) => {
          const sel = c.isSelected ? " [SELECTED]" : "";
          const fx = c.effects.hasColorGrade
            ? ` [Color:${c.effects.colorPreset || "Custom"}]`
            : "";
          return `- ${c.id} (${c.trackId}, ${c.mediaType}): "${c.name}" ${c.start}s..${c.end}s (${c.duration}s)${fx}${sel}`;
        });

        let joinedClips = clipLines.join("\n") || "No clips in active window";
        if (joinedClips.length > maxSummaryChars) {
          joinedClips =
            joinedClips.slice(0, maxSummaryChars) +
            `\n...(${pc.clips.length} clips in window, ${pc.totalClipCount} total)`;
        }

        const selectedLines =
          pc.selectedClips.length > 0
            ? pc.selectedClips
                .map(
                  (sc) =>
                    `  * ${sc.id} (${sc.type}, track[${sc.trackIndex}]=${sc.trackId}): "${sc.name}" @ ${sc.startTime}s (${sc.duration}s)`
                )
                .join("\n")
            : "";

        projectSummary = [
          `Project: "${pc.projectName}" | v${pc.timelineVersion} | ${pc.aspectRatio} (${pc.resolution ? `${pc.resolution.width}x${pc.resolution.height}` : "unknown"}) | Playhead: ${pc.currentTime}s | Duration: ${pc.totalDuration}s`,
          `Selected (${pc.selectedClips.length}): ${selectedKey}${selectedLines ? `\n${selectedLines}` : ""}`,
          `Clips (${pc.clips.length}/${pc.totalClipCount}):`,
          joinedClips,
        ].join("\n");

        // Keep cache bounded and automatically invalidate older versions
        if (summaryCache.size > 16) {
          summaryCache.clear();
        }
        summaryCache.set(cacheKey, projectSummary);
      }

      const mediaBlock = pc.mediaIntelligence
        ? `\nMedia Intelligence (${pc.mediaIntelligence.analyzedAssetCount} assets):\n- Scenes: ${pc.mediaIntelligence.totalScenes}, Silence Ranges: ${pc.mediaIntelligence.totalSilenceRanges}, Music Beats: ${pc.mediaIntelligence.totalBeats}, Transcription Available: ${pc.mediaIntelligence.transcriptionAvailable}\n${pc.mediaIntelligence.assets
            .map(
              (a) =>
                `  * ${a.assetId} (${a.duration}s): ${a.sceneCount} scene(s), ${a.silenceRanges.length} silence(s), ${a.beatCount} beat(s), audio=${a.audioStatus}`
            )
            .join("\n")}`
        : "";

      const analysisBlock =
        resourcePlan && resourcePlan.readOnlyAnalyses.length > 0
          ? `\nResource Analysis:\n${resourcePlan.readOnlyAnalyses
              .map((a) => `- [${a.status}] ${a.summary}`)
              .join("\n")}`
          : "";

      const attachmentsBlock =
        pc.attachedContexts && pc.attachedContexts.length > 0
          ? `\nAttached Timeline Context (${pc.attachedContexts.length}):\n${pc.attachedContexts
              .map((att) => {
                const clipDetails =
                  att.clips.length > 0
                    ? att.clips
                        .map(
                          (c) =>
                            `    - ${c.id} (${c.type}, track[${c.trackIndex}]=${c.trackId}): "${c.name}" @ ${c.startTime}s (${c.duration}s)`
                        )
                        .join("\n")
                    : "    - (no clips in range)";
                return `- [${att.kind}] ${att.label}: ${att.startTime}s..${att.endTime}s (duration ${att.duration}s)\n${clipDetails}`;
              })
              .join("\n")}`
          : "";

      const userMessage = `${projectSummary}${attachmentsBlock}${mediaBlock}${analysisBlock}\n\nUser Request: "${prompt}"`;

      return {
        systemPrompt,
        userMessage,
        timelineVersion: pc.timelineVersion,
        cacheKey,
        cacheHit,
        estimatedChars: systemPrompt.length + userMessage.length,
      };
    },
  };
}

export const defaultContextBuilder = createContextBuilder();
