"""Animals. They stand, talk and act on the same bones as the people, so every pose, prop and place works for them;
what makes one a cat is its head, its tail, its paws and its fur. They wear only what they were given."""
import math

import engine as E
from engine import darker, ellipse, fs, hexc, poly, rrect, shade, stroke, LINE

PINK, DARK, WHITE = hexc("f0a0a0"), hexc("2a1f1c"), (0.99, 0.98, 0.95, 1)

#: fur, belly, legs or paws if they differ; then ears, muzzle, tail, and what else it has.
KINDS = {
    "cat":       dict(fur="e8923a", belly="fdf0dc", ears="point", face="small", tail="long", whiskers=True),
    "dog":       dict(fur="c98a4b", belly="f6e6cc", ears="flop", face="snout", tail="short"),
    "rabbit":    dict(fur="d9d3cc", belly="fbf7f2", ears="long", face="small", tail="puff", teeth=True),
    "mouse":     dict(fur="a9a4ab", belly="ece6e6", ears="round", face="small", tail="thin", whiskers=True, teeth=True),
    "monkey":    dict(fur="8a5a35", belly="ecc79c", ears="side", face="monkey", tail="long"),
    "pig":       dict(fur="f3a9b0", belly="fbd0d2", ears="fold", face="pig", tail="curl", paws="8a5560"),
    "cow":       dict(fur="f4efe6", belly="fbf8f2", ears="leaf", face="broad", tail="tuft", horns="short", paws="3a302c", mark="4a3a34", marks="patches"),
    "buffalo":   dict(fur="6d6670", belly="8f8790", ears="leaf", face="broad", tail="tuft", horns="wide", paws="2f2a30"),
    "goat":      dict(fur="efe6d6", belly="fbf6ec", ears="leaf", face="broad", tail="short", horns="back", paws="4a3c34", beard=True),
    "horse":     dict(fur="a5673a", belly="c98f60", ears="small", face="broad", tail="hair", paws="33261f", mane="33211a"),
    "tiger":     dict(fur="f08a2c", belly="fdf1e0", ears="round", face="small", tail="long", whiskers=True, mark="2a1f1c", marks="stripes"),
    "lion":      dict(fur="e0aa52", belly="f6e0b4", ears="round", face="small", tail="tuft", mane="9a5424"),
    "fox":       dict(fur="e4702c", belly="fdf4ea", ears="point", face="small", tail="bush", paws="3a2622"),
    "bear":      dict(fur="8a5c3a", belly="c79a6c", ears="round", face="snout", tail="puff"),
    "elephant":  dict(fur="9aa4b2", belly="bcc5d0", ears="flap", face="trunk", tail="tuft"),
    "frog":      dict(fur="5fae4b", belly="e2efb4", ears="none", face="wide", tail="none", eyes="top"),
    "lizard":    dict(fur="35b8a6", belly="d3f0dc", ears="none", face="wide", tail="lizard", eyes="top", mark="e8763a", marks="spots"),
    "crocodile": dict(fur="5b8a4a", belly="dfe3ae", ears="none", face="wide", tail="lizard", eyes="top", fangs=True),
    "chicken":   dict(fur="f7f0e2", belly="fffaf0", ears="none", face="beak", tail="feathers", legs="eea63a", comb=True),
    "duck":      dict(fur="f8d64e", belly="fdeea6", ears="none", face="bill", tail="feathers", legs="ee9430"),
    "bird":      dict(fur="4f9ad0", belly="dcecf6", ears="none", face="beak", tail="feathers", legs="e8963a"),
}


def dress(d, look, colour):
    """The colours of an animal where the plan named none, and no shirt nobody asked for."""
    kind = KINDS[look["animal"]]; fur = colour(look.get("skin")) or hexc(kind["fur"]); legs = hexc(kind["legs"]) if kind.get("legs") else fur
    asked, own = look.get("marks"), kind.get("marks")
    d.update(animal=look["animal"], skin=fur, belly=colour(look.get("belly")) or hexc(kind["belly"]),
             mark=colour(look.get("markings")) or (hexc(kind["mark"]) if kind.get("mark") else darker(fur, 0.6)),
             marks=None if asked == "none" else asked or own or ("stripes" if look.get("markings") else None),
             mane=(colour(look.get("hairColour")) or hexc(kind["mane"])) if kind.get("mane") else None,
             hair="none", hair_col=darker(fur, 0.55), bare=not look.get("top"), nude=not look.get("bottom") and look.get("bottomKind") != "dress")
    if d["bare"]: d["shirt"] = fur
    if not look.get("bottom"): d["pants"] = legs; d["skirt"] = d["sampot"] = None
    elif legs != fur and look.get("bottomKind") not in (None, "trousers"): d["pants"] = legs
    d["paw"], d["iris"] = colour(look.get("paws")), colour(look.get("eyes"))
    if not look.get("shoes"): d["shoes"] = d["paw"] or (hexc(kind["paws"]) if kind.get("paws") else legs)
    return d


