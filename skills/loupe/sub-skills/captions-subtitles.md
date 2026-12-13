---
id: captions-subtitles
name: Captions & Subtitles
version: 1.0.0
description: Transcribes clip speech first and generates timed, styled captions or Hindi/English subtitles.
needsVision: true
needsAudioAnalysis: true
requiresApproval: false
destructive: false
reversible: true
fallbackBehavior: abort
intents:
  - caption
  - subtitle
keywords:
  - caption
  - subtitle
  - hindi
  - transcript
  - words
resources:
  - deterministic.engine_bus
capabilities:
  - audio.transcribe
  - caption.apply
minimumCapabilities:
  - structuredJson
preferredCapabilities:
  - toolCalling
allowedOperations:
  - ADD_TEXT_OVERLAY
dependencies: []
failureConditions:
  - No audio track or transcript available
---

# Captions & Subtitles

1. Always run `transcribe` before creating `<caption>` or timed `<text>` nodes—never invent timestamps or dialogue.
2. Use `suggest_assets` to select a caption style preset (`hormozi`, `word-pop`, `clean`, etc.).
3. Add captions via `add_text_or_caption` and verify safe margins with `inspect_frame` and `verify_timeline`.
