/**
 * The one scene draw path shared by live preview (SceneOverlay) and export
 * (UnifiedWebGLCompositor.drawSceneLayer). Everything here is a pure function
 * of (clip, timeSec, output size, caption cues, source frame).
 */
import type { CaptionCue } from "@/lib/captions-engine";
import { evaluateEasing, type EasingType } from "@/lib/motion-engine";
import type { PlannedClipLayer } from "@/lib/unified-webgl-compositor";
import { sceneBeatResolver } from "@/lib/scene/scene-beat-resolver";
import { drawRoundedRect, sceneRendererRegistry } from "@/lib/scene/scene-renderers";
import type { ClipColorGrade, SceneNodeConfig, TimelineClip } from "@/types/editor";

/**
 * Scenes are laid out on a stage whose short side is this many units, then
 * scaled to the output, so a 360p preview and a 4K export have the same layout.
 */
export const SCENE_REFERENCE_SHORT_SIDE = 720;

export interface SceneFrameRequest {
  clip: TimelineClip;
  timeSec: number;
  /** Output size in pixels. */
  width: number;
  height: number;
  captionCues?: CaptionCue[];
  sourceElement?: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement | null;
  createCanvas?: () => HTMLCanvasElement;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

export interface SceneEnvelope {
  opacity: number;
  /** Offsets in reference-stage units. */
  offsetX: number;
  offsetY: number;
  scale: number;
  /** Left-to-right wipe fraction for the "draw" entrance (1 = fully shown). */
  reveal: number;
}

export function resolveSceneEnvelope(
  config: SceneNodeConfig,
  localTime: number,
  duration: number
): SceneEnvelope {
  const env: SceneEnvelope = { opacity: 1, offsetX: 0, offsetY: 0, scale: 1, reveal: 1 };

  const animIn = config.animationIn;
  if (animIn && animIn.kind !== "none" && animIn.duration > 0 && localTime < animIn.duration) {
    const p = evaluateEasing(
      clamp01(localTime / animIn.duration),
      (animIn.easing as EasingType) || "ease-out"
    );
    if (animIn.kind === "draw") env.reveal = clamp01(p);
    else env.opacity *= p;
    if (animIn.kind === "slide-up") env.offsetY += (1 - p) * 28;
    if (animIn.kind === "slide-left") env.offsetX += (1 - p) * 48;
    if (animIn.kind === "pop") env.scale *= 0.88 + 0.12 * p;
  }

  const animOut = config.animationOut;
  if (
    animOut &&
    animOut.kind !== "none" &&
    animOut.duration > 0 &&
    duration - localTime < animOut.duration
  ) {
    const p = evaluateEasing(
      clamp01((duration - localTime) / animOut.duration),
      (animOut.easing as EasingType) || "ease-in"
    );
    env.opacity *= p;
    if (animOut.kind === "slide-down") env.offsetY += (1 - p) * 24;
    if (animOut.kind === "pop") env.scale *= 0.88 + 0.12 * p;
  }

  return env;
}

function drawSceneBackdrop(
  ctx: CanvasRenderingContext2D,
  config: SceneNodeConfig,
  width: number,
  height: number
): void {
  if (config.mode !== "slide" && config.mode !== "panel" && config.mode !== "background") return;
  ctx.fillStyle = config.theme.bg ?? "#09090b";
  if (config.mode === "panel") {
    drawRoundedRect(ctx, width * 0.05, height * 0.08, width * 0.9, height * 0.84, 18);
    ctx.fill();
  } else {
    ctx.fillRect(0, 0, width, height);
  }
}

const contentCanvases = new WeakMap<HTMLCanvasElement, HTMLCanvasElement>();

/** Draws one scene clip at `timeSec` into `canvas`, resizing it to the output size. */
export function drawSceneFrame(canvas: HTMLCanvasElement, request: SceneFrameRequest): void {
  const { clip, timeSec } = request;
  const config = clip.sceneConfig;
  if (!config) return;
  const w = Math.max(1, Math.round(request.width));
  const h = Math.max(1, Math.round(request.height));
  // Assigning the size also resets all context state left by the previous frame.
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, w, h);

  const pixelScale = Math.min(w, h) / SCENE_REFERENCE_SHORT_SIDE;
  const width = w / pixelScale;
  const height = h / pixelScale;
  const localTime = Math.max(0, timeSec - clip.start);
  const duration = Math.max(0.01, clip.duration);
  const env = resolveSceneEnvelope(config, localTime, duration);
  if (env.opacity <= 0.01 || env.reveal <= 0) return;

  let content = contentCanvases.get(canvas);
  if (!content) {
    content = request.createCanvas?.() ?? document.createElement("canvas");
    contentCanvases.set(canvas, content);
  }
  content.width = w;
  content.height = h;
  const contentCtx = content.getContext("2d");
  if (!contentCtx) return;
  contentCtx.clearRect(0, 0, w, h);
  contentCtx.save();
  contentCtx.scale(pixelScale, pixelScale);
  sceneRendererRegistry.resolve(config.renderer).render({
    canvas: content,
    width,
    height,
    pixelScale,
    localTime,
    duration,
    config,
    beats: sceneBeatResolver.resolveAll(config.blocks, localTime, clip.start, request.captionCues),
    sourceElement: request.sourceElement ?? null,
  });
  contentCtx.restore();

