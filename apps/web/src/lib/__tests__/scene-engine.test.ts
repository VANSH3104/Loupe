import { describe, expect, it } from "vitest";
import { applyTimelineClipUpdater } from "../elements/element-state-store";
import { executeEngineCommand } from "../engine-bus";
import { elementToTimelineClip, timelineClipToElement, timelineClipsToElements } from "../elements/timeline-adapter";
import { flattenComposition } from "../elements/composition-flatten";
import { createAgentToolRegistry } from "../intelligence/agent/tools";
import { defaultResourceRegistry } from "../intelligence/resource-registry";
import { defaultSkillRegistry } from "../intelligence/skills/skill-registry";
import { generateTimelineDts } from "../loupe-bundle";
import { sceneBeatResolver } from "../scene/scene-beat-resolver";
import { detectSceneCodeFeatures } from "../scene/scene-code-features";
import { compileSceneCode, sceneRendererRegistry } from "../scene/scene-renderers";
import { CURRENT_SCENE_SCHEMA_VERSION, migrateSceneConfig } from "../scene/scene-migrations";
import { parseTimelineTsx, serializeTimelineToTsx } from "../timeline-jsx";
import { listLibrary, searchLibrary } from "../library/library-registry";
import { evaluateTransformKeyframes } from "../motion-engine";
import { skillPackRegistry } from "../skills/skill-pack-registry";
import type { SceneNodeConfig, TimelineClip } from "@/types/editor";
import type { CaptionCue } from "../captions-engine";

function makeSampleSceneConfig(): SceneNodeConfig {
  return {
    schemaVersion: CURRENT_SCENE_SCHEMA_VERSION,
    templateRef: {
      skillId: "documentary-depth",
      templateId: "doc-options-card",
      templateVersion: 1,
    },
    renderer: "canvas-2d",
    mode: "overlay",
    theme: {
      paletteId: "sepia-archive",
      bg: "#0b0f14",
      surface: "#151b23",
      accent: "#d97706",
      text: "#f8fafc",
      fontFamily: "Inter, sans-serif",
    },
    blocks: [
      {
        id: "b1",
        primitiveId: "doc_options_card",
        props: { title: "Depth Comparison", items: ["Surface", "Twilight", "Midnight"] },
        beats: [
          {
            id: "beat-1",
            at: 1.5,
            anchor: "c1:twilight>",
            action: "check",
            payload: { duration: 0.5 },
          },
        ],
      },
    ],
    props: { headline: "Ocean Zones" },
    paramsSchema: [
      { key: "headline", label: "Headline", type: "text", defaultValue: "Ocean Zones" },
    ],
  };
}

