# Builds the three "ember watchers" of the Dusk (board ~/devProject/tripo-out/concepts-ombre-lumiere/10-veilleurs-braise
# .jpg, 2026-12-22: Dusk are the beings that light up the night) as rigid pieces on the skeleton of the Dusk character of
# their class (see blender_pieces.py): the head, the arms and the legs move apart from the torso, nothing stretches.
#   brasero  Guardian: a knight in dark scale armour, a brazier of embers for a head (Viking_DA skeleton).
#   phare    Arcanist: a lighthouse, striped tabard cut at the waist, mechanical arms and legs, lamp head (Cultiste_DA).
#   bocal    Priest: a glass jar of embers with a scarf, a quilted mantle and a wicker basket (Chaman_DA, the arms set
#            wider so that they come out of the jar).
# The flames are animated apart (in code): the brazier and the jar hold static glowing coals; the jar is clear glass.
#
# Usage: Blender -b --python scripts/build-ember-watchers.py -- <brasero|phare|bocal> <skeleton.glb> <out.glb> [preview.png]
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from blender_pieces import (  # noqa: E402
    EMBER, GLASS, LIGHT, MAT, TAU, ball, beam, box, build, embers, hand, has, head, lathe, limb, load_skeleton, ring,
    shift_bones, srgb,
)
from mathutils import Matrix, Vector  # noqa: E402
import random  # noqa: E402

argv = sys.argv[sys.argv.index("--") + 1 :]
if len(argv) < 3:
    raise SystemExit("usage: Blender -b --python build-ember-watchers.py -- <brasero|phare|bocal> <skeleton.glb> <out.glb> [preview.png]")
KIND, SOURCE, OUT = argv[0], argv[1], argv[2]
PREVIEW = argv[3] if len(argv) > 3 else None

EMBERS = [srgb("#ff9a3c"), srgb("#ffc86a"), srgb("#e8602a"), srgb("#ff7a2a")]
EYE = srgb("#ffd27a")
LEATHER = srgb("#6e4b33")
BRASS = srgb("#a8844a")
COAL = srgb("#2b1d17")


def surface_y(radius, x, lift=0.012):
    """Front (-Y) of a round body of that radius, at that x."""
    return -(math.sqrt(max(radius * radius - x * x, 0.0)) + lift)


