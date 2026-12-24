"""Flat cut-out people, places and things, drawn with cairo.

From the MIT-licensed growkaz-cutout-tales skill, (c) 2026 Grow With Kaz: see LICENSE.upstream. What this copy
adds: a picture of either shape, words in any language (words.py), people described by a dict instead of picked
from a list, clothes and things from a Cambodian village, walking, and laughing.
"""
import cairo, math, random
import words

W, H, FPS = 1920, 1080, 30
LINE = (0.17, 0.11, 0.09)

def hexc(h, a=1):
    h = h.lstrip('#'); return (int(h[0:2],16)/255, int(h[2:4],16)/255, int(h[4:6],16)/255, a)
def clamp(x, a=0, b=1): return max(a, min(b, x))
def ease(t): t = clamp(t); return t*t*(3-2*t)
def back_out(t):
    t = clamp(t); c = 2.2; return 1 + (c+1)*(t-1)**3 + c*(t-1)**2
def lerp(a, b, t): return a + (b-a)*t
def S(s): return max(s, 0.001)

def rrect(c, x, y, w, h, r):
    r = min(r, w/2, h/2); c.new_sub_path()
    c.arc(x+w-r, y+r, r, -math.pi/2, 0); c.arc(x+w-r, y+h-r, r, 0, math.pi/2)
    c.arc(x+r, y+h-r, r, math.pi/2, math.pi); c.arc(x+r, y+r, r, math.pi, 3*math.pi/2); c.close_path()
def poly(c, pts):
    c.move_to(*pts[0]); [c.line_to(*p) for p in pts[1:]]; c.close_path()
def stroke(c, w=3.2, col=LINE):
    c.set_source_rgb(*col[:3]); c.set_line_width(w); c.set_line_join(1); c.set_line_cap(1); c.stroke()
def fs(c, col, lw=3.2):
    c.set_source_rgba(*col); c.fill_preserve(); stroke(c, lw)
def shade(c, path_fn, shadow_fn, base, dark, lw=3.2):
    path_fn(); c.set_source_rgba(*base); c.fill_preserve()
    c.save(); c.clip(); shadow_fn(); c.set_source_rgba(*dark); c.fill(); c.restore()
    path_fn(); stroke(c, lw)
def darker(col, k=0.78): return (col[0]*k, col[1]*k, col[2]*k, col[3] if len(col) > 3 else 1)

def text_c(c, txt, x, y, size, col=LINE, bold=True): words.put(c, txt, x, y, size, col)

# ======================= CHARACTERS =======================
SKINS = dict(a=hexc('e8b894'), b=hexc('c98d68'), c=hexc('8d5a3b'), d=hexc('f1cdb0'), e=hexc('6b4430'))
POSES = {
    'idle':  dict(ba1=0.12, ba2=-0.12, fa1=-0.12, fa2=0.12),
    'hips':  dict(ba1=0.38, ba2=-1.25, fa1=-0.38, fa2=1.25),
    'cross': dict(ba1=-0.25, ba2=-1.75, fa1=0.25, fa2=1.75, both_front=True),
    'point': dict(ba1=0.12, ba2=-0.12, fa1=-1.75, fa2=0.15),
    'shrug': dict(ba1=0.9, ba2=-1.7, fa1=-0.9, fa2=1.7),
    'think': dict(ba1=-0.25, ba2=-1.75, fa1=-0.35, fa2=2.75, both_front=True),
    'wave':  dict(ba1=0.12, ba2=-0.12, fa1=-2.6, fa2=0.35),
    'up':    dict(ba1=2.6, ba2=-0.35, fa1=-2.6, fa2=0.35),
    'sad':   dict(ba1=0.05, ba2=-0.05, fa1=-0.05, fa2=0.05),
    'hold':  dict(ba1=0.12, ba2=-0.12, fa1=-0.55, fa2=1.6),
    'present': dict(ba1=0.12, ba2=-0.12, fa1=-1.2, fa2=-0.3),
    'head':  dict(ba1=2.5, ba2=1.05, fa1=-2.5, fa2=-1.05, both_front=True),   # both hands on the head
    'carry': dict(ba1=0.12, ba2=-0.12, fa1=-2.75, fa2=0.1),                    # one arm straight up, holding something over them
    'shelter': dict(ba1=0.12, ba2=-0.12, fa1=0.5, fa2=-3.2),                   # an umbrella held upright, the hand close to the chest
    'sit':   dict(ba1=0.1, ba2=-0.16, fa1=-0.1, fa2=0.16),                     # on a low stool, hands on the knees
    'pray':  dict(ba1=-0.42, ba2=-1.95, fa1=0.42, fa2=1.95, both_front=True), # palms together
}
#: How much of the legs is gone when somebody sits.
SIT = 0.4
EXPR = {
    'neutral': dict(brow=0, smile=0, look=0),
    'happy':   dict(brow=-3, smile=6, look=0),
    'worried': dict(brow=-6, smile=-4, look=0, tilt=1),
    'angry':   dict(brow=6, smile=-3, look=0),
    'sly':     dict(brow=4, smile=5, look=2),
    'think':   dict(brow=-4, smile=-1, look=3),
    'sad':     dict(brow=-7, smile=-6, look=-1),
    'shock':   dict(brow=-9, smile=0, look=0, mouth_o=True, wide=True),
    'laugh':   dict(brow=-5, smile=6, look=0, laugh=True),
    'sleepy':  dict(brow=-2, smile=-1, look=0, shut=True),
}

def ellipse(c, x, y, rx, ry):
    c.save(); c.translate(x, y); c.scale(rx, ry); c.new_sub_path(); c.arc(0, 0, 1, 0, 6.3); c.close_path(); c.restore()

def check(c, x, y, w, h, n):
    """The squares of a krama, over whatever is there."""
    c.set_source_rgba(1, 0.98, 0.94, 0.72)
    i = 0
    while i*n < w:
        if i % 2: c.rectangle(x + i*n, y, n*0.62, h)
        i += 1
    i = 0
    while i*n < h:
        if i % 2: c.rectangle(x, y + i*n, w, n*0.62)
        i += 1
    c.fill()

def arm(c, sx, sy, a1, a2, col, dcol, skin, ua=88, fa=80, w=26):
    c.save(); c.translate(sx, sy); c.rotate(a1)
    shade(c, lambda: rrect(c, -w/2, -6, w, ua+8, w/2), lambda: c.rectangle(w*0.15, -10, w, ua+30), col, dcol)
    c.translate(0, ua-4); c.rotate(a2)
    shade(c, lambda: rrect(c, -w/2+1, -6, w-2, fa, w/2-1), lambda: c.rectangle(w*0.12, -10, w, fa+20), col, dcol)
    c.arc(0, fa+4, 13.5, 0, 6.3); fs(c, skin)
    c.restore()