describe("Phase 1: Scene schema, migration, beat resolver, and serialization", () => {
  it("migrates legacy v0 scene payloads to current schemaVersion", () => {
    const migrated = migrateSceneConfig({
      renderer: "svg-canvas",
      mode: "slide",
      props: { title: "Legacy" },
    });
    expect(migrated.schemaVersion).toBe(CURRENT_SCENE_SCHEMA_VERSION);
    expect(migrated.renderer).toBe("svg-canvas");
    expect(migrated.mode).toBe("slide");
    expect(migrated.blocks).toEqual([]);
    expect(migrated.props.title).toBe("Legacy");
  });

  it("resolves beat anchors from CaptionCue.words and falls back to numeric at", () => {
    const cues: CaptionCue[] = [
      {
        id: "c1",
        start: 10,
        end: 13,
        text: "Surface to twilight zone",
        words: [
          { text: "Surface", start: 10.1, end: 10.5 },
          { text: "to", start: 10.6, end: 10.8 },
          { text: "twilight", start: 11.0, end: 11.6 },
          { text: "zone", start: 11.7, end: 12.1 },
        ],
      },
    ];
    const scene = makeSampleSceneConfig();
    const resolvedBefore = sceneBeatResolver.resolveAll(scene.blocks, 1.4, 10, cues);
    expect(resolvedBefore.all[0].atSec).toBeCloseTo(1.6, 5);
    expect(resolvedBefore.all[0].triggered).toBe(false);

    const resolvedAfter = sceneBeatResolver.resolveAll(scene.blocks, 1.85, 10, cues);
    expect(resolvedAfter.all[0].triggered).toBe(true);
    expect(resolvedAfter.all[0].progress).toBeCloseTo(0.5, 5);

    const fallback = sceneBeatResolver.resolveBeat(
      { id: "fb", at: 2.25, anchor: "missing:word", action: "enter" },
      2.5,
      10,
      cues
    );
    expect(fallback.atSec).toBe(2.25);
    expect(fallback.triggered).toBe(true);
  });

  it("round-trips scene clips through ElementTypeRegistry timeline-adapter", () => {
    const clip: TimelineClip = {
      id: "scene-1",
      name: "Doc Card",
      start: 2,
      duration: 5,
      trackId: "v1",
      color: "#6366f1",
      type: "scene",
      sceneConfig: makeSampleSceneConfig(),
    };

    const element = timelineClipToElement(clip);
    expect(element.type).toBe("custom");
    const restored = elementToTimelineClip(element);
    expect(restored).not.toBeNull();
    expect(restored?.type).toBe("scene");
    expect(restored?.sceneConfig?.templateRef.templateId).toBe("doc-options-card");
    expect(restored?.sceneConfig?.blocks[0].primitiveId).toBe("doc_options_card");
  });

  it("round-trips <scene /> clips through timeline-jsx serializer and parser", () => {
    const clip: TimelineClip = {
      id: "scene-jsx-1",
      name: "Ocean Scene",
      start: 1,
      duration: 4,
      trackId: "v1",
      color: "#6366f1",
      type: "scene",
      sceneConfig: makeSampleSceneConfig(),
    };
    const tsx = serializeTimelineToTsx({
      aspectRatio: "16:9",
      tracks: [{ id: "v1", name: "Video 1", type: "video" }],
      clips: [clip],
    });
    expect(tsx).toContain("<scene ");
    const parsed = parseTimelineTsx(tsx, [clip]);
    expect(parsed.clips).toHaveLength(1);
    expect(parsed.clips[0].type).toBe("scene");
    expect(parsed.clips[0].sceneConfig?.templateRef.skillId).toBe("documentary-depth");
  });
});

describe("Phase 2: SkillPackRegistry and SceneTemplateAdapter", () => {
  it("lists built-in skill packs and exposes scene templates in LibraryRegistry", () => {
    const packs = skillPackRegistry.listPacks();
    expect(packs.some((p) => p.id === "documentary-depth")).toBe(true);
    expect(packs.some((p) => p.id === "animated-story-kit")).toBe(true);
    expect(packs.some((p) => p.id === "rea-video-overlays")).toBe(true);
    expect(packs.some((p) => p.id === "2d-whiteboard-explainer")).toBe(true);
    expect(packs.some((p) => p.id === "ppt-deck-motion")).toBe(true);
    expect(packs.some((p) => p.id === "3d-product-showcase")).toBe(true);
    expect(packs.some((p) => p.id === "podcast-social-clips")).toBe(true);

    const entries = listLibrary("scene-template");
    expect(entries.length).toBeGreaterThanOrEqual(14);
    const searchHits = searchLibrary("depth", { kinds: ["scene-template"] });
    expect(searchHits.some((e) => e.id === "doc-depth-ruler")).toBe(true);
    expect(entries.some((e) => e.id === "doc-archive-mark")).toBe(true);
    expect(entries.some((e) => e.id === "doc-icon-grid")).toBe(true);
    expect(entries.some((e) => e.id === "doc-pill-headline")).toBe(true);
    expect(entries.some((e) => e.id === "doc-cutout-scene")).toBe(true);
  });

  it("instantiates non-destructive SceneNodeConfig instances and syncs to agent skillRegistry", () => {
    const inst = skillPackRegistry.instantiateSceneConfig("doc-options-card", {
      props: { title: "Custom Override Title" },
    });
    expect(inst).not.toBeNull();
    expect(inst?.props.title).toBe("Custom Override Title");
    expect(inst?.templateRef.templateId).toBe("doc-options-card");

    const original = skillPackRegistry.getTemplate("doc-options-card");
    expect(original?.config.props.title).toBe("Key Variables");

    const agentSkills: Record<string, { name: string; description: string; instructions: string }> = {};
    skillPackRegistry.syncToAgentSkillRegistry(agentSkills);
    expect(agentSkills["documentary-depth"]).toBeDefined();
    expect(agentSkills["documentary-depth"].instructions).toContain("doc-options-card");
  });
});

