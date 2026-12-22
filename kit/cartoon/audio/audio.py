# The score and the effects for one short, written out as three stems.
#
#   python3 audio/audio.py --work work --out .
#
# This is the file to rewrite for each story: the cue table at the bottom is the story's, the synthesis above it
# is the kit's and stays. It writes `music.wav`, `hits.wav` (the effects the story needs heard) and `sfx.wav` (the
# background ones) only; it never touches the voice and it never sets
# a level against the voice, because that is `mix.py`'s single job and splitting it over two files is how a mix
# ends up with the music 3 dB out and nobody able to say which file did it.
#
# What it makes out of the box, with no story-specific editing at all: a short march that runs from the top and
# stops dead at the twist, a low drone under the twist and the payoff, a whoosh on every phrase change and a ting
# on the last line. That is a real, listenable bed, so a film is never silent while its cues are being written.
import argparse
import json
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from dsp import ns, rng, place, fades, write_wav, lp          # noqa: E402
import instruments as I                                        # noqa: E402
import key_sfx as K                                            # noqa: E402
import sfx_gen as G                                            # noqa: E402

Q = 0.5          # one quarter note: 120 bpm, and one footfall
SCALE = [0, 2, 4, 5, 7, 9, 11]


def bars(length):
    """A plain march: a tuba on one and three, a snare on two and four, a plucked bass note each bar.

    Stems are stereo throughout, because `place` mixes into a (2, N) buffer and a mono buffer would silently
    index out of range rather than come out quieter."""
    r = rng(7)
    out = np.zeros((2, ns(length)))
    beat = 0
    while beat * Q < length - Q:
        t = beat * Q
        inbar = beat % 4
        if inbar in (0, 2):
            place(out, I.brass(I.m2f(34 + (0 if inbar == 0 else 7)), Q * 0.9, 0.55, r, kind="tuba"), t)
        if inbar in (1, 3):
            place(out, I.snare(0.5 if inbar == 1 else 0.62, r), t)
        if inbar == 0:
            place(out, I.pluck(I.m2f(58 + SCALE[(beat // 4) % 7]), 0.5, r, dur=Q * 1.6), t)
        beat += 1
    return out[:, : ns(length)]


def drone(length, note=34):
    r = rng(11)
    out = np.zeros((2, ns(length)))
    place(out, I.pad([I.m2f(note), I.m2f(note + 7), I.m2f(note + 12)], length, 0.5, r, att=0.5, rel=1.2), 0.0)
    return lp(out[:, : ns(length)], 700)


def main():
    ap = argparse.ArgumentParser(description="write the music and effects stems for a short")
    ap.add_argument("--work", default="work")
    ap.add_argument("--out", default=".")
    args = ap.parse_args()

    timing = json.load(open(os.path.join(args.work, "phrases.json"), encoding="utf-8"))
    dur = timing["duration"]
    phrases = timing["phrases"]
    n = ns(dur)

    # The twist is the last phrase unless the story says otherwise: the music stops there and a drone takes over.
    twist = phrases[-1]["start"] if len(phrases) > 1 else dur

    # ---------------------------------------------------------------- music
    music = np.zeros((2, n))
    march = bars(twist)
    music[:, : march.shape[1]] += march
    low = drone(max(0.4, dur - twist))
    place(music, low, twist)
    music = fades(music, 0.02, 0.35)

    # ---------------------------------------------------------------- effects
    # Rewrite this table for the story. Two kinds of cue, and which one a sound is decides whether it is heard:
    #   cues.key(t, sound, size)  the story needs it: a laugh, a fall, a crash, a coin. "big" | "mid" | "small"
    #   cues.bed(t, sound)        the place it happens in: wind, rain, insects, footsteps. Sits with the music.
    # Ready-made: K.laugh(r, "man"|"woman"|"giggle"|"child"|"animal"), K.crowd_laugh(r), K.gasp, K.boing, K.pop,
    # K.bonk, K.fall, K.slide, K.wah_wah, K.ding, K.tada, K.thunder, and the rest of sfx_gen.py (G).
    r = rng(3)
    cues = K.Cues(dur)
    for p in phrases[1:]:
        cues.key(max(0.0, p["start"] - 0.06), G.whoosh(0.34, r, peak=0.22), "small")   # the cut into the next shot
    if twist < dur:
        cues.key(max(0.0, twist - 0.04), K.ding(r))                                    # the sting on the twist

    os.makedirs(args.out, exist_ok=True)
    mpath = os.path.join(args.out, "music.wav")
    write_wav(mpath, music)
    print(f"{dur:.2f}s  march to {twist:.2f}s then a drone -> {mpath}")
    cues.write(args.out)                                                               # hits.wav + sfx.wav
    print("levels against the voice are set by mix.py, not here")


if __name__ == "__main__":
    main()
