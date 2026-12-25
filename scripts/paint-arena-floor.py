# The floor of the 3v3 arena, one painting for the whole of it (2026-12-25; before, a wavy sand texture repeated all over):
# worn paving showing through the sand along the walls and in front of the gates, the emblem of the two camps in the
# middle, soft patches of sand and the marks of past fights. Quiet in the middle, richer at the edges: the spells
# must be read on top of it. No light in it (see scripts/bake-arena-light.py): only colors, and the thin edges of the slabs.
# Usage (numpy only, Blender's python has it):
#   /Applications/Blender.app/Contents/MacOS/Blender -b --python scripts/paint-arena-floor.py
#   npx tsx scripts/pack-arena-light.mts
import math
import os
import tempfile
import numpy as np

# The same area as the light (m), painted half as large again as it is packed (1792 by 2508, 45 pixels a metre), so that
# its edges come out smooth. x, z: those of the map, Dawn on the side of +z.
HALF_X, HALF_Z = 20.0, 28.0
WIDTH, HEIGHT = 2688, 3762
STRETCH, WALL = 3.75, 18.0
x, z = np.meshgrid((np.arange(WIDTH) + 0.5) / WIDTH * 2 * HALF_X - HALF_X, (np.arange(HEIGHT) + 0.5) / HEIGHT * 2 * HALF_Z - HALF_Z)
x, z = x.astype(np.float32), z.astype(np.float32)


