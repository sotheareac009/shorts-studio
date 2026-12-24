"""Where a scene happens. Every place is drawn around one floor line, at y = 800, whatever the picture's shape:
film.py moves the whole of it so the floor is where the people stand, and `up` says how far the picture goes on above."""
import math
import random
import engine as E
from engine import hexc, fs, stroke, rrect, poly, darker, shade, glow, cairo


def ground(c, top, bottom, y=800):
    g = cairo.LinearGradient(0, y, 0, y + 500)
    g.add_color_stop_rgba(0, *hexc(top)); g.add_color_stop_rgba(1, *hexc(bottom))
    c.rectangle(-300, y, E.W + 600, 2000); c.set_source(g); c.fill()
    c.move_to(-300, y); c.line_to(E.W + 300, y); stroke(c, 3)


def heaven(c, m, t, sun_at=0.7, city=False):
    E.sky(c, m)
    if m is E.MOODS["night"]:
        c.save(); c.translate(0, -60); E.stars(c); c.restore(); E.sun(c, E.W*0.78, 190, 52, m, True)
    else:
        E.sun(c, E.W*sun_at, 420, 72, m)
    near = (*hexc(m["near"])[:3], 0.45) if m is not E.MOODS["day"] else (1, 1, 1, 0.75)
    for k, (x, y, s) in enumerate(((0.12, 170, 1.05), (0.68, 100, 1.3), (0.42, -120, 0.9), (0.85, -300, 1.1))):
        E.cloud(c, E.W*x + t*(4 + k), y, s, near)


def palm(c, x, y, s, m, t, sugar=True):
    """A sugar palm: the tree that says Cambodia at any size."""
    dark = m in (E.MOODS["night"],)
    leaf, bark = hexc("2f5a44") if dark else hexc("4f8a48"), hexc("3a2e30") if dark else hexc("7a5a40")
    c.save(); c.translate(x, y); c.scale(s, s)
    c.move_to(-11, 0); c.curve_to(-7, -160, -5, -280, -6, -400); c.line_to(6, -400); c.curve_to(6, -280, 9, -160, 13, 0); c.close_path(); fs(c, bark)
    c.translate(0, -410); c.rotate(math.sin(t*0.8 + x)*0.03)
    if sugar:
        for i in range(13):
            a = -math.pi*1.12 + i*math.pi*1.24/12
            c.save(); c.rotate(a); c.new_path(); c.move_to(0, -8); c.line_to(96, -34); c.line_to(118, 0); c.line_to(96, 34); c.line_to(0, 8); c.close_path(); fs(c, leaf if i % 2 else darker(leaf, 0.86), 2.4); c.restore()
        c.new_path(); c.arc(0, 0, 30, 0, 6.3); fs(c, leaf, 2.4)
    else:
        for i in range(8):
            a = -math.pi*1.05 + i*math.pi*1.1/7
            c.save(); c.rotate(a); c.new_path(); c.move_to(0, 0); c.curve_to(60, -34, 130, -20, 160, 24); c.curve_to(110, 12, 60, 10, 0, 10); c.close_path(); fs(c, leaf if i % 2 else darker(leaf, 0.86), 2.4); c.restore()
        for q in (-14, 8): c.new_path(); c.arc(q, 14, 14, 0, 6.3); fs(c, hexc("8a6a3a"), 2.4)
    c.restore()


def stilts(c, x, y, s, m):
    """A wooden house on posts, with its stairs."""
    night = m is E.MOODS["night"]
    wood = hexc("5a4650") if night else hexc("b07a4a"); roof = hexc("4a2f44") if night else hexc("a8503a")
    c.save(); c.translate(x, y); c.scale(s, s)
    for px in (-170, -60, 60, 170): rrect(c, px-9, -170, 18, 170, 2); fs(c, darker(wood, 0.7))
    shade(c, lambda: c.rectangle(-200, -330, 400, 164), lambda: c.rectangle(60, -330, 200, 164), wood, darker(wood, 0.84))
    for i in range(1, 7): c.move_to(-200, -330 + i*23); c.line_to(200, -330 + i*23); stroke(c, 1.6, darker(wood, 0.72))
    for wx in (-140, 80): rrect(c, wx, -296, 62, 76, 2); fs(c, hexc("ffd88a") if night else hexc("5a3d2c"))
    rrect(c, -32, -300, 64, 134, 2); fs(c, darker(wood, 0.55))
    shade(c, lambda: (c.move_to(-236, -322), c.line_to(-150, -440), c.line_to(150, -440), c.line_to(236, -322), c.close_path()), lambda: c.rectangle(60, -450, 200, 140), roof, darker(roof, 0.82))
    for i in range(1, 5): c.move_to(-236 + i*18, -322 - i*24); c.line_to(236 - i*18, -322 - i*24); stroke(c, 1.8, darker(roof, 0.7))
    for q in (-26, 26): c.move_to(q, -166); c.line_to(q*1.5, 0); stroke(c, 8, darker(wood, 0.6))
    for i in range(6): c.move_to(-28 - i*2, -140 + i*25); c.line_to(28 + i*2, -140 + i*25); stroke(c, 7, darker(wood, 0.75))
    c.restore()


