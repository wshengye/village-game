"""
bake.py - step 2 of 3: light River Bend's texture tiles in Unreal and photograph each from straight above.

Runs INSIDE the Unreal editor (UE 5.8, the TowerTest project on the Unreal drive). Drop a one-line
runner into the project's script inbox (Saved/inbox, watched by Content/Python/init_unreal.py):
    import runpy; runpy.run_path("/Users/wongshengye/village-game/unreal/bake.py", run_name="__main__")
or run it from the editor's Python console. To bake only some tiles, pass
init_globals={"ONLY": ["thatch", "brick"]} to run_path (the grey card is always included). It works through every tile listed in
unreal/build/geo/tiles.json (made by tiles.py) and writes unreal/build/shots/<tile>.png, then
unreal/build/shots/done.json when it has finished. finish.py takes it from there.

The studio (level /Game/RiverBend/Bake):
  - each tile is laid out 3 x 3 so its edges join up, and only the middle one is photographed;
  - a soft sun from the top of the texture (so tops of stones and straws catch the light and each
    course shades the one below, as the old painted textures did), at SUN_ELEVATION;
  - an even white sky all round (an unlit dome the sky light captures), for soft shade in the cracks;
  - Lumen for the light bouncing between pieces;
  - a fixed exposure and no film look (no tone curve, bloom, vignette or grain), so a 50% grey card
    stays a plain grey and finish.py can keep the game's colours true.
"""

import json
import math
import os
import shutil
import time

import unreal

REPO = "/Users/wongshengye/village-game"
GEO = os.path.join(REPO, "unreal", "build", "geo")
SHOTS = os.path.join(REPO, "unreal", "build", "shots")
LOG = os.path.join(REPO, "unreal", "build", "bake.log")
LEVEL = "/Game/RiverBend/Bake"
TILES = "/Game/RiverBend/Tiles"
FOLDER = "Bake"

# ── The look (tweak these) ──────────────────────────────────────────────────────────────────────────
SUN_ELEVATION = 42      # degrees above the surface; lower = longer shadows, more relief
SUN_SIDEWAYS = -20      # degrees the sun swings from straight "up" the texture (negative = from the upper left)
SUN_SOFTNESS = 8        # the sun's size in degrees: bigger = softer shadow edges
SUN_LUX = 1.5           # sun against sky: the sky gives about 0.5 on its own (see the dome)
SKY = 0.5               # brightness of the white dome all round
FRAME_TILES = 3         # the photo takes in the whole 3 x 3 and finish.py keeps the middle third, well away
                        # from the frame's edges, where Lumen's light is guesswork
SHOT_PX = 768 * FRAME_TILES   # 16 photo pixels for every game pixel in the middle tile
FOV = 15                # a long lens from far away, so the photo is nearly flat-on (seams stay true)
SETTLE_S = 6            # seconds for the lighting to settle before each photo

subsys = unreal.get_editor_subsystem
actors = subsys(unreal.EditorActorSubsystem)
levels = subsys(unreal.LevelEditorSubsystem)
editor = subsys(unreal.UnrealEditorSubsystem)
assets = unreal.EditorAssetLibrary
mel = unreal.MaterialEditingLibrary
tools = unreal.AssetToolsHelpers.get_asset_tools()


def log(*parts):
    msg = " ".join(str(p) for p in parts)
    unreal.log("[BAKE] " + msg)
    os.makedirs(os.path.dirname(LOG), exist_ok=True)
    with open(LOG, "a") as f:
        f.write(time.strftime("%H:%M:%S ") + msg + "\n")


def try_set(obj, prop, value):
    try:
        obj.set_editor_property(prop, value)
        return True
    except Exception as e:
        log(f"  (skipped {type(obj).__name__}.{prop}: {e})")
        return False


def spawn(cls, loc, rot=None, label=None):
    a = actors.spawn_actor_from_class(cls, loc, rot or unreal.Rotator(roll=0, pitch=0, yaw=0))
    if label:
        a.set_actor_label(label)
    a.set_folder_path(FOLDER)
    return a


# ── The level and the tiles ─────────────────────────────────────────────────────────────────────────

def open_level(level=None):
    level = level or LEVEL
    if assets.does_asset_exist(level):
        levels.load_level(level)
    else:
        levels.new_level(level)
    for a in actors.get_all_level_actors():
        try:
            if str(a.get_folder_path()).startswith(FOLDER):
                actors.destroy_actor(a)
        except Exception:
            pass


def import_tile(name, geo=None, dest=None):
    geo, dest = geo or GEO, dest or TILES
    task = unreal.AssetImportTask()
    task.set_editor_property("filename", os.path.join(geo, f"{name}.glb"))
    task.set_editor_property("destination_path", f"{dest}/{name}")
    task.set_editor_property("automated", True)
    task.set_editor_property("replace_existing", True)
    task.set_editor_property("save", True)
    tools.import_asset_tasks([task])
    for p in assets.list_assets(f"{dest}/{name}", recursive=True):
        a = unreal.load_asset(p)
        if isinstance(a, unreal.StaticMesh):
            return a
    raise RuntimeError(f"no static mesh imported for {name}")


