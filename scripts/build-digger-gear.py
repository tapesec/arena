# The gear of the Builder and of the Necromancer with her gladiators, modelled over their painted drawings (see
# gear_shapes.py): pickaxe, dynamite, cigar and pillar; grimoire, bone wand, trident and shield.
# Usage: /Applications/Blender.app/Contents/MacOS/Blender -b --python scripts/build-digger-gear.py -- <builder sheet>.png <necromancer sheet>.png <out folder>
# Out: one .glb per object, up the model's +Y, the front along +Z, grip at the origin, in meters, and preview.png.
import math
import os
import sys
import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from gear_shapes import Shape, box, build, circle, preview

BUILDER, RINGER, OUT = sys.argv[sys.argv.index("--") + 1 :]
os.makedirs(OUT, exist_ok=True)


def pickaxe():
    s = Shape()
    # (Its handle is drawn twice too thick for a hand.)
    s.turned(257, [(882, 0), (880, 22), (846, 22), (842, 18), (668, 18), (664, 15), (440, 15), (214, 17)], sides=10)
    s.turned(257, [(212, 32), (184, 32), (180, 26)], sides=12)
    s.turned(257, [(118, 26), (106, 27), (101, 22), (100, 0)], sides=10)
    s.plate([(216, 124), (224, 116), (291, 116), (299, 124), (299, 176), (288, 194), (227, 194), (216, 176)], 42, 8)
    for m in (1, -1):
        x = lambda v: 257 + m * (v - 257)
        blade = [(296, 122), (345, 129), (400, 151), (448, 189), (494, 234), (440, 207), (390, 192), (345, 185), (296, 186)]
        s.plate([(x(a), b) for a, b in blade], 17, 10)
    return s, (257, 720), 1.75 / 782, False


# Ten sticks in a pile, held by two ropes. They lie along the model's x; painted with the sides of the drawing's three front
# sticks, between its straps. The fuse is drawn by the game, which burns it (see fuse.ts).
def dynamite():
    s = Shape()
    r, half = 31, 168
    # Painted from these columns of the drawing, these rows.
    columns, rows = (457, 524, 585), (606, 696)
    sticks = [(row, i) for row in range(4) for i in range(4 - row)]
    for n, (row, i) in enumerate(sticks):
        across, up = (i - (3 - row) / 2) * 2 * r, r + row * r * math.sqrt(3)
        slid, rolled = [0, 9, -7, 5, -9, 4, 8, -5, 6, 0][n], n * 2.1
        u0, (v0, v1) = columns[n % 3], rows

        def lay(v, across=across, up=up, slid=slid, rolled=rolled):
            y, z = v.x * math.cos(rolled) - v.z * math.sin(rolled), v.x * math.sin(rolled) + v.z * math.cos(rolled)
            return Vector((v.y + slid, -(up + y), across + z))

        sides, ends = 12, [(-half, r - 7), (-half, r - 2), (-half + 4, r), (half - 4, r), (half, r - 2), (half, r - 7)]
        verts, uvs = [], []
        for along, radius in ends:
            for k in range(sides):
                w = 2 * math.pi * k / sides
                verts.append((radius * math.cos(w), along, radius * math.sin(w)))
                uvs.append((u0 + 22 * math.cos(w), v0 + (v1 - v0) * (along + half) / (2 * half)))
        faces = [[a * sides + k, a * sides + (k + 1) % sides, (a + 1) * sides + (k + 1) % sides, (a + 1) * sides + k] for a in range(len(ends) - 1) for k in range(sides)]
        s.add(verts, uvs, faces, move=lay)
        # Its ends: a hollow, the powder darker at the bottom (the mouths of the drawing).
        for m in (-1, 1):
            rings = [(r - 7, half, (524, 468)), (r - 9, half - 7, (524, 470)), (0.01, half - 7, (524, 470))]
            verts = [(radius * math.cos(2 * math.pi * k / sides), m * along, radius * math.sin(2 * math.pi * k / sides)) for radius, along, _ in rings for k in range(sides)]
            uvs = [(u + 10 * math.cos(2 * math.pi * k / sides), v) for _, _, (u, v) in rings for k in range(sides)]
            faces = [[a * sides + k, a * sides + (k + 1) % sides, (a + 1) * sides + (k + 1) % sides, (a + 1) * sides + k] for a in range(2) for k in range(sides)]
            s.add(verts, uvs, faces, move=lay)
    # The ropes: round the outline of the pile, two turns side by side, in the color of the drawn fuse.
    corners = [(-3 * r, r), (3 * r, r), (0, r + 3 * r * math.sqrt(3))]
    outline = []
    for (x, y), start in zip(corners, (150, 270, 30)):
        outline += [(x + (r + 5) * math.cos(math.radians(start + d)), y + (r + 5) * math.sin(math.radians(start + d))) for d in range(0, 121, 20)]
    for middle in (-82, 82):
        for beside in (-8.5, 8.5):
            color = [(516 + 3 * math.sin(i * 2.4), 436 + 22 * math.sin(i * 0.9)) for i in range(len(outline))]
            s.tube(outline, 9.5, sides=6, closed=True, color=color, move=lambda v, at=middle + beside: Vector((at + v.z, -v.y, v.x)))
    return s, (0, 0), 0.78 / 223, False


