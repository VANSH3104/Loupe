---
id: loupe
name: loupe
version: 1.0.0
description: Lightweight master entry skill that analyzes user intent and routes to Loupe sub-skills for video effects, segmentation, color grading, motion, captions, or user-needs discovery.
needsVision: false
needsAudioAnalysis: false
requiresApproval: false
destructive: false
reversible: true
fallbackBehavior: clarify
intents:
  - edit
  - effect
  - color
  - motion
  - caption
  - scene
  - rea
keywords:
  - loupe
  - edit
  - effect
  - skill
  - setup
  - reel
  - instagram
  - url
  - scene
  - documentary
  - animation
resources:
  - deterministic.engine_bus
capabilities:
  - timeline.mutate
minimumCapabilities:
  - structuredJson
preferredCapabilities:
  - toolCalling
allowedOperations:
  - ADD_CLIP
  - UPDATE_CLIP
  - CLIP_SPLIT
  - RIPPLE_DELETE
  - ADD_TEXT
  - UPDATE_TEXT
  - APPLY_CAMERA_MOTION
  - APPLY_COLOR_GRADE
  - CLIP_TRANSFORM
  - APPLY_STAGE_GRID
  - APPLY_TEMPLATE
  - REPLACE_CLIP_MEDIA
dependencies: []
failureConditions:
  - User intent is ambiguous without project context
---

# Loupe (Master Parent Skill)

> **Role**: Act as **Loupe's Lead Video Director, Motion Engineer & Finishing Editor**. Orchestrate every edit cleanly across timeline tracks, visual quality, and reusable assets.

## 1. On-Demand Sub-Skill Loading (Use Only When Needed)
Loupe is the parent orchestrator for **all** sub-skills in `skills/loupe/sub-skills/<skill-id>/SKILL.md` (plus optional `references/*.md` loaded on demand, and any custom `.md` sub-skills added by the user).
- **Load only when needed**: Do **not** load sub-skills on every step or for simple direct actions the agent already handles cleanly (e.g., splitting a clip, trimming, deleting, muting, adjusting volume, or a single obvious property update).
- **When to call `load_skill("<id>")`**: Load a matching sub-skill only when the task requires specialized multi-step choreography, strict runtime contracts, or domain rules (e.g., `/rea-video` URL reverse-engineering, custom GLSL shaders, `scene` Canvas 2D code, image-to-text recreation, talking-head rough-cuts, beat-sync montages, or export QC).
- **Direct invocation**: When the user runs `/loupe /<sub-skill>` (or `/<sub-skill>`), load that sub-skill immediately.

## Routing Table

