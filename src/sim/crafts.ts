// Every craft in the game, from the Hearth age to Steam. A family has one craft; its working hands
// spend each day on it. New crafts are found when two families' children marry (the `from` pairing),
// by a master's breakthrough, from a travelling master, or at a place of learning.
//
// Numbers: `makes` is what one working hand makes in a day, before the season's `rate`
// [spring, summer, autumn, winter], skill, mood and tools. `uses` is what it eats up per hand-day.
// Without its `workplace` a craft works at `bare` of its pace (0 = can't work at all).
// Edit freely: names, numbers, pairings and the elders' hints.

import type { BuildingKind, Craft, Good } from './types';

/** How a craft's working hands spend the day. */
export type CraftWork =
  | 'make'   // make goods (food, wood, cloth, tools…)
  | 'field'  // sow, tend and reap the fields
  | 'build'  // build the next project (and build faster when ordered to)
  | 'herd'   // keep goats and sheep: milk every day, wool in spring
  | 'care'   // look after the sick; makes a little on the side
  | 'guard'  // keep watch against animals and raiders
  | 'trade'; // buy and sell; coin once there's a market

/** The town's groups, who want things together once River Bend is a town. */
export type Group = 'farmers' | 'crafters' | 'merchants' | 'guards';

export interface CraftDef {
  /** Plural noun: "the Reeds, fishers". */
  name: string;
  /** The craft as a noun: "fishing". */
  one: string;
  /** The order button: "Fish". */
  work: string;
  /** Where they work, in words. */
  place: string;
  /** Which age it belongs to (0 Hearth … 6 Steam). */
  age: number;
  group: Group;
  does: CraftWork;
  makes?: Partial<Record<'food' | 'wood' | Good, number>>;
  rate?: [number, number, number, number];
  uses?: Partial<Record<'food' | 'wood' | Good, number>>;
  workplace?: BuildingKind;
  /** Share of its pace without the workplace (default 0.5). */
  bare?: number;
  /** Works indoors: blizzards don't stop it. */
  indoor?: boolean;
  /** Needs the herd: makes less with few animals. */
  herd?: 'any' | 'sheep';
  /** How much faster this craft builds (builders, carpenters, masons). */
  builds?: number;
  /** The marriage of these two crafts' families founds this craft. */
  from?: [Craft, Craft];
  /** Finding it opens this age (some ages need more: see ages.ts). */
  opens?: number;
  /** What it does, for the craft book. */
  effect: string;
  /** The elders' hint before it's found. */
  hint?: string;
}

const ALL: [number, number, number, number] = [1, 1, 1, 1];