def brasero():
    IRON = srgb("#4a4f59")
    IRON_DARK = srgb("#30333a")
    IRON_LIGHT = srgb("#646a76")
    load_skeleton(SOURCE)
    chest = "spine_03"
    # Torso: a massive block, scale mail on its front, a plate across the chest, a gorget.
    box((0, 0.03, 1.13), (0.66, 0.46, 0.62), IRON_DARK, chest, 0.08, 0.12)
    for row in range(6):
        z = 1.3 - row * 0.083
        cols = 6 if row % 2 == 0 else 5
        for c in range(cols):
            x = (c - (cols - 1) / 2) * 0.098
            box((x, -0.215, z), (0.1, 0.03, 0.1), IRON if (row + c) % 2 else IRON_LIGHT, chest, 0.02, 0.25, Matrix.Rotation(-0.3, 3, "X"))
    box((0, -0.2, 1.39), (0.62, 0.08, 0.12), IRON_LIGHT, chest, 0.03, 0.15)
    ring((0, 0.03, 1.47), 0.2, 0.08, 0.1, IRON, chest, 20, 0.1)
    # Belt with its buckle, and a skirt of plates (on the pelvis).
    ring((0, 0.03, 0.9), 0.335, 0.05, 0.09, LEATHER, "pelvis", 24, 0.1)
    box((0, -0.31, 0.9), (0.14, 0.03, 0.11), BRASS, "pelvis", 0.01, 0.0)
    box((0, -0.322, 0.9), (0.08, 0.01, 0.05), IRON_DARK, "pelvis", 0.0, 0.0)
    lathe([(0.31, 0.86), (0.335, 0.77), (0.36, 0.68)], None, "pelvis", 20, (0, 0.03, 0), colors=[IRON, IRON_LIGHT], shade=0.15)
    # Helm (on the head): a dark bucket, a slit with two glowing eyes, a riveted band.
    h = head("Head")
    cy = h.y + 0.03
    lathe([(0, 1.44), (0.2, 1.44), (0.212, 1.62), (0.2, 1.71), (0, 1.71)], IRON_DARK, "Head", 20, (0, cy, 0), shade=0.12)
    box((0, cy - 0.205, 1.56), (0.3, 0.03, 0.075), COAL, "Head", 0.01, 0.0)
    for s in (-1, 1):
        box((s * 0.07, cy - 0.222, 1.56), (0.055, 0.02, 0.035), EYE, "Head", 0.008, 0.0, mat=EMBER)
    ring((0, cy, 1.665), 0.212, 0.025, 0.035, IRON_LIGHT, "Head", 20)
    # The brazier on top: a dish of coals, glowing embers heaped in it, a cage of iron bars, two hoops, prongs.
    lathe([(0, 1.7), (0.16, 1.7), (0.2, 1.74)], IRON, "Head", 16, (0, cy, 0))
    lathe([(0, 1.745), (0.17, 1.75), (0.31, 1.86)], COAL, "Head", 20, (0, cy, 0), shade=0.0)
    embers((0, cy, 1.8), 0.28, 0.17, 40, "Head", EMBERS, (0.07, 0.11))
    bars = 10
    for i in range(bars):
        a = (i + 0.5) / bars * TAU
        bottom = Vector((0.17 * math.sin(a), cy - 0.17 * math.cos(a), 1.72))
        top = Vector((0.385 * math.sin(a), cy - 0.385 * math.cos(a), 1.98))
        beam(bottom, top, 0.04, 0.028, IRON, "Head")
        prong = Vector((0.4 * math.sin(a), cy - 0.4 * math.cos(a), 2.06))
        beam(top, prong, 0.03, 0.022, IRON_LIGHT, "Head")
    ring((0, cy, 1.85), 0.29, 0.03, 0.035, IRON, "Head", 24)
    ring((0, cy, 1.965), 0.375, 0.035, 0.045, IRON_LIGHT, "Head", 24)
    # Arms: pauldron (a dome and a lame), mail upper arm, elbow cop, vambrace with a flared cuff, gauntlet.
    for side, s in (("r", -1), ("l", 1)):
        up, low, hd = head(f"upperarm_{side}"), head(f"lowerarm_{side}"), head(f"hand_{side}")
        y, z = up.y, up.z
        lathe([(0, 0.17), (0.12, 0.155), (0.2, 0.08), (0.235, -0.03), (0.225, -0.07)], IRON, f"upperarm_{side}", 16, (up.x + s * 0.05, y, z + 0.03), shade=0.2)
        lathe([(0.24, -0.06), (0.25, -0.14)], IRON_LIGHT, f"upperarm_{side}", 16, (up.x + s * 0.05, y, z + 0.03), shade=0.1)
        limb((up.x + s * 0.05, y, z), (low.x, y, z), 0.1, 0.095, IRON_DARK, f"upperarm_{side}", 10)
        ball((low.x, y, z), (0.11, 0.12, 0.12), IRON_LIGHT, f"lowerarm_{side}", 10, 6, 0.1)
        limb((low.x + s * 0.06, y, z), (hd.x - s * 0.05, y, z), 0.115, 0.13, IRON, f"lowerarm_{side}", 12)
        limb((hd.x - s * 0.09, y, z), (hd.x - s * 0.02, y, z), 0.15, 0.16, IRON_LIGHT, f"lowerarm_{side}", 12)
        hand(side, s, IRON_DARK, IRON, (0.16, 0.21, 0.17), 0.06, 0.08, 0.12)
    # Legs: mail thigh, knee cop, plate greave, sabaton.
    for side in ("r", "l"):
        th, calf, foot, toe = head(f"thigh_{side}"), head(f"calf_{side}"), head(f"foot_{side}"), head(f"ball_{side}")
        x = th.x
        limb((x, th.y, th.z - 0.02), (x, calf.y, calf.z), 0.12, 0.11, IRON_DARK, f"thigh_{side}", 10)
        ball((x, calf.y - 0.03, calf.z), (0.11, 0.1, 0.1), IRON_LIGHT, f"calf_{side}", 10, 6, 0.1)
        box((x, calf.y - 0.01, (calf.z + foot.z) / 2 + 0.03), (0.24, 0.25, calf.z - foot.z), IRON, f"calf_{side}", 0.04, 0.15)
        front = toe.y - 0.07
        box((x, (front + foot.y + 0.1) / 2, 0.07), (0.25, foot.y + 0.1 - front, 0.14), IRON_DARK, f"foot_{side}", 0.04, 0.12)
    build("Gardien_Braise", OUT, PREVIEW, 3.0, 1.0)