def smooth(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    return a + (b - a) * (t[..., None] if np.ndim(a) == 3 or np.ndim(b) == 1 else t)


def noise(px, pz, cell, seed):
    """Value noise, 0 to 1, features of about cell metres."""
    grid = np.random.default_rng(seed).random((257, 257), dtype=np.float32)
    u, v = px / cell + 91.3, pz / cell + 57.7
    i, j = np.floor(u).astype(int), np.floor(v).astype(int)
    a, b = u - i, v - j
    a, b = a * a * (3 - 2 * a), b * b * (3 - 2 * b)
    g = lambda m, n: grid[(j + n) % 257, (i + m) % 257]
    return (g(0, 0) * (1 - a) + g(1, 0) * a) * (1 - b) + (g(0, 1) * (1 - a) + g(1, 1) * a) * b


def cloud(cell, seed, octaves=4):
    out, weight = 0, 0
    for k in range(octaves):
        out, weight = out + noise(x, z, cell / 2**k, seed + k) / 2**k, weight + 1 / 2**k
    return out / weight


def pick(ids, seed):
    """A number of its own, 0 to 1, for each slab."""
    v = np.sin(ids * 12.9898 + seed * 78.233) * 43758.5453
    return v - np.floor(v)


# Edges are never ruler straight: the paving is worked out on slightly shaken coordinates.
shake_x, shake_z = (cloud(0.9, 11, 3) - 0.5) * 0.16, (cloud(0.9, 21, 3) - 0.5) * 0.16
wx, wz = x + shake_x, z + shake_z
far = np.hypot(wx, np.maximum(np.abs(wz) - STRETCH, 0))
true_far = np.hypot(x, np.maximum(np.abs(z) - STRETCH, 0))
# Along the wall (m), at its foot: straight sides, then half circles.
bend = np.arctan2(np.maximum(np.abs(wz) - STRETCH, 0), np.abs(wx)) * WALL + np.minimum(np.abs(wz), STRETCH)
along = bend * np.sign(wz) + np.where(wx > 0, 200.0, 0.0)
radius, angle = np.hypot(wx, wz), np.arctan2(wz, wx)

# What the painting is built from: for every point the slab it is on (0: none), how far its nearest edge is (m), and
# where it stands in the slab, from its side away from the sun (-1) to its side facing it (1).
slab = np.zeros_like(x)
edge = np.full_like(x, 9.0)
lean = np.zeros_like(x)
# How much of the paving the sand leaves bare there: 0 all buried, 1 all bare.
bare = np.zeros_like(x)


def lay(where, ids, distance, facing, shown):
    m = where & (distance > 0)
    slab[m], edge[m], lean[m], bare[m] = ids[m] + 1, distance[m], facing[m], np.broadcast_to(shown, x.shape)[m]


def bricks(u, v, long, wide, base, seed):
    """Slabs in rows: u along them, v across. Gives the slab, the distance to its edge, and the place across it."""
    row = np.floor(v / wide)
    shifted = u + pick(row + base, seed) * long
    column = np.floor(shifted / long)
    ids = base + row * 977 + column
    # Every joint a little aside: slabs of uneven lengths.
    fu = (shifted / long - column) * long
    left, right = pick(ids - 0.5, seed) * long * 0.22, pick(ids + 0.5, seed) * long * 0.22
    fv = v - row * wide
    return ids, np.minimum(np.minimum(fu - left, long + right - fu), np.minimum(fv, wide - fv)) - 0.035, fv / wide * 2 - 1


# The pens, paved whole.
ids, d, f = bricks(x + shake_x, z + shake_z, 1.5, 1.15, 90000, 3)
lay((np.abs(z) > 20.6) & (np.abs(x) < 5.2), ids, d, f, 0.95)
# The walk along the walls: a wide row of great slabs at their foot, a second one half lost in the sand.
for inner, outer, long, base, shown in [(16.15, 18.4, 2.5, 10000, 0.74), (14.35, 16.15, 2.0, 20000, 0.5)]:
    ids, d, f = bricks(along, far - inner, long, outer - inner, base, 5)
    lay((far > inner) & (far < outer) & (np.abs(z) < 21.2), ids, d, f * -np.sign(z), shown)
# The way in from each gate, sinking into the sand towards the middle; shorter ones at the side gates.
ids, d, f = bricks(wx + 2.7, wz, 1.8, 1.3, 40000, 7)
way = np.abs(wx) < 2.7
lay(way & (np.abs(wz) > 7.4) & (far < 14.35), ids, d, f, 0.34 + 0.36 * smooth(8, 15, np.abs(wz)))
ids, d, f = bricks(wz + 2.6, wx, 1.75, 1.3, 60000, 8)
lay((np.abs(wz) < 2.6) & (np.abs(wx) > 9) & (far < 14.35), ids, d, f, 0.26 + 0.3 * smooth(9, 14, np.abs(wx)))

# The emblem: two rings of slabs and a paved disc cut in sectors, cleaner than the rest.
figure = np.zeros_like(x)
for inner, outer, count, base in [(5.25, 6.75, 26, 70000), (4.72, 5.17, 18, 72000), (2.7, 4.64, 13, 74000), (0.0, 2.62, 6, 76000)]:
    turn = (angle / (2 * math.pi) + 0.5) * count
    k = np.floor(turn)
    side = np.minimum(turn - k, 1 - (turn - k)) * 2 * math.pi / count * radius
    lay((radius > inner) & (radius < outer), base + k, np.minimum(side, np.minimum(radius - inner, outer - radius)) - 0.03, np.sin(angle) * ((radius - inner) / (outer - inner) * 2 - 1), 0.66)
true_radius, true_angle = np.hypot(x, z), np.arctan2(z, x)
# Dawn: a sun on the line between the two halves, its rays long and short.
spokes = 11
turn = true_angle / math.pi * spokes
k = np.floor(turn)
half = np.abs(turn - k - 0.5) * math.pi / spokes * true_radius
reach = np.where(k % 2 == 0, 4.5, 3.75)
figure = np.where((z > 0) & (true_radius > 2.0) & (true_radius < reach), smooth(0.03, -0.03, half - 0.34 * (reach - true_radius) / (reach - 2.0)), figure)
figure = np.where((z > 0.05) & (true_radius < 1.72), smooth(1.72, 1.68, true_radius), figure)
# Dusk: the phases of the moon around a great crescent.
for i, phase in enumerate([0.25, 0.6, 1, 0.6, 0.25]):
    a = -((i + 0.75) / 5.5) * math.pi
    size, cx, cz = 0.4 + 0.24 * phase, math.cos(a) * 3.66, math.sin(a) * 3.66
    disc = smooth(0.025, -0.025, np.hypot(x - cx, z - cz) - size)
    if phase < 1:
        lit = 1 if i < 2 else -1
        rim = np.sqrt(np.maximum(size**2 - (z - cz) ** 2, 0)) * (1 - 2 * phase)
        disc = disc * smooth(-0.025, 0.025, (x - cx) * lit - rim)
    figure = np.maximum(figure, disc)
crescent = smooth(0.025, -0.025, np.hypot(x, z) - 1.72) * smooth(-0.025, 0.025, np.hypot(x - 0.55, z + 0.5) - 1.42) * (z < -0.05)
figure = np.maximum(figure, crescent)

# The two camps, their sands mingled along an uneven line.
dusk = smooth(-1.3, 1.3, -z + (cloud(2.4, 31) - 0.5) * 5)

# Sand: a base and broad brush strokes of a lighter and a darker tone, with soft but readable edges.
sand_dawn, sand_dusk = np.array([206, 182, 148.0]), np.array([113, 131, 150.0])
base = mix(sand_dawn, sand_dusk, dusk)
broad, middle, fine = cloud(6.5, 41), cloud(2.2, 51), cloud(0.35, 61, 2)
tone = 1 + 0.075 * smooth(0.53, 0.575, broad * 0.75 + middle * 0.25) - 0.085 * smooth(0.47, 0.42, broad * 0.6 + middle * 0.4)
tone += (fine - 0.5) * 0.05
# Ripples of the wind, only by patches and away from the middle.
swell = np.sin((z * 0.35 + x + (cloud(3.0, 71) - 0.5) * 5) * 2 * math.pi / 0.85)
tone += 0.03 * swell * smooth(0.54, 0.64, cloud(5.0, 81)) * smooth(7, 10, radius)
sand = base * tone[..., None]

# Marks of past fights: scuffs, cuts of blades, burnt patches; faint, few in the middle.
rng = np.random.default_rng(17)
marks = np.zeros_like(x)


def window(cx, cz, r):
    c, w = int((cx + HALF_X) / (2 * HALF_X) * WIDTH), int(r * WIDTH / (2 * HALF_X))
    l, h = int((cz + HALF_Z) / (2 * HALF_Z) * HEIGHT), int(r * HEIGHT / (2 * HALF_Z))
    return slice(max(0, l - h), max(0, l + h)), slice(max(0, c - w), max(0, c + w))


for _ in range(46):
    r, a = 15.5 * math.sqrt(rng.random()), rng.random() * 2 * math.pi
    cx, cz = r * math.cos(a), r * math.sin(a) * 1.2
    w = window(cx, cz, 1.6)
    turned, length, curl = rng.random() * math.pi, 0.35 + rng.random() * 0.6, (rng.random() - 0.5) * 0.3
    u = (x[w] - cx) * math.cos(turned) + (z[w] - cz) * math.sin(turned)
    v = (z[w] - cz) * math.cos(turned) - (x[w] - cx) * math.sin(turned) + curl * u * u
    thick = 0.075 * np.sqrt(np.maximum(1 - (u / length) ** 2, 0))
    marks[w] = np.maximum(marks[w], smooth(0.02, -0.02, np.abs(v) - thick) * (np.abs(u) < length) * 0.55)
sand *= (1 - 0.17 * marks)[..., None]
burnt = np.zeros_like(x)
for cx, cz, r in [(-8.5, 9.5, 1.5), (9.8, -6.0, 1.7), (7.2, 12.4, 1.1), (-10.6, -9.8, 1.3), (-11.5, 2.2, 1.0), (4.2, -14.2, 1.2)]:
    burnt = np.maximum(burnt, smooth(1.0, 0.25, np.hypot(x - cx, z - cz) / r + (middle - 0.5) * 1.5))

# Footsteps: those who came in by each gate, and left the paving for the sand.
for side in (1, -1):
    for x0, z0, x1, z1 in [(3.0, 15.8, 9.5, 5.2), (-3.1, 14.6, -7.0, 3.6), (3.2, 12.0, 6.3, 7.4)]:
        length = math.hypot(x1 - x0, z1 - z0)
        count_steps = int(length / 0.62)
        for i in range(count_steps):
            t = i / count_steps
            sway = math.sin(t * 5 + x0) * 0.5
            heading = math.atan2(z1 - z0, x1 - x0) + math.cos(t * 5 + x0) * 0.2
            left = 0.17 if i % 2 else -0.17
            cx = x0 + (x1 - x0) * t - math.sin(heading) * (left + sway)
            cz = z0 + (z1 - z0) * t + math.cos(heading) * (left + sway)
            w = window(cx, cz * side, 0.5)
            u = (x[w] - cx) * math.cos(heading) + (z[w] * side - cz) * math.sin(heading)
            v = (z[w] * side - cz) * math.cos(heading) - (x[w] - cx) * math.sin(heading)
            print_ = np.minimum(np.hypot((u - 0.06) / 0.17, v / 0.085), np.hypot((u + 0.17) / 0.085, v / 0.07))
            fresh = 0.9 - 0.6 * t
            sand[w] *= (1 - 0.24 * fresh * smooth(1.05, 0.7, print_) + 0.09 * fresh * smooth(1.55, 1.2, print_) * smooth(1.0, 1.2, print_))[..., None]

# Stone: a shade for each slab, stains, cracks across some, a pale edge towards the sun and a dark one away from it.
own, own2 = pick(slab, 1), pick(slab, 2)
stone_dawn, stone_dusk = np.array([178, 160, 138.0]), np.array([82, 106, 142.0])
stone = mix(stone_dawn, stone_dusk, dusk) * (0.86 + 0.26 * own + 0.1 * (cloud(0.8, 91) - 0.5))[..., None]
stone = stone * mix(np.array([1.0, 1.0, 1.0]), np.array([1.05, 0.97, 0.9]), own2)
near = smooth(0.13, 0.03, edge)
stone *= (1 + near * np.where(lean * 1 > 0, 0.17, -0.2))[..., None]
crack = np.abs(cloud(3.4, 101, 5) - 0.5)
stone *= (1 - 0.42 * smooth(0.007, 0.002, crack) * (own2 > 0.5))[..., None]
gold, silver = np.array([255, 196, 84.0]), np.array([168, 212, 255.0])
inlay = mix(gold, silver, (z < 0).astype(np.float32)) * (0.86 + 0.24 * cloud(0.5, 111, 2))[..., None]
stone = mix(stone, inlay, figure * 0.8)
joint = mix(np.array([112, 92, 72.0]), np.array([54, 56, 78.0]), dusk)
paving = mix(joint, stone, smooth(-0.005, 0.03, np.where(slab > 0, edge, -1)))

# The sand over it all: it lies in the joints and by drifts, and leaves a thin dark line where it ends on a slab.
drift = cloud(3.2, 121, 5) * 0.8 + own * 0.2
level = (bare - 0.5) * 0.75 + 0.5 - drift
shown = smooth(-0.012, 0.022, level) * (slab > 0)
rim = smooth(0.075, 0.012, level) * smooth(-0.012, 0.01, level) * (slab > 0)
paving *= (1 - 0.24 * rim)[..., None]
dusty = smooth(0.2, 0.02, level) * 0.35
paving = mix(paving, sand, dusty)
floor = mix(sand, paving, shown)
floor *= (1 - 0.13 * burnt)[..., None]

# Pebbles, gathered at the edges.
for _ in range(480):
    a, r = rng.random() * 2 * math.pi, 17.7 - abs(rng.normal()) * 3.4
    if r < 7.5:
        continue
    cx, cz = r * math.cos(a), r * math.sin(a)
    cz += math.copysign(STRETCH, cz)
    size = 0.035 + rng.random() ** 2 * 0.1
    w = window(cx, cz, size * 2.5)
    d = np.hypot((x[w] - cx) * (0.8 + rng.random() * 0.5), z[w] - cz)
    body, shade = smooth(size, size * 0.75, d), smooth(size * 1.5, size * 0.8, np.hypot(x[w] - cx, z[w] - cz + size * 0.6))
    floor[w] *= (1 - 0.28 * shade * (1 - body))[..., None]
    grey = mix(np.array([196, 178, 156.0]), np.array([98, 118, 146.0]), dusk[w]) * (0.8 + 0.35 * rng.random())
    floor[w] = mix(floor[w], grey, body)

raw = np.clip(np.round(floor), 0, 255).astype(np.uint8)
target = os.path.join(tempfile.gettempdir(), "arena-floor.raw")
raw.tofile(target)
print("PAINTED", target, WIDTH, HEIGHT)
