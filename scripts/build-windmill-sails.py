# Builds the windmill sails of the Dawn Guardian after the concept board (11-aube-ombres-tournantes.jpg): four sails
# (a wooden spar, bars on one side, a sagging canvas between them), a gold hub and a small gold sun on a mast. Laid
# flat, it reads from the game's top-down camera and throws its shadow on the ground.
# One mesh, one material, vertex colors (sRGB in a byte-color layer, written as COLOR_0). The origin is the hub's
# bottom; the rotor spins around its up axis (see spinningProps.ts).
#
# Usage: Blender -b --python scripts/build-windmill-sails.py -- <out.glb> [preview.png]
import math
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1 :]
if not argv:
    raise SystemExit("usage: Blender -b --python build-windmill-sails.py -- <out.glb> [preview.png]")
OUT = argv[0]
PREVIEW = argv[1] if len(argv) > 1 else None

bpy.ops.wm.read_factory_settings(use_empty=True)


def srgb(hex_color):
    return tuple(int(hex_color[i : i + 2], 16) / 255 for i in (1, 3, 5))


WOOD = srgb("#7a4a2a")
WOOD_DARK = srgb("#5a3520")
CANVAS = srgb("#efe4c8")
GOLD = srgb("#e8b340")
GOLD_DARK = srgb("#c08a25")

merged = bmesh.new()
colors = merged.loops.layers.color.new("Col")


def add(bm, color):
    """Moves a piece into the merged mesh, flat-colored."""
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    vmap = {v: merged.verts.new(v.co) for v in bm.verts}
    for f in bm.faces:
        nf = merged.faces.new([vmap[v] for v in f.verts])
        for loop in nf.loops:
            loop[colors] = (*color, 1)
    bm.free()


def box(center, size, color, angle=0.0, bevel=0.0):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=1, affect="EDGES", clamp_overlap=True)
    bmesh.ops.translate(bm, vec=Vector(center), verts=bm.verts)
    bmesh.ops.rotate(bm, cent=Vector((0, 0, 0)), matrix=Matrix.Rotation(angle, 3, "Z"), verts=bm.verts)
    add(bm, color)


def cylinder(z, radius, height, color, segments=12, top_radius=None):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segments, radius1=radius,
                          radius2=radius if top_radius is None else top_radius, depth=height)
    bmesh.ops.translate(bm, vec=Vector((0, 0, z + height / 2)), verts=bm.verts)
    add(bm, color)


# --- Sails (along +X, then turned by 90 degrees) -------------------------------------------------------------------
# As on the board: no frame. A heavy spar, five bars sticking out on ONE side of it (the same side on every sail, so
# the four turn as a pinwheel), and between the bars a sagging canvas, fixed along the spar and on the bars, its outer
# edge free and cut in a soft curve.
SAIL_Z = 0.07       # height of the spars' axis above the origin
SPAR = 0.07         # spar section
INNER = 0.34        # first bar, from the axis
OUTER = 1.06        # last bar
REACH = 0.36        # how far the bars stick out from the spar's axis
BARS = 5
BAR = 0.034
SAG = 0.035         # how deep the canvas hangs between the bars
SCALLOP = 0.05      # how far its outer edge is cut in between the bars


def canvas_cell(x0, x1, angle):
    """One canvas sheet between two bars: a small grid, hanging lower away from the spar and between the bars."""
    bm = bmesh.new()
    nu, nv = 5, 3
    y0 = SPAR / 2
    grid = []
    for i in range(nu + 1):
        s = i / nu
        row = []
        for j in range(nv + 1):
            t = j / nv
            edge = REACH - 0.02 - SCALLOP * math.sin(math.pi * s)
            y = y0 + (edge - y0) * t
            z = SAIL_Z - 0.012 - SAG * math.sin(math.pi * s) * (0.35 + 0.65 * t)
            row.append(bm.verts.new((x0 + (x1 - x0) * s, y, z)))
        grid.append(row)
    for i in range(nu):
        for j in range(nv):
            bm.faces.new([grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]])
    bmesh.ops.rotate(bm, cent=Vector((0, 0, 0)), matrix=Matrix.Rotation(angle, 3, "Z"), verts=bm.verts)
    # Face the sky (read from above).
    for f in bm.faces:
        f.normal_update()
        if f.normal.z < 0:
            f.normal_flip()
    vmap = {v: merged.verts.new(v.co) for v in bm.verts}
    for f in bm.faces:
        nf = merged.faces.new([vmap[v] for v in f.verts])
        for loop in nf.loops:
            loop[colors] = (*CANVAS, 1)
    bm.free()