def taller(d):
    """How far its ears or horns stand up over a person's head."""
    if not d.get("animal"): return 0
    kind = KINDS[d["animal"]]; up = {"long": 70, "point": 26, "small": 18}.get(kind["ears"], 0)
    if not d.get("chibi"): up = up*1.28 + 26
    return max(up, {"wide": 36, "short": 10, "back": 30}.get(kind.get("horns"), 0), 14 if kind.get("comb") else 0)


def pair(draw):
    for s in (-1, 1): draw(s)


def oval(c, x, y, rx, ry, turn=0.0):
    c.save(); c.translate(x, y); c.rotate(turn); c.new_path(); ellipse(c, 0, 0, rx, ry); c.restore()


def marking(c, d, clip, spots, stripes):
    """Stripes, spots or patches on whatever `clip` outlines."""
    if not d.get("marks"): return
    c.save(); c.new_path(); clip(); c.clip(); c.set_source_rgba(*d["mark"])
    if d["marks"] == "stripes":
        for side, y, long in stripes: poly(c, [(side*70, y - 8), (side*70, y + 8), (side*(70 - long), y + 3)]); c.fill()
    else:
        for x, y, r in spots:
            r = r if d["marks"] == "patches" else r*0.4; oval(c, x, y, r*1.15, r); c.fill()
    c.restore()


def tail(c, d, t, legh, wid):
    kind = KINDS[d["animal"]]["tail"]; fur, sway = d["skin"], math.sin(t*2.3)*0.09
    if kind == "none": return
    c.save(); c.translate(-34*wid, -legh + 6); c.rotate(sway)
    def rope(path, w, col=fur):
        path(); c.set_line_cap(1); c.set_line_width(w + 7); c.set_source_rgb(*LINE[:3]); c.stroke(); path(); c.set_line_width(w); c.set_source_rgba(*col); c.stroke()
    swing = lambda: (c.new_path(), c.move_to(0, 0), c.curve_to(-60, 34, -104, -14, -76, -84))
    hang = lambda: (c.new_path(), c.move_to(0, 0), c.curve_to(-50, 0, -62, 40, -56, 96))
    if kind == "long":
        rope(swing, 17)
        if d.get("paw"): c.new_path(); c.move_to(-87, -52); c.curve_to(-85, -62, -82, -72, -76, -84); c.set_line_width(17); c.set_source_rgba(*d["paw"]); c.stroke()
        if d.get("marks") == "stripes":
            c.set_source_rgba(*d["mark"]); c.set_line_width(7)
            for a, b in (((-84, -22), (-98, -30)), ((-82, -42), (-96, -48)), ((-34, 4), (-36, 18))): c.move_to(*a); c.line_to(*b); c.stroke()
    elif kind == "thin": rope(swing, 6, PINK)
    elif kind == "tuft":
        rope(hang, 8); poly(c, [(-64, 86), (-46, 88), (-44, 118), (-58, 132), (-72, 116)]); fs(c, d.get("mane") or darker(fur, 0.5))
    elif kind == "hair":
        shade(c, lambda: (c.move_to(4, -10), c.curve_to(-70, -14, -76, 60, -60, 128), c.curve_to(-40, 100, -30, 50, 6, 16), c.close_path()), lambda: c.rectangle(-40, -20, 60, 160), d["mane"], darker(d["mane"]))
    elif kind == "bush":
        shape = lambda: (c.move_to(6, -8), c.curve_to(-60, 40, -128, 10, -100, -96), c.curve_to(-74, -60, -46, -50, 6, 14), c.close_path())
        shade(c, shape, lambda: c.rectangle(-50, -100, 80, 160), fur, darker(fur)); c.save(); c.new_path(); shape(); c.clip(); oval(c, -100, -88, 34, 34); c.set_source_rgba(*d["belly"]); c.fill(); c.restore(); c.new_path(); shape(); stroke(c)
    elif kind == "short": rope(lambda: (c.new_path(), c.move_to(0, 0), c.curve_to(-26, 0, -44, -18, -46, -46)), 15)
    elif kind == "puff": oval(c, -20, 2, 19, 18); fs(c, d["belly"])
    elif kind == "curl": rope(lambda: (c.new_path(), c.move_to(0, 0), c.curve_to(-40, 6, -50, -34, -28, -30), c.curve_to(-10, -26, -24, 2, -52, -14)), 7)
    elif kind == "lizard":
        shade(c, lambda: (c.move_to(24, -26), c.curve_to(-50, -10, -70, 70, -138, 66), c.curve_to(-160, 64, -160, 50, -144, 50), c.curve_to(-90, 100, -20, 90, 30, 30), c.close_path()), lambda: c.rectangle(-170, 60, 220, 60), fur, darker(fur))
    elif kind == "feathers":
        for a in (0.55, 0.2, -0.15): c.save(); c.rotate(a); oval(c, -44, -24, 40, 14, 0.5); fs(c, darker(fur, 0.8 + 0.15*(a < 0.3))); c.restore()
    c.restore()


