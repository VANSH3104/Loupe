import { evaluateEasing, type EasingType } from "@/lib/motion-engine";
import {
  compileCodeClip,
  DEFAULT_FRAGMENT_SHADER,
  renderShaderToCanvas,
} from "@/lib/webgl-shader-pass";
import type { ResolvedSceneBeat } from "@/lib/scene/scene-beat-resolver";
import type { SceneBlock, SceneNodeConfig, SceneRendererKind } from "@/types/editor";

export interface SceneRenderContext {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  localTime: number;
  duration: number;
  config: SceneNodeConfig;
  beats: {
    all: ResolvedSceneBeat[];
    byBlockId: Map<string, ResolvedSceneBeat[]>;
  };
  sourceElement?: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement | null;
}

export interface ISceneRenderer {
  readonly kind: SceneRendererKind;
  render(ctx: SceneRenderContext): void;
  dispose?(): void;
}

export interface IScenePrimitiveRenderer {
  readonly primitiveId: string;
  render(
    ctx2d: CanvasRenderingContext2D,
    block: SceneBlock,
    renderCtx: SceneRenderContext,
    blockBeats: ResolvedSceneBeat[]
  ): void;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function resolveEnvelope(config: SceneNodeConfig, localTime: number, duration: number): {
  opacity: number;
  offsetY: number;
  scale: number;
} {
  let opacity = 1;
  let offsetY = 0;
  let scale = 1;

  const animIn = config.animationIn;
  if (animIn && animIn.kind !== "none" && animIn.duration > 0 && localTime < animIn.duration) {
    const p = evaluateEasing(
      clamp01(localTime / animIn.duration),
      (animIn.easing as EasingType) || "ease-out"
    );
    opacity *= p;
    if (animIn.kind === "slide-up") offsetY += (1 - p) * 28;
    if (animIn.kind === "pop") scale *= 0.88 + 0.12 * p;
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
    opacity *= p;
    if (animOut.kind === "slide-down") offsetY += (1 - p) * 24;
  }

  return { opacity, offsetY, scale };
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function mergedBlockProps(block: SceneBlock, config: SceneNodeConfig): Record<string, unknown> {
  return { ...block.props, ...config.props };
}

class DocOptionsCardPrimitive implements IScenePrimitiveRenderer {
  readonly primitiveId = "doc_options_card";

  render(
    ctx: CanvasRenderingContext2D,
    block: SceneBlock,
    renderCtx: SceneRenderContext,
    blockBeats: ResolvedSceneBeat[]
  ): void {
    const { width, height, config } = renderCtx;
    const props = mergedBlockProps(block, config);
    const theme = config.theme;
    const surface = theme.surface ?? "#0f172a";
    const accent = theme.accent ?? "#38bdf8";
    const text = theme.text ?? "#f8fafc";
    const font = theme.fontFamily ?? "Inter, sans-serif";

    const cardW = Math.min(width * 0.44, 460);
    const rawItems = String(props.items ?? "Option A\nOption B\nOption C")
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
    const rowH = Math.max(32, Math.round(height * 0.055));
    const cardH = 96 + rawItems.length * (rowH + 8);
    const x = width * 0.06;
    const y = Math.max(24, height * 0.14);

    ctx.save();
    ctx.fillStyle = surface;
    ctx.globalAlpha *= 0.92;
    drawRoundedRect(ctx, x, y, cardW, cardH, 14);
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.globalAlpha = 1;
    ctx.fillStyle = accent;
    ctx.font = `700 ${Math.max(11, Math.round(height * 0.018))}px ${font}`;
    ctx.fillText(String(props.kicker ?? "CASE STUDY").toUpperCase(), x + 20, y + 30);

    ctx.fillStyle = text;
    ctx.font = `700 ${Math.max(16, Math.round(height * 0.032))}px ${font}`;
    ctx.fillText(String(props.title ?? "Options"), x + 20, y + 60);

    const checkBeats = blockBeats.filter((b) => b.action === "check" && b.triggered);
    rawItems.forEach((item, idx) => {
      const ry = y + 80 + idx * (rowH + 8);
      const isChecked = checkBeats.some(
        (b) => (typeof b.payload?.index === "number" ? b.payload.index : 0) === idx
      );
      ctx.fillStyle = isChecked ? accent : "rgba(255,255,255,0.08)";
      drawRoundedRect(ctx, x + 20, ry, cardW - 40, rowH, 8);
      ctx.fill();

      ctx.fillStyle = isChecked ? "#09090b" : text;
      ctx.font = `600 ${Math.max(13, Math.round(height * 0.022))}px ${font}`;
      ctx.fillText(`${isChecked ? "[x] " : ""}${item}`, x + 34, ry + rowH * 0.64);
    });
    ctx.restore();
  }
}

class DocDepthRulerPrimitive implements IScenePrimitiveRenderer {
  readonly primitiveId = "doc_depth_ruler";

  render(
    ctx: CanvasRenderingContext2D,
    block: SceneBlock,
    renderCtx: SceneRenderContext,
    blockBeats: ResolvedSceneBeat[]
  ): void {
    const { width, height, config, localTime, duration } = renderCtx;
    const props = mergedBlockProps(block, config);
    const accent = config.theme.accent ?? "#38bdf8";
    const text = config.theme.text ?? "#f8fafc";
    const font = config.theme.fontFamily ?? "JetBrains Mono, monospace";
    const targetVal = Number(props.targetValue ?? 3800);
    const unit = String(props.unit ?? "m");
    const label = String(props.label ?? "DEPTH");

    const countBeat = blockBeats.find((b) => b.action === "countUp");
    const progress = countBeat
      ? countBeat.triggered
        ? countBeat.progress
        : 0
      : clamp01(localTime / Math.max(0.5, duration * 0.7));
    const currentVal = Math.round(targetVal * evaluateEasing(progress, "ease-out"));

    const rx = width - Math.max(140, width * 0.16);
    const topY = height * 0.15;
    const rulerH = height * 0.7;

    ctx.save();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(rx, topY);
    ctx.lineTo(rx, topY + rulerH);
    ctx.stroke();

    const ticks = 12;
    for (let i = 0; i <= ticks; i++) {
      const ty = topY + (rulerH / ticks) * i;
      const tickW = i % 3 === 0 ? 18 : 9;
      ctx.beginPath();
      ctx.moveTo(rx - tickW, ty);
      ctx.lineTo(rx, ty);
      ctx.stroke();
    }

    const markerY = topY + rulerH * progress;
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(rx, markerY, 6, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = accent;
    ctx.font = `700 ${Math.max(11, Math.round(height * 0.018))}px ${font}`;
    ctx.fillText(label, rx - 95, markerY - 12);

    ctx.fillStyle = text;
    ctx.font = `800 ${Math.max(18, Math.round(height * 0.036))}px ${font}`;
    ctx.fillText(`${currentVal.toLocaleString()}${unit}`, rx - 110, markerY + 18);
    ctx.restore();
  }
}

class StoryBeatSlidePrimitive implements IScenePrimitiveRenderer {
  readonly primitiveId = "story_beat_slide";

  render(
    ctx: CanvasRenderingContext2D,
    block: SceneBlock,
    renderCtx: SceneRenderContext
  ): void {
    const { width, height, config } = renderCtx;
    const props = mergedBlockProps(block, config);
    const accent = config.theme.accent ?? "#ea580c";
    const text = config.theme.text ?? "#18181b";
    const font = config.theme.fontFamily ?? "Inter, sans-serif";

    const badge = String(props.badge ?? "ACT I");
    const headline = String(props.headline ?? "The Setup");
    const subtitle = String(props.subtitle ?? "");

    ctx.save();
    ctx.fillStyle = accent;
    const badgeW = Math.max(96, badge.length * 14 + 32);
    drawRoundedRect(ctx, width * 0.1, height * 0.28, badgeW, 34, 17);
    ctx.fill();

    ctx.fillStyle = "#ffffff";
    ctx.font = `700 ${Math.max(12, Math.round(height * 0.02))}px ${font}`;
    ctx.fillText(badge, width * 0.1 + 16, height * 0.28 + 23);

    ctx.fillStyle = text;
    ctx.font = `800 ${Math.max(26, Math.round(height * 0.068))}px ${font}`;
    ctx.fillText(headline, width * 0.1, height * 0.44);

    if (subtitle) {
      ctx.globalAlpha *= 0.82;
      ctx.font = `500 ${Math.max(15, Math.round(height * 0.032))}px ${font}`;
      ctx.fillText(subtitle, width * 0.1, height * 0.54, width * 0.8);
    }
    ctx.restore();
  }
}

class ClockDialPrimitive implements IScenePrimitiveRenderer {
  readonly primitiveId = "clock_dial";

  render(
    ctx: CanvasRenderingContext2D,
    block: SceneBlock,
    renderCtx: SceneRenderContext
  ): void {
    const { width, height, config, localTime } = renderCtx;
    const props = mergedBlockProps(block, config);
    const accent = config.theme.accent ?? "#f59e0b";
    const surface = config.theme.surface ?? "#18181b";
    const text = config.theme.text ?? "#fafafa";
    const font = config.theme.fontFamily ?? "Inter, sans-serif";
    const speed = Number(props.speed ?? 1);
    const label = String(props.label ?? "TIMING");

    const r = Math.max(38, Math.min(width, height) * 0.1);
    const cx = width - r - 36;
    const cy = r + 36;

    ctx.save();
    ctx.fillStyle = surface;
    ctx.globalAlpha *= 0.9;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 3;
    ctx.stroke();

    const angle = localTime * speed * Math.PI * 2 - Math.PI / 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(angle) * (r * 0.72), cy + Math.sin(angle) * (r * 0.72));
    ctx.stroke();

    ctx.fillStyle = text;
    ctx.font = `700 ${Math.max(11, Math.round(height * 0.02))}px ${font}`;
    ctx.textAlign = "center";
    ctx.fillText(label, cx, cy + r + 20);
    ctx.restore();
  }
}

class ThreeDepthGridPrimitive implements IScenePrimitiveRenderer {
  readonly primitiveId = "three_depth_grid";

  render(
    ctx: CanvasRenderingContext2D,
    block: SceneBlock,
    renderCtx: SceneRenderContext
  ): void {
    const { width, height, config, localTime } = renderCtx;
    const props = mergedBlockProps(block, config);
    const accent = config.theme.accent ?? "#38bdf8";
    const text = config.theme.text ?? "#e2e8f0";
    const font = config.theme.fontFamily ?? "Inter, sans-serif";
    const speed = Number(props.speed ?? 1.2);
    const density = Math.max(6, Math.min(36, Number(props.gridDensity ?? 18)));
    const headline = String(props.headline ?? "");

    const horizonY = height * 0.42;
    const vanishX = width * 0.5;

    ctx.save();
    ctx.strokeStyle = accent;
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = 1.2;

    for (let i = -density; i <= density; i++) {
      const spreadX = vanishX + (i / density) * width * 1.4;
      ctx.beginPath();
      ctx.moveTo(vanishX, horizonY);
      ctx.lineTo(spreadX, height);
      ctx.stroke();
    }

    const phase = (localTime * speed * 0.5) % 1;
    for (let j = 0; j < 10; j++) {
      const z = (j + phase) / 10;
      const py = horizonY + Math.pow(z, 2) * (height - horizonY);
      ctx.globalAlpha = 0.15 + z * 0.55;
      ctx.beginPath();
      ctx.moveTo(0, py);
      ctx.lineTo(width, py);
      ctx.stroke();
    }

    if (headline) {
      ctx.globalAlpha = 1;
      ctx.fillStyle = text;
      ctx.textAlign = "center";
      ctx.font = `800 ${Math.max(24, Math.round(height * 0.065))}px ${font}`;
      ctx.fillText(headline, vanishX, horizonY - 24);
    }
    ctx.restore();
  }
}

class WhiteboardDiagramPrimitive implements IScenePrimitiveRenderer {
  readonly primitiveId = "whiteboard_diagram";

  render(
    ctx: CanvasRenderingContext2D,
    block: SceneBlock,
    renderCtx: SceneRenderContext
  ): void {
    const { width, height, config } = renderCtx;
    const props = mergedBlockProps(block, config);
    const accent = config.theme.accent ?? "#2563eb";
    const surface = config.theme.surface ?? "#ffffff";
    const text = config.theme.text ?? "#0f172a";
    const font = config.theme.fontFamily ?? "Inter, sans-serif";

    const step = String(props.step ?? "01");
    const title = String(props.title ?? "Core Concept");
    const caption = String(props.caption ?? "Break complex ideas into clear steps.");

    const cardW = Math.min(width * 0.56, 560);
    const cardH = Math.max(120, height * 0.24);
    const x = (width - cardW) / 2;
    const y = height * 0.16;

    ctx.save();
    ctx.fillStyle = surface;
    drawRoundedRect(ctx, x, y, cardW, cardH, 16);
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.fillStyle = accent;
    drawRoundedRect(ctx, x + 20, y + 20, 44, 28, 8);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = `800 13px ${font}`;
    ctx.textAlign = "center";
    ctx.fillText(step, x + 42, y + 39);

    ctx.textAlign = "left";
    ctx.fillStyle = text;
    ctx.font = `700 ${Math.max(18, Math.round(height * 0.036))}px ${font}`;
    ctx.fillText(title, x + 78, y + 41);

    ctx.globalAlpha *= 0.8;
    ctx.font = `500 ${Math.max(13, Math.round(height * 0.024))}px ${font}`;
    ctx.fillText(caption, x + 22, y + 84, cardW - 44);
    ctx.restore();
  }
}

class StatCounterCardPrimitive implements IScenePrimitiveRenderer {
  readonly primitiveId = "stat_counter_card";

  render(
    ctx: CanvasRenderingContext2D,
    block: SceneBlock,
    renderCtx: SceneRenderContext,
    blockBeats: ResolvedSceneBeat[]
  ): void {
    const { width, height, config, localTime, duration } = renderCtx;
    const props = mergedBlockProps(block, config);
    const accent = config.theme.accent ?? "#10b981";
    const surface = config.theme.surface ?? "#111827";
    const text = config.theme.text ?? "#f9fafb";
    const font = config.theme.fontFamily ?? "Inter, sans-serif";

    const target = Number(props.targetValue ?? 240);
    const prefix = String(props.prefix ?? "+");
    const suffix = String(props.suffix ?? "%");
    const label = String(props.label ?? "GROWTH RATE");

    const countBeat = blockBeats.find((b) => b.action === "countUp");
    const progress = countBeat
      ? countBeat.triggered
        ? countBeat.progress
        : 0
      : clamp01(localTime / Math.max(0.4, duration * 0.6));
    const current = Math.round(target * evaluateEasing(progress, "ease-out"));

    const cardW = Math.min(width * 0.36, 360);
    const cardH = Math.max(110, height * 0.22);
    const x = width * 0.06;
    const y = height * 0.68;

    ctx.save();
    ctx.fillStyle = surface;
    ctx.globalAlpha *= 0.94;
    drawRoundedRect(ctx, x, y, cardW, cardH, 14);
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.globalAlpha = 1;
    ctx.fillStyle = accent;
    ctx.font = `700 ${Math.max(11, Math.round(height * 0.018))}px ${font}`;
    ctx.fillText(label.toUpperCase(), x + 20, y + 32);

    ctx.fillStyle = text;
    ctx.font = `800 ${Math.max(28, Math.round(height * 0.068))}px ${font}`;
    ctx.fillText(`${prefix}${current.toLocaleString()}${suffix}`, x + 20, y + cardH - 26);
    ctx.restore();
  }
}

class PptBulletSlidePrimitive implements IScenePrimitiveRenderer {
  readonly primitiveId = "ppt_bullet_slide";

  render(
    ctx: CanvasRenderingContext2D,
    block: SceneBlock,
    renderCtx: SceneRenderContext
  ): void {
    const { width, height, config, localTime } = renderCtx;
    const props = mergedBlockProps(block, config);
    const accent = config.theme.accent ?? "#6366f1";
    const text = config.theme.text ?? "#f8fafc";
    const font = config.theme.fontFamily ?? "Inter, sans-serif";

    const kicker = String(props.kicker ?? "KEY TAKEAWAYS");
    const title = String(props.title ?? "Why This Matters");
    const bullets = String(props.bullets ?? "Faster iteration\nZero manual keyframes\nFull code control")
      .split("\n")
      .map((b) => b.trim())
      .filter(Boolean);

    ctx.save();
    ctx.fillStyle = accent;
    ctx.fillRect(width * 0.08, height * 0.14, 48, 4);

    ctx.font = `700 ${Math.max(12, Math.round(height * 0.02))}px ${font}`;
    ctx.fillText(kicker.toUpperCase(), width * 0.08, height * 0.19);

    ctx.fillStyle = text;
    ctx.font = `800 ${Math.max(24, Math.round(height * 0.058))}px ${font}`;
    ctx.fillText(title, width * 0.08, height * 0.28);

    bullets.forEach((line, idx) => {
      const delay = idx * 0.25;
      const alpha = clamp01((localTime - delay) / 0.35);
      if (alpha <= 0.02) return;
      const by = height * 0.4 + idx * Math.max(44, height * 0.09);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.arc(width * 0.095, by - 6, 5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = text;
      ctx.font = `500 ${Math.max(16, Math.round(height * 0.034))}px ${font}`;
      ctx.fillText(line, width * 0.125, by, width * 0.78);
    });
    ctx.restore();
  }
}

class PptComparisonSplitPrimitive implements IScenePrimitiveRenderer {
  readonly primitiveId = "ppt_comparison_split";

  render(
    ctx: CanvasRenderingContext2D,
    block: SceneBlock,
    renderCtx: SceneRenderContext
  ): void {
    const { width, height, config } = renderCtx;
    const props = mergedBlockProps(block, config);
    const accent = config.theme.accent ?? "#6366f1";
    const surface = config.theme.surface ?? "#1e293b";
    const text = config.theme.text ?? "#f8fafc";
    const font = config.theme.fontFamily ?? "Inter, sans-serif";

    const leftTitle = String(props.leftTitle ?? "Before");
    const leftBody = String(props.leftBody ?? "Manual timeline scrubbing");
    const rightTitle = String(props.rightTitle ?? "After");
    const rightBody = String(props.rightBody ?? "Skill-driven scene nodes");

    const gap = width * 0.04;
    const colW = (width * 0.84 - gap) / 2;
    const colH = height * 0.62;
    const topY = height * 0.2;
    const leftX = width * 0.08;
    const rightX = leftX + colW + gap;

    ctx.save();
    ctx.fillStyle = surface;
    drawRoundedRect(ctx, leftX, topY, colW, colH, 16);
    ctx.fill();

    drawRoundedRect(ctx, rightX, topY, colW, colH, 16);
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = text;
    ctx.globalAlpha = 0.75;
    ctx.font = `700 ${Math.max(18, Math.round(height * 0.036))}px ${font}`;
    ctx.fillText(leftTitle, leftX + 24, topY + 46);
    ctx.font = `500 ${Math.max(14, Math.round(height * 0.026))}px ${font}`;
    ctx.fillText(leftBody, leftX + 24, topY + 94, colW - 48);

    ctx.globalAlpha = 1;
    ctx.fillStyle = accent;
    ctx.font = `700 ${Math.max(18, Math.round(height * 0.036))}px ${font}`;
    ctx.fillText(rightTitle, rightX + 24, topY + 46);
    ctx.fillStyle = text;
    ctx.font = `500 ${Math.max(14, Math.round(height * 0.026))}px ${font}`;
    ctx.fillText(rightBody, rightX + 24, topY + 94, colW - 48);
    ctx.restore();
  }
}

class ThreeOrbitCardPrimitive implements IScenePrimitiveRenderer {
  readonly primitiveId = "three_orbit_card";

  render(
    ctx: CanvasRenderingContext2D,
    block: SceneBlock,
    renderCtx: SceneRenderContext
  ): void {
    const { width, height, config, localTime } = renderCtx;
    const props = mergedBlockProps(block, config);
    const accent = config.theme.accent ?? "#a855f7";
    const surface = config.theme.surface ?? "#13111c";
    const text = config.theme.text ?? "#faf5ff";
    const font = config.theme.fontFamily ?? "Inter, sans-serif";

    const title = String(props.title ?? "Studio Engine");
    const tag = String(props.tag ?? "v2.0 RELEASE");
    const tilt = Math.sin(localTime * 1.6) * 0.08;

    const cardW = Math.min(width * 0.52, 520);
    const cardH = Math.min(height * 0.44, 300);

    ctx.save();
    ctx.translate(width / 2, height / 2);
    ctx.transform(1, tilt * 0.4, -tilt * 0.3, 0.96, 0, Math.sin(localTime * 2) * 8);

    ctx.fillStyle = surface;
    drawRoundedRect(ctx, -cardW / 2, -cardH / 2, cardW, cardH, 20);
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.fillStyle = accent;
    ctx.font = `700 12px ${font}`;
    ctx.textAlign = "center";
    ctx.fillText(tag.toUpperCase(), 0, -24);

    ctx.fillStyle = text;
    ctx.font = `800 ${Math.max(24, Math.round(height * 0.056))}px ${font}`;
    ctx.fillText(title, 0, 20);
    ctx.restore();
  }
}

class SocialQuoteCardPrimitive implements IScenePrimitiveRenderer {
  readonly primitiveId = "social_quote_card";

  render(
    ctx: CanvasRenderingContext2D,
    block: SceneBlock,
    renderCtx: SceneRenderContext
  ): void {
    const { width, height, config } = renderCtx;
    const props = mergedBlockProps(block, config);
    const accent = config.theme.accent ?? "#f43f5e";
    const surface = config.theme.surface ?? "#18181b";
    const text = config.theme.text ?? "#fafafa";
    const font = config.theme.fontFamily ?? "Inter, sans-serif";

    const quote = String(props.quote ?? "Build systems that scale with your ideas.");
    const author = String(props.author ?? "@creator");

    const cardW = Math.min(width * 0.72, 640);
    const cardH = Math.max(130, height * 0.24);
    const x = (width - cardW) / 2;
    const y = height * 0.64;

    ctx.save();
    ctx.fillStyle = surface;
    ctx.globalAlpha *= 0.9;
    drawRoundedRect(ctx, x, y, cardW, cardH, 16);
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.globalAlpha = 1;
    ctx.fillStyle = accent;
    ctx.font = `800 32px ${font}`;
    ctx.fillText('"', x + 22, y + 42);

    ctx.fillStyle = text;
    ctx.font = `700 ${Math.max(15, Math.round(height * 0.028))}px ${font}`;
    ctx.fillText(quote, x + 46, y + 54, cardW - 72);

    ctx.fillStyle = accent;
    ctx.font = `600 ${Math.max(12, Math.round(height * 0.02))}px ${font}`;
    ctx.fillText(author, x + 46, y + cardH - 22);
    ctx.restore();
  }
}

class DocArchiveMarkPrimitive implements IScenePrimitiveRenderer {
  readonly primitiveId = "doc_archive_mark";

  render(
    ctx: CanvasRenderingContext2D,
    block: SceneBlock,
    renderCtx: SceneRenderContext,
    blockBeats: ResolvedSceneBeat[]
  ): void {
    const { width, height, config, localTime, duration } = renderCtx;
    const props = mergedBlockProps(block, config);
    const theme = config.theme;
    const paperBg = theme.surface ?? "#f4efe4";
    const textColor = theme.text ?? "#1c1917";
    const accent = theme.accent ?? "#dc2626";
    const font = theme.fontFamily ?? "Georgia, serif";
    const source = String(props.source ?? "ARCHIVE SOURCE");
    const quote = String(props.quote ?? "");
    const highlightText = String(props.highlightText ?? "");

    const markBeat = blockBeats.find((b) => b.action === "circle" || b.action === "strike");
    const markProgress = markBeat
      ? markBeat.triggered
        ? markBeat.progress
        : 0
      : clamp01((localTime - duration * 0.25) / 0.5);

    const cardW = Math.min(width * 0.62, 620);
    const cardH = Math.max(170, height * 0.34);
    const x = (width - cardW) / 2;
    const y = (height - cardH) / 2;

    ctx.save();
    ctx.fillStyle = paperBg;
    drawRoundedRect(ctx, x, y, cardW, cardH, 8);
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = textColor;
    ctx.globalAlpha = 0.65;
    ctx.font = `700 ${Math.max(10, Math.round(height * 0.017))}px ${font}`;
    ctx.fillText(source.toUpperCase(), x + 28, y + 36);

    ctx.globalAlpha = 1;
    ctx.font = `500 ${Math.max(16, Math.round(height * 0.032))}px ${font}`;
    ctx.fillText(quote, x + 28, y + 84, cardW - 56);

    if (highlightText && markProgress > 0.02) {
      const hlY = y + 118;
      ctx.fillStyle = accent;
      ctx.font = `700 ${Math.max(14, Math.round(height * 0.026))}px ${font}`;
      ctx.fillText(highlightText, x + 28, hlY);

      const hlW = Math.min(cardW - 56, highlightText.length * 12 + 12);
      ctx.strokeStyle = accent;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x + 26, hlY + 8);
      ctx.lineTo(x + 26 + hlW * markProgress, hlY + 8);
      ctx.stroke();
    }
    ctx.restore();
  }
}

class DocIconGridPrimitive implements IScenePrimitiveRenderer {
  readonly primitiveId = "doc_icon_grid";

  render(
    ctx: CanvasRenderingContext2D,
    block: SceneBlock,
    renderCtx: SceneRenderContext,
    blockBeats: ResolvedSceneBeat[]
  ): void {
    const { width, height, config, localTime, duration } = renderCtx;
    const props = mergedBlockProps(block, config);
    const total = Math.max(4, Math.min(120, Number(props.total ?? 48)));
    const cols = Math.max(4, Math.min(16, Number(props.columns ?? 12)));
    const label = String(props.label ?? "SURVIVORS");
    const allGood = Boolean(props.allGood ?? false);

    const countBeat = blockBeats.find((b) => b.action === "countUp");
    const progress = countBeat
      ? countBeat.triggered
        ? countBeat.progress
        : 0
      : clamp01(localTime / Math.max(0.5, duration * 0.65));
    const activeCount = Math.round(total * evaluateEasing(progress, "ease-out"));

    const rows = Math.ceil(total / cols);
    const cell = Math.max(12, Math.min(24, Math.floor((width * 0.56) / cols)));
    const gridW = cols * cell;
    const gridH = rows * cell;
    const startX = (width - gridW) / 2;
    const startY = (height - gridH) / 2 + 12;

    ctx.save();
    ctx.fillStyle = config.theme.surface ?? "rgba(6, 22, 27, 0.88)";
    drawRoundedRect(ctx, startX - 24, startY - 56, gridW + 48, gridH + 80, 14);
    ctx.fill();

    ctx.fillStyle = config.theme.text ?? "#f8fafc";
    ctx.font = `800 ${Math.max(14, Math.round(height * 0.026))}px ${config.theme.fontFamily ?? "Inter, sans-serif"}`;
    ctx.fillText(`${activeCount.toLocaleString()} / ${total.toLocaleString()} ${label.toUpperCase()}`, startX, startY - 22);

    for (let i = 0; i < total; i++) {
      const r = Math.floor(i / cols);
      const c = i % cols;
      const cx = startX + c * cell + cell * 0.4;
      const cy = startY + r * cell + cell * 0.4;
      const lit = i < activeCount;
      ctx.fillStyle = lit
        ? allGood
          ? "#22c55e"
          : config.theme.accent ?? "#38bdf8"
        : "rgba(255,255,255,0.16)";
      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(3, cell * 0.24), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

class DocPillHeadlinePrimitive implements IScenePrimitiveRenderer {
  readonly primitiveId = "doc_pill_headline";

  render(
    ctx: CanvasRenderingContext2D,
    block: SceneBlock,
    renderCtx: SceneRenderContext
  ): void {
    const { width, height, config, localTime } = renderCtx;
    const props = mergedBlockProps(block, config);
    const pillText = String(props.pillText ?? "STATUS");
    const icon = String(props.icon ?? "check");
    const headline = String(props.headline ?? "");
    const font = config.theme.fontFamily ?? "Inter, sans-serif";
    const surface = config.theme.surface ?? "#0f172a";
    const accent = config.theme.accent ?? "#22c55e";

    const lineProgress = clamp01(localTime / 0.5);
    const badgeColor = icon === "cross" ? "#ef4444" : accent;
    const symbol = icon === "cross" ? "✕" : icon === "check" ? "✓" : "";

    ctx.save();
    const pillW = Math.min(width * 0.72, Math.max(200, pillText.length * 12 + 64));
    const px = (width - pillW) / 2;
    const py = height * 0.1;

    ctx.fillStyle = surface;
    drawRoundedRect(ctx, px, py, pillW, 40, 20);
    ctx.fill();
    ctx.strokeStyle = badgeColor;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = badgeColor;
    ctx.font = `800 14px ${font}`;
    ctx.textAlign = "center";
    ctx.fillText(`${symbol ? `${symbol} ` : ""}${pillText.toUpperCase()}`, width / 2, py + 25);

    if (headline) {
      ctx.fillStyle = config.theme.text ?? "#f8fafc";
      ctx.font = `800 ${Math.max(22, Math.round(height * 0.048))}px ${font}`;
      const hy = height * 0.86;
      ctx.fillText(headline.toUpperCase(), width / 2, hy);

      const uw = Math.min(width * 0.6, headline.length * 16);
      ctx.strokeStyle = accent;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(width / 2 - uw / 2, hy + 12);
      ctx.lineTo(width / 2 - uw / 2 + uw * lineProgress, hy + 12);
      ctx.stroke();
    }
    ctx.restore();
  }
}

class DocCutoutFigurePrimitive implements IScenePrimitiveRenderer {
  readonly primitiveId = "doc_cutout_figure";

  render(
    ctx: CanvasRenderingContext2D,
    block: SceneBlock,
    renderCtx: SceneRenderContext
  ): void {
    const { width, height, config, localTime } = renderCtx;
    const props = mergedBlockProps(block, config);
    const figure = String(props.figure ?? "ship");
    const label = String(props.label ?? "SUBJECT");
    const bob = Math.sin(localTime * 2.2) * 5;
    const accent = config.theme.accent ?? "#38bdf8";
    const surface = config.theme.surface ?? "#0f172a";
    const text = config.theme.text ?? "#f8fafc";

    const cx = width * 0.5;
    const cy = height * 0.56 + bob;

    ctx.save();
    ctx.fillStyle = accent;
    ctx.strokeStyle = surface;
    ctx.lineWidth = 3;

    if (figure === "person") {
      ctx.beginPath();
      ctx.arc(cx, cy - 44, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      drawRoundedRect(ctx, cx - 18, cy - 24, 36, 56, 10);
      ctx.fill();
      ctx.stroke();
    } else if (figure === "bus") {
      drawRoundedRect(ctx, cx - 95, cy - 34, 190, 68, 10);
      ctx.fill();
      ctx.stroke();
    } else if (figure === "tent") {
      ctx.beginPath();
      ctx.moveTo(cx, cy - 52);
      ctx.lineTo(cx + 64, cy + 32);
      ctx.lineTo(cx - 64, cy + 32);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(cx - 96, cy - 10);
      ctx.lineTo(cx + 96, cy - 10);
      ctx.lineTo(cx + 72, cy + 28);
      ctx.lineTo(cx - 72, cy + 28);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      drawRoundedRect(ctx, cx - 28, cy - 42, 56, 32, 4);
      ctx.fill();
      ctx.stroke();
    }

    ctx.fillStyle = surface;
    drawRoundedRect(ctx, cx - 64, cy + 44, 128, 28, 6);
    ctx.fill();
    ctx.fillStyle = text;
    ctx.font = `700 12px ${config.theme.fontFamily ?? "Inter, sans-serif"}`;
    ctx.textAlign = "center";
    ctx.fillText(label.toUpperCase(), cx, cy + 62);
    ctx.restore();
  }
}

export class ScenePrimitiveRegistry {
  private readonly primitives = new Map<string, IScenePrimitiveRenderer>();

  register(primitive: IScenePrimitiveRenderer): this {
    this.primitives.set(primitive.primitiveId, primitive);
    return this;
  }

  resolve(primitiveId: string): IScenePrimitiveRenderer | undefined {
    return this.primitives.get(primitiveId);
  }
}

export const scenePrimitiveRegistry = new ScenePrimitiveRegistry()
  .register(new DocOptionsCardPrimitive())
  .register(new DocDepthRulerPrimitive())
  .register(new StoryBeatSlidePrimitive())
  .register(new ClockDialPrimitive())
  .register(new ThreeDepthGridPrimitive())
  .register(new WhiteboardDiagramPrimitive())
  .register(new StatCounterCardPrimitive())
  .register(new PptBulletSlidePrimitive())
  .register(new PptComparisonSplitPrimitive())
  .register(new ThreeOrbitCardPrimitive())
  .register(new SocialQuoteCardPrimitive())
  .register(new DocArchiveMarkPrimitive())
  .register(new DocIconGridPrimitive())
  .register(new DocPillHeadlinePrimitive())
  .register(new DocCutoutFigurePrimitive());

function renderBlocksWithEnvelope(renderCtx: SceneRenderContext): void {
  const { canvas, width, height, localTime, duration, config, beats } = renderCtx;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  ctx.clearRect(0, 0, width, height);
  const env = resolveEnvelope(config, localTime, duration);
  if (env.opacity <= 0.01) return;

  ctx.save();
  ctx.globalAlpha = env.opacity;
  ctx.translate(width / 2, height / 2 + env.offsetY);
  ctx.scale(env.scale, env.scale);
  ctx.translate(-width / 2, -height / 2);

  if (config.mode === "slide" || config.mode === "panel") {
    ctx.fillStyle = config.theme.bg ?? "#09090b";
    if (config.mode === "panel") {
      drawRoundedRect(ctx, width * 0.05, height * 0.08, width * 0.9, height * 0.84, 18);
      ctx.fill();
    } else {
      ctx.fillRect(0, 0, width, height);
    }
  }

  for (const block of config.blocks) {
    const renderer = scenePrimitiveRegistry.resolve(block.primitiveId);
    const blockBeats = beats.byBlockId.get(block.id) ?? [];
    if (renderer) {
      renderer.render(ctx, block, renderCtx, blockBeats);
    } else {
      const title = String(block.props.title ?? config.props.title ?? block.primitiveId);
      ctx.fillStyle = config.theme.surface ?? "#18181b";
      drawRoundedRect(ctx, 28, 28, Math.min(360, width * 0.45), 76, 12);
      ctx.fill();
      ctx.fillStyle = config.theme.text ?? "#f8fafc";
      ctx.font = `600 16px ${config.theme.fontFamily ?? "Inter, sans-serif"}`;
      ctx.fillText(title, 46, 72);
    }
  }

  ctx.restore();
}

const sceneCodeCache = new Map<string, ReturnType<typeof compileCodeClip>>();

export function compileSceneCode(source: string): ReturnType<typeof compileCodeClip> {
  const trimmed = source.trim();
  if (!trimmed) return { fn: null, error: null };
  const cached = sceneCodeCache.get(trimmed);
  if (cached) return cached;

  let compiled = compileCodeClip(trimmed);
  if (!compiled.fn && !/\b(?:function|const|let|var)\s+(?:draw|render)\b/.test(trimmed)) {
    const wrapped = `function render(ctx, env) {\n  const { t, duration, width, height, params, source } = env;\n  ${trimmed}\n}`;
    const wrappedRes = compileCodeClip(wrapped);
    if (wrappedRes.fn || wrappedRes.error) {
      compiled = wrappedRes;
    }
  }

  if (sceneCodeCache.size >= 64) {
    const firstKey = sceneCodeCache.keys().next().value;
    if (firstKey !== undefined) sceneCodeCache.delete(firstKey);
  }
  sceneCodeCache.set(trimmed, compiled);
  return compiled;
}

function tryRenderCodeOverride(renderCtx: SceneRenderContext): boolean {
  const { canvas, width, height, localTime, duration, config } = renderCtx;
  if (!config.codeOverride?.trim()) return false;
  const compiled = compileSceneCode(config.codeOverride);
  const ctx = canvas.getContext("2d");
  if (!ctx || !compiled.fn) return false;
  ctx.clearRect(0, 0, width, height);
  try {
    compiled.fn(ctx, {
      t: localTime,
      duration,
      width,
      height,
      params: {
        ...(config.props as Record<string, number | string | boolean>),
        ...(config.theme.bg ? { themeBg: config.theme.bg } : {}),
        ...(config.theme.surface ? { themeSurface: config.theme.surface } : {}),
        ...(config.theme.accent ? { themeAccent: config.theme.accent } : {}),
        ...(config.theme.text ? { themeText: config.theme.text } : {}),
      },
      source: renderCtx.sourceElement ?? null,
    });
  } catch (err) {
    ctx.fillStyle = "#18181b";
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = "#f87171";
    ctx.font = "600 14px monospace";
    ctx.fillText(`Scene Code Error: ${err instanceof Error ? err.message : String(err)}`, 24, 40);
  }
  return true;
}

export class Canvas2DSceneRenderer implements ISceneRenderer {
  readonly kind: SceneRendererKind = "canvas-2d";

  render(renderCtx: SceneRenderContext): void {
    if (tryRenderCodeOverride(renderCtx)) return;
    renderBlocksWithEnvelope(renderCtx);
  }
}

export class SvgCanvasSceneRenderer implements ISceneRenderer {
  readonly kind: SceneRendererKind = "svg-canvas";

  render(renderCtx: SceneRenderContext): void {
    if (tryRenderCodeOverride(renderCtx)) return;
    renderBlocksWithEnvelope(renderCtx);
  }
}

export class Three3DSceneRenderer implements ISceneRenderer {
  readonly kind: SceneRendererKind = "three-3d";

  render(renderCtx: SceneRenderContext): void {
    if (tryRenderCodeOverride(renderCtx)) return;
    renderBlocksWithEnvelope(renderCtx);
  }
}

export class GlslSceneRenderer implements ISceneRenderer {
  readonly kind: SceneRendererKind = "glsl";

  render(renderCtx: SceneRenderContext): void {
    const { canvas, width, height, localTime, duration, config, sourceElement } = renderCtx;
    const shader = config.codeOverride?.trim() || DEFAULT_FRAGMENT_SHADER;
    const uniforms: Record<string, number | number[]> = {};
    for (const [k, v] of Object.entries(config.props)) {
      if (typeof v === "number") uniforms[k] = v;
    }
    renderShaderToCanvas(
      canvas,
      shader,
      {
        u_time: localTime,
        u_duration: duration,
        u_resolution: [width, height],
        ...uniforms,
      },
      sourceElement ?? null
    );
  }
}

export class SceneRendererRegistry {
  private readonly renderers = new Map<SceneRendererKind, ISceneRenderer>();

  register(renderer: ISceneRenderer): this {
    this.renderers.set(renderer.kind, renderer);
    return this;
  }

  resolve(kind: SceneRendererKind): ISceneRenderer {
    return this.renderers.get(kind) ?? this.renderers.get("canvas-2d")!;
  }

  disposeAll(): void {
    for (const r of this.renderers.values()) {
      r.dispose?.();
    }
  }
}

export const sceneRendererRegistry = new SceneRendererRegistry()
  .register(new Canvas2DSceneRenderer())
  .register(new SvgCanvasSceneRenderer())
  .register(new Three3DSceneRenderer())
  .register(new GlslSceneRenderer());
