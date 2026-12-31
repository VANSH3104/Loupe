/**
 * Dynamic, Extensible `.loupe` Project Bundle Generator
 *
 * Uses a schema & directory registry so new clip types, intrinsic JSX elements,
 * bundle directories, and AI tools automatically propagate into `timeline.d.ts`,
 * `AGENTS.md`, and disk persistence without hardcoding.
 */

import type { StudioProject } from "./project-store";
import { serializeTimelineToTsx } from "./timeline-jsx";
import { getAgentMode } from "./ai/playground-store";
import {
  buildTemplateLibrarySnapshot,
  type TemplateCategory,
} from "./library/template-library";
import { skillPackRegistry } from "./skills/skill-pack-registry";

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
  { path: "cache/masks", purpose: "Native Tauri 10 FPS binary alpha masks (<hash>-<subject>/<ms>.png)." },
  { path: "cache/mattes", purpose: "Subject segmentation and brush-edited matte PNGs per frame (frame-XXXXXX.png)." },
  { path: "cache/meta", purpose: "Media probe metadata caches." },
  { path: "cache/peaks", purpose: "Audio peak caches." },
  { path: "cache/thumbnails", purpose: "Generated frame thumbnails." },
  { path: "cache/waveforms", purpose: "Generated audio waveform peaks." },
  { path: "cache/transcripts", purpose: "Speech transcripts and cue JSON." },
  { path: "cache/attachments", purpose: "User-dropped or pasted images for CLI agent context." },
  { path: "library", purpose: "Editable modular presets (video-effects, text-effects, text-motions, camera-motions, scene-templates, captions, luts, packs)." },
  { path: "agent/chats", purpose: "Persisted AI chat sessions." },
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
      "motionPresetId?": "MotionPresetId | string",
      "motionOptions?": "Record<string, unknown>",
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
      "motionPresetId?": "MotionPresetId | string",
      "motionOptions?": "Record<string, unknown>",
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
  {
    tag: "scene",
    props: {
      id: "string",
      "name?": "string",
      start: "number",
      duration: "number",
      "sceneConfig?": "SceneNodeConfig",
      "transform?": "Transform",
      "motionTransition?": "MotionTransition",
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

interface SceneNodeConfig {
  schemaVersion: number;
  templateRef: { skillId: string; templateId: SceneTemplateId; templateVersion: number };
  renderer: "svg-canvas" | "canvas-2d" | "three-3d" | "glsl";
  mode: "overlay" | "slide" | "panel" | "background";
  theme: { paletteId?: string; bg?: string; surface?: string; accent?: string; text?: string; fontFamily?: string };
  blocks: Array<{ id: string; primitiveId: string; props: Record<string, unknown>; beats?: Array<Record<string, unknown>> }>;
  props: Record<string, unknown>;
  paramsSchema: Array<Record<string, unknown>>;
  codeOverride?: string;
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
    `type SceneTemplateId = ${formatUnionType(skillPackRegistry.listTemplates().map((t) => t.id))};`,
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

  return [
    "# AGENTS.md — Loupe Project Operating Guide",
    "",
    projectHeader,
    "",
    "## 1. Orientation (Read Before Editing)",
    "1. Read `project.json`, `timeline.tsx`, `timeline.d.ts`, and `cache/manifest.json` first. Every JSX tag and prop in `timeline.tsx` must match `timeline.d.ts`.",
    "2. Read `.mcp.json` to discover configured MCP servers and available tools. Do not assume tool names without reading `.mcp.json`.",
    "3. **Check Loupe Skills on every step & save tokens:** Read `skills/loupe/SKILL.md` and relevant `skills/loupe/sub-skills/*.md` (`text-creation`, `captions-subtitles`, `video-effects`, `template-scene`, `rea-video`, `scene-documentary`, `scene-animation`, `color-grading`, `motion-effects`, `segmentation-masking`). Before generating new assets or code, check `cache/` (`cache/cards/`, `cache/transcripts/`, `cache/manifest.json`) and reuse existing files/presets.",
    "",
    "## 2. Project Boundaries & Safe Cleanup",
    `- **Allowed write scope:** This active \`.loupe/\` bundle (\`cache/\`, \`proxies/\`, \`.scratch/\`, \`media/\`) and **custom** templates inside \`${templatesPath}/<category>/custom/\` (only with user confirmation).`,
    "- **Protected / READ-ONLY paths (NEVER edit or delete directly):** `timeline.tsx`, `project.json`, `cache/manifest.json`, `timeline.d.ts`, `media/`, `cache/attachments/`, `cache/cards/`.",
    "- **Cleanup rule:** Only manifest-registered derived artifacts under `cache/` (excluding `cache/attachments/` and `cache/manifest.json`) or `proxies/` may be deleted during invalidation.",
    "- **Strict isolation:** Never modify unrelated applications, repositories, or files outside `.loupe/` and the Templates Library unless explicitly instructed.",
    "",
    "## 3. Cache Manifest, Hashing & Dependency Graph",
    "- **Atomic writes:** Write JSON/binary updates to a unique `.tmp` file in the same directory and rename into place.",
    "- **Manifest merge:** Re-read `cache/manifest.json` immediately before writing, merge only your entries while preserving unknown fields, and write atomically.",
    "- **Fast `inputHash`:** Computed from `size + mtimeMs + head/tail bytes + params + generatorVersion` (never a full-file hash). Skip regeneration when `status === \"done\"`, `inputHash` matches, and the target file exists.",
    "- **Dependency graph:**",
    "  - `audio -> peaks -> waveform` (`cache/peaks/<assetId>.json` stores raw peaks; `cache/waveforms/<assetId>.json` stores derived UI waveform bars).",
    "  - `audio -> transcript` (`cache/transcripts/<assetId>.json` depends on `audio`, not on `waveform`).",
    "- **On-demand transcripts:** Stored at `cache/transcripts/<assetId>.json` with `status: \"pending\" | \"running\" | \"done\" | \"failed\"`. Both the app UI and CLI agents read/write this folder.",
    "",
    "## 4. Common Artifact JSON Envelope",
    "All cache artifact JSON files use 2-space indentation, millisecond timestamps, stable key order (`schema`, `kind`, `id`, `source { assetId, hash }`, `generator { name, version }`, `origin`, `status`, `createdAt`, `updatedAt`, `data`), and must preserve unknown extra fields on read/write.",
    "",
    "## 5. Attachments & Timeline Frame References",
    "- **Timeline frames:** Reference existing frames in `cache/thumbnails/<assetId>/frame-<sourceTimeMs>ms.jpg` using `{ assetId, sourceTimeMs, path }` keyed by source time (never timeline position). If missing, regenerate deterministically at that same path.",
    "- **`cache/attachments/`:** Reserved exclusively for files attached from outside the project.",
    "",
    "## 6. Timeline Safety & MCP-Only Edits",
    "- **NEVER Bake Montages / Multi-Photo Edits into a Single `.mp4` (CRITICAL):** When the user gives you images, videos, or asks for an edit/montage/zoom/effects/text, **NEVER** run Swift/FFmpeg/Python scripts to pre-render everything into one opaque `.mp4` and drop it on `v1`. Every edit MUST stay **100% live and editable on the Loupe timeline**:",
    "  - Place each photo/video as its own discrete clip on `v1`/`v2` (`add_clip` / `split_clip` / `apply_timeline_patch`),",
    "  - Add per-clip camera motions via `apply_camera_motion` / `create_custom_motion` / `set_clip_transform`,",
    "  - Add pixel/shader effects on `fx1` (`apply_video_effect`) and grades (`apply_color_grade`),",
    "  - Build custom procedural/layered animations (e.g., recursive photo zoom, callouts, 2D/3D motion) as live **`<Scene>` nodes** via `add_scene_node` on `scene` (never baked `.mp4`),",
    "  - Add editable text via `add_text_or_caption` on `text`/`text1+`.",
    "- **Think & Plan First, Built-In Presets First:** Before making any timeline mutation, think through the full edit plan (story arc, beat pacing, cuts, presets, and track layout). **Always prioritize Loupe's own built-in presets first** (`list_motion_presets`, `list_video_effects`, `list_caption_styles`, `list_skill_packs`) before writing custom GLSL/JS/SVG or generating external assets — only fall back to custom code or B-roll when no built-in Loupe preset fits.",
    "- **MCP-Only Timeline Edits (STRICT):** `timeline.tsx` is a **read-only snapshot** — Loupe ignores raw file edits to `timeline.tsx`. ALL timeline, clip, text, caption, effect, and camera motion edits MUST go through Loupe MCP tools (`add_clip`, `add_text_overlay`, `apply_camera_motion`, `create_custom_motion`, `add_scene_node`, `apply_timeline_patch`, etc.).",
    "- **Keep Every Edit Granular & User-Editable:** Prefer discrete cuts (`split_clip` / separate clips on `v1`), parametric `motionTransition`s (`apply_camera_motion`), and `fx1` effects (`apply_video_effect`) so the user can inspect and tweak every cut, motion, and effect independently. Do NOT over-generate B-rolls on every beat — only add B-roll (`place_broll`) sparingly when a visual cutaway is genuinely needed; otherwise cut, pace, and animate the user's primary footage directly.",
    "- **Strict Track-Kind Separation:** Keep `<video>`/`<image>` on `v1`/`v2`, `<text>` on `text`/`text1+` (never overlapping at the same time on one track), `<caption>` on `caption1+`, `<scene>` on `scene`, `<effect>` on `fx1`, and `<audio>` strictly on `a1`/`a2`/`a3`. Never place `<text>` or visual nodes inside an `audio` track.",
    "- **Camera Motion vs Visual Effects:** For camera motion (zoom, slide, pan, shake, tilt, handheld movement), NEVER create a GLSL `<effect>` on `fx1`. Use `apply_camera_motion` / `create_custom_motion` via MCP. Reserve `fx1` / `<effect>` strictly for pixel/shader effects (halftone, blur, glow, VHS, tint).",
    "- **Preserve untouched content:** Keep unrelated `<track>`, `<clip>`, `<audio>`, `<text>`, `<caption>`, and `<effect>` nodes intact.",
    `- **Active Mode:** \`${getAgentMode().toUpperCase()}\``,
    "",
    "## 7. Bundle Layout",
    dirLines,
    "",
    "## 8. Supported Timeline JSX Elements",
    tagList,
    "",
    "## 9. Skill Packs, Scene Templates & B-Roll (MCP Tools)",
    "Call `list_skill_packs`, `add_scene_node`, `update_scene_node`, `upgrade_scene_node`, and `save_scene_template` directly via MCP (no filesystem search outside `.loupe/` needed):",
    "- **Renderer choice for `add_scene_node`:** Use `svg-canvas` for crisp animated vector diagrams, icons, callouts, and UI mockups (supports `{{progress}}`, `{{t}}`, `{{duration}}`, gradients, and `stroke-dasharray`); use `canvas-2d` for data/charts/cards; `three-3d` for 3D depth/orbit scenes; `glsl` for shader backgrounds.",
    "- **Multi-source B-Roll:** Combine `search_stock_media` + `place_broll` (stock video/images on `v2`), `import_video_url` (external URLs/reels), and `add_scene_node` (`svg-canvas` custom vector visuals on `scene`). Always keep `1.5s–3.5s` pacing, vary camera motion (avoid repeating `motion-zoom-in` on every cut), and protect bottom captions (`y: 65%–82%`).",
    ...skillPackRegistry.listPacks().map(
      (p) =>
        `- **${p.id}** (${p.name}): templates [${p.templates.map((t) => `\`${t.id}\``).join(", ")}]`
    ),
    "",
    "## 10. External Skill Integration Bridge (Any Skill -> Loupe Timeline)",
    "When the user combines `/loupe` with any third-party or external skill:",
    "- **Keep all writes inside `.loupe/`:** If an external skill's setup or output script tries to write outside `.loupe/` and is blocked by permissions, keep all generated skill projects, scripts, and intermediate renders inside `.loupe/.scratch/<skill-name>/` or `.loupe/media/` (or read an already-installed library read-only).",
    "- **Bridge Path A (Standalone Generated Audio/Video Only):** Only use rendered `.mp4`/`.mp3` files for standalone generated assets (e.g. TTS narration, mixed music bed, AI-generated video clip) placed into `.loupe/media/` and added via MCP. **Never** bake user photos, cuts, motions, or text overlays into a flat `.mp4`.",
    "- **Bridge Path B (Code-First Motion -> `<Scene>` Node):** Any skill that produces procedural animation, Canvas/WebGL/SVG, or beat-based visual styles can be translated directly into a native Loupe `<Scene>` node (`add_scene_node` on the `scene` track) so it previews live at 60fps and exports natively.",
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

  const cardFiles: Record<string, string> = {};
  for (const clip of project.clips ?? []) {
    if (clip.type === "scene" && clip.sceneConfig) {
      const safeId = clip.id.replace(/[^a-z0-9-_]/gi, "_");
      cardFiles[`cache/cards/${safeId}.json`] = JSON.stringify(
        {
          clipId: clip.id,
          name: clip.name,
          start: clip.start,
          duration: clip.duration,
          trackId: clip.trackId,
          sceneConfig: clip.sceneConfig,
        },
        null,
        2
      );
    }
  }

  return {
    directories,
    files: {
      "project.json": projectJson,
      "timeline.tsx": timelineTsx,
      "timeline.d.ts": timelineDts,
      "AGENTS.md": agentsMd,
      ...cardFiles,
      ...(options.extraFiles ?? {}),
    },
  };
}
