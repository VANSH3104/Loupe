# Storyboard Shot Breakdown & Two-Signal Verification Reference

## 1. Five Director-Decision Dimensions
For every detected shot in Phase 3, deduce from visible frames + transcript only:
- **Composition**: Subject placement, symmetry, negative space.
- **Focal Feel**: Wide context vs tight isolation.
- **Movement**: Static, push-in, whip pan, tilt, or handheld drift.
- **Cut Driver**: Beat onset, spoken word, action completion, or reveal.
- **Narrative Function**: Setup, escalation, proof, or payoff.

## 2. Two-Signal Verification
1. **Structure**: `verify_timeline` / `get_timeline_state` confirms exact track IDs (`v1`, `a1`, `fx1`, `text1`, `captions1`, `scene`), clip bounds, and zero overlaps.
2. **Rendered Pixels**: `inspect_frame` at `0.2s`, cut midpoints, and overlay entrances confirms visual fidelity before `replace_clip_media` testing.
