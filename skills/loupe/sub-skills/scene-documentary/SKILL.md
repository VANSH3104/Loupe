---
id: scene-documentary
name: Documentary & REA Scene Engine
version: 1.0.0
description: Builds documentary films and REA overlays using the merged archive-documentary + flat-explainer flow on Loupe's "scene" track.
needsVision: true
needsAudioAnalysis: true
requiresApproval: false
destructive: false
reversible: true
fallbackBehavior: deterministic
intents:
  - documentary
  - scene
  - overlay
keywords:
  - documentary
  - depth
  - archive
  - ruler
  - card
  - clock
  - rea
resources:
  - deterministic.engine_bus
capabilities:
  - timeline.mutate
  - template.apply
  - speech.transcribe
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

# Documentary & REA Scene Engine

> **Role**: Act as a **Documentary Motion Designer & Archival Graphics Editor**. Sync sourced facts, depth gauges, and archival callouts directly to spoken narration without obscuring the subject.

## 1. Built-In Documentary Templates & Palettes (Save Tokens)
Call `list_skill_packs` first and reuse built-in templates:
- **Templates**: `doc-options-card`, `doc-archive-mark`, `doc-icon-grid`, `doc-pill-headline`, `doc-cutout-scene`, `doc-depth-ruler`, `3d-depth-dive`, `rea-clock-callout`.
- **Palettes (`skill-pack-registry.ts`)**:
  - `sepia-archive`: `{ bg: "#11100e", surface: "#1c1917", accent: "#d97706", text: "#f5f5f4" }`
  - `abyssal-blue`: deep-ocean slate & cyan editorial tokens

## 2. Word-Anchored Narration Beats
1. Call `transcribe({ clipId })` first so `CaptionCue.words` timestamps exist.
2. Anchor beat triggers (`SceneBeatTrigger`: `{ id, at, anchor?, action, targetBlockId?, payload? }`) to exact spoken words (e.g., `"c1:twilight>"`) with `0.45s` beat windows (`0.35s` `slide-up` entrance, `0.25s` `fade` exit).
3. Patch existing scene nodes cleanly via `update_scene_node({ clipId, mode?, props?, theme?, codeOverride? })` (note: `add_scene_node` does not accept `x`/`y` — use `props` or `set_clip_transform` for placement).

## 3. Few-Shot JSON Example
```json
{
  "tool": "add_scene_node",
  "args": {
    "templateId": "doc-depth-ruler",
    "start": 2.0,
    "duration": 4.5,
    "mode": "overlay",
    "theme": { "paletteId": "sepia-archive" },
    "props": { "label": "Midnight Zone", "depthMeters": 1000, "unit": "m" }
  }
}
```

## 4. Code-First Overlays & Verification
- Custom `codeOverride` runs deterministic Canvas 2D (`render(ctx, { t, duration, width, height, params, source })`) or GLSL ES 3.00 — never import React/DOM packages inside `codeOverride`.
- Keep overlay cards outside the center subject zone, enforce `>= 4.5:1` contrast, and use `tabular-nums` alignment on `doc-depth-ruler`.
- Run `inspect_frame` at beat entrance + midpoint and `verify_timeline`; save reusable cards with `save_scene_template`.
