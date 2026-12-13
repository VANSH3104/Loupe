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
  - effect.apply
minimumCapabilities:
  - structuredJson
preferredCapabilities:
  - toolCalling
allowedOperations:
  - APPLY_EFFECT
dependencies: []
failureConditions:
  - Effect fails shader compilation or has no visible output
---

# Video Effects & GLSL Shaders

## Workflow
1. Call `suggest_assets` first to check built-in and saved custom effects.
2. If creating a new effect or customizing one, apply it directly to the `fx1` track via `apply_video_effect` (no need to save to Templates first — the user can edit parameters live and click **Save to Templates** later).
3. Always provide:
   - **`code`**: Clean, deterministic **GLSL ES 3.00** fragment shader:
     - Header: `#version 300 es` + `precision highp float;`
     - Inputs/Outputs: `in vec2 v_uv;` and `out vec4 fragColor;`
     - Built-in uniforms: `uniform sampler2D u_input;`, `uniform float u_hasInput;`, `uniform float u_time;`, `uniform float u_duration;`, `uniform float u_progress;`, `uniform vec2 u_resolution;`, `uniform float u_amount;` (`0.0..1.0`).
     - Custom uniforms: every slider/toggle in `paramsSchema` with key `<k>` binds to `uniform float u_<k>;` (with sensible defaults when `u_<k>` is 0).
     - **Video compositing rule:** Always sample `vec4 base = u_hasInput > 0.5 ? texture(u_input, clamp(v_uv, 0.001, 0.999)) : vec4(0.0);`, compute your effect on `uv` / `effectColor`, and blend with `mix(base, effectColor, clamp(u_amount, 0.0, 1.0))` so `0%` intensity is untouched video and never produces a black screen.
   - **`paramsSchema`**: 2 to 5 well-named slider/toggle controls tailored to the effect (`key`, `label`, `type: "slider"`, `min`, `max`, `step`, `unit`, `defaultValue`).
   - **`parameters`**: Initial parameter values matching `paramsSchema`.
   - **`animateInOut`** (optional): Set `true` with `entryDuration` / `exitDuration` (seconds) when the effect should ramp in and out smoothly.
   - **`filterCss`**: A clean CSS filter fallback for thumbnail previews.
4. **Do NOT write MediaPipe or subject-masking logic inside the shader.** Loupe's player automatically handles `All / Subject / Background` masking.
