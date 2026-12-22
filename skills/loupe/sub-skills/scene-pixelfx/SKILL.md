---
id: scene-pixelfx
name: Pixel-Art Procedural FX Scene
version: 1.0.0
description: Builds crisp low-resolution procedural pixel-art weather, lightning, rain, sparks, and retro atmosphere scenes with nearest-neighbor upscaling and event-coupled lighting on Loupe's "scene" track.
needsVision: false
needsAudioAnalysis: false
requiresApproval: false
destructive: false
reversible: true
fallbackBehavior: deterministic
intents:
  - scene
  - effect
  - animation
keywords:
  - pixelfx
  - pixel art
  - rain
  - storm
  - lightning
  - sparks
  - retro fx
  - 8-bit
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

# Pixel-Art Procedural FX Scene

> **Role**: Act as a **Technical Pixel Artist & Game-Feel Engineer**. Build razor-sharp procedural weather, sparks, explosions, and atmospheric overlays using a true low-res pixel buffer and event-coupled lighting.

## 1. Core Pixel-Buffer Contract (pixelfx Pattern)
- Render into a **low-resolution offscreen canvas** (`320×180` for `16:9` or `180×320` for `9:16`) at integer pixel coordinates.
- Upscale to the main canvas with **nearest-neighbor filtering** so every pixel stays crisp:
  ```js
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(buf, 0, 0, width, height);
  ```
- **Deterministic seeding**: drive rain streaks, bolts, and sparks from `t` and a fixed `seed` hash — never unseeded `Math.random()` inside `render()`.

## 2. Dual Color + Light Coupling
- Separate ambient base geometry (night skyline, windows, street) from the emissive FX pass (lightning bolts, sparks, embers).
- When a flash event hits at exact timestamps (e.g., `T1 = 3.0s`, `T2 = 3.3s`), **simultaneously brighten affected scene surfaces** (windows, ground reflections, rim edges) and let them decay cleanly back to dark.
- Pair visual strikes with **separate layered SFX** (see `sound-design-sfx`: sharp `crack` at exact flash frame `T1`, delayed decaying `rumble`).

## 3. Loupe Execution Contract
- Use `add_scene_node` with `renderer: "canvas-2d"` and `mode: "background" | "overlay" | "slide"`.
- Full offscreen buffer helper patterns live in `template-scene` `references/procedural-fx-and-3d.md`.
- **Few-shot example**:
```json
{
  "tool": "add_scene_node",
  "args": {
    "templateId": "story-beat-card",
    "start": 0.0,
    "duration": 10.0,
    "mode": "background",
    "props": {
      "headline": "Night Storm",
      "subline": "320x180 crisp pixel FX"
    }
  }
}
```
*(Replace with a custom `codeOverride` implementing the offscreen `320×180` buffer + `imageSmoothingEnabled = false` upscale.)*

## 4. Verification
- Run `inspect_frame` right **before** (`T1 - 0.1s`), **on** (`T1`), and **after** (`T1 + 0.25s`) the flash event to verify crisp nearest-neighbor pixels and lit-window coupling.
- Run `verify_timeline` and save reusable FX scenes with `save_scene_template`.
