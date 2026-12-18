// The shape of a saved game. Everything is plain data so a game can be saved, loaded and replayed.
// Crafts, buildings, goods and ages are ids into the tables in crafts.ts, structures.ts and ages.ts.

import type { SeasonIndex } from './balance';

/** A craft id from crafts.ts ('wood', 'farm', 'potter', 'engineer', …). */
export type Craft = string;
/** A building kind from structures.ts ('hut', 'granary', 'factory', …). */
export type BuildingKind = string;
/** Goods kept in the common store besides food and wood (see GOODS in ages.ts). */
export type Good = 'stone' | 'ore' | 'tools' | 'cloth' | 'wares' | 'coin' | 'coal';
/** Anything that can be paid: food, wood or a good. */
export type Cost = Partial<Record<'food' | 'wood' | Good, number>>;

export type Temperament = 'Steady' | 'Ambitious' | 'Cautious' | 'Proud' | 'Generous' | 'Restless';
export type Weather = 'mild' | 'normal' | 'hard';
export type Phase = 'plan' | 'watch' | 'results' | 'yearEnd' | 'over';
/** Camp → hamlet → village → town → capital (index into STAGES). */
export type Stage = 0 | 1 | 2 | 3 | 4;

export interface Person {
  id: number;
  name: string;
  sex: 'm' | 'f';
  age: number;
  /** Days left ill; 0 = well. */
  ill: number;
  /** Their husband or wife, if married. */
  spouse?: number;
  /** Mother and father, when born in the valley (for the family tree). */
  parents?: [number, number];
  /** The family they were born into, if not this one. */
  bornTo?: string;
  /** Away at a place of learning (no work), until this year. */
  schoolUntil?: number;
  /** Their own nature: when they head the family, it becomes the family's temperament. */
  temper?: Temperament;
  /** Caught this season's fever (ill with it now, or over it and safe from it until the season ends). */
  fever?: boolean;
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
  /** Seasons of steady work since the last skill gain (practice makes masters). */
  practice: number;
  temperament: Temperament;
  headId: number;
  members: Person[];
  mood: number;
  trust: number;
  /** Building they sleep in (the longhouse until they have a home). */
  home: number;
  order: Order | null;
  /** Colour on cards and name tags. */
  colour: string;
  joinedYear: number;
  /** Requests refused one after another (Proud heads remember). */
  refusals: number;
  /** The next home was promised to them. */
  promisedHut?: boolean;
  /** A grudge from a swayed heir choice or a refused match: lowers trust recovery. */
  grudge?: number;
  /** Seasons of work in a row without a rest (a village family gets worn out). */
  worked?: number;
}

export interface Building {
  id: number;
  kind: BuildingKind;
  /** Which plot in the valley it stands on (see PLOTS in world.ts), or -1 for the longhouse. */
  site: number;
  /** Hand-days of work done so far, and what's been paid in. */
  work: number;
  paid: Cost;
  done: boolean;
  /** The family that lives there (homes); for homes holding several families, the first. */
  owner: string | null;
  /** Burned or wrecked: needs rebuilding (work and half the cost again). */
  ruined?: boolean;
  /** Year it was finished. */
  built?: number;
}

export interface Field {
  /** Share of the high ground and of the low corner sown (0–1). */
  sownHigh: number;
  sownLow: number;
  /** Share of the summer tending done (0–1). */
  tended: number;
  /** Share of this year's land that is freshly broken ground, sown for the first time (0–1). */
  fresh?: number;
  /** Food waiting in the field when the harvest starts. */
  ripe: number;
  /** Share brought in (0–1). */
  harvested: number;
  /** The first frost has come; whatever was left is lost. */
  frosted: boolean;
  /** Share lost to the frost (0–1). */
  lost: number;
  /** Share of the ripe crop trampled or eaten (boars, birds), 0–1. */
  trampled: number;
  /** Share of the fields resting this year (fallow), 0–1. */
  fallow?: number;
}

export type SeasonEvent =
  | { kind: 'flood'; day: number; days: number }
  | { kind: 'dry'; day: number; days: number }
  | { kind: 'frost'; day: number }
  | { kind: 'rats'; day: number }
  | { kind: 'storm'; day: number }
  | { kind: 'blizzard'; day: number; days: number }
  | { kind: 'cold'; day: number; days: number }
  | { kind: 'ill'; day: number; person: number }
  | { kind: 'wolves'; day: number; days: number }
  | { kind: 'bear'; day: number }
  | { kind: 'boars'; day: number; days: number }
  | { kind: 'fever'; day: number }
  | { kind: 'fire'; day: number; building: number }
  | { kind: 'raid'; day: number; size: number; from: RaidPath };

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
  /** The building it's about (when one is finished or burns). */
  building?: number;
  /** Which kind of event this was (for the coach, reactions and drawing). */
  tag?: string;
}

/** A warning for the coming season (and a vaguer one further off): the elders' signs, scouts' reports, tracks. */
export interface Warning {
  season: SeasonIndex;
  predicts: Weather;
  text: string;
  /** How sure the elders are, 0–1. */
  sure: number;
  further: boolean;
  /** Not weather: animals, raiders, fever, fire. */
  kind?: 'weather' | 'animals' | 'raiders' | 'fever' | 'fire';
}

export interface Choice {
  id: string;
  label: string;
  detail: string;
  cost?: Cost;
}

