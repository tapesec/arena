# Structure pieces of the 3v3 sky arena (a small amphitheatre), modelled to exact sizes so that they join: tiered
# seating, walls, pillar, starting pen and its grille. One .glb per piece in assets-source/arena-kit/ (not versioned);
# scripts/prepare-map-lab.mjs then gathers them in the "arena-kit" decor library of the map editor.
# Usage: /Applications/Blender.app/Contents/MacOS/Blender -b --python scripts/build-arena-kit.py
#
# The arena is a "stadium": two straight sides joined by two half circles, so one curved piece and one straight piece
# of each kind go all the way round. Radii (m, from the center of a half circle): the sand ends at TRACK, where the
# track wall stands; the seating starts behind it, and the outer wall closes it.
# Piece frame (Blender, z up): x along the piece, +y outwards (away from the sand), origin on the ground in the middle
# of the inner edge. Sizes here must stay in step with scripts/layout-arena3v3.mts, which places the pieces.
import math
import os
import random
import bmesh
import bpy
from mathutils import Vector
from mathutils.geometry import tessellate_polygon

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "assets-source", "arena-kit")

TRACK = 12.0  # radius of the sand at the ends
TRACK_WALL = 0.4  # thickness of the wall around the sand
ROWS = 4
TREAD = 0.9  # depth of a row: room for a seated spectator
RISE = 0.5
FIRST_ROW = 1.6  # height of the first row: a podium above the sand
TRACK_WALL_HEIGHT = FIRST_ROW + 0.4
# The wall stays taller at the gates of the long sides and at the starting pens, which stand out above the rest.
GATE_HEIGHT = 3.0
OUTER_WALL = 0.6
SEGMENT = math.radians(15)  # a curved piece: 12 per half circle
STRAIGHT = 2.5  # length of a straight piece
SEATS = TRACK + TRACK_WALL  # inner radius of the seating
OUTER = SEATS + ROWS * TREAD  # inner radius of the outer wall
TOP_ROW = FIRST_ROW + (ROWS - 1) * RISE
PEN_ANGLE = math.radians(30)  # a starting pen takes the place of two curved pieces
PEN_WALL = 0.5
PEN_HEIGHT = GATE_HEIGHT + 0.18  # as high as the gates, coping included
GRILLE_HEIGHT = 2.7  # the portcullis that closes a pen
GRILLE_LIFT = 2.2  # how far up it is hauled: keep in step with "lift" in the map (scripts/layout-arena3v3.mts)
GRILLE_CAP = GRILLE_HEIGHT + GRILLE_LIFT + 0.15  # underside of the beam its chains go into
# Great trapdoor in the middle of the sand (sizes for a piece at scale 1; the map lays it at 1.5): its opening, the
# depth of the pit, and its stairs.
TRAP_LENGTH = 6.0
TRAP_WIDTH = 3.2
TRAP_DEPTH = 4.0
TRAP_STEPS = 20
TRAP_TREAD = 0.3

# Materials: the stone ones share one painted texture of dressed blocks (see stone_texture), multiplied by this color.
COLORS = {
    "stone_light": (1.0, 1.0, 1.0),
    "stone": (0.84, 0.82, 0.80),
    "stone_dark": (0.62, 0.60, 0.60),
    "iron": (0.17, 0.17, 0.20),
    # The slabs of the aisle steps: their own texture of smooth stone, dusty and dirty (see slab_texture).
    "slab": (1.0, 1.0, 1.0),
    "slab_dark": (0.80, 0.78, 0.76),
    # The planks of the great trapdoor, in two tones: a texture of wood grain (see wood_texture).
    "plank": tuple(c**2.2 for c in (0.50, 0.36, 0.23)),
    "plank_dark": tuple(c**2.2 for c in (0.41, 0.29, 0.19)),
    # The stone of its pit as it sinks into the dark: a texture that goes from pale stone to black (see
    # fade_texture), read down with the depth.
    "pit_fade": (1.0, 1.0, 1.0),
}
# Plain materials (no texture), as colors seen on screen: the smooth stone of the pillars, in the shade of the blocks,
# its engraved lines, and the metal of the emblems (gold for Dawn, silver for Dusk).
PLAIN = {
    "smooth": (0.82, 0.78, 0.70),
    "smooth_dark": (0.62, 0.58, 0.52),
    "engraved": (0.50, 0.46, 0.41),
    "gold": (0.96, 0.74, 0.26),
    "silver": (0.84, 0.87, 0.95),
    # Deeper tones of the two metals, for the edges and hollows of the great statues.
    "gold_dark": (0.76, 0.52, 0.14),
    "silver_dark": (0.60, 0.65, 0.80),
    # Awnings: cloths of the two camps (white and gold for Dawn, purple and blue for Dusk) and the wood of their poles.
    "cloth_white": (0.96, 0.94, 0.88),
    "cloth_gold": (0.93, 0.72, 0.30),
    "cloth_black": (0.10, 0.10, 0.11),
    "cloth_purple": (0.50, 0.28, 0.66),
    "cloth_blue": (0.30, 0.33, 0.68),
    "wood": (0.40, 0.28, 0.18),
    # Braziers: the coals and their embers, and the slate of the bowls of Dusk (they are not tinted on the
    # map, to keep the color of their flame).
    "coal": (0.13, 0.10, 0.10),
    "ember": (0.95, 0.38, 0.10),
    "ember_violet": (0.55, 0.30, 0.90),
    "slate": (0.46, 0.43, 0.60),
    "slate_dark": (0.33, 0.31, 0.45),
    # The dark of a passage behind a grille.
    "void": (0.06, 0.06, 0.08),
}

# The texture holds BLOCKS blocks by COURSES courses; a course is COURSE m high, a block about BLOCK m long.
BLOCKS = 4
COURSES = 8
COURSE = 0.5
BLOCK = 1.0
TEXTURE = 512


# Old dressed stone, painted flat: courses of blocks of uneven lengths, joints that waver and lean instead of running
# straight, corners worn round (some chipped), each block its own shade of pale warm stone with stains, a light edge
# above and to the left and a dark one below and to the right (chiselled look), a little grain. It tiles both ways.
# joint: shade of the joints. The walls are darker than the level surfaces (their material multiplies the texture, and
# they get less light), so they take a texture with paler joints: on screen both read the same.
def stone_texture(name="arena_stone", joint=0.62):
    found = bpy.data.images.get(name)
    if found:
        return found
    rng = random.Random(11)
    size = TEXTURE
    height = size // COURSES
    tau = 2 * math.pi

    # A wavering line: a few sine waves that close over half the texture, so that the bed joints of a piece two
    # blocks long (a straight one) meet those of its neighbours at both ends.
    def waver(amplitude):
        waves = [(rng.uniform(0.3, 1) * amplitude, rng.choice([2, 4]), rng.uniform(0, tau)) for _ in range(3)]
        return [sum(a * math.sin(tau * f * x / size + p) for a, f, p in waves) / 1.6 for x in range(size)]

    # Bed joints: where each course starts, column by column.
    beds = [waver(3.2) for _ in range(COURSES)]
    # Blocks of each course: uneven lengths, their upright joints leaning a little, each with its shade, its warmth,
    # how round its corners are worn and the width of its joints.
    courses = []
    for course in range(COURSES):
        cuts = [(i + (0.5 if course % 2 else 0) + rng.uniform(-0.22, 0.22)) * size / BLOCKS for i in range(BLOCKS)]
        blocks = []
        for i, cut in enumerate(cuts):
            weathered = rng.random() < 0.18
            blocks.append(
                {
                    "left": cut,
                    "right": cuts[(i + 1) % BLOCKS] + (size if i == BLOCKS - 1 else 0),
                    "lean_left": rng.uniform(-4, 4),
                    "shade": rng.uniform(0.72, 0.84) if weathered else rng.uniform(0.88, 1.08),
                    "warm": rng.uniform(-0.035, 0.04),
                    "round": rng.choice([5, 7, 9, 9, 12, 18]),
                    "joint": rng.uniform(1.6, 3.4),
                    "stain": (rng.uniform(0, size), rng.uniform(0, height), rng.uniform(14, 40), rng.uniform(-0.1, 0.06)),
                }
            )
        for i, block in enumerate(blocks):
            block["lean_right"] = blocks[(i + 1) % BLOCKS]["lean_left"]
        courses.append(blocks)

    pixels = [0.0] * (size * size * 4)
    for y in range(size):
        for x in range(size):
            # The course this pixel is in: bed joints waver, so look around the nominal one.
            course = y // height
            if y - course * height < beds[course][x]:
                course -= 1
            elif y - (course + 1) * height >= beds[(course + 1) % COURSES][x]:
                course += 1
            below = y - (course * height + beds[course % COURSES][x])
            above = (course + 1) * height + beds[(course + 1) % COURSES][x] - y
            lean = below / height - 0.5
            for block in courses[course % COURSES]:
                # The texture wraps: try the block here and one turn away.
                for turn in (0, -size, size):
                    left = x - (block["left"] + turn + block["lean_left"] * lean)
                    right = block["right"] + turn + block["lean_right"] * lean - x
                    if left >= 0 and right > 0:
                        break
                else:
                    continue
                break
            # Distance to the edge of the block, its corners rounded.
            r = block["round"]
            dx = min(left, right)
            dy = min(below, above)
            edge = r - math.hypot(r - dx, r - dy) if dx < r and dy < r else min(dx, dy)
            shade = block["shade"]
            sx, sy, radius, depth = block["stain"]
            spot = math.hypot(left - sx % max(1.0, left + right), below - sy)
            if spot < radius:
                shade *= 1 + depth * (1 - spot / radius)
            if edge < block["joint"]:
                shade = joint + rng.uniform(-0.03, 0.03)
            elif edge < block["joint"] + 3.5:
                lit = above < below and above <= dx or left < right and left <= dy
                shade *= 1.07 if lit else 0.85
            shade *= 1 + rng.uniform(-0.03, 0.03)
            i = (y * size + x) * 4
            pixels[i] = min(1.0, 0.80 * shade + block["warm"])
            pixels[i + 1] = min(1.0, 0.76 * shade)
            pixels[i + 2] = min(1.0, 0.68 * shade - block["warm"])
            pixels[i + 3] = 1.0
    image = bpy.data.images.new(name, size, size)
    image.pixels = pixels
    image.filepath_raw = os.path.join(OUT, name + ".png")
    image.file_format = "PNG"
    image.save()
    return image


