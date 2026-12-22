# Builds the Dawn Guardian (a walking windmill tower) as rigid pieces, each bound to one bone, so that nothing
# stretches when the character moves (decided on 2026-12-22: the Tripo model, one continuous skinned mesh, bent its
# tower with its arms and hips). The skeleton is the one of the aligned Tripo model (same bone names as every
# character: the animations, the editor and the weapon mounts work unchanged).
#
# Usage: Blender -b --python scripts/build-windmill-guardian.py -- <aligned model.glb> <out.glb> [preview.png]
#
# The shapes follow ~/devProject/tripo-out/gardien-aube/image.jpg: a conical stone tower with a crenellated crown, a
# face in a niche, two arched windows and a base ring of blocks; big stone arms (shoulder boulder, dark ring at the
# elbow, forearm, chunky hand); short dark legs in stone boots. Colors are vertex colors (pale bluish stone, as the
# game's tinted model), one material.
import math
import random
import sys

import bmesh
import numpy as np
import bpy
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1 :]
if len(argv) < 2:
    raise SystemExit("usage: Blender -b --python build-windmill-guardian.py -- <aligned.glb> <out.glb> [preview.png]")
SOURCE, OUT = argv[0], argv[1]
PREVIEW = argv[2] if len(argv) > 2 else None

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SOURCE)
armature = next(o for o in bpy.data.objects if o.type == "ARMATURE")
for o in list(bpy.data.objects):
    if o is not armature:
        bpy.data.objects.remove(o, do_unlink=True)
for a in list(bpy.data.actions):
    bpy.data.actions.remove(a)

WORLD = armature.matrix_world


def head(name):
    return WORLD @ armature.data.bones[name].head_local


def tail(name):
    return WORLD @ armature.data.bones[name].tail_local


# Colors, kept in sRGB: the corner byte-color layer takes sRGB values (Blender linearizes them for COLOR_0).
def srgb(hex_color):
    return tuple(int(hex_color[i : i + 2], 16) / 255 for i in (1, 3, 5))


STONE = srgb("#93a7bf")
STONE_DARK = srgb("#6a7b93")
STONE_TRIM = srgb("#8498b1")
JOINT = srgb("#5d5244")
LEG = srgb("#4b505c")
GOLD = srgb("#e2bb55")
HOLE = srgb("#2b303c")
EYE = srgb("#15171c")
STONE_COLORS = (STONE, STONE_DARK, STONE_TRIM)

# Pieces: (bmesh, bone); merged at the end into one skinned mesh.
pieces = []


# The texture atlas (multiplies the vertex colors): the painted stone courses of the tower wall in its top half, those
# of the crown below, worn stone without courses for the other stone pieces (arms, legs, merlons, base ring), and
# plain white at the bottom for the rest (gold, wood, holes, eyes).
ATLAS = 1024
WALL_BAND = (0.5, 1.0)
CROWN_BAND = (0.25, 0.5)
ROUGH_BAND = (0.08, 0.25)
WHITE_UV = (0.5, 0.03)
# Wear of the stone pieces' shapes: how far their corners are pushed at random (meters, at most).
WEAR = 0.008
wear_rng = random.Random(7)


def rough_uvs(bm, uv_layer, band):
    """Box projection into the worn stone band: each face takes the two axes across its normal, at about the same
    texel size everywhere, at a random place of the band."""
    height = band[1] - band[0]
    margin = 0.006
    per_meter = height / 0.9
    for face in bm.faces:
        n = face.normal
        axis = max(range(3), key=lambda i: abs(n[i]))
        a_axis, b_axis = [i for i in range(3) if i != axis]
        bs = [loop.vert.co[b_axis] for loop in face.loops]
        extent = (max(bs) - min(bs)) * per_meter
        start = band[0] + margin + wear_rng.random() * max(0.0, height - 2 * margin - extent)
        shift = wear_rng.random()
        for loop in face.loops:
            co = loop.vert.co
            loop[uv_layer].uv = (shift + co[a_axis] * per_meter, start + (co[b_axis] - min(bs)) * per_meter)


