import {
  DEFAULT_ELEMENT_TRANSFORM,
  type AudioElement,
  type BaseCreativeElement,
  type CompositionElement,
  type CreativeElement,
  type CustomElement,
  type EffectElement,
  type ElementCapabilities,
  type ElementHandler,
  type ElementLifecycleEvent,
  type ElementValidationIssue,
  type ElementValidationResult,
  type GroupElement,
  type ImageElement,
  type ShapeElement,
  type TextElement,
  type UnknownCreativeElement,
  type VideoElement,
} from "./element-types";

function cloneTransform(t?: Partial<BaseCreativeElement["transform"]>) {
  return {
    ...DEFAULT_ELEMENT_TRANSFORM,
    ...(t ?? {}),
  };
}

function baseDefaults<TType extends string>(
  type: TType,
  overrides: Partial<BaseCreativeElement<TType>> & { id: string }
): BaseCreativeElement<TType> {
  return {
    id: overrides.id,
    type,
    name: overrides.name ?? `${type}-${overrides.id}`,
    enabled: overrides.enabled ?? true,
    locked: overrides.locked ?? false,
    start: overrides.start ?? 0,
    duration: overrides.duration ?? 5,
    layer: overrides.layer ?? 0,
    parentId: overrides.parentId ?? null,
    trackId: overrides.trackId,
    transform: cloneTransform(overrides.transform),
    opacity: overrides.opacity ?? 1,
    effects: overrides.effects ? structuredClone(overrides.effects) : [],
    animation: overrides.animation ? structuredClone(overrides.animation) : {},
    metadata: overrides.metadata ? structuredClone(overrides.metadata) : undefined,
  };
}

export function validateBaseElement(element: CreativeElement): ElementValidationIssue[] {
  const issues: ElementValidationIssue[] = [];
  if (!element.id || typeof element.id !== "string") {
    issues.push({
      elementId: String(element.id ?? ""),
      field: "id",
      severity: "error",
      message: "Element id must be a non-empty string.",
    });
  }
  if (!element.name || typeof element.name !== "string") {
    issues.push({
      elementId: element.id,
      field: "name",
      severity: "error",
      message: "Element name must be a non-empty string.",
    });
  }
  if (!Number.isFinite(element.start) || element.start < 0) {
    issues.push({
      elementId: element.id,
      field: "start",
      severity: "error",
      message: "Element start must be a finite number >= 0.",
    });
  }
  if (!Number.isFinite(element.duration) || element.duration <= 0) {
    issues.push({
      elementId: element.id,
      field: "duration",
      severity: "error",
      message: "Element duration must be a finite number > 0.",
    });
  }
  if (!Number.isFinite(element.opacity) || element.opacity < 0 || element.opacity > 1) {
    issues.push({
      elementId: element.id,
      field: "opacity",
      severity: "error",
      message: "Element opacity must be between 0 and 1.",
    });
  }
  if (!Number.isFinite(element.layer)) {
    issues.push({
      elementId: element.id,
      field: "layer",
      severity: "error",
      message: "Element layer must be a finite number.",
    });
  }
  const { x, y, scaleX, scaleY, rotation } = element.transform;
  if (![x, y, scaleX, scaleY, rotation].every(Number.isFinite)) {
    issues.push({
      elementId: element.id,
      field: "transform",
      severity: "error",
      message: "Element transform values must be finite numbers.",
    });
  }
  return issues;
}

function defaultDuplicate<T extends CreativeElement>(
  element: T,
  newId: string,
  timeOffset = 0
): T {
  const cloned = structuredClone(element);
  cloned.id = newId;
  cloned.name = `${element.name} Copy`;
  cloned.start = Math.max(0, element.start + timeOffset);
  return cloned;
}