# Smooth stone that has been walked on, painted flat: pale stone with broad stains of grime, drifts of sand-colored
# dust, fine streaks and specks. It tiles both ways (4 m a side on the pieces).
def slab_texture():
    found = bpy.data.images.get("arena_slab")
    if found:
        return found
    rng = random.Random(23)
    size = 256

    # Smooth noise that wraps: random values on a grid of "cells" a side.
    def layer(cells):
        grid = [[rng.random() for _ in range(cells)] for _ in range(cells)]

        def at(x, y):
            fx, fy = x * cells / size, y * cells / size
            ix, iy = int(fx), int(fy)
            tx, ty = fx - ix, fy - iy
            tx, ty = tx * tx * (3 - 2 * tx), ty * ty * (3 - 2 * ty)
            a, b = grid[iy % cells][ix % cells], grid[iy % cells][(ix + 1) % cells]
            c, d = grid[(iy + 1) % cells][ix % cells], grid[(iy + 1) % cells][(ix + 1) % cells]
            return (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty

        return at

    grime = [layer(3), layer(7), layer(16)]
    dust = [layer(4), layer(9)]
    fine = layer(48)
    pixels = [0.0] * (size * size * 4)
    for y in range(size):
        for x in range(size):
            dirt = grime[0](x, y) * 0.55 + grime[1](x, y) * 0.3 + grime[2](x, y) * 0.15
            sand = dust[0](x, y) * 0.6 + dust[1](x, y) * 0.4
            # Stains where the grime noise is high, dust where the other is.
            dirty = max(0.0, min(1.0, (dirt - 0.56) * 4.5))
            dusty = max(0.0, min(1.0, (sand - 0.5) * 4.0)) * (1 - dirty * 0.6)
            r, g, b = 0.82, 0.78, 0.70
            r, g, b = r * (1 - 0.17 * dirty), g * (1 - 0.18 * dirty), b * (1 - 0.18 * dirty)
            r, g, b = r + (0.87 - r) * 0.55 * dusty, g + (0.76 - g) * 0.55 * dusty, b + (0.56 - b) * 0.55 * dusty
            grain = 1 + (fine(x, y) - 0.5) * 0.10 + rng.uniform(-0.03, 0.03)
            if rng.random() < 0.004:
                grain *= 0.72
            i = (y * size + x) * 4
            pixels[i], pixels[i + 1], pixels[i + 2], pixels[i + 3] = min(1.0, r * grain), min(1.0, g * grain), min(1.0, b * grain), 1.0
    image = bpy.data.images.new("arena_slab", size, size)
    image.pixels = pixels
    image.filepath_raw = os.path.join(OUT, "arena_slab.png")
    image.file_format = "PNG"
    image.save()
    return image


# Old planks, painted flat: the grain runs along the plank (the width of the texture) in long streaks of uneven
# shade, with thin dark veins, a few knots and scratches. Pale, to be multiplied by the color of each plank.
def wood_texture():
    found = bpy.data.images.get("arena_wood")
    if found:
        return found
    rng = random.Random(41)
    width, height = 256, 256

    # Smooth noise that wraps, stretched: "along" cells over the width, "across" over the height.
    def layer(along, across):
        grid = [[rng.random() for _ in range(along)] for _ in range(across)]

        def at(x, y):
            fx, fy = x * along / width, y * across / height
            ix, iy = int(fx), int(fy)
            tx, ty = fx - ix, fy - iy
            tx = tx * tx * (3 - 2 * tx)
            a, b = grid[iy % across][ix % along], grid[iy % across][(ix + 1) % along]
            c, d = grid[(iy + 1) % across][ix % along], grid[(iy + 1) % across][(ix + 1) % along]
            return (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty

        return at

    streaks, veins, wear = layer(5, 70), layer(9, 128), layer(6, 9)
    knots = [(rng.uniform(0, width), rng.uniform(0, height), rng.uniform(5, 9)) for _ in range(9)]
    pixels = [0.0] * (width * height * 4)
    for y in range(height):
        for x in range(width):
            shade = 0.84 + (streaks(x, y) - 0.5) * 0.42 + (wear(x, y) - 0.5) * 0.16
            vein = veins(x, y)
            if vein > 0.7:
                shade *= 1 - min(1.0, (vein - 0.7) * 5) * 0.3
            for kx, ky, radius in knots:
                # Knots: dark ovals stretched along the grain, wrapped around the texture.
                dx = min(abs(x - kx), width - abs(x - kx)) / (radius * 2.2)
                dy = min(abs(y - ky), height - abs(y - ky)) / radius
                d = dx * dx + dy * dy
                if d < 1:
                    shade *= 0.55 + 0.45 * d
            shade *= 1 + rng.uniform(-0.035, 0.035)
            shade = max(0.0, min(1.0, shade))
            i = (y * width + x) * 4
            pixels[i], pixels[i + 1], pixels[i + 2], pixels[i + 3] = shade, shade * 0.99, shade * 0.96, 1.0
    image = bpy.data.images.new("arena_wood", width, height)
    image.pixels = pixels
    image.filepath_raw = os.path.join(OUT, "arena_wood.png")
    image.file_format = "PNG"
    image.save()
    return image


# Stone that sinks into the dark, from pale (top of the texture) to black (bottom), without a step.
FADE_TOP = (0.80, 0.76, 0.69)
FADE_BOTTOM = (0.06, 0.06, 0.08)
FADE_MARGIN = 0.08


def fade_texture():
    found = bpy.data.images.get("arena_fade")
    if found:
        return found
    width, height = 4, 256
    pixels = [0.0] * (width * height * 4)
    for y in range(height):
        # The two ends are held over a margin: the texture repeats, and from afar one end would bleed into the other.
        t = max(0.0, min(1.0, (1 - y / (height - 1) - FADE_MARGIN) / (1 - 2 * FADE_MARGIN)))
        color = [a + (b - a) * t for a, b in zip(FADE_TOP, FADE_BOTTOM)]
        for x in range(width):
            i = (y * width + x) * 4
            pixels[i : i + 4] = [*color, 1.0]
    image = bpy.data.images.new("arena_fade", width, height)
    image.pixels = pixels
    image.filepath_raw = os.path.join(OUT, "arena_fade.png")
    image.file_format = "PNG"
    image.save()
    return image


def material(name):
    found = bpy.data.materials.get(name)
    if found:
        return found
    created = bpy.data.materials.new(name)
    created.use_nodes = True
    tree = created.node_tree
    shader = tree.nodes["Principled BSDF"]
    if name in PLAIN:
        # Screen colors to the linear ones the shader takes.
        shader.inputs["Base Color"].default_value = (*[c**2.2 for c in PLAIN[name]], 1)
        metal = name in ("gold", "silver", "gold_dark", "silver_dark")
        if name.startswith("flame") or name.startswith("ember"):
            # The fire glows by itself.
            shader.inputs["Emission Color"].default_value = (*[c**2.2 for c in PLAIN[name]], 1)
            shader.inputs["Emission Strength"].default_value = 1.0
        shader.inputs["Roughness"].default_value = 0.45 if metal else 1.0
        shader.inputs["Metallic"].default_value = 0.5 if metal else 0.0
        return created
    r, g, b = COLORS[name]
    shader.inputs["Roughness"].default_value = 0.6 if name == "iron" else 1.0
    shader.inputs["Metallic"].default_value = 0.4 if name == "iron" else 0.0
    if name == "iron":
        shader.inputs["Base Color"].default_value = (r, g, b, 1)
        return created
    texture = tree.nodes.new("ShaderNodeTexImage")
    texture.image = wood_texture() if name.startswith("plank") else fade_texture() if name == "pit_fade" else slab_texture() if name.startswith("slab") else stone_texture() if name == "stone_light" else stone_texture("arena_stone_wall", 0.84)
    tint = tree.nodes.new("ShaderNodeMix")
    tint.data_type = "RGBA"
    tint.blend_type = "MULTIPLY"
    tint.inputs["Factor"].default_value = 1.0
    tree.links.new(texture.outputs["Color"], tint.inputs["A"])
    tint.inputs["B"].default_value = (r, g, b, 1)
    tree.links.new(tint.outputs["Result"], shader.inputs["Base Color"])
    return created


class Piece:
    def __init__(self, name):
        self.name = name
        self.bm = bmesh.new()
        self.uv = self.bm.loops.layers.uv.new("UVMap")
        self.slots = []
        # Where the piece turns around, when it does (see object).
        self.origin = None

    def slot(self, name):
        if name not in self.slots:
            self.slots.append(name)
        return self.slots.index(name)

    # uvs: one (blocks along, courses up) per point; absent: the blocks follow the face (see project).
    def face(self, points, mat, uvs=None):
        verts = [self.bm.verts.new(p) for p in points]
        face = self.bm.faces.new(verts)
        face.material_index = self.slot(mat)
        for loop, (u, v) in zip(face.loops, uvs or project(points)):
            loop[self.uv].uv = (u / BLOCKS, v / COURSES)
        return face

    # Polygon (possibly concave) as triangles.
    def cap(self, points, mat, flip=False):
        uvs = project(points)
        for tri in tessellate_polygon([[Vector(p) for p in points]]):
            order = [points[i] for i in tri]
            mapped = [uvs[i] for i in tri]
            self.face(order[::-1] if flip else order, mat, mapped[::-1] if flip else mapped)

    # Cross-section (points (r, z): r outwards from the inner edge, z up) swept along
    # stations (functions placing (r, z) in space); level faces take "top", the others "side".
    def sweep(self, profile, stations, top="stone_light", side="stone"):
        rings = [[place(r, z) for r, z in profile] for place, _ in stations]
        count = len(profile)
        # Blocks along the piece: a whole number of them from end to end, so that the courses of two pieces meet.
        # Up a wall, the courses follow the height; on a level surface, they follow the depth.
        for (a, b), ((_, start), (_, end)) in zip(zip(rings, rings[1:]), zip(stations, stations[1:])):
            for i in range(count):
                j = (i + 1) % count
                # Level and above the ground: a surface one sits or walks on.
                level = abs(profile[j][1] - profile[i][1]) < 1e-6
                up = level and profile[i][1] > 0
                vi, vj = (profile[i][0] / COURSE, profile[j][0] / COURSE) if level else (profile[i][1] / COURSE, profile[j][1] / COURSE)
                self.face([a[i], a[j], b[j], b[i]], top if up else side, [(start, vi), (start, vj), (end, vj), (end, vi)])
        self.cap(rings[0], side, flip=True)
        self.cap(rings[-1], side)

    # Upright prism over a plan polygon (points (x, y), counter-clockwise seen from above).
    def prism(self, plan, bottom, height, top="stone_light", side="stone"):
        low = [(x, y, bottom) for x, y in plan]
        high = [(x, y, bottom + height) for x, y in plan]
        for i in range(len(plan)):
            j = (i + 1) % len(plan)
            self.face([low[i], low[j], high[j], high[i]], side)
        self.cap(high, top)
        self.cap(low, side, flip=True)

    def box(self, x, y, z, width, depth, height, top="stone_light", side="stone"):
        w, d = width / 2, depth / 2
        self.prism([(x - w, y - d), (x + w, y - d), (x + w, y + d), (x - w, y + d)], z, height, top, side)

    # Thin plate on a side of a square shaft (side: 0 to 3, the shaft half as wide as "half"): its outline (points
    # (across, up)) raised by "depth" from the side. An engraving or an inlaid emblem.
    def plate(self, side, half, outline, depth, mat):
        angle = side * math.pi / 2
        normal = (math.cos(angle), math.sin(angle))
        across = (-math.sin(angle), math.cos(angle))

        def at(u, w, out):
            return (normal[0] * (half + out) + across[0] * u, normal[1] * (half + out) + across[1] * u, w)

        front = [at(u, w, depth) for u, w in outline]
        back = [at(u, w, -0.01) for u, w in outline]
        self.cap(front, mat)
        self.cap(back, mat, flip=True)
        for i in range(len(outline)):
            j = (i + 1) % len(outline)
            self.face([back[i], back[j], front[j], front[i]], mat)

    # Rod along x (a cylinder of a few sides), from x0 to x1 around (y, z).
    def rod(self, x0, x1, y, z, radius, mat, sides=8):
        ring = [(y + radius * math.cos(2 * math.pi * i / sides), z + radius * math.sin(2 * math.pi * i / sides)) for i in range(sides)]
        for i in range(sides):
            (ya, za), (yb, zb) = ring[i], ring[(i + 1) % sides]
            self.face([(x0, ya, za), (x0, yb, zb), (x1, yb, zb), (x1, ya, za)], mat)
        self.cap([(x0, y, z) for y, z in ring], mat)
        self.cap([(x1, y, z) for y, z in ring], mat, flip=True)

    def object(self):
        self.bm.normal_update()
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces[:])
        # A part that turns is saved around its own origin, so that the game only has to rotate it.
        if self.origin:
            bmesh.ops.translate(self.bm, verts=self.bm.verts[:], vec=[-c for c in self.origin])
        mesh = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(mesh)
        self.bm.free()
        for name in self.slots:
            mesh.materials.append(material(name))
        obj = bpy.data.objects.new(self.name, mesh)
        if self.origin:
            obj.location = self.origin
        bpy.context.scene.collection.objects.link(obj)
        return obj

    # parts: other pieces saved in the same file, each as a mesh of its own (the game may then hide one of them).
    def save(self, parts=()):
        objects = [piece.object() for piece in (self, *parts)]
        bpy.ops.object.select_all(action="DESELECT")
        for obj in objects:
            obj.select_set(True)
        bpy.context.view_layer.objects.active = objects[0]
        bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, f"{self.name}.glb"), use_selection=True, export_apply=True, export_yup=True)
        for obj in objects:
            bpy.data.objects.remove(obj)


