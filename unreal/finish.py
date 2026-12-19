"""
finish.py - step 3 of 3: turn Unreal's photos of the texture tiles into the game's pixel textures.

Run from the repo root (Blender is only used to read and write PNGs; nothing is rendered):
    "$BLENDER" -b --factory-startup -P unreal/finish.py -- [--only thatch,rubble]

For each photo in unreal/build/shots/ (made by bake.py):
  1. brightness: the grey card (calib.png) was 50% grey, so every photo is scaled until the card
     comes out at 50% again; a stone the palette calls "pebble" in full light stays "pebble";
  2. which way up: the card's red mark sits at the top left; if the photos came out turned or
     mirrored, every one is put the right way round;
  3. size: each 16 x 16 block of photo pixels is averaged (in linear light) into one game pixel,
     so a 2 m tile becomes 48 x 48 pixels, 24 to the metre like the sprites;
  4. colours: every pixel snaps to the nearest colour (in OKLab, by eye) from that texture's own
     short list of palette colours below. Adding a darker or lighter shade to a list lets more of
     Unreal's light and shade through; taking one away flattens it.
Writes public/textures/<tile>.png and public/textures/textures.json (the list the game loads), and
side-by-side previews (photo, plain shrink, final; 8x) in unreal/build/preview/.
"""

import json
import os
import re
import sys

import bpy
import numpy as np

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.path.join(REPO, "unreal", "build", "shots")
PREVIEW = os.path.join(REPO, "unreal", "build", "preview")
OUT = os.path.join(REPO, "public", "textures")
GAME_PX = 48            # pixels per tile in the game
GREY = 0.5              # the card's linear grey

# Each texture's palette: the colours its pixels may take (names from C in src/pixeltex.ts).
COLOURS = {
    "thatch": ["dusk", "bark", "wood", "oak", "tan", "straw", "wool"],
    "rubble": ["ink", "plum", "slate", "stone", "pebble", "frost", "fleece"],
    "wattle": ["ink", "dusk", "bark", "wood", "oak", "tan", "straw", "wool"],
    "daub": ["dusk", "bark", "wood", "oak", "tan", "straw", "fleece", "wool", "white"],
    "planks": ["ink", "dusk", "bark", "wood", "oak", "tan"],
    "shingles": ["dusk", "bark", "wood", "oak", "tan", "straw"],
    "slate": ["ink", "plum", "slate", "stone", "pebble", "woad"],
    "clayTiles": ["ink", "dusk", "berry", "rust", "brick", "clay", "amber"],
    "brick": ["dusk", "berry", "rust", "brick", "clay", "amber", "sereDark", "fleece", "wool"],
    "ashlar": ["plum", "slate", "stone", "pebble", "frost", "moss"],
    "ashlarWarm": ["bark", "wood", "oak", "tan", "straw", "wool"],
    "cobbles": ["ink", "plum", "dusk", "bark", "slate", "stone", "pebble", "frost"],
    "halfTimber": ["ink", "plum", "dusk", "fleece", "wool", "white"],
    "plaster": ["fleece", "wool", "white", "frost"],
    "bark": ["ink", "dusk", "bark", "wood", "oak"],
    "stone": ["plum", "slate", "stone", "pebble", "frost", "moss"],
    "earth": ["dusk", "bark", "wood", "oak", "tan", "stone", "pebble"],
    "turf": ["pine", "moss", "leaf", "grass", "spring", "lime", "white", "sun"],
    "gravel": ["dusk", "bark", "slate", "stone", "pebble", "frost"],
    "clayWall": ["bark", "wood", "oak", "tan", "amber", "straw"],
    "cutStone": ["plum", "slate", "stone", "pebble", "frost"],
}


def palette():
    src = open(os.path.join(REPO, "src", "pixeltex.ts")).read()
    block = src[src.index("export const C = {"):]
    block = block[:block.index("};")]
    return {k: v for k, v in re.findall(r"(\w+): '(#[0-9a-fA-F]{6})'", block)}


PAL = palette()


