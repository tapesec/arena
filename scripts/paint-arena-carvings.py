# The carved stone of the 3v3 arena, painted by hand (2026-12-25): pillars with their engravings, arches of the gates,
# bowls of the braziers, the great sun and moon with their pedestals. One picture for all, a half per camp, laid out as
# in game/arenaCarvings.ts.
# Usage (numpy only, Blender's python has it):
#   /Applications/Blender.app/Contents/MacOS/Blender -b --python scripts/paint-arena-carvings.py
#   npx tsx scripts/pack-arena-light.mts
import math
import os
import sys
import tempfile
import numpy as np

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from arena_brushes import blur, carved, noise, over, smooth, star, sun, tones  # noqa: E402

# Painted twice as large as it is packed (1536 by 1024); the places below are in packed pixels.
WIDE, TALL, FINE, AROUND = 1536, 1024, 2, 4
TAU = 2 * math.pi
canvas = np.zeros((TALL * FINE, WIDE * FINE, 3))

LOOKS = [
    dict(
        stone=[(116, 90, 106), (204, 184, 154), (244, 229, 200)],
        dark=[(88, 66, 88), (166, 143, 124), (214, 194, 166)],
        metal=[(116, 58, 34), (228, 156, 46), (255, 226, 128)],
        hollow=(74, 46, 62),
        stain=(150, 128, 70),
    ),
    dict(
        stone=[(50, 42, 88), (112, 104, 154), (176, 170, 214)],
        dark=[(38, 32, 72), (84, 78, 126), (138, 132, 180)],
        metal=[(66, 72, 124), (160, 172, 216), (240, 245, 255)],
        hollow=(28, 22, 58),
        stain=(70, 104, 128),
    ),
]


def place(x, y, paint):
    """The paint goes on past its edges, for the smaller sizes of the picture, which mix them in."""
    around = AROUND * FINE
    paint = np.pad(paint, ((around, around), (around, around), (0, 0)), mode="edge")
    x, y = x * FINE - around, y * FINE - around
    canvas[y : y + paint.shape[0], x : x + paint.shape[1]] = paint


def area(wide, tall):
    """Middles of the painted pixels, in packed pixels."""
    return np.meshgrid((np.arange(wide * FINE) + 0.5) / FINE, (np.arange(tall * FINE) + 0.5) / FINE)


def raised(distance, height, soft=1.2):
    """Height of a shape that stands out of the stone (distance: less than 0 inside, in packed pixels)."""
    return height * smooth(soft, -soft, distance)


def box(x, y, cx, cy, half_x, half_y, corner=2.0):
    a, b = np.abs(x - cx) - half_x + corner, np.abs(y - cy) - half_y + corner
    return np.hypot(np.maximum(a, 0), np.maximum(b, 0)) + np.minimum(np.maximum(a, b), 0) - corner


def rough(x, y, seed):
    """Brush marks of the stone and small knocks, as a height."""
    strokes = noise(x, y, 26, 9, seed) * 0.6 + noise(x, y, 9, 5, seed + 1) * 0.4
    knocks = smooth(0.9, 0.99, noise(x, y, 11, 10, seed + 2))
    return 3.4 * blur(strokes, 3) - 2.2 * knocks


def finish(look, height, x, y, seed, metal=None, dark=False, base=0.56, bottom=None):
    """From a height to paint: stone in three tones, metal where asked, hollows drawn, stains of rain and moss."""
    tone = carved(height, base, 0.62, 6) + 0.1 * (noise(x, y, 60, 40, seed + 5) - 0.5)
    paint = tones(look["dark" if dark else "stone"], tone)
    rain = noise(x, y * 0, 5, 1, seed + 6) * smooth(0.35, 0.75, noise(x, y, 40, 90, seed + 7))
    paint = over(paint, paint * np.array([0.8, 0.76, 0.82]), 0.45 * smooth(0.45, 0.7, rain))
    if bottom is not None:
        moss = smooth(0.45, 0.7, noise(x, y, 9, 7, seed + 8)) * smooth(34, 4, bottom)
        paint = over(paint, np.array(look["stain"]) * (0.6 + 0.6 * np.clip(tone, 0, 1))[..., None], 0.6 * moss)
    if metal is not None:
        # Worn metal: brighter than the stone, a gleam across, dull spots, an outline of shadow.
        cover = smooth(0.7, -0.7, metal)
        gleam = 0.16 * np.sin((x + 1.7 * y) / 13 + 2 * noise(x, y, 30, 30, seed + 9))
        shine = tones(look["metal"], tone + 0.06 + gleam)
        shine = over(shine, shine * np.array([0.62, 0.66, 0.68]), 0.5 * smooth(0.66, 0.8, noise(x, y, 8, 6, seed + 10)))
        paint = over(paint, look["hollow"], 0.75 * smooth(3.2, 1.0, metal))
        paint = over(paint, shine, cover)
    # The deepest hollows, drawn.
    deep = blur(height, 5) - height
    return over(paint, look["hollow"], 0.6 * smooth(2.2, 5.0, deep))


