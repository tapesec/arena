# The awnings over the stands of the 3v3 arena and what holds them, painted by hand (2026-12-25): the four cloths with their
# folds, braid, emblems and wear; the spikes of the two metals; the wood of the gallows, its iron and ropes. All in
# one picture, laid out as in game/arenaAwnings.ts.
# Usage (numpy only, Blender's python has it):
#   /Applications/Blender.app/Contents/MacOS/Blender -b --python scripts/paint-arena-awnings.py
#   npx tsx scripts/pack-arena-light.mts
import math
import os
import sys
import tempfile
import numpy as np

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from arena_brushes import moon, noise, over, smooth, star, sun, tones  # noqa: E402

# Painted twice as large as it is packed (1024 by 1024); the places below are in packed pixels.
SIZE, FINE = 1024, 2
canvas = np.zeros((SIZE * FINE, SIZE * FINE, 3))


def place(x, y, wide, tall, paint, around=0):
    """around: how far the paint goes on past its edges, for the smaller sizes of the picture, which mix them in."""
    paint = np.pad(paint, ((around * FINE,) * 2, (around * FINE,) * 2, (0, 0)), mode="edge")
    x, y, wide, tall = x - around, y - around, wide + 2 * around, tall + 2 * around
    canvas[y * FINE : (y + tall) * FINE, x * FINE : (x + wide) * FINE] = paint


def area(wide, tall):
    """Middles of the painted pixels, in packed pixels."""
    return np.meshgrid((np.arange(wide * FINE) + 0.5) / FINE, (np.arange(tall * FINE) + 0.5) / FINE)


# A cloth: 512 by 400, with a margin of 6; 328 down its slope, then 60 for its valance.
PANEL_W, PANEL_H, MARGIN, SLOPE, VALANCE = 512, 400, 6, 328, 60
# Its size once on the map (m).
ACROSS, DOWN, DROP = 5.79, 3.55, 0.63

CLOTHS = [
    dict(field=[(158, 136, 172), (230, 217, 196), (255, 249, 232)], trim=[(126, 66, 44), (212, 142, 48), (255, 212, 112)], stripe=(58, 40, 52), thread=[(118, 50, 26), (206, 116, 22), (250, 188, 66)], line=(78, 36, 44), dawn=True, great=True),
    dict(field=[(168, 88, 40), (240, 164, 44), (255, 222, 116)], trim=[(158, 136, 172), (230, 217, 196), (255, 249, 232)], stripe=(74, 40, 48), thread=[(190, 160, 150), (248, 232, 200), (255, 252, 238)], line=(110, 54, 40), dawn=True, great=False),
    dict(field=[(66, 24, 104), (136, 60, 186), (194, 120, 234)], trim=[(26, 32, 92), (54, 80, 184), (114, 156, 242)], stripe=(222, 168, 72), thread=[(98, 104, 160), (186, 198, 232), (250, 252, 255)], line=(22, 12, 52), dawn=False, great=True),
    dict(field=[(24, 40, 104), (44, 92, 190), (104, 168, 240)], trim=[(44, 22, 84), (104, 56, 160), (160, 104, 214)], stripe=(222, 168, 72), thread=[(98, 104, 160), (186, 198, 232), (250, 252, 255)], line=(14, 14, 48), dawn=False, great=False),
]


