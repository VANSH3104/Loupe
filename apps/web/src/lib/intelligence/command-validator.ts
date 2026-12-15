import type { EngineCommand, TimelineClip } from "@/types/editor";
import { BUILTIN_TEMPLATES } from "@/lib/template-engine";
import type { ResourceRegistry } from "./resource-registry";
import { defaultAdapterRegistry } from "./adapters/adapter-registry";
import { UPDATE_CLIP_KEYS } from "@/lib/engine-bus";

export interface ValidationIssue {
  code: string;
  message: string;
  field?: string;
  commandIndex?: number;
}

export interface ValidationResult {
  valid: boolean;
  issues: ValidationIssue[];
}

const SUPPORTED_COMMAND_TYPES = new Set<string>([
  "APPLY_COLOR_GRADE",
  "SET_COLOR_GRADE",
  "APPLY_LUT",
  "SET_LUT_INTENSITY",
  "RESET_COLOR_GRADE",
  "SET_COLOR_WHEELS",
  "SET_COLOR_CURVES",
  "CLIP_TRANSFORM",
  "CLIP_MIRROR",
  "CLIP_FUSE",
  "APPLY_PIP",
  "APPLY_KEN_BURNS",
  "CLIP_SPLIT",
  "RIPPLE_DELETE",
  "APPLY_TEMPLATE",
  "MOVE_CLIP",
  "REORDER_CLIPS",
  "APPLY_STAGE_GRID",
  "ADD_TEXT",
  "UPDATE_TEXT",
  "APPLY_CAMERA_MOTION",
  "ADD_CLIP",
  "UPDATE_CLIP",
  "REPLACE_CLIP_MEDIA",
]);

const UPDATE_CLIP_ALLOWED_KEYS = new Set<string>(UPDATE_CLIP_KEYS);

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function checkRange(
  val: unknown,
  min: number,
  max: number,
  field: string,
  commandIndex: number,
  issues: ValidationIssue[]
) {
  if (val === undefined) return;
  if (!isFiniteNum(val) || val < min || val > max) {
    issues.push({
      code: "PARAM_OUT_OF_RANGE",
      message: `${field} must be a finite number between ${min} and ${max} (got ${String(val)})`,
      field,
      commandIndex,
    });
  }
}

