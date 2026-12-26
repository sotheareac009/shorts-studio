"""Draw a film from its plan.

  film.py frames --plan plan.json --timing phrases.json --out frames --shape tall|wide [--captions bottom|middle|off]
                 [--voice voice.wav] [--words words.json] [--workers 4]
  film.py still  ... --at 3.2,8 --out dir        some moments, to look at
  film.py person --look look.json --out who.png  one character on their own

A frame is made from its number and nothing else, so they can be drawn in any order, by several processes, and a
film that was stopped carries on with the frames that are missing.
"""
import argparse
import json
import math
import multiprocessing as mp
import os
import signal
import sys
import wave

import cairo
import numpy as np
from PIL import Image

import engine as E
import beasts
import plan as P
import words as W
from engine import hexc, ease, back_out, clamp, lerp, rrect, stroke, fs, poly, pop, shadow_rect, S, LINE
from places import PLACES
import scenery
import banner

CREAM, INKY = (0.99, 0.985, 0.96), (0.1, 0.07, 0.1)


# ---------------------------------------------------------------- people
def colour(v, other=None):
    try:
        return hexc(v) if v else (hexc(other) if other else None)
    except Exception:
        return hexc(other) if other else None


def dressed(look):
    """What the drawing engine wants, from the words a plan uses."""
    g = look.get
    d = dict(skin=colour(g("skin"), "c98d68"), hair=g("hair") or "short", hair_col=colour(g("hairColour"), "2b1f1a"),
             shirt=colour(g("top"), "e9e2d2"), pants=colour(g("bottom"), "3a3f4c"), shoes=colour(g("shoes"), "3b2a26"),
             female=g("sex") == "woman", chubby=g("build") == "stout", chibi=g("build") == "kid")
    kind = g("bottomKind")
    if kind == "dress":
        d["dress"] = True; d["pants"] = d["skin"]
    elif kind in ("skirt", "sampot", "shorts"):
        d["skirt" if kind != "shorts" else "shorts"] = d["pants"]; d["longskirt"] = kind == "sampot"
        d["sampot"] = colour(g("pattern"), "f0c23a") if kind == "sampot" else None
        d["pants"] = d["skin"]
        if kind == "shorts": d["skirt"] = d.pop("shorts"); d["longskirt"] = False
    for key in ("jacket", "tie", "krama", "headcloth", "straw", "helmet", "goggles", "mask", "cap", "flower", "harness", "pack", "stripes"):
        d[key] = colour(g(key))
    for key in ("glasses", "mustache", "beard", "stubble", "crown", "earrings", "necklace", "tophat", "patched", "hatFlag"):
        d[key] = bool(g(key))
    return beasts.dress(d, look, colour) if g("animal") in beasts.KINDS else d


TALL_KID, TALL = 325, 548


def height(d):
    return (TALL_KID if d.get("chibi") else TALL) + (45 if d.get("crown") or d.get("tophat") else 26 + (16 if d.get("animal") in ("frog", "lizard", "crocodile") else 0) if d.get("straw") or d["hair"] == "topknot" else 0) + beasts.taller(d)


def face_at(d):
    return 249 if d.get("chibi") else 470


def hand_at(d, a1, a2):
    """Where the front hand is, from the shoulder and the two angles."""
    legh, wid = (150 if d.get("chibi") else 230), (1.25 if d.get("chubby") else 1)
    x, y = 52*wid, -150 - legh + 2
    for a, l in ((a1, 84), (a1 + a2, 84)):
        x -= math.sin(a)*l; y += math.cos(a)*l
    k = 0.62 if d.get("chibi") else 1
    return x*k, y*k


# ---------------------------------------------------------------- one shot, laid out
class Stage:
    def __init__(self, shape, captions):
        self.w, self.h = (1080, 1920) if shape == "tall" else (1920, 1080)
        self.tall = shape == "tall"
        E.setup(self.w, self.h)
        middle = captions == "middle"
        if self.tall:
            self.band = (900, 1030) if middle else (1330, 1450)
            self.feet, self.most = (1810, 1.32) if middle else (1590, 1.5)
            self.top = 170
        else:
            self.band = (490, 600) if middle else (910, 1020)
            self.feet, self.most = (1050, 0.74) if middle else (1035, 1.3)
            self.top = 44
        if captions == "off":
            self.band = (self.h, self.h)
        self.middle = middle
        self.panel = 0      # the shape of the banner of what the film promotes, once there is one
        self.up = self.feet - 235 - 800      # how far the floor is below where the places were drawn


#: How far apart people stand under one umbrella, and how long it takes to get there, or out again.
CLOSE, DASH = 104, 0.75
#: One person's own umbrella covers them and not whoever stands next to them.
ALONE = 1.25


