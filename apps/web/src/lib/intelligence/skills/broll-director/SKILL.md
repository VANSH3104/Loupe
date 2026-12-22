---
id: broll-director
name: B-Roll & Visual Layering Director
version: 1.0.0
description: Places and animates B-roll clips and scene overlays on v2/scene tracks synced to spoken narration without breaking a1 audio.
needsVision: true
needsAudioAnalysis: true
requiresApproval: false
destructive: false
reversible: true
fallbackBehavior: deterministic
intents:
  - broll
  - edit
keywords:
  - b-roll
  - broll
  - cutaway
  - overlay
  - reaction
  - v2
resources:
  - deterministic.engine_bus
capabilities:
  - timeline.mutate
  - speech.transcribe
  - transform.apply
minimumCapabilities:
  - structuredJson
preferredCapabilities:
  - toolCalling
allowedOperations:
  - ADD_CLIP
  - UPDATE_CLIP
  - CLIP_SPLIT
  - APPLY_CAMERA_MOTION
dependencies: []
failureConditions:
  - Insufficient timeline duration or missing primary audio track
---

# B-Roll & Visual Layering Director

## Workflow
1. **Read Context**: Call `get_timeline`, `transcribe({ clipId })`, and `get_frames` / `get_storyboard` to locate spoken concepts that need visual reinforcement.
2. **Layer Non-Destructively**:
   - Place B-roll on `v2` (or structured graphics via `add_scene_node` on `scene`) using `source_apply` / `move` / `trim` without muting or cutting `a1` dialogue.
   - Add subtle motion (`set_motion_preset({ clipId, presetId: "motion-zoom-in" })`) so static inserts stay alive.
   - Keep B-roll shots `1.5s–3.5s` and protect bottom captions (`y: 65%–82%`).
3. **Verify**: Call `verify_timeline` and `inspect_frame` at B-roll entry and exit timestamps.
