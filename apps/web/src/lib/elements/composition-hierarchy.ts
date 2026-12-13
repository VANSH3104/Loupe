import { defaultElementRegistry, ElementTypeRegistry } from "./element-registry";
import type {
  CreativeElement,
  ElementTransform,
  ElementValidationIssue,
  GroupElement,
} from "./element-types";

export interface HierarchyNode {
  element: CreativeElement;
  depth: number;
  effectiveEnabled: boolean;
  effectiveOpacity: number;
  effectiveStart: number;
  effectiveDuration: number;
  worldTransform: ElementTransform;
}

export function orderElements(elements: readonly CreativeElement[]): CreativeElement[] {
  return [...elements].sort((a, b) => {
    if (a.layer !== b.layer) return a.layer - b.layer;
    if (a.start !== b.start) return a.start - b.start;
    return a.id.localeCompare(b.id);
  });
}

export function wouldCreateCycle(
  elements: readonly CreativeElement[],
  childId: string,
  candidateParentId: string | null
): boolean {
  if (!candidateParentId) return false;
  if (candidateParentId === childId) return true;

  const byId = new Map<string, CreativeElement>();
  for (const el of elements) {
    byId.set(el.id, el);
  }

  const visited = new Set<string>([childId]);
  let cursor: string | null = candidateParentId;
  while (cursor) {
    if (visited.has(cursor)) return true;
    visited.add(cursor);
    const parent = byId.get(cursor);
    cursor = parent ? parent.parentId : null;
  }
  return false;
}

export function validateHierarchy(
  elements: readonly CreativeElement[],
  registry: ElementTypeRegistry = defaultElementRegistry
): ElementValidationIssue[] {
  const issues: ElementValidationIssue[] = [];
  const byId = new Map<string, CreativeElement>();
  for (const el of elements) {
    if (byId.has(el.id)) {
      issues.push({
        elementId: el.id,
        field: "id",
        severity: "error",
        message: `Duplicate element id "${el.id}".`,
      });
    } else {
      byId.set(el.id, el);
    }
  }

  for (const el of elements) {
    if (el.parentId === null) continue;
    if (el.parentId === el.id) {
      issues.push({
        elementId: el.id,
        field: "parentId",
        severity: "error",
        message: "Element cannot be its own parent.",
      });
      continue;
    }

    const parent = byId.get(el.parentId);
    if (!parent) {
      issues.push({
        elementId: el.id,
        field: "parentId",
        severity: "error",
        message: `Parent element "${el.parentId}" does not exist.`,
      });
      continue;
    }

    const parentCaps = registry.getCapabilities(parent.type);
    if (!parentCaps.canHaveChildren) {
      issues.push({
        elementId: el.id,
        field: "parentId",
        severity: "error",
        message: `Element "${parent.id}" of type "${parent.type}" cannot have child elements.`,
      });
    }

    // Cycle check from el upwards
    const seen = new Set<string>([el.id]);
    let cursor: string | null = el.parentId;
    while (cursor) {
      if (seen.has(cursor)) {
        issues.push({
          elementId: el.id,
          field: "parentId",
          severity: "error",
          message: `Circular parent-child hierarchy detected involving "${el.id}" and "${cursor}".`,
        });
        break;
      }
      seen.add(cursor);
      cursor = byId.get(cursor)?.parentId ?? null;
    }
  }

  return issues;
}

function composeTransform(
  parent: ElementTransform,
  local: ElementTransform
): ElementTransform {
  return {
    x: parent.x + local.x * parent.scaleX,
    y: parent.y + local.y * parent.scaleY,
    scaleX: parent.scaleX * local.scaleX,
    scaleY: parent.scaleY * local.scaleY,
    rotation: parent.rotation + local.rotation,
    anchorX: local.anchorX,
    anchorY: local.anchorY,
  };
}

export function traverseComposition(
  elements: readonly CreativeElement[],
  rootParentId: string | null = null
): HierarchyNode[] {
  const ordered = orderElements(elements);
  const byId = new Map<string, CreativeElement>();
  const childrenMap = new Map<string | null, CreativeElement[]>();

  for (const el of ordered) {
    byId.set(el.id, el);
    const list = childrenMap.get(el.parentId) ?? [];
    list.push(el);
    childrenMap.set(el.parentId, list);
  }

  const result: HierarchyNode[] = [];
  const visited = new Set<string>();

  function visit(
    el: CreativeElement,
    depth: number,
    parentEnabled: boolean,
    parentOpacity: number,
    parentTransform: ElementTransform | null,
    parentCompOffset: number,
    parentWindowStart: number | null,
    parentWindowEnd: number | null
  ) {
    if (visited.has(el.id)) return;
    visited.add(el.id);

    const effectiveEnabled = parentEnabled && el.enabled;
    const effectiveOpacity = parentOpacity * el.opacity;
    const worldTransform = parentTransform
      ? composeTransform(parentTransform, el.transform)
      : { ...el.transform };

    const rawStart = parentCompOffset + el.start;
    const rawEnd = rawStart + el.duration;
    const clampedStart = parentWindowStart !== null ? Math.max(rawStart, parentWindowStart) : rawStart;
    const clampedEnd = parentWindowEnd !== null ? Math.min(rawEnd, parentWindowEnd) : rawEnd;
    const effectiveDuration = Math.max(0, clampedEnd - clampedStart);

    result.push({
      element: el,
      depth,
      effectiveEnabled,
      effectiveOpacity,
      effectiveStart: clampedStart,
      effectiveDuration,
      worldTransform,
    });

    // Nested Composition offsets child local start times and clamps active window;
    // Group keeps timeline-aligned child start times while propagating window/transform/opacity.
    const nextCompOffset = el.type === "composition" ? clampedStart : parentCompOffset;
    const nextWinStart = effectiveDuration > 0 ? clampedStart : parentWindowStart;
    const nextWinEnd = effectiveDuration > 0 ? clampedEnd : parentWindowEnd;

    const children = childrenMap.get(el.id) ?? [];
    for (const child of children) {
      visit(
        child,
        depth + 1,
        effectiveEnabled,
        effectiveOpacity,
        worldTransform,
        nextCompOffset,
        nextWinStart,
        nextWinEnd
      );
    }
  }

  const roots = childrenMap.get(rootParentId) ?? [];
  for (const root of roots) {
    visit(root, 0, true, 1, null, 0, null, null);
  }

  return result;
}

