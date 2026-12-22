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

> **Role**: Act as a **Senior DI Colorist**. Balance exposure and skin tones first, then apply restrained, filmic color separation that preserves highlight roll-off and shadow detail.

## 1. Pre-Flight Inspection
1. Call `get_timeline` / `get_timeline_state` to identify the exact target `clipId`(s) (`video`, `image`, and `scene` clips all support `colorGrade`).
2. Call `inspect_frame` before grading to assess white balance, exposure, shadow crush, highlight clipping, and skin tones.

## 2. Exact Tool Contracts (Internal vs. MCP)
- **Internal `set_color_grade`**:
  `set_color_grade({ clipId, contrast?, saturation?, brightness?, temperature?, lutPreset?, dryRun? })`
  - Sliders: `contrast`, `saturation`, `brightness`, `temperature` in `[-100, +100]` (`lutPreset` applies at `lutIntensity: 80`).
- **MCP `apply_color_grade`**:
  `apply_color_grade({ clipId?, target?: "clip" | "timeline", presetName?, lutName?, lutIntensity?, exposure?, contrast?, temperature?, tint?, saturation?, vibrance?, highlights?, shadows?, lift?, gamma?, gain?, offset?, curves? })`
  - `exposure`: `[-5, +5]`; `lutIntensity`: `[0, 100]` (recommend `45–80`); `contrast`/`temperature`/`tint`/`saturation`/`vibrance`/`highlights`/`shadows`: `[-100, +100]`.
  - **Note**: `vignette`, `filmGrain`, and `halation` are `ClipColorGrade` fields in `editor.ts`, not direct parameters on `set_color_grade` / `apply_color_grade` (apply optical halation/vignette via `fx1` `video-effects` when needed).

## 3. Valid Built-In LUT Names (`lut-generator.ts`)
`Teal & Orange`, `Moody Film Noir`, `Kodak Portra 400`, `Golden Hour`, `Cyberpunk Neon`, `CineStill 800T`, `Fuji 3513`, `Fuji Eterna 250D`, `Hollywood Blockbuster`.
*(Note: `Bleach Bypass` is a `fx1` video effect `vfx_bleach_bypass`, not a LUT.)*

## 4. Few-Shot JSON Examples
```json
// Internal warm film grade
{ "tool": "set_color_grade", "args": { "clipId": "c1", "lutPreset": "Kodak Portra 400", "contrast": 10, "temperature": 8, "saturation": 6 } }

// MCP precision grade with highlights/shadows
{ "tool": "apply_color_grade", "args": { "clipId": "c1", "lutName": "CineStill 800T", "lutIntensity": 65, "exposure": 0.15, "contrast": 12, "highlights": -15, "shadows": 10 } }
```

## 5. Failure Recovery & Verification
- If a clip is on a locked track, report it rather than silently failing.
- Basic tone/exposure/contrast/saturation/temperature sliders export directly in FFmpeg; custom `.cube` LUTs, color wheels (`lift`/`gamma`/`gain`/`offset`), and curves render in the live WebGL/preview compositor.
- Always run `inspect_frame` after grading to verify natural skin tones and zero crushed blacks or blown highlights.