describe("Phase 3: Dual-engine ISceneRenderer and ScenePrimitiveRegistry", () => {
  it("resolves all four renderer strategies and executes Canvas2D primitives without errors", () => {
    expect(sceneRendererRegistry.resolve("canvas-2d").kind).toBe("canvas-2d");
    expect(sceneRendererRegistry.resolve("svg-canvas").kind).toBe("svg-canvas");
    expect(sceneRendererRegistry.resolve("three-3d").kind).toBe("three-3d");
    expect(sceneRendererRegistry.resolve("glsl").kind).toBe("glsl");

    const drawCalls: string[] = [];
    const mockCtx2d = {
      clearRect: () => drawCalls.push("clearRect"),
      save: () => {},
      restore: () => {},
      translate: () => {},
      scale: () => {},
      beginPath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      quadraticCurveTo: () => {},
      closePath: () => {},
      fill: () => drawCalls.push("fill"),
      stroke: () => drawCalls.push("stroke"),
      fillRect: () => drawCalls.push("fillRect"),
      fillText: (t: string) => drawCalls.push(`text:${t}`),
      arc: () => {},
      globalAlpha: 1,
      fillStyle: "",
      strokeStyle: "",
      lineWidth: 1,
      font: "",
      textAlign: "left",
    };
    const mockCanvas = {
      getContext: (kind: string) => (kind === "2d" ? mockCtx2d : null),
    } as unknown as HTMLCanvasElement;

    const cfg = skillPackRegistry.instantiateSceneConfig("doc-options-card")!;
    const beats = sceneBeatResolver.resolveAll(cfg.blocks, 1.6, 0, []);
    sceneRendererRegistry.resolve(cfg.renderer).render({
      canvas: mockCanvas,
      width: 1280,
      height: 720,
      localTime: 1.6,
      duration: 5,
      config: cfg,
      beats,
    });

    expect(drawCalls).toContain("clearRect");
    expect(drawCalls.some((c) => c.startsWith("text:Key Variables"))).toBe(true);
  });
});

