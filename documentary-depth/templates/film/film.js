// film.js — your film, written with engine/documentary.js. One camera over one real map; every moment is an event from
// beats.json (tied to the narrator's words), never a raw second. Replace the [brackets]; keep the shape:
//   the year → a photograph lands on its place → a line draws across the map → a document lands, its key line circled.
// Look at stills after every change:  bash tools/snap.sh <film> 2,5,8   (SKILL.md, step 7).
import { documentary } from "./assets/vendor/documentary.js";

export async function film(stage, tl, OPT = {}) {
  const W = await documentary(stage, tl, OPT);
  const { E } = W;
  const FROM = W.place("from"), TO = W.place("to");          // map.json "places", projected by tools/world.py

  // the year, spaced wide over the map
  W.year("[1927]", E.year, E.year_out);
  W.label("[FROM]", FROM, { win: [E.print_land - 0.6, E.route[1]] });
  W.dot(FROM, { win: [E.print_land - 0.4, 1e9] });

  // a photograph falls onto its place, hero (lit, everything else dims) until the next one lands; its name is typed on
  const PH = W.off(FROM, 0.55, -0.55);
  const photo = await W.print("photo", "print.jpg", { at: PH, w: 0.85, rot: -2.0, land: E.print_land, hero: [[E.print_land - 0.3, E.doc_land - 0.2]] });
  W.nameTag(photo, "[THEIR NAME]", E.name_tag, { size: 22, at: [0, -photo.h / 2 + 0.07] });   // inside the print: below it, it leaves the frame
  W.leader({ x: PH.x - 0.2, y: PH.y + photo.h / 2 }, FROM, E.print_land + 0.25);

  // the journey: a dashed arc drawn across the map while the narrator says it
  W.arc(FROM, TO).draw(E.route[0], E.route[1], "power1.inOut");
  W.label("[TO]", TO, { win: [E.route[1] - 0.6, 1e9] });
  W.dot(TO, { win: [E.route[1] - 0.3, 1e9] });

  // a document, typeset from the real text (only the line that matters is real words; the rest are grey bars)
  const DC = W.off(TO, -0.95, -0.75);
  const html = W.page(920, 640, `
    <div style="font:700 26px 'Old Standard TT';text-align:center;letter-spacing:.06em">[THE HEADLINE OR TITLE, AS PRINTED]</div>
    <div style="height:1px;background:${W.PAL.ink};opacity:.4;margin:16px 0 26px"></div>
    ${W.greys(2, 1, 18, 11, 3)}
    <div style="font:400 30px 'Old Standard TT';line-height:1.5;white-space:nowrap"><span id="key">[the key line, word for word]</span></div>
    ${W.greys(4, 1, 18, 11, 4)}`, { padding: "56px 70px" });
  const page = W.doc("page", html, { at: DC, wCss: 920, hCss: 640, rot: 1.4, land: E.doc_land, hero: [[E.doc_land - 0.3, E.duration]], layer: 1 });
  W.mark(page, "#key", "circle", E.circle[0], E.circle[1], { seed: 3, pad: 10 });
  W.stamp("[THE NUMBER]", E.stamp, { on: page, dx: 0.1, dy: -0.18, rot: -7 });

  W.endCard("[TITLE]", "[Photograph: the archive] · Map: Natural Earth · Voice: [Kokoro / ElevenLabs] · Drawn entirely in code", E.end_fade);

  // the camera: [t, x, y, distance, tilt°, yaw°]. High and wide for the year, close on what speaks, wide again to travel.
  const K = W.locate(page, "#key");
  W.camera([
    [0, (FROM.x + TO.x) / 2, (FROM.y + TO.y) / 2 + 1.5, 16, 22, -3],
    [E.year_out, FROM.x + 1.2, FROM.y + 0.3, 6.5, 18, -2],
    [E.print_land + 0.3, PH.x - 0.05, PH.y + 0.05, 1.6, 10, -0.5],
    [E.name_tag + 0.6, PH.x - 0.1, PH.y + 0.1, 2.4, 12, 0],          // rise while the name types: a late rise is a whip
    [(E.route[0] + E.doc_land) / 2, (FROM.x + TO.x) / 2, (FROM.y + TO.y) / 2 + 0.8, 10, 17, 1],
    [E.doc_land + 0.35, DC.x, DC.y + 0.05, 1.7, 10, 0],
    [E.circle[0] + 0.3, K.x + 0.1, K.y - 0.03, 1.3, 9, 0],
    [E.duration, K.x - 0.3, K.y + 0.1, 2.2, 12, 0],
  ]);
  return W.run();
}
