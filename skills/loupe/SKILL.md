---
id: loupe
name: Loupe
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

## 1. Dynamic Sub-Skill Discovery (Always Check `sub-skills/`)
Loupe is the parent orchestrator for **all** sub-skills in `skills/loupe/sub-skills/*.md` (including any new `.md` files added by the user at any time).
- **On every step**: Scan the **Discovered Sub-Skills** index below (and `skills/loupe/sub-skills/`), pick the matching sub-skill(s), and call `load_skill("<id>")` before inventing custom styles, shaders, or code.
- **Run `/loupe`** for any request: automatically selects and composes the right sub-skills end-to-end.
- **Run `/loupe /<sub-skill>`** (e.g., `/loupe /rea-video <url>`, `/loupe /text-creation`, `/loupe /template-scene`) or `/<sub-skill>` directly to target a specific workflow.

## Routing Table

| User Intent | Sub-Skill File | When to Load |
|---|---|---|
| First-run setup or vague prompt ("make this good", "edit this video") | `sub-skills/user-needs.md` (`user-needs`) | Ask 2-3 concise questions before making edits |
| Visual effects, shaders, ripples, glow, blur | `sub-skills/video-effects.md` (`video-effects`) | Creating or tweaking `fx1` effects (`apply_video_effect`) |
| Subject vs background isolation or text behind person | `sub-skills/segmentation-masking.md` (`segmentation-masking`) | Scoping effects or text to `all` / `subject` / `background` |
| Color grade, LUTs, warmth, contrast, film look | `sub-skills/color-grading.md` (`color-grading`) | Applying LUTs or color adjustments (`apply_color_grade`) |
| Camera zooms, pans, shakes, or text animations | `sub-skills/motion-effects.md` (`motion-effects`) | Adding motion presets (`apply_camera_motion`) |
| Subtitles, speech captions, Hindi/English text | `sub-skills/captions-subtitles.md` (`captions-subtitles`) | Always `transcribe` before `add_text_or_caption` |
| Reference video or reel URL (`https://...`), "recreate this reel" | `sub-skills/rea-video.md` (`rea-video`) | Auto-ingest via `import_video_url`, analyze cuts/beats/frames, recreate on `scene` & `fx1` |
| Documentary depth, archive cards, icon grids, depth gauges | `sub-skills/scene-documentary.md` (`scene-documentary`) | Sourced script, word-anchored beats, `add_scene_node` on `scene` track |
| 2D/3D animation, story beats, PPT slides, social quotes | `sub-skills/scene-animation.md` (`scene-animation`) | Story/PPT/3D `scene` nodes with `unslop` styling & `paramsSchema` |
| Text overlays, titles, recreating text from an image | `sub-skills/text-creation.md` (`text-creation`) | Editorial `/unslop` typography, image-to-text recreation, animation & save preset |
| Reusable Code-first Scenes, Backgrounds, Grid Scenes | `sub-skills/template-scene.md` (`template-scene`) | Check `.loupe/` & templates first, build Code-first `scene` (`overlay`/`background`/grid) |

## Core Rules
1. **Check Skills on Every Step**: On every step, check whether a sub-skill in `skills/loupe/sub-skills/` applies (`text-creation`, `captions-subtitles`, `video-effects`, `template-scene`, `rea-video`, `scene-documentary`, `scene-animation`, `color-grading`, `motion-effects`, `segmentation-masking`, `user-needs`) and load it before inventing custom styles or code.
2. **Reuse Existing Assets First (Save Tokens)**: Always check `list_resources` / `search_resources` / `list_skill_packs` / `.loupe/cache/` (or `suggest_assets` via MCP) before generating anything new. If a matching preset, card, or effect already exists in the folder/library, reuse or patch it instead of regenerating from scratch.
3. **Unslop Editorial & Motion Standard**:
   - **Typography & Layout**: `4px` spacing grid, max 2 font weights (`400`/`500`/`600`), sentence case, `>= 4.5:1` contrast, `5%–95%` safe bounds (`10%` top/bottom margin for `9:16`). Never use generic purple/cyan neon gradients, glow spam, or emoji-stuffed badges.
   - **60fps Motion**: Use `ease-out` / `expo-out [0.16, 1, 0.3, 1]` (`0.35s–0.45s` enter, `0.25s–0.35s` exit), `snappy [0.2, 0.9, 0.25, 1]` for whip cuts, and `60ms–100ms` stagger between elements.
4. **Dual Tool Surface (Internal vs. MCP)**: Internal agent tools (`get_timeline`, `add_text`, `add_captions`, `add_effect_clip`, `set_color_grade`, `set_motion_preset`, `set_clip_matte`, `detect_scenes`, `list_resources`, `search_resources`) map to MCP via `call_agent_tool`, while MCP also exposes `apply_video_effect`, `apply_color_grade`, `apply_camera_motion`, `add_text_or_caption`, `suggest_assets`, `apply_stage_grid`, `import_video_url`, `add_scene_node`, `update_scene_node`, `replace_clip_media`, `inspect_frame`, `verify_timeline`.
5. **Exactness & Verification**: Always read exact `clipId`s, `start`/`duration` bounds, and `CaptionCue.words` timestamps (`get_timeline`, `detect_scenes`, `transcribe`) before editing — never guess timestamps, colors, or copy. After every edit, run `inspect_frame` at the edited timestamp and `verify_timeline`, and patch any mismatch before finishing.
