---
id: scene-animation
name: Animated Story, 2D, 3D & PPT Scene Flow
version: 1.0.0
description: Builds 15s/30s animated stories, 2D explainers, PPT motion decks, 3D showcases, and social quote cards using the micro hero's journey beat table on Loupe's "scene" track.
needsVision: false
needsAudioAnalysis: false
requiresApproval: false
destructive: false
reversible: true
fallbackBehavior: deterministic
intents:
  - animation
  - scene
  - presentation
keywords:
  - animation
  - story
  - explainer
  - whiteboard
  - ppt
  - slide
  - 3d
  - showcase
  - podcast
  - quote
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
  - APPLY_STAGE_GRID
  - APPLY_TEMPLATE
dependencies: []
failureConditions: []
---

# Animated Story, 2D, 3D & PPT Scene Flow

> **Role**: Act as a **Motion Graphics Director**. Structure every narrative into crisp visual beats with editorial typography, intentional negative space, and 60fps easing.

## 1. Story Beat Table
Map beats to exact timeline seconds: **Hook -> Heartbreak -> Promise -> Grind -> Win -> Payoff** (`1.0s–2.5s` per beat, `4.0s` hold for dense slides).

## 2. Check Existing Templates First (Save Tokens)
Call `list_skill_packs` and reuse matching templates before writing custom `codeOverride`:
- `story-beat-card`, `explainer-step-diagram`, `explainer-stat-counter`, `ppt-bullet-slide`, `ppt-comparison-split`, `3d-orbit-showcase`, `social-quote-callout`.

## 3. Few-Shot Example & Code-First Execution
- **Example**: `add_scene_node({ templateId: "ppt-comparison-split", start: 4.0, duration: 4.0, mode: "slide", props: { title: "Before vs After", leftLabel: "Manual", rightLabel: "Automated" } })`
- `add_scene_node` / `update_scene_node` supports `mode: "overlay" | "slide" | "panel" | "background"`.
- Custom `codeOverride` runs deterministic Canvas 2D `(ctx, { t, duration, width, height, params, source })` or GLSL ES 3.00 fragment shaders — **never** import React/DOM packages (`motion`, `lucide-react`, `@base-ui/react`) inside `codeOverride`.
- **Visual & Motion Discipline**: `4px` spacing grid (`16px–24px` card padding), max 2 weights (`400`/`500`/`600`), `>= 4.5:1` contrast, `tabular-nums` for `explainer-stat-counter`, `0.35s` `ease-out`/`expo-out` entrance, `0.25s` `ease-in` exit, and `60ms–100ms` stagger between bullets.
- Verify with `inspect_frame` and save reusable custom scenes with `save_scene_template`.
