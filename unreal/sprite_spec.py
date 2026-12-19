"""
sprite_spec.py - the sprite facts that blender/build_sprites.py owns (camera pitch, pixels per metre, light
direction, palette, colour ramps, outline rule, tree shapes and season looks), read straight from its source
so there is only one copy. (build_sprites.py renders everything as soon as it is imported, so it is read,
not imported.)
"""

import ast
import os

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
_SRC = os.path.join(REPO, "blender", "build_sprites.py")
_NAMES = {"PPM", "PITCH_DEG", "LIGHT_CAM", "PALETTE", "RAMPS", "TREE_FRAME", "TREE_BASE_PX", "SEASONS",
          "TREE_KINDS", "SEASON_LOOKS", "TREE_SHAPES", "OUTLINE_DROP", "OUTLINE_MIN_DROP", "OUTLINE_MAX_L",
          "OUTLINE_FALLBACK", "OUTLINE_OVERRIDES"}


def _load():
    tree = ast.parse(open(_SRC).read())
    out = {}
    for node in tree.body:
        if isinstance(node, ast.Assign) and len(node.targets) == 1 and isinstance(node.targets[0], ast.Name):
            name = node.targets[0].id
            if name in _NAMES:
                out[name] = eval(compile(ast.Expression(node.value), _SRC, "eval"), {"dict": dict, "__builtins__": {}})
    missing = _NAMES - set(out)
    if missing:
        raise RuntimeError(f"build_sprites.py no longer defines {sorted(missing)}")
    return out


SPEC = _load()
globals().update(SPEC)
