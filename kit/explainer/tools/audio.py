# The music and the effects for one 3D explainer, as three stems beside the voice.
#
#   python3 audio/audio.py --work work --out .        then:  python3 audio/mix.py voice.wav music.wav sfx.wav
#
# `score()` plays by itself, in the right mood for the look, and rests at the end. Usually leave it.
# `effects()` is the story's: write one cue for every thing that is seen to happen. Read every time from the lines,
# never typed in, so the film can be spoken again in another language. The levels belong to mix.py.
import argparse
import json
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from dsp import SR, fades, lp, ns, place, rng, write_wav       # noqa: E402,F401
import instruments as I                                         # noqa: E402
import key_sfx as K                                             # noqa: E402,F401
import sfx_gen as G                                             # noqa: E402,F401


def marimba(m, vel, long=0.16):
    t = np.arange(ns(long * 6)) / SR
    f = I.m2f(m)
    return vel * (np.sin(2 * np.pi * f * t) + 0.35 * np.sin(8 * np.pi * f * t) * np.exp(-t * 18)) * np.exp(-t / long) * np.minimum(1, t * 400)


def bright(dur, rest):
    """A light, curious marimba for the cartoon look."""
    out, beat, r = np.zeros((2, ns(dur))), 60 / 112, rng(5)
    root, tune, five = [48, 48, 45, 45, 41, 41, 43, 43], [0, 4, 7, 9, 7, 4, 2, 4, 0, 4, 7, 12, 9, 7, 4, 2], [0, 2, 4, 7, 9]
    i = 0
    while i * beat / 2 < rest:
        t, c = i * beat / 2, root[(i // 8) % 8]
        if (i * 5) % 8 not in (3, 6):
            place(out, marimba(c + 24 + five[(tune[i % 16] // 2) % 5], 0.3), t)
        if i % 4 == 0:
            place(out, marimba(c, 0.8, 0.3), t)
        if i % 4 == 2:
            place(out, I.brush(0.18, r), t)
        i += 1
    for k, m in enumerate((60, 64, 67, 72)):
        place(out, marimba(m, 0.4, 0.5), rest + k * 0.09)
    place(out, marimba(48, 0.8, 0.8), rest)
    return out


def deep(dur, rest):
    """A soft pulse under slow chords for the look inside."""
    out, r, beat = np.zeros((2, ns(dur))), rng(9), 0.5
    chords = [(50, 57, 62, 65), (46, 53, 58, 62), (41, 48, 57, 60), (48, 55, 60, 64)]
    for n in range(int(np.ceil(rest / 4))):
        t = n * 4.0
        place(out, I.pad([I.m2f(m) for m in chords[n % 4]], min(4.6, dur - t), 0.35, r, att=0.6, rel=1.0, warm=700 + 250 * n), t)
    i = 0
    while i * beat < rest:
        t, c = i * beat, chords[int(i * beat // 4) % 4]
        k = np.arange(ns(0.3)) / SR
        place(out, np.sin(2 * np.pi * np.cumsum(44 + 70 * np.exp(-k / 0.03)) / SR) * np.exp(-k / 0.11) * 0.6, t)
        for q in range(2):
            place(out, I.pluck(I.m2f(c[(i * 2 + q) % 4] + 12), 0.16, r, dur=0.28), t + q * beat / 2)
        i += 1
    place(out, I.pad([I.m2f(m) for m in (50, 57, 62, 66, 69)], max(0.5, dur - rest), 0.4, r, att=0.1, rel=1.4), rest)
    return out


# "deep" is for a sad or frightening story; "" is the look's own.
MOOD = ""


def score(dur, rest, look):
    return fades((deep if MOOD == "deep" or (look == "inside" and not MOOD) else bright)(dur, rest)[:, : ns(dur)], 0.02, 0.6)


def effects(cues, phrases, dur):
    """REWRITE THIS for the story. `at(i, part)` is a moment in line i: 0 its first word, 1 its last.

      cues.key(t, sound, size)   something seen to happen: "big" for the two or three great moments, "small" for a pass
      cues.bed(t, sound)         where it happens: wind, water, an engine running on

    Ready: K.pop K.ding K.tada K.boing K.bonk K.fall(r) K.slide(r, up=True) K.gasp K.thunder K.rain(sec, r) K.wah_wah,
    K.laugh(r, "man"|"woman"|"giggle"|"child"), G.whoosh(sec, r) G.push_thump G.hammer_hit G.creak(sec, r) G.clink
    G.rattle(sec, r) G.bubbles(sec, r, 12) G.splash_big G.water_bed(sec, r) G.breeze(sec, r) G.bird_chirps(sec, r),
    and engine(sec) below. Each takes `r` first unless shown."""
    r = rng(3)

    def at(i, part=0.0):
        p = phrases[i]
        return p["start"] + (p["end"] - p["start"]) * part

    for i in range(1, len(phrases)):
        cues.key(max(0.0, at(i) - 0.1), G.whoosh(0.34, r, peak=0.22), "small")
    cues.key(at(-1, 0.75), K.ding(r))


def engine(sec, low=38, high=64):
    """A small engine that pulls away and settles."""
    t = np.arange(ns(sec)) / SR
    p = 2 * np.pi * np.cumsum(low + (high - low) * np.clip(t / 2, 0, 1)) / SR
    return np.tanh(2 * np.sin(p) + np.sin(2 * p) + 0.4 * np.sin(3 * p)) * np.clip(t * 4, 0, 1) * np.clip((sec - t) * 2, 0, 1) * 0.3


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--work", default="work")
    ap.add_argument("--out", default=".")
    a = ap.parse_args()
    timing = json.load(open(os.path.join(a.work, "phrases.json"), encoding="utf-8"))
    dur, phrases = timing["duration"], timing["phrases"]
    try:
        look = open(os.path.join(HERE, "look.txt")).read().strip()
    except OSError:
        look = "toon"
    # The tune comes to rest a moment after the last word, never cut off.
    rest = min(dur - 0.4, phrases[-1]["end"] + 1.2)
    os.makedirs(a.out, exist_ok=True)
    write_wav(os.path.join(a.out, "music.wav"), score(dur, rest, look))
    cues = K.Cues(dur)
    effects(cues, phrases, dur)
    cues.write(a.out)
    print(f"{dur:.2f}s of music and effects")


if __name__ == "__main__":
    main()
