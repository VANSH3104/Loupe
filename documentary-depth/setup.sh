#!/bin/bash
# setup.sh — installs what the films need, inside this folder (runtime/ and engine/vendor/). Safe to run again. No account, no key.
#   bash setup.sh                    the renderer (HyperFrames + its headless Chrome), Three.js, GSAP, Python packages
#   bash setup.sh --voice            + the free local narrator: Kokoro v1.0 (about 340 MB, once)
#   bash setup.sh --align            + the word clock: wav2vec2-base-960h, quantized (95 MB, once), so every moment lands on its word
#   bash setup.sh --voice --align    both (what a first film needs)
#   bash setup.sh --check            checks only
# You need first: Node.js 20+, Python 3.10+, ffmpeg and ffprobe, curl. The script tells you which one is missing.
set -euo pipefail
HF_VERSION=0.8.137; THREE_VERSION=0.181.2; GSAP_VERSION=3.14.2; PUPPETEER_VERSION=24.10.0
ALIGN_SHA=cd5040c147381580ed73258143dd8e0c28e800a09e74ee42ee2b3e8cb4d760a3
HERE="$(cd "$(dirname "$0")" && pwd)"; RT="$HERE/runtime"; V="$HERE/engine/vendor"; VPY="$RT/venv/bin/python3"; HF="$RT/node_modules/.bin/hyperframes"
CHECK=0; VOICE=0; ALIGN=0
for a in "$@"; do case "$a" in --check) CHECK=1;; --voice) VOICE=1;; --align) ALIGN=1;; *) echo "unknown option $a"; exit 1;; esac; done
MISSING=0; ok() { printf '  ok    %s\n' "$*"; }; miss() { printf '  MISS  %s\n' "$*"; MISSING=$((MISSING + 1)); }
sha() { if command -v shasum >/dev/null 2>&1; then shasum -a 256 "$1" | cut -d' ' -f1; else sha256sum "$1" | cut -d' ' -f1; fi; }
pick_python() {   # a Python 3.10+ that can really build a venv (some installs lack ensurepip): each one is tested, not trusted
  local c; for c in python3.12 python3.11 python3.10 python3.13 python3 /usr/bin/python3; do
    command -v "$c" >/dev/null 2>&1 || continue
    "$c" -c 'import sys, ssl, venv, ensurepip; sys.exit(0 if sys.version_info >= (3, 10) else 1)' >/dev/null 2>&1 && { command -v "$c"; return 0; }
  done; return 1; }

echo "System"
if command -v node >/dev/null 2>&1 && [ "$(node -p 'process.versions.node.split(".")[0]')" -ge 20 ]; then ok "Node.js $(node -v)"; else miss "Node.js 20 or newer (nodejs.org)"; fi
command -v npm >/dev/null 2>&1 && ok "npm $(npm -v)" || miss "npm (comes with Node.js)"
BASEPY="$(pick_python || true)"
if [ -x "$VPY" ] && "$VPY" -m pip --version >/dev/null 2>&1; then ok "Python (runtime/venv)"; elif [ -n "$BASEPY" ]; then ok "$("$BASEPY" --version)"; else miss "Python 3.10 or newer with venv (python.org)"; fi
for t in ffmpeg ffprobe curl; do command -v "$t" >/dev/null 2>&1 && ok "$t" || miss "$t (macOS: brew install ffmpeg curl · Linux: apt install ffmpeg curl)"; done
[ "$MISSING" -gt 0 ] && { echo; echo "Install what is missing above, then run this again."; exit 1; }

