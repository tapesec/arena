# What Jabal rides and sets up, and the trap of Knave, built of beams and plates in code and painted with the wood, the iron,
# the leather and the rope of Jabal's painted sheet (see gear_shapes.py).
# Usage: /Applications/Blender.app/Contents/MacOS/Blender -b --python scripts/build-siege-gear.py -- <builder sheet>.png <out folder> [folder of the game's models]
# Out: one .glb per object, up +Y, the front along +Z, on the ground at the origin, in meters, and preview.png.
import math
import os
import shutil
import sys
import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from gear_shapes import Shape, build, preview

ARGS = sys.argv[sys.argv.index("--") + 1 :]
SHEET, OUT = ARGS[:2]
os.makedirs(OUT, exist_ok=True)

# Meters per pixel, and where each matter is on the sheet: (u0, v0, u1, v1), its grain along v.
M = 0.002
WOOD = (239, 225, 275, 655)
IRON = (222, 124, 292, 176)
RUST = (150, 138, 205, 172)
LEATHER = (236, 690, 280, 835)
ROPE = (508, 410, 524, 460)
BRASS = (1368, 562, 1412, 628)
DARK = (516, 466, 532, 474)


class Kit(Shape):
    def put(self, verts, uvs, faces, at):
        self.add([(at @ Vector(v)) for v in verts], uvs, faces, move=lambda v: Vector((v.x / M, -v.y / M, v.z / M)))

    # A beam along z, its edges cut: size (across, up, along). at: its frame. taper: (across, up) at its far end.
    def beam(self, size, at, paint=WOOD, cut=0.012, taper=(1, 1), shift=0.0):
        w, h, l = (s / 2 for s in size)
        cut = min(cut, w * 0.6, h * 0.6)
        ring = [(-w + cut, -h), (w - cut, -h), (w, -h + cut), (w, h - cut), (w - cut, h), (-w + cut, h), (-w, h - cut), (-w, -h + cut)]
        u0, v0, u1, v1 = paint
        # (Each beam takes another stretch of the grain.)
        span = min(1.0, max(0.25, size[2] / 0.9))
        start = (shift % 1.0) * (1 - span)
        v = lambda t: v0 + (v1 - v0) * (start + span * t)
        across = [0.05, 0.95, 0.9, 0.1, 0.95, 0.05, 0.1, 0.9]
        verts, uvs = [], []
        for t, z, inset in ((0, -l, cut), (0.03, -l + cut, 0), (0.97, l - cut, 0), (1, l, cut)):
            tx, ty = (1 + (taper[0] - 1) * t, 1 + (taper[1] - 1) * t)
            for (x, y), a in zip(ring, across):
                k = lambda c: c - math.copysign(min(inset, abs(c)), c) if inset else c
                verts.append((k(x) * tx, k(y) * ty, z))
                uvs.append((u0 + (u1 - u0) * a, v(t)))
        faces = [[r * 8 + i, r * 8 + (i + 1) % 8, (r + 1) * 8 + (i + 1) % 8, (r + 1) * 8 + i] for r in range(3) for i in range(8)]
        faces += [list(range(8))[::-1], list(range(24, 32))]
        self.put(verts, uvs, faces, at)

    # Turned round its x axis: rings of (along x, radius).
    def wheel(self, rings, at, paint=IRON, sides=14):
        u0, v0, u1, v1 = paint
        verts, uvs = [], []
        for n, (x, r) in enumerate(rings):
            for k in range(sides):
                w = 2 * math.pi * k / sides
                verts.append((x, r * math.cos(w), r * math.sin(w)))
                uvs.append((u0 + (u1 - u0) * (0.5 + 0.48 * math.cos(w) * min(1, r / 0.2)), v0 + (v1 - v0) * (0.5 + 0.48 * math.sin(w) * min(1, r / 0.2))))
        faces = [[a * sides + k, a * sides + (k + 1) % sides, (a + 1) * sides + (k + 1) % sides, (a + 1) * sides + k] for a in range(len(rings) - 1) for k in range(sides)]
        faces += [list(range(sides))[::-1], [(len(rings) - 1) * sides + k for k in range(sides)]]
        self.put(verts, uvs, faces, at)

    # A rope or a rod through points.
    def rod(self, points, radius, paint=ROPE, sides=6, ends=None):
        u0, v0, u1, v1 = paint
        pts = [Vector(p) for p in points]
        verts, uvs = [], []
        for i, p in enumerate(pts):
            t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
            side = t.cross(Vector((0, 1, 0)) if abs(t.y) < 0.9 else Vector((1, 0, 0))).normalized()
            up = side.cross(t)
            r = radius if ends is None or 0 < i < len(pts) - 1 else ends
            for k in range(sides):
                w = 2 * math.pi * k / sides
                verts.append(p + (side * math.cos(w) + up * math.sin(w)) * r)
                uvs.append((u0 + (u1 - u0) * (0.5 + 0.45 * math.cos(w)), v0 + (v1 - v0) * ((i * 0.37) % 1)))
        faces = [[a * sides + k, a * sides + (k + 1) % sides, (a + 1) * sides + (k + 1) % sides, (a + 1) * sides + k] for a in range(len(pts) - 1) for k in range(sides)]
        faces += [list(range(sides))[::-1], [(len(pts) - 1) * sides + k for k in range(sides)]]
        self.put(verts, uvs, faces, Matrix())

    def spike(self, at, tip, radius, paint=RUST, sides=4):
        self.rod([at, (Vector(at) + Vector(tip)) / 2, tip], radius * 0.62, paint, sides, None)


