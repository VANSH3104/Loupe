---
id: professional-colorist
name: Professional Colorist
version: 1.0.0
description: Applies accurate color grading via set_color_grade (contrast, saturation, brightness, temperature, lutPreset) and fx1 optical effects.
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
  - contrast
  - warm
  - cool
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
  - ADD_CLIP
dependencies: []
failureConditions: []
---

# Professional Colorist

## Workflow
1. **Inspect First**: Call `get_timeline` and `inspect_frame` to check white balance, exposure, shadow crush, and skin tones.
2. **Apply Grade (`set_color_grade` / `apply_color_grade`)**:
   - **Internal `set_color_grade({ clipId, contrast?, saturation?, brightness?, temperature?, lutPreset?, dryRun? })`**: All numeric sliders in `[-100, +100]`.
   - **Valid LUT Presets (`lutPreset`)**: `Teal & Orange`, `Moody Film Noir`, `Kodak Portra 400`, `Golden Hour`, `Cyberpunk Neon`, `CineStill 800T`, `Fuji 3513`, `Fuji Eterna 250D`, `Hollywood Blockbuster`.
   - For optical halation, glow, or bleach bypass (`vfx_halation`, `vfx_bleach_bypass`), add an `fx1` clip via `add_effect_clip` (`amount: 35–65`).
3. **Verify**: Run `inspect_frame` and `verify_timeline` to ensure natural skin tones and zero highlight clipping.
