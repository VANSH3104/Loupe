// film.js — THE FIRST FLIGHT (a 15-second test of the skill): New York to Paris, May 1927, over one real map.
import { documentary } from "./assets/vendor/documentary.js";

export async function film(stage, tl, OPT = {}) {
  const W = await documentary(stage, tl, OPT);
  const { E } = W;
  const NY = W.place("newyork"), PA = W.place("paris");

  W.year("1927", E.y1927, E.y1927_out);
  W.label("NEW YORK", NY, { win: [E.pilot_land - 0.8, E.flight[1] - 0.6] });
  W.dot(NY, { win: [E.pilot_land - 0.6, 1e9] });

  // the pilot and his plane land on "pilot"; his name types in on "takes off"
  const PH = W.off(NY, 0.62, -0.62);
  const photo = await W.print("lindbergh", "lindbergh_1927.jpg", { at: PH, w: 0.95, rot: -2.2, land: E.pilot_land, hero: [[E.pilot_land - 0.3, E.paper_land - 0.3]] });
  W.nameTag(photo, "CHARLES LINDBERGH, 25", E.name_tag, { size: 22, at: [0, -photo.h / 2 + 0.07] });
  W.leader({ x: PH.x - 0.25, y: PH.y + photo.h / 2 }, NY, E.pilot_land + 0.25);

  // the crossing, drawn while the narrator says it
  W.arc(NY, PA, { lift: 2.2, width: 2.6, opacity: 0.92 }).draw(E.flight[0], E.flight[1] - 0.1);
  W.label("PARIS", PA, { win: [E.paris - 0.4, 1e9] });
  W.dot(PA, { win: [E.flight[1] - 0.3, 1e9] });

  // the next morning's front page, typeset from its headline; red ink on the line as he says "Paris"
  const DC = W.off(PA, -0.95, -0.85), INK = W.PAL.ink;
  const html = W.page(920, 600, `
    <div style="display:flex;justify-content:space-between;font:400 20px 'Old Standard TT';letter-spacing:.08em;opacity:.8"><span>THE NEW YORK TIMES</span><span>SUNDAY, MAY 22, 1927</span></div>
    <div style="height:2px;background:${INK};opacity:.55;margin:10px 0 4px"></div><div style="height:1px;background:${INK};opacity:.4;margin-bottom:26px"></div>
    <div style="font:700 66px 'Old Standard TT';text-align:center;letter-spacing:.02em;line-height:1.1">LINDBERGH DOES IT!</div>
    <div style="font:700 40px 'Old Standard TT';text-align:center;margin-top:18px;white-space:nowrap"><span id="hours">TO PARIS IN 33½ HOURS</span></div>
    <div style="margin-top:26px">${W.greys(5, 1, 16, 11, 9)}</div>`, { padding: "48px 64px" });
  const paper = W.doc("times", html, { at: DC, wCss: 920, hCss: 600, rot: 1.5, land: E.paper_land, hero: [[E.paper_land - 0.3, E.duration]], layer: 1 });
  W.mark(paper, "#hours", "circle", E.circle[0], E.circle[1], { seed: 5, pad: 10 });

  W.endCard("THE FIRST FLIGHT", "Photograph: Library of Congress · Headline: The New York Times, May 22, 1927 (typeset) · Map: Natural Earth<br>Voice: Kokoro, on this computer · Drawn entirely in code", E.end_fade);

  // one move: high over the ocean → down to New York → the pilot → up and east along the arc → the front page → the words
  const K = W.locate(paper, "#hours"), MID = { x: (NY.x + PA.x) / 2, y: (NY.y + PA.y) / 2 };
  W.camera([
    [0, MID.x - 2.0, MID.y + 1.4, 17, 22, -3],
    [E.y1927_out, NY.x + 1.6, NY.y + 0.2, 6.0, 18, -2],
    [E.pilot_land + 0.3, PH.x, PH.y + 0.05, 1.7, 10, -0.5],
    [E.name_tag + 0.6, PH.x - 0.1, PH.y + 0.1, 2.4, 12, 0],          // the rise starts while the name types (a late rise is a whip)
    [(E.flight[0] + E.paper_land) / 2, MID.x, MID.y + 0.8, 10, 17, 1],
    [E.paper_land + 0.35, DC.x, DC.y + 0.05, 1.8, 10, 0],
    [E.circle[0] + 0.3, K.x + 0.1, K.y - 0.03, 1.35, 9, 0],
    [E.duration, K.x - 0.35, K.y + 0.12, 2.3, 12, 0],
  ]);
  return W.run();
}
