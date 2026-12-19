// The shape of a saved game. Everything is plain data so a game can be saved, loaded and replayed.
// Crafts, buildings, goods and ages are ids into the tables in crafts.ts, structures.ts and ages.ts.

import type { SeasonIndex } from './balance';

/** A craft id from crafts.ts ('wood', 'farm', 'potter', 'engineer', …). */
export type Craft = string;
/** A building kind from structures.ts ('hut', 'granary', 'factory', …). */
export type BuildingKind = string;
/** Goods kept in the common store besides food and wood (see GOODS in ages.ts). */
export type Good = 'stone' | 'ore' | 'tools' | 'cloth' | 'wares' | 'coin' | 'coal';
/** Anything kept in store: food, wood and the goods. */
export type Stock = 'food' | 'wood' | Good;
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
  /** Mother and father (for the family tree). 0 means not known: someone who came from outside. */
  parents?: [number, number];
  /** The family they were born into, if not this one. */
  bornTo?: string;
  /** Away at a place of learning (no work), until this year. */
  schoolUntil?: number;
  /** Away at the library rather than the shrine school. */
  atLibrary?: boolean;
  atCollege?: boolean;
  /** Their own nature: when they head the family, it becomes the family's temperament. */
  temper?: Temperament;
  /** Caught this season's fever (ill with it now, or over it and safe from it until the season ends). */
  fever?: boolean;
  /** Their own job this season, when it isn't the family's order (on guard, building, helping, resting). Carries over. */
  job?: Order;
  /** Hurt standing up to trouble (dice.ts): a graze, a wound or a grave wound, healing day by day. */
  wound?: Wound;
  /** What left them a scar, once a grave wound healed: a little slower at work, +1 in a fight. */
  scar?: string;
  /** Dangers they've stood up to and lived through: each two make them a more seasoned hand in a fight (up to +3). */
  tested?: number;
}

/** How badly someone is hurt: 1 a graze (a few slow days), 2 a wound (off work), 3 grave (death saves each day until stable). */
export type WoundLevel = 1 | 2 | 3;
export interface Wound {
  level: WoundLevel;
  /** Days until healed (a grave wound only starts healing once it's stable). */
  days: number;
  /** What did it: "the raiders", "a wolf", "the fire". */
  what: string;
  /** Death saves so far (grave wounds): three passes and they pull through, three fails and they die. */
  pass?: number;
  fail?: number;
  stable?: boolean;
}

/** One bonus (or penalty) on a roll, in words: "+2 in their prime". */
export interface RollPart { label: string; n: number }
/** A d20 thrown: the die, the bonuses, what it needed. In a battle, their side's die and bonus too. */
export interface RollLine {
  die: number;
  bonus: number;
  dc: number;
  total: number;
  ok: boolean;
  theirDie?: number;
  theirBonus?: number;
}
/** Someone rolling to stay unhurt: their die and bonus against the danger, and how badly they were hurt (0 = not at all). */
export interface SaveRoll { person: number; name: string; die: number; bonus: number; dc: number; hurt: 0 | WoundLevel; died?: boolean }

/** The big rolls the player throws: raids, a battle, animals, a fire breaking out, a flood. */
export type CheckKind = 'raid' | 'battle' | 'wolves' | 'bear' | 'boars' | 'fire' | 'flood';
/** A big roll waiting to be thrown (the watch holds until it is). */
export interface Check {
  id: number;
  kind: CheckKind;
  day: number;
  title: string;
  /** What's happening, in a sentence. */
  why: string;
  /** What a pass means, in a few words: "to drive them off". */
  goal: string;
  parts: RollPart[];
  dc: number;
  /** A battle: their side's bonus (they roll too), and the rounds thrown so far. */
  them?: RollPart[];
  rounds?: { ourDie: number; theirDie: number; won: boolean }[];
  /** What the check is about: the raiders' band, the building on fire, the event. */
  data?: Record<string, number | string | null>;
}

/** Where a guard stands watch: over the herd (wolves), the field (boars), or the stores and homes (bears, raiders, fire). */
export type Post = 'herd' | 'field' | 'stores';

/** One order per head per season, for the whole family; any one person can be given their own job instead. Orders carry over. */
export type Order =
  | { kind: 'work' }
  | { kind: 'build'; building: number }
  | { kind: 'help'; family: string }
  | { kind: 'rest' }
  | { kind: 'guard'; post: Post };

/** How much everyone eats this season. */
export type Ration = 'lean' | 'full' | 'hearty';

