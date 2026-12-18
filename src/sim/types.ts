// The shape of a saved game. Everything is plain data so a game can be saved, loaded and replayed.

import type { SeasonIndex } from './balance';

export type Craft = 'wood' | 'farm' | 'fish' | 'gather' | 'hunt';
export type Temperament = 'Steady' | 'Ambitious' | 'Cautious' | 'Proud' | 'Generous' | 'Restless';
export type Weather = 'mild' | 'normal' | 'hard';
export type Phase = 'plan' | 'watch' | 'results' | 'yearEnd' | 'over';

export interface Person {
  id: number;
  name: string;
  sex: 'm' | 'f';
  age: number;
  /** Days left ill; 0 = well. */
  ill: number;
  /** Their husband or wife, if married. */
  spouse?: number;
}

/** One order per head per season. Orders carry over. */
export type Order =
  | { kind: 'work' }
  | { kind: 'build'; building: number }
  | { kind: 'help'; family: string }
  | { kind: 'rest' };

export interface Family {
  id: string;
  /** "Ashford": shown as "the Ashfords". */
  name: string;
  craft: Craft;
  /** 1–5 in their craft. */
  skill: number;
  temperament: Temperament;
  headId: number;
  members: Person[];
  mood: number;
  trust: number;
  /** Building they sleep in (the longhouse until they have a hut). */
  home: number;
  order: Order | null;
  /** Colour on cards and name tags. */
  colour: string;
  joinedYear: number;
  /** Requests refused one after another (Proud heads remember). */
  refusals: number;
  /** The next hut was promised to them. */
  promisedHut?: boolean;
}

export type BuildingKind = 'longhouse' | 'hut' | 'pit' | 'field';
export interface Building {
  id: number;
  kind: BuildingKind;
  /** Which site in the valley it stands on (see world.ts). */
  site: number;
  /** Hand-days of work done, and wood paid in so far. */
  work: number;
  woodPaid: number;
  done: boolean;
  /** The family that lives there (huts). */
  owner: string | null;
}

export interface Field {
  /** Share of the high ground and of the low corner sown (0–1). */
  sownHigh: number;
  sownLow: number;
  /** Share of the summer tending done (0–1). */
  tended: number;
  /** Food waiting in the field when the harvest starts. */
  ripe: number;
  /** Share brought in (0–1). */
  harvested: number;
  /** The first frost has come; whatever was left is lost. */
  frosted: boolean;
  /** Share lost to the frost (0–1). */
  lost: number;
}

export type SeasonEvent =
  | { kind: 'flood'; day: number; days: number }
  | { kind: 'dry'; day: number; days: number }
  | { kind: 'frost'; day: number }
  | { kind: 'rats'; day: number }
  | { kind: 'storm'; day: number }
  | { kind: 'blizzard'; day: number; days: number }
  | { kind: 'cold'; day: number; days: number }
  | { kind: 'ill'; day: number; person: number };

/** Something worth telling: shown as it happens and summed up in the season's report. */
export interface Moment {
  day: number;
  title: string;
  /** Why it happened, in a sentence. */
  why: string;
  tone: 'good' | 'bad' | 'info';
  /** Bigger matters more: the report shows the biggest few. */
  weight: number;
  family?: string;
  /** Pause the watch for this one (big events). */
  stop?: boolean;
  /** For the tutorial coach: which kind of event this was. */
  /** The building it's about (when one is finished). */
  building?: number;
  tag?: string;
}

/** A warning from the elders' signs for the coming season (and a vaguer one further off). */
export interface Warning {
  season: SeasonIndex;
  predicts: Weather;
  text: string;
  /** How sure the elders are, 0–1. */
  sure: number;
  further: boolean;
}

export interface Choice {
  id: string;
  label: string;
  detail: string;
  food?: number;
  wood?: number;
}

export interface Request {
  id: number;
  /** The family asking, or null for outsiders (settlers). */
  from: string | null;
  who: string;
  kind: 'hut' | 'ox' | 'feast' | 'settlers' | 'rest' | 'share' | 'marriage' | 'craft' | 'tools';
  text: string;
  options: Choice[];
  answer: string | null;
  /** Kind-specific data (the settler family, the couple, …). */
  data?: Record<string, unknown>;
}

export type TradeId = 'ox' | 'axes' | 'nets' | 'goats' | 'salt';
export interface TradeOffer {
  id: TradeId;
  name: string;
  detail: string;
  food: number;
  wood: number;
  bought: boolean;
}

export type GiftId = 'master' | 'goats' | 'festival' | 'seed' | 'dogs' | 'almanac' | 'settlers';
export interface GiftOffer {
  id: GiftId;
  name: string;
  detail: string;
  /** For the travelling master: which family they teach. */
  family?: string;
}

export interface Perks {
  ox: boolean;
  axes: boolean;
  nets: boolean;
  goats: boolean;
  seed: boolean;
  dogs: boolean;
  almanac: boolean;
  /** A yearly festival at the start of this season. */
  festival: SeasonIndex | null;
  salt: boolean;
}

/** A promise made in answer to a request, checked later. */
export interface Promise {
  kind: 'ox';
  family: string;
  /** Season index (in the same year) by which it must be kept. */
  by: SeasonIndex;
  year: number;
}

export interface Ledger {
  food: Record<string, number>;
  wood: Record<string, number>;
}

export interface Reaction {
  family: string;
  text: string;
  mood: number;
  moodChange: number;
  trust: number;
}

export interface Report {
  year: number;
  season: SeasonIndex;
  weather: Weather;
  food: [number, number];
  wood: [number, number];
  people: [number, number];
  ledger: Ledger;
  moments: Moment[];
  reactions: Reaction[];
  field: Field;
  headline: string;
}

export interface GameState {
  version: 1;
  seed: number;
  /** Random number state, so a game replays the same way. */
  rng: number;
  year: number;
  season: SeasonIndex;
  phase: Phase;
  /** Day of the season (0–30) during the watch. */
  day: number;
  food: number;
  wood: number;
  families: Family[];
  buildings: Building[];
  field: Field;
  /** How many fields are farmed this year (new ones join at the start of spring). */
  fieldArea: number;
  /** This year's weather, drawn at the start of spring. Hidden: the player sees only the signs. */
  weather: Weather[];
  events: SeasonEvent[];
  warnings: Warning[];
  requests: Request[];
  trader: TradeOffer[] | null;
  promises: Promise[];
  perks: Perks;
  bell: boolean;
  uses: number;
  /** This season's moments so far. */
  log: Moment[];
  ledger: Ledger;
  /** What each family made this season (food, wood, hand-days of building or field work). */
  made: Record<string, { food: number; wood: number; work: number }>;
  /** Mood of each family when the season began, for the report. */
  moodAtStart: Record<string, number>;
  foodAtStart: number;
  woodAtStart: number;
  peopleAtStart: number;
  report: Report | null;
  gifts: GiftOffer[] | null;
  giftChosen: GiftId | null;
  /** Couples waiting for a free hut to found their own family. */
  couples: { a: number; b: number; fromA: string; fromB: string }[];
  stage: 'camp' | 'hamlet';
  chronicle: { year: number; season: SeasonIndex; text: string }[];
  nextId: number;
  tutorial: { on: boolean; seen: string[] };
  /** Families that have left or died out, for the chronicle. */
  gone: string[];
  /** Days the food or wood ran out this season (for reactions). */
  hungryDays: number;
  coldDays: number;
}
