"""
finish_trees.py - turn Unreal's photos of the trees into the game's tree sprite sheet.

Run from the repo root (Blender is only used to read and write PNGs; nothing is rendered):
    npm run tree-sheet            (or: "$BLENDER" -b --factory-startup -P unreal/finish_trees.py --)

For each tree photographed by bake_trees.py (unreal/build/tree_shots/<tree>.png and <tree>_mask.png):
  1. shape: each 8 x 8 block of photo pixels becomes one game pixel; it is solid if enough of the
     block is tree in the mask photo (SOLID_SHARE), so the outline follows the real silhouette;
  2. colour: the solid photo pixels in the block are averaged, leaning towards the darkest of them
     (DARK_LEAN) so the gaps between leaves stay; lightness is stretched (CONTRAST); and the pixel
     snaps to the nearest colour (by eye, OKLab) from the colour ramps that tree is made of;
     small bright details (blossom, snow) win a pixel when they fill enough of it (DETAIL_SHARE);
  3. a 1 px outline goes just outside the silhouette, picked by the same rule as every other sprite;
  4. each tree is moved up or down so its lowest pixel sits on row 121, where the old ones stood.
Writes public/sprites/trees.png (same layout as before, so trees.json is untouched) and an
enlarged old-vs-new preview in unreal/build/preview/trees_ab.png.
"""

import json
import os
import struct
import sys

import bpy
import numpy as np

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(REPO, "unreal"))
from sprite_spec import (OUTLINE_DROP, OUTLINE_FALLBACK, OUTLINE_MAX_L, OUTLINE_MIN_DROP,   # noqa: E402
                         OUTLINE_OVERRIDES, PALETTE, RAMPS, TREE_FRAME)

SHOTS = os.path.join(REPO, "unreal", "build", "tree_shots")
GEO = os.path.join(REPO, "unreal", "build", "trees")
PREVIEW = os.path.join(REPO, "unreal", "build", "preview")
SHEET = os.path.join(REPO, "public", "sprites", "trees.png")
FRAMES = os.path.join(REPO, "public", "sprites", "trees.json")

# ── The look (tweak these) ──────────────────────────────────────────────────────────────────────────
SOLID_SHARE = 0.45      # how much of a game pixel must be tree to be solid: lower = fuller, fuzzier edges
DARK_LEAN = 0.2        # 0 = plain average; higher keeps more of the dark gaps between leaves
CONTRAST = 1.15         # lightness stretch before snapping: higher = more light and shade
DETAIL_SHARE = 0.3      # blossom or snow takes a pixel when it covers this share of it
DETAILS = ("blossom", "snow")
HUE_FIRST = 0.5         # when snapping, how much lightness counts against hue (1 = equally): lower keeps a deep
                        # shadow in the leaves green instead of turning it bark brown
LOWEST_ROW = 121        # where every tree's foot ends up (the old sheet's row)
DEEPEN = ("leaf_", "pine")   # these ramps get one deeper shade (by the outline rule) for the gaps between leaves
KEEP_OLD = ("reeds_",)  # frames left as the old hand-built sprites (the reeds are too thin to gain anything)
CALIBRATE_ON = "broadleaf_a_summer"   # brightness: this tree's average matches its own ramp's middle


def to_lin(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def to_srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


def oklab(rgb_lin):
    M1 = np.array([[0.4122214708, 0.5363325363, 0.0514459929], [0.2119034982, 0.6806995451, 0.1073969566], [0.0883024619, 0.2817188376, 0.6299787005]])
    M2 = np.array([[0.2104542553, 0.7936177850, -0.0040720468], [1.9779984951, -2.4285922050, 0.4505937099], [0.0259040371, 0.7827717662, -0.8086757660]])
    return np.cbrt(np.maximum(rgb_lin @ M1.T, 0)) @ M2.T


def hexrgb(h):
    return np.array([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)])


PAL_HEX = [h.lower() for h in PALETTE]
PAL_LAB = oklab(to_lin(np.array([hexrgb(h) for h in PAL_HEX])))
PAL_INDEX = {h: i for i, h in enumerate(PAL_HEX)}


def outline_map():
    """The old sprite builder's rule: each colour's outline is the palette colour nearest in hue that is
    about OUTLINE_DROP darker (at least OUTLINE_MIN_DROP, never lighter than OUTLINE_MAX_L)."""
    out = np.zeros(len(PAL_HEX), dtype=np.int64)
    for i, h in enumerate(PAL_HEX):
        if h in OUTLINE_OVERRIDES:
            out[i] = PAL_INDEX[OUTLINE_OVERRIDES[h].lower()]
            continue
        L, a, b = PAL_LAB[i]
        target = min(L - OUTLINE_DROP, OUTLINE_MAX_L)
        best, best_score = PAL_INDEX[OUTLINE_FALLBACK.lower()], None
        for j, (L2, a2, b2) in enumerate(PAL_LAB):
            if L2 > L - OUTLINE_MIN_DROP or L2 > OUTLINE_MAX_L:
                continue
            score = 3.0 * (L2 - target) ** 2 + (a2 - a) ** 2 + (b2 - b) ** 2
            if best_score is None or score < best_score:
                best, best_score = j, score
        out[i] = best
    return out


