import {
  defaultClipTransform,
  type ClipColorGrade,
  type ClipTransform,
  type SceneNodeConfig,
  type TimelineClip,
} from "../../types/editor";
import { migrateSceneConfig } from "../scene/scene-migrations";
import { defaultElementRegistry, ElementTypeRegistry } from "./element-registry";
import {
  DEFAULT_ELEMENT_TRANSFORM,
  type AudioElement,
  type CompositionElement,
  type CreativeElement,
  type CustomElement,
  type EffectElement,
  type ElementTransform,
  type ImageElement,
  type TextElement,
  type VideoElement,
} from "./element-types";

const KNOWN_CLIP_KEYS = new Set<string>([
  "id",
  "name",
  "start",
  "duration",
  "trackId",
  "color",
  "url",
  "type",
  "offset",
  "filePath",
  "thumbnailUrl",
  "offline",
  "sourceIn",
  "sourceOut",
  "timelineIn",
  "timelineOut",
  "speed",
  "volume",
  "reverse",
  "cornerRadius",
  "linkedClipId",
  "muted",
  "disabled",
  "waveform",
  "transform",
  "colorGrade",
  "textOverlay",
  "stagePresetId",
  "stagePresetName",
  "stageSlots",
  "sceneConfig",
]);

function clipTransformToElementTransform(t?: ClipTransform): ElementTransform {
  if (!t) return { ...DEFAULT_ELEMENT_TRANSFORM };
  return {
    x: t.position?.x ?? 0,
    y: t.position?.y ?? 0,
    scaleX: t.scale?.x ?? 1,
    scaleY: t.scale?.y ?? 1,
    rotation: t.rotation ?? 0,
    anchorX: t.anchor?.x ?? 0.5,
    anchorY: t.anchor?.y ?? 0.5,
  };
}

function elementTransformToClipTransform(
  t: ElementTransform,
  opacity: number,
  rawClipTransform?: ClipTransform,
  mirror?: { horizontal: boolean; vertical: boolean },
  crop?: { top: number; right: number; bottom: number; left: number }
): ClipTransform {
  const base = rawClipTransform ? structuredClone(rawClipTransform) : defaultClipTransform();
  return {
    ...base,
    position: { x: t.x, y: t.y },
    scale: { x: t.scaleX, y: t.scaleY },
    rotation: t.rotation,
    anchor: { x: t.anchorX, y: t.anchorY },
    opacity,
    mirror: mirror ?? base.mirror,
    crop: crop ?? base.crop,
  };
}

function clipColorGradeToElementGrade(
  cg?: ClipColorGrade
): VideoElement["colorGrade"] | undefined {
  if (!cg) return undefined;
  return {
    brightness: cg.offsetLuma ?? 0,
    contrast: cg.contrast ?? 0,
    saturation: cg.saturation ?? 0,
    temperature: cg.temperature ?? 0,
    tint: cg.tint ?? 0,
    exposure: cg.exposure ?? 0,
    highlights: cg.highlights ?? 0,
    shadows: cg.shadows ?? 0,
  };
}

function trackIdToLayer(trackId: string): number {
  const match = trackId.match(/(\d+)$/);
  if (!match) return 0;
  const num = Number.parseInt(match[1], 10);
  return Number.isFinite(num) ? Math.max(0, num - 1) : 0;
}

function extractExtraClipProps(clip: TimelineClip): Record<string, unknown> | undefined {
  const extra: Record<string, unknown> = {};
  let hasExtra = false;
  for (const [k, v] of Object.entries(clip as unknown as Record<string, unknown>)) {
    if (!KNOWN_CLIP_KEYS.has(k) && v !== undefined) {
      extra[k] = structuredClone(v);
      hasExtra = true;
    }
  }
  return hasExtra ? extra : undefined;
}

