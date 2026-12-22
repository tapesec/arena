# Shared tools to build a character as rigid pieces, each bound to one bone of an existing aligned skeleton (same bone
# names as every character: the animations, the editor and the weapon mounts work unchanged). Nothing stretches when
# the character moves: the arms, legs and head are pieces apart from the torso. See build-windmill-guardian.py (the
# first one, with a painted stone atlas) and build-ember-watchers.py.
#
# Materials (one skinned mesh, several primitives in the glTF):
#   MAT   matte, vertex colors (glTF COLOR_0, multiplied by the game);
#   EMBER glowing embers (emissive orange: the eyes, the coals; the flames are animated apart, in code);
#   LIGHT glowing pale yellow (lamp panes);
#   GLASS transparent glass (alpha blend, both sides).
# Front of the character: -Y. The skeletons are in T-pose (arms along X).
import math
import random

import bmesh
import bpy
from mathutils import Matrix, Vector

MAT, EMBER, LIGHT, GLASS = 0, 1, 2, 3
TAU = math.tau

armature = None
pieces = []  # (bmesh, bone, material)
rng = random.Random(11)


def srgb(hex_color):
    """Colors are kept in sRGB: the corner byte-color layer takes sRGB values (Blender linearizes them for COLOR_0)."""
    return tuple(int(hex_color[i : i + 2], 16) / 255 for i in (1, 3, 5))


def load_skeleton(path):
    global armature
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=path)
    armature = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    for o in list(bpy.data.objects):
        if o is not armature:
            bpy.data.objects.remove(o, do_unlink=True)
    for a in list(bpy.data.actions):
        bpy.data.actions.remove(a)
    return armature


def has(name):
    return name in armature.data.bones


def head(name):
    return armature.matrix_world @ armature.data.bones[name].head_local


def tail(name):
    return armature.matrix_world @ armature.data.bones[name].tail_local


def shift_bones(root, delta):
    """Moves a bone and all its children (e.g. an arm, outwards): their rest pose changes, the animations (rotations)
    still apply."""
    bpy.context.view_layer.objects.active = armature
    armature.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    bones = armature.data.edit_bones
    local = armature.matrix_world.inverted().to_3x3() @ Vector(delta)
    start = bones[root]
    start.use_connect = False
    for bone in [start] + list(start.children_recursive):
        bone.head += local
        bone.tail += local
    bpy.ops.object.mode_set(mode="OBJECT")


def finish(bm, color, bone, shade=0.12, mat=MAT):
    """Colors the piece (darker towards its bottom: a soft painted gradient) and binds it to a bone. color: a color, or
    a function of the face giving one (stripes)."""
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    zs = [v.co.z for v in bm.verts]
    low, high = min(zs), max(zs)
    layer = bm.loops.layers.color.new("Col")
    for face in bm.faces:
        face.material_index = mat
        c = color(face) if callable(color) else color
        for loop in face.loops:
            u = (loop.vert.co.z - low) / (high - low) if high > low else 1
            k = 1 - shade * (1 - u)
            loop[layer] = (c[0] * k, c[1] * k, c[2] * k, 1)
    pieces.append((bm, bone, mat))


def _place(bm, center, rotation):
    if rotation is not None:
        bmesh.ops.rotate(bm, cent=Vector((0, 0, 0)), matrix=rotation, verts=bm.verts)
    bmesh.ops.translate(bm, vec=Vector(center), verts=bm.verts)


def box(center, size, color, bone, bevel=0.015, shade=0.1, rotation=None, mat=MAT):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=1, affect="EDGES", clamp_overlap=True)
    _place(bm, center, rotation)
    finish(bm, color, bone, shade, mat)


def ball(center, radii, color, bone, segments=10, rings=6, shade=0.1, rotation=None, mat=MAT):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segments, v_segments=rings, radius=1)
    bmesh.ops.scale(bm, vec=Vector(radii), verts=bm.verts)
    _place(bm, center, rotation)
    finish(bm, color, bone, shade, mat)


def toward(direction, up="Y"):
    """Rotation taking +Z onto a direction."""
    return Vector(direction).to_track_quat("Z", up).to_matrix()


def limb(a, b, r_a, r_b, color, bone, segments=10, shade=0.08, mat=MAT):
    """A tapered cylinder from point a to point b (arms, legs, bars)."""
    a, b = Vector(a), Vector(b)
    d = b - a
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segments, radius1=r_a, radius2=r_b, depth=d.length)
    _place(bm, (a + b) / 2, toward(d, "X" if abs(d.normalized().y) > 0.9 else "Y"))
    finish(bm, color, bone, shade, mat)


