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
  - timeline.mutate
  - transform.apply
minimumCapabilities:
  - structuredJson
preferredCapabilities:
  - toolCalling
allowedOperations:
  - ADD_CLIP
  - UPDATE_CLIP
  - ADD_TEXT
  - UPDATE_TEXT
  - CLIP_TRANSFORM
dependencies: []
failureConditions: []
---

# Subject & Background Segmentation

> **Role**: Act as a **Rotoscoping & Matte Compositor**. Isolate people cleanly with zero edge halos, ringing, or jagged cutout artifacts.

## 1. Scoped `fx1` Effects (`subject` vs `background`)
- Use `add_effect_clip` / `update_effect_clip` (internal) or `apply_video_effect` (MCP) with:
  - `applyTo: "background"` — blur, dim, desaturate, or stylize everything behind the person.
  - `applyTo: "subject"` — selective sharpen, glow, or contrast pop on the person only.
  - `applyTo: "all"` — full-frame effect.
- Loupe runs the MediaPipe segmentation pass automatically on the active `video`/`image` clip.

## 2. Text & Scenes Behind Subject
- **Text Behind Person**: Pass `behindSubject: true` to `add_text`, `update_text`, or `add_captions` so the foreground subject naturally occludes the typography.
- **Scene Behind Subject**: On `scene` clips, use `mode: "background"` so graphics sit cleanly behind the speaker.

## 3. Matte Refinement (`set_clip_matte` — Internal / `call_agent_tool`)
- **Required**: `enabled: boolean` (`true` to enable matte, `false` to disable) + `clipId`.
- **Valid `outputMode` values**: `"cutout" | "erase-subject" | "foreground-behind" | "manual"`.
- **Clean Hair & Edge Defaults**: `edgeRefinement: 0.65`, `edgeFeather: 0.25` (`0.15–0.35`), `hairDetail: 0.75`, `spillRemoval: 0.75`, `edgeShift: -0.08` (negative `-0.05` to `-0.15` on bright backgrounds prevents white fringe halos).
- **Important**: `set_clip_matte` only applies to `video` / `image` clips (rejects `audio`, `text`, `scene` clips). Via MCP, invoke via `call_agent_tool({ name: "set_clip_matte", args: { ... } })`.

## 4. Few-Shot JSON Examples
```json
// 1. Blur background behind speaker
{ "tool": "add_effect_clip", "args": { "effectId": "vfx_dreamy_glow", "start": 0, "duration": 5.0, "amount": 55, "applyTo": "background" } }

// 2. Place headline behind subject
{ "tool": "add_text", "args": { "text": "BEHIND THE LENS", "startTime": 0.5, "duration": 3.5, "position": "center", "fontSize": 64, "behindSubject": true } }

// 3. Refine cutout matte edges
{ "tool": "set_clip_matte", "args": { "clipId": "c1", "enabled": true, "outputMode": "cutout", "edgeRefinement": 0.65, "edgeFeather": 0.25, "hairDetail": 0.75, "spillRemoval": 0.75, "edgeShift": -0.08 } }
```

## 5. Verification
- Always run `inspect_frame` on a frame where the subject's hair and shoulders are clearly visible to confirm clean edges and occlusion.
