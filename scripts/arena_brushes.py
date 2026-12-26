# Brushes shared by the painters of the 3v3 arena (paint-arena-drapes.py, -awnings.py, -stone.py, -carvings.py): numpy only.
import math
import numpy as np


def smooth(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def over(under, color, cover):
    return under + (np.asarray(color, dtype=float) - under) * np.asarray(cover)[..., None]


def noise(x, y, cx, cy, seed):
    """Value noise, 0 to 1, features of cx by cy metres."""
    grid = np.random.default_rng(seed).random((128, 128))
    u, v = x / cx + 40.3, y / cy + 40.7
    i, j = np.floor(u).astype(int), np.floor(v).astype(int)
    a, b = u - i, v - j
    a, b = a * a * (3 - 2 * a), b * b * (3 - 2 * b)
    g = lambda m, n: grid[(j + n) % 128, (i + m) % 128]
    return (g(0, 0) * (1 - a) + g(1, 0) * a) * (1 - b) + (g(0, 1) * (1 - a) + g(1, 1) * a) * b


def tones(shades, tone):
    """Three frank tones, with the edge a loaded brush leaves, and a stroke of light on the crests."""
    dark, mid, light = (np.array(c, dtype=float) for c in shades)
    paint = over(np.broadcast_to(dark, tone.shape + (3,)), mid, 0.65 * smooth(0.33, 0.39, tone) + 0.35 * smooth(0.12, 0.55, tone))
    paint = over(paint, light, 0.65 * smooth(0.62, 0.67, tone) + 0.35 * smooth(0.5, 0.95, tone))
    return over(paint, light * 0.4 + 153, 0.55 * smooth(0.86, 0.9, tone))


def star(x, y, size, points=4, waist=0.3, turn=0.0):
    """Less than 0 inside a star."""
    r, a = np.hypot(x, y), np.arctan2(x, -y) + turn
    k = np.abs(((a * points / (2 * math.pi)) + 0.5) % 1 - 0.5) * 2
    return r - size / (1 + (1 / waist - 1) * k)


def sun(x, y):
    r, a = np.hypot(x, y), np.arctan2(x, -y)
    rays = star(x, y, 0.38, 8, 0.4)
    short = star(x, y, 0.29, 8, 0.55, math.pi / 8)
    shape = np.minimum(np.minimum(rays, short), r - 0.17)
    # Cut in it: a ring between the disc and the rays, a spiral in the middle.
    ring = np.abs(r - 0.18) - 0.011
    spiral = np.where(r < 0.13, np.abs(((r / 0.052 - a / (2 * math.pi)) % 1) - 0.5) * 0.052 - 0.007, 1.0)
    return shape, np.minimum(ring, spiral)


def moon(x, y):
    shape = np.maximum(np.hypot(x + 0.02, y) - 0.31, 0.25 - np.hypot(x - 0.1, y + 0.035))
    shape = np.minimum(shape, star(x - 0.13, y + 0.04, 0.12, 4, 0.25))
    inner = np.abs(np.hypot(x - 0.03, y + 0.01) - 0.285) - 0.006
    return shape, np.where(np.hypot(x + 0.02, y) < 0.285, inner, 1.0)


def blur(field, reach, wrap=False):
    """Mean over a square of about reach pixels on each side."""
    for axis in (0, 1):
        pad = [(0, 0), (0, 0)]
        pad[axis] = (reach + 1, reach)
        total = np.cumsum(np.pad(field, pad, mode="wrap" if wrap else "edge"), axis=axis)
        size = 2 * reach + 1
        field = (np.take(total, range(size, total.shape[axis]), axis) - np.take(total, range(0, total.shape[axis] - size), axis)) / size
    return field


def carved(height, base=0.56, strength=1.0, hollow=7, wrap=False):
    """The tone (see tones) of a surface from its height, in painted pixels: lit from above, from the left; dark where it
    is lower than what surrounds it."""
    around = np.pad(height, 1, mode="wrap" if wrap else "edge")
    across, down = (around[1:-1, 2:] - around[1:-1, :-2]) / 2, (around[2:, 1:-1] - around[:-2, 1:-1]) / 2
    return base + strength * (0.55 * np.tanh(across) + 0.75 * np.tanh(down)) - 0.09 * np.clip(blur(height, hollow, wrap) - height, -1.2, 5)
