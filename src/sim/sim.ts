// The village simulation: plan a season, watch it day by day, read the report, and on to the next.
// No drawing here. A game is plain data (GameState), so it saves, loads, replays and tests without graphics.
// All the numbers are in balance.ts; names and lines are in content.ts.

import { BALANCE as B, type SeasonIndex } from './balance';
import type {
  Building, BuildingKind, Choice, Family, GameState, GiftId, GiftOffer, Moment, Order, Person, Request,
  SeasonEvent, TradeId, Weather, Field, Report, Reaction,
} from './types';
import {
  CRAFTS, FOUNDERS, SETTLERS, SIGNS, TRADE, GIFTS, YEAR_ONE, MAUD, NAMES, seedFamily, type FamilySeed,
} from './content';
import { HUT_SITES, lowShare } from '../world';

// ── Random numbers (kept in the save, so a game replays the same way) ────────

export function rand(s: { rng: number }): number {
  let t = (s.rng = (s.rng + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pickOf = <T>(s: GameState, list: readonly T[]): T => list[Math.floor(rand(s) * list.length)];
const randInt = (s: GameState, n: number) => Math.floor(rand(s) * n);
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const r1 = (v: number) => Math.round(v * 10) / 10;

// ── People ───────────────────────────────────────────────────────────────────

export function handsOf(p: Person): number {
  if (p.ill > 0 || p.age < B.hands.youthFrom) return 0;
  if (p.age < B.hands.adultFrom) return B.hands.youth;
  if (p.age >= B.hands.elderFrom) return B.hands.elder;
  return 1;
}
export const eatsOf = (p: Person) => (p.age < B.eat.childUnder ? B.eat.child : B.eat.adult);
export const headOf = (f: Family): Person => f.members.find((m) => m.id === f.headId) ?? f.members[0];
export const familyHands = (f: Family) => f.members.reduce((a, p) => a + handsOf(p), 0);
export const peopleCount = (s: GameState) => s.families.reduce((a, f) => a + f.members.length, 0);
export const dailyFood = (s: GameState) => s.families.reduce((a, f) => a + f.members.reduce((b, p) => b + eatsOf(p), 0), 0);
export const familyById = (s: GameState, id: string) => s.families.find((f) => f.id === id);
export const theFamily = (f: Family | { name: string }) => `the ${f.name}s`;
export const TheFamily = (f: Family | { name: string }) => `The ${f.name}s`;
export const seasonOf = (s: GameState): SeasonIndex => s.season;
export const fullName = (f: Family, p: Person) => (p.name.startsWith('Old ') ? `${p.name} ${f.name}` : `${p.name} ${f.name}`);
const moodWork = (f: Family) => (f.mood < B.moodWork.below ? B.moodWork.slow : f.mood > B.moodWork.above ? B.moodWork.fast : 1);
const skillMul = (f: Family) => B.skill[clamp(Math.round(f.skill), 1, 5) - 1];

// ── Homes and fires ──────────────────────────────────────────────────────────

export const longhouse = (s: GameState) => s.buildings.find((b) => b.kind === 'longhouse')!;
export const inLonghouse = (s: GameState) => s.families.filter((f) => f.home === longhouse(s).id);
export const isCrowded = (s: GameState) => inLonghouse(s).length >= 2;
export const hasPit = (s: GameState) => s.buildings.some((b) => b.kind === 'pit' && b.done);
/** Fields cleared so far (the first one counts). */
export const fieldsCleared = (s: GameState) => 1 + s.buildings.filter((b) => b.kind === 'field' && b.done).length;
/** Share of all the farmed land that sits in the first field's low corner. */
export const lowShareOf = (s: GameState) => lowShare() / Math.max(1, s.fieldArea);
const cost = (b: { kind: BuildingKind }) => B.build[b.kind as 'hut' | 'pit' | 'field'];

/** Loads of wood the village burns in a day, as things stand. */
export function dailyWood(s: GameState, day = s.day): number {
  const per = B.firewood.perHome[s.season];
  let mult = s.season === 3 ? B.firewood.winter[s.weather[3] ?? 'normal'] : 1;
  if (activeEvent(s, 'cold', day)) mult *= B.firewood.coldSnap;
  if (s.bell) return per * B.firewood.longhouse * mult;
  const huts = s.buildings.filter((b) => b.kind === 'hut' && b.done && s.families.some((f) => f.home === b.id)).length;
  // the longhouse's big fire burns double when it's full (two families or more), like one hut when it's not
  const lhFams = inLonghouse(s).length;
  const lh = lhFams >= 2 ? B.firewood.longhouse : lhFams === 1 ? 1 : 0;
  return per * (huts + lh) * mult;
}

function activeEvent<K extends SeasonEvent['kind']>(s: GameState, kind: K, day = s.day): Extract<SeasonEvent, { kind: K }> | undefined {
  return s.events.find((e) => e.kind === kind && day >= e.day && day < e.day + ('days' in e ? e.days : 1)) as Extract<SeasonEvent, { kind: K }> | undefined;
}
export const floodOn = (s: GameState, day = s.day) => !!activeEvent(s, 'flood', day);
export const blizzardOn = (s: GameState, day = s.day) => !!activeEvent(s, 'blizzard', day);
export const dryOn = (s: GameState, day = s.day) => !!activeEvent(s, 'dry', day);
export const coldOn = (s: GameState, day = s.day) => !!activeEvent(s, 'cold', day);

// ── A new game ───────────────────────────────────────────────────────────────

function emptyField(): Field {
  return { sownHigh: 0, sownLow: 0, tended: 0, ripe: 0, harvested: 0, frosted: false, lost: 0 };
}

export function newGame(seed = Math.floor(Math.random() * 1e9), tutorial = true): GameState {
  const s: GameState = {
    version: 1, seed, rng: seed, year: 1, season: 0, phase: 'plan', day: 0,
    food: B.start.food, wood: B.start.wood, families: [], buildings: [], field: emptyField(), fieldArea: 1,
    weather: [], events: [], warnings: [], requests: [], trader: null, promises: [],
    perks: { ox: false, axes: false, nets: false, goats: false, seed: false, dogs: false, almanac: false, festival: null, salt: false },
    bell: false, uses: B.emergencyUses, log: [], ledger: { food: {}, wood: {} }, made: {}, moodAtStart: {},
    foodAtStart: 0, woodAtStart: 0, peopleAtStart: 0, report: null, gifts: null, giftChosen: null, couples: [],
    stage: 'camp', chronicle: [], nextId: 1, tutorial: { on: tutorial, seen: [] }, gone: [], hungryDays: 0, coldDays: 0,
  };
  const id = () => s.nextId++;
  s.buildings.push({ id: id(), kind: 'longhouse', site: -1, work: 0, woodPaid: 0, done: true, owner: null });
  const firstHut: Building = { id: id(), kind: 'hut', site: 0, work: B.build.hut.work, woodPaid: B.build.hut.wood, done: true, owner: 'reed' };
  s.buildings.push(firstHut);
  for (const seedF of FOUNDERS) {
    const f = seedFamily(seedF, id, 1);
    f.home = f.id === 'reed' ? firstHut.id : longhouse(s).id;
    s.families.push(f);
  }
  s.weather = [...YEAR_ONE.weather];
  s.chronicle.push({ year: 1, season: 0, text: 'Three families came over the hills to the river bend: the Ashfords, the Furrows and the Reeds.' });
  planSeason(s);
  return s;
}

/** Draw the year's weather. Hard seasons cluster: a hard autumn makes a hard winter likelier. */
function drawWeather(s: GameState): Weather[] {
  const out: Weather[] = [];
  let prevHard = false;
  for (let i = 0; i < 4; i++) {
    const r = rand(s);
    const hard: number = prevHard ? 0.4 : 0.25;
    const w: Weather = r < hard ? 'hard' : r < hard + 0.25 ? 'mild' : 'normal';
    out.push(w);
    prevHard = w === 'hard';
  }
  return out;
}

// ── Planning ─────────────────────────────────────────────────────────────────

const yearOne = (s: GameState) => s.year === 1;

/** Set up the council for the coming season: the signs, the requests, the trader. */
export function planSeason(s: GameState): void {
  s.phase = 'plan';
  s.day = 0;
  s.bell = false;
  s.requests = s.requests.filter((r) => r.answer === null && r.kind === 'craft');
  s.trader = null;
  foundWaitingCouples(s);
  s.warnings = makeWarnings(s);
  if (yearOne(s)) yearOneRequests(s);
  else randomRequests(s);
  if (s.season === 2) {
    const goods: TradeId[] = yearOne(s) ? ['ox', 'axes', 'salt'] : pickSome(s, ['ox', 'axes', 'nets', 'goats', 'salt'].filter((t) => !s.perks[t as TradeId]) as TradeId[], 3);
    s.trader = goods.map((g) => ({ ...TRADE[g], bought: false }));
  }
  // helpers whose family has nothing to do all season (or has gone) go back to their own craft
  for (const f of s.families) {
    const o = f.order;
    if (o?.kind !== 'help') continue;
    const t = familyById(s, o.family);
    if (!t || idleSeason(s, t.craft, s.season)) f.order = { kind: 'work' };
  }
}

/** A craft with nothing to do for a whole season: farming in winter, gathering in winter. */
function idleSeason(s: GameState, craft: Family['craft'], season: number): boolean {
  return (craft === 'farm' && season === 3) || (craft === 'gather' && B.rate.gather[season] === 0);
}

function pickSome<T>(s: GameState, list: T[], n: number): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = randInt(s, i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a.slice(0, n);
}

function makeWarnings(s: GameState): GameState['warnings'] {
  const sure = B.signs.reliability + (s.perks.almanac ? B.signs.almanac : 0);
  const out: GameState['warnings'] = [];
  const say = (season: SeasonIndex, further: boolean) => {
    const actual = s.weather[season];
    let predicts = actual;
    const p = further ? B.signs.further : sure;
    if (!yearOne(s) && rand(s) > p) predicts = pickOf(s, (['mild', 'normal', 'hard'] as Weather[]).filter((w) => w !== actual));
    out.push({ season, predicts, text: pickOf(s, SIGNS[season][predicts]), sure: further ? B.signs.further : sure, further });
  };
  say(s.season, false);
  // the first spring also looks all the way ahead to winter, like the story
  if (yearOne(s) && s.season === 0) out.push({ season: 3, predicts: 'hard', text: SIGNS[3].hard[0], sure, further: true });
  else if (s.season < 3) say((s.season + 1) as SeasonIndex, true);
  return out;
}

const req = (s: GameState, r: Omit<Request, 'id' | 'answer'>): Request => {
  const full: Request = { ...r, id: s.nextId++, answer: null };
  s.requests.push(full);
  return full;
};

function yearOneRequests(s: GameState): void {
  const ash = familyById(s, 'ashford'), fur = familyById(s, 'furrow'), reed = familyById(s, 'reed');
  if (s.season === 0 && ash) hutRequest(s, ash, `${headOf(ash).name}: “Old Hal coughs all night in the longhouse smoke. Let the next hut be ours.”`);
  if (s.season === 1 && fur) {
    req(s, {
      from: fur.id, who: headOf(fur).name, kind: 'ox',
      text: `${headOf(fur).name}: “Turning that field by hand will break us. We need an ox.”`,
      options: [
        { id: 'approve', label: 'Promise one', detail: 'There are no oxen here, but the trader comes in autumn. Buy one then (80 food) or he won’t forget.' },
        { id: 'gift', label: 'Give 10 wood for a sledge', detail: 'Something now, but not what he asked for.', wood: 10 },
        { id: 'refuse', label: 'Not this year', detail: 'He won’t like it: the Furrows trust you less.' },
      ],
    });
  }
  if (s.season === 1) settlerRequest(s, SETTLERS[0], 'A family of gatherers has walked in from the marsh. “We hear the river bend feeds its people. Will you take us in?”');
  if (s.season === 2 && reed) {
    req(s, {
      from: reed.id, who: headOf(reed).name, kind: 'feast',
      text: `${headOf(reed).name}: “When the harvest is in, let’s eat together. Everyone has worked so hard.”`,
      options: [
        { id: 'approve', label: 'Hold a feast', detail: 'Costs 40 food when autumn begins. Every family is happier (+8 mood).', food: 40 },
        { id: 'refuse', label: 'Save the food', detail: 'Sensible, but the Reeds trust you a little less.' },
      ],
    });
  }
}

function hutRequest(s: GameState, f: Family, text: string): void {
  req(s, {
    from: f.id, who: headOf(f).name, kind: 'hut', text,
    options: [
      { id: 'approve', label: 'The next hut is yours', detail: `When a hut is finished, ${theFamily(f)} move in first.` },
      { id: 'refuse', label: 'Not yet', detail: `${TheFamily(f)} trust you a little less.` },
    ],
  });
}

function settlerRequest(s: GameState, seed: FamilySeed, text: string): void {
  const mouths = seed.people.reduce((a, p) => a + (p.age < B.eat.childUnder ? B.eat.child : 1), 0);
  req(s, {
    from: null, who: seed.people.find((p) => p.head)?.name ?? seed.name, kind: 'settlers', text,
    data: { seed: seed.id },
    options: [
      { id: 'approve', label: `Welcome the ${seed.name}s`, detail: `${seed.people.length} people, ${CRAFTS[seed.craft].name}. They eat ${mouths} food a day and sleep in the longhouse until there’s a hut.` },
      { id: 'refuse', label: 'Turn them away', detail: 'More food for us. They’ll find somewhere else.' },
    ],
  });
}

/** From year two: heads ask for what their temperament and their lot make them want. */
function randomRequests(s: GameState): void {
  const fams = pickSome(s, s.families, s.families.length);
  let asked = 0;
  for (const f of fams) {
    if (asked >= 2) break;
    if (rand(s) > 0.45) continue;
    const h = headOf(f).name;
    const inLH = f.home === longhouse(s).id;
    if (inLH && !f.promisedHut && !s.requests.some((r) => r.kind === 'hut')) {
      hutRequest(s, f, `${h}: “We can’t go on sleeping in the longhouse. Let the next hut be ours.”`);
    } else if ((f.temperament === 'Generous' || f.temperament === 'Ambitious') && s.food > dailyFood(s) * 20 && !s.requests.some((r) => r.kind === 'feast')) {
      req(s, {
        from: f.id, who: h, kind: 'feast', text: `${h}: “The stores are full. Let’s have a feast, all of us together.”`,
        options: [
          { id: 'approve', label: 'Hold a feast', detail: 'Costs 40 food when the season begins. Every family is happier (+8 mood).', food: 40 },
          { id: 'refuse', label: 'Save the food', detail: `${TheFamily(f)} trust you a little less.` },
        ],
      });
    } else if (f.mood < 45) {
      req(s, {
        from: f.id, who: h, kind: 'rest', text: `${h}: “We’re worn out. Let us rest this season.”`,
        options: [
          { id: 'approve', label: 'Let them rest', detail: 'Their order becomes Rest: no work, +10 mood over the season.' },
          { id: 'gift', label: 'Give them 20 food', detail: 'A bigger share instead of rest (+6 mood).', food: 20 },
          { id: 'refuse', label: 'Keep working', detail: 'They trust you less.' },
        ],
      });
    } else if (f.temperament === 'Cautious' && s.food < dailyFood(s) * 25) {
      req(s, {
        from: f.id, who: h, kind: 'share', text: `${h}: “The stores are thin. Let us keep a little extra by for our children.”`,
        options: [
          { id: 'approve', label: 'Give them 20 food', detail: 'They feel safer (+8 mood).', food: 20 },
          { id: 'refuse', label: 'We share alike', detail: 'Fair, but they trust you a little less.' },
        ],
      });
    } else continue;
    asked++;
  }
  // settlers come at the start of spring and autumn if the camp looks like a good place to live
  const avgMood = s.families.reduce((a, f) => a + f.mood, 0) / Math.max(1, s.families.length);
  if ((s.season === 0 || s.season === 2) && avgMood >= 50 && s.food > dailyFood(s) * 12 && rand(s) < B.settlers) {
    const free = SETTLERS.filter((x) => !s.families.some((f) => f.id === x.id) && !s.gone.includes(x.id));
    if (free.length) settlerRequest(s, pickOf(s, free), 'A family on the road stops at the fire. “We’ve heard good things of the river bend. Is there room for us?”');
  }
  marriageProposal(s);
}

/** Two unmarried young adults from different families may ask to wed. */
function marriageProposal(s: GameState, force = false): void {
  if (s.requests.some((r) => r.kind === 'marriage')) return;
  if (!force && rand(s) > B.marriage) return;
  const single = (f: Family) => f.members.filter((p) => !p.spouse && p.age >= 18 && p.age <= 30 && p.id !== f.headId && !s.couples.some((c) => c.a === p.id || c.b === p.id));
  for (const fa of s.families) for (const a of single(fa)) for (const fb of s.families) {
    if (fb === fa) continue;
    const b = single(fb).find((p) => p.sex !== a.sex);
    if (!b) continue;
    const [groom, gf, bride, bf] = a.sex === 'm' ? [a, fa, b, fb] : [b, fb, a, fa];
    req(s, {
      from: gf.id, who: headOf(gf).name, kind: 'marriage',
      text: `${groom.name} ${gf.name} and ${bride.name} ${bf.name} want to marry. Both families have come to ask your blessing.`,
      data: { a: groom.id, b: bride.id, fromA: gf.id, fromB: bf.id },
      options: [
        { id: 'approve', label: 'Bless the match', detail: 'They wed now, and found a family of their own as soon as a hut is free.' },
        { id: 'refuse', label: 'Not yet', detail: 'Both families trust you less (−10 each).' },
      ],
    });
    return;
  }
}

/** Give a family an order for the season. */
export function setOrder(s: GameState, familyId: string, order: Order | null): void {
  const f = familyById(s, familyId);
  if (!f || s.phase !== 'plan') return;
  f.order = order;
  // a building project nobody works on and nobody has started is dropped
  for (const b of [...s.buildings]) {
    if (!b.done && b.work === 0 && b.woodPaid === 0 && !s.families.some((x) => x.order?.kind === 'build' && x.order.building === b.id)) {
      s.buildings.splice(s.buildings.indexOf(b), 1);
    }
  }
}

/** Mark out a new building at the next free site, ready for a Build order. */
export function newProject(s: GameState, kind: BuildingKind): Building | null {
  let site = 0;
  if (kind === 'hut') {
    const used = new Set(s.buildings.filter((b) => b.kind === 'hut').map((b) => b.site));
    site = HUT_SITES.findIndex((_, i) => !used.has(i));
    if (site < 0) return null;
  } else if (kind === 'pit') {
    if (s.buildings.some((b) => b.kind === 'pit')) return null;
  } else if (kind === 'field') {
    const used = new Set(s.buildings.filter((b) => b.kind === 'field').map((b) => b.site));
    site = [1, 2].find((i) => !used.has(i)) ?? -1;
    if (site < 0) return null;
  } else return null;
  const b: Building = { id: s.nextId++, kind, site, work: 0, woodPaid: 0, done: false, owner: null };
  s.buildings.push(b);
  return b;
}

export const projects = (s: GameState) => s.buildings.filter((b) => !b.done);

export function answer(s: GameState, requestId: number, choice: string | null): void {
  const r = s.requests.find((x) => x.id === requestId);
  if (r && (s.phase === 'plan' || s.phase === 'yearEnd')) r.answer = choice;
}

export function toggleTrade(s: GameState, id: TradeId): void {
  const t = s.trader?.find((x) => x.id === id);
  if (t && s.phase === 'plan') t.bought = !t.bought;
}

/** Food and wood that the season's answers and trades will cost when it begins. */
export function pendingCosts(s: GameState): { food: number; wood: number } {
  let food = 0, wood = 0;
  for (const r of s.requests) {
    const c = r.options.find((o) => o.id === r.answer);
    if (c) { food += c.food ?? 0; wood += c.wood ?? 0; }
  }
  for (const t of s.trader ?? []) if (t.bought) { food += t.food; wood += t.wood; }
  return { food, wood };
}

/** Can the village afford what's been chosen? */
export function affordable(s: GameState): boolean {
  const c = pendingCosts(s);
  return c.food <= s.food && c.wood <= s.wood;
}

// ── Answering requests (when the season begins) ──────────────────────────────

function trustChange(f: Family, n: number): void {
  if (n < 0 && f.temperament === 'Proud') n *= f.refusals >= 1 ? 2 : 1.5;
  if (f.temperament === 'Steady') n *= 0.7;
  f.trust = clamp(f.trust + n, 0, 100);
}
function moodChange(f: Family, n: number): void {
  if (f.temperament === 'Steady') n *= 0.7;
  f.mood = clamp(f.mood + n, 0, 100);
}

function applyAnswer(s: GameState, r: Request): void {
  const f = r.from ? familyById(s, r.from) : undefined;
  const a = r.answer ?? 'ignored';
  const choice = r.options.find((o) => o.id === a);
  if (choice) { s.food -= choice.food ?? 0; s.wood -= choice.wood ?? 0; if (choice.food) add(s.ledger.food, 'gifts', -(choice.food ?? 0)); if (choice.wood) add(s.ledger.wood, 'gifts', -(choice.wood ?? 0)); }
  const refused = a === 'refuse' || a === 'ignored';
  if (f && r.kind !== 'marriage' && r.kind !== 'craft') {
    if (refused) { trustChange(f, a === 'ignored' ? -4 : -7); f.refusals++; moodChange(f, -3); }
    else f.refusals = 0;
  }
  switch (r.kind) {
    case 'hut':
      if (f && a === 'approve') { f.promisedHut = true; trustChange(f, 8); }
      break;
    case 'ox':
      if (f && a === 'approve') { trustChange(f, 4); s.promises.push({ kind: 'ox', family: f.id, by: 2, year: s.year }); }
      if (f && a === 'gift') { trustChange(f, 2); moodChange(f, 3); }
      break;
    case 'feast':
      if (a === 'approve') {
        for (const x of s.families) moodChange(x, 8);
        if (f) trustChange(f, 6);
        note(s, { day: 0, title: 'A feast by the fire', why: `${f ? headOf(f).name : 'Someone'} asked for it, and everyone ate well. Every family is happier.`, tone: 'good', weight: 4 });
      }
      break;
    case 'rest':
      if (f && a === 'approve') { f.order = { kind: 'rest' }; trustChange(f, 6); }
      if (f && a === 'gift') { moodChange(f, 6); trustChange(f, 3); }
      break;
    case 'share':
      if (f && a === 'approve') { moodChange(f, 8); trustChange(f, 4); }
      break;
    case 'settlers':
      if (a === 'approve') {
        const seed = SETTLERS.find((x) => x.id === r.data?.seed);
        if (seed) joinFamily(s, seed);
      } else {
        for (const x of s.families) if (x.temperament === 'Generous') moodChange(x, -3);
      }
      break;
    case 'marriage':
      marriageAnswer(s, r, a === 'approve');
      break;
    case 'craft': {
      const nf = familyById(s, String(r.data?.family ?? ''));
      if (nf && (a === 'wood' || a === 'farm' || a === 'fish' || a === 'gather' || a === 'hunt')) nf.craft = a;
      break;
    }
    default:
      break;
  }
}

function joinFamily(s: GameState, seed: FamilySeed): Family {
  const f = seedFamily(seed, () => s.nextId++, s.year);
  f.home = longhouse(s).id;
  f.order = { kind: 'work' };
  f.trust = 55;
  s.families.push(f);
  note(s, { day: 0, title: `${TheFamily(f)} joined the camp`, why: `${f.members.length} more people: ${CRAFTS[f.craft].name}. They sleep in the longhouse until there’s a hut for them.`, tone: 'good', weight: 5, family: f.id });
  s.chronicle.push({ year: s.year, season: s.season, text: `${TheFamily(f)}, ${CRAFTS[f.craft].name}, joined the camp.` });
  return f;
}

function marriageAnswer(s: GameState, r: Request, yes: boolean): void {
  const d = r.data as { a: number; b: number; fromA: string; fromB: string };
  const fa = familyById(s, d.fromA), fb = familyById(s, d.fromB);
  if (!fa || !fb) return;
  const a = fa.members.find((p) => p.id === d.a), b = fb.members.find((p) => p.id === d.b);
  if (!a || !b) return;
  if (!yes) {
    trustChange(fa, -10); trustChange(fb, -10);
    return;
  }
  a.spouse = b.id; b.spouse = a.id;
  trustChange(fa, 6); trustChange(fb, 6); moodChange(fa, 5); moodChange(fb, 5);
  s.couples.push(d);
  s.chronicle.push({ year: s.year, season: s.season, text: `${a.name} ${fa.name} married ${b.name} ${fb.name}.` });
  foundWaitingCouples(s);
}

const NEW_NAMES = ['Croft', 'Weir', 'Holt', 'Sedge', 'Barrow', 'Coppice', 'Fold', 'Wold', 'Banks', 'Marsh', 'Hythe', 'Lea'];

/** A married couple founds a family of their own when there's an empty hut. */
function foundWaitingCouples(s: GameState): void {
  for (const c of [...s.couples]) {
    const hut = s.buildings.find((b) => b.kind === 'hut' && b.done && !s.families.some((f) => f.home === b.id));
    if (!hut) return;
    const fa = familyById(s, c.fromA), fb = familyById(s, c.fromB);
    const a = fa?.members.find((p) => p.id === c.a), b = fb?.members.find((p) => p.id === c.b);
    s.couples.splice(s.couples.indexOf(c), 1);
    if (!fa || !fb || !a || !b) continue;
    fa.members.splice(fa.members.indexOf(a), 1);
    fb.members.splice(fb.members.indexOf(b), 1);
    const name = NEW_NAMES.find((n) => !s.families.some((f) => f.name === n) && !s.gone.includes(n.toLowerCase())) ?? `${a.name}`;
    const nf: Family = {
      id: name.toLowerCase(), name, craft: fa.craft, skill: Math.max(1, Math.min(fa.skill, fb.skill) - 1) + (fa.craft === fb.craft ? 1 : 0),
      temperament: pickOf(s, ['Steady', 'Ambitious', 'Generous', 'Restless', 'Cautious', 'Proud'] as const),
      headId: a.id, members: [a, b], mood: 70, trust: Math.round((fa.trust + fb.trust) / 2), home: hut.id, order: { kind: 'work' },
      colour: pickOf(s, ['#4b5a8a', '#6b4f7a', '#8a3b3b', '#2d5a36', '#c05a4a']), joinedYear: s.year, refusals: 0,
    };
    hut.owner = nf.id;
    s.families.push(nf);
    note(s, { day: s.day, title: `${a.name} and ${b.name} set up home`, why: `A free hut meant the couple could found a family of their own: ${theFamily(nf)}.`, tone: 'good', weight: 6, family: nf.id });
    s.chronicle.push({ year: s.year, season: s.season, text: `${a.name} and ${b.name} founded ${theFamily(nf)}.` });
    if (fa.craft !== fb.craft) {
      req(s, {
        from: nf.id, who: a.name, kind: 'craft', data: { family: nf.id },
        text: `${a.name} and ${b.name}: “We grew up with ${CRAFTS[fa.craft].one} and ${CRAFTS[fb.craft].one}. Which should we take up?”`,
        options: [
          { id: fa.craft, label: `${CRAFTS[fa.craft].one[0].toUpperCase()}${CRAFTS[fa.craft].one.slice(1)}`, detail: `Like ${theFamily(fa)}.` },
          { id: fb.craft, label: `${CRAFTS[fb.craft].one[0].toUpperCase()}${CRAFTS[fb.craft].one.slice(1)}`, detail: `Like ${theFamily(fb)}.` },
        ],
      });
    }
  }
}

// ── Beginning a season ───────────────────────────────────────────────────────

function scheduleEvents(s: GameState, w: Weather, forecast: boolean): SeasonEvent[] {
  if (yearOne(s) && !forecast) {
    return YEAR_ONE.events[s.season].map((e) => {
      if (e.kind === 'ill') {
        const who = s.families.flatMap((f) => f.members).find((p) => p.name === (e.who ?? MAUD));
        return { kind: 'ill', day: e.day, person: who?.id ?? -1 } as SeasonEvent;
      }
      return { ...e } as SeasonEvent;
    });
  }
  const ev: SeasonEvent[] = [];
  const r = (n: number) => (forecast ? Math.floor(n / 2) : randInt(s, n));
  switch (s.season) {
    case 0:
      if (w !== 'mild') ev.push({ kind: 'flood', day: 6 + r(7), days: w === 'hard' ? 6 : 4 });
      break;
    case 1:
      if (w === 'hard') ev.push({ kind: 'dry', day: 4 + r(6), days: 16 + r(6) });
      break;
    case 2:
      ev.push({ kind: 'frost', day: B.frost[w] + (forecast ? 0 : r(5) - 2) });
      if (!forecast && rand(s) < 0.6) ev.push({ kind: 'rats', day: 8 + r(12) });
      if (!forecast && w === 'hard') ev.push({ kind: 'storm', day: 5 + r(20) });
      break;
    case 3: {
      const blizzards = w === 'mild' ? 0 : w === 'normal' ? 1 : 2;
      for (let i = 0; i < blizzards; i++) ev.push({ kind: 'blizzard', day: 4 + i * 12 + r(8), days: w === 'hard' ? 3 : 2 });
      if (w === 'hard' || (!forecast && w === 'normal' && rand(s) < 0.5)) ev.push({ kind: 'cold', day: 12 + r(8), days: 7 });
      break;
    }
  }
  return ev;
}

/** The plan is set: apply the answers and trades, and start the watch. */
export function beginSeason(s: GameState, forecast = false): void {
  if (s.phase !== 'plan') return;
  s.log = [];
  s.ledger = { food: {}, wood: {} };
  s.made = {};
  s.hungryDays = 0; s.coldDays = 0;
  s.foodAtStart = s.food; s.woodAtStart = s.wood; s.peopleAtStart = peopleCount(s);
  s.moodAtStart = Object.fromEntries(s.families.map((f) => [f.id, f.mood]));
  for (const r of s.requests) applyAnswer(s, r);
  s.requests = [];
  for (const t of s.trader ?? []) {
    if (!t.bought) continue;
    s.food -= t.food; s.wood -= t.wood;
    add(s.ledger.food, 'trade', -t.food); add(s.ledger.wood, 'trade', -t.wood);
    s.perks[t.id] = true;
    note(s, { day: 0, title: `Bought ${t.name.toLowerCase()} from the trader`, why: t.detail, tone: 'good', weight: 3 });
  }
  s.trader = null;
  keepPromises(s);
  const w = forecast ? (s.warnings.find((x) => !x.further)?.predicts ?? s.weather[s.season]) : s.weather[s.season];
  if (forecast) s.weather[s.season] = w;
  s.events = scheduleEvents(s, w, forecast);
  s.uses = B.emergencyUses;
  s.bell = false;
  s.phase = 'watch';
  s.day = 0;
  // the season's start
  if (s.perks.festival === s.season) for (const f of s.families) moodChange(f, 10);
  if (s.season === 3 && s.perks.salt) for (const f of s.families) moodChange(f, 8);
  if (s.season === 0) { s.field = emptyField(); s.fieldArea = fieldsCleared(s); }
  if (s.season === 2) {
    const fd = s.field, L = lowShareOf(s);
    const sown = fd.sownHigh * (1 - L) + fd.sownLow * L;
    const tend = B.field.untended + (1 - B.field.untended) * fd.tended;
    fd.ripe = B.field.yield * s.fieldArea * sown * tend * B.field.summer[s.weather[1] ?? 'normal'] * (s.perks.seed ? 1.2 : 1);
  }
  for (const f of s.families) if (!f.order) f.order = { kind: 'work' };
}

function keepPromises(s: GameState): void {
  for (const p of [...s.promises]) {
    if (p.kind !== 'ox') continue;
    const f = familyById(s, p.family);
    if (s.perks.ox) {
      if (f) { trustChange(f, 12); moodChange(f, 6); note(s, { day: 0, title: `${headOf(f).name} has his ox`, why: 'You promised him one in summer, and you kept your word.', tone: 'good', weight: 5, family: f.id }); }
      s.promises.splice(s.promises.indexOf(p), 1);
    } else if (s.year > p.year || s.season > p.by) {
      if (f) { trustChange(f, -18); note(s, { day: 0, title: `${headOf(f).name} remembers the ox`, why: 'You promised him an ox and the trader came and went without one.', tone: 'bad', weight: 5, family: f.id }); }
      s.promises.splice(s.promises.indexOf(p), 1);
    }
  }
}

// ── A day ────────────────────────────────────────────────────────────────────

function add(rec: Record<string, number>, key: string, n: number): void { rec[key] = (rec[key] ?? 0) + n; }

function note(s: GameState, m: Moment): Moment {
  s.log.push(m);
  return m;
}

/** Fall ill: pick someone from the list who's well. */
function fallIll(s: GameState, list: { f: Family; p: Person }[], days = B.sickness.days): { f: Family; p: Person } | null {
  const well = list.filter((x) => x.p.ill === 0);
  if (!well.length) return null;
  const who = pickOf(s, well);
  who.p.ill = days;
  return who;
}

/** Is there still work to do on this family's own order today? */
export function orderHasWork(s: GameState, f: Family, day = s.day): boolean {
  const o = f.order;
  if (!o || o.kind === 'rest' || o.kind === 'help') return false;
  if (o.kind === 'build') return s.buildings.some((b) => b.id === o.building && !b.done);
  return craftHasWork(s, f.craft, day);
}

/** Does this craft have anything to do this season (and, for the field, still today)? */
export function craftHasWork(s: GameState, craft: Family['craft'], day = s.day): boolean {
  if (craft === 'gather') return B.rate.gather[s.season] > 0;
  if (craft !== 'farm') return true;
  const fd = s.field, L = lowShareOf(s);
  switch (s.season) {
    case 0: return fd.sownHigh < 0.999 || (fd.sownLow < 0.999 && !floodOn(s, day)) || L === 0;
    case 1: return true; // weeding, then foraging round the field
    case 2: return !fd.frosted && fd.harvested < 0.999 && fd.ripe > 0;
    default: return false;
  }
}

/**
 * What a family's working hands go toward today: their own order, or the family they help.
 * When a job is finished (the hut stands, the harvest is in), they go back to their own craft.
 */
function workTarget(s: GameState, f: Family): Family | null {
  if (!f.order || f.order.kind === 'rest') return null;
  if (f.order.kind === 'help') {
    const t = familyById(s, f.order.family);
    if (t && t !== f && t.order && t.order.kind !== 'rest' && t.order.kind !== 'help' && orderHasWork(s, t)) return t;
  } else if (f.order.kind === 'work' || orderHasWork(s, f)) return f;
  return craftHasWork(s, f.craft) ? f : null;
}

/** What a family's hands are actually doing today, for drawing them: their craft (perhaps another family's), a building, rest or odd jobs. */
export type Activity =
  | { kind: 'craft'; craft: Family['craft']; family: string }
  | { kind: 'build'; building: Building }
  | { kind: 'rest' }
  | { kind: 'odd' };
export function activityOf(s: GameState, f: Family): Activity {
  if (!f.order || f.order.kind === 'rest') return { kind: 'rest' };
  const t = workTarget(s, f);
  if (!t) return { kind: 'odd' };
  const o = effectiveOrder(s, t);
  if (o?.kind === 'build') {
    const b = s.buildings.find((x) => x.id === o.building);
    if (b) return { kind: 'build', building: b };
  }
  if (t.craft === 'farm' && !craftHasWork(s, 'farm')) return { kind: 'odd' };
  if (t.craft === 'gather' && B.rate.gather[s.season] <= 0) return { kind: 'odd' };
  return { kind: 'craft', craft: t.craft, family: t.id };
}

/** The order a family is really working on today (their craft, once a build or a helping job is done). */
function effectiveOrder(s: GameState, f: Family): Order | null {
  if (!f.order || f.order.kind === 'rest') return f.order;
  if (f.order.kind === 'build' && !orderHasWork(s, f)) return { kind: 'work' };
  return f.order;
}

/** Run one day of the season. Returns the moments that happened today. */
export function stepDay(s: GameState, forecast = false): Moment[] {
  if (s.phase !== 'watch') return [];
  const before = s.log.length;
  const d = s.day, season = s.season;
  const flood = activeEvent(s, 'flood', d), blizzard = activeEvent(s, 'blizzard', d), dry = activeEvent(s, 'dry', d);
  const L = lowShareOf(s);

  // ── Signs of what's coming tomorrow ──
  for (const e of s.events) {
    if (e.day !== d + 1) continue;
    if (e.kind === 'flood') note(s, { day: d, title: 'The river is rising fast', why: 'Meltwater is pouring down from the hills. By tomorrow the low corner of the field will be under water, and anyone working there will be in danger. Ringing the bell brings everyone in.', tone: 'bad', weight: 7, stop: true, tag: 'floodSoon' });
    if (e.kind === 'blizzard') note(s, { day: d, title: 'A blizzard is coming', why: 'Black clouds over the north hills and the wind rising. Tomorrow anyone caught outside could freeze. Ringing the bell brings everyone in.', tone: 'bad', weight: 7, stop: true, tag: 'blizzardSoon' });
  }
  // ── The danger has passed ──
  for (const e of s.events) {
    if ((e.kind === 'flood' && d === e.day + 1) || (e.kind === 'blizzard' && d === e.day + e.days)) {
      note(s, { day: d, title: e.kind === 'flood' ? 'The water has stopped rising' : 'The blizzard has blown itself out', why: s.bell ? 'It’s safe to go back out. Sound the all-clear to send everyone back to work.' : 'The worst is over.', tone: 'info', weight: 2, stop: s.bell, tag: e.kind === 'flood' ? 'floodPeak' : 'blizzardEnd' });
    }
  }

  // ── Things that happen today ──
  for (const e of s.events) {
    if (e.day !== d) continue;
    switch (e.kind) {
      case 'flood': {
        const lost = s.field.sownLow * L;
        s.field.sownLow = 0;
        const fieldWorkers = s.families.filter((f) => workTarget(s, f)?.craft === 'farm' && workTarget(s, f)?.order?.kind === 'work');
        let caught: { f: Family; p: Person } | null = null;
        if (!s.bell && !forecast && fieldWorkers.length && rand(s) < B.sickness.flood) {
          caught = fallIll(s, fieldWorkers.flatMap((f) => f.members.filter((p) => handsOf(p) >= 1).map((p) => ({ f, p }))));
        }
        for (const f of s.families) if (f.craft === 'farm') moodChange(f, lost > 0.02 ? -4 : -1);
        note(s, {
          day: d, title: 'The river has flooded the field', tone: 'bad', weight: 8, tag: 'flood',
          why: lost > 0.005
            ? `Spring meltwater covered the low corner of the field and washed out the seed sown there (${Math.round(lost * 100)}% of the field). It will need sowing again when the water drops.`
            : 'Spring meltwater covered the low corner of the field. Nothing had been sown there yet.',
        });
        if (caught) note(s, { day: d, title: `${caught.p.name} ${caught.f.name} was caught by the water`, why: 'Working the low ground when the flood came, they were swept off their feet and caught a chill. Ringing the bell brings everyone in.', tone: 'bad', weight: 6, family: caught.f.id, tag: 'caught' });
        break;
      }
      case 'dry':
        note(s, { day: d, title: 'A dry spell', why: 'No rain for weeks. The field’s promise shrinks, and the river runs low and warm.', tone: 'bad', weight: 6, stop: true, tag: 'dry' });
        break;
      case 'frost': {
        s.field.frosted = true;
        const left = s.field.ripe > 0 ? 1 - s.field.harvested : 0;
        s.field.lost = left;
        if (s.field.ripe <= 0) break;
        note(s, left > 0.01
          ? { day: d, title: 'The first frost', why: `The frost came on day ${d + 1} with ${Math.round(left * 100)}% of the harvest still in the field, about ${Math.round(left * s.field.ripe)} food lost. More hands would have brought it in sooner.`, tone: 'bad', weight: 8, stop: true, tag: 'frost' }
          : { day: d, title: 'The first frost', why: 'The harvest was already in. The frost found nothing to spoil.', tone: 'good', weight: 4, tag: 'frost' });
        for (const f of s.families) if (f.craft === 'farm' && left > 0.2) moodChange(f, -6);
        break;
      }
      case 'rats': {
        const share = (hasPit(s) ? B.rats.pit : B.rats.open) * (s.perks.dogs ? 0.5 : 1);
        const lost = Math.round(s.food * share);
        s.food -= lost; add(s.ledger.food, 'rats', -lost);
        note(s, { day: d, title: 'Rats in the stores', why: hasPit(s) ? `The store pit kept most of it safe, but rats spoiled ${lost} food.` : `With nothing but baskets and heaps, rats spoiled ${lost} food. A store pit would keep most of it safe.`, tone: 'bad', weight: 5, tag: 'rats' });
        break;
      }
      case 'storm': {
        const w = Math.min(s.wood, B.storm);
        s.wood -= w; add(s.ledger.wood, 'storm', -w);
        note(s, { day: d, title: 'A storm', why: `Wind tore the thatch off a roof. Mending it took ${Math.round(w)} wood.`, tone: 'bad', weight: 4 });
        break;
      }
      case 'blizzard':
        note(s, { day: d, title: 'A blizzard', why: `Snow and wind for ${e.days} days. Outdoor work all but stops${s.bell ? ', but everyone is safe inside' : ', and anyone caught outside could freeze'}.`, tone: 'bad', weight: 7, tag: 'blizzard' });
        break;
      case 'cold':
        note(s, { day: d, title: 'A cold snap', why: `Bitter cold for ${e.days} days: every fire burns half as much wood again.`, tone: 'bad', weight: 6, tag: 'cold' });
        break;
      case 'ill': {
        if (forecast) break;
        for (const f of s.families) {
          const p = f.members.find((m) => m.id === e.person);
          if (p && p.ill === 0) {
            p.ill = 10;
            note(s, { day: d, title: `${p.name} ${f.name} has fallen ill`, why: 'A chill in her chest. The old feel the winter most. The ill don’t work, but they still eat.', tone: 'bad', weight: 5, family: f.id, tag: 'ill' });
          }
        }
        break;
      }
    }
  }

  // ── Work ──
  const units = new Map<string, number>(); // family id → work units on that family's order
  const add2 = (id: string, n: number) => units.set(id, (units.get(id) ?? 0) + n);
  for (const f of s.families) {
    let h = familyHands(f) * moodWork(f);
    if (s.bell) h = 0;
    else if (blizzard) h *= 0.3;
    if (h <= 0) continue;
    const t = workTarget(s, f);
    if (!t) {
      if (f.order && f.order.kind !== 'rest') oddJobs(s, h);
      continue;
    }
    const own = t === f;
    const share = own ? skillMul(f) : f.craft === t.craft ? skillMul(f) : B.helpShare;
    add2(t.id, h * share);
  }
  for (const [id, u] of units) {
    const f = familyById(s, id)!;
    const o = effectiveOrder(s, f);
    if (!o) continue;
    if (o.kind === 'build') build(s, f, u);
    else craftWork(s, f, u, { flood: !!flood, dry: !!dry });
  }
  if (s.perks.goats) { s.food += 1; add(s.ledger.food, 'goats', 1); }

  // ── Eat ──
  const need = dailyFood(s);
  if (s.food >= need) { s.food -= need; add(s.ledger.food, 'eaten', -need); }
  else {
    const short = 1 - s.food / need;
    add(s.ledger.food, 'eaten', -s.food);
    s.food = 0;
    s.hungryDays++;
    for (const f of s.families) { moodChange(f, B.mood.hungry * short); f.trust = clamp(f.trust + B.hardshipTrust * short, 0, 100); }
    if (s.hungryDays === 1) note(s, { day: d, title: 'The food has run out', why: 'Everyone is going hungry: moods fall fast and the weakest may fall ill. More hands on fishing, gathering or the harvest would help.', tone: 'bad', weight: 9, stop: true, tag: 'hungry' });
    if (!forecast && rand(s) < B.sickness.hardship * short) sicken(s, 'hunger');
  }

  // ── Burn ──
  const burn = dailyWood(s, d);
  if (s.wood >= burn) { s.wood -= burn; add(s.ledger.wood, 'burned', -burn); }
  else {
    const short = burn > 0 ? 1 - s.wood / burn : 0;
    add(s.ledger.wood, 'burned', -s.wood);
    s.wood = 0;
    s.coldDays++;
    for (const f of s.families) { moodChange(f, (season === 3 ? B.mood.cold : -1) * short); if (season === 3) f.trust = clamp(f.trust + B.hardshipTrust * short, 0, 100); }
    if (s.coldDays === 1) note(s, { day: d, title: 'The woodpile is empty', why: season === 3 ? 'The fires are going out. People are cold, moods fall, and the old and young may fall ill.' : 'No wood for cooking fires. Everyone is grumbling.', tone: 'bad', weight: 8, stop: season === 3, tag: 'cold' });
    if (season === 3 && !forecast && rand(s) < B.sickness.hardship * short) sicken(s, 'cold');
  }
  // the woodpile running low in winter: worth a warning
  if (season === 3 && s.wood > 0 && s.wood < burn * 4 && !s.log.some((m) => m.tag === 'woodLow')) {
    note(s, { day: d, title: 'The woodpile is running low', why: `About ${Math.max(1, Math.floor(s.wood / Math.max(0.1, burn)))} days of wood left at this rate. Ringing the bell gathers everyone round one fire in the longhouse, which burns far less.`, tone: 'bad', weight: 6, stop: true, tag: 'woodLow' });
  }

  // ── Blizzard danger ──
  if (blizzard && !s.bell && !forecast && rand(s) < B.sickness.blizzard) {
    const out = s.families.filter((f) => workTarget(s, f)).flatMap((f) => f.members.filter((p) => handsOf(p) > 0).map((p) => ({ f, p })));
    const who = fallIll(s, out);
    if (who) note(s, { day: d, title: `${who.p.name} ${who.f.name} was caught in the blizzard`, why: 'Working outside in the storm, they came home half frozen and fell ill. The bell would have brought them in.', tone: 'bad', weight: 6, family: who.f.id, tag: 'frozen' });
  }

  // ── Mood, sickness ──
  const crowded = isCrowded(s);
  for (const f of s.families) {
    let m = (B.mood.rest - f.mood) * B.mood.drift;
    if (crowded && f.home === longhouse(s).id && !s.bell) m += B.mood.crowded / B.daysPerSeason;
    if (s.bell) m += B.mood.insideBell;
    if (f.order?.kind === 'rest') m += B.mood.restOrder / B.daysPerSeason;
    moodChange(f, m);
    for (const p of f.members) {
      if (p.ill <= 0) continue;
      p.ill = Math.max(0, p.ill - (f.order?.kind === 'rest' || s.bell ? 2 : 1));
      if (p.ill === 0) note(s, { day: d, title: `${p.name} ${f.name} is well again`, why: 'Rest and the fire did their work.', tone: 'good', weight: 2, family: f.id });
    }
  }
  if (!forecast && s.year > 1) elderDeaths(s, d);

  s.day++;
  if (s.day >= B.daysPerSeason) endSeason(s);
  return s.log.slice(before);
}

function oddJobs(s: GameState, units: number): void {
  const w = units * B.oddJobs;
  s.wood += w;
  add(s.ledger.wood, 'odd jobs', w);
}

function sicken(s: GameState, why: 'hunger' | 'cold'): void {
  const weak = s.families.flatMap((f) => f.members.filter((p) => p.age < 12 || p.age >= 60).map((p) => ({ f, p })));
  const who = fallIll(s, weak);
  if (who) note(s, { day: s.day, title: `${who.p.name} ${who.f.name} has fallen ill`, why: why === 'hunger' ? 'Too little food for too long. The young and old suffer first.' : 'The cold got into their chest. The young and old suffer first.', tone: 'bad', weight: 6, family: who.f.id });
}

function elderDeaths(s: GameState, d: number): void {
  const hard = s.food <= 0 || s.wood <= 0;
  if (!hard) return;
  for (const f of s.families) for (const p of [...f.members]) {
    if (p.ill > 0 && p.age >= 60 && rand(s) < B.sickness.elderDeath) die(s, f, p, d, 'The cold and hunger were too much for them.');
  }
}

function die(s: GameState, f: Family, p: Person, d: number, why: string): void {
  f.members.splice(f.members.indexOf(p), 1);
  for (const x of s.families) for (const m of x.members) if (m.spouse === p.id) delete m.spouse;
  for (const x of s.families) moodChange(x, x === f ? -15 : -4);
  note(s, { day: d, title: `${p.name} ${f.name} has died`, why, tone: 'bad', weight: 9, family: f.id });
  s.chronicle.push({ year: s.year, season: s.season, text: `${p.name} ${f.name} died, aged ${p.age}.` });
  if (!f.members.length) { familyGone(s, f, 'died out'); return; }
  if (p.id === f.headId) {
    const heir = f.members.find((m) => m.id === p.spouse && m.age >= 16)
      ?? [...f.members].filter((m) => m.age >= 16).sort((a, b) => b.age - a.age)[0] ?? [...f.members].sort((a, b) => b.age - a.age)[0];
    f.headId = heir.id;
    note(s, { day: d, title: `${heir.name} now heads ${theFamily(f)}`, why: 'The family chose who speaks for them.', tone: 'info', weight: 4, family: f.id });
  }
}

function familyGone(s: GameState, f: Family, how: string): void {
  s.families.splice(s.families.indexOf(f), 1);
  s.gone.push(f.id);
  for (const b of s.buildings) if (b.owner === f.id) b.owner = null;
  for (const x of s.families) if (x.order?.kind === 'help' && x.order.family === f.id) x.order = { kind: 'work' };
  s.chronicle.push({ year: s.year, season: s.season, text: `${TheFamily(f)} ${how}.` });
}

/** The craft side of a family's work today (`u` = work units, helpers included). */
function craftWork(s: GameState, f: Family, u: number, c: { flood: boolean; dry: boolean }): void {
  const season = s.season;
  const dryMul = c.dry ? 0.85 : 1;
  switch (f.craft) {
    case 'wood': {
      const w = u * B.rate.wood[season] * (s.perks.axes ? 1.2 : 1);
      s.wood += w; add(s.ledger.wood, 'cut', w); made(s, f, 0, w);
      break;
    }
    case 'fish': {
      const food = u * B.rate.fish[season] * (s.perks.nets ? 1.16 : 1) * (c.flood ? 0.3 : 1) * dryMul;
      s.food += food; add(s.ledger.food, 'fish', food); made(s, f, food, 0);
      break;
    }
    case 'gather': {
      const food = u * B.rate.gather[season] * dryMul;
      if (food <= 0) { oddJobs(s, u); break; }
      s.food += food; add(s.ledger.food, 'gathered', food); made(s, f, food, 0);
      break;
    }
    case 'hunt': {
      const food = u * B.rate.hunt[season];
      s.food += food; add(s.ledger.food, 'hunted', food); made(s, f, food, 0);
      break;
    }
    case 'farm':
      farmWork(s, f, u * (s.perks.ox ? 1.5 : 1), c);
      break;
  }
}

function forage(s: GameState, f: Family, u: number, dry: boolean): void {
  const food = u * B.rate.gather[s.season] * B.helpShare * (dry ? 0.85 : 1);
  if (food <= 0) { oddJobs(s, u); return; }
  s.food += food; add(s.ledger.food, 'foraged', food); made(s, f, food, 0);
}

function farmWork(s: GameState, f: Family, u: number, c: { flood: boolean; dry: boolean }): void {
  const fd = s.field, L = lowShareOf(s), A = s.fieldArea, W = B.field.sowWork * A;
  switch (s.season) {
    case 0: { // sow: the high ground and the low corner together, except while the low corner is under water
      const needHigh = (1 - fd.sownHigh) * (1 - L) * W, needLow = c.flood ? 0 : (1 - fd.sownLow) * L * W;
      const need = needHigh + needLow;
      if (need <= 0.001) { oddJobs(s, u); return; }
      const use = Math.min(u, need);
      const before = fd.sownHigh * (1 - L) + fd.sownLow * L;
      fd.sownHigh = Math.min(1, fd.sownHigh + (use * (needHigh / need)) / ((1 - L) * W));
      if (needLow > 0) fd.sownLow = Math.min(1, fd.sownLow + (use * (needLow / need)) / (L * W));
      const after = fd.sownHigh * (1 - L) + fd.sownLow * L;
      const seed = (after - before) * B.field.seed * A;
      s.food = Math.max(0, s.food - seed); add(s.ledger.food, 'seed', -seed);
      made(s, f, 0, 0, use);
      if (after >= 0.999 && before < 0.999) note(s, { day: s.day, title: A > 1 ? 'The fields are sown' : 'The field is sown', why: `${TheFamily(f)} finished the sowing by day ${s.day + 1}.`, tone: 'good', weight: 4, family: f.id });
      if (u > use) oddJobs(s, u - use);
      return;
    }
    case 1: { // tend, and forage with the spare hands
      const need = (1 - fd.tended) * B.field.tendWork * A;
      const use = Math.min(u, need);
      fd.tended = Math.min(1, fd.tended + use / (B.field.tendWork * A));
      made(s, f, 0, 0, use);
      if (u > use) forage(s, f, u - use, c.dry);
      return;
    }
    case 2: { // the harvest race: bring it in before the frost
      if (fd.frosted || fd.harvested >= 1 || fd.ripe <= 0) { forage(s, f, u, false); return; }
      const step = Math.min(1 - fd.harvested, u / (B.field.harvestWork * A));
      const food = step * fd.ripe;
      fd.harvested += step;
      s.food += food; add(s.ledger.food, 'harvest', food); made(s, f, food, 0, step * B.field.harvestWork * A);
      if (fd.harvested >= 0.999) note(s, { day: s.day, title: 'The harvest is in', why: `Every sheaf brought in by day ${s.day + 1}: ${Math.round(fd.ripe)} food from the ${A > 1 ? 'fields' : 'river field'}.`, tone: 'good', weight: 6, family: f.id, tag: 'harvest' });
      const spare = u - step * B.field.harvestWork * A;
      if (spare > 0.01) forage(s, f, spare, false);
      return;
    }
    default:
      oddJobs(s, u);
  }
}

function build(s: GameState, f: Family, u: number): void {
  if (f.order?.kind !== 'build') return;
  const id = f.order.building;
  const b = s.buildings.find((x) => x.id === id);
  if (!b || b.done) { oddJobs(s, u); return; }
  const c = cost(b);
  const perWork = c.wood / c.work;
  let work = Math.min(u, c.work - b.work);
  // Timber first. Builders leave a few days of firewood on the pile; if what's above that can't
  // cover today's work, some hands go and fetch their own timber.
  const spare = Math.max(0, s.wood - dailyWood(s) * 5);
  const woodNeed = Math.max(0, Math.min(c.wood - b.woodPaid, work * perWork));
  if (spare < woodNeed && perWork > 0) {
    const canDo = spare / perWork;
    const fetchUnits = u - canDo; // every hand not building goes for timber
    work = canDo;
    const cut = fetchUnits * B.rate.wood[s.season] * (f.craft === 'wood' ? skillMul(f) : B.helpShare);
    s.wood += cut; add(s.ledger.wood, 'cut', cut); made(s, f, 0, cut);
  }
  const pay = Math.min(c.wood - b.woodPaid, work * perWork, Math.max(0, s.wood - dailyWood(s) * 5));
  s.wood -= pay; b.woodPaid += pay; add(s.ledger.wood, 'building', -pay);
  b.work += work;
  made(s, f, 0, 0, work);
  if (b.work >= c.work - 0.001 && b.woodPaid >= c.wood - 0.001) finishBuilding(s, b, f);
}

function finishBuilding(s: GameState, b: Building, builder: Family): void {
  b.done = true;
  b.work = cost(b).work;
  if (b.kind === 'field') {
    note(s, { day: s.day, building: b.id, title: 'A new field is cleared', why: `${TheFamily(builder)} cleared the scrub and turned the sod. It will be sown with the river field next spring, and needs more hands to sow, tend and reap.`, tone: 'good', weight: 6, family: builder.id, tag: 'field' });
    s.chronicle.push({ year: s.year, season: s.season, text: 'A new field was cleared.' });
  } else if (b.kind === 'pit') {
    note(s, { day: s.day, building: b.id, title: 'The store pit is finished', why: `${TheFamily(builder)} dug and lined it: rats and damp spoil far less of the food now.`, tone: 'good', weight: 6, family: builder.id });
    s.chronicle.push({ year: s.year, season: s.season, text: 'The first store pit was dug.' });
  } else {
    const waiting = inLonghouse(s);
    const next = waiting.find((f) => f.promisedHut) ?? waiting.find((f) => f === builder) ?? waiting[0];
    if (next) {
      next.home = b.id; b.owner = next.id; next.promisedHut = false;
      moodChange(next, 10);
      note(s, { day: s.day, building: b.id, title: `${TheFamily(next)} moved into a new hut`, why: next === builder ? `${TheFamily(builder)} built it themselves and moved straight in.` : `${TheFamily(builder)} built it; ${theFamily(next)} ${waiting.find((f) => f.promisedHut) === next ? 'had been promised it' : 'had waited longest'}.`, tone: 'good', weight: 6, family: next.id, tag: 'hut' });
    } else {
      note(s, { day: s.day, building: b.id, title: 'A new hut stands ready', why: `${TheFamily(builder)} finished it. It waits for a new family.`, tone: 'good', weight: 5, family: builder.id, tag: 'hut' });
    }
    foundWaitingCouples(s);
  }
  // the builders go back to their craft for the rest of the season (see effectiveOrder),
  // and their order is changed to match when the season ends
}

function made(s: GameState, f: Family, food: number, wood: number, work = 0): void {
  const m = (s.made[f.id] ??= { food: 0, wood: 0, work: 0 });
  m.food += food; m.wood += wood; m.work += work;
}

// ── Emergency orders ─────────────────────────────────────────────────────────

/** Ring the bell: everyone gathers in the longhouse. Work stops; only one fire burns. */
export function ringBell(s: GameState): boolean {
  if (s.phase !== 'watch' || s.bell || s.uses <= 0) return false;
  s.bell = true; s.uses--;
  note(s, { day: s.day, title: 'You rang the bell', why: 'Everyone gathered in the longhouse round one fire: safe from the weather, but no work gets done.', tone: 'info', weight: 3, tag: 'bell' });
  return true;
}

/** Sound the all-clear: everyone back to work. Free. */
export function allClear(s: GameState): void {
  if (!s.bell) return;
  s.bell = false;
  note(s, { day: s.day, title: 'All clear', why: 'Everyone went back to work.', tone: 'info', weight: 1, tag: 'allClear' });
}

/** Open the stores: a hot meal for everyone. */
export function openStores(s: GameState): boolean {
  if (s.phase !== 'watch' || s.uses <= 0) return false;
  const cost = Math.min(s.food, Math.round(dailyFood(s) * B.stores.days));
  if (cost <= 0) return false;
  s.uses--;
  s.food -= cost; add(s.ledger.food, 'opened stores', -cost);
  for (const f of s.families) moodChange(f, B.stores.mood);
  note(s, { day: s.day, title: 'You opened the stores', why: `A hot meal for everyone: ${cost} food, and every family is happier.`, tone: 'good', weight: 3, tag: 'stores' });
  return true;
}

// ── The end of a season ──────────────────────────────────────────────────────

function endSeason(s: GameState): void {
  s.bell = false;
  // builders whose building is finished go back to their craft, and so do families who were
  // helping only because their own craft had nothing to do (farmers in winter, say)
  for (const f of s.families) {
    const o = f.order;
    if (o?.kind === 'build' && s.buildings.find((b) => b.id === o.building)?.done) f.order = { kind: 'work' };
    if (o?.kind === 'help' && idleSeason(s, f.craft, s.season)) f.order = { kind: 'work' };
  }
  // leaving, births
  for (const f of [...s.families]) {
    if (f.mood < B.leave.mood && f.trust < B.leave.trust && rand(s) < B.leave.chance) {
      note(s, { day: B.daysPerSeason - 1, title: `${TheFamily(f)} have left`, why: `Unhappy (mood ${Math.round(f.mood)}) and no longer trusting you (trust ${Math.round(f.trust)}), they packed up and walked away, and took their ${CRAFTS[f.craft].one} with them.`, tone: 'bad', weight: 10, family: f.id });
      if (f.home !== longhouse(s).id) { const h = s.buildings.find((b) => b.id === f.home); if (h) h.owner = null; }
      familyGone(s, f, 'left the camp');
      continue;
    }
    const head = headOf(f), sp = f.members.find((p) => p.id === head.spouse);
    const mother = head.sex === 'f' ? head : sp;
    if (sp && mother && mother.age >= 18 && mother.age <= 40 && f.mood >= 50 && rand(s) < B.birth * (f.mood > 75 ? 1.5 : 1)) {
      const sex = rand(s) < 0.5 ? 'm' : 'f';
      const baby: Person = { id: s.nextId++, name: pickOf(s, NAMES[sex]), sex, age: 0, ill: 0 };
      f.members.push(baby);
      moodChange(f, 6);
      note(s, { day: B.daysPerSeason - 1, title: `A baby for ${theFamily(f)}`, why: `${mother.name} had a ${sex === 'm' ? 'son' : 'daughter'}: ${baby.name}.`, tone: 'good', weight: 5, family: f.id });
    }
  }
  if (s.stage === 'camp' && peopleCount(s) >= B.hamlet && hasPit(s)) {
    s.stage = 'hamlet';
    note(s, { day: B.daysPerSeason - 1, title: 'The camp has become a hamlet', why: `${peopleCount(s)} people and a store pit: River Bend is a proper hamlet now.`, tone: 'good', weight: 9 });
    s.chronicle.push({ year: s.year, season: s.season, text: 'The camp grew into a hamlet.' });
  }
  s.report = makeReport(s);
  s.phase = s.families.length ? 'results' : 'over';
}

const SEASON_TITLE = ['Spring', 'Summer', 'Autumn', 'Winter'];

function makeReport(s: GameState): Report {
  const moments = [...s.log].filter((m) => m.weight >= 3).sort((a, b) => b.weight - a.weight || a.day - b.day).slice(0, 5).sort((a, b) => a.day - b.day);
  const reactions: Reaction[] = s.families.map((f) => ({
    family: f.id, text: reactionLine(s, f), mood: Math.round(f.mood), moodChange: Math.round(f.mood - (s.moodAtStart[f.id] ?? f.mood)), trust: Math.round(f.trust),
  }));
  const df = s.food - s.foodAtStart;
  const headline = s.hungryDays > 0 ? `${SEASON_TITLE[s.season]} ended hungry`
    : s.coldDays > 2 ? `${SEASON_TITLE[s.season]} ended cold`
    : df >= 0 ? `${SEASON_TITLE[s.season]} ended with more in the stores`
    : `${SEASON_TITLE[s.season]} is over`;
  return {
    year: s.year, season: s.season, weather: s.weather[s.season], food: [Math.round(s.foodAtStart), Math.round(s.food)],
    wood: [Math.round(s.woodAtStart), Math.round(s.wood)], people: [s.peopleAtStart, peopleCount(s)],
    ledger: { food: roundAll(s.ledger.food), wood: roundAll(s.ledger.wood) }, moments, reactions, field: { ...s.field }, headline,
  };
}

const roundAll = (r: Record<string, number>) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Math.round(v)]).filter(([, v]) => v !== 0));

