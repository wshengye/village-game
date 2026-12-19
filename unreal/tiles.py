"""
tiles.py - real 3D geometry for River Bend's surface textures, to be lit and photographed in Unreal.

Step 1 of 3 (see unreal/README.md):
    1. tiles.py    builds each material from real pieces (straw, stones, bricks, boards) as a .glb
    2. bake.py     runs inside Unreal: lights each tile and photographs it from straight above
    3. finish.py   shrinks each photo to the game's 24 pixels per metre and snaps it to the palette

Run from the repo root with Blender's Python (it has numpy):
    "$BLENDER" -b --factory-startup -P unreal/tiles.py -- [--only thatch,brick]

Every tile is 2 m x 2 m (48 x 48 pixels in the game, like the hand-painted textures it replaces) and
repeats without a seam: pieces may hang over an edge, because Unreal lays the tile out 3 x 3 and
photographs only the middle one, so the overhang shows up on the far side.

Coordinates (glTF, metres): the tile lies on the ground, x = "up" in the texture (up the wall or the
roof), z = to the right, y = out of the surface towards the camera. Piece sizes follow the old painted
textures' layouts (a brick course is 3 pixels = 12.5 cm, a board 6 pixels = 25 cm), so the pattern still
reads at pixel size; Unreal adds the light and shade.

Nothing is random except seeded generators, so a rerun gives the same files.
"""

import json
import math
import os
import re
import struct
import sys

import numpy as np

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(REPO, "unreal", "build", "geo")
TILE = 2.0          # metres per tile
PX = TILE / 48      # one game pixel, in metres (4.17 cm)


# ── The game palette (read from src/pixeltex.ts, so there is one list) ─────────────────────────────

def palette():
    src = open(os.path.join(REPO, "src", "pixeltex.ts")).read()
    block = src[src.index("export const C = {"):]
    block = block[:block.index("};")]
    return {k: v for k, v in re.findall(r"(\w+): '(#[0-9a-fA-F]{6})'", block)}


PAL = palette()


def linear(name_or_hex):
    """A palette colour (name or #hex) as linear RGB, the way glTF wants base colours."""
    h = PAL.get(name_or_hex, name_or_hex)
    c = np.array([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)])
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


# ── A mesh built up piece by piece, one batch per material ─────────────────────────────────────────

