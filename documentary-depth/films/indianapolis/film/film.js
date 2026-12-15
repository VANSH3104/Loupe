// film.js — INDIANAPOLIS (documentary-depth): the worst shark attack in history, July–August 1945, and the wreck found in 2017.
// One camera. It opens at night in the water where she sank (you in a life jacket, the cruiser going down), rises onto the map
// for the story (Navy photographs, real footage dropped as prints and pushed into until it fills the frame, the words of
// Congress with the red ink), goes back under the surface when the sharks come, and dives 5,500 m to the wreck at the end.
import { documentary } from "./assets/vendor/documentary.js";
import { depth } from "./assets/vendor/depth.js";
import { FIG } from "./assets/vendor/figures.js";

export async function film(stage, tl, OPT = {}) {
  const W = await documentary(stage, tl, { theme: "depth", ...OPT });
  const D = depth(W), { E, PAL } = W, P = (n) => W.place(n), DEG = Math.PI / 180, INK = PAL.ink;
  const SINK = P("sink"), TI = P("tinian"), GU = P("guam"), LE = P("leyte");
  D.corners();

  // ── THE SEA WHERE SHE SANK, AT NIGHT: you, the others, the cruiser going down ─────────────────────────────────────────
  const NIGHT = { skyTop: "#050b14", skyLow: "#14273a", w0: "#0f3a45", w1: "#0a2731", w2: "#04161d", w3: "#01070a", rays: 0.35, stars: 0.9 };
  const S = D.section({ at: SINK, width: 10, depth: 6.5, metres: 5500, sky: [[0, E.rise[0] + 1.6], [E.dive2[0] - 0.3, E.shark[1] + 1.2]], look: NIGHT });
  const HOOK = [0, E.rise[0] + 0.9], WATER2 = [E.dive2[0] - 0.4, E.shark[1] + 0.45];
  const moon = { w: 200, h: 200, svg: `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><defs><radialGradient id="g"><stop offset=".42" stop-color="#f4f1e4"/><stop offset=".5" stop-color="#f4f1e4" stop-opacity=".25"/><stop offset="1" stop-color="#f4f1e4" stop-opacity="0"/></radialGradient></defs><circle cx="100" cy="100" r="100" fill="url(#g)"/></svg>` };
  for (const win of [HOOK, WATER2]) await D.cutout(moon, { section: S, x: 1.1, z: 0.5, w: 0.26, win, anchor: "center", order: 9 });
  const ship = await D.cutout({ ...FIG.cruiser(), waterline: 0.72 }, { section: S, x: 0.75, z: 0, w: 1.5, win: HOOK, anchor: "waterline", order: 10 });
  ship.inner.rotation.z = -6 * DEG;   // already listing when the film opens
  tl.to(ship.inner.rotation, { z: -38 * DEG, duration: 2.0, ease: "power2.inOut" }, E.ship_go - 0.3);   // bow first, the stern rising
  tl.to(ship.inner.position, { y: -1.25, duration: 2.0, ease: "power2.in" }, E.ship_go + 1.3);
  W.cue(E.ship_go - 0.2, "creak", "the hull"); W.cue(E.ship_go + 1.4, "dive", "she goes under", { soft: true });
  // the men in the water: you (yellow) in front, the others around; more of them appear on "nine hundred"
  const MEN = [[-0.62, 0.18, 0, 1], [-0.95, 0.05, 0, 2], [-0.38, 0.0, 0, 3], [-1.25, 0.12, 0, 4], [-0.15, 0.22, 0, 5], [0.12, 0.08, 1, 6], [-1.55, 0.02, 1, 7],
    [-1.85, 0.16, 1, 8], [0.35, 0.2, 1, 9], [-2.15, 0.06, 1, 10], [0.62, 0.12, 1, 11], [-0.78, 0.26, 1, 12], [-2.45, 0.2, 1, 13], [0.92, 0.04, 1, 14], [-1.08, 0.28, 1, 15]];
  const YOU = { x: -0.45, dy: 0.24 };
  for (const [x, dy, late, seed] of MEN) {
    for (const [w0, w1] of [[late ? E.heads - 0.3 + seed * 0.05 : 0, HOOK[1]], WATER2])
      await D.cutout({ ...FIG.floater({ seed, jacket: "#a89567", jacket2: "#7c6c45" }), waterline: 0.42 }, { section: S, x: x * 0.85, z: 0, dy, w: 0.12, win: [w0, w1], anchor: "waterline", bob: 0.005, order: 12 });
  }
  for (const win of [[E.you - 0.4, HOOK[1]], WATER2])
    await D.cutout({ ...FIG.floater({ seed: 21 }), waterline: 0.42 }, { section: S, x: YOU.x, z: 0, dy: YOU.dy, w: 0.14, win, anchor: "waterline", bob: 0.006, order: 13 });
  D.tag(S, YOU.x, 0.2, "YOU", E.you, E.ship_go - 0.2, { dy: YOU.dy + 0.01, size: 20 });
  D.pill("12 MINUTES", E.twelve, E.twelve_out, { y: 400, sub: "FROM THE TORPEDOES TO THE BOTTOM" });
  D.pill("NOBODY IS LOOKING", E.nobody, E.y1945 - 0.2, { y: 400, tone: "red", icon: "cross" });
  // the sharks come: one rises from the dark under the men, a second further off
  const sh1 = await D.cutout(FIG.shark(), { section: S, x: -1.45, z: -0.75, dy: 0.1, w: 0.7, win: [E.shark[0] - 0.4, WATER2[1]], anchor: "center", order: 11 });
  tl.fromTo(sh1.inner.position, { x: 0, y: 0 }, { x: 1.2, y: 0.5, duration: 2.6, ease: "power1.inOut", immediateRender: false }, E.shark[0] - 0.4);
  tl.fromTo(sh1.inner.rotation, { z: 0.22 }, { z: 0.08, duration: 2.6, ease: "power1.inOut", immediateRender: false }, E.shark[0] - 0.4);
  const sh2 = await D.cutout(FIG.shark(), { section: S, x: 0.9, z: -0.75, dy: 0.0, w: 0.45, win: [E.shark[0] + 0.2, WATER2[1]], anchor: "center", order: 11 });
  sh2.inner.scale.x = -1;   // facing left
  tl.fromTo(sh2.inner.position, { x: 0.4, y: -0.1 }, { x: -0.5, y: 0.18, duration: 2.6, ease: "power1.inOut", immediateRender: false }, E.shark[0] + 0.2);

  // ── JULY 1945: Tinian, the bomb, the route, the submarine ───────────────────────────────────────────────────────────
  W.label("PHILIPPINE SEA", P("philsea"), { win: [E.rise[0] + 1.6, E.alone + 1.5], size: 28, country: true });
  W.label("PHILIPPINES", P("phil"), { win: [E.route1[0], E.down_out], size: 26, country: true, color: "#4d6d73" });
  W.label("TINIAN", TI, { dx: 0.04, dy: 0.03, win: [E.y1945, E.route1[1]], size: 20 });
  W.label("GUAM", GU, { dx: 0.04, dy: -0.02, win: [E.route1[0] - 0.3, E.route2[0]], size: 20 });
  W.label("LEYTE", LE, { dx: 0.04, win: [E.route1[0], E.down_out], size: 20 });
  W.dot(SINK, { win: [E.rise[0] + 1.5, E.y1945 + 0.8], size: 16 });
  W.year("1945", E.y1945, E.y1945_out);
  W.dot(TI, { win: [E.y1945 + 0.4, E.route2[1]], size: 13 });
  const SHP = W.off(TI, -0.78, 0.48);
  const shipP = await W.print("ship", "ship.jpg", { at: SHP, w: 0.78, rot: -1.6, land: E.ship_land, hero: [[E.ship_land - 0.3, E.lb_land - 0.3]] });
  W.nameTag(shipP, "USS INDIANAPOLIS, JULY 1945", E.ship_tag, { size: 18, at: [0, -shipP.h / 2 + 0.05] });
  const LB = W.off(TI, 0.55, 0.62);
  const lb = await W.print("lb", "littleboy.jpg", { at: LB, w: 0.4, rot: 2.2, land: E.lb_land, hero: [[E.lb_land - 0.3, E.route1[0] + 0.3]] });
  W.stamp("TOP SECRET", E.secret, { on: lb, dx: 0.0, dy: -0.12, rot: -9, w: 330, h: 100 });
  const MID = { x: GU.x + (SINK.x - GU.x) * 0.45, y: GU.y + (SINK.y - GU.y) * 0.45 };
  W.line([[TI.x, TI.y], [TI.x - 0.12, TI.y - 0.25], [GU.x, GU.y], [MID.x, MID.y]], { width: 3.4 }).draw(E.route1[0], E.route1[1] + 0.4);
  D.pill("NO ESCORT", E.escort, E.route2[0] + 0.6, { y: 400, sub: "GUAM TO LEYTE, JULY 28" });
  W.line([[MID.x, MID.y], [SINK.x, SINK.y]], { width: 3.4 }).draw(E.route2[0], E.route2[1], "power1.in");
  W.line([[SINK.x, SINK.y], [LE.x, LE.y]], { width: 1.6, dash: 0.05, halo: false, opacity: 0.45, color: "#bfe3e8" }).draw(E.hit + 0.3, E.hit + 1.6);
  const I58 = W.off(SINK, 0.78, 0.55);
  const sub = await W.print("i58", "i58.jpg", { at: I58, w: 0.62, rot: 1.8, land: E.sub_land, hero: [[E.sub_land - 0.3, E.down + 0.4]] });
  W.nameTag(sub, "SUBMARINE I-58", E.sub_tag, { size: 16, at: [0, -sub.h / 2 + 0.045] });
  D.brackets(SINK, E.hit - 0.05, E.down - 0.1, { size: 120, text: "JULY 30, 00:15" });
  W.bigNumber("~300", "MEN", E.down, E.down_out, { y: -60, size: 230 });

  // ── what would you do? then back under the surface: the men, together; the sharks ────────────────────────────────────
  D.options("YOUR OPTIONS", ["WAIT ON A RAFT", "SWIM FOR LAND", "STAY TOGETHER"], E.opts, E.opts_out,
    [{ t: E.o1, sel: 0 }, { t: E.o1x, strike: 0 }, { t: E.o2, sel: 1 }, { t: E.o2x, strike: 1 }, { t: E.o3, sel: 2 }, { t: E.o3ok, check: 2 }], { x: -460, y: -20, size: 38 });

  // ── the sharks, in real footage; four days ──────────────────────────────────────────────────────────────────────────
  const WT = W.off(SINK, -0.55, 0.62);
  const wt = await D.clip("whitetip", "whitetip", { at: WT, w: 0.62, rot: -1.2, land: E.wt_land, hero: [[E.wt_land - 0.3, E.days - 0.2]], rate: 0.55 });
  W.nameTag(wt, "OCEANIC WHITETIP · FOOTAGE: CVF-PS, CC BY 3.0", E.wt_land + 0.5, { size: 11, at: [0, -wt.h / 2 + 0.028] });
  D.pill("OCEANIC WHITETIP", E.wt_pill, E.wt_out, { y: 400, sub: "CARCHARHINUS LONGIMANUS" });
  const BL = W.off(SINK, -0.78, -0.3), SU = W.off(SINK, 0.12, -0.62);
  await D.clip("blue", "blue", { at: BL, w: 0.62, rot: 1.5, land: E.days, hero: [[E.days - 0.3, E.vent_land - 0.3]] });
  await D.clip("surface", "surface", { at: SU, w: 0.62, rot: -1.4, land: E.su_land, hero: [[E.su_land - 0.3, E.vent_land - 0.3]], layer: 1 });
  D.pill("4 DAYS IN THE WATER", E.days, E.c_sun - 0.1, { y: 400 });
  [["SUN", E.c_sun, -420], ["THIRST", E.c_thirst, -150], ["SEAWATER", E.c_sea, 140], ["SHARKS", E.c_sharks, 420]].forEach(([t, at, x]) => D.pill(t, at, E.c_out, { x, y: 400, size: 30, icon: "cross", tone: t === "SHARKS" ? "red" : "light" }));

  // ── August 2: a patrol plane, by chance; the seaplane that landed against orders ─────────────────────────────────────
  const VEN = W.off(SINK, 0.85, -0.35);
  const ven = await W.print("ventura", "ventura.jpg", { at: VEN, w: 0.62, rot: 1.6, land: E.vent_land, hero: [[E.vent_land - 0.3, E.pby_land - 0.3]] });
  W.nameTag(ven, "PV-1 VENTURA PATROL BOMBERS", E.vent_land + 0.6, { size: 13, at: [0, -ven.h / 2 + 0.035] });
  D.pill("BY CHANCE", E.chance, E.chance_out, { y: 400, sub: "AUGUST 2, ON A ROUTINE PATROL" });
  const PB = W.off(SINK, 1.2, -0.98);
  const pby = await D.clip("pby", "pby", { at: PB, w: 0.6, rot: -1.2, land: E.pby_land, hero: [[E.pby_land - 0.3, E.grid + 0.5]], start: E.pby_push - 0.6, loop: false });
  W.nameTag(pby, "A PBY CATALINA LANDING AT SEA · U.S. NAVY FILM, 1945", E.pby_land + 0.5, { size: 11, at: [0, -pby.h / 2 + 0.028] });
  D.pill("56 MEN PULLED ABOARD", E.fiftysix, E.pby_out, { y: 400, sub: "LT. ADRIAN MARKS, AGAINST STANDING ORDERS" });

  // ── 316 of 1,195 ────────────────────────────────────────────────────────────────────────────────────────────────────
  D.grid(1195, E.grid, E.surv_land - 0.15, { cols: 60, x: 0, y: -30, size: 22, gap: 4, lsize: 30, label: "1,195 MEN ABOARD", labelAt: { t: E.kept, text: "316 CAME HOME" }, keep: { n: 316, t: E.kept } });
  const SV = W.off(SINK, -1.25, -0.88);
  await W.print("surv", "survivors.jpg", { at: SV, w: 0.62, rot: -1.5, land: E.surv_land + 0.25, hero: [[E.surv_land - 0.3, E.doc_land - 0.3]] });

  // ── the captain: court-martialled in 1945, cleared by Congress in 2000 ───────────────────────────────────────────────
  const DC = W.off(SINK, -1.85, 0.25);
  const docHtml = W.page(1000, 700, `
    <div style="display:flex;justify-content:space-between;font:400 18px 'Old Standard TT';letter-spacing:.1em;opacity:.78"><span>SENSE OF CONGRESS CONCERNING CHARLES BUTLER McVAY III</span><span>OCTOBER 30, 2000</span></div>
    <div style="height:1px;background:${INK};opacity:.4;margin:12px 0 22px"></div>
    <div style="font:400 27px 'EB Garamond';line-height:1.42">With respect to the sinking of the USS Indianapolis (CA-35) on July 30, 1945, and the subsequent <span id="cm">court-martial conviction</span> of the ship’s commanding officer, Captain Charles Butler McVay III, arising from that sinking, it is the sense of Congress —</div>
    <div style="margin:12px 0 4px">${W.greys(2, 1, 12, 10, 3)}</div>
    <div style="font:400 27px 'EB Garamond';line-height:1.42">(2) … that Captain McVay’s military record should now reflect</div>
    <div style="font:400 37px 'EB Garamond';line-height:1.45;margin:6px 0;white-space:nowrap"><span id="ex">that he is exonerated for the loss of the USS Indianapolis</span></div>
    <div style="font:400 27px 'EB Garamond';line-height:1.42">and so many of her crew.</div>`, { padding: "44px 58px" });
  const doc = W.doc("congress", docHtml, { at: DC, wCss: 1000, hCss: 700, rot: 1.0, land: E.doc_land, hero: [[E.doc_land - 0.3, E.y2017]], layer: 1 });
  W.mark(doc, "#cm", "underline", E.cm[0], E.cm[1], { seed: 3, pad: 8 });
  W.mark(doc, "#ex", "circle", E.ex[0], E.ex[1], { seed: 6, pad: 12 });
  const KC = W.locate(doc, "#cm"), KX = W.locate(doc, "#ex");

  // ── 2017: the search, the dive, the hull number ─────────────────────────────────────────────────────────────────────
  W.year("2017", E.y2017, E.y2017_out);
  D.sonar(SINK, E.sonar[0] - 0.2, E.found - 0.1, { every: 0.55, size: 70 });
  D.brackets(SINK, E.found - 0.15, E.found + 0.7, { size: 120, text: "FOUND" });
  const FLOOR = -S.depth + 0.07, WR = { x: 0.15, w: 1.5 }, wf = FIG.cruiserWreck();
  await D.cutout(wf, { section: S, x: WR.x, z: FLOOR, w: WR.w, win: [E.found, 1e9], order: 11 });
  await D.cutout(FIG.lamp(), { section: S, x: -0.75, z: FLOOR + 0.5, w: 1.4, rot: -14, win: [E.floor - 0.9, 1e9], order: 12, anchor: "center", add: true });
  const WH = WR.w * wf.h / wf.w, NX = WR.x + (1040 / 1200 - 0.5) * WR.w, NZ = FLOOR + (1 - 278 / 420) * WH;
  const plate = { id: "hull", marks: [], w: 0.09, h: 0.07 };
  plate.p = W.panelOf(`<div style="position:relative;width:100%;height:100%;display:flex;align-items:center;justify-content:center">${W.svgLayer(90, 70)}
      <span id="nm" style="font:800 44px 'Montserrat';color:#d9ddd2;opacity:.85;letter-spacing:.02em">35</span></div>`, 90, 70,
    { live: true, key: (t) => plate.marks.map((m) => W.markV(m, t).toFixed(2)).join() });
  { const q = S.pos(NX, NZ, 0.012); plate.p.group.position.set(q.x, q.y, q.z); plate.p.group.rotation.x = Math.PI / 2; plate.p.mesh.renderOrder = 15;
    W.onFrame((t) => { plate.p.state.opacity = D.fade(t, [E.found + 0.5, 1e9]); plate.p.sync(); }); }
  W.mark(plate, "#nm", "circle", E.num_circle[0], E.num_circle[1], { seed: 2, pad: 10, width: 4 });
  D.gauge(S, E.found, E.survivors + 0.4, { above: 0.62 });
  D.tag(S, NX - 0.08, NZ + 0.13, "HULL NUMBER", E.survivors - 0.2, E.end_fade, { size: 18 });

  W.endCard("INDIANAPOLIS", "In memory of the 879 who did not come home<br>Photographs and film: U.S. Navy, National Archives (public domain) · Footage: Pexels; Cvf-ps (CC BY 3.0) · Words of Congress, 2000 · Map: Natural Earth<br>Voice: Kokoro, on this computer · The sea, the ship, the men, the sharks and the wreck drawn in code", E.end_fade);

  // ── THE CAMERA: [t, x, y, distance, tilt°, yaw°, tz] ─────────────────────────────────────────────────────────────────
  const NUM = S.pos(NX, NZ), X = SINK.x, Y = SINK.y;
  W.camera([
    [0, X + YOU.x + 0.1, Y, 1.25, 90, 0, -0.03],
    [E.you + 0.8, X + YOU.x + 0.25, Y, 1.45, 90, 0, -0.04],
    [E.ship_go + 0.3, X + 0.05, Y, 2.3, 90, 0, -0.08],
    [E.heads, X - 0.25, Y, 2.75, 90, 0, -0.06],
    [E.rise[0], X - 0.2, Y, 2.9, 89.5, 0, -0.05],
    [E.rise[0] + 1.7, X + 0.4, Y + 0.6, 4.4, 46, 0, 0],
    [E.y1945, X + 1.4, Y + 0.6, 4.8, 24, -1, 0],
    [E.ship_land + 0.3, SHP.x, SHP.y + 0.02, 1.25, 12, 0, 0],
    [E.lb_land + 0.3, LB.x - 0.05, LB.y + 0.02, 1.05, 11, 0, 0],
    [E.secret + 0.5, LB.x - 0.1, LB.y - 0.02, 1.25, 12, 0, 0],
    [E.escort + 0.2, (GU.x + SINK.x) / 2 + 0.3, Y + 0.25, 3.6, 18, 0, 0],
    [E.sub_land + 0.3, I58.x, I58.y + 0.02, 1.15, 11, 0, 0],
    [E.hit + 0.2, X + 0.3, Y + 0.2, 2.0, 14, 0, 0],
    [E.down + 0.4, X + 0.05, Y + 0.05, 2.7, 16, 0, 0],
    [E.opts + 0.3, X - 0.35, Y + 0.05, 3.3, 18, 0, 0],
    [E.dive2[0] - 0.3, X, Y - 0.05, 2.7, 48, 0, -0.02],
    [E.dive2[0] + 0.9, X - 0.15, Y, 2.3, 89, 0, -0.14],
    [E.shark[0], X - 0.4, Y, 1.75, 90, 0, -0.32],
    [E.shark[1] + 0.1, X - 0.3, Y, 1.8, 90, 0, -0.26],
    [E.wt_land + 0.2, WT.x, WT.y - 0.25, 1.7, 42, 0, 0],
    [E.wt_pill + 0.3, WT.x, WT.y, 0.7, 9, 0, 0],
    [E.wt_out - 0.4, WT.x + 0.02, WT.y + 0.01, 0.64, 8, 0, 0],
    [E.su_land + 0.4, (BL.x + SU.x) / 2, (BL.y + SU.y) / 2 + 0.05, 1.9, 13, 0, 0],
    [E.c_sharks, (BL.x + SU.x) / 2 + 0.05, (BL.y + SU.y) / 2, 2.1, 14, 0, 0],
    [E.vent_land + 0.3, VEN.x, VEN.y + 0.02, 1.2, 11, 0, 0],
    [E.chance + 0.3, VEN.x + 0.05, VEN.y - 0.1, 1.5, 12, 0, 0],
    [E.pby_land + 0.3, PB.x, PB.y + 0.02, 1.25, 11, 0, 0],
    [E.pby_push + 0.5, PB.x, PB.y, 0.62, 8, 0, 0],
    [E.fiftysix, PB.x + 0.01, PB.y, 0.6, 8, 0, 0],
    [E.grid + 0.4, X - 0.4, Y - 0.4, 3.0, 17, 0, 0],
    [E.surv_land + 0.55, SV.x, SV.y + 0.02, 1.2, 11, 0, 0],
    [E.doc_land + 0.35, DC.x, DC.y + 0.03, 1.55, 10, 0, 0],
    [E.cm[0] + 0.3, KC.x, KC.y - 0.03, 1.25, 9, 0, 0],
    [E.ex[0] - 0.2, KX.x + 0.05, KX.y - 0.02, 1.25, 9, 0, 0],
    [E.ex[1] + 0.1, KX.x - 0.05, KX.y + 0.02, 1.4, 10, 0, 0],
    [E.y2017 + 0.9, X - 0.55, Y + 0.2, 3.2, 18, 0, 0],
    [E.sonar[0] + 0.3, X, Y - 0.05, 2.4, 22, 0, 0],
    [E.found + 0.45, X, Y, 2.3, 62, 0, -0.12],
    [E.found + 1.2, X + 0.02, Y, 2.15, 88, 0, -1.4],
    [E.floor, X + 0.05, Y, 2.05, 90, 0, FLOOR + 0.62],
    [E.survivors, X + WR.x + 0.25, Y, 1.7, 90, 0, FLOOR + 0.32],
    [E.num_circle[0] + 0.2, NUM.x - 0.05, Y, 1.0, 90, 0, NUM.z + 0.02],
    [E.duration, NUM.x - 0.02, Y, 1.12, 90, 0, NUM.z + 0.04],
  ]);

  // the surface: a breath of light where the camera crosses it, up or down
  const cross = []; for (let t = 0.05, z0 = W.camAt(0).z; t < E.duration; t += 1 / 60) { const z = W.camAt(t).z; if ((z0 < 0) !== (z < 0)) cross.push(t); z0 = z; }
  const flash = W.hud(`<div style="width:100%;height:100%;background:radial-gradient(ellipse at 50% 40%, rgba(200,235,240,.9), rgba(90,160,170,.7) 55%, rgba(20,60,70,.6))"></div>`, 1920, 1080, 0, 0, 58);
  for (const t of cross) { tl.fromTo(flash.state, { opacity: 0 }, { opacity: 0.7, duration: 0.12, ease: "power2.in", immediateRender: false }, t - 0.12);
    tl.to(flash.state, { opacity: 0, duration: 0.35, ease: "power2.out" }, t); W.cue(t, "splash", "the surface"); }
  return W.run();
}
