"""
build_sprites.py - Hearth-age sprite sheets for the HD-2D look test.

Run from the repo root:
    npm run sprites
which calls:
    Blender -b --factory-startup -P blender/build_sprites.py --
Optional, for quick iteration:  ... -- --only villagers   (or --only trees)
(--only skips palette.json, which needs both sheets.)

How it works
  1. Every villager pose and every tree is built from primitives (spheres,
     cones, cylinders) right here in code. No files are loaded.
  2. All frames of a sheet are laid out side by side in front of ONE
     orthographic camera (pitched PITCH_DEG down) and rendered in a single
     Cycles pass at SUPERSAMPLE x size. Materials are flat "emission" toon
     ramps: the surface normal is compared with a fixed key light and picks
     one of 2-3 palette tones. There are no real lights or shadows.
  3. numpy then snaps every sub-pixel to the nearest palette colour (OKLab),
     votes each SUPERSAMPLE x SUPERSAMPLE block down to one hard pixel, adds a
     1 px selective outline, lines the frames up on their ground line and
     writes the PNG + JSON.
Nothing is random except seeded RNGs, so a rerun gives identical files.

Outputs (public/sprites/):
    villagers.png / villagers.json   8 variants x 3 directions x 8 poses, 32x48 frames
    trees.png / trees.json           6 tree kinds x 4 seasons, 96x128 frames
    palette.json                     the colours actually used
"""

import bpy
import bmesh
import json
import math
import os
import random
import struct
import sys
import tempfile
import time
import zlib

import numpy as np
from mathutils import Matrix, Vector

# =============================================================================
#  SETTINGS - the knobs. Everything below the "MACHINERY" line is plumbing.
# =============================================================================

# ---- Camera contract with the game (keep in step with the Three.js scene) ---
PPM = 24          # pixels per metre in the image plane (ortho_scale = frame px / PPM)
PITCH_DEG = 30    # orthographic camera looks this many degrees down from horizontal

# ---- Hard-pixel rules ------------------------------------------------------
SUPERSAMPLE = 4   # render N x bigger, then vote each N x N block down to one pixel
ALPHA_VOTES = 7   # of the N*N sub-pixels, this many must be solid for a solid pixel
                  # (16 = all of them; lower keeps thin arms and twigs alive)
DETAIL_VOTES = 3  # a DETAIL colour (eyes) takes its pixel with only this many sub-pixels
PAD_PX = 8        # spare margin rendered round every frame, cropped off afterwards

# ---- Toon shading ----------------------------------------------------------
# Key light direction in CAMERA space: x = screen-right, y = screen-up,
# z = toward the viewer. (-, +, +) = from the upper camera-left, in front.
LIGHT_CAM = (-0.60, 0.62, 0.50)
# Every material is a ramp [light, mid, shadow] (or [light, shadow], or one colour).
# facing = N.L, from -1 (turned away from the light) to 1 (facing it).
TONE_LIGHT = 0.30   # facing >= this  -> light tone
TONE_MID = -0.30    # facing >= this  -> mid tone, below -> shadow tone
SNOW_NZ = 0.50      # winter: faces whose normal points up more than this get snow

# ---- Palette -----------------------------------------------------------------
PALETTE = [
    "#1b1420", "#2e2230", "#47323a", "#5c3b2e", "#7a4e35", "#9c6b43", "#c08a55", "#dcae78",
    "#f2c9a0", "#d9a074", "#b0744c", "#7d4b32", "#4f2f22",
    "#1f3a2c", "#2d5a36", "#3f7a3c", "#5e9a44", "#8cbf54", "#bfd96a",
    "#7a2e22", "#b0452c", "#d9702e", "#e8a23a", "#f2cf5b", "#f4b6c2", "#e889a3",
    "#4a4f5c", "#6d7383", "#9aa0ad", "#c7ccd4", "#e9eef5", "#ffffff", "#b8d0e6", "#86a8cf",
    "#2b4a6e", "#3e6d9c", "#5b97c4", "#8a3b3b", "#c05a4a", "#4b5a8a", "#6b4f7a", "#e6dcc3", "#b9a888",
    "#ffe9a3", "#ffb347", "#ff7a2f",
]
EXTRA_COLOURS = []            # at most 6 more hexes, only if something is truly missing
DETAIL_COLOURS = ["#1b1420"]  # tiny features (eyes) that must survive the vote; keep out of ramps

# ---- Outline rule --------------------------------------------------------------
# A 1 px line is drawn just OUTSIDE the silhouette (4-neighbour). Its colour is a
# darker palette shade of the inside colour it touches ("selective outline"):
# the palette colour nearest in hue whose OKLab lightness is about OUTLINE_DROP
# lower, at least OUTLINE_MIN_DROP lower and never lighter than OUTLINE_MAX_L.
# If nothing qualifies, OUTLINE_FALLBACK (the darkest colour) is used.
OUTLINE_DROP = 0.30
OUTLINE_MIN_DROP = 0.16
OUTLINE_MAX_L = 0.52
OUTLINE_FALLBACK = "#1b1420"
OUTLINE_OVERRIDES = {          # "#inside": "#outline" to hand-pick a pair
    "#ffffff": "#6d7383",      # snow reads better with a cool grey edge
    "#e9eef5": "#6d7383",
}

# ---- Colour ramps (light, mid, shadow), all from the palette ---------------------
RAMPS = {
    # skin
    "skin_light": ["#f2c9a0", "#d9a074", "#b0744c"],
    "skin_med":   ["#d9a074", "#b0744c", "#7d4b32"],
    "skin_dark":  ["#b0744c", "#7d4b32", "#4f2f22"],
    # hair
    "hair_brown": ["#9c6b43", "#7a4e35", "#5c3b2e"],
    "hair_dark":  ["#7a4e35", "#5c3b2e", "#47323a"],
    "hair_black": ["#47323a", "#2e2230"],
    "hair_auburn": ["#d9702e", "#b0452c", "#7a2e22"],
    "hair_sandy": ["#dcae78", "#c08a55", "#9c6b43"],
    "hair_grey":  ["#c7ccd4", "#9aa0ad", "#6d7383"],
    "hair_white": ["#e9eef5", "#c7ccd4", "#9aa0ad"],
    # clothing and gear
    "hide":       ["#c08a55", "#9c6b43", "#7a4e35"],
    "hide_pale":  ["#dcae78", "#c08a55", "#9c6b43"],
    "hide_dark":  ["#9c6b43", "#7a4e35", "#5c3b2e"],
    "linen":      ["#e6dcc3", "#b9a888", "#9c6b43"],
    "moss":       ["#5e9a44", "#3f7a3c", "#2d5a36"],
    "rust":       ["#d9702e", "#b0452c", "#7a2e22"],
    "berry":      ["#c05a4a", "#8a3b3b", "#47323a"],
    "ochre":      ["#e8a23a", "#c08a55", "#9c6b43"],
    "woad":       ["#5b97c4", "#3e6d9c", "#2b4a6e"],
    "fur_grey":   ["#c7ccd4", "#9aa0ad", "#6d7383"],
    "fur_brown":  ["#9c6b43", "#7a4e35", "#5c3b2e"],
    "leather":    ["#7a4e35", "#5c3b2e", "#47323a"],
    "wrap":       ["#e6dcc3", "#b9a888", "#9c6b43"],
    "bone":       ["#e6dcc3", "#b9a888"],
    "wood":       ["#9c6b43", "#7a4e35", "#5c3b2e"],
    "stone":      ["#9aa0ad", "#6d7383", "#4a4f5c"],
    "eye":        ["#1b1420"],
    # trees
    "bark_brown": ["#7a4e35", "#5c3b2e", "#47323a"],
    "bark_birch": ["#c7ccd4", "#9aa0ad", "#6d7383"],
    "bark_mark":  ["#4a4f5c"],
    "bark_pine":  ["#7d4b32", "#5c3b2e", "#47323a"],
    "leaf_spring": ["#bfd96a", "#8cbf54", "#5e9a44"],
    "leaf_summer": ["#5e9a44", "#3f7a3c", "#2d5a36"],
    "leaf_orange": ["#e8a23a", "#d9702e", "#b0452c"],
    "leaf_red":    ["#c05a4a", "#b0452c", "#7a2e22"],
    "leaf_yellow": ["#f2cf5b", "#e8a23a", "#c08a55"],
    "blossom":     ["#f4b6c2", "#e889a3"],
    "pine":        ["#3f7a3c", "#2d5a36", "#1f3a2c"],
    "snow":        ["#ffffff", "#e9eef5", "#b8d0e6"],
    "reed_spring": ["#bfd96a", "#8cbf54", "#5e9a44"],
    "reed_summer": ["#8cbf54", "#5e9a44", "#3f7a3c"],
    "straw":       ["#dcae78", "#c08a55", "#9c6b43"],
    "straw_pale":  ["#e6dcc3", "#b9a888", "#9c6b43"],
    "cattail":     ["#7a4e35", "#5c3b2e", "#47323a"],
}