def wrap_uvs(bm, uv_layer, band):
    """Cylindrical UVs around the Z axis on the sides (the front, -Y, in the middle of the texture), the band's height
    over the piece's; the caps take the white of the atlas."""
    zs = [v.co.z for v in bm.verts]
    low, high = min(zs), max(zs)
    margin = 0.004
    for face in bm.faces:
        if abs(face.normal.z) > 0.8:
            for loop in face.loops:
                loop[uv_layer].uv = WHITE_UV
            continue
        coords = []
        for loop in face.loops:
            co = loop.vert.co
            u = math.atan2(co.x, -co.y) / math.tau + 0.5
            v = band[0] + margin + (band[1] - band[0] - 2 * margin) * (co.z - low) / (high - low)
            coords.append([u, v])
        # The seam (behind the tower): keep a face's u continuous.
        if max(c[0] for c in coords) - min(c[0] for c in coords) > 0.5:
            for c in coords:
                if c[0] < 0.5:
                    c[0] += 1
        for loop, c in zip(face.loops, coords):
            loop[uv_layer].uv = c


def finish(bm, color, bone, shade=0.12, bevel=0.0, band=None, worn=True):
    """Colors the piece (darker towards its bottom: soft painted gradient), bevels it, binds it to a bone; a band of
    the atlas wraps the stone texture around it, else it takes the atlas's white."""
    if bevel > 0:
        edges = [e for e in bm.edges]
        bmesh.ops.bevel(bm, geom=edges, offset=bevel, segments=1, affect="EDGES", clamp_overlap=True)
    stone = color in STONE_COLORS
    # The rings and the wall meet flush: pushing their corners would open slits between them.
    if stone and worn:
        # Worn: every corner pushed a little at random (less on small pieces), so that no edge is quite straight.
        extent = [max(v.co[i] for v in bm.verts) - min(v.co[i] for v in bm.verts) for i in range(3)]
        amount = min(WEAR, 0.05 * min(extent))
        for v in bm.verts:
            v.co += Vector((wear_rng.uniform(-1, 1), wear_rng.uniform(-1, 1), wear_rng.uniform(-1, 1))) * amount
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for face in bm.faces:
        face.normal_update()
    zs = [v.co.z for v in bm.verts]
    low, high = min(zs), max(zs)
    layer = bm.loops.layers.color.new("Col") if not bm.loops.layers.color else bm.loops.layers.color[0]
    for face in bm.faces:
        for loop in face.loops:
            u = (loop.vert.co.z - low) / (high - low) if high > low else 1
            k = 1 - shade * (1 - u)
            loop[layer] = (color[0] * k, color[1] * k, color[2] * k, 1)
    uv_layer = bm.loops.layers.uv.new("UV")
    if band:
        wrap_uvs(bm, uv_layer, band)
    elif stone:
        rough_uvs(bm, uv_layer, ROUGH_BAND)
    else:
        for face in bm.faces:
            for loop in face.loops:
                loop[uv_layer].uv = WHITE_UV
    pieces.append((bm, bone))


def box(center, size, color, bone, bevel=0.02, shade=0.1, rotation=None):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    if rotation is not None:
        bmesh.ops.rotate(bm, cent=Vector((0, 0, 0)), matrix=rotation, verts=bm.verts)
    bmesh.ops.translate(bm, vec=Vector(center), verts=bm.verts)
    finish(bm, color, bone, shade, bevel)


def cone(center, r_bottom, r_top, height, color, bone, segments=12, bevel=0.0, shade=0.14, axis="Z", band=None):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segments, radius1=r_bottom, radius2=r_top, depth=height)
    if axis == "X":
        bmesh.ops.rotate(bm, cent=Vector((0, 0, 0)), matrix=Matrix.Rotation(math.pi / 2, 3, "Y"), verts=bm.verts)
    bmesh.ops.translate(bm, vec=Vector(center), verts=bm.verts)
    finish(bm, color, bone, shade, bevel, band, worn=False)


# --- The tower (one rigid block on spine_01: the strike's turn and the sway turn it whole) -------------------------
TOWER = "spine_01"
BASE_Z = 0.47
BODY_Z = 0.60
CROWN_Z = 1.40
TOP_Z = 1.62
R_BASE = 0.44
R_BOTTOM = 0.41
R_TOP = 0.31
# Front of the character: -Y.
FRONT = -1


def tower_radius(z):
    return R_BOTTOM + (R_TOP - R_BOTTOM) * (z - BODY_Z) / (CROWN_Z - BODY_Z)


