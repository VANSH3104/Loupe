# renderlock.sh — ONE heavy render at a time on this Mac, FIRST COME, FIRST SERVED. Sourced, not run:
#   . "$HERE/renderlock.sh"; render_lock      # returns once this shell holds the lock; it is released when the shell exits
# render.sh and snap.sh take it, so two films (or two Claude sessions) never render or snapshot on top of each other: a 3D
# render uses the whole machine, and two at once can freeze a 16 GB Mac. The lock's path is shared with other HyperFrames render tools on purpose.
# Every waiting call takes a ticket in $Q and only the oldest LIVE ticket may take the lock, so nobody waits forever behind a
# queue that keeps re-asking. A ticket whose script is gone (killed, crashed) is dropped, and a lock whose owner is dead is
# cleared. RENDER_LOCK / RENDER_QUEUE override the paths (tests only).
render_lock() {
  LOCK="${RENDER_LOCK:-/tmp/launch-video-render.lock}"; Q="${RENDER_QUEUE:-/tmp/launch-video-render.queue}"
  mkdir -p "$Q"
  TICKET="$Q/$(perl -MTime::HiRes=time -e 'printf("%.6f", time)').$$"
  : > "$TICKET"; trap 'rm -f "$TICKET"' EXIT
  local said="" t owner
  while :; do
    for t in "$Q"/*; do [ -e "$t" ] || continue; ps -p "${t##*.}" -o args= 2>/dev/null | grep -Eq "render\.sh|snap\.sh" || rm -f "$t"; done
    [ -e "$TICKET" ] || : > "$TICKET"   # another tool's copy of this lock may drop a snap.sh ticket: keep our place
    if [ "$(ls "$Q" | head -1)" = "${TICKET##*/}" ]; then
      if mkdir "$LOCK" 2>/dev/null; then break; fi
      owner=$(cat "$LOCK/pid" 2>/dev/null || true)
      if [ -n "$owner" ] && ! kill -0 "$owner" 2>/dev/null; then rm -rf "$LOCK"; continue; fi
    fi
    [ -z "$said" ] && { echo "another render is running — waiting in line ($(ls "$Q" | wc -l | tr -d ' ') in the queue)…"; said=1; }
    sleep 0.5
  done
  echo $$ > "$LOCK/pid"; rm -f "$TICKET"; trap 'rm -rf "$LOCK"' EXIT
}
