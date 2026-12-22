# Binds a rigged Tripo character as rigid segments (decided on 2026-12-22 for the ember watchers of the Dusk, after the
# windmill: one continuous skinned mesh bends its torso with its arms and hips). Each face goes to the segment whose bones
# weigh most on it and every segment is bound to one bone, so the torso stays rigid and the head, arms and legs move
# apart from it; the surface is not cut, only a thin band at each joint blends two bones. The skeleton is unchanged (animations, editor and weapon
# mounts work as before).
#
# Usage: Blender -b --python scripts/split-rigid-limbs.py -- <aligned rig.glb> <out.glb> [torso bone] [thigh reach] [fixed-head] [blend=N]
# The torso bone defaults to spine_03 (chest): the pelvis and the spine all follow it.
import sys

import bmesh
import bpy

argv = sys.argv[sys.argv.index("--") + 1 :]
if len(argv) < 2:
    raise SystemExit("usage: Blender -b --python split-rigid-limbs.py -- <rig.glb> <out.glb> [torso bone]")
SOURCE, OUT = argv[0], argv[1]
TORSO = argv[2] if len(argv) > 2 else "spine_03"
# How far from the thigh's axis a face can lie and still belong to the leg (meters).
THIGH_REACH = float(argv[3]) if len(argv) > 3 else 0.14
# "fixed-head": the head is part of the torso (the jar of the ember priest: its top is no head of its own).
FIXED_HEAD = "fixed-head" in argv[4:]
# "blend=N": rings of neighbours the weights are smoothed over at the joints (0: hard edges, the plates shear).
BLEND = next((int(a.split("=")[1]) for a in argv[4:] if a.startswith("blend=")), 1)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SOURCE)
armature = next(o for o in bpy.data.objects if o.type == "ARMATURE")
meshes = [o for o in bpy.data.objects if o.type == "MESH"]
for a in list(bpy.data.actions):
    bpy.data.actions.remove(a)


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
    world = obj.matrix_world
    for face, seg in face_segment.items():
        if not seg.startswith("thigh"):
            continue
        bone = armature.data.bones[seg]
        a = armature.matrix_world @ bone.head_local
        b = armature.matrix_world @ bone.tail_local
        p = world @ face.calc_center_median()
        ab = b - a
        t = max(0.0, min(1.0, (p - a).dot(ab) / ab.length_squared))
        if (p - (a + ab * t)).length > THIGH_REACH:
            face_segment[face] = TORSO
    # No cut (decided on 2026-12-22): a Tripo model is one continuous surface, its armour plates run across the joints,
    # and a cut opened holes at every bend. Each point of the surface is one key, whatever the UV seams split it into:
    # it takes the segment most of its faces belong to, then the weights are smoothed over BLEND rings of neighbours,
    # so each segment stays rigid and only a thin band at the joints bends.
    def key(v):
        return tuple(round(c, 5) for c in v.co)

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
        # At most 4 bones per vertex (glTF's JOINTS_0), the strongest, and no crumbs below 5%.
        best = [item for item in sorted(mix.items(), key=lambda item: -item[1])[:4] if item[1] >= 0.05] or [max(mix.items(), key=lambda item: item[1])]
        norm = sum(w for _, w in best)
        for seg, w in best:
            v[deform][groups[seg].index] = w / norm
        vertex_segment[v.index] = best[0][0]
    border = [k for k, w in weights.items() if len(w) > 1]
    bm.to_mesh(obj.data)
    bm.free()
    counts = {}
    for seg in vertex_segment.values():
        counts[seg] = counts.get(seg, 0) + 1
    print("MESH", obj.name, "BLENDED POINTS", len(border), "SEGMENTS", counts)

bpy.ops.object.select_all(action="SELECT")
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=True, export_skins=True, export_animations=False)