def phare():
    BLUE = srgb("#5a7ca0")
    PURPLE = srgb("#4a3f6b")
    IRON = srgb("#3d4048")
    IRON_DARK = srgb("#2a2c31")
    PANE = srgb("#ffe0a0")
    load_skeleton(SOURCE)
    chest = "spine_03"
    # The tower: a striped tabard from the shoulders to the waist (on the chest), a short flared skirt (pelvis).
    profile = [(0.12, 1.47), (0.2, 1.43), (0.215, 1.34), (0.225, 1.25), (0.235, 1.16), (0.245, 1.07), (0.252, 0.98)]
    stripes = [PURPLE, BLUE, PURPLE, BLUE, PURPLE, BLUE]
    lathe(profile, None, chest, 24, (0, 0.01, 0), colors=stripes, shade=0.1)

    def tabard_radius(z):
        for (r0, z0), (r1, z1) in zip(profile, profile[1:]):
            if z1 <= z <= z0:
                return r0 + (r1 - r0) * (z0 - z) / (z0 - z1)
        return profile[-1][0]

    lathe([(0.252, 1.0), (0.275, 0.92), (0.305, 0.85)], None, "pelvis", 24, (0, 0.01, 0), colors=[PURPLE, BLUE], shade=0.12)
    ring((0, 0.01, 0.855), 0.305, 0.02, 0.025, BRASS, "pelvis", 24)
    # Strap across the chest (along the tabard's front), belt with a pouch.
    points = []
    for i in range(5):
        t = i / 4
        x, z = -0.15 + 0.33 * t, 1.4 - 0.33 * t
        points.append(Vector((x, 0.01 + surface_y(tabard_radius(z), x, 0.008), z)))
    for a, b in zip(points, points[1:]):
        beam(a, b, 0.05, 0.02, LEATHER, chest)
    ring((0, 0.01, 1.0), 0.258, 0.03, 0.06, LEATHER, "pelvis", 24)
    box((0, -0.255, 1.0), (0.07, 0.02, 0.06), BRASS, "pelvis", 0.008, 0.0)
    box((0.19, -0.19, 0.93), (0.11, 0.07, 0.12), LEATHER, "pelvis", 0.02, 0.2, Matrix.Rotation(0.6, 3, "Z"))
    # Lamp head (on the head): collar, a dark drum with two glowing eyes, a gallery with its railing, the lantern
    # (glowing panes between iron mullions), the roof and its finial.
    h = head("Head")
    cy = h.y + 0.02
    ring((0, cy, 1.46), 0.17, 0.06, 0.06, IRON, "Head", 16)
    lathe([(0, 1.47), (0.16, 1.47), (0.16, 1.6), (0.175, 1.62), (0, 1.62)], IRON_DARK, "Head", 16, (0, cy, 0), shade=0.1)
    ring((0, cy, 1.49), 0.163, 0.02, 0.03, BRASS, "Head", 16)
    for s in (-1, 1):
        ball((s * 0.06, cy - 0.158, 1.54), (0.035, 0.02, 0.035), EYE, "Head", 8, 4, 0.0, mat=EMBER)
    lathe([(0, 1.62), (0.27, 1.62), (0.27, 1.65), (0, 1.65)], IRON, "Head", 20, (0, cy, 0), shade=0.0)
    posts = 12
    for i in range(posts):
        a = i / posts * TAU
        p = (0.255 * math.sin(a), cy - 0.255 * math.cos(a))
        beam((p[0], p[1], 1.65), (p[0], p[1], 1.735), 0.018, 0.018, IRON_DARK, "Head", 0.0)
    ring((0, cy, 1.735), 0.255, 0.022, 0.02, IRON_DARK, "Head", 20)
    ring((0, cy, 1.69), 0.255, 0.012, 0.012, IRON_DARK, "Head", 20)
    lathe([(0, 1.65), (0.14, 1.65), (0.14, 1.685), (0, 1.685)], IRON_DARK, "Head", 8, (0, cy, 0), shade=0.0)
    lathe([(0, 1.685), (0.12, 1.685), (0.12, 1.85), (0, 1.85)], PANE, "Head", 8, (0, cy, 0), shade=0.15, mat=LIGHT)
    for i in range(8):
        a = (i + 0.5) / 8 * TAU
        p = (0.122 * math.sin(a), cy - 0.122 * math.cos(a))
        beam((p[0], p[1], 1.685), (p[0], p[1], 1.85), 0.022, 0.022, IRON_DARK, "Head", 0.0)
    lathe([(0, 1.85), (0.17, 1.85), (0.17, 1.87), (0.04, 1.98), (0, 1.99)], IRON_DARK, "Head", 8, (0, cy, 0), shade=0.1)
    ball((0, cy, 1.99), (0.03, 0.03, 0.03), BRASS, "Head", 8, 4, 0.0)
    limb((0, cy, 2.0), (0, cy, 2.09), 0.022, 0.004, IRON, "Head", 8)
    # Mechanical arms: iron rods, brass rings at the joints, slim iron hands.
    for side, s in (("r", -1), ("l", 1)):
        up, low, hd = head(f"upperarm_{side}"), head(f"lowerarm_{side}"), head(f"hand_{side}")
        y, z = up.y, up.z
        ball((up.x, y, z + 0.01), (0.085, 0.085, 0.085), IRON, f"upperarm_{side}", 10, 6, 0.1)
        limb((up.x, y, z), (low.x, y, z), 0.045, 0.042, IRON, f"upperarm_{side}", 8)
        limb((low.x - s * 0.035, y, z), (low.x + s * 0.035, y, z), 0.062, 0.062, BRASS, f"lowerarm_{side}", 10)
        limb((low.x, y, z), (hd.x, y, z), 0.048, 0.054, IRON, f"lowerarm_{side}", 8)
        limb((hd.x - s * 0.05, y, z), (hd.x - s * 0.01, y, z), 0.066, 0.066, BRASS, f"lowerarm_{side}", 10)
        hand(side, s, IRON_DARK, IRON, (0.11, 0.14, 0.1), 0.033, 0.04, 0.1, 0.01)
    # Legs (below the cut tabard): iron rods, brass knee, dark boots.
    for side in ("r", "l"):
        th, calf, foot, toe = head(f"thigh_{side}"), head(f"calf_{side}"), head(f"foot_{side}"), head(f"ball_{side}")
        x = th.x
        limb((x, th.y, th.z), (x, calf.y, calf.z), 0.085, 0.07, IRON_DARK, f"thigh_{side}", 10)
        ball((x, calf.y - 0.01, calf.z), (0.07, 0.07, 0.07), BRASS, f"calf_{side}", 10, 6, 0.0)
        limb((x, calf.y, calf.z - 0.03), (x, foot.y, foot.z), 0.07, 0.09, IRON, f"calf_{side}", 10)
        limb((x, calf.y, calf.z - 0.1), (x, calf.y, calf.z - 0.06), 0.085, 0.085, BRASS, f"calf_{side}", 10)
        front = toe.y - 0.06
        box((x, (front + foot.y + 0.07) / 2, 0.075), (0.16, foot.y + 0.07 - front, 0.15), IRON_DARK, f"foot_{side}", 0.035, 0.12)
    build("Arcaniste_Phare", OUT, PREVIEW, 3.0, 1.05)


