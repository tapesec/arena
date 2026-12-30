# Objects modelled over a painted drawing, without Tripo: every shape is traced in the pixels of the drawing, and the drawing
# itself is projected on it (front and back), so that they keep its painted look. Used by build-marksman-gear.py and
# build-digger-gear.py; run inside Blender. Materials: "paint"; "glow" (lit by itself); "mirror" (glass).
import math
import os
import bpy
from mathutils import Matrix, Vector

EDGE = 7  # how far inside the outline (px) the sides take their color: never the black line nor the grey behind
TEXTURE = 1024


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

    def ball(self, x, y, radius, rows=10, sides=18, **more):
        self.turned(x, [(y - radius * math.cos(math.pi * i / rows), radius * math.sin(math.pi * i / rows)) for i in range(rows + 1)], sides=sides, **more)


def circle(x, y, r, n=16):
    return [(x + r * math.cos(2 * math.pi * i / n), y + r * math.sin(2 * math.pi * i / n)) for i in range(n)]


def box(x0, y0, x1, y1):
    return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]


# The drawing, cut round the object; what is behind it takes the color of its nearest edge, so that no grey bleeds in.
# holes: points of the drawing where the grey shows through the object.
def texture(name, sheet, shape, holes=()):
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
    for x, y in holes:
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


# made: the shape, the point of the drawing where it is held, meters per pixel, and whether what points right goes up.
def build(name, sheet, made, out, holes=()):
    shape, grip, scale, lying = made
    image, uv = texture(name, sheet, shape, holes)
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
    path = os.path.join(out, f"{name}.glb")
    bpy.ops.export_scene.gltf(filepath=path, use_selection=True, export_format="GLB", export_image_format="WEBP", export_image_quality=88)
    # Free for the next object: its materials keep their plain names.
    for m in {m for o in [ob, *ob.children] for m in o.data.materials}:
        m.name = f"{name} {m.name}"
    size = [round(d, 3) for d in (ob.dimensions.x, ob.dimensions.z, ob.dimensions.y)]
    print(f"GEAR {name}: {sum(len(o.data.polygons) for o in [ob, *ob.children])} triangles, {size} m, {os.path.getsize(path) // 1024} KB")
    return ob


# The preview: a column per object; from the front, from the side, turned, and from above as the game sees it.
def preview(objects, out):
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
    camera.data.type, camera.data.ortho_scale = "ORTHO", max(len(objects) + 0.1, 7.1)
    camera.location, camera.rotation_euler = ((len(objects) - 1) / 2, -10, -1.5), (math.radians(90), 0, 0)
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
    scene.render.filepath = os.path.join(out, "preview.png")
    bpy.ops.render.render(write_still=True)