def frame(x, y, z, yaw=0, pitch=0, roll=0):
    turn = Matrix.Rotation(math.radians(yaw), 4, "Y") @ Matrix.Rotation(math.radians(pitch), 4, "X") @ Matrix.Rotation(math.radians(roll), 4, "Z")
    return Matrix.Translation((x, y, z)) @ turn


# He stands in it, his feet on its floor (0.3 m up), leaning over its front.
def minecart():
    s = Kit()
    for i in range(4):
        s.beam((0.2, 0.05, 1.25), frame(-0.33 + 0.22 * i, 0.285, 0), shift=i * 0.3)
    # Its sides: three planks each, leaning out.
    for m in (1, -1):
        for row in range(3):
            lean = 0.40 + 0.055 * row
            s.beam((0.055, 0.165, 1.36 + 0.07 * row), frame(m * (lean + 0.06), 0.4 + 0.17 * row, 0, roll=-m * 17), shift=row * 0.37 + (m > 0) * 0.2)
        for row in range(3):
            s.beam((0.055, 0.165, 0.94 + 0.1 * row), frame(0, 0.4 + 0.17 * row, m * (0.65 + 0.05 * row), yaw=90, roll=m * 15), shift=row * 0.41 + (m > 0) * 0.15)
        # Iron straps, an iron rim, the corners.
        for z in (-0.42, 0.42):
            s.beam((0.09, 0.022, 0.58), frame(m * 0.55, 0.57, z, roll=-m * 17) @ frame(0, 0, 0, pitch=90), IRON, 0.006)
            for y in (0.4, 0.57, 0.74):
                s.wheel([(-0.02, 0.022), (0.012, 0.022), (0.022, 0.012)] if m > 0 else [(-0.022, 0.012), (-0.012, 0.022), (0.02, 0.022)], frame(m * (0.512 + (y - 0.4) * 0.31), y, z), BRASS, 7)
        s.beam((0.1, 0.055, 1.66), frame(m * 0.615, 0.86, 0), IRON, 0.014)
        s.beam((0.1, 0.055, 1.24), frame(0, 0.86, m * 0.8, yaw=90), IRON, 0.014)
        for z in (-0.72, 0.72):
            s.beam((0.11, 0.11, 0.56), frame(m * 0.545, 0.57, z * 1.0, pitch=-90 + (12 if z > 0 else -12), roll=0), RUST, 0.02)
        # The wheels, under it.
        for z in (-0.4, 0.4):
            x = m * 0.42
            s.wheel([(-0.05, 0.13), (-0.05, 0.225), (0.02, 0.225), (0.035, 0.19), (0.035, 0.07), (0.06, 0.055), (0.06, 0.02)] if m > 0 else [(-0.06, 0.02), (-0.06, 0.055), (-0.035, 0.07), (-0.035, 0.19), (-0.02, 0.225), (0.05, 0.225), (0.05, 0.13)], frame(x, 0.225, z), IRON, 16)
        s.rod([(-0.45, 0.225, m * 0.4), (0.45, 0.225, m * 0.4)], 0.035, RUST, 8)
    # Before it, a bumper and a hook.
    s.beam((0.14, 0.12, 0.74), frame(0, 0.36, 0.83, yaw=90), IRON, 0.03)
    for m in (1, -1):
        s.beam((0.1, 0.1, 0.16), frame(m * 0.24, 0.36, 0.74), LEATHER, 0.02)
    return s, (0, 0), M, False