def hills(c, y, col, k=1.0):
    c.move_to(-300, y)
    x = -300
    while x < E.W + 300:
        c.curve_to(x + 120, y - 90*k - 30*math.sin(x), x + 260, y - 90*k + 30*math.sin(x*1.7), x + 380, y); x += 380
    c.line_to(E.W + 300, y + 60); c.line_to(-300, y + 60); c.close_path(); c.set_source_rgba(*col); c.fill()


def tones(m, day, night):
    return night if m is E.MOODS["night"] else day


def village(c, t, m, up):
    heaven(c, m, t, 0.72)
    hills(c, 790, hexc(m["far"]), 1.2)
    palm(c, E.W*0.9, 800, 1.05, m, t); palm(c, E.W*0.06, 800, 1.25, m, t); palm(c, E.W*0.66, 800, 0.7, m, t)
    stilts(c, E.W*0.33, 800, 1.0, m)
    ground(c, *tones(m, ("c9a56a", "a07a48"), ("3a3550", "262338")))
    for i in range(-1, int(E.W/150) + 1):
        c.move_to(i*150 + 40, 806); c.line_to(i*150 + 50, 786); c.line_to(i*150 + 58, 806); c.line_to(i*150 + 70, 782); c.line_to(i*150 + 78, 806); stroke(c, 4, hexc("5a8a4a"))


def field(c, t, m, up):
    heaven(c, m, t, 0.3)
    hills(c, 770, hexc(m["far"]), 1.6)
    for x, s in ((0.15, 0.62), (0.32, 0.5), (0.8, 0.78)): palm(c, E.W*x, 770, s, m, t)
    ground(c, *tones(m, ("9ccf5a", "5f9a3c"), ("2f5a50", "1f3a3a")), y=766)
    for r in range(9):
        y = 786 + r*r*7
        for i in range(-2, int(E.W/70) + 2):
            x = i*70 + (r % 2)*35; h = 12 + r*4; b = math.sin(t*1.6 + x*0.01 + r)*4
            c.move_to(x, y); c.line_to(x - 7 + b, y - h); c.move_to(x, y); c.line_to(x + 7 + b, y - h)
        stroke(c, 2.4 + r*0.3, hexc(tones(m, "5a9a3a", "3f7a5c")))


