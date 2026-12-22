# Color Wheels & Spline Curves Schema Reference

## Color Wheels (`apply_color_grade`)
- `lift` (shadows), `gamma` (midtones), `gain` (highlights), `offset` (master):
  `{ x: number, y: number, luma: number }` where `x, y ∈ [-1, 1]` and `luma ∈ [-1, 1]`.

## Spline Curves (`apply_color_grade`)
- `curves`: `{ rgb?: Point[], r?: Point[], g?: Point[], b?: Point[] }` where each `Point` is `{ x: number, y: number }` in `[0, 1]`.
