# For a round character in cloth sleeves and trousers (the ember jar, 2026-12-23): the body (jar, mantle, scarf, basket)
# is one rigid block, the arms and legs come apart from it and keep the soft weights Tripo gave them, so the elbows and
# the knees bend without a tear. The counterpart of split-rigid-limbs.py, which is for automatons.
# It runs on the raw Tripo rig, in its natural pose, BEFORE align-tripo-skeleton.mjs: raising the arms into the T-pose
# with the original weights would drag the mantle, the glass and the basket along.
#
# Usage: Blender -b --python scripts/split-soft-limbs.py -- <decoded tripo rig>.glb <out>.glb arm=D side=S hem=H [body=bone]
#   arm=D        the arm is cut across, D from the shoulder joint towards the elbow (just under the edge of the mantle);
#   hem=H        the legs are cut level, H above the ground (just under the basket);
#   side=S       the sleeve may be welded to the body along its inner face: it is cut there upright, S from the middle of
#                the character (just outside the body's widest point);
#   Lengths in the file's own unit (Tripo: the character is 1 high).
# Both sides of each cut are closed; a stump carries each limb on to its joint, inside the body.
# Ember jar: arm=0.115 side=0.272 hem=0.195, then align-tripo-skeleton.mjs with a height of 1.7.
import sys

import bmesh
import bpy
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1 :]
options = dict(a.split("=", 1) for a in argv[2:] if "=" in a)
if len(argv) < 2 or len(options) != len(argv) - 2 or not {"arm", "side", "hem"} <= set(options) <= {"arm", "side", "hem", "body"}:
    raise SystemExit("usage: Blender -b --python split-soft-limbs.py -- <rig.glb> <out.glb> arm=D side=S hem=H [body=bone]")
ARM, SIDE, HEM = (float(options[k]) for k in ("arm", "side", "hem"))
BODY = options.get("body", "spine_03")
STUMP = 0.6  # width of the stump's far end, against its cut

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=argv[0])
armature = next(o for o in bpy.data.objects if o.type == "ARMATURE")
meshes = [o for o in bpy.data.objects if o.type == "MESH" and o.vertex_groups]
for action in list(bpy.data.actions):
    bpy.data.actions.remove(action)


def joint(name):
    return armature.matrix_world @ armature.data.bones[name].head_local


# The collarbone turns on the shoulder itself: from the neck, it would carry the arm away from the body, which is rigid.
shoulders = {side: joint(f"upperarm_{side}") for side in "lr"}
collars = {side: joint(f"clavicle_{side}") for side in "lr"}
bpy.context.view_layer.objects.active = armature
bpy.ops.object.mode_set(mode="EDIT")
for bone in armature.data.edit_bones:
    bone.use_connect = False
for side in "lr":
    bone = armature.data.edit_bones[f"clavicle_{side}"]
    shift = armature.matrix_world.inverted().to_3x3() @ (shoulders[side] - collars[side])
    bone.head += shift
    bone.tail += shift
bpy.ops.object.mode_set(mode="OBJECT")

ARM_BONES = ("upperarm", "lowerarm", "hand", "thumb", "index", "middle", "ring", "pinky")
LEG_BONES = ("thigh", "calf", "foot", "ball")


def limb_of(bone):
    name = bone.lower()
    for side in "lr":
        if name.endswith(f"_{side}"):
            if name.startswith(ARM_BONES):
                return f"arm_{side}"
            if name.startswith(LEG_BONES):
                return f"leg_{side}"
    return None


middle = (shoulders["l"] + shoulders["r"]) / 2
sideways = {"l": (shoulders["l"] - shoulders["r"]).normalized(), "r": (shoulders["r"] - shoulders["l"]).normalized()}


def outwards(p, side):
    """How far a place lies from the middle, towards that side."""
    return (p - middle).dot(sideways[side])


def off_axis(p, a, b):
    ab = b - a
    return (p - (a + ab * max(0.0, min(1.0, (p - a).dot(ab) / ab.length_squared)))).length


