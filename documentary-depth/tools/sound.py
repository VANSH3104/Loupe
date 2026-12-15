#!/usr/bin/env python3
"""sound.py <film> [--music track.mp3] — the film's whole soundtrack, cued on the same clock as the picture:
  - the narration, each line at its place (timing.json);
  - every effect the picture asks for (films/<film>/film/renders/probe.json, written by  bash tools/snap.sh <film> --probe):
    a paper drop when a print lands, a stamp, a pen stroke while red ink draws, a key per typed letter, ticks while a number
    counts, a boom under each year — all synthesized here, nothing to license;
  - a whoosh on each fast camera move (its peak on the camera's measured top speed);
  - a quiet low drone under it all, or your own music with --music (a track you have the licence for), ducked under the voice.
Master: −16 LUFS as heard (the same mono signal on both speakers), true peak ≤ −1 dBTP. Writes films/<film>/audio/mix/:
mix.wav, stem_voice.wav, stem_fx_music.wav (same gain: together they make the mix), cues.json (every sound as placed)."""
import _env  # noqa: F401
import json, os, re, subprocess, sys
import numpy as np
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); SR = 48000
A = sys.argv[1:]
if not A: sys.exit(__doc__)
FD = os.path.join(ROOT, "films", A[0]); MUSIC = A[A.index("--music") + 1] if "--music" in A else None
E = json.load(open(os.path.join(FD, "_world", "events.json"))); TM = json.load(open(os.path.join(FD, "timing.json")))
PR = os.path.join(FD, "film", "renders", "probe.json")
if not os.path.exists(PR): sys.exit(f"no probe yet: run  bash tools/snap.sh {A[0]} --probe")
PROBE = json.load(open(PR)); OUT = os.path.join(FD, "audio", "mix"); os.makedirs(OUT, exist_ok=True)
N = int(round(E["duration"] * SR)) + SR; rng = np.random.default_rng(7)

def pcm(p): return np.frombuffer(subprocess.run(["ffmpeg", "-v", "error", "-i", p, "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"], capture_output=True, check=True).stdout, np.float32).astype(np.float64)
def wav(p, x, codec="pcm_s24le"): subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "1", "-i", "-", "-c:a", codec, p], input=np.asarray(x, np.float32).tobytes(), check=True)
def lufs(p):   # loudness as heard: the mono mix on both speakers (+3 LU over a mono reading)
    e = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", p, "-af", "pan=stereo|c0=c0|c1=c0,ebur128=peak=true", "-f", "null", "-"], capture_output=True, text=True).stderr.split("Summary:")[-1]
    return float(re.search(r"I:\s+(-?[\d.]+) LUFS", e).group(1)), float(re.search(r"Peak:\s+(-?[\d.]+) dBFS", e).group(1))
def band(n, lo, hi, r=rng):
    X = np.fft.rfft(r.standard_normal(n)); f = np.fft.rfftfreq(n, 1 / SR); X[(f < lo) | (f > hi)] = 0; y = np.fft.irfft(X, n); return y / (np.max(np.abs(y)) + 1e-12)
def t_(n): return np.arange(n) / SR
def norm(x, peak_db=-6.0): return x / (np.max(np.abs(x)) + 1e-12) * 10 ** (peak_db / 20)
placed = []
def place(buf, x, at, gain_db, kind, what):
    i = int(round(at * SR)); placed.append({"t": round(at, 3), "kind": kind, "what": what, "gain_db": gain_db})
    if i >= len(buf) or i + len(x) <= 0: return
    a, b = max(0, i), min(len(buf), i + len(x)); buf[a:b] += x[a - i:b - i] * 10 ** (gain_db / 20)