# Blocks of the texture on a flat face, from its own axes: along its most horizontal edge, and up (a wall) or across
# (a level face).
def project(points):
    vectors = [Vector(p) for p in points]
    normal = Vector((0, 0, 0))
    for i in range(len(vectors)):
        normal += vectors[i].cross(vectors[(i + 1) % len(vectors)])
    if abs(normal.z) > 0.7 * normal.length:
        return [(v.x / BLOCK, v.y / COURSE) for v in vectors]
    along = Vector((-normal.y, normal.x, 0)).normalized()
    return [(v.dot(along) / BLOCK, v.z / COURSE) for v in vectors]


# Stations of a piece: where its cross-section stands, and how many blocks of the texture lie before it.
# Curved piece whose inner edge is at this radius: the arc is centered on the piece, split in steps. origin: radius
# where the origin of the piece stands (its own inner edge by default).
def arc(radius, angle=SEGMENT, steps=3, origin=None):
    # A whole number of turns of the texture (BLOCKS blocks, of uneven lengths), so that the stones of two pieces
    # side by side meet at their joint.
    blocks = max(1, round(radius * angle / BLOCK / BLOCKS)) * BLOCKS
    origin = radius if origin is None else origin

    def station(theta):
        return lambda r, z: ((radius + r) * math.sin(theta), (radius + r) * math.cos(theta) - origin, z)

    return [(station(-angle / 2 + angle * i / steps), blocks * i / steps) for i in range(steps + 1)]


# Straight piece: half a turn of the texture. Two of them stand side by side on a long side of the arena: the first
# takes the first half (start 0), the second (the "_B" pieces) the other (start BLOCKS / 2), and the stones meet.
def straight(length=STRAIGHT, start=0):
    blocks = BLOCKS / 2
    return [(lambda r, z, x=x: (x, r, z), start + blocks * i) for i, x in enumerate((-length / 2, length / 2))]


# Rows of seats, as steps, on a solid base.
def seating_profile():
    points = [(0, 0)]
    for row in range(ROWS):
        height = FIRST_ROW + row * RISE
        points += [(row * TREAD, height), ((row + 1) * TREAD, height)]
    points.append((ROWS * TREAD, 0))
    return points[::-1]


# Wall with a coping that overhangs a little.
def wall_profile(thickness, height, coping=0.18, overhang=0.06):
    return [
        (0, 0),
        (thickness, 0),
        (thickness, height),
        (thickness + overhang, height),
        (thickness + overhang, height + coping),
        (-overhang, height + coping),
        (-overhang, height),
        (0, height),
    ]


