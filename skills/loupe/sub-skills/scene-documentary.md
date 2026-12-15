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

## 1. Template Primitives & Palettes (Save Tokens)
Call `list_skill_packs` first and reuse built-in templates (`doc-options-card`, `doc-archive-mark`, `doc-icon-grid`, `doc-pill-headline`, `doc-cutout-scene`, `doc-depth-ruler`, `3d-depth-dive`, `rea-clock-callout`) and palettes (`sepia-archive`, `abyssal-blue`).

## 2. Word-Anchored Beats & Code-First Overlays
1. Call `transcribe` first so `CaptionCue.words` timestamps exist, then bind beat anchors (e.g., `"c1:twilight>"`) with `0.45s` beat windows (`0.35s` `slide-up` `ease-out` entrance, `0.25s` `fade` `ease-in` exit).
2. Custom `codeOverride` runs deterministic Canvas 2D `(ctx, { t, duration, width, height, params, source })` or GLSL ES 3.00 — never import React/DOM libraries (`motion`, `lucide-react`) inside `codeOverride`.
3. **Editorial `/unslop` Placement**: Keep overlay cards out of subject center (`x: 6%`, `y: 14%` or lower-third), enforce `>= 4.5:1` contrast (e.g. `#f4efe4` surface with `#1c1917` text and `#dc2626` accent), and use fixed-width / `tabular-nums` alignment on `doc-depth-ruler`.
4. Note: `update_scene_node` patches `mode`, `props`, `theme`, `codeOverride`; inspect `inspect_frame` and save reusable results with `save_scene_template`.
