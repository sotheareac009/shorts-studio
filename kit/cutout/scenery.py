"""What stands in a place because the story needs it: the tree the mangoes fall from, the well somebody looks into.

Drawn behind the people and in front of the place, in the place's own space: the floor is y = 800 and the top of the
picture is y = -up. A tree is so big that its leaves run along the top, so that what falls from it falls from it.
"""
import math

import engine as E
from engine import hexc, fs, stroke, rrect, darker, shade
from plan import TREE_OF


def _night(m): return m is E.MOODS["night"]
def crown(): return E.H*(0.225 if E.H > E.W else 0.16)      # how far down from the top the leaves come


def mango_tree(c, t, m, up):
    leaf = hexc("24483c") if _night(m) else hexc("3f8a42"); bark = hexc("332a30") if _night(m) else hexc("76523a")
    top, low = -up, -up + crown(); x = E.W*(0.2 if E.H > E.W else 0.3); wide = 58 if E.H > E.W else 48
    shade(c, lambda: (c.move_to(x - wide*1.5, 806), c.curve_to(x - wide*0.8, 720, x - wide*0.8, 400, x - wide*0.7, low - 40), c.line_to(x + wide*0.7, low - 40),
                      c.curve_to(x + wide*0.8, 400, x + wide*0.9, 720, x + wide*1.7, 806), c.close_path()), lambda: c.rectangle(x + wide*0.15, -up, wide*3, 1700 + up), bark, darker(bark, 0.8))
    for k in range(5):
        y = 720 - k*(720 - low)/5; c.move_to(x - wide*0.4, y); c.curve_to(x - wide*0.2, y - 14, x + wide*0.1, y - 12, x + wide*0.3, y - 2)
    stroke(c, 4, darker(bark, 0.7))
    for ex, w_ in ((E.W*0.62, 34), (E.W*0.02, 26), (E.W*0.88, 20)):      # boughs, out into the leaves
        c.move_to(x, low + 30); c.curve_to(x + (ex - x)*0.3, low - 30, x + (ex - x)*0.7, low - 50, ex, low - 90); c.set_line_cap(1); stroke(c, w_ + 7); c.move_to(x, low + 30); c.curve_to(x + (ex - x)*0.3, low - 30, x + (ex - x)*0.7, low - 50, ex, low - 90); stroke(c, w_, bark)
    r = crown()*0.36; n = int(E.W/(r*1.15)) + 3
    for row, (dy, dark) in enumerate(((0.62, 0.78), (0.3, 0.9), (-0.05, 1.0))):
        for lined in (True, False):      # one edge round the whole row, and none inside it
            for i in range(n):
                cx = (i - 1 + 0.5*(row % 2))*r*1.15; cy = low - r*(0.55 + dy*2.0) + 0.22*r*math.sin(i*2.1 + row); sway = math.sin(t*0.9 + i + row)*4
                c.new_path(); c.arc(cx + sway, cy, r*(1.0 + 0.12*math.sin(i*1.7)), 0, 6.3)
                if lined: stroke(c, 8)
                else: c.set_source_rgba(*darker(leaf, dark if row else 0.74)); c.fill()
        if row < 2: c.rectangle(-300, top - 300, E.W + 600, low - r*(0.55 + dy*2.0) - top + 300); c.set_source_rgba(*darker(leaf, dark if row else 0.74)); c.fill()
    for i in range(n*2):      # tufts, so that it is leaves and not a cloud
        cx = (i*0.5 - 0.7)*r*1.15; cy = low - r*(0.35 + 0.8*((i*0.618) % 1)); c.move_to(cx - 15, cy); c.curve_to(cx - 5, cy + 13, cx + 5, cy + 13, cx + 15, cy)
    stroke(c, 3, darker(leaf, 0.66))
    for i in range(9 if E.H > E.W else 14):
        gx = E.W*((i*0.618 + 0.12) % 1); gy = low + 6 - (i % 3)*r*0.28; sw = math.sin(t*1.3 + i)*0.06; k = 0.42 if E.H > E.W else 0.34
        c.move_to(gx, gy - 58*k - 26); c.line_to(gx + 10*k, gy - 60*k); stroke(c, 4, darker(leaf, 0.6)); c.save(); c.translate(gx, gy); c.rotate(sw); c.scale(k, k); E.thing(c, "mango", 0); c.restore()