# ---- Villagers -------------------------------------------------------------------
VILLAGER_FRAME = (32, 48)   # w, h in px
FOOT_PX = 4                 # idle feet (outline included) end this many px above the bottom
VILLAGER_COLUMNS = ["idle", "walk0", "walk1", "walk2", "walk3", "work0", "work1", "sit"]
VILLAGER_DIRS = {"S": 0, "N": 180, "E": 90}   # direction -> turn (deg); model faces the camera at 0

# Variant list, in sheet order. Sizes in metres.
#   height     top of hair; head_r = skull radius (the head is ~1/4 of the height or more)
#   shoulder   half-width at the shoulders; hips = half the gap between the legs
#   hem        height of the tunic/dress hem when standing; flare = how far it bells out
#   stoop      forward lean of the spine in degrees (elders)
#   hair_style short | long | bun | topknot | pigtails;  beard: None | short | long
#   cloak / shawl / belt / necklace / headband: a RAMPS name or None
VARIANTS = [
    dict(name="man", height=1.75, head_r=0.21, shoulder=0.22, hips=0.10, depth=0.155,
         arm_r=0.064, leg_r=0.080, skin="skin_med", hair="hair_dark", hair_style="short",
         beard="short", tunic="hide_dark", hem=0.56, flare=0.05, sleeves=True,
         belt="leather", cloak="fur_grey", legs="wrap", feet="leather"),
    dict(name="woman", height=1.68, head_r=0.205, shoulder=0.19, hips=0.095, depth=0.14,
         arm_r=0.058, leg_r=0.074, skin="skin_light", hair="hair_auburn", hair_style="long",
         tunic="moss", hem=0.38, flare=0.07, sleeves=True, belt="ochre", legs="skin",
         feet="leather"),
    dict(name="old_man", height=1.70, head_r=0.205, shoulder=0.21, hips=0.10, depth=0.15,
         arm_r=0.060, leg_r=0.076, skin="skin_light", hair="hair_grey", hair_style="short",
         beard="long", tunic="hide", hem=0.52, flare=0.05, sleeves=True, belt="leather",
         cloak="fur_brown", legs="wrap", feet="leather", stoop=14),
    dict(name="old_woman", height=1.62, head_r=0.20, shoulder=0.19, hips=0.095, depth=0.145,
         arm_r=0.058, leg_r=0.072, skin="skin_dark", hair="hair_white", hair_style="bun",
         tunic="hide_dark", hem=0.24, flare=0.08, sleeves=True, shawl="woad", legs="skin",
         feet="leather", stoop=10),
    dict(name="young_man", height=1.70, head_r=0.20, shoulder=0.21, hips=0.10, depth=0.145,
         arm_r=0.062, leg_r=0.078, skin="skin_dark", hair="hair_black", hair_style="topknot",
         tunic="linen", hem=0.62, flare=0.04, sleeves=False, belt="leather", necklace="woad",
         legs="skin", feet="leather"),
    dict(name="young_woman", height=1.62, head_r=0.20, shoulder=0.18, hips=0.092, depth=0.135,
         arm_r=0.056, leg_r=0.072, skin="skin_med", hair="hair_sandy", hair_style="long",
         tunic="rust", hem=0.40, flare=0.07, sleeves=True, belt="leather", headband="woad",
         legs="skin", feet="leather"),
    dict(name="boy", height=1.10, head_r=0.165, shoulder=0.14, hips=0.066, depth=0.11,
         arm_r=0.050, leg_r=0.060, skin="skin_light", hair="hair_brown", hair_style="short",
         tunic="ochre", hem=0.31, flare=0.04, sleeves=True, belt="leather", legs="skin",
         feet="leather", kid=True),
    dict(name="girl", height=1.08, head_r=0.165, shoulder=0.135, hips=0.064, depth=0.105,
         arm_r=0.048, leg_r=0.058, skin="skin_med", hair="hair_black", hair_style="pigtails",
         tunic="berry", hem=0.25, flare=0.05, sleeves=True, belt="ochre", legs="skin",
         feet="leather", kid=True),
]

# Pose table. Angles in degrees.
#   legR / legL = (forward swing, knee bend, outward splay)
#   armR / armL = (forward swing, elbow bend, outward splay)
#   R is the limb on screen-right when the villager faces the camera.
#   lean = spine tilt forward; foot = toe-down tilt of that foot (toe-off)
#   tool = "up" | "down" puts a stone axe in both hands; hands = "knees" rests them there
#   shift = move the body back (m, adult scale) so the pose stays centred on its spot
POSES = {
    "idle":  dict(lean=0, legR=(0, 0, 3), legL=(0, 0, 3), armR=(4, 12, 10), armL=(4, 12, 10)),
    "walk0": dict(lean=4, legR=(29, 4, 2), legL=(-24, 22, 2), footL=20,
                  armR=(-32, 12, 8), armL=(34, 34, 8)),
    "walk1": dict(lean=4, legR=(-2, 2, 2), legL=(16, 76, 2), footL=12,
                  armR=(-8, 14, 8), armL=(10, 20, 8)),
    "walk2": dict(lean=4, legL=(29, 4, 2), legR=(-24, 22, 2), footR=20,
                  armL=(-32, 12, 8), armR=(34, 34, 8)),
    "walk3": dict(lean=4, legL=(-2, 2, 2), legR=(16, 76, 2), footR=12,
                  armL=(-8, 14, 8), armR=(10, 20, 8)),
    "work0": dict(lean=-8, legR=(6, 10, 10), legL=(-6, 12, 10), tool="up"),
    "work1": dict(lean=20, legR=(10, 16, 10), legL=(-8, 18, 10), tool="down"),
    "sit":   dict(lean=6, legR=(135, 125, 14), legL=(135, 125, 14), hands="knees", shift=0.19),
}

# ---- Trees ---------------------------------------------------------------------------
TREE_FRAME = (96, 128)      # w, h in px
TREE_BASE_PX = 6            # the base (outline included) ends this many px above the bottom
SEASONS = ["spring", "summer", "autumn", "winter"]
TREE_KINDS = [("broadleaf", "a"), ("broadleaf", "b"), ("pine", "a"), ("pine", "b"),
              ("bush", "a"), ("reeds", "a")]

