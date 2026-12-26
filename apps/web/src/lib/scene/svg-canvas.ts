/**
 * Synchronous SVG-to-Canvas2D rasterizer for `svg-canvas` scenes.
 *
 * Loading SVG through an <img> is asynchronous, which makes export frames
 * non-deterministic (the first frames would be blank). Instead the markup is
 * parsed once into a small node tree and replayed onto a 2D context on every
 * frame. Supported: svg/g/rect/circle/ellipse/line/polyline/polygon/path/text,
 * presentation attributes and `style`, inherited fill/stroke/opacity/font,
 * `transform` (matrix/translate/scale/rotate/skewX/skewY) and viewBox with
 * preserveAspectRatio "none" or xMidYMid meet (default). Gradient paint
 * servers (`url(#id)`) resolve to the gradient's first stop color.
 */

export interface SvgNode {
  tag: string;
  attrs: Record<string, string>;
  children: SvgNode[];
  text: string;
}

export interface ParsedSvg {
  root: SvgNode;
  ids: Map<string, SvgNode>;
}

export type SvgParseResult = { ok: true; svg: ParsedSvg } | { ok: false; error: string };

export function isSvgMarkup(source: string | undefined | null): boolean {
  if (!source) return false;
  const t = source.trim();
  return /^(<\?xml[^>]*>\s*)?<svg[\s>]/i.test(t);
}

/** Replaces `{{key}}` placeholders with param values; unknown keys stay empty. */
export function interpolateSvgTemplate(markup: string, params: Record<string, unknown>): string {
  return markup.replace(/\{\{\s*([A-Za-z0-9_.-]+)\s*\}\}/g, (_m, key: string) => {
    const v = params[key];
    if (v === undefined || v === null) return "";
    return escapeXml(String(v));
  });
}

function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function decodeEntities(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&amp;/g, "&");
}

/**
 * Minimal XML parser (elements, attributes, text, comments, CDATA). It is
 * self-contained so parsing behaves the same in the browser, Tauri webviews and
 * tests, without depending on DOMParser.
 */
export function parseSvg(markup: string): SvgParseResult {
  const src = markup.trim();
  const ids = new Map<string, SvgNode>();
  const stack: SvgNode[] = [];
  let root: SvgNode | null = null;
  let i = 0;

  const pushText = (raw: string) => {
    const parent = stack[stack.length - 1];
    if (parent && raw) parent.text += decodeEntities(raw);
  };

  while (i < src.length) {
    const lt = src.indexOf("<", i);
    if (lt < 0) {
      pushText(src.slice(i));
      break;
    }
    if (lt > i) pushText(src.slice(i, lt));

    if (src.startsWith("<!--", lt)) {
      const end = src.indexOf("-->", lt + 4);
      if (end < 0) return { ok: false, error: "Unterminated comment" };
      i = end + 3;
      continue;
    }
    if (src.startsWith("<![CDATA[", lt)) {
      const end = src.indexOf("]]>", lt + 9);
      if (end < 0) return { ok: false, error: "Unterminated CDATA" };
      const parent = stack[stack.length - 1];
      if (parent) parent.text += src.slice(lt + 9, end);
      i = end + 3;
      continue;
    }
    if (src.startsWith("<?", lt) || src.startsWith("<!", lt)) {
      const end = src.indexOf(">", lt);
      if (end < 0) return { ok: false, error: "Unterminated declaration" };
      i = end + 1;
      continue;
    }
    if (src.startsWith("</", lt)) {
      const end = src.indexOf(">", lt);
      if (end < 0) return { ok: false, error: "Unterminated closing tag" };
      const name = src.slice(lt + 2, end).trim();
      const open = stack.pop();
      if (!open || open.tag !== stripNs(name)) {
        return { ok: false, error: `Mismatched closing tag </${name}>` };
      }
      i = end + 1;
      continue;
    }

    const tagMatch = /^<([A-Za-z_][\w:.-]*)/.exec(src.slice(lt));
    if (!tagMatch) return { ok: false, error: `Invalid tag at offset ${lt}` };
    let j = lt + tagMatch[0].length;
    const attrs: Record<string, string> = {};
    const attrRe = /\s*([A-Za-z_:][\w:.-]*)\s*=\s*("([^"]*)"|'([^']*)')/y;
    for (;;) {
      attrRe.lastIndex = j;
      const m = attrRe.exec(src);
      if (!m) break;
      attrs[stripNs(m[1])] = decodeEntities(m[3] ?? m[4] ?? "");
      j = attrRe.lastIndex;
    }
    while (j < src.length && /\s/.test(src[j])) j++;
    let selfClosing = false;
    if (src.startsWith("/>", j)) {
      selfClosing = true;
      j += 2;
    } else if (src[j] === ">") {
      j += 1;
    } else {
      return { ok: false, error: `Malformed attributes in <${tagMatch[1]}>` };
    }

    const node: SvgNode = { tag: stripNs(tagMatch[1]), attrs, children: [], text: "" };
    if (attrs.id) ids.set(attrs.id, node);
    const parent = stack[stack.length - 1];
    if (parent) parent.children.push(node);
    else if (!root) root = node;
    else return { ok: false, error: "Multiple root elements" };
    if (!selfClosing) stack.push(node);
    i = j;
  }

  if (stack.length > 0) return { ok: false, error: `Unclosed <${stack[stack.length - 1].tag}>` };
  if (!root || root.tag !== "svg") return { ok: false, error: "Root element must be <svg>" };
  return { ok: true, svg: { root, ids } };
}

