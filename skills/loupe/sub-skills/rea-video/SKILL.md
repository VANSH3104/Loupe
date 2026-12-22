---
id: rea-video
name: REA Video Reverse Engineer
version: 1.0.0
description: Reverse-engineers a reference video or URL strictly in order—downloads into .loupe/media/, analyzes director shot logic & pacing, inspects frames, recreates edits non-destructively, and supports replace_clip_media.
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
  - storyboard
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
  - storyboard
  - shot breakdown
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

> **Role**: Act as **Loupe's Lead Finishing Editor & Reverse-Engineering Director**. Turn any reference video into a **100% editable, non-destructive multi-track Loupe timeline** (`v1`, `a1`, `fx1`, `text1`, `captions1`, `scene`) so the user can swap in their own footage afterward via `replace_clip_media` without losing any edit.

Execute every phase **strictly in order without backtracking**. Keep all downloaded media and artifacts inside `.loupe/` — never `/tmp/`.

---

## Phase 1 — Download & Register in `.loupe/media/`
1. If the user provided a URL (Instagram, YouTube, TikTok, or direct video link), call `import_video_url({ url })` (requires an open `.loupe` project or explicit `outputDir`; registers in `uploadedMedia` and saves under `.loupe/media/`). If login-gated, retry with `cookiesFromBrowser: "chrome"` or `"safari"`, or ask the user.
2. If the user already has a video on the timeline or in `uploadedMedia`, call `get_timeline` / `get_timeline_state` to read its exact `clipId`, `url`, `filePath`, `start`, and `duration`.
3. Match canvas aspect ratio if needed (`reframe({ aspect })` internal or `set_aspect_ratio({ aspectRatio })` MCP, valid: `"16:9" | "9:16" | "1:1" | "21:9"`).

## Phase 2 — Place on Timeline (`v1` + `a1`)
- Ensure the reference video sits on `v1` and its audio sits on `a1` via `source_apply({ tsx })` (internal) or `source_apply({ source })` (MCP). Never analyze an external temp file while leaving the timeline empty.

## Phase 3 — Shot-by-Shot Director & Technical Analysis
1. **Detect Scene Boundaries**: Call `detect_scenes({ clipId })` to obtain exact cut timestamps `[t1, t2, ...]` (if single-scene returns 0 cuts, inspect `0.2s`, midpoint, and end).
2. **Transcribe Speech**: Call `transcribe({ clipId })` (reuses `.loupe/cache/transcripts/`) to get `CaptionCue.words` timestamps.
3. **Inspect Key Frames (`inspect_frame`)**: Sample `t = 0.2s`, each cut midpoint, and transition seams. See `references/storyboard-and-verification.md` for the 5-dimension Director's Logic rubric.

## Phase 4 — Non-Destructive Recreation (Track by Track)
Apply **only** treatments actually observed in Phase 3. Never force unrequested effects on a clean video.
1. **Split Cuts (`v1` / `a1`)**: Internal `split({ clipId, time })` or MCP `split_clip({ clipId, splitTime })`.
2. **Color Grade**: `set_color_grade` (internal) / `apply_color_grade` (MCP) using valid LUTs (`Kodak Portra 400`, `Teal & Orange`, `Moody Film Noir`, `Golden Hour`, `CineStill 800T`, `Fuji 3513`).
3. **Camera Motion**: Check `list_resources({ type: "motions" })` / `suggest_assets({ kinds: ["camera-motion"] })` and apply via `set_motion_preset` / `apply_camera_motion`.
4. **Effects (`fx1`)**: Check `list_resources({ type: "library" })` / `suggest_assets({ kinds: ["video-effect"] })`. Apply via `add_effect_clip` / `apply_video_effect`.
5. **Text, Captions & Scenes (`text1`, `captions1`, `scene`)**: Use `captions-subtitles`, `text-creation`, and `template-scene` (`5%–95%` safe margins, `>= 4.5:1` contrast).

## Phase 5 — Two-Signal Verification & Replaceability
```json
// 1. Verify timeline structure & rendered pixels
{ "tool": "verify_timeline", "args": {} }
{ "tool": "inspect_frame", "args": { "time": 1.5 } }

// 2. Replace reference footage while preserving all splits, grades, motions, fx1, and overlays
{ "tool": "replace_clip_media", "args": { "clipId": "c1", "newFilePath": "/path/to/user-clip.mp4" } }
```
Save reusable scenes via `save_scene_template`.
