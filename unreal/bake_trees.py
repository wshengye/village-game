"""
bake_trees.py - photograph River Bend's trees in Unreal, from the game's own camera angle.

Runs INSIDE the Unreal editor, like bake.py (drop a runner into TowerTest/Saved/inbox):
    import runpy; runpy.run_path("/Users/wongshengye/village-game/unreal/bake_trees.py", run_name="__main__")
It takes every tree trees.py built (unreal/build/trees/*.glb) and writes, for each,
unreal/build/tree_shots/<tree>.png (lit) and <tree>_mask.png (all light off: a black tree on white, for
cutting it out), then tree_shots/done.json. finish_trees.py makes the sprite sheet.

The camera looks down at PITCH_DEG from far away with a long lens (nearly flat-on, like the old orthographic
render), framing exactly one sprite frame (96 x 128 game pixels = 4 x 5.3 m), with the tree's foot at the
frame's anchor. The sun comes from LIGHT_CAM (upper left, in front), the same direction the old sprites were
shaded from, so the new trees sit with the villagers and animals.
"""

import importlib.util
import json
import math
import os
import shutil
import sys
import time

import unreal

REPO = "/Users/wongshengye/village-game"
sys.path.insert(0, os.path.join(REPO, "unreal"))
from sprite_spec import LIGHT_CAM, PITCH_DEG, PPM, TREE_BASE_PX, TREE_FRAME   # noqa: E402

_spec = importlib.util.spec_from_file_location("rb_bake", os.path.join(REPO, "unreal", "bake.py"))
bake = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(bake)

GEO = os.path.join(REPO, "unreal", "build", "trees")
SHOTS = os.path.join(REPO, "unreal", "build", "tree_shots")
LEVEL = "/Game/RiverBend/TreeBake"
DEST = "/Game/RiverBend/Trees"

# ── The look (tweak these) ──────────────────────────────────────────────────────────────────────────
SUN_LUX = 2.2           # the sun against the sky (the white dome gives about 0.45)
SUN_SOFTNESS = 4        # the sun's size in degrees: bigger = softer shadows inside the crown
SKY = 0.45              # brightness of the white dome
DISTANCE_M = 80         # camera distance; far + a long lens = nearly flat-on
SUPER = 8               # photo pixels per game pixel
SETTLE_S = 4


def sun_angles():
    """LIGHT_CAM (camera space: right, up, towards the viewer) as an Unreal sun pitch and yaw. The camera
    looks along -Y (yaw -90), pitched down PITCH_DEG, so right = +X, up = (0, -sin p, cos p),
    towards the viewer = (0, cos p, sin p)."""
    p = math.radians(PITCH_DEG)
    r, u, c = LIGHT_CAM
    L = (r, -u * math.sin(p) + c * math.cos(p), u * math.cos(p) + c * math.sin(p))
    n = math.sqrt(sum(v * v for v in L))
    d = [-v / n for v in L]                       # the way the light travels
    return math.degrees(math.asin(d[2])), math.degrees(math.atan2(d[1], d[0]))


def camera():
    w, h = TREE_FRAME
    p = math.radians(PITCH_DEG)
    fwd = (0.0, -math.cos(p), -math.sin(p))
    up = (0.0, -math.sin(p), math.cos(p))
    lift = (h / 2 - TREE_BASE_PX) / PPM * 100     # frame centre above the foot, in cm along screen-up
    D = DISTANCE_M * 100
    loc = unreal.Vector(0.0, up[1] * lift - fwd[1] * D, up[2] * lift - fwd[2] * D)
    cam = bake.spawn(unreal.CineCameraActor, loc, unreal.Rotator(roll=0, pitch=-float(PITCH_DEG), yaw=-90.0), "SpriteCamera")
    cc = cam.get_cine_camera_component()
    fb = cc.filmback
    fb.set_editor_property("sensor_width", 36.0)
    fb.set_editor_property("sensor_height", 36.0 * h / w)
    cc.set_editor_property("filmback", fb)
    cc.set_editor_property("current_focal_length", 18.0 / ((w / PPM / 2) / DISTANCE_M))
    fs = cc.focus_settings
    bake.try_set(fs, "focus_method", unreal.CameraFocusMethod.DISABLE)
    cc.set_editor_property("focus_settings", fs)
    bake.try_set(cc, "constrain_aspect_ratio", True)
    return cam


