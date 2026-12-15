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
  - SET_COLOR_GRADE
  - APPLY_LUT
  - SET_LUT_INTENSITY
  - SET_COLOR_WHEELS
  - SET_COLOR_CURVES
  - RESET_COLOR_GRADE
dependencies: []
failureConditions: []
---

# Color Grading & LUTs

## Workflow
1. **Inspect & Match**: Use `inspect_frame` to check exposure, skin tones, and highlight clipping before grading.
2. **Apply Grade**: Use `set_color_grade` (internal) or `apply_color_grade` (MCP).
   - Valid LUT names: `Teal & Orange`, `Moody Noir`, `Kodak Portra 400`, `Golden Hour`, `Cyberpunk Neon`, `Bleach Bypass`, `CineStill 800T`, `Fuji Pro 400H`.
   - Valid bounds: `exposure` `[-5, +5]`, `contrast`/`temperature`/`tint`/`highlights`/`shadows`/`vibrance`/`saturation` `[-100, +100]`, `lutIntensity` `[0, 100]`.
3. **Verify**: Run `inspect_frame` after grading to ensure natural skin tones and no crushed blacks or clipped highlights.
   - Note: Custom `.cube` LUTs and spline curves render in live preview; basic sliders/filter grading also exports directly in FFmpeg.
