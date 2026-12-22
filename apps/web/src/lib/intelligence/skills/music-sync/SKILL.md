---
id: music-sync
name: Music Beat-Sync Editor
version: 1.0.0
description: Analyzes audio beats via get_beats/get_audio_stats and aligns montage cuts, speed ramps, and transitions to musical structure.
needsVision: true
needsAudioAnalysis: true
requiresApproval: false
destructive: false
reversible: true
fallbackBehavior: deterministic
intents:
  - montage
  - motion
keywords:
  - beat
  - music
  - sync
  - rhythm
  - bpm
  - montage
resources:
  - deterministic.engine_bus
capabilities:
  - timeline.mutate
  - transform.apply
minimumCapabilities:
  - structuredJson
preferredCapabilities:
  - toolCalling
allowedOperations:
  - CLIP_SPLIT
  - APPLY_CAMERA_MOTION
  - UPDATE_CLIP
dependencies: []
failureConditions:
  - No audio track or zero detected beats
---

# Music Beat-Sync Editor

## Workflow
1. **Read Music**: Call `get_timeline`, `get_beats({ clipId })`, and `get_audio_stats({ clipId })` to read BPM, beat timestamps, and energy sections.
2. **Cut With Density Arc**:
   - Vary spacing across sections (`1.5s–3.0s` intro/verse holds, `0.4s–0.8s` chorus drops capped at `~8s` continuous) rather than cutting mechanically on every beat.
   - Split (`split`), trim (`trim`), set speed (`set_speed`), or run `beat_sync_cuts`, then add cut-seam motion (`set_motion_preset` e.g. `motion-whip-pan` / `motion-zoom-in`).
3. **Verify**: Call `verify_timeline` and `inspect_frame` at beat transitions.
