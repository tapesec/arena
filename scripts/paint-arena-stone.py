# The stone of the 3v3 arena, painted by hand (2026-12-25; before, blocks filled with one shade each, the same four over and
# over): the dressed blocks of its walls and stands, and the smooth slabs of its stairs. They take the place of the
# pictures of the kit, on the same layout (see game/arenaStone.ts): 4 blocks by 8 courses to a turn, here two turns side by
# side that share the blocks across their ends, so that any of the two can follow any other. Sober on purpose:
# the drapes, the pillars and above all the fights are what must be seen.
# Usage (numpy only, Blender's python has it):
#   /Applications/Blender.app/Contents/MacOS/Blender -b --python scripts/paint-arena-stone.py
#   npx tsx scripts/pack-arena-light.mts
import math
import os
import sys
import tempfile
import numpy as np

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from arena_brushes import blur, carved, over, smooth, tones  # noqa: E402

TURN = 1024  # one turn, painted; packed at three quarters of it
COURSES, BLOCK = 8, TURN // 4
COURSE = TURN // COURSES
TAU = 2 * math.pi
Y, X = np.mgrid[0:TURN, 0:TURN] + 0.5


def grain(cells_x, cells_y, seed, size=TURN):
    """Value noise that closes on itself."""
    grid = np.random.default_rng(seed).random((cells_y, cells_x))
    y, x = np.mgrid[0:size, 0:size]
    u, v = x * cells_x / size, y * cells_y / size
    i, j = u.astype(int), v.astype(int)
    a, b = u - i, v - j
    a, b = a * a * (3 - 2 * a), b * b * (3 - 2 * b)
    g = lambda m, n: grid[(j + n) % cells_y, (i + m) % cells_x]
    return (g(0, 0) * (1 - a) + g(1, 0) * a) * (1 - b) + (g(0, 1) * (1 - a) + g(1, 1) * a) * b


STONE = [(116, 94, 112), (198, 182, 158), (232, 219, 194)]


