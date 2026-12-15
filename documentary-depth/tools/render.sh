#!/bin/bash
# render.sh <film> [--draft]  — the film: link → render (one worker, every frame with motion blur) → the mix muxed in →
# films/<film>/out/<film>.mp4 + a contact sheet. --draft: 4 motion-blur samples instead of 8, for a quick full look.
# Only one render or snapshot at a time on a computer (renderlock.sh: first come, first served).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(dirname "$HERE")"; NAME="$1"; P="$ROOT/films/$NAME"; F="$P/film"
HF="$ROOT/runtime/node_modules/.bin/hyperframes"; [ -x "$HF" ] || { echo "run  bash setup.sh  first"; exit 1; }
PY="$ROOT/runtime/venv/bin/python3"
. "$HERE/renderlock.sh"; render_lock
python3 "$HERE/link.py" "$NAME"; cd "$F"
[ "${2:-}" = "--draft" ] && { sed -i.bak -e 's/samples: 8/samples: 4/' -e 's/maxSamples: [0-9]*/maxSamples: 8/' index.html; rm -f index.html.bak; }
T0=$(date +%s)
nice "$HF" render --workers 1 --quality delivery --output renders/raw.mp4 > renders/render.log 2>&1 || { tail -25 renders/render.log; exit 1; }
echo "rendered in $(( $(date +%s) - T0 )) s"
mkdir -p "$P/out"; OUT="$P/out/$NAME.mp4"; MIX="$P/audio/mix/mix.wav"
NF=$(ffprobe -v error -count_packets -select_streams v:0 -show_entries stream=nb_read_packets -of csv=p=0 renders/raw.mp4)
VDUR=$("$PY" -c "print(f'{$NF / 30:.6f}')")
VF="scale=out_color_matrix=bt709:out_range=tv,format=yuv420p"
if [ -f "$MIX" ]; then   # the mix is mono: it goes out on both speakers, padded to the picture's exact length
  ffmpeg -v error -y -i renders/raw.mp4 -i "$MIX" -map 0:v -map 1:a -vf "$VF" -c:v libx264 -preset slow -crf 18 -r 30 -color_primaries bt709 \
    -color_trc bt709 -colorspace bt709 -color_range tv -af "pan=stereo|c0=c0|c1=c0,apad=whole_dur=$VDUR" -c:a aac -b:a 256k -t "$VDUR" -movflags +faststart "$OUT"
else
  echo "no audio/mix/mix.wav yet (python3 tools/sound.py $NAME): rendering the picture alone"
  ffmpeg -v error -y -i renders/raw.mp4 -an -vf "$VF" -c:v libx264 -preset slow -crf 18 -r 30 -movflags +faststart "$OUT"
fi
OF=$(ffprobe -v error -count_packets -select_streams v:0 -show_entries stream=nb_read_packets -of csv=p=0 "$OUT")
[ "$OF" = "$NF" ] || { echo "FRAME COUNT: $OUT has $OF frames, the render $NF"; exit 1; }
TS=$("$PY" -c "d=$VDUR; print(' '.join(f'{d*(i+0.5)/18:.2f}' for i in range(18)))")
"$PY" "$HERE/sheet.py" "$OUT" "$P/out/$NAME-sheet.png" $TS --cols 6 --w 320 >/dev/null
echo "→ films/$NAME/out/$NAME.mp4 ($OF frames, ${VDUR} s)   sheet: films/$NAME/out/$NAME-sheet.png"
[ -f "$MIX" ] && ffmpeg -hide_banner -nostats -i "$OUT" -af ebur128=peak=true -f null - 2>&1 | grep -E "^\s+(I|Peak):" | tail -2 || true