CROWNS = (0.2, 0.8)
def coconut_tree(c, t, m, up):
    leaf = hexc("2a5446") if _night(m) else hexc("4f9a4c"); bark = hexc("3a2e30") if _night(m) else hexc("96714c")
    tall = E.H > E.W; low = -up + crown()*0.62; k = 1.9 if tall else 1.45
    for n, at in enumerate(CROWNS):
        x = E.W*at; foot = x + (-90 if n == 0 else 90)*(1 if tall else 1.6)
        c.move_to(foot - 34, 806); c.curve_to(foot - 16, 500, x - 24, 200, x - 15, low); c.line_to(x + 15, low); c.curve_to(x + 14, 200, foot + 22, 500, foot + 36, 806); c.close_path(); fs(c, bark)
        for i in range(1, 12):
            u = i/12; y = 806 + (low - 806)*u; xx = foot + (x - foot)*u**1.4; w_ = 32 - 16*u; c.move_to(xx - w_, y); c.curve_to(xx - w_/2, y + 9, xx + w_/2, y + 9, xx + w_, y)
        stroke(c, 3, darker(bark, 0.7)); c.save(); c.translate(x, low); c.scale(k, k); c.rotate(math.sin(t*0.8 + n)*0.025)
        for i in range(9):
            a = -math.pi*1.13 + i*math.pi*1.26/8; c.save(); c.rotate(a); c.new_path(); c.move_to(0, 0); c.curve_to(60, -36, 140, -24, 178, 34); c.curve_to(120, 14, 60, 12, 0, 12); c.close_path(); fs(c, leaf if i % 2 else darker(leaf, 0.84), 2.2)
            for j in range(3): c.move_to(48 + j*36, -8 + j*5); c.line_to(56 + j*38, 9 + j*7)
            stroke(c, 1.6, darker(leaf, 0.66)); c.restore()
        for q, r_ in ((-20, 20), (4, 27), (25, 17)): c.save(); c.translate(q, r_); c.scale(0.27, 0.27); c.new_path(); c.arc(0, 0, 58, 0, 6.3); fs(c, hexc("6aa04a"), 7); c.restore()
        c.restore()


def well(c, x, m):
    stone, wood = hexc("a9a29a"), hexc("7a5236")
    for s in (-1, 1): rrect(c, x + s*78 - 7, 540, 14, 190, 3); fs(c, wood)
    c.move_to(x - 112, 556); c.line_to(x, 486); c.line_to(x + 112, 556); c.close_path(); fs(c, hexc("a8503a")); c.move_to(x - 78, 600); c.line_to(x + 78, 600); stroke(c, 9, wood); c.move_to(x, 600); c.line_to(x, 668); stroke(c, 4)
    rrect(c, x - 18, 664, 36, 34, 5); fs(c, hexc("8a5a3a")); shade(c, lambda: rrect(c, x - 98, 706, 196, 98, 12), lambda: c.rectangle(x + 40, 700, 80, 120), stone, darker(stone, 0.82))
    for r in range(3):
        for i in range(5): rrect(c, x - 92 + i*38 + (r % 2)*14, 714 + r*29, 32, 23, 6); stroke(c, 2, darker(stone, 0.7))


def jars(c, x, m):
    for dx, s in ((-58, 0.86), (44, 1.0)):
        c.save(); c.translate(x + dx, 804); c.scale(s, s); clay = hexc("b5643c")
        shade(c, lambda: (c.move_to(-34, 0), c.curve_to(-78, -40, -70, -120, -34, -138), c.line_to(34, -138), c.curve_to(70, -120, 78, -40, 34, 0), c.close_path()), lambda: c.rectangle(16, -150, 80, 160), clay, darker(clay, 0.8))
        rrect(c, -44, -154, 88, 20, 8); fs(c, darker(clay, 0.9)); c.restore()


def table(c, x, m):
    wood = hexc("a8764a")
    for q in (-104, -84, 84, 104): rrect(c, x + q - 7, 690, 14, 114, 3); fs(c, darker(wood, 0.75))
    rrect(c, x - 134, 672, 268, 24, 6); fs(c, wood)


def bench(c, x, m):
    """The bamboo platform under every Cambodian house."""
    wood = hexc("c89a5a")
    for q in (-140, -70, 70, 140): rrect(c, x + q - 8, 734, 16, 70, 3); fs(c, darker(wood, 0.7))
    rrect(c, x - 164, 712, 328, 26, 6); fs(c, wood)
    for i in range(1, 13): c.move_to(x - 164 + i*25, 713); c.line_to(x - 164 + i*25, 737)
    stroke(c, 2, darker(wood, 0.7))


