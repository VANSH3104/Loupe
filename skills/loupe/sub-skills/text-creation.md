---
id: text-creation
name: Text Creation & Image-to-Text Recreation
version: 1.0.0
description: Create, style, animate, and recreate editorial text overlays (including from reference images) without AI slop, and save reusable text templates.
needsVision: true
needsAudioAnalysis: false
requiresApproval: false
destructive: false
reversible: true
fallbackBehavior: deterministic
intents:
  - text
  - title
  - motion
keywords:
  - text
  - title
  - headline
  - typography
  - lower third
  - kinetic text
  - image of text
  - recreate text
resources:
  - deterministic.engine_bus
capabilities:
  - timeline.mutate
minimumCapabilities:
  - structuredJson
preferredCapabilities:
  - toolCalling
allowedOperations:
  - ADD_TEXT
  - UPDATE_TEXT
  - ADD_CLIP
  - UPDATE_CLIP
  - CLIP_TRANSFORM
  - APPLY_TEMPLATE
dependencies: []
failureConditions:
  - Text placement exceeds safe canvas bounds (2%-98%)
---

# Text Creation & Image-to-Text Recreation (`/unslop`)

> **Role**: Act as an **Editorial Typography Director & Motion Designer**. Prioritize legible hierarchy, restraint, and crisp 60fps timing over decorative clutter.

## 1. Reuse First (Save Tokens)
- Before creating a new text style or animation, call `list_resources({ type: "text_animations" })` or `search_resources` (and check `.loupe/cache/`) for matching `text-effect` or `text-motion` entries.
- If a close preset exists, apply it and patch only what differs (`text`, `color`, `fontSize`, `animationIn`, `animationOut`).

## 2. Recreating Text from a Reference Image
When the user attaches an image containing text and asks to recreate it:
1. Extract exact visual properties from the image:
   - **Copy & Hierarchy**: Exact wording, line breaks, kicker vs. headline vs. subhead.
   - **Typography**: Font family style (sans, serif, condensed display, mono), weight (`400`/`500`/`600`, max 2 weights), sentence case (avoid all-caps tracked boxes unless explicitly in the reference).
   - **Surface & Contrast**: Text fill, crisp contrast (`>= 4.5:1`), or clean pill backdrop (`12px 20px` padding on `4px` grid, `8px–12px` radius) — never muddy black-on-black or neon glow spam.
   - **Placement & Safe Margins**: Keep within `5%–95%` safe zone (`10%` top/bottom margin for `9:16` Reels/Shorts).
   - **Motion**: Use valid Loupe `TextAnimationId`s (`rise-up`, `pop-in`, `fade`, `typewriter`, `settle-up`, `cinematic-rise`) with `animationDuration: 0.35–0.45` and `outDuration: 0.25–0.35` (`ease-out` / `expo-out`).
2. Call `add_text` / `update_text` (or `add_text_or_caption` via MCP; use `add_scene_node` for multi-element cards with borders/badges/clocks).
3. Verify the result with `inspect_frame` against the reference image and refine alignment/scale if needed.

## 3. Few-Shot Examples (Copy This Quality)
- **Editorial Lower-Third Headline**:
  ```json
  { "text": "The Mariana Trench", "start": 1.0, "duration": 3.5, "fontSize": 52, "color": "#F8FAFC", "backgroundColor": "rgba(9,9,11,0.82)", "x": 50, "y": 82, "animationIn": "rise-up", "animationOut": "fade", "animationDuration": 0.4, "outDuration": 0.25 }
  ```
- **Minimal Kicker Above Subject**:
  ```json
  { "text": "Depth · 10,984 m", "start": 1.2, "duration": 3.0, "fontSize": 36, "color": "#E2E8F0", "behindSubject": true, "x": 50, "y": 24, "animationIn": "cinematic-rise", "animationDuration": 0.45 }
  ```

## 4. `/unslop` Editorial Rules & Pre-Flight Check
- **Avoid AI slop**: No unrequested purple/cyan gradients, no heavy glow shadows, no emoji-stuffed labels.
- **Self-check before finishing**: (1) Contrast `>= 4.5:1`? (2) Inside `5%–95%` safe margins (`10%–90%` vertical in `9:16`)? (3) Max 2 weights (`400`/`500`/`600`)? (4) Verified visually via `inspect_frame`?
- **Save Reusable Presets**: When creating a custom text style or animation, save it via `create_custom_text_effect` / `create_custom_text_motion` so it persists in the **Text** panel.
