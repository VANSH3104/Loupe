import type { SceneNodeConfig, SceneParamField } from "@/types/editor";

export interface DetectedSceneFeatures {
  hasCode: boolean;
  hasAnimation: boolean;
  usedThemeTokens: Array<"bg" | "surface" | "accent" | "text">;
  params: SceneParamField[];
}

const THEME_TOKEN_MAP: Record<string, "bg" | "surface" | "accent" | "text"> = {
  themeBg: "bg",
  themeSurface: "surface",
  themeAccent: "accent",
  themeText: "text",
};

function inferParamField(key: string, code: string): SceneParamField {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const defaultMatch = code.match(
    new RegExp(`params\\.${escaped}\\s*(?:\\?\\?|\\|\\|)\\s*([^,;\\)\\n]+)`),
  );
  const rawDefault = defaultMatch?.[1]?.trim();

  if (rawDefault) {
    if (/^["']#[0-9a-fA-F]{3,8}["']$/.test(rawDefault)) {
      return {
        key,
        label: formatParamLabel(key),
        type: "color",
        defaultValue: rawDefault.slice(1, -1),
      };
    }
    if (rawDefault === "true" || rawDefault === "false") {
      return {
        key,
        label: formatParamLabel(key),
        type: "boolean",
        defaultValue: rawDefault === "true",
      };
    }
    const num = Number(rawDefault);
    if (!Number.isNaN(num) && /^-?\d+(\.\d+)?$/.test(rawDefault)) {
      return {
        key,
        label: formatParamLabel(key),
        type: "number",
        defaultValue: num,
      };
    }
    if (/^["'].*["']$/.test(rawDefault)) {
      return {
        key,
        label: formatParamLabel(key),
        type: "text",
        defaultValue: rawDefault.slice(1, -1),
      };
    }
  }

  if (new RegExp(`Number\\(\\s*params\\.${escaped}`).test(code)) {
    return { key, label: formatParamLabel(key), type: "number", defaultValue: 1 };
  }
  if (new RegExp(`Boolean\\(\\s*params\\.${escaped}`).test(code)) {
    return { key, label: formatParamLabel(key), type: "boolean", defaultValue: false };
  }

  return { key, label: formatParamLabel(key), type: "text", defaultValue: "" };
}

function formatParamLabel(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .replace(/^\w/, (c) => c.toUpperCase());
}

/**
 * Inspects a SceneNodeConfig (and its codeOverride) to surface only the
 * editable features actually present (animations, theme tokens, parameters).
 */
export function detectSceneCodeFeatures(
  config: SceneNodeConfig,
  fallbackSchema: SceneParamField[] = [],
): DetectedSceneFeatures {
  const code = config.codeOverride?.trim() ?? "";
  const hasCode = code.length > 0;

  const usedThemeTokens: Array<"bg" | "surface" | "accent" | "text"> = [];
  if (hasCode) {
    for (const [paramName, token] of Object.entries(THEME_TOKEN_MAP)) {
      if (new RegExp(`params\\.${paramName}\\b`).test(code)) {
        usedThemeTokens.push(token);
      }
    }
  } else if (config.blocks.length > 0) {
    usedThemeTokens.push("bg", "surface", "accent", "text");
  }

  const hasConfiguredAnim =
    (config.animationIn && config.animationIn.kind !== "none") ||
    (config.animationOut && config.animationOut.kind !== "none");
  const hasCodeTime = hasCode && /\b(t|duration|Math\.sin|Math\.cos)\b/.test(code);
  const hasAnimation = Boolean(hasConfiguredAnim || hasCodeTime);

  const baseSchema = config.paramsSchema.length > 0 ? config.paramsSchema : fallbackSchema;
  const params: SceneParamField[] = [...baseSchema];
  const seen = new Set(params.map((p) => p.key));

  if (hasCode) {
    const matches = code.matchAll(/params\.([a-zA-Z_$][a-zA-Z0-9_$]*)/g);
    for (const match of matches) {
      const key = match[1];
      if (!key || key in THEME_TOKEN_MAP || seen.has(key)) continue;
      seen.add(key);
      params.push(inferParamField(key, code));
    }
  }

  return {
    hasCode,
    hasAnimation,
    usedThemeTokens,
    params,
  };
}
