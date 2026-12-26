import type {
  SceneNodeConfig,
  SceneTheme,
} from "@/types/editor";
import type { LibrarySource } from "@/lib/library/library-types";
import type { SkillDefinition } from "@/lib/intelligence/skills/skill-types";
import { migrateSceneConfig } from "@/lib/scene/scene-migrations";

export const SCENE_TEMPLATES_UPDATED_EVENT = "loupe:scene-templates-updated";
const USER_TEMPLATES_STORAGE_KEY = "loupe_user_scene_templates_v1";

export interface SkillPackPalette {
  id: string;
  name: string;
  theme: SceneTheme;
}

export interface SkillPackTemplate {
  id: string;
  skillId: string;
  version: number;
  name: string;
  category: string;
  description: string;
  tags: string[];
  source: LibrarySource;
  config: SceneNodeConfig;
}

export interface SkillPack {
  id: string;
  name: string;
  version: number;
  description: string;
  beatStructure?: string[];
  rules: string[];
  palettes: SkillPackPalette[];
  templates: SkillPackTemplate[];
  skillMarkdown?: string;
}

function dispatchTemplatesUpdated(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(SCENE_TEMPLATES_UPDATED_EVENT));
  }
}

function loadUserTemplatesFromStorage(): SkillPackTemplate[] {
  if (typeof window === "undefined" || !window.localStorage) return [];
  try {
    window.localStorage.removeItem(USER_TEMPLATES_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
  return [];
}

function saveUserTemplatesToStorage(_templates: SkillPackTemplate[]): void {
  if (typeof window === "undefined" || !window.localStorage) return;
  try {
    window.localStorage.removeItem(USER_TEMPLATES_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

/**
 * Registry and factory for SkillPacks and reusable scene templates.
 */
export class SkillPackRegistry {
  private readonly packs = new Map<string, SkillPack>();
  private userTemplates: SkillPackTemplate[] = [];

  constructor(initialPacks: SkillPack[] = []) {
    for (const pack of initialPacks) {
      this.packs.set(pack.id, pack);
    }
    this.userTemplates = loadUserTemplatesFromStorage();
  }

  registerPack(pack: SkillPack): void {
    this.packs.set(pack.id, pack);
    dispatchTemplatesUpdated();
  }

  unregisterPack(id: string): boolean {
    const removed = this.packs.delete(id);
    if (removed) dispatchTemplatesUpdated();
    return removed;
  }

  listPacks(): SkillPack[] {
    return Array.from(this.packs.values());
  }

  getPack(id: string): SkillPack | undefined {
    return this.packs.get(id);
  }

  listTemplates(skillId?: string): SkillPackTemplate[] {
    const packTemplates = Array.from(this.packs.values()).flatMap((p) => p.templates);
    const all = [...packTemplates, ...this.userTemplates];
    return skillId ? all.filter((t) => t.skillId === skillId) : all;
  }

  getTemplate(templateId: string): SkillPackTemplate | undefined {
    const userMatch = this.userTemplates.find((t) => t.id === templateId);
    if (userMatch) return userMatch;
    for (const pack of this.packs.values()) {
      const found = pack.templates.find((t) => t.id === templateId);
      if (found) return found;
    }
    return undefined;
  }

  instantiateSceneConfig(
    templateId: string,
    overrides?: Partial<SceneNodeConfig>
  ): SceneNodeConfig | null {
    const tpl = this.getTemplate(templateId);
    if (!tpl) return null;
    const base = structuredClone(tpl.config);
    const merged: SceneNodeConfig = migrateSceneConfig({
      ...base,
      ...overrides,
      templateRef: {
        skillId: tpl.skillId,
        templateId: tpl.id,
        templateVersion: tpl.version,
      },
      theme: {
        ...base.theme,
        ...(overrides?.theme ?? {}),
      },
      props: {
        ...base.props,
        ...(overrides?.props ?? {}),
      },
      blocks: overrides?.blocks ? structuredClone(overrides.blocks) : base.blocks,
      paramsSchema: overrides?.paramsSchema
        ? structuredClone(overrides.paramsSchema)
        : base.paramsSchema,
    });
    return merged;
  }

  saveUserTemplate(
    input: Omit<SkillPackTemplate, "source"> & { source?: LibrarySource }
  ): SkillPackTemplate {
    const tpl: SkillPackTemplate = {
      ...structuredClone(input),
      source: input.source ?? "user",
      config: migrateSceneConfig({
        ...input.config,
        templateRef: {
          skillId: input.skillId,
          templateId: input.id,
          templateVersion: input.version,
        },
      }),
    };
    const idx = this.userTemplates.findIndex((t) => t.id === tpl.id);
    if (idx >= 0) {
      this.userTemplates[idx] = tpl;
    } else {
      this.userTemplates.push(tpl);
    }
    saveUserTemplatesToStorage(this.userTemplates);
    dispatchTemplatesUpdated();
    return tpl;
  }

  deleteUserTemplate(templateId: string): boolean {
    const before = this.userTemplates.length;
    this.userTemplates = this.userTemplates.filter((t) => t.id !== templateId);
    if (this.userTemplates.length < before) {
      saveUserTemplatesToStorage(this.userTemplates);
      dispatchTemplatesUpdated();
      return true;
    }
    return false;
  }

  syncToAgentSkillRegistry(
    skillRegistry:
      | { register: (skill: any) => unknown }
      | Record<string, { name: string; description: string; instructions: string }>
  ): void {
    for (const pack of this.packs.values()) {
      const templateLines = pack.templates
        .map((t) => `- ${t.id} (${t.name}, renderer=${t.config.renderer}): ${t.description}`)
        .join("\n");
      const paletteLines = pack.palettes.map((p) => `- ${p.id}: ${p.name}`).join("\n");
      const rulesLines = pack.rules.map((r) => `- ${r}`).join("\n");
      const instructions = [
        pack.skillMarkdown ?? pack.description,
        pack.beatStructure?.length ? `Beat Structure: ${pack.beatStructure.join(" -> ")}` : "",
        rulesLines ? `Rules:\n${rulesLines}` : "",
        paletteLines ? `Palettes:\n${paletteLines}` : "",
        templateLines ? `Templates:\n${templateLines}` : "",
      ]
        .filter(Boolean)
        .join("\n\n");

      if (typeof (skillRegistry as { register?: unknown }).register === "function") {
        const sr = skillRegistry as {
          get?: (id: string) => unknown;
          register: (skill: any) => unknown;
        };
        if (typeof sr.get === "function" && sr.get(pack.id)) continue;
        sr.register({
          id: pack.id,
          name: pack.name,
          version: "1.0.0",
          description: pack.description,
          triggers: {
            intents: ["scene", "template", "motion", "broll"],
            keywords: [pack.id, pack.name.toLowerCase(), ...pack.templates.map((t) => t.id)],
          },
          requirements: {
            resources: ["deterministic.engine_bus"],
            capabilities: ["timeline.mutate"],
            needsVision: true,
            needsAudioAnalysis: false,
          },
          modelRequirements: {
            minimumCapabilities: ["structuredJson"],
            preferredCapabilities: ["toolCalling"],
          },
          inputsSchema: {},
          outputsSchema: {},
          allowedOperations: ["ADD_CLIP", "UPDATE_CLIP"],
          dependencies: [],
          executionPolicy: {
            requiresApproval: false,
            destructive: false,
            reversible: true,
          },
          failureConditions: [],
          fallbackBehavior: "deterministic",
          instructions,
        });
      } else {
        (skillRegistry as Record<string, { name: string; description: string; instructions: string }>)[pack.id] = {
          name: pack.name,
          description: pack.description,
          instructions,
        };
      }
    }
  }
}

const BUILTIN_SKILL_PACKS: SkillPack[] = [
  {
    id: "documentary-depth",
    name: "Documentary Depth",
    version: 1,
    description:
      "Code-driven documentary cards, depth gauges, archive highlights, and 3D spatial dives synced to narrator word beats.",
    beatStructure: ["Hook", "Scale Context", "Depth Dive", "Archive Evidence", "Payoff"],
    rules: [
      "Prefer crisp high-contrast typography over dark archival or abyssal surfaces.",
      "Attach SceneBeatTrigger anchors to key narrated nouns or numbers.",
      "Keep overlay cards unobstructed around the subject center.",
    ],
    palettes: [
      {
        id: "sepia-archive",
        name: "Sepia Archive",
        theme: {
          paletteId: "sepia-archive",
          bg: "#11100e",
          surface: "#1c1917",
          accent: "#d97706",
          text: "#f5f5f4",
          fontFamily: "Georgia, serif",
        },
      },
      {
        id: "abyssal-blue",
        name: "Abyssal Blue",
        theme: {
          paletteId: "abyssal-blue",
          bg: "#050b14",
          surface: "#0f172a",
          accent: "#38bdf8",
          text: "#f8fafc",
          fontFamily: "Inter, sans-serif",
        },
      },
    ],
    templates: [
      {
        id: "doc-options-card",
        skillId: "documentary-depth",
        version: 1,
        name: "Doc Options Card",
        category: "documentary",
        description: "Multi-option comparison card with beat-triggered checkmarks and strike-throughs.",
        tags: ["documentary", "card", "options", "beats"],
        source: "builtin",
        config: migrateSceneConfig({
          schemaVersion: 1,
          templateRef: { skillId: "documentary-depth", templateId: "doc-options-card", templateVersion: 1 },
          renderer: "canvas-2d",
          mode: "overlay",
          theme: {
            paletteId: "abyssal-blue",
            bg: "#050b14",
            surface: "#0f172a",
            accent: "#38bdf8",
            text: "#f8fafc",
            fontFamily: "Inter, sans-serif",
          },
          blocks: [
            {
              id: "options-1",
              primitiveId: "doc_options_card",
              props: {
                kicker: "CASE STUDY",
                title: "Key Variables",
                items: "Surface Pressure\nTwilight Gradient\nAbyssal Floor",
              },
              beats: [
                { id: "b1", at: 0.3, action: "enter" },
                { id: "b2", at: 1.4, action: "check", payload: { index: 1 } },
              ],
            },
          ],
          props: { kicker: "CASE STUDY", title: "Key Variables", items: "Surface Pressure\nTwilight Gradient\nAbyssal Floor" },
          paramsSchema: [
            { key: "kicker", label: "Kicker", type: "text", defaultValue: "CASE STUDY" },
            { key: "title", label: "Title", type: "text", defaultValue: "Key Variables" },
            { key: "items", label: "Options (1 per line)", type: "textarea", defaultValue: "Surface Pressure\nTwilight Gradient\nAbyssal Floor" },
          ],
          animationIn: { easing: "ease-out", duration: 0.35, kind: "slide-up" },
          animationOut: { easing: "ease-in", duration: 0.25, kind: "fade" },
        }),
      },
      {
        id: "doc-archive-mark",
        skillId: "documentary-depth",
        version: 1,
        name: "Archive Document + Red Ink",
        category: "documentary",
        description: "Typeset historical document card with beat-triggered red-ink underline.",
        tags: ["documentary", "archive", "document", "red-ink", "quote"],
        source: "builtin",
        config: migrateSceneConfig({
          schemaVersion: 1,
          templateRef: { skillId: "documentary-depth", templateId: "doc-archive-mark", templateVersion: 1 },
          renderer: "canvas-2d",
          mode: "overlay",
          theme: {
            paletteId: "sepia-archive",
            bg: "#11100e",
            surface: "#f4efe4",
            accent: "#dc2626",
            text: "#1c1917",
            fontFamily: "Georgia, serif",
          },
          blocks: [
            {
              id: "archive-1",
              primitiveId: "doc_archive_mark",
              props: {
                source: "NATIONAL ARCHIVES, 1945",
                quote: "Every vessel within range shall maintain strict radio silence.",
                highlightText: "radio silence",
              },
              beats: [{ id: "mark-1", at: 1.0, action: "circle", payload: { duration: 0.5 } }],
            },
          ],
          props: {
            source: "NATIONAL ARCHIVES, 1945",
            quote: "Every vessel within range shall maintain strict radio silence.",
            highlightText: "radio silence",
          },
          paramsSchema: [
            { key: "source", label: "Archive Source", type: "text", defaultValue: "NATIONAL ARCHIVES, 1945" },
            { key: "quote", label: "Quote Text", type: "textarea", defaultValue: "Every vessel within range shall maintain strict radio silence." },
            { key: "highlightText", label: "Red Ink Phrase", type: "text", defaultValue: "radio silence" },
          ],
        }),
      },
      {
        id: "doc-icon-grid",
        skillId: "documentary-depth",
        version: 1,
        name: "Counting Icon Grid",
        category: "documentary",
        description: "Icon grid that counts up fleet/crew totals on beat and highlights.",
        tags: ["documentary", "grid", "count", "icons", "stats"],
        source: "builtin",
        config: migrateSceneConfig({
          schemaVersion: 1,
          templateRef: { skillId: "documentary-depth", templateId: "doc-icon-grid", templateVersion: 1 },
          renderer: "canvas-2d",
          mode: "overlay",
          theme: {
            paletteId: "abyssal-blue",
            bg: "#050b14",
            surface: "#06161b",
            accent: "#38bdf8",
            text: "#f8fafc",
            fontFamily: "Inter, sans-serif",
          },
          blocks: [
            {
              id: "grid-1",
              primitiveId: "doc_icon_grid",
              props: { total: 48, columns: 12, label: "CREW", allGood: false },
              beats: [{ id: "grid-count", at: 0.2, action: "countUp", payload: { duration: 1.6 } }],
            },
          ],
          props: { total: 48, columns: 12, label: "CREW", allGood: false },
          paramsSchema: [
            { key: "label", label: "Label", type: "text", defaultValue: "CREW" },
            { key: "total", label: "Total Icons", type: "number", defaultValue: 48, min: 4, max: 120, step: 4 },
            { key: "columns", label: "Columns", type: "number", defaultValue: 12, min: 4, max: 16, step: 1 },
            { key: "allGood", label: "Green Highlight", type: "boolean", defaultValue: false },
          ],
        }),
      },
      {
        id: "doc-pill-headline",
        skillId: "documentary-depth",
        version: 1,
        name: "Explainer Pill + Headline",
        category: "documentary",
        description: "Top status pill with check/cross icon and bottom red-underlined headline.",
        tags: ["documentary", "pill", "headline", "explainer", "overlay"],
        source: "builtin",
        config: migrateSceneConfig({
          schemaVersion: 1,
          templateRef: { skillId: "documentary-depth", templateId: "doc-pill-headline", templateVersion: 1 },
          renderer: "canvas-2d",
          mode: "overlay",
          theme: {
            paletteId: "abyssal-blue",
            bg: "#050b14",
            surface: "#06161b",
            accent: "#22c55e",
            text: "#f8fafc",
            fontFamily: "Inter, sans-serif",
          },
          blocks: [
            {
              id: "pill-1",
              primitiveId: "doc_pill_headline",
              props: { pillText: "CONFIRMED DEPTH", icon: "check", headline: "FIVE THOUSAND METRES" },
            },
          ],
          props: { pillText: "CONFIRMED DEPTH", icon: "check", headline: "FIVE THOUSAND METRES" },
          paramsSchema: [
            { key: "pillText", label: "Pill Label", type: "text", defaultValue: "CONFIRMED DEPTH" },
            { key: "icon", label: "Icon", type: "select", defaultValue: "check", options: ["check", "cross", "none"] },
            { key: "headline", label: "Headline", type: "text", defaultValue: "FIVE THOUSAND METRES" },
          ],
        }),
      },
      {
        id: "doc-cutout-scene",
        skillId: "documentary-depth",
        version: 1,
        name: "Flat Cut-Out Figure",
        category: "documentary",
        description: "Flat drawn cut-out figure (person, ship, bus, tent) with label badge.",
        tags: ["documentary", "cutout", "figure", "svg", "explainer"],
        source: "builtin",
        config: migrateSceneConfig({
          schemaVersion: 1,
          templateRef: { skillId: "documentary-depth", templateId: "doc-cutout-scene", templateVersion: 1 },
          renderer: "svg-canvas",
          mode: "overlay",
          theme: {
            paletteId: "abyssal-blue",
            bg: "#050b14",
            surface: "#06161b",
            accent: "#38bdf8",
            text: "#f8fafc",
            fontFamily: "Inter, sans-serif",
          },
          blocks: [
            {
              id: "cutout-1",
              primitiveId: "doc_cutout_figure",
              props: { figure: "ship", label: "ENDURANCE" },
            },
          ],
          props: { figure: "ship", label: "ENDURANCE" },
          paramsSchema: [
            { key: "figure", label: "Figure", type: "select", defaultValue: "ship", options: ["ship", "person", "bus", "tent"] },
            { key: "label", label: "Label", type: "text", defaultValue: "ENDURANCE" },
          ],
        }),
      },
      {
        id: "doc-depth-ruler",
        skillId: "documentary-depth",
        version: 1,
        name: "Depth Gauge Ruler",
        category: "documentary",
        description: "Animated vertical depth or altitude ruler with live numeric readout.",
        tags: ["documentary", "ruler", "depth", "svg", "gauge"],
        source: "builtin",
        config: migrateSceneConfig({
          schemaVersion: 1,
          templateRef: { skillId: "documentary-depth", templateId: "doc-depth-ruler", templateVersion: 1 },
          renderer: "svg-canvas",
          mode: "overlay",
          theme: {
            paletteId: "abyssal-blue",
            bg: "#050b14",
            surface: "#0f172a",
            accent: "#38bdf8",
            text: "#f8fafc",
            fontFamily: "JetBrains Mono, monospace",
          },
          blocks: [
            {
              id: "ruler-1",
              primitiveId: "doc_depth_ruler",
              props: { label: "DEPTH", targetValue: 3800, unit: "m" },
              beats: [{ id: "count-1", at: 0.2, action: "countUp", payload: { duration: 1.8 } }],
            },
          ],
          props: { label: "DEPTH", targetValue: 3800, unit: "m" },
          paramsSchema: [
            { key: "label", label: "Label", type: "text", defaultValue: "DEPTH" },
            { key: "targetValue", label: "Target Value", type: "number", defaultValue: 3800, min: 0, max: 12000, step: 50 },
            { key: "unit", label: "Unit", type: "text", defaultValue: "m" },
          ],
        }),
      },
      {
        id: "3d-depth-dive",
        skillId: "documentary-depth",
        version: 1,
        name: "3D Depth Camera Dive",
        category: "3d-motion",
        description: "Three.js 3D layered depth grid and volumetric particle dive.",
        tags: ["3d", "three", "documentary", "camera", "dive"],
        source: "builtin",
        config: migrateSceneConfig({
          schemaVersion: 1,
          templateRef: { skillId: "documentary-depth", templateId: "3d-depth-dive", templateVersion: 1 },
          renderer: "three-3d",
          mode: "slide",
          theme: {
            paletteId: "abyssal-blue",
            bg: "#040812",
            surface: "#0f172a",
            accent: "#38bdf8",
            text: "#e2e8f0",
            fontFamily: "Inter, sans-serif",
          },
          blocks: [
            {
              id: "dive-1",
              primitiveId: "three_depth_grid",
              props: { speed: 1.2, gridDensity: 18, headline: "3,800m Below" },
              beats: [{ id: "cam-1", at: 0.5, action: "camera" }],
            },
          ],
          props: { speed: 1.2, gridDensity: 18, headline: "3,800m Below" },
          paramsSchema: [
            { key: "headline", label: "Headline", type: "text", defaultValue: "3,800m Below" },
            { key: "speed", label: "Dive Speed", type: "number", defaultValue: 1.2, min: 0.2, max: 4, step: 0.1 },
            { key: "gridDensity", label: "Grid Density", type: "number", defaultValue: 18, min: 6, max: 36, step: 2 },
          ],
        }),
      },
    ],
  },
  {
    id: "animated-story-kit",
    name: "Animated Story Kit",
    version: 1,
    description:
      "Modular story beats (Hook -> Promise -> Grind -> Payoff) with reusable narrative cards and callout figures.",
    beatStructure: ["Hook", "Promise", "Grind", "Payoff"],
    rules: [
      "Keep each story card focused on one clear narrative beat.",
      "Use consistent palette tokens across all shots in a story.",
    ],
    palettes: [
      {
        id: "warm-paper",
        name: "Warm Paper",
        theme: {
          paletteId: "warm-paper",
          bg: "#faf7f2",
          surface: "#ffffff",
          accent: "#ea580c",
          text: "#18181b",
          fontFamily: "Inter, sans-serif",
        },
      },
    ],
    templates: [
      {
        id: "story-beat-card",
        skillId: "animated-story-kit",
        version: 1,
        name: "Story Beat Slide",
        category: "storytelling",
        description: "Full slide or panel beat card with hook badge, title, and subtitle.",
        tags: ["story", "slide", "ppt", "beat"],
        source: "builtin",
        config: migrateSceneConfig({
          schemaVersion: 1,
          templateRef: { skillId: "animated-story-kit", templateId: "story-beat-card", templateVersion: 1 },
          renderer: "canvas-2d",
          mode: "slide",
          theme: {
            paletteId: "warm-paper",
            bg: "#faf7f2",
            surface: "#ffffff",
            accent: "#ea580c",
            text: "#18181b",
            fontFamily: "Inter, sans-serif",
          },
          blocks: [
            {
              id: "story-1",
              primitiveId: "story_beat_slide",
              props: {
                badge: "ACT I",
                headline: "The Setup",
                subtitle: "Every detail starts with one clear choice.",
              },
              beats: [{ id: "enter-1", at: 0.1, action: "enter" }],
            },
          ],
          props: {
            badge: "ACT I",
            headline: "The Setup",
            subtitle: "Every detail starts with one clear choice.",
          },
          paramsSchema: [
            { key: "badge", label: "Beat Badge", type: "text", defaultValue: "ACT I" },
            { key: "headline", label: "Headline", type: "text", defaultValue: "The Setup" },
            { key: "subtitle", label: "Subtitle", type: "textarea", defaultValue: "Every detail starts with one clear choice." },
          ],
        }),
      },
    ],
  },
  {
    id: "rea-video-overlays",
    name: "REA Video Overlays",
    version: 1,
    description:
      "Reverse-engineered reel overlays: clockwork callouts, live stat counters, and floating pill badges.",
    beatStructure: ["Hook", "Callout", "Reveal"],
    rules: [
      "Use overlay mode so underlying video or image tracks stay visible.",
    ],
    palettes: [
      {
        id: "high-contrast-hud",
        name: "High Contrast HUD",
        theme: {
          paletteId: "high-contrast-hud",
          bg: "#09090b",
          surface: "#18181b",
          accent: "#f59e0b",
          text: "#fafafa",
          fontFamily: "Inter, sans-serif",
        },
      },
    ],
    templates: [
      {
        id: "rea-clock-callout",
        skillId: "rea-video-overlays",
        version: 1,
        name: "Clockwork Callout",
        category: "overlay",
        description: "Animated analog clockwork dial overlay with label for reel breakdowns.",
        tags: ["rea", "clock", "callout", "overlay", "reel"],
        source: "builtin",
        config: migrateSceneConfig({
          schemaVersion: 1,
          templateRef: { skillId: "rea-video-overlays", templateId: "rea-clock-callout", templateVersion: 1 },
          renderer: "svg-canvas",
          mode: "overlay",
          theme: {
            paletteId: "high-contrast-hud",
            bg: "#09090b",
            surface: "#18181b",
            accent: "#f59e0b",
            text: "#fafafa",
            fontFamily: "Inter, sans-serif",
          },
          blocks: [
            {
              id: "clock-1",
              primitiveId: "clock_dial",
              props: { label: "TIMING", speed: 1.0 },
              beats: [{ id: "clock-enter", at: 0, action: "enter" }],
            },
          ],
          props: { label: "TIMING", speed: 1.0 },
          paramsSchema: [
            { key: "label", label: "Label", type: "text", defaultValue: "TIMING" },
            { key: "speed", label: "Hand Speed", type: "number", defaultValue: 1.0, min: 0.1, max: 6, step: 0.1 },
          ],
        }),
      },
    ],
  },
  {
    id: "2d-whiteboard-explainer",
    name: "2D Whiteboard & Explainer",
    version: 1,
    description:
      "Clean 2D explainer callout diagrams and live count-up metric cards for tutorials, SaaS demos, and educational breakdowns.",
    beatStructure: ["Problem", "Step Diagram", "Metric Proof", "Takeaway"],
    rules: [
      "Keep each diagram step concise with a short numeric badge and one-line caption.",
      "Trigger stat counter countUp beats on spoken metric anchors.",
    ],
    palettes: [
      {
        id: "clean-whiteboard",
        name: "Clean Whiteboard",
        theme: {
          paletteId: "clean-whiteboard",
          bg: "#f8fafc",
          surface: "#ffffff",
          accent: "#2563eb",
          text: "#0f172a",
          fontFamily: "Inter, sans-serif",
        },
      },
      {
        id: "emerald-metrics",
        name: "Emerald Metrics",
        theme: {
          paletteId: "emerald-metrics",
          bg: "#090d16",
          surface: "#111827",
          accent: "#10b981",
          text: "#f9fafb",
          fontFamily: "Inter, sans-serif",
        },
      },
    ],
    templates: [
      {
        id: "explainer-step-diagram",
        skillId: "2d-whiteboard-explainer",
        version: 1,
        name: "Explainer Step Card",
        category: "explainer",
        description: "Numbered step diagram card for 2D explainer and tutorial videos.",
        tags: ["explainer", "2d", "whiteboard", "tutorial", "diagram"],
        source: "builtin",
        config: migrateSceneConfig({
          schemaVersion: 1,
          templateRef: { skillId: "2d-whiteboard-explainer", templateId: "explainer-step-diagram", templateVersion: 1 },
          renderer: "canvas-2d",
          mode: "overlay",
          theme: {
            paletteId: "clean-whiteboard",
            bg: "#f8fafc",
            surface: "#ffffff",
            accent: "#2563eb",
            text: "#0f172a",
            fontFamily: "Inter, sans-serif",
          },
          blocks: [
            {
              id: "step-1",
              primitiveId: "whiteboard_diagram",
              props: {
                step: "01",
                title: "Core Concept",
                caption: "Break complex ideas into clear visual steps.",
              },
              beats: [{ id: "step-enter", at: 0.1, action: "enter" }],
            },
          ],
          props: {
            step: "01",
            title: "Core Concept",
            caption: "Break complex ideas into clear visual steps.",
          },
          paramsSchema: [
            { key: "step", label: "Step Number", type: "text", defaultValue: "01" },
            { key: "title", label: "Title", type: "text", defaultValue: "Core Concept" },
            { key: "caption", label: "Caption", type: "textarea", defaultValue: "Break complex ideas into clear visual steps." },
          ],
        }),
      },
      {
        id: "explainer-stat-counter",
        skillId: "2d-whiteboard-explainer",
        version: 1,
        name: "Live KPI Stat Counter",
        category: "explainer",
        description: "Animated count-up metric card synced to narrator beat triggers.",
        tags: ["kpi", "stat", "counter", "explainer", "metrics"],
        source: "builtin",
        config: migrateSceneConfig({
          schemaVersion: 1,
          templateRef: { skillId: "2d-whiteboard-explainer", templateId: "explainer-stat-counter", templateVersion: 1 },
          renderer: "canvas-2d",
          mode: "overlay",
          theme: {
            paletteId: "emerald-metrics",
            bg: "#090d16",
            surface: "#111827",
            accent: "#10b981",
            text: "#f9fafb",
            fontFamily: "Inter, sans-serif",
          },
          blocks: [
            {
              id: "stat-1",
              primitiveId: "stat_counter_card",
              props: { label: "GROWTH RATE", targetValue: 240, prefix: "+", suffix: "%" },
              beats: [{ id: "count-1", at: 0.2, action: "countUp", payload: { duration: 1.4 } }],
            },
          ],
          props: { label: "GROWTH RATE", targetValue: 240, prefix: "+", suffix: "%" },
          paramsSchema: [
            { key: "label", label: "Label", type: "text", defaultValue: "GROWTH RATE" },
            { key: "targetValue", label: "Target Number", type: "number", defaultValue: 240, min: 0, max: 1000000, step: 10 },
            { key: "prefix", label: "Prefix", type: "text", defaultValue: "+" },
            { key: "suffix", label: "Suffix", type: "text", defaultValue: "%" },
          ],
        }),
      },
    ],
  },
  {
    id: "ppt-deck-motion",
    name: "PPT & Pitch Deck Motion",
    version: 1,
    description:
      "Presentation-grade bullet slides and side-by-side comparison panels for product launches, pitches, and course decks.",
    beatStructure: ["Title Slide", "Problem vs Solution", "Key Bullets", "Summary"],
    rules: [
      "Use slide or panel mode for full-frame deck segments.",
      "Limit bullet lists to 3-4 punchy lines.",
    ],
    palettes: [
      {
        id: "indigo-deck",
        name: "Indigo Deck",
        theme: {
          paletteId: "indigo-deck",
          bg: "#09090b",
          surface: "#1e293b",
          accent: "#6366f1",
          text: "#f8fafc",
          fontFamily: "Inter, sans-serif",
        },
      },
    ],
    templates: [
      {
        id: "ppt-bullet-slide",
        skillId: "ppt-deck-motion",
        version: 1,
        name: "PPT Bullet Slide",
        category: "presentation",
        description: "Staggered animated bullet presentation slide with kicker and accent rule.",
        tags: ["ppt", "presentation", "bullets", "slide", "pitch"],
        source: "builtin",
        config: migrateSceneConfig({
          schemaVersion: 1,
          templateRef: { skillId: "ppt-deck-motion", templateId: "ppt-bullet-slide", templateVersion: 1 },
          renderer: "canvas-2d",
          mode: "slide",
          theme: {
            paletteId: "indigo-deck",
            bg: "#09090b",
            surface: "#1e293b",
            accent: "#6366f1",
            text: "#f8fafc",
            fontFamily: "Inter, sans-serif",
          },
          blocks: [
            {
              id: "ppt-b1",
              primitiveId: "ppt_bullet_slide",
              props: {
                kicker: "KEY TAKEAWAYS",
                title: "Why This Matters",
                bullets: "Faster iteration\nZero manual keyframes\nFull code control",
              },
            },
          ],
          props: {
            kicker: "KEY TAKEAWAYS",
            title: "Why This Matters",
            bullets: "Faster iteration\nZero manual keyframes\nFull code control",
          },
          paramsSchema: [
            { key: "kicker", label: "Kicker", type: "text", defaultValue: "KEY TAKEAWAYS" },
            { key: "title", label: "Slide Title", type: "text", defaultValue: "Why This Matters" },
            { key: "bullets", label: "Bullets (1 per line)", type: "textarea", defaultValue: "Faster iteration\nZero manual keyframes\nFull code control" },
          ],
        }),
      },
      {
        id: "ppt-comparison-split",
        skillId: "ppt-deck-motion",
        version: 1,
        name: "PPT Before / After Split",
        category: "presentation",
        description: "Two-column comparison panel contrasting Before vs After or Option A vs B.",
        tags: ["ppt", "comparison", "before-after", "panel", "deck"],
        source: "builtin",
        config: migrateSceneConfig({
          schemaVersion: 1,
          templateRef: { skillId: "ppt-deck-motion", templateId: "ppt-comparison-split", templateVersion: 1 },
          renderer: "canvas-2d",
          mode: "panel",
          theme: {
            paletteId: "indigo-deck",
            bg: "#09090b",
            surface: "#1e293b",
            accent: "#6366f1",
            text: "#f8fafc",
            fontFamily: "Inter, sans-serif",
          },
          blocks: [
            {
              id: "ppt-c1",
              primitiveId: "ppt_comparison_split",
              props: {
                leftTitle: "Before",
                leftBody: "Manual timeline scrubbing",
                rightTitle: "After",
                rightBody: "Skill-driven scene nodes",
              },
            },
          ],
          props: {
            leftTitle: "Before",
            leftBody: "Manual timeline scrubbing",
            rightTitle: "After",
            rightBody: "Skill-driven scene nodes",
          },
          paramsSchema: [
            { key: "leftTitle", label: "Left Title", type: "text", defaultValue: "Before" },
            { key: "leftBody", label: "Left Body", type: "textarea", defaultValue: "Manual timeline scrubbing" },
            { key: "rightTitle", label: "Right Title", type: "text", defaultValue: "After" },
            { key: "rightBody", label: "Right Body", type: "textarea", defaultValue: "Skill-driven scene nodes" },
          ],
        }),
      },
    ],
  },
  {
    id: "3d-product-showcase",
    name: "3D Product & UI Showcase",
    version: 1,
    description:
      "Floating 3D perspective showcase frames and spatial product reveals for SaaS launches and feature trailers.",
    beatStructure: ["Hero Reveal", "Feature Orbit", "CTA Endcard"],
    rules: [
      "Use three-3d renderer for spatial depth and subtle floating motion.",
    ],
    palettes: [
      {
        id: "obsidian-violet",
        name: "Obsidian Violet",
        theme: {
          paletteId: "obsidian-violet",
          bg: "#090710",
          surface: "#13111c",
          accent: "#a855f7",
          text: "#faf5ff",
          fontFamily: "Inter, sans-serif",
        },
      },
    ],
    templates: [
      {
        id: "3d-orbit-showcase",
        skillId: "3d-product-showcase",
        version: 1,
        name: "3D Floating Showcase Card",
        category: "3d-motion",
        description: "Floating 3D perspective product card with subtle tilt and release tag.",
        tags: ["3d", "product", "showcase", "launch", "trailer"],
        source: "builtin",
        config: migrateSceneConfig({
          schemaVersion: 1,
          templateRef: { skillId: "3d-product-showcase", templateId: "3d-orbit-showcase", templateVersion: 1 },
          renderer: "three-3d",
          mode: "slide",
          theme: {
            paletteId: "obsidian-violet",
            bg: "#090710",
            surface: "#13111c",
            accent: "#a855f7",
            text: "#faf5ff",
            fontFamily: "Inter, sans-serif",
          },
          blocks: [
            {
              id: "orbit-1",
              primitiveId: "three_orbit_card",
              props: { title: "Studio Engine", tag: "v2.0 RELEASE" },
            },
          ],
          props: { title: "Studio Engine", tag: "v2.0 RELEASE" },
          paramsSchema: [
            { key: "tag", label: "Release Tag", type: "text", defaultValue: "v2.0 RELEASE" },
            { key: "title", label: "Product Title", type: "text", defaultValue: "Studio Engine" },
          ],
        }),
      },
    ],
  },
  {
    id: "podcast-social-clips",
    name: "Podcast & Social Shorts",
    version: 1,
    description:
      "High-retention quote cards and speaker callout overlays tailored for Reels, TikTok, Shorts, and podcast highlights.",
    beatStructure: ["Hook Quote", "Speaker Take", "Punchline"],
    rules: [
      "Place quote cards in the lower third so speaker faces stay clear.",
    ],
    palettes: [
      {
        id: "crimson-podcast",
        name: "Crimson Podcast",
        theme: {
          paletteId: "crimson-podcast",
          bg: "#09090b",
          surface: "#18181b",
          accent: "#f43f5e",
          text: "#fafafa",
          fontFamily: "Inter, sans-serif",
        },
      },
    ],
    templates: [
      {
        id: "social-quote-callout",
        skillId: "podcast-social-clips",
        version: 1,
        name: "Podcast Quote Card",
        category: "social",
        description: "Lower-third quote highlight card with speaker handle for vertical/horizontal clips.",
        tags: ["podcast", "social", "reels", "shorts", "quote"],
        source: "builtin",
        config: migrateSceneConfig({
          schemaVersion: 1,
          templateRef: { skillId: "podcast-social-clips", templateId: "social-quote-callout", templateVersion: 1 },
          renderer: "canvas-2d",
          mode: "overlay",
          theme: {
            paletteId: "crimson-podcast",
            bg: "#09090b",
            surface: "#18181b",
            accent: "#f43f5e",
            text: "#fafafa",
            fontFamily: "Inter, sans-serif",
          },
          blocks: [
            {
              id: "quote-1",
              primitiveId: "social_quote_card",
              props: {
                quote: "Build systems that scale with your ideas.",
                author: "@creator",
              },
            },
          ],
          props: {
            quote: "Build systems that scale with your ideas.",
            author: "@creator",
          },
          paramsSchema: [
            { key: "quote", label: "Quote", type: "textarea", defaultValue: "Build systems that scale with your ideas." },
            { key: "author", label: "Speaker / Handle", type: "text", defaultValue: "@creator" },
          ],
        }),
      },
    ],
  },
];

export const skillPackRegistry = new SkillPackRegistry(BUILTIN_SKILL_PACKS);

export function registerSkillPacksIntoRegistry(registry: {
  get: (id: string) => unknown;
  register: (def: SkillDefinition) => unknown;
}): void {
  for (const pack of skillPackRegistry.listPacks()) {
    if (registry.get(pack.id)) continue;
    const templateLines = pack.templates
      .map((t) => `- ${t.id} (${t.name}, renderer=${t.config.renderer}, mode=${t.config.mode}): ${t.description}`)
      .join("\n");
    const paletteLines = pack.palettes.map((p) => `- ${p.id}: ${p.name}`).join("\n");
    const rulesLines = pack.rules.map((r) => `- ${r}`).join("\n");
    const keywords = Array.from(
      new Set([pack.id, pack.name.toLowerCase(), ...pack.templates.flatMap((t) => t.tags)])
    );
    registry.register({
      id: pack.id,
      name: pack.name,
      version: `${pack.version}.0.0`,
      description: pack.description,
      triggers: {
        intents: ["edit", "create", "scene", "template"],
        keywords,
      },
      requirements: {
        resources: [],
        capabilities: ["timeline", "scene"],
        needsVision: false,
        needsAudioAnalysis: false,
      },
      modelRequirements: {
        minimumCapabilities: ["tool_calling"],
      },
      inputsSchema: {},
      outputsSchema: {},
      allowedOperations: ["ADD_CLIP", "UPDATE_CLIP"],
      dependencies: [],
      executionPolicy: {
        requiresApproval: false,
        destructive: false,
        reversible: true,
      },
      failureConditions: [],
      fallbackBehavior: "deterministic",
      instructions: [
        pack.skillMarkdown ?? pack.description,
        pack.beatStructure?.length ? `Beat Structure: ${pack.beatStructure.join(" -> ")}` : "",
        rulesLines ? `Rules:\n${rulesLines}` : "",
        paletteLines ? `Palettes:\n${paletteLines}` : "",
        templateLines ? `Templates (instantiate with add_scene_node):\n${templateLines}` : "",
      ]
        .filter(Boolean)
        .join("\n\n"),
    });
  }
}
