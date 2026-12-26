---
id: social-reframer
name: Social Media Reframer (Reels / Shorts / TikTok)
version: 1.0.0
description: Reframes timelines across 16:9, 9:16, 1:1, and 21:9, recenters subjects, and places safe-zone captions and titles.
needsVision: true
needsAudioAnalysis: true
requiresApproval: false
destructive: false
reversible: true
fallbackBehavior: deterministic
intents:
  - reframe
  - layout
  - caption
keywords:
  - reels
  - shorts
  - tiktok
  - vertical
  - 9:16
  - reframe
  - aspect
resources:
  - deterministic.engine_bus
capabilities:
  - timeline.mutate
  - transform.apply
  - speech.transcribe
minimumCapabilities:
  - structuredJson
preferredCapabilities:
  - toolCalling
allowedOperations:
  - CLIP_SPLIT
  - ADD_TEXT
  - APPLY_CAMERA_MOTION
  - APPLY_TEMPLATE
  - CLIP_TRANSFORM
dependencies: []
failureConditions: []
---

# Social Media Reframer

## Workflow
1. **Reframe Canvas**: Call `reframe({ aspect })` (internal; or `social_reframe({ aspect })` macro). MCP-only equivalent: `set_aspect_ratio({ aspectRatio })`. Valid values: `"16:9" | "9:16" | "1:1" | "21:9"`.
2. **Recenter & Pace**:
   - Inspect frames via `inspect_frame`; recenter off-center subjects using MCP-only `set_clip_transform({ clipId, x, y, scale })` (do not use `set_motion_preset` / `motion-zoom-in` to recenter static framing).
   - Add timed captions: call `transcribe({ clipId })` then `add_captions({ clipId, style: "clean", position: "bottom" })` or `set_caption_style({ styleId: "hormozi" })`.
   - Keep text/captions inside `5%–95%` horizontal and `10%–80%` vertical safe margins in `9:16`.
3. **Verify**: Run `verify_timeline` and `inspect_frame` at key timestamps.
