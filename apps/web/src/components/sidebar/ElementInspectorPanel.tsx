import {
  ArrowDown,
  ArrowUp,
  Copy,
  Eye,
  EyeOff,
  Lock,
  Trash2,
  Ungroup,
  Unlock,
  X,
} from "lucide-react";
import type {
  CompositionElement,
  CreativeElement,
  ImageElement,
  ShapeElement,
  ShapeKind,
  TextElement,
} from "@/lib/elements";

export interface ElementInspectorPanelProps {
  element: CreativeElement;
  allElements: readonly CreativeElement[];
  onUpdateElement: (id: string, patch: Partial<CreativeElement>, recordUndo?: boolean) => void;
  onDeleteElement: (id: string) => void;
  onDuplicateElement: (id: string) => void;
  onUngroupElement: (groupId: string) => void;
  onReparentElement: (elementId: string, newParentId: string | null) => void;
  onReorderElement: (elementId: string, deltaLayer: number) => void;
  onClose?: () => void;
}

export function ElementInspectorPanel({
  element,
  allElements,
  onUpdateElement,
  onDeleteElement,
  onDuplicateElement,
  onUngroupElement,
  onReparentElement,
  onReorderElement,
  onClose,
}: ElementInspectorPanelProps) {
  const containers = allElements.filter(
    (e) => (e.type === "group" || e.type === "composition") && e.id !== element.id
  );
  const children = allElements.filter((e) => e.parentId === element.id);
  const disabled = element.locked;

  return (
    <div className="w-full h-full flex flex-col bg-[#11131b] text-slate-200 overflow-y-auto">
      {/* Header */}
      <div className="h-10 px-3 border-b border-[#1f2230] flex items-center justify-between bg-[#0e1017] shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300 text-[10px] font-mono uppercase">
            {element.type}
          </span>
          <span className="text-xs font-semibold truncate">{element.name}</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onUpdateElement(element.id, { locked: !element.locked }, true)}
            className="p-1 rounded hover:bg-white/10 cursor-pointer"
            title={element.locked ? "Unlock" : "Lock"}
          >
            {element.locked ? (
              <Lock className="w-3.5 h-3.5 text-amber-400" />
            ) : (
              <Unlock className="w-3.5 h-3.5 text-slate-400" />
            )}
          </button>
          <button
            type="button"
            onClick={() => onUpdateElement(element.id, { enabled: !element.enabled }, true)}
            className="p-1 rounded hover:bg-white/10 cursor-pointer"
            title={element.enabled ? "Disable" : "Enable"}
          >
            {element.enabled ? (
              <Eye className="w-3.5 h-3.5 text-slate-300" />
            ) : (
              <EyeOff className="w-3.5 h-3.5 text-slate-500" />
            )}
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
              title="Close Inspector"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className="p-3 space-y-4 text-xs">
        {/* Identity & Layer */}
        <div className="space-y-2">
          <label className="block text-[10px] font-mono uppercase text-slate-400">Name</label>
          <input
            type="text"
            disabled={disabled}
            value={element.name}
            onChange={(e) => onUpdateElement(element.id, { name: e.target.value }, true)}
            className="w-full px-2 py-1.5 rounded bg-[#0c0e14] border border-white/10 text-white disabled:opacity-50"
          />
          <div className="flex items-center justify-between gap-2 pt-1">
            <span className="text-[10px] font-mono text-slate-400">Layer: {element.layer}</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={disabled}
                onClick={() => onReorderElement(element.id, 1)}
                className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 disabled:opacity-40 cursor-pointer"
                title="Bring Forward"
              >
                <ArrowUp className="w-3 h-3" />
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() => onReorderElement(element.id, -1)}
                className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 disabled:opacity-40 cursor-pointer"
                title="Send Backward"
              >
                <ArrowDown className="w-3 h-3" />
              </button>
            </div>
          </div>
        </div>

        {/* Common Transform & Opacity */}
        <div className="space-y-2 border-t border-white/10 pt-3">
          <div className="text-[10px] font-mono uppercase text-slate-400">Transform & Opacity</div>
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="text-[10px] text-slate-400">X</span>
              <input
                type="number"
                disabled={disabled}
                value={element.transform.x}
                onChange={(e) =>
                  onUpdateElement(
                    element.id,
                    { transform: { ...element.transform, x: Number(e.target.value) || 0 } },
                    true
                  )
                }
                className="w-full px-2 py-1 rounded bg-[#0c0e14] border border-white/10 disabled:opacity-50"
              />
            </label>
            <label className="block">
              <span className="text-[10px] text-slate-400">Y</span>
              <input
                type="number"
                disabled={disabled}
                value={element.transform.y}
                onChange={(e) =>
                  onUpdateElement(
                    element.id,
                    { transform: { ...element.transform, y: Number(e.target.value) || 0 } },
                    true
                  )
                }
                className="w-full px-2 py-1 rounded bg-[#0c0e14] border border-white/10 disabled:opacity-50"
              />
            </label>
          </div>
          <label className="block">
            <div className="flex justify-between text-[10px] text-slate-400 mb-1">
              <span>Opacity</span>
              <span>{Math.round(element.opacity * 100)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              disabled={disabled}
              value={element.opacity}
              onChange={(e) =>
                onUpdateElement(element.id, { opacity: Number(e.target.value) }, true)
              }
              className="w-full accent-indigo-500"
            />
          </label>
        </div>

        {/* TEXT INSPECTOR */}
        {element.type === "text" && (() => {
          const t = element as TextElement;
          return (
            <div className="space-y-2.5 border-t border-white/10 pt-3">
              <div className="text-[10px] font-mono uppercase text-amber-300">Text Properties</div>
              <textarea
                rows={3}
                disabled={disabled}
                value={t.text}
                onChange={(e) =>
                  onUpdateElement(element.id, { text: e.target.value } as Partial<TextElement>, true)
                }
                className="w-full px-2 py-1.5 rounded bg-[#0c0e14] border border-white/10 text-white disabled:opacity-50"
              />
              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="text-[10px] text-slate-400">Font Size</span>
                  <input
                    type="number"
                    min={8}
                    max={240}
                    disabled={disabled}
                    value={t.fontSize}
                    onChange={(e) =>
                      onUpdateElement(
                        element.id,
                        { fontSize: Math.max(8, Number(e.target.value) || 16) } as Partial<TextElement>,
                        true
                      )
                    }
                    className="w-full px-2 py-1 rounded bg-[#0c0e14] border border-white/10"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] text-slate-400">Color</span>
                  <input
                    type="color"
                    disabled={disabled}
                    value={t.color}
                    onChange={(e) =>
                      onUpdateElement(element.id, { color: e.target.value } as Partial<TextElement>, true)
                    }
                    className="w-full h-7 rounded bg-[#0c0e14] border border-white/10"
                  />
                </label>
              </div>
              <label className="block">
                <span className="text-[10px] text-slate-400">Font Family</span>
                <select
                  disabled={disabled}
                  value={t.fontFamily}
                  onChange={(e) =>
                    onUpdateElement(
                      element.id,
                      { fontFamily: e.target.value } as Partial<TextElement>,
                      true
                    )
                  }
                  className="w-full px-2 py-1 rounded bg-[#0c0e14] border border-white/10"
                >
                  <option value="Inter">Inter</option>
                  <option value="Georgia">Georgia</option>
                  <option value="monospace">Monospace</option>
                  <option value="system-ui">System UI</option>
                </select>
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Alignment</span>
                <select
                  disabled={disabled}
                  value={t.textAlign}
                  onChange={(e) =>
                    onUpdateElement(
                      element.id,
                      { textAlign: e.target.value as TextElement["textAlign"] } as Partial<TextElement>,
                      true
                    )
                  }
                  className="w-full px-2 py-1 rounded bg-[#0c0e14] border border-white/10"
                >
                  <option value="left">Left</option>
                  <option value="center">Center</option>
                  <option value="right">Right</option>
                </select>
              </label>
            </div>
          );
        })()}

        {/* SHAPE INSPECTOR */}
        {element.type === "shape" && (() => {
          const s = element as ShapeElement;
          return (
            <div className="space-y-2.5 border-t border-white/10 pt-3">
              <div className="text-[10px] font-mono uppercase text-indigo-300">Shape Properties</div>
              <label className="block">
                <span className="text-[10px] text-slate-400">Shape Type</span>
                <select
                  disabled={disabled}
                  value={s.shapeKind}
                  onChange={(e) =>
                    onUpdateElement(
                      element.id,
                      { shapeKind: e.target.value as ShapeKind } as Partial<ShapeElement>,
                      true
                    )
                  }
                  className="w-full px-2 py-1 rounded bg-[#0c0e14] border border-white/10"
                >
                  <option value="rectangle">Rectangle</option>
                  <option value="ellipse">Circle / Ellipse</option>
                </select>
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="text-[10px] text-slate-400">Width</span>
                  <input
                    type="number"
                    min={8}
                    disabled={disabled}
                    value={s.width}
                    onChange={(e) =>
                      onUpdateElement(
                        element.id,
                        { width: Math.max(8, Number(e.target.value) || 8) } as Partial<ShapeElement>,
                        true
                      )
                    }
                    className="w-full px-2 py-1 rounded bg-[#0c0e14] border border-white/10"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] text-slate-400">Height</span>
                  <input
                    type="number"
                    min={8}
                    disabled={disabled}
                    value={s.height}
                    onChange={(e) =>
                      onUpdateElement(
                        element.id,
                        { height: Math.max(8, Number(e.target.value) || 8) } as Partial<ShapeElement>,
                        true
                      )
                    }
                    className="w-full px-2 py-1 rounded bg-[#0c0e14] border border-white/10"
                  />
                </label>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <label className="block">
                  <span className="text-[10px] text-slate-400">Fill</span>
                  <input
                    type="color"
                    disabled={disabled}
                    value={s.fill}
                    onChange={(e) =>
                      onUpdateElement(element.id, { fill: e.target.value } as Partial<ShapeElement>, true)
                    }
                    className="w-full h-7 rounded bg-[#0c0e14] border border-white/10"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] text-slate-400">Stroke</span>
                  <input
                    type="color"
                    disabled={disabled}
                    value={s.stroke ?? "#ffffff"}
                    onChange={(e) =>
                      onUpdateElement(element.id, { stroke: e.target.value } as Partial<ShapeElement>, true)
                    }
                    className="w-full h-7 rounded bg-[#0c0e14] border border-white/10"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] text-slate-400">Stroke W</span>
                  <input
                    type="number"
                    min={0}
                    max={40}
                    disabled={disabled}
                    value={s.strokeWidth}
                    onChange={(e) =>
                      onUpdateElement(
                        element.id,
                        { strokeWidth: Math.max(0, Number(e.target.value) || 0) } as Partial<ShapeElement>,
                        true
                      )
                    }
                    className="w-full px-2 py-1 rounded bg-[#0c0e14] border border-white/10"
                  />
                </label>
              </div>
            </div>
          );
        })()}

        {/* IMAGE INSPECTOR */}
        {element.type === "image" && (() => {
          const img = element as ImageElement;
          return (
            <div className="space-y-2.5 border-t border-white/10 pt-3">
              <div className="text-[10px] font-mono uppercase text-emerald-300">Image Properties</div>
              <label className="block">
                <span className="text-[10px] text-slate-400">Source URL / Path</span>
                <input
                  type="text"
                  disabled={disabled}
                  value={img.src ?? ""}
                  onChange={(e) =>
                    onUpdateElement(element.id, { src: e.target.value } as Partial<ImageElement>, true)
                  }
                  placeholder="https://... or /path/to/image.png"
                  className="w-full px-2 py-1 rounded bg-[#0c0e14] border border-white/10"
                />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-400">Fit Mode</span>
                <select
                  disabled={disabled}
                  value={img.fit}
                  onChange={(e) =>
                    onUpdateElement(
                      element.id,
                      { fit: e.target.value as ImageElement["fit"] } as Partial<ImageElement>,
                      true
                    )
                  }
                  className="w-full px-2 py-1 rounded bg-[#0c0e14] border border-white/10"
                >
                  <option value="contain">Contain</option>
                  <option value="cover">Cover</option>
                  <option value="fill">Fill</option>
                </select>
              </label>
            </div>
          );
        })()}

        {/* GROUP / COMPOSITION INSPECTOR */}
        {(element.type === "group" || element.type === "composition") && (() => {
          const comp = element.type === "composition" ? (element as CompositionElement) : null;
          return (
            <div className="space-y-2.5 border-t border-white/10 pt-3">
              <div className="text-[10px] font-mono uppercase text-purple-300">
                {element.type === "composition" ? "Composition" : "Group"} Children ({children.length})
              </div>
              {comp && (
                <div className="grid grid-cols-3 gap-1.5 text-[10px] text-slate-400">
                  <span>{comp.width}x{comp.height}</span>
                  <span>{comp.fps} fps</span>
                </div>
              )}
              {children.length > 0 && (
                <ul className="space-y-1">
                  {children.map((ch) => (
                    <li
                      key={ch.id}
                      className="flex items-center justify-between px-2 py-1 rounded bg-white/5"
                    >
                      <span className="truncate">{ch.name}</span>
                      <button
                        type="button"
                        onClick={() => onReparentElement(ch.id, null)}
                        className="text-[10px] text-slate-400 hover:text-white cursor-pointer"
                      >
                        Remove
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {element.type === "group" && (
                <button
                  type="button"
                  onClick={() => onUngroupElement(element.id)}
                  className="w-full py-1.5 rounded bg-purple-500/20 hover:bg-purple-500/30 text-purple-200 flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Ungroup className="w-3.5 h-3.5" />
                  Ungroup
                </button>
              )}
            </div>
          );
        })()}

        {/* Parent Container Assignment */}
        {containers.length > 0 && (
          <div className="space-y-1 border-t border-white/10 pt-3">
            <label className="block text-[10px] font-mono uppercase text-slate-400">
              Parent Container
            </label>
            <select
              disabled={disabled}
              value={element.parentId ?? ""}
              onChange={(e) => onReparentElement(element.id, e.target.value || null)}
              className="w-full px-2 py-1 rounded bg-[#0c0e14] border border-white/10"
            >
              <option value="">None (Root)</option>
              {containers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.type})
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Footer Actions */}
        <div className="flex items-center gap-2 border-t border-white/10 pt-3">
          <button
            type="button"
            onClick={() => onDuplicateElement(element.id)}
            className="flex-1 py-1.5 rounded bg-white/5 hover:bg-white/10 flex items-center justify-center gap-1 cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" />
            Duplicate
          </button>
          <button
            type="button"
            onClick={() => onDeleteElement(element.id)}
            className="flex-1 py-1.5 rounded bg-red-500/15 hover:bg-red-500/25 text-red-300 flex items-center justify-center gap-1 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Delete
          </button>
        </div>
      </div>
    </div>
  );
}
