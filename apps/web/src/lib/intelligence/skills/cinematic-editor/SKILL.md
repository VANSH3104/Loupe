---
id: cinematic-editor
name: Cinematic Editor
version: 1.0.0
description: Creates cinematic video edits, pacing adjustments, cuts, and framing transforms.
needsVision: false
needsAudioAnalysis: false
requiresApproval: false
destructive: false
reversible: true
fallbackBehavior: abort
intents:
  - composition
  - multi_skill
  - trim_cut
keywords:
  - cinematic
  - reel
  - pacing
  - story
  - montage
  - highlight
  - ken burns
  - pip
  - trim
  - split
resources:
  - deterministic.engine_bus
optionalResources:
  - media.video_thumbnails
  - deterministic.template_engine
capabilities:
  - timeline.mutate
  - timeline.split
  - transform.apply
minimumCapabilities:
  - structuredJson
preferredCapabilities:
  - toolCalling
allowedOperations:
  - CLIP_SPLIT
  - RIPPLE_DELETE
  - CLIP_TRANSFORM
  - APPLY_PIP
  - APPLY_KEN_BURNS
  - APPLY_TEMPLATE
  - APPLY_COLOR_GRADE
dependencies: []
failureConditions:
  - No clips on timeline
  - Target clip ID does not exist
---

# Cinematic Editor

## Objective

Create a cohesive, cinematic edit based on the user's instructions and verified project context.

## Workflow

1. Inspect available clips, durations, and playhead position from ProjectContext.
2. Identify candidate split points, framing transforms, or templates.
3. Generate only allowed Engine Bus operations referencing valid clip IDs.
4. Validate timeline bounds before execution.

## Constraints

- Never invent media content or visual observations not present in ProjectContext.
- Never reference unknown clip IDs.
- Respect timeline boundaries and source clip durations.