def stand(st, shot, cast):
    """Everybody's place and size. In a wide picture a list takes the left half and people the right.

    Somebody who goes under an umbrella changes everybody's place, so a place is a list: from this moment, here."""
    people = [p for p in shot["people"] if p["who"] in cast]
    names = [p["who"] for p in people]; hold = P.holder({"people": people})
    board = any(o["kind"] in ("list", "swap") for o in shot["shows"])
    x0, x1 = (0.5*st.w, 0.98*st.w) if board and not st.tall else (0.02*st.w, 0.98*st.w)
    if shot.get("banner") == "front" and not banner.over(st): x0, x1 = 0.02*st.w, banner.box(st)[0] - 0.015*st.w
    under = {p["who"] for p in people if p.get("under")}; stages = [(0.0, frozenset(under))]
    for a in shot["acts"]:
        if a.get("move") not in ("under", "out") or a["who"] not in names or not hold or a["who"] == hold: continue
        under = under | {a["who"]} if a["move"] == "under" else under - {a["who"]}
        if len(stages) > 1 and a["t"] - stages[-1][0] < 0.5: stages[-1] = (stages[-1][0], frozenset(under))
        else: stages.append((a["t"], frozenset(under)))
    tallest = max([height(cast[p["who"]]) for p in people], default=TALL)

    def groups(close):
        """From left to right: one person, or everybody under the umbrella together."""
        row = P.huddled(names, hold, close); out = []
        for w in row:
            if close and (w == hold or w in close):
                if not out or out[-1][0] not in close | {hold}: out.append([])
                out[-1].append(w)
            else: out.append([w])
        return out
    least = lambda g: 2*reach(len(g))*120 + 20 if len(g) > 1 else 205
    wish = lambda g: least(g) + 90 if len(g) > 1 else 330
    size = st.most
    for _, close in stages:
        gs = groups(close)
        size = min(size, (x1 - x0)/(sum(map(least, gs)) if len(gs) > 1 or close else 260))
        if close: size = min(size, (st.feet - st.top - 170)/(tallest + 24 + 90*1.6))
    if board and st.tall: size = min(size, 1.2)
    if shot.get("banner") == "front" and banner.over(st):      # Under the panel, with room for a sign when there is one.
        signs = [m["h"] for m in (measure(st, o) for o in shot["shows"] if o["kind"] != "fall") if m]
        room = min(330, max(signs) + 60) if signs else 24
        size = min(size, (st.feet - banner.box(st)[3] - room)/(tallest + (24 + 90*1.6 if any(close for _, close in stages) else 0)))

    paths, roof = {w: [] for w in names}, []
    for t, close in stages:
        gs = groups(close); lo, hi = sum(map(least, gs))*size, sum(map(wish, gs))*size
        f = clamp(((x1 - x0) - lo)/max(1, hi - lo)); wide = [lerp(least(g), wish(g), f)*size for g in gs]
        x = (x0 + x1)/2 - sum(wide)/2; middle = sum(wide)/2 + x
        for g, w_ in zip(gs, wide):
            at = x + w_/2; x += w_; step = apart(len(g))*size
            for i, w in enumerate(g):
                px = at + (i - (len(g) - 1)/2)*step
                paths[w].append((t, px, px > middle + 1 if len(g) == 1 else i > g.index(hold)))
            if hold in g: roof.append((t, None if len(g) == 1 else dict(x=at, big=reach(len(g)), up=max(height(cast[w]) for w in g) + 24)))
    out = []
    for p in people:
        d = cast[p["who"]]; faces = {"left": True, "right": False}.get(p.get("faces")); path = paths[p["who"]]
        if faces is not None: path = [(path[0][0], path[0][1], faces), *path[1:]]
        low = sunk(d)*size if p.get("pose") == "sit" else 0
        out.append({**p, "d": d, "path": path, "s": size, "low": low, "seed": sum(map(ord, p["who"])) % 97, "top": st.feet - height(d)*size + low,
                    "roof": roof if p["who"] == hold else None, "dry": [(t, p["who"] in c or p["who"] == hold and bool(c)) for t, c in stages]})
    return out


def apart(n): return CLOSE if n < 4 else 88
def reach(n):
    """How big an umbrella has to be drawn for so many, against its 240 wide."""
    return max(ALONE, (apart(n)*(n - 1)/2 + 88)/120)
def sunk(d): return E.SIT*(150*0.62 if d.get("chibi") else 230)


def along(p, lt):
    """Where somebody stands now: x, how they are turned, and the way they are walking, if they are."""
    path = p["path"]; x, flip, go = path[0][1], path[0][2], 0
    for t, to, turned in path[1:]:
        if lt < t: break
        u = (lt - t)/DASH; far = to - x
        if u < 1 and abs(far) > 30*p["s"]: go = far
        else: go = 0
        x, flip = lerp(x, to, ease(u)), turned if u >= 1 or not go else go < 0
    return x, flip, go


def dry(p, lt): return next((under for t, under in reversed(p["dry"]) if lt >= t), False)


def cover(st, p, lt, flip=None):
    """The umbrella somebody holds, from where they stand and in their size: its middle, how big and how it leans."""
    x, turned, _ = along(p, lt); flip = turned if flip is None else flip
    side = -1 if flip else 1; alone = (12*side, -height(p["d"]) - 24, ALONE, 0.05*side); now = alone
    for t, one in p["roof"]:
        if lt < t: break
        to = ((one["x"] - x)/p["s"], -one["up"], one["big"], 0.03) if one else alone
        k = 1 if t == 0 else ease((lt - t)/DASH); now = tuple(lerp(a, b, k) for a, b in zip(now, to))
    return now


def roofs(st, folk, lt):
    """Every umbrella as it is in the picture: its middle, half its width, its rim and its top."""
    for p in folk:
        if p.get("holding") != "umbrella": continue
        cx, cy, big, _ = cover(st, p, lt); x = along(p, lt)[0]; s = p["s"]
        yield x + cx*s, 122*big*s, st.feet + cy*s, st.feet + (cy - 92*big)*s


def zoomed(st, shot, folk, lt):
    """The camera now: (scale, the point it holds, where that point goes)."""
    dur = max(0.1, shot["t1"] - shot["t0"]); k = ease(lt/dur)
    move, who = shot.get("camera", "in"), shot.get("on")
    if shot.get("banner") == "front":      # Held still enough to be read, and never so close that it is cut off.
        return lerp(1.0, 1.02, k), st.w/2, st.feet*0.9, st.w/2, st.feet*0.9
    one = next((p for p in folk if p["who"] == who), folk[0] if len(folk) == 1 else None)
    if move == "close" and one and not st.middle:
        z = 1.34 + 0.08*k
        y = st.feet - face_at(one["d"])*one["s"] + one["low"]
        return z, along(one, lt)[0], y, st.w/2, 0.44*st.h if st.tall else 0.5*st.h
    z = {"in": lerp(1.0, 1.09, k), "out": lerp(1.09, 1.0, k)}.get(move, 1.06)
    dx = {"left": lerp(28, -28, k), "right": lerp(-28, 28, k)}.get(move, 0)
    return z, st.w/2 + dx, st.feet*0.9, st.w/2, st.feet*0.9


def to_screen(cam, x, y):
    z, fx, fy, sx, sy = cam
    return sx + (x - fx)*z, sy + (y - fy)*z


def acting(p, shot, lt):
    """Where somebody is in what they do: pose, the next one, how far between; face; moves."""
    cur, nxt, k, feel, moves = p.get("pose", "idle"), None, 0, p.get("feel", "neutral"), []
    if p.get("enter") in ("left", "right"): moves.append((0, "enter-" + p["enter"]))
    for a in shot["acts"]:
        if a["who"] != p["who"] or a["t"] > lt: continue
        if a.get("pose") and a["pose"] != cur:
            kk = ease((lt - a["t"])/0.4)
            if kk < 1: nxt, k = a["pose"], kk
            else: cur, nxt, k = a["pose"], None, 0
        if a.get("feel"): feel = a["feel"]
        if a.get("move"): moves.append((a["t"], a["move"]))
    return cur, nxt, k, feel, moves


