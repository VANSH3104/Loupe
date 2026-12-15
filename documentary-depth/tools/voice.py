#!/usr/bin/env python3
"""voice.py <film> [--engine kokoro|elevenlabs] [--voice NAME] [--speed 0.95]
Reads films/<film>/script.json line by line into films/<film>/audio/vo/<id>.wav and places the lines on the film's clock:
films/<film>/timing.json = {"lines": [{id, text, at, dur, words: [{w, s, e}]}]}. A line starts `gap` seconds after the previous
one ends (script.json: "start" for the first line, "gap" per line, default 0.45 s).
  kokoro      free and local (bash setup.sh --voice, once). Sounds less natural than a paid voice; fine for a first film.
  elevenlabs  your own key in the ELEVENLABS_API_KEY environment variable (never paste a key into a file). Their free plan is
              non-commercial and needs attribution: subscribe before you make the audio for a film you will monetise.
Word times from either engine are only a first guess: run tools/align.py next, it measures them on the audio."""
import _env  # noqa: F401
import argparse, base64, json, os, subprocess, sys, urllib.request, wave
import numpy as np
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ap = argparse.ArgumentParser(); ap.add_argument("film"); ap.add_argument("--engine", default=None); ap.add_argument("--voice", default=None)
ap.add_argument("--speed", type=float, default=None); A = ap.parse_args()
FD = os.path.join(ROOT, "films", A.film); VO = os.path.join(FD, "audio", "vo"); os.makedirs(VO, exist_ok=True)
S = json.load(open(os.path.join(FD, "script.json"))); SR = 48000
engine = A.engine or S.get("engine", "kokoro")

def wr(p, x):
    with wave.open(p, "w") as f: f.setnchannels(1); f.setsampwidth(2); f.setframerate(SR); f.writeframes((np.clip(x, -1, 1) * 32767).astype(np.int16).tobytes())
def rs(x, sr): return np.interp(np.arange(0, len(x) * SR / sr), np.arange(len(x)) * SR / sr, x) if sr != SR else x
def trim(x, th=10 ** (-50 / 20)):   # cut the silence the engine leaves around a line, keep 40 ms each side
    on = np.where(np.abs(x) > th)[0]
    if not len(on): return x
    a, b = max(0, on[0] - int(0.04 * SR)), min(len(x), on[-1] + int(0.04 * SR)); return x[a:b]
def spread(text, dur):              # a first guess at the word times: by length (align.py replaces them)
    ws = text.split(); W = [len(w) + 2 for w in ws]; tot = sum(W); t = 0.03; L = []; span = max(0.1, dur - 0.1)
    for w, k in zip(ws, W): d = span * k / tot; L.append({"w": w, "s": round(t, 3), "e": round(t + d, 3)}); t += d
    return L

out = []
if engine == "kokoro":
    M = os.path.join(ROOT, "runtime", "voice")
    if not os.path.exists(os.path.join(M, "kokoro-v1.0.onnx")): sys.exit("no voice model yet: run  bash setup.sh --voice")
    from kokoro_onnx import Kokoro
    K = Kokoro(os.path.join(M, "kokoro-v1.0.onnx"), os.path.join(M, "voices-v1.0.bin"))
    voice, speed = A.voice or S.get("voice", "am_michael"), A.speed or S.get("speed", 0.95)
    for L in S["lines"]:
        x, sr = K.create(L["text"], voice=voice, speed=speed, lang="en-us"); x = trim(rs(np.asarray(x, float), sr))
        wr(os.path.join(VO, f"{L['id']}.wav"), x); d = len(x) / SR
        out.append({"id": L["id"], "text": L["text"], "dur": round(d, 3), "words": spread(L["text"], d)}); print(f"{L['id']:10s} {d:5.2f} s  {L['text'][:70]}")
    tag = f"kokoro v1.0, voice {voice}, speed {speed}"
elif engine == "elevenlabs":
    key = os.environ.get("ELEVENLABS_API_KEY", "").strip()
    if not key: sys.exit("set ELEVENLABS_API_KEY in your shell first (your own key, from elevenlabs.io); never write it into a file")
    vid = A.voice or S.get("eleven_voice", "nPczCjzI2devNBz1zQrb")       # "Brian", a narrator voice in ElevenLabs' library
    model = S.get("eleven_model", "eleven_multilingual_v2")
    for L in S["lines"]:
        body = {"text": L["text"], "model_id": model, "voice_settings": {"stability": 0.5, "similarity_boost": 0.8, "style": 0.2}}
        req = urllib.request.Request(f"https://api.elevenlabs.io/v1/text-to-speech/{vid}/with-timestamps?output_format=mp3_44100_128",
                                     data=json.dumps(body).encode(), headers={"xi-api-key": key, "Content-Type": "application/json"})
        r = json.load(urllib.request.urlopen(req, timeout=300)); mp3 = os.path.join(VO, f"{L['id']}.mp3"); open(mp3, "wb").write(base64.b64decode(r["audio_base64"]))
        raw = subprocess.run(["ffmpeg", "-v", "error", "-i", mp3, "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"], capture_output=True, check=True).stdout; os.remove(mp3)
        x = trim(np.frombuffer(raw, np.float32).astype(float)); wr(os.path.join(VO, f"{L['id']}.wav"), x); d = len(x) / SR
        out.append({"id": L["id"], "text": L["text"], "dur": round(d, 3), "words": spread(L["text"], d)}); print(f"{L['id']:10s} {d:5.2f} s  {L['text'][:70]}")
    tag = f"elevenlabs {model}, voice {vid}"
else:
    sys.exit("--engine kokoro or --engine elevenlabs")

t = float(S.get("start", 1.0))       # the first line starts here: the opening needs a moment before the first word
for L, o in zip(S["lines"], out):
    o["at"] = round(t, 3); t += o["dur"] + float(L.get("gap", 0.45))
json.dump({"engine": tag, "lines": out}, open(os.path.join(FD, "timing.json"), "w"), indent=1)
print(f"→ films/{A.film}/timing.json  ({len(out)} lines, the voice ends at {out[-1]['at'] + out[-1]['dur']:.2f} s). Next: python3 tools/align.py {A.film}")