# The heavy crossbow on its stand.
def ballista():
    s = Kit()
    for yaw in (38, -38, 180):
        foot = Matrix.Rotation(math.radians(yaw), 4, "Y")
        s.beam((0.11, 0.1, 0.98), foot @ frame(0, 0.36, 0.3, pitch=47), shift=yaw * 0.013 + 1)
        s.beam((0.18, 0.06, 0.2), foot @ frame(0, 0.03, 0.62), IRON, 0.02)
    s.beam((0.2, 0.2, 0.5), frame(0, 0.72, 0, pitch=90), shift=0.2)
    for y in (0.56, 0.9):
        s.beam((0.235, 0.235, 0.06), frame(0, y, 0, pitch=90), IRON, 0.02)
    # Its stock, tilted a little up, all the rest on it.
    top = frame(0, 1.02, 0, pitch=-4)
    for m in (1, -1):
        s.beam((0.075, 0.13, 1.55), top @ frame(m * 0.062, 0, 0.05), shift=0.3 + 0.4 * (m > 0))
        s.beam((0.2, 0.26, 0.2), top @ frame(m * 0.2, 0.04, 0.6), shift=0.1)
        s.beam((0.225, 0.05, 0.225), top @ frame(m * 0.2, 0.18, 0.6), IRON, 0.015)
        s.beam((0.225, 0.05, 0.225), top @ frame(m * 0.2, -0.1, 0.6), IRON, 0.015)
        # An arm of the bow, in two lengths, its tip of iron.
        s.beam((0.085, 0.13, 0.52), top @ frame(m * 0.5, 0.04, 0.55, yaw=m * 103), taper=(0.9, 0.85), shift=0.6)
        s.beam((0.075, 0.11, 0.36), top @ frame(m * 0.87, 0.04, 0.38, yaw=m * 125), taper=(0.6, 0.6), shift=0.1)
        s.beam((0.1, 0.135, 0.07), top @ frame(m * 0.72, 0.04, 0.47, yaw=m * 112), LEATHER, 0.01)
        s.beam((0.07, 0.1, 0.09), top @ frame(m * 1.0, 0.04, 0.28, yaw=m * 125), IRON, 0.02)
        # The winch at its back.
        s.wheel([(-0.03, 0.05), (-0.03, 0.15), (0.03, 0.15), (0.03, 0.05)], top @ frame(m * 0.16, -0.01, -0.6), IRON, 12)
        for k in range(4):
            s.beam((0.03, 0.03, 0.44), top @ frame(m * 0.205, -0.01, -0.6, pitch=45 * k), WOOD, 0.006, shift=k * 0.2)
    at = lambda *p: tuple(top @ Vector(p))
    s.rod([at(-1.0, 0.05, 0.27), at(-0.45, 0.075, -0.12), at(0, 0.085, -0.38), at(0.45, 0.075, -0.12), at(1.0, 0.05, 0.27)], 0.02, ROPE)
    s.rod([at(-0.16, -0.01, -0.6), at(0.16, -0.01, -0.6)], 0.045, ROPE, 8)
    # Its bolt.
    s.rod([at(0, 0.1, -0.36), at(0, 0.1, 0.3), at(0, 0.1, 0.86)], 0.03, WOOD, 8)
    s.beam((0.1, 0.05, 0.24), top @ frame(0, 0.1, 0.96), IRON, 0.02, taper=(0.12, 0.5))
    for k in (0, 90):
        s.beam((0.15, 0.012, 0.2), top @ frame(0, 0.1, -0.24, roll=45 + k), LEATHER, 0.003)
    return s, (0, 0), M, False


