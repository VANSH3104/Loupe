---
id: user-needs
name: User Needs & Setup Discovery
version: 1.0.0
description: Understands the user's editing goals, target platform, visual style, and language preferences during setup or when a prompt is broad.
needsVision: false
needsAudioAnalysis: false
requiresApproval: false
destructive: false
reversible: true
fallbackBehavior: clarify
intents:
  - setup
  - clarify
keywords:
  - setup
  - onboarding
  - needs
  - preferences
  - help
resources:
  - deterministic.engine_bus
capabilities:
  - timeline.inspect
minimumCapabilities:
  - structuredJson
preferredCapabilities:
  - toolCalling
allowedOperations:
  - SET_ASPECT_RATIO
  - APPLY_TEMPLATE
dependencies: []
failureConditions: []
---

# User Needs & Setup Discovery

Activate this skill on first-time setup or when the user gives a broad request (for example "edit this video", "make it look good", "prepare for social media") without specifying format or style.

## Discovery Questions (Ask Once, Concisely)

Ask 2 to 3 short questions in one turn (using interactive choices or bullet options):
1. **Target platform & aspect ratio**: Reels/Shorts (`9:16`), YouTube (`16:9`), or Square (`1:1`)?
2. **Visual vibe**: Clean/natural, cinematic film, high-energy punchy, or soft/dreamy?
3. **Captions & language**: Need auto-captions (English, Hindi, Hinglish) or no captions?
4. **Effect scope** (if adding effects): Apply to `All`, `Subject` only, or `Background` only?

## Persistence
- Once the user answers, apply the baseline settings (such as `set_aspect_ratio`) and respect those preferences for the rest of the project session without re-asking.
