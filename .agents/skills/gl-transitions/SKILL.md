---
name: gl-transitions
description: Author and register WebGL2 GLSL cut transitions (vec4 transition(vec2 uv)) and custom camera motion presets in Loupe, following the exact shader wrapper contract, premultiplied alpha rules, mask uniforms, and registration APIs.
---

# Loupe GL Transitions & Camera Motion Presets

Use this skill when creating, debugging, or registering WebGL2 GLSL cut transitions (`apps/web/src/lib/gl-transitions.ts`) or custom camera motion presets (`apps/web/src/lib/motion-engine.ts`).

## 1. Exact GLSL Shader Contract (WebGL2 ES 300)

`buildGlTransitionShader(body)` in `apps/web/src/lib/gl-transitions.ts` wraps your shader body in `#version 300 es` with `precision highp float;`, `in vec2 v_uv;` (bottom-left origin `[0, 1]`), and `out vec4 fragColor;`.

You **must** define:
```glsl
vec4 transition(vec2 uv)
```

### Pre-declared Uniforms & Helpers
Do **not** redeclare these — they are injected by `buildGlTransitionShader`:

| Identifier | Type | Range / Semantics |
|---|---|---|
| `u_progress` / `progress` | `float` | `0.0` (outgoing clip start) -> `1.0` (incoming clip end). `#define progress u_progress` is provided. |
| `u_intensity` | `float` | Strength/sharpness control. Always clamp: `float k = clamp(u_intensity, 0.25, 2.5);` (default `1.0`). |
| `u_mode` | `float` | Variant selector (e.g., `0.0`, `1.0`, `2.0`, `3.0` for directional/grid modes). |
| `ratio` | `float` | Canvas aspect ratio `width / max(1.0, height)`. |
| `u_resolution` | `vec2` | Render target dimensions in pixels `(width, height)`. |
| `u_from` / `u_to` | `sampler2D` | Outgoing (`from`) and incoming (`to`) clip textures. |
| `u_hasFromMask` / `u_hasToMask` | `float` | `1.0` when a segmentation mask is bound, `0.0` otherwise. |
| `u_fromMask` / `u_toMask` | `sampler2D` | Subject segmentation masks; read mask coverage from `.a` (`texture(u_fromMask, uv).a`). |
| `getFromColor(vec2 uv)` | `vec4` | Samples `u_from` at `uv` (premultiplied alpha). |
| `getToColor(vec2 uv)` | `vec4` | Samples `u_to` at `uv` (premultiplied alpha). |

### Mandatory Boundary Invariants
1. **Exact endpoints**:
   - At `progress == 0.0`, `transition(uv)` **must** equal `getFromColor(uv)`.
   - At `progress == 1.0`, `transition(uv)` **must** equal `getToColor(uv)`.
   - Never leave residual blur, flash, zoom, or color shift at `0.0` or `1.0`. Use `sin(clamp(progress, 0.0, 1.0) * 3.14159265)` or `smoothstep` bells that evaluate to `0.0` at both ends.
2. **Premultiplied alpha**:
   - Textures are uploaded with `gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL = true` and the canvas context uses `premultipliedAlpha: true`.
   - Every color addition or tint **must** be multiplied by alpha (`base.a`), and final RGB must be clamped to `[0.0, base.a]` or `[0.0, 1.0]` appropriately:
     ```glsl
     vec3 rgb = mix(base.rgb, flashColor * base.a, amount);
     return vec4(clamp(rgb, 0.0, 1.0), base.a);
     ```
   - Never return `vec4(1.0)` over transparent pixels unless intentionally filling the frame; multiply overlays by `base.a`.

## 2. Handling `u_intensity`, `ratio`, and Segmentation Masks

- **`u_intensity`**: Always normalize with `float k = clamp(u_intensity, 0.25, 2.5);`.
  - For edge softness / blur radius: scale inversely (`0.05 / k`) or proportionally (`22.0 * bell * k`).
  - For zoom/warp: cap extreme distortion with `min(k, 1.8)` so high intensity doesn't invert UVs.
