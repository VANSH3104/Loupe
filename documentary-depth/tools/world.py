#!/usr/bin/env python3
"""world.py <film> — the film's world from real data: Natural Earth (public domain) land, lakes, coastline, country borders,
first-level borders (states, provinces) and rivers, cut to the story's box and simplified, plus the story's places.
Reads films/<film>/map.json:
  {"box": [west_lon, south_lat, east_lon, north_lat],     the part of the Earth the film can see (a little wider than needed)
   "places": {"newyork": [-73.97, 40.78], …},              lon, lat of every place the story names (look them up once)
   "detail": "10m"}                                        10m (sharp in close-ups, ~60 MB download once) or 50m (light)
Writes films/<film>/_world/world.json in the engine's units: Web Mercator, 0.25 world units per degree of longitude,
centred on the box. The Natural Earth files are downloaded once into runtime/naturalearth/."""
import _env  # noqa: F401
import json, math, os, sys, urllib.request
import numpy as np
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); NE = os.path.join(ROOT, "runtime", "naturalearth"); os.makedirs(NE, exist_ok=True)
if len(sys.argv) < 2: sys.exit(__doc__)
FD = os.path.join(ROOT, "films", sys.argv[1]); SPEC = json.load(open(os.path.join(FD, "map.json")))
W0, S0, E0, N0 = SPEC["box"]; DET = SPEC.get("detail", "10m")
K, LON0, LAT0 = 0.25, (W0 + E0) / 2, (S0 + N0) / 2
merc = lambda lat: math.degrees(math.log(math.tan(math.pi / 4 + math.radians(lat) / 2)))
Y0 = merc(LAT0)
def P(lon, lat): return ((lon - LON0) * K, (merc(max(-85, min(85, lat))) - Y0) * K)
X0, Y0b = P(W0, S0); X1, Y1b = P(E0, N0)
EPS = (0.008 if DET == "10m" else 0.03) * K
URL = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/{}.geojson"

def get(name):
    p = os.path.join(NE, name + ".geojson")
    if not os.path.exists(p):
        print(f"  downloading {name} (Natural Earth, public domain)…"); urllib.request.urlretrieve(URL.format(name), p + ".part"); os.replace(p + ".part", p)
    return json.load(open(p))["features"]

def dp(pts, eps):   # Douglas–Peucker, iterative
    n = len(pts)
    if n < 3: return pts
    keep = np.zeros(n, bool); keep[0] = keep[-1] = True; st = [(0, n - 1)]
    while st:
        a, b = st.pop()
        if b <= a + 1: continue
        A, B = pts[a], pts[b]; seg = B - A; L = np.hypot(*seg); q = pts[a + 1:b] - A
        d = np.abs(q[:, 0] * seg[1] - q[:, 1] * seg[0]) / L if L > 1e-12 else np.hypot(q[:, 0], q[:, 1])
        i = int(np.argmax(d))
        if d[i] > eps: m = a + 1 + i; keep[m] = True; st += [(a, m), (m, b)]
    return pts[keep]

def clip_poly(ring, x0, y0, x1, y1):   # Sutherland–Hodgman against the box
    def clip(pts, inside, inter):
        out = []
        for i in range(len(pts)):
            cur, prv = pts[i], pts[i - 1]
            if inside(cur):
                if not inside(prv): out.append(inter(prv, cur))
                out.append(cur)
            elif inside(prv): out.append(inter(prv, cur))
        return out
    ix = lambda xc: (lambda p, q: (xc, p[1] + (q[1] - p[1]) * (xc - p[0]) / (q[0] - p[0])))
    iy = lambda yc: (lambda p, q: (p[0] + (q[0] - p[0]) * (yc - p[1]) / (q[1] - p[1]), yc))
    pts = ring
    for inside, inter in ((lambda p: p[0] >= x0, ix(x0)), (lambda p: p[0] <= x1, ix(x1)), (lambda p: p[1] >= y0, iy(y0)), (lambda p: p[1] <= y1, iy(y1))):
        if not pts: break
        pts = clip(pts, inside, inter)
    return pts

