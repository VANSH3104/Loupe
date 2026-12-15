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
  - transform.apply
  - template.apply
minimumCapabilities:
  - structuredJson
preferredCapabilities:
  - toolCalling
allowedOperations:
  - APPLY_CAMERA_MOTION
  - APPLY_KEN_BURNS
  - CLIP_TRANSFORM
  - APPLY_TEMPLATE
dependencies: []
failureConditions: []
---

# Motion & Transitions

## Workflow
1. **Check Existing Presets First**: Call `list_resources({ type: "camera_motion" })` / `list_resources({ type: "text_animations" })` (internal) or `suggest_assets({ kinds: ["camera-motion", "text-motion"] })` (MCP).
2. **Apply Camera Motion**: Use `set_motion_preset` (internal) or `apply_camera_motion` (MCP).
   - Valid camera preset IDs include `motion-zoom-in`, `motion-cinematic-push`, `motion-pull-back`, `motion-pan-left`, `motion-whip-pan`, `motion-dutch-tilt`, `motion-breathing`, `motion-drift`.
3. **60fps Motion Standards**:
   - **Subtle push-in / Ken Burns**: Scale `1.0 -> 1.08` over `2.5s–4.0s` (`ease-out` / `expo-out [0.16, 1, 0.3, 1]`).
   - **Cut transitions**: `0.3s–0.5s` duration using `expo-out` or `snappy [0.2, 0.9, 0.25, 1]` for whips; avoid constant bounce/pulse spam.
   - **Overlay keyframes**: `ClipTransform.keyframes` supports `position`, `scale`, `opacity`, and `rotation` (note: `rotation` on `CLIP_TRANSFORM` is preview-only in some export paths; verify with `verify_timeline`).
