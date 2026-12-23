# Binds a rigged Tripo character as rigid segments (decided on 2026-12-22 for the ember watchers of the Dusk, after the
# windmill: one continuous skinned mesh bends its torso with its arms and hips). Each face goes to the segment whose bones
# weigh most on it and every segment is bound to one bone, so the torso stays rigid and the head, arms and legs move
# apart from it; the surface is not cut (without the level cuts below), only a thin band at each joint blends two bones. The skeleton is unchanged, but for the arm joints that "shoulder" and "elbow-joint" move (animations, editor and weapon
# mounts work as before).
#
# Usage: Blender -b --python scripts/split-rigid-limbs.py -- <aligned rig.glb> <out.glb> [torso bone] [thigh reach] [fixed-head] [blend=N]
#   [hem=H] [shoulder=X] [elbow=X] [elbow-joint=X]
# Dusk Arcanist (lighthouse): spine_03 0.105 hem=0.52 shoulder=0.265 elbow=0.497 elbow-joint=0.46, on a rig aligned with
# the clean-arms option of align-tripo-skeleton.mjs.
# The brazier and the jar were made before the thigh's axis was corrected (it now ends at the knee joint): made again, a
# few of their faces go from the torso to the legs, to be looked at.
# The torso bone defaults to spine_03 (chest): the pelvis and the spine all follow it.
import sys

import bmesh
import bpy
from mathutils import Vector
from mathutils.geometry import delaunay_2d_cdt

argv = sys.argv[sys.argv.index("--") + 1 :]
if len(argv) < 2:
    raise SystemExit("usage: Blender -b --python split-rigid-limbs.py -- <rig.glb> <out.glb> [torso bone] [thigh reach] [fixed-head] [blend=N] [hem=H] [shoulder=X] [elbow=X] [elbow-joint=X]")
for a in argv[4:]:
    if a != "fixed-head" and a.split("=")[0] not in ("blend", "hem", "shoulder", "elbow", "elbow-joint"):
        raise SystemExit(f"unknown option: {a}")
if len(argv) > 3 and not argv[3].replace(".", "", 1).isdigit():
    raise SystemExit(f"the thigh reach (meters) comes before the options, not {argv[3]}")
SOURCE, OUT = argv[0], argv[1]
TORSO = argv[2] if len(argv) > 2 else "spine_03"
# How far from the thigh's axis a face can lie and still belong to the leg (meters).
THIGH_REACH = float(argv[3]) if len(argv) > 3 else 0.14
# "fixed-head": the head is part of the torso (the jar of the ember priest: its top is no head of its own).
FIXED_HEAD = "fixed-head" in argv[4:]
# "blend=N": rings of neighbours the weights are smoothed over at the joints (0: hard edges, the plates shear).
BLEND = next((int(a.split("=")[1]) for a in argv[4:] if a.startswith("blend=")), 1)


def option(name):
    return next((float(a.split("=")[1]) for a in argv[4:] if a.startswith(f"{name}=")), None)


# Level cuts, for a character built like an automaton. The surface is cut where the model narrows, both sides are closed
# and the joint is filled, so nothing opens and nothing stretches:
#   hem=H       the legs come apart from the garment, whose underside they are welded to, H meters above the ground (just
#               under that weld); a stump carries each leg up to its hip inside the garment;
#   shoulder=X  the arms come apart X meters from the middle (T-pose), past the shoulder plates, which stay with the
#               torso; the shoulder joint moves there (the animations only turn the bones);
#   elbow=X     the forearms come apart there, past the elbow plates, which stay with the upper arm;
#   elbow-joint=X  the elbow joint moves there, to the middle of the drawn elbow.
HEM, SHOULDER, ELBOW, ELBOW_JOINT = (option(n) for n in ("hem", "shoulder", "elbow", "elbow-joint"))
if (SHOULDER is None) != (ELBOW is None):
    raise SystemExit("shoulder and elbow go together")
