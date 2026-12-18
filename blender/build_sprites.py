"""
build_sprites.py - sprite sheets for River Bend's HD-2D look.

Run from the repo root:
    npm run sprites
which calls:
    Blender -b --factory-startup -P blender/build_sprites.py --
Optional, for quick iteration (comma-separate several):
    ... -- --only villagers        the Hearth villagers sheet
    ... -- --only ages             every later-age villagers sheet
    ... -- --only iron             one age (plough, bronze, iron, kingdoms, sail, steam)
    ... -- --only animals          the animals sheet
    ... -- --only trees            the trees sheet
(--only skips palette.json, which needs every sheet.)

How it works
  1. Every villager pose and every tree is built from primitives (spheres,
     cones, cylinders) right here in code. No files are loaded.
  2. All frames of a sheet are laid out side by side in front of ONE
     orthographic camera (pitched PITCH_DEG down) and rendered in a single
     Cycles pass at SUPERSAMPLE x size (the villager sheets' raider rows get a
     second pass of their own). Materials are flat "emission" toon
     ramps: the surface normal is compared with a fixed key light and picks
     one of 2-3 palette tones. There are no real lights or shadows.
  3. numpy then snaps every sub-pixel to the nearest palette colour (OKLab),
     votes each SUPERSAMPLE x SUPERSAMPLE block down to one hard pixel, adds a
     1 px selective outline, lines the frames up on their ground line and
     writes the PNG + JSON.
Nothing is random except seeded RNGs, so a rerun gives identical files.

Outputs (public/sprites/):
    villagers.png / villagers.json   Hearth age: 9 variants x 3 directions x 8 poses, 32x48 frames
                                     (the 8 villagers, then raider)
    villagers-<age>.png / .json      one per later age (plough, bronze, iron, kingdoms, sail,
                                     steam), same layout; iron onwards add guard after the 8
                                     villagers, and every sheet ends with raider
    animals.png / animals.json       9 kinds x 3 directions x 6 poses, 64x64 frames
    trees.png / trees.json           6 tree kinds x 4 seasons, 96x128 frames
    palette.json                     the colours actually used

Villager sheet layout (villagers.json and every villagers-<age>.json)
    frameW, frameH   32, 48
    footPx           the idle feet (outline included) end this many px above the frame bottom;
                     the game anchors a frame at (frameW / 2, frameH - footPx)
    columns          idle, walk0, walk1, walk2, walk3, work0, work1, sit   (left to right)
    dirs             S, N, E   (E faces screen-right; mirror it for W)
    variants         man, woman, old_man, old_woman, young_man, young_woman, boy, girl,
                     then guard (iron, kingdoms, sail and steam sheets only),
                     then raider (last on every sheet: index 8 on the Hearth, plough and
                     bronze sheets, 9 from iron on). Look variants up by name.
                     The raider is the outside band that robs the stores: a dark hood or
                     hat, a red scarf over the face and a spear.
    rows             len(variants) * len(dirs); row = variant * len(dirs) + dir
    age              (age sheets only) the age's name
    For the guard and the raider, work0 = spear held ready and work1 = a downward stab.

Animal sheet layout (animals.json)
    frameW, frameH   64, 64
    footPx           the animal's ground point - the spot on the ground under the middle of
                     its body, halfway between front and hind legs - sits this many px above
                     the frame bottom at
                     x = frameW / 2, in every frame. Anchor at (frameW / 2, frameH - footPx),
                     like the villagers. Seen from the side (E) the feet stand on that line;
                     seen head-on (S) or from behind (N) the nearer feet reach a few px below
                     it and the far end of the body rises above, exactly as in the 3D view.
    columns          idle, walk0, walk1, walk2, walk3, act
    dirs             S, N, E   (E faces screen-right; mirror it for W)
    kinds            ox, goat, sheep, dog, wolf, bear, boar, horse, hen
    acts             kind -> what its "act" frame shows: graze (head down to the grass:
                     ox, goat, sheep, horse), peck (hen), sit (dog), lunge (wolf, snarling),
                     rear (bear, up on its hind legs, roaring), charge (boar, head down)
    rows             len(kinds) * len(dirs); row = kind * len(dirs) + dir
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
    # later-age cloth and metal
    "white":     ["#e9eef5", "#c7ccd4", "#9aa0ad"],   # bleached linen: coifs, aprons, collars
    "black":     ["#47323a", "#2e2230"],              # never the darkest colour: that one is the eyes
    "slate":     ["#6d7383", "#4a4f5c", "#2e2230"],   # dark grey wool / tweed
    "navy":      ["#4b5a8a", "#2b4a6e", "#2e2230"],
    "red":       ["#c05a4a", "#b0452c", "#7a2e22"],
    "sky":       ["#b8d0e6", "#86a8cf", "#4b5a8a"],
    "rose":      ["#f4b6c2", "#e889a3", "#c05a4a"],
    "straw_hat": ["#f2cf5b", "#dcae78", "#c08a55"],
    "iron":      ["#c7ccd4", "#6d7383", "#4a4f5c"],
    "bronze":    ["#f2cf5b", "#e8a23a", "#b0744c"],
    "gold":      ["#f2cf5b", "#e8a23a"],
    # raiders: dark, cold and muted, so they never read as one of the villagers
    "charcoal":  ["#4a4f5c", "#47323a", "#2e2230"],   # cold dark wool and coats
    "fur_black": ["#5c3b2e", "#47323a", "#2e2230"],   # black-brown hide and fur
    "blood":     ["#8a3b3b", "#7a2e22", "#47323a"],   # dark red: face scarves, shield paint
    # animals
    "ox":        ["#b0744c", "#7d4b32", "#4f2f22"],
    "horn":      ["#e6dcc3", "#b9a888", "#9c6b43"],
    "horse":     ["#dcae78", "#c08a55", "#9c6b43"],
    "sheep_face": ["#5c3b2e", "#47323a", "#2e2230"],
    "mouth":     ["#8a3b3b", "#47323a"],
    "comb":      ["#c05a4a", "#b0452c"],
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
#   (the later ages add more clothing fields: see AGES below)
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

# ---- Ages: villager outfits ---------------------------------------------------------
# Each later age gets its own sheet, villagers-<age>.png/json, laid out exactly like the
# Hearth sheet: the same variants in the same order, the same columns and directions.
# GUARD is added after the 8 villagers on the sheets whose "variants" table lists it, and
# RAIDER always comes last, on every sheet (the Hearth one too).
# An age only lists what CHANGES from the Hearth look in VARIANTS (or from GUARD / RAIDER):
#   tool      (shape, head ramp) everyone swings in the work frames; a variant may override it
#             shapes: stone_axe (Hearth) | axe | hammer | shovel
#   variants  variant name -> fields to override. None switches a feature off (cloak=None).
# Clothing fields on top of the Hearth ones (all optional, all RAMPS names):
#   arms      long sleeves (default: bare arms in the skin ramp); hands stay skin
#   thighs    upper legs (default skin, mostly under the hem). thighs = legs gives trousers
#             or hose; a different thighs ramp gives breeches over stockings
#   skirt     False = nothing hangs below the belt: the tunic becomes a waistcoat or jacket
#             and the trousers show
#   trim      a coloured band round the hem
#   apron     an apron hanging from the belt
#   vest      a waistcoat front showing between the open sides of a coat (the tunic)
#   collar    a neckcloth, cravat or neckerchief at the throat
#   pin       a cloak pin, or a pair of shoulder brooches when there's no cloak
#   buckle    shoe buckles
#   hat       (style, ramp) or (style, ramp, band ramp). Styles:
#             hood (comes with a shoulder cape) | cowl (a deeper hood, its brow low over the
#             eyes, with a cape) | coif | wimple (coif + neck cloth) | cap |
#             flat_cap | top_hat | tricorne | broad | slouch (wide brim, low crown) | straw |
#             mob_cap | bonnet |
#             helmet (conical, nasal guard) | kettle (brimmed war hat) | morion | peaked_cap
#   mask      a scarf pulled up over the nose and mouth: only the eyes show
#   spear     (style, head ramp): spear | halberd | staff. Carried upright in the right hand;
#             in the work frames work0 holds it ready and work1 stabs downward
#   shield    (face ramp, boss ramp): a small round shield strapped to the left forearm
# Mind the 48 px frame: a top hat only fits on a shorter figure (it's on the old man, 8 cm
# shorter in that age so the crown can stand tall), and
# hair styles that stick up (bun, topknot) should be set to "short" under a hat.
GUARD = dict(name="guard", height=1.74, head_r=0.21, shoulder=0.225, hips=0.10, depth=0.16,
             arm_r=0.066, leg_r=0.082, skin="skin_dark", hair="hair_brown", hair_style="short",
             beard="short", tunic="hide_dark", hem=0.56, flare=0.05, sleeves=True,
             belt="leather", legs="wrap", feet="leather")
# RAIDER: an outside band that comes to rob the stores. It has to read as "not one of ours,
# dangerous" at ~48 px, from the silhouette and colour: a dark hood or hat, a dark red scarf
# over the face, dark cold clothes (the "charcoal", "fur_black" and "blood" ramps, never the
# villagers' warm dyes) and a spear. A little taller and broader than the man. This is the
# Hearth look (fur, hide, a stone spearhead); the ages below change the kit as time goes on.
RAIDER = dict(name="raider", height=1.76, head_r=0.21, shoulder=0.235, hips=0.105, depth=0.165,
              arm_r=0.068, leg_r=0.084, skin="skin_light", hair="hair_black", hair_style="short",
              beard=None, tunic="fur_black", arms="fur_black", hem=0.54, flare=0.05, sleeves=True,
              belt="black", cloak="charcoal", thighs="fur_black", legs="fur_black", feet="black",
              hat=("cowl", "charcoal"), mask="blood", spear=("spear", "stone"),
              shield=("blood", "stone"))

AGES = {
    "plough": dict(   # dyed wool tunics and hoods, aprons, simple caps; less fur
        tool=("stone_axe", "stone"),
        variants=dict(
            man=dict(tunic="woad", arms="woad", hem=0.52, cloak=None, hat=("hood", "berry")),
            woman=dict(tunic="ochre", arms="ochre", hem=0.22, apron="linen", belt="leather",
                       hat=("coif", "linen")),
            old_man=dict(tunic="hide", arms="hide", hem=0.40, cloak="moss", hat=("cap", "rust")),
            old_woman=dict(tunic="berry", arms="berry", hem=0.14, shawl="linen",
                           hat=("coif", "white"), hair_style="short"),
            young_man=dict(tunic="linen", hat=("cap", "woad"), hair_style="short", necklace=None,
                           apron="hide", legs="wrap"),
            young_woman=dict(tunic="rust", arms="rust", hem=0.20, apron="linen"),
            boy=dict(tunic="moss", arms="moss", hat=("hood", "hide_dark")),
            girl=dict(tunic="woad", arms="woad", apron="linen"),
            raider=dict(tunic="charcoal", arms="charcoal", cloak="fur_black", hat=("cowl", "fur_black")),
        )),
    "bronze": dict(   # belted tunics with coloured hems, pinned cloaks, long dresses
        tool=("axe", "bronze"),
        variants=dict(
            man=dict(tunic="linen", trim="berry", cloak="woad", pin="gold"),
            woman=dict(tunic="woad", arms="woad", hem=0.10, trim="ochre", necklace="gold"),
            old_man=dict(tunic="hide_pale", arms="hide_pale", hem=0.20, trim="woad",
                         cloak="berry", pin="gold"),
            old_woman=dict(tunic="moss", arms="moss", hem=0.10, trim="linen", shawl="berry"),
            young_man=dict(tunic="ochre", trim="berry", necklace="gold"),
            young_woman=dict(tunic="linen", arms="linen", hem=0.10, trim="woad", belt="berry",
                             headband="gold"),
            boy=dict(tunic="woad", trim="linen"),
            girl=dict(tunic="ochre", hem=0.16, trim="berry"),
            raider=dict(tunic="charcoal", trim="blood", spear=("spear", "bronze"),
                        shield=("blood", "bronze")),
        )),
    "iron": dict(     # tunics over trousers, leather caps, brooched cloaks
        tool=("axe", "iron"),
        variants=dict(
            man=dict(tunic="moss", arms="moss", hem=0.62, thighs="hide_dark", legs="hide_dark",
                     hat=("cap", "hide"), cloak="berry", pin="gold"),
            woman=dict(tunic="woad", hem=0.10, arms="linen", pin="gold"),
            old_man=dict(tunic="hide", arms="hide", hem=0.58, thighs="stone", legs="stone",
                         cloak="woad", pin="gold"),
            old_woman=dict(tunic="berry", arms="berry", hem=0.10, shawl="moss",
                           hat=("coif", "linen"), hair_style="short"),
            young_man=dict(tunic="rust", hem=0.64, thighs="woad", legs="woad", necklace="gold",
                           hair_style="short"),
            young_woman=dict(tunic="moss", arms="moss", hem=0.10, belt="ochre", cloak="rust",
                             pin="gold"),
            boy=dict(tunic="ochre", arms="ochre", thighs="hide_dark", legs="hide_dark",
                     hat=("cap", "hide")),
            girl=dict(tunic="woad", arms="woad", hem=0.16),
            guard=dict(tunic="hide_dark", arms="hide_dark", hem=0.60, thighs="stone", legs="stone",
                       hat=("helmet", "iron"), cloak="woad", pin="gold", spear=("spear", "iron")),
            raider=dict(arms="charcoal", hem=0.58, thighs="charcoal", legs="charcoal",
                        cloak="fur_black", spear=("spear", "iron"), shield=("blood", "iron")),
        )),
    "kingdoms": dict(  # medieval: coifs and hoods, hose, gowns, one wide straw hat
        tool=("axe", "iron"),
        variants=dict(
            man=dict(tunic="woad", arms="woad", hem=0.52, thighs="hide_dark", legs="hide_dark",
                     cloak=None, hat=("hood", "rust")),
            woman=dict(tunic="berry", arms="berry", hem=0.06, hat=("wimple", "white"),
                       hair_style="short"),
            old_man=dict(tunic="hide_dark", arms="hide_dark", hem=0.08, cloak=None,
                         hat=("hood", "stone")),
            old_woman=dict(tunic="stone", arms="stone", hem=0.06, shawl="moss",
                           hat=("wimple", "white"), hair_style="short"),
            young_man=dict(tunic="linen", arms="linen", hem=0.56, thighs="berry", legs="berry",
                           necklace=None, hair_style="short", hat=("straw", "straw_hat")),
            young_woman=dict(tunic="moss", arms="moss", hem=0.06, apron="white", headband="berry"),
            boy=dict(tunic="rust", arms="rust", hem=0.36, thighs="hide_dark", legs="hide_dark",
                     hat=("hood", "moss")),
            girl=dict(tunic="woad", arms="woad", hem=0.08, apron="white"),
            guard=dict(tunic="rust", arms="iron", hem=0.52, thighs="hide_dark", legs="hide_dark",
                       hat=("kettle", "iron"), cloak="woad", spear=("spear", "iron")),
            raider=dict(tunic="charcoal", hem=0.52, thighs="charcoal", legs="charcoal",
                        cloak="fur_black", hat=("cowl", "black"), spear=("spear", "iron"),
                        shield=("blood", "iron")),
        )),
    "sail": dict(     # waistcoats, tricornes and broad hats, bonnets, aprons, buckled shoes
        tool=("axe", "iron"),
        variants=dict(
            man=dict(tunic="woad", arms="woad", hem=0.46, belt=None, cloak=None, vest="ochre",
                     collar="white", thighs="hide_dark", legs="white", feet="black", buckle="gold",
                     beard=None, hat=("tricorne", "black")),
            woman=dict(tunic="berry", arms="berry", hem=0.05, belt=None, apron="white",
                       collar="white", hat=("mob_cap", "white"), hair_style="short"),
            old_man=dict(tunic="hide_dark", arms="hide_dark", hem=0.42, belt=None, cloak=None,
                         vest="berry", collar="white", thighs="black", legs="stone", feet="black",
                         buckle="gold", stoop=8, hat=("broad", "black")),
            old_woman=dict(tunic="slate", arms="slate", hem=0.05, apron="white", shawl="berry",
                           hat=("mob_cap", "white"), hair_style="short"),
            young_man=dict(tunic="moss", skirt=False, arms="white", belt=None, necklace=None,
                           thighs="hide", legs="white", feet="black", buckle="gold",
                           hair_style="short", hat=("broad", "hide_dark")),
            young_woman=dict(tunic="woad", arms="woad", hem=0.05, belt=None, apron="white",
                             collar="white", headband=None, hat=("bonnet", "white", "berry")),
            boy=dict(tunic="rust", skirt=False, arms="white", belt=None, thighs="hide_dark",
                     legs="white", feet="black", hat=("cap", "woad")),
            girl=dict(tunic="ochre", arms="ochre", hem=0.06, belt=None, apron="white",
                      hat=("mob_cap", "white")),
            guard=dict(tunic="red", arms="red", hem=0.46, belt="black", collar="white",
                       thighs="slate", legs="black", feet="black", beard=None,
                       hat=("morion", "iron"), spear=("halberd", "iron")),
            raider=dict(tunic="charcoal", arms="charcoal", hem=0.16, belt="blood", cloak=None,
                        thighs="slate", legs="black", feet="black", hat=("slouch", "black"),
                        spear=("spear", "iron"), shield=None),
        )),
    "steam": dict(    # Victorian: flat caps, one top hat, waistcoats, long skirts, shawls, boots
        tool=("hammer", "iron"),
        variants=dict(
            man=dict(tunic="hide_dark", skirt=False, arms="white", belt=None, cloak=None,
                     collar="berry", thighs="slate", legs="slate", feet="black",
                     hat=("flat_cap", "slate")),
            woman=dict(tunic="woad", arms="woad", hem=0.04, belt=None, apron="white",
                       shawl="berry", hair_style="bun"),
            old_man=dict(tunic="black", arms="black", hem=0.40, belt=None, cloak=None,
                         vest="berry", collar="white", thighs="slate", legs="slate", feet="black",
                         height=1.62, hat=("top_hat", "black")),
            old_woman=dict(tunic="black", arms="black", hem=0.04, shawl="moss",
                           hat=("mob_cap", "white"), hair_style="short"),
            young_man=dict(tunic="slate", skirt=False, arms="white", belt=None, necklace=None,
                           collar="woad", thighs="hide_dark", legs="hide_dark", feet="black",
                           hair_style="short", hat=("flat_cap", "stone"),
                           tool=("shovel", "iron")),
            young_woman=dict(tunic="berry", arms="berry", hem=0.04, belt=None, apron="white",
                             hair_style="bun"),
            boy=dict(tunic="hide", skirt=False, arms="hide", belt=None, thighs="slate",
                     legs="slate", feet="black", hat=("flat_cap", "slate"),
                     tool=("shovel", "iron")),
            girl=dict(tunic="sky", arms="sky", hem=0.12, belt=None, apron="white"),
            guard=dict(tunic="navy", arms="navy", hem=0.44, belt="black", thighs="navy",
                       legs="navy", feet="black", beard=None,
                       hat=("peaked_cap", "navy", "black"), spear=("staff", "gold")),
            raider=dict(tunic="slate", arms="slate", hem=0.18, belt=None, cloak=None,
                        thighs="black", legs="black", feet="black", hat=("flat_cap", "black"),
                        spear=("spear", "iron"), shield=None),
        )),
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

# ---- Animals ---------------------------------------------------------------------------
ANIMAL_FRAME = (64, 64)     # w, h in px. Head-on (S) and from behind (N) a long animal's body
                            # rises up the frame (at 30 deg, 1 m of depth = 12 px of height), so
                            # the ox, horse and a rearing bear need 64 px of height, not 48
ANIMAL_FOOT_PX = 12         # the ground point under the middle of the animal sits this many px
                            # above the bottom (room for the nearer feet head-on)
ANIMAL_COLUMNS = ["idle", "walk0", "walk1", "walk2", "walk3", "act"]
ANIMAL_DIRS = {"S": 0, "N": 180, "E": 90}

# Walk cycle, a diagonal walk (front-right moves with hind-left). Each leg - FR, FL, HR, HL:
# front/hind, on screen-right/left when the animal faces the camera - gets (swing, bend) in
# units of the kind's stride and lift: swing = forward swing of the whole leg, bend = how far
# the lower leg folds back as it lifts.
ANIMAL_WALK = {
    "idle":  dict(FR=(0, 0), FL=(0, 0), HR=(0, 0), HL=(0, 0)),
    "walk0": dict(FR=(1, 0), HL=(1, 0), FL=(-0.8, 0.25), HR=(-0.8, 0.25)),
    "walk1": dict(FR=(0.05, 0), HL=(0.05, 0), FL=(0.3, 1), HR=(0.3, 1)),
    "walk2": dict(FL=(1, 0), HR=(1, 0), FR=(-0.8, 0.25), HL=(-0.8, 0.25)),
    "walk3": dict(FL=(0.05, 0), HR=(0.05, 0), FR=(0.3, 1), HL=(0.3, 1)),
}
FRONT_REST = (0, 0)         # (swing, bend) added to every front leg
HIND_REST = (-14, -26)      # hind legs: thigh slopes back, shank forward -> the hock points back

# The "act" frame. Legs here are in degrees (swing, bend[, splay out to the side]); missing
# legs stand as in idle.
#   pitch   body tilt about the hip joints, front up (deg); "sit" = solve it so the front feet
#           reach the ground
#   neck    added to the kind's neck angle (deg up); "ground" = lower it until the nose
#           touches the grass
#   head    added to the kind's head pitch (deg nose-down)
#   mouth   open the jaw; tail = lift the tail (deg up); ears_back = flatten pointed ears
ANIMAL_ACTS = {
    "graze":  dict(legs=dict(FR=(8, 0), FL=(-4, 0)), neck="ground", head=40),
    "sit":    dict(legs=dict(HR=(100, 195), HL=(100, 195)), pitch="sit", neck=8, head=-5,
                   tail=-15),
    "lunge":  dict(legs=dict(FR=(50, 30), FL=(32, 50), HR=(-40, -4), HL=(-28, 6)), pitch=-6,
                   neck=-22, head=-12, mouth=True, tail=55, ears_back=True),
    "rear":   dict(legs=dict(FR=(150, -30, 50), FL=(140, -20, 50), HR=(16, 28), HL=(8, 20)),
                   pitch=62, neck=40, head=-25, mouth=True),
    "charge": dict(legs=dict(FR=(55, 75), FL=(32, 40), HR=(-42, -6), HL=(-28, 10)), pitch=-8,
                   neck=-20, head=28, tail=50),
    "peck":   dict(pitch=-40),
}

# Kinds, in sheet order. Sizes in metres (a touch generous on heads, like the villagers).
# The body faces -y (the camera) at turn 0; x = right, z = up. The ground point (the sprite's
# anchor) is the middle of the body: halfway between the shoulder and hip joints.
#   back / rump_top  height of the back at the shoulders / at the hips
#   span             shoulder joint to hip joint, along the body
#   chest / rump     (half width, half length, half height) of the two body masses
#   belly            (half width, half height) of the barrel joining them
#   stance           half the gap between the left and right legs
#   leg_r / hoof_r   upper-leg radius / hoof or paw size; paws = True for padded feet
#   neck             (length, radius, angle up from level)
#   head             (half width, half length, half height) of the skull; head_pitch = nose down
#   snout            (length, half width, half height)
#   ears             (style, length, width): point | side | flop | round
#   horns            None | ox | goat;  tail = (style, length, radius): tuft | long | bushy |
#                    curl | stub | flag
#   ramps            coat; face / snout / legs / hoof / mane / under / saddle / horn / wool
#   extras           hump (radius), mane, wool (puffs), beard, tusks, ridge
#   stride / lift    walk swing and knee lift (deg)
ANIMALS = [
    dict(name="ox", act="graze", coat="ox", snout_ramp="hide_pale", hoof="black", horn="horn",
         tuft="black", back=1.24, rump_top=1.20, span=0.90, chest=(0.30, 0.36, 0.38),
         rump=(0.28, 0.33, 0.34), belly=(0.31, 0.35), stance=0.16, leg_r=0.072, hoof_r=0.07,
         neck=(0.30, 0.18, 6), head=(0.15, 0.19, 0.15), head_pitch=48, snout=(0.18, 0.12, 0.11),
         ears=("side", 0.11, 0.05), horns="ox", hump=0.15, tail=("tuft", 0.74, 0.028),
         stride=16, lift=55),
    dict(name="goat", act="graze", coat="white", snout_ramp="white", hoof="black", horn="leather",
         back=0.70, rump_top=0.72, span=0.48, chest=(0.14, 0.19, 0.17), rump=(0.13, 0.17, 0.15),
         belly=(0.14, 0.15), stance=0.075, leg_r=0.036, hoof_r=0.035,
         neck=(0.26, 0.08, 50), head=(0.09, 0.13, 0.10), head_pitch=38,
         snout=(0.12, 0.055, 0.06), ears=("side", 0.10, 0.032), horns="goat", beard=True,
         tail=("flag", 0.10, 0.03), stride=22, lift=60),
    dict(name="sheep", act="graze", coat="linen", wool="linen", face="sheep_face",
         snout_ramp="sheep_face", upper="sheep_face", legs="sheep_face", hoof="black", back=0.74,
         rump_top=0.74, span=0.48, chest=(0.21, 0.24, 0.23), rump=(0.21, 0.24, 0.23),
         belly=(0.22, 0.23), stance=0.085, leg_r=0.034, hoof_r=0.034, neck=(0.20, 0.10, 34),
         head=(0.085, 0.11, 0.09), head_pitch=40, snout=(0.10, 0.06, 0.065),
         ears=("side", 0.10, 0.032), tail=("stub", 0.0, 0.07), stride=20, lift=60),
    dict(name="dog", act="sit", coat="ochre", under="linen", snout_ramp="linen", nose="black",
         ears_ramp="fur_brown", paws=True, hoof="ochre", back=0.56, rump_top=0.54, span=0.44,
         chest=(0.12, 0.16, 0.15), rump=(0.11, 0.14, 0.12), belly=(0.10, 0.10), stance=0.065,
         leg_r=0.036, hoof_r=0.038, neck=(0.20, 0.075, 52), head=(0.10, 0.11, 0.095),
         head_pitch=4, snout=(0.12, 0.055, 0.052), ears=("flop", 0.13, 0.05),
         tail=("curl", 0.30, 0.035), stride=24, lift=65),
    dict(name="wolf", act="lunge", coat="fur_grey", under="white", saddle="stone",
         snout_ramp="white", nose="black", ears_ramp="slate", paws=True, hoof="fur_grey",
         tuft="slate", back=0.80, rump_top=0.76, span=0.60, chest=(0.15, 0.22, 0.21),
         rump=(0.12, 0.17, 0.15), belly=(0.12, 0.12), stance=0.075, leg_r=0.042, hoof_r=0.042,
         neck=(0.24, 0.105, 32), head=(0.115, 0.13, 0.105), head_pitch=12,
         snout=(0.17, 0.055, 0.052), ears=("point", 0.13, 0.055), tail=("bushy", 0.50, 0.07),
         stride=24, lift=60),
    dict(name="bear", act="rear", coat="leather", snout_ramp="hide", nose="black", paws=True,
         hoof="black", back=1.06, rump_top=1.00, span=0.84, chest=(0.33, 0.40, 0.38),
         rump=(0.32, 0.36, 0.35), belly=(0.33, 0.35), stance=0.19, leg_r=0.10, hoof_r=0.09,
         neck=(0.22, 0.20, 12), head=(0.18, 0.18, 0.17), head_pitch=12,
         snout=(0.15, 0.09, 0.085), ears=("round", 0.0, 0.065), hump=0.20,
         tail=("stub", 0.0, 0.06), stride=17, lift=55),
    dict(name="boar", act="charge", coat="slate", snout_ramp="slate", nose="skin_dark",
         hoof="black", mane="black", horn="bone", back=0.86, rump_top=0.76, span=0.62,
         chest=(0.21, 0.30, 0.32), rump=(0.17, 0.25, 0.24), belly=(0.18, 0.24), stance=0.10,
         leg_r=0.048, hoof_r=0.045, neck=(0.14, 0.19, -8), head=(0.15, 0.19, 0.16),
         head_pitch=26, snout=(0.22, 0.075, 0.075), ears=("point", 0.10, 0.05), tusks=True,
         ridge=True, tail=("tuft", 0.22, 0.02), stride=20, lift=55),
    dict(name="horse", act="graze", coat="horse", legs="black", hoof="black", mane="black",
         tuft="black", snout_ramp="horse", back=1.36, rump_top=1.36, span=0.86,
         chest=(0.25, 0.33, 0.32), rump=(0.26, 0.34, 0.31), belly=(0.26, 0.29), stance=0.14,
         leg_r=0.060, hoof_r=0.06, neck=(0.56, 0.15, 50), head=(0.12, 0.18, 0.13),
         head_pitch=58, snout=(0.25, 0.095, 0.11), ears=("point", 0.11, 0.04),
         tail=("long", 0.80, 0.075), stride=18, lift=60),
    dict(name="hen", act="peck", bird=True, coat="linen", tail_ramp="black", comb="comb",
         beak="gold", scale=1.2),
]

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


def basis(z, y):
    """Rotation (4x4) whose local Z runs along z and local Y as close to y as it can."""
    z = Vector(z).normalized()
    y = Vector(y)
    y = (y - z * y.dot(z))
    y = y.normalized() if y.length > 1e-6 else z.orthogonal().normalized()
    x = y.cross(z)
    return Matrix((x, y, z)).transposed().to_4x4()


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

    def oell(self, F, c, z, y, r, ramp):
        """Ellipsoid centred at c, its local z along z and local y toward y; radii r = (x, y, z)."""
        self.part("sphere", F @ T(c) @ basis(z, y) @ scale4(*r), ramp)

    def ocone(self, F, a, b, ra, rb, ramp, y, squash=1.0):
        """Cone from a to b like cone(), but flattened (squash) along the direction y."""
        a, b = Vector(a), Vector(b)
        if rb > ra:
            a, b, ra, rb = b, a, rb, ra
        d = b - a
        self.part("cone", F @ T((a + b) / 2) @ basis(d, y) @ scale4(ra, ra * squash, d.length / 2),
                  ramp, r2=rb / ra)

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
    skirt = d.get("skirt", True)
    thighs = d.get("thighs", d["skin"])
    hem_len = d["hip_z"] - d["hem"]
    rp = lr + d["flare"] + 0.015
    for s, (hip, knee, ankle, R1, fp) in legs.items():
        kit.seg(Pm, hip, knee, lr * 1.05, thighs)                       # thigh, mostly under the hem
        kit.seg(Pm, knee, ankle, lr * 0.95, d["skin"] if d["legs"] == "skin" else d["legs"])  # shin / leg wrap
        foot_h = 0.05 * k
        Fm = Pm @ T(ankle) @ r4('X', fp)
        kit.ell(Fm, (0, -0.045 * k, -(d["ankle_z"] - foot_h)), (0.068 * k, 0.12 * k, foot_h), d["feet"])
        if d.get("buckle"):
            kit.ell(Fm, (0, -0.105 * k, -(d["ankle_z"] - 1.75 * foot_h)), (0.04 * k, 0.025 * k, 0.025 * k),
                    d["buckle"])
        if skirt:
            # skirt panel hanging along the thigh
            kit.cone(Pm, hip + Vector((0, 0, 0.06 * k)), hip + (R1 @ down) * hem_len,
                     lr + 0.05 * k, rp, tun)
            if d.get("trim"):
                kit.cone(Pm, hip + (R1 @ down) * (hem_len - 0.065 * k), hip + (R1 @ down) * (hem_len + 0.004),
                         rp + 0.004, rp + 0.009, d["trim"])
    # pelvis block + centre of the skirt
    kit.ell(Pm, (0, 0, 0.03 * k), (hw + lr + 0.02 * k, dp * 0.95, 0.13 * k), tun if skirt else thighs)
    hem_mid = max(-(d["hip_z"] - d["hem"]) * 0.55, 0.03 - pz)     # never below the ground (sitting)
    floor_rel = (0.03 - pz) / math.cos(math.radians(lean))       # ground level along the spine
    if skirt:
        kit.cone(Pm, (0, 0, 0.12 * k), (0, 0, hem_mid), sw * 0.85, hw + lr + d["flare"] * 0.6, tun, squash=0.8)
    if d.get("apron"):
        # a flat panel from the belt down the lap: hangs in front standing, lies on the knees sitting
        alen = max(hem_len * 0.88 if skirt else 0.0, d["thigh"] * 0.95)
        bot = sum(((hip + (R1 @ down) * alen for hip, knee, ankle, R1, fp in legs.values())), Vector()) / 2
        u = bot.normalized()
        n = u.cross(Vector((1, 0, 0))).normalized()
        top = Vector((0, -(dp * 0.80 + 0.03 * k), 0.12 * T_))
        kit.ocone(Pm, top, bot + n * (rp + 0.035 * k), sw * 0.62, (hw + lr) * 0.95, d["apron"], n, squash=0.12)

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
    if d.get("vest"):
        kit.ell(Sm, (0, -dp * 0.5, tc + 0.05 * T_), (sw * 0.6, dp * 0.6, tz * 0.8), d["vest"])
    if d.get("collar"):
        kit.ell(Sm, (0, -dp * 0.62, T_ - 0.01 * k), (0.095 * k, 0.065 * k, 0.055 * k), d["collar"])
    if d.get("cloak"):
        kit.ell(Sm, (0, 0.02 * k, T_ - 0.02 * k), (sw + 0.07 * k, dp + 0.075 * k, 0.11 * k), d["cloak"])
        hem_rel = max(d["hem"] - d["hip_z"] - 0.02, floor_rel)
        kit.cone(Sm, (0, dp * 0.9, T_ - 0.04 * k), (0, dp + 0.05 * k, hem_rel), sw * 0.95, sw + 0.09 * k,
                 d["cloak"], squash=0.35)
        if d.get("pin"):     # the pin on the right shoulder, proud of the cloak
            px = 0.55 * sw
            py = 0.02 * k - (dp + 0.075 * k) * math.sqrt(max(0.0, 1 - (px / (sw + 0.07 * k)) ** 2))
            kit.ell(Sm, (px, py - 0.01 * k, T_ - 0.04 * k), (0.04 * k, 0.03 * k, 0.04 * k), d["pin"])
    elif d.get("pin"):       # no cloak: a pair of brooches holding the dress at the shoulders
        for s in (1, -1):
            kit.ell(Sm, (s * sw * 0.55, -dp * 0.80, T_ - 0.05 * k), (0.035 * k, 0.03 * k, 0.035 * k), d["pin"])
    if d.get("shawl"):
        kit.ell(Sm, (0, 0.0, T_ - 0.03 * k), (sw + 0.06 * k, dp + 0.07 * k, 0.12 * k), d["shawl"])
        kit.ell(Sm, (0, -dp - 0.03 * k, T_ - 0.17 * k), (0.10 * k, 0.05 * k, 0.12 * k), d["shawl"])
        kit.cone(Sm, (0, dp * 0.8, T_ - 0.05 * k), (0, dp + 0.03 * k, max(0.25 * T_, floor_rel)), sw * 0.9, sw + 0.04 * k,
                 d["shawl"], squash=0.4)
    hat = d.get("hat")
    if hat and hat[0] in ("hood", "cowl"):    # the hood's shoulder cape
        kit.ell(Sm, (0, 0.01 * k, T_ - 0.01 * k), (sw + 0.05 * k, dp + 0.06 * k, 0.12 * k), hat[1])
    if hat and hat[0] == "wimple":     # the cloth wrapped round the neck and chin
        kit.ell(Sm, (0, -0.01 * k, T_ + 0.06 * k), (0.115 * k, 0.105 * k, 0.10 * k), hat[1])

    # ---- arms (spine frame)
    sh = {s: Vector((s * sw, 0, T_ - ar * 0.8)) for s in (1, -1)}
    hands = {}
    tool = pose.get("tool")
    spear = d.get("spear")
    carry = bool(spear) and not tool and not sit
    if tool and spear:
        Sl_inv = Sl.inverted()
        G, D, G2, back, front = spear_grip(d, tool)
        hands = {1: Sl_inv @ G, -1: Sl_inv @ G2}
        add_spear(kit, W, G - D * back, G + D * front, spear, k)
    elif tool:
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
        # haft and head (root frame)
        kit.seg(W, G - D * 0.2 * k, G + D * 0.44 * k, 0.026 * k, "wood", ext=0.3)
        A = D.cross(Vector((1, 0, 0)))
        A = (A if A.length > 1e-3 else D.cross(Vector((0, 1, 0)))).normalized()
        if A.dot(Vector((0, 0, 1)) if tool == "down" else -FWD) < 0:
            A = -A
        shape, metal = d.get("tool", ("stone_axe", "stone"))
        add_tool_head(kit, W, G, D, A, shape, metal, k)
    elif sit:
        Sl_inv = Sl.inverted()
        for s, (hip, knee, ankle, R1, fp) in legs.items():
            kn_root = Vector((knee.x, knee.y + shift, knee.z + pz))
            hands[s] = Sl_inv @ (kn_root + Vector((0, -0.07 * k, 0.07 * k)))
        if spear:   # propped upright beside the sitter
            x = sw + 0.16 * k
            add_spear(kit, W, Vector((x, shift - 0.02 * k, 0.03)), Vector((x - 0.03 * k, shift + 0.08 * k, 1.60 * k)),
                      spear, k)
    elif carry:
        # the spear hand holds still in front of the hip while the other arm swings
        hands[1] = Vector((sw + 0.03 * k, -0.20 * k, 0.36 * T_))
    arms = d.get("arms", d["skin"])
    hand_c, elbows = {}, {}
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
        kit.seg(Sm, S0, elbow, ar, arms)
        kit.seg(Sm, elbow, wrist, ar * 0.92, arms)
        elbows[s] = elbow
        hand_c[s] = wrist + fdir * ar * 0.6
        kit.ell(Sm, hand_c[s], (ar * 1.25,) * 3, d["skin"])
        if d.get("sleeves"):
            kit.ell(Sm, S0 + Vector((0, 0, 0.01)), (ar * 1.6,) * 3, tun)
    if carry:
        hr = Sl @ hand_c[1]
        add_spear(kit, W, Vector((hr.x, hr.y, 0.06 * k)), Vector((hr.x, hr.y, 1.70 * k)), spear, k)
    if d.get("shield"):
        add_shield(kit, Sm, elbows[-1], hand_c[-1], d["shield"], k)

    # ---- head (head frame, origin at skull centre)
    add_head(kit, Hm, d)


def spear_grip(d, tool):
    """Spear work frames (root frame): right-hand grip G, shaft direction D (butt -> point),
    left-hand grip G2, and how far the shaft runs behind and ahead of G."""
    k, hz = d["k"], d["hip_z"]
    if tool == "up":      # held ready, upright in front of the chest
        G = Vector((0.10 * k, -0.24 * k, hz + 0.06 * k))
        D = Vector((0.05, -0.12, 0.99)).normalized()
        return G, D, G - D * 0.30 * k, 0.80 * k, 0.82 * k
    G = Vector((0.10 * k, -0.18 * k, hz + 0.04 * k))   # a downward stab, point forward and low
    D = Vector((0.05, -0.50, -0.86)).normalized()
    return G, D, G - D * 0.34 * k, 0.98 * k, 0.62 * k


def add_spear(kit, W, butt, point, spear, k):
    """Shaft from butt to point (root frame) with a spearhead, halberd head or staff knob."""
    style, metal = spear
    D = (point - butt).normalized()
    side = Vector((0.7, -0.7, 0.0))
    side = (side - D * side.dot(D)).normalized()
    if style == "staff":
        kit.seg(W, butt, point, 0.028 * k, "wood", ext=0.2)
        kit.ell(W, point, (0.045 * k,) * 3, metal)
        return
    kit.seg(W, butt, point - D * 0.10 * k, 0.024 * k, "wood", ext=0.2)
    kit.oell(W, point - D * 0.09 * k, D, side.cross(D), (0.04 * k, 0.014 * k, 0.10 * k), metal)
    if style == "halberd":
        p = point - D * 0.28 * k
        kit.oell(W, p + side * 0.07 * k, D, side.cross(D), (0.075 * k, 0.014 * k, 0.085 * k), metal)
        kit.cone(W, p, p - side * 0.08 * k, 0.025 * k, 0.004, metal)


def add_shield(kit, F, elbow, hand, shield, k):
    """A small round shield strapped to the left forearm (spine frame F), its face turned
    out to the side and forward, with a metal boss in the middle."""
    face, boss = shield
    fa = (hand - elbow).normalized()
    n = Vector((-0.80, -0.60, 0.0))
    n = (n - fa * n.dot(fa)).normalized()
    c = elbow + (hand - elbow) * 0.55 + n * 0.07 * k
    kit.oell(F, c, n, fa, (0.17 * k, 0.17 * k, 0.03 * k), face)
    kit.ell(F, c + n * 0.03 * k, (0.05 * k,) * 3, boss)


def add_tool_head(kit, W, G, D, A, shape, ramp, k):
    """The working end of the tool; haft along D from grip G, A = the blade's side."""
    head = G + D * 0.40 * k
    if shape == "stone_axe":
        kit.seg(W, head - A * 0.03 * k, head + A * 0.10 * k, 0.055 * k, ramp, ext=0.5)
    elif shape == "axe":
        kit.oell(W, head + A * 0.06 * k, D, A.cross(D), (0.075 * k, 0.02 * k, 0.075 * k), ramp)
    elif shape == "hammer":
        kit.cone(W, head - A * 0.10 * k, head + A * 0.10 * k, 0.05 * k, 0.05 * k, ramp)
    elif shape == "shovel":
        kit.oell(W, G + D * 0.56 * k, D, A, (0.085 * k, 0.016 * k, 0.11 * k), ramp)
    else:
        raise ValueError(f"unknown tool shape {shape}")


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
    if d.get("mask"):
        # a scarf over the nose and mouth, wrapped round to the back of the neck: the eyes show
        kit.ell(Hm, (0, -0.10 * rh, -0.42 * rh), (1.10 * rh, 1.10 * rh, 0.64 * rh), d["mask"])
    else:
        kit.ell(Hm, (0, -0.98 * rh, -0.12 * rh), (0.16 * rh,) * 3, d["skin"])
    if d.get("beard") == "short":
        kit.ell(Hm, (0, -0.58 * rh, -0.62 * rh), (0.74 * rh, 0.48 * rh, 0.46 * rh), hair)
    elif d.get("beard") == "long":
        kit.ell(Hm, (0, -0.58 * rh, -0.80 * rh), (0.72 * rh, 0.48 * rh, 0.72 * rh), hair)
    if d.get("hat"):
        add_hat(kit, Hm, rh, d["hat"])


