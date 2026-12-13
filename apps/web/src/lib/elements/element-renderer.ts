import { traverseComposition } from "./composition-hierarchy";
import { defaultElementRegistry, ElementTypeRegistry } from "./element-registry";
import type { CreativeElement, ElementTransform } from "./element-types";

export type PreviewBackend = "browser_dom" | "css_svg" | "audio_web" | "none";
export type ExportBackend = "ffmpeg_filtergraph" | "unsupported";

export interface PreviewRenderNode {
  elementId: string;
  type: CreativeElement["type"];
  backend: PreviewBackend;
  visible: boolean;
  zIndex: number;
  opacity: number;
  worldTransform: ElementTransform;
  localTime: number;
}

export interface ExportRenderSpec {
  elementId: string;
  type: CreativeElement["type"];
  supported: boolean;
  backend: ExportBackend;
  reason?: string;
}

export interface RenderCompatibilityReport {
  target: "preview" | "export";
  compatible: boolean;
  supportedIds: string[];
  unsupported: Array<{ elementId: string; type: string; reason: string }>;
}

export interface ElementRendererContract {
  toPreviewNode(
    element: CreativeElement,
    localTime: number,
    worldTransform: ElementTransform,
    effectiveOpacity: number,
    effectiveEnabled: boolean
  ): PreviewRenderNode;
  toExportSpec(element: CreativeElement): ExportRenderSpec;
}

export class DefaultElementRenderer implements ElementRendererContract {
  constructor(private readonly registry: ElementTypeRegistry = defaultElementRegistry) {}

  toPreviewNode(
    element: CreativeElement,
    localTime: number,
    worldTransform: ElementTransform,
    effectiveOpacity: number,
    effectiveEnabled: boolean
  ): PreviewRenderNode {
    const caps = this.registry.getCapabilities(element.type);
    let backend: PreviewBackend = "none";
    if (caps.previewSupported) {
      if (element.type === "shape") backend = "css_svg";
      else if (element.type === "audio") backend = "audio_web";
      else backend = "browser_dom";
    }

    return {
      elementId: element.id,
      type: element.type,
      backend,
      visible: effectiveEnabled && caps.previewSupported && effectiveOpacity > 0,
      zIndex: element.layer,
      opacity: effectiveOpacity,
      worldTransform,
      localTime,
    };
  }

  toExportSpec(element: CreativeElement): ExportRenderSpec {
    const caps = this.registry.getCapabilities(element.type);
    if (caps.exportSupported) {
      return {
        elementId: element.id,
        type: element.type,
        supported: true,
        backend: "ffmpeg_filtergraph",
        reason: caps.exportNotes,
      };
    }

    return {
      elementId: element.id,
      type: element.type,
      supported: false,
      backend: "unsupported",
      reason:
        caps.exportNotes ??
        `Element type "${element.type}" is not supported by the native FFmpeg export pipeline.`,
    };
  }
}

export function buildPreviewRenderPlan(
  elements: readonly CreativeElement[],
  currentTime: number,
  renderer: ElementRendererContract = new DefaultElementRenderer()
): PreviewRenderNode[] {
  const nodes = traverseComposition(elements);
  const active: PreviewRenderNode[] = [];

  for (const node of nodes) {
    const { element } = node;
    if (currentTime < element.start || currentTime >= element.start + element.duration) {
      continue;
    }
    // Containers (group/composition) organize children; leaf nodes render output
    if (element.type === "group" || element.type === "composition") {
      continue;
    }
    const localTime = currentTime - element.start;
    active.push(
      renderer.toPreviewNode(
        element,
        localTime,
        node.worldTransform,
        node.effectiveOpacity,
        node.effectiveEnabled
      )
    );
  }

  return active;
}

export function validateRenderCompatibility(
  elements: readonly CreativeElement[],
  target: "preview" | "export",
  registry: ElementTypeRegistry = defaultElementRegistry
): RenderCompatibilityReport {
  const renderer = new DefaultElementRenderer(registry);
  const supportedIds: string[] = [];
  const unsupported: Array<{ elementId: string; type: string; reason: string }> = [];

  for (const el of elements) {
    if (!el.enabled) continue;
    if (target === "preview") {
      const caps = registry.getCapabilities(el.type);
      if (caps.previewSupported) {
        supportedIds.push(el.id);
      } else {
        unsupported.push({
          elementId: el.id,
          type: el.type,
          reason: caps.exportNotes ?? `Element type "${el.type}" cannot be previewed.`,
        });
      }
    } else {
      const spec = renderer.toExportSpec(el);
      if (spec.supported) {
        supportedIds.push(el.id);
      } else {
        unsupported.push({
          elementId: el.id,
          type: el.type,
          reason: spec.reason ?? `Element type "${el.type}" is unsupported for export.`,
        });
      }
    }
  }

  return {
    target,
    compatible: unsupported.length === 0,
    supportedIds,
    unsupported,
  };
}