function stripNs(name: string): string {
  const idx = name.indexOf(":");
  return idx >= 0 && !name.startsWith("xmlns") && !name.startsWith("xlink") ? name.slice(idx + 1) : name;
}

type Matrix = [number, number, number, number, number, number];

export function parseSvgTransform(value: string | undefined): Matrix {
  let m: Matrix = [1, 0, 0, 1, 0, 0];
  if (!value) return m;
  const re = /(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(value))) {
    const n = match[2]
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(Number)
      .map((x) => (Number.isFinite(x) ? x : 0));
    let t: Matrix;
    switch (match[1]) {
      case "matrix":
        t = [n[0] ?? 1, n[1] ?? 0, n[2] ?? 0, n[3] ?? 1, n[4] ?? 0, n[5] ?? 0];
        break;
      case "translate":
        t = [1, 0, 0, 1, n[0] ?? 0, n[1] ?? 0];
        break;
      case "scale":
        t = [n[0] ?? 1, 0, 0, n[1] ?? n[0] ?? 1, 0, 0];
        break;
      case "rotate": {
        const a = ((n[0] ?? 0) * Math.PI) / 180;
        const c = Math.cos(a);
        const s = Math.sin(a);
        const cx = n[1] ?? 0;
        const cy = n[2] ?? 0;
        t = [c, s, -s, c, cx - c * cx + s * cy, cy - s * cx - c * cy];
        break;
      }
      case "skewX":
        t = [1, 0, Math.tan(((n[0] ?? 0) * Math.PI) / 180), 1, 0, 0];
        break;
      default:
        t = [1, Math.tan(((n[0] ?? 0) * Math.PI) / 180), 0, 1, 0, 0];
        break;
    }
    m = multiply(m, t);
  }
  return m;
}

function multiply(a: Matrix, b: Matrix): Matrix {
  return [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
  ];
}

interface PaintStyle {
  fill: string;
  stroke: string;
  strokeWidth: number;
  strokeDasharray: number[];
  strokeDashoffset: number;
  opacity: number;
  fillOpacity: number;
  strokeOpacity: number;
  fontSize: number;
  fontFamily: string;
  fontWeight: string;
  textAnchor: string;
  lineCap: CanvasLineCap;
  lineJoin: CanvasLineJoin;
  fillRule: CanvasFillRule;
}

const DEFAULT_STYLE: PaintStyle = {
  fill: "#000000",
  stroke: "none",
  strokeWidth: 1,
  strokeDasharray: [],
  strokeDashoffset: 0,
  opacity: 1,
  fillOpacity: 1,
  strokeOpacity: 1,
  fontSize: 16,
  fontFamily: "Inter, sans-serif",
  fontWeight: "400",
  textAnchor: "start",
  lineCap: "butt",
  lineJoin: "miter",
  fillRule: "nonzero",
};

function readProps(node: SvgNode): Record<string, string> {
  const props: Record<string, string> = { ...node.attrs };
  const style = node.attrs.style;
  if (style) {
    for (const decl of style.split(";")) {
      const idx = decl.indexOf(":");
      if (idx < 0) continue;
      const k = decl.slice(0, idx).trim();
      const v = decl.slice(idx + 1).trim();
      if (k) props[k] = v;
    }
  }
  return props;
}

function num(v: string | undefined, fallback: number): number {
  if (v === undefined) return fallback;
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : fallback;
}

