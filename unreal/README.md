# Unreal-made textures

River Bend's building and ground textures (thatch, wattle, brick, slate, cobbles and so on) can be made in
Unreal instead of painted in code. Each material is built from real pieces, like straws, stones and bricks.
Unreal lights the pieces and photographs them, and each photo is shrunk to the game's 24 pixels per metre
and its palette. The game uses these wherever they exist (`public/textures/`), and falls back to the
painted textures in `src/pixeltex.ts` otherwise. Add `?painted` to the game's address to compare.

| Step | Script | Runs in | Makes |
| --- | --- | --- | --- |
| 1 | `tiles.py` | Blender's Python (`npm run tiles`) | `unreal/build/geo/<tile>.glb`, a 2 m tile of real pieces |
| 2 | `bake.py` | the Unreal editor | `unreal/build/shots/<tile>.png`, lit and photographed from above |
| 3 | `finish.py` | Blender (`npm run textures`) | `public/textures/<tile>.png`, 48 × 48 px in the game palette |

**Step 2 in Unreal.** UE 5.8 lives on the Unreal drive and uses the TowerTest project. Open it, then drop a
one-line file into `TowerTest/Saved/inbox/` (the project runs any `.py` put there):

```python
import runpy; runpy.run_path("/Users/wongshengye/village-game/unreal/bake.py", run_name="__main__")
```

It takes about a minute per ten tiles once the editor is open. When it's done it writes
`unreal/build/shots/done.json`.

**Things to tweak**
- The shape of each material: the recipes in `tiles.py`. Every number is in metres or game pixels.
- The light: the top of `bake.py`. This covers the sun's height and direction, how soft it is, and the sky's
  brightness.
- The colours each texture may use: `COLOURS` in `finish.py`. Add a darker or lighter shade to let more of the
  light and shade through.

## Trees

The trees (oak, birch, two pines and a bush, in four seasons) are made the same way, as sprites. The reeds
stay hand-built: they are too thin to gain anything. The tree shapes, colours and light direction are read
from `blender/build_sprites.py` (`sprite_spec.py`), so the new trees match the old ones' size, footing and
palette, and sit with the villagers.

| Step | Script | Runs in | Makes |
| --- | --- | --- | --- |
| 1 | `trees.py` | Blender's Python (`npm run trees`) | `unreal/build/trees/<tree>.glb`: trunk, branches and thousands of leaves |
| 2 | `bake_trees.py` | the Unreal editor (inbox line below) | `unreal/build/tree_shots/<tree>.png`, plus a cut-out mask |
| 3 | `finish_trees.py` | Blender (`npm run tree-sheet`) | `public/sprites/trees.png`, same layout as before |

```python
import runpy; runpy.run_path("/Users/wongshengye/village-game/unreal/bake_trees.py", run_name="__main__")
```

It takes about six minutes for all 20 trees. To photograph only some, pass
`init_globals={"ONLY": ["pine", "broadleaf_a"]}` to `run_path`.

**Things to tweak**
- Leaves: `LEAF`, `LEAVES_PER_M2`, `LEAF_TILT` and `MIX` at the top of `trees.py` (bigger, flatter leaves make
  smoother lobes; more tilt makes them speckled). Pines: `NEEDLE_TUFTS`, `NEEDLE_TILT`; snow: `SNOW_LINE`,
  `SNOW_SCALLOP`, `SCALLOPS`.
- The light: the top of `bake_trees.py`.
- The pixels: the top of `finish_trees.py`: how full the edges are (`SOLID_SHARE`), how much of the dark gaps
  between leaves stays (`DARK_LEAN`), light and shade (`CONTRAST`). `npm run tree-sheet -- --preview` only
  writes the old-vs-new preview to `unreal/build/preview/trees_ab.png`.

`unreal/build/` is scratch output and isn't kept in git. The finished textures in `public/textures/` and the
tree sheet in `public/sprites/` are.
