# Motion Direction, Character Acting & Diagram Choreography

On-demand craft guide distilled from **Lemo Opuscar**, **ClaudeAnimationBase (`ANIMATION_GUIDE.md`)**, **Huashu Design**, and **Earshot** — adapted to Loupe's deterministic `scene` track (`canvas-2d` / `svg-canvas` / `three-3d` / `glsl`).

---

## 1. Storyboard-First & Multi-Direction Pitch (Lemo Opuscar + Huashu Design)
Before writing heavy `codeOverride` blocks or placing a multi-beat sequence:
1. **Pick or pitch a clear visual direction** (when the user hasn't specified one, offer **3 concise style directions** before building the full timeline):
   - *Editorial Isometric Infographic* — crisp muted palette, clean axonometric depth, thin vector strokes, data callouts.
   - *Tactile / Paper-Cut / Ink Wash* — layered paper shadows or organic wash fills, subtle grain, warm off-white grounds.
   - *Technical CAD / Blueprint* — dark slate or warm drafting paper, grid ticks, hairline callout leaders, `tabular-nums`.
   - *Archival Documentary* — high-contrast halftone/monochrome accents, subtle film weave, date/location stamps.
2. **Present a beat-by-beat storyboard** (shot timestamp, visual focal point, camera move, transition, and SFX cue) before executing expensive multi-scene builds.
3. **Separate Direction from Technique**: lock pacing, mood, and transition intent first; pick the exact renderer (`canvas-2d` / `svg-canvas` / `three-3d` / `glsl`) and code helpers second.
4. **Lock Real Brand Specs**: when animating a real product or brand, reuse its actual hex colors, logos, and screenshots rather than inventing generic AI palettes.

---

## 2. Character Acting & Hand-Painted Feel (ClaudeAnimationBase)
For mascot, story, or expressive explainer scenes:
- **Avoid flat digital primitives**: raw rectangles and uniform-stroke circles look stiff. Add subtle organic line variation, layered wash fills, and soft shadows.
- **Boiling Linework (~12 fps wobble)**: reseed jitter at `const boilFrame = Math.floor(t * 12)` so hand-drawn outlines gently breathe, while using a **fixed deterministic hash** (`hash(i)`) for elements that must stay anchored (stars, ground tufts, prop positions).
- **Classical Animation Principles in Code**:
  - *Anticipation*: brief counter-move (e.g., 10–15% crouch or wind-up for `0.12s–0.2s`) before the main action.
  - *Squash & Stretch*: preserve perceived volume (`scaleX = 1 / sq`, `scaleY = sq`) on impacts and leaps.
  - *Slow In / Slow Out*: never use linear ramps for organic motion; use cubic `easeOut`, `easeInOut`, or subtle `backOut` overshoot.
  - *Hold on Reactions*: after a gag, reveal, or emotional turn, hold the character's final expression for `0.6s–1.2s` so the viewer reads it.
- **Show, Don't Tell**: on pure character-acting shots, let pose, silhouette, and eye-line carry the beat — avoid unnecessary caption text clutter.
- **Contact-Sheet Check**: inspect key moments with `inspect_frame` (entrance, peak action, reaction hold, exit) before moving on.

---

## 3. Camera-Follows-Diagram Readability (Huashu Design)
For step-by-step process explainers (`Step 1 → Step 2 → Step 3`):
- **Keep labels readable during every camera move**: maintain `>= 4.5:1` contrast and size labels so they stay legible even while zoomed out or panning between nodes.
- **Dwell on the active step**: ease quickly (`0.4s–0.6s`) between steps, then **hold long enough to read** (minimum `1.8s–2.5s` per short step, `3.5s–4.0s` for dense comparisons).
- **Anchor spatial continuity**: draw the connecting path/rail first and pan/zoom the camera across the same coordinate space instead of hard-cutting unrelated cards.
- **Progressive highlight**: dim inactive steps slightly (`opacity: 0.4–0.55`) while keeping the active node crisp (`1.0`).

---

## 4. Event-Synced Audio Layering (Earshot Pattern)
When pairing sound effects with animated visual events (flashes, clicks, reveals, impacts):
- **Split compound sounds into separate layered cues** instead of requesting one combined sound (e.g., for lightning: layer a sharp transient **`crack`** starting at the exact flash frame `T`, plus a low decaying **`roll` / `rumble`** starting `0.05s–0.2s` later so it fades naturally).
- **Exact timestamp lock**: align visual peak frames (impact, click ripple, lightning flash) and audio onset timestamps to the same `t` value (`±0.03s`).
- Never overwrite or alter the video timing just to fit an SFX tail — let the audio tail decay over the following frames.
