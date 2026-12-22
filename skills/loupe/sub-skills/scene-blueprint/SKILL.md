---
id: scene-blueprint
name: Blueprint & Technical CAD Scene
version: 1.0.0
description: Builds technical CAD, architectural blueprint, and schematic callout scenes with grid ticks, hairline leaders, and tabular-nums specs on Loupe's "scene" track.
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
  - blueprint
  - cad
  - schematic
  - technical
  - engineering
  - spec sheet
  - drafting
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

# Blueprint & Technical CAD Scene

> **Role**: Act as a **Technical Illustrator & Systems Architect**. Present hardware, code architecture, or product specs like a crisp drafting sheet — precise, measurable, and calm.

## 1. Visual Theme Spec
- **Palette**: Classic drafting slate (`#0E1F33`) with chalk-white lines (`#E6EEF7`), or warm drafting vellum (`#F4F1EA`) with graphite ink (`#1E242B`). One crisp highlight (`#38BDF8` on slate or `#D9480F` on vellum) for active callout dimensions.
- **Line Hierarchy**: Minor grid (`0.5px`, `8–12%` opacity), major grid (`1px`, `18–22%` opacity), primary geometry (`1.5px–2px`), dimension/leader lines (`1px` with `4px` end ticks or tiny dot anchors).
- **Typography**: Clean sans or mono for spec values, always `tabular-nums`, concise labels (`"480 mm"`, `"12 ms"`, `"Layer 02"`).

## 2. Motion Choreography
- **Draft-on reveal**: stroke primary geometry sequentially (`setLineDash` + animated `lineDashOffset`, `0.45s–0.7s` `ease-out`).
- **Leader-line callouts**: animate anchor dot → angled hairline → short label (`80ms` stagger).
- **No bouncy gimmicks**: crisp mechanical `ease-out` (`cubic-bezier(0.22, 1, 0.36, 1)`) only.

## 3. Loupe Execution Contract
- Use `add_scene_node` with `renderer: "canvas-2d"` (or `"svg-canvas"`) and `mode: "slide" | "overlay" | "background"`.
- **Few-shot example**:
```json
{
  "tool": "add_scene_node",
  "args": {
    "templateId": "explainer-stat-counter",
    "start": 2.0,
    "duration": 3.5,
    "mode": "overlay",
    "props": {
      "label": "Latency",
      "value": 12,
      "suffix": " ms"
    }
  }
}
```
- Respect `5%–95%` safe bounds (`10%` top/bottom for `9:16`) so dimension ticks never clip.

## 4. Verification
- Inspect mid-draw frame and settled hold with `inspect_frame` for line sharpness and `>= 4.5:1` label contrast.
- Run `verify_timeline` and save reusable spec frames via `save_scene_template`.