def set_gi(ppv, on):
    s = ppv.settings
    if bake.try_set(s, "override_dynamic_global_illumination_method", True):
        bake.try_set(s, "dynamic_global_illumination_method",
                     unreal.DynamicGlobalIlluminationMethod.LUMEN if on else unreal.DynamicGlobalIlluminationMethod.NONE)
    ppv.set_editor_property("settings", s)


def run():
    t0 = time.time()
    bake.LOG = os.path.join(REPO, "unreal", "build", "bake_trees.log")
    bake.SKY = SKY
    log = bake.log
    names = json.load(open(os.path.join(GEO, "trees.json")))["trees"]
    if globals().get("ONLY"):
        names = [n for n in names if any(n.startswith(o) for o in ONLY)]
    log(f"---- trees: {len(names)}")
    bake.open_level(LEVEL)
    perf = unreal.get_default_object(unreal.load_class(None, "/Script/UnrealEd.EditorPerformanceSettings"))
    bake.try_set(perf, "bThrottleCPUWhenNotForeground", False)
    groups = {}
    for n in names:
        mesh = bake.import_tile(n, GEO, DEST)
        a = bake.spawn(unreal.StaticMeshActor, unreal.Vector(0, 0, 0), None, n)
        a.static_mesh_component.set_static_mesh(mesh)
        groups[n] = [a]
        bake.show(groups[n], False)
    log(f"imported {len(names)} in {time.time() - t0:.0f}s")
    pitch, yaw = sun_angles()
    sun = bake.sun_light(pitch, yaw, SUN_LUX, SUN_SOFTNESS)
    sky = bake.sky_dome(lower_black=True)
    ppv = bake.plain_look()
    cam = camera()
    bake.levels.save_current_level()
    bake.levels.pilot_level_actor(cam)
    try:
        bake.levels.editor_set_game_view(True)
    except Exception as e:
        log("game view:", e)
    os.makedirs(SHOTS, exist_ok=True)
    done = os.path.join(SHOTS, "done.json")
    if os.path.exists(done):
        os.remove(done)
    w, h = TREE_FRAME
    jobs = [(n, "") for n in names] + [(n, "_mask") for n in names]
    world = bake.editor.get_editor_world()
    st = {"i": 0, "step": "show", "t": 0.0, "since": 0.0, "lit": True}

    def lights(on):
        sun.light_component.set_editor_property("intensity", SUN_LUX if on else 0.0)
        sky.light_component.set_editor_property("intensity", 1.0 if on else 0.0)
        set_gi(ppv, on)
        st["lit"] = on

    def tick(dt):
        st["t"] += dt
        try:
            bake.levels.editor_invalidate_viewports()
        except Exception:
            pass
        if st["i"] >= len(jobs):
            return
        name, tag = jobs[st["i"]]
        if st["step"] == "show":
            if (tag == "") != st["lit"]:
                lights(tag == "")
            for n, gr in groups.items():
                bake.show(gr, n == name)
            st.update(step="settle", t=0.0)
        elif st["step"] == "settle" and st["t"] > SETTLE_S:
            st["since"] = time.time()
            unreal.SystemLibrary.execute_console_command(world, f"HighResShot {w * SUPER}x{h * SUPER}")
            st.update(step="saving", t=0.0)
        elif st["step"] == "saving" and st["t"] > 2.0:
            p = bake.newest_png(st["since"] - 1)
            if p:
                shutil.copyfile(p, os.path.join(SHOTS, f"{name}{tag}.png"))
                st.update(i=st["i"] + 1, step="show", t=0.0)
            elif st["t"] > 20:
                log(f"no photo for {name}{tag}; trying again")
                st.update(step="settle", t=0.0)
        if st["i"] >= len(jobs):
            lights(True)
            with open(done, "w") as f:
                json.dump({"trees": names, "super": SUPER, "seconds": round(time.time() - t0)}, f)
            log(f"---- trees done in {time.time() - t0:.0f}s")
            unreal.unregister_slate_post_tick_callback(st["h"])

    log(f"sun pitch {pitch:.1f} yaw {yaw:.1f}; waiting for shaders")
    unreal.AutomationLibrary.finish_loading_before_screenshot()
    st["h"] = unreal.register_slate_post_tick_callback(tick)


if __name__ == "__main__":
    run()