def lay_out(name, mesh):
    """The tile 3 x 3 (glTF x -> Unreal X, z -> Y, metres -> cm); the middle one spans X, Y in 0..200."""
    out = []
    for i in (-1, 0, 1):
        for j in (-1, 0, 1):
            a = spawn(unreal.StaticMeshActor, unreal.Vector(i * 200.0, j * 200.0, 0.0), None, f"{name}_{i}_{j}")
            a.static_mesh_component.set_static_mesh(mesh)
            a.set_actor_hidden_in_game(True)
            a.set_is_temporarily_hidden_in_editor(True)
            out.append(a)
    return out


def show(group, on):
    for a in group:
        a.set_actor_hidden_in_game(not on)
        a.set_is_temporarily_hidden_in_editor(not on)


# ── Light, sky, exposure, camera ────────────────────────────────────────────────────────────────────

def dome_material():
    path = "/Game/RiverBend/M_SkyDome"
    if assets.does_asset_exist(path):
        assets.delete_asset(path)
    m = tools.create_asset("M_SkyDome", "/Game/RiverBend", unreal.Material, unreal.MaterialFactoryNew())
    m.set_editor_property("shading_model", unreal.MaterialShadingModel.MSM_UNLIT)
    m.set_editor_property("two_sided", True)
    c = mel.create_material_expression(m, unreal.MaterialExpressionConstant3Vector, -300, 0)
    c.set_editor_property("constant", unreal.LinearColor(SKY, SKY, SKY, 1))
    mel.connect_material_property(c, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    mel.recompile_material(m)
    assets.save_asset(path)
    return m


def sun_light(pitch, yaw, lux, softness):
    """A movable directional light pointing along (pitch, yaw)."""
    sun = spawn(unreal.DirectionalLight, unreal.Vector(0, 0, 600), unreal.Rotator(roll=0, pitch=float(pitch), yaw=float(yaw)), "Sun")
    sun.root_component.set_mobility(unreal.ComponentMobility.MOVABLE)
    lc = sun.light_component
    lc.set_editor_property("intensity", float(lux))
    try_set(lc, "light_source_angle", float(softness))
    try_set(lc, "use_temperature", False)
    try_set(lc, "light_color", unreal.Color(255, 255, 255, 255))
    return sun


def sky_dome(lower_black=False):
    """An even white sky all round: an unlit dome 2 km away that the sky light captures."""
    dome = spawn(unreal.StaticMeshActor, unreal.Vector(0, 0, 0), None, "SkyDome")
    dome.static_mesh_component.set_static_mesh(unreal.load_asset("/Engine/BasicShapes/Sphere"))
    dome.set_actor_scale3d(unreal.Vector(4000, 4000, 4000))      # past the sky light's threshold
    dome.static_mesh_component.set_material(0, dome_material())
    dome.static_mesh_component.set_editor_property("cast_shadow", False)
    sky = spawn(unreal.SkyLight, unreal.Vector(0, 0, 300), None, "SkyLight")
    sky.root_component.set_mobility(unreal.ComponentMobility.MOVABLE)
    sl = sky.light_component
    try_set(sl, "source_type", unreal.SkyLightSourceType.SLS_CAPTURED_SCENE)
    try_set(sl, "real_time_capture", False)
    try_set(sl, "lower_hemisphere_is_black", lower_black)
    sl.set_editor_property("intensity", 1.0)
    try:
        sl.recapture_sky()
    except Exception as e:
        log("recapture:", e)
    return sky


def plain_look():
    """Fixed exposure, no film look, Lumen at its finest."""
    ppv = spawn(unreal.PostProcessVolume, unreal.Vector(0, 0, 100), None, "PlainLook")
    ppv.set_editor_property("unbound", True)
    s = ppv.settings
    for k, v in (("auto_exposure_method", unreal.AutoExposureMethod.AEM_MANUAL),
                 ("auto_exposure_apply_physical_camera_exposure", False),
                 ("auto_exposure_bias", 0.0),
                 ("tone_curve_amount", 0.0), ("expand_gamut", 0.0), ("blue_correction", 0.0),
                 ("bloom_intensity", 0.0), ("vignette_intensity", 0.0), ("film_grain_intensity", 0.0),
                 ("scene_fringe_intensity", 0.0), ("lens_flare_intensity", 0.0),
                 ("motion_blur_amount", 0.0), ("local_exposure_highlight_contrast_scale", 1.0),
                 ("local_exposure_shadow_contrast_scale", 1.0), ("depth_of_field_focal_distance", 0.0),
                 ("lumen_final_gather_quality", 2.0), ("lumen_scene_detail", 2.0)):
        if try_set(s, "override_" + k, True):
            try_set(s, k, v)
    ppv.set_editor_property("settings", s)
    return ppv


def studio():
    # the sun shines from the top of the texture (+X) down onto it
    sun_light(-SUN_ELEVATION, 180.0 + SUN_SIDEWAYS, SUN_LUX, SUN_SOFTNESS)
    sky_dome()
    plain_look()
    half = math.radians(FOV / 2)
    height = 100.0 * FRAME_TILES / math.tan(half) + 2.0
    cam = spawn(unreal.CineCameraActor, unreal.Vector(100, 100, height), unreal.Rotator(roll=0, pitch=-90.0, yaw=0.0), "TopCamera")
    cc = cam.get_cine_camera_component()
    fb = cc.filmback
    fb.set_editor_property("sensor_width", 36.0)
    fb.set_editor_property("sensor_height", 36.0)
    cc.set_editor_property("filmback", fb)
    cc.set_editor_property("current_focal_length", 18.0 / math.tan(half))
    fs = cc.focus_settings
    try_set(fs, "focus_method", unreal.CameraFocusMethod.DISABLE)
    cc.set_editor_property("focus_settings", fs)
    try_set(cc, "constrain_aspect_ratio", True)
    return cam


# ── Photographing, one tile after another (between editor frames) ───────────────────────────────────

def screenshots_dir():
    return os.path.join(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_saved_dir()), "Screenshots")