def beam(a, b, width, depth, color, bone, bevel=0.006, shade=0.05, mat=MAT):
    """A square bar from point a to point b."""
    a, b = Vector(a), Vector(b)
    d = b - a
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=Vector((width, depth, d.length)), verts=bm.verts)
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=1, affect="EDGES", clamp_overlap=True)
    _place(bm, (a + b) / 2, toward(d, "X" if abs(d.normalized().y) > 0.9 else "Y"))
    finish(bm, color, bone, shade, mat)


def lathe(profile, color, bone, segments=24, center=(0, 0, 0), start=0.0, span=TAU, shade=0.12, mat=MAT, colors=None):
    """Turns a profile [(radius, z)…] around the vertical axis through center (angle 0 at the front, -Y). A radius of 0
    closes the shape at that end. colors: one color per profile segment (stripes), else color."""
    full = span >= TAU - 1e-6
    steps = segments if full else max(2, round(segments * span / TAU))
    count = steps if full else steps + 1
    cx, cy, cz = center
    bm = bmesh.new()
    rings = []
    for r, z in profile:
        ring = []
        for i in range(count):
            a = start + span * i / steps
            ring.append(bm.verts.new((cx + r * math.sin(a), cy - r * math.cos(a), cz + z)))
        rings.append(ring)
    segment_of = {}
    for k in range(len(rings) - 1):
        for i in range(steps):
            j = (i + 1) % count
            quad = [rings[k][i], rings[k][j], rings[k + 1][j], rings[k + 1][i]]
            unique = list(dict.fromkeys(quad))
            if len(unique) < 3:
                continue
            try:
                face = bm.faces.new(unique)
            except ValueError:
                continue
            segment_of[face] = k
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    pick = (lambda f: colors[segment_of.get(f, 0)]) if colors else color
    finish(bm, pick, bone, shade, mat)


def ring(center, radius, thickness, height, color, bone, segments=24, shade=0.0, mat=MAT, start=0.0, span=TAU):
    """A flat band (a hoop): its section is a rectangle thickness × height."""
    inner, outer = radius - thickness / 2, radius + thickness / 2
    lathe([(inner, -height / 2), (outer, -height / 2), (outer, height / 2), (inner, height / 2), (inner, -height / 2)], color, bone, segments, center, start, span, shade, mat)


def hand(side, s, palm, finger, palm_size=(0.15, 0.2, 0.16), finger_width=0.055, finger_height=0.075, finger_length=0.11, bevel=0.022):
    """A chunky palm on hand_<side>, one segment per finger on its first bone (they curl with the grips), the thumb."""
    h = head(f"hand_{side}")
    box((h.x + s * palm_size[0] / 2, h.y, h.z), palm_size, palm, f"hand_{side}", bevel, 0.08)
    for name in ("index", "middle", "ring", "pinky"):
        bone = f"{name}_01_{side}"
        if not has(bone):
            continue
        base = head(bone)
        tip = f"{name}_03_{side}"
        end = tail(tip) if has(tip) else tail(bone)
        d = end - base
        length = min(d.length, finger_length) + 0.02
        center = base + d.normalized() * (length / 2 - 0.01)
        box((center.x, center.y, center.z - 0.008), (length, finger_width, finger_height), finger, bone, bevel * 0.8, 0.05)
    thumb = f"thumb_01_{side}"
    if has(thumb):
        base = head(thumb)
        end = tail(f"thumb_03_{side}") if has(f"thumb_03_{side}") else tail(thumb)
        d = end - base
        length = min(d.length, finger_length) + 0.02
        box(base + d.normalized() * (length / 2), (length, finger_width * 1.15, finger_width * 1.15), finger, thumb, bevel * 0.8, 0.05, d.to_track_quat("X", "Z").to_matrix())


def embers(center, radius, height, count, bone, colors, size=(0.05, 0.09), seed=3):
    """A heap of glowing coals: chunky rotated blocks, higher in the middle."""
    local = random.Random(seed)
    cx, cy, cz = center
    for _ in range(count):
        a = local.uniform(0, TAU)
        r = radius * math.sqrt(local.uniform(0, 1))
        z = cz + height * (1 - (r / radius) ** 2) * local.uniform(0.6, 1.0)
        s = local.uniform(*size)
        rot = Matrix.Rotation(local.uniform(0, TAU), 3, "Z") @ Matrix.Rotation(local.uniform(-0.6, 0.6), 3, "X")
        box((cx + r * math.sin(a), cy - r * math.cos(a), z), (s, s * local.uniform(0.7, 1.1), s * local.uniform(0.6, 0.9)), local.choice(colors), bone, s * 0.18, 0.25, rot, EMBER)


