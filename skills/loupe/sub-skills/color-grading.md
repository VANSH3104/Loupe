---
id: color-grading
name: Color Grading & LUTs
version: 1.0.0
description: Applies cinematic color grades, LUT presets, warmth, exposure, contrast, and saturation to clips.
needsVision: true
needsAudioAnalysis: false
requiresApproval: false
destructive: false
reversible: true
fallbackBehavior: deterministic
intents:
  - color_grade
keywords:
  - color
  - grade
  - lut
  - warm
  - cinematic
  - instagram
  - contrast
  - saturation
resources:
  - deterministic.engine_bus
capabilities:
  - color.grade
minimumCapabilities:
  - structuredJson
preferredCapabilities:
  - toolCalling
allowedOperations:
  - APPLY_COLOR_GRADE
dependencies: []
failureConditions: []
---

# Color Grading & LUTs

1. Call `suggest_assets` (`kind: "color-grade"` or `"lut"`) to pick an existing LUT preset when available.
2. Apply adjustments via `apply_color_grade` (`temperature`, `tint`, `exposure`, `contrast`, `saturation`, `vignette`, `lutName`, `lutIntensity`).
3. Call `inspect_frame` after grading to verify skin tones and highlight rolloff.