OUTLINE_OF = outline_map()


def load(path):
    """A PNG as floats (as stored, i.e. sRGB), top row first."""
    img = bpy.data.images.load(path, check_existing=False)
    img.colorspace_settings.name = "Non-Color"
    w, h = img.size
    px = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)[::-1]
    bpy.data.images.remove(img)
    return px


def save_rgba(path, rgba, scale=1):
    if scale > 1:
        rgba = np.repeat(np.repeat(rgba, scale, 0), scale, 1)
    h, w = rgba.shape[:2]
    img = bpy.data.images.new(os.path.basename(path), w, h, alpha=True)
    img.colorspace_settings.name = "Non-Color"
    img.alpha_mode = "STRAIGHT"
    img.pixels[:] = rgba[::-1].astype(np.float32).ravel()
    img.filepath_raw = path
    img.file_format = "PNG"
    img.save()
    bpy.data.images.remove(img)


def ramps_of(tree):
    """The colour ramps a tree is made of, read from its model's material names (e.g. leaf_summer1)."""
    with open(os.path.join(GEO, f"{tree}.glb"), "rb") as f:
        f.seek(12)
        n, _ = struct.unpack("<II", f.read(8))
        gltf = json.loads(f.read(n))
    return sorted({m["name"].removeprefix(f"{tree}_").rstrip("0123456789") for m in gltf.get("materials", [])})


