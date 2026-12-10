/**
 * Dynamic, Extensible `.loupe` Project Bundle Generator
 *
 * Uses a schema & directory registry so new clip types, intrinsic JSX elements,
 * bundle directories, and AI tools automatically propagate into `timeline.d.ts`,
 * `AGENTS.md`, and disk persistence without hardcoding.
 */

import type { StudioProject } from "./project-store";
import { serializeTimelineToTsx } from "./timeline-jsx";
import {
  buildTemplateLibrarySnapshot,
  type TemplateCategory,
} from "./library/template-library";

export const LOUPE_BUNDLE_EXT = ".loupe";

export interface BundleElementSchema {
  tag: string;
  description?: string;
  props: Record<string, string>;
  hasChildren?: boolean;
}

export interface BundleDirectorySchema {
  path: string;
  purpose: string;
}

export interface IBundleSchemaRegistry {
  registerDirectory(entry: BundleDirectorySchema): void;
  registerElement(schema: BundleElementSchema): void;
  getDirectories(): BundleDirectorySchema[];
  getElements(): BundleElementSchema[];
}

export class LoupeBundleSchemaRegistry implements IBundleSchemaRegistry {
  private readonly directories = new Map<string, BundleDirectorySchema>();
  private readonly elements = new Map<string, BundleElementSchema>();

  registerDirectory(entry: BundleDirectorySchema): void {
    this.directories.set(entry.path, entry);
  }

  registerElement(schema: BundleElementSchema): void {
    this.elements.set(schema.tag, schema);
  }

  getDirectories(): BundleDirectorySchema[] {
    return Array.from(this.directories.values());
  }

  getElements(): BundleElementSchema[] {
    return Array.from(this.elements.values());
  }
}

const defaultSchemaRegistry = new LoupeBundleSchemaRegistry();

export function registerBundleDirectory(entry: BundleDirectorySchema): void {
  defaultSchemaRegistry.registerDirectory(entry);
}

export function registerTimelineElement(schema: BundleElementSchema): void {
  defaultSchemaRegistry.registerElement(schema);
}

export function getBundleDirectories(): BundleDirectorySchema[] {
  return defaultSchemaRegistry.getDirectories();
}

export function getTimelineElementSchemas(): BundleElementSchema[] {
  return defaultSchemaRegistry.getElements();
}

// Default extensible registrations (can be augmented at runtime by plugins/modules)
const DEFAULT_DIRECTORIES: BundleDirectorySchema[] = [
  { path: "media", purpose: "Source media assets owned by or linked to the bundle (read-only)." },
  { path: "proxies", purpose: "Hardware-accelerated proxy media files." },
  { path: "look", purpose: "Extracted preview frames (frame-*.png) for visual inspection." },
  { path: "cache/audio", purpose: "Decoded audio caches." },
  { path: "cache/cards", purpose: "Rendered card and overlay caches." },
  { path: "cache/mattes", purpose: "Subject segmentation and mask mattes." },
  { path: "cache/meta", purpose: "Media probe metadata caches." },
  { path: "cache/peaks", purpose: "Audio peak caches." },
  { path: "cache/thumbnails", purpose: "Generated frame thumbnails." },
  { path: "cache/waveforms", purpose: "Generated audio waveform peaks." },
  { path: "cache/transcripts", purpose: "Speech transcripts and cue JSON." },
  { path: "cache/attachments", purpose: "User-dropped or pasted images for CLI agent context." },
  { path: ".context", purpose: "Chat-attached frames and reference images." },
  { path: ".scratch", purpose: "Temporary working files and intermediate scripts." },
  { path: ".revs", purpose: "Rolling timeline snapshots." },
];