def moved(st, p, moves, lt):
    """x and y added, how far they have fallen over, and the step they are on when walking."""
    dx = dy = turn = 0.0; walk = None; home, flip, go = along(p, lt)
    if go: walk = lt*2.6
    away = 170*p["s"]
    for t0, move in moves:
        u = lt - t0
        if move.startswith("enter"):
            side = -1 if move.endswith("left") else 1
            far = (home + away) if side < 0 else (st.w - home + away)
            d = max(0.7, min(1.5, far/900))
            if u < d: dx = side*far*(1 - ease(u/d)*0.4 - (u/d)*0.6); walk = u*2.1; flip = side > 0
            else: dx = 0
        elif move.startswith("leave"):
            side = -1 if move.endswith("left") else 1
            far = (home + away) if side < 0 else (st.w - home + away)
            dx = side*far*min(1, u/1.1); walk = u*2.6 if u < 1.1 else None; flip = side < 0
        elif move == "jump" and u < 0.9: dy = -abs(math.sin(u/0.45*math.pi))*70*(1 if u < 0.45 else 0.5)
        elif move == "shake" and u < 1.6: dx += math.sin(u*46)*5*(1 - u/1.6)
        elif move == "panic" and not dry(p, lt): dx += math.sin(u*4.4)*70; walk = u*3.2; flip = math.cos(u*4.4) < 0
        elif move == "fall" and dry(p, lt):      # No room to go over: a shock goes through them instead.
            if u < 1.6: dx += math.sin(u*46)*5*(1 - u/1.6)
        elif move == "fall": turn = 1.45*(back_out(u/0.45) if u < 0.45 else 1)
    return dx, dy, turn, walk, flip


def down(p, shot, lt): return any(a["who"] == p["who"] and a.get("move") == "fall" and a["t"] <= lt for a in shot["acts"]) and not dry(p, lt)


def draw_person(c, st, shot, p, t, lt, loud):
    d, s = p["d"], p["s"]
    if p.get("holding") == "lifejacket": d, p = {**d, "lifejacket": True}, {**p, "holding": None}      # Had is worn.
    pose, nxt, k, feel, moves = acting(p, shot, lt)
    dx, dy, turn, walk, flip = moved(st, p, moves, lt)
    talking = any(o["who"] == p["who"] and o["a"] <= t <= o["b"] for o in shot["talk"])
    talk = clamp(loud(t)) if talking else 0
    if feel == "laugh": dy -= abs(math.sin(t*13))*5
    walking = walk is not None
    sit = 0 if walking or turn else (1 - k if pose == "sit" else 0) + (k if nxt == "sit" else 0)
    roof = cover(st, p, lt, flip) if p.get("holding") == "umbrella" and not turn else None
    if roof: pose, nxt = "shelter", None
    elif dry(p, lt):
        # Shoulder to shoulder there is no room for wide arms, and none above for a raised one.
        quiet = lambda one: "idle" if one in ("point", "wave", "up", "present", "shrug", "hips", "head") else one
        pose, nxt = quiet(pose), quiet(nxt)
    if p.get("holding") and not roof and pose in ("idle", "sad", "sit"): pose = "hold"
    c.save(); c.translate(along(p, lt)[0] + dx, st.feet); c.scale(s, s)
    wide = 78 if d.get("chibi") else 112
    c.save(); c.scale(1, 0.15); c.new_path(); c.arc(0, 0, wide*(1 + dy/300), 0, 6.3); c.set_source_rgba(0, 0, 0, 0.24); c.fill(); c.restore()
    c.translate(0, dy + (-16*abs(math.sin(walk*2*math.pi)) if walk is not None else 0))
    if turn:
        # Towards the open side of the picture, whole in it, and on the ground in front of whoever else stands there.
        at = along(p, lt)[0]; way = 1 if at < st.w/2 else -1; k = min(1, turn/1.45); far = at + way*(height(d) + 20)*s
        c.translate(k*(min(0, st.w*0.955 - far) if way > 0 else max(0, st.w*0.045 - far))/s, k*(34 if st.tall else 12)); c.translate(0, -26*min(1, turn)); c.rotate(way*turn)
    blink = ((t + p["seed"]*1.37) % 3.7) < 0.13
    if p.get("holding"):
        q = dict(E.POSES[pose])
        if nxt: q = {key: lerp(q[key], E.POSES[nxt][key], k) for key in ("ba1", "ba2", "fa1", "fa2")}
        hx, hy = hand_at(d, q["fa1"], q["fa2"]); big = {"umbrella": 1.5}.get(p["holding"], 0.72)
        if flip: hx = -hx
        def carried():
            c.save(); c.translate(hx, hy + sunk(d)*sit); c.scale(big, big)
            c.translate(0, -78 if p["holding"] == "umbrella" else -34); E.thing(c, p["holding"], t); c.restore()
        if roof:
            cx, cy, wide_, lean = roof; hy += sunk(d)*sit
            c.save(); c.translate(cx, cy); c.save(); c.rotate(math.atan2(cx - hx, hy - cy)); long = math.hypot(hx - cx, hy - cy)
            c.move_to(0, -96); c.line_to(0, long + 30); stroke(c, 12, hexc("5a4030")); c.restore()
            c.rotate(lean); c.scale(wide_, wide_); E.canopy(c); c.restore()
    E.character(c, d, t, pose, feel, blink, flip, nxt, k, p["seed"], walk, talk, sit)
    if p.get("holding") and not roof: carried()
    if feel in ("worried", "shock") and not turn:
        for q in range(2):
            u = (t*0.9 + q*0.5) % 1; x = (52 + q*12)*(-1 if flip else 1); y = -face_at(d) + sunk(d)*sit - 50 + u*46
            c.move_to(x, y - 11); c.curve_to(x + 9, y + 3, x + 6, y + 10, x, y + 10); c.curve_to(x - 6, y + 10, x - 9, y + 3, x, y - 11)
            c.set_source_rgba(0.5, 0.78, 0.95, 0.9*(1 - u)); c.fill()
    c.restore()