def cigar():
    s = Shape()
    s.turned(593, [(1146, 0), (1150, 28), (1186, 39), (1196, 40)], upright=False, sides=10)
    s.turned(593, [(1196, 40), (1214, 41)], upright=False, sides=10, material="glow")
    s.turned(593, [(1214, 43), (1364, 44), (1365, 47), (1418, 47), (1419, 43), (1462, 40), (1492, 30), (1503, 0)], upright=False, sides=10)
    return s, (1490, 593), 0.24 / 357, False


# Two panels high: the drawing has only one, too squat to stand in the way of a sight.
PANEL = (420, 662)


def pillar():
    s = Shape()
    axis, more = 911, PANEL[1] - PANEL[0]
    rows = [(873, 208), (790, 208), (768, 192), (766, 178), (744, 178), (740, 170), (704, 170), (700, 176), (668, 176), (662, 163)]
    rows = [(y, y, half) for y, half in rows]
    rows += [(424, 424, 163), (660, 424, 163)]
    top = [(420, 163), (416, 170), (388, 170), (384, 161), (346, 161), (344, 168), (328, 168), (312, 189), (232, 189), (210, 180)]
    rows += [(y, y - more, half) for y, half in top]
    for side in range(4):
        around = Matrix.Rotation(math.pi / 2 * side, 4, "Y")
        verts, uvs = [], []
        for drawn, y, half in rows:
            for end in (-1, 1):
                verts.append((end * half, y, half))
                uvs.append((axis + end * (half - 8), min(868, max(216, drawn))))
        faces = [[2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2] for i in range(len(rows) - 1) if not (rows[i][1] == rows[i + 1][1])]
        s.add(verts, uvs, faces, move=lambda v, m=around: Vector((axis, 0, 0)) + m @ v)
    # Its top, and its foot, seen once it has fallen.
    for _, y, half in (rows[-1], rows[0]):
        s.add([(axis - half, y, -half), (axis + half, y, -half), (axis + half, y, half), (axis - half, y, half)], [(760, 222), (1060, 222), (1060, 300), (760, 300)], [[0, 1, 2, 3]])
    return s, (axis, 873), 2 / 416, False


def grimoire():
    s = Shape()
    hinge = 272
    for m in (1, -1):
        # Half open, like a book one reads.
        lean = Matrix.Rotation(math.radians(-18 * m), 4, "Y")
        fold = lambda v, l=lean: Vector((hinge, 0, 0)) + l @ (v - Vector((hinge, 0, 0)))
        x = lambda v: hinge + m * v
        s.plate([(x(a), b) for a, b in box(0, 358, 208, 676)], 7, 4, move=fold)
        cols = [2, 25, 55, 90, 125, 152]
        front = [6, 28, 36, 34, 29, 24]
        verts = [(x(a), y, z) for y in (356, 640) for a, z in zip(cols, front)] + [(x(a), y, 6) for y in (356, 640) for a in cols]
        uvs = [(x(max(6, min(a, 146))), y) for y in (366, 630) for a in cols] * 2
        n = len(cols)
        faces = [[i, i + 1, n + i + 1, n + i] for i in range(n - 1)]
        faces += [[i + o, i + 1 + o, 2 * n + i + 1 + o, 2 * n + i + o] for o in (0, n) for i in range(n - 1)] + [[n - 1, 2 * n - 1, 4 * n - 1, 3 * n - 1]]
        s.add(verts, uvs, faces, move=fold)
        s.tube([(x(207), 372), (x(207), 500), (x(207), 655)], [11, 9, 11], sides=6, z=8, move=fold)
        for a, b, r in [(216, 356, 15), (198, 358, 13), (216, 668, 15), (198, 668, 13), (207, 413, 14), (207, 604, 14)]:
            s.ball(x(a), b, r, rows=5, sides=8, z=8, move=fold)
        s.ball(x(208), 500, 23, rows=6, sides=10, z=16, move=fold)
    s.plate([(258, 660), (284, 660), (284, 746), (272, 726), (258, 736)], 3, 1)
    return s, (272, 516), 0.62 / 440, False


