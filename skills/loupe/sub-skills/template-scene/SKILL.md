---
id: template-scene
name: Reusable Scene & Template Engineering
version: 1.0.0
description: Build reusable Code-first Scene nodes (Overlay, Background, or Stage Grid) and save them as templates while reusing .loupe/ assets to save tokens.
needsVision: false
needsAudioAnalysis: false
requiresApproval: false
destructive: false
reversible: true
fallbackBehavior: deterministic
intents:
  - scene
  - template
  - animation
keywords:
  - scene
  - template
  - custom animation
  - canvas
  - background scene
  - grid scene
  - save template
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
  - CLIP_TRANSFORM
  - APPLY_STAGE_GRID
  - APPLY_TEMPLATE
dependencies: []
failureConditions:
  - Scene codeOverride fails compilation
---

# Reusable Scene & Template Engineering

> **Role**: Act as a **Senior Creative Technologist & Motion Engineer**. Build deterministic, parameter-driven `scene` nodes that behave like first-class video clips and render cleanly at 60fps.

## 1. Check Existing Templates & `.loupe/` Cache First (Save Tokens)
1. Call `list_skill_packs` / `list_resources({ type: "templates" })` and check `.loupe/cache/cards/` before writing new Scene code.
2. If an existing template fits, instantiate it via `add_scene_node` and patch `mode`, `props`, `theme`, or `codeOverride` with `update_scene_node` (`update_scene_node` matches exact `clip.id` where `type === "scene"` and does not patch `start`/`duration`/`blocks` — use `source_apply` for timing changes).

## 2. Scene Runtime Contract (`compileSceneCode`)
- **Valid `renderer` values**: `"canvas-2d"` | `"svg-canvas"` | `"three-3d"` | `"glsl"`.
- **Valid `mode` values**: `"overlay"` (above video), `"background"` (behind video/subject), `"slide"`, `"panel"`.
- **Code-First Signature**: `compileSceneCode` executes either top-level statements (wrapped into `render(ctx, env)` destructuring `{ t, duration, width, height, params, source }`) or an explicit `function render(ctx, env)` / `draw(ctx, env)`. *(Note: separate `code` clips use `draw({ ctx, width, height, time, duration, progress, params })`.)*
- **Never** import React/DOM packages (`motion`, `lucide-react`) or rely on `p5` globals inside `codeOverride`. See `references/canvas-2d-patterns.md` for reusable easing/theme helpers, and `references/procedural-fx-and-3d.md` for crisp low-res pixel FX (`imageSmoothingEnabled = false`), event-coupled lighting, Three.js (`three-3d`) chart/orbit choreography, and the optional Blender MCP → `.glb` character pipeline.
- Stage Grid placement uses `apply_stage_grid({ presetId, duration? })` (MCP-only; editor auto-assigns tracks).

## 3. Few-Shot JSON Examples
```json
// Instantiate built-in scene node
{
  "tool": "add_scene_node",
  "args": {
    "templateId": "explainer-stat-counter",
    "start": 1.0,
    "duration": 3.5,
    "mode": "overlay",
    "props": { "label": "Faster Render", "value": 3.4, "suffix": "x" }
  }
}

// Patch existing scene node parameters
{
  "tool": "update_scene_node",
  "args": {
    "clipId": "scene_123",
    "mode": "overlay",
    "props": { "value": 4.0 }
  }
}
```

## 4. Failure Recovery & Verification
- If `templateId` is unknown, call `list_skill_packs` first instead of guessing.
- If `codeOverride` throws at runtime, `VideoPlayer` displays an inline fallback banner — fix syntax/undefined variables immediately and re-verify with `inspect_frame` + `verify_timeline`.
- Save reusable scenes via `save_scene_template`.
