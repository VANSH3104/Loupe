import { memo, useCallback, useMemo, useRef, useState } from "react";
import {
  Copy,
  Eye,
  EyeOff,
  FolderPlus,
  Layers,
  Lock,
  Plus,
  RotateCw,
  Trash2,
  Type,
  Square,
  Circle,
  Image as ImageIcon,
  Ungroup,
  Unlock,
  ArrowUp,
  ArrowDown,
  AlertTriangle,
} from "lucide-react";
import {
  buildPreviewRenderPlan,
  traverseComposition,
  type CoreCreativeElementType,
  type CreativeElement,
  type ImageElement,
  type ShapeElement,
  type TextElement,
} from "@/lib/elements";

export interface CreativeCanvasOverlayProps {
  elements: readonly CreativeElement[];
  currentTime: number;
  selectedElementIds: readonly string[];
  onSelectElements: (ids: string[]) => void;
  onCreateElement: (type: CoreCreativeElementType, overrides?: Record<string, unknown>) => void;
  onUpdateElement: (id: string, patch: Partial<CreativeElement>, recordUndo?: boolean) => void;
  onBeginTransaction: (actionName: string) => void;
  onDeleteElements: (ids: string[]) => void;
  onDuplicateElement: (id: string) => void;
  onGroupSelected: () => void;
  onUngroupElement: (groupId: string) => void;
  onReorderElement: (id: string, deltaLayer: number) => void;
}

type DragMode =
  | { kind: "move"; elementId: string; startX: number; startY: number; origX: number; origY: number }
  | {
      kind: "resize";
      elementId: string;
      startX: number;
      startY: number;
      origWidth: number;
      origHeight: number;
      origScaleX: number;
      origScaleY: number;
    }
  | {
      kind: "rotate";
      elementId: string;
      startX: number;
      origRotation: number;
    };