R = 0.46


def trap_base():
    s = Kit()
    s.beam((0.1, 0.035, 2 * R + 0.34), frame(0, 0.03, 0, yaw=90), RUST, 0.01)
    s.beam((0.07, 0.03, 2 * R), frame(0, 0.03, 0), IRON, 0.01)
    s.wheel([(0.0, 0.19), (0.03, 0.19), (0.045, 0.15), (0.045, 0.02)], frame(0, 0.035, 0, roll=90), IRON, 16)
    for m in (1, -1):
        # The springs, folded.
        s.beam((0.13, 0.022, 0.2), frame(m * (R + 0.11), 0.055, 0, yaw=90, pitch=-10 * m), IRON, 0.006)
        s.beam((0.13, 0.022, 0.2), frame(m * (R + 0.11), 0.095, 0, yaw=90, pitch=10 * m), IRON, 0.006)
        s.wheel([(-0.03, 0.03), (-0.03, 0.055), (0.03, 0.055), (0.03, 0.03)], frame(m * R, 0.06, 0), BRASS, 10)
    # Its chain, and its peg.
    for k in range(5):
        x = R + 0.24 + 0.085 * k
        s.rod([(x, 0.03, -0.02), (x + 0.05, 0.035, 0), (x, 0.03, 0.02)] if k % 2 else [(x, 0.02, 0), (x + 0.03, 0.05, 0), (x + 0.07, 0.02, 0)], 0.013, IRON, 5)
    s.beam((0.05, 0.05, 0.2), frame(R + 0.7, 0.07, 0, pitch=75), RUST, 0.012)
    return s, (0, 0), M, False


# One of its two jaws, lying open towards +z; it turns about x.
def trap_jaw():
    s = Kit()
    steps = 12
    arc = [(R * math.cos(math.pi * i / steps), 0, R * math.sin(math.pi * i / steps)) for i in range(steps + 1)]
    s.rod(arc, 0.028, IRON, 6)
    for i in range(1, steps):
        x, _, z = arc[i]
        s.rod([(x, 0.01, z), (x * 0.99, 0.085, z * 0.99), (x * 0.97, 0.17, z * 0.97)], 0.026, RUST, 4, 0.03 if i % 2 else 0.022)
        # (Its teeth end in a point.)
        ring = s.verts[-4:]
        tip = sum(ring, Vector()) / 4
        s.verts[-4:] = [tip + (v - tip) * 0.08 for v in ring]
    return s, (0, 0), M, False


bpy.ops.wm.read_factory_settings(use_empty=True)
made = {"Wagonnet": ("minecart", minecart), "Baliste": ("ballista", ballista), "Piege": ("trap-base", trap_base), "Machoire": ("trap-jaw", trap_jaw)}
objects = [build(name, SHEET, make(), OUT) for name, (_, make) in made.items()]
if len(ARGS) > 2:
    for name, (file, _) in made.items():
        shutil.copyfile(os.path.join(OUT, f"{name}.glb"), os.path.join(ARGS[2], f"{file}.glb"))
preview(objects, OUT)
