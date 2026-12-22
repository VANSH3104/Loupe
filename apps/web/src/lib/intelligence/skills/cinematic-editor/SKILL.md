---
id: cinematic-editor
name: Cinematic & Documentary Editor
version: 1.0.0
description: Crafts narrative pacing, scene splits, color grades, camera motion, and optical fx1 polish across multi-track timelines.
needsVision: true
needsAudioAnalysis: true
requiresApproval: false
destructive: false
reversible: true
fallbackBehavior: deterministic
intents:
  - edit
  - cut
  - cinematic
  - style
keywords:
  - cinematic
  - film
  - movie
  - documentary
  - dramatic
  - epic
resources:
  - deterministic.engine_bus
capabilities:
  - timeline.mutate
  - media.scene_detect
  - color.grade
  - transform.apply
minimumCapabilities:
  - structuredJson
preferredCapabilities:
  - toolCalling
allowedOperations:
  - CLIP_SPLIT
  - RIPPLE_DELETE
  - APPLY_COLOR_GRADE
  - APPLY_CAMERA_MOTION
  - ADD_CLIP
dependencies: []
failureConditions:
  - Timeline has no video clips
---

# Cinematic & Documentary Editor

## Workflow
1. **Analyze**: Call `get_timeline`, `detect_scenes({ clipId })`, and `inspect_frame` at key timestamps to map existing cuts and lighting.
2. **Pace & Polish**:
   - Split at natural narrative/scene beats (`split({ clipId, time })`), trim slack (`trim` / `delete_range`), and add subtle push-ins (`set_motion_preset({ clipId, presetId: "motion-cinematic-push" })`).
   - Apply cohesive film grading via `set_color_grade` (`Kodak Portra 400`, `CineStill 800T`, `Moody Film Noir`) and restrained `fx1` halation (`add_effect_clip({ effectId: "vfx_halation", amount: 45, ... })`).
   - Add documentary/editorial cards via `add_scene_node` when sourced context is present.
3. **Verify**: Run `verify_timeline`, `qc_report`, and `inspect_frame` at cut seams and midpoints.