class Tile:
    def __init__(self, name):
        self.name = name
        self.mats = {}     # material name -> (linear rgb, roughness)
        self.parts = {}    # material name -> list of (V, N, I)

    def material(self, key, colour, rough=0.85):
        self.mats[key] = (linear(colour), rough)
        return key

    def add(self, mat, V, N, I):
        V, N, I = np.asarray(V, np.float32), np.asarray(N, np.float32), np.asarray(I, np.int64).reshape(-1, 3)
        # every triangle must wind counter-clockwise seen from outside (glTF's rule), or Unreal hides it:
        # turn round any whose winding disagrees with its normals
        face = np.cross(V[I[:, 1]] - V[I[:, 0]], V[I[:, 2]] - V[I[:, 0]])
        wrong = (face * (N[I[:, 0]] + N[I[:, 1]] + N[I[:, 2]])).sum(1) < 0
        I[wrong] = I[wrong][:, ::-1]
        self.parts.setdefault(mat, []).append((V, N, I.ravel().astype(np.uint32)))

    # pieces ---------------------------------------------------------------------------------------

    def plane(self, mat, y=0.0, margin=1.0):
        """The backing behind everything (mortar, the roof under the thatch), a little past the tile."""
        a, b = -margin, TILE + margin
        V = [(a, y, a), (b, y, a), (b, y, b), (a, y, b)]
        self.add(mat, V, [(0, 1, 0)] * 4, [0, 2, 1, 0, 3, 2])

    def box(self, mat, centre, size, R=None):
        """A box: centre (x, y, z), size (along x, y, z), turned by the 3x3 matrix R."""
        c = np.asarray(centre, float)
        h = np.asarray(size, float) / 2
        R = np.eye(3) if R is None else R
        V, N, I = [], [], []
        for axis in range(3):
            for sgn in (-1, 1):
                n = np.zeros(3); n[axis] = sgn
                u = np.zeros(3); u[(axis + 1) % 3] = 1
                v = np.cross(n, u)
                k = len(V)
                for du, dv in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                    p = n * h[axis] + u * du * h[(axis + 1) % 3] + v * dv * h[(axis + 2) % 3]
                    V.append(c + R @ p)
                    N.append(R @ n)
                I += [k, k + 1, k + 2, k, k + 2, k + 3]
        self.add(mat, V, N, I)

    def rod(self, mat, a, b, r, sides=6, caps=True):
        """A round rod (a straw, a stick, a log) from point a to point b."""
        a, b = np.asarray(a, float), np.asarray(b, float)
        d = b - a
        L = np.linalg.norm(d)
        if L < 1e-6:
            return
        w = d / L
        u = np.cross(w, [0, 1, 0] if abs(w[1]) < 0.9 else [1, 0, 0]); u /= np.linalg.norm(u)
        v = np.cross(w, u)
        ang = np.arange(sides) * 2 * math.pi / sides
        ring = np.outer(np.cos(ang), u) + np.outer(np.sin(ang), v)
        V = np.concatenate([a + r * ring, b + r * ring])
        N = np.concatenate([ring, ring])
        I = []
        for i in range(sides):
            j = (i + 1) % sides
            I += [i, sides + i, sides + j, i, sides + j, j]
        V, N = list(V), list(N)
        if caps:
            for centre, normal, off in ((a, -w, 0), (b, w, sides)):
                k = len(V)
                V.append(centre); N.append(normal)
                for i in range(sides):
                    V.append(V[off + i]); N.append(normal)
                for i in range(sides):
                    j = (i + 1) % sides
                    I += [k, k + 1 + j, k + 1 + i] if off == 0 else [k, k + 1 + i, k + 1 + j]
        self.add(mat, V, N, I)

    def lump(self, mat, centre, radii, R=None, seg=12, rings=7, squash_top=1.0, rough=0.0, rng=None):
        """A rounded lump (a field stone, a cobble, a clod): an ellipsoid, made knobbly by `rough`
        (0 = smooth, 0.15 = a field stone), with soft normals from its own shape."""
        c, r = np.asarray(centre, float), np.asarray(radii, float)
        R = np.eye(3) if R is None else R
        jit = (rng or np.random.default_rng(0)).normal(0, rough, (rings + 1, seg)) if rough else np.zeros((rings + 1, seg))
        jit[0, :], jit[-1, :] = jit[0].mean(), jit[-1].mean()
        V, I = [], []
        for i in range(rings + 1):
            th = math.pi * i / rings
            for j in range(seg):
                ph = 2 * math.pi * j / seg
                s = np.array([math.sin(th) * math.cos(ph), math.cos(th), math.sin(th) * math.sin(ph)])
                if s[1] > 0:
                    s[1] *= squash_top
                V.append(c + R @ (s * r * (1 + jit[i, j])))
        for i in range(rings):
            for j in range(seg):
                a, b = i * seg + j, i * seg + (j + 1) % seg
                I += [a, b + seg, a + seg, a, b, b + seg]
        V = np.array(V)
        I = np.array(I).reshape(-1, 3)
        f = np.cross(V[I[:, 1]] - V[I[:, 0]], V[I[:, 2]] - V[I[:, 0]])
        N = np.zeros_like(V)
        for k in range(3):
            np.add.at(N, I[:, k], f)
        out = V - c
        N = np.where((N * out).sum(1, keepdims=True) < 0, -N, N)    # pointing outwards
        N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
        self.add(mat, V, N, I.ravel())

    def field(self, height, material, res=192):
        """A bumpy surface over the whole tile (plaster, bark, packed earth): height(x, z) in metres and
        material(x, z, h) -> material name, both must repeat every TILE so the edges join."""
        n = res
        xs = (np.arange(n + 1) / n) * TILE
        X, Z = np.meshgrid(xs, xs, indexing="ij")
        H = height(X, Z)
        e = TILE / n
        dx = (height(X + e, Z) - height(X - e, Z)) / (2 * e)
        dz = (height(X, Z + e) - height(X, Z - e)) / (2 * e)
        Nn = np.stack([-dx, np.ones_like(H), -dz], -1)
        Nn /= np.linalg.norm(Nn, axis=-1, keepdims=True)
        P = np.stack([X, H, Z], -1)
        cx, cz = (X[:-1, :-1] + X[1:, 1:]) / 2, (Z[:-1, :-1] + Z[1:, 1:]) / 2
        mats = material(cx, cz, (H[:-1, :-1] + H[1:, 1:]) / 2)
        for m in np.unique(mats):
            ii, jj = np.nonzero(mats == m)
            quads = np.stack([np.stack([ii, jj], -1), np.stack([ii + 1, jj], -1), np.stack([ii + 1, jj + 1], -1), np.stack([ii, jj + 1], -1)], 1)
            V = P[quads[..., 0], quads[..., 1]].reshape(-1, 3)
            N = Nn[quads[..., 0], quads[..., 1]].reshape(-1, 3)
            k = np.arange(len(ii)) * 4
            I = np.stack([k, k + 2, k + 1, k, k + 3, k + 2], 1).ravel()
            self.add(str(m), V, N, I)

    # output ---------------------------------------------------------------------------------------

    def write(self, out=None):
        out = out or OUT
        os.makedirs(out, exist_ok=True)
        blob = bytearray()
        views, accessors, prims, materials = [], [], [], []

        def put(arr, target):
            while len(blob) % 4:
                blob.append(0)
            views.append({"buffer": 0, "byteOffset": len(blob), "byteLength": arr.nbytes, "target": target})
            blob.extend(arr.tobytes())
            return len(views) - 1

        for mi, (key, parts) in enumerate(sorted(self.parts.items())):
            V = np.concatenate([p[0] for p in parts]).astype(np.float32)
            N = np.concatenate([p[1] for p in parts]).astype(np.float32)
            N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
            offs = np.cumsum([0] + [len(p[0]) for p in parts[:-1]])
            I = np.concatenate([p[2] + o for p, o in zip(parts, offs)]).astype(np.uint32)
            pv = put(V, 34962); nv = put(N, 34962); iv = put(I, 34963)
            accessors += [
                {"bufferView": pv, "componentType": 5126, "count": len(V), "type": "VEC3",
                 "min": V.min(0).tolist(), "max": V.max(0).tolist()},
                {"bufferView": nv, "componentType": 5126, "count": len(N), "type": "VEC3"},
                {"bufferView": iv, "componentType": 5125, "count": len(I), "type": "SCALAR"},
            ]
            a = len(accessors) - 3
            prims.append({"attributes": {"POSITION": a, "NORMAL": a + 1}, "indices": a + 2, "material": mi})
            rgb, rough = self.mats[key]
            materials.append({"name": f"{self.name}_{key}", "doubleSided": key in getattr(self, "double", ()),
                              "pbrMetallicRoughness": {
                "baseColorFactor": [float(rgb[0]), float(rgb[1]), float(rgb[2]), 1.0],
                "metallicFactor": 0.0, "roughnessFactor": float(rough)}})
        while len(blob) % 4:
            blob.append(0)
        doc = {"asset": {"version": "2.0", "generator": "River Bend tiles.py"}, "scene": 0,
               "scenes": [{"nodes": [0]}], "nodes": [{"mesh": 0, "name": self.name}],
               "meshes": [{"name": self.name, "primitives": prims}], "materials": materials,
               "accessors": accessors, "bufferViews": views, "buffers": [{"byteLength": len(blob)}]}
        js = json.dumps(doc).encode()
        js += b" " * (-len(js) % 4)
        path = os.path.join(out, f"{self.name}.glb")
        with open(path, "wb") as f:
            f.write(struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(blob)))
            f.write(struct.pack("<II", len(js), 0x4E4F534A)); f.write(js)
            f.write(struct.pack("<II", len(blob), 0x004E4942)); f.write(bytes(blob))
        tris = sum(len(p[2]) for ps in self.parts.values() for p in ps) // 3
        print(f"  {self.name}: {tris} triangles, {len(self.parts)} materials -> {os.path.relpath(path, REPO)}")