export type RequestKind =
  | 'hut' | 'ox' | 'feast' | 'settlers' | 'rest' | 'share' | 'marriage' | 'craft' | 'tools'
  | 'heir' | 'match' | 'breakthrough' | 'tribute' | 'help' | 'join' | 'mayor' | 'group' | 'takeUp'
  | 'fallow' | 'school';

export interface Request {
  id: number;
  /** The family asking, or null for outsiders (settlers, neighbours). */
  from: string | null;
  who: string;
  kind: RequestKind;
  text: string;
  options: Choice[];
  answer: string | null;
  /** Kind-specific data (the settler family, the couple, …). */
  data?: Record<string, unknown>;
}

export interface TradeOffer {
  /** Id into TRADE in content.ts. */
  id: string;
  name: string;
  detail: string;
  cost: Cost;
  gives?: Cost;
  bought: boolean;
}

export type GiftId = 'master' | 'goats' | 'festival' | 'seed' | 'dogs' | 'almanac' | 'settlers' | 'teacher' | 'breed' | 'map';
export interface GiftOffer {
  id: GiftId;
  name: string;
  detail: string;
  /** For the travelling master: which family they teach. For a teacher: the craft. */
  family?: string;
  craft?: Craft;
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
  /** Hardy breed: herds survive hard winters and wolves better. */
  breed: boolean;
}

/** A promise made in answer to a request, checked later. */
export interface Promise {
  kind: 'ox';
  family: string;
  /** Season index (in the same year) by which it must be kept. */
  by: SeasonIndex;
  year: number;
}

/** Where each good came from and went to this season: good → source → amount. */
export type Ledger = Record<string, Record<string, number>>;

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
  /** Other goods: [start, end]. */
  goods: Partial<Record<Good, [number, number]>>;
  ledger: Ledger;
  moments: Moment[];
  reactions: Reaction[];
  field: Field;
  headline: string;
}

/** The village's herd: goats and sheep (herders), oxen (bought). */
export interface Herd {
  goats: number;
  sheep: number;
  oxen: number;
}

/** Someone who has died, kept for the family tree and the chronicle. */
export interface PastPerson {
  id: number;
  name: string;
  sex: 'm' | 'f';
  family: string;
  born: number;
  died: number;
  parents?: [number, number];
  spouse?: number;
}

export interface GameState {
  version: number;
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
  goods: Record<Good, number>;
  /** 0 Hearth … 6 Steam (see AGES). */
  age: number;
  stage: Stage;
  families: Family[];
  buildings: Building[];
  field: Field;
  /** How much land is farmed this year, in "river fields" (bigger with ploughs). */
  fieldArea: number;
  /** Soil in good heart, 0–1 (Village stage on): farming year after year wears it down. */
  soil: number;
  herd: Herd;
  /** Crafts the village has had: the craft book. */
  known: Craft[];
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
  /** Emergency orders active right now (banks raised, all hands to the fire, …). */
  active: string[];
  /** This season's moments so far. */
  log: Moment[];
  ledger: Ledger;
  /** What each family made this season (food, wood, goods, hand-days of building or field work). */
  made: Record<string, { food: number; wood: number; work: number; goods?: Partial<Record<Good, number>> }>;
  /** Mood of each family when the season began, for the report. */
  moodAtStart: Record<string, number>;
  foodAtStart: number;
  woodAtStart: number;
  goodsAtStart: Record<Good, number>;
  peopleAtStart: number;
  report: Report | null;
  gifts: GiftOffer[] | null;
  giftChosen: GiftId | null;
  /** Couples waiting for a free home to found their own family. */
  couples: { a: number; b: number; fromA: string; fromB: string }[];
  chronicle: { year: number; season: SeasonIndex; text: string }[];
  nextId: number;
  tutorial: { on: boolean; seen: string[] };
  /** Families that have left or died out, for the chronicle. */
  gone: string[];
  /** People who have died, for the family tree. */
  past: PastPerson[];
  /** Days the food or wood ran out this season (for reactions). */
  hungryDays: number;
  coldDays: number;
  /** Year × 4 + season when a match was last suggested (one a season). */
  matchAsked: number;
  /** First-time tips already shown for new systems (spoilage, animals, new ages…). */
  tips: string[];
  /** Trouble decided when the season is planned (so warnings can come first): animals, fever, fire, raiders. */
  coming: Threat[];

  // ── Village life (from the village stage) ──
  /** Year × 4 + season of the last festival or feast. */
  lastFestival: number;
  /** One field rests this year (answered in spring, used when the season begins). */
  restField: boolean;
  /** Buildings on fire right now, since which day, and whether everyone is fighting it. */
  burning: { building: number; since: number; fought?: boolean }[];
  raiders: Raiders;
}

/** Trouble on its way this season. */
export interface Threat {
  kind: 'wolves' | 'bear' | 'boars' | 'raid' | 'fever' | 'fire';
  /** Did anyone see the signs? */
  warned: boolean;
  /** Raiders: how many, and which way they come. */
  size?: number;
  from?: RaidPath;
}

/** The ways raiders come into the valley (see RAID_PATHS in world.ts). */
export type RaidPath = 'pass' | 'river' | 'marsh';

/** What River Bend knows of the raiders. */
export interface Raiders {
  /** Times they were paid off, times they came. */
  paid: number;
  came: number;
  /** A band settled down as a family (raids come half as often after). */
  settled: boolean;
  /** A camp the scouts found: the season they'll come. */
  next: { year: number; season: SeasonIndex; size: number; from: RaidPath; warned: boolean } | null;
}
