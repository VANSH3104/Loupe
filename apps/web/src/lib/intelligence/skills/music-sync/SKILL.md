---
id: music-sync
name: Music Synchronization
version: 1.0.0
description: Aligns timeline cuts and pacing transitions with detected musical beat timestamps.
needsVision: false
needsAudioAnalysis: true
requiresApproval: false
destructive: false
reversible: true
fallbackBehavior: clarify
intents:
  - audio
  - multi_skill
  - composition
keywords:
  - music
  - beat
  - sync
  - rhythm
  - tempo
  - bpm
  - soundtrack
resources:
  - deterministic.engine_bus
optionalResources:
  - native.audio_dsp
  - media.waveform_extractor
capabilities:
  - timeline.mutate
  - timeline.split
minimumCapabilities:
  - structuredJson
preferredCapabilities: []
allowedOperations:
  - CLIP_SPLIT
  - CLIP_TRANSFORM
  - APPLY_TEMPLATE
dependencies: []
failureConditions:
  - No audio waveform or beat timestamps available
  - Target clip bounds violated
---

# Music Synchronization

## Objective

Synchronize visual cuts and subtle framing transitions with verified musical beat timestamps.

## Workflow

1. Inspect `mediaIntelligence` beat counts and timestamps from ProjectContext.
2. Select musical beat timestamps that respect natural scene boundaries (avoid forcing every cut onto a beat).
3. Emit `CLIP_SPLIT` or `CLIP_TRANSFORM` operations strictly within clip durations.

## Constraints

- Never invent beat timestamps when `totalBeats === 0`.
- If beat analysis is unavailable, explain the limitation instead of guessing rhythm.
