#!/usr/bin/env python3
"""events.py <film> — every moment of the film, in seconds, from the narrator's measured word times. ONE source of truth: the
film (assets/events.json), the sound (tools/sound.py) and the beat table read it, so moving a word moves everything with it.
films/<film>/beats.json:  {"events": {"name": spec, …}, "tail": 2.4, "hold": 2.8}
  spec "l2:pilot"        the moment the word "pilot" starts in line l2 (first occurrence; "pilot#2" for the second)
       "l2:window>"      the moment it ends              "l2:^" / "l2:$"   the line's start / end
       "l2:pilot+0.3"    plus or minus seconds            ["l2:no", "l2:window>"]   a span (two moments)
  Raw seconds work too, but a number that isn't tied to a word drifts the day the voice changes.
Added for you: speech_end (the last word), end_fade (= speech_end + tail), credits (+0.7), duration (credits + hold)."""
import json, os, re, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if len(sys.argv) < 2: sys.exit(__doc__)
FD = os.path.join(ROOT, "films", sys.argv[1])
T = json.load(open(os.path.join(FD, "timing.json"))); B = json.load(open(os.path.join(FD, "beats.json")))
L = {l["id"]: l for l in T["lines"]}; norm = lambda s: re.sub(r"[^a-z0-9']", "", s.lower())
def at(spec):
    if isinstance(spec, (int, float)): return float(spec)
    m = re.fullmatch(r"([\w-]+):([^+\-]+?)(>?)([+-][\d.]+)?", spec.replace(" ", ""))
    if not m: sys.exit(f"bad event spec {spec!r}")
    lid, word, end, d = m.group(1), m.group(2), m.group(3), float(m.group(4) or 0)
    if lid not in L: sys.exit(f"{spec}: no line {lid!r} in timing.json")
    l = L[lid]
    if word == "^": return round(l["at"] + l["words"][0]["s"] + d, 3)
    if word == "$": return round(l["at"] + l["words"][-1]["e"] + d, 3)
    k = 0
    if "#" in word: word, k = word.split("#"); k = int(k) - 1
    hits = [w for w in l["words"] if norm(w["w"]) == norm(word)]
    if len(hits) <= k: sys.exit(f"{spec}: no word {word!r} in {lid}: {[w['w'] for w in l['words']]}")
    return round(l["at"] + (hits[k]["e"] if end else hits[k]["s"]) + d, 3)
E = {n: [at(s) for s in v] if isinstance(v, list) else at(v) for n, v in B["events"].items()}
last = T["lines"][-1]; E["speech_end"] = round(last["at"] + last["words"][-1]["e"], 3)
E["end_fade"] = round(E["speech_end"] + B.get("tail", 2.4), 3); E["credits"] = round(E["end_fade"] + 0.7, 3)
E["duration"] = round(E["credits"] + B.get("hold", 2.8), 2)
os.makedirs(os.path.join(FD, "_world"), exist_ok=True); json.dump(E, open(os.path.join(FD, "_world", "events.json"), "w"), indent=1)
print(f"→ films/{sys.argv[1]}/_world/events.json: {len(E)} events, film {E['duration']} s")