# ---------------------------------------------------------------- words and signs
def ribbon(c, lines, size, ink, w, h):
    lead = W.leading("".join(lines))
    top = -h/2 + (h - lead*size*len(lines))/2
    for i, one in enumerate(lines): W.put(c, one, 0, top + lead*size*i + size*(0.98 if lead > 1.4 else 0.96), size, ink)


def boxed(txt, size, most, rows, padx, pady):
    lines, s = W.fit(txt, size, most, rows)
    return lines, s, max(W.width(l, s) for l in lines) + padx*2, len(lines)*W.leading(txt)*s + pady*2


def measure(st, o):
    """The space a sign takes, and what is needed to draw it."""
    big, kind = st.tall, o["kind"]; most = 860 if big else 1000
    if kind == "title": l, s, w, h = boxed(o["text"], 64 if big else 54, most, 3, 38, 16)
    elif kind == "big": l, s, w, h = boxed(o["text"], 120 if big else 104, most, 2, 10, 4)
    elif kind in ("bubble", "thought"): l, s, w, h = boxed(o["text"], 54 if big else 42, 640 if big else 560, 3, 42, 22)
    elif kind == "stamp": l, s, w, h = boxed(o["text"], 60 if big else 46, 640, 2, 32, 14)
    elif kind == "tag":
        l, s, w, h = boxed(o["text"], 52 if big else 42, 460, 2, 28, 12)
        if o["sub"]:
            sub, ss = W.fit(o["sub"], s*0.68, 460, 1); w = max(w, W.width(sub[0], ss) + 56); h += ss*W.leading(o["sub"]); o = {**o, "subs": (sub[0], ss)}
    elif kind == "thing": k = 1.75 if big else 1.45; return {**o, "k": k, "w": 190*k, "h": 180*k}
    elif kind == "count": s = 130 if big else 110; w = max(W.width(number(o, 1), s), W.width(number(o, 0), s)) + 20; return {**o, "s": s, "w": w, "h": s*1.3}
    elif kind == "list":
        w = 900 if big else 800; s = 50 if big else 42
        rows = [W.fit(i, s, w - 170, 2) for i in o["items"]]; hs = [len(r)*z*W.leading(r[0]) + 20 for r, z in rows]
        tl, ts = W.fit(o["text"], 58 if big else 48, w - 90, 1); th = ts*W.leading(o["text"]) + 34
        return {**o, "rows": rows, "hs": hs, "tl": tl[0], "ts": ts, "th": th, "w": w, "h": th + sum(hs) + 40}
    elif kind == "swap":
        w = 440 if big else 400; two = [W.fit(i, 52 if big else 42, w - 60, 3) for i in (o["items"] + ["", ""])[:2]]
        h = max(len(r)*z*W.leading(r[0] or "a") for r, z in two) + 56
        return {**o, "two": two, "cw": w, "w": w*2 + 110, "h": h}
    else: return None
    return {**o, "l": l, "s": s, "w": w, "h": h}


def clash(a, b):
    x = min(a[2], b[2]) - max(a[0], b[0]); y = min(a[3], b[3]) - max(a[1], b[1])
    return x*y if x > 0 and y > 0 else 0


def lay_out(st, shot, folk):
    """A place for every sign: off the faces, off the captions, and off each other while both are up."""
    mid = (shot["t1"] - shot["t0"])/2
    cam0, cam1 = zoomed(st, shot, folk, 0), zoomed(st, shot, folk, mid*2)
    faces = {}
    for p in folk:
        fy, r = st.feet - face_at(p["d"])*p["s"] + p["low"], 74*p["s"]*(0.8 if p["d"].get("chibi") else 1)
        a, b = to_screen(cam0, along(p, 0)[0], fy), to_screen(cam1, along(p, mid*2)[0], fy); z = max(cam0[0], cam1[0])
        faces[p["who"]] = (min(a[0], b[0]) - r*z, min(a[1], b[1]) - (fy - p["top"])*z, max(a[0], b[0]) + r*z, max(a[1], b[1]) + 62*p["s"]*z)
    blocked = [(0, st.band[0], st.w, st.band[1])]
    if shot.get("banner") == "front": blocked += [banner.box(st)]*4      # Rather over anything else than over what is promoted.
    for lt, cam in ((0, cam0), (mid*2, cam1)):
        for x, half, rim, top in roofs(st, folk, lt):
            a, b = to_screen(cam, x - half, top), to_screen(cam, x + half, rim); blocked.append((*a, *b))
            for p in folk:      # Words of somebody under it come up above it.
                if p.get("holding") == "umbrella" or dry(p, lt): f = faces[p["who"]]; faces[p["who"]] = (f[0], min(f[1], a[1]), f[2], f[3])
    roof_ = min([f[1] for f in faces.values()], default=st.band[0] if not st.middle else st.h*0.8)
    if not faces: roof_ = st.band[0] if st.band[0] > st.h*0.6 else st.h
    out, put = [], []
    m = 34 if st.tall else 40
    for o in shot["shows"]:
        if o["kind"] == "fall": out.append(o); continue
        if o["kind"] in ("tag", "bubble", "thought") and o.get("who") not in faces and o["kind"] != "tag": o = {**o, "kind": "title"}
        o = measure(st, o)
        if not o: continue
        w, h = o["w"], o["h"]; who = faces.get(o.get("who")); near = o["kind"] in ("bubble", "thought", "tag") and who
        ceil, low = st.top + h/2, max(st.top + h/2, roof_ - 24 - h/2)
        cx = next(to_screen(cam1, along(p, o["t"])[0], 0)[0] for p in folk if p["who"] == o["who"]) if who else st.w/2
        side = {"left": 0.25, "right": 0.75, "middle": 0.5}.get(o.get("side"), 0.5)*st.w
        spots = []
        if near:
            y0 = who[1] - h/2 - (54 if o["kind"] != "tag" else 26)
            for y in (y0, y0 - 70, y0 - 140, y0 - 230, y0 - 340):
                for dx in (0, 70, -70, 170, -170, 280, -280): spots.append((cx + dx, y))
            if o["kind"] == "tag":
                for dy in (30, 110, 200): spots += [(cx, who[3] + h/2 + dy)]
        elif o["kind"] == "stamp" and who:
            spots += [(cx, who[3] + h/2 + 60), (cx, who[1] - h/2 - 20)]
        elif o["kind"] in ("list", "swap") and not st.tall and folk:
            spots += [(0.25*st.w, y) for y in (0.43*st.h, 0.38*st.h, 0.5*st.h)]
        if not spots or o["kind"] == "stamp":
            for y in np.linspace(lerp(ceil, low, 0.42 if o["kind"] in ("thing", "big", "list", "swap") else 0.2), low, 5).tolist() + np.linspace(ceil, low, 6).tolist():
                for x in (side, st.w*0.5, st.w*0.27, st.w*0.73, st.w*0.16, st.w*0.84): spots.append((x, y))
        spots = [(clamp(x, m + w/2, st.w - m - w/2) if w < st.w - 2*m else st.w/2, clamp(y, st.top + h/2, st.h - m - h/2)) for x, y in spots]
        best, cost = spots[0], 1e18
        for i, (x, y) in enumerate(spots):
            box = (x - w/2 - 8, y - h/2 - 8, x + w/2 + 8, y + h/2 + 8)
            bad = i*260 + sum(clash(box, b)*4 for b in blocked) + sum(clash(box, f)*5 for f in faces.values())
            bad += sum(clash(box, b)*3 for b, a0, a1 in put if a0 < o["t1"] and o["t"] < a1)
            if bad < cost: best, cost = (x, y), bad
        x, y = best; put.append(((x - w/2, y - h/2, x + w/2, y + h/2), o["t"], o["t1"]))
        out.append({**o, "x": x, "y": y})
    return out


