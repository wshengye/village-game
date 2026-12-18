// Words and people: the founding families, the crafts, the elders' signs, the trader's goods, the gifts,
// and the first year's story. Edit names and lines freely; the numbers live in balance.ts.

import type { Craft, Family, GiftId, GiftOffer, Person, SeasonEvent, Temperament, TradeId, TradeOffer, Weather } from './types';
import type { SeasonIndex } from './balance';

export const CRAFTS: Record<Craft, { name: string; one: string; work: string; place: string }> = {
  wood: { name: 'woodcutters', one: 'woodcutting', work: 'Cut wood', place: 'the west wood' },
  farm: { name: 'farmers', one: 'farming', work: 'Work the field', place: 'the river field' },
  fish: { name: 'fishers', one: 'fishing', work: 'Fish', place: 'the river bend' },
  gather: { name: 'gatherers', one: 'gathering', work: 'Gather', place: 'the meadows and the marsh' },
  hunt: { name: 'hunters', one: 'hunting', work: 'Hunt', place: 'the west wood' },
};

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

type Seed = Omit<Person, 'id' | 'ill'> & { head?: boolean; spouseOfHead?: boolean };
export interface FamilySeed {
  id: string; name: string; craft: Craft; skill: number; temperament: Temperament; colour: string; people: Seed[];
}

/** The three founding families. 14 people. */
export const FOUNDERS: FamilySeed[] = [
  {
    id: 'ashford', name: 'Ashford', craft: 'wood', skill: 3, temperament: 'Steady', colour: '#d9702e',
    people: [
      { name: 'Bram', sex: 'm', age: 41, head: true },
      { name: 'Elin', sex: 'f', age: 39, spouseOfHead: true },
      { name: 'Cole', sex: 'm', age: 17 },
      { name: 'Old Hal', sex: 'm', age: 67 },
      { name: 'Pip', sex: 'm', age: 8 },
    ],
  },
  {
    id: 'furrow', name: 'Furrow', craft: 'farm', skill: 3, temperament: 'Ambitious', colour: '#c9b04a',
    people: [
      { name: 'Wen', sex: 'm', age: 62, head: true },
      { name: 'Ada', sex: 'f', age: 57, spouseOfHead: true },
      { name: 'Tam', sex: 'm', age: 19 },
      { name: 'Liss', sex: 'f', age: 13 },
      { name: 'Nell', sex: 'f', age: 6 },
    ],
  },
  {
    id: 'reed', name: 'Reed', craft: 'fish', skill: 3, temperament: 'Generous', colour: '#5b97c4',
    people: [
      { name: 'Oswin', sex: 'm', age: 38, head: true },
      { name: 'Maud', sex: 'f', age: 71 },
      { name: 'Rosa', sex: 'f', age: 18 },
      { name: 'Ivo', sex: 'm', age: 15 },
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
];

/** Names for babies and new heads. */
export const NAMES = {
  m: ['Alder', 'Ben', 'Corin', 'Dunn', 'Eamon', 'Finch', 'Gareth', 'Hob', 'Jem', 'Leof', 'Milo', 'Ned', 'Osric', 'Piers', 'Rowan', 'Sim', 'Tobin', 'Wil'],
  f: ['Agnes', 'Bryony', 'Cora', 'Dilly', 'Edith', 'Fern', 'Greta', 'Hazel', 'Isolde', 'Jenna', 'Kat', 'Mabel', 'Nan', 'Orla', 'Poppy', 'Sorrel', 'Tess', 'Wren'],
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

export const TRADE: Record<TradeId, Omit<TradeOffer, 'bought'>> = {
  ox: { id: 'ox', name: 'An ox', detail: 'Pulls a sledge and a crude plough: the Furrows work their field half as fast again.', food: 80, wood: 0 },
  axes: { id: 'axes', name: 'Bronze-edged axes', detail: 'Woodcutters cut a fifth more wood.', food: 45, wood: 0 },
  nets: { id: 'nets', name: 'Good nets and hooks', detail: 'Fishers catch a sixth more.', food: 0, wood: 25 },
  goats: { id: 'goats', name: 'Two milk goats', detail: 'A little milk every day of the year: +1 food a day.', food: 50, wood: 0 },
  salt: { id: 'salt', name: 'A sack of salt', detail: 'Salted fish and meat through the winter: everyone eats better (+8 mood when winter begins).', food: 30, wood: 0 },
};

// ── Year-end gifts ────────────────────────────────────────────────────────────

export const GIFTS: Record<GiftId, Omit<GiftOffer, 'id' | 'family'>> = {
  master: { name: 'A travelling master', detail: 'Stays the winter and teaches one family: +1 skill in their craft.' },
  goats: { name: 'Hardy goats', detail: 'Two nannies and a billy that winter well: +1 food a day, every day.' },
  festival: { name: 'A harvest festival', detail: 'A yearly feast when autumn begins: every family starts autumn happier (+10 mood).' },
  seed: { name: 'Seed stock', detail: 'Better grain from downriver: the field yields a fifth more, for good.' },
  dogs: { name: 'A litter of good dogs', detail: 'They guard the stores: rats and animals take half as much.' },
  almanac: { name: "The elders' almanac", detail: 'Years of signs written down: the signs are right 7 times in 10, not 6.' },
  settlers: { name: 'A settler family', detail: 'Hunters from the hills will join you next spring.' },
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

export function seedFamily(seed: FamilySeed, nextId: () => number, year: number): Family {
  const members: Person[] = seed.people.map((p) => ({ id: nextId(), name: p.name, sex: p.sex, age: p.age, ill: 0 }));
  const headIdx = Math.max(0, seed.people.findIndex((p) => p.head));
  const spouseIdx = seed.people.findIndex((p) => p.spouseOfHead);
  if (spouseIdx >= 0) {
    members[headIdx].spouse = members[spouseIdx].id;
    members[spouseIdx].spouse = members[headIdx].id;
  }
  return {
    id: seed.id, name: seed.name, craft: seed.craft, skill: seed.skill, temperament: seed.temperament,
    headId: members[headIdx].id, members, mood: 60, trust: 50, home: 0, order: null, colour: seed.colour,
    joinedYear: year, refusals: 0,
  };
}