export const CreativeCanvasOverlay = memo(function CreativeCanvasOverlay({
  elements,
  currentTime,
  selectedElementIds,
  onSelectElements,
  onCreateElement,
  onUpdateElement,
  onBeginTransaction,
  onDeleteElements,
  onDuplicateElement,
  onGroupSelected,
  onUngroupElement,
  onReorderElement,
}: CreativeCanvasOverlayProps) {
  const dragRef = useRef<DragMode | null>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const [brokenImages, setBrokenImages] = useState<Set<string>>(() => new Set());

  const handleAddImage = useCallback(() => {
    imageInputRef.current?.click();
  }, []);

  const handleImageFileChosen = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      // Reset so the same file can be re-picked later
      e.target.value = "";
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = reader.result as string;
        onCreateElement("image", {
          name: file.name.replace(/\.[^.]+$/, ""),
          src: dataUrl,
          start: currentTime,
          duration: 5,
        });
      };
      reader.readAsDataURL(file);
    },
    [currentTime, onCreateElement]
  );

  const previewNodes = useMemo(
    () => buildPreviewRenderPlan(elements, currentTime),
    [elements, currentTime]
  );

  const hierarchyNodes = useMemo(() => traverseComposition(elements), [elements]);
  const elementMap = useMemo(() => {
    const map = new Map<string, CreativeElement>();
    for (const el of elements) map.set(el.id, el);
    return map;
  }, [elements]);

  const selectedSet = useMemo(() => new Set(selectedElementIds), [selectedElementIds]);

  const primarySelected = useMemo(() => {
    if (selectedElementIds.length === 0) return null;
    return elementMap.get(selectedElementIds[selectedElementIds.length - 1]) ?? null;
  }, [elementMap, selectedElementIds]);

  // Overlay renders creative non-video/non-audio visual elements (text, shape, image)
  // plus group/composition selection outlines without duplicating VideoPlayer playback.
  const overlayNodes = useMemo(
    () =>
      previewNodes.filter(
        (n) => n.visible && (n.type === "text" || n.type === "shape" || n.type === "image")
      ),
    [previewNodes]
  );

  const selectedContainerNodes = useMemo(
    () =>
      hierarchyNodes.filter(
        (h) =>
          (h.element.type === "group" || h.element.type === "composition") &&
          selectedSet.has(h.element.id)
      ),
    [hierarchyNodes, selectedSet]
  );

  const handleSelect = useCallback(
    (e: React.PointerEvent, id: string) => {
      e.stopPropagation();
      if (e.shiftKey || e.metaKey || e.ctrlKey) {
        if (selectedSet.has(id)) {
          onSelectElements(selectedElementIds.filter((x) => x !== id));
        } else {
          onSelectElements([...selectedElementIds, id]);
        }
      } else {
        onSelectElements([id]);
      }
    },
    [onSelectElements, selectedElementIds, selectedSet]
  );

  const startMove = useCallback(
    (e: React.PointerEvent, el: CreativeElement) => {
      handleSelect(e, el.id);
      if (el.locked) return;
      onBeginTransaction("Move Element");
      dragRef.current = {
        kind: "move",
        elementId: el.id,
        startX: e.clientX,
        startY: e.clientY,
        origX: el.transform.x,
        origY: el.transform.y,
      };
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    },
    [handleSelect, onBeginTransaction]
  );

  const startResize = useCallback(
    (e: React.PointerEvent, el: CreativeElement) => {
      e.stopPropagation();
      if (el.locked) return;
      onBeginTransaction("Resize Element");
      const shapeEl = el.type === "shape" ? (el as ShapeElement) : null;
      dragRef.current = {
        kind: "resize",
        elementId: el.id,
        startX: e.clientX,
        startY: e.clientY,
        origWidth: shapeEl?.width ?? 200,
        origHeight: shapeEl?.height ?? 120,
        origScaleX: el.transform.scaleX,
        origScaleY: el.transform.scaleY,
      };
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    },
    [onBeginTransaction]
  );

  const startRotate = useCallback(
    (e: React.PointerEvent, el: CreativeElement) => {
      e.stopPropagation();
      if (el.locked) return;
      onBeginTransaction("Rotate Element");
      dragRef.current = {
        kind: "rotate",
        elementId: el.id,
        startX: e.clientX,
        origRotation: el.transform.rotation,
      };
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    },
    [onBeginTransaction]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      const el = elementMap.get(drag.elementId);
      if (!el || el.locked) return;

      const dx = e.clientX - drag.startX;

      if (drag.kind === "move") {
        const dy = e.clientY - drag.startY;
        onUpdateElement(
          el.id,
          {
            transform: {
              ...el.transform,
              x: Math.round(drag.origX + dx),
              y: Math.round(drag.origY + dy),
            },
          },
          false
        );
      } else if (drag.kind === "resize") {
        const dy = e.clientY - drag.startY;
        if (el.type === "shape") {
          onUpdateElement(
            el.id,
            {
              width: Math.max(16, Math.round(drag.origWidth + dx)),
              height: Math.max(16, Math.round(drag.origHeight + dy)),
            } as Partial<ShapeElement>,
            false
          );
        } else {
          const factorX = Math.max(0.1, Number((drag.origScaleX + dx / 150).toFixed(2)));
          const factorY = Math.max(0.1, Number((drag.origScaleY + dy / 150).toFixed(2)));
          onUpdateElement(
            el.id,
            {
              transform: {
                ...el.transform,
                scaleX: factorX,
                scaleY: factorY,
              },
            },
            false
          );
        }
      } else if (drag.kind === "rotate") {
        onUpdateElement(
          el.id,
          {
            transform: {
              ...el.transform,
              rotation: Math.round(drag.origRotation + dx * 0.5),
            },
          },
          false
        );
      }
    },
    [elementMap, onUpdateElement]
  );

  const handlePointerUp = useCallback(() => {
    dragRef.current = null;
  }, []);

  return (
    <div
      className="absolute inset-0 pointer-events-none z-30 overflow-hidden"
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      data-testid="creative-canvas-overlay"
    >
      {/* Element Creation Bar */}
      <div className="absolute top-2.5 left-2.5 pointer-events-auto flex items-center gap-1 px-2 py-1 rounded-lg bg-[#0d1018]/90 border border-white/10 backdrop-blur-md shadow-lg z-50">
        <span className="text-[10px] font-mono text-slate-400 mr-1 flex items-center gap-1">
          <Plus className="w-3 h-3 text-indigo-400" />
          Add
        </span>
        <button
          type="button"
          onClick={() =>
            onCreateElement("text", {
              name: "Text",
              text: "Double-click or edit in Inspector",
              start: currentTime,
              duration: 5,
            })
          }
          className="px-1.5 py-0.5 rounded text-[10px] text-slate-200 hover:bg-white/10 flex items-center gap-1 cursor-pointer"
          title="Add Text Element"
        >
          <Type className="w-3 h-3 text-amber-400" />
          Text
        </button>
        <button
          type="button"
          onClick={() =>
            onCreateElement("shape", {
              name: "Rectangle",
              shapeKind: "rectangle",
              width: 180,
              height: 110,
              fill: "#6366f1",
              start: currentTime,
              duration: 5,
            })
          }
          className="px-1.5 py-0.5 rounded text-[10px] text-slate-200 hover:bg-white/10 flex items-center gap-1 cursor-pointer"
          title="Add Rectangle Shape"
        >
          <Square className="w-3 h-3 text-indigo-400" />
          Rect
        </button>
        <button
          type="button"
          onClick={() =>
            onCreateElement("shape", {
              name: "Circle",
              shapeKind: "ellipse",
              width: 140,
              height: 140,
              fill: "#06b6d4",
              start: currentTime,
              duration: 5,
            })
          }
          className="px-1.5 py-0.5 rounded text-[10px] text-slate-200 hover:bg-white/10 flex items-center gap-1 cursor-pointer"
          title="Add Circle Shape"
        >
          <Circle className="w-3 h-3 text-cyan-400" />
          Circle
        </button>
        {/* Hidden file input for image picking */}
        <input
          ref={imageInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={handleImageFileChosen}
        />
        <button
          type="button"
          onClick={handleAddImage}
          className="px-1.5 py-0.5 rounded text-[10px] text-slate-200 hover:bg-white/10 flex items-center gap-1 cursor-pointer"
          title="Add Image Element"
        >
          <ImageIcon className="w-3 h-3 text-emerald-400" />
          Image
        </button>
        <button
          type="button"
          onClick={() =>
            onCreateElement("composition", {
              name: "Composition",
              start: currentTime,
              duration: 10,
            })
          }
          className="px-1.5 py-0.5 rounded text-[10px] text-slate-200 hover:bg-white/10 flex items-center gap-1 cursor-pointer"
          title="Add Composition Container"
        >
          <Layers className="w-3 h-3 text-purple-400" />
          Comp
        </button>
      </div>

      {/* Quick Selection Action Bar */}
      {primarySelected && (
        <div className="absolute top-2.5 right-2.5 pointer-events-auto flex items-center gap-1 px-2 py-1 rounded-lg bg-[#0d1018]/90 border border-indigo-500/40 backdrop-blur-md shadow-lg z-50">
          <span className="text-[10px] font-mono text-indigo-300 mr-1 max-w-[110px] truncate">
            {primarySelected.name}
          </span>
          {selectedElementIds.length >= 2 && (
            <button
              type="button"
              onClick={onGroupSelected}
              className="p-1 rounded hover:bg-white/10 text-slate-200 cursor-pointer"
              title="Group Selected Elements"
            >
              <FolderPlus className="w-3.5 h-3.5 text-indigo-400" />
            </button>
          )}
          {primarySelected.type === "group" && (
            <button
              type="button"
              onClick={() => onUngroupElement(primarySelected.id)}
              className="p-1 rounded hover:bg-white/10 text-slate-200 cursor-pointer"
              title="Ungroup"
            >
              <Ungroup className="w-3.5 h-3.5 text-purple-400" />
            </button>
          )}
          <button
            type="button"
            onClick={() => onReorderElement(primarySelected.id, 1)}
            className="p-1 rounded hover:bg-white/10 text-slate-200 cursor-pointer"
            title="Bring Forward"
          >
            <ArrowUp className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onReorderElement(primarySelected.id, -1)}
            className="p-1 rounded hover:bg-white/10 text-slate-200 cursor-pointer"
            title="Send Backward"
          >
            <ArrowDown className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onDuplicateElement(primarySelected.id)}
            className="p-1 rounded hover:bg-white/10 text-slate-200 cursor-pointer"
            title="Duplicate Element"
          >
            <Copy className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() =>
              onUpdateElement(primarySelected.id, { locked: !primarySelected.locked }, true)
            }
            className="p-1 rounded hover:bg-white/10 text-slate-200 cursor-pointer"
            title={primarySelected.locked ? "Unlock Element" : "Lock Element"}
          >
            {primarySelected.locked ? (
              <Lock className="w-3.5 h-3.5 text-amber-400" />
            ) : (
              <Unlock className="w-3.5 h-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={() =>
              onUpdateElement(primarySelected.id, { enabled: !primarySelected.enabled }, true)
            }
            className="p-1 rounded hover:bg-white/10 text-slate-200 cursor-pointer"
            title={primarySelected.enabled ? "Disable Element" : "Enable Element"}
          >
            {primarySelected.enabled ? (
              <Eye className="w-3.5 h-3.5" />
            ) : (
              <EyeOff className="w-3.5 h-3.5 text-slate-500" />
            )}
          </button>
          <button
            type="button"
            onClick={() => onDeleteElements([...selectedElementIds])}
            className="p-1 rounded hover:bg-red-500/20 text-red-400 cursor-pointer"
            title="Delete Selected"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Selected Group / Composition Bounding Indicators */}
      {selectedContainerNodes.map((node) => (
        <div
          key={`container-${node.element.id}`}
          style={{
            left: "50%",
            top: "50%",
            transform: `translate(calc(-50% + ${node.worldTransform.x}px), calc(-50% + ${node.worldTransform.y}px)) scale(${node.worldTransform.scaleX}, ${node.worldTransform.scaleY}) rotate(${node.worldTransform.rotation}deg)`,
            opacity: node.effectiveOpacity,
            zIndex: node.element.layer + 10,
          }}
          className="absolute w-64 h-40 border border-dashed border-purple-400/70 bg-purple-500/5 rounded pointer-events-none flex items-start justify-start p-1"
        >
          <span className="text-[9px] font-mono bg-purple-600/80 text-white px-1 rounded">
            {node.element.type}: {node.element.name}
          </span>
        </div>
      ))}

      {/* Render Creative Elements (Text, Shape, Image) */}
      {overlayNodes.map((node) => {
        const el = elementMap.get(node.elementId);
        if (!el) return null;
        const isSelected = selectedSet.has(el.id);

        return (
          <div
            key={el.id}
            data-element-id={el.id}
            data-element-type={el.type}
            onPointerDown={(e) => startMove(e, el)}
            style={{
              left: "50%",
              top: "50%",
              transform: `translate(calc(-50% + ${node.worldTransform.x}px), calc(-50% + ${node.worldTransform.y}px)) scale(${node.worldTransform.scaleX}, ${node.worldTransform.scaleY}) rotate(${node.worldTransform.rotation}deg)`,
              opacity: node.opacity,
              zIndex: node.zIndex + 20,
            }}
            className={`absolute pointer-events-auto select-none ${
              el.locked ? "cursor-not-allowed" : "cursor-move"
            } ${isSelected ? "ring-2 ring-cyan-400 shadow-[0_0_16px_rgba(6,182,212,0.35)]" : "hover:ring-1 hover:ring-white/40"}`}
          >
            {el.type === "text" && (() => {
              const t = el as TextElement;
              return (
                <div
                  style={{
                    fontFamily: t.fontFamily,
                    fontSize: `${t.fontSize}px`,
                    fontWeight: t.fontWeight,
                    color: t.color,
                    backgroundColor: t.backgroundColor ?? "transparent",
                    textAlign: t.textAlign,
                    lineHeight: t.lineHeight,
                    letterSpacing: `${t.letterSpacing}px`,
                  }}
                  className="px-2 py-1 whitespace-pre-wrap min-w-[60px]"
                >
                  {t.text}
                </div>
              );
            })()}

            {el.type === "shape" && (() => {
              const s = el as ShapeElement;
              return (
                <svg width={s.width} height={s.height} className="block overflow-visible">
                  {s.shapeKind === "ellipse" ? (
                    <ellipse
                      cx={s.width / 2}
                      cy={s.height / 2}
                      rx={Math.max(1, s.width / 2 - s.strokeWidth / 2)}
                      ry={Math.max(1, s.height / 2 - s.strokeWidth / 2)}
                      fill={s.fill}
                      stroke={s.stroke ?? "none"}
                      strokeWidth={s.strokeWidth}
                    />
                  ) : (
                    <rect
                      x={s.strokeWidth / 2}
                      y={s.strokeWidth / 2}
                      width={Math.max(1, s.width - s.strokeWidth)}
                      height={Math.max(1, s.height - s.strokeWidth)}
                      rx={s.cornerRadius}
                      fill={s.fill}
                      stroke={s.stroke ?? "none"}
                      strokeWidth={s.strokeWidth}
                    />
                  )}
                </svg>
              );
            })()}

            {el.type === "image" && (() => {
              const img = el as ImageElement;
              const isMissing = !img.src || brokenImages.has(img.id);
              if (isMissing) {
                return (
                  <div className="w-48 h-32 rounded bg-zinc-900/90 border border-amber-500/40 flex flex-col items-center justify-center gap-1 text-amber-300 px-3 text-center">
                    <AlertTriangle className="w-4 h-4" />
                    <span className="text-[10px] font-mono">Missing Image Source</span>
                  </div>
                );
              }
              return (
                <img
                  src={img.src}
                  alt={img.name}
                  draggable={false}
                  onLoad={(e) => {
                    const el = e.currentTarget;
                    const nw = el.naturalWidth;
                    const nh = el.naturalHeight;
                    // Fit inside 320×240 canvas preview by default, preserving aspect ratio
                    const maxW = 320;
                    const maxH = 240;
                    const scale = Math.min(1, maxW / nw, maxH / nh);
                    const displayW = Math.round(nw * scale);
                    const displayH = Math.round(nh * scale);
                    if (!img.naturalWidth || !img.naturalHeight) {
                      onUpdateElement(img.id, {
                        naturalWidth: nw,
                        naturalHeight: nh,
                        width: displayW,
                        height: displayH,
                      } as Parameters<typeof onUpdateElement>[1], false);
                    }
                  }}
                  onError={() =>
                    setBrokenImages((prev) => new Set(prev).add(img.id))
                  }
                  style={{
                    width: img.naturalWidth
                      ? Math.round(img.naturalWidth * Math.min(1, 320 / img.naturalWidth, 240 / img.naturalHeight))
                      : undefined,
                    height: img.naturalHeight
                      ? Math.round(img.naturalHeight * Math.min(1, 320 / img.naturalWidth!, 240 / img.naturalHeight))
                      : undefined,
                    objectFit: img.fit ?? "contain",
                    display: "block",
                    maxWidth: 320,
                    maxHeight: 240,
                  }}
                />
              );
            })()}

            {/* Selection Handles (hidden when locked) */}
            {isSelected && !el.locked && (
              <>
                <div
                  onPointerDown={(e) => startResize(e, el)}
                  className="absolute -bottom-1.5 -right-1.5 w-3 h-3 rounded-full bg-cyan-400 border border-black cursor-nwse-resize"
                  title="Resize"
                />
                <div
                  onPointerDown={(e) => startRotate(e, el)}
                  className="absolute -top-6 left-1/2 -translate-x-1/2 w-4 h-4 rounded-full bg-[#0d1018] border border-cyan-400 flex items-center justify-center cursor-grab"
                  title="Rotate"
                >
                  <RotateCw className="w-2.5 h-2.5 text-cyan-300" />
                </div>
              </>
            )}

            {isSelected && el.locked && (
              <div className="absolute -top-5 left-0 px-1 py-0.5 rounded bg-amber-500/20 border border-amber-400/50 text-[9px] text-amber-300 font-mono flex items-center gap-1">
                <Lock className="w-2.5 h-2.5" />
                Locked
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
});