def number(o, k):
    a, b = o.get("a", 0), o.get("b", 0); return f"{o.get('sub') or ''}{int(round(lerp(a, b, k))):,}{o.get('text') or ''}"


def sign(c, st, o, lt, t, cam, folk):
    if lt < o["t"] or lt > o["t1"]: return
    kind, u = o["kind"], lt - o["t"]
    s = max(0.001, pop(lt, o["t"], 0.3)*(1 - ease((lt - (o["t1"] - 0.18))/0.18)))
    c.save(); c.translate(o["x"], o["y"]); w, h = o["w"], o["h"]
    if kind == "title":
        c.rotate(-0.012); c.scale(s, s); rrect(c, -w/2, -h/2, w, h, 16); c.set_source_rgba(*INKY, 0.86); c.fill(); ribbon(c, o["l"], o["s"], (1, 1, 1), w, h)
    elif kind == "big":
        c.rotate(-0.03); c.scale(s, s); lead = W.leading(o["text"])
        for i, one in enumerate(o["l"]):
            y = -h/2 + 4 + lead*o["s"]*i + o["s"]*0.98; x = -W.width(one, o["s"])/2
            c.new_path(); W.outline(c, one, x, y, o["s"]); c.set_source_rgba(*INKY, 0.95); c.set_line_width(o["s"]*0.17); c.set_line_join(1); c.stroke()
            W.put(c, one, 0, y, o["s"], (1, 0.84, 0.3))
    elif kind in ("bubble", "thought"):
        who = next((p for p in folk if p["who"] == o.get("who")), None); tip = None
        if who:
            pose, nxt, k, feel, moves = acting(who, o["shot"], lt); dx = moved(st, who, moves, lt)[0]
            hx, hy = to_screen(cam, along(who, lt)[0] + dx, st.feet - (face_at(who["d"]) + (62 if not who["d"].get("chibi") else 66))*who["s"] + who["low"])
            for x_, half, _, top in roofs(st, folk, lt):
                if who.get("holding") == "umbrella" or dry(who, lt): hy = min(hy, to_screen(cam, 0, top)[1] - 4)
            tip = (hx - o["x"], hy - o["y"])
            if tip[1] < h/2 + 12: tip = None
        c.scale(s, s); c.rotate(-0.015); r = min(h/2, 46)
        if kind == "thought":
            if tip:
                for i, q in enumerate((17, 12, 7)):
                    f = 0.3 + i*0.27; c.new_path(); c.arc(tip[0]*f, lerp(h/2, tip[1], f), q, 0, 6.3); c.set_source_rgb(*CREAM); c.fill_preserve(); stroke(c, 3.5)
            shadow_rect(c, -w/2, -h/2, w, h, r, 0.2); rrect(c, -w/2, -h/2, w, h, r); c.set_source_rgb(*CREAM); c.fill_preserve(); stroke(c, 4)
        else:
            shadow_rect(c, -w/2, -h/2, w, h, r, 0.2); rrect(c, -w/2, -h/2, w, h, r); stroke(c, 8)
            if tip:
                bx = clamp(tip[0]*0.4, -w/2 + 56, w/2 - 56); c.move_to(bx - 24, h/2 - 5); c.line_to(*tip); c.line_to(bx + 24, h/2 - 5); c.close_path(); c.set_source_rgb(*CREAM); c.fill_preserve(); stroke(c, 4)
            rrect(c, -w/2, -h/2, w, h, r); c.set_source_rgb(*CREAM); c.fill()
            if tip: c.move_to(bx - 21, h/2 - 5); c.line_to(tip[0], tip[1] - 12); c.line_to(bx + 21, h/2 - 5); c.close_path(); c.set_source_rgb(*CREAM); c.fill()
        lead, left = W.leading(o["text"]), clamp(u/min(1.0, max(0.3, len(o["text"])*0.035))); total = sum(map(len, o["l"])); shown = total*left
        for i, one in enumerate(o["l"]):
            part = W.typed(one, shown/max(1, len(one))) if shown < len(one) else one; shown -= len(one)
            if shown < -len(one): break
            if part: W.put(c, part, -W.width(one, o["s"])/2, -h/2 + 22 + lead*o["s"]*i + o["s"]*0.98, o["s"], LINE, "start")
    elif kind == "tag":
        c.rotate(-0.04); c.scale(s, s); shadow_rect(c, -w/2, -h/2, w, h, 14); rrect(c, -w/2, -h/2, w, h, 14); c.set_source_rgb(0.98, 0.97, 0.94); c.fill_preserve(); stroke(c, 4)
        low = o["subs"][1]*W.leading(o["sub"]) if o.get("subs") else 0
        c.translate(0, -low/2); ribbon(c, o["l"], o["s"], LINE, w, h - low)
        if low: W.put(c, o["subs"][0], 0, h/2 - low/2 - 12 + o["subs"][1]*0.55, o["subs"][1], (0.42, 0.34, 0.3))
    elif kind == "stamp":
        a = clamp(u/0.12); sc = lerp(2.3, 1, ease(u/0.18)) if u < 0.18 else max(0.001, 1 - ease((lt - (o["t1"] - 0.18))/0.18)); red = (0.78, 0.15, 0.13)
        c.rotate(0.07); c.scale(sc, sc); rrect(c, -w/2, -h/2, w, h, 8); c.set_source_rgba(0.98, 0.95, 0.88, 0.96*a); c.fill()
        for q, lw in ((0, 6), (9, 2.6)): rrect(c, -w/2 + q, -h/2 + q, w - 2*q, h - 2*q, 6); c.set_source_rgba(*red, a); c.set_line_width(lw); c.stroke()
        ribbon(c, o["l"], o["s"], (*red, a), w, h)
    elif kind == "thing":
        c.translate(0, math.sin(t*2 + o["x"])*6); c.scale(s*o["k"], s*o["k"])
        c.new_path(); c.arc(0, 0, 104, 0, 6.3); c.set_source_rgba(1, 1, 1, 0.2); c.fill(); E.thing(c, o["thing"], t)
    elif kind == "count":
        c.scale(s, s); txt = number(o, ease(u/max(0.5, min(2.2, (o["t1"] - o["t"])*0.6)))); y = o["s"]*0.36
        c.new_path(); W.outline(c, txt, -W.width(txt, o["s"])/2, y, o["s"]); c.set_source_rgba(*INKY, 0.95); c.set_line_width(o["s"]*0.16); c.set_line_join(1); c.stroke(); W.put(c, txt, 0, y, o["s"], (1, 0.84, 0.3))
    elif kind == "list":
        c.rotate(-0.018); c.scale(s, s); shadow_rect(c, -w/2, -h/2, w, h, 14); rrect(c, -w/2, -h/2, w, h, 14); fs(c, hexc("f6ecd6"), 4)
        W.put(c, o["tl"], 0, -h/2 + o["ts"]*1.25, o["ts"], LINE); y = -h/2 + o["th"]
        c.move_to(-w/2 + 40, y - 4); c.line_to(w/2 - 40, y - 4); stroke(c, 3); y += 14
        each = min(1.1, max(0.4, (o["t1"] - o["t"] - 0.6)/max(1, len(o["rows"]))))
        for i, ((rows, z), hh) in enumerate(zip(o["rows"], o["hs"])):
            k = clamp((u - 0.35 - i*each)/0.25)
            if k > 0:
                q = back_out(k); c.save(); c.translate(-w/2 + 66, y + hh/2 - 6); c.scale(S(q), S(q)); c.new_path(); c.arc(0, 0, 21, 0, 6.3); c.set_source_rgba(*hexc("5a9a4a")); c.fill(); c.move_to(-9, 0); c.line_to(-2, 8); c.line_to(10, -8); stroke(c, 5, (1, 1, 1)); c.restore()
                lead = W.leading(rows[0])
                for j, one in enumerate(rows): W.put(c, one, -w/2 + 110, y + lead*z*j + z*0.98, z, (*LINE, k), "start")
            y += hh
    elif kind == "swap":
        cw = o["cw"]
        for i, (rows, z) in enumerate(o["two"]):
            q = pop(u, i*0.7, 0.3)
            if u < i*0.7: continue
            c.save(); c.translate((-1 if i == 0 else 1)*(cw/2 + 55), 0); c.rotate(-0.025 if i == 0 else 0.025); c.scale(S(q)*s, S(q)*s); shadow_rect(c, -cw/2, -h/2, cw, h, 16); rrect(c, -cw/2, -h/2, cw, h, 16); fs(c, hexc("f6ecd6" if i == 0 else "f7c9a8"), 4); ribbon(c, rows, z, LINE, cw, h); c.restore()
        k = ease((u - 0.35)/0.4)*42
        if k > 1: c.move_to(-34, 0); c.line_to(-34 + k, 0); stroke(c, 12, (1, 1, 1)); poly(c, [(-34 + k + 24, 0), (-34 + k - 2, -22), (-34 + k - 2, 22)]); c.set_source_rgb(1, 1, 1); c.fill()
    c.restore()