def crescent(x, y, r):
    """Less than 0 inside a crescent of radius r, horns to the right."""
    return np.maximum(np.hypot(x, y) - r, 0.8 * r - np.hypot(x - 0.42 * r, y + 0.08 * r))


def emblem(dawn, x, y, r):
    """The sun or the moon in a disc of radius r: the distance to the metal, and to what is cut in it."""
    if dawn:
        shape, cut = sun(x / r * 0.42, y / r * 0.42)
        return shape * r / 0.42, cut * r / 0.42
    shape = np.minimum(crescent(x + 0.08 * r, y, 0.78 * r), star(x - 0.32 * r, y + 0.02 * r, 0.34 * r, 4, 0.28))
    return shape, np.abs(np.hypot(x - 0.03 * r, y + 0.02 * r) - 0.68 * r) - 0.02 * r


def shaft(look, dawn, seed):
    """Seven stones one on the other, a sunk panel down the middle, a medallion, a chain of carved signs."""
    w, h = 184, 760
    x, y = area(w, h)
    height = rough(x, y, seed)
    # Worn corners and the joints between the stones.
    joints = [0, 118, 214, 326, 428, 540, 650, h]
    side = np.minimum(x, w - x) + 3 * (noise(x, y, 9, 12, seed + 11) - 0.5)
    height += 5 * smooth(0, 9, side)
    for joint in joints[1:-1]:
        off = np.abs(y - joint - 1.6 * (noise(x, y * 0, 22, 1, seed + joint) - 0.5))
        height -= 6 * smooth(3.4, 1.0, off)
    # Chips at the corners.
    for i in range(9):
        rng = np.random.default_rng(seed + 60 + i)
        cx, cy, r = (0 if rng.random() < 0.5 else w), joints[rng.integers(1, 7)] + rng.uniform(-16, 16), rng.uniform(7, 13)
        height -= 6 * smooth(r, r - 5, np.hypot((x - cx) * 1.2, y - cy) + 5 * (noise(x, y, 5, 5, seed + 70 + i) - 0.5))
    cx = w / 2
    # The panel: a moulding around a sunk field.
    panel = box(x, y, cx, 470, 50, 254, 10)
    height += raised(np.abs(panel) - 4, 4) - raised(panel + 4, 5)
    metal = np.full_like(x, 99.0)
    # The chain of signs in it, cut from one block to the next.
    for i in range(6):
        cy = 262 + i * 84
        if dawn:
            # A sun that climbs: half discs with their rays, and wheat between them.
            half = np.maximum(np.hypot(x - cx, y - cy - 14) - 17, y - cy - 14)
            rays = np.maximum(np.maximum(star(x - cx, y - cy - 14, 40, 12, 0.5), 22 - np.hypot(x - cx, y - cy - 14)), y - cy - 14)
            shape = np.minimum(half, rays)
            bar = box(x, y, cx, cy + 21, 34, 2.6, 2)
            if i % 2 == 0:
                metal = np.minimum(metal, half)
        else:
            # The moon from one night to the next.
            disc = np.hypot(x - cx, y - cy) - 25
            bite = [99, 34, 20, 0, -20, -34][i]
            shape = disc if bite == 99 else np.maximum(disc, 25 - np.hypot(x - cx - bite, y - cy)) if bite else np.abs(disc) - 2.4
            bar = np.minimum(star(np.abs(x - cx) - 34, y - cy - 34, 9, 4, 0.3), star(x - cx, y - cy - 40, 12, 4, 0.3))
            if i % 2 == 0:
                metal = np.minimum(metal, shape)
        height += raised(np.minimum(shape, bar), 6)
    # The medallion: a ring of metal, a hollow, the emblem standing out of it.
    ex, ey = x - cx, y - 129
    r = np.hypot(ex, ey)
    height += raised(r - 68, 6) - raised(r - 55, 9)
    ring = np.abs(r - 61) - 5
    height += 2.5 * smooth(-2, -4, ring)
    # Notches around the ring.
    height -= 3 * (np.abs(((np.arctan2(ey, ex) / TAU * 24) % 1) - 0.5) < 0.08) * (np.abs(r - 61) < 4)
    shape, cut = emblem(dawn, ex, ey, 54)
    height += raised(shape, 11, 1.8) - 4 * smooth(1.4, 0, cut) * (shape < 0)
    metal = np.minimum(metal, np.minimum(ring, shape))
    # A band of cut lines at the top and at the foot.
    for cy in (28, 744):
        height -= 4 * smooth(1.8, 0.6, np.abs(np.abs(y - cy) - 9))
        height -= 4 * smooth(1.8, 0.6, np.abs(np.abs(((x / 23) % 1) - 0.5) * 23 - np.abs(y - cy) * 0.6)) * (np.abs(y - cy) < 8)
    # Cracks.
    for i in range(3):
        rng = np.random.default_rng(seed + 90 + i)
        top, long, at = rng.uniform(180, 600), rng.uniform(50, 90), rng.choice([0.07, 0.14, 0.88])
        line = np.abs(x - w * at - 9 * (noise(x * 0, y, 1, 11, seed + 95 + i) - 0.5) - 5 * np.sin(y / 17 + i))
        height -= 6 * smooth(1.7, 0.4, line) * (np.abs(y - top) < long / 2)
    return finish(look, height, x, y, seed, metal, bottom=h - y)