def cloth(index):
    look = CLOTHS[index]
    px, py = area(PANEL_W, PANEL_H)
    # x: across from the middle (m); y: down the slope (m), past DOWN on the valance.
    u = np.clip((px - MARGIN) / (PANEL_W - 2 * MARGIN), 0, 1)
    x = (u - 0.5) * ACROSS
    y = np.where(py < MARGIN + SLOPE, np.clip(py - MARGIN, 0, None) / SLOPE * DOWN, DOWN + np.clip(py - MARGIN - SLOPE, 0, VALANCE) / VALANCE * DROP)
    v = np.clip(y / DOWN, 0, 1)
    seed = 3 * index + 1

    # Folds: long ones down the slope, held tight at the stone and at the beam; swags where the belly pulls on the sides.
    belly = np.sin(math.pi * v)
    height = 0.03 * np.sin(2 * math.pi * (0.9 * x + 0.16 * np.sin(1.6 * y + seed)) + seed) * (0.45 + 0.55 * belly)
    height += 0.012 * np.sin(2 * math.pi * (2.3 * x + 0.2 * np.sin(1.1 * y + 2 * seed)))
    for i in range(4):
        curve = y - (0.55 + 0.62 * i) - 0.55 * (1 - (2 * x / ACROSS) ** 2) * (0.6 + 0.2 * i)
        height += 0.026 * np.exp(-((curve / 0.09) ** 2)) * smooth(0.25, 0.6, np.abs(2 * x / ACROSS))
    # Short pulls from each fixing, along the stone and the beam.
    pull = np.cos(2 * math.pi * u * 8)
    height += 0.022 * pull * (smooth(0.7, 0.0, y) + smooth(DOWN - 0.6, DOWN, y) * (y < DOWN))
    valance = y > DOWN
    height = np.where(valance, 0.035 * np.sin(2 * math.pi * u * 16 + 0.8), height)
    slope_x = np.gradient(height, axis=1) * FINE * (PANEL_W - 2 * MARGIN) / ACROSS
    slope_y = np.gradient(height, axis=0) * FINE * SLOPE / DOWN
    slope_y[np.abs(y - DOWN) < 0.04] = 0
    brush = 0.6 * noise(x, y, 0.06, 0.7, 120 + index) + 0.4 * noise(x, y, 0.025, 0.25, 130 + index) - 0.5
    tone = 0.57 + 1.0 * slope_x + 0.9 * slope_y + 0.22 * brush - 0.1 * belly * (np.abs(x) < 2)
    tone -= 0.28 * smooth(0.32, 0.0, y)

    paint = tones(look["field"], tone)
    # Lengths of cloth sewn side by side.
    for seam in (-1.45, 0.0, 1.45):
        off = np.abs(x - seam - 0.02 * np.sin(3 * y))
        paint = over(paint, paint * 0.62, smooth(0.022, 0.008, off) * (y < DOWN))
        paint = over(paint, look["field"][2], 0.5 * smooth(0.012, 0.004, np.abs(off - 0.045)) * (np.sin(y * 34) > 0.1) * (y < DOWN))

    # The emblem in the middle, or small ones by rows; all follow the folds.
    ex, ey = x + 0.7 * height, y - 1.72 + 0.5 * height
    if look["great"]:
        zoom = 2.35
        shape, cut = sun(ex / zoom, ey / zoom) if look["dawn"] else moon(ex / zoom, ey / zoom)
        shape, cut = shape * zoom, cut * zoom
        ring = np.abs(np.hypot(ex, ey) - 1.13) - 0.035
        beads = np.hypot(np.hypot(ex, ey) - 1.28, 1.28 * (((np.arctan2(ey, ex) / (2 * math.pi) * 24) % 1) - 0.5) * 2 * math.pi / 24) - 0.04
        shape = np.minimum(shape, np.minimum(ring, beads))
        for side in (-1, 1):
            shape = np.minimum(shape, star(ex - side * 1.76, ey, 0.24, 4, 0.28))
    else:
        row = np.round(ey / 0.86)
        cx = ex - 0.62 * (row % 2)
        gx, gy = cx - 1.24 * np.round(cx / 1.24), ey - 0.86 * row
        if look["dawn"]:
            shape = np.minimum(np.hypot(gx, gy) - 0.1, np.maximum(star(gx, gy, 0.25, 8, 0.35), 0.13 - np.hypot(gx, gy)))
        else:
            shape = np.maximum(np.hypot(gx, gy) - 0.19, 0.155 - np.hypot(gx - 0.075, gy + 0.03))
            shape = np.where((np.round(cx / 1.24) + row) % 2 == 0, shape, star(gx, gy, 0.2, 4, 0.25))
        shape = np.where(np.abs(row) < 2, shape, 1.0)
        cut = np.ones_like(shape)
    inner = (np.abs(x) < ACROSS / 2 - 0.78) & (y > 0.3) & (y < DOWN - 0.3)
    shape = np.where(inner, shape, 1.0)
    paint = over(paint, paint * 0.55, smooth(0.02, -0.01, np.roll(shape, (8, 5), axis=(0, 1))))
    paint = over(paint, look["line"], 0.9 * smooth(0.04, 0.026, shape))
    gleam = over(tones(look["thread"], tone + 0.12 + 0.06 * np.sin((x + y) * 110)), look["line"], 0.75 * smooth(0.008, -0.004, cut))
    paint = over(paint, gleam, smooth(0.006, -0.006, shape))

    # Two stripes along each side, as on the first awnings, and a braid at the edge.
    side = ACROSS / 2 - np.abs(x)
    for at, wide in ((0.27, 0.075), (0.59, 0.075)):
        band = np.abs(side - at - 0.012 * (noise(x, y, 0.1, 0.1, 140) - 0.5)) - wide
        stripe = tones([np.array(look["stripe"]) * 0.6, look["stripe"], np.minimum(np.array(look["stripe"]) * 1.35 + 12, 255)], tone)
        paint = over(paint, stripe, smooth(0.008, -0.008, band) * (y < DOWN))
    edge = np.minimum(side, y)
    braid = tones(look["trim"], tone)
    paint = over(paint, paint * 0.6, smooth(0.17, 0.11, edge) * (y < DOWN))
    paint = over(paint, braid, smooth(0.125, 0.115, edge) * (y < DOWN))

    # Wear: rain and moss of the stone at the top, dust in the belly, a hem browned by the smoke of the braziers.
    streak = noise(x, y * 0, 0.09, 1, 150 + index) * smooth(1.9, 0.1, y)
    paint = over(paint, paint * np.array([0.74, 0.72, 0.76]), 0.5 * smooth(0.42, 0.72, streak))
    dust = smooth(0.62, 0.86, noise(x, y, 0.7, 0.45, 160 + index)) * belly
    paint = over(paint, paint * 0.8 + np.array([26, 18, 14]), 0.35 * dust)
    if index in (1, 2):
        # Mended, once each.
        cx, cy, turn = (1.35, 2.75, 0.18) if index == 1 else (-1.6, 0.95, -0.22)
        a, b = (x - cx) * math.cos(turn) + (y - cy) * math.sin(turn), (y - cy) * math.cos(turn) - (x - cx) * math.sin(turn)
        box = np.maximum(np.abs(a) - 0.3, np.abs(b) - 0.24)
        shades = [(104, 34, 40), (178, 66, 48), (226, 120, 74)] if index == 1 else [(34, 74, 92), (62, 128, 142), (130, 200, 200)]
        paint = over(paint, paint * 0.55, smooth(0.05, 0.0, np.roll(box, (7, 5), axis=(0, 1))))
        paint = over(paint, tones(shades, tone + 0.06 * np.sign(np.sin(b * 45))), smooth(0.006, -0.006, box))
        run = np.where(np.abs(a) - 0.3 > np.abs(b) - 0.24, b, a)
        paint = over(paint, (40, 24, 34), smooth(0.045, 0.036, np.abs(box)) * (np.sin(run * 52) > 0.45))

    # The valance, in the other color: its scallops (cut by the mesh, see drop() there), a cord along them, a tuft in each.
    low = (0.16 + 0.26 * np.abs(np.sin(4 * math.pi * u)) ** 0.7) * 1.5
    hang = y - DOWN
    skirt = tones(look["trim"], tone - 0.3 * smooth(0.14, 0.0, hang) + 0.05)
    lobe = ((u * 4) % 1 - 0.5) * ACROSS / 4
    mark = star(lobe, hang - 0.33, 0.17, 8 if look["dawn"] else 4, 0.4 if look["dawn"] else 0.28)
    skirt = over(skirt, look["line"], 0.85 * smooth(0.03, 0.018, mark))
    skirt = over(skirt, tones(look["thread"] if index != 1 else CLOTHS[0]["thread"], tone + 0.15), smooth(0.004, -0.004, mark))
    skirt = over(skirt, look["line"], 0.8 * smooth(0.125, 0.11, low - hang))
    fringe = tones(look["field"], tone + 0.25 * np.sin(u * 2 * math.pi * 90))
    skirt = over(skirt, fringe, smooth(0.1, 0.09, low - hang))
    return np.where(valance[..., None], skirt, paint)


