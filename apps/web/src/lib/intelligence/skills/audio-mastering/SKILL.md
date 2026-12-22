---
id: audio-mastering
name: Audio Mastering & Mixing
version: 1.0.0
description: Balances dialogue, music beds, and SFX with get_audio_stats, master_audio, and -14 LUFS loudness targets.
needsVision: false
needsAudioAnalysis: true
requiresApproval: false
destructive: false
reversible: true
fallbackBehavior: deterministic
intents:
  - audio
  - music
keywords:
  - audio
  - music
  - music bed
  - dialogue
  - volume
  - duck
  - ducking
  - normalize
  - lufs
  - mix
  - quiet
  - loud
resources:
  - deterministic.engine_bus
capabilities:
  - timeline.mutate
minimumCapabilities:
  - structuredJson
preferredCapabilities:
  - toolCalling
allowedOperations:
  - UPDATE_CLIP
  - CLIP_SPLIT
dependencies: []
failureConditions:
  - No audio clips on timeline
---

# Audio Mastering & Mixing

## Workflow
1. **Inspect Audio**: Call `get_timeline` and `get_audio_stats({ clipId })` to read active `a1`/`a2` clips, RMS/peak levels, and silence regions (`find_dead_air`).
2. **Balance Mix (`master_audio`)**:
   - Call `master_audio({ dialogueVolume?, musicVolume? })` to balance primary speech (`~1.0`) against background music (`0.15–0.28` under speech).
   - If dialogue has harsh pauses or dead air, call `transcribe` + `find_dead_air` before trimming.
3. **Verify**: Run `verify_timeline` and `qc_report` (or `qc_media_file({ targetLufs: -14 })` after export).