/** What everyone does when trouble comes, decided at the council (see RULES in rules.ts). */
export interface Rules {
  /** Spring floods: carry on working, bring everyone in, or raise the banks. */
  flood: 'work' | 'inside' | 'banks';
  /** Winter blizzards: carry on, or bring everyone in. */
  blizzard: 'work' | 'inside';
  /** The woodpile runs low in winter: keep every hearth lit, or share one fire in the longhouse. */
  woodLow: 'hearths' | 'longhouse';
  /** Wild animals come: leave them to the guards, or the hunters go after them. */
  animals: 'guards' | 'hunt';
  /** Raiders come: stand our ground, meet them on the path, hide inside, or close the gates. */
  raid: 'stand' | 'meet' | 'inside' | 'gates';
  /** A fire breaks out: all hands to it, or leave it to the bucket chain. */
  fire: 'all' | 'chain';
  /** The food runs out: go hungry, or slaughter animals from the herd. */
  hungry: 'starve' | 'herd';
  /** With a harbour: call in a ship when the food runs low, or don't. */
  ship: 'no' | 'call';
  /** Steam: what the hearths burn while there's coal: coal first (saves wood, makes smoke), or wood only. */
  hearths: 'coal' | 'wood';
  /** Steam: when the smoke hangs in a still spell, keep the works running or stop them till it clears. */
  smoke: 'run' | 'stop';
  /** With the railway: send for a relief train when the food runs low, or don't. */
  train: 'no' | 'call';
}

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
  /** Specialities the family has grown into (ids into SPECIALITIES in specialities.ts): one at skill 3, one at 5. */
  specs?: string[];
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
  /** Old saves only: share of the fields resting this year. Crops and fallow are per field now (`sown`). */
  fallow?: number;
  /** This year's fields as sown in spring: which field, what crop, and whether it's new ground. */
  sown?: { site: number; crop: Crop; fresh: boolean }[];
  /** Cloth (flax) waiting in the field at harvest. */
  ripeCloth?: number;
  /** Share of the ripe harvest that's turnips (the frost can't hurt them); 1 after the frost if turnips are still in the ground. */
  hardy?: number;
  /** Hand-days to bring the whole harvest in (set when autumn starts). */
  harvestWork?: number;
  /** Share brought in when the first frost came. */
  cutAtFrost?: number;
}

/** What a field grows this year (see CROPS in fields.ts). */
export type Crop = 'grain' | 'beans' | 'turnips' | 'flax' | 'fallow';

/** One cleared field: where it is, how good its soil is, and what it grows. */
export interface Plot {
  /** Its place in FIELD_SITES (0 is the river field). */
  site: number;
  /** Soil in good heart, 0–1. */
  soil: number;
  /** This year's crop (chosen in spring). */
  crop: Crop;
  /** Last year's crop (grain does better after beans or a fallow year). */
  last?: Crop;
  /** Never sown yet: new ground gives less its first year. */
  fresh?: boolean;
}

/** A season-end choice on the results screen (see CHOICES in choices.ts). */
export interface SeasonChoice {
  id: string;
  title: string;
  text: string;
  options: { id: string; label: string; detail: string }[];
  picked: string | null;
}

/** Something a season-end choice set going for a while: a better harvest, fewer fires, more fever. */
export interface Boon {
  id: string;
  name: string;
  /** What it does, in words. */
  text: string;
  good: boolean;
  /** The last season it lasts (season number, year × 4 + season). */
  until: number;
  fx: Partial<Record<BoonHook, number>>;
}
/** Where a boon applies: each is a multiplier, 1 + the sum of the boons' values. */
export type BoonHook = 'yield' | 'work' | 'wood' | 'spoil' | 'fire' | 'fever' | 'animals' | 'milk' | 'herd' | 'smoke' | 'works';

export type SeasonEvent =
  | { kind: 'flood'; day: number; days: number }
  | { kind: 'dry'; day: number; days: number }
  | { kind: 'frost'; day: number }
  | { kind: 'rats'; day: number }
  | { kind: 'storm'; day: number }
  | { kind: 'blizzard'; day: number; days: number }
  | { kind: 'cold'; day: number; days: number }
  | { kind: 'ill'; day: number; person: number }
  | { kind: 'wolves'; day: number; days: number; harm?: number }
  | { kind: 'bear'; day: number }
  | { kind: 'boars'; day: number; days: number; harm?: number }
  | { kind: 'fever'; day: number }
  | { kind: 'fire'; day: number; building: number }
  | { kind: 'raid'; day: number; size: number; from: RaidPath }
  | { kind: 'battle'; day: number }
  | { kind: 'smog'; day: number; days: number };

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
  /** The die thrown for it, when a roll decided it, and anyone who rolled to stay unhurt. */
  roll?: RollLine;
  saves?: SaveRoll[];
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
  kind?: 'weather' | 'animals' | 'raiders' | 'fever' | 'fire' | 'claim' | 'smoke';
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
  | 'fallow' | 'school' | 'loan' | 'chief' | 'ultimatum' | 'speciality';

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