def add_hat(kit, Hm, rh, hat):
    """Headwear in the head frame (origin at the skull centre, face toward -y)."""
    style, c = hat[0], hat[1]
    band = hat[2] if len(hat) > 2 else None
    R = rh
    if style == "hood":
        kit.ell(Hm, (0, 0.30 * R, 0.20 * R), (1.24 * R, 1.22 * R, 1.18 * R), c)
    elif style == "cowl":         # a deep hood with its brow pulled low over the eyes
        kit.ell(Hm, (0, 0.26 * R, 0.24 * R), (1.26 * R, 1.24 * R, 1.20 * R), c)
        kit.ell(Hm @ T((0, -0.80 * R, 0.62 * R)) @ r4('X', -20), (0, 0, 0), (1.02 * R, 0.30 * R, 0.24 * R), c)
    elif style in ("coif", "wimple"):
        kit.ell(Hm, (0, 0.24 * R, 0.18 * R), (1.12 * R, 1.14 * R, 1.12 * R), c)
    elif style == "cap":
        kit.ell(Hm, (0, 0.20 * R, 0.44 * R), (1.10 * R, 1.13 * R, 0.92 * R), c)
    elif style == "flat_cap":     # a flat pancake pulled forward over the brow, and a short peak
        kit.ell(Hm @ T((0, -0.08 * R, 0.80 * R)) @ r4('X', 10), (0, 0, 0), (1.20 * R, 1.30 * R, 0.38 * R), c)
        kit.ell(Hm @ T((0, -1.02 * R, 0.52 * R)) @ r4('X', 16), (0, 0, 0), (0.80 * R, 0.42 * R, 0.09 * R), c)
    elif style == "top_hat":
        kit.cone(Hm, (0, 0.12 * R, 0.54 * R), (0, 0.12 * R, 0.64 * R), 1.32 * R, 1.32 * R, c, squash=0.92)
        kit.cone(Hm, (0, 0.10 * R, 0.56 * R), (0, 0.10 * R, 1.88 * R), 0.70 * R, 0.74 * R, c)
        if band:
            kit.cone(Hm, (0, 0.10 * R, 0.62 * R), (0, 0.10 * R, 0.88 * R), 0.73 * R, 0.73 * R, band)
    elif style == "tricorne":
        kit.ell(Hm, (0, 0.15 * R, 0.70 * R), (0.98 * R, 1.0 * R, 0.62 * R), c)
        kit.cone(Hm, (0, 0.07 * R, 0.60 * R), (0, 0.07 * R, 0.74 * R), 1.18 * R, 1.18 * R, c)
        pts = [Vector((0, -1.42 * R, 0.84 * R)), Vector((1.32 * R, 0.84 * R, 0.98 * R)),
               Vector((-1.32 * R, 0.84 * R, 0.98 * R))]
        for i in range(3):
            kit.cone(Hm, pts[i], pts[(i + 1) % 3], 0.19 * R, 0.19 * R, c)
            kit.ell(Hm, pts[i], (0.20 * R,) * 3, c)
    elif style == "broad":
        kit.cone(Hm, (0, 0.10 * R, 0.64 * R), (0, 0.10 * R, 0.74 * R), 1.38 * R, 1.38 * R, c)
        kit.cone(Hm, (0, 0.10 * R, 0.70 * R), (0, 0.10 * R, 1.55 * R), 0.96 * R, 0.86 * R, c)
        if band:
            kit.cone(Hm, (0, 0.10 * R, 0.74 * R), (0, 0.10 * R, 0.96 * R), 0.97 * R, 0.95 * R, band)
    elif style == "slouch":       # a soft hat with a wide brim and a low crown
        kit.ell(Hm, (0, 0.10 * R, 0.66 * R), (1.62 * R, 1.62 * R, 0.10 * R), c)
        kit.ell(Hm, (0, 0.12 * R, 0.80 * R), (0.98 * R, 1.00 * R, 0.56 * R), c)
    elif style == "straw":
        kit.ell(Hm, (0, 0.12 * R, 0.78 * R), (0.98 * R, 1.0 * R, 0.70 * R), c)
        kit.cone(Hm, (0, 0.12 * R, 0.72 * R), (0, 0.12 * R, 0.54 * R), 1.0 * R, 1.92 * R, c)
    elif style == "mob_cap":
        kit.ell(Hm, (0, 0.30 * R, 0.42 * R), (1.18 * R, 1.20 * R, 1.02 * R), c)
        if band:
            kit.cone(Hm, (0, 0.24 * R, 0.22 * R), (0, 0.24 * R, 0.40 * R), 1.16 * R, 1.14 * R, band)
    elif style == "bonnet":
        kit.ell(Hm, (0, 0.38 * R, 0.28 * R), (1.20 * R, 1.18 * R, 1.16 * R), c)
        for i in range(9):       # the brim standing proud round the face
            a = math.radians(-105 + i * 26.25)
            kit.ell(Hm, (1.16 * R * math.sin(a), -0.98 * R, 0.18 * R + 1.16 * R * math.cos(a)), (0.24 * R,) * 3, c)
        if band:                 # a ribbon round the crown, tied in a bow under the chin
            kit.cone(Hm, (0, 0.40 * R, 0.62 * R), (0, 0.42 * R, 0.86 * R), 1.17 * R, 1.11 * R, band)
            kit.ell(Hm, (0, -0.70 * R, -0.95 * R), (0.30 * R, 0.16 * R, 0.16 * R), band)
    elif style == "helmet":
        kit.cone(Hm, (0, 0.12 * R, 0.30 * R), (0, 0.06 * R, 1.75 * R), 1.14 * R, 0.04 * R, c)
        kit.cone(Hm, (0, 0.12 * R, 0.26 * R), (0, 0.12 * R, 0.46 * R), 1.17 * R, 1.15 * R, band or c)
        kit.seg(Hm, (0, -1.10 * R, 0.50 * R), (0, -1.06 * R, -0.15 * R), 0.10 * R, c)
    elif style == "kettle":
        kit.ell(Hm, (0, 0.10 * R, 0.52 * R), (1.10 * R, 1.12 * R, 0.98 * R), c)
        kit.cone(Hm, (0, 0.10 * R, 0.50 * R), (0, 0.10 * R, 0.30 * R), 1.08 * R, 1.75 * R, band or c)
    elif style == "morion":
        kit.ell(Hm, (0, 0.12 * R, 0.55 * R), (1.08 * R, 1.12 * R, 0.95 * R), c)
        kit.ell(Hm, (0, 0.12 * R, 1.25 * R), (0.14 * R, 0.95 * R, 0.42 * R), c)
        kit.ell(Hm, (0, 0.12 * R, 0.42 * R), (1.20 * R, 1.70 * R, 0.12 * R), c)
        kit.seg(Hm, (0, -1.45 * R, 0.45 * R), (0, -1.80 * R, 0.85 * R), 0.16 * R, c)
        kit.seg(Hm, (0, 1.65 * R, 0.45 * R), (0, 2.00 * R, 0.85 * R), 0.16 * R, c)
    elif style == "peaked_cap":
        kit.cone(Hm, (0, 0.08 * R, 0.42 * R), (0, 0.02 * R, 1.28 * R), 1.06 * R, 1.12 * R, c)
        kit.cone(Hm, (0, 0.08 * R, 0.40 * R), (0, 0.08 * R, 0.62 * R), 1.09 * R, 1.09 * R, band or c)
        kit.ell(Hm @ T((0, -0.98 * R, 0.40 * R)) @ r4('X', 18), (0, 0, 0), (0.78 * R, 0.45 * R, 0.08 * R), band or c)
    else:
        raise ValueError(f"unknown hat style {style}")


