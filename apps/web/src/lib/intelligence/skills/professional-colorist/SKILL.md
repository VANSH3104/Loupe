---
id: professional-colorist
name: Professional Colorist
version: 1.0.0
description: Applies color correction, creative grading, LUTs, and spline curves using OpenRV/CDL math.
needsVision: false
needsAudioAnalysis: false
requiresApproval: false
destructive: false
reversible: true
fallbackBehavior: deterministic
intents:
  - color
keywords:
  - color
  - grade
  - lut
  - moody
  - teal
  - orange
  - exposure
  - contrast
  - cinematic
  - warm
  - cool
  - curve
resources:
  - deterministic.engine_bus
  - deterministic.color_math
optionalResources:
  - media.video_thumbnails
capabilities:
  - timeline.mutate
  - color.grade
  - color.cdl
  - color.curves
  - color.lut
minimumCapabilities:
  - structuredJson
preferredCapabilities: []
allowedOperations:
  - APPLY_COLOR_GRADE
  - SET_COLOR_GRADE
  - APPLY_LUT
  - SET_LUT_INTENSITY
  - RESET_COLOR_GRADE
  - SET_COLOR_WHEELS
  - SET_COLOR_CURVES
dependencies: []
failureConditions:
  - Color parameters outside valid editor bounds
  - Target visual clip not found
---

# Professional Colorist

## Objective

Perform accurate color correction and creative grading using Loupe's native CDL and LUT presets.

## Workflow

1. Inspect the clip's current colorGrade state from ProjectContext.
2. Prefer existing named LUT presets and CDL parameters over raw arbitrary values.
3. Keep exposure within [-5, 5], contrast/temperature/tint within [-100, 100], and saturation within [-100, 200].

## Constraints

- Do not invent non-existent `.cube` LUT asset paths.
- Preserve user adjustments when only incremental tweaks are requested.
