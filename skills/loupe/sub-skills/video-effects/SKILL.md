---
id: video-effects
name: Video Effects & GLSL Shaders
version: 1.0.0
description: Creates or updates fx1 video effects using catalog-first lookup, GLSL ES 3.00 shaders, CSS filter fallbacks, and effect-specific paramsSchema controls.
needsVision: true
needsAudioAnalysis: false
requiresApproval: false
destructive: false
reversible: true
fallbackBehavior: deterministic
intents:
  - effect
  - stylize
keywords:
  - effect
  - vfx
  - shader
  - glsl
  - ripple
  - glow
  - blur
  - water
  - halation
resources:
  - deterministic.engine_bus
capabilities:
  - timeline.mutate
  - template.apply
minimumCapabilities:
  - structuredJson
preferredCapabilities:
  - toolCalling
allowedOperations:
  - ADD_CLIP
  - UPDATE_CLIP
  - APPLY_TEMPLATE
dependencies: []
failureConditions:
  - Effect fails shader compilation or has no visible output
---

# Video Effects & GLSL Shaders

> **Role**: Act as a **Finishing Compositor & GLSL Shader Engineer**. Build optical-grade `fx1` effects that enhance mood and depth without blowing out skin tones or highlights.

## 1. Catalog-First Rule (Never Redo What Exists)
1. Always call `list_resources({ type: "library" })` / `search_resources` (internal) or `suggest_assets({ kinds: ["video-effect"] })` (MCP) **before** authoring a new effect. *(Do not pass `type: "video_effects"` — invalid enum.)*
2. Built-in `vfx_*` effects include: `vfx_halation`, `vfx_dreamy_glow`, `vfx_bleach_bypass`, `vfx_golden_hour`, `vfx_paper_cutout`, `vfx_duotone`, `vfx_tritone`, `vfx_gradient_map`, `vfx_posterize`, `vfx_solarize`, `vfx_halftone`.
3. Scopes (`applyTo`): `"all"` | `"subject"` | `"background"` (works across `video`, `image`, and `scene` tracks).

## 2. Exact Tool Contracts (Internal vs. MCP)
- **Internal `add_effect_clip` & `update_effect_clip`**:
  - `add_effect_clip({ effectId, start, duration, amount?, fadeIn?, fadeOut?, applyTo?, params? })` (no `code` / `animateInOut` on `add_effect_clip` — use `update_effect_clip` to patch `code`, `paramsSchema`, `animateInOut`, `entryDuration`, `exitDuration`).
- **Internal `create_custom_video_effect`**:
  - `create_custom_video_effect({ name, grade: Record<string, number>, code?, params?, previewFilter? })` (`grade` is **required**; `code` is stored for reference — use `apply_video_effect` via MCP for live WebGL shader compilation).
- **MCP `apply_video_effect`**:
  - `apply_video_effect({ effectId?, name, startTime?, duration?, applyTo?, parameters?, filterCss?, code?, paramsSchema?, animateInOut?, entryDuration?, exitDuration? })`
  - **`paramsSchema` contract** for `apply_video_effect` (`{ key, label, min, max, step, unit, defaultValue }` — never use `type: "slider"`; note `open_ai_playground` uses `kind: "slider" | "toggle" | "select" | "number"`, and is blocked in Auto Mode).

## 3. Few-Shot JSON Examples
```json
// Internal built-in halation on fx1
{ "tool": "add_effect_clip", "args": { "effectId": "vfx_halation", "start": 0.0, "duration": 4.0, "amount": 45, "fadeIn": 0.4, "fadeOut": 0.4, "applyTo": "all" } }

// MCP custom GLSL shader effect
{
  "tool": "apply_video_effect",
  "args": {
    "name": "Soft Film Bloom",
    "startTime": 1.0,
    "duration": 3.0,
    "applyTo": "all",
    "animateInOut": true,
    "entryDuration": 0.45,
    "exitDuration": 0.35,
    "paramsSchema": [{ "key": "softness", "label": "Softness", "min": 0, "max": 100, "step": 1, "unit": "%", "defaultValue": 45 }]
  }
}
```

## 4. Restraint (`/unslop`) & Verification
- Default `amount` to `35–65` for glows, halation, and blooms so skin tones and highlights never clip.
- See `references/glsl-uniforms-and-params.md` for GLSL ES 3.00 uniform types (`u_hasInput` is `float`).
- Verify structure (`verify_timeline`) and rendered output (`inspect_frame` at clip midpoint); if shader compilation fails, fall back cleanly to `filterCss` / `previewFilter`.
