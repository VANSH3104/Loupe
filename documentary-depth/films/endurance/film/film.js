// film.js — ENDURANCE (documentary-depth): the archive map of the Weddell Sea and the sea's own cross-section, one camera.
// It opens in the water where the ship sank (a side view: you on the ice, the ship going down), rises out onto the map for the
// story (Hurley's photographs, Shackleton's own pages with the red ink), and ends by diving back down the same water to the
// wreck, 3,008 metres below. Every moment is an event from beats.json, tied to the narrator's measured words.
import { documentary } from "./assets/vendor/documentary.js";
import { depth } from "./assets/vendor/depth.js";
import { FIG } from "./assets/vendor/figures.js";

// a smooth line through waypoints (Catmull-Rom), for routes that read as journeys, not as polygons
const smooth = (pts, n = 14) => { const out = [];
  for (let i = 0; i < pts.length - 1; i++) { const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    for (let k = 0; k < n; k++) { const t = k / n, t2 = t * t, t3 = t2 * t, f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([f(p0.x, p1.x, p2.x, p3.x), f(p0.y, p1.y, p2.y, p3.y)]); } }
  const l = pts[pts.length - 1]; out.push([l.x, l.y]); return out; };

export async function film(stage, tl, OPT = {}) {
  const W = await documentary(stage, tl, { theme: "depth", ...OPT });
  const D = depth(W), { E, PAL } = W, P = (n) => W.place(n), DEG = Math.PI / 180;
  const SINK = P("sink"), SG = P("grytviken"), BES = P("beset"), ELE = P("elephant"), HK = P("haakon"), STR = P("stromness"), LAU = P("launch");
  D.corners();

  // ── THE HOOK: the sea's cross-section where she sank, November 21, 1915 ──────────────────────────────────────────────
  const S = D.section({ at: SINK, width: 9, depth: 5.5, metres: 3008, sky: [[0, E.rise[0] + 1.6]] });
  const HOOK = [0, E.rise[0] + 1.3], YOUZ = 0.75 * 0.2 * 0.3 * 0.85;   // the top of the near floe: its freeboard
  for (const [x, w, seed] of [[-2.3, 1.5, 2], [-1.15, 0.62, 5], [1.3, 1.1, 8], [2.5, 1.7, 11], [3.6, 0.9, 13]])
    await D.cutout(FIG.floe({ seed }), { section: S, x, z: 0, w, win: HOOK, anchor: "waterline", bob: 0.003, order: 10 });
  const ship = await D.cutout({ ...FIG.ship(), waterline: 0.74 }, { section: S, x: 0.2, z: 0, w: 1.15, win: HOOK, anchor: "waterline", order: 11 });
  // "She went down bows first, her stern raised in the air. She then gave one quick dive" (South, ch. V)
  tl.to(ship.inner.rotation, { z: -34 * DEG, duration: 2.4, ease: "power2.inOut" }, E.sink[0] - 0.7);
  tl.to(ship.inner.position, { y: -1.1, duration: 2.2, ease: "power2.in" }, E.sink[0] + 1.1);
  W.cue(E.sink[0] - 0.6, "creak", "the hull gives way"); W.cue(E.sink[0] + 1.2, "dive", "the ship goes under", { soft: true });
  await D.cutout(FIG.floe({ seed: 21 }), { section: S, x: -0.78, z: 0, dy: 0.3, w: 0.75, win: HOOK, anchor: "waterline", order: 13 });
  await D.cutout(FIG.person(), { section: S, x: -0.8, z: YOUZ, dy: 0.31, w: 0.042, win: [E.you - 0.5, HOOK[1]], order: 14 });
  D.tag(S, -0.8, YOUZ + 0.13, "YOU", E.you, E.ship - 0.2, { dy: 0.32, size: 22 });
  D.headline("YOUR ONLY WAY HOME", E.ship, E.nobody - 0.2, { y: -400 });
  D.pill("LAST CONTACT: DECEMBER 1914", E.lastcontact, E.y1914 - 0.25, { y: 400, tone: "red", icon: "cross" });
  W.dot(SINK, { win: [E.rise[0] + 1.4, E.y1914 + 1.2], size: 18 });

  // ── 1914: South Georgia, Shackleton, 28 men, the route south into the ice ────────────────────────────────────────────
  W.label("WEDDELL SEA", P("weddell"), { win: [E.rise[0] + 1.6, E.y1914 + 2.5], size: 30, country: true });
  W.label("ANTARCTICA", P("antarctica"), { win: [E.men - 1, E.crush_land], size: 28, country: true, color: "#4d6d73" });
  W.year("1914", E.y1914, E.y1914_out);
  W.label("SOUTH GEORGIA", P("sgeorgia"), { dx: 0.25, win: [E.y1914 + 0.5, E.men + 1.5] });
  W.dot(SG, { win: [E.shack_land - 0.4, E.route[0] + 2] });
  const PH = W.off(SG, -0.95, -0.72);
  const shack = await W.print("shack", "shackleton.jpg", { at: PH, w: 0.6, rot: -2.4, land: E.shack_land, hero: [[E.shack_land - 0.3, E.beset_land - 0.3]] });
  W.nameTag(shack, "ERNEST SHACKLETON", E.name_tag, { size: 22, at: [0, -shack.h / 2 + 0.07] });
  W.leader({ x: PH.x + 0.3, y: PH.y + shack.h / 2 - 0.05 }, SG, E.shack_land + 0.25);
  D.grid(28, E.men, E.men_out, { cols: 14, y: 350, size: 46, label: "28 MEN" });
  const RIN = smooth([SG, P("r1"), P("r2"), P("r3"), P("r4"), P("r5"), P("r6"), BES]);
  W.line(RIN, { width: 3.6 }).draw(E.route[0], E.route[1], "power1.inOut");
  W.dot(BES, { win: [E.route[1] - 0.3, E.drift[0] + 1] });

  // ── 1915: beset, the drift, crushed, "She's going, boys!" ───────────────────────────────────────────────────────────
  const BP = W.off(BES, -0.95, 0.85);
  const beset = await W.print("beset", "beset.jpg", { at: BP, w: 0.95, rot: 1.8, land: E.beset_land, hero: [[E.beset_land - 0.3, E.crush_land - 0.3]] });
  W.nameTag(beset, "THE ENDURANCE", E.ship_tag, { size: 22, at: [0, -beset.h / 2 + 0.07] });
  D.pill("10 MONTHS IN THE ICE", E.months, E.months_out + 0.6, { y: 400, sub: "JANUARY TO NOVEMBER 1915" });
  W.line(smooth([BES, P("d1"), P("d2"), P("d3"), P("d4"), P("d5"), SINK]), { width: 2.6, dash: 0.09, halo: false, opacity: 0.9 }).draw(E.months, E.crush_land, "power1.inOut");
  const CP = W.off(SINK, 1.0, -0.4);
  await W.print("crushed", "crushed.jpg", { at: CP, w: 0.68, rot: -1.6, land: E.crush_land, hero: [[E.crush_land - 0.3, E.doc_land - 0.3]] });
  W.dot(SINK, { win: [E.crush_land - 0.3, E.boats[0]] });
  W.year("1915", E.y1915, E.y1915_out);
  const DC = W.off(SINK, -1.3, 0.55), INK = PAL.ink;
  const south1 = W.page(920, 640, `
    <div style="display:flex;justify-content:space-between;font:400 19px 'Old Standard TT';letter-spacing:.1em;opacity:.78"><span>SOUTH</span><span>CHAPTER V · OCEAN CAMP</span></div>
    <div style="height:1px;background:${INK};opacity:.4;margin:12px 0 26px"></div>
    <div style="font:italic 400 30px 'EB Garamond';line-height:1.45">“<i>November</i> 21, 1915.—This evening, as we were lying in our tents we heard the Boss call out,</div>
    <div style="font:400 44px 'EB Garamond';line-height:1.5;margin:10px 0 8px;white-space:nowrap"><span id="going">‘She’s going, boys!’</span></div>
    <div style="font:400 30px 'EB Garamond';line-height:1.45;opacity:.9">We were out in a second and up on the look-out station…</div>
    <div style="margin-top:18px">${W.greys(3, 1, 16, 11, 7)}</div>`, { padding: "50px 66px" });
  const doc1 = W.doc("south1", south1, { at: DC, wCss: 920, hCss: 640, rot: 1.3, land: E.doc_land, hero: [[E.doc_land - 0.3, E.opts + 0.5]], layer: 1 });
  W.mark(doc1, "#going", "circle", E.circle[0], E.circle[1], { seed: 4, pad: 12 });
  const K1 = W.locate(doc1, "#going");

  // ── 1916: the options, the boats, Elephant Island, 497 days ─────────────────────────────────────────────────────────
  D.options("YOUR OPTIONS", ["WAIT FOR A SHIP", "WALK ACROSS THE ICE", "ROW FOR LAND"], E.opts, E.opts_out,
    [{ t: E.o1, sel: 0 }, { t: E.o1x, strike: 0 }, { t: E.o2, sel: 1 }, { t: E.o2x, strike: 1 }, { t: E.o3, sel: 2 }, { t: E.o3ok, check: 2 }], { x: -470, y: -30, size: 38 });
  W.line(smooth([SINK, P("f1"), P("f2"), P("f3"), P("f4"), LAU]), { width: 2.4, dash: 0.09, halo: false, opacity: 0.85, color: "#bfe3e8" }).draw(E.floes[0], E.floes[1] + 0.6);
  W.line(smooth([LAU, P("b1"), ELE], 10), { width: 3.6 }).draw(E.boats[0], E.boats[1] - 0.4);
  W.label("ELEPHANT ISLAND", ELE, { dx: -0.12, dy: 0.12, win: [E.eleph_land - 0.6, E.caird_route[0] + 1.5] });
  W.dot(ELE, { win: [E.eleph_land - 0.4, E.found - 1] });
  const EP = W.off(ELE, 1.0, 0.36);
  await W.print("eleph", "elephant.jpg", { at: EP, w: 0.95, rot: 1.6, land: E.eleph_land, hero: [[E.eleph_land - 0.3, E.caird_land - 0.3]] });
  W.bigNumber("497", "DAYS", E.days, E.days_out, { x: -470, y: -40 });

  // ── the James Caird: five men, a 6.9 m boat, 1,300 km; the walk over South Georgia ───────────────────────────────────
  const CA = W.off(ELE, 0.6, -0.76);
  await W.print("caird", "caird.jpg", { at: CA, w: 0.95, rot: -1.5, land: E.caird_land, hero: [[E.caird_land - 0.3, E.caird_route[0] + 0.6]] });
  const boatImg = (await D.raster(FIG.lifeboat(), 800)).toDataURL(), busImg = (await D.raster(FIG.bus(), 1200)).toDataURL();
  const cmp = W.hud(`<div style="width:100%;height:100%;background:rgba(6,20,25,.86);border:1.5px solid rgba(160,200,205,.25);border-radius:10px;position:relative">
      <img src="${boatImg}" style="position:absolute;left:70px;bottom:92px;width:276px">
      <img src="${busImg}" style="position:absolute;right:70px;bottom:92px;width:480px">
      <div style="position:absolute;left:70px;width:276px;bottom:70px;height:3px;background:${PAL.hud}"></div>
      <div style="position:absolute;right:70px;width:480px;bottom:70px;height:3px;background:${PAL.hudMute}"></div>
      <div style="position:absolute;left:70px;width:276px;bottom:22px;text-align:center;font:800 30px 'Montserrat';letter-spacing:.06em;color:${PAL.hud}">6.9 M</div>
      <div style="position:absolute;right:70px;width:480px;bottom:22px;text-align:center;font:800 30px 'Montserrat';letter-spacing:.06em;color:${PAL.hudMute}">A CITY BUS · 12 M</div></div>`, 1000, 330, 0, 370, 64);
  { const k = { s: 0.93 }; tl.to(cmp.state, { opacity: 1, duration: 0.25 }, E.cmp); tl.fromTo(k, { s: 0.93 }, { s: 1, duration: 0.45, ease: "back.out(2)", immediateRender: false }, E.cmp);
    tl.to(cmp.state, { opacity: 0, duration: 0.3 }, E.cmp_out); W.d.onSync(() => cmp.group.scale.setScalar(cmp.base * k.s)); W.cue(E.cmp, "pop", "the boat and the bus"); }
  W.line(smooth([ELE, P("c1"), P("c2"), P("c3"), HK]), { width: 3.6 }).draw(E.caird_route[0], E.caird_route[1], "power1.inOut");
  D.pill("1,300 KM", E.km, E.km_out, { y: 400, sub: "IN AN OPEN BOAT" });
  W.label("KING HAAKON BAY", HK, { dx: -0.03, dy: -0.04, size: 20, win: [E.caird_route[1] - 0.5, E.y1916 - 0.5] });
  W.label("STROMNESS", STR, { dx: 0.03, dy: 0.03, size: 20, win: [E.walk[1] - 0.4, E.y1916 - 0.5] });
  W.line([[HK.x, HK.y], [HK.x + 0.04, HK.y - 0.025], [HK.x + 0.09, HK.y - 0.005], [STR.x - 0.02, STR.y - 0.015], [STR.x, STR.y]], { width: 5, dash: 0.02, halo: false, color: "#ffd27a" }).draw(E.walk[0], E.walk[1] + 0.5);
  W.dot(STR, { win: [E.walk[1], E.y1916], size: 14 });
  D.pill("36 HOURS", E.hours, E.hours_out, { y: 400, sub: "THE FIRST CROSSING OF SOUTH GEORGIA" });

  // ── August 30, 1916: the rescue, "We are all well, boss", 28 of 28 ──────────────────────────────────────────────────
  W.year("1916", E.y1916, E.y1916_out);
  const RP = W.off(ELE, -0.92, 0.76);
  await W.print("rescue", "rescue.jpg", { at: RP, w: 0.9, rot: 1.4, land: E.rescue_land, hero: [[E.rescue_land - 0.3, E.well_land - 0.3]] });
  const DC2 = W.off(ELE, -1.22, -0.68);
  const south2 = W.page(920, 600, `
    <div style="display:flex;justify-content:space-between;font:400 19px 'Old Standard TT';letter-spacing:.1em;opacity:.78"><span>SOUTH</span><span>CHAPTER XI · THE RESCUE</span></div>
    <div style="height:1px;background:${INK};opacity:.4;margin:12px 0 26px"></div>
    <div style="font:400 30px 'EB Garamond';line-height:1.45">I saw a little figure on a surf-beaten rock and recognized Wild. As I came nearer I called out, “Are you all well?” and he answered,</div>
    <div style="font:400 44px 'EB Garamond';line-height:1.5;margin:10px 0 8px;white-space:nowrap"><span id="well">“We are all well, boss,”</span></div>
    <div style="font:400 30px 'EB Garamond';line-height:1.45;opacity:.9">and then I heard three cheers.</div>`, { padding: "50px 66px" });
  const doc2 = W.doc("south2", south2, { at: DC2, wCss: 920, hCss: 600, rot: -1.2, land: E.well_land, hero: [[E.well_land - 0.3, E.y2022]], layer: 1 });
  W.mark(doc2, "#well", "circle", E.well_circle[0], E.well_circle[1], { seed: 9, pad: 12 });
  const K2 = W.locate(doc2, "#well");
  D.grid(28, E.alive, E.alive_out, { cols: 14, y: 350, size: 46, label: "28 OF 28 CAME HOME", allGood: E.alive_ok });

  // ── 2022: back to where she sank; the search; the dive to the floor; her name ───────────────────────────────────────
  W.year("2022", E.y2022, E.y2022_out);
  D.sonar(SINK, E.sonar[0] - 0.2, E.found - 0.1, { every: 0.55, size: 70 });
  D.brackets(SINK, E.found - 0.15, E.found + 0.75, { size: 140, text: "FOUND" });
  const FLOOR = -S.depth + 0.07, WR = { x: 0.1, w: 1.1 }, wreckFig = FIG.wreck();
  await D.cutout(wreckFig, { section: S, x: WR.x, z: FLOOR, w: WR.w, win: [E.found, 1e9], order: 11 });
  await D.cutout(FIG.lamp(), { section: S, x: -0.62, z: FLOOR + 0.42, w: 1.25, rot: -13, win: [E.floor - 0.9, 1e9], order: 12, anchor: "center", add: true });
  const WH = WR.w * wreckFig.h / wreckFig.w, NX = WR.x + (190 / 1040 - 0.5) * WR.w, NZ = FLOOR + (1 - 386 / 540) * WH;
  const plate = { id: "name", marks: [], w: 0.27, h: 0.07 };
  plate.p = W.panelOf(`<div style="position:relative;width:100%;height:100%;display:flex;align-items:center;justify-content:center">${W.svgLayer(270, 70)}
      <span id="nm" style="font:700 34px 'Old Standard TT';letter-spacing:.14em;color:#cdb57e;text-shadow:0 0 6px rgba(0,0,0,.6)">ENDURANCE</span></div>`, 270, 70,
    { live: true, key: (t) => plate.marks.map((m) => W.markV(m, t).toFixed(2)).join() });
  { const q = S.pos(NX, NZ, 0.012); plate.p.group.position.set(q.x, q.y, q.z); plate.p.group.rotation.x = Math.PI / 2; plate.p.mesh.renderOrder = 15;
    W.onFrame((t) => { plate.p.state.opacity = D.fade(t, [E.found + 0.5, 1e9]); plate.p.sync(); }); }
  W.mark(plate, "#nm", "circle", E.name_circle[0], E.name_circle[1], { seed: 2, pad: 8, width: 4 });
  D.gauge(S, E.found, E.upright + 0.6, { above: 0.62 });
  D.tag(S, WR.x + 0.42, FLOOR + WH - 0.06, "UPRIGHT", E.upright - 0.1, E.end_fade, { size: 24 });

  W.endCard("ENDURANCE", "Photographs: Frank Hurley, 1915–1916 (public domain) · Pages: Ernest Shackleton, <i>South</i> (1919) · Map: Natural Earth<br>Voice: Kokoro, on this computer · The sea, the ice, the ship and the wreck drawn entirely in code", E.end_fade);

  // ── THE CAMERA: [t, x, y, distance, tilt°, yaw°, tz]. Side view in the water → up onto the map → … → down to the floor ──
  const NAME = S.pos(NX, NZ);
  W.camera([
    [0, SINK.x - 0.45, SINK.y, 2.5, 90, 0, -0.05],
    [E.home, SINK.x - 0.3, SINK.y, 2.2, 90, 0, -0.08],
    [E.rise[0], SINK.x - 0.15, SINK.y, 2.3, 89.5, 0, -0.06],                // the rise starts on "nobody"
    [E.lastcontact + 0.6, SINK.x + 0.2, SINK.y + 0.8, 5.6, 48, 0, 0],
    [E.y1914, SINK.x + 1.6, SINK.y + 3.1, 12.5, 24, -2, 0],
    [E.shack_land + 0.3, PH.x, PH.y + 0.04, 1.9, 12, -1, 0],
    [E.name_tag + 0.9, PH.x + 0.12, PH.y - 0.08, 2.9, 14, 0, 0],
    [E.men, 3.0, -1.6, 13.5, 20, 1, 0],
    [E.beset_land + 0.3, BP.x, BP.y + 0.04, 1.8, 11, 0, 0],
    [E.ship_tag + 0.8, BP.x - 0.1, BP.y + 0.1, 2.7, 13, 0, 0],
    [(E.months + E.crush_land) / 2 + 0.2, -0.4, -5.6, 8.5, 18, 0, 0],
    [E.crush_land + 0.3, CP.x, CP.y + 0.03, 1.95, 11, 0, 0],
    [E.y1915 + 0.2, (CP.x + DC.x) / 2, (CP.y + DC.y) / 2 + 0.2, 4.6, 16, 0, 0],
    [E.doc_land + 0.35, DC.x, DC.y + 0.05, 1.7, 10, 0, 0],
    [E.circle[0] + 0.3, K1.x + 0.08, K1.y - 0.02, 1.3, 9, 0, 0],
    [E.opts + 0.3, DC.x + 0.2, DC.y + 0.7, 4.6, 15, 0, 0],
    [E.o3, -4.3, 0.2, 6.6, 18, 0, 0],
    [E.eleph_land + 0.3, EP.x, EP.y + 0.03, 1.95, 11, 0, 0],
    [E.days + 0.5, EP.x - 0.75, EP.y + 0.1, 3.4, 14, 0, 0],
    [E.caird_land + 0.3, CA.x, CA.y - 0.2, 2.05, 11, 0, 0],
    [E.cmp + 0.6, CA.x + 0.05, CA.y - 0.22, 2.25, 12, 0, 0],
    [E.cmp_out, CA.x + 0.9, CA.y + 0.9, 6.0, 16, 0, 0],
    [E.caird_route[1], -1.1, 4.4, 7.4, 18, 0, 0],
    [E.walk[0], HK.x + 0.06, HK.y - 0.01, 1.25, 12, 0, 0],
    [E.hours, (HK.x + STR.x) / 2 + 0.02, HK.y - 0.01, 1.05, 12, 0, 0],
    [E.y1916 + 0.2, -1.4, 3.9, 8.0, 20, 0, 0],
    [E.rescue_land + 0.3, RP.x, RP.y + 0.03, 1.9, 11, 0, 0],
    [E.well_land + 0.35, DC2.x, DC2.y + 0.05, 1.75, 10, 0, 0],
    [E.well_circle[0] + 0.3, K2.x + 0.08, K2.y - 0.02, 1.3, 9, 0, 0],
    [E.alive + 0.3, DC2.x + 0.7, DC2.y + 0.5, 3.6, 14, 0, 0],
    [E.y2022 + 0.2, SINK.x, SINK.y + 1.7, 7.4, 18, 0, 0],
    [E.sonar[0] + 0.3, SINK.x, SINK.y - 0.05, 3.5, 22, 0, 0],
    [E.found + 0.45, SINK.x, SINK.y, 2.5, 62, 0, -0.12],                      // tilting into the side view …
    [E.found + 1.25, SINK.x + 0.02, SINK.y, 2.2, 88, 0, -1.3],                // … under the surface
    [E.floor, SINK.x + 0.06, SINK.y, 2.0, 90, 0, FLOOR + 0.62],
    [E.upright, SINK.x + WR.x + 0.12, SINK.y, 1.75, 90, 0, FLOOR + 0.3],
    [E.name_circle[0] + 0.3, NAME.x + 0.03, SINK.y, 1.15, 90, 0, NAME.z + 0.01],
    [E.duration, NAME.x + 0.09, SINK.y, 1.3, 90, 0, NAME.z + 0.03],
  ]);

  // the surfacing and the dive: a breath of white-teal light where the camera crosses the surface
  const cross = []; for (let t = 0.05, z0 = W.camAt(0).z; t < E.duration; t += 1 / 60) { const z = W.camAt(t).z; if ((z0 < 0) !== (z < 0)) cross.push(t); z0 = z; }
  const flash = W.hud(`<div style="width:100%;height:100%;background:radial-gradient(ellipse at 50% 40%, rgba(225,250,252,.95), rgba(120,200,210,.75) 55%, rgba(30,90,100,.6))"></div>`, 1920, 1080, 0, 0, 58);
  for (const t of cross) { tl.fromTo(flash.state, { opacity: 0 }, { opacity: 0.8, duration: 0.12, ease: "power2.in", immediateRender: false }, t - 0.12);
    tl.to(flash.state, { opacity: 0, duration: 0.35, ease: "power2.out" }, t); W.cue(t, "splash", "the surface"); }
  return W.run();
}
