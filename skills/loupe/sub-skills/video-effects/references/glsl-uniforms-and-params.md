# GLSL ES 3.00 Uniforms & `paramsSchema` Reference

## 1. Available Shader Uniforms
- `u_input` (`sampler2D`): Input video or `scene` frame texture
- `u_hasInput` (`float`): `1.0` when input texture is bound
- `u_time` (`float`): Clip-local time in seconds
- `u_duration` (`float`): Clip duration in seconds
- `u_progress` (`float`): Normalized `[0, 1]` progress
- `u_resolution` (`vec2`): Output width × height in pixels
- `u_amount` (`float`): Master intensity `[0, 1]`
- `u_<paramKey>` (`float`): Custom slider uniforms matching `paramsSchema`

## 2. Valid `paramsSchema` Entry Shape
Every control uses `{ key, label, min, max, step, unit, defaultValue }` (never `type: "slider"`). Keep `amount` defaults in `35–65` for optical glows/blurs.