# What each kind wears per season (RAMPS names). "snow" = snow settles on upward faces.
#   leafy kinds: leaves = list of ramps cycled over the leaf blobs; None = bare branches
SEASON_LOOKS = {
    "leafy": {
        "spring": dict(leaves=["leaf_spring"], blossom="blossom"),
        "summer": dict(leaves=["leaf_summer"]),
        "autumn": dict(leaves=["leaf_orange", "leaf_red", "leaf_yellow"]),
        "winter": dict(leaves=None, snow=True),
    },
    "pine": {
        "spring": dict(needles="pine"),
        "summer": dict(needles="pine"),
        "autumn": dict(needles="pine"),
        "winter": dict(needles="pine", snow=True),
    },
    "reeds": {
        "spring": dict(blades="reed_spring"),
        "summer": dict(blades="reed_summer"),
        "autumn": dict(blades="straw"),
        "winter": dict(blades="straw_pale"),
    },
}

# Shapes. Points are (x, y, z) in metres; x = screen-right, y = away from camera, z = up.
#   trunk: list of (from, to, radius_from, radius_to); blobs: list of (centre, radius)
TREE_SHAPES = {
    "broadleaf_a": dict(kind="leafy", seed=11, bark="bark_brown", flare=0.30,
        trunk=[((0, 0, 0), (0.04, 0, 1.25), 0.21, 0.16), ((0.04, 0, 1.25), (0, 0.02, 2.1), 0.16, 0.11)],
        fork=(0.02, 0.01, 1.8), branch_r=0.10,
        blobs=[((0.00, 0.05, 3.50), 0.92), ((-0.86, 0.12, 2.95), 0.76), ((0.88, 0.02, 3.02), 0.78),
               ((-0.38, -0.52, 2.62), 0.68), ((0.42, -0.48, 2.70), 0.66), ((0.10, 0.62, 2.90), 0.72),
               ((-0.30, -0.12, 3.95), 0.52)],
        twigs=6, blossom=7),
    "broadleaf_b": dict(kind="leafy", seed=23, bark="bark_birch", marks=True, flare=0.2,
        trunk=[((0, 0, 0), (0.10, 0, 1.5), 0.15, 0.12), ((0.10, 0, 1.5), (0.02, 0.04, 3.1), 0.12, 0.07)],
        extra=[((0.09, 0, 1.4), (-0.55, 0.06, 2.45), 0.08, 0.05)],
        fork=(0.07, 0.02, 2.2), branch_r=0.07,
        blobs=[((0.05, 0.05, 4.15), 0.56), ((0.22, 0.00, 3.48), 0.68), ((-0.30, 0.14, 3.12), 0.60),
               ((-0.62, -0.04, 2.55), 0.52), ((0.58, -0.18, 2.80), 0.54), ((0.02, -0.36, 2.62), 0.50),
               ((-0.12, -0.20, 3.80), 0.50)],
        twigs=5, blossom=6),
    "pine_a": dict(kind="pine", seed=31, bark="bark_pine", trunk=((0, 0, 0), (0, 0, 1.0), 0.17, 0.13),
        tiers=[(0.65, 1.30, 1.55, 0.0), (1.45, 1.08, 1.45, 0.0), (2.25, 0.85, 1.35, 0.0),
               (3.05, 0.60, 1.25, 0.0)],
        lumps=7),
    "pine_b": dict(kind="pine", seed=37, bark="bark_pine", trunk=((0, 0, 0), (0, 0, 0.9), 0.15, 0.12),
        tiers=[(0.55, 1.02, 1.30, 0.00), (1.20, 0.92, 1.25, 0.06), (1.85, 0.78, 1.20, -0.05),
               (2.50, 0.62, 1.15, 0.06), (3.12, 0.46, 1.05, 0.00), (3.70, 0.30, 0.95, 0.03)],
        lumps=6),
    "bush_a": dict(kind="leafy", seed=41, bark="bark_brown", flare=0.0, trunk=[],
        fork=(0, 0, 0.04), branch_r=0.06,
        blobs=[((0.00, 0.06, 0.72), 0.54), ((-0.56, 0.06, 0.52), 0.46), ((0.58, -0.02, 0.54), 0.47),
               ((0.14, -0.40, 0.44), 0.40), ((-0.20, 0.44, 0.60), 0.44), ((-0.32, -0.32, 0.38), 0.35)],
        twigs=5, blossom=5),
    "reeds_a": dict(kind="reeds", seed=53, blades=24, cattails=5, height=1.2, radius=0.20),
}

# =============================================================================
#  MACHINERY
# =============================================================================

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(globals().get("__file__", os.path.join(os.getcwd(), "blender", "x")))))
OUT_DIR = os.path.join(ROOT, "public", "sprites")

P = math.radians(PITCH_DEG)
FWD = Vector((0.0, math.cos(P), -math.sin(P)))    # camera view direction
UP = Vector((0.0, math.sin(P), math.cos(P)))      # screen-up in the world
RIGHT = Vector((1.0, 0.0, 0.0))                   # screen-right in the world
TO_CAM = -FWD
LIGHT = (RIGHT * LIGHT_CAM[0] + UP * LIGHT_CAM[1] + TO_CAM * LIGHT_CAM[2]).normalized()


# ---------------------------------------------------------------- colours ----
def hex_rgb(h):
    return tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))


def lin_rgba(h):
    def f(c):
        c /= 255.0
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    r, g, b = hex_rgb(h)
    return (f(r), f(g), f(b), 1.0)


def oklab(rgb255):
    c = np.asarray(rgb255, dtype=np.float64) / 255.0
    lin = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    m1 = np.array([[0.4122214708, 0.5363325363, 0.0514459929],
                   [0.2119034982, 0.6806995451, 0.1073969566],
                   [0.0883024619, 0.2817188376, 0.6299787005]])
    m2 = np.array([[0.2104542553, 0.7936177850, -0.0040720468],
                   [1.9779984951, -2.4285922050, 0.4505937099],
                   [0.0259040371, 0.7827717662, -0.8086757660]])
    return np.cbrt(lin @ m1.T) @ m2.T


PAL_HEX = [h.lower() for h in PALETTE + EXTRA_COLOURS]
assert len(EXTRA_COLOURS) <= 6, "at most 6 extra colours"
PAL_RGB = np.array([hex_rgb(h) for h in PAL_HEX], dtype=np.uint8)
PAL_LAB = oklab(PAL_RGB)
PAL_INDEX = {h: i for i, h in enumerate(PAL_HEX)}
DETAIL_IDX = [PAL_INDEX[h] for h in DETAIL_COLOURS]
for _name, _ramp in RAMPS.items():
    for _h in _ramp:
        assert _h.lower() in PAL_INDEX, f"ramp {_name}: {_h} is not in the palette"


def build_outline_map():
    out = np.zeros(len(PAL_HEX), dtype=np.int64)
    for i, h in enumerate(PAL_HEX):
        if h in OUTLINE_OVERRIDES:
            out[i] = PAL_INDEX[OUTLINE_OVERRIDES[h]]
            continue
        L, a, b = PAL_LAB[i]
        target = min(L - OUTLINE_DROP, OUTLINE_MAX_L)
        best, best_score = PAL_INDEX[OUTLINE_FALLBACK], None
        for j, (L2, a2, b2) in enumerate(PAL_LAB):
            if L2 > L - OUTLINE_MIN_DROP or L2 > OUTLINE_MAX_L:
                continue
            score = 3.0 * (L2 - target) ** 2 + (a2 - a) ** 2 + (b2 - b) ** 2
            if best_score is None or score < best_score:
                best, best_score = j, score
        out[i] = best
    return out


OUTLINE_OF = build_outline_map()


# --------------------------------------------------------------- geometry ----
def r3(axis, deg):
    return Matrix.Rotation(math.radians(deg), 3, axis)


