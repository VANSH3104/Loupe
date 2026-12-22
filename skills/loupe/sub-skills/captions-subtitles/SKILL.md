---
id: captions-subtitles
name: Captions & Subtitles
version: 1.0.0
description: Transcribes clip speech first, respects filler/pause boundaries, and generates timed, styled captions or Hindi/English subtitles.
needsVision: true
needsAudioAnalysis: true
requiresApproval: false
destructive: false
reversible: true
fallbackBehavior: abort
intents:
  - caption
  - subtitle
  - transcribe
keywords:
  - caption
  - subtitle
  - hindi
  - transcript
  - words
  - srt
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

> **Role**: Act as a **Broadcast Subtitle & Kinetic Caption Designer**. Maximize instant readability, exact speech-to-word synchronization, and platform safe-zone discipline.

## 1. Mandatory Transcript-First Pre-Flight
1. **Transcribe First**: Always call `transcribe({ clipId })` on the target audio/video clip (reuses `.loupe/cache/transcripts/` automatically when cached). Never invent spoken dialogue.
2. **Check Available Styles**: Call `list_resources({ type: "text_animations" })` or see `references/caption-presets.md`. Note: `suggest_assets` does **not** index caption presets.
3. **Inspect Frame**: Call `inspect_frame({ time })` to check background brightness and speaker framing before picking text/pill contrast and vertical placement.

## 2. Exact Tool Contracts (Internal vs. MCP)
- **Internal `add_captions`**:
  `add_captions({ clipId, style?, fontFamily?, fontSize?, color?, backgroundColor?, outlineColor?, position?, animationIn?, behindSubject?, dryRun? })`
  - **Valid `style` values**: `"clean" | "bold-pop" | "karaoke" | "boxed" | "lower-third"` (plus extended preset IDs via `set_caption_style({ styleId })`: `"billboard"`, `"sideline"`, `"marquee"`, `"hormozi"`, `"word-pop"`, `"rapid"`, `"butter"`, etc.).
  - **Note**: `add_captions` has **no** `language` param and caps auto-generated cues at **40 cues** (`cues.slice(0, 40)`). For longer clips, split or apply `set_caption_style` after `transcribe`.
- **MCP**: Call `transcribe` first, then `call_agent_tool({ name: "add_captions", args: { clipId, style: "clean", position: "bottom" } })` (or `add_text_or_caption({ text, startTime, duration, fontSize, color, behindSubject })` for manual single-cue placement).

## 3. Few-Shot JSON Examples
```json
// 1. Transcribe clip first
{ "tool": "transcribe", "args": { "clipId": "c1" } }

// 2. Generate clean captions on captions1
{ "tool": "add_captions", "args": { "clipId": "c1", "style": "clean", "position": "bottom", "fontSize": 38, "color": "#FFFFFF", "backgroundColor": "rgba(9,9,11,0.82)" } }

// 3. Switch all captions to extended preset
{ "tool": "set_caption_style", "args": { "styleId": "hormozi" } }
```

## 4. Chunking, Safe-Zone & Failure Recovery
- **Chunking**: 3–5 words per cue, max 2 lines, split at natural clause/pause boundaries; minimum cue duration `>= 0.4s`.
- **Safe Margins**: `9:16` at `y: 65%–78%` (`position: "bottom"` keeps clear of bottom platform UI); `16:9` at `y: 84%–88%`. Minimum `4.5:1` contrast.
- **Failure Recovery**:
  - If `transcribe` returns 0 words (music-only or silent clip): do not fabricate captions; inform the user.
  - If `clip.url` is missing/offline: ask user to relink media before transcribing.

## 5. Two-Signal Verification
- Run `verify_timeline` for cue overlap checks and `inspect_frame` at a dense speech timestamp to confirm readable contrast and safe margins.