cone((0, 0, BASE_Z + (BODY_Z - BASE_Z) / 2 + 0.01), R_BASE, R_BASE - 0.01, BODY_Z - BASE_Z + 0.02, STONE_TRIM, TOWER, 16, 0.015, 0.18)
cone((0, 0, (BODY_Z + CROWN_Z) / 2), R_BOTTOM, R_TOP, CROWN_Z - BODY_Z, STONE, TOWER, 32, 0.0, 0.16, band=WALL_BAND)
# Blocks of the base ring: slightly proud slabs with a darker joint between (lisible from above as a ring).
for i in range(12):
    a = (i + 0.5) / 12 * math.tau
    r = R_BASE + 0.012
    box((r * math.sin(a), r * math.cos(a), (BASE_Z + BODY_Z) / 2), (0.2, 0.04, BODY_Z - BASE_Z - 0.03), STONE if i % 2 else STONE_TRIM, TOWER, 0.012, 0.15, Matrix.Rotation(-a, 3, "Z"))
# A few bricks proud of the wall (front and sides).
for z, a, w in [(0.78, -0.5, 0.16), (0.78, 0.55, 0.14), (0.70, 0.0, 0.18), (1.05, -0.95, 0.14), (1.05, 0.95, 0.14), (0.66, 2.6, 0.16), (0.9, 3.4, 0.16)]:
    r = tower_radius(z) + 0.008
    ang = a + math.pi  # around the front (-Y)
    box((r * math.sin(ang), r * math.cos(ang), z), (w, 0.03, 0.06), STONE_TRIM, TOWER, 0.008, 0.05, Matrix.Rotation(-ang, 3, "Z"))
# Two arched windows (dark recess with a lighter lintel).
for side in (-1, 1):
    z = 0.93
    ang = math.pi + side * 0.42
    r = tower_radius(z)
    rot = Matrix.Rotation(-ang, 3, "Z")
    box((r * math.sin(ang), r * math.cos(ang), z), (0.07, 0.03, 0.13), HOLE, TOWER, 0.0, 0.0, rot)
    cone((r * math.sin(ang), r * math.cos(ang), z + 0.065), 0.035, 0.035, 0.03, HOLE, TOWER, 8, 0.0, 0.0)
# The face in its niche, high on the front: a recess frame, a dark panel, heavy lids, two eyes and a nose block.
FACE_Z = 1.25
r = tower_radius(FACE_Z)
box((0, -(r - 0.01), FACE_Z), (0.34, 0.05, 0.2), STONE_DARK, TOWER, 0.01, 0.0)
box((0, -(r + 0.005), FACE_Z + 0.115), (0.4, 0.06, 0.05), STONE_TRIM, TOWER, 0.012, 0.0)
for side in (-1, 1):
    box((side * 0.085, -(r + 0.02), FACE_Z + 0.005), (0.06, 0.02, 0.03), EYE, TOWER, 0.006, 0.0)
    box((side * 0.085, -(r + 0.025), FACE_Z + 0.035), (0.08, 0.02, 0.025), STONE_DARK, TOWER, 0.005, 0.0)
box((0, -(r + 0.04), FACE_Z - 0.01), (0.06, 0.06, 0.12), STONE, TOWER, 0.012, 0.05)
# The crown: a wider ring, its merlons, the roof and the golden hub of the sails.
cone((0, 0, CROWN_Z + 0.06), R_TOP + 0.02, R_TOP + 0.1, 0.12, STONE_TRIM, TOWER, 16, 0.01, 0.2)
cone((0, 0, (CROWN_Z + 0.12 + TOP_Z) / 2), R_TOP + 0.1, R_TOP + 0.1, TOP_Z - CROWN_Z - 0.12, STONE, TOWER, 32, 0.0, 0.12, band=CROWN_BAND)
for i in range(6):
    a = i / 6 * math.tau + math.pi / 6
    rr = R_TOP + 0.06
    box((rr * math.sin(a), rr * math.cos(a), TOP_Z + 0.06), (0.15, 0.1, 0.12), STONE, TOWER, 0.015, 0.1, Matrix.Rotation(-a, 3, "Z"))
cone((0, 0, TOP_Z + 0.015), R_TOP + 0.02, R_TOP + 0.02, 0.03, STONE_DARK, TOWER, 16, 0.0, 0.0)
# Axle stub, up to the sails' hub (which clears the merlons).
cone((0, 0, TOP_Z + 0.06), 0.09, 0.07, 0.1, GOLD, TOWER, 12, 0.008, 0.1)