def r4(axis, deg):
    return Matrix.Rotation(math.radians(deg), 4, axis)


def T(v):
    return Matrix.Translation(Vector(v))


def scale4(sx, sy, sz):
    return Matrix.Diagonal((sx, sy, sz, 1.0))


def aim(d):
    """Rotation (4x4) taking +Z onto direction d, keeping local X close to world X."""
    d = Vector(d).normalized()
    up = 'Y' if abs(d.y) < 0.95 else 'X'
    return d.to_track_quat('Z', up).to_matrix().to_4x4()


class Kit:
    """Adds primitive parts to the scene. Meshes are shared, one object per part."""

    def __init__(self):
        self.coll = bpy.context.scene.collection
        self.meshes, self.mats, self.objects = {}, {}, []
        self.placeholder = bpy.data.materials.new("placeholder")

    # -- meshes
    def mesh(self, kind, r2=1.0):
        key = (kind, round(r2, 3))
        if key in self.meshes:
            return self.meshes[key]
        bm = bmesh.new()
        if kind == "sphere":
            bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=14, radius=1.0)
            for f in bm.faces:
                f.smooth = True
        else:  # cone: radius 1 at z=-1, radius r2 at z=+1
            bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=24,
                                  radius1=1.0, radius2=max(r2, 0.002), depth=2.0)
            bm.normal_update()
            for f in bm.faces:
                f.smooth = abs(f.normal.z) < 0.999
            seam = [e for e in bm.edges if len(e.link_faces) == 2
                    and e.link_faces[0].smooth != e.link_faces[1].smooth]
            if seam:
                bmesh.ops.split_edges(bm, edges=seam)
        me = bpy.data.meshes.new(f"{kind}_{key[1]}")
        bm.to_mesh(me)
        bm.free()
        me.materials.append(self.placeholder)
        self.meshes[key] = me
        return me

    # -- toon materials
    def mat(self, ramp_name, snow=False):
        key = (ramp_name, snow)
        if key in self.mats:
            return self.mats[key]
        m = bpy.data.materials.new(f"{ramp_name}{'_snow' if snow else ''}")
        nt = m.node_tree
        nt.nodes.clear()
        n, l = nt.nodes, nt.links
        geo = n.new("ShaderNodeNewGeometry")
        dot = n.new("ShaderNodeVectorMath")
        dot.operation = "DOT_PRODUCT"
        dot.inputs[1].default_value = LIGHT
        l.new(geo.outputs["Normal"], dot.inputs[0])
        fac = n.new("ShaderNodeMath")
        fac.operation = "MULTIPLY_ADD"
        fac.inputs[1].default_value = 0.5
        fac.inputs[2].default_value = 0.5
        l.new(dot.outputs["Value"], fac.inputs[0])

        def toon(ramp):
            ramp = RAMPS[ramp]
            light, mid, shadow = (ramp * 3)[:3] if len(ramp) == 1 else (
                (ramp[0], ramp[0], ramp[1]) if len(ramp) == 2 else ramp)
            cr = n.new("ShaderNodeValToRGB")
            cr.color_ramp.interpolation = "CONSTANT"
            els = cr.color_ramp.elements
            els[0].position, els[0].color = 0.0, lin_rgba(shadow)
            els[1].position, els[1].color = (TONE_MID + 1) / 2, lin_rgba(mid)
            e = els.new((TONE_LIGHT + 1) / 2)
            e.color = lin_rgba(light)
            l.new(fac.outputs[0], cr.inputs["Fac"])
            em = n.new("ShaderNodeEmission")
            em.inputs["Strength"].default_value = 1.0
            l.new(cr.outputs["Color"], em.inputs["Color"])
            return em

        out = n.new("ShaderNodeOutputMaterial")
        base = toon(ramp_name)
        if snow:
            sep = n.new("ShaderNodeSeparateXYZ")
            l.new(geo.outputs["Normal"], sep.inputs[0])
            gt = n.new("ShaderNodeMath")
            gt.operation = "GREATER_THAN"
            gt.inputs[1].default_value = SNOW_NZ
            l.new(sep.outputs["Z"], gt.inputs[0])
            mix = n.new("ShaderNodeMixShader")
            l.new(gt.outputs[0], mix.inputs[0])
            l.new(base.outputs[0], mix.inputs[1])
            l.new(toon("snow").outputs[0], mix.inputs[2])
            l.new(mix.outputs[0], out.inputs["Surface"])
        else:
            l.new(base.outputs[0], out.inputs["Surface"])
        self.mats[key] = m
        return m

    # -- parts
    def part(self, kind, M, ramp, r2=1.0, snow=False):
        ob = bpy.data.objects.new("part", self.mesh(kind, r2))
        ob.matrix_world = M
        self.coll.objects.link(ob)
        slot = ob.material_slots[0]
        slot.link = "OBJECT"
        slot.material = self.mat(ramp, snow)
        self.objects.append(ob)

    def ell(self, F, c, r, ramp, snow=False):
        """Ellipsoid centred at c (in frame F) with radii r."""
        self.part("sphere", F @ T(c) @ scale4(*r), ramp, snow=snow)

    def seg(self, F, a, b, r, ramp, ext=0.45, squash=1.0, snow=False):
        """Ellipsoid stretched from a to b (a chunky limb), radius r."""
        a, b = Vector(a), Vector(b)
        d = b - a
        self.part("sphere", F @ T((a + b) / 2) @ aim(d) @ scale4(r, r * squash, d.length / 2 + r * ext),
                  ramp, snow=snow)

    def cone(self, F, a, b, ra, rb, ramp, squash=1.0, snow=False):
        """Cone / tapered cylinder from a (radius ra) to b (radius rb)."""
        a, b = Vector(a), Vector(b)
        if rb > ra:
            a, b, ra, rb = b, a, rb, ra
        d = b - a
        self.part("cone", F @ T((a + b) / 2) @ aim(d) @ scale4(ra, ra * squash, d.length / 2),
                  ramp, r2=rb / ra, snow=snow)

    def clear(self):
        bpy.data.batch_remove(self.objects)
        self.objects = []


# --------------------------------------------------------------- villagers ----
def villager_dims(v):
    d = dict(v)
    H, rh, kid = v["height"], v["head_r"], v.get("kid", False)
    d["k"] = H / 1.75
    d["hip_z"] = H * (0.42 if kid else 0.47)
    d["knee_z"] = H * (0.22 if kid else 0.25)
    d["ankle_z"] = H * 0.045
    d["head_c"] = H - 1.30 * rh             # hair cap pokes ~0.3 rh above the skull
    d["shoulder_z"] = d["head_c"] - 1.05 * rh - 0.02 * H
    d["T"] = d["shoulder_z"] - d["hip_z"]   # spine length, hip joint to shoulder
    d["thigh"] = d["hip_z"] - d["knee_z"]
    d["shin"] = d["knee_z"] - d["ankle_z"]
    d["upper_arm"] = H * (0.165 if kid else 0.17)
    d["forearm"] = H * (0.135 if kid else 0.145)
    return d


def ik2(s, t, a, b, pole):
    """Two-bone IK: shoulder s, target t, bone lengths a, b. Returns (elbow, wrist)."""
    d = t - s
    dist = max(min(d.length, a + b - 1e-4), abs(a - b) + 1e-4)
    dn = d.normalized()
    cos_a = (a * a + dist * dist - b * b) / (2 * a * dist)
    ang = math.acos(max(-1.0, min(1.0, cos_a)))
    pp = pole - dn * pole.dot(dn)
    pp = pp.normalized() if pp.length > 1e-6 else Vector((1, 0, 0))
    elbow = s + dn * (a * math.cos(ang)) + pp * (a * math.sin(ang))
    return elbow, s + dn * dist


