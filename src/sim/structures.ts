// Every building in the game, from the Hearth age to Steam. A family with a Build order puts its hands
// into one; materials are paid in as the work goes on. Homes house families; the rest do a job.
//
// cost: food, wood or goods, paid in step with the work. work: hand-days.
// plot: where it can stand (see PLOTS in world.ts). Edit freely; the 3D look is in src/buildings.ts.

import type { BuildingKind, Cost, Craft } from './types';

export type PlotKind = 'home' | 'big' | 'river' | 'hill' | 'field' | 'line' | 'centre' | 'none';

export interface StructureDef {
  name: string;
  /** Short line for the build menu. */
  effect: string;
  /** Which age makes it buildable (0 Hearth … 6 Steam). */
  age: number;
  cost: Cost;
  /** Hand-days of work. */
  work: number;
  plot: PlotKind;
  /** How many may stand (default: as many as there are plots). */
  max?: number;
  /** Also needs a craft in the village, a stage of growth, or another building. */
  needs?: { craft?: Craft; stage?: number; built?: BuildingKind };
  /** Homes: how many families live in one. */
  homes?: number;
  /** Homes: how much firewood a lived-in one burns (1 = a hut), and how much it lifts mood each season. */
  warmth?: number;
  comfort?: number;
  /** Stone or brick: doesn't burn, shrugs off floods, masons build it faster. */
  stone?: boolean;
  /** Keeps this much food from spoiling (stores). */
  keeps?: number;
  /** Homes: how much room it takes on its plot (metres from the middle), so bigger homes don't crowd their neighbours. */
  room?: number;
}