def person_head(c, d, t, ex, blink, chibi=False):
    skin = d['skin']; sd = darker(skin, 0.84); hc = d['hair_col']; seen = not d.get('goggles')
    R = 1.0
    # back hair (long / bun)
    if d['hair'] == 'long':
        # Down each side. All the way across, it closes under the chin and is a beard.
        for s in (-1, 1):
            if chibi: rrect(c, s*45-14, -34, 28, 106, 14)
            else:
                c.move_to(s*18, -52); c.curve_to(s*50, -50, s*50, -10, s*52, 40); c.curve_to(s*54, 66, s*56, 78, s*46, 84)
                c.curve_to(s*32, 86, s*24, 74, s*26, 50); c.line_to(s*20, 0); c.close_path()
            fs(c, hc)
    if d['hair'] == 'plaits':
        x_ = 52 if chibi else 43
        for s in (-1, 1):
            for i in range(4):
                c.save(); c.translate(s*(x_+i*2), 18+i*17); c.scale(1, 0.82); c.arc(0, 0, 13-i, 0, 6.3); c.restore(); fs(c, hc, 3)
            c.new_sub_path(); c.arc(s*(x_+7), 80, 6.5, 0, 6.3); fs(c, d.get('ribbon') or hexc('d8433b'), 3)
    if d['hair'] == 'bun' and not (d.get('helmet') or d.get('straw')):
        c.arc(0, -62, 22, 0, 6.3); fs(c, hc)
    if d['hair'] == 'tail':
        c.move_to(26, -40); c.curve_to(76, -30, 70, 30, 56, 62); c.curve_to(46, 40, 44, 0, 26, -12); c.close_path(); fs(c, hc)
    if d['hair'] == 'topknot':
        c.arc(0, -70, 14, 0, 6.3); fs(c, hc)
    for s in (-1, 1):
        c.save(); c.translate(s*38, 4); c.scale(0.6, 1); c.arc(0, 0, 13, 0, 6.3); c.restore(); fs(c, skin)
    if chibi:
        face = lambda: (c.new_sub_path(), c.arc(0, 0, 50, 0, 6.3))
    elif d.get('female'):
        face = lambda: (c.move_to(-37, -30), c.curve_to(-40, 10, -32, 36, -12, 50), c.curve_to(-4, 55, 4, 55, 12, 50),
                        c.curve_to(32, 36, 40, 10, 37, -30), c.curve_to(30, -62, -30, -62, -37, -30), c.close_path())
    else:
        face = lambda: (c.move_to(-38, -30), c.curve_to(-42, 10, -36, 34, -16, 52), c.curve_to(-6, 60, 6, 60, 16, 52),
                        c.curve_to(36, 34, 42, 10, 38, -30), c.curve_to(30, -62, -30, -62, -38, -30), c.close_path())
    shade(c, face, lambda: (c.move_to(14, -70), c.curve_to(30, 0, 30, 30, 8, 70), c.line_to(60, 70), c.line_to(60, -70), c.close_path()), skin, sd)
    if d.get('stubble'):
        c.save(); face(); c.clip()
        c.move_to(-40, 12); c.curve_to(-30, 30, -20, 40, 0, 42); c.curve_to(20, 40, 30, 30, 40, 12)
        c.line_to(40, 70); c.line_to(-40, 70); c.close_path(); c.set_source_rgba(0.2, 0.14, 0.11, 0.35); c.fill(); c.restore()
    if d.get('mustache'):
        c.move_to(-20, 26); c.curve_to(-10, 18, 10, 18, 20, 26)
        c.set_source_rgba(*hc); c.set_line_width(7); c.set_line_cap(1); c.stroke()
    if not chibi:
        poly(c, [(2, -6), (10, 14), (-2, 16)]); c.set_source_rgba(*sd); c.fill()
    # eyes
    for s in (-1, 1):
        ex_ = s*16
        if ex.get('laugh'):
            c.move_to(ex_-9, -3); c.curve_to(ex_-5, -13, ex_+5, -13, ex_+9, -3); stroke(c, 3.4)
        elif blink or ex.get('shut'):
            c.move_to(ex_-8, -6); c.line_to(ex_+8, -6); stroke(c, 3)
        elif chibi:
            c.arc(ex_+ex.get('look', 0), -4, 5, 0, 6.3); c.set_source_rgb(*LINE); c.fill()
        else:
            big = 1.45 if ex.get('wide') else 1
            c.save(); c.translate(ex_, -6); c.scale(1.4, 1); c.new_path(); c.arc(0, 0, 5.5*big, 0, 6.3); c.restore(); c.set_source_rgb(0.98, 0.95, 0.9); c.fill()
            c.arc(ex_+1.5+ex.get('look', 0), -6, 3.6, 0, 6.3); c.set_source_rgb(*LINE); c.fill()
            if d.get('female'):
                ly = -5 if ex.get('wide') else 0; c.move_to(ex_-9, ly-10); c.line_to(ex_+9 if s > 0 else ex_+8, ly-11); stroke(c, 2.6)
        b = ex.get('brow', 0)
        inner = b if b > 0 else b*0.4
        outer = 0 if b > 0 else b
        by = -21
        x_in, x_out = ex_ - s*11, ex_ + s*12
        c.move_to(x_out, by + outer*0.6); c.line_to(x_in, by + inner*0.6 + (2 if b > 0 else -2 if b < 0 else 0))
        c.set_source_rgba(*hc); c.set_line_width(5 if d.get('female') or chibi else 7); c.set_line_cap(1); c.stroke()
    if d.get('glasses'):
        for s in (-1, 1): c.new_sub_path(); c.arc(s*16, -6, 11, 0, 6.3)
        stroke(c, 2.6)
    if d.get('goggles'):
        c.move_to(-41, -8); c.line_to(41, -8); stroke(c, 5)
        for s in (-1, 1):
            c.new_path(); c.arc(s*17, -6, 15, 0, 6.3); fs(c, d['goggles'], 3)
            c.new_path(); c.arc(s*17-4, -11, 4, 0, 6.3); c.set_source_rgba(1, 1, 1, 0.75); c.fill()
    # mouth
    sm = ex.get('smile', 0)
    if d.get('mask'):
        # A cloth mask: it covers the mouth, and moves when they talk.
        puff = 3*ex.get('talk', 0)
        c.move_to(-37, 12); c.curve_to(-14, 6, 14, 6, 37, 12); c.curve_to(37, 34, 26, 50+puff, 14, 55+puff); c.curve_to(6, 59+puff, -6, 59+puff, -14, 55+puff)
        c.curve_to(-26, 50+puff, -37, 34, -37, 12); c.close_path(); fs(c, d['mask'], 3)
        for y_ in (24, 34): c.move_to(-20, y_); c.curve_to(-8, y_+3, 8, y_+3, 20, y_); stroke(c, 1.8, darker(d['mask'], 0.7))
    elif ex.get('laugh'):
        o = 1 + 0.35*ex.get('talk', 0)
        c.new_path(); c.move_to(-15, 28); c.curve_to(-8, 31, 8, 31, 15, 28); c.curve_to(13, 28+20*o, -13, 28+20*o, -15, 28); c.close_path(); fs(c, hexc('6a1f1c'), 2.4)
        c.save(); c.translate(0, 39+3*o); c.scale(1, 0.5); c.arc(0, 0, 7, 0, 6.3); c.restore(); c.set_source_rgba(*hexc('d9706a')); c.fill()
    elif ex.get('talk'):
        o = ex['talk']
        c.save(); c.translate(0, 36); c.scale(1.05, 0.35 + 0.85*o); c.new_path(); c.arc(0, 0, 8, 0, 6.3); c.restore(); c.set_source_rgb(0.35, 0.12, 0.1); c.fill()
    elif ex.get('mouth_o'):
        c.save(); c.translate(0, 36); c.scale(0.8, 1); c.new_path(); c.arc(0, 0, 7, 0, 6.3); c.restore(); c.set_source_rgb(0.35, 0.12, 0.1); c.fill()
    else:
        c.move_to(-10, 35); c.curve_to(-4, 35+sm, 4, 35+sm, 10, 35 - (0 if sm >= 0 else 0))
        stroke(c, 3)
    if d.get('beard'):
        c.move_to(-9, 50); c.curve_to(-6, 80, 0, 92, 2, 96); c.curve_to(6, 80, 10, 66, 10, 50); c.close_path(); fs(c, hc, 2.6)
    if d.get('earrings'):
        for s in (-1, 1): c.new_path(); c.arc(s*41, 20, 4.5, 0, 6.3); fs(c, hexc('f0c23a'), 2)
    # hair top
    hs = d['hair']
    if hs in ('short', 'curly', 'slick', 'long', 'bun', 'tail', 'topknot', 'plaits'):
        c.new_path()
        if hs == 'curly':
            for i in range(9):
                a = math.pi + i*math.pi/8; c.new_sub_path(); c.arc(42*math.cos(a), -22 + 38*math.sin(a), 15, 0, 6.3)
            c.set_source_rgba(*hc); c.fill_preserve(); stroke(c, 2.5)
        else:
            top = lambda: (c.move_to(-41, -14), c.curve_to(-46, -64, 46, -72, 41, -14),
                           c.curve_to(30, -36 if hs != 'slick' else -40, -10, -44, -36, -26) if hs not in ('long', 'bun', 'tail', 'topknot', 'plaits') else c.curve_to(20, -46, -20, -46, -41, -14),
                           c.close_path())
            shade(c, top, lambda: c.rectangle(14, -80, 40, 80), hc, darker(hc, 0.75), 2.8)
    elif hs == 'bald':
        c.move_to(-38, -18); c.curve_to(-40, -6, -40, 4, -38, 10); c.set_source_rgba(*hc); c.set_line_width(8); c.stroke()
        c.move_to(38, -18); c.curve_to(40, -6, 40, 4, 38, 10); c.stroke()

