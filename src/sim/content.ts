// Words and people: the founding families, settlers, the elders' signs, the trader's goods, the gifts,
// and the first year's story. Edit names and lines freely; the numbers live in balance.ts,
// the crafts in crafts.ts and the buildings in structures.ts.

import type { Cost, Craft, Family, GiftId, GiftOffer, Herd, Perks, Person, SeasonEvent, Temperament, Weather } from './types';
import type { SeasonIndex } from './balance';

/** What the farmers' order means in each season. */
export const FIELD_WORK = ['Sow the field', 'Tend the field', 'Reap the field', 'Nothing to farm'] as const;

export const TEMPERAMENTS: Record<Temperament, string> = {
  Steady: 'asks for little; slow to anger, slow to cheer',
  Ambitious: 'wants better homes, fields and matches',
  Cautious: 'wants full stores; frets in bad seasons',
  Proud: 'takes refusals badly and remembers them',
  Generous: 'shares in hard times; well liked',
  Restless: 'wants new land and new work',
};

/** One person in a family on its way in. `mother` and `father` name others in the seed, or its remembered dead. */
type Seed = Omit<Person, 'id' | 'ill'> & { head?: boolean; spouseOfHead?: boolean; mother?: string; father?: string };
/** Kin who died before the family came, kept for the family tree. `died` is how many years before they came. */
export interface Remembered { name: string; sex: 'm' | 'f'; age: number; died: number; /** "of a fever", "lost on the river" */ cause: string; spouseOf?: string; mother?: string; father?: string }
export const TEMPERAMENT_IDS = Object.keys(TEMPERAMENTS) as Temperament[];
export interface FamilySeed {
  id: string; name: string; craft: Craft; skill: number; temperament: Temperament; colour: string; people: Seed[];
  remembered?: Remembered[];
}

/**
 * The three founding families. 14 people, and the kin they lost before they came (for the family tree):
 * Bram Ashford's mother Gerda; the Furrows' eldest son Garth and his wife Mae, whose daughter Nell they raise;
 * and the Reeds' Aldo (Maud's husband) and Hild (Oswin's wife).
 */
export const FOUNDERS: FamilySeed[] = [
  {
    id: 'ashford', name: 'Ashford', craft: 'wood', skill: 3, temperament: 'Steady', colour: '#d9702e',
    people: [
      { name: 'Bram', sex: 'm', age: 41, head: true, mother: 'Gerda', father: 'Old Hal' },
      { name: 'Elin', sex: 'f', age: 39, spouseOfHead: true },
      { name: 'Cole', sex: 'm', age: 17, mother: 'Elin', father: 'Bram' },
      { name: 'Old Hal', sex: 'm', age: 67 },
      { name: 'Pip', sex: 'm', age: 8, mother: 'Elin', father: 'Bram' },
    ],
    remembered: [{ name: 'Gerda', sex: 'f', age: 58, died: 9, cause: 'of a winter fever', spouseOf: 'Old Hal' }],
  },
  {
    id: 'furrow', name: 'Furrow', craft: 'farm', skill: 3, temperament: 'Ambitious', colour: '#c9b04a',
    people: [
      { name: 'Wen', sex: 'm', age: 62, head: true },
      { name: 'Ada', sex: 'f', age: 57, spouseOfHead: true },
      { name: 'Tam', sex: 'm', age: 19, mother: 'Ada', father: 'Wen' },
      { name: 'Liss', sex: 'f', age: 13, mother: 'Ada', father: 'Wen' },
      { name: 'Nell', sex: 'f', age: 6, mother: 'Mae', father: 'Garth' },
    ],
    remembered: [
      { name: 'Garth', sex: 'm', age: 31, died: 3, cause: 'of the coughing sickness', mother: 'Ada', father: 'Wen' },
      { name: 'Mae', sex: 'f', age: 28, died: 3, cause: 'of the coughing sickness', spouseOf: 'Garth' },
    ],
  },
  {
    id: 'reed', name: 'Reed', craft: 'fish', skill: 3, temperament: 'Generous', colour: '#5b97c4',
    people: [
      { name: 'Oswin', sex: 'm', age: 38, head: true, mother: 'Maud', father: 'Aldo' },
      { name: 'Maud', sex: 'f', age: 71 },
      { name: 'Rosa', sex: 'f', age: 18, mother: 'Hild', father: 'Oswin' },
      { name: 'Ivo', sex: 'm', age: 15, mother: 'Hild', father: 'Oswin' },
    ],
    remembered: [
      { name: 'Aldo', sex: 'm', age: 57, died: 16, cause: 'lost on the river', spouseOf: 'Maud' },
      { name: 'Hild', sex: 'f', age: 33, died: 5, cause: 'of a fever', spouseOf: 'Oswin' },
    ],
  },
];

