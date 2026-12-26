# Light of the fixed decor of the 3v3 arena on its sand, worked out once and drawn by the ground's shader: the shadow of
# the low sun, softer the farther it falls from what casts it, and the sky hidden by the walls (occlusion). The sun of
# the scene never leaves the sunset (the hours only grade its color), so none of it changes during a match. The shadow of
# the gates is drawn apart, shut: the shader slides it as they rise. The fighters keep their live shadows.
# Usage, after moving or remodelling decors of the arena (needs assets-source/arena-kit):
#   /Applications/Blender.app/Contents/MacOS/Blender -b --python scripts/bake-arena-light.py
#   npx tsx scripts/pack-arena-light.mts
# This one writes the raw picture in a temporary file, the second packs it into packages/client/public/pictures/arena/.
import json
import math
import os
import random
import tempfile
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
KIT = os.path.join(ROOT, "assets-source", "arena-kit")
MAP = json.load(open(os.path.join(ROOT, "packages/shared/src/maps/arene3v3.json")))

# The area drawn, around the middle of the map (m), and its pixels. Keep in step with ARENA_LIGHT_CODE in arenaFloor.ts.
HALF_X, HALF_Z = 20.0, 28.0
WIDTH, HEIGHT = 320, 448
# The sun at sunset: its height (HOUR_SUNSET in skyHour.ts), on the side of Dawn (+z), and its radius seen from the
# ground (rad), far larger than the real one: a painted, soft edge.
# (The height is also in GATE_SHADOW_SLIDE, arenaLight.ts.)
SUN_HEIGHT, SUN_RADIUS = 0.5, 0.055
# The same for the gates: their bars would melt away under the first.
GATE_SUN_RADIUS = 0.02
SUN_RAYS, SKY_RAYS = 128, 64
# How far a wall hides the sky (m).
SKY_REACH = 5.0
# As MapStage.casts: what stands behind the stands casts no shadow (great blocks across the sand).
CAST_LIMIT = MAP["skyPlatform"]["radius"] - 9 + 1.5
STRETCH = MAP["skyPlatform"]["stretch"]


def moves(o):
    return any(k in o for k in ("lift", "slide", "pit"))


def behind_stands(o):
    return math.hypot(o["x"], max(abs(o["z"]) - STRETCH, 0)) > CAST_LIMIT


pieces = {}


def piece(name):
    """Triangles of a piece, in the axes the game gives it (glTF, x turned over by Babylon's loader)."""
    if name in pieces:
        return pieces[name]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=os.path.join(KIT, name + ".glb"))
    bpy.context.view_layer.update()
    points, faces = [], []
    for obj in bpy.context.scene.objects:
        # The chains of a gate are wound in as it rises: their shadow would slide on with it.
        if obj.type != "MESH" or "_Chaine_" in obj.name or (obj.parent and "_Chaine_" in obj.parent.name):
            continue
        mesh = obj.data
        mesh.calc_loop_triangles()
        first = len(points)
        for v in mesh.vertices:
            w = obj.matrix_world @ v.co
            points.append((-w.x, w.z, -w.y))
        faces.extend(tuple(first + i for i in t.vertices) for t in mesh.loop_triangles)
    pieces[name] = (points, faces)
    return pieces[name]


def tree(objects):
    points, faces = [], []
    for o in objects:
        local, triangles = piece(o["asset"].split("/")[1])
        s, c, k = math.sin(o["ry"]), math.cos(o["ry"]), o["scale"]
        first = len(points)
        points.extend((o["x"] + k * (x * c + z * s), o["y"] + k * y, o["z"] + k * (z * c - x * s)) for x, y, z in local)
        faces.extend(tuple(first + i for i in t) for t in triangles)
    return BVHTree.FromPolygons(points, faces, all_triangles=True)


fixed = [o for o in MAP["objects"] if not moves(o)]
sun_tree = tree([o for o in fixed if not behind_stands(o)])
sky_tree = tree(fixed)
gate_tree = tree([o for o in MAP["objects"] if "lift" in o])