def head(c, d, t, ex, blink, chibi=False):
    if d.get('animal'): beasts.head(c, d, t, ex, blink)
    else: person_head(c, d, t, ex, blink, chibi)
    # Eyes on top of the head look out from under a hat, not into it.
    high = d.get('animal') and beasts.KINDS[d['animal']].get('eyes') == 'top'
    c.save()
    if high: c.translate(0, -44); c.scale(0.72, 0.72)
    hats(c, d)
    c.restore()

def cambodia(c, x, y, w, h):
    """The flag of Cambodia about (x, y): blue, red twice as deep, blue, and Angkor Wat in white."""
    c.save(); c.translate(x, y); c.scale(w, h)
    for y0, h0, col in ((-0.5, 1, '032ea1'), (-0.25, 0.5, 'e00025')):
        c.new_path(); c.rectangle(-0.5, y0, 1, h0); c.set_source_rgba(*hexc(col)); c.fill()
    c.set_source_rgba(1, 1, 1, 1)
    c.rectangle(-0.28, 0.12, 0.56, 0.08); c.rectangle(-0.22, 0.03, 0.44, 0.1); c.fill()
    for at, half, top in ((-0.16, 0.05, -0.1), (0, 0.065, -0.21), (0.16, 0.05, -0.1)):
        c.move_to(at - half, 0.05); c.line_to(at - half, top + 0.12); c.line_to(at, top); c.line_to(at + half, top + 0.12); c.line_to(at + half, 0.05); c.close_path(); c.fill()
    c.restore()
    c.new_path(); c.rectangle(x - w/2, y - h/2, w, h); stroke(c, 2)

def hats(c, d):
    if d.get('cap'):
        shade(c, lambda: (c.move_to(-42, -24), c.curve_to(-44, -72, 44, -72, 42, -24), c.close_path()), lambda: c.rectangle(14, -80, 40, 60), d['cap'], darker(d['cap']))
        poly(c, [(-44, -24), (66, -24), (60, -14), (-44, -16)]); fs(c, darker(d['cap'], 0.8))
    if d.get('flower'):
        for i in range(5):
            a = i*1.257; c.new_path(); c.arc(-36 + 8*math.cos(a), -34 + 8*math.sin(a), 7, 0, 6.3); fs(c, d['flower'], 1.8)
        c.new_path(); c.arc(-36, -34, 4.5, 0, 6.3); c.set_source_rgba(*hexc('f2b632')); c.fill()
    if d.get('headcloth'):
        k_ = d['headcloth']
        band = lambda: (c.new_path(), c.move_to(-43, -18), c.curve_to(-48, -56, -20, -72, 0, -72), c.curve_to(24, -72, 48, -56, 43, -18), c.curve_to(20, -34, -20, -34, -43, -18), c.close_path())
        band(); fs(c, k_); c.save(); band(); c.clip(); check(c, -60, -80, 120, 70, 11); c.restore(); band(); stroke(c, 3)
        poly(c, [(40, -26), (66, -40), (62, -16)]); fs(c, k_, 2.6)
    if d.get('straw'):
        s_ = d['straw']
        shade(c, lambda: (c.move_to(-78, -22), c.curve_to(-30, -40, -14, -84, 0, -92), c.curve_to(14, -84, 30, -40, 78, -22), c.curve_to(40, -12, -40, -12, -78, -22), c.close_path()),
                 lambda: c.rectangle(16, -100, 80, 100), s_, darker(s_, 0.82))
        for q in (0.33, 0.66): c.move_to(-78*q, -92 + 70*q - 4); c.curve_to(-20*q, -92 + 78*q, 20*q, -92 + 78*q, 78*q, -92 + 70*q - 4); stroke(c, 1.8, darker(s_, 0.7))
        if d.get('hatFlag'): cambodia(c, 0, -40, 40, 26)
    if d.get('helmet'):
        h_ = d['helmet']
        shade(c, lambda: (c.move_to(-49, -8), c.curve_to(-54, -80, 54, -80, 49, -8), c.curve_to(44, -26, 30, -30, 0, -30), c.curve_to(-30, -30, -44, -26, -49, -8), c.close_path()),
                 lambda: c.rectangle(16, -90, 60, 100), h_, darker(h_, 0.78))
        c.move_to(-28, -43); c.curve_to(-22, -50, -13, -54, -3, -55); c.set_source_rgba(1, 1, 1, 0.65); c.set_line_width(6); c.stroke()
        for s in (-1, 1): c.move_to(s*44, -8); c.line_to(s*24, 53); stroke(c, 3, darker(h_, 0.6))
    if d.get('crown'):
        g_ = hexc('f0c23a')
        for w_, y_, h2 in ((74, -46, 16), (56, -62, 16), (38, -78, 16)):
            rrect(c, -w_/2, y_, w_, h2, 4); fs(c, g_, 2.6)
        poly(c, [(-13, -78), (13, -78), (0, -124)]); fs(c, g_, 2.6)
        c.new_path(); c.arc(0, -38, 5, 0, 6.3); fs(c, hexc('c8202f'), 2)
    if d.get('stetson'):
        hc2 = d['stetson']
        c.save(); c.translate(0, -38)
        shade(c, lambda: (c.move_to(-34, 0), c.curve_to(-36, -40, -26, -62, 0, -54), c.curve_to(26, -62, 36, -40, 34, 0), c.close_path()),
                 lambda: c.rectangle(10, -80, 40, 90), hc2, darker(hc2, 0.75))
        c.move_to(-34, -12); c.line_to(34, -12); c.set_source_rgba(*d.get('band', hexc('8a6a4a'))); c.set_line_width(8); c.stroke()
        shade(c, lambda: (c.move_to(-86, -2), c.curve_to(-60, 12, 60, 12, 86, -2), c.curve_to(92, 8, 70, 16, 0, 18),
                          c.curve_to(-70, 16, -92, 8, -86, -2), c.close_path()), lambda: c.rectangle(-100, 10, 200, 20), hc2, darker(hc2, 0.75))
        c.restore()
    if d.get('tophat'):
        c.save(); c.translate(0, -40); c.rotate(-0.08)
        rrect(c, -64, -6, 128, 14, 6); fs(c, hexc('1c1a22'))
        rrect(c, -38, -82, 76, 80, 6); fs(c, hexc('1c1a22'))
        c.rectangle(-38, -22, 76, 12); c.set_source_rgba(*hexc('a8322c')); c.fill(); c.restore()