const videoHandler: ElementHandler<VideoElement> = {
  type: "video",
  capabilities: {
    canHaveChildren: false,
    hasVisualOutput: true,
    hasAudioOutput: true,
    supportsTrim: true,
    supportsTransform: true,
    supportsOpacity: true,
    supportsEffects: true,
    supportsAnimation: true,
    previewSupported: true,
    exportSupported: true,
  },
  createDefault(overrides) {
    return {
      ...baseDefaults("video", overrides),
      mediaId: overrides.mediaId,
      src: overrides.src,
      sourceStart: overrides.sourceStart ?? 0,
      sourceDuration: overrides.sourceDuration,
      volume: overrides.volume ?? 1,
      muted: overrides.muted ?? false,
      playbackRate: overrides.playbackRate ?? 1,
      colorGrade: overrides.colorGrade,
      crop: overrides.crop,
      mirror: overrides.mirror,
      fadeIn: overrides.fadeIn,
      fadeOut: overrides.fadeOut,
    };
  },
  validate(element) {
    const issues = validateBaseElement(element);
    if (!Number.isFinite(element.sourceStart) || element.sourceStart < 0) {
      issues.push({
        elementId: element.id,
        field: "sourceStart",
        severity: "error",
        message: "Video sourceStart must be >= 0.",
      });
    }
    if (!Number.isFinite(element.playbackRate) || element.playbackRate <= 0) {
      issues.push({
        elementId: element.id,
        field: "playbackRate",
        severity: "error",
        message: "Video playbackRate must be > 0.",
      });
    }
    return issues;
  },
  duplicate: defaultDuplicate,
  serialize: (el) => ({ ...el }),
  deserialize: (raw) => videoHandler.createDefault(raw as Partial<VideoElement> & { id: string }),
};

const audioHandler: ElementHandler<AudioElement> = {
  type: "audio",
  capabilities: {
    canHaveChildren: false,
    hasVisualOutput: false,
    hasAudioOutput: true,
    supportsTrim: true,
    supportsTransform: false,
    supportsOpacity: false,
    supportsEffects: true,
    supportsAnimation: true,
    previewSupported: true,
    exportSupported: true,
  },
  createDefault(overrides) {
    return {
      ...baseDefaults("audio", overrides),
      mediaId: overrides.mediaId,
      src: overrides.src,
      sourceStart: overrides.sourceStart ?? 0,
      sourceDuration: overrides.sourceDuration,
      volume: overrides.volume ?? 1,
      muted: overrides.muted ?? false,
      pan: overrides.pan ?? 0,
      playbackRate: overrides.playbackRate,
      fadeIn: overrides.fadeIn,
      fadeOut: overrides.fadeOut,
    };
  },
  validate(element) {
    const issues = validateBaseElement(element);
    if (!Number.isFinite(element.volume) || element.volume < 0) {
      issues.push({
        elementId: element.id,
        field: "volume",
        severity: "error",
        message: "Audio volume must be >= 0.",
      });
    }
    if (!Number.isFinite(element.pan) || element.pan < -1 || element.pan > 1) {
      issues.push({
        elementId: element.id,
        field: "pan",
        severity: "error",
        message: "Audio pan must be between -1 and 1.",
      });
    }
    return issues;
  },
  duplicate: defaultDuplicate,
  serialize: (el) => ({ ...el }),
  deserialize: (raw) => audioHandler.createDefault(raw as Partial<AudioElement> & { id: string }),
};

const textHandler: ElementHandler<TextElement> = {
  type: "text",
  capabilities: {
    canHaveChildren: false,
    hasVisualOutput: true,
    hasAudioOutput: false,
    supportsTrim: false,
    supportsTransform: true,
    supportsOpacity: true,
    supportsEffects: true,
    supportsAnimation: true,
    previewSupported: true,
    exportSupported: true,
    exportNotes:
      "Exported via flattened drawtext overlay in crates/media/src/filtergraph.rs.",
  },
  createDefault(overrides) {
    return {
      ...baseDefaults("text", overrides),
      text: overrides.text ?? "Text",
      fontFamily: overrides.fontFamily ?? "Inter",
      fontSize: overrides.fontSize ?? 48,
      fontWeight: overrides.fontWeight ?? 600,
      color: overrides.color ?? "#ffffff",
      backgroundColor: overrides.backgroundColor,
      textAlign: overrides.textAlign ?? "center",
      lineHeight: overrides.lineHeight ?? 1.2,
      letterSpacing: overrides.letterSpacing ?? 0,
      fadeIn: overrides.fadeIn,
      fadeOut: overrides.fadeOut,
    };
  },
  validate(element) {
    const issues = validateBaseElement(element);
    if (!Number.isFinite(element.fontSize) || element.fontSize <= 0) {
      issues.push({
        elementId: element.id,
        field: "fontSize",
        severity: "error",
        message: "Text fontSize must be > 0.",
      });
    }
    return issues;
  },
  duplicate: defaultDuplicate,
  serialize: (el) => ({ ...el }),
  deserialize: (raw) => textHandler.createDefault(raw as Partial<TextElement> & { id: string }),
};

