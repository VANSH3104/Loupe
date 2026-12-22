---
id: scene-ink-wash
name: Ink Wash & Watercolor Scene
version: 1.0.0
description: Builds calm, atmospheric Chinese ink wash and watercolor explainer scenes with organic brush bleed, warm rice-paper grounds, and restrained drift motion on Loupe's "scene" track.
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
  - ink wash
  - watercolor
  - brush
  - chinese ink
  - sumi
  - calm
  - poetic
  - calligraphy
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

# Ink Wash & Watercolor Scene

> **Role**: Act as an **Atmospheric Illustrator & Visual Poet**. Use generous negative space, layered translucent ink washes, and unhurried drift pacing so every beat breathes.

## 1. Visual Theme Spec
- **Palette**: Warm rice-paper ground (`#F5F0E6`), sumi charcoal washes (`#1C1B19` at `0.08–0.85` opacity), **one** seal-stamp accent in cinnabar red (`#A63429`) or muted jade (`#4F6F66`). Never use harsh `#000000` or saturated neons.
- **Brush & Wash Technique (`canvas-2d`)**: Stack 3–5 slightly offset translucent ellipses/bezier blobs (`globalAlpha: 0.08–0.18`) for soft watercolor bleed. Taper stroke widths along paths for brush-calligraphy lines.
- **Negative Space**: Leave `40%–55%` of the frame open paper; anchor focal elements with asymmetric balance.

## 2. Motion & Pacing
- Prefer slow, fluid easing (`0.6s–1.1s` `ease-out` ink bloom / reveal via animated clip mask or expanding soft wash).
- Use gentle ambient drift (`2–8px` horizontal mist movement) and avoid jarring bounces, hard flashes, or fast whip cuts.
- Use a calm 10–12 fps deterministic boil only on hero brush strokes; keep background washes stable.

## 3. Loupe Execution Contract
- Use `add_scene_node` with `renderer: "canvas-2d"` and `mode: "background" | "slide" | "overlay"`.
- **Few-shot example**:
```json
{
  "tool": "add_scene_node",
  "args": {
    "templateId": "story-beat-card",
    "start": 0.0,
    "duration": 5.0,
    "mode": "slide",
    "props": {
      "headline": "Still Water",
      "subline": "A quiet opening beat"
    }
  }
}
```
- Pair with quiet ambient audio or soft voiceover; run `verify_timeline` and check `inspect_frame` at bloom midpoint (`0.4s`) and settled hold (`2.5s`).

## 4. Verification
- Ensure foreground headlines maintain `>= 4.5:1` contrast over layered washes.
- Save reusable ink-wash backdrops or title cards via `save_scene_template`.