# ── the sounds, synthesized ─────────────────────────────────────────────────────────────────────────────────────────
def paper_drop(seed):   # the air of the fall, then the slap of paper on a table; lands at +0.32 s
    r = np.random.default_rng(seed); n = int(0.75 * SR); x = np.zeros(n); land = int(0.32 * SR)
    x[:land] += band(land, 350 + r.uniform(0, 200), 2600, r) * np.sin(np.linspace(0, np.pi / 2, land)) ** 3 * 0.10
    m = n - land; tt = t_(m)
    body = band(m, 500 + r.uniform(-120, 160), 4800 + r.uniform(-600, 900), r) * np.exp(-tt / (0.038 + r.uniform(0, 0.02)))
    body[: int(0.003 * SR)] *= np.linspace(0, 1, int(0.003 * SR))
    x[land:] += body + np.sin(2 * np.pi * (92 - 30 * tt) * tt) * np.exp(-tt / 0.05) * 0.55 + band(m, 2800, 9500, r) * np.exp(-tt / 0.010) * 0.35
    return norm(x, -6), 0.32
def stamp_hit(seed):
    r = np.random.default_rng(seed); n = int(1.0 * SR); tt = t_(n)
    x = (np.sin(2 * np.pi * 57 * tt) * np.exp(-tt / 0.13) + 0.5 * np.sin(2 * np.pi * 114 * tt) * np.exp(-tt / 0.06)) * 0.9
    x = x + band(n, 180, 3200, r) * np.exp(-tt / 0.022) * 0.9 + band(n, 1800, 8500, r) * np.exp(-tt / 0.004) * 0.6
    ir = r.standard_normal(int(0.32 * SR)) * np.exp(-t_(int(0.32 * SR)) / 0.08); ir /= np.sum(np.abs(ir))
    return norm(x + np.convolve(x, ir)[:n] * 2.2, -3)
def pen(dur, seed):
    r = np.random.default_rng(seed); n = int((dur + 0.08) * SR); tt = t_(n)
    env = np.sin(np.clip(tt / dur, 0, 1) * np.pi) ** 0.6 * (tt < dur)
    rough = np.convolve(r.standard_normal(n), np.ones(int(0.012 * SR)) / int(0.012 * SR), "same"); rough = 0.6 + 0.4 * rough / (np.max(np.abs(rough)) + 1e-9)
    wob = 0.72 + 0.28 * np.sin(2 * np.pi * (11 + r.uniform(0, 6)) * tt + r.uniform(0, 6))
    return norm(band(n, 2300, 7600, r) * env * rough * wob + band(n, 600, 1800, r) * env * 0.18, -9)
def tick(seed, big=False):
    r = np.random.default_rng(seed); n = int(0.05 * SR); tt = t_(n)
    x = band(n, 1500, 6500, r) * np.exp(-tt / 0.0028) + np.sin(2 * np.pi * (2300 if not big else 1700) * tt) * np.exp(-tt / (0.004 if not big else 0.009)) * 0.4
    return norm(x, -6 if not big else -3)
def key(seed):
    r = np.random.default_rng(seed); n = int(0.07 * SR); tt = t_(n)
    return norm(band(n, 1100, 7000, r) * np.exp(-tt / 0.0032) + np.sin(2 * np.pi * (170 + r.uniform(-20, 30)) * tt) * np.exp(-tt / 0.018) * 0.45, -6)
def boom(seed):
    r = np.random.default_rng(seed); n = int(3.0 * SR); tt = t_(n)
    sub = np.sin(2 * np.pi * (47 - 9 * np.minimum(tt, 1.2)) * tt) * np.exp(-tt / 0.75)
    return norm(sub + band(n, 30, 280, r) * np.exp(-tt / 0.38) * 0.45 + band(n, 90, 1300, r) * np.exp(-tt / 0.035) * 0.35 + band(n, 2500, 9000, r) * np.exp(-tt / 0.6) * 0.035, -3)
def whoosh(seed, dur=1.1):   # filtered air that swells to its peak at 60 % of its length and falls away
    r = np.random.default_rng(seed); n = int(dur * SR); tt = t_(n); u = tt / dur
    env = np.where(u < 0.6, (u / 0.6) ** 2.2, np.exp(-(u - 0.6) / 0.12))
    lo, hi = band(n, 180, 1400, r), band(n, 1400, 7000, r)
    return norm(lo * env * 0.8 + hi * env * (0.25 + 0.6 * np.clip(u / 0.6, 0, 1)), -6), 0.6 * dur