export const STRUCTURES: Record<BuildingKind, StructureDef> = {
  // ── Hearth ───────────────────────────────────────────────────────────────────
  longhouse: { name: 'Longhouse', effect: 'Everyone’s first home, and the shelter when the bell rings.', age: 0, cost: {}, work: 0, plot: 'none', max: 1, homes: 6, warmth: 2, comfort: 0, keeps: 0 },
  hut: { name: 'Hut', effect: 'A home for one family: no more crowding in the longhouse.', age: 0, cost: { wood: 40 }, work: 60, plot: 'home', homes: 1, warmth: 1, comfort: 0, room: 2.2 },
  pit: { name: 'Store pit', effect: 'Keeps 300 food from rats and rot.', age: 0, cost: { wood: 12 }, work: 30, plot: 'big', max: 2, keeps: 300 },
  field: { name: 'New field', effect: 'Clear scrub for another field: more harvest, more hands needed.', age: 0, cost: {}, work: 50, plot: 'field' },
  pen: { name: 'Animal pen', effect: 'A fenced pen: the herd can grow bigger, and wolves can’t get at it.', age: 0, cost: { wood: 20 }, work: 30, plot: 'big', max: 3, needs: { craft: 'herder' } },

  // ── Plough ───────────────────────────────────────────────────────────────────
  cottage: { name: 'Cottage', effect: 'Wattle and daub under thick thatch: warmer than a hut (burns a fifth less wood), and a family is prouder of it.', age: 1, cost: { wood: 50 }, work: 70, plot: 'home', homes: 1, warmth: 0.8, comfort: 3, room: 3.8 },
  granary: { name: 'Granary', effect: 'A raised store on stone feet: keeps 800 food from rats and rot.', age: 1, cost: { wood: 60 }, work: 90, plot: 'big', max: 4, keeps: 800 },
  well: { name: 'Well', effect: 'Clean water: less sickness, and water close by when fire breaks out or the summer is dry.', age: 1, cost: { wood: 10 }, work: 45, plot: 'big', max: 4 },
  kiln: { name: 'Kiln', effect: 'Potters work at full pace.', age: 1, cost: { wood: 20 }, work: 30, plot: 'big', max: 2, needs: { craft: 'potter' } },
  mine: { name: 'Mine', effect: 'A shaft into the hills: miners can dig ore and stone.', age: 1, cost: { wood: 30 }, work: 60, plot: 'hill', max: 2 },
  floodbank: { name: 'Flood bank', effect: 'An earth bank along the low corner: spring floods barely reach the field.', age: 1, cost: {}, work: 100, plot: 'line', max: 1 },
  shrine: { name: 'Shrine', effect: 'A meeting place and a holy circle: festivals lift mood more, and with 60 people River Bend becomes a village. Its school teaches youths from the Bronze age.', age: 1, cost: { wood: 40 }, work: 60, plot: 'centre', max: 1 },

  // ── Bronze ───────────────────────────────────────────────────────────────────
  smithy: { name: 'Smithy', effect: 'Smiths work at full pace.', age: 2, cost: { wood: 30, stone: 20 }, work: 60, plot: 'big', max: 2 },
  quarry: { name: 'Quarry', effect: 'Masons can cut stone at full pace.', age: 2, cost: { wood: 20 }, work: 60, plot: 'hill', max: 1 },
  market: { name: 'Market', effect: 'Stalls round a square: the trader comes more often, and with 150 people River Bend becomes a town.', age: 2, cost: { wood: 40, stone: 20 }, work: 80, plot: 'centre', max: 1 },

  // ── Iron ─────────────────────────────────────────────────────────────────────
  timberhouse: { name: 'Timber house', effect: 'Plank walls and a shingle roof: burns a third less wood than a hut.', age: 3, cost: { wood: 70 }, work: 80, plot: 'home', homes: 1, warmth: 0.7, comfort: 5, room: 4.1 },
  healinghouse: { name: 'Healing house', effect: 'Healers work at full pace: sickness spreads half as far.', age: 3, cost: { wood: 50 }, work: 70, plot: 'big', max: 1, needs: { craft: 'healer' } },
  palisade: { name: 'Palisade', effect: 'A ring of sharpened stakes with a gate: raiders and animals struggle to get in.', age: 3, cost: { wood: 150 }, work: 160, plot: 'line', max: 1 },
  watchtower: { name: 'Watchtower', effect: 'See trouble coming sooner: warnings are surer, and raiders are spotted early.', age: 3, cost: { wood: 40 }, work: 50, plot: 'big', max: 2 },
  bridge: { name: 'Bridge', effect: 'A timber bridge over the river: the road to the far bank and the north stays open.', age: 3, cost: { wood: 80 }, work: 120, plot: 'none', max: 1 },

  // ── Kingdoms ─────────────────────────────────────────────────────────────────
  stonehouse: { name: 'Stone house', effect: 'Stone walls and a slate roof: won’t burn, burns little wood.', age: 4, cost: { stone: 40, wood: 20 }, work: 90, plot: 'home', homes: 1, warmth: 0.6, comfort: 7, stone: true, room: 4.4 },
  watermill: { name: 'Watermill', effect: 'The river turns the millstones: millers can work.', age: 4, cost: { wood: 50, stone: 50, tools: 10 }, work: 120, plot: 'river', max: 2, stone: true },
  greathall: { name: 'Great hall', effect: 'Where the chief holds court: decrees, and the seat of a capital.', age: 4, cost: { stone: 150, wood: 80, coin: 100 }, work: 250, plot: 'centre', max: 1, stone: true },
  library: { name: 'Library', effect: 'A place of learning with four seats for bright youths.', age: 4, cost: { stone: 80, wood: 40, coin: 60 }, work: 150, plot: 'big', max: 1, stone: true },
  wall: { name: 'Town wall', effect: 'Stone walls and a gatehouse: raiders can’t get in.', age: 4, cost: { stone: 300 }, work: 300, plot: 'line', max: 1, stone: true, needs: { built: 'palisade' } },
  stonebridge: { name: 'Stone bridge', effect: 'An arched bridge that no flood can take.', age: 4, cost: { stone: 120 }, work: 160, plot: 'none', max: 1, stone: true, needs: { built: 'bridge' } },

  // ── Sail and print ───────────────────────────────────────────────────────────
  townhouse: { name: 'Townhouse', effect: 'Two storeys, two families. Snug and proud.', age: 5, cost: { stone: 30, wood: 40, coin: 20 }, work: 100, plot: 'home', homes: 2, warmth: 0.6, comfort: 8, stone: true, room: 4.5 },
  harbour: { name: 'Harbour', effect: 'A quay for sea-going ships: trade with the coast, and ships can be called in a famine.', age: 5, cost: { wood: 120, stone: 80, coin: 100 }, work: 200, plot: 'river', max: 1 },
  printworks: { name: 'Printworks', effect: 'Printers work at full pace.', age: 5, cost: { wood: 40, stone: 40, tools: 20, coin: 60 }, work: 120, plot: 'big', max: 1, stone: true },
  bank: { name: 'Bank', effect: 'Bankers work at full pace: loans at half the interest.', age: 5, cost: { stone: 60, coin: 150 }, work: 120, plot: 'big', max: 1, stone: true },
  college: { name: 'College', effect: 'Six seats for bright youths; a smithing family’s graduate may become an engineer.', age: 5, cost: { stone: 150, coin: 200 }, work: 250, plot: 'centre', max: 1, stone: true },

  // ── Steam ────────────────────────────────────────────────────────────────────
  terrace: { name: 'Terrace', effect: 'A brick row of three homes: three families, little wood (they burn coal).', age: 6, cost: { stone: 60, tools: 10, coin: 40 }, work: 120, plot: 'home', homes: 3, warmth: 0.5, comfort: 4, stone: true, room: 5.3 },
  factory: { name: 'Factory', effect: 'Mill hands can work: cloth by the bale. Smoke.', age: 6, cost: { stone: 120, tools: 60, coin: 200 }, work: 250, plot: 'big', max: 3, stone: true },
  colliery: { name: 'Colliery', effect: 'A steam-pumped pit: colliers can dig coal.', age: 6, cost: { tools: 40, coin: 150 }, work: 200, plot: 'hill', max: 2 },
  railway: { name: 'Railway', effect: 'A line along the valley to the coast: trade never stops, and relief trains reach every town.', age: 6, cost: { tools: 80, coin: 300 }, work: 300, plot: 'line', max: 1 },
  waterworks: { name: 'Waterworks', effect: 'Pumped clean water: sickness from crowding and smoke halves.', age: 6, cost: { stone: 60, tools: 30, coin: 120 }, work: 150, plot: 'river', max: 1, stone: true },
};

/** The best home a village can build in each age. */
export const HOME_BY_AGE: BuildingKind[] = ['hut', 'cottage', 'cottage', 'timberhouse', 'stonehouse', 'townhouse', 'terrace'];

export const isHome = (k: BuildingKind) => !!STRUCTURES[k]?.homes && k !== 'longhouse';
export const structureName = (k: BuildingKind) => STRUCTURES[k]?.name ?? k;