def add_villager(kit, W, d, pose):
    """One posed villager. W = world matrix of the ground point (facing -Y = camera)."""
    k = d["k"]
    down = Vector((0, 0, -1))
    sit = "hands" in pose and pose["hands"] == "knees"
    stoop = d.get("stoop", 0)
    lean = pose.get("lean", 0) + stoop
    sw, hw, dp = d["shoulder"], d["hips"], d["depth"]
    ar, lr = d["arm_r"], d["leg_r"]
    T_ = d["T"]

    # ---- legs, worked out in pelvis space (origin at the hip joints' height)
    legs = {}
    for s, key in ((1, "legR"), (-1, "legL")):
        fwd, bend, out = pose[key]
        if stoop and not sit:
            bend += 8
        hip = Vector((s * hw, 0, 0))
        R1 = r3('Y', -s * out) @ r3('X', -fwd)
        knee = hip + (R1 @ down) * d["thigh"]
        R2 = r3('Y', -s * out) @ r3('X', -fwd + bend)
        ankle = knee + (R2 @ down) * d["shin"]
        legs[s] = (hip, knee, ankle, R1, pose.get("foot" + key[-1], 0))
    pz = d["ankle_z"] - min(l[2].z for l in legs.values())     # lowest foot on the ground
    shift = pose.get("shift", 0.0) * k
    Pm = W @ T((0, shift, pz))                                  # pelvis frame
    Sl = T((0, shift, pz)) @ r4('X', lean)                      # spine frame, root-local
    Sm = W @ Sl                                                 # spine frame, world
    Hm = Sm @ T((0, 0, d["head_c"] - d["hip_z"])) @ r4('X', -0.6 * stoop)

    tun = d["tunic"]
    for s, (hip, knee, ankle, R1, fp) in legs.items():
        kit.seg(Pm, hip, knee, lr * 1.05, d["skin"])                     # thigh, mostly under the hem
        kit.seg(Pm, knee, ankle, lr * 0.95, d["skin"] if d["legs"] == "skin" else d["legs"])  # shin / leg wrap
        foot_h = 0.05 * k
        Fm = Pm @ T(ankle) @ r4('X', fp)
        kit.ell(Fm, (0, -0.045 * k, -(d["ankle_z"] - foot_h)), (0.068 * k, 0.12 * k, foot_h), d["feet"])
        # skirt panel hanging along the thigh
        hem_len = d["hip_z"] - d["hem"]
        rp = lr + d["flare"] + 0.015
        kit.cone(Pm, hip + Vector((0, 0, 0.06 * k)), hip + (R1 @ down) * hem_len,
                 lr + 0.05 * k, rp, tun)
    # pelvis block + centre of the skirt
    kit.ell(Pm, (0, 0, 0.03 * k), (hw + lr + 0.02 * k, dp * 0.95, 0.13 * k), tun)
    hem_mid = max(-(d["hip_z"] - d["hem"]) * 0.55, 0.03 - pz)     # never below the ground (sitting)
    floor_rel = (0.03 - pz) / math.cos(math.radians(lean))       # ground level along the spine
    kit.cone(Pm, (0, 0, 0.12 * k), (0, 0, hem_mid), sw * 0.85, hw + lr + d["flare"] * 0.6, tun, squash=0.8)

    # ---- torso (spine frame)
    tc, tz = 0.5 * T_, 0.62 * T_
    kit.ell(Sm, (0, 0, tc), (sw * 0.95, dp, tz), tun)
    if d.get("belt"):
        zb = 0.12 * T_
        f = math.sqrt(max(0.0, 1 - ((zb - tc) / tz) ** 2))
        kit.cone(Sm, (0, 0, zb - 0.025 * k), (0, 0, zb + 0.025 * k), sw * 0.95 * f + 0.018,
                 sw * 0.95 * f + 0.018, d["belt"], squash=(dp * f + 0.018) / (sw * 0.95 * f + 0.018))
    kit.cone(Sm, (0, 0, T_ - 0.05 * k), (0, 0, d["head_c"] - d["hip_z"] - 0.1 * k), 0.075 * k, 0.07 * k, d["skin"])
    if d.get("necklace"):
        for i in range(9):
            a = math.radians(-80 + i * 20)
            kit.ell(Sm, (math.sin(a) * 0.13 * k, -math.cos(a) * dp * 0.95, T_ - 0.06 * k - 0.04 * k * math.cos(a)),
                    (0.026 * k,) * 3, d["necklace"])
    if d.get("cloak"):
        kit.ell(Sm, (0, 0.02 * k, T_ - 0.02 * k), (sw + 0.07 * k, dp + 0.075 * k, 0.11 * k), d["cloak"])
        hem_rel = max(d["hem"] - d["hip_z"] - 0.02, floor_rel)
        kit.cone(Sm, (0, dp * 0.9, T_ - 0.04 * k), (0, dp + 0.05 * k, hem_rel), sw * 0.95, sw + 0.09 * k,
                 d["cloak"], squash=0.35)
    if d.get("shawl"):
        kit.ell(Sm, (0, 0.0, T_ - 0.03 * k), (sw + 0.06 * k, dp + 0.07 * k, 0.12 * k), d["shawl"])
        kit.ell(Sm, (0, -dp - 0.03 * k, T_ - 0.17 * k), (0.10 * k, 0.05 * k, 0.12 * k), d["shawl"])
        kit.cone(Sm, (0, dp * 0.8, T_ - 0.05 * k), (0, dp + 0.03 * k, max(0.25 * T_, floor_rel)), sw * 0.9, sw + 0.04 * k,
                 d["shawl"], squash=0.4)

    # ---- arms (spine frame)
    sh = {s: Vector((s * sw, 0, T_ - ar * 0.8)) for s in (1, -1)}
    hands = {}
    tool = pose.get("tool")
    if tool:
        Sl_inv = Sl.inverted()
        H_, hc = d["height"], d["head_c"]
        if tool == "up":
            G = Vector((0.15 * k, -0.07 * k, hc - 0.08 * k))
            D = Vector((0.35, 0.75, 0.45)).normalized()
        else:
            G = Vector((0.03 * k, -0.30 * k, d["hip_z"] * 0.86))
            D = Vector((0.05, -0.45, -0.85)).normalized()
        G2 = G - D * 0.13 * k
        hands = {1: Sl_inv @ G, -1: Sl_inv @ G2}
        # haft and stone head (root frame)
        kit.seg(W, G - D * 0.2 * k, G + D * 0.44 * k, 0.026 * k, "wood", ext=0.3)
        head = G + D * 0.40 * k
        A = D.cross(Vector((1, 0, 0)))
        A = (A if A.length > 1e-3 else D.cross(Vector((0, 1, 0)))).normalized()
        if A.dot(Vector((0, 0, 1)) if tool == "down" else -FWD) < 0:
            A = -A
        kit.seg(W, head - A * 0.03 * k, head + A * 0.10 * k, 0.055 * k, "stone", ext=0.5)
    elif sit:
        Sl_inv = Sl.inverted()
        for s, (hip, knee, ankle, R1, fp) in legs.items():
            kn_root = Vector((knee.x, knee.y + shift, knee.z + pz))
            hands[s] = Sl_inv @ (kn_root + Vector((0, -0.07 * k, 0.07 * k)))
    for s in (1, -1):
        S0 = sh[s]
        if s in hands:
            pole = Vector((s * 1.0, 0.5, -0.3))
            elbow, wrist = ik2(S0, hands[s], d["upper_arm"], d["forearm"], pole)
            fdir = (wrist - elbow).normalized()
        else:
            fwd, bend, out = pose["armR" if s == 1 else "armL"]
            R1 = r3('Y', -s * out) @ r3('X', -fwd)
            elbow = S0 + (R1 @ down) * d["upper_arm"]
            R2 = r3('Y', -s * out) @ r3('X', -fwd - bend)
            fdir = R2 @ down
            wrist = elbow + fdir * d["forearm"]
        kit.seg(Sm, S0, elbow, ar, d["skin"])
        kit.seg(Sm, elbow, wrist, ar * 0.92, d["skin"])
        kit.ell(Sm, wrist + fdir * ar * 0.6, (ar * 1.25,) * 3, d["skin"])
        if d.get("sleeves"):
            kit.ell(Sm, S0 + Vector((0, 0, 0.01)), (ar * 1.6,) * 3, tun)

    # ---- head (head frame, origin at skull centre)
    add_head(kit, Hm, d)


