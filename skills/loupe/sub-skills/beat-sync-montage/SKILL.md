---
id: beat-sync-montage
name: Beat-Sync Montage & Speed Ramps
version: 1.0.0
description: Builds music-driven montages and multi-clip reels with shot-fitness scoring, dynamic cut-density arcs, motion continuity, speed ramps, and cut-seam camera motion.
needsVision: true
needsAudioAnalysis: true
requiresApproval: false
destructive: false
reversible: true
fallbackBehavior: deterministic
intents:
  - montage
  - motion
  - speed
keywords:
  - beat
  - montage
  - music
  - rhythm
  - speed ramp
  - slow motion
  - reels
  - highlights
resources:
  - deterministic.engine_bus
capabilities:
  - timeline.mutate
  - transform.apply
  - template.apply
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
  - Locked video track prevents cut placement
---

# Beat-Sync Montage & Speed Ramps

> **Role**: Act as a **Music Video & Rhythm Montage Editor**. Make cuts feel driven by musical phrasing and visual motion onsets — never a robotic metronome that cuts mindlessly on every single beat.

## 1. Pre-Flight & Audio Beat Analysis
1. Call `get_timeline` / `get_timeline_state` to inspect video clips (`v1`, `v2`) and audio/music (`a1`, `a2`).
2. Analyze music rhythm: call `get_beats({ clipId })` and `get_audio_stats({ clipId })` on the audio track (or use the `beat_sync_cuts` macro tool when available).
3. Inspect candidate shots with `inspect_frame` and score against `references/shot-fitness-and-density.md` (1 failed signal is usable; 2+ failed signals -> replace or hold a stronger shot).

## 2. Density Arc (Never Cut Flat)
| Section | Role | Density Level | Typical Cut Spacing |
|---|---|---|---|
| **Intro** | Establish & hook | `sparse` | `1.5s–3.0s` (downbeats) |
| **Verse** | Context / story | `sparse` -> `medium` | `1.0s–2.0s` |
| **Build / Pre-Chorus** | Escalation | `medium` accelerating | `0.7s–1.2s` + `motion-zoom-in` |
| **Drop / Chorus** | Peak payoff | `dense` (cap at `~8s`!) | `0.35s–0.8s` + `motion-whip-pan` / `set_speed` |
| **Breakdown** | Reset / breathe | `rest` | Hold `2.0s–4.0s` |
| **Outro** | Final hit & resolve | `sparse` | Land final beat cleanly (`motion-pull-back`) |

## 3. Exact Tool Contracts & Few-Shot JSON Examples
- **Split**: Internal `split({ clipId, time })` or MCP `split_clip({ clipId, splitTime })`.
- **Speed & Ramps**: Internal `set_speed({ clipId, speed })` (`0.25` to `4.0`) or `source_apply` for `speedRamps`.
- **Camera Motion**: Internal `set_motion_preset({ clipId, presetId, duration? })` or MCP `apply_camera_motion({ presetId, startTime, duration?, easing?: "linear" | "ease-in" | "ease-out" | "ease-in-out", intensity?, clipId? })`.
```json
{ "tool": "get_beats", "args": { "clipId": "a1_music" } }
{ "tool": "set_speed", "args": { "clipId": "c2", "speed": 1.5 } }
{ "tool": "apply_camera_motion", "args": { "clipId": "c3", "presetId": "motion-whip-pan", "startTime": 4.2, "duration": 0.35, "easing": "ease-out", "intensity": 0.85 } }
```

## 4. Failure Recovery & Two-Signal Verification
- **No beats / missing waveform**: Call `get_audio_stats({ clipId })` to extract peaks; if the track is ambient/beatless, use a gentle `1.5s–2.5s` editorial cadence rather than forcing rapid cuts.
- **Locked track**: Skip locked tracks and report them; never unlock implicitly.
- Run `verify_timeline` + `inspect_frame` at key beat transitions.
