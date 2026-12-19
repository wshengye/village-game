"""
trees.py - River Bend's trees, bushes and reeds as real 3D models, for Unreal to light and photograph.

The tree sprites used to be rendered in Blender from a few big spheres of leaves in two or three flat tones.
Here every crown is thousands of separate leaves (and every bare winter tree a tangle of twigs), so Unreal's
sun and soft sky give it light and shade through the leaves. The shapes and colours are the same ones
blender/build_sprites.py uses (TREE_SHAPES, SEASON_LOOKS and RAMPS, read by sprite_spec.py), so the trees
keep their outline and their palette.

Run from the repo root:   npm run trees        (Blender's Python; writes unreal/build/trees/<tree>.glb)
Then bake_trees.py in Unreal, then finish_trees.py.

Coordinates: build_sprites.py works in Blender's (x right, y away from the camera, z up); glTF wants
(x right, y up, z towards the camera), so a point (x, y, z) goes in as (x, z, -y).
"""

import math
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from sprite_spec import RAMPS, SEASON_LOOKS, SEASONS, TREE_KINDS, TREE_SHAPES   # noqa: E402
from tiles import REPO, Tile                                                    # noqa: E402

OUT = os.path.join(REPO, "unreal", "build", "trees")

# ── How full and how fine (tweak these) ──────────────────────────────────────────────────────────────
LEAVES_PER_M2 = 170      # leaves per square metre of crown surface: more = fuller crowns, fewer gaps
LEAF = (0.26, 0.14)      # leaf length and width in metres (giant for real leaves: each is a clump of about 6 x 3 game pixels)
LEAF_TILT = 0.25         # how far leaves turn away from their lobe's surface: more = speckled light, less = smooth lobes
MIX = 0.1                # share of a lobe's leaves in the season's other colours (autumn reds among the oranges)
CORE = 0.72              # a dark inner crown this share of each blob's size, so gaps show shade, not sky
NEEDLE_TUFTS = 320       # pine needle tufts per square metre of tier
NEEDLE_TILT = 0.2        # how far tufts turn away from the tier's surface: more = shaggier, less = smoother tiers
SNOW_LINE = 0.12         # pine snow: how far down each tier the snow reaches (0 = its bottom edge, 1 = its tip)
SNOW_SCALLOP = 0.14      # how deep the scallops along the snow's lower edge hang
SCALLOPS = 9             # scallops round each tier
SNOW_LIFT = 0.09         # how far the snow sits out over the needles, in metres
TWIG_LEVELS = 2          # winter: how many times bare twigs split


def g(p):
    """A build_sprites.py point (x right, y away, z up) as glTF (x right, y up, z towards us)."""
    return (p[0], p[2], -p[1])


def unit(v):
    v = np.asarray(v, float)
    return v / max(np.linalg.norm(v), 1e-9)


class Model(Tile):
    """A Tile with the extra pieces a tree needs: tapering rods and flat leaves."""

    def shade(self, ramp, tone=1):
        """A material from a colour ramp: tone 0 = its light colour, 1 = mid, 2 = shadow."""
        cols = RAMPS[ramp]
        c = cols[min(tone, len(cols) - 1)]
        key = f"{ramp}{tone}"
        if key not in self.mats:
            self.material(key, c, 0.9)
        return key

    def leafy_mat(self, key):
        self.double.add(key)
        return key

    def taper(self, mat, a, b, ra, rb, sides=10):
        a, b = np.asarray(a, float), np.asarray(b, float)
        d = b - a
        L = np.linalg.norm(d)
        if L < 1e-6:
            return
        w = d / L
        u = unit(np.cross(w, [0, 1, 0] if abs(w[1]) < 0.9 else [1, 0, 0]))
        v = np.cross(w, u)
        ang = np.arange(sides) * 2 * math.pi / sides
        ring = np.outer(np.cos(ang), u) + np.outer(np.sin(ang), v)
        slope = (ra - rb) / L
        n = unit_rows(ring + slope * w)
        V = np.concatenate([a + ra * ring, b + rb * ring, [a], [b]])
        N = np.concatenate([n, n, [-w], [w]])
        I = []
        for i in range(sides):
            j = (i + 1) % sides
            I += [i, sides + i, sides + j, i, sides + j, j, 2 * sides, j, i, 2 * sides + 1, sides + i, sides + j]
        self.add(mat, V, N, I)

    def leaf(self, mat, p, n, l, w, rng):
        """One flat leaf: a diamond at p facing n."""
        n = unit(n)
        u = unit(np.cross(n, rng.normal(size=3)))
        v = np.cross(n, u)
        p = np.asarray(p, float)
        V = [p - u * l / 2, p - v * w / 2, p + u * l / 2, p + v * w / 2]
        self.add(mat, V, [n] * 4, [0, 1, 2, 0, 2, 3])