export function validateCommands(
  commands: EngineCommand[],
  clips: TimelineClip[],
  currentTime: number,
  selectedClipId: string | null | undefined,
  registry: ResourceRegistry
): ValidationResult {
  const issues: ValidationIssue[] = [];

  if (!Array.isArray(commands) || commands.length === 0) {
    issues.push({
      code: "EMPTY_COMMANDS",
      message: "No commands provided for execution",
    });
    return { valid: false, issues };
  }

  if (!registry.hasCapability("timeline.mutate")) {
    issues.push({
      code: "RESOURCE_UNAVAILABLE",
      message: "Engine Bus timeline mutation capability is unavailable",
      field: "deterministic.engine_bus",
    });
    return { valid: false, issues };
  }

  if (clips.length === 0 && !commands.every((c) => c?.type === "ADD_CLIP")) {
    issues.push({
      code: "EMPTY_TIMELINE",
      message: "Timeline has no clips to operate on",
      field: "clips",
    });
    return { valid: false, issues };
  }

  const resolveTargetClip = (explicitId?: string): TimelineClip | undefined => {
    if (explicitId) {
      return clips.find((c) => c.id === explicitId);
    }
    if (selectedClipId) {
      const sel = clips.find((c) => c.id === selectedClipId);
      if (sel) return sel;
    }
    return (
      clips.find(
        (c) =>
          c.type !== "audio" &&
          c.start <= currentTime &&
          c.start + c.duration >= currentTime
      ) || clips.find((c) => c.type !== "audio") || clips[0]
    );
  };

  commands.forEach((cmd, idx) => {
    if (
      !cmd ||
      typeof cmd.type !== "string" ||
      (!SUPPORTED_COMMAND_TYPES.has(cmd.type) &&
        !defaultAdapterRegistry.supportsOperation(cmd.type))
    ) {
      issues.push({
        code: "UNSUPPORTED_COMMAND",
        message: `Unsupported command type "${String(cmd?.type)}"`,
        field: "type",
        commandIndex: idx,
      });
      return;
    }

    // Explicit clipId must exist if provided
    if (typeof cmd.clipId === "string" && !clips.some((c) => c.id === cmd.clipId)) {
      issues.push({
        code: "CLIP_NOT_FOUND",
        message: `Target clip "${cmd.clipId}" does not exist on timeline`,
        field: "clipId",
        commandIndex: idx,
      });
      return;
    }

    switch (cmd.type) {
      case "APPLY_COLOR_GRADE":
      case "SET_COLOR_GRADE":
      case "SET_COLOR_WHEELS":
      case "SET_COLOR_CURVES": {
        if (!registry.hasCapability("color.grade")) {
          issues.push({
            code: "RESOURCE_UNAVAILABLE",
            message: "Color grading capability is unavailable",
            commandIndex: idx,
          });
        }
        const target = resolveTargetClip(cmd.clipId as string | undefined);
        if (!target) {
          issues.push({
            code: "CLIP_NOT_FOUND",
            message: "No valid visual clip found for color grading",
            commandIndex: idx,
          });
        }
        const cg = (cmd.colorGrade || cmd.payload || {}) as Record<string, unknown>;
        checkRange(cg.exposure, -5, 5, "colorGrade.exposure", idx, issues);
        checkRange(cg.contrast, -100, 100, "colorGrade.contrast", idx, issues);
        checkRange(cg.saturation, -100, 200, "colorGrade.saturation", idx, issues);
        checkRange(cg.temperature, -100, 100, "colorGrade.temperature", idx, issues);
        checkRange(cg.tint, -100, 100, "colorGrade.tint", idx, issues);
        checkRange(cg.highlights, -100, 100, "colorGrade.highlights", idx, issues);
        checkRange(cg.shadows, -100, 100, "colorGrade.shadows", idx, issues);
        checkRange(cg.vibrance, -100, 100, "colorGrade.vibrance", idx, issues);
        checkRange(cg.lutIntensity, 0, 100, "colorGrade.lutIntensity", idx, issues);
        break;
      }

      case "SET_LUT_INTENSITY": {
        const val = cmd.intensity ?? cmd.lutIntensity;
        if (!isFiniteNum(val) || val < 0 || val > 100) {
          issues.push({
            code: "PARAM_OUT_OF_RANGE",
            message: `LUT intensity must be between 0 and 100 (got ${String(val)})`,
            field: "intensity",
            commandIndex: idx,
          });
        }
        break;
      }

      case "CLIP_TRANSFORM": {
        const target = resolveTargetClip(cmd.clipId as string | undefined);
        if (!target) {
          issues.push({
            code: "CLIP_NOT_FOUND",
            message: "No valid clip found for transform",
            commandIndex: idx,
          });
        }
        const tr = (cmd.transform || {}) as Record<string, any>;
        if (tr.scale) {
          checkRange(tr.scale.x, 0.05, 20, "transform.scale.x", idx, issues);
          checkRange(tr.scale.y, 0.05, 20, "transform.scale.y", idx, issues);
        }
        if (tr.position) {
          checkRange(tr.position.x, -500, 500, "transform.position.x", idx, issues);
          checkRange(tr.position.y, -500, 500, "transform.position.y", idx, issues);
        }
        checkRange(tr.rotation, -3600, 3600, "transform.rotation", idx, issues);
        checkRange(tr.opacity, 0, 1, "transform.opacity", idx, issues);
        break;
      }

      case "APPLY_PIP": {
        const target = resolveTargetClip(cmd.clipId as string | undefined);
        if (!target) {
          issues.push({
            code: "CLIP_NOT_FOUND",
            message: "No valid clip found for Picture-in-Picture",
            commandIndex: idx,
          });
        }
        checkRange(cmd.scale, 0.05, 1.0, "scale", idx, issues);
        break;
      }

      case "APPLY_KEN_BURNS": {
        const target = resolveTargetClip(cmd.clipId as string | undefined);
        if (!target) {
          issues.push({
            code: "CLIP_NOT_FOUND",
            message: "No valid clip found for Ken Burns",
            commandIndex: idx,
          });
        }
        checkRange(cmd.startScale, 0.1, 10, "startScale", idx, issues);
        checkRange(cmd.endScale, 0.1, 10, "endScale", idx, issues);
        checkRange(cmd.duration, 0.1, 3600, "duration", idx, issues);
        break;
      }

      case "CLIP_SPLIT": {
        const splitTime = cmd.splitTime ?? currentTime;
        if (!isFiniteNum(splitTime) || splitTime < 0) {
          issues.push({
            code: "INVALID_TIME",
            message: `Invalid splitTime: ${String(splitTime)}`,
            field: "splitTime",
            commandIndex: idx,
          });
          break;
        }
        const target = cmd.clipId
          ? clips.find((c) => c.id === cmd.clipId)
          : clips.find((c) => splitTime > c.start && splitTime < c.start + c.duration);
        if (!target) {
          issues.push({
            code: "CLIP_NOT_FOUND",
            message: `No clip intersects splitTime ${splitTime.toFixed(2)}s`,
            field: "splitTime",
            commandIndex: idx,
          });
          break;
        }
        const part1 = splitTime - target.start;
        const part2 = target.duration - part1;
        if (part1 <= 0.05 || part2 <= 0.05) {
          issues.push({
            code: "SPLIT_TOO_CLOSE_TO_EDGE",
            message: `Split point ${splitTime.toFixed(2)}s is too close to clip edge`,
            field: "splitTime",
            commandIndex: idx,
          });
        }
        break;
      }

      case "RIPPLE_DELETE": {
        const ranges = cmd.ranges as Array<{ start: number; end: number }> | undefined;
        if (!Array.isArray(ranges) || ranges.length === 0) {
          issues.push({
            code: "MISSING_PARAMETER",
            message: "RIPPLE_DELETE requires at least one valid {start, end} range",
            field: "ranges",
            commandIndex: idx,
          });
          break;
        }
        ranges.forEach((r, rIdx) => {
          if (!r || !isFiniteNum(r.start) || !isFiniteNum(r.end) || r.start < 0 || r.end - r.start <= 0.05) {
            issues.push({
              code: "INVALID_TIME_RANGE",
              message: `Invalid ripple delete range at index ${rIdx}: [${r?.start}, ${r?.end}]`,
              field: `ranges[${rIdx}]`,
              commandIndex: idx,
            });
          }
        });
        break;
      }

      case "APPLY_TEMPLATE": {
        if (!registry.hasCapability("template.apply")) {
          issues.push({
            code: "RESOURCE_UNAVAILABLE",
            message: "Template engine capability is unavailable",
            commandIndex: idx,
          });
        }
        const templateId = cmd.templateId as string | undefined;
        if (
          templateId &&
          !BUILTIN_TEMPLATES.some(
            (t) => t.id === templateId || t.name.toLowerCase().includes(templateId.toLowerCase())
          )
        ) {
          issues.push({
            code: "UNKNOWN_TEMPLATE",
            message: `Template "${templateId}" not found`,
            field: "templateId",
            commandIndex: idx,
          });
        }
        break;
      }

      case "MOVE_CLIP": {
        if (typeof cmd.clipId !== "string" || !clips.some((c) => c.id === cmd.clipId)) {
          issues.push({
            code: "CLIP_NOT_FOUND",
            message: `MOVE_CLIP requires a valid clipId (got "${String(cmd.clipId)}")`,
            field: "clipId",
            commandIndex: idx,
          });
        }
        if (!isFiniteNum(cmd.newStart) || cmd.newStart < 0) {
          issues.push({
            code: "PARAM_OUT_OF_RANGE",
            message: `newStart must be a finite number >= 0 (got ${String(cmd.newStart)})`,
            field: "newStart",
            commandIndex: idx,
          });
        }
        if (cmd.duration !== undefined && (!isFiniteNum(cmd.duration) || cmd.duration <= 0)) {
          issues.push({
            code: "PARAM_OUT_OF_RANGE",
            message: `duration must be a finite number > 0 when provided (got ${String(cmd.duration)})`,
            field: "duration",
            commandIndex: idx,
          });
        }
        break;
      }

      case "REORDER_CLIPS": {
        const order = cmd.order as unknown;
        if (!Array.isArray(order) || order.length === 0) {
          issues.push({
            code: "MISSING_PARAMETER",
            message: "REORDER_CLIPS requires a non-empty array of clip IDs in order",
            field: "order",
            commandIndex: idx,
          });
          break;
        }
        order.forEach((id, oIdx) => {
          if (typeof id !== "string" || !clips.some((c) => c.id === id)) {
            issues.push({
              code: "CLIP_NOT_FOUND",
              message: `Clip "${String(id)}" at order[${oIdx}] does not exist on timeline`,
              field: `order[${oIdx}]`,
              commandIndex: idx,
            });
          }
        });
        if (cmd.startOffset !== undefined && (!isFiniteNum(cmd.startOffset) || cmd.startOffset < 0)) {
          issues.push({
            code: "PARAM_OUT_OF_RANGE",
            message: `startOffset must be a finite number >= 0 (got ${String(cmd.startOffset)})`,
            field: "startOffset",
            commandIndex: idx,
          });
        }
        break;
      }

      case "ADD_CLIP": {
        const clip = cmd.clip as unknown;
        if (!isPlainObject(clip)) {
          issues.push({
            code: "MISSING_PARAMETER",
            message: "ADD_CLIP requires a clip object",
            field: "clip",
            commandIndex: idx,
          });
          break;
        }
        for (const key of ["id", "name", "type", "trackId"] as const) {
          if (typeof clip[key] !== "string" || !(clip[key] as string).trim()) {
            issues.push({
              code: "MISSING_PARAMETER",
              message: `ADD_CLIP clip.${key} must be a non-empty string`,
              field: `clip.${key}`,
              commandIndex: idx,
            });
          }
        }
        if (!isFiniteNum(clip.start) || clip.start < 0) {
          issues.push({
            code: "PARAM_OUT_OF_RANGE",
            message: `clip.start must be a finite number >= 0 (got ${String(clip.start)})`,
            field: "clip.start",
            commandIndex: idx,
          });
        }
        if (!isFiniteNum(clip.duration) || clip.duration <= 0) {
          issues.push({
            code: "PARAM_OUT_OF_RANGE",
            message: `clip.duration must be a finite number > 0 (got ${String(clip.duration)})`,
            field: "clip.duration",
            commandIndex: idx,
          });
        }
        if (typeof clip.id === "string" && clips.some((c) => c.id === clip.id)) {
          issues.push({
            code: "DUPLICATE_CLIP_ID",
            message: `Clip id "${clip.id}" already exists on timeline`,
            field: "clip.id",
            commandIndex: idx,
          });
        }
        break;
      }

      case "REPLACE_CLIP_MEDIA": {
        if (typeof cmd.clipId !== "string" || !clips.some((c) => c.id === cmd.clipId)) {
          issues.push({
            code: "CLIP_NOT_FOUND",
            message: `REPLACE_CLIP_MEDIA requires a valid clipId (got "${String(cmd.clipId)}")`,
            field: "clipId",
            commandIndex: idx,
          });
        }
        const nextUrl = typeof cmd.url === "string" ? cmd.url.trim() : "";
        const nextPath = typeof cmd.filePath === "string" ? cmd.filePath.trim() : "";
        if (!nextUrl && !nextPath) {
          issues.push({
            code: "MISSING_PARAMETER",
            message: "REPLACE_CLIP_MEDIA requires url or filePath",
            field: "url",
            commandIndex: idx,
          });
        }
        if (nextPath && (nextPath.includes("..") || nextPath.includes("\0"))) {
          issues.push({
            code: "INVALID_PARAMETER",
            message: `Invalid filePath "${nextPath}"`,
            field: "filePath",
            commandIndex: idx,
          });
        }
        break;
      }

      case "UPDATE_CLIP": {
        if (typeof cmd.clipId !== "string" || !clips.some((c) => c.id === cmd.clipId)) {
          issues.push({
            code: "CLIP_NOT_FOUND",
            message: `UPDATE_CLIP requires a valid clipId (got "${String(cmd.clipId)}")`,
            field: "clipId",
            commandIndex: idx,
          });
        }
        const patch = cmd.patch as unknown;
        if (!isPlainObject(patch) || Object.keys(patch).length === 0) {
          issues.push({
            code: "MISSING_PARAMETER",
            message: "UPDATE_CLIP requires a non-empty patch object",
            field: "patch",
            commandIndex: idx,
          });
          break;
        }
        for (const key of Object.keys(patch)) {
          if (!UPDATE_CLIP_ALLOWED_KEYS.has(key)) {
            issues.push({
              code: "UNSUPPORTED_PARAMETER",
              message: `UPDATE_CLIP cannot change "${key}" (allowed: ${UPDATE_CLIP_KEYS.join(", ")})`,
              field: `patch.${key}`,
              commandIndex: idx,
            });
          }
        }
        const requireNum = (key: string, ok: (n: number) => boolean, rule: string) => {
          const val = patch[key];
          if (val !== undefined && (!isFiniteNum(val) || !ok(val))) {
            issues.push({
              code: "PARAM_OUT_OF_RANGE",
              message: `patch.${key} must be ${rule} (got ${String(val)})`,
              field: `patch.${key}`,
              commandIndex: idx,
            });
          }
        };
        requireNum("speed", (n) => n >= 0.25 && n <= 4, "a number between 0.25 and 4");
        requireNum("duration", (n) => n > 0, "a number > 0");
        requireNum("start", (n) => n >= 0, "a number >= 0");
        requireNum("volume", (n) => n >= 0 && n <= 2, "a number between 0 and 2");
        if (patch.muted !== undefined && typeof patch.muted !== "boolean") {
          issues.push({
            code: "PARAM_OUT_OF_RANGE",
            message: `patch.muted must be a boolean (got ${String(patch.muted)})`,
            field: "patch.muted",
            commandIndex: idx,
          });
        }
        for (const key of ["effectConfig", "textOverlay"] as const) {
          if (patch[key] !== undefined && !isPlainObject(patch[key])) {
            issues.push({
              code: "PARAM_OUT_OF_RANGE",
              message: `patch.${key} must be an object`,
              field: `patch.${key}`,
              commandIndex: idx,
            });
          }
        }
        if (isPlainObject(patch.effectConfig) && patch.effectConfig.params !== undefined && !isPlainObject(patch.effectConfig.params)) {
          issues.push({
            code: "PARAM_OUT_OF_RANGE",
            message: "patch.effectConfig.params must be an object",
            field: "patch.effectConfig.params",
            commandIndex: idx,
          });
        }
        break;
      }

      default: {
        const adapterResult = defaultAdapterRegistry.validateOperation(cmd, {
          clips,
          currentTime,
          selectedClipId: selectedClipId ?? null,
        });
        if (adapterResult && !adapterResult.valid) {
          for (const issue of adapterResult.issues) {
            issues.push({
              ...issue,
              commandIndex: issue.commandIndex ?? idx,
            });
          }
        }
        break;
      }
    }
  });

  return {
    valid: issues.length === 0,
    issues,
  };
}