# ---------------------------------------------------------------- animals ----
DOWN = Vector((0, 0, -1))


def leg_points(joint, swing, bend, lens, rest, out=0.0, side=1):
    """Knee and foot of a two-part leg hanging from joint (angles in the world frame)."""
    fwd = swing + rest[0]
    S = r3('Y', -side * out)
    knee = joint + (S @ r3('X', -fwd) @ DOWN) * lens[0]
    end = knee + (S @ r3('X', -fwd + bend + rest[1]) @ DOWN) * lens[1]
    return knee, end


def quad_dims(a):
    """Derived sizes of a four-legged kind (body frame: ground under the middle, facing -y)."""
    d = dict(a)
    d["chest_c"] = Vector((0, -a["span"] / 2, a["back"] - a["chest"][2]))
    d["rump_c"] = Vector((0, a["span"] / 2, a["rump_top"] - a["rump"][2]))
    d["sz"] = d["chest_c"].z - 0.25 * a["chest"][2]       # shoulder joint height
    d["hz"] = d["rump_c"].z - 0.10 * a["rump"][2]         # hip joint height
    lf = d["sz"] - a["hoof_r"]
    d["front_seg"] = (lf * 0.52, lf * 0.48)
    drop = -leg_points(Vector(), 0, 0, (1, 1), HIND_REST)[1].z
    lh = (d["hz"] - a["hoof_r"]) / drop
    d["hind_seg"] = (lh, lh)
    return d


