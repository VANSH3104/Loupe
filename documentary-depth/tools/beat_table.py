#!/usr/bin/env python3
"""beat_table.py <film> — the beat table, written BEFORE the build: one row per narration line, its time on the film's clock,
the one hero on screen and the words on screen (script.json "hero" / "on_screen"), and the moments that hang on it
(beats.json). Writes films/<film>/BEAT_TABLE.md. If a line has no hero yet, the table says so: that is a question to answer
before anything is built."""
import json, os, re, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if len(sys.argv) < 2: sys.exit(__doc__)
FD = os.path.join(ROOT, "films", sys.argv[1])
S = json.load(open(os.path.join(FD, "script.json"))); T = {l["id"]: l for l in json.load(open(os.path.join(FD, "timing.json")))["lines"]}
B = json.load(open(os.path.join(FD, "beats.json"))) if os.path.exists(os.path.join(FD, "beats.json")) else {"events": {}}
ev = {}
for n, v in B["events"].items():
    for s in (v if isinstance(v, list) else [v]):
        if isinstance(s, str): ev.setdefault(s.split(":")[0], []).append(n)
rows, open_q = [], 0
for L in S["lines"]:
    t = T[L["id"]]; t0 = t["at"] + t["words"][0]["s"]
    hero = L.get("hero") or "**? (no hero yet)**"; open_q += 0 if L.get("hero") else 1
    rows.append(f"| {int(t0 // 60)}:{t0 % 60:05.2f} | {L['text']} | {hero} | {L.get('on_screen', '—')} | {', '.join(sorted(set(ev.get(L['id'], [])))) or '—'} |")
md = [f"# {S.get('title', sys.argv[1])} — beat table", "", "One camera over one world, no cuts. One hero per line; everything else dims. Every phrase on",
      "screen once. Every moment lands on the narrator's measured word.", "",
      "| time | narration | the one hero | on screen | moments |", "|---|---|---|---|---|"] + rows
if open_q: md += ["", f"{open_q} line(s) without a hero: decide them before you build."]
open(os.path.join(FD, "BEAT_TABLE.md"), "w").write("\n".join(md) + "\n"); print(f"→ films/{sys.argv[1]}/BEAT_TABLE.md ({len(rows)} beats, {open_q} open)")
