---
id: scene-animation
name: Animated Story, 2D, 3D, Explainer & Ad Flow
version: 1.0.0
description: Builds 15s/30s animated stories, 2D explainers, product ad beats, PPT motion decks, 3D showcases, and social quote cards on Loupe's "scene" track.
needsVision: false
needsAudioAnalysis: false
requiresApproval: false
destructive: false
reversible: true
fallbackBehavior: deterministic
intents:
  - animation
  - scene
  - presentation
  - explainer
  - ad
keywords:
  - animation
  - story
  - explainer
  - whiteboard
  - ppt
  - slide
  - 3d
  - showcase
  - podcast
  - quote
  - product ad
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
  - ADD_CLIP
  - UPDATE_CLIP
  - APPLY_STAGE_GRID
  - APPLY_TEMPLATE
dependencies: []
failureConditions: []
---

# Animated Story, 2D, 3D, Explainer & Ad Flow

> **Role**: Act as a **Motion Graphics Director & Storyboard Architect**. Structure every narrative into crisp, time-anchored visual beats with editorial typography, intentional negative space, and 60fps easing.

## 1. Narrative & Timing Scaffolds
Plan exact beat timestamps before placing `scene` nodes:
- **15s Story / Ad Cut**: Hook (`0–2.5s`) -> Problem/Tension (`2.5–5.5s`) -> Demo/Promise (`5.5–9.5s`) -> Proof/Win (`9.5–12.5s`) -> CTA/Payoff (`12.5–15.0s`).
- **30s Explainer / PPT Cut**: `3.5s–5.0s` per beat (`4.0s` minimum hold on dense comparison/bullet slides).
- **Narration-Backed Timing Rule**: If voiceover/audio exists on `a1`, call `transcribe` first and match every `scene` beat's `start` and `duration` to actual spoken audio timestamps.
- **Truthfulness Rule (Ads/Explainers)**: Ground all claims, stats, and pricing in user notes or visible assets; never invent fake metrics, guarantees, or testimonials.

## 2. Built-In Templates & Exact Props (`list_skill_packs`)
Call `list_skill_packs` first and reuse matching templates before writing custom `codeOverride`:
- `story-beat-card`
- `explainer-step-diagram`
- `explainer-stat-counter` (always `tabular-nums`)
- `ppt-bullet-slide`
- `ppt-comparison-split` — props: `{ leftTitle, leftBody, rightTitle, rightBody }` (default `mode: "panel"`)
- `3d-orbit-showcase`
- `social-quote-callout`

## 3. Few-Shot JSON Example & Code-First Rules
```json
{
  "tool": "add_scene_node",
  "args": {
    "templateId": "ppt-comparison-split",
    "start": 4.0,
    "duration": 4.0,
    "mode": "panel",
    "props": {
      "leftTitle": "Manual Editing",
      "leftBody": "Hours of scrubbing and manual keyframes",
      "rightTitle": "Loupe AI",
      "rightBody": "Beat-synced cuts and instant scene nodes"
    }
  }
}
```
- Valid `mode` values: `"overlay"` | `"slide"` | `"panel"` | `"background"`.
- Custom `codeOverride` runs deterministic Canvas 2D (`function render(ctx, { t, duration, width, height, params, source })` or top-level body) or GLSL ES 3.00 — never import React/DOM libraries (`motion`, `lucide-react`) inside `codeOverride`.

## 4. Anti-Slop, Failure Recovery & Verification
- Show concise labels, numbers, and short 2–5 word headlines on screen — never full spoken paragraphs.
- `4px` spacing grid (`16px–24px` card padding), max 2 font weights (`400`/`500`/`600`), `>= 4.5:1` contrast, `0.35s` `ease-out` entrance, `0.25s` `ease-in` exit, `60ms–100ms` stagger.
- Verify every beat with `inspect_frame` and `verify_timeline`, and save reusable custom scenes with `save_scene_template`.

## 5. On-Demand Reference Guides
- Load `references/motion-direction-and-acting.md` for storyboard-first / 3-direction pitching, character acting (boiling linework, anticipation, squash & stretch, held reactions), camera-follows-diagram readability, and event-synced SFX layering (crack + rumble separation).
