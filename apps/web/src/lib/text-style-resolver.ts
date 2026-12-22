import type { TimelineClip } from "@/types/editor";
import type { CharEffectFrame, CharParticle } from "@/lib/text-effect-runner";

/**
 * Single source of truth for text and caption sizing/styling shared by the
 * live preview (VideoPlayer, DOM) and export (UnifiedWebGLCompositor, canvas).
 *
 * All lengths authored on text overlays (fontSize, outline, shadow, animation
 * offsets, custom effect x/y/blur/particles) are in "reference pixels" for a
 * 720px-tall stage. Both renderers multiply by `textStageScale(stageHeight)`
 * where stageHeight is the rendered stage height in that renderer's pixels
 * (the measured preview stage in VideoPlayer, the output height in export).
 */

export const TEXT_REFERENCE_HEIGHT = 720;
/** Authored fontSize -> reference px. */
export const TEXT_FONT_SCALE = 0.48;
/** Minimum font size in reference px (scaled with the stage like everything else). */
export const TEXT_MIN_FONT_PX = 14;

export const TEXT_OVERLAY_DEFAULTS = {
  fontSize: 48,
  fontFamily: "Inter, sans-serif",
  fontWeight: 700,
  color: "#ffffff",
  lineHeight: 1.15,
  backgroundRadius: 6,
  shadowColor: "rgba(0,0,0,0.85)",
  shadowBlur: 12,
  shadowOffsetX: 0,
  shadowOffsetY: 2,
} as const;

type TextOverlay = NonNullable<TimelineClip["textOverlay"]>;

export function textStageScale(stageHeight: number): number {
  if (!Number.isFinite(stageHeight) || stageHeight <= 0) return 1;
  return Math.max(0.25, stageHeight / TEXT_REFERENCE_HEIGHT);
}

/** Font size in stage pixels for an authored fontSize. Not rounded, so preview and export match at any resolution. */
export function resolveTextFontSizePx(fontSize: number | undefined, stageHeight: number): number {
  const authored =
    typeof fontSize === "number" && Number.isFinite(fontSize) && fontSize > 0
      ? fontSize
      : TEXT_OVERLAY_DEFAULTS.fontSize;
  return Math.max(TEXT_MIN_FONT_PX, authored * TEXT_FONT_SCALE) * textStageScale(stageHeight);
}

export interface TextShadowLayer {
  offsetXPx: number;
  offsetYPx: number;
  blurPx: number;
  color: string;
}

export interface ResolvedTextStyle {
  fontSize: number;
  fontFamily: string;
  fontWeight: string;
  italic: boolean;
  fontString: string;
  color: string;
  textAlign: CanvasTextAlign;
  letterSpacingPx: number;
  lineHeightPx: number;
  /** Anchor of the text block in stage px (horizontal per textAlign, vertical = block center). */
  baseX: number;
  baseY: number;
  scaleFactor: number;
  padX: number;
  padY: number;
  backgroundColor: string | null;
  backgroundRadiusPx: number;
  /**
   * Stroke width to use for both canvas `lineWidth` (stroke then fill) and CSS
   * `-webkit-text-stroke` with `paint-order: stroke fill`; either shows
   * outlineWidth * scale px outside the glyph.
   */
  outlineWidthPx: number;
  outlineColor: string;
  shadow: TextShadowLayer;
  /** CSS text-shadow string for the same shadow (preview). */
  shadowCss: string;
  opacity: number;
  blendMode: string;
}

function finiteOr(v: unknown, fallback: number): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

