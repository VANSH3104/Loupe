#!/usr/bin/env python3
"""new_film.py <name> — a new film folder, films/<name>/, from templates/: script.json (the narration), map.json (the box and
the places), beats.json (the moments, tied to words), STORY.md (facts with their sources), assets/ (your photographs and
SOURCES.md), film/index.tpl + film/film.js (the picture, written with engine/documentary.js). The template is a small film
that renders as it is: replace its story with yours, step by step (SKILL.md)."""
import os, shutil, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if len(sys.argv) < 2: sys.exit(__doc__)
dst = os.path.join(ROOT, "films", sys.argv[1])
if os.path.exists(dst): sys.exit(f"films/{sys.argv[1]} exists already")
shutil.copytree(os.path.join(ROOT, "templates"), dst)
print(f"→ films/{sys.argv[1]}/  next: write STORY.md and script.json, then  python3 tools/voice.py {sys.argv[1]}")