def blocks(a, s):
    h, w = a.shape[:2]
    return a.reshape(h // s, s, w // s, s, *a.shape[2:]).swapaxes(1, 2).reshape(h // s, w // s, s * s, *a.shape[2:])


def shrink(tree, gain, s):
    lit = to_lin(load(os.path.join(SHOTS, f"{tree}.png"))[..., :3]) * gain
    mask = load(os.path.join(SHOTS, f"{tree}_mask.png"))[..., :3].mean(-1)
    bg = float(np.median(mask[:8]))                      # the top rows are always sky
    solid_px = mask < bg * 0.5
    sure_px = mask < bg * 0.2                             # well inside: no sky mixed into the colour
    lit_b, solid_b, sure_b = blocks(lit, s), blocks(solid_px, s), blocks(sure_px, s)
    share = solid_b.mean(-1)
    use = np.where(sure_b.any(-1, keepdims=True), sure_b, solid_b)
    n = np.maximum(use.sum(-1, keepdims=True), 1)
    mean = (lit_b * use[..., None]).sum(-2) / n
    # the darkest quarter of the block's tree pixels
    L = lit_b.mean(-1) + np.where(use, 0, 9)
    k = max(1, (s * s) // 4)
    idx = np.argsort(L, -1)[..., :k]
    dark = np.take_along_axis(lit_b, idx[..., None], -2).mean(-2)
    return mean * (1 - DARK_LEAN) + dark * DARK_LEAN, share >= SOLID_SHARE, lit_b, use


def stretch(lin, solid, k):
    L = oklab(lin)[..., 0]
    mean = L[solid].mean()
    target = mean + (L - mean) * k
    scale = np.clip(target / np.maximum(L, 1e-4), 0.2, 3.0) ** 3
    return np.clip(lin * scale[..., None], 0, 1)


def snap_idx(lin, allowed):
    lab = oklab(lin)
    cols = PAL_LAB[allowed]
    w = np.array([HUE_FIRST, 1.0, 1.0])
    d = (((lab[..., None, :] - cols) ** 2) * w).sum(-1)
    return np.array(allowed)[d.argmin(-1)]


def finish(tree, gain, s):
    col, solid, lit_b, use = shrink(tree, gain, s)
    ramps = ramps_of(tree)
    allowed = {PAL_INDEX[c.lower()] for r in ramps for c in RAMPS[r]}
    for r in ramps:
        if r.startswith(DEEPEN):
            darkest = min((PAL_INDEX[c.lower()] for c in RAMPS[r]), key=lambda i: PAL_LAB[i, 0])
            allowed.add(int(OUTLINE_OF[darkest]))
    allowed = sorted(allowed)
    idx = snap_idx(stretch(col, solid, CONTRAST), allowed)
    # details: blossom or snow keeps a pixel it covers enough of
    for r in ramps:
        if r in DETAILS:
            det = [PAL_INDEX[c.lower()] for c in RAMPS[r]]
            sub = snap_idx(lit_b, allowed)
            hit = np.isin(sub, det) & use
            win = hit.sum(-1) >= DETAIL_SHARE * s * s
            if win.any():
                votes = np.stack([((sub == d) & use).sum(-1) for d in det], -1)
                idx = np.where(win, np.array(det)[votes.argmax(-1)], idx)
    cell = np.where(solid, idx, -1)
    # lone specks (a leaf on its own in the sky) go
    pad = np.pad(cell >= 0, 1)
    nb = pad[:-2, 1:-1].astype(int) + pad[2:, 1:-1] + pad[1:-1, :-2] + pad[1:-1, 2:]
    cell[(cell >= 0) & (nb == 0)] = -1
    return cell, ramps


def add_outline(cell):
    """1 px outline just outside the silhouette (4 neighbours), as the old sprites have."""
    pad = np.pad(cell, 1, constant_values=-1)
    nb = np.stack([pad[:-2, 1:-1], pad[2:, 1:-1], pad[1:-1, :-2], pad[1:-1, 2:]], -1)
    ol = np.where(nb >= 0, OUTLINE_OF[np.clip(nb, 0, None)], -1)
    target = (cell < 0) & (nb >= 0).any(-1)
    same = (ol[..., :, None] == ol[..., None, :]) & (ol[..., None, :] >= 0)
    score = same.sum(-1) * 4.0 - np.where(ol >= 0, PAL_LAB[np.clip(ol, 0, None), 0], 9.0)
    pick = np.take_along_axis(ol, score.argmax(-1)[..., None], -1)[..., 0]
    out = cell.copy()
    out[target] = pick[target]
    return out


def settle(cell, name):
    """Move the tree up or down so its lowest pixel is on LOWEST_ROW."""
    rows = np.nonzero((cell >= 0).any(1))[0]
    shift = LOWEST_ROW - int(rows.max())
    out = np.full_like(cell, -1)
    if shift >= 0:
        out[shift:] = cell[:cell.shape[0] - shift]
    else:
        out[:shift] = cell[-shift:]
    if abs(shift) > 2:
        print(f"  {name}: moved {shift:+d} px to stand on row {LOWEST_ROW}")
    if rows.min() + shift < 1 or (cell[:, :1] >= 0).any() or (cell[:, -1:] >= 0).any():
        print(f"  WARNING {name}: touches the frame edge")
    return out


def to_rgba(cell):
    rgb = np.array([hexrgb(h) for h in PAL_HEX])
    out = np.zeros(cell.shape + (4,))
    m = cell >= 0
    out[m, :3] = rgb[cell[m]]
    out[m, 3] = 1
    return out


def main():
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    preview_only = "--preview" in args
    done = json.load(open(os.path.join(SHOTS, "done.json")))
    s = done["super"]
    frames = json.load(open(FRAMES))["frames"]
    # brightness: one gain for every tree (they share one light), set so the calibration tree's average
    # lightness matches the middle of its own leaf ramp
    ref_col, ref_solid, _, _ = shrink(CALIBRATE_ON, 1.0, s)
    want = oklab(to_lin(np.array([hexrgb(c) for c in RAMPS["leaf_summer"]])))[:, 0].mean()
    have = oklab(ref_col[ref_solid])[:, 0].mean()
    gain = float((want / have) ** 3)
    print(f"brightness x{gain:.2f} (from {CALIBRATE_ON})")
    old = load(SHEET)
    sheet = old.copy()
    for name, f in frames.items():
        if name.startswith(KEEP_OLD) or not os.path.exists(os.path.join(SHOTS, f"{name}.png")):
            print(f"  {name}: no photo, keeping the old one")
            continue
        cell, ramps = finish(name, gain, s)
        cell = settle(add_outline(cell), name)
        w, h = f["w"], f["h"]
        assert cell.shape == (h, w), (name, cell.shape)
        sheet[f["y"]:f["y"] + h, f["x"]:f["x"] + w] = to_rgba(cell)
        used = sorted({PAL_HEX[i] for i in np.unique(cell[cell >= 0])})
        print(f"  {name}: {len(used)} colours from {', '.join(ramps)}")
    os.makedirs(PREVIEW, exist_ok=True)
    grass = np.array([0.55, 0.65, 0.42])
    def on_grass(a):
        return np.concatenate([a[..., :3] * a[..., 3:] + grass * (1 - a[..., 3:]), np.ones(a.shape[:2] + (1,))], -1)
    gap = np.ones((old.shape[0], 8, 4))
    save_rgba(os.path.join(PREVIEW, "trees_ab.png"), np.concatenate([on_grass(old), gap, on_grass(sheet)], 1), scale=3)
    if not preview_only:
        save_rgba(SHEET, sheet)
        print(f"wrote {os.path.relpath(SHEET, REPO)}")
    print(f"preview: {os.path.relpath(os.path.join(PREVIEW, 'trees_ab.png'), REPO)}")


main()
