# Loupe Skills & Project Bundle Guide

## 1. Skill Hierarchy (`skills/loupe/`)
- `SKILL.md`: Master `/loupe` parent router. Automatically inspects all sub-skills in `sub-skills/`, picks the right one(s), or accepts explicit `/loupe /<sub-skill>` targeting.
- `manifest.json`: Declarative index of all Loupe sub-skills.
- `sub-skills/`:
  - `rea-video.md`: Reverse-engineers a reference video/reel URL in strict sequential order (no backtracking) inside the active `.loupe/` project folder.
  - `scene-documentary.md`: Documentary depth cards, archive marks, icon grids, and depth gauges on the `scene` track.
  - `scene-animation.md`: 2D explainers, KPI counters, PPT slides, 3D showcases, and social quote cards on the `scene` track.
  - `video-effects.md`: Custom `fx1` GLSL/filter effects.
  - `segmentation-masking.md`: Subject/background matte scoping.
  - `color-grading.md`: Color grade and LUT adjustments.
  - `motion-effects.md`: Camera zoom, pan, and transitions.
  - `captions-subtitles.md`: Audio transcription and word-timed captions.
  - `user-needs.md`: First-run discovery questions.

## 2. Active `.loupe/` Project Folder Layout
Every project folder (`<name>.loupe/`) is self-contained so you can inspect every step on disk:
- `media/`: Downloaded/imported source `.mp4` and audio files (registered in the Media Library so they never show `MEDIA OFFLINE`).
- `look/`: Extracted pixel-by-pixel reference frames (`frame_*.png`) saved during REA inspection.
- `cache/cards/`: Protected JSON data for `scene` nodes (`<clipId>.json`) for fast rendering and editing.
- `cache/thumbnails/`, `cache/waveforms/`, `cache/transcripts/`: Derived media caches.
- `timeline.tsx` + `timeline.d.ts`: Live two-way synced timeline JSX and type definitions.
- `project.json` + `AGENTS.md`: Project metadata and agent operating guide.