def cart(c, x, m):
    wood = hexc("9a6a40"); rrect(c, x - 130, 640, 260, 74, 6); fs(c, wood)
    for i in range(1, 4): c.move_to(x - 130, 640 + i*18); c.line_to(x + 130, 640 + i*18)
    stroke(c, 2, darker(wood, 0.7)); c.move_to(x + 126, 690); c.line_to(x + 230, 740); stroke(c, 11, darker(wood, 0.8)); c.new_path(); c.arc(x - 20, 738, 64, 0, 6.3); stroke(c, 13, darker(wood, 0.6))
    for i in range(6): a = i*math.pi/3; c.move_to(x - 20, 738); c.line_to(x - 20 + 60*math.cos(a), 738 + 60*math.sin(a))
    stroke(c, 6, darker(wood, 0.6))


def haystack(c, x, m):
    hay = hexc("e0b84e"); shade(c, lambda: (c.move_to(x - 130, 804), c.curve_to(x - 130, 640, x - 40, 560, x, 540), c.curve_to(x + 40, 560, x + 130, 640, x + 130, 804), c.close_path()), lambda: c.rectangle(x + 34, 530, 140, 280), hay, darker(hay, 0.82))
    for i in range(11): c.move_to(x - 96 + i*19, 780 - (i*37) % 130); c.line_to(x - 90 + i*19, 746 - (i*37) % 130)
    stroke(c, 3, darker(hay, 0.7))


def stove(c, x, m, t=0):
    clay = hexc("a85a3a"); rrect(c, x - 62, 716, 124, 88, 16); fs(c, clay); c.new_path(); c.arc(x, 776, 26, math.pi, 0); c.close_path(); fs(c, hexc("3a201a"))
    for i, col in enumerate(("e8642a", "f6c23a")): f = 1 - i*0.4; c.move_to(x - 18*f, 776); c.curve_to(x - 16*f, 756, x - 4, 752, x + math.sin(t*9)*5, 742 + i*12); c.curve_to(x + 6, 754, x + 16*f, 758, x + 18*f, 776); c.set_source_rgba(*hexc(col)); c.fill()
    pot = hexc("6a727a"); c.move_to(x - 66, 666); c.curve_to(x - 62, 726, x + 62, 726, x + 66, 666); c.close_path(); fs(c, pot); rrect(c, x - 74, 656, 148, 14, 6); fs(c, pot)
    for k in range(3): y = 640 - ((t*40 + k*34) % 100); c.new_path(); c.arc(x - 24 + k*24, y, 9 + (640 - y)*0.1, 0, 6.3); c.set_source_rgba(1, 1, 1, 0.32*(1 - (640 - y)/100)); c.fill()


def fence(c, x, m):
    wood = hexc("a87a4e")
    for y in (706, 752): c.rectangle(-300, y, E.W + 600, 13); fs(c, darker(wood, 0.85), 2.6)
    for i in range(-2, int(E.W/82) + 3): rrect(c, i*82, 676, 26, 130, 5); fs(c, wood, 2.8)


TREES = {"mango tree": mango_tree, "coconut tree": coconut_tree}
PIECES = {"well": well, "jars": jars, "table": table, "bench": bench, "cart": cart, "haystack": haystack, "stove": stove, "fence": fence}
#: Where each piece stands. Two in one place are never on top of each other.
SPOTS = (0.84, 0.16, 0.5)


def draw(c, t, m, up, names):
    for one in names:
        if one == "fence": fence(c, 0, m)
    for one in names:
        if one in TREES: TREES[one](c, t, m, up)
    for spot, one in zip(SPOTS, [n for n in names if n in PIECES and n != "fence"]):
        stove(c, E.W*spot, m, t) if one == "stove" else PIECES[one](c, E.W*spot, m)


def fruit(c, thing, t=0):
    """A thing as it falls: a coconut off a tree has no straw in it yet."""
    if thing != "coconut": return E.thing(c, thing, t)
    c.new_path(); c.arc(0, 0, 58, 0, 6.3); fs(c, hexc("6aa04a")); c.move_to(-14, -52); c.curve_to(-6, -40, 6, -40, 14, -52); c.line_to(0, -66); c.close_path(); fs(c, hexc("8a6a3a"), 3)


def drops(thing, names):
    """Where along the picture something may fall from, as fractions of it, or nothing when it comes out of the sky."""
    tree = TREE_OF.get(thing)
    if tree not in names: return None
    return ((0.06, 0.94),) if tree == "mango tree" else tuple((at - 0.17, at + 0.17) for at in CROWNS)