def frieze(look, dawn, seed):
    """Cap of the pillars: carved waves of rays, or crescents and stars."""
    w, h = 560, 72
    x, y = area(w, h)
    height = rough(x, y, seed) + 5 * smooth(0, 7, np.minimum(np.minimum(x, w - x), np.minimum(y, h - y)) + 2 * noise(x, y, 8, 8, seed + 1))
    height -= 5 * smooth(2, 0.6, np.abs(np.abs(y - h / 2) - 23))
    step = 70
    gx, gy = (x % step) - step / 2, y - h / 2
    if dawn:
        shape = np.maximum(np.maximum(star(gx, gy - 14, 34, 12, 0.5), 15 - np.hypot(gx, gy - 14)), gy - 14)
        shape = np.minimum(shape, np.maximum(np.hypot(gx, gy - 14) - 11, gy - 14))
        shape = np.minimum(shape, star(np.abs(gx) - step / 2, gy, 9, 4, 0.35))
        gem = np.maximum(np.hypot(gx, gy - 14) - 11, gy - 14)
    else:
        shape = np.minimum(crescent(gx + 4, gy, 17), star(np.abs(gx) - step / 2, gy, 13, 4, 0.3))
        gem = star(np.abs(gx) - step / 2, gy, 13, 4, 0.3)
    height += raised(shape, 7)
    return finish(look, height, x, y, seed, gem, dark=True)


def band(look, dawn, seed):
    """Chiselled metal: a twisted cord between two lips, studs."""
    w, h = 560, 32
    x, y = area(w, h)
    height = 5 * smooth(0, 5, np.minimum(y, h - y)) - 6 * smooth(2, 0.5, np.abs(np.abs(y - h / 2) - 9))
    cord = ((x + 1.1 * (y - h / 2)) / 14) % 1
    height += 5 * np.sin(math.pi * cord) * (np.abs(y - h / 2) < 8)
    stud = np.hypot((x % 70) - 35, y - h / 2) - 8.5
    height = np.where(stud < 1, 2 + raised(stud, 8, 3), height)
    height -= 2.5 * smooth(0.8, 0.95, noise(x, y, 6, 5, seed))
    return finish(look, height, x, y, seed, np.full_like(x, -9.0))


