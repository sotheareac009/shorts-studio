"""The banner of what a film promotes: a roll-up on its foot with the real picture and the name, or the
film-maker's own design in its own shape, on two posts when it is a wide one.

It is not planned with the rest: while the lines that speak of it last it stands in front on the right, beside the
people (a wide one in a tall picture: above their heads), and in the other shots of that place it stands behind them.
"""
import math
import os

import cairo
import numpy as np
from PIL import Image

import engine as E
import words as W
from engine import fs, hexc, rrect

FOOT = 0.05       # of its height, under a tall one
RATIO = 2.05      # how much taller than wide, when it is made here
WIDE = 0.8        # how wide for its height a wide one is. The same number is in server/cartoonPromo.ts


def over(st):
    """Whether it stands above the people's heads instead of beside them."""
    return st.tall and st.panel >= WIDE


def box(st):
    """Where it stands in front: left, top, right, bottom, in the picture. Of one above the heads, the panel."""
    if over(st):
        w = min(0.93*st.w, 600*st.panel); y = st.top + 30
        return (st.w - w)/2, y, (st.w + w)/2, y + w/st.panel
    if st.panel >= WIDE:
        w = min(0.38*st.w, 0.5*st.h*st.panel); right = 0.97*st.w
        return right - w, st.feet - max(0.72*st.h, w/st.panel + 0.2*st.h), right, st.feet
    ratio = 1/st.panel/(1 - FOOT)
    w = st.w*(0.33 if st.tall else 0.2)*(1 if ratio > 1.9 else 1.15); h = w*ratio; room = st.feet - st.top - 0.1*st.h
    if h > room: w, h = room/ratio, room
    right = st.w*(0.975 if st.tall else 0.95)
    return right - w, st.feet - h, right, st.feet


def accent(img):
    """The picture's strongest colour, dark enough for white letters."""
    a = np.asarray(img.resize((24, 24)), dtype=float)/255; k = (a.max(axis=2) - a.min(axis=2))**2
    if k.sum() < 4: return hexc("c8322a")
    import colorsys
    h, l, s = colorsys.rgb_to_hls(*((a*k[..., None]).sum(axis=(0, 1))/k.sum()))
    return (*colorsys.hls_to_rgb(h, min(0.36, max(0.24, l)), max(0.55, s)), 1)


class Banner:
    def __init__(self, promo, folder):
        self.name, self.img, self.col, self.whole = promo.get("shown") or promo["name"], None, hexc("c8322a"), False
        file = os.path.join(folder, promo["picture"]) if promo.get("picture") else ""
        if file and os.path.exists(file):
            img = Image.open(file).convert("RGB"); self.col = accent(img); self.size = img.size; self.whole = bool(promo.get("whole"))
            buf = np.full((img.size[1], img.size[0], 4), 255, np.uint8); buf[..., :3] = np.asarray(img)[..., ::-1]
            self.buf = buf.copy(order="C"); self.img = cairo.ImageSurface.create_for_data(self.buf, cairo.FORMAT_RGB24, *img.size)

    @property
    def panel(self):
        """How wide the panel is for its height."""
        return min(4, max(0.35, self.size[0]/self.size[1])) if self.whole else 1/(RATIO*(1 - FOOT))

    def picture(self, c, x, y, w, h):
        """As big as it goes in there, all of it."""
        iw, ih = self.size; k = min(w/iw, h/ih)
        c.save(); c.translate(x + (w - iw*k)/2, y + (h - ih*k)/2); c.scale(k, k)
        c.set_source_surface(self.img, 0, 0); c.get_source().set_filter(cairo.FILTER_BEST); c.paint(); c.restore()

    def posts(self, c, x, y, w, h, floor):
        """A wide one: the panel at x, y, and two posts under it down to the floor."""
        t = max(10, w*0.022)
        for px in (x + w*0.1, x + w*0.9 - t):
            c.rectangle(px, y + h*0.5, t, floor - y - h*0.5); fs(c, hexc("9aa0ab"))
            rrect(c, px - t*1.3, floor - t*0.8, t*3.6, t*0.9, t*0.3); fs(c, hexc("9aa0ab"))
        c.rectangle(x, y, w, h); fs(c, (1, 1, 1, 1), 5); self.picture(c, x, y, w, h); c.rectangle(x, y, w, h); E.stroke(c, 5)

    def draw(self, c, x, y, w, h):
        """Its panel at x, y and its foot under it."""
        foot = h*FOOT; tall = h - foot; band = tall*(0.27 if self.img else 0.94)
        rrect(c, x - w*0.05, y + tall, w*1.1, foot, foot*0.3); fs(c, hexc("9aa0ab"))
        c.rectangle(x, y, w, tall); fs(c, (1, 1, 1, 1), 5)
        if self.whole:
            self.picture(c, x, y, w, tall); c.rectangle(x, y, w, tall); E.stroke(c, 5); return
        c.rectangle(x, y, w, tall*0.03); c.rectangle(x, y + tall - band, w, band); c.set_source_rgba(*self.col); c.fill()
        if self.img:
            pad = w*0.05; self.picture(c, x + pad, y + tall*0.03 + pad, w - pad*2, tall*0.97 - band - pad*2)
        else:      # Nothing but a name: rays behind it and a frame around it.
            c.save(); c.rectangle(x, y, w, tall); c.clip(); c.set_source_rgba(1, 1, 1, 0.09)
            for i in range(14): c.move_to(x + w/2, y + tall/2); c.arc(x + w/2, y + tall/2, tall, i*math.pi/7, i*math.pi/7 + math.pi/14); c.fill()
            c.restore(); c.rectangle(x + w*0.05, y + w*0.05, w*0.9, tall - w*0.1); c.set_source_rgba(1, 1, 1, 1); c.set_line_width(w*0.014); c.stroke()
        lines, s = W.fit(self.name, w*0.2 if self.img else w*0.24, w*(0.88 if self.img else 0.8), 3 if self.img else 5, 0.3); step = s*W.leading(self.name)
        if len(lines)*step > band*0.92: s *= band*0.92/(len(lines)*step); step = s*W.leading(self.name)
        for i, one in enumerate(lines): E.text_c(c, one, x + w/2, y + tall - band/2 + (i - (len(lines) - 1)/2)*step + s*0.34, s, (1, 1, 1, 1))
        c.rectangle(x, y, w, tall); E.stroke(c, 5)

    def front(self, c, st):
        x0, y0, x1, y1 = box(st)
        if self.panel >= WIDE: self.posts(c, x0, y0, x1 - x0, (x1 - x0)/self.panel, st.feet - (60 if over(st) else 0)); return
        c.save(); c.translate((x0 + x1)/2, y1); c.scale(1, 0.12); c.arc(0, 0, (x1 - x0)*0.66, 0, 6.3); c.restore(); c.set_source_rgba(0, 0, 0, 0.22); c.fill()
        self.draw(c, x0, y0, x1 - x0, y1 - y0)

    def behind(self, c, st):
        if self.panel >= WIDE:
            w = min(560, 330*self.panel); self.posts(c, E.W - w - 24, 804 - (790 if st.tall else 580), w, w/self.panel, 804); return
        h = 430; w = h*(1 - FOOT)*self.panel; self.draw(c, E.W*0.85 - w/2, 804 - h, w, h)
