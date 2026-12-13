---
id: segmentation-masking
name: Subject & Background Segmentation
version: 1.0.0
description: Scopes video effects to All, Subject, or Background and places text behind detected people using Loupe's MediaPipe segmentation pipeline.
needsVision: false
needsAudioAnalysis: false
requiresApproval: false
destructive: false
reversible: true
fallbackBehavior: deterministic
intents:
  - mask
  - segmentation
keywords:
  - subject
  - background
  - mask
  - behind person
  - isolate
  - blur background
resources:
  - deterministic.engine_bus
capabilities:
  - segmentation.apply
minimumCapabilities:
  - structuredJson
preferredCapabilities:
  - toolCalling
allowedOperations:
  - APPLY_EFFECT
  - CLIP_TRANSFORM
dependencies: []
failureConditions: []
---

# Subject & Background Segmentation

Loupe's `VideoPlayer` runs MediaPipe Selfie/Subject Segmentation natively (`renderForegroundPersonMask`).

## Rules
1. To apply an effect only to the person or only to the background, set `applyTo: "subject"` or `applyTo: "background"` on the `fx1` effect clip (`apply_video_effect`).
2. To place text behind a speaker, set `behindSubject: true` on the text clip.
3. Never write custom segmentation or matting code inside GLSL shaders—the editor compositor handles foreground/background separation automatically.