  ctx.save();
  ctx.scale(pixelScale, pixelScale);
  ctx.globalAlpha = env.opacity;
  ctx.translate(width / 2 + env.offsetX, height / 2 + env.offsetY);
  ctx.scale(env.scale, env.scale);
  ctx.translate(-width / 2, -height / 2);
  if (env.reveal < 1) {
    ctx.beginPath();
    ctx.rect(0, 0, width * env.reveal, height);
    ctx.clip();
  }
  drawSceneBackdrop(ctx, config, width, height);
  ctx.drawImage(content, 0, 0, width, height);
  ctx.restore();
}

/** CSS filter for a scene clip's own colour controls. */
export function sceneGradeFilterCss(grade: ClipColorGrade | undefined): string {
  if (!grade) return "";
  const parts: string[] = [];
  if (grade.filterCss) parts.push(grade.filterCss);
  if (grade.exposure) parts.push(`brightness(${Math.max(0.1, 1 + grade.exposure / 100).toFixed(2)})`);
  if (grade.contrast) parts.push(`contrast(${Math.max(0.1, 1 + grade.contrast / 100).toFixed(2)})`);
  if (grade.saturation) parts.push(`saturate(${Math.max(0, 1 + grade.saturation / 100).toFixed(2)})`);
  return parts.join(" ");
}

export function sceneBlendMode(clip: TimelineClip): string {
  const mode = clip.transform?.blendMode;
  return !mode || mode === "normal" ? "normal" : mode;
}

/**
 * Places a drawn scene frame on the stage using the planned layer transform
 * (keyframes, motion, crop, flip, opacity), the clip grade and blend mode.
 * Preview passes `blend: false` and blends through CSS instead, because its
 * scene canvas has nothing underneath it.
 */
export function compositeSceneLayer(
  ctx: CanvasRenderingContext2D,
  scene: HTMLCanvasElement,
  layer: PlannedClipLayer,
  width: number,
  height: number,
  options: { blend?: boolean } = {}
): void {
  const filter = sceneGradeFilterCss(layer.clip.colorGrade);
  const blend = sceneBlendMode(layer.clip);
  const { top, right, bottom, left } = layer.crop;
  ctx.save();
  ctx.globalAlpha = layer.opacity;
  if (options.blend !== false && blend !== "normal") {
    ctx.globalCompositeOperation = blend as GlobalCompositeOperation;
  }
  if (filter) ctx.filter = filter;
  ctx.translate(
    width / 2 + layer.posX + (layer.motion?.offsetX ?? 0) * width,
    height / 2 + layer.posY + (layer.motion?.offsetY ?? 0) * height
  );
  ctx.rotate((layer.rotationDeg * Math.PI) / 180);
  ctx.scale(layer.scaleX * (layer.flipH ? -1 : 1), layer.scaleY * (layer.flipV ? -1 : 1));
  if (top || right || bottom || left) {
    ctx.beginPath();
    ctx.rect(
      -width / 2 + (width * left) / 100,
      -height / 2 + (height * top) / 100,
      width * Math.max(0, 1 - (left + right) / 100),
      height * Math.max(0, 1 - (top + bottom) / 100)
    );
    ctx.clip();
  }
  ctx.drawImage(scene, -width / 2, -height / 2, width, height);
  ctx.restore();
}

export function sceneUsesSource(config: SceneNodeConfig): boolean {
  return config.renderer === "glsl" || /\bsource\b/.test(config.codeOverride ?? "");
}

const GENERIC_FAMILIES = new Set(["serif", "sans-serif", "monospace", "system-ui", "cursive", "fantasy"]);

/** Families a scene can draw with: theme, built-in fallbacks and any named in SVG or code. */
export function sceneFontFamilies(config: SceneNodeConfig): string[] {
  const lists = [config.theme.fontFamily ?? "Inter", "Inter", "JetBrains Mono"];
  const code = config.codeOverride ?? "";
  for (const m of code.matchAll(/font-family\s*[:=]\s*["']([^"';]+)/g)) lists.push(m[1]);
  for (const m of code.matchAll(/\d+(?:\.\d+)?px\s+([^`"';]+|["'][^"']+["'])/g)) lists.push(m[1]);
  const families = lists
    .flatMap((list) => list.split(","))
    .map((f) => f.trim().replace(/^["']|["']$/g, ""))
    .filter((f) => f && !GENERIC_FAMILIES.has(f) && !f.includes("${"));
  return [...new Set(families)];
}

/**
 * Loads the fonts used by every scene clip. Export must await this before the
 * first frame; canvas text otherwise falls back without any error.
 */
export async function ensureSceneFonts(clips: readonly TimelineClip[]): Promise<void> {
  if (typeof document === "undefined" || !document.fonts) return;
  const loads: Array<Promise<unknown>> = [];
  for (const clip of clips) {
    const config = clip.sceneConfig;
    if (clip.type !== "scene" || !config) continue;
    const sample = JSON.stringify([config.props, config.blocks]);
    for (const family of sceneFontFamilies(config)) {
      for (const weight of [400, 500, 600, 700, 800]) {
        // A family the browser cannot load keeps the canvas fallback in preview and export alike.
        loads.push(document.fonts.load(`${weight} 16px "${family}"`, sample).catch(() => []));
      }
    }
  }
  await Promise.all(loads);
}