def turn(yaw=0.0, pitch=0.0, roll=0.0):
    """A rotation: yaw about y (out of the surface), pitch about z (tips a piece up the x axis), roll about x."""
    cy, sy, cp, sp, cr, sr = math.cos(yaw), math.sin(yaw), math.cos(pitch), math.sin(pitch), math.cos(roll), math.sin(roll)
    Ry = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]])
    Rz = np.array([[cp, -sp, 0], [sp, cp, 0], [0, 0, 1]])
    Rx = np.array([[1, 0, 0], [0, cr, -sr], [0, sr, cr]])
    return Ry @ Rz @ Rx


# ── The recipes ──────────────────────────────────────────────────────────────────────────────────────
# Each builds one tile. Numbers in metres unless named in pixels (PX = 4.17 cm).

def calib():
    """Not a texture: a flat 50% grey card with a red mark at the top left, to set the brightness
    and check which way up the photos come out."""
    t = Tile("calib")
    grey = "#bcbcbc"   # sRGB 188 = linear 0.5
    t.material("grey", grey, 0.9)
    t.material("mark", "#c03020", 0.9)
    t.plane("grey")
    t.box("mark", (1.8, 0.02, 0.2), (0.2, 0.04, 0.2))
    return t


def thatch():
    """Thatch: courses of straw bundles, butt ends down, each course lapping over the one below
    (the old texture drew a course line every 8 pixels = 33 cm)."""
    t, r = Tile("thatch"), np.random.default_rng(7)
    t.material("under", "wood", 0.95)
    shades = {"straw": 0.9, "tan": 0.9, "oak": 0.92, "wood": 0.95}
    for k, rough in shades.items():
        t.material(k, k, rough)
    t.plane("under")
    course = 8 * PX
    for row in range(6):
        x0 = row * course
        for layer in range(2):
            z = r.uniform(0, 0.01)
            while z < TILE:
                # a bundle of strands sharing a shade
                n = int(r.integers(3, 8))
                base = r.choice(["straw", "tan", "oak", "wood"], p=[0.32, 0.38, 0.2, 0.1])
                lift = r.uniform(0.025, 0.05) + layer * 0.015     # butt ends stand proud of the roof
                for _ in range(n):
                    rad = r.uniform(0.0035, 0.0065)
                    butt = x0 - r.uniform(0.0, 0.03)
                    top = x0 + r.uniform(0.38, 0.5)
                    dz = r.normal(0, 0.012)
                    shade = base if r.random() < 0.75 else r.choice(list(shades))
                    t.rod(shade, (butt, lift + r.uniform(0, 0.01), z), (top, 0.004, z + dz), rad, sides=5)
                    z += rad * r.uniform(1.3, 1.9)
                z += r.uniform(0.0, 0.006)
    return t


