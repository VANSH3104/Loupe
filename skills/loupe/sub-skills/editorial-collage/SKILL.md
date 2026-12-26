---
id: editorial-collage
name: Editorial Collage & Auto-Cutout Reels
version: 1.0.0
description: Builds high-craft 9:16 editorial collage reels with auto-cutout subject stickers, behind-subject typography, animated SVG/Canvas cards, beat-synced cuts, and auto-SFX spotting.
intents:
  - edit
  - broll
  - scene
keywords:
  - collage
  - cutout
  - sticker
  - editorial
  - reel
  - santa
  - doom
  - sfx
  - behind subject
allowedOperations:
  - ADD_CLIP
  - UPDATE_CLIP
  - CLIP_SPLIT
  - SET_CLIP_MATTE
  - APPLY_CAMERA_MOTION
  - ADD_TEXT
  - REFRAME
---

# Editorial Collage & Auto-Cutout Reels

Use this playbook when the user asks for stylized editorial motion reels (like kinetic typography + subject cutouts + bold solid backgrounds + beat-synced SFX).

## Workflow
1. **Format & Beat/Speech Map**:
   - Call `reframe({ aspect: "9:16" })` if creating a vertical reel.
   - Call `transcribe` (for word timestamps) and `get_beats` (if music is present) so every visual swap lands on a spoken keyword or beat.
2. **Editorial Background Layer (`scene`)**:
   - Call `add_scene_node({ mode: "background", renderer: "canvas-2d", codeOverride: ... })` with cohesive editorial palettes (warm paper `#f4f1ea`, deep forest `#0f3d2e`, crimson `#d92626`, or studio dark `#0b0c10`) — avoid generic neon purple gradients.
3. **Auto-Cutout Subject & Sticker Layer (`v2` / `v3`)**:
   - Find photos/clips via `search_stock_media` (or `import_video_url`) and place them with `place_broll({ assetId, trackId: "v2", autoCutout: true, x, y, scale, rotation, motionPreset: "motion-pop" })`.
   - For an existing clip, call `set_clip_matte({ clipId, kind: "auto_subject", mode: "isolate_subject" })` and position it with `set_clip_transform`.
4. **Behind-Subject Typography & Graphic Cards (`scene` / `text`)**:
   - Layer bold editorial titles (`add_text`) or animated SVG/Canvas cards (grids, dashed placeholders, progress bars) via `add_scene_node({ renderer: "svg-canvas", behindSubject: true, codeOverride: "<svg ...>...</svg>" })`.
   - Protect the bottom caption safe zone (`y: 65%–82%`) if captions are active.
5. **Auto-SFX & Beat-Locked Cuts (`a2` / `beat_sync_cuts`)**:
   - Search `search_stock_media({ query: "whoosh" | "pop" | "impact", categories: ["sound_effects"] })` and place hits on `a2` at major card/cut timestamps using `place_broll({ assetId, trackId: "a2", start, duration: 0.6, muted: false })`.
   - Run `beat_sync_cuts` to lock cuts and motion to strong music beats.
6. **Verify**:
   - Call `verify_timeline` and `inspect_frame` at key collage moments to confirm clean cutouts, readable contrast, and zero caption collisions.