function rootDim(v: string | undefined, fallback: number): number {
  if (v === undefined) return fallback;
  const trimmed = v.trim();
  if (!trimmed) return fallback;
  const n = parseFloat(trimmed);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  if (trimmed.endsWith("%")) return (n / 100) * fallback;
  return n;
}

function inheritStyle(parent: PaintStyle, node: SvgNode): PaintStyle {
  const p = readProps(node);
  const s: PaintStyle = { ...parent, opacity: 1 };
  if (p.fill !== undefined) {
    const f = p.fill.trim();
    s.fill = f === "inherit" ? parent.fill : f;
  }
  if (p.stroke !== undefined) {
    const st = p.stroke.trim();
    s.stroke = st === "inherit" ? parent.stroke : st;
  }
  if (p["stroke-width"] !== undefined) s.strokeWidth = num(p["stroke-width"], parent.strokeWidth);
  if (p["stroke-dasharray"] !== undefined) {
    const raw = p["stroke-dasharray"].trim();
    s.strokeDasharray =
      raw === "none"
        ? []
        : raw
            .split(/[\s,]+/)
            .filter(Boolean)
            .map((x) => parseFloat(x))
            .filter((n) => Number.isFinite(n) && n >= 0);
  }
  if (p["stroke-dashoffset"] !== undefined) {
    s.strokeDashoffset = num(p["stroke-dashoffset"], parent.strokeDashoffset);
  }
  if (p.opacity !== undefined) s.opacity = clamp01(num(p.opacity, 1));
  if (p["fill-opacity"] !== undefined) s.fillOpacity = clamp01(num(p["fill-opacity"], 1));
  if (p["stroke-opacity"] !== undefined) s.strokeOpacity = clamp01(num(p["stroke-opacity"], 1));
  if (p["font-size"] !== undefined) s.fontSize = num(p["font-size"], parent.fontSize);
  if (p["font-family"] !== undefined) s.fontFamily = p["font-family"];
  if (p["font-weight"] !== undefined) s.fontWeight = p["font-weight"];
  if (p["text-anchor"] !== undefined) s.textAnchor = p["text-anchor"];
  if (p["stroke-linecap"] === "round" || p["stroke-linecap"] === "square" || p["stroke-linecap"] === "butt") {
    s.lineCap = p["stroke-linecap"];
  }
  if (p["stroke-linejoin"] === "round" || p["stroke-linejoin"] === "bevel" || p["stroke-linejoin"] === "miter") {
    s.lineJoin = p["stroke-linejoin"];
  }
  if (p["fill-rule"] === "evenodd" || p["fill-rule"] === "nonzero") s.fillRule = p["fill-rule"];
  return s;
}

interface SvgBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

