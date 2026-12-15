// depth.js — documentary-depth: the flat ocean-explainer layer on top of documentary.js. The same one camera and one map,
// plus a SECTION of the sea that stands up out of the map (the camera tilts into a side view and can dive to the floor),
// flat CUT-OUT figures (you, the ship, the ice, the wreck), and the explainer's type: PILLS (bold caps in a dark box, a
// green check or a red cross), a red HEADLINE with its underline, an OPTIONS card ("what would you do?"), a size RULER,
// an icon GRID that counts, a DEPTH GAUGE, viewfinder CORNERS. Everything still lands on the narrator's measured words.
//
//   const W = await documentary(stage, tl, { theme: "depth" });  const D = depth(W);
//   const S = D.section({ at: W.place("wreck"), width: 9, depth: 7, metres: 3008, sky: [[0, E.rise]] });
//   const you = await D.cutout(FIG.person(), { section: S, x: -0.6, z: 0, w: 0.16, win: [0, E.rise + 1] });
//   D.pill("NOBODY IS COMING", E.no, E.no_out, { icon: "cross", y: 380 });   D.gauge(S, E.dive, E.end_fade);
//   W.camera([[t, x, y, dist, tilt°, yaw°, tz], …])   tilt 90 = the side view; tz < 0 = under the sea (S.z(metres) gives it)
import { FIG } from "./figures.js";

