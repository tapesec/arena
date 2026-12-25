# The six drapes of the track wall that face the camera of the 3v3 arena, painted one by one (2026-12-25; before, flat
# colors with folds worked out by the shader at every pixel of every image): folds in frank tones, a braid sewn along the
# edge, an emblem that follows the folds, and what each has lived. Side by side in one picture, Dawn then Dusk, from the
# starting pens to the side gate (the order of game/arenaDrapes.ts).
# Usage (numpy only, Blender's python has it):
#   /Applications/Blender.app/Contents/MacOS/Blender -b --python scripts/paint-arena-drapes.py
#   npx tsx scripts/pack-arena-light.mts
import math
import os
import tempfile
import numpy as np

# One drape (m): X across from its middle, D down from the edge of the wall (less than 0: laid on top of it). Painted
# twice as large as it is packed (256 by 832 each). Same sizes in game/arenaDrapes.ts.
WIDE, TOP, BOTTOM = 1.2, -0.8, 3.1
W, H = 512, 1664
HALF, HEM, POINT = 0.54, 2.61, 0.42
X, D = np.meshgrid((np.arange(W) + 0.5) / W * WIDE - WIDE / 2, (np.arange(H) + 0.5) / H * (BOTTOM - TOP) + TOP)
STUD = 0.36


