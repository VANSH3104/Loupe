// film.js — THE ROAD WEST. A documentary drawn entirely in code: ONE camera move over ONE real world (Natural Earth's map,
// the convoy's real route, the real Interstate network), real photographs dropped as prints where the story happens,
// typeset documents whose real lines get circled on the narrator's word. No cuts. Every time comes from events.json
// (built from the voice's word times). OPT.theme: "dark" (the reference look) | "desk" (a lit vintage map on a desk).
import { THREE, imagePanel, htmlPanel, depthMaterial, bindToHyperFrames } from "./assets/vendor/launch.js";
import { director, makePanelDom } from "./assets/vendor/kit.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const J = async (f) => { const r = await fetch(f); if (!r.ok) throw new Error("missing " + f); return r.json(); };
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const eOut = (t) => 1 - Math.pow(1 - clamp(t), 3), eIO = (t) => { t = clamp(t); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
const DEG = Math.PI / 180;
function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const PALETTES = {
  dark: { bg: "#0a1114", ocean: "#0a1215", ocean2: "#0f1a1d", land: "#172629", land2: "#24393e", fine: 1.0,
          coast: "#5f7a7f", coastGlow: "#3f5a5f", border: "#566d71", state: "#3d5458", river: "#3a5a63", lake: "#0c1517",
          label: "#93a8a8", country: "#4f6669", accent: "#e3493d", plan: "#d9a090", inter: "#ff6a3d", drive: "#fff1dc",
          paper: "#ece5d4", paperEdge: "#cdbfa3", ink: "#27221c", grey: "#bfb6a4", hud: "#ede6d6", hudMute: "#8ea2a2",
          spot: "#04080a", spotK: 1.0, shadow: "#000000", shadowK: 0.62, labelBox: "rgba(9,15,17,.92)", labelBoxLine: "rgba(140,165,165,.35)", labelInk: "#e9e3d4" },
  desk: { bg: "#2a1a10", ocean: "#b6b59c", ocean2: "#c4c1a7", land: "#dccba4", land2: "#cfba8f", fine: 1.4,
          coast: "#6b5234", coastGlow: "#8c7350", border: "#8a6f4c", state: "#a88d68", river: "#7d93a0", lake: "#c3bea6",
          label: "#4a3524", country: "#8a7355", accent: "#b3261e", plan: "#9c4a3a", inter: "#c0331f", drive: "#7a1a10",
          paper: "#f7f2e6", paperEdge: "#cfc0a2", ink: "#2a231b", grey: "#c9bfab", hud: "#2b2118", hudMute: "#6d5a45",
          spot: "#1d1209", spotK: 0.55, shadow: "#2a1a0c", shadowK: 0.42, labelBox: "rgba(250,244,230,.94)", labelBoxLine: "rgba(80,55,30,.35)", labelInk: "#2a1f15" },
};

export async function film(stage, tl, OPT = {}) {
  gsap.defaults({ overwrite: "auto" });
  const PAL = PALETTES[OPT.theme || "dark"], DESK = OPT.theme === "desk", T0 = OPT.t0 || 0, GOD = !!OPT.godview, GODLEN = OPT.godLen || 14;
  const FX = OPT.fx || null, HH = FX ? (FX === "handheld" || FX === "all" ? 1 : 0) : 1, LAY = OPT.layers || null;   // HH: handheld + shakes on/off
  const [WD, E, PR] = await Promise.all([J("assets/world.json"), J("assets/events.json"), J("assets/prints.json")]);
  const fonts = ["300 120px 'Cormorant Garamond'", "500 60px 'Cormorant Garamond'", "400 40px 'EB Garamond'", "italic 400 40px 'EB Garamond'",
    "400 30px 'Courier Prime'", "700 30px 'Courier Prime'", "400 40px 'UnifrakturMaguntia'", "500 24px 'IBM Plex Mono'", "600 24px 'IBM Plex Mono'",
    "400 30px 'Old Standard TT'", "700 30px 'Old Standard TT'"];
  await Promise.all(fonts.map((f) => document.fonts.load(f)));
  const d = director(stage, tl), root = document.getElementById("root"), scene = stage.scene;
  const U = 0.001, UD = stage.unitDistance();
  const PX = 2 * Math.tan((stage.o.fov / 2) * DEG) / stage.o.height;      // world units per screen px at distance 1
  const col = (h) => new THREE.Color(h);
  const ZG = { ocean: -0.004, land: 0, lake: 0.0003, line: 0.0008, plan: 0.0011, route: 0.0013, inter: 0.0012, dim: 0.0019, print: 0.0042 };
  const P = WD.places; const V2 = (p, dx = 0, dy = 0) => ({ x: p[0] + dx, y: p[1] + dy });
  if (DESK) { stage.presentMat.uniforms.flashColor.value.set(0.06, 0.04, 0.02); } else stage.presentMat.uniforms.flashColor.value.set(0, 0, 0);

  // ── shaders ──────────────────────────────────────────────────────────────────────────────────────────────────────────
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
  function lineMat({ color, width, opacity = 1, glow = 0, dash = 0, head = 0, reveal = 1e9, from = -1e9, order = 1 }) {
    const m = new THREE.ShaderMaterial({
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
    return m;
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

  // ── THE WORLD: Natural Earth, projected once by tools/prep_world.py ───────────────────────────────────────────────────
  const [bx0, by0, bx1, by1] = WD.proj.box;
  const ocean = new THREE.Mesh(new THREE.PlaneGeometry(bx1 - bx0 + 60, by1 - by0 + 60), mapMat(PAL.ocean, PAL.ocean2, DESK ? 0.7 : 0.9, PAL.fine));
  ocean.position.set((bx0 + bx1) / 2, (by0 + by1) / 2, ZG.ocean); ocean.userData.depthMat = depthMaterial(null); ocean.renderOrder = -10; scene.add(ocean);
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
    return mergeGeometries(geos);
  };
  const land = new THREE.Mesh(polyGeo(WD.land, ZG.land), mapMat(PAL.land, PAL.land2, 1.0, PAL.fine)); land.userData.depthMat = depthMaterial(null); land.renderOrder = -9; scene.add(land);
  const lakes = new THREE.Mesh(polyGeo(WD.lakes, ZG.lake), mapMat(PAL.lake, PAL.ocean2, 0.6, PAL.fine)); lakes.userData.depthMat = depthMaterial(null); lakes.renderOrder = -8; scene.add(lakes);
  const lakeRings = WD.lakes.map((p) => p[0].concat(p[0].slice(0, 2)));
  const coastGeo = ribbon(WD.coast.concat(lakeRings));
  const coastGlow = addLine(coastGeo, lineMat({ color: PAL.coastGlow, width: 7, opacity: DESK ? 0.10 : 0.16 }), 1);
  const coast = addLine(coastGeo, lineMat({ color: PAL.coast, width: 1.35, opacity: 0.9 }), 2);
  const borders = addLine(ribbon(WD.borders), lineMat({ color: PAL.border, width: 1.3, opacity: 0.85, dash: DESK ? 0.035 : 0 }), 2);
  const states = addLine(ribbon(WD.states), lineMat({ color: PAL.state, width: 1.05, opacity: 0.7 }), 2);
  const riversA = addLine(ribbon(WD.rivers_major), lineMat({ color: PAL.river, width: 1.8, opacity: 0.95 }), 2);
  const riversB = addLine(ribbon(WD.rivers_minor), lineMat({ color: PAL.river, width: 1.1, opacity: 0.72 }), 2);
  // the spotlight: everything away from where the camera looks steps back
  const spot = new THREE.Mesh(new THREE.PlaneGeometry(bx1 - bx0 + 60, by1 - by0 + 60), new THREE.ShaderMaterial({
    uniforms: { uC: { value: new THREE.Vector2() }, uR0: { value: 1 }, uR1: { value: 2 }, uK: { value: 0.5 }, uCol: { value: col(PAL.spot) } },
    vertexShader: "varying vec2 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xy; gl_Position = projectionMatrix * viewMatrix * w; }",
    fragmentShader: `uniform vec2 uC; uniform float uR0, uR1, uK; uniform vec3 uCol; varying vec2 vW;
      void main(){ float a = uK * smoothstep(uR0, uR1, length(vW - uC)); if (a < 0.003) discard; gl_FragColor = vec4(uCol, a);
        #include <colorspace_fragment>
      }`, transparent: true, depthWrite: false, toneMapped: false }));
  spot.position.set((bx0 + bx1) / 2, (by0 + by1) / 2, ZG.dim); spot.renderOrder = 6; scene.add(spot);

  // ── THE ROUTE (the daily log's stops), THE PLAN (dashed: the highway "on paper"), THE INTERSTATE (real network) ──────
  const RT = WD.route, RP = RT.pts, RS = RT.s;
  const routeAt = (s) => { s = clamp(s, 0, RT.len); let lo = 0, hi = RS.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (RS[m] < s) lo = m; else hi = m; }
    const k = (s - RS[lo]) / Math.max(1e-9, RS[hi] - RS[lo]); return { x: lerp(RP[lo * 2], RP[hi * 2], k), y: lerp(RP[lo * 2 + 1], RP[hi * 2 + 1], k) }; };
  const stopS = (name) => RT.stops.find((s) => s.name === name).s;
  const routeGeo = ribbon([RP], [RS], ZG.route);
  const plan = addLine(ribbon([RP], [RS], ZG.plan), lineMat({ color: PAL.plan, width: 2.2, opacity: 0.75, dash: 0.07, reveal: -1 }), 3);
  const convoyGlow = addLine(routeGeo, lineMat({ color: PAL.accent, width: 13, opacity: 0.16, glow: 0.4, reveal: -1 }), 3);
  const convoy = addLine(routeGeo, lineMat({ color: PAL.accent, width: 4.2, opacity: 0.98, glow: DESK ? 0.0 : 0.55, head: 0.16, reveal: -1 }), 4);
  const interGeo = ribbon(WD.interstates.map((l) => l.p), WD.interstates.map((l) => l.d), ZG.inter);
  const interGlow = addLine(interGeo, lineMat({ color: PAL.inter, width: 9, opacity: DESK ? 0.10 : 0.18, glow: 0.4, reveal: -1 }), 3);
  const inter = addLine(interGeo, lineMat({ color: PAL.inter, width: 2.2, opacity: 0.95, glow: DESK ? 0.1 : 0.85, head: 0.8, reveal: -1 }), 4);
  inter.material.uniforms.uHeadK.value = 2.2;
  const driveGeo = ribbon([WD.drive], null, ZG.route + 0.0002);
  const drive = addLine(driveGeo, lineMat({ color: PAL.drive, width: 4.5, opacity: 1.0, glow: DESK ? 0.2 : 1.6, head: 0.35, reveal: -1 }), 5);
  const driveLen = driveGeo.attributes.aD.array[driveGeo.attributes.aD.count - 1];
  // the crossing: Cannstatt → Washington, a dashed arc like an old shipping lane
  const arcPts = []; { const a = V2(P.cannstatt), b = V2(P.washington), c = { x: (a.x + b.x) / 2, y: Math.max(a.y, b.y) + 4.2 };
    for (let i = 0; i <= 80; i++) { const u = i / 80; arcPts.push((1 - u) * (1 - u) * a.x + 2 * u * (1 - u) * c.x + u * u * b.x, (1 - u) * (1 - u) * a.y + 2 * u * (1 - u) * c.y + u * u * b.y); } }
  const arcGeo = ribbon([arcPts], null, ZG.plan); const arcLen = arcGeo.attributes.aD.array[arcGeo.attributes.aD.count - 1];
  const arc = addLine(arcGeo, lineMat({ color: PAL.accent, width: 1.8, opacity: 0.7, dash: 0.16, glow: 0.3, reveal: -1 }), 3);

  // ── small things drawn in code: paper grain, stamps, glowing dots ───────────────────────────────────────────────────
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
  const dot = (p, { size = 16 } = {}) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), dotMat(PAL.accent)); m.position.set(p.x, p.y, ZG.print - 0.001);
    m.material.uniforms.uSize.value = size; m.renderOrder = 7; m.frustumCulled = false; scene.add(m); const o = { m, k: 0, ring: 0 }; dots.push(o); return o; };

  // ── panels ───────────────────────────────────────────────────────────────────────────────────────────────────────────
  const live = [];   // panels whose DOM changes: re-captured only on the frames where their state key changes
  const panelOf = (html, w, h, o = {}) => { const dom = makePanelDom(root, html, w, h, { scale: o.scale || 2 }); const p = htmlPanel(stage, { canvas: dom.canvas, el: dom.el, w, h, live: !!o.live, shadow: o.shadow || null, radius: o.radius || 0 });
    p.el = dom.el; if (o.live) { p.keyFn = o.key; live.push(p); const cap0 = p.capture.bind(p); p.capture = () => { cap0(); p._capKey = p._curKey; }; } return p; };
  const loadImg = (src) => new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error(src)); im.src = src; });
  const SHADOW = { blur: 38, y: 16, opacity: PAL.shadowK, z: 0.0032, color: PAL.shadow };
  const things = {};     // every object that lands, by id: { p, z0, land, hero windows, sh }
  function print(id, file, cx, cy, wUnits, rot, land, { hero = [], layer = 0 } = {}) {
    return loadImg(`assets/${file}`).then((img) => {
      const w = wUnits * 1000, h = w * img.height / img.width;
      const p = imagePanel(stage, { img, w, h, shadow: SHADOW });
      p.group.position.set(cx, cy, ZG.print + layer * 0.0009); p.group.rotation.z = rot * DEG; p.mesh.renderOrder = 10 + layer; if (p.shadowMesh) p.shadowMesh.renderOrder = 9;
      things[id] = { p, z0: p.group.position.z, land, hero, w: w * U, h: h * U, x: cx, y: cy, rot: rot * DEG }; return things[id];
    });
  }
  function doc(id, html, wCss, hCss, cx, cy, rot, land, { hero = [], layer = 0, key = null } = {}) {
    const p = panelOf(html, wCss, hCss, { live: !!key, key, shadow: SHADOW });
    p.group.position.set(cx, cy, ZG.print + layer * 0.0009); p.group.rotation.z = rot * DEG; p.mesh.renderOrder = 10 + layer; if (p.shadowMesh) p.shadowMesh.renderOrder = 9;
    things[id] = { p, z0: p.group.position.z, land, hero, w: wCss * U, h: hCss * U, x: cx, y: cy, rot: rot * DEG, doc: true };
    return things[id];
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
  // the marks: SVG paths inside a document, drawn on the word (pathLength 1: dashoffset 1 → 0)
  const marks = [];
  function mark(T, sel, kind, t0, t1, { pad = 12, seed = 1, width = 5.5 } = {}) {
    const el = T.p.el, span = el.querySelector(sel); const R = el.getBoundingClientRect(), r = span.getBoundingClientRect();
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
    const m = { path, t0, t1, v: -1 }; marks.push(m); T.marks = (T.marks || []).concat(m); return m;
  }
  const markV = (m, t) => (m.t1 > m.t0 ? eIO((t - m.t0) / (m.t1 - m.t0)) : t >= m.t0 ? 1 : 0);
  const svgLayer = (w, h) => `<svg class="marks" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="position:absolute;left:0;top:0;overflow:visible"></svg>`;
  const greys = (n, w0 = 1, gap = 22, h = 12, seed = 5) => { const R = rng(seed); let s = ""; for (let i = 0; i < n; i++) s += `<div class="g" style="width:${Math.round((0.72 + R() * 0.28) * w0 * 100)}%;height:${h}px;margin:${gap}px 0"></div>`; return s; };
  const PAPER = `position:relative;width:100%;height:100%;overflow:hidden;color:${PAL.ink};background-color:${PAL.paper};
    background-image:url(${grainURL}),radial-gradient(ellipse at 28% 18%,rgba(255,255,255,.38),rgba(255,255,255,0) 58%),radial-gradient(ellipse at 76% 92%,rgba(120,92,56,.20),rgba(0,0,0,0) 60%);
    box-shadow:inset 0 0 70px rgba(120,96,60,.22);`;
  const GREY = `<style>.g{background:${PAL.grey};border-radius:4px;opacity:.85}</style>`;

  // ── 1896 · CANNSTATT ─────────────────────────────────────────────────────────────────────────────────────────────────
  const C = V2(P.cannstatt), Wsh = V2(P.washington), Bu = V2(P.bucyrus), Bo = V2(P.boone), SL = V2(P.saltlake), SF = V2(P.sanfrancisco);
  const TRUCK = { x: C.x - 0.05, y: C.y - 0.32 }, DAIM = { x: C.x + 1.5, y: C.y + 0.46 }, FLY = { x: C.x - 1.22, y: C.y + 0.08 };
  await Promise.all([
    print("daimler", "print_daimler.jpg", DAIM.x, DAIM.y, 0.50, 2.5, E.daimler_land, { hero: [[E.daimler_land - 0.3, E.truck_land - 0.1]], layer: 1 }),
    print("truck", "print_truck.jpg", TRUCK.x, TRUCK.y, 1.10, -1.5, E.truck_land, { hero: [[E.truck_land - 0.2, E.flyer_land - 0.2]], layer: 0 }),
  ]);
  const flyerHTML = `<div style="${PAPER}padding:64px 66px 50px">${GREY}${svgLayer(860, 900)}
    <div style="height:2px;background:${PAL.ink};opacity:.55;margin-bottom:6px"></div><div style="height:1px;background:${PAL.ink};opacity:.45;margin-bottom:30px"></div>
    <div style="font:400 50px 'UnifrakturMaguntia';line-height:1.15;text-align:center;margin-bottom:34px;white-space:nowrap">Ein „Daimler“ ist ein gutes Thier,</div>
    <div style="font:400 40px 'UnifrakturMaguntia';line-height:1.35;text-align:center;white-space:nowrap"><span id="ox">Zieht wie ein Ochs</span>, du siehst’s allhier,</div>
    <div style="font:400 40px 'UnifrakturMaguntia';line-height:1.35;text-align:center;margin-top:10px;white-space:nowrap"><span id="stable">Er frisst nichts, wenn im Stall er steht</span>,</div>
    <div style="margin:30px 30px 0">${greys(7, 1, 26, 12, 7)}</div>
    <div style="height:1px;background:${PAL.ink};opacity:.45;margin-top:28px"></div></div>`;
  const FLYER = doc("flyer", flyerHTML, 860, 900, FLY.x, FLY.y, -2.2, E.flyer_land, { hero: [[E.flyer_land - 0.25, E.atlantic + 0.4]], key: (t) => FLYER.marks.map((m) => markV(m, t).toFixed(2)).join() });
  const nobuy = imagePanel(stage, { img: stampCanvas("NO BUYERS", { seed: 4 }), w: 430, h: 131 });
  things.truck.p.group.add(nobuy.group); nobuy.group.position.set(0.17, 0.14, 0.0011); nobuy.group.rotation.z = -9 * DEG; nobuy.mesh.renderOrder = 14;

  // ── 1919 · WASHINGTON ────────────────────────────────────────────────────────────────────────────────────────────────
  const P1 = { x: Wsh.x + 1.45, y: Wsh.y + 0.22 }, DEP = { x: Wsh.x - 0.47, y: Wsh.y - 0.10 }, P2 = { x: Wsh.x - 0.60, y: Wsh.y + 1.06 };
  const TYPE = `font:400 26px 'Courier Prime';line-height:1.45;letter-spacing:.01em`;
  const p1HTML = `<div style="${PAPER}padding:70px 74px">${GREY}${svgLayer(920, 1220)}
    <div style="font:700 25px 'Courier Prime';text-align:center;line-height:1.5;letter-spacing:.04em">PRINCIPAL FACTS CONCERNING THE FIRST TRANSCONTINENTAL<br>ARMY MOTOR TRANSPORT EXPEDITION, WASHINGTON TO SAN FRANCISCO</div>
    <div style="font:700 23px 'Courier Prime';text-align:center;margin-top:14px;letter-spacing:.06em">JULY 7 TO SEPTEMBER 6, 1919</div>
    <div style="margin-top:40px">${greys(6, 1, 20, 11, 21)}</div>
    <div style="font:700 25px 'Courier Prime';text-align:center;margin:40px 0 18px;letter-spacing:.2em">OBJECTIVES</div>
    ${greys(2, 1, 18, 11, 22)}
    <div style="${TYPE};margin-top:18px">…to determine by actual experience the possibility and the problems involved in</div>
    <div style="${TYPE};white-space:nowrap"><span id="cross">moving an army across the continent</span>…</div>
    ${greys(6, 1, 20, 11, 23)}</div>`;
  const PAGE1 = doc("p1", p1HTML, 920, 1220, P1.x, P1.y, 1.4, E.p1_land, { hero: [[E.p1_land - 0.25, E.depart_land - 0.25]], key: (t) => PAGE1.marks.map((m) => markV(m, t).toFixed(2)).join() });
  const p2HTML = `<div style="${PAPER}padding:54px 70px">${GREY}${svgLayer(950, 600)}
    <div style="font:700 25px 'Courier Prime';text-align:center;margin:0 0 24px;letter-spacing:.2em">ROADS</div>
    <div style="${TYPE};white-space:nowrap">In 1919, there were <span id="nohw">no transcontinental highways</span>.</div>
    ${greys(2, 1, 16, 11, 31)}
    <div style="${TYPE};margin-top:8px">…the proposed location of the Lincoln Highway, which at that time</div>
    <div style="${TYPE};white-space:nowrap"><span id="onpaper">existed largely in the imagination and on paper</span>.</div>
    ${greys(3, 1, 16, 11, 32)}</div>`;
  const PAGE2 = doc("p2", p2HTML, 950, 600, P2.x, P2.y, -1.1, E.p2_land, { hero: [[E.p2_land - 0.25, E.convoy_go + 0.2]], layer: 1, key: (t) => PAGE2.marks.map((m) => markV(m, t).toFixed(2)).join() });
  await print("depart", "print_depart.jpg", DEP.x, DEP.y, 1.02, -2.0, E.depart_land, { hero: [[E.depart_land - 0.25, E.p2_land - 0.25]], layer: 0 });

  // ── THE ROAD · OHIO, ILLINOIS, IOWA ──────────────────────────────────────────────────────────────────────────────────
  const MUD = { x: Bu.x - 0.50, y: Bu.y - 0.46 }, BRI = { x: -7.42, y: Bu.y - 0.30 }, IKE = { x: Bo.x + 0.02, y: Bo.y - 0.66 };
  const UT = { x: SL.x - 0.10, y: SL.y + 0.78 }, BRT = { x: SF.x + 0.30, y: SF.y + 1.08 };
  await Promise.all([
    print("mud", "print_bucyrus.jpg", MUD.x, MUD.y, 1.08, 1.8, E.mud_land, { hero: [[E.mud_land - 0.25, E.bridge_land - 0.25]] }),
    print("bridge", "print_bridge.jpg", BRI.x, BRI.y, 0.98, -2.2, E.bridge_land, { hero: [[E.bridge_land - 0.25, E.ike_land - 0.25]] }),
    print("ike", "print_ike1919.jpg", IKE.x, IKE.y, 0.58, 1.2, E.ike_land, { hero: [[E.ike_land - 0.25, E.race[0] + 0.4]] }),
    print("utah", "print_utah.jpg", UT.x, UT.y, 0.98, -1.5, E.race[0] + 0.62, { hero: [[E.race[0] + 0.4, E.race[0] + 1.6]] }),
    print("brett", "print_brett.jpg", BRT.x, BRT.y, 0.96, 1.6, E.never, { hero: [[E.never - 0.3, E.y1956 - 0.2]] }),
  ]);
  // ── 1956 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
  const I59 = { x: Wsh.x + 0.92, y: Wsh.y - 0.78 }, LAW = { x: Wsh.x + 2.0, y: Wsh.y - 0.30 };
  await print("ike59", "print_ike1959.jpg", I59.x, I59.y, 0.60, -1.8, E.ike59_land, { hero: [[E.ike59_land - 0.3, E.law_land - 0.2]], layer: 2 });
  const OS = `font:400 27px 'Old Standard TT';line-height:1.5`;
  const lawHTML = `<div style="${PAPER}padding:64px 74px">${GREY}${svgLayer(920, 1220)}
    <div style="display:flex;justify-content:space-between;font:400 22px 'Old Standard TT';letter-spacing:.06em;opacity:.85"><span>PUBLIC LAW 627—JUNE 29, 1956</span><span>[70 STAT.</span></div>
    <div style="height:1px;background:${PAL.ink};opacity:.35;margin:12px 0 34px"></div>
    <div style="font:700 34px 'Old Standard TT';text-align:center;letter-spacing:.12em">AN ACT</div>
    <div style="margin:18px 40px 0">${greys(3, 1, 16, 10, 41)}</div>
    <div style="font:700 28px 'Old Standard TT';text-align:center;margin:38px 0 6px;letter-spacing:.05em">FEDERAL-AID HIGHWAY ACT OF 1956</div>
    <div style="margin-top:26px">${greys(5, 1, 18, 10, 42)}</div>
    <div style="font:700 22px 'Old Standard TT';margin:30px 0 10px;letter-spacing:.04em">(l) INCREASE IN MILEAGE.—</div>
    <div style="${OS}">…amended by striking out “<span id="forty" style="white-space:nowrap">forty thousand</span>”, and inserting in lieu thereof “<span id="fortyone" style="white-space:nowrap">forty-one thousand</span>”…</div>
    <div style="margin-top:12px">${greys(5, 1, 18, 10, 43)}</div></div>`;
  const LAWD = doc("law", lawHTML, 920, 1220, LAW.x, LAW.y, 1.6, E.law_land, { hero: [[E.law_land - 0.25, E.interstate + 0.3]], layer: 3, key: (t) => LAWD.marks.map((m) => markV(m, t).toFixed(2)).join() });
  const stamp62 = imagePanel(stage, { img: stampCanvas("62 DAYS", { seed: 9, size: 0.5 }), w: 520, h: 158 });
  stamp62.group.position.set(SF.x + 0.62, SF.y - 0.42, ZG.print + 0.004); stamp62.group.rotation.z = -7 * DEG; stamp62.mesh.renderOrder = 16; stamp62.state.opacity = 0;

  // ── the marks on the words ──────────────────────────────────────────────────────────────────────────────────────────
  // (measured after layout: the fonts are loaded)
  mark(FLYER, "#ox", "circle", E.circle_ox[0], E.circle_ox[0] + 0.85, { seed: 3 });
  mark(FLYER, "#stable", "underline", E.under_stable[0], E.under_stable[1] - 0.15, { seed: 4, width: 5 });
  mark(PAGE1, "#cross", "circle", E.circle_cross[0], E.circle_cross[0] + 1.0, { seed: 5, pad: 10 });
  mark(PAGE2, "#nohw", "underline", E.under_nohw[0], E.under_nohw[0] + 0.7, { seed: 6 });
  mark(PAGE2, "#onpaper", "circle", E.circle_paper[0], E.circle_paper[0] + 1.25, { seed: 7, pad: 10 });
  mark(LAWD, "#forty", "strike", E.strike40[0], E.strike40[1], { seed: 8, width: 5 });
  mark(LAWD, "#fortyone", "circle", E.circle41[0], E.circle41[1], { seed: 9, pad: 10 });
  // marks on photographs: SVG overlays as their own transparent panels on the print
  function photoMarks(T, shapes, key) {
    const w = Math.round(T.w * 1000), h = Math.round(T.h * 1000);
    const html = `<div style="position:relative;width:100%;height:100%">${svgLayer(w, h)}${shapes.map((s, i) => `<div id="${s.id}" style="position:absolute;left:${s.x * w}px;top:${s.y * h}px;width:${s.w * w}px;height:${s.h * h}px"></div>`).join("")}</div>`;
    const o = panelOf(html, w, h, { live: true, key: () => "" }); o.mesh.renderOrder = 13 + (T.p.mesh.renderOrder - 10);
    T.p.group.add(o.group); o.group.position.set(0, 0, 0.0007); o.group.rotation.z = 0; o.state.opacity = 0;
    const host = { p: o, w: T.w, h: T.h };
    for (const s of shapes) mark(host, "#" + s.id, s.kind, s.t0, s.t1, { seed: s.seed || 1, pad: s.pad ?? 8, width: s.width || 7 });
    o.keyFn = (t) => host.marks.map((m) => markV(m, t).toFixed(2)).join(); T.overlay = o; return o;
  }
  photoMarks(things.truck, [{ id: "mk-cart", kind: "circle", x: 0.02, y: 0.50, w: 0.20, h: 0.17, t0: E.circle_cart[0], t1: E.circle_cart[0] + 0.8, seed: 2 },
                             { id: "mk-engine", kind: "circle", x: 0.235, y: 0.40, w: 0.18, h: 0.27, t0: E.circle_engine[0], t1: E.circle_engine[0] + 0.7, seed: 3 }]);
  photoMarks(things.ike, [{ id: "mk-face", kind: "brackets", x: 0.375, y: 0.065, w: 0.19, h: 0.155, t0: E.ike_brackets, t1: E.ike_brackets + 0.45, width: 6, pad: 0 }]);

  // ── labels: names on the prints, places on the map (type in, a click per letter in the sound) ──────────────────────
  const LBL = (text, size = 26, ls = 0.16) => { const ctx = document.createElement("canvas").getContext("2d"); ctx.font = `600 ${size}px 'IBM Plex Mono'`;
    const w = Math.ceil(ctx.measureText(text).width + text.length * size * ls + 44), h = Math.round(size * 1.95); return { w, h }; };
  function nameTag(T, text, t, { dy = -0.05, size = 26, side = "bottom", dx = 0, at = null } = {}) {
    const { w, h } = LBL(text, size); const st = { n: 0 };
    const html = `<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;background:${PAL.labelBox};border:1px solid ${PAL.labelBoxLine};font:600 ${size}px 'IBM Plex Mono';letter-spacing:.16em;color:${PAL.labelInk};white-space:nowrap"><span class="tx"></span></div>`;
    const o = panelOf(html, w, h, { live: true, key: () => String(Math.floor(st.n)) });
    T.p.group.add(o.group); o.group.position.set(at ? at[0] : dx, at ? at[1] : side === "bottom" ? -T.h / 2 + dy : T.h / 2 - dy, 0.0012); o.mesh.renderOrder = 15; o.state.opacity = 0;
    const span = o.el.querySelector(".tx");
    tl.set(o.state, { opacity: 1 }, t); tl.fromTo(st, { n: 0 }, { n: text.length, duration: Math.min(0.75, 0.032 * text.length + 0.1), ease: "none", immediateRender: false }, t);
    d.onSync(() => { span.textContent = text.slice(0, Math.floor(st.n)); });
    o.typeAt = t; o.text = text; return o;
  }
  function counterTag(T, word, to, t0, t1, { dx = 0, dy = -0.06 } = {}) {
    const size = 30, w = 330, h = 84, st = { v: 0 };
    const html = `<div style="width:100%;height:100%;display:flex;align-items:center;gap:18px;padding:0 26px;background:${PAL.labelBox};border:1px solid ${PAL.labelBoxLine};white-space:nowrap">
      <span class="n" style="font:600 46px 'IBM Plex Mono';color:${PAL.accent}">0</span><span style="font:600 ${size - 6}px 'IBM Plex Mono';letter-spacing:.18em;color:${PAL.labelInk}">${word}</span></div>`;
    const o = panelOf(html, w, h, { live: true, key: () => String(Math.round(st.v)) });
    T.p.group.add(o.group); o.group.position.set(T.w / 2 - w * U / 2 - 0.045 + dx, -T.h / 2 + h * U / 2 + 0.045, 0.0012); o.mesh.renderOrder = 15; o.state.opacity = 0;
    const n = o.el.querySelector(".n");
    tl.set(o.state, { opacity: 1 }, t0 - 0.05); tl.fromTo(st, { v: 0 }, { v: to, duration: t1 - t0, ease: "power2.out", immediateRender: false }, t0);
    d.onSync(() => { n.textContent = String(Math.round(st.v)); }); o.countT = [t0, t1]; return o;
  }
  const placeLabels = [];
  function placeLabel(text, p, { dx = 0.05, dy = 0.0, size = 24, ls = 0.34, color = PAL.label, win = [0, 1e9], country = false, halo = false } = {}) {
    const ctx = document.createElement("canvas").getContext("2d"); ctx.font = `500 ${size}px 'IBM Plex Mono'`;
    const w = Math.ceil(ctx.measureText(text).width + text.length * size * ls + 20), h = Math.round(size * 1.6);
    const sh = halo ? `;text-shadow:0 0 3px ${PAL.bg || "#0a1114"},0 0 6px ${PAL.bg || "#0a1114"},0 0 1px ${PAL.bg || "#0a1114"}` : "";
    const html = `<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:${dx >= 0 ? "flex-start" : "flex-end"};font:500 ${size}px 'IBM Plex Mono';letter-spacing:${ls}em;color:${color};white-space:nowrap${sh}">${text}</div>`;
    const o = panelOf(html, w, h); o.group.position.set(p.x, p.y, ZG.print - 0.0006); o.mesh.renderOrder = 8; o.state.opacity = 0;
    const L = { o, p, dx, dy, w: w * U, h: h * U, win, country }; placeLabels.push(L); return L;
  }
  placeLabel("CANNSTATT", C, { win: [1.6, E.atlantic + 1.0] });
  placeLabel("GERMANY", V2(P.germany, -0.25, 0.0), { size: 30, ls: 0.6, color: PAL.country, win: [E.y1896_out - 0.3, E.atlantic + 0.8], country: true, dx: -0.0001 });
  placeLabel("ATLANTIC OCEAN", { x: 5.2, y: 1.55 }, { size: 30, ls: 0.6, color: PAL.country, win: [E.atlantic - 0.2, E.p1_land], country: true });
  placeLabel("WASHINGTON", Wsh, { dx: 0.05, dy: -0.06, win: [E.p1_land - 0.5, E.convoy_go + 1.0] });
  placeLabel("BUCYRUS, OHIO", Bu, { win: [E.bucyrus_label, E.bridge_land + 0.3] });
  placeLabel("BOONE, IOWA", Bo, { win: [E.ike_land, E.race[0] + 0.8] });
  placeLabel("SAN FRANCISCO", SF, { dx: -0.05, win: [E.race[1] - 0.9, E.y1956] });
  placeLabel("WASHINGTON", Wsh, { dx: 0.05, dy: -0.06, win: [E.y1956_out - 0.2, E.interstate + 0.4] });
  const dC = dot(C), dW = dot(Wsh), dB = dot(Bu, { size: 13 }), dO = dot(Bo, { size: 13 }), dS = dot(SF);
  const dotWins = [[dC, [1.6, E.atlantic + 1.6]], [dW, [E.p1_land - 0.6, 1e9]], [dB, [E.mud_land - 0.2, 1e9]], [dO, [E.ike_land - 0.2, 1e9]], [dS, [E.race[1] - 0.5, 1e9]]];
  const nights = RT.stops.filter((st) => st.night && st.name !== "Washington" && st.name !== "San Francisco").map((st) => {
    const D = dot({ x: st.x, y: st.y }, { size: 7 }); D.night = st.s; return D; });
  // leader lines from a print to its place
  const leaders = [];
  function leader(from, to, t) { const g = ribbon([[from.x, from.y, to.x, to.y]], null, ZG.print - 0.0012); const len = Math.hypot(to.x - from.x, to.y - from.y);
    const m = addLine(g, lineMat({ color: PAL.accent, width: 1.5, opacity: 0.85, reveal: -1, glow: 0.3 }), 7);
    tl.fromTo(m.material.uniforms.uReveal, { value: -0.001 }, { value: len + 0.01, duration: 0.45, ease: "power2.out", immediateRender: false }, t); leaders.push(m); return m; }
  leader({ x: TRUCK.x + 0.02, y: TRUCK.y + things.truck.h / 2 }, C, E.truck_land + 0.2);
  leader({ x: DEP.x + 0.25, y: DEP.y + things.depart.h / 2 }, Wsh, E.depart_land + 0.25);
  leader({ x: MUD.x + 0.3, y: MUD.y + things.mud.h / 2 }, Bu, E.mud_land + 0.2);
  leader({ x: IKE.x, y: IKE.y + things.ike.h / 2 }, Bo, E.ike_land + 0.3);
  leader({ x: SF.x + 0.62, y: SF.y - 0.42 + 0.06 }, SF, E.stamp62 + 0.15);

  // names and numbers
  nameTag(things.daimler, "GOTTLIEB DAIMLER", E.daimler_label, { size: 24 });
  counterTag(things.depart, "VEHICLES", 79, E.count79[0], E.count79[0] + 0.85);
  counterTag(things.bridge, "BRIDGES", 88, E.count88[0], E.count88[0] + 0.75);
  nameTag(things.ike, "LT. COL. DWIGHT D. EISENHOWER", E.ike_label, { size: 21, at: [0.0, things.ike.h * (0.5 - 0.262)] });
  nameTag(things.ike59, "PRESIDENT EISENHOWER", E.ike59_land + 0.05, { size: 24, at: [0.0, -things.ike59.h / 2 + 0.07] });

  // ── HUD: years, the big numbers, the timeline, the end ──────────────────────────────────────────────────────────────
  const HUDS = [];
  function hud(html, w, h, x, y, order = 60, o = {}) { const p = panelOf(html, w, h, o); HUDS.push(p); stage.hud(p, { x, y, dist: 0.5 }); p.state.opacity = 0; p.mesh.renderOrder = order; p.base = p.group.scale.x; return p; }
  const rule = (dir) => `<div style="width:230px;height:1.5px;background:linear-gradient(${dir}, rgba(${DESK ? "60,40,20" : "160,180,178"},0), rgba(${DESK ? "60,40,20" : "160,180,178"},.85))"></div>`;
  function yearTitle(text, t0, t1, { y = -40 } = {}) {
    const html = `<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;gap:54px">${rule("90deg")}
      <div style="font:400 152px 'Cormorant Garamond';letter-spacing:.40em;margin-right:-.40em;color:${PAL.hud};line-height:1">${text}</div>${rule("270deg")}</div>`;
    const p = hud(html, 1500, 240, 0, y, 62); const k = { s: 1.06 };
    tl.to(p.state, { opacity: 1, duration: 0.55, ease: "power2.out" }, t0 - 0.05); tl.fromTo(k, { s: 1.06 }, { s: 1.0, duration: t1 - t0 + 0.6, ease: "power2.out", immediateRender: false }, t0 - 0.05);
    tl.to(p.state, { opacity: 0, duration: 0.55, ease: "power2.in" }, t1);
    d.onSync(() => p.group.scale.setScalar(p.base * k.s)); return p;
  }
  yearTitle("1896", E.y1896, E.y1896_out); yearTitle("1919", E.y1919, E.y1919_out); yearTitle("1956", E.y1956, E.y1956_out);
  const hp = hud(`<div style="width:100%;height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center">
      <div style="font:400 330px 'Cormorant Garamond';color:${PAL.hud};line-height:.82">4</div>
      <div style="font:600 46px 'IBM Plex Mono';letter-spacing:.5em;margin-right:-.5em;color:${PAL.accent};margin-top:14px">HP</div></div>`, 460, 470, 600, -20, 62);
  { const k = { s: 1.1 }; tl.to(hp.state, { opacity: 1, duration: 0.35 }, E.hp - 0.05); tl.fromTo(k, { s: 1.1 }, { s: 1, duration: 0.7, ease: "power3.out", immediateRender: false }, E.hp - 0.05);
    tl.to(hp.state, { opacity: 0, duration: 0.5 }, E.hp_out); d.onSync(() => hp.group.scale.setScalar(hp.base * k.s)); }
  const pool = hud(`<div style="width:100%;height:100%;background:radial-gradient(ellipse at 50% 50%, ${DESK ? "rgba(250,244,230,.82)" : "rgba(5,9,11,.78)"} 0%, ${DESK ? "rgba(250,244,230,.5)" : "rgba(5,9,11,.5)"} 38%, rgba(0,0,0,0) 70%)"></div>`, 1500, 700, 0, -170, 59);
  tl.to(pool.state, { opacity: 1, duration: 0.6 }, E.pct[0] - 0.3); tl.to(pool.state, { opacity: 0, duration: 0.8 }, E.end_fade - 0.3);
  tl.to([inter.material.uniforms.uOpacity], { value: 0.55, duration: 0.8 }, E.pct[0] - 0.3); tl.to(interGlow.material.uniforms.uOpacity, { value: 0.09, duration: 0.8 }, E.pct[0] - 0.3);
  const pctS = { v: 0 };
  const pct = hud(`<div style="width:100%;height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center">
      <div style="font:300 250px 'Cormorant Garamond';color:${PAL.hud};line-height:.9"><span class="n">0.0</span><span style="font-size:.52em;margin-left:8px">%</span></div>
      <div style="font:600 25px 'IBM Plex Mono';letter-spacing:.24em;color:${PAL.hudMute};margin-top:18px">OF U.S. FREIGHT, BY WEIGHT · 2024 · ATA</div></div>`, 1100, 400, 0, -170, 63,
    { live: true, key: () => pctS.v.toFixed(1) });
  { const n = pct.el.querySelector(".n"); tl.to(pct.state, { opacity: 1, duration: 0.4 }, E.pct[0] - 0.1);
    tl.fromTo(pctS, { v: 0 }, { v: 72.7, duration: E.pct[1] - E.pct[0], ease: "power2.out", immediateRender: false }, E.pct[0]);
    tl.to(pct.state, { opacity: 0, duration: 0.45 }, E.days62 - 0.75); d.onSync(() => { n.textContent = pctS.v.toFixed(1); }); }
  const six = { k: 0 };
  const days = hud(`<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;font:300 250px 'Cormorant Garamond';color:${PAL.hud};line-height:1">
      <div class="row" style="display:flex;align-items:baseline"><span class="six" style="display:inline-block">6</span><span>2</span><span style="font:600 58px 'IBM Plex Mono';letter-spacing:.42em;color:${PAL.accent};margin-left:40px">DAYS</span></div></div>`,
    1100, 360, 0, -170, 63, { live: true, key: () => six.k.toFixed(3) });
  { const sx = days.el.querySelector(".six"), row = days.el.querySelector(".row"), sw = sx.getBoundingClientRect().width;
    tl.to(days.state, { opacity: 1, duration: 0.4 }, E.days62 - 0.05);
    tl.fromTo(six, { k: 0 }, { k: 1, duration: 0.62, ease: "power2.in", immediateRender: false }, E.six_falls);
    d.onSync(() => { const k = six.k; sx.style.transform = `translate(${-8 * k}px, ${k * k * 520}px) rotate(${-26 * k}deg)`; sx.style.opacity = String(1 - sstep(0.55, 1, k)); row.style.transform = `translateX(${-sw * 0.5 * eIO(clamp((k - 0.25) / 0.75))}px)`; }); }
  // the timeline along the bottom: 1896 · 1919 · 1956 · today
  const YX = (yr) => ((yr - 1880) / (2032 - 1880)) * 1400 + 50;
  const tlS = { yr: 1896 };
  const tlHTML = `<div style="position:relative;width:100%;height:100%">
      <div style="position:absolute;left:50px;right:50px;top:30px;height:1px;background:${DESK ? "rgba(60,40,20,.35)" : "rgba(150,172,170,.30)"}"></div>
      ${[[1896, "1896"], [1919, "1919"], [1956, "1956"], [2024, "TODAY"]].map(([yr, t]) => `<div style="position:absolute;left:${YX(yr) - 60}px;width:120px;top:40px;text-align:center;font:500 17px 'IBM Plex Mono';letter-spacing:.2em;color:${PAL.hudMute}" class="y${yr}">${t}</div>
        <div style="position:absolute;left:${YX(yr) - 0.5}px;top:25px;width:1px;height:11px;background:${PAL.hudMute};opacity:.7"></div>`).join("")}
      <div class="mk" style="position:absolute;top:21px;left:0;width:3px;height:19px;background:${PAL.accent};box-shadow:0 0 12px ${PAL.accent}"></div></div>`;
  const timeline = hud(tlHTML, 1500, 70, 0, 470, 61, { live: true, key: () => tlS.yr.toFixed(1) });
  { const mk = timeline.el.querySelector(".mk"); const labs = { 1896: timeline.el.querySelector(".y1896"), 1919: timeline.el.querySelector(".y1919"), 1956: timeline.el.querySelector(".y1956"), 2024: timeline.el.querySelector(".y2024") };
    tl.to(timeline.state, { opacity: 0.9, duration: 0.8 }, E.y1896 + 0.3);
    for (const [yr, t] of [[1919, E.y1919], [1956, E.y1956], [2024, E.today]]) tl.to(tlS, { yr, duration: 1.3, ease: "power2.inOut" }, t - 0.2);
    tl.to(timeline.state, { opacity: 0, duration: 0.6 }, E.end_fade - 0.2);
    d.onSync(() => { mk.style.left = `${YX(tlS.yr) - 1.5}px`; for (const [yr, el] of Object.entries(labs)) { const near = Math.abs(tlS.yr - Number(yr)) < 3; el.style.color = near ? PAL.hud : PAL.hudMute; } }); }
  // the end: black, then the credits
  const black = new THREE.Mesh(new THREE.PlaneGeometry(4, 3), new THREE.MeshBasicMaterial({ color: col(DESK ? "#120b06" : "#000000"), transparent: true, opacity: 0, depthWrite: false, depthTest: false }));
  black.renderOrder = 80; stage.camera.add(black); black.position.set(0, 0, -0.52); d.onSync(() => { black.visible = black.material.opacity > 0.002; });
  tl.to(black.material, { opacity: 1, duration: 1.3, ease: "power1.in" }, E.end_fade);
  const credits = hud(`<div style="width:100%;height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:26px;color:#e8e1d1">
      <div style="font:300 64px 'Cormorant Garamond';letter-spacing:.42em;margin-right:-.42em">THE ROAD WEST</div>
      <div style="width:120px;height:1px;background:rgba(232,225,209,.4)"></div>
      <div style="font:400 26px 'EB Garamond';text-align:center;line-height:1.6;opacity:.78">Photographs: Dwight D. Eisenhower Presidential Library · U.S. National Archives · Library of Congress<br>Tekniska museet (CC BY 2.0) · Gottlieb Daimler portrait (public domain)<br>Map and Interstate data: Natural Earth · Narration: ElevenLabs · Drawn entirely in code</div></div>`, 1700, 500, 0, -10, 90);
  credits.mesh.material.depthTest = false; tl.to(credits.state, { opacity: 1, duration: 0.8 }, E.credits);

  // ── TIMELINE OF THE WORLD ───────────────────────────────────────────────────────────────────────────────────────────
  for (const id of ["daimler", "truck", "flyer", "p1", "depart", "p2", "mud", "bridge", "ike", "utah", "brett", "ike59", "law"]) dropIn(things[id], things[id].land, id === "utah" ? { lift: 0.3, dur: 0.32 } : {});
  // the photo marks live on their prints: visible from the print's landing
  for (const id of ["truck", "ike"]) tl.set(things[id].overlay.state, { opacity: 1 }, things[id].land);
  // NO BUYERS: the stamp falls hard on the word
  { const st = nobuy.state, g = nobuy.group, base = g.scale.x; st.opacity = 0; const k = { s: 2.4 };
    tl.set(st, { opacity: 0 }, 0); tl.set(st, { opacity: 0.95 }, E.stamp_nobuy - 0.09);
    tl.fromTo(k, { s: 2.4 }, { s: 1, duration: 0.09, ease: "power3.in", immediateRender: false }, E.stamp_nobuy - 0.09);
    d.onSync(() => g.scale.setScalar(base * k.s)); }
  { const st = stamp62.state, g = stamp62.group, base = g.scale.x; const k = { s: 2.4 };
    tl.set(st, { opacity: 0.95 }, E.stamp62 - 0.09); tl.fromTo(k, { s: 2.4 }, { s: 1, duration: 0.09, ease: "power3.in", immediateRender: false }, E.stamp62 - 0.09);
    d.onSync(() => g.scale.setScalar(base * k.s)); }
  // the road: dashed on paper, then the convoy in red, stop after stop
  const routeLen = RT.len;
  tl.fromTo(plan.material.uniforms.uReveal, { value: -0.01 }, { value: routeLen, duration: E.plan_route[1] - E.plan_route[0], ease: "power1.inOut", immediateRender: false }, E.plan_route[0]);
  tl.fromTo(arc.material.uniforms.uReveal, { value: -0.01 }, { value: arcLen, duration: 3.6, ease: "power1.inOut", immediateRender: false }, E.atlantic + 0.4);
  tl.to(arc.material.uniforms.uOpacity, { value: 0.0, duration: 1.0 }, E.depart_land);
  const sBu = stopS("Bucyrus"), sDix = stopS("Dixon"), sBo = stopS("Boone"), sJef = stopS("Jefferson");
  const convoyS = { s: -0.01 };
  tl.to(convoyS, { s: sBu, duration: E.mud_land - E.convoy_go, ease: "power2.inOut" }, E.convoy_go);
  tl.to(convoyS, { s: sDix, duration: E.bridge_land - E.mud_land - 0.1, ease: "power1.inOut" }, E.mud_land + 0.1);
  tl.to(convoyS, { s: sBo, duration: E.ike_land - E.bridge_land - 0.1, ease: "power1.inOut" }, E.bridge_land + 0.1);
  tl.to(convoyS, { s: sJef, duration: E.race[0] - E.ike_land - 0.3, ease: "none" }, E.ike_land + 0.2);
  tl.to(convoyS, { s: routeLen, duration: E.race[1] - 0.25 - E.race[0], ease: "power2.inOut" }, E.race[0]);
  tl.to(plan.material.uniforms.uOpacity, { value: 0.25, duration: 2 }, E.convoy_go + 2);
  // 1956 → the Interstate grows out of Washington along its own roads
  const interMax = WD.interstate_max + 0.5;
  tl.fromTo([inter.material.uniforms.uReveal, interGlow.material.uniforms.uReveal], { value: -0.01 }, { value: interMax, duration: 3.9, ease: "power2.out", immediateRender: false }, E.interstate - 0.05);
  tl.to([convoy.material.uniforms.uOpacity], { value: 0.55, duration: 1.2 }, E.interstate + 0.5); tl.to(convoyGlow.material.uniforms.uOpacity, { value: 0.05, duration: 1.2 }, E.interstate + 0.5);
  tl.fromTo(drive.material.uniforms.uReveal, { value: -0.01 }, { value: driveLen, duration: E.two - E.six_falls + 0.35, ease: "power2.inOut", immediateRender: false }, E.six_falls - 0.05);
  tl.set(black.material, { opacity: 0 }, 0);
  tl.to(PAGE1.p.state, { opacity: 0, duration: 1.2, ease: "power1.inOut" }, E.y1956 - 0.4);
  // the opening: up from black
  tl.fromTo(stage.presentMat.uniforms.flash, { value: 1 }, { value: 0, duration: 1.4, ease: "power2.out", immediateRender: false }, 0);

  // ── THE CAMERA: one continuous move. Keys → C1 Hermite per channel (log distance), never a dead stop; handheld on top ─
  // aim at the real words: where each circled phrase sits in the world once its page has landed
  const LOC = (T, sel) => { const v = T.p.locate(sel); return { x: v.x, y: v.y }; };
  const Lox = LOC(FLYER, "#ox"), Lst = LOC(FLYER, "#stable"), Lcr = LOC(PAGE1, "#cross"), Lhw = LOC(PAGE2, "#nohw"), Lpa = LOC(PAGE2, "#onpaper"), L41 = LOC(LAWD, "#fortyone");
  // the move back east (1956 → the President) as fractions of the whole move, from 0.2 s before the year to 0.2 s after the print lands:
  // with the 11-03 word times the landing came 0.49 s earlier and a key tied to the year left 0.29 s for a 2.4-unit pan (a whip)
  const M56 = (u) => (E.y1956 - 0.2) + u * ((E.ike59_land + 0.2) - (E.y1956 - 0.2));
  const KEYS = [
    // t, x, y, distance, tilt°, yaw°
    [0.0, C.x - 0.5, C.y + 1.95, 9.6, 24, -6], [1.9, C.x + 0.05, C.y + 0.95, 6.2, 20, -4], [3.5, C.x + 0.95, C.y + 0.42, 2.7, 14, -2],
    [E.daimler_land + 0.1, DAIM.x - 0.06, DAIM.y - 0.03, 1.43, 9, -1.5], [E.truck_land - 0.05, DAIM.x - 0.42, DAIM.y - 0.16, 1.70, 10, -0.5],
    [E.circle_cart[0] + 0.4, TRUCK.x - 0.12, TRUCK.y - 0.02, 1.62, 9, 0.4], [E.circle_engine[0] - 0.6, TRUCK.x - 0.14, TRUCK.y + 0.0, 1.5, 9, 0.5],
    [E.circle_engine[0] + 0.5, TRUCK.x - 0.13, TRUCK.y + 0.01, 1.31, 8, 0.2], [E.hp + 0.7, TRUCK.x + 0.22, TRUCK.y + 0.0, 1.78, 10, -0.4],
    [E.hp_out + 0.5, TRUCK.x + 0.08, TRUCK.y + 0.02, 1.92, 11, -0.8], [E.stamp_nobuy + 0.15, TRUCK.x - 0.04, TRUCK.y + 0.06, 2.02, 10, -1.0],
    [E.flyer_land - 1.0, TRUCK.x - 0.55, TRUCK.y + 0.16, 2.05, 11, -0.8], [E.flyer_land + 0.25, FLY.x + 0.03, FLY.y + 0.03, 1.66, 9, 0],
    [E.circle_ox[0] + 0.4, Lox.x + 0.16, Lox.y - 0.06, 1.22, 8, 0], [E.under_stable[0] - 0.5, Lst.x - 0.0, Lst.y - 0.02, 1.24, 8, 0],
    [E.under_stable[1] - 0.2, Lst.x - 0.14, Lst.y - 0.05, 1.34, 9, 0],
    [E.atlantic + 0.9, FLY.x - 1.3, FLY.y - 0.12, 3.4, 16, 2], [E.atlantic + 2.2, 8.2, 2.0, 13.2, 24, 3], [E.y1919 + 0.3, 1.0, 0.9, 10.0, 22, 2],
    [E.p1_land - 0.5, P1.x + 0.28, P1.y + 0.22, 2.92, 15, 1], [E.p1_land + 0.35, P1.x + 0.02, P1.y + 0.2, 1.75, 11, 0],
    [E.circle_cross[0] - 0.4, Lcr.x + 0.2, Lcr.y + 0.05, 1.26, 9, 0], [E.circle_cross[0] + 1.2, Lcr.x + 0.12, Lcr.y + 0.02, 1.3, 9, 0],
    [E.depart_land + 0.3, DEP.x + 0.05, DEP.y + 0.0, 1.70, 10, 0], [E.p2_land - 0.9, DEP.x - 0.06, DEP.y + 0.16, 1.81, 11, 0],
    [E.p2_land + 0.35, P2.x + 0.02, P2.y + 0.04, 1.46, 9, 0], [E.under_nohw[0] + 0.6, Lhw.x - 0.12, Lhw.y - 0.07, 1.31, 9, 0],
    [E.plan_route[0] + 0.5, Lpa.x - 0.01, Lpa.y + 0.01, 1.42, 10, 0], [E.circle_paper[0] + 0.7, Lpa.x - 0.07, Lpa.y + 0.03, 1.32, 9, 0],
    [Math.min(E.convoy_go - 0.2, E.mud_land - 1.0), P2.x - 0.32, P2.y - 0.14, 1.81, 12, 0],   // ≥ 1.2 s for the run to the mud on "sink"
    [E.mud_land + 0.2, MUD.x + 0.05, MUD.y + 0.08, 1.70, 11, 0], [E.bridge_land - 0.6, MUD.x - 0.28, MUD.y + 0.1, 1.87, 12, 0],
    [E.bridge_land + 0.25, BRI.x + 0.05, BRI.y + 0.04, 1.70, 11, 0], [E.ike_land - 0.7, BRI.x - 0.35, BRI.y + 0.05, 1.87, 12, 0],
    [E.ike_land + 0.3, IKE.x + 0.0, IKE.y + 0.02, 1.58, 10, 0], [E.ike_brackets + 0.5, IKE.x - 0.02, IKE.y + 0.29, 1.08, 8, 0],
    [E.race[0] - 0.4, IKE.x - 0.11, IKE.y + 0.27, 1.17, 8, 0],
    [E.race[0] + 0.5, IKE.x - 1.2, IKE.y + 0.3, 3.2, 20, 0], [E.race[0] + 1.35, UT.x + 0.2, UT.y - 0.3, 3.5, 22, 0],
    [E.race[1] - 0.5, SF.x + 0.55, SF.y - 0.35, 2.5, 15, 0], [E.never - 0.5, SF.x + 0.42, SF.y - 0.02, 2.3, 14, 0],
    [E.never + 0.3, BRT.x + 0.0, BRT.y - 0.02, 1.6, 10, 0], [E.y1956 - 1.4, BRT.x + 0.06, BRT.y + 0.06, 1.48, 9, 0],
    [E.y1956 - 0.2, BRT.x + 0.7, BRT.y - 0.05, 4.0, 15, -1], [M56(0.306), -10.4, -0.25, 9.6, 18, -2], [M56(0.584), -6.6, -0.5, 8.4, 17, -2], [M56(0.777), -4.2, -0.8, 3.6, 14, -1],
    [E.ike59_land + 0.2, I59.x + 0.02, I59.y + 0.02, 1.54, 10, 0], [E.law_land - 0.9, I59.x + 0.0, I59.y + 0.1, 1.31, 9, 0],
    [E.law_land + 0.3, LAW.x + 0.0, LAW.y + 0.12, 1.66, 10, 0], [E.strike40[0] - 0.2, L41.x + 0.21, L41.y + 0.03, 1.34, 8, 0],
    [E.circle41[1] + 0.3, L41.x + 0.07, L41.y + 0.01, 1.36, 8, 0], [E.interstate - 0.4, LAW.x - 0.55, LAW.y - 0.2, 2.81, 14, 0],
    [E.interstate + 0.8, -6.6, -0.5, 7.6, 16, -1], [E.interstate + 3.4, -9.0, -0.45, 12.6, 13, -1], [E.pct[1] + 1.0, -9.45, -0.43, 13.2, 12, -1],
    [E.two + 0.2, -9.95, -0.43, 13.8, 12, -1], [E.duration + 0.2, -10.6, -0.4, 14.9, 13, -1],
  ].sort((a, b) => a[0] - b[0]);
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
  const CX = track(1), CY = track(2), CD = track(3, Math.log), CT = track(4), CYW = track(5);
  const SHAKES = [[E.stamp_nobuy, 1.0], [E.stamp62, 1.0], ...["daimler", "truck", "flyer", "p1", "depart", "p2", "mud", "bridge", "ike", "brett", "ike59", "law"].map((id) => [things[id].land, 0.22])];
  const shake = (t) => { let x = 0, y = 0, r = 0; for (const [te, A] of SHAKES) { if (t < te || t > te + 0.7) continue; const k = A * Math.exp(-(t - te) / 0.13);
    x += k * Math.sin((t - te) * 71 + te); y += k * Math.sin((t - te) * 57 + 1.7 * te); r += k * Math.sin((t - te) * 43 + 0.3); } return { x, y, r }; };
  const camAt = (t) => {
    const dist = Math.exp(CD(t)), tilt = CT(t) * DEG, yaw = CYW(t) * DEG;
    const hA = 0.0016 * dist * HH, hx = hA * (Math.sin(t * 1.13) + 0.55 * Math.sin(t * 2.71 + 1.3) + 0.22 * Math.sin(t * 6.1 + 0.4)),
      hy = hA * (Math.sin(t * 0.97 + 2.1) + 0.55 * Math.sin(t * 2.33 + 0.2) + 0.22 * Math.sin(t * 5.3 + 2.2)),
      hr = 0.0015 * HH * (Math.sin(t * 0.71 + 0.5) + 0.5 * Math.sin(t * 1.9 + 1.1)), sk = shake(t), sA = 0.0055 * dist * HH;
    const tx = CX(t) + hx + sk.x * sA, ty = CY(t) + hy + sk.y * sA;
    return { x: tx - dist * Math.sin(tilt) * Math.sin(yaw), y: ty - dist * Math.sin(tilt) * Math.cos(yaw), z: dist * Math.cos(tilt), tx, ty, tz: 0, roll: yaw + hr + sk.r * 0.004, dist };
  };
  const HEROES = Object.entries(things);
  const heroW = (T, t) => { let w = 0; for (const [a, b] of T.hero) w = Math.max(w, sstep(a - 0.15, a + 0.25, t) * (1 - sstep(b - 0.2, b + 0.25, t))); return w; };
  const godCam = (t) => { const u = t / GODLEN; const x = lerp(1.3, -0.4, eIO(u)), y = lerp(1.6, 1.0, u), dist = lerp(38.5, 34.0, eIO(u)), tilt = lerp(15, 21, u) * DEG;
    return { x, y: y - dist * Math.sin(tilt), z: dist * Math.cos(tilt), tx: x, ty: y, tz: 0, roll: 0, dist }; };
  let camPath = null, camMarker = null;
  if (GOD) {   // the god view: the camera's real flight, drawn as a line, and the frame it sees travelling along it
    const pts = []; for (let t = 0; t <= E.duration; t += 0.05) { const c = camAt(t); pts.push(c.tx, c.ty); }
    const g = ribbon([pts], null, 0.02); const len = g.attributes.aD.array[g.attributes.aD.count - 1];
    camPath = addLine(g, lineMat({ color: "#ffd9a0", width: 3.2, opacity: 0.95, glow: 1.2, head: 0.5, reveal: -1 }), 20);
    camMarker = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(1, 0.5625)), new THREE.LineBasicMaterial({ color: col("#ffd9a0"), transparent: true, opacity: 0.95, toneMapped: false }));
    camMarker.renderOrder = 21; scene.add(camMarker);
    camPath.userData.len = len;
    for (const [, T] of HEROES) T.land = -1;
  }

  const layCam = (ts) => { const dist = 13.4 - 0.12 * ts, tilt = 9 * DEG, x = -9.55 - 0.035 * ts, y = -0.22;
    return { x, y: y - dist * Math.sin(tilt), z: dist * Math.cos(tilt), tx: x, ty: y, tz: 0, roll: -1 * DEG, dist }; };
  // the layers' stop names, placed like a cartographer would: above or below, right or left of the dot, never on the route line
  // and never on another name or dot; the best-known names go first and a name that fits nowhere is left out (its dot stays)
  const stopNames = [];
  if (LAY && LAY !== "map") {
    const c0 = layCam(2.0), FAME = ["Salt Lake City", "Omaha", "Bucyrus", "Oakland", "South Bend", "Ogden", "Rawlins", "Ely", "Fallon", "Frederick",
      "Ogallala", "Grand Island", "Kimball", "Fish Springs", "Medicine Bow", "Fort Bridger", "Clinton", "DeKalb", "Marshalltown", "Chambersburg"];
    const rank = (n) => { const i = FAME.indexOf(n); return i < 0 ? 99 : i; };
    const cand = RT.stops.filter((st) => st.night && st.name !== "Washington" && st.name !== "San Francisco").sort((a, b) => rank(a.name) - rank(b.name));
    const ctx = document.createElement("canvas").getContext("2d"); ctx.font = "500 15px 'IBM Plex Mono'";
    const kept = cand.map((st) => [st.x - 0.03, st.y - 0.03, st.x + 0.03, st.y + 0.03]);
    const hit = (r) => kept.some((k) => r[0] < k[2] && r[2] > k[0] && r[1] < k[3] && r[3] > k[1]);
    const onRoute = (r) => { for (let i = 0; i < RP.length; i += 2) { const x = RP[i], y = RP[i + 1];
      if (x > r[0] - 0.025 && x < r[2] + 0.025 && y > r[1] - 0.025 && y < r[3] + 0.025) return true; } return false; };
    for (const st of cand) {
      const text = st.name.toUpperCase(), sc = (Math.hypot(c0.x - st.x, c0.y - st.y, c0.z) / UD) * 0.92;
      const tw = (ctx.measureText(text).width + text.length * 15 * 0.14) * U * sc, th = 15 * 1.05 * U * sc, g = 0.045;
      let put = null;
      for (const [sx, sy] of [[1, 1], [1, -1], [-1, 1], [-1, -1], [0, 1], [0, -1]]) {   // beside the dot, then centred over or under it
        const cy = st.y + sy * (th / 2 + 0.04), x0 = sx > 0 ? st.x + g : sx < 0 ? st.x - g - tw : st.x - tw / 2, r = [x0, cy - th / 2, x0 + tw, cy + th / 2];
        if (!hit(r) && !onRoute(r)) { put = { r, ax: sx === 0 ? st.x - tw / 2 : st.x, dx: sx > 0 ? g : sx < 0 ? -g : 0, dy: cy - st.y }; break; }
      }
      if (!put) continue;
      kept.push(put.r);
      stopNames.push(placeLabel(text, { x: put.ax, y: st.y }, { size: 15, ls: 0.14, color: PAL.label, dx: put.dx, dy: put.dy, win: [0, 1e9], halo: true }));
    }
    // the daily-log dots, readable at this distance: cream beads on the red line
    for (const D of nights) { D.m.material.uniforms.uSize.value = 24; D.m.material.uniforms.uColor.value = col("#efe2c6"); D.m.renderOrder = 9; }
    console.log(`[layers] ${stopNames.length} of ${cand.length} stop names placed`);
  }
  // ── EVERY FRAME (and every motion-blur sub-frame): the camera, the dims, the shadows, the labels, the panel keys ─────
  d.onSync((ts) => {
    const t = GOD ? (ts / GODLEN) * E.duration : ts + T0;
    const c = GOD ? godCam(ts) : LAY ? layCam(ts) : camAt(t);
    Object.assign(stage.cam, { x: c.x, y: c.y, z: c.z, tx: c.tx, ty: c.ty, tz: c.tz, roll: c.roll, focus: GOD ? null : null });
    if (GOD) { for (const h of HUDS) { h.state.opacity = 0; h.sync(); } black.visible = false; arc.material.uniforms.uReveal.value = arcLen; arc.material.uniforms.uOpacity.value = 0.7;
      const k = clamp(ts / GODLEN), cc = camAt(k * E.duration); camPath.material.uniforms.uReveal.value = k * camPath.userData.len;
      camMarker.position.set(cc.tx, cc.ty, 0.03); camMarker.scale.setScalar(cc.dist * 1.02); }
    // the spotlight follows where the camera looks; strong in close-ups, light while travelling
    const sp = spot.material.uniforms, close = 1 - sstep(1.6, 5.0, c.dist);
    sp.uC.value.set(c.tx, c.ty); sp.uR0.value = 0.30 * c.dist; sp.uR1.value = 0.95 * c.dist; sp.uK.value = PAL.spotK * (GOD ? 0 : lerp(0.18, 0.55, close)) * (1 - sstep(E.interstate - 0.5, E.interstate + 2.0, t) * 0.75);
    for (const [, T] of HEROES) {
      const g = T.p.group, lift = g.position.z - T.z0, st = T.p.state;
      if (GOD) { st.opacity = 1; g.position.z = T.z0; g.rotation.z = T.rot; T.p.sync(); }
      const landed = GOD ? 1 : sstep(T.land - 0.1, T.land + 0.2, t);
      st.dim = GOD ? 0 : (1 - heroW(T, t)) * 0.58 * landed; T.p.sync();
      if (T.p.shadowMesh) { const sh = T.p.shadowMesh; sh.position.z = 0.001 - (T.z0 + lift); sh.position.x = lift * 0.16; sh.position.y = -0.016 - lift * 0.22;
        sh.material.uniforms.opacity.value = SHADOW.opacity * st.opacity * clamp(1 - lift / 0.45) ; }
      if (T.overlay) { T.overlay.state.dim = st.dim; T.overlay.sync(); }
    }
    for (const L of placeLabels) { const on = sstep(L.win[0], L.win[0] + 0.6, t) * (1 - sstep(L.win[1] - 0.5, L.win[1], t));
      const dd = Math.hypot(stage.cam.x - L.p.x, stage.cam.y - L.p.y, stage.cam.z); const s = (dd / UD) * (L.country ? 1.0 : 0.92);
      L.o.group.scale.setScalar(s); L.o.group.position.set(L.p.x + (L.dx >= 0 ? L.dx + (L.w * s) / 2 : L.dx - (L.w * s) / 2), L.p.y + L.dy, ZG.print - 0.0006);
      L.o.state.opacity = GOD ? (L.country ? 0.8 : 0) : on; L.o.sync(); }
    for (const [D, w] of dotWins) { const on = GOD ? 1 : sstep(w[0], w[0] + 0.5, t) * (1 - sstep(w[1] - 0.5, w[1], t)); D.m.material.uniforms.uK.value = on;
      const age = t - w[0]; D.m.material.uniforms.uRing.value = age > 0 && age < 1.4 ? age / 1.4 : 0; }
    const s = convoyS.s; convoy.material.uniforms.uReveal.value = s; convoyGlow.material.uniforms.uReveal.value = s;
    for (const D of nights) { const on = GOD ? 1 : clamp((s - D.night) / 0.05) * (1 - sstep(E.interstate, E.interstate + 1.5, t) * 0.6); D.m.material.uniforms.uK.value = on * 0.9; D.m.material.uniforms.uRing.value = 0; }
    if (GOD) { convoy.material.uniforms.uReveal.value = convoyGlow.material.uniforms.uReveal.value = routeLen; plan.material.uniforms.uReveal.value = routeLen; inter.material.uniforms.uReveal.value = 0; }
    for (const m of marks) { const v = markV(m, t); if (v !== m.v) { m.path.setAttribute("stroke-dashoffset", String(1 - v)); m.v = v; } }
    if (LAY) {   // the world's layers alone: nothing that lands, no titles, no labels but the stops, no spotlight
      for (const h of HUDS) { h.state.opacity = 0; h.sync(); } black.visible = false; sp.uK.value = 0;
      for (const [, T] of HEROES) { T.p.state.opacity = 0; T.p.sync(); if (T.overlay) { T.overlay.state.opacity = 0; T.overlay.sync(); } }
      nobuy.state.opacity = 0; nobuy.sync(); stamp62.state.opacity = 0; stamp62.sync();
      for (const L of placeLabels) { L.o.state.opacity = stopNames.includes(L) ? 0.92 : 0; L.o.sync(); }
      for (const [D] of dotWins) D.m.material.uniforms.uK.value = 0;
      for (const D of nights) { D.m.material.uniforms.uK.value = LAY === "map" ? 0 : 0.95; D.m.material.uniforms.uRing.value = 0; }
      for (const m of [borders, states, riversA, riversB, arc, plan, drive, ...leaders]) m.visible = false;
      convoy.material.uniforms.uReveal.value = convoyGlow.material.uniforms.uReveal.value = LAY === "map" ? -1 : routeLen;
      convoy.material.uniforms.uOpacity.value = 0.98; convoyGlow.material.uniforms.uOpacity.value = 0.16;
      inter.material.uniforms.uReveal.value = interGlow.material.uniforms.uReveal.value = LAY === "interstate" ? interMax : -1;
      inter.material.uniforms.uOpacity.value = 0.95; interGlow.material.uniforms.uOpacity.value = 0.18;
    }
    for (const p of live) { const key = p.keyFn ? p.keyFn(t) : ""; p._curKey = key; p.live = key !== p._capKey; }
  });

  // bind: HyperFrames' time → our time (an excerpt starts at T0; the god view squeezes the whole film into 12 s)
  tl.to({}, { duration: 0.001 }, E.duration);
  const proxy = { seek: (x, s) => tl.seek(GOD ? x : LAY ? E.duration : x + T0, s) };
  await bindToHyperFrames(stage, proxy, d.sync);
  window.__film = { E, things, camAt };
  return d;
}
