# The gear of the two Marksmen, modelled over their painted drawings: the Mirage's mirror sail, sling and vial, the
# Nightrunner's blunderbuss, pistol crossbow and grappling hook. Every shape is traced in the pixels of the drawing, and
# the drawing itself is projected on it (front and back), so that the objects keep its painted look.
# Usage: /Applications/Blender.app/Contents/MacOS/Blender -b --python scripts/build-marksman-gear.py -- <mirage sheet>.png <nightrunner sheet>.png <out folder>
# Out: one .glb per object, held the way the game holds weapons (up the model's +Y, the front along +Z, grip at the
# origin, in meters), and preview.png: each object from the front, the side and the game's camera.
# The shapes themselves: gear_shapes.py.
import math
import os
import sys
import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from gear_shapes import Shape, box, build, circle, preview

MIRAGE, RUNNER, OUT = sys.argv[sys.argv.index("--") + 1 :]
os.makedirs(OUT, exist_ok=True)
# Where the grey shows through the objects, in the drawings.
HOLES = {
    "Fronde_Verre": [(975, 450)],
    "Fiole_Ambre": [(1395, 420)],
    "Tromblon_Lune": [(440, 285), (510, 285)],
    "Arbalete_Lune": [(330, 620), (610, 620)],
    "Grappin_Lune": [(1083, 893)],
}


# opening: 1, as drawn (planted in the ground); less, half folded (the pair she carries on her back).
def sail(opening=1.0):
    s = Shape()
    hub = Vector((420, 725))

    # It bends towards the viewer as it opens, like a shell.
    def bend(v):
        far = math.hypot(v.x - hub.x, v.y - hub.y)
        angle = math.atan2(v.x - hub.x, hub.y - v.y) * opening
        return Vector((hub.x + far * math.sin(angle), hub.y - far * math.cos(angle), v.z + 0.00022 * far * far))

    tips = [(38, 642), (74, 418), (233, 256), (426, 190), (599, 256), (766, 414), (798, 642)]
    edges = [
        [(56, 625), (70, 560), (80, 500), (86, 455)],
        [(105, 414), (160, 376), (205, 328), (232, 290)],
        [(262, 274), (320, 258), (370, 235), (408, 210)],
        [(446, 210), (470, 234), (515, 257), (572, 274)],
        [(606, 290), (630, 326), (675, 376), (722, 411)],
        [(746, 458), (752, 500), (762, 560), (776, 625)],
    ]
    rows = [0.1, 0.35, 0.6, 0.8, 0.93, 1]
    for panel in edges:
        # Each pane is folded along its middle: the light does not catch its two halves alike.
        folds = [0, 13, 13, 0]
        verts, uvs = [], []
        for side in (6, -6):
            for r in rows:
                for (x, y), fold in zip(panel, folds):
                    p = hub + (Vector((x, y)) - hub) * r
                    verts.append((p.x, p.y, side + fold * r))
                    c = hub + (Vector((x, y)) - hub) * min(r, 0.985)
                    uvs.append((c.x, c.y))
        n, layer = len(panel), len(rows) * len(panel)
        faces, border = [], []
        for i in range(len(rows) - 1):
            for k in range(n - 1):
                quad = [i * n + k, i * n + k + 1, (i + 1) * n + k + 1, (i + 1) * n + k]
                (border if i == len(rows) - 2 else faces).extend([quad, [layer + q for q in quad][::-1]])
        last = (len(rows) - 1) * n
        border += [[last + k, last + k + 1, layer + last + k + 1, layer + last + k] for k in range(n - 1)]
        s.add(verts, uvs, faces, "mirror", bend)
        s.add(verts, uvs, border, "paint", bend)
    for i, tip in enumerate(tips):
        a, b = hub, Vector(tip)
        middle = [Vector((225, 684)), Vector((612, 684))][i > 0] if i in (0, 6) else None
        if middle:
            path = [a + (middle - a) * 0.12, a + (middle - a) * 0.55, middle, middle.lerp(b, 0.5), b]
        else:
            path = [a.lerp(b, t) for t in (0.06, 0.3, 0.55, 0.8, 1)]
        s.tube([tuple(p) for p in path], [13, 14, 16, 17, 19], sides=4, flat=0.95, move=bend)
    s.plate([(420 + 46 * math.cos(w), 722 + 46 * math.sin(w)) for w in [math.radians(d) for d in range(140, 401, 20)]] + [(438, 790), (402, 790)], 30, 6)
    s.plate(circle(420, 723, 30), 37, 5)
    s.plate(circle(420, 723, 12, 10), 43, 4)
    return s, (420, 790), 0.95 / 780, False


