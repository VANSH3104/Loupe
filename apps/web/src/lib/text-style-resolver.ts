import type { TimelineClip } from "@/types/editor";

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
  baseX: number;
  baseY: number;
  scaleFactor: number;
  padX: number;
  padY: number;
  backgroundColor: string | null;
  backgroundRadiusPx: number;
  outlineWidthPx: number;
  outlineColor: string;
  shadowColor: string | null;
  shadowBlurPx: number;
  shadowOffsetXPx: number;
  shadowOffsetYPx: number;
  blendMode: string;
}

/**
 * Single source of truth for resolving text overlay geometry & typography
 * across preview and export compositing.
 */
export function resolveTextStyle(
  overlay: NonNullable<TimelineClip["textOverlay"]>,
  stageWidth: number,
  stageHeight: number
): ResolvedTextStyle {
  const scaleFactor = Math.max(0.25, stageHeight / 720);
  const fontSize = Math.max(14, Math.round((overlay.fontSize || 42) * 0.48 * scaleFactor));
  const fontFamily = overlay.fontFamily || "Inter, sans-serif";
  const fontWeight =
    typeof overlay.fontWeight === "number"
      ? String(overlay.fontWeight)
      : overlay.bold === false
        ? "400"
        : "600";
  const italic = Boolean(overlay.italic);
  const fontString = `${italic ? "italic " : ""}${fontWeight} ${fontSize}px ${fontFamily}`;
  const textAlign = (overlay.textAlign as CanvasTextAlign) || "center";

  const baseX =
    typeof overlay.x === "number"
      ? (overlay.x / 100) * stageWidth
      : textAlign === "left"
        ? Math.round(24 * scaleFactor)
        : textAlign === "right"
          ? stageWidth - Math.round(24 * scaleFactor)
          : stageWidth / 2;

  const baseY =
    typeof overlay.y === "number"
      ? (overlay.y / 100) * stageHeight
      : overlay.position === "top" || overlay.position === "top-center"
        ? stageHeight * 0.14
        : overlay.position === "center"
          ? stageHeight * 0.5
          : stageHeight * 0.86;

  const letterSpacingPx = (overlay.letterSpacing ?? 0) * fontSize;
  const lineHeightPx = fontSize * (overlay.lineHeight ?? 1.2);
  const backgroundColor =
    overlay.backgroundColor && overlay.backgroundColor !== "transparent"
      ? overlay.backgroundColor
      : null;

  return {
    fontSize,
    fontFamily,
    fontWeight,
    italic,
    fontString,
    color: overlay.color || "#ffffff",
    textAlign,
    letterSpacingPx,
    lineHeightPx,
    baseX,
    baseY,
    scaleFactor,
    padX: fontSize * 0.45,
    padY: fontSize * 0.25,
    backgroundColor,
    backgroundRadiusPx: (overlay.backgroundRadius ?? 8) * scaleFactor,
    outlineWidthPx: (overlay.outlineWidth ?? 0) * 2 * scaleFactor,
    outlineColor: overlay.outlineColor || "#000000",
    shadowColor:
      overlay.shadowBlur || overlay.shadowOffsetX || overlay.shadowOffsetY || overlay.shadowColor
        ? overlay.shadowColor || "rgba(0,0,0,0.65)"
        : null,
    shadowBlurPx: (overlay.shadowBlur ?? 0) * scaleFactor,
    shadowOffsetXPx: (overlay.shadowOffsetX ?? 0) * scaleFactor,
    shadowOffsetYPx: (overlay.shadowOffsetY ?? 0) * scaleFactor,
    blendMode: overlay.blendMode || "normal",
  };
}