export function groupElements(
  elements: readonly CreativeElement[],
  elementIds: readonly string[],
  options: { id: string; name?: string; parentId?: string | null },
  registry: ElementTypeRegistry = defaultElementRegistry
): CreativeElement[] {
  if (elementIds.length === 0) {
    throw new Error("Cannot create a group with zero elements.");
  }

  const idSet = new Set(elementIds);
  const targets = elements.filter((el) => idSet.has(el.id));
  if (targets.length !== idSet.size) {
    throw new Error("One or more elements to group do not exist.");
  }

  const start = Math.min(...targets.map((t) => t.start));
  const end = Math.max(...targets.map((t) => t.start + t.duration));
  const layer = Math.min(...targets.map((t) => t.layer));

  const group = registry.create<GroupElement>("group", {
    id: options.id,
    name: options.name ?? "Group",
    start,
    duration: Math.max(0.01, end - start),
    layer,
    parentId: options.parentId ?? null,
    childIds: targets.map((t) => t.id),
  });

  const updated = elements.map((el) =>
    idSet.has(el.id) ? { ...el, parentId: group.id } : el
  );
  return [...updated, group];
}

export function ungroupElement(
  elements: readonly CreativeElement[],
  groupId: string
): CreativeElement[] {
  const group = elements.find((el) => el.id === groupId);
  if (!group) {
    throw new Error(`Group "${groupId}" not found.`);
  }

  return elements
    .filter((el) => el.id !== groupId)
    .map((el) => (el.parentId === groupId ? { ...el, parentId: group.parentId } : el));
}

export function reparentElement(
  elements: readonly CreativeElement[],
  elementId: string,
  newParentId: string | null,
  registry: ElementTypeRegistry = defaultElementRegistry
): CreativeElement[] {
  const target = elements.find((el) => el.id === elementId);
  if (!target) {
    throw new Error(`Element "${elementId}" not found.`);
  }

  if (newParentId !== null) {
    const newParent = elements.find((el) => el.id === newParentId);
    if (!newParent) {
      throw new Error(`Target parent "${newParentId}" does not exist.`);
    }
    if (!registry.getCapabilities(newParent.type).canHaveChildren) {
      throw new Error(
        `Element "${newParent.id}" of type "${newParent.type}" cannot have child elements.`
      );
    }
    if (wouldCreateCycle(elements, elementId, newParentId)) {
      throw new Error(
        `Reparenting "${elementId}" under "${newParentId}" would create a circular hierarchy.`
      );
    }
  }

  const oldParentId = target.parentId;
  return elements.map((el) => {
    if (el.id === elementId) {
      return { ...el, parentId: newParentId };
    }
    if (oldParentId && el.id === oldParentId && "childIds" in el) {
      return {
        ...el,
        childIds: el.childIds.filter((cid) => cid !== elementId),
      };
    }
    if (newParentId && el.id === newParentId && "childIds" in el) {
      const nextIds = el.childIds.includes(elementId)
        ? el.childIds
        : [...el.childIds, elementId];
      return { ...el, childIds: nextIds };
    }
    return el;
  });
}

export function deleteElementWithHierarchy(
  elements: readonly CreativeElement[],
  elementId: string,
  mode: "cascade" | "promote" = "cascade"
): CreativeElement[] {
  const target = elements.find((el) => el.id === elementId);
  if (!target) {
    return [...elements];
  }

  if (mode === "cascade") {
    const toDelete = new Set<string>([elementId]);
    let added = true;
    while (added) {
      added = false;
      for (const el of elements) {
        if (!toDelete.has(el.id) && el.parentId && toDelete.has(el.parentId)) {
          toDelete.add(el.id);
          added = true;
        }
      }
    }

    return elements
      .filter((el) => !toDelete.has(el.id))
      .map((el) =>
        "childIds" in el
          ? { ...el, childIds: el.childIds.filter((cid) => !toDelete.has(cid)) }
          : el
      );
  }

  // mode === "promote": re-attach direct children to target.parentId
  const promotedIds = elements
    .filter((el) => el.parentId === elementId)
    .map((el) => el.id);

  return elements
    .filter((el) => el.id !== elementId)
    .map((el) => {
      if (el.parentId === elementId) {
        return { ...el, parentId: target.parentId };
      }
      if (target.parentId && el.id === target.parentId && "childIds" in el) {
        const filtered = el.childIds.filter((cid) => cid !== elementId);
        for (const pid of promotedIds) {
          if (!filtered.includes(pid)) filtered.push(pid);
        }
        return { ...el, childIds: filtered };
      }
      if ("childIds" in el && el.childIds.includes(elementId)) {
        return { ...el, childIds: el.childIds.filter((cid) => cid !== elementId) };
      }
      return el;
    });
}
