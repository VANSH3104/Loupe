import type { MatteBrushStroke } from "@/types/editor";

/** FNV-1a 32-bit hash, used to fingerprint stroke geometry cheaply. */
function fnv1a(hash: number, value: number): number {
  let h = hash ^ (value | 0);
  h = Math.imul(h, 0x01000193);
  return h >>> 0;
}

/**
 * Stable signature of a set of strokes: id, mode, scope, radius, softness,
 * timeRange and a hash of every point, so editing a point, moving a stroke in
 * time, or changing its scope always invalidates cached rasters.
 */
export function computeStrokeSignature(strokes: MatteBrushStroke[]): string {
  return strokes
    .map((s) => {
      let h = 0x811c9dc5;
      for (const pt of s.points) {
        h = fnv1a(h, Math.round(pt.x * 100000));
        h = fnv1a(h, Math.round(pt.y * 100000));
      }
      const range = s.timeRange ? `${s.timeRange[0]}-${s.timeRange[1]}` : "all";
      return `${s.id}:${s.mode}:${s.scope ?? "matte"}:${s.radius}:${s.softness}:${range}:${s.points.length}:${h.toString(16)}`;
    })
    .join("|");
}

export interface MatteEditHistoryEntry {
  strokes: MatteBrushStroke[];
}

/**
 * Nondestructive brush layer manager and rasterizer.
 * Encodes user add/remove/restore strokes into a neutral-gray (0.5) mask texture:
 *  - 0.5 (128): untouched (use AI matte)
 *  - > 0.5 (255): add to foreground
 *  - < 0.5 (0): remove from foreground
 */
export class MatteEditor {
  private brushLayers = new Map<string, { canvas: HTMLCanvasElement; lastSignature: string }>();
  private undoStack = new Map<string, MatteBrushStroke[][]>();
  private redoStack = new Map<string, MatteBrushStroke[][]>();

  /** Drops cached brush rasters of one clip (or all clips). */
  releaseBrushLayers(clipId?: string): void {
    if (clipId === undefined) {
      this.brushLayers.clear();
      return;
    }
    const prefix = `${clipId}:`;
    for (const key of Array.from(this.brushLayers.keys())) {
      if (key.startsWith(prefix)) this.brushLayers.delete(key);
    }
  }

  pushHistory(clipId: string, prevStrokes: MatteBrushStroke[]): void {
    const stack = this.undoStack.get(clipId) ?? [];
    stack.push(prevStrokes.map((s) => ({ ...s, points: s.points.map((p) => ({ ...p })) })));
    if (stack.length > 40) stack.shift();
    this.undoStack.set(clipId, stack);
    this.redoStack.set(clipId, []);
  }

  canUndo(clipId: string): boolean {
    return (this.undoStack.get(clipId)?.length ?? 0) > 0;
  }

  canRedo(clipId: string): boolean {
    return (this.redoStack.get(clipId)?.length ?? 0) > 0;
  }

  undo(clipId: string, currentStrokes: MatteBrushStroke[]): MatteBrushStroke[] | null {
    const stack = this.undoStack.get(clipId);
    if (!stack || stack.length === 0) return null;
    const prev = stack.pop()!;
    const redo = this.redoStack.get(clipId) ?? [];
    redo.push(currentStrokes.map((s) => ({ ...s, points: s.points.map((p) => ({ ...p })) })));
    this.redoStack.set(clipId, redo);
    return prev;
  }

  redo(clipId: string, currentStrokes: MatteBrushStroke[]): MatteBrushStroke[] | null {
    const redo = this.redoStack.get(clipId);
    if (!redo || redo.length === 0) return null;
    const next = redo.pop()!;
    const undo = this.undoStack.get(clipId) ?? [];
    undo.push(currentStrokes.map((s) => ({ ...s, points: s.points.map((p) => ({ ...p })) })));
    this.undoStack.set(clipId, undo);
    return next;
  }

  rasterizeBrushLayer(
    strokes: MatteBrushStroke[],
    width: number,
    height: number,
    timeSec: number,
    layerKey = "default",
    clipId = "__global__"
  ): HTMLCanvasElement | null {
    const activeStrokes = strokes.filter(
      (s) =>
        s.points.length > 0 &&
        (!s.timeRange || (timeSec >= s.timeRange[0] && timeSec <= s.timeRange[1]))
    );
    if (activeStrokes.length === 0) return null;

    // Keyed per clip AND scope so two clips (or two scopes) never share a raster.
    const key = `${clipId}:${layerKey}`;
    let layer = this.brushLayers.get(key);
    if (!layer) {
      layer = { canvas: document.createElement("canvas"), lastSignature: "" };
      this.brushLayers.set(key, layer);
    }
    const canvas = layer.canvas;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      layer.lastSignature = "";
    }

    const sig = `${width}x${height}:${computeStrokeSignature(activeStrokes)}`;
    if (sig === layer.lastSignature) {
      return canvas;
    }
    layer.lastSignature = sig;

    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    // Neutral gray (128) = no modification to AI matte
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = "rgb(128,128,128)";
    ctx.fillRect(0, 0, width, height);

    const minDim = Math.min(width, height);
    for (const stroke of activeStrokes) {
      const rPx = Math.max(2, stroke.radius * minDim);
      const rgb =
        stroke.mode === "add"
          ? "255,255,255"
          : stroke.mode === "remove"
          ? "0,0,0"
          : "128,128,128";

      ctx.save();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.lineWidth = rPx * 2;
      ctx.strokeStyle = `rgb(${rgb})`;
      ctx.fillStyle = `rgb(${rgb})`;
      // Restore paints crisp neutral gray (128) so it cleanly resets add/remove back to the AI matte;
      // Add/Remove use soft shadowBlur for smooth feathered edges.
      if (stroke.mode !== "restore" && stroke.softness > 0.05) {
        ctx.shadowColor = `rgb(${rgb})`;
        ctx.shadowBlur = Math.max(1, rPx * stroke.softness * 0.65);
      }

      if (stroke.points.length === 1) {
        const pt = stroke.points[0];
        ctx.beginPath();
        ctx.arc(pt.x * width, pt.y * height, rPx, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.moveTo(stroke.points[0].x * width, stroke.points[0].y * height);
        for (let i = 1; i < stroke.points.length; i++) {
          ctx.lineTo(stroke.points[i].x * width, stroke.points[i].y * height);
        }
        ctx.stroke();
      }
      ctx.restore();
    }

    return canvas;
  }
}