# documentary-depth: the explainer's sounds, all soft (a pill pops, a check, a strike, a sonar ping, the hull, a dive, the surface)
def pop(seed):
    r = np.random.default_rng(seed); n = int(0.12 * SR); tt = t_(n)
    return norm(np.sin(2 * np.pi * (540 - 900 * tt) * tt) * np.exp(-tt / 0.022) + band(n, 900, 3000, r) * np.exp(-tt / 0.004) * 0.15, -6)
def check(seed):
    n = int(0.45 * SR); tt = t_(n); x = np.zeros(n)
    for f, d in ((660, 0.0), (990, 0.07)):
        i = int(d * SR); u = tt[: n - i]; x[i:] += np.sin(2 * np.pi * f * u) * np.exp(-u / 0.09) * (1 - np.exp(-u / 0.004))
    return norm(x, -6)
def strike(seed):
    r = np.random.default_rng(seed); n = int(0.26 * SR); tt = t_(n)
    return norm(band(n, 1400, 5200, r) * np.sin(np.clip(tt / 0.24, 0, 1) * np.pi) ** 1.5, -9)
def sonar(seed):
    r = np.random.default_rng(seed); n = int(1.6 * SR); tt = t_(n)
    x = np.sin(2 * np.pi * 1180 * tt) * np.exp(-tt / 0.32) * (1 - np.exp(-tt / 0.006))
    ir = r.standard_normal(int(0.9 * SR)) * np.exp(-t_(int(0.9 * SR)) / 0.25); ir /= np.sum(np.abs(ir))
    return norm(x + np.convolve(x, ir)[:n] * 3.0, -6)
def creak(seed):
    r = np.random.default_rng(seed); n = int(1.8 * SR); tt = t_(n)
    f = 74 + 18 * np.sin(2 * np.pi * 0.7 * tt) + 9 * np.sin(2 * np.pi * 3.1 * tt + 1)
    saw = 2 * ((np.cumsum(f) / SR) % 1) - 1
    X = np.fft.rfft(saw); fr = np.fft.rfftfreq(n, 1 / SR); X[(fr < 60) | (fr > 900)] = 0; saw = np.fft.irfft(X, n)
    env = np.sin(np.clip(tt / 1.8, 0, 1) * np.pi) ** 0.8 * (0.6 + 0.4 * np.abs(np.sin(2 * np.pi * 5.3 * tt)))
    return norm(saw * env + band(n, 120, 700, r) * env * 0.3, -6)
def bubbles(n, r, k=26):
    x = np.zeros(n)
    for _ in range(k):
        i = int(r.uniform(0, n - 0.08 * SR)); m = int(0.06 * SR); u = t_(m); f0 = r.uniform(380, 1300)
        x[i:i + m] += np.sin(2 * np.pi * (f0 + 900 * u) * u) * np.exp(-u / 0.02) * r.uniform(0.3, 1)
    return x
def dive(seed):
    r = np.random.default_rng(seed); n = int(2.4 * SR); tt = t_(n); env = np.sin(np.clip(tt / 2.4, 0, 1) * np.pi) ** 1.2
    return norm(band(n, 35, 320, r) * env + bubbles(n, r) * 0.22 * env, -6)
def splash(seed):
    r = np.random.default_rng(seed); n = int(0.9 * SR); tt = t_(n)
    return norm(band(n, 300, 6000, r) * np.exp(-tt / 0.12) * (1 - np.exp(-tt / 0.01)) + bubbles(n, r, 18) * 0.3, -6)