# --- Arms (T-pose along X): shoulder boulder, elbow ring, forearm, wrist ring, hand and fingers ---------------------
for side, s in (("r", -1), ("l", 1)):
    up, low, hand = head(f"upperarm_{side}"), head(f"lowerarm_{side}"), head(f"hand_{side}")
    z = up.z
    y = up.y
    # Shoulder boulder: big, chunky, a little higher than the joint (it hangs over the tower's flank), down to the
    # elbow; a dark ring at the elbow and the wrist; a forearm as big; the joints hidden inside the rings.
    elbow = low.x - s * 0.005
    box(((up.x + elbow) / 2 + s * 0.02, y, z + 0.02), (abs(elbow - up.x) + 0.04, 0.32, 0.33), STONE, f"upperarm_{side}", 0.05, 0.12)
    cone((elbow, y, z), 0.1, 0.1, 0.09, JOINT, f"lowerarm_{side}", 10, 0.012, 0.0, "X")
    wrist = hand.x - s * 0.035
    box(((low.x + wrist) / 2 + s * 0.02, y, z), (abs(wrist - low.x) - 0.04, 0.3, 0.29), STONE, f"lowerarm_{side}", 0.045, 0.12)
    cone((wrist, y, z), 0.09, 0.09, 0.06, JOINT, f"lowerarm_{side}", 10, 0.01, 0.0, "X")
    # Hand: a big palm block, then one chunky segment per finger on its first bone (they curl with the grips).
    box((hand.x + s * 0.085, y, z), (0.19, 0.25, 0.2), STONE_TRIM, f"hand_{side}", 0.035, 0.08)
    for finger, width in (("index", 0.07), ("middle", 0.07), ("ring", 0.066), ("pinky", 0.06)):
        name = f"{finger}_01_{side}"
        if name not in armature.data.bones:
            continue
        base = head(name)
        tip_name = f"{finger}_03_{side}"
        end = tail(tip_name) if tip_name in armature.data.bones else tail(name)
        d = end - base
        length = min(d.length, 0.13) + 0.02
        center = base + d.normalized() * (length / 2 - 0.01)
        box((center.x, center.y, center.z - 0.01), (length, width, 0.1), STONE, name, 0.022, 0.05)
    thumb = f"thumb_01_{side}"
    if thumb in armature.data.bones:
        base = head(thumb)
        end = tail(f"thumb_03_{side}") if f"thumb_03_{side}" in armature.data.bones else tail(thumb)
        d = end - base
        length = min(d.length, 0.12) + 0.02
        rot = d.to_track_quat("X", "Z").to_matrix()
        box(base + d.normalized() * (length / 2), (length, 0.085, 0.085), STONE, thumb, 0.022, 0.05, rot)

# --- Legs: a short dark stub, a stone boot (shin on the calf, foot block on the foot) ------------------------------
for side in ("r", "l"):
    thigh, calf, foot, ball = head(f"thigh_{side}"), head(f"calf_{side}"), head(f"foot_{side}"), head(f"ball_{side}")
    x = thigh.x
    box((x, 0, (BASE_Z + 0.12 + calf.z) / 2), (0.17, 0.17, BASE_Z + 0.12 - calf.z + 0.05), LEG, f"thigh_{side}", 0.02, 0.2)
    box((x, -0.02, (calf.z + 0.1) / 2 + 0.04), (0.22, 0.24, calf.z - 0.02), STONE_TRIM, f"calf_{side}", 0.03, 0.12)
    toe_y = ball.y - 0.06
    box((x, (toe_y + 0.12) / 2, 0.065), (0.24, 0.12 - toe_y, 0.13), STONE, f"foot_{side}", 0.035, 0.12)

# --- One skinned mesh ------------------------------------------------------------------------------------------------
mesh = bpy.data.meshes.new("Gardien_Aube_Pieces")
merged = bmesh.new()
groups = []
group_index = {}
deform = merged.verts.layers.deform.verify()
color_layer = merged.loops.layers.color.new("Col")
uv_merged = merged.loops.layers.uv.new("UV")
for bm, bone in pieces:
    if bone not in group_index:
        group_index[bone] = len(groups)
        groups.append(bone)
    src_color = bm.loops.layers.color[0]
    src_uv = bm.loops.layers.uv[0]
    vmap = {}
    for v in bm.verts:
        nv = merged.verts.new(v.co)
        nv[deform][group_index[bone]] = 1.0
        vmap[v] = nv
    merged.verts.ensure_lookup_table()
    for f in bm.faces:
        nf = merged.faces.new([vmap[v] for v in f.verts])
        for nl, l in zip(nf.loops, f.loops):
            nl[color_layer] = l[src_color]
            nl[uv_merged].uv = l[src_uv].uv
    bm.free()