def rubble():
    """Rubble walling: rounded field stones in rough courses, sunk in dark mortar
    (the old texture: stones 4-9 x 3-4 pixels in rows of 5 pixels)."""
    t, r = Tile("rubble"), np.random.default_rng(139)
    t.material("mortar", "slate", 0.95)
    for k in ("stone", "pebble", "frost", "fleece"):
        t.material(k, k, 0.8)
    t.plane("mortar")
    y_row = 0.0
    while y_row < TILE:
        h = r.uniform(3, 4.6) * PX
        z = r.uniform(-4, 0) * PX
        while z < TILE:
            w = r.uniform(4, 9) * PX
            k = r.choice(["stone", "pebble", "frost", "fleece"], p=[0.45, 0.35, 0.12, 0.08])
            centre = (y_row + h / 2 + r.normal(0, 0.006), 0.012, z + w / 2)
            t.lump(k, centre, (h / 2 * 1.08, r.uniform(0.04, 0.065), w / 2 * 1.06), turn(yaw=r.normal(0, 0.12)),
                   squash_top=0.65, rough=0.09, rng=r, seg=14, rings=8)
            z += w + r.uniform(0.25, 0.6) * PX
        y_row += h + r.uniform(0.25, 0.5) * PX
    return t


def row_x(py):
    """The top edge of pixel row py (0 = the top of the texture), as x."""
    return TILE - py * PX


def wave(seed, X, Z, lo=2, hi=7, n=9, amp=1.0):
    """Smooth bumps that repeat every TILE (a sum of waves with whole numbers of crests per tile)."""
    r = np.random.default_rng(seed)
    out = np.zeros_like(X, dtype=float)
    for _ in range(n):
        fx, fz = r.integers(-hi, hi + 1), r.integers(-hi, hi + 1)
        f = math.hypot(fx, fz)
        if f < lo or f > hi:
            continue
        out += np.sin(2 * math.pi * (fx * X + fz * Z) / TILE + r.uniform(0, 2 * math.pi)) / f
    return out * amp


def pick(seed, X, Z, table, lo=4, hi=14):
    """Patches of colour: table is [(material, share)], laid out by smooth repeating bumps."""
    v = wave(seed, X, Z, lo, hi, 24)
    v = (v - v.min()) / max(1e-9, v.max() - v.min())
    out = np.empty(X.shape, dtype=object)
    q = np.quantile(v, np.cumsum([s for _, s in table]) / sum(s for _, s in table))
    out[...] = table[-1][0]
    for (m, _), edge in reversed(list(zip(table, q))):
        out[v <= edge] = m
    return out


def courses(t, r, row_px, width_px, gap_px, colours, make, stagger=0.5, start_px=0):
    """Rows of pieces (bricks, blocks, slates): row_px tall, width_px wide (a number or a chooser), with
    gap_px of joint around each; make(material, x_top, x_bottom, z_left, z_right) builds one."""
    py = start_px
    row = 0
    while py < 48:
        x_top, x_bot = row_x(py), row_x(py + row_px - gap_px)
        z = -(row % 2) * stagger * (width_px if isinstance(width_px, (int, float)) else 8) * PX
        while z < TILE:
            w = (width_px if isinstance(width_px, (int, float)) else width_px(r)) * PX
            names, weights = zip(*colours)
            k = r.choice(names, p=np.array(weights) / sum(weights))
            make(k, x_top, x_bot, z, z + w - gap_px * PX)
            z += w
        py += row_px
        row += 1


def wattle():
    """Wattle: thin rods woven in and out of upright stakes every 6 pixels (25 cm), with clay
    smeared over here and there, on huts and fences."""
    t, r = Tile("wattle"), np.random.default_rng(11)
    t.material("gap", "dusk", 0.95)
    for k in ("bark", "wood", "oak", "tan"):
        t.material(k, k, 0.85)
    for k in ("straw", "tan"):
        t.material("clay_" + k, k, 0.95)
    t.plane("gap", y=-0.03)
    for i in range(8):                      # stakes
        z = i * 6 * PX
        t.rod("bark", (-0.05, 0.0, z), (TILE + 0.05, 0.0, z), 0.016, sides=7)
    for row in range(12):                   # weavers, one every 4 pixels
        x = row_x(row * 4) - 2 * PX
        k = r.choice(["tan", "oak", "wood", "tan"], p=[0.35, 0.35, 0.2, 0.1])
        rad = 0.75 * PX
        steps = 96
        pts = []
        for s in range(steps + 1):
            z = s / steps * TILE
            phase = math.pi * (z / (6 * PX)) + (row % 2) * math.pi
            pts.append((x + r.normal(0, 0.002), 0.022 * math.sin(phase) + 0.008, z))
        for a, b in zip(pts, pts[1:]):
            t.rod(k, a, b, rad * r.uniform(0.9, 1.05), sides=6, caps=False)
    for _ in range(7):                      # clay daub smears
        cx, cz = r.uniform(0, TILE), r.uniform(0, TILE)
        rad = r.uniform(1.5, 3.5) * PX
        k = "clay_tan" if r.random() < 0.6 else "clay_straw"
        for _ in range(3):
            t.lump(k, (cx + r.normal(0, rad / 3), 0.026, cz + r.normal(0, rad / 3)), (rad * r.uniform(0.5, 0.9), 0.01, rad * r.uniform(0.5, 0.9)), turn(yaw=r.uniform(0, 3)), rough=0.15, rng=r)
    return t