def unit_rows(a):
    return a / np.maximum(np.linalg.norm(a, axis=1, keepdims=True), 1e-9)


def crown(m, c, r, ramps, rng, blossom=None, blossom_n=0):
    """One blob of a leafy crown: a dark core, then leaves thick on its surface."""
    c = np.asarray(g(c), float)
    radii = np.array([r, r * 0.92, r])
    m.lump(m.shade(ramps[0], 2), c, radii * CORE, rough=0.08, rng=rng)
    n = int(LEAVES_PER_M2 * 4 * math.pi * r * r)
    main = ramps[0]
    for _ in range(n):
        d = unit(rng.normal(size=3))
        depth = 1 - 0.35 * rng.random() ** 2
        p = c + d * radii * depth
        ramp = main if rng.random() > MIX or len(ramps) == 1 else ramps[rng.integers(1, len(ramps))]
        tone = 0 if rng.random() < 0.3 else 1
        mat = m.leafy_mat(m.shade(ramp, tone))
        m.leaf(mat, p, d + rng.normal(0, LEAF_TILT, 3), LEAF[0] * rng.uniform(0.8, 1.2), LEAF[1] * rng.uniform(0.8, 1.2), rng)
    for _ in range(blossom_n):
        d = unit(rng.normal(size=3) + np.array([0, 0.3, 0.5]))
        p = c + d * radii * 1.01
        m.lump(m.shade(blossom, 0 if rng.random() < 0.6 else 1), p, (0.05, 0.045, 0.05), rough=0.1, rng=rng, seg=8, rings=5)


