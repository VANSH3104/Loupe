---
id: motion-effects
name: Motion & Transitions
version: 1.0.0
description: Applies camera zoom, pan, whip transitions, and custom keyframe motion presets cleanly.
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

> **Role**: Act as a **60fps Motion Designer & Cut-Transition Specialist**. Make cuts feel physical and effortless with restrained, interruptible easing — never robotic linear ramps or chaotic shake spam.

## 1. Check Existing Presets First
- Internal: `list_resources({ type: "motions" })` and `list_resources({ type: "text_animations" })`.
- MCP: `suggest_assets({ kinds: ["camera-motion", "text-motion"] })`.
- Always check `references/motion-presets.md` and reuse an existing preset before authoring custom keyframes.
- For product promo shot recipes (`cursor-flyover`, `2.5d-ui-tilt`, `callout-focus-hold`, `whip-cut-seam`, `payoff-pullback`), load `references/product-promo-shots.md`.

## 2. Exact Tool Contracts (Internal vs. MCP)
- **Internal `set_motion_preset`**:
  `set_motion_preset({ clipId, presetId, duration?, dryRun? })` (no `position`, `easing`, or `intensity` params).
- **MCP `apply_camera_motion`**:
  `apply_camera_motion({ presetId, startTime, duration?, easing?: "linear" | "ease-in" | "ease-out" | "ease-in-out", intensity?, clipId? })`
  - **Note**: Neither `set_motion_preset` nor `apply_camera_motion` accepts a `position` parameter or `"expo-out"` / `"snappy"` easing strings.
- **Custom Keyframe Motion (`create_custom_motion`)**:
  `create_custom_motion({ name, keyframes: [{ t, scale?, x?, y?, rotate? }], duration? })` (note: internal `ClipMotionKeyframe` uses `offsetX`/`offsetY`/`rotation`/`easing`, whereas `create_custom_motion` uses `x`/`y`/`rotate`).

## 3. Few-Shot JSON Examples
```json
// Internal smooth push-in
{ "tool": "set_motion_preset", "args": { "clipId": "c1", "presetId": "motion-zoom-in", "duration": 0.45 } }

// MCP whip transition at cut
{ "tool": "apply_camera_motion", "args": { "clipId": "c2", "presetId": "motion-whip-pan", "startTime": 3.0, "duration": 0.35, "easing": "ease-out", "intensity": 0.85 } }

// Custom multi-step motion preset
{ "tool": "create_custom_motion", "args": { "name": "Soft Drift In", "duration": 2.0, "keyframes": [{ "t": 0, "scale": 1.0, "x": 0 }, { "t": 1, "scale": 1.08, "x": 12 }] } }
```

## 4. Failure Recovery & Verification
- If `presetId` is unknown, call `list_resources({ type: "motions" })` rather than guessing.
- Keep subtle Ken Burns scale in `1.0 -> 1.08` and pan offsets small so edges never expose black bars.
- Run `verify_timeline` and `inspect_frame` right before and after cut seams (`clip.start + clip.duration - 0.15` and `nextClip.start + 0.15`).