const shapeHandler: ElementHandler<ShapeElement> = {
  type: "shape",
  capabilities: {
    canHaveChildren: false,
    hasVisualOutput: true,
    hasAudioOutput: false,
    supportsTrim: false,
    supportsTransform: true,
    supportsOpacity: true,
    supportsEffects: true,
    supportsAnimation: true,
    previewSupported: true,
    exportSupported: true,
    exportNotes: "Rectangle and ellipse shapes are rasterized to RGBA PNG and composited in FFmpeg filtergraph; polygon/line/path require explicit error handling.",
  },
  createDefault(overrides) {
    return {
      ...baseDefaults("shape", overrides),
      shapeKind: overrides.shapeKind ?? "rectangle",
      width: overrides.width ?? 200,
      height: overrides.height ?? 200,
      fill: overrides.fill ?? "#ffffff",
      stroke: overrides.stroke,
      strokeWidth: overrides.strokeWidth ?? 0,
      cornerRadius: overrides.cornerRadius ?? 0,
      points: overrides.points,
    };
  },
  validate(element) {
    const issues = validateBaseElement(element);
    if (!Number.isFinite(element.width) || element.width <= 0) {
      issues.push({
        elementId: element.id,
        field: "width",
        severity: "error",
        message: "Shape width must be > 0.",
      });
    }
    if (!Number.isFinite(element.height) || element.height <= 0) {
      issues.push({
        elementId: element.id,
        field: "height",
        severity: "error",
        message: "Shape height must be > 0.",
      });
    }
    return issues;
  },
  duplicate: defaultDuplicate,
  serialize: (el) => ({ ...el }),
  deserialize: (raw) => shapeHandler.createDefault(raw as Partial<ShapeElement> & { id: string }),
};

const imageHandler: ElementHandler<ImageElement> = {
  type: "image",
  capabilities: {
    canHaveChildren: false,
    hasVisualOutput: true,
    hasAudioOutput: false,
    supportsTrim: false,
    supportsTransform: true,
    supportsOpacity: true,
    supportsEffects: true,
    supportsAnimation: true,
    previewSupported: true,
    exportSupported: true,
    exportNotes:
      "Exported via -loop 1 input, fit-mode scaling, opacity, and FFmpeg overlay in crates/media/src/export.rs.",
  },
  createDefault(overrides) {
    return {
      ...baseDefaults("image", overrides),
      mediaId: overrides.mediaId,
      src: overrides.src,
      naturalWidth: overrides.naturalWidth,
      naturalHeight: overrides.naturalHeight,
      fit: overrides.fit ?? "contain",
      fadeIn: overrides.fadeIn,
      fadeOut: overrides.fadeOut,
    };
  },
  validate: validateBaseElement,
  duplicate: defaultDuplicate,
  serialize: (el) => ({ ...el }),
  deserialize: (raw) => imageHandler.createDefault(raw as Partial<ImageElement> & { id: string }),
};

const effectHandler: ElementHandler<EffectElement> = {
  type: "effect",
  capabilities: {
    canHaveChildren: false,
    hasVisualOutput: true,
    hasAudioOutput: false,
    supportsTrim: false,
    supportsTransform: false,
    supportsOpacity: true,
    supportsEffects: false,
    supportsAnimation: true,
    previewSupported: true,
    exportSupported: false,
    exportNotes: "Standalone adjustment/effect layers are preview-only until filtergraph adjustment-layer flattening is added.",
  },
  createDefault(overrides) {
    return {
      ...baseDefaults("effect", overrides),
      effectKind: overrides.effectKind ?? "adjustment",
      intensity: overrides.intensity ?? 1,
      parameters: overrides.parameters ?? {},
      targetScope: overrides.targetScope ?? "below",
    };
  },
  validate(element) {
    const issues = validateBaseElement(element);
    if (!Number.isFinite(element.intensity) || element.intensity < 0 || element.intensity > 2) {
      issues.push({
        elementId: element.id,
        field: "intensity",
        severity: "error",
        message: "Effect intensity must be between 0 and 2.",
      });
    }
    return issues;
  },
  duplicate: defaultDuplicate,
  serialize: (el) => ({ ...el }),
  deserialize: (raw) => effectHandler.createDefault(raw as Partial<EffectElement> & { id: string }),
};