def market(c, t, m, up):
    heaven(c, m, t, 0.5)
    E.skyline(c, 800, m, t, True)
    ground(c, *tones(m, ("b9a48c", "8a7460"), ("3c3850", "28253a")))
    cols = ("e05a4a", "f2b632", "4a9ac4", "6ab06a")
    for i in range(-1, int(E.W/360) + 1):
        x = i*360 + 40; a = hexc(cols[i % 4])
        for px in (x + 14, x + 306): rrect(c, px-6, 500, 12, 300, 2); fs(c, hexc("6a4a34"))
        for k in range(8):
            c.new_path(); c.rectangle(x - 14 + k*43.5, 452, 43.5, 66); c.new_sub_path(); c.arc(x - 14 + k*43.5 + 21.7, 518, 21.7, 0, math.pi); c.set_source_rgba(*(a if k % 2 else hexc("f8f0e0"))); c.fill()
        c.rectangle(x - 14, 452, 348, 66); stroke(c, 3)
        rrect(c, x, 690, 320, 110, 4); fs(c, hexc("a8764a"))
        for k in range(8):
            c.new_path(); c.arc(x + 30 + k*37, 682, 21, 0, 6.3); fs(c, hexc(("f4b52e", "d0382e", "6aa04a", "e0902a")[(k//2 + i) % 4]), 2.6)


def shop(c, t, m, up):
    indoors(c, "e2c79a", "8a6a4c", up)
    for r in range(3):
        y = 330 + r*130
        for k in range(int(E.W/54) + 1):
            h = 46 + (k*37 + r*13) % 34
            rrect(c, 20 + k*54, y - h, 40, h, 5); fs(c, hexc(("d0382e", "4a9ac4", "f2b632", "6aa04a", "8e44ad", "f0ece0")[(k*5 + r*2) % 6]), 2.4)
        rrect(c, -40, y, E.W + 80, 14, 2); fs(c, hexc("8a5a3a"))


def indoors(c, wall, floor, up, line=True):
    w, f = hexc(wall), hexc(floor)
    g = cairo.LinearGradient(0, -up, 0, 800); g.add_color_stop_rgba(0, *darker(w, 0.72)); g.add_color_stop_rgba(1, *w)
    c.rectangle(-300, -up - 300, E.W + 600, 1100 + up); c.set_source(g); c.fill()
    if line:
        c.rectangle(-300, 650, E.W + 600, 150); c.set_source_rgba(*darker(w, 0.86)); c.fill()
        c.move_to(-300, 650); c.line_to(E.W + 300, 650); stroke(c, 3, darker(w, 0.6))
    ground(c, floor, "".join(f"{int(v*170):02x}" for v in f[:3]))
    for i in range(-8, int(E.W/90) + 9):
        c.move_to(i*90, 800); c.line_to(i*90 + (i*90 - E.W/2)*0.9, 1700); stroke(c, 2, darker(f, 0.82))


def home(c, t, m, up):
    indoors(c, tones(m, "d3b48f", "6a5a72"), "9a6a4a", up)
    big = E.W > 1200
    E.window(c, E.W*0.6, 170, E.W*0.25, 360, m, t, city=False)
    E.frame_pic(c, E.W*0.13, 220, 170, 130, hexc("e0b070")); E.frame_pic(c, E.W*0.13 + 200, 260, 110, 150, hexc("8ab0c0"))
    if up > 200:
        E.frame_pic(c, E.W*0.3, -110, 220, 150, hexc("c98a6a"))
    E.lamp(c, E.W*0.93, 800)
    if big: E.couch(c, 130, 822, hexc("5a7a8a"))
    E.plant(c, E.W*(0.55 if big else 0.08), 800)


def kitchen(c, t, m, up):
    indoors(c, tones(m, "e6cf9e", "8a6a52"), "7a5236", up)
    E.window(c, E.W*0.38, 170, E.W*0.24, 300, m, t, city=False)
    for k in range(5):
        x = E.W*0.08 + k*62; c.move_to(x, 196); c.line_to(x, 230); stroke(c, 3); c.new_path(); c.arc(x, 262, 28, 0, 6.3); fs(c, hexc(("8a929c", "c4704a")[k % 2]))
    c.move_to(E.W*0.05, 196); c.line_to(E.W*0.05 + 330, 196); stroke(c, 6, hexc("6a4a34"))
    rrect(c, -20, 640, E.W + 40, 30, 4); fs(c, hexc("d8c4a4")); c.rectangle(-20, 670, E.W + 40, 130); fs(c, hexc("8a5a3a"))
    for k in range(int(E.W/210) + 1): rrect(c, 14 + k*210, 686, 184, 100, 4); stroke(c, 3)
    x = E.W*0.8; rrect(c, x - 70, 580, 140, 62, 14); fs(c, hexc("5a6470"))
    for k in range(3):
        y = 560 - ((t*40 + k*40) % 120); c.save(); c.translate(x - 30 + k*30, y); c.new_path(); c.arc(0, 0, 12 + (560 - y)*0.09, 0, 6.3); c.set_source_rgba(1, 1, 1, 0.28*(1 - (560 - y)/120)); c.fill(); c.restore()


def bedroom(c, t, m, up):
    indoors(c, tones(m, "b9b0d0", "4c4668"), "6a5060", up)
    E.window(c, E.W*0.56, 170, E.W*0.28, 340, m, t, city=False)
    rrect(c, E.W*0.05, 560, 26, 250, 6); fs(c, hexc("6a4228")); rrect(c, E.W*0.05, 690, E.W*0.42, 110, 20); fs(c, hexc("7ab0c4")); rrect(c, E.W*0.05 + 30, 650, 130, 56, 22); fs(c, hexc("f6f0e2"))
    if m is E.MOODS["night"]: c.rectangle(-300, -up - 300, E.W + 600, 3000); c.set_source_rgba(0.05, 0.05, 0.18, 0.22); c.fill()


def office(c, t, m, up):
    indoors(c, tones(m, "b9c4cc", "5a6478"), "6a6a72", up)
    x, w = E.W*0.6, E.W*0.3
    E.window(c, x, 150, w, 400, m, t)
    for i in range(9): c.rectangle(x, 160 + i*44, w, 6); c.set_source_rgba(0.95, 0.95, 0.95, 0.5); c.fill()
    fx = E.W*0.14
    E.frame_pic(c, fx, 230, 220, 150, hexc("f0ece0"))
    c.move_to(fx + 30, 350); c.line_to(fx + 80, 310); c.line_to(fx + 120, 326); c.line_to(fx + 190, 262); stroke(c, 6, hexc("5a9a4a"))
    E.plant(c, E.W*0.06, 800)


def school(c, t, m, up):
    indoors(c, tones(m, "efe2b8", "7a7a72"), "a8764a", up)
    x, w = E.W*0.18, E.W*0.64
    rrect(c, x - 14, 186, w + 28, 328, 6); fs(c, hexc("8a5a3a")); rrect(c, x, 200, w, 300, 2); fs(c, hexc("2f5a46"))
    for i in range(4): c.move_to(x + 40, 250 + i*56); c.line_to(x + w*(0.5 + 0.1*((i*3) % 4)), 250 + i*56); stroke(c, 5, (0.85, 0.92, 0.86))
    for px in (0.06, 0.94): E.window(c, E.W*px - 60, 220, 120, 260, m, t, city=False)


def street(c, t, m, up):
    heaven(c, m, t, 0.62)
    E.skyline(c, 760, m, t, True); E.skyline(c, 790, m, t)
    E.ground_street(c); c.rectangle(-300, 1080, E.W + 600, 1500); c.set_source_rgba(*hexc("2e2e36")); c.fill()
    for x in (0.1, 0.86): E.streetlamp(c, E.W*x, m is not E.MOODS["day"])


def roof(c, t, m, up):
    heaven(c, m, t, 0.55); E.stars(c, 0.25); E.skyline(c, 800, m, t, True)
    ground(c, "4a3a52", "241a2c")
    for x in (0.08, 0.76): rrect(c, E.W*x, 700, 150, 100, 4); fs(c, hexc("5a465e"))


def river(c, t, m, up):
    heaven(c, m, t, 0.5)
    hills(c, 640, hexc(m["far"]), 1.3)
    for x, s in ((0.1, 0.6), (0.24, 0.46), (0.88, 0.66)): palm(c, E.W*x, 640, s, m, t)
    g = cairo.LinearGradient(0, 640, 0, 820); g.add_color_stop_rgba(0, *hexc(m["sky"][2])); g.add_color_stop_rgba(1, *hexc(tones(m, "4a8ab0", "24406a")))
    c.rectangle(-300, 640, E.W + 600, 180); c.set_source(g); c.fill()
    for i in range(16):
        x = (i*211 + t*14*(1 + i % 3)) % (E.W + 200) - 100; y = 656 + (i*37) % 130; c.move_to(x, y); c.line_to(x + 46 + (i % 3)*20, y)
    stroke(c, 4, (1, 1, 1))
    bx = E.W*0.62 + math.sin(t*0.4)*20; by = 716 + math.sin(t*1.3)*3
    c.move_to(bx - 150, by - 12); c.curve_to(bx - 90, by + 40, bx + 90, by + 40, bx + 150, by - 12); c.curve_to(bx + 90, by + 8, bx - 90, by + 8, bx - 150, by - 12); fs(c, hexc("7a4e30"))
    ground(c, *tones(m, ("a8b05a", "7a8240"), ("34443c", "202c2c")))


def forest(c, t, m, up):
    heaven(c, m, t, 0.5)
    for layer, (y, s, k) in enumerate(((800, 1.0, 0.62), (800, 1.3, 0.82))):
        col = hexc(tones(m, "4f8a4a", "2a4a44"))
        for i in range(-1, int(E.W/230) + 2):
            x = i*230 + layer*110; r = 90*s + (i*31 % 40)
            rrect(c, x - 14*s, y - 330*s, 28*s, 330*s, 4); fs(c, hexc(tones(m, "6a4a34", "2c2834")), 2.6)
            for dx, dy, q in ((-60, -330, 0.8), (60, -330, 0.8), (0, -410, 1)): c.new_path(); c.arc(x + dx*s, y + dy*s, r*q, 0, 6.3); fs(c, darker(col, k), 2.6)
    ground(c, *tones(m, ("7a9a4a", "4f6a34"), ("26382f", "17221f")))


def pagoda(c, t, m, up):
    heaven(c, m, t, 0.78)
    x = E.W*0.5; night = m is E.MOODS["night"]
    gold, wall_, red = hexc("d8a83a" if not night else "8a6a3a"), hexc("f3e3bf" if not night else "6a6078"), hexc("c05a34" if not night else "5a3040")
    for px in (0.05, 0.95): palm(c, E.W*px, 800, 0.9, m, t)
    c.rectangle(x - 300, 520, 600, 280); fs(c, wall_)
    for k in range(6): rrect(c, x - 288 + k*108, 520, 28, 280, 4); fs(c, gold, 2.6)
    rrect(c, x - 40, 610, 80, 190, 30); fs(c, hexc("7a2a22"))
    for w_, y, h in ((390, 524, 110), (300, 430, 100), (200, 344, 92)):
        poly(c, [(x - w_, y), (x - w_*0.42, y - h), (x + w_*0.42, y - h), (x + w_, y)]); fs(c, red)
        c.move_to(x - w_, y); c.line_to(x + w_, y); stroke(c, 9, gold)
        for s in (-1, 1): c.move_to(x + s*w_, y); c.curve_to(x + s*(w_ + 26), y - 8, x + s*(w_ + 30), y - 40, x + s*(w_ + 16), y - 58); stroke(c, 7, gold)
    poly(c, [(x - 84, 254), (x, 130), (x + 84, 254)]); fs(c, gold); poly(c, [(x - 9, 140), (x + 9, 140), (x, 20)]); fs(c, gold)
    ground(c, *tones(m, ("d9c49a", "b09a70"), ("45405a", "2c2940")))


def stage(c, t, m, up):
    c.set_source_rgba(*hexc("241a2a")); c.paint()
    glow(c, E.W/2, 450, 200, (1, 0.85, 0.6), 0.45, 4)
    ground(c, "8a5a3a", "4a2e20")
    c.save(); c.translate(0, -up)
    for s in (-1, 1):
        for i in range(5):
            a = (i*40 - 30) if s < 0 else E.W - (i*40 + 14); c.new_path(); c.move_to(a, 0); c.curve_to(a + 24, 300, a - 16, 600, a + 8, 806 + up); c.line_to(a + 46, 806 + up); c.curve_to(a + 20, 600, a + 62, 300, a + 42, 0); c.close_path(); fs(c, hexc("9a2a2a") if i % 2 else hexc("7a1e22"), 2.5)
    for i in range(int(E.W/150) + 1): xx = i*150 - 20; c.move_to(xx, 0); c.curve_to(xx + 40, 90, xx + 110, 90, xx + 150, 0); c.close_path(); fs(c, hexc("8a2226"), 2.5)
    c.restore()


def plain(c, t, m, up):
    a, b = {"day": ("4a7ab0", "1c3050"), "gold": ("a85a4a", "3a1c2a"), "night": ("2e3a5a", "0c1020")}.get(next(k for k, v in E.MOODS.items() if v is m), ("4a2e52", "160c1c"))
    g = cairo.RadialGradient(E.W/2, 400 - up*0.4, 80, E.W/2, 400, max(E.W, E.H)*0.8); g.add_color_stop_rgba(0, *hexc(a)); g.add_color_stop_rgba(1, *hexc(b)); c.set_source(g); c.paint()


PLACES = dict(home=home, kitchen=kitchen, bedroom=bedroom, office=office, shop=shop, school=school, street=street, market=market,
              village=village, field=field, river=river, forest=forest, pagoda=pagoda, roof=roof, stage=stage, plain=plain)
