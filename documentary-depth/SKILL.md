---
name: documentary-depth
description: Makes a short documentary film entirely in code, on the user's own computer, in a merged style. It combines (1) the archive documentary (one continuous camera over one real Natural Earth map, real archive photographs dropped where the story happens, typeset documents with the key line circled in red on the narrator's word) with (2) the flat ocean-explainer look (a cross-section of the sea the camera tilts into and dives down, flat drawn figures like "you", ships, ice and wrecks, bold caps labels with green checks and red crosses, a "what would you do?" options card, size comparisons against a city bus, icon grids that count, and a depth gauge). It uses a free local narrator (Kokoro) or ElevenLabs and synthesized sound, and renders to MP4. Use when someone asks for a documentary-style film or explainer about a real event, especially one at sea, under the ice, in the deep, or with a "picture this, you're..." hook. Also use for "a history in 90 seconds", a map-and-archive story with a dive, a "why you'd never want to..." explainer with real history, "documentary depth", or "the merged documentary skill".
---

# Documentary depth

This is Amine's `documentary-film` skill (the map, the archive photographs, the red ink, the one camera that never cuts) merged with the flat ocean-explainer look: a slice of the sea standing up out of the map, flat cut-out figures, bold caps labels and a dive to the floor. The film still has one story, one world and one camera. Everything is real: the map, every photograph and every quote. Anything that has no photograph is drawn flat in code and credited as a drawing, never generated and passed off as a photograph. The person keeps three decisions: the story, the beat table and the final look.

Default length: **30 to 90 seconds, 6 to 20 narration lines.** A line takes about a minute of building.

Examples (read their `film/film.js` when you need one; do not edit them):
- `films/indianapolis/` — the merged style with real footage, 98 s: night in the water, Navy photographs, four clips pushed into full screen, the 1,195-men icon grid, the words of Congress circled, and a dive to 5,500 m.
- `films/endurance/` — the merged style, 89 s: it opens in the water (you on the ice, the ship sinking), rises onto the map for the story, and dives 3,008 m to the wreck at the end. It shows every new piece in use.
- `films/the-road-west/` — Amine's original 90-second archive film: map, prints, documents and red ink only.
- `films/first-flight/` — a 17-second minimal film.

## Before anything

```bash
bash setup.sh --check
```

If it fails, run `bash setup.sh --voice --align` (about 850 MB the first time). Everything installs inside this folder, in `runtime/` and `engine/vendor/`. `bash selftest.sh` then proves the install works: it snaps the Indianapolis film and renders the 17-second First Flight.

## The steps (the same stops as documentary-film)

1. **References.** Ask for the story and for a film whose look they like.
2. **The story, with sources: stop and show it.** Run `python3 tools/new_film.py <name>`, then write `STORY.md` (one row per line: the fact and its primary source) and `script.json` (short lines, numbers and years as words). A fact without a source is cut.
   - **The hook is in the second person** when the story allows it: "Picture this. You're standing on…" puts the viewer in the place before the history starts. Then the year, the facts and the map.
   - Give the viewer one **"what would you do?"** beat (the options card) at the turning point, and one **comparison** for a size nobody can picture (a boat against a city bus, a depth against a skyscraper).
3. **The voice.** Run `python3 tools/voice.py <name>`: Kokoro, free and local; am_michael is the default. `--engine elevenlabs` takes their own key.
4. **The word clock.** Run `python3 tools/align.py <name>` and never skip it.
5. **The real material: stop and ask.** Photographs go in `films/<name>/assets/` with `SOURCES.md` beside them, and every one must be public domain, CC0 or CC BY. Quotes are typeset word for word from the source. Then write `map.json` (box, places, `"detail": "10m"` for small islands) and run `python3 tools/world.py <name>`. A box south of 55° S also gets the Antarctic ice shelves, drawn white.
6. **The beat table: stop and show it.** Write `beats.json` (moments tied to words: `"l2:pilot"`, `"l2:pilot>"`, `"l2:$+0.5"`, `"l2:to#2"` for the second "to"). A hyphenated word is written without its hyphen: `"caird:sevenmeter"`, `"alive:twentyeight"`. Then run `python3 tools/events.py <name>` and `python3 tools/beat_table.py <name>`.
7. **Build the film.** Write `film/film.js` with the theme `depth` and the add-ons (below). Copy `templates/film/index.tpl`, which has Montserrat and the dark page. For the depth theme, set the page and Stage background to `#06161b`.
8. **Check every beat and the camera.** Use `bash tools/snap.sh <name> 2,5,8`, then `bash tools/snap.sh <name> --probe` and `python3 tools/camcheck.py <name>`. The check counts dives and tilts as camera moves too.
9. **Sound.** Run `python3 tools/sound.py <name>`, or add `--music track.mp3`. The new cues are synthesized here too, all soft: pop, check, strike, sonar, creak, dive and splash. While the lens is under the surface, the bed goes muffled and a deep hum comes in.
10. **Render: stop and show it.** Run `bash tools/render.sh <name>` (`--draft` first if unsure), then `python3 tools/stills.py <name>`.

## The film, in code

```js
import { documentary } from "./assets/vendor/documentary.js";
import { depth } from "./assets/vendor/depth.js";
import { FIG } from "./assets/vendor/figures.js";
const W = await documentary(stage, tl, { theme: "depth", ...OPT });   // teal sea, white ice and land, red ink
const D = depth(W);
```

