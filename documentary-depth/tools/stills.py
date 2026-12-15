#!/usr/bin/env python3
"""stills.py <film> — one full-size still per beat from the rendered film, at the moment its hero is fully on screen
(script.json "still": seconds after the line starts, default 1.2), named NN_<line id>.png in films/<film>/out/beats/.
Look at every one: a soft print means the camera is still moving there, a missing word means a mark came late."""
import json, os, subprocess, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if len(sys.argv) < 2: sys.exit(__doc__)
FD = os.path.join(ROOT, "films", sys.argv[1]); S = json.load(open(os.path.join(FD, "script.json")))
T = {l["id"]: l for l in json.load(open(os.path.join(FD, "timing.json")))["lines"]}; out = os.path.join(FD, "out", "beats"); os.makedirs(out, exist_ok=True)
for k, L in enumerate(S["lines"]):
    t = T[L["id"]]["at"] + T[L["id"]]["words"][0]["s"] + float(L.get("still", 1.2))
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{t:.3f}", "-i", os.path.join(FD, "out", f"{sys.argv[1]}.mp4"), "-frames:v", "1",
                    os.path.join(out, f"{k + 1:02d}_{L['id']}.png")], check=True)
print(f"→ films/{sys.argv[1]}/out/beats/: {len(S['lines'])} stills")