const DEFAULT_ELEMENTS: BundleElementSchema[] = [
  {
    tag: "timeline",
    hasChildren: true,
    props: {
      "aspect?": "Aspect",
      "rev?": "number",
      "children?": "any",
    },
  },
  {
    tag: "track",
    hasChildren: true,
    props: {
      id: "string",
      kind: '"video" | "audio" | "text" | "caption" | "effect"',
      "name?": "string",
      "muted?": "boolean",
      "hidden?": "boolean",
      "children?": "any",
    },
  },
  {
    tag: "clip",
    props: {
      id: "string",
      "name?": "string",
      start: "number",
      duration: "number",
      "offset?": "number",
      "speed?": "number",
      "volume?": "number",
      "reverse?": "boolean",
      "cornerRadius?": "number",
      "muted?": "boolean",
      "disabled?": "boolean",
      "src?": "string",
      "transform?": "Transform",
      "motionTransition?": "MotionTransition",
      "colorGrade?": "ColorGrade",
      "effectConfig?": "EffectConfig",
      "subjectMask?": "SubjectMask",
    },
  },
  {
    tag: "image",
    props: {
      id: "string",
      "name?": "string",
      start: "number",
      duration: "number",
      "src?": "string",
      "cornerRadius?": "number",
      "disabled?": "boolean",
      "transform?": "Transform",
      "motionTransition?": "MotionTransition",
      "colorGrade?": "ColorGrade",
      "subjectMask?": "SubjectMask",
    },
  },
  {
    tag: "audio",
    props: {
      id: "string",
      "name?": "string",
      start: "number",
      duration: "number",
      "offset?": "number",
      "speed?": "number",
      "volume?": "number",
      "reverse?": "boolean",
      "cornerRadius?": "number",
      "muted?": "boolean",
      "disabled?": "boolean",
      "src?": "string",
    },
  },
  {
    tag: "text",
    props: {
      id: "string",
      "name?": "string",
      start: "number",
      duration: "number",
      text: "string",
      "fontFamily?": "string",
      "fontSize?": "number",
      "fontWeight?": "number | string",
      "italic?": "boolean",
      "color?": "string",
      "position?": "string",
      "textAlign?": '"left" | "center" | "right"',
      "letterSpacing?": "number",
      "lineHeight?": "number",
      "opacity?": "number",
      "backgroundColor?": "string",
      "backgroundRadius?": "number",
      "outlineColor?": "string",
      "outlineWidth?": "number",
      "shadowColor?": "string",
      "shadowBlur?": "number",
      "shadowOffsetX?": "number",
      "shadowOffsetY?": "number",
      "blendMode?": "string",
      "behindSubject?": "boolean",
      "animation?": "Record<string, unknown>",
      "transform?": "Record<string, unknown>",
      "motionTransition?": "Record<string, unknown>",
    },
  },
  {
    tag: "caption",
    props: {
      id: "string",
      "name?": "string",
      start: "number",
      duration: "number",
      text: "string",
      "fontFamily?": "string",
      "fontSize?": "number",
      "fontWeight?": "number | string",
      "italic?": "boolean",
      "color?": "string",
      "position?": "string",
      "textAlign?": '"left" | "center" | "right"',
      "letterSpacing?": "number",
      "lineHeight?": "number",
      "opacity?": "number",
      "backgroundColor?": "string",
      "backgroundRadius?": "number",
      "outlineColor?": "string",
      "outlineWidth?": "number",
      "shadowColor?": "string",
      "shadowBlur?": "number",
      "shadowOffsetX?": "number",
      "shadowOffsetY?": "number",
      "blendMode?": "string",
      "behindSubject?": "boolean",
      "animation?": "Record<string, unknown>",
      "transform?": "Record<string, unknown>",
    },
  },
  {
    tag: "code",
    props: {
      id: "string",
      "name?": "string",
      start: "number",
      duration: "number",
      "composition?": "string",
      "params?": "Record<string, unknown>",
      code: "string",
    },
  },
  {
    tag: "shader",
    props: {
      id: "string",
      "name?": "string",
      start: "number",
      duration: "number",
      "composition?": "string",
      "uniforms?": "Record<string, unknown>",
      fragmentSource: "string",
    },
  },
  {
    tag: "effect",
    props: {
      id: "string",
      "name?": "string",
      start: "number",
      duration: "number",
      "effectConfig?": "Record<string, unknown>",
    },
  },
  {
    tag: "stage",
    props: {
      id: "string",
      "name?": "string",
      start: "number",
      duration: "number",
      "stagePresetId?": "StagePresetId",
      "stagePresetName?": "string",
      "stageSlots?": "StageSlot[]",
      "transform?": "Transform",
      "motionTransition?": "MotionTransition",
    },
  },
  {
    tag: "adjustment",
    props: {
      id: "string",
      "name?": "string",
      start: "number",
      duration: "number",
      "colorGrade?": "Record<string, unknown>",
      "effectConfig?": "Record<string, unknown>",
    },
  },
];