KNEE_BALL, ELBOW_BALL, SHOULDER_BALL, STUMP = 0.055, 0.052, 0.046, 0.04  # radii, meters

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SOURCE)
armature = next(o for o in bpy.data.objects if o.type == "ARMATURE")
# Only the skinned meshes: the importer also adds an icosphere, the display shape of the bones.
meshes = [o for o in bpy.data.objects if o.type == "MESH" and o.vertex_groups]
for a in list(bpy.data.actions):
    bpy.data.actions.remove(a)
CUTS = HEM is not None or ELBOW is not None


def joint(name):
    return armature.matrix_world @ armature.data.bones[name].head_local


# The arm joints at the middle of the drawn ones. The bones past them keep their place.
moves = {}
for side, sign in (("l", 1), ("r", -1)):
    for bone, x in ((f"upperarm_{side}", SHOULDER), (f"lowerarm_{side}", ELBOW_JOINT)):
        if x is not None:
            moves[bone] = Vector((sign * x - joint(bone).x, 0, 0))
    if SHOULDER is not None:
        # The collarbone turns on the shoulder itself: from the neck, it would carry the arm away from its socket.
        moves[f"clavicle_{side}"] = joint(f"upperarm_{side}") + moves[f"upperarm_{side}"] - joint(f"clavicle_{side}")
if moves:
    bpy.context.view_layer.objects.active = armature
    bpy.ops.object.mode_set(mode="EDIT")
    for bone in armature.data.edit_bones:
        bone.use_connect = False
    for name, move in moves.items():
        bone = armature.data.edit_bones[name]
        shift = armature.matrix_world.inverted().to_3x3() @ move
        bone.head += shift
        bone.tail += shift
    bpy.ops.object.mode_set(mode="OBJECT")


def segment_of(bone):
    """The bone a skinning bone's weight goes to: its rigid segment."""
    name = bone.lower()
    for side in ("_l", "_r"):
        if not name.endswith(side):
            continue
        if name.startswith("upperarm"):
            return f"upperarm{side}"
        if name.startswith("lowerarm"):
            return f"lowerarm{side}"
        # Each phalanx keeps its bone (the hand closes into a fist); the metacarpals stay in the palm.
        if name.startswith(("thumb", "index", "middle", "ring", "pinky")) and "metacarpal" not in name:
            return bone
        if name.startswith(("hand", "thumb", "index", "middle", "ring", "pinky")):
            return f"hand{side}"
        if name.startswith("thigh"):
            return f"thigh{side}"
        if name.startswith("calf"):
            return f"calf{side}"
        if name.startswith(("foot", "ball")):
            return f"foot{side}"
    if name.startswith(("neck", "head")) and not FIXED_HEAD:
        return "Head" if "Head" in armature.data.bones else "head"
    return TORSO


