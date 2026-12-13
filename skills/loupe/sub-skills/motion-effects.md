---
id: motion-effects
name: Motion & Transitions
version: 1.0.0
description: Applies camera zoom, pan, whip transitions, and text motion presets cleanly.
needsVision: false
needsAudioAnalysis: false
requiresApproval: false
destructive: false
reversible: true
fallbackBehavior: deterministic
intents:
  - motion
  - transition
keywords:
  - motion
  - zoom
  - pan
  - transition
  - shake
  - keyframe
resources:
  - deterministic.engine_bus
capabilities:
  - motion.apply
minimumCapabilities:
  - structuredJson
preferredCapabilities:
  - toolCalling
allowedOperations:
  - CLIP_TRANSFORM
  - APPLY_TEMPLATE
dependencies: []
failureConditions: []
---

# Motion & Transitions

1. Use `suggest_assets` to find existing `camera-motion` or `text-motion` presets.
2. Apply camera motion via `apply_camera_motion` (`presetId`, `intensity`, `duration`).
3. Verify smooth motion and framing with `verify_timeline`.