def blocks(variant):
    """One turn of the wall. The blocks across its ends, and the beds, do not depend on the variant."""
    shared, own = np.random.default_rng(31), np.random.default_rng(70 + variant)
    beds = []
    for _ in range(COURSES):
        waves = [(shared.uniform(0.3, 1) * 4.5, shared.integers(1, 5), shared.uniform(0, TAU)) for _ in range(3)]
        beds.append(sum(a * np.sin(TAU * f * X[0] / TURN + p) for a, f, p in waves) / 1.6)
    chips = 0.65 * grain(30, 34, 5) + 0.35 * grain(90, 90, 4) - 0.5
    rough = grain(20, 26, 6 + 10 * variant)
    inside = np.full((TURN, TURN), -9.0)
    shade, warm, tilt = np.zeros((TURN, TURN)), np.zeros((TURN, TURN)), np.zeros((TURN, TURN))
    ends = np.zeros((TURN, TURN), bool)
    crack = np.zeros((TURN, TURN))
    for course in range(COURSES):
        left, right = -shared.uniform(0.25, 0.75) * BLOCK, shared.uniform(0.25, 0.75) * BLOCK
        room = TURN + left - right
        cuts = [right, right + room * own.uniform(0.27, 0.4), right + room * own.uniform(0.6, 0.73), TURN + left]
        leans = [shared.uniform(-7, 7), own.uniform(-7, 7), own.uniform(-7, 7), shared.uniform(-7, 7)]
        spans = [(left, right, leans[3], leans[0], shared), *[(cuts[i], cuts[i + 1], leans[i], leans[i + 1], own) for i in range(3)]]
        top = course * COURSE + beds[course]
        bottom = (course + 1) * COURSE + beds[(course + 1) % COURSES]
        for index, (a, b, lean_a, lean_b, rng) in enumerate(spans):
            worn, tone, heat = rng.uniform(10, 34), rng.normal(0, 0.075), rng.uniform(-1, 1)
            slope = rng.uniform(-0.05, 0.05, 2)
            split = rng.random() < 0.1
            at, aim, bend = rng.uniform(0.25, 0.75), rng.uniform(-0.5, 0.5), rng.uniform(0, TAU)
            for turn_x in (-TURN, 0, TURN):
                for turn_y in (-TURN, 0, TURN):
                    x, y = X + turn_x, Y + turn_y
                    k = (y - top) / (bottom - top) - 0.5
                    dx = np.minimum(x - (a + lean_a * k), b + lean_b * k - x)
                    dy = np.minimum(y - top, bottom - y)
                    if dx.max() <= 0 or dy.max() <= 0:
                        continue
                    corner = worn - np.hypot(np.maximum(worn - dx, 0), np.maximum(worn - dy, 0))
                    far = np.where((dx < worn) & (dy < worn), corner, np.minimum(dx, dy))
                    mine = (dx > 0) & (dy > 0)
                    inside = np.where(mine, far, inside)
                    shade, warm = np.where(mine, tone, shade), np.where(mine, heat, warm)
                    tilt = np.where(mine, slope[0] * (x - (a + b) / 2) / BLOCK + slope[1] * k * 2, tilt)
                    ends |= mine & (index == 0)
                    if split:
                        line = x - (a + (b - a) * at) - aim * COURSE * k - 9 * np.sin(k * 9 + bend) - 4 * np.sin(k * 23)
                        crack = np.where(mine & (k < 0.5 * at), np.maximum(crack, smooth(3.2, 0.8, np.abs(line))), crack)
    # Worn edges, uneven; a joint sunk between the blocks; the face dressed by broad strokes.
    edge = inside + 11 * chips
    face = smooth(4, 17, edge)
    dents = smooth(0.8, 0.95, grain(46, 60, 14 + variant)) * smooth(50, 18, edge)
    # The joints are drawn softly, and nearly lost here and there: as strong all around every block, they made a grid of
    # the wall (2026-12-25). The blocks are close in color for the same reason.
    lost = smooth(0.42, 0.62, 0.6 * grain(5, 5, 77 + 3 * variant) + 0.4 * grain(11, 13, 78 + 3 * variant))
    joint = 0.62 * (1 - 0.75 * lost)
    shade, warm = shade * 0.45, warm * 0.4
    face = 1 - (1 - face) * joint
    height = 5.5 * face + 2.2 * blur(blur(rough, 9, True), 9, True) - 2.5 * dents - 4 * crack
    tone = carved(height, 0.56, 0.62, 9, True) + shade + tilt * 1.6
    strokes = 0.6 * grain(18, 110, 7 + variant) + 0.4 * grain(40, 200, 8 + variant) - 0.5
    tone = tone + 0.16 * strokes + 0.12 * (grain(7, 9, 9 + variant) - 0.5)
    paint = tones(STONE, tone)
    paint = over(paint, (158, 138, 132), 0.6 * smooth(9, 2, edge) * (1 - 0.6 * lost))
    paint = paint * (1 + np.stack([0.045 * warm, 0.0 * warm, -0.05 * warm], axis=-1))
    paint = over(paint, (104, 82, 98), 0.62 * joint * smooth(5.5, 1, edge))
    paint = over(paint, (92, 72, 92), 0.6 * crack * face)
    # A light on the upper edge of each block, as a brush would run along it.
    # (Moss, here and there in the joints.)
    moss = smooth(0.66, 0.8, grain(9, 9, 12 + 5 * variant)) * smooth(20, 4, edge) * smooth(0.35, 0.6, grain(60, 60, 13))
    paint = over(paint, tones([(66, 74, 62), (120, 130, 84), (168, 172, 110)], tone + 0.1), 0.65 * moss)
    return paint, ends


first, ends = blocks(0)
second, _ = blocks(1)
second[ends] = first[ends]
wall = np.concatenate([first, second], axis=1)

# The slabs of the stairs: dressed smooth by broad strokes, scuffed, stained; no blocks.
size = 512
g = lambda x, y, seed: grain(x, y, seed, size)
height = 9 * blur(g(6, 6, 40), 9, True) + 3 * blur(g(24, 24, 41), 6, True) - 3 * smooth(0.84, 0.96, g(40, 40, 42))
tone = carved(height, 0.6, 0.55, 7, True) + 0.22 * (g(9, 50, 43) - 0.5) + 0.2 * (g(4, 4, 44) - 0.5)
slab = tones(STONE, tone)
slab = over(slab, (150, 124, 112), 0.4 * smooth(0.6, 0.85, g(5, 5, 45)))
slab = over(slab, (238, 208, 160), 0.25 * smooth(0.6, 0.85, g(7, 7, 46)))

for name, picture in (("arena-stone", wall), ("arena-slab", slab)):
    raw = np.clip(np.round(picture), 0, 255).astype(np.uint8)
    target = os.path.join(tempfile.gettempdir(), f"{name}.raw")
    raw.tofile(target)
    print("PAINTED", target, raw.shape)