/** Someone who has died or left the valley, kept for the family tree and the chronicle. */
export interface PastPerson {
  id: number;
  name: string;
  sex: 'm' | 'f';
  family: string;
  born: number;
  /** The year they died, or left. Before the valley (remembered kin of the founders) it's 0 or less. */
  died: number;
  /** How old they were then. */
  age?: number;
  parents?: [number, number];
  spouse?: number;
  /** The family they were born into, if not `family`. */
  bornTo?: string;
  /** How they died, to follow "died aged 70,": "of old age", "of wounds from the raiders", "lost on the river". */
  cause?: string;
  /** They didn't die here: they left River Bend, for this place ("the Cindermoor mills", "Thornford"). */
  left?: string;
}

/** Every family that has ever been part of River Bend, kept after it's gone (chronicle.ts). */
export interface FamilyEntry {
  name: string;
  colour: string;
  craft?: Craft;
  /** The year it came or was founded, and the year it ended. */
  from: number;
  to?: number;
  /** How it ended: "died out", "went over to Thornford", "live on in the Mercers". */
  how?: string;
  /** One of the three families who came over the hills in year one. */
  founder?: boolean;
}

/** One of River Bend's records: how much, when, and who or what (chronicle.ts). */
export interface RecordEntry { n: number; year: number; season: SeasonIndex; what?: string }
export type RecordId = 'people' | 'families' | 'harvest' | 'coin' | 'hungry' | 'cold' | 'bigFamily';

/** River Bend at the end of each year, for the chronicle's chart and its year headings. */
export interface YearRow { year: number; people: number; families: number; age: number; stage: number; food: number; coin: number }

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
  /** How much work the fields take this year, in "river fields" (bigger with ploughs; crops differ). */
  fieldArea: number;
  /** The cleared fields, each with its own soil and crop. */
  plots: Plot[];
  /** Average soil over the fields, 0–1 (Village stage on): farming year after year wears it down. */
  soil: number;
  herd: Herd;
  /** Crafts the village has had: the craft book. */
  known: Craft[];
  /** Crafts whose finding the player has been shown (the craft tree's fanfare); the rest are still to reveal. */
  revealed: Craft[];
  /** This year's weather, drawn at the start of spring. Hidden: the player sees only the signs. */
  weather: Weather[];
  events: SeasonEvent[];
  warnings: Warning[];
  requests: Request[];
  trader: TradeOffer[] | null;
  promises: Promise[];
  perks: Perks;
  /** Everyone is inside (the rules called them in). */
  bell: boolean;
  /** Old saves only: emergency orders left (the rules took their place). */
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
  /** One line for each thing worth remembering. `kind` marks a season-end choice's line (chronicle.ts sorts the rest by their words). */
  chronicle: { year: number; season: SeasonIndex; text: string; kind?: 'choice' }[];
  /** Big rolls waiting for the player to throw them (dice.ts), oldest first. */
  checks: Check[];
  nextCheck: number;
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
  /** Old saves only: the farmers' old "rest a field" request. Fallow is a crop now. */
  restField: boolean;
  /** Buildings on fire right now, since which day, and whether everyone is fighting it. */
  burning: { building: number; since: number; fought?: boolean; lost?: boolean }[];
  raiders: Raiders;

  // ── Town and neighbours (from the town stage) ──
  /** The share of what's made that goes to the common store as tax, 0–1 (the camp's share until the town stage). */
  tax: number;
  /** The tax chosen at the council for the coming season (takes effect when it begins). */
  taxPlan: number;
  /** Each group's grudge (refused demands) and seasons of trouble left. */
  groups: Record<GroupId, { grudge: number; trouble: number }>;
  /** The guards are paid every season (a group's demand). */
  guardsPaid: boolean;
  /** Market day at the council: prices in coin a lot, and lots bought (+) or sold (−). Null without a market. */
  market: Market | null;
  /** Money owed, and the season until which nobody will lend (after a debt went unpaid). */
  loans: Loan[];
  borrow: number;
  noCreditUntil: number;
  /** The region map, once the scouts have met the neighbours (town stage). */
  region: Region | null;

  // ── Capital and nation ──
  /** River Bend's chief (from the town stage): who, from which family, and since when. */
  chief: { person: number; family: string; since: number } | null;
  /** The great hall's decrees in force (the capital). */
  decrees: DecreeId[];

  // ── Sail and print ──
  /** Ships at the harbour, whether one is being built this season, and how many sail on each voyage. */
  ships: number;
  shipPlan: boolean;
  voyages: { coast: number; far: number };

  // ── Plan ahead ──
  /** What everyone does when trouble comes. Carries over. */
  rules: Rules;
  /** How much everyone eats this season. Carries over. */
  rations: Ration;
  /** Animals to slaughter for meat when the season begins. */
  slaughter: { goats: number; sheep: number; oxen: number };
  /** This season's closing choice (results screen), and when each choice was last offered (season number). */
  choice: SeasonChoice | null;
  choicesSeen: Record<string, number>;
  /** What earlier choices set going. */
  boons: Boon[];

  // ── Steam ──
  /** The smoke over the town, 0–100 (steam.ts): from the works and the coal fires; it sours moods, spreads sickness and tires the soil. */
  smoke: number;

  // ── The chronicle and the family tree (chronicle.ts) ──
  /** Every family there has ever been, by id. */
  register: Record<string, FamilyEntry>;
  /** River Bend's records. */
  records: Partial<Record<RecordId, RecordEntry>>;
  /** Each year's end, from when the chronicle began keeping them. */
  years: YearRow[];
  /** Weddings in River Bend, all told. */
  weddings: number;
  /** The people who came over the hills in year one. */
  founders: number[];
}