def to_lin(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def to_srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


def oklab(rgb_lin):
    M1 = np.array([[0.4122214708, 0.5363325363, 0.0514459929], [0.2119034982, 0.6806995451, 0.1073969566], [0.0883024619, 0.2817188376, 0.6299787005]])
    M2 = np.array([[0.2104542553, 0.7936177850, -0.0040720468], [1.9779984951, -2.4285922050, 0.4505937099], [0.0259040371, 0.7827717662, -0.8086757660]])
    lms = np.cbrt(np.maximum(rgb_lin @ M1.T, 0))
    return lms @ M2.T


def hexrgb(h):
    return np.array([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)])


def frame_tiles():
    done = os.path.join(SHOTS, "done.json")
    return json.load(open(done)).get("frame_tiles", 1) if os.path.exists(done) else 1


def load(path):
    """A photo as linear-ready floats, top row first, cut down to the middle tile."""
    img = bpy.data.images.load(path, check_existing=False)
    img.colorspace_settings.name = "Non-Color"
    w, h = img.size
    px = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)[::-1, :, :3]   # top row first
    bpy.data.images.remove(img)
    n = frame_tiles()
    if n > 1:
        px = px[h // n: 2 * h // n, w // n: 2 * w // n]
    return px


def save(path, rgb, scale=1):
    if scale > 1:
        rgb = np.repeat(np.repeat(rgb, scale, 0), scale, 1)
    h, w = rgb.shape[:2]
    img = bpy.data.images.new(os.path.basename(path), w, h, alpha=True)
    img.colorspace_settings.name = "Non-Color"
    rgba = np.concatenate([rgb, np.ones((h, w, 1))], 2)[::-1].astype(np.float32)
    img.pixels[:] = rgba.ravel()
    img.filepath_raw = path
    img.file_format = "PNG"
    img.save()
    bpy.data.images.remove(img)


# How much of each game pixel comes from its darkest quarter rather than the plain average (0 = average).
# Thin dark lines (the joints round a stone, the shadow under a course of thatch) are far narrower than a
# game pixel and would average away; leaning towards the dark keeps them, the way a pixel artist would.
CRACKS = {"rubble": 0.6, "cobbles": 0.3, "thatch": 0.35, "wattle": 0.4, "shingles": 0.45, "slate": 0.45,
          "clayTiles": 0.35, "brick": 0.0, "ashlar": 0.35, "ashlarWarm": 0.35, "gravel": 0.4, "stone": 0.3,
          "bark": 0.35, "planks": 0.35, "earth": 0.3, "turf": 0.0, "cutStone": 0.3}


def shrink(lin, cracks=0.0):
    """Average each block of photo pixels into one game pixel (in linear light), leaning towards the
    block's darkest quarter by `cracks`."""
    h, w, _ = lin.shape
    b = h // GAME_PX
    lin = lin[: b * GAME_PX, : b * GAME_PX]
    blocks = lin.reshape(GAME_PX, b, GAME_PX, b, 3).transpose(0, 2, 1, 3, 4).reshape(GAME_PX, GAME_PX, b * b, 3)
    mean = blocks.mean(axis=2)
    if not cracks:
        return mean
    lum = blocks @ np.array([0.2126, 0.7152, 0.0722])
    order = np.argsort(lum, axis=2)[..., : max(1, b * b // 4)]
    dark = np.take_along_axis(blocks, order[..., None], axis=2).mean(axis=2)
    return mean * (1 - cracks) + dark * cracks


# How much to stretch each texture's light and shade around its middle before snapping (1 = as photographed).
# The shrink averages away fine shadow; a little stretch brings back the crisp tops and dark cracks.
CONTRAST = {"thatch": 1.7, "rubble": 1.1, "wattle": 1.4, "planks": 1.3, "shingles": 1.4, "slate": 1.3,
            "clayTiles": 1.3, "brick": 1.2, "ashlar": 1.25, "ashlarWarm": 1.25, "cobbles": 1.15, "bark": 1.8,
            "stone": 1.2, "earth": 1.4, "turf": 1.25, "gravel": 1.5, "clayWall": 1.3, "cutStone": 1.2}


def stretch(srgb, k):
    """Stretch lightness (OKLab L) away from the texture's average by k, keeping each pixel's hue."""
    if k == 1:
        return srgb
    lin = to_lin(srgb.reshape(-1, 3))
    L = oklab(lin)[:, 0]
    mean = L.mean()
    target = mean + (L - mean) * k
    scale = np.clip(target / np.maximum(L, 1e-4), 0.2, 3.0) ** 3     # OKLab L ~ cube root of light
    return to_srgb(np.clip(lin * scale[:, None], 0, 1)).reshape(srgb.shape)


def snap(srgb, names):
    cols = np.array([hexrgb(PAL[n]) for n in names])
    lab_cols = oklab(to_lin(cols))
    lab = oklab(to_lin(srgb.reshape(-1, 3)))
    d = ((lab[:, None, :] - lab_cols[None, :, :]) ** 2).sum(-1)
    return cols[d.argmin(1)].reshape(srgb.shape)


def calibrate():
    """Brightness and orientation from the grey card."""
    px = to_lin(load(os.path.join(SHOTS, "calib.png")))
    h, w, _ = px.shape
    red = (px[..., 0] > px[..., 1] * 2.5) & (px[..., 0] > 0.05)
    grey = px[h // 3: 2 * h // 3, w // 3: 2 * w // 3].mean(axis=(0, 1))
    k = GREY / float(grey.mean())
    ys, xs = np.nonzero(red)
    if not len(xs):
        print("  no red mark found on the card: leaving the photos as they are")
        return k, (False, False)
    cy, cx = ys.mean() / h, xs.mean() / w
    print(f"  card: grey {grey.round(4).tolist()} -> x{k:.3f}; red mark at ({cx:.2f}, {cy:.2f}) of the frame")
    # where it should be: top left (x ~0.1, y ~0.1)
    return k, (cx > 0.5, cy > 0.5)


def main():
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    only = args[args.index("--only") + 1].split(",") if "--only" in args else None
    os.makedirs(OUT, exist_ok=True)
    os.makedirs(PREVIEW, exist_ok=True)
    k, (fx, fy) = calibrate()
    if fx or fy:
        print(f"  turning photos: mirror left-right {fx}, upside down {fy}")
    made = []
    for name, colours in COLOURS.items():
        if only and name not in only:
            continue
        path = os.path.join(SHOTS, f"{name}.png")
        if not os.path.exists(path):
            print(f"  {name}: no photo yet")
            continue
        raw = load(path)
        if fx:
            raw = raw[:, ::-1]
        if fy:
            raw = raw[::-1]
        lin = to_lin(raw) * k
        small = stretch(to_srgb(shrink(lin, CRACKS.get(name, 0.0))), CONTRAST.get(name, 1.0))
        final = snap(small, colours)
        save(os.path.join(OUT, f"{name}.png"), final)
        b = raw.shape[0] // GAME_PX
        photo = to_srgb(lin[::b // 8, ::b // 8][: GAME_PX * 8, : GAME_PX * 8]) if b >= 8 else to_srgb(lin)
        save(os.path.join(PREVIEW, f"{name}.png"), np.concatenate([photo, np.repeat(np.repeat(small, 8, 0), 8, 1), np.repeat(np.repeat(final, 8, 0), 8, 1)], 1))
        used = sorted({tuple(c) for c in final.reshape(-1, 3).round(4).tolist()})
        print(f"  {name}: {len(used)} colours -> public/textures/{name}.png")
        made.append(name)
    listed = sorted(set(made) | set(json.load(open(os.path.join(OUT, "textures.json")))["textures"]) if os.path.exists(os.path.join(OUT, "textures.json")) else set(made))
    with open(os.path.join(OUT, "textures.json"), "w") as f:
        json.dump({"note": "Made by unreal/finish.py from Unreal photos; the game uses these in place of its painted textures.", "size": GAME_PX, "textures": listed}, f, indent=1)


main()