def quad_pose(a, pname):
    if pname in ANIMAL_WALK:
        legs = {key: (sw_ * a["stride"], bd * a["lift"]) for key, (sw_, bd) in ANIMAL_WALK[pname].items()}
        return dict(legs=legs)
    return ANIMAL_ACTS[a["act"]]


def add_quadruped(kit, W, a, pname):
    pose = quad_pose(a, pname)
    yS, yH, st = -a["span"] / 2, a["span"] / 2, a["stance"]
    lp = {key: pose.get("legs", {}).get(key, (0, 0)) for key in ("FR", "FL", "HR", "HL")}
    pivot = Vector((0, yH, a["hz"]))

    def solve(pitch):
        P = T(pivot) @ r4('X', -pitch) @ T(-pivot)
        legs = {}
        for key in ("FR", "FL", "HR", "HL"):
            front = key[0] == "F"
            x = st if key[1] == "R" else -st
            j = P @ Vector((x, yS, a["sz"])) if front else Vector((x, yH, a["hz"]))
            sw_, bd, *out = lp[key]
            knee, end = leg_points(j, sw_, bd, a["front_seg"] if front else a["hind_seg"],
                                   FRONT_REST if front else HIND_REST, out[0] if out else 0.0,
                                   1 if x > 0 else -1)
            legs[key] = (j, knee, end)
        return P, legs

    pitch = pose.get("pitch", 0)
    if pitch == "sit":      # tip the body up until the straight front legs reach the ground
        best = None
        for p10 in range(0, 851, 5):
            P, legs = solve(p10 / 10)
            err = abs(min(legs[k_][2].z for k_ in ("FR", "FL")) - min(legs[k_][2].z for k_ in ("HR", "HL")))
            if best is None or err < best[0]:
                best = (err, p10 / 10)
        pitch = best[1]
    P, legs = solve(pitch)
    lift = a["hoof_r"] - min(l[2].z for l in legs.values())
    L = W @ T((0, 0, lift))          # level frame, feet on the ground (z = -lift is the ground)
    B = L @ P                        # body frame, tilted by the pose
    coat = a["coat"]
    body = a.get("wool", coat)
    cc, rc = a["chest_c"], a["rump_c"]

    # ---- legs (level frame)
    for key, (j, knee, end) in legs.items():
        front = key[0] == "F"
        kit.seg(L, j, knee, a["leg_r"] * (1.25 if front else 1.55), a.get("upper", coat), ext=0.35)
        kit.seg(L, knee, end, a["leg_r"] * 0.82, a.get("legs", coat), ext=0.35)
        h = a["hoof_r"]
        if a.get("paws"):
            kit.ell(L, end + Vector((0, -h * 0.55, -h * 0.25)), (h, h * 1.45, h * 0.75), a["hoof"])
        else:
            kit.ell(L, end + Vector((0, -h * 0.15, -h * 0.2)), (h * 0.95, h * 1.1, h * 0.8), a["hoof"])

    # ---- body (tilted frame)
    kit.ell(B, cc, a["chest"], body)
    kit.ell(B, rc, a["rump"], body)
    bx, bz = a["belly"]
    kit.seg(B, cc, rc, bx, body, ext=0.05, squash=bz / bx)
    ch = a["chest"]
    if a.get("under"):
        kit.ell(B, cc + Vector((0, -ch[1] * 0.42, -ch[2] * 0.30)), (ch[0] * 0.72, ch[1] * 0.62, ch[2] * 0.66),
                a["under"])
    if a.get("hump"):
        hm = a["hump"]
        kit.ell(B, (0, yS + 0.04, a["back"] - hm * 0.55), (ch[0] * 0.62, hm * 1.4, hm), coat)
    if a.get("saddle"):
        kit.seg(B, (0, yS + 0.02, a["back"] - 0.035), (0, yH - 0.04, a["rump_top"] - 0.035), ch[0] * 0.78,
                a["saddle"], ext=0.25, squash=0.55)
    if a.get("wool"):
        rng = random.Random(7)
        for i in range(28):
            t = rng.uniform(-0.25, 1.25)
            th = rng.uniform(-1.9, 1.9)
            c0 = cc.lerp(rc, t)
            kit.ell(B, c0 + Vector((math.sin(th) * bx * 0.9, 0, math.cos(th) * bz * 0.9)),
                    (rng.uniform(0.075, 0.10),) * 3, a["wool"])
    if a.get("ridge"):
        for i in range(7):
            t = i / 6
            kit.ell(B, (0, yS - 0.14 + t * a["span"] * 0.75, a["back"] + 0.005 - t * 0.07),
                    (0.035, 0.075, 0.06), a["mane"])

    # ---- neck and head (level frame)
    nl, nr, na0 = a["neck"]
    nb = P @ (cc + Vector((0, -ch[1] * 0.55, ch[2] * 0.45)))
    hp = a["head_pitch"] + pose.get("head", 0)
    hx, hy, hzr = a["head"]
    sl, sx, sz_ = a["snout"]

    def head_c(na):
        return nb + Vector((0, -math.cos(math.radians(na)), math.sin(math.radians(na)))) * nl

    if pose.get("neck") == "ground":     # lower the neck until the nose reaches the grass
        na = min(range(-89, 61), key=lambda n: abs(
            (head_c(n) + r3('X', hp) @ Vector((0, -(hy + sl), -hzr * 0.3))).z - (0.05 - lift)))
    else:
        na = na0 + pose.get("neck", 0)
    hc = head_c(na)
    Hd = L @ T(hc) @ r4('X', hp)
    kit.seg(L, nb, hc, nr, body if a.get("wool") else coat, ext=0.3)
    face = a.get("face", coat)
    sr = a.get("snout_ramp", face)
    kit.ell(Hd, (0, 0, 0), (hx, hy, hzr), face)
    if a.get("wool"):
        kit.ell(Hd, (0, hy * 0.15, hzr * 0.72), (hx * 0.95, hy * 0.8, hzr * 0.6), a["wool"])
    if pose.get("mouth"):
        hinge = Vector((0, -hy * 0.55, -hzr * 0.30))
        Up = Hd @ T(hinge) @ r4('X', -10) @ T(-hinge)
        Lo = Hd @ T(hinge) @ r4('X', 26) @ T(-hinge)
        kit.ell(Up, (0, -(hy + sl * 0.45), -hzr * 0.22), (sx, sl * 0.62, sz_ * 0.85), sr)
        kit.ell(Lo, (0, -(hy + sl * 0.35), -hzr * 0.50), (sx * 0.85, sl * 0.55, sz_ * 0.5), sr)
        kit.ell(Hd, (0, -(hy + sl * 0.3), -hzr * 0.45), (sx * 0.75, sl * 0.5, sz_ * 0.55), "mouth")
        for s in (1, -1):
            kit.ell(Up, (s * sx * 0.55, -(hy + sl * 0.85), -hzr * 0.22 - sz_ * 0.72), (0.016, 0.016, 0.03), "white")
        NF, nz = Up, -hzr * 0.22
    else:
        kit.ell(Hd, (0, -(hy + sl * 0.45), -hzr * 0.28), (sx, sl * 0.62, sz_), sr)
        NF, nz = Hd, -hzr * 0.28
    if a.get("tusks"):          # boar: a flat snout disc and tusks curling up
        kit.ell(NF, (0, -(hy + sl * 1.04), nz), (sx * 0.92, 0.03, sz_ * 0.92), a["nose"])
        for s in (1, -1):
            kit.cone(NF, (s * sx * 0.75, -(hy + sl * 0.70), nz - sz_ * 0.40),
                     (s * sx * 1.45, -(hy + sl * 0.95), nz + sz_ * 0.95), 0.03, 0.005, a.get("horn", "bone"))
    elif a.get("nose"):
        kit.ell(NF, (0, -(hy + sl * 1.03), nz + sz_ * 0.45), (sx * 0.45, 0.025, sz_ * 0.35), a["nose"])
    # eyes on the sides of the skull, a little forward
    ey, ez = -hy * 0.35, hzr * 0.30
    ex = hx * math.sqrt(max(0.0, 1 - (ey / hy) ** 2 - (ez / hzr) ** 2)) * 0.96
    for s in (1, -1):
        kit.ell(Hd, (s * ex, ey, ez), (0.024, 0.026, 0.03), "eye")
    es, el, ew = a["ears"]
    er = a.get("ears_ramp", face)
    up_l = r3('X', -hp * 0.75)           # ears stand roughly upright whatever the head does
    for s in (1, -1):
        if es == "point":
            b = Vector((s * hx * 0.52, hy * 0.20, hzr * 0.70))
            v = Vector((s * hx * 0.18, el * 0.75, el * 0.45)) if pose.get("ears_back") else \
                Vector((s * hx * 0.18, hy * 0.10, el))
            kit.cone(Hd, b, b + up_l @ v, ew, 0.004, er, squash=0.45)
        elif es == "side":
            kit.seg(Hd, (s * hx * 0.80, hy * 0.05, hzr * 0.35), (s * (hx + el), hy * 0.15, hzr * 0.20), ew, er,
                    squash=0.55)
        elif es == "flop":
            kit.seg(Hd, (s * hx * 0.80, hy * 0.05, hzr * 0.65), (s * hx * 1.10, -hy * 0.05, hzr * 0.65 - el), ew, er,
                    squash=0.5)
        elif es == "round":
            kit.ell(Hd, (s * hx * 0.70, hy * 0.20, hzr * 0.88), (ew, ew * 0.6, ew), er)
    hr_ = a.get("horn", "horn")
    for s in (1, -1):        # horns grow from the top of the skull and curve the world's way up
        if a.get("horns") == "ox":
            p0 = Vector((s * hx * 0.55, hy * 0.25, hzr * 0.70))
            p1 = p0 + up_l @ Vector((s * 0.13, 0.0, 0.03))
            p2 = p1 + up_l @ Vector((s * 0.06, -0.03, 0.17))
            kit.cone(Hd, p0, p1, 0.048, 0.040, hr_)
            kit.cone(Hd, p1, p2, 0.040, 0.012, hr_)
        elif a.get("horns") == "goat":
            p0 = Vector((s * hx * 0.38, -hy * 0.05, hzr * 0.80))
            p1 = p0 + up_l @ Vector((s * 0.02, 0.06, 0.13))
            p2 = p1 + up_l @ Vector((s * 0.03, 0.13, -0.02))
            kit.cone(Hd, p0, p1, 0.034, 0.026, hr_)
            kit.cone(Hd, p1, p2, 0.026, 0.008, hr_)
    if a.get("beard"):
        kit.seg(Hd, (0, -(hy + sl * 0.55), -hzr * 0.28 - sz_ * 0.8), (0, -(hy + sl * 0.25), -hzr * 0.28 - sz_ - 0.13),
                0.034, face, ext=0.3)
    if a.get("mane") and not a.get("ridge"):
        n = Vector((0, -math.cos(math.radians(na)), math.sin(math.radians(na))))
        perp = Vector((0, math.sin(math.radians(na)), math.cos(math.radians(na))))
        for i in range(7):
            kit.ell(L, nb + n * nl * (0.05 + i * 0.15) + perp * nr * 0.85, (nr * 0.42, nr * 0.6, nr * 0.6), a["mane"])
        kit.ell(Hd, (0, hy * 0.10, hzr * 0.85), (hx * 0.5, hy * 0.35, hzr * 0.4), a["mane"])

    # ---- tail (tilted frame)
    ts, tl, tr = a["tail"]
    tuft = a.get("tuft", coat)
    Tf = B @ T((0, yH + a["rump"][1] * 0.92, rc.z + a["rump"][2] * 0.30)) @ r4('X', pose.get("tail", 0))
    if ts == "tuft":
        p1, p2 = Vector((0, 0.06, -0.10)), Vector((0, 0.10, -tl))
        kit.seg(Tf, (0, 0, 0), p1, tr, coat, ext=0.3)
        kit.seg(Tf, p1, p2, tr * 0.85, coat, ext=0.3)
        kit.ell(Tf, p2, (tr * 2.0, tr * 2.0, tr * 3.0), tuft)
    elif ts == "long":
        p1, p2 = Vector((0, 0.15, -0.06)), Vector((0, 0.24, -tl))
        kit.seg(Tf, (0, 0, 0), p1, tr, tuft, ext=0.3)
        kit.seg(Tf, p1, p2, tr * 1.25, tuft, ext=0.2)
    elif ts == "bushy":
        p1, p2 = Vector((0, 0.16, -0.16)), Vector((0, 0.24, -tl))
        kit.seg(Tf, (0, 0, 0), p1, tr * 0.9, coat, ext=0.3)
        kit.seg(Tf, p1, p2, tr * 1.1, coat, ext=0.25)
        kit.ell(Tf, p2 + Vector((0, 0.01, 0.02)), (tr * 0.8,) * 3, tuft)
    elif ts == "curl":
        p1, p2 = Vector((0, 0.05, tl * 0.6)), Vector((0, -0.08, tl * 0.85))
        kit.seg(Tf, (0, 0, 0), p1, tr, coat, ext=0.3)
        kit.seg(Tf, p1, p2, tr * 0.9, coat, ext=0.3)
    elif ts == "stub":
        kit.ell(Tf, (0, 0.02, 0.01), (tr, tr, tr * 1.2), body)
    elif ts == "flag":
        kit.seg(Tf, (0, 0, 0), (0, 0.04, tl), tr, coat, ext=0.3, squash=0.6)


