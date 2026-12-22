# The effects a viewer is meant to notice, and the table that keeps them apart from the ones they are not.
#
# There are two kinds of effect in a cartoon and they used to go into one file. A breeze, crickets, rain and
# footsteps are *background*: they belong down with the music. A laugh, a fall, a crash or a coin is part of the
# *story*: a viewer who misses it has missed the joke. Mixed as one stem they were turned down as one, and on a
# real film the neighbours' laughter ended up 15 to 25 dB under the voice, which is to say it was not in the film.
#
# So a cue is now put on one of two stems:
#
#   cues = K.Cues(duration)
#   cues.key(at(2, 0.1), K.crowd_laugh(r))              # the story: heard, even over the voice   -> hits.wav
#   cues.key(at(4, 0.5), K.bonk(r), "big")              # "big" | "mid" (default) | "small"
#   cues.bed(0.0, G.breeze(dur, r))                     # the place it happens in                 -> sfx.wav
#   cues.write(args.out)
#
# `key` levels each sound by itself, so it does not matter how loud a generator happens to come out: a tiny clink
# and a crash asked for at the same size arrive at the same size. `mix.py` finds hits.wav beside sfx.wav.
#
# The laughs are recordings of synthetic voices (made with the studio's own speech engine, so nobody's to license),
# because a laugh built from formants reads as a buzzer. Everything else is synthesis like the rest of the kit.
import os
import wave

import numpy as np

import instruments as I
import sfx_gen as G
from dsp import SR, bp, colored, fades, hp, lp, modal, ns, pan, phase, place, st, tt, write_wav

HERE = os.path.dirname(os.path.abspath(__file__))

HIT_REF = 0.05                                 # the level of a "mid" hit in hits.wav; mix.py reads this number
SIZES = {"big": 3.0, "mid": 0.0, "small": -4.0}   # dB around it


# ================================================================ the two stems
def loudest(x, block=0.1):
    """RMS of the loudest tenth of a second, which is about how loud a short sound seems."""
    m = np.mean(st(x) ** 2, axis=0)
    n = min(ns(block), len(m))
    if n == 0:
        return 0.0
    total = np.cumsum(np.concatenate([[0.0], m]))
    # Over a whole block's length even when the sound is shorter: a 10 ms tick is not as loud as a 100 ms one.
    return float(np.sqrt(max(0.0, np.max(total[n:] - total[:-n])) / ns(block)))


class Cues:
    def __init__(self, duration):
        self.duration = duration
        self.hits = np.zeros((2, ns(duration)))
        self.back = np.zeros((2, ns(duration)))
        self.keys, self.beds = 0, 0

    def key(self, t, x, size="mid"):
        """a sound the story needs heard, at time t (s)"""
        level = loudest(x)
        if level <= 0 or not 0 <= t < self.duration:
            return
        g = HIT_REF * 10 ** (SIZES[size] / 20) / level
        g = min(g, HIT_REF * 8 / float(np.max(np.abs(x))))      # a bare click is all peak; do not chase its RMS
        place(self.hits, x, t, g)
        self.keys += 1

    def bed(self, t, x, gain=1.0):
        """a background sound: weather, insects, footsteps, a room"""
        if -1 < t < self.duration:
            place(self.back, x, max(0.0, t), gain)
            self.beds += 1

    def write(self, out):
        os.makedirs(out, exist_ok=True)
        write_wav(os.path.join(out, "hits.wav"), fades(self.hits, 0.0, 0.05))
        write_wav(os.path.join(out, "sfx.wav"), fades(self.back, 0.01, 0.3))
        print(f"{self.keys} key effect(s) -> hits.wav, {self.beds} background effect(s) -> sfx.wav")


# ================================================================ laughs
_TAKES = {
    "man": ["man-1", "man-2", "man-3"], "woman": ["woman-1", "woman-2"], "giggle": ["giggle-1", "giggle-2"],
    # Played faster or slower, which moves pitch and tempo together the way a small or a large chest does.
    "child": ["giggle-1", "woman-2"], "animal": ["man-2", "man-1"],
}
_SPEED = {"child": 1.32, "animal": 0.68}


def laugh(r, who="man", speed=None, take=None):
    """one person laughing, 1 to 2 s: "man", "woman", "giggle", "child" or "animal" (a big slow one)"""
    takes = _TAKES[who]
    name = takes[(int(r.integers(len(takes))) if take is None else take) % len(takes)]
    with wave.open(os.path.join(HERE, "laughs", name + ".wav"), "rb") as w:
        x = np.frombuffer(w.readframes(w.getnframes()), dtype="<i2").astype(float) / 32768
    rate = (speed or 1.0) * _SPEED.get(who, 1.0) * r.uniform(0.97, 1.03)
    if rate > 1:
        x = lp(x, SR * 0.45 / rate)
    x = np.interp(np.arange(0, len(x) - 1, rate), np.arange(len(x)), x)
    return fades(x, 0.004, 0.03)


def crowd_laugh(r, people=6):
    """several people laughing together, spread across the picture and not quite in step"""
    voices = ["man", "woman", "man", "giggle", "woman", "man", "child", "giggle"]
    parts = []
    for i in range(people):
        x = pan(laugh(r, voices[i % len(voices)], speed=r.uniform(0.9, 1.12), take=i), r.uniform(-0.7, 0.7))
        parts.append((0.0 if i == 0 else r.uniform(0.04, 0.35), x * r.uniform(0.6, 1.0)))
    out = np.zeros((2, max(ns(t) + x.shape[1] for t, x in parts)))
    for t, x in parts:
        place(out, x, t)
    return out


