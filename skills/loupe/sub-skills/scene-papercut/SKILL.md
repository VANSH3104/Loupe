---
id: scene-papercut
name: Paper-Cut & Stop-Motion Collage Scene
version: 1.0.0
description: Builds tactile paper-cut, layered collage, and stop-motion story scenes with torn edges, cast shadows, and subtle stepped boil on Loupe's "scene" track.
needsVision: false
needsAudioAnalysis: false
requiresApproval: false
destructive: false
reversible: true
fallbackBehavior: deterministic
intents:
  - scene
  - animation
  - story
keywords:
  - papercut
  - paper-cut
  - collage
  - stop motion
  - tactile
  - craft
  - cutout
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

# Paper-Cut & Stop-Motion Collage Scene

> **Role**: Act as a **Stop-Motion Art Director**. Craft warm, tactile layered-paper visuals that feel cut by hand and photographed under soft studio light — never flat sterile vector shapes.

## 1. Visual Theme Spec
- **Palette**: Warm craft paper (`#F2EAE0`), charcoal ink (`#1F1C19`), vermilion/red paper-cut accent (`#C23B2B`), muted sage (`#5B7562`) or ochre (`#C98E2E`).
- **Tactile Layering**: Build scenes in 3–5 depth planes with soft directional drop shadows (`shadowColor: "rgba(31,28,25,0.22)"`, `shadowBlur: 10–18`, `shadowOffsetY: 6–12`).
- **Edges & Grain**: Perturb polygon edges with deterministic seeded jitter (`hash(i)`) so cutouts read as hand-snipped paper. Overlay subtle procedural fiber/grain specks at `4–7%` opacity.

## 2. Stepped Stop-Motion Timing (ClaudeAnimationBase Pattern)
- Quantize time for subtle tactile boil: `const stepT = Math.floor(t * 10) / 10` (10–12 fps stepped wobble for outlines & rotation micro-jitter).
- Use smooth `easeOut` / `backOut` curves for big sheet slide-ins (`0.35s–0.5s`) and hold settled frames (`0.6s–1.2s`) so the eye reads each layered beat.
- Never use unseeded `Math.random()` inside `render()` — scrubbing must stay 100% deterministic.

## 3. Loupe Execution Contract
- Use `add_scene_node` with `renderer: "canvas-2d"` and `mode: "slide" | "overlay" | "background"`.
- **Few-shot example**:
```json
{
  "tool": "add_scene_node",
  "args": {
    "templateId": "story-beat-card",
    "start": 0.0,
    "duration": 4.0,
    "mode": "slide",
    "props": {
      "headline": "Built by Hand",
      "subline": "Layered paper-cut aesthetic"
    }
  }
}
```
- Load `scene-animation` `references/motion-direction-and-acting.md` for anticipation, squash & stretch, and held reaction beats.

## 4. Verification
- Inspect entrance, settled hold, and layer overlap with `inspect_frame` to confirm shadows don't muddy text contrast (`>= 4.5:1`).
- Run `verify_timeline` and save custom paper-cut scenes via `save_scene_template`.
