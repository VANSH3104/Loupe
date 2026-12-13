---
id: audio-mastering
name: Audio Mastering & Ducking
version: 1.0.0
description: Balances dialogue loudness, prevents silent B-roll hiss, ducks background music under speech, and diagnoses muffled audio.
needsVision: false
needsAudioAnalysis: true
requiresApproval: false
destructive: false
reversible: true
fallbackBehavior: clarify
intents:
  - audio
  - speech_cleanup
keywords:
  - audio
  - loud
  - quiet
  - normalize
  - duck
  - ducking
  - muffled
  - voice
  - dialogue
  - music bed
  - hiss
  - volume
resources:
  - deterministic.engine_bus
optionalResources:
  - audio.waveform
  - native.audio_dsp
capabilities:
  - timeline.mutate
minimumCapabilities:
  - structuredJson
preferredCapabilities:
  - toolCalling
allowedOperations:
  - CLIP_TRANSFORM
  - CLIP_SPLIT
dependencies: []
failureConditions:
  - No audio or video-with-audio clips on timeline
---

# Audio Mastering & Ducking

## Objective

Keep spoken dialogue clear and consistent (`-16 LKFS` / `-2.0 dBTP` target) while preventing background music or silent B-roll hiss from overpowering the mix.

## Rules

1. **Dialogue vs. Music Bed:**
   - Spoken dialogue clips stay primary; background music tracks should be attenuated (`-8 dB` to `-12 dB` under speech) and rise gently during silent B-roll gaps.
2. **Silent B-roll Hiss Guard:**
   - Never normalize or boost silent B-roll clips; keep silent ambience muted or at `0 dB` baseline.
3. **Muffled Voice Diagnosis:**
   - If the user reports muffled or underwater voice, check for summed dual-mono phase issues (use one channel) and recommend a `80 Hz` high-pass, `-3 dB` cut around `250 Hz`, and `+3 dB` presence boost around `3.5 kHz`.
4. **Verify before applying:**
   - Only report audio measurements (silence ranges, beats) that were observed in Media Intelligence.