def character(c, d, t, pose='idle', expr='neutral', blink=False, flip=False, pose2=None, k=0.0, seed=0, walk=None, talk=0.0, sit=0.0):
    p = dict(POSES[pose]);
    if pose2:
        q = POSES[pose2]
        for key in ('ba1', 'ba2', 'fa1', 'fa2'): p[key] = lerp(p[key], q[key], k)
        if k > 0.5: p['both_front'] = q.get('both_front', False)
    ex = dict(EXPR[expr])
    if talk: ex['talk'] = talk
    c.save()
    if flip: c.scale(-1, 1)
    chibi = d.get('chibi')
    if chibi: c.scale(0.62, 0.62)
    ph = seed*1.7
    breathe = math.sin(t*2.1+ph)*0.012; bob = math.sin(t*2.1+0.6+ph)*1.6
    skin = d['skin']
    wid = 1.25 if d.get('chubby') else 1.0
    legh = (150 if chibi else 230)*(1 - SIT*sit)
    if sit > 0.35:
        for q in (-62, 50): rrect(c, q*wid, -legh + 8, 14, legh - 14, 4); fs(c, hexc('8a6238'))
        rrect(c, -80*wid, -legh - 6, 160*wid, 22, 7); fs(c, hexc('c89a5a'))
    thin = 0.42 if d.get('nude') and beasts.KINDS[d['animal']].get('legs') else 1
    if d.get('animal'): beasts.tail(c, d, t, legh, wid)
    # legs
    if d.get('pack'):
        rrect(c, -78*wid, -legh-160, 156*wid, 150, 34); fs(c, d['pack'])
    for lx in (-24, 24):
        c.save()
        if walk is not None:
            c.translate(lx, -legh); c.rotate(math.sin(walk*2*math.pi)*0.42*(1 if lx > 0 else -1)); c.translate(-lx, legh)
        shade(c, lambda: (c.move_to(lx-22*wid*thin, -legh), c.line_to(lx+22*wid*thin, -legh), c.line_to(lx+19*thin, -26), c.line_to(lx-19*thin, -26), c.close_path()),
                 lambda: c.rectangle(lx+6, -legh-10, 34, legh), d['pants'], darker(d['pants']))
        rrect(c, lx-22 + (0 if lx > 0 else -8), -30, 46, 30, 12); fs(c, d['shoes'])
        c.restore()
    if sit > 0.35 and not d.get('skirt') and not d.get('dress'):
        for lx in (-29, 29): rrect(c, lx*wid - 27*wid, -legh - 8, 54*wid, 52, 22); fs(c, d['pants'])
    if d.get('skirt'):
        sk = d['skirt']; low = -46 if d.get('longskirt') else -legh*0.42
        skirt = lambda: (c.new_path(), c.move_to(-47*wid, -legh-2), c.line_to(47*wid, -legh-2), c.curve_to(58*wid, -legh*0.6, 56*wid, low-30, 54*wid, low), c.line_to(-54*wid, low), c.curve_to(-56*wid, low-30, -58*wid, -legh*0.6, -47*wid, -legh-2), c.close_path())
        shade(c, skirt, lambda: c.rectangle(18, -legh-10, 90, legh), sk, darker(sk))
        if d.get('sampot'):
            c.save(); skirt(); c.clip()
            for r_ in range(8):
                for q_ in range(-4, 5):
                    x_, y_ = q_*24 + (12 if r_ % 2 else 0), -legh + 22 + r_*22
                    poly(c, [(x_, y_-6), (x_+5, y_), (x_, y_+6), (x_-5, y_)]); c.set_source_rgba(*d['sampot']); c.fill()
            c.rectangle(-90, low-12, 180, 12); c.set_source_rgba(*d['sampot']); c.fill(); c.restore(); skirt(); stroke(c)
    c.save(); c.translate(0, -legh+2); c.scale(1+breathe, 1+breathe); c.translate(0, bob*0.3)
    shirt = d['shirt']; jacket = d.get('jacket')
    sleeve = jacket or shirt
    if not p.get('both_front'):
        arm(c, -52*wid, -150, p['ba1'], p['ba2'], sleeve, darker(sleeve), d.get('paw') or skin)
    # torso
    tw = 56*wid
    body = lambda: (c.move_to(-tw, -168), c.curve_to(-tw-4, -100, -tw+6, -40, -tw+10, 6), c.line_to(tw-10, 6),
                    c.curve_to(tw-6, -40, tw+4, -100, tw, -168), c.curve_to(30, -182, -30, -182, -tw, -168), c.close_path())
    if d.get('nude') and d.get('bare'):      # An animal with nothing on is one round shape, not a shirt and trousers.
        body = lambda: (c.move_to(-tw+10, -160), c.curve_to(-tw+2, -100, -tw-12, -50, -tw-8, -4), c.curve_to(-tw-2, 36, -20, 38, 0, 38),
                        c.curve_to(20, 38, tw+2, 36, tw+8, -4), c.curve_to(tw+12, -50, tw-2, -100, tw-10, -160), c.curve_to(24, -184, -24, -184, -tw+10, -160), c.close_path())
    if d.get('dress'):
        shade(c, lambda: (c.move_to(-tw, -168), c.curve_to(-tw-4, -100, -tw+6, -40, -tw-24, 120), c.line_to(tw+24, 120),
                          c.curve_to(tw-6, -40, tw+4, -100, tw, -168), c.curve_to(30, -182, -30, -182, -tw, -168), c.close_path()),
                 lambda: c.rectangle(18, -200, 90, 340), shirt, darker(shirt))
    else:
        shade(c, body, lambda: c.rectangle(18, -200, 90, 230), shirt, darker(shirt))
    if d.get('animal') and d['bare'] and not jacket: beasts.chest(c, d, body)
    if d.get('patched'):
        rrect(c, -34, -70, 24, 22, 3); fs(c, hexc('8a6a44'), 2.4)
    if d.get('stripes'):
        c.save(); body(); c.clip()
        for i in range(8): c.rectangle(-tw-10, -160 + i*24, 2*tw+20, 8); c.set_source_rgba(*d['stripes']); c.fill()
        c.restore(); body(); stroke(c)
    if d.get('harness'):
        c.save(); body(); c.clip()
        for s in (-1, 1): c.move_to(-s*tw, -176); c.line_to(s*tw, -10); c.set_source_rgba(*d['harness']); c.set_line_width(13); c.stroke()
        c.restore(); rrect(c, -13, -104, 26, 24, 4); fs(c, hexc('d8d8de'), 2.6)
    if d.get('lifejacket'):
        c.save(); c.translate(0, -84); c.scale(wid*1.02, 1.1); thing(c, 'lifejacket'); c.restore()
    if d.get('tie'):
        poly(c, [(-8, -168), (8, -168), (12, -60), (0, -44), (-12, -60)]); fs(c, d['tie'], 2.6)
    if jacket:
        for s in (-1, 1):
            if s < 0:
                shade(c, lambda: (c.move_to(-tw-2, -166), c.curve_to(-tw-6, -100, -tw+4, -40, -tw+8, 10), c.line_to(-14, 10), c.line_to(-16, -70), c.line_to(-26, -170), c.close_path()),
                         lambda: c.rectangle(0, 0, 0, 0), jacket, darker(jacket))
            else:
                shade(c, lambda: (c.move_to(tw+2, -166), c.curve_to(tw+6, -100, tw-4, -40, tw-8, 10), c.line_to(14, 10), c.line_to(16, -70), c.line_to(26, -170), c.close_path()),
                         lambda: c.rectangle(0, -200, 90, 230), jacket, darker(jacket))
    if not d.get('dress') and not d.get('nude'):
        rrect(c, -tw+8, -4, 2*tw-16, 14, 3); fs(c, hexc('3a2a22'), 2.6)
    # neck
    rrect(c, -15, -194, 30, 30, 8); fs(c, darker(skin, 0.86))
    if d.get('tie') or jacket:
        poly(c, [(-24, -176), (0, -150), (24, -176), (0, -168)]); fs(c, shirt, 2.6)
    if d.get('krama'):
        k_ = d['krama']
        tail = lambda: (c.new_path(), c.move_to(16, -172), c.line_to(44, -172), c.line_to(40, -58), c.line_to(16, -58), c.close_path())
        roll = lambda: rrect(c, -40, -188, 80, 26, 13)
        for part in (tail, roll):
            part(); fs(c, k_); c.save(); part(); c.clip(); check(c, -60, -200, 130, 160, 12); c.restore(); part(); stroke(c, 2.8)
    if d.get('necklace'):
        c.move_to(-22, -172); c.curve_to(-12, -150, 12, -150, 22, -172); stroke(c, 5, hexc('f0c23a'))
    if d.get('bandana'):
        poly(c, [(-32, -176), (32, -176), (0, -142)]); fs(c, d['bandana'], 2.6)
        rrect(c, -34, -184, 68, 15, 7); fs(c, d['bandana'], 2.6)
    if d.get('holster'):
        shade(c, lambda: (c.move_to(-tw-4, 12), c.line_to(-tw+20, 12), c.line_to(-tw+22, 76), c.line_to(-tw+2, 82), c.close_path()),
                 lambda: c.rectangle(-tw+10, 0, 20, 90), hexc('7a4a2c'), hexc('5e3820'))
        rrect(c, -tw-2, -6, 14, 26, 4); fs(c, hexc('2b2b2e'))
    if d.get('star'):
        star_ = [(0 + (14 if i % 2 == 0 else 6)*math.cos(-math.pi/2 + i*math.pi/5) + 30, -120 + (14 if i % 2 == 0 else 6)*math.sin(-math.pi/2 + i*math.pi/5)) for i in range(10)]
        poly(c, star_); fs(c, hexc('e8c04a'), 2.2)
    # head
    c.save(); hy = -238 + bob*0.5
    if chibi: c.translate(0, -175); c.scale(1.9, 1.9); c.translate(0, -40)
    else:
        c.translate(0, hy)
        if d.get('animal'): c.translate(0, -14); c.scale(1.28, 1.28)
    tilt = ex.get('tilt', 0)*0.06
    c.rotate(math.sin(t*0.9+ph)*0.025 + tilt)
    head(c, d, t, ex, blink, chibi)
    c.restore()
    if p.get('both_front'):
        arm(c, -52*wid, -150, p['ba1'], p['ba2'], sleeve, darker(sleeve), d.get('paw') or skin)
    arm(c, 52*wid, -150, p['fa1'], p['fa2'], sleeve, darker(sleeve), d.get('paw') or skin)
    c.restore()
    c.restore()

