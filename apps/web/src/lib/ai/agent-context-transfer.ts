import type { TimelineClip } from "@/types/editor";
import { sanitizeBundleFilename, writeLoupeFile } from "@/lib/loupe-bundle-fs";

export interface TimelineAgentContextInput {
  projectName?: string;
  currentTime: number;
  selectedClips: readonly TimelineClip[];
  range?: { start: number; end: number };
  screenshotRelPath?: string;
  screenshotAbsPath?: string | null;
  note?: string;
}

/**
 * Formats selected clips, timeline range, playhead, and captured frame path
 * into a structured, human- and CLI-readable context block.
 */
export function formatTimelineSelectionContext(input: TimelineAgentContextInput): string {
  const lines: string[] = [
    "[Loupe Timeline Context]",
    `playhead: ${input.currentTime.toFixed(2)}s`,
  ];

  if (input.range) {
    lines.push(
      `range: ${input.range.start.toFixed(2)}s - ${input.range.end.toFixed(2)}s (duration ${(input.range.end - input.range.start).toFixed(2)}s)`
    );
  }

  if (input.selectedClips.length > 0) {
    lines.push(`selected_clips (${input.selectedClips.length}):`);
    for (const c of input.selectedClips) {
      const end = c.start + c.duration;
      const extras: string[] = [];
      if (c.speed && c.speed !== 1) extras.push(`speed=${c.speed}x`);
      if (c.offset && c.offset > 0) extras.push(`offset=${c.offset.toFixed(2)}s`);
      if (c.effectConfig?.effectId) extras.push(`effectId=${c.effectConfig.effectId}`);
      if (c.textOverlay?.text) extras.push(`text=${JSON.stringify(c.textOverlay.text.slice(0, 60))}`);
      const extraStr = extras.length > 0 ? ` | ${extras.join(", ")}` : "";
      lines.push(
        `  - id=${c.id} | track=${c.trackId} | type=${c.type || "video"} | ${c.start.toFixed(2)}s-${end.toFixed(2)}s | name=${JSON.stringify(c.name)}${extraStr}`
      );
    }
  } else {
    lines.push("selected_clips: none");
  }

  if (input.screenshotAbsPath || input.screenshotRelPath) {
    lines.push(
      `frame_screenshot: ${input.screenshotRelPath || input.screenshotAbsPath}${
        input.screenshotAbsPath && input.screenshotRelPath
          ? ` (${input.screenshotAbsPath})`
          : ""
      }`
    );
  }

  if (input.note && input.note.trim()) {
    lines.push(`request: ${input.note.trim()}`);
  }

  return lines.join("\n");
}