def clip_line(pts, x0, y0, x1, y1):   # the parts of a polyline inside the box (Liang–Barsky per segment)
    parts, cur = [], []
    def lb(p, q):
        t0, t1 = 0.0, 1.0; dx, dy = q[0] - p[0], q[1] - p[1]
        for pp, qq in ((-dx, p[0] - x0), (dx, x1 - p[0]), (-dy, p[1] - y0), (dy, y1 - p[1])):
            if pp == 0:
                if qq < 0: return None
            else:
                t = qq / pp
                if pp < 0: t0 = max(t0, t)
                else: t1 = min(t1, t)
                if t0 > t1: return None
        return (p[0] + t0 * dx, p[1] + t0 * dy), (p[0] + t1 * dx, p[1] + t1 * dy), t0 > 0, t1 < 1
    for i in range(len(pts) - 1):
        r = lb(pts[i], pts[i + 1])
        if r is None:
            if len(cur) > 1: parts.append(cur)
            cur = []; continue
        a, b, cutA, cutB = r
        if not cur or cutA:
            if len(cur) > 1: parts.append(cur)
            cur = [a]
        cur.append(b)
        if cutB: parts.append(cur); cur = []
    if len(cur) > 1: parts.append(cur)
    return parts

def rings_of(g): return [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"] if g["type"] == "MultiPolygon" else []
def lines_of(g): return [g["coordinates"]] if g["type"] == "LineString" else g["coordinates"] if g["type"] == "MultiLineString" else []
R4 = lambda a: [round(float(v), 4) for v in np.asarray(a).ravel()]

def polys(feats, filt=lambda p: True, min_diag=0.06):
    out = []
    for f in feats:
        if not f.get("geometry") or not filt(f["properties"]): continue
        for poly in rings_of(f["geometry"]):
            rings = []
            for k, ring in enumerate(poly):
                pr = [P(lo, la) for lo, la in ring]; xs = [p[0] for p in pr]; ys = [p[1] for p in pr]
                out_box = max(xs) < X0 or min(xs) > X1 or max(ys) < Y0b or min(ys) > Y1b
                small = math.hypot(max(xs) - min(xs), max(ys) - min(ys)) < min_diag * K
                c = [] if out_box or small else clip_poly(pr, X0, Y0b, X1, Y1b)
                if len(c) < 3:
                    if k == 0: break
                    continue
                s = dp(np.array(c + [c[0]]), EPS)[:-1]
                if len(s) >= 3: rings.append(R4(s))
            if rings: out.append(rings)
    return out

def lines(feats, filt=lambda p: True, eps=EPS):
    out = []
    for f in feats:
        if not f.get("geometry") or not filt(f["properties"]): continue
        for ln in lines_of(f["geometry"]):
            for part in clip_line([P(lo, la) for lo, la in ln], X0, Y0b, X1, Y1b):
                s = dp(np.array(part), eps)
                if len(s) >= 2: out.append(R4(s))
    return out

d = DET
W = {"proj": {"K": K, "lon0": LON0, "lat0": LAT0, "box": [X0, Y0b, X1, Y1b], "lonlat_box": SPEC["box"]}}
W["land"] = polys(get(f"ne_{d}_land"))
W["lakes"] = polys(get(f"ne_{d}_lakes"), lambda p: (p.get("scalerank") or 9) <= 3, min_diag=0.4)
W["coast"] = lines(get(f"ne_{d}_coastline"))
W["borders"] = lines(get(f"ne_{d}_admin_0_boundary_lines_land"), eps=EPS * 1.5)
W["states"] = lines(get(f"ne_{d}_admin_1_states_provinces_lines"), eps=EPS * 1.5)
riv = get(f"ne_{d}_rivers_lake_centerlines")
W["rivers_major"] = lines(riv, lambda p: (p.get("scalerank") or 99) <= 5, eps=EPS * 1.5)
W["rivers_minor"] = lines(riv, lambda p: 6 <= (p.get("scalerank") or 99) <= 8, eps=EPS * 1.5)
if S0 < -55:   # the Antarctic: Natural Earth keeps the ice shelves apart from the land; they are drawn as land (white ice)
    try: W["ice"] = polys(get(f"ne_{d}_antarctic_ice_shelves_polys"))
    except Exception as e: print("  (no ice shelves:", e, ")")
W["places"] = {k: [round(v, 4) for v in P(lo, la)] for k, (lo, la) in SPEC.get("places", {}).items()}
os.makedirs(os.path.join(FD, "_world"), exist_ok=True)
out = os.path.join(FD, "_world", "world.json"); json.dump(W, open(out, "w"), separators=(",", ":"))
print(f"→ films/{sys.argv[1]}/_world/world.json ({os.path.getsize(out) / 1e6:.1f} MB): {len(W['land'])} land polygons, {len(W['coast'])} coast lines, "
      f"{len(W.get('ice', []))} ice shelves, {len(W['places'])} places, box {X1 - X0:.1f} × {Y1b - Y0b:.1f} world units")