def sling():
    s = Shape()
    s.turned(975, [(590, 28), (596, 33), (664, 33), (668, 39), (697, 39), (701, 35), (760, 39), (810, 47), (816, 52), (843, 52), (851, 45)], sides=12)
    # The cords and the cup are a part of their own, "swing", hung from the top of the handle: the game whirls it.
    s.swing(975, 594)
    # Its cords are longer than drawn (the designer, 2026-12-30), the cup carried that much further.
    longer = Vector((0, -330, 0))
    stretch = lambda v: v + longer * min(1, max(0, (600 - v.y) / 315))
    s.tube([(959, 600), (950, 530), (932, 400), (915, 285)], 13, sides=6, move=stretch)
    s.tube([(991, 600), (1000, 530), (1020, 400), (1036, 285)], 13, sides=6, move=stretch)

    # The cup is cut low in front and behind, high on its two sides, where the cords hold it.
    def cut(along, radius, w):
        top = 236 - 72 * abs(math.cos(w)) ** 1.5
        return top + (along - 164) * (314 - top) / 150
    s.turned(976, [(314, 8), (308, 38), (285, 68), (240, 86), (195, 93), (164, 92), (166, 80), (215, 76, (960, 265)), (262, 60, (960, 265)), (290, 5, (960, 265))], place=cut, move=lambda v: v + longer)
    s.ball(977, 194, 72, material="glow", move=lambda v: v + longer)
    return s, (975, 740), 0.6 / 715, False


def vial():
    s = Shape()
    s.ball(1339, 700, 122, material="glow")
    s.turned(1341, [(600, 50), (566, 50), (562, 64), (529, 64), (525, 50), (522, 50), (478, 59), (468, 54), (466, 0)], sides=12)
    s.tube([(1348, 474), (1362, 425), (1384, 385), (1410, 378), (1422, 398), (1406, 436), (1372, 474)], 9, sides=6, flat=2)
    return s, (1360, 466), 0.17 / 455, False


LONGER = 260


def blunderbuss():
    s = Shape()
    dark = (850, 235)
    bow = lambda x: 38 if x >= 1226 else 0
    s.turned(
        195,
        [(586, 60), (590, 71), (633, 71), (637, 62), (704, 62), (707, 72), (712, 74), (768, 74), (776, 71), (780, 66), (880, 73), (980, 88), (1060, 108), (1130, 134), (1190, 162), (1224, 178)]
        + [(1226, 190), (1248, 192), (1254, 186), (1250, 170, (1262, 120)), (1200, 142, dark), (1100, 96, dark), (980, 60, dark), (960, 0, dark)],
        upright=False, sides=20, bow=bow,
    )
    # Longer than drawn, for his other hand: the plain barrel between its two bands, over a wooden fore-end.
    s.verts = [Vector((v.x + LONGER, v.y, v.z)) if v.x >= 704 else v for v in s.verts]
    s.tube([(640, 232), (700, 234), (860, 234), (950, 228), (962, 222)], [40, 45, 45, 38, 20], sides=10, flat=1.25, color=[(300, 262), (320, 240), (350, 215), (385, 195), (410, 185)])
    wood = [(598, 132), (437, 132), (418, 153), (350, 170), (287, 206), (240, 255), (222, 290), (320, 345), (345, 310), (372, 280), (410, 258), (455, 252), (598, 256)]
    s.plate(wood, 40, 14)
    s.plate([(224, 258), (192, 298), (216, 343), (260, 376), (302, 379), (326, 352), (268, 318)], 50, 9)
    s.plate([(447, 154), (583, 154), (583, 205), (545, 233), (449, 233)], 48, 5)
    s.plate(circle(555, 185, 17, 10), 56, 4)
    s.plate(circle(466, 202, 11, 8), 54, 3)
    s.tube([(466, 72), (490, 66), (510, 76), (520, 105), (524, 132), (546, 160)], [3, 11, 15, 17, 18, 20], sides=6, flat=1.1)
    s.plate(box(538, 107, 612, 123), 24, 4)
    s.tube([(420, 256), (424, 290), (452, 314), (487, 320), (520, 312), (538, 290), (543, 254)], 9, sides=6, flat=1.5)
    s.tube([(462, 250), (464, 278), (476, 300)], [9, 8, 4], sides=6)
    return s, (290, 275), 0.95 / 1100, True


