---
id: scene-isometric
name: Isometric Infographic & Diagram Scene
version: 1.0.0
description: Builds axonometric/isometric system explainers, network flows, and camera-guided step diagrams on Loupe's "scene" track with readable labels during every move.
needsVision: false
needsAudioAnalysis: false
requiresApproval: false
destructive: false
reversible: true
fallbackBehavior: deterministic
intents:
  - scene
  - animation
  - explainer
  - diagram
keywords:
  - isometric
  - infographic
  - diagram
  - architecture
  - system flow
  - map explainer
  - step by step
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
failureConditions: []
---

# Isometric Infographic & Diagram Scene

> **Role**: Act as a **Technical Illustrator & Information Designer**. Turn complex systems (networks, pipelines, logistics, software flows) into clean axonometric diagrams where the camera guides attention and labels stay readable during every move.

## 1. Visual Theme Spec
- **Palette**: Warm drafting off-white (`#F6F4EE`) or deep slate (`#0F141B`) ground; 3-plane shaded isometric blocks (top `+12%`, left base, right `-16%`); **one** primary accent (`#2563EB` or `#D97706`) for active data pulses.
- **Geometry**: Consistent `30°` axonometric projection (`isoX = (x - y) * 0.866`, `isoY = (x + y) * 0.5 - z`). Crisp `1px–1.5px` strokes, soft ground shadow ellipses.
- **Typography**: Clean grotesk (`Inter`), `400`/`600` weights, `tabular-nums`, `>= 4.5:1` contrast, `2–4` word node labels.

## 2. Camera & Readability Rules (Huashu + Opuscar Pattern)
- **Draw the rail first**: lay out the complete coordinate space and connecting paths before moving the camera.
- **Dwell on active steps**: transition smoothly (`0.45s–0.65s` `ease-in-out`) from node to node, then **hold `1.8s–2.5s`** on each step (minimum `3.0s` on dense middle steps).
- **Progressive dim**: keep the active node & packet path at `1.0` opacity; dim inactive nodes to `0.42–0.55`.
- **Keep labels legible mid-pan**: counter-scale or size labels so they stay crisp during zoom-outs and transitions.

## 3. Loupe Execution Contract
- Use `add_scene_node` with `renderer: "canvas-2d"` (or `"three-3d"` for orbiting block stacks) and `mode: "slide" | "overlay" | "background"`.
- Keep `codeOverride` pure deterministic JS (`function render(ctx, { t, duration, width, height, params })`); load `scene-animation` `references/motion-direction-and-acting.md` for storyboard-first pitching.
- **Few-shot example**:
```json
{
  "tool": "add_scene_node",
  "args": {
    "templateId": "explainer-step-diagram",
    "start": 0.0,
    "duration": 6.0,
    "mode": "slide",
    "props": {
      "title": "How a Request Travels",
      "steps": ["Phone", "Cell Tower", "Edge Server", "Response"]
    }
  }
}
```

## 4. Verification
- Check `inspect_frame` at each step dwell midpoint and mid-pan transition to confirm zero clipped labels and clean contrast.
- Run `verify_timeline` and save reusable diagrams with `save_scene_template`.
