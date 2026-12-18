# River Bend (working title)

A season-by-season village → nation builder for the browser. Design: [docs/GDD.md](docs/GDD.md).

Play it: https://wshengye.github.io/village-game/

## What's here: M1, the first year

Three families settle at a bend in the river. Each season you give each family head one order at the
council fire, answer their requests, then watch the season play out: the spring flood, the dry summer,
the harvest race against the frost, the long winter. A report at the end of each season says what
happened and why. At the year's end there's a gift to choose and a marriage to bless, and the game
carries on into year two and beyond.

**Settle the river bend** starts the guided first year: Maud Reed, the oldest of the founders, points at
what to press and explains each thing the first time it comes up. **Start without the guide** skips her.
The game saves itself in the browser; the menu (bottom left on a computer) can save to a file.

## Running it

- `npm run dev` opens it at http://localhost:5174 (Tower Empire uses 5173).
- `npm test` runs the simulation tests (the guided year, the harvest race, a 15-year game).
- `npm run sprites` re-renders the pixel sprites in Blender (`blender/build_sprites.py` → `public/sprites/`).

## Where things are

| To change… | Look in |
|---|---|
| Numbers: food, wood, work rates, moods, chances | `src/sim/balance.ts` (every value is commented) |
| Families, names, the signs, trader goods, gifts, the year-one script | `src/sim/content.ts` |
| What Maud says and when | `src/tutorial.ts` |
| The rules of a day and a season | `src/sim/sim.ts` |
| The screens (council, watch bar, reports, title) | `src/ui/` and `src/ui/styles.css` |
| Light, haze and colour per season and time of day | `src/look.ts` |
| Where the river, huts, fields and paths are | `src/world.ts` |
| Huts, the store pit, fences, the campfire | `src/props.ts` |
| Pixel sprite palette, villagers, trees | the SETTINGS block in `blender/build_sprites.py` |

The M0 look-test screenshots are in [docs/look-test/](docs/look-test/).
