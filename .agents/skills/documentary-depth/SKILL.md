---
name: documentary-depth
description: Makes a short documentary film or explainer in Loupe using the merged archive-documentary + flat-explainer flow: one continuous story, sourced facts, word-anchored beat table, options card, size/depth comparison, depth gauge, and Scene nodes on the "scene" track. Use for documentary-style films, "history in 90 seconds", "picture this, you're..." hooks, or map-and-archive stories with a dive.
---

# Documentary Depth (Loupe Flow)

Merged archive-documentary + flat-explainer workflow adapted for Loupe's `scene` track and MCP tools (`list_skill_packs`, `add_scene_node`, `update_scene_node`, `upgrade_scene_node`, `save_scene_template`, `inspect_frame`).

Default length: **30 to 90 seconds, 6 to 20 narration lines.** Everything factual must be grounded; anything drawn in code is styled cleanly as a flat cut-out or HUD primitive, never faked as a photograph.

## Step-by-Step Workflow (with User Checkpoints)

1. **References (ask first):** Ask for the story topic and a reference look/mood if the user has one.
2. **The Story & Sources (stop and show it):**
   - Draft a tight line-by-line script (short spoken lines, numbers and years written cleanly).
   - **Second-person hook** when the story fits: *"Picture this. You're standing on..."*
   - Include at least **one "what would you do?" turning-point beat** (`doc-options-card`) and **one visual comparison / depth gauge** (`doc-depth-ruler` or `3d-depth-dive`).
3. **Voice & Word Clock:** Generate/transcribe narration so `CaptionCue.words` timestamps exist for word-level beat syncing.
4. **The Beat Table (stop and show it):**
   - Map key moments to word anchors (`"l2:pilot>"` = end of word, `"c1:twilight>"`, or numeric `at` seconds fallback).
   - Checkpoints: Hook, Turning Point (`check`/`strike`), Scale/Depth Dive, Payoff.
5. **Build the Scene Nodes on the `"scene"` Track:**
   - Call `list_skill_packs` (`skillId: "documentary-depth"`) to inspect palettes (`sepia-archive`, `abyssal-blue`) and templates (`doc-options-card`, `doc-depth-ruler`, `3d-depth-dive`).
   - Add `scene` clips via `add_scene_node` on `trackId: "scene"`:
     - `mode: "overlay"` for `doc-options-card` and `doc-depth-ruler` over footage/images.
     - `mode: "slide"` for `3d-depth-dive` spatial cross-section sequences.
   - Use `update_scene_node` to patch `props`, `theme`, or `codeOverride` without overwriting user edits.
6. **Verify Every Beat (`inspect_frame`):**
   - Inspect frames at the hook, each card landing, each beat trigger, and the dive before finishing.

## Rules & UI Craft (Unslop + Libraries)
- **Libraries & Primitives:** Reuse Loupe's `ScenePrimitiveRegistry` (`doc_options_card`, `doc_archive_mark`, `doc_icon_grid`, `doc_pill_headline`, `doc_cutout_figure`, `doc_depth_ruler`, `three_depth_grid`) and installed UI/motion libraries (`motion`, `lucide-react`, `@base-ui/react`, `Canvas 2D`, `SVG`, `GLSL`).
- **Unslop Visual Standard:** Never use generic purple gradients, glowing blobs, emoji badges, or cluttered uppercase tracking. Use crisp editorial typography, optical spacing, high-contrast surfaces, and intentional `evaluateEasing` motion curves.
- **Always Editable on `"scene"` Track:** Always create `scene` nodes on `trackId: "scene"` with complete `paramsSchema`, `props`, and `theme` so every field remains editable in the Inspector.
- **Pills & cards stay clear of the subject center**; keep the hero unobstructed.
- **One hero per line, every moment on a word.**
- **Never hardcode external files outside the active `.loupe/` project.** Use MCP tools (`list_skill_packs`, `add_scene_node`, `update_scene_node`).

## Scene Node Contract (preview and export draw identically)

- **One draw path:** `drawSceneFrame` + `compositeSceneLayer` (`apps/web/src/lib/scene/scene-draw.ts`) serve both `SceneOverlay` and the export compositor.
- **Units:** layout is on a stage whose short side is 720 units (1280x720 landscape, 720x1280 portrait), then scaled to the output. In `codeOverride`, `width`/`height` are those units and `ctx` is already scaled: size and position from them, do not call `ctx.setTransform`/`resetTransform`.
- **Determinism:** draw only from `time`/`progress`, `params`, `source` and beats. No `Date.now`, `performance.now`, `Math.random`, `requestAnimationFrame` or CSS animation.
- **Entrance/exit:** `animationIn` (`fade`, `pop`, `slide-up`, `slide-left`, `draw`) and `animationOut` (`fade`, `pop`, `slide-down`) apply to every renderer, including `codeOverride`, SVG and GLSL. Do not repeat them inside custom code.
- **Modes:** `slide` and `background` fill the frame with `theme.bg`; `panel` fills an inset card; `overlay` is transparent. `background` also sorts behind media.
- **Fonts:** `ensureSceneFonts(clips)` must be awaited before export draws; name fonts in `theme.fontFamily` or a literal `ctx.font` string.
- **Beats:** a word `anchor` resolves to the first matching word spoken after the clip starts, else falls back to `at`.
- **Subject matte:** scene clips have no `behindSubject` option. Masks are per clip (`export-masks.ts`), and matte brush strokes are scoped `matte`, `effect` or `text`; text strokes affect behind-person text and captions only.
