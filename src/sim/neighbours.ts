// The town's groups, and the neighbours on the region map: rival nations, free villages and land.
// Names, personalities and where each sits on the painted board. Numbers for how they behave are in
// balance.ts (the "Town and neighbours" part). These are first proposals: change anything.

import type { DecreeId, EnvoyAction, Good, GroupId, Stock, Temperament, TownGood } from './types';

// ── The groups (from the town stage) ─────────────────────────────────────────
// Families that share a kind of work act together. The elders are every family whose head is 60 or
// older, plus the herbalists and healers: a family can be in its work group and the elders at once.

export interface GroupDef {
  name: string;
  /** "the farmers" in a sentence. */
  short: string;
  crafts: string[];
  /** How much a tax rise hurts them (1 = like everyone). */
  taxCare: number;
  /** What they're like, for the council. */
  note: string;
}

export const GROUPS: Record<GroupId, GroupDef> = {
  farmers: {
    name: 'The farmers', short: 'the farmers', taxCare: 1,
    crafts: ['farm', 'fish', 'gather', 'herder', 'dairy', 'ploughwright', 'miller', 'smoker'],
    note: 'Want a fair price for grain and a tax they can bear. Angry, they hold back part of the harvest.',
  },
  merchants: {
    name: 'The merchants and makers', short: 'the merchants', taxCare: 1.5,
    crafts: ['trader', 'merchant', 'potter', 'weaver', 'tanner', 'carpenter', 'boatwright', 'bronzesmith', 'ironsmith', 'mason',
      'miner', 'wood', 'build', 'shipwright', 'printer', 'banker', 'engineer', 'collier', 'millhand', 'railwayman', 'scribe'],
    note: 'Want low taxes and busy markets. Angry, they shut their stalls: no market or trader that season.',
  },
  guards: {
    name: 'The guards', short: 'the guards', taxCare: 0.5,
    crafts: ['hunt', 'warden'],
    note: 'Want paying for keeping watch, and walls to keep it from. Angry, they stay home: raiders find River Bend half defended.',
  },
  elders: {
    name: 'The elders', short: 'the elders', taxCare: 0.8,
    crafts: ['herbalist', 'healer'],
    note: 'Every family whose head is 60 or more, and the healers. Want the old festivals kept. Angry, they speak against you round every fire.',
  },
};
export const GROUP_IDS = Object.keys(GROUPS) as GroupId[];

// ── The market (from the town stage, with a market) ──────────────────────────
// Goods are bought and sold in lots. Prices are coin a lot; selling fetches less than buying.

export const LOTS: Partial<Record<Stock, { size: number; price: number }>> = {
  food: { size: 100, price: 8 },
  wood: { size: 50, price: 6 },
  stone: { size: 20, price: 10 },
  ore: { size: 20, price: 12 },
  tools: { size: 5, price: 15 },
  cloth: { size: 10, price: 10 },
  wares: { size: 10, price: 8 },
  /** Coal (from the Steam age). */
  coal: { size: 20, price: 12 },
};

// ── Rival nations ────────────────────────────────────────────────────────────
// Each arrives with the stage or age shown, and has a personality: how keen it is on land (greed),
// how hard it woos the free villages (charm), and how it treats you.

export interface RivalDef {
  name: string;
  /** "the people of Thornford". */
  people: string;
  arrives: { stage?: number; age?: number };
  /** Starting size. */
  size: number;
  /** Chance a season of marking out free land for itself. */
  greed: number;
  /** How hard it woos the free villages (lean added a season). */
  charm: number;
  personality: string;
  colour: string;
  /** On the board (0–1000 across, 0–640 down). */
  at: [number, number];
  /** How hard they fight, for every 6 people (1 = like you). */
  might: number;
  /** What they'll sell you, and buy from you, in a trade deal: 2 lots a season for a year at the plain price. */
  sells: Stock;
  buys: Stock;
  /** The envoy they think most of: it counts double with them. */
  likes?: EnvoyAction;
  /** Their mills pay wages: settlers and unhappy families are drawn to them (balance `steam.wages`). */
  mills?: boolean;
}

