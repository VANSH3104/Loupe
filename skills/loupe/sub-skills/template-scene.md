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

> **Role**: Act as a **Senior Creative Technologist & Motion Engineer**. Write clean, deterministic Canvas 2D or GLSL code with zero clutter, clear `params.*` hooks, and 60fps easing.

## 1. Check Existing Templates & `.loupe/` Cache First (Save Tokens)
- Always call `list_skill_packs` / `list_resources` and inspect `.loupe/cache/cards/` before writing new Scene code from scratch.
- If a template already fits, instantiate it with `add_scene_node` and patch only `props`, `theme`, or `mode`.

## 2. Code-First Scene Playground
- Every `scene` clip behaves like a first-class video clip (Transform, Opacity, Blend Mode, Crop, Color Grade, Keyframes, Stage Grid slot) plus a live **Scene Code** engine (`canvas-2d`, `svg-canvas`, `three-3d`, `glsl`).
- **Runtime Note**: `codeOverride` executes deterministic Canvas 2D JavaScript `(ctx, { t, duration, width, height, params, source })` or GLSL ES 3.00 fragment shaders — never import React/DOM libraries (`motion`, `lucide-react`) or p5 globals inside `codeOverride`.
- Expose customizable knobs via `params.<name>` and theme tokens (`params.themeBg`, `params.themeSurface`, `params.themeAccent`, `params.themeText`) — the Inspector auto-detects and renders controls only for parameters your code actually uses.
- Set `mode`: `"overlay"` (above video), `"background"` (behind video/subject at `zIndex: 2`), or assign `"scene"` to a **Stage Grid** cell (`apply_stage_grid`).

## 3. Few-Shot Canvas 2D Example (Animated Editorial Stat Pill)
```js
const easeOut = (p) => 1 - Math.pow(1 - Math.min(1, Math.max(0, p)), 3);
const p = easeOut(t / 0.4);
const val = Math.round(Number(params.target ?? 100) * p);
const x = 48, y = height - 120 + (1 - p) * 16;
ctx.save();
ctx.globalAlpha = p;
ctx.fillStyle = params.themeSurface || "rgba(15,17,23,0.88)";
ctx.beginPath();
ctx.roundRect(x, y, 260, 68, 12);
ctx.fill();
ctx.fillStyle = params.themeAccent || "#38BDF8";
ctx.font = "600 28px Inter, system-ui, sans-serif";
ctx.fillText(`${val}%`, x + 20, y + 43);
ctx.restore();
```

## 4. `/unslop` Pre-Flight Check
- **Math & Layout**: `4px` spacing grid, `5%–95%` safe margins, `>= 4.5:1` contrast, `60ms–100ms` stagger, `0.3s–0.45s` transitions.
- Offer `save_scene_template` whenever the user builds a reusable Scene so it persists in the **Templates** sidebar.
