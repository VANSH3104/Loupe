---
id: scene-editorial
name: Swiss Grid Editorial & Bold Launch Scene
version: 1.0.0
description: Builds Swiss-grid kinetic typography, crisp editorial slides, and high-contrast brutalist product-launch beats on Loupe's "scene" track.
needsVision: false
needsAudioAnalysis: false
requiresApproval: false
destructive: false
reversible: true
fallbackBehavior: deterministic
intents:
  - scene
  - animation
  - ad
  - presentation
keywords:
  - editorial
  - swiss grid
  - brutalist
  - kinetic type
  - launch card
  - minimal
  - typography scene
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

# Swiss Grid Editorial & Bold Launch Scene

> **Role**: Act as a **Swiss Typography & Launch Film Director**. Let stark hierarchy, disciplined grid alignment, hairline rules, and confident negative space carry the frame — zero gradients, zero glow spam.

## 1. Visual Theme Spec
- **Palette**: Crisp bone/white (`#FAFAFA`) with ink black (`#0E0E0E`), or pure dark (`#0D0D0D`) with alabaster (`#F4F4F2`). **One** sharp accent only (Swiss red `#E11D48`, cobalt `#1D4ED8`, or acid lime `#A3E635` on dark).
- **Layout Grid**: `4px` spacing unit, strict 12-column alignment, `1px` horizontal hairline dividers, `16px–24px` generous padding, `40%–60%` open space.
- **Typography**: Max 2 weights (`400`/`600`), tight tracking (`-0.02em` to `-0.04em`) on oversized headlines, sentence case, `tabular-nums` for numbers/dates. Never center-stack everything by default — prefer crisp left-aligned anchors.

## 2. Motion Choreography
- **Masked wipe entrances**: clip-rect reveal from baseline up (`0.3s–0.4s`, crisp `ease-out`) instead of floaty fades.
- **Stagger discipline**: `60ms–90ms` between kicker → headline → hairline rule → supporting number.
- **Clean exits**: swift `0.22s–0.3s` `ease-in` exit or hard cut right on the beat.

## 3. Loupe Execution Contract
- Use `add_scene_node` with `renderer: "canvas-2d"` and `mode: "slide" | "panel" | "overlay"`.
- **Few-shot example**:
```json
{
  "tool": "add_scene_node",
  "args": {
    "templateId": "ppt-comparison-split",
    "start": 2.0,
    "duration": 3.5,
    "mode": "slide",
    "props": {
      "leftTitle": "Before",
      "leftBody": "Manual timeline scrubbing",
      "rightTitle": "After",
      "rightBody": "Beat-synced scenes in seconds"
    }
  }
}
```
- Never place generic emoji badges or rounded neon cards inside an editorial scene.

## 4. Verification
- Check `inspect_frame` at settled beat and verify `>= 4.5:1` contrast, baseline alignment, and `5%–95%` safe bounds (`10%` top/bottom for `9:16`).
- Run `verify_timeline` and save reusable layouts via `save_scene_template`.
