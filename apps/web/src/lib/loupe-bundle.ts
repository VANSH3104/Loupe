/**
 * Dynamic, Extensible `.loupe` Project Bundle Generator
 *
 * Uses a schema & directory registry so new clip types, intrinsic JSX elements,
 * bundle directories, and AI tools automatically propagate into `timeline.d.ts`,
 * `AGENTS.md`, and disk persistence without hardcoding.
 */

import type { StudioProject } from "./project-store";
import { serializeTimelineToTsx } from "./timeline-jsx";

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
  { path: "agent/chats", purpose: "Persisted AI chat sessions and run context." },
  { path: "cache/audio", purpose: "Decoded audio caches." },
  { path: "cache/cards", purpose: "Rendered card and overlay caches." },
  { path: "cache/mattes", purpose: "Subject segmentation and mask mattes." },
  { path: "cache/meta", purpose: "Media probe metadata caches." },
  { path: "cache/peaks", purpose: "Audio peak caches." },
  { path: "cache/thumbnails", purpose: "Generated frame thumbnails." },
  { path: "cache/waveforms", purpose: "Generated audio waveform peaks." },
  { path: "cache/transcripts", purpose: "Speech transcripts and cue JSON." },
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
      "stagePresetId?": "string",
      "stagePresetName?": "string",
      "stageSlots?": "Array<Record<string, unknown>>",
      "transform?": "Record<string, unknown>",
      "motionTransition?": "Record<string, unknown>",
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
  in?: string;
  out?: string;
  duration?: Seconds;
  outDuration?: Seconds;
  easing?: string;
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
  lutName?: string;
  lutIntensity?: number;
  filterCss?: string;
}

interface EffectConfig {
  effectId: string;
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
  in?: string;
  out?: string;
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
  directories?: readonly BundleDirectorySchema[];
  elements?: readonly BundleElementSchema[];
  toolNames?: readonly string[];
} = {}): string {
  const dirs = options.directories ?? getBundleDirectories();
  const elems = options.elements ?? getTimelineElementSchemas();
  const dirLines = dirs.map((d) => `- \`${d.path}/\`: ${d.purpose}`).join("\n");
  const tagList = elems.map((e) => `\`<${e.tag}>\``).join(", ");
  const toolsLine = options.toolNames?.length
    ? `\n## Tools\n${options.toolNames.map((t) => `- \`${t}\``).join("\n")}\n`
    : "";

  return [
    "# This is a Loupe project",
    "",
    "- This `.loupe` folder is the single source of truth for the project (timeline, media, proxies, caches, look frames, and chats).",
    "- Start by reading `cache/manifest.json` (if present), `project.json`, `timeline.tsx`, and `timeline.d.ts`. Never invent properties not declared in `timeline.d.ts`.",
    "- Reuse before you create: always check existing presets/templates (`Titles`, `Motion`, `Color`, `look/`) first; only write custom code when no preset or parameterized preset fits.",
    "- `timeline.tsx` is the timeline. Edit it and apply with `source_apply`; Loupe updates the project live and regenerates `timeline.tsx` after every save, so comments are not kept.",
    "- `project.json` is the canonical document. Do not edit it by hand.",
    "- `cache/manifest.json` tracks ingest/cache jobs (`meta`, `thumbnail`, `proxy`, `audio`, `waveform`, `transcript`, `matte`). Reuse existing cache entries; never overwrite `media/` or `.revs/` directly.",
    "- Media files live in `media/` (or linked paths) and are listed in `inspect_bundle` / `timeline.tsx`; add more through the editor or by referencing a valid `src`.",
    "- Big edits: work in small steps with `source_apply` or timeline tools, and check the returned diff after each edit.",
    "- See what you did: `verify_timeline` lints the timeline, `inspect_preview` / `inspect_frame` renders frames into `look/`, `analyze_audio` and `get_transcript` inspect sound and speech, `undo` steps back.",
    "- Keep replies short and outcome-focused (1-3 sentences); never dump raw source code or JSON in chat unless explicitly asked.",
    "- Export writes the finished video file. Run it when the user asks for the file, not to check an edit; `inspect_preview` and `verify_timeline` do that in seconds.",
    "- `.context/` holds files the user handed you in chat that had no path of their own, such as a pasted picture.",
    "- Stay inside this project. You may read anything, but create or change files only in this `.loupe` bundle. Media the user added or gave you is read-only wherever it sits: never modify, move or delete it, and make edited copies in `.scratch/`. Put scripts and other working files in `.scratch/` too, and run them from there.",
    "- Do not edit other folders, repositories or apps, even when a request seems to ask for it; say it is outside this video project instead. The one exception is a new file the user asks for in a place they name, such as an export to their Desktop.",
    "- When you need an answer from the user before going on, ask and wait for it; do not carry on as if they had answered.",
    "- `inspect_bundle`, `source_print`, `source_apply`, and Loupe MCP tools expose the same project state.",
    "",
    "## Layout",
    dirLines,
    "",
    "## Elements",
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