def bocal():
    TINT = srgb("#d8eef0")
    SCARF = srgb("#4c4c9c")
    SCARF_DARK = srgb("#3a3a7c")
    MANTLE = srgb("#5c4a7e")
    MANTLE_DARK = srgb("#4a3c66")
    WICKER = srgb("#a8804a")
    WICKER_DARK = srgb("#80603a")
    ROPE = srgb("#c4a46c")
    SLEEVE = srgb("#3f4160")
    SKIN = srgb("#c9a48a")
    PANTS = srgb("#393a4c")
    load_skeleton(SOURCE)
    # The jar is wider than the goblin's shoulders and hips: arms and legs set out to come out of it.
    shift_bones("upperarm_l", (0.19, 0, 0.1))
    shift_bones("upperarm_r", (-0.19, 0, 0.1))
    shift_bones("thigh_l", (0.06, 0, 0))
    shift_bones("thigh_r", (-0.06, 0, 0))
    body = "spine_01"
    cy = 0.01
    # The jar: clear glass with a thick lip, open at the top (the flame will rise from it, animated apart).
    jar = [(0, 0.55), (0.28, 0.55), (0.36, 0.66), (0.39, 0.85), (0.37, 1.05), (0.3, 1.2), (0.22, 1.3), (0.21, 1.4), (0.24, 1.44)]
    lathe(jar, TINT, body, 28, (0, cy, 0), shade=0.0, mat=GLASS)
    ring((0, cy, 1.445), 0.235, 0.045, 0.04, TINT, body, 28, mat=GLASS)

    def jar_radius(z):
        for (r0, z0), (r1, z1) in zip(jar, jar[1:]):
            if z0 <= z <= z1:
                return r0 + (r1 - r0) * (z - z0) / (z1 - z0)
        return 0.2

    # Inside: a heap of coals at the bottom, glowing specks floating (static), two glowing eyes near the front.
    embers((0, cy, 0.61), 0.33, 0.32, 64, body, EMBERS, (0.06, 0.1))
    local = random.Random(5)
    for _ in range(28):
        z = local.uniform(0.72, 1.22)
        r = (jar_radius(z) - 0.07) * math.sqrt(local.uniform(0, 1))
        a = local.uniform(0, TAU)
        size = local.uniform(0.012, 0.028)
        ball((r * math.sin(a), cy - r * math.cos(a), z), (size, size, size), local.choice(EMBERS), body, 6, 4, 0.0, mat=EMBER)
    for s in (-1, 1):
        ball((s * 0.09, cy - 0.29, 1.08), (0.045, 0.03, 0.06), EYE, body, 10, 6, 0.0, mat=EMBER)
    # Wicker basket round the bottom of the jar, a rope with its knot; pouches on the hips.
    basket = [(0, 0.54), (0.3, 0.54), (0.375, 0.58), (0.4, 0.62), (0.412, 0.66), (0.418, 0.7), (0.42, 0.74), (0.418, 0.78), (0.414, 0.82)]
    lathe(basket, None, body, 28, (0, cy, 0), colors=[WICKER_DARK, WICKER_DARK] + [WICKER, WICKER_DARK] * 3, shade=0.12)
    ring((0, cy, 0.83), 0.418, 0.04, 0.035, ROPE, body, 28)
    ball((0.12, cy - 0.43, 0.82), (0.05, 0.04, 0.045), ROPE, body, 8, 5, 0.1)
    for dx in (0.1, 0.14):
        beam((dx, cy - 0.44, 0.8), (dx + 0.02, cy - 0.44, 0.7), 0.025, 0.025, ROPE, body)
    for s in (-1, 1):
        box((s * 0.43, cy - 0.06, 0.7), (0.1, 0.15, 0.15), LEATHER, "pelvis", 0.03, 0.2)
    # Quilted mantle on the shoulders, open at the front (the jar shows), two rows of quilting.
    lathe([(0.24, 1.33), (0.32, 1.25), (0.4, 1.13), (0.435, 1.04)], None, body, 24, (0, cy, 0), start=0.85, span=TAU - 1.7, colors=[MANTLE, MANTLE_DARK, MANTLE], shade=0.15)
    # Knitted scarf round the neck of the jar, one end hanging in front.
    ring((0, cy, 1.3), 0.27, 0.1, 0.07, SCARF, body, 24)
    ring((0, cy, 1.37), 0.255, 0.09, 0.07, SCARF_DARK, body, 24)
    # The hanging end lies on the glass, on the right of the front, down to the basket.
    tail = []
    for i in range(4):
        z = 1.3 - 0.13 * i
        x = 0.16 + 0.03 * i
        tail.append(Vector((x, cy + surface_y(jar_radius(z), x, 0.035), z)))
    for a, b in zip(tail, tail[1:]):
        beam(a, b, 0.13, 0.05, SCARF, body, 0.012, 0.1)
    beam(tail[-1], tail[-1] + Vector((0.008, -0.004, -0.06)), 0.13, 0.05, SCARF_DARK, body, 0.01, 0.0)
    # Arms: puffed sleeves, leather bracers, bare hands.
    for side, s in (("r", -1), ("l", 1)):
        up, low, hd = head(f"upperarm_{side}"), head(f"lowerarm_{side}"), head(f"hand_{side}")
        y, z = up.y, up.z
        ball((up.x + s * 0.02, y, z + 0.01), (0.12, 0.12, 0.12), MANTLE, f"upperarm_{side}", 10, 6, 0.15)
        limb((up.x, y, z), (low.x, y, z), 0.1, 0.09, SLEEVE, f"upperarm_{side}", 10)
        limb((low.x - s * 0.02, y, z), (hd.x - s * 0.02, y, z), 0.085, 0.085, LEATHER, f"lowerarm_{side}", 10)
        for t in (0.3, 0.7):
            xx = low.x + (hd.x - low.x) * t
            limb((xx - 0.012, y, z), (xx + 0.012, y, z), 0.092, 0.092, srgb("#4e3524"), f"lowerarm_{side}", 10)
        hand(side, s, SKIN, SKIN, (0.11, 0.14, 0.11), 0.038, 0.05, 0.09, 0.012)
    # Legs: dark trousers, boots with a turned-down cuff.
    for side in ("r", "l"):
        th, calf, foot, toe = head(f"thigh_{side}"), head(f"calf_{side}"), head(f"foot_{side}"), head(f"ball_{side}")
        x = th.x
        limb((x, th.y, th.z), (x, calf.y, calf.z), 0.11, 0.095, PANTS, f"thigh_{side}", 10)
        limb((x, calf.y, calf.z + 0.02), (x, foot.y, foot.z + 0.05), 0.1, 0.105, LEATHER, f"calf_{side}", 10)
        limb((x, calf.y, calf.z - 0.02), (x, calf.y, calf.z + 0.05), 0.12, 0.12, srgb("#5e3f2a"), f"calf_{side}", 10)
        front = toe.y - 0.06
        box((x, (front + foot.y + 0.08) / 2, 0.06), (0.17, foot.y + 0.08 - front, 0.12), LEATHER, f"foot_{side}", 0.035, 0.12)
    build("Pretre_Bocal", OUT, PREVIEW, 2.6, 0.85)


{"brasero": brasero, "phare": phare, "bocal": bocal}[KIND]()