def snow_on(m, a, b, r, rng):
    """Snow lying along the top of a branch, if it slopes gently enough to hold it."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    d = b - a
    if np.linalg.norm(d) < 1e-6 or unit(d)[1] > 0.75:
        return
    for f in np.linspace(0.15, 0.85, max(1, int(np.linalg.norm(d) / 0.12))):
        if rng.random() < 0.75:
            p = a + d * f + np.array([0, r * 0.9, 0])
            m.lump(m.shade("snow", 0), p, (r * 1.3, r * 0.7, r * 1.3), rough=0.15, rng=rng, seg=8, rings=5)


def leafy(m, spec, look, rng):
    bare = look.get("leaves") is None
    snow = bool(look.get("snow"))
    bark = spec["bark"]
    b_mid, b_light = m.shade(bark, 1), m.shade(bark, 0)
    for a, b, ra, rb in spec["trunk"] + spec.get("extra", []):
        m.taper(b_mid, g(a), g(b), ra, rb)
        if snow:
            snow_on(m, g(a), g(b), rb, rng)
    if spec.get("flare"):
        m.taper(b_mid, g((0, 0, 0)), g((0, 0, 0.45)), spec["flare"], spec["trunk"][0][2] * 0.9)
    if spec.get("marks"):
        for z, x in [(0.55, -0.04), (0.95, 0.07), (1.35, -0.02), (1.85, 0.05), (2.3, 0.0)]:
            m.lump(m.shade("bark_mark", 0), g((x + 0.06 * z / 1.5, -0.13 + 0.02 * z, z)), (0.07, 0.03, 0.03))
    fork = np.array(spec["fork"], float)
    br = spec["branch_r"]
    for c, r in spec["blobs"]:
        c = np.array(c, float)
        end = fork + (c - fork) * (1.0 if bare else 0.7)
        m.taper(b_mid, g(fork), g(end), br, br * 0.5, sides=8)
        if snow:
            snow_on(m, g(fork), g(end), br * 0.6, rng)
    if bare:
        for c, r in spec["blobs"]:
            c = np.array(c, float)
            out = unit(c - fork)
            stack = [(c, out, r, 0.05)]
            for level in range(TWIG_LEVELS + 1):
                nxt = []
                for p0, dirv, reach, rad in stack:
                    for _ in range(spec["twigs"] if level == 0 else 3):
                        d = unit(dirv * 0.8 + rng.uniform(-0.9, 0.9, 3) + np.array([0, 0, 0.35]))
                        tip = p0 + d * reach * rng.uniform(0.55, 0.9)
                        m.taper(b_light if level else b_mid, g(p0), g(tip), rad, rad * 0.6, sides=6)
                        if snow and level < 2:
                            snow_on(m, g(p0), g(tip), rad * 0.9, rng)
                        nxt.append((p0 + (tip - p0) * rng.uniform(0.5, 0.9), d, reach * 0.55, rad * 0.6))
                stack = nxt
        return
    ramps = look["leaves"]
    for i, (c, r) in enumerate(spec["blobs"]):
        here = ramps[i % len(ramps):] + ramps[: i % len(ramps)]
        crown(m, c, r, here, rng, look.get("blossom"), spec.get("blossom", 0) * 6 if look.get("blossom") else 0)


def pine(m, spec, look, rng):
    snow = bool(look.get("snow"))
    a, b, ra, rb = spec["trunk"]
    m.taper(m.shade(spec["bark"], 1), g(a), g(b), ra, rb)
    m.taper(m.shade(spec["bark"], 1), g((0, 0, 0)), g((0, 0, 0.3)), ra * 1.5, ra)
    needles = look["needles"]
    for z, R, h, dx in spec["tiers"]:
        base, apex = np.array(g((dx, 0, z))), np.array(g((dx, 0, z + h)))
        # a dark inner cone, then tufts of needles all over its surface, drooping outwards
        m.taper(m.shade(needles, 1), base + np.array([0, 0.05, 0]), apex - np.array([0, 0.1, 0]), R * 0.8, 0.02, sides=14)
        slant = math.hypot(R, h)
        n = int(NEEDLE_TUFTS * math.pi * R * slant)
        for _ in range(n):
            f = 1 - math.sqrt(rng.random())          # more round the wide bottom
            ang = rng.uniform(0, 2 * math.pi)
            rad = R * (1 - f) * rng.uniform(0.85, 1.05)
            p = base + np.array([math.cos(ang) * rad, f * h, math.sin(ang) * rad])
            outward = np.array([math.cos(ang), 0.0, math.sin(ang)])
            normal = unit(outward * h + np.array([0, R, 0]))
            tone = 0 if rng.random() < 0.6 else 1
            mat = m.leafy_mat(m.shade(needles, tone))
            m.leaf(mat, p, normal + rng.normal(0, NEEDLE_TILT, 3), 0.2 * rng.uniform(0.8, 1.2), 0.06, rng)
        if snow:
            snow_cap(m, base, R, h, rng)


def snow_cap(m, base, R, h, rng, sides=64, rows=8):
    """A blanket of snow over the top of one pine tier, its lower edge hanging in scallops."""
    phase = rng.uniform(0, 2 * math.pi)
    ang = np.arange(sides) * 2 * math.pi / sides
    edge = SNOW_LINE + SNOW_SCALLOP * (0.5 + 0.5 * np.cos(SCALLOPS * ang + phase)) + rng.uniform(-0.02, 0.02, sides)
    out = np.stack([np.cos(ang), np.zeros(sides), np.sin(ang)], 1)
    up = np.array([0.0, 1.0, 0.0])
    norm = unit_rows(out * h + up * R)
    V, N = [], []
    for k in range(rows + 1):
        f = 1 - (1 - edge) * k / rows
        rad = R * (1 - f) + SNOW_LIFT
        V.append(base + out * rad[:, None] + up * (f * h + SNOW_LIFT)[:, None])
        N.append(norm)
    # a rounded lip under the edge, so it reads as a layer with some depth
    V.append(V[-1] - up * 0.07 - out * 0.05)
    N.append(unit_rows(out - up * 0.6))
    V, N = np.concatenate(V), np.concatenate(N)
    I = []
    for k in range(rows + 1):
        for i in range(sides):
            j = (i + 1) % sides
            a, b, c, d = k * sides + i, k * sides + j, (k + 1) * sides + j, (k + 1) * sides + i
            I += [a, d, c, a, c, b]
    m.add(m.shade("snow", 0), V, N, I)


def reeds(m, spec, look, rng):
    blade = look["blades"]
    for i in range(spec["blades"]):
        ang = rng.uniform(0, 2 * math.pi)
        rr = math.sqrt(rng.random()) * spec["radius"]
        base = np.array([rr * math.cos(ang), rr * math.sin(ang), 0.0])
        out = np.array([math.cos(ang), math.sin(ang), 0.0])
        if i < spec["blades"] // 4:
            h = spec["height"] * rng.uniform(0.45, 0.6)
            l1, l2 = rng.uniform(28, 40), rng.uniform(55, 75)
        else:
            h = spec["height"] * rng.uniform(0.65, 1.0)
            l1, l2 = rng.uniform(8, 24), rng.uniform(22, 52)
        d1 = out * math.sin(math.radians(l1)) + np.array([0, 0, math.cos(math.radians(l1))])
        d2 = out * math.sin(math.radians(l2)) + np.array([0, 0, math.cos(math.radians(l2))])
        mid = base + d1 * h * 0.55
        top = mid + d2 * h * 0.45
        tone = 0 if rng.random() < 0.35 else 1
        m.taper(m.shade(blade, tone), g(base), g(mid), 0.04, 0.03, sides=5)
        m.taper(m.shade(blade, tone), g(mid), g(top), 0.03, 0.005, sides=5)
    for i in range(spec["cattails"]):
        ang = rng.uniform(0, 2 * math.pi)
        rr = math.sqrt(rng.random()) * spec["radius"] * 0.7
        base = np.array([rr * math.cos(ang), rr * math.sin(ang), 0.0])
        tip = base + np.array([math.cos(ang) * 0.22, math.sin(ang) * 0.22, spec["height"] * rng.uniform(0.9, 1.1)])
        m.taper(m.shade(blade, 1), g(base), g(tip), 0.022, 0.016, sides=5)
        head = base + (tip - base) * 0.84
        m.lump(m.shade("cattail", 1), g(head), (0.05, 0.1, 0.05), seg=8, rings=6)


def build(kind, variant, season):
    name = f"{kind}_{variant}"
    spec = TREE_SHAPES[name]
    look = SEASON_LOOKS[spec["kind"]][season]
    m = Model(f"{name}_{season}")
    m.double = set()
    rng = np.random.default_rng(spec["seed"] * 10 + SEASONS.index(season))
    {"leafy": leafy, "pine": pine, "reeds": reeds}[spec["kind"]](m, spec, look, rng)
    return m


def main():
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    only = args[args.index("--only") + 1].split(",") if "--only" in args else None
    names = []
    for kind, variant in TREE_KINDS:
        for season in SEASONS:
            n = f"{kind}_{variant}_{season}"
            names.append(n)
            if only and n not in only and f"{kind}_{variant}" not in only:
                continue
            build(kind, variant, season).write(OUT)
    import json
    with open(os.path.join(OUT, "trees.json"), "w") as f:
        json.dump({"trees": names}, f, indent=1)


if __name__ == "__main__":
    main()