def _material(name, kind):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    # Every piece is seen from both sides (open shells: hoods, capes of plates, glass).
    m.use_backface_culling = False
    p = m.node_tree.nodes.get("Principled BSDF")
    p.inputs["Roughness"].default_value = 0.85
    if kind in (EMBER, LIGHT):
        p.inputs["Emission Color"].default_value = (1.0, 0.42, 0.1, 1) if kind == EMBER else (1.0, 0.78, 0.4, 1)
        p.inputs["Emission Strength"].default_value = 1.0
    if kind == GLASS:
        p.inputs["Roughness"].default_value = 0.05
        p.inputs["Alpha"].default_value = 0.22
        if hasattr(m, "surface_render_method"):
            m.surface_render_method = "BLENDED"
        if hasattr(m, "blend_method"):
            m.blend_method = "BLEND"
    return m


def build(name, out, preview=None, ortho=3.0, eye_z=1.0):
    """Merges the pieces into one skinned mesh, exports the glTF (skeleton and mesh) and renders previews."""
    mesh = bpy.data.meshes.new(name)
    merged = bmesh.new()
    groups, index = [], {}
    deform = merged.verts.layers.deform.verify()
    color_layer = merged.loops.layers.color.new("Col")
    for bm, bone, mat in pieces:
        if bone not in index:
            index[bone] = len(groups)
            groups.append(bone)
        src = bm.loops.layers.color[0]
        vmap = {}
        for v in bm.verts:
            nv = merged.verts.new(v.co)
            nv[deform][index[bone]] = 1.0
            vmap[v] = nv
        for f in bm.faces:
            try:
                nf = merged.faces.new([vmap[v] for v in f.verts])
            except ValueError:
                continue
            nf.material_index = mat
            for nl, l in zip(nf.loops, f.loops):
                nl[color_layer] = l[src]
        bm.free()
    used = sorted({mat for _, _, mat in pieces})
    remap = {mat: i for i, mat in enumerate(used)}
    for f in merged.faces:
        f.material_index = remap[f.material_index]
    merged.to_mesh(mesh)
    merged.free()
    mesh.color_attributes.active_color = mesh.color_attributes["Col"]
    mesh.color_attributes.render_color_index = mesh.color_attributes.find("Col")
    names = {MAT: "Mat", EMBER: "Braise", LIGHT: "Lueur", GLASS: "Verre"}
    for mat in used:
        mesh.materials.append(_material(names[mat], mat))
    body = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(body)
    for bone in groups:
        body.vertex_groups.new(name=bone)
    body.parent = armature
    modifier = body.modifiers.new("Armature", "ARMATURE")
    modifier.object = armature
    print("PIECES", len(pieces), "TRIS", sum(len(p.vertices) - 2 for p in mesh.polygons), "BONES", len(groups))

    bpy.ops.object.select_all(action="DESELECT")
    body.select_set(True)
    armature.select_set(True)
    bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", use_selection=True, export_skins=True, export_animations=False, export_vertex_color="ACTIVE", export_all_vertex_colors=False)
    if preview:
        render_previews(mesh, preview, ortho, eye_z)


def render_previews(mesh, preview, ortho, eye_z):
    # The exported materials leave the vertex colors to COLOR_0 (the game multiplies them); the preview multiplies them
    # here, after the export.
    for m in mesh.materials:
        nodes = m.node_tree.nodes
        p = nodes.get("Principled BSDF")
        vertex = nodes.new("ShaderNodeVertexColor")
        vertex.layer_name = "Col"
        m.node_tree.links.new(vertex.outputs["Color"], p.inputs["Base Color"])
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x, scene.render.resolution_y = 900, 900
    scene.view_settings.view_transform = "Standard"
    world = bpy.data.worlds.new("w")
    world.color = (0.8, 0.8, 0.8)
    scene.world = world
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 3.5
    sun.rotation_euler = (math.radians(50), math.radians(10), math.radians(-30))
    scene.collection.objects.link(sun)
    camera = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    camera.data.type = "ORTHO"
    camera.data.ortho_scale = ortho
    scene.collection.objects.link(camera)
    scene.camera = camera
    for view, location, rotation in (
        ("face", (0, -6, eye_z), (math.radians(90), 0, 0)),
        ("trois-quarts", (4.2, -4.2, eye_z + 2.1), (math.radians(65), 0, math.radians(45))),
        ("dessus", (0, -2.5, eye_z + 5), (math.radians(22), 0, 0)),
    ):
        camera.location = location
        camera.rotation_euler = rotation
        scene.render.filepath = preview.replace(".png", f"-{view}.png")
        bpy.ops.render.render(write_still=True)
