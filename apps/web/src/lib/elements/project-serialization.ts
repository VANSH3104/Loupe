import type { AspectRatio, TimelineClip, UploadedMedia } from "../../types/editor";
import { validateHierarchy } from "./composition-hierarchy";
import { defaultElementRegistry, ElementTypeRegistry } from "./element-registry";
import type { CreativeElement } from "./element-types";
import { elementsToTimelineClips, timelineClipsToElements } from "./timeline-adapter";

export const CURRENT_PROJECT_SCHEMA_VERSION = 2;

export interface LegacyProjectLike {
  id: string;
  name: string;
  aspectRatio: AspectRatio;
  clips: TimelineClip[];
  uploadedMedia: UploadedMedia[];
  duration: number;
  updatedAt: string;
  createdAt: string;
  location: string;
  schemaVersion?: number;
  elements?: CreativeElement[] | Array<Record<string, unknown>>;
}

export interface SerializedProjectV2 {
  schemaVersion: 2;
  id: string;
  name: string;
  aspectRatio: AspectRatio;
  elements: CreativeElement[];
  clips: TimelineClip[];
  uploadedMedia: UploadedMedia[];
  duration: number;
  updatedAt: string;
  createdAt: string;
  location: string;
}

export interface DeserializedProjectResult {
  project: SerializedProjectV2;
  migratedFromVersion: number | null;
  warnings: string[];
  errors: string[];
}

export function serializeProject(
  project: LegacyProjectLike,
  elements?: readonly CreativeElement[],
  registry: ElementTypeRegistry = defaultElementRegistry
): SerializedProjectV2 {
  const resolvedElements = elements
    ? elements.map((el) => registry.deserialize(registry.serialize(el)))
    : timelineClipsToElements(project.clips ?? []);

  const resolvedClips =
    project.clips && project.clips.length > 0
      ? project.clips
      : elementsToTimelineClips(resolvedElements);

  return {
    schemaVersion: CURRENT_PROJECT_SCHEMA_VERSION,
    id: project.id,
    name: project.name,
    aspectRatio: project.aspectRatio,
    elements: resolvedElements,
    clips: resolvedClips,
    uploadedMedia: project.uploadedMedia ?? [],
    duration: project.duration,
    updatedAt: project.updatedAt,
    createdAt: project.createdAt,
    location: project.location,
  };
}

export function deserializeProject(
  raw: unknown,
  registry: ElementTypeRegistry = defaultElementRegistry
): DeserializedProjectResult {
  if (!raw || typeof raw !== "object") {
    throw new Error("Invalid project payload: expected an object.");
  }

  const record = raw as Record<string, unknown>;
  const warnings: string[] = [];
  const errors: string[] = [];

  const rawVersion =
    typeof record.schemaVersion === "number" ? record.schemaVersion : 1;
  const migratedFromVersion = rawVersion < CURRENT_PROJECT_SCHEMA_VERSION ? rawVersion : null;

  const rawClips = Array.isArray(record.clips) ? (record.clips as TimelineClip[]) : [];
  const rawElements = Array.isArray(record.elements)
    ? (record.elements as Array<Record<string, unknown>>)
    : null;

  let elements: CreativeElement[];
  if (rawElements !== null) {
    elements = [];
    for (let idx = 0; idx < rawElements.length; idx += 1) {
      const item = rawElements[idx];
      if (!item || typeof item !== "object" || Array.isArray(item)) {
        errors.push(`Corrupted element entry at index ${idx}: expected an object.`);
        continue;
      }
      const el = registry.deserialize(item);
      if (!registry.has(el.type)) {
        warnings.push(
          `Unknown element type "${el.type}" (id: "${el.id}") preserved in project.`
        );
      }
      const validation = registry.validate(el);
      for (const issue of validation.issues) {
        if (issue.severity === "error") {
          errors.push(`[${issue.elementId}] ${issue.field}: ${issue.message}`);
        } else {
          warnings.push(`[${issue.elementId}] ${issue.field}: ${issue.message}`);
        }
      }
      elements.push(el);
    }
  } else {
    elements = timelineClipsToElements(rawClips);
    if (rawClips.length > 0) {
      warnings.push(
        `Migrated ${rawClips.length} legacy v${rawVersion} clip(s) to schemaVersion ${CURRENT_PROJECT_SCHEMA_VERSION}.`
      );
    }
  }

  const hierarchyIssues = validateHierarchy(elements, registry);
  for (const issue of hierarchyIssues) {
    if (issue.severity === "error") {
      errors.push(`[${issue.elementId}] ${issue.field}: ${issue.message}`);
    } else {
      warnings.push(`[${issue.elementId}] ${issue.field}: ${issue.message}`);
    }
  }

  const clips =
    rawClips.length > 0 ? rawClips : elementsToTimelineClips(elements);

  const project: SerializedProjectV2 = {
    // Keep fields this function does not normalise (captions, transcript, comments, revision):
    // the editor reloads from this result, so anything dropped here is lost on the next save.
    ...(record as Partial<SerializedProjectV2>),
    schemaVersion: CURRENT_PROJECT_SCHEMA_VERSION,
    id: typeof record.id === "string" ? record.id : `project-${Date.now()}`,
    name: typeof record.name === "string" ? record.name : "Untitled Project",
    aspectRatio: (typeof record.aspectRatio === "string"
      ? record.aspectRatio
      : "16:9") as AspectRatio,
    elements,
    clips,
    uploadedMedia: Array.isArray(record.uploadedMedia)
      ? (record.uploadedMedia as UploadedMedia[])
      : [],
    duration: typeof record.duration === "number" ? record.duration : 0,
    updatedAt:
      typeof record.updatedAt === "string"
        ? record.updatedAt
        : new Date().toISOString(),
    createdAt:
      typeof record.createdAt === "string"
        ? record.createdAt
        : new Date().toISOString(),
    location: typeof record.location === "string" ? record.location : "Local",
  };

  return {
    project,
    migratedFromVersion,
    warnings,
    errors,
  };
}
