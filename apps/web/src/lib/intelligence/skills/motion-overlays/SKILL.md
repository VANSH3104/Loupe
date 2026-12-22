---
id: motion-overlays
name: Motion Overlays & Editorial Titles
version: 1.0.0
description: Builds animated text titles, behind-subject headlines, timed captions, and reusable scene cards with /unslop visual restraint.
needsVision: true
needsAudioAnalysis: false
requiresApproval: false
destructive: false
reversible: true
fallbackBehavior: deterministic
intents:
  - text
  - caption
  - scene
keywords:
  - text
  - title
  - lower third
  - overlay
  - callout
  - badge
resources:
  - deterministic.engine_bus
capabilities:
  - timeline.mutate
  - template.apply
minimumCapabilities:
  - structuredJson
preferredCapabilities:
  - toolCalling
allowedOperations:
  - ADD_TEXT
  - UPDATE_TEXT
  - ADD_CLIP
  - APPLY_TEMPLATE
  - CLIP_TRANSFORM
dependencies: []
failureConditions:
  - Missing valid startTime or duration
---

# Motion Overlays & Editorial Titles

## Workflow
1. **Reuse First**: Call `list_resources({ type: "text_animations" })` or `list_skill_packs` before creating custom graphics.
2. **Add & Scope**:
   - Titles/lower-thirds: `add_text({ text, startTime, duration, position: "top" | "center" | "bottom", fontFamily, fontSize, color, backgroundColor, animationIn, animationOut, behindSubject })`.
   - Captions: `transcribe` first, then `add_captions` / `set_caption_style`.
   - Rich cards/badges: `add_scene_node` on the `scene` track (`update_scene_node` to patch).
   - Keep `5%–95%` safe margins (`10%–80%` vertical in `9:16`) and `>= 4.5:1` contrast.
3. **Verify**: Run `verify_timeline` and `inspect_frame` at overlay midpoints.