function reactionLine(s: GameState, f: Family): string {
  const ill = f.members.find((p) => p.ill > 0);
  const delta = f.mood - (s.moodAtStart[f.id] ?? f.mood);
  if (s.hungryDays > 2) return 'We went hungry. That mustn’t happen again.';
  if (s.season === 3 && s.coldDays > 2) return 'The cold got into our bones.';
  if (s.log.some((m) => m.tag === 'hut' && m.family === f.id)) return 'A roof of our own at last. Thank you.';
  if (ill) return `${ill.name} is ill. We’re worried.`;
  if (s.log.some((m) => (m.tag === 'caught' || m.tag === 'frozen') && m.family === f.id)) return 'One of ours was hurt out there. Ring the bell sooner next time.';
  if (f.home === longhouse(s).id && isCrowded(s)) {
    // each crowded family says it their own way
    const lines = [
      'Two families under one roof, babies crying all night. We need a hut.',
      'We sleep elbow to elbow in the longhouse. A hut of our own, when you can.',
      'Too many fires, too much smoke, not enough room. We need a hut.',
    ];
    return lines[inLonghouse(s).indexOf(f) % lines.length];
  }
  if (f.craft === 'farm' && s.season === 2 && s.field.lost > 0.2) return 'Half the harvest left to the frost. All that work.';
  if (f.order?.kind === 'rest') return 'A season’s rest. We needed it.';
  if (delta > 5) return 'A good season. We’re glad we came.';
  if (delta < -5) return 'A hard season. We hope the next is kinder.';
  const byT: Record<string, string> = {
    Steady: 'Another season done. We go on.',
    Ambitious: 'We could do more here, with the right tools.',
    Cautious: 'Keep the stores full. Winter always comes.',
    Proud: 'We did our part, and more.',
    Generous: 'We’re all in this together.',
    Restless: 'There’s more valley out there than this bend.',
  };
  return byT[f.temperament] ?? 'Another season done.';
}