def wand():
    s = Shape()
    s.tube([(603, 262), (607, 300), (606, 350), (607, 405), (609, 455), (611, 510), (615, 590), (616, 680), (614, 760)], [30, 27, 22, 25, 18, 23, 19, 15, 19], sides=8)
    for x, y, r in [(586, 260, 25), (626, 286, 19), (600, 768, 13), (626, 766, 13)]:
        s.ball(x, y, r, rows=6, sides=10)
    return s, (615, 660), 0.75 / 545, False


def trident():
    s = Shape()
    axis = 760
    s.turned(axis, [(932, 0), (928, 13), (893, 15), (890, 11), (778, 11), (776, 15), (728, 15), (726, 11), (560, 11), (557, 15), (507, 15), (504, 11), (322, 11), (318, 16), (272, 16), (268, 11), (240, 13)], sides=8)
    s.tube([(axis, 246), (axis, 180), (axis, 132)], [15, 11, 9], sides=4)
    s.turned(axis, [(68, 0), (130, 19), (138, 6)], sides=4, flat=0.7)
    for m in (1, -1):
        x = lambda v: axis + m * v
        s.tube([(x(0), 236), (x(48), 236), (x(64), 218), (x(62), 148)], [12, 11, 11, 8], sides=4)
        s.turned(x(60), [(102, 0), (146, 15), (153, 5)], sides=4, flat=0.7)
    return s, (axis, 560), 2.15 / 865, False


def shield():
    s = Shape()
    axis, wide, cols = 984, 127, 11
    verts, uvs = [], []
    for back in (0, 1):
        for row in range(3):
            for i in range(cols):
                t = -1 + 2 * i / (cols - 1)
                top, bottom = 257 + 24 * t * t, 823 - 20 * t * t
                y = top + (bottom - top) * row / 2
                verts.append((axis + wide * t, y, 62 * (1 - t * t) - 12 * back))
                uvs.append((axis + (wide - 8) * t, min(bottom - 7, max(top + 7, y))))
    layer = 3 * cols
    quads = [[r * cols + i, r * cols + i + 1, (r + 1) * cols + i + 1, (r + 1) * cols + i] for r in range(2) for i in range(cols - 1)]
    faces = quads + [[layer + q for q in quad][::-1] for quad in quads]
    ring = list(range(cols)) + [2 * cols - 1] + list(range(3 * cols - 1, 2 * cols - 1, -1)) + [cols]
    faces += [[a, b, layer + b, layer + a] for a, b in zip(ring, ring[1:] + ring[:1])]
    s.add(verts, uvs, faces)
    s.turned(axis, [(440, 0), (456, 14), (470, 30), (520, 40), (565, 50), (590, 64), (602, 58)], sides=12, flat=0.55, z=54)
    for y in (355, 703):
        s.ball(axis, y, 19, rows=6, sides=10, z=58)
    return s, (axis, 540), 1.15 / 566, False


bpy.ops.wm.read_factory_settings(use_empty=True)
objects = [
    build("Pioche", BUILDER, pickaxe(), OUT),
    build("Dynamite", BUILDER, dynamite(), OUT),
    build("Cigare", BUILDER, cigar(), OUT),
    build("Pilier", BUILDER, pillar(), OUT),
    build("Grimoire", RINGER, grimoire(), OUT),
    build("Baguette_Os", RINGER, wand(), OUT),
    build("Trident", RINGER, trident(), OUT),
    build("Scutum", RINGER, shield(), OUT),
]
preview(objects, OUT)
