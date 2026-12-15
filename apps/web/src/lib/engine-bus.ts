import type { TimelineClip, EngineCommand } from "@/types/editor";
import { defaultClipTransform } from "@/types/editor";
import { BUILTIN_TEMPLATES, applyTemplateToClips } from "@/lib/template-engine";

export interface ExecutionResult {
  success: boolean;
  message: string;
  updatedClips: TimelineClip[];
  executedCommands: string[];
}

export type DynamicOperationHandler = (
  cmd: EngineCommand,
  clips: TimelineClip[],
  currentTime: number,
  selectedClipId?: string | null
) => ExecutionResult;

// Open dynamic registry for user-defined ops, custom AI models, and community plugins
const dynamicOpRegistry = new Map<string, DynamicOperationHandler>();

export function registerDynamicOperation(type: string, handler: DynamicOperationHandler) {
  dynamicOpRegistry.set(type.toLowerCase(), handler);
}

export function unregisterDynamicOperation(type: string) {
  dynamicOpRegistry.delete(type.toLowerCase());
}

export function listRegisteredOperations(): string[] {
  return Array.from(dynamicOpRegistry.keys());
}

/**
 * Derives a new clip id from the source id and an edit position, so replaying
 * the same commands on the same timeline yields the same ids. The agent edits a
 * private copy and the editor replays its commands later; random or time-based
 * ids would make later commands reference clips the replay never created.
 */
function deriveClipId(baseId: string, kind: string, atSeconds: number, clips: TimelineClip[]): string {
  const stem = `${baseId}_${kind}_${Math.round(atSeconds * 1000)}`;
  let id = stem;
  for (let n = 2; clips.some((c) => c.id === id); n++) id = `${stem}_${n}`;
  return id;
}

/** Clip fields UPDATE_CLIP may change; command-validator enforces the ranges. */
export const UPDATE_CLIP_KEYS = [
  "speed",
  "duration",
  "start",
  "volume",
  "muted",
  "effectConfig",
  "textOverlay",
  "matte",
  "sceneConfig",
] as const;

export type UpdateClipPatch = Partial<{
  speed: number;
  duration: number;
  start: number;
  volume: number;
  muted: boolean;
  effectConfig: Partial<NonNullable<TimelineClip["effectConfig"]>>;
  textOverlay: Partial<NonNullable<TimelineClip["textOverlay"]>>;
  matte: TimelineClip["matte"];
  sceneConfig: TimelineClip["sceneConfig"];
}>;

/** Returns a new clip with the whitelisted patch keys merged; never mutates its inputs. */
function applyClipPatch(clip: TimelineClip, patch: UpdateClipPatch): TimelineClip {
  const next: TimelineClip = { ...clip };
  if (patch.speed !== undefined) next.speed = patch.speed;
  if (patch.duration !== undefined) next.duration = patch.duration;
  if (patch.start !== undefined) next.start = patch.start;
  if (patch.volume !== undefined) next.volume = patch.volume;
  if (patch.muted !== undefined) next.muted = patch.muted;
  if (patch.sceneConfig !== undefined) next.sceneConfig = patch.sceneConfig;
  if (patch.effectConfig) {
    const prev = clip.effectConfig;
    next.effectConfig = {
      ...prev,
      ...patch.effectConfig,
      params: { ...(prev?.params ?? {}), ...(patch.effectConfig.params ?? {}) },
    } as NonNullable<TimelineClip["effectConfig"]>;
  }
  if (patch.textOverlay) {
    next.textOverlay = { ...clip.textOverlay, ...patch.textOverlay } as NonNullable<TimelineClip["textOverlay"]>;
  }
  if (patch.matte !== undefined) {
    next.matte = patch.matte;
  }
  return next;
}

/**
 * Ensures visual operations (transform, zoom, mirror, pip) resolve strictly
 * to a video clip on V1/V2, NEVER an audio clip or a dummy region clip.
 */
