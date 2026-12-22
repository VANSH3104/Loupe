---
id: sound-design-sfx
name: Event-Synced SFX & Audio Layering
version: 1.0.0
description: Designs crisp, timestamp-locked sound effects (transient + decaying tail layering), click/whoosh cues, silence-for-impact beats, and speech-safe music ducking across Loupe's audio tracks.
needsVision: false
needsAudioAnalysis: true
requiresApproval: false
destructive: false
reversible: true
fallbackBehavior: deterministic
intents:
  - audio
  - sfx
  - motion
keywords:
  - sfx
  - sound effect
  - earshot
  - thunder
  - whoosh
  - click sound
  - foley
  - audio polish
  - ducking
resources:
  - deterministic.engine_bus
capabilities:
  - timeline.mutate
minimumCapabilities:
  - structuredJson
preferredCapabilities:
  - toolCalling
allowedOperations:
  - ADD_CLIP
  - UPDATE_CLIP
dependencies: []
failureConditions: []
---

# Event-Synced SFX & Audio Layering

> **Role**: Act as a **Sound Designer & Re-Recording Mixer**. Make every cut, flash, click, and reveal feel physically real with disciplined, layered audio cues locked to exact frame timestamps.

## 1. Layering Rule: Split Compound Sounds (Earshot Pattern)
- **Never collapse a compound event into one muddy cue.** Split it into separate layered elements:
  - *Lightning*: sharp transient **`crack`** locked to the exact flash frame `T`, plus a low **`roll` / `rumble`** starting `0.05s–0.2s` later so it decays naturally.
  - *UI Click*: crisp dry **`tap/click`** at exact ripple frame `T` (never a boomy bass hit).
  - *Transition Whip*: soft bandpass **`whoosh`** peaking at the cut seam `T`, optionally anchored with a subtle **`thud`** on heavy title locks.
- **Leave the picture untouched**: never trim or shift video timing just to fit an SFX tail — let the tail decay cleanly over the following frames.

## 2. Exact Timing & Level Discipline
- Lock audio onset within **`±0.03s`** of the visual peak frame (flash, impact, click ripple, cut seam).
- Keep dialogue/voiceover king: duck background music beds `-10 dB` to `-14 dB` under speech and target `-14 LUFS` integrated loudness on final master (use `get_audio_stats` / `master_audio` when available).
- **Use silence for impact**: drop music/ambience briefly (`0.2s–0.4s`) before a major reveal or punchline so the return hits harder.

## 3. Loupe Execution Contract
- Inspect existing audio/markers with `get_timeline`, `get_beats`, and `get_audio_stats` before placing SFX clips on audio tracks.
- For visual pairing, read exact flash/click timestamps from the corresponding `scene` node (`t` / `start`) or `motion` cut seam.
- If the user has no matching local SFX asset yet, check `suggest_assets` / `list_resources({ type: "library" })` before reporting what audio cue is needed at timestamp `T`.

## 4. Verification
- Run `get_audio_stats` / `qc_report` (or `qc_media_file` on exported files) to confirm zero clipping, balanced loudness, and clean sync.
- Confirm exact cut/flash frame alignment with `inspect_frame` + `verify_timeline`.