export function timelineClipToElement(
  clip: TimelineClip,
  registry: ElementTypeRegistry = defaultElementRegistry
): CreativeElement {
  const clipType = clip.type ?? "video";
  const transform = clipTransformToElementTransform(clip.transform);
  const opacity = clip.transform?.opacity ?? 1;
  const layer = trackIdToLayer(clip.trackId);
  const extraClipProps = extractExtraClipProps(clip);

  const common = {
    id: clip.id,
    name: clip.name,
    enabled: !clip.disabled,
    locked: false,
    start: clip.start,
    duration: clip.duration,
    layer,
    parentId: null,
    trackId: clip.trackId,
    transform,
    opacity,
    metadata: {
      legacyClipColor: clip.color,
      hasExplicitType: clip.type !== undefined,
      url: clip.url,
      filePath: clip.filePath,
      thumbnailUrl: clip.thumbnailUrl,
      offline: clip.offline,
      offset: clip.offset,
      sourceIn: clip.sourceIn,
      sourceOut: clip.sourceOut,
      timelineIn: clip.timelineIn,
      timelineOut: clip.timelineOut,
      reverse: clip.reverse,
      cornerRadius: clip.cornerRadius,
      linkedClipId: clip.linkedClipId,
      waveform: clip.waveform ? [...clip.waveform] : undefined,
      hasClipTransform: clip.transform !== undefined,
      rawClipTransform: clip.transform ? structuredClone(clip.transform) : undefined,
      rawColorGrade: clip.colorGrade ? structuredClone(clip.colorGrade) : undefined,
      textOverlay: clip.textOverlay ? structuredClone(clip.textOverlay) : undefined,
      stagePresetId: clip.stagePresetId,
      stagePresetName: clip.stagePresetName,
      stageSlots: clip.stageSlots ? structuredClone(clip.stageSlots) : undefined,
      extraClipProps,
    },
  };

  switch (clipType) {
    case "audio":
      return registry.create<AudioElement>("audio", {
        ...common,
        src: clip.filePath ?? clip.url,
        sourceStart: clip.sourceIn ?? clip.offset ?? 0,
        volume: clip.volume ?? 1,
        muted: clip.muted ?? false,
        playbackRate: clip.speed,
      });

    case "text":
      return registry.create<TextElement>("text", {
        ...common,
        text: clip.textOverlay?.text ?? clip.name,
        fontSize: clip.textOverlay?.fontSize ?? 48,
        color: clip.textOverlay?.color ?? "#ffffff",
      });

    case "image":
      return registry.create<ImageElement>("image", {
        ...common,
        src: clip.filePath ?? clip.url,
      });

    case "adjustment":
    case "effect":
    case "shader":
    case "code":
    case "transition":
      return registry.create<EffectElement>("effect", {
        ...common,
        effectKind: clipType === "adjustment" ? "adjustment" : clipType,
        parameters: (clip.colorGrade as Record<string, number | string | boolean>) ?? {},
      });

    case "stage":
      return registry.create<CompositionElement>("composition", {
        ...common,
        childIds: [],
      });

    case "scene":
      return registry.create<CustomElement>("custom", {
        ...common,
        customKind: "scene",
        schemaVersion: clip.sceneConfig?.schemaVersion ?? 1,
        payload: {
          sceneConfig: clip.sceneConfig ? structuredClone(clip.sceneConfig) : null,
        },
      });

    case "video":
    default:
      if (clipType !== "video") {
        (common.metadata as Record<string, unknown>).extraClipProps = {
          ...(extraClipProps ?? {}),
          preservedType: clipType,
        };
      }
      return registry.create<VideoElement>("video", {
        ...common,
        src: clip.filePath ?? clip.url,
        sourceStart: clip.sourceIn ?? clip.offset ?? 0,
        volume: clip.volume ?? 1,
        muted: clip.muted ?? false,
        playbackRate: clip.speed ?? 1,
        colorGrade: clipColorGradeToElementGrade(clip.colorGrade),
        crop: clip.transform?.crop,
        mirror: clip.transform?.mirror,
      });
  }
}