const groupHandler: ElementHandler<GroupElement> = {
  type: "group",
  capabilities: {
    canHaveChildren: true,
    hasVisualOutput: true,
    hasAudioOutput: true,
    supportsTrim: false,
    supportsTransform: true,
    supportsOpacity: true,
    supportsEffects: true,
    supportsAnimation: true,
    previewSupported: true,
    exportSupported: true,
    exportNotes: "Flattened recursively via flattenComposition before FFmpeg export.",
  },
  createDefault(overrides) {
    return {
      ...baseDefaults("group", overrides),
      childIds: overrides.childIds ? [...overrides.childIds] : [],
      blendMode: overrides.blendMode ?? "normal",
      collapsed: overrides.collapsed ?? false,
    };
  },
  validate: validateBaseElement,
  duplicate: defaultDuplicate,
  serialize: (el) => ({ ...el }),
  deserialize: (raw) => groupHandler.createDefault(raw as Partial<GroupElement> & { id: string }),
};

const compositionHandler: ElementHandler<CompositionElement> = {
  type: "composition",
  capabilities: {
    canHaveChildren: true,
    hasVisualOutput: true,
    hasAudioOutput: true,
    supportsTrim: true,
    supportsTransform: true,
    supportsOpacity: true,
    supportsEffects: true,
    supportsAnimation: true,
    previewSupported: true,
    exportSupported: true,
    exportNotes: "Flattened recursively via flattenComposition before FFmpeg export.",
  },
  createDefault(overrides) {
    return {
      ...baseDefaults("composition", overrides),
      childIds: overrides.childIds ? [...overrides.childIds] : [],
      width: overrides.width ?? 1920,
      height: overrides.height ?? 1080,
      fps: overrides.fps ?? 30,
      backgroundColor: overrides.backgroundColor ?? "#000000",
    };
  },
  validate(element) {
    const issues = validateBaseElement(element);
    if (!Number.isFinite(element.width) || element.width <= 0 || !Number.isFinite(element.height) || element.height <= 0) {
      issues.push({
        elementId: element.id,
        field: "dimensions",
        severity: "error",
        message: "Composition width and height must be > 0.",
      });
    }
    if (!Number.isFinite(element.fps) || element.fps <= 0) {
      issues.push({
        elementId: element.id,
        field: "fps",
        severity: "error",
        message: "Composition fps must be > 0.",
      });
    }
    return issues;
  },
  duplicate: defaultDuplicate,
  serialize: (el) => ({ ...el }),
  deserialize: (raw) =>
    compositionHandler.createDefault(raw as Partial<CompositionElement> & { id: string }),
};

const customHandler: ElementHandler<CustomElement> = {
  type: "custom",
  capabilities: {
    canHaveChildren: false,
    hasVisualOutput: true,
    hasAudioOutput: false,
    supportsTrim: false,
    supportsTransform: true,
    supportsOpacity: true,
    supportsEffects: true,
    supportsAnimation: true,
    previewSupported: true,
    exportSupported: false,
    exportNotes: "Custom elements require a specialized renderer or flattening before export.",
  },
  createDefault(overrides) {
    return {
      ...baseDefaults("custom", overrides),
      customKind: overrides.customKind ?? "plugin",
      payload: overrides.payload ? structuredClone(overrides.payload) : {},
      schemaVersion: overrides.schemaVersion ?? 1,
    };
  },
  validate(element) {
    const issues = validateBaseElement(element);
    if (!element.customKind || typeof element.customKind !== "string") {
      issues.push({
        elementId: element.id,
        field: "customKind",
        severity: "error",
        message: "Custom element customKind must be a non-empty string.",
      });
    }
    return issues;
  },
  duplicate: defaultDuplicate,
  serialize: (el) => ({ ...el }),
  deserialize: (raw) => customHandler.createDefault(raw as Partial<CustomElement> & { id: string }),
};

export const UNKNOWN_ELEMENT_CAPABILITIES: ElementCapabilities = {
  canHaveChildren: false,
  hasVisualOutput: false,
  hasAudioOutput: false,
  supportsTrim: false,
  supportsTransform: false,
  supportsOpacity: false,
  supportsEffects: false,
  supportsAnimation: false,
  previewSupported: false,
  exportSupported: false,
  exportNotes: "Unknown element type preserved for forward compatibility.",
};

export type ElementLifecycleListener = (event: ElementLifecycleEvent) => void;