/** Read the report, then on to the next season (or the year's end). */
export function continueGame(s: GameState): void {
  if (s.phase !== 'results') return;
  if (s.season === 3) {
    s.phase = 'yearEnd';
    s.gifts = makeGifts(s);
    s.giftChosen = null;
    s.requests = [];
    if (yearOne(s)) {
      marriageProposal(s, true);
    } else marriageProposal(s);
    return;
  }
  s.season = (s.season + 1) as SeasonIndex;
  planSeason(s);
}

function makeGifts(s: GameState): GiftOffer[] {
  const pool: GiftId[] = yearOne(s) ? ['master', 'goats', 'festival']
    : pickSome(s, (['master', 'goats', 'festival', 'seed', 'dogs', 'almanac', 'settlers'] as GiftId[]).filter((g) =>
      !(g === 'goats' && s.perks.goats) && !(g === 'seed' && s.perks.seed) && !(g === 'dogs' && s.perks.dogs)
      && !(g === 'almanac' && s.perks.almanac) && !(g === 'festival' && s.perks.festival !== null)
      && !(g === 'settlers' && !SETTLERS.some((x) => !s.families.some((f) => f.id === x.id) && !s.gone.includes(x.id)))), 3);
  return pool.map((id) => {
    const g: GiftOffer = { id, ...GIFTS[id] };
    if (id === 'master') {
      const fam = s.families.find((f) => f.craft === 'farm') ?? s.families[0];
      g.family = fam.id;
      g.detail = `A travelling master of ${CRAFTS[fam.craft].one} stays the winter and teaches ${theFamily(fam)}: skill ${fam.skill} → ${Math.min(5, fam.skill + 1)}.`;
    }
    return g;
  });
}

