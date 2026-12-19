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

`unreal/build/` is scratch output and isn't kept in git. The finished textures in `public/textures/` are.