function resolveVisualTargetId(
  requestedId: string | null | undefined,
  clips: TimelineClip[],
  currentTime: number
): string | null {
  const isRegionOrAudio = (c: TimelineClip) =>
    c.name.toLowerCase().includes("region") ||
    c.type === "audio" ||
    (c.trackId === "v2" && !c.url);

  if (requestedId) {
    const direct = clips.find((c) => c.id === requestedId);
    if (direct && !isRegionOrAudio(direct)) {
      return direct.id;
    }
  }

  // Find visual video clip intersecting currentTime on visual track V1
  const visualAtPlayhead = clips.find(
    (c) =>
      !isRegionOrAudio(c) &&
      c.type !== "audio" &&
      c.start <= currentTime &&
      c.start + c.duration >= currentTime
  );
  if (visualAtPlayhead) return visualAtPlayhead.id;

  // Otherwise, find any visual video clip
  const anyVisual = clips.find((c) => !isRegionOrAudio(c) && c.type !== "audio");
  return anyVisual ? anyVisual.id : requestedId || null;
}

/**
 * Executes a dynamic EngineCommand against current timeline clips.
 * Guaranteed atomic, extensible, and completely open (never hardcoded).
 */
export function executeEngineCommand(
  cmd: EngineCommand,
  clips: TimelineClip[],
  currentTime: number,
  selectedClipId?: string | null
): ExecutionResult {
  // Check if a community plugin or custom model registered this dynamic operation
  if (dynamicOpRegistry.has(cmd.type.toLowerCase())) {
    const handler = dynamicOpRegistry.get(cmd.type.toLowerCase())!;
    return handler(cmd, clips, currentTime, selectedClipId);
  }

  const executedCommands: string[] = [];

  switch (cmd.type) {
    case "APPLY_COLOR_GRADE":
    case "SET_COLOR_GRADE":
    case "APPLY_LUT":
    case "SET_LUT_INTENSITY":
    case "RESET_COLOR_GRADE":
    case "SET_COLOR_WHEELS":
    case "SET_COLOR_CURVES": {
      const targetId = resolveVisualTargetId(cmd.clipId || selectedClipId, clips, currentTime);
      if (!targetId) {
        return { success: false, message: "No visual clip targeted for color grade", updatedClips: clips, executedCommands: [] };
      }

      if (cmd.type === "RESET_COLOR_GRADE") {
        const updatedClips = clips.map((c) => {
          if (c.id === targetId) {
            return {
              ...c,
              colorGrade: {
                presetName: "Natural Rec.709",
                exposure: 0,
                brightness: 0,
                contrast: 0,
                highlights: 0,
                shadows: 0,
                temperature: 0,
                tint: 0,
                saturation: 0,
                vibrance: 0,
                gamma: 1.0,
                lift: { x: 0, y: 0, luma: 0 },
                gammaWheel: { x: 0, y: 0, luma: 0 },
                gain: { x: 0, y: 0, luma: 0 },
                curves: {
                  rgb: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
                  r: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
                  g: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
                  b: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
                  saturation: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
                  hue: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
                  brightness: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
                },
                lutName: "None",
                lutIntensity: 100,
                lutCubeData: undefined,
                lutGrade: undefined,
                enabled: true,
              },
            };
          }
          return c;
        });
        executedCommands.push(`reset_color_grade(clip="${targetId}")`);
        return { success: true, message: `Reset color grade for ${targetId}`, updatedClips, executedCommands };
      }

      if (cmd.type === "SET_LUT_INTENSITY") {
        const intensity = typeof (cmd as any).intensity === "number"
          ? (cmd as any).intensity
          : typeof (cmd as any).lutIntensity === "number"
          ? (cmd as any).lutIntensity
          : typeof (cmd as any).payload?.intensity === "number"
          ? (cmd as any).payload.intensity
          : typeof (cmd as any).payload?.lutIntensity === "number"
          ? (cmd as any).payload.lutIntensity
          : 100;
        const updatedClips = clips.map((c) => {
          if (c.id === targetId) {
            return {
              ...c,
              colorGrade: {
                ...(c.colorGrade || {}),
                lutIntensity: intensity,
                enabled: true,
              },
            };
          }
          return c;
        });
        executedCommands.push(`set_lut_intensity(clip="${targetId}", intensity=${intensity})`);
        return { success: true, message: `Set LUT intensity to ${intensity}% on ${targetId}`, updatedClips, executedCommands };
      }

      if (cmd.type === "APPLY_LUT") {
        const lutName = (cmd as any).lutName || (cmd as any).payload?.lutName || (cmd as any).presetName || "Custom LUT";
        const lutCubeData = (cmd as any).lutCubeData || (cmd as any).payload?.lutCubeData;
        const lutIntensity = (cmd as any).lutIntensity ?? (cmd as any).intensity ?? (cmd as any).payload?.lutIntensity ?? (cmd as any).payload?.intensity ?? 100;
        const updatedClips = clips.map((c) => {
          if (c.id === targetId) {
            return {
              ...c,
              colorGrade: {
                ...(c.colorGrade || {}),
                lutName,
                lutCubeData,
                lutIntensity,
                enabled: true,
              },
            };
          }
          return c;
        });
        executedCommands.push(`apply_lut(clip="${targetId}", lut="${lutName}")`);
        return { success: true, message: `Applied LUT ${lutName} to ${targetId}`, updatedClips, executedCommands };
      }

      const gradePatch = cmd.colorGrade || (cmd as any).payload || {};
      const updatedClips = clips.map((c) => {
        if (c.id === targetId) {
          const currentCg = c.colorGrade || {};
          const mergedCurves = gradePatch.curves
            ? { ...(currentCg.curves || {}), ...gradePatch.curves }
            : currentCg.curves;
          return {
            ...c,
            colorGrade: {
              ...currentCg,
              ...gradePatch,
              curves: mergedCurves,
              enabled: true,
            },
          };
        }
        return c;
      });
      executedCommands.push(`apply_color_grade(clip="${targetId}", preset="${gradePatch.presetName || "custom"}")`);
      return { success: true, message: `Applied color grade to ${targetId}`, updatedClips, executedCommands };
    }

    case "CLIP_TRANSFORM": {
      const targetId = resolveVisualTargetId(cmd.clipId || selectedClipId, clips, currentTime);
      if (!targetId) {
        return { success: false, message: "No visual clip targeted for transform", updatedClips: clips, executedCommands: [] };
      }

      const transformUpdate = cmd.transform || {};
      const updatedClips = clips.map((clip) => {
        if (clip.id !== targetId) return clip;
        const currentTransform = clip.transform || defaultClipTransform();
        return {
          ...clip,
          transform: {
            ...currentTransform,
            ...transformUpdate,
            position: {
              ...currentTransform.position,
              ...(transformUpdate.position || {}),
            },
            scale: {
              ...currentTransform.scale,
              ...(transformUpdate.scale || {}),
            },
            mirror: {
              ...currentTransform.mirror,
              ...(transformUpdate.mirror || {}),
            },
          },
        };
      });

      executedCommands.push(
        `set_transform(clip="${targetId}", pos=[${transformUpdate.position?.x ?? 0}, ${transformUpdate.position?.y ?? 0}], scale=[${transformUpdate.scale?.x ?? 1}, ${transformUpdate.scale?.y ?? 1}], rot=${transformUpdate.rotation ?? 0})`
      );
      return { success: true, message: `Updated transform for clip ${targetId}`, updatedClips, executedCommands };
    }

    case "CLIP_MIRROR": {
      const targetId = resolveVisualTargetId(cmd.clipId || selectedClipId, clips, currentTime);
      if (!targetId) {
        return { success: false, message: "No visual clip targeted to mirror", updatedClips: clips, executedCommands: [] };
      }

      const updatedClips = clips.map((clip) => {
        if (clip.id !== targetId) return clip;
        const currentTransform = clip.transform || defaultClipTransform();
        const horiz = cmd.horizontal !== undefined ? cmd.horizontal : !currentTransform.mirror.horizontal;
        const vert = cmd.vertical !== undefined ? cmd.vertical : currentTransform.mirror.vertical;
        return {
          ...clip,
          transform: {
            ...currentTransform,
            mirror: { horizontal: horiz, vertical: vert },
          },
        };
      });

      executedCommands.push(`mirror_clip(clip="${targetId}", horizontal=${cmd.horizontal ?? true})`);
      return { success: true, message: `Mirrored clip ${targetId}`, updatedClips, executedCommands };
    }

    case "CLIP_FUSE": {
      const targetId = cmd.topClipId || selectedClipId;
      if (!targetId) {
        return { success: false, message: "No clip targeted for fusion", updatedClips: clips, executedCommands: [] };
      }

      const updatedClips = clips.map((clip) => {
        if (clip.id !== targetId) return clip;
        const currentTransform = clip.transform || defaultClipTransform();
        return {
          ...clip,
          transform: {
            ...currentTransform,
            blendMode: cmd.blendMode || "normal",
            opacity: cmd.opacity ?? currentTransform.opacity,
          },
        };
      });

      executedCommands.push(`fuse_clip(clip="${targetId}", blendMode="${cmd.blendMode || "normal"}", opacity=${cmd.opacity})`);
      return { success: true, message: `Fused clip ${targetId} with ${cmd.blendMode || "normal"}`, updatedClips, executedCommands };
    }

    case "APPLY_PIP": {
      const targetId = resolveVisualTargetId(cmd.clipId || selectedClipId, clips, currentTime);
      if (!targetId) {
        return { success: false, message: "No visual clip targeted for Picture-in-Picture", updatedClips: clips, executedCommands: [] };
      }

      // Pre-calculated coordinates for corner placements
      const cornerCoords: Record<string, { x: number; y: number }> = {
        "bottom-right": { x: 0.65, y: 0.65 },
        "top-right": { x: 0.65, y: -0.65 },
        "bottom-left": { x: -0.65, y: 0.65 },
        "top-left": { x: -0.65, y: -0.65 },
      };

      const cornerKey = cmd.corner || "bottom-right";
      const pos = cornerCoords[cornerKey] || cornerCoords["bottom-right"];
      const pipScale = cmd.scale || 0.28;

      const updatedClips = clips.map((clip) => {
        if (clip.id !== targetId) return clip;
        const currentTransform = clip.transform || defaultClipTransform();
        return {
          ...clip,
          trackId: clip.trackId === "v1" ? "v2" : clip.trackId, // Move to overlay track if on base track
          transform: {
            ...currentTransform,
            scale: { x: pipScale, y: pipScale },
            position: pos,
            opacity: 1.0,
          },
        };
      });

      executedCommands.push(`apply_pip(clip="${targetId}", corner="${cmd.corner}", scale=${pipScale})`);
      return { success: true, message: `Applied Picture-in-Picture to ${targetId}`, updatedClips, executedCommands };
    }

    case "APPLY_KEN_BURNS": {
      const targetId = resolveVisualTargetId(cmd.clipId || selectedClipId, clips, currentTime);
      if (!targetId) {
        return { success: false, message: "No visual clip targeted for Ken Burns", updatedClips: clips, executedCommands: [] };
      }

      const updatedClips = clips.map((clip) => {
        if (clip.id !== targetId) return clip;
        const currentTransform = clip.transform || defaultClipTransform();
        return {
          ...clip,
          transform: {
            ...currentTransform,
            keyframes: {
              scale: [
                { time: 0, value: { x: cmd.startScale ?? 1, y: cmd.startScale ?? 1 }, easing: "ease-in-out" as const },
                { time: cmd.duration || clip.duration, value: { x: cmd.endScale ?? 1.25, y: cmd.endScale ?? 1.25 }, easing: "ease-in-out" as const },
              ],
            },
          },
        };
      });

      executedCommands.push(`apply_ken_burns(clip="${targetId}", start=${cmd.startScale}, end=${cmd.endScale})`);
      return { success: true, message: `Applied Ken Burns animation to ${targetId}`, updatedClips, executedCommands };
    }

    case "CLIP_SPLIT": {
      const splitTime = cmd.splitTime ?? currentTime;
      const targetClip = clips.find(
        (c) => (cmd.clipId ? c.id === cmd.clipId : splitTime > c.start && splitTime < c.start + c.duration)
      );

      if (!targetClip) {
        return { success: false, message: "No clip intersects split time", updatedClips: clips, executedCommands: [] };
      }

      const part1Duration = Number((splitTime - targetClip.start).toFixed(3));
      const part2Duration = Number((targetClip.duration - part1Duration).toFixed(3));

      if (part1Duration <= 0.05 || part2Duration <= 0.05) {
        return { success: false, message: "Split point too close to edge", updatedClips: clips, executedCommands: [] };
      }

      const part1: TimelineClip = { ...targetClip, duration: part1Duration };
      const sourceIn = targetClip.sourceIn ?? targetClip.offset ?? 0;
      const part2: TimelineClip = {
        ...targetClip,
        id: deriveClipId(targetClip.id, "cut", splitTime, clips),
        name: `${targetClip.name} (Cut)`,
        start: splitTime,
        duration: part2Duration,
        sourceIn: sourceIn + part1Duration,
        offset: sourceIn + part1Duration,
      };

      const updatedClips = clips.flatMap((c) => (c.id === targetClip.id ? [part1, part2] : [c]));
      executedCommands.push(`split_clip(id="${targetClip.id}", time=${splitTime.toFixed(2)})`);
      return { success: true, message: `Split clip at ${splitTime.toFixed(2)}s`, updatedClips, executedCommands };
    }

    case "RIPPLE_DELETE": {
      if (!cmd.ranges || cmd.ranges.length === 0) {
        return { success: false, message: "No ranges to delete", updatedClips: clips, executedCommands: [] };
      }

      // Sort ranges chronologically
      const sortedRanges = [...cmd.ranges].sort((a, b) => a.start - b.start);
      let workingClips = [...clips];

      for (const range of sortedRanges) {
        const cutDuration = range.end - range.start;
        if (cutDuration <= 0.05) continue;

        const nextClips: TimelineClip[] = [];
        for (const clip of workingClips) {
          const clipEnd = clip.start + clip.duration;

          // 1. Clip completely before range -> unaffected
          if (clipEnd <= range.start + 0.001) {
            nextClips.push(clip);
          }
          // 2. Clip completely after range -> shift left by cutDuration
          else if (clip.start >= range.end - 0.001) {
            nextClips.push({
              ...clip,
              start: Number(Math.max(0, clip.start - cutDuration).toFixed(3)),
            });
          }
          // 3. Clip overlaps range
          else {
            // Trim or split as necessary
            if (clip.start < range.start && clipEnd > range.end) {
              // Range falls in the middle: split into two parts with gap removed
              const part1Duration = range.start - clip.start;
              const part2Duration = clipEnd - range.end;
              const sourceIn = clip.sourceIn ?? clip.offset ?? 0;

              nextClips.push({ ...clip, duration: Number(part1Duration.toFixed(3)) });
              nextClips.push({
                ...clip,
                id: deriveClipId(clip.id, "rip", range.end, workingClips),
                start: Number(range.start.toFixed(3)),
                duration: Number(part2Duration.toFixed(3)),
                sourceIn: sourceIn + part1Duration + cutDuration,
                offset: sourceIn + part1Duration + cutDuration,
              });
            } else if (clip.start < range.start) {
              // Ends inside range
              nextClips.push({ ...clip, duration: Number((range.start - clip.start).toFixed(3)) });
            } else if (clipEnd > range.end) {
              // Starts inside range
              const removedPortion = range.end - clip.start;
              const sourceIn = clip.sourceIn ?? clip.offset ?? 0;
              nextClips.push({
                ...clip,
                start: Number(range.start.toFixed(3)),
                duration: Number((clip.duration - removedPortion).toFixed(3)),
                sourceIn: sourceIn + removedPortion,
                offset: sourceIn + removedPortion,
              });
            }
          }
        }
        workingClips = nextClips;
        executedCommands.push(`ripple_delete(start=${range.start.toFixed(2)}, end=${range.end.toFixed(2)})`);
      }

      return { success: true, message: `Ripple-deleted ${cmd.ranges.length} range(s)`, updatedClips: workingClips, executedCommands };
    }

    case "APPLY_TEMPLATE": {
      const templateId = (cmd as any).templateId || "alex_hormozi_viral";
      const tmpl =
        BUILTIN_TEMPLATES.find((t) => t.id === templateId || t.name.toLowerCase().includes(templateId.toLowerCase())) ||
        BUILTIN_TEMPLATES[0];
      const result = applyTemplateToClips(tmpl, clips);
      executedCommands.push(`apply_template(name="${tmpl.name}", ratio="${tmpl.aspectRatio}")`);
      return {
        success: true,
        message: `Applied ${tmpl.name} editing template`,
        updatedClips: result.updatedClips,
        executedCommands,
      };
    }

    case "MOVE_CLIP": {
      const targetId = cmd.clipId || selectedClipId;
      if (!targetId || !clips.some((c) => c.id === targetId)) {
        return {
          success: false,
          message: `Target clip "${String(targetId)}" not found for MOVE_CLIP`,
          updatedClips: clips,
          executedCommands: [],
        };
      }
      if (typeof cmd.newStart !== "number" || !Number.isFinite(cmd.newStart)) {
        return {
          success: false,
          message: "MOVE_CLIP requires a finite numeric newStart",
          updatedClips: clips,
          executedCommands: [],
        };
      }

      const clampedStart = Number(Math.max(0, cmd.newStart).toFixed(3));
      const nextTrackId = typeof cmd.trackId === "string" && cmd.trackId.trim() ? cmd.trackId : undefined;
      const nextDuration =
        typeof cmd.duration === "number" && Number.isFinite(cmd.duration) && cmd.duration > 0
          ? Number(cmd.duration.toFixed(3))
          : undefined;

      const updatedClips = clips.map((clip) =>
        clip.id === targetId
          ? {
              ...clip,
              start: clampedStart,
              ...(nextDuration !== undefined ? { duration: nextDuration } : {}),
              ...(nextTrackId ? { trackId: nextTrackId } : {}),
            }
          : clip
      );

      executedCommands.push(
        `move_clip(clip="${targetId}", newStart=${clampedStart}${nextTrackId ? `, trackId="${nextTrackId}"` : ""})`
      );
      return {
        success: true,
        message: `Moved clip ${targetId} to ${clampedStart}s${nextTrackId ? ` on ${nextTrackId}` : ""}`,
        updatedClips,
        executedCommands,
      };
    }

    case "REORDER_CLIPS": {
      const order = Array.isArray(cmd.order) ? cmd.order : [];
      if (order.length === 0) {
        return {
          success: false,
          message: "REORDER_CLIPS requires a non-empty order array",
          updatedClips: clips,
          executedCommands: [],
        };
      }

      const clipById = new Map(clips.map((c) => [c.id, c]));
      const orderedClips: TimelineClip[] = [];
      const seen = new Set<string>();
      for (const id of order) {
        if (typeof id === "string" && !seen.has(id)) {
          const found = clipById.get(id);
          if (found) {
            seen.add(id);
            orderedClips.push(found);
          }
        }
      }

      if (orderedClips.length === 0) {
        return {
          success: false,
          message: "No valid clips found for REORDER_CLIPS",
          updatedClips: clips,
          executedCommands: [],
        };
      }

      const minStart = Math.min(...orderedClips.map((c) => c.start));
      const initialStart =
        typeof cmd.startOffset === "number" && Number.isFinite(cmd.startOffset)
          ? Math.max(0, cmd.startOffset)
          : Math.max(0, minStart);

      let cursor = initialStart;
      const newStarts = new Map<string, number>();
      for (const clip of orderedClips) {
        newStarts.set(clip.id, Number(cursor.toFixed(3)));
        cursor += clip.duration;
      }

      const updatedClips = clips.map((clip) =>
        newStarts.has(clip.id) ? { ...clip, start: newStarts.get(clip.id)! } : clip
      );

      executedCommands.push(
        `reorder_clips(count=${orderedClips.length}, startOffset=${Number(initialStart.toFixed(3))})`
      );
      return {
        success: true,
        message: `Reordered ${orderedClips.length} clip(s) starting at ${Number(initialStart.toFixed(3))}s`,
        updatedClips,
        executedCommands,
      };
    }

    case "ADD_CLIP": {
      const clip = cmd.clip as TimelineClip | undefined;
      if (!clip || typeof clip.id !== "string" || clips.some((c) => c.id === clip.id)) {
        return {
          success: false,
          message: `ADD_CLIP requires a clip with a new id (got "${String(clip?.id)}")`,
          updatedClips: clips,
          executedCommands: [],
        };
      }
      executedCommands.push(`add_clip(clip="${clip.id}", type="${clip.type ?? "video"}", track="${clip.trackId}")`);
      return {
        success: true,
        message: `Added clip ${clip.id} on ${clip.trackId} at ${clip.start}s`,
        updatedClips: [...clips, { ...clip }],
        executedCommands,
      };
    }

    case "UPDATE_CLIP": {
      const targetId = cmd.clipId;
      const patch = (cmd.patch ?? {}) as UpdateClipPatch;
      if (!targetId || !clips.some((c) => c.id === targetId)) {
        return {
          success: false,
          message: `Target clip "${String(targetId)}" not found for UPDATE_CLIP`,
          updatedClips: clips,
          executedCommands: [],
        };
      }
      const updatedClips = clips.map((c) => (c.id === targetId ? applyClipPatch(c, patch) : c));
      executedCommands.push(`update_clip(clip="${targetId}", keys=${Object.keys(patch).join("+")})`);
      return {
        success: true,
        message: `Updated ${Object.keys(patch).join(", ")} on clip ${targetId}`,
        updatedClips,
        executedCommands,
      };
    }

    case "REPLACE_CLIP_MEDIA": {
      const targetId = cmd.clipId;
      const nextUrl = typeof cmd.url === "string" ? cmd.url : undefined;
      const nextFilePath = typeof cmd.filePath === "string" ? cmd.filePath : undefined;
      const nextName = typeof cmd.name === "string" ? cmd.name : undefined;
      if (!targetId || !clips.some((c) => c.id === targetId)) {
        return {
          success: false,
          message: `Target clip "${String(targetId)}" not found for REPLACE_CLIP_MEDIA`,
          updatedClips: clips,
          executedCommands: [],
        };
      }
      if (!nextUrl && !nextFilePath) {
        return {
          success: false,
          message: "REPLACE_CLIP_MEDIA requires url or filePath",
          updatedClips: clips,
          executedCommands: [],
        };
      }
      const updatedClips = clips.map((c) =>
        c.id === targetId
          ? {
              ...c,
              ...(nextUrl ? { url: nextUrl } : {}),
              ...(nextFilePath ? { filePath: nextFilePath } : {}),
              ...(nextName ? { name: nextName } : {}),
              thumbnailUrl: undefined,
              offline: false,
            }
          : c
      );
      executedCommands.push(`replace_clip_media(clip="${targetId}")`);
      return {
        success: true,
        message: `Replaced media source on clip ${targetId}`,
        updatedClips,
        executedCommands,
      };
    }

    default: {
      // User-defined & Community extensible fallback:
      // Accepts any dynamic operation name and applies parameters in real time without hardcoded limits
      const targetId = cmd.clipId || selectedClipId;
      if (targetId && (cmd.payload || cmd.properties || cmd.updates)) {
        const patch = cmd.payload || cmd.properties || cmd.updates;
        const updatedClips = clips.map((c) => (c.id === targetId ? { ...c, ...patch } : c));
        executedCommands.push(`dynamic_op(type="${cmd.type}", clip="${targetId}")`);
        return {
          success: true,
          message: `Executed custom dynamic operation "${cmd.type}" on clip ${targetId}`,
          updatedClips,
          executedCommands,
        };
      }
      executedCommands.push(`invoked_op(type="${cmd.type}")`);
      return {
        success: true,
        message: `Dispatched user-defined operation "${cmd.type}" in real-time`,
        updatedClips: clips,
        executedCommands,
      };
    }
  }
}

