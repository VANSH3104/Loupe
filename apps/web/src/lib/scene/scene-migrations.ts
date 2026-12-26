import type { SceneNodeConfig } from "@/types/editor";

export const CURRENT_SCENE_SCHEMA_VERSION = 1;

export type SceneMigrationFn = (config: Record<string, unknown>) => Record<string, unknown>;

interface MigrationStep {
  fromVersion: number;
  toVersion: number;
  migrate: SceneMigrationFn;
}

/**
 * Versioned migration registry for non-destructive SceneNodeConfig upgrades.
 */
export class SceneMigrationRegistry {
  private readonly steps = new Map<number, MigrationStep>();

  register(fromVersion: number, toVersion: number, migrate: SceneMigrationFn): this {
    if (toVersion <= fromVersion) {
      throw new Error(`Invalid scene migration: ${fromVersion} -> ${toVersion}`);
    }
    this.steps.set(fromVersion, { fromVersion, toVersion, migrate });
    return this;
  }

  migrate(
    raw: Partial<SceneNodeConfig> | Record<string, unknown>,
    targetVersion: number = CURRENT_SCENE_SCHEMA_VERSION
  ): SceneNodeConfig {
    let working: Record<string, unknown> = { ...raw };
    let version = typeof working.schemaVersion === "number" ? working.schemaVersion : 0;

    while (version < targetVersion) {
      const step = this.steps.get(version);
      if (!step) {
        working.schemaVersion = targetVersion;
        break;
      }
      working = step.migrate(working);
      working.schemaVersion = step.toVersion;
      version = step.toVersion;
    }

    return normalizeSceneConfig(working);
  }
}

const DEFAULT_ANIMATION_IN: NonNullable<SceneNodeConfig["animationIn"]> = {
  kind: "slide-up",
  duration: 0.35,
  easing: "expo-out",
};

const DEFAULT_ANIMATION_OUT: NonNullable<SceneNodeConfig["animationOut"]> = {
  kind: "fade",
  duration: 0.25,
  easing: "ease-in",
};

export function normalizeSceneConfig(raw: Record<string, unknown>): SceneNodeConfig {
  const ref = (raw.templateRef as Record<string, unknown> | undefined) ?? {};
  const theme = (raw.theme as Record<string, unknown> | undefined) ?? {};
  const animationIn: NonNullable<SceneNodeConfig["animationIn"]> =
    raw.animationIn === "none"
      ? { kind: "none", duration: 0, easing: "linear" }
      : raw.animationIn && typeof raw.animationIn === "object"
        ? (raw.animationIn as NonNullable<SceneNodeConfig["animationIn"]>)
        : DEFAULT_ANIMATION_IN;
  const animationOut: NonNullable<SceneNodeConfig["animationOut"]> =
    raw.animationOut === "none"
      ? { kind: "none", duration: 0, easing: "linear" }
      : raw.animationOut && typeof raw.animationOut === "object"
        ? (raw.animationOut as NonNullable<SceneNodeConfig["animationOut"]>)
        : DEFAULT_ANIMATION_OUT;
  return {
    schemaVersion:
      typeof raw.schemaVersion === "number" ? raw.schemaVersion : CURRENT_SCENE_SCHEMA_VERSION,
    templateRef: {
      skillId: typeof ref.skillId === "string" ? ref.skillId : "custom",
      templateId: typeof ref.templateId === "string" ? ref.templateId : "blank-scene",
      templateVersion: typeof ref.templateVersion === "number" ? ref.templateVersion : 1,
    },
    renderer:
      raw.renderer === "svg-canvas" ||
      raw.renderer === "canvas-2d" ||
      raw.renderer === "three-3d" ||
      raw.renderer === "glsl"
        ? raw.renderer
        : "canvas-2d",
    mode:
      raw.mode === "overlay" ||
      raw.mode === "slide" ||
      raw.mode === "panel" ||
      raw.mode === "background"
        ? raw.mode
        : "overlay",
    theme: {
      paletteId: typeof theme.paletteId === "string" ? theme.paletteId : undefined,
      bg: typeof theme.bg === "string" ? theme.bg : undefined,
      surface: typeof theme.surface === "string" ? theme.surface : undefined,
      accent: typeof theme.accent === "string" ? theme.accent : undefined,
      text: typeof theme.text === "string" ? theme.text : undefined,
      fontFamily: typeof theme.fontFamily === "string" ? theme.fontFamily : undefined,
    },
    blocks: Array.isArray(raw.blocks) ? (raw.blocks as SceneNodeConfig["blocks"]) : [],
    props:
      raw.props && typeof raw.props === "object" && !Array.isArray(raw.props)
        ? (raw.props as Record<string, unknown>)
        : {},
    paramsSchema: Array.isArray(raw.paramsSchema)
      ? (raw.paramsSchema as SceneNodeConfig["paramsSchema"])
      : [],
    ...(typeof raw.codeOverride === "string" ? { codeOverride: raw.codeOverride } : {}),
    animationIn,
    animationOut,
  };
}

export const sceneMigrationRegistry = new SceneMigrationRegistry().register(0, 1, (config) => ({
  ...config,
  schemaVersion: 1,
  blocks: Array.isArray(config.blocks) ? config.blocks : [],
  props: config.props && typeof config.props === "object" ? config.props : {},
  paramsSchema: Array.isArray(config.paramsSchema) ? config.paramsSchema : [],
}));

export function migrateSceneConfig(
  raw: Partial<SceneNodeConfig> | Record<string, unknown>,
  targetVersion: number = CURRENT_SCENE_SCHEMA_VERSION
): SceneNodeConfig {
  return sceneMigrationRegistry.migrate(raw, targetVersion);
}
