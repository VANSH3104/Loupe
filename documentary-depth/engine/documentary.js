// documentary.js — the one-world documentary engine. ONE camera move over ONE real map (Natural Earth, projected by
// tools/world.py), real photographs dropped as prints where the story happens, typeset documents whose real lines get red
// ink on the narrator's word, names typed in, numbers counted up, stamps slammed down. No cuts. Every moment comes from
// assets/events.json, which tools/events.py builds from the narrator's measured word times.
//
//   const W = await documentary(stage, tl, OPT);          // the world is built; W.E = the events, W.place("paris") = {x, y}
//   const p = await W.print("pilot", "pilot.jpg", { at: W.off(NY, 0.4, -0.3), w: 0.8, rot: -2, land: W.E.pilot_land });
//   W.mark(doc, "#phrase", "circle", W.E.circle[0], W.E.circle[0] + 0.9);   W.camera([[t, x, y, dist, tilt°, yaw°], …]);
//   return W.run();                                        // the per-frame loop + the HyperFrames clock
//
// Units: world units (0.25 per degree of longitude). Sizes of prints and documents: w in world units, or CSS px × 0.001.
import { THREE, imagePanel, htmlPanel, depthMaterial, bindToHyperFrames } from "./launch.js";
import { director, makePanelDom } from "./kit.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const J = async (f) => { const r = await fetch(f); if (!r.ok) throw new Error("missing " + f); return r.json(); };
export const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
export const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const lerp = (a, b, t) => a + (b - a) * t;
export const eIO = (t) => { t = clamp(t); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
const DEG = Math.PI / 180;
export function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// two looks: the night map (dark teal, red ink) and a lit vintage map on a desk. Change a colour here, not in a film.
export const PALETTES = {
  dark: { bg: "#0a1114", ocean: "#0a1215", ocean2: "#0f1a1d", land: "#172629", land2: "#24393e", fine: 1.0,
          coast: "#5f7a7f", coastGlow: "#3f5a5f", border: "#566d71", state: "#3d5458", river: "#3a5a63", lake: "#0c1517",
          label: "#93a8a8", country: "#4f6669", accent: "#e3493d", line2: "#d9a090", line3: "#ff6a3d", bright: "#fff1dc",
          paper: "#ece5d4", paperEdge: "#cdbfa3", ink: "#27221c", grey: "#bfb6a4", hud: "#ede6d6", hudMute: "#8ea2a2",
          spot: "#04080a", spotK: 1.0, shadow: "#000000", shadowK: 0.62, labelBox: "rgba(9,15,17,.92)", labelBoxLine: "rgba(140,165,165,.35)", labelInk: "#e9e3d4" },
  // depth: a cold teal sea, white ice and land, red ink (documentary-depth: the flat ocean-explainer look over the archive map)
  depth: { bg: "#06161b", ocean: "#0b2730", ocean2: "#0f323b", land: "#d7e1e2", land2: "#c4d2d4", fine: 0.7, ice: "#e9f0f0", ice2: "#d3e0e2",
          coast: "#8fb3b9", coastGlow: "#4f7d86", border: "#7f9da2", state: "#9db4b7", river: "#5f8b94", lake: "#0c2a31",
          label: "#d8e6e7", country: "#8fb0b4", accent: "#e8473b", line2: "#e8a090", line3: "#ff6a3d", bright: "#fff4e6",
          paper: "#ece5d4", paperEdge: "#cdbfa3", ink: "#27221c", grey: "#bfb6a4", hud: "#f2f6f6", hudMute: "#86a3a7",
          spot: "#020a0d", spotK: 0.9, shadow: "#000000", shadowK: 0.55, labelBox: "rgba(6,20,25,.88)", labelBoxLine: "rgba(150,190,195,.28)", labelInk: "#f1f5f5" },
  desk: { bg: "#2a1a10", ocean: "#b6b59c", ocean2: "#c4c1a7", land: "#dccba4", land2: "#cfba8f", fine: 1.4,
          coast: "#6b5234", coastGlow: "#8c7350", border: "#8a6f4c", state: "#a88d68", river: "#7d93a0", lake: "#c3bea6",
          label: "#4a3524", country: "#8a7355", accent: "#b3261e", line2: "#9c4a3a", line3: "#c0331f", bright: "#7a1a10",
          paper: "#f7f2e6", paperEdge: "#cfc0a2", ink: "#2a231b", grey: "#c9bfab", hud: "#2b2118", hudMute: "#6d5a45",
          spot: "#1d1209", spotK: 0.55, shadow: "#2a1a0c", shadowK: 0.42, labelBox: "rgba(250,244,230,.94)", labelBoxLine: "rgba(80,55,30,.35)", labelInk: "#2a1f15" },
};
const FONTS = ["300 120px 'Cormorant Garamond'", "500 60px 'Cormorant Garamond'", "400 40px 'EB Garamond'", "italic 400 40px 'EB Garamond'",
  "400 30px 'Courier Prime'", "700 30px 'Courier Prime'", "400 40px 'UnifrakturMaguntia'", "500 24px 'IBM Plex Mono'", "600 24px 'IBM Plex Mono'",
  "400 30px 'Old Standard TT'", "700 30px 'Old Standard TT'", "600 30px 'Montserrat'", "800 30px 'Montserrat'", "900 30px 'Montserrat'"];

export async function documentary(stage, tl, OPT = {}) {
  gsap.defaults({ overwrite: "auto" });
  const PAL = { ...PALETTES[OPT.theme || "dark"], ...(OPT.palette || {}) }, DESK = OPT.theme === "desk", T0 = OPT.t0 || 0, HH = OPT.handheld === false ? 0 : 1;
  const [WD, E] = await Promise.all([J("assets/world.json"), J("assets/events.json")]);
  await Promise.all(FONTS.map((f) => document.fonts.load(f).catch(() => null)));
  const d = director(stage, tl), root = document.getElementById("root"), scene = stage.scene;
  const U = 0.001, UD = stage.unitDistance();
  const PX = 2 * Math.tan((stage.o.fov / 2) * DEG) / stage.o.height;      // world units per screen px at distance 1
  const col = (h) => new THREE.Color(h);
  const ZG = { ocean: -0.004, land: 0, lake: 0.0003, line: 0.0008, plan: 0.0011, route: 0.0013, dim: 0.0019, print: 0.0042 };
  const place = (name) => { const p = WD.places[name]; if (!p) throw new Error(`no place "${name}" in world.json (tools/world.py --place)`); return { x: p[0], y: p[1] }; };
  const off = (p, dx = 0, dy = 0) => ({ x: p.x + dx, y: p.y + dy });
  stage.presentMat.uniforms.flashColor.value.set(DESK ? 0.06 : 0, DESK ? 0.04 : 0, DESK ? 0.02 : 0);

  // ── shaders: the map's paper texture, and lines that keep their width on screen at any distance ────────────────────
  const NOISE = `float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
    float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * vn(p); p = p * 2.03 + 7.1; a *= 0.5; } return s; }`;
  const mapMat = (a, b, k = 1, fine = 1) => new THREE.ShaderMaterial({
    uniforms: { cA: { value: col(a) }, cB: { value: col(b) }, uK: { value: k }, uFine: { value: fine } },
    vertexShader: "varying vec2 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xy; gl_Position = projectionMatrix * viewMatrix * w; }",
    fragmentShader: `uniform vec3 cA, cB; uniform float uK, uFine; varying vec2 vW; ${NOISE}
      void main(){ float n = fbm(vW * 1.3) * 0.58 + fbm(vW * 6.0 + 3.0) * 0.42;
        float fw = fwidth(vW.x) * 34.0; float g = (fbm(vW * 34.0 + 11.0) - 0.5) * uFine * clamp(1.4 - fw, 0.0, 1.0);
        vec3 c = mix(cA, cB, clamp((n - 0.36) * 2.1 * uK + 0.42, 0.0, 1.0)) * (1.0 + g * 0.16);
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`, toneMapped: false });
  function lineMat({ color, width, opacity = 1, glow = 0, dash = 0, head = 0, reveal = 1e9, from = -1e9 }) {
    return new THREE.ShaderMaterial({
      uniforms: { uColor: { value: col(color) }, uWidth: { value: width }, uOpacity: { value: opacity }, uGlow: { value: glow }, uDash: { value: dash },
                  uHead: { value: head }, uReveal: { value: reveal }, uFrom: { value: from }, uPx: { value: PX }, uHeadK: { value: 3.0 } },
      vertexShader: `attribute vec2 aN; attribute float aSide; attribute float aD; uniform float uWidth, uPx; varying float vSide, vD;
        void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); float wpp = max(0.0, -mv.z) * uPx;
          vec3 p = position + vec3(aN * aSide * 0.5 * uWidth * wpp, 0.0); vSide = aSide; vD = aD;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }`,
      fragmentShader: `uniform vec3 uColor; uniform float uOpacity, uGlow, uWidth, uDash, uHead, uReveal, uFrom, uHeadK; varying float vSide, vD;
        void main(){ if (vD > uReveal || vD < uFrom) discard;
          float aa = 1.0 - smoothstep(1.0 - min(1.0, 2.2 / max(uWidth, 1.0)), 1.0, abs(vSide));
          float a = uOpacity * aa * min(1.0, uWidth);
          if (uDash > 0.0) { float k = fract(vD / uDash); a *= 1.0 - smoothstep(0.50, 0.56, k); }
          float hd = uHead > 0.0 ? exp(-pow((uReveal - vD) / uHead, 2.0)) : 0.0;
          if (a < 0.004) discard;
          gl_FragColor = vec4(uColor * (1.0 + uGlow + uHeadK * hd), a);
          #include <colorspace_fragment>
        }`, transparent: true, depthWrite: false, toneMapped: false });
  }
  function ribbon(lines, dists = null, z = ZG.line) {
    let nV = 0, nI = 0;
    for (const L of lines) { const n = L.length / 2; if (n >= 2) { nV += n * 2; nI += (n - 1) * 6; } }
    const pos = new Float32Array(nV * 3), nrm = new Float32Array(nV * 2), side = new Float32Array(nV), dd = new Float32Array(nV), idx = new Uint32Array(nI);
    let v = 0, ii = 0;
    lines.forEach((L, li) => {
      const n = L.length / 2; if (n < 2) return; const D = dists ? dists[li] : null; let acc = 0;
      for (let i = 0; i < n; i++) {
        const x = L[i * 2], y = L[i * 2 + 1];
        const px = i > 0 ? L[i * 2 - 2] : x, py = i > 0 ? L[i * 2 - 1] : y, qx = i < n - 1 ? L[i * 2 + 2] : x, qy = i < n - 1 ? L[i * 2 + 3] : y;
        let ax = x - px, ay = y - py, bx = qx - x, by = qy - y; const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
        if (la > 1e-9) { ax /= la; ay /= la; } if (lb > 1e-9) { bx /= lb; by /= lb; }
        if (i === 0 || la < 1e-9) { ax = bx; ay = by; } if (i === n - 1 || lb < 1e-9) { bx = ax; by = ay; }
        let tx = ax + bx, ty = ay + by; const tl2 = Math.hypot(tx, ty) || 1; tx /= tl2; ty /= tl2;
        let mx = -ty, my = tx; const dt = mx * -ay + my * ax; const mk = 1 / Math.max(0.4, Math.abs(dt) || 1); mx *= mk; my *= mk;
        if (i > 0) acc += la;
        const dist = D ? D[i] : acc;
        for (const s of [1, -1]) { pos[v * 3] = x; pos[v * 3 + 1] = y; pos[v * 3 + 2] = z; nrm[v * 2] = mx; nrm[v * 2 + 1] = my; side[v] = s; dd[v] = dist; v++; }
        if (i < n - 1) { const a = v - 2; idx[ii++] = a; idx[ii++] = a + 1; idx[ii++] = a + 2; idx[ii++] = a + 1; idx[ii++] = a + 3; idx[ii++] = a + 2; }
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setAttribute("aN", new THREE.BufferAttribute(nrm, 2));
    g.setAttribute("aSide", new THREE.BufferAttribute(side, 1)); g.setAttribute("aD", new THREE.BufferAttribute(dd, 1)); g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeBoundingSphere(); return g;
  }
  const addLine = (geo, mat, order) => { const m = new THREE.Mesh(geo, mat); m.renderOrder = order; m.frustumCulled = false; scene.add(m); return m; };

  // ── THE WORLD: Natural Earth, projected once by tools/world.py ─────────────────────────────────────────────────────
  const [bx0, by0, bx1, by1] = WD.proj.box;
  const ocean = new THREE.Mesh(new THREE.PlaneGeometry(bx1 - bx0 + 60, by1 - by0 + 60), mapMat(PAL.ocean, PAL.ocean2, DESK ? 0.7 : 0.9, PAL.fine));
  ocean.position.set((bx0 + bx1) / 2, (by0 + by1) / 2, ZG.ocean); ocean.userData.depthMat = depthMaterial(null); ocean.userData.depthMat.side = THREE.FrontSide;   // seen from under the sea (a dive) the map writes no depth ocean.renderOrder = -10; scene.add(ocean);
  const polyGeo = (polys, z) => {
    const geos = [];
    for (const rings of polys) {
      const toV = (r) => { const a = []; for (let i = 0; i < r.length; i += 2) a.push(new THREE.Vector2(r[i], r[i + 1])); return a; };
      const outer = toV(rings[0]), holes = rings.slice(1).map(toV);
      if (outer.length < 3) continue;
      let tris; try { tris = THREE.ShapeUtils.triangulateShape(outer, holes); } catch (e) { continue; }
      const verts = outer.concat(...holes), pos = new Float32Array(verts.length * 3);
      verts.forEach((p, i) => { pos[i * 3] = p.x; pos[i * 3 + 1] = p.y; pos[i * 3 + 2] = z; });
      const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setIndex(tris.flat()); geos.push(g);
    }
    return geos.length ? mergeGeometries(geos) : null;
  };
  const mapLayer = (polys, z, mat, order) => { const g = polys && polys.length ? polyGeo(polys, z) : null; if (!g) return null;
    const m = new THREE.Mesh(g, mat); m.userData.depthMat = depthMaterial(null); m.userData.depthMat.side = THREE.FrontSide; m.renderOrder = order; scene.add(m); return m; };
  mapLayer(WD.land, ZG.land, mapMat(PAL.land, PAL.land2, 1.0, PAL.fine), -9);
  mapLayer(WD.lakes, ZG.lake, mapMat(PAL.lake, PAL.ocean2, 0.6, PAL.fine), -8);
  if (WD.ice && WD.ice.length) {   // Antarctic ice shelves (tools/world.py): white ice, its front a thin bright line
    mapLayer(WD.ice, ZG.land + 0.0001, mapMat(PAL.ice || PAL.land, PAL.ice2 || PAL.land2, 0.8, PAL.fine), -9);
    addLine(ribbon(WD.ice.map((p) => p[0].concat(p[0].slice(0, 2)))), lineMat({ color: PAL.coast, width: 1.0, opacity: 0.55 }), 2);
  }
  const lakeRings = (WD.lakes || []).map((p) => p[0].concat(p[0].slice(0, 2)));
  const coastGeo = ribbon((WD.coast || []).concat(lakeRings));
  addLine(coastGeo, lineMat({ color: PAL.coastGlow, width: 7, opacity: DESK ? 0.10 : 0.16 }), 1);
  addLine(coastGeo, lineMat({ color: PAL.coast, width: 1.35, opacity: 0.9 }), 2);
  const layers = {};
  if (WD.borders) layers.borders = addLine(ribbon(WD.borders), lineMat({ color: PAL.border, width: 1.3, opacity: 0.85, dash: DESK ? 0.035 : 0 }), 2);
  if (WD.states) layers.states = addLine(ribbon(WD.states), lineMat({ color: PAL.state, width: 1.05, opacity: 0.7 }), 2);
  if (WD.rivers_major) layers.riversA = addLine(ribbon(WD.rivers_major), lineMat({ color: PAL.river, width: 1.8, opacity: 0.95 }), 2);
  if (WD.rivers_minor) layers.riversB = addLine(ribbon(WD.rivers_minor), lineMat({ color: PAL.river, width: 1.1, opacity: 0.72 }), 2);
  // the spotlight: everything away from where the camera looks steps back
  const spot = new THREE.Mesh(new THREE.PlaneGeometry(bx1 - bx0 + 60, by1 - by0 + 60), new THREE.ShaderMaterial({
    uniforms: { uC: { value: new THREE.Vector2() }, uR0: { value: 1 }, uR1: { value: 2 }, uK: { value: 0.5 }, uCol: { value: col(PAL.spot) } },
    vertexShader: "varying vec2 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xy; gl_Position = projectionMatrix * viewMatrix * w; }",
    fragmentShader: `uniform vec2 uC; uniform float uR0, uR1, uK; uniform vec3 uCol; varying vec2 vW;
      void main(){ float a = uK * smoothstep(uR0, uR1, length(vW - uC)); if (a < 0.003) discard; gl_FragColor = vec4(uCol, a);
        #include <colorspace_fragment>
      }`, transparent: true, depthWrite: false, toneMapped: false }));
  spot.position.set((bx0 + bx1) / 2, (by0 + by1) / 2, ZG.dim); spot.renderOrder = 6; scene.add(spot);

  // ── lines on the map: a route through places, a dashed arc (a crossing), any polyline; drawn on over time ──────────
  function line(pts, { color = PAL.accent, width = 4.2, glow = DESK ? 0 : 0.55, halo = true, dash = 0, head = 0.16, opacity = 0.98, z = ZG.route } = {}) {
    const flat = Array.isArray(pts[0]) ? pts.flat() : pts.flatMap((p) => [p.x, p.y]);
    const g = ribbon([flat], null, z); const len = g.attributes.aD.array[g.attributes.aD.count - 1];
    const meshes = [];
    if (halo && !dash) meshes.push(addLine(g, lineMat({ color, width: width * 3.1, opacity: 0.16, glow: 0.4, reveal: -1 }), 3));
    meshes.push(addLine(g, lineMat({ color, width, opacity, glow, dash, head, reveal: -1 }), 4));
    const L = { meshes, len, uniforms: meshes.map((m) => m.material.uniforms) };
    L.draw = (t0, t1, ease = "power1.inOut") => { for (const u of L.uniforms) tl.fromTo(u.uReveal, { value: -0.01 }, { value: len + 0.01, duration: Math.max(0.05, t1 - t0), ease, immediateRender: false }, t0); return L; };
    L.fade = (t, to = 0, dur = 1.0) => { for (const u of L.uniforms) tl.to(u.uOpacity, { value: to * u.uOpacity.value, duration: dur }, t); return L; };
    return L;
  }
  function arc(a, b, { lift = null, n = 80, ...o } = {}) {   // a quadratic arc that bows north, like an old shipping lane
    const h = lift ?? Math.hypot(b.x - a.x, b.y - a.y) * 0.22, c = { x: (a.x + b.x) / 2, y: Math.max(a.y, b.y) + h }, pts = [];
    for (let i = 0; i <= n; i++) { const u = i / n; pts.push([(1 - u) * (1 - u) * a.x + 2 * u * (1 - u) * c.x + u * u * b.x, (1 - u) * (1 - u) * a.y + 2 * u * (1 - u) * c.y + u * u * b.y]); }
    return line(pts, { dash: 0.16, width: 1.8, opacity: 0.8, glow: 0.3, head: 0, z: ZG.plan, ...o });
  }

  // ── small things drawn in code: paper grain, stamps, glowing dots ─────────────────────────────────────────────────
  const grainURL = (() => { const c = document.createElement("canvas"); c.width = c.height = 256; const g = c.getContext("2d"); const R = rng(11);
    const im = g.createImageData(256, 256); for (let i = 0; i < im.data.length; i += 4) { const v = 120 + R() * 135; im.data[i] = v; im.data[i + 1] = v * 0.97; im.data[i + 2] = v * 0.9; im.data[i + 3] = 26; }
    g.putImageData(im, 0, 0); return c.toDataURL(); })();
  function stampCanvas(text, { w = 820, h = 250, seed = 3, size = 0.46 } = {}) {
    const c = document.createElement("canvas"); c.width = w; c.height = h; const g = c.getContext("2d"), R = rng(seed);
    g.strokeStyle = g.fillStyle = PAL.accent; g.lineJoin = "round";
    const rr = (x, y, ww, hh, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + ww, y, x + ww, y + hh, r); g.arcTo(x + ww, y + hh, x, y + hh, r); g.arcTo(x, y + hh, x, y, r); g.arcTo(x, y, x + ww, y, r); g.closePath(); };
    g.lineWidth = 13; rr(14, 14, w - 28, h - 28, 16); g.stroke(); g.lineWidth = 4; rr(34, 34, w - 68, h - 68, 8); g.stroke();
    g.font = `700 ${Math.round(h * size)}px 'Courier Prime'`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(text, w / 2, h / 2 + 8);
    g.globalCompositeOperation = "destination-out";
    for (let i = 0; i < 2600; i++) { g.globalAlpha = 0.2 + R() * 0.8; g.beginPath(); g.arc(R() * w, R() * h, R() * R() * 3.4, 0, 7); g.fill(); }
    for (let i = 0; i < 30; i++) { g.globalAlpha = 0.12 + R() * 0.3; g.lineWidth = 1 + R() * 4; g.beginPath(); const x = R() * w, y = R() * h; g.moveTo(x, y); g.lineTo(x + (R() - 0.5) * 220, y + (R() - 0.5) * 40); g.stroke(); }
    g.globalAlpha = 1; g.globalCompositeOperation = "source-over"; return c;
  }
  const dotMat = (color) => new THREE.ShaderMaterial({
    uniforms: { uColor: { value: col(color) }, uSize: { value: 16 }, uPx: { value: PX }, uK: { value: 0 }, uRing: { value: 0 } },
    vertexShader: `uniform float uSize, uPx; varying vec2 vUv; void main(){ vUv = uv * 2.0 - 1.0; vec4 c = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
      float wpp = max(0.0, -c.z) * uPx; vec4 w = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0); w.xy += position.xy * uSize * wpp; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform vec3 uColor; uniform float uK, uRing; varying vec2 vUv;
      void main(){ float r = length(vUv); float core = 1.0 - smoothstep(0.16, 0.22, r); float halo = exp(-r * r * 9.0) * 0.55;
        float ring = uRing > 0.0 ? (1.0 - smoothstep(0.03, 0.07, abs(r - uRing))) * (1.0 - uRing) : 0.0;
        float a = uK * clamp(core + halo + ring, 0.0, 1.0); if (a < 0.004) discard;
        gl_FragColor = vec4(uColor * (1.0 + 1.8 * core + 0.8 * ring), a);
        #include <colorspace_fragment>
      }`, transparent: true, depthWrite: false, toneMapped: false });
  const dots = [];
  // a glowing dot on a place, lit from win[0] (a ring spreads out when it lights) until win[1]
  function dot(p, { size = 16, win = [0, 1e9], color = PAL.accent } = {}) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), dotMat(color)); m.position.set(p.x, p.y, ZG.print - 0.001);
    m.material.uniforms.uSize.value = size; m.renderOrder = 7; m.frustumCulled = false; scene.add(m); const o = { m, win }; dots.push(o); return o;
  }

  // ── panels: prints (photographs), documents (HTML typeset from the real text), labels, stamps ──────────────────────
  const live = [];   // panels whose DOM changes: re-captured only on the frames where their state key changes
  const panelOf = (html, w, h, o = {}) => { const dom = makePanelDom(root, html, w, h, { scale: o.scale || 2 }); const p = htmlPanel(stage, { canvas: dom.canvas, el: dom.el, w, h, live: !!o.live, shadow: o.shadow || null, radius: o.radius || 0 });
    p.el = dom.el; if (o.live) { p.keyFn = o.key; live.push(p); const cap0 = p.capture.bind(p); p.capture = () => { cap0(); p._capKey = p._curKey; }; } return p; };
  const loadImg = (src) => new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error(src)); im.src = src; });
  const SHADOW = { blur: 38, y: 16, opacity: PAL.shadowK, z: 0.0032, color: PAL.shadow };
  const things = {};     // every object that lands, by id
  const cues = [];       // every sound the picture asks for: tools/probe.mjs reads them, tools/sound.py plays them on their frame
  const cue = (t, kind, what, extra = {}) => cues.push({ t: Math.round(t * 1000) / 1000, kind, what, ...extra });
  // print: a photograph that falls onto the map at `land` and is the hero (lit, the rest dims) during `hero` windows
  async function print(id, file, { at, w = 1.0, rot = 0, land, hero = null, layer = 0 } = {}) {
    const img = await loadImg(`assets/${file}`);
    const wp = w * 1000, hp = wp * img.height / img.width;
    const p = imagePanel(stage, { img, w: wp, h: hp, shadow: SHADOW });
    p.group.position.set(at.x, at.y, ZG.print + layer * 0.0009); p.group.rotation.z = rot * DEG; p.mesh.renderOrder = 10 + layer; if (p.shadowMesh) p.shadowMesh.renderOrder = 9;
    return (things[id] = { id, p, z0: p.group.position.z, land, hero: hero || [[land - 0.3, land + 3]], w: w, h: hp * U, x: at.x, y: at.y, rot: rot * DEG });
  }
  // doc: a typeset document (HTML at wCss × hCss px); its marks are redrawn only when their progress changes
  function doc(id, html, { at, wCss = 920, hCss = 1220, rot = 0, land, hero = null, layer = 0 } = {}) {
    const T = { id, doc: true, marks: [] };
    const p = panelOf(html, wCss, hCss, { live: true, key: () => T.marks.map((m) => markV(m, now).toFixed(2)).join(), shadow: SHADOW });
    p.group.position.set(at.x, at.y, ZG.print + layer * 0.0009); p.group.rotation.z = rot * DEG; p.mesh.renderOrder = 10 + layer; if (p.shadowMesh) p.shadowMesh.renderOrder = 9;
    return (things[id] = Object.assign(T, { p, z0: p.group.position.z, land, hero: hero || [[land - 0.3, land + 3]], w: wCss * U, h: hCss * U, x: at.x, y: at.y, rot: rot * DEG }));
  }
  // a print falls onto the map: from above (nearer the lens, soft), spinning a little, then a small settle
  function dropIn(T, t, { lift = 0.42, dur = 0.40, spin = 7 } = {}) {
    const g = T.p.group, z0 = T.z0, r0 = T.rot, st = T.p.state;
    tl.set(st, { opacity: 0 }, 0);
    tl.fromTo(st, { opacity: 0 }, { opacity: 1, duration: 0.12, ease: "none", immediateRender: false }, t - dur);
    tl.fromTo(g.position, { z: z0 + lift }, { z: z0, duration: dur, ease: "power2.in", immediateRender: false }, t - dur);
    tl.fromTo(g.rotation, { z: r0 + spin * DEG }, { z: r0, duration: dur + 0.3, ease: "power2.out", immediateRender: false }, t - dur);
    tl.to(g.position, { z: z0 + 0.008, duration: 0.07, ease: "power1.out" }, t + 0.001);
    tl.to(g.position, { z: z0, duration: 0.13, ease: "power1.in" }, t + 0.071);
  }
  // marks: red ink inside a document, drawn on the word (an SVG path, pathLength 1, dashoffset 1 → 0)
  let now = 0; const marks = [];
  function mark(T, sel, kind, t0, t1, { pad = 12, seed = 1, width = 5.5 } = {}) {
    const el = T.p.el, span = el.querySelector(sel); if (!span) throw new Error(`mark: no ${sel} in ${T.id}`);
    const R = el.getBoundingClientRect(), r = span.getBoundingClientRect();
    const kx = (T.w * 1000) / R.width, ky = (T.h * 1000) / R.height;
    const x = (r.left - R.left) * kx, y = (r.top - R.top) * ky, w = r.width * kx, h = r.height * ky, Rn = rng(seed);
    let dstr = "";
    if (kind === "circle") {
      const cx = x + w / 2, cy = y + h / 2, rx = w / 2 + pad * 1.6, ry = h / 2 + pad, a0 = -Math.PI * (0.58 + Rn() * 0.1), N = 90, ph = Rn() * 6;
      for (let i = 0; i <= N; i++) { const u = i / N, a = a0 + u * Math.PI * 2 * 1.1, k = 1 + 0.035 * Math.sin(u * 9 + ph) + (u > 0.86 ? (u - 0.86) * 0.5 : 0);
        dstr += (i ? " L" : "M") + (cx + Math.cos(a) * rx * k).toFixed(1) + " " + (cy + Math.sin(a) * ry * k * (1 + 0.03 * Math.sin(a * 2 + ph))).toFixed(1); }
    } else if (kind === "underline") {
      const y0 = y + h + pad * 0.35, N = 40; for (let i = 0; i <= N; i++) { const u = i / N; dstr += (i ? " L" : "M") + (x - 6 + u * (w + 14)).toFixed(1) + " " + (y0 + Math.sin(u * 7.0 + seed) * 2.2 - u * 3).toFixed(1); }
    } else if (kind === "strike") {
      const y0 = y + h * 0.56; dstr = `M${(x - 8).toFixed(1)} ${(y0 + 3).toFixed(1)} L${(x + w + 8).toFixed(1)} ${(y0 - 4).toFixed(1)} M${(x + w + 2).toFixed(1)} ${(y0 + 6).toFixed(1)} L${(x - 4).toFixed(1)} ${(y0 - 1).toFixed(1)}`;
    } else if (kind === "brackets") {
      const L = Math.min(w, h) * 0.22;
      dstr = `M${x} ${y + L} L${x} ${y} L${x + L} ${y} M${x + w - L} ${y} L${x + w} ${y} L${x + w} ${y + L} M${x + w} ${y + h - L} L${x + w} ${y + h} L${x + w - L} ${y + h} M${x + L} ${y + h} L${x} ${y + h} L${x} ${y + h - L}`;
    }
    const svg = el.querySelector("svg.marks"), path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", dstr); path.setAttribute("pathLength", "1"); path.setAttribute("fill", "none"); path.setAttribute("stroke", PAL.accent);
    path.setAttribute("stroke-width", String(width)); path.setAttribute("stroke-linecap", "round"); path.setAttribute("stroke-linejoin", "round");
    path.setAttribute("stroke-dasharray", "1 1"); path.setAttribute("stroke-dashoffset", "1"); path.style.opacity = "0.93"; svg.appendChild(path);
    const m = { path, t0, t1, v: -1 }; marks.push(m); T.marks = (T.marks || []).concat(m); cue(t0, "pen", `${kind} on ${T.id}`, { dur: Math.max(0.2, t1 - t0) }); return m;
  }
  const markV = (m, t) => (m.t1 > m.t0 ? eIO((t - m.t0) / (m.t1 - m.t0)) : t >= m.t0 ? 1 : 0);
  const svgLayer = (w, h) => `<svg class="marks" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="position:absolute;left:0;top:0;overflow:visible"></svg>`;
  // grey bars: the lines of a page nobody needs to read, so the real line stands out
  const greys = (n, w0 = 1, gap = 22, h = 12, seed = 5) => { const R = rng(seed); let s = ""; for (let i = 0; i < n; i++) s += `<div class="g" style="width:${Math.round((0.72 + R() * 0.28) * w0 * 100)}%;height:${h}px;margin:${gap}px 0"></div>`; return s; };
  const PAPER = `position:relative;width:100%;height:100%;overflow:hidden;color:${PAL.ink};background-color:${PAL.paper};
    background-image:url(${grainURL}),radial-gradient(ellipse at 28% 18%,rgba(255,255,255,.38),rgba(255,255,255,0) 58%),radial-gradient(ellipse at 76% 92%,rgba(120,92,56,.20),rgba(0,0,0,0) 60%);
    box-shadow:inset 0 0 70px rgba(120,96,60,.22);`;
  const GREY = `<style>.g{background:${PAL.grey};border-radius:4px;opacity:.85}</style>`;
  // page(): the whole document from a few lines of content (the real lines inside <span id="…"> so they can be marked)
  const page = (wCss, hCss, inner, { padding = "64px 74px" } = {}) => `<div style="${PAPER}padding:${padding}">${GREY}${svgLayer(wCss, hCss)}${inner}</div>`;
  // marks on photographs: SVG overlays as their own transparent panels on the print (x, y, w, h as fractions of the print)
  function photoMarks(T, shapes) {
    const w = Math.round(T.w * 1000), h = Math.round(T.h * 1000);
    const html = `<div style="position:relative;width:100%;height:100%">${svgLayer(w, h)}${shapes.map((s, i) => `<div id="pm-${T.id}-${i}" style="position:absolute;left:${s.x * w}px;top:${s.y * h}px;width:${s.w * w}px;height:${s.h * h}px"></div>`).join("")}</div>`;
    const o = panelOf(html, w, h, { live: true, key: () => "" }); o.mesh.renderOrder = 13 + (T.p.mesh.renderOrder - 10);
    T.p.group.add(o.group); o.group.position.set(0, 0, 0.0007); o.group.rotation.z = 0; o.state.opacity = 0;
    const host = { p: o, w: T.w, h: T.h, id: T.id + "-marks" };
    shapes.forEach((s, i) => mark(host, `#pm-${T.id}-${i}`, s.kind, s.t0, s.t1, { seed: s.seed || 1, pad: s.pad ?? 8, width: s.width || 7 }));
    o.keyFn = (t) => host.marks.map((m) => markV(m, t).toFixed(2)).join(); T.overlay = o; return o;
  }
  const LBL = (text, size = 26, ls = 0.16) => { const ctx = document.createElement("canvas").getContext("2d"); ctx.font = `600 ${size}px 'IBM Plex Mono'`;
    const w = Math.ceil(ctx.measureText(text).width + text.length * size * ls + 44), h = Math.round(size * 1.95); return { w, h }; };
  // a name typed onto a print, a letter at a time (tools/sound.py clicks a key per letter)
  function nameTag(T, text, t, { size = 26, at = null } = {}) {
    const { w, h } = LBL(text, size); const st = { n: 0 };
    const html = `<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;background:${PAL.labelBox};border:1px solid ${PAL.labelBoxLine};font:600 ${size}px 'IBM Plex Mono';letter-spacing:.16em;color:${PAL.labelInk};white-space:nowrap"><span class="tx"></span></div>`;
    const o = panelOf(html, w, h, { live: true, key: () => String(Math.floor(st.n)) });
    T.p.group.add(o.group); o.group.position.set(at ? at[0] : 0, at ? at[1] : -T.h / 2 - 0.05, 0.0012); o.mesh.renderOrder = 15; o.state.opacity = 0;
    const span = o.el.querySelector(".tx");
    const dur = Math.min(0.75, 0.032 * text.length + 0.1);
    tl.set(o.state, { opacity: 1 }, t); tl.fromTo(st, { n: 0 }, { n: text.length, duration: dur, ease: "none", immediateRender: false }, t);
    [...text].forEach((ch, k) => { if (ch !== " ") cue(t + ((k + 1) / text.length) * dur, "type", `${text}: ${ch}`); });
    d.onSync(() => { span.textContent = text.slice(0, Math.floor(st.n)); }); return o;
  }
  // a number that counts up on a print, with its word (79 VEHICLES)
  function counterTag(T, word, to, t0, t1, { fmt = (v) => String(Math.round(v)) } = {}) {
    const w = 330, h = 84, st = { v: 0 };
    const html = `<div style="width:100%;height:100%;display:flex;align-items:center;gap:18px;padding:0 26px;background:${PAL.labelBox};border:1px solid ${PAL.labelBoxLine};white-space:nowrap">
      <span class="n" style="font:600 46px 'IBM Plex Mono';color:${PAL.accent}">0</span><span style="font:600 24px 'IBM Plex Mono';letter-spacing:.18em;color:${PAL.labelInk}">${word}</span></div>`;
    const o = panelOf(html, w, h, { live: true, key: () => fmt(st.v) });
    T.p.group.add(o.group); o.group.position.set(T.w / 2 - w * U / 2 - 0.045, -T.h / 2 + h * U / 2 + 0.045, 0.0012); o.mesh.renderOrder = 15; o.state.opacity = 0;
    const n = o.el.querySelector(".n");
    tl.set(o.state, { opacity: 1 }, t0 - 0.05); tl.fromTo(st, { v: 0 }, { v: to, duration: t1 - t0, ease: "power2.out", immediateRender: false }, t0);
    const nT = Math.min(18, Math.max(4, Math.round((t1 - t0) * 16)));
    for (let k = 0; k < nT; k++) { const u = 1 - Math.pow(1 - (k + 1) / nT, 2); cue(t0 + u * (t1 - t0), "tick", `${word} counts to ${to}`, { last: k === nT - 1 }); }
    d.onSync(() => { n.textContent = fmt(st.v); }); return o;
  }
  // a place name on the map, the same size on screen at any distance, visible during win
  const placeLabels = [];
  function label(text, p, { dx = 0.05, dy = 0.0, size = 24, ls = 0.34, color = PAL.label, win = [0, 1e9], country = false } = {}) {
    const ctx = document.createElement("canvas").getContext("2d"); ctx.font = `500 ${size}px 'IBM Plex Mono'`;
    const w = Math.ceil(ctx.measureText(text).width + text.length * size * ls + 20), h = Math.round(size * 1.6);
    const html = `<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:${dx >= 0 ? "flex-start" : "flex-end"};font:500 ${size}px 'IBM Plex Mono';letter-spacing:${ls}em;color:${color};white-space:nowrap">${text}</div>`;
    const o = panelOf(html, w, h); o.group.position.set(p.x, p.y, ZG.print - 0.0006); o.mesh.renderOrder = 8; o.state.opacity = 0;
    const L = { o, p, dx, dy, w: w * U, h: h * U, win, country }; placeLabels.push(L); return L;
  }
  // a thin red leader line from a print to its place
  function leader(from, to, t) { const g = ribbon([[from.x, from.y, to.x, to.y]], null, ZG.print - 0.0012); const len = Math.hypot(to.x - from.x, to.y - from.y);
    const m = addLine(g, lineMat({ color: PAL.accent, width: 1.5, opacity: 0.85, reveal: -1, glow: 0.3 }), 7);
    tl.fromTo(m.material.uniforms.uReveal, { value: -0.001 }, { value: len + 0.01, duration: 0.45, ease: "power2.out", immediateRender: false }, t); return m; }
  // a rubber stamp slammed onto a print (or onto the map): it lands on its word with a hard shake
  const SHAKES = [];
  function stamp(text, t, { on = null, at = null, rot = -8, seed = 4, size = 0.46, w = 430, h = 131, dx = 0.17, dy = 0.14 } = {}) {
    const s = imagePanel(stage, { img: stampCanvas(text, { seed, size }), w, h });
    if (on) { on.p.group.add(s.group); s.group.position.set(dx, dy, 0.0011); } else s.group.position.set(at.x, at.y, ZG.print + 0.004);
    s.group.rotation.z = rot * DEG; s.mesh.renderOrder = 16; s.state.opacity = 0;
    const g = s.group, base = g.scale.x, k = { s: 2.4 };
    tl.set(s.state, { opacity: 0 }, 0); tl.set(s.state, { opacity: 0.95 }, t - 0.09);
    tl.fromTo(k, { s: 2.4 }, { s: 1, duration: 0.09, ease: "power3.in", immediateRender: false }, t - 0.09);
    d.onSync(() => g.scale.setScalar(base * k.s)); SHAKES.push([t, 1.0]); cue(t, "stamp", text); return s;
  }

  // ── HUD: the years, a big number, the timeline along the bottom, the end card ───────────────────────────────────────
  const HUDS = [];
  function hud(html, w, h, x, y, order = 60, o = {}) { const p = panelOf(html, w, h, o); HUDS.push(p); stage.hud(p, { x, y, dist: 0.5 }); p.state.opacity = 0; p.mesh.renderOrder = order; p.base = p.group.scale.x; return p; }
  const rule = (dir) => `<div style="width:230px;height:1.5px;background:linear-gradient(${dir}, rgba(${DESK ? "60,40,20" : "160,180,178"},0), rgba(${DESK ? "60,40,20" : "160,180,178"},.85))"></div>`;
  // a year, spaced wide in a serif, over the map from t0 to t1
  function year(text, t0, t1, { y = -40 } = {}) {
    const html = `<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;gap:54px">${rule("90deg")}
      <div style="font:400 152px 'Cormorant Garamond';letter-spacing:.40em;margin-right:-.40em;color:${PAL.hud};line-height:1">${text}</div>${rule("270deg")}</div>`;
    const p = hud(html, 1500, 240, 0, y, 62); const k = { s: 1.06 };
    tl.to(p.state, { opacity: 1, duration: 0.55, ease: "power2.out" }, t0 - 0.05); tl.fromTo(k, { s: 1.06 }, { s: 1.0, duration: t1 - t0 + 0.6, ease: "power2.out", immediateRender: false }, t0 - 0.05);
    tl.to(p.state, { opacity: 0, duration: 0.55, ease: "power2.in" }, t1); cue(t0, "boom", `the year ${text}`);
    d.onSync(() => p.group.scale.setScalar(p.base * k.s)); return p;
  }
  // a big number with a small word under it (4 HP), centred over the map or at (x, y) px from the centre
  function bigNumber(num, word, t0, t1, { x = 0, y = -20, size = 300 } = {}) {
    const p = hud(`<div style="width:100%;height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center">
        <div style="font:400 ${size}px 'Cormorant Garamond';color:${PAL.hud};line-height:.82">${num}</div>
        <div style="font:600 46px 'IBM Plex Mono';letter-spacing:.5em;margin-right:-.5em;color:${PAL.accent};margin-top:14px">${word}</div></div>`, 900, 470, x, y, 62);
    const k = { s: 1.1 }; tl.to(p.state, { opacity: 1, duration: 0.35 }, t0 - 0.05); tl.fromTo(k, { s: 1.1 }, { s: 1, duration: 0.7, ease: "power3.out", immediateRender: false }, t0 - 0.05);
    tl.to(p.state, { opacity: 0, duration: 0.5 }, t1); cue(t0, "boom", `${num} ${word}`, { soft: true }); d.onSync(() => p.group.scale.setScalar(p.base * k.s)); return p;
  }
  // the timeline along the bottom: marks = [[year, label, t when the marker moves there], …]
  function timeline(marks, { from, to, show = 0.3, hide = null } = {}) {
    const y0 = from ?? marks[0][0] - 16, y1 = to ?? marks[marks.length - 1][0] + 8, YX = (yr) => ((yr - y0) / (y1 - y0)) * 1400 + 50;
    const st = { yr: marks[0][0] };
    const html = `<div style="position:relative;width:100%;height:100%">
        <div style="position:absolute;left:50px;right:50px;top:30px;height:1px;background:${DESK ? "rgba(60,40,20,.35)" : "rgba(150,172,170,.30)"}"></div>
        ${marks.map(([yr, txt]) => `<div style="position:absolute;left:${YX(yr) - 60}px;width:120px;top:40px;text-align:center;font:500 17px 'IBM Plex Mono';letter-spacing:.2em;color:${PAL.hudMute}" class="y${yr}">${txt}</div>
          <div style="position:absolute;left:${YX(yr) - 0.5}px;top:25px;width:1px;height:11px;background:${PAL.hudMute};opacity:.7"></div>`).join("")}
        <div class="mk" style="position:absolute;top:21px;left:0;width:3px;height:19px;background:${PAL.accent};box-shadow:0 0 12px ${PAL.accent}"></div></div>`;
    const p = hud(html, 1500, 70, 0, 470, 61, { live: true, key: () => st.yr.toFixed(1) });
    const mk = p.el.querySelector(".mk"), labs = marks.map(([yr]) => [yr, p.el.querySelector(".y" + yr)]);
    tl.to(p.state, { opacity: 0.9, duration: 0.8 }, show);
    for (const [yr, , t] of marks.slice(1)) tl.to(st, { yr, duration: 1.3, ease: "power2.inOut" }, t - 0.2);
    if (hide != null) tl.to(p.state, { opacity: 0, duration: 0.6 }, hide);
    d.onSync(() => { mk.style.left = `${YX(st.yr) - 1.5}px`; for (const [yr, el] of labs) el.style.color = Math.abs(st.yr - yr) < 3 ? PAL.hud : PAL.hudMute; }); return p;
  }
  // the end: down to black, then the title and the credits (every picture's source, the voice, the map)
  let black = null;
  function endCard(title, credits, tFade, { tCredits = tFade + 0.7 } = {}) {
    black = new THREE.Mesh(new THREE.PlaneGeometry(4, 3), new THREE.MeshBasicMaterial({ color: col(DESK ? "#120b06" : "#000000"), transparent: true, opacity: 0, depthWrite: false, depthTest: false }));
    black.renderOrder = 80; stage.camera.add(black); black.position.set(0, 0, -0.52); d.onSync(() => { black.visible = black.material.opacity > 0.002; });
    tl.set(black.material, { opacity: 0 }, 0); tl.to(black.material, { opacity: 1, duration: 1.3, ease: "power1.in" }, tFade);
    const c = hud(`<div style="width:100%;height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:26px;color:#e8e1d1">
        <div style="font:300 64px 'Cormorant Garamond';letter-spacing:.42em;margin-right:-.42em">${title}</div>
        <div style="width:120px;height:1px;background:rgba(232,225,209,.4)"></div>
        <div style="font:400 26px 'EB Garamond';text-align:center;line-height:1.6;opacity:.78">${credits}</div></div>`, 1700, 500, 0, -10, 90);
    c.mesh.material.depthTest = false; tl.to(c.state, { opacity: 1, duration: 0.8 }, tCredits); return c;
  }

  // ── THE CAMERA: one continuous move. Keys → C1 Hermite per channel (log distance), never a dead stop; handheld on top ─
  let KEYS = null, CX, CY, CD, CT, CYW, CZ = () => 0;
  const track = (ch, f = (v) => v) => {
    const T = KEYS.map((k) => k[0]), Vv = KEYS.map((k) => f(k[ch])), n = T.length, m = new Array(n).fill(0), dl = [];
    for (let i = 0; i < n - 1; i++) dl.push((Vv[i + 1] - Vv[i]) / Math.max(1e-6, T[i + 1] - T[i]));
    for (let i = 1; i < n - 1; i++) { let mi = (dl[i - 1] * (T[i + 1] - T[i]) + dl[i] * (T[i] - T[i - 1])) / (T[i + 1] - T[i - 1]);
      if (dl[i - 1] * dl[i] < 0) mi *= 0.18; else { const lim = 2.4 * Math.min(Math.abs(dl[i - 1]), Math.abs(dl[i])); if (Math.abs(mi) > lim) mi = Math.sign(mi) * lim; } m[i] = mi; }
    m[0] = dl[0]; m[n - 1] = dl[n - 2];
    return (t) => { if (t <= T[0]) return Vv[0] + m[0] * (t - T[0]); if (t >= T[n - 1]) return Vv[n - 1] + m[n - 1] * (t - T[n - 1]);
      let i = 0; while (T[i + 1] < t) i++; const h = T[i + 1] - T[i], s = (t - T[i]) / h, s2 = s * s, s3 = s2 * s;
      return (2 * s3 - 3 * s2 + 1) * Vv[i] + (s3 - 2 * s2 + s) * h * m[i] + (-2 * s3 + 3 * s2) * Vv[i + 1] + (s3 - s2) * h * m[i + 1]; };
  };
  // keys: [t, x, y, distance, tilt°, yaw°], at least two. Tie every key to an event (E.x + 0.3), never to a raw second.
  // documentary-depth: a 7th value is the target's height (tz, negative = under the sea: a dive), and tilt may go to 90°
  // (a side view: the camera looks along the map, at a section W.depth() stands up out of it). Keys without it keep tz = 0.
  function camera(keys) { KEYS = keys.slice().sort((a, b) => a[0] - b[0]).map((k) => (k.length > 6 ? k : [...k, 0]));
    CX = track(1); CY = track(2); CD = track(3, Math.log); CT = track(4); CYW = track(5); CZ = track(6); }
  const shake = (t) => { let x = 0, y = 0, r = 0; for (const [te, A] of SHAKES) { if (t < te || t > te + 0.7) continue; const k = A * Math.exp(-(t - te) / 0.13);
    x += k * Math.sin((t - te) * 71 + te); y += k * Math.sin((t - te) * 57 + 1.7 * te); r += k * Math.sin((t - te) * 43 + 0.3); } return { x, y, r }; };
  const camAt = (t) => {
    const dist = Math.exp(CD(t)), tilt = CT(t) * DEG, yaw = CYW(t) * DEG;
    const hA = 0.0016 * dist * HH, hx = hA * (Math.sin(t * 1.13) + 0.55 * Math.sin(t * 2.71 + 1.3) + 0.22 * Math.sin(t * 6.1 + 0.4)),
      hy = hA * (Math.sin(t * 0.97 + 2.1) + 0.55 * Math.sin(t * 2.33 + 0.2) + 0.22 * Math.sin(t * 5.3 + 2.2)),
      hr = 0.0015 * HH * (Math.sin(t * 0.71 + 0.5) + 0.5 * Math.sin(t * 1.9 + 1.1)), sk = shake(t), sA = 0.0055 * dist * HH;
    const ct = Math.cos(tilt), stt = Math.sin(tilt), side = Math.max(0, stt * stt - 0.25) / 0.75;   // 0 looking down … 1 side view
    const tx = CX(t) + hx + sk.x * sA, ty = CY(t) + hy * (1 - side) + sk.y * sA, tz = CZ(t) + (hy + sk.y * sA) * side;
    const roll = yaw + hr + sk.r * 0.004, dr = roll - yaw;
    // the camera's up: north on the map looking down, the sky in a side view (lookAt can't take +y when looking along +y)
    const up = [ct * Math.sin(roll) + stt * Math.cos(yaw) * dr, ct * Math.cos(roll) - stt * Math.sin(yaw) * dr, stt];
    return { x: tx - dist * stt * Math.sin(yaw), y: ty - dist * stt * Math.cos(yaw), z: tz + dist * ct, tx, ty, tz, roll, up, tilt: CT(t), dist };
  };
  // where a phrase of a landed document sits in the world (aim the camera at the words being circled)
  const locate = (T, sel) => { const v = T.p.locate(sel); return { x: v.x, y: v.y }; };

  const FRAME = [];   // add-ons (engine/depth.js) run here every frame, after the camera: f(t, cam)
  const onFrame = (f) => FRAME.push(f);

  // ── run: drop every print and document on its moment, then the per-frame loop and the HyperFrames clock ───────────
  async function run({ drops = {} } = {}) {
    if (!KEYS) throw new Error("call W.camera([...keys]) before W.run()");
    for (const T of Object.values(things)) {
      if (T.land == null) continue;
      dropIn(T, T.land, drops[T.id] || {}); SHAKES.push([T.land, 0.22]); cue(T.land, "paper_drop", `${T.id} lands`);
      if (T.overlay) tl.set(T.overlay.state, { opacity: 1 }, T.land);
    }
    tl.fromTo(stage.presentMat.uniforms.flash, { value: 1 }, { value: 0, duration: 1.4, ease: "power2.out", immediateRender: false }, 0);   // up from black
    const HEROES = Object.values(things);
    const heroW = (T, t) => { let w = 0; for (const [a, b] of T.hero) w = Math.max(w, sstep(a - 0.15, a + 0.25, t) * (1 - sstep(b - 0.2, b + 0.25, t))); return w; };
    d.onSync((ts) => {
      const t = ts + T0; now = t;
      const c = camAt(t);
      Object.assign(stage.cam, { x: c.x, y: c.y, z: c.z, tx: c.tx, ty: c.ty, tz: c.tz, roll: c.roll, up: c.up, focus: null });
      // the spotlight follows where the camera looks; strong in close-ups, light while travelling
      const sp = spot.material.uniforms, close = 1 - sstep(1.6, 5.0, c.dist);
      sp.uC.value.set(c.tx, c.ty); sp.uR0.value = 0.30 * c.dist; sp.uR1.value = 0.95 * c.dist; sp.uK.value = PAL.spotK * lerp(0.18, 0.55, close) * (OPT.spot ?? 1);
      for (const T of HEROES) {   // the hero is lit; every other print steps back
        const g = T.p.group, lift = g.position.z - T.z0, st = T.p.state;
        const landed = sstep(T.land - 0.1, T.land + 0.2, t);
        st.dim = (1 - heroW(T, t)) * 0.58 * landed; T.p.sync();
        if (T.p.shadowMesh) { const sh = T.p.shadowMesh; sh.position.z = 0.001 - (T.z0 + lift); sh.position.x = lift * 0.16; sh.position.y = -0.016 - lift * 0.22;
          sh.material.uniforms.opacity.value = SHADOW.opacity * st.opacity * clamp(1 - lift / 0.45); }
        if (T.overlay) { T.overlay.state.dim = st.dim; T.overlay.sync(); }
      }
      for (const L of placeLabels) { const on = sstep(L.win[0], L.win[0] + 0.6, t) * (1 - sstep(L.win[1] - 0.5, L.win[1], t));
        const dd = Math.hypot(stage.cam.x - L.p.x, stage.cam.y - L.p.y, stage.cam.z); const s = (dd / UD) * (L.country ? 1.0 : 0.92);
        L.o.group.scale.setScalar(s); L.o.group.position.set(L.p.x + (L.dx >= 0 ? L.dx + (L.w * s) / 2 : L.dx - (L.w * s) / 2), L.p.y + L.dy, ZG.print - 0.0006);
        L.o.state.opacity = on; L.o.sync(); }
      for (const D of dots) { const on = sstep(D.win[0], D.win[0] + 0.5, t) * (1 - sstep(D.win[1] - 0.5, D.win[1], t)); D.m.material.uniforms.uK.value = on;
        const age = t - D.win[0]; D.m.material.uniforms.uRing.value = age > 0 && age < 1.4 ? age / 1.4 : 0; }
      for (const m of marks) { const v = markV(m, t); if (v !== m.v) { m.path.setAttribute("stroke-dashoffset", String(1 - v)); m.v = v; } }
      for (const f of FRAME) f(t, c);
      for (const p of live) { const key = p.keyFn ? p.keyFn(t) : ""; p._curKey = key; p.live = key !== p._capKey; }
    });
    // HyperFrames' time → the film's time (an excerpt starts at OPT.t0)
    tl.to({}, { duration: 0.001 }, E.duration);
    const proxy = { seek: (x, s) => tl.seek(x + T0, s) };
    await bindToHyperFrames(stage, proxy, d.sync);
    cues.sort((a, b) => a.t - b.t); window.__film = { E, things, camAt, cues };
    return d;
  }

  return { E, PAL, THREE, scene, stage, tl, d, things, layers, place, off, line, arc, dot, print, doc, page, greys, svgLayer, PAPER, mark, photoMarks,
    nameTag, counterTag, label, leader, stamp, hud, year, bigNumber, timeline, endCard, camera, camAt: (t) => camAt(t), locate, run, sstep, clamp, lerp,
    // for add-ons (engine/depth.js): the panel maker, the sound cues, shakes, the heights of the map's layers, per-frame hooks
    panelOf, cue, SHAKES, ZG, PX, U, onFrame, markV, rng, eIO, imagePanel, htmlPanel, depthMaterial, lineMat, ribbon, addLine, col, loadImg, SHADOW, OPT, T0 };
}
