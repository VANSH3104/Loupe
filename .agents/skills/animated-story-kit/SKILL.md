---
name: animated-story-kit
description: Builds a 15 or 30-second animated story, 2D explainer, PPT motion deck, 3D showcase, or social quote reel in Loupe using the micro hero's journey beat structure (Hook -> Heartbreak -> Promise -> Grind -> Win -> Payoff), reusable character/place references, and Scene nodes on the "scene" track.
---

# Animated Story Kit (Loupe Flow)

Structured storytelling + Scene node workflow inspired by `animated-story-kit`, wired directly to Loupe's `scene` track and MCP tools (`list_skill_packs`, `add_scene_node`, `update_scene_node`, `save_scene_template`, `inspect_frame`).

## Step 1: Ask (one message, skip anything already given)
1. **Length:** 15 or 30 seconds?
2. **Feeling:** drama, warm/happy ending, funny, or a mix?
3. **Hero:** user's own character/footage or an invented character?
4. **Idea:** situation, person, place, or "surprise me".
5. **Real place / media?** Existing project media or custom set?

If the user says "surprise me", choose everything cleanly without a second round of questions.

## Step 2: Write the Story (Micro Hero's Journey Beat Table)

| Beat | 15s | 30s | Purpose |
|---|---|---|---|
| **Hook** | 0-3s | 0-4s | Emotional or surprising opening line. |
| **Heartbreak** | (merge w/ Hook) | 4-7s | Close-up on the stakes or pain. |
| **Promise** | 3-5s | 7-11s | Hero decides to act. One short line. |
| **Grind** | 5-10s | 11-17s | Fast 2-3 shot montage of effort. |
| **Win** | 10-12s | 17-25s | The reveal / breakthrough. |
| **Payoff** | 12-15s | 25-30s | Reaction; **the last line answers the first line**. |

Rules:
- **3-4 dialogue/title lines for 15s, max 5 for 30s** (under 9 words per line).
- **One clear emotional arc:** pain -> effort -> joy.
- **Reuse existing characters/palettes/templates** across shots so the story feels cohesive.

## Step 3: References & Skill Pack Selection
Call `list_skill_packs` to pick matching palettes and `scene` templates:
- **Story beats:** `animated-story-kit` -> `story-beat-card` (`badge`, `headline`, `subtitle`)
- **2D Explainers & KPIs:** `2d-whiteboard-explainer` -> `explainer-step-diagram`, `explainer-stat-counter`
- **PPT / Pitch Decks:** `ppt-deck-motion` -> `ppt-bullet-slide`, `ppt-comparison-split`
- **3D Showcases:** `3d-product-showcase` -> `3d-orbit-showcase`
- **Social / Podcast Quotes:** `podcast-social-clips` -> `social-quote-callout`

## Step 4: Build on the `"scene"` Track & Verify
1. Place each beat on `trackId: "scene"` using `add_scene_node` (`mode: "slide"` or `"panel"` for story/PPT cards, `mode: "overlay"` for callouts/counters/quotes) with full `paramsSchema`, `props`, and `theme` so every element stays editable in the Inspector.
2. **Libraries & Unslop Craft:** Use Loupe's `ScenePrimitiveRegistry` (`story_beat_slide`, `whiteboard_diagram`, `stat_counter_card`, `ppt_bullet_slide`, `ppt_comparison_split`, `three_orbit_card`, `social_quote_card`) and installed libraries (`motion`, `lucide-react`, `@base-ui/react`, `Canvas 2D`, `GLSL`). Avoid AI-slop visuals (no generic purple gradients, glowing blobs, or emoji labels); keep spacing, contrast, and typography editorial and intentional.
3. Refine props, colors, or custom `codeOverride` with `update_scene_node`.
4. Inspect key frames with `inspect_frame` and save reusable custom scenes with `save_scene_template`.

## Scene Node Contract (preview and export draw identically)

- **One draw path:** `drawSceneFrame` + `compositeSceneLayer` (`apps/web/src/lib/scene/scene-draw.ts`) serve both `SceneOverlay` and the export compositor.
- **Units:** layout is on a stage whose short side is 720 units (1280x720 landscape, 720x1280 portrait), then scaled to the output. In `codeOverride`, `width`/`height` are those units and `ctx` is already scaled: size and position from them, do not call `ctx.setTransform`/`resetTransform`.
- **Determinism:** draw only from `time`/`progress`, `params`, `source` and beats. No `Date.now`, `performance.now`, `Math.random`, `requestAnimationFrame` or CSS animation.
- **Entrance/exit:** `animationIn` (`fade`, `pop`, `slide-up`, `slide-left`, `draw`) and `animationOut` (`fade`, `pop`, `slide-down`) apply to every renderer, including `codeOverride`, SVG and GLSL. Do not repeat them inside custom code.
- **Modes:** `slide` and `background` fill the frame with `theme.bg`; `panel` fills an inset card; `overlay` is transparent. `background` also sorts behind media.
- **Fonts:** `ensureSceneFonts(clips)` must be awaited before export draws; name fonts in `theme.fontFamily` or a literal `ctx.font` string.
- **Beats:** a word `anchor` resolves to the first matching word spoken after the clip starts, else falls back to `at`.
- **Subject matte:** scene clips have no `behindSubject` option. Masks are per clip (`export-masks.ts`), and matte brush strokes are scoped `matte`, `effect` or `text`; text strokes affect behind-person text and captions only.