# ================================================================ reactions and slapstick
def gasp(r, base=210):
    """a sharp breath in"""
    d = 0.42
    n, t = ns(d), tt(ns(d) / SR)
    env = np.clip(t / 0.22, 0, 1) ** 1.5 * np.clip((d - t) / 0.06, 0, 1)
    air = bp(r.standard_normal(n), 700, 5200, 1) + 0.8 * bp(r.standard_normal(n), 1300, 2100, 2)
    voice = G.vox(base * (1 + 0.5 * t / d), G.vowel_track(n, [(0, "U"), (d, "a")]), env, r, 1.05, breath=0.6)
    return fades(air * env + 0.25 * voice, 0.005, 0.03)


def boing(r, f=170, dur=0.7):
    """a spring: a hop, a wobble, a thing bouncing off another"""
    t = tt(dur)
    wob = 1 + 0.45 * np.exp(-t / 0.35) * np.sin(2 * np.pi * (13 - 5 * t / dur) * t)
    ph = phase(f * (1.5 - 0.35 * t / dur) * wob)
    y = (np.sin(ph) + 0.5 * np.sin(2 * ph) + 0.3 * np.sin(3.01 * ph) + 0.15 * np.sin(5.03 * ph)) * np.exp(-t / 0.22)
    return fades(y, 0.002, 0.05)


def pop(r, f=520):
    """a bubble or a thought popping"""
    t = tt(0.14)
    y = np.sin(phase(f * (1 + 2.2 * (1 - np.exp(-t / 0.03))))) * np.exp(-t / 0.028)
    y += bp(r.standard_normal(len(t)), 900, 5000, 1) * np.exp(-t / 0.003) * 0.5
    return fades(y, 0.0005, 0.02)


def bonk(r, f=310):
    """something hard meeting a head: a hollow knock with a thud under it"""
    knock = modal(0.4, [(f, 1.0, 0.05), (f * 2.4, 0.6, 0.03), (f * 4.1, 0.25, 0.015)], r, glide=0.15)
    t = tt(0.4)
    thud = np.sin(phase(95 * (1 + 0.6 * np.exp(-t / 0.02)))) * np.exp(-t / 0.07)
    return fades(knock[: len(t)] + thud + bp(r.standard_normal(len(t)), 500, 4000, 1) * np.exp(-t / 0.004) * 0.6, 0.0, 0.04)


def fall(r, heavy=1.0):
    """a body hitting the ground: bigger than push_thump, with the dust after it"""
    t = tt(0.8)
    low = np.sin(phase(70 / heavy ** 0.5 * (1 + 0.7 * np.exp(-t / 0.03)))) * np.exp(-t / 0.13) * 1.6
    smack = bp(r.standard_normal(len(t)), 250, 3500, 1) * np.exp(-t / 0.022) * 1.4
    dust = bp(r.standard_normal(len(t)), 1200, 6000, 1) * np.clip(t / 0.06, 0, 1) * np.exp(-t / 0.18) * 0.18
    return fades(low + smack + dust, 0.0, 0.1)


def slide(r, up=False, dur=0.7):
    """a slide whistle: down for a fall or a flop, up for a rise"""
    t = tt(dur)
    u = t / dur
    f = 520 * 2 ** (1.5 * (u if up else 1 - u) ** 1.3)
    ph = phase(f * (1 + 0.012 * np.sin(2 * np.pi * 6 * t)))
    y = np.sin(ph) + 0.18 * np.sin(2 * ph) + 0.06 * np.sin(3 * ph)
    y += 0.12 * bp(r.standard_normal(len(t)), 900, 4000, 1)
    return fades(y, 0.03, 0.08)


def wah_wah(r):
    """the losing trombone, four notes down: a plan that did not work"""
    out = np.zeros((2, ns(2.3)))
    for i, m in enumerate([58, 57, 56, 55]):
        place(out, I.brass(I.m2f(m), 0.3 if i < 3 else 0.95, 0.7, r, kind="tuba"), i * 0.36)
    return lp(out, 2600)


def ding(r, note=88):
    """an idea, a right answer, a sparkle on something good"""
    return I.glock(I.m2f(note), 0.7, r, dur=1.0)


def tada(r):
    """a small fanfare for a win"""
    out = np.zeros((2, ns(1.5)))
    for t, d, chord in [(0.0, 0.12, (60, 64, 67)), (0.17, 0.85, (65, 69, 72))]:
        for m in chord:
            place(out, I.brass(I.m2f(m), d, 0.6, r, kind="tuba"), t)
    place(out, I.cymbal(0.4, r, dur=1.2), 0.17, 0.4)
    return out


# ================================================================ weather
def thunder(r, dur=2.2):
    """a crack and the roll after it. A key effect; the rain that follows it is background."""
    n, t = ns(dur), tt(dur)
    crack = bp(r.standard_normal(n), 300, 4500, 1) * np.exp(-t / 0.09) * 1.2
    # Some of the roll is kept above 200 Hz on purpose: a phone's speaker has nothing below it.
    grumble = 0.7 + 0.3 * np.sin(2 * np.pi * 3.1 * t + 1)
    roll = (lp(colored(n, r, 1.8), 220, 2) * 2.0 + bp(colored(n, r, 1.0), 200, 900, 1) * 0.9) * grumble
    return fades(crack + roll * (1 - np.exp(-t / 0.05)) * np.exp(-t / 0.75), 0.0, 0.3)


def rain(dur, r):
    """steady rain. Background: put it on `bed`."""
    n, t = ns(dur), tt(dur)
    env = np.clip(t / 0.6, 0, 1)
    out = np.stack([
        bp(colored(n, r, 0.3), 1500, 9000, 1) * 0.35
        + G.bubbles(n / SR, r, 180, 1800, 6000, (0.002, 0.008), rise=(10, 30))[:n] * 0.35
        for _ in range(2)])
    return fades(out * env, 0.0, 0.25)