def plaster_surface(t, seed, base, spots):
    """Lime plaster: gently uneven, in the base colour with a few soft patches of others.
    spots: [(material, colour, share of the wall)]."""
    t.material(base, base, 0.95)
    for k, c, _ in spots:
        t.material(k, c, 0.95)

    def mats(X, Z, H):
        out = np.full(X.shape, base, dtype=object)
        for i, (k, _, share) in enumerate(spots):
            v = wave(seed + 10 + i, X, Z, 5, 16, 26) + 0.35 * wave(seed + 20 + i, X, Z, 18, 34, 20)
            out[v > np.quantile(v, 1 - share)] = k
        return out
    t.field(lambda X, Z: wave(seed, X, Z, 2, 9, 20, 0.004) + wave(seed + 1, X, Z, 14, 30, 30, 0.0012), mats)


def daub():
    """Wattle and daub with its frame showing: limewashed panels between posts every metre (pixels 0-2
    and 24-26) and a rail at mid height (rows 23-25), as the cottage models expect."""
    t, r = Tile("daub"), np.random.default_rng(101)
    plaster_surface(t, 101, "wool", [("fleece", "fleece", 0.2), ("straw", "straw", 0.03), ("white", "white", 0.05)])
    for k in ("bark", "wood", "oak", "tan"):
        t.material("t_" + k, k, 0.85)
    for z0 in (0, 24):                      # posts
        t.box("t_wood", (TILE / 2, 0.018, (z0 + 1.5) * PX), (TILE + 0.1, 0.03, 3 * PX))
        for _ in range(6):
            x = r.uniform(0, TILE)
            t.box("t_bark", (x, 0.034, (z0 + r.uniform(0.6, 2.4)) * PX), (r.uniform(0.1, 0.35), 0.003, 0.006))
    t.box("t_wood", ((row_x(23) + row_x(26)) / 2, 0.016, TILE / 2), (3 * PX, 0.026, TILE + 0.1))
    for _ in range(4):                      # cracks to the wattle beneath
        x, z = r.uniform(0.1, 1.9), r.uniform(0.15, 0.9) + (r.random() < 0.5) * 1.0
        t.box("t_oak", (x, 0.004, z), (0.02, 0.006, r.uniform(0.08, 0.16)), turn(yaw=r.normal(0, 0.3)))
    return t


def planks():
    """Upright boards 6 pixels (25 cm) wide, with dark gaps, the odd knot and a joint across."""
    t, r = Tile("planks"), np.random.default_rng(103)
    t.material("gap", "dusk", 0.95)
    for k in ("bark", "wood", "oak", "tan"):
        t.material(k, k, 0.8)
    t.plane("gap", y=-0.025)
    for b in range(8):
        z0 = b * 6 * PX
        k = r.choice(["wood", "oak", "wood", "tan"], p=[0.4, 0.35, 0.15, 0.1])
        joint = r.uniform(0.2, 1.8) if r.random() < 0.4 else None
        spans = [(0.0, joint), (joint, TILE)] if joint else [(-0.05, TILE + 0.05)]
        for a, b2 in spans:
            t.box(k, ((a + b2) / 2, 0.011 + r.uniform(-0.002, 0.002), z0 + 3.5 * PX), (b2 - a - 0.008, 0.02, 5 * PX),
                  turn(roll=r.normal(0, 0.02)))
        for _ in range(int(r.integers(3, 7))):   # grain
            x, ln = r.uniform(0, TILE), r.uniform(0.1, 0.4)
            t.box(k if r.random() < 0.5 else ("tan" if k == "oak" else "oak"), (x, 0.0215, z0 + r.uniform(1, 5) * PX), (ln, 0.002, 0.008))
        if r.random() < 0.5:
            t.lump("bark", (r.uniform(0, TILE), 0.021, z0 + r.uniform(2, 4) * PX), (0.025, 0.004, 0.02))
    return t


def shingles():
    """Split wooden shingles in staggered rows of 4 pixels, each row lapping over the one below."""
    t, r = Tile("shingles"), np.random.default_rng(107)
    t.material("gap", "bark", 0.95)
    for k in ("wood", "oak", "tan", "straw"):
        t.material(k, k, 0.85)
    t.plane("gap", y=-0.01)
    tilt = math.atan2(0.024, 4 * PX)

    def make(k, xt, xb, z0, z1):
        h = xt - xb + 2.2 * PX         # each shingle runs up under the row above
        t.box(k, (xb + h / 2, 0.018, (z0 + z1) / 2), (h, 0.016, z1 - z0), turn(pitch=-tilt, yaw=r.normal(0, 0.015)))
    courses(t, r, 4, lambda r: int(r.integers(4, 8)), 1, [("oak", 2), ("wood", 2), ("tan", 1), ("straw", 0.25)], make)
    return t


