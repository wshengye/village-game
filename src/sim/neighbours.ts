// The town's groups, and the neighbours on the region map: rival nations, free villages and land.
// Names, personalities and where each sits on the painted board. Numbers for how they behave are in
// balance.ts (the "Town and neighbours" part). These are first proposals: change anything.

import type { Good, GroupId, Stock } from './types';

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
}

export const RIVALS: Record<string, RivalDef> = {
  thornford: {
    name: 'Thornford', people: 'the Thornford clan', arrives: { stage: 3 }, size: 140, greed: 0.12, charm: 4, colour: '#c4583a',
    personality: 'The neighbour across the river: a clan much like yours. They compete for meadows and settlers, and could become close friends.',
    at: [700, 215],
  },
  saltmouth: {
    name: 'Saltmouth', people: 'the Saltmouth traders', arrives: { stage: 3, age: 2 }, size: 220, greed: 0.05, charm: 6, colour: '#3f7fb0',
    personality: 'The river traders downstream at the coast: rich, and all about deals. They lend money, sell anything, and buy loyalty.',
    at: [905, 390],
  },
  crags: {
    name: 'the Crag clans', people: 'the hill clans', arrives: { stage: 3, age: 3 }, size: 90, greed: 0.2, charm: 2, colour: '#7d6a9e',
    personality: 'The hill clans beyond the north pass: proud land-grabbers who raid when they’re hungry. They respect strength and keep their word.',
    at: [470, 62],
  },
};

// ── Free villages ────────────────────────────────────────────────────────────
// Hamlets around the valley that belong to nobody. Each leans towards one nation or another; help,
// fair trade, marriages and festivals win them over. At 70 they look to you: gifts twice a year, and
// their young people marry into River Bend. (Joining as a town comes with the capital, M5.)

export interface VillageDef {
  name: string;
  where: string;
  size: number;
  /** What they send when they look to you, each spring and autumn. */
  sends: Partial<Record<'food' | 'wood' | Good, number>>;
  at: [number, number];
}

export const VILLAGES: Record<string, VillageDef> = {
  ashby: { name: 'Ashby', where: 'in the west forest', size: 40, sends: { wood: 80 }, at: [165, 255] },
  fenwick: { name: 'Fenwick', where: 'out on the marsh', size: 30, sends: { food: 120 }, at: [400, 560] },
  highcroft: { name: 'Highcroft', where: 'up in the highlands', size: 35, sends: { ore: 15, cloth: 10 }, at: [255, 105] },
  millbrook: { name: 'Millbrook', where: 'downriver to the east', size: 50, sends: { food: 100, wares: 10 }, at: [745, 505] },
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

/** Where River Bend sits on the board. */
export const HOME_AT: [number, number] = [480, 330];