# the hen's legs per pose: (swing deg, foot raised m) for the screen-right and screen-left leg
HEN_LEGS = {"idle": ((0, 0), (0, 0)), "walk0": ((24, 0), (-18, 0)), "walk1": ((0, 0), (12, 0.05)),
            "walk2": ((-18, 0), (24, 0)), "walk3": ((12, 0.05), (0, 0)), "act": ((6, 0), (-4, 0))}


def add_hen(kit, W, a, pname):
    F = W @ scale4(a["scale"], a["scale"], a["scale"])
    hip_h = 0.17
    feet = {}
    for s, (sw_, up) in zip((1, -1), HEN_LEGS[pname]):
        hip = Vector((s * 0.045, 0.01, hip_h))
        feet[s] = (hip, hip + (r3('X', -sw_) @ DOWN) * (hip_h - up))
    lift = 0.012 - min(f.z for h, f in feet.values())
    L = F @ T((0, 0, lift))
    act = pname == "act"
    pivot = Vector((0, 0.01, hip_h))
    P = T(pivot) @ r4('X', -ANIMAL_ACTS["peck"]["pitch"] if act else 0) @ T(-pivot)
    B = L @ P
    coat = a["coat"]
    for s, (hip, foot) in feet.items():
        kit.seg(L, hip, foot, 0.022, a["beak"], ext=0.2)
        kit.ell(L, foot + Vector((0, -0.03, 0)), (0.026, 0.05, 0.012), a["beak"])
    kit.ell(B, (0, 0.02, 0.25), (0.105, 0.155, 0.115), coat)
    kit.ell(B, (0, -0.075, 0.26), (0.095, 0.09, 0.10), coat)
    for s in (1, -1):
        kit.ell(B, (s * 0.092, 0.035, 0.265), (0.03, 0.11, 0.065), coat)
    kit.oell(B, (0, 0.15, 0.37), (0, 0.48, 0.88), (1, 0, 0), (0.075, 0.035, 0.11), a["tail_ramp"])
    nb = P @ Vector((0, -0.08, 0.30))
    if act:
        hc, hp = Vector((0, -0.22, 0.075 - lift)), 70
    else:
        bob = -0.015 if pname in ("walk0", "walk2") else 0.0
        hc, hp = Vector((0, -0.115 + bob, 0.40)), 0
    kit.seg(L, nb, hc, 0.05, coat, ext=0.3)
    Hd = L @ T(hc) @ r4('X', hp)
    kit.ell(Hd, (0, 0, 0), (0.055, 0.06, 0.06), coat)
    for i in range(3):
        kit.ell(Hd, (0, -0.03 + 0.028 * i, 0.058 + (0.01 if i == 1 else 0)), (0.016, 0.02, 0.026), a["comb"])
    kit.ell(Hd, (0, -0.045, -0.05), (0.016, 0.014, 0.024), a["comb"])
    kit.cone(Hd, (0, -0.05, -0.005), (0, -0.10, -0.012), 0.02, 0.003, a["beak"])
    for s in (1, -1):
        kit.ell(Hd, (s * 0.045, -0.025, 0.012), (0.012, 0.012, 0.014), "eye")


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
def age_variants(age):
    """The villager variants of a later age: Hearth (or GUARD / RAIDER) plus the age's changes."""
    spec = AGES[age]
    names = [v["name"] for v in VARIANTS] + [GUARD["name"], RAIDER["name"]]
    for n in spec["variants"]:
        assert n in names, f"AGES[{age!r}]: unknown variant {n!r}"
    out = []
    for v in VARIANTS + ([GUARD] if GUARD["name"] in spec["variants"] else []) + [RAIDER]:
        nv = dict(v)
        nv["tool"] = spec.get("tool", ("stone_axe", "stone"))
        nv.update(spec["variants"].get(v["name"], {}))
        out.append(nv)
    return out