def slate():
    """Slates: neat blue-grey slates 6 pixels wide in rows of 4, each row lapping the one below."""
    t, r = Tile("slate"), np.random.default_rng(109)
    t.material("gap", "ink", 0.9)
    for k in ("slate", "stone", "plum", "woad"):
        t.material(k, k, 0.55)
    t.plane("gap", y=-0.01)
    tilt = math.atan2(0.02, 4 * PX)

    def make(k, xt, xb, z0, z1):
        h = xt - xb + 2.5 * PX
        t.box(k, (xb + h / 2, 0.014, (z0 + z1) / 2), (h, 0.012, z1 - z0), turn(pitch=-tilt, yaw=r.normal(0, 0.01), roll=r.normal(0, 0.02)))
    courses(t, r, 4, 6, 1, [("slate", 10), ("stone", 2), ("plum", 1.2), ("woad", 0.8)], make)
    return t


def clay_tiles():
    """Clay pantiles: rounded red-brown tiles in columns 6 pixels wide, rows of 6, lapping down."""
    t, r = Tile("clayTiles"), np.random.default_rng(113)
    t.material("gap", "ink", 0.9)
    for k in ("rust", "brick", "clay", "amber", "berry"):
        t.material(k, k, 0.7)
    t.plane("gap", y=-0.02)
    for row in range(8):
        xb = row_x(row * 6 + 6)
        for col in range(8):
            k = r.choice(["clay", "brick", "rust", "amber", "berry"], p=[0.45, 0.3, 0.1, 0.08, 0.07])
            z = (col + 0.5) * 6 * PX
            rad = 2.7 * PX
            ln = 6 * PX + 2.0 * PX
            tilt = 0.11
            a = (xb - 0.01, -rad * 0.55 + 0.02, z)
            b = (xb + ln, -rad * 0.55 + 0.02 - ln * tilt, z + r.normal(0, 0.003))
            t.rod(k, a, b, rad, sides=14)
    return t


def brick():
    """Brick in running bond: 3-pixel courses (12.5 cm), bricks 6 pixels long, in pale lime mortar."""
    t, r = Tile("brick"), np.random.default_rng(127)
    t.material("mortar", "fleece", 0.95)
    for k in ("brick", "rust", "clay", "berry", "amber"):
        t.material(k, k, 0.85)
    t.plane("mortar", y=0.0)

    def make(k, xt, xb, z0, z1):
        t.box(k, ((xt + xb) / 2, 0.012 + r.uniform(-0.002, 0.002), (z0 + z1) / 2), (xt - xb, 0.02, z1 - z0), turn(roll=r.normal(0, 0.02)))
    courses(t, r, 3, 6, 1, [("brick", 62), ("rust", 18), ("clay", 14), ("berry", 6), ("amber", 3)], make)
    return t


def ashlar_tile(name, seed, joint, colours, moss=None):
    t, r = Tile(name), np.random.default_rng(seed)
    t.material("joint", joint, 0.95)
    for k, c in colours:
        t.material(k, c, 0.8)
    t.plane("joint", y=0.0)

    def make(k, xt, xb, z0, z1):
        cx, cz = (xt + xb) / 2, (z0 + z1) / 2
        t.box(k, (cx, 0.018, cz), (xt - xb, 0.03, z1 - z0), turn(roll=r.normal(0, 0.015), pitch=r.normal(0, 0.015)))
        for _ in range(3):   # tooling and weathering on the face
            t.lump(k, (r.uniform(xb, xt), 0.033, r.uniform(z0, z1)), (r.uniform(0.02, 0.05), 0.004, r.uniform(0.03, 0.08)))
    courses(t, r, 6, lambda r: 8 if r.random() < 0.3 else 16 if r.random() < 0.2 else 12, 1, [(k, w) for (k, _), w in zip(colours, [7, 3, 1.5])], make)
    if moss:
        t.material("moss", moss, 0.95)
        for _ in range(14):   # tufts of moss in the joints
            py = int(r.integers(0, 8)) * 6
            t.lump("moss", (row_x(py) - r.uniform(0, 0.01), 0.02, r.uniform(0, TILE)), (0.018, 0.012, r.uniform(0.02, 0.05)), rough=0.2, rng=r)
    return t


def ashlar():
    """Dressed grey stone in squared courses of 6 pixels."""
    return ashlar_tile("ashlar", 137, "slate", [("pebble", "pebble"), ("stone", "stone"), ("frost", "frost")], moss="moss")


def ashlar_warm():
    """Dressed honey sandstone in squared courses of 6 pixels."""
    return ashlar_tile("ashlarWarm", 131, "wood", [("straw", "straw"), ("tan", "tan"), ("wool", "wool")])


def cobbles():
    """Cobbles: rounded setts in rows of 4 pixels, bedded in dark earth."""
    t, r = Tile("cobbles"), np.random.default_rng(149)
    t.material("bed", "dusk", 0.95)
    for k in ("stone", "pebble", "slate", "frost"):
        t.material(k, k, 0.6)
    t.material("dirt", "bark", 0.95)
    t.plane("bed", y=0.0)

    def make(k, xt, xb, z0, z1):
        t.lump(k, ((xt + xb) / 2, 0.0, (z0 + z1) / 2), ((xt - xb) / 2 * 1.08, r.uniform(0.03, 0.045), (z1 - z0) / 2 * 1.08), turn(yaw=r.normal(0, 0.12)), squash_top=0.7, rough=0.06, rng=r)
    courses(t, r, 4, 5, 1, [("stone", 5), ("pebble", 3), ("slate", 2), ("frost", 0.3)], make, stagger=0.4)
    for _ in range(30):
        t.lump("dirt", (r.uniform(0, TILE), 0.005, r.uniform(0, TILE)), (0.02, 0.008, 0.02))
    return t


