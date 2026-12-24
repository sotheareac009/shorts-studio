"""The music and the effects of a film, out of its plan.

  sound.py --plan plan.json --timing phrases.json --out dir

Writes music.wav, sfx.wav and hits.wav, the three the cartoon kit's mix.py puts under the voice. Run by a Python with
numpy and scipy. Everything is made here from nothing, so there is nobody's music in it.
"""
import argparse
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE); sys.path.insert(0, os.path.join(HERE, "..", "cartoon", "audio"))
import plan as P                                                 # noqa: E402
from dsp import ns, rng, place, fades, write_wav                 # noqa: E402
import instruments as I                                          # noqa: E402
import key_sfx as K                                              # noqa: E402
import sfx_gen as G                                              # noqa: E402

# Five notes to the octave, which is what a village tune is made of: (beat in seconds, root, scale, how full).
MOODS = {
    "playful": (0.27, 55, (0, 2, 4, 7, 9), 1.0), "calm": (0.42, 52, (0, 2, 4, 7, 9), 0.6),
    "tense": (0.34, 45, (0, 3, 5, 7, 10), 0.7), "sad": (0.5, 50, (0, 3, 5, 7, 10), 0.5), "proud": (0.3, 53, (0, 2, 4, 7, 9), 1.0),
}


def music(kind, length):
    """Sixteen beats of tune, made once and then laid end to end with small changes, so ten minutes is as quick as one."""
    beat, root, scale, full = MOODS.get(kind, MOODS["playful"]); r = rng(23); out = np.zeros((2, ns(length + 3)))
    chords = (0, 3, 4, 0) if len(scale) == 5 else (0, 0, 3, 4)
    note = lambda n: root + scale[n % 5] + 12*(n // 5)
    phrases = []
    for v in range(4):
        buf = np.zeros((2, ns(beat*32 + 2.5))); step = 5 + v
        for b in range(32):
            t = b*beat; ch = chords[(b//8) % 4]
            if b % 8 == 0: place(buf, I.pluck(I.m2f(note(ch) - 12), 0.75, r, dur=beat*6, bright=0.3), t)
            if b % 8 == 4: place(buf, I.pluck(I.m2f(note(ch + 2) - 12), 0.5, r, dur=beat*4, bright=0.3), t)
            if b % 4 == 2 and full > 0.65: place(buf, I.brush(0.34*full, r), t)
            if b % 8 == 6 and full > 0.8: place(buf, I.brush(0.2, r), t + beat/2)
            if b % 2 == 0 or r.random() < 0.35*full:
                step = int(max(3, min(11, step + r.integers(-2, 3))))
                if r.random() < 0.62 + 0.25*full: place(buf, I.vibes(I.m2f(note(step)), 0.42, r, dur=1.5) if v % 2 else I.pluck(I.m2f(note(step) + 12), 0.4, r, dur=1.0), t)
        phrases.append(buf)
    if kind in ("sad", "tense", "calm"):
        for b in phrases: place(b, I.pad([I.m2f(root - 12), I.m2f(root - 5), I.m2f(root)], beat*32, 0.32, r), 0)
    at = 0.0; n = 0
    while at < length: place(out, phrases[(0, 1, 0, 2, 3, 1)[n % 6]], at); at += beat*32; n += 1
    return fades(out[:, :ns(length)], 0.05, 1.2)


def effects(film, out):
    dur = film["duration"]; r = rng(5); cues = K.Cues(dur); cast = film["cast"]; seen = {}
    def key(t, make, size="mid", every=0.0):
        """`every` keeps a sound from coming round again before that many seconds are up."""
        name = make.__name__ if hasattr(make, "__name__") else str(make)
        if every and t - seen.get(name, -99) < every: return
        seen[name] = t; cues.key(max(0.0, min(dur - 0.05, t)), make(r) if callable(make) else make, size)
    def laugh(who):
        look = cast.get(who, {}); return "giggle" if look.get("build") == "kid" else "woman" if look.get("sex") == "woman" else "man"
    for s in film["shots"]:
        t0 = s["t0"]; long = s["t1"] - t0
        if s["n"]: cues.key(max(0.0, t0 - 0.1), G.whoosh(0.32, r, peak=0.2), "small")
        if s.get("weather") == "rain": cues.bed(t0, K.rain(long, r), 0.8)
        elif s.get("weather") == "wind": cues.bed(t0, G.breeze(long, r, 1.6), 1.0)
        elif s["place"] in ("village", "field", "forest", "river", "pagoda"):
            cues.bed(t0, G.crickets(long, r) if s.get("time") == "night" else G.bird_chirps(long, r, 0.4), 0.35)
        feels = {p["who"]: p.get("feel") for p in s["people"]}
        # Somebody who is laughing as the scene opens is heard when the line before is over, not under it.
        opening = [(0.15, w, f, None) for w, f in feels.items()]
        for t, who, feel, move in opening + [(a["t"], a["who"], a.get("feel"), a.get("move")) for a in s["acts"]]:
            if feel == "laugh":
                seen_ = seen.get("laugh", -99)
                if t0 + t - seen_ > 4: seen["laugh"] = t0 + t; cues.key(t0 + t, K.laugh(r, laugh(who)), "mid")
            elif feel == "shock": key(t0 + t, K.gasp, "small", 5)
            if move == "fall": key(t0 + t + 0.3, K.fall, "big")
            elif move == "jump": key(t0 + t, K.boing, "mid")
            elif move == "panic": key(t0 + t, K.slide, "mid", 4)
        for o in s["shows"]:
            t = t0 + o["t"]; kind = o["kind"]
            if kind == "stamp": cues.key(t + 0.1, K.bonk(r, 170), "mid")
            elif kind == "big": key(t, K.boing, "mid", 6)
            elif kind == "count": [cues.key(min(dur - 0.1, t + i*0.16), K.ding(r, 86 + i % 3), "small") for i in range(7)]
            elif kind == "list": [cues.key(min(dur - 0.1, t + 0.4 + i*min(1.1, max(0.4, (o["t1"] - o["t"] - 0.6)/max(1, len(o["items"]))))), K.ding(r, 84 + i), "small") for i in range(len(o["items"]))]
            elif kind == "fall": [cues.key(min(dur - 0.1, t + 0.8 + i*0.19), K.bonk(r, 240 + 30*(i % 4)), "mid" if i % 3 == 0 else "small") for i in range(int(max(1, min(24, o.get("b") or 7))))]
            else: cues.key(t, K.pop(r, 430 + 60*(s["n"] % 4)), "small")
    cues.write(out)


if __name__ == "__main__":
    q = argparse.ArgumentParser()
    for name in ("plan", "timing", "out"): q.add_argument("--" + name)
    a = q.parse_args(); film = P.load(a.plan, a.timing); os.makedirs(a.out, exist_ok=True)
    write_wav(os.path.join(a.out, "music.wav"), music(film.get("music"), film["duration"])); effects(film, a.out)
    print(f"music and effects for {film['duration']:.1f}s")