export function timelineClipsToElements(
  clips: readonly TimelineClip[],
  registry: ElementTypeRegistry = defaultElementRegistry
): CreativeElement[] {
  return clips.map((clip) => timelineClipToElement(clip, registry));
}

function applySharedClipMetadata(
  base: TimelineClip,
  element: CreativeElement,
  meta: Record<string, unknown>
): TimelineClip {
  const out: TimelineClip = { ...base };
  if (meta.url !== undefined) out.url = meta.url as string;
  if (meta.filePath !== undefined) out.filePath = meta.filePath as string;
  if (meta.thumbnailUrl !== undefined) out.thumbnailUrl = meta.thumbnailUrl as string;
  if (meta.offline !== undefined) out.offline = meta.offline as boolean;
  if (meta.offset !== undefined) out.offset = meta.offset as number;
  if (meta.sourceIn !== undefined) out.sourceIn = meta.sourceIn as number;
  if (meta.sourceOut !== undefined) out.sourceOut = meta.sourceOut as number;
  if (meta.timelineIn !== undefined) out.timelineIn = meta.timelineIn as number;
  if (meta.timelineOut !== undefined) out.timelineOut = meta.timelineOut as number;
  if (meta.reverse !== undefined) out.reverse = meta.reverse as boolean;
  if (meta.cornerRadius !== undefined) out.cornerRadius = meta.cornerRadius as number;
  if (meta.linkedClipId !== undefined) out.linkedClipId = meta.linkedClipId as string;
  if (Array.isArray(meta.waveform)) out.waveform = [...(meta.waveform as number[])];
  if (meta.rawColorGrade !== undefined) {
    out.colorGrade = structuredClone(meta.rawColorGrade) as ClipColorGrade;
  }
  if (meta.textOverlay !== undefined) {
    out.textOverlay = structuredClone(meta.textOverlay) as TimelineClip["textOverlay"];
  }
  if (meta.hasClipTransform) {
    out.transform = elementTransformToClipTransform(
      element.transform,
      element.opacity,
      meta.rawClipTransform as ClipTransform | undefined
    );
  }
  if (meta.extraClipProps && typeof meta.extraClipProps === "object") {
    Object.assign(out, structuredClone(meta.extraClipProps));
  }
  if (!element.enabled) {
    out.disabled = true;
  } else if (out.disabled) {
    delete out.disabled;
  }
  return out;
}