- **`ratio`**: Multiply centered UVs by `vec2(ratio, 1.0)` before computing `length(...)` or noise grids so circles stay circular and grain stays square:
  ```glsl
  vec2 d = (uv - 0.5) * vec2(ratio, 1.0);
  ```
- **Segmentation Masks (`u_hasFromMask`, `u_toMask`)**:
  - Always provide a smooth radial/elliptical `fallbackMask` when `u_hasFromMask <= 0.5` or `u_hasToMask <= 0.5` so the transition still works on clips without cached masks:
    ```glsl
    vec2 d = (uv - vec2(0.5, 0.45)) * vec2(ratio, 1.0);
    float fallbackMask = 1.0 - smoothstep(0.18, 0.58, length(d));
    float mA = u_hasFromMask > 0.5 ? texture(u_fromMask, uv).a : fallbackMask;
    float mB = u_hasToMask > 0.5 ? texture(u_toMask, uv).a : fallbackMask;
    ```

## 3. Common Bugs to Avoid

1. **Flash not reaching 100% white at `progress = 0.5`**:
   - *Bug*: Mixing with `burst * 0.7` or adding `flashColor * 0.4` leaves a faint ghost of the hard cut underneath at the midpoint.
   - *Fix*: Ensure the mix factor reaches `1.0` at `progress = 0.5` (e.g., `float peak = smoothstep(0.0, 0.5, progress) * (1.0 - smoothstep(0.5, 1.0, progress)) * 4.0;` or `pow(sin(progress * 3.14159265), 1.4)` with `mix(base.rgb, vec3(1.0) * base.a, clamp(peak * k, 0.0, 1.0))`), and switch `from` -> `to` cleanly at `progress = 0.5` while the frame is 100% white.
2. **Hard cut seams**:
   - *Bug*: Switching `progress < 0.5 ? from : to` without an overlapping blend or full-frame flash/wipe cover creates a visible 1-frame pop.
   - *Fix*: Use `smoothstep` across the midpoint (`smoothstep(0.35, 0.65, progress)`) or ensure the frame is fully covered (e.g., 100% white flash or full-screen wipe edge) at the exact switch point.
3. **Un-clamped UVs**:
   - *Bug*: Sampling `uv + offset` without clamping when computing tile indices, chromatic aberration, or zoom can wrap or sample unintended edge pixels when combined with mask lookups.
   - *Fix*: Clamp sampled coordinates: `vec2 q = clamp(uv + offset, 0.0, 1.0);`.
4. **Non-premultiplied alpha artifacts**:
   - *Bug*: Adding `vec3(1.0)` to `base.rgb` when `base.a < 1.0` produces bright halos around transparent edges.
   - *Fix*: Always scale additive/screened colors by `base.a` (`flashColor * base.a`).
5. **Variable/helper name collisions**:
   - `gl-transitions.ts` prepends all uniforms and `getFromColor`/`getToColor`. Prefix helper functions uniquely per transition (e.g., `fbHash`, `gridHash`, `rgbSample`) if shaders are ever composed.

## 4. Registering Custom Transitions & Camera Motions in Loupe

### Runtime Custom GL Transitions (`registerCustomGlTransition`)
Register or update a custom GLSL transition at runtime in `apps/web/src/lib/gl-transitions.ts` so `getGlTransition(id)` and `renderGlTransitionToCanvas` can evaluate it:

```ts
import { registerCustomGlTransition } from "@/lib/gl-transitions";

registerCustomGlTransition({
  id: "custom-exposure-flash",
  name: "Exposure Flash",
  body: `vec4 transition(vec2 uv) { ... }`,
});
```
- Validates that `id` is non-empty and `body` defines `transition(vec2 <param>)` (throwing an `Error` otherwise), and verifies shader wrapper assembly via `buildGlTransitionShader(body)`.
- `getGlTransition(id)` checks `GL_TRANSITIONS` first, then the runtime `customGlTransitions` map (also inspectable via `listCustomGlTransitions()`).

