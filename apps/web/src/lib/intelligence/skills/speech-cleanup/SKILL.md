---
id: speech-cleanup
name: Speech Cleanup
version: 1.0.0
description: Plans dialogue cleanup and silence removal using verified waveform and audio analysis resources.
needsVision: false
needsAudioAnalysis: true
requiresApproval: false
destructive: false
reversible: true
fallbackBehavior: clarify
intents:
  - audio
  - trim_cut
keywords:
  - speech
  - dialogue
  - silence
  - pause
  - dead air
  - podcast
  - clean audio
resources:
  - deterministic.engine_bus
  - deterministic.silence_detector
optionalResources:
  - media.waveform_extractor
  - native.whisper_subtitles
  - native.audio_dsp
capabilities:
  - timeline.mutate
  - timeline.ripple_delete
  - audio.silence_detect
minimumCapabilities:
  - structuredJson
preferredCapabilities: []
allowedOperations:
  - RIPPLE_DELETE
  - CLIP_SPLIT
dependencies: []
failureConditions:
  - Clip lacks extracted audio waveform peaks
  - Native Whisper or DSP requested while disconnected
---

# Speech Cleanup

## Objective

Clean spoken dialogue and remove dead-air pauses using verified audio analysis data.

## Workflow

1. Check whether target clips have extracted waveform peaks (`hasAudioWaveform: true`).
2. Use deterministic silence intervals detected by `detectSilenceRanges()` when available.
3. Generate validated `RIPPLE_DELETE` or `CLIP_SPLIT` operations.

## Constraints

- Never treat missing waveform data as silence.
- Never claim Whisper transcription or native EBU R128 DSP ran if marked unavailable in ResourceRegistry.
- Never invent transcript text.