def chest(c, d, body):
    """The lighter belly and the markings, when no shirt hides them."""
    c.save(); c.new_path(); body(); c.clip(); oval(c, 0, -52, 36, 78); c.set_source_rgba(*d["belly"]); c.fill(); c.restore()
    marking(c, d, body, [(-44, -128, 26), (46, -84, 30), (-46, -34, 24), (30, -150, 14)], [(s, y, 34) for s in (-1, 1) for y in (-136, -104, -72, -40)])
    c.new_path(); body(); stroke(c)


def head(c, d, t, ex, blink):
    kind = KINDS[d["animal"]]; fur, dark, light = d["skin"], darker(d["skin"], 0.84), d["belly"]; ears, face, top = kind["ears"], kind["face"], kind.get("eyes") == "top"
    twitch = 0.09*max(0, math.sin(t*1.7))**12
    if d.get("mane") and d["animal"] == "lion":
        c.new_path()
        for i in range(14): a = i*math.tau/14; c.new_sub_path(); c.arc(56*math.cos(a), 2 + 54*math.sin(a), 21, 0, 6.3)
        c.set_source_rgb(*LINE[:3]); c.set_line_width(6.4); c.stroke_preserve(); c.set_source_rgba(*d["mane"]); c.fill(); oval(c, 0, 2, 58, 56); c.set_source_rgba(*d["mane"]); c.fill()
    if d.get("mane") and d["animal"] == "horse": rrect(c, 8, -66, 46, 128, 22); fs(c, d["mane"])
    if kind.get("comb"):
        for x, y, r in ((-16, -56, 12), (2, -64, 15), (20, -56, 12)): oval(c, x, y, r, r); fs(c, hexc("d8332e"))

    def horn(s):
        if kind.get("horns") == "short": poly(c, [(s*16, -44), (s*36, -36), (s*44, -74)])
        elif kind.get("horns") == "back": c.new_path(); c.move_to(s*10, -46); c.curve_to(s*16, -84, s*40, -96, s*56, -88); c.curve_to(s*42, -80, s*34, -64, s*32, -42); c.close_path()
        elif kind.get("horns") == "wide": c.new_path(); c.move_to(s*20, -46); c.curve_to(s*70, -46, s*92, -64, s*84, -102); c.curve_to(s*112, -62, s*84, -14, s*34, -22); c.close_path()
        else: return
        fs(c, hexc("e8dcc0") if kind["horns"] != "wide" else hexc("4a444c"))
    pair(horn)

    def ear(s):
        c.save(); c.rotate(s*twitch)
        if ears in ("point", "small"):
            k = 1 if ears == "point" else 0.8; poly(c, [(s*47, -16), (s*44*k, -50 - 40*k), (s*8, -44)]); fs(c, fur)
            poly(c, [(s*40, -30), (s*40*k, -44 - 32*k), (s*19, -44)]); c.set_source_rgba(*(PINK if ears == "point" else dark)); c.fill()
        elif ears == "long":
            oval(c, s*21, -88, 14, 48, s*0.14); fs(c, fur); oval(c, s*21, -86, 7, 34, s*0.14); c.set_source_rgba(*PINK); c.fill()
        elif ears == "round":
            r = 27 if d["animal"] == "mouse" else 18; x, y = (44, -44) if r > 20 else (38, -42); oval(c, s*x, y, r, r); fs(c, fur); oval(c, s*x, y, r*0.6, r*0.6); c.set_source_rgba(*(PINK if r > 20 else light)); c.fill()
        elif ears == "side": oval(c, s*50, -4, 17, 19); fs(c, fur); oval(c, s*51, -4, 10, 12); c.set_source_rgba(*light); c.fill()
        elif ears == "leaf": oval(c, s*58, -16, 23, 11, s*0.3); fs(c, fur); oval(c, s*59, -15, 14, 5.5, s*0.3); c.set_source_rgba(*PINK); c.fill()
        elif ears == "fold": poly(c, [(s*44, -22), (s*50, -66), (s*14, -46)]); fs(c, fur); poly(c, [(s*50, -66), (s*20, -50), (s*42, -34)]); fs(c, dark, 2.6)
        elif ears == "flap": oval(c, s*68, -2, 38, 50, -s*0.12); fs(c, fur); oval(c, s*70, 2, 26, 36, -s*0.12); c.set_source_rgba(*PINK, 0.55) if len(PINK) == 3 else c.set_source_rgba(*PINK[:3], 0.55); c.fill()
        c.restore()
    if ears != "flop": pair(ear)

    # the head itself
    if top: skull = lambda: (c.move_to(-54, 8), c.curve_to(-56, -46, -30, -50, 0, -50), c.curve_to(30, -50, 56, -46, 54, 8), c.curve_to(52, 44, 26, 56, 0, 56), c.curve_to(-26, 56, -52, 44, -54, 8), c.close_path())
    elif face == "broad": skull = lambda: (c.move_to(-43, -18), c.curve_to(-42, -60, 42, -60, 43, -18), c.curve_to(42, 16, 38, 58, 0, 58), c.curve_to(-38, 58, -42, 16, -43, -18), c.close_path())
    else: skull = lambda: (c.move_to(-51, -2), c.curve_to(-52, -66, 52, -66, 51, -2), c.curve_to(50, 40, 26, 56, 0, 56), c.curve_to(-26, 56, -50, 40, -51, -2), c.close_path())
    if top:
        pair(lambda s: (oval(c, s*27, -42, 22, 22), fs(c, fur)))
    shade(c, skull, lambda: (c.move_to(22, -76), c.curve_to(40, 0, 36, 30, 12, 76), c.line_to(80, 76), c.line_to(80, -76), c.close_path()), fur, dark)
    marking(c, d, skull, [(-34, -26, 20), (38, 6, 20), (6, -44, 13)], [(s, y, 28) for s in (-1, 1) for y in (0, 20)])
    if d.get("marks") == "stripes":
        c.set_source_rgba(*d["mark"])
        for x, low in ((-13, -34), (0, -28), (13, -34)): poly(c, [(x - 4, -58), (x + 4, -58), (x, low)]); c.fill()
    if face == "monkey":
        c.save(); c.new_path(); skull(); c.clip(); c.new_path(); pair(lambda s: ellipse(c, s*17, -10, 23, 24)); ellipse(c, 0, 30, 38, 27); c.set_source_rgba(*light); c.fill(); c.restore()
    if d["animal"] == "fox":
        c.save(); c.new_path(); skull(); c.clip(); pair(lambda s: (oval(c, s*34, 34, 32, 26), c.set_source_rgba(*light), c.fill())); c.restore()
    c.new_path(); skull(); stroke(c)
    if ears == "flop":
        pair(lambda s: (c.new_path(), c.move_to(s*26, -50), c.curve_to(s*56, -58, s*72, -20, s*64, 18), c.curve_to(s*58, 34, s*44, 24, s*44, 2), c.curve_to(s*44, -18, s*40, -32, s*26, -50), c.close_path(), fs(c, darker(fur, 0.72))))
    if d.get("mane") and d["animal"] == "horse": poly(c, [(-14, -56), (18, -56), (10, -22), (-2, -30), (-8, -18)]); fs(c, d["mane"], 2.6)

    eyes(c, d, ex, blink, 27 if top else 25 if face == "trunk" else 19, -44 if top else -10)
    if not d.get("mask"): muzzle(c, d, ex, kind, face, light)
    if d.get("goggles"):
        y = -42 if top else -10; x = 27 if top else 19; c.new_path(); c.move_to(-52, y - 2); c.line_to(52, y - 2); stroke(c, 5)
        pair(lambda s: (oval(c, s*x, y, 18, 18), fs(c, d["goggles"], 3), oval(c, s*x - 5, y - 6, 4.5, 4.5), c.set_source_rgba(1, 1, 1, 0.75), c.fill()))
    if d.get("glasses"): pair(lambda s: (oval(c, s*(27 if top else 19), -44 if top else -10, 16, 16), stroke(c, 3)))
    if d.get("mask"):
        puff = 3*ex.get("talk", 0); c.new_path(); c.move_to(-49, 8); c.curve_to(-18, 0, 18, 0, 49, 8); c.curve_to(48, 40, 28, 58 + puff, 0, 60 + puff); c.curve_to(-28, 58 + puff, -48, 40, -49, 8); c.close_path(); fs(c, d["mask"], 3)
        for y in (24, 36): c.new_path(); c.move_to(-24, y); c.curve_to(-10, y + 3, 10, y + 3, 24, y); stroke(c, 1.8, darker(d["mask"], 0.7))
    if d.get("earrings"): pair(lambda s: (oval(c, s*50, 18, 5, 5), fs(c, hexc("f0c23a"), 2)))