Everything from documentary-film still works: `W.print`, `W.doc` + `W.mark`, `W.year`, `W.nameTag`, `W.line(...).draw`, `W.label`, `W.dot`, `W.bigNumber`, `W.stamp` and `W.endCard`. The new pieces:

| piece | what it is |
|---|---|
| `D.section({ at, width, depth, metres, sky: [[t0, t1]] })` | A vertical slice of the sea standing on the map at `at`, facing the camera. It has a sky (only in `sky` windows), light rays, marine snow, water that darkens with depth, and a floor. `S.pos(x, z, dy)` gives a point on the slice and `S.z(metres)` gives a depth. |
| `await D.cutout(FIG.x(), { section: S, x, z, dy, w, win, anchor, bob, add })` | A flat figure standing in the slice. `anchor` is `"waterline"` for things that float, `"bottom"` for things that stand and `"center"`. `add: true` makes it a light (a lamp's cone). `C.inner` is what you animate (rotation.z, position.y). |
| `FIG.person()`, `ship()`, `wreck()`, `floe()`, `lifeboat()`, `bus()`, `tent()`, `lamp()`, `icon()` | The figures, flat SVG. Add new ones in `engine/figures.js` the same way: flat fills, one shade, a darker outline, no text inside. |
| `D.pill(text, t0, t1, { icon: "check" \| "cross", tone: "red", sub, y })` | Bold caps in a dark box: the explainer's label. |
| `D.headline(text, t0, t1)` | Red caps with an underline that draws itself. |
| `D.options(title, items, t0, t1, steps)` | The "YOUR OPTIONS" card. Steps are `{ t, sel }`, `{ t, strike }` and `{ t, check }`. |
| `D.grid(n, t0, t1, { label, allGood })` | An icon grid that counts up, then turns green. |
| `D.ruler(S, x0, x1, z, text, t0, t1)`, `D.tag(S, x, z, text, t0, t1)` | A size bar or a label standing in the slice. |
| `D.gauge(S, t0, t1)` | The depth in metres, read from the camera, shown only while the lens is under the surface. |
| `D.brackets(at, t0, t1, { text })`, `D.sonar(at, t0, t1)` | Red tracking brackets and sonar pings on the map. |
| `D.corners()` | Viewfinder corners for the whole film. |
| `await D.clip(id, name, { at, w, land, hero, rate, loop, start })` | **Real footage** as a print. It lands, dims and is the hero like a photograph, and it plays frame-exactly on the film's clock. Prepare it first with `python3 tools/clips.py <film>` from `clips.json` (source, start, duration, fps, width). For a full-screen moment, push the camera in until the clip fills the frame: distance ≈ its width. |

**The camera** takes a 7th value, `tz`, the height of the point it looks at: `[t, x, y, distance, tilt°, yaw°, tz]`.
- **Tilt 90** is a side view, looking north along the map at the slice.
- **A dive** is tilt 90 with `tz` going down to `S.z(metres)`.
- **Rising out** of the water means tilt falling back to about 20 and `tz` back to 0. Endurance shows both, in its first 14 seconds and its last 12.

## Real footage (like the explainer channels)

The explainer channel we merged from cuts in real footage between its drawings. Here a clip is a print on the map, and the camera can push into it until it fills the screen, so the film still never cuts.
- **What you may use:**
  - public domain: U.S. Navy / National Archives film, NOAA, old newsreels such as the Navy's "Story of the Black Cats" (1945)
  - CC0
  - CC BY, credited on the clip's name tag and on the end card
  - Pexels, which is free for commercial use; its pages block scripts, so open them in the browser and take the `videos.pexels.com` file link
- **Never let a clip pretend to be the event.** A name tag says what the clip really shows ("A PBY CATALINA LANDING AT SEA · U.S. NAVY FILM, 1945"). Every clip goes in `assets/SOURCES.md` with its licence.
- **Keep clips short** (3–7 s, they loop) and small (`w` 640–768). Sources go in `assets/clips_src/`; that folder is not copied into the render.
- `films/indianapolis/` uses four clips (an oceanic whitetip, two Pexels shark clips and the 1945 PBY film) among Navy photographs, a typeset act of Congress and the drawn sea.

## Rules that make the merge work (learned on Endurance)

- **To see under the sea, the lens must be under the surface.** Use tilt 90 with `tz` slightly below 0. Once the lens is above the surface, the map is the sea: the slice's water hides itself and its sky fades out below a tilt of 78°. A white-teal flash marks each crossing, and `film.js` adds it from `W.camAt`.
- **Keep cut-outs within about 0.3 of the slice (`dy`).** Anything nearer than the focus goes soft and blurs over the type.
- **Type standing in the slice needs a box.** White caps vanish on the pale sky; `D.tag` has one.
- **Pills and headlines go top and bottom** (y ±400). The middle belongs to the hero.
- **Floating things anchor at their waterline.** Give the figure a `waterline` (a fraction from the top of the SVG). Floes are thin: freeboard is a few percent of their width.
- **One hero per line, every phrase on screen once, every moment on a word.** These are Amine's rules and they still hold. A drawn figure is never captioned as a photograph, and the end card says what was drawn.
- **Read your frames.** Snap the hook, every landing, every circle and the dive before rendering.