for index in range(4):
    place(PANEL_W * (index % 2), PANEL_H * (index // 2), PANEL_W, PANEL_H, cloth(index))


def edges(shades, tone, x, wide, tall, y):
    """A face of a thing with corners: worn bright along its left edge, dark along its right one."""
    paint = tones(shades, tone)
    paint = over(paint, shades[2], 0.8 * smooth(3.4, 1.6, x + 1.6 * noise(x, y, 5, 9, 171)))
    return over(paint, np.array(shades[0]) * 0.75, 0.7 * smooth(wide - 4, wide - 1.5, x))


# Wood: one long face, 1024 by 64 with its margins, the grain along it.
px, py = area(1024, 72)
grain = noise(px, py + 5 * np.sin(px / 60), 70, 2.6, 180) * 0.6 + noise(px, py, 26, 1.4, 181) * 0.4
for kx, ky, size in ((150, 26, 9), (420, 48, 7), (655, 22, 8), (900, 44, 10)):
    far = np.hypot((px - kx) / 1.7, py - ky)
    grain = np.where(far < size * 2, grain * smooth(size * 0.4, size * 2, far) + (0.5 + 0.5 * np.sin(far * 1.9)) * (1 - smooth(size * 0.4, size * 2, far)) * 0.75, grain)
wood = [(52, 30, 34), (112, 70, 48), (170, 118, 74)]
tone = 0.5 + 0.75 * (grain - 0.5) + 0.12 * (noise(px, py, 120, 40, 182) - 0.5)
paint = tones(wood, tone)
paint = over(paint, (214, 160, 104), 0.75 * smooth(9, 5, py + 3 * noise(px, py, 14, 5, 183)))
paint = over(paint, (36, 20, 28), 0.75 * smooth(61, 66, py))
split = np.abs(py - 40 - 5 * np.sin(px / 47) - 3 * np.sin(px / 19))
paint = over(paint, (34, 18, 26), smooth(1.6, 0.6, split) * smooth(0.52, 0.6, noise(px, py * 0, 90, 1, 184)))
place(0, 800, 1024, 72, paint)

# Spikes: a lit face and one in the shade for each metal, 64 by 144, from the tip down to the foot.
METALS = [[(112, 52, 34), (222, 148, 44), (255, 222, 122)], [(78, 84, 138), (166, 180, 220), (246, 250, 255)]]
px, py = area(64, 144)
for m, shades in enumerate(METALS):
    for dark in (0, 1):
        # (Where the collars of the mesh are: see SPIKE in arenaAwnings.ts.)
        tone = 0.68 - 0.36 * dark + 0.3 * (noise(px, py, 16, 26, 190 + m) - 0.5) + 0.12 * smooth(100, 0, py)
        paint = edges(shades, tone, px, 64, 144, py)
        # A groove down the blade, a ring of small cuts on the collars, soot at the foot.
        blade = np.abs(px - 32) - 5 * smooth(2, 40, py) * smooth(66, 48, py)
        paint = over(paint, np.array(shades[0]) * 0.8, 0.85 * smooth(1.5, 0.0, blade) * (py < 66) * (py > 8))
        paint = over(paint, shades[2], 0.8 * smooth(1.6, 0.4, np.abs(blade - 2.2)) * (py < 60) * (py > 14) * (px > 32))
        for at in (82, 112):
            paint = over(paint, np.array(shades[0]) * 0.7, 0.8 * smooth(2.5, 1.0, np.abs(np.abs(py - at) - 7)))
            paint = over(paint, np.array(shades[0]) * 0.8, 0.8 * smooth(2.4, 1.4, np.abs(px % 16 - 8) + np.abs(py - at)))
        paint = over(paint, paint * 0.55, 0.8 * smooth(118, 142, py))
        place(4 + 72 * (2 * m + dark), 876, 64, 144, paint, 4)

# Iron, hammered; and rope, turn upon turn.
px, py = area(96, 144)
tone = 0.5 + 0.3 * (noise(px, py, 9, 9, 200) - 0.5)
iron = edges([(38, 36, 52), (82, 82, 104), (150, 154, 178)], tone, px, 96, 144, py)
for cx in (16, 80):
    for cy in (18, 126):
        far = np.hypot(px - cx, py - cy)
        iron = over(iron, (28, 26, 40), smooth(9, 7, far))
        iron = over(iron, (168, 172, 196), smooth(6, 4, np.hypot(px - cx + 1, py - cy + 1)))
place(300, 876, 96, 144, iron, 4)
turns = (py + 0.16 * px) / 18
strand = np.abs((turns % 1) - 0.42)
tone = 0.85 - 1.5 * strand + 0.18 * np.sin((px * 0.9 - py * 0.5) * 0.9) + 0.2 * (noise(px, py, 8, 4, 201) - 0.5)
rope = over(tones([(84, 50, 44), (188, 144, 90), (240, 208, 146)], tone), (48, 26, 32), smooth(0.4, 0.5, strand))
place(404, 876, 96, 144, rope, 4)

raw = np.clip(np.round(canvas), 0, 255).astype(np.uint8)
target = os.path.join(tempfile.gettempdir(), "arena-awnings.raw")
raw.tofile(target)
print("PAINTED", target, raw.shape)