describe("Phase 4: Export flattening and AI Scene tools", () => {
  it("flattens scene custom elements without failing export preflight", () => {
    const clip: TimelineClip = {
      id: "scene-exp-1",
      name: "Depth Card",
      start: 0,
      duration: 4,
      trackId: "v2",
      color: "#f59e0b",
      type: "scene",
      sceneConfig: skillPackRegistry.instantiateSceneConfig("doc-options-card")!,
    };
    const element = timelineClipToElement(clip);
    const flat = flattenComposition([element], { width: 1920, height: 1080, fps: 30 });
    expect(flat.valid).toBe(true);
    expect(flat.unsupportedElements).toHaveLength(0);
    expect(flat.visualLayers.some((l) => l.id === "scene-exp-1")).toBe(true);
  });

  it("registers all 5 scene tools and syncs skill packs into agent skillRegistry", async () => {
    const tools = createAgentToolRegistry({ includeControlTools: true });
    const names = tools.map((t) => t.name);
    expect(names).toContain("list_skill_packs");
    expect(names).toContain("add_scene_node");
    expect(names).toContain("update_scene_node");
    expect(names).toContain("upgrade_scene_node");
    expect(names).toContain("save_scene_template");
    expect(names).toContain("replace_clip_media");
    expect(names).toContain("import_video_url");

    const listTool = tools.find((t) => t.name === "list_skill_packs")!;
    const mockRegistryMap: Record<string, any> = {};
    const res = await listTool.execute(
      {},
      {
        clips: [],
        skillRegistry: mockRegistryMap,
      } as any
    );
    expect(res.ok).toBe(true);
    expect(mockRegistryMap["documentary-depth"]).toBeDefined();
    expect(defaultSkillRegistry.get("documentary-depth")?.name).toBe("Documentary Depth");
    expect(defaultSkillRegistry.get("ppt-deck-motion")?.name).toBe("PPT & Pitch Deck Motion");
    expect(defaultSkillRegistry.get("rea-video")?.id).toBe("rea-video");
    expect(defaultSkillRegistry.get("scene-documentary")?.id).toBe("scene-documentary");
    expect(defaultSkillRegistry.get("scene-animation")?.id).toBe("scene-animation");
    const loupeParent = defaultSkillRegistry.get("loupe");
    expect(loupeParent?.instructions).toContain("Discovered Sub-Skills");
    expect(loupeParent?.instructions).toContain("/rea-video");
    expect(loupeParent?.instructions).toContain("/scene-documentary");
    expect(loupeParent?.instructions).toContain("/scene-animation");
    expect(loupeParent?.instructions).toContain("/text-creation");
    expect(loupeParent?.instructions).toContain("/template-scene");
    expect(defaultSkillRegistry.get("text-creation")?.id).toBe("text-creation");
    expect(defaultSkillRegistry.get("template-scene")?.id).toBe("template-scene");

    const dts = generateTimelineDts();
    expect(dts).toContain("interface SceneProps");
    expect(dts).toContain("scene: SceneProps;");
    expect(dts).toContain("type SceneTemplateId =");
  });

  it("executes add_scene_node, update_scene_node, and upgrade_scene_node through command validator and engine bus", async () => {
    const tools = createAgentToolRegistry({ includeControlTools: true });
    const addTool = tools.find((t) => t.name === "add_scene_node")!;
    const updateTool = tools.find((t) => t.name === "update_scene_node")!;
    const upgradeTool = tools.find((t) => t.name === "upgrade_scene_node")!;

    let clips: TimelineClip[] = [];
    const state: any = {
      clips,
      aspectRatio: "16:9",
      currentTime: 0,
      timelineVersion: 1,
      registry: defaultResourceRegistry,
      skillRegistry: {},
      appliedCommands: [],
      idToShort: new Map<string, string>(),
      shortToId: new Map<string, string>(),
      applyCommands: (cmds: any[]) => {
        let next = clips;
        let success = true;
        let message = "";
        const executedCommands: string[] = [];
        for (const cmd of cmds) {
          const res = executeEngineCommand(cmd, next, 0);
          message = res.message;
          if (!res.success) {
            success = false;
            break;
          }
          next = res.updatedClips;
          executedCommands.push(...res.executedCommands);
        }
        if (success) {
          clips = next;
          state.clips = clips;
          state.timelineVersion += 1;
        }
        return { ok: success, message, updatedClips: clips, executedCommands };
      },
    };

    const addRes = await addTool.execute(
      {
        templateId: "doc-options-card",
        start: 1.5,
        duration: 4,
        trackId: "scene",
        props: { title: "Initial Title" },
      },
      state
    );
    expect(addRes.ok).toBe(true);
    expect(state.clips).toHaveLength(1);
    const addedClip = state.clips[0];
    expect(addedClip.type).toBe("scene");
    expect(addedClip.trackId).toBe("scene");
    expect(addedClip.sceneConfig?.props.title).toBe("Initial Title");

    const updateRes = await updateTool.execute(
      {
        clipId: addedClip.id,
        mode: "slide",
        props: { title: "Updated Title" },
        theme: { accent: "#22d3ee" },
      },
      state
    );
    expect(updateRes.ok).toBe(true);
    expect(state.clips[0].sceneConfig?.props.title).toBe("Updated Title");
    expect(state.clips[0].sceneConfig?.theme.accent).toBe("#22d3ee");
    expect(state.clips[0].sceneConfig?.mode).toBe("slide");

    const upgradeRes = await upgradeTool.execute(
      {
        clipId: addedClip.id,
      },
      state
    );
    expect(upgradeRes.ok).toBe(true);
    expect(state.clips[0].sceneConfig?.props.title).toBe("Updated Title");
  });

  it("updates and deletes scene clips via applyTimelineClipUpdater without duplicating elements", () => {
    const cfg = skillPackRegistry.instantiateSceneConfig("doc-options-card")!;
    const sceneClip: TimelineClip = {
      id: "scene-dup-check-1",
      name: "Doc Options Card",
      type: "scene",
      trackId: "scene",
      start: 0,
      duration: 4,
      color: "#f59e0b",
      sceneConfig: cfg,
    };
    let elements = timelineClipsToElements([sceneClip]);
    expect(elements).toHaveLength(1);

    // Update scene clip props: must keep exactly 1 element, never duplicate
    elements = applyTimelineClipUpdater(elements, (prev) =>
      prev.map((c) =>
        c.id === "scene-dup-check-1"
          ? { ...c, sceneConfig: { ...c.sceneConfig!, props: { ...c.sceneConfig!.props, title: "Edited" } } }
          : c
      )
    );
    expect(elements).toHaveLength(1);

    // Delete scene clip: must remove it completely (0 elements)
    elements = applyTimelineClipUpdater(elements, (prev) =>
      prev.filter((c) => c.id !== "scene-dup-check-1")
    );
    expect(elements).toHaveLength(0);
  });

  it("detects only code-used style, animation, and params in detectSceneCodeFeatures", () => {
    const pureCodeCfg: SceneNodeConfig = {
      ...makeSampleSceneConfig(),
      blocks: [],
      paramsSchema: [],
      animationIn: { easing: "ease-out", duration: 0, kind: "none" },
      animationOut: { easing: "ease-in", duration: 0, kind: "none" },
      codeOverride: `ctx.fillStyle = "#111"; ctx.fillRect(0, 0, width, height);`,
    };
    const pure = detectSceneCodeFeatures(pureCodeCfg);
    expect(pure.hasCode).toBe(true);
    expect(pure.hasAnimation).toBe(false);
    expect(pure.usedThemeTokens).toHaveLength(0);
    expect(pure.params).toHaveLength(0);

    const richCodeCfg: SceneNodeConfig = {
      ...pureCodeCfg,
      codeOverride: `
        const speed = Number(params.speed ?? 2);
        const label = String(params.headline ?? "Live");
        ctx.fillStyle = params.themeAccent || "#38bdf8";
        ctx.fillRect(0, 0, Math.sin(t * speed) * 100 + 120, 40);
      `,
    };
    const rich = detectSceneCodeFeatures(richCodeCfg);
    expect(rich.hasAnimation).toBe(true);
    expect(rich.usedThemeTokens).toEqual(["accent"]);
    expect(rich.params.map((p) => p.key)).toEqual(["speed", "headline"]);
    expect(rich.params.find((p) => p.key === "speed")?.type).toBe("number");
  });

  it("compiles both function-based and inline Scene code snippets", () => {
    const inlineRes = compileSceneCode(`ctx.fillStyle = "#ff0000"; ctx.fillRect(0, 0, width, height);`);
    expect(inlineRes.error).toBeNull();
    expect(typeof inlineRes.fn).toBe("function");

    const fnRes = compileSceneCode(`function render(ctx, { width, height }) { ctx.clearRect(0, 0, width, height); }`);
    expect(fnRes.error).toBeNull();
    expect(typeof fnRes.fn).toBe("function");
  });

  it("evaluates overlay keyframes (position, scale, opacity, rotation) smoothly", () => {
    const kfEval = evaluateTransformKeyframes(
      {
        keyframes: {
          opacity: [
            { time: 0, value: 0 },
            { time: 2, value: 1, easing: "linear" },
          ],
          scale: [
            { time: 0, value: { x: 0.5, y: 0.5 } },
            { time: 2, value: { x: 1.5, y: 1.5 }, easing: "linear" },
          ],
          rotation: [
            { time: 0, value: 0 },
            { time: 2, value: 90, easing: "linear" },
          ],
          position: [
            { time: 0, value: { x: 0, y: 20 } },
            { time: 2, value: { x: 100, y: 0 }, easing: "linear" },
          ],
        },
      },
      1,
      2
    );
    expect(kfEval.opacity).toBeCloseTo(0.5, 4);
    expect(kfEval.scale?.x).toBeCloseTo(1.0, 4);
    expect(kfEval.rotation).toBeCloseTo(45, 4);
    expect(kfEval.position?.x).toBeCloseTo(50, 4);
    expect(kfEval.position?.y).toBeCloseTo(10, 4);
  });
});
