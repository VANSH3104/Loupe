# Product Promo Shot Recipes

On-demand shot vocabulary distilled from **Video ShotCraft** (`Vincentwei1021/video-shotcraft`) — mapped to Loupe's `set_motion_preset`, `apply_camera_motion`, `create_custom_motion`, and `scene` track.

---

## Core Rule: Real-Product Fidelity
Build promos around **actual screenshots, screen recordings, or real UI frames** on the timeline. Never invent fake product UI states, hallucinated text, or distorted button labels.

---

## Reusable Shot Recipes

| Shot Card | Purpose | Camera & Timing Recipe | Loupe Execution |
|---|---|---|---|
| **cursor-flyover** | Feature demo / CTA click | Ease camera to follow cursor toward target control (`0.45s–0.65s`, `ease-out`) → brief hover pause (`0.15s`) → radial click ripple at exact click timestamp `T` → pull back / transition to finished result with short 2–5 word label. | `create_custom_motion` for pan+zoom (`scale: 1.0 → 1.35`) + `scene` overlay for cursor/click ripple + subtle click SFX at `T`. |
| **hero-push-in** | Opening hook / reveal | Subtle continuous zoom (`1.0 → 1.08`) over `2.0s–3.5s` with clean fade/slide-up headline (`0.35s` `ease-out`). | `set_motion_preset({ presetId: "motion-zoom-in" })` or custom Ken Burns keyframes. |
| **2.5d-ui-tilt** | Show depth on flat screenshots | Gentle perspective tilt/drift while highlighting one callout region and dimming the rest (`opacity: 0.45`). | `scene` (`canvas-2d` or `three-3d`) overlay/background frame around the real screenshot. |
| **callout-focus-hold** | Spotlight a single metric or button | Fast pan/zoom in (`0.35s`), hold steady (`1.8s–2.5s`) with thin hairline box/label, then release (`0.35s`). | `create_custom_motion` with 4 keyframes (start → in → hold → out) + concise `add_text` label. |
| **whip-cut-seam** | High-energy jump between two feature states | `0.25s–0.35s` `ease-out` whip pan or directional slide anchored across the exact cut boundary. | `apply_camera_motion({ presetId: "motion-whip-pan", startTime: cutTime, duration: 0.35, easing: "ease-out" })`. |
| **payoff-pullback** | Final summary / CTA beat | Pull out smoothly (`scale: 1.2 → 1.0`) to reveal the complete output, holding `1.2s–2.0s` for the final tagline. | `set_motion_preset` / `create_custom_motion` + `social-quote-callout` or clean closing title. |

---

## Sequencing a 10–15s Feature Promo
1. **Context (`0.0–1.5s`)**: Establish the real app screen with a gentle `hero-push-in`.
2. **Action (`1.5–4.5s`)**: Run `cursor-flyover` directly to the feature trigger (include click ripple + crisp UI click SFX at the exact impact frame).
3. **Result / Callout (`4.5–8.0s`)**: Transition via `whip-cut-seam` into the finished output and run `callout-focus-hold` on the key proof point.
4. **Payoff (`8.0–10.0s`)**: `payoff-pullback` with a short 2–5 word label (`"Export in one click"`).

Verify seams with `inspect_frame` at `cutTime - 0.15s`, `cutTime + 0.15s`, and the exact click-ripple frame.
