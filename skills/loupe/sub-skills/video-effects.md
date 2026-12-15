---
id: video-effects
name: Video Effects & GLSL Shaders
version: 1.0.0
description: Creates or updates fx1 video effects using GLSL ES 3.00 shaders, CSS filter fallbacks, and effect-specific paramsSchema controls.
needsVision: true
needsAudioAnalysis: false
requiresApproval: false
destructive: false
reversible: true
fallbackBehavior: deterministic
intents:
  - effect
  - stylize
keywords:
  - effect
  - vfx
  - shader
  - glsl
  - ripple
  - glow
  - blur
  - water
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
failureConditions:
  - Effect fails shader compilation or has no visible output
---

# Video Effects & GLSL Shaders

> **Role**: Act as a **Finishing Compositor & Shader Engineer**. Build subtle, optical-grade effects that enhance mood without blowing out skin tones or highlights.

## 1. Reuse Existing Effects First
- Call `list_resources({ type: "video_effects" })` / `search_resources` (internal) or `suggest_assets({ kinds: ["video-effect"] })` (MCP).
- If an existing preset matches, apply it with `add_effect_clip` (internal) or `apply_video_effect` (MCP) on `fx1`.

## 2. Creating Custom GLSL ES 3.00 Effects
- Use `create_custom_video_effect` (internal) or `apply_video_effect` (MCP) with:
  - `fragmentShader`: GLSL ES 3.00 using Loupe uniforms `u_input`, `u_hasInput`, `u_time`, `u_duration`, `u_progress`, `u_resolution`, `u_amount`, and `u_<paramKey>`.
  - `paramsSchema`: array of `{ key, label, min, max, step, unit, defaultValue }` (do not use `type: "slider"`).
  - `entryDuration`: `0.4s–0.8s`, `exitDuration`: `0.3s–0.6s`, `animateInOut: true`.
- **Example `paramsSchema`**:
  ```json
  [
    { "key": "softness", "label": "Softness", "min": 0, "max": 100, "step": 1, "unit": "%", "defaultValue": 45 },
    { "key": "vignette", "label": "Edge Falloff", "min": 0, "max": 100, "step": 1, "unit": "%", "defaultValue": 30 }
  ]
  ```
- **Restraint (`/unslop`)**: Default `amount` to `35–65` for glows/blurs/blooms so skin tones and highlights never clip; verify with `inspect_frame` and offer saving via the Effects Inspector **Save** button.