# ======================= ENVIRONMENT =======================
STARS, DUST, SKYLINE, SKYLINE2 = [], [], [], []

def setup(w, h):
    """The size of the picture. Everything that is scattered over it is scattered again, the same way each time."""
    global W, H
    W, H = w, h
    r = random.Random(7)
    STARS[:] = [(r.random()*W*1.4 - 100, r.random()*H*0.45, r.random()) for _ in range(80)]
    DUST[:] = [(r.random()*W, r.random()*H, r.uniform(1.2, 3.2), r.random()*6.3, r.uniform(8, 22)) for _ in range(90)]
    r = random.Random(11); SKYLINE.clear(); x = -300
    while x < W + 400:
        w_ = r.randint(90, 200); h_ = r.randint(180, 480); SKYLINE.append((x, w_, h_, r.random())); x += w_ + r.randint(-10, 20)
    SKYLINE2[:] = [(x + 60, w_*0.8, h_*0.7, r_) for x, w_, h_, r_ in SKYLINE]

MOODS = {
    'dusk':  dict(sky=('3d2a5c', 'c4566a', 'f6a65a'), far='7d4a72', near='a65a6a', city='4a2e52', win='f6c46d', light=(1, 0.72, 0.4), dust=(1, 0.88, 0.65)),
    'night': dict(sky=('0f1430', '1d2550', '34407a'), far='1c2448', near='252f5c', city='161c3a', win='f2c46d', light=(0.8, 0.85, 1), dust=(0.8, 0.85, 1)),
    'day':   dict(sky=('6fa8de', 'a9d0ef', 'dcecf6'), far='8aa6c2', near='a9bfd4', city='7f97b3', win='e6f0f8', light=(1, 0.97, 0.85), dust=(1, 1, 0.9)),
    'gold':  dict(sky=('5a3a6a', 'e07a5a', 'ffc870'), far='9a5a6a', near='c47a6a', city='5e3a50', win='ffd88a', light=(1, 0.8, 0.5), dust=(1, 0.9, 0.7)),
}

def sky(c, m):
    a, b, d = m['sky']; g = cairo.LinearGradient(0, 0, 0, H*0.8)
    g.add_color_stop_rgba(0, *hexc(a)); g.add_color_stop_rgba(0.55, *hexc(b)); g.add_color_stop_rgba(1, *hexc(d))
    c.set_source(g); c.paint()
def glow(c, x, y, r, col, a=0.55, k=5):
    g = cairo.RadialGradient(x, y, r*0.4, x, y, r*k)
    g.add_color_stop_rgba(0, col[0], col[1], col[2], a); g.add_color_stop_rgba(1, col[0], col[1], col[2], 0)
    c.set_source(g); c.paint()
def sun(c, x, y, r, m, moon=False):
    glow(c, x, y, r, m['light'])
    c.arc(x, y, r, 0, 6.3); c.set_source_rgba(1, 0.95, 0.8 if not moon else 0.92, 1); c.fill()
def cloud(c, x, y, s, col):
    c.save(); c.translate(x, y); c.scale(s, s)
    for dx, dy, r in ((0, 0, 40), (45, -18, 48), (95, -6, 38), (135, 6, 28), (-35, 8, 26)): c.new_sub_path(); c.arc(dx, dy, r, 0, 6.3)
    c.rectangle(-60, 6, 220, 30); c.set_source_rgba(*col); c.fill(); c.restore()
def stars(c, a=0.4):
    for x, y, s in STARS: c.arc(x, y, 1+s, 0, 6.3); c.set_source_rgba(1, 1, 1, a*s); c.fill()

def skyline(c, base, m, t, far=False):
    col = hexc(m['far' if far else 'city'])
    for x, w_, h_, r in (SKYLINE2 if far else SKYLINE):
        hh = h_ * (0.75 if far else 1)
        c.rectangle(x, base - hh, w_, hh); c.set_source_rgba(*col); c.fill()
        if not far:
            r = random.Random(int(x))
            for wy in range(int(base - hh + 24), int(base - 20), 34):
                for wx in range(int(x + 14), int(x + w_ - 20), 30):
                    if r.random() < 0.38:
                        c.rectangle(wx, wy, 14, 18); c.set_source_rgba(*hexc(m['win'], 0.85)); c.fill()

def vignette(c, s=0.55):
    g = cairo.RadialGradient(W/2, H/2, H*0.35, W/2, H/2, H*1.05)
    g.add_color_stop_rgba(0, 0, 0, 0, 0); g.add_color_stop_rgba(1, 0.05, 0.02, 0.05, s); c.set_source(g); c.paint()
def dust(c, t, col):
    for x, y, r, ph, sp in DUST:
        xx = (x + t*sp) % W; yy = (y - t*sp*0.6 + math.sin(t+ph)*12) % H
        a = 0.2 + 0.3*(0.5+0.5*math.sin(t*1.7+ph)); c.arc(xx, yy, r, 0, 6.3); c.set_source_rgba(col[0], col[1], col[2], a); c.fill()

# ---- interior pieces
def wall(c, col, floor_col, fy=800):
    g = cairo.LinearGradient(0, 0, 0, fy); g.add_color_stop_rgba(0, *darker(col, 0.8)); g.add_color_stop_rgba(1, *col)
    c.rectangle(0, 0, W, fy); c.set_source(g); c.fill()
    # wainscot
    c.rectangle(0, fy-150, W, 150); c.set_source_rgba(*darker(col, 0.86)); c.fill()
    c.move_to(0, fy-150); c.line_to(W, fy-150); stroke(c, 3, darker(col, 0.6))
    g = cairo.LinearGradient(0, fy, 0, H); g.add_color_stop_rgba(0, *floor_col); g.add_color_stop_rgba(1, *darker(floor_col, 0.7))
    c.rectangle(-300, fy, W+600, H); c.set_source(g); c.fill()
    for i in range(-4, 30):
        c.move_to(i*90, fy); c.line_to(i*90 - 260 + (i*90-W/2)*0.4, H); stroke(c, 2, darker(floor_col, 0.82))
    c.move_to(-300, fy); c.line_to(W+300, fy); stroke(c, 3)

def window(c, x, y, w, h, m, t, city=True):
    rrect(c, x-14, y-14, w+28, h+28, 6); fs(c, hexc('f0e6d6'))
    c.save(); rrect(c, x, y, w, h, 3); c.clip()
    c.translate(x, y)
    g = cairo.LinearGradient(0, 0, 0, h)
    for at, col in zip((0, 0.55, 1), m['sky']): g.add_color_stop_rgba(at, *hexc(col))
    c.set_source(g); c.paint()
    if m is MOODS['night']: sun(c, w*0.76, h*0.24, 20, m, True)
    else: sun(c, w*0.7, h*0.5, 30, m)
    if city: c.scale(0.5, 0.5); skyline(c, h*2, m, t, True); skyline(c, h*2 + 60, m, t)
    c.restore()
    rrect(c, x, y, w, h, 3); stroke(c, 4)
    c.move_to(x + w/2, y); c.line_to(x + w/2, y + h); c.move_to(x, y + h/2); c.line_to(x + w, y + h/2); stroke(c, 7, hexc('f0e6d6'));
    rrect(c, x-24, y+h+10, w+48, 18, 4); fs(c, hexc('e2d6c4'))

