#!/bin/bash
# selftest.sh — proves this install works, from the shipped examples only (no voice, no key, no internet).
#   1. setup.sh --check
#   2. four stills of the Indianapolis film: you in the water, the whitetip footage, the PBY film pushed full screen, the dive
#   3. the 17-second First Flight, start to finish: probe → sound → draft render → MP4 + contact sheet
# Ends with "SELFTEST PASSED" and the paths to look at. Takes 3 to 8 minutes.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; cd "$HERE"; PY="$HERE/runtime/venv/bin/python3"
echo "== 1/3  setup"; bash setup.sh --check >/dev/null || { bash setup.sh --check; echo "run  bash setup.sh  first"; exit 1; }
echo "   ok"

echo "== 2/3  Indianapolis stills (depth engine, footage, dive)"
bash tools/snap.sh indianapolis 3,48,67,88 >/dev/null
"$PY" - "$HERE/films/indianapolis/film/renders/snaps" <<'EOF'
import os, sys
from PIL import Image, ImageStat
d = sys.argv[1]; shots = sorted(f for f in os.listdir(d) if f.endswith(".png"))
if len(shots) < 4: sys.exit(f"   only {len(shots)} stills in {d}")
for f in shots:
    im = Image.open(os.path.join(d, f)).convert("L"); m = ImageStat.Stat(im).mean[0]; sd = ImageStat.Stat(im).stddev[0]
    if im.size != (1920, 1080) or sd < 6: sys.exit(f"   {f}: looks empty ({im.size}, mean {m:.0f}, spread {sd:.0f})")
    print(f"   ok  {f}  (mean {m:.0f}, spread {sd:.0f})")
EOF

echo "== 3/3  First Flight, full pipeline (draft render)"
bash tools/snap.sh first-flight --probe >/dev/null
"$PY" tools/sound.py first-flight >/dev/null
bash tools/render.sh first-flight --draft | tail -3
OUT="$HERE/films/first-flight/out/first-flight.mp4"
[ -s "$OUT" ] || { echo "   no $OUT"; exit 1; }
D=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$OUT"); A=$(ffprobe -v error -select_streams a -show_entries stream=codec_name -of csv=p=0 "$OUT")
"$PY" -c "import sys; d=float('$D'); sys.exit(0 if 12 < d < 25 else 1)" || { echo "   odd length: $D s"; exit 1; }
[ -n "$A" ] || { echo "   the MP4 has no sound"; exit 1; }
echo "   ok  $OUT ($D s, sound: $A)"
echo
echo "SELFTEST PASSED"
echo "Look at: films/indianapolis/film/renders/snaps/  and  films/first-flight/out/first-flight.mp4 (+ first-flight-sheet.png)"
