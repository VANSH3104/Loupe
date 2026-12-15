#!/usr/bin/env python3
"""link.py <film> — make films/<film>/film renderable by HyperFrames: copies the engine (documentary.js, launch.js, kit.js,
Three.js, GSAP) into film/assets/vendor/, the fonts into film/assets/fonts/, the film's own data (timing.json,
_world/*.json) and files (assets/: photographs, documents' images) into film/assets/, writes the HyperFrames scaffold if
missing, and index.html from index.tpl. render.sh and snap.sh run it for you."""
import json, os, shutil, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); ENGINE = os.path.join(ROOT, "engine")
if len(sys.argv) < 2: sys.exit(__doc__)
PROJ = os.path.join(ROOT, "films", sys.argv[1]); FILM = os.path.join(PROJ, "film"); A = os.path.join(FILM, "assets"); V = os.path.join(A, "vendor")
if not os.path.exists(os.path.join(ENGINE, "vendor", "three", "three.module.js")): sys.exit("engine/vendor is missing: run  bash setup.sh  once")
for d in (V, os.path.join(A, "fonts"), os.path.join(FILM, "renders")): os.makedirs(d, exist_ok=True)
shutil.copytree(os.path.join(ENGINE, "vendor"), V, dirs_exist_ok=True)
for f in ("documentary.js", "launch.js", "kit.js", "depth.js", "figures.js"): shutil.copy2(os.path.join(ENGINE, f), os.path.join(V, f))
for f in os.listdir(os.path.join(ENGINE, "fonts")): shutil.copy2(os.path.join(ENGINE, "fonts", f), os.path.join(A, "fonts", f))
n = 0
for src in [os.path.join(PROJ, "timing.json")] + [os.path.join(PROJ, "_world", f) for f in sorted(os.listdir(os.path.join(PROJ, "_world"))) if f.endswith(".json")]:
    if os.path.exists(src): shutil.copy2(src, os.path.join(A, os.path.basename(src))); n += 1
if os.path.isdir(os.path.join(PROJ, "assets")):
    for f in sorted(os.listdir(os.path.join(PROJ, "assets"))):
        s = os.path.join(PROJ, "assets", f)
        if os.path.isfile(s) and not f.startswith("."): shutil.copy2(s, os.path.join(A, f)); n += 1
if not os.path.exists(os.path.join(FILM, "hyperframes.json")):
    json.dump({"$schema": "https://hyperframes.heygen.com/schema/hyperframes.json", "paths": {"assets": "assets"}, "media": {"autoProxy": True}},
              open(os.path.join(FILM, "hyperframes.json"), "w"), indent=2)
if not os.path.exists(os.path.join(FILM, "package.json")):
    json.dump({"name": sys.argv[1], "private": True, "type": "module"}, open(os.path.join(FILM, "package.json"), "w"), indent=2)
html = open(os.path.join(FILM, "index.tpl")).read(); ev = os.path.join(PROJ, "_world", "events.json")
if os.path.exists(ev):   # the page lasts exactly as long as the film's clock says (events.json "duration")
    import re; html = re.sub(r'data-duration="[^"]*"', f'data-duration="{json.load(open(ev))["duration"]}"', html)
open(os.path.join(FILM, "index.html"), "w").write(html)
print(f"linked films/{sys.argv[1]}/film: engine + fonts + {n} files of the film")
