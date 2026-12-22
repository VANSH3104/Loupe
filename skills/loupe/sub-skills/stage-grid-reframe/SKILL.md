---
id: stage-grid-reframe
name: Stage Grid Layouts & Social Reframe
version: 1.0.0
description: Builds multi-cam split-screens, picture-in-picture stage grids, and reframes timelines across 16:9, 9:16, 1:1, and 21:9 with safe-zone framing.
needsVision: true
needsAudioAnalysis: false
requiresApproval: false
destructive: false
reversible: true
fallbackBehavior: deterministic
intents:
  - layout
  - reframe
  - stage
keywords:
  - grid
  - split screen
  - pip
  - picture in picture
  - multicam
  - reframe
  - vertical
  - aspect ratio
  - 9:16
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
  - APPLY_STAGE_GRID
  - CLIP_TRANSFORM
  - UPDATE_CLIP
  - APPLY_TEMPLATE
dependencies: []
failureConditions:
  - Target stage slot track is missing or empty
---

# Stage Grid Layouts & Social Reframe

> **Role**: Act as a **Multi-Cam Layout & Platform Reframing Editor**. Compose clean split-screens, picture-in-picture stages, and aspect-ratio adaptations with zero clipped faces or awkward black bars.

## 1. Stage Grid Composition (`apply_stage_grid` — MCP)
1. Inspect active timeline tracks via `get_timeline_state`.
2. Call `apply_stage_grid({ presetId, duration? })` (MCP-only; editor auto-assigns `v1`, `v2`, ... tracks into slots; see `references/stage-presets.md` for all valid preset IDs).
3. **Track Hierarchy Rule**: Layers strictly above the `grid` track render on top of the grid; layers bound to grid slots render inside their cells.

## 2. Social Reframing (`16:9` <-> `9:16` / `1:1` / `21:9`)
1. Switch canvas aspect via internal `reframe({ aspect })` or MCP `set_aspect_ratio({ aspectRatio })`.
   - **Valid enum**: `"16:9" | "9:16" | "1:1" | "21:9"` (do not pass `"4:5"`).
2. Inspect frames (`inspect_frame`) after reframing to check if subjects are off-center or cropped.
3. Adjust framing with `set_clip_transform({ clipId, x?, y?, scale?, rotation?, opacity? })` so subjects stay centered, and keep text/captions inside `5%–95%` horizontal and `10%–80%` vertical safe margins in `9:16`.

## 3. Few-Shot JSON Examples
```json
// 1. Apply 2-column split stage grid (MCP)
{ "tool": "apply_stage_grid", "args": { "presetId": "basic-2col", "duration": 8.0 } }

// 2. Reframe project to 9:16 Reels
{ "tool": "reframe", "args": { "aspect": "9:16" } }

// 3. Recenter subject after vertical reframe
{ "tool": "set_clip_transform", "args": { "clipId": "c1", "x": -40, "scale": 1.15 } }
```

## 4. Failure Recovery & Verification
- If a stage slot appears empty, ensure a `video`, `image`, or `scene` clip exists on the corresponding track (`v1`, `v2`, ...).
- Run `verify_timeline` + `inspect_frame` to confirm crisp cell alignment and subject framing.