def weather(c, st, kind, t):
    if kind == "rain":
        c.set_source_rgba(0.1, 0.14, 0.26, 0.26); c.paint()
        for i in range(120):
            x = (i*97.3 + t*-190) % (st.w + 200) - 100; y = (i*173.7 + t*(1500 + (i % 5)*160)) % (st.h + 160) - 80
            c.move_to(x, y); c.line_to(x - 7, y + 46)
        c.set_source_rgba(0.82, 0.9, 1, 0.5); c.set_line_width(3); c.set_line_cap(1); c.stroke()
    elif kind == "wind":
        for i in range(9):
            u = (t*0.75 + i*0.137) % 1; x = lerp(-420, st.w + 160, u); y = st.h*(0.12 + 0.075*i) + math.sin(t*2 + i)*22
            c.move_to(x, y); c.curve_to(x + 120, y - 26, x + 210, y + 26, x + 320, y - 4); c.set_source_rgba(1, 1, 1, 0.42*math.sin(u*math.pi)); c.set_line_width(5); c.set_line_cap(1); c.stroke()
            lx = (i*331 + t*760) % (st.w + 300) - 150; ly = st.h*(0.2 + 0.07*i) + math.sin(t*5 + i*2)*60
            c.save(); c.translate(lx, ly); c.rotate(t*6 + i); c.move_to(-15, 0); c.curve_to(-5, -11, 9, -9, 17, 0); c.curve_to(9, 9, -5, 11, -15, 0); fs(c, hexc("7aa84a"), 2); c.restore()


