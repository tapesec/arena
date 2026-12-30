# The gear of the two Marksmen, modelled over their painted drawings: the Mirage's mirror sail, sling and vial, the
# Nightrunner's blunderbuss, pistol crossbow and grappling hook. Every shape is traced in the pixels of the drawing, and
# the drawing itself is projected on it (front and back), so that the objects keep its painted look.
# Usage: /Applications/Blender.app/Contents/MacOS/Blender -b --python scripts/build-marksman-gear.py -- <mirage sheet>.png <nightrunner sheet>.png <out folder>
# Out: one .glb per object, held the way the game holds weapons (up the model's +Y, the front along +Z, grip at the
# origin, in meters), and preview.png: each object from the front, the side and the game's camera.
# Materials: "paint"; "glow" (amber, jade: lit by itself); "mirror" (the glass of the sail).
import math
import os
import sys
import bpy
from mathutils import Matrix, Vector

MIRAGE, RUNNER, OUT = sys.argv[sys.argv.index("--") + 1 :]
os.makedirs(OUT, exist_ok=True)
EDGE = 7  # how far inside the outline (px) the sides take their color: never the black line nor the grey behind
TEXTURE = 1024
# Where the grey shows through the objects, in the drawings.
HOLES = {
    "Fronde_Verre": [(975, 450)],
    "Fiole_Ambre": [(1395, 420)],
    "Tromblon_Lune": [(440, 285), (510, 285)],
    "Arbalete_Lune": [(330, 620), (610, 620)],
    "Grappin_Lune": [(1083, 893)],
}


# Shapes are lists of vertices ((x, y, z) in px of the drawing, y down, z towards the viewer; (u, v) in px), and faces.
class Shape:
    def __init__(self):
        self.verts, self.uvs, self.faces, self.materials = [], [], [], []
        # What moves on its own (the sling): the faces from this one on, about this place of the drawing.
        self.swing_from, self.pivot = None, None

    def swing(self, x, y):
        self.swing_from, self.pivot = len(self.faces), (x, y, 0)

    def add(self, verts, uvs, faces, material="paint", move=None):
        start = len(self.verts)
        self.verts += [move(Vector(v)) if move else Vector(v) for v in verts]
        self.uvs += uvs
        self.faces += [[start + i for i in f] for f in faces]
        self.materials += [material] * len(faces)

    # A flat piece cut along an outline, its edges bevelled; half: half its thickness.
    def plate(self, outline, half, bevel=5, z=0, **more):
        area = sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(outline, outline[1:] + outline[:1]))
        pts = outline if area > 0 else outline[::-1]
        n = len(pts)

        def inset(by):
            out = []
            for i, p in enumerate(pts):
                a, b = Vector(pts[i - 1]), Vector(pts[(i + 1) % n])
                p = Vector(p)
                d1, d2 = (p - a).normalized(), (b - p).normalized()
                m = Vector((-d1.y, d1.x)) + Vector((-d2.y, d2.x))
                m = m.normalized() if m.length > 1e-3 else Vector((-d1.y, d1.x))
                out.append(p + m * by)
            return out

        rim, face, color = [Vector(p) for p in pts], inset(bevel), inset(max(EDGE, bevel))
        rings = [(face, half), (rim, half - bevel), (rim, bevel - half), (face, -half)]
        verts = [(p.x, p.y, z + h) for ring, h in rings for p in ring]
        uvs = [(c.x, c.y) for _ in rings for c in color]
        faces = [[r * n + i, r * n + (i + 1) % n, (r + 1) * n + (i + 1) % n, (r + 1) * n + i] for r in range(3) for i in range(n)]
        faces += [list(range(n))[::-1], list(range(3 * n, 4 * n))]
        self.add(verts, uvs, faces, **more)

    # Along a path, round (or oval: flat, or square: sides=4), of a radius given at each point.
    def tube(self, path, radii, sides=8, flat=1.0, z=0, closed=False, color=None, **more):
        n = len(path)
        radii = radii if isinstance(radii, list) else [radii] * n
        verts, uvs = [], []
        for i, p in enumerate(path):
            a = Vector(path[i - 1] if i or closed else path[0])
            b = Vector(path[(i + 1) % n] if i < n - 1 or closed else path[-1])
            t = (b - a).normalized()
            side = Vector((-t.y, t.x))
            for k in range(sides):
                w = 2 * math.pi * (k + (0.5 if sides == 4 else 0)) / sides
                r = radii[i] * (math.sqrt(2) if sides == 4 else 1)
                at = Vector(p) + side * r * math.cos(w)
                verts.append((at.x, at.y, z + r * flat * math.sin(w)))
                q = Vector(color[i]) + side * 2 * math.cos(w) if color else Vector(p) + side * r * math.cos(w) * 0.72
                uvs.append((q.x, q.y))
        spans = n if closed else n - 1
        faces = [[i * sides + k, i * sides + (k + 1) % sides, ((i + 1) % n) * sides + (k + 1) % sides, ((i + 1) % n) * sides + k] for i in range(spans) for k in range(sides)]
        if not closed:
            faces += [list(range(sides))[::-1], [(n - 1) * sides + k for k in range(sides)]]
        self.add(verts, uvs, faces, **more)

    # Turned round an axis of the drawing (upright: x = at; lying: y = at). profile: (place along the axis, radius[,
    # (u, v) of its own]). place(along, radius, w): moves a point further (a rim cut lower in front).
    def turned(self, at, profile, upright=True, sides=16, flat=1.0, z=0, place=None, bow=None, **more):
        verts, uvs = [], []
        for along, radius, *own in profile:
            for k in range(sides):
                w = 2 * math.pi * k / sides
                s = place(along, radius, w) if place else along
                off = radius * math.cos(w)
                verts.append((at + off, s, z + radius * flat * math.sin(w)) if upright else (s, at + off, z + radius * flat * math.sin(w)))
                u = s + (bow(along) * abs(math.sin(w)) if bow else 0)
                uvs.append(own[0] if own else (at + off * 0.88, u) if upright else (u, at + off * 0.9))
        faces = [[i * sides + k, i * sides + (k + 1) % sides, (i + 1) * sides + (k + 1) % sides, (i + 1) * sides + k] for i in range(len(profile) - 1) for k in range(sides)]
        for i in (0, len(profile) - 1):
            if profile[i][1] > 0.5:
                faces.append([i * sides + k for k in range(sides)])
        self.add(verts, uvs, faces, **more)

    def ball(self, x, y, radius, **more):
        rows = 10
        self.turned(x, [(y - radius * math.cos(math.pi * i / rows), radius * math.sin(math.pi * i / rows)) for i in range(rows + 1)], sides=18, **more)


