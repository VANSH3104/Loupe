/**
 * Perspective projection on Canvas 2D for `three-3d` scenes.
 *
 * three.js is not a dependency of the web app, so 3D scenes render their 2D
 * layer onto a plane in camera space and draw it with perspective-correct
 * placement through a subdivided mesh of affine-mapped triangles. All math here
 * is pure so it can be tested without a canvas.
 */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Vec2 {
  x: number;
  y: number;
}

export interface PlaneCamera {
  /** Output size in pixels; the plane is the same size and centered. */
  width: number;
  height: number;
  /** Vertical field of view in degrees. */
  fovDeg: number;
  /** Camera distance as a multiple of the distance at which the plane exactly fills the frame. */
  distance: number;
  /** Plane rotation in degrees (pitch about X, yaw about Y, roll about Z). */
  rotateXDeg: number;
  rotateYDeg: number;
  rotateZDeg: number;
}

/** Distance at which a plane of `height` fills the frame vertically for the given fov. */
export function fitDistance(height: number, fovDeg: number): number {
  const fov = (Math.max(5, Math.min(170, fovDeg)) * Math.PI) / 180;
  return height / 2 / Math.tan(fov / 2);
}

export function rotatePoint(p: Vec3, rxDeg: number, ryDeg: number, rzDeg: number): Vec3 {
  const rx = (rxDeg * Math.PI) / 180;
  const ry = (ryDeg * Math.PI) / 180;
  const rz = (rzDeg * Math.PI) / 180;
  // Z (roll)
  let x = p.x * Math.cos(rz) - p.y * Math.sin(rz);
  let y = p.x * Math.sin(rz) + p.y * Math.cos(rz);
  let z = p.z;
  // X (pitch)
  const y1 = y * Math.cos(rx) - z * Math.sin(rx);
  const z1 = y * Math.sin(rx) + z * Math.cos(rx);
  y = y1;
  z = z1;
  // Y (yaw)
  const x2 = x * Math.cos(ry) + z * Math.sin(ry);
  const z2 = -x * Math.sin(ry) + z * Math.cos(ry);
  x = x2;
  z = z2;
  return { x, y, z };
}

/**
 * Projects a plane-local point (pixels, origin at plane center, +y down) into
 * screen pixels. Returns null if the point is behind the camera.
 */
export function projectPlanePoint(local: Vec2, cam: PlaneCamera): Vec2 | null {
  const focal = fitDistance(cam.height, cam.fovDeg);
  const camDist = focal * Math.max(0.05, cam.distance);
  const r = rotatePoint({ x: local.x, y: local.y, z: 0 }, cam.rotateXDeg, cam.rotateYDeg, cam.rotateZDeg);
  const depth = r.z + camDist;
  if (depth <= 1e-3) return null;
  const k = focal / depth;
  return { x: cam.width / 2 + r.x * k, y: cam.height / 2 + r.y * k };
}

export interface MeshTriangle {
  src: [Vec2, Vec2, Vec2];
  dst: [Vec2, Vec2, Vec2];
}

/** Builds a segments x segments grid of triangles mapping the source layer onto the projected plane. */
export function buildPlaneMesh(cam: PlaneCamera, segments: number): MeshTriangle[] {
  const n = Math.max(1, Math.min(32, Math.floor(segments)));
  const { width: w, height: h } = cam;
  const grid: Array<Array<{ src: Vec2; dst: Vec2 | null }>> = [];
  for (let j = 0; j <= n; j++) {
    const row: Array<{ src: Vec2; dst: Vec2 | null }> = [];
    for (let i = 0; i <= n; i++) {
      const sx = (i / n) * w;
      const sy = (j / n) * h;
      row.push({ src: { x: sx, y: sy }, dst: projectPlanePoint({ x: sx - w / 2, y: sy - h / 2 }, cam) });
    }
    grid.push(row);
  }
  const tris: MeshTriangle[] = [];
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const a = grid[j][i];
      const b = grid[j][i + 1];
      const c = grid[j + 1][i];
      const d = grid[j + 1][i + 1];
      if (a.dst && b.dst && c.dst) tris.push({ src: [a.src, b.src, c.src], dst: [a.dst, b.dst, c.dst] });
      if (b.dst && d.dst && c.dst) tris.push({ src: [b.src, d.src, c.src], dst: [b.dst, d.dst, c.dst] });
    }
  }
  return tris;
}

/**
 * Affine transform [a, b, c, d, e, f] (canvas setTransform order) mapping the
 * source triangle onto the destination triangle. Returns null for degenerate input.
 */
export function affineFromTriangles(
  src: [Vec2, Vec2, Vec2],
  dst: [Vec2, Vec2, Vec2]
): [number, number, number, number, number, number] | null {
  const [s0, s1, s2] = src;
  const [d0, d1, d2] = dst;
  const ux = s1.x - s0.x;
  const uy = s1.y - s0.y;
  const vx = s2.x - s0.x;
  const vy = s2.y - s0.y;
  const det = ux * vy - uy * vx;
  if (Math.abs(det) < 1e-9) return null;
  const px = d1.x - d0.x;
  const py = d1.y - d0.y;
  const qx = d2.x - d0.x;
  const qy = d2.y - d0.y;
  const a = (px * vy - qx * uy) / det;
  const c = (qx * ux - px * vx) / det;
  const b = (py * vy - qy * uy) / det;
  const d = (qy * ux - py * vx) / det;
  const e = d0.x - a * s0.x - c * s0.y;
  const f = d0.y - b * s0.x - d * s0.y;
  return [a, b, c, d, e, f];
}

/**
 * Draws `layer` (sized cam.width x cam.height) onto ctx as a perspective plane.
 * Each triangle is slightly expanded to hide anti-aliasing seams.
 */
export function drawPerspectivePlane(
  ctx: CanvasRenderingContext2D,
  layer: CanvasImageSource,
  cam: PlaneCamera,
  segments = 10
): number {
  const tris = buildPlaneMesh(cam, segments);
  let drawn = 0;
  for (const tri of tris) {
    const m = affineFromTriangles(tri.src, tri.dst);
    if (!m) continue;
    const [p0, p1, p2] = tri.dst;
    const cx = (p0.x + p1.x + p2.x) / 3;
    const cy = (p0.y + p1.y + p2.y) / 3;
    const grow = (p: Vec2): Vec2 => {
      const dx = p.x - cx;
      const dy = p.y - cy;
      const len = Math.hypot(dx, dy) || 1;
      return { x: p.x + (dx / len) * 0.6, y: p.y + (dy / len) * 0.6 };
    };
    const g0 = grow(p0);
    const g1 = grow(p1);
    const g2 = grow(p2);
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(g0.x, g0.y);
    ctx.lineTo(g1.x, g1.y);
    ctx.lineTo(g2.x, g2.y);
    ctx.closePath();
    ctx.clip();
    ctx.transform(m[0], m[1], m[2], m[3], m[4], m[5]);
    // The layer may hold more pixels than the camera plane has units.
    ctx.drawImage(layer, 0, 0, cam.width, cam.height);
    ctx.restore();
    drawn += 1;
  }
  return drawn;
}