for obj in meshes:
    names = {g.index: g.name for g in obj.vertex_groups}
    segments = sorted({segment_of(n) for n in names.values()} | {TORSO})
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    deform = bm.verts.layers.deform.verify()
    world = obj.matrix_world
    # The painted shading travels in a layer, which the cut interpolates and the added faces leave empty.
    shading = bm.loops.layers.float_vector.new("shading")
    bm.faces.ensure_lookup_table()
    for poly in obj.data.polygons:
        for loop, index in zip(bm.faces[poly.index].loops, poly.loop_indices):
            loop[shading] = obj.data.corner_normals[index].vector
    to_local = world.inverted()

    def near_axis(point, a, b, reach):
        ab = b - a
        t = max(0.0, min(1.0, (point - a).dot(ab) / ab.length_squared))
        return (point - (a + ab * t)).length <= reach

    def cut(select, point, normal):
        faces = [f for f in bm.faces if select(world @ f.calc_center_median())]
        geom = list({v for f in faces for v in f.verts}) + list({e for f in faces for e in f.edges}) + faces
        local_normal = (world.to_3x3().transposed() @ Vector(normal)).normalized()
        bmesh.ops.bisect_plane(bm, geom=geom, dist=1e-6, plane_co=to_local @ Vector(point), plane_no=local_normal)

    for side, sign in (("l", 1), ("r", -1)):
        if HEM is not None:
            cut(lambda c: near_axis(c, joint(f"thigh_{side}"), joint(f"calf_{side}"), THIGH_REACH), (0, 0, HEM), (0, 0, 1))
        for x in (SHOULDER, ELBOW):
            if x is not None:
                cut(lambda c: near_axis(c, joint(f"upperarm_{side}"), joint(f"hand_{side}"), 0.12), (sign * x, 0, 0), (1, 0, 0))
    if CUTS:
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
    # Each face: the segment with the largest summed weight over its corners.
    face_segment = {}
    for face in bm.faces:
        totals = {}
        for v in face.verts:
            for index, weight in v[deform].items():
                seg = segment_of(names.get(index, TORSO))
                totals[seg] = totals.get(seg, 0.0) + weight
        face_segment[face] = max(totals, key=totals.get) if totals else TORSO
    # A skirt, a tunic or plates round the hips weigh on the thighs, but they are no leg: a face given to a thigh that
    # lies far from the thigh's axis stays with the torso (else the skirt would split in two with the legs).
    for face, seg in face_segment.items():
        if not seg.startswith("thigh"):
            continue
        bone = armature.data.bones[seg]
        a = armature.matrix_world @ bone.head_local
        # The knee, not the bone's tail: glTF bones have no tail and the one Blender makes up can stop halfway (the lower
        # thigh was then left to the torso).
        b = armature.matrix_world @ armature.data.bones[seg.replace("thigh", "calf")].head_local
        p = world @ face.calc_center_median()
        ab = b - a
        t = max(0.0, min(1.0, (p - a).dot(ab) / ab.length_squared))
        if (p - (a + ab * t)).length > THIGH_REACH:
            face_segment[face] = TORSO
    # No cut (decided on 2026-12-22): a Tripo model is one continuous surface, its armour plates run across the joints,
    # and a cut opened holes at every bend. Each point of the surface is one key, whatever the UV seams split it into:
    # it takes the segment most of its faces belong to, then the weights are smoothed over BLEND rings of neighbours,
    # so each segment stays rigid and only a thin band at the joints bends. (The level cuts above are the exception: they
    # are closed and filled.)
    def key(v):
        return tuple(round(c, 5) for c in v.co)

    piece = {face: "body" for face in bm.faces}
    if CUTS:
        # The pieces: spread over the surface from the feet and the hands, up to the cuts.
        around = {}
        for face in bm.faces:
            for loop in face.loops:
                around.setdefault(frozenset((key(loop.vert), key(loop.link_loop_next.vert))), []).append(face)
        middle = {f: world @ f.calc_center_median() for f in bm.faces}

        def spread(name, starts, inside):
            stack = [f for f in starts if inside(middle[f])]
            for f in stack:
                piece[f] = name
            while stack:
                f = stack.pop()
                for loop in f.loops:
                    for n in around[frozenset((key(loop.vert), key(loop.link_loop_next.vert)))]:
                        if piece[n] == "body" and inside(middle[n]):
                            piece[n] = name
                            stack.append(n)

        for side, sign in (("l", 1), ("r", -1)):
            if HEM is not None:
                spread(f"leg_{side}", [f for f in bm.faces if face_segment[f] == f"foot_{side}"], lambda c: c.z < HEM)
            if ELBOW is not None:
                spread(f"forearm_{side}", [f for f in bm.faces if face_segment[f] == f"hand_{side}"], lambda c: c.x * sign > ELBOW)
                rim = [n for faces in around.values() if any(piece[f] == f"forearm_{side}" for f in faces) for n in faces if piece[n] == "body"]
                spread(f"upperarm_{side}", rim, lambda c: SHOULDER < c.x * sign < ELBOW)
        for face, name in piece.items():
            seg, side = face_segment[face], name[-2:]
            if name.startswith("leg") and not seg.startswith(("thigh", "calf", "foot")):
                face_segment[face] = f"thigh{side}"
            elif name.startswith("forearm") and (seg == TORSO or seg.startswith("upperarm")):
                face_segment[face] = f"lowerarm{side}"
            elif name.startswith("upperarm"):
                face_segment[face] = f"upperarm{side}"
            elif name == "body" and (HEM is not None and seg.startswith(("thigh", "calf", "foot")) or ELBOW is not None and seg not in (TORSO, "Head", "head") and not seg.startswith(("thigh", "calf", "foot"))):
                face_segment[face] = TORSO
        bmesh.ops.split_edges(bm, edges=[e for e in bm.edges if len({piece[f] for f in e.link_faces}) > 1])
    # The two sides of a cut are different points: their weights are not smoothed over it.
    piece_of = {}
    for face, name in piece.items():
        for v in face.verts:
            assert piece_of.setdefault(v, name) == name, "two pieces still share a point"
    position = key

    def key(v):
        return (*position(v), piece_of[v])

    votes, links = {}, {}
    for face in bm.faces:
        for v in face.verts:
            tally = votes.setdefault(key(v), {})
            tally[face_segment[face]] = tally.get(face_segment[face], 0) + 1
    for edge in bm.edges:
        a, b = key(edge.verts[0]), key(edge.verts[1])
        if a != b:
            links.setdefault(a, set()).add(b)
            links.setdefault(b, set()).add(a)
    weights = {k: {max(t, key=t.get): 1.0} for k, t in votes.items()}
    for _ in range(BLEND):
        smoothed = {}
        for k, own in weights.items():
            total = dict(own)
            for n in links.get(k, ()):
                for seg, w in weights.get(n, {}).items():
                    total[seg] = total.get(seg, 0.0) + w
            norm = sum(total.values())
            smoothed[k] = {seg: w / norm for seg, w in total.items()}
        weights = smoothed
    missing = [seg for seg in segments if seg not in armature.data.bones]
    if missing:
        raise SystemExit(f"segments without a bone of that name: {missing}")
    for g in list(obj.vertex_groups):
        obj.vertex_groups.remove(g)
    groups = {seg: obj.vertex_groups.new(name=seg) for seg in segments}
    deform = bm.verts.layers.deform.verify()
    vertex_segment = {}
    for v in bm.verts:
        v[deform].clear()
        mix = weights.get(key(v), {TORSO: 1.0})
        # (Ties go by name: the same file comes out of every run.)
        # At most 4 bones per vertex (glTF's JOINTS_0), the strongest, and no crumbs below 5%.
        best = [item for item in sorted(mix.items(), key=lambda item: (-round(item[1], 6), item[0]))[:4] if item[1] >= 0.05] or [max(mix.items(), key=lambda item: item[1])]
        norm = sum(w for _, w in best)
        for seg, w in best:
            v[deform][groups[seg].index] = w / norm
        vertex_segment[v.index] = best[0][0]
    border = [k for k, w in weights.items() if len(w) > 1]
    # Closing faces, each bound to one bone. They take the color of the surface they close (one texel).
    uv = bm.loops.layers.uv.active

    def bound(point, segment, name):
        v = bm.verts.new(to_local @ point)
        v[deform][groups[segment].index] = 1.0
        piece_of[v] = name
        return v

    def add_face(points, texel):
        for loop in bm.faces.new(points).loops:
            loop[uv].uv = texel

    def add_ball(center, radius, segment):
        def distance(loop):
            return (world @ loop.vert.co - center).length

        texel = min((l for f in bm.faces for l in f.loops), key=distance)[uv].uv.copy()
        ball = bmesh.new()
        bmesh.ops.create_icosphere(ball, subdivisions=2, radius=radius)
        made = {v: bound(center + v.co, segment, "ball") for v in ball.verts}
        for face in ball.faces:
            add_face([made[v] for v in face.verts], texel)
        ball.free()

    if CUTS:
        # The rims: the edges with a single face, by piece and cut (an upper arm has two).
        uses = {}
        for face in bm.faces:
            for loop in face.loops:
                a, b = loop.vert, loop.link_loop_next.vert
                uses.setdefault(frozenset((key(a), key(b))), []).append((a, b, loop[uv].uv.copy()))
        rims = {}
        for found in uses.values():
            if len(found) > 1:
                continue
            a, b, texel = found[0]
            p = world @ a.co
            side = "l" if p.x > 0 else "r"
            gaps = {"hem": abs(p.z - HEM) if HEM is not None else 9}
            if ELBOW is not None:
                gaps.update(shoulder=abs(abs(p.x) - SHOULDER), elbow=abs(abs(p.x) - ELBOW))
            where = min(gaps, key=gaps.get)
            if gaps[where] > 1e-4:
                raise SystemExit(f"open edge away from the cuts, at {tuple(round(c, 3) for c in p)}")
            rims.setdefault((where, side, piece_of[a]), []).append((a, b, texel))
        bones = {"body": TORSO, "leg": "thigh", "upperarm": "upperarm", "forearm": "lowerarm"}
        for (where, side, name), rim in sorted(rims.items()):
            segment = TORSO if name == "body" else f"{bones[name[:-2]]}_{side}"
            texel = rim[0][2]
            points = {key(v): world @ v.co for a, b, _ in rim for v in (a, b)}
            center = sum(points.values(), Vector()) / len(points)
            # The rim keeps the weight of its bone alone: the surface and its lid move as one.
            for v in bm.verts:
                if key(v) in points:
                    v[deform].clear()
                    v[deform][groups[segment].index] = 1.0
            bottom = {k: bound(p, segment, "lid") for k, p in points.items()}
            top, end = bottom, center
            if where == "hem" and name != "body":
                # The stump, thin: a wide one would come out through the front of the garment when the knee rises.
                end = joint(f"thigh_{side}")
                mean = sum((p - center).length for p in points.values()) / len(points)
                top = {k: bound(end + (p - center).normalized() * min(mean, STUMP), segment, "lid") for k, p in points.items()}
                for a, b, _ in rim:
                    add_face((bottom[key(b)], bottom[key(a)], top[key(a)], top[key(b)]), texel)
            if top is not bottom:
                apex = bound(end, segment, "lid")
                for a, b, _ in rim:
                    add_face((top[key(b)], top[key(a)], apex), texel)
            else:
                # A flat lid, filled strictly inside the cut's outlines: there may be several (the plates of an elbow),
                # and one may cross itself where the surface does. The crossings become points of the lid.
                axes = (0, 1) if where == "hem" else (1, 2)
                order = list(points)
                rank = {k: n for n, k in enumerate(order)}
                flat = [Vector([points[k][axis] for axis in axes]) for k in order]
                edges = [(rank[key(a)], rank[key(b)]) for a, b, _ in rim]
                spots, _, triangles, origins, _, _ = delaunay_2d_cdt(flat, edges, [], 1, 1e-7)
                corners = []
                for spot, origin in zip(spots, origins):
                    if origin:
                        corners.append(bottom[order[origin[0]]])
                    else:
                        p = center.copy()
                        p[axes[0]], p[axes[1]] = spot
                        corners.append(bound(p, segment, "lid"))
                # The lid faces away from its piece: against the turn of the rim.
                facing = -sum(((points[key(a)] - center).cross(points[key(b)] - center) for a, b, _ in rim), Vector())
                for triangle in triangles:
                    u, v, w = (corners[n] for n in triangle)
                    if (world.to_3x3() @ (v.co - u.co).cross(w.co - u.co)).dot(facing) < 0:
                        v, w = w, v
                    add_face((u, v, w), texel)
            print("CLOSED", where, name, "rim", len(rim), "center", tuple(round(c, 3) for c in center))
        for side in ("l", "r"):
            if HEM is not None:
                add_ball(joint(f"calf_{side}"), KNEE_BALL, f"thigh_{side}")
            if ELBOW is not None:
                add_ball(joint(f"lowerarm_{side}"), ELBOW_BALL, f"upperarm_{side}")
                add_ball(joint(f"upperarm_{side}"), SHOULDER_BALL, TORSO)
    bm.normal_update()
    normals = [n if (n := Vector(loop[shading])).length > 0.5 else loop.vert.normal.copy() for face in bm.faces for loop in face.loops]
    bm.loops.layers.float_vector.remove(shading)
    for face in bm.faces:
        face.smooth = True
    bm.to_mesh(obj.data)
    obj.data.normals_split_custom_set([n.normalized() for n in normals])
    bm.free()
    counts = {}
    for seg in vertex_segment.values():
        counts[seg] = counts.get(seg, 0) + 1
    print("MESH", obj.name, "BLENDED POINTS", len(border), "SEGMENTS", counts)

bpy.ops.object.select_all(action="SELECT")
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=True, export_skins=True, export_animations=False)