def circle(x, y, r, n=16):
    return [(x + r * math.cos(2 * math.pi * i / n), y + r * math.sin(2 * math.pi * i / n)) for i in range(n)]


def box(x0, y0, x1, y1):
    return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]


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


# The drawing, cut round the object; what is behind it takes the color of its nearest edge, so that no grey bleeds in.
def texture(name, sheet, shape):
    import numpy as np
    image = bpy.data.images.load(os.path.abspath(sheet), check_existing=True)
    width, height = image.size
    px = np.array(image.pixels[:], dtype=np.float32).reshape(height, width, 4)[::-1]
    us, vs = [u for u, _ in shape.uvs], [v for _, v in shape.uvs]
    x0, x1 = max(0, int(min(us)) - 8), min(width, int(max(us)) + 9)
    y0, y1 = max(0, int(min(vs)) - 8), min(height, int(max(vs)) + 9)
    crop = px[y0:y1, x0:x1].copy()
    grey = (np.ptp(crop[..., :3], axis=2) < 0.03) & (np.abs(crop[..., 0] - px[3, 3, 0]) < 0.05)
    # Only the background: what touches the border of the cut or a hole of the object, not the grey of the metal.
    behind = np.zeros_like(grey)
    behind[0], behind[-1], behind[:, 0], behind[:, -1] = grey[0], grey[-1], grey[:, 0], grey[:, -1]
    for x, y in HOLES.get(name, []):
        behind[y - y0, x - x0] = True
    while True:
        grown = behind.copy()
        grown[1:] |= behind[:-1]; grown[:-1] |= behind[1:]; grown[:, 1:] |= behind[:, :-1]; grown[:, :-1] |= behind[:, 1:]
        grown &= grey
        if (grown == behind).all():
            break
        behind = grown
    # And the soft edge and the black line with it.
    for _ in range(4):
        for axis, step in ((0, 1), (0, -1), (1, 1), (1, -1)):
            behind = behind | np.roll(behind, step, axis)
    known = ~behind
    for _ in range(48):
        for axis, step in ((0, 1), (0, -1), (1, 1), (1, -1)):
            take = np.roll(known, step, axis) & ~known
            crop[take] = np.roll(crop, step, axis)[take]
            known |= take
    crop[..., 3] = 1
    h, w = crop.shape[:2]
    out = bpy.data.images.new(name, w, h)
    out.pixels = crop[::-1].ravel()
    scale = min(1, TEXTURE / max(w, h))
    out.scale(max(1, round(w * scale)), max(1, round(h * scale)))
    out.pack()
    return out, lambda u, v: ((u - x0) / w, 1 - (v - y0) / h)


def material(name, image):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nodes, links = m.node_tree.nodes, m.node_tree.links
    shader = nodes["Principled BSDF"]
    shader.inputs["Metallic"].default_value = 0
    shader.inputs["Roughness"].default_value = 0.25 if name.startswith("mirror") else 0.9
    tex = nodes.new("ShaderNodeTexImage")
    tex.image = image
    links.new(tex.outputs["Color"], shader.inputs["Base Color"])
    links.new(tex.outputs["Color"], shader.inputs["Emission Color"])
    shader.inputs["Emission Strength"].default_value = 0.9 if name.startswith("glow") else 0.25 if name.startswith("mirror") else 0.12
    return m


