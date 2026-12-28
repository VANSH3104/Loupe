/**
 * Bidirectional `timeline.tsx` JSX Serializer & Parser
 *
 * Converts between Loupe's `TimelineClip[]` / `Track[]` state and a declarative
 * JSX representation (`<timeline>`, `<track>`, `<clip>`, `<image>`, `<audio>`,
 * `<text>`, `<caption>`, `<code>`, `<shader>`, `<adjustment>`).
 */

import type { AspectRatio, TimelineClip } from "@/types/editor";
import { migrateSceneConfig } from "@/lib/scene/scene-migrations";

export interface TimelineTrackSummary {
  id: string;
  name: string;
  type: "video" | "audio" | "text" | "caption" | "effect";
  muted?: boolean;
  hidden?: boolean;
}

export interface TimelineTsxPayload {
  projectName?: string;
  aspectRatio: AspectRatio;
  revision?: number;
  tracks?: TimelineTrackSummary[];
  clips: TimelineClip[];
}

function escAttr(v: string): string {
  return v.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escTemplate(v: string): string {
  return v.replace(/\\/g, "\\\\").replace(/`/g, "\\`").replace(/\$\{/g, "\\${");
}

function unescAttr(v: string): string {
  return v.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}

function tagForClip(clip: TimelineClip): string {
  switch (clip.type) {
    case "image":
      return "image";
    case "audio":
      return "audio";
    case "text":
      return "text";
    case "caption":
      return "caption";
    case "code":
      return "code";
    case "shader":
      return "shader";
    case "effect":
      return "effect";
    case "stage":
      return "stage";
    case "adjustment":
      return "adjustment";
    case "scene":
      return "scene";
    default:
      return "clip";
  }
}

function clipTypeFromTag(tag: string): TimelineClip["type"] {
  switch (tag) {
    case "image":
      return "image";
    case "audio":
      return "audio";
    case "text":
      return "text";
    case "caption":
      return "caption";
    case "code":
      return "code";
    case "shader":
      return "shader";
    case "effect":
      return "effect";
    case "stage":
      return "stage";
    case "adjustment":
      return "adjustment";
    case "scene":
      return "scene";
    default:
      return "video";
  }
}

export function serializeTimelineToTsx(payload: TimelineTsxPayload): string {
  const tracksMap = new Map<string, TimelineTrackSummary>();
  for (const t of payload.tracks ?? []) {
    tracksMap.set(t.id, t);
  }
  for (const c of payload.clips) {
    if (!tracksMap.has(c.trackId)) {
      const inferred: TimelineTrackSummary["type"] =
        c.type === "audio"
          ? "audio"
          : c.type === "caption"
          ? "caption"
          : c.type === "text"
          ? "text"
          : c.type === "effect" || c.type === "code" || c.type === "shader" || c.type === "adjustment"
          ? "effect"
          : "video";
      tracksMap.set(c.trackId, { id: c.trackId, name: c.trackId, type: inferred });
    }
  }

  const totalDuration = payload.clips.reduce(
    (max, c) => Math.max(max, c.start + c.duration),
    0
  );
  const mediaSeen = new Map<string, TimelineClip>();
  for (const c of payload.clips) {
    if (c.type === "video" || c.type === "audio" || c.type === "image") {
      const key = c.filePath || c.url || c.id;
      if (!mediaSeen.has(key)) mediaSeen.set(key, c);
    }
  }

  const lines: string[] = [
    `// Loupe timeline for "${payload.projectName || "Untitled Project"}". Regenerated on every save; a saved edit applies to the project.`,
    `// Comments are not kept. Attribute values are literals.`,
    `// loupe:rev ${payload.revision ?? 1}`,
    `//`,
    `// ${payload.aspectRatio} · ${totalDuration.toFixed(1)}s · ${tracksMap.size} tracks · ${payload.clips.length} items`,
    `//`,
    `// media:`,
    ...(mediaSeen.size > 0
      ? Array.from(mediaSeen.values()).map(
          (m) =>
            `//   ${m.name.padEnd(32)} ${m.duration.toFixed(1)}s  ${m.type || "video"}  ${(m as any).proxyUrl ? "proxy ready" : "proxy none"}  ${m.id}`
        )
      : [`//   (none)`]),
    `//`,
    `// diagnostics: none`,
    ``,
  ];
  const revAttr = typeof payload.revision === "number" ? ` rev={${payload.revision}}` : "";
  lines.push(`export default (`);
  lines.push(`  <timeline aspect="${payload.aspectRatio}"${revAttr}>`);

  for (const track of tracksMap.values()) {
    const trackClips = payload.clips
      .filter((c) => c.trackId === track.id)
      .sort((a, b) => a.start - b.start);
    const mutedAttr = track.muted ? " muted" : "";
    const hiddenAttr = track.hidden ? " hidden" : "";
    lines.push(
      `  <track id="${escAttr(track.id)}" kind="${track.type}" name="${escAttr(track.name)}"${mutedAttr}${hiddenAttr}>`
    );

    for (const c of trackClips) {
      const tag = tagForClip(c);
      const attrs: string[] = [
        `id="${escAttr(c.id)}"`,
        `name="${escAttr(c.name)}"`,
        `start={${Number(c.start.toFixed(3))}}`,
        `duration={${Number(c.duration.toFixed(3))}}`,
      ];
      if (c.offset && c.offset > 0) attrs.push(`offset={${Number(c.offset.toFixed(3))}}`);
      if (c.speed && c.speed !== 1) attrs.push(`speed={${Number(c.speed.toFixed(3))}}`);
      if (c.volume !== undefined && c.volume !== 1) attrs.push(`volume={${Number(c.volume.toFixed(2))}}`);
      if (c.reverse) attrs.push(`reverse`);
      if (c.cornerRadius !== undefined && c.cornerRadius > 0) attrs.push(`cornerRadius={${c.cornerRadius}}`);
      if (c.muted) attrs.push(`muted`);
      if (c.disabled) attrs.push(`disabled`);
      if (c.url) attrs.push(`src="${escAttr(c.url)}"`);
      if (c.stagePresetId) attrs.push(`stagePresetId="${escAttr(c.stagePresetId)}"`);
      if (c.stagePresetName) attrs.push(`stagePresetName="${escAttr(c.stagePresetName)}"`);
      if (c.stageSlots?.length) attrs.push(`stageSlots={${JSON.stringify(c.stageSlots)}}`);
      if (c.textOverlay) {
        const t = c.textOverlay;
        if (t.text !== undefined) attrs.push(`text="${escAttr(t.text)}"`);
        if (t.fontFamily) attrs.push(`fontFamily="${escAttr(t.fontFamily)}"`);
        if (t.fontSize !== undefined) attrs.push(`fontSize={${t.fontSize}}`);
        if (t.fontWeight !== undefined) attrs.push(`fontWeight={${t.fontWeight}}`);
        if (t.italic) attrs.push(`italic`);
        if (t.color) attrs.push(`color="${escAttr(t.color)}"`);
        if (t.position) attrs.push(`position="${escAttr(t.position)}"`);
        if (t.textAlign) attrs.push(`textAlign="${escAttr(t.textAlign)}"`);
        if (t.letterSpacing !== undefined) attrs.push(`letterSpacing={${t.letterSpacing}}`);
        if (t.lineHeight !== undefined) attrs.push(`lineHeight={${t.lineHeight}}`);
        if (t.opacity !== undefined) attrs.push(`opacity={${t.opacity}}`);
        if (t.backgroundColor) attrs.push(`backgroundColor="${escAttr(t.backgroundColor)}"`);
        if (t.backgroundRadius !== undefined) attrs.push(`backgroundRadius={${t.backgroundRadius}}`);
        if (t.outlineColor) attrs.push(`outlineColor="${escAttr(t.outlineColor)}"`);
        if (t.outlineWidth !== undefined) attrs.push(`outlineWidth={${t.outlineWidth}}`);
        if (t.shadowColor) attrs.push(`shadowColor="${escAttr(t.shadowColor)}"`);
        if (t.shadowBlur !== undefined) attrs.push(`shadowBlur={${t.shadowBlur}}`);
        if (t.shadowOffsetX !== undefined) attrs.push(`shadowOffsetX={${t.shadowOffsetX}}`);
        if (t.shadowOffsetY !== undefined) attrs.push(`shadowOffsetY={${t.shadowOffsetY}}`);
        if (t.blendMode) attrs.push(`blendMode="${escAttr(t.blendMode)}"`);
        if (t.behindSubject) attrs.push(`behindSubject`);
        if (
          t.animationIn ||
          t.animationOut ||
          t.animationDuration !== undefined ||
          t.outDuration !== undefined ||
          t.animationEasing ||
          t.customEffectName
        ) {
          attrs.push(
            `animation={${JSON.stringify({
              ...(t.animationIn ? { in: t.animationIn } : {}),
              ...(t.animationOut ? { out: t.animationOut } : {}),
              ...(t.animationDuration !== undefined ? { duration: t.animationDuration } : {}),
              ...(t.outDuration !== undefined ? { outDuration: t.outDuration } : {}),
              ...(t.animationEasing ? { easing: t.animationEasing } : {}),
              ...(t.customEffectName ? { customEffectName: t.customEffectName } : {}),
            })}}`
          );
        }
      }
      if (c.transform) attrs.push(`transform={${JSON.stringify(c.transform)}}`);
      if (c.matte) attrs.push(`matte={${JSON.stringify(c.matte)}}`);
      if (c.motionTransition) attrs.push(`motionTransition={${JSON.stringify(c.motionTransition)}}`);
      if (typeof (c as any).motionPresetId === "string") {
        attrs.push(`motionPresetId="${escAttr((c as any).motionPresetId)}"`);
      }
      if ((c as any).motionOptions && typeof (c as any).motionOptions === "object") {
        attrs.push(`motionOptions={${JSON.stringify((c as any).motionOptions)}}`);
      }
      if (c.colorGrade) attrs.push(`colorGrade={${JSON.stringify(c.colorGrade)}}`);
      if (c.effectConfig) attrs.push(`effectConfig={${JSON.stringify(c.effectConfig)}}`);
      if (c.codeConfig?.composition) attrs.push(`composition="${escAttr(c.codeConfig.composition)}"`);
      if (c.codeConfig?.params) attrs.push(`params={${JSON.stringify(c.codeConfig.params)}}`);
      if (c.codeConfig?.code) attrs.push(`code={\`${escTemplate(c.codeConfig.code)}\`}`);
      if (c.shaderConfig?.composition) attrs.push(`composition="${escAttr(c.shaderConfig.composition)}"`);
      if (c.shaderConfig?.uniforms) attrs.push(`uniforms={${JSON.stringify(c.shaderConfig.uniforms)}}`);
      if (c.shaderConfig?.fragmentSource) {
        attrs.push(`fragmentSource={\`${escTemplate(c.shaderConfig.fragmentSource)}\`}`);
      }
      if (c.sceneConfig) {
        attrs.push(`sceneConfig={${JSON.stringify(c.sceneConfig)}}`);
      }
      lines.push(`    <${tag} ${attrs.join(" ")} />`);
    }

    lines.push(`  </track>`);
  }

  lines.push(`  </timeline>`);
  lines.push(`);`);
  return lines.join("\n") + "\n";
}

function tryParseJsObjectLiteral(expr: string): Record<string, unknown> | null {
  if (!expr.startsWith("{") || !expr.endsWith("}")) return null;
  try {
    const jsonLike = expr
      .replace(/([{,]\s*)([A-Za-z_$][A-Za-z0-9_$]*)\s*:/g, '$1"$2":')
      .replace(/'([^'\\]*(?:\\.[^'\\]*)*)'/g, '"$1"')
      .replace(/,\s*([}\]])/g, "$1");
    const parsed = JSON.parse(jsonLike);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function parseAttributes(raw: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  let i = 0;
  const n = raw.length;
  while (i < n) {
    while (i < n && /\s/.test(raw[i])) i++;
    if (i >= n) break;
    const nameStart = i;
    while (i < n && /[A-Za-z0-9_-]/.test(raw[i])) i++;
    const name = raw.slice(nameStart, i);
    if (!name) {
      i++;
      continue;
    }
    while (i < n && /\s/.test(raw[i])) i++;
    if (raw[i] !== "=") {
      out[name] = true;
      continue;
    }
    i++;
    while (i < n && /\s/.test(raw[i])) i++;
    if (raw[i] === '"') {
      i++;
      const start = i;
      while (i < n && raw[i] !== '"') i++;
      out[name] = unescAttr(raw.slice(start, i));
      i++;
    } else if (raw[i] === "{") {
      i++;
      if (raw[i] === "`") {
        i++;
        let buf = "";
        while (i < n) {
          if (raw[i] === "\\" && i + 1 < n) {
            const nxt = raw[i + 1];
            if (nxt === "`" || nxt === "\\" || nxt === "$") {
              buf += nxt;
              i += 2;
              continue;
            }
          }
          if (raw[i] === "`") {
            i++;
            break;
          }
          buf += raw[i++];
        }
        while (i < n && raw[i] !== "}") i++;
        i++;
        out[name] = buf;
      } else {
        let depth = 1;
        const start = i;
        let inQuote: string | null = null;
        while (i < n && depth > 0) {
          const ch = raw[i];
          if (inQuote) {
            if (ch === "\\" && i + 1 < n) {
              i += 2;
              continue;
            }
            if (ch === inQuote) inQuote = null;
          } else {
            if (ch === '"' || ch === "'" || ch === "`") inQuote = ch;
            else if (ch === "{") depth++;
            else if (ch === "}") depth--;
          }
          i++;
        }
        const expr = raw.slice(start, i - 1).trim();
        const objVal = tryParseJsObjectLiteral(expr);
        const num = Number(expr);
        if (objVal) out[name] = objVal;
        else if (expr === "true") out[name] = true;
        else if (expr === "false") out[name] = false;
        else if (Number.isFinite(num) && expr !== "") out[name] = num;
        else out[name] = expr;
      }
    }
  }
  return out;
}

const ALLOWED_ITEM_TAGS = new Set([
  "clip",
  "video",
  "image",
  "audio",
  "text",
  "caption",
  "code",
  "shader",
  "effect",
  "stage",
  "adjustment",
  "scene",
]);

function scanSelfClosingItemTags(body: string): Array<{ tag: string; rawAttrs: string }> {
  const results: Array<{ tag: string; rawAttrs: string }> = [];
  let i = 0;
  const n = body.length;
  while (i < n) {
    const openIdx = body.indexOf("<", i);
    if (openIdx < 0) break;
    let j = openIdx + 1;
    while (j < n && /[A-Za-z0-9_-]/.test(body[j])) j++;
    const tag = body.slice(openIdx + 1, j);
    if (!ALLOWED_ITEM_TAGS.has(tag) || (j < n && !/\s|\/|>/.test(body[j]))) {
      i = openIdx + 1;
      continue;
    }
    const attrStart = j;
    let braceDepth = 0;
    let inQuote: string | null = null;
    let foundClose = false;
    while (j < n) {
      const ch = body[j];
      if (inQuote) {
        if (ch === "\\" && j + 1 < n) {
          j += 2;
          continue;
        }
        if (ch === inQuote) inQuote = null;
      } else {
        if (ch === '"' || ch === "'" || ch === "`") {
          inQuote = ch;
        } else if (ch === "{") {
          braceDepth++;
        } else if (ch === "}") {
          if (braceDepth > 0) braceDepth--;
        } else if (braceDepth === 0 && ch === "/" && body[j + 1] === ">") {
          results.push({ tag, rawAttrs: body.slice(attrStart, j) });
          j += 2;
          foundClose = true;
          break;
        } else if (braceDepth === 0 && ch === ">") {
          j++;
          foundClose = true;
          break;
        }
      }
      j++;
    }
    i = foundClose ? j : openIdx + 1;
  }
  return results;
}

export function parseTimelineTsx(
  source: string,
  existingClips: readonly TimelineClip[] = []
): TimelineTsxPayload {
  const existingById = new Map(existingClips.map((c) => [c.id, c]));
  const tlMatch = source.match(/<timeline\b([^>]*)>/);
  const tlAttrs = tlMatch ? parseAttributes(tlMatch[1]) : {};
  const aspectRaw = String(tlAttrs.aspect || "16:9");
  const aspectRatio: AspectRatio =
    aspectRaw === "9:16" || aspectRaw === "1:1" || aspectRaw === "21:9" ? aspectRaw : "16:9";
  const revision = typeof tlAttrs.rev === "number" ? tlAttrs.rev : undefined;

  const tracks: TimelineTrackSummary[] = [];
  const clips: TimelineClip[] = [];

  const trackRegex = /<track\b([^>]*)>([\s\S]*?)<\/track>/g;
  let trackMatch: RegExpExecArray | null;
  while ((trackMatch = trackRegex.exec(source)) !== null) {
    const tAttrs = parseAttributes(trackMatch[1]);
    const trackId = String(tAttrs.id || `v${tracks.length + 1}`);
    const kindRaw = String(tAttrs.kind || "video");
    const kind: TimelineTrackSummary["type"] =
      kindRaw === "audio" || kindRaw === "text" || kindRaw === "caption" || kindRaw === "effect"
        ? kindRaw
        : "video";
    tracks.push({
      id: trackId,
      name: String(tAttrs.name || trackId),
      type: kind,
      muted: Boolean(tAttrs.muted),
      hidden: Boolean(tAttrs.hidden),
    });

    const body = trackMatch[2];
    for (const { tag, rawAttrs } of scanSelfClosingItemTags(body)) {
      const attrs = parseAttributes(rawAttrs);
      const id = String(attrs.id || `${tag}_${clips.length + 1}`);
      const prev = existingById.get(id);
      const clipType = clipTypeFromTag(tag);
      let resolvedTrackId = trackId;
      if (clipType === "audio") {
        if (!/^a\d+$/i.test(resolvedTrackId)) resolvedTrackId = "a1";
      } else if (clipType === "text") {
        if (kind === "audio" || /^a\d+$/i.test(resolvedTrackId)) resolvedTrackId = "text";
        else if (/^t1$/i.test(resolvedTrackId)) resolvedTrackId = "text";
        else if (/^t(\d+)$/i.test(resolvedTrackId)) resolvedTrackId = resolvedTrackId.replace(/^t/i, "text");
      } else if (clipType === "caption") {
        if (kind === "audio" || /^a\d+$/i.test(resolvedTrackId)) resolvedTrackId = "caption1";
      } else if (clipType === "effect" || clipType === "adjustment") {
        if (kind === "audio" || /^a\d+$/i.test(resolvedTrackId)) resolvedTrackId = "fx1";
      } else if (clipType === "scene") {
        if (kind === "audio" || /^a\d+$/i.test(resolvedTrackId)) resolvedTrackId = "scene";
      } else if (kind === "audio" || /^a\d+$/i.test(resolvedTrackId)) {
        resolvedTrackId = "v1";
      }
      const start = typeof attrs.start === "number" ? attrs.start : prev?.start ?? 0;
      const duration =
        typeof attrs.duration === "number"
          ? Math.max(0.05, attrs.duration)
          : typeof attrs.end === "number"
          ? Math.max(0.05, attrs.end - start)
          : prev?.duration ?? 3;

      const nextClip: TimelineClip = {
        ...(prev ?? {
          id,
          name: String(attrs.name || id),
          start,
          duration,
          trackId: resolvedTrackId,
          color:
            clipType === "caption"
              ? "bg-orange-500/85 border-orange-300/60"
              : clipType === "text"
              ? "bg-[#2b1a0c] border-orange-500/45"
              : clipType === "code" || clipType === "shader"
              ? "bg-[#1a1638] border-cyan-400/60"
              : "bg-[#12141f] border-white/10",
          type: clipType,
        }),
        id,
        name: String(attrs.name || prev?.name || id),
        start,
        duration,
        trackId: resolvedTrackId,
        type: clipType,
      };

      if (typeof attrs.offset === "number") nextClip.offset = attrs.offset;
      else if (typeof attrs.in === "number") nextClip.offset = attrs.in;
      if (typeof attrs.speed === "number") nextClip.speed = attrs.speed;
      if (typeof attrs.volume === "number") nextClip.volume = attrs.volume;
      if (typeof attrs.reverse === "boolean") nextClip.reverse = attrs.reverse;
      if (typeof attrs.cornerRadius === "number") nextClip.cornerRadius = attrs.cornerRadius;
      if (typeof attrs.muted === "boolean") nextClip.muted = attrs.muted;
      if (typeof attrs.disabled === "boolean") nextClip.disabled = attrs.disabled;
      if (typeof attrs.src === "string") {
        nextClip.url = attrs.src;
        if (
          !/^(blob:|data:|https?:|asset:|tauri:|\/__loupe_fs\/|\/@fs\/)/i.test(attrs.src) &&
          !attrs.src.startsWith("/")
        ) {
          nextClip.filePath = attrs.src;
        }
      }
      if (typeof attrs.stagePresetId === "string") nextClip.stagePresetId = attrs.stagePresetId;
      if (typeof attrs.stagePresetName === "string") nextClip.stagePresetName = attrs.stagePresetName;
      if (Array.isArray(attrs.stageSlots)) nextClip.stageSlots = attrs.stageSlots as any;
      if (attrs.matte && typeof attrs.matte === "object") nextClip.matte = attrs.matte as any;

      const styleObj =
        attrs.style && typeof attrs.style === "object" ? (attrs.style as Record<string, unknown>) : null;
      const posObj =
        attrs.position && typeof attrs.position === "object"
          ? (attrs.position as Record<string, unknown>)
          : null;
      const animObj =
        attrs.animation && typeof attrs.animation === "object"
          ? (attrs.animation as Record<string, unknown>)
          : null;
      const transformObj =
        attrs.transform && typeof attrs.transform === "object"
          ? (attrs.transform as Record<string, unknown>)
          : null;

      if (transformObj) {
        const rawScale = transformObj.scale;
        const scaleObj =
          rawScale && typeof rawScale === "object"
            ? {
                x: typeof (rawScale as any).x === "number" ? (rawScale as any).x : 1,
                y: typeof (rawScale as any).y === "number" ? (rawScale as any).y : 1,
              }
            : {
                x: typeof rawScale === "number" ? rawScale : prev?.transform?.scale?.x ?? 1,
                y: typeof rawScale === "number" ? rawScale : prev?.transform?.scale?.y ?? 1,
              };
        const rawPos = transformObj.position as Record<string, unknown> | undefined;
        nextClip.transform = {
          ...(prev?.transform ?? {
            scale: scaleObj,
            position: { x: 0, y: 0 },
            rotation: 0,
            opacity: 1,
            anchor: { x: 0.5, y: 0.5 },
            blendMode: "normal",
            mirror: { horizontal: false, vertical: false },
          }),
          scale: scaleObj,
          position: {
            x: typeof rawPos?.x === "number" ? rawPos.x : typeof transformObj.x === "number" ? transformObj.x : prev?.transform?.position?.x ?? 0,
            y: typeof rawPos?.y === "number" ? rawPos.y : typeof transformObj.y === "number" ? transformObj.y : prev?.transform?.position?.y ?? 0,
          },
          rotation:
            typeof transformObj.rotation === "number"
              ? transformObj.rotation
              : prev?.transform?.rotation ?? 0,
          opacity:
            typeof transformObj.opacity === "number"
              ? transformObj.opacity
              : prev?.transform?.opacity ?? 1,
          ...(transformObj.anchor && typeof transformObj.anchor === "object"
            ? { anchor: transformObj.anchor as any }
            : {}),
          ...(transformObj.mirror && typeof transformObj.mirror === "object"
            ? { mirror: transformObj.mirror as any }
            : {}),
          ...(transformObj.crop && typeof transformObj.crop === "object"
            ? { crop: transformObj.crop as any }
            : {}),
          ...(Array.isArray(transformObj.keyframes) ? { keyframes: transformObj.keyframes as any } : {}),
          ...(typeof transformObj.blendMode === "string" ? { blendMode: transformObj.blendMode as any } : {}),
        };
      }

      if (attrs.motionTransition && typeof attrs.motionTransition === "object") {
        nextClip.motionTransition = attrs.motionTransition as any;
      }
      if (typeof attrs.motionPresetId === "string") {
        (nextClip as any).motionPresetId = attrs.motionPresetId;
      }
      if (attrs.motionOptions && typeof attrs.motionOptions === "object") {
        (nextClip as any).motionOptions = attrs.motionOptions;
      }
      if (attrs.colorGrade && typeof attrs.colorGrade === "object") {
        nextClip.colorGrade = attrs.colorGrade as any;
      }
      if (attrs.effectConfig && typeof attrs.effectConfig === "object") {
        nextClip.effectConfig = attrs.effectConfig as any;
      }

      if (
        typeof attrs.text === "string" ||
        typeof attrs.textContent === "string" ||
        clipType === "text" ||
        clipType === "caption"
      ) {
        const inferredPos =
          typeof attrs.position === "string"
            ? attrs.position
            : typeof posObj?.y === "number"
            ? posObj.y >= 70
              ? "bottom"
              : posObj.y <= 30
              ? "top"
              : "center"
            : undefined;
        const textAnimObj =
          attrs.textAnimation && typeof attrs.textAnimation === "object"
            ? (attrs.textAnimation as Record<string, unknown>)
            : null;
        const rawWeight = attrs.fontWeight ?? styleObj?.fontWeight;
        const parsedWeight =
          typeof rawWeight === "number"
            ? rawWeight
            : typeof rawWeight === "string" && /^\d+$/.test(rawWeight)
            ? Number(rawWeight)
            : undefined;
        const rawText =
          typeof attrs.text === "string"
            ? attrs.text
            : typeof attrs.textContent === "string"
            ? attrs.textContent
            : undefined;
        const numOrUndef = (v: unknown) => (typeof v === "number" ? v : undefined);
        const strOrUndef = (v: unknown) => (typeof v === "string" ? v : undefined);

        const fontFamily = strOrUndef(attrs.fontFamily ?? styleObj?.fontFamily);
        const fontSize = numOrUndef(attrs.fontSize ?? styleObj?.fontSize);
        const color = strOrUndef(attrs.color ?? styleObj?.color);
        const textAlign = strOrUndef(attrs.textAlign ?? styleObj?.textAlign) as
          | "left"
          | "center"
          | "right"
          | undefined;
        const letterSpacing = numOrUndef(attrs.letterSpacing ?? styleObj?.letterSpacing);
        const lineHeight = numOrUndef(attrs.lineHeight ?? styleObj?.lineHeight);
        const opacity = numOrUndef(attrs.opacity ?? styleObj?.opacity);
        const backgroundColor = strOrUndef(attrs.backgroundColor ?? styleObj?.backgroundColor);
        const backgroundRadius = numOrUndef(attrs.backgroundRadius ?? styleObj?.borderRadius);
        const outlineColor = strOrUndef(attrs.outlineColor);
        const outlineWidth = numOrUndef(attrs.outlineWidth);
        const shadowColor = strOrUndef(attrs.shadowColor);
        const shadowBlur = numOrUndef(attrs.shadowBlur);
        const shadowOffsetX = numOrUndef(attrs.shadowOffsetX);
        const shadowOffsetY = numOrUndef(attrs.shadowOffsetY);
        const blendMode = strOrUndef(attrs.blendMode);
        const animIn = strOrUndef(animObj?.in ?? animObj?.type ?? textAnimObj?.preset);
        const animOut = strOrUndef(animObj?.out);
        const animDur = numOrUndef(animObj?.duration ?? textAnimObj?.duration);
        const outDur = numOrUndef(animObj?.outDuration);
        const animEasing = strOrUndef(animObj?.easing);
        const customEffectName = strOrUndef(animObj?.customEffectName);

        nextClip.textOverlay = {
          ...(prev?.textOverlay ?? { text: "" }),
          ...(rawText !== undefined ? { text: rawText } : {}),
          ...(fontFamily !== undefined ? { fontFamily } : {}),
          ...(fontSize !== undefined ? { fontSize } : {}),
          ...(parsedWeight !== undefined ? { fontWeight: parsedWeight } : {}),
          ...(typeof attrs.italic === "boolean" ? { italic: attrs.italic } : {}),
          ...(color !== undefined ? { color } : {}),
          ...(inferredPos ? { position: inferredPos } : {}),
          ...(textAlign !== undefined ? { textAlign } : {}),
          ...(letterSpacing !== undefined ? { letterSpacing } : {}),
          ...(lineHeight !== undefined ? { lineHeight } : {}),
          ...(opacity !== undefined ? { opacity } : {}),
          ...(backgroundColor !== undefined ? { backgroundColor } : {}),
          ...(backgroundRadius !== undefined ? { backgroundRadius } : {}),
          ...(outlineColor !== undefined ? { outlineColor } : {}),
          ...(outlineWidth !== undefined ? { outlineWidth } : {}),
          ...(shadowColor !== undefined ? { shadowColor } : {}),
          ...(shadowBlur !== undefined ? { shadowBlur } : {}),
          ...(shadowOffsetX !== undefined ? { shadowOffsetX } : {}),
          ...(shadowOffsetY !== undefined ? { shadowOffsetY } : {}),
          ...(blendMode !== undefined ? { blendMode } : {}),
          ...(typeof attrs.behindSubject === "boolean" ? { behindSubject: attrs.behindSubject } : {}),
          ...(animIn ? { animationIn: animIn as any } : {}),
          ...(animOut ? { animationOut: animOut as any } : {}),
          ...(animDur !== undefined ? { animationDuration: animDur } : {}),
          ...(outDur !== undefined ? { outDuration: outDur } : {}),
          ...(animEasing ? { animationEasing: animEasing } : {}),
          ...(customEffectName ? { customEffectName } : {}),
          ...(typeof attrs.captionPresetId === "string" ? { presetId: attrs.captionPresetId } : {}),
        };
      }

      if (clipType === "code") {
        nextClip.codeConfig = {
          ...(prev?.codeConfig ?? { code: "" }),
          ...(typeof attrs.code === "string" ? { code: attrs.code } : {}),
          ...(typeof attrs.composition === "string" ? { composition: attrs.composition } : {}),
          ...(attrs.params && typeof attrs.params === "object" ? { params: attrs.params as any } : {}),
        };
      }

      if (clipType === "shader") {
        nextClip.shaderConfig = {
          ...(prev?.shaderConfig ?? { fragmentSource: "" }),
          ...(typeof attrs.fragmentSource === "string" ? { fragmentSource: attrs.fragmentSource } : {}),
          ...(typeof attrs.composition === "string" ? { composition: attrs.composition } : {}),
          ...(attrs.uniforms && typeof attrs.uniforms === "object" ? { uniforms: attrs.uniforms as any } : {}),
        };
      }
      if (clipType === "scene") {
        const rawScene =
          attrs.sceneConfig && typeof attrs.sceneConfig === "object"
            ? (attrs.sceneConfig as Record<string, unknown>)
            : prev?.sceneConfig;
        if (rawScene) {
          nextClip.sceneConfig = migrateSceneConfig(rawScene);
        }
      }

      clips.push(nextClip);
    }
  }

  return { aspectRatio, revision, tracks, clips };
}
