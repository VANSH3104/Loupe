---
id: motion-overlays
name: Motion Overlays & Callouts
version: 1.0.0
description: Designs timed lower thirds, key-phrase callouts, title cards, and styled templates in face-safe and caption-safe zones.
needsVision: false
needsAudioAnalysis: false
requiresApproval: false
destructive: false
reversible: true
fallbackBehavior: abort
intents:
  - template_apply
  - composition
keywords:
  - overlay
  - lower third
  - title card
  - callout
  - key phrase
  - motion graphic
  - caption safe
  - text overlay
  - intro card
  - end card
resources:
  - deterministic.engine_bus
  - deterministic.template_engine
capabilities:
  - template.apply
  - transform.apply
minimumCapabilities:
  - structuredJson
preferredCapabilities:
  - toolCalling
allowedOperations:
  - APPLY_TEMPLATE
  - CLIP_TRANSFORM
  - APPLY_PIP
dependencies: []
failureConditions:
  - Target timeline has no clips
---

# Motion Overlays & Callouts

## Objective

Add clear, readable titles, lower thirds, and visual callouts without covering the speaker's face or colliding with bottom subtitles.

## Rules

1. **Safe Placement:**
   - **Lower thirds:** bottom-left or upper-lower-third band (`y` above caption zone), shown for `2.5s – 4s` on first appearance.
   - **Key-phrase / BigWord callouts:** `1.0s – 2.5s` centered or upper-third when emphasizing a key point.
2. **Visual Restraint:**
   - Match the editor's active aspect ratio (`16:9`, `9:16`, `1:1`) and keep typography high-contrast.
3. **Never touch underlying dialogue:**
   - Overlays sit on upper visual layers or templates without cutting or muting A-roll audio.