export function elementToTimelineClip(element: CreativeElement): TimelineClip | null {
  const meta = (element.metadata ?? {}) as Record<string, unknown>;
  const legacyColor =
    typeof meta.legacyClipColor === "string" ? meta.legacyClipColor : "#3b82f6";
  const trackId = element.trackId ?? `v${element.layer + 1}`;

  if (element.type === "video") {
    const v = element as VideoElement;
    const extra = (meta.extraClipProps ?? {}) as Record<string, unknown>;
    const restoredType =
      typeof extra.preservedType === "string" ? (extra.preservedType as TimelineClip["type"]) : "video";
    const base: TimelineClip = {
      id: v.id,
      name: v.name,
      start: v.start,
      duration: v.duration,
      trackId,
      color: legacyColor,
      type: restoredType,
      url: (meta.url as string | undefined) ?? v.src,
      filePath: (meta.filePath as string | undefined) ?? v.src,
      offset: (meta.offset as number | undefined) ?? v.sourceStart,
      sourceIn: (meta.sourceIn as number | undefined) ?? v.sourceStart,
      volume: v.volume,
      muted: v.muted,
      speed: v.playbackRate,
      transform:
        meta.hasClipTransform || v.opacity !== 1 || v.mirror || v.crop
          ? elementTransformToClipTransform(
              v.transform,
              v.opacity,
              meta.rawClipTransform as ClipTransform | undefined,
              v.mirror,
              v.crop
            )
          : undefined,
    };
    return applySharedClipMetadata(base, element, meta);
  }

  if (element.type === "audio") {
    const a = element as AudioElement;
    const base: TimelineClip = {
      id: a.id,
      name: a.name,
      start: a.start,
      duration: a.duration,
      trackId: element.trackId ?? "a1",
      color: legacyColor,
      type: "audio",
      url: (meta.url as string | undefined) ?? a.src,
      filePath: (meta.filePath as string | undefined) ?? a.src,
      offset: (meta.offset as number | undefined) ?? a.sourceStart,
      sourceIn: (meta.sourceIn as number | undefined) ?? a.sourceStart,
      volume: a.volume,
      muted: a.muted,
      speed: a.playbackRate,
    };
    return applySharedClipMetadata(base, element, meta);
  }

  if (element.type === "text") {
    const t = element as TextElement;
    const rawOverlay = meta.textOverlay as TimelineClip["textOverlay"] | undefined;
    const base: TimelineClip = {
      id: t.id,
      name: t.name,
      start: t.start,
      duration: t.duration,
      trackId,
      color: legacyColor,
      type: "text",
      transform: elementTransformToClipTransform(
        t.transform,
        t.opacity,
        meta.rawClipTransform as ClipTransform | undefined
      ),
      textOverlay: {
        ...(rawOverlay ?? {}),
        text: t.text,
        fontSize: t.fontSize,
        color: t.color,
      },
    };
    return applySharedClipMetadata(base, element, meta);
  }

  if (element.type === "image") {
    const img = element as ImageElement;
    const base: TimelineClip = {
      id: img.id,
      name: img.name,
      start: img.start,
      duration: img.duration,
      trackId,
      color: legacyColor,
      type: "image",
      url: (meta.url as string | undefined) ?? img.src,
      filePath: (meta.filePath as string | undefined) ?? img.src,
      transform: elementTransformToClipTransform(
        img.transform,
        img.opacity,
        meta.rawClipTransform as ClipTransform | undefined
      ),
    };
    return applySharedClipMetadata(base, element, meta);
  }

  if (element.type === "effect") {
    const base: TimelineClip = {
      id: element.id,
      name: element.name,
      start: element.start,
      duration: element.duration,
      trackId,
      color: legacyColor,
      type: "adjustment",
    };
    return applySharedClipMetadata(base, element, meta);
  }

  if (element.type === "composition" && meta.stagePresetId) {
    const base: TimelineClip = {
      id: element.id,
      name: element.name,
      start: element.start,
      duration: element.duration,
      trackId,
      color: legacyColor,
      type: "stage",
      stagePresetId: meta.stagePresetId as string | undefined,
      stagePresetName: meta.stagePresetName as string | undefined,
      stageSlots: meta.stageSlots as TimelineClip["stageSlots"],
    };
    return applySharedClipMetadata(base, element, meta);
  }

  if (element.type === "custom" && (element as CustomElement).customKind === "scene") {
    const customEl = element as CustomElement;
    const rawScene = customEl.payload?.sceneConfig as Record<string, unknown> | undefined;
    const base: TimelineClip = {
      id: element.id,
      name: element.name,
      start: element.start,
      duration: element.duration,
      trackId,
      color: legacyColor,
      type: "scene",
      sceneConfig: rawScene ? migrateSceneConfig(rawScene) : undefined,
    };
    return applySharedClipMetadata(base, element, meta);
  }

  // Non-clip creative elements (shape, group, non-stage composition, custom, unknown)
  // are not forced into TimelineClip.
  return null;
}

export function elementsToTimelineClips(
  elements: readonly CreativeElement[]
): TimelineClip[] {
  const clips: TimelineClip[] = [];
  for (const el of elements) {
    const clip = elementToTimelineClip(el);
    if (clip) clips.push(clip);
  }
  return clips;
}
