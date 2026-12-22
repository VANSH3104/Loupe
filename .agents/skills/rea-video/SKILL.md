---
name: rea-video
description: Executes reverse-engineering in strict sequential order (no backtracking): downloads the reel into .loupe/media/ and registers it in the Media Library, places it on v1+a1, inspects pixel-by-pixel frames in .loupe/look/, and reconstructs every shot, motion, color, effect, and scene overlay in timeline order.
---

# REA Video (Strict Sequential Flow — No Backtracking)

Execute these steps **one at a time in exact order** inside the active `.loupe/` project folder (never `/tmp/`):

1. **Download & Register in Media Library:** Call `import_video_url({ url, outputDir: "<project>.loupe/media", filename: "reel" })` so the `.mp4` is saved in `.loupe/media/` and registered in `uploadedMedia` (no `MEDIA OFFLINE`).
2. **Place Base Clip on `v1` + `a1`:** Place the downloaded reel clip on the timeline first so it is playable and ready for the user to swap with their own clips later.
3. **Pixel-by-Pixel Analysis in `.loupe/look/`:** Run `detect_scenes`, `transcribe`, `get_beats`, and inspect frames saved in `<project>.loupe/look/` in chronological order (`0s -> end`) to capture exact cuts, motion, color codes, effects, and overlays.
4. **Reconstruct Shot-by-Shot (`0s -> end`):** Inspect `list_resources` + `list_skill_packs` first so every effect/preset maps to a real Loupe renderer (`CodeShaderOverlay`, `motion-engine`, `SceneOverlay`). Split `v1` at exact cut boundaries and apply `set_motion_preset`, `set_color_grade`, `add_effect_clip` (`fx1`), `add_scene_node` (`scene`, persisted in `cache/cards/`), and `add_captions` one shot at a time.
5. **Verify, Save & Replace Media:** Run `inspect_frame` + `verify_timeline`, patch any mismatch, save reusable cards via `save_scene_template`, and use `replace_clip_media` whenever the user swaps in their own footage.