# ── place them ──────────────────────────────────────────────────────────────────────────────────────────────────────
fx = np.zeros(N)
for k, c in enumerate(PROBE.get("cues", [])):
    t, kind = c["t"], c["kind"]
    if kind == "paper_drop": x, lead = paper_drop(100 + k); place(fx, x, t - lead, -19.5, kind, c["what"])
    elif kind == "stamp": place(fx, stamp_hit(7 + k), t, -11.5, kind, c["what"])
    elif kind == "pen": place(fx, pen(c.get("dur", 0.6), 20 + k), t, -21.5, kind, c["what"])
    elif kind == "type": place(fx, key(200 + k), t, -29, kind, c["what"])
    elif kind == "tick" and c.get("soft"): place(fx, pop(60 + k), t, -32, kind, c["what"])
    elif kind == "tick": place(fx, tick(60 + k, c.get("last", False)), t, -20 if c.get("last") else -27, kind, c["what"])
    elif kind == "boom": place(fx, boom(300 + k), t - 0.04, -21 if c.get("soft") else -17, kind, c["what"])
    elif kind == "pop": place(fx, pop(500 + k), t, -27, kind, c["what"])
    elif kind == "check": place(fx, check(600 + k), t, -27, kind, c["what"])
    elif kind == "strike": place(fx, strike(700 + k), t, -27, kind, c["what"])
    elif kind == "sonar": place(fx, sonar(800 + k), t, -25, kind, c["what"])
    elif kind == "creak": place(fx, creak(900 + k), t, -21, kind, c["what"])
    elif kind == "dive": place(fx, dive(1000 + k), t - 0.6, -21 if c.get("soft") else -18, kind, c["what"])
    elif kind == "splash": place(fx, splash(1100 + k), t - 0.05, -22, kind, c["what"])
# whooshes: on the camera's own fast moves (speed peaks ≥ 0.6 frame widths a second), measured from the probe
R = np.array(PROBE["rows"]); ct, cx, cy, cd = R[:, 0], R[:, 4], R[:, 5], R[:, 6]; kk = 15
sm = lambda a: np.convolve(np.pad(a, kk, mode="edge"), np.ones(kk) / kk, mode="same")[kk:-kk]
v = np.hypot(np.hypot(np.gradient(sm(cx), ct), np.gradient(sm(cy), ct)) / (1.0196 * cd), np.gradient(sm(np.log(cd)), ct))
if R.shape[1] > 9:   # documentary-depth: dives and tilts count as camera moves
    v = np.hypot(v, np.hypot(np.gradient(sm(R[:, 8]), ct) / (1.0196 * cd), np.gradient(sm(np.radians(R[:, 9])), ct) / 0.993))
for i in range(8, len(v) - 8):
    if v[i] >= 0.6 and v[i] == v[i - 8:i + 9].max():
        x, pk = whoosh(400 + i); place(fx, x, ct[i] - pk, -20 if v[i] < 1.0 else -17, "whoosh", f"camera at {v[i] * 100:.0f} % of the frame a second")
# the voice
voice = np.zeros(N)
for L in TM["lines"]:
    x = pcm(os.path.join(FD, "audio", "vo", f"{L['id']}.wav")); i = int(round(L["at"] * SR)); voice[i:i + len(x)] += x[:max(0, N - i)]
