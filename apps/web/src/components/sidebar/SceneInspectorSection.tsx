import React, { useMemo, useState } from "react";
import { BookmarkPlus, Code2, Palette, RotateCcw, Sparkles } from "lucide-react";
import { detectSceneCodeFeatures } from "@/lib/scene/scene-code-features";
import { compileSceneCode } from "@/lib/scene/scene-renderers";
import { skillPackRegistry } from "@/lib/skills/skill-pack-registry";
import type { SceneNodeConfig, TimelineClip } from "@/types/editor";

interface SceneInspectorSectionProps {
  clip: TimelineClip;
  onUpdateClip: (id: string, updates: Partial<TimelineClip>) => void;
  onRequestAi?: (prompt: string) => void;
}

const ANIM_IN_KINDS = ["none", "fade", "pop", "slide-up", "slide-left", "draw"] as const;
const ANIM_OUT_KINDS = ["none", "fade", "pop", "slide-down"] as const;

export const SceneInspectorSection: React.FC<SceneInspectorSectionProps> = ({
  clip,
  onUpdateClip,
  onRequestAi,
}) => {
  const [savedNotice, setSavedNotice] = useState(false);
  const config = clip.sceneConfig;

  const fallbackSchema = useMemo(() => {
    if (!config) return [];
    return skillPackRegistry.getTemplate(config.templateRef.templateId)?.config.paramsSchema ?? [];
  }, [config]);

  const detected = useMemo(
    () => (config ? detectSceneCodeFeatures(config, fallbackSchema) : null),
    [config, fallbackSchema]
  );

  const codeError = useMemo(() => {
    if (!config?.codeOverride?.trim() || config.renderer === "glsl") return null;
    return compileSceneCode(config.codeOverride).error;
  }, [config?.codeOverride, config?.renderer]);

  if (!config || !detected) return null;

  const pack = skillPackRegistry.getPack(config.templateRef.skillId);
  const palettes = pack?.palettes ?? [];

  const updateConfig = (patch: Partial<SceneNodeConfig>) => {
    onUpdateClip(clip.id, {
      sceneConfig: {
        ...config,
        ...patch,
      },
    });
  };

  const handleSaveTemplate = () => {
    const id = `user-${clip.id.replace(/[^a-z0-9-_]/gi, "-").toLowerCase()}-${Date.now().toString(36)}`;
    skillPackRegistry.saveUserTemplate({
      id,
      skillId: config.templateRef.skillId || "custom",
      version: config.templateRef.templateVersion || 1,
      name: `${clip.name} Template`,
      category: "custom",
      description: `Saved from scene clip "${clip.name}"`,
      tags: ["custom", config.renderer, config.mode],
      config,
      source: "user",
    });
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 1800);
  };

  return (
    <div className="space-y-3">
      {/* Code-First Scene Card */}
      <div className="rounded-xl bg-[#16171d] border border-[#24252d] p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <Code2 className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
            <span className="text-xs font-semibold text-zinc-100 truncate">
              Scene Code ({config.renderer})
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {config.codeOverride && (
              <button
                type="button"
                onClick={() => updateConfig({ codeOverride: undefined })}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 transition"
                title="Clear custom code"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleSaveTemplate}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-800/80 px-2.5 py-1 text-[11px] font-medium text-zinc-100 hover:bg-zinc-700 transition"
            >
              <BookmarkPlus className="w-3.5 h-3.5 text-indigo-400" />
              <span>{savedNotice ? "Saved" : "Save"}</span>
            </button>
            {onRequestAi && (
              <button
                type="button"
                onClick={() =>
                  onRequestAi(
                    `Customize scene clip "${clip.name}" (id: ${clip.id}) — update its code, colors, or animations while keeping it clean and editable.`
                  )
                }
                className="inline-flex items-center gap-1 rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-2.5 py-1 text-[11px] font-medium text-indigo-200 hover:bg-indigo-500/25 transition"
                title="Send this scene to AI to customize"
              >
                <Sparkles className="w-3 h-3" />
                <span>AI Edit</span>
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1 rounded-lg bg-zinc-900/80 p-1">
          {(["overlay", "background"] as const).map((role) => {
            const isActive =
              role === "background" ? config.mode === "background" : config.mode !== "background";
            return (
              <button
                key={role}
                type="button"
                onClick={() => updateConfig({ mode: role })}
                className={`flex-1 rounded-md py-1 text-[11px] font-medium capitalize transition ${
                  isActive
                    ? "bg-[#282a35] text-white border border-zinc-600 shadow-xs"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {role === "background" ? "Background Layer" : "Overlay Layer"}
              </button>
            );
          })}
        </div>

        <textarea
          rows={9}
          spellCheck={false}
          placeholder="// render(ctx, { t, duration, width, height, params, source }) or inline ctx.* drawing code"
          value={config.codeOverride ?? ""}
          onChange={(e) => updateConfig({ codeOverride: e.target.value })}
          className="w-full rounded-lg bg-[#0d0e12] border border-[#24252d] p-2.5 font-mono text-[11px] leading-relaxed text-zinc-100 focus:outline-none focus:border-indigo-500/50"
        />
        {codeError && (
          <div className="rounded-md bg-red-950/50 border border-red-500/40 px-2.5 py-1.5 font-mono text-[10.5px] text-red-300">
            {codeError}
          </div>
        )}
      </div>

      {/* Detected Style / Theme Tokens (only when used by code or template) */}
      {detected.usedThemeTokens.length > 0 && (
        <div className="rounded-xl bg-[#16171d] border border-[#24252d] p-3 space-y-2.5">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
            <Palette className="w-3.5 h-3.5 text-amber-400" />
            <span>Detected Style</span>
          </div>
          {palettes.length > 0 && (
            <select
              value={config.theme.paletteId ?? ""}
              onChange={(e) => {
                const chosen = palettes.find((p) => p.id === e.target.value);
                if (chosen) updateConfig({ theme: { ...chosen.theme } });
              }}
              className="w-full rounded-lg bg-zinc-900 border border-zinc-800 px-2.5 py-1.5 text-xs text-zinc-200"
            >
              <option value="">Custom Palette</option>
              {palettes.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}
          <div className="grid grid-cols-4 gap-2">
            {detected.usedThemeTokens.map((key) => (
              <label key={key} className="flex flex-col items-center gap-1 text-[10px] text-zinc-400 uppercase">
                <input
                  type="color"
                  value={config.theme[key] ?? "#09090b"}
                  onChange={(e) =>
                    updateConfig({
                      theme: { ...config.theme, paletteId: undefined, [key]: e.target.value },
                    })
                  }
                  className="h-7 w-full rounded cursor-pointer bg-transparent border border-zinc-700"
                />
                <span>{key}</span>
              </label>
            ))}
          </div>
        </div>
      )}

      {/* Detected Animation Envelope (only when animation is present/configured) */}
      {detected.hasAnimation && (
        <div className="rounded-xl bg-[#16171d] border border-[#24252d] p-3 space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            <span>Detected Animation</span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <label className="block text-[10px] font-medium text-zinc-400 uppercase">In</label>
              <select
                value={config.animationIn?.kind ?? "none"}
                onChange={(e) =>
                  updateConfig({
                    animationIn: {
                      easing: config.animationIn?.easing ?? "ease-out",
                      duration: config.animationIn?.duration ?? 0.35,
                      kind: e.target.value as (typeof ANIM_IN_KINDS)[number],
                    },
                  })
                }
                className="w-full rounded-lg bg-zinc-900 border border-zinc-800 px-2 py-1 text-xs text-zinc-200"
              >
                {ANIM_IN_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="block text-[10px] font-medium text-zinc-400 uppercase">Out</label>
              <select
                value={config.animationOut?.kind ?? "none"}
                onChange={(e) =>
                  updateConfig({
                    animationOut: {
                      easing: config.animationOut?.easing ?? "ease-in",
                      duration: config.animationOut?.duration ?? 0.3,
                      kind: e.target.value as (typeof ANIM_OUT_KINDS)[number],
                    },
                  })
                }
                className="w-full rounded-lg bg-zinc-900 border border-zinc-800 px-2 py-1 text-xs text-zinc-200"
              >
                {ANIM_OUT_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      )}

      {/* Detected Parameters (auto-extracted from code params.* or template schema) */}
      {detected.params.length > 0 && (
        <div className="rounded-xl bg-[#16171d] border border-[#24252d] p-3 space-y-2.5">
          <div className="text-xs font-semibold text-zinc-200">Detected Parameters</div>
          {detected.params.map((field) => {
            const value = config.props[field.key] ?? field.defaultValue;
            const setProp = (nextVal: unknown) =>
              updateConfig({ props: { ...config.props, [field.key]: nextVal } });

            return (
              <div key={field.key} className="space-y-1">
                <label className="block text-[11px] font-medium text-zinc-400">
                  {field.label}
                </label>
                {field.type === "textarea" ? (
                  <textarea
                    rows={3}
                    value={String(value ?? "")}
                    onChange={(e) => setProp(e.target.value)}
                    className="w-full rounded-lg bg-zinc-900 border border-zinc-800 px-2.5 py-1.5 text-xs text-zinc-100"
                  />
                ) : field.type === "number" ? (
                  <input
                    type="number"
                    min={field.min}
                    max={field.max}
                    step={field.step ?? 1}
                    value={Number(value ?? 0)}
                    onChange={(e) => setProp(Number(e.target.value))}
                    className="w-full rounded-lg bg-zinc-900 border border-zinc-800 px-2.5 py-1.5 text-xs text-zinc-100"
                  />
                ) : field.type === "boolean" ? (
                  <input
                    type="checkbox"
                    checked={Boolean(value)}
                    onChange={(e) => setProp(e.target.checked)}
                    className="rounded border-zinc-700 bg-zinc-900"
                  />
                ) : field.type === "select" && field.options ? (
                  <select
                    value={String(value ?? "")}
                    onChange={(e) => setProp(e.target.value)}
                    className="w-full rounded-lg bg-zinc-900 border border-zinc-800 px-2.5 py-1.5 text-xs text-zinc-100"
                  >
                    {field.options.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type={field.type === "color" ? "color" : "text"}
                    value={String(value ?? "")}
                    onChange={(e) => setProp(e.target.value)}
                    className="w-full rounded-lg bg-zinc-900 border border-zinc-800 px-2.5 py-1.5 text-xs text-zinc-100"
                  />
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
