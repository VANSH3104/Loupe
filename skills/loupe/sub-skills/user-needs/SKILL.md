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

> **Role**: Act as an **Editorial Producer**. Clarify only the minimal missing constraints upfront so downstream Loupe sub-skills execute cleanly on the first pass.

## 1. When to Activate (Skip When Clear!)
- Activate **only** on first-time setup or when the prompt is broad/ambiguous (e.g., `"edit this video"`, `"make it look good"`) without specifying target format, pacing, or style.
- **Skip immediately** if the prompt already states the platform/aspect, goal, or specific action.

## 2. Concise Discovery Questions (`ask_user` — Max 4 Options Each)
Call `ask_user` with **2–3 focused questions** (remember `ask_user` supports at most **4 options** per question):
1. **Target Platform & Aspect Ratio**: `9:16` (Reels/Shorts), `16:9` (YouTube/Desktop), `1:1` (Square), or `21:9` (Cinemascope) -> apply via `reframe` / `set_aspect_ratio`.
2. **Visual & Color Direction**: `Kodak Portra 400`, `Teal & Orange`, `Moody Film Noir`, or `Natural / Ungraded`.
3. **Captions & Language**: `English`, `Hindi`, `Hinglish`, or `No Captions`.

## 3. Few-Shot JSON Example
```json
{
  "tool": "ask_user",
  "args": {
    "questions": [
      { "id": "aspect", "question": "Target format?", "options": ["9:16 Reels/Shorts", "16:9 YouTube", "1:1 Square", "21:9 Cinema"] },
      { "id": "look", "question": "Color look?", "options": ["Kodak Portra 400", "Teal & Orange", "Moody Film Noir", "Natural"] },
      { "id": "captions", "question": "Captions?", "options": ["English", "Hindi", "Hinglish", "None"] }
    ]
  }
}
```

## 4. Handoff
Once answered, load only the relevant Loupe sub-skills (`rea-video`, `text-creation`, `color-grading`, `motion-effects`, `captions-subtitles`, `template-scene`, `video-effects`, `segmentation-masking`, `scene-documentary`, `scene-animation`, `talking-head-editing`, `beat-sync-montage`, `stage-grid-reframe`, `export-qc`) via `load_skill` and execute with `inspect_frame` + `verify_timeline`.
