"""Words on the picture, in any language the films are made in.

Cairo's own text call draws one letter after another, which is wrong for Khmer: its vowels and subscripts have
to be joined to the letter they belong to. So the letters are placed by HarfBuzz and drawn as outlines, from the
fonts kept in this repository, with one of the Mac's own behind them for Chinese and the odd sign.

A zero-width space is where a line of Khmer may be broken. The engine puts them in before the words get here.
"""
import os
import uharfbuzz as hb

FONTS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "assets", "fonts")
ZW = "\u200b"


class Face:
    def __init__(self, path, index=0):
        self.face = hb.Face(hb.Blob.from_file_path(path), index)
        self.font = hb.Font(self.face)
        self.upem = self.face.upem
        self.paths = {}

    def has(self, ch):
        return self.font.get_nominal_glyph(ord(ch)) is not None

    def path(self, gid):
        if gid not in self.paths:
            got = []
            pen = hb.DrawFuncs()
            pen.set_move_to_func(lambda x, y, d: d.append((0, x, y)))
            pen.set_line_to_func(lambda x, y, d: d.append((1, x, y)))
            pen.set_cubic_to_func(lambda a, b, c, d, x, y, u: u.append((2, a, b, c, d, x, y)))
            pen.set_quadratic_to_func(lambda a, b, x, y, u: u.append((3, a, b, x, y)))
            pen.set_close_path_func(lambda d: d.append((4,)))
            self.font.draw_glyph(gid, pen, got)
            self.paths[gid] = got
        return self.paths[gid]


_faces = None


def faces():
    global _faces
    if _faces is None:
        mac = "/System/Library/Fonts/"
        tries = [(os.path.join(FONTS, "KantumruyPro-Bold.ttf"), 0), (os.path.join(FONTS, "NotoSansKhmer-Black.ttf"), 0),
                 (mac + "Supplemental/Arial Bold.ttf", 0), (mac + "Hiragino Sans GB.ttc", 2),
                 (mac + "Supplemental/Arial Unicode.ttf", 0)]
        _faces = [Face(p, i) for p, i in tries if os.path.exists(p)]
        if not _faces:
            raise SystemExit("There is no font to write with: assets/fonts is empty.")
    return _faces


def _runs(txt):
    """The words cut where the font has to change. A joining mark stays with the letter before it."""
    out = []
    # A Vietnamese word half in one font and half in another looks like a mistake, so it is all in one that has it.
    if not is_tall(txt):
        whole = next((f for f in faces() if all(f.has(ch) for ch in txt)), None)
        if whole:
            return [[whole, txt]]
    for ch in txt:
        if out and (ch in " \u200c\u200d" or "\u17b4" <= ch <= "\u17d3" or out[-1][0].has(ch) and out[-1][0] is faces()[0]):
            out[-1][1] += ch
            continue
        face = next((f for f in faces() if f.has(ch)), faces()[0])
        if out and out[-1][0] is face:
            out[-1][1] += ch
        else:
            out.append([face, ch])
    return out


_shaped = {}


def shaped(txt):
    """(glyphs, width), at a size of one."""
    txt = txt.replace(ZW, "")
    if txt in _shaped:
        return _shaped[txt]
    glyphs, x = [], 0.0
    for face, run in _runs(txt):
        buf = hb.Buffer()
        buf.add_str(run)
        buf.guess_segment_properties()
        hb.shape(face.font, buf)
        k = 1 / face.upem
        for info, pos in zip(buf.glyph_infos, buf.glyph_positions):
            glyphs.append((face, info.codepoint, x + pos.x_offset * k, pos.y_offset * k, k))
            x += pos.x_advance * k
    if len(_shaped) > 4000:
        _shaped.clear()
    _shaped[txt] = (glyphs, x)
    return _shaped[txt]


def width(txt, size):
    return shaped(txt)[1] * size


def outline(c, txt, x, y, size):
    """The letters as a path, starting at x with their feet on y."""
    for face, gid, gx, gy, k in shaped(txt)[0]:
        ox, oy, s = x + gx * size, y - gy * size, k * size
        here = (0, 0)
        for op in face.path(gid):
            p = [(ox + op[i] * s, oy - op[i + 1] * s) for i in range(1, len(op) - 1, 2)]
            if op[0] == 0:
                c.move_to(*p[0])
            elif op[0] == 1:
                c.line_to(*p[0])
            elif op[0] == 2:
                c.curve_to(*p[0], *p[1], *p[2])
            elif op[0] == 3:
                (ax, ay), (bx, by) = p
                c.curve_to(here[0] + 2 / 3 * (ax - here[0]), here[1] + 2 / 3 * (ay - here[1]),
                           bx + 2 / 3 * (ax - bx), by + 2 / 3 * (ay - by), bx, by)
            else:
                c.close_path()
            if p:
                here = p[-1]


def put(c, txt, x, y, size, col, anchor="middle"):
    if anchor == "middle":
        x -= width(txt, size) / 2
    c.new_path()
    outline(c, txt, x, y, size)
    c.set_source_rgba(*(col if len(col) == 4 else (*col, 1)))
    c.fill()


def is_tall(txt):
    """Khmer stacks letters above and below the line and needs more room between two of them."""
    return any("\u1780" <= ch <= "\u17ff" for ch in txt)


def leading(txt):
    return 1.62 if is_tall(txt) else 1.3


def wrap(txt, size, most):
    """Lines no wider than `most`, broken at spaces and at the marks left for it."""
    lines, cur = [], ""
    pieces, word = [], ""
    for ch in txt:
        if ch in (" ", ZW):
            pieces.append((word, ch))
            word = ""
        else:
            word += ch
    pieces.append((word, ""))
    gap = ""
    for word, after in pieces:
        if not word:
            gap = gap or after
            continue
        nxt = cur + gap + word if cur else word
        if cur and width(nxt, size) > most:
            lines.append(cur)
            cur = word
        else:
            cur = nxt
        gap = after
    if cur:
        lines.append(cur)
    return lines or [""]


def fit(txt, size, most, rows=3, least=0.5):
    """The lines, and a size small enough that they fit in `rows` of `most`."""
    s = size
    while s > size * least:
        got = wrap(txt, s, most)
        if len(got) <= rows and all(width(one, s) <= most for one in got):
            return got, s
        s *= 0.93
    return wrap(txt, s, most), s


def typed(txt, part):
    """The first `part` of it, never half a Khmer letter."""
    n = int(round(len(txt) * max(0.0, min(1.0, part))))
    while 0 < n < len(txt) and ("\u17b4" <= txt[n] <= "\u17d3" or txt[n - 1] == "\u17d2"):
        n += 1
    return txt[:n]