def lamp(c, x, y, on=True):
    if on: glow(c, x, y-120, 60, (1, 0.85, 0.5), 0.45, 5)
    rrect(c, x-8, y-110, 16, 110, 4); fs(c, hexc('5a4a3a'))
    rrect(c, x-40, y-10, 80, 14, 6); fs(c, hexc('5a4a3a'))
    poly(c, [(x-55, y-110), (x+55, y-110), (x+34, y-180), (x-34, y-180)]); fs(c, hexc('f2d79a'))

def couch(c, x, y, col):
    rrect(c, x, y-170, 520, 120, 30); fs(c, darker(col, 0.85))
    rrect(c, x-20, y-90, 560, 70, 24); fs(c, col)
    for dx in (-40, 500): rrect(c, x+dx, y-140, 60, 120, 26); fs(c, darker(col, 0.9))
    for dx in (10, 490): rrect(c, x+dx, y-24, 20, 24, 4); fs(c, hexc('3a2a22'))

def desk(c, x, y):
    rrect(c, x, y-180, 560, 26, 6); fs(c, hexc('8a5a3a'))
    for dx in (20, 520): rrect(c, x+dx, y-156, 20, 156, 4); fs(c, hexc('6a4228'))
    rrect(c, x+180, y-360, 220, 150, 8); fs(c, hexc('2e3240'))
    rrect(c, x+192, y-348, 196, 126, 4); c.set_source_rgba(*hexc('7ab8e0')); c.fill()
    for i in range(4): c.rectangle(x+206, y-334+i*26, 120 - i*18, 10); c.set_source_rgba(1, 1, 1, 0.7); c.fill()
    rrect(c, x+276, y-210, 28, 30, 4); fs(c, hexc('2e3240'))
    rrect(c, x+440, y-232, 40, 52, 8); fs(c, hexc('e8e0d4'))  # mug

def table(c, x, y, w=700):
    rrect(c, x, y-200, w, 30, 8); fs(c, hexc('9a6a44'))
    for dx in (30, w-50): rrect(c, x+dx, y-170, 20, 170, 4); fs(c, hexc('6a4228'))

def plant(c, x, y):
    rrect(c, x-34, y-80, 68, 80, 8); fs(c, hexc('c4704a'))
    for a in (-0.9, -0.45, 0, 0.45, 0.9):
        c.save(); c.translate(x, y-78); c.rotate(a); c.scale(0.45, 1); c.arc(0, -60, 50, 0, 6.3); c.restore(); fs(c, hexc('5a8a4a'), 2.6)

def frame_pic(c, x, y, w, h, col):
    rrect(c, x, y, w, h, 4); fs(c, hexc('6a4a34')); rrect(c, x+10, y+10, w-20, h-20, 2); fs(c, col, 2)

def street(c, m, t):
    sky(c, m)
    if m is MOODS['night']: stars(c); sun(c, 1500, 180, 55, m, True)
    else: sun(c, 1250, 560, 75, m)
    cloud(c, 250 + t*6, 160, 1.1, (*hexc(m['near'])[:3], 0.45)); cloud(c, 1350 + t*4, 110, 1.3, (*hexc(m['near'])[:3], 0.4))
    skyline(c, 760, m, t, True); skyline(c, 790, m, t)

def ground_street(c):
    c.rectangle(-300, 790, W+600, 60); c.set_source_rgba(*hexc('8a8a90')); c.fill()
    c.move_to(-300, 790); c.line_to(W+300, 790); stroke(c, 3)
    g = cairo.LinearGradient(0, 850, 0, H); g.add_color_stop_rgba(0, *hexc('4a4a54')); g.add_color_stop_rgba(1, *hexc('2e2e36'))
    c.rectangle(-300, 850, W+600, H); c.set_source(g); c.fill()
    c.move_to(-300, 850); c.line_to(W+300, 850); stroke(c, 3)
    for i in range(-2, 14): rrect(c, i*190, 960, 100, 12, 4); c.set_source_rgba(0.95, 0.85, 0.5, 0.8); c.fill()

def streetlamp(c, x, on=True):
    if on: glow(c, x+40, 420, 50, (1, 0.85, 0.5), 0.5, 5)
    rrect(c, x-7, 420, 14, 380, 4); fs(c, hexc('2e2e36'))
    c.move_to(x, 430); c.curve_to(x, 400, x+30, 395, x+46, 405); stroke(c, 8, hexc('2e2e36'))
    rrect(c, x+28, 402, 36, 18, 6); fs(c, hexc('ffe0a0'))

def stage(c, t):
    c.set_source_rgba(*hexc('241a2a')); c.paint()
    glow(c, W/2, 500, 200, (1, 0.85, 0.6), 0.45, 4)
    g = cairo.LinearGradient(0, 820, 0, H); g.add_color_stop_rgba(0, *hexc('8a5a3a')); g.add_color_stop_rgba(1, *hexc('4a2e20'))
    c.rectangle(0, 820, W, H); c.set_source(g); c.fill(); c.move_to(0, 820); c.line_to(W, 820); stroke(c, 3)
    for s in (-1, 1):
        x0 = 0 if s < 0 else W
        for i in range(6):
            xx = x0 - s*(i*46) if s > 0 else i*46
            c.move_to(xx, 0); c.curve_to(xx + 30, 300, xx - 20, 600, xx + 10, 840); c.line_to(xx + 50, 840)
            c.curve_to(xx + 20, 600, xx + 70, 300, xx + 46, 0); c.close_path(); fs(c, hexc('9a2a2a') if i % 2 else hexc('7a1e22'), 2.5)
    for i in range(14):
        xx = i*150 - 20; c.move_to(xx, 0); c.curve_to(xx+40, 90, xx+110, 90, xx+150, 0); c.close_path(); fs(c, hexc('8a2226'), 2.5)

def plain(c, col1, col2):
    g = cairo.RadialGradient(W/2, H*0.45, 100, W/2, H/2, H*1.0)
    g.add_color_stop_rgba(0, *hexc(col1)); g.add_color_stop_rgba(1, *hexc(col2)); c.set_source(g); c.paint()

# ======================= THINGS =======================
def pop(t, t0, d=0.28): return back_out((t - t0)/d)
def shadow_rect(c, x, y, w, h, r, a=0.3):
    c.save(); c.translate(6, 8); rrect(c, x, y, w, h, r); c.set_source_rgba(0, 0, 0, a); c.fill(); c.restore()

# ---- icons (simple flat props)
def canopy(c):
    """The cloth of an umbrella, without its pole: 240 wide, its rim just above nought."""
    shade(c, lambda: (c.move_to(-120, -6), c.curve_to(-110, -120, 110, -120, 120, -6), c.curve_to(100, -26, 60, -26, 40, -6), c.curve_to(20, -26, -20, -26, -40, -6), c.curve_to(-60, -26, -100, -26, -120, -6), c.close_path()), lambda: c.rectangle(40, -120, 100, 130), hexc('8e44ad'), hexc('6a2c91'))
    for s in (-1, 1): c.move_to(0, -90); c.curve_to(s*30, -70, s*40, -40, s*40, -8); stroke(c, 2.6)