def plinth(look, dawn, seed):
    """Foot of the pillars: three blocks, knocked about, moss at the bottom."""
    w, h = 560, 72
    x, y = area(w, h)
    height = 1.3 * rough(x, y, seed)
    edge = np.minimum(np.minimum(x % 187, 187 - x % 187), np.minimum(y, h - y)) + 5 * (noise(x, y, 9, 7, seed + 1) - 0.5)
    height += 7 * smooth(0, 8, edge)
    height -= 5 * smooth(2, 0.6, np.abs(box(x % 187, y, 93, h / 2, 74, 20, 4)))
    return finish(look, height, x, y, seed, dark=True, bottom=h - y)


def voussoirs(look, dawn, seed):
    """The stones of an arch, ten along (see archStones in arenaCarvings.ts), a line cut along their inner side."""
    w, h = 560, 64
    x, y = area(w, h)
    step = w / 10
    height = 1.2 * rough(x, y, seed)
    edge = np.minimum(np.minimum(x % step, step - x % step), np.minimum(y, h - y)) + 4 * (noise(x, y, 7, 7, seed + 1) - 0.5)
    height += 7 * smooth(0, 7, edge)
    height -= 5 * smooth(1.9, 0.5, np.abs(y - 48))
    which, gx = np.floor(x / step), x % step - step / 2
    sign = star(gx, y - 25, 14, 8 if dawn else 4, 0.45 if dawn else 0.3)
    sign = np.where(which % 2 == 0, sign, np.hypot(gx, y - 25) - 4 if dawn else crescent(gx + 2, y - 25, 11))
    height -= raised(sign, 5)
    paint = finish(look, height, x, y, seed)
    # Not two stones of the same shade.
    shade = 0.9 + 0.17 * np.random.default_rng(seed).random(10)[np.minimum(which, 9).astype(int)]
    return paint * shade[..., None]


def bowl(look, dawn, seed):
    """Side of the bowls, from the rim down: soot, a line of metal, gadroons."""
    w, h = 560, 104
    x, y = area(w, h)
    lobe = np.abs(np.sin(math.pi * x / 35))
    height = rough(x, y, seed) + 10 * lobe**0.55 * smooth(34, 44, y)
    height += raised(np.abs(y - 28) - 4, 5)
    height -= 5 * smooth(2, 0.5, np.abs(y - 37))
    metal = np.maximum(np.abs(y - 28) - 4, -9)
    drop = np.hypot((x % 70) - 35, y - 28) - 7
    height += raised(drop, 4)
    paint = finish(look, height, x, y, seed, np.minimum(metal, drop))
    soot = smooth(0, 1, 1.05 - y / 62 + 0.8 * (noise(x, y * 0.4, 15, 14, seed + 3) - 0.5))
    return over(paint, paint * 0.25 + np.array([14, 8, 14]), 0.8 * soot)


def keystone(look, dawn, seed):
    """Half of it, the middle of the arch at the left: the emblem of its camp, cut in two by the frontier."""
    w, h = 96, 144
    x, y = area(w, h)
    height = rough(x, y, seed) + 7 * smooth(0, 7, np.minimum(w - x, np.minimum(y, h - y)) + 3 * noise(x, y, 7, 7, seed))
    r = np.hypot(x, y - 66)
    height += raised(r - 62, 5) - raised(r - 52, 8)
    ring = np.abs(r - 57) - 5
    if dawn:
        shape, cut = emblem(True, x, y - 66, 50)
    else:
        shape = np.maximum(np.hypot(x, y - 66) - 44, 36 - np.hypot(x + 16, y - 62))
        shape = np.minimum(shape, star(x, y - 66, 22, 4, 0.3))
        cut = np.abs(np.hypot(x + 6, y - 65) - 40) - 0.8
    height += raised(shape, 10, 1.8) - 4 * smooth(1.4, 0, cut) * (shape < 0)
    height -= 5 * smooth(2, 0.6, np.abs(y - 131))
    return finish(look, height, x, y, seed, np.minimum(ring, shape))