def build():
    os.makedirs(OUT, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)

    track_wall = wall_profile(TRACK_WALL, TRACK_WALL_HEIGHT)
    outer_wall = wall_profile(OUTER_WALL, TOP_ROW + 1.0)
    for name, profile, radius in [
        ("Mur_Piste", track_wall, TRACK),
        ("Gradin", seating_profile(), SEATS),
        ("Mur_Exterieur", outer_wall, OUTER),
    ]:
        curved = Piece(f"{name}_Courbe")
        curved.sweep(profile, arc(radius))
        curved.save()
        for suffix, start in [("", 0), ("_B", BLOCKS / 2)]:
            flat = Piece(f"{name}_Droit{suffix}")
            flat.sweep(profile, straight(start=start))
            flat.save()

    # Arcade: a tall stretch of wall standing on the outer wall, pierced by one wide arched opening between two piers,
    # under a cornice. Same origin as the outer wall it stands on, so it is placed exactly like it. Awnings hang from it.
    wall_top = TOP_ROW + 1.0
    pier, spring, rise, above = 0.55, 1.8, 0.9, 0.6
    arcade_top = wall_top + spring + rise + above
    for name, length, at in [
        ("Arcade_Courbe", (OUTER + OUTER_WALL / 2) * SEGMENT, lambda s, r, z: ((OUTER + r) * math.sin((s - 0.5) * SEGMENT), (OUTER + r) * math.cos((s - 0.5) * SEGMENT) - OUTER, z)),
        ("Arcade_Droite", STRAIGHT, lambda s, r, z: ((s - 0.5) * STRAIGHT, r, z)),
    ]:
        arcade = Piece(name)
        blocks = BLOCKS if name == "Arcade_Courbe" else BLOCKS / 2
        edge = pier / length
        # Strips along the piece: (position, height of the underside) at each cut; 0 under a pier.
        cuts = [(0.0, 0.0), (edge, 0.0)]
        steps = 10
        for i in range(steps + 1):
            t = -1 + 2 * i / steps
            cuts.append((edge + (1 - 2 * edge) * i / steps, spring + rise * math.sqrt(max(0.0, 1 - t * t))))
        cuts += [(1 - edge, 0.0), (1.0, 0.0)]
        inner, outer = 0.0, OUTER_WALL

        # flip: the face is listed the other way round (it must turn counterclockwise seen from outside).
        def quad(points, mat, uvs, flip=False):
            arcade.face([at(*p) for p in (points[::-1] if flip else points)], mat, uvs[::-1] if flip else uvs)

        for (s0, low0), (s1, low1) in zip(cuts, cuts[1:]):
            u0, u1 = s0 * blocks, s1 * blocks
            if s1 - s0 < 1e-9:
                # Jamb of the opening: an upright face across the wall.
                low, high = wall_top + min(low0, low1), wall_top + max(low0, low1)
                quad([(s0, inner, low), (s0, outer, low), (s0, outer, high), (s0, inner, high)], "stone_dark", [(0, low / COURSE), (outer / BLOCK, low / COURSE), (outer / BLOCK, high / COURSE), (0, high / COURSE)], low1 < low0)
                continue
            z0, z1 = wall_top + low0, wall_top + low1
            for r in (inner, outer):
                quad([(s0, r, z0), (s1, r, z1), (s1, r, arcade_top), (s0, r, arcade_top)], "stone", [(u0, z0 / COURSE), (u1, z1 / COURSE), (u1, arcade_top / COURSE), (u0, arcade_top / COURSE)], r == outer)
            if low0 > 0 or low1 > 0:
                # Underside of the arch.
                quad([(s0, inner, z0), (s0, outer, z0), (s1, outer, z1), (s1, inner, z1)], "stone_dark", [(u0, 0), (u0, outer / COURSE), (u1, outer / COURSE), (u1, 0)])
            # Cornice: a band wider than the wall.
            lip, band = 0.1, 0.3
            for r in (inner - lip, outer + lip):
                quad([(s0, r, arcade_top), (s1, r, arcade_top), (s1, r, arcade_top + band), (s0, r, arcade_top + band)], "stone_dark", [(u0, 0), (u1, 0), (u1, band / COURSE), (u0, band / COURSE)], r > inner)
            for z, mat in ((arcade_top, "stone_dark"), (arcade_top + band, "stone_light")):
                quad([(s0, inner - lip, z), (s1, inner - lip, z), (s1, outer + lip, z), (s0, outer + lip, z)], mat, [(u0, 0), (u1, 0), (u1, (outer + 2 * lip) / COURSE), (u0, (outer + 2 * lip) / COURSE)], z == arcade_top)
        # Ends of the piece (seen where the arcade stops).
        for s in (0.0, 1.0):
            quad([(s, inner, wall_top), (s, outer, wall_top), (s, outer, arcade_top), (s, inner, arcade_top)], "stone", [(0, wall_top / COURSE), (outer / BLOCK, wall_top / COURSE), (outer / BLOCK, arcade_top / COURSE), (0, arcade_top / COURSE)], s == 0.0)
            quad([(s, inner - 0.1, arcade_top), (s, outer + 0.1, arcade_top), (s, outer + 0.1, arcade_top + 0.3), (s, inner - 0.1, arcade_top + 0.3)], "stone_dark", [(0, 0), (0.8, 0), (0.8, 0.6), (0, 0.6)], s == 0.0)
        arcade.save()

    # Gate under the seating, in the wall around the sand on a long side: a wide arched opening closed by an iron
    # grille, dark behind. It comes as two halves (the arena is cut in two camps in the middle of its long sides, each
    # half takes the tint of its own): A has the opening at its +x end, B at its -x end. Each stands in for a straight
    # piece of the wall around the sand.
    spring, rise, pier = 1.5, 1.0, STRAIGHT - 1.6
    coping, lip = 0.18, 0.06
    # Around the opening, as a gateway: a raised arch of smooth stone with its keystone, and a pillar standing forward
    # of the wall at the outer side of each half, ringed with the metal of its camp and bearing its emblem (a brazier
    # goes on top).
    # The same gate pierces the outer wall (Porte_Exterieure), seen from outside: no pillars of its own (it stands
    # between two of the tall pillars), its face on the outer side of the wall.
    outer_top = TOP_ROW + 1.0
    for name, mirrored, metal, thickness, top, outer in [
        ("Porte_Piste_A_Aube", False, "gold", TRACK_WALL, GATE_HEIGHT, False),
        ("Porte_Piste_B_Aube", True, "gold", TRACK_WALL, GATE_HEIGHT, False),
        ("Porte_Piste_A_Crepuscule", False, "silver", TRACK_WALL, GATE_HEIGHT, False),
        ("Porte_Piste_B_Crepuscule", True, "silver", TRACK_WALL, GATE_HEIGHT, False),
        ("Porte_Exterieure_A", False, "iron", OUTER_WALL, outer_top, True),
        ("Porte_Exterieure_B", True, "iron", OUTER_WALL, outer_top, True),
    ]:
        gate = Piece(name)

        # Across the wall: the outer gate is the inner one turned round (its face at the far side of the wall).
        def fy(y, thickness=thickness, outer=outer):
            return thickness - y if outer else y

        def gbox(x, y, *args, **kwargs):
            gate.box(x, fy(y), *args, **kwargs)

        edge = pier / STRAIGHT
        cuts = [(0.0, 0.0), (edge, 0.0)]
        steps = 8
        for i in range(steps + 1):
            t = -1 + i / steps
            cuts.append((edge + (1 - edge) * i / steps, spring + rise * math.sqrt(max(0.0, 1 - t * t))))
        if mirrored:
            cuts = [(1 - s, low) for s, low in cuts][::-1]
        blocks = BLOCKS / 2
        shift = blocks if mirrored else 0

        def quad(points, mat, uvs=None, flip=False):
            points = [((s - 0.5) * STRAIGHT, fy(r), z) for s, r, z in points]
            flip = flip != outer
            gate.face(points[::-1] if flip else points, mat, (uvs[::-1] if flip else uvs) if uvs else None)

        for (s0, low0), (s1, low1) in zip(cuts, cuts[1:]):
            u0, u1 = shift + s0 * blocks, shift + s1 * blocks
            if s1 - s0 < 1e-9:
                high = max(low0, low1)
                quad([(s0, 0, 0), (s0, thickness, 0), (s0, thickness, high), (s0, 0, high)], "stone_dark", [(0, 0), (thickness / BLOCK, 0), (thickness / BLOCK, high / COURSE), (0, high / COURSE)], low1 < low0)
                continue
            quad([(s0, 0, low0), (s1, 0, low1), (s1, 0, top), (s0, 0, top)], "stone", [(u0, low0 / COURSE), (u1, low1 / COURSE), (u1, top / COURSE), (u0, top / COURSE)])
            if True:
                # The other side of the wall, seen above the seating.
                quad([(s0, thickness, 0), (s1, thickness, 0), (s1, thickness, top), (s0, thickness, top)], "stone", [(u0, 0), (u1, 0), (u1, top / COURSE), (u0, top / COURSE)], True)
            # Coping, as on the wall around the sand.
            quad([(s0, -lip, top), (s0, 0, top), (s1, 0, top), (s1, -lip, top)], "stone")
            quad([(s0, -lip, top), (s1, -lip, top), (s1, -lip, top + coping), (s0, -lip, top + coping)], "stone", [(u0, 0), (u1, 0), (u1, coping / COURSE), (u0, coping / COURSE)])
            quad([(s0, -lip, top + coping), (s1, -lip, top + coping), (s1, thickness + lip, top + coping), (s0, thickness + lip, top + coping)], "stone_light", [(u0, 0), (u1, 0), (u1, 1), (u0, 1)])
            if low0 > 0 or low1 > 0:
                quad([(s0, 0, low0), (s0, thickness, low0), (s1, thickness, low1), (s1, 0, low1)], "stone_dark", [(u0, 0), (u0, thickness / COURSE), (u1, thickness / COURSE), (u1, 0)])
                # The dark passage behind.
                back = thickness - 0.02
                quad([(s0, back, 0), (s1, back, 0), (s1, back, low1), (s0, back, low0)], "void")
        # Grille: upright bars under the arch, two crossbars.
        opening = STRAIGHT - pier
        start = -STRAIGHT / 2 if mirrored else -STRAIGHT / 2 + pier
        for i in range(int(opening / 0.32) + 1):
            # Distance to the middle of the whole gate, which is at the open end of this half.
            away = opening - i * 0.32 if not mirrored else i * 0.32
            x = start + i * 0.32 if not mirrored else start + i * 0.32
            height = spring + rise * math.sqrt(max(0.0, 1 - (away / opening) ** 2))
            if 0.05 < away:
                gbox(x, 0.2, 0, 0.07, 0.07, height, top="iron", side="iron")
        for z in (0.45, 1.35):
            gbox(start + opening / 2, 0.2, z, opening, 0.09, 0.09, top="iron", side="iron")

        # The surround is described for half A (opening at +x) and mirrored for B.
        m = -1 if mirrored else 1

        # A face seen from both sides (these thin faces stand alone: the exporter cannot tell their outside).
        def turned(points, towards, mat):
            points = [(m * x, fy(y), z) for x, y, z in points]
            gate.face(points, mat)
            gate.face(points[::-1], mat)

        # The end of the wall at the outer side of the half: the gate stands taller than the wall next to it.
        turned([(-STRAIGHT / 2, 0, 0), (-STRAIGHT / 2, thickness, 0), (-STRAIGHT / 2, thickness, top + coping), (-STRAIGHT / 2, 0, top + coping)], None, "stone")

        # Raised arch: a band around the opening, from the springing up to the keystone.
        middle = STRAIGHT / 2
        band, proud = 0.34, 0.12
        arch = []
        for i in range(9):
            angle = math.radians(180 - 90 * i / 8)
            c, sn = math.cos(angle), math.sin(angle)
            arch.append(((middle + opening * c, spring + rise * sn), (middle + (opening + band) * c, spring + (rise + band) * sn), (c, sn)))
        for (in0, out0, d0), (in1, out1, d1) in zip(arch, arch[1:]):
            turned([(in0[0], -proud, in0[1]), (in1[0], -proud, in1[1]), (out1[0], -proud, out1[1]), (out0[0], -proud, out0[1])], (0, -1, 0), "slab")
            turned([(out0[0], -proud, out0[1]), (out1[0], -proud, out1[1]), (out1[0], 0, out1[1]), (out0[0], 0, out0[1])], (d0[0] + d1[0], 0, d0[1] + d1[1]), "slab_dark")
            turned([(in0[0], -proud, in0[1]), (in1[0], -proud, in1[1]), (in1[0], 0, in1[1]), (in0[0], 0, in0[1])], (-d0[0] - d1[0], 0, -d0[1] - d1[1]), "slab_dark")
        # Its foot, down the jamb to the ground.
        foot = middle - opening
        turned([(foot - band, -proud, 0), (foot, -proud, 0), (foot, -proud, spring), (foot - band, -proud, spring)], (0, -1, 0), "slab")
        turned([(foot, -proud, 0), (foot, 0, 0), (foot, 0, spring), (foot, -proud, spring)], (1, 0, 0), "slab_dark")
        # Half of the keystone, proud of the arch.
        gbox(m * (middle - 0.11), -0.09, spring + rise - 0.12, 0.22, 0.18 + 0.18, band + 0.3, top="slab_dark", side="slab")
        gbox(m * (middle - 0.11), -0.1, spring + rise + band + 0.18, 0.22, 0.4, 0.07, top=metal, side=metal)

        if outer:
            gate.save()
            continue
        # Pillar at the outer side of the half.
        px, py = m * (foot - band - 0.3), -0.3
        dark = dict(top="slab_dark", side="slab_dark")
        plain = dict(top="slab", side="slab")
        trim = dict(top=metal, side=metal)
        height = top + 0.6
        gbox(px, py, 0, 0.95, 0.8, 0.3, **dark)
        gbox(px, py, 0.3, 0.8, 0.66, 0.08, **trim)
        gbox(px, py, 0.38, 0.72, 0.6, height - 0.38, **plain)
        gbox(px, py, height, 0.8, 0.66, 0.08, **trim)
        gbox(px, py, height + 0.08, 0.95, 0.8, 0.28, **dark)
        # Emblem of the camp and a lozenge on the front of the pillar, and two engraved grooves.
        front = py - 0.3
        cz = height - 0.75
        if metal == "gold":
            emblem = [(math.sin(i * math.pi / 8) * (0.22 if i % 2 == 0 else 0.12), cz + math.cos(i * math.pi / 8) * (0.22 if i % 2 == 0 else 0.12)) for i in range(16)]
        else:
            emblem = [(math.cos(math.radians(a)) * 0.2, cz + math.sin(math.radians(a)) * 0.2) for a in range(50, 311, 20)]
            emblem += [(0.09 + math.cos(math.radians(a)) * 0.16, cz + math.sin(math.radians(a)) * 0.16) for a in range(288, 71, -18)]
        lozenge = [(0, cz - 0.62), (0.07, cz - 0.48), (0, cz - 0.34), (-0.07, cz - 0.48)]
        grooves = [[(u - 0.015, 0.7), (u + 0.015, 0.7), (u + 0.015, cz - 0.8), (u - 0.015, cz - 0.8)] for u in (-0.2, 0.2)]
        for outline, depth, mat in [(emblem, 0.03, metal), (lozenge, 0.02, metal)] + [(g, 0.004, "engraved") for g in grooves]:
            y = front - depth
            for tri in tessellate_polygon([[Vector((u, 0, w)) for u, w in outline]]):
                # Not mirrored: the emblems read the same on both halves.
                pts = [(px + outline[i][0], y, outline[i][1]) for i in tri]
                gate.face(pts, mat)
                gate.face(pts[::-1], mat)
            for i in range(len(outline)):
                (u0, w0), (u1, w1) = outline[i], outline[(i + 1) % len(outline)]
                rim = [(px + u0, y, w0), (px + u1, y, w1), (px + u1, front, w1), (px + u0, front, w0)]
                gate.face(rim, mat)
                gate.face(rim[::-1], mat)
        gate.save()

    # Awning: a cloth stretched from the stone of an arcade down to a wooden gallows standing on the top row (one
    # post, an arm reaching forward with its brace, a crossbeam at its end). It sags in the middle and ends in a scalloped valance. Same origin as the
    # arcade it hangs from (and the outer wall), so it is placed exactly like them. One per cloth color: they are not
    # tinted on the map.
    back_y, front_y = -0.12, -2 * TREAD + 0.15
    back_z, front_z = wall_top + 3.0, TOP_ROW - RISE + 3.0
    half = (OUTER - 0.3) * math.sin(SEGMENT / 2) - 0.12
    for name, cloth, valance, metal in [
        ("Auvent_Blanc", "cloth_white", "cloth_gold", "gold"),
        ("Auvent_Or", "cloth_gold", "cloth_white", "gold"),
        ("Auvent_Violet", "cloth_purple", "cloth_blue", "silver"),
        ("Auvent_Bleu", "cloth_blue", "cloth_purple", "silver"),
    ]:
        awning = Piece(name)

        def sheet(points, mat):
            awning.face(points, mat)
            awning.face(points[::-1], mat)

        def cloth_at(u, v):
            # u across (0 to 1), v from the wall (0) to the poles (1): the cloth hangs lower in the middle.
            sag = 0.38 * math.sin(math.pi * v) * (0.55 + 0.45 * math.sin(math.pi * u)) + 0.16 * math.sin(math.pi * u)
            return ((u * 2 - 1) * half, back_y + (front_y - back_y) * v, back_z + (front_z - back_z) * v - sag)

        across, along = 8, 6
        for i in range(across):
            for j in range(along):
                sheet([cloth_at(i / across, j / along), cloth_at((i + 1) / across, j / along), cloth_at((i + 1) / across, (j + 1) / along), cloth_at(i / across, (j + 1) / along)], cloth)
        # Valance along the front edge, in four scallops.
        scallops = 16

        def drop(u):
            return 0.16 + 0.26 * abs(math.sin(4 * math.pi * u)) ** 0.7

        for i in range(scallops):
            u0, u1 = i / scallops, (i + 1) / scallops
            a0, a1 = cloth_at(u0, 1), cloth_at(u1, 1)
            sheet([a0, a1, (a1[0], a1[1] - 0.03, a1[2] - drop(u1)), (a0[0], a0[1] - 0.03, a0[2] - drop(u0))], valance)
        # Gallows: a single post standing on the top row, in the middle, with an arm reaching forward over the seating
        # and a brace under it; the arm ends in a crossbeam as wide as the cloth. The cloth is fixed to the stone at
        # the back and to the crossbeam at the front.
        foot = TOP_ROW
        post_y = -TREAD + 0.22
        beam = front_z + 0.02
        # The post stops under the cloth.
        post_top = beam + 0.15

        # A square bar between two points of the plane across the rows (y, z), centered on x = 0.
        def bar(start, end, size=0.1):
            h = size / 2
            (y0, z0), (y1, z1) = start, end
            for x in (-h, h):
                sheet([(x, y0, z0 - h), (x, y1, z1 - h), (x, y1, z1 + h), (x, y0, z0 + h)], "wood")
            for dz in (-h, h):
                sheet([(-h, y0, z0 + dz), (-h, y1, z1 + dz), (h, y1, z1 + dz), (h, y0, z0 + dz)], "wood")

        awning.box(0, post_y, foot, 0.16, 0.16, post_top - foot, top="wood", side="wood")
        bar((post_y, post_top - 0.08), (front_y, beam + 0.06), 0.13)
        bar((post_y, post_top - 1.0), (front_y + 0.35, beam + 0.02))
        awning.box(0, front_y, beam, 2 * half + 0.3, 0.12, 0.12, top="wood", side="wood")
        # Metal: a cap on the post, a cap at each end of the beam, and the hooks in the stone.
        awning.box(0, post_y, post_top, 0.2, 0.2, 0.08, top=metal, side=metal)
        for x in (-half - 0.15, half + 0.15):
            awning.box(x, front_y, beam - 0.02, 0.08, 0.16, 0.16, top=metal, side=metal)
        for x in (-half, half):
            awning.box(x, back_y + 0.06, back_z - 0.06, 0.12, 0.12, 0.12, top=metal, side=metal)
        awning.save()

    # The same awning in separate parts, to assemble freely on the map: the gallows (post, arm and brace; origin at
    # the foot of the post, the arm reaching towards -y), the crossbeam (origin in its middle) and the cloth in each
    # color (origin in the middle of its upper edge, the one fixed to the stone; it comes down towards -y).
    def both(piece, points, mat):
        piece.face(points, mat)
        piece.face(points[::-1], mat)

    reach = TREAD + 0.22 - 0.15  # from the post to the end of the arm, where the crossbeam lies
    post = front_z + 0.17 - TOP_ROW
    gallows = Piece("Potence")
    gallows.box(0, 0, 0, 0.16, 0.16, post, top="wood", side="wood")
    gallows.box(0, 0, post, 0.2, 0.2, 0.08, top="iron", side="iron")
    for (y0, z0), (y1, z1), size in [((0, post - 0.08), (-reach, post - 0.09), 0.13), ((0, post - 1.0), (-reach + 0.35, post - 0.13), 0.1)]:
        h = size / 2
        for x in (-h, h):
            both(gallows, [(x, y0, z0 - h), (x, y1, z1 - h), (x, y1, z1 + h), (x, y0, z0 + h)], "wood")
        for dz in (-h, h):
            both(gallows, [(-h, y0, z0 + dz), (-h, y1, z1 + dz), (h, y1, z1 + dz), (h, y0, z0 + dz)], "wood")
    gallows.save()

    crossbeam = Piece("Barre_Auvent")
    crossbeam.box(0, 0, -0.06, 2 * half + 0.3, 0.12, 0.12, top="wood", side="wood")
    for x in (-half - 0.15, half + 0.15):
        crossbeam.box(x, 0, -0.08, 0.08, 0.16, 0.16, top="iron", side="iron")
    crossbeam.save()

    # The cloths bear two stripes along each side, from the stone to the beam: gold for Dusk, black for Dawn.
    stripes = [(0.035, 0.06), (0.09, 0.115)]
    for name, cloth, valance, striped in [
        ("Toile_Blanche", "cloth_white", "cloth_gold", "cloth_black"),
        ("Toile_Or", "cloth_gold", "cloth_white", "cloth_black"),
        ("Toile_Violette", "cloth_purple", "cloth_blue", "cloth_gold"),
        ("Toile_Bleue", "cloth_blue", "cloth_purple", "cloth_gold"),
    ]:
        canvas = Piece(name)
        # The cloth runs from the stone down to the crossbeam and lies over it (see AWNING in
        # scripts/layout-arena3v3.mts for where the three parts stand): its front edge is straight, just past the
        # beam, and the valance hangs from it.
        depth, fall = 2.0, 1.115

        def hang(u, v):
            # Slack: the cloth is held along its sides and bellies in its middle.
            sag = math.sin(math.pi * v) * (0.14 + 0.5 * math.sin(math.pi * u) ** 1.5)
            return ((u * 2 - 1) * half, -depth * v, -fall * v - sag)

        # Columns across the cloth, cut at the edges of the stripes.
        bands = [(a, b) for a, b in stripes] + [(1 - b, 1 - a) for a, b in stripes] if striped else []
        cuts = sorted({i / 8 for i in range(9)} | {edge for band in bands for edge in band})
        for u0, u1 in zip(cuts, cuts[1:]):
            stripe = any(a - 1e-9 <= u0 and u1 <= b + 1e-9 for a, b in bands)
            for j in range(6):
                both(canvas, [hang(u0, j / 6), hang(u1, j / 6), hang(u1, (j + 1) / 6), hang(u0, (j + 1) / 6)], striped if stripe else cloth)
        for i in range(16):
            u0, u1 = i / 16, (i + 1) / 16
            a0, a1 = hang(u0, 1), hang(u1, 1)
            d0, d1 = (0.16 + 0.26 * abs(math.sin(4 * math.pi * u)) ** 0.7 for u in (u0, u1))
            both(canvas, [a0, a1, (a1[0], a1[1] - 0.03, a1[2] - d1), (a0[0], a0[1] - 0.03, a0[2] - d0)], valance)
        canvas.save()

    # Decorated spike, in the metal of each camp: a short shaft, two collars, and a spearhead with four faces. It
    # stands on the ends of the awnings (through the cloth, on the crossbeam) and on the wall they hang from.
    for name, metal in [("Pointe_Or", "gold"), ("Pointe_Argent", "silver")]:
        spike = Piece(name)
        spike.box(0, 0, 0, 0.15, 0.15, 0.06, top=metal, side=metal)
        spike.box(0, 0, 0.06, 0.07, 0.07, 0.3, top=metal, side=metal)
        spike.box(0, 0, 0.2, 0.13, 0.13, 0.05, top=metal, side=metal)
        spike.box(0, 0, 0.36, 0.17, 0.17, 0.05, top=metal, side=metal)
        low, waist, tip, wide = 0.41, 0.56, 0.98, 0.11
        ring = [(wide, 0), (0, wide), (-wide, 0), (0, -wide)]
        for i in range(4):
            (x0, y0), (x1, y1) = ring[i], ring[(i + 1) % 4]
            both(spike, [(x0, y0, waist), (x1, y1, waist), (0, 0, tip)], metal)
            both(spike, [(x0, y0, waist), (x1, y1, waist), (0, 0, low)], metal)
        spike.save()

    # Brazier: a wide stone bowl on a foot, ringed with the metal of its camp, full of glowing coals (the flame
    # is drawn by the game). It stands on the pillars. Origin under its foot.
    def lathe(piece, profile, sides, mats, cx=0.0, cy=0.0, lean=(0.0, 0.0), base=0.0):
        # profile: (radius, height) from bottom to top; mats: one per span; lean: how far the top drifts aside per
        # meter above base, squared (a flame bends).
        def ring(r, z):
            # Out one way, then back past the middle: the tip of a flame curls.
            up = max(0.0, z - base)
            drift = up * up - 0.75 * up * up * up
            return [(cx + lean[0] * drift + r * math.cos(2 * math.pi * i / sides), cy + lean[1] * drift + r * math.sin(2 * math.pi * i / sides), z) for i in range(sides)]

        rings = [ring(r, z) for r, z in profile]
        for (low, high), mat in zip(zip(rings, rings[1:]), mats):
            for i in range(sides):
                j = (i + 1) % sides
                both(piece, [low[i], low[j], high[j], high[i]], mat)

    for name, stone, stone_dark, metal, ember in [
        ("Vasque_Aube", "slab", "slab_dark", "gold", "ember"),
        ("Vasque_Crepuscule", "slate", "slate_dark", "silver", "ember_violet"),
    ]:
        bowl = Piece(name)
        lathe(
            bowl,
            [(0.0, 0.0), (0.36, 0.0), (0.36, 0.07), (0.22, 0.13), (0.15, 0.3), (0.21, 0.35), (0.21, 0.4), (0.16, 0.45), (0.3, 0.52), (0.5, 0.64), (0.62, 0.8), (0.66, 0.8), (0.66, 0.92), (0.58, 0.92), (0.52, 0.84), (0.0, 0.84)],
            12,
            [stone_dark, stone_dark, stone_dark, stone, metal, metal, metal, stone, stone, stone, metal, metal, metal, stone_dark, "coal"],
        )
        # Glowing coals in the bowl.
        coals = random.Random(5)
        for _ in range(9):
            angle, radius = coals.uniform(0, 2 * math.pi), coals.uniform(0.1, 0.42)
            size = coals.uniform(0.08, 0.14)
            bowl.box(radius * math.cos(angle), radius * math.sin(angle), 0.82, size, size, 0.07, top=ember, side="coal")
        # The flame itself is drawn by the game (MapObject.flame, see packages/client/src/flames.ts).
        bowl.save()

    # Wall brazier: a small bowl of the metal of its camp held out from a wall by an iron bracket, on a plate fixed to
    # the stone. Origin under the middle of the bowl (where the game draws its flame); the wall is at +y, WALL_REACH
    # away.
    WALL_REACH = 0.42
    for name, metal, stone_dark, ember in [("Applique_Aube", "gold", "slab_dark", "ember"), ("Applique_Crepuscule", "silver", "slate_dark", "ember_violet")]:
        sconce = Piece(name)
        lathe(
            sconce,
            [(0.0, 0.0), (0.07, 0.0), (0.1, 0.05), (0.2, 0.13), (0.25, 0.24), (0.27, 0.24), (0.27, 0.3), (0.23, 0.3), (0.21, 0.26), (0.0, 0.26)],
            10,
            ["iron", "iron", stone_dark, stone_dark, metal, metal, metal, "iron", "coal"],
        )
        coals = random.Random(9)
        for _ in range(5):
            angle, radius = coals.uniform(0, 2 * math.pi), coals.uniform(0.04, 0.15)
            size = coals.uniform(0.05, 0.08)
            sconce.box(radius * math.cos(angle), radius * math.sin(angle), 0.25, size, size, 0.04, top=ember, side="coal")
        # Plate on the wall, with a stud of metal above and below the arm.
        sconce.box(0, WALL_REACH - 0.025, -0.3, 0.24, 0.05, 0.62, top="iron", side="iron")
        for z in (-0.24, 0.2):
            sconce.box(0, WALL_REACH - 0.06, z, 0.08, 0.04, 0.08, top=metal, side=metal)
        # Arm under the bowl, and a brace that climbs from the foot of the plate to the arm, in three short lengths.
        sconce.box(0, WALL_REACH / 2, -0.07, 0.07, WALL_REACH, 0.07, top="iron", side="iron")
        for i in range(3):
            sconce.box(0, WALL_REACH - 0.07 - i * 0.1, -0.26 + i * 0.065, 0.05, 0.12, 0.06, top="iron", side="iron")
        sconce.save()

    # Cloths bearing the emblem of a camp (a gold sun on white for Dawn, a silver crescent on purple for Dusk): long,
    # bordered, ending in a point. Two ways of hanging them, both with the wall at +y:
    #  - Banniere_*: under a wooden rod with metal tips held off the wall by two iron hooks. Origin on the wall, in
    #    the middle of the rod.
    #  - Drape_*: laid across the top of a parapet and falling down its face, held by two metal studs. Origin on the
    #    top of the parapet, above its face (the parapet is that of the wall around the sand: a coping 0.52 deep,
    #    0.06 proud of the face).
    def emblem_cloth(piece, width, drop, point, off, field, border, metal, size, top=0.0):
        # top: depth of the part laid on a parapet (0: none). v from 0 to 1 down the fall, from -1 to 0 across the top.
        def at(u, v, proud=0.0):
            x = (u - 0.5) * width
            if v < 0:
                edge = max(0.0, (v + 0.06) / 0.06)  # the cloth bends over the edge of the coping
                return (x, -off - v * (top - 0.06 + off), 0.012 + proud - edge * 0.04)
            length = drop + point * (1 - abs(2 * u - 1))
            ripple = 0.03 * math.sin(u * 3 * math.pi + 0.6) * v + 0.02 * math.sin(v * math.pi)
            return (x, -off - ripple - proud, -0.028 - v * length)

        columns, rows = 10, 8
        levels = ([-1.0, -0.5, -0.06] if top else []) + [j / rows for j in range(rows + 1)]
        for i in range(columns):
            for j in range(len(levels) - 1):
                u0, u1, v0, v1 = i / columns, (i + 1) / columns, levels[j], levels[j + 1]
                edge = i in (0, columns - 1) or j == len(levels) - 2 or (top and j == 0)
                both(piece, [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)], border if edge else field)

        # Emblem, a hair in front of the cloth: points (across, up) around its middle, mapped onto the cloth.
        def on_cloth(pt):
            return at(0.5 + pt[0] * size / width, 0.44 - pt[1] * size / (drop + point), 0.012)

        if metal == "gold":
            # Sun: a round disc and twelve short rays around it.
            disc = [(math.sin(i * math.pi / 12) * 0.15, math.cos(i * math.pi / 12) * 0.15) for i in range(24)]
            for i in range(24):
                both(piece, [on_cloth((0, 0)), on_cloth(disc[i]), on_cloth(disc[(i + 1) % 24])], metal)
            for i in range(0, 24, 2):
                tip = (math.sin((i + 0.5) * math.pi / 12) * 0.27, math.cos((i + 0.5) * math.pi / 12) * 0.27)
                both(piece, [on_cloth(disc[i]), on_cloth(tip), on_cloth(disc[i + 1])], metal)
        else:
            # Crescent moon: what is left of a disc when a smaller one, set aside, is taken out of it. The two arcs
            # run between the two points where the circles cross, so the horns end in sharp tips.
            big, small, aside = 0.25, 0.205, 0.105
            cross = (big * big - small * small + aside * aside) / (2 * aside)
            horn = math.sqrt(big * big - cross * cross)
            outer_from = math.atan2(horn, cross)
            inner_from = math.atan2(horn, cross - aside)
            steps = 24
            outer, inner = [], []
            for i in range(steps + 1):
                t = i / steps
                angle = outer_from + (2 * math.pi - 2 * outer_from) * t
                outer.append((math.cos(angle) * big - 0.04, math.sin(angle) * big))
                angle = inner_from + (2 * math.pi - 2 * inner_from) * t
                inner.append((aside + math.cos(angle) * small - 0.04, math.sin(angle) * small))
            for i in range(steps):
                both(piece, [on_cloth(outer[i]), on_cloth(outer[i + 1]), on_cloth(inner[i + 1]), on_cloth(inner[i])], metal)
        # A small lozenge under the emblem.
        both(piece, [on_cloth(pt) for pt in [(0, -0.36), (0.05, -0.43), (0, -0.5), (-0.05, -0.43)]], metal)

    BANNER_WIDTH, BANNER_OFF = 0.8, 0.1
    DRAPE_WIDTH, DRAPE_TOP = 0.72, 0.5
    for camp, field, border, metal in [("Aube", "cloth_white", "cloth_gold", "gold"), ("Crepuscule", "cloth_purple", "cloth_blue", "silver")]:
        banner = Piece(f"Banniere_{camp}")
        banner.box(0, -BANNER_OFF, -0.06, BANNER_WIDTH + 0.24, 0.06, 0.06, top="wood", side="wood")
        for x in (-1, 1):
            banner.box(x * (BANNER_WIDTH / 2 + 0.15), -BANNER_OFF, -0.08, 0.1, 0.1, 0.1, top=metal, side=metal)
            banner.box(x * (BANNER_WIDTH / 2 + 0.215), -BANNER_OFF, -0.055, 0.05, 0.05, 0.05, top=metal, side=metal)
            banner.box(x * (BANNER_WIDTH / 2 - 0.08), -BANNER_OFF / 2, -0.05, 0.04, BANNER_OFF, 0.04, top="iron", side="iron")
        emblem_cloth(banner, BANNER_WIDTH, 1.55, 0.32, BANNER_OFF, field, border, metal, 1.0)
        banner.save()

        drape = Piece(f"Drape_{camp}")
        # Long enough for its point to stop 0.2 m above the sand once on the map (wall 2.18 high, pieces at 1.5).
        emblem_cloth(drape, DRAPE_WIDTH, 2.18 - 0.2 / 1.5 - 0.028 - 0.28, 0.28, 0.085, field, border, metal, 0.82, top=DRAPE_TOP)
        for x in (-1, 1):
            drape.box(x * (DRAPE_WIDTH / 2 - 0.12), DRAPE_TOP - 0.2, 0.012, 0.09, 0.09, 0.05, top=metal, side=metal)
        drape.save()

    # Great statues that stand on the back wall of the starting pens: a massive sun of gold for Dawn, a massive
    # crescent moon of silver for Dusk, each on a stone pedestal with two smooth pilasters, ringed with its metal.
    # Seen from the sand and from outside alike: both faces are the same. Origin under the middle of the pedestal.
    def extrude(piece, parts, outline, y0, y1, face, rim):
        # parts: convex polygons (points (across, up)) that make up the shape; outline: its closed contour.
        for part in parts:
            for y in (y0, y1):
                both(piece, [(a, y, b) for a, b in part], face)
        for i in range(len(outline)):
            (a0, b0), (a1, b1) = outline[i], outline[(i + 1) % len(outline)]
            both(piece, [(a0, y0, b0), (a1, y0, b1), (a1, y1, b1), (a0, y1, b0)], rim)

    def circle(radius, cz, count):
        return [(math.sin(2 * math.pi * i / count) * radius, cz + math.cos(2 * math.pi * i / count) * radius) for i in range(count)]

    def fan(points, cz):
        return [[(0, cz), points[i], points[(i + 1) % len(points)]] for i in range(len(points))]

    for name, stone, stone_dark, metal in [("Statue_Soleil", "slab", "slab_dark", "gold"), ("Statue_Lune", "slate", "slate_dark", "silver")]:
        statue = Piece(name)
        dark = metal + "_dark"
        # Pedestal: two steps, a body between two pilasters, a band of metal and a cap.
        statue.box(0, 0, 0, 3.4, 0.9, 0.3, top=stone, side=stone_dark)
        statue.box(0, 0, 0.3, 2.9, 0.8, 0.25, top=stone, side=stone)
        statue.box(0, 0, 0.55, 2.0, 0.62, 1.2, top=stone, side=stone_dark)
        for x in (-1, 1):
            statue.box(x * 1.08, 0, 0.55, 0.42, 0.72, 1.2, top=stone, side=stone)
            statue.box(x * 1.08, 0, 0.55, 0.5, 0.8, 0.1, top=metal, side=metal)
            statue.box(x * 1.08, 0, 1.65, 0.5, 0.8, 0.1, top=metal, side=metal)
        statue.box(0, 0, 1.75, 2.9, 0.86, 0.1, top=metal, side=metal)
        statue.box(0, 0, 1.85, 2.7, 0.8, 0.22, top=stone, side=stone)
        # A lozenge of metal on each face of the body.
        for y in (-0.325, 0.325):
            both(statue, [(0, y, 1.45), (0.22, y, 1.15), (0, y, 0.85), (-0.22, y, 1.15)], metal)
        top = 2.07
        if metal == "gold":
            # Sun: a thick disc with a raised face and a boss, and rays around it, long and short in turn, the long
            # ones wavy as flames. Those that would point into the pedestal are left out.
            radius, cz = 1.35, top + 1.2
            statue.box(0, 0, top, 1.1, 0.5, 0.3, top=dark, side=dark)
            rim = circle(radius, cz, 32)
            extrude(statue, fan(rim, cz), rim, -0.2, 0.2, metal, dark)
            for sign in (-1, 1):
                extrude(statue, fan(circle(radius * 0.8, cz, 32), cz), circle(radius * 0.8, cz, 32), sign * 0.2, sign * 0.28, metal, dark)
                extrude(statue, fan(circle(radius * 0.36, cz, 16), cz), circle(radius * 0.36, cz, 16), sign * 0.28, sign * 0.36, dark, metal)
            rays = 16
            for k in range(rays):
                angle = 2 * math.pi * k / rays
                if abs(angle - math.pi) < math.radians(50):
                    continue
                long = k % 2 == 0
                length, half, bend = (1.15, 0.27, 0.07) if long else (0.62, 0.21, 0.0)

                def ray(along, aside, angle=angle, radius=radius, cz=cz):
                    r = radius - 0.06 + along
                    return (math.sin(angle) * r + math.cos(angle) * aside, cz + math.cos(angle) * r - math.sin(angle) * aside)

                a, b = ray(0, -half), ray(0, half)
                c, d = ray(length * 0.5, half * 0.55 + bend), ray(length * 0.5, -half * 0.55 + bend)
                tip = ray(length, -bend)
                extrude(statue, [[a, b, c, d], [d, c, tip]], [a, b, c, tip, d], -0.11, 0.11, metal, dark)
        else:
            # Crescent moon: a disc less a smaller one set aside, tilted so that its horns point up; a raised band
            # follows its middle.
            big, small, aside = 1.75, 1.42, 0.72
            cross = (big * big - small * small + aside * aside) / (2 * aside)
            horn = math.sqrt(big * big - cross * cross)
            outer_from, inner_from = math.atan2(horn, cross), math.atan2(horn, cross - aside)
            tilt, cz = math.radians(50), top + big - 0.12
            steps = 28

            def turn(x, z, tilt=tilt, cz=cz):
                return (x * math.cos(tilt) - z * math.sin(tilt), cz + x * math.sin(tilt) + z * math.cos(tilt))

            def crescent(shrink):
                # shrink: 0 for the whole crescent, towards 1 for a thinner one along its middle.
                outer, inner = [], []
                for i in range(steps + 1):
                    t = i / steps
                    oa = outer_from + (2 * math.pi - 2 * outer_from) * t
                    ia = inner_from + (2 * math.pi - 2 * inner_from) * t
                    o = (math.cos(oa) * big, math.sin(oa) * big)
                    n = (aside + math.cos(ia) * small, math.sin(ia) * small)
                    outer.append(turn(o[0] + (n[0] - o[0]) * shrink / 2, o[1] + (n[1] - o[1]) * shrink / 2))
                    inner.append(turn(n[0] + (o[0] - n[0]) * shrink / 2, n[1] + (o[1] - n[1]) * shrink / 2))
                parts = [[outer[i], outer[i + 1], inner[i + 1], inner[i]] for i in range(steps)]
                return parts, outer + inner[::-1]

            statue.box(0, 0, top, 1.2, 0.5, 0.35, top=dark, side=dark)
            parts, outline = crescent(0)
            extrude(statue, parts, outline, -0.2, 0.2, metal, dark)
            parts, outline = crescent(0.45)
            for sign in (-1, 1):
                extrude(statue, parts, outline, sign * 0.2, sign * 0.27, dark, metal)
        statue.save()

    # Stairs laid across the seating, in an aisle: two steps per row, each step a single wide slab of smooth stone
    # (no blocks), a little proud of the rows it lies on. The slabs are worn: no two of the same width, set slightly
    # askew, their front edge uneven with rounded corners, their upper edge chamfered.
    stairs = Piece("Escalier_Gradin")
    depth = ROWS * TREAD
    rng = random.Random(3)
    for step in range(ROWS * 2 - 1):
        front = step * TREAD / 2 - (0.04 if step else 0)
        top = FIRST_ROW + step * RISE / 2 + 0.02
        left = -0.8 + rng.uniform(-0.05, 0.05)
        right = 0.8 + rng.uniform(-0.05, 0.05)
        skew = rng.uniform(-0.03, 0.03)

        def edge(x):
            return front + skew * x + rng.uniform(-0.012, 0.012)

        outline = [(left, depth)]
        radius = rng.uniform(0.08, 0.16)
        for i in range(5):
            angle = math.radians(180 + 90 * i / 4)
            outline.append((left + radius + math.cos(angle) * radius, edge(left) + radius + math.sin(angle) * radius))
        for i in range(1, 6):
            x = left + (right - left) * i / 6
            outline.append((x, edge(x) + rng.uniform(-0.02, 0.02)))
        radius = rng.uniform(0.08, 0.16)
        for i in range(5):
            angle = math.radians(270 + 90 * i / 4)
            outline.append((right - radius + math.cos(angle) * radius, edge(right) + radius + math.sin(angle) * radius))
        outline.append((right, depth))
        # Chamfer: the top is the outline drawn in a little, except at the back (under the next step).
        chamfer = rng.uniform(0.04, 0.07)
        cx = (left + right) / 2
        inner = [(x + (chamfer if x < cx else -chamfer) * min(1, abs(x - cx) / 0.3), y + (chamfer if y < depth - 0.01 else 0)) for x, y in outline]
        count = len(outline)
        for i in range(count):
            j = (i + 1) % count
            (ax, ay), (bx, by) = outline[i], outline[j]
            (cx1, cy1), (dx, dy) = inner[i], inner[j]
            stairs.face([(ax, ay, 0), (bx, by, 0), (bx, by, top - chamfer), (ax, ay, top - chamfer)], "slab_dark")
            # The chamfer takes the texture as the top does (seen from above), so that the stains run over the edge.
            flat = [(x / BLOCK, y / COURSE) for x, y in ((ax, ay), (bx, by), (dx, dy), (cx1, cy1))]
            stairs.face([(ax, ay, top - chamfer), (bx, by, top - chamfer), (dx, dy, top), (cx1, cy1, top)], "slab", flat)
        middle = (cx, (front + depth) / 2, top)
        for i in range(count):
            j = (i + 1) % count
            stairs.face([middle, (*inner[i], top), (*inner[j], top)], "slab")
    stairs.save()

    # A single row, to use freely.
    bench = Piece("Banc_Pierre")
    bench.box(0, TREAD / 2, 0, 2.0, TREAD, RISE)
    bench.save()

    # Pillars: smooth stone (no blocks) with the light dust and stains of the aisle slabs, a stepped base, a shaft and a stepped cap wide enough for a brazier, ringed
    # with metal; each side is engraved with two long grooves and bears a lozenge and the emblem of its camp, a sun in
    # gold for Dawn, a crescent moon in silver for Dusk.
    def rect(u, w, width, height):
        return [(u - width / 2, w), (u + width / 2, w), (u + width / 2, w + height), (u - width / 2, w + height)]

    sun = [(math.sin(i * math.pi / 8) * (0.27 if i % 2 == 0 else 0.15), 3.3 + math.cos(i * math.pi / 8) * (0.27 if i % 2 == 0 else 0.15)) for i in range(16)][::-1]
    # Crescent: an arc of a disc, then back along a smaller disc set aside.
    outer = [(math.cos(math.radians(a)) * 0.25, 3.3 + math.sin(math.radians(a)) * 0.25) for a in range(50, 311, 20)]
    inner = [(0.11 + math.cos(math.radians(a)) * 0.2, 3.3 + math.sin(math.radians(a)) * 0.2) for a in range(288, 71, -18)]
    moon = outer + inner
    for name, metal, emblem in [("Pilier_Aube", "gold", sun), ("Pilier_Crepuscule", "silver", moon)]:
        pillar = Piece(name)
        plain = dict(top="slab", side="slab")
        dark = dict(top="slab_dark", side="slab_dark")
        trim = dict(top=metal, side=metal)
        pillar.box(0, 0, 0, 1.3, 1.3, 0.25, **dark)
        pillar.box(0, 0, 0.25, 1.1, 1.1, 0.2, **plain)
        pillar.box(0, 0, 0.45, 0.98, 0.98, 0.08, **trim)
        pillar.box(0, 0, 0.53, 0.9, 0.9, 3.27, **plain)
        pillar.box(0, 0, 3.8, 0.98, 0.98, 0.08, **trim)
        pillar.box(0, 0, 3.88, 1.1, 1.1, 0.17, **plain)
        pillar.box(0, 0, 4.05, 1.3, 1.3, 0.1, **trim)
        pillar.box(0, 0, 4.15, 1.4, 1.4, 0.3, **dark)
        for side in range(4):
            for u in (-0.24, 0.24):
                pillar.plate(side, 0.45, rect(u, 0.8, 0.035, 1.75), 0.004, "engraved")
            pillar.plate(side, 0.45, rect(0, 0.8, 0.5, 0.035), 0.004, "engraved")
            pillar.plate(side, 0.45, [(0, 2.55), (0.09, 2.72), (0, 2.89), (-0.09, 2.72)], 0.02, metal)
            pillar.plate(side, 0.45, emblem, 0.03, metal)
        pillar.save()

    # Starting pen, open to the sky so that the fighters are seen from above: it takes the place of two curved pieces
    # (the sector from the sand to the outer wall), with a wall along each side and one at the back; the grille closes
    # its front.
    pen = Piece("Enclos_Depart")
    half = PEN_ANGLE / 2
    outer = OUTER + OUTER_WALL

    def polar(radius, theta):
        return (radius * math.sin(theta), radius * math.cos(theta) - TRACK)

    for sign in (-1, 1):
        edge = sign * half
        # Along the edge of the sector, thickened towards the inside of the pen.
        inward = (-sign * math.cos(edge) * PEN_WALL, sign * math.sin(edge) * PEN_WALL)
        a, b = polar(TRACK, edge), polar(outer, edge)
        plan = [a, b, (b[0] + inward[0], b[1] + inward[1]), (a[0] + inward[0], a[1] + inward[1])]
        pen.prism(plan if sign > 0 else plan[::-1], 0, PEN_HEIGHT)
    pen.sweep(wall_profile(OUTER_WALL, PEN_HEIGHT - 0.18), arc(OUTER, PEN_ANGLE, 6, origin=TRACK))
    pen.save()

    # Grille of the pen, a portcullis: bars in a frame, spiked at the foot, as wide as the front of the pen between
    # the posts of its gantry. It is hauled up by two chains (see MapObject.lift): they come with it, cut in short
    # lengths that the game hides one by one as they enter the beam of the gantry, where they wind on the drums.
    width = 2 * TRACK * math.sin(half) - 2 * PEN_WALL
    gate_w = width - 0.32
    bar = 0.08
    chain_x = width / 4
    grille = Piece("Grille_Enclos")
    count = int(gate_w / 0.4)
    for i in range(count + 1):
        x = -gate_w / 2 + bar / 2 + (gate_w - bar) * i / count
        grille.box(x, 0, 0.14, bar, bar, GRILLE_HEIGHT - 0.14, top="iron", side="iron")
        h = bar / 2
        base = [(x - h, -h, 0.14), (x + h, -h, 0.14), (x + h, h, 0.14), (x - h, h, 0.14)]
        for j in range(4):
            grille.face([base[(j + 1) % 4], base[j], (x, 0, 0)], "iron")
    for z in (0.3, GRILLE_HEIGHT / 2 - 0.05, GRILLE_HEIGHT - 0.12):
        grille.box(0, 0, z, gate_w, 0.1, 0.1, top="iron", side="iron")
    for x in (-chain_x, chain_x):
        grille.box(x, 0, GRILLE_HEIGHT - 0.02, 0.14, 0.07, 0.1, top="iron", side="iron")

    # A length of chain: flat links, each turned a quarter from the one before.
    def chain(piece, x, low, high):
        pitch = 0.077
        for k in range(round((high - low) / pitch)):
            w, d = (0.055, 0.022) if k % 2 == 0 else (0.022, 0.055)
            piece.box(x, 0, low + k * pitch - 0.012, w, d, pitch + 0.024, top="iron", side="iron")

    lengths = []
    chain_low = GRILLE_HEIGHT + 0.05
    steps = round((GRILLE_CAP - chain_low) / 0.23)
    for i in range(steps):
        part = Piece(f"Grille_Enclos_Chaine_{i}")
        low = chain_low + (GRILLE_CAP - chain_low) * i / steps
        for x in (-chain_x, chain_x):
            chain(part, x, low, low + (GRILLE_CAP - chain_low) / steps)
        lengths.append(part)
    grille.save(lengths)

    # Gantry of the portcullis, which does not move: two timber posts, each a channel the grille runs in, and across
    # their tops a beam that bears the windlass: an axle on three bearings, a drum above each chain (the chains go
    # up through the beam and wind on them) and capstan bars at both ends to turn it.
    gantry = Piece("Portique_Grille")
    wood = dict(top="plank", side="plank_dark")
    for sign in (-1, 1):
        gantry.box(sign * (width / 2 - 0.05), 0, 0, 0.1, 0.32, GRILLE_CAP, **wood)
        for y in (-0.11, 0.11):
            gantry.box(sign * (width / 2 - 0.2), y, 0, 0.2, 0.1, GRILLE_CAP, **wood)
            for z in (0.5, 1.9, 3.3, 4.6):
                gantry.box(sign * (width / 2 - 0.15), y * 1.5, z, 0.32, 0.014, 0.09, top="iron", side="iron")
        gantry.box(sign * (width / 2 - 0.5), 0.08, GRILLE_CAP - 0.22, 0.4, 0.4, 0.22, **wood)
    beam_top = GRILLE_CAP + 0.26
    gantry.box(0, 0.08, GRILLE_CAP, width + 0.5, 0.5, beam_top - GRILLE_CAP, **wood)
    for x in (-width / 2 - 0.2, width / 2 + 0.2):
        gantry.box(x, 0.08, GRILLE_CAP - 0.01, 0.07, 0.52, beam_top - GRILLE_CAP + 0.02, top="iron", side="iron")
    # The drums stand back from the chains by their radius, so that a chain leaves its drum straight down.
    drum, axle_y, axle_z = 0.17, 0.17, beam_top + 0.34
    reach = chain_x + 0.8
    # What turns as the grille is hauled (see MapObject.winch): the axle, its drums and its bars, a part of its own
    # around the axle. A stud on each flange and bars of two lengths show it turning.
    winch = Piece("Portique_Grille_Treuil")
    winch.origin = (0, axle_y, axle_z)
    winch.rod(-reach, reach, axle_y, axle_z, 0.045, "iron")
    for x in (-chain_x - 0.42, 0, chain_x + 0.42):
        gantry.box(x, axle_y, beam_top, 0.12, 0.3, 0.3, **wood)
        gantry.box(x, axle_y, beam_top + 0.3, 0.14, 0.2, 0.1, top="iron", side="iron")
    for x in (-chain_x, chain_x):
        winch.rod(x - 0.24, x + 0.24, axle_y, axle_z, drum - 0.03, "plank_dark", 10)
        winch.rod(x - 0.1, x + 0.1, axle_y, axle_z, drum + 0.012, "iron", 10)
        for end in (x - 0.26, x + 0.24):
            winch.rod(end, end + 0.02, axle_y, axle_z, drum + 0.06, "iron", 10)
            winch.box(end + 0.01, axle_y, axle_z + drum + 0.04, 0.05, 0.06, 0.07, top="iron", side="iron")
        chain(gantry, x, beam_top, axle_z)
    for sign in (-1, 1):
        x = sign * reach
        winch.box(x, axle_y, axle_z - 0.34, 0.04, 0.05, 0.68, top="iron", side="iron")
        winch.box(x, axle_y, axle_z - 0.025, 0.04, 0.5, 0.05, top="iron", side="iron")
        for y, z in ((0, 0.32), (0, -0.32), (0.23, 0), (-0.23, 0)):
            winch.rod(min(x, x + sign * 0.14), max(x, x + sign * 0.14), axle_y + y, axle_z + z, 0.024, "plank", 6)
    gantry.save([winch])

    # Great trapdoor in the middle of the sand. The pit (origin in the middle of its opening, at ground level): a
    # stone curb around the opening, walls, stairs across its whole width that go down from the +x end into the dark
    # the beasts come from. The ground of the map is cut over it (see
    # MapObject.pit). Its faces are seen from inside: each one is given both ways.
    half_l, half_w = TRAP_LENGTH / 2, TRAP_WIDTH / 2
    pit = Piece("Trappe_Fosse")
    curb, lip = 0.3, -0.01
    outer_l, outer_w = half_l + curb, half_w + curb
    # Curb: four slabs, just under the level of the sand, which covers them until the trapdoor has opened once (the
    # ground is then cut along their outer edge); the leaves slide inside the two at the ends.
    for x0, x1, y0, y1 in [
        (-outer_l, outer_l, half_w, outer_w),
        (-outer_l, outer_l, -outer_w, -half_w),
        (half_l, outer_l, -half_w, half_w),
        (-outer_l, -half_l, -half_w, half_w),
    ]:
        pit.box((x0 + x1) / 2, (y0 + y1) / 2, -0.3, x1 - x0, y1 - y0, 0.3 + lip, top="slab", side="slab_dark")
    # The pit sinks into the dark: only its first steps are seen. Down to "clear" its stone is that of the arena;
    # from there to "dark" it fades to black along the texture of the "pit_fade" material (the walls start a little
    # into it, as they are darker than the treads), and below it is black.
    clear, dark = 0.25, 1.8

    # Where to read the fade texture at this depth: (along, up) as face() takes them.
    def fade(depth, start=0.0):
        # Quick to darken at first: the lower steps are lost in the dark.
        t = start + (1 - start) * max(0.0, min(1.0, (depth - clear) / (dark - clear))) ** 0.65
        return (BLOCKS / 2, (1 - (FADE_MARGIN + (1 - 2 * FADE_MARGIN) * t)) * COURSES)

    # black: a wall wholly in the dark under its band of stone (the one at the foot of the stairs).
    def wall(a, b, black=False):
        (ax, ay), (bx, by) = a, b
        both(pit, [(ax, ay, -clear), (bx, by, -clear), (bx, by, 0), (ax, ay, 0)], "stone")
        if black:
            both(pit, [(ax, ay, -TRAP_DEPTH), (bx, by, -TRAP_DEPTH), (bx, by, -clear), (ax, ay, -clear)], "void")
            return
        for face in ([(ax, ay, -dark), (bx, by, -dark), (bx, by, -clear), (ax, ay, -clear)], [(ax, ay, -clear), (ax, ay, -dark), (bx, by, -dark), (bx, by, -clear)][::-1]):
            uvs = [fade(-z, 0.3) for _, _, z in face]
            pit.face(face, "pit_fade", uvs)
        both(pit, [(ax, ay, -TRAP_DEPTH), (bx, by, -TRAP_DEPTH), (bx, by, -dark), (ax, ay, -dark)], "void")

    # A hair behind the inner faces of the curb, which hide their top: two faces in the same plane would flicker.
    back = 0.002
    for y in (-half_w - back, half_w + back):
        wall((-half_l - back, y), (half_l + back, y))
    for x in (-half_l - back, half_l + back):
        wall((x, -half_w - back), (x, half_w + back), black=x < 0)
    # Stairs across the whole pit, from the +x end down to the -x end: the first step under the leaves; treads of
    # two tones while they are in the light, so that the steps read from above, and risers darker than the treads.
    rise, tread = TRAP_DEPTH / TRAP_STEPS, TRAP_TREAD
    for i in range(TRAP_STEPS):
        x1 = half_l - i * tread
        x0 = x1 - tread if i < TRAP_STEPS - 1 else -half_l
        z = -(i + 1) * rise
        # As wide as the walls set back, and the last tread up to the end wall: no slit to see the sky through.
        side = half_w + back
        if i == TRAP_STEPS - 1:
            x0 -= back
        top = [(x0, -side, z), (x1, -side, z), (x1, side, z), (x0, side, z)]
        front = [(x1, -side, z), (x1, side, z), (x1, side, z + rise), (x1, -side, z + rise)]
        if -z <= clear + 1e-6:
            both(pit, top, "slab" if i % 2 == 0 else "slab_dark")
            both(pit, front, "stone_dark")
            continue
        for face, start in ((top, 0.0), (top[::-1], 0.0), (front, 0.35), (front[::-1], 0.35)):
            pit.face(face, "pit_fade", [fade(-z, start)] * 4)
    pit.save()

    # A leaf of the trapdoor (two of them close the pit; origin in the middle of the leaf, at ground level): planks
    # along its travel, bound by iron bands and an iron rim, just under the level of the sand so that it slides
    # beneath it (see MapObject.slide).
    leaf = Piece("Trappe_Vantail")
    leaf_l, top = TRAP_LENGTH / 2, -0.04
    planks = 10
    for i in range(planks):
        y = -half_w + TRAP_WIDTH * (i + 0.5) / planks
        tone = "plank" if i % 2 == 0 else "plank_dark"
        leaf.box(0, y, top - 0.1, leaf_l, TRAP_WIDTH / planks - 0.012, 0.1, top=tone, side="plank_dark")
    for x in (-leaf_l / 2 + 0.45, 0, leaf_l / 2 - 0.45):
        leaf.box(x, 0, top - 0.02, 0.14, TRAP_WIDTH, 0.035, top="iron", side="iron")
        for i in range(planks):
            leaf.box(x, -half_w + TRAP_WIDTH * (i + 0.5) / planks, top + 0.015, 0.05, 0.05, 0.012, top="iron", side="iron")
    for x in (-leaf_l / 2 + 0.04, leaf_l / 2 - 0.04):
        leaf.box(x, 0, top - 0.11, 0.08, TRAP_WIDTH, 0.12, top="iron", side="iron")
    leaf.save()


build()
