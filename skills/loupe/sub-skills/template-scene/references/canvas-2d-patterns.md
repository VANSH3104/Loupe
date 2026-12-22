# Canvas 2D Scene Code Patterns Reference

## 1. Deterministic Signature
`codeOverride` runs inside `(ctx, { t, duration, width, height, params, source })`.
- Never import React, DOM, or external packages (`motion`, `lucide-react`).
- Always wrap drawing in `ctx.save()` / `ctx.restore()`.
- Read `params.themeBg`, `params.themeSurface`, `params.themeAccent`, `params.themeText` so the Scene Inspector exposes theme pickers automatically.

## 2. Smooth 60fps Easing Helpers
```js
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const easeOutCubic = (p) => 1 - Math.pow(1 - clamp01(p), 3);
const enter = easeOutCubic(t / 0.4);
const exit = easeOutCubic((duration - t) / 0.3);
```
