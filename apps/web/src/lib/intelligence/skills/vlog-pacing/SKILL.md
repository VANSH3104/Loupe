---
id: vlog-pacing
name: Vlog Pacing & Rough Cut
version: 1.0.0
description: Shapes natural talking-head pacing with breathing room, pause tightening, scene-edge protection, and subtle jump-cut punch-ins.
needsVision: false
needsAudioAnalysis: true
requiresApproval: true
destructive: true
reversible: true
fallbackBehavior: clarify
intents:
  - speech_cleanup
  - trim_cut
  - pacing
keywords:
  - vlog
  - rough cut
  - choppy
  - breathing room
  - jump cut
  - punch in
  - talking head
  - false start
  - retake
  - tutorial pacing
resources:
  - deterministic.engine_bus
  - audio.waveform
optionalResources:
  - native.audio_dsp
capabilities:
  - audio.silence_detect
  - timeline.split
  - timeline.mutate
  - transform.apply
minimumCapabilities:
  - structuredJson
preferredCapabilities:
  - toolCalling
allowedOperations:
  - CLIP_SPLIT
  - RIPPLE_DELETE
  - CLIP_TRANSFORM
dependencies: []
failureConditions:
  - Clip lacks extracted audio waveform peaks
  - No talking-head or dialogue clips on timeline
---

# Vlog Pacing & Rough Cut

## Objective

Turn raw talking-head footage into a natural, watchable edit without choppy jump cuts every second.

## Pacing Rules

1. **Preserve breathing room:**
   - **Vlog / story:** keep pauses up to `1.0s`; tighten longer pauses down to `0.6s` (40% before / 60% after).
   - **Tutorial / class:** keep pauses up to `0.5s`; tighten longer pauses down to `0.3s`.
2. **Protect word & scene edges:**
   - Leave `0.08s` lead-in before speech starts and `0.12s` tail after speech ends so soft consonants are never clipped.
   - Leave `0.5s` at the start of a scene and `0.6s` at the end.
3. **Retakes & false starts:**
   - Keep the last complete take when a speaker restarts; cut false starts cleanly.
   - Never cut inside an active word or natural laugh.
4. **Jump-cut punch-in alternation:**
   - On consecutive jump cuts of the same framing, alternate subtle `1.0x` and `1.12x` scale punch-ins via `CLIP_TRANSFORM` so cuts feel deliberate.
