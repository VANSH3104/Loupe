---
id: loupe
name: Loupe
version: 1.0.0
description: Lightweight master entry skill that analyzes user intent and routes to Loupe sub-skills for video effects, segmentation, color grading, motion, captions, or user-needs discovery.
needsVision: false
needsAudioAnalysis: false
requiresApproval: false
destructive: false
reversible: true
fallbackBehavior: clarify
intents:
  - edit
  - effect
  - color
  - motion
  - caption
keywords:
  - loupe
  - edit
  - effect
  - skill
  - setup
resources:
  - deterministic.engine_bus
capabilities:
  - timeline.inspect
minimumCapabilities:
  - structuredJson
preferredCapabilities:
  - toolCalling
allowedOperations:
  - APPLY_EFFECT
  - APPLY_COLOR_GRADE
  - CLIP_TRANSFORM
  - APPLY_TEMPLATE
dependencies: []
failureConditions:
  - User intent is ambiguous without project context
---

# Loupe

Use this lightweight master skill as the entry point for all Loupe Studio edits. Load only the specific sub-skill needed for the task instead of guessing or duplicating logic.

## Routing Table

| User Intent | Sub-Skill File | When to Load |
|---|---|---|
| First-run setup or vague prompt ("make this good", "edit this video") | `sub-skills/user-needs.md` (`user-needs`) | Ask 2-3 concise questions before making edits |
| Visual effects, shaders, ripples, glow, blur | `sub-skills/video-effects.md` (`video-effects`) | Creating or tweaking `fx1` effects (`apply_video_effect`) |
| Subject vs background isolation or text behind person | `sub-skills/segmentation-masking.md` (`segmentation-masking`) | Scoping effects or text to `all` / `subject` / `background` |
| Color grade, LUTs, warmth, contrast, film look | `sub-skills/color-grading.md` (`color-grading`) | Applying LUTs or color adjustments (`apply_color_grade`) |
| Camera zooms, pans, shakes, or text animations | `sub-skills/motion-effects.md` (`motion-effects`) | Adding motion presets (`apply_camera_motion`) |
| Subtitles, speech captions, Hindi/English text | `sub-skills/captions-subtitles.md` (`captions-subtitles`) | Always `transcribe` before `add_text_or_caption` |

## Core Rules
1. **Reuse existing assets first**: Call `suggest_assets` before inventing a new custom effect or preset.
2. **Timeline-first**: Apply effects directly onto `fx1` using `apply_video_effect` with clean parameters so the user can tweak sliders in the inspector and click **Save to Templates**.
3. **Separation of duties**: Output clean effect code, `paramsSchema`, and `previewState.filterCss`; Loupe's editor runtime handles `All / Subject / Background` segmentation and timeline UI.
4. **Auto-planning & multi-agent delegation**: For brand-new projects with no existing plan or large multi-track tasks, automatically enter planning mode first, use all relevant sub-skills, and split independent work across specialized sub-agents.
4. **Verify**: Run `inspect_frame` and `verify_timeline` after visual or structural timeline edits.
