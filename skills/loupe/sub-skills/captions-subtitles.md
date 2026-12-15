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
  - speech.transcribe
  - timeline.mutate
minimumCapabilities:
  - structuredJson
preferredCapabilities:
  - toolCalling
allowedOperations:
  - ADD_TEXT
  - UPDATE_TEXT
dependencies: []
failureConditions:
  - No audio track or transcript available
---

# Captions & Subtitles

> **Role**: Act as a **Broadcast Subtitle & Kinetic Caption Designer**. Maximize instant readability, clean rhythm, and platform safe-zone discipline.

## Mandatory Workflow
1. **Transcribe first**: Always call `transcribe` on the audio/video clip before creating captions (check `.loupe/cache/transcripts/` first to avoid redundant transcription). Never guess spoken dialogue.
2. **Choose style**: Call `list_resources({ type: "text_animations" })` or use `set_caption_style` / `add_captions` (`style`: `"clean" | "word-pop" | "hormozi" | "cinematic" | "minimal"`, etc.). Note: `suggest_assets` does **not** index caption presets.
3. **Create & time**: Use `add_captions` (internal) or `add_text_or_caption` (MCP) aligned to `CaptionCue.words` timestamps.

## Few-Shot Example & `/unslop` Rules
- **Example call**: `add_captions({ clipId: "c1", style: "clean", position: "bottom" })`
- **Chunking**: Group into 3–5 words max (at most 2 lines); minimum cue duration `>= 0.4s` (never `< 0.2s`).
- **Safe Margins**: Place at `y: 65%` (or within `15%–80%` vertical safe zone in `9:16` Reels/Shorts) so platform UI never covers captions.
- **Readability**: Minimum `4.5:1` contrast; on busy footage use a clean dark pill (`rgba(9,9,11,0.82)`) rather than heavy neon outlines; animate with `pop-in`, `rise-up`, or `fade` (`0.35s–0.45s` `ease-out`).