def falling(c, st, o, lt, folk, shot):
    """Things coming down from above, that bounce off whoever is under them, or off an umbrella."""
    if lt < o["t"]: return
    spans = scenery.drops(o["thing"], shot["scenery"])
    for i in range(int(clamp(o.get("b", 7) or 7, 1, 24))):
        u = lt - o["t"] - i*0.19
        if u < 0: continue
        k = (i*0.618 + 0.21) % 1; a, b = spans[i % len(spans)] if spans else (0.08, 0.92); x = st.w*lerp(a, b, k); size = 0.62 if st.tall else 0.52
        aim = next((p for p in folk if i == 0 and p["who"] == o.get("who")), None)
        ground_ = floor = st.feet + 18 - (i % 3)*26; y0 = scenery.crown()*0.8 if spans else -90; side, go = 0, 330
        # Where everybody is when it gets down to them, which is what it lands on.
        then = o["t"] + i*0.19 + math.sqrt(2*max(1, st.feet - 560*(folk[0]["s"] if folk else 1) - y0)/2600)
        from_ = x
        if aim:      # The one the story says hits somebody comes off the tree and hits them.
            x = along(aim, then)[0]; near = [(st.w*(lo + 0.05), st.w*(hi - 0.05)) for lo, hi in spans or ()]
            from_ = min((clamp(x, lo, hi) for lo, hi in near), key=lambda q: abs(q - x), default=x)
        for cx, half, rim, top in roofs(st, folk, then):
            q = (x - cx)/half
            if abs(q) < 1: floor = rim - (rim - top)*math.sqrt(1 - q*q); side = 1 if q > 0 else -1; go = max(330, (half*(1 - abs(q)) + 60)/0.32); break
        else:
            for p in folk:
                near = along(p, then)[0]
                if abs(x - near) < 62*p["s"]: floor = p["top"] + 14; side = 1 if x >= near else -1; break
        hit = math.sqrt(2*max(1, floor - y0)/2600)
        if u < hit: y = y0 + 1300*u*u; x = lerp(from_, x, u/hit)
        else:
            v = u - hit
            if side: x += side*(go*min(v, 0.32) + 330*max(0, min(v, 0.75) - 0.32)); y = min(ground_, floor - 420*v + 1300*v*v)
            else: y = floor - abs(math.sin(min(v, 0.5)*math.pi/0.25))*46*max(0, 1 - v*2)
        c.save(); c.translate(x, y - 20); c.rotate(min(u, 1.1)*(3 if i % 2 else -3)); c.scale(size, size); scenery.fruit(c, o["thing"]); c.restore()


def puddle(c, st, t):
    """Muddy water on the ground people stand on, so that it is stepped over and fallen into."""
    w = min(0.36*st.w, 520)
    for k, col in ((1, "5a4330"), (0.86, "7fa3ad")):
        c.save(); c.translate(st.w/2, st.feet + 6); c.scale(w*k, 46*k); c.new_path()
        for i in range(24): a = i*math.tau/24; r = 1 + 0.07*math.sin(a*3 + 1) + 0.05*math.sin(a*5); (c.line_to if i else c.move_to)(r*math.cos(a), r*math.sin(a))
        c.close_path(); c.restore(); fs(c, hexc(col), 4 if k == 1 else 0.1)
    for i in range(3):
        u = (t*0.3 + i/3) % 1; c.save(); c.translate(st.w/2 + (i - 1)*w*0.4, st.feet + 6); c.scale(1, 0.18); c.new_path(); c.arc(0, 0, 20 + 60*u, 0, 6.3); c.restore(); c.set_source_rgba(1, 1, 1, 0.4*(1 - u)); c.set_line_width(4); c.stroke()


def lying(c, st, shot):
    """What fell here earlier in the scene, still on the ground."""
    size = 0.62 if st.tall else 0.52
    for n, (thing, many) in enumerate(shot["lying"]):
        spans = scenery.drops(thing, shot["scenery"])
        for i in range(many):
            a, b = spans[i % len(spans)] if spans else (0.08, 0.92); x = st.w*lerp(a, b, (i*0.618 + 0.21 + n*0.37) % 1)
            c.save(); c.translate(x, st.feet - 2 - (i % 3)*26); c.rotate(3.3 if i % 2 else -3.3); c.scale(size, size); scenery.fruit(c, thing); c.restore()


# ---------------------------------------------------------------- a frame
class Film:
    def __init__(self, a):
        self.st = Stage(a.shape, a.captions); self.p = P.load(a.plan, a.timing, a.words)
        self.banner = banner.Banner(self.p["promo"], os.path.dirname(os.path.abspath(a.plan))) if self.p.get("promo") else None
        if self.banner: self.st.panel = self.banner.panel
        self.cast = {k: dressed(v) for k, v in self.p["cast"].items()}
        self.loud = listen(a.voice); self.shots = []
        for s in self.p["shots"]:
            folk = stand(self.st, s, self.cast); self.shots.append((s, folk, [{**o, "shot": s} for o in lay_out(self.st, s, folk)]))

    def draw(self, t):
        st = self.st; s, folk, shows = next((x for x in reversed(self.shots) if t >= x[0]["t0"] - 1e-6), self.shots[0])
        lt = t - s["t0"]; surf = cairo.ImageSurface(cairo.FORMAT_RGB24, st.w, st.h); c = cairo.Context(surf)
        cam = zoomed(st, s, folk, lt); z, fx, fy, sx, sy = cam; m = E.MOODS.get(s.get("time"), E.MOODS["day"])
        c.save(); zz = 1 + (z - 1)*0.62; c.translate(lerp(fx, sx, 0.62), lerp(fy, sy, 0.62)); c.scale(zz, zz); c.translate(-fx, -fy + st.up)
        PLACES.get(s["place"], PLACES["village"])(c, t, m, st.up); scenery.draw(c, t, m, st.up, s["scenery"])
        if self.banner and s["banner"] == "back": self.banner.behind(c, st)
        c.restore()
        c.save(); c.translate(sx, sy); c.scale(z, z); c.translate(-fx, -fy)
        if "puddle" in s["scenery"]: puddle(c, st, t)
        lying(c, st, s)
        if self.banner and s["banner"] == "front": self.banner.front(c, st)
        # Whoever holds an umbrella for others stands in front of them, so that nobody hides the pole.
        for p in sorted(folk, key=lambda p: (down(p, s, lt), any(one for _, one in p["roof"] or []))): draw_person(c, st, s, p, t, lt, self.loud)
        for o in shows:
            if o["kind"] == "fall": falling(c, st, o, lt, folk, s)
        c.restore()
        weather(c, st, s.get("weather"), t)
        E.dust(c, t, m["dust"]); E.vignette(c, 0.42)
        for o in shows:
            if o["kind"] != "fall": sign(c, st, o, lt, t, cam, folk)
        return surf