def add_head(kit, Hm, d):
    rh, k = d["head_r"], d["k"]
    hair, style = d["hair"], d["hair_style"]
    kit.ell(Hm, (0, 0, 0), (rh, rh, rh), d["skin"])
    kit.ell(Hm, (0, 0.29 * rh, 0.24 * rh), (1.06 * rh, 1.06 * rh, 1.04 * rh), hair)
    if style == "long":
        kit.ell(Hm, (0, 0.40 * rh, -0.55 * rh), (1.0 * rh, 0.64 * rh, 1.02 * rh), hair)
    elif style == "bun":
        kit.ell(Hm, (0, 0.55 * rh, 0.98 * rh), (0.44 * rh,) * 3, hair)
    elif style == "topknot":
        kit.ell(Hm, (0, 0.22 * rh, 1.22 * rh), (0.34 * rh, 0.34 * rh, 0.36 * rh), hair)
    elif style == "pigtails":
        for s in (1, -1):
            kit.ell(Hm, (s * 1.05 * rh, 0.22 * rh, -0.45 * rh), (0.34 * rh, 0.34 * rh, 0.44 * rh), hair)
    if d.get("headband"):
        # a band hugging the hair cap, above the forehead
        kit.cone(Hm, (0, 0.29 * rh, 0.74 * rh), (0, 0.29 * rh, 0.92 * rh), 0.99 * rh, 0.86 * rh, d["headband"])
    # eyes and nose
    ex, ez = max(0.30 * rh, 0.0625), 0.12 * rh      # >= 1.5 px apart so the eyes never merge
    ey = -math.sqrt(rh * rh - ex * ex - ez * ez)
    for s in (1, -1):
        kit.ell(Hm, (s * ex, ey * 0.98, ez), (0.12 * rh, 0.10 * rh, 0.17 * rh), "eye")
    kit.ell(Hm, (0, -0.98 * rh, -0.12 * rh), (0.16 * rh,) * 3, d["skin"])
    if d.get("beard") == "short":
        kit.ell(Hm, (0, -0.58 * rh, -0.62 * rh), (0.74 * rh, 0.48 * rh, 0.46 * rh), hair)
    elif d.get("beard") == "long":
        kit.ell(Hm, (0, -0.58 * rh, -0.80 * rh), (0.72 * rh, 0.48 * rh, 0.72 * rh), hair)


# ------------------------------------------------------------------ trees ----
def add_tree(kit, W, name, season):
    spec = TREE_SHAPES[name]
    look = SEASON_LOOKS[spec["kind"]][season]
    if spec["kind"] == "leafy":
        add_leafy(kit, W, spec, look)
    elif spec["kind"] == "pine":
        add_pine(kit, W, spec, look)
    else:
        add_reeds(kit, W, spec, look)


def add_leafy(kit, W, spec, look):
    bare = look.get("leaves") is None
    snow = bool(look.get("snow"))
    bark = spec["bark"]
    for a, b, ra, rb in spec["trunk"] + spec.get("extra", []):
        kit.cone(W, a, b, ra, rb, bark, snow=snow)
    if spec.get("flare"):
        kit.cone(W, (0, 0, 0), (0, 0, 0.45), spec["flare"], spec["trunk"][0][2] * 0.9, bark, snow=snow)
    if spec.get("marks"):
        for i, (z, x) in enumerate([(0.55, -0.04), (0.95, 0.07), (1.35, -0.02), (1.85, 0.05), (2.3, 0.0)]):
            kit.ell(W, (x + 0.06 * z / 1.5, -0.13 + 0.02 * z, z), (0.06, 0.03, 0.025), "bark_mark")
    fork = Vector(spec["fork"])
    br = spec["branch_r"]
    for c, r in spec["blobs"]:
        c = Vector(c)
        kit.cone(W, fork, fork.lerp(c, 1.0 if bare else 0.7), br, br * 0.5, bark, snow=snow)
    if bare:
        rng = random.Random(spec["seed"])
        for c, r in spec["blobs"]:
            c = Vector(c)
            out = (c - fork).normalized()
            for _ in range(spec["twigs"]):
                jitter = Vector((rng.uniform(-0.9, 0.9), rng.uniform(-0.9, 0.9), rng.uniform(0.1, 1.0)))
                dirv = (out * 0.7 + jitter).normalized()
                tip = c + dirv * r * rng.uniform(0.75, 1.05)
                kit.cone(W, c, tip, 0.05, 0.028, bark, snow=snow)
                for _ in range(2):      # side shoots
                    p0 = c.lerp(tip, rng.uniform(0.4, 0.7))
                    j2 = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(0.0, 1.0)))
                    kit.cone(W, p0, p0 + (dirv * 0.6 + j2).normalized() * r * rng.uniform(0.35, 0.55),
                             0.032, 0.026, bark, snow=snow)
            if snow:
                kit.ell(W, c + Vector((0, 0, 0.05)), (0.12, 0.12, 0.06), "snow")
        return
    leaves = look["leaves"]
    for i, (c, r) in enumerate(spec["blobs"]):
        kit.ell(W, c, (r, r, r * 0.92), leaves[i % len(leaves)])
    if look.get("blossom"):
        rng = random.Random(spec["seed"] * 7 + 1)
        for c, r in spec["blobs"]:
            c, n = Vector(c), 0
            while n < spec["blossom"]:
                v = Vector((rng.gauss(0, 1), rng.gauss(0, 1), rng.gauss(0, 1))).normalized()
                if v.dot(TO_CAM) < 0.1:
                    continue
                kit.ell(W, c + v * r * 0.96, (0.10,) * 3, look["blossom"])
                n += 1


def add_pine(kit, W, spec, look):
    snow = bool(look.get("snow"))
    a, b, ra, rb = spec["trunk"]
    kit.cone(W, a, b, ra, rb, spec["bark"])
    kit.cone(W, (0, 0, 0), (0, 0, 0.3), ra * 1.5, ra, spec["bark"])
    rng = random.Random(spec["seed"])
    for i, (z, R, h, dx) in enumerate(spec["tiers"]):
        kit.cone(W, (dx, 0, z), (dx, 0, z + h), R, 0.0, look["needles"])
        n = spec["lumps"]
        for j in range(n):
            ang = 2 * math.pi * (j + 0.5 * (i % 2)) / n + rng.uniform(-0.2, 0.2)
            rr = R * 0.82
            kit.ell(W, (dx + rr * math.cos(ang), rr * math.sin(ang), z + 0.10),
                    (R * 0.30, R * 0.30, R * 0.13), look["needles"], snow=snow)
        if snow:
            f = 0.22
            kit.cone(W, (dx, 0, z + f * h), (dx, 0, z + h + 0.04), R * (1 - f) * 1.07, 0.0, "snow")