### Custom Camera Motions & Persisted GLSL Presets (`registerCustomMotionPreset`)
Runtime custom camera motions are registered in `apps/web/src/lib/motion-engine.ts` and persisted automatically to `localStorage` (`ai_editor_custom_motions`) and hydrated on startup:

```ts
import { registerCustomMotionPreset } from "@/lib/motion-engine";

registerCustomMotionPreset({
  id: "custom_motion_punch_in",
  name: "Punch In",
  shortLabel: "Punch",
  description: "Fast ease-out push into the subject",
  // Attach either a built-in/registered transition id (`glsl`) or inline GLSL (`glslBody`):
  glsl: "custom-exposure-flash",
  glslBody: `vec4 transition(vec2 uv) { ... }`,
  easing: "expo-out", // "linear" | "ease-in" | "ease-out" | "ease-in-out" | "snappy" | "expo-out" | "spring" | "cubic-bezier"
  defaultIntensity: 1.0,
  keyframes: [
    { t: 0, scale: 1.0, offsetX: 0, offsetY: 0, rotation: 0 },
    { t: 1, scale: 1.12, offsetX: 0, offsetY: 0, rotation: 0 },
  ],
  // Optional cut-seam overrides:
  // outgoingKeyframes: [...],
  // incomingKeyframes: [...],
});
```
- **`CustomAiMotionPreset.glsl` & `glslBody`**: When `glslBody` is provided, `registerCustomMotionPreset` defaults `glsl` to `preset.id` (if `glsl` is omitted) and automatically calls `registerCustomGlTransition({ id: preset.glsl || preset.id, name: preset.name, body: preset.glslBody })`. On startup, `hydrateCustomMotionPresets()` re-registers every persisted preset's `glslBody` automatically.
- **Agent tool**: Use `create_custom_motion({ name, keyframes: [{ t, scale?, x?, y?, rotate? }], duration? })` in `apps/web/src/lib/intelligence/agent/tools.ts` (note: tool args use `x`/`y`/`rotate`, whereas `MotionKeyframe` uses `offsetX`/`offsetY`/`rotation`).

### Built-in GL Transitions (`GL_TRANSITIONS` / `CAMERA_MOTION_PRESETS`)
All 18 built-in GL transitions available out of the box (reuse these before writing a custom shader):
- **Dissolve & Light**: `dissolve`, `flash`, `film-burn`, `silhouette-flash`
- **Wipes & Splits**: `wipe`, `directional-wipe`, `slide`, `window-slice`, `grid`
- **Zoom & Lens**: `zoom`, `cross-zoom`, `crosswarp`, `rgb-split`, `person-focus`
- **Geometric & Warp**: `circle`, `portal-expand`, `swirl`, `radial`

To add a new permanent built-in transition, add its entry to `GL_TRANSITIONS` in `apps/web/src/lib/gl-transitions.ts` and a matching preset with `glsl: "<id>"` and `category: "transition"` in `CAMERA_MOTION_PRESETS` in `apps/web/src/lib/stage-presets.ts` (and include its `id` in mask checks in `unified-webgl-compositor.ts` / `export-masks.ts` if it uses `u_fromMask` / `u_toMask`).

## 5. Reference Shader Examples

### Exposure Flash (100% White Peak at `progress = 0.5`)
```glsl
vec4 transition(vec2 uv) {
  float k = clamp(u_intensity, 0.25, 2.5);
  float p = clamp(progress, 0.0, 1.0);
  // Switch cleanly at midpoint while frame is 100% white
  vec4 base = p < 0.5 ? getFromColor(uv) : getToColor(uv);
  // Bell curve: 0.0 at ends, 1.0 at p = 0.5
  float bell = sin(p * 3.14159265);
  float flash = clamp(pow(bell, mix(2.2, 0.8, (k - 0.25) / 2.25)) * 1.15, 0.0, 1.0);
  vec3 rgb = mix(base.rgb, vec3(1.0) * base.a, flash);
  return vec4(clamp(rgb, 0.0, 1.0), base.a);
}
```

