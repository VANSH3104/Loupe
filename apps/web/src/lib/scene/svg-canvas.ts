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

function inheritStyle(parent: PaintStyle, node: SvgNode, svg: ParsedSvg): PaintStyle {
  const p = readProps(node);
  const s: PaintStyle = { ...parent, opacity: 1 };
  if (p.fill !== undefined) s.fill = resolvePaint(p.fill, svg, parent.fill);
  if (p.stroke !== undefined) s.stroke = resolvePaint(p.stroke, svg, parent.stroke);
  if (p["stroke-width"] !== undefined) s.strokeWidth = num(p["stroke-width"], parent.strokeWidth);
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

function resolvePaint(value: string, svg: ParsedSvg, inherited: string): string {
  const v = value.trim();
  if (v === "inherit") return inherited;
  const url = /^url\(\s*#([^)\s]+)\s*\)/.exec(v);
  if (!url) return v;
  const target = svg.ids.get(url[1]);
  const stop = target?.children.find((c) => c.tag === "stop");
  if (!stop) return "none";
  const sp = readProps(stop);
  return sp["stop-color"] ?? "#000000";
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
  const intrinsicW = num(root.attrs.width, opts.width);
  const intrinsicH = num(root.attrs.height, opts.height);
  const [vx, vy, vw, vh] =
    vb.length === 4 && vb.every(Number.isFinite) && vb[2] > 0 && vb[3] > 0
      ? vb
      : [0, 0, intrinsicW, intrinsicH];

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
    const style = inheritStyle(parentStyle, node, svg);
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

    const paint = (path: Path2D | null) => {
      ctx.lineWidth = style.strokeWidth;
      ctx.lineCap = style.lineCap;
      ctx.lineJoin = style.lineJoin;
      if (style.fill !== "none" && style.fill !== "transparent") {
        ctx.globalAlpha = baseAlpha * nodeAlpha * style.fillOpacity;
        ctx.fillStyle = style.fill;
        if (path) ctx.fill(path, style.fillRule);
        else ctx.fill(style.fillRule);
      }
      if (style.stroke !== "none" && style.stroke !== "transparent" && style.strokeWidth > 0) {
        ctx.globalAlpha = baseAlpha * nodeAlpha * style.strokeOpacity;
        ctx.strokeStyle = style.stroke;
        if (path) ctx.stroke(path);
        else ctx.stroke();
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
          paint(null);
        }
        break;
      }
      case "circle": {
        const r = num(props.r, 0);
        if (r > 0) {
          ctx.beginPath();
          ctx.arc(num(props.cx, 0), num(props.cy, 0), r, 0, Math.PI * 2);
          paint(null);
        }
        break;
      }
      case "ellipse": {
        const rx = num(props.rx, 0);
        const ry = num(props.ry, 0);
        if (rx > 0 && ry > 0) {
          ctx.beginPath();
          ctx.ellipse(num(props.cx, 0), num(props.cy, 0), rx, ry, 0, 0, Math.PI * 2);
          paint(null);
        }
        break;
      }
      case "line": {
        ctx.beginPath();
        ctx.moveTo(num(props.x1, 0), num(props.y1, 0));
        ctx.lineTo(num(props.x2, 0), num(props.y2, 0));
        const savedFill = style.fill;
        style.fill = "none";
        paint(null);
        style.fill = savedFill;
        break;
      }
      case "polyline":
      case "polygon": {
        const pts = pointsOf(props.points);
        if (pts.length >= 2) {
          ctx.beginPath();
          ctx.moveTo(pts[0][0], pts[0][1]);
          for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k][0], pts[k][1]);
          if (node.tag === "polygon") ctx.closePath();
          paint(null);
        }
        break;
      }
      case "path": {
        const d = props.d;
        if (d && d.trim()) paint(createPath(d));
        break;
      }
      case "text": {
        const content = (node.text + node.children.map((c) => c.text).join("")).replace(/\s+/g, " ").trim();
        if (content) {
          ctx.font = `${style.fontWeight} ${style.fontSize}px ${style.fontFamily}`;
          ctx.textAlign = style.textAnchor === "middle" ? "center" : style.textAnchor === "end" ? "right" : "left";
          const tx = num(props.x, 0) + num(props.dx, 0);
          const ty = num(props.y, 0) + num(props.dy, 0);
          if (style.fill !== "none") {
            ctx.globalAlpha = baseAlpha * nodeAlpha * style.fillOpacity;
            ctx.fillStyle = style.fill;
            ctx.fillText(content, tx, ty);
          }
          if (style.stroke !== "none" && style.strokeWidth > 0) {
            ctx.globalAlpha = baseAlpha * nodeAlpha * style.strokeOpacity;
            ctx.strokeStyle = style.stroke;
            ctx.lineWidth = style.strokeWidth;
            ctx.strokeText(content, tx, ty);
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