def crossbow():
    s = Shape()
    # The drawing shows it from above: its grip goes down, like a pistol's.
    pivot = Vector((470, 770, -8))
    turn = Matrix.Rotation(math.radians(62), 4, "X")
    down = lambda v: pivot + turn @ (v - pivot) if v.y > pivot.y else v
    s.plate([(415, 492), (440, 462), (500, 462), (525, 492), (525, 650), (530, 738), (512, 770), (428, 770), (410, 738), (415, 650)], 28, 8)
    s.tube([(470, 745), (470, 775), (470, 820), (470, 893)], [38, 42, 43, 54], sides=10, flat=0.8, move=down)
    s.turned(470, [(888, 58), (902, 61), (955, 56), (978, 44)], sides=10, flat=0.85, move=down)
    s.plate(box(428, 652, 452, 754), 37, 5)
    s.plate(box(488, 652, 512, 754), 37, 5)
    s.plate(box(448, 738, 494, 792), 42, 7)
    s.tube([(470, 735), (470, 640), (470, 560), (470, 455)], 10, sides=6, z=36)
    s.turned(470, [(395, 0), (438, 25), (456, 9), (462, 0)], sides=4, z=36, material="glow")
    for m in (1, -1):
        x = lambda v: 470 + m * (v - 470)
        limb = [(515, 698), (585, 694), (647, 663), (697, 612), (714, 565), (701, 528), (666, 504)]
        s.tube([(x(a), b) for a, b in limb], [30, 29, 26, 21, 16, 11, 2], sides=6, flat=0.62)
        s.plate([(x(a), b) for a, b in box(507, 502, 532, 555)], 33, 5)
        s.plate([(x(a), b) for a, b in [(700, 596), (729, 598), (722, 630), (692, 622)]], 19, 4)
        # Drawn back to the latch, as a loaded crossbow is (the drawing has it the wrong way round).
        s.tube([(x(704), 610), (x(480), 733)], 6, sides=6, z=26, color=[(x(660), 584), (x(560), 535)])
    return s, (470, 800), 0.55 / 590, False


def hook():
    s = Shape()
    axis = 1085
    s.turned(axis, [(422, 0), (478, 41), (498, 45), (508, 27), (640, 29), (702, 24)], sides=4, flat=0.75)
    s.turned(axis, [(690, 25), (760, 25), (763, 36), (781, 36), (784, 31), (812, 31), (816, 37), (845, 35), (866, 24)], sides=10)
    claw = [(1090, 655), (1145, 672), (1200, 690), (1246, 652), (1262, 603), (1240, 548), (1190, 502)]
    for i in range(3):
        around = Matrix.Rotation(math.radians(120 * i), 4, "Y")
        about = Vector((axis, 0, 0))
        s.tube(claw, [22, 25, 30, 32, 27, 17, 2], sides=6, flat=0.8, move=lambda v, m=around: about + m @ (v - about))
    s.tube([(1083 + 63 * math.cos(math.pi * i / 8), 893 + 63 * math.sin(math.pi * i / 8)) for i in range(16)], 11, sides=6, closed=True)
    return s, (1085, 740), 0.32 / 545, False


bpy.ops.wm.read_factory_settings(use_empty=True)
objects = [
    build("Voile_Miroir", MIRAGE, sail(), OUT, HOLES.get("Voile_Miroir", [])),
    build("Voile_Dos", MIRAGE, sail(0.62), OUT, HOLES.get("Voile_Dos", [])),
    build("Fronde_Verre", MIRAGE, sling(), OUT, HOLES.get("Fronde_Verre", [])),
    build("Fiole_Ambre", MIRAGE, vial(), OUT, HOLES.get("Fiole_Ambre", [])),
    build("Tromblon_Lune", RUNNER, blunderbuss(), OUT, HOLES.get("Tromblon_Lune", [])),
    build("Arbalete_Lune", RUNNER, crossbow(), OUT, HOLES.get("Arbalete_Lune", [])),
    build("Grappin_Lune", RUNNER, hook(), OUT, HOLES.get("Grappin_Lune", [])),
]

preview(objects, OUT)