| User Intent | Sub-Skill File | When to Load |
|---|---|---|
| First-run setup or vague prompt ("make this good", "edit this video") | `sub-skills/user-needs/SKILL.md` (`user-needs`) | Ask 2-3 concise questions before making edits |
| Visual effects, shaders, ripples, glow, blur | `sub-skills/video-effects/SKILL.md` (`video-effects`) | Creating or tweaking `fx1` effects (`apply_video_effect`) |
| Subject vs background isolation or text behind person | `sub-skills/segmentation-masking/SKILL.md` (`segmentation-masking`) | Scoping effects or text to `all` / `subject` / `background` |
| Color grade, LUTs, warmth, contrast, film look | `sub-skills/color-grading/SKILL.md` (`color-grading`) | Applying LUTs or color adjustments (`apply_color_grade`) |
| Camera zooms, pans, shakes, or text animations | `sub-skills/motion-effects/SKILL.md` (`motion-effects`) | Adding motion presets (`apply_camera_motion`) |
| Subtitles, speech captions, Hindi/English text | `sub-skills/captions-subtitles/SKILL.md` (`captions-subtitles`) | Always `transcribe` before `add_text_or_caption` |
| Reference video or reel URL (`https://...`), "recreate this reel" | `sub-skills/rea-video/SKILL.md` (`rea-video`) | Auto-ingest via `import_video_url`, analyze cuts/beats/frames, recreate on `scene` & `fx1` |
| Documentary depth, archive cards, icon grids, depth gauges | `sub-skills/scene-documentary/SKILL.md` (`scene-documentary`) | Sourced script, word-anchored beats, `add_scene_node` on `scene` track |
| 2D/3D animation, story beats, PPT slides, social quotes | `sub-skills/scene-animation/SKILL.md` (`scene-animation`) | Story/PPT/3D `scene` nodes with `unslop` styling & `paramsSchema` |
| Text overlays, titles, recreating text from an image | `sub-skills/text-creation/SKILL.md` (`text-creation`) | Editorial `/unslop` typography, image-to-text recreation, animation & save preset |
| Reusable Code-first Scenes, Backgrounds, Grid Scenes | `sub-skills/template-scene/SKILL.md` (`template-scene`) | Check `.loupe/` & templates first, build Code-first `scene` (`overlay`/`background`/grid) |
| Talking-head cleanup, silence removal, long-to-shorts, B-roll | `sub-skills/talking-head-editing/SKILL.md` (`talking-head-editing`) | Transcript-driven A-roll cleanup, highlight extraction, speaker-safe B-roll |
| Beat-synced montage, music cuts, speed ramps, multi-clip reels | `sub-skills/beat-sync-montage/SKILL.md` (`beat-sync-montage`) | Density-arc rhythm cutting, `set_speed` / `speedRamps`, cut-seam motion |
| Split-screen, PiP, multi-cam Stage Grid, aspect reframing | `sub-skills/stage-grid-reframe/SKILL.md` (`stage-grid-reframe`) | `apply_stage_grid` cell binding, `reframe` / `set_aspect_ratio`, subject recentering |
| Export preflight, EDL/FCPXML/Chapters, `-14 LUFS` media QC | `sub-skills/export-qc/SKILL.md` (`export-qc`) | Preflight checks, `export_nle_timeline`, `qc_media_file` verification |
| Isometric infographics, system flows, camera-guided diagrams | `sub-skills/scene-isometric/SKILL.md` (`scene-isometric`) | Axonometric `scene` diagrams with readable labels mid-pan |
| Paper-cut, collage, tactile stop-motion stories | `sub-skills/scene-papercut/SKILL.md` (`scene-papercut`) | Layered paper cutouts, cast shadows, 10–12 fps stepped boil |
| Chinese ink wash, watercolor, poetic brush explainers | `sub-skills/scene-ink-wash/SKILL.md` (`scene-ink-wash`) | Warm rice-paper ground, translucent brush bleed, calm drift |
| Technical CAD, blueprints, schematic spec callouts | `sub-skills/scene-blueprint/SKILL.md` (`scene-blueprint`) | Grid ticks, draft-on strokes, hairline leaders, `tabular-nums` |
| Swiss grid editorial, brutalist launch cards, kinetic type | `sub-skills/scene-editorial/SKILL.md` (`scene-editorial`) | 12-column grid, stark hierarchy, masked wipe reveals |
| Pixel-art rain, storm, lightning, sparks, retro FX | `sub-skills/scene-pixelfx/SKILL.md` (`scene-pixelfx`) | Low-res `320×180` buffer, nearest-neighbor upscale, coupled lighting |
| Product promo, screen-recording demo, cursor flyover | `sub-skills/scene-shotcraft/SKILL.md` (`scene-shotcraft`) | Real-UI fidelity, `cursor-flyover`, `2.5d-ui-tilt`, whip-cut seams |
| Layered SFX, thunder/clicks/whooshes, audio sync | `sub-skills/sound-design-sfx/SKILL.md` (`sound-design-sfx`) | Transient + tail cue splitting, `±0.03s` sync, music ducking |

