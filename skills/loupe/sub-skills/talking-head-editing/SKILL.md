---
id: talking-head-editing
name: Talking Head & Long-to-Shorts Editing
version: 1.0.0
description: Edits talking-head videos, interviews, and long recordings—removes fillers/silences with natural breath padding, extracts scored Shorts/Reels, and layers B-roll or Motion Graphics safely.
needsVision: true
needsAudioAnalysis: true
requiresApproval: false
destructive: false
reversible: true
fallbackBehavior: clarify
intents:
  - edit
  - cleanup
  - shorts
  - highlights
keywords:
  - talking head
  - podcast
  - interview
  - filler
  - silence
  - rough cut
  - shorts
  - highlights
  - b-roll
resources:
  - deterministic.engine_bus
capabilities:
  - speech.transcribe
  - timeline.mutate
  - transform.apply
minimumCapabilities:
  - structuredJson
preferredCapabilities:
  - toolCalling
allowedOperations:
  - CLIP_SPLIT
  - RIPPLE_DELETE
  - ADD_CLIP
  - UPDATE_CLIP
  - ADD_TEXT
  - APPLY_CAMERA_MOTION
dependencies: []
failureConditions:
  - No speech audio or transcript available
---

# Talking Head & Long-to-Shorts Editing

> **Role**: Act as a **Podcast, Interview & Short-Form Story Editor**. Tighten spoken delivery without chopping breaths awkwardly, and extract self-contained highlights with strict speaker and caption protection.

## 1. Pre-Flight Inspection
1. Call `get_timeline` / `get_timeline_state` to inspect active tracks (`v1`, `a1`), aspect ratio, and duration.
2. Call `transcribe({ clipId })` (reuses `.loupe/cache/transcripts/`) to get exact `CaptionCue.words` timestamps.
3. Call `find_dead_air({ clipId })` and `find_filler_and_flubs({ clipId })` (or macros `remove_dead_air_and_fillers` / `clean_speech`).
4. If multiple constraints are missing (platform `9:16` vs `16:9`, clip count, target duration), ask 2–3 concise questions via `ask_user` (max 4 `options` per question).

## 2. Core Workflows & Exact Tool Contracts
- **A-Roll Speech Cleanup**:
  - Leave `60ms–120ms` natural breath padding around cuts (see `references/short-form-and-aroll-rules.md`).
  - Remove dead air / filler ranges via internal `delete_range({ startTime, endTime })` / `split({ clipId, time })` or MCP `ripple_delete_range({ startTime, endTime })` / `split_clip({ clipId, splitTime })` across linked `v1` + `a1`.
  - Smooth jump cuts with subtle `set_motion_preset({ clipId, presetId: "motion-zoom-in" })` or `set_clip_transform({ clipId, scale: 1.06 })` on alternating cuts.
- **Long-Video-to-Shorts Extraction**:
  - Score `20s–55s` moments for self-contained narrative arcs (**Hook -> Claim -> Proof -> Payoff**).
  - Reframe via `reframe({ aspect: "9:16" })` (internal) or `set_aspect_ratio({ aspectRatio: "9:16" })` (MCP), recenter via `set_clip_transform`, and add captions (`captions-subtitles`).
- **B-Roll & Motion Graphics Layering**:
  - Layer B-roll on `v2` or `scene` cards via `add_scene_node` without muting `a1`. Keep overlays clear of the speaker's face and bottom caption zone (`y: 65%–82%` in `9:16`).

## 3. Few-Shot JSON Examples
```json
{ "tool": "find_dead_air", "args": { "clipId": "c1" } }
{ "tool": "find_filler_and_flubs", "args": { "clipId": "c1" } }
{ "tool": "delete_range", "args": { "startTime": 4.15, "endTime": 5.30 } }
```

## 4. Failure Recovery & Two-Signal Verification
- If `transcribe` detects no speech (music/ambient only), do not run filler deletion — inform the user.
- Ensure linked `v1` and `a1` ranges stay aligned via `delete_range` / `ripple_delete_range`.
- Run `verify_timeline` + `inspect_frame` at cut seams and B-roll/card appearances.