def render_villager_cells(sc, cam, tmpdir, name, variants):
    """Render the given variants (all dirs and poses) in one pass -> padded palette-index cells."""
    fw, fh = VILLAGER_FRAME
    cw, ch = fw + 2 * PAD_PX, fh + 2 * PAD_PX
    cols, rows = len(VILLAGER_COLUMNS), len(variants) * len(VILLAGER_DIRS)
    sw, sh = cols * cw, rows * ch
    kit = Kit()
    t = time.time()
    for vi, v in enumerate(variants):
        d = villager_dims(v)
        for di, (dname, yaw) in enumerate(VILLAGER_DIRS.items()):
            r = vi * len(VILLAGER_DIRS) + di
            for c, pname in enumerate(VILLAGER_COLUMNS):
                # nominal ground point = (16, 44) of the frame; lined up exactly later
                p = sheet_point(c * cw + PAD_PX + fw / 2, r * ch + PAD_PX + fh - FOOT_PX, sw, sh)
                add_villager(kit, T(p) @ r4('Z', yaw), d, POSES[pname])
    print(f"[sprites] {name}: {len(kit.objects)} parts built in {time.time() - t:.1f}s")
    t = time.time()
    rgba4 = render_sheet(sc, cam, sw, sh, tmpdir, name)
    print(f"[sprites] {name}: rendered {sw * SUPERSAMPLE}x{sh * SUPERSAMPLE} in {time.time() - t:.1f}s")
    kit.clear()
    return split_cells(vote(quantise(rgba4)), rows, cols, ch, cw)


