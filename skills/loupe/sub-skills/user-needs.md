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
  - timeline.mutate
  - template.apply
minimumCapabilities:
  - structuredJson
preferredCapabilities:
  - toolCalling
allowedOperations:
  - APPLY_TEMPLATE
dependencies: []
failureConditions: []
---

# User Needs & Setup Discovery

Activate on first-time setup or when the prompt is broad ("edit this video", "make it look good") without specifying format or style.

1. Call `ask_user` with **2–3 concise questions**:
   - **Target Platform / Aspect**: `9:16` (Reels/Shorts/TikTok, `10%` top/bottom safe margins), `16:9` (YouTube/Desktop), or `1:1` (Square) — then apply via `reframe` (internal) or `set_aspect_ratio` (MCP).
   - **Visual Vibe**: Suggest concrete Loupe looks/palettes (`Kodak Portra 400`, `Moody Noir`, `sepia-archive`, `abyssal-blue`, or `Natural`).
   - **Captions & Language**: English, Hindi, or Hinglish (`captions-subtitles` skill).
2. Load the matching Loupe sub-skills (`text-creation`, `color-grading`, `motion-effects`, `captions-subtitles`, `template-scene`) and execute cleanly.