def listen(path):
    """How loud the voice is at a moment, for the mouths: nought to one."""
    if not path or not os.path.exists(path): return lambda t: 0.5 + 0.5*math.sin(t*23)
    with wave.open(path) as w:
        rate, n, ch = w.getframerate(), w.getnframes(), w.getnchannels()
        if w.getsampwidth() != 2: return lambda t: 0.5 + 0.5*math.sin(t*23)
        x = np.frombuffer(w.readframes(n), "<i2").astype(np.float32).reshape(-1, ch).mean(axis=1)
    hop = rate//30; x = x[:len(x)//hop*hop].reshape(-1, hop); r = np.sqrt((x**2).mean(axis=1)); top = np.percentile(r, 92) or 1; r = np.clip(r/top, 0, 1)
    return lambda t: float(r[min(len(r) - 1, max(0, int(t*30)))])


def save(surf, path):
    img = Image.frombuffer("RGB", (surf.get_width(), surf.get_height()), bytes(surf.get_data()), "raw", "BGRX", surf.get_stride(), 1)
    img.save(path + ".part", "PNG" if path.endswith(".png") else "JPEG", **({} if path.endswith(".png") else dict(quality=90, subsampling=0))); os.replace(path + ".part", path)


_film = None
def start(a):
    global _film
    signal.signal(signal.SIGTERM, signal.SIG_DFL); signal.signal(signal.SIGINT, signal.SIG_IGN); os.nice(5); _film = Film(a)
def one(job):
    n, path = job; save(_film.draw(n/E.FPS), path); return n


def frames(a):
    total = json.load(open(a.timing, encoding="utf-8"))["frames"]; os.makedirs(a.out, exist_ok=True)
    todo = [(n, p) for n in range(total) if not os.path.exists(p := os.path.join(a.out, f"f{n:04d}.jpg"))]
    print(f"{total} frames, {total - len(todo)} drawn already", flush=True)
    if not todo: return
    pool = mp.get_context("spawn").Pool(max(1, a.workers), start, (a,))
    def stop(*_): pool.terminate(); os._exit(143)
    signal.signal(signal.SIGTERM, stop); signal.signal(signal.SIGINT, stop)
    done = total - len(todo)
    for _ in pool.imap_unordered(one, todo, chunksize=6):
        done += 1
        if done % 30 == 0 or done == total: print(f"drawn {done}", flush=True)
    pool.close(); pool.join()


def sheets(a):
    """Two small pictures of every scene, early and at its fullest, on numbered sheets: to look a plan over before it is drawn."""
    from PIL import ImageDraw, ImageFont
    f = Film(a); os.makedirs(a.out, exist_ok=True); tall = f.st.tall
    cell, cols, rows = ((300, 533), 6, 2) if tall else ((520, 292), 4, 3)
    each = cols*rows//2; font = ImageFont.load_default(size=22)
    lo, hi = (int(x) for x in (a.at or "0,99999").split(","))
    picked = [s for s, _, _ in f.shots if lo <= s["from"] <= hi]
    for n in range(0, len(picked), each):
        some = picked[n:n + each]; page = Image.new("RGB", (cols*cell[0], -(-len(some)*2//cols)*(cell[1] + 30)), "white"); pen = ImageDraw.Draw(page)
        for i, s in enumerate(some):
            long = s["t1"] - s["t0"]; last = max([x["t"] for x in s["acts"] + s["shows"]], default=long*0.6)
            for j, lt in enumerate((min(1.0, long*0.3), min(long - 0.08, max(long*0.6, last + 1.0)))):
                q = i*2 + j; x, y = q % cols*cell[0], q//cols*(cell[1] + 30); surf = f.draw(s["t0"] + lt)
                img = Image.frombuffer("RGB", (surf.get_width(), surf.get_height()), bytes(surf.get_data()), "raw", "BGRX", surf.get_stride(), 1)
                page.paste(img.resize((cell[0] - 4, cell[1]), Image.LANCZOS), (x + 2, y + 30)); pen.text((x + 8, y + 2), f"shot {s['from']} {'early' if j == 0 else 'late'}", (0, 0, 0), font=font)
        page.save(os.path.join(a.out, f"sheet-{n//each:03d}.jpg"), quality=86)


def person(a):
    d = dressed(json.load(open(a.look, encoding="utf-8"))); E.setup(720, 1000); surf = cairo.ImageSurface(cairo.FORMAT_RGB24, 720, 1000); c = cairo.Context(surf)
    g = cairo.LinearGradient(0, 0, 0, 1000)
    for at, col in ((0, "bfe3ee"), (0.78, "fdeccb"), (0.78, "a9c77b"), (1, "8fb565")): g.add_color_stop_rgba(at, *hexc(col))
    c.set_source(g); c.paint(); k = min(1.56, 860/height(d))
    c.translate(360, 940); c.scale(k, k); c.save(); c.scale(1, 0.14); c.arc(0, 0, 112, 0, 6.3); c.set_source_rgba(0, 0, 0, 0.22); c.fill(); c.restore()
    E.character(c, d, 0.4, "hips" if d.get("female") else "idle", "happy", False, False, None, 0, 3); save(surf, a.out)


if __name__ == "__main__":
    q = argparse.ArgumentParser(); q.add_argument("what", choices=("frames", "still", "sheets", "person"))
    for name in ("plan", "timing", "out", "voice", "words", "look"): q.add_argument("--" + name)
    q.add_argument("--shape", default="tall"); q.add_argument("--captions", default="bottom"); q.add_argument("--workers", type=int, default=4); q.add_argument("--at", default="")
    a = q.parse_args()
    if a.what == "frames": frames(a)
    elif a.what == "person": person(a)
    elif a.what == "sheets": sheets(a)
    else:
        f = Film(a); os.makedirs(a.out, exist_ok=True)
        for t in (float(x) for x in a.at.split(",")): save(f.draw(t), os.path.join(a.out, f"{a.shape}-{t:07.2f}.jpg"))