export function depth(W) {
  const { THREE, stage, tl, d, PAL, panelOf, cue, hud, sstep, clamp, lerp, onFrame, imagePanel, depthMaterial, scene } = W;
  const DEG = Math.PI / 180, ACC = PAL.accent, SANS = "'Montserrat'";
  const col = (h) => new THREE.Color(h);
  const fade = (t, [a, b], k = 0.35) => sstep(a - k, a, t) * (1 - sstep(b, b + k, t));
  let camNow = { tilt: 0, tz: 0, dist: 10 };
  onFrame((t, c) => { camNow = c; });

  // ── THE SECTION: a slice of the sea standing up out of the map, facing south (the camera at yaw 0 looks north at it) ──
  // Above the surface: a cold sky (only during `sky` windows). Below: light rays near the top, drifting marine snow, the
  // water darkening with depth, the floor at the bottom. It shows only while the camera tilts towards a side view (> 50°).
  // From below the surface the map is invisible (its back faces are culled): a dive simply leaves the map behind.
  function section({ at, width = 9, depth = 7, metres = 1000, sky = [], floor = true, look = {} } = {}) {
    const L = { skyTop: "#9fb4ba", skyLow: "#e3ecec", w0: "#2f8794", w1: "#0f4450", w2: "#06212a", w3: "#020b0f", floor: "#1d2a2b", floorTop: "#3a4c4c", ...look };
    const skyH = 2.2, H = depth + skyH + 0.6, cz = (skyH - depth - 0.6) / 2;
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uK: { value: 0 }, uSky: { value: 0 }, uUnder: { value: 1 }, uRays: { value: L.rays ?? 1 }, uStars: { value: L.stars ?? 0 }, uDepth: { value: depth }, uFloor: { value: floor ? 1 : 0 }, uX0: { value: at.x },
        cSkyTop: { value: col(L.skyTop) }, cSkyLow: { value: col(L.skyLow) }, cW0: { value: col(L.w0) }, cW1: { value: col(L.w1) }, cW2: { value: col(L.w2) }, cW3: { value: col(L.w3) },
        cFloor: { value: col(L.floor) }, cFloorTop: { value: col(L.floorTop) } },
      vertexShader: "varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }",
      fragmentShader: `uniform float uTime, uK, uSky, uUnder, uRays, uStars, uDepth, uFloor, uX0; uniform vec3 cSkyTop, cSkyLow, cW0, cW1, cW2, cW3, cFloor, cFloorTop; varying vec3 vW;
        float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
        void main(){
          float x = vW.x - uX0, z = vW.z, t = uTime;
          float surf = 0.006 * sin(x * 21.0 + t * 1.7) + 0.004 * sin(x * 47.0 - t * 2.3);
          vec3 c; float a = uK;
          if (z > surf) {                                   // the sky
            float u = clamp(z / 1.8, 0.0, 1.0); c = mix(cSkyLow, cSkyTop, pow(u, 0.8));
            if (uStars > 0.0) { vec2 sg = vec2(x, z) * 60.0; vec2 sc = floor(sg); float sr = h21(sc); c += vec3(0.9, 0.95, 1.0) * uStars * (sr > 0.985 ? (1.0 - smoothstep(0.05, 0.16, length(fract(sg) - 0.5))) * (0.5 + 0.5 * sin(t * 2.0 + sr * 40.0)) : 0.0); }
            a *= uSky;
          } else {                                          // the water
            a *= uUnder; float dz = -z, u = clamp(dz / uDepth, 0.0, 1.0);
            c = u < 0.18 ? mix(cW0, cW1, u / 0.18) : u < 0.55 ? mix(cW1, cW2, (u - 0.18) / 0.37) : mix(cW2, cW3, (u - 0.55) / 0.45);
            float rays = 0.0;                               // light from the surface: slanted, slowly swaying bands
            for (int i = 0; i < 3; i++) { float fi = float(i); rays += pow(max(0.0, sin((x * (1.6 + fi * 0.7) + dz * 0.42 + t * (0.05 + fi * 0.03) + fi * 2.1) * 3.0)), 6.0) * (0.55 - fi * 0.12); }
            c += vec3(0.55, 0.85, 0.9) * rays * 0.16 * uRays * exp(-dz * 0.85);
            c += vec3(0.7, 0.95, 1.0) * exp(-dz * 34.0) * 0.35 * uRays;                         // the bright skin under the surface
            vec2 g = vec2(x, dz + t * 0.018) * 38.0; vec2 cell = floor(g); vec2 f = fract(g) - 0.5;   // marine snow
            float r = h21(cell), sn = r > 0.86 ? (1.0 - smoothstep(0.03, 0.09 + 0.05 * fract(r * 7.0), length(f - (vec2(h21(cell + 3.1), h21(cell + 7.7)) - 0.5) * 0.7))) : 0.0;
            c += vec3(0.75, 0.88, 0.88) * sn * (0.10 + 0.22 * u);
            c *= 0.94 + 0.06 * vn(vec2(x * 3.0, dz * 3.0) + t * 0.05);
            if (uFloor > 0.5) {                             // the sea floor: soft mounds of sediment
              float fl = -uDepth + 0.10 * vn(vec2(x * 1.3, 0.0)) + 0.05 * vn(vec2(x * 4.0, 2.0)) + 0.02 * vn(vec2(x * 13.0, 5.0));
              float k = smoothstep(fl + 0.004, fl - 0.004, z);
              vec3 fc = mix(cFloorTop, cFloor, clamp((fl - z) / 0.5, 0.0, 1.0)) * (0.85 + 0.3 * vn(vec2(x * 30.0, z * 30.0)));
              c = mix(c, fc, k);
            }
          }
          float edge = 1.0 - smoothstep(0.0, 0.006, abs(z - surf));   // the surface line
          if (uSky > 0.01) c = mix(c, vec3(0.92, 0.98, 1.0), edge * 0.8);
          if (a < 0.003) discard;
          gl_FragColor = vec4(c, a);
          #include <colorspace_fragment>
        }`, transparent: true, depthWrite: true, toneMapped: false });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(width, H), mat);
    m.rotation.x = Math.PI / 2; m.position.set(at.x, at.y, cz); m.renderOrder = -4; m.userData.depthMat = depthMaterial(null); m.frustumCulled = false; scene.add(m);
    const S = { m, at, width, depth, metres, y: at.y,
      z: (mm) => -(mm / metres) * depth,                                 // the height of a depth in metres
      pos: (x = 0, z = 0, dy = 0) => ({ x: at.x + x, y: at.y - 0.004 - dy, z }),   // a point on the section (dy: nearer the camera)
      metresAt: (z) => Math.max(0, -z) / depth * metres };
    onFrame((t) => {
      mat.uniforms.uTime.value = t;
      mat.uniforms.uK.value = sstep(48, 78, camNow.tilt);
      mat.uniforms.uUnder.value = 1 - sstep(0.0, 0.2, camNow.z);   // above the surface the map is the sea: the water under it hides
      let s = 0; for (const w of sky) s = Math.max(s, fade(t, w, 0.8)); mat.uniforms.uSky.value = s;
      m.visible = mat.uniforms.uK.value > 0.003;
    });
    return S;
  }

  // ── CUT-OUTS: a flat figure (figures.js) as a panel. In a section: standing in it (x along it, z up, dy nearer the
  // camera for parallax). On the map: lying on it at `at`. Visible during `win` (fades); `bob` floats it on the water. ──
  const raster = async (fig, px = 2000) => {
    const img = new Image(); img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(fig.svg); await img.decode();
    const k = px / Math.max(fig.w, fig.h), c = document.createElement("canvas"); c.width = Math.round(fig.w * k); c.height = Math.round(fig.h * k);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); return c; };
  async function cutout(fig, { section: S = null, x = 0, z = 0, dy = 0, at = null, w = 0.3, rot = 0, win = [0, 1e9], bob = 0, order = 11, px = 2000, anchor = "bottom", add = false } = {}) {
    const img = await raster(fig, px), wpx = w * 1000, hpx = wpx * fig.h / fig.w;
    const p = imagePanel(stage, { img, w: wpx, h: hpx });
    const outer = new THREE.Group(), inner = new THREE.Group(); outer.add(inner); inner.add(p.group); scene.add(outer);
    const lift = anchor === "bottom" ? hpx / 2000 : anchor === "waterline" ? hpx / 1000 * ((fig.waterline ?? 0.5) - 0.5) : 0;
    p.group.position.y = lift;                                           // the figure's anchor sits on its point (feet, keel, waterline)
    if (S) { const q = S.pos(x, z, dy); outer.position.set(q.x, q.y, q.z); outer.rotation.x = Math.PI / 2; }
    else { outer.position.set(at.x, at.y, W.ZG.print + 0.002); }
    inner.rotation.z = rot * DEG; p.mesh.renderOrder = order; p.state.opacity = 0; p.sync();
    if (add) { p.mat.blending = THREE.AdditiveBlending; p.mesh.userData.depthMat = null; }   // light: adds, and never counts as a surface for the focus
    const C = { p, outer, inner, w, h: hpx / 1000, base: { x: 0, y: 0 }, win, op: 1 };
    onFrame((t) => { const o = fade(t, win) * C.op; p.state.opacity = o; p.sync();
      if (bob) { inner.position.y = C.base.y + Math.sin(t * 1.25 + x * 3) * bob; inner.rotation.z = rot * DEG + Math.sin(t * 0.9 + x) * bob * 0.9 + (C.tiltAdd || 0); } });
    return C;
  }

  // ── CLIPS: real footage as a print. tools/clips.py cuts each clip into frame sheets; here the right frame is copied into
  // the print's canvas on every frame of the film, so it plays exactly on the film's clock (no video decoding in the
  // render). It lands, dims and is the hero like a photograph (W.print). start: when frame 0 shows (default: as it lands);
  // rate: 0.5 = half speed; loop: false holds the last frame. Push the camera in until it fills the frame for a full-screen
  // moment: a clip of width w fills it at distance ≈ w.
  async function clip(id, name, { at, w = 1.0, rot = 0, land, hero = null, layer = 0, start = null, rate = 1, loop = true, tint = null } = {}) {
    const M = await (await fetch(`assets/clip_${name}.json`)).json();
    const sheets = await Promise.all(M.atlases.map((f) => W.loadImg(`assets/${f}`)));
    const cv = document.createElement("canvas"); cv.width = M.fw; cv.height = M.fh; const g = cv.getContext("2d");
    const draw = (k) => { const a = Math.floor(k / M.per), i = k % M.per;
      g.drawImage(sheets[a], (i % M.cols) * M.fw, Math.floor(i / M.cols) * M.fh, M.fw, M.fh, 0, 0, M.fw, M.fh);
      if (tint) { g.globalCompositeOperation = "color"; g.fillStyle = tint; g.fillRect(0, 0, M.fw, M.fh); g.globalCompositeOperation = "source-over"; } };
    draw(0);
    const wp = w * 1000, hp = wp * M.fh / M.fw;
    const p = imagePanel(stage, { img: cv, w: wp, h: hp, shadow: W.SHADOW });
    p.group.position.set(at.x, at.y, W.ZG.print + layer * 0.0009); p.group.rotation.z = rot * DEG; p.mesh.renderOrder = 10 + layer; if (p.shadowMesh) p.shadowMesh.renderOrder = 9;
    const T = (W.things[id] = { id, p, z0: p.group.position.z, land, hero: hero || [[land - 0.3, land + 3]], w, h: hp / 1000, x: at.x, y: at.y, rot: rot * DEG, clip: true });
    const t0 = start ?? land - 0.4; let last = -1;
    onFrame((t) => { let k = Math.floor(Math.max(0, t - t0) * M.fps * rate); k = loop ? k % M.n : Math.min(M.n - 1, k);
      if (k !== last) { last = k; draw(k); p.tex.needsUpdate = true; } });
    return T;
  }

  // ── HUD TYPE (pinned to the lens, sharp; x, y in px from the frame centre, y down) ─────────────────────────────────
  const BOX = `background:rgba(6,20,25,.86);border:1.5px solid rgba(160,200,205,.25);border-radius:10px`;
  const measure = (text, size, weight = 800, ls = 0.06) => { const g = document.createElement("canvas").getContext("2d"); g.font = `${weight} ${size}px ${SANS}`;
    return Math.ceil(g.measureText(text).width + text.length * size * ls); };
  const popIn = (p, t0, t1, { from = 0.92, out = true } = {}) => { const k = { s: from };
    tl.set(p.state, { opacity: 0 }, 0); tl.to(p.state, { opacity: 1, duration: 0.22, ease: "power2.out" }, t0);
    tl.fromTo(k, { s: from }, { s: 1, duration: 0.45, ease: "back.out(2.2)", immediateRender: false }, t0);
    if (out && t1 != null) tl.to(p.state, { opacity: 0, duration: 0.3, ease: "power2.in" }, t1);
    d.onSync(() => p.group.scale.setScalar(p.base * k.s)); return p; };
  // a pill: bold caps in a dark box, with a green check, a red cross or nothing. tone "red": red words (the warning)
  function pill(text, t0, t1, { x = 0, y = 380, icon = null, tone = "light", size = 34, sub = null } = {}) {
    const ic = icon ? FIG.icon(icon, { size: size * 1.15 }) : "", tw = measure(text, size), sw = sub ? measure(sub, size * 0.5, 600, 0.12) : 0;
    const w = Math.max(tw, sw) + (icon ? size * 1.6 : 0) + 64, h = Math.round(size * (sub ? 2.5 : 1.9));
    const html = `<div style="width:100%;height:100%;${BOX};display:flex;align-items:center;justify-content:center;gap:${size * 0.45}px;white-space:nowrap">
      <div style="display:flex;flex-direction:column;align-items:center"><span style="font:800 ${size}px ${SANS};letter-spacing:.06em;color:${tone === "red" ? ACC : PAL.hud}">${text}</span>
      ${sub ? `<span style="font:600 ${size * 0.5}px ${SANS};letter-spacing:.12em;color:${PAL.hudMute};margin-top:4px">${sub}</span>` : ""}</div>${ic}</div>`;
    const p = hud(html, w, h, x, y, 64); cue(t0, "pop", text); if (icon === "check") cue(t0 + 0.18, "check", text); if (icon === "cross") cue(t0 + 0.18, "strike", text);
    return popIn(p, t0, t1);
  }
  // a headline: red caps with a red underline that draws under it (the line the viewer must not miss)
  function headline(text, t0, t1, { x = 0, y = -390, size = 46, color = ACC } = {}) {
    const tw = measure(text, size, 900, 0.04), w = tw + 60, h = Math.round(size * 2.0), st = { u: 0 };
    const html = `<div style="position:relative;width:100%;height:100%;display:flex;align-items:center;justify-content:center;white-space:nowrap">
      <span style="font:900 ${size}px ${SANS};letter-spacing:.04em;color:${color}">${text}</span>
      <div class="u" style="position:absolute;left:30px;bottom:${size * 0.18}px;height:${Math.max(3, size * 0.09)}px;width:0;background:${color}"></div></div>`;
    const p = hud(html, w, h, x, y, 64, { live: true, key: () => st.u.toFixed(2) }); const u = p.el.querySelector(".u");
    tl.fromTo(st, { u: 0 }, { u: 1, duration: 0.5, ease: "power2.out", immediateRender: false }, t0 + 0.15);
    d.onSync(() => { u.style.width = `${st.u * tw}px`; }); cue(t0, "pop", text); cue(t0 + 0.15, "pen", `underline ${text}`, { dur: 0.5 });
    return popIn(p, t0, t1);
  }
  // the options card: a title and numbered choices; steps [{ t, sel: i } | { t, strike: i } | { t, check: i }] in time order
  function options(title, items, t0, t1, steps = [], { x = 0, y = -20, size = 40 } = {}) {
    const w = Math.max(measure(title, size * 0.8), ...items.map((s, i) => measure(`${i + 1}. ${s}`, size))) + 200, rowH = size * 1.9, h = Math.round(rowH * items.length + size * 2.6);
    const st = { sel: -1, strike: [], check: [] }, S = steps.slice().sort((a, b) => a.t - b.t);
    const stateAt = (t) => { const s = { sel: -1, strike: [], check: [] }; for (const k of S) { if (k.t > t) break; if (k.sel != null) s.sel = k.sel; if (k.strike != null) s.strike.push(k.strike); if (k.check != null) s.check.push(k.check); } return s; };
    const html = `<div style="width:100%;height:100%;${BOX};padding:${size * 0.6}px ${size * 0.9}px">
      <div style="font:800 ${size * 0.8}px ${SANS};letter-spacing:.12em;color:${PAL.hud};text-align:center;margin-bottom:${size * 0.5}px">${title}</div>
      ${items.map((s, i) => `<div class="o" style="position:relative;height:${rowH}px;display:flex;align-items:center;gap:18px;padding:0 18px;border-radius:8px;border:3px solid transparent">
        <span class="t" style="position:relative;font:800 ${size}px ${SANS};letter-spacing:.05em;color:${PAL.hud}">${i + 1}. ${s}<span class="k" style="position:absolute;left:-6px;right:-6px;top:52%;height:5px;background:${ACC};transform:scaleX(0);transform-origin:left"></span></span>
        <span class="ic" style="margin-left:auto;opacity:0">${FIG.icon("check", { size: size * 1.1 })}</span></div>`).join("")}</div>`;
    const p = hud(html, w, h, x, y, 64, { live: true, key: (t) => JSON.stringify(stateAt(t)) });
    const rows = [...p.el.querySelectorAll(".o")];
    d.onSync((ts) => { const s = stateAt(ts + W.T0);
      rows.forEach((r, i) => { const struck = s.strike.includes(i), ok = s.check.includes(i);
        r.style.borderColor = s.sel === i ? ACC : "transparent"; r.style.background = s.sel === i ? "rgba(232,71,59,.12)" : "transparent";
        r.querySelector(".k").style.transform = `scaleX(${struck ? 1 : 0})`; r.querySelector(".t").style.opacity = struck ? 0.45 : 1;
        r.querySelector(".ic").style.opacity = ok ? 1 : 0; }); });
    for (const k of S) cue(k.t, k.sel != null ? "pop" : k.strike != null ? "strike" : "check", `option ${(k.sel ?? k.strike ?? k.check) + 1}`);
    cue(t0, "pop", title); return popIn(p, t0, t1);
  }
  // an icon grid that counts up (28 MEN): icons appear one by one; at `allGood` they all turn green with a check pill
  // keep: { n, t } — at t the first n stay lit (green) and the rest fade: "316 of 1,195". labelAt: { t, text } swaps the label
  function grid(n, t0, t1, { cols = 14, x = 0, y = 300, size = 40, label = null, allGood = null, icon = "person", keep = null, gap = 10, lsize = null, labelAt = null } = {}) {
    const rows = Math.ceil(n / cols), gw = size * 0.78, ls = lsize || size * 0.62, w = cols * gw + 80, h = rows * (size + gap) + (label ? ls * 2.4 : 0) + 50, st = { k: 0, g: 0, q: 0 };
    const html = `<div style="width:100%;height:100%;${BOX};padding:22px 40px;display:flex;flex-direction:column;align-items:center">
      <div style="display:grid;grid-template-columns:repeat(${cols},${gw}px);row-gap:${gap}px;justify-items:center">${Array.from({ length: n }, (_, i) => `<span class="i" style="opacity:.0;display:block;height:${size}px;line-height:0">${FIG.icon(icon, { size })}</span>`).join("")}</div>
      ${label ? `<div class="lb" style="font:800 ${ls}px ${SANS};letter-spacing:.12em;color:${PAL.hud};margin-top:12px">${label}</div>` : ""}</div>`;
    const p = hud(html, w, h, x, y, 64, { live: true, key: (t) => `${Math.floor(st.k)}|${st.g.toFixed(2)}|${st.q.toFixed(2)}|${labelAt && t >= labelAt.t ? 1 : 0}` }); const ic = [...p.el.querySelectorAll(".i")];
    const lb = p.el.querySelector(".lb");
    if (keep) { tl.fromTo(st, { q: 0 }, { q: 1, duration: 0.8, ease: "power2.inOut", immediateRender: false }, keep.t); cue(keep.t, "check", `${keep.n} of ${n}`); }
    const dur = Math.min(1.4, n * 0.05), step = Math.max(2, Math.ceil(n / 14));
    tl.fromTo(st, { k: 0 }, { k: n, duration: dur, ease: "none", immediateRender: false }, t0 + 0.2);
    for (let i = 0; i < n; i += step) cue(t0 + 0.2 + (i / n) * dur, "tick", `${label || "icons"} ${i + 1}`, { soft: true });
    if (allGood != null) { tl.fromTo(st, { g: 0 }, { g: 1, duration: 0.5, ease: "power2.out", immediateRender: false }, allGood); cue(allGood, "check", "all of them"); }
    d.onSync((ts) => { if (lb && labelAt) lb.textContent = ts + W.T0 >= labelAt.t ? labelAt.text : label;
      ic.forEach((el, i) => { const kept = keep && i < keep.n, lit = i < st.k;
        el.style.opacity = !lit ? 0 : keep ? (kept ? 1 : 1 - 0.8 * st.q) : 1;
        el.firstElementChild.querySelectorAll("*").forEach((s) => s.setAttribute("fill", st.g > 0.5 || (kept && st.q > 0.5) ? "#3fbf6a" : PAL.hud)); }); });
    return popIn(p, t0, t1);
  }
  // the depth gauge: the camera's depth in metres, at the right edge, while it is under the sea (and t0 ≤ t ≤ t1)
  // `above`: how high over the floor the camera looks when it arrives (the gauge reads the full depth there)
  function gauge(S, t0, t1, { x = 700, y = 0, above = 0 } = {}) {
    const st = { m: 0 }, w = 440, h = 520, mOf = (tz) => Math.min(S.metres, S.metresAt(tz) * S.depth / Math.max(0.1, S.depth - above));
    let ticks = ""; for (let i = 0; i <= 20; i++) ticks += `<div style="position:absolute;right:0;top:${i * 25}px;width:${i % 5 ? 14 : 30}px;height:2px;background:rgba(220,240,242,${i % 5 ? 0.35 : 0.7})"></div>`;
    const html = `<div style="position:relative;width:100%;height:100%">
      <div class="tk" style="position:absolute;right:0;top:0;width:40px;height:100%;overflow:hidden"><div class="tr" style="position:absolute;right:0;top:0;width:40px;height:1000px">${ticks}${ticks.replace(/top:(\d+)px/g, (_, v) => `top:${+v + 500}px`)}</div></div>
      <div style="position:absolute;right:60px;top:50%;transform:translateY(-50%);text-align:right;white-space:nowrap">
        <div style="font:600 18px ${SANS};letter-spacing:.3em;color:${PAL.hudMute}">DEPTH</div>
        <div class="v" style="font:800 64px ${SANS};color:${PAL.hud};line-height:1.05">0 M</div></div>
      <div style="position:absolute;right:0;top:50%;width:52px;height:3px;background:${ACC};box-shadow:0 0 10px ${ACC}"></div></div>`;
    const p = hud(html, w, h, x, y, 63, { live: true, key: () => String(Math.round(st.m)) }); const v = p.el.querySelector(".v"), tr = p.el.querySelector(".tr");
    p.state.opacity = 0;
    p.keyFn = (t) => String(Math.round(mOf(W.camAt(t).tz)));
    onFrame((t, c) => { p.state.opacity = fade(t, [t0, t1], 0.5) * sstep(0.0, 0.06, -c.z); });
    d.onSync((ts) => { st.m = mOf(W.camAt(ts + W.T0).tz); v.textContent = `${Math.round(st.m).toLocaleString("en-US")} M`; tr.style.top = `${-((st.m * 0.5) % 500)}px`; });
    return p;
  }
  // a size ruler in the section: from x0 to x1 at height z, its label under it, drawn out from the middle
  function ruler(S, x0, x1, z, text, t0, t1, { dy = 0.02, size = 30 } = {}) {
    const wpx = Math.round((x1 - x0) * 1000), hpx = Math.round(size * 2.6), st = { u: 0 };
    const html = `<div style="position:relative;width:100%;height:100%">
      <div class="ln" style="position:absolute;left:50%;top:6px;height:3px;width:0;background:${PAL.hud};transform:translateX(-50%)"></div>
      <div class="e0" style="position:absolute;left:0;top:0;width:3px;height:15px;background:${PAL.hud};opacity:0"></div>
      <div class="e1" style="position:absolute;right:0;top:0;width:3px;height:15px;background:${PAL.hud};opacity:0"></div>
      <div class="tx" style="position:absolute;left:0;right:0;top:${size * 0.75}px;text-align:center;font:800 ${size}px ${SANS};letter-spacing:.08em;color:${PAL.hud};opacity:0">${text}</div></div>`;
    const p = panelOf(html, wpx, hpx, { live: true, key: () => st.u.toFixed(2) });
    const q = S.pos((x0 + x1) / 2, z, dy); p.group.position.set(q.x, q.y, q.z - hpx / 2000); p.group.rotation.x = Math.PI / 2; p.mesh.renderOrder = 14;
    const [ln, e0, e1, tx] = ["ln", "e0", "e1", "tx"].map((c) => p.el.querySelector("." + c));
    tl.fromTo(st, { u: 0 }, { u: 1, duration: 0.6, ease: "power2.out", immediateRender: false }, t0);
    d.onSync(() => { ln.style.width = `${st.u * 100}%`; e0.style.opacity = e1.style.opacity = st.u > 0.95 ? 1 : 0; tx.style.opacity = clamp((st.u - 0.5) * 2); });
    onFrame((t) => { p.state.opacity = fade(t, [t0, t1]); p.sync(); }); cue(t0, "pen", `ruler ${text}`, { dur: 0.6 });
    return p;
  }
  // a label that stands in the section (over a figure): bold caps, no box
  function tag(S, x, z, text, t0, t1, { dy = 0.02, size = 30, color = PAL.hud } = {}) {
    const w = measure(text, size) + 20, h = Math.round(size * 1.6);
    const p = panelOf(`<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;font:800 ${size}px ${SANS};letter-spacing:.07em;color:${color};white-space:nowrap;${BOX}">${text}</div>`, w + size, h);
    const q = S.pos(x, z, dy); p.group.position.set(q.x, q.y, q.z); p.group.rotation.x = Math.PI / 2; p.mesh.renderOrder = 15;
    onFrame((t) => { p.state.opacity = fade(t, [t0, t1]); p.sync(); }); cue(t0, "pop", text); return p;
  }
  // red tracking brackets around a place on the map (the explainer's "we found it"), the same size on screen
  function brackets(at, t0, t1, { size = 150, text = null } = {}) {
    const html = `<div style="position:relative;width:100%;height:100%">
      ${[["left:0;top:0", "border-left", "border-top"], ["right:0;top:0", "border-right", "border-top"], ["left:0;bottom:0", "border-left", "border-bottom"], ["right:0;bottom:0", "border-right", "border-bottom"]]
        .map(([pos, a, b]) => `<div style="position:absolute;${pos};width:34px;height:34px;${a}:4px solid ${ACC};${b}:4px solid ${ACC}"></div>`).join("")}
      ${text ? `<div style="position:absolute;left:0;right:0;bottom:-46px;text-align:center;font:800 22px ${SANS};letter-spacing:.2em;color:${ACC}">${text}</div>` : ""}</div>`;
    const p = panelOf(html, size, size); p.mesh.renderOrder = 16; p.group.position.set(at.x, at.y, W.ZG.print + 0.004); const k = { s: 1.6 };
    tl.fromTo(k, { s: 1.6 }, { s: 1, duration: 0.35, ease: "power3.out", immediateRender: false }, t0); cue(t0, "sonar", "tracking");
    onFrame((t, c) => { const dd = Math.hypot(c.x - at.x, c.y - at.y, c.z - W.ZG.print) / stage.unitDistance(); p.group.scale.setScalar(dd * k.s); p.state.opacity = fade(t, [t0, t1], 0.2); p.sync(); });
    return p;
  }
  // sonar pings on the map: rings that spread from a place every `every` seconds between t0 and t1
  function sonar(at, t0, t1, { every = 0.9, size = 60 } = {}) {
    for (let t = t0; t < t1; t += every) { W.dot(at, { size, win: [t, t + 1.4] }); cue(t, "sonar", "ping"); }
  }
  // viewfinder corners on the frame, the whole film (the explainer's camera)
  function corners({ t0 = 0.4, color = "rgba(225,240,242,.30)" } = {}) {
    const html = `<div style="position:relative;width:100%;height:100%">${[["left:0;top:0", "left", "top"], ["right:0;top:0", "right", "top"], ["left:0;bottom:0", "left", "bottom"], ["right:0;bottom:0", "right", "bottom"]]
      .map(([pos, a, b]) => `<div style="position:absolute;${pos};width:46px;height:46px;border-${a}:2px solid ${color};border-${b}:2px solid ${color}"></div>`).join("")}</div>`;
    const p = hud(html, 1800, 960, 0, 0, 59); tl.to(p.state, { opacity: 1, duration: 1.0 }, t0); return p;
  }

  return { section, cutout, raster, clip, pill, headline, options, grid, gauge, ruler, tag, brackets, sonar, corners, FIG, fade };
}