for (const d of DEFAULT_DIRECTORIES) registerBundleDirectory(d);
for (const e of DEFAULT_ELEMENTS) registerTimelineElement(e);

const LOUPE_AMBIENT_TYPES = `// Ambient types for timeline.tsx. Written by Loupe; edits are overwritten on save.

type Seconds = number;
type Aspect = "16:9" | "9:16" | "1:1" | "21:9";
type TrackKind = "video" | "audio" | "text" | "caption" | "effect";
type BlendMode = "normal" | "multiply" | "screen" | "overlay" | "darken" | "lighten";

interface KeyframePoint {
  time: Seconds;
  value: number;
  easing?: "linear" | "ease-in" | "ease-out" | "ease-in-out" | "spring";
}

interface Transform {
  scale: { x: number; y: number };
  position: { x: number; y: number };
  rotation: number;
  opacity: number;
  anchor?: { x: number; y: number };
  blendMode?: BlendMode;
  mirror?: { horizontal: boolean; vertical: boolean };
  crop?: { top: number; right: number; bottom: number; left: number };
  keyframes?: {
    positionX?: KeyframePoint[];
    positionY?: KeyframePoint[];
    scale?: KeyframePoint[];
    rotation?: KeyframePoint[];
    opacity?: KeyframePoint[];
  };
}

interface MotionTransition {
  presetId?: MotionPresetId;
  name?: string;
  shortLabel?: string;
  in?: MotionPresetId;
  out?: MotionPresetId;
  duration: Seconds;
  outDuration?: Seconds;
  easing?: string;
  direction?: "up" | "down" | "left" | "right";
}

interface ColorGrade {
  presetName?: string;
  temperature?: number;
  tint?: number;
  exposure?: number;
  contrast?: number;
  saturation?: number;
  vignette?: number;
  filmGrain?: number;
  lutName?: ColorLutPresetId;
  lutIntensity?: number;
  filterCss?: string;
}

interface EffectConfig {
  effectId: EffectPresetId;
  name: string;
  amount: number;
  fadeIn: Seconds;
  fadeOut: Seconds;
  applyTo: "all" | "subject" | "background";
  params: Record<string, number | boolean>;
  animateInOut?: boolean;
  entryDuration?: Seconds;
  exitDuration?: Seconds;
  code?: string;
}

interface TextAnimation {
  in?: TextAnimationPresetId;
  out?: TextAnimationPresetId;
  duration?: Seconds;
  outDuration?: Seconds;
  easing?: string;
  customEffectName?: string;
}

interface StageSlot {
  slotIndex: number;
  trackId?: string;
  clipId?: string;
  fit?: "cover" | "contain" | "fill";
}

interface SubjectMask {
  enabled: boolean;
  mattePath?: string;
}
`;

function formatUnionType(ids: readonly string[]): string {
  const unique = Array.from(new Set(ids)).slice(0, 120);
  if (unique.length === 0) return "string";
  return `${unique.map((id) => JSON.stringify(id)).join(" | ")} | (string & {})`;
}

function buildPresetIdTypeBlock(): string {
  const snap = buildTemplateLibrarySnapshot();
  const idsFor = (cat: TemplateCategory) =>
    snap.categoryManifests[cat]?.entries.map((e) => e.id) ?? [];

  return [
    `type EffectPresetId = ${formatUnionType(idsFor("effects"))};`,
    `type MotionPresetId = ${formatUnionType(idsFor("motion"))};`,
    `type CaptionPresetId = ${formatUnionType(idsFor("captions"))};`,
    `type TextAnimationPresetId = ${formatUnionType(idsFor("text-animations"))};`,
    `type ColorLutPresetId = ${formatUnionType(idsFor("color-luts"))};`,
    `type StagePresetId = ${formatUnionType(idsFor("stages"))};`,
  ].join("\n");
}

