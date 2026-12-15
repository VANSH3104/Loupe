// figures.js — flat figures drawn in code, for documentary-depth: the flat ocean-explainer look (people, ships, boats, ice,
// wrecks, a city bus to compare sizes). Every figure is an SVG string with its own size; depth.js turns it into a cut-out
// that stands in the sea's cross-section or lies on the map. Flat fills, one soft shade, a darker outline of the same hue:
// that is the whole style. No text inside a figure (SVG images can't see the page's fonts): put words on a pill.
//
//   FIG.person({ parka: "#d9a52b" })  → { svg, w, h }        FIG.ship({ sails: "furled" })   FIG.wreck()   FIG.floe({ seed: 3 })
//   FIG.lifeboat({ sail: true })      FIG.bus()              FIG.tent()                      FIG.icon("person")  (an inline SVG for HTML)

const rng = (seed) => { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const wrap = (w, h, body, defs = "") => ({ w, h, svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs>${defs}</defs>${body}</svg>` });
const shade = (id, a, b, x2 = 0, y2 = 1) => `<linearGradient id="${id}" x1="0" y1="0" x2="${x2}" y2="${y2}"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`;

export const FIG = {
  // a person in a parka, standing, facing right. parka: the colour that makes "you" findable in every shot.
  person({ parka = "#d9a52b", parka2 = "#b9861c", pants = "#27343b", fur = "#efe6d4", skin = "#e3b48d", boots = "#1b2226", wave = false } = {}) {
    const arm = wave
      ? `<path d="M128 150 Q170 110 178 52" stroke="${parka2}" stroke-width="26" fill="none" stroke-linecap="round"/><circle cx="178" cy="46" r="15" fill="${boots}"/>`
      : `<path d="M128 150 Q150 205 140 262" stroke="${parka2}" stroke-width="26" fill="none" stroke-linecap="round"/><circle cx="139" cy="268" r="14" fill="${boots}"/>`;
    return wrap(220, 440, `
      <ellipse cx="100" cy="430" rx="62" ry="8" fill="#000" opacity=".18"/>
      <path d="M72 300 L66 412 L94 412 L100 316 L106 412 L134 412 L128 300 Z" fill="${pants}"/>
      <path d="M58 410 h40 v18 h-46 Q50 418 58 410Z M102 410 h40 Q150 418 148 428 h-46Z" fill="${boots}"/>
      <path d="M56 140 Q100 112 144 140 L152 312 Q100 330 48 312 Z" fill="url(#pk)" stroke="${parka2}" stroke-width="4"/>
      <path d="M52 296 Q100 314 150 296" stroke="${fur}" stroke-width="12" fill="none" stroke-linecap="round"/>
      <path d="M72 150 Q58 205 64 262" stroke="${parka2}" stroke-width="26" fill="none" stroke-linecap="round"/><circle cx="65" cy="268" r="14" fill="${boots}"/>
      ${arm}
      <circle cx="102" cy="92" r="52" fill="${parka}" stroke="${parka2}" stroke-width="4"/>
      <circle cx="104" cy="94" r="40" fill="${fur}"/>
      <circle cx="108" cy="96" r="29" fill="${skin}"/>
      <circle cx="118" cy="92" r="3.6" fill="#1d1d1d"/><path d="M112 108 q8 4 14 0" stroke="#7a4a32" stroke-width="3" fill="none" stroke-linecap="round"/>`,
      shade("pk", parka, parka2, 1, 1));
  },

  // the expedition ship, side view, bow to the right: a barquentine with a funnel. sails: "furled" (in the ice) or "set".
  ship({ hull = "#1f2629", band = "#3d4a4f", trim = "#e6dcc2", wood = "#7b5a3c", sail = "#ece4cf", sails = "furled", rope = "#273034" } = {}) {
    const yards = [[760, 120, 250], [760, 178, 290], [760, 236, 320]];
    const furled = yards.map(([x, y, L]) => `<rect x="${x - L / 2}" y="${y - 7}" width="${L}" height="14" rx="7" fill="${sail}" stroke="#bfb397" stroke-width="2"/>`).join("");
    const set = yards.map(([x, y, L]) => `<path d="M${x - L / 2} ${y} L${x + L / 2} ${y} L${x + L / 2 - 10} ${y + 52} L${x - L / 2 + 10} ${y + 52} Z" fill="${sail}" stroke="#bfb397" stroke-width="2"/>`).join("");
    return wrap(1040, 540, `
      <g stroke="${rope}" stroke-width="2.4" fill="none" opacity=".85">
        <path d="M760 40 L1010 262"/><path d="M560 30 L760 40"/><path d="M350 90 L560 30"/><path d="M350 90 L80 300"/>
        <path d="M760 60 L700 318 M760 60 L820 316 M560 50 L510 322 M560 50 L610 322 M350 110 L310 318 M350 110 L392 320"/></g>
      <path d="M760 330 V40 M560 330 V30 M350 330 V90" stroke="${wood}" stroke-width="10" stroke-linecap="round"/>
      ${yards.map(([x, y, L]) => `<path d="M${x - L / 2} ${y} H${x + L / 2}" stroke="${wood}" stroke-width="6" stroke-linecap="round"/>`).join("")}
      ${sails === "set" ? set : furled}
      <path d="M560 120 L430 150 M350 160 L240 186" stroke="${wood}" stroke-width="6" stroke-linecap="round"/>
      <rect x="452" y="226" width="40" height="100" rx="4" fill="#b8874a" stroke="#8a6232" stroke-width="3"/><rect x="452" y="226" width="40" height="16" fill="#1e1e1e"/>
      <rect x="600" y="292" width="120" height="40" rx="4" fill="#c9bb98" stroke="#9c8f70" stroke-width="3"/>
      <rect x="250" y="296" width="80" height="34" rx="4" fill="#c9bb98" stroke="#9c8f70" stroke-width="3"/>
      <path d="M945 292 L1030 248" stroke="${wood}" stroke-width="9" stroke-linecap="round"/>
      <path d="M60 300 Q500 346 948 288 L912 398 Q866 496 520 504 Q196 506 104 420 Z" fill="url(#hl)" stroke="#0e1314" stroke-width="4"/>
      <path d="M62 304 Q500 350 946 292" stroke="${trim}" stroke-width="7" fill="none"/>
      <path d="M70 330 Q500 372 935 318" stroke="${band}" stroke-width="16" fill="none" opacity=".7"/>`,
      shade("hl", hull, "#0f1416"));
  },

  // the same ship a century later on the sea floor: upright, masts broken, rigging hanging, a dust of sea life.
  wreck({ seed = 7 } = {}) {
    const R = rng(seed); let life = "";
    for (let i = 0; i < 70; i++) { const x = 120 + R() * 800, y = 300 + R() * 170; life += `<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="${(1.5 + R() * 4).toFixed(1)}" fill="${R() < 0.7 ? "#d9e6e2" : "#e8a98f"}" opacity="${(0.35 + R() * 0.5).toFixed(2)}"/>`; }
    return wrap(1040, 540, `
      <g stroke="#38474a" stroke-width="2.4" fill="none" opacity=".75"><path d="M742 170 Q700 260 690 318"/><path d="M742 170 Q800 250 820 316"/><path d="M560 228 Q540 280 512 322"/></g>
      <path d="M760 330 L742 168" stroke="#4d5a55" stroke-width="12" stroke-linecap="round"/>
      <path d="M560 330 L566 226" stroke="#4d5a55" stroke-width="12" stroke-linecap="round"/>
      <path d="M690 210 L812 250" stroke="#4d5a55" stroke-width="7" stroke-linecap="round"/>
      <path d="M350 330 L352 292" stroke="#4d5a55" stroke-width="12" stroke-linecap="round"/>
      <path d="M600 300 h120 v32 h-120z M250 302 h80 v28 h-80z" fill="#566661" stroke="#3a4744" stroke-width="3"/>
      <path d="M945 292 L996 268" stroke="#4d5a55" stroke-width="9" stroke-linecap="round"/>
      <path d="M60 300 Q500 346 948 288 L912 398 Q866 496 520 504 Q196 506 104 420 Z" fill="url(#wk)" stroke="#162022" stroke-width="4"/>
      <path d="M62 304 Q500 350 946 292" stroke="#9aa79c" stroke-width="6" fill="none" opacity=".8"/>
      ${life}`,
      shade("wk", "#43524f", "#202b2c"));
  },

  // sea ice: a white slab with its blue keel under the surface. The waterline is at waterline × h from the top.
  floe({ w = 900, seed = 3, keel = 2.6, waterline = 0.3, thick = 0.2 } = {}) {
    const R = rng(seed), h = Math.round(w * thick), wl = h * waterline, top = wl * (0.05 + R() * 0.2), n = 9;
    let topP = "", botP = "";
    for (let i = 0; i <= n; i++) { const x = (i / n) * w; topP += `${i ? "L" : "M"}${x.toFixed(0)} ${Math.max(1, top + (R() - 0.5) * wl * 0.3).toFixed(0)} `; }
    for (let i = n; i >= 0; i--) { const x = (i / n) * w * 0.94 + w * 0.03; botP += `L${x.toFixed(0)} ${(wl + (h - wl) * (0.45 + R() * 0.55) * (keel / 2.6)).toFixed(0)} `; }
    return { ...wrap(w, h, `
      <path d="${topP} L${w} ${wl} ${botP} L0 ${wl} Z" fill="url(#fk)" opacity=".9"/>
      <path d="${topP} L${w} ${wl} L0 ${wl} Z" fill="url(#ft)" stroke="#b7d2d6" stroke-width="3"/>
      <path d="M0 ${wl} H${w}" stroke="#eaf6f7" stroke-width="3" opacity=".7"/>`,
      shade("ft", "#ffffff", "#d6e6e8") + shade("fk", "#9fd0d8", "#3f8e9b")), waterline: wl / h };
  },

  // a lifeboat, side view: a small open boat; sail: a lug sail on a short mast (the boat that crossed to South Georgia)
  lifeboat({ sail = true, wood = "#7a5636", wood2 = "#5a3d24", canvas = "#e7dcc2" } = {}) {
    return wrap(520, 360, `
      ${sail ? `<path d="M250 300 V30" stroke="${wood2}" stroke-width="9" stroke-linecap="round"/><path d="M236 70 L392 30" stroke="${wood2}" stroke-width="6" stroke-linecap="round"/><path d="M240 74 L388 36 L420 262 L256 262 Z" fill="${canvas}" stroke="#b9ad91" stroke-width="3"/>` : ""}
      <path d="M30 262 Q260 290 500 252 L470 318 Q300 352 70 330 Z" fill="${wood}" stroke="${wood2}" stroke-width="4"/>
      <path d="M32 266 Q260 294 498 256" stroke="#c9a77a" stroke-width="6" fill="none"/>`);
  },

  // a city bus (about 12 m): the scale everybody knows
  bus({ body = "#e2a52a", dark = "#24313a" } = {}) {
    let win = ""; for (let i = 0; i < 8; i++) win += `<rect x="${96 + i * 122}" y="58" width="96" height="78" rx="8" fill="${dark}"/>`;
    return wrap(1200, 330, `
      <rect x="20" y="30" width="1160" height="240" rx="30" fill="url(#bs)" stroke="#a87414" stroke-width="5"/>${win}
      <rect x="20" y="176" width="1160" height="16" fill="#c08516"/>
      <circle cx="230" cy="272" r="48" fill="${dark}"/><circle cx="230" cy="272" r="18" fill="#7f8c93"/>
      <circle cx="960" cy="272" r="48" fill="${dark}"/><circle cx="960" cy="272" r="18" fill="#7f8c93"/>`,
      shade("bs", body, "#c98e18"));
  },

  // a canvas tent on the ice
  tent({ c = "#e8dcc0", c2 = "#bfb08c" } = {}) {
    return wrap(300, 200, `<path d="M20 186 L150 26 L280 186 Z" fill="url(#tn)" stroke="${c2}" stroke-width="4"/><path d="M150 26 L150 186" stroke="${c2}" stroke-width="3"/><path d="M128 186 L150 120 L172 186Z" fill="#3b3a33"/>`,
      shade("tn", c, c2, 1, 0));
  },

  // a heavy cruiser, side view, bow to the right (1940s: two funnels, a tall bridge tower, triple turrets fore and aft).
  // waterline at 0.72 of the height. tone: the paint (a dark navy grey by default)
  cruiser({ grey = "#5d6872", dark = "#3c454d", light = "#8a96a0", deck = "#6f7a83" } = {}) {
    const turret = (x, dir) => `<g transform="translate(${x} 0)"><rect x="-34" y="212" width="68" height="34" rx="9" fill="${grey}" stroke="${dark}" stroke-width="3"/>
      ${[0, 1, 2].map((k) => `<rect x="${dir > 0 ? 26 : -96}" y="${218 + k * 8}" width="70" height="5" rx="2" fill="${dark}"/>`).join("")}</g>`;
    return wrap(1200, 420, `
      <g stroke="#2b3238" stroke-width="2" opacity=".8" fill="none"><path d="M842 40 L1040 236 M842 40 L620 226 M560 120 L330 240"/></g>
      <path d="M842 250 V40 M560 250 V112" stroke="${dark}" stroke-width="8" stroke-linecap="round"/>
      <path d="M820 70 H866 M832 52 H852 M545 132 H578" stroke="${dark}" stroke-width="5" stroke-linecap="round"/>
      <path d="M780 250 L784 150 L806 132 L870 132 L884 150 L888 250 Z" fill="${light}" stroke="${dark}" stroke-width="3"/>
      <rect x="794" y="104" width="78" height="32" rx="5" fill="${light}" stroke="${dark}" stroke-width="3"/>
      <rect x="802" y="112" width="62" height="7" fill="${dark}" opacity=".7"/>
      <path d="M700 250 L706 150 L740 150 L748 250 Z M612 250 L620 160 L652 160 L660 250 Z" fill="${grey}" stroke="${dark}" stroke-width="3"/>
      <rect x="704" y="146" width="38" height="10" fill="${dark}"/><rect x="618" y="156" width="36" height="10" fill="${dark}"/>
      <path d="M520 250 L526 176 L600 176 L606 250 Z" fill="${light}" stroke="${dark}" stroke-width="3"/>
      ${turret(950, 1)}${turret(1036, 1)}${turret(292, -1)}
      <path d="M30 252 L1168 228 L1130 300 L1090 334 Q600 350 80 326 L44 296 Z" fill="url(#cr)" stroke="#262d33" stroke-width="4"/>
      <path d="M32 255 L1166 231" stroke="${deck}" stroke-width="6"/>`,
      shade("cr", grey, "#2f373e"));
  },

  // the same cruiser on the sea floor: broken, the bridge tower down, sea life on it; the hull number goes on as a plate
  cruiserWreck({ seed = 5 } = {}) {
    const R = rng(seed); let life = "";
    for (let i = 0; i < 80; i++) { const x = 90 + R() * 1000, y = 250 + R() * 80; life += `<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="${(1.5 + R() * 4).toFixed(1)}" fill="${R() < 0.75 ? "#d8e4e0" : "#e6a68c"}" opacity="${(0.3 + R() * 0.5).toFixed(2)}"/>`; }
    return wrap(1200, 420, `
      <path d="M842 250 L812 140" stroke="#4a5650" stroke-width="10" stroke-linecap="round"/>
      <path d="M780 250 L800 186 L872 196 L884 250 Z" fill="#56635e" stroke="#36423e" stroke-width="3"/>
      <path d="M612 250 L620 196 L652 196 L660 250 Z" fill="#4e5b56" stroke="#36423e" stroke-width="3"/>
      <rect x="914" y="214" width="70" height="34" rx="9" fill="#56635e"/><rect x="250" y="216" width="70" height="32" rx="9" fill="#56635e"/>
      <path d="M30 252 L1168 228 L1130 300 L1090 334 Q600 350 80 326 L44 296 Z" fill="url(#cw)" stroke="#1c2624" stroke-width="4"/>
      <path d="M32 255 L1166 231" stroke="#8e9b92" stroke-width="5" opacity=".75"/>
      <path d="M420 330 L440 300 L470 334 Z M700 338 L712 316 L736 340 Z" fill="#26302e"/>
      ${life}`,
      shade("cw", "#4a5753", "#232d2c"));
  },

  // a man in the water in a life jacket: head and jacket above the surface, the rest below (waterline 0.42)
  floater({ jacket = "#c9a24a", jacket2 = "#9c7a2c", skin = "#d9a883", hair = "#3b2b20", body = "#2f4d57", seed = 1 } = {}) {
    const R = rng(seed), tilt = (R() - 0.5) * 16;
    return wrap(200, 320, `<g transform="rotate(${tilt.toFixed(1)} 100 134)">
      <path d="M70 150 Q60 230 74 300 M128 150 Q140 230 124 300" stroke="${body}" stroke-width="26" stroke-linecap="round" fill="none" opacity=".55"/>
      <path d="M58 150 Q30 190 22 236 M142 150 Q170 190 178 236" stroke="${body}" stroke-width="20" stroke-linecap="round" fill="none" opacity=".5"/>
      <path d="M52 110 Q100 92 148 110 L150 170 Q100 182 50 170 Z" fill="url(#lj)" stroke="${jacket2}" stroke-width="4"/>
      <path d="M100 104 V174" stroke="${jacket2}" stroke-width="4"/>
      <circle cx="100" cy="72" r="34" fill="${skin}" stroke="#a87a5c" stroke-width="3"/>
      <path d="M66 66 Q70 34 100 36 Q132 36 134 64 Q118 50 100 52 Q80 52 66 66 Z" fill="${hair}"/>
      <circle cx="112" cy="74" r="3.4" fill="#1d1d1d"/><circle cx="90" cy="74" r="3.4" fill="#1d1d1d"/></g>`,
      shade("lj", jacket, jacket2));
  },

  // an oceanic whitetip, side view, facing right: long rounded fins with white tips
  shark({ body = "#6d7477", belly = "#d9dcd6", tip = "#f2f2ee" } = {}) {
    return wrap(1000, 380, `
      <path d="M560 150 Q600 40 640 30 Q660 40 650 150 Z" fill="${body}" stroke="#41494c" stroke-width="3"/>
      <path d="M626 34 Q640 28 652 40 L646 70 Q630 52 622 46 Z" fill="${tip}"/>
      <path d="M520 220 Q470 330 380 372 Q470 360 590 236 Z" fill="${body}" stroke="#41494c" stroke-width="3"/>
      <path d="M388 368 Q420 356 452 340 L466 352 Q430 366 388 372 Z" fill="${tip}"/>
      <path d="M40 120 L150 186 L40 290 L90 190 Z" fill="${body}" stroke="#41494c" stroke-width="3"/>
      <path d="M140 190 Q420 96 760 150 Q900 172 960 200 Q900 236 760 244 Q420 268 140 196 Z" fill="url(#sk)" stroke="#41494c" stroke-width="3"/>
      <path d="M300 214 Q560 252 900 214 Q760 240 560 246 Q400 244 300 214 Z" fill="${belly}" opacity=".9"/>
      <circle cx="880" cy="190" r="6" fill="#151515"/>
      <path d="M800 196 L806 220 M818 194 L824 220 M836 194 L842 218" stroke="#41494c" stroke-width="3" stroke-linecap="round"/>`,
      shade("sk", "#7b8386", "#5a6164"));
  },

  // a light cone (a search vehicle's lamp), for the deep: pointing right, fading out
  lamp({ color = "190,235,240" } = {}) {
    return wrap(1000, 500, `<path d="M0 238 L1000 40 L1000 460 L0 262 Z" fill="url(#lp)"/>`,
      `<linearGradient id="lp" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="rgb(${color})" stop-opacity=".30"/><stop offset=".55" stop-color="rgb(${color})" stop-opacity=".09"/><stop offset="1" stop-color="rgb(${color})" stop-opacity="0"/></linearGradient>`);
  },

  // small inline icons for HTML panels (pills, grids): a person, a check, a cross
  icon(kind, { c = "#f2f6f6", size = 34 } = {}) {
    if (kind === "person") return `<svg width="${size * 0.7}" height="${size}" viewBox="0 0 70 100"><circle cx="35" cy="20" r="16" fill="${c}"/><path d="M10 100 V58 Q10 40 35 40 Q60 40 60 58 V100 Z" fill="${c}"/></svg>`;
    if (kind === "check") return `<svg width="${size}" height="${size}" viewBox="0 0 40 40"><circle cx="20" cy="20" r="19" fill="#3fbf6a"/><path d="M11 21 l6 6 l12 -13" stroke="#fff" stroke-width="4.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    if (kind === "cross") return `<svg width="${size}" height="${size}" viewBox="0 0 40 40"><circle cx="20" cy="20" r="19" fill="#e8473b"/><path d="M13 13 l14 14 M27 13 l-14 14" stroke="#fff" stroke-width="4.5" stroke-linecap="round"/></svg>`;
    return "";
  },
};