export const RIVALS: Record<string, RivalDef> = {
  thornford: {
    name: 'Thornford', people: 'the Thornford clan', arrives: { stage: 3 }, size: 140, greed: 0.12, charm: 4, colour: '#c4583a',
    personality: 'The neighbour across the river: a clan much like yours. They compete for meadows and settlers, and could become close friends.',
    at: [700, 215], might: 1, sells: 'food', buys: 'tools', likes: 'gift',
  },
  saltmouth: {
    name: 'Saltmouth', people: 'the Saltmouth traders', arrives: { stage: 3, age: 2 }, size: 220, greed: 0.05, charm: 6, colour: '#3f7fb0',
    personality: 'The river traders downstream at the coast: rich, and all about deals. They lend money, sell anything, and buy loyalty.',
    at: [905, 390], might: 0.8, sells: 'cloth', buys: 'wares', likes: 'trade',
  },
  crags: {
    name: 'the Crag clans', people: 'the hill clans', arrives: { stage: 3, age: 3 }, size: 90, greed: 0.2, charm: 2, colour: '#7d6a9e',
    personality: 'The hill clans beyond the north pass: proud land-grabbers who raid when they’re hungry. They respect strength and keep their word.',
    at: [470, 62], might: 1.3, sells: 'ore', buys: 'food',
  },
  crown: {
    name: 'the Old Crown', people: 'the Old Crown', arrives: { stage: 3, age: 4 }, size: 600, greed: 0.04, charm: 8, colour: '#4f8a55',
    personality: 'An old kingdom to the south: slow, powerful and proud of its ways. It values tradition, and a marriage counts for more with it than any gift.',
    at: [610, 575], might: 1.2, sells: 'tools', buys: 'cloth', likes: 'marriage',
  },
  farholm: {
    name: 'Farholm', people: 'the Farholm islanders', arrives: { stage: 3, age: 5 }, size: 400, greed: 0.06, charm: 7, colour: '#2f9a96',
    personality: 'A sea nation from the islands beyond the coast: fast, outward-looking, all ships and harbours. They want the sea trade for themselves; as friends they make it safer, as enemies their privateers prey on your ships.',
    at: [926, 58], might: 1.1, sells: 'tools', buys: 'food', likes: 'trade',
  },
  cindermoor: {
    name: 'Cindermoor', people: 'the Cindermoor works', arrives: { stage: 3, age: 6 }, size: 700, greed: 0.1, charm: 5, colour: '#5d5a66',
    personality: 'The factory power beyond the coal hills to the west: mills, pits and furnaces, huge output, crowded and smoky. It wants your coal and your workers. Its mills pay wages, so unhappy families and settlers are drawn there, and its agents come calling.',
    at: [105, 455], might: 1.3, sells: 'tools', buys: 'coal', likes: 'trade', mills: true,
  },
};

// ── Free villages ────────────────────────────────────────────────────────────
// Hamlets around the valley that belong to nobody. Each leans towards one nation or another; help,
// fair trade, marriages and festivals win them over. At 70 they look to you: gifts twice a year, and
// their young people marry into River Bend. After a while as friends they ask to join, and become one
// of River Bend's towns: they send what they work at every season, as long as they stay loyal.

export interface VillageDef {
  name: string;
  where: string;
  size: number;
  /** What they send when they look to you, each spring and autumn. */
  sends: Partial<Record<'food' | 'wood' | Good, number>>;
  /** Once joined: what the town can work at (the first to start with). */
  focus: TownGood[];
  at: [number, number];
}

export const VILLAGES: Record<string, VillageDef> = {
  ashby: { name: 'Ashby', where: 'in the west forest', size: 40, sends: { wood: 80 }, focus: ['wood', 'food'], at: [165, 255] },
  fenwick: { name: 'Fenwick', where: 'out on the marsh', size: 30, sends: { food: 120 }, focus: ['food', 'cloth'], at: [400, 560] },
  highcroft: { name: 'Highcroft', where: 'up in the highlands', size: 35, sends: { ore: 15, cloth: 10 }, focus: ['ore', 'stone', 'cloth'], at: [255, 105] },
  millbrook: { name: 'Millbrook', where: 'downriver to the east', size: 50, sends: { food: 100, wares: 10 }, focus: ['food', 'wares'], at: [745, 505] },
};

/** What a joined town sends home each season, for every person living there (before loyalty and roads). */
export const FOCUS: Record<TownGood, { per: number; label: string }> = {
  food: { per: 1.5, label: 'Farming and fishing' },
  wood: { per: 1, label: 'Felling timber' },
  stone: { per: 0.4, label: 'Quarrying stone' },
  ore: { per: 0.3, label: 'Mining ore' },
  cloth: { per: 0.25, label: 'Weaving cloth' },
  wares: { per: 0.25, label: 'Making wares' },
};

