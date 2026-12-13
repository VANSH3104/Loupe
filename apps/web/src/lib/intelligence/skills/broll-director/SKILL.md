---
id: broll-director
name: B-Roll Director
version: 1.0.0
description: Identifies silent/ambient B-roll vs. talking A-roll, recommends story-driven cutaway lengths, and balances framing and audio.
needsVision: true
needsAudioAnalysis: false
requiresApproval: false
destructive: false
reversible: true
fallbackBehavior: abort
intents:
  - composition
  - multi_skill
keywords:
  - b-roll
  - broll
  - cutaway
  - insert shot
  - a-roll
  - ambient
  - overlay clip
  - transition shot
resources:
  - deterministic.engine_bus
optionalResources:
  - media.video_thumbnails
capabilities:
  - timeline.mutate
  - transform.apply
  - timeline.split
minimumCapabilities:
  - structuredJson
preferredCapabilities:
  - vision
allowedOperations:
  - CLIP_TRANSFORM
  - APPLY_PIP
  - APPLY_KEN_BURNS
  - CLIP_SPLIT
dependencies: []
failureConditions:
  - No visual clips available on timeline
---

# B-Roll Director

## Objective

Place and pace silent/ambient B-roll cutaways cleanly over or between A-roll dialogue without breaking story flow.

## Editorial Rules

1. **Spot A-roll vs. B-roll:**
   - Clips with speech/dialogue waveforms are A-roll; silent or ambient clips are B-roll.
2. **Duration by purpose:**
   - Quick cutaway: `2s – 4s`
   - Action / transition sequence: `6s – 8s`
   - Closing / scenic outro: `10s – 15s`
   - Soft-focus or handheld shots get the shortest slot.
3. **Framing & aspect check:**
   - Flag vertical B-roll inside a `16:9` timeline or scale cleanly (`CLIP_TRANSFORM`) so subjects remain centered.
   - Use subtle `APPLY_KEN_BURNS` motion only on static/photo inserts.
4. **Audio hygiene:**
   - Never boost silent B-roll gain; keep natural ambience subtle so it never fights dialogue or the music bed.