def add_reeds(kit, W, spec, look):
    rng = random.Random(spec["seed"])
    blade = look["blades"]
    for i in range(spec["blades"]):
        ang = rng.uniform(0, 2 * math.pi)
        rr = math.sqrt(rng.random()) * spec["radius"]
        base = Vector((rr * math.cos(ang), rr * math.sin(ang), 0))
        out = Vector((math.cos(ang), math.sin(ang), 0))
        if i < spec["blades"] // 4:     # short leaves arching out low: a clump, not a broom
            h = spec["height"] * rng.uniform(0.45, 0.6)
            lean1, lean2 = rng.uniform(28, 40), rng.uniform(55, 75)
        else:
            h = spec["height"] * rng.uniform(0.65, 1.0)
            lean1, lean2 = rng.uniform(8, 24), rng.uniform(22, 52)
        d1 = (out * math.sin(math.radians(lean1)) + Vector((0, 0, math.cos(math.radians(lean1)))))
        d2 = (out * math.sin(math.radians(lean2)) + Vector((0, 0, math.cos(math.radians(lean2)))))
        mid = base + d1 * h * 0.55
        top = mid + d2 * h * 0.45
        kit.cone(W, base, mid, 0.050, 0.036, blade, squash=0.5)
        kit.cone(W, mid, top, 0.036, 0.006, blade, squash=0.5)
    for i in range(spec["cattails"]):
        ang = rng.uniform(0, 2 * math.pi)
        rr = math.sqrt(rng.random()) * spec["radius"] * 0.7
        base = Vector((rr * math.cos(ang), rr * math.sin(ang), 0))
        tip = base + Vector((math.cos(ang) * 0.22, math.sin(ang) * 0.22, spec["height"] * rng.uniform(0.9, 1.1)))
        kit.cone(W, base, tip, 0.026, 0.02, blade)
        head = base.lerp(tip, 0.84)
        kit.seg(W, head - (tip - base).normalized() * 0.08, head + (tip - base).normalized() * 0.08,
                0.05, "cattail", ext=0.6)


# ---------------------------------------------------------------- render ----
def setup_render():
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    cy = sc.cycles
    cy.device = "CPU"
    cy.samples = 1
    cy.use_adaptive_sampling = False
    cy.use_denoising = False
    cy.pixel_filter_type = "BOX"
    cy.filter_width = 0.01
    cy.max_bounces = 0
    cy.seed = 0
    sc.render.film_transparent = True
    sc.render.dither_intensity = 0.0
    sc.render.resolution_percentage = 100
    sc.render.pixel_aspect_x = sc.render.pixel_aspect_y = 1.0
    sc.view_settings.view_transform = "Standard"
    sc.view_settings.look = "None"
    sc.view_settings.exposure = 0.0
    sc.view_settings.gamma = 1.0
    sc.display_settings.display_device = "sRGB"
    im = sc.render.image_settings
    im.file_format = "TARGA_RAW"
    im.color_mode = "RGBA"
    cam_data = bpy.data.cameras.new("sprite_cam")
    cam_data.type = "ORTHO"
    cam_data.sensor_fit = "HORIZONTAL"
    cam_data.clip_start = 1.0
    cam_data.clip_end = 400.0
    cam = bpy.data.objects.new("sprite_cam", cam_data)
    sc.collection.objects.link(cam)
    cam.matrix_world = T(-FWD * 150.0) @ r4('X', 90 - PITCH_DEG)
    sc.camera = cam
    return sc, cam


def sheet_point(px, py, sheet_w, sheet_h):
    """World point on the camera's central plane that lands on sheet pixel (px, py)."""
    return RIGHT * ((px - sheet_w / 2) / PPM) + UP * ((sheet_h / 2 - py) / PPM)


def render_sheet(sc, cam, sheet_w, sheet_h, tmpdir, name):
    cam.data.ortho_scale = sheet_w / PPM
    sc.render.resolution_x = sheet_w * SUPERSAMPLE
    sc.render.resolution_y = sheet_h * SUPERSAMPLE
    path = os.path.join(tmpdir, name + ".tga")
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    return read_tga(path)


def read_tga(path):
    with open(path, "rb") as f:
        data = f.read()
    id_len, cmap, itype = data[0], data[1], data[2]
    w = int.from_bytes(data[12:14], "little")
    h = int.from_bytes(data[14:16], "little")
    bpp, desc = data[16], data[17]
    assert itype == 2 and cmap == 0 and bpp == 32, f"unexpected TGA ({itype}, {bpp} bpp)"
    px = np.frombuffer(data, np.uint8, count=w * h * 4, offset=18 + id_len).reshape(h, w, 4)
    rgba = px[..., [2, 1, 0, 3]]
    if not desc & 0x20:
        rgba = rgba[::-1]
    return np.ascontiguousarray(rgba)


# ----------------------------------------------------------- pixel work ----
def quantise(rgba):
    """Sub-pixels -> palette index (nearest in OKLab), -1 where empty."""
    solid = rgba[..., 3] >= 128
    rgb = rgba[..., :3].astype(np.int64)
    packed = (rgb[..., 0] << 16) | (rgb[..., 1] << 8) | rgb[..., 2]
    uniq, inv = np.unique(packed[solid], return_inverse=True)
    cols = np.stack([(uniq >> 16) & 255, (uniq >> 8) & 255, uniq & 255], axis=1)
    dist = ((oklab(cols)[:, None, :] - PAL_LAB[None, :, :]) ** 2).sum(-1)
    idx = np.full(rgba.shape[:2], -1, dtype=np.int64)
    idx[solid] = dist.argmin(1)[inv.ravel()]
    return idx


def vote(idx4):
    """Majority vote of each SUPERSAMPLE^2 block -> one hard pixel."""
    S, K = SUPERSAMPLE, len(PAL_HEX)
    H, W = idx4.shape[0] // S, idx4.shape[1] // S
    blk = idx4.reshape(H, S, W, S).transpose(0, 2, 1, 3).reshape(H * W, S * S)
    nsolid = (blk >= 0).sum(1)
    keep = np.nonzero(nsolid >= ALPHA_VOTES)[0]
    sub = blk[keep]
    rows = np.repeat(np.arange(len(keep)), S * S).reshape(sub.shape)
    m = sub >= 0
    counts = np.bincount(rows[m] * K + sub[m], minlength=len(keep) * K).reshape(len(keep), K)
    dark_rank = np.argsort(np.argsort(-PAL_LAB[:, 0]))      # ties go to the darker colour
    col = (counts * 256 + dark_rank[None, :]).argmax(1)
    for di in DETAIL_IDX:
        col = np.where(counts[:, di] >= DETAIL_VOTES, di, col)
    out = np.full(H * W, -1, dtype=np.int64)
    out[keep] = col
    return out.reshape(H, W)


def add_outline(cell):
    """1 px selective outline just outside the silhouette (4-neighbour)."""
    h, w = cell.shape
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


def split_cells(idx, rows, cols, ch, cw):
    return idx.reshape(rows, ch, cols, cw).transpose(0, 2, 1, 3).copy()


def lowest_row(cell):
    ys = np.nonzero((cell >= 0).any(1))[0]
    return int(ys.max()) if len(ys) else -1


def highest_row(cell):
    ys = np.nonzero((cell >= 0).any(1))[0]
    return int(ys.min()) if len(ys) else -1


def crop(cell, top, fh, fw, label, warnings):
    """Cut the final frame out of a padded cell; complain if anything falls outside."""
    win = cell[top:top + fh, PAD_PX:PAD_PX + fw]
    lost = (cell >= 0).sum() - (win >= 0).sum()
    if lost:
        warnings.append(f"{label}: {lost} px clipped by the frame edge")
    edge = np.concatenate([win[0], win[-1], win[:, 0], win[:, -1]])
    if lost == 0 and (edge >= 0).any():
        warnings.append(f"{label}: touches the frame edge")
    return win


