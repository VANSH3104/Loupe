import type { SetStateAction } from "react";
import type { AspectRatio, TimelineClip } from "../../types/editor";
import {
  deleteElementWithHierarchy,
  groupElements,
  orderElements,
  reparentElement,
  ungroupElement,
  validateHierarchy,
} from "./composition-hierarchy";
import { defaultElementRegistry, ElementTypeRegistry } from "./element-registry";
import type {
  CreativeElement,
  ElementValidationIssue,
} from "./element-types";
import {
  elementsToTimelineClips,
  timelineClipToElement,
} from "./timeline-adapter";

export interface ElementTransactionResult {
  ok: boolean;
  elements: CreativeElement[];
  errors: ElementValidationIssue[];
}

export interface ElementHistorySnapshot<TTransform = unknown> {
  elements: CreativeElement[];
  aspectRatio: AspectRatio;
  transform: TTransform;
  actionName: string;
}

export interface ElementHistoryState<TTransform = unknown> {
  past: Array<ElementHistorySnapshot<TTransform>>;
  future: Array<ElementHistorySnapshot<TTransform>>;
}

export function validateElementSet(
  elements: readonly CreativeElement[],
  registry: ElementTypeRegistry = defaultElementRegistry
): ElementValidationIssue[] {
  const issues: ElementValidationIssue[] = [];
  for (const el of elements) {
    const res = registry.validate(el);
    issues.push(...res.issues);
  }
  issues.push(...validateHierarchy(elements, registry));
  return issues;
}

/**
 * Runs an atomic update over CreativeElement[] and rolls back (returns original
 * elements) if any element validation or hierarchy constraint fails.
 */
export function runElementTransaction(
  current: readonly CreativeElement[],
  mutator: (elements: CreativeElement[]) => CreativeElement[],
  registry: ElementTypeRegistry = defaultElementRegistry
): ElementTransactionResult {
  let candidate: CreativeElement[];
  try {
    candidate = mutator(structuredClone(current) as CreativeElement[]);
  } catch (err) {
    return {
      ok: false,
      elements: current as CreativeElement[],
      errors: [
        {
          elementId: "",
          field: "transaction",
          severity: "error",
          message: err instanceof Error ? err.message : String(err),
        },
      ],
    };
  }

  const issues = validateElementSet(candidate, registry);
  const errors = issues.filter((i) => i.severity === "error");
  if (errors.length > 0) {
    return {
      ok: false,
      elements: current as CreativeElement[],
      errors,
    };
  }

  return {
    ok: true,
    elements: orderElements(candidate),
    errors: [],
  };
}

export function createElementOp<T extends CreativeElement>(
  current: readonly CreativeElement[],
  type: T["type"],
  overrides: Partial<T> & { id: string },
  registry: ElementTypeRegistry = defaultElementRegistry
): ElementTransactionResult {
  return runElementTransaction(
    current,
    (els) => {
      if (els.some((e) => e.id === overrides.id)) {
        throw new Error(`Element with id "${overrides.id}" already exists.`);
      }
      const created = registry.create<T>(type, overrides);
      return [...els, created];
    },
    registry
  );
}

export function updateElementOp<T extends CreativeElement>(
  current: readonly CreativeElement[],
  elementId: string,
  patch: Partial<T>,
  registry: ElementTypeRegistry = defaultElementRegistry
): ElementTransactionResult {
  return runElementTransaction(
    current,
    (els) => {
      const idx = els.findIndex((e) => e.id === elementId);
      if (idx === -1) {
        throw new Error(`Element "${elementId}" not found.`);
      }
      const next = [...els];
      next[idx] = registry.update(next[idx] as T, patch);
      return next;
    },
    registry
  );
}

export function deleteElementOp(
  current: readonly CreativeElement[],
  elementId: string,
  mode: "cascade" | "promote" = "cascade",
  registry: ElementTypeRegistry = defaultElementRegistry
): ElementTransactionResult {
  return runElementTransaction(
    current,
    (els) => {
      if (!els.some((e) => e.id === elementId)) {
        throw new Error(`Element "${elementId}" not found.`);
      }
      const next = deleteElementWithHierarchy(els, elementId, mode);
      registry.notifyDeleted(elementId);
      return next;
    },
    registry
  );
}

export function duplicateElementOp(
  current: readonly CreativeElement[],
  sourceId: string,
  newId: string,
  timeOffset = 0,
  registry: ElementTypeRegistry = defaultElementRegistry
): ElementTransactionResult {
  return runElementTransaction(
    current,
    (els) => {
      const source = els.find((e) => e.id === sourceId);
      if (!source) {
        throw new Error(`Source element "${sourceId}" not found.`);
      }
      if (els.some((e) => e.id === newId)) {
        throw new Error(`Target id "${newId}" already exists.`);
      }
      const clone = registry.duplicate(source, newId, timeOffset);
      return [...els, clone];
    },
    registry
  );
}

export function reorderElementOp(
  current: readonly CreativeElement[],
  elementId: string,
  newLayer: number,
  registry: ElementTypeRegistry = defaultElementRegistry
): ElementTransactionResult {
  return updateElementOp(current, elementId, { layer: newLayer }, registry);
}

export function lockElementOp(
  current: readonly CreativeElement[],
  elementId: string,
  locked: boolean,
  registry: ElementTypeRegistry = defaultElementRegistry
): ElementTransactionResult {
  return updateElementOp(current, elementId, { locked }, registry);
}