for obj in meshes:
    names = {g.index: g.name for g in obj.vertex_groups}
    if BODY not in obj.vertex_groups:
        obj.vertex_groups.new(name=BODY)
    group = {g.name: g.index for g in obj.vertex_groups}
    world, to_local = obj.matrix_world, obj.matrix_world.inverted()
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    deform = bm.verts.layers.deform.verify()
    uv = bm.loops.layers.uv.active
    # The painted shading travels in a layer, which the cut interpolates and the added faces leave empty.
    shading = bm.loops.layers.float_vector.new("shading")
    bm.faces.ensure_lookup_table()
    for poly in obj.data.polygons:
        for loop, index in zip(bm.faces[poly.index].loops, poly.loop_indices):
            loop[shading] = obj.data.corner_normals[index].vector
    # One point per place: the texture seams live in the loops.
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)

    def inside(limb, p):
        """Is this place part of the limb, beyond its cut?"""
        side = limb[-1]
        if limb.startswith("leg"):
            return p.z < HEM
        a, b = shoulders[side], joint(f"lowerarm_{side}")
        if (p - a).dot((b - a).normalized()) <= ARM:
            return False
        return outwards(p, side) > SIDE

    def place(face):
        return world @ face.calc_center_median()

    def cut(faces, point, normal):
        geom = list({v for f in faces for v in f.verts}) + list({e for f in faces for e in f.edges}) + faces
        n = (world.to_3x3().transposed() @ normal).normalized()
        bmesh.ops.bisect_plane(bm, geom=geom, dist=1e-6, plane_co=to_local @ point, plane_no=n)

    for side in "lr":
        a, b = shoulders[side], joint(f"lowerarm_{side}")
        cut([f for f in bm.faces if off_axis(place(f), a, b) < 0.13], a + (b - a).normalized() * ARM, b - a)
        cut([f for f in bm.faces if off_axis(place(f), a, b) < 0.13], middle + sideways[side] * SIDE, sideways[side])
        hip, knee = joint(f"thigh_{side}"), joint(f"calf_{side}")
        cut([f for f in bm.faces if off_axis(place(f), hip, knee) < 0.15], Vector((0, 0, HEM)), Vector((0, 0, 1)))
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])

    # The limbs: spread over the surface from the hands and the feet, up to the cuts.
    piece = {}
    for limb in ("arm_l", "arm_r", "leg_l", "leg_r"):
        # From one place, the hand farthest out or the sole: the weights alone also name pouches hanging next to a hand.
        side = limb[-1]
        if limb.startswith("arm"):
            tip = max(bm.faces, key=lambda f: outwards(place(f), side))
        else:
            tip = min(bm.faces, key=lambda f: (place(f) - joint(f"foot_{side}")).length)
        piece[tip] = limb
        stack = [tip]
        while stack:
            for edge in stack.pop().edges:
                for n in edge.link_faces:
                    if n not in piece and inside(limb, place(n)):
                        piece[n] = limb
                        stack.append(n)
    bmesh.ops.split_edges(bm, edges=[e for e in bm.edges if len({piece.get(f, "body") for f in e.link_faces}) > 1])

    def bind(v, weights):
        v[deform].clear()
        for bone, w in weights.items():
            v[deform][group[bone]] = w

    # The body on one bone; the limbs keep their own bones, what they held of the body goes to their first bone.
    count = {}
    for v in bm.verts:
        limb = piece.get(v.link_faces[0], "body") if v.link_faces else "body"
        count[limb] = count.get(limb, 0) + 1
        if limb == "body":
            bind(v, {BODY: 1.0})
            continue
        first = f"{'upperarm' if limb.startswith('arm') else 'thigh'}_{limb[-1]}"
        kept = {}
        for i, w in v[deform].items():
            bone = names[i] if limb_of(names[i]) == limb else first
            kept[bone] = kept.get(bone, 0.0) + w
        total = sum(kept.values())
        bind(v, {bone: w / total for bone, w in kept.items()} if total > 0 else {first: 1.0})

    # Close every opening: a lid on the body, a stump up to the joint on the limbs.
    # (The limbs first: the body's lids take the color of their cloth.)
    cloth = {}
    rims = sorted((e for e in bm.edges if len(e.link_faces) == 1), key=lambda e: piece.get(e.link_faces[0], "body") == "body")
    while rims:
        loop_edges, todo = set(), [rims[0]]
        while todo:
            e = todo.pop()
            if e in loop_edges:
                continue
            loop_edges.add(e)
            todo += [n for v in e.verts for n in v.link_edges if len(n.link_faces) == 1 and n not in loop_edges]
        rims = [e for e in rims if e not in loop_edges]
        points = {v for e in loop_edges for v in e.verts}
        center = sum((world @ v.co for v in points), Vector()) / len(points)
        limb = piece.get(next(iter(loop_edges)).link_faces[0], "body")
        directed = []
        for e in loop_edges:
            corner = next(l for l in e.link_loops)
            directed.append((corner.vert, corner.link_loop_next.vert, corner[uv].uv.copy()))
        texel = directed[0][2]
        if limb != "body":
            # The cloth of the limb's outer side, a little beyond the cut (the rim may lie on what it was welded to).
            near = [f for f in piece if f.is_valid and piece[f] == limb and 0.02 < (place(f) - center).length < 0.13 and inside(limb, place(f) + (center - place(f)) * 0.2)]
            outer = max(near, key=lambda f: (outwards(place(f), limb[-1]), f.index))
            texel = sum((corner[uv].uv for corner in outer.loops), Vector((0, 0))) / len(outer.loops)
            if limb.startswith("arm"):
                cloth[limb[-1]] = texel

        def face(*verts, color=None):
            if len(set(verts)) == 3 and not bm.faces.get(verts):
                for corner in bm.faces.new(verts).loops:
                    corner[uv].uv = color or texel

        # Its own points: the lid's edge is a sharp one.
        first = BODY if limb == "body" else f"{'upperarm' if limb.startswith('arm') else 'thigh'}_{limb[-1]}"

        def copy(p, like=None):
            v = bm.verts.new(to_local @ p)
            bind(v, {first: 1.0} if like is None else {names.get(i, BODY): w for i, w in like[deform].items()})
            return v

        lid = {v: copy(world @ v.co, v) for v in points}
        end = center
        if limb != "body":
            end = joint(first)
            top = {v: copy(end + ((world @ v.co) - center) * STUMP) for v in points}
            for a, b, _ in directed:
                face(lid[b], lid[a], top[a])
                face(lid[b], top[a], top[b])
            lid = top
        apex = copy(end)
        for a, b, own in directed:
            # Under the mantle, the body's lid stays of the sleeve's cloth: only the upright one lies on the glass.
            side = "l" if outwards(center, "l") > 0 else "r"
            upright = limb == "body" and all(outwards(world @ v.co, side) < SIDE + 1e-4 for v in (a, b))
            face(lid[b], lid[a], apex, color=cloth.get(side) if limb == "body" and not upright and center.z > HEM + 0.01 else None)
        size = max(((world @ v.co) - center).length for v in points)
        print("CLOSED", limb, "rim", len(loop_edges), "center", tuple(round(c, 3) for c in center), "radius", round(size, 3))
    print("MESH", obj.name, count)

    bm.normal_update()
    normals = [n if (n := Vector(l[shading])).length > 0.5 else l.vert.normal.copy() for f in bm.faces for l in f.loops]
    bm.loops.layers.float_vector.remove(shading)
    for f in bm.faces:
        f.smooth = True
    bm.to_mesh(obj.data)
    obj.data.normals_split_custom_set([n.normalized() for n in normals])
    bm.free()

bpy.ops.object.select_all(action="SELECT")
for o in bpy.data.objects:
    if o.type == "MESH" and o not in meshes:
        o.select_set(False)  # the display shape of the bones
bpy.ops.export_scene.gltf(filepath=argv[1], export_format="GLB", use_selection=True, export_skins=True, export_animations=False)