function colorWithOpacity(color: string, opacityStr: string | undefined): string {
  if (opacityStr === undefined) return color;
  const op = clamp01(num(opacityStr, 1));
  if (op >= 1) return color;
  const hex = color.trim();
  const short = /^#([0-9a-f]{3})$/i.exec(hex);
  if (short) {
    const [r, g, b] = short[1].split("").map((c) => parseInt(c + c, 16));
    return `rgba(${r}, ${g}, ${b}, ${op})`;
  }
  const full = /^#([0-9a-f]{6})$/i.exec(hex);
  if (full) {
    const r = parseInt(full[1].slice(0, 2), 16);
    const g = parseInt(full[1].slice(2, 4), 16);
    const b = parseInt(full[1].slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${op})`;
  }
  return color;
}

function gradCoord(
  val: string | undefined,
  fallbackFrac: number,
  origin: number,
  span: number,
  userSpace: boolean
): number {
  if (val === undefined) return origin + fallbackFrac * span;
  const trimmed = val.trim();
  const n = parseFloat(trimmed);
  if (!Number.isFinite(n)) return origin + fallbackFrac * span;
  if (trimmed.endsWith("%")) return origin + (n / 100) * span;
  return userSpace ? n : origin + n * span;
}

function resolvePaint(
  value: string,
  svg: ParsedSvg,
  ctx: CanvasRenderingContext2D,
  bbox: SvgBox,
  viewBox: [number, number, number, number]
): string | CanvasGradient {
  const v = value.trim();
  const url = /^url\(\s*#([^)\s]+)\s*\)/.exec(v);
  if (!url) return v;
  const target = svg.ids.get(url[1]);
  if (!target) return "none";

  const refId = (target.attrs.href ?? target.attrs["xlink:href"] ?? "").replace(/^#/, "");
  const refTarget = refId ? svg.ids.get(refId) : undefined;
  const stopSource = target.children.some((c) => c.tag === "stop") ? target : refTarget ?? target;
  const stops = stopSource.children.filter((c) => c.tag === "stop");
  if (stops.length === 0) return "none";

  const parsedStops = stops.map((stop) => {
    const sp = readProps(stop);
    const rawOff = (sp.offset ?? "0").trim();
    const offNum = parseFloat(rawOff);
    const offset = clamp01(Number.isFinite(offNum) ? (rawOff.endsWith("%") ? offNum / 100 : offNum) : 0);
    const color = colorWithOpacity(sp["stop-color"] ?? "#000000", sp["stop-opacity"]);
    return { offset, color };
  });

  if (parsedStops.length === 1) return parsedStops[0].color;

  const userSpace = target.attrs.gradientUnits === "userSpaceOnUse";
  const [ox, oy, ow, oh] = userSpace ? viewBox : [bbox.x, bbox.y, bbox.w, bbox.h];

  if (target.tag === "linearGradient") {
    if (typeof ctx.createLinearGradient !== "function") return parsedStops[0].color;
    const x1 = gradCoord(target.attrs.x1, 0, ox, ow, userSpace);
    const y1 = gradCoord(target.attrs.y1, 0, oy, oh, userSpace);
    const x2 = gradCoord(target.attrs.x2, 1, ox, ow, userSpace);
    const y2 = gradCoord(target.attrs.y2, 0, oy, oh, userSpace);
    const grad = ctx.createLinearGradient(x1, y1, x2, y2);
    if (!grad) return parsedStops[0].color;
    for (const s of parsedStops) grad.addColorStop(s.offset, s.color);
    return grad;
  }

  if (target.tag === "radialGradient") {
    if (typeof ctx.createRadialGradient !== "function") return parsedStops[0].color;
    const cx = gradCoord(target.attrs.cx, 0.5, ox, ow, userSpace);
    const cy = gradCoord(target.attrs.cy, 0.5, oy, oh, userSpace);
    const fx = target.attrs.fx !== undefined ? gradCoord(target.attrs.fx, 0.5, ox, ow, userSpace) : cx;
    const fy = target.attrs.fy !== undefined ? gradCoord(target.attrs.fy, 0.5, oy, oh, userSpace) : cy;
    const r = gradCoord(target.attrs.r, 0.5, 0, Math.max(ow, oh), userSpace);
    const grad = ctx.createRadialGradient(fx, fy, 0, cx, cy, Math.max(0.001, r));
    if (!grad) return parsedStops[0].color;
    for (const s of parsedStops) grad.addColorStop(s.offset, s.color);
    return grad;
  }

  return parsedStops[0].color;
}

function applyStroke(ctx: CanvasRenderingContext2D, style: PaintStyle): void {
  ctx.lineWidth = style.strokeWidth;
  ctx.lineCap = style.lineCap;
  ctx.lineJoin = style.lineJoin;
  if (typeof ctx.setLineDash === "function") {
    ctx.setLineDash(style.strokeDasharray);
  }
  ctx.lineDashOffset = style.strokeDasharray.length > 0 ? style.strokeDashoffset : 0;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function pointsOf(value: string | undefined): Array<[number, number]> {
  const n = (value ?? "")
    .split(/[\s,]+/)
    .filter(Boolean)
    .map(Number);
  const out: Array<[number, number]> = [];
  for (let k = 0; k + 1 < n.length; k += 2) {
    if (Number.isFinite(n[k]) && Number.isFinite(n[k + 1])) out.push([n[k], n[k + 1]]);
  }
  return out;
}

export interface SvgDrawOptions {
  width: number;
  height: number;
  /** Factory for Path2D; injectable so non-DOM environments can provide one. */
  createPath?: (d: string) => Path2D;
}

/**
 * Draws a parsed SVG fitted into width x height. Returns the number of
 * shape elements drawn (useful for diagnostics/tests).
 */
export function drawSvg(ctx: CanvasRenderingContext2D, svg: ParsedSvg, opts: SvgDrawOptions): number {
  const { root } = svg;
  const vb = (root.attrs.viewBox ?? "")
    .split(/[\s,]+/)
    .filter(Boolean)
    .map(Number);
  const intrinsicW = rootDim(root.attrs.width, opts.width);
  const intrinsicH = rootDim(root.attrs.height, opts.height);
  const viewBox: [number, number, number, number] =
    vb.length === 4 && vb.every(Number.isFinite) && vb[2] > 0 && vb[3] > 0
      ? [vb[0], vb[1], vb[2], vb[3]]
      : [0, 0, intrinsicW, intrinsicH];
  const [vx, vy, vw, vh] = viewBox;
  const viewBoxRect: SvgBox = { x: vx, y: vy, w: vw, h: vh };

  ctx.save();
  const par = (root.attrs.preserveAspectRatio ?? "xMidYMid meet").trim();
  if (par === "none") {
    ctx.scale(opts.width / vw, opts.height / vh);
  } else {
    const s = par.endsWith("slice")
      ? Math.max(opts.width / vw, opts.height / vh)
      : Math.min(opts.width / vw, opts.height / vh);
    ctx.translate((opts.width - vw * s) / 2, (opts.height - vh * s) / 2);
    ctx.scale(s, s);
  }
  ctx.translate(-vx, -vy);

  const createPath = opts.createPath ?? ((d: string) => new Path2D(d));
  let drawn = 0;
  const baseAlpha = ctx.globalAlpha;

  const visit = (node: SvgNode, parentStyle: PaintStyle, alpha: number) => {
    if (node.tag === "defs" || node.tag === "linearGradient" || node.tag === "radialGradient") return;
    if (node.tag === "title" || node.tag === "desc" || node.tag === "metadata" || node.tag === "style") return;
    const props = readProps(node);
    if (props.display === "none" || props.visibility === "hidden") return;
    const style = inheritStyle(parentStyle, node);
    const nodeAlpha = alpha * style.opacity;

    ctx.save();
    if (node.attrs.transform) {
      const m = parseSvgTransform(node.attrs.transform);
      ctx.transform(m[0], m[1], m[2], m[3], m[4], m[5]);
    }

    if (node.tag === "svg" || node.tag === "g" || node.tag === "a") {
      for (const child of node.children) visit(child, style, nodeAlpha);
      ctx.restore();
      return;
    }

    const paint = (path: Path2D | null, bbox: SvgBox) => {
      applyStroke(ctx, style);
      if (style.fill !== "none" && style.fill !== "transparent") {
        const fillPaint = resolvePaint(style.fill, svg, ctx, bbox, viewBox);
        if (fillPaint !== "none" && fillPaint !== "transparent") {
          ctx.globalAlpha = baseAlpha * nodeAlpha * style.fillOpacity;
          ctx.fillStyle = fillPaint;
          if (path) ctx.fill(path, style.fillRule);
          else ctx.fill(style.fillRule);
        }
      }
      if (style.stroke !== "none" && style.stroke !== "transparent" && style.strokeWidth > 0) {
        const strokePaint = resolvePaint(style.stroke, svg, ctx, bbox, viewBox);
        if (strokePaint !== "none" && strokePaint !== "transparent") {
          ctx.globalAlpha = baseAlpha * nodeAlpha * style.strokeOpacity;
          ctx.strokeStyle = strokePaint;
          if (path) ctx.stroke(path);
          else ctx.stroke();
        }
      }
      drawn += 1;
    };

    switch (node.tag) {
      case "rect": {
        const x = num(props.x, 0);
        const y = num(props.y, 0);
        const w = num(props.width, 0);
        const h = num(props.height, 0);
        if (w > 0 && h > 0) {
          const rx = Math.min(num(props.rx, num(props.ry, 0)), w / 2);
          const ry = Math.min(num(props.ry, rx), h / 2);
          ctx.beginPath();
          if (rx > 0 || ry > 0) {
            ctx.moveTo(x + rx, y);
            ctx.lineTo(x + w - rx, y);
            ctx.ellipse(x + w - rx, y + ry, rx, ry, 0, -Math.PI / 2, 0);
            ctx.lineTo(x + w, y + h - ry);
            ctx.ellipse(x + w - rx, y + h - ry, rx, ry, 0, 0, Math.PI / 2);
            ctx.lineTo(x + rx, y + h);
            ctx.ellipse(x + rx, y + h - ry, rx, ry, 0, Math.PI / 2, Math.PI);
            ctx.lineTo(x, y + ry);
            ctx.ellipse(x + rx, y + ry, rx, ry, 0, Math.PI, (3 * Math.PI) / 2);
            ctx.closePath();
          } else {
            ctx.rect(x, y, w, h);
          }
          paint(null, { x, y, w, h });
        }
        break;
      }
      case "circle": {
        const r = num(props.r, 0);
        if (r > 0) {
          const cx = num(props.cx, 0);
          const cy = num(props.cy, 0);
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          paint(null, { x: cx - r, y: cy - r, w: r * 2, h: r * 2 });
        }
        break;
      }
      case "ellipse": {
        const rx = num(props.rx, 0);
        const ry = num(props.ry, 0);
        if (rx > 0 && ry > 0) {
          const cx = num(props.cx, 0);
          const cy = num(props.cy, 0);
          ctx.beginPath();
          ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
          paint(null, { x: cx - rx, y: cy - ry, w: rx * 2, h: ry * 2 });
        }
        break;
      }
      case "line": {
        const x1 = num(props.x1, 0);
        const y1 = num(props.y1, 0);
        const x2 = num(props.x2, 0);
        const y2 = num(props.y2, 0);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        const savedFill = style.fill;
        style.fill = "none";
        paint(null, {
          x: Math.min(x1, x2),
          y: Math.min(y1, y2),
          w: Math.abs(x2 - x1) || 1,
          h: Math.abs(y2 - y1) || 1,
        });
        style.fill = savedFill;
        break;
      }
      case "polyline":
      case "polygon": {
        const pts = pointsOf(props.points);
        if (pts.length >= 2) {
          ctx.beginPath();
          ctx.moveTo(pts[0][0], pts[0][1]);
          let minX = pts[0][0];
          let minY = pts[0][1];
          let maxX = minX;
          let maxY = minY;
          for (let k = 1; k < pts.length; k++) {
            const [px, py] = pts[k];
            ctx.lineTo(px, py);
            if (px < minX) minX = px;
            if (py < minY) minY = py;
            if (px > maxX) maxX = px;
            if (py > maxY) maxY = py;
          }
          if (node.tag === "polygon") ctx.closePath();
          paint(null, { x: minX, y: minY, w: maxX - minX || 1, h: maxY - minY || 1 });
        }
        break;
      }
      case "path": {
        const d = props.d;
        if (d && d.trim()) paint(createPath(d), viewBoxRect);
        break;
      }
      case "text": {
        const content = (node.text + node.children.map((c) => c.text).join("")).replace(/\s+/g, " ").trim();
        if (content) {
          ctx.font = `${style.fontWeight} ${style.fontSize}px ${style.fontFamily}`;
          ctx.textAlign = style.textAnchor === "middle" ? "center" : style.textAnchor === "end" ? "right" : "left";
          const tx = num(props.x, 0) + num(props.dx, 0);
          const ty = num(props.y, 0) + num(props.dy, 0);
          const textW = typeof ctx.measureText === "function" ? ctx.measureText(content).width : content.length * style.fontSize * 0.6;
          const textBox: SvgBox = { x: tx, y: ty - style.fontSize, w: Math.max(1, textW), h: style.fontSize };
          if (style.fill !== "none" && style.fill !== "transparent") {
            const fillPaint = resolvePaint(style.fill, svg, ctx, textBox, viewBox);
            if (fillPaint !== "none" && fillPaint !== "transparent") {
              ctx.globalAlpha = baseAlpha * nodeAlpha * style.fillOpacity;
              ctx.fillStyle = fillPaint;
              ctx.fillText(content, tx, ty);
            }
          }
          if (style.stroke !== "none" && style.stroke !== "transparent" && style.strokeWidth > 0) {
            const strokePaint = resolvePaint(style.stroke, svg, ctx, textBox, viewBox);
            if (strokePaint !== "none" && strokePaint !== "transparent") {
              ctx.globalAlpha = baseAlpha * nodeAlpha * style.strokeOpacity;
              ctx.strokeStyle = strokePaint;
              applyStroke(ctx, style);
              ctx.strokeText(content, tx, ty);
            }
          }
          drawn += 1;
        }
        break;
      }
      default:
        break;
    }
    ctx.restore();
  };

  visit(root, DEFAULT_STYLE, 1);
  ctx.restore();
  return drawn;
}

const parsedCache = new Map<string, SvgParseResult>();

export function parseSvgCached(markup: string): SvgParseResult {
  const hit = parsedCache.get(markup);
  if (hit) return hit;
  const res = parseSvg(markup);
  if (parsedCache.size >= 32) {
    const first = parsedCache.keys().next().value;
    if (first !== undefined) parsedCache.delete(first);
  }
  parsedCache.set(markup, res);
  return res;
}