def panel(look, dawn, seed):
    """The body of the pedestals: a sunk field, a great lozenge of metal, rays or phases on either side."""
    w, h = 188, 92
    x, y = area(w, h)
    cx, cy = w / 2, h / 2
    height = rough(x, y, seed) + raised(np.abs(box(x, y, cx, cy, 86, 38, 5)) - 3, 5) - raised(box(x, y, cx, cy, 82, 34, 4), 4)
    gem = np.abs(x - cx) * 0.8 + np.abs(y - cy) - 24
    height += raised(gem, 9, 3) - 4 * smooth(1.6, 0.4, np.abs(gem + 8))
    if dawn:
        fan = np.abs((((np.arctan2(y - cy, x - cx) / TAU * 28) % 1) - 0.5)) - 0.24
        height += 5 * smooth(0.06, -0.06, fan) * smooth(0, 3, gem - 7) * (box(x, y, cx, cy, 78, 30, 4) < 0)
    else:
        for i, r in ((-2, 8), (-1, 12), (1, 12), (2, 8)):
            gx = (x - cx - i * 33) * (1 if i < 0 else -1)
            height += raised(crescent(gx, y - cy, r), 6)
    return finish(look, height, x, y, seed, gem, dark=True)


# Half the side of the square of the world that the picture of a statue covers, in the metres of its model.
REACH = 2.6
# Tilt of the crescent, and its discs (see build-arena-kit.py).
BIG, SMALL, ASIDE, TILT = 1.75, 1.42, 0.72, math.radians(50)


def statue(look, dawn, seed):
    """All of metal, seen from the front, its middle at the middle: worked over as goldsmiths do, dark in its hollows."""
    side = 560
    px, py = area(side, side)
    scale = 2 * REACH / side
    x, y = (px - side / 2) * scale, (side / 2 - py) * scale
    # (Heights below in packed pixels, as elsewhere.)
    r, a = np.hypot(x, y), np.arctan2(x, y)
    if dawn:
        # A spiral face, a ring of beads, a ring of flames, then the rays with their ridge.
        spiral = np.abs((((r / 0.13 - a / TAU) % 1) - 0.5)) * 0.13 / scale
        height = -6 * smooth(2.4, 0.6, spiral) * (r < 0.44) + raised((r - 0.5) / scale, 8, 3)
        flames = star(x, y, 1.02, 16, 0.62) / scale
        height += raised(np.maximum(flames, (0.56 - r) / scale), 7, 2)
        beads = np.hypot(r - 1.13, 1.13 * ((((a / TAU * 40) % 1) - 0.5) * TAU / 40)) - 0.055
        height += raised(beads / scale, 6, 2)
        for ring in (0.53, 1.045, 1.215, 1.32):
            height -= 6 * smooth(2.2, 0.6, np.abs(r - ring) / scale)
        turn = (((a / TAU * 16) + 0.5) % 1 - 0.5) * TAU / 16
        ray = r > 1.35
        ridge = np.abs(turn * r) / scale
        height += np.where(ray, 6 * smooth(12, 0, ridge), 0)
        height -= np.where(ray, 4 * smooth(1.8, 0.5, np.abs(ridge - 13 * smooth(2.5, 1.4, r))), 0)
        tone_shift = np.where(ray, 0.12 * np.sign(turn), 0) - 0.3 * smooth(0.1, 0, np.abs(r - 1.36))
    else:
        # In the axes of the crescent before its tilt.
        # (Turned round: the front of the model is the back of its plan, see moon() in arenaCarvings.ts.)
        x = -x
        u, v = x * math.cos(TILT) + y * math.sin(TILT), -x * math.sin(TILT) + y * math.cos(TILT)
        out, inn = BIG - np.hypot(u, v), np.hypot(u - ASIDE, v) - SMALL
        height = np.zeros_like(r)
        across = out / np.maximum(out + inn, 1e-3)
        for line in (0.16, 0.84):
            height -= 7 * smooth(2.4, 0.6, np.abs(across - line) * np.maximum(out + inn, 0) / scale)
        # Craters, and stars cut between them, along the middle of the horns.
        angle = np.arctan2(v, u - 0.2)
        rng = np.random.default_rng(seed)
        for i in range(17):
            t = math.radians(52 + 256 * (i + 0.5) / 17)
            mid = 0.5 * (BIG + SMALL)
            cu, cv = ASIDE / 2 + mid * math.cos(t), mid * math.sin(t)
            size = rng.uniform(0.05, 0.13)
            if i % 4 == 2:
                height -= raised(star(u - cu, v - cv, 0.17, 4, 0.3) / scale, 7)
            else:
                d = np.hypot(u - cu - rng.uniform(-0.09, 0.09), v - cv) - size
                height -= raised(d / scale, 7, 3)
                height += 3 * smooth(3, 0.5, np.abs(d / scale - 2))
        height += 2.5 * np.sin(angle * 26) * smooth(0.84, 0.87, across)
        tone_shift = -0.12 * smooth(0.5, 0.95, across) + 0.12 * smooth(0.4, 0.05, across)
    height += 3 * blur(noise(px, py, 22, 14, seed + 1), 4) - 2.4 * smooth(0.92, 0.99, noise(px, py, 11, 10, seed + 2))
    tone = carved(height, 0.56, 0.62, 7) + tone_shift + 0.07 * np.sin((px + 1.6 * py) / 30 + 3 * noise(px, py, 80, 80, seed + 3))
    paint = tones(look["metal"], tone)
    # Rain and patina.
    rain = noise(px, py * 0, 5, 1, seed + 4) * smooth(0.35, 0.7, noise(px, py, 50, 110, seed + 5))
    paint = over(paint, paint * np.array([0.6, 0.66, 0.68]), 0.5 * smooth(0.42, 0.68, rain))
    hollow = blur(height, 5) - height
    return over(paint, look["hollow"], 0.6 * smooth(2.0, 4.6, hollow))