export function resolveTextStyle(
  overlay: TextOverlay,
  stageWidth: number,
  stageHeight: number
): ResolvedTextStyle {
  const scaleFactor = textStageScale(stageHeight);
  const fontSize = resolveTextFontSizePx(overlay.fontSize, stageHeight);
  const fontFamily = overlay.fontFamily || TEXT_OVERLAY_DEFAULTS.fontFamily;
  const fontWeight = String(finiteOr(overlay.fontWeight, TEXT_OVERLAY_DEFAULTS.fontWeight));
  const italic = Boolean(overlay.italic);
  const fontString = `${italic ? "italic " : ""}${fontWeight} ${fontSize}px ${fontFamily}`;
  const textAlign: CanvasTextAlign = overlay.textAlign || "center";

  // Optional free placement (percent of stage) written by agents/MCP.
  const loose: Record<string, unknown> = overlay;
  const xPct = typeof loose.x === "number" && Number.isFinite(loose.x) ? loose.x : null;
  const yPct = typeof loose.y === "number" && Number.isFinite(loose.y) ? loose.y : null;
  const sideInset = 24 * scaleFactor;

  const baseX =
    xPct !== null
      ? (xPct / 100) * stageWidth
      : textAlign === "left"
        ? sideInset
        : textAlign === "right"
          ? stageWidth - sideInset
          : stageWidth / 2;

  const baseY =
    yPct !== null
      ? (yPct / 100) * stageHeight
      : overlay.position === "top" || overlay.position === "top-center"
        ? stageHeight * 0.14
        : overlay.position === "center"
          ? stageHeight * 0.5
          : stageHeight * 0.86;

  const shadow: TextShadowLayer = {
    offsetXPx: finiteOr(overlay.shadowOffsetX, TEXT_OVERLAY_DEFAULTS.shadowOffsetX) * scaleFactor,
    offsetYPx: finiteOr(overlay.shadowOffsetY, TEXT_OVERLAY_DEFAULTS.shadowOffsetY) * scaleFactor,
    blurPx: Math.max(0, finiteOr(overlay.shadowBlur, TEXT_OVERLAY_DEFAULTS.shadowBlur)) * scaleFactor,
    color: overlay.shadowColor || TEXT_OVERLAY_DEFAULTS.shadowColor,
  };

  return {
    fontSize,
    fontFamily,
    fontWeight,
    italic,
    fontString,
    color: overlay.color || TEXT_OVERLAY_DEFAULTS.color,
    textAlign,
    letterSpacingPx: finiteOr(overlay.letterSpacing, 0) * fontSize,
    lineHeightPx: fontSize * finiteOr(overlay.lineHeight, TEXT_OVERLAY_DEFAULTS.lineHeight),
    baseX,
    baseY,
    scaleFactor,
    padX: fontSize * 0.45,
    padY: fontSize * 0.25,
    backgroundColor: isVisibleColor(overlay.backgroundColor) ? (overlay.backgroundColor ?? null) : null,
    backgroundRadiusPx: Math.max(0, finiteOr(overlay.backgroundRadius, TEXT_OVERLAY_DEFAULTS.backgroundRadius)) * scaleFactor,
    outlineWidthPx: Math.max(0, finiteOr(overlay.outlineWidth, 0)) * 2 * scaleFactor,
    outlineColor: overlay.outlineColor || "#000000",
    shadow,
    shadowCss: formatTextShadowCss([shadow]),
    opacity: Math.max(0, Math.min(1, finiteOr(overlay.opacity, 1))),
    blendMode: overlay.blendMode || "normal",
  };
}

/** True unless the color is empty, "transparent" or has zero alpha. */
export function isVisibleColor(color: string | undefined | null): boolean {
  if (!color) return false;
  const c = color.trim().toLowerCase();
  if (!c || c === "transparent" || c === "none") return false;
  const rgba = /^(?:rgba|hsla)\(([^)]*)\)$/.exec(c);
  if (rgba) {
    const parts = rgba[1].split(/[\s,/]+/).filter(Boolean);
    if (parts.length >= 4) {
      const a = parts[3].endsWith("%") ? parseFloat(parts[3]) / 100 : parseFloat(parts[3]);
      return !(Number.isFinite(a) && a <= 0);
    }
    return true;
  }
  const hex8 = /^#([0-9a-f]{8})$/.exec(c);
  if (hex8) return hex8[1].slice(6) !== "00";
  const hex4 = /^#([0-9a-f]{4})$/.exec(c);
  if (hex4) return hex4[1][3] !== "0";
  return true;
}