# the words stay on top: inside every spoken word (its measured span, timing.json), the effects are held 12 dB under that
# word's own level; they dip fast and come back over 0.15 s, so a boom on a year still lands, under the year
FR = 100; hop = SR // FR; nF = N // hop; cap = np.full(nF, np.inf)
for L in TM["lines"]:
    for w in L["words"]:
        a0, b0 = int((L["at"] + w["s"]) * SR), int((L["at"] + w["e"]) * SR)
        lv = np.sqrt(np.mean(voice[a0:b0] ** 2)) * 10 ** (-12 / 20) if b0 > a0 else np.inf
        cap[max(0, a0 // hop - 2): b0 // hop + 3] = np.minimum(cap[max(0, a0 // hop - 2): b0 // hop + 3], lv)
ef = np.sqrt(np.mean(fx[: nF * hop].reshape(nF, hop) ** 2, axis=1)); ef = np.maximum(ef, np.convolve(ef, np.ones(5) / 5, "same"))
gF = np.minimum(1.0, cap / (ef + 1e-12))
gF = np.array([gF[max(0, i - 2): i + 3].min() for i in range(nF)]); gF = np.convolve(gF, np.ones(7) / 7, "same")
fx = fx * np.interp(np.arange(N) / hop, np.arange(nF), gF)
tt = t_(N); fade = np.clip(tt / 2.0, 0, 1) * np.clip((E["end_fade"] + 2.4 - tt) / 2.4, 0, 1)
env = np.convolve(np.abs(voice), np.ones(int(0.25 * SR)) / int(0.25 * SR), "same"); speech = np.clip(env / (np.percentile(env[env > 0], 60) if np.any(env > 0) else 1), 0, 1)
duck = np.convolve(speech, np.ones(int(0.4 * SR)) / int(0.4 * SR), "same")
if MUSIC:   # your track, from the start, under the voice (−10 dB more while he speaks)
    m = pcm(MUSIC); bed = np.zeros(N); bed[:min(N, len(m))] = m[:N]; bed = bed / (np.sqrt(np.mean(bed[bed != 0] ** 2)) + 1e-9) * 10 ** (-24 / 20)
else:       # a quiet drone: low fifths drifting, a breath of air
    bed = sum(np.sin(2 * np.pi * f * tt + 3 * np.sin(2 * np.pi * 0.05 * tt + f)) * a for f, a in ((55, 1.0), (82.4, 0.6), (110.0, 0.35), (164.8, 0.12)))
    bed = bed * (0.8 + 0.2 * np.sin(2 * np.pi * 0.11 * tt)) + np.convolve(rng.standard_normal(N), np.ones(48) / 48, "same") * 0.25
    bed = bed / (np.sqrt(np.mean(bed ** 2)) + 1e-9) * 10 ** (-33 / 20)
if R.shape[1] > 9 and np.any(R[:, 3] < 0):   # documentary-depth: under the surface
    under = np.clip(np.interp(tt, R[:, 0], -R[:, 3]) / 0.25, 0, 1); under = np.convolve(under, np.ones(int(0.2 * SR)) / int(0.2 * SR), "same")
    k = int(0.004 * SR); muff = np.convolve(bed, np.ones(k) / k, "same")
    hum = band(N, 28, 140) * 0.9 + np.sin(2 * np.pi * 41 * tt) * 0.5; hum = hum / (np.sqrt(np.mean(hum ** 2)) + 1e-9) * np.sqrt(np.mean(bed ** 2)) * 1.3
    bed = bed * (1 - under) + (muff * 1.0 + hum * 0.55) * under
music = bed * fade * 10 ** (-14 * duck / 20)   # 14 dB under the voice: a line's soft last word stays on top
# ── the master: −16 LUFS as heard, ≤ −1 dBTP ─────────────────────────────────────────────────────────────────────────
mix = voice + fx + music; tmp = os.path.join(OUT, "_pre.wav"); g = 1.0
for _ in range(4):
    wav(tmp, mix * g, "pcm_f32le")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", tmp, "-af", f"aresample={SR * 4},alimiter=limit={10 ** (-1.4 / 20):.4f}:attack=1.5:release=60:level=0,aresample={SR}",
                    "-c:a", "pcm_s24le", os.path.join(OUT, "mix.wav")], check=True)
    I, _ = lufs(os.path.join(OUT, "mix.wav"))
    if abs(I + 16.0) <= 0.15: break
    g *= 10 ** ((-16.0 - I) / 20)
os.remove(tmp)
wav(os.path.join(OUT, "stem_voice.wav"), voice * g, "pcm_f32le"); wav(os.path.join(OUT, "stem_fx_music.wav"), (fx + music) * g, "pcm_f32le")
json.dump(sorted(placed, key=lambda c: c["t"]), open(os.path.join(OUT, "cues.json"), "w"), indent=1)
I, P = lufs(os.path.join(OUT, "mix.wav"))
print(f"→ films/{A[0]}/audio/mix/mix.wav  {I:.1f} LUFS as heard, true peak {P:.1f} dBTP · {len(placed)} sounds placed · stems beside it")