export function generateTimelineDts(
  schemas: readonly BundleElementSchema[] = getTimelineElementSchemas()
): string {
  const ifaceName = (tag: string) =>
    `${tag.charAt(0).toUpperCase()}${tag.slice(1)}Props`;
  const interfaces = schemas.map((el) => {
    const propLines = Object.entries(el.props)
      .map(([k, typeStr]) => `  ${k}: ${typeStr};`)
      .join("\n");
    return `interface ${ifaceName(el.tag)} {\n${propLines}\n}`;
  });
  const intrinsicEntries = schemas
    .map((el) => `    ${el.tag}: ${ifaceName(el.tag)};`)
    .join("\n");
  return [
    LOUPE_AMBIENT_TYPES.trimEnd(),
    "",
    buildPresetIdTypeBlock(),
    "",
    interfaces.join("\n\n"),
    "",
    "declare namespace JSX {",
    "  type Element = unknown;",
    "  interface IntrinsicElements {",
    intrinsicEntries,
    "  }",
    "}",
    "",
  ].join("\n");
}

export function generateAgentsMd(options: {
  project?: StudioProject;
  templatesDir?: string;
  directories?: readonly BundleDirectorySchema[];
  elements?: readonly BundleElementSchema[];
  toolNames?: readonly string[];
} = {}): string {
  const dirs = options.directories ?? getBundleDirectories();
  const elems = options.elements ?? getTimelineElementSchemas();
  const dirLines = dirs.map((d) => `- \`${d.path}/\`: ${d.purpose}`).join("\n");
  const tagList = elems.map((e) => `\`<${e.tag}>\``).join(", ");
  const templatesPath = options.templatesDir || "<LoupeAppData>/Templates";
  const proj = options.project;
  const projectHeader = proj
    ? `Project: **${proj.name}** (\`${proj.id}\`) · Aspect: \`${proj.aspectRatio}\` · Revision: \`${proj.revision ?? 1}\` · Clips: \`${proj.clips?.length ?? 0}\``
    : "Active Loupe Video Project Bundle";

  const defaultMcpTools = [
    "transcribe",
    "inspect_frame",
    "get_playback_state",
    "playback_control",
    "verify_timeline",
    "inspect_bundle",
    "source_print",
    "source_apply",
  ];
  const toolList = options.toolNames?.length ? options.toolNames : defaultMcpTools;
  const toolsLine = `\n## Available MCP Tools\n${toolList.map((t) => `- \`${t}\``).join("\n")}\n`;

  return [
    "# AGENTS.md — Loupe Project Operating Guide",
    "",
    projectHeader,
    "",
    "## 1. Orientation (Read Before Editing)",
    "1. Read `timeline.tsx` and `timeline.d.ts` first. Every JSX tag and prop you write in `timeline.tsx` MUST match `timeline.d.ts`.",
    "2. Check `cache/manifest.json` (if present) for existing `transcript`, `thumbnail`, `waveform`, and `matte` caches before running heavy operations.",
    `3. Check \`${templatesPath}/manifest.json\` before creating any new visual effect, motion, caption style, text animation, LUT, or stage layout.`,
    "",
    "## 2. Project Boundaries",
    `- **Allowed write scope:** This active \`.loupe/\` bundle (primarily \`timeline.tsx\`, \`.scratch/\`, and \`cache/attachments/\`) and **custom** templates inside \`${templatesPath}/<category>/custom/\` (only with user confirmation).`,
    "- **Read-only / managed by Loupe (DO NOT hand-edit):** `media/`, `.revs/`, `project.json`, and `timeline.d.ts`.",
    "- **Strict isolation:** Never modify unrelated applications, repositories, or files outside `.loupe/` and the Templates Library (unless the user explicitly names an export destination).",
    "",
    "## 3. Template-First Workflow (STRICTLY ENFORCED)",
    `- **Discover first:** Inspect \`${templatesPath}/manifest.json\` and the category manifest (\`effects/manifest.json\`, \`motion/manifest.json\`, \`captions/manifest.json\`, \`text-animations/manifest.json\`, \`color-luts/manifest.json\`, \`stages/manifest.json\`).`,
    "- **ONLY use internal Loupe templates:** Reference ONLY preset IDs that already exist in the Templates Library (`effectConfig={{ effectId: \"...\" }}`, `motionTransition={{ in: \"...\" }}`, `colorGrade={{ lutName: \"...\" }}`, `stagePresetId=\"...\"`).",
    "- **STRICTLY PROHIBITED without user approval:** NEVER invent custom inline `<code>`, `<shader>`, `effectConfig.code`, or unregistered preset IDs in `timeline.tsx` on your own.",
    "- **Protect built-ins:** NEVER modify, overwrite, or delete any entry with `\"source\": \"builtin\"`.",
    "- **Ask before creating:** If no existing internal template fits, STOP and ask the user first before creating any custom template or custom effect/motion code.",
    "",
    "## 4. Timeline Safety & Live Sync",
    "- **Two-way sync:** Loupe watches `timeline.tsx` and syncs valid edits live into the editor and video canvas. Loupe regenerates `timeline.tsx` on save, so JSX comments are not preserved.",
    "- **Preserve untouched content:** Keep all unrelated `<track>`, `<clip>`, `<audio>`, `<text>`, `<caption>`, and `<effect>` nodes and their `id`, `src`, `start`, `duration`, and `offset` attributes intact.",
    "- **Targeted context:** When the user sends a selection/range from the timeline or drops an image into `cache/attachments/`, scope edits strictly to those clip IDs, tracks, and timestamps unless asked otherwise.",
    "- **Small steps:** Make minimal, valid JSX edits and verify immediately.",
    "",
    "## 5. Runtime Interaction (MCP Server)",
    "Loupe's MCP server (`ws://127.0.0.1:9876`) is pre-configured for this bundle (`.mcp.json`, `.agents/mcp_config.json`, `opencode.json`). Use MCP tools for all runtime actions:",
    "- **Speech & Captions:** Call `transcribe` to get word-level timestamps before authoring `<caption>` or `<text>` nodes.",
    "- **Visual Inspection:** After visual edits (effects, text, captions, framing, color), call `inspect_frame` at affected timestamps and verify safe margins, legibility, and compositing.",
    "- **Validation:** Always run `verify_timeline` after editing `timeline.tsx` to catch overlaps, gaps, missing media, or export incompatibilities.",
    "- **Playback:** Use `get_playback_state` and `playback_control` (`play`, `pause`, `seek`) when previewing.",
    "- **Honest reporting:** If any MCP tool or validation fails, report the exact error and stop—never claim an edit succeeded without verification.",
    "",
    "## 6. Bundle Layout",
    dirLines,
    "",
    "## 7. Supported Timeline JSX Elements",
    tagList,
    toolsLine,
  ]
    .filter(Boolean)
    .join("\n");
}

export interface LoupeBundlePayload {
  directories: string[];
  files: Record<string, string>;
}

export function buildLoupeBundle(
  project: StudioProject,
  options: {
    revision?: number;
    templatesDir?: string;
    toolNames?: readonly string[];
    extraFiles?: Record<string, string>;
  } = {}
): LoupeBundlePayload {
  const directories = getBundleDirectories().map((d) => d.path);
  const timelineTsx = serializeTimelineToTsx({
    projectName: project.name,
    aspectRatio: project.aspectRatio,
    revision: options.revision,
    clips: project.clips,
  });
  const timelineDts = generateTimelineDts();
  const agentsMd = generateAgentsMd({
    project,
    templatesDir: options.templatesDir,
    toolNames: options.toolNames,
  });
  const projectJson = JSON.stringify(
    {
      format: "loupe-project",
      version: 1,
      ...project,
    },
    null,
    2
  );

  return {
    directories,
    files: {
      "project.json": projectJson,
      "timeline.tsx": timelineTsx,
      "timeline.d.ts": timelineDts,
      "AGENTS.md": agentsMd,
      ...(options.extraFiles ?? {}),
    },
  };
}