random.seed(3)
sun = Vector((0, math.sin(SUN_HEIGHT), math.cos(SUN_HEIGHT)))
side, up = Vector((1, 0, 0)), Vector((0, math.cos(SUN_HEIGHT), -math.sin(SUN_HEIGHT)))
GOLDEN = math.pi * (3 - math.sqrt(5))


def sun_rays(turn, radius):
    for i in range(SUN_RAYS):
        r, a = radius * math.sqrt((i + 0.5) / SUN_RAYS), i * GOLDEN + turn
        yield (sun + side * (r * math.cos(a)) + up * (r * math.sin(a))).normalized()


def sky_rays(turn):
    # As many rays as the sky lights from there: more from above.
    for i in range(SKY_RAYS):
        r, a = math.sqrt((i + 0.5) / SKY_RAYS), i * GOLDEN + turn
        yield Vector((r * math.cos(a), math.sqrt(1 - r * r), r * math.sin(a)))


# A few turns of each set, dealt at random to the pixels: no bands; the noise left is blurred below.
SUNS = [list(sun_rays(k * 0.39, SUN_RADIUS)) for k in range(16)]
GATE_SUNS = [list(sun_rays(k * 0.39, GATE_SUN_RADIUS)) for k in range(16)]
SKIES = [list(sky_rays(k * 0.39)) for k in range(16)]

picture = np.zeros((HEIGHT, WIDTH, 3))
for row in range(HEIGHT):
    z = ((row + 0.5) / HEIGHT * 2 - 1) * HALF_Z
    for column in range(WIDTH):
        x = ((column + 0.5) / WIDTH * 2 - 1) * HALF_X
        # (Nothing to light under the stands.)
        if math.hypot(x, max(abs(z) - STRETCH, 0)) > 19 and abs(x) > 6:
            picture[row, column] = (np.nan, np.nan, np.nan)
            continue
        origin, turn = Vector((x, 0.03, z)), random.randrange(16)
        lit = sum(sun_tree.ray_cast(origin, d)[0] is None for d in SUNS[turn])
        through = sum(gate_tree.ray_cast(origin, d)[0] is None for d in GATE_SUNS[turn])
        hidden = 0.0
        for d in SKIES[turn]:
            distance = sky_tree.ray_cast(origin, d, SKY_REACH)[3]
            if distance is not None:
                hidden += 1 - distance / SKY_REACH
        picture[row, column] = (lit / SUN_RAYS, 1 - hidden / SKY_RAYS, through / SUN_RAYS)

# Blur of one pixel around, without what lies under the stands, which then takes the light of its nearest neighbours.
known = ~np.isnan(picture[..., 0])
values = np.where(known[..., None], picture, 0)


def spread(v, w):
    # (One pixel of nothing around: np.roll wraps from an edge to the other.)
    v, w = np.pad(v, ((1, 1), (1, 1), (0, 0))), np.pad(w, 1)
    out, total = np.zeros_like(v), np.zeros_like(w, dtype=float)
    for dy, dx, k in [(0, 0, 4), (0, 1, 2), (0, -1, 2), (1, 0, 2), (-1, 0, 2), (1, 1, 1), (1, -1, 1), (-1, 1, 1), (-1, -1, 1)]:
        sw = np.roll(w, (dy, dx), (0, 1)) * k
        out += np.roll(v, (dy, dx), (0, 1)) * sw[..., None]
        total += sw
    return (out / np.maximum(total, 1e-9)[..., None])[1:-1, 1:-1], total[1:-1, 1:-1] > 0


blurred, reached = spread(values, known.astype(float))
values = np.where(known[..., None], blurred, 0)
for _ in range(8):
    grown, reached = spread(values, known.astype(float))
    values = np.where(known[..., None], values, grown)
    known = known | reached
values = np.where(known[..., None], values, 1)

raw = np.clip(np.round(values * 255), 0, 255).astype(np.uint8)
target = os.path.join(tempfile.gettempdir(), "arena-light.raw")
raw.tofile(target)
print("BAKED", target, WIDTH, HEIGHT)