def patch(look, kind, seed):
    """A small plain square: metal, stone, soot."""
    x, y = area(56, 56)
    height = rough(x, y, seed) + 4 * smooth(0, 5, np.minimum(np.minimum(x, 56 - x), np.minimum(y, 56 - y)))
    paint = finish(look, height, x, y, seed, np.full_like(x, -9.0) if kind == "metal" else None, dark=kind == "soot")
    return paint * 0.28 + np.array([10, 6, 12]) if kind == "soot" else paint


def coals(dawn, seed):
    """Seen from above: lumps black on top, the fire between them."""
    x, y = area(84, 84)
    rng = np.random.default_rng(seed)
    at = rng.uniform(-4, 88, (60, 2))
    d = np.sort(np.stack([np.hypot(x - a, y - b) for a, b in at]), axis=0)
    gap = d[1] - d[0]
    fire = [(150, 26, 10), (255, 120, 20), (255, 226, 120)] if dawn else [(70, 16, 150), (150, 80, 255), (226, 200, 255)]
    paint = tones(fire, 1.05 - gap / 6 + 0.3 * (noise(x, y, 12, 12, seed) - 0.5))
    lump = tones([(20, 10, 18), (52, 34, 44), (104, 78, 84)], 0.2 + 0.05 * gap + 0.3 * smooth(6, -6, y % 14 - 7) * 0.5)
    return over(paint, lump, smooth(3.4, 6.0, gap))


for camp, look in enumerate(LOOKS):
    dawn, left, seed = camp == 0, 768 * camp, 300 + 500 * camp
    for x, y, paint in (
        (4, 4, shaft(look, dawn, seed)),
        (200, 4, statue(look, dawn, seed + 20)),
        (200, 576, frieze(look, dawn, seed + 40)),
        (200, 658, band(look, dawn, seed + 120)),
        (200, 700, plinth(look, dawn, seed + 140)),
        (4, 782, voussoirs(look, dawn, seed + 160)),
        (4, 856, bowl(look, dawn, seed + 180)),
        (574, 782, keystone(look, dawn, seed + 200)),
        (574, 928 + 2, panel(look, dawn, seed + 220)[:-4]),
        (4, 966, patch(look, "metal", seed + 240)[: 54 * FINE]),
        (70, 966, patch(look, "stone", seed + 250)[: 54 * FINE]),
        (136, 966, patch(look, "soot", seed + 260)[: 54 * FINE]),
        (680, 782, coals(dawn, seed + 280)),
    ):
        place(left + x, y, paint)

raw = os.path.join(tempfile.gettempdir(), "arena-carvings.raw")
with open(raw, "wb") as file:
    file.write(np.clip(canvas, 0, 255).astype(np.uint8).tobytes())
print("PAINTED", raw, canvas.shape)
