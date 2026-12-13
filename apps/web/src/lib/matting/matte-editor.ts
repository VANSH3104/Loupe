import type { MatteBrushStroke } from "@/types/editor";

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
  private brushCanvas: HTMLCanvasElement | null = null;
  private lastSignature = "";
  private undoStack = new Map<string, MatteBrushStroke[][]>();
  private redoStack = new Map<string, MatteBrushStroke[][]>();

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
    timeSec: number
  ): HTMLCanvasElement | null {
    const activeStrokes = strokes.filter(
      (s) =>
        s.points.length > 0 &&
        (!s.timeRange || (timeSec >= s.timeRange[0] && timeSec <= s.timeRange[1]))
    );
    if (activeStrokes.length === 0) return null;

    if (!this.brushCanvas) {
      this.brushCanvas = document.createElement("canvas");
    }
    if (this.brushCanvas.width !== width || this.brushCanvas.height !== height) {
      this.brushCanvas.width = width;
      this.brushCanvas.height = height;
      this.lastSignature = "";
    }

    const sig = `${width}x${height}:${activeStrokes
      .map((s) => `${s.id}:${s.mode}:${s.points.length}:${s.radius}:${s.softness}`)
      .join("|")}`;
    if (sig === this.lastSignature) {
      return this.brushCanvas;
    }
    this.lastSignature = sig;

    const ctx = this.brushCanvas.getContext("2d");
    if (!ctx) return null;

    // Neutral gray (128) = no modification to AI matte
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = "rgb(128,128,128)";
    ctx.fillRect(0, 0, width, height);

    const minDim = Math.min(width, height);
    for (const stroke of activeStrokes) {
      const rPx = Math.max(2, stroke.radius * minDim);
      const color =
        stroke.mode === "add"
          ? "255,255,255"
          : stroke.mode === "remove"
          ? "0,0,0"
          : "128,128,128";

      for (let i = 0; i < stroke.points.length; i++) {
        const pt = stroke.points[i];
        const cx = pt.x * width;
        const cy = pt.y * height;

        if (stroke.softness > 0.05) {
          const innerR = rPx * (1 - stroke.softness * 0.85);
          const grad = ctx.createRadialGradient(cx, cy, innerR, cx, cy, rPx);
          grad.addColorStop(0, `rgba(${color},1)`);
          grad.addColorStop(1, `rgba(${color},0)`);
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(cx, cy, rPx, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillStyle = `rgb(${color})`;
          ctx.beginPath();
          ctx.arc(cx, cy, rPx, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    return this.brushCanvas;
  }
}