export function enableElementOp(
  current: readonly CreativeElement[],
  elementId: string,
  enabled: boolean,
  registry: ElementTypeRegistry = defaultElementRegistry
): ElementTransactionResult {
  return updateElementOp(current, elementId, { enabled }, registry);
}

export function groupElementsOp(
  current: readonly CreativeElement[],
  elementIds: readonly string[],
  options: { id: string; name?: string; parentId?: string | null },
  registry: ElementTypeRegistry = defaultElementRegistry
): ElementTransactionResult {
  return runElementTransaction(
    current,
    (els) => groupElements(els, elementIds, options, registry),
    registry
  );
}

export function ungroupElementOp(
  current: readonly CreativeElement[],
  groupId: string,
  registry: ElementTypeRegistry = defaultElementRegistry
): ElementTransactionResult {
  return runElementTransaction(
    current,
    (els) => ungroupElement(els, groupId),
    registry
  );
}

export function reparentElementOp(
  current: readonly CreativeElement[],
  elementId: string,
  newParentId: string | null,
  registry: ElementTypeRegistry = defaultElementRegistry
): ElementTransactionResult {
  return runElementTransaction(
    current,
    (els) => reparentElement(els, elementId, newParentId, registry),
    registry
  );
}

function sanitizeElementsForHistory(elements: readonly CreativeElement[]): CreativeElement[] {
  return elements.map((el) => {
    const cloned = structuredClone(el);
    if (cloned.metadata && "waveform" in cloned.metadata) {
      delete cloned.metadata.waveform;
    }
    return cloned;
  });
}

export function pushElementHistory<TTransform>(
  history: ElementHistoryState<TTransform>,
  snapshot: ElementHistorySnapshot<TTransform>,
  maxDepth = 30
): ElementHistoryState<TTransform> {
  const sanitized = sanitizeElementsForHistory(snapshot.elements);
  const last = history.past[history.past.length - 1];
  if (
    last &&
    last.actionName === snapshot.actionName &&
    last.aspectRatio === snapshot.aspectRatio &&
    JSON.stringify(last.elements) === JSON.stringify(sanitized)
  ) {
    return history;
  }

  return {
    past: [
      ...history.past.slice(-maxDepth),
      {
        ...snapshot,
        elements: sanitized,
        transform: structuredClone(snapshot.transform),
      },
    ],
    future: [],
  };
}

export function undoElementHistory<TTransform>(
  history: ElementHistoryState<TTransform>,
  current: ElementHistorySnapshot<TTransform>
): { history: ElementHistoryState<TTransform>; restored: ElementHistorySnapshot<TTransform> | null } {
  if (history.past.length === 0) {
    return { history, restored: null };
  }
  const previous = history.past[history.past.length - 1];
  const currentSanitized: ElementHistorySnapshot<TTransform> = {
    ...current,
    elements: sanitizeElementsForHistory(current.elements),
    transform: structuredClone(current.transform),
  };

  return {
    history: {
      past: history.past.slice(0, -1),
      future: [currentSanitized, ...history.future],
    },
    restored: previous,
  };
}

export function redoElementHistory<TTransform>(
  history: ElementHistoryState<TTransform>,
  current: ElementHistorySnapshot<TTransform>
): { history: ElementHistoryState<TTransform>; restored: ElementHistorySnapshot<TTransform> | null } {
  if (history.future.length === 0) {
    return { history, restored: null };
  }
  const next = history.future[0];
  const currentSanitized: ElementHistorySnapshot<TTransform> = {
    ...current,
    elements: sanitizeElementsForHistory(current.elements),
    transform: structuredClone(current.transform),
  };

  return {
    history: {
      past: [...history.past, currentSanitized],
      future: history.future.slice(1),
    },
    restored: next,
  };
}

/**
 * Compatibility helper for legacy TimelineClip[] updaters in editor.tsx.
 * Converts current authoritative CreativeElement[] to TimelineClip[], applies the
 * updater, and reconciles back into CreativeElement[] while preserving non-clip
 * elements (shapes, groups, non-stage compositions, custom/unknown elements) and
 * parentId/locked/layer hierarchy metadata.
 */
export function applyTimelineClipUpdater(
  currentElements: readonly CreativeElement[],
  updater: SetStateAction<TimelineClip[]>,
  registry: ElementTypeRegistry = defaultElementRegistry
): CreativeElement[] {
  const prevClips = elementsToTimelineClips(currentElements);
  const nextClips =
    typeof updater === "function" ? updater(prevClips) : updater;

  const existingById = new Map<string, CreativeElement>();
  const nonClipElements: CreativeElement[] = [];

  for (const el of currentElements) {
    existingById.set(el.id, el);
    // Keep non-clip elements (shape, group, custom, unknown, non-stage composition)
    const isStageComp =
      el.type === "composition" && Boolean((el.metadata as Record<string, unknown> | undefined)?.stagePresetId);
    const isClipBacked =
      el.type === "video" ||
      el.type === "audio" ||
      el.type === "text" ||
      el.type === "image" ||
      el.type === "effect" ||
      isStageComp;
    if (!isClipBacked) {
      nonClipElements.push(el);
    }
  }

  const nextClipElements = nextClips.map((clip) => {
    const converted = timelineClipToElement(clip, registry);
    const prev = existingById.get(clip.id);
    if (prev) {
      return {
        ...converted,
        parentId: prev.parentId,
        locked: prev.locked,
        effects: prev.effects,
        animation: prev.animation,
      };
    }
    return converted;
  });

  return [...nextClipElements, ...nonClipElements];
}