def thing(c, kind, t=0.0):
    """One prop, about 150 across, drawn around the origin."""
    c.new_path()
    if kind == 'money':
        for i in range(3):
            c.save(); c.translate(i*14 - 14, -i*10); c.rotate(-0.15 + i*0.12)
            rrect(c, -70, -38, 140, 76, 6); fs(c, hexc('7ab06a')); c.arc(0, 0, 20, 0, 6.3); fs(c, hexc('a8d098'), 2.5)
            text_c(c, '$', 0, 11, 30, hexc('3a6a2e')); c.restore()
    elif kind == 'bag':
        c.move_to(-60, 60); c.curve_to(-80, -10, -40, -40, -20, -50); c.line_to(20, -50); c.curve_to(40, -40, 80, -10, 60, 60); c.close_path(); fs(c, hexc('d9b56a'))
        rrect(c, -26, -70, 52, 24, 8); fs(c, hexc('b8944a')); text_c(c, '$', 0, 30, 60, hexc('6a4a1e'))
    elif kind == 'house':
        rrect(c, -70, -30, 140, 100, 4); fs(c, hexc('f0e2c4')); poly(c, [(-90, -26), (0, -100), (90, -26)]); fs(c, hexc('c4504a'))
        rrect(c, -18, 14, 36, 56, 3); fs(c, hexc('8a5a3a')); rrect(c, 28, -10, 30, 28, 3); fs(c, hexc('f6d26a'))
    elif kind == 'heart':
        c.move_to(0, 50); c.curve_to(-90, -10, -50, -80, 0, -36); c.curve_to(50, -80, 90, -10, 0, 50); fs(c, hexc('e05a5a'))
    elif kind == 'shield':
        c.move_to(0, -70); c.curve_to(40, -50, 60, -50, 64, -46); c.curve_to(64, 20, 30, 60, 0, 76); c.curve_to(-30, 60, -64, 20, -64, -46)
        c.curve_to(-60, -50, -40, -50, 0, -70); fs(c, hexc('5a8ac4')); c.move_to(-24, 0); c.line_to(-6, 20); c.line_to(28, -20); stroke(c, 8, (1, 1, 1))
    elif kind == 'clock':
        c.new_path(); c.arc(0, 0, 66, 0, 6.3); fs(c, hexc('f6ecd6')); c.new_path(); c.arc(0, 0, 66, 0, 6.3); stroke(c, 6)
        a = t*2; c.new_path(); c.move_to(0, 0); c.line_to(40*math.sin(a), -40*math.cos(a)); c.move_to(0, 0); c.line_to(0, -28); stroke(c, 6)
    elif kind == 'trophy':
        c.move_to(-50, -60); c.line_to(50, -60); c.curve_to(50, 10, 20, 30, 0, 30); c.curve_to(-20, 30, -50, 10, -50, -60); fs(c, hexc('e8c04a'))
        rrect(c, -10, 30, 20, 30, 3); fs(c, hexc('c89a2a')); rrect(c, -40, 58, 80, 18, 4); fs(c, hexc('6a4a2a'))
        poly(c, [((16 if i % 2 == 0 else 7)*math.sin(i*math.pi/5), -22 - (16 if i % 2 == 0 else 7)*math.cos(i*math.pi/5)) for i in range(10)]); c.set_source_rgb(1, 1, 1); c.fill()
    elif kind == 'scale':
        rrect(c, -6, -80, 12, 150, 3); fs(c, hexc('c8a24a')); rrect(c, -50, 66, 100, 14, 4); fs(c, hexc('8a6a2a'))
        tl = math.sin(t*1.5)*0.12; c.save(); c.translate(0, -76); c.rotate(tl)
        c.move_to(-110, 0); c.line_to(110, 0); stroke(c, 7, hexc('8a6a2a'))
        for s_ in (-1, 1):
            c.move_to(s_*110, 0); c.line_to(s_*110 - 34, 70); c.move_to(s_*110, 0); c.line_to(s_*110 + 34, 70); stroke(c, 2.5)
            c.move_to(s_*110 - 44, 70); c.curve_to(s_*110 - 30, 96, s_*110 + 30, 96, s_*110 + 44, 70); c.close_path(); fs(c, hexc('e0c060'))
        c.restore()
    elif kind == 'question':
        text_c(c, '?', 0, 30, 130, (1, 1, 1))
    elif kind == 'bill':
        rrect(c, -60, -80, 120, 160, 6); fs(c, (1, 1, 1, 1))
        for i in range(5): c.rectangle(-40, -50 + i*22, 80 - (i % 2)*30, 8); c.set_source_rgba(0.6, 0.6, 0.6, 1); c.fill()
    elif kind == 'warning':
        poly(c, [(0, -70), (74, 60), (-74, 60)]); fs(c, hexc('f2c43a')); text_c(c, '!', 0, 46, 80, LINE)
    elif kind == 'phone':
        rrect(c, -40, -74, 80, 148, 14); fs(c, hexc('2e3240')); rrect(c, -32, -62, 64, 118, 6); c.set_source_rgba(*hexc('7ab8e0')); c.fill()
    elif kind == 'briefcase':
        rrect(c, -80, -40, 160, 110, 10); fs(c, hexc('7a4a2c')); rrect(c, -26, -64, 52, 30, 8); stroke(c, 7); c.move_to(-80, 0); c.line_to(80, 0); stroke(c, 3)
    elif kind == 'gear':
        for i in range(8):
            c.save(); c.rotate(i*math.pi/4 + t); rrect(c, -14, -74, 28, 30, 4); fs(c, hexc('9aa4b0')); c.restore()
        c.arc(0, 0, 54, 0, 6.3); fs(c, hexc('9aa4b0')); c.arc(0, 0, 20, 0, 6.3); fs(c, hexc('5a6470'))
    elif kind == 'book':
        rrect(c, -80, -56, 160, 112, 6); fs(c, hexc('8a3a3a')); rrect(c, -70, -46, 140, 92, 4); fs(c, hexc('f6ecd6'), 2); c.move_to(0, -46); c.line_to(0, 46); stroke(c, 3)
    elif kind == 'lock':
        c.arc(0, -30, 34, math.pi, 0); stroke(c, 12, hexc('9aa4b0')); rrect(c, -52, -30, 104, 90, 10); fs(c, hexc('e8c04a'))
    elif kind == 'handshake':
        c.save(); c.rotate(-0.3); rrect(c, -100, -20, 110, 40, 18); fs(c, hexc('c98d68')); c.restore()
        c.save(); c.rotate(0.3); rrect(c, -10, -20, 110, 40, 18); fs(c, hexc('8d5a3b')); c.restore()
    elif kind == 'mango':
        c.save(); c.rotate(0.5); shade(c, lambda: (c.move_to(0, -56), c.curve_to(50, -56, 56, 20, 14, 58), c.curve_to(-20, 74, -54, 30, -44, -14), c.curve_to(-38, -42, -20, -56, 0, -56), c.close_path()), lambda: c.rectangle(14, -80, 60, 160), hexc('f4b52e'), hexc('dd8f22')); c.restore()
        c.move_to(20, -52); c.line_to(28, -74); stroke(c, 6, hexc('6a4a2a')); c.move_to(28, -70); c.curve_to(48, -92, 78, -84, 84, -66); c.curve_to(62, -56, 40, -56, 28, -70); fs(c, hexc('5a9a4a'), 2.8)
    elif kind == 'umbrella':
        c.move_to(0, -70); c.line_to(0, 92); c.curve_to(0, 116, 34, 116, 34, 92); stroke(c, 8, hexc('5a4030'))
        canopy(c)
    elif kind == 'coconut':
        c.arc(0, 0, 58, 0, 6.3); fs(c, hexc('6aa04a')); c.new_path(); c.arc(0, -44, 14, 0, 6.3); fs(c, hexc('d8c79a'), 2.6); c.move_to(10, -46); c.line_to(36, -100); stroke(c, 6, (1, 1, 1))
    elif kind == 'rice':
        c.move_to(-58, 6); c.curve_to(-50, -56, 50, -56, 58, 6); c.close_path(); fs(c, hexc('fbf8f0')); c.move_to(-78, 4); c.line_to(78, 4); c.curve_to(66, 70, -66, 70, -78, 4); c.close_path(); fs(c, hexc('4a86b8'))
    elif kind == 'basket':
        shade(c, lambda: (c.move_to(-72, -20), c.line_to(72, -20), c.line_to(52, 60), c.line_to(-52, 60), c.close_path()), lambda: c.rectangle(16, -30, 80, 110), hexc('cf9c54'), hexc('b07f3c'))
        for i in range(4): c.move_to(-68 + i*5, -4 + i*18); c.line_to(68 - i*5, -4 + i*18); stroke(c, 2.4, hexc('8a5f2a'))
        c.move_to(-62, -20); c.curve_to(-50, -96, 50, -96, 62, -20); stroke(c, 7, hexc('8a5f2a'))
    elif kind == 'fish':
        c.move_to(50, 0); c.line_to(96, -34); c.line_to(96, 34); c.close_path(); fs(c, hexc('4a86b8')); shade(c, lambda: (c.move_to(-80, 0), c.curve_to(-40, -56, 30, -50, 60, 0), c.curve_to(30, 50, -40, 56, -80, 0), c.close_path()), lambda: c.rectangle(-90, 6, 200, 60), hexc('7ab8e0'), hexc('5a98c4')); c.new_path(); c.arc(-46, -8, 6, 0, 6.3); c.set_source_rgb(*LINE); c.fill()
    elif kind == 'moto':
        for x_ in (-66, 66): c.new_path(); c.arc(x_, 40, 34, 0, 6.3); fs(c, hexc('2a2a30')); c.new_path(); c.arc(x_, 40, 14, 0, 6.3); fs(c, hexc('c4ccd4'), 2.6)
        c.move_to(-66, 40); c.line_to(-30, 36); c.line_to(20, 36); c.line_to(56, -40); stroke(c, 9, hexc('8a929c'))
        shade(c, lambda: (c.move_to(-88, -8), c.curve_to(-60, -34, -10, -22, 6, 10), c.line_to(34, 6), c.line_to(48, -46), c.line_to(66, -46), c.line_to(56, 26), c.line_to(-30, 32), c.close_path()), lambda: c.rectangle(-100, 6, 200, 60), hexc('8e44ad'), hexc('6a2c91'))
        rrect(c, -84, -36, 78, 18, 9); fs(c, hexc('2a2a30')); c.move_to(40, -62); c.line_to(72, -70); stroke(c, 7)
    elif kind == 'dog':
        c.move_to(56, -6); c.curve_to(90, -20, 88, -50, 80, -56 + 6*math.sin(t*9)); stroke(c, 12, hexc('b87a42'))
        for x_ in (-40, -18, 24, 46): rrect(c, x_-8, 20, 16, 50, 7); fs(c, hexc('b87a42'))
        rrect(c, -56, -22, 116, 60, 28); fs(c, hexc('c98a4e')); c.new_path(); c.arc(-62, -38, 34, 0, 6.3); fs(c, hexc('c98a4e')); rrect(c, -110, -38, 44, 26, 13); fs(c, hexc('e2b98a'))
        poly(c, [(-62, -68), (-36, -76), (-34, -34)]); fs(c, hexc('8a5a30')); c.new_path(); c.arc(-108, -32, 7, 0, 6.3); c.new_sub_path(); c.arc(-72, -46, 5, 0, 6.3); c.set_source_rgb(*LINE); c.fill()
    elif kind == 'chicken':
        for x_ in (-8, 14): c.move_to(x_, 40); c.line_to(x_, 74); stroke(c, 5, hexc('e0902a'))
        shade(c, lambda: (c.move_to(-46, -44), c.curve_to(-40, 60, 50, 70, 74, -30), c.curve_to(40, 6, 10, -10, -10, -46), c.close_path()), lambda: c.rectangle(16, -60, 80, 140), hexc('f6f0e2'), hexc('dccfb4')); c.new_path(); c.arc(-28, -52, 24, 0, 6.3); fs(c, hexc('f6f0e2'))
        poly(c, [(-50, -54), (-74, -46), (-48, -40)]); fs(c, hexc('e0902a'), 2.4); c.new_path(); c.arc(-34, -80, 8, 0, 6.3); c.new_sub_path(); c.arc(-22, -82, 9, 0, 6.3); c.set_source_rgba(*hexc('d0382e')); c.fill(); c.arc(-34, -56, 4, 0, 6.3); c.set_source_rgb(*LINE); c.fill()
    elif kind == 'cow':
        for x_ in (-50, -26, 36, 60): rrect(c, x_-9, 14, 18, 58, 5); fs(c, hexc('6a6470'))
        rrect(c, -66, -42, 144, 76, 34); fs(c, hexc('7d7684')); rrect(c, -122, -66, 66, 58, 24); fs(c, hexc('7d7684')); rrect(c, -132, -34, 40, 28, 12); fs(c, hexc('b9b0bc'))
        c.move_to(-104, -64); c.curve_to(-150, -90, -130, -110, -118, -108); c.move_to(-72, -64); c.curve_to(-26, -90, -46, -110, -58, -108); stroke(c, 9, hexc('e8dcc4')); c.new_path(); c.arc(-94, -46, 5, 0, 6.3); c.set_source_rgb(*LINE); c.fill()
    elif kind == 'monkey':
        for s in (-1, 1): c.new_path(); c.arc(s*52, -8, 22, 0, 6.3); fs(c, hexc('d9a878'))
        c.new_path(); c.arc(0, -4, 56, 0, 6.3); fs(c, hexc('8a5a38')); c.save(); c.translate(0, 12); c.scale(1.15, 0.95); c.new_path(); c.arc(0, 0, 36, 0, 6.3); c.restore(); fs(c, hexc('e2b98a'), 2.6)
        for s in (-1, 1): c.new_path(); c.arc(s*16, -6, 6, 0, 6.3); c.set_source_rgb(*LINE); c.fill()
        c.move_to(-16, 24); c.curve_to(-6, 36, 6, 36, 16, 24); stroke(c, 4)
    elif kind == 'tree':
        rrect(c, -12, 0, 24, 90, 4); fs(c, hexc('7a5236'))
        for x_, y_, r_ in ((-40, -10, 42), (40, -10, 42), (0, -52, 50)): c.new_path(); c.arc(x_, y_, r_, 0, 6.3); fs(c, hexc('5a9a4a'))
    elif kind == 'rain':
        c.save(); c.scale(0.9, 0.9); cloud(c, -50, -30, 1.0, hexc('aeb8c8')); c.restore()
        for i in range(5): y_ = 14 + ((t*90 + i*23) % 60); c.move_to(-50 + i*24, y_); c.line_to(-55 + i*24, y_ + 16); stroke(c, 5, hexc('5aa0e0'))
    elif kind == 'helmet':
        shade(c, lambda: (c.move_to(-74, 34), c.curve_to(-84, -80, 84, -80, 74, 34), c.line_to(40, 34), c.curve_to(30, 0, -30, 0, -40, 34), c.close_path()), lambda: c.rectangle(20, -90, 90, 140), hexc('8e44ad'), hexc('6a2c91')); c.move_to(-40, -26); c.curve_to(-26, -46, -8, -50, 6, -50); stroke(c, 8, (0.95, 0.9, 1))
    elif kind == 'gift':
        rrect(c, -62, -20, 124, 84, 6); fs(c, hexc('e05a5a')); rrect(c, -72, -44, 144, 28, 6); fs(c, hexc('c4403a')); rrect(c, -12, -44, 24, 108, 2); fs(c, hexc('f6d26a'), 2.6)
        for s in (-1, 1): c.move_to(0, -44); c.curve_to(s*20, -92, s*70, -80, 0, -44); fs(c, hexc('f6d26a'), 2.6)
    elif kind == 'star':
        poly(c, [((70 if i % 2 == 0 else 30)*math.sin(i*math.pi/5), -(70 if i % 2 == 0 else 30)*math.cos(i*math.pi/5)) for i in range(10)]); fs(c, hexc('f6c83a'), 4)
    elif kind == 'lifejacket':
        for s in (-1, 1):
            shade(c, lambda: (c.move_to(s*6, 74), c.line_to(s*6, -20), c.line_to(s*26, -74), c.line_to(s*52, -74), c.line_to(s*62, -20), c.line_to(s*62, 74), c.close_path()), lambda: c.rectangle(36, -80, 40, 170), hexc('f07a24'), hexc('c95c12'))
        for y in (-4, 36): c.rectangle(-62, y, 124, 13); c.set_source_rgba(*hexc('f4ead0')); c.fill_preserve(); stroke(c, 2.6); rrect(c, -10, y-3, 20, 19, 3); fs(c, hexc('2b2b2e'), 2.4)
    elif kind == 'cup':
        c.move_to(-46, -40); c.line_to(46, -40); c.line_to(34, 60); c.line_to(-34, 60); c.close_path(); fs(c, hexc('c98a4e')); c.rectangle(-46, -40, 92, 20); c.set_source_rgba(*hexc('f6ecd6')); c.fill(); c.move_to(10, -40); c.line_to(26, -96); stroke(c, 7, hexc('d0382e'))

THINGS = ('money', 'bag', 'house', 'heart', 'shield', 'clock', 'trophy', 'scale', 'question', 'bill', 'warning', 'phone', 'briefcase', 'gear',
          'book', 'lock', 'handshake', 'mango', 'umbrella', 'coconut', 'rice', 'basket', 'fish', 'moto', 'dog', 'chicken', 'cow', 'monkey',
          'tree', 'rain', 'helmet', 'gift', 'star', 'cup', 'lifejacket')

setup(W, H)

import beasts  # last: it draws with what is above