function dataUrlToUint8Array(dataUrl: string): Uint8Array | null {
  const commaIdx = dataUrl.indexOf(",");
  if (commaIdx < 0) return null;
  const base64 = dataUrl.slice(commaIdx + 1);
  if (!base64) return null;
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

export async function saveDataUrlAttachmentToLoupe(
  dataUrl: string,
  label = "frame",
  projectId?: string
): Promise<{ relPath: string; absPath: string | null } | null> {
  const bytes = dataUrlToUint8Array(dataUrl);
  if (!bytes) return null;
  const ext = dataUrl.startsWith("data:image/png") ? "png" : "jpg";
  const relPath = `cache/attachments/${sanitizeBundleFilename(label, "frame")}_${Date.now()}.${ext}`;
  const absPath = await writeLoupeFile(relPath, bytes, projectId ? { projectId } : undefined);
  return { relPath, absPath };
}

export async function saveFileAttachmentToLoupe(
  file: Blob & { name?: string },
  projectId?: string
): Promise<{ relPath: string; absPath: string | null }> {
  const rawName = file.name || `pasted_${Date.now()}.png`;
  const safeName = sanitizeBundleFilename(rawName, "attachment.png");
  const relPath = `cache/attachments/${Date.now()}_${safeName}`;
  const absPath = await writeLoupeFile(relPath, file, projectId ? { projectId } : undefined);
  return { relPath, absPath };
}

export interface StageDrawHighlight {
  points?: ReadonlyArray<{ x: number; y: number }>;
  rectPct?: { xPct: number; yPct: number; wPct: number; hPct: number };
}

/**
 * Captures the entire live preview stage (video/images/canvases + visible text & caption overlays + optional Draw highlight)
 * into a single JPEG/PNG dataUrl so AI attachments match what the user actually sees on screen.
 */
export function captureStageCompositeDataUrl(
  stageEl: HTMLElement | null,
  options: {
    fallbackVideo?: HTMLVideoElement | null;
    draw?: StageDrawHighlight;
    maxWidth?: number;
    mimeType?: "image/jpeg" | "image/png";
  } = {}
): string | undefined {
  if (typeof document === "undefined") return undefined;
  const maxWidth = options.maxWidth ?? 960;
  const mimeType = options.mimeType ?? "image/jpeg";

  if (!stageEl) {
    const v = options.fallbackVideo;
    if (!v || v.videoWidth <= 0 || v.videoHeight <= 0) return undefined;
    const scale = Math.min(1, maxWidth / v.videoWidth);
    const cw = Math.max(1, Math.round(v.videoWidth * scale));
    const ch = Math.max(1, Math.round(v.videoHeight * scale));
    const c = document.createElement("canvas");
    c.width = cw;
    c.height = ch;
    const ctx = c.getContext("2d");
    if (!ctx) return undefined;
    ctx.drawImage(v, 0, 0, cw, ch);
    return c.toDataURL(mimeType, 0.86);
  }

  const stageRect = stageEl.getBoundingClientRect();
  if (stageRect.width <= 0 || stageRect.height <= 0) return undefined;

  const scale = Math.min(1, maxWidth / stageRect.width);
  const cw = Math.max(1, Math.round(stageRect.width * scale));
  const ch = Math.max(1, Math.round(stageRect.height * scale));
  const offscreen = document.createElement("canvas");
  offscreen.width = cw;
  offscreen.height = ch;
  const ctx = offscreen.getContext("2d");
  if (!ctx) return undefined;

  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, cw, ch);

  // 1. Draw all visible media & render canvases in DOM order
  const mediaEls = stageEl.querySelectorAll("video, img, canvas");
  mediaEls.forEach((el) => {
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) {
      return;
    }
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return;
    const dx = (r.left - stageRect.left) * scale;
    const dy = (r.top - stageRect.top) * scale;
    const dw = r.width * scale;
    const dh = r.height * scale;

    ctx.save();
    ctx.globalAlpha = Number(style.opacity) || 1;
    if (style.filter && style.filter !== "none") {
      ctx.filter = style.filter;
    }
    try {
      if (el instanceof HTMLVideoElement && el.videoWidth > 0) {
        ctx.drawImage(el, dx, dy, dw, dh);
      } else if (el instanceof HTMLImageElement && el.naturalWidth > 0) {
        ctx.drawImage(el, dx, dy, dw, dh);
      } else if (el instanceof HTMLCanvasElement && el.width > 0 && el.height > 0) {
        ctx.drawImage(el, dx, dy, dw, dh);
      }
    } catch {
      // ignore tainted media
    }
    ctx.restore();
  });

  // 2. Draw visible text & caption overlay boxes
  const textCandidates = stageEl.querySelectorAll<HTMLElement>("[data-text-overlay], [data-caption-overlay], span, p, div");
  const drawnTextBoxes = new Set<string>();
  textCandidates.forEach((el) => {
    if (el.children.length > 0) return;
    const text = (el.textContent || "").trim();
    if (!text) return;
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) {
      return;
    }
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return;
    const key = `${Math.round(r.left)}:${Math.round(r.top)}:${text}`;
    if (drawnTextBoxes.has(key)) return;
    drawnTextBoxes.add(key);

    const dx = (r.left - stageRect.left) * scale;
    const dy = (r.top - stageRect.top) * scale;
    const dw = r.width * scale;
    const dh = r.height * scale;

    ctx.save();
    ctx.globalAlpha = Number(style.opacity) || 1;
    const bg = style.backgroundColor;
    if (bg && bg !== "rgba(0, 0, 0, 0)" && bg !== "transparent") {
      ctx.fillStyle = bg;
      const radius = (parseFloat(style.borderRadius) || 0) * scale;
      if (radius > 0 && typeof ctx.roundRect === "function") {
        ctx.beginPath();
        ctx.roundRect(dx, dy, dw, dh, radius);
        ctx.fill();
      } else {
        ctx.fillRect(dx, dy, dw, dh);
      }
    }
    const fontSize = Math.max(8, (parseFloat(style.fontSize) || 16) * scale);
    ctx.font = `${style.fontStyle || "normal"} ${style.fontWeight || "600"} ${fontSize}px ${style.fontFamily || "Inter, sans-serif"}`;
    ctx.fillStyle = style.color || "#ffffff";
    ctx.textBaseline = "middle";
    const align = style.textAlign === "left" || style.textAlign === "right" ? style.textAlign : "center";
    ctx.textAlign = align;
    const tx = align === "left" ? dx + 4 : align === "right" ? dx + dw - 4 : dx + dw / 2;
    ctx.fillText(text, tx, dy + dh / 2, dw);
    ctx.restore();
  });

  // 3. Draw optional amber Draw highlight on top (filled region + bounding frame)
  if (options.draw?.points && options.draw.points.length > 1) {
    ctx.save();
    ctx.strokeStyle = "#fbbf24";
    ctx.fillStyle = "rgba(251, 191, 36, 0.22)";
    ctx.lineWidth = Math.max(3, Math.round(cw * 0.005));
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    let minX = 1;
    let minY = 1;
    let maxX = 0;
    let maxY = 0;
    options.draw.points.forEach((pt, idx) => {
      if (pt.x < minX) minX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y > maxY) maxY = pt.y;
      const px = pt.x * cw;
      const py = pt.y * ch;
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Dashed bounding box around the freehand selection for unambiguous spatial reference
    ctx.setLineDash([6, 4]);
    ctx.lineWidth = Math.max(1.5, Math.round(cw * 0.0025));
    ctx.strokeStyle = "rgba(251, 191, 36, 0.75)";
    ctx.strokeRect(minX * cw, minY * ch, Math.max(4, (maxX - minX) * cw), Math.max(4, (maxY - minY) * ch));
    ctx.restore();
  } else if (options.draw?.rectPct) {
    const { xPct, yPct, wPct, hPct } = options.draw.rectPct;
    ctx.save();
    ctx.strokeStyle = "#fbbf24";
    ctx.fillStyle = "rgba(251, 191, 36, 0.22)";
    ctx.lineWidth = Math.max(3, Math.round(cw * 0.005));
    ctx.fillRect((xPct / 100) * cw, (yPct / 100) * ch, (wPct / 100) * cw, (hPct / 100) * ch);
    ctx.strokeRect((xPct / 100) * cw, (yPct / 100) * ch, (wPct / 100) * cw, (hPct / 100) * ch);
    ctx.restore();
  }

  return offscreen.toDataURL(mimeType, 0.86);
}
