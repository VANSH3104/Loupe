#!/bin/bash
# snap.sh <film> --probe  — the camera and the sound cues, read from the page (tools/probe.mjs), for camcheck.py and sound.py.
# snap.sh <film> t1,t2,…  — stills of the film at those seconds, without a render (~10–20 s). Look at them after every change
# to the framing, then render. Written to films/<film>/film/renders/snaps/. Waits its turn behind any render (renderlock.sh).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(dirname "$HERE")"; F="$ROOT/films/$1/film"; OUT="$F/renders/snaps"
HF="$ROOT/runtime/node_modules/.bin/hyperframes"; [ -x "$HF" ] || { echo "run  bash setup.sh  first"; exit 1; }
. "$HERE/renderlock.sh"; render_lock
python3 "$HERE/link.py" "$1" >/dev/null
if [ "$2" = "--probe" ]; then node "$HERE/probe.mjs" "$1"; exit; fi
rm -rf "$OUT"; mkdir -p "$OUT"; cd "$F"
"$HF" snapshot --at "$2" --no-end --describe false --timeout 120000 -o "$OUT" . > "$OUT/snap.log" 2>&1 || { tail -20 "$OUT/snap.log"; exit 1; }
ls "$OUT"/*.png
