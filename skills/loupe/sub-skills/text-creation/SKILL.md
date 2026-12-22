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
  - template.apply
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
1. Call `list_resources({ type: "text_animations" })` or `list_resources({ type: "fonts" })` / `search_resources` before authoring custom text effects.
2. **Valid `EDITOR_FONT_FAMILIES`**: `"inter"`, `"space-grotesk"`, `"jetbrains-mono"`, `"montserrat"`, `"poppins"`, `"bebas-neue"`, `"anton"`, `"archivo-black"`, `"dm-serif-display"`, `"bangers"`, `"pacifico"`, `"permanent-marker"`.
3. **All 27 Valid `TextAnimationId`s**:
   `"none"`, `"fade"`, `"blur-in"`, `"breathe"`, `"typewriter"`, `"glitch"`, `"wipe"`, `"rise-up"`, `"drop-in"`, `"slide-left"`, `"slide-right"`, `"settle-up"`, `"settle-down"`, `"zoom-in"`, `"zoom-out"`, `"pop-in"`, `"cinematic-rise"`, `"focus-pop"`, `"rotate-in"`, `"bounce"`, `"pulse"`, `"slam"`, `"swing-in"`, `"elastic-pop"`, `"whip-left"`, `"whip-right"`, `"float"`.

## 2. Exact Tool Contracts & Image-to-Text Flow
- **Internal `add_text` / `update_text`**:
  `add_text({ text, startTime, duration, position?: "top" | "center" | "bottom", textAlign?: "left" | "center" | "right", fontFamily?, fontSize?, fontWeight?, color?, backgroundColor?, animationIn?, animationOut?, behindSubject?, dryRun? })`
  *(Note: `add_text` uses `startTime` and `position: "top"|"center"|"bottom"`, NOT `start`, `x`, `y`, `animationDuration`, or `outDuration`. Use `source_apply` / `timeline.tsx` when exact `animationDuration`/`outDuration` or pixel `x`/`y` are required, or `add_scene_node` for bordered multi-element cards.)*
- **MCP**: `add_text_or_caption({ text, startTime?, duration?, fontSize?, color?, behindSubject? })` or `call_agent_tool({ name: "add_text", args: ... })`.
- See `references/image-to-text-audit.md` when recreating text from a reference image.

## 3. Few-Shot JSON Examples
```json
// Editorial lower-third headline
{
  "tool": "add_text",
  "args": {
    "text": "The Mariana Trench",
    "startTime": 1.0,
    "duration": 3.5,
    "position": "bottom",
    "textAlign": "center",
    "fontFamily": "inter",
    "fontSize": 52,
    "fontWeight": 600,
    "color": "#F8FAFC",
    "backgroundColor": "rgba(9,9,11,0.82)",
    "animationIn": "rise-up",
    "animationOut": "fade"
  }
}

// Kicker placed behind detected speaker
{
  "tool": "add_text",
  "args": {
    "text": "Depth · 10,984 m",
    "startTime": 1.2,
    "duration": 3.0,
    "position": "top",
    "fontSize": 36,
    "color": "#E2E8F0",
    "behindSubject": true,
    "animationIn": "cinematic-rise"
  }
}
```

## 4. Custom Presets, Failure Recovery & Verification
- Save custom text styles/animations via `create_custom_text_effect` / `create_custom_text_motion` (if Sucrase/TSX compilation fails, simplify to clean inline CSS/transform properties).
- Verify safe margins (`5%–95%` horizontal, `10%–90%` vertical in `9:16`), contrast `>= 4.5:1`, max 2 font weights, and visual output via `inspect_frame`.