export function formatTextShadowCss(layers: readonly TextShadowLayer[]): string {
  return layers
    .map((l) => `${round2(l.offsetXPx)}px ${round2(l.offsetYPx)}px ${round2(l.blurPx)}px ${l.color}`)
    .join(", ");
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

/**
 * Parses a CSS text-shadow list ("2px 4px 6px red, 0 0 8px rgba(0,0,0,.5)")
 * authored in reference px, returning layers scaled to stage px. Lengths may
 * omit the unit when zero; blur is optional; color may lead or trail.
 */
export function parseTextShadowCss(css: string | undefined, scale = 1): TextShadowLayer[] {
  if (!css || !css.trim() || css.trim() === "none") return [];
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < css.length; i++) {
    const ch = css[i];
    if (ch === "(") depth++;
    else if (ch === ")") depth = Math.max(0, depth - 1);
    else if (ch === "," && depth === 0) {
      parts.push(css.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(css.slice(start).trim());

  const out: TextShadowLayer[] = [];
  for (const part of parts) {
    if (!part) continue;
    const tokens: string[] = [];
    let buf = "";
    let d = 0;
    for (const ch of part) {
      if (ch === "(") d++;
      if (ch === ")") d--;
      if (/\s/.test(ch) && d === 0) {
        if (buf) tokens.push(buf);
        buf = "";
      } else buf += ch;
    }
    if (buf) tokens.push(buf);
    const lengths: number[] = [];
    const colorTokens: string[] = [];
    for (const t of tokens) {
      const m = /^(-?\d*\.?\d+)(px)?$/.exec(t);
      if (m && lengths.length < 3) lengths.push(parseFloat(m[1]));
      else colorTokens.push(t);
    }
    if (lengths.length < 2) continue;
    out.push({
      offsetXPx: lengths[0] * scale,
      offsetYPx: lengths[1] * scale,
      blurPx: Math.max(0, lengths[2] ?? 0) * scale,
      color: colorTokens.join(" ") || "rgba(0,0,0,0.65)",
    });
  }
  return out;
}

export interface TextAnimationOffsets {
  translateX?: number;
  translateY?: number;
  blurPx?: number;
  glitchOffsetPx?: number;
}

/** Scales the pixel outputs of evaluateTextAnimation (authored in reference px) to stage px. */
export function scaleTextAnimationOffsets(anim: TextAnimationOffsets, scale: number) {
  return {
    translateXPx: finiteOr(anim.translateX, 0) * scale,
    translateYPx: finiteOr(anim.translateY, 0) * scale,
    blurPx: Math.max(0, finiteOr(anim.blurPx, 0)) * scale,
    glitchOffsetPx: finiteOr(anim.glitchOffsetPx, 0) * scale,
  };
}

export interface ResolvedParticle {
  /** Center offset from the glyph center, stage px. */
  dxPx: number;
  dyPx: number;
  widthPx: number;
  heightPx: number;
  /** Rotation in degrees (squares are drawn as tilted diamonds). */
  rotationDeg: number;
  shape: "circle" | "spark" | "square";
  color: string;
  opacity: number;
}

export function resolveParticle(pt: CharParticle, scale: number): ResolvedParticle {
  const size = Math.max(0.5, finiteOr(pt.size, 2)) * scale;
  const shape = pt.shape ?? "circle";
  return {
    dxPx: finiteOr(pt.dx, 0) * scale,
    dyPx: finiteOr(pt.dy, 0) * scale,
    widthPx: size,
    heightPx: shape === "spark" ? size * 1.8 : size,
    rotationDeg: shape === "square" ? 25 : 0,
    shape,
    color: pt.color || "#ffffff",
    opacity: Math.max(0, Math.min(1, finiteOr(pt.opacity, 1))),
  };
}

export interface ResolvedCharFrame {
  xPx: number;
  yPx: number;
  scale: number;
  rotateDeg: number;
  opacity: number;
  blurPx: number;
  color: string | null;
  /** Same semantics as ResolvedTextStyle.outlineWidthPx; null = use the overlay outline. */
  strokeWidthPx: number | null;
  strokeColor: string;
  shadows: TextShadowLayer[];
  particles: ResolvedParticle[];
}

/** Resolves a custom text effect per-character frame (reference px) into stage px for either renderer. */
export function resolveCharEffectFrame(frame: CharEffectFrame | undefined, scale: number): ResolvedCharFrame {
  const f = frame ?? {};
  const sw = finiteOr(f.strokeWidth, 0);
  return {
    xPx: finiteOr(f.x, 0) * scale,
    yPx: finiteOr(f.y, 0) * scale,
    scale: finiteOr(f.scale, 1),
    rotateDeg: finiteOr(f.rotate, 0),
    opacity: Math.max(0, Math.min(1, finiteOr(f.opacity, 1))),
    blurPx: Math.max(0, finiteOr(f.blur, 0)) * scale,
    color: f.color ?? null,
    strokeWidthPx: sw > 0 ? sw * 2 * scale : null,
    strokeColor: f.strokeColor || "#000000",
    shadows: parseTextShadowCss(f.textShadow, scale),
    particles: (f.particles ?? []).map((p) => resolveParticle(p, scale)),
  };
}

// ---------------------------------------------------------------------------
// Captions
// ---------------------------------------------------------------------------

export interface CaptionStyleInput {
  id: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  color: string;
  highlightColor: string;
  backgroundColor: string;
  outlineColor: string;
  position: "bottom" | "center" | "top";
  uppercase?: boolean;
  highlightMode?: "none" | "current-word" | "keywords";
  backgroundMode?: "none" | "box" | "highlighter" | "outline";
}

export interface ResolvedCaptionStyle {
  fontSizePx: number;
  fontString: string;
  color: string;
  highlightColor: string;
  outlineColor: string;
  /** Canvas lineWidth / CSS text-stroke width (stroke painted under fill). */
  outlineWidthPx: number;
  /** Box behind the whole line, or null. */
  boxColor: string | null;
  /** Box behind highlighted words only ("highlighter" mode), or null. */
  wordBoxColor: string | null;
  boxRadiusPx: number;
  padXPx: number;
  padYPx: number;
  centerX: number;
  centerY: number;
  maxWidthPx: number;
  lineHeightPx: number;
  wordGapPx: number;
  uppercase: boolean;
  highlightMode: "none" | "current-word" | "keywords";
}

export function resolveCaptionStyle(
  preset: CaptionStyleInput,
  stageWidth: number,
  stageHeight: number
): ResolvedCaptionStyle {
  const scale = textStageScale(stageHeight);
  const fontSizePx = resolveTextFontSizePx(preset.fontSize, stageHeight);
  const hasBg = isVisibleColor(preset.backgroundColor);
  const mode = preset.backgroundMode ?? (hasBg ? "box" : "none");
  const centerY =
    preset.id === "lower-third" || preset.id === "lower-third-cap"
      ? stageHeight * 0.88
      : preset.position === "top"
        ? stageHeight * 0.14
        : preset.position === "center"
          ? stageHeight * 0.5
          : stageHeight * 0.82;
  return {
    fontSizePx,
    fontString: `${preset.fontWeight || 700} ${fontSizePx}px ${preset.fontFamily || TEXT_OVERLAY_DEFAULTS.fontFamily}`,
    color: preset.color || "#ffffff",
    highlightColor: preset.highlightColor || preset.color || "#ffffff",
    outlineColor: preset.outlineColor || "#000000",
    outlineWidthPx: isVisibleColor(preset.outlineColor) ? Math.max(2 * scale, fontSizePx * 0.12) : 0,
    boxColor: mode === "box" && hasBg ? preset.backgroundColor : null,
    wordBoxColor: mode === "highlighter" ? (hasBg ? preset.backgroundColor : preset.highlightColor) : null,
    boxRadiusPx: 8 * scale,
    padXPx: fontSizePx * 0.5,
    padYPx: fontSizePx * 0.28,
    centerX: stageWidth / 2,
    centerY,
    maxWidthPx: stageWidth * 0.88,
    lineHeightPx: fontSizePx * 1.2,
    wordGapPx: fontSizePx * 0.28,
    uppercase: Boolean(preset.uppercase),
    highlightMode: preset.highlightMode ?? "current-word",
  };
}

export interface CaptionWordRun {
  text: string;
  highlighted: boolean;
}

const KEYWORD_STOPWORDS = new Set([
  "about", "after", "again", "because", "before", "being", "could", "every", "other",
  "really", "should", "their", "there", "these", "thing", "think", "those", "where",
  "which", "while", "would", "going",
]);

/**
 * Splits a cue into words and marks which are highlighted.
 * - "current-word": the word at activeWordIndex (word timings), none if unknown.
 * - "keywords": words with 6+ letters (not stopwords) or digits.
 * - "none": nothing highlighted.
 */
export function buildCaptionWordRuns(
  text: string,
  activeWordIndex: number,
  mode: ResolvedCaptionStyle["highlightMode"],
  uppercase: boolean
): CaptionWordRun[] {
  const words = text.split(/\s+/).filter(Boolean);
  return words.map((w, i) => {
    const display = uppercase ? w.toUpperCase() : w;
    const letters = w.replace(/[^\p{L}\p{N}]/gu, "");
    let highlighted = false;
    if (mode === "current-word") highlighted = i === activeWordIndex;
    else if (mode === "keywords")
      highlighted = /\d/.test(letters) || (letters.length >= 6 && !KEYWORD_STOPWORDS.has(letters.toLowerCase()));
    return { text: display, highlighted };
  });
}

export interface PositionedCaptionWord extends CaptionWordRun {
  /** Left edge and vertical center of the word, stage px. */
  x: number;
  y: number;
  width: number;
}

export interface CaptionLayout {
  words: PositionedCaptionWord[];
  /** Background box around all lines (stage px). */
  box: { x: number; y: number; width: number; height: number };
}

/**
 * Greedy line wrapping centered on (centerX, centerY). `measure` returns the
 * advance width of a string in the caption font (ctx.measureText in export, a
 * canvas measure in preview), so both sides wrap identically.
 */
export function layoutCaptionWords(
  runs: readonly CaptionWordRun[],
  style: ResolvedCaptionStyle,
  measure: (text: string) => number
): CaptionLayout {
  const lines: Array<{ items: Array<CaptionWordRun & { width: number }>; width: number }> = [];
  let current: { items: Array<CaptionWordRun & { width: number }>; width: number } = { items: [], width: 0 };
  for (const run of runs) {
    const w = measure(run.text);
    const next = current.items.length === 0 ? w : current.width + style.wordGapPx + w;
    if (current.items.length > 0 && next > style.maxWidthPx) {
      lines.push(current);
      current = { items: [], width: 0 };
    }
    current.width = current.items.length === 0 ? w : current.width + style.wordGapPx + w;
    current.items.push({ ...run, width: w });
  }
  if (current.items.length > 0) lines.push(current);

  const totalH = lines.length * style.lineHeightPx;
  const top = style.centerY - totalH / 2;
  const words: PositionedCaptionWord[] = [];
  let maxW = 0;
  lines.forEach((line, li) => {
    maxW = Math.max(maxW, line.width);
    let x = style.centerX - line.width / 2;
    const y = top + (li + 0.5) * style.lineHeightPx;
    for (const item of line.items) {
      words.push({ text: item.text, highlighted: item.highlighted, x, y, width: item.width });
      x += item.width + style.wordGapPx;
    }
  });
  return {
    words,
    box: {
      x: style.centerX - maxW / 2 - style.padXPx,
      y: top - style.padYPx,
      width: maxW + style.padXPx * 2,
      height: totalH + style.padYPx * 2,
    },
  };
}

/**
 * Reference canvas renderer for a caption layout. Export calls this directly;
 * a canvas-based preview can call it too for pixel parity.
 */
export function drawCaptionLayout(
  ctx: CanvasRenderingContext2D,
  layout: CaptionLayout,
  style: ResolvedCaptionStyle
): void {
  if (layout.words.length === 0) return;
  ctx.save();
  ctx.font = style.fontString;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  if (style.boxColor) {
    ctx.fillStyle = style.boxColor;
    ctx.beginPath();
    ctx.roundRect(layout.box.x, layout.box.y, layout.box.width, layout.box.height, style.boxRadiusPx);
    ctx.fill();
  }
  for (const word of layout.words) {
    if (word.highlighted && style.wordBoxColor) {
      ctx.fillStyle = style.wordBoxColor;
      ctx.beginPath();
      ctx.roundRect(
        word.x - style.padXPx * 0.3,
        word.y - style.fontSizePx * 0.6,
        word.width + style.padXPx * 0.6,
        style.fontSizePx * 1.2,
        style.boxRadiusPx * 0.5
      );
      ctx.fill();
    }
    if (style.outlineWidthPx > 0) {
      ctx.lineWidth = style.outlineWidthPx;
      ctx.strokeStyle = style.outlineColor;
      ctx.lineJoin = "round";
      ctx.strokeText(word.text, word.x, word.y);
    }
    ctx.fillStyle = word.highlighted && !style.wordBoxColor ? style.highlightColor : style.color;
    ctx.fillText(word.text, word.x, word.y);
  }
  ctx.restore();
}