/** Settler families who may ask to join. The first is the year-one gatherers. */
export const SETTLERS: FamilySeed[] = [
  {
    id: 'garrow', name: 'Garrow', craft: 'gather', skill: 3, temperament: 'Restless', colour: '#e889a3',
    people: [
      { name: 'Fenn', sex: 'm', age: 33, head: true },
      { name: 'Juna', sex: 'f', age: 30, spouseOfHead: true },
      { name: 'Bo', sex: 'm', age: 4 },
    ],
  },
  {
    id: 'hollin', name: 'Hollin', craft: 'hunt', skill: 3, temperament: 'Proud', colour: '#b0452c',
    people: [
      { name: 'Ralf', sex: 'm', age: 36, head: true },
      { name: 'Wynn', sex: 'f', age: 34, spouseOfHead: true },
      { name: 'Kit', sex: 'm', age: 16 },
      { name: 'Ebba', sex: 'f', age: 11 },
    ],
  },
  {
    id: 'thorne', name: 'Thorne', craft: 'wood', skill: 2, temperament: 'Cautious', colour: '#9c6b43',
    people: [
      { name: 'Edric', sex: 'm', age: 29, head: true },
      { name: 'Hild', sex: 'f', age: 27, spouseOfHead: true },
      { name: 'Wat', sex: 'm', age: 2 },
    ],
  },
  {
    id: 'brook', name: 'Brook', craft: 'fish', skill: 2, temperament: 'Steady', colour: '#86a8cf',
    people: [
      { name: 'Aldo', sex: 'm', age: 44, head: true },
      { name: 'Merry', sex: 'f', age: 40, spouseOfHead: true },
      { name: 'Jory', sex: 'm', age: 18 },
      { name: 'Tilda', sex: 'f', age: 14 },
    ],
  },
  {
    id: 'meadow', name: 'Meadow', craft: 'farm', skill: 2, temperament: 'Ambitious', colour: '#bfd96a',
    people: [
      { name: 'Gil', sex: 'm', age: 31, head: true },
      { name: 'Sabine', sex: 'f', age: 28, spouseOfHead: true },
      { name: 'Lark', sex: 'f', age: 7 },
    ],
  },
  {
    id: 'wright', name: 'Wright', craft: 'build', skill: 3, temperament: 'Proud', colour: '#a3794f',
    people: [
      { name: 'Godwin', sex: 'm', age: 38, head: true },
      { name: 'Aud', sex: 'f', age: 35, spouseOfHead: true },
      { name: 'Hew', sex: 'm', age: 17 },
      { name: 'Mae', sex: 'f', age: 15 },
      { name: 'Tib', sex: 'm', age: 9 },
    ],
  },
  {
    id: 'delve', name: 'Delve', craft: 'miner', skill: 3, temperament: 'Steady', colour: '#6f7480',
    people: [
      { name: 'Orm', sex: 'm', age: 42, head: true },
      { name: 'Gunna', sex: 'f', age: 40, spouseOfHead: true },
      { name: 'Sten', sex: 'm', age: 19 },
      { name: 'Hulda', sex: 'f', age: 16 },
    ],
  },
];

/** Surnames for new families: couples founding their own, and settlers off the road. */
export const SURNAMES = [
  'Croft', 'Weir', 'Holt', 'Sedge', 'Barrow', 'Coppice', 'Fold', 'Wold', 'Banks', 'Marsh', 'Hythe', 'Lea',
  'Alder', 'Burnet', 'Cotter', 'Dene', 'Fallow', 'Gorse', 'Hazeldine', 'Ings', 'Kettle', 'Linden', 'Mire', 'Nettles',
  'Osier', 'Pike', 'Quarrel', 'Rook', 'Sallow', 'Teasel', 'Underhill', 'Vetch', 'Withy', 'Yarrow', 'Ashdown', 'Bracken',
  'Cress', 'Dunmore', 'Elder', 'Fern', 'Grange', 'Heath', 'Ivyleaf', 'Knoll', 'Larch', 'Moss', 'Nook', 'Oakes',
];
/** Colours for new families' cards and name tags. */
export const FAMILY_COLOURS = ['#4b5a8a', '#6b4f7a', '#8a3b3b', '#2d5a36', '#c05a4a', '#3f7f7a', '#9a7b2f', '#7a4a6b', '#5a7a3a', '#b0603a', '#406a9a', '#8a6a5a'];

