---
id: scene-shotcraft
name: Product Promo & Screen-Recording ShotCraft
version: 1.0.0
description: Turns real product screenshots and screen recordings into crisp launch promos using structured shot recipes (cursor-flyover, 2.5d-ui-tilt, callout-focus-hold, whip-cut-seam) on Loupe's timeline.
needsVision: false
needsAudioAnalysis: false
requiresApproval: false
destructive: false
reversible: true
fallbackBehavior: deterministic
intents:
  - ad
  - motion
  - scene
  - promotion
keywords:
  - shotcraft
  - product promo
  - launch video
  - cursor flyover
  - screen recording
  - feature demo
  - saas demo
resources:
  - deterministic.engine_bus
capabilities:
  - timeline.mutate
  - transform.apply
  - template.apply
minimumCapabilities:
  - structuredJson
preferredCapabilities:
  - toolCalling
allowedOperations:
  - ADD_CLIP
  - UPDATE_CLIP
  - APPLY_CAMERA_MOTION
  - CLIP_TRANSFORM
  - APPLY_TEMPLATE
dependencies: []
failureConditions: []
---

# Product Promo & Screen-Recording ShotCraft

> **Role**: Act as a **Product Launch Video Director**. Transform plain screen recordings and real UI screenshots into crisp, high-trust promo videos where every frame matches the actual product.

## 1. Real-Product Fidelity Rule
- Always anchor promos in **real uploaded screenshots or screen recordings** on the timeline.
- Never invent fake UI chrome, hallucinated analytics, distorted button labels, or bogus pricing/claims.

## 2. Core Shot Recipes (Video ShotCraft Pattern)
Load `motion-effects` `references/product-promo-shots.md` for full timing tables:
- **`hero-push-in`**: gentle `1.0 → 1.08` zoom establishing context (`0.0–1.5s`).
- **`cursor-flyover`**: camera tracks cursor smoothly to the target button (`0.45s–0.65s` `ease-out`) → brief hover pause (`0.15s`) → radial click ripple at exact click frame `T` + crisp click SFX.
- **`2.5d-ui-tilt`**: subtle angled perspective drift around a flat screenshot, dimming inactive areas (`0.45`).
- **`callout-focus-hold`**: fast push into one key control/output, hold `1.8s–2.5s` with a concise 2–5 word label.
- **`whip-cut-seam`**: `0.25s–0.35s` `ease-out` directional whip between before/after states.
- **`payoff-pullback`**: pull out (`1.2 → 1.0`) revealing the finished result with a clean final tagline.

## 3. Loupe Execution Contract
- Combine `create_custom_motion` / `apply_camera_motion` on the real footage clip with crisp `scene` overlays (cursor + ripple + callout label) and short `add_text` headlines.
- **Few-shot example**:
```json
{
  "tool": "apply_camera_motion",
  "args": {
    "clipId": "c1",
    "presetId": "motion-whip-pan",
    "startTime": 4.5,
    "duration": 0.35,
    "easing": "ease-out",
    "intensity": 0.85
  }
}
```
- Pair click ripples and state transitions with crisp SFX cues (see `sound-design-sfx`).

## 4. Verification
- Check `inspect_frame` at the exact click-ripple frame, every cut seam (`cutTime ± 0.15s`), and the payoff hold.
- Confirm real UI text remains sharp and uncropped, then run `verify_timeline`.