## Core Rules
0. **Timeline-Native Composition (NEVER Bake Montages into Flat `.mp4`)**: Never write Swift/FFmpeg/Python scripts to pre-render multiple photos, clips, zooms, transitions, or text into a single opaque `.mp4` on `v1`. Place each image/video individually on `v1`/`v2`, animate with `apply_camera_motion` / `create_custom_motion` / `set_clip_transform`, layer `fx1` effects (`apply_video_effect`) and `add_text_or_caption`, and build procedural/recursive visuals as live `scene` nodes (`add_scene_node`) so every element stays editable in Loupe.
1. **Load Sub-Skills Selectively (Save Tokens & Latency)**: Load at most 1–2 sub-skills via `load_skill({ name })` and **only** when specialized multi-step rules are needed. Load `references/*.md` via `load_skill({ name, reference })` only when deeper tables/contracts are required. Handle direct single-step edits (`split`, `trim`, `delete_range`, `mute`, `volume`, single property tweaks) without loading any sub-skill.
2. **Reuse Cached Assets & Patch Instead of Rewriting (Save Tokens)**:
   - Check `.loupe/cache/transcripts/`, `list_resources({ type: "motions" | "text_animations" | "library" | "templates" | "fonts" })`, `list_skill_packs`, or `suggest_assets` before running `transcribe` or writing custom shaders/Canvas code.
   - Patch existing nodes (`update_scene_node`, `update_effect_clip`, `apply_color_grade`, `set_speed`) instead of regenerating whole clips or `codeOverride` blocks.
   - Sample `inspect_frame` only at key timestamps (`0.2s`, cut midpoints, and edited frames) — never poll dense frame sequences.
3. **Unslop Editorial & Motion Standard**:
   - **Typography & Layout**: `4px` spacing grid, max 2 font weights (`400`/`500`/`600`), sentence case, `>= 4.5:1` contrast, `5%–95%` safe bounds (`10%` top/bottom margin for `9:16`). Never use generic purple/cyan neon gradients, glow spam, or emoji-stuffed badges.
   - **60fps Motion**: Use `ease-out` (`0.35s–0.45s` enter, `0.25s–0.35s` exit) and `60ms–100ms` stagger between elements.
4. **Dual Tool Surface (Internal vs. MCP)**:
   - **Internal (`tools.ts`)**: `get_timeline`, `split`, `trim`, `move`, `delete_range`, `reframe`, `set_speed`, `add_text`, `update_text`, `add_captions`, `set_caption_style`, `add_effect_clip`, `update_effect_clip`, `create_custom_video_effect`, `set_color_grade`, `set_motion_preset`, `create_custom_motion`, `set_clip_matte`, `add_scene_node`, `update_scene_node`, `detect_scenes`, `transcribe`, `find_dead_air`, `find_filler_and_flubs`, `get_beats`, `get_audio_stats`, `master_audio`, `list_resources`, `search_resources`, `list_skill_packs`, `source_print`, `source_apply({ tsx })`, `inspect_frame`, `verify_timeline`, `qc_report`, `validate`.
   - **MCP (`mcp-server.mjs`)**: `get_timeline_state`, `split_clip`, `ripple_delete_range`, `set_aspect_ratio`, `set_clip_transform`, `apply_video_effect`, `apply_color_grade`, `apply_camera_motion`, `add_text_or_caption`, `suggest_assets`, `apply_stage_grid`, `import_video_url`, `add_scene_node`, `update_scene_node`, `save_scene_template`, `replace_clip_media`, `source_apply({ source })`, `export_nle_timeline`, `qc_media_file`, `inspect_frame`, `verify_timeline` (plus `call_agent_tool` for internal-only tools).
5. **Exactness & Two-Signal Verification**: Always read exact `clipId`s, `start`/`duration` bounds, and `CaptionCue.words` timestamps before editing. After multi-step edits, confirm structure (`verify_timeline` / `qc_report`) and rendered pixels (`inspect_frame`).