def eyes(c, d, ex, blink, x, y):
    brow = ex.get("brow", 0)
    for s in (-1, 1):
        at = s*x; c.new_path()
        if d.get("goggles"): continue
        if ex.get("laugh"): c.move_to(at - 11, y + 4); c.curve_to(at - 6, y - 10, at + 6, y - 10, at + 11, y + 4); stroke(c, 4)
        elif blink or ex.get("shut"): c.move_to(at - 11, y); c.curve_to(at - 5, y + 5, at + 5, y + 5, at + 11, y); stroke(c, 3.6)
        else:
            big = 1.22 if ex.get("wide") else 1; oval(c, at, y, 12*big, 13*big); fs(c, d.get("iris") or WHITE, 2.6)
            look = ex.get("look", 0)*1.2; small = 0.7 if ex.get("wide") else 1; oval(c, at + look, y + 1, 6.4*small, 8*small); c.set_source_rgba(*DARK); c.fill(); oval(c, at + look - 2.4, y - 2.6, 2.3, 2.3); c.set_source_rgb(1, 1, 1); c.fill()
        if brow and not (ex.get("laugh") and y < -30):
            inner, outer = (brow, -2) if brow > 0 else (brow*0.9, -brow*0.35); up = y - (17 if y < -30 else 20)
            c.new_path(); c.move_to(at + s*11, up + outer); c.line_to(at - s*10, up + inner); c.set_source_rgba(*d["hair_col"]); c.set_line_width(5); c.set_line_cap(1); c.stroke()