merged.to_mesh(mesh)
merged.free()
# The exporter writes COLOR_0 from the active (and default render) color attribute.
mesh.color_attributes.active_color = mesh.color_attributes["Col"]
mesh.color_attributes.render_color_index = mesh.color_attributes.find("Col")
for poly in mesh.polygons:
    poly.use_smooth = False
body = bpy.data.objects.new("Gardien_Aube_Pieces", mesh)
bpy.context.scene.collection.objects.link(body)
for bone in groups:
    body.vertex_groups.new(name=bone)
body.parent = armature
modifier = body.modifiers.new("Armature", "ARMATURE")
modifier.object = armature

material = bpy.data.materials.new("Pierre")
material.use_nodes = True
# Closed pieces: their back faces are never seen (glTF doubleSided false).
material.use_backface_culling = True
nodes = material.node_tree.nodes
principled = nodes.get("Principled BSDF")
principled.inputs["Roughness"].default_value = 0.9
# The stone texture, painted in code: courses of staggered blocks, soft dark joints, a light top edge and a darker
# bottom edge on every block (a painted bevel), slight tint changes from block to block and large soft blotches.
# Grey values only: it multiplies the vertex colors (glTF COLOR_0 times the base color texture).
def stone_courses(width, height, rows, cols, seed):
    rng = np.random.default_rng(seed)
    y, x = np.mgrid[0:height, 0:width].astype(np.float32)
    v = y / height * rows
    row = np.floor(v).astype(int)
    tv = v - row
    u = x / width * cols + (row % 2) * 0.5
    col = np.floor(u).astype(int) % cols
    tu = u - np.floor(u)
    tint = rng.uniform(0.93, 1.0, size=(rows + 1, cols + 1)).astype(np.float32)
    out = tint[row, col]
    out = out + 0.05 * np.clip((tv - 0.8) / 0.2, 0, 1) - 0.06 * np.clip((0.22 - tv) / 0.22, 0, 1)
    out = out - 0.03 * np.clip((0.12 - tu) / 0.12, 0, 1) + 0.02 * np.clip((tu - 0.88) / 0.12, 0, 1)
    blot = np.sin(x / width * math.tau * 3 + 1.3) * np.sin(y / height * math.tau * 2 + 0.4)
    blot += 0.6 * np.sin(x / width * math.tau * 7 + y / height * math.tau * 3)
    out = out + 0.018 * blot
    joint_u = np.minimum(tu, 1 - tu) * width / cols
    joint_v = np.minimum(tv, 1 - tv) * height / rows
    joint = np.clip(1 - np.minimum(joint_u, joint_v) / 3.5, 0, 1)
    out = out * (1 - 0.32 * joint)
    return np.clip(wear(out, rng, cracks=rows * 2, chips=rows * cols // 3), 0, 1)


def wear(out, rng, cracks, chips, grime=True):
    """Wear painted over stone: chipped spots (a lighter scar with a darker lower lip), thin cracks that wander, and
    grime rising from the bottom (row 0 is the bottom of the band). x wraps around (the tower's seam)."""
    height, width = out.shape
    y, x = np.mgrid[0:height, 0:width].astype(np.float32)
    for _ in range(chips):
        cx, cy = rng.uniform(0, width), rng.uniform(0, height)
        rx, ry = rng.uniform(6, 16), rng.uniform(4, 10)
        dx = (x - cx + width / 2) % width - width / 2
        d = np.sqrt((dx / rx) ** 2 + ((y - cy) / ry) ** 2)
        out = np.where(d < 1, out * 0.9 + 0.1, out)
        lip = (d >= 1) & (d < 1.35) & (y < cy)
        out = np.where(lip, out * 0.86, out)
    crack = np.zeros_like(out)
    for _ in range(cracks):
        px, py = rng.uniform(0, width), rng.uniform(0, height)
        angle = rng.uniform(0, math.tau)
        for _ in range(int(rng.uniform(25, 70))):
            angle += rng.normal(0, 0.35)
            px = (px + 1.6 * math.cos(angle)) % width
            if px >= width:
                px = 0.0
            py = py + 1.6 * math.sin(angle)
            if not 1 <= py < height - 1:
                break
            ix, iy = int(px), int(py)
            crack[iy, ix] = 1
            for ox, oy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                crack[iy + oy, (ix + ox) % width] = max(crack[iy + oy, (ix + ox) % width], 0.4)
    out = out * (1 - 0.3 * crack)
    if not grime:
        return out
    edge = 0.3 + 0.06 * np.sin(x / width * math.tau * 5) + 0.04 * np.sin(x / width * math.tau * 11 + 2)
    out = out * (1 - 0.13 * np.clip(1 - (y / height) / edge, 0, 1))
    return out


def rough_stone(width, height, seed):
    """Stone without courses: large soft patches, chips, cracks (the arms, the legs, the merlons)."""
    rng = np.random.default_rng(seed)
    y, x = np.mgrid[0:height, 0:width].astype(np.float32)
    out = np.full((height, width), 0.965, dtype=np.float32)
    out += 0.03 * np.sin(x / width * math.tau * 4 + 0.7) * np.sin(y / height * math.tau * 2 + 1.9)
    out += 0.02 * np.sin(x / width * math.tau * 9 + y / height * math.tau * 5)
    # No grime: the pieces take random places of the band.
    return np.clip(wear(out, rng, cracks=14, chips=40, grime=False), 0, 1)


pixels = np.ones((ATLAS, ATLAS), dtype=np.float32)
wall_rows = (int(ATLAS * WALL_BAND[0]), int(ATLAS * WALL_BAND[1]))
crown_rows = (int(ATLAS * CROWN_BAND[0]), int(ATLAS * CROWN_BAND[1]))
pixels[wall_rows[0] : wall_rows[1]] = stone_courses(ATLAS, wall_rows[1] - wall_rows[0], 7, 14, 1)
pixels[crown_rows[0] : crown_rows[1]] = stone_courses(ATLAS, crown_rows[1] - crown_rows[0], 2, 18, 2)
rough_rows = (int(ATLAS * ROUGH_BAND[0]), int(ATLAS * ROUGH_BAND[1]))
pixels[rough_rows[0] : rough_rows[1]] = rough_stone(ATLAS, rough_rows[1] - rough_rows[0], 3)
rgba = np.stack([pixels, pixels, pixels, np.ones_like(pixels)], axis=-1)
image = bpy.data.images.new("Pierre", ATLAS, ATLAS, alpha=False)
image.pixels.foreach_set(rgba.ravel())
image.file_format = "PNG"
image.pack()
texture = nodes.new("ShaderNodeTexImage")
texture.image = image
material.node_tree.links.new(texture.outputs["Color"], principled.inputs["Base Color"])
mesh.materials.append(material)

print("PIECES", len(pieces), "TRIS", sum(len(p.vertices) - 2 for p in mesh.polygons), "BONES", groups)

bpy.ops.object.select_all(action="DESELECT")
body.select_set(True)
armature.select_set(True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=True, export_skins=True, export_animations=False, export_vertex_color="ACTIVE", export_all_vertex_colors=False)

if PREVIEW:
    # The exported material leaves the vertex colors to COLOR_0 (the game multiplies them); the preview multiplies
    # them here, after the export.
    multiply = nodes.new("ShaderNodeMixRGB")
    multiply.blend_type = "MULTIPLY"
    multiply.inputs["Fac"].default_value = 1.0
    vertex = nodes.new("ShaderNodeVertexColor")
    vertex.layer_name = "Col"
    material.node_tree.links.new(texture.outputs["Color"], multiply.inputs["Color1"])
    material.node_tree.links.new(vertex.outputs["Color"], multiply.inputs["Color2"])
    material.node_tree.links.new(multiply.outputs["Color"], principled.inputs["Base Color"])
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x, scene.render.resolution_y = 900, 900
    scene.render.film_transparent = False
    world = bpy.data.worlds.new("w")
    world.color = (0.85, 0.85, 0.85)
    scene.world = world
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 3.5
    sun.rotation_euler = (math.radians(50), math.radians(10), math.radians(-30))
    scene.collection.objects.link(sun)
    camera = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    camera.data.type = "ORTHO"
    camera.data.ortho_scale = 3.2
    scene.collection.objects.link(camera)
    scene.camera = camera
    for name, location, rotation in (
        ("face", (0, -6, 0.9), (math.radians(90), 0, 0)),
        ("trois-quarts", (4.2, -4.2, 3.0), (math.radians(65), 0, math.radians(45))),
        ("dessus", (0, -2.5, 6), (math.radians(22), 0, 0)),
    ):
        camera.location = location
        camera.rotation_euler = rotation
        scene.render.filepath = PREVIEW.replace(".png", f"-{name}.png")
        bpy.ops.render.render(write_still=True)