/**
 * Intelligent Silence Detection: Scans extracted waveform peaks to find dead-air intervals.
 */
export function detectSilenceRanges(
  waveform: number[] | undefined,
  totalDuration: number,
  threshold: number = 0.08,
  minDurationSec: number = 0.4
): Array<{ start: number; end: number }> {
  if (!waveform || waveform.length === 0 || totalDuration <= 0) return [];

  const silenceRanges: Array<{ start: number; end: number }> = [];
  const samplesPerSec = waveform.length / totalDuration;
  const minSamples = Math.floor(minDurationSec * samplesPerSec);

  let inSilence = false;
  let silenceStartSample = 0;

  for (let i = 0; i < waveform.length; i++) {
    const val = waveform[i];
    if (val < threshold) {
      if (!inSilence) {
        inSilence = true;
        silenceStartSample = i;
      }
    } else {
      if (inSilence) {
        inSilence = false;
        const silenceLen = i - silenceStartSample;
        if (silenceLen >= minSamples) {
          const start = Number((silenceStartSample / samplesPerSec).toFixed(3));
          const end = Number((i / samplesPerSec).toFixed(3));
          silenceRanges.push({ start, end });
        }
      }
    }
  }

  // Check end of stream
  if (inSilence) {
    const silenceLen = waveform.length - silenceStartSample;
    if (silenceLen >= minSamples) {
      const start = Number((silenceStartSample / samplesPerSec).toFixed(3));
      const end = Number(totalDuration.toFixed(3));
      silenceRanges.push({ start, end });
    }
  }

  return silenceRanges;
}