def half_timber():
    """Half-timbering: dark oak studs at pixels 0, 16 and 32, rails at the top and at mid height, and
    braces making a chevron in the lower panels, over limewash (as the town-house models expect)."""
    t, r = Tile("halfTimber"), np.random.default_rng(151)
    plaster_surface(t, 151, "wool", [("fleece", "fleece", 0.14), ("white", "white", 0.07)])
    t.material("beam", "plum", 0.8)
    t.material("beam_dark", "ink", 0.85)
    for z0 in (0, 16, 32):
        t.box("beam", (TILE / 2, 0.02, (z0 + 1.25) * PX), (TILE + 0.1, 0.034, 2.5 * PX))
    for py in (0, 24):
        t.box("beam", ((row_x(py) + row_x(py + 2.5)) / 2, 0.021, TILE / 2), (2.5 * PX, 0.035, TILE + 0.1))
    for side in (1, -1):                    # braces: from the sill up to the mid rail
        z_a, z_b = (3.5 * PX, 15 * PX) if side == 1 else (TILE - 3.5 * PX, TILE - 15 * PX)
        a, b = np.array([row_x(47.5), 0.019, z_a]), np.array([row_x(27), 0.019, z_b])
        c, d = (a + b) / 2, b - a
        ang = math.atan2(d[2], d[0])
        t.box("beam", tuple(c), (float(np.linalg.norm(d)), 0.03, 2.2 * PX), turn(yaw=-ang))
    for _ in range(14):                     # splits in the old timber
        z0 = r.choice([0, 16, 32])
        t.box("beam_dark", (r.uniform(0, TILE), 0.0375, (z0 + r.uniform(0.5, 2)) * PX), (r.uniform(0.1, 0.3), 0.002, 0.006))
    return t


def plaster():
    """Smooth limewash, gently uneven."""
    t = Tile("plaster")
    plaster_surface(t, 163, "wool", [("fleece", "fleece", 0.16), ("white", "white", 0.06)])
    return t


def bark():
    """Bark and log faces: deep ridges running up the trunk."""
    t = Tile("bark")
    for k in ("dusk", "bark", "wood", "oak"):
        t.material(k, k, 0.95)

    def h(X, Z):
        ridges = np.abs(np.sin(2 * math.pi * (16 * Z / TILE + 0.15 * wave(13, X, Z, 1, 3, 6))))
        return 0.022 * ridges ** 0.5 + wave(14, X, Z, 3, 10, 18, 0.003)

    def m(X, Z, H):
        v = H / 0.024 + 0.25 * wave(15, X, Z, 6, 18, 20)
        return np.where(v < 0.25, "dusk", np.where(v < 0.55, "bark", np.where(v < 0.9, "wood", "oak")))
    t.field(h, m, res=256)
    return t


def stone():
    """Rough grey stone: bumps and cracks, with a little moss."""
    t = Tile("stone")
    for k in ("slate", "stone", "pebble", "moss"):
        t.material(k, k, 0.8)

    def h(X, Z):
        return wave(17, X, Z, 2, 8, 20, 0.008) + np.abs(wave(18, X, Z, 4, 12, 24, 0.004))

    def m(X, Z, H):
        moss = wave(19, X, Z, 3, 9, 14)
        return np.where(moss > np.quantile(moss, 0.975), "moss", pick(20, X, Z, [("stone", 6), ("pebble", 3), ("slate", 2)], 4, 12))
    t.field(h, m, res=192)
    return t


def earth():
    """Bare earth: packed soil with clods and the odd pebble."""
    t, r = Tile("earth"), np.random.default_rng(167)
    for k in ("bark", "wood", "oak"):
        t.material(k, k, 0.97)
    t.material("pebble", "pebble", 0.7)
    t.material("stone", "stone", 0.7)
    t.field(lambda X, Z: wave(167, X, Z, 3, 12, 24, 0.004),
            lambda X, Z, H: pick(168, X, Z, [("wood", 6), ("bark", 3), ("oak", 1)], 8, 22))
    for _ in range(60):
        k = r.choice(["oak", "wood", "bark"])
        t.lump(k, (r.uniform(0, TILE), 0.002, r.uniform(0, TILE)), (r.uniform(0.015, 0.04), r.uniform(0.008, 0.016), r.uniform(0.015, 0.04)), turn(yaw=r.uniform(0, 3)))
    for _ in range(14):
        k = "pebble" if r.random() < 0.6 else "stone"
        t.lump(k, (r.uniform(0, TILE), 0.004, r.uniform(0, TILE)), (r.uniform(0.02, 0.035), 0.014, r.uniform(0.02, 0.035)), turn(yaw=r.uniform(0, 3)))
    return t