/** Names for babies, settlers and new heads. */
export const NAMES = {
  m: ['Alder', 'Ben', 'Corin', 'Dunn', 'Eamon', 'Finch', 'Gareth', 'Hob', 'Jem', 'Leof', 'Milo', 'Ned', 'Osric', 'Piers', 'Rowan', 'Sim', 'Tobin', 'Wil',
    'Abel', 'Bertram', 'Cuthbert', 'Dag', 'Egbert', 'Fulk', 'Garth', 'Hamon', 'Ingram', 'Lambert', 'Merrick', 'Noll', 'Odo', 'Ranulf', 'Swain', 'Tybalt', 'Ulric', 'Walt'],
  f: ['Agnes', 'Bryony', 'Cora', 'Dilly', 'Edith', 'Fern', 'Greta', 'Hazel', 'Isolde', 'Jenna', 'Kat', 'Mabel', 'Nan', 'Orla', 'Poppy', 'Sorrel', 'Tess', 'Wren',
    'Alys', 'Beatrix', 'Cicely', 'Dulcie', 'Emmot', 'Frideswide', 'Gwen', 'Hawise', 'Ida', 'Joan', 'Lettice', 'Margery', 'Nesta', 'Oriel', 'Petronel', 'Rohese', 'Sibyl', 'Ysolde'],
};

// ── The elders' signs ─────────────────────────────────────────────────────────

/** What the elders say for each season and what it foretells. */
export const SIGNS: Record<SeasonIndex, Record<Weather, string[]>> = {
  0: {
    mild: ['Little snow lay on the hills this year: the river should keep to its banks.'],
    normal: ['The river is high with meltwater: the low corner of the field may flood.'],
    hard: ['The snow on the hills is deep and late: the river will run high and wide, and stay up for days.'],
  },
  1: {
    mild: ['Plenty of spring rain and the elder is in full flower: a kind summer.'],
    normal: ['The swallows came back on time: an ordinary summer.'],
    hard: ['The oak leaves are small and the frogs are quiet: a dry summer.'],
  },
  2: {
    mild: ['The rowan berries are few: a long, gentle autumn. The frost should come late.'],
    normal: ['The elders expect the first frost around the 22nd day of autumn.'],
    hard: ['The geese are gathering early: the frost may come early, and storms with it.'],
  },
  3: {
    mild: ['The onions have thin skins: a mild winter.'],
    normal: ['The squirrels are busy but not frantic: an ordinary winter.'],
    hard: ['The geese flew north early: a hard winter is coming.'],
  },
};

/** One-word labels for weather, per season. */
export const WEATHER_WORD: Record<SeasonIndex, Record<Weather, string>> = {
  0: { mild: 'Gentle', normal: 'Wet', hard: 'Floods' },
  1: { mild: 'Kind', normal: 'Fair', hard: 'Dry' },
  2: { mild: 'Long', normal: 'Fair', hard: 'Early frost' },
  3: { mild: 'Mild', normal: 'Cold', hard: 'Hard' },
};

// ── The travelling trader ─────────────────────────────────────────────────────

export interface TradeDef {
  name: string;
  detail: string;
  /** What River Bend pays. */
  cost: Cost;
  /** Goods River Bend gets. */
  gives?: Cost;
  /** A lasting improvement (bought once). */
  perk?: keyof Omit<Perks, 'festival'>;
  /** Animals for the herd. */
  herd?: Partial<Herd>;
  /** From which age and stage the trader brings it. */
  age: number;
  stage: number;
}

/** What the trader may bring. Ids are kept in saves: don't rename them. */
export const TRADE: Record<string, TradeDef> = {
  ox: { name: 'An ox', detail: 'Pulls a sledge and a crude plough: farmers work their fields half as fast again.', cost: { food: 80 }, perk: 'ox', age: 0, stage: 0 },
  axes: { name: 'Bronze-edged axes', detail: 'Woodcutters cut a fifth more wood.', cost: { food: 45 }, perk: 'axes', age: 0, stage: 0 },
  nets: { name: 'Good nets and hooks', detail: 'Fishers catch a sixth more.', cost: { wood: 25 }, perk: 'nets', age: 0, stage: 0 },
  goats: { name: 'Three milk goats', detail: 'Milk every day of the year. With herders, the herd grows.', cost: { food: 50 }, herd: { goats: 3 }, age: 0, stage: 0 },
  salt: { name: 'Salt, every year', detail: 'Salted fish and meat through the winter: everyone eats better (+8 mood when winter begins), and stores spoil a fifth less.', cost: { food: 30 }, perk: 'salt', age: 0, stage: 0 },
  timber: { name: 'Seasoned timber', detail: '30 loads of wood, cut and dried.', cost: { food: 30 }, gives: { wood: 30 }, age: 0, stage: 0 },
  dogs: { name: 'A pair of guard dogs', detail: 'They guard the stores and the herd: rats and wild animals do half the harm.', cost: { food: 40 }, perk: 'dogs', age: 0, stage: 1 },
  sheep: { name: 'Four sheep', detail: 'Milk, and wool every spring. Weavers need sheep.', cost: { food: 60 }, herd: { sheep: 4 }, age: 0, stage: 1 },
  cloth: { name: 'A bolt of cloth', detail: '6 cloth: warm clothes for winter (everyone dressed burns less wood and won’t freeze).', cost: { food: 40 }, gives: { cloth: 6 }, age: 0, stage: 1 },
  sellWares: { name: 'Sell him wares', detail: 'Pots, furniture and boats: 10 wares for 35 food.', cost: { wares: 10 }, gives: { food: 35 }, age: 0, stage: 1 },
  sellCloth: { name: 'Sell him cloth', detail: 'He pays well for good cloth: 5 cloth for 40 food.', cost: { cloth: 5 }, gives: { food: 40 }, age: 0, stage: 1 },
  ore: { name: 'Green copper ore', detail: '15 ore for the smiths.', cost: { food: 40 }, gives: { ore: 15 }, age: 2, stage: 1 },
  tools: { name: 'A crate of tools', detail: '6 bronze tools: every working hand with a tool works faster.', cost: { food: 60 }, gives: { tools: 6 }, age: 2, stage: 1 },
  stone: { name: 'A barge of stone', detail: '30 dressed stone for building.', cost: { food: 50 }, gives: { stone: 30 }, age: 2, stage: 1 },
};
export type TradeId = keyof typeof TRADE;

