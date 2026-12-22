---
id: vlog-pacing
name: Vlog & Talking-Head Pacing
version: 1.0.0
description: Tightens vlog and talking-head edits using transcribe, find_dead_air, jump-cut motion punch-ins, and safe-zone captions.
needsVision: true
needsAudioAnalysis: true
requiresApproval: false
destructive: false
reversible: true
fallbackBehavior: deterministic
intents:
  - edit
  - pacing
  - shorts
keywords:
  - vlog
  - talking head
  - pacing
  - tighten
  - jump cut
  - punch in
resources:
  - deterministic.engine_bus
capabilities:
  - speech.transcribe
  - timeline.mutate
  - media.scene_detect
  - transform.apply
minimumCapabilities:
  - structuredJson
preferredCapabilities:
  - toolCalling
allowedOperations:
  - CLIP_SPLIT
  - RIPPLE_DELETE
  - APPLY_CAMERA_MOTION
  - ADD_TEXT
dependencies: []
failureConditions:
  - Timeline has no clips
---

# Vlog & Talking-Head Pacing

## Workflow
1. **Analyze**: Call `get_timeline`, `transcribe({ clipId })`, `find_dead_air({ clipId })`, `find_filler_and_flubs({ clipId })`, and `detect_scenes({ clipId })`.
2. **Tighten & Add Energy**:
   - Remove dead air and repeated takes via `delete_range` / `split` (preserving `60ms–120ms` breath padding).
   - Smooth jump cuts with subtle `set_motion_preset({ clipId, presetId: "motion-zoom-in" })` on alternating cuts.
   - Add captions (`add_captions`) or chapter callouts (`add_text`) inside safe margins.
3. **Verify**: Run `verify_timeline` and `inspect_frame` at key cut points.