def turf():
    """Turf: short grass in clumps with a few flowers (sod roofs, banks)."""
    t, r = Tile("turf"), np.random.default_rng(173)
    t.material("soil", "leaf", 0.95)
    for k in ("leaf", "grass", "spring"):
        t.material(k, k, 0.85)
    t.material("white", "white", 0.8)
    t.material("sun", "sun", 0.8)
    t.plane("soil", y=0.0)
    for _ in range(9000):
        x, z = r.uniform(0, TILE), r.uniform(0, TILE)
        k = r.choice(["grass", "leaf", "spring"], p=[0.5, 0.25, 0.25])
        ln = r.uniform(0.02, 0.05)
        lean = r.uniform(0, 2 * math.pi)
        tip = (x + math.cos(lean) * ln * 0.6, ln, z + math.sin(lean) * ln * 0.6)
        t.rod(k, (x, 0.0, z), tip, r.uniform(0.004, 0.007), sides=4, caps=False)
    for _ in range(10):
        t.lump("white" if r.random() < 0.5 else "sun", (r.uniform(0, TILE), 0.055, r.uniform(0, TILE)), (0.012, 0.006, 0.012))
    return t


def gravel():
    """Gravel: a bed of small mixed stones."""
    t, r = Tile("gravel"), np.random.default_rng(179)
    t.material("bed", "stone", 0.95)
    for k in ("pebble", "slate", "bark", "frost", "stone2"):
        t.material(k, "stone" if k == "stone2" else k, 0.7)
    t.plane("bed", y=0.0)
    for _ in range(1500):
        k = r.choice(["pebble", "slate", "stone2", "bark", "frost"], p=[0.35, 0.25, 0.2, 0.12, 0.08])
        s = r.uniform(0.008, 0.02)
        t.lump(k, (r.uniform(0, TILE), 0.0, r.uniform(0, TILE)), (s * r.uniform(0.8, 1.4), s * 0.7, s * r.uniform(0.8, 1.4)), turn(yaw=r.uniform(0, 3)), seg=7, rings=4, rough=0.1, rng=r)
    return t


def clay_wall():
    """Cob: earth and straw walls, smoothed by hand, with drying cracks."""
    t, r = Tile("clayWall"), np.random.default_rng(191)
    for k in ("tan", "oak", "amber", "straw", "wood"):
        t.material(k, k, 0.95)

    def h(X, Z):
        return wave(191, X, Z, 2, 8, 20, 0.006) + wave(192, X, Z, 10, 24, 30, 0.0015)
    t.field(h, lambda X, Z, H: pick(193, X, Z, [("tan", 7), ("oak", 2), ("amber", 1)], 5, 16))
    for _ in range(7):                       # drying cracks
        x, z = r.uniform(0, TILE), r.uniform(0, TILE)
        for _ in range(5):
            nx, nz = x - r.uniform(0.02, 0.05), z + r.normal(0, 0.03)
            t.rod("wood", (x, 0.004, z), (nx, 0.004, nz), 0.004, sides=4)
            x, z = nx, nz
    for _ in range(60):                      # straw in the cob
        x, z, a = r.uniform(0, TILE), r.uniform(0, TILE), r.uniform(0, math.pi)
        t.rod("straw", (x, 0.007, z), (x + math.cos(a) * 0.04, 0.007, z + math.sin(a) * 0.04), 0.003, sides=4)
    return t


def cut_stone():
    """Fine cut stone: smooth tooled faces in courses of 12 pixels."""
    t, r = Tile("cutStone"), np.random.default_rng(211)
    t.material("joint", "slate", 0.9)
    for k in ("pebble", "frost", "stone"):
        t.material(k, k, 0.75)
    t.plane("joint", y=0.0)

    def make(k, xt, xb, z0, z1):
        t.box(k, ((xt + xb) / 2, 0.012, (z0 + z1) / 2), (xt - xb, 0.022, z1 - z0), turn(roll=r.normal(0, 0.006)))
        for _ in range(4):
            z = r.uniform(z0, z1)
            t.box("stone", (r.uniform(xb, xt), 0.0235, z), (r.uniform(0.01, 0.02), 0.0015, r.uniform(0.12, 0.25)))
    courses(t, r, 12, lambda r: int(r.choice([16, 20, 24])), 1, [("pebble", 6), ("frost", 2), ("stone", 1)], make)
    return t


RECIPES = {"calib": calib, "thatch": thatch, "rubble": rubble, "wattle": wattle, "daub": daub, "planks": planks,
           "shingles": shingles, "slate": slate, "clayTiles": clay_tiles, "brick": brick, "ashlar": ashlar,
           "ashlarWarm": ashlar_warm, "cobbles": cobbles, "halfTimber": half_timber, "plaster": plaster,
           "bark": bark, "stone": stone, "earth": earth, "turf": turf, "gravel": gravel, "clayWall": clay_wall,
           "cutStone": cut_stone}


def main():
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    only = args[args.index("--only") + 1].split(",") if "--only" in args else list(RECIPES)
    print(f"tiles.py: {len(only)} tile(s)")
    for name in only:
        RECIPES[name]().write()
    with open(os.path.join(OUT, "tiles.json"), "w") as f:
        json.dump({"tile_m": TILE, "tiles": sorted(n for n in RECIPES)}, f, indent=1)


if __name__ == "__main__":
    main()
