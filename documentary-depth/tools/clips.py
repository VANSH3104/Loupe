#!/usr/bin/env python3
"""clips.py <film> — real footage for the film (documentary-depth). Reads films/<film>/clips.json:
  {"clips": [{"id": "whitetip", "src": "assets/clips_src/whitetip.ogv", "start": 0.0, "dur": 6.0,
              "fps": 24, "w": 768, "crop": "iw:ih*0.8:0:0", "gray": false, "eq": "contrast=1.05"}]}
and cuts every clip into frame sheets (JPEG atlases, at most 8192 px a side) that the engine plays frame by frame, exactly on
the film's clock: films/<film>/assets/clip_<id>_<k>.jpg and clip_<id>.json. Keep a clip as long as it is on screen (it loops)
and as small as it is seen (w = 768 for a print, 960 for a clip the camera pushes into until it fills the frame).
Only footage you may use: public domain (U.S. government film, NOAA, old newsreels), CC0, CC BY (credit it), or a free stock
licence that allows commercial use (Pexels). Write each one's source and licence in assets/SOURCES.md."""
import _env  # noqa: F401
import json, math, os, shutil, subprocess, sys, tempfile
from PIL import Image
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if len(sys.argv) < 2: sys.exit(__doc__)
FD = os.path.join(ROOT, "films", sys.argv[1]); A = os.path.join(FD, "assets")
SPEC = json.load(open(os.path.join(FD, "clips.json")))["clips"]
only = sys.argv[2:]
for c in SPEC:
    if only and c["id"] not in only: continue
    src = os.path.join(FD, c["src"]); fps = c.get("fps", 24); w = c.get("w", 768)
    vf = ([f"crop={c['crop']}"] if c.get("crop") else []) + [f"scale={w}:-2:flags=lanczos", f"fps={fps}"]
    if c.get("eq"): vf.append(f"eq={c['eq']}")
    if c.get("gray"): vf.append("hue=s=0")
    tmp = tempfile.mkdtemp()
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", str(c.get("start", 0)), "-t", str(c["dur"]), "-i", src, "-vf", ",".join(vf),
                    "-q:v", "3", os.path.join(tmp, "f%05d.jpg")], check=True)
    frames = sorted(f for f in os.listdir(tmp) if f.endswith(".jpg"))
    if not frames: sys.exit(f"{c['id']}: no frames (check src, start, dur)")
    fw, fh = Image.open(os.path.join(tmp, frames[0])).size
    cols, rows = max(1, 8192 // fw), max(1, 8192 // fh); per = cols * rows
    n = len(frames); used_rows = math.ceil(min(n, per) / cols)
    for old in [f for f in os.listdir(A) if f.startswith(f"clip_{c['id']}_")]: os.remove(os.path.join(A, old))
    atlases = []
    for k in range(math.ceil(n / per)):
        chunk = frames[k * per:(k + 1) * per]; r = math.ceil(len(chunk) / cols)
        sheet = Image.new("RGB", (cols * fw, r * fh))
        for i, f in enumerate(chunk): sheet.paste(Image.open(os.path.join(tmp, f)), ((i % cols) * fw, (i // cols) * fh))
        name = f"clip_{c['id']}_{k}.jpg"; sheet.save(os.path.join(A, name), quality=86); atlases.append(name)
    shutil.rmtree(tmp)
    json.dump({"id": c["id"], "fps": fps, "n": n, "fw": fw, "fh": fh, "cols": cols, "per": per, "atlases": atlases},
              open(os.path.join(A, f"clip_{c['id']}.json"), "w"))
    mb = sum(os.path.getsize(os.path.join(A, a)) for a in atlases) / 1e6
    print(f"→ clip {c['id']}: {n} frames {fw}×{fh} at {fps} fps ({n / fps:.1f} s), {len(atlases)} sheet(s), {mb:.1f} MB")