def build(name, sheet, made):
    shape, grip, scale, lying = made
    image, uv = texture(name, sheet, shape)
    mesh = bpy.data.meshes.new(name)

    # To the game's axes, then to Blender's (z up), which the export turns back. Lying: what points right goes up.
    def place(v):
        x, up = (v.y - grip[1], v.x - grip[0]) if lying else (v.x - grip[0], grip[1] - v.y)
        return (x * scale, -v.z * scale, up * scale)

    mesh.from_pydata([place(v) for v in shape.verts], [], shape.faces)
    names = sorted(set(shape.materials))
    for n in names:
        mesh.materials.append(material(f"{n}", image))
    layer = mesh.uv_layers.new()
    for polygon, kind in zip(mesh.polygons, shape.materials):
        polygon.material_index = names.index(kind)
        for loop in polygon.loop_indices:
            layer.data[loop].uv = uv(*shape.uvs[mesh.loops[loop].vertex_index])
    ob = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(ob)
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    if shape.pivot:
        bpy.context.view_layer.objects.active = ob
        for part in (mesh.vertices, mesh.edges, mesh.polygons):
            part.foreach_set("select", [False] * len(part))
        for polygon in mesh.polygons:
            polygon.select = polygon.index >= shape.swing_from
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.separate(type="SELECTED")
        bpy.ops.object.mode_set(mode="OBJECT")
        moving = next(o for o in bpy.context.selected_objects if o != ob)
        moving.name = "swing"
        at = Vector(place(Vector(shape.pivot)))
        moving.data.transform(Matrix.Translation(-at))
        moving.parent, moving.location = ob, at
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.remove_doubles(threshold=1e-5)
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.mesh.quads_convert_to_tris()
    bpy.ops.object.mode_set(mode="OBJECT")
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(42))
    path = os.path.join(OUT, f"{name}.glb")
    bpy.ops.export_scene.gltf(filepath=path, use_selection=True, export_format="GLB", export_image_format="WEBP", export_image_quality=88)
    # Free for the next object: its materials keep their plain names.
    for m in {m for o in [ob, *ob.children] for m in o.data.materials}:
        m.name = f"{name} {m.name}"
    size = [round(d, 3) for d in (ob.dimensions.x, ob.dimensions.z, ob.dimensions.y)]
    print(f"GEAR {name}: {sum(len(o.data.polygons) for o in [ob, *ob.children])} triangles, {size} m, {os.path.getsize(path) // 1024} KB")
    return ob


bpy.ops.wm.read_factory_settings(use_empty=True)
objects = [
    build("Voile_Miroir", MIRAGE, sail()),
    build("Voile_Dos", MIRAGE, sail(0.62)),
    build("Fronde_Verre", MIRAGE, sling()),
    build("Fiole_Ambre", MIRAGE, vial()),
    build("Tromblon_Lune", RUNNER, blunderbuss()),
    build("Arbalete_Lune", RUNNER, crossbow()),
    build("Grappin_Lune", RUNNER, hook()),
]

# The preview: a column per object; from the front, from the side, turned, and from above as the game sees it.
views = [Matrix(), Matrix.Rotation(math.radians(90), 4, "Z"), Matrix.Rotation(math.radians(-40), 4, "Z"), Matrix.Rotation(math.radians(46), 4, "X") @ Matrix.Rotation(math.radians(-30), 4, "Z")]
for i, ob in enumerate(objects):
    corners = [Vector(c) + part.location for part in [ob, *ob.children] for c in part.bound_box]
    low, high = (Vector([pick(c[k] for c in corners) for k in range(3)]) for pick in (min, max))
    centre, fit = (low + high) / 2, Matrix.Scale(0.9 / max(high - low), 4)
    for j, view in enumerate(views):
        copy = bpy.data.objects.new(f"{ob.name}-{j}", ob.data)
        bpy.context.collection.objects.link(copy)
        copy.matrix_world = Matrix.Translation((i, 0, -j)) @ view @ fit @ Matrix.Translation(-centre)
        for child in ob.children:
            part = bpy.data.objects.new(f"{child.name}-{j}", child.data)
            bpy.context.collection.objects.link(part)
            # Seen hanging, as at rest, in the last row.
            part.matrix_world = copy.matrix_world @ Matrix.Translation(child.location) @ (Matrix.Rotation(math.radians(150), 4, "Y") if j == 3 else Matrix())
    for part in [ob, *ob.children]:
        part.hide_render = True
scene = bpy.context.scene
camera = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
camera.data.type, camera.data.ortho_scale = "ORTHO", 7.1
camera.location, camera.rotation_euler = (3, -10, -1.5), (math.radians(90), 0, 0)
scene.collection.objects.link(camera)
scene.camera = camera
sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
sun.data.energy, sun.rotation_euler = 2.6, (math.radians(45), 0, math.radians(-30))
scene.collection.objects.link(sun)
scene.world = bpy.data.worlds.new("world")
scene.world.use_nodes = True
background = scene.world.node_tree.nodes.get("Background") or scene.world.node_tree.nodes.new("ShaderNodeBackground")
background.inputs[0].default_value = (0.55, 0.5, 0.42, 1)
scene.view_settings.view_transform = "Standard"
scene.render.resolution_x, scene.render.resolution_y = 2130, 1230
scene.render.filepath = os.path.join(OUT, "preview.png")
bpy.ops.render.render(write_still=True)