def mouth(c, ex, y, w, smile_from=0.0):
    """A closed smile or frown, or an open mouth, with its middle at y."""
    red, sm = hexc("6a1f1c"), ex.get("smile", 0); c.new_path()
    open_ = 1 + 0.35*ex.get("talk", 0) if ex.get("laugh") else ex.get("talk") or (0.8 if ex.get("mouth_o") else 0)
    if open_:
        deep = (20 if ex.get("laugh") else 4 + 13*open_)*(open_ if ex.get("laugh") else 1); wide = w*(1 if ex.get("laugh") else 0.62)
        c.move_to(-wide, y); c.curve_to(-wide*0.5, y + 4, wide*0.5, y + 4, wide, y); c.curve_to(wide*0.9, y + deep*1.25, -wide*0.9, y + deep*1.25, -wide, y); c.close_path(); fs(c, red, 2.6)
        if deep > 9: oval(c, 0, y + deep*0.72, wide*0.45, deep*0.2); c.set_source_rgba(*hexc("d9706a")); c.fill()
    else: c.move_to(-w, y - sm*0.7); c.curve_to(-w*0.5, y + sm*0.9 + 2, w*0.5, y + sm*0.9 + 2, w, y - sm*0.7); stroke(c, 3)


def muzzle(c, d, ex, kind, face, light):
    if face in ("small", "snout"):
        big = face == "snout"; pair(lambda s: (oval(c, s*(12 if big else 11), 23, 18 if big else 15, 15 if big else 12), c.set_source_rgba(*light), c.fill()))
        mouth(c, ex, 31, 15 if big else 12)
        if kind.get("teeth") and not d.get("mask"): rrect(c, -6, 30, 12, 11, 2); fs(c, WHITE, 2); c.new_path(); c.move_to(0, 31); c.line_to(0, 40); stroke(c, 1.6)
        c.new_path(); c.move_to(0, 16); c.line_to(0, 29); stroke(c, 2.6)
        if big: oval(c, 0, 13, 12, 8.5); c.set_source_rgba(*DARK); c.fill(); oval(c, -4, 10, 3, 2); c.set_source_rgba(1, 1, 1, 0.6); c.fill()
        else: poly(c, [(-8, 9), (8, 9), (0, 18)]); fs(c, DARK if d["animal"] in ("fox", "tiger", "lion") else PINK, 2.4)
        if kind.get("whiskers"):
            for s in (-1, 1):
                for y0, y1 in ((20, 13), (25, 25), (30, 37)): c.new_path(); c.move_to(s*27, y0); c.line_to(s*62, y1); stroke(c, 2)
    elif face == "monkey": pair(lambda s: (oval(c, s*4.5, 14, 2.6, 3.2), c.set_source_rgba(*DARK), c.fill())); mouth(c, ex, 32, 18)
    elif face == "pig":
        mouth(c, ex, 38, 14); oval(c, 0, 17, 21, 15); fs(c, darker(d["skin"], 0.9)); pair(lambda s: (oval(c, s*7.5, 17, 3.6, 6), c.set_source_rgba(*darker(d["skin"], 0.5)), c.fill()))
    elif face == "broad":
        if kind.get("beard"): poly(c, [(-12, 50), (12, 50), (0, 92)]); fs(c, light)
        oval(c, 0, 32, 36, 24); fs(c, PINK if d["animal"] == "cow" else light); pair(lambda s: (oval(c, s*14, 22, 4.2, 5.4), c.set_source_rgba(*DARK), c.fill())); mouth(c, ex, 38, 16)
    elif face == "trunk":
        mouth(c, ex, 34, 26); pair(lambda s: (poly(c, [(s*20, 26), (s*32, 22), (s*36, 54)]), fs(c, WHITE, 2.6)))
        sway = 4*math.sin(ex.get("talk", 0)*3); trunk = lambda: (c.move_to(-13, 6), c.curve_to(-18, 40, -20, 70, -4 + sway, 92), c.curve_to(8 + sway, 106, 34 + sway, 100, 36 + sway, 84), c.curve_to(24 + sway, 86, 14, 80, 13, 60), c.curve_to(12, 40, 14, 24, 13, 6), c.curve_to(8, 0, -8, 0, -13, 6), c.close_path())
        shade(c, trunk, lambda: c.rectangle(4, -10, 60, 130), d["skin"], darker(d["skin"], 0.84))
        for y in (20, 36, 52): c.new_path(); c.move_to(-14, y); c.curve_to(-4, y + 5, 4, y + 5, 11, y); stroke(c, 2, darker(d["skin"], 0.6))
    elif face == "wide":
        c.save(); c.new_path(); c.move_to(-50, 18); c.curve_to(-20, 28, 20, 28, 50, 18); c.curve_to(44, 50, 20, 54, 0, 54); c.curve_to(-20, 54, -44, 50, -50, 18); c.close_path(); c.set_source_rgba(*light); c.fill(); c.restore()
        pair(lambda s: (oval(c, s*7, -2, 2.6, 2.6), c.set_source_rgba(*DARK), c.fill())); mouth(c, ex, 20, 38)
        if kind.get("fangs"):
            for q in (-28, -14, 14, 28): poly(c, [(q - 5, 20), (q + 5, 20), (q, 31)]); fs(c, WHITE, 1.8)
    else:
        drop = (20 if ex.get("laugh") else 12*ex.get("talk", 0) + (8 if ex.get("mouth_o") else 0)); w, h = (30, 11) if face == "bill" else (15, 20); gold = hexc("f0982e")
        if drop: c.new_path(); c.move_to(-w*0.8, 16); c.curve_to(-w*0.6, 20 + h*0.4 + drop, w*0.6, 20 + h*0.4 + drop, w*0.8, 16); c.close_path(); fs(c, hexc("b8502a"))
        c.new_path(); c.move_to(-w, 14); c.curve_to(-w*0.5, 0, w*0.5, 0, w, 14)
        if face == "bill": c.curve_to(w*0.7, 14 + h*1.4, -w*0.7, 14 + h*1.4, -w, 14)
        else: c.line_to(0, 14 + h)
        c.close_path(); fs(c, gold)
        if d["animal"] == "chicken": oval(c, 0, 42 + drop*0.6, 7, 11); fs(c, hexc("d8332e"))
