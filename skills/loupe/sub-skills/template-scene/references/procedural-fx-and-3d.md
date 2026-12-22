# Procedural Pixel FX & 3D Scene Patterns

On-demand technical reference distilled from **pixelfx** (`patch-gg/pixelfx`), **Three.js** (`mrdoob/three.js`), and the optional **Blender MCP** (`ahujasid/mcp-for-blender`) asset workflow — tailored to Loupe's `template-scene` runtime.

---

## 1. Crisp Low-Res Procedural Pixel FX (`canvas-2d`, pixelfx Pattern)
When building weather, sparks, explosions, lightning, or retro pixel effects inside `codeOverride`:
- **Render to a low-resolution offscreen buffer** (e.g., `320×180`), then upscale to the main canvas with **nearest-neighbor sampling** so every pixel stays razor-sharp:
  ```js
  const buf = document.createElement("canvas");
  buf.width = 320;
  buf.height = 180;
  const bctx = buf.getContext("2d");
  // ...draw crisp integer-coordinate pixels into bctx...
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(buf, 0, 0, width, height);
  ```
- **Deterministic state & seeding**: derive particles/bolts from `t` and a fixed `seed` hash (never unseeded `Math.random()` inside `render()`), so scrubbing the timeline produces identical frames every time.
- **Dual Color + Light Coupling**: separate the ambient scene layer from the emissive FX/light buffer. When an event fires at exact timestamps (e.g., lightning strikes at `T1 = 3.0s`, `T2 = 3.3s`), flash scene illumination (lit windows, wet street reflections, rim light) on those exact frames and let them decay cleanly back to dark.
- **Audio Lockstep (Earshot Pattern)**: pair visual flash timestamps with separate layered SFX cues (sharp `crack` at `T1`, delayed rolling `rumble` fading out naturally).

---

## 2. Three.js 3D Scene Patterns (`renderer: "three-3d"`)
For 3D charts, product spins, and fly-throughs inside Loupe's `three-3d` scene track:
- **Sequential growth animations**: stagger 3D bars / stacks / objects one item at a time (`0.12s–0.2s` stagger, `ease-out` cubic), keeping base Y anchored at ground level (`y = 0`).
- **Camera choreography**: start on a readable hero angle (`PerspectiveCamera`), let the data animate in, then run a slow continuous orbit sweep (`0.15–0.35 rad/s`) so the geometry reads clearly without motion sickness.
- **Crisp floating labels**: place short year/metric labels (`tabular-nums`) directly above each stack/object with high contrast against the scene background.
- **Restrained lighting hierarchy**: one soft key light + subtle ambient/hemisphere fill + ground contact shadow — avoid neon rim-light spam.

---

## 3. Optional External Character Pipeline (Blender MCP → Three.js)
When a project needs custom rigged 3D mascots or expressions beyond procedural primitives:
1. Model simple, blocky/low-poly shapes in Blender so deformations animate cleanly.
2. Author facial expressions as **shape keys** (e.g., `neutral`, `surprised`, `happy`).
3. Verify silhouettes from **front and side views** before saving the `.blend` file.
4. Export as `.glb` **with shape keys included**, then load/animate the asset in Three.js (`three-3d`).
*(Blender MCP is an external authoring workflow — never assume Blender or `uvx` is installed inside Loupe's runtime.)*
