---
id: broll-director
name: B-Roll & Visual Layering Director
version: 1.0.0
description: Places and animates B-roll clips and scene overlays on v2/scene tracks synced to spoken narration without breaking a1 audio.
needsVision: true
needsAudioAnalysis: true
requiresApproval: false
destructive: false
reversible: true
fallbackBehavior: deterministic
intents:
  - broll
  - edit
keywords:
  - b-roll
  - broll
  - cutaway
  - overlay
  - reaction
  - v2
resources:
  - deterministic.engine_bus
capabilities:
  - timeline.mutate
  - speech.transcribe
  - transform.apply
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
  - Insufficient timeline duration or missing primary audio track
---

# B-Roll & Visual Layering Director

## Workflow
1. **Read Context**: Call `get_timeline`, `list_media`, `transcribe({ clipId })`, and `get_storyboard` (or `get_frames`) to inspect available assets and locate spoken concepts needing visual reinforcement.
2. **Layer Non-Destructively (3 B-Roll Paths)**:
   - **Stock B-roll**: Call `search_stock_media({ query, categories: ["video", "images"] })`, then `place_broll({ assetId, trackId: "v2", start, duration, muted: true, motionPreset })`.
   - **External URLs / Reels**: Call `import_video_url({ url })` (Tauri/MCP), then `place_broll({ url: filePath, trackId: "v2", start, duration, muted: true, motionPreset })`.
   - **Custom Vector / Motion Graphics**: Call `add_scene_node({ trackId: "scene", renderer: "svg-canvas", mode: "overlay", start, duration, codeOverride })` (crisp vector diagrams/callouts animated via `{{progress}}` / `{{t}}`) or `renderer: "canvas-2d"` for data/cards.
   - Keep `a1` dialogue intact, pace B-roll cuts at `1.5s–3.5s`, vary `motionPreset` / `set_motion_preset` across cuts (do not repeat `motion-zoom-in` on every cut), and protect the bottom caption zone (`y: 65%–82%`).
3. **Verify**: Call `verify_timeline` and `inspect_frame` at B-roll entry, midpoint, and exit timestamps.
