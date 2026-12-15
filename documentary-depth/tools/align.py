#!/usr/bin/env python3
"""align.py <film> — when each word is REALLY spoken, measured on the audio (needs  bash setup.sh --align  once).
Text-to-speech engines report word times that can be wrong by more than half a second (ElevenLabs has put "President."
inside the silence after the word; Kokoro gives no word times at all), and every print, circle and sound in the film lands
on these times. So the script itself is forced-aligned to each line's audio: wav2vec2-base-960h gives 20 ms letter
probabilities, a CTC Viterbi finds when each letter of the script is spoken (it cannot drop or re-spell a word, as a
transcript can). Then the corrections that matched the spectrograms of a real film:
  - 30 ms earlier (CTC fires a little into the first sound);
  - a start that follows a pause or a stop closure (p, t, k…) within 120 ms snaps to where the sound comes back;
  - a word that opens on a hiss (s, f, z, sh, th, soft c) starts where the hiss starts (CTC fires at its END);
  - a line's first word starts where its speech starts.
Each line's last word keeps its end (the film's length stays put). Writes films/<film>/timing.json (the engine's version is
kept as timing_tts.json the first time) and prints the words that moved most. Numbers in the script must be written as
words ("nineteen twenty-seven"), which is also how a voice should be given them."""
import _env  # noqa: F401
import json, os, re, shutil, subprocess, sys
import numpy as np
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); M = os.path.join(ROOT, "runtime", "align")
if len(sys.argv) < 2: sys.exit(__doc__)
FD = os.path.join(ROOT, "films", sys.argv[1])
if not os.path.exists(os.path.join(M, "model_quantized.onnx")): sys.exit("no aligner yet: run  bash setup.sh --align")
import onnxruntime as ort
VOC = json.load(open(os.path.join(M, "vocab.json"))); BLANK, SEP = VOC["<pad>"], VOC["|"]
sess = ort.InferenceSession(os.path.join(M, "model_quantized.onnx"), providers=["CPUExecutionProvider"]); IN = sess.get_inputs()[0].name
SR, FR, LEAD, SNAP, HOP = 16000, 0.02, 0.03, 0.12, 0.005
SPELL = {"U.S.": "U S", "U.K.": "U K", "&": "AND"}

def letters(word):
    w = SPELL.get(word.strip(".,;:?!…\"'"), word).upper().replace("-", " ").replace("’", "'")
    return [re.sub(r"[^A-Z']", "", p) for p in w.split() if re.sub(r"[^A-Z']", "", p)]

def viterbi(lp, tok):
    z = [BLANK]
    for k in tok: z += [k, BLANK]
    S, N = len(z), lp.shape[0]; D = np.full((N, S), -1e30); B = np.zeros((N, S), np.int32)
    D[0, 0] = lp[0, z[0]]; D[0, 1] = lp[0, z[1]]
    for t in range(1, N):
        for s in range(S):
            best, arg = D[t - 1, s], s
            if s >= 1 and D[t - 1, s - 1] > best: best, arg = D[t - 1, s - 1], s - 1
            if s >= 2 and z[s] != BLANK and z[s] != z[s - 2] and D[t - 1, s - 2] > best: best, arg = D[t - 1, s - 2], s - 2
            D[t, s] = best + lp[t, z[s]]; B[t, s] = arg
    s = S - 1 if D[N - 1, S - 1] >= D[N - 1, S - 2] else S - 2; path = [0] * N
    for t in range(N - 1, -1, -1): path[t] = s; s = B[t, s]
    first, last = {}, {}
    for t, s in enumerate(path):
        if z[s] != BLANK: j = (s - 1) // 2; first.setdefault(j, t); last[j] = t
    return first, last

tim = os.path.join(FD, "timing.json"); tts = os.path.join(FD, "timing_tts.json")
if not os.path.exists(tts): shutil.copy2(tim, tts)
T = json.load(open(tts)); moves = []
for L in T["lines"]:
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", os.path.join(FD, "audio", "vo", f"{L['id']}.wav"), "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"],
                         capture_output=True, check=True).stdout
    x = np.frombuffer(raw, np.float32).astype(np.float64)
    xin = ((x - x.mean()) / np.sqrt(x.var() + 1e-7))[None, :].astype(np.float32)
    lg = sess.run(None, {IN: xin})[0][0]; lp = lg - lg.max(1, keepdims=True); lp = lp - np.log(np.exp(lp).sum(1, keepdims=True))
    tok, owner = [], []
    for k, w in enumerate(L["words"]):
        for part in letters(w["w"]):
            if tok: tok.append(SEP); owner.append(-1)
            for ch in part: tok.append(VOC[ch]); owner.append(k)
    first, last = viterbi(lp, tok)
    # the audio's own landmarks: quiet frames (pauses, stop closures) and hiss frames (s, f, sh…)
    n = int(0.010 * SR); h = int(HOP * SR); win = np.hanning(n); fr = np.fft.rfftfreq(n, 1 / SR)
    P = np.array([np.abs(np.fft.rfft(x[i:i + n] * win)) ** 2 for i in range(0, len(x) - n, h)])
    db = 10 * np.log10(P.sum(1) + 1e-12); db -= db.max(); quiet = db < -38
    fric = (P[:, fr >= 3500].sum(1) > 0.6 * P[:, (fr >= 80) & (fr <= 1200)].sum(1)) & ~quiet
    on = np.where(~quiet)[0]; speech0 = on[0] * HOP if len(on) else 0.0
    nw = len(L["words"]); new = []
    for k, w in enumerate(L["words"]):
        js = [j for j, o in enumerate(owner) if o == k and j in first]
        c = min(first[j] for j in js) * FR if js else (new[-1] + 0.1 if new else 0.0)
        if k == 0: s = speech0
        else:
            s = c - LEAD; i1 = int(round(c / HOP)); i0 = max(0, int(round((c - SNAP) / HOP)))
            q = [i for i in range(i0, min(i1 + 1, len(quiet))) if quiet[i]]
            if q: s = (q[-1] + 1) * HOP
            wl = w["w"].lower()
            if wl[:1] in "sfz" or wl[:2] in ("sh", "th", "ce", "ci", "cy"):
                j = min(i1, len(fric) - 1)
                while j > i1 - 12 and j > 0 and not fric[j]: j -= 1
                if fric[j]:
                    lo = max(0, i1 - int(0.25 / HOP))
                    while j - 1 >= lo and fric[j - 1]: j -= 1
                    s = min(s, j * HOP)
            s = max(s, new[-1] + 0.04 if new else 0.0)
        new.append(round(s, 3))
    for k, w in enumerate(L["words"]):
        js = [j for j, o in enumerate(owner) if o == k and j in last]
        e_ctc = (max(last[j] for j in js) + 1) * FR if js else new[k] + 0.2
        e = w["e"] if k == nw - 1 else round(max(new[k] + 0.04, min(e_ctc, new[k + 1] - 0.01)), 3)
        moves.append((round(new[k] - w["s"], 3), L["id"], w["w"])); w["s"], w["e"] = new[k], max(e, new[k] + 0.04)
T["engine"] = T.get("engine", "") + " · word starts measured on the audio (tools/align.py)"
json.dump(T, open(tim, "w"), indent=1)
moves.sort(key=lambda m: -abs(m[0]))
print(f"→ films/{sys.argv[1]}/timing.json: {len(moves)} words measured. Moved most: " + ", ".join(f"{w} ({lid}) {d:+.2f} s" for d, lid, w in moves[:6]))