def build_villagers(sc, cam, tmpdir, warnings, age=None):
    variants = VARIANTS + [RAIDER] if age is None else age_variants(age)
    name = "villagers" if age is None else f"villagers-{age}"
    fw, fh = VILLAGER_FRAME
    cols, rows = len(VILLAGER_COLUMNS), len(variants) * len(VILLAGER_DIRS)
    # The raider rows are rendered in a pass of their own. A taller render shifts every frame's
    # sample points by a hair and flips a few edge pixels, so this keeps the villagers' (and the
    # guard's) rows exactly as they were before the raider was added.
    split = [v["name"] for v in variants].index(RAIDER["name"])
    cells = np.concatenate([render_villager_cells(sc, cam, tmpdir, name, variants[:split]),
                            render_villager_cells(sc, cam, tmpdir, name + "-raider", variants[split:])])
    for r in range(rows):
        for c in range(cols):
            cells[r, c] = add_outline(cells[r, c])
    # line up each variant so its idle feet end FOOT_PX above the bottom (same shift for all its frames)
    out = np.full((rows * fh, cols * fw), -1, dtype=np.int64)
    stats = []
    for vi, v in enumerate(variants):
        nd = len(VILLAGER_DIRS)
        low = max(lowest_row(cells[vi * nd + di, 0]) for di in range(nd))
        top = low - (fh - FOOT_PX - 1)
        for di, dname in enumerate(VILLAGER_DIRS):
            r = vi * nd + di
            for c, pname in enumerate(VILLAGER_COLUMNS):
                win = crop(cells[r, c], top, fh, fw, f"{name} {v['name']} {dname} {pname}", warnings)
                out[r * fh:(r + 1) * fh, c * fw:(c + 1) * fw] = win
        idle_s = out[vi * nd * fh:(vi * nd + 1) * fh, 0:fw]
        stats.append(f"{v['name']}: {lowest_row(idle_s) - highest_row(idle_s) + 1} px tall (idle S); "
                     f"body centre stands {top - PAD_PX} px above the foot line")
    for s in stats:
        print("[sprites]   " + s)
    write_png(os.path.join(OUT_DIR, name + ".png"), to_rgba(out))
    meta = {
        "frameW": fw, "frameH": fh, "ppm": PPM, "pitchDeg": PITCH_DEG, "footPx": FOOT_PX,
        "columns": VILLAGER_COLUMNS, "dirs": list(VILLAGER_DIRS), "variants": [v["name"] for v in variants],
        "rows": rows,
    }
    if age is not None:
        meta["age"] = age
    write_json(os.path.join(OUT_DIR, name + ".json"), meta)
    return out