def to_rgba(idx):
    rgba = np.zeros(idx.shape + (4,), dtype=np.uint8)
    solid = idx >= 0
    rgba[solid, :3] = PAL_RGB[idx[solid]]
    rgba[solid, 3] = 255
    return rgba


def write_png(path, rgba):
    h, w, _ = rgba.shape
    raw = b"".join(b"\x00" + rgba[y].tobytes() for y in range(h))

    def chunk(tag, body):
        return struct.pack(">I", len(body)) + tag + body + struct.pack(">I", zlib.crc32(tag + body) & 0xFFFFFFFF)

    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n")
        f.write(chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)))
        f.write(chunk(b"IDAT", zlib.compress(raw, 9)))
        f.write(chunk(b"IEND", b""))


def write_json(path, obj):
    with open(path, "w") as f:
        json.dump(obj, f, indent=1)
        f.write("\n")


# ------------------------------------------------------------- the sheets ----
def build_villagers(sc, cam, tmpdir, warnings):
    fw, fh = VILLAGER_FRAME
    cw, ch = fw + 2 * PAD_PX, fh + 2 * PAD_PX
    cols, rows = len(VILLAGER_COLUMNS), len(VARIANTS) * len(VILLAGER_DIRS)
    sw, sh = cols * cw, rows * ch
    kit = Kit()
    t = time.time()
    for vi, v in enumerate(VARIANTS):
        d = villager_dims(v)
        for di, (dname, yaw) in enumerate(VILLAGER_DIRS.items()):
            r = vi * len(VILLAGER_DIRS) + di
            for c, pname in enumerate(VILLAGER_COLUMNS):
                # nominal ground point = (16, 44) of the frame; lined up exactly later
                p = sheet_point(c * cw + PAD_PX + fw / 2, r * ch + PAD_PX + fh - FOOT_PX, sw, sh)
                add_villager(kit, T(p) @ r4('Z', yaw), d, POSES[pname])
    print(f"[sprites] villagers: {len(kit.objects)} parts built in {time.time() - t:.1f}s")
    t = time.time()
    rgba4 = render_sheet(sc, cam, sw, sh, tmpdir, "villagers")
    print(f"[sprites] villagers: rendered {sw * SUPERSAMPLE}x{sh * SUPERSAMPLE} in {time.time() - t:.1f}s")
    kit.clear()
    cells = split_cells(vote(quantise(rgba4)), rows, cols, ch, cw)
    for r in range(rows):
        for c in range(cols):
            cells[r, c] = add_outline(cells[r, c])
    # line up each variant so its idle feet end FOOT_PX above the bottom (same shift for all its frames)
    out = np.full((rows * fh, cols * fw), -1, dtype=np.int64)
    stats = []
    for vi, v in enumerate(VARIANTS):
        nd = len(VILLAGER_DIRS)
        low = max(lowest_row(cells[vi * nd + di, 0]) for di in range(nd))
        top = low - (fh - FOOT_PX - 1)
        for di, dname in enumerate(VILLAGER_DIRS):
            r = vi * nd + di
            for c, pname in enumerate(VILLAGER_COLUMNS):
                win = crop(cells[r, c], top, fh, fw, f"villagers {v['name']} {dname} {pname}", warnings)
                out[r * fh:(r + 1) * fh, c * fw:(c + 1) * fw] = win
        idle_s = out[vi * nd * fh:(vi * nd + 1) * fh, 0:fw]
        stats.append(f"{v['name']}: {lowest_row(idle_s) - highest_row(idle_s) + 1} px tall (idle S); "
                     f"body centre stands {top - PAD_PX} px above the foot line")
    for s in stats:
        print("[sprites]   " + s)
    write_png(os.path.join(OUT_DIR, "villagers.png"), to_rgba(out))
    write_json(os.path.join(OUT_DIR, "villagers.json"), {
        "frameW": fw, "frameH": fh, "ppm": PPM, "pitchDeg": PITCH_DEG, "footPx": FOOT_PX,
        "columns": VILLAGER_COLUMNS, "dirs": list(VILLAGER_DIRS), "variants": [v["name"] for v in VARIANTS],
        "rows": rows,
    })
    return out


def build_trees(sc, cam, tmpdir, warnings):
    fw, fh = TREE_FRAME
    cw, ch = fw + 2 * PAD_PX, fh + 2 * PAD_PX
    cols, rows = len(SEASONS), len(TREE_KINDS)
    sw, sh = cols * cw, rows * ch
    kit = Kit()
    t = time.time()
    for r, (kind, var) in enumerate(TREE_KINDS):
        for c, season in enumerate(SEASONS):
            p = sheet_point(c * cw + PAD_PX + fw / 2, r * ch + PAD_PX + fh - TREE_BASE_PX, sw, sh)
            add_tree(kit, T(p), f"{kind}_{var}", season)
    print(f"[sprites] trees: {len(kit.objects)} parts built in {time.time() - t:.1f}s")
    t = time.time()
    rgba4 = render_sheet(sc, cam, sw, sh, tmpdir, "trees")
    print(f"[sprites] trees: rendered {sw * SUPERSAMPLE}x{sh * SUPERSAMPLE} in {time.time() - t:.1f}s")
    kit.clear()
    cells = split_cells(vote(quantise(rgba4)), rows, cols, ch, cw)
    for r in range(rows):
        for c in range(cols):
            cells[r, c] = add_outline(cells[r, c])
    out = np.full((rows * fh, cols * fw), -1, dtype=np.int64)
    frames = {}
    for r, (kind, var) in enumerate(TREE_KINDS):
        low = max(lowest_row(cells[r, c]) for c in range(cols))
        top = low - (fh - TREE_BASE_PX - 1)
        for c, season in enumerate(SEASONS):
            name = f"{kind}_{var}_{season}"
            out[r * fh:(r + 1) * fh, c * fw:(c + 1) * fw] = crop(cells[r, c], top, fh, fw, f"trees {name}", warnings)
            frames[name] = {"x": c * fw, "y": r * fh, "w": fw, "h": fh,
                            "anchorX": fw // 2, "anchorY": fh - TREE_BASE_PX}
    write_png(os.path.join(OUT_DIR, "trees.png"), to_rgba(out))
    write_json(os.path.join(OUT_DIR, "trees.json"), {"ppm": PPM, "pitchDeg": PITCH_DEG, "frames": frames})
    return out


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    only = argv[argv.index("--only") + 1] if "--only" in argv else None
    t0 = time.time()
    os.makedirs(OUT_DIR, exist_ok=True)
    sc, cam = setup_render()
    warnings, used = [], set()
    with tempfile.TemporaryDirectory(prefix="sprites_") as tmpdir:
        if only in (None, "villagers"):
            used |= set(np.unique(build_villagers(sc, cam, tmpdir, warnings)).tolist())
        if only in (None, "trees"):
            used |= set(np.unique(build_trees(sc, cam, tmpdir, warnings)).tolist())
    used.discard(-1)
    if only is None:
        order = sorted(used)
        write_json(os.path.join(OUT_DIR, "palette.json"), {
            "colors": [PAL_HEX[i] for i in order],
            "added": [h.lower() for h in EXTRA_COLOURS],
            "outlineOf": {PAL_HEX[i]: PAL_HEX[OUTLINE_OF[i]] for i in order},
        })
    for w in warnings:
        print("[sprites] WARNING " + w)
    print(f"[sprites] {len(used)} palette colours used; done in {time.time() - t0:.1f}s -> {OUT_DIR}")


main()
