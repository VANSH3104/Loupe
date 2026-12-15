---
id: segmentation-masking
name: Subject & Background Segmentation
version: 1.0.0
description: Scopes video effects to All, Subject, or Background and places text behind detected people using Loupe's MediaPipe segmentation pipeline.
needsVision: false
needsAudioAnalysis: false
requiresApproval: false
destructive: false
reversible: true
fallbackBehavior: deterministic
intents:
  - mask
  - segmentation
keywords:
  - subject
  - background
  - mask
  - behind person
  - isolate
  - blur background
resources:
  - deterministic.engine_bus
capabilities:
  - timeline.mutate
  - transform.apply
minimumCapabilities:
  - structuredJson
preferredCapabilities:
  - toolCalling
allowedOperations:
  - ADD_CLIP
  - UPDATE_CLIP
  - ADD_TEXT
  - UPDATE_TEXT
  - CLIP_TRANSFORM
dependencies: []
failureConditions: []
---

# Subject & Background Segmentation

## Rules
1. **Scoped Effects**: Use `add_effect_clip` / `update_effect_clip` (internal) or `apply_video_effect` (MCP) with `applyTo: "subject" | "background" | "all"` — Loupe handles the MediaPipe matte automatically.
2. **Text Behind Subject**: Use `add_text` / `update_text` (or `add_captions`) with `behindSubject: true` so the person occludes the text cleanly.
3. **Matte Refinement**: Use `set_clip_matte` (`outputMode`: `"cutout" | "erase-subject" | "foreground-behind" | "manual"`) with clean defaults (`edgeRefinement: 0.65`, `edgeFeather: 0.25`, `hairDetail: 0.75`, `spillRemoval: 0.75`). Keep `edgeFeather` in `0.15–0.35` and `edgeShift` slightly negative (`-0.05` to `-0.15`) on high-contrast backgrounds to prevent edge halos.
4. Always verify with `inspect_frame` on a frame where the subject is clearly visible.
