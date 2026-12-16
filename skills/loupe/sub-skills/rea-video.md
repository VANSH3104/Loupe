---
id: rea-video
name: REA Video Reverse Engineer
version: 1.0.0
description: Reverse-engineers a reference video or Instagram/YouTube/TikTok URL strictly in order—downloads into .loupe/media/, registers in Media Library, places on v1+a1, inspects pixel-by-pixel frames, recreates edits, and supports replace_clip_media.
needsVision: true
needsAudioAnalysis: true
requiresApproval: false
destructive: false
reversible: true
fallbackBehavior: deterministic
intents:
  - rea
  - recreate
  - import
  - template
keywords:
  - rea
  - reverse engineer
  - instagram
  - reel
  - tiktok
  - youtube
  - recreate
  - url
  - link
  - replace clip
resources:
  - deterministic.engine_bus
capabilities:
  - timeline.mutate
  - media.scene_detect
  - speech.transcribe
  - template.apply
  - color.grade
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
  - APPLY_TEMPLATE
  - REPLACE_CLIP_MEDIA
dependencies: []
failureConditions:
  - URL download fails or yt-dlp is unavailable
---

# REA — Reference Video to Editable Timeline (Strict Sequential Flow)

Execute steps **in order without backtracking**; keep all artifacts inside `.loupe/`:

1. **Download & Register in `.loupe/media/`**: Call `import_video_url({ url })` (registers in `uploadedMedia` and `.loupe/media/`). Never store media in `/tmp/`.
2. **Place on Timeline (`v1` + `a1`)**: Ensure the imported clip is on `v1` + `a1` (via `source_apply` / `ADD_CLIP`).
3. **Analyze Chronologically**: Run `detect_scenes`, `transcribe`, and `inspect_frame` at key timestamps to identify cuts, color look, motion (`motion-zoom-in`, `motion-whip-pan`), `fx1` effects, and overlays.
4. **Recreate Only What Is Actually Needed (Non-Destructively)**:
   - **Do not force unrequested effects**: Only apply color grades, motions, `fx1` effects, or overlays that you actually observe in the reference video frames. If the video is clean/ungraded, leave it clean.
   - Split cuts (`CLIP_SPLIT`), apply matching color (`set_color_grade` / `apply_color_grade`) and motion (`set_motion_preset` / `apply_camera_motion`), and add `fx1` effects (`add_effect_clip` / `apply_video_effect`) or `scene`/`text` overlays (`add_scene_node` / `add_text`).
   - **Create multiple custom effects/motions if missing**: If the video has multiple distinct effects or motions not present in the library, create each one (`create_custom_video_effect` / `apply_video_effect` / `apply_camera_motion` / `add_scene_node`) so the user can save them in their respective panels.
   - Follow `/unslop` typography (`5%–95%` safe bounds, `10%` top/bottom for `9:16`, `>= 4.5:1` contrast, max 2 weights, `0.35s–0.45s` `ease-out`, `60ms–100ms` stagger).
5. **Verify & Replace**: Compare with `inspect_frame` + `verify_timeline`, save reusable scenes via `save_scene_template`, and keep the base footage replaceable via `replace_clip_media` (preserving all edits, effects, grades, and overlays).
