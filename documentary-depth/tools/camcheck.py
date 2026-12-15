#!/usr/bin/env python3
"""camcheck.py <film> — the camera, measured (after  bash tools/snap.sh <film> --probe): how fast the picture moves, in frame
widths a second (pan and zoom together, smoothed over half a second so the handheld doesn't count). Flags DEAD STOPS (under
0.5 % of the frame a second for more than 0.3 s: the camera looks frozen) and WHIPS (faster than 1.8 frames a second, or a
sudden change of speed): fix those keys before you render."""
import _env  # noqa: F401
import json, os, sys
import numpy as np
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if len(sys.argv) < 2: sys.exit(__doc__)
D = json.load(open(os.path.join(ROOT, "films", sys.argv[1], "film", "renders", "probe.json"))); E = D["E"]; R = np.array(D["rows"])
t, tx, ty, dist = R[:, 0], R[:, 4], R[:, 5], R[:, 6]; k = 15
sm = lambda a: np.convolve(np.pad(a, k, mode="edge"), np.ones(k) / k, mode="same")[k:-k]
vx, vy, vz = np.gradient(sm(tx), t), np.gradient(sm(ty), t), np.gradient(sm(np.log(dist)), t)
# documentary-depth: a dive (the target's depth, tz) and a tilt (map view ↔ side view) move the picture too
vd = np.gradient(sm(R[:, 8]), t) / (1.0196 * dist) if R.shape[1] > 8 else 0 * t
vt = np.gradient(sm(np.radians(R[:, 9])), t) / 0.993 if R.shape[1] > 9 else 0 * t
speed = np.hypot(np.hypot(np.hypot(vx, vy) / (1.0196 * dist), vz), np.hypot(vd, vt))
acc = np.linalg.norm(np.gradient(np.vstack([vx / (1.0196 * dist), vy / (1.0196 * dist), vz]).T, t, axis=0), axis=1)
ok = (t > 0.6) & (t < E.get("end_fade", t[-1]))
slow, runs, s0 = (speed < 0.005) & ok, [], None
for i, f in enumerate(slow):
    if f and s0 is None: s0 = i
    if (not f or i == len(slow) - 1) and s0 is not None:
        if (i - s0) / 30 > 0.3: runs.append((t[s0], t[i - 1]))
        s0 = None
fast = [(t[i], speed[i]) for i in range(1, len(t) - 1) if ok[i] and speed[i] > 1.8 and speed[i] >= speed[i - 1] and speed[i] >= speed[i + 1]]
jerk = [(t[i], acc[i]) for i in np.argsort(-acc * ok)[:3]]
print(f"speed: median {np.median(speed[ok]) * 100:.0f} %/s, slowest {speed[ok].min() * 100:.1f} %/s, fastest {speed[ok].max() * 100:.0f} %/s")
print("dead stops:", ", ".join(f"{a:.1f}–{b:.1f} s" for a, b in runs) or "none")
print("whips (> 180 %/s):", ", ".join(f"{a:.1f} s ({v * 100:.0f} %/s)" for a, v in fast) or "none")
print("sharpest changes of speed:", ", ".join(f"{a:.2f} s ({v:.1f})" for a, v in jerk), "(above ~4 looks like a jolt)")
sys.exit(1 if runs or fast else 0)