// ── Land ─────────────────────────────────────────────────────────────────────
// Pieces of land anyone can claim by sending a family to hold it (an outpost). The holder gets what it
// yields each season. A good whose land only a rival holds costs more at the market.

export interface PlotDef {
  name: string;
  /** What an outpost family sends home each season. */
  yields: Partial<Record<'food' | 'wood' | Good, number>>;
  /** The market good it makes cheaper for its holder (and dearer for everyone else). */
  good?: Stock;
  /** Salt from the flats: food keeps as if the trader had sold you salt. */
  salt?: boolean;
  at: [number, number];
}

export const PLOTS: Record<string, PlotDef> = {
  meadow: { name: 'The river meadow', yields: { food: 120 }, good: 'food', at: [590, 400] },
  forest: { name: 'The east forest', yields: { wood: 60 }, good: 'wood', at: [830, 175] },
  quarry: { name: 'The quarry', yields: { stone: 25 }, good: 'stone', at: [230, 430] },
  saltflats: { name: 'The salt flats', yields: { coin: 8 }, salt: true, at: [860, 560] },
  ironhills: { name: 'The iron hills', yields: { ore: 20 }, good: 'ore', at: [600, 105] },
};

// ── The chief (from the town stage) ──────────────────────────────────────────
// The council picks a chief from the heads of the families. Their nature shapes how River Bend is
// run; when they grow old (or die), someone else must be chosen, and the groups back their own.

export const CHIEF_WAYS: Record<Temperament, string> = {
  Steady: 'Grudges fade twice as fast.',
  Ambitious: '15% more coin from the tax.',
  Cautious: '+4 to the defence.',
  Proud: 'Fights 20% harder in a war, and the joined towns are prouder to belong (+5 loyalty).',
  Generous: 'The free villages warm to River Bend faster (+0.5 lean a season).',
  Restless: 'One more envoy a season.',
};

// ── Decrees (the capital, from the great hall) ───────────────────────────────
// Laws that please one group and annoy another, every season they stand. Two at a time.

export interface DecreeDef {
  name: string;
  effect: string;
  pleases: GroupId;
  annoys: GroupId;
}

export const DECREES: Record<DecreeId, DecreeDef> = {
  marketPeace: { name: 'Market peace', effect: 'Fair weights and a market watch: selling at the market fetches 90% of the price, not 80%.', pleases: 'merchants', annoys: 'guards' },
  levy: { name: 'The guard levy', effect: 'Every household gives a day a month to the watch: +6 to the defence.', pleases: 'guards', annoys: 'merchants' },
  grainLaw: { name: 'The grain law', effect: 'A tithe of every harvest goes to the town stores: food spoils a quarter less.', pleases: 'elders', annoys: 'farmers' },
  feastDays: { name: 'Feast days', effect: 'A feast every season (30 food): nobody waits for a festival.', pleases: 'farmers', annoys: 'elders' },
  openGates: { name: 'Open gates', effect: 'Newcomers are welcome: settlers come 30% more often.', pleases: 'merchants', annoys: 'guards' },
  charters: { name: 'Town charters', effect: 'The joined towns keep more of their own: +10 loyalty, but they send a quarter less.', pleases: 'elders', annoys: 'merchants' },
};
export const DECREE_IDS = Object.keys(DECREES) as DecreeId[];

// ── The sea (Sail and print) ─────────────────────────────────────────────────
// Ships sail from the harbour each season with a cargo of wares or cloth (`cargo` a ship) and come home
// with `coin` a ship: far better than the market's 8 coin for 10 wares. Coastal trade is safe and modest;
// a far voyage pays well and may bring back a master craftsman, but storms take ships.

export const VOYAGES = {
  coast: { name: 'Coastal trade', cargo: 20, coin: 40, note: 'Up and down the coast: steady, and seldom a ship lost.' },
  far: { name: 'A far voyage', cargo: 40, coin: 110, note: 'Beyond the sea: rich, and sometimes a master craftsman comes home with the crew. Storms take more ships.' },
} as const;

/** Places a canal can reach: along the river, or out on the marsh. */
export const CANAL_PLACES = ['ashby', 'millbrook', 'fenwick', 'meadow', 'saltflats'];

/** Where River Bend sits on the board. */
export const HOME_AT: [number, number] = [480, 330];
