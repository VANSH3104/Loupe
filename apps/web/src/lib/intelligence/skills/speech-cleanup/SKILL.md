---
id: speech-cleanup
name: Speech Cleanup & Dead-Air Removal
version: 1.0.0
description: Uses transcribe, find_dead_air, and find_filler_and_flubs to tighten spoken dialogue with natural breath padding.
needsVision: false
needsAudioAnalysis: true
requiresApproval: false
destructive: false
reversible: true
fallbackBehavior: abort
intents:
  - cleanup
  - edit
keywords:
  - silence
  - dead air
  - filler
  - um
  - uh
  - clean speech
  - rough cut
resources:
  - deterministic.engine_bus
capabilities:
  - speech.transcribe
  - timeline.mutate
minimumCapabilities:
  - structuredJson
preferredCapabilities:
  - toolCalling
allowedOperations:
  - CLIP_SPLIT
  - RIPPLE_DELETE
dependencies: []
failureConditions:
  - No speech detected in clip
---

# Speech Cleanup & Dead-Air Removal

## Workflow
1. **Analyze Speech**: Call `get_timeline`, `transcribe({ clipId })`, `find_dead_air({ clipId })`, and `find_filler_and_flubs({ clipId })`.
2. **Clean Non-Destructively**:
   - Use `remove_dead_air_and_fillers` / `clean_speech`, or remove ranges manually via `delete_range({ startTime, endTime })` / `split({ clipId, time })`.
   - Preserve `60ms–120ms` breath padding around cuts so words never sound clipped.
   - If no speech exists (music/ambient only), abort cleanup and inform the user.
3. **Verify**: Run `verify_timeline` to confirm linked `v1` + `a1` sync.