def smooth(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def over(under, color, cover):
    return under + (np.asarray(color, dtype=float) - under) * np.asarray(cover)[..., None]


def noise(x, y, cx, cy, seed):
    """Value noise, 0 to 1, features of cx by cy metres."""
    grid = np.random.default_rng(seed).random((128, 128))
    u, v = x / cx + 40.3, y / cy + 40.7
    i, j = np.floor(u).astype(int), np.floor(v).astype(int)
    a, b = u - i, v - j
    a, b = a * a * (3 - 2 * a), b * b * (3 - 2 * b)
    g = lambda m, n: grid[(j + n) % 128, (i + m) % 128]
    return (g(0, 0) * (1 - a) + g(1, 0) * a) * (1 - b) + (g(0, 1) * (1 - a) + g(1, 1) * a) * b


def folds(seed):
    """How far the cloth stands out: long folds that open towards the hem, others that hang from the two studs."""
    fall = np.clip(D / 3, 0, 1)
    # (The long folds are also those of the mesh, see arenaDrapes.ts.)
    long = np.sin(2 * math.pi * (2.5 * (X / 1.08 + 0.5) + 0.13 * np.sin(2.2 * fall + seed)) + 1.7 * seed)
    height = 0.032 * (0.25 + 0.75 * fall) * long * smooth(-0.05, 0.9, D)
    fine = np.sin(2 * math.pi * (4.3 * X + 0.25 * np.sin(1.7 * D + 2 * seed)) + seed)
    height += 0.008 * fine * smooth(0.3, 1.6, D)
    for side in (-1, 1):
        height += 0.03 * np.exp(-(((X - side * STUD * (1 - 0.12 * np.clip(D, 0, 3))) / 0.055) ** 2)) * smooth(-0.1, 0.12, D) * smooth(1.5, 0.3, D)
    # Swags between the studs.
    sag = D - 0.32 * (1 - (X / STUD) ** 2)
    for i, at in enumerate((0.04, 0.24, 0.5)):
        height += (0.02 - 0.004 * i) * np.exp(-(((sag - at) / 0.05) ** 2)) * smooth(STUD + 0.08, STUD - 0.12, np.abs(X))
    # Soft dents, laid on the wall as well.
    return height + 0.012 * (noise(X, D, 0.4, 0.6, 7 + seed) - 0.5) * smooth(0.2, -0.1, D)


def tones(shades, tone):
    """Three frank tones, with the edge a loaded brush leaves, and a stroke of light on the crests."""
    dark, mid, light = (np.array(c, dtype=float) for c in shades)
    paint = over(np.broadcast_to(dark, tone.shape + (3,)), mid, 0.65 * smooth(0.33, 0.39, tone) + 0.35 * smooth(0.12, 0.55, tone))
    paint = over(paint, light, 0.65 * smooth(0.62, 0.67, tone) + 0.35 * smooth(0.5, 0.95, tone))
    return over(paint, light * 0.4 + 153, 0.55 * smooth(0.86, 0.9, tone))


def star(x, y, size, points=4, waist=0.3, turn=0.0):
    """Less than 0 inside a star."""
    r, a = np.hypot(x, y), np.arctan2(x, -y) + turn
    k = np.abs(((a * points / (2 * math.pi)) + 0.5) % 1 - 0.5) * 2
    return r - size / (1 + (1 / waist - 1) * k)


def sun(x, y):
    r, a = np.hypot(x, y), np.arctan2(x, -y)
    rays = star(x, y, 0.38, 8, 0.4)
    short = star(x, y, 0.29, 8, 0.55, math.pi / 8)
    shape = np.minimum(np.minimum(rays, short), r - 0.17)
    # Cut in it: a ring between the disc and the rays, a spiral in the middle.
    ring = np.abs(r - 0.18) - 0.011
    spiral = np.where(r < 0.13, np.abs(((r / 0.052 - a / (2 * math.pi)) % 1) - 0.5) * 0.052 - 0.007, 1.0)
    return shape, np.minimum(ring, spiral)


def moon(x, y):
    shape = np.maximum(np.hypot(x + 0.02, y) - 0.31, 0.25 - np.hypot(x - 0.1, y + 0.035))
    shape = np.minimum(shape, star(x - 0.13, y + 0.04, 0.12, 4, 0.25))
    inner = np.abs(np.hypot(x - 0.03, y + 0.01) - 0.285) - 0.006
    return shape, np.where(np.hypot(x + 0.02, y) < 0.285, inner, 1.0)


DAWN = dict(field=[(158, 136, 176), (232, 220, 200), (255, 250, 234)], braid=[(118, 62, 44), (206, 138, 48), (255, 212, 112)], thread=[(118, 50, 26), (206, 116, 22), (250, 188, 66)], line=(78, 36, 44))
DUSK = dict(field=[(42, 20, 82), (104, 56, 160), (164, 108, 218)], braid=[(24, 28, 88), (52, 76, 180), (112, 154, 242)], thread=[(98, 104, 160), (186, 198, 232), (250, 252, 255)], line=(22, 12, 52))


def drape(index):
    dawn, story = index < 3, index % 3
    camp = DAWN if dawn else DUSK
    height = folds(index + 1)
    dh_x, dh_d = np.gradient(height, axis=1) / (WIDE / W), np.gradient(height, axis=0) / ((BOTTOM - TOP) / H)
    # Lit from above, from the left; the brush wanders along the fall of the cloth.
    brush = 0.6 * noise(X, D, 0.035, 0.4, 20 + index) + 0.4 * noise(X, D, 0.012, 0.16, 40 + index) - 0.5
    tone = 0.56 + 1.15 * dh_x + 0.9 * dh_d + 0.2 * brush
    tone += 0.12 * smooth(0.0, -0.1, D) - 0.2 * smooth(0.45, 0.02, D) * smooth(-0.02, 0.03, D)
    # The edge, frayed a little.
    grit = noise(X, D, 0.03, 0.03, 60 + index) - 0.5
    hem = HEM + POINT * (1 - np.abs(X) / HALF)
    if index == 5:
        # Its hem in rags: long tongues, torn at different heights.
        tongue = noise(X, D * 0, 0.13, 1, 71)
        hem = hem - 0.05 - 0.75 * smooth(0.3, 0.85, tongue) - 0.1 * noise(X, D, 0.03, 0.3, 72)
    edge = np.minimum(np.minimum(HALF - np.abs(X), (HEM + POINT * (1 - np.abs(X) / HALF) - D) * 0.79), D + 0.79)
    inside = np.minimum(np.minimum(HALF - np.abs(X), (hem - D) * 0.79), D + 0.79) + 0.012 * grit

    paint = tones(camp["field"], tone)
    # Woven: a pattern hardly told from the cloth.
    weave = np.abs(((X + 0.035 * np.round(D / 0.14 % 2)) / 0.14 + 0.5) % 1 - 0.5) + np.abs((D / 0.14) % 1 - 0.5)
    paint *= (1 + 0.05 * smooth(0.17, 0.12, weave))[..., None]
    # The braid, its shadow on the cloth, its stitches and lozenges.
    paint *= (1 - 0.4 * smooth(0.165, 0.115, edge))[..., None]
    cover = smooth(0.122, 0.116, edge)
    along = np.where((HEM + POINT * (1 - np.abs(X) / HALF) - D) * 0.79 < HALF - np.abs(X), X * 1.27, D)
    braid = tones(camp["braid"], tone + 0.14 * smooth(0.03, 0.05, edge) * smooth(0.1, 0.08, edge) - 0.05)
    lozenge = np.abs((along / 0.11) % 1 - 0.5) * 0.11 + np.abs(edge - 0.062)
    braid = over(braid, camp["line"], 0.75 * smooth(0.043, 0.038, lozenge))
    braid = over(braid, camp["thread"][2], 0.9 * smooth(0.024, 0.019, lozenge))
    braid = over(braid, camp["line"], 0.6 * smooth(0.012, 0.006, np.abs(edge - 0.113)))
    paint = over(paint, braid, cover)

    # The emblem, sewn on: it follows the folds, its rim is raised, it throws a thin shadow.
    ex, ey = X + 0.9 * height, D - 1.36 + 0.5 * height
    shape, cut = sun(ex, ey) if dawn else moon(ex, ey)
    below = np.abs(ex) + np.abs(ey - 0.56) * 0.6 - 0.05
    shape = np.minimum(shape, below)
    for side in (-1, 1):
        shape = np.minimum(shape, np.hypot(ex - side * 0.1, ey - 0.53) - 0.018)
    if index == 3:
        # The moon through its phases, down the cloth.
        for i, phase in enumerate((-0.05, 0.02, 0.2)):
            y = ey - 0.74 - 0.17 * i
            disc = np.hypot(ex, y) - 0.06
            shape = np.minimum(shape, disc if phase > 0.1 else np.maximum(disc, 0.06 - np.hypot(ex - 0.045 - phase, y)))
    shadow_shape = np.roll(shape, (9, 6), axis=(0, 1))
    paint = over(paint, paint * 0.5, smooth(0.012, -0.008, shadow_shape) * (edge > 0.13))
    paint = over(paint, camp["line"], 0.9 * smooth(0.022, 0.016, shape))
    rim = np.gradient(np.clip(shape, -0.03, 0.0), axis=0) * -1 + np.gradient(np.clip(shape, -0.03, 0.0), axis=1) * -1
    gleam = tones(camp["thread"], tone + 0.05 - 90 * rim + 0.12 * np.sin((X + D) * 260) * 0.5)
    gleam = over(gleam, camp["line"], 0.7 * smooth(0.003, -0.002, cut))
    paint = over(paint, gleam, smooth(0.002, -0.003, shape))

    # The dust of the arena at the hem.
    dust = smooth(1.9, 3.0, D + 0.35 * (noise(X, D, 0.09, 0.3, 80 + index) - 0.5))
    paint = over(paint, paint * np.array([0.7, 0.58, 0.56]) + np.array([20, 10, 8]), 0.75 * dust)

    if index == 0:
        # Burnt at a corner: gone, then charred, then browned.
        fire = np.hypot(X - 0.62, (D - 2.85) * 0.8) + 0.16 * (noise(X, D, 0.1, 0.1, 90) - 0.5) + 0.05 * grit
        paint = over(paint, paint * np.array([0.72, 0.5, 0.34]), smooth(1.0, 0.7, fire))
        paint = over(paint, (34, 22, 24), smooth(0.7, 0.55, fire))
        paint = over(paint, (255, 128, 40), smooth(0.5, 0.47, fire))
        inside = np.minimum(inside, fire - 0.45)
    elif index == 1:
        # Patched with what was at hand, in large stitches.
        for px, pd, wide, tall, turn, cloth in ((-0.17, 2.22, 0.17, 0.2, 0.2, [(104, 34, 40), (178, 66, 48), (226, 120, 74)]), (0.24, 0.72, 0.1, 0.09, -0.15, [(60, 78, 104), (104, 134, 156), (168, 196, 204)])):
            x, y = (X - px) * math.cos(turn) + (D - pd) * math.sin(turn), (D - pd) * math.cos(turn) - (X - px) * math.sin(turn)
            box = np.maximum(np.abs(x) - wide, np.abs(y) - tall) + 0.012 * grit
            paint = over(paint, paint * 0.55, smooth(0.03, 0.0, np.roll(box, (6, 4), axis=(0, 1))))
            sewn = tones(cloth, tone + 0.1 * np.sign(np.sin(y * 75)) * 0.6)
            paint = over(paint, sewn, smooth(0.002, -0.003, box))
            run = np.where(np.abs(x) - wide > np.abs(y) - tall, y, x)
            paint = over(paint, (46, 26, 34), smooth(0.026, 0.022, np.abs(box)) * smooth(0.0, 0.25, np.sin(run * 90) - 0.45))
    elif index == 2:
        # Bleached by the sun, but where another cloth long hung.
        spot = smooth(-0.12, 0.12, X * 0.9 + (D - 1.2) * 0.35 + 0.3 * (noise(X, D, 0.12, 0.35, 91) - 0.5))
        grey = paint.mean(axis=2, keepdims=True)
        paint = paint + (np.clip(grey * np.array([1.12, 1.05, 0.9]) * 0.8 + 50, 0, 255) * 0.65 + paint * 0.35 - paint) * (0.55 * spot)[..., None]
    elif index == 4:
        # Mended with silver thread: stars over the holes, joined like a constellation.
        sky = [(-0.27, 0.62, 0.11), (0.2, 0.42, 0.075), (0.3, 0.86, 0.06), (-0.26, 2.06, 0.085), (0.02, 2.3, 0.065), (0.27, 2.12, 0.12)]
        for (ax, ad, _), (bx, bd, _) in [(sky[0], sky[1]), (sky[1], sky[2]), (sky[3], sky[4]), (sky[4], sky[5])]:
            t = np.clip(((X - ax) * (bx - ax) + (D - ad) * (bd - ad)) / ((bx - ax) ** 2 + (bd - ad) ** 2), 0, 1)
            off = np.hypot(X - ax - t * (bx - ax), D - ad - t * (bd - ad))
            run = t * math.hypot(bx - ax, bd - ad)
            paint = over(paint, (190, 200, 240), 0.85 * smooth(0.0075, 0.004, off) * smooth(-0.2, 0.1, np.sin(run * 120)))
        for ax, ad, size in sky:
            shape = star(X - ax, D - ad, size, 4, 0.22)
            paint = over(paint, camp["line"], 0.8 * smooth(0.016, 0.01, shape))
            paint = over(paint, tones(camp["thread"], tone + 0.25), smooth(0.002, -0.003, shape))
    elif index == 5:
        # Threads hang from the rags.
        paint = over(paint, paint * 0.55, smooth(0.06, 0.0, inside) * (D > 1.6))

    # The studs that hold it, on top of the wall.
    for side in (-1, 1):
        x, y = X - side * STUD, D + 0.14
        far = np.maximum(np.abs(x), np.abs(y)) * 0.6 + np.hypot(x, y) * 0.4
        paint = over(paint, paint * 0.45, smooth(0.1, 0.06, np.hypot(x - 0.015, y - 0.02)))
        paint = over(paint, camp["line"], smooth(0.069, 0.064, far))
        paint = over(paint, tones(camp["thread"], 0.55 - (x + y) * 5), smooth(0.058, 0.054, far))

    # (The color goes on past the edge: the smaller sizes of the picture mix it in.)
    alpha = smooth(-0.004, 0.004, inside) * 255
    return np.dstack([paint, alpha])


picture = np.concatenate([drape(i) for i in range(6)], axis=1)
raw = np.clip(np.round(picture), 0, 255).astype(np.uint8)
target = os.path.join(tempfile.gettempdir(), "arena-drapes.raw")
raw.tofile(target)
print("PAINTED", target, raw.shape)