for k in range(4):
    a = k * math.pi / 2
    box(((0.06 + 1.14) / 2, 0, SAIL_Z), (1.14 - 0.06, SPAR, SPAR), WOOD, a, 0.01)
    xs = [INNER + (OUTER - INNER) * i / (BARS - 1) for i in range(BARS)]
    for x in xs:
        box((x, REACH / 2, SAIL_Z + 0.012), (BAR, REACH, BAR), WOOD_DARK, a, 0.005)
    for x0, x1 in zip(xs, xs[1:]):
        canvas_cell(x0 + BAR / 2, x1 - BAR / 2, a)

# --- Hub, mast and sun -----------------------------------------------------------------------------------------------
cylinder(0.0, 0.12, 0.11, GOLD_DARK, 16)
cylinder(0.11, 0.09, 0.03, GOLD, 16, 0.07)
cylinder(0.14, 0.028, 0.26, GOLD_DARK, 8)
SUN_Z = 0.4
# Sun: a flat disc with eight triangular rays, lying flat (read from above), slightly domed on top.
cylinder(SUN_Z, 0.1, 0.04, GOLD, 16)
cylinder(SUN_Z + 0.04, 0.1, 0.025, GOLD, 16, 0.06)
for k in range(8):
    a = k * math.pi / 4
    bm = bmesh.new()
    tip, base, half, h = 0.21, 0.08, 0.045, 0.03
    pts = [(base, -half, SUN_Z + 0.005), (tip, 0, SUN_Z + 0.005), (base, half, SUN_Z + 0.005)]
    bottom = [bm.verts.new(p) for p in pts]
    top = [bm.verts.new((p[0], p[1], p[2] + h)) for p in pts]
    bm.faces.new(bottom[::-1])
    bm.faces.new(top)
    for i in range(3):
        j = (i + 1) % 3
        bm.faces.new([bottom[i], bottom[j], top[j], top[i]])
    bmesh.ops.rotate(bm, cent=Vector((0, 0, 0)), matrix=Matrix.Rotation(a, 3, "Z"), verts=bm.verts)
    add(bm, GOLD if k % 2 == 0 else GOLD_DARK)

mesh = bpy.data.meshes.new("Gardien_Aube_Sails")
merged.to_mesh(mesh)
merged.free()
mesh.color_attributes.active_color = mesh.color_attributes["Col"]
mesh.color_attributes.render_color_index = mesh.color_attributes.find("Col")
sails = bpy.data.objects.new("Gardien_Aube_Sails", mesh)
bpy.context.scene.collection.objects.link(sails)

material = bpy.data.materials.new("Pales")
material.use_nodes = True
nodes = material.node_tree.nodes
principled = nodes.get("Principled BSDF")
principled.inputs["Roughness"].default_value = 0.85
attribute = nodes.new("ShaderNodeVertexColor")
attribute.layer_name = "Col"
material.node_tree.links.new(attribute.outputs["Color"], principled.inputs["Base Color"])
mesh.materials.append(material)

print("TRIS", sum(len(p.vertices) - 2 for p in mesh.polygons))
bpy.ops.object.select_all(action="DESELECT")
sails.select_set(True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=True, export_animations=False,
                          export_vertex_color="ACTIVE", export_all_vertex_colors=False)

if PREVIEW:
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x, scene.render.resolution_y = 800, 800
    world = bpy.data.worlds.new("w")
    world.color = (0.85, 0.85, 0.85)
    scene.world = world
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 3.5
    sun.rotation_euler = (math.radians(40), math.radians(10), math.radians(-30))
    scene.collection.objects.link(sun)
    camera = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    camera.data.type = "ORTHO"
    camera.data.ortho_scale = 2.6
    scene.collection.objects.link(camera)
    scene.camera = camera
    camera.location = (2.6, -2.6, 2.4)
    camera.rotation_euler = (math.radians(58), 0, math.radians(45))
    scene.render.filepath = PREVIEW
    bpy.ops.render.render(write_still=True)