/** What a joined town can work at. */
export type TownGood = 'food' | 'wood' | 'stone' | 'ore' | 'cloth' | 'wares';
export type DecreeId = 'marketPeace' | 'levy' | 'grainLaw' | 'feastDays' | 'openGates' | 'charters';

/** A treaty with a rival: a trade deal (2 lots a season at the plain price) or a peace pact. */
export interface Treaty {
  with: string;
  kind: 'buy' | 'sell' | 'pact';
  good?: Stock;
  /** The season number it lasts until. */
  until: number;
}

/** A war at the end of this season, after an ultimatum was refused: who, and over what. */
export interface War {
  with: string;
  /** The land in dispute, or null when they wanted payment. */
  plot: string | null;
  /** What they demanded instead of land. */
  demand?: Cost;
}

/** The town's groups: families sharing a kind of work, and the elders. */
export type GroupId = 'farmers' | 'merchants' | 'guards' | 'elders';

export interface Market {
  prices: Partial<Record<Stock, number>>;
  /** Lots ordered: + to buy, − to sell. */
  orders: Partial<Record<Stock, number>>;
  /** Why the market is shut this season (snow on the roads, the river in flood), if it is. */
  closed: string | null;
}

export interface Loan {
  from: string;
  /** Coin owed, and the season number (year × 4 + season) it must be paid by. */
  owed: number;
  due: number;
}

/** Neighbours: rival nations, free villages and land, on the region map. */
export interface Region {
  rivals: Rival[];
  villages: FreeVillage[];
  plots: LandPlot[];
  /** Envoys planned this season (sent when it begins). */
  envoys: Envoy[];
  /** Families who went out to hold a piece of land. */
  outposts: Outpost[];
  /** Places joined to River Bend by a road, and the road being built this season. */
  roads: string[];
  roadPlan: string | null;
  /** Roads widened into canals (Sail and print), and the one being dug this season. */
  canals: string[];
  canalPlan: string | null;
  treaties: Treaty[];
  /** A war to be settled at the end of this season. */
  war: War | null;
}

export interface Rival {
  id: string;
  people: number;
  /** How well fed they are, 0–1. */
  food: number;
  mood: number;
  /** −100 hostile … 100 allied. */
  relations: number;
  /** Year they were met. */
  met: number;
  /** Land they mean to claim next season (the scouts saw them marking it out). */
  eyeing: string | null;
  /** Seasons in a row they've been hostile, and the season number a truce lasts until. */
  hostile: number;
  truceUntil: number;
}

export interface FreeVillage {
  id: string;
  people: number;
  /** How far it leans towards each nation, 0–100 ('us' is River Bend). */
  lean: Record<string, number>;
  /** Who it looks to now (70 or more), once it has said so, and since which season (for River Bend). */
  looksTo: string | null;
  friendSince?: number;
  /** When it last asked to join (season number). */
  asked?: number;
  /** Joined River Bend as one of its towns: since when, how loyal (0–100), and what it works at. */
  joined?: number;
  loyalty?: number;
  focus?: TownGood;
}

export interface LandPlot {
  id: string;
  /** 'us', a rival's id, or null while nobody holds it. */
  owner: string | null;
}

export type EnvoyAction = 'gift' | 'trade' | 'marriage' | 'festival' | 'outpost' | 'warn' | 'buy' | 'sell' | 'pact';

export interface Envoy {
  /** A rival, a free village or a piece of land. */
  to: string;
  action: EnvoyAction;
  /** Who goes: the family founding an outpost, or the young person marrying out. */
  family?: string;
  person?: number;
}

export interface Outpost {
  plot: string;
  family: Family;
  since: number;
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
