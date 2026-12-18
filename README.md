# Village game (working title)

A season-by-season village → nation builder for the browser. Design: [docs/GDD.md](docs/GDD.md).

Right now this folder holds **M0, the look test**: the Hearth-age camp at River Bend in pixel sprites and a lit 3D world.
Screenshots are in [docs/look-test/](docs/look-test/).

- `npm run dev` opens it at http://localhost:5174 (Tower Empire uses 5173).
- `npm run sprites` re-renders the pixel sprites in Blender (`blender/build_sprites.py` → `public/sprites/`).

Things to tweak:
- `src/look.ts`: light, haze and colour for each season and time of day.
- `src/world.ts`: where the river, huts, field and paths are.
- `blender/build_sprites.py`: the SETTINGS block at the top (palette, villagers, trees).
