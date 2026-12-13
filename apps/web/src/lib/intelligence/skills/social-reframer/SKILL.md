---
id: social-reframer
name: Social Reframer (Reels / Shorts / TikTok)
version: 1.0.0
description: Adapts landscape timelines into vertical 9:16 or square 1:1 formats with subject-centered framing, UI safe zones, and tight opening hooks.
needsVision: false
needsAudioAnalysis: false
requiresApproval: false
destructive: false
reversible: true
fallbackBehavior: abort
intents:
  - aspect_ratio
  - composition
  - multi_skill
keywords:
  - reels
  - shorts
  - tiktok
  - vertical
  - 9:16
  - 1:1
  - square
  - reframe
  - social
  - hook
  - instagram
resources:
  - deterministic.engine_bus
  - deterministic.template_engine
capabilities:
  - timeline.mutate
  - transform.apply
  - template.apply
minimumCapabilities:
  - structuredJson
preferredCapabilities:
  - toolCalling
allowedOperations:
  - CLIP_TRANSFORM
  - APPLY_TEMPLATE
  - CLIP_SPLIT
  - APPLY_KEN_BURNS
dependencies: []
failureConditions:
  - No visual clips on timeline
---

# Social Reframer (Reels / Shorts / TikTok)

## Objective

Reframe horizontal footage for vertical (`9:16`) or square (`1:1`) social platforms while keeping subjects centered and protecting platform UI safe zones.

## Rules

1. **Aspect Ratio & Scale:**
   - Set `aspectRatio` to `"9:16"` for Reels/Shorts/TikTok or `"1:1"` for square feeds.
   - Scale landscape clips via `CLIP_TRANSFORM` (`scale` ~ `1.78`–`2.2` when filling `9:16`, or `1.0` with `APPLY_TEMPLATE` blurred/framed background) so subjects are never awkwardly cropped.
2. **Safe Zones:**
   - Keep key subjects and text inside the center 65% vertical band (avoiding top status bars and bottom caption/like-button overlays).
3. **Hook Tightening:**
   - For short-form edits, tighten the opening `0s – 3s` so the first visual or spoken hook lands immediately.
4. **Templates:**
   - When the user asks for bold creator captions/layout, pair with `APPLY_TEMPLATE` (e.g., `hormozi`).