if [ "$CHECK" = 0 ]; then
  echo; echo "Python packages → runtime/venv"; mkdir -p "$RT"
  if ! { [ -x "$VPY" ] && "$VPY" -m pip --version >/dev/null 2>&1; }; then rm -rf "$RT/venv"; "$BASEPY" -m venv "$RT/venv"; fi
  "$VPY" -m pip install --disable-pip-version-check --quiet "numpy>=1.24" "pillow>=10"
  echo "  numpy, pillow"
  echo; echo "HyperFrames $HF_VERSION, Three.js $THREE_VERSION, GSAP $GSAP_VERSION → runtime/node_modules"
  [ -f "$RT/package.json" ] || printf '{ "name": "documentary-film-runtime", "private": true }\n' > "$RT/package.json"
  npm install --prefix "$RT" --no-audit --no-fund --loglevel=error --save-exact "hyperframes@$HF_VERSION" "three@$THREE_VERSION" "gsap@$GSAP_VERSION" "puppeteer-core@$PUPPETEER_VERSION"
  N="$RT/node_modules"; mkdir -p "$V/three/addons/utils"
  cp "$N/three/build/three.module.js" "$N/three/build/three.core.js" "$N/three/LICENSE" "$V/three/"
  cp "$N/three/examples/jsm/utils/BufferGeometryUtils.js" "$V/three/addons/utils/"; cp "$N/gsap/dist/gsap.min.js" "$V/gsap.min.js"
  echo; echo "Headless Chrome for rendering (HyperFrames keeps it in your user cache)"; "$HF" browser ensure 2>&1 | tail -1
  if [ "$VOICE" = 1 ]; then
    echo; echo "The local narrator: Kokoro v1.0 → runtime/voice"
    "$VPY" -m pip install --disable-pip-version-check --quiet kokoro-onnx soundfile; mkdir -p "$RT/voice"
    for f in kokoro-v1.0.onnx voices-v1.0.bin; do [ -s "$RT/voice/$f" ] || curl -fL --progress-bar -o "$RT/voice/$f" "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/$f"; done
  fi
  if [ "$ALIGN" = 1 ]; then
    echo; echo "The word clock: wav2vec2-base-960h (quantized ONNX) → runtime/align"
    "$VPY" -m pip install --disable-pip-version-check --quiet onnxruntime; mkdir -p "$RT/align"
    H="https://huggingface.co/Xenova/wav2vec2-base-960h/resolve/main"
    [ -s "$RT/align/model_quantized.onnx" ] || curl -fL --progress-bar -o "$RT/align/model_quantized.onnx" "$H/onnx/model_quantized.onnx"
    [ -s "$RT/align/vocab.json" ] || curl -fsL -o "$RT/align/vocab.json" "$H/vocab.json"
    [ "$(sha "$RT/align/model_quantized.onnx")" = "$ALIGN_SHA" ] || { echo "  the model file is not the one this skill was tested with: delete runtime/align and run again"; exit 1; }
  fi
fi

echo; echo "Documentary film"
[ -x "$VPY" ] && "$VPY" -c 'import numpy, PIL' 2>/dev/null && ok "runtime/venv: numpy, pillow" || miss "runtime/venv (run bash setup.sh)"
[ -x "$HF" ] && "$HF" --version 2>/dev/null | grep -qx "$HF_VERSION" && ok "HyperFrames $HF_VERSION" || miss "HyperFrames $HF_VERSION (run bash setup.sh)"
[ -f "$V/three/three.module.js" ] && [ -f "$V/gsap.min.js" ] && ok "engine/vendor: Three.js, GSAP" || miss "engine/vendor (run bash setup.sh)"
[ -x "$HF" ] && "$HF" browser path >/dev/null 2>&1 && ok "headless Chrome" || miss "headless Chrome (run bash setup.sh)"
[ -s "$RT/voice/kokoro-v1.0.onnx" ] && "$VPY" -c 'import kokoro_onnx' 2>/dev/null && ok "Kokoro voice" || echo "  --    Kokoro voice not installed (bash setup.sh --voice), or use ElevenLabs with your own key"
[ -s "$RT/align/model_quantized.onnx" ] && "$VPY" -c 'import onnxruntime' 2>/dev/null && ok "word clock (aligner)" || echo "  --    word clock not installed (bash setup.sh --align): word times stay the voice engine's guess"
[ "$MISSING" -gt 0 ] && { echo; echo "Not ready: see the MISS lines."; exit 1; }
echo; echo "Ready. Next:  python3 tools/new_film.py <name>   (SKILL.md walks through a whole film)"