def newest_png(after):
    best, t = None, after
    for root, _, files in os.walk(screenshots_dir()):
        for f in files:
            if f.lower().endswith(".png"):
                p = os.path.join(root, f)
                m = os.path.getmtime(p)
                if m > t:
                    best, t = p, m
    return best


def run():
    t0 = time.time()
    open(LOG, "w").close() if os.path.exists(LOG) else None
    names = json.load(open(os.path.join(GEO, "tiles.json")))["tiles"]
    if globals().get("ONLY"):            # the runner may ask for just some: init_globals={"ONLY": [...]}
        names = [n for n in names if n in ONLY or n == "calib"]
    names = sorted(names, key=lambda n: n != "calib")       # the grey card first
    log(f"---- bake: {', '.join(names)}")
    open_level()
    perf = unreal.get_default_object(unreal.load_class(None, "/Script/UnrealEd.EditorPerformanceSettings"))
    try_set(perf, "bThrottleCPUWhenNotForeground", False)
    groups = {}
    for n in names:
        groups[n] = lay_out(n, import_tile(n))
        log(f"imported {n}")
    cam = studio()
    levels.save_current_level()
    levels.pilot_level_actor(cam)
    try:
        levels.editor_set_game_view(True)
    except Exception as e:
        log("game view:", e)
    os.makedirs(SHOTS, exist_ok=True)
    if os.path.exists(os.path.join(SHOTS, "done.json")):
        os.remove(os.path.join(SHOTS, "done.json"))
    world = editor.get_editor_world()
    st = {"i": 0, "step": "show", "t": 0.0, "since": 0.0}

    def tick(dt):
        st["t"] += dt
        try:
            levels.editor_invalidate_viewports()
        except Exception:
            pass
        if st["i"] >= len(names):
            return
        name = names[st["i"]]
        if st["step"] == "show":
            for n, g in groups.items():
                show(g, n == name)
            st.update(step="settle", t=0.0)
        elif st["step"] == "settle" and st["t"] > SETTLE_S:
            st["since"] = time.time()
            unreal.SystemLibrary.execute_console_command(world, f"HighResShot {SHOT_PX}x{SHOT_PX}")
            st.update(step="saving", t=0.0)
        elif st["step"] == "saving" and st["t"] > 2.0:
            p = newest_png(st["since"] - 1)
            if p:
                shutil.copyfile(p, os.path.join(SHOTS, f"{name}.png"))
                log(f"shot {name} <- {os.path.basename(p)}")
                st.update(i=st["i"] + 1, step="show", t=0.0)
            elif st["t"] > 20:
                log(f"no photo for {name}; trying again")
                st.update(step="settle", t=0.0)
        if st["i"] >= len(names):
            with open(os.path.join(SHOTS, "done.json"), "w") as f:
                json.dump({"tiles": names, "frame_tiles": FRAME_TILES, "seconds": round(time.time() - t0)}, f)
            log(f"---- bake done in {time.time() - t0:.0f}s")
            unreal.unregister_slate_post_tick_callback(st["h"])

    log("waiting for shaders")
    unreal.AutomationLibrary.finish_loading_before_screenshot()
    log(f"shaders ready after {time.time() - t0:.0f}s")
    st["h"] = unreal.register_slate_post_tick_callback(tick)


if __name__ == "__main__":
    run()