def build_animals(sc, cam, tmpdir, warnings):
    fw, fh = ANIMAL_FRAME
    cw, ch = fw + 2 * PAD_PX, fh + 2 * PAD_PX
    nd = len(ANIMAL_DIRS)
    cols, rows = len(ANIMAL_COLUMNS), len(ANIMALS) * nd
    sw, sh = cols * cw, rows * ch
    kit = Kit()
    t = time.time()
    for ki, a in enumerate(ANIMALS):
        dims = a if a.get("bird") else quad_dims(a)
        for di, (dname, yaw) in enumerate(ANIMAL_DIRS.items()):
            r = ki * nd + di
            for c, pname in enumerate(ANIMAL_COLUMNS):
                # the ground point lands exactly on (frameW / 2, frameH - ANIMAL_FOOT_PX)
                p = sheet_point(c * cw + PAD_PX + fw / 2, r * ch + PAD_PX + fh - ANIMAL_FOOT_PX, sw, sh)
                (add_hen if a.get("bird") else add_quadruped)(kit, T(p) @ r4('Z', yaw), dims, pname)
    print(f"[sprites] animals: {len(kit.objects)} parts built in {time.time() - t:.1f}s")
    t = time.time()
    rgba4 = render_sheet(sc, cam, sw, sh, tmpdir, "animals")
    print(f"[sprites] animals: rendered {sw * SUPERSAMPLE}x{sh * SUPERSAMPLE} in {time.time() - t:.1f}s")
    kit.clear()
    cells = split_cells(vote(quantise(rgba4)), rows, cols, ch, cw)
    out = np.full((rows * fh, cols * fw), -1, dtype=np.int64)
    gl = fh - ANIMAL_FOOT_PX                       # ground line row (first row below the ground point)
    for ki, a in enumerate(ANIMALS):
        up = down = half = 0
        for di, dname in enumerate(ANIMAL_DIRS):
            r = ki * nd + di
            for c, pname in enumerate(ANIMAL_COLUMNS):
                win = crop(add_outline(cells[r, c]), PAD_PX, fh, fw, f"animals {a['name']} {dname} {pname}", warnings)
                out[r * fh:(r + 1) * fh, c * fw:(c + 1) * fw] = win
                ys, xs = np.nonzero(win >= 0)
                if len(ys):
                    up, down = max(up, gl - ys.min()), max(down, ys.max() - gl + 1)
                    half = max(half, fw / 2 - xs.min(), xs.max() + 1 - fw / 2)
        print(f"[sprites]   {a['name']}: reaches {up} px above the ground point, {down} px below, "
              f"{half:.0f} px either side")
    write_png(os.path.join(OUT_DIR, "animals.png"), to_rgba(out))
    write_json(os.path.join(OUT_DIR, "animals.json"), {
        "frameW": fw, "frameH": fh, "ppm": PPM, "pitchDeg": PITCH_DEG, "footPx": ANIMAL_FOOT_PX,
        "columns": ANIMAL_COLUMNS, "dirs": list(ANIMAL_DIRS), "kinds": [a["name"] for a in ANIMALS],
        "acts": {a["name"]: a["act"] for a in ANIMALS}, "rows": rows,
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
    only = set(argv[argv.index("--only") + 1].split(",")) if "--only" in argv else None
    known = {"villagers", "ages", "animals", "trees"} | set(AGES)
    if only and not only <= known:
        sys.exit(f"[sprites] --only takes some of: {', '.join(sorted(known))}")
    t0 = time.time()
    os.makedirs(OUT_DIR, exist_ok=True)
    sc, cam = setup_render()
    warnings, used = [], set()
    with tempfile.TemporaryDirectory(prefix="sprites_") as tmpdir:
        if only is None or "villagers" in only:
            used |= set(np.unique(build_villagers(sc, cam, tmpdir, warnings)).tolist())
        if only is None or "trees" in only:
            used |= set(np.unique(build_trees(sc, cam, tmpdir, warnings)).tolist())
        for age in AGES:
            if only is None or "ages" in only or age in only:
                used |= set(np.unique(build_villagers(sc, cam, tmpdir, warnings, age)).tolist())
        if only is None or "animals" in only:
            used |= set(np.unique(build_animals(sc, cam, tmpdir, warnings)).tolist())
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