// ── Year-end gifts ────────────────────────────────────────────────────────────

export const GIFTS: Record<GiftId, Omit<GiftOffer, 'id' | 'family'>> = {
  master: { name: 'A travelling master', detail: 'Stays the winter and teaches one family: +1 skill in their craft.' },
  goats: { name: 'Hardy goats', detail: 'Two nannies and a billy that winter well: +1 food a day, every day.' },
  festival: { name: 'A harvest festival', detail: 'A yearly feast when autumn begins: every family starts autumn happier (+10 mood).' },
  seed: { name: 'Seed stock', detail: 'Better grain from downriver: the field yields a fifth more, for good.' },
  dogs: { name: 'A litter of good dogs', detail: 'They guard the stores: rats and animals take half as much.' },
  almanac: { name: "The elders' almanac", detail: 'Years of signs written down: the signs are right 7 times in 10, not 6.' },
  settlers: { name: 'A settler family', detail: 'Hunters from the hills will join you next spring.' },
  teacher: { name: 'A wandering craftsman', detail: 'Teaches one family a craft River Bend doesn’t have.' },
  breed: { name: 'A hardy breed', detail: 'Tough mountain stock: the herd shrugs off hard winters, and wolves take half as many.' },
  map: { name: 'A traveller’s map', detail: 'The valleys beyond the hills, drawn on a hide: the neighbours are known sooner.' },
};

// ── Year one: the story the tutorial follows ─────────────────────────────────

export const MAUD = 'Maud';

/** The first year's weather and events, so the tutorial can teach each one when it comes. */
export const YEAR_ONE: { weather: Weather[]; events: { kind: SeasonEvent['kind']; day: number; days?: number; who?: string }[][] } = {
  weather: ['normal', 'hard', 'normal', 'hard'],
  events: [
    [{ kind: 'flood', day: 9, days: 4 }],
    [{ kind: 'dry', day: 6, days: 18 }],
    [{ kind: 'rats', day: 15 }, { kind: 'frost', day: 22 }],
    [{ kind: 'blizzard', day: 6, days: 3 }, { kind: 'ill', day: 13, who: MAUD }, { kind: 'cold', day: 16, days: 8 }],
  ],
};

/** A temperament from a name, for people written into the story (so the dice aren't touched). */
const temperOf = (name: string) => TEMPERAMENT_IDS[[...name].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) % TEMPERAMENT_IDS.length];

export function seedFamily(seed: FamilySeed, nextId: () => number, year: number): Family {
  const members: Person[] = seed.people.map((p) => ({ id: nextId(), name: p.name, sex: p.sex, age: p.age, ill: 0, temper: p.temper ?? temperOf(p.name) }));
  const headIdx = Math.max(0, seed.people.findIndex((p) => p.head));
  members[headIdx].temper = seed.temperament;
  const spouseIdx = seed.people.findIndex((p) => p.spouseOfHead);
  if (spouseIdx >= 0) {
    members[headIdx].spouse = members[spouseIdx].id;
    members[spouseIdx].spouse = members[headIdx].id;
  }
  return {
    id: seed.id, name: seed.name, craft: seed.craft, skill: seed.skill, temperament: seed.temperament,
    headId: members[headIdx].id, members, mood: 60, trust: 50, home: 0, order: null, colour: seed.colour,
    joinedYear: year, refusals: 0, practice: 0,
  };
}