### RGB Split Cut (Chromatic Aberration + Whip Zoom)
```glsl
vec4 sampleRgbSplit(bool fromTex, vec2 uv, vec2 shift) {
  vec2 uvR = clamp(uv + shift, 0.0, 1.0);
  vec2 uvG = clamp(uv, 0.0, 1.0);
  vec2 uvB = clamp(uv - shift, 0.0, 1.0);
  vec4 cR = fromTex ? getFromColor(uvR) : getToColor(uvR);
  vec4 cG = fromTex ? getFromColor(uvG) : getToColor(uvG);
  vec4 cB = fromTex ? getFromColor(uvB) : getToColor(uvB);
  return vec4(cR.r, cG.g, cB.b, cG.a);
}

vec4 transition(vec2 uv) {
  float k = clamp(u_intensity, 0.25, 2.5);
  float p = clamp(progress, 0.0, 1.0);
  float bell = sin(p * 3.14159265);
  float zoom = 1.0 + 0.14 * bell * min(k, 1.8);
  vec2 zUv = clamp((uv - 0.5) / zoom + 0.5, 0.0, 1.0);
  vec2 shift = vec2(0.025 * bell * k, 0.0);
  vec4 a = sampleRgbSplit(true, zUv, shift);
  vec4 b = sampleRgbSplit(false, zUv, -shift);
  return mix(a, b, smoothstep(0.35, 0.65, p));
}
```

### Silhouette Flash (Subject-Aware via `u_fromMask` / `u_toMask`)
```glsl
vec4 transition(vec2 uv) {
  float k = clamp(u_intensity, 0.25, 2.5);
  float p = clamp(progress, 0.0, 1.0);
  vec4 fromC = getFromColor(uv);
  vec4 toC = getToColor(uv);
  vec2 d = (uv - vec2(0.5, 0.45)) * vec2(ratio, 1.0);
  float fallback = 1.0 - smoothstep(0.18, 0.58, length(d));
  float mA = u_hasFromMask > 0.5 ? texture(u_fromMask, uv).a : fallback;
  float mB = u_hasToMask > 0.5 ? texture(u_toMask, uv).a : fallback;
  float subject = mix(mA, mB, smoothstep(0.35, 0.65, p));
  float bell = pow(sin(p * 3.14159265), 1.4);
  vec4 base = mix(fromC, toC, smoothstep(0.35, 0.65, p));
  // Flash background stronger than subject to keep silhouette readable
  float bgFlash = clamp(bell * (1.0 - 0.65 * subject) * k, 0.0, 1.0);
  vec3 rgb = mix(base.rgb, vec3(1.0) * base.a, bgFlash);
  return vec4(clamp(rgb, 0.0, 1.0), base.a);
}
```

### Directional Wipe (`u_mode` 0..3)
```glsl
vec4 transition(vec2 uv) {
  float k = clamp(u_intensity, 0.25, 2.5);
  float p = clamp(progress, 0.0, 1.0);
  float edgeWidth = 0.05 / k;
  float coord = uv.x;
  if (u_mode >= 0.5 && u_mode < 1.5) coord = 1.0 - uv.x;      // 1: right -> left
  else if (u_mode >= 1.5 && u_mode < 2.5) coord = uv.y;       // 2: bottom -> top
  else if (u_mode >= 2.5) coord = 1.0 - uv.y;                 // 3: top -> bottom
  float edge = p * (1.0 + 2.0 * edgeWidth) - edgeWidth;
  return mix(getToColor(uv), getFromColor(uv), smoothstep(edge - edgeWidth, edge + edgeWidth, coord));
}
```