export const CRAFTS: Record<Craft, CraftDef> = {
  // ── Hearth: what the founders and settlers bring ─────────────────────────────
  wood: {
    name: 'woodcutters', one: 'woodcutting', work: 'Cut wood', place: 'the west wood', age: 0, group: 'crafters',
    does: 'make', makes: { wood: 1 }, rate: [1.0, 0.9, 0.9, 0.5],
    effect: 'Wood for fires and building. Winter eats it fastest.',
  },
  farm: {
    name: 'farmers', one: 'farming', work: 'Work the field', place: 'the river field', age: 0, group: 'farmers',
    does: 'field', effect: 'Sow in spring, tend in summer, race the frost in autumn. The biggest harvest of all.',
  },
  fish: {
    name: 'fishers', one: 'fishing', work: 'Fish', place: 'the river bend', age: 0, group: 'farmers',
    does: 'make', makes: { food: 1 }, rate: [2.2, 3.2, 2.2, 0.7],
    effect: 'Food every season, best in summer, thin through the winter ice.',
  },
  gather: {
    name: 'gatherers', one: 'gathering', work: 'Gather', place: 'the meadows and the marsh', age: 0, group: 'farmers',
    does: 'make', makes: { food: 1 }, rate: [1.6, 2.0, 2.4, 0],
    effect: 'Berries, roots, nuts and greens. Nothing under the snow.',
  },
  hunt: {
    name: 'hunters', one: 'hunting', work: 'Hunt', place: 'the west wood', age: 0, group: 'crafters',
    does: 'make', makes: { food: 1 }, rate: [1.6, 1.6, 1.8, 1.2],
    effect: 'Meat all year. Hunters out in the woods also keep wolves, bears and boars away.',
  },
  build: {
    name: 'builders', one: 'building', work: 'Build', place: 'wherever there’s building', age: 0, group: 'crafters',
    does: 'build', builds: 1.5,
    effect: 'Build half as fast again. With nothing ordered, they get on with the next unfinished building.',
  },
  miner: {
    name: 'miners', one: 'mining', work: 'Mine', place: 'the mine in the hills', age: 1, group: 'crafters',
    does: 'make', makes: { ore: 0.6, stone: 0.3 }, rate: [0.9, 1, 1, 0.5], workplace: 'mine', bare: 0,
    effect: 'Ore and some stone, once there’s a mine. They don’t come from a marriage: they arrive from the hills.',
  },

  // ── Hearth pairings ──────────────────────────────────────────────────────────
  tanner: {
    name: 'tanners', one: 'tanning', work: 'Tan hides', place: 'the tanning pits', age: 0, group: 'crafters',
    does: 'make', makes: { cloth: 0.35 }, rate: ALL, indoor: true, from: ['hunt', 'gather'],
    effect: 'Hides into warm clothes (cloth): in winter, everyone in warm clothes burns less wood and won’t freeze.',
    hint: 'A hunter’s hides and a gatherer’s know-how with bark and brains: warm clothes, maybe.',
  },
  smoker: {
    name: 'smokers', one: 'smoking', work: 'Smoke fish and meat', place: 'the smoke racks', age: 0, group: 'farmers',
    does: 'make', makes: { food: 1.2 }, rate: [1, 1.3, 1.2, 0.6], from: ['fish', 'hunt'],
    effect: 'Smoked fish and meat keep: food spoils far less (from the hamlet stage, food spoils in store).',
    hint: 'Fish and game hung over a slow fire might keep through the summer.',
  },
  herbalist: {
    name: 'herbalists', one: 'herb lore', work: 'Gather herbs', place: 'the marsh edge', age: 0, group: 'crafters',
    does: 'care', makes: { food: 0.4 }, rate: [1, 1.3, 1.2, 0], from: ['farm', 'gather'],
    effect: 'The sick get better twice as fast, and fewer elders die in hard winters.',
    hint: 'Someone who knows growing and someone who knows wild plants: they’d know which leaves heal.',
  },
  boatwright: {
    name: 'boatwrights', one: 'boat building', work: 'Build boats', place: 'the river bank', age: 0, group: 'crafters',
    does: 'make', makes: { wares: 0.3 }, uses: { wood: 0.3 }, rate: ALL, from: ['fish', 'wood'],
    effect: 'Boats: every fishing family catches more. Later, boats carry trade.',
    hint: 'A fisher who knows the water and a woodcutter who knows timber could build something better than a dugout.',
  },
  herder: {
    name: 'herders', one: 'herding', work: 'Herd', place: 'the meadows', age: 0, group: 'farmers',
    does: 'herd', from: ['farm', 'hunt'],
    effect: 'Tame goats and sheep: milk every day of the year, wool in spring. The herd grows with care, and a pen keeps wolves off it.',
    hint: 'A hunter who knows the wild herds and a farmer who stays put: they might tame a few goats.',
  },
  carpenter: {
    name: 'carpenters', one: 'carpentry', work: 'Carpentry', place: 'the workshop', age: 0, group: 'crafters',
    does: 'build', builds: 2, makes: { wares: 0.5 }, uses: { wood: 0.4 }, from: ['wood', 'build'],
    effect: 'Build twice as fast. With nothing to build, they make tools and furniture (wares).',
    hint: 'A woodcutter’s timber and a builder’s eye: proper joints, proper tools.',
  },

  // ── Plough ───────────────────────────────────────────────────────────────────
  dairy: {
    name: 'dairy folk', one: 'dairying', work: 'Make cheese', place: 'the dairy', age: 1, group: 'farmers',
    does: 'make', makes: { food: 1.6 }, rate: [1.1, 1.2, 1, 0.8], herd: 'any', from: ['farm', 'herder'],
    effect: 'Cheese and butter from the herd: food that keeps through the winter.',
    hint: 'A farmer and a herder might do more with the milk than drink it.',
  },
  ploughwright: {
    name: 'ploughwrights', one: 'plough making', work: 'Make ploughs', place: 'the workshop', age: 1, group: 'crafters',
    does: 'make', makes: { wares: 0.4 }, uses: { wood: 0.3 }, rate: ALL, from: ['farm', 'carpenter'], opens: 1,
    effect: 'Ploughs: every field is twice the size, and field work goes faster. Opens the Plough age.',
    hint: 'A farmer who knows the soil and a carpenter who knows joints could build a plough an ox can pull.',
  },
  potter: {
    name: 'potters', one: 'pottery', work: 'Make pots', place: 'the kiln', age: 1, group: 'crafters',
    does: 'make', makes: { wares: 0.9 }, rate: [1, 1.1, 1, 0.6], workplace: 'kiln', from: ['build', 'gather'],
    effect: 'Pots and jars: grain keeps far better. Wares to trade. Works best with a kiln.',
    hint: 'A builder who knows clay and a gatherer who needs something to carry things in…',
  },
  weaver: {
    name: 'weavers', one: 'weaving', work: 'Weave', place: 'the looms', age: 1, group: 'crafters',
    does: 'make', makes: { cloth: 0.5 }, rate: ALL, indoor: true, herd: 'sheep', from: ['herder', 'gather'],
    effect: 'Wool and linen into cloth: warm clothes, and the best thing to trade. Needs sheep for wool.',
    hint: 'A herder’s wool and a gatherer’s nettle and flax: thread, then cloth.',
  },

  // ── Bronze ───────────────────────────────────────────────────────────────────
  bronzesmith: {
    name: 'bronzesmiths', one: 'bronze casting', work: 'Cast bronze', place: 'the smithy', age: 2, group: 'crafters',
    does: 'make', makes: { tools: 0.5 }, uses: { ore: 0.5, wood: 0.3 }, rate: ALL, workplace: 'smithy', bare: 0.3, indoor: true,
    from: ['potter', 'miner'], opens: 2,
    effect: 'Bronze tools from ore: every working hand with a tool works 15% faster. Opens the Bronze age.',
    hint: 'A potter’s kiln is hot enough to melt the miners’ green stone, if anyone tried.',
  },
  trader: {
    name: 'river traders', one: 'river trade', work: 'Trade on the river', place: 'the river, down to the coast', age: 2, group: 'merchants',
    does: 'trade', makes: { wares: 0.3 }, rate: [1, 1, 1, 0.4], from: ['boatwright', 'weaver'],
    effect: 'The trader comes every season, not just autumn, with more to sell and better prices. Coin once there’s a market.',
    hint: 'Good boats and good cloth: someone could take them down the river and come back richer.',
  },
  mason: {
    name: 'masons', one: 'masonry', work: 'Cut stone', place: 'the quarry', age: 2, group: 'crafters',
    does: 'build', builds: 1.5, makes: { stone: 0.8 }, rate: [0.9, 1, 1, 0.4], workplace: 'quarry', bare: 0.3, from: ['build', 'miner'],
    effect: 'Stone: buildings that don’t burn or wash away. Masons build stone buildings half as fast again.',
    hint: 'A builder and a miner together would know how to split and set stone.',
  },

  // ── Iron ─────────────────────────────────────────────────────────────────────
  ironsmith: {
    name: 'ironsmiths', one: 'ironwork', work: 'Forge iron', place: 'the smithy', age: 3, group: 'crafters',
    does: 'make', makes: { tools: 0.6 }, uses: { ore: 0.5, wood: 0.5 }, rate: ALL, workplace: 'smithy', bare: 0.3, indoor: true,
    from: ['bronzesmith', 'wood'], opens: 3,
    effect: 'Iron tools: hands with tools work 25% faster, and iron ploughs make the fields yield more. Opens the Iron age.',
    hint: 'A bronzesmith with enough charcoal from the woodcutters could get a hotter fire than bronze needs.',
  },
  warden: {
    name: 'wardens', one: 'keeping watch', work: 'Keep watch', place: 'the walls and the paths', age: 3, group: 'guards',
    does: 'guard', rate: ALL, from: ['hunt', 'carpenter'],
    effect: 'Guards: raiders and animals do far less harm. Best with a palisade and a watchtower.',
    hint: 'A hunter’s eye and a carpenter’s gates and towers: a proper watch.',
  },
  healer: {
    name: 'healers', one: 'healing', work: 'Tend the sick', place: 'the healing house', age: 3, group: 'crafters',
    does: 'care', makes: { food: 0.3 }, rate: ALL, workplace: 'healinghouse', indoor: true, from: ['herbalist', 'weaver'],
    effect: 'Sickness spreads half as far, and the sick recover fast. Best with a healing house.',
    hint: 'Herbs, and clean linen to bind wounds: a house where the sick get better.',
  },

  // ── Kingdoms ─────────────────────────────────────────────────────────────────
  miller: {
    name: 'millers', one: 'milling', work: 'Mill grain', place: 'the watermill', age: 4, group: 'farmers',
    does: 'make', makes: { food: 1 }, rate: [0.8, 0.6, 1.4, 1.2], workplace: 'watermill', bare: 0, from: ['farm', 'mason'],
    effect: 'Flour from the harvest: the fields yield a fifth more, and flour keeps.',
    hint: 'A farmer and a mason could build a mill to grind the grain with the river’s strength.',
  },
  merchant: {
    name: 'merchants', one: 'commerce', work: 'Trade', place: 'the market', age: 4, group: 'merchants',
    does: 'trade', makes: { coin: 1 }, rate: ALL, workplace: 'market', bare: 0.3, from: ['trader', 'bronzesmith'],
    effect: 'Coin from trade, and better prices at the market.',
    hint: 'River traders who could stamp a weight of bronze would never need to barter again.',
  },
  scribe: {
    name: 'scribes', one: 'writing', work: 'Keep the records', place: 'the great hall', age: 4, group: 'merchants',
    does: 'care', makes: { coin: 0.3 }, rate: ALL, indoor: true, from: ['trader', 'potter'],
    effect: 'Records: taxes bring in a fifth more, the signs are more often right, and places of learning teach faster.',
    hint: 'A trader’s tallies scratched into a potter’s wet clay: marks that remember.',
  },

  // ── Sail and print ───────────────────────────────────────────────────────────
  shipwright: {
    name: 'shipwrights', one: 'shipbuilding', work: 'Build ships', place: 'the harbour', age: 5, group: 'crafters',
    does: 'make', makes: { wares: 0.5 }, uses: { wood: 0.6 }, rate: ALL, workplace: 'harbour', bare: 0.3, from: ['boatwright', 'carpenter'],
    opens: 5,
    effect: 'Sea-going ships: trade with the coast and beyond. With printers, opens the age of Sail and print.',
    hint: 'Boatwrights and carpenters together could build a hull that crosses the sea.',
  },
  printer: {
    name: 'printers', one: 'printing', work: 'Print', place: 'the printworks', age: 5, group: 'merchants',
    does: 'make', makes: { wares: 0.6, coin: 0.2 }, rate: ALL, workplace: 'printworks', bare: 0.3, indoor: true,
    from: ['scribe', 'ironsmith'], opens: 5,
    effect: 'Books: learning goes faster and the almanac is right more often. With shipwrights, opens the age of Sail and print.',
    hint: 'A scribe tired of copying and an ironsmith who can cast little letters…',
  },
  banker: {
    name: 'bankers', one: 'banking', work: 'Keep the bank', place: 'the bank', age: 5, group: 'merchants',
    does: 'trade', makes: { coin: 1.2 }, rate: ALL, workplace: 'bank', bare: 0.3, indoor: true, from: ['merchant', 'scribe'],
    effect: 'Coin, and loans at half the interest.',
    hint: 'A merchant’s coin and a scribe’s ledgers: lend it out, and write down who owes what.',
  },

  // ── Steam ────────────────────────────────────────────────────────────────────
  engineer: {
    name: 'engineers', one: 'engineering', work: 'Build engines', place: 'the engine shop', age: 6, group: 'crafters',
    does: 'make', makes: { tools: 0.6 }, uses: { ore: 0.3, coal: 0.4 }, // the balance pass: engines eat coal rate: ALL, indoor: true, from: ['ironsmith', 'printer'], opens: 6,
    effect: 'Steam engines: factories, deep mines and railways can run. Opens the Steam age. A college graduate from a smithing family can become one too.',
    hint: 'An ironsmith who has read the printers’ books on pumps and pistons…',
  },
  collier: {
    name: 'colliers', one: 'coal mining', work: 'Dig coal', place: 'the colliery', age: 6, group: 'crafters',
    does: 'make', makes: { coal: 0.8 }, rate: ALL, // the balance pass: was 1, and coal piled up workplace: 'colliery', bare: 0, indoor: true, from: ['miner', 'engineer'],
    effect: 'Coal for the engines, the forges and the hearths.',
    hint: 'Miners with an engine to pump out the water could dig far deeper.',
  },
  millhand: {
    name: 'mill hands', one: 'mill work', work: 'Work the mill', place: 'the factory', age: 6, group: 'crafters',
    does: 'make', makes: { cloth: 1.5 }, uses: { coal: 0.5 }, // the balance pass: the mills burn coal (was 0.2) rate: ALL, workplace: 'factory', bare: 0, indoor: true, from: ['weaver', 'engineer'],
    effect: 'Cloth by the bale from the factory. It pays well, but the smoke and the crowding cost the town.',
    hint: 'Weavers and an engine to turn a hundred looms at once.',
  },
  railwayman: {
    name: 'railway men', one: 'the railway', work: 'Run the railway', place: 'the railway', age: 6, group: 'merchants',
    does: 'trade', makes: { coin: 1.2 }, rate: ALL, workplace: 'railway', bare: 0, from: ['engineer', 'merchant'],
    effect: 'Trade by rail: roads never close, and relief trains can reach any town.',
    hint: 'An engine on iron rails could carry a merchant’s goods faster than any horse.',
  },
};

/** The craft a marriage between these two crafts' families would found, if any (and if its age is near). */
export function pairing(a: Craft, b: Craft, age: number): Craft | null {
  for (const [id, c] of Object.entries(CRAFTS)) {
    if (!c.from || c.age > age + 1) continue;
    const [x, y] = c.from;
    if ((x === a && y === b) || (x === b && y === a)) return id;
  }
  return null;
}

/** Crafts with nothing to do in a season (farmers and gatherers in winter). */
export function idleIn(craft: Craft, season: number): boolean {
  const c = CRAFTS[craft];
  if (!c) return false;
  if (c.does === 'field') return season === 3;
  return !!c.rate && c.rate[season] === 0;
}

/** Display helpers. */
export const craftName = (c: Craft) => CRAFTS[c]?.name ?? c;
export const craftOne = (c: Craft) => CRAFTS[c]?.one ?? c;
export const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