export class ElementTypeRegistry {
  private readonly handlers = new Map<string, ElementHandler<CreativeElement>>();
  private readonly listeners = new Set<ElementLifecycleListener>();

  register<T extends CreativeElement>(handler: ElementHandler<T>): void {
    this.handlers.set(handler.type, handler as unknown as ElementHandler<CreativeElement>);
  }

  unregister(type: string): boolean {
    return this.handlers.delete(type);
  }

  has(type: string): boolean {
    return this.handlers.has(type);
  }

  get(type: string): ElementHandler<CreativeElement> | undefined {
    return this.handlers.get(type);
  }

  listTypes(): string[] {
    return Array.from(this.handlers.keys());
  }

  getCapabilities(type: string): ElementCapabilities {
    return this.handlers.get(type)?.capabilities ?? UNKNOWN_ELEMENT_CAPABILITIES;
  }

  onLifecycle(listener: ElementLifecycleListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(event: ElementLifecycleEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }

  create<T extends CreativeElement>(
    type: T["type"],
    overrides: Partial<T> & { id: string }
  ): T {
    const handler = this.handlers.get(type);
    if (!handler) {
      throw new Error(`Unregistered creative element type: "${type}"`);
    }
    const created = handler.createDefault(overrides) as T;
    this.emit({ type: "created", element: created });
    return created;
  }

  update<T extends CreativeElement>(element: T, patch: Partial<T>): T {
    const updated = {
      ...element,
      ...patch,
      id: element.id,
      type: element.type,
      transform: patch.transform
        ? { ...element.transform, ...patch.transform }
        : element.transform,
    } as T;
    this.emit({ type: "updated", element: updated, previous: element });
    return updated;
  }

  duplicate<T extends CreativeElement>(element: T, newId: string, timeOffset = 0): T {
    const handler = this.handlers.get(element.type);
    const clone = handler
      ? (handler.duplicate(element, newId, timeOffset) as T)
      : defaultDuplicate(element, newId, timeOffset);
    this.emit({ type: "duplicated", sourceId: element.id, clone });
    return clone;
  }

  notifyDeleted(elementId: string): void {
    this.emit({ type: "deleted", elementId });
  }

  validate(element: CreativeElement): ElementValidationResult {
    const handler = this.handlers.get(element.type);
    const issues = handler
      ? handler.validate(element)
      : [
          ...validateBaseElement(element),
          {
            elementId: element.id,
            field: "type",
            severity: "warning" as const,
            message: `Unknown element type "${element.type}" preserved without schema handler.`,
          },
        ];
    return {
      valid: !issues.some((i) => i.severity === "error"),
      issues,
    };
  }

  serialize(element: CreativeElement): Record<string, unknown> {
    const handler = this.handlers.get(element.type);
    if (!handler) {
      return { ...element };
    }
    return handler.serialize(element);
  }

  deserialize(raw: Record<string, unknown>): CreativeElement {
    const type = typeof raw.type === "string" ? raw.type : "unknown";
    const handler = this.handlers.get(type);
    if (handler) {
      return handler.deserialize(raw);
    }
    const unknown: UnknownCreativeElement = {
      ...baseDefaults(type, {
        id: typeof raw.id === "string" ? raw.id : `unknown-${Date.now()}`,
        name: typeof raw.name === "string" ? raw.name : `Unknown (${type})`,
        enabled: typeof raw.enabled === "boolean" ? raw.enabled : true,
        locked: typeof raw.locked === "boolean" ? raw.locked : false,
        start: typeof raw.start === "number" ? raw.start : 0,
        duration: typeof raw.duration === "number" ? raw.duration : 1,
        layer: typeof raw.layer === "number" ? raw.layer : 0,
        parentId: typeof raw.parentId === "string" ? raw.parentId : null,
        opacity: typeof raw.opacity === "number" ? raw.opacity : 1,
      }),
      rawType: type,
      rawPayload: { ...raw },
    };
    return unknown;
  }
}

export function createDefaultElementRegistry(): ElementTypeRegistry {
  const registry = new ElementTypeRegistry();
  registry.register(videoHandler);
  registry.register(audioHandler);
  registry.register(textHandler);
  registry.register(shapeHandler);
  registry.register(imageHandler);
  registry.register(effectHandler);
  registry.register(groupHandler);
  registry.register(compositionHandler);
  registry.register(customHandler);
  return registry;
}

export const defaultElementRegistry = createDefaultElementRegistry();