export function chooseGift(s: GameState, id: GiftId): void {
  if (s.phase === 'yearEnd' && s.gifts?.some((g) => g.id === id)) s.giftChosen = id;
}

/** After the year's end: apply the gift and the answers, everyone grows a year older, and spring begins. */
export function startYear(s: GameState): void {
  if (s.phase !== 'yearEnd') return;
  s.log = [];
  const g = s.gifts?.find((x) => x.id === s.giftChosen);
  if (g) {
    switch (g.id) {
      case 'master': { const f = g.family ? familyById(s, g.family) : undefined; if (f) f.skill = Math.min(5, f.skill + 1); break; }
      case 'goats': s.perks.goats = true; break;
      case 'festival': s.perks.festival = 2; break;
      case 'seed': s.perks.seed = true; break;
      case 'dogs': s.perks.dogs = true; break;
      case 'almanac': s.perks.almanac = true; break;
      case 'settlers': {
        const free = SETTLERS.find((x) => x.id === 'hollin' && !s.families.some((f) => f.id === x.id)) ?? SETTLERS.find((x) => !s.families.some((f) => f.id === x.id) && !s.gone.includes(x.id));
        if (free) joinFamily(s, free);
        break;
      }
    }
    s.chronicle.push({ year: s.year, season: 3, text: `The year’s gift: ${g.name.toLowerCase()}.` });
  }
  for (const r of s.requests) applyAnswer(s, r);
  s.requests = [];
  // a year older
  for (const f of [...s.families]) {
    for (const p of [...f.members]) {
      p.age++;
      if (s.year >= 1 && p.age >= 72 && rand(s) < 0.1 + (p.age - 72) * 0.03) die(s, f, p, B.daysPerSeason - 1, `${p.name} died peacefully in the night, aged ${p.age}.`);
    }
  }
  if (yearOne(s)) s.chronicle.push({ year: 1, season: 3, text: 'The camp came through its first winter.' });
  s.year++;
  s.season = 0;
  s.weather = drawWeather(s);
  s.gifts = null; s.giftChosen = null;
  s.phase = 'plan';
  planSeason(s);
}

// ── Looking ahead ────────────────────────────────────────────────────────────

export interface Forecast { food: number; wood: number; hungryDays: number; coldDays: number; sown: number; tended: number; harvested: number; lost: number; log: Moment[]; made: GameState['made']; builds: { id: number; kind: BuildingKind; done: boolean; share: number }[] }

/** Play the season out in private, as the signs foretell and with nothing unlucky, to show where the plan leads. */
export function forecast(s: GameState): Forecast {
  const c: GameState = structuredClone(s);
  c.rng = 12345;
  c.weather = [...c.weather];
  beginSeason(c, true);
  while (c.phase === 'watch') stepDay(c, true);
  const L = lowShareOf(s);
  return {
    food: Math.round(c.food), wood: Math.round(c.wood), hungryDays: c.hungryDays, coldDays: c.coldDays,
    sown: c.field.sownHigh * (1 - L) + c.field.sownLow * L, tended: c.field.tended, harvested: c.field.harvested, lost: c.field.lost,
    log: c.log, made: c.made,
    builds: c.buildings.filter((b) => b.kind !== 'longhouse').map((b) => ({ id: b.id, kind: b.kind, done: b.done, share: b.work / cost(b).work })),
  };
}

export { r1 };
export type { Choice };
